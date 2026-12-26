import { Outputs } from "./outputs";

// Project mode player: one song at a time, every stem in sync, with a chain of
// numbered loops played in order.
//
// Times here are "audio seconds": positions in the audio as loaded (after any
// tempo change). The screen converts loop positions from song time first.
//
// How the loop chain plays (all scheduled ahead on the audio clock, so jumps are
// sample-accurate):
//   - Loops are a numbered list. Only the "active" loop loops; the others are
//     played through like any other part of the song until their turn.
//   - Playing reaches the active loop's end -> that counts as one pass. After
//     `repeats` passes (or, for a vamp loop, after a cue) the next loop in the
//     list becomes active and playback jumps to its start. After the last loop
//     the song plays on from where that loop ends.
//   - A fade-out loop repeats while the whole mix fades out, then stops.

export interface LiveLoop {
  id: string;
  start: number; // audio seconds
  end: number;
  repeats: number; // 0 = vamp: until a cue
  fade: number; // seconds of fade-out; 0 = none
}

/** Advanced mode: one block of the arrangement (a section, played once), with its
 *  own volume automation per stem. Points: u = 0…1 across the block, v = gain 0…1.5. */
export interface ArrBlock {
  id: string;
  start: number; // audio seconds
  end: number;
  /** drawn lines: "stem" = volume, "stem:filter", "stem:pan" */
  auto: Record<string, { u: number; v: number }[]>;
  /** times it plays (default 1); 0 = hold until cue() */
  repeats?: number;
  /** its section, to find the same place again when the arrangement is swapped */
  section?: string;
}

export type AutoParam = "volume" | "filter" | "pan";
export const autoKey = (stem: string, param: AutoParam) => (param === "volume" ? stem : `${stem}:${param}`);
/** value of a line nobody drew: 100 %, filter fully open, centre */
export const AUTO_DEFAULT: Record<AutoParam, number> = { volume: 1, filter: 1, pan: 0.5 };
/** low-pass cutoff for a filter line's 0…1: 120 Hz … 20 kHz, even steps per octave */
export const filterHz = (v: number) => 120 * Math.pow(20000 / 120, Math.min(1, Math.max(0, v)));

/** Gain of a stem `u` (0…1) of the way through a block: straight lines between points. */
export function autoAt(points: { u: number; v: number }[] | undefined, u: number): number {
  if (!points || !points.length) return 1;
  if (u <= points[0].u) return points[0].v;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (u <= b.u) return b.u - a.u < 1e-9 ? b.v : a.v + ((b.v - a.v) * (u - a.u)) / (b.u - a.u);
  }
  return points[points.length - 1].v;
}

export interface StemLevel {
  volume: number;
  mute: boolean;
  solo: boolean;
  /** only in the band's earphones (a guide), not for the audience */
  ears?: boolean;
}

interface Span {
  from: number; // audio seconds
  to: number;
  at: number; // ctx time it starts
  loop: number; // index of the active loop this span plays toward, or -1 (advanced: the block)
  sources: AudioBufferSourceNode[];
  gains: GainNode[];
  /** advanced: each stem's automation gain, so a drawn change can be applied in place */
  autos?: Record<string, GainNode>;
  /** the same for filter and pan, made only for stems that have such a line */
  filters?: Record<string, BiquadFilterNode>;
  pans?: Record<string, StereoPannerNode>;
  /** advanced: which repeat of the block this is (0 = first) */
  pass?: number;
}

interface Channel {
  buffer: AudioBuffer;
  gain: GainNode;
  base: number; // stems stored turned down are turned back up by this
  level: StemLevel;
}

/** A stretch of the song and when it is heard: what the tablets need to follow along. */
export interface Stretch {
  at: number; // ctx time
  from: number; // audio seconds
  to: number;
  /** the block of the arrangement, or the loop it plays toward; -1: neither */
  part: number;
  pass: number;
}

const LOOKAHEAD = 0.25; // s of audio planned ahead; a cue up to this close to a loop's end waits one more pass
const EDGE = 0.004; // s of fade at each jump, so cuts don't click

export class LivePlayer {
  ctx: AudioContext;
  /** the two ways out: the audience's and the band's earphones */
  readonly out: Outputs;
  /** pause and end fades, for both */
  private fade: ConstantSourceNode;
  private fadeGain: GainNode;
  private guideGain: GainNode;
  private metroGain: GainNode;
  private channels = new Map<string, Channel>();
  duration = 0;
  /** where the song starts and stops (audio seconds): the first beat and the last sound */
  startAt = 0;
  endAt = Infinity;
  /** count-in: clicks before the music, ctx times (for the 4·3·2·1 on screen) */
  countTimes: number[] = [];
  loops: LiveLoop[] = [];
  loopsOn = true;
  playing = false;
  /** index of the loop that is looping now or next, -1 when none is left */
  active = -1;
  /** passes done of the active loop */
  passes = 0;
  /** set by cue(): leave the active (vamp) loop at the end of this pass */
  cueing = false;
  /** asked for from the stage: stay in this part until cue() */
  holding = false;
  /** play this part so many times more than planned */
  extra = 0;
  /** stop at the end of this part */
  finishing = false;
  private spans: Span[] = [];
  private cursor = { pos: 0, at: 0 };
  /** advanced mode: the arrangement, played block after block (null: normal loops) */
  arrangement: ArrBlock[] | null = null;
  /** block playing (or to play from) */
  block = 0;
  /** play only this block, over and over (to hear it while drawing its automation) */
  blockOnly = false;
  /** the cursor sits at the end of a pass of the active loop; what follows is decided
   * only when that moment is close (so a cue during the pass still counts) */
  private pendingPass = false;
  private paused = 0; // position while stopped
  private timer: number | null = null;
  private fadeStop: number | null = null;
  onEnded: (() => void) | null = null;
  onChange: (() => void) | null = null;
  // metronome
  metro = { on: false, period: 0.5, offset: 0, beatsPerBar: 4, volume: 0.8 };
  /** the song's beat is known (`metro` is only a guess otherwise) */
  hasBeat = false;
  countIn = 0; // beats of count-in: 0, 4 or 8
  private clickedUntil = 0; // ctx time up to which clicks are scheduled
  private clicks: { osc: AudioScheduledSourceNode; t: number }[] = [];
  /** the count-in and metronome sound */
  sound: ClickSound = "click";
  private noise: AudioBuffer | null = null;

