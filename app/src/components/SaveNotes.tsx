import { useEffect, useState } from "react";
import { useApp } from "../App";
import { api, stemLabel, type Chord } from "../api";
import { chordChart, songBars } from "../audio/bars";
import { moveChord, usesFlats } from "../audio/names";

/** Save what is shown as a MIDI file and, for the chords, as a chord chart, in the tempo and key you hear. */
export default function SaveNotes({ pid, what, chords, songKey, semitones, bpm }: { pid: string; what: string; chords?: Chord[]; songKey?: string | null; semitones: number; bpm?: number | null }) {
  const { t } = useApp();
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => setSaved(null), [pid, what, bpm, semitones]);

  const run = async (kind: "midi" | "text") => {
    setBusy(true);
    setErr(null);
    setSaved(null);
    try {
      const p = await api.project(pid);
      let text: string | undefined;
      if (kind === "text") {
        const bars = await songBars(p);
        if (!bars) throw new Error(t.chartNoBeat);
        const flats = usesFlats(songKey, semitones);
        const tempo = bpm ?? p.bpm;
        const about = [songKey && `${t.key}: ${moveChord(songKey, semitones, flats)}`, tempo && `${Math.round(tempo * 100) / 100} BPM`].filter(Boolean).join("   ");
        text = chordChart([p.name, about, t.chartNote], chords ?? [], bars, (c) => moveChord(c, semitones, flats));
      }
      const label = what === "chords" ? t.hearChords : stemLabel(p, what, t);
      const r = await api.saveNotes(pid, { what, kind, label, text, bpm: bpm ?? undefined, semitones });
      setSaved(r.paths[0]);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className="save-notes">
      {err && <span className="error-text">{err}</span>}
      {saved && (
        <button className="small ghost" title={saved} onClick={() => api.reveal(saved)}>
          ✓ {t.showInFolder}
        </button>
      )}
      <button className="small" disabled={busy} title={t.midiHelp} onClick={() => run("midi")}>
        ⬇ MIDI
      </button>
      {chords && (
        <button className="small" disabled={busy} title={t.chartHelp} onClick={() => run("text")}>
          ⬇ {t.chart}
        </button>
      )}
    </span>
  );
}
