// THE DOOR LINE FOR ESCORTS (the Lead's rule): none of a boss's escorts comes to REST in his fort's gate box or a ward
// strip's footprint while that fort's close is PENDING (the boss engaged, the gate not yet solid) — an escort on the line
// holds the fort open (the gate controller never shuts on a body). It may pass through (a leap's flight, a dash); it may
// not end a move there, take a ring slot there, recover there or wait there: such a point is moved to the nearest free
// standing point inside the fort's seal box (`sealInside ?? courtyard`), on the court's side. Once the gate is solid
// nothing changes. The boss himself is not covered. Read from the level's fort records (`Fort.gate`, `Fort.wards`), as
// the gate controller reads them.
import type { Fort, SimContext } from '../../../core/contract';
import type { Vec3 } from '../../../core/math';

/** Margin beyond the body's radius (m). */
export const DOORLINE_MARGIN = 0.1;

/** Is the fort's gate solid now (the gate controller adds it as a dynamic solid tagged 'gate', group = fort id)? */
export function gateSolid(ctx: SimContext, fort: Fort): boolean {
  if (!fort.gate) return true;
  return ctx.physics.querySolids(fort.gate).some((s) => s.tag === 'gate' && s.group === fort.id);
}

/** The close is pending: the boss engaged and the fort's gate not yet solid. */
export function closePending(ctx: SimContext, fort: Fort | null | undefined, bossEngaged: boolean): fort is Fort {
  return !!fort && !!fort.gate && bossEngaged && !gateSolid(ctx, fort);
}

/** Is `p` (feet) within `radius` + `margin` of the fort's gate box or any ward box (horizontally)? `margin` 0 with the
 *  body's radius: the BODY overlaps a box (what the gate controller tests). */
export function inDoorway(fort: Fort, p: { x: number; z: number }, radius: number, margin = DOORLINE_MARGIN): boolean {
  const g = radius + margin;
  const boxes = [...(fort.gate ? [fort.gate] : []), ...(fort.wards ?? [])];
  return boxes.some((b) => p.x >= b.min.x - g && p.x <= b.max.x + g && p.z >= b.min.z - g && p.z <= b.max.z + g);
}

/** How far inside the line a redirected point lies beyond the body's radius (the Lead's ruling: ≥ radius + 0.3 m). */
export const DOORLINE_INSIDE = 0.3;
/**
 * The nearest standing point to `p` inside the fort's seal box (`sealInside ?? courtyard`), at least `radius` +
 * DOORLINE_INSIDE clear of every gate / ward box: `p` clamped into the box, then stepped toward the box's centre (0.1 m
 * steps) until clear; its height the ground there. An escort that ARRIVES there (within its arrive distance) has its
 * body clear of every box.
 */
export function inwardOf(ctx: SimContext, fort: Fort, p: Vec3, radius: number): Vec3 {
  const box = fort.sealInside ?? fort.courtyard;
  const m = radius + DOORLINE_INSIDE;
  let x = Math.min(Math.max(p.x, box.min.x + m), box.max.x - m);
  let z = Math.min(Math.max(p.z, box.min.z + m), box.max.z - m);
  const cx = (box.min.x + box.max.x) / 2;
  const cz = (box.min.z + box.max.z) / 2;
  for (let k = 0; k < 120 && inDoorway(fort, { x, z }, radius, DOORLINE_INSIDE); k++) {
    const dx = cx - x;
    const dz = cz - z;
    const l = Math.hypot(dx, dz);
    if (l < 0.1) break;
    x += (dx / l) * 0.1;
    z += (dz / l) * 0.1;
  }
  const g = ctx.physics.groundHeight(x, z, p.y + 1.5);
  return { x, y: Number.isFinite(g.y) ? g.y : p.y, z };
}

/** `to` shortened back toward `from` (0.1 m steps) until it is clear of the doorway (a landing that would end there). */
export function shortenOutOfDoorway(fort: Fort, from: Vec3, to: Vec3, radius: number): Vec3 {
  if (!inDoorway(fort, to, radius)) return to;
  const dx = from.x - to.x;
  const dz = from.z - to.z;
  const l = Math.hypot(dx, dz);
  const n = Math.max(1, Math.ceil(l / 0.1));
  for (let k = 1; k <= n; k++) {
    const q = { x: to.x + (dx * k) / n, y: to.y, z: to.z + (dz * k) / n };
    if (!inDoorway(fort, q, radius)) return q;
  }
  return { ...from };
}
