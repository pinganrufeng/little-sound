import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import ReferenceView from "./screens/Reference";
import SamplesView from "./screens/Samples";
import { api, connect, FEEDBACK_ADDRESS, restartEngine, type Health, type ImportItem, type Job, type Settings } from "./api";
import { formatTime, strings, type Lang, type Strings } from "./i18n";
import { CopyButton } from "./components/Feedback";
import { FirstOffer } from "./components/Tutorials";
import { useWindowKeys } from "./keys";
import Splash from "./screens/Splash";
import Home from "./screens/Home";
import ProjectView from "./screens/Project";
import History from "./screens/History";
import SettingsView from "./screens/Settings";
import LiveView from "./screens/Live";

export type Route = { name: "home" } | { name: "samples" } | { name: "reference" } | { name: "live" } | { name: "history" } | { name: "settings" } | { name: "project"; id: string };

interface Ctx {
  lang: Lang;
  t: Strings;
  setLang: (l: Lang) => void;
  settings: Settings | null;
  updateSettings: (patch: Partial<Settings>) => Promise<void>;
  health: Health | null;
  refreshHealth: () => void;
  go: (r: Route) => void;
  back: () => void;
  jobs: Job[];
  refreshJobs: () => void;
  pending: ImportItem[];
  setPending: React.Dispatch<React.SetStateAction<ImportItem[]>>;
  /** the song that keeps playing while you move around the app */
  nowPlaying: NowPlaying | null;
  setNowPlaying: React.Dispatch<React.SetStateAction<NowPlaying | null>>;
  player: React.MutableRefObject<PlayerControls | null>;
  forgetProject: (id: string) => void;
}

export interface NowPlaying {
  id: string;
  name: string;
  playing: boolean;
}
export interface PlayerControls {
  toggle: () => void;
  position: () => number;
  duration: () => number;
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
  const [openId, setOpenId] = useState<string | null>(null); // the song page stays alive (hidden) so playback continues
  const [opened, setOpened] = useState<string[]>(["home"]); // so does every other page, once opened
  const [trail, setTrail] = useState<Route[]>([]); // the pages before this one, for Back
  const [settingsOpen, setSettingsOpen] = useState(false); // Settings lie over the page you are on, which stays as it is
  const content = useRef<HTMLDivElement>(null);
  const scrolled = useRef<Record<string, number>>({}); // how far down each page was
  const [nowPlaying, setNowPlaying] = useState<NowPlaying | null>(null);
  const player = useRef<PlayerControls | null>(null);
  const remembered = useRef<Lang | null>(localStorage.getItem(LANG_KEY) as Lang | null);

  useWindowKeys();
  const [isNew, setIsNew] = useState(false); // somebody's first time: they had to pick a language

  const start = useCallback(() => {
    setFailed(null);
    connect()
      .then(async () => {
        // A slow or busy PC can take a while to answer the first time: keep trying
        // for a minute before saying something is wrong.
        let s: Settings | undefined, h: Health | undefined;
        for (let i = 0; ; i++) {
          try {
            [s, h] = await Promise.all([api.settings(), api.health()]);
            break;
          } catch (e) {
            if (i >= 120) throw e;
            await new Promise((r) => setTimeout(r, 500));
          }
        }
        setSettings(s);
        setHealth(h);
        if (s.language) {
          setLangState(s.language);
          remembered.current = s.language;
        }
        document.documentElement.dataset.theme = s.theme;
        setReady(true);
      })
      .catch((e) => setFailed(e instanceof Error ? e.message : String(e)));
  }, []);
  useEffect(start, [start]);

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

  const refreshHealth = useCallback(() => {
    api.health().then(setHealth).catch(() => {});
  }, []);

  // poll the queue while something is running
  useEffect(() => {
    if (!ready) return;
    refreshJobs();
    const active = jobs.some((j) => ["queued", "decoding", "separating", "saving"].includes(j.state));
    const id = setInterval(refreshJobs, active ? 700 : 3000);
    return () => clearInterval(id);
  }, [ready, refreshJobs, jobs.map((j) => j.state).join()]); // eslint-disable-line react-hooks/exhaustive-deps

