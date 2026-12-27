import { isOpenRail } from '../../core/physics';
// The ARCHER ninja class (plan §9.2): ranged pressure from high ground. Unaware it guards / patrols / sits and perceives
// exactly like a blade (NINJA cone and detection meter, hearing, suspicious → alert, group shouts), with the longer
// alert range (ARCHER.visionRangeAlert) and the steeper downward look (ARCHER.visionDownDeg) of a perch. Alert:
//
//   POSITION  keep ARCHER.preferMin–preferMax from the PERCEIVED player with a clear line (bounded candidate search
//             around itself + its post, re-planned every ARCHER_AI.replan s); never off its current surface except by a
//             ≤ ARCHER_AI.stepDown step onto safe ground; never into hazards.
//   DRAW      (seen, ≤ her reach (reachNow), line of fire, shot spacing free) 'bowDraw' + 'shoot' telegraph for drawTelegraph s,
//             yaw + pitch tracking the perceived player; aimLock s before release the aim FREEZES on the predicted point
//             (perceived chest + led perceived velocity × (aimLock + flight)); aborted (no arrow) when sight is lost
//             > ARCHER_AI.sightLossAbort s, on any hit, or when a squad-mate stands in the first 6 m of the path / the
//             flight is blocked / the squad's spacing cannot be kept at lock time. A ROLL he begins during the draw breaks
//             the lead: she shoots at the place where he began it, or as little beside it as misses him wherever he goes on to (rollShot).
//             AT ONE WHO CLIMBS, HANGS OR IS IN THE AIR OVER A DROP (isBusyHands) the draw takes climbDraw s and no second
//             archer draws beside her; and nothing is loosed within holdLeaveGrace s of his leaving a hold (she holds the draw).
//   RELEASE   the arrow (combat kit projectile, kind 'arrow', ARCHER arrow numbers) from the bow; 'bowRelease' for
//             ARCHER.release s; cooldown cooldownMin–cooldownMax × classVariance.
//   RETREAT   a perceived player within retreatWithin → break off at chaseSpeed toward the best reachable point away
//             from him (no shots while fleeing) — unless PERCHED (≥ perchHeight above his feet), which it holds until
//             he stands on its surface within perchBreak. CORNERED (no ≥ 1 m retreat, player within jabRange): a
//             telegraphed dagger jab (melee token + squad slash spacing).
//
//   EVADE     (docs/mechanics/star-guard.md, shared/starGuard.ts) struck by a shuriken of the player's she moves as soon as the flinch lets her, and
//             for 3 s evades every further one that finds her free: a step out of the throw's line, or a duck in place. No draw and no jab
//             begins while it runs; one she has begun is never touched by it: from its first step to the end of its recovery stars land.
//
//   BATTLE    (a member of one of Level.battles: shared/battle.ts, shared/turn.ts) her warning and her arrow's whole flight are ONE turn of the
//             group's; she never crosses the ground's edge nor her guardBox, sees and hears nobody beyond it, and begins no draw at one within
//             ARCHER_AI.battleSilent m of her or while she stands by. At bay, with him hanging under her hip-high cover, she leans over it and shoots
//             down from outside it (leanNow). Outside a battle nothing of this runs (update) but her box:
//
//   BOX       (EnemySpawn.guardBox, in a battle or not) no step, evasion, push or blow takes her out of it; set down outside, she walks back in
//             before anything else. In the field, harried in it for ARCHER_AI.harried.after s without a shot, she turns round and shoots (turnsAtBay).
//
// It acts ONLY on perceived positions (sight, hearing, the squad's shared sightings); it shoots only while it sees.
import type { Actor, AnimState, Awareness, CharacterView, EnemySpawn, HitInfo, Level, ProjectileLike, SimContext } from '../../core/contract';
import { ACTIVATION, BODY_SIZE, FIXED_DT, MAX_WALK_SLOPE_DEG } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { angleDiff, clamp, dampAngle, dist3, distXZ, forwardFromYaw, Rng, wrapAngle, yawOf, type Box3 } from '../../core/math';
import { bodyBox, type Body, type PhysicsWorld } from '../../core/physics';
import { groundTop, hazardAt, JUMP_CLEARANCE, NinjaActor, Squad, squadFor, Steering, type SquadMember, type SteerResult } from '../enemies';
import { GroundNear, type GroundAsked } from '../enemies/steer';
import { keepOnSide } from '../enemies/edge';
import { drillOrder } from '../enemies/drillYard';
import { fanHold, fanRun, tideFan } from '../enemies/tideFan';
import { emptyTideRepoStats, findTideSpot, TIDE_REPO } from './tideReposition';
import { groundTopY, type GroundTop } from '../enemies/steer';
import { deliverHit, Health, launchOf, makeHit, NO_HIT, type HitResultEx, type MechanicsHitInfo } from '../shared/damage';
import { justArrived } from '../shared/arrival';
import { arrivedInAct, battleOf, closedGround, edgeBetween, heldGround, inArena, keepsToEdge, nearestInArena, onActiveGround, onGround as inBoxes, standsBy, wrongSide } from '../shared/battle';
import { bodyNearby, memberAtRest } from '../shared/rest';
import { bossHoldsAlliesAt, classVariance, isBossActor, isEnemyActor, throwShuriken, type AlertReason, type EnemyActor, type EnemyDeps } from '../shared/enemy';
import { facingWedge, HitOnce, hostileTo, swipePlaneNormal, targetsInWedge, type Wedge } from '../shared/hitbox';
import { applyGravity, isUnstandableTop, offTrunkTop, onCapAt, placeOnGround } from '../shared/kinematics';
import { assassinationOpening, canHear, canSee, detectionRate, inPicture, isPhased, isUnawareForAssassination, REAR_STARTLE, inRearArc, stealthOf, walkerSpeed, type Sighting } from '../shared/perception';
import { applySeparation, passesThroughBodies } from '../shared/separation';
import { inShrineQuiet } from '../shared/shrineQuiet';
import { clearStarGuard, makeStarGuard, onStarGuard, starEvadeView, type StarEvasion, type StarThrow } from '../shared/starGuard';
import { chestOf, yawToward } from '../shared/targeting';
import { tooDeep, WADES } from '../shared/water';
import { ARCHER, KNOCKDOWN, LAUNCH, MOVE, NINJA, REWARD, STAR, STEALTH } from '../shared/tuning';
import { ARROW, flightClear, flightPath, pathNearBoxes, solveShot, type ArrowParams, type ArrowShot } from './ballistics';
import { arrowHeights, meets, waysOf, type RollWays } from './rollways';
import { shotBookFor, type ShotBook } from './shots';
import { maySlot, noteArrow, stampEligible, type PressureArcher, type PressureFacts } from './pressure';

/**
 * NO-DRAW ZONES — THE AUTHORED AMBUSH TRIGGERS. A save reload (src/game/runSave applySaveToLevel) and a debug start prune
 * `level.spawns.enemies` before the archers read it, so a group whose trigger-bearing ambushers were killed would lose its
 * ground while the rest of it lives. The game calls `rememberAuthoredZones(level)` once, right after the level is built and
 * BEFORE anything prunes its spawns; the archers then read the authored triggers from here. A level never remembered
 * (tests, POC pages: nothing prunes them) falls back to its spawns as they are.
 */
const AUTHORED_TRIGGERS = new WeakMap<Level, readonly { groupId: number; x: number; y: number; z: number; r: number; leash?: Box3 }[]>();
/** (`leash`: a COURT's group — its trigger covers its whole court; see zonesOf for the archers it holds) */
// (a HUNTER's `ambush.at` is no trigger — only its hunt's controller springs it (contract: Hunt): its group's ground is
// the hunt's `bounds`, a no-draw zone of its own, so hunters add no ambush zone round their posts)
const isHunter = (L: Level, e: Level['spawns']['enemies'][number]) => e.ambush?.hunt !== undefined && (L.hunts ?? []).some((h) => h.id === e.ambush!.hunt);
const triggersOf = (L: Level) => L.spawns.enemies.filter((e) => e.ambush && !isHunter(L, e)).map((e) => ({ groupId: e.groupId, ...e.ambush!.at, r: e.ambush!.radius, ...(e.ambush!.leash ? { leash: e.ambush!.leash } : {}) }));
/** Snapshot `level`'s authored ambush triggers (idempotent: a second call keeps the first snapshot). */
export function rememberAuthoredZones(level: Level): void {
  if (!AUTHORED_TRIGGERS.has(level)) AUTHORED_TRIGGERS.set(level, triggersOf(level));
  if (!AUTHORED_GROUNDS.has(level)) AUTHORED_GROUNDS.set(level, groundsOf(level));
}

/**
 * ANOTHER GROUP's GROUND (the lead's rule, a36d7fe8: "an archer begins no draw at a player who stands on another group's ground, at any
 * distance, unless he has hit her"): a man busy with that group's fight gets no second warning from an archer who is no part of it, and one
 * who strikes her from there, with blade or star, gets his answer. The ground: ARCHER_AI.otherGround.r round each post and patrol point of
 * that group, and its ambush triggers. Authored, like the no-draw zones: a reload does not change it.
 * It is theirs only WHILE ONE OF THEM LIVES (closedFight): a dead group fights nobody, and its ground is open to her.
 * WITHIN `otherGround.beyond` (30 m) three things open it (holdsFire): he stands on her OWN group's ground (ownGrounds) or in her box too; the pair is
 * exempt by name (OTHER_GROUND_EXEMPT); or he is only in the trigger of a COURT's group, outside its `leash`. (The palace's 502 has a circle
 * of 54 m, over the whole Arrow Walk: taken whole it would silence 3012 and 3013 in the very lane they are posted over. The no-draw zones
 * leave those triggers out for the same reason, zonesOf.) BEYOND 30 m it is as it was with the 40 m bow: none of the three.
 */
interface Ground {
  groupId: number;
  x: number;
  y: number;
  z: number;
  r: number;
  /** a court's trigger: the box its fight is held to (XZ) */
  leash?: Box3;
  /** an archer's post or patrol: she shoots from it, nobody of her group fights there (ownGrounds) */
  perch?: true;
}
const groundsOf = (L: Level): Ground[] => {
  const R0 = ARCHER_AI.otherGround.r;
  return L.spawns.enemies.flatMap((e) => [
    ...[e.pos, ...(e.patrol ?? [])].map((p) => ({ groupId: e.groupId, x: p.x, y: p.y, z: p.z, r: R0, ...(e.class === 'archer' ? { perch: true as const } : {}) })),
    ...(e.ambush && !isHunter(L, e) ? [{ groupId: e.groupId, ...e.ambush.at, r: Math.max(R0, e.ambush.radius), ...(e.ambush.leash ? { leash: e.ambush.leash } : {}) }] : []),
  ]);
};
const AUTHORED_GROUNDS = new WeakMap<Level, readonly Ground[]>();
/** THE PAIRS EXEMPT BY NAME, `archer→group` (the one list: archerFields.test.ts reads it too): the Bandit King's rampart archers over his own
 *  group's posts, and the Arrow Walk's two over the lane's reds. By the PAIR, not the archer: 115 is silent over group 342. */
export const OTHER_GROUND_EXEMPT: ReadonlySet<string> = new Set(['113→91', '114→91', '115→91', '3012→503', '3013→503']);
/** Every other group's ground, for an archer of `groupId`; with `archerId`, without the grounds she is exempt from. */
export const otherGrounds = (L: Level, groupId: number, archerId?: number): readonly Ground[] =>
  (AUTHORED_GROUNDS.get(L) ?? groundsOf(L)).filter((g) => g.groupId !== groupId && (archerId === undefined || !OTHER_GROUND_EXEMPT.has(`${archerId}→${g.groupId}`)));
/** Her own group's ground, where it FIGHTS: round its members' posts and its triggers, but not round an archer's perch. (124 and 125 stand on the walls of
 *  group 3's alley, every post of it within 6 m of one of theirs: with their perches for ground they would shoot at whoever fights there.) */
export const ownGrounds = (L: Level, groupId: number): readonly Ground[] => (AUTHORED_GROUNDS.get(L) ?? groundsOf(L)).filter((g) => g.groupId === groupId && !g.perch);
const covers = (g: Ground, p: { x: number; y: number; z: number }, live?: ReadonlySet<number>): boolean =>
  (!live || live.has(g.groupId)) && Math.abs(p.y - g.y) <= ARCHER_AI.otherGround.dy && Math.hypot(p.x - g.x, p.z - g.z) <= g.r;
/** Does `p` stand on one of them? `live`: only the grounds of these groups count (absent: all). */
export const onGround = (list: readonly Ground[], p: { x: number; y: number; z: number }, live?: ReadonlySet<number>): boolean => list.some((g) => covers(g, p, live));
/** What the rule within 30 m asks of the level, for one archer. */
export interface HerGrounds {
  readonly own: readonly Ground[];
  readonly box: readonly Box3[];
  readonly others: readonly Ground[];
}
export const herGrounds = (L: Level, her: Pick<EnemySpawn, 'id' | 'groupId' | 'guardBox'>): HerGrounds => ({
  own: ownGrounds(L, her.groupId),
  box: her.guardBox ? [her.guardBox] : [],
  others: otherGrounds(L, her.groupId, her.id),
});
/** Does `p` stand on her own group's ground, or in her box? */
export const onHerGround = (G: HerGrounds, p: { x: number; y: number; z: number }): boolean => inBoxes(G.box, p.x, p.z) || onGround(G.own, p);
/** THE RULE WITHIN 30 m, but for "unless he has hit her": does she begin no draw at one who stands at `p`? `live`: as in onGround. */
export const holdsFire = (G: HerGrounds, p: { x: number; y: number; z: number }, live?: ReadonlySet<number>): boolean =>
  G.others.some((g) => covers(g, p, live) && (!g.leash || inBoxes([g.leash], p.x, p.z))) && !onHerGround(G, p);
/** The groups with a living member now (by its health: a phantom that has vanished for its leap is not alive() and yet lives). */
/** Groups with every spawned member dead (at least one in ctx.actors, none with hp() > 0).
 *  Unspawned groups (synthetic tests that list a group in level.spawns without spawning actors) stay closed. */
function groupsAlive(ctx: SimContext, grounds: readonly Ground[]): Set<number> {
  const live = new Set<number>(), dead = new Set<number>();
  for (const a of ctx.actors) if (isEnemyActor(a)) (a.hp() > 0 ? live : dead).add(a.groupId);
  for (const g of grounds) if (!dead.has(g.groupId)) live.add(g.groupId);
  return live;
}

/** A hunt's ground: its closed XZ polygon (edges and vertices inside) and its bounding box (an O(1) reject first). */
interface HuntGround {
  pts: readonly { x: number; z: number }[];
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}
function huntGround(h: { bounds: { x: number; z: number }[] }): HuntGround {
  const pts = h.bounds.map((p) => ({ x: p.x, z: p.z }));
  return { pts, minX: Math.min(...pts.map((p) => p.x)), maxX: Math.max(...pts.map((p) => p.x)), minZ: Math.min(...pts.map((p) => p.z)), maxZ: Math.max(...pts.map((p) => p.z)) };
}
/** Is (x, z) inside the hunt's polygon — its edges and vertices included? O(1) outside its box, else O(vertices). */
export function inHuntGround(h: HuntGround, x: number, z: number): boolean {
  const E = 1e-6;
  if (x < h.minX - E || x > h.maxX + E || z < h.minZ - E || z > h.maxZ + E) return false;
  const P = h.pts;
  let inside = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const a = P[j], b = P[i];
    // on the edge a → b: inside
    const ex = b.x - a.x, ez = b.z - a.z;
    const L2 = ex * ex + ez * ez;
    const t = L2 > 0 ? Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.z) * ez) / L2)) : 0;
    if (Math.hypot(x - (a.x + t * ex), z - (a.z + t * ez)) <= E) return true;
    if (a.z > z !== b.z > z && x < a.x + ((z - a.z) / (b.z - a.z)) * (b.x - a.x)) inside = !inside;
  }
  return inside;
}
export { huntGround };

/** FORT VOLLEY: a fort's post archers (one record per physics world and fort id): its members, the time and archer of
 *  its last release while the boss was engaged. */
interface FortVolley {
  members: Set<ArcherActor>;
  lastAt: number;
  lastBy: number | null;
  /** Whether the fort's boss was engaged at the last settle (the engagement's edges). */
  engaged: boolean;
  /** THE ENGAGEMENT, A FACT ON THE FORT: its serial (counts the engagements; a member alerted for this one carries the
   *  same number, engageSeen) and the player's position SNAPSHOT at it — every post behind the serial takes the alert
   *  with THAT position, whenever it next updates. Recorded from the boss's `bossEngaged` event (heard even while every
   *  post is culled), or at the settle when the fort first sees him already engaged. */
  engageId: number;
  snapshot: Vec3 | null;
  /** The serial whose draws the settle has reconciled (only the earliest draw under way survives an engagement). */
  reconciled: number;
  /** The events bus the record listens on (bossEngaged / bossDisengaged). */
  bus: object | null;
  /** Each member's last release while the boss was engaged (the turn's tie-break). */
  turn: Map<number, number>;
  /** This step's BIDS: posts whose own, real draw check admits a draw now (the fort's gap aside). */
  bids: { a: ArcherActor; P: Vec3; bow: Vec3 }[];
  /** THE QUEUE: each able post's place — the step it last BECAME able to draw (a post that could not, for a step, leaves
   *  it and joins again behind those already waiting). */
  queue: Map<number, number>;
  /** THE FORT's DRAW UNDER WAY (its owner): released on the step its owner did not update, died, retired or ended it. */
  drawing: ArcherActor | null;
  /** Each member's last update (sim s); this step's time; the step last settled; this step's context. */
  stamp: Map<number, number>;
  now: number;
  settledAt: number;
  ctx: SimContext | null;
  /** The player's feet where he last STOOD (ground, a ledge, a climb): the duel radius's height test. */
  supportY: number | null;
}
const VOLLEYS = new WeakMap<object, Map<number, FortVolley>>();
/** The player's anims that count as SUPPORTED besides standing (the duel radius's height test: where he last stood). */
const SUPPORTED = new Set<string>(['climb', 'ledgeHang', 'shimmy', 'mantle']);

/**
 * FORT VOLLEY — SETTLED ONCE PER STEP, AFTER EVERY ACTOR HAS UPDATED (from the sim's post-loop `gone()` query, the first
 * fort member it reaches), so nothing depends on who updates first:
 *  - the ENGAGEMENT's edges (his state final for the step): on the step he engages every living post of the fort is
 *    alerted to the player's position (a post already alert has it refreshed) and of the draws under way only the
 *    earliest survives; on the step he dies, disengages or resets the record is cleared;
 *  - THE FORT's DRAW UNDER WAY is released on the step its owner did not update (culled), died, retired or ended it;
 *  - THE QUEUE: a post that bid this step keeps its place, or joins at the back; one that did not, leaves it (but for the half
 *    second in which she evades a star: that costs her no place);
 *  - THE AWARD: when no draw is under way and ARCHER_AI.fortVolleyGap has passed since the fort's last release, the
 *    bidder first in the queue (ties: the longest since its own last release, then the lower id) draws, on this step.
 */
function settleVolley(v: FortVolley): void {
  const ctx = v.ctx;
  if (!ctx || v.settledAt === v.now) return;
  v.settledAt = v.now;
  let engaged = false;
  let living = false;
  for (const a of ctx.actors)
    if (isBossActor(a) && a.alive() && [...v.members].some((m) => m.fortIdIs(a.bossInfo().fortId))) {
      living = true;
      if (a.bossInfo().engaged) engaged = true;
    }
  // (the boss's events record the edges as they happen; the scan — his state final for the step — catches an engagement
  // that came before the record listened, and a fight that ended without an event, e.g. his death)
  if (engaged && !v.engaged) volleyEngaged(v, null); // (not heard: no snapshot — never his live, possibly hidden, position)
  else if (!engaged && v.engaged) volleyCleared(v, !living);
  if (!living) v.lastAt = -Infinity; // (he is dead or gone: the gap goes with him)
  if (engaged && v.reconciled !== v.engageId) {
    v.reconciled = v.engageId;
    let keep: ArcherActor | null = null;
    for (const m of v.members) if (m.alive() && m.drawStartedAt() !== null && (!keep || m.drawStartedAt()! < keep.drawStartedAt()!)) keep = m;
    for (const m of v.members) if (m !== keep && m.alive() && m.drawStartedAt() !== null) m.dropDraw('volley');
    v.drawing = keep;
  }
  // every present post behind the serial takes the alert with the engagement's snapshot (an absent one on its next update)
  if (engaged) for (const m of v.members) if (m.alive() && !m.isRetired()) m.fortAlert(ctx, v.engageId, v.snapshot);
  const bids = v.bids;
  v.bids = [];
  if (!engaged) return;
  const d = v.drawing;
  if (d && (!d.alive() || d.isRetired() || v.stamp.get(d.id) !== v.now || d.drawStartedAt() === null)) v.drawing = null;
  const bidIds = new Set(bids.map((b) => b.a.id));
  for (const id of [...v.queue.keys()]) if (!bidIds.has(id) && ![...v.members].some((m) => m.id === id && m.evadesNow())) v.queue.delete(id);
  for (const b of bids) if (!v.queue.has(b.a.id)) v.queue.set(b.a.id, v.now);
  if (v.drawing || v.now - v.lastAt < ARCHER_AI.fortVolleyGap - 1e-9) return;
  const q = (b: (typeof bids)[number]) => v.queue.get(b.a.id) ?? v.now;
  const t = (b: (typeof bids)[number]) => v.turn.get(b.a.id) ?? -Infinity;
  const order = bids.slice().sort((a, b) => q(a) - q(b) || t(a) - t(b) || a.a.id - b.a.id);
  for (const b of order)
    if (b.a.alive() && b.a.awardDraw(ctx, b.P, b.bow)) {
      v.drawing = b.a;
      v.queue.delete(b.a.id);
      break;
    }
}
/** THE ENGAGEMENT recorded on the fort: a new serial and the player's position at it when it was HEARD (the boss's
 *  bossEngaged event: he engaged that player there); null when the fort only found him engaged afterwards (no post was
 *  listening then) — its posts are then alerted WITHOUT a position and search from their posts. */
function volleyEngaged(v: FortVolley, player: { pos: Vec3; alive(): boolean } | null): void {
  v.engaged = true;
  v.engageId++;
  v.snapshot = player && player.alive() ? { ...player.pos } : null;
}
/** The fight is over (he disengaged, reset or died): the queue and the draw owner are cleared. THE GAP IS THE FORT's: the
 *  last release (made while he was engaged) is kept across a living boss's disengage / reset, and dropped only once he is
 *  dead (the posts then behave as on main). */
function volleyCleared(v: FortVolley, dead = false): void {
  v.engaged = false;
  if (dead) v.lastAt = -Infinity;
  v.lastBy = null;
  v.turn.clear();
  v.queue.clear();
  v.drawing = null;
}
function volleyOf(phys: object, fortId: number): FortVolley {
  let m = VOLLEYS.get(phys);
  if (!m) VOLLEYS.set(phys, (m = new Map()));
  let v = m.get(fortId);
  if (!v) m.set(fortId, (v = { members: new Set(), lastAt: -Infinity, lastBy: null, engaged: false, engageId: 0, snapshot: null, reconciled: 0, bus: null, turn: new Map(), bids: [], queue: new Map(), drawing: null, stamp: new Map(), now: -Infinity, settledAt: -Infinity, ctx: null, supportY: null }));
  return v;
}

/** A 'trunk' solid's top under the body's footprint at x / z (the solid-tag rule of the blades' NO-TREE steering). */
function trunkUnder(phys: GroundAsked, x: number, z: number, fromY: number): boolean {
  for (let i = 0; i < TRUNK_FOOT.length; i += 2) {
    const g = phys.groundHeight(x + TRUNK_FOOT[i], z + TRUNK_FOOT[i + 1], fromY);
    if (g.solid !== null && (g.solid.tag === 'trunk' || g.solid.slideTop === true)) return true;
  }
  return false;
}

/** walkLen's per-sample ground query result (a scratch: each sample's answer is read before the next query). */
const WALK_GT: GroundTop = { y: 0, solid: false, trunk: false, yOther: 0, otherSolid: false };
/** m of a walk whose solids are asked for at once, and those solids (a walk is never re-entered). */
const WALK_STRETCH = 3;
const WALK_NEAR = new GroundNear();

/** Archer timings / geometry not in the shared tuning table (proposals for ARCHER are marked). */
export const ARCHER_AI = {
  /** Health of a garden/siege fodder archer (`EnemySpawn.fodder`: two light swipes, 20 vs 28; Lead 5db9317c). */
  fodderHp: 20,
  /** FORT VOLLEY (the lead, from the fort bench: the posts are to be TAKEN and to matter around the King's fight, not
   *  decide it): while its fort's boss is ENGAGED, ONE draw at a time per fort, at least this long (s) after the fort's
   *  last release, the longest-waiting post that sees the player next. Before he engages and after he falls or
   *  disengages: no limit (the squad's own rules only). */
  fortVolleyGap: 4.0,
  /** FORT DUEL RADIUS (the lead's ruling: "they will not shoot into their King's melee"): while the fort's boss is
   *  engaged, no post archer draws at a player within this distance (m, in plan) of the boss's BODY — a draw under way
   *  when he steps inside is dropped, as with the hold. The archers harass the approach, a player who breaks off or
   *  runs, and cover the posts; the duel itself is the King's. */
  fortDuelRadius: 8,
  /** FORT DUEL RADIUS's height band (m): the player is "in the duel" only with his feet within this of the boss's feet —
   *  the Bandit King's leap cap (KING_AI.leapMaxRise 3.5 in the bandit's king.ts; kept here, not imported across
   *  classes, until it moves to shared). A player perched above (a post's climbing route, a wall-walk) is out of the
   *  King's reach, and the archers shoot him. */
  fortDuelHeight: 3.5,
  alertFlourish: 0.4, // s 'alerted' before acting (as the phantom)
  patrolPause: 1.5,
  suspiciousPause: 0.6,
  lookSweep: 1.1,
  lookSweepDeg: 70,
  hitRevealRange: 4, // a melee attacker this close is located by the hit
  /** FALLBACK ONLY (a player that publishes no respawn / hazard-return signal): moving this far in one step reads as a
   *  respawn / teleport and the target is lost. The real player's respawn is its `playerRespawn` event and a hazard
   *  return its `hazardReturns` count (perceive): a Phase step (≈ 6.2 m in a tick), an air dash, a wall kick or a knock
   *  never reads as a respawn. */
  respawnJump: 6,
  standUp: 0.7, // s from 'sit' to standing (rest: 'sit')
  sitEyeHeight: 1.0,
  sitSenseMul: 0.6, // seated: vision range and hearing radius × this (enemies v3 rule)…
  sitHalfAngleDeg: 40, // …and a narrower cone
  investigateArrive: 1.5, // m: a ground archer walks this close to a noise / sighting it investigates
  elevatedAbove: 1.0, // m above the terrain under it: an elevated post (distractions: it only turns to look)
  // --- lookout (ARCHER.watchRange / watchRadius / watchDwell / postDwell): the scan dwells per DIRECTION ---
  watchClusterDeg: 30, // watch points within this bearing of each other are looked at as one direction
  // --- the shot ---
  sightLossAbort: 0.3, // s without sight during a draw → abort
  // --- a roll on her warning (rollShot, rollways.ts) ---
  rollHand: 0.1, // m between his body and the arrow that goes past him
  rollAsideStepDeg: 1.5, // between the aims she tries, to either side of the place where he began it
  rollAsideMaxDeg: 45, // the farthest she turns the shot aside for it (he is on top of her then); inside her view cone, or she would lose him
  rollRanMin: 1, // m/s across her line before the roll: from here on the arrow passes on the side he came from
  rollFaceDeg: 15, // the shot past him turns her no farther from him than this: she keeps him in sight
  rollAllyNear: 3, // m: an ally this close to her line has the arrow go past on the other side
  abortCooldown: 0.6, // s before the next draw after an aborted one
  // --- a target whose hands are busy (isBusyHands) ---
  climbDrop: 4.2, // m of air under him from which one in the air counts (a plain jump on level ground rises ≈ 2.2 m)
  climbDraw: 1.2, // s: the draw at such a target (else ARCHER.drawTelegraph)
  holdLeaveGrace: 0.4, // s after he leaves a hold in which nothing is loosed at him: the finished draw is held
  /** NO-DRAW ZONES (the lead's rules; the level only enforced them before). A target in a zone is not drawn on, and a draw
   *  under way when he enters one is called off (reason 'zone'): (1) A SHRINE IS A REST: within shrineR m (XZ) of a resume
   *  shrine's pos and within shrineDy m of its height (a roof over a shrine is still the shrine); its activateZones are not
   *  part of it. Every archer, fort posts included. (2) AN ARCHER's FIELD ENDS AT ITS OWN GROUP's GROUND: every archer that
   *  is not a fort's post, POSTED OR PATROLLING, does not draw at a target inside ANOTHER group's ambush ground — its trigger `at` ± (radius +
   *  ambushMargin) XZ, within 3 + ambushMargin m vertically (the trigger's own 3 m rule widened by the margin: its fight is
   *  fought over the ground round the trigger, not only in the disc). A group with an `ambush.leash` (a fortress court's) keeps
   *  this ground only from an archer posted INSIDE its leash box (XZ): its trigger covers its whole court, far past its walls,
   *  and the leash keeps its fight there, so an archer posted over another court is not held by it. THE ANSWER: a zone-standing player who has damaged
   *  THIS archer within answerFor s may be drawn on, once per hit, with the full draw tell (ARCHER.drawTelegraph). */
  /** m: a fort's own archers while their boss is in his fight (reachNow, sightNow). */
  fortFight: { maxRange: 30, sight: 34 },
  /** THE 60 m BOW, BY NAME (the lead's ruling 7336d487): empty on today's map until each post gets its marks and cover;
   *  every other non-shortBows archer keeps the 40 m bow and 44 m alert sight (`ordinaryBow`). */

  longBow: new Set<number>([3085, 3087, 3342, 3114, 3364]), // autumn's three pagoda balcony posts (Lead d8c6790b), and the maple hall's two
  /** THE OUTPOST's ALARM (outpostAlarm): a living, alert member of her OWN group in clear line within this (m, and never past her own bow)
   *  for `outpostCallDelay` s alerts her; killed or out of her line before that, he has told her nothing. */
  outpostAlertRange: 60,
  outpostCallDelay: 1.0,
  otherGround: { beyond: 30, r: 10, dy: 16, fight: 15, linger: 3 }, // (`linger`: s a fight lasts after its last moment within `fight` m; `dy` as the ambush grounds': a wall's top over their lane is theirs too; `fight`: and wherever a living member of another group, alert to him, is this near him)
  // (`beyond`: m, bow to chest: farther off, another group's FIGHT closes him to her too, wherever he stands, and no exemption holds (closedFight).
  //  Its GROUND closes him at any distance: holdsFire)
  /** HARRIED IN HER BOX (turnsAtBay): `after` s with him close behind her and no shot of hers, and she turns round and shoots; `turn`: s she stands
   *  for it at most, if nothing comes of it. */
  harried: { after: 3, turn: 1 },
  noDraw: { shrineR: 15, shrineDy: 6, ambushMargin: 13, answerFor: 3 }, // (ambushMargin sized on leg 3's terrace: at 10 m K2's archer 2101 still hit a player fighting K3 13.1–14.0 m from its trigger (33 pips in 20 fights); at 13 m and above, nothing (0 arrows in 20); 13 m covers K3's whole fight square (± 6 m round its 3 m trigger) and stops 5 m short of K2's ground)
  battleSilent: 6, // m (3D, feet to feet): a member of a battle begins no draw at a player this near while stepping back
  battleAtBay: 2.0, // s inside battleSilent without gaining > battleGainDist m: turns at bay and draws on the battle's turn (Lead 521f54e0)
  battleGainDist: 0.25, // m of distance gained inside battleSilent needed to reset the battleAtBay clock
  /** LEANING OVER HER COVER (leanNow, leanBowAt), at bay in a battle only. `below`: m his feet are under hers at least; `near`: m from her middle to the
   *  cover's inner face at most; `low`, `high`: m of its top over her feet (a cover of 1.2 m still shelters him); `over`, `out`: m of the bow above its top
   *  and past its outer face; `reach`: m from her middle to the bow at most; `look`: degrees to either side in which she sees from there;
   *  `pitchMin`, `pitchMax`: radians, of the pose (CharacterView.leanOverRad). */
  lean: { below: 0.4, near: 0.95, low: 0.25, high: 1.0, over: 0.15, out: 0.15, reach: 1.6, look: 100, pitchMin: 0.45, pitchMax: 1.25 },
  bowHeight: 1.35, // m above the feet: where the arrow leaves
  bowForward: 0.45, // m in front of the body axis
  friendlyClear: 0.6, // m: a living squad-mate this close to the solved path (anywhere before the target) blocks the shot
  friendlyClearTight: 0.15, // m: the same for an archer with EnemySpawn.tightFriendArc, in every friend check of hers (friendOnPath)
  friendlyMax: 12, // other (non-squad) enemies checked, the nearest; every squad-mate is always checked
  friendlyStopShort: 0.5, // m before the aim point where the friendly check ends (the target's own body)
  friendlyStopShortHigh: 3.0, // m before the aim point for small friends when a fodder archer stands >= friendlyHighDelta above (Lead e5a177d5)
  friendlyHighDelta: 3.0, // m: elevation above player's feet where a fodder archer lets small friends through within 3 m of him
  spacingDrawMargin: 0.1, // s added to ARCHER.shotSpacing when a draw starts (the arrival is an estimate then)
  spacingLockMargin: 0.04, // s added at lock time (exact arrival at the aim point; contact may be one step earlier)
  slashSpacing: 0.25, // s: the squad's blade slashes never land this close to an arrow (enemies TACTICS.slashSpacing)
  // --- positioning ---
  replan: 0.4, // s between position searches
  flankMinRange: 9, // m: the closest a flank move after two sight-aborted draws goes (ARCHER has no minRange key)
  watchCoincident: 0.15, // m: a watch point this close to the lookout gives no bearing (it is left out of its group)
  watchRegroup: 0.5, // m: a lookout displaced this far from where its dwell's groups were decided regroups at once (a nudge does not)
  watchCentroidBlend: 0.05, // m: a group's centroid closer than this to the lookout blends its heading toward the cone interval's midpoint
  watchConeMarginDeg: 10, // a cluster's live bearings must fit the view cone less this margin on each side, else its dwell is split
  turnaroundLook: 0.5, // s: a patrolling lookout looks along its next leg this long at each end before scanning
  returnStall: 1, // s without progress on the way home → a posted lookout scans where it safely holds
  noiseLook: 3, // s a posted lookout looks toward ordinary noise (footsteps, a sprint, a landing): one bounded look per episode
  postRadius: 2.5, // m (horizontal) round its anchor: a posted lookout's roaming disc (∩ its connected surface)
  postSurfaceDy: 0.2, // m: a posted lookout's post surface (|ground − post height| within this). ASSUMES posts are authored on LEVEL surfaces (platforms, wall-walks, towers) — a world-validator rule; on a sloped post this band confines it to ≈ 1 m
  flankMemory: 20, // s a tried flank point is not tried again (same last-known point)
  flankMemoryCount: 4, // tried flank points remembered
  ringRadii: [2.5, 5, 8] as readonly number[], // m: candidate points around itself…
  ringBearings: 12, // …at this many bearings (+ its post + where it stands)
  farRadii: [11, 15] as readonly number[], // m: the wider ring searched when no near point has a line
  farReplan: 1.5, // s between wide searches
  /** Hard cap on groundTop probes in a single planBand call (bounds worst-case step time on stacked floors). */
  planMaxProbes: 360,
  arrive: 0.5,
  stepDown: 1.5, // m: the deepest voluntary step down (never off a roof / perch)
  walkSample: 0.3, // m between path samples of the reachability check
  fleeReach: 9, // m: how far a retreat looks
  fleeBearingsDeg: [0, 30, -30, 60, -60, 90, -90, 120, -120] as readonly number[],
  fleeHysteresis: 3, // m beyond retreatWithin before a retreat ends
  /** STEP B — archer aggression & maneuvering (Lead 85d743f5): one tuning block so playtest feedback adjusts in a minute. */
  aggression: {
    bandPlay: 1.5,          // m: hysteresis outside [preferMin, preferMax] before leaving a clear-line spot
    bandGraceSec: 1.0,      // s: time outside band before planBand score-chasing resumes
    friendMoveSec: 0.5,     // s: friend-blocked time before searching for a clear angle
    friendFallbackSec: 2.0, // s: friend-blocked time without a clear spot before friend no longer blocks draw start
    perchDeckStep: 2.0,     // m: walk-along-deck probe step on raised perches (yard keeps 4.0, room keeps 2.0)
    perchDeckReach: 24.0,   // m: max walk-along-deck reach for general raised-perch fallback
    leanAtDistance: true,                // allow leaning over hip-high cover beyond 6 m (within reach) in a battle (Lead 8dac3834)
    leanOnClimb: false,                  // Watch switch (default false per Lead d9217dba): distant lean on meadow, old < 6 m at-bay lean on climb
    leanOptOutGroups: new Set<number>(), // battle groupIds that opt out of distant lean
  },
  cornerMin: 1, // m: less retreat than this in every direction away = cornered
  surfaceDy: 1.0, // m: the player is "on its surface" within this height of its feet
  /** EVADING A STAR (the rule's own numbers: STAR). `reach`: m of a step where there is room (a little over STAR.step); `min`: m, with less
   *  room than this in every direction she ducks; `stepMin`: s, the shortest step; `duck`: s; `goesOn`: s, a step with at least this much
   *  left answers the next star too; `sample`: m between the places judged along the way; `bearingDeg`: between the directions tried;
   *  `wade`: m of water she may stand in. */
  star: { reach: STAR.step + 0.1, min: 0.6, stepMin: 0.3, duck: 0.35, goesOn: 0.25, sample: 0.15, wetSample: 0.03, bearingDeg: 15, wary: 30 },
  // --- the cornered jab ---
  jabRadius: 1.9,
  jabArcDeg: 70,
  jabHalfHeight: 1.0,
  jabKnockback: 6,
  jabActive: 0.1,
} as const;

