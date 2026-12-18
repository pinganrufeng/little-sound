// Plays all stems in sync with per-stem volume, pan, solo and mute (Web Audio).

export interface StemState {
  volume: number; // 0..1.5
  pan: number; // -1..1
  solo: boolean;
  mute: boolean;
}

interface Channel {
  buffer: AudioBuffer;
  gain: GainNode;
  panner: StereoPannerNode;
  source: AudioBufferSourceNode | null;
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

  async load(id: string, url: string): Promise<void> {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`could not load ${id}`);
    const buffer = await this.ctx.decodeAudioData(await res.arrayBuffer());
    const gain = this.ctx.createGain();
    const panner = this.ctx.createStereoPanner();
    gain.connect(panner).connect(this.master);
    this.channels.set(id, { buffer, gain, panner, source: null, state: { volume: 1, pan: 0, solo: false, mute: false } });
    this.duration = Math.max(this.duration, buffer.duration);
    this.applyLevels();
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

  async play(from?: number) {
    if (this.ctx.state === "suspended") await this.ctx.resume();
    this.stopSources();
    this.offset = Math.max(0, Math.min(from ?? this.offset, this.duration));
    if (this.offset >= this.duration - 0.01) this.offset = 0;
    const when = this.ctx.currentTime + 0.03;
    let first = true;
    for (const ch of this.channels.values()) {
      const src = this.ctx.createBufferSource();
      src.buffer = ch.buffer;
      src.connect(ch.gain);
      src.start(when, this.offset);
      if (first) {
        src.onended = () => {
          if (ch.source === src && this.playing) {
            this.playing = false;
            this.offset = this.duration;
            this.onEnded?.();
          }
        };
        first = false;
      }
      ch.source = src;
    }
    this.startedAt = when;
    this.playing = true;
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
    for (const ch of this.channels.values()) {
      if (ch.source) {
        ch.source.onended = null;
        try {
          ch.source.stop();
        } catch {
          /* already stopped */
        }
        ch.source.disconnect();
        ch.source = null;
      }
    }
  }

  dispose() {
    this.stopSources();
    this.channels.clear();
    this.ctx.close();
  }
}
