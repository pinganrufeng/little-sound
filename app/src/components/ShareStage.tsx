// The laptop's side of the shared stage: turning it on, who is there, and their requests.
import { useEffect, useMemo, useRef, useState } from "react";
import qrcode from "qrcode-generator";
import { api, stageEvents } from "../api";
import { useApp } from "../App";
import type { LivePlayer } from "../audio/LivePlayer";
import { ClockSync } from "../audio/clocksync";
import { askText, type AskKind, type DeskAsk, type DeskState, type Show, type TimeLine } from "../audio/stage";
import Confirm from "./Confirm";

const OFF: DeskState = { on: false, code: "", port: null, urls: [], devices: [], requests: [] };

/** Who is connected and what they ask, kept up to date while sharing is on. */
export function useDesk(used: boolean) {
  const [desk, setDesk] = useState<DeskState>(OFF);
  useEffect(() => {
    if (used) api.stage().then(setDesk, () => {}); // still on from before, if the window was reloaded
  }, [used]);
  useEffect(() => {
    if (!desk.on) return;
    const es = stageEvents();
    es.onmessage = (e) => setDesk(JSON.parse(e.data));
    return () => es.close();
  }, [desk.on]);
  return [desk, setDesk] as const;
}

/** Tell the tablets what is on stage and where the music is. */
export function useStageFeed(on: boolean, show: Show | null, player: LivePlayer | null, ratio: number) {
  const text = on && show ? JSON.stringify(show) : "";
  useEffect(() => {
    if (!text) return;
    const later = window.setTimeout(() => api.stagePut("show", JSON.parse(text)).catch(() => {}), 60);
    return () => window.clearTimeout(later);
  }, [text]);

  const latest = useRef({ ratio });
  latest.current = { ratio };
  useEffect(() => {
    if (!on || !player) return;
    let sent: TimeLine | null = null;
    let busy = false;
    let maps: number[] = [];
    // times are sent in the engine's clock, the one the tablets measure theirs against
    const clock = new ClockSync(async () => (await api.stageTime()).t);
    clock.measure(5);
    const again = window.setInterval(() => clock.measure(2), 10_000);
    const look = () => {
      if (busy || clock.spread < 0) return;
      // the sound card's clock against the computer's: single readings jump about a little
      const m = player.heardAt(0);
      if (maps.length && Math.abs(m - maps[maps.length - 1]) > 40) maps = [];
      maps = [...maps.slice(-14), m];
      const zero = [...maps].sort((a, b) => a - b)[maps.length >> 1];
      const ms = (t: number) => Math.round((zero + clock.offset + t * 1000) * 10) / 10;
      const cut = (x: number) => Math.round(x * 1e5) / 1e5;
      const { period, offset, beatsPerBar } = player.metro;
      const now: TimeLine = {
        playing: player.playing,
        line: player.forecast().map((s) => [ms(s.at), cut(s.from), cut(s.to), s.part, s.pass]),
        count: player.playing ? player.countTimes.map(ms) : [],
        pos: player.playing ? 0 : cut(player.position()),
        part: player.playing ? -1 : player.partNow(),
        pass: player.playing ? 0 : player.passNow(),
        ratio: latest.current.ratio,
        period: player.hasBeat ? period : 0,
        offset,
        bar: beatsPerBar,
        beat: player.beat && [ms(player.beat.at), player.beat.period, player.beat.n],
        holding: player.holding,
        finishing: player.finishing,
      };
      if (sent && sameLine(sent, now)) return;
      sent = now;
      busy = true;
      api
        .stagePut("time", now)
        .catch(() => (sent = null)) // try again at the next look
        .finally(() => (busy = false));
    };
    look();
    const every = window.setInterval(look, 100);
    return () => {
      window.clearInterval(every);
      window.clearInterval(again);
      // the set was closed: the tablets must not play on by themselves
      if (sent?.playing) api.stagePut("time", { ...sent, playing: false, line: [], count: [] }).catch(() => {});
    };
  }, [on, player]);
}

/** Would the tablets do the same with both? Then there is nothing to send. */
function sameLine(a: TimeLine, b: TimeLine): boolean {
  const rest = (x: TimeLine) => JSON.stringify([x.playing, x.pos, x.part, x.pass, x.ratio, x.period, x.offset, x.bar, x.holding, x.finishing, x.count.length, x.beat?.slice(1)]);
  if (rest(a) !== rest(b)) return false;
  if (a.beat && b.beat && Math.abs(a.beat[0] - b.beat[0]) > 5) return false;
  if (!b.line.length) return !a.line.length || !b.playing;
  if (a.count.some((x, i) => Math.abs(x - b.count[i]) > 5)) return false;
  // leave out what has been heard since; ends are compared, because a start can be cut off
  const end = (s: TimeLine["line"][0]) => s[0] + (s[2] - s[1]) * 1000;
  const skip = a.line.findIndex((s) => Math.abs(end(s) - end(b.line[0])) < 5);
  if (skip < 0) return false;
  const old = a.line.slice(skip);
  if (b.line.length > old.length && old.length < 24) return false; // the plan is running short
  return old.every((s, i) => {
    const n = b.line[i];
    return n ? Math.abs(end(s) - end(n)) < 5 && Math.abs(s[2] - n[2]) < 1e-3 && s[3] === n[3] && s[4] === n[4] : false;
  });
}

