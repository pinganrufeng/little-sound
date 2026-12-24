import type { Grid } from "../components/LoopTimeline";

/** Where the music really starts (snapped back to its beat) and stops, from the stem peaks. */
export function autoBounds(pk: Record<string, number[]> | undefined, stems: string[], duration: number, grid: Grid | null) {
  const ids = stems.filter((s) => pk?.[s]?.length);
  if (!pk || !ids.length || !duration) return { start: 0, end: duration };
  const n = pk[ids[0]].length;
  const mix = new Array(n).fill(0);
  for (const s of ids) for (let i = 0; i < n; i++) mix[i] = Math.max(mix[i], pk[s][i] || 0);
  const top = Math.max(...mix);
  if (top <= 0) return { start: 0, end: duration };
  const thr = Math.max(0.004, top * 0.04);
  let i0 = mix.findIndex((v) => v > thr);
  let i1 = n - 1;
  while (i1 > 0 && mix[i1] <= thr) i1--;
  if (i0 < 0) i0 = 0;
  const t0 = (i0 / n) * duration;
  const t1 = Math.min(duration, ((i1 + 1) / n) * duration + 0.4);
  let start = Math.max(0, t0 - 0.02);
  if (grid) {
    // the beat at (or just before) the first sound: a pickup note is kept, silence is not
    const period = 60 / grid.bpm;
    const b = grid.offset + Math.floor((t0 + 0.06 - grid.offset) / period) * period;
    start = Math.max(0, b);
  }
  return { start: start < 0.15 ? 0 : start, end: t1 > duration - 0.3 ? duration : t1 };
}
