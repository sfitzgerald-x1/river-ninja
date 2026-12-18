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

/**
 * The red "this will land" pips on the shuriken and Fire buttons: each only while that action can actually go now
 * (a shuriken in hand; a Fire charge ready) and has someone to hit (the throw auto-target, or a lock-on).
 */
export function throwPips(hud: { shuriken: number; lockOn: unknown; throwTarget?: unknown; fireTarget?: unknown; abilities?: readonly AbilityView[] }) {
  const target = !!hud.throwTarget || !!hud.lockOn;
  // Fire follows its own pick when combat publishes one (it differs from the throw's), else the shared one.
  const fireAim = !!(hud.fireTarget ?? hud.throwTarget) || !!hud.lockOn;
  const fire = hud.abilities?.find(a => a.id === 'fire');
  return { shuriken: target && hud.shuriken > 0, fire: fireAim && !!fire?.unlocked && !unavailable(fire) };
}
