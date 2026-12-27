// Talks to the local separation engine (127.0.0.1 only, per-launch token).

import type { AskKind, DeskState, Show, TimeLine } from "./audio/stage";
import type { Controls } from "./audio/controls";

export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

let base = "";
let token = "";

export interface EngineInfo {
  port: number;
  token: string;
}

/** Ask the desktop app to start a fresh engine (after it stopped or never came up). */
export async function restartEngine(): Promise<void> {
  if (!isTauri) return;
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("restart_engine");
}

/** Close the app, install the downloaded update and open the new version. */
export async function installUpdate(path: string): Promise<void> {
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("install_update", { path });
}

/** Tell the computer somebody is here, so the screen stays on. It has to be repeated: nothing
 *  needs undoing afterwards, and the computer sleeps as usual once this stops. */
export async function stayAwake(): Promise<void> {
  if (!isTauri) return;
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("stay_awake");
}

/** where feedback goes; the desktop shell opens no other address (src-tauri/src/lib.rs) */
export const FEEDBACK_ADDRESS = "pinganrufengstudios@gmail.com";

/** Open the email program with a message already started. Rejects when the computer has none. */
export async function openFeedbackMail(subject: string, body: string): Promise<void> {
  const url = `mailto:${FEEDBACK_ADDRESS}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body.replace(/\n/g, "\r\n"))}`;
  if (!isTauri) {
    location.href = url;
    return;
  }
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("open_feedback_mail", { url });
}

export interface FeedbackDetails {
  version: string;
  system: string;
  memory_gb: number | null;
  /** without song names and paths */
  error: string | null;
}

export interface Tutorial {
  id: string;
  title: Record<"en" | "zh", string>;
  series: Record<"en" | "zh", string>;
  seconds: number;
  size: number;
  state: "none" | "downloading" | "ready";
  done: number;
  /** came with the app, so there is nothing to download or delete */
  builtin: boolean;
  error: "offline" | "damaged" | "space" | null;
}

export interface UpdateState {
  state: "idle" | "latest" | "found" | "downloading" | "ready" | "error";
  version?: string;
  size?: number;
  done?: number;
  /** only the app; the models this PC has stay */
  small?: boolean;
  notes?: { en?: string; zh?: string };
  path?: string;
  error?: "none" | "page" | "offline" | "damaged" | "space" | null;
}

export async function connect(): Promise<void> {
  if (isTauri) {
    const { invoke } = await import("@tauri-apps/api/core");
    for (let i = 0; i < 600; i++) {
      const info = await invoke<EngineInfo | null>("engine_info");
      if (info) {
        base = `http://127.0.0.1:${info.port}`;
        token = info.token;
        return;
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error("engine did not start");
  }
  // Browser (development): ?engine=PORT&token=TOKEN, or Vite env variables
  const q = new URLSearchParams(location.search);
  const port = q.get("engine") || import.meta.env.VITE_ENGINE_PORT || "8765";
  token = q.get("token") || import.meta.env.VITE_ENGINE_TOKEN || "";
  base = `http://127.0.0.1:${port}`;
}

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method, headers: { "X-LS-Token": token } };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) {
    init.body = JSON.stringify(body);
    (init.headers as Record<string, string>)["Content-Type"] = "application/json";
  }
  const r = await fetch(base + path, init);
  if (!r.ok) {
    let msg = r.statusText;
    try {
      msg = (await r.json()).detail ?? msg;
    } catch {
      /* not json */
    }
    throw new Error(typeof msg === "string" ? msg : JSON.stringify(msg));
  }
  return r.json() as Promise<T>;
}

export const stageEvents = () => new EventSource(`${base}/api/stage/events?t=${encodeURIComponent(token)}`);
export const tutorialUrl = (id: string) => `${base}/api/tutorials/${id}/video?t=${encodeURIComponent(token)}`;
export const fileUrl = (path: string) => `${base}/api/file?path=${encodeURIComponent(path)}&t=${encodeURIComponent(token)}`;
export const liveUrl = (pid: string, stem: string, idx: number) => `${base}/api/projects/${pid}/live/${stem}/${idx}?t=${encodeURIComponent(token)}`;
export const audioUrl = (pid: string, stem: string, bpm?: number | null, semitones = 0, rev = 0) =>
  `${base}/api/projects/${pid}/audio/${stem}?t=${encodeURIComponent(token)}${bpm ? `&bpm=${bpm}` : ""}${semitones ? `&st=${semitones}` : ""}${rev ? `&v=${rev}` : ""}`;

