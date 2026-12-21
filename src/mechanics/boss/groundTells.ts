// GROUND TELLS, announced (the contract's `groundTell.litEvent`; #460's `groundTellEnd`): the shared id counter.
// A tell id is unique per OWNER ID for the run, not per actor instance: a replacement instance of the same id (a group
// re-spawned on resume) continues the count, so a renderer keyed by (ownerId, tellId) never mistakes a new tell for a
// cancelled one (the bandit reviewer's trap, passed on by the Mechanics Lead). Keyed by the sim's PhysicsWorld, as the
// squads are: two sims in one process never share it.
import type { SimContext } from '../../core/contract';

const COUNTERS = new WeakMap<object, Map<number, number>>();

/** The next tell id of `ownerId` in this sim (1, 2, …). */
export function nextTellId(ctx: SimContext, ownerId: number): number {
  let m = COUNTERS.get(ctx.physics);
  if (!m) COUNTERS.set(ctx.physics, (m = new Map()));
  const n = (m.get(ownerId) ?? 0) + 1;
  m.set(ownerId, n);
  return n;
}

/** `groundTellEnd` (#460: not yet in the contract's GameEvents on main — emitted through a cast until it lands). */
export function emitGroundTellEnd(ctx: SimContext, ownerId: number, tellId: number): void {
  (ctx.events.emit as (t: string, e: unknown) => void)('groundTellEnd', { ownerId, tellId });
}

/** The LIT flare (s) drawn inside a published `duration` after its warning (render only). */
export const LIT_FLARE = 0.2;
