// Climbing pursuers (v2, plan §4): find a climbable face that leads up to where the player stands.
// A plan = a standing spot at the foot of a Solid.climbable face (≤ CLIMB.searchRadius away), a clear vertical column
// up the face to its top edge, and a clear horizontal mantle sweep onto a safe landing just over the edge. Every volume
// the FULL body (radius × height) passes through is validated against solids, hazard zones and living bodies
// (`validateClimb`); the ninja re-validates before attaching and on every step. Pure queries — the ninja executes it.
import { BODY_SIZE } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { boxesOverlap, distXZ, yawOf } from '../../core/math';
import { bodyBox, type PhysicsWorld } from '../../core/physics';
import { applyGravity } from '../shared/kinematics';
import { NINJA } from '../shared/tuning';
import { hazardAt, STEER } from './steer';

export const CLIMB = {
  searchRadius: 6, // m: a climbable face must be this close (feet to face)
  speed: 4, // m/s up the face
  mantleTime: 0.5, // s to pull over the top edge
  mantleStart: 0.6, // m below the top edge where the climb turns into the mantle
  topBelow: 1.0, // the face's top may be this far below the target's feet…
  topAbove: 0.6, // …or this far above
  sideStep: 0.75, // m between candidate columns along a face
  inset: 0.3, // m past the edge the mantle ends (plus the body radius)
  lift: 0.02, // m the mantling body clears the top surface by
  approachCap: 4, // s: an approach to the column foot that makes no progress for this long is abandoned…
  retryCooldown: 3, // s: …and that column is rejected, and this ninja may not plan a climb, for this long
  blockedHold: 1, // s a climber blocked by a body below the edge / mid-mantle holds on before dropping off
  standRoom: 1, // m of free, level standing room in front of the face (climbs start with a hop from there)
  grabMaxT: 0.6, // s: the airborne hop grabs the face at its apex, at the latest this long after take-off
} as const;

const R = BODY_SIZE.ninja.radius;
const H = BODY_SIZE.ninja.height;
/** Apex (m above take-off) of the ninja's hop at the fixed 60 Hz step (semi-implicit Euler, as integrated). */
export const JUMP_APEX = (() => {
  let vy: number = NINJA.jumpSpeed;
  let y = 0;
  for (let i = 0; i < 240 && vy > 0; i++) {
    vy = applyGravity(vy, 1 / 60);
    y += vy / 60;
  }
  return y;
})();

export interface ClimbPlan {
  solidId: number;
  /** 'climb': up a climbable face (hop onto it, climb, mantle); 'ledge': hop, hang from the top edge, mantle (v3). */
  kind?: 'climb' | 'ledge';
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
  /** Identity of the column (for rejection after a failed approach). */
  key: string;
}

/** Is a box occupied by a living body that blocks this climber (squad-mates, the player unless dodging)? */
export type BodyTest = (b: Box3) => boolean;

