import { useEffect, useRef, useState } from "react";
import type { LoopDef } from "../api";
import Waveform from "./Waveform";

export type Snap = "bar" | "beat" | "1/2" | "1/4" | "off";

export interface Grid {
  bpm: number; // the song's own tempo
  offset: number; // first beat, song seconds
}

/** Snap a time (song seconds) to the grid. */
export function snapTime(t: number, grid: Grid | null, beatsPerBar: number, snap: Snap): number {
  if (!grid || snap === "off") return t;
  const beat = 60 / grid.bpm;
  const unit = snap === "bar" ? beat * beatsPerBar : snap === "beat" ? beat : snap === "1/2" ? beat / 2 : beat / 4;
  return grid.offset + Math.round((t - grid.offset) / unit) * unit;
}

/** "17.3" = bar 17, beat 3 (bar 1 starts on the first detected beat). */
export function barLabel(t: number, grid: Grid | null, beatsPerBar: number): string {
  if (!grid) {
    const m = Math.floor(t / 60);
    return `${m}:${Math.floor(t % 60).toString().padStart(2, "0")}`;
  }
  const beats = Math.round(((t - grid.offset) / (60 / grid.bpm)) * 4) / 4;
  const bar = Math.floor(beats / beatsPerBar) + 1;
  const beat = beats - (bar - 1) * beatsPerBar + 1;
  const b = Number.isInteger(beat) ? `${beat}` : beat.toFixed(2).replace(/0$/, "");
  return `${bar}.${b}`;
}

interface Props {
  duration: number; // song seconds
  peaks: number[];
  position: number; // song seconds
  grid: Grid | null;
  beatsPerBar: number;
  snap: Snap;
  /** grid lines per beat: 1 = beats only, 2 = 8 per 4/4 bar, 4 = 16 per bar; unset: follow the snap */
  gridLines?: number;
  loops: LoopDef[];
  active: number;
  view: [number, number];
  onView: (v: [number, number]) => void;
  onSeek: (t: number) => void;
  /** live: true while dragging (no undo step yet); false on release */
  onLoops: (loops: LoopDef[], live: boolean) => void;
  onCreate: (start: number, end: number) => void;
  showLoops: boolean;
  /** where the song starts and stops (song seconds) */
  startT: number;
  endT: number;
  autoStart: boolean;
  autoEnd: boolean;
  onBounds: (b: { start?: number; end?: number }, live: boolean) => void;
}

type Drag =
  | { kind: "create"; x0: number; t0: number; t1: number }
  | { kind: "mstart" | "mend"; moved: boolean }
  | { kind: "move" | "start" | "end"; id: string; x0: number; orig: LoopDef; moved: boolean };

const LANE = 18;

