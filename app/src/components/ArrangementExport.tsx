import { useEffect, useRef, useState } from "react";
import { useApp } from "../App";
import { api, stemLabel, type ExportFormat, type LiveSong, type Project } from "../api";
import type { LivePlayer } from "../audio/LivePlayer";
import { FormatPicker, Saved } from "./ExportDialogs";

const CEILING = 0.98; // loudest sample allowed in the file (about -0.2 dB)

/** Save the arrangement as one file: the blocks in order, with repeats, levels and drawn lines. */
export default function ArrangementExport({ player, song, project, name, onClose }: { player: LivePlayer; song: LiveSong; project: Project; name: string; onClose: () => void }) {
  const { t, settings } = useApp();
  const [fmt, setFmt] = useState<ExportFormat>(settings!.export);
  const [holds, setHolds] = useState(2);
  const [step, setStep] = useState<{ done: number; saving: boolean } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<{ paths: string[]; folder: string; turnedDown: number } | null>(null);
  const run = useRef(0); // a new number stops the export that is running
  useEffect(() => () => void run.current++, []);
  const close = () => {
    run.current++;
    onClose();
  };
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && closeRef.current();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);

  const blocks = player.arrangement ?? [];
  const onHold = blocks.filter((b) => (b.repeats ?? 1) <= 0).length;
  const seconds = blocks.reduce((sum, b) => sum + (b.end - b.start) * ((b.repeats ?? 1) > 0 ? (b.repeats ?? 1) : holds), 0);
  const silent = player.ids.filter((id) => !player.audible(id));

  const save = async () => {
    const mine = ++run.current;
    const stopped = () => run.current !== mine;
    setErr(null);
    setResult(null);
    setStep({ done: 0, saving: false });
    try {
      const r = await player.renderArrangement(holds, (done) => !stopped() && setStep({ done, saving: false }), stopped);
      if (!r || stopped()) return;
      setStep({ done: 1, saving: true });
      const gain = r.peak > CEILING ? CEILING / r.peak : 1;
      const saved = await api.exportArrangement(project.id, r.wav, name, fmt, gain, song.bpm, song.semitones);
      if (!stopped()) setResult({ ...saved, turnedDown: gain < 1 ? -20 * Math.log10(gain) : 0 });
    } catch (e) {
      if (!stopped()) setErr((e as Error).message);
    } finally {
      if (!stopped()) setStep(null);
    }
  };

  return (
    <div className="backdrop" onClick={() => !step && close()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label={t.arrExport} onClick={(e) => e.stopPropagation()}>
        <h2>
          ⬇ {t.arrExport} · {name}
        </h2>
        <p className="muted">{t.arrExportHelp}</p>
        <div className="arr-export-info">
          {t.arrExportLength.replace("{n}", String(blocks.length)).replace("{time}", clock(seconds))}
          {silent.length > 0 && <div className="muted">{t.arrExportMuted.replace("{stems}", silent.map((s) => stemLabel(project, s, t)).join(", "))}</div>}
        </div>
        {onHold > 0 && (
          <div className="field">
            <span className="muted">{t.arrExportHolds}</span>
            <div className="chips">
              {[1, 2, 4, 8].map((n) => (
                <button key={n} disabled={!!step} className={holds === n ? "on" : ""} onClick={() => setHolds(n)}>
                  ×{n}
                </button>
              ))}
            </div>
          </div>
        )}
        <FormatPicker value={fmt} onChange={setFmt} t={t} />
        {step && (
          <div className="progress" style={{ marginTop: 14 }} role="progressbar" aria-valuenow={Math.round(step.done * 100)}>
            <div style={{ width: `${step.done * 100}%` }} />
          </div>
        )}
        {err && <div className="error-text">{err}</div>}
        {result && result.turnedDown > 0.05 && <div className="muted" style={{ marginTop: 10 }}>{t.arrExportQuieter.replace("{db}", result.turnedDown.toFixed(1))}</div>}
        {result && <Saved result={result} t={t} />}
        <div className="row" style={{ justifyContent: "flex-end", marginTop: 16 }}>
          {/* once the file is being written it can't be taken back, so no Cancel then */}
          <button className="ghost" disabled={step?.saving} onClick={step ? () => (run.current++, setStep(null)) : close}>
            {step ? t.cancel : t.back}
          </button>
          <button className="primary" disabled={!!step || !blocks.length} onClick={save}>
            {step ? (step.saving ? t.saving_ : `${Math.round(step.done * 100)} %`) : t.save}
          </button>
        </div>
      </div>
    </div>
  );
}

const clock = (s: number) => `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, "0")}`;
