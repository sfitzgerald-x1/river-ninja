// "Is anyone engaged with the player?" — owned by the mechanics lead. The Player gates health regeneration on it
// (REWARD.regenOnlyUnengaged; user: "no regen during fights"): regeneration runs only while NO hostile has noticed him.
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
const R2 = REWARD.regen.engageRadius * REWARD.regen.engageRadius;

export function anyEngaged(ctx: SimContext, player: Actor): boolean {
  for (const a of ctx.actors) {
    if (a === player || a.faction === player.faction || !a.alive()) continue;
    if (isBossActor(a)) {
      if (a.bossInfo().engaged) return true;
      continue;
    }
    const dx = a.pos.x - player.pos.x;
    const dz = a.pos.z - player.pos.z;
    if (dx * dx + dz * dz > R2) continue;
    const aw = (a as { awareness?: () => string }).awareness;
    if (typeof aw === 'function' && aw.call(a) !== 'unaware') return true;
  }
  return false;
}
