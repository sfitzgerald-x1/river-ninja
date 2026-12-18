// (B-RESUME.3 / .4) ONE live actor per spawn id per simulation. The OWNER of an id is the FIRST ELIGIBLE actor with it in
// sim order (`ctx.actors`): not dead (its actual death — the dead flag / dead state, never `alive()`, which a vanished
// phantom also reports false), not retired, not inert. Ownership is thereby released at once by a death, a `retire` or
// a removal from the sim, and the earlier-inserted actor is the original whichever of the two is touched first (a hit
// or a notice can reach the later one before either has updated). Any other LIVE actor with that id violates the spawn
// contract: it is rejected at its first touch — update, receiveHit or notice — before it registers any handler or joins
// any squad, and becomes INERT (it holds nothing, emits nothing, takes no hit, is not alive). In dev and tests the
// rejection also throws; in a production build it is logged once.
import type { Actor, SimContext } from '../../../core/contract';

export interface IdClaimer extends Actor {
  inert: boolean;
  retired?: boolean;
  /** Its ACTUAL death (a corpse), not a bodyless moment. */
  idDead(): boolean;
}
const isClaimer = (a: Actor): a is IdClaimer => typeof (a as Partial<IdClaimer>).idDead === 'function';

/** The owner of `id` in this sim: the first eligible actor with it in sim order (null: none). */
export function liveOwner(ctx: SimContext, id: number): IdClaimer | null {
  for (const a of ctx.actors) if (a.id === id && isClaimer(a) && !a.retired && !a.inert && !a.idDead()) return a;
  return null;
}

/** `self`'s first touch: true when it owns its id (or nobody eligible does); false — and `self` inert — otherwise. */
export function claimLiveId(ctx: SimContext, self: IdClaimer, what: string): boolean {
  const owner = liveOwner(ctx, self.id);
  if (!owner || owner === self) return true;
  self.inert = true;
  const msg = `same-id live duplicate rejected: a second ${what} with id ${self.id} while an earlier one is still live — it is inert (a spawn id must be unique)`;
  if (import.meta.env?.PROD) console.error(msg);
  else throw new Error(msg);
  return false;
}
