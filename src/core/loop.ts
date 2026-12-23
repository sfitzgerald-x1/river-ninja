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
  /** Failures in a row, each kind for itself: a good drawing says nothing about the steps, nor the other way round. */
  private failedSteps = 0;
  private failedDraws = 0;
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
    this.failedSteps = this.failedDraws = 0;
    const turn = ++this.turn;
    const tick = (now: number) => {
      if (this.turn !== turn) return;
      // (never negative: after a long load the browser can stamp the first frame EARLIER than the performance.now() that
      // start() read. A negative step would drain `acc`, freezing the sim until it caught up, and run every fade backwards)
      const frameDt = Math.max(0, Math.min(0.1, (now - this.last) / 1000));
      this.last = now;
      let n = 0;
      let stepped = false;
      let drawn = false;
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
        stepped = true;
        this.hooks.render(this.paused ? 1 : this.acc / FIXED_DT, frameDt);
        drawn = true;
      } finally {
        // an error is reported, but it costs this frame only, not the game
        if (this.turn === turn) {
          if (!stepped) this.failedSteps++;
          else {
            if (n > 0) this.failedSteps = 0; // (a frame without a step, as every other one at 120 Hz, clears nothing)
            this.failedDraws = drawn ? 0 : this.failedDraws + 1;
          }
          if (this.failedSteps < MAX_FAILED && this.failedDraws < MAX_FAILED) this.raf = requestAnimationFrame(tick);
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
