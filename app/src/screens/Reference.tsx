import { useCallback, useEffect, useRef, useState } from "react";
import { useApp } from "../App";
import { api, audioUrl, mixUrl, stemLabel, type Loudness, type Measured, type Project } from "../api";
import SongPick, { useSongs } from "../components/SongPick";
import Waveform from "../components/Waveform";
import { formatTime, type Strings } from "../i18n";
import { PLAY_STARTED } from "./Live";

type Side = "a" | "b"; // a: your song, b: the reference
const MINE = "littlesound.ref.a";
const THEIRS = "littlesound.ref.b";

/** Groups of third-octave bands people have words for. */
const ZONES: [keyof Strings, number, number][] = [
  ["zoneSub", 20, 60],
  ["zoneBass", 60, 250],
  ["zoneLowMid", 250, 500],
  ["zoneMid", 500, 2000],
  ["zonePresence", 2000, 6000],
  ["zoneAir", 6000, 20000],
];
const add = (dB: number[]) => 10 * Math.log10(dB.reduce((s, v) => s + 10 ** (v / 10), 0) || 1e-9);
const middle = (x: number[]) => [...x].sort((p, q) => p - q)[Math.floor(x.length / 2)] ?? 0;

/** Your curve moved so that it lies on the reference as well as it can: a difference in one place
 *  should not look like a difference everywhere. */
function onto(a: number[], b: number[], centres: number[]) {
  const shift = middle(centres.flatMap((c, i) => (c >= 60 && c <= 10000 && a[i] > -55 && b[i] > -55 ? [b[i] - a[i]] : [])));
  return a.map((v) => v + shift);
}

/** What stands out, biggest first, in plain words. */
function remarks(a: Measured, b: Measured, part: string, names: (id: string) => string, t: Strings): string[] {
  const x = a.parts[part];
  const y = b.parts[part];
  const out: [number, string][] = [];
  const say = (weight: number, text: string, n: number, unit = "dB") => out.push([weight, text.replace("{n}", `${Math.abs(n).toFixed(1)} ${unit}`)]);
  if (part === "mix") {
    const d = x.lufs - y.lufs;
    if (Math.abs(d) >= 1) say(Math.abs(d), d > 0 ? t.refLouder : t.refQuieter, d);
    const p = x.punch - y.punch;
    if (Math.abs(p) >= 2) say(Math.abs(p), p > 0 ? t.refMorePunch : t.refLessPunch, p);
    for (const id of Object.keys(a.parts)) {
      if (id === "mix" || !b.parts[id] || a.parts[id].lufs < -50 || b.parts[id].lufs < -50) continue;
      const s = a.parts[id].lufs - x.lufs - (b.parts[id].lufs - y.lufs);
      if (Math.abs(s) >= 1.5) say(Math.abs(s) + 1, (s > 0 ? t.refStemUp : t.refStemDown).replace("{stem}", names(id)), s);
    }
  } else {
    const s = x.lufs - a.parts.mix.lufs - (y.lufs - b.parts.mix.lufs);
    if (Math.abs(s) >= 1.5) say(Math.abs(s) + 1, (s > 0 ? t.refStemUp : t.refStemDown).replace("{stem}", names(part)), s);
  }
  const moved = onto(x.bands, y.bands, a.centres);
  for (const [zone, lo, hi] of ZONES) {
    const at = a.centres.map((c, i) => [c, i]).filter(([c]) => c >= lo && c < hi).map(([, i]) => i);
    const mine = add(at.map((i) => moved[i]));
    const theirs = add(at.map((i) => y.bands[i]));
    const d = mine - theirs;
    if (Math.max(mine, theirs) > -35 && Math.abs(d) >= 2) say(Math.abs(d), (d > 0 ? t.refZoneUp : t.refZoneDown).replace("{zone}", t[zone] as string), d);
  }
  const w = 100 * (x.width - y.width);
  if (Math.abs(w) >= 4) say(Math.abs(w) / 3, w > 0 ? t.refWider : t.refNarrower, w, "%");
  return out.sort((p, q) => q[0] - p[0]).slice(0, 6).map(([, text]) => text);
}

