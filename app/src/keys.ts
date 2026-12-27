import { useEffect } from "react";
import { isTauri } from "./api";

/** Is somebody typing or choosing here? Then keys are not shortcuts. */
export function typingIn(el: EventTarget | null): boolean {
  if (el instanceof HTMLInputElement) return el.type !== "range";
  return el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement || (el instanceof HTMLElement && el.isContentEditable);
}

/** Keys a slider uses itself, when you reached it with Tab. */
export const forSlider = (e: KeyboardEvent) =>
  e.target instanceof HTMLInputElement && e.target.type === "range" && /^(Arrow|Page|Home$|End$)/.test(e.key);

/**
 * For the whole window:
 * - A slider, list or tick box you used with the mouse lets go of the keyboard. Otherwise Space and a foot pedal
 *   would do nothing after you touched a volume.
 * - The browser inside the app doesn't reload the page (F5, Ctrl+R, right-click): that would stop the show.
 */
export function useWindowKeys() {
  useEffect(() => {
    let mouse = false;
    const down = () => (mouse = true);
    const key = (e: KeyboardEvent) => {
      mouse = false;
      const k = (e.key ?? "").toLowerCase(); // a filled-in form sends one without a key
      if (isTauri && (k === "f5" || ((e.ctrlKey || e.metaKey) && (k === "r" || k === "p")))) e.preventDefault(); // a pedal may still use F5
    };
    const change = (e: Event) => {
      const el = e.target;
      if (mouse && (el instanceof HTMLSelectElement || (el instanceof HTMLInputElement && ["range", "checkbox"].includes(el.type)))) el.blur();
    };
    const up = (e: PointerEvent) => {
      if (e.target instanceof HTMLInputElement && e.target.type === "range") e.target.blur(); // pressed, but not moved
    };
    const menu = (e: MouseEvent) => {
      if (isTauri && !typingIn(e.target)) e.preventDefault(); // copy and paste stay in text boxes
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key, true);
    window.addEventListener("change", change);
    window.addEventListener("pointerup", up);
    window.addEventListener("contextmenu", menu);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("change", change);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("contextmenu", menu);
    };
  }, []);
}
