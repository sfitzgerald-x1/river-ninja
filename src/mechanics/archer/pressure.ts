// ARCHER PRESSURE (the lead's step B, a rule the user approved: "at most so many able to shoot at once") — enforced ACROSS
// GROUPS, per simulation, keyed by the TARGET:
//  (1) THE SHOOTER BUDGET: at most PRESSURE.k archers (any group, fort posts included) hold a TURN at one target. A turn
//      INCLUDES THE COOLDOWN: it runs from the draw's start through its arrow's flight and the cooldown after it (so k
//      archers shoot at k archers' rate whatever their number); a called-off draw frees it at once. The ARROW owns the
//      flight part: an arrow in the air keeps its claim until it is harmless (landed, missed, despawned) whatever happens
//      to its shooter — death, removal, retirement; the shooter's death ends only the cooldown part. (The holder's own
//      state is read live: nothing to leak.) An archer that finds the budget full WAITS (it keeps tracking and facing);
//      the LONGEST-WAITING archer takes the next free turn. The "within three of its own cycles" bound on a wait holds for
//      an archer that STAYS eligible (seen, in range, its lane clear): one that drops out of the queue lapses after
//      waitStale and starts again at the back.
// The squad's own 0.8 s shot book (shots.ts) is unchanged. (A target-keyed landing book across groups is a later step.)
import type { PhysicsWorld } from '../../core/physics';

export const PRESSURE: { k: number; waitStale: number } = {
  /** archers that may hold a draw / release / arrow in flight at one target at once, across all groups */
  k: 2,
  /** s: a waiting archer that has not been ready to shoot for this long has stopped waiting (its place in the queue lapses) */
  waitStale: 1.0,
};
// NOTE FOR THE LANDING-BOOK STEP (rn/archer-landing-book): with archers of DIFFERENT groups at one target some arrows
// miss a still target — one aimed while he reels from the other group's arrow (0.23–0.87 s after it) flies wide; the
// same with the budget off (no squad shot book spaces arrivals across groups). Spacing arrivals across groups should
// make it vanish: measure it there (pressure.test's N-groups rows: 24–28 of 30 loosed a minute land).

/** (bench / tests) the budget off, to measure against main. */
export const PRESSURE_SWITCH = { budget: true };

/** What the budget needs of an archer. */
export interface SlotHolder {
  readonly id: number;
  /** The target its draw / release / arrow in flight is aimed at, or null when it holds nothing. */
  slotTarget(): number | null;
}

interface Budget {
  archers: Set<SlotHolder>;
  /** target id → archer id → { since: first asked, last: last asked } */
  waiting: Map<number, Map<number, { since: number; last: number }>>;
}
const BUDGETS = new WeakMap<PhysicsWorld, Budget>();
function budgetOf(world: PhysicsWorld): Budget {
  let b = BUDGETS.get(world);
  if (!b) BUDGETS.set(world, (b = { archers: new Set(), waiting: new Map() }));
  return b;
}

/** Register an archer with its simulation's budget (idempotent). */
export function joinBudget(world: PhysicsWorld, a: SlotHolder): void {
  budgetOf(world).archers.add(a);
}
/** Remove an archer (retired / removed): it holds nothing and waits for nothing. */
export function leaveBudget(world: PhysicsWorld, a: SlotHolder): void {
  const b = budgetOf(world);
  b.archers.delete(a);
  for (const w of b.waiting.values()) w.delete(a.id);
}

/** Archers holding a slot at `target` now (tests / debug). */
export function slotHolders(world: PhysicsWorld, target: number): number[] {
  return [...budgetOf(world).archers].filter((a) => a.slotTarget() === target).map((a) => a.id);
}

/**
 * Archer `me` is READY to shoot at `target` now (seen, in range, its cooldown done, nothing of the zones / the fort's hold
 * against it): it keeps (or takes) its place in the queue. Called every step it is ready, whether or not its own draw
 * checks pass this step, so a waiter blocked a moment by its squad's shot book keeps its place.
 */
export function wantSlot(world: PhysicsWorld, me: SlotHolder, target: number, now: number): void {
  const b = budgetOf(world);
  let q = b.waiting.get(target);
  if (!q) b.waiting.set(target, (q = new Map()));
  const w = q.get(me.id);
  if (w) w.last = now;
  else q.set(me.id, { since: now, last: now });
}

/**
 * May archer `me` take a slot at `target` now? The free slots (k minus those held by others) go to the waiters in order
 * of their waiting: yes when the slots held by others plus the waiters AHEAD of `me` leave one free. (While no more than
 * k archers want a target, nobody is ever refused.) A yes removes `me` from the queue. A fort post in its fort's live volley
 * (`fortPost`) is never in the queue: it is admitted whenever fewer than k slots are held by others.
 */
export function maySlot(world: PhysicsWorld, me: SlotHolder, target: number, now: number, fortPost = false): boolean {
  if (!PRESSURE_SWITCH.budget) return true;
  const b = budgetOf(world);
  let held = 0;
  for (const a of b.archers) if (a !== me && a.slotTarget() === target) held++;
  // A FORT POST WHOSE FORT'S VOLLEY IS LIVE (its boss in his fight) counts toward k but does not queue here: it takes a
  // free slot by its fort's own order (the volley's waiting time, its gap, its hold), which the fort has already applied
  // when it asks. Before (and after) its boss's fight a post is an ordinary archer and queues like any other.
  if (fortPost) return held < PRESSURE.k;
  let q = b.waiting.get(target);
  if (!q) b.waiting.set(target, (q = new Map()));
  for (const [id, w] of q) if (now - w.last > PRESSURE.waitStale + 1e-9) q.delete(id);
  let mine = q.get(me.id);
  if (!mine) q.set(me.id, (mine = { since: now, last: now }));
  let ahead = 0;
  for (const [id, w] of q) if (id !== me.id && (w.since < mine.since - 1e-9 || (Math.abs(w.since - mine.since) <= 1e-9 && id < me.id))) ahead++;
  if (held + ahead < PRESSURE.k) {
    q.delete(me.id);
    return true;
  }
  mine.last = now;
  return false;
}