/** He holds on to something. */
export const HOLD_ANIMS: ReadonlySet<AnimState> = new Set<AnimState>(['climb', 'ledgeHang', 'shimmy', 'wallCling', 'wallSlide', 'mantle']);
/** He is in the air, or runs on a wall. */
export const AIR_ANIMS: ReadonlySet<AnimState> = new Set<AnimState>(['jump', 'doubleJump', 'fall', 'wallJump', 'wallRun', 'wallRunUp', 'airDash']);
/** Does he hold on to something, or is he in the air with a drop of climbDrop m or more under him? */
export function isBusyHands(ctx: SimContext, p: Actor): boolean {
  const anim = p.view().anim;
  if (HOLD_ANIMS.has(anim)) return true;
  return AIR_ANIMS.has(anim) && p.pos.y - ctx.physics.groundHeight(p.pos.x, p.pos.z, p.pos.y + 0.1).y >= ARCHER_AI.climbDrop;
}

const DRILL_NO_SHOT_SEC = 1.0;
const DRILL_SPOT_SEP = 3.5;
const DRILL_FRIENDLY_HIGH_DELTA = 2.3; // m: yard-only elevation earning the 3 m small-friend stop-short (2.5 m wall-walk; Lead 9b6c0f8f)
const DRILL_WALK_LEVEL_DY = 1.0;       // m: yard ring fallback stays on the archer's own walk level (Lead 9b6c0f8f)
const DRILL_HIGH_HOLD_DY = 1.5;
const DRILL_DECK_DY = 0.35;            // m: max height delta from starting raised deck (refuses ramps & stairs; Lead 7796ce86)
const DRILL_DECK_MIN_SEP = 2.5;
const DRILL_ROOM_DECK_STEP = 2.0;      // m: finer walk-along probe on narrow 1.5 m room beams (yard keeps 4.0; Lead 0c7c086a)        // m: min XZ separation while moving on a raised deck (guarantees >= 2.0 m final; Lead 7d734a22)
/** Per-search query counters for drillSpot (printed in drill.test.ts; Lead 7d734a22). */
export const drillSpotStats = { searches: 0, groundProbes: 0, sightLines: 0 };
/** Timing/count counters for the begin-draw flightClear check (Lead 85d743f5). */
export const flightCheckStats = { calls: 0 };        // m: last-three yard archer >= 1.5 m above player stays on the walk and shoots (Lead 9b6c0f8f)
const R = BODY_SIZE.ninja.radius;
const H = BODY_SIZE.ninja.height;
/** The footprint trunkUnder samples (x, z pairs): groundTop's own (the centre and the four corners at one body radius). */
const TRUNK_FOOT = [0, 0, -R, -R, R, -R, -R, R, R, R];
const WALK_NORMAL_Y = Math.cos((MAX_WALK_SLOPE_DEG * Math.PI) / 180);
const deg = (d: number) => (d * Math.PI) / 180;

/** Close lane 5: a scan group — its member points (frozen for a dwell; its clamp interval is recomputed every frame). */
interface ScanGroup {
  pts: Vec3[];
}
/** The groups decided for one dwell (cluster `i` of scan cycle `cycle`), where, and from which local dwell time they share it. */
interface FrozenScan {
  i: number;
  cycle: number;
  at: Vec3;
  groups: ScanGroup[];
  from: number;
  /** close lane 6: the order the groups are served in; points still without a valid bearing (admitted when they get one) */
  order: number[];
  pending: Vec3[];
}

/** A ROLL he began while she draws. */
interface RollSeen {
  /** His feet where he began it. */
  feet: Vec3;
  /** His chest where he began it. */
  at: Vec3;
  /** The way he rolls (unit, horizontal). */
  dir: Vec3;
  /** His velocity as he began it: he may well go on that way when it is over. */
  came: { x: number; z: number };
  /** shotT when he began it. */
  t: number;
  /** She has aimed for it (once a roll). */
  taken: boolean;
}
/** The shot for a roll, and when it lands. */
interface RollShot {
  bow: Vec3;
  at: Vec3;
  shot: ArrowShot;
  win: { from: number; to: number };
}

type Shot = 'none' | 'draw' | 'release' | 'jab' | 'jabStrike' | 'jabRecover';
type React = 'none' | 'hurt' | 'stagger' | 'down' | 'getUp' | 'launched';
/** A-FINISH: the finisher HitKind and the victim's 'finished' pose (contract additions pending: typed casts). */
const FINISHER_KIND = 'finisher';
const FINISHED_ANIM = 'finished' as AnimState;

export type ArcherRole = 'guard' | 'sit' | 'patrol' | 'return' | 'investigate' | 'search' | 'hold' | 'reposition' | 'retreat' | 'cornered' | 'perch' | 'seek' | 'shoot';

/** An evasion of hers under way: a step of `len` m along `dir`, or a duck (`len` 0). */
interface Evasion {
  kind: 'step' | 'duck';
  /** s it has run, and its length. */
  t: number;
  time: number;
  dir: Vec3;
  len: number;
  /** Where the star was let go from. */
  from: Vec3;
  /** She began it within ARCHER_AI.postRadius of her post, or on a lookout's post surface: it does not take her off either. */
  held: boolean;
  kept: boolean;
  /** She was waiting for a turn to draw as the star came: her waiting age goes on after it. */
  waited: boolean;
}

interface Landing {
  key: 'draw' | 'arrow' | 'jab';
  from: number;
  to: number;
}

/** What the POC debug draw and tests read. */
export interface ArcherDebug {
  awareness: Awareness;
  role: ArcherRole;
  shot: Shot;
  shotT: number;
  locked: boolean;
  /** Bow origin and the point it aims at (tracking or locked). */
  bow: Vec3 | null;
  aimAt: Vec3 | null;
  /** The predicted impact point (locked) — perceived chest + lead. */
  predicted: Vec3 | null;
  /** The perceived player position (feet) it fights, if any. */
  perceived: Vec3 | null;
  goal: Vec3 | null;
  retreatTo: Vec3 | null;
  perched: boolean;
  cooldown: number;
  meter: number;
  react: React;
  /** Squad shot book: archer id → reserved arrival time. */
  reservations: [number, number][];
  /** Candidate points of the last position search with their verdicts (debug). */
  candidates: { pos: Vec3; ok: boolean }[];
  /** Position searches done so far (cost accounting). */
  searches: number;
  /** Seconds since it last SAW the player (0 = seen this step). */
  sinceSeen: number;
}

// ---------------------------------------------------------------- A-SLEEP: the group read (one per group per step)
/** The group read's cache: keyed by the step's context OBJECT plus its actors array (identity and length) and time —
 *  a zero-dt step, a reset to the same time or a replaced / grown actors array is a fresh read. */
const GROUP_READ = new WeakMap<object, { actors: readonly unknown[]; len: number; time: number; groups: Map<number, boolean> }>();
/**
 * Is the archer's group wholly at rest? Every LIVING member of its group in the CURRENT context must be at rest by the
 * shared rule (shared/rest memberAtRest: its own atRest(), else unaware AND motionless), no boss in it, and no squad
 * token held by a member still on the roster (an orphaned token of a removed mate is ignored). ONE scan per group per
 * step, from the step's context (never a saved actors array).
 */
function groupAtRest(self: ArcherActor, sq: Squad | null, ctx?: SimContext): boolean {
  if (!ctx) return false;
  let c = GROUP_READ.get(ctx);
  if (!c || c.actors !== ctx.actors || c.len !== ctx.actors.length || c.time !== ctx.time) GROUP_READ.set(ctx, (c = { actors: ctx.actors, len: ctx.actors.length, time: ctx.time, groups: new Map() }));
  const hit = c.groups.get(self.groupId);
  if (hit !== undefined) return hit;
  const rest = readGroup(self, sq, ctx);
  c.groups.set(self.groupId, rest);
  return rest;
}
/** The scan itself. A lookout asks it uncached, at her own place in the step: a mate updated before her may have stirred since the cached read. */
function readGroup(self: ArcherActor, sq: Squad | null, ctx: SimContext): boolean {
  for (const a of ctx.actors) {
    if (!isEnemyActor(a) || a.groupId !== self.groupId || !a.alive()) continue;
    if (a === self) continue;
    const any = a as unknown as { kind?: string; bossInfo?: () => unknown };
    if (any.kind === 'shogun' || typeof any.bossInfo === 'function' || !memberAtRest(a)) return false;
  }
  return !sq || !(turnHeld(self, sq.melee, ctx) || turnHeld(self, (sq as unknown as { throwers?: Set<number> }).throwers, ctx));
}
/** Does a living one of the group hold one of these turns? */
function turnHeld(self: ArcherActor, ids: ReadonlySet<number> | undefined, ctx: SimContext): boolean {
  if (!ids?.size) return false;
  for (const a of ctx.actors) if (isEnemyActor(a) && a.groupId === self.groupId && ids.has(a.id) && a.alive()) return true;
  return false;
}

/** `isSmallFriend`, per man. */
const SMALL_FRIEND = new WeakMap<Actor, { battles: SimContext['level']['battles']; small: boolean }>();

// ---------------------------------------------------------------- ARCH-RETIRE.1: one live archer per spawn id per sim
/** The archer that holds each spawn id in a simulation (its physics world): the adoption / duplicate rule. */
const LIVE_ARCHERS = new WeakMap<object, Map<number, ArcherActor>>();
/** Shared per-step planning ticket: at most ONE archer runs planBand in any single simulation step. */
const PLAN_TICKET = new WeakMap<object, number>();
function takePlanTicket(ctx: SimContext): boolean {
  const step = Math.round(ctx.time / FIXED_DT);
  if (PLAN_TICKET.get(ctx.physics) === step) return false;
  PLAN_TICKET.set(ctx.physics, step);
  return true;
}
const loggedDuplicates = new WeakMap<object, Set<number>>();
function isProductionBuild(): boolean {
  const env = (import.meta as unknown as { env?: { PROD?: boolean } }).env;
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  return env?.PROD === true || proc?.env?.NODE_ENV === 'production';
}

export class ArcherActor implements EnemyActor, PressureArcher {
  readonly id: number;
  readonly kind = 'ninja' as const;
  readonly faction = 'enemy' as const;
  readonly groupId: number;
  /** NO-TREE: the shared offTrunkTop forced it off an un-standable top and it has not yet stood on real ground. */
  private topExit = false;
  /** FORT: the fort this archer is posted at (its boss's hold applies); undefined = no fort. */
  readonly fortId: number | undefined;
  /** Where the level posted it (never moved, unlike `post`): which courts' ambush ground holds it (zonesOf). */
  private readonly authoredPost: Vec3;
  /** Garden/siege fodder mark (`EnemySpawn.fodder`; read by `PlayerCombat.onKill` for quarter kills). */
  readonly fodder: boolean;
  /** Spawn belongs to a battle with `yard` (drill-yard rules: normal HP, 2.3 m friend allowance, walk hold; Lead 53275c51 / 9b6c0f8f). */
  private yardBat: boolean;
  /** Spawn belongs to a closed-room battle (`battle.room`: raised-deck lock, 2 m beam search, 2.3 m friend allowance; Lead 0c7c086a). */
  private roomBat: boolean;
  /** EnemySpawn.tightFriendArc: every friend check of hers is the solved arc's, with friendlyClearTight (friendOnPath). */
  private readonly tightFriendArc: boolean;
  readonly health: Health;
  /** STRUCK BY A STAR, SHE MOVES (shared/starGuard.ts): the rule's state, the evasion under way, and the move she owes after a star that landed. */
  readonly starGuard = makeStarGuard('archer');
  /** Was she sent reeling by a star of his (a heavy one, out of Phase), and has no other hit reached her since? */
  private starReel = false;
  /** Struck by a star of his, she is wary until this sim time: ARCHER_AI.star.wary s after she has lost him (turnsStar). */
  private waryUntil = -Infinity;
  /** Tests only: false = a star from a thrower she has no line to is as any other (as before the rule). */
  starsNeedLine = true;
  private evasion: Evasion | null = null;
  /** EnemySpawn.guardBox: her own ground, in a battle and out of one (closedFor, offGround, turnsAtBay). */
  private readonly guardBox: Box3 | null;
  /** She stands by in her battle (shared/battle.ts standsBy), read once a step. */
  private keeps = false;
  /** The arrow of her present turn: the turn lasts until it has struck something or is spent. */
  private turnArrow: ProjectileLike | null = null;
  private starMove: { from: Vec3; fromYaw: number; near: boolean; by: number } | null = null;
  pos: Vec3;
  vel: Vec3 = { x: 0, y: 0, z: 0 };
  yaw: number;

  private readonly rng: Rng;
  private readonly steer: Steering;
  readonly variance: { speed: number; cooldown: number };
  private post: Vec3;
  /** #470: where it goes if every exit off an un-standable top is blocked (its validated spawn). */
  private readonly topHome: Vec3;
  private readonly postYaw: number;
  private readonly route: Vec3[] | null;
  private routeIdx = 0;
  private routePause = 0;
  private readonly rests: boolean;

  // body
  private placed = false;
  private grounded = false;
  private supportY = 0;
  private wantYaw: number;
  private wish = { x: 0, z: 0 };

  // perception
  private aware: Awareness = 'unaware';
  private meter = 0;
  private seen = false;
  private heard = false;
  private sinceSeen = Infinity;
  private lastKnown: Vec3 | null = null;
  private lastKnownVel: Vec3 = { x: 0, y: 0, z: 0 };
  private lastKnownTime = -Infinity;
  private chestOffset = BODY_SIZE.player.height * 0.6;
  private stim: Vec3 | null = null;
  private suspPause = 0;
  /** C: hearing-only rear-step startle freeze (s); keeps 'suspicious' '?' active with no turn and no travel. */
  private startleT = 0;
  rearInquiry?: 'heard' | 'seen';
  private suspTime = 0;
  private arrived = false;
  private lookT = 0;
  private lookBase = 0;
  private lookSide: 1 | -1 = 1;
  private searchT = 0;
  private returning = false;
  private flourish = 0;
  private sitting = false;
  /** TRAINING AT HER POST (EnemySpawn.rest 'drill'): a pose on the sim's clock; no arrow loosed and no warning opened. */
  private drills = false;
  /** Seconds standing in a drill-yard battle without a clear shot (replan threshold = DRILL_NO_SHOT_SEC). */
  private drillNoShotT = 0;
  /** Seconds spent outside [preferMin, preferMax] while holding a clear-line spot (Step B 2a). */
  private bandOutT = 0;
  /** Continuous seconds alert, in reach, clear of solids, and friend-blocked (does NOT reset on walk; Step B 3). */
  private friendBlkT = 0;
  /** 0.3 m / 0.25 s spatial cache for begin-draw arc checks (now + led-at-lock) so waiting on the far lane never spams sweeps (Lead 4c404944). */
  private arcCache: { bx: number; by: number; bz: number; cx: number; cy: number; cz: number; vx: number; vy: number; vz: number; dur: number; at: number; ok: boolean } | null = null;
  /** Starting Y of a raised deck in a yard battle: once set, she never leaves this deck (not even down a ramp/stair; Lead 7796ce86). */
  private deckY: number | null = null;
  private deckChecked = false;
  private standT = 0;
  private shoutIn: number | null = null;
  private alertReason: AlertReason = 'sight';
  private prevPlayerPos: Vec3 | null = null;
  /** The player's hazard-return count at the last perception (null: not published, or not seen yet). */
  private prevHazardReturns: number | null = null;
  private respawned = false;
  private unlisten: (() => void)[] | null = null;
  /** Player projectiles in flight (distraction: their impacts on solids). */
  private readonly playerShots = new Set<number>();
  private distraction: Vec3 | null = null;
  /** THE OUTPOST's ALARM: how long (s) each alert member of her group has been in her view without a break, by id. */
  private outpostCall = new Map<number, number>();
  /** Investigations from an elevated post only look (never leave the post). */
  private lookOnly = false;
  /** A posted lookout's distraction dwell: until when it looks, how often it restarted, when it may be distracted again. */
  private distractUntil = -Infinity;
  private distractRestarts = 0;
  /** Seconds of actual scanning still owed before a new look episode is accepted. */
  private scanOwed = 0;
  /** Way home blocked: it scans where it holds; it retries the way home once per scan cycle. */
  private holdingAway = false;
  private retryReturnIn = 0;
  private returnBest = Infinity;
  private returnStallT = 0;
  private lookKind: 'impact' | 'noise' = 'impact';
  /** Routes its post covers (lookout scan + extended sight toward them while unaware). */
  private watch: Vec3[] = [];
  private watchT = 0;
  /** The sim time of the last step her watch ran in her sleep (watchAsleep: once a step, however often canSleep is asked). */
  private watchedAt = NaN;
  private watchDirs: number[] | null = null;
  /** Each scan direction's watch points (same order as watchDirs): its live facing is computed from where it stands. */
  private watchPts: Vec3[][] = [];
  /** The player was seen on a watched route this step (a lookout spotting what it watches is ready: no flourish). */
  private onRoute = false;
  /** Lookout numbers (ARCHER.watchRange / watchRadius / watchDwell / postDwell); tests may override them to measure. */
  readonly lookout = { watchRange: ARCHER.watchRange as number, watchRadius: ARCHER.watchRadius as number, watchDwell: ARCHER.watchDwell as number, postDwell: ARCHER.postDwell as number, readyOnRoute: true };
  private playerId: number | null = null;
  private role: ArcherRole = 'guard';

  // combat
  private squad: Squad | null = null;
  /** PRESSURE: the target its slot (draw / release / arrow in flight) is aimed at; the world it is registered with. */
  private slotTo: number | null = null;
  /** PRESSURE: its slot is a TURN — held from the draw's start through the arrow's flight AND the cooldown after it (so k
   *  archers at one target shoot at k archers' rate whatever their number); a called-off draw frees it at once. */
  private slotTurn = false;
  /** PRESSURE: the last step it was ELIGIBLE as a waiter, since when continuously, and for which target. */
  private readonly elig = { eligibleAt: -Infinity, eligibleSince: -Infinity, waitFor: null as number | null, admitAt: -Infinity, waitRange: 0 };
  /** PRESSURE: the last step its own draw checks ADMITTED a draw (it could draw then: only such a waiter blocks an award),
   *  and the fort that nominated it on that step (a post bidding in its fort's live volley, its gap open), else null. */
  private fortBid: number | null = null;
  private fortBidAt = -Infinity;
  private fortGapAt = Infinity;
  /** PRESSURE (tests / bench): draws it was refused for a full budget. */
  readonly pressureStats = { waited: 0 };
  private book: ShotBook | null = null;
  private shot: Shot = 'none';
  private shotT = 0;
  private cooldown = 0;
  private unseenInDraw = 0;
  private locked: ArrowShot | null = null;
  private bow: Vec3 | null = null;
  private aimAt: Vec3 | null = null;
  private predicted: Vec3 | null = null;
  private aimDir: Vec3 | null = null;
  /** The last roll he began during the draw under way (null: none; never kept for the next draw). */
  private roll: RollSeen | null = null;
  /** He was rolling on the last step (watchRoll). */
  private wasRolling = false;
  private holdsMelee = false;
  /** AT MOST ONE landing reservation at a time — the current draw, the arrow in flight, or the jab (a jab waits until no
   *  arrow of this archer is in flight). Its INTERVAL [from, to] is held by the archer's own squad slot (from) and ONE
   *  fixed placeholder member (to); both are cancelled when the draw aborts, the arrow resolves / expires, the archer
   *  dies or resets. */
  private landing: Landing | null = null;
  private endMember: SquadMember | null = null;
  /** The projectile id of this archer's arrow in flight (its landing ends when it resolves). */
  private arrowId: number | null = null;
  /** The arrow itself (liveness: the jab waits on it, not on the estimate). */
  private arrowProj: { alive(): boolean; cut?(): void } | null = null;
  /** EMP-RETIRE: removed from the sim by the game (a resume re-spawns a fort's group): nothing of it runs again. */
  private retired = false;
  /** ARCH-RETIRE.1: 'pending' until its first touch by the sim; 'inert' = a rejected live duplicate (nothing of it runs). */
  private admission: 'pending' | 'admitted' | 'inert' = 'pending';
  /** The latest step's context (the stand-down handlers act through it). */
  private lastCtx: SimContext | null = null;
  private arrowTo = -Infinity;
  /** Consecutive draws aborted for sight (flickering concealment): two → stop redrawing from this spot. */
  private sightAborts = 0;
  /** A posted lookout that lost the player twice: it holds its post and watches the last-known point until then. */
  private watchLastUntil = -Infinity;
  /** s of knockdown immunity left (KNOCKDOWN.immunity after getting up: another leg cut only flinches). */
  private downImmune = 0;
  private hitOnce = new HitOnce();
  private goal: Vec3 | null = null;
  private retreatTo: Vec3 | null = null;
  private fleeing = false;
  private nextPlan = 0;
  private farPlanAt = 0;
  private needFarPlan = false;
  private planBearing = 0;
  /** Last step index in which this archer ran planBand (for tests / perf verification). */
  lastPlanStep = -1;
  private candidates: { pos: Vec3; ok: boolean }[] = [];
  private searches = 0;
  private perched = false;
  /** Measurement hook (tests only): replaces the lead rule — (perceived chest, perceived velocity, flight s) → aim point. */
  leadOverride: ((chest: Vec3, vel: Vec3, flight: number) => Vec3) | null = null;
  /** Tests only: false = a roll during her draw changes nothing (as before the rule). */
  rollBreaksLead = true;
  /** Rolls during a draw (tests): shots turned to the place he began it, old aims kept, draws called off because of it. */
  readonly rollStats = { reaimed: 0, kept: 0, calledOff: 0 };
  /** Shots loosed (tests). */
  shotsFired = 0;
  /** Draws aborted, by reason (tests / debug). */
  readonly aborts: Record<'sight' | 'hit' | 'friendly' | 'blocked' | 'spacing' | 'lost' | 'hold' | 'duel' | 'volley' | 'zone', number> = { sight: 0, hit: 0, friendly: 0, blocked: 0, spacing: 0, lost: 0, hold: 0, duel: 0, volley: 0, zone: 0 };
  /** NO-DRAW ZONES (meters): draws refused for a target in a zone; answers drawn (a zone-standing player who hit it) */
  readonly zoneStats = { refused: 0, answers: 0 };
  /** FORT VOLLEY: when this archer's current (or last) draw started (sim s). */
  private drawAt = -Infinity;
  /** s this draw takes. */
  private drawDur: number = ARCHER.drawTelegraph;
  /** Was he on a hold a step ago, and when did he last leave one? */
  private wasOnHold = false;
  private leftHoldAt = -Infinity;
  /** s this draw is held past drawDur (holdLeaveGrace), and whether its landing was put off since it was last checked. */
  private late = 0;
  private putOff = false;
  /** NO-DRAW ZONES: the zones that apply to THIS archer (built once from the level on its first check) and its answer
   *  credit (hits by the player within answerFor s, each good for one draw at him in a zone) */
  private zones: { shrines: Level; ambush: { x: number; y: number; z: number; r: number }[]; hunts: HuntGround[] } | null = null;
  private answerHits: number[] = [];
  /** s he has been close behind her since her last shot, and since when she has stood at bay for one (turnsAtBay). */
  private harriedT = 0;
  private atBayAt: number | null = null;
  /** Seconds spent inside `battleSilent` in a battle without gaining distance (`battleAtBay` -> turns at bay). */
  private battleCornerT = 0;
  private battleCornerBestD = Infinity;
  /** LEANING OVER HER COVER: where the bow is, outside it, from the start of such a draw to the end of its release (null: she stands upright), and
   *  how far down she aims. The point is never changed in place (bounds() is kept by it). */
  private leanBow: Vec3 | null = null;
  private leanYaw = 0;
  /** Every other group's ground, for the rule beyond 30 m and for the one within it (each built once), and whether he has hit her since she last lost him. */
  private grounds: readonly Ground[] | null = null;
  private nearGrounds: HerGrounds | null = null;
  private thrownAt = false;
  /** Does her fort keep the bow from before the 40 m one (Fort.shortBows)? (null: not asked yet) */
  private short: boolean | null = null;
  /** Draws refused because he stood on another group's ground (a refusal that goes on counts once), for the tests. */
  otherGroundRefused = 0;
  /** Movement/plan rays stopped at the active act's ground edge; always 0 outside a battle with `ground`. */
  retreatGroundRefused = 0;
  private actGroundBat: ReturnType<typeof battleOf> = undefined;
  private actArrived = false;
  /** Remembered: true once this arrived archer has stood inside `inArena` during this act (protects posted bows off-ground). */
  private actWasInside = false;
  private returningToAct = false;
  /** Pure box-arithmetic inArena/onActiveGround checks in battles with acts (0 outside). */
  actGroundChecks = 0;
  /** Calls to nearestInArena (only runs in steps where an arrived act archer is outside the strip). */
  actNearestCalls = 0;
  private otherGroundAt = -Infinity;
  /** Tide-bow repositioning into picture + line (Lead 5ffa7c53 / ae09756d); always 0 for non-tide & posted archers. */
  readonly tideRepoStats = emptyTideRepoStats();
  private tideBadT = 0;
  private tideDwellUntil = -Infinity;
  private tideGoal: Vec3 | null = null;
  private tideVias: Vec3[] = [];
  private tideRetryAt = -Infinity;
  private tideProg: { d: number; at: number } | null = null;
  private tideUnreached: { pos: Vec3; until: number }[] = [];
  /** The other group last within `otherGround.fight` m of him, and when. */
  private fightOf = { groupId: -1, at: -Infinity };
  /** Her reach on this step (reachNow). */
  private reach: number = ARCHER.maxRange;
  private reachAt = -Infinity;
  private drawIsAnswer = false;
  /** FORT VOLLEY: the fort engagement this archer was alerted for (FortVolley.engageId). */
  private engageSeen = 0;

  // reactions / death
  private react: React = 'none';
  private reactT = 0;
  /** Air hits that lifted it during the current launch (≤ LAUNCH.juggleMax). */
  private juggles = 0;
  /** The current getUp follows a launch (LAUNCH.landGetUp) rather than a knockdown (KNOCKDOWN.getUp). */
  private launchedLanding = false;
  private dead = false;
  private assassinated = false;
  private deadTime = 0;
  private anim: AnimState = 'idle';
  private animTime = 0;

  constructor(
    spawn: EnemySpawn,
    private readonly deps: EnemyDeps,
    level?: Level,
  ) {
    this.id = spawn.id;
    this.groupId = spawn.groupId;
    this.fortId = spawn.fortId;
    this.fodder = !!spawn.fodder;
    this.tightFriendArc = !!spawn.tightFriendArc;
    // Lead 53275c51: in a drill-yard battle (`battle.yard`), marked (`fodder: true`) archers keep the mark
    // (picture & friend allowance) but take ordinary ARCHER.hp (28); garden fodder stays at ARCHER_AI.fodderHp (20).
    this.yardBat = !!(level && battleOf(level, spawn.groupId)?.yard);
    this.roomBat = !!(level && battleOf(level, spawn.groupId)?.room);
    this.health = new Health(spawn.debugHp ?? (this.fodder && !this.yardBat ? ARCHER_AI.fodderHp : ARCHER.hp));
    this.guardBox = spawn.guardBox ?? null;
    this.authoredPost = { ...spawn.pos };
    this.pos = { ...spawn.pos };
    this.post = { ...spawn.pos };
    this.topHome = { ...spawn.pos };
    this.yaw = this.wantYaw = this.postYaw = spawn.yaw;
    const route = spawn.patrol?.map((p) => ({ ...p })) ?? [];
    if (route.length === 1) {
      this.post = route[0]; // an explicit anchor wins
      this.route = null;
      this.returning = distXZ(this.pos, this.post) > 0.3;
    } else {
      this.route = route.length > 1 ? route : null;
      this.anchorPending = !this.route; // the implicit anchor: its feet on the first landing
    }
    this.rests = spawn.rest === 'sit' && !this.route;
    this.sitting = this.rests && !this.returning;
    this.drills = spawn.rest === 'drill' && !this.route;
    this.rng = new Rng((Math.imul(spawn.id, 2654435761) ^ 0x5a17) >>> 0);
    this.steer = new Steering(this.rng.chance(0.5) ? 1 : -1);
    this.variance = classVariance(spawn.id);
    const w = watchOf(spawn);
    if (w.length) this.setWatch(w);
  }

  /** The routes this post covers (EnemySpawn.watch: a vine's foot, 4 m out along its approach, mid-height; stepping stones). Tests set them directly. */
  setWatch(points: readonly Vec3[]): void {
    this.watch = points.map((p) => ({ ...p }));
    this.watchT = 0;
    this.watchDirs = null;
    this.watchPts = []; // no facing of the previous watch list survives
    this.frozenScan = null;
    this.lastBearing.clear();
    this.lastCovered.clear();
    this.servingLane = null;
  }

  /** Scan directions: the watch points clustered by bearing from the post (one dwell per direction, not per point). */
  private scanDirs(): number[] {
    if (this.watchDirs) return this.watchDirs;
    const dirs: { yaw: number; n: number; pts: Vec3[] }[] = [];
    const tol = deg(ARCHER_AI.watchClusterDeg);
    for (const w of this.watch) {
      const y = yawToward(this.post, w);
      const d = dirs.find((c) => Math.abs(wrapAngle(c.yaw - y)) <= tol);
      if (d) {
        d.yaw = wrapAngle(d.yaw + wrapAngle(y - d.yaw) / (d.n + 1));
        d.n++;
        d.pts.push(w);
      } else dirs.push({ yaw: y, n: 1, pts: [w] });
    }
    this.watchPts = dirs.map((d) => d.pts);
    return (this.watchDirs = dirs.map((d) => d.yaw));
  }
  /** The lookout scan's real cycle (s): postDwell + watchDwell × clustered directions; 0 without watch points. */
  scanCycle(): number {
    const n = this.scanDirs().length;
    return n ? this.lookout.postDwell + this.lookout.watchDwell * n : 0;
  }
  /** The clustered scan directions (yaw from its post). */
  scanDirections(): number[] {
    return [...this.scanDirs()];
  }
  /**
   * The yaw the lookout scan wants at scan time `t` (null: its post yaw). The authored clusters and their dwell order are
   * kept. Each cluster is aimed LIVE from where the lookout stands: the preferred heading is the bearing to the SPATIAL
   * CENTROID of its watch points (exactly what an undisplaced lookout always did), CLAMPED to the interval that keeps
   * every point's live bearing within the view cone's usable half-angle (half-angle − watchConeMarginDeg). Only when that
   * interval is empty (the lookout now stands between its points) is the dwell SPLIT between groups that each fit, in
   * angular order, each aimed the same way. A point within watchCoincident of the lookout gives no bearing; with none at
   * all the lookout HOLDS its current yaw. Exposed for tests.
   */
  scanYaw(t = this.watchT): number | null {
    const dirs = this.scanDirs();
    if (!dirs.length) return null;
    const L = this.lookout;
    const cycle = L.postDwell + L.watchDwell * dirs.length;
    const u = ((t % cycle) + cycle) % cycle;
    if (u < L.postDwell) return null;
    const i = Math.min(dirs.length - 1, Math.floor((u - L.postDwell) / L.watchDwell));
    const local = u - L.postDwell - i * L.watchDwell;
    let f = this.dwellGroups(i, Math.floor(t / cycle), local);
    this.admitPending(f, local);
    if (!f.groups.length) return this.yaw;
    let g = f.groups[this.shareIndex(f, local)];
    let iv = this.liveInterval(g);
    if (!iv) {
      // the active group's live bearings no longer fit one cone: regroup AT ONCE from where it stands; the remaining
      // dwell is shared afresh between the new groups, the most overdue lane first
      f = this.regroup(i, f.cycle, local);
      if (!f.groups.length) return this.yaw;
      g = f.groups[this.shareIndex(f, local)];
      iv = this.liveInterval(g);
      if (!iv) return this.yaw;
    }
    const h = this.groupHeading(g, iv);
    this.markCovered(i, this.yaw, t); // covered = its BODY faces the lane (not merely the request), so a regroup keeps serving it until then
    return h;
  }

  /**
   * Close lane 6: every LANE (watch point) remembers when the scan last covered it (its live / last valid bearing within
   * the usable half-angle of the lookout's BODY yaw); this survives regrouping, so a regroup mid-dwell serves the new groups
   * in order of their most overdue member instead of restarting at group zero.
   */
  private markCovered(i: number, h: number, t: number): void {
    const half = deg(NINJA.visionHalfAngleDeg - ARCHER_AI.watchConeMarginDeg);
    for (const q of this.watchPts[i] ?? []) {
      const b = distXZ(this.pos, q) >= ARCHER_AI.watchCoincident ? yawToward(this.pos, q) : this.lastBearing.get(q);
      if (b !== undefined && Math.abs(wrapAngle(b - h)) <= half + 1e-9) {
        this.lastCovered.set(q, t);
        if (q === this.servingLane) this.servingLane = null; // served: the next regroup picks the next most overdue lane
      }
    }
  }
  /** The lane a mid-dwell regroup is serving until the body has covered it (hysteresis: rapid regroups cannot flip it). */
  private servingLane: Vec3 | null = null;
  private readonly lastCovered = new Map<Vec3, number>();
  /**
   * Close lane 6: a point with no valid bearing when the dwell's groups were decided is PENDING; the moment it acquires one
   * it is admitted — into the group it fits, or a new group — and the rest of the dwell is shared afresh, most overdue
   * first (the other lanes keep their coverage times).
   */
  private admitPending(f: FrozenScan, local: number): void {
    if (!f.pending.length) return;
    let admitted = false;
    for (const q of [...f.pending]) {
      if (this.bearingOf(q) === null) continue;
      f.pending.splice(f.pending.indexOf(q), 1);
      const fit = f.groups.find((g) => this.liveInterval({ pts: [...g.pts, q] }));
      if (fit) fit.pts.push(q);
      else f.groups.push({ pts: [q] });
      admitted = true;
    }
    if (admitted) {
      f.from = local;
      f.order = this.overdueOrder(f.groups);
    }
  }
  /**
   * Group indices, the group holding the lane being served first (kept until the body has covered it), else the group with
   * the most overdue member (least recently covered; never covered first); the rest by how overdue they are.
   */
  private overdueOrder(groups: ScanGroup[]): number[] {
    const covered = (q: Vec3) => this.lastCovered.get(q) ?? -Infinity;
    const due = (g: ScanGroup) => Math.min(...g.pts.map(covered));
    if (!this.servingLane || !groups.some((g) => g.pts.includes(this.servingLane!))) {
      let best: Vec3 | null = null;
      for (const g of groups) for (const q of g.pts) if (!best || covered(q) < covered(best)) best = q;
      this.servingLane = best;
    }
    const serving = this.servingLane;
    return groups
      .map((_, k) => k)
      .sort((a, b) => Number(!groups[a].pts.includes(serving!)) - Number(!groups[b].pts.includes(serving!)) || due(groups[a]) - due(groups[b]) || a - b);
  }

