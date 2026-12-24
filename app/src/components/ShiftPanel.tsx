import { useEffect, useRef, useState } from "react";
import { useApp } from "../App";
import { api, stemLabel, type Project } from "../api";
import Confirm from "./Confirm";

const clock = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, "0")}`;

/** "1:23.5", "83.5" → seconds; NaN when it can't be read */
export function readClock(x: string): number {
  const p = x.trim().split(":").map(Number);
  return x.trim() === "" || p.length > 2 || p.some((n) => !(n >= 0)) ? NaN : p.length === 2 ? p[0] * 60 + p[1] : p[0];
}

/** Move a stem earlier or later, keep only a part of it, or put your own recording in its
 *  place. Every change is made from the stem as it came, so nothing is lost. */
export default function ShiftPanel({ project, stem, bpm, pos, onShifted }: { project: Project; stem: string; bpm: number | null; pos: number; onShifted: (p: Project) => void }) {
  const { t } = useApp();
  const cur = project.stem_shift?.[stem] ?? 0;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [typed, setTyped] = useState<string | null>(null);
  const [ref, setRef] = useState("");
  const [hint, setHint] = useState<{ shift: number; move: number; confidence: number } | null>(null);
  const others = project.stems.filter((s) => s.id !== stem && !project.stems.some((c) => c.parent === s.id));

  const trim = project.stem_trim?.[stem];
  const [from, setFrom] = useState(trim ? clock(trim[0]) : "");
  const [to, setTo] = useState(trim ? clock(trim[1]) : "");
  const mine = project.stem_swap?.[stem];
  const [ask, setAsk] = useState<{ message: string; action: string; run: () => void } | null>(null);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setFrom(trim ? clock(trim[0]) : "");
    setTo(trim ? clock(trim[1]) : "");
  }, [trim?.[0], trim?.[1]]); // eslint-disable-line react-hooks/exhaustive-deps

  const change = async (run: () => Promise<Project>) => {
    setBusy(true);
    setErr(null);
    setHint(null);
    try {
      onShifted(await run());
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const go = (seconds: number) => {
    const s = Math.round(Math.max(-60, Math.min(60, seconds)) * 1000) / 1000;
    if (Math.abs(s - cur) >= 0.0005) change(() => api.shiftStem(project.id, stem, s));
  };
  const cut = () => {
    const a = from.trim() ? readClock(from) : 0;
    const b = to.trim() ? readClock(to) : project.info.duration;
    if (!(a < b)) return setErr(t.trimBad);
    change(() => api.trimStem(project.id, stem, [a, b]));
  };
  const swap = (f: File) => change(async () => api.swapStem(project.id, stem, (await api.ownStemFile(f))[0].id));
  const pick = () => file.current?.click();
  const auto = async () => {
    setBusy(true);
    setErr(null);
    try {
      setHint(await api.alignStem(project.id, stem, ref || undefined));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const beat = bpm ? 60 / bpm : 0;
  const ms = Math.round(cur * 1000);

  return (
    <div className="shift-panel">
      <div className="row wrap" style={{ gap: 6 }}>
        <b>⇆ {t.shiftTitle}</b>
        <span className="muted">{t.shiftHelp}</span>
      </div>
      <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
        {beat > 0 && (
          <button disabled={busy} onClick={() => go(cur - beat)} title={`${t.shiftEarlier} ${t.shiftBeat}`}>
            ⟪ {t.shiftBeat}
          </button>
        )}
        <button disabled={busy} onClick={() => go(cur - 0.01)} title={`${t.shiftEarlier} 10 ms`}>
          ‹ 10 ms
        </button>
        <label className="row" style={{ gap: 4 }}>
          <input
            type="number"
            step={1}
            value={typed ?? String(ms)}
            onChange={(e) => setTyped(e.target.value)}
            onBlur={() => {
              if (typed !== null && typed.trim() !== "" && !isNaN(+typed)) go(+typed / 1000);
              setTyped(null);
            }}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            style={{ width: 84 }}
            aria-label="ms"
            disabled={busy}
          />
          <span className="muted">ms</span>
        </label>
        <button disabled={busy} onClick={() => go(cur + 0.01)} title={`${t.shiftLater} 10 ms`}>
          10 ms ›
        </button>
        {beat > 0 && (
          <button disabled={busy} onClick={() => go(cur + beat)} title={`${t.shiftLater} ${t.shiftBeat}`}>
            {t.shiftBeat} ⟫
          </button>
        )}
        <button className="ghost" disabled={busy || cur === 0} onClick={() => go(0)}>
          ↺ {t.shiftReset}
        </button>
        <div className="spacer" />
        {others.length > 0 && (
          <>
            <span className="muted">{t.shiftAutoWith}</span>
            <select value={ref} onChange={(e) => setRef(e.target.value)} disabled={busy}>
              <option value="">{t.shiftAllOthers}</option>
              {others.map((o) => (
                <option key={o.id} value={o.id}>
                  {stemLabel(project, o.id, t)}
                </option>
              ))}
            </select>
            <button disabled={busy} onClick={auto}>
              ✦ {t.shiftAuto}
            </button>
          </>
        )}
      </div>
      <div className="row wrap edit-line">
        <b>✂ {t.trimTitle}</b>
        <span className="muted">{t.trimHelp}</span>
        <div className="spacer" />
        <input value={from} placeholder={clock(0)} aria-label={t.trimFrom} disabled={busy} onChange={(e) => setFrom(e.target.value)} onKeyDown={(e) => e.key === "Enter" && cut()} />
        <button disabled={busy} title={t.trimHere} onClick={() => setFrom(clock(pos))}>
          {t.trimStartHere}
        </button>
        <span>→</span>
        <input value={to} placeholder={clock(project.info.duration)} aria-label={t.trimTo} disabled={busy} onChange={(e) => setTo(e.target.value)} onKeyDown={(e) => e.key === "Enter" && cut()} />
        <button disabled={busy} title={t.trimHere} onClick={() => setTo(clock(pos))}>
          {t.trimEndHere}
        </button>
        <button className="primary" disabled={busy || (!from.trim() && !to.trim())} onClick={cut}>
          {t.trimDo}
        </button>
        <button className="ghost" disabled={busy || !trim} onClick={() => change(() => api.trimStem(project.id, stem, []))}>
          ↺ {t.trimAll}
        </button>
      </div>
      <div className="row wrap edit-line">
        <b>🎙 {t.swapTitle}</b>
        <span className="muted">{mine ? t.swapNow.replace("{file}", mine) : t.swapHelp}</span>
        <div className="spacer" />
        <input
          ref={file}
          type="file"
          accept="audio/*,video/*"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) swap(f);
          }}
        />
        <button disabled={busy} onClick={() => (mine ? setAsk({ message: t.swapAgainAsk.replace("{file}", mine), action: t.swapDo, run: pick }) : pick())}>
          {t.swapDo}
        </button>
        {mine && (
          <button className="ghost" disabled={busy} onClick={() => setAsk({ message: t.swapBackAsk.replace("{file}", mine), action: t.swapBack, run: () => change(() => api.unswapStem(project.id, stem)) })}>
            ↺ {t.swapBack}
          </button>
        )}
      </div>
      {ask && <Confirm message={ask.message} action={ask.action} onNo={() => setAsk(null)} onYes={() => (setAsk(null), ask.run())} />}
      {busy && <div className="muted" style={{ marginTop: 6 }}>{t.shiftMoving}</div>}
      {hint && !busy && (
        <div className="row wrap" style={{ gap: 8, marginTop: 8 }}>
          <span>
            {t.shiftSuggest
              .replace("{ms}", `${hint.move > 0 ? "+" : ""}${Math.round(hint.move * 1000)}`)
              .replace("{sure}", hint.confidence >= 0.5 ? t.shiftSure : t.shiftUnsure)}
          </span>
          {Math.abs(hint.move) >= 0.001 && (
            <button className={hint.confidence >= 0.5 ? "primary" : ""} onClick={() => go(hint.shift)}>
              {t.shiftApply}
            </button>
          )}
        </div>
      )}
      {err && <div className="error-text">{err}</div>}
    </div>
  );
}
