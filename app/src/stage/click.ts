// The click in the singer's ears, made on this device from the laptop's timeline, so a weak
// Wi-Fi can't make it stumble.
import type { TimeLine } from "../audio/stage";

/** The beats between two moments (laptop ms), with the first of each bar marked. */
export function beatsBetween(tl: TimeLine | null, from: number, to: number): { at: number; accent: boolean }[] {
  if (!tl) return [];
  const out: { at: number; accent: boolean }[] = [];
  if (tl.beat) {
    const [start, period, n] = tl.beat;
    for (let i = Math.max(0, Math.ceil((from - start) / period / 1000)); i < n; i++) {
      const at = start + i * period * 1000;
      if (at >= to) break;
      out.push({ at, accent: i % 4 === 0 });
    }
    return out;
  }
  if (!tl.playing || tl.period <= 0) return out;
  tl.count.forEach((at, i) => at >= from && at < to && out.push({ at, accent: i % tl.bar === 0 }));
  for (const [at, a, b] of tl.line) {
    const end = at + (b - a) * 1000;
    if (end <= from) continue;
    if (at >= to) break;
    let k = Math.ceil((a + Math.max(0, from - at) / 1000 - tl.offset) / tl.period - 1e-4);
    for (; ; k++) {
      const beat = tl.offset + k * tl.period;
      if (beat >= b - 1e-3) break;
      const t = at + (beat - a) * 1000;
      if (t >= to) break;
      if (beat >= 0 && t >= from) out.push({ at: t, accent: ((k % tl.bar) + tl.bar) % tl.bar === 0 });
    }
  }
  return out;
}

export class Clicker {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private timer = 0;
  private until = 0; // laptop ms up to which clicks are planned
  private zeros: number[] = [];
  private zero = 0; // ctx time of this page's time 0, as it was when the clicks were planned
  private free = 0; // ctx time before which nothing new is planned
  private planned: { osc: OscillatorNode; at: number }[] = [];
  /** ms the earphones are late: every click is played this much earlier */
  delay = 0;
  on = false;

  constructor(
    private now: () => number, // laptop ms
    private line: () => TimeLine | null,
  ) {}

  async start(volume: number) {
    this.ctx ??= new AudioContext({ latencyHint: "interactive" });
    if (!this.out) {
      this.out = this.ctx.createGain();
      this.out.connect(this.ctx.destination);
    }
    this.volume(volume);
    await this.ctx.resume();
    this.on = true;
    this.replan();
    window.clearInterval(this.timer);
    this.timer = window.setInterval(() => this.plan(), 200);
  }
  stop() {
    this.on = false;
    window.clearInterval(this.timer);
    this.drop();
  }
  volume(v: number) {
    if (this.out) this.out.gain.value = v;
  }

  /** the timeline, the clock or the delay changed */
  replan() {
    if (!this.on) return;
    this.drop();
    this.until = this.now() + this.delay;
    this.plan();
  }

  private drop() {
    this.free = (this.ctx?.currentTime ?? 0) + 0.005;
    for (const p of this.planned)
      if (p.at > this.free) {
        p.osc.onended = null;
        p.osc.stop();
        p.osc.disconnect();
      }
    this.planned = this.planned.filter((p) => p.at <= this.free);
  }

  /** One reading of the ctx time that leaves the device at this page's time 0. */
  private read(): number {
    const ctx = this.ctx!;
    const o = ctx.getOutputTimestamp?.();
    if (o?.contextTime && o.performanceTime) {
      const lag = performance.now() - o.performanceTime;
      if (lag >= 0 && lag < 1000) return o.contextTime - o.performanceTime / 1000;
    }
    return ctx.currentTime - performance.now() / 1000 - (ctx.outputLatency || ctx.baseLatency || 0);
  }

  /** The readings jump about a little, and the first ones after the sound starts can be 20 ms
   *  out: the middle one of the last few counts. True = clicks already planned no longer fit. */
  private look(): boolean {
    const m = this.read();
    const last = this.zeros[this.zeros.length - 1];
    if (last !== undefined && Math.abs(m - last) > 0.04) this.zeros = []; // the sound stood still
    this.zeros = [...this.zeros.slice(-8), m];
    const zero = [...this.zeros].sort((a, b) => a - b)[this.zeros.length >> 1];
    if (Math.abs(zero - this.zero) <= 0.004) return false;
    this.zero = zero;
    return true;
  }

  /** ctx time at which something must start to leave the device at laptop time `ms` */
  private ctxAt = (ms: number) => this.zero + (ms - this.now() + performance.now()) / 1000;

  private plan() {
    const ctx = this.ctx;
    if (!ctx || !this.on) return;
    if (ctx.state !== "running") return void ctx.resume();
    if (this.look()) {
      this.drop();
      this.until = this.now() + this.delay;
    }
    // with the screen off, browsers wake a page about once a second: plan well ahead
    const to = this.now() + this.delay + 3000;
    for (const b of beatsBetween(this.line(), this.until, to)) {
      const t = this.ctxAt(b.at - this.delay);
      if (t < Math.max(ctx.currentTime, this.free) || this.planned.some((p) => Math.abs(p.at - t) < 0.06)) continue;
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.frequency.value = b.accent ? 1760 : 1320;
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(b.accent ? 1 : 0.6, t + 0.002);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
      osc.connect(env).connect(this.out!);
      osc.start(t);
      osc.stop(t + 0.06);
      const p = { osc, at: t };
      this.planned.push(p);
      osc.onended = () => (this.planned = this.planned.filter((x) => x !== p));
    }
    this.until = Math.max(this.until, to);
  }
}
