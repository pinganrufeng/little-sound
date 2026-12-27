import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useApp } from "../App";
import { api, FEEDBACK_ADDRESS, openFeedbackMail, type FeedbackDetails } from "../api";

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // no clipboard permission: the old way
    const box = document.createElement("textarea");
    box.value = text;
    document.body.append(box);
    box.select();
    document.execCommand("copy");
    box.remove();
  }
}

export function CopyButton({ text, label }: { text: string; label: string }) {
  const { t } = useApp();
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const id = window.setTimeout(() => setDone(false), 2000);
    return () => window.clearTimeout(id);
  }, [done]);
  return (
    <button onClick={() => copy(text).then(() => setDone(true))} aria-live="polite">
      {done ? `✓ ${t.feedbackCopied}` : label}
    </button>
  );
}

/** Feedback by email. The email program opens with the message started; the user sends it. */
export default function FeedbackDialog({ onClose }: { onClose: () => void }) {
  const { t } = useApp();
  const [idea, setIdea] = useState(false);
  const [d, setD] = useState<FeedbackDetails | null>(null);
  const [noMail, setNoMail] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.focus();
    api.feedback().then(setD, () => {});
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const kind = idea ? t.feedbackIdea : t.feedbackProblem;
  const lines = [
    `小音 Little Sound ${d?.version ?? ""}`,
    d ? `${d.system}${d.memory_gb ? `, ${d.memory_gb} GB ${t.feedbackMemory}` : ""}` : "",
    ...(idea ? [] : [`${t.feedbackLastError}: ${d?.error ?? t.feedbackNoError}`]),
  ].filter(Boolean);
  const details = lines.join("\n");
  const write = () => openFeedbackMail(`小音 Little Sound: ${kind}`, `${idea ? t.feedbackAskIdea : t.feedbackAskProblem}\n\n\n\n---\n${details}\n`).catch(() => setNoMail(true));
  return createPortal(
    <div className="backdrop" onClick={onClose}>
      <div ref={box} className="dialog feedback" role="dialog" aria-modal="true" aria-label={t.feedbackOpen} tabIndex={-1} onClick={(e) => e.stopPropagation()}>
        <h2>{t.feedbackOpen}</h2>
        <div className="chips">
          <button className={idea ? "" : "on"} aria-pressed={!idea} onClick={() => setIdea(false)}>
            {t.feedbackProblem}
          </button>
          <button className={idea ? "on" : ""} aria-pressed={idea} onClick={() => setIdea(true)}>
            {t.feedbackIdea}
          </button>
        </div>
        <div className="feedback-to">
          <span className="muted">{t.feedbackTo}</span> <b>{FEEDBACK_ADDRESS}</b>
        </div>
        <pre className="feedback-details">{details}</pre>
        <p className="muted">
          {t.feedbackAdds} {!idea && t.feedbackLeftOut}
        </p>
        <p className={noMail ? "warn" : "muted"}>{t.feedbackNoMail}</p>
        <div className="row feedback-buttons">
          <CopyButton text={FEEDBACK_ADDRESS} label={t.feedbackCopyAddress} />
          <CopyButton text={details} label={t.feedbackCopyDetails} />
          <span style={{ flex: 1 }} />
          <button onClick={onClose}>{t.close}</button>
          <button className="primary" disabled={!d} onClick={write}>
            {t.feedbackWrite}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
