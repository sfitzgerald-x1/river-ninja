// Shared helpers of the bandit module (grunt + Bandit King): contract seams not on main yet (one typed place each),
// footing / hazard rules for bodies of any size, squad slash reservations for multi-strike attacks, adding actors.
import type { Actor, AnimState, HitInfo, ProjectileLike, SimContext, ZoneKind } from '../../core/contract';
import type { Box3, Rng, Vec3 } from '../../core/math';
import { bodyBox, type PhysicsWorld } from '../../core/physics';
import { isUnstandableTop, onCapAt } from '../shared/kinematics';
import type { Squad } from '../enemies';
import { squadFor } from '../enemies/squad';
import { steepDescentBottom } from '../enemies/steer';
import { BANDIT_KING, MOVE } from '../shared/tuning';
import { isThrownHit, poiseOf } from '../shared/damage';

// ------------------------------------------------------------------ contract seams
/** The slide attack's leg cut (plan §11.7; HitKind 'legSweep'). */
export const isLegSweep = (hit: HitInfo): boolean => hit.kind === 'legSweep';

/** The knockdown anim states (plan §11.7). */
export const ANIM_KNOCKDOWN: AnimState = 'knockdown';
export const ANIM_GET_UP: AnimState = 'getUp';


// ------------------------------------------------------------------ footing
const HAZARDS: readonly ZoneKind[] = ['deepWater', 'killVolume'];

/**
 * `phys.waterAt(x, z)`, skipping the call when no river segment can reach x / z — an allocation-free broad phase read
 * LIVE from the level's rivers every time (the contract lets River points / widths be edited in place: nothing is
 * cached). Conservative: waterAt is wet only within the nearest segment's interpolated half-width, which never exceeds
 * the larger end width / 2, so a point beyond that from EVERY segment is dry and the answer is identical. (The engine's
 * waterAt measures with Math.hypot, which allocates: the King's planner samples thousands of cells.)
 */
export function waterAtNear(phys: PhysicsWorld, x: number, z: number, near?: RiverSegments): ReturnType<PhysicsWorld['waterAt']> {
  const rivers = phys.level.rivers;
  if (near) {
    // only the segments that can reach the area `near` was built for (riverSegmentsNear): the same test on each
    const s = near.segs;
    for (let k = 0; k < near.n; k += 2) if (segReaches(rivers[s[k]], s[k + 1], x, z)) return phys.waterAt(x, z);
    return null;
  }
  for (const r of rivers) for (let i = 0; i < r.points.length - 1; i++) if (segReaches(r, i, x, z)) return phys.waterAt(x, z);
  return null;
}

/** Is x / z within river `r`'s segment `i`'s larger end half-width (+ 1 cm)? (waterAtNear's broad-phase test) */
function segReaches(r: PhysicsWorld['level']['rivers'][number], i: number, x: number, z: number): boolean {
  const a = r.points[i];
  const b = r.points[i + 1];
  const ex = b.x - a.x;
  const ez = b.y - a.y;
  const l2 = ex * ex + ez * ez || 1;
  const t = Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.y) * ez) / l2));
  const dx = x - (a.x + ex * t);
  const dz = z - (a.y + ez * t);
  const half = Math.max(r.widths[i], r.widths[i + 1]) / 2 + 0.01;
  return dx * dx + dz * dz <= half * half;
}

/**
 * UNREACHED: would a body at x / z stand in a river too deep for it: its surface more than `wade` m above the FLOOR there, the
 * first one at or below `fromY` (terrain or a solid's top: a deck or a stone above the water is dry)? 1 cm of grace, so that a bed
 * of exactly `wade` is waded. No floor is looked for, and nothing allocated, where no river is near.
 */
export function tooWet(phys: PhysicsWorld, x: number, z: number, fromY: number, wade: number): boolean {
  const w = waterAtNear(phys, x, z);
  return w !== null && w.surfaceY - phys.groundHeight(x, z, fromY).y > wade + 0.01;
}

/** Tests compare the planner's warm with and without the river-segment narrowing; the game leaves it on. */
export const RIVER_NEAR = { on: true };

/** The river segments that can reach an area (pairs: river index, segment index, in the first `n` entries of `segs`).
 *  `segs` is sized ONCE (riverSegmentsBuffer: two entries per segment of the level) and never grows. */
