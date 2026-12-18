// (B-RESUME.3) ONE live actor per spawn id per simulation (keyed by its physics world). A second LIVE actor with an id
// that is already live — the original still in the sim and not retired — violates the spawn contract: it is REJECTED in
// every build before it registers any handler or joins any squad, and becomes INERT (it holds nothing, emits nothing,
// takes no hit, is not alive); the original keeps everything. In dev and tests the rejection also throws; in a
// production build it is logged once. A predecessor that is no longer in the sim, or was retired, is replaced.
import type { Actor, SimContext } from '../../../core/contract';

const LIVE = new WeakMap<object, Map<number, Actor>>();

export interface IdClaimer extends Actor {
  inert: boolean;
  retired?: boolean;
}

/** Claim `self.id` in this simulation; false (self made inert) when a live original holds it. */
export function claimLiveId(ctx: SimContext, self: IdClaimer, what: string): boolean {
  let m = LIVE.get(ctx.physics);
  if (!m) LIVE.set(ctx.physics, (m = new Map()));
  const cur = m.get(self.id) as (IdClaimer | undefined) | undefined;
  if (cur && cur !== self && ctx.actors.includes(cur) && !cur.retired && !cur.inert) {
    self.inert = true;
    const msg = `same-id live duplicate rejected: a second ${what} with id ${self.id} while the original is still live — it is inert (a spawn id must be unique)`;
    if (import.meta.env?.PROD) console.error(msg);
    else throw new Error(msg);
    return false;
  }
  m.set(self.id, self);
  return true;
}
