// Shogun attack table (3D), built from SHOGUN (shared/tuning.ts). Data + pure geometry, so the boss, the tests and
// the POC all use exactly the same volumes. See docs/mechanics/plan.md §5.
import { BODY_SIZE } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { forwardFromYaw } from '../../core/math';
import type { PhysicsWorld } from '../../core/physics';
import { facingWedge, type Wedge } from '../shared/hitbox';
import type { VisionParams } from '../shared/perception';
import { SHOGUN } from '../shared/tuning';

export const BOSS_RADIUS = BODY_SIZE.shogun.radius;
export const BOSS_HEIGHT = BODY_SIZE.shogun.height;
/** Chest height above the feet (60 % of the body, as targeting.chestOf): origin of his sweep and wall checks. */
export const CHEST_HEIGHT = BOSS_HEIGHT * 0.6;

/** Sweep + slam from phase 1; thrust + anti-air ('upSlash') from phase 2. */
export type AttackId = 'sweep' | 'slam' | 'thrust' | 'upSlash';

export interface AttackDef {
  id: AttackId;
  /** Active-phase animation (the telegraph is always 'windup'). */
  anim: 'sweep' | 'slam' | 'thrust' | 'attack';
  /** `enemyTelegraph.kind` (the anti-air uses 'slash'). */
  telegraphKind: 'sweep' | 'slam' | 'thrust' | 'slash';
  /** First phase in which he uses it. */
  minPhase: 1 | 2;
  /** Active time (s): the strike frames, or the dash duration for the thrust. */
  /** Phase-1 telegraph (s); phase 3 multiplies it by SHOGUN.enrageTelegraphMul (telegraphFor). */
  telegraph: number;
  active: number;
  recover: number;
  damage: number;
  knockback: number;
  /** He picks it when the player's feet are within `rangeMin`…`range` m (horizontal, centre to centre)… */
  rangeMin: number;
  range: number;
  /** …and within this angle (radians) of his facing. */
  cone: number;
}

const { sweep, slam, thrust, upSlash } = SHOGUN;
const DEG = Math.PI / 180;
/** Thrust: chosen only when the player is within this half-angle of his facing (local; he tracks during the wind-up). */
export const THRUST_CONE_DEG = 20;
/**
 * Sweep → sweep chain (phase 2+): telegraph of the chained second sweep (× enrage in phase 3) and its chance.
 * 0.55 s, not the brief's 0.4: with the tuned jump (≈ 0.69 s airtime, ≈ 0.106 s to clear the 1.1 m band) the earliest
 * landing after jumping the first sweep is ≈ 0.58 s after its strike starts, so a second jump needs ≥ ≈ 0.53 s of chain
 * telegraph to clear the second strike. Phase 3 (× 0.8 = 0.44 s) is answered by jump + roll instead.
 */
export const CHAIN_TELEGRAPH = 0.55;
export const CHAIN_CHANCE = 0.5;
/** A thrust ends in a wall stun when a wall contact's normal opposes the dash by more than this (deg). */
export const WALL_STUN_ANGLE_DEG = 45;

export const ATTACKS: Readonly<Record<AttackId, AttackDef>> = {
  sweep: {
    id: 'sweep',
    anim: 'sweep',
    telegraphKind: 'sweep',
    minPhase: 1,
    telegraph: sweep.telegraph,
    active: sweep.active,
    recover: sweep.recover,
    damage: sweep.damage,
    knockback: sweep.knockback,
    rangeMin: 0,
    range: sweep.range,
    cone: (sweep.arcDeg / 2) * DEG, // "inside his front 160°"
  },
  slam: {
    id: 'slam',
    anim: 'slam',
    telegraphKind: 'slam',
    minPhase: 1,
    telegraph: slam.telegraph,
    active: slam.active,
    recover: slam.recover,
    damage: slam.damage,
    knockback: slam.knockback,
    rangeMin: 0,
    range: slam.range,
    cone: slam.halfAngleDeg * DEG,
  },
  thrust: {
    id: 'thrust',
    anim: 'thrust',
    telegraphKind: 'thrust',
    minPhase: 2,
    telegraph: thrust.telegraph,
    active: thrust.dashTime,
    recover: thrust.recover,
    damage: thrust.damage,
    knockback: thrust.knockback,
    rangeMin: thrust.rangeMin,
    range: thrust.rangeMax,
    cone: THRUST_CONE_DEG * DEG,
  },
  upSlash: {
    id: 'upSlash',
    anim: 'attack',
    telegraphKind: 'slash',
    minPhase: 2,
    telegraph: upSlash.telegraph,
    active: upSlash.active,
    recover: upSlash.recover,
    damage: upSlash.damage,
    knockback: upSlash.knockback,
    rangeMin: 0,
    range: upSlash.radius, // horizontal; only against a player whose feet are > maxTargetHeight above his
    cone: Math.PI, // overhead: any direction
  },
};

