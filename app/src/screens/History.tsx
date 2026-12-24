import { useEffect, useState } from "react";
import { useApp } from "../App";
import { api, type Project, type Storage } from "../api";
import Waveform from "../components/Waveform";
import { DownloadAllDialog } from "../components/ExportDialogs";
import { formatBytes, formatTime } from "../i18n";
import Confirm from "../components/Confirm";

export default function History({ active }: { active: boolean }) {
  const { t, lang, go, refreshJobs, forgetProject } = useApp();
  const [q, setQ] = useState("");
  const [items, setItems] = useState<Project[]>([]);
  const [storage, setStorage] = useState<Storage | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [exporting, setExporting] = useState<Project | null>(null);
  const [ask, setAsk] = useState<{ message: string; action: string; run: () => void } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = () => {
    api.projects(q).then(setItems);
    api.storage().then(setStorage);
  };
  useEffect(() => {
    if (!active) return;
    const id = setTimeout(load, 150);
    return () => clearTimeout(id);
  }, [q, active]); // eslint-disable-line react-hooks/exhaustive-deps

  const date = (s: number) =>
    new Date(s * 1000).toLocaleString(lang === "zh" ? "zh-CN" : undefined, { dateStyle: "medium", timeStyle: "short" });

  const total = storage ? Math.max(storage.total, 1) : 1;

  return (
    <div className="page">
      <h1>{t.historyTitle}</h1>
      <div className="row" style={{ marginTop: 12 }}>
        <input type="search" placeholder={t.search} value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1, maxWidth: 420 }} />
      </div>

      {items.length === 0 ? (
        <div className="muted" style={{ marginTop: 24 }}>
          {t.noProjects}
        </div>
      ) : (
        <div className="history-grid">
          {items.map((p) => (
            <div key={p.id} className="hcard card">
              <Waveform className="thumb" peaks={p.thumbnail} color="var(--accent)" />
              {renaming === p.id ? (
                <form
                  className="row"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    await api.rename(p.id, newName);
                    setRenaming(null);
                    load();
                  }}
                >
                  <input type="text" autoFocus value={newName} onChange={(e) => setNewName(e.target.value)} style={{ flex: 1 }} />
                  <button className="primary" type="submit">
                    ✓
                  </button>
                </form>
              ) : (
                <b>{p.name}</b>
              )}
              <div className="facts muted" style={{ marginTop: 0 }}>
                <span>{date(p.created)}</span>
                <span>{formatTime(p.info.duration)}</span>
                <span>
                  <b>{p.bpm ?? "–"}</b> BPM
                </span>
                <span>
                  <b>{p.key ?? "–"}</b>
                </span>
                {p.status === "error" && <span className="error-text">{t.error}</span>}
              </div>
              <div className="actions">
                {p.status === "error" ? (
                  <button
                    className="primary"
                    onClick={() =>
                      api
                        .retry(p.id)
                        .then(() => {
                          refreshJobs();
                          go({ name: "home" });
                        })
                        .catch((e) => alert(e.message))
                    }
                  >
                    ↻ {t.retry}
                  </button>
                ) : (
                  <button disabled={p.status !== "done"} onClick={() => go({ name: "project", id: p.id })}>
                    {t.open}
                  </button>
                )}
                <button disabled={p.status !== "done"} onClick={() => setExporting(p)}>
                  {t.reexport}
                </button>
                <button
                  onClick={() => {
                    setRenaming(p.id);
                    setNewName(p.name);
                  }}
                >
                  {t.rename}
                </button>
                <button
                  onClick={() =>
                    setAsk({
                      message: `${p.name}: ${t.confirmDelete}`,
                      action: t.delete,
                      run: async () => {
                        forgetProject(p.id);
                        await api.deleteProject(p.id);
                        load();
                      },
                    })
                  }
                >
                  {t.delete}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {storage && (
        <div className="card" style={{ padding: "16px 20px", marginTop: 28, maxWidth: 640 }}>
          <h2>{t.storage}</h2>
          <div className="meter">
            <div style={{ width: `${(storage.stems / total) * 100}%`, background: "var(--accent)" }} />
            <div style={{ width: `${(storage.sources / total) * 100}%`, background: "var(--c-vocals)" }} />
            <div style={{ width: `${(storage.cache / total) * 100}%`, background: "var(--c-drums)" }} />
          </div>
          <div className="facts muted">
            <span>
              <span style={{ color: "var(--accent)" }}>●</span> {t.storageStems} <b>{formatBytes(storage.stems)}</b>
            </span>
            <span>
              <span style={{ color: "var(--c-vocals)" }}>●</span> {t.storageSources} <b>{formatBytes(storage.sources)}</b>
            </span>
            <span>
              <span style={{ color: "var(--c-drums)" }}>●</span> {t.storageCache} <b>{formatBytes(storage.cache)}</b>
            </span>
            <span>
              {formatBytes(storage.free)} {t.storageFree}
            </span>
          </div>
          <div className="row" style={{ marginTop: 12 }}>
            <button onClick={() => api.clearCache().then(setStorage)}>{t.clearCache}</button>
            <button
              onClick={() =>
                setAsk({
                  message: t.keepStemsOnlyConfirm,
                  action: t.keepStemsOnly,
                  run: () => api.keepStemsOnly().then(setStorage).catch((e) => setErr((e as Error).message)),
                })
              }
            >
              {t.keepStemsOnly}
            </button>
          </div>
        </div>
      )}
      {exporting && <DownloadAllDialog project={exporting} onClose={() => setExporting(null)} />}
      {err && <div className="error-text" style={{ marginTop: 10 }}>{err}</div>}
      {ask && (
        <Confirm
          message={ask.message}
          action={ask.action}
          onNo={() => setAsk(null)}
          onYes={() => {
            const a = ask;
            setAsk(null);
            a.run();
          }}
        />
      )}
    </div>
  );
}