  constructor() {
    this.ctx = new AudioContext({ sampleRate: 44100, latencyHint: "interactive" });
    this.out = new Outputs(this.ctx);
    this.fade = this.ctx.createConstantSource();
    this.fade.start();
    this.fadeGain = this.ctx.createGain();
    this.fadeGain.connect(this.out.music);
    this.guideGain = this.ctx.createGain();
    this.guideGain.connect(this.out.ears);
    for (const g of [this.fadeGain, this.guideGain]) {
      g.gain.value = 0;
      this.fade.connect(g.gain);
    }
    this.metroGain = this.ctx.createGain();
    this.metroGain.connect(this.out.ears);
  }

  // ---- song ---------------------------------------------------------------

  /** Replace the song. Keeps nothing from the previous one. */
  setSong(buffers: Record<string, AudioBuffer>, gains: Record<string, number>, levels: Record<string, StemLevel>) {
    this.stop();
    this.forget();
    for (const ch of this.channels.values()) ch.gain.disconnect();
    this.channels.clear();
    this.duration = 0;
    for (const [id, buffer] of Object.entries(buffers)) {
      const gain = this.ctx.createGain();
      gain.connect(levels[id]?.ears ? this.guideGain : this.fadeGain);
      this.channels.set(id, { buffer, gain, base: gains[id] ?? 1, level: levels[id] ?? { volume: 1, mute: false, solo: false } });
      this.duration = Math.max(this.duration, buffer.duration);
    }
    this.paused = 0;
    this.startAt = 0;
    this.endAt = Infinity;
    this.applyLevels();
  }

  /** Swap in other audio for the same song (a tempo or key change), carrying on from `pos`. */
  replaceBuffers(
    buffers: Record<string, AudioBuffer>,
    pos: number,
    loops: LiveLoop[],
    blocks: ArrBlock[] | null,
    gains: Record<string, number>,
    levels: Record<string, StemLevel>,
  ) {
    const wasPlaying = this.playing;
    this.holdPlace();
    const keep = { active: this.active, passes: this.passes };
    this.stop();
    this.duration = 0;
    for (const [id, buffer] of Object.entries(buffers)) {
      const ch = this.channels.get(id);
      if (ch) {
        ch.buffer = buffer;
        ch.base = gains[id] ?? 1;
      } else {
        // a stem the song didn't have: it was split further, or the other split is used
        const gain = this.ctx.createGain();
        gain.connect(levels[id]?.ears ? this.guideGain : this.fadeGain);
        this.channels.set(id, { buffer, gain, base: gains[id] ?? 1, level: levels[id] ?? { volume: 1, mute: false, solo: false } });
      }
      this.duration = Math.max(this.duration, buffer.duration);
    }
    for (const [id, ch] of [...this.channels])
      if (!(id in buffers)) {
        ch.gain.disconnect();
        this.channels.delete(id);
      }
    this.applyLevels();
    this.loops = loops;
    this.arrangement = blocks && blocks.length ? blocks.filter((b) => b.end - b.start > 0.05) : null;
    this.paused = Math.min(pos, this.duration);
    if (wasPlaying) {
      this.play(this.paused, false, false);
      this.active = keep.active;
      this.passes = keep.passes;
    }
  }

  get ids(): string[] {
    return [...this.channels.keys()];
  }

  setLevel(id: string, level: StemLevel) {
    const ch = this.channels.get(id);
    if (!ch) return;
    if (!!level.ears !== !!ch.level.ears) {
      ch.gain.disconnect();
      ch.gain.connect(level.ears ? this.guideGain : this.fadeGain);
    }
    ch.level = { ...level };
    this.applyLevels();
  }

  audible(id: string): boolean {
    const anySolo = [...this.channels.values()].some((c) => c.level.solo);
    const l = this.channels.get(id)?.level;
    if (!l) return false;
    return anySolo ? l.solo && !l.mute : !l.mute;
  }

  private applyLevels() {
    const t = this.ctx.currentTime;
    for (const [id, ch] of this.channels) ch.gain.gain.setTargetAtTime(this.audible(id) ? ch.level.volume * ch.base : 0, t, 0.015);
  }

  // ---- loops ----------------------------------------------------------------

  /** New loop list (e.g. after an edit). Playback goes on; the plan is redone from now. */
  setLoops(loops: LiveLoop[], loopsOn: boolean) {
    const activeId = this.loops[this.active]?.id;
    this.loops = loops.filter((l) => l.end - l.start > 0.05);
    this.loopsOn = loopsOn;
    if (!loopsOn) this.active = -1;
    else {
      const i = this.loops.findIndex((l) => l.id === activeId);
      if (i >= 0) this.active = i;
      else this.active = this.pickActive(this.position());
    }
    if (this.playing) this.replan();
    this.onChange?.();
  }

  /** The first loop (by number) that hasn't ended yet at `pos`. */
  private pickActive(pos: number): number {
    if (!this.loopsOn || this.arrangement) return -1;
    return this.loops.findIndex((l) => l.end > pos + 0.01);
  }

  /** Forget "hold", "once more" and "finish": somebody chose to go elsewhere. */
  private forget() {
    this.holding = false;
    this.extra = 0;
    this.finishing = false;
  }

  /** The part playing now (a block or a loop), or -1. */
  partNow(): number {
    if (this.arrangement) return this.blockNow();
    const l = this.loopsOn ? this.loops[this.active] : undefined;
    return l && this.position() >= l.start - 0.02 ? this.active : -1;
  }

  /** Stay in the part that plays, play it once more, or stop when it ends. */
  hold() {
    this.holding = true;
    this.finishing = false;
    this.onChange?.();
  }
  onceMore() {
    this.extra += 1;
    this.finishing = false;
    this.onChange?.();
  }
  finish() {
    this.forget();
    this.finishing = true;
    this.onChange?.();
  }

  /** Leave the vamp (or any) loop at the end of the pass now playing. */
  cue() {
    const held = this.holding;
    this.holding = false;
    if (this.arrangement) {
      // a held or repeated block: go on to the next one at the next bar line
      if (!this.playing) return;
      const i = this.blockNow();
      const b = this.arrangement[i];
      if (!b || ((b.repeats ?? 1) === 1 && !held)) return; // plays once anyway: an extra Enter does no harm
      if (i + 1 < this.arrangement.length && !this.blockOnly) return this.jumpToBlock(i + 1);
      this.cueing = true; // the last block: finish this pass, then end
      this.onChange?.();
      return;
    }
    if (this.active < 0) return;
    this.cueing = true;
    this.onChange?.();
  }

