// Foot pedals and MIDI keyboards for Project mode.
//
// Two kinds of USB pedal exist: most page-turner pedals act as a keyboard (they
// "type" Page Down, an arrow…), others, and every MIDI keyboard, send MIDI. Both end
// up here as a short text id:
//   key:PageDown      a key (its place on the keyboard)
//   midi:note:36      a MIDI key or pad pressed
//   midi:cc:64        a pedal or button going down (its value rises past the middle)
//   midi:cc-:64       the same for a pedal wired the other way round (value falls)
//   midi:pc:5         a program change (many foot controllers send these)
// The MIDI channel is ignored, so a changed keyboard setting doesn't break a pedal.

export const ACTIONS = ["play", "cue", "start", "next", "prev", "switch", "loops", "tap"] as const;
export type Action = (typeof ACTIONS)[number];
export type Controls = Partial<Record<Action, string | null>>;

const MODIFIERS = ["Shift", "Control", "Alt", "Meta", "CapsLock", "NumLock"];
/** the id of a key press, or null for a key that can't be used by itself */
export function keyId(e: KeyboardEvent): string | null {
  if (e.ctrlKey || e.metaKey || e.altKey || MODIFIERS.includes(e.key) || e.key === "Escape") return null;
  const k = e.code || e.key;
  return k && k !== "Unidentified" ? `key:${k}` : null;
}

export function actionFor(controls: Controls | undefined, id: string | null): Action | undefined {
  return id ? ACTIONS.find((a) => controls?.[a] === id) : undefined;
}

const NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
/** what to show for an id: "Page Down", "MIDI C2", "MIDI pedal 64" */
export function inputName(id: string, words: { pedal: string; program: string }): string {
  if (id.startsWith("key:")) return id.slice(4).replace(/^(Key|Digit)/, "").replace(/([a-z])([A-Z0-9])/g, "$1 $2");
  const [, kind, n] = id.split(":");
  if (kind === "note") return `MIDI ${NOTES[+n % 12]}${Math.floor(+n / 12) - 1}`;
  return `MIDI ${kind === "pc" ? words.program : words.pedal} ${n}`;
}

/** Turns raw MIDI messages into ids, one per press. */
export class MidiReader {
  private last = new Map<string, number>(); // the value each pedal was left at
  private fired = new Map<string, number>();

  /** `source`: the device, so two pedals with the same number don't mix */
  read(data: ArrayLike<number>, source = "", now = performance.now()): string | null {
    const kind = data[0] & 0xf0;
    let id: string | null = null;
    if (kind === 0x90 && data[2] > 0) id = `midi:note:${data[1]}`;
    else if (kind === 0xc0) id = `midi:pc:${data[1]}`;
    else if (kind === 0xb0 && data[1] < 120) {
      // 120 and up are "all notes off" and the like, not pedals
      const key = `${source}:${data[0]}:${data[1]}`;
      const was = this.last.get(key);
      const down = data[2] >= 64;
      this.last.set(key, data[2]);
      if (was === undefined ? down : down && was < 64) id = `midi:cc:${data[1]}`;
      else if (was === undefined ? data[2] === 0 : !down && was >= 64) id = `midi:cc-:${data[1]}`;
    }
    if (!id) return null;
    // a worn switch can bounce: the same press twice within 60 ms counts once
    const t = this.fired.get(id);
    if (t !== undefined && now - t < 60) return null;
    this.fired.set(id, now);
    return id;
  }
}

export type MidiState = "off" | "asking" | "on" | "refused" | "missing";

/** Every MIDI input of the computer, also ones plugged in later. */
class MidiInputs {
  state: MidiState = "off";
  names: string[] = [];
  private access: MIDIAccess | null = null;
  private reader = new MidiReader();
  private listeners = new Set<(id: string) => void>();
  private watchers = new Set<() => void>();

  async start() {
    if (this.state === "on" || this.state === "asking") return;
    if (!navigator.requestMIDIAccess) return this.set("missing");
    this.set("asking");
    try {
      this.access = await navigator.requestMIDIAccess();
      this.access.onstatechange = () => this.attach();
      this.attach();
      this.set("on");
    } catch {
      this.set("refused");
    }
  }

  private attach() {
    const inputs = [...this.access!.inputs.values()].filter((i) => i.state === "connected");
    for (const i of inputs) i.onmidimessage = (e) => e.data && this.receive(e.data, i.id);
    this.names = inputs.map((i) => i.name || "MIDI");
    this.watchers.forEach((w) => w());
  }

  private receive(data: ArrayLike<number>, source: string) {
    const id = this.reader.read(data, source);
    if (id) [...this.listeners].forEach((l) => l(id));
  }

  private set(s: MidiState) {
    this.state = s;
    this.watchers.forEach((w) => w());
  }

  /** a press on any MIDI device */
  onPress(cb: (id: string) => void): () => void {
    this.listeners.add(cb);
    return () => void this.listeners.delete(cb);
  }
  /** devices or permission changed */
  onStatus(cb: () => void): () => void {
    this.watchers.add(cb);
    return () => void this.watchers.delete(cb);
  }
}
export const midi = new MidiInputs();