  const show = useCallback((r: Route) => {
    if (r.name === "settings") return setSettingsOpen(true);
    setSettingsOpen(false);
    if (r.name === "project") setOpenId(r.id);
    else setOpened((o) => (o.includes(r.name) ? o : [...o, r.name]));
    setRoute(r);
  }, []);
  const go = useCallback(
    (r: Route) => {
      const same = r.name === route.name && (r.name !== "project" || r.id === (route as { id?: string }).id);
      if (r.name !== "settings" && !same) setTrail((x) => [...x.slice(-49), route]);
      show(r);
    },
    [route, show],
  );
  // Back: first out of Settings, then to the page you came from
  const back = useCallback(() => {
    if (settingsOpen) return setSettingsOpen(false);
    show(trail[trail.length - 1] ?? { name: "home" });
    setTrail((x) => x.slice(0, -1));
  }, [settingsOpen, trail, show]);
  useEffect(() => {
    if (splash) return;
    const free = () => !document.querySelector(".backdrop") && (settingsOpen || trail.length > 0);
    const key = (e: KeyboardEvent) => e.altKey && e.key === "ArrowLeft" && (e.preventDefault(), free() && back());
    const mouse = (e: MouseEvent) => e.button === 3 && (e.preventDefault(), free() && back()); // the mouse's own back button
    window.addEventListener("keydown", key);
    window.addEventListener("mouseup", mouse);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("mouseup", mouse);
    };
  }, [back, splash, settingsOpen, trail.length]);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);
  const page = route.name === "project" ? `project ${route.id}` : route.name;
  useLayoutEffect(() => {
    // every page comes back where you left it
    const el = content.current;
    if (!el) return;
    el.scrollTop = scrolled.current[page] ?? 0;
    const keep = () => (scrolled.current[page] = el.scrollTop);
    el.addEventListener("scroll", keep);
    return () => el.removeEventListener("scroll", keep);
  }, [page, ready, splash]);
  const forgetProject = useCallback((id: string) => {
    setOpenId((cur) => (cur === id ? null : cur));
    setTrail((x) => x.filter((r) => r.name !== "project" || r.id !== id));
  }, []);

  const t = strings[lang];
  const ctx: Ctx = { lang, t, setLang, settings, updateSettings, health, refreshHealth, go, back, jobs, refreshJobs, pending, setPending, nowPlaying, setNowPlaying, player, forgetProject };
  const onProject = route.name === "project";
  const kept = (name: Route["name"], page: ReactNode) => opened.includes(name) && <div style={{ display: route.name === name ? undefined : "none" }}>{page}</div>;

  if (splash) {
    return (
      <Splash
        remembered={remembered.current}
        onDone={(l) => {
          setIsNew(!remembered.current);
          setLang(l);
          setSplash(false);
        }}
      />
    );
  }

  return (
    <AppCtx.Provider value={ctx}>
      <div className="shell">
        <TopBar route={route} settingsOpen={settingsOpen} closeSettings={closeSettings} canBack={settingsOpen || trail.length > 0} />
        <div className="main">
          <div className="content" ref={content}>
            {failed ? (
              <div className="page card" style={{ padding: 24 }}>
                <h2>{t.engineMissing}</h2>
                <pre className="muted" style={{ whiteSpace: "pre-wrap", fontSize: 12, maxHeight: 260, overflow: "auto" }}>{failed}</pre>
                <button
                  className="primary"
                  onClick={async () => {
                    setFailed(null);
                    await restartEngine().catch(() => {});
                    start();
                  }}
                >
                  ↻ {t.retry}
                </button>
                <div className="row" style={{ marginTop: 16 }}>
                  <span className="muted">{t.feedbackStuck}</span>
                  <b>{FEEDBACK_ADDRESS}</b>
                  <CopyButton text={FEEDBACK_ADDRESS} label={t.feedbackCopyAddress} />
                </div>
              </div>
            ) : !ready ? (
              <div className="page muted">{t.engineStarting}</div>
            ) : (
              <>
                {kept("home", <Home active={route.name === "home"} />)}
                {kept("samples", <SamplesView active={route.name === "samples"} />)}
                {kept("reference", <ReferenceView active={route.name === "reference"} />)}
                {kept("live", <LiveView active={route.name === "live"} />)}
                {kept("history", <History active={route.name === "history"} />)}
                {openId && (
                  <div style={{ display: onProject ? undefined : "none" }}>
                    <ProjectView key={openId} id={openId} active={onProject} />
                  </div>
                )}
              </>
            )}
          </div>
          {ready && !failed && settingsOpen && <SettingsPanel onClose={closeSettings} />}
        </div>
        {ready && isNew && <FirstOffer />}
        {ready && nowPlaying && !onProject && <MiniPlayer />}
      </div>
    </AppCtx.Provider>
  );
}

