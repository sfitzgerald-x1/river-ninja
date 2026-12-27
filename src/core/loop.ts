// Fixed-timestep loop with render interpolation. Owned by the captain.
import { FIXED_DT } from './contract';

export interface LoopHooks {
  /** Fixed simulation step (dt = FIXED_DT * timeScale). */
  step(dt: number): void;
  /** Render with `alpha` in [0,1): fraction between the last two sim states. `frameDt` = real seconds since last frame. */
  render(alpha: number, frameDt: number): void;
}

/** Even pictures for a device that can't keep up with its screen. */
export interface Pace {
  /** pictures a second, at most */
  fps: number;
  /** Fixed steps in one picture, at most. Time beyond that is let go: the game runs slower for that moment, its warnings, effects and
   *  run clock with it. Without the limit a long picture asks for more steps, and those make the next one longer still. */
  maxSteps: number;
}

/** s before its time at which a paced picture is drawn already: the screen's ticks are not exact (a third of a tick at 90 Hz). */
const EARLY = 0.004;
/** s by which a paced picture may miss a whole number of steps and still counts as it: else 33.3 ms make 1, then 3 steps. */
const NEAR = 0.003;

/** Fixed steps in one picture, at most, without a pace. Up to 6 followed a picture of 100 ms, and on a busy computer those made the next one
 *  long as well, for seconds on end; now the game runs a little slower for that moment instead (see `Pace.maxSteps`). */
const MOST_STEPS = 3;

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
  /** null: a picture at every tick of the screen, and the steps that are due (MOST_STEPS at most). */
  pace: Pace | null = null;

  constructor(private hooks: LoopHooks) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    this.failedSteps = this.failedDraws = 0;
    const turn = ++this.turn;
    const tick = (now: number) => {
      if (this.turn !== turn) return;
      const pace = this.pace, since = (now - this.last) / 1000;
      if (pace && since >= 0 && since < 1 / pace.fps - EARLY) {
        this.raf = requestAnimationFrame(tick);
        return;
      }
      // (never negative: after a long load the browser can stamp the first frame EARLIER than the performance.now() that
      // start() read. A negative step would drain `acc`, freezing the sim until it caught up, and run every fade backwards)
      let frameDt = Math.max(0, Math.min(0.1, since));
      if (pace) {
        const whole = Math.round(frameDt / FIXED_DT) * FIXED_DT;
        if (Math.abs(frameDt - whole) < NEAR) frameDt = whole;
      }
      this.last = now;
      let n = 0;
      let stepped = false;
      let drawn = false;
      try {
        if (!this.paused) {
          this.acc += frameDt;
          const most = pace ? pace.maxSteps : MOST_STEPS, due = pace ? FIXED_DT - 1e-9 : FIXED_DT; // (paced: 2 × 1/60 s are two steps, whatever rounding says)
          while (this.acc >= due && n < most) {
            this.acc -= FIXED_DT; // (before the step: one that throws is not run again)
            n++;
            this.hooks.step(FIXED_DT * this.timeScale);
          }
          const lost = n < most ? 0 : Math.floor((this.acc + 1e-9) / FIXED_DT) * FIXED_DT;
          this.acc = Math.max(0, this.acc - lost);
          // (what is drawn by real time slows down with the game. Not without a pace: there the watch for slow computers needs the real time)
          if (pace) frameDt = Math.max(0, frameDt - lost);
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