export interface RiverSegments {
  readonly segs: Int32Array;
  n: number;
}

/** The narrowing's domain: river points within ± RIVER_DOMAIN m (far outside any level). There a segment's projection is
 *  exact to well under 1e-9 m against the 1 cm margin, so a segment left out provably cannot reach a sample; a level with
 *  a river point beyond it takes the full query (riverSegmentsNear answers null). */
export const RIVER_DOMAIN = 1e5;

/** A buffer for riverSegmentsNear / narrowSegments: two entries per river segment of the level, allocated once. */
export function riverSegmentsBuffer(phys: PhysicsWorld): RiverSegments {
  return { segs: new Int32Array(2 * riverSegmentCount(phys)), n: 0 };
}
function riverSegmentCount(phys: PhysicsWorld): number {
  let n = 0;
  for (const r of phys.level.rivers) n += Math.max(0, r.points.length - 1);
  return n;
}

/**
 * Fill `out` with every river segment whose reach (its bounding box grown by its larger end half-width + 1 cm) overlaps
 * the box x0..x1 / z0..z1, read LIVE from the level's rivers (rebuild it whenever the area or the step changes). For a
 * point inside the box, waterAtNear over this list answers exactly as over every segment: a segment left out cannot
 * reach any point of the box. (perf: the King's planner warm sampled 25–50 points a cell, each over all the journey's
 * 450 segments — 60 % of his update in his fort.)
 */
export function riverSegmentsNear(phys: PhysicsWorld, x0: number, z0: number, x1: number, z1: number, out: RiverSegments): RiverSegments | null {
  const rivers = phys.level.rivers;
  // the full query instead: a river point outside the narrowing's domain, or more segments than the buffer was sized for
  // (a river edited longer since): never a grown buffer
  if (2 * riverSegmentCount(phys) > out.segs.length) return null;
  for (const r of rivers) for (const p of r.points) if (!(Math.abs(p.x) <= RIVER_DOMAIN && Math.abs(p.y) <= RIVER_DOMAIN)) return null;
  let n = 0;
  for (let ri = 0; ri < rivers.length; ri++)
    for (let i = 0; i < rivers[ri].points.length - 1; i++)
      if (segBoxOverlaps(rivers[ri], i, x0, z0, x1, z1)) {
        out.segs[n++] = ri;
        out.segs[n++] = i;
      }
  out.n = n;
  return out;
}

/** riverSegmentsNear for a smaller box, from a list already built for a box containing it (the same test, fewer
 *  candidates). */
export function narrowSegments(phys: PhysicsWorld, from: RiverSegments, x0: number, z0: number, x1: number, z1: number, out: RiverSegments): RiverSegments {
  // (out is sized as `from` is: a subset never outgrows it)
  const rivers = phys.level.rivers;
  const s = from.segs;
  let n = 0;
  for (let k = 0; k < from.n; k += 2)
    if (segBoxOverlaps(rivers[s[k]], s[k + 1], x0, z0, x1, z1)) {
      out.segs[n++] = s[k];
      out.segs[n++] = s[k + 1];
    }
  out.n = n;
  return out;
}

/** Does river `r`'s segment `i`, grown by its larger end half-width + 1 cm, overlap the box x0..x1 / z0..z1? */
function segBoxOverlaps(r: PhysicsWorld['level']['rivers'][number], i: number, x0: number, z0: number, x1: number, z1: number): boolean {
  const a = r.points[i];
  const b = r.points[i + 1];
  const half = Math.max(r.widths[i], r.widths[i + 1]) / 2 + 0.01;
  return !(Math.min(a.x, b.x) - half > x1 || Math.max(a.x, b.x) + half < x0 || Math.min(a.y, b.y) - half > z1 || Math.max(a.y, b.y) + half < z0);
}

/** Is a body of `radius` / `height` with its feet at `feet` inside (or dipping into) a hazard zone? */
export function hazardFor(phys: PhysicsWorld, feet: Vec3, radius: number, height: number, margin = 0): boolean {
  const b = bodyBox({ pos: { x: feet.x, y: feet.y - 0.5, z: feet.z }, radius: radius + margin, height: height + 0.5 });
  for (const k of HAZARDS) if (phys.inZone(b, k)) return true;
  return false;
}

/**
 * THE footing rule of every voluntary move (walk, lunge, charge, separation push): the ground under the proposed
 * CENTRE is at most `maxDrop` below the current feet, and the body there is not in a hazard.
 */
