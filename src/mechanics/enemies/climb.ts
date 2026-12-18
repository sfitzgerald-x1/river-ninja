// Climbing pursuers (v2, plan §4): find a climbable face that leads up to where the player stands.
// A plan = a standing spot at the foot of a Solid.climbable face (≤ CLIMB.searchRadius away), a clear vertical column
// up the face to its top edge, and a free spot just over the edge to mantle onto. Pure query — the ninja executes it.
import { BODY_SIZE } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { distXZ, yawOf } from '../../core/math';
import { bodyBox, type PhysicsWorld } from '../../core/physics';

export const CLIMB = {
  searchRadius: 6, // m: a climbable face must be this close (feet to face)
  speed: 4, // m/s up the face
  mantleTime: 0.5, // s to pull over the top edge
  topBelow: 1.0, // the face's top may be this far below the target's feet…
  topAbove: 0.6, // …or this far above
  sideStep: 0.75, // m between candidate columns along a face
  inset: 0.3, // m past the edge the mantle ends (plus the body radius)
} as const;

const R = BODY_SIZE.ninja.radius;
const H = BODY_SIZE.ninja.height;

export interface ClimbPlan {
  solidId: number;
  /** Feet position at the foot of the face (ground level). */
  stand: Vec3;
  /** Yaw facing the wall. */
  faceYaw: number;
  /** Outward face normal (horizontal unit). */
  normal: Vec3;
  /** Height of the top edge. */
  top: number;
  /** Feet position after the mantle (on top, just past the edge). */
  over: Vec3;
}

interface Face {
  /** Fixed coordinate axis of the face and its value, the outward normal, and the extent along the other axis. */
  axis: 'x' | 'z';
  at: number;
  n: Vec3;
  lo: number;
  hi: number;
}

function faces(b: Box3): Face[] {
  return [
    { axis: 'x', at: b.min.x, n: { x: -1, y: 0, z: 0 }, lo: b.min.z, hi: b.max.z },
    { axis: 'x', at: b.max.x, n: { x: 1, y: 0, z: 0 }, lo: b.min.z, hi: b.max.z },
    { axis: 'z', at: b.min.z, n: { x: 0, y: 0, z: -1 }, lo: b.min.x, hi: b.max.x },
    { axis: 'z', at: b.max.z, n: { x: 0, y: 0, z: 1 }, lo: b.min.x, hi: b.max.x },
  ];
}

/**
 * The best climb from `from` (feet) toward `target` (the player's feet, above), or null: the nearest clear column on a
 * climbable face within CLIMB.searchRadius whose top edge is level with the target (CLIMB.topBelow / topAbove).
 */
export function findClimb(phys: PhysicsWorld, from: Vec3, target: Vec3): ClimbPlan | null {
  const r = CLIMB.searchRadius + 1;
  const query: Box3 = { min: { x: from.x - r, y: from.y - 1, z: from.z - r }, max: { x: from.x + r, y: target.y + 2, z: from.z + r } };
  let best: ClimbPlan | null = null;
  let bestCost = Infinity;
  for (const s of phys.querySolids(query)) {
    if (!s.climbable) continue;
    const top = s.box.max.y;
    if (top < target.y - CLIMB.topBelow || top > target.y + CLIMB.topAbove || top <= from.y + 1) continue;
    for (const f of faces(s.box)) {
      const along = f.axis === 'x' ? from.z : from.x;
      const base = Math.min(Math.max(along, f.lo + R), f.hi - R);
      if (f.hi - f.lo < 2 * R) continue;
      for (let k = 0; k <= 16; k++) {
        const off = k === 0 ? 0 : Math.ceil(k / 2) * CLIMB.sideStep * (k % 2 ? 1 : -1);
        const a = base + off;
        if (a < f.lo + R || a > f.hi - R) continue;
        const fx = f.axis === 'x' ? f.at : a;
        const fz = f.axis === 'x' ? a : f.at;
        const stand = { x: fx + f.n.x * (R + 0.03), y: 0, z: fz + f.n.z * (R + 0.03) };
        if (distXZ(stand, from) > CLIMB.searchRadius) continue;
        stand.y = phys.groundHeight(stand.x, stand.z, from.y + 1).y;
        if (top - stand.y < 1) continue;
        // a clear column up the face (no ledge overhead) …
        const column: Box3 = { min: { x: stand.x - R * 0.9, y: stand.y + 0.3, z: stand.z - R * 0.9 }, max: { x: stand.x + R * 0.9, y: top + H, z: stand.z + R * 0.9 } };
        if (phys.querySolids(column).length > 0) continue;
        // … and room to stand just over the edge
        const over = { x: fx - f.n.x * (R + CLIMB.inset), y: top + 0.01, z: fz - f.n.z * (R + CLIMB.inset) };
        if (!phys.isFree(bodyBox({ pos: over, radius: R * 0.9, height: H - 0.05 }))) continue;
        if (phys.groundHeight(over.x, over.z, top + 0.05).y < top - 0.05) continue;
        const cost = distXZ(stand, from) + distXZ(over, target) * 0.5;
        if (cost < bestCost) {
          bestCost = cost;
          best = { solidId: s.id, stand, faceYaw: yawOf({ x: -f.n.x, y: 0, z: -f.n.z }), normal: { ...f.n }, top, over };
        }
      }
    }
  }
  return best;
}
