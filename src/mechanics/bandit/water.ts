// WADING, for every enemy on foot: how much of his speed is left in water. One place, no state, no class in here: a river that slows the
// player and not the men after him would be a place where he is caught for stepping into it. (Each class takes it over with its
// owner's own measurements. The Bandit King has had the same since OPEN CAMP: BANDIT_KING.pursuit.wadeMul, KING_AI.wadeFrom.)
import type { Vec3 } from '../../core/math';
import type { PhysicsWorld } from '../../core/physics';
import { MOVE } from '../shared/tuning';
import { waterAtNear } from './common';

export const WADE = {
  from: 0.2, // m of water over his feet from which he wades
  mul: MOVE.waterSpeedMul, // of his speed: the player's own
} as const;

/** The part of his speed a body has left with its feet at `feet`: 1 on dry ground, on a deck over water, and in less than WADE.from. */
export function wadeSpeed(phys: PhysicsWorld, feet: Readonly<Vec3>): number {
  const w = waterAtNear(phys, feet.x, feet.z);
  return w && w.surfaceY - feet.y >= WADE.from - 1e-6 ? WADE.mul : 1;
}