function Qr({ text }: { text: string }) {
  const { path, size } = useMemo(() => {
    const q = qrcode(0, "M");
    q.addData(text);
    q.make();
    const n = q.getModuleCount();
    let path = "";
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) path += `M${x + 4},${y + 4}h1v1h-1z`;
    return { path, size: n + 8 };
  }, [text]);
  return (
    <svg className="qr" viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" role="img" aria-label="QR">
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}

export function ShareDialog({ desk, player, setDesk, onClose }: { desk: DeskState; player: LivePlayer | null; setDesk: (d: DeskState) => void; onClose: () => void }) {
  const { t } = useApp();
  const [which, setWhich] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ask, setAsk] = useState<"code" | "stop" | null>(null);
  const run = async (what: "start" | "stop" | "code") => {
    setBusy(true);
    setErr(null);
    try {
      setDesk(await api.stageDo(what));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => () => player?.stopBeat(), [player]);
  const asking = useRef(false);
  asking.current = !!ask;
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || asking.current) return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const here = desk.devices.filter((d) => d.here > 0);
  const url = desk.urls[Math.min(which, desk.urls.length - 1)];
  return (
    <div className="backdrop" onClick={onClose}>
      <div className="dialog share-dialog" role="dialog" aria-modal="true" aria-label={t.shareTitle} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.key !== "Escape" && e.stopPropagation()}>
        <h2>{t.shareTitle}</h2>
        <p className="muted">{t.shareHelp}</p>
        {err && <p className="error-text">{err}</p>}
        {!desk.on ? (
          <>
            <ul className="share-notes">
              <li>{t.shareWifi}</li>
              <li>{t.shareFirewall}</li>
            </ul>
            <div className="row">
              <button className="primary" autoFocus disabled={busy} onClick={() => run("start")}>
                {t.shareStart}
              </button>
              <button className="ghost" onClick={onClose}>
                {t.close}
              </button>
            </div>
          </>
        ) : (
          <>
            {url ? (
              <div className="share-now">
                <Qr text={url} />
                <div>
                  <b>{t.shareScan}</b>
                  <p className="share-url">{url}</p>
                  <p className="muted small">{t.shareCode.replace("{code}", desk.code)}</p>
                  {desk.urls.length > 1 && (
                    <>
                      <p className="muted small">{t.shareOther}</p>
                      <div className="chips">
                        {desk.urls.map((u, i) => (
                          <button key={u} className={i === which ? "on" : ""} aria-pressed={i === which} onClick={() => setWhich(i)}>
                            {new URL(u).hostname}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                  <p className="muted small">{t.shareTrouble}</p>
                </div>
              </div>
            ) : (
              <p className="warn">{t.shareNoWifi}</p>
            )}
            <h3>{here.length ? t.shareHere.replace("{n}", String(here.length)) : t.shareNobody}</h3>
            <ul className="share-people">
              {desk.devices.map((d) => (
                <li key={d.id} className={d.here ? "" : "off"}>
                  <b>{d.name || (d.role === "singer" ? t.roleSinger : t.roleBand)}</b>
                  <span className="muted">
                    {d.role === "singer" ? t.roleSinger : t.roleBand}
                    {d.ears && ` · 🎧 ${t.shareEars}`}
                    {!d.here && ` · ${t.shareGone}`}
                  </span>
                </li>
              ))}
            </ul>
            {here.length > 0 && player && !player.playing && (
              <div className="row share-beat">
                <button className={player.beat ? "on" : ""} aria-pressed={!!player.beat} onClick={() => (player.beat ? player.stopBeat() : player.startBeat())}>
                  {player.beat ? `■ ${t.shareBeatStop}` : `▶ ${t.shareBeat}`}
                </button>
                <span className="muted small">{t.shareBeatHelp}</span>
              </div>
            )}
            <div className="row">
              <button className="primary" onClick={onClose}>
                {t.shareDone}
              </button>
              <div className="spacer" />
              <button className="ghost" disabled={busy} title={t.shareNewCodeHelp} onClick={() => setAsk("code")}>
                {t.shareNewCode}
              </button>
              <button className="ghost" disabled={busy} onClick={() => (here.length ? setAsk("stop") : run("stop"))}>
                {t.shareStop}
              </button>
            </div>
          </>
        )}
      </div>
      {ask && (
        <Confirm
          safe
          message={ask === "code" ? t.shareNewCodeAsk : t.shareStopAsk}
          action={ask === "code" ? t.shareNewCode : t.shareStop}
          onNo={() => setAsk(null)}
          onYes={() => (setAsk(null), run(ask))}
        />
      )}
    </div>
  );
}

const ONLY_SEEN: AskKind[] = ["wait", "level"]; // nothing for the app to do: you do it

/** The requests, on top of the page. The first one also listens to Y and N. */
export function AskBars({ desk, setDesk, active, onAccept, onUndo }: { desk: DeskState; setDesk: (d: DeskState) => void; active: boolean; onAccept: (r: DeskAsk) => string | null | undefined; onUndo: (r: DeskAsk) => void }) {
  const { t } = useApp();
  // what needs you first, oldest first; what was taken back stays until you have seen it
  const order = { waiting: 0, unwanted: 1, cancelled: 2, expired: 3 } as Record<string, number>;
  const list = desk.requests.filter((r) => r.state in order).sort((a, b) => order[a.state] - order[b.state] || a.at - b.at);
  const first = list[0];
  const since = useRef({ key: "", at: 0 });
  const key = first ? first.id + first.state : "";
  if (since.current.key !== key) since.current = { key, at: performance.now() };

  const answer = (r: DeskAsk, state: "accepted" | "declined" | "gone", undo: string | null = null) => api.stageAnswer(r.id, state, undo).then(setDesk);
  const yes = async (r: DeskAsk) => {
    if (r.state === "cancelled") return answer(r, "gone").catch(() => {});
    if (r.state === "unwanted") return onUndo(r), answer(r, "gone").catch(() => {});
    // the engine decides first: taken back a moment ago means nothing changes here
    try {
      await answer(r, "accepted");
    } catch {
      return;
    }
    const undo = onAccept(r);
    if (undo) await api.stageAnswer(r.id, "undo", undo).then(setDesk, () => {});
  };
  const no = (r: DeskAsk) => answer(r, r.state === "waiting" ? "declined" : "gone").catch(() => {});
  const act = useRef({ yes, no, first });
  act.current = { yes, no, first };
  useEffect(() => {
    if (!active || !key) return;
    const k = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const c = e.key.toLowerCase();
      if (c !== "y" && c !== "n") return;
      e.preventDefault();
      e.stopPropagation();
      // it changed under your finger: that press was meant for what stood here before
      if (performance.now() - since.current.at < 500 || !act.current.first) return;
      (c === "y" ? act.current.yes : act.current.no)(act.current.first);
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [active, key]);

  if (!list.length) return null;
  return (
    <div className="ask-bars" role="status" aria-live="polite">
      {list.map((r) => {
        const who = r.name || (r.role === "singer" ? t.roleSinger : t.roleBand);
        const what = askText(t, r);
        const head = { waiting: who, cancelled: t.askCancelled, unwanted: t.askUnwanted.replace("{who}", who), expired: t.askExpired }[r.state as "waiting"];
        const buttons: [string, () => void, boolean][] =
          r.state === "waiting"
            ? ONLY_SEEN.includes(r.kind)
              ? [[t.askSeen, () => yes(r), true]]
              : [
                  [t.askAccept, () => yes(r), true],
                  [t.askNotNow, () => no(r), false],
                ]
            : r.state === "unwanted"
              ? [
                  [t.askGoBack, () => yes(r), true],
                  [t.askKeep, () => no(r), false],
                ]
              : r.state === "expired" && r.kind === "song"
                ? [
                    [t.askAnyway, () => yes(r), false],
                    [t.askSeen, () => no(r), true],
                  ]
                : [[t.askSeen, () => no(r), true]];
        return (
          <div key={r.id} className={`ask-bar card ${r.state} ${r === first ? "first" : ""}`}>
            <div>
              <span className="who">{head}</span>
              <b>{r.state === "waiting" ? what : `${who}: ${what}`}</b>
            </div>
            <div className="spacer" />
            {buttons.map(([label, run, main]) => (
              <button key={label} className={main ? "primary" : ""} onClick={(e) => (e.currentTarget.blur(), run())}>
                {label}
                {r === first && (r.state === "waiting" || r.state === "unwanted") && <kbd>{label === t.askNotNow || label === t.askKeep ? "N" : "Y"}</kbd>}
              </button>
            ))}
          </div>
        );
      })}
    </div>
  );
}
