import { api, playStems, type Chord, type LoopDef, type Project } from "../api";
import { autoBounds } from "./bounds";

/** Where the bars of a song are. Bar 1 is the same one as in Sections & arrangement. */
export interface SongBars {
  start: number;
  bar: number; // seconds
  count: number;
  sections: LoopDef[];
}

/** null when no beat was found: nothing to count bars with */
export async function songBars(project: Project): Promise<SongBars | null> {
  const [g, pk, a] = await Promise.all([api.grid(project.id), api.peaks(project.id), api.arrange(project.id)]);
  if (!g.bpm) return null;
  const start = a.song?.start ?? autoBounds(pk, playStems(project), project.info.duration, { bpm: g.bpm, offset: g.offset }).start;
  const bar = ((a.song?.beatsPerBar ?? 4) * 60) / g.bpm;
  return { start, bar, count: Math.max(1, Math.ceil((project.info.duration - start) / bar - 0.02)), sections: a.song?.sections ?? [] };
}

/** The chords as text, four bars to a line: "| Am      | F   G   |". A bar without a new
 *  chord repeats the one that is still sounding, so any line can be played on its own. */
export function chordChart(head: string[], chords: Chord[], bars: SongBars, name: (c: string) => string): string {
  const cells: string[] = [];
  const near = bars.bar / 8; // a chord that changes a touch before the bar line belongs to the new bar
  for (let k = 0; k < bars.count; k++) {
    const a = bars.start + k * bars.bar;
    const here = chords.filter((c) => c[1] > a + near && c[0] < a + bars.bar - near).map((c) => name(c[2]) || "-");
    cells.push(here.filter((c, i) => c !== here[i - 1]).join("  ") || "-");
  }
  const titles = new Map<number, string>();
  bars.sections.forEach((s) => {
    const k = Math.max(0, Math.round((s.start - bars.start) / bars.bar));
    if (s.name?.trim()) titles.set(k, s.name.trim());
  });
  const wide = Math.max(8, ...cells.map((c) => c.length));
  const out = [...head, ""];
  let row: string[] = [];
  let first = 1;
  const flush = () => {
    if (row.length) out.push(`${String(first).padStart(3)} | ${row.map((c) => c.padEnd(wide)).join(" | ")} |`);
    row = [];
  };
  cells.forEach((c, k) => {
    if (titles.has(k)) {
      flush();
      if (out[out.length - 1]) out.push("");
      out.push(`[${titles.get(k)}]`);
    }
    if (!row.length) first = k + 1;
    row.push(c);
    if (row.length === 4) flush();
  });
  flush();
  return out.join("\n") + "\n";
}