/** Thrust hit capsule for the current step: from his chest to `thrust.reach` m ahead along his (locked) yaw. */
export function thrustCapsule(feet: Vec3, yaw: number): { a: Vec3; b: Vec3; radius: number } {
  const f = forwardFromYaw(yaw);
  const a = { x: feet.x, y: feet.y + CHEST_HEIGHT, z: feet.z };
  return { a, b: { x: a.x + f.x * thrust.reach, y: a.y, z: a.z + f.z * thrust.reach }, radius: thrust.radius };
}

/** Anti-air sphere centre: `upSlash.lift` m above his feet. */
export function upSlashCenter(feet: Vec3): Vec3 {
  return { x: feet.x, y: feet.y + upSlash.lift, z: feet.z };
}

/** Sweep volume: horizontal wedge from his chest, only `bandHeight` tall from his feet (a jump clears it). */
export function sweepWedge(feet: Vec3, yaw: number): Wedge {
  const chest = { x: feet.x, y: feet.y + CHEST_HEIGHT, z: feet.z };
  return { ...facingWedge(chest, yaw, sweep.radius, sweep.arcDeg, 0), yMin: feet.y, yMax: feet.y + sweep.bandHeight };
}

/** Nominal slam impact point: `slam.reach` m in front of him at his feet height. */
export function slamCenter(feet: Vec3, yaw: number): Vec3 {
  const f = forwardFromYaw(yaw);
  return { x: feet.x + f.x * slam.reach, y: feet.y, z: feet.z + f.z * slam.reach };
}

/** Height above the ground at which the impact point's reachability is tested (and the ring's wall checks start). */
export const IMPACT_PROBE = 0.5;
/** An impact pulled back by a wall stops this far short of it. */
const WALL_MARGIN = 0.3;

/**
 * The slam impact point he can actually reach: the nominal point, pulled back along his facing to just before the
 * first solid / terrain between his body and it (probed 0.5 m above the ground, and visible from his chest).
 * Null when not even the point at his feet is reachable — then no shockwave is released.
 */
export function reachableSlamCenter(physics: PhysicsWorld, feet: Vec3, yaw: number, chestHeight = CHEST_HEIGHT): Vec3 | null {
  const f = forwardFromYaw(yaw);
  const at = (d: number): Vec3 => ({ x: feet.x + f.x * d, y: feet.y, z: feet.z + f.z * d });
  const up = (p: Vec3): Vec3 => ({ x: p.x, y: p.y + IMPACT_PROBE, z: p.z });
  const chest = { x: feet.x, y: feet.y + chestHeight, z: feet.z };
  let d: number = slam.reach;
  const hit = physics.raycast(up(feet), up(at(d)));
  if (hit) d = Math.max(0, hit.t * d - WALL_MARGIN);
  const p = at(d);
  if (!physics.lineOfSight(chest, up(p)) || !physics.lineOfSight(up(feet), up(p))) return null;
  return p;
}

/** Telegraph seconds for an attack in a phase (the real duration sent in enemyTelegraph). */
export const telegraphFor = (a: AttackDef, phase: 1 | 2 | 3, chained = false): number => (chained ? CHAIN_TELEGRAPH : a.telegraph) * (phase === 3 ? SHOGUN.enrageTelegraphMul : 1);

/** Engage vision (SHOGUN). */
export const BOSS_VISION: VisionParams = { range: SHOGUN.engageRange, halfAngleDeg: SHOGUN.visionHalfAngleDeg, upDeg: SHOGUN.visionUpDeg, downDeg: SHOGUN.visionDownDeg, eyeHeight: SHOGUN.eyeHeight };
/** He walks only while the player is within this angle of his facing; otherwise he turns in place. */
export const WALK_CONE = SHOGUN.walkHalfAngleDeg * DEG;