  /**
   * Close lane 4 / 5: per dwell only the group MEMBERSHIP is frozen (decided at the dwell's start from where the lookout
   * stands); every frame the clamp interval is recomputed from the members' LIVE bearings (liveInterval). It regroups at
   * the next dwell, at once when the active group's interval is empty, after a displacement of more than watchRegroup m,
   * and after a walk home (the groups are dropped when a return starts).
   */
  private dwellGroups(i: number, cycleNo: number, local: number): FrozenScan {
    const f = this.frozenScan;
    if (f && f.i === i && f.cycle === cycleNo && distXZ(this.pos, f.at) <= ARCHER_AI.watchRegroup) return f;
    return this.regroup(i, cycleNo, f && f.i === i && f.cycle === cycleNo ? local : 0);
  }
  private regroup(i: number, cycleNo: number, from: number): FrozenScan {
    const groups = this.liveGroups(i);
    const pending = (this.watchPts[i] ?? []).filter((q) => !groups.some((g) => g.pts.includes(q)));
    // at a dwell's start the authored order; regrouped mid-dwell, the most overdue lane first (close lane 6)
    const order = from > 0 ? this.overdueOrder(groups) : groups.map((_, k) => k);
    this.frozenScan = { i, cycle: cycleNo, at: { ...this.pos }, groups, from, order, pending };
    return this.frozenScan;
  }
  /** The group (index into f.groups) whose share of the dwell `local` falls in: the shares split the dwell from `from`
   *  (0 unless regrouped / admitted mid-dwell), served in `order`. */
  private shareIndex(f: FrozenScan, local: number): number {
    const n = f.groups.length;
    const span = Math.max(1e-6, this.lookout.watchDwell - f.from);
    return f.order[clamp(Math.floor(((local - f.from) / span) * n), 0, n - 1)] ?? 0;
  }
  private frozenScan: FrozenScan | null = null;
  /** The last valid bearing of each watch point (kept while the lookout stands within watchCoincident of it). */
  private readonly lastBearing = new Map<Vec3, number>();

  /** A point's bearing now: live beyond watchCoincident (remembered as its last valid one), else the last valid one. */
  private bearingOf(q: Vec3): number | null {
    if (distXZ(this.pos, q) >= ARCHER_AI.watchCoincident) {
      const b = yawToward(this.pos, q);
      this.lastBearing.set(q, b);
      return b;
    }
    return this.lastBearing.get(q) ?? null;
  }
  /** Bearings unwrapped round the circle from just after their widest gap (ascending), with the items they belong to. */
  private static unwrap<T>(items: { q: T; b: number }[]): { q: T; b: number }[] {
    const sorted = [...items].sort((a, b) => a.b - b.b);
    let gapAt = 0;
    let gapMax = -1;
    for (let k = 0; k < sorted.length; k++) {
      const next = k + 1 < sorted.length ? sorted[k + 1].b : sorted[0].b + 2 * Math.PI;
      if (next - sorted[k].b > gapMax) {
        gapMax = next - sorted[k].b;
        gapAt = k;
      }
    }
    return sorted.slice(gapAt + 1).concat(sorted.slice(0, gapAt + 1).map((x) => ({ q: x.q, b: x.b + 2 * Math.PI })));
  }

  /** Cluster `i`'s groups from where the lookout stands now: member points whose bearings fit one cone (live or remembered). */
  private liveGroups(i: number): ScanGroup[] {
    const items: { q: Vec3; b: number }[] = [];
    for (const q of this.watchPts[i] ?? []) {
      const b = this.bearingOf(q);
      if (b !== null) items.push({ q, b });
    }
    if (!items.length) return [];
    const half = deg(NINJA.visionHalfAngleDeg - ARCHER_AI.watchConeMarginDeg);
    const groups: { q: Vec3; b: number }[][] = [];
    for (const x of ArcherActor.unwrap(items)) {
      const g = groups.at(-1);
      if (g && x.b - g[0].b <= 2 * half + 1e-9) g.push(x);
      else groups.push([x]);
    }
    return groups.map((g) => ({ pts: g.map((x) => x.q) }));
  }

  /** The group's clamp interval NOW, from its members' live (or last valid) bearings; null when they no longer fit one cone. */
  private liveInterval(g: ScanGroup): { lo: number; hi: number } | null {
    const items: { q: Vec3; b: number }[] = [];
    for (const q of g.pts) {
      const b = this.bearingOf(q);
      if (b !== null) items.push({ q, b });
    }
    if (!items.length) return null;
    const half = deg(NINJA.visionHalfAngleDeg - ARCHER_AI.watchConeMarginDeg);
    const ring = ArcherActor.unwrap(items);
    const first = ring[0].b;
    const last = ring[ring.length - 1].b;
    if (last - first > 2 * half + 1e-9) return null;
    return { lo: last - half, hi: first + half };
  }

  /**
   * A group's heading: the bearing to the centroid of its points (at its post with no point within watchCoincident this is
   * exactly the parent's heading), clamped into the interval of its live bearings — so every member with a bearing lies
   * within the usable half-angle. Only where the centroid (nearly) coincides with the lookout has it no usable bearing:
   * below watchCentroidBlend m the heading blends toward the interval's midpoint by that distance (continuous).
   */
  private groupHeading(g: ScanGroup, iv: { lo: number; hi: number }): number {
    const c = { x: g.pts.reduce((a, q) => a + q.x, 0) / g.pts.length, y: 0, z: g.pts.reduce((a, q) => a + q.z, 0) / g.pts.length };
    const mid = (iv.lo + iv.hi) / 2;
    const dc = distXZ(this.pos, c);
    const k = Math.min(1, dc / ARCHER_AI.watchCentroidBlend);
    const pref = k > 0 ? mid + k * wrapAngle(yawToward(this.pos, c) - mid) : mid;
    return wrapAngle(clamp(pref, iv.lo, iv.hi));
  }

  // ---------------------------------------------------------------- Actor basics
  /**
   * Memoised (allocation only): the last box and the position it was built from; unchanged → the same FROZEN object,
   * moved → a new frozen box. Never mutated in place. While she leans over her cover it takes in her upper body out there:
   * whoever she can shoot at from it can hit her.
   */
  bounds(): Box3 {
    const p = this.pos;
    const k = this.boundsKey;
    const l = this.leanBow;
    if (this.boundsBox && k.x === p.x && k.y === p.y && k.z === p.z && this.boundsLean === l) return this.boundsBox;
    const b = bodyBox({ pos: p, radius: R, height: H }); // a fresh box: frozen as built (no copies)
    if (l) {
      b.min.x = Math.min(b.min.x, l.x - 0.35);
      b.min.y = Math.min(b.min.y, l.y - 0.4);
      b.min.z = Math.min(b.min.z, l.z - 0.35);
      b.max.x = Math.max(b.max.x, l.x + 0.35);
      b.max.y = Math.max(b.max.y, l.y + 0.45);
      b.max.z = Math.max(b.max.z, l.z + 0.35);
    }
    this.boundsLean = l;
    Object.freeze(b.min);
    Object.freeze(b.max);
    this.boundsBox = Object.freeze(b);
    k.x = p.x;
    k.y = p.y;
    k.z = p.z;
    return this.boundsBox;
  }
  /** (shared/separation.ts) Leaning over her cover she does not push him off his hold, nor he her: only the wider box touches him, the cover is between them. */
  get noPlayerContact(): boolean {
    return this.leanBow !== null;
  }
  private boundsBox: Box3 | null = null;
  private boundsLean: Vec3 | null = null;
  private readonly boundsKey = { x: 0, y: 0, z: 0 };
  alive(): boolean {
    return !this.dead && !this.retired && this.admission !== 'inert';
  }
  hp(): number {
    return this.health.hp;
  }
  maxHp(): number {
    return this.health.max;
  }
  awareness(): Awareness {
    return this.aware;
  }
  canBeAssassinatedBy(attacker: Actor): boolean {
    // a light enemy: assassinable when unaware — or by a PHASED attacker it cannot perceive, whatever its awareness
    return this.openToApproach(attacker) && assassinationOpening(attacker, this) !== null;
  }
  openToApproach(attacker: Actor): boolean {
    return this.alive() && (isUnawareForAssassination(this.awareness()) || isPhased(attacker));
  }
  isDead(): boolean {
    return this.dead;
  }
  /** Corpse has been on the ground for NINJA.corpseTime (the game may stop drawing it). */
  /**
   * A-SLEEP (Actor.canSleep; the Sim's `activation`): may the Sim thin or skip this archer's updates? Only while skipping
   * cannot be noticed: admitted and placed, standing still at rest at its post — unaware with a meter of 0, no shot or
   * reaction, no arrow in flight or landing held, no cool-down / flourish / stand-up / shout / knock-down immunity running,
   * not returning or holding away, no distraction to dwell on, settled on its heading, grounded and motionless — and its
   * GROUP wholly at rest (ONE read per step per group, from the step's CONTEXT: no member stirred, no boss in it, no squad
   * token held). PATROLS NEVER sleep: they run on update time. A LOOKOUT (watch points) is HELD instead, never thinned, and
   * her watch runs on in her sleep (lookoutSleeps). A corpse ticks until it has expired. A rejected
   * duplicate or a retired archer never acts (true: never ticked at full rate).
   */
  canSleep(ctx?: SimContext): boolean | 'hold' {
    if (this.admission === 'inert' || this.retired) return true;
    if (this.admission !== 'admitted' || !this.placed || !this.squad) return false;
    if (this.dead) return this.grounded && this.corpseExpired();
    if (this.watch.length) return !!ctx && this.lookoutSleeps(ctx) ? 'hold' : false;
    if (!this.atRest() || !ctx) return false;
    if (ctx.time < this.distractUntil) return false;
    // A-SLEEP.1: any other living body close enough to push it by separation keeps it awake (shared/rest)
    if (bodyNearby(ctx, this)) return false;
    const rest = groupAtRest(this, this.squad, ctx);
    if (rest && this.drilling()) { this.anim = 'drill'; this.animTime = ctx.time; }
    return rest;
  }
  /**
   * A LOOKOUT ASLEEP: beyond ACTIVATION.full she neither sees (watchRange) nor hears him, and all her update does is run her
   * watch, turn her and count her clip. So she does just that on every step (watchAsleep), and the Sim skips the rest: 'hold',
   * not true, for a thinned update would turn her in other steps. Only one who has not perceived him nor been alerted yet (a
   * noise long looked at leaves nothing behind), nor in her fort's boss's fight. (A battle's member as well, like its other classes: the battle calls her by
   * `notice`, which alerts her in that step.)
   */
  private lookoutSleeps(ctx: SimContext): boolean {
    const p = ctx.player;
    if (!p || !p.alive() || distXZ(this.pos, p.pos) <= ACTIVATION.full) return false;
    if (!this.idle() || this.seen || this.heard || this.sinceSeen !== Infinity || this.lastKnown !== null || this.distractUntil !== -Infinity) return false;
    if (this.fortId !== undefined && volleyOf(ctx.physics, this.fortId).engaged) return false;
    if (bodyNearby(ctx, this) || !readGroup(this, this.squad, ctx)) return false;
    this.watchAsleep(ctx, p);
    return true;
  }
  /** All that a step changes in such a lookout, in her update's own order (step, perceive, behaveUnaware, integrate, updateAnim). */
  private watchAsleep(ctx: SimContext, p: Actor): void {
    if (this.watchedAt === ctx.time) return;
    if (ctx.dt > 0) this.watchedAt = ctx.time; // (a step of no length leaves the time as it was: the next one still counts)
    this.lastCtx = ctx;
    if (this.fortId !== undefined) this.fortStep(ctx, this.fortId);
    this.squad!.join(this);
    this.steer.tick(ctx.dt);
    this.role = this.sitting ? 'sit' : 'guard'; // (home from a noise it still says 'return')
    // (where he is, and his hazard returns: alerted out of her sleep, an old value would read as his respawn, and she would give him up at once)
    this.playerId = p.id;
    this.prevHazardReturns = (p as { hazardReturns?: number }).hazardReturns ?? null;
    const q = (this.prevPlayerPos ??= { x: 0, y: 0, z: 0 }); // (her own copy: no new one on every step)
    q.x = p.pos.x;
    q.y = p.pos.y;
    q.z = p.pos.z;
    this.scanPost(ctx.dt);
    this.turnBody(ctx.dt);
    this.updateAnim(ctx.dt);
  }
  /** (shared/rest RestingActor) A lookout with nothing to do but watch. */
  onlyWatches(): boolean {
    return this.watch.length > 0 && this.idle();
  }
  /**
   * A-SLEEP.1 (shared/rest RestingActor): is this archer doing NOTHING — its own canSleep conditions WITHOUT the group
   * check (blades, bandits and heavies that share a group with an archer ask it): at its post, unaware with a meter of 0,
   * no shot / reaction / arrow / landing, no timer running, not returning or holding away, no distraction, settled on its
   * heading, grounded and motionless; never a patroller or a lookout (she turns; for her mates: onlyWatches).
   */
  atRest(): boolean {
    if (this.admission === 'inert' || this.retired) return true;
    return !this.watch.length && this.idle() && Math.abs(wrapAngle(this.yaw - this.wantYaw)) <= 1e-9;
  }
  /** The same without the heading, and true of a lookout too. */
  private idle(): boolean {
    if (this.dead || this.admission !== 'admitted' || !this.placed || this.turnArrow !== null) return false;
    if (this.route) return false;
    if (this.aware !== 'unaware' || this.meter > 0 || this.shot !== 'none' || this.react !== 'none' || !this.grounded) return false;
    if (this.vel.x !== 0 || this.vel.y !== 0 || this.vel.z !== 0 || this.steer.wish.x !== 0 || this.steer.wish.z !== 0) return false;
    if (this.arrowProj !== null || this.landing !== null || this.cooldown > 0 || this.flourish > 0 || this.standT > 0 || this.downImmune > 0) return false;
    if (this.shoutIn !== null || this.returning || this.holdingAway || this.distraction !== null || this.stim !== null || this.respawned || this.outpostCall.size > 0) return false;
    return (this.lastCtx?.time ?? -Infinity) >= this.distractUntil;
  }

  /** Killed by a finisher: the corpse opens with the 'finished' pose (REWARD.finisher.duration). */
  private finished = false;
  /**
   * A-FINISH: may the player's FINISHER execute it now? Fodder while it is open: STAGGERED (a heavy hit), KNOCKED DOWN
   * (down and getting up: the slide's leg cut, a heavy landing) or LAUNCHED (in the air and its landing get-up). Never
   * dead, retired or an inert duplicate.
   */
  finishable(): boolean {
    if (this.dead || this.retired || this.admission === 'inert') return false;
    return this.react === 'stagger' || this.react === 'down' || this.react === 'getUp' || this.react === 'launched';
  }
  /** A-FINISH: at or below REWARD.streak.tier3FinishHpFrac of its health (finishable at streak tier 3, staggered or not). */
  wounded(): boolean {
    return !this.dead && !this.retired && this.admission !== 'inert' && this.health.hp <= this.health.max * REWARD.streak.tier3FinishHpFrac;
  }
  /** A-FINISH: is a 'finisher' hit lethal here (the rule every class shares)? */
  private finisherLethal(hit: HitInfo, ctx: SimContext): boolean {
    const pl = ctx.player;
    if (!pl || !pl.alive() || hit.attackerId === undefined || hit.attackerId !== pl.id) return false;
    if (this.finishable()) return true;
    return (hit as { finisherTier3?: boolean }).finisherTier3 === true && this.wounded();
  }

  corpseExpired(): boolean {
    return this.dead && this.deadTime >= NINJA.corpseTime;
  }

  debug(): ArcherDebug {
    return {
      awareness: this.aware,
      role: this.role,
      shot: this.shot,
      shotT: this.shotT,
      locked: !!this.locked,
      bow: this.bow ? { ...this.bow } : null,
      aimAt: this.aimAt ? { ...this.aimAt } : null,
      predicted: this.predicted ? { ...this.predicted } : null,
      perceived: this.lastKnown ? { ...this.lastKnown } : null,
      goal: this.goal ? { ...this.goal } : null,
      retreatTo: this.retreatTo ? { ...this.retreatTo } : null,
      perched: this.perched,
      cooldown: this.cooldown,
      meter: this.meter,
      react: this.react,
      reservations: this.book ? [...this.book.arrivals.entries()].map(([id, w]): [number, number] => [id, w.to]) : [],
      candidates: this.candidates,
      searches: this.searches,
      sinceSeen: this.sinceSeen,
    };
  }

  // ---------------------------------------------------------------- awareness
  private setAwareness(ctx: SimContext, level: Awareness, reason: AlertReason): void {
    if (this.aware === level) return;
    this.aware = level;
    if (level !== 'suspicious') this.rearInquiry = undefined;
    this.steer.resetEpisode();
    if (level !== 'alert') { this.friendBlkT = 0; this.bandOutT = 0; }
    if (level !== 'unaware' && this.sitting) {
      this.sitting = false;
      this.standT = ARCHER_AI.standUp;
    }
    ctx.events.emit('awareness', { enemyId: this.id, pos: { ...this.pos }, level, reason });
  }
  private know(at: Vec3, vel: Vec3 | null, time: number): void {
    if (time < this.lastKnownTime) return;
    this.lastKnown = { ...at };
    this.lastKnownVel = vel ? { x: vel.x, y: 0, z: vel.z } : { x: 0, y: 0, z: 0 };
    this.lastKnownTime = time;
  }
  /** Standing on something ≥ elevatedAbove over the terrain (a roof, a wall walk, a rock shelf): an elevated post. */
  private elevated(ctx: SimContext): boolean {
    return this.supportY - ctx.physics.terrainHeight(this.pos.x, this.pos.z) >= ARCHER_AI.elevatedAbove;
  }
  /** End a posted lookout's distraction dwell when its time is up: back to its scan, the immunity armed (one full scan). */
  private expireDistraction(ctx: SimContext): void {
    if (this.distractUntil === -Infinity || ctx.time < this.distractUntil) return;
    this.distractUntil = -Infinity;
    this.scanOwed = this.scanCycle(); // measured in scan PROGRESS, not wall time
    if (this.aware === 'suspicious') this.becomeUnaware(ctx);
  }
  /** `impact`: the noise is a thrown projectile's landing (a distraction); footsteps / sprint / landings are not. */
  private becomeSuspicious(ctx: SimContext, at: Vec3, reason: AlertReason, impact = false, startle = false): void {
    // a POSTED lookout and a DISTRACTION (a thrown projectile's impact only): it turns and LOOKS at it for distractDwell,
    // without walking; a second one during the dwell restarts it at most once; then a full scan sweep before another.
    // Other noise (footsteps, a sprint, a landing) makes it suspicious the usual way: it looks toward the sound's source.
    if (this.watch.length && reason === 'noise') {
      this.expireDistraction(ctx); // noise can arrive outside update (notice): a look that is over arms its scan first
      // ONE bounded look per episode; a new episode only after a full scan has actually been PERFORMED (scan progress)
      const active = this.aware === 'suspicious' && this.distractUntil > ctx.time;
      if (!impact) {
        // ordinary noise (footsteps, a sprint, a landing): one bounded look toward the sound — never over an active look
        if (active || this.scanOwed > 0) return;
        this.lookKind = 'noise';
        this.distractRestarts = 1; // a noise look never restarts
        this.distractUntil = ctx.time + ARCHER_AI.noiseLook;
      } else {
        if (this.scanOwed > 0) return;
        if (active && this.lookKind === 'impact') {
          if (this.distractRestarts >= 1) return;
          this.distractRestarts++;
        } else this.distractRestarts = 0;
        this.lookKind = 'impact';
        this.distractUntil = ctx.time + ARCHER.distractDwell;
      }
      this.stim = { ...at };
      if (!impact && startle && this.aware === 'unaware') {
        this.startleT = REAR_STARTLE;
        this.rearInquiry = 'heard';
        this.distractUntil += REAR_STARTLE;
        this.wantYaw = this.yaw;
      } else {
        this.wantYaw = yawToward(this.pos, at);
      }
      this.returning = false;
      if (this.aware !== 'suspicious') this.setAwareness(ctx, 'suspicious', reason);
      return;
    }
    this.stim = { ...at };
    this.suspTime = 0;
    this.arrived = false;
    if (this.aware === 'suspicious') return;
    this.startleT = startle ? REAR_STARTLE : 0;
    if (startle) this.rearInquiry = 'heard';
    this.suspPause = ARCHER_AI.suspiciousPause;
    this.lookOnly = this.elevated(ctx);
    this.wantYaw = startle ? this.yaw : yawToward(this.pos, at);
    this.returning = false;
    this.setAwareness(ctx, 'suspicious', reason);
  }
  private becomeAlert(ctx: SimContext, reason: AlertReason, at: Vec3 | null, vel: Vec3 | null = null, time = ctx.time): void {
    if (at) this.know(at, vel, time);
    this.distractUntil = -Infinity;
    this.startleT = 0;
    this.meter = 1;
    this.sinceSeen = Math.min(this.sinceSeen, 0);
    if (this.aware === 'alert') return;
    this.alertReason = reason;
    // a lookout that spots a player on the route it watches is already set: no alert flourish
    this.flourish = this.react !== 'none' || (reason === 'sight' && this.onRoute && this.lookout.readyOnRoute) ? 0 : ARCHER_AI.alertFlourish;
    if (at) this.wantYaw = yawToward(this.pos, at);
    this.returning = false;
    this.nextPlan = 0;
    this.setAwareness(ctx, 'alert', reason);
    if (reason !== 'group' && this.shoutIn === null) this.shoutIn = NINJA.shoutDelay;
  }
  private becomeSearching(ctx: SimContext): void {
    this.thrownAt = false;
    this.harriedT = 0;
    this.distractUntil = -Infinity;
    this.abortShot('lost');
    this.fleeing = false;
    this.meter = 0.5;
    this.searchT = 0;
    this.startleT = 0;
    this.arrived = false;
    this.setAwareness(ctx, 'searching', this.alertReason);
  }
  /** Walk home (its progress is watched: a stalled posted lookout scans where it holds). */
  private startReturn(): void {
    this.returning = true;
    this.frozenScan = null; // close lane 5: a walk home drops the dwell's groups (rebuilt on the first resumed scan)
    this.returnBest = Infinity;
    this.returnStallT = 0;
  }
  private becomeUnaware(ctx: SimContext): void {
    this.startleT = 0;
    this.thrownAt = false;
    this.harriedT = 0;
    this.releaseSquad();
    this.meter = 0;
    this.stim = null;
    this.startReturn();
    this.routePause = 0;
    this.setAwareness(ctx, 'unaware', this.alertReason);
  }

  notice(ctx: SimContext, at: Vec3, reason: AlertReason): void {
    if (this.dead || this.retired || !this.admit(ctx)) return;
    if (this.edge(ctx, ctx.player)) return; // (no word of a player beyond a battle's edge reaches her)
    if (reason === 'group' || reason === 'hit' || reason === 'boss') {
      this.becomeAlert(ctx, reason, at);
      return;
    }
    if (this.aware === 'alert') return;
    if (this.aware === 'searching') {
      this.know(at, null, ctx.time);
      this.searchT = 0;
      this.arrived = false;
      return;
    }
    this.becomeSuspicious(ctx, at, reason);
  }

  // ---------------------------------------------------------------- hits
  receiveHit(hit: HitInfo, ctx: SimContext): HitResultEx {
    if (this.dead || this.retired || !this.admit(ctx)) return NO_HIT;
    // A-FINISH: a FINISHER is lethal — ONLY from the LIVING PLAYER, only while this archer is finishable ON THIS TICK by
    // its own published flag (staggered, knocked down / getting up, launched), or with the streak's tier-3 marker on a
    // wounded archer. Any other finisher lands as an ORDINARY non-heavy swipe with its own stated damage (no executed).
    if ((hit.kind as string) === FINISHER_KIND && !this.finisherLethal(hit, ctx)) hit = { ...hit, kind: 'swipe', heavy: false };
    if ((hit.kind as string) === FINISHER_KIND) {
      const r = this.health.damage(Math.max(hit.damage, this.health.hp));
      this.abortShot('hit');
      // A-FINISH.1: an EXECUTED archer's arrow in flight is cut on the hit (before die() lets go of it) — the
      // execution's reward must not be a pip lost to its victim's last arrow (an ORDINARY death keeps its arrow flying)
      this.cutArrow();
      this.die(ctx, false);
      this.finished = true;
      const by = ctx.actors.find((a) => a.id === hit.attackerId);
      if (by) this.yaw = this.wantYaw = yawToward(this.pos, by.pos);
      this.vel = { x: 0, y: 0, z: 0 };
      this.updateAnim(0); // the 'finished' pose from this very tick
      return { applied: true, damage: r.damage, killed: true, executed: true };
    }
    this.evasion = null; // (whatever strikes her ends it: she is open throughout)
    const silent = hit.kind === 'assassination';
    const r = this.health.damage(silent ? Math.max(hit.damage, this.health.hp) : hit.damage);
    // NO-DRAW ZONES: a hit by the player that damaged it earns one answer (a draw at him even in a zone) for answerFor s
    // (and, by blade or star, leave to draw at him on another group's ground, until she loses him: closedFight. A no-draw zone keeps its own count)
    if (r.damage > 0 && ctx.player && hit.attackerId === ctx.player.id) {
      this.answerHits.push(ctx.time);
      this.thrownAt = true;
    }
    this.abortShot('hit'); // any hit breaks a draw / a jab
    if (r.killed) {
      this.die(ctx, silent);
      return { applied: true, damage: r.damage, killed: true };
    }
    if (this.react === 'launched') {
      // a JUGGLE: the first LAUNCH.juggleMax air hits lift it again (juggleVy, × juggleFalloff each), later ones only damage
      if (this.juggles < LAUNCH.juggleMax) {
        this.vel.y = LAUNCH.juggleVy * LAUNCH.juggleFalloff ** this.juggles; // kept aloft: its rise restarts at this speed
        this.juggles++;
      }
      return { applied: true, damage: r.damage, killed: false, staggered: true };
    }
    if (this.react === 'down' || this.react === 'getUp') {
      // downed: normal damage, never a longer down time (KNOCKDOWN.noExtend)
      return { applied: true, damage: r.damage, killed: false };
    }
    if (launchOf(hit) > 0 && this.downImmune <= 0 && this.grounded) {
      // the LAUNCHER (L, L, H): thrown up — cannot act, its draw aborted (above), token and jab reservation released;
      // lands into 'getUp'; launch and knockdown share one immunity clock (KNOCKDOWN.immunity after getting up)
      this.react = 'launched';
      this.reactT = 0;
      this.juggles = 0;
      this.launchedLanding = true;
      this.releaseMelee();
      this.unland('jab');
      this.vel = { x: hit.knockback.x * 0.2, y: launchOf(hit), z: hit.knockback.z * 0.2 };
    } else if (hit.kind === 'legSweep' && this.downImmune <= 0 && this.grounded) {
      // the slide attack's leg cut: KNOCKED DOWN — on the ground, then getting up; cannot act; pending attacks and
      // tokens released (arrows already loosed keep their landing reservations)
      this.react = 'down';
      this.reactT = 0;
      this.releaseMelee();
      this.unland('jab');
      this.vel = { x: hit.knockback.x * 0.3, y: 0, z: hit.knockback.z * 0.3 };
    } else {
      // every light hit flinches (ARCHER.hurtImmunity 0: a flinch restarts); heavy hits stagger; a leg cut inside the
      // knockdown immunity only flinches
      const heavy = hit.heavy || this.react === 'stagger';
      this.starReel = hit.kind === 'shuriken' && hit.attackerId === ctx.player?.id && (this.react !== 'stagger' || this.starReel);
      this.react = heavy ? 'stagger' : 'hurt';
      this.reactT = this.react === 'stagger' && !hit.heavy ? this.reactT : 0;
      // a hit never reverses a fall (an airborne body keeps its downward speed)
      this.vel = { ...hit.knockback, y: this.grounded ? hit.knockback.y : Math.min(this.vel.y, hit.knockback.y) };
    }
    this.grounded = false;
    this.flourish = 0;
    this.standT = 0;
    this.sitting = false;
    this.learnFromHit(ctx, hit);
    return { applied: true, damage: r.damage, killed: false, staggered: this.react === 'stagger' || this.react === 'down' || this.react === 'launched' };
  }
  /** What a hit, or a star she evades, tells her: who is at her, or where it came from. */
  private learnFromHit(ctx: SimContext, hit: HitInfo): void {
    const p = ctx.player;
    const seenAttacker = !!p && p.alive() && p.id === hit.attackerId && distXZ(p.pos, this.pos) <= ARCHER_AI.hitRevealRange;
    // THROWN AT from farther off: she turns to the place it was let go from, not to where it struck her (she looked at her own feet, and a
    // bow of 40 m answered nobody). She learns that place, not where he is now; a hit that carries none is as it always was.
    // (nor does she turn at a fort with `shortBows`: it is played as it was)
    const from = p && p.id === hit.attackerId && !this.shortBow(ctx) ? (hit as MechanicsHitInfo).thrownFrom : undefined;
    const thrown = from && { x: from.x, y: from.y - (chestOf(p!).y - p!.pos.y), z: from.z }; // (it leaves his chest: his feet were below)
    this.becomeAlert(ctx, 'hit', seenAttacker ? p!.pos : (thrown ?? { x: hit.pos.x, y: this.pos.y, z: hit.pos.z }));
  }

