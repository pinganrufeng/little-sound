import { useCallback, useEffect, useRef, useState } from "react";
import { useApp } from "../App";
import { api, type Chord, type Heard, type Note } from "../api";
import { moveChord, noteName, usesFlats } from "../audio/names";
import Confirm from "./Confirm";
import SaveNotes from "./SaveNotes";

/** Notes of a stem, or "chords": asks the engine to listen the first time, then keeps it. */
function useHeard(pid: string, what: string, rev: unknown) {
  const [h, setH] = useState<Heard>({ state: "none" });
  const [again, setAgain] = useState(0);
  useEffect(() => {
    let gone = false;
    let timer = 0;
    const show = (x: Heard) => {
      if (gone) return;
      setH(x);
      // just heard for the first time: the tablets are waiting for it too
      if (x.state === "done") window.dispatchEvent(new CustomEvent("heard", { detail: { pid, what, x, from: latest } }));
      if (x.state === "working") timer = window.setTimeout(() => api.heard(pid, what).then(show, fail), 400);
    };
    const fail = (e: Error) => !gone && setH({ state: "error", error: e.message });
    setH({ state: "none" });
    api.hear(pid, what).then(show, fail);
    return () => {
      gone = true; // closed: the engine finishes in the background, so it's ready next time
      window.clearTimeout(timer);
    };
  }, [pid, what, rev, again]);
  // saved one after the other, so a quick second change can't be overtaken by the first
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const latest = useRef(0);
  const save = useCallback(
    (items: (Note | Chord)[] | null) => {
      const mine = ++latest.current;
      if (items) setH((x) => ({ ...x, items, edited: true })); // shown at once
      const show = (x: Heard) => {
        if (mine !== latest.current) return;
        setH(x);
        window.dispatchEvent(new CustomEvent("heard", { detail: { pid, what, x, from: latest } }));
      };
      queue.current = queue.current.then(() => api.editHeard(pid, what, items)).then(show, (e: Error) => show({ state: "error", error: e.message }));
    },
    [pid, what],
  );
  // the song page and Project mode can both show this song: a change in one shows in the other
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent).detail;
      if (d.pid === pid && d.what === what && d.from !== latest) setH(d.x);
    };
    window.addEventListener("heard", on);
    return () => window.removeEventListener("heard", on);
  }, [pid, what]);
  useEffect(() => () => void latest.current++, [pid, what]); // another song: its answer isn't ours
  return { h, save, retry: () => setAgain((x) => x + 1) };
}

function Status({ h, retry, pid, what, onStop }: { h: Heard; retry: () => void; pid: string; what: string; onStop: () => void }) {
  const { t } = useApp();
  if (h.state === "error")
    return (
      <div className="hear-status">
        <span className="error-text">{h.error}</span>
        <button className="ghost small" onClick={retry}>
          {t.hearRetry}
        </button>
      </div>
    );
  return (
    <div className="hear-status">
      <span className="muted">{t.hearing.replace("{n}", String(Math.round((h.progress ?? 0) * 100)))}</span>
      <button className="ghost small" onClick={() => (api.stopHearing(pid, what), onStop())}>
        ✕ {t.cancel}
      </button>
    </div>
  );
}

interface Common {
  pid: string;
  rev: unknown; // changes when the audio or the beat grid does: listen again
  pos: number; // song seconds
  songKey: string | null | undefined;
  semitones: number; // the key change you hear
  /** the tempo you hear, for the files you save */
  bpm?: number | null;
  onSeek: (s: number) => void;
  onClose: () => void;
}

// ---------------------------------------------------------------- chords ----

const AHEAD = 12; // seconds in the strip

