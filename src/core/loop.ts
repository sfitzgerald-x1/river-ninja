// Fixed-timestep loop with render interpolation. Owned by the captain.
import { FIXED_DT } from './contract';

export interface LoopHooks {
  /** Fixed simulation step (dt = FIXED_DT * timeScale). */
  step(dt: number): void;
  /** Render with `alpha` in [0,1): fraction between the last two sim states. `frameDt` = real seconds since last frame. */
  render(alpha: number, frameDt: number): void;
}

export class Loop {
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
    const tick = (now: number) => {
      if (!this.running) return;
      // (never negative: after a long load the browser can stamp the first frame EARLIER than the performance.now() that
      // start() read. A negative step would drain `acc`, freezing the sim until it caught up, and run every fade backwards)
      const frameDt = Math.max(0, Math.min(0.1, (now - this.last) / 1000));
      this.last = now;
      try {
        if (!this.paused) {
          this.acc += frameDt;
          let n = 0;
          while (this.acc >= FIXED_DT && n < 8) {
            this.acc -= FIXED_DT; // (before the step: one that throws is not run again)
            n++;
            this.hooks.step(FIXED_DT * this.timeScale);
          }
          if (n === 8) this.acc = 0;
        }
        this.hooks.render(this.paused ? 1 : this.acc / FIXED_DT, frameDt);
      } finally {
        // an error is reported, but it costs this frame only, not the game
        this.raf = requestAnimationFrame(tick);
      }
    };
    this.raf = requestAnimationFrame(tick);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }
}
