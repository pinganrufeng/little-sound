/** Where the band's earphones are. The audience must not hear the click, so it (and any
 *  stem marked 🎧) can leave by another way than the music:
 *  - same:  everything on one output (the usual)
 *  - sides: a splitter cable on the headphone jack: click left, music right, both mono
 *  - four:  an audio interface with four outputs: music 1/2, earphones 3/4
 *  - other: a second output (another sound card, Bluetooth…) */
export type EarsMode = "same" | "sides" | "four" | "other";
export interface OutputSetup {
  mode: EarsMode;
  /** the second output ("other") */
  device: string;
  deviceName: string;
  /** how much music the earphones get with the click, 0..1 */
  music: number;
  /** ms the speakers wait for the earphones (below 0: the earphones wait) */
  wait: number;
}
export const SAME: OutputSetup = { mode: "same", device: "", deviceName: "", music: 0.5, wait: 0 };
/** ok, or why the earphones are silent (never played on the speakers instead) */
export type EarsState = "ok" | "gone" | "two" | "failed";

const KEY = "ls.outputs";

export function savedOutputs(): OutputSetup {
  try {
    return { ...SAME, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    return SAME;
  }
}

export function saveOutputs(setup: OutputSetup) {
  localStorage.setItem(KEY, JSON.stringify(setup));
}

/** The other outputs of the PC. The browser only names them once the microphone was
 *  allowed (a rule of the browser; nothing is recorded, it is closed again at once). */
export async function findOutputs(ask: boolean): Promise<MediaDeviceInfo[]> {
  const list = async () =>
    (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "audiooutput" && d.deviceId && !["default", "communications"].includes(d.deviceId));
  let found = await list();
  if (ask && !found.some((d) => d.label)) {
    const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
    try {
      found = await list();
    } finally {
      mic.getTracks().forEach((x) => x.stop());
    }
  }
  return found.filter((d) => d.label);
}

export class Outputs {
  /** what the audience hears */
  readonly music: GainNode;
  /** click, count-in and 🎧 stems */
  readonly ears: GainNode;
  state: EarsState = "ok";
  setup: OutputSetup = SAME;
  onState: (() => void) | null = null;
  private musicWait: DelayNode;
  private earsWait: DelayNode;
  private earsMusic: GainNode;
  /** everything the earphones get, or nothing while their output is missing */
  private earsOut: GainNode;
  private made: AudioNode[] = [];
  private element: HTMLAudioElement | null = null;
  private turn = 0;
  private closed = false;

  constructor(private ctx: AudioContext) {
    const stereo = () => {
      const g = ctx.createGain();
      g.channelCount = 2;
      g.channelCountMode = "explicit";
      return g;
    };
    this.music = stereo();
    this.ears = ctx.createGain();
    this.earsMusic = ctx.createGain();
    this.earsOut = stereo();
    this.musicWait = ctx.createDelay(0.5);
    this.earsWait = ctx.createDelay(0.5);
    this.music.connect(this.musicWait);
    this.music.connect(this.earsMusic).connect(this.earsOut);
    this.ears.connect(this.earsOut);
    this.earsOut.connect(this.earsWait);
    this.apply(SAME);
    navigator.mediaDevices?.addEventListener("devicechange", this.changed);
  }

  /** plugged in or out: look again */
  private changed = () => {
    if (this.setup.mode === "other" || this.setup.mode === "four") this.apply(this.setup, true);
  };

  get maxChannels(): number {
    return this.ctx.destination.maxChannelCount;
  }

  async apply(setup: OutputSetup, again = false): Promise<void> {
    const turn = ++this.turn;
    const before = this.setup;
    this.setup = setup;
    const same = setup.mode === "same";
    const wait = setup.mode === "other" ? setup.wait : 0; // one sound card has one clock
    this.earsMusic.gain.value = same ? 0 : setup.music;
    this.musicWait.delayTime.value = Math.max(0, wait) / 1000;
    this.earsWait.delayTime.value = Math.max(0, -wait) / 1000;
    // only a level or the timing moved: leave the wires alone, so nothing clicks
    if (this.made.length && this.state === "ok" && !again && before.mode === setup.mode && before.device === setup.device) return;

    const dest = this.ctx.destination;
    this.musicWait.disconnect();
    this.earsWait.disconnect();
    this.made.forEach((n) => n.disconnect());
    this.made = [];
    if (this.element) {
      this.element.pause();
      this.element.srcObject = null;
      this.element = null;
    }
    const four = setup.mode === "four" && dest.maxChannelCount >= 4;
    dest.channelCount = four ? 4 : Math.min(2, dest.maxChannelCount);
    dest.channelInterpretation = four ? "discrete" : "speakers";
    if (same) {
      this.musicWait.connect(dest);
      this.earsWait.connect(dest);
      this.made = [this.musicWait];
      return this.say("ok");
    }
    if (setup.mode === "sides") {
      const merge = this.ctx.createChannelMerger(2);
      for (const [from, side] of [[this.earsWait, 0], [this.musicWait, 1]] as const) {
        const mono = this.ctx.createGain();
        mono.channelCount = 1;
        mono.channelCountMode = "explicit";
        from.connect(mono).connect(merge, 0, side);
        this.made.push(mono);
      }
      merge.connect(dest);
      this.made.push(merge);
      return this.say("ok");
    }
    if (setup.mode === "four") {
      if (!four) {
        this.musicWait.connect(dest);
        this.made = [this.musicWait];
        return this.say("two");
      }
      const merge = this.ctx.createChannelMerger(4);
      [this.musicWait, this.earsWait].forEach((from, i) => {
        const stereo = this.ctx.createGain(); // one channel in becomes two
        stereo.channelCount = 2;
        stereo.channelCountMode = "explicit";
        const split = this.ctx.createChannelSplitter(2);
        from.connect(stereo).connect(split);
        split.connect(merge, 0, i * 2);
        split.connect(merge, 1, i * 2 + 1);
        this.made.push(stereo, split);
      });
      merge.connect(dest);
      this.made.push(merge);
      return this.say("ok");
    }
    // another output: its own little player, which also evens out the two clocks
    this.musicWait.connect(dest);
    this.made = [this.musicWait];
    let state: EarsState = "ok";
    try {
      // asks for the microphone again only if the PC forgot that it was allowed; the
      // name helps when the PC gave the same earphones a new id
      const found = setup.device ? await findOutputs(true) : [];
      const there = found.find((d) => d.deviceId === setup.device) ?? found.find((d) => d.label === setup.deviceName);
      if (turn !== this.turn || this.closed) return;
      if (!there) state = "gone";
      else {
        const stream = this.ctx.createMediaStreamDestination();
        const el = new Audio();
        await (el as HTMLAudioElement & { setSinkId(id: string): Promise<void> }).setSinkId(there.deviceId);
        if (turn !== this.turn || this.closed) return;
        el.srcObject = stream.stream;
        this.element = el;
        this.earsWait.connect(stream);
        this.made.push(stream);
        await el.play();
      }
    } catch {
      state = "failed";
    }
    if (state !== "ok") this.element = null;
    if (turn === this.turn && !this.closed) this.say(state);
  }

  private say(state: EarsState) {
    this.state = state;
    this.onState?.();
  }

  /** Beeps to find out which output is which, and to line the two up by ear. */
  test(where: "speakers" | "ears" | "both") {
    this.ctx.resume();
    const from = this.ctx.currentTime + 0.1;
    for (let i = 0; i < 4; i++) {
      const t = from + i * 0.5;
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.frequency.value = i ? 1320 : 1760;
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(0.5, t + 0.002);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
      osc.connect(env);
      if (where !== "ears") env.connect(this.musicWait);
      if (where !== "speakers") env.connect(this.earsWait);
      osc.start(t);
      osc.stop(t + 0.06);
      osc.onended = () => env.disconnect();
    }
  }

  close() {
    this.closed = true;
    navigator.mediaDevices?.removeEventListener("devicechange", this.changed);
    this.element?.pause();
    this.element = null;
  }
}
