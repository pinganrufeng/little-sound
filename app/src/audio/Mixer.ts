// Plays all stems in sync with per-stem volume, pan, solo and mute (Web Audio).
// Each stem is a list of segments: one segment for a finished split, or one per
// block while the song is still splitting ("listen while it splits").

export interface StemState {
  volume: number; // 0..1.5
  pan: number; // -1..1
  solo: boolean;
  mute: boolean;
}

interface Segment {
  start: number; // seconds into the song
  buffer: AudioBuffer;
  source: AudioBufferSourceNode | null;
}

interface Channel {
  base: number; // stems stored turned down are turned back up by this
  segments: Segment[];
  gain: GainNode;
  panner: StereoPannerNode;
  state: StemState;
}

export class Mixer {
  ctx: AudioContext;
  private master: GainNode;
  private channels = new Map<string, Channel>();
  private startedAt = 0; // ctx time when playback (re)started
  private offset = 0; // song position at startedAt
  playing = false;
  duration = 0;
  onEnded: (() => void) | null = null;
  // metronome: clicks on a beat grid (song seconds), independent of the stems
  private metro = { on: false, bpm: 120, offset: 0, volume: 0.8 };
  private nextBeat: number | null = null;
  private metroTimer: number | null = null;
  private metroGain: GainNode;
  private clicks: OscillatorNode[] = [];

  constructor() {
    this.ctx = new AudioContext({ sampleRate: 44100, latencyHint: "interactive" });
    this.master = this.ctx.createGain();
    this.master.connect(this.ctx.destination);
    this.metroGain = this.ctx.createGain();
    this.metroGain.connect(this.ctx.destination);
  }

  /** Turn the metronome on or off and set its grid: beats every 60/bpm s from `offset`. */
  setMetronome(on: boolean, bpm: number, offset: number) {
    this.metro = { ...this.metro, on, bpm, offset };
    this.nextBeat = null;
    this.updateMetroTimer();
  }

  private updateMetroTimer() {
    const want = this.playing && this.metro.on && this.metro.bpm > 0;
    if (want && this.metroTimer === null) this.metroTimer = window.setInterval(() => this.metroTick(), 25);
    if (!want && this.metroTimer !== null) {
      window.clearInterval(this.metroTimer);
      this.metroTimer = null;
    }
  }

  /** Schedule the clicks due in the next 150 ms (a look-ahead scheduler). */
  private metroTick() {
    if (!this.playing || !this.metro.on) return;
    const period = 60 / this.metro.bpm;
    const pos = this.position();
    if (this.nextBeat === null) this.nextBeat = Math.ceil((pos - this.metro.offset) / period - 1e-6);
    for (;;) {
      const beatTime = this.metro.offset + this.nextBeat * period;
      if (beatTime > pos + 0.15 || beatTime > this.duration) break;
      if (beatTime >= pos - 0.02) this.click(this.startedAt + (beatTime - this.offset), ((this.nextBeat % 4) + 4) % 4 === 0);
      this.nextBeat++;
    }
  }

  private click(at: number, accent: boolean) {
    const t = Math.max(at, this.ctx.currentTime);
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.frequency.value = accent ? 1760 : 1320;
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(this.metro.volume * (accent ? 1 : 0.6), t + 0.002);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    osc.connect(env).connect(this.metroGain);
    osc.start(t);
    osc.stop(t + 0.06);
    this.clicks.push(osc);
    osc.onended = () => (this.clicks = this.clicks.filter((c) => c !== osc));
  }

