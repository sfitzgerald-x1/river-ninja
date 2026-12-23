// Fixed-timestep loop with render interpolation. Owned by the captain.
import { FIXED_DT } from './contract';

export interface LoopHooks {
  /** Fixed simulation step (dt = FIXED_DT * timeScale). */
  step(dt: number): void;
  /** Render with `alpha` in [0,1): fraction between the last two sim states. `frameDt` = real seconds since last frame. */
  render(alpha: number, frameDt: number): void;
}

/** So many frames in a row that throw, and the loop gives up: a lasting error must not repeat its effects for ever. */
const MAX_FAILED = 10;

export class Loop {
  /** Counts every start and stop: a frame that belongs to an earlier start neither runs nor asks for another. */
  private turn = 0;
  private failed = 0;
  private acc = 0;
  private last = 0;
  private raf = 0;
  running = false;
  /** Global time scale (hit-stop, slow-mo). */
  timeScale = 1;
  /** Set true to pause simulation (render continues). */
  paused = false;

  constructor(private hooks: LoopHooks) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    this.failed = 0;
    const turn = ++this.turn;
    const tick = (now: number) => {
      if (this.turn !== turn) return;
      // (never negative: after a long load the browser can stamp the first frame EARLIER than the performance.now() that
      // start() read. A negative step would drain `acc`, freezing the sim until it caught up, and run every fade backwards)
      const frameDt = Math.max(0, Math.min(0.1, (now - this.last) / 1000));
      this.last = now;
      let ok = false;
      let n = 0;
      try {
        if (!this.paused) {
          this.acc += frameDt;
          while (this.acc >= FIXED_DT && n < 8) {
            this.acc -= FIXED_DT; // (before the step: one that throws is not run again)
            n++;
            this.hooks.step(FIXED_DT * this.timeScale);
          }
          if (n === 8) this.acc = 0;
        }
        this.hooks.render(this.paused ? 1 : this.acc / FIXED_DT, frameDt);
        ok = true;
      } finally {
        // an error is reported, but it costs this frame only, not the game
        if (this.turn === turn) {
          // (a frame that only draws, as every other one at 120 Hz, says nothing about the steps: it does not clear the count)
          if (!ok) this.failed++;
          else if (n > 0) this.failed = 0;
          if (this.failed < MAX_FAILED) this.raf = requestAnimationFrame(tick);
          else this.stop();
        }
      }
    };
    this.raf = requestAnimationFrame(tick);
  }

  stop(): void {
    this.running = false;
    this.turn++;
    cancelAnimationFrame(this.raf);
  }
}
