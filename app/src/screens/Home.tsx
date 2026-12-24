import { useEffect, useRef, useState } from "react";
import { useApp } from "../App";
import Confirm from "../components/Confirm";
import { api, isSupported, isTauri, onNativeDrop, pickFiles, type ImportItem, type Job } from "../api";
import Waveform from "../components/Waveform";
import OwnStemsDialog from "../components/OwnStemsDialog";
import { formatEta, formatTime, roughTime, type Strings } from "../i18n";

const SPLITTER_KEY = "littlesound.splitter";
type Splitter = "quick" | "first" | "clean";
const ACTIVE = ["queued", "decoding", "separating", "saving"];

export default function Home({ active }: { active: boolean }) {
  const { t, lang, jobs, refreshJobs, go, pending, setPending, health } = useApp();
  const [hover, setHover] = useState(false);
  const [reading, setReading] = useState<string[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const [own, setOwn] = useState(false); // "Import my stems" dialog
  const ownDrop = useRef<((paths: string[]) => void) | null>(null);

  // straight to the cleaner split: only when its model is loaded
  const clean = health?.models.clean;
  const [splitter, setSplitter] = useState<Splitter>(() => (localStorage.getItem(SPLITTER_KEY) as Splitter) ?? "first");
  const splitters = (["quick", "first", "clean"] as const).filter((s) => s === "first" || (s === "quick" ? health?.models.quick : clean?.state === "ready"));
  const using = splitters.includes(splitter) ? splitter : "first";
  const pickSplitter = (s: Splitter) => {
    localStorage.setItem(SPLITTER_KEY, s);
    setSplitter(s);
  };

  const addFiles = async (files: (File | string)[]) => {
    for (const f of files) {
      const name = typeof f === "string" ? f.split(/[\\/]/).pop()! : f.name;
      if (!isSupported(name)) {
        setErrors((e) => [...e, `${name} ${t.unsupported}`]);
        continue;
      }
      setReading((r) => [...r, name]);
      try {
        const item = typeof f === "string" ? await api.importPath(f) : await api.importFile(f);
        setPending((p) => [...p, item]);
      } catch (e) {
        setErrors((er) => [...er, `${name}: ${(e as Error).message}`]);
      } finally {
        setReading((r) => r.filter((x) => x !== name));
      }
    }
  };

  useEffect(() => {
    if (!active) return;
    let off = () => {};
    let gone = false;
    onNativeDrop((paths) => (ownDrop.current ? ownDrop.current(paths) : addFiles(paths)), (on) => !ownDrop.current && setHover(on)).then((u) => (gone ? u() : (off = u)));
    return () => {
      gone = true;
      off();
    };
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = async (item: ImportItem) => {
    try {
      await api.startJob(item.id, item.name, using);
    } catch (e) {
      return setErrors((er) => [...er, `${item.name}: ${(e as Error).message}`]);
    }
    setPending((p) => p.filter((x) => x.id !== item.id));
    refreshJobs();
  };

  const browse = async () => {
    if (isTauri) {
      const paths = await pickFiles();
      if (paths?.length) addFiles(paths);
    } else input.current?.click();
  };

  const visibleJobs = jobs.filter((j) => j.state !== "cancelled").slice().reverse();

  return (
    <div className="page">
      <h1>{t.homeTitle}</h1>
      <div className="muted">{t.homeSub}</div>

      <div className="workspaces">
        <button className="ws card active">
          <span className="title">{t.wsRemix}</span>
          <span className="muted">{t.wsRemixDesc}</span>
        </button>
        <button className="ws card" onClick={() => go({ name: "samples" })}>
          <span className="title">{t.wsSample}</span>
          <span className="muted">{t.wsSampleDesc}</span>
        </button>
        <button className="ws card" onClick={() => go({ name: "reference" })}>
          <span className="title">{t.wsReference}</span>
          <span className="muted">{t.wsReferenceDesc}</span>
        </button>
      </div>

      <div
        className={`drop ${hover ? "hover" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setHover(true);
        }}
        onDragLeave={() => setHover(false)}
        onDrop={(e) => {
          e.preventDefault();
          setHover(false);
          addFiles([...e.dataTransfer.files]);
        }}
      >
        <div className="big">{t.dropTitle}</div>
        <div className="muted" style={{ margin: "4px 0 14px" }}>
          {t.dropOr}
        </div>
        <button className="primary" onClick={browse}>
          {t.browse}
        </button>
        <div className="muted" style={{ marginTop: 14, fontSize: 12 }}>
          {t.dropFormats}
        </div>
        <div className="own-entry">
          <button onClick={() => setOwn(true)}>⇪ {t.ownStemsButton}</button>
          <span className="muted">{t.ownStemsButtonDesc}</span>
        </div>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          accept="audio/*,video/mp4,video/quicktime,video/x-matroska,.mkv,.wma,.alac,.aiff,.aif,.opus"
          onChange={(e) => {
            addFiles([...(e.target.files ?? [])]);
            e.target.value = "";
          }}
        />
      </div>

      {errors.length > 0 && (
        <div className="card" style={{ padding: "10px 16px", marginTop: 12 }}>
          {errors.map((e, i) => (
            <div key={i} className="error-text">
              {e}
            </div>
          ))}
          <button className="ghost" style={{ marginTop: 4, padding: 0 }} onClick={() => setErrors([])}>
            ✕
          </button>
        </div>
      )}

      {(pending.length > 0 || reading.length > 0 || visibleJobs.length > 0) && (
        <div className="queue">
          <div className="row">
            <h2 style={{ margin: 0 }}>{t.queue}</h2>
            <div className="spacer" />
            {health && (
              <span className="muted" style={{ fontSize: 12 }}>
                {t.runningOn}: {health.device.label}
              </span>
            )}
            {pending.length > 1 && (
              <button className="primary" onClick={() => pending.forEach(start)}>
                {t.splitAll}
              </button>
            )}
          </div>
          {splitters.length > 1 && pending.length > 0 && (
            <div className="row splitter-pick">
              <span className="muted">{t.splitWith}</span>
              <div className="seg" role="group" aria-label={t.splitWith}>
                {splitters.map((s) => (
                  <button key={s} className={using === s ? "on" : ""} aria-pressed={using === s} onClick={() => pickSplitter(s)}>
                    {{ quick: `⚡ ${t.splitterQuick}`, first: t.splitterNormal, clean: `✨ ${t.splitterClean}` }[s]}
                  </button>
                ))}
              </div>
              <span className="muted small">
                {using === "clean" ? t.splitterCleanHelp.replace("{time}", roughTime(clean!.speed * pending.reduce((n, p) => n + p.info.duration, 0), lang)) : using === "quick" ? t.splitterQuickHelp : t.splitterNormalHelp}
              </span>
            </div>
          )}
          {reading.map((n) => (
            <div key={n} className="qitem card">
              <div className="muted">♪</div>
              <div>
                <b>{n}</b>
                <div className="muted">{t.reading}</div>
              </div>
              <div />
            </div>
          ))}
          {pending.map((item) => (
            <PendingRow
              key={item.id}
              item={item}
              t={t}
              onName={(name) => setPending((p) => p.map((x) => (x.id === item.id ? { ...x, name } : x)))}
              onStart={() => start(item)}
              onRemove={() => setPending((p) => p.filter((x) => x.id !== item.id))}
            />
          ))}
          {visibleJobs.map((j) => (
            <JobRow key={j.id} job={j} t={t} lang={lang} onOpen={() => go({ name: "project", id: j.project_id })} onCancel={() => api.cancelJob(j.id).then(refreshJobs)} onPause={() => api.pauseJob(j.id).then(refreshJobs)} onResume={() => api.resumeJob(j.id).then(refreshJobs, (e: Error) => setErrors((er) => [...er, e.message]))} onRetry={() => api.retry(j.project_id).then(refreshJobs).catch((e) => setErrors((er) => [...er, e.message]))} />
          ))}
        </div>
      )}
      {own && (
        <OwnStemsDialog
          dropRef={ownDrop}
          onClose={() => setOwn(false)}
          onDone={(p) => {
            setOwn(false);
            go({ name: "project", id: p.id });
          }}
        />
      )}
    </div>
  );
}

function Facts({ item, t }: { item: ImportItem; t: Strings }) {
  const i = item.info;
  return (
    <div className="facts muted">
      <span>
        {t.length} <b>{formatTime(i.duration)}</b>
      </span>
      <span>
        {t.sampleRate} <b>{(i.sample_rate / 1000).toFixed(1)} kHz</b>
      </span>
      <span>
        {t.bitDepth} <b>{i.bit_depth ? `${i.bit_depth}-bit` : `${i.codec.toUpperCase()} (${t.lossy})`}</b>
      </span>
      <span title={t.estimate}>
        {t.bpm} <b>{item.bpm ?? "–"}</b>
      </span>
      <span title={t.estimate}>
        {t.key} <b>{item.key ?? "–"}</b>
      </span>
    </div>
  );
}

function PendingRow({ item, t, onName, onStart, onRemove }: { item: ImportItem; t: Strings; onName: (n: string) => void; onStart: () => void; onRemove: () => void }) {
  const [ask, setAsk] = useState(false);
  return (
    <div className="qitem card">
      <Waveform peaks={item.thumbnail} color="var(--accent)" className="thumb" />
      <div className="name">
        <input type="text" value={item.name} onChange={(e) => onName(e.target.value)} aria-label="Song name" />
        <Facts item={item} t={t} />
      </div>
      <div className="row">
        <button className="ghost" onClick={() => setAsk(true)}>
          {t.remove}
        </button>
        <button className="primary" onClick={onStart}>
          {t.split}
        </button>
      </div>
      {ask && <Confirm message={t.confirmRemoveQueued.replace("{name}", item.name)} action={t.remove} onNo={() => setAsk(false)} onYes={onRemove} />}
    </div>
  );
}

function JobRow({ job, t, lang, onOpen, onCancel, onRetry, onPause, onResume }: { job: Job; t: Strings; lang: "en" | "zh"; onOpen: () => void; onCancel: () => void; onRetry: () => void; onPause: () => void; onResume: () => void }) {
  const active = ACTIVE.includes(job.state);
  const paused = job.state === "paused";
  const [ask, setAsk] = useState(false);
  const label = { queued: t.waiting, decoding: t.decoding, separating: t.separating, saving: t.saving, paused: t.paused, done: t.done, error: t.error, cancelled: t.cancelled }[job.state];
  return (
    <div className="qitem card" style={{ gridTemplateColumns: "1fr auto" }}>
      <div>
        <div className="row">
          <b>{job.name}</b>
          {(job.kind !== "split" || job.split !== "first") && (
            <span className="muted">· {{ instruments: t.splitInstrumental, drums: t.splitDrums, vocals: t.splitVocals, clean: t.splitClean, split: job.split === "quick" ? t.splitterQuick : t.splitClean }[job.kind]}</span>
          )}
          <span className={job.state === "error" ? "error-text" : "muted"}>· {label}</span>
          {(paused || (active && job.state !== "queued")) && <span className="muted">· {Math.round(job.progress * 100)}%</span>}
          {active && job.eta != null && job.state !== "queued" && <span className="muted">· {formatEta(job.eta, t, lang)}</span>}
        </div>
        {(active || paused) && (
          <div className="progress">
            <div style={{ width: `${Math.max(2, job.progress * 100)}%` }} />
          </div>
        )}
        {job.notice === "gpu_fallback" && <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>{t.gpuFallback}</div>}
        {job.error && <div className="error-text" style={{ fontSize: 12, marginTop: 4 }}>{job.error}</div>}
      </div>
      <div className="row">
        {active && job.blocks_ready > 0 && (
          <button className="primary" onClick={onOpen}>
            ▶ {t.listenNow}
          </button>
        )}
        {paused && (
          <button className="primary" onClick={onResume}>
            ▶ {t.continueSplit}
          </button>
        )}
        {active && (
          <button title={t.pauseHelp} onClick={onPause}>
            ⏸ {t.pauseSplit}
          </button>
        )}
        {(active || paused) && <button onClick={() => setAsk(true)}>{t.cancel}</button>}
        {ask && (active || paused) && (
          <Confirm
            message={job.kind === "split" ? t.confirmCancelSong.replace("{name}", job.name) : t.confirmCancelSplit}
            action={t.cancelSplit}
            onNo={() => setAsk(false)}
            onYes={() => {
              setAsk(false);
              onCancel();
            }}
          />
        )}
        {job.state === "error" && job.kind === "split" && (
          <button className="primary" onClick={onRetry}>
            ↻ {t.retry}
          </button>
        )}
        {job.state === "done" && (
          <button className="primary" onClick={onOpen}>
            {t.open}
          </button>
        )}
      </div>
    </div>
  );
}
