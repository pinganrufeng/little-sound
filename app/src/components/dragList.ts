/**
 * Drag things around inside the window: songs in a set, sections into an arrangement.
 *
 * Not HTML's own `draggable`: on Windows the desktop shell takes every such drag for itself, because
 * the window accepts dropped files. It works in a browser and does nothing in the installed app.
 */
export interface DragList {
  /** where it can be dropped */
  list: () => HTMLElement | null;
  /** the things in it: direct children that match this */
  items: string;
  /** they lie next to each other and wrap, instead of one under the other */
  wraps?: boolean;
  /** the place it would go to now: before item n, or null outside the list */
  over: (gap: number | null) => void;
  drop: (gap: number) => void;
}

const FAR = 5; // px before a press becomes a drag, so a click stays a click
const NEAR = 40; // px around the list that still count, and from its edge where it starts to scroll

export function startDrag(e: React.PointerEvent<HTMLElement>, d: DragList) {
  if (e.button !== 0) return;
  const from = e.target as HTMLElement;
  // buttons keep their own job, and in a name you are typing the mouse selects text
  if (from.closest("button") || (from instanceof HTMLInputElement && from === document.activeElement)) return;
  const el = e.currentTarget;
  const box = el.getBoundingClientRect();
  const start = { x: e.clientX, y: e.clientY };
  const at = { ...start };
  let ghost: HTMLElement | null = null;
  let gap: number | null = null;
  let raf = 0;

  const find = (): number | null => {
    const list = d.list();
    if (!list) return null;
    const r = list.getBoundingClientRect();
    if (at.x < r.left - NEAR || at.x > r.right + NEAR || at.y < r.top - NEAR || at.y > r.bottom + NEAR) return null;
    const all = [...list.children].filter((c) => c.matches(d.items)).map((c) => c.getBoundingClientRect());
    const n = all.findIndex((b) => (d.wraps ? at.y < b.top || (at.y <= b.bottom && at.x < b.left + b.width / 2) : at.y < b.top + b.height / 2));
    return n < 0 ? all.length : n;
  };
  const show = () => {
    const g = find();
    if (g !== gap) d.over((gap = g));
    // it hangs a little under the mouse, so you can see the line where it will go
    ghost!.style.transform = `translate(${at.x - (d.wraps ? box.left - 10 : start.x)}px, ${at.y - box.top + 10}px)`;
  };
  // a long list scrolls when you hold the thing near its top or bottom
  const scroll = () => {
    raf = requestAnimationFrame(scroll);
    let s = d.list();
    while (s && !(s.scrollHeight > s.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(s).overflowY))) s = s.parentElement;
    if (!s || gap == null) return;
    const r = s.getBoundingClientRect();
    const top = Math.max(r.top, 0);
    const bottom = Math.min(r.bottom, innerHeight);
    const by = at.y < top + NEAR ? at.y - top - NEAR : at.y > bottom - NEAR ? at.y - bottom + NEAR : 0;
    if (!by) return;
    s.scrollTop += Math.max(-12, Math.min(12, by / 4));
    show();
  };
  const move = (m: PointerEvent) => {
    if (m.pointerId !== e.pointerId) return;
    at.x = m.clientX;
    at.y = m.clientY;
    if (!ghost) {
      if (Math.hypot(at.x - start.x, at.y - start.y) < FAR) return;
      (document.activeElement as HTMLElement | null)?.blur();
      getSelection()?.removeAllRanges();
      ghost = el.cloneNode(true) as HTMLElement;
      ghost.classList.add("drag-ghost");
      Object.assign(ghost.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
      document.body.append(ghost);
      document.body.classList.add("dragging");
      el.classList.add("drag-from");
      raf = requestAnimationFrame(scroll);
    }
    show();
  };
  const end = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", cancel);
    window.removeEventListener("blur", end);
    window.removeEventListener("keydown", key, true);
    cancelAnimationFrame(raf);
    if (!ghost) return;
    ghost.remove();
    document.body.classList.remove("dragging");
    el.classList.remove("drag-from");
    d.over(null);
    // letting go is not a click on whatever is there
    const swallow = (c: MouseEvent) => (c.stopPropagation(), c.preventDefault());
    window.addEventListener("click", swallow, true);
    window.setTimeout(() => window.removeEventListener("click", swallow, true), 0);
  };
  const up = (m: PointerEvent) => {
    if (m.pointerId !== e.pointerId) return;
    const to = ghost ? gap : null;
    end();
    if (to != null) d.drop(to);
  };
  const cancel = (m: PointerEvent) => m.pointerId === e.pointerId && end();
  const key = (k: KeyboardEvent) => {
    if (k.key !== "Escape" || !ghost) return;
    k.preventDefault();
    k.stopImmediatePropagation();
    end();
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", cancel);
  window.addEventListener("blur", end);
  window.addEventListener("keydown", key, true);
}

/** The class that draws the line where the dragged thing will go: item i of n. */
export const gapClass = (gap: number | null, i: number, n: number) => (gap === i ? "gap-before" : gap === n && i === n - 1 ? "gap-after" : "");

/** A list with the item at `from` moved to the gap before item `gap`. */
export function moved<T>(list: T[], from: number, gap: number): T[] {
  const a = [...list];
  const [m] = a.splice(from, 1);
  a.splice(from < gap ? gap - 1 : gap, 0, m);
  return a;
}