/** a hit or loop on its own, as it would be saved */
export const sampleUrl = (pid: string, s: Sample, level: boolean, rev = 0) =>
  `${base}/api/projects/${pid}/sample/${encodeURIComponent(s.stem)}?t=${encodeURIComponent(token)}&a=${s.start}&b=${s.end}&loop=${s.type === "loop"}&level=${level}&v=${rev}`;
/** the whole song as it came in */
export const mixUrl = (pid: string, rev = 0) => `${base}/api/projects/${pid}/mix?t=${encodeURIComponent(token)}&v=${rev}`;

// ---------- types ----------
/** something found in a stem: a single hit or a loop of whole bars */
export interface Sample {
  stem: string;
  type: "hit" | "loop";
  kind: "kick" | "snare" | "hat" | "tom" | "hit" | "loop";
  start: number;
  end: number;
  /** nothing else sounds before it or under its end */
  clean: boolean;
  peaks: number[];
  bars?: number;
  bar?: number;
  /** a loop: how often the song plays it */
  times?: number;
}

export interface Loudness {
  lufs: number;
  peak: number;
  punch: number;
  range: number;
  width: number;
  bands: number[];
}
export interface Measured {
  centres: number[];
  parts: Record<string, Loudness>;
}

export interface AudioInfo {
  duration: number;
  sample_rate: number;
  bit_depth: number | null;
  channels: number;
  codec: string;
  container: string;
  has_video: boolean;
}

export interface ImportItem {
  id: string;
  file: string;
  name: string;
  info: AudioInfo;
  bpm: number | null;
  key: string | null;
  thumbnail: number[];
}

/** splitting one stem further, and the stem it is */
export type Further = "instruments" | "drums" | "vocals";
export const FURTHER: Record<string, Further> = { instrumental: "instruments", drums: "drums", vocals: "vocals" };

export interface Job {
  id: string;
  kind: "split" | "clean" | Further;
  /** a new song: the splitter that makes it */
  split: "first" | "quick" | "clean";
  project_id: string;
  name: string;
  state: "queued" | "decoding" | "separating" | "saving" | "paused" | "done" | "error" | "cancelled";
  progress: number;
  eta: number | null;
  error: string | null;
  notice: "gpu_fallback" | null;
  block_seconds: number | null;
  blocks_ready: number;
  backend: string | null;
  duration: number;
}

export interface Project {
  id: string;
  name: string;
  created: number;
  source_file: string;
  info: AudioInfo;
  bpm: number | null;
  key: string | null;
  stems: StemInfo[];
  /** "own": made from your own stem files, not split */
  kind?: "own";
  /** stems moved in time (seconds, + = later), trimmed ([from, to]) or swapped (the file) */
  stem_shift?: Record<string, number>;
  stem_trim?: Record<string, [number, number]>;
  stem_swap?: Record<string, string>;
  /** which split is in use (none: the first), and every split kept for this song */
  split?: "first" | "clean";
  sets?: Partial<Record<"first" | "clean", { stems: StemInfo[] }>>;
  /** bumps when a stem's audio changes */
  rev?: number;
  status: "processing" | "done" | "error";
  error?: string;
  backend: string | null;
  thumbnail: number[];
  length_samples?: number;
  source_removed?: boolean;
  /** stems stored turned down to fit: play them back this much louder */
  stem_gain?: Record<string, number>;
}

export interface StemInfo {
  id: string;
  parent: string | null;
  label?: string; // your own stems: the name you gave it
  color?: string | null;
  file?: string;
}

/** A stem's name: the one you gave it, or the built-in one (Vocals, Drums…). */
export function stemLabel(p: Project | undefined | null, id: string, t: object): string {
  return p?.stems.find((s) => s.id === id)?.label ?? (t as Record<string, string>)[id] ?? id;
}