export function supportedAt(phys: PhysicsWorld, from: Vec3, x: number, z: number, radius: number, height: number, maxDrop: number): boolean {
  const g = phys.groundHeight(x, z, from.y + MOVE.stepHeight + 0.05);
  const tol = 0.02; // the feet rest a hair above their support: a drop of exactly maxDrop stays allowed
  if (!Number.isFinite(g.y) || from.y - g.y > maxDrop + tol) return false;
  // a tree trunk's (or a boss ward's) TOP is no footing for any body (shared isUnstandableTop)
  if (isUnstandableTop(g.solid)) return false;
  if (onCapAt(phys, x, g.y, z, radius, height)) return false; // (#470: the full footprint on a slideTop cap — the shared probe, not the centre sample)
  // a steep (unwalkable) terrain descent is measured in full, not step by step (a slope is a drop too)
  const l = Math.hypot(x - from.x, z - from.z);
  if (l > 1e-4 && !g.solid && from.y - g.y > MOVE.stepHeight * 0.1) {
    const bottom = steepDescentBottom(phys, x, z, { x: (x - from.x) / l, y: 0, z: (z - from.z) / l }, from.y + MOVE.stepHeight + 0.05);
    if (from.y - bottom > maxDrop + tol) return false;
  }
  return !hazardFor(phys, { x, y: g.y, z }, radius, height);
}

/** Free standing spot for a body at x/z near height `nearY`: the ground there, or null (solid / hazard / no room). */
export function standable(phys: PhysicsWorld, x: number, z: number, nearY: number, radius: number, height: number): Vec3 | null {
  const g = phys.groundHeight(x, z, nearY + 1.5);
  if (!Number.isFinite(g.y) || Math.abs(g.y - nearY) > 1.6) return null;
  if (isUnstandableTop(g.solid)) return null; // a trunk / ward top: never a place to stand, land or wait
  if (onCapAt(phys, x, g.y, z, radius, height)) return null; // (#470: the full footprint on a slideTop cap — the shared probe, not the centre sample)
  const feet = { x, y: g.y, z };
  if (hazardFor(phys, feet, radius, height, 0.1)) return null;
  if (!phys.isFree(bodyBox({ pos: { x, y: g.y + 0.02, z }, radius, height: height - 0.05 }))) return null;
  // support under the corners too (no overhang over a drop)
  for (const [sx, sz] of [
    [-radius, -radius],
    [radius, -radius],
    [-radius, radius],
    [radius, radius],
  ]) {
    const c = phys.groundHeight(x + sx * 0.8, z + sz * 0.8, g.y + 0.3);
    if (g.y - c.y > MOVE.stepHeight) return null;
  }
  return feet;
}

// ------------------------------------------------------------------ squad: extra slash reservations
/**
 * The squad keeps ONE landing time per member. A multi-strike attack (the King's flurry, a charge's run) reserves its
 * later strikes through "echo" members: synthetic squad members that are alive while the owner's attack holds them, so
 * every squad-mate's `canSlash` sees all of the attack's landing times. Echo ids are negative (never an actor id).
 */
/** One simulation frame (s). */
const FRAME = 1 / 60;

export class SlashEchoes {
  private readonly ids: number[];
  private held = false;
  /** The echo members (their identity: a release strips only its own — never a same-id successor's, K9.4). */
  private readonly echoes: { id: number; pos: Vec3; alive: () => boolean; owner: object }[];
  constructor(
    private readonly ownerId: number,
    count: number,
    private readonly owner: object = {},
  ) {
    this.ids = Array.from({ length: count }, (_, k) => -(ownerId * 16 + k + 1));
    this.echoes = this.ids.map((id) => ({ id, pos: { x: 0, y: -1e6, z: 0 }, alive: () => this.held, owner }));
  }
  /** May the owner's strikes land at all of `times` (each clear of every OTHER member's reservation)? Call it with no
   *  attack held (its own echoes released: they are no squad members then, so canSlash ignores them). */
  canAll(sq: Squad, times: readonly number[]): boolean {
    // ± one frame: a scheduled landing happens on the first FRAME at or after its time (and so does a mate's), so two
    // reservations exactly the spacing apart can land a frame closer — keep a frame of slack either way
    for (const t of times) for (const e of [-FRAME, 0, FRAME]) if (!sq.canSlash(this.ownerId, t + e)) return false;
    return true;
  }
  /** Reserve `times` (first under the owner's id, the rest under echoes). */
  reserve(sq: Squad, times: readonly number[]): void {
    this.release(sq);
    this.held = true;
    sq.reserveSlash(this.ownerId, times[0]);
    for (let k = 1; k < times.length && k - 1 < this.ids.length; k++) {
      const m = this.echoes[k - 1];
      sq.join(m);
      sq.reserveSlash(m.id, times[k]);
    }
  }
  /** Release (OBJECT-IDENTITY-safe: only what this owner and its own echo members hold). */
  release(sq: Squad | null): void {
    this.held = false;
    if (!sq) return;
    const own = sq.members.get(this.ownerId);
    if (!own || own === this.owner) sq.cancelSlash(this.ownerId);
    for (const m of this.echoes) {
      const cur = sq.members.get(m.id);
      if (cur && cur !== m) continue;
      sq.cancelSlash(m.id);
      sq.members.delete(m.id);
    }
  }
}

