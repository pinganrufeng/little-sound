import { useEffect, useRef, useState } from "react";
import { useApp } from "../App";
import { api, canDragOut, dragOut, stemColor, stemLabel, type Project } from "../api";

/**
 * A handle to drag stems straight into a DAW, at the tempo and key you hear. The files are made
 * when you press it (at once if they were made before), because the system wants real files.
 */
export default function DragOut({ project, stems, bpm, semitones = 0, label, make, name }: {
  project: Project;
  stems: string[];
  bpm: number | null;
  semitones?: number;
  label?: string;
  /** something other than whole stems: how its files are made, and what to call it */
  make?: () => Promise<{ paths: string[] }>;
  name?: string;
}) {
  const { t, lang } = useApp();
  const [state, setState] = useState<"idle" | "making" | "ready">("idle");
  const [err, setErr] = useState<string | null>(null);
  const press = useRef<(() => void) | null>(null); // ends the press that is going on
  useEffect(() => () => press.current?.(), []);
  const kept = useRef<{ what: string; paths: string[] } | null>(null);
  // another tempo, key or split: the files made before are not these
  const what = `${project.id}|${stems.join()}|${bpm}|${semitones}|${project.rev ?? 0}|${name ?? ""}`;
  useEffect(() => setState("idle"), [what]);
  if (!canDragOut()) return null;

  const down = async (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    press.current?.();
    let held = true;
    let moved = false;
    let paths: string[] | null = null;
    const from = { x: e.clientX, y: e.clientY };
    const image = picture(e.currentTarget, name ? [name] : stems.map((s) => stemLabel(project, s, t)));
    const end = () => {
      held = false;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      if (press.current === end) press.current = null;
    };
    const go = () => {
      if (!held || !moved || !paths) return;
      end(); // from here on the system follows the mouse
      dragOut(paths, image).catch((x) => setErr(String(x?.message ?? x)));
    };
    const move = (m: PointerEvent) => {
      if (Math.hypot(m.clientX - from.x, m.clientY - from.y) > 4) moved = true;
      go();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    press.current = end;
    setErr(null);
    setState((s) => (s === "ready" ? s : "making"));
    try {
      if (make && kept.current?.what === what) paths = kept.current.paths;
      else paths = (await (make ? make() : api.dragFiles(project.id, stems, bpm, semitones, lang))).paths;
      kept.current = { what, paths };
      setState("ready");
      go();
    } catch (x) {
      end();
      setState("idle");
      setErr((x as Error).message);
    }
  };

  const tempo = bpm ?? project.bpm;
  const help = err ?? (state === "making" ? t.dragMaking : `${stems.length > 1 ? t.dragAllHelp : t.dragHelp}${tempo ? ` ${t.dragTempo.replace("{bpm}", String(Math.round(tempo * 100) / 100))}` : ""}`);
  return (
    <button
      className={`drag-out ${label ? "" : "icon"} ${state} ${err ? "failed" : ""}`}
      onPointerDown={down}
      onDragStart={(e) => e.preventDefault()}
      title={help}
      aria-label={label ?? `${t.dragStem} (${name ?? stemLabel(project, stems[0], t)})`}
      style={label ? undefined : { ["--stem-color" as string]: stemColor(project, stems[0]) }}
    >
      {state === "making" ? <span className="spin">◌</span> : "⠿"}
      {label && ` ${state === "making" ? t.dragMakingShort : state === "ready" ? t.dragReady : label}`}
    </button>
  );
}

/** What follows the mouse: a small label with the stem's name and colour. */
function picture(el: HTMLElement, names: string[]): string {
  const text = names.length > 1 ? `${names.length} × ♪` : `♪ ${names[0]}`;
  const c = document.createElement("canvas");
  const g = c.getContext("2d")!;
  const font = "600 14px 'Noto Sans SC', system-ui, sans-serif";
  g.font = font;
  c.width = Math.ceil(g.measureText(text).width) + 28;
  c.height = 32;
  const css = getComputedStyle(el);
  g.fillStyle = "#1d0f38";
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = css.getPropertyValue("--stem-color").trim() || "#a78bfa";
  g.fillRect(0, 0, 5, c.height);
  g.font = font;
  g.fillStyle = "#fff";
  g.textBaseline = "middle";
  g.fillText(text, 16, 17);
  return c.toDataURL("image/png");
}
