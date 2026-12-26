// "Is this squad-mate at rest?" — owned by the mechanics lead. One predicate for every class's `canSleep` group check
// (core's activation stops updating a distant actor whose canSleep(ctx) is true; sleeping must be INVISIBLE, so a
// sleeper's whole group must be doing nothing that could touch it — a mate walking home UNAWARE still pushes it by
// separation: reviewed on the archer, 0.13 m of drift in 5 s).
import type { Actor, SimContext } from '../../core/contract';

/**
 * Implemented by every enemy class that can sleep or stand in a squad with one: true only while this actor is doing
 * NOTHING — unaware with an empty detection meter, motionless at its post (no move or turn requested, no leftover
 * speed or push, not walking home, not patrolling, not rising or re-arming), nothing in flight, no timer running whose
 * expiry acts on the world. It is the class's own canSleep conditions WITHOUT the group check (so it never recurses).
 */
export interface RestingActor {
  atRest(): boolean;
  /** A lookout with nothing to do but turn from one of her directions to the next, on her own spot: her mates may sleep by her (she is held
   *  herself, her watch goes on). False in the very step she perceives or is told anything. */
  onlyWatches?(): boolean;
}

/**
 * Whether squad-mate `a` lets the rest of its group sleep. A dead member never keeps a group awake by this rule (a
 * class with a "fresh body not yet seen" rule checks that itself). A member that publishes `atRest()` answers for
 * itself. Any other member is at rest only when it is unaware (or publishes no awareness) AND its velocity is exactly
 * zero — conservative: an unsupported class that moves keeps the group awake.
 */
export function memberAtRest(a: Actor): boolean {
  if (!a.alive()) return true;
  const f = (a as Partial<RestingActor>).atRest;
  if (typeof f === 'function') return f.call(a) || !!(a as Partial<RestingActor>).onlyWatches?.();
  const aw = (a as { awareness?: () => string }).awareness;
  if (typeof aw === 'function' && aw.call(a) !== 'unaware') return false;
  const v = a.vel;
  return v.x === 0 && v.y === 0 && v.z === 0;
}

/** Centre-to-centre distance in plan (m) inside which another living body keeps a sleeper awake: the two largest body radii plus a step's travel at any enemy's speed, with room to spare. */
export const SLEEP_BODY_CLEARANCE = 2.5;

/** Centre-to-centre distance in plan (m) under which two bodies may be OVERLAPPING (two body radii with room to spare): separation is still pushing them apart, so even a neighbour at rest keeps a sleeper awake. */
export const SLEEP_OVERLAP = 0.8;

/** Added to the sum of two bodies' radii when testing whether neighbours at rest still overlap (m). */
export const SLEEP_OVERLAP_MARGIN = 0.05;

/**
 * True while any OTHER living body — of any group or faction — that is NOT ITSELF AT REST (memberAtRest) is within
 * SLEEP_BODY_CLEARANCE of `self` in plan and within 3 m in height: body separation would move a sleeper it touches
 * (reviewed on the bandit: a patrol of another group pushed a seated guard 9.8 cm in 10 s, and the dormant guard never
 * moved). A neighbour that is itself unaware and motionless does not count — two bodies at rest do not move each
 * other, so sitters round a camp fire 1.5 m apart and a guard pair at one post may all sleep; the moment one of them
 * stirs it is no longer at rest and the others wake on the next evaluation. The exception: a neighbour within
 * SLEEP_OVERLAP always counts (two motionless bodies spawned overlapping are still being separated: reviewed on the
 * bandit, 0.681 m apart asleep against 0.700 m at full rate). Every class's canSleep returns false
 * while this holds. One pass over ctx.actors, no allocation; core evaluates canSleep every step, so a body walking up
 * wakes the sleeper before contact.
 */
export function bodyNearby(ctx: SimContext, self: Actor): boolean {
  if (!ctx.stirs || ctx.stirs.n % 2) return amongAll(ctx, self);
  const near = amongNear(ctx, ctx.stirs, self);
  if (NEAR_CHECK.on && near !== amongAll(ctx, self)) throw new Error(`bodyNearby: ${self.kind} ${self.id} at ${ctx.time.toFixed(3)} s: ${near} by the note, ${!near} among all (somebody was moved outside every update: stir())`);
  return near;
}
/** For whatever moves somebody outside every update, inside a canSleep: no note from before counts any more. */
export function stir(ctx: SimContext): void {
  if (ctx.stirs) ctx.stirs.n += 2;
}
/** Tests: every question is also asked of everybody, and a difference throws. */
export const NEAR_CHECK = { on: false };