/** A stem's colour: the one picked for it, or the built-in one. */
export function stemColor(p: Project | undefined | null, id: string): string {
  return p?.stems.find((s) => s.id === id)?.color || `var(--c-${id}, ${OWN_COLORS[hash(id) % OWN_COLORS.length]})`;
}

export const OWN_COLORS = ["#ff7eb6", "#ffb35c", "#5cc8ff", "#6ee7b7", "#b9a3ff", "#ff9f7a", "#f6e05e", "#7aa2ff", "#e879f9", "#94a3b8"];
function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/** The stems to play: a stem split further is replaced by its parts. */
export function playStems(p: Project): string[] {
  const parents = new Set(p.stems.map((s) => s.parent).filter(Boolean));
  return p.stems.filter((s) => !parents.has(s.id)).map((s) => s.id);
}

// ---------- Project mode ----------
export interface LoopDef {
  id: string;
  start: number; // song seconds (at the song's own tempo)
  end: number;
  repeats: number; // 0 = vamp: until you press Enter
  fade: number; // seconds; 0 = no fade-out
  color: string;
  name?: string; // e.g. "Chorus", "Vamp"; shown with the number
}

export interface ArrItem {
  id: string;
  section: string; // a section's id
  /** drawn lines, keyed by stem (volume, 0…1.5) or "stem:filter" (0 closed…1 open) or "stem:pan" (0 left, 0.5 centre, 1 right) */
  auto: Record<string, { u: number; v: number }[]>;
  /** plays this many times (default 1); 0 = hold: repeats until you press Enter */
  repeats?: number;
  /** blocks with the same link share one automation: change one, all follow */
  link?: string;
}

export interface Arrangement {
  id: string;
  name: string; // "Full", "Short"…
  items: ArrItem[];
}

/** the arrangement in use (older sets kept a single list in `arrangement`) */
export function arrOf(s: LiveSong): ArrItem[] {
  if (s.arrangements?.length) return (s.arrangements.find((a) => a.id === s.arrSel) ?? s.arrangements[0]).items;
  return s.arrangement ?? [];
}
/** the song with the arrangement in use replaced */
export function withArr(s: LiveSong, items: ArrItem[], firstName = "Full"): LiveSong {
  const list = s.arrangements?.length ? s.arrangements : [{ id: "a1", name: firstName, items: s.arrangement ?? [] }];
  const sel = list.find((a) => a.id === s.arrSel) ?? list[0];
  const { arrangement: _old, ...rest } = s;
  void _old;
  return { ...rest, arrangements: list.map((a) => (a.id === sel.id ? { ...a, items } : a)), arrSel: sel.id };
}
/** every arrangement's list changed the same way (e.g. a section deleted) */
export function mapArrs(s: LiveSong, f: (items: ArrItem[]) => ArrItem[]): LiveSong {
  if (s.arrangements?.length) return { ...s, arrangements: s.arrangements.map((a) => ({ ...a, items: f(a.items) })) };
  return s.arrangement ? { ...s, arrangement: f(s.arrangement) } : s;
}

export interface LiveSong {
  pid: string;
  bpm: number | null; // tempo to play at; null = the song's own
  semitones: number;
  beatsPerBar: number;
  snap: "bar" | "beat" | "1/2" | "1/4" | "off";
  gridLines?: number; // lines per beat (1, 2, 4); unset: follow the snap
  loops: LoopDef[];
  loopsOn: boolean;
  /** "advanced": sections + arrangement instead of the loop chain (one or the other) */
  loopMode?: "normal" | "advanced";
  /** advanced mode: named parts of the song (Intro, Body, Chorus…), song seconds */
  sections?: LoopDef[];
  /** advanced mode: the order the sections play in; a section can be used many times,
   *  each use with its own volume automation per stem (u = 0…1 across it, v = 0…1.5) */
  arrangement?: ArrItem[];
  /** several arrangements of the same song (Full, Short…); the one in use is arrSel */
  arrangements?: Arrangement[];
  arrSel?: string;
  countIn: number | boolean; // beats: 0, 4 or 8 (true = 4, from 1.3)
  start?: number | null; // where the song starts (song seconds); null = found automatically
  end?: number | null; // where it stops; null = after the last sound
  metronome: boolean;
  mix: Record<string, { volume: number; mute: boolean; solo: boolean }>;
  notes: string;
  /** the words, line by line */
  lyrics?: LyricLine[];
}