  // ---------------------------------------------------------------- struck by a star, she moves (shared/starGuard.ts)
  /** A star lands on her now: in a draw or a jab from its first step to the end of its recovery (not in the cooldown between shots), reeling
   *  from a heavy hit, down, getting up, launched or in the air. An ordinary flinch is none of these, nor the hair's breadth it lifts her. */
  starBusy(): boolean | 'star' {
    if (this.shot === 'none' && this.react === 'stagger' && this.starReel) return 'star'; // (that star has had its whole effect: no further one lands)
    if (this.shot !== 'none' || (this.react !== 'none' && this.react !== 'hurt')) return true;
    return !this.grounded && Math.abs(this.pos.y - this.supportY) > MOVE.stepHeight; // (nor the few steps off the ground as she steps down on uneven ground)
  }
  /** WHERE SHE HAS NO ANSWER his stars do not kill her (the lead): she cannot walk to the thrower as a red does. Once a star has landed on her she is
   *  wary, and a further one only sparks if she has no line to where it was thrown from, or does not see him, until ARCHER_AI.star.wary s after she has
   *  lost him. (In a shot of hers, just cut, or thrown at from the sword's reach, she has her answer.) His opening
   *  from hiding lands. At a fort with `shortBows` every star from beyond her bow is such a one, the first too if she knows of him (his flies 40 m,
   *  hers 30; that goes when the fort gets its long bows). Free to move, she evades it as any other. */
  turnsStar(ctx: SimContext, star: StarThrow): boolean {
    const bow = this.bowAt(this.pos, yawToward(this.pos, star.from));
    const wary = ctx.time < this.waryUntil;
    const far = this.shortBow(ctx) && dist3(bow, star.from) > ARCHER_AI.fortFight.maxRange;
    const cut = ctx.time - this.starGuard.swordAt <= STAR.afterSword + 1e-6;
    const answers = this.shot !== 'none' || cut || star.near || (this.seen && ctx.physics.lineOfSight(bow, star.from, isOpenRail));
    if (!far && (answers || !wary || !this.starsNeedLine)) return false;
    if (this.aware === 'unaware' && !wary) return false;
    if (onStarGuard(this.starGuard, ctx.time) && !cut && !this.starBusy()) return false; // (evadesStar: she evades it)
    this.learnFromHit(ctx, star.hit);
    return true;
  }
  evadeStar(ctx: SimContext, star: StarThrow): StarEvasion | null {
    if (star.landed) {
      this.waryUntil = ctx.time + ARCHER_AI.star.wary;
      this.starMove = { from: star.from, fromYaw: star.fromYaw, near: star.near, by: ctx.time + STAR.react };
      return null;
    }
    // (no hit: it earns her no answer in a no-draw zone and no leave on another group's ground, answerHits / thrownAt; it only tells her where he threw from)
    this.learnFromHit(ctx, star.hit);
    this.flourish = 0;
    this.standT = 0;
    this.sitting = false;
    if (this.react === 'hurt') this.react = 'none'; // (thrown faster than a flinch lasts: she goes straight from it into the evasion)
    this.starMove = null;
    const e = this.evasion;
    if (e && e.kind === 'step' && !star.near && e.time - e.t >= ARCHER_AI.star.goesOn) return { kind: 'step', time: e.time - e.t };
    return this.beginEvasion(ctx, star, e ? e.waited : this.elig.eligibleAt >= ctx.time - ctx.dt - 1e-6);
  }
  private beginEvasion(ctx: SimContext, star: Pick<StarThrow, 'from' | 'fromYaw' | 'near'>, waited: boolean): StarEvasion {
    const A = ARCHER_AI.star;
    const held = !this.route && !this.anchorPending && distXZ(this.pos, this.post) <= ARCHER_AI.postRadius;
    const kept = this.keepsPost();
    const way = star.near ? null : this.starWay(ctx, star, held);
    // (a shorter way takes less time, at the same acceleration)
    const time = way ? Math.min(STAR.evade, Math.max(A.stepMin, STAR.evade * Math.sqrt(way.len / A.reach))) : A.duck;
    this.evasion = { kind: way ? 'step' : 'duck', t: 0, time, dir: way ? way.dir : { x: 0, y: 0, z: 0 }, len: way ? way.len : 0, from: star.from, held, kept, waited };
    return { kind: this.evasion.kind, time };
  }
  /** The best way out of the throw's line: across it before along it, away from him before toward him, behind cover if there is any, on in the
   *  direction she is going, near her post. Null: nowhere ARCHER_AI.star.min m of room. */
  private starWay(ctx: SimContext, star: Pick<StarThrow, 'from' | 'fromYaw'>, held: boolean): { dir: Vec3; len: number } | null {
    const A = ARCHER_AI.star;
    const away = star.fromYaw + Math.PI;
    const side = this.id % 2 ? 1 : -1; // (of two equal ways not always the same one)
    let best: { dir: Vec3; len: number } | null = null;
    let bestScore = -Infinity;
    for (let b = 0; b <= 180; b += A.bearingDeg)
      for (const s of b % 180 ? [side, -side] : [1]) {
        const dir = forwardFromYaw(away + deg(b * s));
        const len = this.starRoom(ctx, dir, A.reach, held);
        if (len < A.min) continue;
        const x = this.pos.x + dir.x * len;
        const z = this.pos.z + dir.z * len;
        const hidden = !ctx.physics.lineOfSight(star.from, { x, y: this.supportY + H * 0.6, z }, isOpenRail);
        const score = len * (0.25 + 0.75 * Math.sin(deg(b))) + 0.3 * Math.cos(deg(b)) + (hidden ? 0.5 : 0) + 0.06 * (dir.x * this.vel.x + dir.z * this.vel.z) - 0.05 * Math.hypot(x - this.post.x, z - this.post.z);
        if (score > bestScore + 1e-9) {
          bestScore = score;
          best = { dir, len };
        }
      }
    return best;
  }
  /** How far (≤ maxLen) she may step along `dir`: walkLen's surface, and stricter than a walk she chooses: no hop up and no step down a ledge,
   *  her leading edge over no drop, no water deeper than she may stand in, nobody's body, no battle's edge, and not out of her post's circle. */
  private starRoom(ctx: SimContext, dir: Vec3, maxLen: number, held: boolean): number {
    const phys = ctx.physics;
    const from = { x: this.pos.x, y: this.supportY, z: this.pos.z };
    const most = this.walkLen(phys, from, dir, maxLen);
    const st = ARCHER_AI.star.sample;
    let y = from.y;
    let ok = 0;
    for (let i = 1; i * st <= most + 1e-6; i++) {
      const x = from.x + dir.x * i * st;
      const z = from.z + dir.z * i * st;
      const g = groundTopY(phys, x, z, y + MOVE.stepHeight + 0.05);
      if (Math.abs(g - y) > MOVE.stepHeight || Math.abs(g - from.y) > ARCHER_AI.stepDown) break;
      if (g - phys.groundHeight(x + dir.x * R, z + dir.z * R, g + MOVE.stepHeight + 0.05).y > ARCHER_AI.stepDown) break;
      if (onCapAt(phys, x, g, z, R, H)) break;
      if (this.starBarred(ctx, { x: from.x + dir.x * ok, y, z: from.z + dir.z * ok }, x, z)) break; // (a brook may be narrower than a sample)
      if (held && Math.hypot(x - this.post.x, z - this.post.z) > ARCHER_AI.postRadius) break;
      y = g;
      ok = i * st;
    }
    for (const a of ctx.actors) {
      if (a === this || !a.alive() || passesThroughBodies(a)) continue;
      const b = a.bounds();
      if (b.max.y <= Math.min(from.y, y) || b.min.y >= Math.max(from.y, y) + H) continue;
      const dx = a.pos.x - from.x;
      const dz = a.pos.z - from.z;
      const along = dx * dir.x + dz * dir.z;
      const off = Math.abs(dx * dir.z - dz * dir.x);
      const apart = R + (b.max.x - b.min.x) / 2 + 0.05;
      if (along <= 0 || off >= apart) continue; // (behind her, or beside her way)
      ok = Math.min(ok, Math.max(0, along - Math.sqrt(apart * apart - off * off)));
    }
    return ok;
  }
  /** Does the way from `a` to x / z cross a battle's edge, or water deeper than she may stand in? Asked for the way ahead before she starts, and
   *  for every step she really makes (integrate): a battle can wake while she is under way, and what is left of a push carries her on. */
  private starBarred(ctx: SimContext, a: Vec3, x: number, z: number): boolean {
    const phys = ctx.physics;
    if ((this.steer.closed ?? closedGround(phys, this))?.(a, x, z)) return true;
    const l = Math.hypot(x - a.x, z - a.z);
    const n = Math.max(1, Math.ceil(l / ARCHER_AI.star.wetSample));
    for (let i = 1; i <= n; i++) {
      const px = a.x + ((x - a.x) * i) / n;
      const pz = a.z + ((z - a.z) * i) / n;
      if (tooDeep(phys, px, a.y, pz, WADES)) return true;
    }
    return false;
  }
  /** (every step of the way: what pushes or carries her off the line she judged does not take her off her surface) */
  private starFooting(phys: PhysicsWorld, e: Evasion, x: number, z: number): boolean {
    if (!this.footingOk(phys, x, z)) return false;
    if (e.held && Math.hypot(x - this.post.x, z - this.post.z) > ARCHER_AI.postRadius) return false;
    return !e.kept || this.onPostSurface(phys, { x, y: groundTopY(phys, x, z, this.supportY + MOVE.stepHeight + 0.05), z });
  }
  /** Does an evasion have this step? Then nothing else of hers does: no draw, no jab, no bid for a turn, no walk. */
  private evading(ctx: SimContext): boolean {
    const m = this.starMove;
    if (m) {
      // the move she owes since a star landed; held by something heavier than its flinch past STAR.react, she lets it be
      this.starMove = null;
      if (ctx.time <= m.by + 1e-9) {
        const how = this.beginEvasion(ctx, m, false);
        // (shown like an evasion, but it is none: `n` stands, no star was evaded. The captain, 605e4364: else the duck has no sign and the step looks like a walk)
        this.starGuard.last = { n: this.starGuard.n, kind: how.kind, fromYaw: m.fromYaw, at: ctx.time, time: how.time };
      }
    }
    const e = this.evasion;
    if (!e) return false;
    if (e.t >= e.time - 1e-9) {
      this.evasion = null; // over: this step is her own again, and where she goes from here is for her own rules
      this.nextPlan = 0;
      if (e.waited) this.elig.eligibleAt = ctx.time - ctx.dt; // (it was no lapse of hers: pressure.ts stampEligible)
      return false;
    }
    const t0 = e.t;
    e.t = Math.min(e.time, e.t + ctx.dt);
    this.role = e.kind === 'step' ? 'reposition' : 'hold';
    if (e.len > 0 && ctx.dt > 0) {
      // from rest to rest: a half wave of speed, within her own acceleration
      const d = (e.len * (Math.cos((Math.PI * t0) / e.time) - Math.cos((Math.PI * e.t) / e.time))) / 2;
      if (this.starFooting(ctx.physics, e, this.pos.x + e.dir.x * d, this.pos.z + e.dir.z * d)) this.wish = { x: (e.dir.x * d) / ctx.dt, z: (e.dir.z * d) / ctx.dt };
      else e.len = 0; // (the end of her room: she stands the rest of it)
    }
    // (she faces where the star came from: at a fort with `shortBows` the last she knows is the place where it struck her, and from a step aside of it
    // she looked back at that, past him)
    this.wantYaw = yawToward(this.pos, this.seen && this.lastKnown ? this.lastKnown : e.from);
    return true;
  }
  /** FORT VOLLEY (settleVolley): evading a star, she does not bid and yet keeps her place in the fort's queue. */
  evadesNow(): boolean {
    return this.evasion !== null && this.alive();
  }
  /** Her death, `retire`, a reset, his respawn: nothing of it is left. */
  private clearStars(): void {
    clearStarGuard(this.starGuard);
    this.waryUntil = -Infinity;
    this.evasion = null;
    this.starMove = null;
  }

  private die(ctx: SimContext, silent: boolean): void {
    const flying = this.arrowProj;
    this.releaseSquad();
    this.arrowProj = flying;
    this.dead = true;
    this.assassinated = silent;
    this.shoutIn = null;
    this.react = 'none';
    this.clearStars();
    for (const u of this.unlisten ?? []) u();
    this.unlisten = null;
    void ctx;
  }

  // ---------------------------------------------------------------- update
  update(ctx: SimContext): void {
    const actBat = battleOf(ctx.level, this.groupId);
    const hasActs = !!actBat?.acts?.length && !!actBat.ground;
    this.actArrived = hasActs && !this.dead && !this.retired && arrivedInAct(ctx.physics, this);
    let wasOnAct = false;
    if (this.actArrived && actBat) {
      this.actGroundChecks++;
      wasOnAct = inArena(ctx.physics, this, this.pos.x, this.pos.z, this.pos.y);
      if (wasOnAct) this.actWasInside = true;
      this.actGroundBat = this.actWasInside ? actBat : undefined;
    } else {
      this.actWasInside = false;
      this.actGroundBat = actBat?.ground && onActiveGround(ctx.physics, actBat, this.pos.x, this.pos.z, this.pos.y) ? actBat : undefined;
    }
    const bound = !this.retired && this.bound(ctx);
    if (this.retired || (!bound && !this.guardBox)) return this.step(ctx);
    const from = { ...this.pos };
    this.steer.closed ??= this.closedFor(ctx);
    this.keeps = bound && !this.dead && standsBy(ctx.physics, this);
    this.step(ctx);
    if (this.admission !== 'admitted') return;
    if (!this.yardBat && battleOf(ctx.level, this.groupId)?.yard) this.yardBat = true;
    if (!this.roomBat && battleOf(ctx.level, this.groupId)?.room) this.roomBat = true;
    if (!this.deckChecked && this.placed && this.grounded && (this.yardBat || this.roomBat)) {
      this.deckChecked = true;
      if (this.isRaisedDeck(ctx.physics)) this.deckY = this.pos.y;
    }
    keepOnSide(ctx, this.steer.closed, from, this, R, H); // (the edge stops whatever moved her, as a wall does)
    if (this.deckY !== null && Math.abs(this.pos.y - this.deckY) > DRILL_DECK_DY) {
      if (!this.grounded || Math.abs(from.y - this.deckY) > DRILL_DECK_DY) {
        // Knocked off the deck by a blow / charged circle: release the deck lock once she lands on the floor so she fights normally there.
        if (this.grounded && Math.abs(this.pos.y - this.deckY) > 1.0) this.deckY = null;
      } else {
        // Voluntary step onto a ramp/stair: stop cleanly at the deck's edge without stepping down.
        this.pos.x = from.x; this.pos.y = from.y; this.pos.z = from.z;
        this.vel.x = 0; this.vel.z = 0;
      }
    }
    if (this.actArrived && wasOnAct) {
      this.actGroundChecks++;
      if (!inArena(ctx.physics, this, this.pos.x, this.pos.z, this.pos.y)) {
        keepOnSide(ctx, (_f, x, z) => {
          this.actGroundChecks++;
          return !inArena(ctx.physics, this, x, z, this.pos.y);
        }, from, this, R, H);
        this.retreatGroundRefused++;
      }
    }
    if (!bound) return; // (a box in the field: its border, and no more of a battle's rules)
    if (this.evasion || this.starMove) this.squad?.turn?.keep(this.id, ctx.time); // (a star costs her no place in the queue)
    this.settleTurn(ctx);
  }

  // ---------------------------------------------------------------- in a battle (shared/battle.ts, shared/turn.ts)
  /** Do the battles' rules bind her? A MEMBER of any battle, also of one without a ground, and one whose class keeps to the edges. */
  private bound(ctx: SimContext): boolean {
    return !!ctx.level.battles && (!!battleOf(ctx.level, this.groupId) || keepsToEdge(ctx.physics, this));
  }
  /** Does an edge that binds her lie between her and him, or does her battle sleep? */
  private edge(ctx: SimContext, him: { id: number; pos: Vec3 } | null): boolean {
    return this.bound(ctx) && edgeBetween(ctx, this, him);
  }
  /** Where no step of hers may lead: over a battle's edge that binds her, nor, in a battle or not, out of her own box. One outside may walk back in. */
  private closedFor(ctx: SimContext): ((from: Vec3, x: number, z: number) => boolean) | undefined {
    const shut = this.bound(ctx) ? closedGround(ctx.physics, this) : undefined;
    if (!this.guardBox) return shut;
    const own = [this.guardBox];
    return (from, x, z) => !!shut?.(from, x, z) || (!inBoxes(own, x, z) && inBoxes(own, from.x, from.z));
  }
  /** Is she off her own ground (her box, else her battle's while it holds her)? Then that ground, else null. */
  private offGround(ctx: SimContext): readonly Box3[] | null {
    if (!this.guardBox && !battleOf(ctx.level, this.groupId)) return null;
    const own = this.guardBox ? [this.guardBox] : heldGround(ctx.physics, this);
    return own && !inBoxes(own, this.pos.x, this.pos.z) ? own : null;
  }
  /** Nothing of hers begins: she stands by, the edge lies between them (or the battle sleeps), or she is off her ground. */
  private silent(ctx: SimContext): boolean {
    if (this.actArrived && this.actWasInside) {
      this.actGroundChecks++;
      if (!inArena(ctx.physics, this, this.pos.x, this.pos.z, this.pos.y)) return true;
    }
    if (this.offGround(ctx) !== null) return true;
    if (!this.bound(ctx)) return false;
    return standsBy(ctx.physics, this) || this.edge(ctx, ctx.player) || wrongSide(ctx.physics, this, this.pos.x, this.pos.z);
  }
  /** True once a battle archer inside `battleSilent` (6 m) has not gained distance for `battleAtBay` (2 s). */
  private battleAtBay(): boolean {
    return this.battleCornerT >= ARCHER_AI.battleAtBay - 1e-9;
  }
  /** A member of a battle begins no draw at one this near — lifted once she turns at bay after 2 s without gaining distance. */
  private tooNear(ctx: SimContext): boolean {
    return !!ctx.player && !!battleOf(ctx.level, this.groupId) && dist3(this.pos, ctx.player.pos) <= ARCHER_AI.battleSilent && !this.battleAtBay();
  }
  /** Nearest standable spot inside `this.guardBox` from which `lineOfSight(bow, chest, isOpenRail)` is clear, or null. */
  private boxLineSpot(ctx: SimContext, P: Vec3): Vec3 | null {
    const gb = this.guardBox;
    if (!gb) return null;
    const chest = this.chestAt(P);
    const phys = ctx.physics;
    const pad = BODY_SIZE.ninja.radius + 0.05;
    const R = BODY_SIZE.ninja.radius, H = BODY_SIZE.ninja.height;
    let best: Vec3 | null = null, bestD = Infinity;
    for (let x = gb.min.x + pad; x <= gb.max.x - pad + 1e-6; x += 0.4) {
      for (let z = gb.min.z + pad; z <= gb.max.z - pad + 1e-6; z += 0.4) {
        const g = phys.groundHeight(x, z, this.pos.y + 0.6);
        if (Math.abs(g.y - this.pos.y) > 0.35 || phys.waterAt(x, z)) continue;
        const c = { x, y: g.y, z };
        if (!phys.isFree({ min: { x: x - R, y: g.y + 0.05, z: z - R }, max: { x: x + R, y: g.y + H, z: z + R } })) continue;
        const bow = this.bowAt(c, yawToward(c, P));
        if (!phys.lineOfSight(bow, chest, isOpenRail)) continue;
        const dd = distXZ(this.pos, c);
        if (dd < bestD) { bestD = dd; best = c; }
      }
    }
    return best;
  }
  // ---------------------------------------------------------------- leaning over her cover (at bay in a battle only)
  /** Is `P` inside any of the battle's standBy boxes (stair, landing, hang — "on the climb" vs meadow without a level edit)? */
  private inStandByClimb(bat: NonNullable<ReturnType<typeof battleOf>>, P: Vec3): boolean {
    const sb = bat.standBy;
    if (!sb) return false;
    const hit = (b: Box3) =>
      P.x >= b.min.x && P.x <= b.max.x && P.z >= b.min.z && P.z <= b.max.z && P.y >= b.min.y - 0.3 && P.y <= b.max.y + 0.5;
    for (const s of sb) {
      if (s.on?.some(hit) || s.handsOn?.some(hit)) return true;
    }
    return false;
  }
  /** Does the rule hold at all: in a battle, he is under her floor, and either at bay (< 6 m) or within reach under aggression.leanAtDistance? */
  private leanScope(ctx: SimContext, P: Vec3): boolean {
    if (P.y >= this.pos.y - ARCHER_AI.lean.below) return false;
    const bat = battleOf(ctx.level, this.groupId);
    if (!bat) return false;
    if (this.battleAtBay()) return true;
    if (!ARCHER_AI.aggression.leanAtDistance) return false;
    if (ARCHER_AI.aggression.leanOptOutGroups.has(bat.groupId)) return false;
    if (!ARCHER_AI.aggression.leanOnClimb && this.inStandByClimb(bat, P)) return false;
    return dist3(this.pos, P) <= this.reachNow(ctx);
  }
  /** Where her bow would be if she leaned over her cover at him now; null: the rule does not hold, she has a line standing upright, or there is no such cover. */
  private leanNow(ctx: SimContext, P: Vec3): Vec3 | null {
    if (!this.leanScope(ctx, P)) return null;
    if (ctx.physics.lineOfSight(this.bowAt(this.pos, yawToward(this.pos, P)), this.chestAt(P), isOpenRail)) return null;
    return this.leanBowAt(ctx, this.pos, P);
  }
  /**
   * The bow of one standing at `feet` who leans at `P` over a hip-high cover between them: just outside its outer face and over its top. Null: no such
   * cover within ARCHER_AI.lean.near, he is not beyond it, something stands over it, or the arrow has no free way from there to his chest.
   */
  private leanBowAt(ctx: SimContext, feet: Vec3, P: Vec3): Vec3 | null {
    const A = ARCHER_AI.lean, phys = ctx.physics;
    const d = distXZ(feet, P);
    if (d < 1e-6) return null;
    const f = { x: (P.x - feet.x) / d, z: (P.z - feet.z) / d };
    const ex = feet.x + f.x * A.near, ez = feet.z + f.z * A.near;
    const chest = this.chestAt(P);
    const near = phys.querySolids({
      min: { x: Math.min(feet.x, ex) - 0.01, y: feet.y + 0.05, z: Math.min(feet.z, ez) - 0.01 },
      max: { x: Math.max(feet.x, ex) + 0.01, y: feet.y + A.high, z: Math.max(feet.z, ez) + 0.01 },
    });
    for (const s of near) {
      const top = s.box.max.y - feet.y;
      if (top < A.low - 1e-6 || top > A.high + 1e-6 || s.shape === 'cylinder' || isOpenRail(s)) continue;
      const span = crossXZ(s.box, feet, f);
      if (!span || span.from < 0 || span.from > A.near + 1e-6 || span.to >= d || span.to + A.out > A.reach) continue;
      const bow = { x: feet.x + f.x * (span.to + A.out), y: s.box.max.y + A.over, z: feet.z + f.z * (span.to + A.out) };
      // (her way over it: nothing stands on the cover there)
      if (!phys.lineOfSight({ x: feet.x, y: bow.y, z: feet.z }, bow, isOpenRail)) continue;
      const len = dist3(bow, chest), k = len > 1 ? 1 / len : 1;
      const metre = { x: bow.x + (chest.x - bow.x) * k, y: bow.y + (chest.y - bow.y) * k, z: bow.z + (chest.z - bow.z) * k };
      if (phys.raycast(bow, metre, isOpenRail) || !phys.lineOfSight(bow, chest, isOpenRail)) continue;
      const shot = solveShot(bow, chest, this.arrowParams());
      if (shot.reachable && flightClear(phys, bow, shot.vel, shot.flight, 0, this.arrowParams())) {
        if (feet === this.pos) {
          const sx = s.box.max.x - s.box.min.x, sz = s.box.max.z - s.box.min.z;
          this.leanYaw = sx < sz ? Math.atan2(f.x >= 0 ? 1 : -1, 0) : Math.atan2(0, f.z >= 0 ? 1 : -1);
        }
        return bow;
      }
    }
    return null;
  }
  /** The free spot in her box, on her floor, nearest to him from which she can lean over her cover at him; null: none. */
  private leanSpotInBox(ctx: SimContext, P: Vec3): Vec3 | null {
    const gb = this.guardBox;
    if (!gb || !this.leanScope(ctx, P)) return null;
    const phys = ctx.physics, pad = R + 0.05;
    // (every 0.4 m, and the far edge itself: there she stands against the cover)
    const along = (lo: number, hi: number): number[] => {
      const out: number[] = [];
      for (let v = lo + pad; v < hi - pad - 1e-6; v += 0.4) out.push(v);
      if (hi - pad >= lo + pad) out.push(hi - pad);
      return out;
    };
    const zs = along(gb.min.z, gb.max.z);
    let best: Vec3 | null = null, bestD = Infinity;
    for (const x of along(gb.min.x, gb.max.x)) for (const z of zs) {
      const dd = distXZ({ x, y: 0, z }, P);
      if (dd >= bestD) continue;
      const g = phys.groundHeight(x, z, this.pos.y + 0.6);
      if (Math.abs(g.y - this.pos.y) > 0.35 || phys.waterAt(x, z)) continue;
      const c = { x, y: g.y, z };
      if (!phys.isFree({ min: { x: x - R, y: g.y + 0.05, z: z - R }, max: { x: x + R, y: g.y + H, z: z + R } })) continue;
      if (!this.leanBowAt(ctx, c, P)) continue;
      bestD = dd;
      best = c;
    }
    return best;
  }
  /** At bay: a step to a spot in her box, along one side of it if the straight way is shut. */
  private stepInBox(ctx: SimContext, spot: Vec3, speed: number): void {
    this.role = 'reposition';
    if (this.moveTo(ctx, spot, speed, 0.15, true, true) !== 'blocked') return;
    const c1 = { x: this.pos.x, y: spot.y, z: spot.z };
    const c2 = { x: spot.x, y: spot.y, z: this.pos.z };
    if (distXZ(this.pos, c1) > 0.2 && this.moveTo(ctx, c1, speed, 0.15, true, true) !== 'blocked') return;
    if (distXZ(this.pos, c2) > 0.2) this.moveTo(ctx, c2, speed, 0.15, true, true);
  }
  /** What she sees over her cover, leaning or about to (null: neither). Under it he is out of an upright archer's sight, and she shoots only at whom she sees. */
  private leanSight(ctx: SimContext, p: Actor, vision: Parameters<typeof canSee>[3]): Sighting | null {
    if (this.aware !== 'alert' || (!this.leanBow && (this.shot !== 'none' || this.cooldown > 0 || !this.leanScope(ctx, p.pos)))) return null;
    if (this.shot !== 'draw' && this.edge(ctx, p)) return null;
    let bow = this.leanBow;
    if (!bow) {
      const P = this.perceivedTarget(ctx);
      bow = P && this.leanNow(ctx, P);
    }
    if (!bow) return null;
    const eyes = { pos: { x: bow.x, y: bow.y - vision.eyeHeight, z: bow.z }, yaw: this.yaw };
    return canSee(ctx, eyes, p, { ...vision, halfAngleDeg: ARCHER_AI.lean.look, downDeg: 90 }, isOpenRail);
  }
  /** The bow of the draw under way: over her cover if she leans (kept where it was when he has left the place she can reach from there), else upright. */
  private drawBow(ctx: SimContext, P: Vec3): Vec3 {
    if (!this.leanBow) return this.bowAt(this.pos, yawToward(this.pos, P));
    this.leanBow = this.leanBowAt(ctx, this.pos, P) ?? this.leanBow;
    return { ...this.leanBow };
  }
  /** The pose's pitch follows the aim. */
  private leanTo(dir: Vec3): void {
    
  }
  /** One warning at a time: may hers begin now? The last check before one. */
  private myTurn(ctx: SimContext, warning: number): boolean {
    const t = this.squad?.turn;
    return !t || t.ask(this.id, ctx.time, false, warning);
  }
  /** Her warning begins, and its hit is over at most `secs` from now. */
  private beginTurn(ctx: SimContext, secs: number): void {
    this.turnArrow = null;
    this.squad?.turn?.begin(this.id, ctx.time, ctx.time + secs + 0.1);
  }
  /** THE ONE PLACE WHERE HER TURN ENDS, whatever ended the attack: no draw and no jab under way, and her arrow has struck something or is spent (one that
   *  has flown past him still counts, and so does a dead archer's). (`retire` has no such step: it drops the turn itself.) */
  private settleTurn(ctx: SimContext): void {
    const q = this.turnArrow;
    if (q && q.alive() && !q.view().stuck) return;
    this.turnArrow = null;
    const t = this.squad?.turn;
    if (!t || !t.holds(this.id) || !this.ownsId() || this.shot === 'draw' || this.shot === 'jab' || this.shot === 'jabStrike') return;
    t.end(this.id, ctx.time);
  }
  /** Her battle falls asleep (enemies/battle.ts): an open warning is over at once, no arrow leaves, its reservations and the turn are free. An arrow in
   *  the air still lands, and the turn is hers until then. */
  callOff(ctx: SimContext): void {
    if (this.shot === 'draw' || this.shot === 'jab') this.abortShot('lost');
    this.settleTurn(ctx);
  }
  /** OFF HER GROUND all the same (set or pushed there): straight back in on her own feet, before anything else. */
  private comeIn(ctx: SimContext): boolean {
    const ground = this.steer.closed ? this.offGround(ctx) : null;
    if (!ground) return false;
    let goal: Vec3 | null = null;
    for (const b of ground) {
      const mx = Math.min(0.3, (b.max.x - b.min.x) / 2), mz = Math.min(0.3, (b.max.z - b.min.z) / 2);
      const q = { x: clamp(this.pos.x, b.min.x + mx, b.max.x - mx), y: this.pos.y, z: clamp(this.pos.z, b.min.z + mz, b.max.z - mz) };
      if (!goal || distXZ(q, this.pos) < distXZ(goal, this.pos)) goal = q;
    }
    if (!goal) return false;
    this.flourish = this.standT = 0;
    this.sitting = this.fleeing = false;
    this.goal = this.retreatTo = this.relocate = null;
    this.nextPlan = 0;
    if (this.aware === 'unaware' && !this.route && !this.returning) this.startReturn(); // (once inside she walks on to her post)
    this.role = 'return';
    if (this.moveTo(ctx, goal, ARCHER.chaseSpeed * this.variance.speed, 0.1) === 'blocked') this.steer.resetEpisode();
    return true;
  }
  /** She stands by: at her post, her eyes on him, nothing begun. */
  private keepPost(ctx: SimContext): void {
    this.role = 'hold';
    if (distXZ(this.pos, this.post) > 0.4) this.moveTo(ctx, this.post, NINJA.patrolSpeed * this.variance.speed, 0.3, false);
    const P = this.perceivedTarget(ctx);
    if (P) this.wantYaw = yawToward(this.pos, P);
  }

  /** FORT VOLLEY: a post's part in it at the start of its step (a lookout's in her sleep too: watchAsleep). */
  private fortStep(ctx: SimContext, fid: number): void {
    const v = volleyOf(ctx.physics, fid);
    v.members.add(this);
    if (v.now !== ctx.time) {
      // the fort's first update this step: a fresh set of bids; where the player last stood
      v.now = ctx.time;
      v.bids = [];
      v.ctx = ctx;
      const pl = ctx.player;
      if (pl && pl.alive()) {
        const pv = pl.view();
        if (pv.grounded || SUPPORTED.has(pv.anim) || v.supportY === null) v.supportY = pl.pos.y;
      }
    }
    v.stamp.set(this.id, ctx.time);
    if (v.bus !== ctx.events) {
      // the fort listens to its boss's engagement edges on the bus (heard even when no post of it updates)
      v.bus = ctx.events;
      const pl = ctx.player;
      ctx.events.on('bossEngaged', (e) => {
        if (e.fortId === fid && !v.engaged) volleyEngaged(v, pl);
      });
      ctx.events.on('bossDisengaged', (e) => {
        if (e.fortId === fid && v.engaged) volleyCleared(v);
      });
    }
    // a post behind the fort's engagement serial (culled, asleep or spawned when he engaged) takes the alert with the
    // engagement's SNAPSHOT on its first update
    if (v.engaged) this.fortAlert(ctx, v.engageId, v.snapshot);
  }

  private step(ctx: SimContext): void {
    if (this.retired || !this.admit(ctx)) return;
    this.lastCtx = ctx;
    const dt = ctx.dt;
    if (!this.placed) {
      this.placed = true;
      placeOnGround(ctx.physics, this.pos, R);
      this.supportY = this.pos.y;
      this.phys = ctx.physics;
    }
    if (this.fortId !== undefined) this.fortStep(ctx, this.fortId);
    if (!this.squad) {
      this.squad = squadFor(ctx.physics, this.groupId);
      this.book = shotBookFor(this.squad);
    }
    this.squad.join(this);
    if (this.aware !== 'unaware' && ctx.time < this.waryUntil) this.waryUntil = ctx.time + ARCHER_AI.star.wary; // (it runs from when she has lost him)
    this.health.tick(dt);
    this.steer.clearOutputs();
    this.steer.tick(dt);
    this.wish = { x: 0, z: 0 };

    if (this.landing && this.landing.to < ctx.time) {
      this.arrowTo = this.landing.to;
      if (this.landing.key === 'arrow') this.book?.cancel(this.id);
      this.unland(); // its arrow can no longer touch anyone
    }
    if (this.arrowProj && !this.arrowProj.alive()) {
      this.arrowProj = null; // expired in flight
      this.book?.cancel(this.id);
    }
    if (this.dead) {
      this.deadTime += dt;
      // a finished archer holds its pose where it was struck (no fall, no drift) for REWARD.finisher.duration, then drops
      if (!this.finished || this.deadTime >= REWARD.finisher.duration) this.integrate(ctx);
      this.updateAnim(dt);
      return;
    }
    this.flourish = Math.max(0, this.flourish - dt);
    this.standT = Math.max(0, this.standT - dt);
    if (this.shot === 'none') this.cooldown = Math.max(0, this.cooldown - dt);
    this.expireDistraction(ctx); // FIRST: a dwell that ends this step arms its immunity before any noise is processed
    this.perceive(ctx);
    if (this.distraction) {
      // a player's shuriken striking a solid nearby: unaware / suspicious guards react to the sound
      if (this.aware === 'unaware' || this.aware === 'suspicious') this.becomeSuspicious(ctx, this.distraction, 'noise', true);
      this.distraction = null;
    }
    // the group shout waits while it is knocked down (a killed archer never shouts: die() clears it)
    if (this.shoutIn !== null && this.react !== 'down' && this.react !== 'getUp' && this.react !== 'launched') {
      this.shoutIn -= dt;
      if (this.shoutIn <= 0) this.shout(ctx);
    }

    this.downImmune = Math.max(0, this.downImmune - dt);
    if (this.react === 'launched') {
      // in the air until it lands, then it gets up
      this.reactT += dt;
      if (this.grounded && this.reactT > 0.1) {
        this.react = 'getUp';
        this.reactT = 0;
      }
    } else if (this.react !== 'none') {
      this.reactT += dt;
      if (this.reactT >= this.reactLength() - 1e-9) {
        if (this.react === 'down') {
          this.react = 'getUp';
          this.reactT = 0;
        } else {
          if (this.react === 'getUp') this.downImmune = KNOCKDOWN.immunity;
          this.launchedLanding = false;
          this.react = 'none';
        }
      }
    } else if (this.shot === 'draw' && this.fortDrawDisowned(ctx)) this.abortShot('volley'); // (no longer the fort's: before the hold)
    else if (this.shot === 'draw' && this.bossHolds(ctx)) this.abortShot('hold');
    else if (this.shot === 'draw' && !this.drawIsAnswer && ctx.player && this.inNoDrawZone(ctx, ctx.player.pos)) this.abortShot('zone'); // he stepped into a no-draw zone: called off, never loosed late
    else if (this.shot === 'draw' && ctx.player && this.farFight(ctx, dist3(this.bowAt(this.pos, this.yaw), this.chestAt(ctx.player.pos)))) this.abortShot('zone'); // he ran into another group's fight, far off: the same (their bare ground does not do it: a free switch)
    else if (this.shot === 'draw' && this.inBossDuel(ctx)) this.abortShot('duel');
    else if (this.shot !== 'none') this.runShot(ctx);
    else if (this.evading(ctx)) {
      // a star: out of its line or under it, and nothing else meanwhile
    } else if (this.comeIn(ctx)) {
      // off her battle's ground, or out of her box: back in, and nothing else meanwhile
    } else if (this.keeps && this.aware !== 'unaware') {
      this.keepPost(ctx);
    } else if (this.standT > 0) {
      // standing up from 'sit': rooted
    } else if (this.flourish > 0) {
      if (this.lastKnown) this.wantYaw = yawToward(this.pos, this.lastKnown);
    } else {
      let outsideHandled = false;
      if (this.actArrived && this.actWasInside && !this.keeps) {
        this.actGroundChecks++;
        if (!inArena(ctx.physics, this, this.pos.x, this.pos.z, this.pos.y)) {
          outsideHandled = true; // Even a blocked return may not fall through to an attack.
          this.actNearestCalls++;
          const back = nearestInArena(ctx.physics, this, this.pos);
          if (back) {
            this.role = 'reposition';
            this.returningToAct = true;
            this.moveTo(ctx, back, ARCHER.chaseSpeed, 0.4);
            this.returningToAct = false;
          }
        }
      }
      if (!outsideHandled) switch (this.aware) {
        case 'unaware':
          this.behaveUnaware(ctx);
          break;
        case 'suspicious':
          this.investigate(ctx);
          break;
        case 'alert':
          this.combat(ctx);
          break;
        case 'searching':
          this.search(ctx);
          break;
      }
    }
    this.integrate(ctx);
    this.updateAnim(dt);
  }

  /** The sim asks every actor after its actor loop; an archer never leaves by it. A fort archer uses the call — the
   *  first of its fort each step, after EVERY actor has updated — to settle the fort's volley (settleVolley). */
  gone(): boolean {
    if (this.fortId !== undefined && this.phys) settleVolley(volleyOf(this.phys, this.fortId));
    return false;
  }