/** Settings in a panel over the page. The page stays open underneath and keeps playing. */
function SettingsPanel({ onClose }: { onClose: () => void }) {
  const { t } = useApp();
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector(".backdrop")) return; // a question on top closes first
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);
  return (
    <div className="settings-over" onClick={onClose}>
      <div
        ref={panel}
        className="settings-panel"
        role="dialog"
        aria-label={t.settingsTitle}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key !== "Escape" && e.nativeEvent.stopPropagation()} // keys pressed here are not for the page underneath
      >
        <button className="icon settings-close" onClick={onClose} aria-label={t.close} title={t.close}>
          ✕
        </button>
        <SettingsView />
      </div>
    </div>
  );
}

function MiniPlayer() {
  const { nowPlaying, player, go, t } = useApp();
  const [pos, setPos] = useState(0);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      if (player.current) setPos(player.current.position());
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [player]);
  if (!nowPlaying) return null;
  const dur = player.current?.duration() || 0;
  return (
    <div className="miniplayer">
      <button className="icon primary" onClick={() => player.current?.toggle()} aria-label={nowPlaying.playing ? t.pause : t.play} title={nowPlaying.playing ? t.pause : t.play}>
        {nowPlaying.playing ? (
          <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor"><rect x="2" y="1" width="3.6" height="12" rx="1" /><rect x="8.4" y="1" width="3.6" height="12" rx="1" /></svg>
        ) : (
          <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor"><path d="M3 1.5v11a1 1 0 0 0 1.5.86l9-5.5a1 1 0 0 0 0-1.72l-9-5.5A1 1 0 0 0 3 1.5z" /></svg>
        )}
      </button>
      <div className="mp-info" onClick={() => go({ name: "project", id: nowPlaying.id })}>
        <b>{nowPlaying.name}</b>
        <div className="mp-bar">
          <div style={{ width: `${dur ? (pos / dur) * 100 : 0}%` }} />
        </div>
      </div>
      <span className="time muted">
        {formatTime(pos)} / {formatTime(dur)}
      </span>
      <button onClick={() => go({ name: "project", id: nowPlaying.id })}>{t.open}</button>
    </div>
  );
}

function TopBar({ route, settingsOpen, closeSettings, canBack }: { route: Route; settingsOpen: boolean; closeSettings: () => void; canBack: boolean }) {
  const { t, lang, setLang, go, back } = useApp();
  return (
    <div className="topbar">
      <div className="brand" onClick={() => go({ name: "home" })} style={{ cursor: "pointer" }}>
        <img src="/logo.svg" alt="" />
        <span>
          <span className="zh">小音</span> {lang === "en" && "Little Sound"}
        </span>
      </div>
      <div className="nav row" style={{ marginLeft: 18, gap: 4 }}>
        <button className="icon" disabled={!canBack} onClick={back} aria-label={t.back} title={t.backHelp}>
          ←
        </button>
        {(["home", "live", "history"] as const).map((n) => (
          <button key={n} className={route.name === n ? "active" : ""} onClick={() => go({ name: n })}>
            {n === "home" ? t.navHome : n === "live" ? t.navLive : t.navHistory}
          </button>
        ))}
        <button className={settingsOpen ? "active" : ""} aria-expanded={settingsOpen} onClick={() => (settingsOpen ? closeSettings() : go({ name: "settings" }))}>
          {t.navSettings}
        </button>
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
