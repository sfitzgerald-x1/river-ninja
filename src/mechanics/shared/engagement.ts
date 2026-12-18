// "Is anyone engaged with the player?" — owned by the mechanics lead. The Player gates health regeneration on it
// (REWARD.regenOnlyUnengaged; user: "no regen during fights"): regeneration runs only while NO hostile has noticed him.
import type { Actor, SimContext } from '../../core/contract';

/**
 * True while any living hostile is ENGAGED with `player`: it publishes `awareness()` and that is anything but
 * 'unaware' — suspicious, searching, alert, or whatever a boss reports while its fight is active (a boss that has LOST
 * an invisible player stays engaged, so hiding with Phase does not start regeneration). Actors without `awareness()`
 * (training dummies, props) never count. One pass over ctx.actors, no allocation: call it only when its answer matters
 * (a regeneration tick is due), not every step.
 */
export function anyEngaged(ctx: SimContext, player: Actor): boolean {
  for (const a of ctx.actors) {
    if (a === player || a.faction === player.faction || !a.alive()) continue;
    const aw = (a as { awareness?: () => string }).awareness;
    if (typeof aw === 'function' && aw.call(a) !== 'unaware') return true;
  }
  return false;
}
