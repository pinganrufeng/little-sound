import { useApp } from "../App";
import { api, type Job } from "../api";

const BUSY = ["queued", "decoding", "separating", "saving"];

/** Split this stem further: the instrumental, the drums or the vocals. Shows how far it is. */
export default function FurtherButton({ stem, job, onStart, onStop }: { stem: string; job?: Job; onStart: () => void; onStop: (jobId: string) => void }) {
  const { t, refreshJobs } = useApp();
  const what = { instrumental: t.splitInstrumental, drums: t.splitDrums, vocals: t.splitVocals }[stem] ?? stem;
  const help = { instrumental: t.splitInstrumentalHelp, drums: t.splitDrumsHelp, vocals: t.splitVocalsHelp }[stem] ?? "";
  const busy = !!job && BUSY.includes(job.state);
  const paused = job?.state === "paused";
  const pct = `${Math.round((job?.progress ?? 0) * 100)}%`;
  return (
    <>
      <button
        className={`icon ${busy ? "on" : ""} ${job?.state === "error" ? "failed" : ""}`}
        title={busy ? `${what} · ${pct}` : paused ? `${what}: ${t.paused} · ${pct}. ${t.continueSplit}` : job?.state === "error" ? `${what}: ${job.error}` : `${what}. ${help}`}
        aria-label={what}
        disabled={busy}
        onClick={() => (paused && job ? void api.resumeJob(job.id).then(refreshJobs) : onStart())}
      >
        {busy ? pct : paused ? "▶" : "⑂"}
      </button>
      {(busy || paused) && job && (
        <button className="icon ghost" title={t.cancelSplitHelp} aria-label={t.cancelSplit} onClick={() => onStop(job.id)}>
          ✕
        </button>
      )}
    </>
  );
}