// ------------------------------------------------------------------ adding actors mid-simulation
/**
 * Add an actor to the running simulation (`SimContext.spawnActor`): it joins AFTER this step's actor loop — visible to
 * this step's projectiles and to the next step's bodies — and gets its first update on the next step. So an actor
 * spawned mid-step must already stand in a valid pose (a vaulter at its vault start, invulnerable).
 */
export function addActor(ctx: SimContext, a: Actor): void {
  ctx.spawnActor(a);
}

// ------------------------------------------------------------------ the squad's CONTACT gate (K2 S2)
/**
 * Slash reservations protect scheduled starts; a target that walks into a wedge late can still take two strikes from two
 * squad members closer than the spacing. At CONTACT (before the victim's mercy frames), a strike on the player is
 * WITHHELD when another member's strike reached him within CONTACT_SPACING. One record per squad.
 */
/**
 * K9 (BANDIT_KING.henchmen.holdInOpenings): the King's openings are his own — while he is in a stun, a teeter, a poise
 * break or a recovery no henchman STARTS a wind-up (one already winding up finishes; they keep moving). The King
 * registers his squad here; a henchman asks him LIVE, so the hold ends the moment his state leaves the opening: on the
 * same tick for henchmen that update after him, on the next tick for any that update before him.
 */
export const KING_OF_SQUAD = new WeakMap<object, SquadKing>();
/** What a henchman asks its group's King (king.ts implements it). */
export interface SquadKing {
  readonly id: number;
  alive(): boolean;
  inOpening(): boolean;
  /** Engaged in the open camp: the group tracks the player wherever he goes (no leash, no reset while he lives). */
  pursuing(): boolean;
  /** Ruling 4: no walkable route reaches the player — he and his henchmen hold their ground within the cleaver's range. */
  cannotReach(): boolean;
  /** The next point toward `to` from `from` through his camp's wall (an open ground-level entrance), else `to`. */
  campWaypoint(ctx: SimContext, from: Vec3, to: Vec3): Vec3;
}

/**
 * A spot to search round `lk` (a lost player's last known position): a standable point (body `r` / `h`, within a step
 * of `y`… or of lk's floor) at most 6 m from it, drawn from `rng` — null when none of a few draws stands.
 */
export function searchSpot(ctx: SimContext, rng: Rng, lk: Vec3, y: number, r: number, h: number): Vec3 | null {
  for (let k = 0; k < 6; k++) {
    const a = rng.next() * Math.PI * 2;
    const d = 1.5 + rng.next() * 4.5;
    const x = lk.x + Math.sin(a) * d;
    const z = lk.z + Math.cos(a) * d;
    const spot = standable(ctx.physics, x, z, Math.max(y, lk.y), r, h);
    if (spot && !hazardFor(ctx.physics, spot, r, h)) return spot;
  }
  return null;
}

/**
 * K9.3 — SAME IDS ACROSS A RE-SPAWN (the game's run resume removes an unbeaten boss's group and adds fresh actors WITH
 * THE SAME SPAWN IDS; an actor removed without `retire` leaves its claims in the squad). A newcomer purges every claim
 * of a squad member that is no longer in the sim — its slash reservation, its tokens, its roster entry — and the slash
 * echoes of a King that is gone; only a member that is LIVE and IN THE SIM under the same id makes the newcomer a
 * DUPLICATE (made inert; `duplicateFound` reports it).
 */
