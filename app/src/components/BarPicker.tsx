import { useEffect, useState } from "react";
import { useApp } from "../App";
import { api, playStems, type LoopDef, type Project, type SongPart } from "../api";
import { autoBounds } from "../audio/bounds";

/** "Whole song" or only the bars you pick. Bar 1 is the same one as in Sections & arrangement. */
export default function BarPicker({ project, onChange }: { project: Project; onChange: (p: SongPart | null) => void }) {
  const { t } = useApp();
  const [song, setSong] = useState<{ start: number; bar: number; count: number; sections: LoopDef[] } | null>(null);
  const [on, setOn] = useState(false);
  const [from, setFrom] = useState("1");
  const [to, setTo] = useState("8");
  useEffect(() => {
    let gone = false;
    Promise.all([api.grid(project.id), api.peaks(project.id), api.arrange(project.id)])
      .then(([g, pk, a]) => {
        if (gone || !g.bpm) return;
        const start = a.song?.start ?? autoBounds(pk, playStems(project), project.info.duration, { bpm: g.bpm, offset: g.offset }).start;
        const bar = ((a.song?.beatsPerBar ?? 4) * 60) / g.bpm;
        const count = Math.max(1, Math.ceil((project.info.duration - start) / bar - 0.02));
        setSong({ start, bar, count, sections: a.song?.sections ?? [] });
        setTo((x) => String(Math.min(+x, count)));
      })
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, [project.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const a = Math.round(+from);
  const b = Math.round(+to);
  const good = !!song && a >= 1 && b >= a && b <= song.count;
  useEffect(() => {
    if (!on || !song || !good) return onChange(null);
    onChange({ start: song.start + (a - 1) * song.bar, end: song.start + b * song.bar, name: t.barsFile.replace("{a}", String(a)).replace("{b}", String(b)) });
  }, [on, song, a, b, good]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!song) return null; // no beat was found: nothing to count bars with
  return (
    <div className="field bar-picker">
      <span className="muted">{t.barsWhat}</span>
      <div>
        <div className="chips">
          <button className={on ? "" : "on"} aria-pressed={!on} onClick={() => setOn(false)}>
            {t.barsAll}
          </button>
          <button className={on ? "on" : ""} aria-pressed={on} onClick={() => setOn(true)}>
            {t.barsSome}
          </button>
        </div>
        {on && (
          <div className="row bars-row">
            <input type="number" min={1} max={song.count} value={from} aria-label={t.barsFrom} onChange={(e) => setFrom(e.target.value)} />
            <span>→</span>
            <input type="number" min={1} max={song.count} value={to} aria-label={t.barsTo} onChange={(e) => setTo(e.target.value)} />
            <span className={good ? "muted small" : "error-text"}>
              {good ? t.barsLength.replace("{n}", String(b - a + 1)).replace("{s}", ((b - a + 1) * song.bar).toFixed(1)) : t.barsBad.replace("{n}", String(song.count))}
            </span>
            {song.sections.map((s, i) => (
              <button
                key={s.id}
                className="small"
                style={{ borderColor: s.color }}
                onClick={() => {
                  const first = Math.min(song.count, Math.max(1, Math.round((s.start - song.start) / song.bar) + 1));
                  setFrom(String(first));
                  setTo(String(Math.min(song.count, Math.max(first, Math.round((s.end - song.start) / song.bar)))));
                }}
              >
                {s.name?.trim() || `${t.section} ${i + 1}`}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