  /** Go to loop i at the next bar line (or at once when nothing is playing). */
  jumpToLoop(i: number) {
    const l = this.loops[i];
    if (!l) return;
    this.forget();
    if (!this.playing) {
      this.active = i;
      this.passes = 0;
      this.paused = l.start;
      this.onChange?.();
      return;
    }
    const at = this.nextBarTime();
    this.cutAt(at);
    this.active = i;
    this.passes = 0;
    this.cueing = false;
    this.cursor = { pos: l.start, at };
    this.pendingPass = false;
    this.plan();
    this.onChange?.();
  }

  /** ctx time of the next bar line (within the part playing now). */
  private nextBarTime(): number {
    const now = this.ctx.currentTime + 0.02;
    const span = this.spanAt(now);
    if (!span) return now;
    const pos = span.from + (now - span.at);
    const bar = this.metro.period * this.metro.beatsPerBar;
    let next = bar > 0 ? this.metro.offset + Math.ceil((pos - this.metro.offset - 1e-3) / bar) * bar : pos;
    if (next > span.to) next = span.to;
    return span.at + (next - span.from);
  }

  // ---- transport --------------------------------------------------------------

  async play(from?: number, resetLoops = true, allowCountIn = true) {
    this.stopBeat();
    if (this.ctx.state === "suspended") await this.ctx.resume();
    this.stop(false);
    let pos = Math.max(0, Math.min(from ?? this.paused, this.stopAt));
    if (this.arrangement) {
      // start inside the chosen block (from its start if the position is outside it)
      if (!this.arrangement[this.block]) this.block = 0;
      const b = this.arrangement[this.block];
      if (pos < b.start - 0.001 || pos >= b.end - 0.01) pos = b.start;
    }
    const start = !this.arrangement && pos >= this.stopAt - 0.01 ? this.startAt : pos;
    if (resetLoops) {
      this.active = this.pickActive(start);
      // an arrangement resumed where it was paused keeps its place in the repeats
      if (!this.arrangement || (from !== undefined && Math.abs(from - this.paused) > 0.001)) this.passes = 0;
      this.cueing = false;
    }
    this.fade.offset.cancelScheduledValues(this.ctx.currentTime);
    this.fade.offset.setValueAtTime(1, this.ctx.currentTime);
    let at = this.ctx.currentTime + 0.05;
    this.countTimes = [];
    if (allowCountIn && this.countIn > 0 && this.metro.period > 0) {
      // n clicks in tempo, the last one a beat before the song's next beat, so
      // the count leads straight into the music even from the middle of a song
      const { period, offset } = this.metro;
      const n = this.countIn;
      const beat = offset + Math.ceil((start - offset) / period - 1e-6) * period; // next beat at or after start
      const lead = beat - start; // music before that beat
      at = this.ctx.currentTime + 0.05 + n * period - lead;
      if (at < this.ctx.currentTime + 0.05) at += period;
      const beatAt = at + lead;
      for (let i = 0; i < n; i++) {
        const t = beatAt - (n - i) * period;
        this.countTimes.push(t);
        this.click(t, i % this.metro.beatsPerBar === 0, true);
      }
    }
    this.cursor = { pos: start, at };
    this.pendingPass = false;
    this.clickedUntil = at;
    this.playing = true;
    this.plan();
    this.timer = window.setInterval(() => this.tick(), 25);
    this.onChange?.();
  }

  pause() {
    if (!this.playing) return;
    this.paused = this.position();
    this.holdPlace();
    this.stop(false);
    this.onChange?.();
  }

  /** ctx time a bar-line pause will happen, or null */
  pauseAt: number | null = null;
  private pauseTimer: number | null = null;

  /** Pause on the next bar line (live): a short fade into the bar line, then stop
   *  there, so a late or early press still ends cleanly. Call again to cancel. */
  pauseAtBar() {
    if (!this.playing) return;
    if (this.pauseAt !== null) return this.cancelPause();
    const at = this.nextBarTime();
    const span = this.spanAt(at - 1e-4);
    const pos = span ? span.from + (at - span.at) : this.position();
    const g = this.fade.offset;
    const fadeFrom = Math.max(this.ctx.currentTime, at - 0.03);
    g.cancelScheduledValues(this.ctx.currentTime);
    g.setValueAtTime(1, fadeFrom);
    g.linearRampToValueAtTime(0, at);
    this.pauseAt = at;
    this.pauseTimer = window.setTimeout(() => {
      this.pauseTimer = null;
      this.pauseAt = null;
      if (!this.playing) return;
      if (this.arrangement && span && span.loop >= 0) {
        this.block = span.loop;
        this.passes = span.pass ?? 0;
      }
      this.stop(false);
      this.paused = pos;
      const b = this.arrangement?.[this.block];
      if (b && pos >= b.end - 0.01) {
        // paused on the bar line that ends the block: go on with what comes after it
        this.nextBlock(0);
        if (!this.arrangement![this.block]) this.block = 0;
        this.paused = this.arrangement![this.block].start;
      }
      g.cancelScheduledValues(this.ctx.currentTime);
      g.setValueAtTime(1, this.ctx.currentTime);
      this.onChange?.();
    }, Math.max(0, (at - this.ctx.currentTime) * 1000 + 15));
    this.onChange?.();
  }

  cancelPause() {
    if (this.pauseTimer !== null) window.clearTimeout(this.pauseTimer);
    this.pauseTimer = null;
    if (this.pauseAt === null) return;
    this.pauseAt = null;
    const g = this.fade.offset;
    g.cancelScheduledValues(this.ctx.currentTime);
    g.setValueAtTime(1, this.ctx.currentTime);
    this.onChange?.();
  }

  /** `block` runs ahead of the sound (the next one is planned early): before stopping
   *  or re-planning, put it back on the block, and the repeat, that is being heard. */
  private holdPlace() {
    if (!this.arrangement || !this.playing) return;
    const s = this.heardSpan();
    if (!s || s.loop < 0) return;
    this.block = s.loop;
    this.passes = s.pass ?? 0;
  }