export interface LyricLine {
  text: string;
  t?: number; // when it starts (song seconds); not set: not timed yet
}

export interface SetFileState {
  state: "none" | "working" | "done" | "error";
  progress?: number;
  error?: string;
  /** saved */
  path?: string;
  bytes?: number;
  /** opened: the set's id and name here, its songs, how many were here already, and whether the set is new here */
  set?: string;
  name?: string;
  songs?: number;
  same?: number;
  added?: boolean;
}

export interface LiveSet {
  id: string;
  name: string;
  created: number;
  updated: number;
  songs: LiveSong[];
  current: string | null;
}

export interface LiveSummary {
  id: string;
  name: string;
  created: number;
  updated: number;
  songs: number;
}

export interface ExportFormat {
  format: "wav" | "aiff" | "flac" | "mp3" | "aac" | "ogg";
  bit_depth: 16 | 24 | 32;
  bitrate: 128 | 192 | 256 | 320;
  sample_rate: 44100 | 48000 | 96000;
}

export const THEMES = ["dark", "dusk", "ocean", "forest", "ember", "light"] as const;
export type Theme = (typeof THEMES)[number];

export interface Settings {
  language: "en" | "zh" | null;
  theme: Theme;
  export: ExportFormat;
  output_dir: string;
  device: "auto" | "gpu" | "cpu";
  model: "auto" | "hq" | "htdemucs" | "mdx";
  models_dir: string | null;
  update_check: boolean;
  stem_bits?: 16 | 24;
  /** foot pedal / MIDI: what each action listens to */
  controls?: Controls;
}

/** the cleaner splitter's model, loaded by the user; speed: seconds of work per second of song */
export interface CleanModel {
  state: "none" | "loading" | "ready";
  error: string | null;
  size: number;
  speed: number;
}

export interface Health {
  version: string;
  device: { gpu: boolean; provider: string; label: string };
  models: { dir: string; hq: boolean; htdemucs: boolean; mdx: boolean; instruments?: boolean; drums?: boolean; vocals?: boolean; quick?: boolean; clean?: CleanModel };
  data_dir: string;
}

export interface Storage {
  stems: number;
  sources: number;
  cache: number;
  total: number;
  free: number | null;
}

/** start s, end s (song time), MIDI number, loudness 0…1 */
export type Note = [number, number, number, number];
/** start s, end s (song time), name */
export type Chord = [number, number, string];
export interface Heard {
  state: "none" | "working" | "done" | "error";
  progress?: number;
  items?: (Note | Chord)[];
  edited?: boolean;
  error?: string;
}
const hearPath = (id: string, what: string) => `/api/projects/${id}/hear/${encodeURIComponent(what)}`;

/** some bars of a song, in seconds at its own tempo */
export interface SongPart {
  start: number;
  end: number;
  name: string; // goes into the file name
}

