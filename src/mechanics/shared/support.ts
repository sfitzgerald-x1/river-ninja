// REST SUPPORT and the WORLD STAMP (the Mechanics Lead's two rules on the enemies reviewer's re-read, 2026-12-21; one
// helper for every class that holds or sleeps — written by the enemies coder, agreed with the bandit coder).
//
// RULE 1, restSupport: a body may be HELD (a squad hold, a corpse hold) only if (a) its feet are where its own grounding
// puts them — within FEET_TOL of the highest ground under its footprint (terrain at the centre and four corners at
// 0.9 × radius, solids under its full radius: PhysicsWorld.groundUnder's rule) — and (b) EVERY sample of its footprint
// (the centre, the four corners and the four edge midpoints, at 0.9 × radius) has STATIC ground no farther below its
// feet than a rest slope allows: radius × tan(MAX_WALK_SLOPE_DEG) + 0.05 (steeper than core's walkable slope a body is
// not grounded at all) — and (c) no dynamic solid is under any sample or touches its body. So a body on a 10–25° slope is
// supported, and one with any part of its footprint over a lip, a rim or a slab's edge is not.
//
// RULE 2, WorldStamp: a member does not sleep BY DISTANCE across a change of the world under it. A class marks the stamp
// at the end of each full update in which it is grounded; while the world's dynamic-solid version or the level's solid
// count differs from the mark, its canSleep returns false (a full update at any distance), until one full update has run
// grounded in the world as it is now. One update per member per world change; its slept-time credit keeps its clocks.
import type { SimContext, Solid } from '../../core/contract';
import { MAX_WALK_SLOPE_DEG } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';

/** m: feet within this of the ground their grounding stands them on. */
export const FEET_TOL = 0.02;
/** tan of the steepest ground a body is grounded on (core's walkable slope). */
const REST_GRADE = Math.tan((MAX_WALK_SLOPE_DEG * Math.PI) / 180);
/** m added to the slope's drop under the farthest sample. */
const DROP_MARGIN = 0.05;
/** m of contact margin for a dynamic solid touching the body. */
const TOUCH = 0.05;

function isDynamic(ctx: SimContext, s: Solid): boolean {
  const d = ctx.physics.dynamicSolids();
  for (let i = 0; i < d.length; i++) if (d[i] === s) return true;
  return false;
}

/** Highest ground at the point (x, z) at or below `fromY`: terrain, or the top of a solid containing the point. The
 *  solid it stands on is returned with it (null for terrain). */
function groundAt(ctx: SimContext, x: number, z: number, fromY: number): { y: number; solid: Solid | null } {
  let y = ctx.physics.terrainHeight(x, z);
  let solid: Solid | null = null;
  const e = 1e-4;
  for (const q of ctx.physics.querySolids({ min: { x: x - e, y: fromY - 60, z: z - e }, max: { x: x + e, y: fromY + 1e-6, z: z + e } } as Box3)) {
    if (q.box.max.y <= fromY + 1e-6 && q.box.max.y > y && x >= q.box.min.x && x <= q.box.max.x && z >= q.box.min.z && z <= q.box.max.z) {
      y = q.box.max.y;
      solid = q;
    }
  }
  return { y, solid };
}

/**
 * RULE 1: is a body with its feet at `feet`, of this radius, wholly carried by STATIC ground — its feet where its
 * grounding puts them, every footprint sample on static ground within a rest slope's drop, and no dynamic solid under a
 * sample or touching `body` (its world box)?
 */
export function restSupport(ctx: SimContext, feet: Vec3, radius: number, body: Box3): boolean {
  const ph = ctx.physics;
  const fromY = feet.y + 0.05;
  // (a) the grounding's own support: terrain at the centre and four corners at 0.9 R, solids under the full radius
  const r9 = radius * 0.9;
  let top = Math.max(ph.terrainHeight(feet.x, feet.z), ph.terrainHeight(feet.x - r9, feet.z - r9), ph.terrainHeight(feet.x + r9, feet.z - r9), ph.terrainHeight(feet.x - r9, feet.z + r9), ph.terrainHeight(feet.x + r9, feet.z + r9));
  for (const q of ph.querySolids({ min: { x: feet.x - radius, y: fromY - 60, z: feet.z - radius }, max: { x: feet.x + radius, y: fromY + 1e-6, z: feet.z + radius } } as Box3))
    if (q.box.max.y <= fromY + 1e-6 && q.box.max.y > top) top = q.box.max.y;
  if (Math.abs(top - feet.y) > FEET_TOL) return false;
  // (b) every sample carried by static ground within a rest slope's drop
  const maxDrop = radius * REST_GRADE + DROP_MARGIN;
  for (let i = -1; i <= 1; i++)
    for (let k = -1; k <= 1; k++) {
      const g = groundAt(ctx, feet.x + i * r9, feet.z + k * r9, fromY);
      if (feet.y - g.y > maxDrop) return false;
      if (g.solid && isDynamic(ctx, g.solid)) return false;
    }
  // (c) no dynamic solid touching the body
  for (const d of ph.dynamicSolids()) {
    const q = d.box;
    if (q.min.x < body.max.x + TOUCH && q.max.x > body.min.x - TOUCH && q.min.y < body.max.y + TOUCH && q.max.y > body.min.y - TOUCH && q.min.z < body.max.z + TOUCH && q.max.z > body.min.z - TOUCH) return false;
  }
  return true;
}

/** RULE 2: the world (dynamic-solid version, level solid count) a body last fully updated in, grounded. */
export class WorldStamp {
  private version = NaN;
  private count = -1;
  /** At the end of a full update in which the body is grounded. */
  mark(ctx: SimContext): void {
    this.version = ctx.physics.dynamicVersion();
    this.count = ctx.level.solids.length;
  }
  /** Has the world changed since the mark (or was it never marked)? */
  changed(ctx: SimContext): boolean {
    return ctx.physics.dynamicVersion() !== this.version || ctx.level.solids.length !== this.count;
  }
}