  /** the span heard now, or (count-in) the one about to start */
  private heardSpan(): Span | undefined {
    const now = this.ctx.currentTime;
    return this.spanAt(now) ?? this.spans.filter((x) => x.at > now).sort((a, b) => a.at - b.at)[0];
  }

  /** which repeat of the block is heard (0 = first) */
  passNow(): number {
    return this.playing ? (this.heardSpan()?.pass ?? 0) : this.passes;
  }

  /** Stop everything scheduled. */
  stop(resetPos = true) {
    if (this.pauseTimer !== null) window.clearTimeout(this.pauseTimer);
    this.pauseTimer = null;
    this.pauseAt = null;
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    for (const s of this.spans) this.kill(s, this.ctx.currentTime);
    this.spans = [];
    this.stopClicks(0);
    this.playing = false;
    this.fadeStop = null;
    if (resetPos) this.paused = 0;
  }

  /** where the song stops: its end marker, or the end of the audio */
  get stopAt(): number {
    return Math.min(this.endAt, this.duration);
  }

  /** the count-in number to show now (n … 1), or 0 */
  countNow(): number {
    const now = this.ctx.currentTime;
    const n = this.countTimes.length;
    if (!this.playing || !n || now >= this.countTimes[n - 1] + this.metro.period) return 0;
    let k = 0;
    while (k < n && this.countTimes[k] <= now + 0.02) k++;
    return k === 0 ? 0 : n - k + 1;
  }

  seek(pos: number) {
    this.forget();
    pos = Math.max(0, Math.min(pos, this.arrangement ? this.duration : this.stopAt));
    if (this.arrangement) {
      // the block that holds this spot: the one playing if it does, else the first
      this.holdPlace();
      const arr = this.arrangement;
      const inside = (b: ArrBlock) => pos >= b.start && pos < b.end;
      if (!(arr[this.block] && inside(arr[this.block]))) {
        const i = arr.findIndex(inside);
        if (i >= 0) this.block = i;
      }
    }
    if (!this.playing) {
      this.paused = pos;
      this.active = this.pickActive(pos);
      this.passes = 0;
      this.onChange?.();
      return;
    }
    const at = this.ctx.currentTime + 0.03;
    this.cutAt(at);
    this.active = this.pickActive(pos);
    this.passes = 0;
    this.cueing = false;
    this.cursor = { pos, at };
    this.pendingPass = false;
    this.clickedUntil = at;
    this.plan();
    this.onChange?.();
  }

  position(): number {
    if (!this.playing) return this.paused;
    const now = this.ctx.currentTime;
    const s = this.spanAt(now);
    if (s) return Math.min(s.from + (now - s.at), this.duration);
    if (this.spans.length && now < this.spans[0].at) return this.spans[0].from; // count-in
    return this.cursor.pos;
  }

  private spanAt(t: number): Span | undefined {
    for (const s of this.spans) if (t >= s.at && t < s.at + (s.to - s.from)) return s;
    return undefined;
  }

  // ---- planning -------------------------------------------------------------

  private tick() {
    if (!this.playing) return;
    const now = this.ctx.currentTime;
    if (this.fadeStop !== null && now >= this.fadeStop) {
      this.paused = 0;
      this.stop(false);
      this.onEnded?.();
      this.onChange?.();
      return;
    }
    // drop spans that are over
    this.spans = this.spans.filter((s) => s.at + (s.to - s.from) > now - 0.5);
    this.plan();
    this.scheduleClicks(now + 0.15);
    const arrOver = this.arrangement && !this.arrangement[this.block];
    if (!this.pendingPass && (arrOver || (!this.arrangement && this.cursor.pos >= this.stopAt - 0.001)) && now >= this.cursor.at) {
      this.playing = false;
      this.stop(false);
      if (this.arrangement) {
        this.block = 0;
        this.passes = 0;
        this.paused = this.arrangement[0].start;
      } else this.paused = this.startAt; // ready to play the song again from its start
      this.onEnded?.();
      this.onChange?.();
    }
  }

  /** Redo everything not yet heard, from now (after the loops changed). */
  private replan(relocate = false) {
    const at = this.ctx.currentTime + 0.03;
    const span = this.spanAt(at);
    const coming = this.heardSpan();
    if (!span && (coming ? coming.at > at : !this.pendingPass && this.cursor.at > at)) {
      // still counting in: keep the count, and start when the music was going to start
      if (coming) {
        this.cursor = { pos: coming.from, at: coming.at };
        if (this.arrangement && coming.loop >= 0) this.block = Math.min(coming.loop, this.arrangement.length - 1);
        for (const x of this.spans) this.kill(x, this.ctx.currentTime);
        this.spans = [];
        this.pendingPass = false;
      }
      const b = this.arrangement?.[this.block];
      if (b && (this.cursor.pos < b.start - 0.001 || this.cursor.pos >= b.end - 0.01)) this.cursor.pos = b.start;
      this.plan();
      return;
    }
    let pos = span ? span.from + (at - span.at) : this.cursor.pos;
    if (this.arrangement) {
      const s = span ?? coming;
      if (s && s.loop >= 0) {
        this.block = Math.min(s.loop, this.arrangement.length - 1);
        this.passes = s.pass ?? 0;
      }
      const b = this.arrangement[this.block];
      if (relocate && b && (pos < b.start || pos >= b.end)) pos = b.start;
    }
    this.cutAt(at);
    this.cursor = { pos, at };
    this.pendingPass = false;
    this.plan();
  }

  /** Stop what would play from ctx time `t` on, with a short fade. */
  private stopClicks(from: number) {
    const keep = [];
    for (const c of this.clicks) {
      if (c.t >= from) {
        try {
          c.osc.stop();
        } catch {
          /* not started */
        }
      } else keep.push(c);
    }
    this.clicks = keep;
  }

  private cutAt(t: number) {
    this.stopClicks(t);
    this.clickedUntil = Math.min(this.clickedUntil, t);
    const keep: Span[] = [];
    for (const s of this.spans) {
      if (s.at >= t) this.kill(s, t);
      else if (s.at + (s.to - s.from) > t) {
        this.kill(s, t);
        s.to = s.from + (t - s.at);
        keep.push(s);
      } else keep.push(s);
    }
    this.spans = keep;
  }

