// What the laptop and the tablets say to each other (the engine's stage.py passes it on).
import type { LyricLine } from "../api";
import type { Strings } from "../i18n";
import type { Row } from "./written";

/** the song on stage: sent when something about it changes */
export interface Show {
  set: string;
  songs: { pid: string; name: string; bpm: number | null; key: string | null }[];
  current: string | null;
  next: string | null;
  nextName: string;
  title: string;
  bpm: number | null;
  key: string | null;
  duration: number;
  theme: string;
  /** names of the blocks or loops, for "go to" */
  parts: string[];
  rows: (Row | null)[];
  /** the rows are an arrangement's blocks (or else loops) */
  arranged: boolean;
  /** the arrangement's blocks, where they are in the song (song seconds) */
  blocks: { start: number; end: number; name: string }[] | null;
  lyrics: LyricLine[];
  chords: [number, number, string][];
  /** which instrument sounds when: one character for each `GLOW` seconds, "1" = sounding */
  glow: Record<string, string>;
}
export const GLOW = 0.5;

/** where the music is: sent when it starts, stops, jumps or drifts. Times are ms since 1970
 *  on the laptop's clock; places are audio seconds (song seconds = audio seconds × ratio) */
export interface TimeLine {
  playing: boolean;
  /** at, from, to, part, pass */
  line: [number, number, number, number, number][];
  count: number[];
  pos: number; // where it stands while stopped (audio seconds)
  part: number;
  pass: number;
  ratio: number;
  period: number; // seconds per beat; 0: no beat known
  offset: number;
  bar: number; // beats in a bar
  /** a plain beat to set earphones by: starts at (ms), seconds per beat, how many */
  beat: [number, number, number] | null;
  holding: boolean;
  finishing: boolean;
}

export type AskKind = "song" | "again" | "goto" | "finish" | "key" | "tempo" | "hold" | "on" | "wait" | "level";
export type AskState = "waiting" | "accepted" | "declined" | "cancelled" | "unwanted" | "expired";
export interface Ask {
  id: string;
  kind: AskKind;
  arg: unknown;
  label: string;
  state: AskState;
}
export interface DeskAsk extends Ask {
  dev: string;
  name: string;
  role: Role;
  at: number;
  song: string | null;
  undo: string | null;
}
export type Role = "singer" | "band";
export interface Device {
  id: string;
  name: string;
  role: Role;
  here: number;
  ears: boolean;
}
export interface DeskState {
  on: boolean;
  code: string;
  port: number | null;
  urls: string[];
  devices: Device[];
  requests: DeskAsk[];
}

/** what somebody wants, in words */
export function askText(t: Strings, r: { kind: AskKind; arg: unknown; label: string }): string {
  const s: Record<AskKind, string> = {
    song: t.askSong,
    again: t.askAgain,
    goto: t.askGoto,
    finish: t.askFinish,
    hold: t.askHold,
    on: t.askOn,
    wait: t.askWait,
    key: r.arg === 1 ? t.askKeyUp : t.askKeyDown,
    tempo: r.arg === 1 ? t.askFaster : t.askSlower,
    level: { "me+": t.askMeUp, "me-": t.askMeDown, "music+": t.askMusicUp, "music-": t.askMusicDown, "click+": t.askClickUp, "click-": t.askClickDown }[String(r.arg)] ?? "",
  };
  return s[r.kind].replace("{name}", r.label);
}

/** the place in the music at `now` (laptop ms) */
export function placeAt(tl: TimeLine, now: number): { pos: number; part: number; pass: number; playing: boolean; count: number } {
  const still = { pos: tl.pos, part: tl.part, pass: tl.pass, playing: false, count: 0 };
  if (!tl.playing || !tl.line.length) return still;
  const beat = tl.period * 1000;
  const n = tl.count.length;
  const clicked = tl.count.filter((x) => x <= now).length;
  const count = clicked && now < tl.count[n - 1] + beat ? n - clicked + 1 : 0;
  const first = tl.line[0];
  if (now < first[0]) return { pos: first[1], part: first[3], pass: first[4], playing: true, count };
  for (const [at, from, to, part, pass] of tl.line) {
    const into = (now - at) / 1000;
    if (into < to - from) return { pos: from + Math.max(0, into), part, pass, playing: true, count };
  }
  // past everything that was known: the song is over
  const last = tl.line[tl.line.length - 1];
  return { pos: last[2], part: last[3], pass: last[4], playing: false, count: 0 };
}
