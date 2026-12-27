import { useEffect, useMemo, useRef, useState } from "react";
import type { LoopDef, LyricLine } from "../api";
import { isSung, lineAt, lyricsText, retext, sungOrder } from "../audio/lyrics";
import { formatTime, type Strings } from "../i18n";
import { forSlider, typingIn } from "../keys";

const EARLY = 0.25; // seconds: a line lights up just before it is sung

/** Live mode: the words in large letters, the line being sung in the middle. */
export function StageLyrics({ t, lines, pos, blocks, block }: { t: Strings; lines: LyricLine[]; pos: number; blocks: { section?: LoopDef; name: string }[] | null; block: number }) {
  const box = useRef<HTMLDivElement>(null);
  const names = blocks?.map((b) => `${b.section?.id}:${b.section?.start}:${b.section?.end}:${b.name}`).join("|");
  const shown = useMemo(() => sungOrder(lines, blocks), [lines, names]); // eslint-disable-line react-hooks/exhaustive-deps
  const byBlock = shown.some((l) => l.block != null);
  const timed = shown.some((l) => l.t != null);
  const now = lineAt(shown, pos + EARLY, byBlock ? block : null);
  // before the first line of a part: look at the part's name
  const look = now >= 0 ? now : byBlock ? shown.findIndex((l) => l.block === block) : 0;
  useEffect(() => {
    const el = box.current;
    const line = el?.children[look] as HTMLElement | undefined;
    if (!el || !line || !timed) return;
    el.scrollTo({ top: line.offsetTop - (el.clientHeight - line.clientHeight) * 0.38, behavior: "smooth" });
  }, [look, timed, shown]);
  return (
    <div ref={box} className={`stage-lyrics card ${timed ? "timed" : ""}`} aria-label={t.lyrics}>
      {shown.map((l, i) => (
        <div key={i} className={`${l.heading ? "head" : "line"} ${i === now ? "now" : i < look ? "past" : ""}`}>
          {l.text || "\u00a0"}
        </div>
      ))}
    </div>
  );
}

/** Design: paste the words, then press once as each line begins. */
export function LyricsEditor({
  t,
  lines,
  pos,
  playing,
  active,
  jumps,
  getPos,
  onSeek,
  onPlay,
  onChange,
  onAsk,
}: {
  t: Strings;
  lines: LyricLine[];
  pos: number;
  playing: boolean;
  active: boolean;
  /** loops or an arrangement are on: the song won't run straight through */
  jumps: boolean;
  getPos: () => number;
  onSeek: (s: number) => void;
  onPlay: () => void;
  onChange: (lines: LyricLine[], undoStep: boolean) => void;
  onAsk: (message: string, action: string, run: () => void) => void;
}) {
  const [open, setOpen] = useState(false);
  const [timing, setTiming] = useState<number | null>(null); // the line that comes next
  const fresh = useRef(false); // the next tap is the first of this round: one undo step for all of it
  const list = useRef<HTMLDivElement>(null);
  const sung = lines.map((l, i) => (isSung(l) ? i : -1)).filter((i) => i >= 0);
  const done = sung.filter((i) => lines[i].t != null).length;

  const mark = () => {
    if (timing == null || timing < 0) return;
    const at = Math.round(getPos() * 100) / 100;
    onChange(lines.map((l, i) => (i === timing ? { ...l, t: at } : l)), fresh.current);
    fresh.current = false;
    setTiming(sung.find((i) => i > timing) ?? -1);
  };
  const back = () => {
    const prev = timing === -1 ? sung[sung.length - 1] : [...sung].reverse().find((i) => i < (timing ?? 0));
    if (prev != null) setTiming(prev);
  };
  const keys = useRef({ mark, back });
  keys.current = { mark, back };
  const on = timing != null && active && open;
  useEffect(() => {
    if (!on) return;
    const k = (e: KeyboardEvent) => {
      if (typingIn(e.target) || forSlider(e) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      if (e.key === "ArrowDown") keys.current.mark();
      else if (e.key === "ArrowUp") keys.current.back();
      else setTiming(null);
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [on]);
  useEffect(() => {
    const el = list.current;
    const line = timing != null && timing >= 0 ? (el?.children[timing] as HTMLElement | undefined) : undefined;
    if (el && line) el.scrollTo({ top: line.offsetTop - el.clientHeight * 0.4, behavior: "smooth" });
  }, [timing]);

  const now = lineAt(lines, pos + EARLY, null);
  return (
    <div className="card lyrics-card">
      <div className="row">
        <button className="ghost" aria-expanded={open} onClick={() => (setOpen(!open), setTiming(null))}>
          {open ? "▾" : "▸"} <b>{t.lyrics}</b>
        </button>
        <span className="muted small">{sung.length ? t.lyricsCount.replace("{n}", String(sung.length)).replace("{t}", String(done)) : t.lyricsNone}</span>
        <div className="spacer" />
        {open && sung.length > 0 && timing == null && (
          <button className="primary" title={t.lyricsTimeHelp} onClick={(e) => (e.currentTarget.blur(), (fresh.current = true), setTiming(sung.find((i) => lines[i].t == null) ?? sung[0]))}>
            {t.lyricsTime}
          </button>
        )}
        {open && done > 0 && timing == null && (
          <button className="ghost" onClick={() => onAsk(t.lyricsClearAsk, t.lyricsClear, () => onChange(lines.map(({ text }) => ({ text })), true))}>
            {t.lyricsClear}
          </button>
        )}
        {open && timing != null && (
          <button onClick={() => setTiming(null)} title="Esc">
            ✓ {t.lyricsDone}
          </button>
        )}
      </div>
      {open && timing == null && (
        <textarea className="lyrics-text" value={lyricsText(lines)} placeholder={t.lyricsPh} aria-label={t.lyrics} onChange={(e) => onChange(retext(lines, e.target.value), false)} />
      )}
      {open && timing != null && (
        <>
          <div className="row lyrics-tap">
            {!playing && (
              <button className="primary" onClick={(e) => (e.currentTarget.blur(), onPlay())} title="Space">
                ▶ {t.play}
              </button>
            )}
            <button className="primary tap-line" disabled={timing < 0 || !playing} onClick={(e) => (e.currentTarget.blur(), mark())}>
              ↓ {timing < 0 ? t.lyricsAll : t.lyricsMark}
            </button>
            <button onClick={(e) => (e.currentTarget.blur(), back())} disabled={timing === sung[0]}>
              ↑ {t.lyricsBack}
            </button>
            <span className="muted small">{jumps ? t.lyricsJumps : t.lyricsTimeHelp}</span>
          </div>
          <div ref={list} className="lyrics-list">
            {lines.map((l, i) => (
              <button
                key={i}
                className={`ghost ${i === timing ? "next" : ""} ${i === now ? "now" : ""}`}
                disabled={!isSung(l)}
                onClick={(e) => {
                  e.currentTarget.blur();
                  setTiming(i);
                  if (l.t != null) onSeek(Math.max(0, l.t - 2));
                }}
              >
                <span className="at">{l.t != null ? formatTime(l.t) : isSung(l) ? "·" : ""}</span>
                {l.text || "\u00a0"}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
