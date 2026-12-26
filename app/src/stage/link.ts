// The tablet's line to the laptop: what is on stage, the laptop's clock, and requests.
import { ClockSync, here } from "../audio/clocksync";
import { app } from "./app";
import type { Ask, AskKind, Role, Show, TimeLine } from "../audio/stage";

export type LinkState = "looking" | "ok" | "lost" | "bye" | "code";

export const code = new URLSearchParams(location.search).get("k") ?? "";
const store = {
  get: (k: string) => {
    if (app) return app.get(k); // kept even when the laptop's address changes
    try {
      return localStorage.getItem("stage." + k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string) => {
    if (app) return app.set(k, v);
    try {
      localStorage.setItem("stage." + k, v);
    } catch {
      /* private browsing: forgotten next time */
    }
  },
};
export { store };

function deviceId(): string {
  let id = store.get("device");
  if (!id) {
    id = Array.from({ length: 4 }, () => Math.random().toString(36).slice(2, 8)).join("");
    store.set("device", id);
  }
  return id;
}

const SILENT = 8000; // ms without a word from the laptop (it says something every 3 s)

export class Link {
  state: LinkState = "looking";
  show: Show | null = null;
  time: TimeLine | null = null;
  asks: Ask[] = [];
  onChange: (() => void) | null = null;
  /** the timeline changed: clicks already planned may be wrong */
  onTime: (() => void) | null = null;
  private clock = new ClockSync(async () => (await (await fetch("/api/time", { cache: "no-store" })).json()).t);
  private es: EventSource | null = null;
  private heard = 0;
  private timers: number[] = [];
  private dev = deviceId();

  constructor(
    private name: string,
    private role: Role,
  ) {
    this.open();
    this.measure(8);
    this.timers.push(window.setInterval(() => this.measure(2), 5000));
    this.timers.push(window.setInterval(() => this.watch(), 1000));
    document.addEventListener("visibilitychange", this.back);
    window.addEventListener("online", this.back);
  }

  close() {
    this.es?.close();
    this.timers.forEach((x) => window.clearInterval(x));
    document.removeEventListener("visibilitychange", this.back);
    window.removeEventListener("online", this.back);
  }

  /** the laptop's clock */
  now = () => this.clock.now();
  /** at most this many ms off; -1 = not measured yet */
  get spread() {
    return this.clock.spread;
  }

  private say(state: LinkState) {
    if (this.state !== state) {
      this.state = state;
      this.onChange?.();
    }
  }

  private open() {
    this.es?.close();
    const q = new URLSearchParams({ k: code, dev: this.dev, name: this.name, role: this.role });
    const es = new EventSource(`/api/events?${q}`);
    this.es = es;
    this.heard = here();
    const on = (what: string, fn: (d: unknown) => void) =>
      es.addEventListener(what, (e) => {
        if (this.es !== es) return;
        this.heard = here();
        const again = this.state !== "ok" && what !== "bye";
        fn(JSON.parse((e as MessageEvent).data));
        if (again) {
          this.state = "ok";
          this.measure(4);
        }
        if (again || what !== "beat") this.onChange?.();
      });
    on("show", (d) => (this.show = d as Show));
    on("time", (d) => {
      this.time = d as TimeLine;
      this.onTime?.();
    });
    on("people", (d) => (this.asks = (d as { requests: Ask[] }).requests));
    on("beat", () => {});
    on("bye", () => {
      this.time = null;
      this.onTime?.();
      this.state = "bye"; // watch() keeps trying: it may be switched on again
      es.close();
    });
    es.onerror = () => {
      if (this.es === es && es.readyState === EventSource.CLOSED) this.find();
    };
  }

  /** closed by the other side: out of reach, or a code that no longer counts? */
  private async find() {
    try {
      const r = await fetch("/api/ears", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ k: code, dev: "?", on: false }) });
      if (r.status === 401) this.say("code");
    } catch {
      /* out of reach: watch() says so */
    }
  }

  private back = () => {
    if (document.visibilityState !== "visible") return;
    this.measure(4);
    if (here() - this.heard > 4000) this.open();
  };

  private tried = 0;
  private watch() {
    const quiet = here() - this.heard;
    if (quiet < SILENT && this.state === "ok") return;
    if (this.state === "ok") this.say("lost");
    if (here() - this.tried > 3000) {
      this.tried = here();
      const heard = this.heard;
      this.open();
      this.heard = heard;
    }
  }

  private measure(times: number) {
    this.clock.measure(times).then((moved) => moved && this.onTime?.());
  }

  private async post(path: string, body: object): Promise<boolean> {
    try {
      const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ k: code, dev: this.dev, ...body }) });
      return r.ok;
    } catch {
      return false;
    }
  }
  ask = (kind: AskKind, arg: unknown = null) => this.post("/api/ask", { kind, arg });
  cancel = (id: string) => this.post("/api/cancel", { id });
  ears = (on: boolean) => this.post("/api/ears", { on });
}
