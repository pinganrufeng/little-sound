import { useEffect, useRef, useState } from "react";
import type { Strings } from "../i18n";

const MIN = 40;
const MAX = 240;
const clamp = (v: number) => Math.round(Math.min(MAX, Math.max(MIN, v)) * 10) / 10;
export const fmtBpm = (b: number) => b.toFixed(1);

/** FL Studio-style tempo display: drag up/down or scroll to change it (hold Shift for
 * 0.1 BPM steps), double-click to type a value. `onCommit` fires once the change settles. */
export default function TempoBox({
  value,
  original,
  disabled,
  busy,
  onChange,
  onCommit,
  t,
}: {
  value: number;
  original: number;
  disabled?: boolean;
  busy?: boolean;
  onChange: (v: number) => void;
  onCommit: (v: number) => void;
  t: Strings;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const drag = useRef<{ y: number; start: number; moved: boolean } | null>(null);
  const timer = useRef<number | null>(null);
  const latest = useRef(value);
  if (!drag.current) latest.current = value;

  const commitSoon = (v: number, ms = 450) => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => onCommit(v), ms);
  };
  useEffect(() => () => void (timer.current && window.clearTimeout(timer.current)), []);

  const set = (v: number, commitMs?: number) => {
    const c = clamp(v);
    latest.current = c; // the pointer-up commit must see this before React re-renders
    onChange(c);
    if (commitMs !== undefined) commitSoon(c, commitMs);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (disabled || editing) return;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { y: e.clientY, start: value, moved: false };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dy = d.y - e.clientY;
    if (Math.abs(dy) > 2) d.moved = true;
    set(d.start + (e.shiftKey ? dy * 0.1 : Math.round(dy / 3)));
  };
  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.moved) commitSoon(latest.current, 150);
  };

  const changed = Math.abs(value - original) > 1e-6;
  return (
    <div className={`tempo ${disabled ? "disabled" : ""}`} title={t.tempoHelp}>
      {editing ? (
        <input
          className="tempo-lcd"
          autoFocus
          value={text}
          inputMode="decimal"
          onChange={(e) => setText(e.target.value)}
          onBlur={() => setEditing(false)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              const v = parseFloat(text.replace(",", "."));
              if (!Number.isNaN(v)) set(v, 0);
              setEditing(false);
            }
            if (e.key === "Escape") setEditing(false);
          }}
        />
      ) : (
        <div
          className="tempo-lcd"
          role="spinbutton"
          aria-label={t.tempo}
          aria-valuenow={value}
          aria-valuemin={MIN}
          aria-valuemax={MAX}
          tabIndex={disabled ? -1 : 0}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onDoubleClick={() => {
            if (disabled) return;
            setText(fmtBpm(value));
            setEditing(true);
          }}
          onWheel={(e) => {
            if (disabled) return;
            set(value + (e.deltaY < 0 ? 1 : -1) * (e.shiftKey ? 0.1 : 1), 450);
          }}
          onKeyDown={(e) => {
            if (disabled) return;
            const step = e.shiftKey ? 0.1 : 1;
            if (e.key === "ArrowUp") (e.preventDefault(), set(value + step, 450));
            if (e.key === "ArrowDown") (e.preventDefault(), set(value - step, 450));
            if (e.key === "Enter") (setText(fmtBpm(value)), setEditing(true));
          }}
        >
          {fmtBpm(value)}
        </div>
      )}
      <span className="tempo-unit">{busy ? "…" : "BPM"}</span>
      {changed && !disabled && (
        <button className="ghost tempo-reset" title={t.tempoReset} aria-label={t.tempoReset} onClick={() => set(original, 0)}>
          ↺
        </button>
      )}
    </div>
  );
}