  private kill(s: Span, t: number) {
    const when = Math.max(t, this.ctx.currentTime);
    for (const g of s.gains) {
      g.gain.cancelScheduledValues(when);
      g.gain.setValueAtTime(1, Math.max(when - EDGE, this.ctx.currentTime));
      g.gain.linearRampToValueAtTime(0, when);
    }
    for (const src of s.sources) {
      try {
        src.stop(when + 0.001);
      } catch {
        /* already stopped */
      }
    }
  }

  private plan() {
    if (this.arrangement) return this.planArrangement();
    const horizon = this.ctx.currentTime + LOOKAHEAD;
    let guard = 0;
    while (this.playing && this.cursor.at < horizon && guard++ < 50) {
      const loop = this.loopsOn ? this.loops[this.active] : undefined;
      if (this.pendingPass) {
        this.pendingPass = false;
        if (loop) this.afterPass(loop);
        continue;
      }
      const { pos, at } = this.cursor;
      if (pos >= this.stopAt - 0.001) break;
      if (loop && pos < loop.end - 0.001) {
        if (loop.fade > 0 && this.fadeStop === null) this.startFade(at + Math.max(0, loop.start - pos), loop.fade);
        this.addSpan(pos, loop.end, at);
        this.cursor = { pos: loop.end, at: at + (loop.end - pos) };
        this.pendingPass = true;
      } else {
        // past the active loop, or none left: play to the end of the song
        this.addSpan(pos, this.stopAt, at);
        this.cursor = { pos: this.stopAt, at: at + (this.stopAt - pos) };
      }
    }
  }

  // ---- advanced mode: the arrangement ----------------------------------------

  /** New arrangement (or null for normal loops). Playback goes on with it from now. */
  setArrangement(blocks: ArrBlock[] | null) {
    const was = this.arrangement;
    const now = blocks && blocks.length ? blocks.filter((b) => b.end - b.start > 0.05) : null;
    this.arrangement = now && now.length ? now : null;
    if (this.playing && was && now && was.length === now.length && was.every((b, i) => b.id === now[i].id && b.start === now[i].start && b.end === now[i].end) && this.redrawAutos()) {
      this.onChange?.(); // drawing while it plays: no gap, no re-plan
      return;
    }
    let relocate = false;
    if (!was && this.arrangement) {
      // sections switched on: go on in the block that holds this spot, else the first
      const pos = this.position();
      this.block = Math.max(0, this.arrangement.findIndex((b) => pos >= b.start && pos < b.end));
      this.passes = 0;
      for (const s of this.spans) s.loop = -1;
      relocate = true;
    } else if (was && this.arrangement) {
      const heard = was[this.blockNow()];
      relocate = !!heard && !this.arrangement.some((b) => b.id === heard.id);
      // the same block may sit elsewhere now (moved, or another arrangement): follow it
      const to = was.map((b, i) => this.samePlace(b, i, was));
      for (const s of this.spans) if (s.loop >= 0) s.loop = to[s.loop] ?? 0;
      this.block = this.block < was.length ? to[this.block] : this.playing ? this.arrangement.length : 0;
    }
    if (!this.playing && was && this.arrangement && !this.arrangement.some((b) => was.some((w) => w.id === b.id))) {
      // another arrangement picked while stopped: ready from its top
      this.block = 0;
      this.passes = 0;
      this.paused = this.arrangement[0].start;
    }
    if (this.arrangement) this.active = -1;
    if (this.playing && (was || this.arrangement)) this.replan(relocate);
    this.onChange?.();
  }

  /** where block `b` (number i before) is in the arrangement now: itself, else the
   *  same use of its section (1st chorus → 1st chorus), else the same number */
  private samePlace(b: ArrBlock, i: number, was: ArrBlock[]): number {
    const arr = this.arrangement!;
    const id = arr.findIndex((x) => x.id === b.id);
    if (id >= 0) return id;
    const nth = was.slice(0, i).filter((x) => x.section === b.section).length;
    const uses = arr.flatMap((x, k) => (b.section && x.section === b.section ? [k] : []));
    return uses.length ? uses[Math.min(nth, uses.length - 1)] : Math.min(i, arr.length - 1);
  }

  /** Schedule a drawn line on `p` from ctx time `from` to `until`; `blockAt` is when the
   *  block's start would be (u = 0). A step is spread over 5 ms, so it never clicks. */
  private drawLine(p: AudioParam, param: AutoParam, block: ArrBlock, pts: { u: number; v: number }[] | undefined, from: number, blockAt: number, until: number) {
    const w = block.end - block.start;
    const at = (t: number) => (pts?.length ? autoAt(pts, (t - blockAt) / w) : AUTO_DEFAULT[param]);
    const val = (v: number) => (param === "filter" ? Math.min(filterHz(v), this.ctx.sampleRate / 2) : param === "pan" ? 2 * v - 1 : v);
    const ramp = (v: number, t: number) => (param === "filter" ? p.exponentialRampToValueAtTime(val(v), t) : p.linearRampToValueAtTime(val(v), t));
    p.cancelScheduledValues(from);
    p.setValueAtTime(val(at(from)), from);
    if (!pts?.length) return;
    let last = from;
    for (const q of pts) {
      const t = Math.max(blockAt + q.u * w, last + 0.005);
      if (blockAt + q.u * w > from && t < until) {
        ramp(q.v, t);
        last = t;
      }
    }
    ramp(at(until), Math.max(until, last + 0.005));
  }

  /** Only the drawn lines changed (same blocks): apply them to what is playing, no
   *  re-plan. False if a filter or pan was drawn for the first time (needs a re-plan). */
  private redrawAutos(): boolean {
    const now = this.ctx.currentTime + 0.01;
    const live = this.spans.filter((sp) => sp.autos && this.arrangement?.[sp.loop] && sp.at + (sp.to - sp.from) > now);
    for (const sp of live)
      for (const id of Object.keys(sp.autos!)) {
        const auto = this.arrangement![sp.loop].auto;
        if ((auto[`${id}:filter`]?.length && !sp.filters?.[id]) || (auto[`${id}:pan`]?.length && !sp.pans?.[id])) return false;
      }
    for (const sp of live) {
      const b = this.arrangement![sp.loop];
      const end = sp.at + (sp.to - sp.from);
      const blockAt = sp.at - (sp.from - b.start);
      const from = Math.max(now, sp.at);
      for (const [id, a] of Object.entries(sp.autos!)) this.drawLine(a.gain, "volume", b, b.auto[id], from, blockAt, end);
      for (const [id, f] of Object.entries(sp.filters ?? {})) this.drawLine(f.frequency, "filter", b, b.auto[`${id}:filter`], from, blockAt, end);
      for (const [id, q] of Object.entries(sp.pans ?? {})) this.drawLine(q.pan, "pan", b, b.auto[`${id}:pan`], from, blockAt, end);
    }
    return true;
  }