  /** Replace every stem's audio at once (e.g. a tempo-changed copy) and carry on from `pos`. */
  async swap(urls: Record<string, string>, pos: number): Promise<void> {
    const buffers = await Promise.all(
      Object.entries(urls).map(async ([id, url]) => {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`could not load ${id}`);
        return [id, await this.ctx.decodeAudioData(await res.arrayBuffer())] as const;
      }),
    );
    const wasPlaying = this.playing;
    this.stopSources();
    this.duration = 0;
    for (const [id, buffer] of buffers) {
      const ch = this.channel(id);
      ch.segments = [{ start: 0, buffer, source: null }];
      this.duration = Math.max(this.duration, buffer.duration);
    }
    this.nextBeat = null;
    if (wasPlaying) await this.play(Math.min(pos, this.duration - 0.05));
    else this.offset = Math.max(0, Math.min(pos, this.duration));
  }

  private channel(id: string): Channel {
    let ch = this.channels.get(id);
    if (!ch) {
      const gain = this.ctx.createGain();
      const panner = this.ctx.createStereoPanner();
      gain.connect(panner).connect(this.master);
      ch = { base: 1, segments: [], gain, panner, state: { volume: 1, pan: 0, solo: false, mute: false } };
      this.channels.set(id, ch);
      this.applyLevels();
    }
    return ch;
  }

  /** Load a whole stem. `base`: gain for a stem stored turned down. */
  async load(id: string, url: string, base = 1): Promise<void> {
    this.channel(id).base = base;
    await this.addSegment(id, url, 0);
    this.applyLevels();
  }

  /** Add part of a stem that starts `start` seconds into the song; plays at once if due. */
  async addSegment(id: string, url: string, start: number): Promise<void> {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`could not load ${id}`);
    const buffer = await this.ctx.decodeAudioData(await res.arrayBuffer());
    const ch = this.channel(id);
    const seg: Segment = { start, buffer, source: null };
    ch.segments.push(seg);
    this.duration = Math.max(this.duration, start + buffer.duration);
    if (this.playing) this.schedule(ch, seg, this.position());
  }

  /** Seconds from the start that every stem can play. */
  readyUntil(): number {
    let ready = Infinity;
    for (const ch of this.channels.values()) {
      const segs = [...ch.segments].sort((a, b) => a.start - b.start);
      let end = 0;
      for (const s of segs) if (s.start <= end + 0.01) end = Math.max(end, s.start + s.buffer.duration);
      ready = Math.min(ready, end);
    }
    return ready === Infinity ? 0 : ready;
  }

  get ids(): string[] {
    return [...this.channels.keys()];
  }

  state(id: string): StemState {
    return { ...this.channels.get(id)!.state };
  }

  set(id: string, patch: Partial<StemState>) {
    const ch = this.channels.get(id);
    if (!ch) return;
    Object.assign(ch.state, patch);
    this.applyLevels();
  }

  /** Is this stem heard right now, given solo and mute on all stems? */
  audible(id: string): boolean {
    const anySolo = [...this.channels.values()].some((c) => c.state.solo);
    const s = this.channels.get(id)?.state;
    if (!s) return !anySolo; // a stem that is still on its way (the song's stems just changed)
    return anySolo ? s.solo && !s.mute : !s.mute;
  }

  private applyLevels() {
    const t = this.ctx.currentTime;
    for (const [id, ch] of this.channels) {
      const level = this.audible(id) ? ch.state.volume * ch.base : 0;
      ch.gain.gain.setTargetAtTime(level, t, 0.015); // smooth, no clicks
      ch.panner.pan.setTargetAtTime(ch.state.pan, t, 0.015);
    }
  }

  position(): number {
    if (!this.playing) return this.offset;
    return Math.min(this.offset + (this.ctx.currentTime - this.startedAt), this.duration);
  }

  private schedule(ch: Channel, seg: Segment, from: number) {
    const end = seg.start + seg.buffer.duration;
    if (end <= from) return;
    const src = this.ctx.createBufferSource();
    src.buffer = seg.buffer;
    src.connect(ch.gain);
    const at = this.startedAt + Math.max(0, seg.start - this.offset);
    const into = Math.max(0, from - seg.start);
    src.start(Math.max(at, this.ctx.currentTime), into);
    seg.source = src;
  }

  async play(from?: number) {
    if (this.ctx.state === "suspended") await this.ctx.resume();
    this.stopSources();
    this.offset = Math.max(0, Math.min(from ?? this.offset, this.duration));
    if (this.offset >= this.duration - 0.01) this.offset = 0;
    this.startedAt = this.ctx.currentTime + 0.03;
    this.playing = true;
    for (const ch of this.channels.values()) for (const seg of ch.segments) this.schedule(ch, seg, this.offset);
    this.nextBeat = null;
    this.updateMetroTimer();
  }

  /** Call regularly: stops at the end of the song. */
  tick(): void {
    if (this.playing && this.position() >= this.duration - 0.005) {
      this.playing = false;
      this.offset = this.duration;
      this.stopSources();
      this.updateMetroTimer();
      this.onEnded?.();
    }
  }

  pause() {
    if (!this.playing) return;
    this.offset = this.position();
    this.playing = false;
    this.stopSources();
    this.updateMetroTimer();
  }

  seek(sec: number) {
    if (this.playing) this.play(sec);
    else this.offset = Math.max(0, Math.min(sec, this.duration));
  }

  private stopSources() {
    for (const c of this.clicks) {
      try {
        c.stop();
      } catch {
        /* not started */
      }
    }
    this.clicks = [];
    for (const ch of this.channels.values())
      for (const seg of ch.segments)
        if (seg.source) {
          try {
            seg.source.stop();
          } catch {
            /* already stopped */
          }
          seg.source.disconnect();
          seg.source = null;
        }
  }

  dispose() {
    this.playing = false;
    this.updateMetroTimer();
    this.stopSources();
    this.channels.clear();
    this.ctx.close();
  }
}