  private perceive(ctx: SimContext): void {
    const dt = ctx.dt;
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    this.seen = false;
    this.heard = false;
    this.playerId = p ? p.id : null;
    if (!p) {
      this.sinceSeen += dt;
      if (this.shot !== 'none') this.abortShot('lost');
      if (this.aware !== 'alert') this.meter = Math.max(0, this.meter - NINJA.detectDrain * dt);
      if (this.aware === 'alert' && this.sinceSeen >= NINJA.trackGrace + NINJA.loseSightTime) this.becomeSearching(ctx);
      this.outpostAlarm(ctx);
      return;
    }
    // A RESPAWN IS KNOWN FROM WHAT HAPPENED, not from how far he moved: his respawn (the `playerRespawn` event: this
    // .respawned) or a hazard return (his `hazardReturns` count went up); the distance test only for a player that
    // publishes neither (a test stub)
    const hr = (p as { hazardReturns?: number }).hazardReturns;
    const returned = hr !== undefined && this.prevHazardReturns !== null && hr !== this.prevHazardReturns;
    const jumped = hr === undefined && !!this.prevPlayerPos && dist3(this.prevPlayerPos, p.pos) > ARCHER_AI.respawnJump;
    this.prevHazardReturns = hr ?? null;
    this.watchRoll(p); // (before anything of this step is taken in)
    const onHold = HOLD_ANIMS.has(p.view().anim);
    if (this.wasOnHold && !onHold) this.leftHoldAt = ctx.time;
    this.wasOnHold = onHold;
    this.prevPlayerPos = { ...p.pos };
    // a hazard return is a respawn for everything of the archer's: its arrow loosed before it is cut (as on his death and
    // a shrine resume — the respawn event's stand-down does that) and the arrow's landing reservation cleared
    if (returned) {
      this.cutArrowInFlight();
      const wary = this.waryUntil;
      this.clearStars();
      this.waryUntil = wary; // (but a dip in the water does not make her forget that he throws: only his death does. Sol)
    }
    if (this.respawned || returned || jumped) {
      this.respawned = false;
      if (this.aware === 'alert') this.becomeSearching(ctx);
      else this.abortShot('lost');
    }
    const alertish = this.aware === 'alert' || this.aware === 'searching';
    const mul = this.sitting ? ARCHER_AI.sitSenseMul : 1;
    const vision = {
      range: (alertish ? this.sightNow(ctx) : NINJA.visionRange) * mul,
      halfAngleDeg: this.sitting ? ARCHER_AI.sitHalfAngleDeg : NINJA.visionHalfAngleDeg,
      upDeg: NINJA.visionUpDeg,
      downDeg: ARCHER.visionDownDeg,
      eyeHeight: this.sitting ? ARCHER_AI.sitEyeHeight : NINJA.eyeHeight,
    };
    // (ONE WARNED OF FINISHES: he has stepped over the battle's edge under her draw, and until it is loosed she sees him as if there were none.
    //  The shared rule knows an enemy by its group; a bare place and yaw belongs to no battle)
    const eyes: { pos: Vec3; yaw: number } = this.shot === 'draw' && this.edge(ctx, p) ? { pos: this.pos, yaw: this.yaw } : this;
    let s: Sighting = canSee(ctx, eyes, p, vision, isOpenRail);
    // lookout: a player ON a route this post covers is seen from further (the archer watches that route)
    this.onRoute = !alertish && !this.sitting && this.watch.some((w) => Math.hypot(p.pos.x - w.x, p.pos.z - w.z) <= this.lookout.watchRadius);
    if (!s.seen && this.onRoute) {
      const far = canSee(ctx, this, p, { ...vision, range: this.lookout.watchRange }, isOpenRail);
      if (far.seen) s = far;
    }
    this.onRoute = this.onRoute && s.seen;
    this.heard = (this.sitting ? hearsWithin(this.pos, p, mul) : canHear(this.pos, p)) && !this.edge(ctx, p);
    if (!s.seen) {
      const over = this.leanSight(ctx, p, vision);
      if (over?.seen) s = over;
    }
    if (s.seen) {
      this.seen = true;
      if (this.rearInquiry) this.rearInquiry = 'seen';
      if (this.startleT > 0) { this.startleT = 0; this.stim = { ...p.pos }; this.wantYaw = yawToward(this.pos, p.pos); }
      this.meter = Math.min(1, this.meter + detectionRate(s, p, NINJA) * dt);
      this.sinceSeen = 0;
      this.know(p.pos, p.vel, ctx.time);
      // a climber's steady vertical motion is perceived and led too (a jumper's ballistic arc is not)
      const an = p.view().anim;
      if (an === 'climb' || an === 'wallRunUp') this.lastKnownVel.y = p.vel.y;
      // a body thrown by a hit is not going anywhere on purpose: no lead on knockback
      if (an === 'hurt' || an === 'stagger') this.lastKnownVel = { x: 0, y: 0, z: 0 };
      const b = p.bounds();
      this.chestOffset = (b.max.y - b.min.y) * 0.6;
      if (this.aware === 'alert' && eyes === this) this.squad?.share(p.pos, ctx.time, 3);
      this.othersFight(ctx, p); // (she watches it go on, whether or not she could shoot just now)
    } else {
      this.sinceSeen += dt;
      if (this.aware !== 'alert') this.meter = Math.max(0, this.meter - NINJA.detectDrain * dt);
    }
    switch (this.aware) {
      case 'unaware':
      case 'suspicious':
        if (this.meter >= 1) this.becomeAlert(ctx, 'sight', p.pos, p.vel);
        else if (s.seen && this.meter >= NINJA.suspiciousAt) this.becomeSuspicious(ctx, p.pos, 'sight');
        else if (this.heard) this.becomeSuspicious(ctx, p.pos, 'noise', false, this.aware === 'unaware' && !s.seen && inRearArc(this, p));
        break;
      case 'alert':
        if (!s.seen && this.heard) {
          this.know(p.pos, null, ctx.time);
          this.squad?.share(p.pos, ctx.time, 2);
        }
        if (this.sinceSeen >= NINJA.trackGrace + NINJA.loseSightTime && this.shot === 'none' && !this.harried()) this.becomeSearching(ctx);
        break;
      case 'searching':
        if (s.seen) this.becomeAlert(ctx, 'sight', p.pos, p.vel);
        else if (this.heard) {
          this.know(p.pos, null, ctx.time);
          this.searchT = 0;
          this.arrived = false;
        }
        break;
    }
    this.outpostAlarm(ctx);
  }

  /** THE OUTPOST's ALARM: not yet alert, she sees a man of her own group fighting (alert, living, a clear line from her eye to his, within her
   *  bow's reach), farther off than a shout carries. After outpostCallDelay s of it without a break she is alert too. No other group's fight does
   *  it, nor one who only searches; and she does not pass it on by a shout ('group'). */
  private outpostAlarm(ctx: SimContext): void {
    let held: Map<number, number> | null = null;
    if (this.aware === 'unaware' || this.aware === 'suspicious') {
      const eye = { x: this.pos.x, y: this.pos.y + (this.sitting ? ARCHER_AI.sitEyeHeight : NINJA.eyeHeight), z: this.pos.z };
      for (const m of ctx.actors) {
        if (m === this || !isEnemyActor(m) || m.groupId !== this.groupId || !m.alive() || m.awareness() !== 'alert') continue;
        const his = { x: m.pos.x, y: m.bounds().max.y - 0.15, z: m.pos.z };
        if (dist3(eye, his) > Math.min(ARCHER_AI.outpostAlertRange, this.bowReach(ctx)) || !ctx.physics.lineOfSight(eye, his, isOpenRail)) continue;
        const before = this.outpostCall.get(m.id);
        const t = before === undefined ? 0 : before + ctx.dt; // (from 0 on the first step: never less than the whole delay)
        if (t >= ARCHER_AI.outpostCallDelay - 1e-9) {
          held = null;
          this.becomeAlert(ctx, 'group', ctx.player?.alive() ? ctx.player.pos : m.pos);
          break;
        }
        (held ??= new Map()).set(m.id, t);
      }
    }
    if (held) this.outpostCall = held; // (whoever is not in it has broken off: his time starts afresh)
    else if (this.outpostCall.size) this.outpostCall.clear();
  }

  /**
   * A ROLL he begins while she draws at him (the last one begun counts), known as the heavy knows it: his view's anim turns
   * to 'dodge'. The ground roll only: an air dash and a Phase step are none. Watched on every step, so that one begun before
   * the draw is not taken for one begun in it. (Seen: no draw outlives sightLossAbort without sight of him.)
   */
  private watchRoll(p: Actor): void {
    const rolling = p.view().anim === 'dodge';
    const begun = rolling && !this.wasRolling;
    this.wasRolling = rolling;
    if (!begun || !this.rollBreaksLead || this.shot !== 'draw' || p.id !== this.slotTo || !this.prevPlayerPos) return;
    // (where he stood a step ago, he began it; her chestOffset and his speed are still those from before he ducked into it)
    const v = p.vel;
    const sp = Math.hypot(v.x, v.z) || 1;
    this.roll = { feet: { ...this.prevPlayerPos }, at: this.chestAt(this.prevPlayerPos), dir: { x: v.x / sp, y: 0, z: v.z / sp }, came: { x: this.lastKnownVel.x, z: this.lastKnownVel.z }, t: this.shotT, taken: false };
  }

  /**
   * The PERCEIVED player position (feet): the live one while seen / heard, else (within NINJA.trackGrace) the last
   * observed one extrapolated with its observed velocity, else the squad's freshest shared position. Never the live
   * position of an unperceived player.
   */
  perceivedTarget(ctx: SimContext): Vec3 | null {
    const p = ctx.player;
    if (!p || !p.alive()) return null;
    if (this.seen || this.heard) return { ...p.pos };
    const sq = this.squad;
    const lk = this.lastKnown;
    if (sq?.center && (!lk || sq.centerTime > this.lastKnownTime)) return { ...sq.center };
    if (!lk) return null;
    const t = Math.min(ctx.time - this.lastKnownTime, NINJA.trackGrace);
    return { x: lk.x + this.lastKnownVel.x * t, y: lk.y, z: lk.z + this.lastKnownVel.z * t };
  }

  private shout(ctx: SimContext): void {
    this.shoutIn = null;
    const at = this.lastKnown ?? this.pos;
    const observedAt = this.lastKnown ? this.lastKnownTime : ctx.time;
    this.squad?.share(at, observedAt, 0);
    for (const a of ctx.actors) {
      if (a === this || !a.alive() || !isEnemyActor(a) || a.groupId !== this.groupId) continue;
      if (dist3(a.pos, this.pos) > NINJA.groupAlertRange) continue;
      if (a instanceof NinjaActor) a.relay(ctx, at, observedAt);
      else a.notice(ctx, at, 'group');
    }
  }

  // ---------------------------------------------------------------- unaware / suspicious / searching (on foot)
  private moveTo(ctx: SimContext, goal: Vec3, speed: number, arrive: number, face = true, inBox = false): SteerResult {
    speed = walkerSpeed(ctx, this.pos, speed); // (dense growth slows every walk it chooses as it slows the player; elsewhere the same number)
    const r = this.steer.seek(ctx.physics, { pos: this.pos, vel: this.vel, grounded: this.grounded }, goal, speed, arrive, ctx.dt);
    this.wish = { ...this.steer.wish };
    if (this.keepsPost() && (this.wish.x || this.wish.z)) {
      // the step ahead (body radius + a short look-ahead) must stay on the post's surface; else it holds here
      // (at bay inside guardBox: stay on her level floor inside guardBox rather than stopping at the 2.5 m postRadius circle)
      const l = Math.hypot(this.wish.x, this.wish.z);
      const ahead = inBox && this.guardBox ? R + 0.05 : R + 0.25;
      const ax = this.pos.x + (this.wish.x / l) * ahead;
      const az = this.pos.z + (this.wish.z / l) * ahead;
      const g = this.standY(ctx.physics, ax, az, this.pos.y + 0.5);
      const ok = inBox && this.guardBox
        ? inBoxes([this.guardBox], ax, az) && Math.abs(g - this.pos.y) <= ARCHER_AI.postSurfaceDy
        : this.onPostSurface(ctx.physics, { x: ax, y: g, z: az });
      if (!ok) {
        this.steer.clearOutputs(); // ALL steering outputs: move, jump (no hop / vault onto another surface either)
        this.wish = { x: 0, z: 0 };
        this.postHeld = true;
        return 'blocked';
      }
    }
    if (this.actGroundBat && !this.returningToAct && !this.guardBox && (this.wish.x || this.wish.z)) {
      const l = Math.hypot(this.wish.x, this.wish.z);
      const ahead = R + 0.1;
      const ax = this.pos.x + (this.wish.x / l) * ahead;
      const az = this.pos.z + (this.wish.z / l) * ahead;
      if (this.actArrived) this.actGroundChecks++;
      if (this.actArrived ? !inArena(ctx.physics, this, ax, az, this.pos.y) : !onActiveGround(ctx.physics, this.actGroundBat, ax, az, this.pos.y)) {
        this.retreatGroundRefused++;
        this.steer.clearOutputs();
        this.wish = { x: 0, z: 0 };
        return 'blocked';
      }
    }
    if (face && this.steer.moveYaw !== null) this.wantYaw = this.steer.moveYaw;
    return r;
  }

  private behaveUnaware(ctx: SimContext): void {
    const v = this.variance.speed;
    if (this.returning) {
      this.role = 'return';
      if (this.route) this.returning = false;
      else {
        // a POSTED lookout whose way home makes no progress for returnStall s SCANS FROM WHERE IT SAFELY HOLDS (its
        // anchor unchanged); it tries the way home again once per scan cycle
        const d = distXZ(this.pos, this.post);
        if (d < this.returnBest - 0.1) {
          this.returnBest = d;
          this.returnStallT = 0;
        } else this.returnStallT += ctx.dt;
        if (this.watch.length && d > 1 && this.returnStallT >= ARCHER_AI.returnStall) {
          this.returning = false;
          this.holdingAway = true;
          this.retryReturnIn = this.scanCycle();
          return;
        }
        const r = this.moveTo(ctx, this.post, NINJA.patrolSpeed * v, 0.25);
        if (r !== 'moving') {
          // a POSTED lookout keeps its ORIGINAL anchor: blocked within 1 m it stands there; further away it holds and keeps
          // trying (it never adopts a new post); others settle where they are blocked
          if (r === 'blocked' && this.watch.length && distXZ(this.pos, this.post) > 1) return;
          if (r === 'blocked' && !this.watch.length) this.post = { ...this.pos };
          this.returning = false;
          this.wantYaw = this.postYaw;
          if (this.rests) this.sitting = true;
        }
        return;
      }
    }
    if (!this.route) {
      this.role = this.sitting ? 'sit' : 'guard';
      this.wantYaw = this.postYaw;
      if (this.watch.length) {
        this.scanPost(ctx.dt);
        if (this.holdingAway) {
          this.retryReturnIn -= ctx.dt;
          if (distXZ(this.pos, this.post) <= 1) this.holdingAway = false;
          else if (this.retryReturnIn <= 0) this.startReturn(); // a route may have appeared
        }
      }
      return;
    }
    this.role = 'patrol';
    // a PATROLLING lookout pays its scan down as it walks, and at each patrol end it faces its scan direction
    if (this.watch.length) {
      this.watchT += ctx.dt;
      this.scanOwed = Math.max(0, this.scanOwed - ctx.dt);
    }
    if (this.routePause > 0) {
      this.routePause -= ctx.dt;
      if (this.routePause <= 0) this.routeIdx = (this.routeIdx + 1) % this.route.length;
      else {
        // the patrol's turnaround check first (it looks back along the way it goes next), then the scan for the rest
        const next = yawToward(this.pos, this.route[(this.routeIdx + 1) % this.route.length]);
        const paused = ARCHER_AI.patrolPause - this.routePause;
        this.wantYaw = (this.watch.length && paused >= ARCHER_AI.turnaroundLook ? this.scanYaw() : null) ?? next;
      }
      return;
    }
    const r = this.moveTo(ctx, this.route[this.routeIdx], NINJA.patrolSpeed * v, 0.2);
    if (r === 'arrived') this.routePause = ARCHER_AI.patrolPause;
    else if (r === 'blocked') this.routeIdx = (this.routeIdx + 1) % this.route.length;
  }

  /** Lookout scan (a sitter too: it turns in place): its post yaw (postDwell, when `scanYaw` gives none), then each watched
   *  direction (watchDwell), in turn — from its post, or from where it holds when its way home is blocked. */
  private scanPost(dt: number): void {
    this.watchT += dt;
    this.scanOwed = Math.max(0, this.scanOwed - dt);
    this.wantYaw = this.scanYaw() ?? this.postYaw;
  }

  private lookAround(dt: number): void {
    this.lookT += dt;
    if (this.lookT >= ARCHER_AI.lookSweep) {
      this.lookT = 0;
      this.lookSide = this.lookSide === 1 ? -1 : 1;
    }
    this.wantYaw = this.lookBase + this.lookSide * deg(ARCHER_AI.lookSweepDeg);
  }
  private startLook(): void {
    this.lookT = 0;
    this.lookBase = this.yaw;
    this.lookSide = this.rng.chance(0.5) ? 1 : -1;
  }

  private investigate(ctx: SimContext): void {
    this.role = 'investigate';
    if (this.startleT > 1e-9) {
      this.startleT = Math.max(0, this.startleT - ctx.dt);
      this.wantYaw = this.yaw;
      this.wish = { x: 0, z: 0 };
      return;
    }
    const stim = this.stim ?? this.pos;
    if (this.distractUntil > -Infinity) {
      // a posted lookout's distraction dwell: it faces the spot, no sweep, no walking; then back to its scan where it was
      this.wantYaw = yawToward(this.pos, stim);
      this.expireDistraction(ctx);
      return;
    }
    if (this.suspPause > 0) {
      this.suspPause -= ctx.dt;
      this.wantYaw = yawToward(this.pos, stim);
    } else if (!this.arrived && this.lookOnly) {
      this.arrived = true; // an elevated post: turn to look, never leave it
      this.lookBase = yawToward(this.pos, stim);
      this.lookT = 0;
      this.lookSide = 1;
    } else if (!this.arrived) {
      // on the ground it investigates like a blade: walks up to the stimulus
      const r = this.moveTo(ctx, stim, NINJA.investigateSpeed * this.variance.speed, ARCHER_AI.investigateArrive);
      if (r !== 'moving') {
        this.arrived = true;
        this.startLook();
      }
    } else {
      this.suspTime += ctx.dt;
      this.lookAround(ctx.dt);
      if (this.suspTime >= NINJA.suspiciousTime) this.becomeUnaware(ctx);
    }
  }

  private search(ctx: SimContext): void {
    this.role = 'search';
    this.searchT += ctx.dt;
    const lk = this.lastKnown ?? this.post;
    if (!this.arrived) {
      const r = this.moveTo(ctx, lk, NINJA.investigateSpeed * this.variance.speed, ARCHER.preferMin * 0.5);
      if (r !== 'moving') {
        this.arrived = true;
        this.startLook();
      }
    } else this.lookAround(ctx.dt);
    if (this.searchT >= NINJA.searchTime) {
      // a post of a fort whose boss is ENGAGED never calms while the fight lasts: it keeps searching (no assassination);
      // after the fight its ordinary timer runs again
      if (this.fortId !== undefined && this.fortBossEngaged(ctx)) this.searchT = 0;
      else this.becomeUnaware(ctx);
    }
  }

  // ---------------------------------------------------------------- combat: geometry helpers
  /** Feet → chest point of a body standing at `feet` (the archer's own bow height). */
  private bowAt(feet: Vec3, yaw: number): Vec3 {
    const f = forwardFromYaw(yaw);
    return { x: feet.x + f.x * ARCHER_AI.bowForward, y: feet.y + ARCHER_AI.bowHeight, z: feet.z + f.z * ARCHER_AI.bowForward };
  }
  private chestAt(feet: Vec3): Vec3 {
    return { x: feet.x, y: feet.y + this.chestOffset, z: feet.z };
  }

  /**
   * How far (≤ maxLen) a body may walk in a straight line from `from` along the unit `dir` on its CURRENT SURFACE: no
   * drop deeper than ARCHER_AI.stepDown between samples, no rise above the jump clearance (or up unwalkable terrain), no
   * hazard, the body volume free of solids.
   */
  walkLen(phys: PhysicsWorld, from: Vec3, dir: Vec3, maxLen: number, budget?: { left: number }, stops?: readonly number[]): number {
    const keep = this.keepsPost(from);
    let prevY = from.y;
    let ok = 0;
    const st = ARCHER_AI.walkSample;
    const shut = this.steer.closed;
    // Build sample distances so every radius in `stops` is tested at its exact distance (bit-exact with per-radius walkLen)
    const steps: number[] = [];
    const n = Math.ceil(maxLen / st - 1e-6);
    let si = 0;
    for (let i = 1; i <= n; i++) {
      const s = i === n ? maxLen : i * st;
      while (stops && si < stops.length && stops[si] < s - 1e-6) {
        if (stops[si] > 1e-6) steps.push(stops[si]);
        si++;
      }
      steps.push(s);
      while (stops && si < stops.length && stops[si] <= s + 1e-6) si++;
    }
    let until = -1;
    for (let idx = 0; idx < steps.length; idx++) {
      const s = steps[idx];
      const x = from.x + dir.x * s;
      const z = from.z + dir.z * s;
      if (shut?.({ x: from.x + dir.x * ok, y: prevY, z: from.z + dir.z * ok }, x, z)) break; // (a battle's edge, or her own box)
      if (this.actGroundBat) {
        if (this.actArrived) this.actGroundChecks++;
        if (this.actArrived ? !inArena(phys, this, x, z, prevY) : !onActiveGround(phys, this.actGroundBat, x, z, prevY)) {
          this.retreatGroundRefused++;
          break;
        }
      }
      if (budget && --budget.left < 0) break;
      // (up to 15 points a sample, 12 bearings in one step: they look at the solids of this stretch, fetched once)
      if (s > until) {
        until = Math.max(s, Math.min(maxLen, s + WALK_STRETCH));
        WALK_NEAR.fetch(phys, x, z, from.x + dir.x * until, from.z + dir.z * until, R + 0.05);
      }
      const g = groundTop(WALK_NEAR, x, z, prevY + JUMP_CLEARANCE + 0.05, WALK_GT); // (scratch: read before the next sample)
      // a tree TRUNK is scenery (user: "Drop tree climbing"): never jumped, never stood on — the walk ends at it, whatever
      // its height (a 1.8 m trunk column is under the jump clearance and would otherwise count as a hop onto it)
      if (g.y > prevY + 0.05 && trunkUnder(WALK_NEAR, x, z, prevY + JUMP_CLEARANCE + 0.05)) break;
      const rise = g.y - prevY;
      if (prevY - g.y > ARCHER_AI.stepDown) break;
      if (prevY - innerSupport(WALK_NEAR, x, z, prevY + MOVE.stepHeight + 0.05) > ARCHER_AI.stepDown) break; // never hang over an edge
      if (rise > MOVE.stepHeight && (!g.solid ? phys.terrain.normal(x, z).y < WALK_NORMAL_Y : rise > JUMP_CLEARANCE)) break;
      if (hazardAt(phys, { x, y: g.y, z }, 0.12)) break;
      if (!phys.isFree(bodyBox({ pos: { x, y: g.y + 0.06, z }, radius: R * 0.9, height: H - 0.1 }))) break;
      // a posted lookout keeps to its post's surface: the anchor's height band, within postRadius (connected by walking it)
      if (keep && (Math.abs(g.y - this.post.y) > ARCHER_AI.postSurfaceDy || Math.hypot(x - this.post.x, z - this.post.z) > ARCHER_AI.postRadius)) break; // already walking continuously from onPostSurface
      prevY = g.y;
      ok = s;
    }
    return ok;
  }

