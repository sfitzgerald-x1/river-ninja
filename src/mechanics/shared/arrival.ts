// "HAS HE JUST APPEARED?" — owned by the mechanics lead; written by the archer coder. The lead's rule (22 Dec 2026): after the
// player comes back from a death, a load or a boss's exit, NO RANGED ENEMY BEGINS a draw or a cast at him until he has moved
// 3 m from that spot or has begun an attack of his own. Tied to the moment, not to a ground: a no-draw ground at each resume
// point would also silence archers in the middle of a fight there. One place, asked by every class that shoots or casts.
//
// The game announces every arrival with `playerSpawn` (a start, a loaded save, a respawn; a boss's exit is a resume point, so
// it is one of these); `playerRespawn` counts too. A hazard return (back on the bank after a fall) is not an arrival.
import type { Actor, SimContext } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import type { PlayerActor } from './player';
import { PLAYER_ID } from './tuning';

/** How far from the spot he appeared at he must be to count as under way, m (3D). */
export const ARRIVAL_MOVE = 3;

/** Per game (its event bus): where he appeared (null: nothing to protect), and the shurikens he had at the start of his own step. */
interface Arrival {
  at: Vec3 | null;
  ammo: number;
}
const BY_BUS = new WeakMap<SimContext['events'], Arrival>();

/** Listen on this bus (idempotent). Call it before the game announces its start, or that first arrival is missed: the player
 *  does it when he binds his own events. A bus nobody has announced an arrival on protects nobody. */
export function watchArrivals(events: SimContext['events']): void {
  if (BY_BUS.has(events)) return;
  const a: Arrival = { at: null, ammo: 0 };
  BY_BUS.set(events, a);
  const arrive = (e: { pos: Vec3 }) => {
    a.at = { ...e.pos };
    a.ammo = 0; // (counted from his next step on)
  };
  events.on('playerSpawn', arrive);
  events.on('playerRespawn', arrive);
  const struck = (id: number) => {
    if (id === PLAYER_ID) a.at = null;
  };
  // every attack of his, from its first step: the sword (a held stroke at the start of its charge), a throw, a drop, a kill, Ink Fire
  events.on('swipe', (e) => struck(e.ownerId));
  events.on('chargeStart', (e) => struck(e.ownerId));
  events.on('throw', (e) => struck(e.ownerId));
  events.on('dropStart', (e) => struck(e.ownerId));
  events.on('assassinate', (e) => struck(e.attackerId));
  events.on('finisher', (e) => struck(e.attackerId));
  events.on('abilityUsed', (e) => {
    if (e.id === 'fire') struck(e.ownerId);
  });
}

/** Is he under way: ARRIVAL_MOVE away from the spot, or at an attack that no event has announced yet? A throw is announced when the
 *  shuriken leaves his hand, 0.1 s after it is accepted: it is spent at once, so the count has dropped. A held Ink Fire announces
 *  nothing before it is let go. (`fireCharge`: the HUD view's own field, carried by the combat module's hud and not named in PlayerHud) */
function underWay(a: Arrival & { at: Vec3 }, p: Actor): boolean {
  if (Math.hypot(p.pos.x - a.at.x, p.pos.y - a.at.y, p.pos.z - a.at.z) >= ARRIVAL_MOVE) return true;
  const hud = (p as Partial<PlayerActor>).hud?.() as { fireCharge?: unknown; shuriken?: number } | undefined;
  return !!hud && (!!hud.fireCharge || (hud.shuriken ?? 0) < a.ammo);
}

/** The player's own step, at its start: once he is under way the protection is over for this arrival, whether or not anyone is looking
 *  (else he could walk off behind cover, come back to the spot and be protected there for good). Nothing to do at any other time. */
export function stepArrival(events: SimContext['events'], player: PlayerActor): void {
  const a = BY_BUS.get(events);
  if (!a?.at) return;
  if (underWay(a as Arrival & { at: Vec3 }, player)) a.at = null;
  else a.ammo = player.hud().shuriken;
}

/** True while the player has just appeared: do not BEGIN a ranged attack at him (one already under way is not this rule's).
 *  Ask it right before the draw or the cast begins. An attack of his ends it for every enemy at once, on the step it begins. */
export function justArrived(ctx: SimContext): boolean {
  watchArrivals(ctx.events);
  const a = BY_BUS.get(ctx.events)!;
  if (!a.at || !ctx.player) return false;
  if (!underWay(a as Arrival & { at: Vec3 }, ctx.player)) return true;
  a.at = null;
  return false;
}