  /** Go to block i: at the next bar line while playing, at once when stopped. */
  jumpToBlock(i: number) {
    const b = this.arrangement?.[i];
    if (!b) return;
    this.forget();
    if (!this.playing) {
      this.block = i;
      this.passes = 0;
      this.paused = b.start;
      this.onChange?.();
      return;
    }
    const at = this.nextBarTime();
    this.cutAt(at);
    this.block = i;
    this.passes = 0;
    this.cueing = false;
    this.pendingPass = false;
    this.cursor = { pos: b.start, at };
    this.plan();
    this.onChange?.();
  }

  /** the block heard now */
  blockNow(): number {
    if (!this.playing) return this.block;
    const s = this.heardSpan();
    return s && s.loop >= 0 ? s.loop : this.block;
  }

  private planArrangement() {
    const arr = this.arrangement!;
    const horizon = this.ctx.currentTime + LOOKAHEAD;
    let guard = 0;
    while (this.playing && this.cursor.at < horizon && guard++ < 50) {
      if (this.pendingPass) {
        this.pendingPass = false;
        this.nextBlock(this.cursor.at);
        continue;
      }
      const b = arr[this.block];
      if (!b) {
        this.cursor = { pos: this.stopAt, at: this.cursor.at };
        break;
      }
      const { pos, at } = this.cursor;
      if (pos < b.start - 0.001 || pos >= b.end - 0.001) {
        // landed outside the block (e.g. it was edited): go to its start
        if (pos >= b.end - 0.001) this.nextBlock(at);
        else this.cursor = { pos: b.start, at };
        continue;
      }
      this.addSpan(pos, b.end, at, this.block, b);
      // what follows is decided only when the end is near, so Enter during the pass counts
      this.cursor = { pos: b.end, at: at + (b.end - pos) };
      this.pendingPass = true;
    }
  }

  /** After a pass (already counted): does the same part play again? */
  private anotherPass(times: number, vamp = times <= 0): boolean {
    if (this.blockOnly && this.arrangement) return true;
    if (this.finishing) return false;
    if (this.holding || (!this.cueing && (vamp || this.passes < times))) return true;
    if (this.extra <= 0) return false;
    this.extra -= 1;
    this.passes -= 1; // the extra one is shown as the last one again
    this.cueing = false;
    return true;
  }

  /** A plain beat from the speakers, to set the earphones on the tablets by ear. */
  beat: { at: number; period: number; n: number } | null = null;
  private beatNodes: OscillatorNode[] = [];
  async startBeat(period = 0.6, n = 100) {
    if (this.playing) return;
    if (this.ctx.state === "suspended") await this.ctx.resume();
    this.stopBeat();
    const at = this.ctx.currentTime + 0.5;
    this.beat = { at, period, n };
    for (let i = 0; i < n; i++) {
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      const t = at + i * period;
      osc.frequency.value = i % 4 === 0 ? 1760 : 1320;
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(0.6, t + 0.002);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
      osc.connect(env).connect(this.out.music);
      osc.start(t);
      osc.stop(t + 0.06);
      this.beatNodes.push(osc);
    }
    this.beatNodes[n - 1].onended = () => this.stopBeat();
    this.onChange?.();
  }
  stopBeat() {
    if (!this.beat) return;
    this.beat = null;
    for (const o of this.beatNodes) {
      o.onended = null;
      o.stop();
    }
    this.beatNodes = [];
    this.onChange?.();
  }

  /** What will be heard from now on, as far as it is known: the tablets go on with it when
   *  they lose the laptop for a while. Anything pressed here changes it. */
  forecast(most = 64, seconds = 900): Stretch[] {
    if (!this.playing) return [];
    const now = this.ctx.currentTime;
    const until = this.pauseAt ?? Infinity;
    const out: Stretch[] = this.spans
      .filter((s) => s.at + (s.to - s.from) > now)
      .sort((a, b) => a.at - b.at)
      .map((s) => ({ at: s.at, from: s.from, to: s.to, part: s.loop, pass: s.pass ?? 0 }));
    // play the rest through on paper, with the same rules as the real thing
    const keep = { block: this.block, passes: this.passes, cueing: this.cueing, extra: this.extra, finishing: this.finishing, active: this.active, cursor: this.cursor };
    const quiet = this.onChange;
    this.onChange = null;
    let pending = this.pendingPass;
    let guard = 0;
    while (out.length < most && this.cursor.at < now + seconds && guard++ < most * 3) {
      const loop = !this.arrangement && this.loopsOn ? this.loops[this.active] : undefined;
      if (pending) {
        pending = false;
        if (this.arrangement) this.stepBlock(this.cursor.at);
        else if (loop) this.stepLoop(loop);
        continue;
      }
      const { pos, at } = this.cursor;
      const b = this.arrangement?.[this.block];
      if (this.arrangement ? !b : pos >= this.stopAt - 0.001) break;
      const to = b ? b.end : loop && pos < loop.end - 0.001 ? loop.end : this.stopAt;
      if (to - pos > 0.0005) out.push({ at, from: pos, to, part: b ? this.block : this.active, pass: this.passes });
      this.cursor = { pos: to, at: at + Math.max(0, to - pos) };
      pending = !!b || (!!loop && to === loop.end);
    }
    Object.assign(this, keep);
    this.onChange = quiet;
    return out.filter((s) => s.at < until).map((s) => (s.at + (s.to - s.from) > until ? { ...s, to: s.from + (until - s.at) } : s));
  }

  /** ms since 1970 when ctx time `t` is heard from the speakers */
  heardAt(t: number): number {
    const o = this.ctx.getOutputTimestamp?.();
    const wait = this.out.setup.mode === "other" ? Math.max(0, this.out.setup.wait) : 0;
    // getOutputTimestamp: which moment of the audio leaves the PC at which moment
    if (o?.contextTime && o.performanceTime) return performance.timeOrigin + o.performanceTime + (t - o.contextTime) * 1000 + wait;
    return performance.timeOrigin + performance.now() + (t - this.ctx.currentTime + (this.ctx.outputLatency || this.ctx.baseLatency || 0)) * 1000 + wait;
  }

