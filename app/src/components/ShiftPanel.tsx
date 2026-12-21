import { useState } from "react";
import { useApp } from "../App";
import { api, stemLabel, type Project } from "../api";

/** Move one of your own stems earlier or later. Every change is made from the stem
 *  as imported, so nothing is lost; Reset puts it back. */
export default function ShiftPanel({ project, stem, bpm, onShifted }: { project: Project; stem: string; bpm: number | null; onShifted: (p: Project) => void }) {
  const { t } = useApp();
  const cur = project.stem_shift?.[stem] ?? 0;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [typed, setTyped] = useState<string | null>(null);
  const [ref, setRef] = useState("");
  const [hint, setHint] = useState<{ shift: number; move: number; confidence: number } | null>(null);
  const others = project.stems.filter((s) => s.id !== stem && !project.stems.some((c) => c.parent === s.id));

  const go = async (seconds: number) => {
    const s = Math.round(Math.max(-60, Math.min(60, seconds)) * 1000) / 1000;
    if (Math.abs(s - cur) < 0.0005) return;
    setBusy(true);
    setErr(null);
    setHint(null);
    try {
      onShifted(await api.shiftStem(project.id, stem, s));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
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