  /**
   * A POSTED archer (one with watch points) standing on its post's surface never leaves that surface by its own choice:
   * every movement decision (firing points, the no-line advance, retreat, flank, search / investigate, the return) is
   * limited to it. Knocked off, it may walk back by any walkable route (the rule applies only while on the surface).
   */
  private keepsPost(at?: Vec3): boolean {
    if (!this.watch.length || !this.phys || this.anchorPending) return false;
    // decided from the LAST GROUNDED support height, never from airborne feet
    const p = at ?? { x: this.pos.x, y: this.supportY, z: this.pos.z };
    return this.onPostSurface(this.phys, p);
  }
  /**
   * "On its post surface": within postSurfaceDy of the anchor's height AND within postRadius (horizontal) of it AND
   * connected — a straight walk from the feet to the anchor, sampled every 0.25 m, has support the whole way with no
   * step over postSurfaceDy. (Posts are authored LEVEL and ≥ 2 × 1.5 m: a world-validator rule.)
   */
  private onPostSurface(phys: PhysicsWorld, p: Vec3): boolean {
    const a = this.post;
    if (Math.abs(p.y - a.y) > ARCHER_AI.postSurfaceDy) return false;
    const d = distXZ(p, a);
    if (d > ARCHER_AI.postRadius) return false;
    const n = Math.ceil(d / 0.25);
    let prev = p.y;
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      const g = groundTopY(phys, p.x + (a.x - p.x) * t, p.z + (a.z - p.z) * t, prev + ARCHER_AI.postSurfaceDy + 0.05);
      if (Math.abs(g - prev) > ARCHER_AI.postSurfaceDy) return false;
      prev = g;
    }
    return true;
  }
  private phys: PhysicsWorld | null = null;
  /** The implicit anchor (no explicit one-point patrol) is set on the first landing: an airborne spawn's feet then. */
  private anchorPending = false;

  private standY(phys: PhysicsWorld, x: number, z: number, nearY: number): number {
    return groundTopY(phys, x, z, nearY + JUMP_CLEARANCE + 0.05);
  }

  /**
   * The BAND search: candidate points around itself (ARCHER_AI.ringRadii × ringBearings), its post and where it stands;
   * each must be reachable in a straight line on its surface (walkLen) and have a clear line from the bow to the
   * perceived chest within maxRange. Score: inside preferMin–preferMax (outside costs 2 per metre), close to the band's
   * middle, little travel, high ground; a path passing within retreatWithin of the player is refused.
   * Cost: ≤ 3 × 12 + 2 = 38 candidates, each ≤ 27 path samples (5 ground probes + 1 box query) and one sight ray.
   */
  /** True when another living archer in this squad stands within `minSep` m in XZ (prevents stopping on a mate's lap mid-walk). */
  private nearOtherBow(minSep: number): boolean {
    if (!this.squad) return false;
    for (const m of this.squad.members.values()) {
      if (m !== this && m.alive() && m instanceof ArcherActor && distXZ(this.pos, m.pos) < minSep) return true;
    }
    return false;
  }

  /** Step 3 m along her own raised deck away from the nearest crowding archer (keeps minPair >= 2 m without leaving the deck). */
  private deckStepAway(phys: PhysicsWorld): Vec3 | null {
    if (!this.squad || this.deckY === null) return null;
    let nearest: Vec3 | null = null;
    let bestD = Infinity;
    for (const m of this.squad.members.values()) {
      if (m === this || !m.alive() || !(m instanceof ArcherActor)) continue;
      const d = distXZ(this.pos, m.pos);
      if (d < bestD) { bestD = d; nearest = m.pos; }
    }
    if (!nearest) return null;
    const dirs: readonly [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    let best: Vec3 | null = null;
    let bestDist = Infinity;
    let fallback: Vec3 | null = null;
    let fallbackScore = bestD;
    for (const [dx, dz] of dirs) {
      if (dx * (this.pos.x - nearest.x) + dz * (this.pos.z - nearest.z) < -0.1) continue;
      for (let step = 2.5; step <= 20; step += 2.5) {
        const x = this.pos.x + dx * step, z = this.pos.z + dz * step;
        const g = groundTop(phys, x, z, this.deckY + 1.0);
        if (!g || g.trunk || Math.abs(g.y - this.deckY) > DRILL_DECK_DY) break;
        const cand = { x, y: g.y, z };
        if (hazardAt(phys, cand) || !phys.isFree(bodyBox({ pos: cand, radius: R, height: H }))) continue;
        let minM = Infinity;
        for (const m of this.squad.members.values()) {
          if (m !== this && m.alive() && m instanceof ArcherActor) minM = Math.min(minM, distXZ(cand, m.pos));
        }
        if (minM >= DRILL_DECK_MIN_SEP && step < bestDist) { bestDist = step; best = cand; }
        if (minM > fallbackScore) { fallbackScore = minM; fallback = cand; }
      }
    }
    return best ?? fallback;
  }

  /** True when the archer stands on a narrow raised deck (a drop > stepDown lies within 2.5 m along any cardinal axis). */
  private isRaisedDeck(phys: PhysicsWorld): boolean {
    const dirs: readonly [number, number][] = [[2.5, 0], [-2.5, 0], [0, 2.5], [0, -2.5]];
    for (const [dx, dz] of dirs) {
      const g = groundTop(phys, this.pos.x + dx, this.pos.z + dz, this.pos.y + 1.0);
      if (!g || this.pos.y - g.y > ARCHER_AI.stepDown) return true;
    }
    return false;
  }

  /** Find a clear-LOS yard spot for a drill-yard archer (near or far), keeping >= DRILL_SPOT_SEP from other bows and their goals.
   *  On a raised deck, probes ONLY along her own deck (±X / ±Z at deckY ± DRILL_DECK_DY, stopping at deck edges/ramps); returns null if none. */
  private drillSpot(ctx: SimContext, P: Vec3, onDeck = false, deckStep = 4): Vec3 | null {
    drillSpotStats.searches++;
    const taken: Vec3[] = [];
    if (this.squad) {
      for (const m of this.squad.members.values()) {
        if (m === this || !m.alive()) continue;
        if (m instanceof ArcherActor) {
          taken.push(m.pos);
          if (m.goal) taken.push(m.goal);
        }
      }
    }
    const farEnough = (pt: Vec3) => taken.every((q) => distXZ(pt, q) >= DRILL_SPOT_SEP);
    const phys = ctx.physics;
    const pChest = { x: P.x, y: P.y + 1.2, z: P.z };
    const reach = this.reachNow(ctx) - 1.0;

    if (onDeck) {
      const dyRef = this.deckY ?? this.pos.y;
      let best: Vec3 | null = null;
      let bestD = Infinity;
      const dirs: readonly [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (const [dx, dz] of dirs) {
        for (let step = deckStep; step <= 60; step += deckStep) {
          const x = this.pos.x + dx * step;
          const z = this.pos.z + dz * step;
          drillSpotStats.groundProbes++;
          const g = groundTop(phys, x, z, dyRef + 1.0);
          if (!g || g.trunk || Math.abs(g.y - dyRef) > DRILL_DECK_DY) break; // deck edge, ramp, or stair
          const cand = { x, y: g.y, z };
          if (this.actGroundBat && !inArena(phys, this, x, z, g.y)) continue;
          if (distXZ(cand, P) > reach) continue;
          if (!farEnough(cand)) continue;
          const dMe = distXZ(this.pos, cand);
          if (dMe >= bestD) continue;
          if (hazardAt(phys, cand)) continue;
          if (!phys.isFree(bodyBox({ pos: cand, radius: R, height: H }))) continue;
          const from = { x, y: g.y + 1.3, z };
          drillSpotStats.sightLines++;
          if (!phys.lineOfSight(from, pChest, isOpenRail)) continue;
          best = cand;
          bestD = dMe;
        }
      }
      return best;
    }

    const local = this.planBand(ctx, P) ?? this.planBand(ctx, P, ARCHER_AI.farRadii);
    if (local && farEnough(local)) return local;

    let best: Vec3 | null = null;
    let bestD = Infinity;
    for (const r of [10, 14, 18, 24, 30, 36]) {
      for (let i = 0; i < 12; i++) {
        const ang = (i / 12) * Math.PI * 2;
        const x = P.x + Math.sin(ang) * r;
        const z = P.z + Math.cos(ang) * r;
        drillSpotStats.groundProbes++;
        const g = groundTop(phys, x, z, this.pos.y + 2.5);
        if (!g || g.trunk || Math.abs(g.y - this.pos.y) > DRILL_WALK_LEVEL_DY) continue;
        const cand = { x, y: g.y, z };
        if (this.actGroundBat && !inArena(phys, this, x, z, g.y)) continue;
        if (!farEnough(cand)) continue;
        const dMe = distXZ(this.pos, cand);
        if (dMe >= bestD) continue;
        if (hazardAt(phys, cand)) continue;
        if (!phys.isFree(bodyBox({ pos: cand, radius: R, height: H }))) continue;
        const from = { x, y: g.y + 1.3, z };
        drillSpotStats.sightLines++;
        if (!phys.lineOfSight(from, pChest, isOpenRail)) continue;
        best = cand;
        bestD = dMe;
      }
    }
    return best ?? local;
  }

  private planBand(ctx: SimContext, P: Vec3, radii: readonly number[] = ARCHER_AI.ringRadii): Vec3 | null {
    this.searches++;
    this.lastPlanStep = Math.round(ctx.time / FIXED_DT);
    const phys = ctx.physics;
    const Pc = this.chestAt(P);
    const mid = (ARCHER.preferMin + ARCHER.preferMax) / 2;
    const cands: { pos: Vec3; travel: number }[] = [{ pos: { ...this.pos }, travel: 0 }];
    const maxR = Math.max(...radii);
    const budget = { left: ARCHER_AI.planMaxProbes };
    const startK = this.planBearing;
    this.planBearing = (this.planBearing + 1) % ARCHER_AI.ringBearings;
    for (let step = 0; step < ARCHER_AI.ringBearings; step++) {
      if (budget.left <= 0) break;
      const k = (startK + step) % ARCHER_AI.ringBearings;
      const dir = forwardFromYaw((k / ARCHER_AI.ringBearings) * Math.PI * 2 + this.id * 0.37);
      const len = this.walkLen(phys, this.pos, dir, maxR, budget, radii);
      for (const r of radii) {
        if (len < r - 1e-6) continue;
        const x = this.pos.x + dir.x * r;
        const z = this.pos.z + dir.z * r;
        cands.push({ pos: { x, y: this.standY(phys, x, z, this.pos.y + 0.5), z }, travel: r });
      }
    }
    const toPost = distXZ(this.pos, this.post);
    if (budget.left > 0 && toPost > 0.5 && toPost < 12) {
      const dir = { x: (this.post.x - this.pos.x) / toPost, y: 0, z: (this.post.z - this.pos.z) / toPost };
      if (this.walkLen(phys, this.pos, dir, toPost, budget) >= toPost - ARCHER_AI.walkSample) cands.push({ pos: { ...this.post }, travel: toPost });
    }
    this.candidates = [];
    let best: Vec3 | null = null;
    let bestScore = Infinity;
    const friends = this.friendsSplit(ctx, this.reachNow(ctx) + 10);
    for (const c of cands) {
      const bow = this.bowAt(c.pos, yawToward(c.pos, P));
      const d = dist3(bow, Pc);
      let ok = d <= this.reachNow(ctx) - 0.5 && ctx.physics.lineOfSight(bow, Pc, isOpenRail) && !this.friendOnLine(ctx, bow, Pc, P.y, c.pos.y, friends);
      // a perched archer holds its perch: it repositions along the top, never down a step
      if (ok && this.perched && c.pos.y < this.pos.y - MOVE.stepHeight) ok = false;
      // a POSTED lookout repositions only on its post's surface
      if (ok && this.watch.length && Math.abs(c.pos.y - this.post.y) > 0.3) ok = false;
      if (ok && c.travel > 0 && segPointDistXZ(this.pos, c.pos, P) < ARCHER.retreatWithin + 0.5) ok = false;
      this.candidates.push({ pos: c.pos, ok });
      if (!ok) continue;
      const out = d < ARCHER.preferMin ? ARCHER.preferMin - d : d > ARCHER.preferMax ? d - ARCHER.preferMax : 0;
      const score = out * 2 + Math.abs(d - mid) * 0.08 + c.travel * 0.12 - Math.min(4, Math.max(0, c.pos.y - P.y)) * 0.3 - (c.travel === 0 ? 0.6 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = c.pos;
      }
    }
    if (best) return best;
    // (Lead 85d743f5 Step B.5: on any raised perch/ridge/balcony where radial rings fall off the narrow edge,
    //  probe along her own deck inside guardBox and battle ground; runs under planBand's planning ticket.)
    if (this.isRaisedDeck(ctx.physics)) {
      const phys = ctx.physics;
      const pChest = this.chestAt(P);
      const reach = this.reachNow(ctx) - 0.5;
      const dyRef = this.deckY ?? this.pos.y;
      const stepSize = ARCHER_AI.aggression.perchDeckStep;
      const maxReach = ARCHER_AI.aggression.perchDeckReach;
      let bestDeck: Vec3 | null = null;
      let bestDeckD = Infinity;
      const dirs: readonly [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (const [dx, dz] of dirs) {
        for (let st = stepSize; st <= maxReach; st += stepSize) {
          const x = this.pos.x + dx * st;
          const z = this.pos.z + dz * st;
          const g = groundTop(phys, x, z, dyRef + 1.0);
          if (!g || g.trunk || Math.abs(g.y - dyRef) > DRILL_DECK_DY) break;
          if (this.guardBox && (x < this.guardBox.min.x || x > this.guardBox.max.x || z < this.guardBox.min.z || z > this.guardBox.max.z)) break;
          const cand = { x, y: g.y, z };
          if (this.actGroundBat && !inArena(phys, this, x, z, g.y)) break;
          const dMe = distXZ(this.pos, cand);
          if (dMe >= bestDeckD) continue;
          if (hazardAt(phys, cand) || !phys.isFree(bodyBox({ pos: cand, radius: R, height: H }))) continue;
          const cBow = this.bowAt(cand, yawToward(cand, P));
          if (dist3(cBow, pChest) > reach) continue;
          if (!phys.lineOfSight(cBow, pChest, isOpenRail)) continue;
          if (this.friendOnLine(ctx, cBow, pChest, P.y, g.y, friends)) continue;
          bestDeck = cand;
          bestDeckD = dMe;
        }
      }
      if (bestDeck) return bestDeck;
    }
    return null;
  }

  /** RETREAT search: the reachable point (≤ fleeReach, in a bearing away from P) that gains the most distance. */
  private planRetreat(ctx: SimContext, P: Vec3): { to: Vec3 | null; reach: number } {
    this.searches++;
    const away = yawOf({ x: this.pos.x - P.x, y: 0, z: this.pos.z - P.z });
    const d0 = distXZ(this.pos, P);
    let best: Vec3 | null = null;
    let bestScore = -Infinity;
    let reach = 0;
    this.candidates = [];
    for (const b of ARCHER_AI.fleeBearingsDeg) {
      const dir = forwardFromYaw(away + deg(b));
      const len = this.walkLen(ctx.physics, this.pos, dir, ARCHER_AI.fleeReach);
      const x = this.pos.x + dir.x * len;
      const z = this.pos.z + dir.z * len;
      const to = { x, y: this.standY(ctx.physics, x, z, this.pos.y + 0.5), z };
      const gain = distXZ(to, P) - d0;
      const ok = len >= ARCHER_AI.cornerMin && gain >= 0.5;
      this.candidates.push({ pos: to, ok });
      if (!ok) continue;
      if (Math.abs(b) <= 90) reach = Math.max(reach, len);
      const score = gain - Math.abs(b) * 0.01;
      if (score > bestScore) {
        bestScore = score;
        best = to;
      }
    }
    return { to: best, reach };
  }

  // ---------------------------------------------------------------- combat
  private combat(ctx: SimContext): void {
    const fanPt = fanRun(ctx, this);
    if (fanPt) {
      this.role = 'reposition';
      this.moveTo(ctx, fanPt, ARCHER.chaseSpeed, 0.4);
      return;
    }
    const P = this.perceivedTarget(ctx);
    if (!P) {
      this.role = 'hold';
      return;
    }
    const dt = ctx.dt;
    const d = distXZ(this.pos, P);
    const dy = this.pos.y - P.y;
    const onMySurface = Math.abs(dy) < ARCHER_AI.surfaceDy && d <= ARCHER.perchBreak;
    // perched: ≥ perchHeight above his feet; once perched it holds (hysteresis) while he climbs toward it, until he
    // stands on its surface within perchBreak
    this.perched = dy >= ARCHER.perchHeight - 0.05 || (this.perched && dy > -ARCHER_AI.surfaceDy && !onMySurface);
    // BATTLE AT-BAY CLOCK (Lead 521f54e0): inside 6 m in a battle, track whether she is gaining distance.
    // `battleCornerBestD` only grows while inside 6 m, so stepping in and out cannot reset her clock.
    const inBat = !!battleOf(ctx.level, this.groupId);
    if (inBat && ctx.player) {
      const d3 = dist3(this.pos, ctx.player.pos);
      if (d3 <= ARCHER_AI.battleSilent) {
        if (this.battleCornerBestD === Infinity) this.battleCornerBestD = d3;
        if (d3 > this.battleCornerBestD + ARCHER_AI.battleGainDist) {
          this.battleCornerBestD = d3;
          this.battleCornerT = 0;
        } else {
          this.battleCornerT += dt;
        }
      } else {
        this.battleCornerT = 0;
        this.battleCornerBestD = Infinity;
      }
    }
    const threat = d < ARCHER.retreatWithin && Math.abs(dy) < ARCHER.perchHeight + 2;
    const mayFlee = !this.perched || onMySurface;
    const speed = ARCHER.chaseSpeed * this.variance.speed;
    this.nextPlan -= dt;

    // STEP B.3: continuous friend-in-lane clock (runs while alert, in reach, clear of solids & friend-blocked; never resets on walk)
    const bowPre = this.bowAt(this.pos, yawToward(this.pos, P));
    const pcPre = this.chestAt(P);
    const rangePre = dist3(bowPre, pcPre);
    const losSolidNow = this.seen && rangePre <= this.reachNow(ctx) && ctx.physics.lineOfSight(bowPre, pcPre, isOpenRail);
    const friendBlkNow = losSolidNow && this.friendOnLine(ctx, bowPre, pcPre, P.y);
    const prevFriendBlkT = this.friendBlkT;
    if (friendBlkNow) this.friendBlkT += dt;
    else if (losSolidNow) this.friendBlkT = 0; // (hold clock when solid/out-of-reach; reset only on friend-free line, loose, or awareness drop)
    const friendFallback = this.friendBlkT >= ARCHER_AI.aggression.friendFallbackSec;

    // STEP B.2c: while retreating, if he is outside retreatWithin again and she has a clear line, she may stop and draw immediately.
    if (this.fleeing && !threat && d >= ARCHER.retreatWithin && losSolidNow && (!friendBlkNow || friendFallback) && this.cooldown <= 0 && this.grounded && !this.bossHolds(ctx) && !this.inBossDuel(ctx)) {
      if (this.tryDraw(ctx, bowPre, pcPre)) return;
    }

    // RETREAT / CORNERED
    if (mayFlee && (threat || (this.fleeing && d < ARCHER.retreatWithin + ARCHER_AI.fleeHysteresis))) {
      if (inBat && this.battleAtBay()) {
        // Cornered inside 6 m in a battle: keep jab at arm's length, step within guardBox if cover/edge blocks her line,
        // and fall through to SHOOT once she has a line (asked of the battle's turn with her full draw).
        // (a hip-high cover between them and he under it: with an arrow ready she leans over it, below, instead)
        const lean = this.leanNow(ctx, P);
        if (!(lean && this.cooldown <= 0) && this.seen && d <= ARCHER.jabRange + 0.2 && Math.abs(dy) < 1.2) { this.tryJab(ctx); return; }
        const bowHere = this.bowAt(this.pos, yawToward(this.pos, P));
        const chestHere = this.chestAt(P);
        if (!lean && !ctx.physics.lineOfSight(bowHere, chestHere, isOpenRail)) {
          let spot = this.boxLineSpot(ctx, P);
          if (!spot || distXZ(this.pos, spot) <= 0.15) spot = this.leanSpotInBox(ctx, P); // (no line upright anywhere: up to the cover)
          if (spot && distXZ(this.pos, spot) > 0.15) {
            this.stepInBox(ctx, spot, speed);
            return;
          }
          this.role = 'cornered';
          this.wantYaw = yawToward(this.pos, P);
          return;
        }
        // Clear line while at bay in a battle, or one over her cover: fall through to SHOOT!
      } else {
      if (this.turnsAtBay(ctx, P)) return;
      if (!this.fleeing || this.nextPlan <= 0 || (this.retreatTo && distXZ(this.pos, this.retreatTo) < ARCHER_AI.arrive)) {
        const plan = this.planRetreat(ctx, P);
        this.retreatTo = plan.to;
        this.nextPlan = ARCHER_AI.replan;
        if (!plan.to || plan.reach < ARCHER_AI.cornerMin) this.retreatTo = null;
      }
      this.fleeing = true;
      if (!this.retreatTo) {
        this.role = 'cornered';
        this.wantYaw = yawToward(this.pos, P);
        if (this.seen && d <= ARCHER.jabRange + 0.2 && Math.abs(dy) < 1.2) this.tryJab(ctx);
        return;
      }
      this.role = 'retreat';
      const r = this.moveTo(ctx, this.retreatTo, speed, ARCHER_AI.arrive);
      if (r !== 'moving') this.nextPlan = Math.min(this.nextPlan, 0.1);
      return;
      }
    }
    if (this.fleeing) {
      this.fleeing = false;
      this.retreatTo = null;
      this.nextPlan = 0;
    }

    // FLICKERING CONCEALMENT: two draws in a row lost to sight → stop redrawing from here. A posted lookout holds its
    // post and watches the last-known point (watchDwell); any other archer goes searching — it moves in on the
    // last-known point and draws again only on a fresh sighting.
    if (this.sightAborts >= 2) {
      this.sightAborts = 0;
      if (this.watch.length) this.watchLastUntil = ctx.time + ARCHER.watchDwell;
      else {
        this.relocate = this.flankPoint(ctx, P);
        if (this.relocate) {
          this.flankMoves++;
          this.flanksTried.push({ pos: { ...this.relocate }, lk: { ...P }, at: ctx.time });
        } else {
          // no fresh safe flank point: watch the spot from here, then investigate it (on its own surface)
          this.watchLastUntil = ctx.time + ARCHER.watchDwell;
          this.investigateAfterWatch = true;
        }
      }
    }
    if (this.relocate) {
      // moving to a firing point off the old bearing (or closer): no draw until it gets there and sees him afresh
      this.role = 'reposition';
      const r = this.moveTo(ctx, this.relocate, ARCHER.chaseSpeed * this.variance.speed, ARCHER_AI.arrive, false);
      this.wantYaw = yawToward(this.pos, P);
      if (r !== 'moving') this.relocate = null;
      return;
    }
    if (ctx.time < this.watchLastUntil) {
      this.role = 'perch';
      this.wantYaw = yawToward(this.pos, P);
      return;
    }
    if (this.investigateAfterWatch) {
      this.investigateAfterWatch = false;
      this.becomeSearching(ctx); // walks to the last-known point (never off its surface: the per-tick guard) or home
      return;
    }
    // SHOOT when it can
    const Pc = this.chestAt(P);
    const facing = yawToward(this.pos, P);
    const lean = this.leanNow(ctx, P);
    if (!lean && this.leanScope(ctx, P) && !ctx.physics.lineOfSight(this.bowAt(this.pos, facing), Pc, isOpenRail)) {
      // (he climbed up from far below: still perched, she comes here without the step of the at-bay branch above)
      const spot = this.leanSpotInBox(ctx, P);
      if (spot && distXZ(this.pos, spot) > 0.15) return this.stepInBox(ctx, spot, speed);
    }
    const bow = lean ?? this.bowAt(this.pos, facing);
    const range = dist3(bow, Pc);
    // (a target reeling from a hit is not drawn on: where he ends up is anyone's guess)
    const reeling = ctx.player ? ['hurt', 'stagger'].includes(ctx.player.view().anim) : false;
    // PRESSURE: a target reeling from a hit is not drawn on, but it is not a lapse of the waiters' eligibility (it is his
    // state, not theirs): an archer otherwise ready keeps its waiting age through it
    const quiet = this.silent(ctx) || this.tooNear(ctx); // (in a battle: not eligible, so she holds nobody else's turn up)
    if (!quiet && reeling && ctx.player && this.shot === 'none' && this.seen && this.cooldown <= 0 && this.grounded && range <= this.reachNow(ctx) && !this.bossHolds(ctx) && !this.inBossDuel(ctx) && ctx.physics.lineOfSight(bow, Pc, isOpenRail) && !this.friendOnLine(ctx, bow, Pc, P.y) && this.zoneAllows(ctx, false) && !this.closedFight(ctx, range)) stampEligible(this.elig, ctx.time, ctx.dt, ctx.player.id, range);
    if (!quiet && this.seen && !reeling && this.cooldown <= 0 && this.grounded && range <= this.reachNow(ctx) && !this.bossHolds(ctx) && !this.inBossDuel(ctx) && ctx.physics.lineOfSight(bow, Pc, isOpenRail)) {
      // PRESSURE: ready to shoot, its lane clear of allies — it keeps its place in the queue for a turn (an archer whose lane
      // an ally blocks, or whom the zones refuse, holds no place: it could never use one; the squad's shot book refusing
      // it a moment does not cost it its place)
      // (a fort post whose fort's volley is live — its boss in his fight — takes its turn by the fort's own order instead)
      if (!friendBlkNow || friendFallback) {
        if (ctx.player && this.shot === 'none' && this.zoneAllows(ctx, false) && !this.closedFight(ctx, range)) {
          // ELIGIBLE this step: its waiting age runs from the step it became eligible (a lapse — a blocked lane, a lost
          // sighting — resets it); the squad's shot book refusing it below does not touch it
          stampEligible(this.elig, ctx.time, ctx.dt, ctx.player.id, range);
        }
        if (this.fortVolleyLive(ctx)) {
          // THE FORT VOLLEY: this post's own draw check admits a draw — it BIDS (settleVolley, once every actor has
          // updated: the post first in the fort's queue draws on this step, when the fort's gap is open) and holds its aim
          if (this.drawAdmits(ctx, bow, Pc)) {
            const v = volleyOf(ctx.physics, this.fortId!);
            // PRESSURE: its fort may nominate it this step (its gap open, no draw of the fort's under way): the field
            // archers' queue counts the fort's nominee — one per fort — so the fort competes for a turn, never bypassing k
            this.elig.admitAt = ctx.time;
            this.fortBidAt = ctx.time;
            this.fortBid = this.fortId!;
            this.fortGapAt = v.drawing ? Infinity : v.lastAt + ARCHER_AI.fortVolleyGap;
            v.bids.push({ a: this, P: { ...P }, bow: { ...bow } });
            this.role = 'hold';
            this.wantYaw = facing;
            return;
          }
        } else if (this.tryDraw(ctx, P, bow)) return;
      } // a squad-mate in the lane: the next scheduled search (every ARCHER_AI.replan s) avoids lanes with squad-mates
    }

    if (lean) {
      // at her cover, no draw just now (the turn is another's, her bow is not ready): she waits there for it
      this.role = 'cornered';
      this.wantYaw = facing;
      return;
    }

    // TIDE-BOW REPOSITIONING (Lead 5ffa7c53 / ae09756d): only for unposted bows who came with a tide, after fan release.
    const hasShotHere = this.seen && range <= this.reachNow(ctx) && ctx.physics.lineOfSight(bow, Pc, isOpenRail);
    if (tideFan(this) && !fanHold(ctx, this) && !this.watch.length && !this.guardBox && this.fortId === undefined) {
      const inPic = inPicture(ctx, { x: this.pos.x, y: this.pos.y + 1.3, z: this.pos.z });
      if (hasShotHere && inPic) {
        this.tideBadT = 0;
        if (ctx.time >= this.tideDwellUntil) this.tideDwellUntil = ctx.time + TIDE_REPO.dwellSec;
        this.tideGoal = null;
        this.tideVias.length = 0;
        this.tideProg = null;
      } else {
        const dwellHolds = hasShotHere && ctx.time < this.tideDwellUntil;
        if (!hasShotHere) this.tideDwellUntil = -Infinity;
        if (!dwellHolds) this.tideBadT += dt;
        const markUnreached = () => {
          if (!this.tideGoal) return;
          this.tideUnreached.push({ pos: { ...this.tideGoal }, until: ctx.time + TIDE_REPO.unreachMemorySec });
          this.tideRepoStats.unreached++;
          this.tideGoal = null;
          this.tideVias.length = 0;
          this.tideProg = null;
        };
        if (this.tideGoal) {
          const wp = this.tideVias[0] ?? this.tideGoal;
          const dw = distXZ(this.pos, wp);
          if (!this.tideProg || dw <= this.tideProg.d - 1.0) this.tideProg = { d: dw, at: ctx.time };
          if (dw <= 0.65) {
            if (this.tideVias.length) { this.tideVias.shift(); this.tideProg = null; }
            else { this.tideGoal = null; this.tideProg = null; this.tideBadT = 0; }
          } else if (ctx.time - this.tideProg.at >= TIDE_REPO.stallSec) {
            markUnreached();
          } else {
            // STEP B.2b: while walking to a tideGoal, if she can shoot right here (through normal admits & turn), pause to draw WITHOUT nulling tideGoal.
            if (d >= ARCHER.retreatWithin && losSolidNow && (!friendBlkNow || friendFallback) && this.cooldown <= 0 && this.grounded && !this.bossHolds(ctx) && !this.inBossDuel(ctx)) {
              if (this.tryDraw(ctx, bowPre, pcPre)) return;
            }
            this.role = 'reposition';
            const st = this.moveTo(ctx, wp, ARCHER.chaseSpeed * this.variance.speed, 0.5, false);
            this.wantYaw = facing;
            if (st === 'blocked') {
              if (this.tideVias.length) { this.tideVias.shift(); this.tideProg = null; }
              else markUnreached();
            }
            return;
          }
        }
        if (!this.tideGoal && !dwellHolds && this.tideBadT >= TIDE_REPO.standSec - 1e-9 && ctx.time >= this.tideRetryAt && takePlanTicket(ctx)) {
          this.tideUnreached = this.tideUnreached.filter((u) => u.until > ctx.time);
          // Read other bows from her own squad/battle only (never scanning the whole journey)
          const otherBows: Vec3[] = [];
          const pool = this.squad?.members.values() ?? [];
          for (const m of pool) {
            this.tideRepoStats.otherBowVisits++;
            if (m !== this && m instanceof ArcherActor && m.alive()) otherBows.push(m.pos);
          }
          const pick = findTideSpot(ctx, this, P, otherBows, this.tideUnreached.map((u) => u.pos), this.tideRepoStats);
          this.tideRetryAt = ctx.time + TIDE_REPO.replanSec;
          if (pick) {
            this.tideGoal = pick.goal;
            this.tideVias = pick.vias;
            this.tideProg = null;
            this.tideBadT = 0;
            this.role = 'reposition';
            this.moveTo(ctx, this.tideVias[0] ?? this.tideGoal, ARCHER.chaseSpeed * this.variance.speed, 0.5, false);
            this.wantYaw = facing;
            return;
          }
        }
      }
    }

    // DRILL YARD ORDERS (Lead d1ff1f07 / 7e35cd34): undefined outside the drill yard's battle (0 effect anywhere else).
    const drill = drillOrder(this);
    const onRoomDeck = !drill && this.roomBat && this.deckY !== null;
    if ((!drill && !onRoomDeck) || hasShotHere) this.drillNoShotT = 0;
    else this.drillNoShotT += ctx.dt;
    if (drill) {
      if (this.deckY !== null) {
        // Raised-deck yard archer (Lead 7d734a22 / 7796ce86): NEVER leaves her starting deck (not for `last`, not down a ramp).
        const crowded = this.nearOtherBow(DRILL_DECK_MIN_SEP);
        if (crowded) {
          // Step away along her own deck first so no two bows ever grind or end within 2 m of each other.
          const away = this.deckStepAway(ctx.physics);
          if (away) {
            this.goal = null;
            this.role = 'reposition';
            this.moveTo(ctx, away, speed, ARCHER_AI.arrive, false);
            this.wantYaw = facing;
            return;
          }
        }
        if (!hasShotHere) {
          if (this.nextPlan <= 0 && takePlanTicket(ctx) && (drill.close || this.drillNoShotT >= DRILL_NO_SHOT_SEC)) {
            this.goal = this.drillSpot(ctx, P, true);
            this.nextPlan = ARCHER_AI.replan;
          }
          if (this.goal) {
            this.role = 'reposition';
            const st = this.moveTo(ctx, this.goal, speed, ARCHER_AI.arrive, false);
            if (st === 'blocked' || st === 'arrived') {
              this.goal = null;
              this.nextPlan = Math.max(this.nextPlan, ARCHER_AI.replan);
            }
          } else {
            this.role = 'guard';
            this.vel.x = 0;
            this.vel.z = 0;
          }
        } else {
          // Has a clear line and >= 2.2 m from other deck bows: hold her deck spot and shoot (never retreat off a ramp).
          this.goal = null;
          this.role = 'guard';
          this.vel.x = 0;
          this.vel.z = 0;
        }
        this.wantYaw = facing;
        return;
      }
      if (drill.last && d > 11.2 && this.pos.y - P.y < DRILL_HIGH_HOLD_DY) {
        // Last three alive on his level: close in to 9–12 m even with a clear line (still asks the far lane before drawing above).
        this.role = 'reposition';
        this.moveTo(ctx, P, speed, 10.5, false);
        this.wantYaw = facing;
        return;
      }
      if (!hasShotHere && (drill.close || this.drillNoShotT >= DRILL_NO_SHOT_SEC)) {
        // Yard-floor archer without a shot (near or far): replan at her normal replan rhythm through takePlanTicket.
        if (this.nextPlan <= 0 && takePlanTicket(ctx)) {
          this.goal = this.drillSpot(ctx, P, false) ?? P;
          this.nextPlan = ARCHER_AI.replan;
        }
        const to = this.goal ?? P;
        this.role = 'reposition';
        const st = this.moveTo(ctx, to, speed, to === P ? 10.5 : ARCHER_AI.arrive, false);
        if (st === 'blocked' || st === 'arrived') this.nextPlan = Math.max(this.nextPlan, ARCHER_AI.replan);
        this.wantYaw = facing;
        return;
      }
    } else if (onRoomDeck) {
      // Closed-room raised-deck archer (Lead 0c7c086a): same deck lock & 1 s no-shot clock as yard, with 2 m beam step.
      const crowded = this.nearOtherBow(DRILL_DECK_MIN_SEP);
      if (crowded) {
        const away = this.deckStepAway(ctx.physics);
        if (away) {
          this.goal = null;
          this.role = 'reposition';
          this.moveTo(ctx, away, speed, ARCHER_AI.arrive, false);
          this.wantYaw = facing;
          return;
        }
      }
      if (!hasShotHere) {
        if (this.nextPlan <= 0 && takePlanTicket(ctx) && this.drillNoShotT >= DRILL_NO_SHOT_SEC) {
          this.goal = this.drillSpot(ctx, P, true, DRILL_ROOM_DECK_STEP);
          this.nextPlan = ARCHER_AI.replan;
        }
        if (this.goal) {
          this.role = 'reposition';
          const st = this.moveTo(ctx, this.goal, speed, ARCHER_AI.arrive, false);
          if (st === 'blocked' || st === 'arrived') {
            this.goal = null;
            this.nextPlan = Math.max(this.nextPlan, ARCHER_AI.replan);
          }
        } else {
          this.role = 'guard';
          this.vel.x = 0;
          this.vel.z = 0;
        }
      } else {
        this.goal = null;
        this.role = 'guard';
        this.vel.x = 0;
        this.vel.z = 0;
      }
      this.wantYaw = facing;
      return;
    }

    // POSITION
    // (Lead 85d743f5 Step B.2a: hold inside [preferMin, preferMax] with hysteresis when she has a friend-free line;
    //  Step B.3: if friend-blocked >= 0.5 s, force a search for a clear angle even from an authored post.)
    const inBand = d >= ARCHER.preferMin && d <= ARCHER.preferMax;
    const outBy = d < ARCHER.preferMin ? ARCHER.preferMin - d : d > ARCHER.preferMax ? d - ARCHER.preferMax : 0;
    if (inBand) this.bandOutT = 0;
    else this.bandOutT += dt;
    const friendWantsMove = friendBlkNow && this.friendBlkT >= ARCHER_AI.aggression.friendMoveSec;
    if (friendBlkNow && prevFriendBlkT < ARCHER_AI.aggression.friendMoveSec && this.friendBlkT >= ARCHER_AI.aggression.friendMoveSec && !this.goal) {
      this.nextPlan = Math.min(this.nextPlan, 0); // (force search ONCE at 0.5 s; thereafter wait normal ARCHER_AI.replan)
    }
    const holdsAuthoredPost =
      (this.watch.length > 0 || this.guardBox !== null || this.fortId !== undefined) &&
      !this.fleeing &&
      hasShotHere &&
      !friendWantsMove &&
      distXZ(this.pos, this.post) <= 0.6 &&
      Math.abs(this.pos.y - this.post.y) <= ARCHER_AI.postSurfaceDy;
    const holdsClearBand =
      hasShotHere &&
      !friendBlkNow &&
      !this.fleeing &&
      !this.returning &&
      !this.tideGoal &&
      (inBand || (outBy <= ARCHER_AI.aggression.bandPlay && this.bandOutT < ARCHER_AI.aggression.bandGraceSec));
    if (holdsAuthoredPost || holdsClearBand) {
      this.goal = null;
      this.needFarPlan = false;
      this.nextPlan = ARCHER_AI.replan;
    } else if (this.nextPlan <= 0 && takePlanTicket(ctx)) {
      if (this.needFarPlan) {
        this.needFarPlan = false;
        this.farPlanAt = ctx.time + ARCHER_AI.farReplan;
        this.goal = this.planBand(ctx, P, ARCHER_AI.farRadii);
        this.nextPlan = ARCHER_AI.replan;
      } else {
        this.goal = this.planBand(ctx, P);
        this.nextPlan = ARCHER_AI.replan;
        if (!this.goal && this.farPlanAt <= ctx.time) {
          // defer wider ring to a subsequent ticket so one step never runs both ringRadii and farRadii
          this.needFarPlan = true;
          this.nextPlan = 0;
        }
      }
      if (!this.goal && !this.needFarPlan) {
        // no point with a line anywhere near: close in toward the perceived position, never inside preferMin
        if (d > ARCHER.preferMin + 2) {
          const dir = { x: (P.x - this.pos.x) / d, y: 0, z: (P.z - this.pos.z) / d };
          const len = this.walkLen(ctx.physics, this.pos, dir, Math.min(5, d - ARCHER.preferMin));
          this.goal = len > 0.5 ? { x: this.pos.x + dir.x * len, y: this.pos.y, z: this.pos.z + dir.z * len } : null;
        }
      }
    }
    this.role = this.perched ? 'perch' : 'hold';
    if (this.goal && distXZ(this.pos, this.goal) > ARCHER_AI.arrive) {
      this.role = this.goal ? 'reposition' : 'seek';
      const r = this.moveTo(ctx, this.goal, speed, ARCHER_AI.arrive, false);
      if (r === 'blocked') this.nextPlan = Math.min(this.nextPlan, ARCHER_AI.replan / 2);
    }
    // it keeps its face (and its eyes) on the player while it repositions: back-pedal / sidestep
    this.wantYaw = facing;
  }

  /** Is he close behind her in her box, her turn to shoot still to come? Then she does not give him up for lost because her back is to him: that takes
   *  3.1 s, no longer than the 3 s and her cooldown. Not for ever: whom she cannot shoot at by then she may lose like anybody. */
  private harried(): boolean {
    return this.fleeing && this.harriedT > 0 && this.harriedT <= ARCHER_AI.harried.after + 2 * ARCHER_AI.harried.turn;
  }
  /**
   * HARRIED IN HER BOX: she may not run on out of it, so who keeps close behind her would drive her round it for good and never see a shot. With
   * ARCHER_AI.harried.after s of that since her last one she stops, turns to him and draws, with the full warning, however near he is. Only when
   * nothing but her facing stands in the way (else she runs on, and turns as soon as it does not); and if no draw comes of it in `turn` s
   * (another archer has the turn, he is out of her sight), she runs on and the count begins again. (In a battle no member draws at one so near,
   * tooNear: there it does not run.)
   */
  private turnsAtBay(ctx: SimContext, P: Vec3): boolean {
    const him = ctx.player;
    if (!this.guardBox || !him || battleOf(ctx.level, this.groupId)) return false;
    const A = ARCHER_AI.harried;
    this.harriedT += ctx.dt;
    const facing = yawToward(this.pos, P);
    const bow = this.bowAt(this.pos, facing);
    const chest = this.chestAt(P);
    const range = dist3(bow, chest);
    const ready =
      this.harriedT >= A.after - 1e-9 && this.shot === 'none' && !this.landing && this.cooldown <= 0 && this.grounded && !this.silent(ctx) && range <= this.reachNow(ctx) &&
      !['hurt', 'stagger'].includes(him.view().anim) && !this.bossHolds(ctx) && !this.inBossDuel(ctx) && this.zoneAllows(ctx, false) && !this.closedFight(ctx, range) &&
      ctx.physics.lineOfSight(bow, chest, isOpenRail) && (this.friendBlkT >= ARCHER_AI.aggression.friendFallbackSec || !this.friendOnLine(ctx, bow, chest, him.pos.y));
    if (!ready) {
      this.atBayAt = null;
      return false;
    }
    this.atBayAt ??= ctx.time;
    if (ctx.time - this.atBayAt > A.turn) {
      this.atBayAt = null;
      this.harriedT = 0;
      return false;
    }
    this.fleeing = true;
    this.retreatTo = null;
    this.nextPlan = 0;
    this.role = 'cornered';
    this.wantYaw = facing;
    if (this.seen) {
      stampEligible(this.elig, ctx.time, ctx.dt, him.id, range);
      this.tryDraw(ctx, P, bow);
    }
    return true;
  }

  /**
   * An arrow's REACHABLE contact interval: the earliest a non-dodging player can meet it — sprinting straight at it
   * (release + distance ÷ (arrow speed + MOVE.sprintSpeed)) — to the latest — standing at the aim point (centre arrival
   * + (player radius + arrow radius) ÷ arrow speed); one fixed step of sampling either side.
   */
  private arrowWindow(releaseAt: number, distance: number, flight: number): { from: number; to: number } {
    return {
      from: releaseAt + distance / (ARCHER.arrowSpeed + MOVE.sprintSpeed) - FIXED_DT,
      to: releaseAt + flight + (BODY_SIZE.player.radius + ARCHER.arrowRadius) / ARCHER.arrowSpeed + FIXED_DT,
    };
  }

  /** NO-DRAW ZONES: the zones that apply to this archer, from the level (resume shrines; other groups' ambush triggers —
   *  for every archer that is not a fort's post, posted or patrolling: its field ends at its own group's ground). */
  private zonesOf(ctx: SimContext): NonNullable<ArcherActor['zones']> {
    if (this.zones) return this.zones;
    // (a level of its resume shrines alone, for inShrineQuiet: each with its place, and with its own boxes if it names any)
    const shrines = { checkpoints: (ctx.level.checkpoints ?? []).filter((c) => c.shrine).map((c) => ({ ...c, pos: { ...c.pos } })) } as unknown as Level;
    const ambush: { x: number; y: number; z: number; r: number }[] = [];
    // the AUTHORED triggers (a save reload's pruning does not remove a living group's ground), else the spawns as they are
    if (this.fortId === undefined)
      for (const t of AUTHORED_TRIGGERS.get(ctx.level) ?? triggersOf(ctx.level)) {
        if (t.groupId === this.groupId) continue;
        // (a court's group holds only the archers posted in its own court: inside its leash box, seen from above)
        const l = t.leash, p = this.authoredPost;
        if (l && (p.x < l.min.x || p.x > l.max.x || p.z < l.min.z || p.z > l.max.z)) continue;
        ambush.push({ x: t.x, y: t.y, z: t.z, r: t.r });
      }
    // A HUNT's ground (the lead: a non-hunt archer never draws at a target inside a hunt's bounds — the forest's pressure
    // is the hunt's strikers, and an arrow has no spacing against a hunter's cut). No archer is a hunt member (the
    // contract's validation makes an archer group carrying `ambush.hunt` an ordinary ambush), so it applies to every archer.
    const hunts = (ctx.level.hunts ?? []).filter((h) => h.bounds.length >= 3).map(huntGround);
    return (this.zones = { shrines, ambush, hunts });
  }
  /** Is a target standing at `feet` inside one of this archer's no-draw zones? */
  inNoDrawZone(ctx: SimContext, feet: Vec3): boolean {
    const Z = this.zonesOf(ctx);
    const N = ARCHER_AI.noDraw;
    if (inShrineQuiet(Z.shrines, feet, N.shrineR, N.shrineDy)) return true;
    for (const a of Z.ambush) if (Math.hypot(feet.x - a.x, feet.z - a.z) <= a.r + N.ambushMargin && Math.abs(feet.y - a.y) <= 3 + N.ambushMargin) return true;
    for (const h of Z.hunts) if (inHuntGround(h, feet.x, feet.z)) return true;
    return false;
  }
  /** A draw at the player now: refused while he stands in a zone, unless he damaged this archer within answerFor s (one
   *  answer per hit, spent when the draw starts). */
  private zoneAllows(ctx: SimContext, spend: boolean): boolean {
    const p = ctx.player;
    if (!p || !this.inNoDrawZone(ctx, p.pos)) return true;
    this.answerHits = this.answerHits.filter((t) => ctx.time - t <= ARCHER_AI.noDraw.answerFor + 1e-9);
    if (!this.answerHits.length) return false;
    if (spend) {
      this.answerHits.shift();
      this.drawIsAnswer = true;
      this.zoneStats.answers++;
    }
    return true;
  }

  /** Is a living member of another group at him now: alert, and within `otherGround.fight` m? A fight leaves its posts behind (the row of 2101
   *  and group 233: he had only to stand 10.1 m from them), so the ground alone does not keep her out of it. (Living by its health: a phantom
   *  that has vanished for its leap answers alive() with false, and its fight is not over.) */
  private othersFight(ctx: SimContext, p: Actor): boolean {
    const O = ARCHER_AI.otherGround;
    const f = this.fightOf;
    // (it does not end the moment he is a step too far: 2101 drew in the half second between the phantom's portal and its strike, he 15.0 to
    //  16 m from it. It ends `linger` s later, or once nobody of that group is alive and alert)
    const kept = ctx.time - f.at <= O.linger;
    let on = false;
    for (const a of ctx.actors) {
      if (!isEnemyActor(a) || a.groupId === this.groupId || a.hp() <= 0 || a.awareness() !== 'alert') continue;
      if (dist3(a.pos, p.pos) <= O.fight) { // (one 20 m over his head is not at him)
        this.fightOf = { groupId: a.groupId, at: ctx.time };
        return true;
      }
      if (kept && a.groupId === f.groupId) on = true;
    }
    return on;
  }
  /** A FORT's OWN ARCHERS IN THEIR BOSS's FIGHT (113, 114 and 115 in the Bandit King's): for as long as it runs they shoot, see and choose their
   *  place with the reach they had when it was accepted (30 m, 34 m), so that it is played as it was. Everywhere else: ARCHER's own numbers. */
  /** Pure read-only answer for a battle runner (Lead 124e49da): could this archer begin a draw at `ctx.player` right now,
   *  ignoring the runner's own bench, holds, turn, and join gates? Mutates no state. */
  couldDraw(ctx: SimContext): boolean {
    if (this.dead || this.retired || this.admission === 'inert' || this.awareness() !== 'alert') return false;
    if (this.shot !== 'none' || this.react !== 'none' || this.cooldown > 0 || !this.grounded || !this.seen) return false;
    const p = ctx.player;
    if (!p || !p.alive()) return false;
    const P = this.lastKnown ?? p.pos;
    const Pc = this.chestAt(P);
    const bow = this.leanNow(ctx, P) ?? this.bowAt(this.pos, yawToward(this.pos, P));
    const range = dist3(bow, Pc);
    if (range > this.bowReach(ctx)) return false;
    if (this.silent(ctx) || this.tooNear(ctx) || this.bossHolds(ctx) || this.inBossDuel(ctx)) return false;
    if (!ctx.physics.lineOfSight(bow, Pc, isOpenRail)) return false;
    if (this.friendBlkT < ARCHER_AI.aggression.friendFallbackSec && this.friendOnLine(ctx, bow, Pc, P.y)) return false;
    if (!this.zoneAllows(ctx, false) || this.closedFight(ctx, range)) return false;
    const params = this.arrowParams();
    const shot = solveShot(bow, Pc, params);
    return shot.reachable && flightClear(ctx.physics, bow, shot.vel, shot.flight, 0, params);
  }

  private reachNow(ctx: SimContext): number {
    if (this.shortBow(ctx) || this.fortVolleyLive(ctx)) return ARCHER_AI.fortFight.maxRange;
    // WHERE SHE MAY NOT SHOOT FROM AFAR (closedFight) her reach is what it was, for the choice of her place too: she steps up to within 30 m and
    // shoots, as before the 40 m bow. (Thinking him in reach she stood where she was, was refused, and never shot: 3012 over the Arrow Walk.)
    if (this.reachAt !== ctx.time) {
      this.reachAt = ctx.time;
      this.reach = this.closedFight(ctx, Infinity) ? ARCHER_AI.otherGround.beyond : this.bowReach(ctx);
    }
    return this.reach;
  }
  private sightNow(ctx: SimContext): number {
    if (this.shortBow(ctx) || this.fortVolleyLive(ctx)) return ARCHER_AI.fortFight.sight;
    return this.longBow() ? ARCHER.longBow.visionRangeAlert : ARCHER.visionRangeAlert;
  }
  /** How far her bow carries, wherever he stands (reachNow asks that too). */
  private bowReach(ctx: SimContext): number {
    if (this.shortBow(ctx) || this.fortVolleyLive(ctx)) return ARCHER_AI.fortFight.maxRange;
    return this.longBow() ? ARCHER.longBow.maxRange : ARCHER.maxRange;
  }
  /** SHORT BOWS (Fort.shortBows: the Bandit King's, until it has screens): with the 40 m bow its three posts shot across the court at whoever
   *  took another's post, and the ordinary player died in 17 of 20 fights instead of 10. Its archers are what they were before that bow, in
   *  everything: reach, sight, the choice of their place, no turn toward a throw. (Another group's ground within 30 m is closed to them as to any: closedFight.) */
  private shortBow(ctx: SimContext): boolean {
    return (this.short ??= this.fortId !== undefined && ctx.level.forts.some((f) => f.id === this.fortId && f.shortBows === true));
  }
  /** THE 60 m BOW, by name (ARCHER_AI.longBow). */
  private longBow(): boolean {
    return ARCHER_AI.longBow.has(this.id);
  }
  private arrowParams(): ArrowParams {
    return this.longBow() ? { ...ARROW, life: ARCHER.longBow.arrowLife } : ARROW;
  }

  /** He stands on the ground of another group that still lives, without having hit her: at any distance (within 30 m: holdsFire). And farther off than she
   *  ever shot before the 40 m bow, he is in another group's fight, wherever it has gone.
   *  A FORT's OWN ARCHERS IN THEIR BOSS's FIGHT (the lead's word: 113, 114 and 115 in the Bandit King's) keep the 30 m they had when it was
   *  accepted: for as long as that fight runs, however far he is from the player and whoever has thrown at them. */
  private closedFight(ctx: SimContext, range: number): boolean {
    if (!ctx.player) return false;
    if (this.farFight(ctx, range)) return true;
    if (this.thrownAt) return false;
    const p = ctx.player.pos;
    // (who lives is asked only when it matters)
    if (range > ARCHER_AI.otherGround.beyond && !this.shortBow(ctx)) {
      const grounds = (this.grounds ??= otherGrounds(ctx.level, this.groupId));
      return onGround(grounds, p) && onGround(grounds, p, groupsAlive(ctx, grounds));
    }
    const near = (this.nearGrounds ??= herGrounds(ctx.level, { id: this.id, groupId: this.groupId, guardBox: this.guardBox ?? undefined }));
    if (holdsFire(near, p) && holdsFire(near, p, groupsAlive(ctx, near.others))) return true;
    // (Lead 91e4b4dd: the fight moves with whoever chases him — a living, alert member of another non-exempt group within 15 m silences her too, unless he stands on her own/exempt ground)
    if (!onGround(near.own, p) && this.othersFightNear(ctx, ctx.player)) return true;
    return false;
  }
  /** Living, alert member of another non-exempt group within 15 m of the player (no extra grace time). */
  private othersFightNear(ctx: SimContext, p: Actor): boolean {
    const O = ARCHER_AI.otherGround;
    const myBattle = battleOf(ctx.level, this.groupId);
    for (const a of ctx.actors) {
      if (myBattle && isEnemyActor(a) && battleOf(ctx.level, a.groupId) === myBattle) continue;
      if (!isEnemyActor(a) || a instanceof ArcherActor || a.groupId === undefined || a.groupId === this.groupId || a.hp() <= 0 || a.awareness() !== 'alert') continue;
      if (this.fortId !== undefined && ((a as { fortId?: number }).fortId === this.fortId || (a as { bossInfo?: () => { fortId?: number } }).bossInfo?.()?.fortId === this.fortId)) continue;
      if (OTHER_GROUND_EXEMPT.has(`${this.id}→${a.groupId}`)) continue;
      if (dist3(a.pos, p.pos) <= O.fight) return true;
    }
    return false;
  }
  /** …and somebody of that group is really at him, or her own boss's fight is running: this alone calls off a draw already under way. */
  private farFight(ctx: SimContext, range: number): boolean {
    if (range <= ARCHER_AI.otherGround.beyond || !ctx.player || this.shortBow(ctx)) return false;
    return this.fortVolleyLive(ctx) || (!this.thrownAt && this.othersFight(ctx, ctx.player));
  }
  /** closedFight, asked for a draw she would begin now (counted). */
  private notHerFight(ctx: SimContext, range: number): boolean {
    if (!this.closedFight(ctx, range)) return false;
    if (ctx.time - this.otherGroundAt > 1) this.otherGroundRefused++;
    this.otherGroundAt = ctx.time;
    return true;
  }

  /** s a draw begun at him now takes. */
  private drawFor(ctx: SimContext): number {
    return ctx.player && isBusyHands(ctx, ctx.player) ? ARCHER_AI.climbDraw : ARCHER.drawTelegraph;
  }
  /** HE LEFT A HOLD under her draw: she looses no sooner than holdLeaveGrace s after it. What was reckoned for the release she would have made — her
   *  arrow's landing, her turn in a battle — is put off with it; whether the later landing is free is asked at the release (loose). */
  private holdBack(ctx: SimContext): void {
    const late = this.leftHoldAt + ARCHER_AI.holdLeaveGrace - (this.drawAt + this.drawDur);
    if (late <= this.late + 1e-9) return;
    const more = late - this.late;
    this.late = late;
    if (this.squad?.turn?.holds(this.id)) this.beginTurn(ctx, this.drawDur + late - this.shotT + this.arrowParams().life);
    if (!this.landing) return;
    const from = this.landing.from + more, to = this.landing.to + more;
    this.book!.reserve(this.id, from, to);
    this.land('draw', from, to);
    this.putOff = true;
  }

  /** The draw's own last checks (pure): no arrow or jab of its own pending, its landing window free in the squad's
   *  shot book and among its landings. The same function admits a fort-volley bid and a draw (tryDraw). */
  private drawAdmits(ctx: SimContext, bow: Vec3, chest: Vec3): boolean {
    if (this.landing) return false; // an arrow of its own is still in flight (or a jab pending)
    if (this.silent(ctx) || this.tooNear(ctx)) return false;
    if (justArrived(ctx)) return false; // he has just come back (a death, a load, a boss's exit): not before he moves 3 m or attacks
    if (!this.zoneAllows(ctx, false) || this.notHerFight(ctx, dist3(bow, chest))) {
      this.zoneStats.refused++;
      return false;
    }
    const shot = solveShot(bow, chest, this.arrowParams());
    if (this.tightFriendArc && this.friendBlkT < ARCHER_AI.aggression.friendFallbackSec && this.friendOnPath(ctx, bow, shot)) return false;
    const win = this.arrowWindow(ctx.time + this.drawFor(ctx), dist3(bow, chest), shot.flight);
    return this.book!.canLand(this.id, win.from, win.to, ARCHER.shotSpacing + ARCHER_AI.spacingDrawMargin) && this.mayLand(win.from, win.to);
  }

  /** PRESSURE: what the budget's predicate reads of it, now (its own live state; nothing registered). A dead or retired
   *  archer is neither shooting nor cooling (its arrow in the air is read from the world's arrow records). */
  pressureFacts(): PressureFacts {
    const live = !this.dead && !this.retired;
    const held = live && !!this.lastCtx && !!this.squad?.turn?.heldBack(this.id, this.lastCtx.time);
    if (this.slotTurn && !(this.cooldown > 0) && this.shot === 'none') this.slotTurn = false;
    return {
      shootingAt: live && (this.shot === 'draw' || this.shot === 'release') ? this.slotTo : null,
      coolingAt: live && this.slotTurn && this.cooldown > 0 ? this.slotTo : null,
      eligibleAt: live && !held ? this.elig.eligibleAt : -Infinity,
      eligibleSince: this.elig.eligibleSince,
      waitsFor: this.elig.waitFor,
      waitRange: this.elig.waitRange,
      admitAt: live && !held ? this.elig.admitAt : -Infinity,
      fortBidAt: live ? this.fortBidAt : -Infinity,
      fortBid: this.fortBid,
      fortGapAt: this.fortGapAt,
    };
  }

  private tryDraw(ctx: SimContext, P: Vec3, bow: Vec3): boolean {
    if (fanHold(ctx, this)) return false;
    const book = this.book!;
    const chest = this.chestAt(P);
    // (the zones, the answer rule, the fort's hold and the squad's books are all evaluated first, in drawAdmits and before
    // it: an archer that may not draw holds no slot and waits in no queue)
    if (!this.drawAdmits(ctx, bow, chest)) return false;
    // (Lead 4c404944: check BOTH chest NOW and led point from his position AT THE LOCK (real drawDur incl. climbDraw)
    //  BEFORE maySlot/myTurn, with a 0.3 m / 0.25 s spatial cache so waiting on the far lane never doubles sweep cost.)
    const drawDur = this.drawFor(ctx);
    const vel = this.seen ? this.lastKnownVel : { x: 0, y: 0, z: 0 };
    const ac = this.arcCache;
    let arcOk: boolean;
    if (
      ac &&
      ctx.time - ac.at <= 0.25 &&
      Math.abs(drawDur - ac.dur) < 0.01 &&
      Math.hypot(bow.x - ac.bx, bow.y - ac.by, bow.z - ac.bz) <= 0.3 &&
      Math.hypot(chest.x - ac.cx, chest.y - ac.cy, chest.z - ac.cz) <= 0.3 &&
      Math.hypot(vel.x - ac.vx, vel.y - ac.vy, vel.z - ac.vz) <= 0.3
    ) {
      arcOk = ac.ok;
    } else {
      const params = this.arrowParams();
      const arcShot = solveShot(bow, chest, params);
      flightCheckStats.calls++;
      arcOk = arcShot.reachable && flightClear(ctx.physics, bow, arcShot.vel, arcShot.flight, 0, params);
      if (arcOk && vel.x * vel.x + vel.y * vel.y + vel.z * vel.z > 0.04) {
        const timeToLock = Math.max(0, drawDur - ARCHER.aimLock);
        const chestAtLock = { x: chest.x + vel.x * timeToLock, y: chest.y + vel.y * timeToLock, z: chest.z + vel.z * timeToLock };
        let ledShot = solveShot(bow, chestAtLock, params);
        let ledAt = chestAtLock;
        for (let i = 0; i < 3; i++) {
          ledAt = this.leadOverride ? this.leadOverride(chestAtLock, vel, ledShot.flight) : this.leadPoint(chestAtLock, vel, ARCHER.aimLock + ledShot.flight, 0);
          ledShot = solveShot(bow, ledAt, params);
        }
        flightCheckStats.calls++;
        arcOk = ledShot.reachable && flightClear(ctx.physics, bow, ledShot.vel, ledShot.flight, 0, params);
      }
      this.arcCache = { bx: bow.x, by: bow.y, bz: bow.z, cx: chest.x, cy: chest.y, cz: chest.z, vx: vel.x, vy: vel.y, vz: vel.z, dur: drawDur, at: ctx.time, ok: arcOk };
    }
    if (!arcOk) return false;
    this.elig.admitAt = ctx.time;
    // PRESSURE (1): the budget — at most PRESSURE.k archers of any group at one target (from afar one: PRESSURE.far); the longest-waiting takes the next
    const tgt = ctx.player ? ctx.player.id : null;
    // (the turn it would hold: its draw, release and its longest cooldown — an engaged fort whose gap opens inside it competes)
    const turnLen = drawDur + ARCHER.release + ARCHER.cooldownMax * this.variance.cooldown;
    const single = !!ctx.player && isBusyHands(ctx, ctx.player); // (one at a time at one who climbs, hangs or is over a drop)
    if (tgt !== null && !maySlot(ctx.physics, ctx.actors, this, tgt, ctx.time, ctx.dt, this.fortVolleyLive(ctx), turnLen, dist3(bow, chest), single)) {
      this.pressureStats.waited++;
      return false;
    }
    if (!this.myTurn(ctx, drawDur)) return false; // (a battle: one warning at a time)
    this.beginTurn(ctx, drawDur + (this.longBow() ? ARCHER.longBow.arrowLife : ARCHER.arrowLife));
    this.slotTo = tgt;
    this.drawIsAnswer = false;
    this.zoneAllows(ctx, true); // (spends an answer if he stands in a zone)
    const win = this.arrowWindow(ctx.time + drawDur, dist3(bow, chest), solveShot(bow, chest, this.arrowParams()).flight);
    book.reserve(this.id, win.from, win.to);
    this.land('draw', win.from, win.to);
    this.leanBow = this.leanNow(ctx, P); // (asked before the at-bay clock is set back below)
    this.shot = 'draw';
    this.harriedT = 0;
    this.atBayAt = null;
    this.battleCornerT = 0;
    this.battleCornerBestD = Infinity;
    this.drawAt = ctx.time;
    this.drawDur = drawDur;
    this.late = 0;
    this.putOff = false;
    this.shotT = 0;
    this.unseenInDraw = 0;
    this.locked = null;
    this.roll = null; // (a roll begun before the draw is not this draw's)
    this.predicted = null;
    this.fleeing = false;
    this.vel.x = 0;
    this.vel.z = 0;
    this.role = 'shoot';
    this.wantYaw = yawToward(this.pos, P);
    this.aimTrack(ctx, P);
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: 'shoot', duration: this.drawDur });
    return true;
  }

  /**
   * After two sight-aborted draws: a firing point ≥ 30° off the current bearing round the last-known point, and closer
   * (down to ARCHER_AI.flankMinRange), reachable in a straight line on its surface; else a point straight in.
   */
  private flankPoint(ctx: SimContext, P: Vec3): Vec3 | null {
    // flank points tried recently for (about) this last-known position are not tried again
    this.flanksTried = this.flanksTried.filter((f) => ctx.time - f.at < ARCHER_AI.flankMemory).slice(-ARCHER_AI.flankMemoryCount);
    const fresh = (g: Vec3) => !this.flanksTried.some((f) => distXZ(f.lk, P) < 3 && distXZ(f.pos, g) < 2.5);
    const d = distXZ(this.pos, P);
    const r = Math.max(ARCHER_AI.flankMinRange, d - 5);
    const base = yawOf({ x: this.pos.x - P.x, y: 0, z: this.pos.z - P.z });
    const reach = (g: Vec3): boolean => {
      const len = distXZ(this.pos, g);
      if (len < 1.5) return false; // not a move
      const dir = { x: (g.x - this.pos.x) / len, y: 0, z: (g.z - this.pos.z) / len };
      return this.walkLen(ctx.physics, this.pos, dir, len) >= len - ARCHER_AI.walkSample && segPointDistXZ(this.pos, g, P) >= ARCHER.retreatWithin + 0.5;
    };
    for (const off of [30, -30, 45, -45, 60, -60]) {
      const f = forwardFromYaw(base + deg(off));
      const g = { x: P.x + f.x * r, y: this.pos.y, z: P.z + f.z * r };
      if (reach(g) && fresh(g)) return g;
    }
    const dir = { x: (P.x - this.pos.x) / Math.max(0.01, d), y: 0, z: (P.z - this.pos.z) / Math.max(0.01, d) };
    const len = this.walkLen(ctx.physics, this.pos, dir, Math.max(0, d - r));
    const g = { x: this.pos.x + dir.x * len, y: this.pos.y, z: this.pos.z + dir.z * len };
    return reach(g) && fresh(g) ? g : null;
  }
  private relocate: Vec3 | null = null;
  /** A posted lookout's movement was refused at its surface's edge this step (tests / debug). */
  postHeld = false;
  /** Flank points tried (S1): not retried for the same last-known point within flankMemory s. */
  private flanksTried: { pos: Vec3; lk: Vec3; at: number }[] = [];
  private investigateAfterWatch = false;
  /** Flank moves started (tests). */
  flankMoves = 0;

  /** Lead point for a perceived position / velocity over `horizon` s. */
  private leadPoint(chest: Vec3, vel: Vec3, horizon: number, jitter: number): Vec3 {
    let vx = vel.x;
    let vz = vel.z;
    const sp = Math.hypot(vx, vz);
    if (sp > ARCHER.leadSpeedCap) {
      vx *= ARCHER.leadSpeedCap / sp;
      vz *= ARCHER.leadSpeedCap / sp;
    }
    const k = horizon * (1 + jitter);
    const vy = clamp(vel.y, -ARCHER.leadSpeedCap, ARCHER.leadSpeedCap);
    return { x: chest.x + vx * k, y: chest.y + vy * k, z: chest.z + vz * k };
  }

  /** Track (before the lock): bow + aim toward the perceived chest led over the time still to come. */
  private aimTrack(ctx: SimContext, P: Vec3): void {
    const facing = yawToward(this.pos, P);
    this.bow = this.drawBow(ctx, P);
    const vel = this.seen ? this.lastKnownVel : { x: 0, y: 0, z: 0 };
    const chest = this.chestAt(P);
    const remain = Math.max(0, this.drawDur - this.shotT);
    const first = solveShot(this.bow, chest, this.arrowParams());
    this.aimAt = this.leadPoint(chest, vel, remain + first.flight, 0);
    this.aimDir = solveShot(this.bow, this.aimAt, this.arrowParams()).dir;
    this.leanTo(this.aimDir);
    this.wantYaw = facing;
  }

  private runShot(ctx: SimContext): void {
    const dt = ctx.dt;
    this.shotT += dt;
    const p = ctx.player;
    switch (this.shot) {
      case 'draw': {
        this.role = 'shoot';
        if (!this.seen) this.unseenInDraw += dt;
        else this.unseenInDraw = 0;
        if (this.unseenInDraw > ARCHER_AI.sightLossAbort + 1e-9) {
          this.abortShot('sight');
          return;
        }
        this.holdBack(ctx);
        const lockAt = this.drawDur - ARCHER.aimLock;
        if (!this.locked) {
          // perceived = seen (or, for ≤ sightLossAbort, the last sighting)
          const P = this.seen && p ? { ...p.pos } : this.lastKnown;
          if (!P) {
            this.abortShot('lost');
            return;
          }
          if (this.shotT < lockAt - 1e-9) {
            this.aimTrack(ctx, P);
            return;
          }
          if (!this.lockShot(ctx, P)) return;
        } else if (this.roll && !this.roll.taken && !this.reaim(ctx, this.roll)) return; // he rolled after the lock
        if (this.locked && this.roll?.taken && this.seen && p) {
          // (the arrow goes past him, her eyes stay on him: turned to the shot alone she lost sight of one who ran by her, and called it off)
          const to = yawToward(this.pos, p.pos), aim = yawOf({ x: this.aimDir!.x, y: 0, z: this.aimDir!.z }), most = deg(ARCHER_AI.rollFaceDeg);
          this.wantYaw = wrapAngle(to + clamp(wrapAngle(aim - to), -most, most));
        }
        if (this.shotT < this.drawDur - 1e-9) return;
        if (ctx.time - this.leftHoldAt < ARCHER_AI.holdLeaveGrace - 1e-9) return; // he has just left a hold: she holds the draw
        // (LEANING, she shoots almost straight down: one who let go under her finished draw falls along the arrow's own line, and it would find him all
        //  the way to the ground. Letting go is his answer to it: unless he has caught hold again, it is called off)
        if (this.leanBow && this.late > 0 && !this.wasOnHold) return this.abortShot('lost');
        this.loose(ctx);
        return;
      }
      case 'release': {
        if (this.shotT >= ARCHER.release - 1e-9) {
          this.shot = 'none';
          this.shotT = 0;
          this.locked = null;
          this.aimDir = null;
          this.leanBow = null;
          this.leanYaw = 0;
          this.cooldown = this.rng.range(ARCHER.cooldownMin, ARCHER.cooldownMax) * this.variance.cooldown;
          this.nextPlan = 0;
        }
        return;
      }
      case 'jab': {
        this.role = 'cornered';
        if (this.shotT >= ARCHER.jabTelegraph - 1e-9) {
          this.jabStrike(ctx);
          this.unland('jab');
          this.shot = 'jabStrike';
          this.shotT = 0;
        }
        return;
      }
      case 'jabStrike': {
        if (this.shotT >= ARCHER_AI.jabActive - 1e-9) {
          this.shot = 'jabRecover';
          this.shotT = 0;
        }
        return;
      }
      case 'jabRecover': {
        if (this.shotT >= ARCHER.jabRecover - ARCHER_AI.jabActive - 1e-9) {
          this.shot = 'none';
          this.shotT = 0;
          this.releaseMelee();
          this.nextPlan = 0;
        }
        return;
      }
      case 'none':
        return;
    }
  }

  /**
   * THE LOCK (aimLock s before release): freeze the aim on the predicted point — perceived chest + perceived velocity
   * (capped at leadSpeedCap) × (aimLock + flight) × (1 ± leadJitter) — solve the launch for the arrow's drop, then
   * check the first friendlyCheck m against living squad-mates, the whole flight against solids, and the squad's
   * spacing at the exact arrival time. Any failure aborts the draw (no arrow). He ROLLED since the draw began: no lead,
   * she aims at or beside the place where he began the roll (rollShot); if no such lane is free, the lead after all, unless it would catch him.
   */
  private lockShot(ctx: SimContext, P: Vec3): boolean {
    const vel = this.seen ? this.lastKnownVel : { x: 0, y: 0, z: 0 };
    const chest = this.chestAt(P);
    const bow = this.drawBow(ctx, P);
    const jitter = (this.rng.next() * 2 - 1) * ARCHER.leadJitter;
    let shot = solveShot(bow, chest, this.arrowParams());
    let at = chest;
    for (let i = 0; i < 3; i++) {
      at = this.leadOverride ? this.leadOverride(chest, vel, shot.flight) : this.leadPoint(chest, vel, ARCHER.aimLock + shot.flight, jitter);
      shot = solveShot(bow, at, this.arrowParams());
    }
    if (this.roll) {
      const c = this.rollChoice(ctx, this.roll, bow, shot);
      if (typeof c === 'string') return this.callOffRoll(c);
      if (c) {
        this.bookRoll(c);
        return true;
      }
    }
    this.setAim(bow, at, shot);
    // (Lead 85d743f5 Step B.1: a begun draw is never given up for a friend on the path; arrows pass own faction in flight)
    if (!shot.reachable || !flightClear(ctx.physics, bow, shot.vel, shot.flight)) {
      this.abortShot('blocked');
      return false;
    }
    const book = this.book!;
    const win = this.arrowWindow(ctx.time + ARCHER.aimLock + this.late, dist3(bow, at), shot.flight);
    if (!book.canLand(this.id, win.from, win.to, ARCHER.shotSpacing + ARCHER_AI.spacingLockMargin) || !this.mayLand(win.from, win.to)) {
      this.abortShot('spacing');
      return false;
    }
    book.reserve(this.id, win.from, win.to);
    this.land('draw', win.from, win.to);
    this.putOff = false;
    this.locked = shot;
    return true;
  }

  private setAim(bow: Vec3, at: Vec3, shot: ArrowShot): void {
    this.bow = bow;
    this.aimAt = at;
    this.predicted = at;
    this.aimDir = shot.dir;
    this.leanTo(shot.dir);
    this.wantYaw = yawOf({ x: shot.dir.x, y: 0, z: shot.dir.z });
  }

  // ---------------------------------------------------------------- a roll on her warning
  /**
   * The side of the place he rolled from on which she tries first to shoot past him (+1 along (h.z, −h.x), h her line to it): away from an ally by
   * her line, else the one he CAME FROM (after the roll he runs on as he ran), else the one he does not roll to.
   */
  private rollSide(ctx: SimContext, bow: Vec3, roll: RollSeen, h: { x: number; z: number }, D: number): 1 | -1 {
    const across = roll.dir.x * h.z - roll.dir.z * h.x;
    const ran = roll.came.x * h.z - roll.came.z * h.x;
    let side: 1 | -1 = (Math.abs(ran) > ARCHER_AI.rollRanMin ? ran : across) > 0 ? -1 : 1;
    let nearest: number = ARCHER_AI.rollAllyNear;
    for (const b of this.friends(ctx, D + 2)) {
      const x = (b.min.x + b.max.x) / 2 - bow.x;
      const z = (b.min.z + b.max.z) / 2 - bow.z;
      const q = x * h.z - z * h.x;
      if (x * h.x + z * h.z <= 0 || Math.abs(q) >= nearest) continue;
      nearest = Math.abs(q);
      side = q > 0 ? -1 : 1;
    }
    return side;
  }
  /** Why this lane is not free of her allies and of solids, all the way (loose() asks for that); null: it is free. */
  private laneShut(ctx: SimContext, bow: Vec3, shot: ArrowShot): 'friendly' | 'blocked' | null {
    // (Lead 85d743f5 Step B.1: a begun draw is never given up for a friend on the path)
    return shot.reachable && flightClear(ctx.physics, bow, shot.vel, shot.flight, 0) ? null : 'blocked';
  }
  /**
   * THE SHOT FOR HIS ROLL: one that meets him on NO way he may go from here (rollways.ts). Tried in this order: at the place where he BEGAN the
   * roll, then as far off but turned aside, a little more each time, to either side. The first free lane that meets him on none is hers; else the
   * first that meets him on no LIKELY way; else the aim she had (`old`: it meets him on no likely way, or null), if its lane is free ('old'); else
   * the one that meets him on the fewest. No free lane at all: why.
   */
  private rollShot(ctx: SimContext, roll: RollSeen, ways: RollWays, old: { bow: Vec3; shot: ArrowShot } | null): { bow: Vec3; at: Vec3; shot: ArrowShot } | 'old' | 'friendly' | 'blocked' {
    const bow = this.leanBow ? { ...this.leanBow } : this.bowAt(this.pos, yawToward(this.pos, roll.at));
    const D = distXZ(bow, roll.at);
    const h = D < 1e-6 ? { x: 0, z: 1 } : { x: (roll.at.x - bow.x) / D, z: (roll.at.z - bow.z) / D };
    const straight = solveShot(bow, roll.at, this.arrowParams());
    const heights = arrowHeights(bow, straight);
    const first = this.rollSide(ctx, bow, roll, h, D);
    const last = 2 * Math.floor(ARCHER_AI.rollAsideMaxDeg / ARCHER_AI.rollAsideStepDeg + 1e-9);
    let why: 'friendly' | 'blocked' = 'blocked';
    let best: { bow: Vec3; at: Vec3; shot: ArrowShot } | null = null;
    let worst = Infinity; // (of `best`: the likely ways it meets him on; a half: none of them, but another)
    for (let i = 0; i <= last; i++) {
      let shot = straight;
      let at = roll.at;
      if (i > 0) {
        // (the same distance, so the same pitch and flight: only turned)
        const a = deg(ARCHER_AI.rollAsideStepDeg * Math.ceil(i / 2)) * (i % 2 ? first : -first);
        const x = h.x * Math.cos(a) + h.z * Math.sin(a), z = h.z * Math.cos(a) - h.x * Math.sin(a);
        const c = Math.cos(straight.pitch), v = c * Math.hypot(straight.vel.x, straight.vel.y, straight.vel.z);
        at = { x: bow.x + x * D, y: roll.at.y, z: bow.z + z * D };
        shot = { ...straight, vel: { x: x * v, y: straight.vel.y, z: z * v }, dir: { x: x * c, y: straight.dir.y, z: z * c } };
      }
      const m = meets(ways, bow, shot, heights);
      const bad = m.likely || (m.any ? 0.5 : 0);
      if (bad >= worst) continue;
      const shut = this.laneShut(ctx, bow, shot);
      if (shut) {
        if (shut === 'friendly') why = shut;
        continue;
      }
      best = { bow, at, shot };
      worst = bad;
      if (bad === 0) break;
    }
    if (worst >= 1 && worst < Infinity && old && !this.laneShut(ctx, old.bow, old.shot)) return 'old';
    return best ?? why;
  }
  /**
   * WHAT SHE DOES ABOUT HIS ROLL, once a roll, before the lock and after it alike: the shot for it (rollShot), if its landing window is free; else the
   * shot she has or would have taken (null), unless that one meets him on a way he is LIKELY to go. Then a taken window calls the draw off only for ANOTHER
   * ARROW's sake (ARCHER.shotSpacing, as at the release); for a slash of the squad she looses: this arrow is meant to miss.
   */
  private rollChoice(ctx: SimContext, roll: RollSeen, bow: Vec3, old: ArrowShot): RollShot | 'friendly' | 'blocked' | 'spacing' | null {
    roll.taken = true;
    // (he has moved this step already, and the arrow flies on the step it is loosed: steps of the roll by then)
    const ways = waysOf(roll, Math.max(1, Math.round((this.drawDur + this.late - roll.t) / FIXED_DT)), ARCHER_AI.rollHand);
    const useless = meets(ways, bow, old, arrowHeights(bow, old)).likely > 0;
    const r = this.rollShot(ctx, roll, ways, useless ? null : { bow, shot: old });
    if (typeof r !== 'string') {
      const win = this.arrowWindow(ctx.time + Math.max(0, this.drawDur + this.late - this.shotT), dist3(r.bow, r.at), r.shot.flight);
      const book = this.book!;
      const clearPast = (sp: number) => this.clearPast(ctx, win.from, win.to, sp);
      if (book.canLand(this.id, win.from, win.to, ARCHER.shotSpacing + ARCHER_AI.spacingLockMargin) && clearPast(ARCHER.shotSpacing + ARCHER_AI.spacingLockMargin) && this.mayLand(win.from, win.to)) return { ...r, win };
      if (useless) return book.canLand(this.id, win.from, win.to, ARCHER.shotSpacing) && clearPast(ARCHER.shotSpacing) ? { ...r, win } : 'spacing';
    } else if (useless && r !== 'old') return r;
    this.rollStats.kept++;
    return null;
  }
  private bookRoll(c: RollShot): void {
    this.book!.reserve(this.id, c.win.from, c.win.to);
    this.land('draw', c.win.from, c.win.to);
    this.putOff = false;
    this.locked = c.shot;
    this.setAim(c.bow, c.at, c.shot);
    this.rollStats.reaimed++;
  }
  /** HE ROLLED AFTER THE LOCK: the frozen aim is replaced on the step she perceives it, or kept. False: the draw is called off. */
  private reaim(ctx: SimContext, roll: RollSeen): boolean {
    const c = this.rollChoice(ctx, roll, this.bow!, this.locked!);
    if (typeof c === 'string') return this.callOffRoll(c);
    if (c) this.bookRoll(c);
    return true;
  }
  /** Spacing against a squadmate archer's arrow that just resolved (its ShotBook entry was cancelled on impact / expiry). */
  private clearPast(ctx: SimContext, from: number, to: number, sp: number): boolean {
    return !ctx.actors.some((a) => a instanceof ArcherActor && a !== this && a.groupId === this.groupId && from - a.arrowTo < sp && to > a.arrowTo - sp);
  }
  private callOffRoll(why: 'friendly' | 'blocked' | 'spacing'): false {
    this.rollStats.calledOff++;
    this.abortShot(why);
    if (why === 'friendly') this.nextPlan = 0; // (as at the lock: look for another lane at once)
    return false;
  }

  /** Small friend eligible for the elevated 3 m early-end (Lead e5a177d5): fodder or small class (`blade`, `bandit`, `archer`)
   *  that is NOT listed in any battle's `mains` and NOT a boss or major class (heavy, berserker, lieutenant, ronin, etc.). */
  private isSmallFriend(ctx: SimContext, a: Actor): boolean {
    // (what he is never changes, and his view is dear to build: asked once per man and per list of battles)
    let known = SMALL_FRIEND.get(a);
    if (known?.battles !== ctx.level.battles || !known) SMALL_FRIEND.set(a, (known = { battles: ctx.level.battles, small: this.looksSmall(ctx, a) }));
    return known.small;
  }
  private looksSmall(ctx: SimContext, a: Actor): boolean {
    if (ctx.level.battles) {
      for (const b of ctx.level.battles) {
        if (b.acts?.some((act) => act.mains?.includes(a.id))) return false;
      }
    }
    if ((a as { fodder?: boolean }).fodder) return true;
    const v = a.view();
    if (!v || v.kind !== 'ninja' || v.boss !== undefined) return false;
    const c = v.ninjaClass ?? 'blade';
    return c === 'blade' || c === 'bandit' || c === 'archer';
  }
  /** Living friends split into `small` (fodder/blade/bandit/archer) and `major` (mains/boss/heavy/berserker/lieutenant/ronin/etc.). */
  private friendsSplit(ctx: SimContext, reach: number): { small: Box3[]; major: Box3[] } {
    const ownSmall: Box3[] = [], ownMajor: Box3[] = [];
    const near: { d: number; b: Box3; small: boolean }[] = [];
    for (const a of ctx.actors) {
      if (a === this || !a.alive() || a.faction !== 'enemy') continue;
      const sm = this.isSmallFriend(ctx, a);
      if (isEnemyActor(a) && a.groupId === this.groupId) {
        (sm ? ownSmall : ownMajor).push(a.bounds());
        continue;
      }
      const d = dist3(a.pos, this.pos);
      if (d <= reach) near.push({ d, b: a.bounds(), small: sm });
    }
    near.sort((x, y) => x.d - y.d);
    for (const n of near.slice(0, ARCHER_AI.friendlyMax)) (n.small ? ownSmall : ownMajor).push(n.b);
    return { small: ownSmall, major: ownMajor };
  }
  /** All living friend boxes within `reach` m (used by roll-path checks). */
  private friends(ctx: SimContext, reach: number): Box3[] {
    const f = this.friendsSplit(ctx, reach);
    return f.small.concat(f.major);
  }
  /** Distance (m) before the target where the friend check ends for small friends: 3 m for an elevated fodder archer, 0.5 m otherwise. */
  private smallStopShort(targetFeetY?: number, fromY = this.pos.y): number {
    const highDelta = this.yardBat || this.roomBat ? DRILL_FRIENDLY_HIGH_DELTA : ARCHER_AI.friendlyHighDelta;
    return this.fodder && targetFeetY !== undefined && fromY - targetFeetY >= highDelta
      ? ARCHER_AI.friendlyStopShortHigh : ARCHER_AI.friendlyStopShort;
  }
  /** Straight-line friend check used in planBand, couldDraw, eligibility, and atBay (stops 3 m short for small friends on elevated fodder).
   *  With `tightFriendArc` there is no straight line: it asks friendOnPath about the arrow she would loose, as the release does. */
  private friendOnLine(ctx: SimContext, bow: Vec3, chest: Vec3, targetFeetY?: number, fromY = this.pos.y, pre?: { small: Box3[]; major: Box3[] }): boolean {
    if (this.yardBat) return false; // (Lead cc64cbd2: yard bows shoot past their own side; stones still stop them)
    if (this.tightFriendArc) return this.friendOnPath(ctx, bow, solveShot(bow, chest, this.arrowParams()), targetFeetY, fromY, pre);
    const d = dist3(bow, chest);
    if (d <= 0.01) return false;
    const fr = pre ?? this.friendsSplit(ctx, d + 2);
    if (!fr.small.length && !fr.major.length) return false;
    const endAt = (stop: number): Vec3 | null => {
      const f = (d - stop) / d;
      if (f <= 0) return null;
      return { x: bow.x + (chest.x - bow.x) * f, y: bow.y + (chest.y - bow.y) * f, z: bow.z + (chest.z - bow.z) * f };
    };
    const majEnd = endAt(this.fodder ? ARCHER_AI.friendlyStopShort : 0);
    if (fr.major.length && majEnd && pathNearBoxes([bow, majEnd], fr.major, ARCHER_AI.friendlyClear)) return true;
    if (!fr.small.length) return false;
    const smEnd = endAt(this.fodder ? this.smallStopShort(targetFeetY, fromY) : 0);
    return !!smEnd && pathNearBoxes([bow, smEnd], fr.small, ARCHER_AI.friendlyClear);
  }
  /** Solved-arc friend check at release (same elevated 3 m early-end for small friends on fodder archers; non-fodder identical to main).
   *  With `tightFriendArc` it is her ONE friend check, from the choice of her place to the release: friendlyClearTight round the arc, cut at its end. */
  friendOnPath(ctx: SimContext, bow: Vec3, shot: ArrowShot, targetFeetY = ctx.player?.pos.y, fromY = this.pos.y, pre?: { small: Box3[]; major: Box3[] }): boolean {
    if (this.yardBat) return false; // (Lead cc64cbd2: yard bows never abort a draw for their own side)
    const sp = Math.hypot(shot.vel.x, shot.vel.y, shot.vel.z) || 1;
    const untilMajor = Math.max(0, shot.flight - ARCHER_AI.friendlyStopShort / sp);
    if (untilMajor <= 0) return false;
    const fr = pre ?? this.friendsSplit(ctx, sp * untilMajor + 2);
    if (!fr.small.length && !fr.major.length) return false;
    if (this.tightFriendArc) {
      // (flightPath runs one to two steps past `until`: cut there, or the end of the arc reaches a friend beyond it)
      const near = (until: number, boxes: Box3[]) =>
        boxes.length > 0 && until > FIXED_DT && pathNearBoxes(flightPath(bow, shot.vel, until).slice(0, Math.max(2, Math.floor(until / FIXED_DT) + 1)), boxes, ARCHER_AI.friendlyClearTight);
      return near(untilMajor, fr.major) || near(shot.flight - this.smallStopShort(targetFeetY, fromY) / sp, fr.small);
    }
    if (fr.major.length && pathNearBoxes(flightPath(bow, shot.vel, untilMajor), fr.major, ARCHER_AI.friendlyClear)) return true;
    if (!fr.small.length) return false;
    const untilSmall = Math.max(0, shot.flight - this.smallStopShort(targetFeetY, fromY) / sp);
    if (untilSmall <= FIXED_DT) return false;
    const ptsSmall = flightPath(bow, shot.vel, untilSmall).slice(0, Math.max(2, Math.floor(untilSmall / FIXED_DT) + 1));
    return pathNearBoxes(ptsSmall, fr.small, ARCHER_AI.friendlyClear);
  }

  private loose(ctx: SimContext): void {
    const shot = this.locked!;
    const bow = this.bow!;
    // the firing decision is re-checked AT RELEASE (not only at the lock, 15 steps earlier) — the aim is NOT recomputed
    // (a sidestep after the lock must still work): sight now, no squad-mate stepped into the lane, nothing closed it
    if (!this.seen) return this.abortShot('sight');
    // THE FORT's INVARIANT AT THE POINT OF RELEASE (while its boss is engaged): it looses only if the fort's draw under way
    // is its own (or the fort has none yet: the first to loose in a fresh engagement takes it) and the fort's gap has
    // passed since the fort's last release — written synchronously below, so a second post reaching its release later in
    // this same step sees it and aborts. (The settle awards turns; this guarantees never two releases inside one gap.)
    if (this.fortId !== undefined && this.fortBossEngaged(ctx)) {
      const v = volleyOf(ctx.physics, this.fortId);
      if ((v.drawing !== null && v.drawing !== this) || ctx.time - v.lastAt < ARCHER_AI.fortVolleyGap - 1e-9) return this.abortShot('volley');
      v.drawing = this;
    }
    // (Lead 85d743f5 Step B.1: a begun draw is never given up for a friend on the path)
    this.friendBlkT = 0;
    if (!flightClear(ctx.physics, bow, shot.vel, shot.flight, 0)) return this.abortShot('blocked'); // to the aim point itself
    // B2: the reachable-contact window's EARLY bound from the player's distance NOW (he may have sprinted in since the
    // lock); both reservations re-validated over the widened interval — if a squad-mate's slash now falls inside it the
    // ARROW waits (abort 'spacing', redraw), never the other way round. The aim is not changed.
    const p = ctx.player;
    if (p && this.landing) {
      const now = Math.max(0, dist3(bow, chestOf(p)) - BODY_SIZE.player.radius - ARCHER.arrowRadius);
      const from = Math.min(this.landing.from, ctx.time + now / (ARCHER.arrowSpeed + MOVE.sprintSpeed) - FIXED_DT);
      const to = this.landing.to;
      if (from < this.landing.from - 1e-9 || this.putOff) {
        if (!this.book!.canLand(this.id, from, to, ARCHER.shotSpacing) || ((this.roll?.taken || this.putOff) && !this.clearPast(ctx, from, to, ARCHER.shotSpacing)) || !this.mayLand(from, to)) return this.abortShot('spacing');
        this.book!.reserve(this.id, from, to);
        this.land('draw', from, to);
      }
    }
    const proj = throwShuriken(ctx, this.deps.shuriken, {
      kind: 'arrow',
      radius: ARCHER.arrowRadius,
      ownerId: this.id,
      faction: 'enemy',
      pos: { ...bow },
      vel: { ...shot.vel },
      damage: ARCHER.arrowDamage,
      hitKind: 'enemyArrow',
      gravity: ARCHER.arrowGravity,
      flatTime: ARCHER.arrowFlatTime,
      life: this.longBow() ? ARCHER.longBow.arrowLife : ARCHER.arrowLife,
    });
    this.shotsFired++;
    this.sightAborts = 0;
    if (this.fortId !== undefined && this.fortBossEngaged(ctx)) {
      const v = volleyOf(ctx.physics, this.fortId);
      v.lastAt = ctx.time;
      v.lastBy = this.id;
      v.turn.set(this.id, ctx.time);
    }
    this.arrowId = proj.id;
    this.arrowProj = proj;
    if (this.squad?.turn) this.turnArrow = proj;
    this.roll = null;
    this.slotTurn = true; // (its turn runs on through the cooldown after this arrow)
    if (this.slotTo !== null) noteArrow(ctx.physics, proj as unknown as { alive(): boolean; isStuck?(): boolean }, this, this.slotTo); // (the arrow's claim: read from the world while it can hurt)
    this.arrowTo = this.landing ? this.landing.to : ctx.time;
    if (this.landing) this.landing.key = 'arrow';
    this.shot = 'release';
    this.shotT = 0;
  }

  /** Abort the draw / jab in progress: no arrow, no strike, short cooldown, reservations released. */
  /**
   * FORT — THE BOSS'S HOLD: an archer posted at a fort (EnemySpawn.fortId) starts no draw — and drops one under way (no
   * arrow leaves; an arrow already loosed flies) — while that fort's boss, in its fight, holds its allies (shared
   * `bossHoldsAlliesAt`: the Bandit King's punish windows, the duel his henchmen already honour). Matched by FORT, not
   * squad: the post archers are their own group. No fortId: exactly as before.
   */
  private bossHolds(ctx: SimContext): boolean {
    return this.fortId !== undefined && bossHoldsAlliesAt(ctx, this.fortId);
  }

  /** FORT DUEL RADIUS: is the player within ARCHER_AI.fortDuelRadius (in plan) of the body of this archer's fort's
   *  ENGAGED boss, his feet — where he last STOOD, hung or climbed — within ARCHER_AI.fortDuelHeight of the boss's feet
   *  (on the King's level)? (No fortId, no player, the boss not in his fight: false.) */
  private inBossDuel(ctx: SimContext): boolean {
    const pl = ctx.player;
    if (this.fortId === undefined || !pl || !pl.alive() || ARCHER_AI.fortDuelRadius <= 0) return false;
    for (const a of ctx.actors) {
      if (!isBossActor(a) || !a.alive() || a.bossInfo().fortId !== this.fortId || !a.bossInfo().engaged) continue;
      const b = a.bounds();
      const dx = Math.max(b.min.x - pl.pos.x, 0, pl.pos.x - b.max.x);
      const dz = Math.max(b.min.z - pl.pos.z, 0, pl.pos.z - b.max.z);
      // the height test uses WHERE HE LAST STOOD (a jump, fall, dash or wall run keeps the status he had when he stood)
      const y = volleyOf(ctx.physics, this.fortId).supportY ?? pl.pos.y;
      if (dx * dx + dz * dz < ARCHER_AI.fortDuelRadius * ARCHER_AI.fortDuelRadius && Math.abs(y - a.pos.y) <= ARCHER_AI.fortDuelHeight + 1e-9) return true;
    }
    return false;
  }
  /** FORT VOLLEY: is a living boss guarding this archer's fort IN ITS FIGHT (bossInfo().engaged)? */
  private fortBossEngaged(ctx: SimContext): boolean {
    for (const a of ctx.actors) if (isBossActor(a) && a.alive() && a.bossInfo().fortId === this.fortId && a.bossInfo().engaged) return true;
    return false;
  }
  /** Does the fort volley govern this archer's draws now (a fortId, its boss engaged)? */
  private fortVolleyLive(ctx: SimContext): boolean {
    return this.fortId !== undefined && this.fortBossEngaged(ctx);
  }
  /** FORT VOLLEY: a draw belongs to the fort's turn — while the fort's engagement is reconciled, a draw the fort does not
   *  own (its owner was culled and the fort released it, or it started outside the turn) is aborted ('volley'). */
  private fortDrawDisowned(ctx: SimContext): boolean {
    if (this.fortId === undefined) return false;
    const v = volleyOf(ctx.physics, this.fortId);
    return v.engaged && v.reconciled === v.engageId && v.drawing !== this;
  }
  /** FORT VOLLEY (settleVolley): is `id` this archer's fort? */
  fortIdIs(id: number): boolean {
    return this.fortId === id;
  }
  /** FORT VOLLEY: when its draw under way started (null: none). */
  drawStartedAt(): number | null {
    return this.shot === 'draw' ? this.drawAt : null;
  }
  /** FORT VOLLEY: drop its draw under way. */
  dropDraw(reason: keyof ArcherActor['aborts']): void {
    if (this.shot === 'draw') this.abortShot(reason);
  }
  /** FORT VOLLEY: the award — start the draw it bid for this step (the same tryDraw the draw goes through). */
  awardDraw(ctx: SimContext, P: Vec3, bow: Vec3): boolean {
    // (read at the settle, from the step's final state: a hold or a duel that began later in the step than its bid)
    if (this.bossHolds(ctx) || this.inBossDuel(ctx)) return false;
    return this.shot === 'none' && this.tryDraw(ctx, P, bow);
  }
  /** HIS WHOLE FORT KNOWS: alerted (or its position refreshed) for this engagement. */
  fortAlert(ctx: SimContext, engageId: number, at: Vec3 | null): void {
    if (this.engageSeen === engageId) return;
    this.engageSeen = engageId;
    if (at) this.notice(ctx, { ...at }, 'boss');
    else if (!this.dead && !this.retired && this.admit(ctx)) this.becomeAlert(ctx, 'boss', null); // no position: it searches
  }

  private abortShot(reason: keyof ArcherActor['aborts']): void {
    if (this.shot === 'draw') this.slotTurn = false; // a called-off draw frees its slot at once
    if (this.shot === 'draw') {
      this.aborts[reason]++;
      this.book?.cancel(this.id);
      this.unland('draw');
      this.cooldown = Math.max(this.cooldown, ARCHER_AI.abortCooldown * this.variance.cooldown);
      if (reason === 'sight') this.sightAborts++;
    } else if (this.shot === 'jab') this.unland('jab');
    if (this.shot === 'jab' || this.shot === 'jabStrike' || this.shot === 'jabRecover') this.releaseMelee();
    if (this.shot === 'release') this.cooldown = this.rng.range(ARCHER.cooldownMin, ARCHER.cooldownMax) * this.variance.cooldown;
    this.shot = 'none';
    this.shotT = 0;
    this.locked = null;
    this.aimDir = null;
    this.leanBow = null;
    this.leanYaw = 0;
    this.predicted = null;
    this.roll = null;
  }

  // ---------------------------------------------------------------- the cornered jab
  private tryJab(ctx: SimContext): void {
    if (fanHold(ctx, this)) return;
    const sq = this.squad!;
    const landAt = ctx.time + ARCHER.jabTelegraph;
    if (this.silent(ctx)) return;
    // the jab waits while its arrow is ALIVE (not on the estimate) — but no longer than the reserved interval's end + one
    // step; and while any landing is held (one landing reservation at a time)
    if (this.landing) return;
    if (this.arrowProj && this.arrowProj.alive() && ctx.time <= this.arrowTo + FIXED_DT) return;
    if (!this.mayLand(landAt - FIXED_DT, landAt)) return;
    if (!this.myTurn(ctx, ARCHER.jabTelegraph)) return;
    if (!sq.requestMelee(this.id)) return;
    this.holdsMelee = true;
    this.beginTurn(ctx, ARCHER.jabTelegraph + ARCHER_AI.jabActive);
    this.land('jab', landAt - FIXED_DT, landAt);
    this.shot = 'jab';
    this.shotT = 0;
    this.hitOnce = new HitOnce();
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: 'slash', duration: ARCHER.jabTelegraph });
  }

  private jabWedge(): Wedge {
    const c = { x: this.pos.x, y: this.pos.y + 1.0, z: this.pos.z };
    return { ...facingWedge(c, this.yaw, ARCHER_AI.jabRadius, ARCHER_AI.jabArcDeg, 0), yMin: c.y - ARCHER_AI.jabHalfHeight, yMax: c.y + ARCHER_AI.jabHalfHeight };
  }

  private jabStrike(ctx: SimContext): void {
    const w = this.jabWedge();
    ctx.events.emit('swipe', { ownerId: this.id, pos: { ...w.center }, dir: { ...w.dir }, planeNormal: swipePlaneNormal(w.dir, 10), radius: w.radius, arc: w.arc, comboIndex: 0, air: false });
    for (const t of targetsInWedge(ctx, w, hostileTo('enemy'))) {
      if (!this.hitOnce.first(t.id)) continue;
      deliverHit(ctx, t, makeHit(this, t, { kind: 'enemySlash', damage: ARCHER.jabDamage, knockback: ARCHER_AI.jabKnockback }));
    }
  }

  private releaseMelee(): void {
    if (this.holdsMelee) this.squad?.releaseMelee(this.id);
    this.holdsMelee = false;
  }

  /** Drop pending attacks and tokens; arrows already loosed keep their landing reservations (they still arrive). */
  /**
   * EMP-RETIRE (contract Actor.retire?): called by the game just before it REMOVES this archer (a fort's group re-spawned
   * on a resume): every subscription dropped, its arrow in flight cut, every claim released (melee token, its slash and
   * arrow reservations incl. the end-of-interval placeholder, the shot book, its squad slots). Safe twice; a dead archer
   * only drops what is left (nothing).
   */
  retire(ctx: SimContext): void {
    if (this.retired) return;
    this.retired = true;
    this.clearStars();
    for (const u of this.unlisten ?? []) u();
    this.unlisten = null;
    const reg = LIVE_ARCHERS.get(ctx.physics);
    if (reg?.get(this.id) === this) reg.delete(this.id);
    if (this.ownsId()) this.squad?.turn?.drop(this.id, ctx.time);
    if (this.dead) return;
    this.cutArrow();
    this.shoutIn = null;
    // ARCH-RETIRE.1 (B2): claims are released only while THIS instance holds its id in the squad — a late retire() of a
    // removed instance strips nothing of a same-id successor (the squad's and shot book's records are keyed by id)
    if (!this.ownsId()) return;
    this.releaseSquad();
    if (this.endMember && this.squad?.members.get(this.endMember.id) === this.endMember) this.squad.cancelSlash(this.endMember.id);
  }
  /** Does this instance (not a same-id successor) hold its id in its squad? */
  private ownsId(): boolean {
    return !!this.squad && this.squad.members.get(this.id) === this;
  }
  /**
   * ARCH-RETIRE.1: the ONE admission step, at the start of every path by which it can act or be seen to act (update,
   * receiveHit, notice; its listeners are registered only after it). Idempotent.
   * - A second LIVE archer with its id (the other still in the CURRENT ctx.actors, not dead, not retired, not inert) is a
   *   duplicate: the one LATER in ctx.actors order is rejected in every build before it subscribes or touches the squad,
   *   and is INERT for good. Dev and tests throw; a production build logs once.
   * - A predecessor no longer in the current sim (removed without retire()) is retired now — its arrow cut, its
   *   handlers removed, its claims released while it still owns them — before this one registers or acts.
   * Death frees the id: a corpse never blocks a replacement.
   */
  private admit(ctx: SimContext): boolean {
    if (this.admission !== 'pending') return this.admission === 'admitted';
    if (this.retired) {
      this.admission = 'inert';
      return false;
    }
    // ARCH-RETIRE.2: the owner of the id is the EARLIEST eligible same-id archer in the CURRENT ctx.actors (not dead, not
    // retired, not inert — still-untouched ones included), resolved BEFORE any registry entry, listener or effect
    const owner = ctx.actors.find((a): a is ArcherActor => a instanceof ArcherActor && a.id === this.id && !a.dead && !a.retired && a.admission !== 'inert');
    if (owner && owner !== this) {
      this.rejectAsDuplicate(ctx);
      return false;
    }
    let reg = LIVE_ARCHERS.get(ctx.physics);
    if (!reg) LIVE_ARCHERS.set(ctx.physics, (reg = new Map()));
    const prev = reg.get(this.id);
    if (prev && prev !== this) {
      // a registered same-id archer still live in the sim comes LATER in its order (this one is the owner): a duplicate;
      // one no longer in the sim (removed without retire()) is retired now, while it still owns its claims
      if (ctx.actors.includes(prev) && !prev.dead && !prev.retired && prev.admission !== 'inert') prev.rejectAsDuplicate(ctx);
      else if (!prev.retired) prev.retire(ctx);
    }
    reg.set(this.id, this);
    this.admission = 'admitted';
    if (!this.dead) this.listen(ctx); // ARCH-RETIRE.2: installed at admission, whichever entry point admitted it
    return true;
  }
  /** Its listeners (the stand-down on his death / the resume, his shuriken throws, projectile impacts): once, at admission. */
  private listen(ctx: SimContext): void {
    if (this.unlisten) return;
    this.unlisten = [
      // the run resumes (a shrine, a reload): stand down — aggro dropped, its arrow cut, back to its post and scan
      ctx.events.on('playerRespawn', () => {
        this.respawned = true;
        this.standDownForResume(this.lastCtx ?? ctx);
      }),
      ctx.events.on('playerDied', () => this.standDownForResume(this.lastCtx ?? ctx)),
      ctx.events.on('throw', (e) => {
        // (a throw belongs to the place it was let go from: from beyond a battle's edge she does not hear it land)
        if (e.ownerId === this.playerId && (e.kind ?? 'shuriken') === 'shuriken' && !this.edge(this.lastCtx ?? ctx, { id: e.ownerId, pos: e.pos })) this.playerShots.add(e.projectileId);
      }),
      ctx.events.on('projectileImpact', (e) => {
        if (e.projectileId === this.arrowId) {
          this.unland('arrow'); // its arrow resolved
          this.book?.cancel(this.id);
          this.arrowProj = null;
        }
        if (!this.playerShots.delete(e.projectileId) || e.onEntity) return;
        if (dist3(e.pos, this.pos) <= STEALTH.noiseImpact) this.distraction = { ...e.pos };
      }),
    ];
  }
  private rejectAsDuplicate(ctx: SimContext): void {
    const first = this.admission !== 'inert';
    this.admission = 'inert';
    for (const u of this.unlisten ?? []) u();
    this.unlisten = null;
    this.cutArrow();
    if (!first) return;
    const msg = `[archer] same-id live duplicate rejected: a second archer with id ${this.id} while the original is still live — it is inert (a spawn id must be unique)`;
    if (isProductionBuild()) {
      let logged = loggedDuplicates.get(ctx.physics);
      if (!logged) loggedDuplicates.set(ctx.physics, (logged = new Set()));
      if (!logged.has(this.id)) {
        logged.add(this.id);
        console.error(msg);
      }
    } else throw new Error(msg);
  }
  /** (tests) has it been retired? */
  isRetired(): boolean {
    return this.retired;
  }
  private cutArrow(): void {
    if (this.arrowProj?.alive()) this.arrowProj.cut?.();
    this.arrowProj = null;
  }
  /** Its arrow in flight cut (harmless) and that arrow's landing reservation cleared — the next draw is not held by it. */
  private cutArrowInFlight(): void {
    this.cutArrow();
    if (this.landing?.key === 'arrow') {
      this.book?.cancel(this.id);
      this.unland('arrow');
    }
  }
  /**
   * His death / the run resuming: aggro dropped (unaware, the detection meter from zero), its arrow in flight cut (harmless),
   * every claim released, back to its post and scan. Its own damage stays (a wounded archer stays wounded).
   */
  private standDownForResume(ctx: SimContext): void {
    if (this.dead || this.retired) return;
    this.cutArrow();
    this.clearStars();
    this.shoutIn = null;
    this.distraction = null;
    this.prevPlayerPos = null;
    if (this.aware !== 'unaware') this.becomeUnaware(ctx);
    else {
      this.releaseSquad();
      this.meter = 0;
      this.stim = null;
    }
  }
  private releaseSquad(): void {
    this.slotTurn = false;
    this.abortShot('lost');
    this.unland(); // death / reset: every reservation of this archer is cancelled
    this.book?.cancel(this.id);
    this.arrowProj = null;
    this.releaseMelee();
    this.squad?.release(this.id);
  }

  // ---------------------------------------------------------------- slash spacing (squad): ONE landing at a time
  /** The fixed placeholder member holding the END of this archer's landing interval (one per archer; Squad has no way to
   *  remove a member, so it stays — alive() false, invisible to tokens / rings / separation / body discovery — with its
   *  reservation cancelled whenever this archer holds no landing). */
  private end(): number {
    if (!this.endMember) {
      const self = this;
      this.endMember = { id: 1_000_000 + this.id, get pos() { return self.pos; }, alive: () => false };
      this.squad!.join(this.endMember);
    }
    return this.endMember.id;
  }
  /** May a landing over [from, to] be reserved: no squad-mate's slash within slashSpacing of it (both ends)? */
  private mayLand(from: number, to: number): boolean {
    const sq = this.squad!;
    const old = this.landing;
    if (old) {
      sq.cancelSlash(this.id);
      sq.cancelSlash(this.end());
    }
    // every squad-mate's slash at least slashSpacing from ANY instant of [from, to] (sampled finer than the spacing)
    let ok = true;
    for (let t = from; ok && t < to; t += 0.1) ok = sq.canSlash(this.id, t);
    ok = ok && sq.canSlash(this.id, to);
    if (old) {
      sq.reserveSlash(this.id, old.from);
      sq.reserveSlash(this.end(), old.to);
    }
    return ok;
  }
  private land(key: Landing['key'], from: number, to: number): void {
    this.squad!.reserveSlash(this.id, from);
    this.squad!.reserveSlash(this.end(), to);
    this.landing = { key, from, to };
  }
  /** Cancel the landing (`key` given: only if it is that one). */
  private unland(key?: Landing['key']): void {
    if (!this.landing || (key && this.landing.key !== key)) return;
    this.squad?.cancelSlash(this.id);
    if (this.endMember) this.squad?.cancelSlash(this.endMember.id);
    this.landing = null;
    if (key === undefined || key === 'arrow') this.arrowId = null;
  }
  /** Landing interval ends this archer holds (tests / debug): 0 or 1 entry. */
  landings(): number[] {
    return this.landing ? [this.landing.to] : [];
  }
  /** Landing intervals (tests / debug). */
  landingWindows(): { from: number; to: number }[] {
    return this.landing ? [{ from: this.landing.from, to: this.landing.to }] : [];
  }
  /** Squad members this archer has added (itself + its one placeholder) — never grows (tests). */
  placeholderCount(): number {
    return this.endMember ? 1 : 0;
  }

  // ---------------------------------------------------------------- body
  /** May the body move its feet from where it stands to x/z: not off its surface (> stepDown), not into a hazard? */
  private footingOk(phys: PhysicsWorld, x: number, z: number): boolean {
    const top = innerSupport(phys, x, z, this.supportY + MOVE.stepHeight + 0.05);
    if (this.supportY - top > ARCHER_AI.stepDown) return false;
    if (onCapAt(phys, x, top, z, R, H)) return false; // (#470: the full footprint on a slideTop cap — the shared probe, not the centre sample)
    return !hazardAt(phys, { x, y: top, z });
  }

  private turnBody(dt: number): void {
    this.yaw = wrapAngle(dampAngle(this.yaw, this.wantYaw, NINJA.turnRate, dt));
  }

  private integrate(ctx: SimContext): void {
    const dt = ctx.dt;
    const rooted = this.dead || this.flourish > 0 || this.standT > 0 || this.sitting || this.shot !== 'none';
    const reacting = this.react !== 'none';
    const want = rooted || reacting ? { x: 0, z: 0 } : this.wish;
    const rate = (this.grounded ? NINJA.accel : NINJA.accel * 0.5) * (reacting || this.dead ? 0.35 : 1) * dt;
    const dx = want.x - this.vel.x;
    const dz = want.z - this.vel.z;
    const l = Math.hypot(dx, dz);
    if (l <= rate) {
      this.vel.x = want.x;
      this.vel.z = want.z;
    } else {
      this.vel.x += (dx / l) * rate;
      this.vel.z += (dz / l) * rate;
    }
    // a posted archer supported by its post surface never jumps by its own choice
    if (!this.dead && !reacting && !rooted && this.steer.jump && this.grounded && !this.keepsPost()) {
      this.vel.y = NINJA.jumpSpeed;
      this.grounded = false;
    }
    if (!this.dead) {
      const before = { ...this.pos };
      const wasInHazard = hazardAt(ctx.physics, before);
      applySeparation(ctx, this, { pos: this.pos, vel: this.vel, radius: R, height: H }, this.grounded);
      // the forced-move rule for separation pushes too (airborne or not): never into a hazard it was not already in
      if (!wasInHazard && (this.pos.x !== before.x || this.pos.z !== before.z || this.pos.y !== before.y) && hazardAt(ctx.physics, this.pos)) this.pos = before;
      if ((this.pos.x !== before.x || this.pos.z !== before.z) && !this.footingOk(ctx.physics, this.pos.x, this.pos.z) && this.footingOk(ctx.physics, before.x, before.z)) this.pos = before;
      // evading a star, nobody shoves her over a battle's edge or into deep water either (Sol: a heavy did, before her own step was asked)
      if (this.evasion && (this.pos.x !== before.x || this.pos.z !== before.z) && this.starBarred(ctx, { x: before.x, y: this.supportY, z: before.z }, this.pos.x, this.pos.z)) this.pos = before;
      // never off its surface: not by steering, not by a knockback, not by a push
      if (this.vel.x !== 0 || this.vel.z !== 0) {
        const nx = this.pos.x + this.vel.x * dt;
        const nz = this.pos.z + this.vel.z * dt;
        if (!this.topExit && !this.footingOk(ctx.physics, nx, nz) && this.footingOk(ctx.physics, this.pos.x, this.pos.z)) {
          this.vel.x = 0;
          this.vel.z = 0;
        } else if (this.evasion && this.starBarred(ctx, { x: this.pos.x, y: this.supportY, z: this.pos.z }, nx, nz)) {
          // EVADING A STAR, and the way is closed now: she stops where she is, at once, and stays low for the rest of it
          this.vel.x = 0;
          this.vel.z = 0;
          this.evasion.len = 0;
        }
      }
      if (!reacting) this.turnBody(dt);
    }
    this.vel.y = applyGravity(this.vel.y, dt);
    // airborne (a launch, a fall): never INTO a hazard it is not already in — the rise stops under a kill volume, a
    // horizontal carry stops at its edge
    if (!this.grounded && !this.dead && !hazardAt(ctx.physics, this.pos)) {
      const up = { x: this.pos.x, y: this.pos.y + Math.max(0, this.vel.y) * dt, z: this.pos.z };
      if (this.vel.y > 0 && hazardAt(ctx.physics, up)) this.vel.y = 0;
      const side = { x: this.pos.x + this.vel.x * dt, y: this.pos.y + this.vel.y * dt, z: this.pos.z + this.vel.z * dt };
      if ((this.vel.x || this.vel.z) && hazardAt(ctx.physics, side)) {
        this.vel.x = 0;
        this.vel.z = 0;
      }
    }
    const body: Body = { pos: this.pos, vel: this.vel, radius: R, height: H };
    const c = ctx.physics.moveAndCollide(body, dt, { wasGrounded: this.grounded, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
    // NO-TREE: a trunk / ward TOP is no support — the shared exit slides it off (swept and judged there: its own footing
    // guard does not veto that slide until it stands on real ground again)
    if ((c.capStop || (c.grounded && isUnstandableTop(c.groundSolid))) && offTrunkTop(c, body, ctx, { home: this.topHome, shut: this.steer.closed })) this.topExit = true;
    else if (c.grounded) this.topExit = false;
    this.grounded = c.grounded;
    if (this.grounded) {
      this.supportY = this.pos.y;
      if (this.anchorPending) {
        this.anchorPending = false;
        this.post = { ...this.pos };
      }
    }
    this.steer.observeWalls(c.walls);
    if (this.dead) return;
    if (ctx.physics.inZone(this.leanBow ? bodyBox({ pos: this.pos, radius: R, height: H }) : this.bounds(), 'killVolume') || this.pos.y < ctx.level.bounds.min.y + 2) {
      this.health.damage(this.health.hp);
      this.die(ctx, false);
    }
  }

  // ---------------------------------------------------------------- view
  private reactLength(): number {
    switch (this.react) {
      case 'hurt':
        return NINJA.hurtTime;
      case 'stagger':
        return NINJA.staggerTime;
      case 'down':
        return KNOCKDOWN.down;
      case 'getUp':
        return this.launchedLanding ? LAUNCH.landGetUp : KNOCKDOWN.getUp;
      case 'launched':
        return 0.6; // ≈ its airtime (for animProgress only; it ends on landing)
      default:
        return 0;
    }
  }

  /** Knockdown state (tests / debug): 'down' | 'getUp' | null, and the immunity left. */
  knockdown(): { state: 'down' | 'getUp' | null; immune: number } {
    return { state: this.react === 'down' || this.react === 'getUp' ? this.react : null, immune: this.downImmune };
  }

  private progress(): number {
    if (this.react !== 'none') return clamp(this.reactT / this.reactLength(), 0, 1);
    switch (this.shot) {
      case 'draw':
        return clamp(this.shotT / this.drawDur, 0, 1);
      case 'release':
        return clamp(this.shotT / ARCHER.release, 0, 1);
      case 'jab':
        return clamp(this.shotT / ARCHER.jabTelegraph, 0, 1);
      case 'jabStrike':
        return clamp(this.shotT / ARCHER_AI.jabActive, 0, 1);
      case 'jabRecover':
        return clamp(this.shotT / (ARCHER.jabRecover - ARCHER_AI.jabActive), 0, 1);
      case 'none':
        break;
    }
    if (this.standT > 0) return 1 - this.standT / ARCHER_AI.standUp;
    return this.flourish > 0 ? 1 - this.flourish / ARCHER_AI.alertFlourish : 0;
  }

  private currentAnim(): AnimState {
    if (this.dead) return this.finished && this.deadTime < REWARD.finisher.duration ? FINISHED_ANIM : this.assassinated ? 'assassinated' : 'dead';
    if (this.react === 'hurt') return 'hurt';
    if (this.react === 'stagger') return 'stagger';
    if (this.react === 'launched') return 'launched';
    if (this.react === 'down') return 'knockdown';
    if (this.react === 'getUp') return 'getUp';
    switch (this.shot) {
      case 'draw':
        return 'bowDraw';
      case 'release':
        return 'bowRelease';
      case 'jab':
        return 'windup';
      case 'jabStrike':
        return 'attack';
      case 'jabRecover':
        return 'recover';
      case 'none':
        break;
    }
    if (this.standT > 0) return 'standUp';
    if (this.sitting) return 'sit';
    if (this.flourish > 0) return 'alerted';
    if (!this.grounded) return this.vel.y > 0 ? 'jump' : 'fall';
    const speed = Math.hypot(this.vel.x, this.vel.z);
    if (speed > NINJA.investigateSpeed + 0.5) return 'run';
    if (speed > 0.3) return 'walk';
    if (this.aware === 'suspicious' || this.aware === 'searching') return 'suspicious';
    return this.drilling() ? 'drill' : 'idle';
  }
  /** She trains only unaware, at her post and facing postYaw: never on her way home or while turning. */
  private drilling(): boolean {
    return this.drills && this.aware === 'unaware' && !this.returning && distXZ(this.pos, this.post) <= 0.4 && Math.abs(angleDiff(this.yaw, this.postYaw)) < 0.2;
  }

  private updateAnim(dt: number): void {
    const a = this.currentAnim();
    const now = this.lastCtx?.time ?? 0;
    if (a !== this.anim) {
      this.anim = a;
      this.animTime = a === 'drill' ? now : 0;
    } else {
      this.animTime = a === 'drill' ? now : this.animTime + dt;
    }
  }

  view(): CharacterView {
    const bowing = this.shot === 'draw' || this.shot === 'release';
    const v: CharacterView = {
      id: this.id,
      kind: 'ninja',
      ninjaClass: 'archer',
      pos: { ...this.pos },
      vel: { ...this.vel },
      yaw: this.yaw,
      anim: this.anim,
      animTime: this.animTime,
      animProgress: this.dead ? clamp(this.deadTime / NINJA.corpseTime, 0, 1) : this.progress(),
      comboIndex: 0,
      charge: 0,
      grounded: this.grounded,
      wallNormal: null,
      climbDir: null,
      height: H,
      hp: this.health.hp,
      maxHp: this.health.max,
      invulnerable: false,
      hitFlash: this.health.flash01,
      awareness: this.aware,
      hidden: false,
      // the bow's aim (unit, pitch included) while drawing / releasing — see the contract note in the report
      aim: bowing && this.aimDir ? { ...this.aimDir } : null,
      targetId: this.aware === 'alert' && !this.dead ? this.playerId : null,
      ...(this.shot === 'draw' ? { telegraph: 'shoot' as const } : this.shot === 'jab' ? { telegraph: 'slash' as const } : {}),
      ...(this.leanBow ? { leanOverBow: { ...this.leanBow }, yaw: this.leanYaw } : {}),
    };
    // A-FINISH (CharacterView.finishable / wounded, contract addition pending): typed through a cast until it lands
    const fv = v as CharacterView & { finishable?: boolean; wounded?: boolean };
    fv.finishable = this.finishable();
    fv.wounded = this.wounded();
    const starEvade = this.lastCtx && starEvadeView(this.starGuard, this.lastCtx.time);
    if (starEvade) v.starEvade = starEvade;
    return v;
  }
}

/**
 * Support under the body's INNER half (centre + corners at R/2): the highest ground there. A body whose inner half has
 * lost its support is about to slide off the edge (the outer corners alone do not hold it up for long).
 */
function innerSupport(phys: GroundAsked, x: number, z: number, fromY: number): number {
  let y = -Infinity;
  for (const [sx, sz] of [
    [0, 0],
    [-R / 2, -R / 2],
    [R / 2, -R / 2],
    [-R / 2, R / 2],
    [R / 2, R / 2],
  ]) y = Math.max(y, phys.groundHeight(x + sx, z + sz, fromY).y);
  return y;
}

/** The routes an archer's post watches (`EnemySpawn.watch`; absent = none). */
export function watchOf(spawn: EnemySpawn): Vec3[] {
  return spawn.watch?.map((p) => ({ ...p })) ?? [];
}

/** canHear with the noise radius scaled (a seated guard hears less). */
function hearsWithin(listener: Vec3, source: Actor, mul: number): boolean {
  const r = stealthOf(source).noiseRadius * mul;
  if (r <= 0) return false;
  const b = source.bounds();
  return Math.hypot((b.min.x + b.max.x) / 2 - listener.x, (b.min.y + b.max.y) / 2 - listener.y - 1, (b.min.z + b.max.z) / 2 - listener.z) <= r;
}

/** Where the horizontal ray from `o` along the unit `f` enters and leaves the box, seen from above (m); null: it passes by. */
function crossXZ(b: Box3, o: Vec3, f: { x: number; z: number }): { from: number; to: number } | null {
  let from = -Infinity;
  let to = Infinity;
  for (const k of ['x', 'z'] as const) {
    if (Math.abs(f[k]) < 1e-9) {
      if (o[k] < b.min[k] || o[k] > b.max[k]) return null;
      continue;
    }
    const a = (b.min[k] - o[k]) / f[k], c = (b.max[k] - o[k]) / f[k];
    from = Math.max(from, Math.min(a, c));
    to = Math.min(to, Math.max(a, c));
  }
  return from <= to ? { from, to } : null;
}

/** Horizontal distance from point `p` to the segment a→b. */
function segPointDistXZ(a: Vec3, b: Vec3, p: Vec3): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const l2 = dx * dx + dz * dz;
  const t = l2 > 1e-9 ? clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / l2, 0, 1) : 0;
  return Math.hypot(a.x + dx * t - p.x, a.z + dz * t - p.z);
}

/** EnemyFactory for archers (wire it as byClass({ blade: createNinja, archer: createArcher, … })). Actor id = spawn.id. */
export const createArcher = (spawn: EnemySpawn, level: Level, deps: EnemyDeps): ArcherActor => new ArcherActor(spawn, deps, level);

export const isArcher = (a: Actor): a is ArcherActor => a instanceof ArcherActor;

/** Fixed-step seconds → steps (tests). */
export const steps = (s: number): number => Math.round(s / FIXED_DT);