export function purgeClaims(sq: Squad, id: number): void {
  sq.cancelSlash(id);
  sq.release(id);
  sq.members.delete(id);
}
/** Echo ids a King's SlashEchoes reserve under (see SlashEchoes): -(owner·16 + k + 1). */
export const echoOwner = (id: number): number => Math.floor((-id - 1) / 16);
export function purgeStale(sq: Squad, actors: readonly Actor[]): void {
  const inSim = new Set<unknown>(actors);
  const ids = new Set(actors.map((a) => a.id));
  for (const [id, m] of [...sq.members]) {
    // an echo is its OWNER's (object identity when it carries one; else by its id)
    const owner = (m as { owner?: object }).owner;
    const stale = id < 0 ? (owner ? !inSim.has(owner) : !ids.has(echoOwner(id))) : !inSim.has(m);
    if (stale) purgeClaims(sq, id);
  }
}
/**
 * K9.4 ADMISSION — one rule for every entry point that can engage, hurt, alert or spring an actor (update, receiveHit,
 * notice, springGroup): an id's OWNER is the first actor with it admitted that is not dead, not retired and not inert;
 * a later one while that owner is LIVE AND IN THE SIM is a duplicate (inert in every build). Death frees the id (a
 * corpse does not block its replacement); an owner no longer in the sim is replaced (the newcomer purges its claims).
 */
export type Admittable = {
  readonly id: number;
  alive(): boolean;
  gone?(): boolean;
  rejectDuplicate?(ctx: SimContext, ownerId?: number): void;
  /** Keeps its id reserved while it is in the sim even when not alive (a fallen King: K-RESUME.1). Default: alive(). */
  holdsId?(): boolean;
};
const ID_OWNERS = new WeakMap<object, Map<number, Admittable>>();
/** Eligible to own an id / a group: living, not retired, not rejected, not leaving (inert and retired actors report
 *  `alive()` false; a corpse is not eligible: death frees the id). */
export const eligibleOwner = (a: Admittable): boolean => a.alive() && !(a.gone?.() ?? false);
/**
 * K-RESUME tie-break: when no live registered owner remains, the owner is the EARLIEST eligible actor with that id in
 * the CURRENT `ctx.actors` — whichever is touched first (an earlier one not yet admitted still wins). The admitted owner
 * rejects every LATER live actor with its id at once, so an untouched duplicate can never take over later.
 */
