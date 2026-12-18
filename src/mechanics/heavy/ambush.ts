// AMBUSH on a major enemy (heavy samurai, shoguns, bosses): majors are never assassinated (shared isMajorEnemy); the
// first player hit of any kind but a shuriken that lands while the major is unaware / dormant, from BEHIND (the
// attacker within AMBUSH.behindDeg of its back) or from ABOVE (a drop attack), is an ambush (shared AMBUSH tuning).
// The receiver applies the multipliers; this decides whether a hit qualifies. Also the typed helpers for contract
// additions that land shortly (HitKind 'legSweep' / 'sprintSlash', AnimState 'knockdown' / 'getUp').
import type { Actor, AnimState, HitInfo, SimContext } from '../../core/contract';
import { angleDiff, forwardFromYaw } from '../../core/math';
import { AMBUSH } from '../shared/tuning';

/** HitKind check that also accepts kinds not yet in the contract ('legSweep', 'sprintSlash'). */
export const hitIs = (hit: HitInfo, kind: string): boolean => (hit.kind as string) === kind;
/** AnimState values not yet in the contract ('knockdown', 'getUp'). */
export const animOf = (name: 'knockdown' | 'getUp'): AnimState => name as unknown as AnimState;

/**
 * Does `hit` on `self` (yaw `yaw`) qualify as an ambush? (The caller checks unaware / dormant and once-per-period.)
 * The ATTACKER ACTOR is looked up by `hit.attackerId`: a hit whose attacker is missing from ctx.actors, or is not the
 * player's faction, never qualifies (there is no fallback to the hit position). A shuriken never does. A drop attack
 * always does. Otherwise the attacker's position must lie within AMBUSH.behindDeg of its back (measured on XZ from its
 * feet); an attacker standing exactly on its XZ position (coincident, e.g. landing on it) counts as behind.
 */
export function isAmbushHit(ctx: SimContext, self: Actor & { yaw: number }, hit: HitInfo): boolean {
  if (hit.kind === 'shuriken') return false;
  const attacker = ctx.actors.find((a) => a.id === hit.attackerId);
  if (!attacker || attacker.faction !== 'player') return false;
  if (hit.kind === 'drop') return true;
  const dx = attacker.pos.x - self.pos.x;
  const dz = attacker.pos.z - self.pos.z;
  if (Math.hypot(dx, dz) < 1e-6) return true;
  const back = forwardFromYaw(self.yaw + Math.PI);
  const off = Math.abs(angleDiff(Math.atan2(back.x, back.z), Math.atan2(dx, dz))) * (180 / Math.PI);
  return off <= AMBUSH.behindDeg;
}
