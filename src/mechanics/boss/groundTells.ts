// GROUND TELLS, announced (the contract's `groundTell.litEvent`; #460's `groundTellEnd`): the shared id counter.
// A tell id is unique per OWNER ID for the run, not per actor instance: a replacement instance of the same id (a group
// re-spawned on resume) continues the count, so a renderer keyed by (ownerId, tellId) never mistakes a new tell for a
// cancelled one (the bandit reviewer's trap, passed on by the Mechanics Lead). Keyed by the sim's PhysicsWorld, as the
// squads are: two sims in one process never share it.
// SETTLED AT THE FIGHT'S END: every pending announced tell of an owner — the boss's and his helpers' (the Ronin's wisps)
// — is cancelled ON THE TICK his fight ends, and BEFORE `bossDisengaged` / `bossDefeated` is published (retire, a stand-down,
// his death; the player's death settles them inside `playerDied`'s dispatch). STATED LIMIT (the Lead's stop for this branch):
// any other event-order point inside one tick is not a rule — a renderer may see a settle and another event of that tick
// in either order.
// STATED LIMITS (the Lead's ruling on the boss reviewer's read of 4ce8e176; not to fix): cover ADDED after a tell is
// published is not re-read by any of the three tells (the Shogun's line is clipped at publication, the Ronin's wedge and a
// wisp's wedge are fixed when announced); the Ronin's mark after a STAGED displacement no natural play produces (a body
// moved 10 m mid-tell) still lights where it was announced. A blocked wisp's tell is cancelled only when its two wedges
// are provably apart by BLOCKED_GAP (wisp.ts): a lit tell with nothing hittable is possible only while the gap is under
// about 1 cm — the separation test tries edge normals at most 1° off the true direction, so a gap is certainly recognised
// from 10.23 mm ((1 cm + R(1 − cos 1°)) / cos 1°, R = 1.5 m) and may go unrecognised just above 10 mm.
import type { SimContext } from '../../core/contract';
import { BODY_SIZE } from '../../core/contract';

const COUNTERS = new WeakMap<object, Map<number, number>>();

/** The next tell id of `ownerId` in this sim (1, 2, …). */
export function nextTellId(ctx: SimContext, ownerId: number): number {
  let m = COUNTERS.get(ctx.physics);
  if (!m) COUNTERS.set(ctx.physics, (m = new Map()));
  const n = (m.get(ownerId) ?? 0) + 1;
  m.set(ownerId, n);
  return n;
}

/** `groundTellEnd` (#460): its one hurting tick is over — painted through this frame, then dropped. */
export function emitGroundTellEnd(ctx: SimContext, ownerId: number, tellId: number): void {
  ctx.events.emit('groundTellEnd', { ownerId, tellId });
}

/** The LIT flare (s) drawn inside a published `duration` after its warning (render only). */
export const LIT_FLARE = 0.2;

/** `groundTell.pad` (#462) for a WEDGE cut whose hit test is `boxInWedge` (shared/hitbox.ts: the target's axis-aligned
 *  XZ body box overlapping the wedge — the Ronin's marked cut, the wisp's charge): a body is hit when ANY point of its
 *  box is inside, so its feet centre can lie up to the box's half-DIAGONAL outside the drawn shape — the least pad that
 *  holds every hit's feet centre, and tight (a box touching by its corner). The player's box: BODY_SIZE.player.radius. */
export const WEDGE_PAD = BODY_SIZE.player.radius * Math.SQRT2;
/** the field for a groundTell payload until #462 is on main (spread: a published extra field) */
export const padField = (pad: number): object => ({ pad });
