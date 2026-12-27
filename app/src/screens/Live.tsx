// Project mode: a set of split songs for playing live, each with its own tempo,
// key, loops and stem levels. Songs list on the right; the open song in the middle.
import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { useApp } from "../App";
import { api, arrOf, audioUrl, mapArrs, playStems, stayAwake, stemColor, stemLabel, withArr, type ArrItem, type LiveSet, type LiveSong, type LiveSummary, type LoopDef, type Project } from "../api";
import { LivePlayer, type ArrBlock, type ClickSound, type LiveLoop, type StemLevel } from "../audio/LivePlayer";
import { autoBounds } from "../audio/bounds";
import ArrangementExport from "../components/ArrangementExport";
import ArrangementRack from "../components/ArrangementRack";
import { moveChord, usesFlats } from "../audio/names";
import { gapClass, moved, startDrag } from "../components/dragList";
import ControlsDialog from "../components/ControlsDialog";
import { LyricsEditor, StageLyrics } from "../components/Lyrics";
import OutputsDialog from "../components/OutputsDialog";
import { savedOutputs } from "../audio/outputs";
import SetFile from "../components/SetFile";
import { ChordBar, hasNotes, NotesPanel } from "../components/Hear";
import { actionFor, keyId, midi, type Action } from "../audio/controls";
import Confirm from "../components/Confirm";
import DragOut from "../components/DragOut";
import LoopTimeline, { barLabel, snapTime, type Grid, type Snap } from "../components/LoopTimeline";
import { AskBars, ShareDialog, useDesk, useStageFeed } from "../components/ShareStage";
import { GLOW, type DeskAsk, type Show } from "../audio/stage";
import { howOften, writtenParts, type Row } from "../audio/written";
import StageScene, { spotsFor } from "../components/StageScene";
import StemIcon, { instrumentOf } from "../components/StemIcon";
import TempoBox from "../components/TempoBox";
import { formatTime, type Strings } from "../i18n";
import { forSlider, typingIn } from "../keys";

const LOOP_COLORS = ["#ff6fb5", "#ffb84d", "#4dd4ff", "#8cf26a", "#c77dff", "#ff7a59", "#5ef0c8", "#ffe156", "#7d9cff", "#ff9ee0"];
const BUSY = ["queued", "decoding", "separating", "saving"];

export function transposeKey(key: string | null, st: number): string | null {
  return key && st ? moveChord(key, st, usesFlats(key, st)) : key; // spelled like the chords
}

const uid = () => Math.random().toString(36).slice(2, 10);
const countBeats = (c: number | boolean | undefined) => (c === true ? 4 : typeof c === "number" ? c : 0);

/** The player that just started: every other one stops (one thing plays at a time). */
export const PLAY_STARTED = "play-started";

export interface SoloControls {
  toggle: () => void;
  position: () => number;
  duration: () => number;
}
/** The same editor on a song's own page: one song, no set list and no live mode. */
interface Solo {
  /** what the song page had when nothing was arranged yet */
  first: Partial<LiveSong>;
  controls: MutableRefObject<SoloControls | null>;
  onPlaying: (on: boolean) => void;
}

function newSong(pid: string): LiveSong {
  return { pid, bpm: null, semitones: 0, beatsPerBar: 4, snap: "bar", loops: [], loopsOn: true, countIn: 0, metronome: false, start: null, end: null, mix: {}, notes: "" };
}

/** Each song's decoded audio, kept for the open song and the next one. */
interface Loaded {
  key: string;
  buffers: Record<string, AudioBuffer>;
}

export default function LiveView({ active }: { active: boolean }) {
  const { t } = useApp();
  const [setId, setSetId] = useState<string | null>(() => localStorage.getItem("littlesound.live") || null);
  const [list, setList] = useState<LiveSummary[] | null>(null);
  const [name, setName] = useState("");
  const [ask, setAsk] = useState<{ message: string; action: string; run: () => void } | null>(null);

  const [file, setFile] = useState<{ save?: LiveSummary } | null>(null);

  const refresh = useCallback(() => {
    api.liveList().then(setList).catch(() => setList([]));
  }, []);
  useEffect(refresh, [refresh]);
  useEffect(() => {
    if (setId) localStorage.setItem("littlesound.live", setId);
    else localStorage.removeItem("littlesound.live");
  }, [setId]);

  if (setId) return <SetView key={setId} id={setId} active={active} onClose={() => (setSetId(null), refresh())} onGone={() => (setSetId(null), refresh())} />;

  return (
    <div className="page">
      <h1>{t.liveTitle}</h1>
      <p className="muted">{t.liveSub}</p>
      <form
        className="row card"
        style={{ padding: "12px 16px", marginTop: 16, maxWidth: 640 }}
        onSubmit={async (e) => {
          e.preventDefault();
          const d = await api.liveCreate(name || t.projectNamePh.replace(/^e\.g\. |^例如：/, ""));
          setName("");
          setSetId(d.id);
        }}
      >
        <input type="text" placeholder={t.projectNamePh} value={name} onChange={(e) => setName(e.target.value)} style={{ flex: 1 }} aria-label={t.projectName} />
        <button className="primary" type="submit">
          + {t.newProject}
        </button>
        <button type="button" title={t.setOpenHelp} onClick={() => setFile({})}>
          {t.setOpenTitle}
        </button>
      </form>
      <div className="live-list">
        {list && list.length === 0 && <div className="muted">{t.noLive}</div>}
        {list?.map((d) => (
          <div key={d.id} className="card row live-item">
            <div style={{ flex: 1, cursor: "pointer" }} onClick={() => setSetId(d.id)}>
              <b>{d.name}</b>
              <div className="muted" style={{ fontSize: 12 }}>
                {t.songsCount.replace("{n}", String(d.songs))}
              </div>
            </div>
            <button className="primary" onClick={() => setSetId(d.id)}>
              {t.open}
            </button>
            <button className="ghost" title={t.setSaveHelp} disabled={!d.songs} onClick={() => setFile({ save: d })}>
              {t.setSave}
            </button>
            <button
              className="ghost"
              onClick={() =>
                setAsk({
                  message: t.confirmDeleteLive.replace("{name}", d.name),
                  action: t.delete,
                  run: () => api.liveDelete(d.id).then(refresh),
                })
              }
            >
              {t.delete}
            </button>
          </div>
        ))}
      </div>
      {file && <SetFile save={file.save} onClose={() => (setFile(null), refresh())} onOpened={(lid) => (setFile(null), setSetId(lid))} />}
      {ask && <Confirm message={ask.message} action={ask.action} onNo={() => setAsk(null)} onYes={() => (setAsk(null), ask.run())} />}
    </div>
  );
}

// ---------------------------------------------------------------------------