// ---------- calls ----------
export const api = {
  health: () => req<Health>("GET", "/api/health"),
  settings: () => req<Settings>("GET", "/api/settings"),
  update: () => req<UpdateState>("GET", "/api/update"),
  updateCheck: () => req<UpdateState>("POST", "/api/update/check"),
  updateDownload: () => req<UpdateState>("POST", "/api/update/download"),
  updateCancel: () => req<UpdateState>("POST", "/api/update/cancel"),
  tutorials: () => req<Tutorial[]>("GET", "/api/tutorials"),
  tutorialDownload: (id: string) => req<Tutorial[]>("POST", `/api/tutorials/${id}/download`),
  tutorialCancel: (id: string) => req<Tutorial[]>("POST", `/api/tutorials/${id}/cancel`),
  tutorialDelete: (id: string) => req<Tutorial[]>("DELETE", `/api/tutorials/${id}`),
  feedback: () => req<FeedbackDetails>("GET", "/api/feedback"),
  saveSettings: (patch: Partial<Settings>) => req<Settings>("PUT", "/api/settings", patch),
  importFile: (file: File) => {
    const fd = new FormData();
    fd.append("file", file, file.name);
    return req<ImportItem>("POST", "/api/import/upload", fd);
  },
  importPath: (path: string) => req<ImportItem>("POST", "/api/import/path", { path }),
  startJob: (import_id: string, name?: string, split: "first" | "quick" | "clean" = "first") => req<Job>("POST", "/api/jobs", { import_id, name, split }),
  jobs: () => req<Job[]>("GET", "/api/jobs"),
  retry: (projectId: string) => req<Job>("POST", `/api/projects/${projectId}/retry`),
  /** stop for now and keep what is finished, also when the app closes; then carry on */
  pauseJob: (id: string) => req<Job>("POST", `/api/jobs/${id}/pause`),
  resumeJob: (id: string) => req<Job>("POST", `/api/jobs/${id}/resume`),
  cancelJob: (id: string) => req<Job>("DELETE", `/api/jobs/${id}`),
  projects: (q = "") => req<Project[]>("GET", `/api/projects?q=${encodeURIComponent(q)}`),
  project: (id: string) => req<Project>("GET", `/api/projects/${id}`),
  peaks: (id: string) => req<Record<string, number[]>>("GET", `/api/projects/${id}/peaks`),
  rename: (id: string, name: string) => req<Project>("PATCH", `/api/projects/${id}`, { name }),
  deleteProject: (id: string) => req<{ ok: boolean }>("DELETE", `/api/projects/${id}`),
  export: (id: string, items: (ExportFormat & { stem: string })[], mode: "folder" | "zip", lang: string, bpm?: number, semitones = 0, part?: SongPart | null) =>
    req<{ paths: string[]; folder: string }>("POST", `/api/projects/${id}/export`, { items, mode, lang, bpm: bpm ?? null, semitones, part: part ? [part.start, part.end] : null, part_name: part?.name ?? "" }),
  /** a rendered arrangement (float WAV) saved in the chosen format, turned down by `gain` */
  exportArrangement: (id: string, wav: Blob, name: string, format: ExportFormat, gain: number, bpm: number | null, semitones: number) => {
    const fd = new FormData();
    fd.append("file", wav, "arrangement.wav");
    fd.append("options", JSON.stringify({ name, format, gain, bpm, semitones }));
    return req<{ paths: string[]; folder: string }>("POST", `/api/projects/${id}/export-arrangement`, fd);
  },
  grid: (id: string) => req<{ bpm: number | null; offset: number }>("GET", `/api/projects/${id}/grid`),
  /** correct the detected tempo (½×, 2×, tapped) without changing the music */
  fixGrid: (id: string, bpm: number, offset?: number) => req<{ bpm: number; offset: number }>("PUT", `/api/projects/${id}/grid`, { bpm, offset: offset ?? null }),
  setTempo: (id: string, bpm: number | null, semitones = 0) =>
    req<{ bpm: number | null; semitones: number; ratio: number }>("POST", `/api/projects/${id}/tempo`, { bpm, semitones }),
  /** the notes of a stem, or "chords": what is known, begin listening, stop, keep a corrected list (null: back to what was heard) */
  heard: (id: string, what: string) => req<Heard>("GET", hearPath(id, what)),
  hear: (id: string, what: string) => req<Heard>("POST", hearPath(id, what)),
  stopHearing: (id: string, what: string) => req<{ ok: boolean }>("DELETE", hearPath(id, what)),
  editHeard: (id: string, what: string, items: (Note | Chord)[] | null) => req<Heard>("PUT", hearPath(id, what), { items }),
  /** the stage on other devices */
  stage: () => req<DeskState>("GET", "/api/stage"),
  stageTime: () => req<{ t: number }>("GET", "/api/stage/time"),
  stageDo: (what: "start" | "stop" | "code") => req<DeskState>("POST", `/api/stage/${what}`, {}),
  stagePut: (what: "show" | "time", doc: Show | TimeLine) => req<{ ok: boolean }>("POST", `/api/stage/${what}`, doc),
  stageAnswer: (id: string, state: "accepted" | "declined" | "gone" | "undo", undo: string | null = null) => req<DeskState>("POST", "/api/stage/answer", { id, state, undo }),
  stageExpire: (kinds: AskKind[]) => req<{ ok: boolean }>("POST", "/api/stage/expire", { kinds }),
  splitFurther: (id: string, kind: Further) => req<Job>("POST", `/api/projects/${id}/split-further/${kind}`),
  joinParts: (id: string, stem: string) => req<Project>("DELETE", `/api/projects/${id}/parts/${stem}`),
  loadCleanModel: (path: string) => req<CleanModel>("POST", "/api/clean-model", { path }),
  removeCleanModel: () => req<CleanModel>("DELETE", "/api/clean-model"),
  splitClean: (id: string) => req<Job>("POST", `/api/projects/${id}/split-clean`),
  useSplit: (id: string, use: "first" | "clean") => req<Project>("POST", `/api/projects/${id}/split`, { use }),
  deleteSplit: (id: string, name: "first" | "clean") => req<Project>("DELETE", `/api/projects/${id}/split/${name}`),
  ownStemFile: (file: File) => {
    const fd = new FormData();
    fd.append("file", file, file.name);
    return req<OwnStemFile>("POST", "/api/own-stems/upload", fd).then((x) => [x]);
  },
  ownStemPath: (path: string) => req<OwnStemFile[]>("POST", "/api/own-stems/path", { path }),
  ownSong: (name: string, stems: { id: string; label: string; color: string | null }[]) => req<Project>("POST", "/api/own-stems/song", { name, stems }),
  shiftStem: (id: string, stem: string, seconds: number) => req<Project>("POST", `/api/projects/${id}/stems/${encodeURIComponent(stem)}/shift`, { seconds }),
  trimStem: (id: string, stem: string, part: [number, number] | []) => req<Project>("POST", `/api/projects/${id}/stems/${encodeURIComponent(stem)}/trim`, { part }),
  swapStem: (id: string, stem: string, file: string) => req<Project>("POST", `/api/projects/${id}/stems/${encodeURIComponent(stem)}/swap`, { id: file }),
  unswapStem: (id: string, stem: string) => req<Project>("DELETE", `/api/projects/${id}/stems/${encodeURIComponent(stem)}/swap`),
  findSamples: (id: string, stem: string, loop?: { bars: number; start: number; bar: number }) =>
    req<Sample[]>("GET", `/api/projects/${id}/samples/${encodeURIComponent(stem)}${loop ? `?bars=${loop.bars}&start=${loop.start}&bar=${loop.bar}` : ""}`),
  saveKit: (id: string, items: (Sample & { name: string })[], level: boolean, folder: string) =>
    req<{ paths: string[]; folder: string }>("POST", `/api/projects/${id}/save-kit`, { items: items.map(({ stem, type, kind, start, end, name }) => ({ stem, type, kind, start, end, name })), level, folder }),
  measure: (id: string) => req<Measured>("GET", `/api/projects/${id}/measure`),
  saveNotes: (id: string, body: { what: string; kind: "midi" | "text"; label: string; text?: string; bpm?: number; semitones?: number }) =>
    req<{ paths: string[]; folder: string }>("POST", `/api/projects/${id}/save-notes`, body),
  alignStem: (id: string, stem: string, ref?: string) =>
    req<{ shift: number; move: number; confidence: number }>("GET", `/api/projects/${id}/stems/${encodeURIComponent(stem)}/align${ref ? `?ref=${encodeURIComponent(ref)}` : ""}`),
  liveList: () => req<LiveSummary[]>("GET", "/api/live"),
  liveCreate: (name: string) => req<LiveSet>("POST", "/api/live", { name }),
  liveGet: (id: string) => req<LiveSet>("GET", `/api/live/${id}`),
  liveSave: (doc: LiveSet) => req<LiveSet>("PUT", `/api/live/${doc.id}`, doc),
  /** a whole set in one file */
  setFile: () => req<SetFileState>("GET", "/api/setfile"),
  setFileSize: (id: string) => req<{ bytes: number }>("GET", `/api/setfile/size/${id}`),
  setFileSave: (id: string) => req<SetFileState>("POST", "/api/setfile/save", { id }),
  setFileOpen: (path: string) => req<SetFileState>("POST", "/api/setfile/open", { path }),
  setFileCancel: () => req<SetFileState>("POST", "/api/setfile/cancel", {}),
  liveDelete: (id: string) => req<{ ok: boolean }>("DELETE", `/api/live/${id}`),
  /** the song page's own sections, arrangements, tempo and levels (null: none made yet) */
  arrange: (id: string) => req<{ song: LiveSong | null }>("GET", `/api/projects/${id}/arrange`),
  saveArrange: (id: string, song: LiveSong) => req<{ song: LiveSong }>("PUT", `/api/projects/${id}/arrange`, { song }),
  /** stems as files, for dragging into another program */
  dragFiles: (id: string, stems: string[], bpm: number | null, semitones: number, lang: string) =>
    req<{ paths: string[]; folder: string }>("POST", `/api/projects/${id}/drag`, { stems, bpm, semitones, lang }),
  reveal: (path: string) => req<{ ok: boolean }>("POST", "/api/reveal", { path }),
  storage: () => req<Storage>("GET", "/api/storage"),
  clearCache: () => req<Storage>("POST", "/api/storage/clear-cache"),
  keepStemsOnly: () => req<Storage>("POST", "/api/storage/keep-stems-only"),
};