/** The chord now, the next one, and a strip that moves with the music. */
export function ChordBar({ pid, rev, pos, songKey, semitones, bpm, onSeek, onClose, big }: Common & { big?: boolean }) {
  const { t } = useApp();
  const { h, save, retry } = useHeard(pid, "chords", rev);
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState<number | null>(null); // the chord being renamed
  const [ask, setAsk] = useState<{ message: string; action: string; run: () => void } | null>(null);
  if (h.state !== "done") return <div className="card hear chords">{<Status h={h} retry={retry} pid={pid} what="chords" onStop={onClose} />}</div>;

  const chords = (h.items ?? []) as Chord[];
  const flats = usesFlats(songKey, semitones);
  const name = (c: Chord | undefined) => (c ? moveChord(c[2], semitones, flats) : "–");
  const i = chords.findIndex((c) => pos >= c[0] && pos < c[1]);
  const next = chords.find((c) => c[0] > pos);
  const from = pos - AHEAD * 0.2;
  const rename = (k: number, v: string) => {
    setOpen(null);
    // typed in the key you hear, stored in the song's own key
    const own = moveChord(v.trim(), -semitones, usesFlats(songKey));
    if (own && own !== chords[k][2]) save(chords.map((c, j) => (j === k ? [c[0], c[1], own] : c)));
  };
  const split = () => {
    if (i < 0 || pos - chords[i][0] < 0.1 || chords[i][1] - pos < 0.1) return;
    const at = Math.round(pos * 1000) / 1000;
    const [a, b, n] = chords[i];
    save([...chords.slice(0, i), [a, at, n], [at, b, n], ...chords.slice(i + 1)]);
    setOpen(i + 1);
  };
  const join = (k: number) => save([...chords.slice(0, k - 1), [chords[k - 1][0], chords[k][1], chords[k - 1][2]], ...chords.slice(k + 1)]);

  return (
    <div className={`card hear chords ${big ? "big" : ""}`}>
      <div className="chord-now">
        <b>{name(chords[i])}</b>
        {next && (
          <span className="muted">
            {t.hearNext}: <b>{name(next)}</b>
          </span>
        )}
      </div>
      <div className="chord-strip">
        {chords.length === 0 && <span className="muted">{t.hearNoChords}</span>}
        {chords.map((c, k) => {
          if (c[1] < from || c[0] > from + AHEAD) return null;
          const style = { left: `${((c[0] - from) / AHEAD) * 100}%`, width: `calc(${((c[1] - c[0]) / AHEAD) * 100}% - 2px)` };
          if (open === k)
            return (
              <span key={k} className="chord-edit" style={{ left: style.left }}>
                <input
                  autoFocus
                  maxLength={12}
                  defaultValue={name(c)}
                  aria-label={t.hearEdit}
                  onFocus={(e) => e.target.select()}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") rename(k, e.currentTarget.value);
                    if (e.key === "Escape") {
                      e.currentTarget.value = name(c); // closing the box also saves it: put the old name back
                      setOpen(null);
                    }
                  }}
                  onBlur={(e) => rename(k, e.target.value)}
                />
                {k > 0 && (
                  // on mouse down: a click would come after the box has closed
                  <button className="icon" title={t.hearJoin} aria-label={t.hearJoin} onMouseDown={(e) => (e.preventDefault(), setOpen(null), setAsk({ message: t.hearJoinAsk, action: t.hearJoin, run: () => join(k) }))}>
                    ⇤
                  </button>
                )}
              </span>
            );
          return (
            <button key={k} className={k === i ? "on" : ""} style={style} onClick={() => (editing ? setOpen(k) : onSeek(c[0]))}>
              {name(c)}
            </button>
          );
        })}
        <i className="head" />
      </div>
      {!big && (
        <div className="hear-tools">
          <button className={`icon ${editing ? "on" : ""}`} aria-pressed={editing} title={`${t.hearEdit}. ${t.hearEditHelp}`} aria-label={t.hearEdit} onClick={() => (setEditing(!editing), setOpen(null))}>
            ✎
          </button>
          {editing && (
            <button className="icon" title={t.hearSplit} aria-label={t.hearSplit} onClick={split}>
              ✂
            </button>
          )}
          {h.edited && (
            <button className="icon" title={t.hearReset} aria-label={t.hearReset} onClick={() => setAsk({ message: t.hearResetAsk, action: t.hearReset, run: () => save(null) })}>
              ↺
            </button>
          )}
          {chords.length > 0 && <SaveNotes pid={pid} what="chords" chords={chords} songKey={songKey} semitones={semitones} bpm={bpm} />}
        </div>
      )}
      {ask && <Confirm message={ask.message} action={ask.action} onNo={() => setAsk(null)} onYes={() => (setAsk(null), ask.run())} />}
    </div>
  );
}