/** A set of songs (`id`: the set), or one song's own arrangement (`solo`, `id`: the song). */
export function SetView({ id, active, onClose, onGone, solo }: { id: string; active: boolean; onClose: () => void; onGone: () => void; solo?: Solo }) {
  const { t, jobs, refreshJobs, health, settings } = useApp();
  const [doc, setDoc] = useState<LiveSet | null>(null);
  const [projects, setProjects] = useState<Record<string, Project>>({});
  const [err, setErr] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [stage, setStage] = useState(false);
  const [ask, setAsk] = useState<{ message: string; action: string; run: () => void; undoable?: boolean } | null>(null);
  const [notesOpen, setNotesOpen] = useState<string | null>(null); // stem whose notes are shown
  const [chordsOn, setChordsOn] = useState(() => localStorage.getItem("littlesound.chords") === "1");
  const [pedals, setPedals] = useState(false); // the pedal / MIDI dialog
  const [outputs, setOutputs] = useState(false); // where the click goes
  const [exporting, setExporting] = useState(false); // the arrangement export dialog
  const [, setTick] = useState(0);
  const [loading, setLoading] = useState<string | null>(null); // what we're waiting for
  const [grids, setGrids] = useState<Record<string, Grid | null>>({});
  const [peaks, setPeaks] = useState<Record<string, Record<string, number[]>>>({});
  const [view, setView] = useState<[number, number]>([0, 1]);
  const [zoomBars, setZoomBars] = useState(0); // 0 = whole song
  const [preparing, setPreparing] = useState<{ done: number; total: number } | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [find, setFind] = useState(""); // search the songs: jump to any song, not only the next
  // while a song plays, picking another one only lines it up; "Switch" opens it
  const [queued, setQueued] = useState<string | null>(null);
  const queuedRef = useRef<string | null>(null);
  const [moving, setMoving] = useState<string | null>(null); // song being moved in the list (double-click)
  // Design mode: Play goes back to the loop you're working on (or where you last
  // pressed Play). Live mode: Play carries on from where you paused.
  const playFrom = useRef<number | null>(null); // player seconds where the last play began
  const seeked = useRef(true); // the playhead was put somewhere on purpose since the last pause
  queuedRef.current = queued;
  const findBox = useRef<HTMLInputElement>(null);
  const undo = useRef<LiveSet[]>([]);
  const redo = useRef<LiveSet[]>([]);
  const dragStart = useRef<LiveSet | null>(null);
  const player = useRef<LivePlayer | null>(null);
  const cache = useRef(new Map<string, Promise<Loaded>>());
  const loadedKey = useRef<string | null>(null);
  const openSeq = useRef(0);
  // count-in / metronome sound, for every song (the audience hears it too)
  const [clickSound, setClickSound] = useState<ClickSound>(() => (localStorage.getItem("ls.clickSound") as ClickSound) || "click");
  useEffect(() => {
    localStorage.setItem("ls.clickSound", clickSound);
    if (player.current) player.current.sound = clickSound;
  }, [clickSound]);
  // tap tempo: T along with the beat
  const taps = useRef<{ t: number; pos: number | null }[]>([]);
  const [tapped, setTapped] = useState<{ bpm: number; offset: number | null; n: number } | null>(null);
  // tap along while it plays: after 4 taps the tempo and beat are used by themselves, and the
  // click carries on alone. The grid from before is kept, to go back to.
  const tapTimer = useRef<number | null>(null);
  const [beforeTap, setBeforeTap] = useState<{ pid: string; bpm: number; offset: number; metronome: boolean } | null>(null);
  const [fixing, setFixing] = useState(false);
  // advanced mode: the arrangement & automation racks (instead of waveform and mixer)
  const [rack, setRack] = useState(false);
  const [selBlock, setSelBlock] = useState(0);
  const [blockOnly, setBlockOnly] = useState(false);
  const [nameFocus, setNameFocus] = useState<string | null>(null);
  // "play this block only" is for drawing; never leave it on outside the rack (or on stage)
  useEffect(() => {
    if ((!rack || stage) && blockOnly) {
      setBlockOnly(false);
      if (player.current) player.current.blockOnly = false;
    }
  }, [rack, stage, blockOnly]);
  useEffect(() => {
    setSelBlock(0);
    setBlockOnly(false);
  }, [doc?.current]); // eslint-disable-line react-hooks/exhaustive-deps
  const curRatio = useRef(1); // tempo ratio of the audio loaded now
  const docRef = useRef<LiveSet | null>(null);
  docRef.current = doc;

  // ---- load ----
  useEffect(() => {
    const p = new LivePlayer();
    p.sound = clickSound;
    p.out.onState = () => setTick((x) => x + 1);
    p.out.apply(savedOutputs());
    player.current = p;
    if (import.meta.env.DEV) (window as unknown as { __livePlayer: LivePlayer }).__livePlayer = p; // for tests
    p.onChange = () => setTick((x) => x + 1);
    p.onEnded = () => (songOverRef.current(), setTick((x) => x + 1));
    const opening: Promise<[LiveSet, Project[]]> = solo
      ? Promise.all([api.arrange(id), api.project(id)]).then(([a, p]) => {
          const song = { ...newSong(id), loopMode: "advanced" as const, ...(a.song ?? solo.first) };
          return [{ id, name: p.name, created: 0, updated: 0, songs: [song], current: id }, [p]];
        })
      : Promise.all([api.liveGet(id), api.projects()]);
    opening
      .then(([d, ps]) => {
        setProjects(Object.fromEntries(ps.map((x) => [x.id, x])));
        // songs deleted from History since: drop them
        const known = new Set(ps.map((x) => x.id));
        d.songs = d.songs.filter((s) => known.has(s.pid)).map((s) => ({ ...newSong(s.pid), ...s }));
        if (!d.current || !d.songs.some((s) => s.pid === d.current)) d.current = d.songs[0]?.pid ?? null;
        if (solo) savedDoc.current = d; // opening it is not a change
        setDoc(d);
      })
      .catch((e) => {
        if (String(e.message).startsWith("Not found")) onGone();
        else setErr(e.message);
      });
    return () => p.dispose();
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- save (shortly after each change) ----
  const saveTimer = useRef<number | null>(null);
  const savedDoc = useRef<LiveSet | null>(null);
  const saveNow = () => {
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = null;
    const d = docRef.current;
    if (!d || d === savedDoc.current) return;
    savedDoc.current = d;
    (solo ? api.saveArrange(id, d.songs[0]) : api.liveSave(d)).catch((e) => setErr(e.message));
  };
  useEffect(() => {
    if (!doc) return;
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(saveNow, 400);
  }, [doc]); // eslint-disable-line react-hooks/exhaustive-deps
  const saveRef = useRef(saveNow);
  saveRef.current = saveNow;
  useEffect(() => () => saveRef.current(), []); // closed right after a change: keep it

  /** Change the set. record=false while dragging: one undo step for the whole drag. */
  const edit = useCallback((fn: (d: LiveSet) => LiveSet, record = true) => {
    setDoc((d) => {
      if (!d) return d;
      if (record) {
        undo.current.push(dragStart.current ?? d);
        if (undo.current.length > 200) undo.current.shift();
        redo.current = [];
        dragStart.current = null;
      } else if (!dragStart.current) dragStart.current = d;
      return fn(d);
    });
  }, []);
  const editSong = useCallback(
    (pid: string, fn: (s: LiveSong) => LiveSong, record = true) => edit((d) => ({ ...d, songs: d.songs.map((s) => (s.pid === pid ? fn(s) : s)) }), record),
    [edit],
  );
  const doUndo = () => {
    const prev = undo.current.pop();
    if (!prev || !doc) return;
    redo.current.push(doc);
    setDoc(prev);
  };
  const doRedo = () => {
    const next = redo.current.pop();
    if (!next || !doc) return;
    undo.current.push(doc);
    setDoc(next);
  };

  const song = doc?.songs.find((s) => s.pid === doc.current) ?? null;
  const proj = song ? projects[song.pid] : undefined;
  const rawGrid = song ? grids[song.pid] : null; // tempo + the phase of the beats
  const autoB = useMemo(
    () => (song && proj ? autoBounds(peaks[song.pid], proj.status === "done" ? playStems(proj) : [], proj.info.duration, rawGrid ?? null) : { start: 0, end: 0 }),
    [song?.pid, proj, peaks, rawGrid], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const startT = song?.start ?? autoB.start; // song seconds
  const endT = song?.end ?? autoB.end;
  // bar 1 begins where the song starts
  const grid: Grid | null = rawGrid ? { bpm: rawGrid.bpm, offset: startT } : null;
  const idx = doc && song ? doc.songs.indexOf(song) : -1;

  // ---- audio for a song at its tempo and key ----
  const audioKey = (s: LiveSong, p: Project) => `${s.pid}|${s.bpm ?? ""}|${s.semitones}|${playStems(p).join(",")}|${p.rev ?? 0}`;

  const fetchSong = useCallback(
    (s: LiveSong, p: Project): Promise<Loaded> => {
      const key = audioKey(s, p);
      let pr = cache.current.get(key);
      if (!pr) {
        pr = (async () => {
          const changed = !!s.bpm || !!s.semitones;
          if (changed) await api.setTempo(s.pid, s.bpm, s.semitones);
          const ctx = player.current!.ctx;
          const stems = playStems(p);
          const bufs = await Promise.all(
            stems.map(async (st) => {
              const r = await fetch(audioUrl(s.pid, st, s.bpm, s.semitones, p.rev));
              if (!r.ok) throw new Error(`could not load ${st}`);
              return [st, await ctx.decodeAudioData(await r.arrayBuffer())] as const;
            }),
          );
          return { key, buffers: Object.fromEntries(bufs) };
        })();
        pr.catch(() => cache.current.delete(key));
        cache.current.set(key, pr);
        // keep memory in check: the open song, the next one and this one
        const keep = new Set([key, loadedKey.current]);
        const d = docRef.current;
        if (d) {
          const i = d.songs.findIndex((x) => x.pid === d.current);
          const nx = d.songs[i + 1];
          if (nx && projectsRef.current[nx.pid]) keep.add(audioKey(nx, projectsRef.current[nx.pid]));
          const q = d.songs.find((x) => x.pid === queuedRef.current);
          if (q && projectsRef.current[q.pid]) keep.add(audioKey(q, projectsRef.current[q.pid]));
        }
        for (const k of [...cache.current.keys()]) if (!keep.has(k)) cache.current.delete(k);
      }
      return pr;
    },
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const projectsRef = useRef(projects);
  projectsRef.current = projects;

  const toLoops = (s: LiveSong, r: number): LiveLoop[] =>
    chain(s).map((l) => ({ id: l.id, start: l.start / r, end: l.end / r, repeats: l.repeats, fade: l.fade }));
  /** advanced mode on: sections and an arrangement replace the loop chain */
  const isAdv = (s: LiveSong | null | undefined) => !!s && s.loopsOn && s.loopMode === "advanced";
  /** the arrangement as the player wants it (audio seconds); null: normal loops */
  /** what the loop chain plays: the loops, or (sections mode, nothing arranged yet) the sections */
  const chain = (s: LiveSong) => (isAdv(s) ? (arrOf(s).length ? [] : s.sections ?? []) : s.loops);
  const chainOn = (s: LiveSong) => s.loopsOn && (!isAdv(s) || !arrOf(s).length);
  const toBlocks = (s: LiveSong, r: number): ArrBlock[] | null => {
    if (!isAdv(s)) return null;
    const out: ArrBlock[] = [];
    for (const it of arrOf(s)) {
      const sec = (s.sections ?? []).find((x) => x.id === it.section);
      if (sec) out.push({ id: it.id, start: sec.start / r, end: sec.end / r, auto: it.auto, repeats: it.repeats, section: it.section });
    }
    return out.length ? out : null;
  };

  const levels = (s: LiveSong, p: Project): Record<string, StemLevel> =>
    Object.fromEntries(playStems(p).map((st) => [st, s.mix[st] ?? { volume: 1, mute: false, solo: false }]));

  // open the current song (or swap its audio after a tempo / key / split change).
  // Clicking + three times makes one change, not three.
  const curKey = song && proj ? audioKey(song, proj) : null;
  const [wantKey, setWantKey] = useState<string | null>(null);
  useEffect(() => {
    const same = !!curKey && !!wantKey && curKey.split("|")[0] === wantKey.split("|")[0];
    const id = window.setTimeout(() => setWantKey(curKey), same ? 450 : 0);
    return () => window.clearTimeout(id);
  }, [curKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const pendingKey = curKey !== wantKey;
  useEffect(() => {
    if (!song || !proj || proj.status !== "done" || !curKey || wantKey !== curKey) return;
    const pl = player.current!;
    const seq = ++openSeq.current;
    const sameSong = loadedKey.current?.split("|")[0] === song.pid;
    const oldRatio = sameSong ? curRatio.current : 1;
    setLoading(song.bpm || song.semitones ? t.preparing : t.loadingSong);
    (async () => {
      try {
        let g = grids[song.pid];
        if (g === undefined) {
          const r = await api.grid(song.pid).catch(() => ({ bpm: null, offset: 0 }));
          g = r.bpm ? { bpm: r.bpm, offset: r.offset } : null;
          setGrids((x) => ({ ...x, [song.pid]: g! }));
        }
        if (!peaks[song.pid]) api.peaks(song.pid).then((pk) => setPeaks((x) => ({ ...x, [song.pid]: pk })));
        const loaded = await fetchSong(song, proj);
        if (seq !== openSeq.current) return;
        const r = song.bpm && g?.bpm ? song.bpm / g.bpm : 1;
        if (sameSong && pl.ids.length) {
          const songPos = pl.position() * oldRatio;
          pl.replaceBuffers(loaded.buffers, songPos / r, toLoops(song, r), toBlocks(song, r), proj.stem_gain ?? {}, levels(song, proj));
        } else {
          pl.setSong(loaded.buffers, proj.stem_gain ?? {}, levels(song, proj));
          pl.block = 0;
          pl.blockOnly = false;
          pl.setLoops(toLoops(song, r), chainOn(song));
          pl.setArrangement(toBlocks(song, r));
          setView([0, 1]);
          setZoomBars(0);
        }
        curRatio.current = r;
        loadedKey.current = curKey;
        setLoading(null);
        setTick((x) => x + 1);
        // get the next song ready in the background
        const d = docRef.current;
        const i = d ? d.songs.findIndex((x) => x.pid === song.pid) : -1;
        const nx = d?.songs[i + 1];
        if (nx && projectsRef.current[nx.pid]?.status === "done") fetchSong(nx, projectsRef.current[nx.pid]).catch(() => {});
      } catch (e) {
        if (seq === openSeq.current) {
          setLoading(null);
          setErr((e as Error).message);
        }
      }
    })();
  }, [wantKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // loops, levels, metronome follow the song's settings
  useEffect(() => {
    const pl = player.current;
    if (!pl || !song || loadedKey.current !== curKey) return;
    pl.setLoops(toLoops(song, curRatio.current), chainOn(song));
    pl.setArrangement(toBlocks(song, curRatio.current));
  }, [song?.loops, song?.loopsOn, song?.loopMode, song?.sections, song?.arrangement, song?.arrangements, song?.arrSel, curKey, loading]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const pl = player.current;
    if (!pl || !song || !proj) return;
    for (const [st, l] of Object.entries(levels(song, proj))) pl.setLevel(st, l);
  }, [song?.mix, loading]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const pl = player.current;
    if (!pl || !song) return;
    const r = curRatio.current;
    pl.hasBeat = !!grid;
    pl.countIn = grid ? countBeats(song.countIn) : 0;
    if (grid) pl.setMetronome(song.metronome, 60 / grid.bpm / r, grid.offset / r, song.beatsPerBar);
    else pl.setMetronome(false, 0.5, 0, 4);
  }, [song?.metronome, song?.countIn, song?.beatsPerBar, grid?.bpm, grid?.offset, loading]); // eslint-disable-line react-hooks/exhaustive-deps

  // start and end markers
  useEffect(() => {
    const pl = player.current;
    if (!pl || !song || loading) return;
    const r = curRatio.current;
    const was = pl.startAt;
    pl.startAt = startT / r;
    pl.endAt = endT >= (proj?.info.duration ?? Infinity) - 0.01 ? Infinity : endT / r;
    // not played yet (still at the old start): sit on the new start
    if (!pl.playing && Math.abs(pl.position() - was) < 0.01) pl.seek(pl.startAt);
    setTick((x) => x + 1);
  }, [startT, endT, loading, song?.pid]); // eslint-disable-line react-hooks/exhaustive-deps

  // playhead
  const playing = player.current?.playing ?? false;
  // ---- the stage on the singer's and the band's tablets ----
  const [desk, setDesk] = useDesk(!solo);
  const [sharing, setSharing] = useState(false); // the dialog
  // the parts of the song in words: the arrangement's blocks, or the loops
  const arranged = isAdv(song) && arrOf(song!).length > 0;
  const rows = useMemo<(Row | null)[]>(() => {
    if (!song) return [];
    const secs = song.sections ?? [];
    const named = (l: LoopDef, i: number) => l.name?.trim() || `${t.section} ${i + 1}`;
    if (arranged)
      return arrOf(song).map((it) => {
        const i = secs.findIndex((x) => x.id === it.section);
        return i < 0 ? null : { key: secs[i].id, name: named(secs[i], i), color: secs[i].color, times: it.repeats ?? 1 };
      });
    if (!chainOn(song)) return [];
    return chain(song).map((l, i) => ({ key: l.id, name: isAdv(song) ? named(l, i) : l.name?.trim() || t.loopN.replace("{n}", String(i + 1)), color: l.color, times: l.repeats }));
  }, [song, arranged, t]); // eslint-disable-line react-hooks/exhaustive-deps
  const [chords, setChords] = useState<Show["chords"]>([]);
  const chordsOf = desk.on ? song?.pid : undefined;
  useEffect(() => {
    setChords([]);
    if (!chordsOf) return;
    let gone = false;
    // only what is known already: listening to a song now could make the music stutter
    const look = () => api.heard(chordsOf, "chords").then((h) => !gone && setChords(h.state === "done" ? ((h.items ?? []) as Show["chords"]) : []), () => {});
    look();
    const on = (e: Event) => (e as CustomEvent).detail.pid === chordsOf && look();
    window.addEventListener("heard", on);
    return () => {
      gone = true;
      window.removeEventListener("heard", on);
    };
  }, [chordsOf, chordsOn, proj?.rev]);
  const comes = (doc && ((queued ? doc.songs.find((s) => s.pid === queued) : undefined) ?? doc.songs[idx + 1])) || null;
  const show = useMemo<Show | null>(() => {
    if (!desk.on || !doc) return null;
    const about = (s: LiveSong) => {
      const p = projects[s.pid];
      return { pid: s.pid, name: p?.name ?? "…", bpm: s.bpm ?? p?.bpm ?? null, key: transposeKey(p?.key ?? null, s.semitones) };
    };
    const me = song ? about(song) : null;
    const glow: Show["glow"] = {};
    const pk = song ? peaks[song.pid] : undefined;
    if (song && proj?.status === "done" && pk) {
      const ids = playStems(proj);
      const solos = ids.some((s) => song.mix[s]?.solo);
      const steps = Math.ceil(proj.info.duration / GLOW);
      const heard: Record<string, boolean[]> = {};
      for (const st of ids) {
        const m = song.mix[st];
        if (!pk[st]?.length || m?.mute || (solos && !m?.solo)) continue;
        const each = pk[st].length / steps;
        for (const spot of spotsFor([instrumentOf(proj, st)])) {
          const row = (heard[spot] ??= new Array(steps).fill(false));
          for (let i = 0; i < steps; i++) row[i] ||= pk[st].slice(Math.floor(i * each), Math.ceil((i + 1) * each)).some((v) => v > 0.06);
        }
      }
      for (const [spot, row] of Object.entries(heard)) glow[spot] = row.map((x) => (x ? "1" : "0")).join("");
    }
    const flats = usesFlats(proj?.key ?? null, song?.semitones ?? 0);
    return {
      set: doc.name,
      songs: doc.songs.map(about),
      current: song?.pid ?? null,
      next: comes?.pid ?? null,
      nextName: comes ? (projects[comes.pid]?.name ?? "") : "",
      title: me?.name ?? "",
      bpm: me?.bpm ?? null,
      key: me?.key ?? null,
      duration: proj?.info.duration ?? 0,
      theme: settings?.theme ?? "dark",
      parts: rows.map((r) => r?.name ?? ""),
      rows,
      arranged,
      blocks: arranged && song ? arrOf(song).map((it, i) => ({ start: 0, end: 0, ...song.sections?.find((x) => x.id === it.section), name: rows[i]?.name ?? "" })).map(({ start, end, name }) => ({ start, end, name })) : null,
      lyrics: song?.lyrics ?? [],
      chords: chords.map(([a, b, n]) => [a, b, moveChord(n, song?.semitones ?? 0, flats)]),
      glow,
    };
  }, [desk.on, doc, projects, peaks, rows, chords, comes?.pid, settings?.theme]); // eslint-disable-line react-hooks/exhaustive-deps
  useStageFeed(desk.on && !solo, show, player.current, curRatio.current);

  const acceptAsk = (r: DeskAsk): string | null => {
    const pl = player.current;
    if (!pl || !doc) return null;
    if (r.kind === "song") {
      const before = queued ?? "-";
      if (r.arg !== doc.current && doc.songs.some((s) => s.pid === r.arg)) pickSong(String(r.arg));
      return before;
    }
    if (r.kind === "key" || r.kind === "tempo") {
      const d = r.arg === 1 ? 1 : -1;
      const own = r.song ? projects[r.song]?.bpm : null;
      if (r.song && r.kind === "key") editSong(r.song, (s) => ({ ...s, semitones: Math.max(-12, Math.min(12, s.semitones + d)) }));
      else if (r.song && own) editSong(r.song, (s) => ({ ...s, bpm: Math.round((s.bpm ?? own) + 3 * d) }));
    } else if (r.kind === "goto") {
      seeked.current = true;
      if (pl.arrangement) pl.jumpToBlock(Number(r.arg));
      else pl.jumpToLoop(Number(r.arg));
    } else if (pl.playing) {
      if (r.kind === "again") pl.onceMore();
      else if (r.kind === "hold") pl.hold();
      else if (r.kind === "finish") pl.finish();
      else if (r.kind === "on") pl.cue();
    }
    setTick((x) => x + 1);
    return null;
  };
  /** an accepted song was taken back, and you agree: line up what was next before */
  const undoAsk = (r: DeskAsk) => {
    if (queued !== r.arg) return; // you picked something else since
    if (r.undo && r.undo !== "-" && doc?.songs.some((s) => s.pid === r.undo)) pickSong(r.undo);
    else setQueued(null);
  };
  // nobody answered in time
  const partNow = desk.on ? (player.current?.partNow() ?? -1) : -1;
  useEffect(() => {
    if (desk.on) api.stageExpire(["again", "hold"]).catch(() => {});
  }, [partNow]); // eslint-disable-line react-hooks/exhaustive-deps
  const songOver = () => {
    if (desk.on) api.stageExpire(["song", "again", "hold", "on", "goto", "finish"]).catch(() => {});
  };
  const songOverRef = useRef(songOver);
  songOverRef.current = songOver;
  const wasSong = useRef<string | null>(null);
  useEffect(() => {
    const now = doc?.current ?? null;
    if (desk.on && wasSong.current && wasSong.current !== now) {
      songOver();
      api.stageExpire(["key", "tempo"]).catch(() => {});
    }
    wasSong.current = now;
  }, [doc?.current]); // eslint-disable-line react-hooks/exhaustive-deps
  // an agreed song has started, or you chose another one after all: the singer sees that
  useEffect(() => {
    for (const r of desk.requests) {
      if (r.kind !== "song" || !r.undo) continue;
      if (r.arg === doc?.current && (r.state === "accepted" || r.state === "unwanted")) api.stageAnswer(r.id, "gone").then(setDesk, () => {});
      else if (r.state === "accepted" && r.arg !== queued) api.stageAnswer(r.id, "declined").then(setDesk, () => {});
    }
  }, [desk.requests, doc?.current, queued]); // eslint-disable-line react-hooks/exhaustive-deps

  // the screen stays on while a song plays, and between songs in Live mode
  const awake = playing || (stage && active);
  useEffect(() => {
    if (!awake) return;
    const stay = () => void stayAwake().catch(() => {});
    stay();
    const every = window.setInterval(stay, 30_000);
    return () => window.clearInterval(every);
  }, [awake]);
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const f = () => {
      setTick((x) => x + 1);
      raf = requestAnimationFrame(f);
    };
    raf = requestAnimationFrame(f);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  useEffect(() => {
    const on = (e: Event) => {
      const pl = player.current;
      if (pl?.playing && (e as CustomEvent).detail !== pl) pl.pause(), setTick((x) => x + 1);
    };
    window.addEventListener(PLAY_STARTED, on);
    return () => window.removeEventListener(PLAY_STARTED, on);
  }, []);
  // on the song page: the small player at the bottom shows and controls this one
  if (solo) solo.controls.current = { toggle: () => void toggle(), position: () => player.current?.position() ?? 0, duration: () => player.current?.duration ?? 0 };
  useEffect(() => solo?.onPlaying(playing), [playing]); // eslint-disable-line react-hooks/exhaustive-deps

  // jobs: splitting an instrumental
  const instJob = song ? jobs.filter((j) => j.project_id === song.pid && j.kind === "instruments" && j.state !== "cancelled").pop() : undefined;
  const instBusy = !!instJob && BUSY.includes(instJob.state);
  useEffect(() => {
    if (instJob?.state !== "done" || !song) return;
    api.project(song.pid).then((p) => setProjects((x) => ({ ...x, [p.id]: p })));
  }, [instJob?.state]); // eslint-disable-line react-hooks/exhaustive-deps
  // the drums or vocals were split further on the song page: the same here
  const moreDone = song ? jobs.filter((j) => j.project_id === song.pid && (j.kind === "drums" || j.kind === "vocals") && j.state === "done").map((j) => j.id).join() : "";
  useEffect(() => {
    if (moreDone && song) api.project(song.pid).then((p) => setProjects((x) => ({ ...x, [p.id]: p })));
  }, [moreDone]); // eslint-disable-line react-hooks/exhaustive-deps
  // the song page switched to the other split: show its stems and waveforms here too
  useEffect(() => {
    const on = (e: Event) => {
      const p = (e as CustomEvent<Project>).detail;
      setProjects((x) => (x[p.id] ? { ...x, [p.id]: p } : x));
      api.peaks(p.id).then((pk) => setPeaks((x) => (x[p.id] ? { ...x, [p.id]: pk } : x)), () => {});
    };
    window.addEventListener("song-changed", on);
    return () => window.removeEventListener("song-changed", on);
  }, []);

  // ---- transport ----
  const toggle = async () => {
    const pl = player.current;
    if (!pl || loading || !pl.ids.length) return;
    if (pl.playing) {
      // live: stop on the next bar line, so an early or late press still ends cleanly
      if (stage && grid) pl.pauseAtBar();
      else pl.pause();
    } else {
      window.dispatchEvent(new CustomEvent(PLAY_STARTED, { detail: pl })); // one thing plays at a time
      let from = pl.position();
      if (!stage && !seeked.current && song) {
        const r = curRatio.current;
        const at = from * r; // song seconds
        const blk = pl.arrangement?.[pl.block];
        const l = chainOn(song) ? chain(song).find((x) => at >= x.start - 0.02 && at < x.end) : undefined;
        if (blk) from = blk.start; // advanced: back to the start of the block you're on
        else if (l) from = l.start / r;
        else if (playFrom.current != null) from = playFrom.current;
      }
      seeked.current = false;
      playFrom.current = from;
      await pl.play(from);
    }
    setTick((x) => x + 1);
  };
  const openSong = (pid: string) => {
    player.current?.stop();
    seeked.current = true;
    playFrom.current = null;
    setQueued(null);
    setDoc((d) => (d ? { ...d, current: pid } : d)); // not an undo step
  };
  // pick a song: open it now, or (while one is playing) line it up without stopping the music
  const pickSong = (pid: string) => {
    if (!doc) return;
    if (pid === doc.current) return setQueued(null);
    if (!player.current?.playing) return openSong(pid);
    setQueued(pid);
    const s = doc.songs.find((x) => x.pid === pid);
    const p = projects[pid];
    if (s && p?.status === "done") fetchSong(s, p).catch(() => {}); // load it now so the switch is instant
  };
  const switchNow = () => {
    if (queued && doc?.songs.some((s) => s.pid === queued)) openSong(queued);
    else setQueued(null);
  };
  const step = (dir: 1 | -1) => {
    if (!doc || idx < 0) return;
    const from = queued ? doc.songs.findIndex((s) => s.pid === queued) : idx;
    const n = doc.songs[(from < 0 ? idx : from) + dir];
    if (n) pickSong(n.pid);
  };

  // zoom the waveform around the playhead (buttons and + / − keys)
  const zoomBy = (k: number) => {
    setZoomBars(k > 1 && (view[1] - view[0]) * k >= 0.999 ? 0 : -1);
    setView(([a, b]) => {
      const w = Math.max(1 / 256, Math.min(1, (b - a) * k));
      if (w >= 0.999) return [0, 1];
      const pl = player.current;
      const f = pl && pl.duration ? Math.min(1, Math.max(0, pl.position() / pl.duration)) : 0;
      const c = f >= a && f <= b ? f : (a + b) / 2;
      const na = Math.max(0, Math.min(1 - w, c - ((c - a) / (b - a)) * w));
      return [na, na + w];
    });
  };

  // move a song up or down the set list
  const songList = useRef<HTMLOListElement>(null);
  const [songGap, setSongGap] = useState<number | null>(null); // where a dragged song would go
  const moveSong = (pid: string, d: number) =>
    edit((doc) => {
      const songs = [...doc.songs];
      const i = songs.findIndex((s) => s.pid === pid);
      const j = i + d;
      if (i < 0 || j < 0 || j >= songs.length) return doc;
      [songs[i], songs[j]] = [songs[j], songs[i]];
      return { ...doc, songs };
    });

  // ---- correct the detected tempo (the music doesn't change) ----
  const fixBpm = async (bpm: number, offset?: number) => {
    if (!song || !rawGrid) return;
    const old = rawGrid.bpm;
    const pid = song.pid;
    setFixing(true);
    try {
      const g = await api.fixGrid(pid, Math.round(bpm * 100) / 100, offset);
      setGrids((x) => ({ ...x, [pid]: { bpm: g.bpm, offset: g.offset } }));
      setProjects((x) => (x[pid] ? { ...x, [pid]: { ...x[pid], bpm: g.bpm } } : x));
      // a changed playing tempo keeps the same speed: scale it with the correction
      editSong(pid, (s) => ({ ...s, bpm: s.bpm ? Math.round(((s.bpm * g.bpm) / old) * 10) / 10 : null }));
      setTapped(null);
      taps.current = [];
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setFixing(false);
    }
  };
  const [tapPulse, setTapPulse] = useState(0);
  // tapping only counts while "Tap tempo" is switched on (a stray T can't change the tempo)
  const [tapOn, setTapOn] = useState(false);
  const tap = () => {
    setTapPulse((x) => x + 1); // the Tap button pulses on every hit, from T or the mouse
    const pl = player.current;
    const now = performance.now() / 1000;
    const r = curRatio.current;
    const list = taps.current;
    if (list.length && now - list[list.length - 1].t > 2.5) list.length = 0; // a pause starts a new count
    list.push({ t: now, pos: pl?.playing ? pl.position() * r : null });
    if (list.length > 16) list.shift();
    if (list.length < 4) return setTapped({ bpm: 0, offset: null, n: list.length });
    const iv = list.slice(1).map((x, i) => x.t - list[i].t).sort((a, b) => a - b);
    const wall = iv[Math.floor(iv.length / 2)]; // median: one late tap doesn't spoil it
    const period = wall * r; // in the song's own time (the audio may be playing faster or slower)
    // where the beats fall: average the taps' phase on a circle (so 0.99 and 0.01 agree)
    const ps = list.filter((x) => x.pos != null).map((x) => x.pos!);
    let offset: number | null = null;
    if (ps.length >= 4) {
      let c = 0;
      let sn = 0;
      for (const p of ps) {
        c += Math.cos((2 * Math.PI * p) / period);
        sn += Math.sin((2 * Math.PI * p) / period);
      }
      offset = (((Math.atan2(sn, c) / (2 * Math.PI)) * period) % period + period) % period;
    }
    const got = { bpm: Math.round(600 / period) / 10, offset, n: list.length };
    setTapped(got);
    // playing: apply it as soon as you stop tapping (more taps refine it), and let the click carry on
    if (offset != null && song && rawGrid) {
      if (tapTimer.current) clearTimeout(tapTimer.current);
      const pid = song.pid;
      const keep = beforeTap?.pid === pid ? beforeTap : { pid, bpm: rawGrid.bpm, offset: rawGrid.offset, metronome: song.metronome };
      tapTimer.current = window.setTimeout(async () => {
        tapTimer.current = null;
        setBeforeTap(keep);
        await fixBpm(got.bpm, offset);
        editSong(pid, (s) => ({ ...s, metronome: true }));
        setTapOn(false); // done: the click carries on by itself
      }, 900);
    }
  };
  const undoTap = async () => {
    if (!beforeTap || !song || beforeTap.pid !== song.pid) return;
    const b = beforeTap;
    await fixBpm(b.bpm, b.offset);
    editSong(b.pid, (s) => ({ ...s, metronome: b.metronome }));
    setBeforeTap(null);
  };

  // ---- foot pedal, MIDI keyboard ----
  const busyWithDialog = sharing || adding || !!ask || exporting || pedals;
  const doAction = (a: Action) => {
    const pl = player.current;
    if (a === "play") toggle();
    else if (a === "cue") pl?.cue();
    else if (a === "start") (seeked.current = true), pl?.seek(pl.startAt);
    else if (a === "next") step(1);
    else if (a === "prev") step(-1);
    else if (a === "switch") switchNow();
    else if (a === "loops" && song) editSong(song.pid, (s) => ({ ...s, loopsOn: !s.loopsOn }));
    else if (a === "tap" && !stage && tapOn) tap();
    setTick((x) => x + 1);
  };
  const onMidi = useRef<(id: string) => void>(() => {});
  onMidi.current = (id) => {
    const a = active && !busyWithDialog ? actionFor(settings?.controls, id) : undefined;
    if (a) doAction(a);
  };
  const usesMidi = Object.values(settings?.controls ?? {}).some((x) => x?.startsWith("midi:"));
  useEffect(() => {
    if (!active || !usesMidi) return; // nobody is asked for MIDI access who doesn't use it
    midi.start();
    return midi.onPress((id) => onMidi.current(id));
  }, [active, usesMidi]);

  // ---- keyboard ----
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (typingIn(e.target) || forSlider(e)) return;
      if (busyWithDialog) return;
      const pl = player.current;
      // a key you gave to a pedal comes first; holding the pedal down counts once
      const own = actionFor(settings?.controls, keyId(e));
      if (own && !(e.key === "Enter" && e.shiftKey)) return e.preventDefault(), e.repeat ? undefined : doAction(own);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !e.shiftKey) return e.preventDefault(), doUndo();
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === "y" || (e.key.toLowerCase() === "z" && e.shiftKey))) return e.preventDefault(), doRedo();
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") return e.preventDefault(), findBox.current?.focus();
      if (moving) {
        if (e.key === "ArrowUp") return e.preventDefault(), moveSong(moving, -1);
        if (e.key === "ArrowDown") return e.preventDefault(), moveSong(moving, 1);
        if (e.key === "Enter" || e.key === "Escape") return e.preventDefault(), setMoving(null);
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "/") return e.preventDefault(), findBox.current?.focus();
      if (e.code === "Space") return e.preventDefault(), toggle();
      if (e.key === "Enter" && e.shiftKey) return e.preventDefault(), switchNow();
      if (e.key === "Enter") return e.preventDefault(), pl?.cue(), setTick((x) => x + 1);
      if (e.key === "Escape" && queued) return e.preventDefault(), setQueued(null);
      if (e.key === "ArrowRight") return e.preventDefault(), step(1);
      if (e.key === "ArrowLeft") return e.preventDefault(), step(-1);
      if (e.key === "+" || e.key === "=") return e.preventDefault(), zoomBy(0.5);
      if (e.key === "-" || e.key === "_") return e.preventDefault(), zoomBy(2);
      if (e.key.toLowerCase() === "t" && !stage && tapOn) return e.preventDefault(), tap();
      if (e.key.toLowerCase() === "l" && song) return editSong(song.pid, (s) => ({ ...s, loopsOn: !s.loopsOn }));
      if (/^[1-9]$/.test(e.key) && pl) {
        seeked.current = true;
        if (pl.arrangement) pl.jumpToBlock(+e.key - 1);
        else pl.jumpToLoop(+e.key - 1);
        setTick((x) => x + 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // ---- prepare every song (tempo / key copies) before the show ----
  const prepareAll = async () => {
    if (!doc) return;
    const todo = doc.songs.filter((s) => (s.bpm || s.semitones) && projects[s.pid]?.status === "done");
    setPreparing({ done: 0, total: todo.length });
    for (let i = 0; i < todo.length; i++) {
      try {
        await api.setTempo(todo[i].pid, todo[i].bpm, todo[i].semitones);
      } catch (e) {
        setErr((e as Error).message);
      }
      setPreparing({ done: i + 1, total: todo.length });
    }
    window.setTimeout(() => setPreparing(null), 2500);
  };

  const shell = solo ? "" : "page ";
  if (err && !doc) return <div className={`${shell}error-text`}>{err}</div>;
  if (!doc) return <div className={`${shell}muted`}>…</div>;

  const pl = player.current;
  const pos = (pl?.position() ?? 0) * curRatio.current; // song seconds
  const duration = proj ? proj.info.duration : 0;
  const stems = proj && proj.status === "done" ? playStems(proj) : [];
  // on stage: the instruments whose part sounds around now
  const lit = (() => {
    const pk = song ? peaks[song.pid] : undefined;
    if (!stage || !playing || !pk || !pl || !duration) return "";
    const heard = stems.filter((s) => {
      const p = pk[s];
      if (!p?.length || !pl.audible(s)) return false;
      const at = (x: number) => Math.max(0, Math.min(p.length, Math.round((x / duration) * p.length)));
      return p.slice(at(pos - 0.6), at(pos + 0.6) + 1).some((v) => v > 0.06);
    });
    return spotsFor(heard.map((s) => instrumentOf(proj, s))).join(" ");
  })();
  const mixPeaks = (() => {
    const pk = song ? peaks[song.pid] : undefined;
    if (!pk || !pl) return [];
    const ids = stems.filter((s) => pk[s] && pl.audible(s));
    if (!ids.length) return [];
    const n = pk[ids[0]].length;
    const out = new Array(n).fill(0);
    for (const s of ids) for (let i = 0; i < n; i++) out[i] = Math.max(out[i], pk[s][i]);
    return out;
  })();
  const loopNow = pl && pl.loopsOn && pl.active >= 0 && song ? chain(song)[pl.active] : undefined;
  // advanced: which block of the arrangement is playing, and its section
  const blkIdx = pl?.arrangement ? pl.blockNow() : -1;
  const blkItem = blkIdx >= 0 ? (song ? arrOf(song)[blkIdx] : undefined) : undefined;
  const blkSec = blkItem ? song?.sections?.find((x) => x.id === blkItem.section) : undefined;
  const blkPlayer = blkIdx >= 0 ? pl?.arrangement?.[blkIdx] : undefined;
  const playU = blkPlayer ? (pos / curRatio.current - blkPlayer.start) / (blkPlayer.end - blkPlayer.start) : null;
  const blkTimes = blkItem?.repeats ?? 1;
  const next = doc.songs[idx + 1];
  const upNext = (queued ? doc.songs.find((s) => s.pid === queued) : undefined) ?? null;

  // zoomed in and playing: keep the playhead in view, a page at a time
  if (playing && duration && view[1] - view[0] < 0.999) {
    const f = pos / duration;
    const w = view[1] - view[0];
    if (f > view[1] - w * 0.08 || f < view[0]) {
      const a0 = Math.max(0, Math.min(1 - w, f - w * 0.1));
      if (Math.abs(a0 - view[0]) > 1e-4) queueMicrotask(() => setView([a0, a0 + w]));
    }
  }

  const heardAt = song &&
    proj && {
      pid: song.pid,
      rev: `${proj.rev ?? 0}|${rawGrid?.bpm ?? ""}|${rawGrid?.offset ?? ""}`,
      pos,
      songKey: proj.key,
      semitones: song.semitones,
      bpm: song.bpm,
      onSeek: (s: number) => {
        seeked.current = true;
        pl?.seek(s / curRatio.current);
        setTick((x) => x + 1);
      },
    };
  const toggleChords = () => {
    localStorage.setItem("littlesound.chords", chordsOn ? "0" : "1");
    setChordsOn(!chordsOn);
  };

  const matches = (s: LiveSong) => {
    const q = find.trim().toLowerCase();
    if (!q) return true;
    const p = projects[s.pid];
    return [p?.name, p?.key, transposeKey(p?.key ?? null, s.semitones), s.notes, String(s.bpm ?? p?.bpm ?? "")].some((x) => x && x.toLowerCase().includes(q));
  };

  const addLoop = (start: number, end: number) => {
    if (!song) return;
    editSong(song.pid, (s) => ({
      ...s,
      loops: [...s.loops, { id: uid(), start, end, repeats: 2, fade: 0, color: LOOP_COLORS[s.loops.length % LOOP_COLORS.length] }],
    }));
  };
  // you name each section yourself (Intro, Body, Chorus… are only examples);
  // a new one gets its name box focused
  const addSection = (start: number, end: number) => {
    if (!song) return;
    const id = uid();
    editSong(song.pid, (s) => {
      const secs = s.sections ?? [];
      return { ...s, sections: [...secs, { id, start, end, repeats: 2, fade: 0, color: LOOP_COLORS[secs.length % LOOP_COLORS.length], name: "" }] };
    });
    setNameFocus(id);
  };
  const secName = (l: LoopDef, i: number) => l.name?.trim() || `${t.section} ${i + 1}`;
  const newItem = (section: string): ArrItem => ({ id: uid(), section, auto: {} });
  const adv = isAdv(song);
  const arr = song ? arrOf(song) : [];
  // ---- several arrangements of one song (Full, Short…) ----
  const arrName = song?.arrangements?.find((a) => a.id === song.arrSel)?.name ?? song?.arrangements?.[0]?.name ?? t.arrFull;
  const changeArrs = (what: { copy?: boolean; add?: boolean; pick?: string; rename?: string; remove?: boolean }, live = false) => {
    if (!song) return;
    editSong(
      song.pid,
      (s0) => {
        const s = s0.arrangements?.length ? s0 : withArr(s0, arrOf(s0), t.arrFull);
        const list = s.arrangements!;
        const cur = list.find((a) => a.id === s.arrSel) ?? list[0];
        if (what.pick) return { ...s, arrSel: what.pick };
        if (what.rename != null) return { ...s, arrangements: list.map((a) => (a.id === cur.id ? { ...a, name: what.rename! } : a)) };
        if (what.remove) {
          const rest = list.filter((a) => a.id !== cur.id);
          return rest.length ? { ...s, arrangements: rest, arrSel: rest[0].id } : s;
        }
        const id = uid();
        // a copy is its own: new blocks, new links, so changing "Short" never changes "Full"
        const links = new Map<string, string>();
        const relink = (l: string) => links.get(l) ?? (links.set(l, uid()), links.get(l)!);
        const items = what.copy ? cur.items.map((x) => ({ ...(JSON.parse(JSON.stringify(x)) as ArrItem), id: uid(), ...(x.link ? { link: relink(x.link) } : {}) })) : [];
        const names = new Set(list.map((a) => a.name));
        let n = list.length + 1;
        while (names.has(`${t.arrangement} ${n}`)) n++;
        return { ...s, arrangements: [...list, { id, name: `${t.arrangement} ${n}`, items }], arrSel: id };
      },
      !live,
    );
    if (what.pick || what.copy || what.add || what.remove) setSelBlock(0);
  };
  const arrPicker = song ? (
    <select className="arr-pick" aria-label={t.arrPick} title={t.arrPickHelp} value={song.arrSel ?? song.arrangements?.[0]?.id ?? "a1"} onChange={(e) => (changeArrs({ pick: e.target.value }), e.target.blur())}>
      {(song.arrangements?.length ? song.arrangements : [{ id: "a1", name: t.arrFull }]).map((a) => (
        <option key={a.id} value={a.id}>
          {a.name || t.arrangement}
        </option>
      ))}
    </select>
  ) : null;
  // Live mode: the song written out in words, "Intro · Verse twice · Coda"; the same part
  // several times in a row is written once
  const written = stage ? writtenParts(rows, arranged, arranged ? blkIdx : pl?.loopsOn ? pl.active : -1, pl?.passNow() ?? 0) : [];
  const setLoop = (lid: string, patch: Partial<LoopDef>) => song && editSong(song.pid, (s) => ({ ...s, loops: s.loops.map((l) => (l.id === lid ? { ...l, ...patch } : l)) }));
  const moveLoop = (i: number, d: number) =>
    song &&
    editSong(song.pid, (s) => {
      const loops = [...s.loops];
      const j = i + d;
      if (j < 0 || j >= loops.length) return s;
      [loops[i], loops[j]] = [loops[j], loops[i]];
      return { ...s, loops };
    });
  const setMix = (st: string, patch: Partial<StemLevel>) =>
    song && editSong(song.pid, (s) => ({ ...s, mix: { ...s.mix, [st]: { ...(s.mix[st] ?? { volume: 1, mute: false, solo: false }), ...patch } } }), !("volume" in patch));

  const passText = () => {
    if (!pl || !loopNow) return song && chain(song).length && pl?.loopsOn ? t.afterLoops : "";
    const a = Math.min(pl.passes + 1, loopNow.repeats || Infinity);
    if (pl.cueing) return t.leaving;
    if (loopNow.repeats <= 0 || loopNow.fade > 0) return t.passVamp.replace("{a}", String(pl.passes + 1));
    return t.pass.replace("{a}", String(a)).replace("{b}", String(loopNow.repeats));
  };

  return (
    <div className={`${shell}live ${stage ? "stage" : ""} ${solo ? "solo" : ""}`}>
      {stage && <StageScene lit={lit} />}
      <div className="row live-head">
        {!solo && (
          <button className="ghost" onClick={() => (player.current?.stop(), onClose())}>
            ← {t.back}
          </button>
        )}
        {solo ? (
          <span className="muted small">{t.arrangeHelp}</span>
        ) : renaming ? (
          <input
            autoFocus
            defaultValue={doc.name}
            onBlur={(e) => (edit((d) => ({ ...d, name: e.target.value.trim() || d.name })), setRenaming(false))}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          />
        ) : (
          <h1 onDoubleClick={() => setRenaming(true)} title={t.rename}>
            {doc.name}
          </h1>
        )}
        <div className="spacer" />
        <button className="icon" title={`${t.undo} (Ctrl+Z)`} aria-label={t.undo} disabled={!undo.current.length} onClick={doUndo}>
          ↶
        </button>
        <button className="icon" title={`${t.redo} (Ctrl+Y)`} aria-label={t.redo} disabled={!redo.current.length} onClick={doRedo}>
          ↷
        </button>
        {!solo && (
          <button title={t.prepareSetHelp} onClick={prepareAll} disabled={!!preparing}>
            {preparing ? (preparing.done < preparing.total ? `${t.preparing} ${preparing.done}/${preparing.total}` : `✓ ${t.prepared}`) : t.prepareSet}
          </button>
        )}
        <button title={t.ctlHelp} onClick={() => setPedals(true)}>
          {t.ctlButton}
        </button>
        {!solo && (
          <button className={desk.on ? "on" : ""} title={t.shareButtonHelp} onClick={(e) => (e.currentTarget.blur(), setSharing(true))}>
            {t.shareButton}
            {desk.on && ` · ${desk.devices.filter((d) => d.here).length}`}
          </button>
        )}
        {!solo && <div className="seg" role="group" aria-label={t.modeLabel}>
          <button className={!stage ? "on" : ""} aria-pressed={!stage} title={t.designModeHelp} onClick={() => setStage(false)}>
            ✎ {t.designMode}
          </button>
          <button className={stage ? "on" : ""} aria-pressed={stage} title={t.liveModeHelp} onClick={() => setStage(true)}>
            ● {t.liveMode}
          </button>
        </div>}
      </div>
      {desk.on && <AskBars desk={desk} setDesk={setDesk} active={active && !busyWithDialog} onAccept={acceptAsk} onUndo={undoAsk} />}
      {err && (
        <div className="error-text" onClick={() => setErr(null)} style={{ cursor: "pointer" }}>
          {err} ✕
        </div>
      )}
      {pl && pl.out.state !== "ok" && (
        <button className="ears-warn" onClick={() => setOutputs(true)}>
          🎧 {t[`outState_${pl.out.state}`]}
        </button>
      )}

      <div className="live-grid">
        <div className="live-main">
          {!song || !proj ? (
            <div className="card empty-song">
              <p className="muted">{t.noSongsYet}</p>
              <button className="primary" onClick={() => setAdding(true)}>
                + {t.addSongs}
              </button>
            </div>
          ) : proj.status !== "done" ? (
            <div className="card empty-song muted">
              {proj.name}: {t.notSplit}
            </div>
          ) : (
            <>
              <div className="song-head">
                <div>
                  {!solo && <div className="song-title">{proj.name}</div>}
                  <div className="muted facts">
                    <span>
                      {formatTime(pos)} / {formatTime(duration)}
                    </span>
                    {grid && (
                      <span>
                        {t.bpm} <b>{(song.bpm ?? grid.bpm).toFixed(1).replace(/\.0$/, "")}</b>
                      </span>
                    )}
                    {proj.key && (
                      <span>
                        {t.key} <b>{transposeKey(proj.key, song.semitones)}</b>
                      </span>
                    )}
                    {(loading || pendingKey) && <span className="busy">{loading ?? t.preparing}</span>}
                  </div>
                </div>
                <div className="spacer" />
                {stage && !upNext && next && (
                  <div className="next-up">
                    <span className="muted">{t.next} →</span> <b>{projects[next.pid]?.name}</b>
                  </div>
                )}
              </div>

              {upNext && (
                <div className="queued-bar card">
                  <span className="muted">{t.upNext}</span>
                  <b>
                    {doc.songs.indexOf(upNext) + 1}. {projects[upNext.pid]?.name ?? "…"}
                  </b>
                  <span className="muted small">{t.upNextHelp}</span>
                  <div className="spacer" />
                  <button className="primary" onClick={switchNow} title="Shift+Enter">
                    {t.switchNow} ⇧⏎
                  </button>
                  <button className="ghost" onClick={() => setQueued(null)} title="Esc">
                    {t.cancel}
                  </button>
                </div>
              )}
              <div className="transport card">
                <button className={`icon primary big ${pl?.pauseAt != null ? "pausing" : ""}`} onClick={toggle} disabled={!!loading} aria-label={playing ? t.pause : t.play} title={`${playing ? t.pause : t.play} (Space)`}>
                  {playing ? (
                    <svg width="18" height="18" viewBox="0 0 14 14" fill="currentColor"><rect x="2" y="1" width="3.6" height="12" rx="1" /><rect x="8.4" y="1" width="3.6" height="12" rx="1" /></svg>
                  ) : (
                    <svg width="18" height="18" viewBox="0 0 14 14" fill="currentColor"><path d="M3 1.5v11a1 1 0 0 0 1.5.86l9-5.5a1 1 0 0 0 0-1.72l-9-5.5A1 1 0 0 0 3 1.5z" /></svg>
                  )}
                </button>
                <button className="icon" onClick={() => ((seeked.current = true), pl?.seek(pl.startAt), setTick((x) => x + 1))} title={t.stop} aria-label={t.stop}>
                  ⏮
                </button>
                {!solo && <button className="icon" onClick={() => step(-1)} disabled={idx <= 0} title={`${t.prev} (←)`} aria-label={t.prev}>
                  <svg width="16" height="14" viewBox="0 0 16 14" fill="currentColor"><path d="M8 1.5v11L1 7zM15 1.5v11L8 7z" /></svg>
                </button>}
                {!solo && <button className="icon" onClick={() => step(1)} disabled={!next} title={`${t.next} (→)`} aria-label={t.next}>
                  <svg width="16" height="14" viewBox="0 0 16 14" fill="currentColor"><path d="M1 1.5v11L8 7zM8 1.5v11L15 7z" /></svg>
                </button>}
                {!stage && adv && (
                  <button className={rack ? "on" : ""} onClick={() => setRack(!rack)} title={t.arrangementBtnHelp} aria-pressed={rack}>
                    ▦ {t.arrangementBtn}
                  </button>
                )}
                {blkSec && (
                  <div className="loop-status on" style={{ ["--loop" as string]: blkSec.color }}>
                    <b>{t.blockN.replace("{name}", secName(blkSec, (song.sections ?? []).indexOf(blkSec))).replace("{n}", String(blkIdx + 1)).replace("{total}", String(arr.length))}</b>
                    {blkTimes !== 1 && !blockOnly && (
                      <span>
                        {" "}
                        {pl?.cueing
                          ? t.leaving
                          : blkTimes <= 0
                            ? t.passVamp.replace("{a}", String((pl?.passNow() ?? 0) + 1))
                            : t.pass.replace("{a}", String(Math.min((pl?.passNow() ?? 0) + 1, blkTimes))).replace("{b}", String(blkTimes))}
                      </span>
                    )}
                  </div>
                )}
                {(pl?.holding || pl?.finishing) && <div className="loop-status on note">{pl.holding ? t.holdingNow : t.finishingNow}</div>}
                {blkSec && (blkTimes !== 1 || pl?.holding) && playing && !blockOnly && (
                  <button className="cue" onClick={() => (pl?.cue(), setTick((x) => x + 1))} title="Enter">
                    {t.next} ⏎
                  </button>
                )}
                <div className={`loop-status ${loopNow ? "on" : ""}`} style={loopNow ? { ["--loop" as string]: loopNow.color } : undefined}>
                  {loopNow && (
                    <b>
                      {t.loopN.replace("{n}", String((pl?.active ?? 0) + 1))}
                      {loopNow.name ? ` · ${loopNow.name}` : ""}
                    </b>
                  )} <span>{passText()}</span>
                </div>
                {loopNow && (
                  <button className="cue" onClick={() => (pl?.cue(), setTick((x) => x + 1))} title="Enter">
                    {t.next} ⏎
                  </button>
                )}
                <div className="spacer" />
                <button className={chordsOn ? "on" : ""} aria-pressed={chordsOn} title={t.hearChordsHelp} onClick={(e) => (e.currentTarget.blur(), toggleChords())}>
                  {t.hearChords}
                </button>
                {!stage && grid && (
                  <>
                    <button
                      className={`icon ${song.metronome ? "on" : ""}`}
                      aria-pressed={song.metronome}
                      title={t.metronome}
                      aria-label={t.metronome}
                      onClick={() => editSong(song.pid, (s) => ({ ...s, metronome: !s.metronome }))}
                    >
                      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round">
                        <path d="M5.6 1.8h4.8l2.6 12.4H3z" />
                        <path d="M3.9 10.6h8.2" />
                        <path d="M8 10.4 11.8 3.6" strokeLinecap="round" />
                        <circle cx="10.6" cy="5.8" r="1" fill="currentColor" stroke="none" />
                      </svg>
                    </button>
                    <label className="row countin-pick" title={t.countInHelp}>
                      <span className="muted">{t.countIn}</span>
                      <select value={countBeats(song.countIn)} onChange={(e) => editSong(song.pid, (s) => ({ ...s, countIn: +e.target.value }))}>
                        <option value={0}>{t.snapOff}</option>
                        <option value={4}>4</option>
                        <option value={8}>8</option>
                      </select>
                    </label>
                    <label className="row countin-pick" title={t.clickSoundHelp}>
                      <select value={clickSound} onChange={(e) => setClickSound(e.target.value as ClickSound)} aria-label={t.clickSound}>
                        <option value="click">{t.soundClick}</option>
                        <option value="hihat">{t.soundHihat}</option>
                        <option value="snare">{t.soundSnare}</option>
                        <option value="sticks">{t.soundSticks}</option>
                      </select>
                      <button className={`icon ${pl && pl.out.setup.mode !== "same" ? "on" : ""}`} title={t.outTitle} aria-label={t.outTitle} onClick={(e) => (e.preventDefault(), e.currentTarget.blur(), setOutputs(true))}>
                        🎧
                      </button>
                    </label>
                    <TempoSongBox song={song} grid={grid} busy={!!loading} onCommit={(v) => editSong(song.pid, (s) => ({ ...s, bpm: Math.abs(v - grid.bpm) < 0.05 ? null : v }))} t={t} />
                    {!stage && (
                      <div className="bpm-fix" title={t.bpmFixHelp}>
                        <button disabled={fixing} onClick={() => rawGrid && fixBpm(rawGrid.bpm / 2)} title={t.bpmHalfHelp}>
                          ½×
                        </button>
                        <button disabled={fixing} onClick={() => rawGrid && fixBpm(rawGrid.bpm * 2)} title={t.bpmDoubleHelp}>
                          2×
                        </button>
                        <button
                          className={tapOn ? "on" : ""}
                          aria-pressed={tapOn}
                          onClick={() => {
                            setTapOn(!tapOn);
                            taps.current = [];
                            setTapped(null);
                          }}
                          title={t.tapHelp}
                        >
                          {t.tapMode}
                        </button>
                        {tapOn && (
                          <button key={tapPulse} className={`primary tap-pad ${tapPulse ? "tap-pulse" : ""}`} onClick={tap} title="T">
                            {t.tap} (T){tapped && tapped.n < 4 ? ` ${tapped.n}/4` : tapped ? ` ${Math.round(tapped.bpm * curRatio.current * 10) / 10}` : ""}
                          </button>
                        )}
                        {beforeTap?.pid === song.pid && !(tapped && tapped.n >= 4 && tapTimer.current) && (
                          <button className="ghost" disabled={fixing} onClick={undoTap} title={t.tapUndoHelp}>
                            ↺ {Math.round(beforeTap.bpm * curRatio.current * 10) / 10}
                          </button>
                        )}
                        {tapped && tapped.bpm > 0 && tapped.offset == null && (
                          <button className="primary" disabled={fixing} onClick={() => fixBpm(tapped.bpm, tapped.offset ?? undefined)} title={t.tapUseHelp}>
                            ✓ {Math.round(tapped.bpm * curRatio.current * 10) / 10} BPM
                          </button>
                        )}
                      </div>
                    )}
                  </>
                )}
                {!stage && (
                  <div className="keybox" title={t.keyShiftHelp}>
                    <span className="muted">{t.keyShift}</span>
                    <button className="icon" onClick={() => editSong(song.pid, (s) => ({ ...s, semitones: Math.max(-12, s.semitones - 1) }))} aria-label="−1">
                      −
                    </button>
                    <b className={song.semitones ? "changed" : ""}>{song.semitones > 0 ? `+${song.semitones}` : song.semitones}</b>
                    <button className="icon" onClick={() => editSong(song.pid, (s) => ({ ...s, semitones: Math.min(12, s.semitones + 1) }))} aria-label="+1">
                      +
                    </button>
                  </div>
                )}
              </div>

              {stage && (written.length > 0 || (adv && (song.arrangements?.length ?? 0) > 1)) && (
                <div className="written" aria-label={t.written}>
                  {adv && (song.arrangements?.length ?? 0) > 1 && arrPicker}
                  {written.map((w, i) => (
                    <button
                      key={w.first}
                      className={w.pass ? "now" : written.some((x, j) => j > i && x.pass) ? "past" : ""}
                      style={{ ["--loop" as string]: w.color }}
                      title={w.first < 9 ? String(w.first + 1) : undefined}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        seeked.current = true;
                        if (pl?.arrangement) pl.jumpToBlock(w.first);
                        else pl?.jumpToLoop(w.first);
                        setSelBlock(w.first);
                        setTick((x) => x + 1);
                      }}
                    >
                      <b>{w.name}</b>
                      {w.times !== 1 && <span> {howOften(w.times, t)}</span>}
                      {w.pass > 0 && w.times > 1 && <small>{t.passOf.replace("{a}", String(Math.min(w.pass, w.times))).replace("{b}", String(w.times))}</small>}
                    </button>
                  ))}
                </div>
              )}
              {stage && !!song.lyrics?.some((l) => l.text.trim()) && (
                <StageLyrics
                  key={`words${song.pid}`}
                  t={t}
                  lines={song.lyrics}
                  pos={pos}
                  blocks={pl?.arrangement ? arr.map((it) => song.sections?.find((x) => x.id === it.section)).map((sec) => ({ section: sec, name: sec ? secName(sec, song.sections!.indexOf(sec)) : "" })) : null}
                  block={blkIdx}
                />
              )}
              {chordsOn && !loading && heardAt && <ChordBar key={`chords${song.pid}`} {...heardAt} big={stage} onClose={() => setChordsOn(false)} />}

              {adv && !rack && !stage && (arr.length > 0 || (song.arrangements?.length ?? 0) > 1) && (
                <div className="arr-strip card">
                  {(song.arrangements?.length ?? 0) > 1 && arrPicker}
                  {arr.map((it, i) => {
                    const sec = song.sections?.find((x) => x.id === it.section);
                    return (
                      <button
                        key={it.id}
                        className={`arr-chip ${i === blkIdx ? "playing" : ""}`}
                        style={{ ["--loop" as string]: sec?.color ?? "#888" }}
                        title={i < 9 ? String(i + 1) : undefined}
                        onClick={() => ((seeked.current = true), pl?.jumpToBlock(i), setSelBlock(i), setTick((x) => x + 1))}
                      >
                        <span className="n">{i + 1}</span> {sec ? secName(sec, (song.sections ?? []).indexOf(sec)) : "?"}
                        {(it.repeats ?? 1) !== 1 && <b className="times">{it.repeats! <= 0 ? "∞" : `×${it.repeats}`}</b>}
                      </button>
                    );
                  })}
                </div>
              )}
              {adv && rack && !stage && (
                <ArrangementRack
                  t={t}
                  project={proj}
                  stems={stems}
                  peaks={peaks[song.pid]}
                  duration={duration}
                  sections={song.sections ?? []}
                  arrangement={arr}
                  selected={selBlock}
                  picker={arrPicker}
                  arrId={song.arrSel ?? "a1"}
                  arrName={arrName}
                  arrCount={song.arrangements?.length ?? 1}
                  onArrange={changeArrs}
                  headBlock={blkIdx}
                  playingBlock={playing ? blkIdx : -1}
                  playU={playU}
                  blockOnly={blockOnly}
                  beatsPerBar={song.beatsPerBar}
                  beats={(sec) => (grid ? Math.round(((sec.end - sec.start) * grid.bpm) / 60) : 0)}
                  onSelect={(i) => {
                    setSelBlock(i);
                    seeked.current = true;
                    pl?.jumpToBlock(i);
                    setTick((x) => x + 1);
                  }}
                  onArrangement={(a, live) => editSong(song.pid, (s) => withArr(s, a, t.arrFull), !live)}
                  onSections={(secs, live) => editSong(song.pid, (s) => ({ ...s, sections: secs }), !live)}
                  onBlockOnly={(on) => {
                    setBlockOnly(on);
                    if (pl) pl.blockOnly = on;
                    if (on && pl) pl.jumpToBlock(selBlock);
                    setTick((x) => x + 1);
                  }}
                  onAsk={(message, action, run) => setAsk({ message, action, undoable: true, run })}
                  onExport={loading || pendingKey ? null : () => setExporting(true)}
                  newItem={newItem}
                />
              )}
              <div className="card timeline-card" style={adv && rack && !stage ? { display: "none" } : undefined}>
                {(pl?.countNow() ?? 0) > 0 && <div className="countin-big">{pl!.countNow()}</div>}
                {!stage && (
                  <div className="row tl-tools">
                    <div className="seg" role="group" title={t.loopModeHelp}>
                      <button className={!song.loopsOn ? "on" : ""} onClick={() => editSong(song.pid, (s) => ({ ...s, loopsOn: false }))} title="L">
                        {t.loopModeOff}
                      </button>
                      <button className={song.loopsOn && !adv ? "on" : ""} onClick={() => editSong(song.pid, (s) => ({ ...s, loopsOn: true, loopMode: "normal" }))}>
                        ⟲ {t.loopModeNormal}
                      </button>
                      <button className={adv ? "on" : ""} onClick={() => editSong(song.pid, (s) => ({ ...s, loopsOn: true, loopMode: "advanced" }))}>
                        ▤ {t.loopModeAdvanced}
                      </button>
                    </div>
                    <button
                      title={adv ? t.addSectionHelp : t.addLoopHelp}
                      onClick={() => {
                        const beat = grid ? 60 / grid.bpm : 2;
                        const s0 = Math.max(0, snapTime(pos, grid, song.beatsPerBar, "bar"));
                        (adv ? addSection : addLoop)(s0, Math.min(duration, s0 + beat * song.beatsPerBar * (adv ? 4 : 1)));
                      }}
                    >
                      + {adv ? t.addSection : t.addLoop}
                    </button>
                    {grid && (
                      <>
                        <span className="muted">{t.snap}</span>
                        <select value={song.snap} onChange={(e) => editSong(song.pid, (s) => ({ ...s, snap: e.target.value as Snap }))}>
                          <option value="bar">{t.snapBar}</option>
                          <option value="beat">{t.snapBeat}</option>
                          <option value="1/2">{t.snapHalf}</option>
                          <option value="1/4">{t.snapQuarter}</option>
                          <option value="off">{t.snapOff}</option>
                        </select>
                        <span className="muted">{t.gridLines}</span>
                        <select
                          value={song.gridLines ?? 0}
                          title={t.gridLinesHelp}
                          onChange={(e) => editSong(song.pid, (s) => ({ ...s, gridLines: +e.target.value || undefined }))}
                        >
                          <option value={0}>{t.gridAuto}</option>
                          <option value={1}>{t.gridBeats}</option>
                          <option value={2}>{t.gridPerBar.replace("{n}", String(song.beatsPerBar * 2))}</option>
                          <option value={4}>{t.gridPerBar.replace("{n}", String(song.beatsPerBar * 4))}</option>
                        </select>
                        <span className="muted">{t.beatsPerBar}</span>
                        <select value={song.beatsPerBar} onChange={(e) => editSong(song.pid, (s) => ({ ...s, beatsPerBar: +e.target.value }))}>
                          {[2, 3, 4, 5, 6, 7].map((n) => (
                            <option key={n} value={n}>
                              {n}/4
                            </option>
                          ))}
                        </select>
                      </>
                    )}
                    <span className="sep" />
                    <button title={t.setStartHelp} onClick={() => editSong(song.pid, (s) => ({ ...s, start: Math.min(snapTime(pos, rawGrid ?? null, 1, song.snap === "off" ? "off" : "beat"), endT - 0.5) }))}>
                      ⇤ {t.setStart}
                    </button>
                    <button title={t.setEndHelp} onClick={() => editSong(song.pid, (s) => ({ ...s, end: Math.max(pos, startT + 0.5) }))}>
                      {t.setEnd} ⇥
                    </button>
                    {(song.start != null || song.end != null) && (
                      <button className="ghost" title={t.autoBoundsHelp} onClick={() => editSong(song.pid, (s) => ({ ...s, start: null, end: null }))}>
                        ↺ {t.autoBounds}
                      </button>
                    )}
                    <div className="spacer" />
                    <button className="icon" title={`${t.zoomOut} (−)`} aria-label={t.zoomOut} onClick={() => zoomBy(2)} disabled={view[1] - view[0] >= 0.999}>
                      −
                    </button>
                    <button className="icon" title={`${t.zoomIn} (+)`} aria-label={t.zoomIn} onClick={() => zoomBy(0.5)}>
                      +
                    </button>
                    <select
                      aria-label={t.zoom}
                      title={t.zoom}
                      value={zoomBars}
                      onChange={(e) => {
                        const bars = +e.target.value;
                        setZoomBars(bars);
                        if (!bars || !grid || !duration) return setView([0, 1]);
                        const w = Math.min(1, (bars * song.beatsPerBar * 60) / grid.bpm / duration);
                        const c = Math.max(startT, pos);
                        const a0 = Math.max(0, Math.min(1 - w, (c - (w * duration) / 8) / duration));
                        setView([a0, a0 + w]);
                      }}
                    >
                      {zoomBars === -1 && <option value={-1}>{t.zoom}…</option>}
                      <option value={0}>{t.zoomAll}</option>
                      {grid && [32, 16, 8, 4, 2].map((b) => (
                        <option key={b} value={b}>
                          {t.zoomBars.replace("{n}", String(b))}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <LoopTimeline
                  duration={duration}
                  peaks={mixPeaks}
                  position={pos}
                  grid={grid}
                  beatsPerBar={song.beatsPerBar}
                  snap={song.snap}
                  gridLines={song.gridLines}
                  startT={startT}
                  endT={endT}
                  autoStart={song.start == null}
                  autoEnd={song.end == null}
                  onBounds={(b, live) => editSong(song.pid, (s) => ({ ...s, ...b }), !live)}
                  loops={adv ? song.sections ?? [] : song.loops}
                  active={adv && blkItem ? (song.sections ?? []).findIndex((x) => x.id === blkItem.section) : pl?.loopsOn ? pl.active : -1}
                  view={view}
                  onView={setView}
                  onSeek={(s) => ((seeked.current = true), pl?.seek(s / curRatio.current), setTick((x) => x + 1))}
                  onLoops={(loops, live) => editSong(song.pid, (s) => (adv ? { ...s, sections: loops } : { ...s, loops }), !live)}
                  onCreate={adv ? addSection : addLoop}
                  showLoops={song.loopsOn}
                />
              </div>

              {!stage && adv && !rack && (
                <div className="card loop-list">
                  <h2>{t.sections}</h2>
                  {(song.sections ?? []).length === 0 && <div className="muted">{t.noSections}</div>}
                  {(song.sections ?? []).length > 0 && !arr.length && <div className="muted small">{t.sectionsLikeLoops}</div>}
                  {(song.sections ?? []).map((l, i) => {
                    const uses = arr.filter((x) => x.section === l.id).length;
                    const setSec = (patch: Partial<LoopDef>) => editSong(song.pid, (s) => ({ ...s, sections: (s.sections ?? []).map((x) => (x.id === l.id ? { ...x, ...patch } : x)) }));
                    const playingHere = blkItem ? blkItem.section === l.id : pl?.active === i && !arr.length;
                    return (
                      <div key={l.id} className={`loop-row ${playingHere ? "active" : ""}`} style={{ ["--loop" as string]: l.color }}>
                        <button
                          className="num"
                          title={`${i + 1}`}
                          onClick={() => {
                            seeked.current = true;
                            if (pl?.arrangement) {
                              const k = arr.findIndex((x) => x.section === l.id);
                              if (k >= 0) pl.jumpToBlock(k);
                            } else pl?.jumpToLoop(i);
                            setTick((x) => x + 1);
                          }}
                        >
                          {i + 1}
                        </button>
                        <input
                          className="loop-name"
                          ref={(el) => {
                            if (el && nameFocus === l.id) {
                              el.focus();
                              setNameFocus(null);
                            }
                          }}
                          placeholder={`${t.section} ${i + 1} — ${t.sectionNamePh}`}
                          aria-label={t.loopName}
                          maxLength={24}
                          value={l.name ?? ""}
                          onBlur={() => editSong(song.pid, (s) => s)}
                          onChange={(e) => editSong(song.pid, (s) => ({ ...s, sections: (s.sections ?? []).map((x) => (x.id === l.id ? { ...x, name: e.target.value } : x)) }), false)}
                          onKeyDown={(e) => (e.key === "Enter" || e.key === "Escape") && e.currentTarget.blur()}
                        />
                        <span className="range">
                          {barLabel(l.start, grid, song.beatsPerBar)} → {barLabel(l.end, grid, song.beatsPerBar)}
                        </span>
                        {!arr.length && (
                          <label className="row" title={t.vampHelp}>
                            <span className="muted">{t.repeats}</span>
                            {l.repeats > 0 ? (
                              <input type="number" min={1} max={99} value={l.repeats} onChange={(e) => setSec({ repeats: Math.max(1, Math.min(99, +e.target.value || 1)) })} style={{ width: 54 }} />
                            ) : null}
                            <button className={l.repeats <= 0 ? "on" : ""} onClick={() => setSec({ repeats: l.repeats > 0 ? 0 : 2 })}>
                              ∞ {t.vamp}
                            </button>
                          </label>
                        )}
                        <span className="muted">{t.usedTimes.replace("{n}", String(uses))}</span>
                        <div className="spacer" />
                        <button onClick={() => editSong(song.pid, (s) => withArr(s, [...arrOf(s), newItem(l.id)], t.arrFull))} title={t.addToArrangement}>
                          + {t.arrangement}
                        </button>
                        <button
                          className="icon"
                          title={t.deleteSection}
                          aria-label={t.deleteSection}
                          onClick={() =>
                            setAsk({
                              message: uses ? t.confirmDeleteSectionUsed.replace("{name}", secName(l, i)).replace("{n}", String(uses)) : `${t.deleteSection} “${secName(l, i)}”?`,
                              action: t.delete,
                              undoable: true,
                              run: () =>
                                editSong(song.pid, (s) =>
                                  mapArrs({ ...s, sections: (s.sections ?? []).filter((x) => x.id !== l.id) }, (items) => items.filter((x) => x.section !== l.id)),
                                ),
                            })
                          }
                        >
                          ✕
                        </button>
                      </div>
                    );
                  })}
                  <div className="row" style={{ marginTop: 8 }}>
                    <button className="primary" onClick={() => setRack(true)}>
                      ▦ {t.arrangementOpen}
                    </button>
                    <span className="muted small">{t.arrangementOpenHelp}</span>
                  </div>
                </div>
              )}
              {!stage && song.loopsOn && !adv && (
                <div className="card loop-list">
                  <h2>{t.loops}</h2>
                  {song.loops.length === 0 && <div className="muted">{t.noLoops}</div>}
                  {song.loops.map((l, i) => (
                    <div key={l.id} className={`loop-row ${pl?.active === i ? "active" : ""}`} style={{ ["--loop" as string]: l.color }}>
                      <button className="num" title={`${i + 1} — ${t.loopN.replace("{n}", String(i + 1))}`} onClick={() => ((seeked.current = true), pl?.jumpToLoop(i), setTick((x) => x + 1))}>
                        {i + 1}
                      </button>
                      <input
                        className="loop-name"
                        placeholder={t.loopNamePh}
                        aria-label={t.loopName}
                        maxLength={24}
                        value={l.name ?? ""}
                        onBlur={() => editSong(song.pid, (s) => s)} // one undo step for the whole name
                        onChange={(e) => editSong(song.pid, (s) => ({ ...s, loops: s.loops.map((x) => (x.id === l.id ? { ...x, name: e.target.value } : x)) }), false)}
                        onKeyDown={(e) => (e.key === "Enter" || e.key === "Escape") && e.currentTarget.blur()}
                      />
                      <span className="range">
                        {barLabel(l.start, grid, song.beatsPerBar)} → {barLabel(l.end, grid, song.beatsPerBar)}
                      </span>
                      <label className="row" title={t.vampHelp}>
                        <span className="muted">{t.repeats}</span>
                        {l.repeats > 0 && !l.fade ? (
                          <input type="number" min={1} max={99} value={l.repeats} onChange={(e) => setLoop(l.id, { repeats: Math.max(1, Math.min(99, +e.target.value || 1)) })} style={{ width: 54 }} />
                        ) : null}
                        <button className={l.repeats <= 0 && !l.fade ? "on" : ""} onClick={() => setLoop(l.id, { repeats: l.repeats > 0 ? 0 : 2, fade: 0 })}>
                          ∞ {t.vamp}
                        </button>
                      </label>
                      <label className="row" title={t.fadeHelp}>
                        <button className={l.fade > 0 ? "on" : ""} onClick={() => setLoop(l.id, { fade: l.fade > 0 ? 0 : 16 })}>
                          {t.fadeOut}
                        </button>
                        {l.fade > 0 && (
                          <>
                            <input type="number" min={2} max={120} value={l.fade} onChange={(e) => setLoop(l.id, { fade: Math.max(2, Math.min(120, +e.target.value || 2)) })} style={{ width: 54 }} />
                            <span className="muted">s</span>
                          </>
                        )}
                      </label>
                      <div className="spacer" />
                      <button className="icon" onClick={() => moveLoop(i, -1)} disabled={i === 0} title={t.moveUp} aria-label={t.moveUp}>
                        ↑
                      </button>
                      <button className="icon" onClick={() => moveLoop(i, 1)} disabled={i === song.loops.length - 1} title={t.moveDown} aria-label={t.moveDown}>
                        ↓
                      </button>
                      <button
                        className="icon"
                        title={t.deleteLoop}
                        aria-label={t.deleteLoop}
                        onClick={() =>
                          setAsk({
                            message: `${t.deleteLoop} ${i + 1}?`,
                            action: t.delete,
                            undoable: true,
                            run: () => editSong(song.pid, (s) => ({ ...s, loops: s.loops.filter((x) => x.id !== l.id) })),
                          })
                        }
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className={`card live-mix ${stage ? "compact" : ""}`} style={adv && rack && !stage ? { display: "none" } : undefined}>
                {stems.map((st) => {
                  const l: StemLevel = song.mix[st] ?? { volume: 1, mute: false, solo: false };
                  const on = pl?.audible(st) ?? true;
                  return (
                    <div key={st} className={`mix-strip ${on ? "" : "silent"}`} style={{ ["--stem-color" as string]: stemColor(proj, st) }}>
                      <div className="label">
                        <StemIcon project={proj} id={st} />
                        {stemLabel(proj, st, t)}
                      </div>
                      <div className="row" style={{ gap: 4 }}>
                        <button className={`icon ${l.mute ? "on" : ""}`} onClick={() => setMix(st, { mute: !l.mute })} title={t.mute} aria-pressed={l.mute}>
                          M
                        </button>
                        <button className={`icon ${l.solo ? "on" : ""}`} onClick={() => setMix(st, { solo: !l.solo })} title={t.solo} aria-pressed={l.solo}>
                          S
                        </button>
                        {pl && pl.out.setup.mode !== "same" && (
                          <button className={`icon ${l.ears ? "on" : ""}`} title={t.earsOnly} aria-label={`${t.earsOnly} (${stemLabel(proj, st, t)})`} aria-pressed={!!l.ears} onClick={() => setMix(st, { ears: !l.ears })}>
                            🎧
                          </button>
                        )}
                        {hasNotes(st, proj.stems.find((x) => x.id === st)?.label ?? "") && (
                          <button
                            className={`icon ${notesOpen === st ? "on" : ""}`}
                            title={t.hearNotes}
                            aria-label={`${t.hearNotes} (${stemLabel(proj, st, t)})`}
                            aria-pressed={notesOpen === st}
                            onClick={(e) => (e.currentTarget.blur(), setNotesOpen(notesOpen === st ? null : st))}
                          >
                            ♪
                          </button>
                        )}
                        {!stage && <DragOut project={proj} stems={[st]} bpm={song.bpm} semitones={song.semitones} />}
                      </div>
                      {!stage && (
                        <input
                          type="range"
                          min={0}
                          max={1.5}
                          step={0.01}
                          value={l.volume}
                          onChange={(e) => setMix(st, { volume: +e.target.value })}
                          onPointerUp={() => editSong(song.pid, (s) => s)}
                          onDoubleClick={() => setMix(st, { volume: 1 })}
                          aria-label={t.volume}
                        />
                      )}
                    </div>
                  );
                })}
                {!stage && !stems.some((s) => s.startsWith("instrumental-")) && health?.models.instruments && (
                  <button
                    className="split-inst"
                    disabled={instBusy}
                    title={t.splitInstrumentalHelp}
                    onClick={() => api.splitFurther(song.pid, "instruments").then(refreshJobs).catch((e) => setErr((e as Error).message))}
                  >
                    {instBusy ? `${t.splittingInstrumental} ${Math.round((instJob?.progress ?? 0) * 100)}%` : `⑂ ${t.splitInstrumental}`}
                  </button>
                )}
                {!stage && instBusy && instJob && (
                  <button
                    className="ghost"
                    title={t.cancelSplitHelp}
                    onClick={() => setAsk({ message: t.confirmCancelSplit, action: t.cancelSplit, undoable: false, run: () => api.cancelJob(instJob.id).then(refreshJobs) })}
                  >
                    ✕ {t.cancelSplit}
                  </button>
                )}
              </div>

              {notesOpen && stems.includes(notesOpen) && !loading && heardAt && !(adv && rack && !stage) && (
                <div className="card notes-card">
                  <b className="with-icon" style={{ ["--stem-color" as string]: stemColor(proj, notesOpen) }}>
                    <StemIcon project={proj} id={notesOpen} /> {stemLabel(proj, notesOpen, t)}
                  </b>
                  <NotesPanel key={song.pid + notesOpen} {...heardAt} stem={notesOpen} color={stemColor(proj, notesOpen)} grid={rawGrid ?? null} onClose={() => setNotesOpen(null)} />
                </div>
              )}

              {(!stage || song.notes) && !(adv && rack && !stage) && (
                <textarea
                  className="notes card"
                  placeholder={t.notesPh}
                  value={song.notes}
                  readOnly={stage}
                  onChange={(e) => editSong(song.pid, (s) => ({ ...s, notes: e.target.value }), false)}
                  onBlur={() => editSong(song.pid, (s) => s)}
                  aria-label={t.notes}
                />
              )}
              {!stage && (
                <LyricsEditor
                  key={`lyrics${song.pid}`}
                  t={t}
                  lines={song.lyrics ?? []}
                  pos={pos}
                  playing={playing}
                  active={active && !busyWithDialog}
                  jumps={song.loopsOn && (adv ? arr.length > 0 || (song.sections ?? []).length > 0 : song.loops.length > 0)}
                  getPos={() => (pl?.position() ?? 0) * curRatio.current}
                  onSeek={(s) => ((seeked.current = true), pl?.seek(s / curRatio.current), setTick((x) => x + 1))}
                  onPlay={toggle}
                  onChange={(lyrics, undoStep) => editSong(song.pid, (s) => ({ ...s, lyrics }), undoStep)}
                  onAsk={(message, action, run) => setAsk({ message, action, undoable: true, run })}
                />
              )}
              {!stage && <div className="muted shortcuts">{solo ? t.shortcutsSolo : t.shortcuts}</div>}
            </>
          )}
        </div>

        {!solo && <aside className="setlist card">
          <div className="row">
            <h2 style={{ margin: 0 }}>{t.setList}</h2>
            <span className="muted">{doc.songs.length}/50</span>
            <div className="spacer" />
            {!stage && (
              <button onClick={() => setAdding(true)} disabled={doc.songs.length >= 50}>
                + {t.addSongs}
              </button>
            )}
          </div>
          <input
            ref={findBox}
            type="search"
            className="find"
            placeholder={t.findSong}
            value={find}
            onChange={(e) => setFind(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setFind("");
                e.currentTarget.blur();
              }
              if (e.key === "Enter") {
                const hit = doc.songs.find((s) => matches(s));
                if (hit) pickSong(hit.pid);
                setFind("");
                e.currentTarget.blur();
              }
            }}
            aria-label={t.findSong}
          />
          <ol ref={songList}>
            {doc.songs.map((s, i) => {
              const p = projects[s.pid];
              if (!matches(s)) return null;
              return (
                <li
                  key={s.pid}
                  className={[s.pid === doc.current ? "current" : s.pid === queued ? "queued" : "", s.pid === moving ? "moving" : "", stage || find ? "" : "movable", gapClass(songGap, i, doc.songs.length)].join(" ")}
                  title={stage ? undefined : t.moveSongHelp}
                  onDoubleClick={() => !stage && !find && setMoving(moving === s.pid ? null : s.pid)}
                  onPointerDown={(e) =>
                    !stage &&
                    !find &&
                    startDrag(e, {
                      list: () => songList.current,
                      items: "li",
                      over: setSongGap,
                      drop: (to) => to !== i && to !== i + 1 && edit((d) => ({ ...d, songs: moved(d.songs, d.songs.findIndex((x) => x.pid === s.pid), to) })),
                    })
                  }
                  onClick={() => {
                    pickSong(s.pid);
                    setFind("");
                  }}
                >
                  {!stage && !find && <span className="grip">⋮⋮</span>}
                  <span className="n">{i + 1}</span>
                  <span className="nm">
                    {p?.name ?? "…"}
                    <small className="muted">
                      {[s.bpm ? `${s.bpm} BPM` : p?.bpm ? `${p.bpm} BPM` : "", transposeKey(p?.key ?? null, s.semitones) ?? "", s.loops.length ? `⟲${s.loops.length}` : ""]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                  </span>
                  {s.pid === moving && (
                    <span className="mover" onClick={(e) => e.stopPropagation()}>
                      <button className="icon" title={`${t.moveUp} (↑)`} aria-label={t.moveUp} disabled={i === 0} onClick={() => moveSong(s.pid, -1)}>
                        ▲
                      </button>
                      <button className="icon" title={`${t.moveDown} (↓)`} aria-label={t.moveDown} disabled={i === doc.songs.length - 1} onClick={() => moveSong(s.pid, 1)}>
                        ▼
                      </button>
                      <button className="primary done" title="Enter" onClick={() => setMoving(null)}>
                        ✓
                      </button>
                    </span>
                  )}
                  {s.pid === queued && s.pid !== moving && (
                    <button
                      className="primary switch"
                      title="Shift+Enter"
                      onClick={(e) => {
                        e.stopPropagation();
                        switchNow();
                      }}
                    >
                      {t.switchNow}
                    </button>
                  )}
                  {!stage && (
                    <button
                      className="icon ghost rm"
                      title={t.removeFromProject}
                      aria-label={t.removeFromProject}
                      onClick={(e) => {
                        e.stopPropagation();
                        setAsk({
                          message: t.confirmRemoveSong.replace("{name}", p?.name ?? ""),
                          action: t.remove,
                          run: () =>
                            (queued === s.pid && setQueued(null),
                            edit((d) => {
                              const songs = d.songs.filter((x) => x.pid !== s.pid);
                              return { ...d, songs, current: d.current === s.pid ? (songs[Math.min(i, songs.length - 1)]?.pid ?? null) : d.current };
                            })),
                        });
                      }}
                    >
                      ✕
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
        </aside>}
      </div>

      {adding && (
        <AddSongs
          t={t}
          inSet={new Set(doc.songs.map((s) => s.pid))}
          room={50 - doc.songs.length}
          onClose={() => setAdding(false)}
          onAdd={async (pids, ps) => {
            setAdding(false);
            // a song arranged on its own page brings a copy of that along
            const own = await Promise.all(pids.map((p) => api.arrange(p).then((a) => a.song, () => null)));
            setProjects((x) => ({ ...x, ...Object.fromEntries(ps.map((p) => [p.id, p])) }));
            edit((d) => ({ ...d, songs: [...d.songs, ...pids.map((p, i) => ({ ...newSong(p), ...own[i] }))], current: d.current ?? pids[0] ?? null }));
          }}
        />
      )}
      {outputs && pl && <OutputsDialog player={pl} onClose={() => setOutputs(false)} />}
      {sharing && <ShareDialog desk={desk} player={player.current} setDesk={setDesk} onClose={() => setSharing(false)} />}
      {pedals && <ControlsDialog onClose={() => setPedals(false)} />}
      {exporting && pl && song && proj && <ArrangementExport player={pl} song={song} project={proj} name={arrName} onClose={() => setExporting(false)} />}
      {ask && (
        <Confirm message={ask.message} action={ask.action} undoable={ask.undoable} onNo={() => setAsk(null)} onYes={() => (setAsk(null), ask.run())} />
      )}
    </div>
  );
}

function TempoSongBox({ song, grid, busy, onCommit, t }: { song: LiveSong; grid: Grid; busy: boolean; onCommit: (v: number) => void; t: Strings }) {
  const [v, setV] = useState(song.bpm ?? grid.bpm);
  useEffect(() => setV(song.bpm ?? grid.bpm), [song.pid, song.bpm, grid.bpm]);
  return <TempoBox value={v} original={grid.bpm} busy={busy} onChange={setV} onCommit={onCommit} t={t} />;
}

function AddSongs({ t, inSet, room, onClose, onAdd }: { t: Strings; inSet: Set<string>; room: number; onClose: () => void; onAdd: (pids: string[], ps: Project[]) => void }) {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<Project[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  useEffect(() => {
    const id = setTimeout(() => api.projects(q).then(setItems), 120);
    return () => clearTimeout(id);
  }, [q]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  const all = useMemo(() => items, [items]);
  return (
    <div className="backdrop" onClick={onClose}>
      <div className="dialog wide" onClick={(e) => e.stopPropagation()}>
        <h2>{t.addSongs}</h2>
        <input type="search" autoFocus placeholder={t.search} value={q} onChange={(e) => setQ(e.target.value)} style={{ width: "100%" }} />
        <div className="pick-list">
          {all.map((p) => {
            const already = inSet.has(p.id);
            const ok = p.status === "done" && !already;
            const on = picked.includes(p.id);
            return (
              <label key={p.id} className={`pick ${ok ? "" : "off"}`}>
                <input
                  type="checkbox"
                  disabled={!ok || (!on && picked.length >= room)}
                  checked={on || already}
                  onChange={() => setPicked((x) => (on ? x.filter((y) => y !== p.id) : [...x, p.id]))}
                />
                <span className="nm">{p.name}</span>
                <span className="muted">{[p.bpm ? `${p.bpm} BPM` : "", p.key ?? "", formatTime(p.info.duration)].filter(Boolean).join(" · ")}</span>
                {already && <span className="muted">· {t.alreadyIn}</span>}
                {p.status !== "done" && <span className="muted">· {t.notSplit}</span>}
              </label>
            );
          })}
        </div>
        {room <= picked.length && <div className="muted">{t.maxSongs}</div>}
        <div className="row" style={{ justifyContent: "flex-end", marginTop: 12, gap: 8 }}>
          <button onClick={onClose}>{t.cancel}</button>
          <button className="primary" disabled={!picked.length} onClick={() => onAdd(picked, items.filter((p) => picked.includes(p.id)))}>
            {t.addSelected.replace("{n}", String(picked.length))}
          </button>
        </div>
      </div>
    </div>
  );
}
