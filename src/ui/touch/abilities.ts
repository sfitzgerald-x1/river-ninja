import type { AbilityView } from '../../core/contract';

// A refill timer can be running while there are still casts left. At half a
// Phase, let mechanics decide whether the current move permits a teleport.
export function unavailable(a: AbilityView): boolean {
  if ((a.active ?? 0) > 0) return true;
  if (a.charges === undefined) return a.cooldown > 0;
  return a.charges < (a.id === 'phase' ? 0.5 : 1);
}

/** Gold: available Phase energy, or cooldown progress. White: effect time left. */
export function ringOffset(a: AbilityView): number {
  let missing = a.cooldown / (a.cooldownMax || 1);
  if (a.active && a.active > 0) missing = 1 - a.active / 5;
  else if (a.id === 'phase' && a.charges !== undefined) missing = 1 - a.charges / (a.chargesMax || 1);
  return Math.round(100 * Math.min(1, Math.max(0, missing)));
}
