import { useEffect, useRef, useState } from "react";
import StemIcon from "../components/StemIcon";
import { useApp } from "../App";
import { api, audioUrl, FURTHER, canDragOut, liveUrl, playStems, stemColor, stemLabel, type LiveSong, type Project } from "../api";

const STEMS = ["vocals", "drums", "bass", "instrumental"];
import { Mixer, type StemState } from "../audio/Mixer";
import Waveform from "../components/Waveform";
import { DownloadAllDialog, DownloadDialog } from "../components/ExportDialogs";
import { formatEta, formatTime } from "../i18n";
import { typingIn } from "../keys";
import TempoBox from "../components/TempoBox";
import ShiftPanel from "../components/ShiftPanel";
import Confirm from "../components/Confirm";
import CleanSplit, { songChanged } from "../components/CleanSplit";
import FurtherButton from "../components/FurtherButton";
import DragOut from "../components/DragOut";
import { PLAY_STARTED, SetView, transposeKey, type SoloControls } from "./Live";
import { ChordBar, hasNotes, NotesPanel } from "../components/Hear";

const METRO_KEY = "littlesound.metronome";
const CHORDS_KEY = "littlesound.chords";

export default function ProjectView({ id, active = true }: { id: string; active?: boolean }) {
  const { t, lang, back, jobs, setNowPlaying, player, health, refreshJobs } = useApp();
  const [project, setProject] = useState<Project | null>(null);
  const [peaks, setPeaks] = useState<Record<string, number[]>>({});
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [notesOpen, setNotesOpen] = useState<string | null>(null); // stem whose notes are shown
  const [chordsOn, setChordsOn] = useState(() => localStorage.getItem(CHORDS_KEY) === "1");
  const [cancelAsk, setCancelAsk] = useState<string | null>(null); // job id of a split to stop
  const [states, setStates] = useState<Record<string, StemState>>({});
  const [pos, setPos] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [zoom, setZoom] = useState<Record<string, number>>({});
  const [download, setDownload] = useState<string | null>(null);
  const [downloadAll, setDownloadAll] = useState(false);
  const [shiftOpen, setShiftOpen] = useState<string | null>(null); // your own stems: move one in time
  const mixer = useRef<Mixer | null>(null);
  // tempo: the detected grid, the tempo shown in the box, and the tempo the audio is at now
  const [grid, setGrid] = useState<{ bpm: number; offset: number } | null>(null);
  const [tempo, setTempo] = useState(0);
  const [applied, setApplied] = useState(0);
  const [stretching, setStretching] = useState(false);
  const [metroOn, setMetroOn] = useState(() => localStorage.getItem(METRO_KEY) === "1");
  const tempoSeq = useRef(0);
  // listen while it splits
  const [version, setVersion] = useState(0); // bumps to reload once the split finishes
  const [waiting, setWaiting] = useState(false);
  const [ready, setReady] = useState(0);
  const blocksLoaded = useRef(0);
  // what to keep when switching from the live split to the finished one
  const carry = useRef<{ pos: number; playing: boolean; states: Record<string, StemState> } | null>(null);
  // two views of the song: the mix, and its sections and arrangement (Project mode's editor).
  // Only the open one keeps its audio in memory.
  const [tab, setTab] = useState<"mix" | "arrange">("mix");
  const mixing = tab === "mix";
  const solo = useRef<SoloControls | null>(null);
  const soloFirst = useRef<Partial<LiveSong>>({});
  const [soloPlaying, setSoloPlaying] = useState(false);
  // the key the stems are moved to, and the one the audio is in now
  const [semis, setSemis] = useState(0);
  const [appliedKey, setAppliedKey] = useState(0);
  // the tempo and key to go back to once the stems are loaded again (bpm null: the song's own)
  const want = useRef<{ bpm: number | null; st: number } | null>(null);
  const [gridRead, setGridRead] = useState(0);
  const live = project?.status === "processing";
  const [join, setJoin] = useState<string | null>(null); // the stem to put back together
  /** the stem this one is the first part of */
  const parentOf = (stem: string) => {
    const parent = project?.stems.find((s) => s.id === stem)?.parent;
    return parent && project?.stems.find((s) => s.parent === parent)?.id === stem ? parent : null;
  };
  const job = jobs.find((j) => j.project_id === id && j.state !== "cancelled" && j.kind === "split");
  const cleanJob = jobs.filter((j) => j.project_id === id && j.kind === "clean" && j.state !== "cancelled").pop(); // the latest one
  // the instrumental, the drums or the vocals being split further: the latest job of each
  const furtherJob = (stem: string) => jobs.filter((j) => j.project_id === id && j.kind === FURTHER[stem] && j.state !== "cancelled").pop();
  /** Remember where the song is, its levels, tempo and key: its stems are about to be loaded again. */
  const keep = (m: Mixer, playing = m.playing) => {
    const own = !grid || Math.abs(applied - grid.bpm) < 1e-6;
    carry.current = { pos: own ? m.position() : (m.position() * applied) / grid.bpm, playing, states: Object.fromEntries(m.ids.map((s) => [s, m.state(s)])) };
    want.current = own && !appliedKey ? null : { bpm: own ? null : applied, st: appliedKey };
  };
  // a stem was split further: reload with its parts, keeping position and levels
  const furtherDone = Object.keys(FURTHER).filter((s) => furtherJob(s)?.state === "done").map((s) => furtherJob(s)!.id).join();
  const furtherSeen = useRef(furtherDone);
  useEffect(() => {
    if (furtherSeen.current === furtherDone) return;
    furtherSeen.current = furtherDone;
    if (!furtherDone || !project) return;
    const m = mixer.current;
    if (m) keep(m);
    setVersion((v) => v + 1);
  }, [furtherDone]); // eslint-disable-line react-hooks/exhaustive-deps
  const jobDone = job?.state === "done";
  // the other split was chosen: reload the stems, keeping position and levels
  useEffect(() => {
    const on = (e: Event) => {
      const np = (e as CustomEvent<Project>).detail;
      if (np.id !== id) return;
      const m = mixer.current;
      if (m && np.rev !== project?.rev) {
        if (m.ids.length) keep(m);
        setNotesOpen(null);
        setVersion((v) => v + 1);
      }
      setProject(np);
    };
    window.addEventListener("song-changed", on);
    return () => window.removeEventListener("song-changed", on);
  });

  const openTab = (to: "mix" | "arrange") => {
    const m = mixer.current;
    if (to === tab) return;
    if (to === "arrange" && m) {
      keep(m, false);
      soloFirst.current = {
        bpm: want.current?.bpm ?? null,
        semitones: appliedKey,
        mix: Object.fromEntries(m.ids.map((s) => [s, m.state(s)]).map(([s, st]) => [s, { volume: (st as StemState).volume, mute: (st as StemState).mute, solo: (st as StemState).solo }])),
      };
    }
    setNotesOpen(null);
    setSoloPlaying(false);
    setTab(to);
  };

  useEffect(() => {
    if (!mixing) {
      mixer.current = null;
      setLoaded(false);
      setPlaying(false);
      api.project(id).then(setProject, (e) => setErr((e as Error).message));
      return;
    }
    const m = new Mixer();
    mixer.current = m;
    blocksLoaded.current = 0;
    setLoaded(false);
    setPlaying(false);
    setWaiting(false);
    setSemis(0);
    setAppliedKey(0);
    m.onEnded = () => {
      setPlaying(false);
      // during a live split, the end of what's ready is not the end of the song
      if (mixer.current === m && m.duration < (project?.info.duration ?? 0) - 0.5) setWaiting(true);
    };
    (async () => {
      try {
        const p = await api.project(id);
        setProject(p);
        if (p.status !== "done") return;
        setPeaks(await api.peaks(id));
        await Promise.all(playStems(p).map((s) => m.load(s, audioUrl(id, s, undefined, 0, p.rev), p.stem_gain?.[s] ?? 1)));
        const c = carry.current;
        carry.current = null;
        if (c) {
          for (const [sid, st] of Object.entries(c.states)) if (m.ids.includes(sid)) m.set(sid, st);
          if (c.playing) {
            await m.play(c.pos);
            setPlaying(true);
          } else m.seek(Math.min(c.pos, m.duration));
        }
        setStates(Object.fromEntries(m.ids.map((s) => [s, m.state(s)])));
        setLoaded(true);
      } catch (e) {
        setErr((e as Error).message);
      }
    })();
    return () => m.dispose();
  }, [id, version, mixing]); // eslint-disable-line react-hooks/exhaustive-deps

  // load each new block of a split that is still running
  useEffect(() => {
    const m = mixer.current;
    if (!m || !live || !job || !job.block_seconds) return;
    const target = job.blocks_ready;
    (async () => {
      while (blocksLoaded.current < target && mixer.current === m) {
        const idx = blocksLoaded.current;
        blocksLoaded.current = idx + 1;
        const start = idx * job.block_seconds!;
        try {
          await Promise.all(STEMS.map((s) => m.addSegment(s, liveUrl(id, s, idx), start)));
        } catch {
          blocksLoaded.current = idx; // the split may have just finished; try again next poll
          return;
        }
        if (idx === 0) {
          setStates(Object.fromEntries(m.ids.map((s) => [s, m.state(s)])));
          setLoaded(true);
        }
        setReady(m.readyUntil());
      }
      if (waiting && m.readyUntil() > m.position() + 0.5) {
        setWaiting(false);
        await m.play();
        setPlaying(true);
      }
    })();
  }, [live, job?.blocks_ready, waiting]); // eslint-disable-line react-hooks/exhaustive-deps

  // beat grid for the metronome and the tempo box (finished songs only)
  useEffect(() => {
    if (!loaded || live) return;
    let gone = false;
    api
      .grid(id)
      .then((g) => {
        if (gone || !g.bpm) return;
        setGrid({ bpm: g.bpm, offset: g.offset });
        setTempo(g.bpm);
        setApplied(g.bpm);
        setProject((p) => (p ? { ...p, bpm: g.bpm } : p)); // older songs get their tempo measured again
      })
      .catch(() => {})
      .finally(() => !gone && setGridRead((n) => n + 1));
    return () => {
      gone = true;
    };
  }, [id, loaded, live]);

  useEffect(() => {
    const m = mixer.current;
    if (!m) return;
    if (!grid || !applied) return m.setMetronome(false, 120, 0);
    // after a tempo change the audio is stretched, so the grid is too
    m.setMetronome(metroOn, applied, (grid.offset * grid.bpm) / applied);
  }, [metroOn, grid, applied, loaded]);

  // the audio was loaded again (arranging, another split, new parts): back to the tempo and key it had
  useEffect(() => {
    const w = want.current;
    if (!gridRead || !w || !loaded) return;
    want.current = null;
    const bpm = w.bpm && grid ? w.bpm : applied;
    setTempo(bpm);
    setSemis(w.st);
    change(bpm, w.st);
  }, [gridRead]); // eslint-disable-line react-hooks/exhaustive-deps

  /** The stems at another tempo and key (0 BPM: a song without a known tempo). */
  const change = async (bpm: number, st: number) => {
    const m = mixer.current;
    if (!m || !project || (Math.abs(bpm - applied) < 1e-6 && st === appliedKey)) return;
    const seq = ++tempoSeq.current;
    setStretching(true);
    try {
      const own = !grid || Math.abs(bpm - grid.bpm) < 1e-6; // the song's own tempo
      if (!own || st) await api.setTempo(id, own ? null : bpm, st);
      if (seq !== tempoSeq.current) return; // a newer change is on its way
      const urls = Object.fromEntries(playStems(project).map((s) => [s, audioUrl(id, s, own ? undefined : bpm, st, project.rev)]));
      await m.swap(urls, bpm && applied ? (m.position() * applied) / bpm : m.position());
      setApplied(bpm);
      setAppliedKey(st);
      setPos(m.position());
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      if (seq === tempoSeq.current) setStretching(false);
    }
  };
  // pressing + three times makes one change, not three
  const keyTimer = useRef<number | null>(null);
  const shiftKey = (st: number) => {
    const v = Math.max(-12, Math.min(12, st));
    setSemis(v);
    if (keyTimer.current) window.clearTimeout(keyTimer.current);
    keyTimer.current = window.setTimeout(() => {
      keyTimer.current = null;
      changeRef.current(tempo, v);
    }, 450);
  };
  const changeRef = useRef(change);
  changeRef.current = change;

  // playhead
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      if (mixer.current) {
        mixer.current.tick();
        setPos(mixer.current.position());
      }
      raf = requestAnimationFrame(tick);
    };
    if (playing) raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  // space bar plays and pauses
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (active && mixing && e.code === "Space" && !typingIn(e.target) && !download && !downloadAll) {
        e.preventDefault();
        toggle();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const toggle = async () => {
    const m = mixer.current;
    if (!m || !loaded) return;
    if (m.playing) {
      m.pause();
      setPlaying(false);
    } else {
      setWaiting(false);
      window.dispatchEvent(new CustomEvent(PLAY_STARTED, { detail: m })); // one thing plays at a time
      await m.play();
      setPlaying(true);
    }
  };
  useEffect(() => {
    const on = (e: Event) => {
      const m = mixer.current;
      if (m?.playing && (e as CustomEvent).detail !== m) m.pause(), setPlaying(false);
    };
    window.addEventListener(PLAY_STARTED, on);
    return () => window.removeEventListener(PLAY_STARTED, on);
  }, []);

  const set = (stem: string, patch: Partial<StemState>) => {
    const m = mixer.current!;
    m.set(stem, patch);
    setStates(Object.fromEntries(m.ids.map((s) => [s, m.state(s)])));
  };

  const seek = (f: number) => {
    const m = mixer.current!;
    m.seek(Math.min(f * (live ? project!.info.duration : m.duration), m.readyUntil() - 0.05));
    setPos(m.position());
  };

  // let the mini player show and control this song while you are on other screens
  player.current = mixing
    ? {
        toggle,
        position: () => mixer.current?.position() ?? 0,
        duration: () => (project ? (live ? project.info.duration : mixer.current?.duration || project.info.duration) : 0),
      }
    : { toggle: () => solo.current?.toggle(), position: () => solo.current?.position() ?? 0, duration: () => solo.current?.duration() ?? 0 };
  useEffect(() => {
    if (project && (loaded || !mixing)) setNowPlaying({ id, name: project.name, playing: mixing ? playing : soloPlaying });
  }, [id, project?.name, loaded, playing, mixing, soloPlaying]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(
    () => () => {
      setNowPlaying((n) => (n?.id === id ? null : n));
    },
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );

  if (err) return <div className="page error-text">{err}</div>;
  if (!project) return <div className="page muted">…</div>;
  const tempoChanged = !!grid && Math.abs(applied - grid.bpm) > 1e-6;
  const duration = live ? project.info.duration : mixer.current?.duration || project.info.duration;
  // notes and chords are kept in the song's own time and key
  const ratio = grid && applied ? applied / grid.bpm : 1;
  const heardAt = {
    pid: id,
    rev: `${project.rev ?? 0}|${grid?.bpm ?? ""}|${grid?.offset ?? ""}`,
    pos: pos * ratio,
    songKey: project.key,
    semitones: appliedKey,
    bpm: tempoChanged ? applied : null,
    onSeek: (s: number) => seek(s / ratio / duration),
  };

  return (
    <div className="page">
      {cancelAsk && (
        <Confirm
          message={t.confirmCancelSplit}
          action={t.cancelSplit}
          onNo={() => setCancelAsk(null)}
          onYes={() => {
            const j = cancelAsk;
            setCancelAsk(null);
            api.cancelJob(j).then(refreshJobs);
          }}
        />
      )}
      <div className="row">
        <button className="ghost" onClick={back}>
          ← {t.back}
        </button>
        <div className="spacer" />
        {project.status === "done" && (
          <div className="seg song-tabs" role="group" aria-label={t.songViews}>
            <button className={mixing ? "on" : ""} aria-pressed={mixing} onClick={() => openTab("mix")}>
              {t.tabMix}
            </button>
            <button className={mixing ? "" : "on"} aria-pressed={!mixing} disabled={mixing && !loaded} title={t.arrangeHelp} onClick={() => openTab("arrange")}>
              ▤ {t.tabArrange}
            </button>
          </div>
        )}
      </div>
      <h1>{project.name}</h1>
      <div className="facts muted">
        <span>
          {t.length} <b>{formatTime(project.info.duration)}</b>
        </span>
        <span>
          {t.bpm} <b>{project.bpm ?? "–"}</b>
        </span>
        <span>
          {t.key} <b className={appliedKey ? "changed" : ""}>{transposeKey(project.key, appliedKey) ?? "–"}</b>
        </span>
        <span>
          {project.source_file}
        </span>
      </div>

      {live && (
        <div className="card row" style={{ padding: "12px 16px", marginTop: 16 }}>
          {jobDone ? (
            <>
              <span>✓ {t.done}</span>
              <div className="spacer" />
              <button
                className="primary"
                onClick={() => {
                  const m = mixer.current;
                  if (m) carry.current = { pos: m.position(), playing, states: Object.fromEntries(m.ids.map((s) => [s, m.state(s)])) };
                  setVersion((v) => v + 1);
                }}
              >
                {t.openFinished}
              </button>
            </>
          ) : (
            <>
              <span className="muted">
                {job?.split === "clean" ? t.cleanWorking : t.listenWhile} · {job ? Math.round(job.progress * 100) : 0}%
                {job?.split === "clean" && job.eta != null && ` · ${formatEta(job.eta, t, lang)}`}
                {waiting && ` · ${t.waitingMore}`}
                {job?.state === "paused" && ` · ${t.paused}`}
              </span>
              <div className="spacer" />
              {job?.state === "paused" && (
                <button className="primary" onClick={() => api.resumeJob(job.id).then(refreshJobs, (e: Error) => setErr(e.message))}>
                  ▶ {t.continueSplit}
                </button>
              )}
            </>
          )}
        </div>
      )}
      {!mixing && project.status === "done" ? (
        <>
          {project.kind !== "own" && <CleanSplit project={project} job={cleanJob} onStop={setCancelAsk} />}
          <SetView
            id={id}
            active={active && !cancelAsk}
            onClose={() => openTab("mix")}
            onGone={() => openTab("mix")}
            solo={{ first: soloFirst.current, controls: solo, onPlaying: setSoloPlaying }}
          />
        </>
      ) : project.status === "error" || (live && !loaded) ? (
        <div className="card" style={{ padding: 18, marginTop: 16 }}>
          {project.status === "error" ? <ErrorBox project={project} onRetried={() => (refreshJobs(), setVersion((v) => v + 1))} /> : <span className="muted">{t.separating}…</span>}
        </div>
      ) : (
        <>
          <div className="transport card">
            <button className="icon primary" onClick={toggle} disabled={!loaded} title={playing ? t.pause : t.play} aria-label={playing ? t.pause : t.play}>
              {playing ? (
                <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor"><rect x="2" y="1" width="3.6" height="12" rx="1" /><rect x="8.4" y="1" width="3.6" height="12" rx="1" /></svg>
              ) : (
                <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor"><path d="M3 1.5v11a1 1 0 0 0 1.5.86l9-5.5a1 1 0 0 0 0-1.72l-9-5.5A1 1 0 0 0 3 1.5z" /></svg>
              )}
            </button>
            <button className="icon" onClick={() => seek(0)} disabled={!loaded} title={t.stop} aria-label={t.stop}>
              ⏮
            </button>
            <span className="time">
              {formatTime(pos)} / {formatTime(duration)}
            </span>
            {!loaded && <span className="muted">{t.reading}</span>}
            <div className="spacer" />
            {grid && (
              <>
                <button
                  className={`icon ${metroOn ? "on" : ""}`}
                  aria-pressed={metroOn}
                  title={t.metronome}
                  aria-label={t.metronome}
                  onClick={() => {
                    localStorage.setItem(METRO_KEY, metroOn ? "0" : "1");
                    setMetroOn(!metroOn);
                  }}
                >
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round">
                    <path d="M5.6 1.8h4.8l2.6 12.4H3z" />
                    <path d="M3.9 10.6h8.2" />
                    <path d="M8 10.4 11.8 3.6" strokeLinecap="round" />
                    <circle cx="10.6" cy="5.8" r="1" fill="currentColor" stroke="none" />
                  </svg>
                </button>
                <TempoBox value={tempo} original={grid.bpm} busy={stretching} disabled={live} onChange={setTempo} onCommit={(v) => change(v, semis)} t={t} />
              </>
            )}
            {!live && loaded && (
              <div className="keybox" title={t.keyShiftHelp}>
                <span className="muted">{t.keyShift}</span>
                <button className="icon" onClick={() => shiftKey(semis - 1)} disabled={semis <= -12} aria-label="−1">
                  −
                </button>
                <b className={semis ? "changed" : ""}>{stretching && semis !== appliedKey ? "…" : semis > 0 ? `+${semis}` : semis}</b>
                <button className="icon" onClick={() => shiftKey(semis + 1)} disabled={semis >= 12} aria-label="+1">
                  +
                </button>
              </div>
            )}
            <button
              className={chordsOn ? "on" : ""}
              aria-pressed={chordsOn}
              disabled={live}
              title={t.hearChordsHelp}
              onClick={() => {
                localStorage.setItem(CHORDS_KEY, chordsOn ? "0" : "1");
                setChordsOn(!chordsOn);
              }}
            >
              {t.hearChords}
            </button>
            {!live && <DragOut project={project} stems={playStems(project)} bpm={tempoChanged ? applied : null} semitones={appliedKey} label={t.dragAll} />}
            <button className="primary" disabled={live} onClick={() => setDownloadAll(true)}>
              ⬇ {t.downloadAll}
            </button>
          </div>

          {!live && project.kind !== "own" && <CleanSplit project={project} job={cleanJob} onStop={setCancelAsk} />}
          {chordsOn && !live && loaded && <ChordBar {...heardAt} onClose={() => setChordsOn(false)} />}
          <div className="stems">
            {(live ? STEMS : playStems(project)).map((stem) => {
              const st = states[stem] ?? { volume: 1, pan: 0, solo: false, mute: false };
              const audible = loaded ? mixer.current!.audible(stem) : true;
              const z = zoom[stem] ?? 1;
              const center = duration ? pos / duration : 0;
              const half = 0.5 / z;
              const a = Math.max(0, Math.min(1 - 2 * half, center - half));
              const view: [number, number] = z === 1 ? [0, 1] : [a, a + 2 * half];
              return (
                <div key={stem} className={`stem card ${audible ? "" : "silent"}`} style={{ ["--stem-color" as string]: stemColor(project, stem) }}>
                  <div className="controls">
                    <div className="label">
                      <StemIcon project={project} id={stem} />
                      {stemLabel(project, stem, t)}
                    </div>
                    <div className="row" style={{ gap: 6 }}>
                      <button className={`icon ${st.solo ? "on" : ""}`} onClick={() => set(stem, { solo: !st.solo })} title={t.solo} aria-pressed={st.solo}>
                        S
                      </button>
                      <button className={`icon ${st.mute ? "on" : ""}`} onClick={() => set(stem, { mute: !st.mute })} title={t.mute} aria-pressed={st.mute}>
                        M
                      </button>
                      {!live && project.kind !== "own" && FURTHER[stem] && health?.models[FURTHER[stem]] && (
                        <FurtherButton stem={stem} job={furtherJob(stem)} onStart={() => api.splitFurther(id, FURTHER[stem]).then(refreshJobs).catch((e) => setErr((e as Error).message))} onStop={setCancelAsk} />
                      )}
                      {!live && parentOf(stem) && project.kind !== "own" && !(project.split === "clean" && parentOf(stem) === "instrumental") && (
                        <button className="icon" title={t.joinParts.replace("{name}", stemLabel(project, parentOf(stem)!, t))} aria-label={t.joinParts.replace("{name}", stemLabel(project, parentOf(stem)!, t))} onClick={() => setJoin(parentOf(stem)!)}>
                          ⤺
                        </button>
                      )}
                      {!live && hasNotes(stem, project.stems.find((s) => s.id === stem)?.label ?? "") && (
                        <button
                          className={`icon ${notesOpen === stem ? "on" : ""}`}
                          title={t.hearNotes}
                          aria-label={`${t.hearNotes} (${stemLabel(project, stem, t)})`}
                          aria-pressed={notesOpen === stem}
                          onClick={() => setNotesOpen(notesOpen === stem ? null : stem)}
                        >
                          ♪
                        </button>
                      )}
                      {!live && (
                        <button
                          className={`icon ${shiftOpen === stem ? "on" : project.stem_shift?.[stem] || project.stem_trim?.[stem] || project.stem_swap?.[stem] ? "on-soft" : ""}`}
                          title={`${t.editStem}${project.stem_shift?.[stem] ? ` (${Math.round(project.stem_shift[stem] * 1000)} ms)` : ""}`}
                          aria-label={`${t.editStem} (${stemLabel(project, stem, t)})`}
                          aria-pressed={shiftOpen === stem}
                          onClick={() => setShiftOpen(shiftOpen === stem ? null : stem)}
                        >
                          ⇆
                        </button>
                      )}
                      {!live && <DragOut project={project} stems={[stem]} bpm={tempoChanged ? applied : null} semitones={appliedKey} />}
                      <button className="icon" disabled={live} onClick={() => setDownload(stem)} title={t.download} aria-label={t.download}>
                        ⬇
                      </button>
                    </div>
                    <div className="sliders">
                      <span className="muted">{t.volume}</span>
                      <input type="range" min={0} max={1.5} step={0.01} value={st.volume} onChange={(e) => set(stem, { volume: +e.target.value })} onDoubleClick={() => set(stem, { volume: 1 })} />
                      <span className="muted">{t.pan}</span>
                      <input type="range" min={-1} max={1} step={0.01} value={st.pan} onChange={(e) => set(stem, { pan: +e.target.value })} onDoubleClick={() => set(stem, { pan: 0 })} />
                    </div>
                  </div>
                  <div className="wave-wrap">
                    {live ? (
                      <div className="wave live-bar" onClick={(e) => {
                        const r = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
                        seek((e.clientX - r.left) / r.width);
                      }}>
                        <div className="ready" style={{ width: `${(ready / duration) * 100}%`, background: stemColor(project, stem) }} />
                        <div className="head" style={{ left: `${(pos / duration) * 100}%` }} />
                      </div>
                    ) : (
                    <Waveform className="wave" peaks={peaks[stem] ?? []} color={stemColor(project, stem)} position={duration ? pos / duration : 0} view={view} onSeek={seek} dim={!audible} />
                    )}
                    <div className="wave-tools">
                      <button className="icon" title={t.zoomOut} onClick={() => setZoom((x) => ({ ...x, [stem]: Math.max(1, z / 2) }))} disabled={z <= 1}>
                        −
                      </button>
                      <button className="icon" title={t.zoomIn} onClick={() => setZoom((x) => ({ ...x, [stem]: Math.min(64, z * 2) }))}>
                        +
                      </button>
                    </div>
                  </div>
                  {notesOpen === stem && !live && loaded && <NotesPanel {...heardAt} stem={stem} color={stemColor(project, stem)} grid={grid} onClose={() => setNotesOpen(null)} />}
                  {shiftOpen === stem && !live && loaded && (
                    <ShiftPanel
                      project={project}
                      stem={stem}
                      pos={pos * ratio}
                      bpm={grid?.bpm ?? project.bpm}
                      onShifted={(np) => {
                        // reload the stems with the moved one, keeping position and levels
                        const m = mixer.current;
                        if (m) keep(m);
                        setProject(np);
                        setVersion((v) => v + 1);
                      }}
                    />
                  )}
                </div>
              );
            })}
          </div>
          <div className="muted" style={{ fontSize: 12, marginTop: 14 }}>
            {canDragOut() ? t.dragOutHint : t.dragHint}
          </div>
        </>
      )}
      {join && project && (
        <Confirm
          message={t.joinAsk.replace("{name}", stemLabel(project, join, t))}
          action={t.joinDo}
          onNo={() => setJoin(null)}
          onYes={() => {
            setJoin(null);
            api.joinParts(id, join).then(songChanged, (e: Error) => setErr(e.message));
          }}
        />
      )}
      {download && project && <DownloadDialog project={project} stem={download} bpm={tempoChanged ? applied : undefined} semitones={appliedKey} onClose={() => setDownload(null)} />}
      {downloadAll && project && <DownloadAllDialog project={project} bpm={tempoChanged ? applied : undefined} semitones={appliedKey} onClose={() => setDownloadAll(false)} />}
    </div>
  );
}

function ErrorBox({ project, onRetried }: { project: Project; onRetried: () => void }) {
  const { t } = useApp();
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="row">
      <span className="error-text">{err ?? project.error}</span>
      <div className="spacer" />
      <button className="primary" onClick={() => api.retry(project.id).then(onRetried, (e: Error) => setErr(e.message))}>
        ↻ {t.retry}
      </button>
    </div>
  );
}
