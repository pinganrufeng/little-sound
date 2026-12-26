// How far this window's clock is from the engine's. The laptop's window and every tablet
// measure it the same way, so all of them mean the same moment by the same number.

/** this window's own clock, in ms. It never jumps when Windows corrects the time of day. */
export const here = () => performance.timeOrigin + performance.now();

interface Sample {
  offset: number;
  rtt: number;
  at: number;
}

export class ClockSync {
  offset = 0;
  /** ms we may be off by, at worst; -1 = not measured yet */
  spread = -1;
  private samples: Sample[] = [];
  private busy = false;

  constructor(private ask: () => Promise<number>) {}

  now = () => here() + this.offset;

  /** Ask for the time. The quicker the answer, the surer we are: at worst it is off by half
   *  the round trip. The best of the last minutes counts. True = the offset changed. */
  async measure(times: number): Promise<boolean> {
    if (this.busy) return false;
    this.busy = true;
    for (let i = 0; i < times; i++) {
      try {
        const a = here();
        const t = await this.ask();
        const b = here();
        this.add({ offset: t - (a + b) / 2, rtt: b - a, at: b });
      } catch {
        break;
      }
      if (i + 1 < times) await new Promise((r) => setTimeout(r, 120));
    }
    this.busy = false;
    const now = here();
    this.samples = this.samples.filter((s) => now - s.at < 180_000).slice(-60);
    const best = this.samples.reduce<Sample | null>((x, s) => (!x || worth(s, now) < worth(x, now) ? s : x), null);
    if (!best) return false;
    const first = this.spread < 0;
    this.spread = worth(best, now);
    if (!first && Math.abs(best.offset - this.offset) <= 2) return false;
    this.offset = best.offset;
    return true;
  }

  private add(s: Sample) {
    // two samples can't both be right when they are further apart than their errors: a clock
    // stood still (sleep) or started anew, and the older ones count no more
    this.samples = this.samples.filter((x) => Math.abs(x.offset - s.offset) <= worth(x, s.at) + s.rtt / 2 + 5);
    this.samples.push(s);
  }
}

// the clocks drift apart slowly (about 1 ms in 20 s at worst): an old sample counts for less
const worth = (s: Sample, now: number) => s.rtt / 2 + (now - s.at) * 5e-5;
