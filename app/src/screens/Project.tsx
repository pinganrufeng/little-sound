import { useEffect, useRef, useState } from "react";
import { useApp } from "../App";
import { api, audioUrl, type Project } from "../api";
import { Mixer, type StemState } from "../audio/Mixer";
import Waveform from "../components/Waveform";
import { DownloadAllDialog, DownloadDialog } from "../components/ExportDialogs";
import { formatTime } from "../i18n";

export default function ProjectView({ id }: { id: string }) {
  const { t, go } = useApp();
  const [project, setProject] = useState<Project | null>(null);
  const [peaks, setPeaks] = useState<Record<string, number[]>>({});
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [states, setStates] = useState<Record<string, StemState>>({});
  const [pos, setPos] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [zoom, setZoom] = useState<Record<string, number>>({});
  const [download, setDownload] = useState<string | null>(null);
  const [downloadAll, setDownloadAll] = useState(false);
  const mixer = useRef<Mixer | null>(null);

  useEffect(() => {
    const m = new Mixer();
    mixer.current = m;
    m.onEnded = () => setPlaying(false);
    (async () => {
      try {
        const p = await api.project(id);
        setProject(p);
        if (p.status !== "done") return;
        setPeaks(await api.peaks(id));
        await Promise.all(p.stems.map((s) => m.load(s.id, audioUrl(id, s.id))));
        setStates(Object.fromEntries(m.ids.map((s) => [s, m.state(s)])));
        setLoaded(true);
      } catch (e) {
        setErr((e as Error).message);
      }
    })();
    return () => m.dispose();
  }, [id]);

  // playhead
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      if (mixer.current) setPos(mixer.current.position());
      raf = requestAnimationFrame(tick);
    };
    if (playing) raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  // space bar plays and pauses
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Space" && !(e.target instanceof HTMLInputElement) && !download && !downloadAll) {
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
      await m.play();
      setPlaying(true);
    }
  };

  const set = (stem: string, patch: Partial<StemState>) => {
    const m = mixer.current!;
    m.set(stem, patch);
    setStates(Object.fromEntries(m.ids.map((s) => [s, m.state(s)])));
  };

  const seek = (f: number) => {
    const m = mixer.current!;
    m.seek(f * m.duration);
    setPos(m.position());
  };

  if (err) return <div className="page error-text">{err}</div>;
  if (!project) return <div className="page muted">…</div>;
  const duration = mixer.current?.duration || project.info.duration;

  return (
    <div className="page">
      <div className="row">
        <button className="ghost" onClick={() => go({ name: "home" })}>
          ← {t.back}
        </button>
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
          {t.key} <b>{project.key ?? "–"}</b>
        </span>
        <span>
          {project.source_file}
        </span>
      </div>

      {project.status !== "done" ? (
        <div className="card" style={{ padding: 18, marginTop: 16 }}>
          {project.status === "error" ? <span className="error-text">{project.error}</span> : <span className="muted">{t.separating}…</span>}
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
            <button className="primary" onClick={() => setDownloadAll(true)}>
              ⬇ {t.downloadAll}
            </button>
          </div>

          <div className="stems">
            {project.stems.map(({ id: stem }) => {
              const st = states[stem] ?? { volume: 1, pan: 0, solo: false, mute: false };
              const audible = loaded ? mixer.current!.audible(stem) : true;
              const z = zoom[stem] ?? 1;
              const center = duration ? pos / duration : 0;
              const half = 0.5 / z;
              const a = Math.max(0, Math.min(1 - 2 * half, center - half));
              const view: [number, number] = z === 1 ? [0, 1] : [a, a + 2 * half];
              return (
                <div key={stem} className={`stem card ${audible ? "" : "silent"}`} style={{ ["--stem-color" as string]: `var(--c-${stem})` }}>
                  <div className="controls">
                    <div className="label">
                      <span className="dot" />
                      {t[stem as "vocals"] ?? stem}
                    </div>
                    <div className="row" style={{ gap: 6 }}>
                      <button className={`icon ${st.solo ? "on" : ""}`} onClick={() => set(stem, { solo: !st.solo })} title={t.solo} aria-pressed={st.solo}>
                        S
                      </button>
                      <button className={`icon ${st.mute ? "on" : ""}`} onClick={() => set(stem, { mute: !st.mute })} title={t.mute} aria-pressed={st.mute}>
                        M
                      </button>
                      <button className="icon" title={t.splitFurtherSoon} disabled>
                        ⑂
                      </button>
                      <button className="icon" onClick={() => setDownload(stem)} title={t.download} aria-label={t.download}>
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
                    <Waveform className="wave" peaks={peaks[stem] ?? []} color={`var(--c-${stem})`} position={duration ? pos / duration : 0} view={view} onSeek={seek} dim={!audible} />
                    <div className="wave-tools">
                      <button className="icon" title={t.zoomOut} onClick={() => setZoom((x) => ({ ...x, [stem]: Math.max(1, z / 2) }))} disabled={z <= 1}>
                        −
                      </button>
                      <button className="icon" title={t.zoomIn} onClick={() => setZoom((x) => ({ ...x, [stem]: Math.min(64, z * 2) }))}>
                        +
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="muted" style={{ fontSize: 12, marginTop: 14 }}>
            {t.dragHint}
          </div>
        </>
      )}
      {download && project && <DownloadDialog project={project} stem={download} onClose={() => setDownload(null)} />}
      {downloadAll && project && <DownloadAllDialog project={project} onClose={() => setDownloadAll(false)} />}
    </div>
  );
}
