import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { api, connect, type Health, type ImportItem, type Job, type Settings } from "./api";
import { strings, type Lang, type Strings } from "./i18n";
import Splash from "./screens/Splash";
import Home from "./screens/Home";
import ProjectView from "./screens/Project";
import History from "./screens/History";
import SettingsView from "./screens/Settings";

export type Route = { name: "home" } | { name: "history" } | { name: "settings" } | { name: "project"; id: string };

interface Ctx {
  lang: Lang;
  t: Strings;
  setLang: (l: Lang) => void;
  settings: Settings | null;
  updateSettings: (patch: Partial<Settings>) => Promise<void>;
  health: Health | null;
  go: (r: Route) => void;
  jobs: Job[];
  refreshJobs: () => void;
  pending: ImportItem[];
  setPending: React.Dispatch<React.SetStateAction<ImportItem[]>>;
}

const AppCtx = createContext<Ctx>(null!);
export const useApp = () => useContext(AppCtx);

const LANG_KEY = "littlesound.lang";

export default function App() {
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [lang, setLangState] = useState<Lang>((localStorage.getItem(LANG_KEY) as Lang) || "en");
  const [splash, setSplash] = useState(true);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [route, setRoute] = useState<Route>({ name: "home" });
  const [jobs, setJobs] = useState<Job[]>([]);
  const [pending, setPending] = useState<ImportItem[]>([]);
  const remembered = useRef<Lang | null>(localStorage.getItem(LANG_KEY) as Lang | null);

  useEffect(() => {
    connect()
      .then(async () => {
        const [s, h] = await Promise.all([api.settings(), api.health()]);
        setSettings(s);
        setHealth(h);
        if (s.language) {
          setLangState(s.language);
          remembered.current = s.language;
        }
        document.documentElement.dataset.theme = s.theme;
        setReady(true);
      })
      .catch((e) => setFailed(String(e)));
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    localStorage.setItem(LANG_KEY, l);
    api.saveSettings({ language: l }).then(setSettings).catch(() => {});
  }, []);

  const updateSettings = useCallback(async (patch: Partial<Settings>) => {
    const s = await api.saveSettings(patch);
    setSettings(s);
    document.documentElement.dataset.theme = s.theme;
    if (patch.device || patch.model || patch.models_dir !== undefined) setHealth(await api.health());
  }, []);

  const refreshJobs = useCallback(() => {
    api.jobs().then(setJobs).catch(() => {});
  }, []);

  // poll the queue while something is running
  useEffect(() => {
    if (!ready) return;
    refreshJobs();
    const active = jobs.some((j) => ["queued", "decoding", "separating", "saving"].includes(j.state));
    const id = setInterval(refreshJobs, active ? 700 : 3000);
    return () => clearInterval(id);
  }, [ready, refreshJobs, jobs.map((j) => j.state).join()]); // eslint-disable-line react-hooks/exhaustive-deps

  const t = strings[lang];
  const ctx: Ctx = { lang, t, setLang, settings, updateSettings, health, go: setRoute, jobs, refreshJobs, pending, setPending };

  if (splash) {
    return (
      <Splash
        remembered={remembered.current}
        onDone={(l) => {
          setLang(l);
          setSplash(false);
        }}
      />
    );
  }

  return (
    <AppCtx.Provider value={ctx}>
      <div className="shell">
        <TopBar route={route} />
        <div className="content">
          {failed ? (
            <div className="page card" style={{ padding: 24 }}>
              <h2>{t.engineMissing}</h2>
              <div className="muted">{failed}</div>
            </div>
          ) : !ready ? (
            <div className="page muted">{t.engineStarting}</div>
          ) : route.name === "home" ? (
            <Home />
          ) : route.name === "history" ? (
            <History />
          ) : route.name === "settings" ? (
            <SettingsView />
          ) : (
            <ProjectView key={route.id} id={route.id} />
          )}
        </div>
      </div>
    </AppCtx.Provider>
  );
}

function TopBar({ route }: { route: Route }) {
  const { t, lang, setLang, go } = useApp();
  return (
    <div className="topbar">
      <div className="brand" onClick={() => go({ name: "home" })} style={{ cursor: "pointer" }}>
        <img src="/logo.svg" alt="" />
        <span>
          <span className="zh">小音</span> {lang === "en" && "Little Sound"}
        </span>
      </div>
      <div className="nav row" style={{ marginLeft: 18, gap: 4 }}>
        {(["home", "history", "settings"] as const).map((n) => (
          <button key={n} className={route.name === n ? "active" : ""} onClick={() => go({ name: n })}>
            {n === "home" ? t.navHome : n === "history" ? t.navHistory : t.navSettings}
          </button>
        ))}
      </div>
      <div className="spacer" />
      <div className="lang-toggle" role="group" aria-label="Language">
        <button className={lang === "en" ? "on" : ""} onClick={() => setLang("en")}>
          EN
        </button>
        <button className={lang === "zh" ? "on" : ""} onClick={() => setLang("zh")} style={{ fontFamily: "Noto Sans SC" }}>
          中
        </button>
      </div>
    </div>
  );
}
