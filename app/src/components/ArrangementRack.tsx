import { useRef, useState } from "react";
import { stemColor, stemLabel, type ArrItem, type LoopDef, type Project } from "../api";
import { autoAt } from "../audio/LivePlayer";
import type { Strings } from "../i18n";

type Pt = { u: number; v: number };
const VMAX = 1.5; // top of a lane = 150 %

/**
 * Advanced mode: the arrangement rack (sections in the order they play, each use
 * its own block) and, under it, the automation rack of the selected block (one
 * volume line per stem, drawn across the block).
 */
export default function ArrangementRack({
  t,
  project,
  stems,
  peaks,
  duration,
  sections,
  arrangement,
  selected,
  playingBlock,
  playU,
  blockOnly,
  beats,
  onSelect,
  onArrangement,
  onSections,
  onBlockOnly,
  onAsk,
  newItem,
}: {
  t: Strings;
  project: Project | undefined;
  stems: string[];
  peaks: Record<string, number[]> | undefined;
  duration: number;
  sections: LoopDef[];
  arrangement: ArrItem[];
  selected: number;
  playingBlock: number; // -1 when stopped
  playU: number | null; // where the playhead is in the selected block (0…1)
  blockOnly: boolean;
  beats: (sec: LoopDef) => number; // beats in a section, for snapping points (0: none)
  onSelect: (i: number) => void;
  onArrangement: (a: ArrItem[], live?: boolean) => void;
  onSections: (s: LoopDef[], live?: boolean) => void;
  onBlockOnly: (on: boolean) => void;
  onAsk: (message: string, action: string, run: () => void) => void;
  newItem: (section: string) => ArrItem;
}) {
  const [dragOver, setDragOver] = useState<number | null>(null);
  const secOf = (it: ArrItem | undefined) => sections.find((s) => s.id === it?.section);
  const nameOf = (s: LoopDef | undefined) => (s ? s.name?.trim() || `${t.section} ${sections.indexOf(s) + 1}` : "?");
  const sel = arrangement[selected];
  const selSec = secOf(sel);

  // ---- arrangement row ----
  const dropAt = (i: number, data: DataTransfer) => {
    setDragOver(null);
    const sec = data.getData("text/x-section");
    const from = data.getData("text/x-block");
    const a = [...arrangement];
    if (sec) {
      a.splice(i, 0, newItem(sec));
      onArrangement(a);
      onSelect(i);
    } else if (from !== "") {
      const f = +from;
      if (isNaN(f) || f === i || f === i - 1) return;
      const [m] = a.splice(f, 1);
      const to = f < i ? i - 1 : i;
      a.splice(to, 0, m);
      onArrangement(a);
      onSelect(to);
    }
  };

  return (
    <div className="arr-rack">
      <div className="arr-top">
        <div className="card arr-main">
          <div className="row">
            <h2 style={{ margin: 0 }}>{t.arrangement}</h2>
            <span className="muted">{t.arrangementHelp}</span>
          </div>
          <div
            className={`arr-row ${dragOver === arrangement.length ? "over" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              if (e.target === e.currentTarget) setDragOver(arrangement.length);
            }}
            onDragLeave={(e) => e.target === e.currentTarget && setDragOver(null)}
            onDrop={(e) => {
              e.preventDefault();
              if (e.target === e.currentTarget) dropAt(arrangement.length, e.dataTransfer);
            }}
          >
            {arrangement.length === 0 && <div className="muted arr-empty">{t.arrangementEmpty}</div>}
            {arrangement.map((it, i) => {
              const s = secOf(it);
              return (
                <div
                  key={it.id}
                  className={`arr-block ${i === selected ? "sel" : ""} ${i === playingBlock ? "playing" : ""} ${dragOver === i ? "over" : ""}`}
                  style={{ ["--loop" as string]: s?.color ?? "#888" }}
                  draggable
                  onDragStart={(e) => e.dataTransfer.setData("text/x-block", String(i))}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOver(i);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    dropAt(i, e.dataTransfer);
                  }}
                  onClick={() => onSelect(i)}
                  title={t.blockHelp}
                >
                  <span className="n">{i + 1}</span>
                  <b>{nameOf(s)}</b>
                  {Object.values(it.auto).some((p) => p.length) && <span className="auto-mark" title={t.hasAutomation}>∿</span>}
                  <button
                    className="icon ghost rm"
                    aria-label={t.remove}
                    title={t.remove}
                    onClick={(e) => {
                      e.stopPropagation();
                      onAsk(t.confirmRemoveBlock.replace("{name}", `${i + 1}. ${nameOf(s)}`), t.remove, () => {
                        onArrangement(arrangement.filter((_, k) => k !== i));
                        if (selected >= arrangement.length - 1) onSelect(Math.max(0, arrangement.length - 2));
                      });
                    }}
                  >
                    ✕
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        <div className="card arr-sections">
          <h2 style={{ margin: 0 }}>{t.sections}</h2>
          {sections.length === 0 && <div className="muted">{t.noSections}</div>}
          {sections.map((s, si) => (
            <div key={s.id} className="arr-sec" style={{ ["--loop" as string]: s.color }} draggable onDragStart={(e) => e.dataTransfer.setData("text/x-section", s.id)} title={t.sectionDragHelp}>
              <span className="grip">⋮⋮</span>
              <input
                value={s.name ?? ""}
                placeholder={`${t.section} ${si + 1}`}
                maxLength={24}
                aria-label={t.loopName}
                onChange={(e) => onSections(sections.map((x) => (x.id === s.id ? { ...x, name: e.target.value } : x)), true)}
                onBlur={() => onSections(sections)}
                onKeyDown={(e) => (e.key === "Enter" || e.key === "Escape") && e.currentTarget.blur()}
              />
              <button
                className="icon"
                title={t.addToArrangement}
                aria-label={t.addToArrangement}
                onClick={() => {
                  onArrangement([...arrangement, newItem(s.id)]);
                  onSelect(arrangement.length);
                }}
              >
                +
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="card auto-rack">
        <div className="row wrap" style={{ gap: 8 }}>
          <h2 style={{ margin: 0 }}>{t.automation}</h2>
          {sel && selSec ? (
            <>
              <span className="pill" style={{ ["--loop" as string]: selSec.color }}>
                {selected + 1}. {nameOf(selSec)}
              </span>
              <button className={blockOnly ? "on" : ""} onClick={() => onBlockOnly(!blockOnly)} title={t.blockOnlyHelp} aria-pressed={blockOnly}>
                ⟲ {t.blockOnly}
              </button>
              <div className="spacer" />
              {arrangement.length > 1 && (
                <select
                  value=""
                  aria-label={t.copyAutomation}
                  onChange={(e) => {
                    const from = arrangement[+e.target.value];
                    if (!from) return;
                    const copy = JSON.parse(JSON.stringify(from.auto)) as ArrItem["auto"]; // a copy: later edits stay separate
                    onArrangement(arrangement.map((x, k) => (k === selected ? { ...x, auto: copy } : x)));
                  }}
                >
                  <option value="">{t.copyAutomation}…</option>
                  {arrangement.map((x, k) =>
                    k === selected ? null : (
                      <option key={x.id} value={k}>
                        {k + 1}. {nameOf(secOf(x))}
                        {Object.values(x.auto).some((p) => p.length) ? " ∿" : ""}
                      </option>
                    ),
                  )}
                </select>
              )}
              <button
                className="ghost"
                disabled={!Object.values(sel.auto).some((p) => p.length)}
                onClick={() => onAsk(t.confirmClearAutomation.replace("{name}", `${selected + 1}. ${nameOf(selSec)}`), t.clear, () => onArrangement(arrangement.map((x, k) => (k === selected ? { ...x, auto: {} } : x))))}
              >
                ↺ {t.clear}
              </button>
            </>
          ) : (
            <span className="muted">{t.automationPick}</span>
          )}
        </div>
        {sel && selSec && (
          <>
            <div className="muted small" style={{ margin: "6px 0 8px" }}>
              {t.automationHelp}
            </div>
            {stems.map((st) => (
              <Lane
                key={st}
                label={stemLabel(project, st, t)}
                color={stemColor(project, st)}
                points={sel.auto[st] ?? []}
                peaks={slicePeaks(peaks?.[st], selSec, duration)}
                playU={playU}
                steps={beats(selSec) * 4}
                onChange={(pts, live) => onArrangement(arrangement.map((x, k) => (k === selected ? { ...x, auto: { ...x.auto, [st]: pts } } : x)), live)}
              />
            ))}
          </>
        )}
      </div>
    </div>
  );
}

function slicePeaks(pk: number[] | undefined, sec: LoopDef, duration: number): number[] {
  if (!pk || !duration) return [];
  const a = Math.floor((sec.start / duration) * pk.length);
  const b = Math.ceil((sec.end / duration) * pk.length);
  return pk.slice(Math.max(0, a), Math.min(pk.length, b));
}

/** One stem's volume line across the block: click to add a point, drag to move it,
 *  double-click a point to remove it. Points snap to 16ths (hold Alt for free). */
function Lane({
  label,
  color,
  points,
  peaks,
  playU,
  steps,
  onChange,
}: {
  label: string;
  color: string;
  points: Pt[];
  peaks: number[];
  playU: number | null;
  steps: number;
  onChange: (pts: Pt[], live?: boolean) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ i: number; moved: boolean } | null>(null);
  const toPt = (e: React.PointerEvent | React.MouseEvent, free: boolean): Pt => {
    const r = box.current!.getBoundingClientRect();
    let u = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    if (steps > 0 && !free) u = Math.round(u * steps) / steps;
    let v = Math.min(VMAX, Math.max(0, (1 - (e.clientY - r.top) / r.height) * VMAX));
    if (Math.abs(v - 1) < 0.04) v = 1; // easy to put back to 100 %
    return { u, v: Math.round(v * 100) / 100 };
  };
  const sorted = (p: Pt[]) => [...p].sort((a, b) => a.u - b.u);
  const y = (v: number) => (1 - v / VMAX) * 100;
  const line = points.length ? [{ u: 0, v: autoAt(points, 0) }, ...points, { u: 1, v: autoAt(points, 1) }] : [];
  const n = peaks.length;
  const wave =
    n > 1
      ? `M0,100 ` + peaks.map((p, i) => `L${((i / (n - 1)) * 1000).toFixed(1)},${(100 - Math.min(1, p) * 60).toFixed(1)}`).join(" ") + " L1000,100 Z"
      : "";
  return (
    <div className="lane-row" style={{ ["--stem-color" as string]: color }}>
      <div className="lane-label">
        <span className="dot" />
        {label}
      </div>
      <div
        className="lane"
        ref={box}
        onPointerDown={(e) => {
          if ((e.target as Element).tagName === "circle") return;
          // a new point, which is then dragged
          const p = toPt(e, e.altKey);
          const near = points.findIndex((q) => Math.abs(q.u - p.u) < 0.012);
          if (near >= 0) {
            // on top of a point already there (e.g. the 2nd click of a double-click): grab it instead
            drag.current = { i: near, moved: false };
            box.current!.setPointerCapture(e.pointerId);
            return;
          }
          const next = sorted([...points, p]);
          drag.current = { i: next.indexOf(p), moved: false };
          box.current!.setPointerCapture(e.pointerId);
          onChange(next, true);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          d.moved = true;
          const p = toPt(e, e.altKey);
          const next = points.map((q, k) => (k === d.i ? p : q));
          const s = sorted(next);
          d.i = s.indexOf(p);
          onChange(s, true);
        }}
        onPointerUp={() => {
          if (!drag.current) return;
          drag.current = null;
          onChange(points); // one undo step
        }}
      >
        <svg viewBox="0 0 1000 100" preserveAspectRatio="none">
          {wave && <path d={wave} className="lane-wave" />}
          <line x1="0" x2="1000" y1={y(1)} y2={y(1)} className="lane-100" />
          {line.length ? (
            <polyline points={line.map((p) => `${p.u * 1000},${y(p.v)}`).join(" ")} className="lane-line" />
          ) : (
            <line x1="0" x2="1000" y1={y(1)} y2={y(1)} className="lane-line flat" />
          )}
          {playU != null && playU >= 0 && playU <= 1 && <line x1={playU * 1000} x2={playU * 1000} y1="0" y2="100" className="lane-head" />}
        </svg>
        {points.map((p, i) => (
          <span
            key={i}
            className="lane-pt"
            style={{ left: `${p.u * 100}%`, top: `${y(p.v)}%` }}
            title={`${Math.round(p.v * 100)} %`}
            onPointerDown={(e) => {
              e.stopPropagation();
              drag.current = { i, moved: false };
              box.current!.setPointerCapture(e.pointerId);
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              onChange(points.filter((_, k) => k !== i));
            }}
          />
        ))}
      </div>
    </div>
  );
}
