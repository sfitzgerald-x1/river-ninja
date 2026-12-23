// "Is anyone engaged with the player?" — owned by the mechanics lead. The Player gates health regeneration on
// `regenSuppressed` below (REWARD.regenOnlyUnengaged; user: "no regen during fights", then on boss fights: "Let slow
// regeneration run during boss fights"): regeneration stops while an ORDINARY fight is on, and runs in a boss fight.
import type { Actor, SimContext } from '../../core/contract';
import { isBossActor } from './enemy';
import { REWARD } from './tuning';

/**
 * True while any living hostile is ENGAGED with `player`:
 *  - a BOSS counts by its own fight state — `bossInfo().engaged` — and by nothing else: a boss reports 'alert' while it
 *    waits at its post after a disengage or a stand-down (the player escaped, or died and resumed), which must not
 *    stop regeneration for the rest of the run; a boss that has LOST an invisible player is still engaged, so hiding
 *    with Phase inside a boss fight does not start regeneration;
 *  - every other hostile counts while it publishes `awareness()` and that is anything but 'unaware' (suspicious,
 *    searching, alert) AND it is within REWARD.regen.engageRadius of the player in plan — whatever alerted it; a
 *    squad stirred up far away is not his fight.
 * Actors without `awareness()` (props) never count; a training dummy that reports an awareness DOES (test pages set
 * theirs to 'unaware'). One pass over ctx.actors, no allocation: call it only when its answer matters (below full
 * health), not every step.
 */
/** A court's white assassin WITHDRAWN for want of a place to strike him from (phantom `withdrawn()`): it has no body, so it is not
 *  alive(), and its place is its post, wherever he stands in the court — but it is hunting him, so it counts as an engaged enemy at
 *  any distance until its group lets him go: he wins no hearts back by resting where they cannot reach him. The same for one that has
 *  given up its search and stands there unaware while he is still in its court (phantom `courtAwake()`). */
const withdrawn = (a: Actor): boolean => (a as { withdrawn?(): boolean }).withdrawn?.() === true;
const courtAwake = (ctx: SimContext, a: Actor): boolean => (a as { courtAwake?(ctx: SimContext): boolean }).courtAwake?.(ctx) === true;
const R2 = REWARD.regen.engageRadius * REWARD.regen.engageRadius;

export function anyEngaged(ctx: SimContext, player: Actor): boolean {
  for (const a of ctx.actors) {
    const away = withdrawn(a);
    if (a === player || a.faction === player.faction || (!away && !a.alive())) continue;
    if (courtAwake(ctx, a)) return true;
    if (isBossActor(a)) {
      if (a.bossInfo().engaged) return true;
      continue;
    }
    const dx = a.pos.x - player.pos.x;
    const dz = a.pos.z - player.pos.z;
    if (!away && dx * dx + dz * dz > R2) continue;
    const aw = (a as { awareness?: () => string }).awareness;
    if (typeof aw === 'function' && aw.call(a) !== 'unaware') return true;
  }
  return false;
}

/**
 * True while the player's (very slow) health regeneration must NOT run — the one question the Player asks.
 * User rulings: "Yes, no regen during fights" (squads) and, later, "Let slow regeneration run during boss fights".
 *  - REWARD.regenInBossFights and ANY boss is in its fight with him (`bossInfo().engaged`): regeneration RUNS — false —
 *    whatever else is engaged: a boss's escorts, henchmen or guards are part of that fight and do not stop it. (It is
 *    still REWARD.regen.delay s after his last hit, then a pip per REWARD.regen.interval s: a trickle, by design.)
 *  - otherwise exactly `anyEngaged`: an ordinary hostile that has noticed him within REWARD.regen.engageRadius stops it.
 * A boss waiting at its post (alert, not engaged) is not a boss fight: ordinary rules apply around it.
 * One pass over ctx.actors, no allocation; call it only below full health.
 */
export function regenSuppressed(ctx: SimContext, player: Actor): boolean {
  let ordinary = false;
  for (const a of ctx.actors) {
    const away = withdrawn(a);
    if (a === player || a.faction === player.faction || (!away && !a.alive())) continue;
    if (isBossActor(a)) {
      if (a.bossInfo().engaged) {
        if (REWARD.regenInBossFights) return false; // a boss fight: the trickle runs, escorts included
        ordinary = true;
      }
      continue;
    }
    if (ordinary) continue;
    if (courtAwake(ctx, a)) {
      ordinary = true;
      continue;
    }
    const dx = a.pos.x - player.pos.x;
    const dz = a.pos.z - player.pos.z;
    if (!away && dx * dx + dz * dz > R2) continue;
    const aw = (a as { awareness?: () => string }).awareness;
    if (typeof aw === 'function' && aw.call(a) !== 'unaware') ordinary = true;
  }
  return ordinary;
}