export interface OwnStemFile {
  id: string;
  file: string;
  duration: number;
}

// ---------- desktop helpers (no-ops in a normal browser) ----------
const AUDIO_EXT = ["mp3", "wav", "flac", "aif", "aiff", "aac", "m4a", "ogg", "oga", "opus", "wma", "alac", "caf", "mp4", "mov", "mkv", "webm"];

export async function pickFiles(): Promise<string[] | null> {
  if (!isTauri) return null;
  const { open } = await import("@tauri-apps/plugin-dialog");
  const r = await open({ multiple: true, filters: [{ name: "Audio / Video", extensions: AUDIO_EXT }] });
  if (!r) return [];
  return Array.isArray(r) ? r : [r];
}

export async function pickModel(): Promise<string | null> {
  if (!isTauri) return window.prompt("Path of the .onnx file (development)");
  const { open } = await import("@tauri-apps/plugin-dialog");
  const r = await open({ multiple: false, filters: [{ name: "ONNX", extensions: ["onnx"] }] });
  return typeof r === "string" ? r : null;
}

export async function pickSetFile(): Promise<string | null> {
  if (!isTauri) return window.prompt("Path of the .littlesound file (development)");
  const { open } = await import("@tauri-apps/plugin-dialog");
  const r = await open({ multiple: false, filters: [{ name: "Little Sound", extensions: ["littlesound"] }] });
  return typeof r === "string" ? r : null;
}

