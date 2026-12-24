import { useEffect, useState } from "react";
import { useApp } from "../App";
import { api, type Job, type Project } from "../api";
import { formatEta, roughTime } from "../i18n";
import Confirm from "./Confirm";

const BUSY = ["queued", "decoding", "separating", "saving"];
type Split = "first" | "clean";

/** Tells the song page and Project mode that a song's stems changed. */
export const songChanged = (p: Project) => window.dispatchEvent(new CustomEvent("song-changed", { detail: p }));

/**
 * The cleaner split of a song: start it, watch it, then switch between the two versions.
 * Both stay on disk; nothing replaces the first split.
 */
export default function CleanSplit({ project, job, onStop }: { project: Project; job?: Job; onStop: (jobId: string) => void }) {
  const { t, lang, health, go, refreshJobs } = useApp();
  const [asking, setAsking] = useState(false);
  const [deleting, setDeleting] = useState<Split | null>(null);
  const [switching, setSwitching] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const model = health?.models.clean;
  const busy = !!job && BUSY.includes(job.state);
  const now: Split = project.split ?? "first";
  const has = (s: Split) => s === now || !!project.sets?.[s];

  // finished: ask for the song again, so the switch appears
  useEffect(() => {
    if (job?.state === "done" && !project.sets?.clean) api.project(project.id).then(songChanged, () => {});
  }, [job?.id, job?.state]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!model && now === "first") return null;
  const act = (p: Promise<Project>) => {
    setErr(null);
    setSwitching(true);
    p.then(songChanged, (e: Error) => setErr(e.message)).finally(() => setSwitching(false));
  };
  const other: Split = now === "first" ? "clean" : "first";
  const name = (s: Split) => (s === "first" ? t.splitFirst : t.splitClean);

  return (
    <div className="clean-split card">
      <span className="muted">{t.splitVersion}</span>
      {has("first") && has("clean") ? (
        <>
          <div className="chips">
            {(["first", "clean"] as const).map((s) => (
              <button key={s} className={now === s ? "on" : ""} aria-pressed={now === s} disabled={switching} onClick={() => now !== s && act(api.useSplit(project.id, s))}>
                {name(s)}
              </button>
            ))}
          </div>
          <span className="muted small">{t.splitCompareHint}</span>
          <div className="spacer" />
          <button className="ghost small" disabled={switching} onClick={() => setDeleting(other)}>
            {t.splitDelete.replace("{name}", name(other))}
          </button>
        </>
      ) : job?.state === "paused" ? (
        <>
          <span>
            {t.splitClean}: {t.paused} · <b>{Math.round(job.progress * 100)}%</b>
          </span>
          <button className="primary" onClick={() => api.resumeJob(job.id).then(refreshJobs, (e: Error) => setErr(e.message))}>
            ▶ {t.continueSplit}
          </button>
          <div className="spacer" />
          <button className="ghost" onClick={() => onStop(job.id)}>
            ✕ {t.cancelSplit}
          </button>
        </>
      ) : busy && job ? (
        <>
          <span>
            {t.cleanWorking} <b>{Math.round(job.progress * 100)}%</b>
            {job.state === "queued" ? ` · ${t.waiting}` : job.eta != null ? ` · ${formatEta(job.eta, t, lang)}` : ""}
          </span>
          <div className="spacer" />
          <button title={t.pauseHelp} onClick={() => api.pauseJob(job.id).then(refreshJobs)}>
            ⏸ {t.pauseSplit}
          </button>
          <button className="ghost" title={t.cancelSplitHelp} onClick={() => onStop(job.id)}>
            ✕ {t.cancelSplit}
          </button>
        </>
      ) : now === "clean" ? (
        <>
          <b>✨ {t.splitClean}</b>
          <span className="muted small">{t.splitOnlyClean}</span>
        </>
      ) : model?.state === "ready" ? (
        <>
          <button onClick={() => setAsking(true)}>✨ {t.cleanStart}</button>
          <span className="muted small">{t.cleanHelp}</span>
        </>
      ) : (
        <>
          <button className="ghost" onClick={() => go({ name: "settings" })}>
            ✨ {t.cleanStart}…
          </button>
          <span className="muted small">{t.cleanNeedsModel}</span>
        </>
      )}
      {(err || job?.state === "error") && <span className="error-text">{err ?? job?.error}</span>}
      {asking && model && (
        <Confirm
          title={t.cleanAskTitle}
          message={t.cleanAsk.replace("{time}", roughTime(model.speed * project.info.duration, lang))}
          action={t.cleanGo}
          safe
          onNo={() => setAsking(false)}
          onYes={() => {
            setAsking(false);
            setErr(null);
            api.splitClean(project.id).then(refreshJobs, (e: Error) => setErr(e.message));
          }}
        />
      )}
      {deleting && (
        <Confirm
          message={t.confirmDeleteSplit.replace("{name}", name(deleting))}
          action={t.delete}
          onNo={() => setDeleting(null)}
          onYes={() => {
            act(api.deleteSplit(project.id, deleting));
            setDeleting(null);
          }}
        />
      )}
    </div>
  );
}
