import { memo, useMemo, useRef, useState, type ReactNode } from "react";
import { stemColor, stemLabel, type ArrItem, type LoopDef, type Project } from "../api";
import { AUTO_DEFAULT, autoAt, autoKey, filterHz, type AutoParam } from "../audio/LivePlayer";
import type { Strings } from "../i18n";
import StemIcon from "./StemIcon";

type Pt = { u: number; v: number };
type Shape = "fadeIn" | "fadeOut" | "dropFirst" | "dropLast" | "duck" | "clear";
const TOP: Record<AutoParam, number> = { volume: 1.5, filter: 1, pan: 1 }; // top of a lane
const uid = () => Math.random().toString(36).slice(2, 10);
const drawn = (it: ArrItem | undefined) => !!it && Object.values(it.auto).some((p) => p.length);

/** what a value means, for the little label on a point */
function say(param: AutoParam, v: number, t: Strings): string {
  if (param === "volume") return `${Math.round(v * 100)} %`;
  if (param === "filter") {
    const hz = filterHz(v);
    return v >= 1 ? t.filterOpen : hz >= 1000 ? `${(hz / 1000).toFixed(1)} kHz` : `${Math.round(hz)} Hz`;
  }
  const p = Math.round((v - 0.5) * 200);
  return p === 0 ? t.panCentre : p < 0 ? `${t.panLeft} ${-p}` : `${t.panRight} ${p}`;
}

