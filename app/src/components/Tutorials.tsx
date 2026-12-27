import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useApp } from "../App";
import { api, tutorialUrl, type Tutorial } from "../api";
import { formatBytes, formatTime } from "../i18n";
import Confirm from "./Confirm";

export const OVERVIEW = "1";

/** The tutorial videos: a list, and above it the one that is playing. `first` starts by itself. */
export default function TutorialsDialog({ onClose, first }: { onClose: () => void; first?: string }) {
  const { t, lang, nowPlaying, player } = useApp();
  const [list, setList] = useState<Tutorial[]>([]);
  const [playing, setPlaying] = useState<string | null>(first ?? null);
  const [wanted, setWanted] = useState<string | null>(null); // plays as soon as it is here
  const [asking, setAsking] = useState<Tutorial | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api.tutorials().then(setList, (e: Error) => setErr(e.message));
    box.current?.focus();
  }, []);
  useEffect(() => {
    if (asking) return; // the question closes first
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !document.fullscreenElement && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, asking]);

  const loading = list.some((v) => v.state === "downloading");
  useEffect(() => {
    if (!loading) return;
    const id = window.setInterval(() => api.tutorials().then(setList, () => {}), 500);
    return () => window.clearInterval(id);
  }, [loading]);

  const run = (p: Promise<Tutorial[]>) => {
    setErr(null);
    p.then(setList, (e: Error) => setErr(e.message));
  };
  const play = useCallback((id: string) => {
    setErr(null);
    setWanted(null);
    setPlaying(id);
    box.current?.scrollTo({ top: 0 });
  }, []);
  useEffect(() => {
    if (wanted && list.find((v) => v.id === wanted)?.state === "ready") play(wanted);
  }, [wanted, list, play]);

  // the song that was playing makes way for the video
  const hush = useRef(() => {});
  hush.current = () => nowPlaying?.playing && player.current?.toggle();
  useEffect(() => {
    if (playing) hush.current();
  }, [playing]);

  const now = list.find((v) => v.id === playing);
  return createPortal(
    <div className="backdrop" onClick={onClose}>
      <div
        ref={box}
        className="dialog wide tutorials"
        role="dialog"
        aria-modal="true"
        aria-label={t.tutorials}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key !== "Escape" && e.nativeEvent.stopPropagation()} // Space is for the video, not for the song underneath
      >
        <button className="icon settings-close" onClick={onClose} aria-label={t.close} title={t.close}>
          ✕
        </button>
        <h2>{now ? now.title[lang] : t.tutorials}</h2>
        {playing && <video key={playing} src={tutorialUrl(playing)} controls controlsList="nodownload" autoPlay onError={() => setErr(t.tutorialBroken)} />}
        {err && <div className="error-text">{err}</div>}
        <p className="muted">{t.tutorialsAbout}</p>
        {list.map((v, i) => (
          <div key={v.id}>
            {v.series.en !== list[i - 1]?.series.en && <h3>{v.series[lang]}</h3>}
            <div className={`tutorial ${v.id === playing ? "on" : ""}`}>
              <span className="name">{v.title[lang]}</span>
              <span className="muted">
                {formatTime(v.seconds)}
                {v.state === "none" && ` · ${formatBytes(v.size)}`}
                {v.state === "downloading" && ` · ${Math.floor((100 * v.done) / v.size)}%`}
              </span>
              {v.state === "downloading" ? (
                <button
                  className="ghost"
                  onClick={() => {
                    setWanted(null);
                    run(api.tutorialCancel(v.id));
                  }}
                >
                  {t.cancel}
                </button>
              ) : v.state === "ready" ? (
                <button className={v.builtin && !playing ? "primary" : ""} onClick={() => play(v.id)}>
                  ▶ {t.tutorialWatch}
                </button>
              ) : (
                <button
                  onClick={() => {
                    setWanted(v.id);
                    run(api.tutorialDownload(v.id));
                  }}
                >
                  ⬇ {t.tutorialGet}
                </button>
              )}
              {v.state === "ready" && !v.builtin ? (
                <button className="icon" title={t.tutorialDelete} aria-label={`${t.tutorialDelete}: ${v.title[lang]}`} onClick={() => setAsking(v)}>
                  🗑
                </button>
              ) : (
                <span />
              )}
            </div>
            {v.state === "downloading" && (
              <div className="progress">
                <div style={{ width: `${(100 * v.done) / v.size}%` }} />
              </div>
            )}
            {v.state === "none" && v.error && <div className="error-text">{t.tutorialErrors[v.error]}</div>}
          </div>
        ))}
      </div>
      {asking && (
        <Confirm
          message={t.tutorialDeleteConfirm(asking.title[lang])}
          action={t.remove}
          safe
          onNo={() => setAsking(null)}
          onYes={() => {
            if (playing === asking.id) setPlaying(null); // Windows can't delete a file that is open
            const id = asking.id;
            setAsking(null);
            window.setTimeout(() => run(api.tutorialDelete(id)), 300);
          }}
        />
      )}
    </div>,
    document.body,
  );
}

/** Somebody's very first opening: the overview, once. After that it is in Settings. */
export function FirstOffer() {
  const { t } = useApp();
  const [step, setStep] = useState<"ask" | "watch" | "later" | "gone">("ask");
  const [length, setLength] = useState<number | null>(null);
  const yes = useRef<HTMLButtonElement>(null);
  const later = useCallback(() => setStep("later"), []);
  useEffect(() => {
    api.tutorials().then(
      (l) => {
        const v = l.find((x) => x.id === OVERVIEW);
        if (v?.state === "ready") setLength(v.seconds);
        else setStep("gone");
      },
      () => setStep("gone"),
    );
  }, []);
  useEffect(() => {
    if (step === "later") {
      const id = window.setTimeout(() => setStep("gone"), 8000);
      return () => window.clearTimeout(id);
    }
    if (step !== "ask" || length == null) return;
    yes.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setStep("later");
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step, length]);
  if (step === "watch") return <TutorialsDialog first={OVERVIEW} onClose={later} />;
  if (step === "later")
    return createPortal(
      <div className="tip-later" role="status">
        {t.offerLater}
        <button className="icon" onClick={() => setStep("gone")} aria-label={t.close}>
          ✕
        </button>
      </div>,
      document.body,
    );
  if (step === "gone" || length == null) return null;
  return createPortal(
    <div className="backdrop">
      <div className="dialog confirm" role="dialog" aria-modal="true" aria-label={t.offerTitle}>
        <h2>{t.offerTitle}</h2>
        <p>{t.offerText(formatTime(length))}</p>
        <div className="row" style={{ justifyContent: "flex-end", gap: 8, marginTop: 18 }}>
          <button onClick={later}>{t.offerNo}</button>
          <button ref={yes} className="primary" onClick={() => setStep("watch")}>
            ▶ {t.offerYes}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
