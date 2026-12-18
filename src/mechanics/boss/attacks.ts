// Shogun attack table (3D), built from SHOGUN (shared/tuning.ts). Data + pure geometry, so the boss, the tests and
// the POC all use exactly the same volumes. See docs/mechanics/plan.md §5.
import { BODY_SIZE } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { forwardFromYaw } from '../../core/math';
import { facingWedge, type Wedge } from '../shared/hitbox';
import type { VisionParams } from '../shared/perception';
import { SHOGUN } from '../shared/tuning';

export const BOSS_RADIUS = BODY_SIZE.shogun.radius;
export const BOSS_HEIGHT = BODY_SIZE.shogun.height;
/** Chest height above the feet (60 % of the body, as targeting.chestOf): origin of his sweep and wall checks. */
export const CHEST_HEIGHT = BOSS_HEIGHT * 0.6;

/** v1 attacks (v2 adds 'thrust' and the anti-air 'upSlash'). */
export type AttackId = 'sweep' | 'slam';

export interface AttackDef {
  id: AttackId;
  /** Active-phase animation (the telegraph is always 'windup'). */
  anim: 'sweep' | 'slam';
  /** `enemyTelegraph.kind`. */
  telegraphKind: 'sweep' | 'slam';
  /** Phase-1 telegraph (s); phase 3 multiplies it by SHOGUN.enrageTelegraphMul (telegraphFor). */
  telegraph: number;
  active: number;
  recover: number;
  damage: number;
  knockback: number;
  /** He picks it when the player's feet are within `range` m (horizontal, centre to centre)… */
  range: number;
  /** …and within this angle (radians) of his facing. */
  cone: number;
}

const { sweep, slam } = SHOGUN;
const DEG = Math.PI / 180;
/** Slam is chosen only when the player is within this half-angle of his facing: the sphere sits in front of him. */
const SLAM_CONE_DEG = 60;

export const ATTACKS: Readonly<Record<AttackId, AttackDef>> = {
  sweep: {
    id: 'sweep',
    anim: 'sweep',
    telegraphKind: 'sweep',
    telegraph: sweep.telegraph,
    active: sweep.active,
    recover: sweep.recover,
    damage: sweep.damage,
    knockback: sweep.knockback,
    range: sweep.range,
    cone: (sweep.arcDeg / 2) * DEG, // "inside his front 160°"
  },
  slam: {
    id: 'slam',
    anim: 'slam',
    telegraphKind: 'slam',
    telegraph: slam.telegraph,
    active: slam.active,
    recover: slam.recover,
    damage: slam.damage,
    knockback: slam.knockback,
    range: slam.range,
    cone: SLAM_CONE_DEG * DEG,
  },
};

/** Sweep volume: horizontal wedge from his chest, only `bandHeight` tall from his feet (a jump clears it). */
export function sweepWedge(feet: Vec3, yaw: number): Wedge {
  const chest = { x: feet.x, y: feet.y + CHEST_HEIGHT, z: feet.z };
  return { ...facingWedge(chest, yaw, sweep.radius, sweep.arcDeg, 0), yMin: feet.y, yMax: feet.y + sweep.bandHeight };
}

/** Slam impact point: `slam.reach` m in front of him at his feet height (centre of the impact sphere and of the ring). */
export function slamCenter(feet: Vec3, yaw: number): Vec3 {
  const f = forwardFromYaw(yaw);
  return { x: feet.x + f.x * slam.reach, y: feet.y, z: feet.z + f.z * slam.reach };
}

/** Telegraph seconds for an attack in a phase (the real duration sent in enemyTelegraph). */
export const telegraphFor = (a: AttackDef, phase: 1 | 2 | 3): number => a.telegraph * (phase === 3 ? SHOGUN.enrageTelegraphMul : 1);

/** Engage vision: range = SHOGUN.engageRange; cone / vertical limits / eye height per the boss brief (not in tuning yet). */
export const BOSS_VISION: VisionParams = { range: SHOGUN.engageRange, halfAngleDeg: 70, upDeg: 45, downDeg: 60, eyeHeight: 2.5 };

/** Seconds of the phase-change roar (cannot be staggered). */
export const ROAR_TIME = 1;
/** Shake trauma of the roar / of the slam impact. */
export const ROAR_TRAUMA = 0.6;
export const SLAM_TRAUMA = 0.55;
/** Seconds of stagger after a successful ambush. */
export const AMBUSH_STAGGER = 1;
/** Phase 3: a second ring follows the first after this many seconds. */
export const SECOND_RING_DELAY = 0.4;
/** He stops walking when the player is this close (m, centre to centre) and waits for an opening in his cones. */
export const STOP_DISTANCE = slam.range * 0.75;
/** He walks only while the player is within this angle of his facing; otherwise he turns in place. */
export const WALK_CONE = 60 * DEG;
/** Feet this far above his feet are out of reach of sweep / slam (v2: the anti-air answers it). */
export const REACH_UP = 2;
