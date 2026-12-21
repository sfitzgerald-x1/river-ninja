// ARCHER PRESSURE (the lead's step B, a rule the user approved: "at most so many able to shoot at once") — enforced ACROSS
// GROUPS, per simulation, keyed by the TARGET. ONE PREDICATE, DERIVED FROM THE WORLD EVERY TIME IT IS ASKED — nothing is
// entered or left on an archer's lifecycle, so nothing can leak:
//  (1) TURNS IN USE at a target = the distinct SHOOTERS (by instance) among
//        · the LIVE archers of the simulation in a draw or a release at him,
//        · the arrows in flight at him that are still DANGEROUS (alive, not a stuck remnant) — whoever or whatever their
//          shooter now is: dead, retired, removed or replaced, an arrow keeps its claim exactly as long as it can hurt
//          (an arrow cut by a retirement can hurt nothing and claims nothing),
//        · the LIVE archers in the cooldown that follows their own arrow at him (a turn INCLUDES THE COOLDOWN, so k
//          archers shoot at k archers' rate whatever their number; a shooter's death ends this part, never the flight).
//      At most PRESSURE.k turns at one target.
//  (2) THE QUEUE: an archer is a WAITER on a step iff it is ELIGIBLE on that step — seen, in range, its cooldown done,
//      not in a shot, the zones and the fort's hold allowing it, its lane clear of allies. Its waiting AGE is the time
//      since it last became eligible: kept across the squad's shot-book refusals (those are not part of eligibility),
//      RESET the step its lane is blocked or any other part lapses. The free turns go to the waiters oldest first.
//      A fort post whose fort's volley is LIVE (its boss in his fight) is not a waiter: it takes a free turn by its fort's
//      own order (ruling (i′)); before and after his fight it is an ordinary waiter.
// STATED LIMITS (the archer reviewer's third read, approved with them):
//  (a) if a waiter's lane becomes blocked on the EXACT step a turn frees, the next eligible archer draws one update
//      (16.7 ms) later — the predicate accepts the previous step's eligibility of an archer not yet updated this step;
//  (b) a turn INCLUDES the cooldown after an archer's own arrow; the "within three of its own cycles" bound on a wait
//      holds only for an archer that STAYS eligible (a lapse restarts its age);
//  (c) with more than two archers at one target, the ORDER of later shots differs from main once a shooter is killed
//      (the reviewer's four-post row: 28 hits a minute against main's 25 over a full minute of throwing) — never more
//      than two physical threats;
//  (d) archers of DIFFERENT groups still miss a target reeling from another group's arrow, as on main (no squad shot
//      book spaces arrivals across groups): the landing-book step.
// (An arrow's claim is read from the arrow records kept here: one per loosed arrow, dropped the moment it can no longer
// hurt.)
// The squad's own 0.8 s shot book (shots.ts) is unchanged. (A target-keyed landing book across groups is a later step.)
// NOTE FOR THE LANDING-BOOK STEP (rn/archer-landing-book): with archers of DIFFERENT groups at one target some arrows
// miss a still target — one aimed while he reels from the other group's arrow (0.23–0.87 s after it) flies wide; the
// same with the budget off (no squad shot book spaces arrivals across groups). Spacing arrivals across groups should
// make it vanish: measure it there (pressure.test's N-groups rows: 24–28 of 30 loosed a minute land).
import type { Actor } from '../../core/contract';
import type { PhysicsWorld } from '../../core/physics';

export const PRESSURE: { k: number; admitHold: number } = {
  /** turns (a draw → its arrow's flight → the cooldown after it) at one target at once, across all groups */
  k: 2,
  /** s: a waiter blocks an award only if its own draw checks admitted a draw within this long (a squad's shot book that
   *  refuses it a moment keeps its precedence; one its books keep refusing stops blocking anyone after this) */
  admitHold: 3.0,
};

/** (bench / tests) the budget off, to measure against main. */
export const PRESSURE_SWITCH = { budget: true };

/** What the predicate reads of an archer, NOW (its own live state; nothing is registered). */
export interface PressureFacts {
  /** the target of its draw / release, or null */
  shootingAt: number | null;
  /** the target of the cooldown that follows its own arrow, or null */
  coolingAt: number | null;
  /** sim time of the last step it was ELIGIBLE as a waiter (−∞ if never), and since when it has been continuously */
  eligibleAt: number;
  eligibleSince: number;
  /** the target it waits for */
  waitsFor: number | null;
  /** sim time of the last step its own draw checks admitted a draw (only an archer that could draw blocks an award) */
  admitAt: number;
  /** a fort post: the sim time of its last bid in its fort's LIVE volley, and the fort that nominated it then (the fort's
   *  gap open, none of its draws under way), else null */
  fortBidAt: number;
  fortBid: number | null;
}
export interface PressureArcher extends Actor {
  pressureFacts(): PressureFacts;
}
const isPressureArcher = (a: Actor): a is PressureArcher => typeof (a as Partial<PressureArcher>).pressureFacts === 'function';

/** One loosed arrow: its projectile, the shooter (instance), the target it was loosed at. */
interface ArrowRecord {
  proj: { alive(): boolean; isStuck?(): boolean };
  shooter: object;
  target: number;
}
const ARROWS = new WeakMap<PhysicsWorld, ArrowRecord[]>();
/** The simulation's current actor list (the latest the world was asked with: a pointer, not a registry). */
const ACTORS = new WeakMap<PhysicsWorld, Actor[]>();

