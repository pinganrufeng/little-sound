import { useEffect, useMemo, useRef, useState } from "react";
import ReactDOM from "react-dom/client";
import type { LoopDef } from "../api";
import { askText, GLOW, placeAt, type Ask, type AskKind, type Role } from "../audio/stage";
import { howOften, writtenParts } from "../audio/written";
import { StageLyrics } from "../components/Lyrics";
import StageScene from "../components/StageScene";
import { formatTime, strings, type Lang } from "../i18n";
import { Clicker } from "./click";
import { app, appLink } from "./app";
import { code, Link, store } from "./link";
import "./stage.css";

const num = (k: string, or: number) => {
  const v = parseFloat(store.get(k) ?? "");
  return Number.isFinite(v) ? v : or;
};

function Start() {
  const [lang, setLang] = useState<Lang>(() => (store.get("lang") as Lang) || (navigator.language.startsWith("zh") ? "zh" : "en"));
  const [me, setMe] = useState<{ name: string; role: Role } | null>(null);
  const [name, setName] = useState(store.get("name") ?? "");
  const [role, setRole] = useState<Role>((store.get("role") as Role) || "singer");
  const t = strings[lang];
  const [apk, setApk] = useState(false); // does the laptop have the Android app to give?
  useEffect(() => {
    if (!app && /Android/.test(navigator.userAgent)) fetch("app.apk", { method: "HEAD" }).then((r) => setApk(r.ok), () => {});
  }, []);
  const pick = (l: Lang) => (store.set("lang", l), setLang(l));
  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = `${t.appName}`;
  }, [lang, t]);
  if (me) return <Stage {...me} lang={lang} setLang={pick} leave={() => setMe(null)} />;
  return (
    <form
      className="who card"
      onSubmit={(e) => {
        e.preventDefault();
        store.set("name", name.trim());
        store.set("role", role);
        document.documentElement.requestFullscreen?.().catch(() => {});
        setMe({ name: name.trim(), role });
      }}
    >
      <div className="row">
        <b className="brand">小音 Little Sound</b>
        <div className="spacer" />
        <button type="button" className="ghost" onClick={() => pick(lang === "en" ? "zh" : "en")}>
          {lang === "en" ? "中文" : "English"}
        </button>
      </div>
      <h1>{t.tabWho}</h1>
      <div className="roles">
        {(["singer", "band"] as const).map((r) => (
          <button key={r} type="button" className={role === r ? "on" : ""} aria-pressed={role === r} onClick={() => setRole(r)}>
            {r === "singer" ? t.roleSinger : t.roleBand}
          </button>
        ))}
      </div>
      <input value={name} maxLength={24} placeholder={t.tabName} aria-label={t.tabName} onChange={(e) => setName(e.target.value)} />
      <button className="primary go">{t.tabJoin}</button>
      {!app && <p className="muted small">{t.tabAwake}</p>}
      {apk && (
        <div className="get">
          <p className="muted">{t.tabApp}</p>
          <a className="button" href={appLink(code)}>
            {t.tabAppOpen}
          </a>
          <a className="small" href="app.apk" download="LittleSoundStage.apk">
            {t.tabAppGet}
          </a>
        </div>
      )}
    </form>
  );
}

type Sheet = "songs" | "parts" | "more" | "ears" | null;

