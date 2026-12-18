// Shogun attack table, built from SHOGUN (shared/tuning.ts). Data only + pure geometry, so tests and the POC
// can draw / reason about exactly the boxes the boss uses. See docs/mechanics/plan.md §5.
import type { Facing } from '../../core/contract';
import { BODY_SIZE } from '../../core/contract';
import type { AABB } from '../../core/math';
import { frontRect } from '../shared/hitbox';
import { SHOGUN } from '../shared/tuning';

/** Half the shogun's body width: hit boxes start at his leading edge. */
export const HALF_W = BODY_SIZE.shogun.w / 2;

/** v1 attacks. (v2 adds 'thrust' and 'upSlash'.) */
export type AttackId = 'sweep' | 'slam';

export interface WaveDef {
  speed: number;
  range: number;
  h: number;
  damage: number;
  knockback: number;
}

export interface AttackDef {
  id: AttackId;
  /** Active-phase animation (the telegraph is always 'windup'). */
  anim: 'sweep' | 'slam';
  /** `enemyTelegraph.kind`. */
  telegraphKind: 'sweep' | 'slam';
  /** Phase-1 telegraph (s); phase 3 multiplies by SHOGUN.enrageTelegraphMul. */
  telegraph: number;
  active: number;
  recover: number;
  damage: number;
  knockback: number;
  /** He picks this attack when the player's centre is at most this far in front of his leading edge (px). */
  range: number;
  /** The hit box for the active frames, from his feet position and facing. */
  box(pos: { x: number; y: number }, facing: Facing): AABB;
  /** Ground wave released on impact (slam). */
  wave?: WaveDef;
}

const { sweep, slam } = SHOGUN;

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
    // low box: a jump (feet > 70 px up) clears it, a roll's i-frames pass through it
    box: (pos, facing) => frontRect(pos, facing, HALF_W, sweep.w, sweep.h),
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
    // tall box: cannot be jumped — step behind him or roll through
    box: (pos, facing) => frontRect(pos, facing, HALF_W, slam.w, slam.h),
    wave: { speed: slam.waveSpeed, range: slam.waveRange, h: slam.waveH, damage: slam.waveDamage, knockback: slam.knockback },
  },
};

/** Width of the travelling ground-wave box (px). Not in the tuning table; local choice (≈ a player body + a little). */
export const WAVE_W = 24;

/** Seconds of the phase-change roar (stagger-immune). */
export const ROAR_TIME = 1;
/** Shake trauma on a phase-change roar and on the slam impact. */
export const ROAR_TRAUMA = 0.6;
export const SLAM_TRAUMA = 0.55;
/** Seconds of stagger after a successful ambush (plan §5). */
export const AMBUSH_STAGGER = 1;
/** Out of the arena (or dead) this long → he walks back to the arena centre. */
export const LEASH_TIME = 6;
/** Vision for engaging: range = SHOGUN.engageRange; cone and eye height are local (not in tuning yet). */
export const BOSS_VISION = { range: SHOGUN.engageRange, halfAngle: 60, eyeHeight: 96 } as const;

/** Telegraph seconds for an attack in a phase. */
export const telegraphFor = (a: AttackDef, phase: 1 | 2 | 3): number => a.telegraph * (phase === 3 ? SHOGUN.enrageTelegraphMul : 1);