export async function pickFolder(): Promise<string | null> {
  if (!isTauri) return null;
  const { open } = await import("@tauri-apps/plugin-dialog");
  const r = await open({ directory: true });
  return typeof r === "string" ? r : null;
}

export async function onNativeDrop(cb: (paths: string[]) => void, hover: (on: boolean) => void): Promise<() => void> {
  if (!isTauri) return () => {};
  const { getCurrentWebview } = await import("@tauri-apps/api/webview");
  return getCurrentWebview().onDragDropEvent((e) => {
    const p = e.payload;
    if (p.type === "enter" || p.type === "over") hover(true);
    else if (p.type === "leave") hover(false);
    else if (p.type === "drop") {
      hover(false);
      cb(p.paths);
    }
  });
}

type DragTest = (paths: string[]) => void;
const dragTest = () => (import.meta.env.DEV ? (window as unknown as { __dragOut?: DragTest }).__dragOut : undefined);
/** Files can only be dragged out of the desktop app, not out of a browser. */
export const canDragOut = () => isTauri || !!dragTest();

/** Hand files to the system's drag and drop: they follow the mouse into any program.
 *  `image`: a PNG data address shown under the mouse. Call it while the button is down. */
export async function dragOut(paths: string[], image: string): Promise<void> {
  if (!isTauri) return dragTest()?.(paths);
  const { invoke, Channel } = await import("@tauri-apps/api/core");
  await invoke("plugin:drag|start_drag", { item: paths, image, options: { mode: "copy" }, onEvent: new Channel() });
}

export function isSupported(name: string): boolean {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  return AUDIO_EXT.includes(ext);
}
