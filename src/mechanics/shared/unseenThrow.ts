// THROWS FROM BEYOND SIGHT: what the player's thrown hits (shurikens, Fire) may take from an enemy who cannot see that player
// and could not at that distance even when roused. A throw released inside his alerted sight range is never limited (12 m
// behind his back is good stealth play). The cap: tuning.ts UNSEEN_THROW.
// Each enemy owns one UnseenThrow. HE decides whose throw it is, whether he sees the thrower, how his own sight
// measures distance, and what a refused hit does;
// nothing here resets by itself.
import type { HitInfo } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { isThrownHit, type MechanicsHitInfo } from './damage';
import { UNSEEN_THROW } from './tuning';

/** The health such throws have taken from one enemy since he last really saw the player. */
export class UnseenThrow {
  private taken = 0;

  /** He really sees the player (not felt, heard or told of): it starts afresh. */
  saw(): void {
    this.taken = 0;
  }
  /** How much of `damage` (final: after armour and multipliers) may land; 0 once it is spent. Changes nothing. Ask it only
   *  about a throw that counts: the player's, unseen, and isFarThrow. */
  allows(hit: HitInfo, damage = hit.damage): number {
    const left = UNSEEN_THROW.cap - this.taken;
    return left <= 1e-9 ? 0 : Math.min(damage, left);
  }
  /** Such a throw took `amount` health (what was really lost, not the damage offered). */
  took(amount: number): void {
    this.taken += amount;
  }
}

/** A thrown hit released farther from the receiver than `alertedSightRange`; exactly at it is inside. The release is the
 *  hit's `thrownFrom` when it carries one, else `attackerSightPointAtImpact`. The points and `measure` are the receiver's
 *  own: those his alerted sight measures its range by. */
export function isFarThrow(hit: HitInfo, receiverSightPoint: Vec3, attackerSightPointAtImpact: Vec3, alertedSightRange: number, measure: (from: Vec3, to: Vec3) => number): boolean {
  const release = (hit as MechanicsHitInfo).thrownFrom ?? attackerSightPointAtImpact;
  return isThrownHit(hit) && measure(receiverSightPoint, release) > alertedSightRange;
}

/** Where a hit CAME FROM: the ground under the place it was thrown from, not where the thrower is now. Null when the hit does not say
 *  (a blade, burning ground, a burst): then it tells nothing, and the class does what it does without this. */
export function hitCameFrom(hit: HitInfo, groundY: (x: number, z: number, fromY: number) => number): Vec3 | null {
  const from = (hit as MechanicsHitInfo).thrownFrom;
  return from ? { x: from.x, y: groundY(from.x, from.z, from.y), z: from.z } : null;
}