/** Record an arrow loosed at `target` by `shooter` (called at the release). */
export function noteArrow(world: PhysicsWorld, proj: ArrowRecord['proj'], shooter: object, target: number): void {
  let a = ARROWS.get(world);
  if (!a) ARROWS.set(world, (a = []));
  a.push({ proj, shooter, target });
}
const dangerous = (r: ArrowRecord) => r.proj.alive() && !(r.proj.isStuck?.() ?? false);

/** The shooters (instances) holding a turn at `target` now, `me` excluded. */
function turns(world: PhysicsWorld, actors: Actor[], target: number, me: object | null): Set<object> {
  ACTORS.set(world, actors);
  const s = new Set<object>();
  for (const a of actors) {
    if (a === me || !isPressureArcher(a) || !a.alive()) continue;
    const f = a.pressureFacts();
    if (f.shootingAt === target || f.coolingAt === target) s.add(a);
  }
  const recs = ARROWS.get(world);
  if (recs) {
    for (let i = recs.length - 1; i >= 0; i--) if (!dangerous(recs[i])) recs.splice(i, 1);
    for (const r of recs) if (r.target === target && r.shooter !== me) s.add(r.shooter);
  }
  return s;
}

/** The turns in use at `target` now (shooter ids), read from `actors` and the world's arrows — the predicate's own count. */
export function turnsInUse(world: PhysicsWorld, actors: Actor[], target: number): number[] {
  return [...turns(world, actors, target, null)].map((a) => (a as { id: number }).id);
}

/** An archer's waiting state (its own): the last step it was eligible, since when continuously, for which target. */
export interface Eligibility {
  eligibleAt: number;
  eligibleSince: number;
  waitFor: number | null;
  /** the last step its own draw checks admitted a draw — WITHIN THIS eligibility period (cleared when the period restarts) */
  admitAt: number;
}
/** THE QUEUE's one rule, applied by the archer on every step it is ELIGIBLE: its age runs from the step it became eligible
 *  — any step it was not (a blocked lane, a lost sighting, a shot, its cooldown) or another target restarts it. */
export function stampEligible(e: Eligibility, now: number, dt: number, target: number): void {
  if (e.eligibleAt < now - dt - 1e-6 || e.waitFor !== target) {
    e.eligibleSince = now;
    e.admitAt = -Infinity; // (Sol #446 re-read (2): an admission belongs to its uninterrupted eligibility period and target)
  }
  e.eligibleAt = now;
  e.waitFor = target;
}

/** (tests / debug) the turns in use at `target` now, as shooter ids — read from the world's current actors. */
export function slotHolders(world: PhysicsWorld, target: number): number[] {
  return [...turns(world, ACTORS.get(world) ?? [], target, null)].map((a) => (a as { id: number }).id);
}

/**
 * May archer `me` start a turn at `target` now? Yes when the turns in use (others') plus the eligible waiters OLDER than
 * `me` leave one free (oldest first; equal ages by id). A fort post in its fort's live volley (`fortPost`, awarded by its
 * fort's order) is judged by the same rule against everyone but its own fort's posts. While no more than k archers want a
 * target, nobody is ever refused.
 */
export function maySlot(world: PhysicsWorld, actors: Actor[], me: PressureArcher, target: number, now: number, dt: number, fortPost = false): boolean {
  if (!PRESSURE_SWITCH.budget) return true;
  const used = turns(world, actors, target, me).size;
  // ONE AWARD DECISION for field archers and fort nominees alike (Sol #446 re-read (1)): the older eligible bidders who can
  // draw — field waiters and the other forts' nominees — come first, whatever the update order; a fort's nominee (its
  // post, awarded by its fort's own order after the actor loop) skips only its own fort's posts
  const mine = me.pressureFacts();
  const myFort = fortPost ? mine.fortBid : null;
  let ahead = 0;
  const nominees = new Set<number>();
  for (const a of actors) {
    if (a === me || !isPressureArcher(a) || !a.alive()) continue;
    const f = a.pressureFacts();
    // a waiter: eligible on this step (or the last, when it updates later in this step than `me`), for this target — and
    // not already holding a turn (one that took a turn earlier this step is a holder now, counted in `used`)
    if (f.waitsFor !== target || now - f.eligibleAt > dt + 1e-6 || f.shootingAt !== null || f.coolingAt !== null) continue;
    // ... and one that CAN DRAW: its own draw checks admitted a draw within PRESSURE.admitHold — an archer its squad's books
    // keep refusing keeps its age but blocks no award (Sol #446 (1): a waiter that could never draw shut a clear archer
    // out for 576 updates); a moment's refusal (its own squad's 0.8 s spacing) keeps its precedence
    if (now - f.admitAt > PRESSURE.admitHold + 1e-6) continue;
    // a fort post counts only as its FORT's NOMINEE (its volley live, the fort's gap open): one per fort (Sol #446 (2));
    // a post of a fort whose volley is not live is an ordinary waiter
    if (now - f.fortBidAt <= dt + 1e-6) {
      if (f.fortBid === null || nominees.has(f.fortBid)) continue; // (its fort's gap shut: it waits on its fort, not here)
      if (myFort !== null && f.fortBid === myFort) continue; // (my own fort's posts: the fort orders them)
      nominees.add(f.fortBid);
    }
    if (f.eligibleSince < mine.eligibleSince - 1e-9 || (Math.abs(f.eligibleSince - mine.eligibleSince) <= 1e-9 && a.id < me.id)) ahead++;
  }
  return used + ahead < PRESSURE.k;
}