function amongAll(ctx: SimContext, self: Actor): boolean {
  for (const a of ctx.actors) if (a !== self && keepsAwake(a, self)) return true;
  return false;
}
/** Is the body of `a` one that keeps `self` awake (see bodyNearby)? */
function keepsAwake(a: Actor, self: Actor): boolean {
  // (the distance first: nearly all are far away)
  const dx = a.pos.x - self.pos.x;
  const dz = a.pos.z - self.pos.z;
  const d2 = dx * dx + dz * dz;
  if (d2 > SLEEP_BODY_CLEARANCE * SLEEP_BODY_CLEARANCE) return false;
  const dy = a.pos.y - self.pos.y;
  if (dy > 3 || dy < -3 || !a.alive()) return false;
  if (d2 > SLEEP_OVERLAP * SLEEP_OVERLAP && memberAtRest(a)) {
    // a neighbour at rest only counts while the two bodies still OVERLAP (separation's cylinders: half the body box
    // width each): measured on the pair's real radii, since two heavies (0.5 + 0.5) overlap beyond SLEEP_OVERLAP
    // (reviewed: spawned 0.9 m apart they slept at 0.994 m while the full-rate pair kept separating)
    const sb = self.bounds();
    const ob = a.bounds();
    const reach = (sb.max.x - sb.min.x) / 2 + (ob.max.x - ob.min.x) / 2 + SLEEP_OVERLAP_MARGIN;
    if (d2 > reach * reach) return false;
  }
  return true;
}

/**
 * THE NOTE: where everybody stands, in order of z. It holds until the next update (SimContext.stirs): between two updates nobody moves, whoever an update moves. So the
 * sleepers asked one after the other share one, and only those noted within reach are looked at. One note is enough: a Sim's step is never inside another's.
 */
const note = { of: null as object | null, n: -1, who: [] as Actor[], x: new Float64Array(256), z: new Float64Array(256) };
/** m added to the reach when the note is read: for rounding alone. */
const ROUNDING = 1e-6;
/** Who was there when the order was made. */
let roster: Actor[] = [];
function take(ctx: SimContext): void {
  const { actors } = ctx;
  let same = roster.length === actors.length;
  for (let i = 0; same && i < actors.length; i++) same = roster[i] === actors[i];
  if (!same) {
    roster = actors.slice();
    note.who = actors.slice();
    if (note.x.length < actors.length) [note.x, note.z] = [new Float64Array(actors.length * 2), new Float64Array(actors.length * 2)];
  }
  const { who, x, z } = note;
  // (the last order is nearly right: most have not moved)
  for (let i = 0; i < who.length; i++) {
    const a = who[i];
    const ax = a.pos.x;
    const az = a.pos.z;
    let j = i;
    for (; j > 0 && z[j - 1] > az; j--) {
      who[j] = who[j - 1];
      x[j] = x[j - 1];
      z[j] = z[j - 1];
    }
    who[j] = a;
    x[j] = ax;
    z[j] = az;
  }
  note.of = ctx.stirs!;
  note.n = ctx.stirs!.n;
}
function amongNear(ctx: SimContext, stirs: { n: number }, self: Actor): boolean {
  if (note.of !== stirs || note.n !== stirs.n) take(ctx);
  const { who, x, z } = note;
  const reach = SLEEP_BODY_CLEARANCE + ROUNDING;
  const sx = self.pos.x;
  const from = self.pos.z - reach;
  const to = self.pos.z + reach;
  let lo = 0;
  for (let hi = who.length; lo < hi; ) {
    const mid = (lo + hi) >> 1;
    if (z[mid] < from) lo = mid + 1;
    else hi = mid;
  }
  for (let i = lo; i < who.length && z[i] <= to; i++) if (Math.abs(x[i] - sx) <= reach && who[i] !== self && keepsAwake(who[i], self)) return true;
  return false;
}
