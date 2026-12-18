// Shared steep-slide watcher for the slide tests (v7, v9): records steepSliding / rendered-anim transitions, downhill
// progress, stationary streaks and pose validity, and asserts a clean (non-flickering) slide.
import { expect } from 'vitest';
import type { InputSpec, Rig } from './testkit';

export interface SlideTrace {
  r: Rig;
  maxStill: number; // longest run of steps resting on the slope with ~no speed
  flips: number; // grounded ↔ airborne changes
  /** steepSliding on ↔ off changes (review S4: the slide must not flicker slide ↔ fall). */
  slideFlips: number;
  /** Rendered-anim changes into or out of 'slide' (what the player sees). */
  animFlips: number;
  /** Largest UPHILL step of the height while sliding (m): a slide never climbs (monotone downhill). */
  maxRise: number;
  invalid: number;
  slid: boolean;
  firstSlide: number; // step the slide began (−1: never)
  endedOnGround: number; // step it ended grounded on walkable ground (−1: never)
  peak: number;
  /** Horizontal displacement from the first slide step to the end of the slide (m). */
  slideDist: number;
}
/** Run `input` and watch the slide: steepSliding / anim transitions, downhill progress, stationary streaks, poses. */
export function watch(r: Rig, input: (i: number) => InputSpec, steps: number): SlideTrace {
  let still = 0;
  let maxStill = 0;
  let flips = 0;
  let slideFlips = 0;
  let animFlips = 0;
  let maxRise = 0;
  let invalid = 0;
  let slid = false;
  let first = -1;
  let ended = -1;
  let peak = r.p.pos.y;
  let prevG = r.p.motor.grounded;
  let prevS = r.p.body.steepSliding;
  let prevA = r.p.view().anim === 'slide';
  let start: { x: number; z: number } | null = null;
  let last: { x: number; z: number } | null = null;
  for (let i = 0; i < steps; i++) {
    const y0 = r.p.pos.y;
    r.step(input(i));
    const m = r.p.body;
    peak = Math.max(peak, r.p.pos.y);
    if (m.steepSliding) {
      if (!slid) {
        first = i;
        start = { x: r.p.pos.x, z: r.p.pos.z };
      }
      slid = true;
      last = { x: r.p.pos.x, z: r.p.pos.z };
      if (prevS) maxRise = Math.max(maxRise, r.p.pos.y - y0);
      still = Math.hypot(m.vel.x, m.vel.z) < 0.1 && Math.abs(m.vel.y) < 0.6 ? still + 1 : 0;
      maxStill = Math.max(maxStill, still);
    } else still = 0;
    if (m.grounded !== prevG) flips++;
    prevG = m.grounded;
    if (m.steepSliding !== prevS) slideFlips++;
    prevS = m.steepSliding;
    const a = r.p.view().anim === 'slide';
    if (a !== prevA) animFlips++;
    prevA = a;
    if (!r.sim.physics.isFree(r.p.bounds())) invalid++;
    if (slid && ended < 0 && m.grounded && r.p.motor.mode === 'ground') ended = i;
  }
  const slideDist = start && last ? Math.hypot(last.x - start.x, last.z - start.z) : 0;
  return { r, maxStill, flips, slideFlips, animFlips, maxRise, invalid, slid, firstSlide: first, endedOnGround: ended, peak, slideDist };
}
/** The common no-flicker assertions (review S4): ≤ 3 slide transitions (on, off, maybe a re-contact), downhill only. */
export function expectCleanSlide(t: SlideTrace, what = ''): void {
  const msg = `${what} slideFlips ${t.slideFlips} animFlips ${t.animFlips} maxRise ${t.maxRise.toFixed(3)} pos ${JSON.stringify(t.r.p.pos)}`;
  expect(t.slid, msg).toBe(true);
  expect(t.slideFlips, msg).toBeLessThanOrEqual(3);
  expect(t.animFlips, msg).toBeLessThanOrEqual(3);
  expect(t.maxRise, msg).toBeLessThanOrEqual(0.02);
  expect(t.invalid, msg).toBe(0);
}