/** Reference workspace: your song next to another one, level-matched, as a whole and stem by stem. */
export default function ReferenceView({ active }: { active: boolean }) {
  const { t, back } = useApp();
  const songs = useSongs(active);
  const [ids, setIds] = useState({ a: localStorage.getItem(MINE) ?? "", b: localStorage.getItem(THEIRS) ?? "" });
  const [data, setData] = useState<{ a?: Measured; b?: Measured }>({});
  const [part, setPart] = useState("mix");
  const [side, setSide] = useState<Side>("a");
  const [match, setMatch] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [from, setFrom] = useState({ a: 0, b: 0 }); // where each song starts from
  const [peaks, setPeaks] = useState<{ a: number[]; b: number[] }>({ a: [], b: [] });
  const [pos, setPos] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const song = (s: Side): Project | undefined => songs?.find((p) => p.id === ids[s]);
  const A = song("a");
  const B = song("b");
  const ready = A && B && data.a && data.b;

  // ---- measuring
  useEffect(() => {
    if (A) localStorage.setItem(MINE, A.id);
    if (B) localStorage.setItem(THEIRS, B.id);
    setData({});
    setErr(null);
    if (!A || !B) return;
    let gone = false;
    (async () => {
      const a = await api.measure(A.id);
      const b = A.id === B.id ? a : await api.measure(B.id);
      if (!gone) setData({ a, b });
    })().catch((e: Error) => !gone && setErr(e.message));
    return () => {
      gone = true;
    };
  }, [A?.id, B?.id, A?.rev, B?.rev]);
  const shared = ready ? ["mix", ...Object.keys(data.a!.parts).filter((id) => id !== "mix" && data.b!.parts[id])] : ["mix"];
  const now = shared.includes(part) ? part : "mix";

  // ---- listening: both sides run together, only one is heard, so switching is instant
  const ctx = useRef<AudioContext | null>(null);
  const run = useRef<{ nodes: AudioBufferSourceNode[]; gains: Record<Side, GainNode>; t0: number; long: number } | null>(null);
  const kept = useRef<{ key: string; a: AudioBuffer; b: AudioBuffer } | null>(null);
  const turn = useRef(0);
  const stop = useCallback(() => {
    turn.current++;
    run.current?.nodes.forEach((n) => n.stop());
    run.current = null;
    setPlaying(false);
    setLoading(false);
    setPos(0);
  }, []);
  useEffect(() => {
    const other = (e: Event) => (e as CustomEvent).detail !== ctx && stop();
    window.addEventListener(PLAY_STARTED, other);
    return () => {
      window.removeEventListener(PLAY_STARTED, other);
      turn.current++;
      void ctx.current?.close();
      ctx.current = null;
    };
  }, [stop]);
  const levels = useCallback((): Record<Side, number> => {
    const g = { a: A?.stem_gain?.[now] ?? 1, b: B?.stem_gain?.[now] ?? 1 };
    if (now === "mix") g.a = g.b = 1;
    const x = data.a?.parts[now];
    const y = data.b?.parts[now];
    if (match && x && y && x.lufs > -60 && y.lufs > -60) {
      // the louder one is turned down to the quieter one: nothing is ever pushed up
      if (x.lufs > y.lufs) g.a *= 10 ** ((y.lufs - x.lufs) / 20);
      else g.b *= 10 ** ((x.lufs - y.lufs) / 20);
    }
    return g;
  }, [A, B, data, now, match]);
  useEffect(() => {
    const r = run.current;
    const c = ctx.current;
    if (!r || !c) return;
    const g = levels();
    for (const s of ["a", "b"] as const) r.gains[s].gain.setTargetAtTime(s === side ? g[s] : 0, c.currentTime, 0.008);
  }, [side, levels, playing]);
  useEffect(() => stop(), [A?.id, B?.id, A?.rev, B?.rev, now, active, stop]);
  useEffect(() => {
    kept.current = null; // two whole songs are a lot of memory: only keep the ones on screen
    let gone = false;
    setPeaks({ a: [], b: [] });
    if (!ready) return;
    const wave = async (p: Project) => {
      if (now === "mix") return p.thumbnail;
      return (await api.peaks(p.id))[now] ?? [];
    };
    Promise.all([wave(A), wave(B)]).then(([a, b]) => !gone && setPeaks({ a, b }), () => {});
    return () => {
      gone = true;
    };
  }, [ready ? `${A.id}|${B.id}|${A.rev}|${B.rev}|${now}` : ""]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = async (at = from) => {
    if (!ready) return;
    stop();
    window.dispatchEvent(new CustomEvent(PLAY_STARTED, { detail: ctx }));
    const mine = turn.current;
    const c = (ctx.current ??= new AudioContext({ sampleRate: 44100 }));
    setErr(null);
    setLoading(true);
    try {
      const key = `${A.id}|${B.id}|${A.rev}|${B.rev}|${now}`;
      if (kept.current?.key !== key) {
        kept.current = null;
        const get = async (p: Project) => {
          const r = await fetch(now === "mix" ? mixUrl(p.id, p.rev) : audioUrl(p.id, now, null, 0, p.rev));
          if (!r.ok) throw new Error((await r.json()).detail ?? r.statusText);
          return c.decodeAudioData(await r.arrayBuffer());
        };
        const a = await get(A);
        const b = await get(B);
        if (mine !== turn.current) return;
        kept.current = { key, a, b };
      }
      await c.resume();
      if (mine !== turn.current) return;
      const t0 = c.currentTime + 0.05;
      const g = levels();
      const nodes: AudioBufferSourceNode[] = [];
      const gains = {} as Record<Side, GainNode>;
      for (const s of ["a", "b"] as const) {
        const n = c.createBufferSource();
        n.buffer = kept.current[s];
        gains[s] = c.createGain();
        gains[s].gain.value = s === side ? g[s] : 0;
        n.connect(gains[s]).connect(c.destination);
        n.start(t0, Math.min(at[s], n.buffer.duration));
        nodes.push(n);
      }
      const long = Math.max(kept.current.a.duration - at.a, kept.current.b.duration - at.b);
      run.current = { nodes, gains, t0, long };
      setPlaying(true);
    } catch (e) {
      if (mine === turn.current) setErr((e as Error).message);
    } finally {
      if (mine === turn.current) setLoading(false);
    }
  };
  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      const r = run.current;
      if (!r || !ctx.current) return;
      const p = ctx.current.currentTime - r.t0;
      if (p >= r.long) stop();
      else setPos(Math.max(0, p));
    }, 60);
    return () => window.clearInterval(id);
  }, [playing, stop]);
  // space plays, X switches
  const keys = useRef({ toggle: () => {}, swap: () => {} });
  keys.current = { toggle: () => (playing || loading ? stop() : void start()), swap: () => setSide((s) => (s === "a" ? "b" : "a")) };
  useEffect(() => {
    if (!active) return;
    const down = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (e.code === "Space") {
        e.preventDefault();
        if (el.tagName === "BUTTON") el.blur();
        keys.current.toggle();
      } else if (e.key.toLowerCase() === "x") keys.current.swap();
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, [active]);

  if (!songs) return <div className="page muted">{t.reading}</div>;
  const names = (id: string) => (id === "mix" ? t.refMix : stemLabel(A?.stems.some((s) => s.id === id && s.label) ? A : B, id, t));
  const seek = (s: Side, f: number) => {
    const at = { ...from, [s]: f * (song(s)?.info.duration ?? 0) };
    setFrom(at);
    if (playing) void start(at);
  };
  const x = data.a?.parts[now];
  const y = data.b?.parts[now];
  const notes = ready ? remarks(data.a!, data.b!, now, names, t) : [];
  const row = (label: string, key: keyof Loudness, unit: string, help: string, scale = 1) =>
    x &&
    y && (
      <tr title={help}>
        <th>{label}</th>
        <td>{((x[key] as number) * scale).toFixed(1)}</td>
        <td>{((y[key] as number) * scale).toFixed(1)}</td>
        <td className="muted">{unit}</td>
      </tr>
    );

  return (
    <div className="page reference">
      <button className="ghost" onClick={back}>
        ← {t.back}
      </button>
      <h1>{t.wsReference}</h1>
      <div className="muted">{t.refIntro}</div>
      {songs.length === 0 ? (
        <div className="card empty-note">{t.wsNoSongs}</div>
      ) : (
        <>
          <div className="ref-sides">
            {(["a", "b"] as const).map((s) => (
              <div key={s} className={`card ref-side ${s} ${side === s ? "heard" : ""}`}>
                <div className="row">
                  <button className={`ref-badge ${side === s ? "on" : ""}`} aria-pressed={side === s} title={t.refSwitch} onClick={() => setSide(s)}>
                    {s.toUpperCase()}
                  </button>
                  <b>{s === "a" ? t.refMine : t.refTheirs}</b>
                  <div className="spacer" />
                  {song(s) && (
                    <span className="muted small">
                      {formatTime(from[s] + (playing ? pos : 0))} / {formatTime(song(s)!.info.duration)}
                    </span>
                  )}
                </div>
                <SongPick songs={songs} value={song(s) ? ids[s] : ""} onPick={(id) => (setIds((i) => ({ ...i, [s]: id })), setFrom((f) => ({ ...f, [s]: 0 })))} label={s === "a" ? t.refMine : t.refTheirs} empty={t.wsPick} />
                {song(s) && <Waveform className="ref-wave" peaks={peaks[s]} color={s === "a" ? "var(--ref-a)" : "var(--ref-b)"} position={(from[s] + (playing ? pos : 0)) / song(s)!.info.duration} onSeek={(f) => seek(s, f)} dim={side !== s} />}
              </div>
            ))}
          </div>
          {err && <div className="error-text">{err}</div>}
          {A && B && !ready && !err && <div className="muted ws-tip">{t.refMeasuring}</div>}
          {ready && x && y && (
            <>
              <div className="card ws-bar">
                <button className="primary icon big" onClick={() => keys.current.toggle()} aria-label={playing ? t.pause : t.play} title={`${playing ? t.pause : t.play} (Space)`}>
                  {loading ? <span className="spin">◌</span> : playing ? "■" : "▶"}
                </button>
                <button onClick={() => keys.current.swap()} title={t.refSwitchHelp}>
                  A ⇄ B
                </button>
                <label className="row small" title={t.refMatchHelp}>
                  <input type="checkbox" checked={match} onChange={(e) => setMatch(e.target.checked)} /> {t.refMatch}
                </label>
                <div className="chips">
                  {shared.map((id) => (
                    <button key={id} className={id === now ? "on" : ""} aria-pressed={id === now} onClick={() => setPart(id)}>
                      {names(id)}
                    </button>
                  ))}
                </div>
              </div>
              <div className="ref-results">
                <div className="card">
                  <h3>{t.refStandsOut}</h3>
                  {notes.length ? (
                    <ul>
                      {notes.map((n) => (
                        <li key={n}>{n}</li>
                      ))}
                    </ul>
                  ) : (
                    <p>{t.refClose}</p>
                  )}
                  <p className="muted small">{t.refCaution}</p>
                  <table className="ref-table">
                    <thead>
                      <tr>
                        <th />
                        <th>A</th>
                        <th>B</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {row(t.refLoudness, "lufs", "LUFS", t.refLoudnessHelp)}
                      {row(t.refPeak, "peak", "dB", t.refPeakHelp)}
                      {row(t.refPunch, "punch", "dB", t.refPunchHelp)}
                      {row(t.refRange, "range", "dB", t.refRangeHelp)}
                      {row(t.refWidth, "width", "%", t.refWidthHelp, 100)}
                    </tbody>
                  </table>
                </div>
                <div className="card">
                  <h3>{t.refTone}</h3>
                  <Tone centres={data.a!.centres} a={onto(x.bands, y.bands, data.a!.centres)} b={y.bands} label={t.refTone} />
                  <p className="muted small">{t.refToneHelp}</p>
                </div>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

/** Both songs' tone over the frequencies, one line each. */
function Tone({ centres, a, b, label }: { centres: number[]; a: number[]; b: number[]; label: string }) {
  const W = 560;
  const H = 230;
  const top = Math.ceil((Math.max(...a, ...b) + 1) / 5) * 5;
  const low = top - 45;
  const px = (f: number) => 34 + ((Math.log10(f) - Math.log10(centres[0])) / (Math.log10(centres[centres.length - 1]) - Math.log10(centres[0]))) * (W - 44);
  const py = (v: number) => 8 + ((top - Math.max(low, v)) / (top - low)) * (H - 30);
  const line = (v: number[]) => v.map((y, i) => `${i ? "L" : "M"}${px(centres[i]).toFixed(1)} ${py(y).toFixed(1)}`).join("");
  return (
    <svg className="ref-tone" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
      {[0, 1, 2, 3, 4].map((k) => (
        <g key={k}>
          <line x1={34} x2={W - 10} y1={py(top - k * 10)} y2={py(top - k * 10)} className="gridline" />
          <text x={28} y={py(top - k * 10) + 3.5} textAnchor="end">
            {top - k * 10}
          </text>
        </g>
      ))}
      {[50, 100, 250, 500, 1000, 2500, 5000, 10000].map((f) => (
        <text key={f} x={px(f)} y={H - 6} textAnchor="middle">
          {f < 1000 ? f : `${f / 1000}k`}
        </text>
      ))}
      <path d={line(b)} className="b" />
      <path d={line(a)} className="a" />
      {centres.map((c, i) => (
        <rect key={c} x={px(c) - 8} y={0} width={16} height={H - 20} fill="transparent">
          <title>{`${Math.round(c)} Hz: A ${a[i].toFixed(1)} dB, B ${b[i].toFixed(1)} dB`}</title>
        </rect>
      ))}
      <text x={W - 60} y={20} className="a">
        A
      </text>
      <text x={W - 40} y={20} className="b">
        B
      </text>
    </svg>
  );
}
