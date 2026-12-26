// The song written out in words, "Intro · Verse twice · Coda": shared by Live mode and the tablets.
import type { Strings } from "../i18n";

export interface Row {
  key: string;
  name: string;
  color: string;
  times: number; // 0: until somebody goes on
}
export interface WrittenPart extends Row {
  first: number;
  last: number;
  /** which time through it is, from 1; 0: not playing now */
  pass: number;
}

/** The same part several times in a row is written once (`join`: blocks of an arrangement). */
export function writtenParts(rows: (Row | null)[], join: boolean, here: number, passNow: number): WrittenPart[] {
  const out: WrittenPart[] = [];
  rows.forEach((row, i) => {
    if (!row) return;
    const hold = row.times <= 0;
    const before = out[out.length - 1];
    const joins = join && before && before.key === row.key && before.last === i - 1 && !hold && before.times > 0;
    const part = joins ? before : { ...row, times: 0, first: i, last: i, pass: 0 };
    if (!joins) out.push(part);
    if (i === here) part.pass = part.times + passNow + 1;
    part.last = i;
    part.times += hold ? 0 : row.times;
  });
  return out;
}

export const howOften = (n: number, t: Strings) => (n === 1 ? "" : n === 2 ? t.onceTwice : n <= 0 ? t.untilNext : t.timesWord.replace("{n}", String(n)));
