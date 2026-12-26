import type { AbilityView } from '../../core/contract';

export function unavailable(a: AbilityView): boolean {
  // Only stationary vanish costs a charge. Forward every unlocked Phase press,
  // even during vanish, so combat can read the stick on the press tick.
  if (a.id === 'phase') return !a.unlocked;
  if ((a.active ?? 0) > 0) return true;
  if (a.charges === undefined) return a.cooldown > 0;
  return a.charges < 1;
}

/** Gold: available Phase energy, or cooldown progress. White: effect time left. */
export function ringOffset(a: AbilityView): number {
  let missing = a.cooldown / (a.cooldownMax || 1);
  if (a.active && a.active > 0) missing = 1 - a.active / (a.id === 'phase' ? 10 : 5); // (at most 10 s invisible, 5 s of berserk)
  else if (a.id === 'phase' && a.charges !== undefined) missing = 1 - a.charges / (a.chargesMax || 1);
  return Math.round(100 * Math.min(1, Math.max(0, missing)));
}

/**
 * The red "this will land" pips on the shuriken and Fire buttons: each only while that action can actually go now
 * (a shuriken in hand; a Fire charge ready) and has someone to hit (the throw auto-target, or a lock-on).
 */
export function throwPips(hud: { shuriken: number; lockOn: unknown; throwTarget?: unknown; fireTarget?: unknown;
  abilities?: readonly AbilityView[]; affordances?: readonly string[] }) {
  const target = !!hud.throwTarget || !!hud.lockOn;
  // Fire follows its own pick when combat publishes one (it differs from the throw's), else the shared one.
  const fireAim = !!(hud.fireTarget ?? hud.throwTarget) || !!hud.lockOn;
  // Castable NOW: combat's live Fire affordance (it drops during the cast cooldown even with charges left). Without
  // an affordance list (older builds), the charge count.
  let fireNow = false;
  if (hud.affordances) fireNow = hud.affordances.includes('fire');
  else {
    const fire = hud.abilities?.find(a => a.id === 'fire');
    fireNow = !!fire?.unlocked && !unavailable(fire);
  }
  return { shuriken: target && hud.shuriken > 0, fire: fireAim && fireNow };
}