export function admitId(ctx: SimContext, self: Admittable): boolean {
  let reg = ID_OWNERS.get(ctx.physics);
  if (!reg) ID_OWNERS.set(ctx.physics, (reg = new Map()));
  const prev = reg.get(self.id);
  if (prev === self) return true;
  if (prev && (prev.holdsId ? prev.holdsId() : prev.alive()) && ctx.actors.includes(prev as unknown as Actor)) return false;
  const first = ctx.actors.find((a) => a.id === self.id && eligibleOwner(a as unknown as Admittable));
  if (first && (first as unknown) !== self) return false;
  reg.set(self.id, self);
  for (const a of ctx.actors) if ((a as unknown) !== self && a.id === self.id && eligibleOwner(a as unknown as Admittable)) (a as unknown as Admittable).rejectDuplicate?.(ctx, self.id);
  return true;
}
/** Retire: the id is free again (only if `self` holds it). */
export function releaseId(ctx: SimContext, self: Admittable): void {
  const reg = ID_OWNERS.get(ctx.physics);
  if (reg?.get(self.id) === self) reg.delete(self.id);
}
/** A King's predecessor under the same id left echoes: they go (the newcomer has reserved none yet). */
export function purgeEchoesOf(sq: Squad, ownerId: number): void {
  for (const id of [...sq.members.keys()]) if (id < 0 && echoOwner(id) === ownerId) purgeClaims(sq, id);
}
/** Production builds log a duplicate once; dev and tests throw (the duplicate is already inert either way). */
export const isProduction = (): boolean =>
  (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.NODE_ENV === 'production' ||
  (import.meta as unknown as { env?: { PROD?: boolean } }).env?.PROD === true;
const reportedDuplicates = new Set<string>();
export function duplicateFound(what: string, id: number, groupId: number): void {
  const msg = `[bandit] a second live ${what} ${id} in group ${groupId}: the newcomer is inert (the original keeps its squad, tokens and henchmen)`;
  if (!isProduction()) throw new Error(msg);
  const key = `${what}:${id}:${groupId}`;
  if (reportedDuplicates.has(key)) return;
  reportedDuplicates.add(key);
  console.warn(msg);
}

export const CONTACT_SPACING = 0.25;
const lastContact = new WeakMap<Squad, { t: number; by: number; owner?: object }>();
/** Bench counters (tests read and reset them). */
export const CONTACT_STATS = { strikes: 0, withheld: 0 };
/**
 * May `by`'s strike reach the player now? (K-RESUME: the stamp carries its OWNER OBJECT — with `ctx`, a stamp whose
 * owner is no longer in the sim, or is retired / leaving (`gone()`), has expired: an orphaned stamp never withholds
 * anything, whoever asks. A member that merely DIED keeps its stamp for the spacing window: its body is still in the
 * sim, and a live fight stays byte-identical. Callers without an owner or ctx keep the id-only rule.)
 */
export function contactAllowed(sq: Squad, by: number, time: number, ctx?: { readonly actors: readonly Actor[] }): boolean {
  CONTACT_STATS.strikes++;
  const c = lastContact.get(sq);
  const o = c?.owner as Partial<Actor> | undefined;
  if (c && ctx && o && (!ctx.actors.includes(o as Actor) || (typeof o.gone === 'function' && o.gone()))) {
    lastContact.delete(sq);
    return true;
  }
  if (c && c.by !== by && time - c.t < CONTACT_SPACING - 1e-9) {
    CONTACT_STATS.withheld++;
    return false;
  }
  return true;
}
/** Stamp a strike's contact (`owner`: the striking actor object, so the stamp dies with it). */
export function noteContact(sq: Squad, by: number, time: number, owner?: object): void {
  lastContact.set(sq, { t: time, by, owner });
}
/**
 * ARENA 1 (ruling b) — for the ARCHERS of a Bandit King's group (the archer class calls it, no import of king.ts):
 * true while the group's King is in an opening (a stun, a teeter, a poise break, a recovery, his cleaver's release) — no
 * archer STARTS a draw then (a draw already begun finishes), the same hold his henchmen keep. False for a group with no
 * King, a dead one, or BANDIT_KING.henchmen.holdInOpenings off.
 */
export function bossHoldsSquad(ctx: SimContext, groupId: number): boolean {
  if (!BANDIT_KING.henchmen.holdInOpenings) return false;
  const k = KING_OF_SQUAD.get(squadFor(ctx.physics, groupId));
  return !!k && k.alive() && k.inOpening();
}
/**
 * ARENA 1 — an ARROW of `owner` (an archer of a Bandit King's group) about to land on the player: the group's shared
 * CONTACT STAMP (the 0.25 s slash spacing his blade and his henchmen keep). Returns false when another member's strike
 * landed within the spacing (the arrow then does no damage: treat it as a miss); true otherwise, and records it. A
 * group with no King: always true (nothing recorded).
 */
export function groupContactGate(ctx: SimContext, groupId: number, owner: Actor): boolean {
  const sq = squadFor(ctx.physics, groupId);
  if (!KING_OF_SQUAD.has(sq)) return true;
  if (!contactAllowed(sq, owner.id, ctx.time, ctx)) return false;
  noteContact(sq, owner.id, ctx.time, owner);
  return true;
}
/** Clear the squad's stamp only if THAT object made it (a boss's retire / reset; a living mate's spacing is untouched). */
export function clearContact(sq: Squad, owner: object): void {
  if (lastContact.get(sq)?.owner === owner) lastContact.delete(sq);
}

// ------------------------------------------------------------------ the henchman's vault (one arc for the hop and its check)
export const VAULT_LIFT = 1.2;
/** Where a vaulting body is at fraction f of its hop from `a` to `b` (a straight line plus a 1.2 m parabolic lift). */
export function vaultPoint(a: Vec3, b: Vec3, f: number, lift: number = VAULT_LIFT): Vec3 {
  const arc = 4 * lift * f * (1 - f);
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f + arc, z: a.z + (b.z - a.z) * f };
}

/**
 * Is a vault from `from` to `to` (the vaultPoint arc) clear of solids at every frame of `duration`, for a body of
 * radius `r`, height `h`? The King's entry check and a henchman's mid-vault retarget use this same sweep.
 */
