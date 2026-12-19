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

  constructor() {
    this.ctx = new AudioContext({ sampleRate: 44100, latencyHint: "interactive" });
    this.master = this.ctx.createGain();
    this.master.connect(this.ctx.destination);
  }

  private channel(id: string): Channel {
    let ch = this.channels.get(id);
    if (!ch) {
      const gain = this.ctx.createGain();
      const panner = this.ctx.createStereoPanner();
      gain.connect(panner).connect(this.master);
      ch = { segments: [], gain, panner, state: { volume: 1, pan: 0, solo: false, mute: false } };
      this.channels.set(id, ch);
      this.applyLevels();
    }
    return ch;
  }

  /** Load a whole stem. */
  async load(id: string, url: string): Promise<void> {
    await this.addSegment(id, url, 0);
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
    const s = this.channels.get(id)!.state;
    return anySolo ? s.solo && !s.mute : !s.mute;
  }

  private applyLevels() {
    const t = this.ctx.currentTime;
    for (const [id, ch] of this.channels) {
      const level = this.audible(id) ? ch.state.volume : 0;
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
  }

  /** Call regularly: stops at the end of the song. */
  tick(): void {
    if (this.playing && this.position() >= this.duration - 0.005) {
      this.playing = false;
      this.offset = this.duration;
      this.stopSources();
      this.onEnded?.();
    }
  }

  pause() {
    if (!this.playing) return;
    this.offset = this.position();
    this.playing = false;
    this.stopSources();
  }

  seek(sec: number) {
    if (this.playing) this.play(sec);
    else this.offset = Math.max(0, Math.min(sec, this.duration));
  }

  private stopSources() {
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
    this.stopSources();
    this.channels.clear();
    this.ctx.close();
  }
}
