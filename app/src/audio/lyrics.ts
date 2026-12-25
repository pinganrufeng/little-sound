// The words of a song, line by line, each with the moment it starts.
import type { LoopDef, LyricLine } from "../api";

/** "[Chorus]" on a line of its own: a heading, not something to sing */
export const isHeading = (text: string) => /^\s*[[【].*[\]】]\s*$/.test(text);
export const isSung = (l: LyricLine) => !!l.text.trim() && !isHeading(l.text);

const STAMP = /\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g;

/** Pasted text becomes lines. Lines that carry times already ([01:23.45], as in .lrc files) keep them. */
export function parseLyrics(text: string): LyricLine[] {
  const rows = text.replace(/\r\n?/g, "\n").split("\n");
  if (!rows.some((r) => /^\s*\[\d{1,3}:\d{1,2}([.:]\d{1,3})?\]/.test(r))) return rows.map((r) => ({ text: r }));
  const out: LyricLine[] = [];
  for (const r of rows) {
    const times = [...r.matchAll(STAMP)].map((m) => +m[1] * 60 + parseFloat(m[2].replace(":", ".")));
    const words = r.replace(STAMP, "").trim();
    if (words && !/^\[[a-z]+:.*\]$/i.test(words)) for (const t of times.length ? times : [undefined]) out.push({ text: words, ...(t != null ? { t } : {}) });
  }
  // a line written once with several times is sung several times
  return out.every((l) => l.t != null) ? out.sort((a, b) => a.t! - b.t!) : out;
}

/** The words were edited: every line that is still there keeps its time. */
export function retext(before: LyricLine[], text: string): LyricLine[] {
  const now = parseLyrics(text);
  if (now.some((l) => l.t != null)) return now;
  // the longest run of lines both have, in order; between two of those, the same number of
  // lines means words were corrected inside them
  const n = before.length;
  const m = now.length;
  const len = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) len[i][j] = before[i].text === now[j].text ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1]);
  const pairs: [number, number][] = [];
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (before[i].text === now[j].text) pairs.push([i++, j++]);
    else if (len[i + 1][j] >= len[i][j + 1]) i++;
    else j++;
  }
  const times = new Map<number, number | undefined>();
  let [i0, j0] = [0, 0];
  for (const [i, j] of [...pairs, [n, m]]) {
    if (i - i0 === j - j0) for (let k = 0; k < i - i0; k++) times.set(j0 + k, before[i0 + k].t);
    if (j < m) times.set(j, before[i].t);
    [i0, j0] = [i + 1, j + 1];
  }
  return now.map((l, j) => (times.get(j) != null && isSung(l) ? { ...l, t: times.get(j) } : l));
}

export const lyricsText = (l: LyricLine[] | undefined) => (l ?? []).map((x) => x.text).join("\n");

export interface ShownLine {
  text: string;
  t?: number;
  /** the block of the arrangement it is sung in */
  block?: number;
  heading?: boolean;
}

/** The lines as they will be sung: following the arrangement if there is one, so the line
 *  below is always the next one to sing, also after a jump. */
export function sungOrder(lines: LyricLine[], blocks: { section?: LoopDef; name: string }[] | null): ShownLine[] {
  if (!blocks?.length || !lines.some((l) => l.t != null))
    return lines.map((l) => (isHeading(l.text) ? { text: l.text.trim().slice(1, -1), heading: true } : { text: l.text, t: l.t }));
  // a line without a time belongs with the timed line before it
  let last: number | undefined;
  const at = lines.filter(isSung).map((l) => ({ ...l, near: (last = l.t ?? last) }));
  return blocks.flatMap(({ section, name }, block) => {
    if (!section) return [];
    const own = at.filter((l) => l.near != null && l.near >= section.start - 0.3 && l.near < section.end - 0.3);
    return [{ text: name, heading: true, block }, ...own.map((l) => ({ text: l.text, t: l.t, block }))];
  });
}

/** Which line is being sung at `pos` (song seconds): the one that started last. -1: none yet. */
export function lineAt(shown: ShownLine[], pos: number, block: number | null): number {
  let best = -1;
  shown.forEach((l, i) => {
    if (l.t == null || (block != null && l.block !== block) || l.t > pos) return;
    if (best < 0 || l.t >= shown[best].t!) best = i;
  });
  return best;
}
