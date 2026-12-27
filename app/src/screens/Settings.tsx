import { useCallback, useEffect, useState } from "react";
import { useApp } from "../App";
import { api, installUpdate, isTauri, pickFolder, pickModel, THEMES, type Settings, type UpdateState } from "../api";
import Confirm from "../components/Confirm";
import FeedbackDialog from "../components/Feedback";
import TutorialsDialog from "../components/Tutorials";
import { formatBytes } from "../i18n";
import { FormatPicker } from "../components/ExportDialogs";

export default function SettingsView() {
  const { t, lang, setLang, settings, updateSettings, health } = useApp();
  if (!settings) return null;
  const s = settings;
  const save = (patch: Partial<Settings>) => updateSettings(patch);

  return (
    <div className="page">
      <h1>{t.settingsTitle}</h1>
      <div className="settings" style={{ marginTop: 16 }}>
        <section className="card">
          <div className="field">
            <span className="muted">{t.language}</span>
            <div className="chips">
              <button className={lang === "en" ? "on" : ""} onClick={() => setLang("en")}>
                English
              </button>
              <button className={lang === "zh" ? "on" : ""} onClick={() => setLang("zh")} style={{ fontFamily: "Noto Sans SC" }}>
                中文
              </button>
            </div>
          </div>
          <div className="field">
            <span className="muted">{t.theme}</span>
            <div className="chips">
              {THEMES.map((x) => (
                <button key={x} className={`theme-pick ${s.theme === x ? "on" : ""}`} aria-pressed={s.theme === x} onClick={() => save({ theme: x })}>
                  <span className="swatch" data-theme={x} />
                  {t.themes[x]}
                </button>
              ))}
            </div>
          </div>
        </section>

        <HelpCard />

        <section className="card">
          <h2>{t.defaultFormat}</h2>
          <FormatPicker value={s.export} onChange={(f) => save({ export: f })} t={t} />
          <div className="field">
            <span className="muted">{t.outputFolder}</span>
            <div className="row">
              <span className="filename" style={{ flex: 1 }}>
                {s.output_dir}
              </span>
              {isTauri && (
                <button
                  onClick={async () => {
                    const d = await pickFolder();
                    if (d) save({ output_dir: d });
                  }}
                >
                  {t.choose}
                </button>
              )}
            </div>
          </div>
        </section>

        <section className="card">
          <div className="field">
            <span className="muted">{t.processing}</span>
            <div className="chips">
              {(["auto", "gpu", "cpu"] as const).map((d) => (
                <button key={d} className={s.device === d ? "on" : ""} onClick={() => save({ device: d })}>
                  {d === "auto" ? t.procAuto : d === "gpu" ? t.procGpu : t.procCpu}
                </button>
              ))}
            </div>
          </div>
          {health && (
            <div className="field">
              <span />
              <span className="muted">
                {t.runningOn}: <b>{health.device.label}</b>
              </span>
            </div>
          )}
          <div className="field">
            <span className="muted">{t.modelQuality}</span>
            <select value={s.model} onChange={(e) => save({ model: e.target.value as Settings["model"] })}>
              <option value="auto">{t.modelAuto}</option>
              <option value="hq" disabled={!health?.models.hq}>
                {t.modelHq}
                {!health?.models.hq ? ` (${t.notInstalled})` : ""}
              </option>
              <option value="htdemucs" disabled={!health?.models.htdemucs}>
                {t.modelDemucs}
                {!health?.models.htdemucs ? ` (${t.notInstalled})` : ""}
              </option>
              <option value="mdx" disabled={!health?.models.mdx}>
                {t.modelMdx}
                {!health?.models.mdx ? ` (${t.notInstalled})` : ""}
              </option>
            </select>
          </div>
          <div className="field">
            <span className="muted">{t.stemStorage}</span>
            <div>
              <select value={s.stem_bits ?? 16} onChange={(e) => save({ stem_bits: +e.target.value as 16 | 24 })}>
                <option value={16}>{t.stemStorage16}</option>
                <option value={24}>{t.stemStorage24}</option>
              </select>
              <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
                {t.stemStorageNote}
              </div>
            </div>
          </div>
          <div className="field">
            <span className="muted">{t.modelsFolder}</span>
            <div className="row">
              <span className="filename" style={{ flex: 1 }}>
                {health?.models.dir}
              </span>
              {isTauri && (
                <button
                  onClick={async () => {
                    const d = await pickFolder();
                    if (d) save({ models_dir: d });
                  }}
                >
                  {t.choose}
                </button>
              )}
            </div>
          </div>
          <CleanModelField />
          <UpdateField />
        </section>

        <section className="card">
          <h2>{t.about}</h2>
          <div className="row" style={{ gap: 14 }}>
            <img src="/logo.svg" width={48} alt="" />
            <div>
              <div style={{ fontWeight: 600 }}>
                <span style={{ fontFamily: "Noto Sans SC" }}>小音</span> Little Sound
              </div>
              <div className="muted">{t.by === "by Pinganrufeng Studios" ? t.by : `${t.by} · by Pinganrufeng Studios`}</div>
              <div className="muted" style={{ fontSize: 12 }}>
                {t.version} {health?.version} · {t.offlineNote}
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

/** The tutorial videos, and a way to reach the studio. */
function HelpCard() {
  const { t } = useApp();
  const [open, setOpen] = useState<"tutorials" | "feedback" | null>(null);
  const close = useCallback(() => setOpen(null), []);
  return (
    <section className="card">
      <h2>{t.help}</h2>
      {(["tutorials", "feedback"] as const).map((x) => (
        <div className="field" key={x}>
          <span className="muted">{t[x]}</span>
          <div>
            <button onClick={() => setOpen(x)}>{x === "tutorials" ? `▶ ${t.tutorialsOpen}` : `✉ ${t.feedbackOpen}`}</button>
            <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
              {x === "tutorials" ? t.tutorialsNote : t.feedbackNote}
            </div>
          </div>
        </div>
      ))}
      {open === "tutorials" && <TutorialsDialog onClose={close} />}
      {open === "feedback" && <FeedbackDialog onClose={close} />}
    </section>
  );
}

/** The cleaner splitter: an add-on whose model file you download and load yourself. */
function CleanModelField() {
  const { t, health, refreshHealth } = useApp();
  const [asking, setAsking] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const m = health?.models.clean;
  const loading = m?.state === "loading";
  useEffect(() => {
    if (!loading) return;
    const id = window.setInterval(refreshHealth, 1000);
    return () => window.clearInterval(id);
  }, [loading, refreshHealth]);
  if (!m) return null;
  const run = (p: Promise<unknown>) => {
    setErr(null);
    p.catch((e: Error) => setErr(e.message)).finally(refreshHealth);
  };
  return (
    <div className="field">
      <span className="muted">{t.cleanModel}</span>
      <div>
        <div className="row">
          <span style={{ flex: 1 }}>{loading ? t.cleanModelLoading : m.state === "ready" ? `✓ ${t.cleanModelReady} (${formatBytes(m.size)})` : t.cleanModelNone}</span>
          {m.state === "none" && (
            <button
              onClick={async () => {
                const f = await pickModel();
                if (f) run(api.loadCleanModel(f));
              }}
            >
              {t.cleanModelChoose}
            </button>
          )}
          {m.state === "ready" && (
            <button className="ghost" onClick={() => setAsking(true)}>
              {t.remove}
            </button>
          )}
        </div>
        {(err || m.error) && <div className="error-text">{err ?? m.error}</div>}
        <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
          {t.cleanModelNote}
        </div>
      </div>
      {asking && (
        <Confirm
          message={t.confirmRemoveModel}
          action={t.remove}
          onNo={() => setAsking(false)}
          onYes={() => {
            setAsking(false);
            run(api.removeCleanModel());
          }}
        />
      )}
    </div>
  );
}

/** New versions of the app: looked for only when the button is pressed. */
function UpdateField() {
  const { t, lang } = useApp();
  const [u, setU] = useState<UpdateState | null>(null);
  const [looking, setLooking] = useState(false);
  const [asking, setAsking] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    api.update().then(setU, () => {});
  }, []);
  const loading = u?.state === "downloading";
  useEffect(() => {
    if (!loading) return;
    const id = window.setInterval(() => api.update().then(setU, () => {}), 500);
    return () => window.clearInterval(id);
  }, [loading]);
  const run = (p: Promise<UpdateState>) => {
    setErr(null);
    return p.then(setU, (e: Error) => setErr(e.message));
  };
  const check = () => {
    setLooking(true);
    run(api.updateCheck()).finally(() => setLooking(false));
  };
  const notes = u?.notes?.[lang] ?? u?.notes?.en;
  const pct = u?.size ? Math.floor((100 * (u.done ?? 0)) / u.size) : 0;
  return (
    <div className="field">
      <span className="muted">{t.updateCheck}</span>
      <div>
        <div className="row">
          <span style={{ flex: 1 }} aria-live="polite">
            {looking
              ? t.updateLooking
              : u?.state === "latest"
                ? `✓ ${t.updateLatest}`
                : u?.state === "found"
                  ? `${t.updateFound} ${u.version} (${formatBytes(u.size)})`
                  : loading
                    ? `${t.updateLoading} ${pct}% (${formatBytes(u.done)} / ${formatBytes(u.size)})`
                    : u?.state === "ready"
                      ? `✓ ${t.updateReady} ${u.version}`
                      : ""}
          </span>
          {(!u || ["idle", "latest"].includes(u.state) || (u.state === "error" && u.error !== "damaged")) && (
            <button disabled={looking} onClick={check}>
              {t.updateNow}
            </button>
          )}
          {(u?.state === "found" || (u?.state === "error" && u.error === "damaged")) && (
            <button className="primary" onClick={() => run(api.updateDownload())}>
              {t.updateGet}
            </button>
          )}
          {loading && (
            <button className="ghost" onClick={() => run(api.updateCancel())}>
              {t.cancel}
            </button>
          )}
          {u?.state === "ready" && (
            <button className="primary" disabled={!isTauri} onClick={() => setAsking(true)}>
              {t.updateInstall}
            </button>
          )}
        </div>
        {loading && (
          <div className="progress" style={{ marginTop: 6 }}>
            <div style={{ width: `${pct}%` }} />
          </div>
        )}
        {(err || (u?.state === "error" && u.error)) && <div className="error-text">{err ?? t.updateErrors[u!.error!]}</div>}
        {notes && u?.state !== "latest" && <div style={{ fontSize: 13, marginTop: 4, whiteSpace: "pre-line" }}>{notes}</div>}
        {u?.state === "found" && u.small && (
          <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
            {t.updateSmall}
          </div>
        )}
        <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
          {t.updateCheckNote}
        </div>
      </div>
      {asking && (
        <Confirm
          message={t.updateConfirm}
          action={t.updateInstall}
          safe
          onNo={() => setAsking(false)}
          onYes={() => {
            setAsking(false);
            installUpdate(u!.path!).catch((e) => setErr(String(e)));
          }}
        />
      )}
    </div>
  );
}