export function vaultArcClear(physics: PhysicsWorld, from: Vec3, to: Vec3, duration: number, dt: number, r: number, h: number, lift: number = VAULT_LIFT): boolean {
  const n = Math.max(1, Math.ceil(duration / dt) + 1);
  for (let k = 0; k <= n; k++) {
    const q = vaultPoint(from, to, k / n, lift);
    if (!physics.isFree(bodyBox({ pos: { x: q.x, y: q.y + 0.02, z: q.z }, radius: r - 0.01, height: h - 0.04 }))) return false;
  }
  return true;
}

// ------------------------------------------------------------------ the contact gate for THROWN things (K3 S1)
/**
 * A projectile whose hits on the player go through the squad's contact gate: at contact (before the hit is delivered)
 * a cleaver checks the gate and records its contact under its thrower's id. A WITHHELD cleaver passes through the
 * player harmlessly (delivered as evaded — the kit flies it on, exactly as through a dodge). Everything else of the
 * projectile (view, cut(), flight preview, radius) is the kit's own.
 */
export function gateProjectile(p: ProjectileLike, sq: Squad, ownerId: number, owner?: Actor): ProjectileLike {
  const update = (ctx: SimContext): void => {
    // K9.4: a projectile whose OWNER OBJECT has left the sim (removed, retired) or is dead cuts itself — nothing of a
    // replaced or fallen King lands on the player (removed the way a cut shuriken is: no impact)
    if (owner && (!owner.alive() || !ctx.actors.includes(owner))) {
      (p as ProjectileLike & { cut?: () => void }).cut?.();
      return;
    }
    const player = ctx.player;
    if (!player) return p.update(ctx);
    const gated = new Proxy(player, {
      get(t, k) {
        if (k === 'receiveHit')
          return (hit: HitInfo, c: SimContext) => {
            if (!contactAllowed(sq, ownerId, c.time, c)) return { applied: false, evaded: true, killed: false, damage: 0 };
            noteContact(sq, ownerId, c.time, owner);
            return t.receiveHit(hit, c);
          };
        const v = Reflect.get(t, k, t);
        return typeof v === 'function' ? v.bind(t) : v;
      },
    });
    p.update({ ...ctx, player: gated, actors: ctx.actors.map((a) => (a === player ? gated : a)) });
  };
  return new Proxy(p, {
    get(t, k) {
      if (k === 'update') return update;
      const v = Reflect.get(t, k, t);
      return typeof v === 'function' ? v.bind(t) : v;
    },
  });
}

/**
 * A body's bounds as a MEMOISED FROZEN SNAPSHOT (no allocation per call): the last box and the inputs it was built from
 * (feet position, radius, height); unchanged inputs → the same object; changed → a new frozen box. Never mutated in
 * place, so a caller holding an older box keeps a consistent one. (The boss coder's BoundsMemo pattern.)
 */
export class BoundsMemo {
  private box: Readonly<Box3> | null = null;
  private x = NaN;
  private y = NaN;
  private z = NaN;
  private r = NaN;
  private h = NaN;
  get(pos: Vec3, radius: number, height: number): Box3 {
    if (this.box && pos.x === this.x && pos.y === this.y && pos.z === this.z && radius === this.r && height === this.h) return this.box as Box3;
    const b = bodyBox({ pos, radius, height });
    this.box = Object.freeze({ min: Object.freeze({ ...b.min }), max: Object.freeze({ ...b.max }) });
    this.x = pos.x;
    this.y = pos.y;
    this.z = pos.z;
    this.r = radius;
    this.h = height;
    return this.box as Box3;
  }
}
/** The bounds of a body that has left the world: nothing can collide with or target it. */
export const GONE_BOX: Box3 = Object.freeze({ min: Object.freeze({ x: 0, y: -1e6, z: 0 }), max: Object.freeze({ x: 0, y: -1e6, z: 0 }) }) as Box3;

/** A burn tick of a fire patch (shared fire.ts delivers kind 'fire' / 'enemyFire' with zero poise, not thrown). */
export function isBurnTick(hit: HitInfo): boolean {
  return (hit.kind === 'fire' || (hit.kind as string) === 'enemyFire') && poiseOf(hit) === 0 && !isThrownHit(hit);
}