  private nextBlock(at: number) {
    this.stepBlock(at);
    queueMicrotask(() => this.onChange?.());
  }

  private stepBlock(at: number) {
    const arr = this.arrangement!;
    this.passes += 1;
    if (!this.anotherPass(arr[this.block]?.repeats ?? 1)) {
      this.block = this.finishing && !this.blockOnly ? arr.length : this.block + 1;
      this.passes = 0;
      this.cueing = false;
      this.finishing = false;
    }
    const b = arr[this.block];
    if (b) this.cursor = { pos: b.start, at };
    else this.cursor = { pos: this.stopAt, at }; // the arrangement is over
  }

  /** At the end of a pass of `loop`: loop again, or move on to the next loop. */
  private afterPass(loop: LiveLoop) {
    const was = this.active;
    this.stepLoop(loop);
    // with no loop left the song continues from the end of this loop
    if (this.active !== was) queueMicrotask(() => this.onChange?.());
  }

  private stepLoop(loop: LiveLoop) {
    this.passes += 1;
    if (this.anotherPass(loop.repeats, loop.repeats <= 0 || loop.fade > 0)) {
      this.cursor = { pos: loop.start, at: this.cursor.at };
      return;
    }
    this.cueing = false;
    this.passes = 0;
    if (this.finishing) {
      this.finishing = false;
      this.active = -1;
      this.cursor = { pos: this.stopAt, at: this.cursor.at };
      return;
    }
    const next = this.active + 1 < this.loops.length ? this.active + 1 : -1;
    this.active = next;
    if (next >= 0) this.cursor = { pos: this.loops[next].start, at: this.cursor.at };
  }

  private startFade(at: number, seconds: number) {
    const g = this.fade.offset;
    g.cancelScheduledValues(at);
    g.setValueAtTime(1, at);
    g.linearRampToValueAtTime(0.0001, at + seconds);
    this.fadeStop = at + seconds;
  }

  /** short fades at both edges: a jump never clicks */
  private edges(p: AudioParam, at: number, len: number) {
    p.setValueAtTime(0, at);
    p.linearRampToValueAtTime(1, at + EDGE);
    p.setValueAtTime(1, Math.max(at + EDGE, at + len - EDGE));
    p.linearRampToValueAtTime(0, at + len);
  }

  /** The drawn lines of one stem in one block as audio nodes: volume, then filter and
   *  pan if they are drawn. Used by playback and by the export, so both sound the same. */
  private blockChain(ctx: BaseAudioContext, id: string, block: ArrBlock, from: number, blockAt: number, until: number) {
    const line = (p: AudioParam, param: AutoParam) => this.drawLine(p, param, block, block.auto[autoKey(id, param)], from, blockAt, until);
    const volume = ctx.createGain();
    line(volume.gain, "volume");
    let out: AudioNode = volume;
    let filter: BiquadFilterNode | undefined;
    let pan: StereoPannerNode | undefined;
    if (block.auto[`${id}:filter`]?.length) {
      filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.Q.value = 0.7;
      line(filter.frequency, "filter");
      out = out.connect(filter);
    }
    if (block.auto[`${id}:pan`]?.length) {
      pan = ctx.createStereoPanner();
      line(pan.pan, "pan");
      out = out.connect(pan);
    }
    return { volume, filter, pan, out };
  }

  // ---- export -----------------------------------------------------------------