function Stage({ name, role, lang, setLang, leave }: { name: string; role: Role; lang: Lang; setLang: (l: Lang) => void; leave: () => void }) {
  const t = strings[lang];
  const [, setTick] = useState(0);
  const link = useRef<Link | null>(null);
  const click = useRef<Clicker | null>(null);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [view, setView] = useState<"lyrics" | "chords">(() => (store.get("view") as "lyrics") || (role === "singer" ? "lyrics" : "chords"));
  const [size, setSize] = useState(() => num("size", 1));

  useEffect(() => {
    const l = new Link(name, role);
    link.current = l;
    click.current = new Clicker(l.now, () => l.time);
    l.onChange = () => setTick((x) => x + 1);
    l.onTime = () => click.current?.replan();
    if (import.meta.env.DEV || location.hash === "#test") Object.assign(window, { __link: l, __click: click.current });
    setTick((x) => x + 1);
    return () => {
      l.close();
      if (click.current?.on) app?.ears(false);
      click.current?.stop();
    };
  }, [name, role]);

  const l = link.current;
  const show = l?.show ?? null;
  const tl = l?.time ?? null;
  const place = tl && l ? placeAt(tl, l.now()) : null;
  const moving = !!tl?.playing;
  // the screen follows the music about 15 times a second: enough to read by, and light on a tablet
  useEffect(() => {
    if (!moving) return;
    const every = window.setInterval(() => setTick((x) => x + 1), 66);
    return () => window.clearInterval(every);
  }, [moving]);
  useEffect(() => {
    if (show) document.documentElement.dataset.theme = show.theme;
  }, [show?.theme]); // eslint-disable-line react-hooks/exhaustive-deps

  // this song's own nudge of the click
  const songNow = show?.current ?? null;
  useEffect(() => {
    const c = click.current;
    if (!c) return;
    c.delay = num("delay", 0) + (songNow ? num(`nudge.${songNow}`, 0) : 0);
    c.replan();
  }, [songNow]);

  // the app's back button, and "Turn off" in its notification
  useEffect(() => {
    if (!app) return;
    Object.assign(window, {
      // nobody should fall off the stage by touching the back button while the click plays
      stageBack: () => (sheet ? (setSheet(null), true) : !!click.current?.on),
      stageClickOff: () => {
        click.current?.stop();
        link.current?.ears(false);
        app?.ears(false);
        setTick((x) => x + 1);
      },
    });
  }, [sheet]);

  // ---- answers to what I asked ----
  const asks = l?.asks ?? [];
  // an answer is news for a few seconds; a song that was agreed stays until it starts
  const [old, setOld] = useState<Set<string>>(new Set());
  const news = asks.filter((a) => a.state !== "waiting" && !(a.state === "accepted" && a.kind === "song")).map((a) => a.id + a.state);
  useEffect(() => {
    const fresh = news.filter((k) => !old.has(k));
    if (!fresh.length) return;
    const later = window.setTimeout(() => setOld((x) => new Set([...x, ...fresh])), 6000);
    return () => window.clearTimeout(later);
  }, [news.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = asks.filter((a) => a.state !== "cancelled" && a.state !== "unwanted" && !old.has(a.id + a.state)).reverse();
  const waiting = (k: AskKind) => asks.find((a) => a.kind === k && a.state === "waiting");
  const ask = (kind: AskKind, arg: unknown = null) => {
    setSheet(null);
    const w = waiting(kind);
    if (w && w.arg === arg) l?.cancel(w.id); // the same button again takes it back
    else l?.ask(kind, arg);
  };

  const pos = place && tl ? place.pos * tl.ratio : 0;
  const parts = useMemo(() => (show ? writtenParts(show.rows, show.arranged, place?.part ?? -1, place?.pass ?? 0) : []), [show, place?.part, place?.pass]);
  const now = parts.findIndex((p) => p.pass > 0);
  const lit = place?.playing && !place.count && show ? Object.entries(show.glow).filter(([, g]) => g[Math.floor(pos / GLOW)] === "1").map(([s]) => s).sort().join(" ") : "";
  const blocks = useMemo(() => show?.blocks?.map((b, i) => ({ section: { id: String(i), start: b.start, end: b.end } as LoopDef, name: b.name })) ?? null, [show?.blocks]);
  const hasParts = parts.length > 0;
  const live = l?.state === "ok";

  if (!l || l.state === "looking" || l.state === "code" || (l.state === "bye") || !show)
    return (
      <div className="who card center">
        <h1>{l?.state === "code" ? t.tabCode : l?.state === "bye" ? t.tabBye : l?.state === "ok" ? t.tabNoSong : t.tabLooking}</h1>
        <button className="ghost" onClick={l?.state === "code" && app ? () => app?.home() : leave}>
          ← {t.back}
        </button>
      </div>
    );

  const chords = show.chords;
  const ci = chords.findIndex((c) => pos >= c[0] && pos < c[1]);
  const chordNext = chords.find((c) => c[0] > pos);
  const singer = role === "singer";
  return (
    <div className={`tab live stage ${view}`} style={{ ["--size" as string]: size }}>
      <StageScene lit={lit} />
      <header>
        <div className="title">
          <b>{show.title || t.tabNoSong}</b>
          <span className="muted">
            {[formatTime(pos), show.key && `${t.key} ${show.key}`, show.bpm && `${Math.round(show.bpm * 10) / 10} BPM`].filter(Boolean).join(" · ")}
          </span>
        </div>
        <div className="spacer" />
        {show.nextName && (
          <div className="next">
            <span className="muted">{t.next} →</span> <b>{show.nextName}</b>
          </div>
        )}
        <div className="seg">
          <button className={view === "lyrics" ? "on" : ""} onClick={() => (setView("lyrics"), store.set("view", "lyrics"))}>
            {t.lyrics}
          </button>
          <button className={view === "chords" ? "on" : ""} onClick={() => (setView("chords"), store.set("view", "chords"))}>
            {t.tabChords}
          </button>
        </div>
      </header>

      {!live && <div className="lost">{moving ? t.tabLost : t.tabLostStill}</div>}
      {hasParts && (
        <Written parts={parts} now={now} t={t} holding={!!tl?.holding} finishing={!!tl?.finishing} />
      )}

      <main>
        {(place?.count ?? 0) > 0 && <div className="countin-big">{place!.count}</div>}
        {view === "lyrics" ? (
          show.lyrics.some((x) => x.text.trim()) ? (
            <StageLyrics key={show.current ?? ""} t={t} lines={show.lyrics} pos={pos} blocks={blocks} block={place?.part ?? -1} />
          ) : (
            <p className="empty muted">{t.tabNoLyrics}</p>
          )
        ) : chords.length ? (
          <div className="chords-now card">
            <b>{ci >= 0 ? chords[ci][2] : "–"}</b>
            {chordNext && (
              <span className="muted">
                {t.hearNext} <b>{chordNext[2]}</b>
              </span>
            )}
            <div className="strip">
              {chords.map((c, i) =>
                c[1] < pos - 1.5 || c[0] > pos + 10 ? null : (
                  <i key={i} className={i === ci ? "on" : ""} style={{ left: `${((c[0] - pos + 1.5) / 11.5) * 100}%`, width: `calc(${((c[1] - c[0]) / 11.5) * 100}% - 3px)` }}>
                    {c[2]}
                  </i>
                ),
              )}
            </div>
          </div>
        ) : (
          <p className="empty muted">{t.tabNoChords}</p>
        )}
      </main>

      {shown.length > 0 && (
        <div className="answers" role="status">
          {shown.slice(0, 3).map((a) => (
            <Answer key={a.id} a={a} t={t} cancel={() => l.cancel(a.id)} />
          ))}
        </div>
      )}

      <footer>
        {singer && hasParts && (
          <button disabled={!live || !moving} className={waiting("again") ? "asked" : ""} onClick={() => ask("again")}>
            {t.tabAgain}
          </button>
        )}
        {hasParts && (
          <button disabled={!live || !moving} className={waiting(tl?.holding ? "on" : "hold") ? "asked" : ""} onClick={() => ask(tl?.holding ? "on" : "hold")}>
            {tl?.holding ? t.tabOn : t.tabHold}
          </button>
        )}
        {singer && hasParts && (
          <>
            <button disabled={!live} className={waiting("goto") ? "asked" : ""} onClick={() => setSheet("parts")}>
              {t.tabGoto}
            </button>
            <button disabled={!live || !moving} className={waiting("finish") ? "asked" : ""} onClick={() => ask("finish")}>
              {t.tabFinish}
            </button>
          </>
        )}
        {singer && (
          <button disabled={!live} className={waiting("song") ? "asked" : ""} onClick={() => setSheet("songs")}>
            {t.tabSongs}
          </button>
        )}
        {!singer && (
          <button disabled={!live} className={waiting("wait") ? "asked" : ""} onClick={() => ask("wait")}>
            {t.tabReady}
          </button>
        )}
        <button onClick={() => setSheet("more")}>{t.tabMore}</button>
        <button className={click.current?.on ? "on" : ""} aria-pressed={!!click.current?.on} onClick={() => setSheet("ears")}>
          🎧 {t.tabEars}
        </button>
      </footer>

      {sheet && (
        <div className="backdrop" onClick={() => setSheet(null)}>
          <div className="sheet card" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <button className="icon ghost shut" aria-label={t.close} onClick={() => setSheet(null)}>
              ✕
            </button>
            {sheet === "songs" && (
              <>
                <h2>{t.tabPickSong}</h2>
                <ol className="pick-song">
                  {show.songs.map((s, i) => (
                    <li key={s.pid}>
                      <button disabled={s.pid === show.current || !live} className={s.pid === show.next ? "is-next" : ""} onClick={() => ask("song", s.pid)}>
                        <span className="n">{i + 1}</span>
                        <b>{s.name}</b>
                        <span className="muted">{s.pid === show.current ? t.tabNow : s.pid === show.next ? t.next : [s.key, s.bpm && Math.round(s.bpm)].filter(Boolean).join(" · ")}</span>
                      </button>
                    </li>
                  ))}
                </ol>
              </>
            )}
            {sheet === "parts" && (
              <>
                <h2>{t.tabPickPart}</h2>
                <div className="grid">
                  {parts.map((p, i) => (
                    <button key={p.first} style={{ borderColor: p.color }} disabled={!live} onClick={() => ask("goto", p.first)}>
                      {i + 1}. {p.name}
                    </button>
                  ))}
                </div>
              </>
            )}
            {sheet === "more" && (
              <>
                {singer && (
                  <div className="grid">
                    <button disabled={!live} onClick={() => ask("wait")}>
                      {t.tabReady}
                    </button>
                  </div>
                )}
                {singer && show.nextName && (
                  <>
                    <h2>{t.tabNextSong.replace("{name}", show.nextName)}</h2>
                    <div className="grid">
                      <button disabled={!live} onClick={() => ask("key", 1)}>{t.tabHigher}</button>
                      <button disabled={!live} onClick={() => ask("key", -1)}>{t.tabLower}</button>
                      <button disabled={!live} onClick={() => ask("tempo", 1)}>{t.tabFaster}</button>
                      <button disabled={!live} onClick={() => ask("tempo", -1)}>{t.tabSlower}</button>
                    </div>
                  </>
                )}
                <h2>{t.tabSound}</h2>
                <div className="grid">
                  {(["me+", "me-", "music+", "music-"] as const).map((x) => (
                    <button key={x} disabled={!live} onClick={() => ask("level", x)}>
                      {askText(t, { kind: "level", arg: x, label: "" })}
                    </button>
                  ))}
                </div>
                <h2>{t.tabText}</h2>
                <div className="grid">
                  <button onClick={() => (setSize(Math.max(0.6, size - 0.15)), store.set("size", String(Math.max(0.6, size - 0.15))))}>A−</button>
                  <button onClick={() => (setSize(Math.min(2.2, size + 0.15)), store.set("size", String(Math.min(2.2, size + 0.15))))}>A+</button>
                  <button onClick={() => setLang(lang === "en" ? "zh" : "en")}>{lang === "en" ? "中文" : "English"}</button>
                  <button onClick={leave}>← {t.tabWho}</button>
                </div>
              </>
            )}
            {sheet === "ears" && <Ears t={t} link={l} click={click.current!} song={show.current} title={show.title} compare={moving || !!tl?.beat} changed={() => setTick((x) => x + 1)} />}
          </div>
        </div>
      )}
    </div>
  );
}

type T = (typeof strings)["en"];

function Written({ parts, now, t, holding, finishing }: { parts: ReturnType<typeof writtenParts>; now: number; t: T; holding: boolean; finishing: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    const it = el?.children[now] as HTMLElement | undefined;
    if (el && it) el.scrollTo({ left: it.offsetLeft - el.clientWidth * 0.25, behavior: "smooth" });
  }, [now]);
  return (
    <div className="written card" ref={box} aria-label={t.written}>
      {parts.map((w, i) => (
        <span key={w.first} className={i === now ? "now" : i < now ? "past" : ""} style={{ ["--loop" as string]: w.color }}>
          <b>{w.name}</b>
          {w.times !== 1 && <> {howOften(w.times, t)}</>}
          {i === now && w.times > 1 && !holding && <small>{t.passOf.replace("{a}", String(Math.min(w.pass, w.times))).replace("{b}", String(w.times))}</small>}
          {i === now && (holding || finishing) && <small>{holding ? t.holdingNow : t.finishingNow}</small>}
        </span>
      ))}
    </div>
  );
}

function Answer({ a, t, cancel }: { a: Ask; t: T; cancel: () => void }) {
  const word = { waiting: t.tabWaiting, accepted: t.tabAccepted, declined: t.tabDeclined, expired: t.tabExpired }[a.state as "waiting"];
  return (
    <div className={`answer card ${a.state}`}>
      <div>
        <b>{askText(t, a)}</b>
        <span>
          {a.state === "accepted" ? "✓ " : ""}
          {word}
        </span>
      </div>
      {(a.state === "waiting" || (a.state === "accepted" && a.kind === "song")) && <button onClick={cancel}>{t.tabCancel}</button>}
    </div>
  );
}

function Ears({ t, link, click, song, title, compare, changed }: { t: T; link: Link; click: Clicker; song: string | null; title: string; compare: boolean; changed: () => void }) {
  const [volume, setVolume] = useState(() => num("volume", 0.7));
  const [delay, setDelay] = useState(() => num("delay", 0));
  const [extra, setExtra] = useState(() => (song ? num(`nudge.${song}`, 0) : 0));
  const apply = (d: number, x: number) => {
    click.delay = d + x;
    click.replan();
  };
  const move = (by: number) => {
    const d = Math.max(-100, Math.min(600, delay + by));
    setDelay(d);
    store.set("delay", String(d));
    apply(d, extra);
  };
  const nudge = (by: number) => {
    const x = Math.max(-100, Math.min(100, extra + by));
    setExtra(x);
    store.set(`nudge.${song}`, String(x));
    apply(delay, x);
  };
  const toggle = async () => {
    if (click.on) click.stop();
    else {
      click.delay = delay + extra;
      await click.start(volume);
    }
    link.ears(click.on);
    app?.ears(click.on);
    changed();
  };
  const sec = (x: number) => `${(x / 1000).toFixed(2)} s`;
  return (
    <>
      <h2>🎧 {t.tabEars}</h2>
      <p className="muted">{t.tabEarsHelp}</p>
      <button className={`big ${click.on ? "on" : "primary"}`} aria-pressed={click.on} onClick={toggle}>
        {click.on ? t.tabEarsOn : t.tabEarsOff}
      </button>
      <label className="slide">
        {t.tabVolume}
        <input type="range" min={0.05} max={1} step={0.05} value={volume} onChange={(e) => (setVolume(+e.target.value), store.set("volume", e.target.value), click.volume(+e.target.value))} />
      </label>
      <h2>{t.tabDelay}</h2>
      <p className="muted">{t.tabDelayHelp}</p>
      {!compare && <p className="warn">{t.tabDelayNeeds}</p>}
      <div className="nudge">
        <button onClick={() => move(10)}>← {t.tabEarlier}</button>
        <b>{sec(delay)}</b>
        <button onClick={() => move(-10)}>{t.tabLater} →</button>
      </div>
      {song && (
        <details>
          <summary>
            {t.tabThisSong}: {title} {extra ? `(${sec(extra)})` : ""}
          </summary>
          <div className="nudge">
            <button onClick={() => nudge(10)}>← {t.tabEarlier}</button>
            <b>{sec(extra)}</b>
            <button onClick={() => nudge(-10)}>{t.tabLater} →</button>
          </div>
        </details>
      )}
      {link.spread >= 0 && link.spread < 500 && <p className="muted small">{t.tabSync.replace("{n}", String(Math.max(1, Math.round(link.spread))))}</p>}
    </>
  );
}

ReactDOM.createRoot(document.getElementById("root")!).render(<Start />);
