import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import StemIcon from "../components/StemIcon";
import { useApp } from "../App";
import { api, playStems, sampleUrl, stemColor, stemLabel, type Project, type Sample } from "../api";
import { songBars, type SongBars } from "../audio/bars";
import DragOut from "../components/DragOut";
import SongPick, { useSongs } from "../components/SongPick";
import Waveform from "../components/Waveform";
import { PLAY_STARTED } from "./Live";

type Picked = Sample & { name: string };
const keyOf = (s: Sample) => `${s.stem}|${s.type}|${s.start}|${s.end}`;
const KIT = "littlesound.kit.";
const LAST = "littlesound.samples";

/** Sample workspace: find single hits and loops in a song's stems, listen, and save a kit. */
export default function SamplesView({ active }: { active: boolean }) {
  const { t, back } = useApp();
  const songs = useSongs(active);
  const [pid, setPid] = useState(() => localStorage.getItem(LAST) ?? "");
  const [stem, setStem] = useState("");
  const [bars, setBars] = useState(0); // 0: single hits
  const [found, setFound] = useState<Sample[] | null>(null);
  const [grid, setGrid] = useState<SongBars | null | undefined>(undefined); // undefined: not known yet
  const [kit, setKit] = useState<Picked[]>([]);
  const [level, setLevel] = useState(true);
  const [title, setTitle] = useState("");
  const [on, setOn] = useState<string | null>(null); // what is sounding
  const [err, setErr] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ folder: string; n: number; path: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const project = songs?.find((p) => p.id === pid);
  const stems = useMemo(() => (project ? playStems(project) : []), [project]);

  // ---- sound
  const ctx = useRef<AudioContext | null>(null);
  const src = useRef<AudioBufferSourceNode | null>(null);
  const turn = useRef(0);
  const stop = useCallback(() => {
    turn.current++;
    src.current?.stop();
    src.current = null;
    setOn(null);
  }, []);
  useEffect(() => {
    const other = (e: Event) => (e as CustomEvent).detail !== ctx && stop();
    window.addEventListener(PLAY_STARTED, other);
    return () => {
      window.removeEventListener(PLAY_STARTED, other);
      turn.current++;
      void ctx.current?.close();
      ctx.current = null;
    };
  }, [stop]);
  useEffect(() => {
    if (!active) stop(); // the page stays open while you are elsewhere, but quiet
  }, [active, stop]);
  const play = async (s: Sample) => {
    if (!project) return;
    const again = on === keyOf(s) && s.type === "loop";
    stop();
    if (again) return; // a loop goes on until it is clicked again
    window.dispatchEvent(new CustomEvent(PLAY_STARTED, { detail: ctx }));
    const mine = turn.current;
    const c = (ctx.current ??= new AudioContext({ latencyHint: "interactive" }));
    setOn(keyOf(s));
    try {
      const r = await fetch(sampleUrl(project.id, s, level, project.rev));
      if (!r.ok) throw new Error((await r.json()).detail ?? r.statusText);
      const buf = await c.decodeAudioData(await r.arrayBuffer());
      if (mine !== turn.current) return;
      await c.resume();
      const n = c.createBufferSource();
      n.buffer = buf;
      n.loop = s.type === "loop";
      n.connect(c.destination);
      n.onended = () => src.current === n && ((src.current = null), setOn(null));
      n.start();
      src.current = n;
    } catch (e) {
      if (mine === turn.current) {
        setOn(null);
        setErr((e as Error).message);
      }
    }
  };

  // ---- the song, its bars and its kit
  useEffect(() => {
    stop();
    setSaved(null);
    setErr(null);
    setGrid(undefined);
    if (!project) return;
    localStorage.setItem(LAST, project.id);
    setTitle(`${project.name} – ${t.kit}`);
    setStem((s) => (stems.includes(s) ? s : (stems.find((x) => x.startsWith("drums")) ?? stems[0] ?? "")));
    try {
      setKit(JSON.parse(localStorage.getItem(KIT + project.id) ?? "[]"));
    } catch {
      setKit([]);
    }
    let gone = false;
    songBars(project).then((b) => !gone && setGrid(b), () => !gone && setGrid(null));
    return () => {
      gone = true;
    };
  }, [project?.id, project?.rev, stems.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const changeKit = (next: Picked[]) => {
    setKit(next);
    setSaved(null);
    if (project) localStorage.setItem(KIT + project.id, JSON.stringify(next));
  };

  useEffect(() => {
    setFound(null);
    setErr(null);
    stop();
    if (!project || !stems.includes(stem) || (bars && !grid)) return;
    let gone = false;
    api.findSamples(project.id, stem, bars && grid ? { bars, start: grid.start, bar: grid.bar } : undefined).then(
      (x) => !gone && setFound(x),
      (e: Error) => !gone && (setErr(e.message), setFound([])),
    );
    return () => {
      gone = true;
    };
  }, [project?.id, project?.rev, stem, bars, grid]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!songs) return <div className="page muted">{t.reading}</div>;
  const kinds = { kick: t["drums-kick"], snare: t["drums-snare"], hat: t.kitHat, tom: t.kitTom } as Record<string, string>;
  const base = (p: Project, s: Sample) => (s.type === "loop" ? `${stemLabel(p, s.stem, t)} ${t.kitLoop}` : (kinds[s.kind] ?? stemLabel(p, s.stem, t)));
  const nameFor = (p: Project, s: Sample) => {
    for (let i = 1; ; i++) {
      const n = `${base(p, s)} ${String(i).padStart(2, "0")}`;
      if (!kit.some((k) => k.name === n)) return n;
    }
  };
  const save = async () => {
    if (!project) return;
    setSaving(true);
    setErr(null);
    try {
      const r = await api.saveKit(project.id, kit, level, title.trim() || t.kit);
      setSaved({ folder: r.folder, n: r.paths.length, path: r.paths[0] });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="page samples">
      <button className="ghost" onClick={back}>
        ← {t.back}
      </button>
      <h1>{t.wsSample}</h1>
      <div className="muted">{t.kitIntro}</div>
      {songs.length === 0 ? (
        <div className="card empty-note">{t.wsNoSongs}</div>
      ) : (
        <>
          <div className="card ws-bar">
            <SongPick songs={songs} value={project ? pid : ""} onPick={setPid} label={t.kitSong} empty={t.wsPick} />
            {project && (
              <>
                <div className="chips">
                  {stems.map((s) => (
                    <button key={s} className={s === stem ? "on" : ""} aria-pressed={s === stem} onClick={() => setStem(s)}>
                      <span className="with-icon" style={{ ["--stem-color" as string]: s === stem ? "currentColor" : stemColor(project, s) }}>
                        <StemIcon project={project} id={s} size={16} />
                      </span>{" "}
                      {stemLabel(project, s, t)}
                    </button>
                  ))}
                </div>
                <div className="seg" role="group" aria-label={t.kitWhat}>
                  {[0, 1, 2, 4].map((b) => (
                    <button key={b} className={bars === b ? "on" : ""} aria-pressed={bars === b} onClick={() => setBars(b)}>
                      {b === 0 ? t.kitHits : b === 1 ? t.kitBar : t.kitBars.replace("{n}", String(b))}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
          {project && stem === "drums" && <div className="muted small ws-tip">{t.kitSplitDrums}</div>}
          {err && <div className="error-text">{err}</div>}
          {project && bars > 0 && grid === null ? (
            <div className="muted ws-tip">{t.kitNoBeat}</div>
          ) : project && !found ? (
            <div className="muted ws-tip">{t.kitLooking}</div>
          ) : project && found && !found.length && !err ? (
            <div className="muted ws-tip">{t.kitNothing}</div>
          ) : null}
          {project && found && (
            <div className="pads">
              {found.map((s) => {
                const k = keyOf(s);
                const mine = kit.some((x) => keyOf(x) === k);
                return (
                  <div key={k} className={`pad card ${on === k ? "sounding" : ""}`} style={{ ["--stem-color" as string]: stemColor(project, s.stem) }}>
                    <button className="pad-play" onClick={() => void play(s)} aria-label={`${on === k && s.type === "loop" ? t.pause : t.play} ${base(project, s)}`}>
                      <Waveform className="pad-wave" peaks={s.peaks} color={stemColor(project, s.stem)} />
                      <span className="pad-name">
                        <b>{s.type === "loop" ? t.kitAtBar.replace("{n}", String(s.bar)) : base(project, s)}</b>
                        <span className="muted small">{s.type === "loop" ? t.kitTimes.replace("{n}", String(s.times)) : `${(s.end - s.start).toFixed(2)} s${s.clean ? "" : ` · ${t.kitNotAlone}`}`}</span>
                      </span>
                    </button>
                    <div className="pad-tools">
                      <DragOut
                        project={project}
                        stems={[s.stem]}
                        bpm={null}
                        name={`${base(project, s)} ${s.type === "loop" ? s.bar : (s.start).toFixed(1)}`}
                        make={() => api.saveKit(project.id, [{ ...s, name: `${project.name} ${nameFor(project, s)}` }], level, `${project.name} – ${t.kitDragged}`)}
                      />
                      <button className={`icon ${mine ? "on" : ""}`} aria-pressed={mine} title={mine ? t.kitTakeOut : t.kitAdd} aria-label={mine ? t.kitTakeOut : t.kitAdd} onClick={() => changeKit(mine ? kit.filter((x) => keyOf(x) !== k) : [...kit, { ...s, name: nameFor(project, s) }])}>
                        {mine ? "✓" : "+"}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {project && kit.length > 0 && (
            <div className="card kit">
              <div className="row wrap">
                <b>{t.kit}</b>
                <input type="text" value={title} aria-label={t.kitName} onChange={(e) => setTitle(e.target.value)} />
                <label className="row small" title={t.kitLevelHelp}>
                  <input type="checkbox" checked={level} onChange={(e) => (setLevel(e.target.checked), setSaved(null))} /> {t.kitLevel}
                </label>
                <div className="spacer" />
                {saved && (
                  <button className="ghost" onClick={() => api.reveal(saved.path)}>
                    ✓ {t.kitSaved.replace("{n}", String(saved.n))} · {t.showInFolder}
                  </button>
                )}
                <button className="primary" disabled={saving} onClick={() => void save()}>
                  ⬇ {t.kitSave}
                </button>
              </div>
              <div className="kit-items">
                {kit.map((s, i) => (
                  <span key={keyOf(s)} className="kit-item" style={{ borderColor: stemColor(project, s.stem) }}>
                    <button className="icon" aria-label={`${t.play} ${s.name}`} onClick={() => void play(s)}>
                      {on === keyOf(s) ? "■" : "▶"}
                    </button>
                    <input value={s.name} maxLength={60} aria-label={t.kitItemName} onChange={(e) => changeKit(kit.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                    <button className="icon ghost" title={t.kitTakeOut} aria-label={`${t.kitTakeOut} ${s.name}`} onClick={() => changeKit(kit.filter((_, j) => j !== i))}>
                      ✕
                    </button>
                  </span>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