interface Face {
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

const inflate = (b: Box3, m: number): Box3 => ({ min: { x: b.min.x - m, y: b.min.y - m, z: b.min.z - m }, max: { x: b.max.x + m, y: b.max.y + m, z: b.max.z + m } });
const union = (a: Box3, b: Box3): Box3 => ({
  min: { x: Math.min(a.min.x, b.min.x), y: Math.min(a.min.y, b.min.y), z: Math.min(a.min.z, b.min.z) },
  max: { x: Math.max(a.max.x, b.max.x), y: Math.max(a.max.y, b.max.y), z: Math.max(a.max.z, b.max.z) },
});
const HAZARDS = ['deepWater', 'killVolume'] as const;
const hazardBox = (phys: PhysicsWorld, b: Box3): boolean => HAZARDS.some((k) => phys.inZone(inflate(b, STEER.hazardMargin), k));

/** The full body box with its feet at `feet`. */
export const climbBody = (feet: Vec3): Box3 => bodyBox({ pos: feet, radius: R, height: H });

/** The vertical column the body sweeps from feet height `fromY` up to the mantle elevation at the stand x/z. */
export function columnBox(plan: ClimbPlan, fromY: number): Box3 {
  return union(climbBody({ x: plan.stand.x, y: fromY, z: plan.stand.z }), climbBody({ x: plan.stand.x, y: plan.top + CLIMB.lift, z: plan.stand.z }));
}

/** The horizontal mantle sweep at the mantle elevation, from the column over the edge to the landing. */
export function sweepBox(plan: ClimbPlan): Box3 {
  return union(climbBody({ x: plan.stand.x, y: plan.top + CLIMB.lift, z: plan.stand.z }), climbBody(plan.over));
}

export type ClimbBlock = 'solid' | 'hazard' | 'body' | null;

/**
 * Validate the rest of a climb from the body's current feet height `fromY` (stand height when not yet attached):
 * the column above, the mantle sweep and the landing, for the full body. 'solid' / 'hazard' are permanent (drop the
 * plan); 'body' is a living actor in the way (hold, then drop).
 */
export function validateClimb(phys: PhysicsWorld, plan: ClimbPlan, fromY: number, bodies: BodyTest | null, mantling = false): ClimbBlock {
  const col = mantling ? null : columnBox(plan, fromY + 0.02);
  const sweep = sweepBox(plan);
  if ((col && !phys.isFree(col)) || !phys.isFree(sweep)) return 'solid';
  if (phys.groundHeight(plan.over.x, plan.over.z, plan.top + 0.05).y < plan.top - 0.05) return 'solid';
  if ((col && hazardBox(phys, col)) || hazardBox(phys, sweep) || hazardAt(phys, plan.over, STEER.hazardMargin)) return 'hazard';
  if (bodies && ((col && bodies(col)) || bodies(sweep))) return 'body';
  return null;
}

/**
 * The best climb from `from` (feet) toward `target` (the player's feet, above), or null: the nearest column on a
 * climbable face within CLIMB.searchRadius whose top edge is level with the target (CLIMB.topBelow / topAbove) and
 * whose stand spot, column, mantle sweep and landing are clear of solids, hazards and living bodies. Columns whose
 * key is in `rejected` are skipped.
 */
export function findClimb(phys: PhysicsWorld, from: Vec3, target: Vec3, bodies: BodyTest | null = null, rejected: ReadonlySet<string> = new Set()): ClimbPlan | null {
  const r = CLIMB.searchRadius + 1;
  const query: Box3 = { min: { x: from.x - r, y: from.y - 1, z: from.z - r }, max: { x: from.x + r, y: target.y + 2, z: from.z + r } };
  let best: ClimbPlan | null = null;
  let bestCost = Infinity;
  for (const s of phys.querySolids(query)) {
    if (!s.climbable) continue;
    const top = s.box.max.y;
    if (top < target.y - CLIMB.topBelow || top > target.y + CLIMB.topAbove || top <= from.y + 1) continue;
    for (const f of faces(s.box)) {
      if (f.hi - f.lo < 2 * R) continue;
      const along = f.axis === 'x' ? from.z : from.x;
      const base = Math.min(Math.max(along, f.lo + R), f.hi - R);
      for (let k = 0; k <= 16; k++) {
        const off = k === 0 ? 0 : Math.ceil(k / 2) * CLIMB.sideStep * (k % 2 ? 1 : -1);
        const a = base + off;
        if (a < f.lo + R || a > f.hi - R) continue;
        const fx = f.axis === 'x' ? f.at : a;
        const fz = f.axis === 'x' ? a : f.at;
        const key = `${s.id}:${f.axis}${f.n.x + f.n.z}:${a.toFixed(2)}`;
        if (rejected.has(key)) continue;
        const stand = { x: fx + f.n.x * (R + 0.03), y: 0, z: fz + f.n.z * (R + 0.03) };
        if (distXZ(stand, from) > CLIMB.searchRadius) continue;
        stand.y = phys.groundHeight(stand.x, stand.z, from.y + 1).y;
        if (top - stand.y < 1) continue;
        if (!phys.isFree(climbBody({ ...stand, y: stand.y + 0.02 })) || hazardAt(phys, stand, STEER.hazardMargin)) continue;
        // standing room: the strip CLIMB.standRoom deep in front of the face, one body wide, free and level
        const roomOut = { x: fx + f.n.x * (CLIMB.standRoom + R), y: stand.y, z: fz + f.n.z * (CLIMB.standRoom + R) };
        const room = union(climbBody({ ...stand, y: stand.y + 0.02 }), climbBody({ ...roomOut, y: stand.y + 0.02 }));
        if (!phys.isFree(room) || Math.abs(phys.groundHeight(roomOut.x, roomOut.z, stand.y + 0.5).y - stand.y) > 0.3) continue;
        // jump headroom above the stand spot (the hop's apex + a body)
        if (!phys.isFree(union(climbBody({ ...stand, y: stand.y + 0.02 }), climbBody({ ...stand, y: stand.y + JUMP_APEX })))) continue;
        const over = { x: fx - f.n.x * (R + CLIMB.inset), y: top + CLIMB.lift, z: fz - f.n.z * (R + CLIMB.inset) };
        const plan: ClimbPlan = { solidId: s.id, stand, faceYaw: yawOf({ x: -f.n.x, y: 0, z: -f.n.z }), normal: { ...f.n }, top, over, key };
        if (validateClimb(phys, plan, stand.y, bodies) !== null) continue;
        const cost = distXZ(stand, from) + distXZ(over, target) * 0.5;
        if (cost < bestCost) {
          bestCost = cost;
          best = plan;
        }
      }
    }
  }
  return best;
}

/** A BodyTest over a list of body boxes. */
export const bodiesIn = (boxes: readonly Box3[]): BodyTest => (b) => boxes.some((o) => boxesOverlap(o, b));