/** a ready-made line. bar = one bar as a part of the block; ms = 10 ms of it */
function shape(kind: Shape, bar: number, ms: number): Pt[] {
  const b = Math.min(bar, 0.5);
  if (kind === "fadeIn") return [{ u: 0, v: 0 }, { u: 1, v: 1 }];
  if (kind === "fadeOut") return [{ u: 0, v: 1 }, { u: 1, v: 0 }];
  if (kind === "dropFirst") return [{ u: 0, v: 0 }, { u: b - ms, v: 0 }, { u: b, v: 1 }];
  if (kind === "dropLast") return [{ u: 1 - b - ms, v: 1 }, { u: 1 - b, v: 0 }];
  if (kind === "duck") return [{ u: 0, v: 1 }, { u: b / 4, v: 0.35 }, { u: 1 - b / 4, v: 0.35 }, { u: 1, v: 1 }];
  return [];
}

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
  headBlock,
  playU,
  blockOnly,
  beats,
  beatsPerBar,
  picker,
  arrId,
  arrName,
  arrCount,
  onArrange,
  onSelect,
  onArrangement,
  onSections,
  onBlockOnly,
  onAsk,
  onExport,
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
  headBlock: number; // the block the playhead is in, also when stopped
  playU: number | null; // where the playhead is in that block (0…1)
  blockOnly: boolean;
  beats: (sec: LoopDef) => number; // beats in a section, for snapping points (0: none)
  beatsPerBar: number;
  picker: ReactNode; // the list of arrangements
  arrId: string;
  arrName: string;
  arrCount: number;
  onArrange: (what: { copy?: boolean; add?: boolean; rename?: string; remove?: boolean }, live?: boolean) => void;
  onSelect: (i: number) => void;
  onArrangement: (a: ArrItem[], live?: boolean) => void;
  onSections: (s: LoopDef[], live?: boolean) => void;
  onBlockOnly: (on: boolean) => void;
  onAsk: (message: string, action: string, run: () => void) => void;
  onExport: (() => void) | null; // null: the song is still loading
  newItem: (section: string) => ArrItem;
}) {
  const [dragOver, setDragOver] = useState<number | null>(null);
  const [param, setParam] = useState<AutoParam>("volume");
  const [whole, setWhole] = useState(false); // every block side by side
  const [renaming, setRenaming] = useState(false);
  const secOf = (it: ArrItem | undefined) => sections.find((s) => s.id === it?.section);
  const nameOf = (s: LoopDef | undefined) => (s ? s.name?.trim() || `${t.section} ${sections.indexOf(s) + 1}` : "?");
  const sel = arrangement[selected];
  const selSec = secOf(sel);

  const nameAt = (k: number) => `${k + 1}. ${nameOf(secOf(arrangement[k]))}`;
  // linked blocks share one automation: what changes in one changes in all
  const group = (it: ArrItem | undefined) => (it?.link ? arrangement.filter((x) => x.link === it.link) : []);
  const isLinked = (it: ArrItem | undefined) => group(it).length > 1;
  const linkNo = (it: ArrItem) => [...new Set(arrangement.filter(isLinked).map((x) => x.link))].indexOf(it.link) + 1;
  const withAutos = (changes: { k: number; auto: ArrItem["auto"] }[]) => {
    let a = arrangement;
    for (const { k, auto } of changes) {
      const link = arrangement[k].link;
      a = a.map((x, i) => (i === k || (link && x.link === link) ? { ...x, auto } : x));
    }
    return a;
  };
  const setItem = (patch: Partial<ArrItem>) => onArrangement(arrangement.map((x, k) => (k === selected ? { ...x, ...patch } : x)));
  const times = sel?.repeats ?? 1;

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
            {renaming ? (
              <input
                key={arrId}
                className="arr-name"
                autoFocus
                maxLength={24}
                defaultValue={arrName}
                aria-label={t.arrRename}
                onKeyDown={(e) => {
                  if (e.key === "Escape") e.currentTarget.value = arrName;
                  if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
                }}
                onBlur={(e) => {
                  setRenaming(false);
                  const v = e.target.value.trim();
                  if (v && v !== arrName) onArrange({ rename: v });
                }}
              />
            ) : (
              picker
            )}
            <button className="ghost small" onClick={() => setRenaming(true)} title={t.arrRename} aria-label={t.arrRename}>
              ✎
            </button>
            <button className="ghost small" onClick={() => (onArrange({ copy: true }), setRenaming(true))} title={t.arrCopyHelp}>
              ⧉ {t.arrCopy}
            </button>
            <button className="ghost small" onClick={() => (onArrange({ add: true }), setRenaming(true))} title={t.arrNewHelp}>
              + {t.arrNew}
            </button>
            {arrangement.length > 0 && (
              <button className="ghost small" disabled={!onExport} onClick={() => onExport?.()} title={t.arrExportHelp}>
                ⬇ {t.arrExport}
              </button>
            )}
            {arrCount > 1 && (
              <button className="ghost small" onClick={() => onAsk(t.confirmDeleteArr.replace("{name}", arrName), t.delete, () => onArrange({ remove: true }))} title={t.arrDelete} aria-label={t.arrDelete}>
                ✕
              </button>
            )}
          </div>
          <div className="muted small" style={{ marginTop: 6 }}>
            {t.arrangementHelp}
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
                  {(it.repeats ?? 1) !== 1 && <b className="times">{it.repeats! <= 0 ? "∞" : `×${it.repeats}`}</b>}
                  {drawn(it) && <span className="auto-mark" title={t.hasAutomation}>∿</span>}
                  {isLinked(it) && (
                    <span className="link-mark" title={t.linkedHelp}>
                      ⛓{linkNo(it)}
                    </span>
                  )}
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
          {sel && selSec && (
            <div className="row wrap block-opts">
              <b>{nameAt(selected)}</b>
              <span className="muted">{t.repeats}</span>
              <button className="icon" aria-label={t.fewer} title={t.fewer} disabled={times <= 1} onClick={() => setItem({ repeats: times - 1 })}>
                −
              </button>
              <b className="count">{times <= 0 ? "∞" : `×${times}`}</b>
              <button className="icon" aria-label={t.more} title={t.more} disabled={times <= 0 || times >= 99} onClick={() => setItem({ repeats: times + 1 })}>
                +
              </button>
              <button className={times <= 0 ? "on" : ""} aria-pressed={times <= 0} title={t.holdHelp} onClick={() => setItem({ repeats: times <= 0 ? 1 : 0 })}>
                ∞ {t.hold}
              </button>
              {times <= 0 && <span className="muted small">{t.holdHint}</span>}
            </div>
          )}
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
              <div className="seg" role="group">
                {(["volume", "filter", "pan"] as AutoParam[]).map((p) => {
                  const used = arrangement.some((x) => Object.entries(x.auto).some(([k, pts]) => pts.length && (p === "volume" ? !k.includes(":") : k.endsWith(`:${p}`))));
                  return (
                    <button key={p} className={param === p ? "on" : ""} aria-pressed={param === p} onClick={() => setParam(p)} title={p === "filter" ? t.filterHelp : undefined}>
                      {p === "volume" ? t.volume : p === "filter" ? t.filter : t.pan}
                      {used ? " ∿" : ""}
                    </button>
                  );
                })}
              </div>
              <button className={whole ? "on" : ""} onClick={() => setWhole(!whole)} title={t.wholeHelp} aria-pressed={whole}>
                ↔ {t.whole}
              </button>
              <button className={blockOnly ? "on" : ""} onClick={() => onBlockOnly(!blockOnly)} title={t.blockOnlyHelp} aria-pressed={blockOnly}>
                ⟲ {t.blockOnly}
              </button>
            </>
          ) : (
            <span className="muted">{t.automationPick}</span>
          )}
        </div>
        {sel && selSec && (
          <>
            <div className="row wrap" style={{ gap: 8, marginTop: 8 }}>
              <span className="pill" style={{ ["--loop" as string]: selSec.color }}>
                {nameAt(selected)}
              </span>
              {isLinked(sel) && (
                <>
                  <span className="link-mark" title={t.linkedHelp}>
                    ⛓ {t.linkedWith.replace("{names}", arrangement.map((x, k) => (k !== selected && x.link === sel.link ? nameAt(k) : "")).filter(Boolean).join(", "))}
                  </span>
                  <button onClick={() => setItem({ link: undefined })} title={t.makeUniqueHelp}>
                    {t.makeUnique}
                  </button>
                </>
              )}
              <div className="spacer" />
              {arrangement.length > 1 && (
                <>
                  <select
                    value=""
                    aria-label={t.copyAutomation}
                    title={t.copyHelp}
                    onChange={(e) => {
                      const from = arrangement[+e.target.value];
                      if (from) onArrangement(withAutos([{ k: selected, auto: JSON.parse(JSON.stringify(from.auto)) }])); // a copy: later edits stay separate
                    }}
                  >
                    <option value="">{t.copyAutomation}…</option>
                    {arrangement.map((x, k) =>
                      k === selected ? null : (
                        <option key={x.id} value={k}>
                          {nameAt(k)}
                          {drawn(x) ? " ∿" : ""}
                        </option>
                      ),
                    )}
                  </select>
                  <select
                    value=""
                    aria-label={t.linkTo}
                    title={t.linkHelp}
                    onChange={(e) => {
                      const n = +e.target.value;
                      const from = arrangement[n];
                      if (!from) return;
                      const link = from.link ?? uid();
                      onArrangement(arrangement.map((x, k) => (k === selected ? { ...x, link, auto: from.auto } : k === n ? { ...x, link } : x)));
                    }}
                  >
                    <option value="">⛓ {t.linkTo}…</option>
                    {arrangement.map((x, k) =>
                      k === selected || (sel.link && x.link === sel.link) ? null : (
                        <option key={x.id} value={k}>
                          {nameAt(k)}
                          {drawn(x) ? " ∿" : ""}
                        </option>
                      ),
                    )}
                  </select>
                </>
              )}
              <button
                className="ghost"
                disabled={!drawn(sel)}
                onClick={() => onAsk((isLinked(sel) ? t.confirmClearLinked : t.confirmClearAutomation).replace("{name}", nameAt(selected)), t.clear, () => onArrangement(withAutos([{ k: selected, auto: {} }])))}
              >
                ↺ {t.clear}
              </button>
            </div>
            <div className="muted small" style={{ margin: "6px 0 8px" }}>
              {param === "volume" ? t.automationHelp : param === "filter" ? t.filterHelp : t.panHelp} {t.lineHelp}
            </div>
            <div className="lanes">
              {whole && (
                <div className="lane-row lane-heads">
                  <div className="lane-label" />
                  <div className="lane-names">
                    {arrangement.map((x, k) => {
                      const sec = secOf(x);
                      if (!sec) return null;
                      return (
                        <button key={x.id} className={k === selected ? "sel" : ""} style={{ ["--loop" as string]: sec.color, flex: `${sec.end - sec.start} 0 ${WHOLE_MIN}px` }} onClick={() => onSelect(k)}>
                          {nameAt(k)}
                          {(x.repeats ?? 1) !== 1 ? ` ${x.repeats! <= 0 ? "∞" : `×${x.repeats}`}` : ""}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              {stems.map((st) => {
                const key = autoKey(st, param);
                const segs: Seg[] = (whole ? arrangement.map((_, k) => k) : [selected]).flatMap((k) => {
                  const sec = secOf(arrangement[k]);
                  return sec ? [{ k, points: arrangement[k].auto[key] ?? [], start: sec.start, end: sec.end, steps: beats(sec) * 4 }] : [];
                });
                const at = segs.findIndex((g) => g.k === headBlock);
                const selBeats = beats(selSec);
                return (
                  <Lane
                    key={st}
                    t={t}
                    label={stemLabel(project, st, t)}
                    icon={<StemIcon project={project} id={st} size={16} />}
                    color={stemColor(project, st)}
                    param={param}
                    segs={segs}
                    peaks={peaks?.[st]}
                    duration={duration}
                    head={at >= 0 && playU != null ? { i: at, u: playU } : null}
                    onShape={(kind) =>
                      onArrangement(
                        withAutos([{ k: selected, auto: { ...sel.auto, [key]: shape(kind, selBeats > 0 ? beatsPerBar / selBeats : 0.25, 0.01 / Math.max(0.1, selSec.end - selSec.start)) } }]),
                      )
                    }
                    onChange={(changes, live) => onArrangement(withAutos(changes.map(({ k, points }) => ({ k, auto: { ...arrangement[k].auto, [key]: points } }))), live)}
                  />
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

const WHOLE_MIN = 90; // px: a block is never narrower than this in the whole-song view

interface Seg {
  k: number; // the block's number in the arrangement
  points: Pt[];
  start: number; // song seconds
  end: number;
  steps: number; // 16ths in it, for snapping (0: none)
}

/** a stem's waveform behind its line; drawn once, not on every frame */
const Wave = memo(function Wave({ peaks, start, end, duration }: { peaks: number[] | undefined; start: number; end: number; duration: number }) {
  const d = useMemo(() => {
    if (!peaks || !duration) return "";
    const a = Math.max(0, Math.floor((start / duration) * peaks.length));
    const b = Math.min(peaks.length, Math.ceil((end / duration) * peaks.length));
    const n = Math.min(400, b - a);
    if (n < 2) return "";
    let out = "M0,100 ";
    for (let i = 0; i < n; i++) {
      let m = 0;
      for (let k = a + Math.floor((i * (b - a)) / n); k < a + Math.floor(((i + 1) * (b - a)) / n); k++) m = Math.max(m, peaks[k]);
      out += `L${((i / (n - 1)) * 1000).toFixed(0)},${(100 - Math.min(1, m) * 60).toFixed(1)} `;
    }
    return out + "L1000,100 Z";
  }, [peaks, start, end, duration]);
  return d ? <path d={d} className="lane-wave" /> : null;
});

/** One stem's line across a block, or across every block of the arrangement.
 *  Click: a new point (then drag it). Double- or right-click a point: remove it.
 *  Shift+drag: a straight line, also across blocks. Points snap to 16ths (Alt: free). */
function Lane({
  t,
  label,
  icon,
  color,
  param,
  segs,
  peaks,
  duration,
  head,
  onShape,
  onChange,
}: {
  t: Strings;
  label: string;
  icon: ReactNode;
  color: string;
  param: AutoParam;
  segs: Seg[];
  peaks: number[] | undefined;
  duration: number;
  head: { i: number; u: number } | null;
  onShape: (kind: Shape) => void;
  onChange: (changes: { k: number; points: Pt[] }[], live?: boolean) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<string | null>(null);
  const drag = useRef<
    | { kind: "point"; s: number; i: number; moved: boolean }
    | { kind: "line"; from: { s: number; p: Pt }; before: Seg[]; changes: { k: number; points: Pt[] }[] }
    | null
  >(null);
  const addedAt = useRef(0); // when the last point was added: the 2nd click of a double-click must not remove it
  const top = TOP[param];
  const y = (v: number) => (1 - v / top) * 100;
  const sorted = (p: Pt[]) => [...p].sort((a, b) => a.u - b.u);

  /** the block under the pointer (or block `s`, clamped to it) and the point there */
  const spot = (e: { clientX: number; clientY: number; altKey: boolean }, only?: number): { s: number; p: Pt } => {
    const els = [...box.current!.querySelectorAll<HTMLElement>(".lane-seg")];
    let s = only ?? els.findIndex((el) => e.clientX < el.getBoundingClientRect().right);
    if (s < 0) s = els.length - 1;
    const r = els[s].getBoundingClientRect();
    let u = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const { steps } = segs[s];
    if (steps > 0 && !e.altKey) u = Math.round(u * steps) / steps;
    let v = Math.min(top, Math.max(0, (1 - (e.clientY - r.top) / r.height) * top));
    if (Math.abs(v - AUTO_DEFAULT[param]) < 0.04) v = AUTO_DEFAULT[param]; // easy to put back
    return { s, p: { u, v: Math.round(v * 100) / 100 } };
  };
  /** the number of the point under the pointer in block `s`, or -1 */
  const hit = (e: { clientX: number; clientY: number }, s: number): number => {
    const r = box.current!.querySelectorAll<HTMLElement>(".lane-seg")[s].getBoundingClientRect();
    let best = -1;
    let d0 = 11;
    segs[s].points.forEach((p, i) => {
      const d = Math.hypot(r.left + p.u * r.width - e.clientX, r.top + (y(p.v) / 100) * r.height - e.clientY);
      if (d < d0) [best, d0] = [i, d];
    });
    return best;
  };
  /** the nearest point within reach, in this block or (at a join) the ones beside it */
  const find = (e: { clientX: number; clientY: number; altKey: boolean }): { s: number; i: number } | null => {
    const { s } = spot(e);
    for (const q of [s, s - 1, s + 1]) {
      const i = segs[q] ? hit(e, q) : -1;
      if (i >= 0) return { s: q, i };
    }
    return null;
  };
  const remove = (e: React.MouseEvent) => {
    const f = find(e);
    if (f) onChange([{ k: segs[f.s].k, points: segs[f.s].points.filter((_, k) => k !== f.i) }]);
  };

  /** a straight line from one spot to another, through every block between them */
  const line = (before: Seg[], from: { s: number; p: Pt }, to: { s: number; p: Pt }) => {
    const [a, b] = from.s < to.s || (from.s === to.s && from.p.u <= to.p.u) ? [from, to] : [to, from];
    const len = (g: Seg) => g.end - g.start;
    const x = (s: number, u: number) => before.slice(0, s).reduce((n, g) => n + len(g), 0) + u * len(before[s]);
    const xa = x(a.s, a.p.u);
    const xb = x(b.s, b.p.u);
    if (xb - xa < 1e-6) return [];
    const out: { k: number; points: Pt[] }[] = [];
    for (let s = a.s; s <= b.s; s++) {
      const u0 = s === a.s ? a.p.u : 0;
      const u1 = s === b.s ? b.p.u : 1;
      if (u1 - u0 < 1e-6) continue;
      const v = (u: number) => Math.round((a.p.v + ((b.p.v - a.p.v) * (x(s, u) - xa)) / (xb - xa)) * 1000) / 1000;
      out.push({ k: before[s].k, points: sorted([...before[s].points.filter((p) => p.u < u0 - 1e-6 || p.u > u1 + 1e-6), { u: u0, v: v(u0) }, { u: u1, v: v(u1) }]) });
    }
    return out;
  };

  const end = () => {
    const d = drag.current;
    drag.current = null;
    setHover(null);
    if (!d) return;
    // one undo step for the whole gesture
    if (d.kind === "line") d.changes.length && onChange(d.changes);
    else if (d.moved) onChange([{ k: segs[d.s].k, points: segs[d.s].points }]);
  };

  return (
    <div className="lane-row" style={{ ["--stem-color" as string]: color }}>
      <div className="lane-label">
        {icon}
        <span className="nm" title={label}>
          {label}
        </span>
        <select value="" aria-label={`${t.shapes}: ${label}`} title={t.shapesHelp} onChange={(e) => e.target.value && onShape(e.target.value as Shape)}>
          <option value="">◢</option>
          {param !== "pan" && (
            <>
              <option value="fadeIn">{param === "filter" ? t.shapeOpen : t.shapeFadeIn}</option>
              <option value="fadeOut">{param === "filter" ? t.shapeClose : t.shapeFadeOut}</option>
              {param === "volume" && (
                <>
                  <option value="dropFirst">{t.shapeDropFirst}</option>
                  <option value="dropLast">{t.shapeDropLast}</option>
                  <option value="duck">{t.shapeDuck}</option>
                </>
              )}
            </>
          )}
          <option value="clear">↺ {t.clear}</option>
        </select>
      </div>
      <div
        className="lane"
        ref={box}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          box.current!.setPointerCapture(e.pointerId);
          if (e.shiftKey) {
            drag.current = { kind: "line", from: spot(e), before: segs, changes: [] };
            return;
          }
          const f = find(e);
          if (f) {
            drag.current = { kind: "point", ...f, moved: false };
            return;
          }
          // a new point, which can be dragged at once
          const { s, p } = spot(e);
          const next = sorted([...segs[s].points.filter((q) => Math.abs(q.u - p.u) > 1e-6), p]);
          drag.current = { kind: "point", s, i: next.indexOf(p), moved: true };
          addedAt.current = performance.now();
          setHover(say(param, p.v, t));
          onChange([{ k: segs[s].k, points: next }], true);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          if (d.kind === "line") {
            const to = spot(e);
            const c = line(d.before, d.from, to);
            // blocks the line no longer reaches go back to how they were
            const back = d.changes.filter((x) => !c.some((q) => q.k === x.k)).map((x) => ({ k: x.k, points: d.before.find((g) => g.k === x.k)!.points }));
            d.changes = c;
            setHover(`${say(param, d.from.p.v, t)} → ${say(param, to.p.v, t)}`);
            if (c.length || back.length) onChange([...back, ...c], true);
            return;
          }
          const { p } = spot(e, d.s); // a point stays in its own block
          const pts = segs[d.s].points;
          if (!pts[d.i] || (pts[d.i].u === p.u && pts[d.i].v === p.v)) return;
          d.moved = true;
          const next = sorted(pts.map((q, k) => (k === d.i ? p : q)));
          d.i = next.indexOf(p);
          setHover(say(param, p.v, t));
          onChange([{ k: segs[d.s].k, points: next }], true);
        }}
        onPointerUp={end}
        onPointerCancel={end}
        onDoubleClick={(e) => performance.now() - addedAt.current > 600 && remove(e)}
        onContextMenu={(e) => {
          e.preventDefault();
          remove(e);
        }}
      >
        {segs.map((g, s) => {
          const full = g.points.length ? [{ u: 0, v: autoAt(g.points, 0) }, ...g.points, { u: 1, v: autoAt(g.points, 1) }] : [];
          return (
            <div key={g.k} className="lane-seg" style={{ flex: `${g.end - g.start} 0 ${segs.length > 1 ? WHOLE_MIN : 0}px` }}>
              <svg viewBox="0 0 1000 100" preserveAspectRatio="none">
                <Wave peaks={peaks} start={g.start} end={g.end} duration={duration} />
                <line x1="0" x2="1000" y1={y(AUTO_DEFAULT[param])} y2={y(AUTO_DEFAULT[param])} className="lane-100" />
                {full.length ? (
                  <polyline points={full.map((p) => `${p.u * 1000},${y(p.v)}`).join(" ")} className="lane-line" />
                ) : (
                  <line x1="0" x2="1000" y1={y(AUTO_DEFAULT[param])} y2={y(AUTO_DEFAULT[param])} className="lane-line flat" />
                )}
                {head && head.i === s && head.u >= 0 && head.u <= 1 && <line x1={head.u * 1000} x2={head.u * 1000} y1="0" y2="100" className="lane-head" />}
              </svg>
              {g.points.map((p, i) => (
                <span key={i} className="lane-pt" style={{ left: `${p.u * 100}%`, top: `${y(p.v)}%` }} title={say(param, p.v, t)} />
              ))}
            </div>
          );
        })}
        {hover && <span className="lane-value">{hover}</span>}
      </div>
    </div>
  );
}
