// A10 — THE FODDER-KILL REWARD (plan §11; numbers: shared REWARD). The user: "lets work the health mechanics, partial
// pips sound confusing … make this healing more worth the risk" · "I really like the kill streak idea" · the streak
// "Ends only when hit". This file holds the STREAK state, the FINISHABLE predicate and the INK-SPILL arithmetic on the
// ability clocks; PlayerCombat decides when a finisher starts, counts the kills and emits the events.
import type { Actor, SimContext } from '../../core/contract';
import type { AbilityState } from './abilities';
import { battleOf } from '../shared/battle';
import { ABILITY, REWARD } from '../shared/tuning';

const EPS = 1e-9;
/** A garden-battle fodder kill (`EnemySpawn.fodder`) gives one quarter of a full kill's ability spill and streak step
 *  (4 fodder = 1 full kill; Mechanics Lead 7515e671 / 20d832f9). Score (`playerKill`) still counts it as a whole kill. */
export const FODDER_KILL_SHARE = 0.25;
/** Quarter-steps per whole streak kill (`1 / FODDER_KILL_SHARE`), kept as an exact integer so 4 fodder = 1 with no drift. */
const FODDER_PER_KILL = 4;
const FODDER = new Set(['blade', 'bandit', 'archer']);
const DOWN = new Set(['stagger', 'knockdown', 'launched']);

/** Is the killed enemy marked as garden-battle fodder? Checks `actor.fodder` directly first (same no-contract pattern
 *  as `noPogo` / `noBodyContact`), falling back to `ctx.level.spawns.enemies` (`EnemySpawn.fodder === true`).
 *  In a drill-yard battle (`Battle.yard`), marked kills count as whole kills for spill and streak. */
export function isFodderKill(ctx: SimContext, target: Actor | null, targetId: number): boolean {
  const spawn = ctx.level.spawns.enemies.find((e) => e.id === targetId);
  const gid = (target as { groupId?: number } | null)?.groupId ?? spawn?.groupId;
  if (gid !== undefined && battleOf(ctx.level, gid)?.yard) return false;
  const own = (target as { fodder?: boolean } | null)?.fodder;
  if (typeof own === 'boolean') return own;
  return spawn?.fodder === true;
}

/** How a kill was made (GameEvents.playerKill.how). */
export type KillHow = 'hit' | 'finisher' | 'assassination' | 'thrown' | 'fire';

/** The streak tier for `count` kills in hand (0 below REWARD.streak.tiers[0]). */
export const tierFor = (count: number): 0 | 1 | 2 | 3 => {
  const T = REWARD.streak.tiers;
  return count >= T[2] ? 3 : count >= T[1] ? 2 : count >= T[0] ? 1 : 0;
};

/**
 * FINISHABLE (until shared `isFinishable` and the receivers' `finishable` view flag exist): an actor that publishes
 * `finishable` (property or view) is taken at its word; otherwise FODDER (blade, bandit grunt, archer) while staggered,
 * knocked down or launched; a HEAVY staggered (its guard broken) at or below REWARD.finisher.heavyHpFrac of its health;
 * never a boss or a shogun-kind actor; with `tier3` (the streak's tier-3 perk) any fodder at or below
 * REWARD.streak.tier3FinishHpFrac of its health, staggered or not.
 */
export function finishable(a: Actor, tier3 = false): boolean {
  if (!a.alive()) return false;
  const own = (a as { finishable?: boolean | (() => boolean) }).finishable;
  if (typeof own === 'function') return own.call(a);
  if (typeof own === 'boolean') return own;
  const v = a.view() as { boss?: unknown; kind?: string; ninjaClass?: string; anim: string; hp?: number; maxHp?: number; finishable?: boolean };
  if (v.finishable !== undefined) return v.finishable;
  if (v.boss !== undefined || v.kind === 'shogun') return false;
  const cls = v.ninjaClass ?? 'blade';
  const frac = a.maxHp() > 0 ? a.hp() / a.maxHp() : 1;
  if (FODDER.has(cls)) return DOWN.has(v.anim) || (tier3 && frac <= REWARD.streak.tier3FinishHpFrac + EPS);
  if (cls === 'heavy') return v.anim === 'stagger' && frac <= REWARD.finisher.heavyHpFrac + EPS;
  return false;
}

export class StreakState {
  count = 0;
  best = 0;
  /** Partial quarter-steps from fodder kills (0..3); 4 fodder kills advance `count` by 1. Cleared on any hit/death. */
  private frac = 0;
  get tier(): 0 | 1 | 2 | 3 {
    return tierFor(this.count);
  }
  /** Record one kill (full = +1 whole step; fodder = +1/4 step). Returns true iff the whole `count` advanced. */
  add(fodder = false): boolean {
    if (!fodder) {
      this.count++;
      this.best = Math.max(this.best, this.count);
      return true;
    }
    this.frac++;
    if (this.frac < FODDER_PER_KILL) return false;
    this.frac -= FODDER_PER_KILL;
    this.count++;
    this.best = Math.max(this.best, this.count);
    return true;
  }
  /** Clear both whole count and partial fodder progress (damage taken / death). */
  reset(): void {
    this.count = 0;
    this.frac = 0;
  }
}

/**
 * INK SPILL: add `secs` of recharge to each ability (the seconds actually granted are returned): Fire toward its charge
 * in progress, the remainder carried into the next; the Phase invisibility's refill (banked while invisible, applied
 * when it ends — `phaseBase` s: REWARD.spill.phase for a kill that took an opening, phaseOrdinary otherwise); Berserk's cooldown — never while it is active, at most REWARD.spill.berserkCap off one cooldown.
 */
export function inkSpill(ab: AbilityState, mul: number, berserkOk = true, phaseBase: number = REWARD.spill.phase): { fire: number; phase: number; berserk: number } {
  const S = REWARD.spill;
  // FIRE
  let f = S.fire * mul;
  let fire = 0;
  if (ab.unlocked('fire')) {
    while (f > EPS && ab.fireCharges < ABILITY.fire.charges) {
      const take = Math.min(f, ab.fireRecharge);
      ab.fireRecharge -= take;
      f -= take;
      fire += take;
      if (ab.fireRecharge <= EPS) {
        ab.fireCharges++;
        ab.fireRecharge = ab.fireCharges < ABILITY.fire.charges ? ABILITY.fire.recharge : 0;
      }
    }
  }
  // PHASE (the invisibility charge)
  let phase = 0;
  if (ab.unlocked('phase') && ab.phaseCharge < 1) {
    const p = phaseBase * mul;
    if (ab.stillLeft > 0) {
      const room = Math.max(0, ABILITY.phase.recharge - ab.phaseBank);
      phase = Math.min(p, room);
      ab.phaseBank += phase;
    } else {
      const room = Math.max(0, ABILITY.phase.recharge - ab.phaseSince);
      phase = Math.min(p, room);
      ab.phaseSince += phase;
      if (ab.phaseSince >= ABILITY.phase.recharge - EPS) ab.phaseCharge = 1;
    }
  }
  // BERSERK
  let berserk = 0;
  if (berserkOk && ab.unlocked('berserk') && ab.berserkLeft <= 0 && ab.berserkCd > EPS) {
    berserk = Math.min(S.berserk * mul, ab.berserkCd, Math.max(0, S.berserkCap - ab.berserkSpillTaken));
    ab.berserkCd -= berserk;
    ab.berserkSpillTaken += berserk;
  }
  return { fire, phase, berserk };
}