  /** The arrangement as one 32-bit float WAV, as it plays: order, repeats, levels, mutes
   *  and drawn lines, without the clicks and what only the band's earphones get. A block on hold plays `holds` times. Rendered block by
   *  block, so a long song needs little memory, and playback is left alone.
   *  Null if `cancelled` says so. `peak` can be over 1: the caller turns it down. */
  async renderArrangement(holds: number, onProgress: (done: number) => void, cancelled: () => boolean): Promise<{ wav: Blob; peak: number; seconds: number } | null> {
    const rate = this.ctx.sampleRate;
    const blocks = (this.arrangement ?? []).map((b) => ({ ...b, times: (b.repeats ?? 1) > 0 ? (b.repeats ?? 1) : Math.max(1, holds) }));
    // levels as they are now, so a fader moved during the export doesn't change half of it
    const stems = [...this.channels].filter(([id, ch]) => this.audible(id) && !(ch.level.ears && this.out.setup.mode !== "same")).map(([id, ch]) => ({ id, buffer: ch.buffer, gain: ch.level.volume * ch.base }));
    const parts: BlobPart[] = [];
    let frames = 0;
    let time = 0; // exact end of what is written: rounding never adds up
    let peak = 0;
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      const len = b.end - b.start;
      const off = new OfflineAudioContext(2, Math.ceil(len * rate) + 1, rate);
      for (const s of stems) {
        const part = Math.min(b.end, s.buffer.duration) - b.start;
        if (part <= 0) continue;
        const src = off.createBufferSource();
        src.buffer = s.buffer;
        const edge = off.createGain();
        const level = off.createGain();
        level.gain.value = s.gain;
        const c = this.blockChain(off, s.id, b, 0, 0, part);
        src.connect(edge).connect(c.volume);
        c.out.connect(level).connect(off.destination);
        this.edges(edge.gain, 0, part);
        src.start(0, b.start, part);
      }
      const out = await off.startRendering();
      if (cancelled()) return null;
      const l = out.getChannelData(0);
      const r = out.getChannelData(1);
      const both = new Float32Array(l.length * 2);
      for (let k = 0; k < l.length; k++) {
        both[2 * k] = l[k];
        both[2 * k + 1] = r[k];
        peak = Math.max(peak, Math.abs(l[k]), Math.abs(r[k]));
      }
      for (let n = 0; n < b.times; n++) {
        time += len;
        const count = Math.min(Math.round(time * rate) - frames, l.length);
        parts.push(new Blob([both.subarray(0, count * 2)]));
        frames += count;
      }
      onProgress((i + 1) / blocks.length);
    }
    return { wav: new Blob([floatWavHeader(frames, rate), ...parts], { type: "audio/wav" }), peak, seconds: frames / rate };
  }

  private addSpan(from: number, to: number, at: number, blockIdx = -1, block?: ArrBlock) {
    if (!block) to = Math.min(to, this.stopAt);
    if (to - from <= 0.0005) return;
    const span: Span = { from, to, at, loop: block ? blockIdx : this.active, sources: [], gains: [], pass: this.passes };
    for (const [id, ch] of this.channels) {
      if (from >= ch.buffer.duration) continue;
      const src = this.ctx.createBufferSource();
      src.buffer = ch.buffer;
      const g = this.ctx.createGain();
      const startAt = Math.max(at, this.ctx.currentTime);
      const into = from + (startAt - at);
      const len = Math.min(to, ch.buffer.duration) - into;
      if (len <= 0) continue;
      if (block) {
        // this block's lines for the stem, on the audio clock
        const c = this.blockChain(this.ctx, id, block, startAt, startAt - (into - block.start), startAt + len);
        (span.autos ??= {})[id] = c.volume;
        if (c.filter) (span.filters ??= {})[id] = c.filter;
        if (c.pan) (span.pans ??= {})[id] = c.pan;
        src.connect(g).connect(c.volume);
        c.out.connect(ch.gain);
      } else src.connect(g).connect(ch.gain);
      this.edges(g.gain, startAt, len);
      src.start(startAt, into, len);
      span.sources.push(src);
      span.gains.push(g);
    }
    this.spans.push(span);
  }

  // ---- metronome --------------------------------------------------------------

  private scheduleClicks(until: number) {
    if (!this.metro.on || this.metro.period <= 0) {
      this.clickedUntil = Math.max(this.clickedUntil, until);
      return;
    }
    const { period, offset, beatsPerBar } = this.metro;
    for (const s of this.spans) {
      const t0 = Math.max(s.at, this.clickedUntil);
      const t1 = Math.min(s.at + (s.to - s.from), until);
      if (t1 <= t0) continue;
      const p0 = s.from + (t0 - s.at);
      const p1 = s.from + (t1 - s.at);
      let k = Math.ceil((p0 - offset) / period - 1e-6);
      for (;;) {
        const beat = offset + k * period;
        if (beat >= p1) break;
        if (beat >= 0) this.click(s.at + (beat - s.from), ((k % beatsPerBar) + beatsPerBar) % beatsPerBar === 0);
        k++;
      }
    }
    this.clickedUntil = Math.max(this.clickedUntil, until);
  }

  private click(at: number, accent: boolean, loud = false) {
    if (this.sound !== "click") return this.drum(Math.max(at, this.ctx.currentTime), accent, loud);
    const t = Math.max(at, this.ctx.currentTime);
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.frequency.value = accent ? 1760 : 1320;
    const v = this.metro.volume * (accent || loud ? 1 : 0.6);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(v, t + 0.002);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    osc.connect(env).connect(this.metroGain);
    osc.start(t);
    osc.stop(t + 0.06);
    const entry = { osc, t };
    this.clicks.push(entry);
    osc.onended = () => (this.clicks = this.clicks.filter((c) => c !== entry));
  }

  /** hi-hat, snare and sticks, made from noise and tones (no samples to ship) */
  private drum(t: number, accent: boolean, loud: boolean) {
    const ctx = this.ctx;
    if (!this.noise) {
      const n = Math.floor(ctx.sampleRate * 0.5);
      this.noise = ctx.createBuffer(1, n, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      let seed = 1;
      for (let i = 0; i < n; i++) {
        seed = (seed * 16807) % 2147483647;
        d[i] = (seed / 2147483647) * 2 - 1;
      }
    }
    const v = this.metro.volume * (accent || loud ? 1 : 0.65);
    const out = ctx.createGain();
    out.connect(this.metroGain);
    const track = (node: AudioScheduledSourceNode, len: number) => {
      node.start(t);
      node.stop(t + len);
      const entry = { osc: node, t };
      this.clicks.push(entry);
      node.onended = () => (this.clicks = this.clicks.filter((c) => c !== entry));
    };
    const noise = (filter: BiquadFilterType, freq: number, q: number, gain: number, decay: number) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      const f = ctx.createBiquadFilter();
      f.type = filter;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(gain, t + 0.001);
      g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
      src.connect(f).connect(g).connect(out);
      track(src, decay + 0.02);
    };
    const tone = (type: OscillatorType, freq: number, endFreq: number, gain: number, decay: number) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(freq, t);
      o.frequency.exponentialRampToValueAtTime(endFreq, t + decay);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(gain, t + 0.001);
      g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
      o.connect(g).connect(out);
      track(o, decay + 0.02);
    };
    if (this.sound === "hihat") {
      // closed hat; the first beat of the bar a little longer (half-open)
      noise("highpass", 7000, 0.7, v * 1.4, accent ? 0.11 : 0.05);
    } else if (this.sound === "snare") {
      noise("bandpass", 1900, 0.7, v * (accent ? 1.6 : 1.2), accent ? 0.2 : 0.15);
      tone("triangle", accent ? 220 : 190, 140, v * 0.7, 0.1);
    } else {
      // sticks (cross-stick / woodblock): short and dry, higher on the 1
      tone("sine", accent ? 2600 : 2100, accent ? 2400 : 1900, v * 0.9, 0.035);
      noise("bandpass", accent ? 3200 : 2700, 6, v * 0.8, 0.025);
    }
  }

  setMetronome(on: boolean, period: number, offset: number, beatsPerBar: number) {
    this.metro = { ...this.metro, on, period, offset, beatsPerBar };
    this.clickedUntil = this.ctx.currentTime + 0.02;
  }

  dispose() {
    this.stop();
    this.out.close();
    this.ctx.close();
  }
}

export type ClickSound = "click" | "hihat" | "snare" | "sticks";

/** header of a stereo 32-bit float WAV */
function floatWavHeader(frames: number, rate: number): ArrayBuffer {
  const h = new DataView(new ArrayBuffer(44));
  const text = (at: number, s: string) => [...s].forEach((c, i) => h.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF");
  h.setUint32(4, 36 + frames * 8, true);
  text(8, "WAVEfmt ");
  h.setUint32(16, 16, true);
  h.setUint16(20, 3, true); // float
  h.setUint16(22, 2, true);
  h.setUint32(24, rate, true);
  h.setUint32(28, rate * 8, true);
  h.setUint16(32, 8, true);
  h.setUint16(34, 32, true);
  text(36, "data");
  h.setUint32(40, frames * 8, true);
  return h.buffer;
}