/** Bar ruler, loop lanes and the waveform, all on one time axis. */
export default function LoopTimeline(p: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [a, b] = p.view;
  const span = (b - a) * p.duration;
  const x2t = (clientX: number) => {
    const r = box.current!.getBoundingClientRect();
    return (a + ((clientX - r.left) / r.width) * (b - a)) * p.duration;
  };
  const pct = (t: number) => `${((t / p.duration - a) / (b - a)) * 100}%`;
  const snap = (t: number) => Math.max(0, Math.min(p.duration, snapTime(t, p.grid, p.beatsPerBar, p.snap)));

  // ruler ticks and grid lines: bars always (thinned out when crowded), beats and
  // the snap subdivision when there's room
  const ticks: { t: number; label?: string; major: boolean }[] = [];
  const lines: { t: number; kind: "bar" | "beat" | "sub" | "sub2" }[] = [];
  if (p.grid && p.duration > 0) {
    const beat = 60 / p.grid.bpm;
    const bar = beat * p.beatsPerBar;
    const width = box.current?.clientWidth ?? 900;
    const pxPerBar = (bar / span) * width;
    const pxPerBeat = pxPerBar / p.beatsPerBar;
    const every = pxPerBar > 40 ? 1 : pxPerBar > 20 ? 2 : pxPerBar > 10 ? 4 : pxPerBar > 5 ? 8 : 16;
    const subdiv = p.gridLines ?? (p.snap === "1/4" ? 4 : p.snap === "1/2" ? 2 : 1);
    const t0 = a * p.duration;
    const t1 = b * p.duration;
    const k0 = Math.floor((t0 - p.grid.offset) / bar);
    const k1 = Math.ceil((t1 - p.grid.offset) / bar);
    for (let k = k0; k <= k1; k++) {
      const t = p.grid.offset + k * bar;
      if (t >= t0 && t <= t1 && k % every === 0) {
        ticks.push({ t, label: `${k + 1}`, major: true });
        lines.push({ t, kind: "bar" });
      }
      if (pxPerBeat >= 7)
        for (let j = 0; j < p.beatsPerBar; j++) {
          for (let q = 0; q < subdiv; q++) {
            if (j === 0 && q === 0) continue;
            // halves of a beat (8ths in 4/4) are stronger than quarters (16ths);
            // each shows only when there's room, so zooming out hides them
            const half = subdiv % 2 === 0 && (q * 2) % subdiv === 0;
            if (q > 0 && (half ? pxPerBeat / 2 < 6 : pxPerBeat / subdiv < 5)) continue;
            const tb = t + (j + q / subdiv) * beat;
            if (tb < t0 || tb > t1) continue;
            if (q === 0) {
              ticks.push({ t: tb, major: false });
              lines.push({ t: tb, kind: "beat" });
            } else lines.push({ t: tb, kind: half ? "sub" : "sub2" });
          }
        }
    }
  }

  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const t = x2t(e.clientX);
    if (drag.kind === "create") {
      setDrag({ ...drag, t1: snap(t) });
      return;
    }
    if (drag.kind === "mstart" || drag.kind === "mend") {
      const v = p.snap === "off" ? t : snapTime(t, p.grid, 1, "beat"); // markers snap to beats
      if (drag.kind === "mstart") p.onBounds({ start: Math.max(0, Math.min(v, p.endT - 0.5)) }, true);
      else p.onBounds({ end: Math.min(p.duration, Math.max(v, p.startT + 0.5)) }, true);
      if (!drag.moved) setDrag({ ...drag, moved: true });
      return;
    }
    if (drag.kind !== "move" && drag.kind !== "start" && drag.kind !== "end") return;
    if (Math.abs(e.clientX - drag.x0) < 3 && !drag.moved) return;
    const o = drag.orig;
    const dt = t - x2t(drag.x0);
    let n: LoopDef;
    if (drag.kind === "move") {
      const len = o.end - o.start;
      const s = Math.max(0, Math.min(p.duration - len, snap(o.start + dt)));
      n = { ...o, start: s, end: s + len };
    } else if (drag.kind === "start") {
      n = { ...o, start: Math.min(snap(o.start + dt), o.end - 0.05) };
    } else {
      n = { ...o, end: Math.max(snap(o.end + dt), o.start + 0.05) };
    }
    setDrag({ ...drag, moved: true });
    p.onLoops(
      p.loops.map((l) => (l.id === o.id ? n : l)),
      true,
    );
  };

  const onPointerUp = (e: React.PointerEvent) => {
    if (!drag) return;
    if (drag.kind === "create") {
      const s = Math.min(drag.t0, drag.t1);
      const en = Math.max(drag.t0, drag.t1);
      if (en - s > 0.05) p.onCreate(s, en);
      else p.onSeek(x2t(e.clientX));
    } else if (drag.kind === "mstart" || drag.kind === "mend") {
      if (drag.moved) p.onBounds({}, false);
    } else if (drag.moved) p.onLoops(p.loops, false);
    setDrag(null);
  };

  // React's wheel listener is passive, so Ctrl+wheel (and touchpad pinch) would
  // zoom the whole window instead of the waveform: listen natively instead
  const wheelRef = useRef<(e: WheelEvent) => void>(() => {});
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const f = (e: WheelEvent) => wheelRef.current(e);
    el.addEventListener("wheel", f, { passive: false });
    return () => el.removeEventListener("wheel", f);
  }, []);
  const onWheel = (e: WheelEvent) => {
    const r = box.current!.getBoundingClientRect();
    const f = a + ((e.clientX - r.left) / r.width) * (b - a); // song fraction under the mouse
    if (e.ctrlKey || e.metaKey || !e.shiftKey) {
      if (!(e.ctrlKey || e.metaKey) && b - a >= 0.999) return; // plain scroll at full view: let the page scroll
      if (!(e.ctrlKey || e.metaKey)) {
        // pan
        const d = ((e.deltaY + e.deltaX) / r.width) * (b - a);
        const na = Math.max(0, Math.min(1 - (b - a), a + d));
        p.onView([na, na + (b - a)]);
        return;
      }
      e.preventDefault();
      const w = Math.max(1 / 128, Math.min(1, (b - a) * (e.deltaY > 0 ? 1.25 : 0.8)));
      let na = f - ((f - a) / (b - a)) * w;
      na = Math.max(0, Math.min(1 - w, na));
      p.onView([na, na + w]);
    }
  };
  wheelRef.current = onWheel;

  const lanes = p.showLoops ? Math.max(1, p.loops.length) : 0;

  return (
    <div className="timeline" ref={box} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={() => setDrag(null)}>
      <div
        className="ruler"
        onPointerDown={(e) => {
          (e.currentTarget.parentElement as HTMLDivElement).setPointerCapture(e.pointerId);
          const t = snap(x2t(e.clientX));
          setDrag({ kind: "create", x0: e.clientX, t0: t, t1: t });
        }}
      >
        {ticks.map((k, i) => (
          <div key={i} className={`tick ${k.major ? "major" : ""}`} style={{ left: pct(k.t) }}>
            {k.label && <span>{k.label}</span>}
          </div>
        ))}
        {(["mstart", "mend"] as const).map((k) => {
          const t = k === "mstart" ? p.startT : p.endT;
          if (t < a * p.duration - 0.01 || t > b * p.duration + 0.01) return null;
          return (
            <div
              key={k}
              className={`marker ${k} ${(k === "mstart" ? p.autoStart : p.autoEnd) ? "auto" : ""}`}
              style={{ left: pct(t) }}
              onPointerDown={(e) => {
                e.stopPropagation();
                (e.currentTarget.parentElement!.parentElement as HTMLDivElement).setPointerCapture(e.pointerId);
                setDrag({ kind: k, moved: false });
              }}
            >
              {k === "mstart" ? "⇤" : "⇥"}
            </div>
          );
        })}
        {drag?.kind === "create" && Math.abs(drag.t1 - drag.t0) > 0.01 && (
          <div className="creating" style={{ left: pct(Math.min(drag.t0, drag.t1)), width: `${(Math.abs(drag.t1 - drag.t0) / span) * 100}%` }} />
        )}
      </div>
      {p.showLoops && (
        <div className="lanes" style={{ height: lanes * LANE }}>
          {p.loops.map((l, i) => (
            <div
              key={l.id}
              className={`loop ${i === p.active ? "active" : ""}`}
              style={{ left: pct(l.start), width: `${((l.end - l.start) / span) * 100}%`, top: i * LANE, ["--loop" as string]: l.color }}
              onPointerDown={(e) => {
                e.stopPropagation();
                (e.currentTarget.parentElement!.parentElement as HTMLDivElement).setPointerCapture(e.pointerId);
                const r = e.currentTarget.getBoundingClientRect();
                const edge = Math.min(8, r.width / 4);
                const kind = e.clientX - r.left < edge ? "start" : r.right - e.clientX < edge ? "end" : "move";
                setDrag({ kind, id: l.id, x0: e.clientX, orig: l, moved: false });
              }}
              onDoubleClick={() => p.onSeek(l.start)}
              title={`${i + 1}${l.name ? ` ${l.name}` : ""}: ${barLabel(l.start, p.grid, p.beatsPerBar)} → ${barLabel(l.end, p.grid, p.beatsPerBar)}`}
            >
              <span className="h l" />
              <b>
                {i + 1}
                {l.name ? ` ${l.name}` : ""}
              </b>
              <span className="h r" />
            </div>
          ))}
        </div>
      )}
      <div className="wave-area">
        <div className="gridlines">
          {lines.map((l, i) => (
            <div key={i} className={`gl ${l.kind}`} style={{ left: pct(l.t) }} />
          ))}
        </div>
        <div className="outside" style={{ left: 0, width: `max(0%, ${pct(p.startT)})` }} />
        <div className="outside" style={{ left: pct(p.endT), right: 0 }} />
        <Waveform className="wave big" peaks={p.peaks} color="var(--accent)" position={p.duration ? p.position / p.duration : 0} view={p.view} onSeek={(f) => p.onSeek(f * p.duration)} />
        {p.showLoops &&
          p.loops.map((l, i) => (
            <div key={l.id} className={`loop-shade ${i === p.active ? "active" : ""}`} style={{ left: pct(l.start), width: `${((l.end - l.start) / span) * 100}%`, ["--loop" as string]: l.color }} />
          ))}
      </div>
    </div>
  );
}