// ----------------------------------------------------------------- notes ----

const GUTTER = 44; // px of piano keys on the left

/** Piano roll of one stem: scrolls with the music, the sounding notes light up. */
export function NotesPanel({ pid, stem, rev, pos, songKey, semitones, bpm, color, grid, onSeek, onClose }: Common & { stem: string; color: string; grid: { bpm: number; offset: number } | null }) {
  const { t } = useApp();
  const { h, save, retry } = useHeard(pid, stem, rev);
  const [seconds, setSeconds] = useState(8);
  const [sel, setSel] = useState<number | null>(null);
  const [ask, setAsk] = useState<{ message: string; action: string; run: () => void } | null>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  const notes = h.state === "done" ? ((h.items ?? []) as Note[]) : [];
  useEffect(() => setSel(null), [pid, stem]);

  const flats = usesFlats(songKey, semitones);
  const from = pos - seconds * 0.25;
  // the range of the whole song, so the roll doesn't jump up and down
  const sorted = [...notes].map((n) => n[2]).sort((a, b) => a - b);
  let low = (sorted[Math.floor(sorted.length * 0.02)] ?? 55) - 2;
  let high = (sorted[Math.ceil(sorted.length * 0.98) - 1] ?? 65) + 2;
  while (high - low < 14) {
    low--;
    high++;
  }
  const rows = high - low + 1;

  useEffect(() => {
    const c = cv.current;
    if (!c) return;
    const ro = new ResizeObserver(() => setWidth(c.clientWidth));
    ro.observe(c);
    return () => ro.disconnect();
  }, [h.state]);

  useEffect(() => {
    const c = cv.current;
    if (!c || !width) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = c.clientWidth;
    const hh = c.clientHeight;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(hh * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(hh * dpr);
    }
    const g = c.getContext("2d")!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, hh);
    const css = getComputedStyle(c);
    const ink = css.color;
    const paint = css.getPropertyValue("--note").trim() || "#b9a3ff";
    const row = hh / rows;
    const y = (m: number) => hh - (m - low + 1) * row;
    const x = (s: number) => GUTTER + ((s - from) / seconds) * (w - GUTTER);
    const black = (m: number) => [1, 3, 6, 8, 10].includes((((m + semitones) % 12) + 12) % 12);
    g.fillStyle = ink;
    for (let m = low; m <= high; m++) {
      g.globalAlpha = black(m) ? 0.07 : 0.02;
      g.fillRect(GUTTER, y(m), w - GUTTER, row);
    }
    if (grid) {
      const beat = 60 / grid.bpm;
      for (let k = Math.ceil((Math.max(0, from) - grid.offset) / beat); grid.offset + k * beat < from + seconds; k++) {
        g.globalAlpha = k % 4 === 0 ? 0.25 : 0.09;
        g.fillRect(x(grid.offset + k * beat), 0, 1, hh);
      }
    }
    const now = new Set<number>();
    g.font = `600 ${Math.min(11, Math.max(8, row - 2))}px Inter, sans-serif`;
    g.textBaseline = "middle";
    notes.forEach(([a, b, m, v], k) => {
      if (b < from || a > from + seconds || m < low || m > high) return;
      const on = pos >= a && pos < b;
      if (on) now.add(m);
      const x0 = Math.max(GUTTER, x(a));
      const wide = Math.max(2, x(b) - x0 - 1);
      g.globalAlpha = on ? 1 : 0.35 + 0.4 * v;
      g.fillStyle = paint;
      g.beginPath();
      g.roundRect(x0, y(m) + 0.5, wide, Math.max(2, row - 1), Math.min(3, row / 3));
      g.fill();
      if (k === sel) {
        g.globalAlpha = 1;
        g.lineWidth = 2;
        g.strokeStyle = ink;
        g.stroke();
      }
      if (row >= 10 && wide > 20) {
        g.globalAlpha = 1;
        g.fillStyle = "#12061f";
        g.fillText(noteName(m + semitones, flats), x0 + 3, y(m) + row / 2 + 0.5);
      }
    });
    // the keys, with the sounding ones lit
    for (let m = low; m <= high; m++) {
      const on = now.has(m);
      g.globalAlpha = on ? 1 : black(m) ? 0.25 : 0.1;
      g.fillStyle = on ? paint : ink;
      g.fillRect(0, y(m) + 0.5, GUTTER - 4, row - 1);
      if (on || (m + semitones) % 12 === 0) {
        g.globalAlpha = on ? 1 : 0.8;
        g.fillStyle = on ? "#12061f" : ink;
        g.fillText(noteName(m + semitones, flats, true), 4, y(m) + row / 2 + 0.5);
      }
    }
    g.globalAlpha = 0.9;
    g.fillStyle = ink;
    g.fillRect(x(pos), 0, 1.5, hh);
    g.globalAlpha = 1;
  });

  const click = (e: React.MouseEvent) => {
    const r = cv.current!.getBoundingClientRect();
    if (e.clientX - r.left < GUTTER) return;
    const s = from + ((e.clientX - r.left - GUTTER) / (r.width - GUTTER)) * seconds;
    const m = low + rows - 1 - Math.floor(((e.clientY - r.top) / r.height) * rows);
    const hit = notes.findIndex((n) => n[2] === m && s >= n[0] - 0.02 && s <= Math.max(n[1], n[0] + seconds * 0.01));
    if (hit >= 0) return setSel(hit === sel ? null : hit);
    if (sel !== null) return setSel(null); // the first click beside a note lets go of it
    if (s >= 0) onSeek(s);
  };
  const picked = sel !== null ? notes[sel] : undefined;
  const move = (d: number) => {
    if (!picked || picked[2] + d < 0 || picked[2] + d > 127) return;
    // the engine keeps notes in order of start and end, so a pitch change keeps its place
    save(notes.map((n, k) => (k === sel ? [n[0], n[1], n[2] + d, n[3]] : n)));
  };

  if (h.state !== "done")
    return (
      <div className="hear notes-panel">
        <Status h={h} retry={retry} pid={pid} what={stem} onStop={onClose} />
      </div>
    );
  return (
    <div className="hear notes-panel">
      <div className="hear-tools">
        <span className="muted">{notes.length ? t.hearHint : t.hearNone}</span>
        <div className="spacer" />
        {picked && (
          <>
            <b>{noteName(picked[2] + semitones, flats, true)}</b>
            <button className="icon" title={t.hearUp} aria-label={t.hearUp} onClick={() => move(1)}>
              ▲
            </button>
            <button className="icon" title={t.hearDown} aria-label={t.hearDown} onClick={() => move(-1)}>
              ▼
            </button>
            <button
              className="icon"
              title={t.remove}
              aria-label={t.remove}
              onClick={() =>
                setAsk({
                  message: t.hearRemoveAsk,
                  action: t.remove,
                  run: () => {
                    setSel(null);
                    save(notes.filter((_, k) => k !== sel));
                  },
                })
              }
            >
              ✕
            </button>
          </>
        )}
        {h.edited && (
          <button className="icon" title={t.hearReset} aria-label={t.hearReset} onClick={() => setAsk({ message: t.hearResetAsk, action: t.hearReset, run: () => (setSel(null), save(null)) })}>
            ↺
          </button>
        )}
        {notes.length > 0 && <SaveNotes pid={pid} what={stem} semitones={semitones} songKey={songKey} bpm={bpm} />}
        <select aria-label={t.hearZoom} title={t.hearZoom} value={seconds} onChange={(e) => (setSeconds(+e.target.value), e.target.blur())}>
          {[2, 4, 8, 16].map((s) => (
            <option key={s} value={s}>
              {s} s
            </option>
          ))}
        </select>
      </div>
      <canvas ref={cv} className="roll" style={{ ["--note" as string]: color }} onClick={click} />
      {ask && <Confirm message={ask.message} action={ask.action} onNo={() => setAsk(null)} onYes={() => (setAsk(null), ask.run())} />}
    </div>
  );
}

/** drums and the like have no notes to show */
export const hasNotes = (stem: string, label = "") => !/drum|鼓|kick|snare|hat|perc|click|metronome|cymbal/i.test(`${stem} ${label}`);
