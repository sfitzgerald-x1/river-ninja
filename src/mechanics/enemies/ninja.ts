// Red enemy ninja (3D): body, awareness FSM, squad combat (melee + throw), reactions. Plan §4.
// Senses the player ONLY through shared/perception (canSee / canHear) or positions communicated through notice();
// it never reads the player's live position otherwise. Deals every hit through shared/damage deliverHit.
// Numbers come from shared/tuning NINJA / MOVE; NINJA_AI holds the few behaviour timings the table does not cover.
import type { Actor, AnimState, Awareness, CharacterView, EnemySpawn, HitInfo, Level, ProjectileLike, SimContext, SurfaceKind } from '../../core/contract';
import { arrivedInAct, battleOf, closedGround, edgeBetween, feetOfThrow, inArena, onActiveGround, standsBy, wrongSide } from '../shared/battle';
import { TURN } from '../shared/turn';
import { ACTIVATION, BODY_SIZE, FIXED_DT } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { angleDiff, boxesOverlap, clamp, dampAngle, dist3, distXZ, forwardFromYaw, norm3, Rng, sub3, wrapAngle, yawOf, boxCenter, boxContains } from '../../core/math';
import { bodyBox, type Body } from '../../core/physics';
import { deliverHit, Health, launchOf, makeHit, NO_HIT, type HitResultEx } from '../shared/damage';
import { bodyNearby } from '../shared/rest';
import { hasCorpse, isEnemyActor, throwShuriken, type AlertReason, type CorpseActor, type EnemyActor, type EnemyDeps } from '../shared/enemy';
import { clearPath, deg, facingWedge, HitOnce, hostileTo, swipePlaneNormal, targetsInWedge, type Wedge } from '../shared/hitbox';
import { applyGravity, arriveOnCap, isUnstandableTop, offTrunkTop, placeOnGround, supportOnCap } from '../shared/kinematics';
import { applySeparation, passesThroughBodies } from '../shared/separation';
import { isPlayerActor } from '../shared/player';
import { inPicture, assassinationOpening, investigatingAssassination, inRearArc, REAR_STARTLE, canHear, canSee, detectionRate, isPhased, isUnawareForAssassination, sensesWaiting, springsWaiting, stealthOf, walkerSpeed, type Sighting, type SpringCause } from '../shared/perception';
import { denseDepth } from '../shared/growth';
import { chestOf, isStairGuard, yawToward } from '../shared/targeting';
import { clearStarGuard, makeStarGuard, starEvadeView, type StarEvasion, type StarThrow } from '../shared/starGuard';
import { COMBAT, KNOCKDOWN, LAUNCH, MOVE, NINJA, REWARD, STAR, STEALTH } from '../shared/tuning';
import { earsFor } from './ears';
import { cutOffFor } from './cutOff';
import { drillOrder } from './drillYard';
import { fanRun } from './tideFan';
import { INDOORS, indoorPlanner, indoorsOn, IndoorWay, underRoof } from './indoorWay';
export { INDOORS, indoorPlanner };
import { climbBody, CLIMB, validateClimb, type BodyTest, type ClimbPlan } from './climb';
import { GROUND, hopPose, kickPose, kickSweep, navFor, PURSUIT, routeTicket, surfaceAt, sweptHazard, type NavLink } from './nav';
import { HOLD, squadFor, type Squad, type SquadMember } from './squad';
import { slashReach, swipeReach, TACTICS } from './tactics';
import type { WayPlanner } from '../shared/wayOnFoot';
import { footPlanner, mayWalk, RouteLook, Trail, WAY, WayHome } from './wayHome';
import { starFree, starPlace, starWay, type StarBounds, type StarOwed, type StarRoll } from './starRed';
import { groundTopY, hazardAt, innerSupport, JUMP_CLEARANCE, safeFooting, safeTravel, STEER, Steering, type SteerResult, surfaceTravel, canWalk } from './steer';

const R = BODY_SIZE.ninja.radius;
const H = BODY_SIZE.ninja.height;

/** Behaviour timings not in the tuning table (plan §4 states them). */
export const NINJA_AI = {
  patrolPause: 1.5, // s at each patrol point
  suspiciousPause: 0.6, // s: turn to the stimulus before walking to it
  alertFlourish: 0.4, // s: 'alerted' reaction (rooted)
  lookSweep: 1.1, // s between yaw sweeps while investigating / searching
  lookSweepDeg: 70, // yaw sweep amplitude
  hitRevealRange: 4, // m: a hit from an attacker this close that the ninja can see reveals its position
  hitTraceBack: 8, // m: otherwise the ninja looks this far back along the blow's direction (stopped by walls)
  respawnJump: 6, // m: the perceived player moving this far in one step is a respawn / teleport (target lost)
  investigateCap: 25, // s: hard cap on walking to one investigation / search goal
  returnCap: 40, // s: hard cap on walking back to one post / patrol point
  cutOffArrive: 0.6, // m from the point it is to hold (enemies/cutOff.ts) within which it stands
  // GUARD BOX (EnemySpawn.guardBox: a guard who stays on his own ground; the Lead's rules). A player beyond the box and out
  // of reach from inside it: he is faced from the edge for guardEdgeHold, then the blade walks home; guardLapse later he is
  // no longer noticed, in plain view or not (a noticed player does not heal). It throws at him out there only within
  // guardAnswer of being hurt by him.
  guardEdgeHold: 4, // s
  guardLapse: 8, // s
  guardAnswer: 3, // s
  // THE RESERVE (EnemySpawn.reserve; the Lead's rules): what ends the holding back besides the seconds and the others' death
  reserveNear: 4, // m (XZ) from one that holds back (nor is one this near him chosen) …
  reserveBand: 3, // m: … within this height
  reserveMiss: 2, // m: the player's projectile strikes a solid this close to one's body
  gateStep: 7, // m he may move in one step and still have gone through what lies between (a Phase step is 6 m); more is a respawn
  gateArrive: 1.5, // m from the spot a gate called it to: it is there, and begins to look for him
  giveUpTime: 6, // s of walking without net progress before an investigation / search / return gives up
  netProgress: 0.5, // m the distance to a travel goal must shrink to count as progress
  unreachableTime: 2, // s without progress toward the player → hold and throw
  footTime: 5, // s an attempt to reach him on foot instead of by a climb lasts from the last metre it got nearer than ever before…
  footMax: 12, // …and s it may last at all
  unreachableRetry: 3, // s as an "unreachable" thrower before trying to path again
  overheadRate: 6, // the player standing overhead (roof / cliff / crate) counts as no progress this many times faster
  progressStep: 1, // m the distance to the player must shrink to count as progress
  meleeLevel: 1.0, // |Δy| of the feet allowed for a slash
  lungeStop: 0.9, // m (centre to centre): the lunge never carries closer than this
  slashTiltDeg: 15, // swipe event plane tilt (diagonal cut)
  throwAbortCooldown: 1.1, // s before a thrower whose shot was blocked tries again
  perchMarginDeg: 3, // a thrower backs off until a perched player is this far inside the vision cone's vertical limit
  closeTurnGain: 18, // yaw damping gain while a heard player circles within closeTurnRange (default NINJA.turnRate)
  closeTurnRange: 2, // m
  // RESTING (EnemySpawn.rest 'sit'): a seated ninja's relaxed senses and its stand-up
  alertUpDeg: 55, // vision cone's upward limit while alert / searching (unaware: NINJA.visionUpDeg 30°)
  sitVisionMul: 0.6, // × vision range while seated (hearing unchanged)
  sitHalfAngleDeg: 40, // vision half-angle while seated (standing: NINJA.visionHalfAngleDeg)
  sitStandAfter: 1, // s of continued suspicion before a seated ninja stands up to investigate
  habitRadius: 1.5, // m: an impact this close to a point the guard inspected in the last habitMemory s is "the same spot"
  habitMemory: 30, // s
  habitScanAfter: 3, // the Nth same-spot impact within habitMemory makes it scan back along the projectile's path…
  habitScanTime: 2, // …for this long (it stands and faces that line; then looks around there and gives up as usual)
  glanceTime: 0.5, // s a same-spot impact turns its head (the yaw) without restarting anything
  standUpTime: 0.7, // s rooted getting up (on alert, or after sitStandAfter): no move, attack or token; it can be hit
  ambushTell: 0.6, // s: the 'ambush' event's tell — the RISE out of the cover ('standUp'), counted in frames
  ambushNoStrike: 0.8, // s after the 'ambush' event before any ambusher may START a strike (contract)
  ambushFound: 2, // m (XZ; within ambushDy vertically): a player this close to a still-hidden ambusher has FOUND it
  ambushKeep: 3, // m: a found ambusher stays passive while the player remains this close
  ambushDy: 3, // m: vertical window of the road trigger and of discovery
  // m: an ambusher whose feet stand MORE than this above its road trigger's point rises ALERT on where the trigger found
  // him, even unseen (the Lead's ruling on K3, narrowed to its cause): a SUSPICIOUS ninja posted above the road it guards
  // does not get down to investigate — it walks to the lip over the point and stands there, out of sight of a player under
  // it. 1.5 m = TACTICS.pushMaxDrop (the deepest drop a ninja is moved over without choosing it); K3's deck is 3.2 m over its
  // trigger. Every other ambush rises exactly as before (suspicious on the road point when it has no sight).
  ambushAlertAbove: 1.5,
  seatedHeight: 1.15, // m: the hit box top while seated and in the first half of the stand-up (S45)
  bodySightRange: 12, // m: a squad-mate's corpse in view this close is discovered
  bodyFoundRange: 2, // m (3D): the body alarm needs real arrival this close, with a clear line to the body
  bodySearchMul: 2, // a body search lasts NINJA.searchTime × this
  footstepWalk: 0.32,
  footstepRun: 0.24,
} as const;

/** Source ranks of a known player position: at equal observation time a higher rank wins. */
export const KNOW = { relayed: 0, hit: 1, heard: 2, sight: 3 } as const;

/** Rise above which the player counts as "overhead" (out of jump reach). */
const OVERHEAD = JUMP_CLEARANCE + 0.3;


type Action = 'none' | 'windup' | 'strike' | 'recover' | 'throwWindup' | 'throwRelease' | 'hurt' | 'stagger' | 'backstep' | 'climbJump' | 'climb' | 'hang' | 'mantle' | 'hop' | 'dropOut' | 'fall' | 'standUp' | 'kick' | 'down' | 'getUp' | 'launched' | 'starRoll' | 'starParry';
/** An attack of his, from the first step of its warning to the end of its recovery. */
const ATTACK: ReadonlySet<Action> = new Set<Action>(['windup', 'strike', 'recover', 'throwWindup', 'throwRelease']);

const HAZARD_ZONES = ['deepWater', 'killVolume'] as const;
/**
 * How far a body box must still move horizontally (along one axis) to leave the UNION of the zone boxes `zs` (v4.3
 * S-a): per axis direction, the translation that clears every zone ahead of it whose cross-range the body overlaps
 * (conservative: gaps between zones are ignored); the shortest of the four. 0 when it overlaps none of them.
 */
const exitUnion = (b: Box3, zs: readonly Box3[]): number => {
  if (!zs.some((z) => boxesOverlap(b, z))) return 0;
  const along = (lo: 'x' | 'z', other: 'x' | 'z', sign: 1 | -1): number => {
    let need = 0;
    for (const z of zs) {
      if (b.max[other] <= z.min[other] || b.min[other] >= z.max[other]) continue; // not in the way along this axis
      const t = sign > 0 ? z.max[lo] - b.min[lo] : b.max[lo] - z.min[lo];
      if (t > need) need = t;
    }
    return need;
  };
  return Math.min(along('x', 'z', 1), along('x', 'z', -1), along('z', 'x', 1), along('z', 'x', -1));
};
/**
 * The ground under a body's WHOLE footprint, as the engine grounds a body (v4.3 ruling): the highest solid top the
 * footprint AABB overlaps below the feet, or the terrain under its centre / corners — no point samples for solids
 * (a 0.2 m beam under a body standing off its centre still counts). -Infinity when there is none.
 */
const footprintGround = (phys: SimContext['physics'], pos: Vec3): number => {
  const eps = 1e-6;
  let g = -Infinity;
  for (const [sx, sz] of [[0, 0], [-R, -R], [R, -R], [-R, R], [R, R]]) g = Math.max(g, phys.terrainHeight(pos.x + sx, pos.z + sz));
  const col: Box3 = { min: { x: pos.x - R + eps, y: pos.y - 100, z: pos.z - R + eps }, max: { x: pos.x + R - eps, y: pos.y + 0.05, z: pos.z + R - eps } };
  for (const sd of phys.querySolids(col)) if (sd.box.max.y <= pos.y + 0.05 && sd.box.max.y > g) g = sd.box.max.y;
  return g;
};
/** One counter for the ambush's evidence order (a discovery vs. the player's hits on others), across all blades. */
let ambushSeq = 0;
const mixedWarned = new WeakMap<object, Set<number>>();
/** One dev warning per (sim, group) when a blade ambush group also holds ambush-marked members of another class. */
const warnMixedAmbush = (ctx: SimContext, groupId: number): void => {
  // EXPLICIT ambush metadata only (v5.2): the actor's level spawn carries `ambush`, or the actor declares an
  // `ambushGroup` marker — never the mere existence of a method
  const spawns = ctx.level.spawns?.enemies ?? [];
  const other = ctx.actors.some((a) => {
    if (a instanceof NinjaActor) return false;
    const marker = (a as { ambushGroup?: unknown }).ambushGroup;
    if (typeof marker === 'number') return marker === groupId;
    const sp = spawns.find((e) => e.id === a.id);
    return !!sp && sp.groupId === groupId && !!sp.ambush;
  });
  if (!other) return;
  let seen = mixedWarned.get(ctx.physics);
  if (!seen) mixedWarned.set(ctx.physics, (seen = new Set()));
  if (seen.has(groupId)) return;
  seen.add(groupId);
  console.warn(`[enemies] ambush group ${groupId} mixes blades with another class: not supported — the blades spring as their own group`);
};
/** s a launched blade's descent may be held above a hazard before the guard lets it fall (v5.2). */
const LAUNCH_HOLD_MAX = 0.3;
/**
 * How much of a body's footprint square (centred at `pos`) rests on solid tops at height `topY` (m²; overlapping tops
 * may count twice — only compared with itself). The measure of INWARD motion from a lip (v5.6): a move that keeps or
 * grows it is moving onto the support, not off it.
 */
const supportOverlap = (phys: SimContext['physics'], pos: Vec3, topY: number): number => {
  const q: Box3 = { min: { x: pos.x - R, y: topY - 0.02, z: pos.z - R }, max: { x: pos.x + R, y: topY + 0.02, z: pos.z + R } };
  let a = 0;
  for (const sd of phys.querySolids(q)) {
    if (Math.abs(sd.box.max.y - topY) > 0.02) continue;
    const w = Math.min(q.max.x, sd.box.max.x) - Math.max(q.min.x, sd.box.min.x);
    const d = Math.min(q.max.z, sd.box.max.z) - Math.max(q.min.z, sd.box.min.z);
    if (w > 0 && d > 0) a += w * d;
  }
  return a;
};
/**
 * E-SLEEP (core ACTIVATION): the Sim updates a sleeping-eligible actor every step within ACTIVATION.full (60 m) of
 * the player, every ACTIVATION.thinEvery-th step out to ACTIVATION.dormant (120 m; ctx.dt = the time since its last
 * update), not at all beyond (waking within dormant − hysteresis, 110 m).
 */
/**
 * E-SLEEP.3 — the OWNER of a spawn id (stateless, as boss/shared/liveIds.ts): the FIRST actor with it in sim order
 * (`ctx.actors`) that is not dead (its actual death, never `alive()`), not retired and not rejected. A death, a retire
 * or a removal from the sim frees the id at once; the earlier-inserted actor is the original, whichever is touched first.
 */
function idOwner(ctx: SimContext, id: number): Actor | null {
  for (const a of ctx.actors) {
    if (a.id !== id) continue;
    const c = a as Actor & { idDead?: () => boolean; inert?: boolean; retired?: boolean };
    if (typeof c.idDead === 'function' && !c.retired && !c.inert && !c.idDead()) return a;
  }
  return null;
}
/** Ids whose duplicate was already logged, per simulation (a production build logs each once). */
const loggedDuplicates = new WeakMap<object, Set<number>>();
function isProductionBuild(): boolean {
  const env = (import.meta as unknown as { env?: { PROD?: boolean } }).env;
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  return env?.PROD === true || proc?.env?.NODE_ENV === 'production';
}
/** The finisher HitKind (contract addition pending). */
const FINISHER_KIND = 'finisher';
/** The victim's 'finished' anim (contract addition pending). */
const FINISHED_ANIM = 'finished' as AnimState;

export const SLEEP = {
  /** m: an ambusher sleeps only if its whole trigger lies within this of it — then whenever the player can fire the
   *  trigger he is inside the full-rate radius (the trigger is never evaluated at the thin rate). */
  ambushReach: ACTIVATION.full - 5,
  arenaMargin: 2, // m around a fort courtyard: an arena post
  fireNear: 1.5, // m beyond a burning patch's radius (+ body radius): close enough to keep it awake
  sleptCap: 30, // s: at most this much slept time is credited to its cooldowns on waking
} as const;

/** Can this shuriken still hit him: in flight, not stuck, not yet past him? */
function shotLive(q: ProjectileLike, him: Actor | null): boolean {
  if (!q.alive() || !him) return false;
  const v = q.view(), c = chestOf(him);
  return !v.stuck && (c.x - v.pos.x) * v.vel.x + (c.z - v.pos.z) * v.vel.z > -0.5 * Math.hypot(v.vel.x, v.vel.z);
}
const isHazardKind = (k: string): boolean => (HAZARD_ZONES as readonly string[]).includes(k);
const unionBoxes = (a: Box3, b: Box3): Box3 => ({
  min: { x: Math.min(a.min.x, b.min.x), y: Math.min(a.min.y, b.min.y), z: Math.min(a.min.z, b.min.z) },
  max: { x: Math.max(a.max.x, b.max.x), y: Math.max(a.max.y, b.max.y), z: Math.max(a.max.z, b.max.z) },
});
export type NinjaRole = 'none' | 'patrol' | 'guard' | 'return' | 'investigate' | 'search' | 'chase' | 'melee' | 'ring' | 'throw' | 'hold' | 'climb';

export interface NinjaDebug {
  meter: number;
  awareness: Awareness;
  role: NinjaRole;
  action: Action;
  /** Eye position and the current yaw (vision cone). */
  eye: Vec3;
  yaw: number;
  visionRange: number;
  halfAngleDeg: number;
  /** canSee succeeded this step. */
  seen: boolean;
  /** canSee or canHear succeeded this step. */
  perceived: boolean;
  lastKnown: Vec3 | null;
  stimulus: Vec3 | null;
  post: Vec3;
  /** Seconds until this ninja shouts to its group, or null. */
  shoutIn: number | null;
  /** > 0 for a moment after the shout (debug ring). */
  shoutFlash: number;
  unreachable: boolean;
  holdsMelee: boolean;
  holdsThrow: boolean;
  slot: Vec3 | null;
  following: boolean;
  /** Squad-mates whose corpses this ninja has already reacted to. */
  bodiesSeen: number[];
  holdsClimb: boolean;
  /** Why it last went alert (also sent as `awareness.reason`; searching / unaware carry the episode's reason). */
  alertReason: AlertReason | null;
  flinchImmunity: number;
  /** The goal handed to steering on the last step (null: none). */
  goal: Vec3 | null;
  climbBlockedT: number;
  /** Pursuit: the planned links (kinds + starts) and the manoeuvre in progress. */
  pursuit: { kind: string; start: Vec3; end: Vec3 }[] | null;
  footing: number;
  /** Patrol route (null: guard / gave the route up) and the point it is heading for. */
  route: Vec3[] | null;
  routeIdx: number;
  groupId: number;
}

/**
 * Ninjas of this Sim that were in (or may enter) a kinematic manoeuvre this step: the set is rebuilt once per step from
 * the ninjas' pursuit state (any ninja with a pursuit role or in a manoeuvre), so walkers do not scan every actor.
 */
const kinCache = new WeakMap<object, { t: number; list: NinjaActor[] }>();
/** Per-squad rim-arrival timestamps (by target surface id) so at most 3 reds come over a multi-floor rim inside any 2 s. */
const rimCrestLog = new WeakMap<object, Map<number, number[]>>();
function manoeuvringIn(ctx: SimContext): NinjaActor[] {
  let c = kinCache.get(ctx.physics);
  if (!c || c.t !== ctx.time) {
    const list: NinjaActor[] = [];
    for (const a of ctx.actors) if (a instanceof NinjaActor && a.alive() && a.mayManoeuvre()) list.push(a);
    c = { t: ctx.time, list };
    kinCache.set(ctx.physics, c);
  }
  return c.list;
}

/** Health of a red who is one of many (EnemySpawn.fodder, not in the contract yet): at most so much. */
export const FODDER_HP = 20;

/** GUARD BOX helpers: XZ only, edges inside. */
const insideBox = (p: Vec3, b: Box3): boolean => p.x >= b.min.x && p.x <= b.max.x && p.z >= b.min.z && p.z <= b.max.z;
const clampToBox = (p: Vec3, b: Box3): Vec3 => ({ x: clamp(p.x, b.min.x, b.max.x), y: p.y, z: clamp(p.z, b.min.z, b.max.z) });

export class NinjaActor implements EnemyActor {
  readonly id: number;
  readonly kind = 'ninja' as const;
  readonly faction = 'enemy' as const;
  /** Set by WallWave while held on a slideTop wall top as its sign; skips offTrunkTop (Perf bd4499b5, Garrison 85b9119c). */
  pinnedOnWall = false;
  /** A scripted tide drop owns the footfall; free wall waves still land through physics. */
  ledDrop = false;
  readonly groupId: number;
  readonly health = new Health(NINJA.hp);
  pos: Vec3;
  vel: Vec3 = { x: 0, y: 0, z: 0 };
  yaw: number;

  private readonly rng: Rng;
  private readonly steer: Steering;
  /** Guard post. A place where it merely gave up on the way there never becomes it (wayHome.ts). */
  private post: Vec3;
  private readonly postYaw: number;
  private patrolRoute: Vec3[] | null;
  private routeIdx = 0;
  private routePause = 0;
  private routeFails = 0;

  // body
  private placed = false;
  private grounded = false;
  private surface: SurfaceKind = 'terrain';
  private wantYaw: number;
  private forceVel: Vec3 | null = null;
  private footT = 0;

  // perception / awareness
  private aware: Awareness = 'unaware';
  /** Respawn detection (S9): the player's position last step, and a 'playerRespawn' seen on the bus. */
  private prevPlayerPos: Vec3 | null = null;
  private prevPerceivedAt = -Infinity;
  /** Unseen while his stealth profile hid him (phased / hidden / untargetable) since the last sighting (S5b). */
  private lostToStealth = false;
  /** EnemySpawn.ambush: lies in wait in cover (contract), passive until its group springs. */
  readonly ambush: { at: Vec3; radius: number } | null;
  readonly spawnPos: Vec3;
  /** EnemySpawn.guardBox (else null: every rule below is off). */
  private readonly guardBox: Box3 | null;
  /** EnemySpawn.reserve (else null: nothing of the reserve's rules runs). */
  private readonly reserve: { hold: number; joinAfter: number } | null;
  /** THE GATE'S CALL (EnemySpawn.alarm): its gates; the spot he crossed at, until it has acted on it; `gateSpent`: called, and not back at its post and calm since. */
  private readonly alarm: readonly Box3[] | null;
  private gateAt: Vec3 | null = null;
  private gateBox: Box3 | null = null;
  /** His way in this step, and the time it was read. */
  private readonly gateFrom: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly gateTo: Vec3 = { x: 0, y: 0, z: 0 };
  private gateAsked = -Infinity;
  /** Was he in stealth at the end of the last step asked about, and does this step's way count as in stealth? */
  private quietThen = false;
  private quietWay = false;
  private gateSpent = false;
  /** Sent to that spot: the clock that lets an unseen player go waits until it is there, or until this time. */
  private calledTo: Vec3 | null = null;
  private calledUntil = 0;
  /** s he has been noticed while beyond the box and out of reach. */
  private guardOut = 0;
  /** Noticed out there for long enough: he is ignored until he comes in, comes within reach, hurts it, or is lost to it. */
  private guardIgnores = false;
  private guardUnseen = 0;
  /** It has let him go (however): a squad-mate's word about a player none of them can reach never wakes it again. */
  private guardLetGo = false;
  /** Sim time he last hurt it. */
  private guardHurtAt = -Infinity;
  /** Lying in wait (not yet sprung): still and crouched, blind to sight, ordinary noise and its group's shouts. */
  private lurking: boolean;
  /** The player FOUND it (within ambushFound; kept while within ambushKeep): passive, and the opening. */
  private found = false;
  /** Order of discovery vs. the player's hits on others (one counter, see ambushSeq): a hit AFTER discovery releases it. */
  private foundSeq = 0;
  private playerHitOtherSeq = 0;
  /** Frames of the rise (the tell) left — ONE counted transition, never a time comparison (bandit reference). */
  private riseFrames = 0;
  /** Sim time of the tick it sprang on (its rise counts from the NEXT tick). */
  private springTime = -Infinity;
  /** (the Lead's ruling: an ambush that springs knows where he is) the player's position when the road trigger sprang
   *  this member's group; its rise ends ALERT on it. Null: rises as before (a found member, a spring by a blow). */
  private springKnow: Vec3 | null = null;
  /** No strike may START before this sim time (the spring + NINJA_AI.ambushNoStrike). */
  private ambushStrikeAt = -Infinity;
  /** Still lying in wait (hidden, found, or in the tell): blind to sight, ordinary noise and shouts. */
  inAmbush(): boolean {
    return !this.dead && (this.lurking || this.riseFrames > 0);
  }
  ambushPhase(): 'hidden' | 'found' | 'rise' | 'none' {
    return this.lurking ? (this.found ? 'found' : 'hidden') : this.riseFrames > 0 ? 'rise' : 'none';
  }
  /** E-RESUME: a playerDied / playerRespawn was heard (set by the event; the next update stands down). */
  private standDownPending = false;
  /** E-RESUME: a sprung, unresolved ambusher walking back to its hide; it lies in wait again on arrival. */
  private rearm = false;

  private listening = false;
  private unlisten: (() => void) | null = null;
  /** Id of the (living) player actor this ninja is fighting (view().targetId while alert). */
  private playerId: number | null = null;
  private meter = 0;
  private seen = false;
  /** When it last really saw him (`seen` is cleared as each step's perception begins; a call or a shout is no sight). */
  private sawAt = -Infinity;
  private heard = false;
  private sighting: Sighting | null = null;
  private sinceSeen = Infinity;
  /** Last OBSERVED (seen / heard) or communicated player position, and the velocity seen with it. */
  private lastKnown: Vec3 | null = null;
  private lastKnownVel: Vec3 = { x: 0, y: 0, z: 0 };
  private lastKnownTime = -Infinity;
  private lastKnownRank: number = KNOW.relayed;
  private stim: Vec3 | null = null;
  private suspPause = 0;
  private startleUntil = 0;
  rearInquiry?: 'heard' | 'seen';
  private sprung = false;
  private suspTime = 0;
  private arrived = false;
  private lookT = 0;
  private lookBase = 0;
  // S44 distraction habituation: impact points this guard went to inspect, repeats there, a glance and a scan
  private inspected: { pos: Vec3; time: number; repeats: number[] }[] = [];
  private glanceT = 0;
  private glanceYaw = 0;
  private scanT = 0;
  private scanYaw = 0;
  private lastScan = -Infinity;
  private lookSide: 1 | -1 = 1;
  private searchT = 0;
  private returning = false;
  /** THE WAY HOME of one that was stuck on its straight way there (wayHome.ts); null: it was not. An alert, a noise, a call or its death ends it. */
  private wayHome: WayHome | null = null;
  /** The way it came since it left its post or its patrol (null: it has never been away). */
  private trail: Trail | null = null;
  /** Makes its planner when it asks for the first time in a way home (tests hand in their own). */
  wayPlanner: (phys: SimContext['physics']) => WayPlanner = footPlanner;
  private flourish = 0;
  private shoutIn: number | null = null;
  private shoutFlash = 0;
  // net progress toward a travel goal (investigate / search / return / patrol)
  private travelGoal: Vec3 | null = null;
  private travelBest = Infinity;
  private travelT = 0;
  private travelDeadline = 0;
  private detourAnchor: Vec3 | null = null;
  private detourBest = 0;
  // on its straight way home (getsNoNearer): how near to its goal it has been, since when, and the end of the step in which that was last looked at
  private homeBest = Infinity;
  private homeSince = 0;
  private homeSeen = -Infinity;
  /** its last walking step was none: it made way for a mate (yieldsTo) */
  private yielded = false;

  private episodeReason: AlertReason = 'sight';
  // pursuit (v3): the planned route through the parkour space and the manoeuvre in progress
  private route: NavLink[] | null = null;
  private routeAt = -Infinity;
  private routeTo = GROUND - 1;
  private routePending = false;
  private link: NavLink | null = null; // the manoeuvre in progress (or being approached)
  private linkFrom: Vec3 = { x: 0, y: 0, z: 0 };
  /** True while pursuing a multi-floor route (≥ 2 up-links): allows PURSUIT.multiFloorInTransit (4) from ground + anyone already on lower platforms. */
  private multiFloorClimb = false;
  // B14: ONE approach watchdog per pursuit episode (target surface): same-target replans do not refresh it — only real
  // net progress toward a take-off, a commitment, or a changed target surface does
  private apprT = 0;
  // E2: the leg-cut immunity after getting up; the sprint-attack push in progress
  private downImmunity = 0;
  /** The current get-up's length: KNOCKDOWN.getUp after a leg cut, LAUNCH.landGetUp after landing from a launch. */
  private getUpTime: number = KNOCKDOWN.getUp;
  /** How long a launch's descent has been held above a hazard, and whether the guard was released (it falls). */
  private launchHeld = 0;
  private launchGuardOff = false;
  /** NOTREE: the shared offTrunkTop forced this body off an un-standable top and it has not yet stood on real ground:
   *  its exit was swept and judged there, so the blade's own footing guards do not veto that forced slide. */
  private topExit = false;
  /** Air hits taken during the current launch (LAUNCH.juggleMax of them still lift it). */
  private juggles = 0;
  private push: { dir: Vec3; from: Vec3; len: number; t: number; support: number; stuck: number } | null = null;
  // the back-step's last position and frames without actual progress (v4.2 S3)
  private backstepPrev: Vec3 = { x: 0, y: 0, z: 0 };
  private backstepStuck = 0;
  private apprBest = Infinity;
  private apprTo = GROUND - 2;
  /** This step's distance to its up link's take-off while approaching one (squad ranking, B14). */
  upD = Infinity;
  upAt = -Infinity;
  /** Last tick this blade held a climb token (the approach snapshot reads the previous tick's value, v4.1 S2). */
  climbHeldAt = -Infinity;
  // B15: the surface the body last stood on (grounded), and since when; the sim time this alert began
  private groundSurf: number | null = null;
  private surfSince = 0;
  private alertAt = -Infinity;
  private readonly rejectedLinks = new Map<number, number>();
  private pursuitCd = 0; // sim time before which this ninja does not start a new pursuit link
  private footingT = 0;
  private landStagger = false;
  private holdT = 0;
  // tactics (v2.1)
  private backstepCd = 0;
  private backstepFrom: Vec3 = { x: 0, y: 0, z: 0 };
  private backstepDir: Vec3 = { x: 0, y: 0, z: 1 };
  private backstepLen = 0;
  private backstepSupport = 0;
  /** STRUCK BY A STAR, HE MOVES (shared/starGuard.ts, ./starRed.ts): the rule's state, the move he owes after a star that landed, the roll under way. */
  readonly starGuard = makeStarGuard('blade');
  private starOwed: StarOwed | null = null;
  private starRoll: StarRoll | null = null;
  /** When his chain of evasions began, and when he was last in one: stars in quick succession hold him STAR.evade in all, not each of them. */
  private starSince = -Infinity;
  /** His stagger, his fall or the rise from his ambush is a star's doing, not his own or the sword's (starBusy says so; shared/starGuard.ts counts). */
  private starMade = false;
  /** The attack he is in was begun out of a volley: one more star lands in it and does not break it off, the rest spark. */
  private starReply = false;
  private starLast = -Infinity;
  /** The direction the star came from that he evades or has been struck by: for the picture (view().starEvade). */
  private starFrom = 0;
  private brakeNext = false;
  private noRouteTo = GROUND - 2;
  private noRouteUntil = -Infinity;
  /** The way on foot to him last confirmed (pursue: on foot first), with all it was confirmed for: where he stood and on which surface,
   *  the solids as they were. A memory of the look, no more: the attempt has its own clock (footTry). */
  private footWay: { aim: Vec3; surf: number; dyn: number; solids: number } | null = null;
  /** THE ATTEMPT on foot, in whatever role: the nearest it has been to him (`best`, credited by the metre), when it runs out, when it must
   *  end; `over` = where he stood and when it did. Only a new nearest renews it, so nothing he does can renew it without end; it is
   *  forgotten when the blade climbs, lets him go, or he has gone elsewhere. No look touches it. */
  private footTry: { best: number; until: number; cap: number; over: { at: Vec3; time: number } | null } | null = null;
  /** Battle.indoors: his way through doors and up stairs (indoorWay.ts); null until the battle enables indoors. */
  private indoor: IndoorWay | null = null;
  private kickIdx = 0;
  private pincerNoSpot = 0;
  private pincerSpot = false; // this step's movement heads for a pincer flank point (a defensive move)
  /** EnemySpawn.rest 'sit': sits at its post while unaware (relaxed senses), stands up on alert. */
  private readonly rests: boolean = false;
  private seated = false;
  private seatedSusp = 0;
  private heardSeq = 0;
  private throwCornered = false;
  private pincerWait = 0;
  /** Seconds left in which light hits deal damage but do not interrupt (after a flinch ends: anti-stunlock). */
  private flinchImmunity = 0;
  /** Last goal handed to steering this step (debug / tests). */
  private lastGoal: Vec3 | null = null;
  /** Sim time this ninja died (corpse age for body discovery). */
  diedAt: number | null = null;
  private bodyDiedAt = 0;
  // climbing: rejected columns (key → until), retry cooldown, approach watchdog, body-blocked hold
  private climbBlockedT = 0;

  // bodies, climbing
  /** Bodies already seen (by the body itself: a fresh member may take a dead one's id — E-SLEEP.3). */
  private readonly bodiesSeen = new Set<object>();
  private bodyAt: Vec3 | null = null;
  private bodyOf: CorpseActor | null = null;
  private alertReason: AlertReason | null = null;
  private climb: ClimbPlan | null = null;
  private mantleFrom: Vec3 | null = null;

  // combat
  private squad: Squad | null = null;
  private arena?: ReturnType<typeof battleOf>;
  private role: NinjaRole = 'none';
  private action: Action = 'none';
  private actionT = 0;
  /** One of many (EnemySpawn.fodder). */
  readonly fodder: boolean;
  /** s of warning before the slash it winds up for: longer from behind the player (slashWarning). */
  private slashTell: number = NINJA.slashTelegraph;
  /** Keep the warning we gave even if he turns to face the thrower during it. */
  private throwTell: number = NINJA.throwTelegraph;
  private hitOnce = new HitOnce();
  private lungeDir: Vec3 = { x: 0, y: 0, z: 1 };
  private lungeSpeed = 0;
  private lungeLeft = 0;
  private lungeSupport = 0;
  private meleeRearm = 0;
  private throwCooldown: number;
  private throwHold = 0;
  private aim: Vec3 | null = null;
  private progressRef = Infinity;
  private noProgress = 0;
  /** Dense growth (trackProgress): its place at the last call, and the ground it has made toward him since it last counted. */
  private strideFrom: Vec3 | null = null;
  private stride = 0;
  private unreachable = false;
  private unreachableT = 0;

  // death / anim
  private dead = false;
  private assassinated = false;
  private room = false;
  private doorAlert = false;
  private deadTime = 0;
  private readonly drills: boolean;
  private anim: AnimState = 'idle';
  private animTime = 0;

  constructor(
    spawn: EnemySpawn,
    private readonly deps: EnemyDeps,
    level?: Level,
  ) {
    this.id = spawn.id;
    this.groupId = spawn.groupId;
    this.fodder = !!spawn.fodder;
    // (a red has never read `debugHp`, the bosses' own; where one is set it is a test's, and his health is left alone)
    // The yard keeps the crowd's warning rules but fights at ordinary class health.
    if (this.fodder && spawn.debugHp === undefined && !(level && battleOf(level, this.groupId)?.yard)) {
      this.health.hp = this.health.max = Math.min(this.health.max, FODDER_HP);
    }
    this.pos = { ...spawn.pos };
    this.post = { ...spawn.pos };
    this.spawnPos = { ...spawn.pos };
    this.guardBox = spawn.guardBox ?? null;
    this.reserve = spawn.reserve ?? null;
    this.alarm = spawn.alarm?.gates.length && !spawn.ambush && !spawn.guardBox && !spawn.reserve ? spawn.alarm.gates : null;
    this.yaw = this.wantYaw = this.postYaw = spawn.yaw;
    this.rests = spawn.rest === 'sit';
    this.drills = spawn.rest === 'drill';
    this.seated = this.rests;
    this.ambush = spawn.ambush ? { at: { ...spawn.ambush.at }, radius: spawn.ambush.radius } : null;
    this.neverSleeps = neverSleeps(spawn, level);
    this.lurking = !!this.ambush;
    if (this.lurking) this.seated = false;
    const route = this.rests ? [] : (spawn.patrol?.map((p) => ({ ...p })) ?? []);
    if (route.length === 1) {
      // a single patrol point is a guard post that must be reached before standing still
      this.post = route[0];
      this.patrolRoute = null;
      this.returning = distXZ(this.pos, this.post) > 0.3;
    } else this.patrolRoute = route.length > 1 ? route : null;
    this.rng = new Rng((spawn.id * 2654435761) >>> 0);
    this.steer = new Steering(this.rng.chance(0.5) ? 1 : -1);
    this.throwCooldown = this.rng.range(0, NINJA.throwCooldownMin * 0.5);
    if (this.patrolRoute) this.routeIdx = this.nearestRoutePoint();
  }

  // ---------------------------------------------------------------- Actor basics
  /**
   * The hit / targeting box. A SEATED ninja (and one in the first half of its stand-up) is NINJA_AI.seatedHeight tall
   * (S45: shurikens aimed over its head miss); the motor body and the stand-up headroom stay the standing H.
   */
  bounds(): Box3 {
    // An IMMUTABLE snapshot (v5.4): the same object may be returned while the actor has not moved. Callers keep a box
    // for the length of a function (often two actors' at once, a `before` and an `after`), so it is never mutated in
    // place — a moved / re-posed actor gets a NEW box; the old one stays valid. Frozen, so a caller that writes to it
    // throws (strict mode) instead of corrupting later readers.
    const h = this.lowPose() ? NINJA_AI.seatedHeight : H;
    const k = this.boundsKey;
    if (this.boundsBox && k.x === this.pos.x && k.y === this.pos.y && k.z === this.pos.z && k.h === h) return this.boundsBox;
    const b = bodyBox({ pos: this.pos, radius: R, height: h });
    Object.freeze(b.min);
    Object.freeze(b.max);
    this.boundsBox = Object.freeze(b);
    k.x = this.pos.x;
    k.y = this.pos.y;
    k.z = this.pos.z;
    k.h = h;
    return this.boundsBox;
  }
  private boundsBox: Box3 | null = null;
  private readonly boundsKey = { x: NaN, y: NaN, z: NaN, h: NaN };
  private lowPose(): boolean {
    return !this.dead && (this.seated || this.action === 'down' || ((this.action === 'standUp' || this.action === 'getUp') && this.actionT < (this.action === 'getUp' ? KNOCKDOWN.getUp : NINJA_AI.standUpTime) / 2));
  }
  eye(): Vec3 {
    return { x: this.pos.x, y: this.pos.y + NINJA.eyeHeight, z: this.pos.z };
  }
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
    // PHASE (plan §11.7): a phased attacker cannot be perceived — a light blade may be assassinated whatever its awareness
    return this.openToApproach(attacker, true) && assassinationOpening(attacker, this) !== null;
  }
  openToApproach(attacker: Actor, contact = false): boolean {
    if (this.lurking && !contact) return false; // a distant cue must not give the ambush away
    return this.alive() && !this.isDown() && ((!this.doorAlert && !this.sprung && isUnawareForAssassination(this.awareness())) || isPhased(attacker));
  }

  debug(): NinjaDebug {
    const alertish = this.aware === 'alert' || this.aware === 'searching';
    return {
      meter: this.meter,
      awareness: this.aware,
      role: this.role,
      action: this.action,
      eye: this.eye(),
      yaw: this.yaw,
      visionRange: this.sighting?.range ?? this.visionRangeNow(alertish),
      halfAngleDeg: this.halfAngleNow(),
      seen: this.seen,
      perceived: this.seen || this.heard,
      lastKnown: this.lastKnown && this.aware !== 'unaware' ? { ...this.lastKnown } : null,
      stimulus: this.aware === 'suspicious' && this.stim ? { ...this.stim } : null,
      post: { ...this.post },
      shoutIn: this.shoutIn,
      shoutFlash: this.shoutFlash,
      unreachable: this.unreachable,
      holdsMelee: !!this.squad?.melee.has(this.id),
      holdsThrow: !!this.squad?.throwers.has(this.id),
      slot: this.squad?.slots.get(this.id) ?? null,
      following: this.steer.following,
      bodiesSeen: [...this.bodiesSeen].map((b) => (b as { id: number }).id),
      holdsClimb: !!this.squad?.climbers.has(this.id),
      alertReason: this.alertReason,
      flinchImmunity: this.flinchImmunity,
      goal: this.lastGoal ? { ...this.lastGoal } : null,
      climbBlockedT: this.climbBlockedT,
      route: this.patrolRoute ? this.patrolRoute.map((p) => ({ ...p })) : null,
      pursuit: this.route ? this.route.map((l) => ({ kind: l.kind, start: { ...l.start }, end: { ...l.end } })) : null,
      footing: this.footingT,
      routeIdx: this.routeIdx,
      groupId: this.groupId,
    };
  }

  // ---------------------------------------------------------------- awareness transitions
  /**
   * Every awareness change carries a reason (contract `awareness.reason`): suspicious / alert carry what caused them;
   * searching and the return to unaware carry the reason of the episode they end (e.g. 'body': a longer body search).
   */
  private setAwareness(ctx: SimContext, level: Awareness, reason: AlertReason): void {
    if (this.aware === level) return;
    this.aware = level;
    if (level !== 'suspicious') { this.startleUntil = 0; this.rearInquiry = undefined; }
    if (level === 'unaware') this.sprung = false;
    this.wayHome = null;
    this.squad?.setStirred(this.id, level !== 'unaware'); // (E-SLEEP: a stirred member keeps its whole squad awake)
    this.episodeReason = reason;
    this.steer.resetEpisode();
    ctx.events.emit('awareness', { enemyId: this.id, pos: { ...this.pos }, level, reason });
  }

  private startLook(): void {
    this.lookT = 0;
    this.lookBase = this.yaw;
    this.lookSide = this.rng.chance(0.5) ? 1 : -1;
  }

  private becomeSuspicious(ctx: SimContext, at: Vec3, reason: AlertReason): void {
    this.stim = { ...at };
    this.suspTime = 0;
    this.arrived = false;
    if (this.aware === 'suspicious') return;
    this.seatedSusp = 0;
    this.suspPause = NINJA_AI.suspiciousPause;
    this.wantYaw = yawToward(this.pos, at);
    this.returning = false;
    this.setAwareness(ctx, 'suspicious', reason);
  }

  /**
   * Learn a player position observed at sim time `time` from a source of rank `rank` (KNOW). Older observations are
   * rejected; at equal time the higher rank wins (sight > hearing > hit estimate > relayed).
   */
  private know(at: Vec3, vel: Vec3 | null, time: number, rank: number): boolean {
    if (this.lastKnown && (time < this.lastKnownTime || (time === this.lastKnownTime && rank < this.lastKnownRank))) return false;
    this.lastKnown = { ...at };
    this.lastKnownVel = vel ? { x: vel.x, y: 0, z: vel.z } : { x: 0, y: 0, z: 0 };
    this.lastKnownTime = time;
    this.lastKnownRank = rank;
    return true;
  }

  private becomeAlert(ctx: SimContext, reason: AlertReason, at: Vec3 | null, vel: Vec3 | null = null, rank: number = KNOW.relayed, time: number = ctx.time): void {
    if (at) this.know(at, vel, time, rank);
    this.meter = 1;
    this.sinceSeen = Math.min(this.sinceSeen, 0);
    if (this.aware === 'alert') return;
    if (this.reserve !== null) this.chooseReserve(ctx, at);
    this.guardIgnores = false;
    if (reason !== 'group') this.guardLetGo = false;
    this.alertAt = ctx.time;
    // S49: an alert ends any distraction scan / glance for good (the 30 s scan cooldown stays: no retrigger at once)
    this.scanT = 0;
    this.glanceT = 0;
    this.alertReason = reason;
    if (this.action === 'hurt' || this.action === 'stagger') this.flourish = 0;
    else this.reactToSighting();
    // (a blow from straight above gives no horizontal bearing: keep the current facing)
    if (at && distXZ(at, this.pos) > 0.3) this.wantYaw = yawToward(this.pos, at);
    if (!this.unreachable) this.resetProgress();
    this.returning = false;
    this.setAwareness(ctx, 'alert', reason);
    if (this.seated) this.standUp();
    if (reason !== 'group' && this.shoutIn === null) this.shoutIn = NINJA.shoutDelay;
  }

  /** The detection reaction (anim 'alerted' for NINJA_AI.alertFlourish: no attack meanwhile) — fresh or reacquired. */
  private reactToSighting(): void {
    this.flourish = NINJA_AI.alertFlourish;
  }

  private becomeSearching(ctx: SimContext): void {
    this.interruptOffence();
    this.releaseTokens();
    this.meter = 0.5;
    this.searchT = this.alertReason === 'body' ? -NINJA.searchTime * (NINJA_AI.bodySearchMul - 1) : 0; // a body: search longer
    this.arrived = false;
    this.setAwareness(ctx, 'searching', this.alertReason ?? this.episodeReason);
  }

  private becomeUnaware(ctx: SimContext): void {
    this.endFootTry();
    if (this.guardBox !== null && (this.aware === 'alert' || this.aware === 'searching')) {
      this.guardLetGo = true;
      // (given up by its search before the clock ran out: a player it last knew of out there is let go all the same)
      if (this.lastKnown && !this.guardReaches(ctx, this.lastKnown, true)) {
        this.guardIgnores = true;
        this.guardUnseen = 0;
      }
    }
    this.releaseTokens();
    this.bodyAt = null;
    this.bodyOf = null;
    this.meter = 0;
    this.stim = null;
    this.returning = true;
    this.wayHome = null; // (a stand-down finds it unaware already)
    if (this.patrolRoute) this.routePause = 0;
    this.setAwareness(ctx, 'unaware', this.episodeReason);
  }

  /**
   * E-RESUME (playerDied, and the game's resume / a reload: playerRespawn): the encounter is over. Every attack is
   * dropped (a knockdown / launch in progress still completes — it is a reaction), every token, slot and pursuit route
   * released, its shurikens in flight removed, its knowledge of the player forgotten (meter 0: a second approach is a
   * fresh detection), the bodies it could see counted as known (no new alarm from them), and it walks home unaware.
   * A sprung but unresolved ambusher walks back to its hide and lies in wait again. Survivors keep their damage.
   */
  private standDown(ctx: SimContext): void {
    this.clearStars();
    this.interruptOffence();
    this.releaseTokens();
    this.clearRoute();
    this.unreachable = false;
    this.cutThrown();
    this.lastKnown = null;
    this.gateAt = this.calledTo = null;
    this.gateSpent = false; // (armed again)
    this.sighting = null;
    this.seen = false;
    this.sawAt = -Infinity;
    this.heard = false;
    this.sinceSeen = Infinity;
    this.lostToStealth = false;
    this.prevPlayerPos = null;
    this.prevPerceivedAt = -Infinity;
    this.scanT = 0;
    this.glanceT = 0;
    this.flourish = 0;
    this.shoutIn = null;
    this.searchT = 0;
    this.suspTime = 0;
    this.seatedSusp = 0;
    this.arrived = false;
    if (this.squad) {
      for (const m of this.squad.members.values()) if (m !== this && !m.alive()) this.bodiesSeen.add(m);
      for (const m of this.squad.corpses) this.bodiesSeen.add(m);
    }
    const lurk = this.lurking;
    if (this.ambush) {
      this.found = false;
      this.springKnow = null;
      this.ambushStrikeAt = -Infinity;
      if (!lurk) {
        this.riseFrames = 0;
        this.rearm = true;
      }
    }
    this.becomeUnaware(ctx);
    this.guardLetGo = this.guardIgnores = false; // (a new encounter)
    this.guardOut = 0;
    this.meter = 0;
    if (lurk) this.returning = false; // (still in its hide)
    else if (this.rearm) this.seated = false;
  }

  /**
   * A squad-mate's shout: alert, and learn the relayed position stamped with its ORIGINAL observation time. An
   * already-alert ninja keeps a fresher observation of its own.
   */
  relay(ctx: SimContext, at: Vec3, observedAt: number): void {
    if (!this.admit(ctx)) return;
    if (this.lurking) return;
    if (this.dead) return;
    // the squad may already share a fresher (or better) observation than the one being shouted: use that instead
    const sq = this.squad;
    const fresher = !!sq?.center && (sq.centerTime > observedAt || (sq.centerTime === observedAt && sq.centerRank > KNOW.relayed));
    if (this.guardDeaf(ctx, fresher ? sq!.center! : at)) return;
    if (sq?.center && fresher) {
      this.becomeAlert(ctx, 'group', sq.center, null, sq.centerRank, sq.centerTime);
      return;
    }
    this.becomeAlert(ctx, 'group', at, null, KNOW.relayed, observedAt);
  }

  diedQuietly(): boolean { return this.assassinated; }

  /** A lost red waits where he was, not at his old post. A fresh fan must not
   * resume a route or finish a climb from the other side of the garden. */
  private regrouping = false;
  waitForReturn(on: boolean): void {
    this.regrouping = on;
    if (!on) return;
    if (this.climbing()) this.interruptAction();
    this.clearRoute();
    this.indoor = null;
    this.resetProgress();
    this.steer.resetEpisode();
  }

  /** The player updates before the runner: returning through the door isn't a fresh backstab. */
  waitAtDoor(ctx: SimContext): void {
    this.standDown(ctx);
    this.doorAlert = true;
  }

  noticeAssassination(ctx: SimContext, at: Vec3): void {
    if (battleOf(ctx.level, this.groupId)?.room) return;
    if (!this.lurking) return this.notice(ctx, at, 'noise');
    if (!this.admit(ctx) || this.dead) return;
    this.becomeSuspicious(ctx, at, 'noise');
    this.spring(ctx, ctx.time, null); // this guard alone, not the road trigger
  }

  notice(ctx: SimContext, at: Vec3, reason: AlertReason): void {
    if (!this.admit(ctx)) return;
    if (this.dead) return;
    if (this.lurking && reason !== 'hit') return; // lying in wait: deaf to shouts and stirs
    if (reason === 'group' && this.guardDeaf(ctx, at)) return;
    if (reason === 'group' || reason === 'hit' || reason === 'boss') {
      this.becomeAlert(ctx, reason, at, null, reason === 'hit' ? KNOW.hit : KNOW.relayed);
      return;
    }
    // 'noise' | 'body'
    if (this.aware === 'alert') return;
    if (this.aware === 'searching') {
      this.know(at, null, ctx.time, KNOW.heard);
      this.searchT = 0;
      this.arrived = false;
      return;
    }
    this.becomeSuspicious(ctx, at, reason);
  }

  /** His battle begins with a blow at one of them (enemies/battle.ts): he knows of the player on this very step. One who lies in wait, deaf to a mate's
   *  shout, springs with his whole group as if the player had come to its road point, one the player had found too; he rises, and is alert the while. */
  rouse(ctx: SimContext, at: Vec3): void {
    if (this.dead || !this.admit(ctx)) return;
    if (this.lurking) this.springGroup(ctx, null);
    if (this.lurking) this.spring(ctx, ctx.time, at);
    if (this.aware !== 'alert') this.becomeAlert(ctx, 'group', at, null, KNOW.relayed);
  }

  /** He knows where his tide is going, not the player's movements behind cover.
   * Keep the call alive during a crossing longer than the normal loss-of-sight delay. */
  followCall(ctx: SimContext, exit: Vec3): void {
    if (this.aware !== 'alert') this.rouse(ctx, exit);
    this.sinceSeen = 0;
  }

  // ---------------------------------------------------------------- hits
  receiveHit(hit: HitInfo, ctx: SimContext): HitResultEx {
    if (!this.admit(ctx)) return NO_HIT; // a retired instance or an inert duplicate takes nothing and emits nothing
    if (this.dead) return NO_HIT;
    this.squad?.wake(); // SQUAD HOLD: a struck member's cell is not held again before the next step's test
    this.settleSlept(ctx);
    // E-FINISH: a FINISHER is lethal whatever its health — no evade, no knockback, no launch; the blade dies on this
    // hit (the same death path, events and kill credit) and holds the 'finished' pose facing its executioner first.
    // E-FINISH.1 — ONLY from the LIVING PLAYER, and only while this blade is finishable ON THIS TICK by its own
    // published flag, or with the streak's tier-3 marker on a wounded blade that is not lying in wait, rising or dead.
    // Any other finisher lands as an ORDINARY light hit with its own stated damage, through the normal path below.
    // (the contract has no 'light' HitKind: the ordinary light hit is a non-heavy 'swipe')
    if ((hit.kind as string) === FINISHER_KIND && !this.finisherLethal(hit, ctx)) hit = { ...hit, kind: 'swipe', heavy: false };
    if ((hit.kind as string) === FINISHER_KIND) {
      const wasLurking = this.lurking;
      const r = this.health.damage(Math.max(hit.damage, this.health.hp));
      const by = ctx.actors.find((a) => a.id === hit.attackerId);
      if (ctx.player && hit.attackerId === ctx.player.id && r.damage > 0) this.squad?.noteHurt(ctx.time);
      this.die({ ...hit, knockback: { x: 0, y: 0, z: 0 } }, false, ctx.time);
      this.squad?.release(this.id); // its tokens and ring slot, on this very tick
      this.struckInReserve();
      this.finished = true;
      if (by) this.yaw = this.wantYaw = yawToward(this.pos, by.pos);
      this.vel = { x: 0, y: 0, z: 0 };
      this.updateAnim(0); // the 'finished' pose from this very tick
      if (wasLurking) this.springGroup(ctx, this);
      // E-FINISH.2: an EXECUTION (shared HitResultEx.executed) — set here and nowhere else (a degraded finisher's own
      // swipe damage may kill too, but it is not executed)
      return { applied: true, damage: r.damage, killed: true, executed: true };
    }
    const silent = hit.kind === 'assassination';
    // LAUNCHABLE is decided BEFORE anything about this hit changes its state (the same predicate the cue reads)
    const canLaunch = launchOf(hit) > 0 && this.launchable();
    const r = this.health.damage(silent ? Math.max(hit.damage, this.health.hp) : hit.damage);
    const fromPlayer = !!ctx.player && hit.attackerId === ctx.player.id;
    if (fromPlayer && r.damage > 0 && this.guardBox !== null) {
      this.guardHurtAt = ctx.time;
      this.guardOut = 0;
      this.guardIgnores = false;
      this.guardLetGo = false;
    }
    if (fromPlayer && !silent) this.struckInReserve();
    if (fromPlayer && r.damage > 0) this.squad?.noteHurt(ctx.time); // anti-turtle: any applied damage, lethal too (S29)
    if (r.killed) {
      const wasLurking = this.lurking;
      this.die(hit, silent, ctx.time);
      // only the ASSASSINATION is silent: any other lethal blow on a lurker springs the surviving group (v5.1)
      if (wasLurking && !silent) this.springGroup(ctx, this);
      return { applied: true, damage: r.damage, killed: true };
    }
    if (!(fromPlayer && hit.kind === 'shuriken')) this.starMade = false;
    else if (!this.starHeld()) this.starMade = true;
    // struck by anything in the middle of an evasion: it is over, and the hit is taken as by one who stands there
    this.starOwed = null;
    if (this.evadingStar()) this.endEvasion();
    // a lurker struck (and surviving) springs its group — or, the group already sprung (it was found and stayed
    // passive), springs on its own: no second event, its own no-strike window
    if (this.lurking && hit.kind !== 'assassination') {
      this.found = false;
      this.springGroup(ctx, this);
      if (this.lurking) this.spring(ctx, ctx.time, null); // (a struck member: as before — it knows from the blow)
    }
    // LAUNCHED (LAUNCH, plan §11.10): air hits deal damage; the first LAUNCH.juggleMax of them lift it again by
    // juggleVy × juggleFalloff^k; later ones only damage. It cannot act until it lands into a get-up.
    if (this.action === 'launched') {
      if (this.juggles < LAUNCH.juggleMax) {
        // the shared juggle rule: lift n gives juggleVy × juggleFalloff^n (it never slows a faster rise)
        this.vel.y = Math.max(this.vel.y, LAUNCH.juggleVy * Math.pow(LAUNCH.juggleFalloff, this.juggles));
        this.juggles++;
      }
      const o = this.blowOrigin(hit, ctx);
      this.becomeAlert(ctx, 'hit', o.pos, null, o.seen ? KNOW.sight : KNOW.hit);
      return { applied: true, damage: r.damage, killed: false, staggered: false };
    }
    // a LAUNCHER hit (launchOf > 0) throws a GROUNDED light blade outside its knockdown immunity into the air — whatever
    // it was doing, a committed wind-up included (released with its tokens); it needs footing to start (an airborne
    // blade, a climber or one still immune takes it as the heavy hit it also is)
    if (canLaunch) {
      this.seated = false;
      this.seatedSusp = 0;
      this.launch(launchOf(hit), hit);
      const o = this.blowOrigin(hit, ctx);
      this.becomeAlert(ctx, 'hit', o.pos, null, o.seen ? KNOW.sight : KNOW.hit);
      return { applied: true, damage: r.damage, killed: false, staggered: false };
    }
    // KNOCKED DOWN (KNOCKDOWN): hits deal normal damage and never restart, extend or flinch it (noExtend)
    if (this.isDown()) {
      const o = this.blowOrigin(hit, ctx);
      this.becomeAlert(ctx, 'hit', o.pos, null, o.seen ? KNOW.sight : KNOW.hit);
      return { applied: true, damage: r.damage, killed: false, staggered: false };
    }
    // LEG CUT (slide attack, 'legSweep'): a grounded blade outside its leg-cut immunity goes DOWN — whatever it was doing,
    // a committed wind-up included; a climber is knocked off as by any hit
    // (an AIRBORNE blade — a jumper — takes it as an ordinary light hit: there are no legs on the ground to cut)
    if (hit.kind === 'legSweep' && !this.climbing() && this.grounded && this.downImmunity <= 0) {
      this.seated = false;
      this.seatedSusp = 0;
      this.knockDown();
      const o = this.blowOrigin(hit, ctx);
      this.becomeAlert(ctx, 'hit', o.pos, null, o.seen ? KNOW.sight : KNOW.hit);
      return { applied: true, damage: r.damage, killed: false, staggered: false };
    }
    // SPRINT ATTACK ('sprintSlash'): the knockback is a PUSH along the attacker's heading (then the light-hit rules)
    if (hit.kind === 'sprintSlash' && !this.climbing()) this.startPush(ctx, hit);
    // FLINCH RULE (anti-stunlock): heavy hits always stagger (and clear any immunity); any hit knocks a climber off;
    // a light hit during an active hurt, or within NINJA.hurtImmunity after a flinch ended, deals its damage but does
    // not interrupt (a wind-up continues and the slash comes out); otherwise a light hit starts a hurt.
    const climbing = this.climbing();
    // S25: a stagger is a guaranteed punish window — light hits during it (or a hurt / back-step) only deal damage
    const reacting = this.action === 'hurt' || this.action === 'stagger' || this.action === 'backstep';
    // COMMITTED STRIKE: past TACTICS.commitFrac of the telegraph a light hit only deals damage — the slash comes out
    const committed = TACTICS.committed && this.committedWindup() && !hit.heavy && !climbing;
    const shrugs = !hit.heavy && !climbing && (reacting || this.flinchImmunity > 0 || committed);
    const offence = this.action === 'windup' || this.action === 'strike' || this.action === 'throwWindup' || this.action === 'throwRelease';
    // BACK-STEP (TACTICS.backstep): a combo target that survives a light sword hit hops back out of swipes 2 and 3
    // (a wind-up kept by the flinch immunity continues instead; heavy finishers and spins still catch it)
    const backstep = TACTICS.backstep && fromPlayer && hit.kind === 'swipe' && !hit.heavy && !climbing && this.grounded && this.backstepCd <= 0 && !reacting && !(shrugs && offence) &&
      (!this.arena || inArena(ctx.physics, this, this.pos.x, this.pos.z, this.pos.y));
    // S41: a reaction on a SEATED ninja replaces sitting (it is knocked out of the seat); the alert below then finds
    // it no longer seated and keeps the reaction instead of overwriting it with a stand-up
    if (this.seated && (backstep || !shrugs || climbing)) {
      this.seated = false;
      this.seatedSusp = 0;
    }
    if (climbing) {
      // ANY hit knocks a pursuer off a wall, a hang, a mantle, a hop or a drop: it falls, staggers on landing
      this.knockOff(ctx, true);
    } else if (backstep) this.startBackstep(ctx, hit);
    else if (!shrugs) {
      this.interruptAction();
      this.action = hit.heavy ? 'stagger' : 'hurt';
      this.actionT = 0;
      this.flinchImmunity = 0;
      if (!this.push) {
        // knockback: an AIRBORNE body keeps its vertical speed (other airborne hits never raise or zero vy — only the
        // juggle rule lifts); a grounded one takes the blow's lift as before
        this.vel = { x: hit.knockback.x, y: this.grounded ? hit.knockback.y : this.vel.y, z: hit.knockback.z };
        this.grounded = false;
      }
      this.flourish = 0;
    }
    // a surviving hit alerts at once, but it only tells WHERE THE BLOW CAME FROM (B6)
    const origin = this.blowOrigin(hit, ctx);
    this.becomeAlert(ctx, 'hit', origin.pos, null, origin.seen ? KNOW.sight : KNOW.hit);
    return { applied: true, damage: r.damage, killed: false, staggered: this.action === 'stagger' };
  }

  // ---------------------------------------------------------------- struck by a star, he moves (shared/starGuard.ts)
  /** A star lands on him now, as ever: he is in the middle of something (starRed.ts starFree), lies in wait or rises, sits, or is in the air (not
   *  the hair's breadth a star's own knock lifts him, nor a step down on uneven ground). */
  starBusy(ctx: SimContext): boolean | 'star' | 'rise' {
    if (this.starMade && this.starHeld()) return this.riseFrames > 0 ? 'rise' : 'star';
    if (this.starReply && ATTACK.has(this.action)) return 'rise'; // (the same answer: one more, then they spark)
    if (this.inAmbush() || this.seated || !starFree(this.action)) return true;
    return !this.grounded && (this.vel.y > 2 || this.pos.y - groundTopY(ctx.physics, this.pos.x, this.pos.z, this.pos.y + 0.05) > MOVE.stepHeight);
  }
  /** Reeling, falling off a wall, or rising from his ambush. */
  private starHeld(): boolean {
    return this.riseFrames > 0 || this.action === 'stagger' || this.action === 'fall';
  }
  evadeStar(ctx: SimContext, star: StarThrow): StarEvasion | null {
    if (star.landed) {
      this.starOwed = { from: star.from, fromYaw: star.fromYaw, near: star.near, by: ctx.time + STAR.react };
      return null;
    }
    this.squad?.wake();
    // (thrown faster than a flinch lasts: he goes straight from it into the evasion, and what follows a flinch follows it)
    if (this.action === 'hurt' || this.action === 'backstep') {
      this.endAction();
      this.flinchImmunity = NINJA.hurtImmunity;
    }
    this.starOwed = null;
    // he learns from it where it came from, as from a hit; it is no damage (noteHurt, struckInReserve are not told)
    // (but a guard with a box goes on answering one who goes on throwing)
    if (this.guardBox !== null) {
      this.guardHurtAt = ctx.time;
      this.guardOut = 0;
      this.guardIgnores = false;
      this.guardLetGo = false;
    }
    const origin = this.blowOrigin(star.hit, ctx);
    this.becomeAlert(ctx, 'hit', origin.pos, null, origin.seen ? KNOW.sight : KNOW.hit);
    this.starFrom = star.fromYaw;
    const left = TACTICS.starRollTime - this.actionT;
    if (this.starRoll !== null && this.starRoll.len > 0 && !star.near && left >= TACTICS.starGoesOn) return { kind: 'roll', time: left };
    // A VOLLEY MAY NOT PIN HIM: what would hold him past STAR.evade since the chain began glances off as he goes on with what he does
    // (by the time of the move he would make now: a parry that turns into a roll, because the player has stepped back, counts as a roll)
    const way = this.starAnswer(ctx, star);
    const time = way ? TACTICS.starRollTime : TACTICS.starParryTime;
    if (this.starChained(ctx.time) && ctx.time + time - this.starSince > STAR.evade + 1e-9) {
      this.starLast = ctx.time;
      if (!this.evadingStar()) return null;
      return this.starRoll !== null ? { kind: 'roll', time: left } : { kind: 'parry', time: TACTICS.starParryTime - this.actionT };
    }
    return this.beginEvasion(ctx, star, way);
  }
  /** Is the chain still running: an evasion, or a star that glanced off him, less than STAR.evade ago? */
  private starChained(now: number): boolean {
    return now - this.starLast <= STAR.evade + 1e-9;
  }
  /** His way out of the throw's line, or null: he parries where he stands. */
  private starAnswer(ctx: SimContext, star: Pick<StarOwed, 'from' | 'fromYaw' | 'near'>): ReturnType<typeof starWay> {
    // (thrown from afar by one he sees or hears beside him by now: he stays in the sword's reach all the same)
    const p = ctx.player;
    const near = star.near || (!!p && p.alive() && (this.seen || this.heard) && dist3(p.pos, this.pos) <= STAR.near);
    return near ? null : starWay(ctx.physics, this.id, this.pos, this.vel, star, this.starBounds(ctx));
  }
  private beginEvasion(ctx: SimContext, star: Pick<StarOwed, 'from' | 'fromYaw' | 'near'>, way: ReturnType<typeof starWay>): StarEvasion {
    if (way && this.arena && !inArena(ctx.physics, this, this.pos.x + way.dir.x * way.len, this.pos.z + way.dir.z * way.len, this.pos.y)) way = null; // parry instead
    if (!this.starChained(ctx.time)) this.starSince = ctx.time;
    this.starLast = ctx.time;
    if (this.evadingStar()) this.endEvasion(); // (from a roll into a parry he does not slide)
    if (way === null) this.vel.x = this.vel.z = 0; // (he parries where he stands: a run would carry him on, over a lip too)
    this.starFrom = star.fromYaw;
    // (set directly, not through interruptAction: he gives no token away for it)
    this.action = way ? 'starRoll' : 'starParry';
    this.actionT = 0;
    this.aim = null;
    this.starRoll = way ? { start: { ...this.pos }, last: null, asked: 0, stuck: 0, dir: way.dir, len: way.len, support: groundTopY(ctx.physics, this.pos.x, this.pos.z, this.pos.y + MOVE.stepHeight + 0.05) } : null;
    if (distXZ(star.from, this.pos) > 0.3) this.wantYaw = yawToward(this.pos, star.from);
    this.anim = this.currentAnim(); // (in the picture from this very step, and from its beginning)
    this.animTime = 0;
    return way ? { kind: 'roll', time: TACTICS.starRollTime } : { kind: 'parry', time: TACTICS.starParryTime };
  }
  private starBounds(ctx: SimContext): StarBounds {
    return { box: this.guardBox, closed: this.steer.closed, clear: (dir) => this.bodyClearance(ctx, dir) };
  }
  /** The move he owes since a star landed: as soon as the flinch lets him. Held by anything else past STAR.react, he lets it be: a warning he
   *  has begun is never touched by it. */
  private payStar(ctx: SimContext, owed: StarOwed): void {
    if (ctx.time > owed.by + 1e-9) this.starOwed = null;
    else if (this.action === 'none' && !this.starBusy(ctx)) {
      this.starOwed = null;
      this.beginEvasion(ctx, owed, this.starAnswer(ctx, owed));
    }
  }
  /** One step of the roll, from rest to rest, judged again as he goes. At the end of his room he stays where he is for the rest of it. */
  private rollStep(ctx: SimContext, r: StarRoll, t: number): void {
    const dx = this.pos.x - r.start.x;
    const dz = this.pos.z - r.start.z;
    const goal = (r.len * (1 - Math.cos(Math.PI * Math.min(1, t / TACTICS.starRollTime)))) / 2;
    // held up for 2 steps (a leaf that closes, a step refused): the way is over, and what was missed is never made up in one step
    if (r.last !== null && r.len > 0) {
      r.stuck = Math.hypot(this.pos.x - r.last.x, this.pos.z - r.last.z) < 0.25 * r.asked ? r.stuck + 1 : 0;
      if (r.stuck >= 2) r.len = 0;
    }
    const top = ((Math.PI / 2) * r.len * ctx.dt) / TACTICS.starRollTime;
    let step = r.len > 0 ? Math.min(top, Math.max(0, goal - (dx * r.dir.x + dz * r.dir.z))) : 0;
    if (step > 0) {
      const x = this.pos.x + r.dir.x * step;
      const z = this.pos.z + r.dir.z * step;
      const ok = Math.abs(dx * r.dir.z - dz * r.dir.x) <= TACTICS.starOffLine
        && r.support - groundTopY(ctx.physics, x, z, this.pos.y + MOVE.stepHeight + 0.05) <= TACTICS.defensiveMaxDrop
        && starPlace(ctx.physics, this.pos, x, this.pos.y, z, this.guardBox, this.steer.closed)
        && this.bodyClearance(ctx, r.dir) >= step;
      if (!ok) step = r.len = 0;
    }
    r.last = { ...this.pos };
    r.asked = step;
    const v = ctx.dt > 0 ? step / ctx.dt : 0;
    this.forceVel = { x: r.dir.x * v, y: 0, z: r.dir.z * v };
  }
  private evadingStar(): boolean {
    return this.action === 'starRoll' || this.action === 'starParry';
  }
  /** (at rest, so that a hit that ends it gives its own knock and nothing else) */
  private endEvasion(): void {
    this.endAction();
    this.starRoll = null;
    this.forceVel = null;
    this.vel.x = 0;
    this.vel.z = 0;
  }
  /** His death, `retire`, a stand-down (the player's death or respawn): nothing of it is left. */
  private clearStars(): void {
    clearStarGuard(this.starGuard);
    this.starSince = this.starLast = -Infinity;
    this.starMade = this.starReply = false;
    this.starOwed = null;
    if (this.evadingStar()) this.endEvasion();
  }

  /**
   * What a hit reveals about the attacker. A close attacker (≤ NINJA_AI.hitRevealRange) the ninja can see right now —
   * ignoring the facing cone: it was just cut — gives away its position. Anything else (projectiles, unseen attackers)
   * only gives a point back along the line the blow came from: the contact point minus the horizontal knockback
   * direction × NINJA_AI.hitTraceBack, stopped short of the first wall; the contact point itself when the knockback is ~0.
   * The live position of an unperceived attacker is never read.
   */
  private blowOrigin(hit: HitInfo, ctx: SimContext): { pos: Vec3; seen: boolean } {
    const p = ctx.player;
    if (p && p.alive() && p.id === hit.attackerId && distXZ(p.pos, this.pos) <= NINJA_AI.hitRevealRange) {
      const s = canSee(ctx, this, p, { range: NINJA_AI.hitRevealRange + 1, halfAngleDeg: 180, upDeg: 90, downDeg: 90, eyeHeight: NINJA.eyeHeight });
      if (s.seen) return { pos: { ...p.pos }, seen: true };
    }
    const kx = hit.knockback.x;
    const kz = hit.knockback.z;
    const l = Math.hypot(kx, kz);
    if (l < 1e-3) return { pos: { x: hit.pos.x, y: this.pos.y, z: hit.pos.z }, seen: false };
    const back = { x: hit.pos.x - (kx / l) * NINJA_AI.hitTraceBack, y: hit.pos.y, z: hit.pos.z - (kz / l) * NINJA_AI.hitTraceBack };
    const wall = ctx.physics.raycast(hit.pos, back);
    const t = wall ? Math.max(0, wall.t * NINJA_AI.hitTraceBack - 0.4) / NINJA_AI.hitTraceBack : 1;
    return { pos: { x: hit.pos.x + (back.x - hit.pos.x) * t, y: this.pos.y, z: hit.pos.z + (back.z - hit.pos.z) * t }, seen: false };
  }

  private die(hit: HitInfo, silent: boolean, time: number): void {
    this.squad?.setStirred(this.id, false); // (a dead member no longer keeps its squad awake)
    this.clearStars();
    this.interruptAction();
    this.squad?.releaseClimb(this.id);
    this.dead = true;
    this.wayHome = null;
    this.diedAt = time;
    this.stopListening();
    // its shurikens still in flight are cut at the squad's next stand-down (it no longer hears the player's death)
    for (const p of this.thrown) if (p.alive()) this.squad?.orphans.push(p as ProjectileLike & { cut?: () => void; isStuck?: () => boolean });
    this.thrown.length = 0;
    this.assassinated = silent;
    this.shoutIn = null;
    this.deadTime = 0;
    this.vel = silent ? { x: 0, y: 0, z: 0 } : { ...hit.knockback };
  }

  private stopListening(): void {
    this.unlisten?.();
    this.unlisten = null;
  }

  /** Is this ninja still subscribed to the event bus (tests)? */
  listeningForRespawns(): boolean {
    return this.unlisten !== null;
  }

  private interruptAction(): void {
    if (this.action === 'windup') this.squad?.cancelSlash(this.id);
    if (this.climbing()) {
      // knocked off the wall: fall from here (normal fall rules, no fall damage)
      this.climb = null;
      this.mantleFrom = null;
    }
    this.action = 'none';
    this.actionT = 0;
    this.aim = null;
    this.forceVel = null;
    this.lungeLeft = 0;
    this.releaseTokens();
  }

  /** Cancel an attack (wind-up, strike, recovery, throw) but keep hurt / stagger. */
  private interruptOffence(): void {
    // a knockdown (down / getUp) is a reaction, not offence: target loss, a respawn or a search never cancels it (v4.1 B2)
    // (nor an evasion: it is over in a moment)
    if (this.action !== 'none' && this.action !== 'hurt' && this.action !== 'stagger' && !this.isDown() && !this.evadingStar()) this.interruptAction();
  }

  private releaseTokens(): void {
    this.throwHold = 0;
    if (!this.squad) return;
    if (this.squad.melee.has(this.id)) this.meleeRearm = TACTICS.meleeRearm;
    this.squad.release(this.id);
  }

  // ---------------------------------------------------------------- update
  update(ctx: SimContext): void {
    if (this.guardBox === null && !ctx.level.battles) return this.step(ctx);
    const from = { ...this.pos };
    this.step(ctx);
    if (this.guardBox !== null) this.keepInBox(ctx, this.guardBox, from);
    this.keepOnSide(ctx, from);
  }
  /** THE EDGE OF AN UNWON BATTLE'S GROUND (shared/battle.ts), whatever moved it this step (a walk, a knockback, a launch, a shove): it stops
   *  there as at a wall, a member inside, anyone else outside, and slides along it where it can. So nobody is knocked out of his own fight,
   *  to where he could be cut without a word or could not be reached. One that is on the wrong side all the same is not moved: it is hit,
   *  sees and answers as ever, and walks back. */
  private keepOnSide(ctx: SimContext, from: Vec3): void {
    const closed = this.steer.closed;
    if (!closed?.(from, this.pos.x, this.pos.z)) return;
    const free = (q: Vec3) => !closed(from, q.x, q.z) && ctx.physics.isFree(bodyBox({ pos: { x: q.x, y: q.y + 0.02, z: q.z }, radius: R, height: H }));
    const at = [{ ...this.pos, z: from.z }, { ...this.pos, x: from.x }, { ...from, y: this.pos.y }, from].find(free);
    if (!at) return;
    if (at.x !== this.pos.x) this.vel.x = 0;
    if (at.z !== this.pos.z) this.vel.z = 0;
    this.lungeLeft = 0;
    this.pos.x = at.x;
    this.pos.y = at.y;
    this.pos.z = at.z;
  }
  /** GUARD BOX, the edge: a step that began inside and would end outside (a walk, a lunge, a push, a knockback, a launch,
   *  a climb) is stopped there as by a wall. It never overrides physics: with no free place at the edge or where the step
   *  began, the body stays where physics put it. A body already outside is never moved: it walks back (comeBack). */
  private keepInBox(ctx: SimContext, box: Box3, from: Vec3): void {
    if (!insideBox(from, box) || insideBox(this.pos, box)) return;
    const free = (at: Vec3) => ctx.physics.isFree(bodyBox({ pos: { x: at.x, y: at.y + 0.02, z: at.z }, radius: R, height: H }));
    const q = clampToBox(this.pos, box);
    const at = [q, { x: from.x, y: this.pos.y, z: from.z }, from].find(free);
    if (!at) return;
    if (q.x !== this.pos.x) this.vel.x = 0;
    if (q.z !== this.pos.z) this.vel.z = 0;
    this.lungeLeft = 0;
    this.pos.x = at.x;
    this.pos.y = at.y;
    this.pos.z = at.z;
  }
  /** Is it off its own ground (knocked or pushed out where physics left no free place inside)? */
  private guardOff(): boolean {
    return this.guardBox !== null && !insideBox(this.pos, this.guardBox);
  }
  /** Can it fight a player at `at` without leaving its box: he is inside it, or (`near`) a slash lands on him from the edge: the blade's own reach, for the edge cuts the lunge short
   *  (keepInBox), its height limit and a clear line. His height is the ground under him. Beyond that it holds its ground and throws back. (Counted with the lunge, it stood idle or
   *  slashed at nothing while he threw at it from 2.4 to 3.0 m outside; the palace bench d7cf74cc, Sol on cb1796c3.) */
  private guardReaches(ctx: SimContext, at: Vec3, near: boolean): boolean {
    const box = this.guardBox;
    if (box === null || insideBox(at, box)) return true;
    const e = clampToBox(at, box);
    if (!near || distXZ(at, e) > NINJA.slashRadius) return false;
    const phys = ctx.physics;
    const him = { x: at.x, y: phys.groundHeight(at.x, at.z, at.y + 0.1).y, z: at.z };
    const lands = (f: Vec3) => Math.abs(him.y - f.y) <= NINJA_AI.meleeLevel && phys.lineOfSight({ x: f.x, y: f.y + H * 0.6, z: f.z }, { x: him.x, y: him.y + H * 0.6, z: him.z });
    if (lands({ x: e.x, y: phys.groundHeight(e.x, e.z, him.y + NINJA_AI.meleeLevel).y, z: e.z })) return true;
    return insideBox(this.pos, box) && distXZ(this.pos, at) <= slashReach() && lands(this.pos);
  }
  /** GUARD BOX, every throw start: at a player off its ground (or from off it) only within guardAnswer of being hurt by him. */
  private guardMayThrow(ctx: SimContext, p: Actor): boolean {
    const box = this.guardBox;
    return box === null || ctx.time - this.guardHurtAt <= NINJA_AI.guardAnswer || (insideBox(p.pos, box) && insideBox(this.pos, box));
  }
  /** GUARD BOX: a squad-mate's word about a player none of them can act on neither wakes one that let him go nor restarts
   *  the clock of one still watching for him. */
  private guardDeaf(ctx: SimContext, at: Vec3): boolean {
    if (this.guardBox === null || this.guardReaches(ctx, at, true)) return false;
    return this.guardIgnores || this.guardLetGo || this.aware === 'alert' || this.aware === 'searching';
  }
  /** GUARD BOX, being noticed: judged on what it perceives. Returns true while he is to be ignored out there. */
  private guardNotice(ctx: SimContext, p: Actor, seen: boolean, heard: boolean): boolean {
    const felt = seen || heard;
    const at = felt ? p.pos : this.lastKnown;
    const reach = !!at && this.guardReaches(ctx, at, seen);
    if (felt && reach) this.guardLetGo = false;
    if (this.guardIgnores) {
      // (lost to it only as seen from its post: its own walk home behind a wall is not him going away; one that stands for the time being watches)
      this.guardUnseen = felt || (this.returning && this.wayHome?.phase !== 'wait') ? 0 : this.guardUnseen + ctx.dt;
      if ((felt && reach) || this.guardUnseen >= NINJA.trackGrace + NINJA.loseSightTime) this.guardIgnores = false;
      return this.guardIgnores;
    }
    if (this.aware === 'unaware' || !at || reach) this.guardOut = 0;
    else if ((this.guardOut += ctx.dt) >= NINJA_AI.guardEdgeHold + NINJA_AI.guardLapse && this.action === 'none') {
      this.guardOut = 0;
      this.guardIgnores = true;
      this.guardUnseen = 0;
      // (its fallen mates are known by now: no new alarm from them on the way home)
      if (this.squad) {
        for (const m of this.squad.members.values()) if (m !== this && !m.alive()) this.bodiesSeen.add(m);
        for (const m of this.squad.corpses) this.bodiesSeen.add(m);
      }
      this.clearRoute();
      this.shoutIn = null;
      this.becomeUnaware(ctx);
    }
    return this.guardIgnores;
  }
  /** GUARD BOX: the throw back at a player off its ground who hurt it a moment ago. True if one began. */
  private guardThrowBack(ctx: SimContext): boolean {
    const squad = this.squad!;
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    const shot = !!p && this.seen && !this.shortRoomThrow(p) && this.grounded && this.footingT <= 0 && ctx.time - this.guardHurtAt <= NINJA_AI.guardAnswer && distXZ(this.pos, p.pos) <= NINJA.throwRangeMax && ctx.physics.lineOfSight(chestOf(this), chestOf(p));
    const tell = this.throwWarning(ctx);
    if (shot && this.throwCooldown <= 0 && (squad.throwers.has(this.id) || squad.requestThrow(this.id)) && this.myTurn(ctx, tell, true)) {
      this.role = 'throw';
      this.startThrow(ctx, p!, tell);
      return true;
    }
    squad.releaseThrow(this.id);
    this.throwHold = 0;
    return false;
  }
  /** GUARD BOX, off its ground: it walks home by a path and fights nobody (but the throw back) until it is inside. */
  private comeBack(ctx: SimContext): void {
    const squad = this.squad!;
    squad.releaseMelee(this.id);
    squad.leaveRing(this.id);
    this.role = 'return';
    if (this.aware === 'unaware') {
      this.returning = true;
      this.wayHome = null; // (shoved out of its box: a route from where it stood is none from here)
    }
    if (this.guardThrowBack(ctx)) return;
    if (this.mySurface(ctx) !== this.postSurface(ctx) && this.pursue(ctx, this.post, true)) return;
    // (to the place nearest its post that is well inside: beside the edge, "near the post" may still be outside)
    const b = this.guardBox!, m = Math.min(0.2, (b.max.x - b.min.x) / 2, (b.max.z - b.min.z) / 2);
    const goal = { x: clamp(this.post.x, b.min.x + m, b.max.x - m), y: this.post.y, z: clamp(this.post.z, b.min.z + m, b.max.z - m) };
    if (this.travel(ctx, goal, NINJA.investigateSpeed, m / 4, NINJA_AI.returnCap) === 'stuck') this.steer.resetEpisode();
  }
  /** GUARD BOX, the edge: a player beyond its reach is faced from the nearest point inside, then from its post. */
  private holdGround(ctx: SimContext, at: Vec3): void {
    const squad = this.squad!;
    squad.releaseMelee(this.id);
    squad.leaveRing(this.id);
    this.clearRoute();
    this.role = 'hold';
    if (this.guardThrowBack(ctx)) return;
    const goal = this.guardOut < NINJA_AI.guardEdgeHold ? at : this.post;
    if (this.moveTo(ctx, goal, this.guardOut < NINJA_AI.guardEdgeHold ? NINJA.chaseSpeed : NINJA.patrolSpeed, 0.3) !== 'moving') this.wantYaw = yawToward(this.pos, at);
  }
  private step(ctx: SimContext): void {
    if (!this.admit(ctx)) return;
    this.settleTurn(ctx);
    this.askPlace(ctx);
    const dt = ctx.dt;
    this.creditSlept(ctx);
    if (!this.placed) {
      this.placed = true;
      placeOnGround(ctx.physics, this.pos, R);
    }
    this.squad?.observe(ctx);
    // DISTRACTION: a player projectile hitting a solid within STEALTH.noiseImpact draws an unaware / suspicious ninja to
    // the impact point (investigate only: it never alerts on its own; alert / searching ninjas ignore it)
    const ears = earsFor(ctx);
    this.earsRef = ears;
    ears.tick(ctx.time);
    if (!this.dead && ears.lastSeq > this.heardSeq) {
      for (const im of ears.impacts) {
        if (im.seq <= this.heardSeq) continue;
        if (!this.lurking && (this.aware === 'unaware' || this.aware === 'suspicious') && ctx.player && im.ownerId === ctx.player.id && dist3(im.pos, this.pos) <= STEALTH.noiseImpact && !edgeBetween(ctx, this, im.from ? { id: ctx.player.id, pos: feetOfThrow(im.from) } : ctx.player))
          this.hearImpact(ctx, im);
      }
      this.heardSeq = ears.lastSeq;
    }
    if (this.standDownPending) {
      // E-RESUME.1: ONE squad-level stand-down per event, before any member runs perception or ambush logic this step —
      // the first member to update resets the squad and every pending member of it (dormant ones too); a member that
      // already stood down this step is not reset again (one cue per ambush, never a second spring)
      this.squad?.standDown();
      for (const m of ctx.actors) {
        if (!(m instanceof NinjaActor) || m.groupId !== this.groupId || !m.standDownPending) continue;
        m.standDownPending = false;
        if (m.alive()) m.standDown(ctx);
      }
      this.standDownPending = false;
    }
    this.health.tick(dt);
    this.steer.clearOutputs();
    this.steer.tick(dt);
    this.lastGoal = null;
    this.forceVel = null;
    this.pincerSpot = false;
    if (this.brakeNext) {
      // the back-step ended last tick: zero horizontal speed (no coasting)
      this.vel.x = 0;
      this.vel.z = 0;
      this.brakeNext = false;
    }
    this.shoutFlash = Math.max(0, this.shoutFlash - dt);

    if (this.dead) {
      this.deadTime += dt;
      // E-FINISH.1: a finished corpse HOLDS its pose where it was struck (airborne too: no drift, no fall), then drops
      if (!this.finished || this.deadTime >= REWARD.finisher.duration) this.integrate(ctx);
      this.updateAnim(dt);
      return;
    }
    if (this.inAmbush() && this.ambushTick(ctx)) {
      // lying in wait: passive (no perception, no steering), standing in its cover
      this.role = 'none';
      this.integrate(ctx);
      this.updateAnim(dt);
      return;
    }

    this.meleeRearm = Math.max(0, this.meleeRearm - dt);
    if (this.action !== 'hurt' && this.action !== 'stagger' && this.action !== 'backstep') this.flinchImmunity = Math.max(0, this.flinchImmunity - dt);
    this.backstepCd = Math.max(0, this.backstepCd - dt);
    if (!this.isDown()) this.downImmunity = Math.max(0, this.downImmunity - dt);
    this.footingT = Math.max(0, this.footingT - dt);
    // a dodge roll through a hanging / climbing / mantling ninja kicks it off (no damage)
    // (a DODGE only: a phased player also passes through bodies, but standing still in phase kicks nobody off)
    if ((this.action === 'hang' || this.action === 'mantle' || this.action === 'climb') && ctx.player && ctx.player.alive() && isPlayerActor(ctx.player) && ctx.player.motor.dodgeInvulnerable) {
      const pb = ctx.player.bounds();
      const mb = this.bounds();
      const m = PURSUIT.kickMargin;
      if (pb.min.x < mb.max.x + m && pb.max.x > mb.min.x - m && pb.max.y > mb.min.y - PURSUIT.kickReachDown && pb.min.y < mb.max.y + PURSUIT.hangReach + PURSUIT.kickReachUp && pb.min.z < mb.max.z + m && pb.max.z > mb.min.z - m) this.knockOff(ctx, true);
    }
    // TURTLING (TACTICS.turtle): the player dealt no damage and stays put → throw cooldowns run twice as fast
    this.throwCooldown = Math.max(0, this.throwCooldown - dt * (this.squad?.turtling(ctx.time) ? 2 : 1));
    this.flourish = Math.max(0, this.flourish - dt);

    this.perceive(ctx);
    if (this.shoutIn !== null) {
      this.shoutIn -= dt;
      if (this.shoutIn <= 0) this.shout(ctx);
    }

    // the sprint push is resolved BEFORE this step's action, so a strike starting now queries from the pushed pose
    // and its lunge composes with the push (v4.1 S4b)
    this.applyPush(ctx);
    // GUARD BOX: pushed off its ground in the middle of an attack, it ends there (but the throw back it is owed)
    if (this.guardOff() && (this.action === 'windup' || this.action === 'strike' || (this.action === 'throwWindup' && !(ctx.player && this.guardMayThrow(ctx, ctx.player))))) this.interruptAction();
    if (this.action === 'none') {
      this.starMade = this.starReply = false; // (he is up and free again)
      // (waiting a volley out he keeps the place in the queue he has, and asks for nothing. On every free step, not only where he would ask: a flanker asks
      // only once he stands in his place and the moment is right (pincerMelee), and one who does not see the player not at all; traced over seven volleys)
      if (this.starsComeIn(ctx.time)) this.squad?.turn?.keep(this.id, ctx.time);
    }
    if (this.starOwed !== null) {
      this.squad?.turn?.keep(this.id, ctx.time); // (in the star's flinch he cannot ask)
      this.payStar(ctx, this.starOwed);
    }
    const fan = this.fodder && this.arena ? fanRun(ctx, this) : undefined;
    if (this.action !== 'none') this.runAction(ctx);
    // After the push, before either a melee or a throw bid. Never undo an open warning.
    else if (this.arena && arrivedInAct(ctx.physics, this) && !onActiveGround(ctx.physics, this.arena, this.pos.x, this.pos.z, this.pos.y)) {
      this.releaseTokens();
      this.clearRoute();
      this.role = 'return';
      const back = this.nearestInAct(ctx, this.pos, R);
      if (back) {
        // If someone stands on the line, slip by a body-width to one side, not straight through him.
        const dir = norm3({ x: back.x - this.pos.x, y: 0, z: back.z - this.pos.z });
        if (this.bodyClearance(ctx, dir) < distXZ(back, this.pos)) {
          const side = this.id % 2 ? 2 * R : -2 * R;
          back.x += dir.z * side;
          back.z -= dir.x * side;
        }
        this.moveTo(ctx, back, NINJA.chaseSpeed, 0.05);
      }
    } else if (this.guardOff() && this.grounded && !this.dead) this.comeBack(ctx);
    else if (fan && !standsBy(ctx.physics, this)) {
      this.role = 'chase';
      this.moveTo(ctx, fan, NINJA.chaseSpeed, 0.4, true);
    } else if (this.flourish > 0) {
      this.role = 'none';
      if (this.lastKnown) this.wantYaw = yawToward(this.pos, this.lastKnown);
    } else if (this.scanT > 0 && (this.aware === 'unaware' || this.aware === 'suspicious') && !this.seated) {
      // S44: scanning back along a repeated distraction's path — standing, facing that line
      this.scanT -= ctx.dt;
      this.role = 'investigate';
      this.wantYaw = this.scanYaw; // (no steering request this step: it stands)
    } else {
      switch (this.aware) {
        case 'unaware':
          this.behaveUnaware(ctx);
          break;
        case 'suspicious':
          this.investigate(ctx);
          break;
        case 'alert':
          if ((this.reserve !== null && this.holdsBack(ctx)) || (ctx.level.battles && standsBy(ctx.physics, this))) this.standReady(ctx); // (at its post)
          else if (!this.cutsOff(ctx)) this.combat(ctx);
          break;
        case 'searching':
          if ((this.reserve !== null && this.holdsBack(ctx)) || (ctx.level.battles && standsBy(ctx.physics, this))) this.standReady(ctx); // (at its post)
          else this.search(ctx);
          break;
      }
    }
    if (this.glanceT > 0) {
      this.glanceT -= ctx.dt;
      if (this.aware === 'unaware' || this.aware === 'suspicious') this.wantYaw = this.glanceYaw;
    }
    this.integrate(ctx);
    this.trackSurface(ctx);
    this.keepTrail(ctx.physics);
    if (this.squad?.climbers.has(this.id)) {
      this.climbHeldAt = ctx.time;
      this.squad.reportClimbHeld(this.id, ctx.time);
    }
    this.updateAnim(dt);
  }

  /**
   * B15: a real grounded surface TRANSITION after integration (a link's landing, a step-up, a walk across an adjacent
   * top) onto the surface the alert ninja believes the player is on is an ARRIVAL: the pursuit is finalised and the
   * arrival registered — PURSUIT.footing for this ninja, the squad's first-arrival time for PURSUIT.surfaceDelay — before
   * any route is cleared. A ninja already standing there when its alert began keeps ordinary ground behaviour.
   */
  private trackSurface(ctx: SimContext): void {
    if (!this.grounded || this.dead) return;
    const s = this.mySurface(ctx);
    if (this.groundSurf === null) {
      this.groundSurf = s;
      this.surfSince = ctx.time;
      return;
    }
    if (s === this.groundSurf) return;
    this.groundSurf = s;
    this.surfSince = ctx.time;
    if (this.aware === 'alert' && s !== GROUND && this.lastKnown && surfaceAt(ctx.physics, this.lastKnown) === s) this.arriveOn(ctx, s);
  }

  /** Arrival on the player's surface: token released, footing, the squad's surface timer; then the route is cleared. */
  private arriveOn(ctx: SimContext, s: number): void {
    this.squad?.releaseClimb(this.id);
    this.footingT = PURSUIT.footing;
    this.squad?.arrive(s, ctx.time);
    this.unreachable = false;
    this.resetProgress();
    this.route = null;
    if (!this.climbing()) this.link = null;
    this.routeTo = GROUND - 1;
    this.apprT = 0;
    this.apprBest = Infinity;
  }

  /**
   * DISTRACTION with HABITUATION (S44). A player projectile hitting a solid nearby: a new spot starts a normal
   * investigation ('noise'). An impact within NINJA_AI.habitRadius of a spot this guard inspected in the last
   * habitMemory s only turns its head (no suspicion restart, no new travel); the habitScanAfter-th such impact makes it
   * scan back along the projectile's path for habitScanTime (a suspicion notch toward where the sound came FROM —
   * the path's direction only, never the player's position), then it looks around there and gives up as usual.
   */
  private hearImpact(ctx: SimContext, im: { pos: Vec3; from: Vec3 | null }): void {
    const t = ctx.time;
    this.inspected = this.inspected.filter((s) => t - s.time <= NINJA_AI.habitMemory);
    // the repeat counter is PER inspected point: three different points repeated once each never add up to a scan
    let same: (typeof this.inspected)[number] | null = null;
    for (const s of this.inspected) if (dist3(s.pos, im.pos) <= NINJA_AI.habitRadius && (!same || dist3(s.pos, im.pos) < dist3(same.pos, im.pos))) same = s;
    if (!same) {
      this.inspected.push({ pos: { ...im.pos }, time: t, repeats: [] });
      this.notice(ctx, im.pos, 'noise');
      return;
    }
    same.repeats = same.repeats.filter((r) => t - r <= NINJA_AI.habitMemory);
    same.repeats.push(t);
    // an active scan is not overridden by a glance (S49)
    if (this.scanT > 0) return;
    // (one scan per habitMemory: after it, repeats on the spot only turn the head — it never pins the guard down)
    const canScan = t - this.lastScan > NINJA_AI.habitMemory && !!im.from && distXZ(im.from, im.pos) >= 0.3;
    if (same.repeats.length < NINJA_AI.habitScanAfter || !canScan || !im.from) {
      if (distXZ(im.pos, this.pos) > 0.3) {
        this.glanceYaw = yawToward(this.pos, im.pos);
        this.glanceT = NINJA_AI.glanceTime;
      }
      return;
    }
    same.repeats = [];
    this.lastScan = t;
    this.scanYaw = yawToward(im.pos, im.from); // the line back along the path
    this.scanT = NINJA_AI.habitScanTime;
    this.glanceT = 0;
    if (this.seated) this.standUp();
    if (this.aware === 'unaware') {
      this.meter = Math.max(this.meter, NINJA.suspiciousAt);
      this.becomeSuspicious(ctx, this.pos, 'noise');
    }
    // after the scan: look around facing that line, where it stands (no walk), and give up on suspiciousTime
    this.stim = { ...this.pos };
    this.suspPause = 0;
    this.arrived = true;
    this.lookT = 0;
    this.lookBase = this.scanYaw;
  }

  private perceive(ctx: SimContext): void {
    const dt = ctx.dt;
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    this.seen = false;
    this.heard = false;
    this.playerId = p ? p.id : null;
    if (!p) {
      // no (living) player: nothing to perceive; an attack in progress loses its target and every token is released
      this.sighting = null;
      this.sinceSeen += dt;
      this.interruptOffence();
      this.releaseTokens();
      if (this.aware !== 'alert') this.meter = Math.max(0, this.meter - NINJA.detectDrain * dt);
      if (this.aware === 'alert' && this.sinceSeen >= NINJA.trackGrace + NINJA.loseSightTime && !this.climbing()) this.becomeSearching(ctx);
      this.discoverBodies(ctx);
      return;
    }
    this.discoverBodies(ctx);
    if (this.alarm !== null) this.gateCall(ctx);
    const lostBefore = this.sinceSeen >= NINJA.trackGrace; // he was out of perception (phased, hidden, behind cover)
    const alertish = this.aware === 'alert' || this.aware === 'searching';
    const vision = {
      range: this.visionRangeNow(alertish),
      halfAngleDeg: this.halfAngleNow(),
      // an ALERT / searching blade looks up (a player on a roof edge above it is a fight, not a plunge opening)
      upDeg: alertish ? NINJA_AI.alertUpDeg : NINJA.visionUpDeg,
      downDeg: NINJA.visionDownDeg,
      eyeHeight: NINJA.eyeHeight,
    };
    const s = canSee(ctx, this, p, vision);
    this.sighting = s;
    this.heard = canHear(this.pos, p) && !edgeBetween(ctx, this, p);
    if (this.guardBox !== null && this.guardNotice(ctx, p, s.seen, this.heard)) {
      s.seen = false;
      this.heard = false;
    }
    // the teleport fallback (no event): only across CONSECUTIVE PERCEIVED samples — an unperceived player's movement
    // (a phased walk, a hidden shadow step) never reaches this blade (v4.1 S5a)
    if (s.seen || this.heard) {
      const jumped = !!this.prevPlayerPos && this.prevPerceivedAt >= ctx.time - dt * 1.5 && dist3(this.prevPlayerPos, p.pos) > NINJA_AI.respawnJump;
      this.prevPlayerPos = { ...p.pos };
      this.prevPerceivedAt = ctx.time;
      if (jumped) {
        this.interruptOffence();
        this.releaseTokens();
        if (this.aware === 'alert') this.becomeSearching(ctx);
      }
    }
    if (s.seen) {
      this.seen = true;
      if (this.rearInquiry) this.rearInquiry = 'seen';
      if (this.startleUntil) { this.startleUntil = 0; this.stim = { ...p.pos }; }
      this.sawAt = ctx.time;
      this.meter = Math.min(1, this.meter + detectionRate(s, p, NINJA) * dt);
      // REAPPEARANCE (v4.1 S5b): an alert blade that had LOST him to his STEALTH (phased / hidden, beyond the tracking
      // grace) reacts as to a fresh detection — the same 'alerted' reaction becomeAlert plays — before any new wind-up;
      // an attack already under way when he vanished is not affected. Ordinary occlusion mid-fight (a gate post, a
      // squad-mate's angle) does not replay it (v4.2: heavies' gate-fight fingerprints unchanged)
      if (lostBefore && this.lostToStealth && this.aware === 'alert' && this.action === 'none') this.reactToSighting();
      this.lostToStealth = false;
      this.sinceSeen = 0;
      this.know(p.pos, p.vel, ctx.time, KNOW.sight);
      if (this.aware === 'alert') {
        this.squad?.share(p.pos, ctx.time, KNOW.sight);
        this.squad?.trackPlayer(p.pos, ctx.time);
      }
    } else {
      this.sinceSeen += dt;
      // a stealth loss only when the profile actually VETOED the sighting (v4.3 S-b): the same look at an unhidden
      // stand-in of him would have seen him — not merely a hidden flag while cover blocked the view anyway
      const st = stealthOf(p);
      if (st.hidden || st.phased || st.untargetable) {
        const bare = Object.create(p, { stealth: { value: () => ({ ...st, hidden: false, phased: false, untargetable: false }) } }) as Actor;
        if (canSee(ctx, this, bare, vision).seen) this.lostToStealth = true;
      }
      if (this.aware !== 'alert') this.meter = Math.max(0, this.meter - NINJA.detectDrain * dt);
    }
    switch (this.aware) {
      case 'unaware':
      case 'suspicious':
        if (this.meter >= 1) this.becomeAlert(ctx, 'sight', p.pos, p.vel, KNOW.sight);
        else if (s.seen && this.meter >= NINJA.suspiciousAt) this.becomeSuspicious(ctx, p.pos, 'sight');
        else if (this.heard) {
          if (this.aware === 'unaware' && !s.seen && inRearArc(this, p)) {
            this.startleUntil = ctx.time + REAR_STARTLE;
            this.rearInquiry = 'heard';
          }
          this.becomeSuspicious(ctx, p.pos, 'noise');
        }
        break;
      case 'alert':
        if (!s.seen && this.heard) {
          this.know(p.pos, null, ctx.time, KNOW.heard); // heard: a perceived position
          this.squad?.share(p.pos, ctx.time, KNOW.heard);
        }
        if (this.calledTo && (s.seen || this.heard || this.unreachable || ctx.time >= this.calledUntil || distXZ(this.pos, this.calledTo) <= NINJA_AI.gateArrive || (this.lastKnown && distXZ(this.lastKnown, this.calledTo) > 1))) this.calledTo = null; // (there, or it knows better)
        if (!this.calledTo && this.sinceSeen >= NINJA.trackGrace + NINJA.loseSightTime && !this.climbing()) this.becomeSearching(ctx); // a climber finishes the climb first
        break;
      case 'searching':
        if (s.seen) this.becomeAlert(ctx, 'sight', p.pos, p.vel, KNOW.sight); // searching ─seen→ alert, immediately
        else if (this.heard) {
          this.know(p.pos, null, ctx.time, KNOW.heard);
          this.searchT = 0;
          this.arrived = false;
        }
        break;
    }
  }

  /** On the way up a face: the hop onto it, the climb, the mantle (hits knock it off; it finishes before searching). */
  private climbing(): boolean {
    return this.action === 'climbJump' || this.action === 'climb' || this.action === 'hang' || this.action === 'mantle' || this.action === 'hop' || this.action === 'dropOut' || this.action === 'kick';
  }
  /** In a kinematic manoeuvre (it cannot yield to a body: walkers yield to it). */
  inManoeuvre(): boolean {
    return this.climbing() || this.isDown();
  }
  /**
   * E-SLEEP (Actor.canSleep, the Sim's `activation`): may the Sim skip or thin this blade's updates? True ONLY while
   * that cannot be noticed: it has updated at least once (placed, listening, in its squad), it has no patrol route,
   * it is 'unaware' and doing nothing but standing idle (guard / seated / at its post) — no action, no forced move, push, lunge or brake pending, no
   * distraction scan / glance / flourish / pending shout, not returning to its post, on the ground — its squad is wholly
   * at rest (nobody stirred, no token held, the ambush not sprung, not a boss's escort), no unread distraction noise
   * is waiting in the Sim's ears, no burning patch near it, and it is not one of the never-sleeping posts (boss group,
   * arena, a long-reach ambush). A dead body sleeps only once it has expired (and lies on the ground).
   * O(1): field reads and the squad's counters; allocates nothing. Events (a hit, a squad-mate's relay, a fire lit)
   * change these fields directly, so the very next evaluation sees them without an update.
   */
  canSleep(ctx?: SimContext): boolean | 'hold' {
    // an inert duplicate or a retired instance never acts: let the Sim skip it (it is never ticked at full rate)
    if (this.admission === 'inert' || this.retired) return true;
    if (!this.placed || !this.squad || this.neverSleeps || this.standDownPending || this.rearm) return false;
    if (this.alarm !== null && ctx && this.gateCrossed(ctx)) return false; // (asked of a sleeper too, on every step)
    // a body keeps ticking until it has expired (its expiry clock runs in update: a dormant corpse would never expire
    // and could be "discovered" long after the full-rate run had removed it — E-SLEEP.1)
    if (this.dead) return this.grounded && this.corpseExpired();
    if (ctx) this.squad.observe(ctx); // (core passes the step's context: ONE group read per step for the squad)
    if (!this.atRest()) return false;
    // E-SLEEP.5: never while ANOTHER living body (any group or faction) is close enough to touch it — separation would
    // move it at full rate (shared bodyNearby; without the step's context, the squad's latest one)
    const c = ctx ?? (this.squad.lastContext as SimContext | null);
    if (c && bodyNearby(c, this)) {
      this.squad.wake(); // SQUAD HOLD: a body close enough to touch a member wakes its whole cell
      return false;
    }
    if (!this.squad.atRest(ctx?.time)) return false;
    // SQUAD HOLD: its whole cell is held this step (Squad.holdNow: every member ready, nothing in the wake box) — the
    // Sim skips it at any distance; otherwise the distance tiers as before
    if (ctx && this.meter === 0 && this.holdReady() && this.squad.holdNow(ctx)) {
      // held this step: the Sim skips its update — its own at-rest clocks advance here instead, once
      this.heldTick(ctx);
      return 'hold';
    }
    return true;
  }
  /** Not asked (Actor.sleepsOn): his question keeps nothing but the squad's picture of the step. One whom a gate can call watches the
   *  player's feet on every step, and is asked. */
  sleepsOn(ctx: SimContext): boolean {
    if (this.admission === 'inert' || this.retired) return true;
    if (this.alarm !== null || !this.squad) return false;
    if (this.dead) return this.grounded && this.corpseExpired();
    if (this.squad.heldUp) return false;
    this.squad.observe(ctx);
    return this.restsItself();
  }
  /** SQUAD HOLD (HoldMember): at rest with an empty detection meter and no other body close enough to touch it. */
  holdReady(): boolean {
    if (this.admission === 'inert' || this.retired || this.dead) return true;
    if (!this.placed || !this.squad || this.neverSleeps || this.standDownPending || this.rearm || this.meter !== 0) return false;
    if (!this.atRest()) return false;
    // its turn toward its post yaw has settled (the next update would not move it: an exponential damp reaches a fixed
    // point) — a held guard faces exactly where an updated one would
    if (dampAngle(this.yaw, this.wantYaw, NINJA.turnRate, FIXED_DT) !== this.yaw) return false;
    if (this.footingT !== 0 || this.shoutFlash !== 0) return false;
    // (another body close enough to touch it is its own canSleep's test, every step, before it can be held)
    // its support is terrain or a STATIC solid of the level, and no moving solid touches its body
    const c = this.squad!.lastContext as SimContext | null;
    return c === null || this.staticSupport(c);
  }
  /** Its support at its feet is terrain or one of the level's own solids (cached while it has not moved). */
  private supportAt: Vec3 | null = null;
  private supportStatic = false;
  private supportVersion = NaN;
  private supportCount = -1;
  /** Re-checked whenever it moved, the dynamic solids changed (PhysicsWorld.dynamicVersion) or a static solid was added. */
  private staticSupport(ctx: SimContext): boolean {
    const p = this.pos;
    // (#470 gate C, in front of the cache — checked on every call; the cache and its key exactly as on main)
    if (supportOnCap(ctx.physics, p.x, p.y, p.z, R, H)) return false;
    const c = this.supportAt;
    const v = ctx.physics.dynamicVersion();
    const n = ctx.level.solids.length;
    if (c && c.x === p.x && c.y === p.y && c.z === p.z && v === this.supportVersion && n === this.supportCount) return this.supportStatic;
    const g = ctx.physics.groundHeight(p.x, p.z, p.y + 0.05);
    // standing ON it (its feet at the support's top: a body whose floor just went is not "on terrain" 4 m below)
    let ok = Math.abs(g.y - p.y) <= 0.02 && (g.solid === null || ctx.level.solids.includes(g.solid));
    // and no moving solid touches its body (a gate leaf or bar swinging into it would push it)
    if (ok) {
      const b = this.bounds();
      const m = 0.05;
      for (const d of ctx.physics.dynamicSolids()) {
        const q = d.box;
        if (q.min.x < b.max.x + m && q.max.x > b.min.x - m && q.min.y < b.max.y + m && q.max.y > b.min.y - m && q.min.z < b.max.z + m && q.max.z > b.min.z - m) {
          ok = false;
          break;
        }
      }
    }
    this.supportStatic = ok;
    this.supportAt = { x: p.x, y: p.y, z: p.z };
    this.supportVersion = v;
    this.supportCount = n;
    return ok;
  }
  /**
   * E-SLEEP.1, the opening of EVERY step a member advances (update() and the held tick share it): the time since its last
   * step that this step's dt does not cover — skipped while dormant, or the shortfall when a hit-stop step is shorter
   * than the one before — is credited to its cooldowns (capped); then its last-update time is this step's.
   */
  private creditSlept(ctx: SimContext): void {
    const slept = this.lastUpdateAt === -Infinity ? 0 : ctx.time - this.lastUpdateAt - ctx.dt;
    this.lastUpdateAt = ctx.time;
    if (slept > 1e-6) this.elapseSlept(Math.min(slept, SLEEP.sleptCap));
  }
  /**
   * SQUAD HOLD: the step's at-rest bookkeeping of a HELD member, run by its cell instead of update() — exactly what
   * update() would change for a member at rest (it neither perceives anything, nor steers, nor moves: the cell's wake
   * box guarantees it), in update()'s own order: its clocks run, its distraction feed is read (every impact is outside
   * the box, so beyond its hearing), its last-seen clock and its animation time advance. So the member that wakes is
   * the member that had updated every step.
   */
  heldTick(ctx: SimContext): void {
    if (this.dead || this.admission === 'inert' || this.retired) return;
    // ONCE per step (whatever asks): the clocks of a step are advanced by its update OR by this, never both
    if (this.lastUpdateAt === ctx.time) return;
    const dt = ctx.dt;
    // the same step opening as update(): its uncovered time credited first (a hit-stop step SHORTER than the last one
    // leaves time no dt covers — update() credits it to the cooldowns, so the held tick does too)
    this.creditSlept(ctx);
    const ears = earsFor(ctx);
    this.earsRef = ears;
    this.heardSeq = ears.lastSeq;
    this.health.tick(dt);
    this.steer.tick(dt);
    if (this.inAmbush()) {
      // lying in wait: update() returns after its ambush step (no other clock runs)
      this.updateAnim(dt);
      return;
    }
    this.meleeRearm = Math.max(0, this.meleeRearm - dt);
    this.flinchImmunity = Math.max(0, this.flinchImmunity - dt);
    this.backstepCd = Math.max(0, this.backstepCd - dt);
    if (!this.isDown()) this.downImmunity = Math.max(0, this.downImmunity - dt);
    this.throwCooldown = Math.max(0, this.throwCooldown - dt * (this.squad?.turtling(ctx.time) ? 2 : 1));
    this.sinceSeen += dt; // (perception: nothing seen)
    this.updateAnim(dt);
  }
  /** SQUAD HOLD (HoldMember): its post grown by its farthest sight (seated or standing) and the loudest sound it hears
   *  (a sprint through a thicket, a landing, an impact), and its ambush trigger's circle; plus HOLD.travel. */
  growWakeBox(box: { min: Vec3; max: Vec3 } | null): { min: Vec3; max: Vec3 } {
    const r = Math.max(this.visionRangeNow(false), STEALTH.noiseThicketSprint, STEALTH.noiseSprint, STEALTH.noiseLand, STEALTH.noiseImpact) + HOLD.travel;
    const b = box ?? { min: { x: Infinity, y: Infinity, z: Infinity }, max: { x: -Infinity, y: -Infinity, z: -Infinity } };
    const add = (p: Vec3, g: number) => {
      b.min.x = Math.min(b.min.x, p.x - g);
      b.min.y = Math.min(b.min.y, p.y - g);
      b.min.z = Math.min(b.min.z, p.z - g);
      b.max.x = Math.max(b.max.x, p.x + g);
      b.max.y = Math.max(b.max.y, p.y + g);
      b.max.z = Math.max(b.max.z, p.z + g);
    };
    add(this.pos, r);
    if (this.ambush && this.lurking) add(this.ambush.at, this.ambush.radius + NINJA_AI.ambushDy + HOLD.travel);
    return b;
  }
  /**
   * E-SLEEP.5 (shared RestingActor): this blade is doing NOTHING — its own sleep conditions WITHOUT the group check, so
   * squad-mates of any class (archers, bandits, heavies) can ask it. True for a body, an inert duplicate and a retired
   * instance (they never act).
   */
  atRest(): boolean {
    if (this.admission === 'inert' || this.retired || this.dead) return true;
    // E-SLEEP.5: a fresh body of its group it has not yet seen lies within its discovery range: it is about to act
    return this.restsItself() && !this.unseenBodyNear(this.squad?.lastContext ?? null);
  }
  /** The part of it that is his alone: nobody has alerted, hit, called or moved him. */
  private restsItself(): boolean {
    if (!this.placed || this.neverSleeps || this.standDownPending || this.rearm) return false;
    // PATROLS NEVER SLEEP (E-SLEEP.1): a thinned or frozen patrol is somewhere else when the player arrives — only the
    // motionless sleep (idle guards, seated resters, blades standing at their post)
    if (this.patrolRoute !== null) return false;
    if (this.aware !== 'unaware' || this.action !== 'none' || !this.grounded || this.guardIgnores) return false;
    // E-SLEEP.3: only once it has STOPPED — no residual speed, no movement requested (a frozen coast would be noticed)
    if (this.vel.x !== 0 || this.vel.z !== 0 || this.steer.wish.x !== 0 || this.steer.wish.z !== 0) return false;
    if (this.push !== null || this.forceVel !== null || this.brakeNext || this.lungeLeft > 0) return false;
    if (this.scanT > 0 || this.glanceT > 0 || this.flourish > 0 || this.shoutIn !== null || this.returning) return false;
    if (this.firesNear.size > 0) return false;
    if (this.earsRef !== null && this.earsRef.lastSeq > this.heardSeq) return false;
    if (this.lurking && this.found) return false;
    return true;
  }
  private neverSleeps = false;
  /** Killed by a finisher: the corpse opens with the 'finished' pose (REWARD.finisher.duration). */
  private finished = false;
  /** It keeps its squad's stirred set itself (Squad.atRest reads other classes' awareness() instead). */
  readonly reportsStirred = true;
  /** Retired by the game (Actor.retire): nothing of this instance runs any more. */
  private retired = false;
  /** Sim time of its last update (E-SLEEP.1: the time it slept is what the next update did not cover). */
  private lastUpdateAt = -Infinity;
  /** Its own projectiles thrown (the ones still in flight are removed on retire). */
  private readonly thrown: ProjectileLike[] = [];
  /** The shuriken of its present turn (squad.turn): the turn lasts until it is past him. */
  private readonly turnShots: ProjectileLike[] = [];
  private earsRef: { readonly lastSeq: number } | null = null;
  /** Burning patches (fireZone ids) lit within reach of this blade (kept by the fireZone / fireZoneEnd events). */
  private readonly firesNear = new Set<number>();

  /**
   * E-SLEEP.2 ADMISSION — ONE idempotent step, run at the start of every path by which this blade can act or be seen to
   * act (update, receiveHit, notice, relay; its listeners exist only once admitted), whichever comes first:
   * - its id is CLAIMED in this simulation. A second live actor with an id that is already live (the original still in
   *   the sim, not retired, not inert) is REJECTED in every build before it registers any handler or joins a squad, and
   *   is INERT for good: update / receiveHit / notice do nothing, alive() false, canSleep() true. Dev and tests throw;
   *   a production build logs once. (The boss modules' rule: boss/shared/liveIds.ts.)
   * - a PREDECESSOR with its id (removed from the sim without retire()) is torn down now, while it still owns its claims;
   * - it joins its squad and publishes its CURRENT awareness to the squad's stirred set; its listeners are registered.
   */
  private admit(ctx: SimContext): boolean {
    if (this.admission !== 'pending') return this.admission === 'admitted';
    if (this.retired) {
      this.admission = 'inert';
      return false;
    }
    const owner = idOwner(ctx, this.id);
    if (owner && owner !== this) {
      this.admission = 'inert';
      const msg = `[enemies] same-id live duplicate rejected: a second blade with id ${this.id} while an earlier one is still live — it is inert (a spawn id must be unique)`;
      if (isProductionBuild()) {
        let logged = loggedDuplicates.get(ctx.physics);
        if (!logged) loggedDuplicates.set(ctx.physics, (logged = new Set()));
        if (!logged.has(this.id)) {
          logged.add(this.id);
          console.error(msg);
        }
      } else throw new Error(msg);
      return false;
    }
    this.admission = 'admitted';
    this.steer.closed = closedGround(ctx.physics, this);
    const battle = battleOf(ctx.level, this.groupId);
    this.arena = battle?.ground && battle.acts?.length ? battle : undefined;
    this.room = !!battle?.room;
    let sq = squadFor(ctx.physics, this.groupId);
    const holder = sq.members.get(this.id);
    // the PREDECESSOR holding this id in the squad: a blade removed from the sim without retire() (or superseded by
    // this earlier one) is retired now, while it still owns its claims, listeners and shurikens; a CORPSE stays a body
    // the squad can discover (Squad.join keeps it); another class's stale entry is dropped by join
    if (holder && holder !== this && holder instanceof NinjaActor && !holder.retired && !holder.dead) {
      holder.retire(ctx);
      sq = squadFor(ctx.physics, this.groupId); // (E-SLEEP.4: the last member gone, the registry may hold a NEW squad)
    }
    this.squad = sq;
    sq.join(this);
    sq.observe(ctx);
    sq.setStirred(this.id, !this.dead && this.aware !== 'unaware');
    if (!this.dead) this.listen(ctx);
    return true;
  }
  private admission: 'pending' | 'admitted' | 'inert' = 'pending';
  /** Rejected as a same-id duplicate (boss/shared/liveIds interop: an inert actor never owns an id). */
  get inert(): boolean {
    return this.admission === 'inert';
  }
  /** Its ACTUAL death — a death frees its id (liveIds interop). */
  idDead(): boolean {
    return this.dead;
  }

  /** Its event handlers (registered once, on admission; all removed by stopListening on death / retire). */
  private listen(ctx: SimContext): void {
    if (this.listening) return;
    this.listening = true;
    // E-SLEEP: a burning patch lit within reach keeps this blade awake until it ends (set by the event itself — no
    // update needed for the next canSleep() to see it)
    const offFire = ctx.events.on('fireZone', (f) => {
      if (this.retired) return;
      if (Math.hypot(f.pos.x - this.pos.x, f.pos.z - this.pos.z) <= f.radius + R + SLEEP.fireNear && Math.abs(f.pos.y - this.pos.y) <= H + SLEEP.fireNear) this.firesNear.add(f.id);
    });
    const offFireEnd = ctx.events.on('fireZoneEnd', (f) => this.firesNear.delete(f.id));
    // E-RESUME: the player's death (and the game's resume at a shrine, or a reload) — stand down at the next update
    const offRespawn0 = ctx.events.on('playerRespawn', () => (this.standDownPending = !this.retired));
    const offDied = ctx.events.on('playerDied', () => (this.standDownPending = !this.retired));
    const offRespawn = () => {
      offRespawn0();
      offDied();
      offFire();
      offFireEnd();
    };
    if (this.ambush) {
      const offHit = ctx.events.on('hit', (h) => {
        if (!this.retired && ctx.player && h.attackerId === ctx.player.id && h.targetId !== this.id) this.playerHitOtherSeq = ++ambushSeq;
      });
      this.unlisten = () => {
        offRespawn();
        offHit();
      };
    } else this.unlisten = offRespawn;
  }

  /**
   * E-SLEEP.2: before a HIT lands on a blade that slept (dormant: no update for more than a thin interval), the time it
   * slept is credited to its cooldowns first — as its next update would — so the hit meets the state the full-rate run
   * would have. Thin gaps are left to the next update's dt (crediting them here would count them twice).
   */
  private settleSlept(ctx: SimContext): void {
    if (this.lastUpdateAt === -Infinity) return;
    const pending = ctx.time - this.lastUpdateAt;
    if (pending <= ACTIVATION.thinEvery * FIXED_DT + 1e-6) return;
    this.elapseSlept(Math.min(pending - FIXED_DT, SLEEP.sleptCap));
    this.lastUpdateAt = ctx.time - FIXED_DT; // (the coming update covers only this step)
  }

  /** Cooldowns and timers that would have run out while the Sim skipped it (E-SLEEP.1). */
  private elapseSlept(t: number): void {
    this.throwCooldown = Math.max(0, this.throwCooldown - t);
    this.meleeRearm = Math.max(0, this.meleeRearm - t);
    this.backstepCd = Math.max(0, this.backstepCd - t);
    this.flinchImmunity = Math.max(0, this.flinchImmunity - t);
    this.downImmunity = Math.max(0, this.downImmunity - t);
    this.health.tick(t);
    // (no corpse catch-up: an unexpired corpse keeps ticking, and time before a death is never corpse age — E-SLEEP.2)
  }

  /**
   * Actor.retire (captain #196): the game is about to REMOVE this living blade (a boss group re-spawned on resume).
   * The same teardown as its death and more: every claim released (melee / throw / climb tokens, ring slot, slash and
   * interval reservations, its squad membership and stirred entry), its shurikens in flight removed, every event
   * handler it registered removed — and nothing of this instance runs afterwards (update returns at once).
   */
  /** Remove its own shurikens still in flight (stuck ones stay where they are). */
  private cutThrown(): void {
    for (const p of this.thrown) {
      const q = p as ProjectileLike & { cut?: () => void; isStuck?: () => boolean };
      if (q.alive() && !q.isStuck?.()) q.cut?.();
    }
    this.thrown.length = 0;
  }

  retire(ctx: SimContext): void {
    if (this.retired) return;
    this.retired = true;
    const admitted = this.admission === 'admitted';
    this.admission = 'inert';
    this.stopListening();
    this.clearStars();
    if (!admitted) return;
    // OBJECT-IDENTITY-SAFE: squad claims are released only while THIS instance holds the id — a late retire() of an
    // old blade never strips a fresh same-id blade that has taken its place
    const owns = !!this.squad && this.squad.members.get(this.id) === this;
    if (!owns) this.squad = null;
    this.wayHome = null;
    this.interruptAction();
    this.releaseTokens();
    this.clearRoute();
    this.cutThrown();
    if (owns) this.squad!.leave(this.id);
    void ctx;
  }

  /**
   * May a launcher throw it into the air right now? ONE predicate for the combat cue and the receiver: alive, standing
   * on the ground (a first launch needs footing), a light class (every blade), not on a face / in a manoeuvre, not
   * down / launched / getting up, outside the shared knockdown / launch immunity, and not lying in wait / rising.
   * An ineligible launch hit is the ordinary heavy stagger it also is.
   */
  launchable(): boolean {
    return !this.dead && this.grounded && !this.climbing() && !this.isDown() && this.downImmunity <= 0 && !this.inAmbush();
  }
  /** Knocked down by a leg cut, LAUNCHED into the air, or getting up (KNOCKDOWN / LAUNCH): cannot act, cannot yield. */
  isDown(): boolean {
    return !this.dead && (this.action === 'down' || this.action === 'getUp' || this.action === 'launched');
  }

  /**
   * Approaching is not exclusive (B14), so several pursuers may converge on one take-off: a walker yields to a
   * squad-mate in a kinematic manoeuvre (it cannot be pushed) — it does not step toward one within two bodies.
   */
  private yieldsTo(ctx: SimContext, goal: Vec3): boolean {
    const dx = goal.x - this.pos.x;
    const dz = goal.z - this.pos.z;
    for (const a of ctx.actors) {
      if (a === this || !(a instanceof NinjaActor) || !a.alive() || !a.inManoeuvre() || Math.abs(a.pos.y - this.pos.y) >= H) continue;
      const ox = a.pos.x - this.pos.x;
      const oz = a.pos.z - this.pos.z;
      if (Math.hypot(ox, oz) < 2 * R + 0.35 && dx * ox + dz * oz > 0) return true;
    }
    return false;
  }

  /** Attached to the face (kinematic: no gravity, no steering). */
  /** Pursuing (or in a manoeuvre): it may be in a kinematic manoeuvre during this step. */
  mayManoeuvre(): boolean {
    return this.role === 'climb' || this.manoeuvring();
  }

  /** In a kinematic pursuit manoeuvre (validated against bodies; it does not yield to separation). */
  manoeuvring(): boolean {
    return this.onFace() || this.action === 'climbJump';
  }

  private onFace(): boolean {
    return this.action === 'climb' || this.action === 'hang' || this.action === 'mantle' || this.action === 'hop' || this.action === 'dropOut' || this.action === 'kick';
  }

  /**
   * BODY DISCOVERY (v2): a dead or assassinated squad-mate whose corpse has not expired, within
   * NINJA_AI.bodySightRange, inside the vision cone (and its vertical limits) with a clear line of sight, that this ninja
   * has not reacted to yet → suspicious, walk to the body, then alert (reason 'body': it shouts) and search it longer.
   */
  private discoverBodies(ctx: SimContext): void {
    if (this.aware === 'alert' || this.bodyAt) return;
    const sq = this.squad;
    if (!sq) return;
    const eye = this.eye();
    const f = forwardFromYaw(this.yaw);
    // (members, then the bodies of members whose id a fresh member took — E-SLEEP.3)
    for (const a of sq.members.values()) if (this.considerBody(ctx, sq, a, eye, f)) return;
    for (let i = sq.corpses.length - 1; i >= 0; i--) {
      const c = sq.corpses[i] as SquadMember & { corpseExpired?: () => boolean };
      if (c.corpseExpired?.() || !ctx.actors.includes(c as unknown as Actor)) {
        sq.corpses.splice(i, 1);
        continue;
      }
      if (this.considerBody(ctx, sq, c, eye, f)) return;
    }
  }
  /**
   * A body of its group it has not yet seen (the ONE rule of body discovery, also read by canSleep / atRest): a dead
   * actor of its group, of any class that leaves a corpse (`hasCorpse`), not expired, still a real actor of the sim,
   * and a REAL death — never a retired instance or a rejected (inert) duplicate (E-SLEEP.5d).
   */
  private unseenBody(ctx: { readonly actors: readonly unknown[] }, a: SquadMember): boolean {
    // A silent kill at the table does not become a shouted alarm on the next step.
    if (this.room && a instanceof NinjaActor && a.assassinated) return false;
    const m = a as SquadMember & { groupId?: number; retired?: boolean; inert?: boolean };
    return a !== this && !m.retired && !m.inert && !a.alive() && m.groupId === this.groupId && isActorLike(a) && hasCorpse(a) && !a.corpseExpired() && !this.bodiesSeen.has(a) && ctx.actors.includes(a);
  }
  /**
   * E-SLEEP.5: an UNSEEN body of its group lies within its body-discovery range (NINJA_AI.bodySightRange + 1 m, by
   * distance alone — conservative: whether the cone would see it is left to the full-rate update). E-SLEEP.5d: over
   * DISCOVERY'S OWN candidate lists (the squad's members of any class, then the retained bodies of members whose id a
   * fresh member took), with discovery's own rule (`unseenBody`) — so waking and discovering cannot disagree; O(squad).
   */
  private unseenBodyNear(ctx: { readonly actors: readonly unknown[] } | null): boolean {
    const sq = this.squad;
    if (!ctx || !sq || this.aware === 'alert' || this.bodyAt) return false;
    const R2 = (NINJA_AI.bodySightRange + 1) ** 2;
    for (const a of sq.members.values()) if (this.unseenBodyWithin(ctx, a, R2)) return true;
    for (const a of sq.corpses) if (this.unseenBodyWithin(ctx, a, R2)) return true;
    return false;
  }
  private unseenBodyWithin(ctx: { readonly actors: readonly unknown[] }, a: SquadMember, R2: number): boolean {
    if (a.alive()) return false;
    const dx = a.pos.x - this.pos.x;
    const dy = a.pos.y - this.pos.y;
    const dz = a.pos.z - this.pos.z;
    return dx * dx + dy * dy + dz * dz <= R2 && this.unseenBody(ctx, a);
  }
  /** One candidate body: discovered now (true) or not. */
  private considerBody(ctx: SimContext, sq: Squad, a: SquadMember, eye: Vec3, f: Vec3): boolean {
    {
      // every class that leaves a corpse (blade, archer, phantom, heavy): `hasCorpse`, read only through Actor members
      // (only real sim actors: a squad may hold non-living PLACEHOLDER members — the archer's landing reservations)
      if (!this.unseenBody(ctx, a) || !isActorLike(a) || !hasCorpse(a)) return false; // (the second half narrows the type only)
      const diedAt = sq.deathTime(a, ctx.time);
      if (!this.bodyInView(ctx, a, eye, f)) return false;
      this.bodiesSeen.add(a);
      this.bodyAt = { ...a.pos };
      this.bodyDiedAt = diedAt;
      this.bodyOf = a;
      // a searching ninja keeps searching but goes to the body first (S18); others turn suspicious and walk to it
      if (this.aware === 'searching') this.arrived = false;
      else this.becomeSuspicious(ctx, a.pos, 'body');
      return true;
    }
  }

  /** Is this corpse inside the vision cone (and its vertical limits), within range, with a clear line of sight? */
  private bodyInView(ctx: SimContext, a: Actor, eye: Vec3 = this.eye(), f: Vec3 = forwardFromYaw(this.yaw)): boolean {
    const c = { x: a.pos.x, y: a.pos.y + 0.3, z: a.pos.z };
    const dx = c.x - eye.x;
    const dy = c.y - eye.y;
    const dz = c.z - eye.z;
    const flat = Math.hypot(dx, dz);
    if (Math.hypot(dx, dy, dz) > NINJA_AI.bodySightRange) return false;
    if (flat > 0.3 && (dx * f.x + dz * f.z) / flat < Math.cos(deg(this.halfAngleNow()))) return false;
    const elev = (Math.atan2(dy, flat) * 180) / Math.PI;
    if (elev > NINJA.visionUpDeg || elev < -NINJA.visionDownDeg) return false;
    return ctx.physics.lineOfSight(eye, c);
  }

  /**
   * Walk to a discovered body. Real arrival (steering 'arrived' within NINJA_AI.bodyFoundRange) raises the alarm: alert
   * ('body', shouts), learning the body position stamped with the TIME OF DEATH (any fresher player observation wins).
   * An unreachable body only ends the walk (the caller looks around; no shout). Returns true while still walking.
   */
  private goToBody(ctx: SimContext): boolean {
    const at = this.bodyAt!;
    const r = this.travel(ctx, at, NINJA.investigateSpeed, 0.6, NINJA_AI.investigateCap);
    if (r === 'moving' || (r === 'blocked' && this.travelT < NINJA_AI.giveUpTime * 0.5)) return true;
    this.bodyAt = null;
    const body = this.bodyOf;
    this.bodyOf = null;
    // found = steering arrived, within bodyFoundRange in 3D (not a floor above / below) and with a clear line to it
    const c = { x: at.x, y: at.y + 0.3, z: at.z };
    if (r === 'arrived' && dist3(this.pos, at) <= NINJA_AI.bodyFoundRange && ctx.physics.lineOfSight(this.eye(), c)) {
      this.becomeAlert(ctx, 'body', at, null, KNOW.relayed, this.bodyDiedAt);
      return false;
    }
    // could not reach it: a still-visible, unexpired corpse keeps it suspicious (no alarm)
    if (body && !body.corpseExpired() && this.bodyInView(ctx, body) && this.aware === 'suspicious') this.suspTime = 0;
    return false;
  }

  /**
   * Where the ninja believes the player is: the perceived position this step, else (within NINJA.trackGrace of the last
   * sighting) the last observed position extrapolated with the last observed velocity, else null.
   */
  private believedTarget(ctx: SimContext): Vec3 | null {
    const p = ctx.player;
    if (!p || !p.alive()) return null; // no living target: nothing to predict (S10)
    if (this.seen || this.heard) return p.pos;
    if (!this.lastKnown || this.sinceSeen >= NINJA.trackGrace) return null;
    const t = this.sinceSeen;
    return { x: this.lastKnown.x + this.lastKnownVel.x * t, y: this.lastKnown.y, z: this.lastKnown.z + this.lastKnownVel.z * t };
  }

  private shout(ctx: SimContext): void {
    this.shoutIn = null;
    this.shoutFlash = 0.6;
    // the shout relays this ninja's own knowledge, stamped with when it was OBSERVED (not when it is shouted)
    const at = this.lastKnown ?? this.pos;
    const observedAt = this.lastKnown ? this.lastKnownTime : ctx.time;
    this.squad?.share(at, observedAt, KNOW.relayed);
    for (const a of ctx.actors) {
      if (a === this || !a.alive() || !isEnemyActor(a) || a.groupId !== this.groupId) continue;
      if (Math.hypot(a.pos.x - this.pos.x, a.pos.y - this.pos.y, a.pos.z - this.pos.z) > NINJA.groupAlertRange) continue;
      if (a instanceof NinjaActor) a.relay(ctx, at, observedAt);
      else a.notice(ctx, at, 'group');
    }
  }

  // ---------------------------------------------------------------- behaviours
  /** Only on a refusal. Project onto the boxes and keep the nearest legal result; another
   *  act's ground, a shut part or a passage cannot vouch for a point. A return aims a little
   *  past the line so steering cannot stop within its arrival tolerance on the wrong side. */
  private nearestInAct(ctx: SimContext, p: Vec3, inset = 0): Vec3 | null {
    const b = this.arena!;
    let best: Vec3 | null = null, distance = Infinity;
    const tryBox = (box: Box3, margin: number) => {
      const x = clamp(p.x, box.min.x - margin, box.max.x + margin);
      const z = clamp(p.z, box.min.z - margin, box.max.z + margin);
      const d = (x - p.x) ** 2 + (z - p.z) ** 2;
      if (d >= distance || !inArena(ctx.physics, this, x, z, p.y)) return;
      best = { x, y: p.y, z };
      distance = d;
    };
    for (const act of b.acts!) for (const box of act.ground ?? b.ground ?? []) {
      if (b.strip) tryBox(box, b.strip - inset);
      tryBox(box, 0);
    }
    return best;
  }
  private moveTo(ctx: SimContext, goal: Vec3, speed: number, arrive: number, capDirect = false): SteerResult {
    if (this.guardBox !== null && !this.guardOff()) goal = clampToBox(goal, this.guardBox);
    if (this.arena && !inArena(ctx.physics, this, goal.x, goal.z, goal.y)) {
      const inside = this.nearestInAct(ctx, goal);
      if (!inside) return 'blocked';
      goal = inside;
    }
    speed = walkerSpeed(ctx, this.pos, speed); // (thick bamboo slows it as it slows him)
    this.lastGoal = { ...goal };
    // a walker never steps toward a squad-mate in a kinematic manoeuvre (it cannot yield): wait a step
    this.yielded = this.grounded && this.yieldsTo(ctx, goal);
    if (this.yielded) return 'moving';
    const r = this.steer.seek(ctx.physics, { pos: this.pos, vel: this.vel, grounded: this.grounded }, goal, speed, arrive, ctx.dt, capDirect);
    if (this.steer.moveYaw !== null) this.wantYaw = this.steer.moveYaw;
    return r;
  }

  /**
   * Walk toward `goal` and report 'stuck' after NINJA_AI.giveUpTime without net progress (the distance to the goal has
   * not shrunk by NINJA_AI.netProgress), or when steering gave up.
   */
  private travel(ctx: SimContext, goal: Vec3, speed: number, arrive: number, cap: number, capDirect = false): SteerResult | 'stuck' {
    // (left as it is, the Lead, 8328ab6a: an interruption does not end this clock. One who was on his way home, fought, and is sent home again from farther
    // off can be called stuck on a clear way; it costs him one question, wayHome.ts, and his post stays his post)
    // ONE absolute watchdog per goal (B8): only a material improvement of the best straight-line distance, or of the
    // farthest a detour has carried the body from where it first had to leave the straight line, buys more time
    // (NINJA_AI.giveUpTime); local steering transitions never do; the goal's total time is capped at `cap`.
    if (!this.travelGoal || distXZ(this.travelGoal, goal) > 1) {
      this.travelGoal = { ...goal };
      this.travelBest = Infinity;
      this.travelT = 0;
      this.travelDeadline = NINJA_AI.giveUpTime;
      this.detourAnchor = null;
      this.detourBest = 0;
    }
    this.travelT += ctx.dt;
    const r = this.moveTo(ctx, goal, speed, arrive, capDirect);
    if (r === 'arrived') {
      this.travelGoal = null;
      return r;
    }
    const d = distXZ(this.pos, goal);
    if (d < this.travelBest - NINJA_AI.netProgress) {
      this.travelBest = d;
      this.travelDeadline = this.travelT + NINJA_AI.giveUpTime;
    }
    if (this.steer.following) {
      if (!this.detourAnchor) this.detourAnchor = { ...this.pos };
      const a = distXZ(this.pos, this.detourAnchor);
      if (a > this.detourBest + NINJA_AI.netProgress) {
        this.detourBest = a;
        this.travelDeadline = this.travelT + NINJA_AI.giveUpTime;
      }
    }
    if (this.travelT >= this.travelDeadline || this.travelT >= cap) {
      this.travelGoal = null;
      return 'stuck';
    }
    return r;
  }


  private nearestRoutePoint(): number {
    let best = 0;
    let bd = Infinity;
    this.patrolRoute!.forEach((p, i) => {
      const d = distXZ(p, this.pos);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    return best;
  }

  /** A few points of the way it goes while it is away from its post, or from its patrol (wayHome.ts). Nothing for one that never leaves. */
  private keepTrail(phys: SimContext['physics']): void {
    // (on a way home only while he walks a new one: no point is dropped where he stands and asks, or he would go "back" to his own feet)
    if (this.dead || !this.grounded || (this.wayHome !== null && this.wayHome.phase !== 'walk')) return;
    if (!this.trail?.n) {
      const p = this.post, dx = this.pos.x - p.x, dz = this.pos.z - p.z, d2 = dx * dx + dz * dz;
      if (this.patrolRoute ? this.aware === 'unaware' : d2 <= WAY.leave * WAY.leave) return;
      this.trail ??= new Trail();
      this.trail.solids = phys.level.solids.length;
      // (it has just stepped off its post: the way back ends there. One that was put down farther off has not come from it)
      if (!this.patrolRoute && d2 <= (WAY.leave + 0.5) ** 2) this.trail.add(p.x, p.y, p.z);
    }
    this.trail!.add(this.pos.x, this.pos.y, this.pos.z);
  }

  /** It is there: the way home and the way it came are forgotten. */
  private endWayHome(): void {
    this.wayHome = null;
    this.trail?.clear();
  }

  /** Can something stand between him and this point of his own path that did not stand there when he came? Only what the game sets up and takes away (gates,
   *  barriers: the dynamic solids), or a solid added since his path began. */
  private newOnTrail(phys: SimContext['physics'], p: Vec3): boolean {
    if (phys.level.solids.length !== this.trail!.solids) return true;
    const a = this.pos, x0 = Math.min(a.x, p.x) - R, x1 = Math.max(a.x, p.x) + R, z0 = Math.min(a.z, p.z) - R, z1 = Math.max(a.z, p.z) + R;
    const y0 = Math.min(a.y, p.y) + MOVE.stepHeight, y1 = Math.max(a.y, p.y) + BODY_SIZE.ninja.height;
    return phys.dynamicSolids().some(({ box: b }) => b.max.x > x0 && b.min.x < x1 && b.max.z > z0 && b.min.z < z1 && b.max.y > y0 && b.min.y < y1);
  }

  /** On its straight way home, has it got no nearer to `goal` for WAY.asksAfter s? Standing at a wall or pacing along it is the same: at the palace's east wall they went up and down for 11 s
   *  (the palace bench 4ce1c343), for travel() gives another giveUpTime, 6 s, whenever a detour carries it farther along. Asked on every step of that way; a pause in the asking begins it
   *  anew, and so does making way for a mate: that is no wall. (The pause is measured from the END of the step before: in a hit-stop the steps are short, Sol on 244cb1f4.) */
  private getsNoNearer(ctx: SimContext, goal: Vec3): boolean {
    const d = distXZ(this.pos, goal);
    if (this.yielded || ctx.time - this.homeSeen > 1.5 * FIXED_DT || d < this.homeBest - WAY.nearer) {
      this.homeBest = d;
      this.homeSince = ctx.time;
    }
    this.homeSeen = ctx.time + ctx.dt;
    return ctx.time - this.homeSince >= WAY.asksAfter - 1e-9;
  }

  /** Stuck on its straight way: from the next step on it looks for another (findHome). */
  private startWayHome(ctx: SimContext): void {
    this.wayHome = new WayHome(this.wayPlanner(ctx.physics), this.trail);
    this.steer.resetEpisode();
  }

  /**
   * One step of the way home of one that was stuck (wayHome.ts says where to; this walks). 'home': it is at `to`; 'back': it is back where
   * the way it came began; else null. It is unaware all the while, awake (`returning`, or a patrol) and perceives as ever.
   */
  private findHome(ctx: SimContext, to: Vec3, arrive: number): 'home' | 'back' | null {
    const w = this.wayHome!;
    const there = () => distXZ(this.pos, to) <= arrive + 0.05 && Math.abs(this.pos.y - to.y) < 1;
    if (there()) return 'home'; // (put back on it while it stood, too)
    // over climbs and drops first, as ever, when the post is on another surface: before every question
    if (!this.patrolRoute && w.asking(ctx.time) && this.mySurface(ctx) !== this.postSurface(ctx) && this.pursue(ctx, to, true)) {
      w.drop();
      return null;
    }
    const phys = ctx.physics;
    const box = this.guardBox;
    const limits = { closed: this.steer.closed, inBox: box && ((x: number, z: number) => insideBox({ x, y: 0, z }, box)) };
    // (in the air his height is no place to ask from: the planner would call every step from it too deep)
    if (!this.grounded && w.asking(ctx.time)) return null;
    // (his own path he trusts as to walls and corners, not as to what he may not cross: fighting he may have come through deeper water than he wades)
    const sees = (p: Vec3) => canWalk(phys, this.pos, p) && mayWalk(phys, this.pos, [p], limits);
    const goal = w.step(ctx.time, this.pos, to, (from, route) => new RouteLook(phys, from, route, limits), sees, (p) => mayWalk(phys, this.pos, [p], limits, false) && (!this.newOnTrail(phys, p) || sees(p)));
    if (!goal) {
      this.role = w.phase === 'wait' ? 'guard' : 'return';
      if (w.phase === 'wait' && !this.patrolRoute) this.wantYaw = this.postYaw;
      return null; // (no steering request: it stands)
    }
    const r = this.travel(ctx, goal, NINJA.patrolSpeed, w.atLast() ? arrive : WAY.arrive, NINJA_AI.returnCap, true);
    if (r === 'arrived') {
      this.steer.resetEpisode();
      const end = w.reached(ctx.time);
      return end === 'back' && there() ? 'home' : end;
    }
    if (r === 'stuck') {
      w.failed(ctx.time);
      this.steer.resetEpisode();
    }
    return null;
  }

  private behaveUnaware(ctx: SimContext): void {
    if (this.returning) {
      this.role = 'return';
      if (this.patrolRoute) {
        this.routeIdx = this.nearestRoutePoint();
        this.routePause = 0;
        this.returning = false;
      } else if (this.wayHome) {
        this.role = 'return';
        if (this.findHome(ctx, this.post, 0.25) === 'home') {
          this.endWayHome();
          this.returning = false;
          this.wantYaw = this.postYaw;
        }
        return;
      } else {
        // home by links (drops) when the post is on another surface
        if (this.mySurface(ctx) !== this.postSurface(ctx) && this.pursue(ctx, this.post, true)) return;
        const r = this.travel(ctx, this.post, NINJA.patrolSpeed, 0.25, NINJA_AI.returnCap);
        if (r === 'arrived' || (r === 'stuck' && this.rearm)) {
          if (r === 'arrived') this.endWayHome();
          this.returning = false;
          this.wantYaw = this.postYaw;
          if (this.rearm) {
            // E-RESUME: back in its hide — it lies in wait again (unsprung, unfound)
            this.rearm = false;
            this.lurking = true;
            this.sprung = false;
            this.found = false;
            this.seated = false;
          }
        } else if (r === 'stuck' || (!this.rearm && this.getsNoNearer(ctx, this.post))) {
          // the straight way is no way: look for another (its post stays its post). Not one going back to its hide: where that one gives up it lies in wait
          this.travelGoal = null;
          this.startWayHome(ctx);
        }
        return;
      }
    }
    if (!this.patrolRoute) {
      this.role = 'guard';
      this.wantYaw = this.postYaw;
      // a resting ninja sits back down once it is at its post, facing its yaw
      if (this.rests && !this.seated && Math.abs(angleDiff(this.yaw, this.postYaw)) < 0.1 && Math.hypot(this.vel.x, this.vel.z) < 0.2) this.seated = true;
      return;
    }
    this.role = 'patrol';
    if (this.wayHome) {
      const w = this.wayHome, stood = w.phase === 'wait';
      const end = this.findHome(ctx, this.patrolRoute[this.routeIdx], 0.2);
      if (end !== null) {
        // on its round again (back where it had left it: from there the straight ways first)
        this.endWayHome();
        if (end === 'home') this.routePause = NINJA_AI.patrolPause;
      } else if (w.phase === 'wait' && !stood) this.routeIdx = (this.routeIdx + 1) % this.patrolRoute.length; // (its next try is for the next point)
      return;
    }
    if (this.routePause > 0) {
      this.routePause -= ctx.dt;
      if (this.routePause <= 0) this.routeIdx = (this.routeIdx + 1) % this.patrolRoute.length;
      else this.wantYaw = yawToward(this.pos, this.patrolRoute[(this.routeIdx + 1) % this.patrolRoute.length]);
      return;
    }
    const r = this.travel(ctx, this.patrolRoute[this.routeIdx], NINJA.patrolSpeed, 0.2, NINJA_AI.returnCap);
    if (r === 'arrived') {
      this.routeFails = 0;
      this.trail?.clear();
      this.routePause = NINJA_AI.patrolPause;
    } else if (r === 'stuck' || r === 'blocked') {
      // unreachable patrol point: skip it; if none is reachable straight on, look for a way (its round stays its round)
      this.routeIdx = (this.routeIdx + 1) % this.patrolRoute.length;
      if (++this.routeFails >= this.patrolRoute.length) {
        this.routeFails = 0;
        this.startWayHome(ctx);
      }
      this.steer.resetEpisode();
    }
  }

  private lookAround(dt: number): void {
    this.lookT += dt;
    if (this.lookT >= NINJA_AI.lookSweep) {
      this.lookT = 0;
      this.lookSide = this.lookSide === 1 ? -1 : 1;
    }
    this.wantYaw = this.lookBase + this.lookSide * deg(NINJA_AI.lookSweepDeg);
  }

  private investigate(ctx: SimContext): void {
    this.role = 'investigate';
    if (ctx.time + 1e-9 < this.startleUntil) { this.wantYaw = this.yaw; return; }
    this.startleUntil = 0;
    const stim = this.stim ?? this.pos;
    if (this.seated) {
      // seated: it only turns to look (stays sitting); it stands up if the suspicion lasts NINJA_AI.sitStandAfter
      this.wantYaw = yawToward(this.pos, stim);
      this.seatedSusp += ctx.dt;
      this.suspTime += ctx.dt;
      if (this.seatedSusp >= NINJA_AI.sitStandAfter) this.standUp();
      else if (this.suspTime >= NINJA.suspiciousTime) this.becomeUnaware(ctx);
      return;
    }
    if (this.suspPause > 0) {
      this.suspPause -= ctx.dt;
      this.wantYaw = yawToward(this.pos, stim);
    } else if (!this.arrived) {
      if (this.bodyAt) {
        if (this.goToBody(ctx) || this.aware !== 'suspicious') return;
        this.arrived = true; // could not reach the body: look around from here, then walk back
        this.startLook();
        return;
      }
      const r = this.travel(ctx, stim, NINJA.investigateSpeed, 0.6, NINJA_AI.investigateCap);
      if (r === 'arrived' || r === 'stuck' || (r === 'blocked' && this.travelT >= NINJA_AI.giveUpTime * 0.5)) {
        this.arrived = true; // reached it — or gave up: look around from here, then walk back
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
    if (this.bodyAt) {
      // a body found while searching: go to it first (the search clock waits); arrival raises the alarm
      this.goToBody(ctx);
      return;
    }
    this.searchT += ctx.dt;
    const lk = this.lastKnown ?? this.post;
    // the last PERCEIVED position is on another surface (a roof, a crate top): follow it there by links first; while
    // that is not possible yet (retry cooldown, token taken) look around below it instead of "arriving" under it
    const above = !!this.lastKnown && this.grounded && surfaceAt(ctx.physics, this.lastKnown) !== this.mySurface(ctx);
    if (!this.arrived && this.lastKnown && this.pursue(ctx, this.lastKnown)) return;
    if (!this.arrived && above && distXZ(this.pos, this.lastKnown!) < 3) this.lookAround(ctx.dt);
    else if (!this.arrived) {
      const r = this.travel(ctx, lk, NINJA.investigateSpeed, 0.8, NINJA_AI.investigateCap);
      if (r === 'arrived' || r === 'stuck') {
        this.arrived = true;
        this.startLook();
      }
    } else this.lookAround(ctx.dt);
    if (this.searchT >= NINJA.searchTime) this.becomeUnaware(ctx);
  }

  private resetProgress(): void {
    this.progressRef = Infinity;
    this.noProgress = 0;
    this.strideFrom = null;
    this.stride = 0;
  }

  // ---------------------------------------------------------------- the gate's call (EnemySpawn.alarm)
  /** Did his feet pass through one of the gates in this step, he neither sneaking nor in Phase? The whole way of the step counts: a Phase step
   *  is up to 6 m long and would jump over a gate. The spot is kept until its own next update. Asked of a sleeper too: allocates nothing. */
  private gateCrossed(ctx: SimContext): boolean {
    const p = ctx.player;
    if (this.gateAt) return true;
    // (back at its post and calm, by itself: the gate can call it again, on every visit; one still on its way home it cannot)
    if (this.gateSpent && this.aware === 'unaware' && !this.returning) this.gateSpent = false;
    if (this.gateSpent || !p || !p.alive() || this.dead) return false;
    const a = this.gateFrom, b = this.gateTo;
    if (this.gateAsked !== ctx.time) {
      // (not on the step before: he came from nowhere: a respawn, or it was not asked for a while)
      const last = ctx.time - this.gateAsked < 0.05 && dist3(b, p.pos) < NINJA_AI.gateStep ? b : p.pos;
      a.x = last.x;
      a.y = last.y;
      a.z = last.z;
      b.x = p.pos.x;
      b.y = p.pos.y;
      b.z = p.pos.z;
      this.gateAsked = ctx.time;
      // (a Phase step belongs to the state in which he began it, the Lead; nothing else moves him a metre in one step)
      const quiet = stealthOf(p).sneaking || isPhased(p);
      this.quietWay = dist3(a, b) > 1 ? this.quietThen : quiet;
      this.quietThen = quiet;
    }
    const n = Math.max(1, Math.ceil(dist3(a, b) / 0.25));
    for (let i = 1; i <= n; i++) {
      const f = i / n, x = a.x + (b.x - a.x) * f, y = a.y + (b.y - a.y) * f, z = a.z + (b.z - a.z) * f;
      for (const g of this.alarm!) if (x >= g.min.x && x <= g.max.x && y >= g.min.y && y <= g.max.y && z >= g.min.z && z <= g.max.z) {
        if (this.quietWay) return false;
        this.gateAt = { x, y, z };
        this.gateBox = g;
        return true;
      }
    }
    return false;
  }
  private gateCall(ctx: SimContext): void {
    if (!this.gateCrossed(ctx)) return;
    const at = this.gateAt!;
    this.gateAt = null;
    // (one of them is after him with him in sight, or was a moment ago: nobody needs a call, the gate says nothing, and none is used up)
    for (const m of this.squad?.members.values() ?? []) if (m instanceof NinjaActor && m.alive() && m.aware === 'alert' && ctx.time - m.sawAt <= NINJA.trackGrace) return;
    // (what an earlier fight left behind: he was out of its reach then)
    this.unreachable = false;
    this.resetProgress();
    this.notice(ctx, at, 'group');
    if ((this.aware as Awareness) !== 'alert') return;
    this.gateSpent = true;
    // (each of the group hears it for itself, on the same step: the first one says it for all)
    const sq = this.squad;
    if (sq && Math.abs(ctx.time - sq.gateAlarmAt) > 0.5) {
      sq.gateAlarmAt = ctx.time;
      const from = { x: 0, y: 0, z: 0 };
      let n = 0;
      for (const m of sq.members.values()) if (m.alive() && (m === this || !(m instanceof NinjaActor && m.gateSpent))) { // (those it calls now)
        from.x += m.pos.x;
        from.y += m.pos.y;
        from.z += m.pos.z;
        n++;
      }
      if (n) ctx.events.emit('gateAlarm', { groupId: this.groupId, gate: boxCenter(this.gateBox!), from: { x: from.x / n, y: from.y / n, z: from.z / n } });
    }
    this.calledTo = at;
    this.calledUntil = ctx.time + 3 + (2 * distXZ(this.pos, at)) / NINJA.chaseSpeed; // (the way there may wind)
  }

  // ---------------------------------------------------------------- the reserve (EnemySpawn.reserve)
  /** Going alert: the first of its group to do so (no other is alert or searching) chooses who holds back in this alarm; at
   *  least two always attack. */
  private chooseReserve(ctx: SimContext, at: Vec3 | null): void {
    const sq = this.squad;
    if (!sq) return;
    const mates: NinjaActor[] = [];
    for (const m of sq.members.values()) if (m instanceof NinjaActor && m.reserve !== null && m.alive()) mates.push(m);
    if (this.aware === 'searching' || (sq.reserve && mates.some((m) => m !== this && (m.aware === 'alert' || m.aware === 'searching')))) return; // (the same alarm)
    const him = ctx.player && ctx.player.alive() ? ctx.player.pos : (at ?? this.pos);
    const far = (m: NinjaActor) => distXZ(m.pos, him);
    // (one he has just struck is in the middle of its flinch or its fall)
    const may = mates.filter((m) => m.action === 'none' && far(m) > NINJA_AI.reserveNear);
    may.sort((a, b) => far(b) - far(a) || a.id - b.id);
    sq.reserve = { since: ctx.time, held: new Set(may.slice(0, Math.max(0, Math.min(this.reserve!.hold, mates.length - 2))).map((m) => m.id)), fought: false, on: false, joined: false, at: NaN };
  }
  /** Struck by him while chosen to hold back: they join, though the shout may not have reached it yet. (Chosen in an alarm that is
   *  over: the next one makes a fresh record.) */
  private struckInReserve(): void {
    const r = this.reserve !== null ? this.squad?.reserve : null;
    if (r?.held.has(this.id)) r.joined = true;
  }
  /** Alert or searching: does it still hold back? Judged once per step for all of them, so they join on the same step. */
  private holdsBack(ctx: SimContext): boolean {
    const r = this.squad!.reserve;
    if (!r || !r.held.has(this.id)) return false;
    if (r.joined || r.at === ctx.time) return !r.joined;
    r.at = ctx.time;
    const held: NinjaActor[] = [];
    let others = 0; // the other living members …
    let on = 0; // … and those of them that have not let him go
    for (const m of this.squad!.members.values()) {
      if (!m.alive()) continue;
      if (m instanceof NinjaActor && r.held.has(m.id)) held.push(m);
      else {
        others++;
        if (!(m instanceof NinjaActor) || m.aware !== 'unaware') on++;
      }
    }
    r.on = on > 0;
    if (r.on) r.fought = true;
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    // (two attack while two live: the nearest to him takes the place of one that fell)
    held.sort((a, b) => (p ? distXZ(a.pos, p.pos) - distXZ(b.pos, p.pos) : 0) || a.id - b.id);
    for (; others < 2 && held.length; others++, on++) r.held.delete(held.shift()!.id);
    const near = (m: NinjaActor) => !!p && distXZ(p.pos, m.pos) <= NINJA_AI.reserveNear && Math.abs(p.pos.y - m.pos.y) <= NINJA_AI.reserveBand;
    const missed = (m: NinjaActor) =>
      !!p && earsFor(ctx).impacts.some((im) => im.ownerId === p.id && im.time >= r.since && Math.hypot(distXZ(im.pos, m.pos), im.pos.y - clamp(im.pos.y, m.pos.y, m.pos.y + H)) <= NINJA_AI.reserveMiss);
    if (ctx.time - r.since >= this.reserve!.joinAfter || held.some((m) => near(m) || missed(m))) r.joined = true;
    else if (r.fought && on === 0) this.becomeUnaware(ctx); // the others have let him go: home with them
    return r.held.has(this.id) && !r.joined;
  }
  /** Holding back: at its post, facing him, with no token and no route; it looks for him from there and gives up as usual. */
  private standReady(ctx: SimContext): void {
    if (this.aware === 'unaware') return;
    this.squad!.release(this.id);
    this.clearRoute();
    this.throwHold = 0;
    this.role = 'hold';
    if (!this.seen && this.squad!.center) this.know(this.squad!.center, null, this.squad!.centerTime, this.squad!.centerRank);
    const walks = !this.regrouping && !this.pinnedOnWall && distXZ(this.pos, this.post) > 0.3 && this.moveTo(ctx, this.post, NINJA.patrolSpeed, 0.25) === 'moving';
    if (!walks && this.lastKnown) this.wantYaw = yawToward(this.pos, this.lastKnown);
    // (it does not give him up by its own clock while the others are after him; where he is it has from them)
    if (this.squad!.reserve?.on) this.searchT = 0;
    else if (this.aware === 'searching' && (this.searchT += ctx.dt) >= NINJA.searchTime) this.becomeUnaware(ctx);
  }
  /** Opt-in marker for Battles.cutOffs (Lead b419865f): this class reads cutOffFor() and moves to held points. */
  readonly canCutOff = true;
  /** The point it was last told to hold (enemies/cutOff.ts); and it has found no way there: it fights then, until it is told of another. */
  private cutOffTo: Vec3 | null = null;
  private cutOffLost = false;
  /** Where it is to cut the player off now; null: nowhere, it fights as ever. */
  private cutOffPoint(ctx: SimContext): Vec3 | null {
    const to = ctx.level.battles ? cutOffFor(ctx.physics, this.id) : null;
    if (to !== this.cutOffTo) {
      this.cutOffTo = to;
      this.cutOffLost = false;
      this.travelGoal = null; // (a new way, with a clock of its own)
    }
    return to && !this.cutOffLost && this.aware === 'alert' && ctx.player?.alive() && !this.squad?.turn?.holds(this.id) ? to : null;
  }
  /** IT CUTS HIM OFF: it runs to its point and stands there facing him, with no token and no place near him, and begins nothing. False: this step it fights. */
  private cutsOff(ctx: SimContext): boolean {
    const to = this.cutOffPoint(ctx);
    if (!to || !this.grounded) return false;
    if (this.comeIn(ctx, null)) return true;
    this.squad!.release(this.id);
    this.throwHold = 0;
    if (distXZ(this.pos, to) > NINJA_AI.cutOffArrive || Math.abs(to.y - this.pos.y) > MOVE.stepHeight) {
      // (up a stair or a climb by links, as on its way home: no pursuit token and no shout)
      if (this.mySurface(ctx) !== surfaceAt(ctx.physics, to) && this.pursue(ctx, to, true)) return true;
      this.role = 'hold';
      const r = this.travel(ctx, to, NINJA.chaseSpeed, NINJA_AI.cutOffArrive / 2, NINJA_AI.returnCap);
      if (r === 'moving') return true;
      if (r === 'stuck') {
        this.cutOffLost = true;
        this.steer.resetEpisode();
      }
    } else {
      this.role = 'hold';
      this.travelGoal = null;
      this.clearRoute();
    }
    this.wantYaw = yawToward(this.pos, this.lastKnown ?? ctx.player!.pos);
    return true;
  }
  /** One of its alarm's reserve, alert or searching: 'holding' / 'joined' (tests, debug); else null. */
  reserveState(): 'holding' | 'joined' | null {
    const r = this.reserve !== null && !this.dead && (this.aware === 'alert' || this.aware === 'searching') ? this.squad?.reserve : null;
    return r?.held.has(this.id) ? (r.joined ? 'joined' : 'holding') : null;
  }

  private combat(ctx: SimContext): void {
    const squad = this.squad!;
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    // an "unreachable" ninja positions itself relative to the last observed position to regain a line of sight
    // no living player (ghost, dead): no target and no tokens — keep heading for the remembered spot (S10)
    const target = p ? (this.believedTarget(ctx) ?? (this.unreachable ? this.lastKnown : null)) : null;
    if (this.unreachable) {
      this.unreachableT += ctx.dt;
      const lk = target ?? this.lastKnown;
      const overhead = !!lk && lk.y - this.pos.y > OVERHEAD && distXZ(this.pos, lk) < 4;
      if (this.unreachableT >= NINJA_AI.unreachableRetry && !overhead) {
        this.unreachable = false;
        this.resetProgress();
      }
    }

    // PURSUIT (v3): the player is on a surface walking does not reach — follow by nav links
    const aim = target ?? (p ? this.lastKnown : null);
    if (this.guardBox !== null && aim && !this.guardReaches(ctx, aim, this.seen)) return this.holdGround(ctx, aim);
    if (aim && !this.room && indoorsOn(ctx, this.groupId) && this.goIndoors(ctx, aim)) return;
    // Last reds at the well: the lid is a different walking surface, but a blade reaches across its lip.
    // Stop routing, not the footing, token, turn or warning checks below.
    if (p && this.seen && this.grounded && drillOrder(this)?.last
        && Math.abs(p.pos.y - this.pos.y) <= NINJA_AI.meleeLevel && distXZ(this.pos, p.pos) <= this.slashStart(ctx)
        && this.mySurface(ctx) !== surfaceAt(ctx.physics, p.pos) && ctx.physics.lineOfSight(chestOf(this), chestOf(p))) {
      this.clearRoute();
      if (this.unreachable) {
        this.unreachable = false;
        this.resetProgress();
      }
    } else if (aim && (this.pursue(ctx, aim) || this.leaveTakeoff(ctx, aim))) return;
    // footing: a ninja that just arrived (on the player's surface) needs PURSUIT.footing before it may attack
    if (this.footingT > 0) {
      this.role = 'none';
      if (aim) this.wantYaw = yawToward(this.pos, aim);
      return;
    }

    if (this.comeIn(ctx, target)) return;
    if (!target) {
      // lost the player: run to the last observed position (the lose-sight timer is running)
      squad.release(this.id);
      this.throwHold = 0;
      const lk = this.lastKnown;
      this.role = 'chase';
      if (!lk) return;
      // (no place near him: it looks for him from outside)
      const near = squad.turn?.limit(ctx.time)?.within ?? 0, far = distXZ(this.pos, lk);
      if (!this.mayClose && far <= near + 1) {
        const out = norm3({ x: this.pos.x - lk.x, y: 0, z: this.pos.z - lk.z });
        if (far < near + TURN.clear) this.moveTo(ctx, this.onSurface(ctx, { x: lk.x + out.x * (near + 2), y: this.pos.y, z: lk.z + out.z * (near + 2) }).goal, NINJA.patrolSpeed, 0.5);
        this.wantYaw = yawToward(this.pos, lk);
        return;
      }
      // (sent to a gate it goes on round whatever is in the way: `calledUntil` bounds it)
      if (!this.calledTo) this.trackProgress(ctx, Math.hypot(distXZ(this.pos, lk), lk.y - this.pos.y), distXZ(this.pos, lk), lk.y - this.pos.y, true, lk);
      this.moveTo(ctx, lk, NINJA.chaseSpeed, 0.8);
      return;
    }

    const dxz = distXZ(this.pos, target);
    const dy = target.y - this.pos.y;
    const inMelee = dxz <= NINJA.meleeRange && Math.abs(dy) <= NINJA_AI.meleeLevel;
    const clearShot = !!p && this.seen && !this.shortRoomThrow(p) && ctx.physics.lineOfSight(chestOf(this), chestOf(p)) && this.guardMayThrow(ctx, p);

    // role: keep a held token; else melee, else the throw token, else the ring (tokens are mutually exclusive)
    let role: NinjaRole;
    // Don't keep charging the foot of a ledge to rediscover that he can't slash a hanging body.
    // Get into throwing range instead; the throw still needs sight, its cooldown and its turn.
    const hanging = Math.abs(dy) > NINJA_AI.meleeLevel && clearShot && p.view().anim === 'ledgeHang';
    const outOfReach = this.unreachable || hanging;
    if (!this.mayClose || hanging) squad.releaseMelee(this.id);
    // A place is for pressing on foot. Don't let a refused bid keep a blade at throwing distance.
    const turn = this.fodder && battleOf(ctx.level, this.groupId)?.acts?.length ? squad.turn : null;
    const press = turn && this.mayClose && !outOfReach;
    const atRing = turn?.ring(this.id) && Math.abs(dy) <= NINJA_AI.meleeLevel;
    if (turn && (press || atRing)) {
      // The bid reads the preceding picture. A newly visible thrower may still owe the long warning.
      const tell = this.throwWarning(ctx);
      const visible = clearShot && this.grounded && this.throwCooldown <= 0 && ctx.time >= this.ambushStrikeAt
        && dxz >= NINJA.throwRangeMin && dxz <= NINJA.throwRangeMax && inPicture(ctx, { ...this.pos, y: this.pos.y + H / 2 });
      // Keep at most one ring bid live, never with 'owed' priority. A placed bidder closes while he waits.
      if (atRing && !visible) squad.releaseThrow(this.id);
      if (visible && p && (squad.throwers.has(this.id) || squad.throwers.size < NINJA.throwTokens)
          && (!atRing || squad.requestThrow(this.id)) && !this.starsComeIn(ctx.time)
          && turn.ask(this.id, ctx.time, false, tell, Infinity, !!atRing, this.arriving(ctx))) {
        if (!atRing) squad.requestThrow(this.id);
        this.role = 'throw';
        this.startThrow(ctx, p, tell);
        return;
      }
    }
    if (press && this.meleeRearm <= 0 && squad.requestMelee(this.id)) role = 'melee';
    else if (atRing) role = 'hold';
    else if (squad.melee.has(this.id)) role = 'melee';
    else if (squad.throwers.has(this.id)) role = 'throw';
    // PUNISH RECOVERY: a player seen recovering inside this ninja's slash reach is worth a free token at once (the
    // re-arm delay is waived; the token limit, slash spacing and the full telegraph still apply)
    else if (this.mayClose && !outOfReach && (this.meleeRearm <= 0 || (TACTICS.punishRecovery && dxz <= slashReach() && this.playerRecovering(ctx))) && squad.requestMelee(this.id)) role = 'melee';
    else if (this.throwCooldown <= 0 && clearShot && (outOfReach || dxz <= NINJA.throwRangeMax) && squad.requestThrow(this.id)) role = 'throw';
    else role = outOfReach || !this.mayClose ? 'hold' : 'ring'; // (no place near him: it holds off at throwing distance)
    if (role !== 'ring') squad.leaveRing(this.id);
    if (role !== 'throw') this.throwHold = 0;
    this.role = role;

    if (role === 'melee') {
      if (this.unreachable) {
        squad.releaseMelee(this.id);
        return;
      }
      this.trackProgress(ctx, Math.hypot(dxz, dy), dxz, dy, !inMelee, target);
      const lead = squad.leadAttacker();
      if (TACTICS.pincer && lead && lead.id !== this.id) {
        this.pincerMelee(ctx, target, lead.pos, dxz, dy);
        return;
      }
      // with TACTICS.longWindup the telegraph starts from the edge of the slash reach (the lunge closes in):
      // slashReach() − 0.1 = NINJA.meleeRange + slashLunge × slashLungeTime − 0.1 ≈ 2.88 m
      // PUNISH RECOVERY: a player seen recovering from a swipe / spin is attacked from anywhere inside the slash reach
      if (dxz <= this.slashStart(ctx) && Math.abs(dy) <= NINJA_AI.meleeLevel && this.grounded && this.seen) {
        this.wantYaw = yawToward(this.pos, target);
        if (squad.canSlash(this.id, ctx.time + this.slashWarning(ctx), ctx.time) && this.surfaceReady(ctx) && this.myTurn(ctx, this.slashWarning(ctx))) this.startWindup(ctx);
      } else {
        this.moveTo(ctx, target, NINJA.chaseSpeed, NINJA.meleeRange * 0.6);
        if (dxz <= NINJA.meleeRange) this.wantYaw = yawToward(this.pos, target);
      }
      return;
    }

    if (role === 'throw' || role === 'hold') {
      const holds = role === 'throw';
      if (holds) this.throwHold += ctx.dt;
      // keep (or get to) a distance inside the throw band, on our side of the player. Against a player standing high
      // above (a perch), the band moves out until he is inside the vision cone's vertical limit (else nobody could
      // ever see — or throw at — a player on a 10 m wall)
      const rise = target.y + 0.85 - (this.pos.y + NINJA.eyeHeight);
      // (S43: an alert thrower looks up to NINJA_AI.alertUpDeg, so that limit — not the unaware 30° — sets the band)
      const upLimit = this.aware === 'unaware' || this.aware === 'suspicious' ? NINJA.visionUpDeg : NINJA_AI.alertUpDeg;
      const sightMin = rise > 0 ? rise / Math.tan(deg(upLimit - NINJA_AI.perchMarginDeg)) : 0;
      // capped: the whole band (and any goal) stays inside the alert vision range; a perch whose sight angle needs more
      // is geometrically impossible — stop manufacturing a throw line and let the lost-sight timer run (S19)
      const cap = NINJA.visionRangeAlert - 1;
      const impossible = sightMin > cap - 1;
      const bandMin = Math.min(Math.max(NINJA.throwRangeMin, sightMin), cap - 1);
      // A yard thrower closes with the others instead of settling eighteen metres away.
      const bandMax = Math.min(Math.max(this.fodder && drillOrder(this) ? 12 : NINJA.throwRangeMax, bandMin + 2), cap);
      let goal: Vec3 | null = null;
      const away = norm3({ x: this.pos.x - target.x, y: 0, z: this.pos.z - target.z });
      const ringAt = (d: number): Vec3 => ({ x: target.x + away.x * d, y: this.pos.y, z: target.z + away.z * d });
      if (impossible) goal = null;
      else if (dxz < bandMin) goal = ringAt(Math.min(bandMin + 1, bandMax));
      else if (dxz > bandMax) goal = ringAt(Math.max(bandMax - 1, bandMin));
      // S35: a retreat never leaves the current surface (defensive moves: one rule with the back-step and the ring)
      const retreat = goal && dxz < bandMin ? this.onSurface(ctx, goal) : null;
      if (retreat?.clipped) goal = retreat.goal;
      if (atRing && !this.mayClose && !impossible && dxz <= bandMax) {
        const edge = goal ?? this.pos;
        const better = this.roomOnRim(ctx, target, edge);
        if (better !== edge) goal = better;
      }
      const cornered = !!retreat?.clipped && !!goal && distXZ(goal, this.pos) < 0.6;
      const pace = !this.mayClose && dxz < bandMin && goal !== this.rim?.at ? NINJA.patrolSpeed : NINJA.chaseSpeed;
      const r = goal && !cornered ? this.moveTo(ctx, goal, pace, 0.5) : 'arrived';
      // he has walked up to one that holds off, and it cannot back away: its answer is owed
      if (!this.mayClose && r !== 'moving' && dxz <= slashReach() && Math.abs(dy) <= NINJA_AI.meleeLevel && this.grounded && this.seen && this.myTurn(ctx, this.slashWarning(ctx), true)) {
        this.wantYaw = yawToward(this.pos, target);
        this.startWindup(ctx);
        return;
      }
      if (r !== 'moving') this.wantYaw = yawToward(this.pos, target);
      const inBand = dxz >= bandMin - 0.5 && dxz <= bandMax + 0.5;
      // cornered at the edge: a legal close throw (clear shot, ≥ TACTICS.cornerThrowMin away) or give the reservation back
      const tooClose = cornered && dxz < TACTICS.cornerThrowMin;
      if (holds && clearShot && p && this.grounded && !tooClose && ctx.time >= this.ambushStrikeAt && (inBand || r !== 'moving' || cornered) && dxz <= bandMax + 0.5) {
        const tell = this.throwWarning(ctx);
        // A throw across a height he cannot slash needs no place at the player's feet. Lack of progress
        // on a crowded flat floor also sets `unreachable`, but it does not excuse the ring's place limit.
        const aboveOrBelow = Math.abs(p.pos.y - this.pos.y) > NINJA_AI.meleeLevel;
        if (this.myTurn(ctx, tell, outOfReach && aboveOrBelow && !this.mayClose)) {
          this.startThrow(ctx, p, tell);
          this.throwCornered = cornered;
        } else this.throwHold = 0; // (it waits for its turn, not for a clear shot)
      } else if (holds && cornered && (!clearShot || tooClose)) {
        squad.releaseThrow(this.id);
        this.throwHold = 0;
        this.throwCooldown = NINJA_AI.throwAbortCooldown;
      }
      else if (holds && this.throwHold >= NINJA.throwHoldMax) {
        squad.releaseThrow(this.id);
        this.throwHold = 0;
        this.throwCooldown = NINJA_AI.throwAbortCooldown;
      }
      return;
    }

    // ring: circle the player at an evenly spread slot (on a raised surface only slots on that surface: stage B)
    const ring = squad.ringSlot(this.id, ctx.time, ctx.physics);
    const surf = this.mySurface(ctx);
    if (ring && surf !== GROUND && surfaceAt(ctx.physics, { ...ring, y: this.pos.y }) !== surf) {
      this.wantYaw = yawToward(this.pos, target);
      return;
    }
    // a ring move never leaves the current surface either (S35); with no ring slot it closes in on the player
    const slot = ring ? this.onSurface(ctx, ring).goal : target;
    if (this.moveTo(ctx, slot, NINJA.chaseSpeed, 0.35) !== 'moving') this.wantYaw = yawToward(this.pos, target);
  }

  /** Does he ask for a way indoors, or walk one, at `now`? (indoorWay.ts; tests) */
  indoorWay(now: number): 'asking' | 'walking' | null {
    return this.indoor?.status(now) ?? null;
  }
  /** The cap belongs to the player's floor, not to the building's whole footprint. */
  private admittedRoom?: Box3;
  private fullRoom(room: Box3, aim: Vec3, within: number, max: number): boolean {
    let count = 0;
    for (const m of this.squad!.members.values()) {
      if (m === this || !(m instanceof NinjaActor) || !m.alive() || m.admittedRoom !== room) continue;
      if (distXZ(m.pos, aim) <= within && boxContains(room, m.pos) && Math.abs(m.pos.y - aim.y) < INDOORS.floorTolerance && ++count >= max) return true;
    }
    return false;
  }
  private goIndoors(ctx: SimContext, aim: Vec3): boolean {
    const w = (this.indoor ??= new IndoorWay()), box = this.guardBox, squad = this.squad!;
    const rooms = battleOf(ctx.level, this.groupId)?.indoorRooms;
    const room = rooms?.find(b => boxContains(b, aim));
    const dec = w.step(ctx, {
      room, admitted: this.admittedRoom === room,
      pos: this.pos, grounded: this.grounded, mayClose: this.mayClose, following: this.steer.following,
      climbingApproaching: this.link !== null && this.link.kind !== 'walk' && this.apprT < INDOORS.stuckSec,
      limits: { closed: this.steer.closed, inBox: box && ((x, z) => insideBox({ x, y: 0, z }, box)) },
      countOccupants: (now) => {
        let total = 0, inside = 0;
        for (const m of squad.members.values()) {
          if (m === this || !(m instanceof NinjaActor) || !m.alive()) continue;
          const inBldg = underRoof(ctx.physics, m.pos);
          if (inBldg) inside++;
          if (inBldg || m.indoorWay(now) !== null) total++;
        }
        return { total, inside };
      },
      keepProgress: () => { this.noProgress = 0; },
      onRouteStart: () => { this.clearRoute(); this.steer.resetEpisode(); },
      onDrop: () => { this.steer.resetEpisode(); },
    }, aim, NINJA_AI.unreachableTime);
    if (dec.kind === 'pass') return false;
    if (dec.kind === 'hold') {
      squad.releaseMelee(this.id);
      this.role = 'hold';
      this.steer.wish = { x: 0, y: 0, z: 0 };
      this.wantYaw = yawToward(this.pos, aim);
      return true;
    }
    squad.releaseMelee(this.id);
    squad.releaseThrow(this.id);
    squad.leaveRing(this.id);
    this.throwHold = 0;
    this.role = 'chase';
    this.unreachable = false;
    this.resetProgress();
    const r = this.moveTo(ctx, dec.wp, NINJA.chaseSpeed, INDOORS.arrive, true);
    this.steer.jump = false;
    const d = distXZ(this.pos, dec.wp);
    const levelBlocked = r === 'blocked' && this.grounded && Math.abs(dec.wp.y - this.pos.y) < INDOORS.floorTolerance;
    if (!this.yielded && (r === 'blocked' || this.steer.following) && (dec.stair || levelBlocked)) {
      const ux = (dec.wp.x - this.pos.x) / (d || 1), uz = (dec.wp.z - this.pos.z) / (d || 1);
      if (!dec.stair && !this.steer.fitsUnder(ctx.physics, this.pos, { x: ux, y: 0, z: uz }, d)) return true;
      const shut = this.steer.closed?.(this.pos, this.pos.x + ux * STEER.probeClose, this.pos.z + uz * STEER.probeClose);
      this.steer.wish = shut ? { x: 0, y: 0, z: 0 } : { x: ux * NINJA.chaseSpeed, y: 0, z: uz * NINJA.chaseSpeed };
      this.wantYaw = yawToward(this.pos, dec.wp);
    }
    return true;
  }

  /**
   * On foot to `aim` (on surface `surf`)? A confirmed way holds while he stays there, his surface and the level's moving and static solids
   * as they were, so that it does not turn back to climb while it rounds what stands between them. The attempt itself lasts footTime
   * from the last metre it got nearer to him than ever before in it, and footMax at most; run out, or once the way is gone, it is over
   * and the climb stands for footTime at least: it does not change its mind again with each step he takes over a seam.
   */
  private onFootTo(ctx: SimContext, aim: Vec3, surf: number): boolean {
    const phys = ctx.physics, now = ctx.time;
    const gone = this.footTry?.over;
    if (gone && now - gone.time >= NINJA_AI.footTime && dist3(gone.at, aim) > 5) this.footTry = null; // (he has gone elsewhere: a new question)
    const t = this.footTry, d = distXZ(this.pos, aim);
    if (t && !t.over) {
      if (d <= t.best - 1) Object.assign(t, { best: d, until: Math.min(now + NINJA_AI.footTime, t.cap) });
      if (now >= t.until) t.over = { at: { ...aim }, time: now };
    }
    if (t?.over) return false;
    const dyn = phys.dynamicVersion(), solids = ctx.level.solids.length, w = this.footWay;
    if (!(w && w.surf === surf && w.dyn === dyn && w.solids === solids && dist3(w.aim, aim) <= 1.5)) {
      const way = canWalk(phys, this.pos, { x: aim.x, y: groundTopY(phys, aim.x, aim.z, aim.y + MOVE.stepHeight), z: aim.z });
      this.footWay = way ? { aim: { ...aim }, surf, dyn, solids } : null;
      if (!way) {
        if (t) t.over = { at: { ...aim }, time: now };
        return false;
      }
    }
    if (!t) this.footTry = { best: d, until: now + NINJA_AI.footTime, cap: now + NINJA_AI.footMax, over: null };
    return true;
  }
  /** It climbs, or has let him go: the next time is a new attempt. */
  private endFootTry(): void {
    this.footWay = null;
    this.footTry = null;
  }

  /**
   * PURSUIT (v3, plan §4): follow toward `aim` (the last PERCEIVED player position — or, going home, the post) onto a
   * surface that walking does not reach, by a route of nav links (navFor: walk / hop / ledge / climb / drop). The ninja
   * walks to each link's start (one approach watchdog per target surface that replans cannot refresh, B14),
   * re-validates the manoeuvre against solids, hazards and living bodies, and only THEN takes one of the squad's
   * PURSUIT.maxInTransit tokens for an up link — the token is held from the commitment to the landing (or an abort),
   * never by an approaching or blocked ninja — and commits: the hop emits `jump`; the first commit of a chase shouts.
   * Returns true while it pursues (this step's behaviour is decided).
   */
  private pursue(ctx: SimContext, aim: Vec3, home = false): boolean {
    if (this.unreachable) {
      // (covering, or it got nowhere: an attempt on foot is over, and stays so while it waits for the climb)
      this.footWay = null;
      if (this.footTry) this.footTry.over ??= { at: { ...aim }, time: ctx.time };
    }
    if (!PURSUIT.enabled) return false;
    if (this.guardBox !== null && !insideBox(aim, this.guardBox)) {
      this.clearRoute();
      return false; // (no climb or drop after a player who is off its ground)
    }
    // far away (beyond PURSUIT.planRadius): plain chase on the ground first — no route search across the valley
    if (!home && distXZ(this.pos, aim) > PURSUIT.planRadius) {
      this.clearRoute();
      return false;
    }
    const phys = ctx.physics;
    const squad = this.squad!;
    const mine = this.mySurface(ctx);
    const theirs = surfaceAt(phys, aim);
    if (mine === theirs || !this.grounded || ctx.time < this.pursuitCd) {
      this.clearRoute();
      return false;
    }
    // In a battle of acts, keep the sword turn across walkable seams. believedTarget
    // borrows the player's position only for current sight or sound; still route to reports.
    if (this.arena && !home && aim === ctx.player?.pos
        && distXZ(this.pos, aim) <= 3 && Math.abs(aim.y - this.pos.y) <= NINJA_AI.meleeLevel
        && canWalk(phys, this.pos, aim)) {
      this.clearRoute();
      if (this.unreachable) {
        this.unreachable = false;
        this.resetProgress();
      }
      return false;
    }
    for (const [id, until] of this.rejectedLinks) if (until <= ctx.time) this.rejectedLinks.delete(id);
    // a target surface that had no route a moment ago is not searched again for PURSUIT.noRouteRetry
    if (this.noRouteTo === theirs && ctx.time < this.noRouteUntil) {
      this.clearRoute();
      squad.releaseClimb(this.id);
      return false;
    }
    // replans are staggered by id so a squad does not search on the same step
    const due = this.routePending || this.routeTo !== theirs || ctx.time - this.routeAt >= PURSUIT.replanEvery + (this.id % 7) * 0.03;
    // a new target surface without a route yet must wait for a ticket (one query per Sim per step); a due REPLAN with a
    // route in hand just keeps the old route one more step
    const pId = navFor(phys).pendingAsker(ctx.time);
    const ticket = due && (pId < 0 || pId === this.id) && routeTicket(phys, ctx.time);
    if (due && !ticket && this.routeTo !== theirs && !this.routePending) {
      this.clearRoute();
      return false; // a new target: wait a step for a query rather than follow a route to the old one
    }
    if (ticket) {
      if (this.arena && !inArena(phys, this, aim.x, aim.z, aim.y)) {
        this.clearRoute();
        return false; // walk to the legal edge instead of taking a route beyond it
      }
      const avoid: NavLink[] = [];
      for (const m of squad.members.values()) if (m !== this && m instanceof NinjaActor && m.alive() && m.route && m.route.length) avoid.push(m.route[0]);
      // …and links a squad-mate went up recently: the second pursuer flanks by another column
      for (const [id, u] of squad.linkUse) if (ctx.time - u.time <= PURSUIT.linkMemory) avoid.push({ id, start: u.start } as NavLink);
      // occupancy for PLANNING (B17): squad-mates where they stand; the player only where this ninja PERCEIVES him (else
      // his last perceived position) — an unseen, unheard player's live position never steers the route choice
      const occupied: Vec3[] = [];
      for (const a of ctx.actors) {
        if (a === this || !a.alive()) continue;
        if (ctx.player && a === ctx.player) {
          if (passesThroughBodies(a)) continue; // phased / untargetable: not a body anywhere (E3)
          if (this.seen || this.heard) occupied.push(a.pos);
          else if (this.lastKnown) occupied.push(this.lastKnown);
        } else occupied.push(a.pos);
      }
      const res = navFor(phys).routeStep(this.id, ctx.time, this.pos, mine, aim, theirs, avoid, new Set(this.rejectedLinks.keys()), occupied);
      if (res.status === 'pending') {
        // Carry the search into the next step (<= routeResumeSteps) while keeping our current action / route meanwhile.
        this.routePending = true;
      } else {
        this.routePending = false;
        const r = res.route;
        // ON FOOT FIRST: a route that begins by climbing back UP to a player who is not above it — from a start below both of
        // them (a deck level with the ground beside it, whose only link is the ledge on its low side) — is not taken when it can
        // simply walk to him: it would send the blade past him, down and round, and leave it covering at a terrace edge. Only
        // when a way on foot is CONFIRMED (onFootTo: a bounded look, no search); otherwise the climb stands. The route found is
        // not forgotten either: it is asked for again at the next replan.
        const roundabout = !!r && r.length > 0 && !home && !this.unreachable && r[0].kind !== 'walk' && r[0].kind !== 'drop' && aim.y <= this.pos.y + MOVE.stepHeight && r[0].start.y < aim.y - MOVE.stepHeight && this.onFootTo(ctx, aim, theirs);
        this.route = r && r.length && !roundabout ? r : null;
        if (!r) {
          this.noRouteTo = theirs;
          this.noRouteUntil = ctx.time + PURSUIT.noRouteRetry;
        }
        this.routeAt = ctx.time;
        this.routeTo = theirs;
      }
    }
    if (!this.route) {
      squad.releaseClimb(this.id);
      return false;
    }
    // A terrace already in the ring is a waiting place if this route takes him straight back up.
    if (!home && this.fodder && !this.mayClose && mine !== GROUND && navFor(phys).isWideCylinder(mine) && aim.y > this.pos.y && squad.turn?.ring(this.id)
        && this.route.length === 1 && this.route[0].to === theirs) {
      const band = squad.turn.ring(this.id)!, range = distXZ(this.pos, aim);
      if (range >= band.min && range <= band.max && inPicture(ctx, { ...this.pos, y: this.pos.y + H / 2 }) && this.seen) {
        squad.releaseClimb(this.id);
        this.wantYaw = yawToward(this.pos, aim);
        this.role = 'hold';
        return true;
      }
    }
    // Watch rail only, not a general shortcut: the player can occupy the walk link's end.
    // Fight from this tread before finishing the approach. Keep the ordinary wall and turn tests.
    const p = ctx.player;
    if (!home && this.guardBox && this.route[0].kind === 'walk'
        && this.seen && isPlayerActor(p) && aim === p.pos && p.motor.grounded
        && distXZ(this.pos, aim) <= NINJA.meleeRange && Math.abs(this.pos.y - aim.y) <= NINJA_AI.meleeLevel
        && distXZ(this.route[0].end, aim) < R + BODY_SIZE.player.radius
        && phys.querySolids(bodyBox({ pos: this.pos, radius: NINJA.meleeRange, height: H })).some(isStairGuard)
        && clearPath(ctx, chestOf(this), p.bounds())) {
      squad.releaseClimb(this.id);
      // During sword recovery don't turn away to seek a throwing position on the blocked step.
      if (this.meleeRearm > 0) {
        this.role = 'hold';
        this.wantYaw = yawToward(this.pos, aim);
        return true;
      }
      return false;
    }
    let link = this.route[0];
    if (this.link !== link) {
      this.link = link;
      this.holdT = 0;
    }
    const up = link.kind === 'hop' || link.kind === 'ledge' || link.kind === 'climb' || link.kind === 'kickUp';
    if (this.route) {
      const g = navFor(ctx.physics);
      let ups = 0;
      let onWideCyl = g.isWideCylinder(theirs);
      for (const rl of this.route) {
        if (rl.kind === 'hop' || rl.kind === 'ledge' || rl.kind === 'climb' || rl.kind === 'kickUp') ups++;
        if (g.isWideCylinder(rl.to)) onWideCyl = true;
      }
      if (ups >= 2 && onWideCyl) this.multiFloorClimb = true;
    }
    // Multi-floor tower climbs (≥ 2 up-links): allow PURSUIT.multiFloorInTransit (4) from ground, plus anyone already on a lower platform;
    // single-floor fights keep PURSUIT.maxInTransit (2) unchanged.
    const onLowerFloor = this.multiFloorClimb && mine !== GROUND;
    const climbCap = this.multiFloorClimb ? PURSUIT.multiFloorInTransit : PURSUIT.maxInTransit;
    // up links need one of the squad's climb tokens. APPROACHING is not exclusive (B14): the token is
    // taken only at a validated take-off, right before the commitment; while tokens are in use by committed
    // squad-mates the others cover from below (throwers)
    if (!home && up && !onLowerFloor && squad.pursuersFull(this.id, climbCap)) {
      this.coverBelow();
      return false;
    }
    // …and at most as many APPROACH as there are free tokens, ranked by distance to their take-off each step (no
    // reservation: a nearer, ready squad-mate goes first; the rest cover from below and re-rank next step)
    let d = distXZ(this.pos, link.start);
    if (!home && up && !onLowerFloor) {
      // S55: ONE deterministic snapshot per squad per tick (built from last tick's reports, by distance then id): at
      // most the free tokens' worth approach this tick, whatever the update order
      const allowed = squad.approachAllowed(this.id, ctx.time, ctx.dt, climbCap);
      squad.reportApproach(this.id, d, ctx.time);
      this.upD = d;
      this.upAt = ctx.time;
      if (!allowed) {
        this.coverBelow();
        return false;
      }
    }
    // from a tower's lower platform ONE blade at a time approaches a take-off: the others use a free one beside it, or wait behind
    if (!home && up && d <= PURSUIT.secondLinkRadius && this.towerLink(ctx, link) && !squad.requestTakeoff(this.id, link, d, ctx.time)) {
      const other = this.freeTakeoff(ctx, link);
      if (!other) {
        this.awaitTakeoff(ctx, link, d);
        return true;
      }
      this.route[0] = this.link = link = other; // (the same two surfaces: the rest of the route stands)
      d = distXZ(this.pos, link.start);
      squad.requestTakeoff(this.id, link, d, ctx.time);
    }
    this.role = 'climb';
    squad.releaseMelee(this.id);
    squad.releaseThrow(this.id);
    squad.leaveRing(this.id);
    this.throwHold = 0;
    // the approach watchdog (B14): one per target surface; replans keep it running
    if (this.apprTo !== theirs) {
      this.apprTo = theirs;
      this.apprT = 0;
      this.apprBest = Infinity;
    }
    this.apprT += ctx.dt;
    if (d < this.apprBest - NINJA_AI.netProgress) {
      this.apprBest = d;
      this.apprT = 0;
    }
    if (this.apprT >= PURSUIT.approachCap) {
      this.approachExpired(ctx, link);
      return false;
    }
    if (link.kind === 'walk') {
      let r = this.moveTo(ctx, link.end, NINJA.chaseSpeed, 0.2);
      // GUARD BOX, going home: at the link's end but still borne by the step it came from, the link is not done — counting it
      // so plans it again for ever, standing still. It goes on the same way until its body is off that step (the approach
      // watchdog keeps running meanwhile).
      if (home && this.guardBox !== null && r === 'arrived' && this.mySurface(ctx) !== link.to) {
        const len = distXZ(link.start, link.end);
        const k = len > 1e-3 ? (R + 0.1) / len : 0;
        r = this.moveTo(ctx, { x: link.end.x + (link.end.x - link.start.x) * k, y: link.end.y, z: link.end.z + (link.end.z - link.start.z) * k }, NINJA.patrolSpeed, 0.02);
      }
      if (r === 'arrived' || this.mySurface(ctx) === link.to) this.linkDone(ctx);
      else if (r === 'blocked') this.rejectLink(ctx, link);
      return true;
    }
    if (d > 0.15) {
      // the take-off was validated with the graph: the direct look-ahead stops there (S54, narrow corridors)
      const r = this.moveTo(ctx, link.start, NINJA.chaseSpeed, 0.12, true);
      if (r === 'blocked') this.rejectLink(ctx, link);
      return true;
    }
    // at the take-off: re-validate with the living bodies; a body in the way → bounded hold (no token), then reject
    const block = this.linkBlock(ctx, link, this.bodyTest(ctx));
    if (block === 'solid' || block === 'hazard') {
      this.rejectLink(ctx, link);
      return true;
    }
    if (block === 'body') {
      this.holdT += ctx.dt;
      if (this.holdT >= PURSUIT.holdMax) this.rejectLink(ctx, link);
      this.wantYaw = yawOf({ x: -link.normal.x, y: 0, z: -link.normal.z });
      return true;
    }
    // (a hop, climb or drop over the edge of an unwon battle's ground: not a way for it)
    if (this.steer.closed?.(this.pos, link.end.x, link.end.z) || (this.arena && !inArena(phys, this, link.end.x, link.end.z, link.end.y))) {
      this.rejectLink(ctx, link);
      return true;
    }
    // Lead siege rule on multi-floor climbs: at most 3 reds come over a target rim inside any 2 s, and none where the player just pulled himself up
    if (!home && up && this.multiFloorClimb && link.to === theirs) {
      if (ctx.player && ctx.player.alive()) {
        const pa = ctx.player.view().anim;
        if ((pa === 'mantle' || pa === 'ledgeHang') && distXZ(ctx.player.pos, link.end) < 1.3 && Math.abs(ctx.player.pos.y - link.end.y) < 1.5) {
          this.wantYaw = yawOf({ x: -link.normal.x, y: 0, z: -link.normal.z });
          return true;
        }
      }
      let bySurf = rimCrestLog.get(squad);
      if (!bySurf) rimCrestLog.set(squad, (bySurf = new Map()));
      const recent = (bySurf.get(link.to) ?? []).filter((t) => ctx.time - t < 2.0);
      if (recent.length >= 3) {
        this.wantYaw = yawOf({ x: -link.normal.x, y: 0, z: -link.normal.z });
        return true;
      }
      recent.push(ctx.time);
      bySurf.set(link.to, recent);
    }
    // validated take-off: NOW the token (a ready squad-mate may have taken the last one: cover from below)
    if (!home && up && !onLowerFloor && !squad.requestClimb(this.id, climbCap)) {
      this.coverBelow();
      return false;
    }
    this.commitLink(ctx, link, home);
    return true;
  }

  /** Include the short rectangular footholds just under a round platform. */
  private towerLink(ctx: SimContext, link: NavLink): boolean {
    return link.from !== GROUND && navFor(ctx.physics).isWideCylinder(link.to);
  }

  /** The nearest take-off beside `link`'s, between the same platforms, that nobody asks for and whose climb is clear now. */
  private freeTakeoff(ctx: SimContext, link: NavLink): NavLink | null {
    const bodies = this.bodyTest(ctx);
    let best: NavLink | null = null;
    for (const l of navFor(ctx.physics).out.get(link.from) ?? []) {
      if (l.id === link.id || l.to !== link.to || l.kind === 'walk' || l.kind === 'drop' || distXZ(l.start, link.start) > PURSUIT.secondLinkRadius) continue;
      if (best && distXZ(l.start, this.pos) >= distXZ(best.start, this.pos)) continue;
      if (this.rejectedLinks.has(l.id) || !this.squad!.takeoffFree(this.id, l.id, ctx.time)) continue;
      if (l.plan && validateClimb(ctx.physics, l.plan, l.start.y, bodies) !== null) continue;
      best = l;
    }
    return best;
  }

  /** Wait for a take-off another holds, a body's length behind it (the approach watchdog starts afresh with its turn). */
  private awaitTakeoff(ctx: SimContext, link: NavLink, d: number): void {
    this.apprT = 0;
    this.apprBest = Infinity;
    this.holdOff();
    if (d < PURSUIT.takeoffClear && this.backOff(ctx, link)) return;
    this.wantYaw = yawToward(this.pos, link.start);
  }

  /** Not climbing now (covering, or between two attempts), it does not stand in a take-off that another holds. */
  private leaveTakeoff(ctx: SimContext, aim: Vec3): boolean {
    if (!this.grounded || !this.squad!.hasTakeoffs()) return false;
    const mine = this.mySurface(ctx);
    const link = this.squad!.takeoffHeldNear(this.id, this.pos, mine, ctx.time);
    if (!link || surfaceAt(ctx.physics, aim) === mine || !this.backOff(ctx, link)) return false;
    this.holdOff();
    return true;
  }

  private holdOff(): void {
    this.role = 'hold';
    this.throwHold = 0;
    this.squad!.releaseMelee(this.id);
    this.squad!.releaseThrow(this.id);
    this.squad!.leaveRing(this.id);
  }

  /** Step back from `link`'s take-off to a free spot on this surface: straight behind it, else to either side of that. */
  private backOff(ctx: SimContext, link: NavLink): boolean {
    const n = link.normal;
    // A narrow step may have room only sideways, and only for one body width.
    for (const back of [PURSUIT.takeoffClear + 0.1, 2 * R + 0.15]) for (const a of [0, 45, -45, 90, -90]) {
      const c = Math.cos(deg(a)), s = Math.sin(deg(a));
      const spot = { x: link.start.x + (n.x * c - n.z * s) * back, y: this.pos.y, z: link.start.z + (n.x * s + n.z * c) * back };
      if (ctx.actors.some((o) => o !== this && o.alive() && Math.abs(o.pos.y - spot.y) < H && distXZ(o.pos, spot) < 2 * R)) continue;
      if (distXZ(spot, this.pos) < 0.1 || !this.spotOnSurface(ctx, spot)) continue;
      if (this.moveTo(ctx, spot, NINJA.chaseSpeed, 0.1, true) === 'blocked') continue;
      return true;
    }
    return false;
  }

  /**
   * B14: the approach watchdog ran out (no real net progress toward any take-off for PURSUIT.approachCap on this target
   * surface, however the route was replanned): release everything, reject this link and every locally equivalent
   * approach (up links from this surface starting within PURSUIT.secondLinkRadius of it), and wait PURSUIT.retryCooldown
   * so a ready squad-mate goes first.
   */
  private approachExpired(ctx: SimContext, link: NavLink): void {
    const until = ctx.time + PURSUIT.retryCooldown;
    for (const l of navFor(ctx.physics).out.get(link.from) ?? [])
      if (l.kind !== 'walk' && l.kind !== 'drop' && distXZ(l.start, link.start) <= PURSUIT.secondLinkRadius) this.rejectedLinks.set(l.id, until);
    this.rejectedLinks.set(link.id, until);
    this.squad?.releaseClimb(this.id);
    this.pursuitCd = until;
    this.route = null;
    this.link = null;
    this.routeAt = -Infinity;
    this.holdT = 0;
    this.apprT = 0;
    this.apprBest = Infinity;
    if (!this.unreachable) this.coverBelow();
  }

  /**
   * Not going up (both pursuit tokens are in use, or this approach gave up): cover from below as a thrower — the
   * "unreachable" role — instead of chase-jumping at the wall under the pursuers (it retries after unreachableRetry).
   */
  private coverBelow(): void {
    if (this.unreachable) return;
    this.unreachable = true;
    this.unreachableT = 0;
    this.noProgress = 0;
    this.squad?.releaseMelee(this.id);
  }

  /** Is the manoeuvre of `link` (from where the body stands now) blocked by a solid, a hazard or a living body? */
  private linkBlock(ctx: SimContext, link: NavLink, bodies: BodyTest): 'solid' | 'hazard' | 'body' | null {
    const phys = ctx.physics;
    // a manoeuvre never starts with a living body pressed against the take-off pose (it could not yield to it)
    if (link.kind !== 'walk') {
      for (const o of ctx.actors) {
        if (o === this || !o.alive() || passesThroughBodies(o) || Math.abs(o.pos.y - this.pos.y) >= H - 0.3) continue;
        if (distXZ(o.pos, this.pos) < 2 * R - PURSUIT.startClear) return 'body';
      }
    }
    switch (link.kind) {
      case 'ledge':
      case 'climb':
        return link.plan ? validateClimb(phys, link.plan, this.pos.y, bodies) : 'solid';
      case 'kickUp': {
        if (!link.plan || !link.kicks) return 'solid';
        // the same dense sweep along the executed arcs as the graph build (B16): solids, hazards, bodies
        const r = kickSweep(phys, this.pos, link.kicks, bodies);
        if (r) return r;
        return validateClimb(phys, link.plan, link.plan.stand.y, bodies);
      }
      case 'hop': {
        for (let k = 1; k <= 12; k++) {
          const q = hopPose(this.pos, link.end, k / 12);
          const b = climbBody({ ...q, y: q.y + 0.02 });
          if (!phys.isFree(b)) return 'solid';
          if (bodies(b)) return 'body';
        }
        return null;
      }
      case 'drop': {
        const step = climbBody({ x: link.end.x, y: this.pos.y + 0.02, z: link.end.z });
        const land = climbBody({ ...link.end, y: link.end.y + 0.02 });
        if (!phys.isFree(step) || !phys.isFree(land)) return 'solid';
        if (hazardAt(phys, link.end, STEER.hazardMargin)) return 'hazard';
        if (bodies(step) || bodies(land)) return 'body';
        return null;
      }
      default:
        return null;
    }
  }

  /** Commit to a manoeuvre (the hop / grab / climb / drop starts now; the commitment is visible and audible). */
  private commitLink(ctx: SimContext, link: NavLink, home: boolean): void {
    if (this.guardBox !== null && !this.guardOff() && !(insideBox(link.start, this.guardBox) && insideBox(link.end, this.guardBox))) {
      this.rejectLink(ctx, link); // (a way that leads off its ground)
      return;
    }
    this.apprT = 0;
    this.apprBest = Infinity;
    if (link.kind !== 'walk' && link.kind !== 'drop') this.endFootTry();
    if (link.kind !== 'walk' && link.kind !== 'drop') this.squad?.linkUse.set(link.id, { start: { ...link.start }, time: ctx.time });
    this.link = link;
    this.linkFrom = { ...this.pos };
    this.holdT = 0;
    const squad = this.squad!;
    // (E-RESUME.1: never on the way HOME, and only from an alert blade — no awareness cue without a real encounter)
    if (!home && this.aware === 'alert' && link.kind !== 'drop' && ctx.time - squad.pursuitShoutAt > PURSUIT.shoutGap) {
      // the first commit of a chase shouts (the alert event the HUD / VFX already hear)
      squad.pursuitShoutAt = ctx.time;
      this.shoutFlash = 0.6;
      ctx.events.emit('awareness', { enemyId: this.id, pos: { ...this.pos }, level: 'alert', reason: 'group' });
    }
    this.actionT = 0;
    switch (link.kind) {
      case 'hop':
        this.action = 'hop';
        this.yaw = this.wantYaw = yawOf({ x: link.end.x - this.pos.x, y: 0, z: link.end.z - this.pos.z });
        this.grounded = false;
        this.vel = { x: 0, y: 0, z: 0 };
        ctx.events.emit('jump', { id: this.id, pos: { ...this.pos }, kind: 'ground' });
        return;
      case 'ledge':
      case 'climb': {
        const plan = link.plan!;
        this.climb = plan;
        this.pos.x = plan.stand.x;
        this.pos.z = plan.stand.z;
        this.yaw = this.wantYaw = plan.faceYaw;
        this.vel = { x: 0, y: NINJA.jumpSpeed, z: 0 };
        this.grounded = false;
        this.action = 'climbJump';
        this.climbBlockedT = 0;
        ctx.events.emit('jump', { id: this.id, pos: { ...this.pos }, kind: 'ground' });
        return;
      }
      case 'drop':
        this.action = 'dropOut';
        this.yaw = this.wantYaw = yawOf(link.normal);
        this.vel = { x: 0, y: 0, z: 0 };
        return;
      case 'kickUp':
        // the first jump into the alley is the tell (heard and seen); each wall contact is a 'wall' jump
        this.climb = link.plan!;
        this.kickIdx = 0;
        this.action = 'kick';
        this.grounded = false;
        this.vel = { x: 0, y: 0, z: 0 };
        ctx.events.emit('jump', { id: this.id, pos: { ...this.pos }, kind: 'ground' });
        return;
      default:
        return;
    }
  }

  /** A link's manoeuvre finished: next link, or arrival (token released, footing, the squad's surface timer). */
  private linkDone(ctx: SimContext): void {
    this.link = null;
    this.climb = null;
    this.mantleFrom = null;
    this.route?.shift();
    this.apprT = 0;
    this.apprBest = Infinity;
    const here = this.mySurface(ctx);
    if (!this.route || this.route.length === 0 || here === this.routeTo) {
      this.route = null;
      this.squad?.releaseClimb(this.id);
      this.footingT = PURSUIT.footing;
      if (here !== GROUND) this.squad?.arrive(here, ctx.time);
      this.unreachable = false;
      this.resetProgress();
    } else this.squad?.releaseClimb(this.id); // between links: the next up link takes a token again at its take-off
    this.routeAt = -Infinity; // replan from here
  }

  private clearRoute(): void {
    this.routePending = false;
    if (!this.route && !this.link) return;
    this.route = null;
    this.link = null;
    this.routeTo = GROUND - 1;
    this.squad?.releaseClimb(this.id);
  }

  /** Give up on a link: reject it for PURSUIT.retryCooldown, release the token, replan. */
  private rejectLink(ctx: SimContext, link: NavLink): void {
    this.rejectedLinks.set(link.id, ctx.time + PURSUIT.retryCooldown);
    this.squad?.releaseClimb(this.id);
    this.route = null;
    this.link = null;
    this.routeAt = -Infinity;
    this.holdT = 0;
  }

  /**
   * Off the wall / hang / mantle / hop: by a hit or a dodge-roll kick (`stagger`: 0.6 s stagger on landing) or by an
   * abort (blocked). The body falls from where it is (a mantle in progress is pulled back over its column, which was
   * validated free); the token is released, the link rejected and this ninja waits PURSUIT.retryCooldown.
   */
  private knockOff(ctx: SimContext, stagger: boolean): void {
    const plan = this.climb;
    const link = this.link;
    if (plan && this.action === 'mantle') {
      this.pos.x = plan.stand.x;
      this.pos.z = plan.stand.z;
    }
    if (link) this.rejectedLinks.set(link.id, ctx.time + PURSUIT.retryCooldown);
    this.squad?.releaseClimb(this.id);
    this.pursuitCd = ctx.time + PURSUIT.retryCooldown;
    const n = plan?.normal ?? link?.normal ?? null;
    this.vel = n && !stagger ? { x: n.x * 1.5, y: 0, z: n.z * 1.5 } : { x: 0, y: 0, z: 0 };
    this.climb = null;
    this.mantleFrom = null;
    this.climbBlockedT = 0;
    this.route = null;
    this.link = null;
    this.routeAt = -Infinity;
    this.action = 'fall';
    this.actionT = 0;
    this.grounded = false;
    this.landStagger = stagger;
  }

  /** No slash may be telegraphed on a surface until PURSUIT.surfaceDelay after the squad's FIRST arrival there. */
  private surfaceReady(ctx: SimContext): boolean {
    if (ctx.time < this.ambushStrikeAt) return false; // the ambush tell + its no-strike window
    const surf = this.mySurface(ctx);
    if (surf === GROUND) return true;
    const first = this.squad?.surfaceArrival.get(surf);
    if (first === undefined) {
      // no arrival on record (B15): only a ninja that has stood here since before its alert began fights normally;
      // anyone else registers its arrival now (and waits for the timer)
      if (this.groundSurf === surf && this.surfSince <= this.alertAt) return true;
      this.squad?.arrive(surf, ctx.time);
      return false;
    }
    return ctx.time >= first + PURSUIT.surfaceDelay;
  }

  /** Living bodies that block this climber (squad-mates and the player; a dodging player passes through). */
  private bodyTest(ctx: SimContext): BodyTest {
    const boxes: Box3[] = [];
    for (const a of ctx.actors) if (a !== this && a.alive() && !passesThroughBodies(a)) boxes.push(a.bounds());
    return (b) => boxes.some((o) => boxesOverlap(o, b));
  }

  /**
   * PINCER (TACTICS.pincer): the second melee attacker goes to the side OPPOSITE the lead attacker (≥
   * TACTICS.pincerMinDeg apart around the player), waits just beyond a standing swipe's reach, and starts its telegraph
   * when it SEES the player commit (a swipe, an air swipe, a charge) — so the slash lands in the player's recovery — or
   * after TACTICS.pincerMaxWait in position. Slashes of different members never land within TACTICS.slashSpacing.
   */
  private pincerMelee(ctx: SimContext, target: Vec3, leadPos: Vec3, dxz: number, dy: number): void {
    const leadBearing = yawToward(target, leadPos);
    const hold = Math.min(swipeReach() + TACTICS.pincerHoldMargin, slashReach() - 0.15);
    // S37: the flank point must be on the attacker's current surface (no step off a terrace, roof or wall-walk): the
    // opposite bearing first, then others that still keep pincerMinDeg from the lead; with none, it stays put and
    // gives the secondary token back after TACTICS.pincerNoSpotWait
    let spot: Vec3 | null = null;
    const span = Math.PI - deg(TACTICS.pincerMinDeg);
    for (let k = 0; k <= 8 && !spot; k++) {
      for (const sgn of k === 0 ? [1] : [1, -1]) {
        const f = forwardFromYaw(leadBearing + Math.PI + sgn * (k / 8) * span);
        const cand = { x: target.x + f.x * hold, y: this.pos.y, z: target.z + f.z * hold };
        if (this.spotOnSurface(ctx, cand)) {
          spot = cand;
          break;
        }
      }
    }
    if (!spot) {
      this.pincerNoSpot += ctx.dt;
      this.wantYaw = yawToward(this.pos, target);
      if (this.pincerNoSpot >= TACTICS.pincerNoSpotWait) {
        this.squad!.releaseMelee(this.id);
        this.meleeRearm = TACTICS.meleeRearm;
        this.pincerNoSpot = 0;
      }
      return;
    }
    this.pincerNoSpot = 0;
    this.pincerSpot = true;
    const sep = Math.abs(angleDiff(yawToward(target, this.pos), leadBearing));
    const placed = sep >= deg(TACTICS.pincerMinDeg) && dxz <= slashReach() && Math.abs(dy) <= NINJA_AI.meleeLevel;
    if (placed && this.grounded && this.seen) {
      this.pincerWait += ctx.dt;
      // S38: shuffle the feet first, THEN face the observed target (moveTo would turn it toward its travel)
      if (distXZ(this.pos, spot) > 0.5) this.moveTo(ctx, spot, NINJA.chaseSpeed, 0.3);
      this.wantYaw = yawToward(this.pos, target);
      if ((this.playerCommitted(ctx) || this.pincerWait >= TACTICS.pincerMaxWait) && this.squad!.canSlash(this.id, ctx.time + this.slashWarning(ctx), ctx.time) && this.surfaceReady(ctx) && this.myTurn(ctx, this.slashWarning(ctx))) {
        this.startWindup(ctx);
        return;
      }
      return;
    }
    if (!placed) this.pincerWait = 0;
    // in position (or arriving) it watches the player — its strike cue needs a sighting
    if (this.moveTo(ctx, spot, NINJA.chaseSpeed, 0.3) !== 'moving' || placed) this.wantYaw = yawToward(this.pos, target);
  }

  /** A flank point reachable on the attacker's current surface: standable, no hazard, and no edge on the way. */
  private spotOnSurface(ctx: SimContext, spot: Vec3): boolean {
    const phys = ctx.physics;
    const gy = groundTopY(phys, spot.x, spot.z, this.pos.y + MOVE.stepHeight + 0.05);
    if (Math.abs(gy - this.pos.y) > TACTICS.defensiveMaxDrop) return false;
    if (hazardAt(phys, { x: spot.x, y: gy, z: spot.z })) return false;
    if (!phys.isFree(bodyBox({ pos: { x: spot.x, y: gy + 0.02, z: spot.z }, radius: R, height: H - 0.05 }))) return false;
    return !this.onSurface(ctx, spot).clipped;
  }

  /** Get up from sitting: NINJA_AI.standUpTime rooted (no move, attack or token; it can be hit). */
  private standUp(): void {
    if (!this.seated) return;
    this.seated = false;
    this.seatedSusp = 0;
    this.interruptAction();
    this.action = 'standUp';
    this.actionT = 0;
    this.flourish = 0;
  }

  private visionRangeNow(alertish: boolean): number {
    return (alertish ? NINJA.visionRangeAlert : NINJA.visionRange) * (this.seated ? NINJA_AI.sitVisionMul : 1);
  }

  private halfAngleNow(): number {
    return this.seated ? NINJA_AI.sitHalfAngleDeg : NINJA.visionHalfAngleDeg;
  }

  /** Seated at its post (EnemySpawn.rest 'sit'). */
  isSeated(): boolean {
    return this.seated;
  }

  /** Past TACTICS.commitFrac of a slash telegraph: light hits no longer interrupt it. */
  committedWindup(): boolean {
    return this.action === 'windup' && this.actionT >= TACTICS.commitFrac * this.slashTell - 1e-9;
  }

  private slashStart(ctx: SimContext): number {
    return TACTICS.punishRecovery && this.playerRecovering(ctx) ? slashReach() : TACTICS.longWindup ? slashReach() - 0.1 : NINJA.meleeRange;
  }

  /**
   * The player is SEEN in a recovery: a ground / air swipe past its startup + active frames (animTime; whatever the
   * recovery's length — whiffs recover longer), or a charge spin past its active frames.
   */
  private playerRecovering(ctx: SimContext): boolean {
    const p = ctx.player;
    if (!p || !this.seen) return false;
    const v = p.view();
    if (v.anim === 'swipe') {
      const s = COMBAT.swipes[Math.min(COMBAT.swipes.length - 1, Math.max(0, v.comboIndex))];
      return v.animTime >= s.startup + s.active && v.animProgress < 1;
    }
    if (v.anim === 'airSwipe') return v.animTime >= COMBAT.airSwipe.startup + COMBAT.airSwipe.active && v.animProgress < 1;
    if (v.anim === 'chargeSpin') return v.animTime >= COMBAT.spin.active && v.animProgress < 1;
    return false;
  }

  /** The player is SEEN committed to an attack: a swipe, an air swipe, a charge or a spin (perception rules apply). */
  private playerCommitted(ctx: SimContext): boolean {
    const p = ctx.player;
    if (!p || !this.seen) return false;
    const a = p.view().anim;
    return a === 'swipe' || a === 'airSwipe' || a === 'chargeWindup' || a === 'chargeSpin';
  }

  /** BACK-STEP: a 0.3 s hop back TACTICS.backstepDist (anim 'dodge', no i-frames), hazard- and body-safe. */
  /** Down (KNOCKDOWN.down, anim 'knockdown') then up (KNOCKDOWN.getUp): attacks, tokens, ring slot and reservation gone. */
  /** Thrown up at `vy` (LAUNCH): every action, token, ring slot and slash reservation released; a little drift along
   *  the blow's horizontal knockback (hazards judged on the resolved airborne body every step). */
  private launch(vy: number, hit: HitInfo): void {
    this.interruptAction();
    this.launchHeld = 0;
    this.launchGuardOff = false;
    this.action = 'launched';
    this.actionT = 0;
    this.juggles = 0;
    this.flinchImmunity = 0;
    this.flourish = 0;
    this.push = null;
    const kx = hit.knockback.x;
    const kz = hit.knockback.z;
    const k = Math.hypot(kx, kz);
    const drift = Math.min(k, 2); // m/s: the blow carries it a little, never flings it
    this.vel = { x: k > 1e-6 ? (kx / k) * drift : 0, y: vy, z: k > 1e-6 ? (kz / k) * drift : 0 };
    this.grounded = false;
  }

  private knockDown(): void {
    this.interruptAction(); // cancels a wind-up even if committed (and its slash reservation), releases every token + ring
    this.action = 'down';
    this.actionT = 0;
    this.getUpTime = KNOCKDOWN.getUp;
    this.flinchImmunity = 0;
    this.flourish = 0;
    this.push = null;
    this.vel = { x: 0, y: Math.min(0, this.vel.y), z: 0 };
  }

  /** A sprint attack's push: along the knockback's horizontal direction, |kb| × TACTICS.pushPerSpeed metres. */
  private startPush(ctx: SimContext, hit: HitInfo): void {
    const kx = hit.knockback.x;
    const kz = hit.knockback.z;
    const sp = Math.hypot(kx, kz);
    if (sp < 1e-3) return;
    const dir = { x: kx / sp, y: 0, z: kz / sp };
    const want = sp * TACTICS.pushPerSpeed;
    // collide with solids, stop at an edge into a hazard or a drop deeper than pushMaxDrop, never through a body
    // (v4.2 S1: support and body clearance only — HAZARDS are judged per step on the resolved body at its actual
    // height, with the per-zone exit rule, so a push may carry a blade out of water or through clear air over it)
    // (v5.6: on a lip the inner-half preflight sees no support under the body at all; an INWARD push — onto the top
    // its footprint rests on — is planned by the full-footprint rule instead; outward keeps the drop limit)
    const len = this.grounded
      ? Math.min(want, Math.max(surfaceTravel(ctx.physics, this.pos, dir, want, TACTICS.pushMaxDrop, true, false), this.inwardTravel(ctx, dir, want)), this.bodyClearance(ctx, dir))
      : Math.min(want, this.bodyClearance(ctx, dir));
    const support = groundTopY(ctx.physics, this.pos.x, this.pos.z, this.pos.y + MOVE.stepHeight + 0.05);
    this.push = { dir, from: { ...this.pos }, len, t: 0, support, stuck: 0 };
  }

  /** How far a grounded body may move along `dir` (≤ want) while staying on the top its footprint rests on and keeping
   *  or growing its overlap with it — the INWARD part of a move from a lip (v5.6). 0 when that is not inward. */
  private inwardTravel(ctx: SimContext, dir: Vec3, want: number): number {
    const phys = ctx.physics;
    const base = footprintGround(phys, this.pos);
    if (!Number.isFinite(base)) return 0;
    let prev = supportOverlap(phys, this.pos, base);
    let ok = 0;
    for (let s = 0.05; s <= want + 1e-9; s += 0.05) {
      const p = { x: this.pos.x + dir.x * s, y: this.pos.y, z: this.pos.z + dir.z * s };
      if (footprintGround(phys, p) < base - 1e-6) break;
      const ov = supportOverlap(phys, p, base);
      if (ov < prev - 1e-9) break;
      if (!phys.isFree(bodyBox({ pos: { x: p.x, y: Math.max(base, p.y) + 0.02, z: p.z }, radius: R * 0.95, height: H - 0.05 }))) break;
      prev = ov;
      ok = s;
    }
    return ok;
  }

  /** Drive the push (decelerating to rest over TACTICS.pushTime), revalidating each step's support; then brake. */
  private applyPush(ctx: SimContext): void {
    const pu = this.push;
    if (!pu) return;
    if (this.dead || this.isDown() || this.climbing()) {
      this.push = null;
      return;
    }
    pu.t += ctx.dt;
    const k = Math.min(1, pu.t / TACTICS.pushTime);
    const goal = pu.len * (1 - (1 - k) * (1 - k));
    const done = (this.pos.x - pu.from.x) * pu.dir.x + (this.pos.z - pu.from.z) * pu.dir.z;
    const step = Math.max(0, goal - done);
    // a kinematic displacement this step, resolved on a temporary body and validated as RESOLVED (v4.1 B1): the
    // collision-resolved sweep and destination stay out of hazards and within pushMaxDrop of the support it left;
    // safe components are kept; a refused step ends the push and tells steering (a blocking contact)
    if (step > 0) {
      const rx = pu.dir.x * step;
      const rz = pu.dir.z * step;
      const r = this.resolvedMove(ctx, rx, rz, TACTICS.pushMaxDrop, pu.support, 0, true);
      if (r) {
        const moved = Math.hypot(r.pos.x - this.pos.x, r.pos.z - this.pos.z);
        this.pos.x = r.pos.x;
        this.pos.y = r.pos.y;
        this.pos.z = r.pos.z;
        pu.stuck = moved < 1e-3 ? pu.stuck + 1 : 0; // a gate or wall: no ACTUAL progress
        this.noteRefused(rx, rz, r.dx, r.dz);
      } else {
        pu.stuck++;
        this.noteRefused(rx, rz, 0, 0);
      }
    }
    // ends on time, or after 2 frames without actual horizontal progress (v4.2 S3)
    if (k >= 1 || pu.stuck >= 2) {
      this.push = null;
      this.brakeNext = true;
    }
  }

  /** Direction of a forced displacement refused this step (steering is told: a blocking contact). */
  private refusedDir: Vec3 | null = null;
  /** Only a requested component that was actually refused becomes a blocking contact (v4.2 S3). */
  private noteRefused(reqX: number, reqZ: number, gotX: number, gotZ: number): void {
    const x = reqX !== 0 && gotX === 0 ? Math.sign(reqX) : 0;
    const z = reqZ !== 0 && gotZ === 0 ? Math.sign(reqZ) : 0;
    if (x === 0 && z === 0) return;
    const l = Math.hypot(x, z);
    this.refusedDir = { x: x / l, y: 0, z: z / l };
  }

  /**
   * THE guard for forced displacements (push, knockback, hop-back, lunge overshoot): move a TEMPORARY body by (dx, dz)
   * — collisions resolved — and accept the RESOLVED pose only if the swept volume and the destination are clear of
   * deep water / kill volumes and the support under it is within `maxDrop` of `support0`. Tries the full step, then
   * each axis alone (safe components are kept). Returns the resolved feet position, or null (refused).
   */
  /** (Returns the accepted displacement too: dx, dz — the whole step or one axis of it.) */
  private resolvedMove(ctx: SimContext, dx: number, dz: number, maxDrop: number, support0: number, vy = 0, inwardFromLip = false): { pos: Vec3; dx: number; dz: number } | null {
    const phys = ctx.physics;
    const startBox = bodyBox({ pos: this.pos, radius: R, height: H });
    // the fall column under the body (its footprint down to the ground below it). The START is judged generously (any
    // part of the footprint on a top: the body is held up there), the END conservatively (support under the inner half
    // only: a body whose centre hangs over the edge will fall), so a forced move never ends hanging over a new hazard
    const columnOf = (b: Box3, groundY: number): Box3 => ({ min: { x: b.min.x, y: groundY, z: b.min.z }, max: b.max });
    // (v5.3: both fall columns from the FULL-FOOTPRINT ground — the engine's own support rule — not point samples:
    // a narrow post under part of the body is support; drift that leaves it over a NEW hazard is rejected)
    const startCol = columnOf(startBox, footprintGround(phys, this.pos));
    const tryMove = (mx: number, mz: number): { pos: Vec3; dx: number; dz: number } | null => {
      if (mx === 0 && mz === 0) return null;
      const tmp: Body = { pos: { ...this.pos }, vel: { x: mx / ctx.dt, y: vy, z: mz / ctx.dt }, radius: R, height: H };
      const c = phys.moveAndCollide(tmp, ctx.dt, { wasGrounded: this.grounded, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
      const end = bodyBox({ pos: tmp.pos, radius: R, height: H });
      const swept = unionBoxes(startBox, end);
      // HAZARDS PER ZONE (v4.2 B1): never ENTER a zone the body is not already in; inside one it already touches,
      // only movement that makes progress toward leaving it. An UNSUPPORTED end pose also checks the fall column below
      // it: a forced move never carries the body over a hazard it was not already above (a ledge over deep water / a
      // kill volume: stopped at the edge; a push through clear air above water it was already over: allowed)
      const column = !c.grounded ? columnOf(end, footprintGround(phys, tmp.pos)) : null;
      // candidates through the physics broad-phase every time (v4.3 B-b: no cache of our own — a zone array replaced
      // with one of the same length is seen at once)
      const probe = unionBoxes(unionBoxes(swept, startCol), column ?? swept);
      const zones = phys.zonesAt(probe).filter((z) => isHazardKind(z.kind));
      const touched: Box3[] = [];
      for (const z of zones) {
        if (boxesOverlap(startBox, z.box)) {
          touched.push(z.box);
          continue;
        }
        if (boxesOverlap(swept, z.box)) return null; // never ENTER a new zone
        if (column && boxesOverlap(column, z.box) && !boxesOverlap(startCol, z.box)) return null;
      }
      // inside zones it already touches: only progress toward an exit from their UNION (v4.3 S-a: overlapping water)
      if (touched.length && touched.some((z) => boxesOverlap(end, z)) && exitUnion(end, touched) >= exitUnion(startBox, touched) - 1e-6) return null;
      // support under the body's INNER half (a body whose centre hangs over an edge is not supported there)
      if (Number.isFinite(maxDrop) && support0 - innerSupport(phys, tmp.pos.x, tmp.pos.z, tmp.pos.y + MOVE.stepHeight + 0.05) > maxDrop) {
        // INWARD from a lip (v5.6; lip 2: OPT-IN — only the sprint push asks for it, and only from GROUNDED support;
        // the back-step and every other caller keep the plain rule): a body held on a ledge by its footprint (its
        // centre past the lip) may move onto the support — the full-footprint ground is kept and its overlap with that
        // top is kept or grown; any other move past the drop limit (outward, off the edge) is still refused
        if (!inwardFromLip || !this.grounded) return null;
        const top0 = footprintGround(phys, this.pos);
        const top1 = footprintGround(phys, tmp.pos);
        const inward = Number.isFinite(top0) && support0 - top0 <= maxDrop && top1 >= top0 - 1e-6 && supportOverlap(phys, tmp.pos, top0) >= supportOverlap(phys, this.pos, top0) - 1e-9;
        if (!inward) return null;
      }
      return { pos: tmp.pos, dx: mx, dz: mz };
    };
    return tryMove(dx, dz) ?? (dx !== 0 && dz !== 0 ? (tryMove(dx, 0) ?? tryMove(0, dz)) : null);
  }

  /** Push travelled so far (tests). */
  pushInfo(): { len: number; t: number } | null {
    return this.push ? { len: this.push.len, t: this.push.t } : null;
  }

  private startBackstep(ctx: SimContext, hit: HitInfo): void {
    this.interruptAction();
    let dx = hit.knockback.x;
    let dz = hit.knockback.z;
    if (Math.hypot(dx, dz) < 1e-3) {
      dx = this.pos.x - hit.pos.x;
      dz = this.pos.z - hit.pos.z;
    }
    const l = Math.hypot(dx, dz) || 1;
    const dir = { x: dx / l, y: 0, z: dz / l };
    // isolated: a short hop (the full combo still lands); with a squad-mate near: out of swipe 2 (B13)
    let supported = false;
    for (const m of this.squad?.members.values() ?? [])
      if (m !== this && m.alive() && distXZ(m.pos, this.pos) <= TACTICS.backstepSupportRadius && Math.abs(m.pos.y - this.pos.y) <= TACTICS.backstepSupportDy) supported = true;
    const want = supported ? TACTICS.backstepDistSupported : TACTICS.backstepDistIsolated;
    let d = Math.min(want, this.backstepTravel(ctx, dir, want), this.bodyClearance(ctx, dir));
    if (this.arena && !inArena(ctx.physics, this, this.pos.x + dir.x * d, this.pos.z + dir.z * d, this.pos.y)) {
      // Shorten the validated leg; never turn it towards an untested landing.
      let lo = 0, hi = d;
      for (let i = 0; i < 6; i++) {
        const mid = (lo + hi) / 2;
        if (inArena(ctx.physics, this, this.pos.x + dir.x * mid, this.pos.z + dir.z * mid, this.pos.y)) lo = mid;
        else hi = mid;
      }
      d = lo;
    }
    this.backstepFrom = { ...this.pos };
    this.backstepPrev = { ...this.pos };
    this.backstepStuck = 0;
    this.backstepDir = dir;
    this.backstepLen = d;
    this.backstepSupport = groundTopY(ctx.physics, this.pos.x, this.pos.z, this.pos.y + MOVE.stepHeight + 0.05);
    this.action = 'backstep';
    this.actionT = 0;
    this.backstepCd = TACTICS.backstepCooldown;
    this.flourish = 0;
  }

  /**
   * How far the back-step may travel along `dir` (≤ want): its own support rule (S27) — never lose more than
   * TACTICS.defensiveMaxDrop relative to the take-off support, never into a hazard or a solid; clipped before an edge.
   */
  private backstepTravel(ctx: SimContext, dir: Vec3, want: number): number {
    return surfaceTravel(ctx.physics, this.pos, dir, want, TACTICS.defensiveMaxDrop, true, false); // (hazards: the per-zone rule on the resolved body, v4.3 S-a)
  }

  private postSurf = { x: NaN, y: NaN, z: NaN, id: GROUND };
  /** The surface of the post (memoised until the post moves). */
  private postSurface(ctx: SimContext): number {
    const m = this.postSurf;
    if (m.x !== this.post.x || m.y !== this.post.y || m.z !== this.post.z) {
      m.x = this.post.x;
      m.y = this.post.y;
      m.z = this.post.z;
      m.id = surfaceAt(ctx.physics, this.post);
    }
    return m.id;
  }

  private surfMemo = { t: NaN, x: NaN, y: NaN, z: NaN, id: GROUND };
  /** surfaceAt(this.pos), memoised while the body has not moved this step (it is asked from several places). */
  private mySurface(ctx: SimContext): number {
    const m = this.surfMemo;
    if (m.t !== ctx.time || m.x !== this.pos.x || m.y !== this.pos.y || m.z !== this.pos.z) {
      m.t = ctx.time;
      m.x = this.pos.x;
      m.y = this.pos.y;
      m.z = this.pos.z;
      m.id = surfaceAt(ctx.physics, this.pos);
    }
    return m.id;
  }

  /** OUTSIDE ITS OWN UNWON GROUND all the same (set or shoved there): it comes straight back in, and does nothing else but cut a player
   *  within its reach. (Nothing else would bring it back: the squad may give it a place out there, and to throw it backs off even farther.) */
  private comeIn(ctx: SimContext, target: Vec3 | null): boolean {
    if (!this.steer.closed || !wrongSide(ctx.physics, this, this.pos.x, this.pos.z) || (target && distXZ(this.pos, target) <= slashReach())) return false;
    const ground = battleOf(ctx.level, this.groupId)?.ground;
    if (!ground?.length) return false; // (on another's ground)
    let goal: Vec3 | null = null;
    for (const b of ground) {
      const mx = Math.min(0.3, (b.max.x - b.min.x) / 2), mz = Math.min(0.3, (b.max.z - b.min.z) / 2);
      const q = { x: clamp(this.pos.x, b.min.x + mx, b.max.x - mx), y: this.pos.y, z: clamp(this.pos.z, b.min.z + mz, b.max.z - mz) };
      if (!goal || distXZ(q, this.pos) < distXZ(goal, this.pos)) goal = q;
    }
    this.squad!.release(this.id);
    this.throwHold = 0;
    this.role = 'return';
    this.moveTo(ctx, goal!, NINJA.chaseSpeed, 0.1);
    return true;
  }
  private onSurfaceMemo: { at: number; from: Vec3; goal: Vec3; out: { goal: Vec3; clipped: boolean } } | null = null;
  /** The retreat was clipped short of the ring. Claim a bearing, not a point on the far side of a drop.
   * Other waiters see the destination immediately so that two arriving together don't head for the same gap. */
  private rim: { at: Vec3; until: number; surface: number } | null = null;
  private crowdedSince = Infinity;
  private roomOnRim(ctx: SimContext, player: Vec3, edge: Vec3): Vec3 {
    const squad = this.squad!, turn = squad.turn, band = turn?.ring(this.id);
    if (!band || !this.grounded) return edge;
    const surface = this.mySurface(ctx);
    if (surface === GROUND || surface !== surfaceAt(ctx.physics, player)) return edge;
    const inBand = distXZ(edge, player) >= band.min;
    if (inBand && !navFor(ctx.physics).isWideCylinder(surface)) return edge;
    if (!inBand && this.rim && this.rim.until > ctx.time && this.rim.surface === surface) return this.rim.at;
    const taken: Vec3[] = [];
    let neighbor: Vec3 | undefined;
    for (const m of squad.members.values()) {
      if (m === this || !(m instanceof NinjaActor) || !m.alive() || !turn!.ring(m.id) || m.mySurface(ctx) !== surface) continue;
      if (m.id < this.id && distXZ(this.pos, m.pos) < 2.2) neighbor = m.pos;
      taken.push(m.rim && m.rim.until > ctx.time ? m.rim.at : m.pos);
    }
    this.crowdedSince = neighbor ? Math.min(this.crowdedSince, ctx.time) : Infinity;
    const yieldNow = ctx.time - this.crowdedSince > 0.5;
    // Even a waiter in band may end up shoulder to shoulder with a neighbour after a roll.
    if (!taken.length || (inBand && ctx.time - this.crowdedSince < 1.25)) return edge;
    // Give the current place the benefit of a small tie, so a pair won't keep changing sides.
    const angle = (p: Vec3) => Math.atan2(p.z - player.z, p.x - player.x);
    const occupied = taken.map(angle);
    const gap = (a: number) => Math.min(...occupied.map(b => Math.abs(wrapAngle(b - a))));
    let best = edge, score = yieldNow ? -Infinity : gap(angle(edge)) + (taken.every(p => distXZ(p, edge) >= 2.5) ? 0.04 : 0);
    for (let i = 0; i < 24; i++) {
      const a = Math.PI * i / 12, space = gap(a);
      if (space + 0.13 < score) continue;
      const dir = { x: Math.cos(a), y: 0, z: Math.sin(a) };
      const d = Math.min(band.max, surfaceTravel(ctx.physics, player, dir, band.max + R, TACTICS.defensiveMaxDrop, false) - 2 * R);
      if (d < 1.8) continue;
      const at = { x: player.x + d * dir.x, y: this.pos.y, z: player.z + d * dir.z };
      if (taken.some(p => distXZ(p, at) < 2.45) || this.onSurfaceNow(ctx, at).clipped) continue;
      const offset = Math.abs(wrapAngle(a - angle(this.pos)));
      const value = space + (inPicture(ctx, { ...at, y: at.y + H / 2 }) ? 0.13 : 0) - 0.16 * offset;
      if (yieldNow && neighbor && distXZ(neighbor, at) < 3) continue;
      if (value > score) { best = at; score = value; }
    }
    if (best === this.pos || (this.arena && !inArena(ctx.physics, this, best.x, best.z, best.y))) return edge;
    this.rim = { at: best, until: ctx.time + 0.27 + (this.id % 5) * 0.02, surface };
    return best;
  }

  /** A steered defensive goal clipped so the move never leaves the current surface. */
  private onSurface(ctx: SimContext, goal: Vec3): { goal: Vec3; clipped: boolean } {
    // re-evaluated every 0.2 s, or when the body or the goal moved by more than 0.3 m (the sweep is the costly part)
    const m = this.onSurfaceMemo;
    if (m && ctx.time - m.at < 0.2 && distXZ(m.from, this.pos) < 0.3 && distXZ(m.goal, goal) < 0.3) return m.out.clipped ? m.out : { goal, clipped: false };
    const out = this.onSurfaceNow(ctx, goal);
    this.onSurfaceMemo = { at: ctx.time, from: { ...this.pos }, goal: { ...goal }, out };
    return out;
  }

  private onSurfaceNow(ctx: SimContext, goal: Vec3): { goal: Vec3; clipped: boolean } {
    const dx = goal.x - this.pos.x;
    const dz = goal.z - this.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.05) return { goal, clipped: false };
    const dir = { x: dx / d, y: 0, z: dz / d };
    const t = surfaceTravel(ctx.physics, this.pos, dir, d, TACTICS.defensiveMaxDrop, false);
    if (t >= d - 0.05) return { goal, clipped: false };
    const back = Math.max(0, t - R); // keep the body's footprint on the surface
    return { goal: { x: this.pos.x + dir.x * back, y: this.pos.y, z: this.pos.z + dir.z * back }, clipped: true };
  }

  /** Progress bookkeeping toward the player; flips `unreachable` after NINJA_AI.unreachableTime without progress. */
  private trackProgress(ctx: SimContext, dist: number, dxz: number, dy: number, wantsCloser: boolean, him: Vec3): void {
    if (!wantsCloser) {
      this.resetProgress();
      return;
    }
    const overhead = dy > OVERHEAD && dxz < 4;
    if (!overhead && dist < this.progressRef - NINJA_AI.progressStep) {
      this.progressRef = dist;
      this.noProgress = 0;
    } else this.noProgress += ctx.dt * (overhead ? NINJA_AI.overheadRate : 1);
    // in DENSE growth it is held to his own pace: keeping up with him is progress although the gap does not shrink. The
    // ground it makes TOWARD him counts, so one held up by a wall, or pacing along it, still gives up.
    if (!overhead && denseDepth(ctx, this.pos) > 0) {
      if (this.strideFrom && dxz > 1e-3) this.stride += ((this.pos.x - this.strideFrom.x) * (him.x - this.pos.x) + (this.pos.z - this.strideFrom.z) * (him.z - this.pos.z)) / dxz;
      this.strideFrom = { ...this.pos };
      if (this.stride >= NINJA_AI.progressStep) {
        this.stride = 0;
        this.noProgress = 0;
      }
    } else this.strideFrom = null;
    if (this.noProgress >= NINJA_AI.unreachableTime) {
      this.unreachable = true;
      this.unreachableT = 0;
      this.noProgress = 0;
      this.squad?.releaseMelee(this.id);
    }
  }

  // ---------------------------------------------------------------- ambush (EnemySpawn.ambush; bandit reference)
  // SINGLE-CLASS GROUPS (ruling, v5.1): an ambush group is one class. Blades coordinate only with blades — their own
  // latch (Squad.ambushAt) and their own 'ambush' event; a group that also holds ambush-marked members of another class
  // (bandits) is not supported: one dev warning, and the blades behave as their own group. No cross-module coordinator.
  /** Lying in wait / rising: true while it stays passive this tick. */
  private ambushTick(ctx: SimContext): boolean {
    this.vel.x = 0;
    this.vel.z = 0;
    if (!this.lurking) {
      // RISING: the tell — no movement, a counted number of frames (never on the spring's own tick: a member sprung by
      // a mate that updated earlier does not run one frame ahead); then normal perception decides
      if (ctx.time === this.springTime) return true;
      if (--this.riseFrames <= 0) {
        this.riseFrames = 0;
        this.endRise(ctx);
        return false;
      }
      return true;
    }
    // the trigger and discovery are POSITIONAL (v5.1): his feet, whatever his stealth / Phase — stealth applies to
    // perception after the rise (an unseen player is searched for at ambush.at)
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    if (!p || !this.ambush || edgeBetween(ctx, this, p)) return true;
    this.updateFound(p.pos, ctx.time);
    // the ROAD TRIGGER first: a found blade never vetoes its group's trigger — discovery only exempts IT from rising
    if (this.squad!.ambushAt === null) {
      const inside = distXZ(p.pos, this.ambush.at) <= this.ambush.radius && Math.abs(p.pos.y - this.ambush.at.y) <= NINJA_AI.ambushDy;
      // in DENSE growth his gait decides (perception.ts springsWaiting, every class's rule); anywhere else, the circle alone
      const cause = denseDepth(ctx, p.pos) > 0 ? springsWaiting(ctx, p, inside, this.stillWaiting(ctx, p.pos)) : inside ? 'circle' : null;
      if (cause) this.springGroup(ctx, null, cause);
    }
    const sprung = this.squad!.ambushAt !== null;
    // (its mates are up already, and now it senses him itself: being found does not hold it back)
    if (sprung && this.found && sensesWaiting(ctx, p, this)) this.found = false;
    if (this.found) {
      // found: passive (the opening) while he stays close — unless the ambush is on and he has hit something else
      // AFTER finding it (ordered by sequence numbers, not by a time captured in a listener)
      if (sprung && this.playerHitOtherSeq > this.foundSeq) {
        this.found = false;
        this.spring(ctx, ctx.time, null); // (a found member behaves as before)
      }
      return true;
    }
    if (sprung && this.lurking) {
      // its group already sprang (it was found meanwhile, or it lay elsewhere): it joins now — knowing where the road
      // trigger found him, if that is what sprang it
      this.spring(ctx, ctx.time, this.squad!.ambushTarget);
      return true;
    }
    return this.inAmbush();
  }
  /** The group's blades still lying in wait, found or not, every one's discovery refreshed for his position first (so the
   *  answer does not depend on update order). */
  private stillWaiting(ctx: SimContext, pp: Vec3): NinjaActor[] {
    const out: NinjaActor[] = [];
    for (const a of ctx.actors) {
      if (!(a instanceof NinjaActor) || a.groupId !== this.groupId || !a.lurking || a.dead || a.retired || a.admission === 'inert') continue;
      a.updateFound(pp, ctx.time);
      out.push(a);
    }
    return out;
  }
  /** Discovery with its hysteresis (found within ambushFound; kept while the player stays within ambushKeep). */
  private updateFound(pp: Vec3, _now: number): void {
    const near = (q: Vec3, r: number) => distXZ(pp, q) <= r && Math.abs(pp.y - q.y) <= NINJA_AI.ambushDy;
    if (near(this.pos, NINJA_AI.ambushFound)) {
      if (!this.found) this.foundSeq = ++ambushSeq;
      this.found = true;
    } else if (this.found && !near(this.pos, NINJA_AI.ambushKeep)) this.found = false;
  }
  /** The rise is over: a seen player is engaged; for an ambusher posted ABOVE its road (NINJA_AI.ambushAlertAbove) one the
   *  road trigger found is engaged where it found him, whatever its eyes see now; else investigated at the road point. */
  private endRise(ctx: SimContext): void {
    if (investigatingAssassination(this)) return; // keep the stimulus; ordinary sight, not the ambush's all-round look
    if (this.aware === 'alert' || this.aware === 'searching') return; // a struck member already knows where the blow came from
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    const know = this.springKnow;
    this.springKnow = null;
    const s = p ? canSee(ctx, this, p, { range: this.visionRangeNow(true), halfAngleDeg: 180, upDeg: NINJA_AI.alertUpDeg, downDeg: NINJA.visionDownDeg, eyeHeight: NINJA.eyeHeight }) : null;
    if (p && s?.seen) {
      this.meter = 1;
      this.becomeAlert(ctx, 'sight', p.pos, p.vel, KNOW.sight);
      return;
    }
    if (p && know && this.ambush && this.pos.y - this.ambush.at.y > NINJA_AI.ambushAlertAbove) {
      this.becomeAlert(ctx, 'group', know, null, KNOW.relayed);
      return;
    }
    this.becomeSuspicious(ctx, this.squad?.ambushSpot ?? (this.ambush ? this.ambush.at : this.pos), 'group');
  }
  /**
   * The group springs (once): every lurking ambush-marked member — except one the player has FOUND (it joins later) —
   * rises; ONE `ambush` event for the cover patch (the centroid of the ambushers' spawns); no strike starts before
   * ambushNoStrike after it. Discovery is evaluated for the WHOLE group against the player's pose now, before anyone
   * springs (the outcome never depends on update order; a tie goes to discovery). `cause` 'noticed' / 'heard': a member
   * sensed him in dense growth, perhaps far from the road point: an unseen player is then looked for at that spot, and a
   * member that sensed him rises although he had found it.
   */
  private springGroup(ctx: SimContext, struck: NinjaActor | null, cause: SpringCause = 'circle'): void {
    const atHim = cause !== 'circle';
    const sq = this.squad ?? (this.squad = squadFor(ctx.physics, this.groupId));
    if (sq.ambushAt !== null) return;
    sq.ambushAt = ctx.time;
    // the ROAD TRIGGER firing is the detection: the player's position now is every sprung member's target
    const him = struck === null && ctx.player && ctx.player.alive() ? { ...ctx.player.pos } : null;
    sq.ambushTarget = atHim ? null : him;
    // noticed or heard in dense growth is not that: they look for him where he was (not at their road point), and one posted
    // above its road goes to look like any other
    sq.ambushSpot = atHim ? him : null;
    // the ROSTER from the sim's actors (v5.1): every ambush-marked BLADE of the group, registered with the squad yet or
    // not; the cover patch is the centroid of all their SPAWN points (the struck / killed one included)
    const roster = ctx.actors.filter((a): a is NinjaActor => a instanceof NinjaActor && a.groupId === this.groupId && !!a.ambush && a.admission !== 'inert' && !a.retired && (a.dead || idOwner(ctx, a.id) === a));
    warnMixedAmbush(ctx, this.groupId);
    const c = { x: 0, y: 0, z: 0 };
    for (const m of roster) {
      c.x += m.spawnPos.x / roster.length;
      c.y += m.spawnPos.y / roster.length;
      c.z += m.spawnPos.z / roster.length;
    }
    const living = roster.filter((m) => !m.dead);
    // ONE group-level discovery pass against his pose NOW, before anyone springs (order-independent)
    const p = ctx.player;
    if (p && p.alive()) for (const m of living) if (m.lurking && m !== struck) {
      m.updateFound(p.pos, ctx.time);
      if (atHim && sensesWaiting(ctx, p, m)) m.found = false;
    }
    // the latch is set either way; the cue only when someone is left to rise (v5.2: a lethal blow on a solo lurker)
    if (living.length) ctx.events.emit('ambush', { groupId: this.groupId, pos: c, duration: NINJA_AI.ambushTell });
    for (const m of living) if (m.lurking && !m.found) m.spring(ctx, ctx.time, sq.ambushTarget);
  }
  /** This ambusher rises (the tell); its first strike starts no sooner than ambushNoStrike after `eventAt`. */
  private spring(ctx: SimContext, eventAt: number, know: Vec3 | null): void {
    if (!this.lurking || this.dead || this.admission === 'inert' || this.retired) return;
    this.lurking = false;
    this.found = false;
    this.sprung = true;
    this.springKnow = know ? { ...know } : null;
    this.riseFrames = Math.max(1, Math.round(NINJA_AI.ambushTell / FIXED_DT));
    this.springTime = ctx.time;
    this.ambushStrikeAt = Math.max(eventAt, ctx.time) + NINJA_AI.ambushNoStrike;
    if (this.aware === 'unaware') this.becomeSuspicious(ctx, this.squad?.ambushSpot ?? (this.ambush ? this.ambush.at : this.pos), 'group');
  }

  // ---------------------------------------------------------------- actions
  /** STARS STILL COME IN ('waits'): he closes in, and strikes after them. By the shared part's clock, which every star of the player's sets that lands on him,
   *  that he evades or that sparks off him; not by his evasion. */
  private starsComeIn(now: number): boolean {
    return TACTICS.starChain === 'waits' && now - (this.starGuard.until - STAR.guard) < TACTICS.starHold - 1e-6;
  }
  /** Only garden fodder within the final 14 m. The turn remembers the first start, not the first request. */
  private arriving(ctx: SimContext): boolean {
    return this.fodder && !!ctx.player && distXZ(this.pos, ctx.player.pos) <= 14 && !!battleOf(ctx.level, this.groupId)?.acts?.length;
  }
  /** One warning at a time (squad.turn): may its own begin now? The last check before one. */
  private myTurn(ctx: SimContext, warning: number, owed = false): boolean {
    if (this.starsComeIn(ctx.time)) return false;
    const t = this.squad?.turn;
    return !t || t.ask(this.id, ctx.time, owed, warning, Infinity, false, this.arriving(ctx));
  }
  /** At most so many press him on foot (squad.turn): may it be one of them? Asked every step while it is near him or would close in. */
  private mayClose = true;
  private askPlace(ctx: SimContext): void {
    const t = this.squad?.turn, near = t?.limit(ctx.time)?.within, p = ctx.player;
    this.mayClose = true;
    if (!t || this.dead || !p || !p.alive() || this.aware !== 'alert') return;
    if (this.cutOffPoint(ctx)) {
      this.mayClose = false; // (who cuts him off takes no place from those who press)
      return;
    }
    const d = distXZ(this.pos, p.pos);
    // A blade waiting outside a full floor must not reserve one of its places.
    const room = this.room ? undefined : battleOf(ctx.level, this.groupId)?.indoorRooms?.find(b => boxContains(b, p.pos));
    const atDoor = room && boxContains(room, this.pos) && Math.abs(this.pos.y - p.pos.y) < INDOORS.floorTolerance && d <= (near ?? INDOORS.beside);
    if (!atDoor || room !== this.admittedRoom) this.admittedRoom = undefined;
    if (room && !this.admittedRoom && this.fullRoom(room, p.pos, near ?? INDOORS.beside, Math.max(1, (t.limit(ctx.time)?.max ?? TURN.pressing.max) - 1))) {
      if (!t.holds(this.id)) t.drop(this.id, ctx.time);
      this.mayClose = false;
      return;
    }
    if (atDoor) this.admittedRoom = room;
    // (one that rests between two cuts out there asks for no place, and has none; without a limit only one who stands by is kept off)
    this.mayClose = (near === undefined || d < near + TURN.clear || (!this.unreachable && this.meleeRearm <= 0)) && t.mayPress(this.id, ctx.time, d);
  }
  /** Its battle has no ground and falls asleep (enemies/battle.ts): an open warning is over at once, and the turn free. A strike, or a shuriken in the air, still lands. */
  callOff(ctx: SimContext): void {
    if (this.action === 'windup' || this.action === 'throwWindup') this.interruptAction();
    this.settleTurn(ctx);
  }
  /** Its turn is over when it no longer winds up or strikes and none of its shurikens can still reach him. */
  private settleTurn(ctx: SimContext): void {
    const t = this.squad?.turn;
    if (!t || !t.mine(this.id) || (!this.dead && (this.action === 'windup' || this.action === 'strike' || this.action === 'throwWindup'))) return;
    if (!this.turnShots.some((q) => shotLive(q, ctx.player))) t.end(this.id, ctx.time);
  }
  /** s of warning before a slash begun now: one of the fodder who may strike from behind the player's back warns longer (turn.ts behindWarning; only fodder asks it). */
  private slashWarning(ctx: SimContext): number {
    return Math.max(NINJA.slashTelegraph, (this.fodder ? this.squad?.turn?.behindWarning(this.id, ctx.time, this.arriving(ctx)) : null) ?? 0);
  }
  private startWindup(ctx: SimContext): void {
    const tell = (this.slashTell = this.slashWarning(ctx));
    this.squad?.turn?.begin(this.id, ctx.time, ctx.time + tell + Math.max(NINJA.slashLungeTime, NINJA.slashActive) + 0.1);
    this.action = 'windup';
    this.actionT = 0;
    this.replyToStars(ctx, tell + NINJA.slashLungeTime);
    this.pincerWait = 0;
    this.squad?.reserveSlash(this.id, ctx.time + tell);
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: 'slash', duration: tell });
  }

  /** OUT OF A VOLLEY HE STRIKES BACK: an attack of `s` s begun while stars come in is not broken off by one, and only one more lands in it. */
  private replyToStars(ctx: SimContext, s: number): void {
    if (TACTICS.starChain !== 'through' || !this.starChained(ctx.time)) return;
    this.starReply = true;
    this.flinchImmunity = Math.max(this.flinchImmunity, s);
  }
  private throwWarning(ctx: SimContext): number {
    return Math.max(NINJA.throwTelegraph, (this.fodder ? this.squad?.turn?.behindWarning(this.id, ctx.time, this.arriving(ctx)) : null) ?? 0);
  }
  // Even a cornered guard has to respect the full band, both when he warns and when he lets go.
  private shortRoomThrow(p: Actor): boolean {
    return this.room && distXZ(this.pos, p.pos) < NINJA.throwRangeMin;
  }
  private startThrow(ctx: SimContext, p: Actor, tell: number): void {
    this.throwTell = tell;
    this.turnShots.length = 0;
    this.squad?.turn?.begin(this.id, ctx.time, ctx.time + tell + COMBAT.shurikenLife + 0.1); // (he may run from it: as long as it flies at all)
    this.throwCornered = false;
    this.action = 'throwWindup';
    this.actionT = 0;
    this.replyToStars(ctx, tell);
    this.throwHold = 0;
    this.wantYaw = yawToward(this.pos, p.pos);
    this.aim = norm3(sub3(chestOf(p), chestOf(this)));
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: 'throw', duration: tell });
  }

  private abortThrow(): void {
    this.action = 'none';
    this.actionT = 0;
    this.aim = null;
    this.throwHold = 0;
    this.throwCooldown = NINJA_AI.throwAbortCooldown;
    this.squad?.releaseThrow(this.id);
  }

  private slashWedge(): Wedge {
    return facingWedge(chestOf(this), this.yaw, NINJA.slashRadius, NINJA.slashArcDeg, NINJA.slashHalfHeight);
  }

  private runAction(ctx: SimContext): void {
    this.role = this.action === 'throwWindup' || this.action === 'throwRelease' ? 'throw' : this.action === 'hurt' || this.action === 'stagger' || this.action === 'backstep' ? 'none' : 'melee';
    this.actionT += ctx.dt;
    const t = this.actionT;
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    switch (this.action) {
      case 'standUp':
        this.role = 'none';
        if (t >= NINJA_AI.standUpTime) this.endAction();
        return;
      case 'down':
        this.role = 'none';
        if (t >= KNOCKDOWN.down) {
          this.action = 'getUp';
          this.actionT = 0;
        }
        return;
      case 'launched':
        this.role = 'none';
        // lands into a get-up (LAUNCH.landGetUp), then the shared knockdown immunity
        if (this.grounded && t > ctx.dt * 1.5 && this.vel.y <= 0) {
          this.action = 'getUp';
          this.actionT = 0;
          this.getUpTime = LAUNCH.landGetUp;
          this.vel.x = 0;
          this.vel.z = 0;
        }
        return;
      case 'getUp':
        this.role = 'none';
        if (t >= this.getUpTime) {
          this.endAction();
          this.downImmunity = KNOCKDOWN.immunity;
        }
        return;
      case 'hurt':
      case 'stagger':
        if (t >= (this.action === 'hurt' ? NINJA.hurtTime : NINJA.staggerTime)) {
          // immunity follows only a LIGHT flinch: after a stagger the next light hit flinches normally (S25)
          const light = this.action === 'hurt';
          this.endAction();
          if (light) this.flinchImmunity = NINJA.hurtImmunity;
        }
        return;
      case 'backstep': {
        // no ACTUAL horizontal progress for 2 frames (a gate closed behind it): the hop-back is over (v4.2 S3)
        if (t > ctx.dt * 1.5) this.backstepStuck = Math.hypot(this.pos.x - this.backstepPrev.x, this.pos.z - this.backstepPrev.z) < 1e-3 ? this.backstepStuck + 1 : 0;
        this.backstepPrev = { ...this.pos };
        // travel exactly backstepLen over backstepTime, revalidating the next step's support (S27); then BRAKE (B13)
        const done = (this.pos.x - this.backstepFrom.x) * this.backstepDir.x + (this.pos.z - this.backstepFrom.z) * this.backstepDir.z;
        const goal = this.backstepLen * Math.min(1, t / TACTICS.backstepTime);
        let step = Math.max(0, Math.min(goal - done, this.backstepLen - done));
        if (step > 0) {
          const nx = this.pos.x + this.backstepDir.x * step;
          const nz = this.pos.z + this.backstepDir.z * step;
          const gy = groundTopY(ctx.physics, nx, nz, this.pos.y + MOVE.stepHeight + 0.05);
          // support only: hazards are judged on the resolved body by the per-zone rule (v4.3 S-a)
          if (this.backstepSupport - gy > TACTICS.defensiveMaxDrop) step = 0;
        }
        // the final tick's displacement is applied too (the configured distance is the real one), then it BRAKES
        this.forceVel = { x: (this.backstepDir.x * step) / ctx.dt, y: 0, z: (this.backstepDir.z * step) / ctx.dt };
        if (t >= TACTICS.backstepTime || (step === 0 && t > ctx.dt) || this.backstepStuck >= 2) {
          this.backstepStuck = 0;
          this.endAction();
          this.brakeNext = true;
          this.flinchImmunity = NINJA.hurtImmunity; // the back-step is the light flinch
        }
        return;
      }
      case 'starRoll':
      case 'starParry': {
        // evading a star: nothing else of his runs. No turn or token is asked for or given up, and he keeps his place in the queue
        this.role = 'none';
        this.starLast = ctx.time;
        this.squad?.turn?.keep(this.id, ctx.time);
        const r = this.starRoll;
        if (r !== null) this.rollStep(ctx, r, t);
        if (t >= (r !== null ? TACTICS.starRollTime : TACTICS.starParryTime) - 1e-9) {
          const last = this.forceVel; // (the last step of the way is gone too, then he brakes)
          this.endEvasion();
          this.forceVel = last;
          this.brakeNext = true;
        }
        return;
      }
      case 'windup':
        // track the player only while perceiving him; the lunge goes to the last OBSERVED position
        if (p && this.seen) this.wantYaw = yawToward(this.pos, p.pos);
        if (t >= this.slashTell) this.strike(ctx);
        return;
      case 'strike':
        if (t < NINJA.slashLungeTime) this.lunge(ctx);
        if (t < NINJA.slashActive) this.strikeHits(ctx);
        if (t >= Math.max(NINJA.slashLungeTime, NINJA.slashActive)) {
          this.action = 'recover';
          this.actionT = 0;
        }
        return;
      case 'recover':
        if (t >= NINJA.slashRecover) {
          this.endAction();
          if (this.squad?.melee.has(this.id)) {
            this.squad.releaseMelee(this.id);
            this.meleeRearm = TACTICS.meleeRearm;
          }
        }
        return;
      case 'throwWindup': {
        if (p && this.seen) {
          this.wantYaw = yawToward(this.pos, p.pos);
          this.aim = norm3(sub3(chestOf(p), chestOf(this)));
        }
        if (t >= this.throwTell) {
          // release needs a valid sighting NOW and a clear chest → chest line; spawn AT the chest
          const chest = chestOf(this);
          if (!p || !this.seen || this.shortRoomThrow(p) || !ctx.physics.lineOfSight(chest, chestOf(p)) || (this.throwCornered && distXZ(this.pos, p.pos) < TACTICS.cornerThrowMin)) {
            if (this.throwCornered) this.throwCooldown = NINJA_AI.throwAbortCooldown;
            this.abortThrow();
            return;
          }
          const dir = norm3(sub3(chestOf(p), chest));
          this.aim = dir;
          if (this.thrown.length > 8) for (let i = this.thrown.length - 1; i >= 0; i--) if (!this.thrown[i].alive()) this.thrown.splice(i, 1);
          this.thrown[this.thrown.length] = throwShuriken(ctx, this.deps.shuriken, {
            ownerId: this.id,
            faction: 'enemy',
            hitKind: 'enemyShuriken',
            damage: NINJA.shurikenDamage,
            pos: chest,
            vel: { x: dir.x * NINJA.shurikenSpeed, y: dir.y * NINJA.shurikenSpeed, z: dir.z * NINJA.shurikenSpeed },
            gravity: NINJA.shurikenGravity,
          });
          if (this.squad?.turn) this.turnShots.push(this.thrown[this.thrown.length - 1]);
          this.action = 'throwRelease';
          this.actionT = 0;
          this.throwCooldown = this.rng.range(NINJA.throwCooldownMin, NINJA.throwCooldownMax);
          this.squad?.releaseThrow(this.id);
        }
        return;
      }
      case 'throwRelease':
        if (t >= NINJA.throwRelease) this.endAction();
        return;
      case 'climbJump': {
        // airborne at the column foot: grab the face at the top of the hop (or when it starts to fall)
        this.role = 'climb';
        const plan = this.climb;
        if (!plan) {
          this.endAction();
          return;
        }
        this.yaw = this.wantYaw = plan.faceYaw;
        if (this.grounded && t > 0.05) {
          this.knockOff(ctx, false); // landed without a grab (should not happen): give the column up
          return;
        }
        if (this.vel.y > 0 && t < CLIMB.grabMaxT) return;
        const block = validateClimb(ctx.physics, plan, this.pos.y, this.bodyTest(ctx));
        if (block !== null) {
          this.knockOff(ctx, false);
          return;
        }
        this.pos.x = plan.stand.x;
        this.pos.z = plan.stand.z;
        this.vel = { x: 0, y: 0, z: 0 };
        this.actionT = 0;
        if (this.pos.y >= plan.top - CLIMB.mantleStart) {
          // a low face: the hop already reached the mantle height — pull over from here (never step down, S24)
          this.action = 'mantle';
          this.mantleFrom = { ...this.pos };
        } else if (plan.kind === 'ledge') {
          // a top edge in reach: hang from it, then pull up
          if (this.pos.y + BODY_SIZE.ninja.height + PURSUIT.hangReach < plan.top - 0.05) {
            this.knockOff(ctx, false); // the hop fell short (should not happen: validated at planning)
            return;
          }
          this.action = 'hang';
        } else this.action = 'climb';
        return;
      }
      case 'climb': {
        this.role = 'climb';
        const plan = this.climb;
        if (!plan) {
          this.endAction();
          return;
        }
        this.yaw = this.wantYaw = plan.faceYaw;
        // re-validate the rest of the climb every step (B9–B11): solids / hazards → drop; a body → hold below the edge
        const block = validateClimb(ctx.physics, plan, this.pos.y, this.bodyTest(ctx));
        if (block === 'solid' || block === 'hazard') {
          this.knockOff(ctx, false);
          return;
        }
        const edge = plan.top - CLIMB.mantleStart;
        if (block === 'body') {
          this.climbBlockedT += ctx.dt;
          if (this.climbBlockedT >= CLIMB.blockedHold) {
            this.knockOff(ctx, false);
            return;
          }
        } else this.climbBlockedT = 0;
        this.pos.y = Math.max(this.pos.y, Math.min(edge, this.pos.y + CLIMB.speed * ctx.dt));
        if (this.pos.y >= edge - 1e-6 && block === null) {
          this.action = 'mantle';
          this.actionT = 0;
          this.mantleFrom = { ...this.pos };
        }
        return;
      }
      case 'mantle': {
        this.role = 'climb';
        const plan = this.climb;
        const from = this.mantleFrom;
        if (!plan || !from) {
          this.endAction();
          return;
        }
        const bodies = this.bodyTest(ctx);
        const block = validateClimb(ctx.physics, plan, this.pos.y, bodies, true);
        if (block === 'solid' || block === 'hazard') {
          this.knockOff(ctx, false);
          return;
        }
        // the next pose of the full body must be free of solids and bodies, and while a body occupies the sweep or the
        // landing the body never moves over the edge: hold (≤ CLIMB.blockedHold), then drop
        const k = clamp(t / CLIMB.mantleTime, 0, 1);
        const next = this.mantlePose(plan, from, k);
        const nb = climbBody(next);
        if (bodies(nb) || !ctx.physics.isFree(nb) || (block === 'body' && k > 0.5)) {
          this.actionT -= ctx.dt; // hold this pose
          this.climbBlockedT += ctx.dt;
          if (this.climbBlockedT >= CLIMB.blockedHold) this.knockOff(ctx, false);
          return;
        }
        this.climbBlockedT = 0;
        this.pos.x = next.x;
        this.pos.y = next.y;
        this.pos.z = next.z;
        if (k >= 1) {
          // (#470 gate B) the climb's top is a slideTop cap now (moved there after planning): the climb is ABORTED (its
          // existing knock-off: back over the foot, falling, link rejected) — not grounded, the link never done
          if (arriveOnCap(ctx.physics, next.x, next.y, next.z, R, H)) {
            this.knockOff(ctx, false);
            return;
          }
          this.endAction();
          this.grounded = true;
          this.vel = { x: 0, y: 0, z: 0 };
          this.linkDone(ctx);
        }
        return;
      }
      case 'hang': {
        this.role = 'climb';
        const plan = this.climb;
        if (!plan) {
          this.knockOff(ctx, false);
          return;
        }
        this.yaw = this.wantYaw = plan.faceYaw;
        const block = validateClimb(ctx.physics, plan, this.pos.y, this.bodyTest(ctx));
        if (block === 'solid' || block === 'hazard') {
          this.knockOff(ctx, false);
          return;
        }
        if (block === 'body') {
          this.actionT -= ctx.dt; // keep hanging while a body occupies the landing (bounded)
          this.climbBlockedT += ctx.dt;
          if (this.climbBlockedT >= CLIMB.blockedHold) this.knockOff(ctx, false);
          return;
        }
        this.climbBlockedT = 0;
        if (t >= PURSUIT.hangTime) {
          this.action = 'mantle';
          this.actionT = 0;
          this.mantleFrom = { ...this.pos };
        }
        return;
      }
      case 'hop': {
        this.role = 'climb';
        const link = this.link;
        if (!link) {
          this.knockOff(ctx, false);
          return;
        }
        const k = clamp(t / PURSUIT.hopTime, 0, 1);
        const next = hopPose(this.linkFrom, link.end, k);
        const nb = climbBody({ ...next, y: next.y + 0.02 });
        if (sweptHazard(ctx.physics, climbBody({ ...this.pos, y: this.pos.y + 0.02 }), nb)) {
          this.knockOff(ctx, false);
          return;
        }
        if (!ctx.physics.isFree(nb) || this.bodyTest(ctx)(nb)) {
          this.actionT -= ctx.dt;
          this.holdT += ctx.dt;
          if (this.holdT >= PURSUIT.holdMax) this.knockOff(ctx, false);
          return;
        }
        this.holdT = 0;
        this.pos.x = next.x;
        this.pos.y = next.y;
        this.pos.z = next.z;
        if (k >= 1) {
          // (#470 gate B) the hop's end is a slideTop cap now: aborted (knock-off: falling, link rejected), never grounded
          if (arriveOnCap(ctx.physics, next.x, next.y, next.z, R, H)) {
            this.knockOff(ctx, false);
            return;
          }
          this.endAction();
          this.grounded = true;
          this.linkDone(ctx);
        }
        return;
      }
      case 'kick': {
        // KICK-UP: wall to wall in kickTime each (a rising arc), swept and checked against bodies every step; the last
        // contact is the hang under the edge, then the ledge machinery (hang → mantle) takes over
        this.role = 'climb';
        const link = this.link;
        const kicks = link?.kicks;
        if (!link || !kicks || !this.climb) {
          this.knockOff(ctx, false);
          return;
        }
        const from = this.kickIdx === 0 ? this.linkFrom : kicks[this.kickIdx - 1].pos;
        const to = kicks[this.kickIdx].pos;
        const u = clamp(t / PURSUIT.kickTime, 0, 1);
        const next = kickPose(from, to, u);
        const nb = climbBody({ ...next, y: next.y + 0.02 });
        // the swept displacement of this step (B16): a hazard between the two poses aborts the kick (it falls back)
        if (sweptHazard(ctx.physics, climbBody({ ...this.pos, y: this.pos.y + 0.02 }), nb)) {
          this.knockOff(ctx, false);
          return;
        }
        if (!ctx.physics.isFree(nb) || this.bodyTest(ctx)(nb)) {
          this.actionT -= ctx.dt;
          this.holdT += ctx.dt;
          if (this.holdT >= PURSUIT.holdMax) this.knockOff(ctx, false);
          return;
        }
        this.holdT = 0;
        this.pos.x = next.x;
        this.pos.y = next.y;
        this.pos.z = next.z;
        this.yaw = this.wantYaw = yawOf({ x: -kicks[this.kickIdx].normal.x, y: 0, z: -kicks[this.kickIdx].normal.z });
        if (u >= 1) {
          ctx.events.emit('jump', { id: this.id, pos: { ...this.pos }, kind: 'wall' });
          this.kickIdx++;
          this.actionT = 0;
          if (this.kickIdx >= kicks.length) {
            this.yaw = this.wantYaw = this.climb.faceYaw;
            this.action = 'hang';
          }
        }
        return;
      }
      case 'dropOut': {
        this.role = 'climb';
        const link = this.link;
        if (!link) {
          this.knockOff(ctx, false);
          return;
        }
        const k = clamp(t / PURSUIT.dropOutTime, 0, 1);
        const next = { x: this.linkFrom.x + (link.end.x - this.linkFrom.x) * k, y: this.linkFrom.y, z: this.linkFrom.z + (link.end.z - this.linkFrom.z) * k };
        const nb = climbBody({ ...next, y: next.y + 0.02 });
        // the step out and the fall column below it must stay out of hazards (B16: the same runtime check as the kick)
        const fallCol = climbBody({ ...link.end, y: link.end.y + 0.02 });
        if (sweptHazard(ctx.physics, climbBody({ ...this.pos, y: this.pos.y + 0.02 }), nb) || sweptHazard(ctx.physics, nb, fallCol)) {
          this.endAction();
          this.rejectLink(ctx, link);
          return;
        }
        if (!ctx.physics.isFree(nb) || this.bodyTest(ctx)(nb)) {
          this.actionT -= ctx.dt;
          this.holdT += ctx.dt;
          if (this.holdT >= PURSUIT.holdMax) {
            this.endAction();
            this.rejectLink(ctx, link);
          }
          return;
        }
        this.pos.x = next.x;
        this.pos.z = next.z;
        if (k >= 1) {
          this.action = 'fall';
          this.actionT = 0;
          this.vel = { x: 0, y: 0, z: 0 };
          this.grounded = false;
        }
        return;
      }
      case 'fall':
        // a drop link or a knock-off: physics carries the body down; on landing a knocked-off ninja staggers
        this.role = 'none';
        if (this.grounded && t > 0.02) {
          this.endAction();
          if (this.landStagger) {
            this.landStagger = false;
            this.action = 'stagger';
            this.actionT = 0;
          } else if (this.link && this.link.kind === 'drop') this.linkDone(ctx);
        }
        return;
      case 'none':
        return;
    }
  }

  /** Feet position at mantle progress k: rise at the column first, then move over the edge at the mantle elevation. */
  private mantlePose(plan: ClimbPlan, from: Vec3, k: number): Vec3 {
    const up = clamp(k * 2, 0, 1);
    const over = clamp(k * 2 - 1, 0, 1);
    return { x: from.x + (plan.over.x - from.x) * over, y: from.y + (plan.over.y - from.y) * up, z: from.z + (plan.over.z - from.z) * over };
  }

  /** Telegraph over: snap toward the last observed position, plan a hazard-safe lunge, sweep the wedge. */
  private strike(ctx: SimContext): void {
    this.action = 'strike';
    this.actionT = 0;
    this.hitOnce.reset();
    const goal = this.lastKnown ?? { x: this.pos.x + forwardFromYaw(this.yaw).x, y: this.pos.y, z: this.pos.z + forwardFromYaw(this.yaw).z };
    const flat = distXZ(this.pos, goal);
    if (flat > 1e-3) this.yaw = this.wantYaw = yawToward(this.pos, goal);
    this.lungeDir = forwardFromYaw(this.yaw);
    const want = clamp(flat - NINJA_AI.lungeStop, 0, NINJA.slashLunge * NINJA.slashLungeTime);
    // truncated before hazards / deep drops, and at body contact with any living actor in the path (B7)
    // v4.3 B-a: the lunge never drops more than TACTICS.pushMaxDrop below the support it starts from (planning here,
    // the resolved movement in integrate() against the same support)
    // PLANNED exactly as before v4.3 (reach identical wherever the ground continues); the 1.5 m drop limit is ENFORCED
    // in the resolved movement with the engine's own grounding (integrate(): a substep that loses ground deeper than
    // TACTICS.pushMaxDrop below this START support is rolled back and the travel ends there)
    this.lungeSupport = footprintGround(ctx.physics, this.pos);
    this.lungeLeft = Math.min(safeTravel(ctx.physics, this.pos, this.lungeDir, want), this.bodyClearance(ctx, this.lungeDir));
    this.lungeSpeed = this.lungeLeft / NINJA.slashLungeTime;
    const w = this.slashWedge();
    ctx.events.emit('swipe', {
      ownerId: this.id,
      pos: { ...w.center },
      dir: { ...w.dir },
      planeNormal: swipePlaneNormal(w.dir, NINJA_AI.slashTiltDeg),
      radius: w.radius,
      arc: w.arc,
      comboIndex: 0,
      air: !this.grounded,
    });
    this.lunge(ctx);
    this.strikeHits(ctx);
  }

  /**
   * How far this body can travel along `dir` before its cylinder touches a living actor's (centre distance = sum of
   * radii − 0.02 m). A dodging player passes through bodies (shared/separation.ts rule) and does not block.
   */
  private bodyClearance(ctx: SimContext, dir: Vec3): number {
    let best = Infinity;
    const myBox = this.bounds();
    for (const o of ctx.actors) {
      if (o === this || !o.alive() || passesThroughBodies(o)) continue;
      const ob = o.bounds();
      if (ob.max.y <= myBox.min.y || ob.min.y >= myBox.max.y) continue;
      const minD = R + (ob.max.x - ob.min.x) / 2 - 0.02;
      const rx = o.pos.x - this.pos.x;
      const rz = o.pos.z - this.pos.z;
      const along = rx * dir.x + rz * dir.z;
      if (along <= 0) continue; // behind or beside: moving away
      const perp2 = rx * rx + rz * rz - along * along;
      if (perp2 >= minD * minD) continue; // the path passes clear of it
      best = Math.min(best, Math.max(0, along - Math.sqrt(minD * minD - perp2)));
    }
    return best;
  }

  private lunge(ctx: SimContext): void {
    // re-check body clearance against CURRENT positions every lunge step (S15): stop at contact, drop the rest
    const clear = this.bodyClearance(ctx, this.lungeDir);
    let step = Math.min(this.lungeSpeed * ctx.dt, this.lungeLeft, clear);
    if (clear <= this.lungeSpeed * ctx.dt) {
      step = Math.max(0, Math.min(step, clear));
      this.lungeLeft = 0;
    } else this.lungeLeft -= step;
    const sp = ctx.dt > 0 ? step / ctx.dt : 0;
    this.forceVel = { x: this.lungeDir.x * sp, y: 0, z: this.lungeDir.z * sp };
  }


  private strikeHits(ctx: SimContext): void {
    for (const target of targetsInWedge(ctx, this.slashWedge(), hostileTo('enemy'))) {
      if (!this.hitOnce.first(target.id)) continue;
      deliverHit(ctx, target, makeHit(this, target, { kind: 'enemySlash', damage: NINJA.slashDamage, knockback: NINJA.slashKnockback }));
    }
  }

  private endAction(): void {
    this.action = 'none';
    this.actionT = 0;
    this.aim = null;
  }

  // ---------------------------------------------------------------- body
  private integrate(ctx: SimContext): void {
    const dt = ctx.dt;
    if (!this.dead && this.onFace()) {
      // on the face / over the edge: position is driven by the climb, no gravity, no steering
      this.vel = { x: 0, y: this.action === 'climb' ? CLIMB.speed : 0, z: 0 };
      this.grounded = false;
      return;
    }
    const rooted = this.dead || this.seated || this.action === 'standUp' || this.isDown() || this.push !== null || this.flourish > 0 || this.action === 'climbJump' || this.action === 'fall' || this.action === 'windup' || this.action === 'recover' || this.action === 'throwWindup' || this.action === 'throwRelease' || this.action === 'starParry';
    const reacting = this.action === 'hurt' || this.action === 'stagger';
    if (this.forceVel) {
      this.vel.x = this.forceVel.x;
      this.vel.z = this.forceVel.z;
    } else {
      const want = rooted || reacting ? { x: 0, z: 0 } : this.steer.wish;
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
      if (!this.dead && !reacting && this.steer.jump && this.grounded) {
        this.vel.y = NINJA.jumpSpeed;
        this.grounded = false;
        ctx.events.emit('jump', { id: this.id, pos: { ...this.pos }, kind: 'ground' });
      }
    }
    // bodies are solid: squad-mates and the player push each other apart on every step a ninja is alive (lunge
    // included); a push may never shove the ninja into a hazard
    if (!this.dead) {
      const before = { ...this.pos };
      const airborneBefore = !this.grounded;
      applySeparation(ctx, this, { pos: this.pos, vel: this.vel, radius: R, height: H }, this.grounded);
      // a squad-mate in a kinematic manoeuvre (hop, face, hang, mantle, drop-out) cannot yield its half: the walker
      // takes the whole correction, so nobody ends inside a pursuer's validated pose
      const kin = manoeuvringIn(ctx);
      if (kin.length && !this.manoeuvring()) {
        const push = { x: 0, y: 0, z: 0 };
        for (const o of kin) {
          if (o === this || !o.alive() || !o.manoeuvring()) continue;
          if (o.pos.y + H <= this.pos.y || o.pos.y >= this.pos.y + H) continue;
          const dx = this.pos.x - o.pos.x;
          const dz = this.pos.z - o.pos.z;
          const d = Math.hypot(dx, dz);
          const depth = 2 * R - d;
          if (depth <= 0 || d < 1e-4) continue;
          push.x += (dx / d) * depth / ctx.dt;
          push.z += (dz / d) * depth / ctx.dt;
        }
        if (push.x !== 0 || push.z !== 0) ctx.physics.moveAndCollide({ pos: this.pos, vel: push, radius: R, height: H }, ctx.dt, { wasGrounded: this.grounded });
        // …and never steps into one this tick: the inward part of its own velocity is removed
        for (const o of kin) {
          if (o === this || !o.alive() || !o.manoeuvring()) continue;
          if (o.pos.y + H <= this.pos.y || o.pos.y >= this.pos.y + H) continue;
          const nx = this.pos.x + this.vel.x * ctx.dt - o.pos.x;
          const nz = this.pos.z + this.vel.z * ctx.dt - o.pos.z;
          const d = Math.hypot(this.pos.x - o.pos.x, this.pos.z - o.pos.z);
          if (Math.hypot(nx, nz) >= 2 * R || d < 1e-4) continue;
          const ux = (this.pos.x - o.pos.x) / d;
          const uz = (this.pos.z - o.pos.z) / d;
          const into = -(this.vel.x * ux + this.vel.z * uz);
          if (into > 0) {
            this.vel.x += ux * into;
            this.vel.z += uz * into;
          }
        }
      }
      // …and an AIRBORNE body (a launched blade) never into a hazard, or over one (its full-footprint fall column), that
      // it was not already in or above — judged against the pose from BEFORE separation (v5.5 / v5.5b; the phantom's
      // fix). Only for a body that was airborne before separation (a grounded one keeps the path below exactly): on a
      // rejection the FULL pre-separation position is restored (x, y AND z — a separation step-up never survives the
      // rollback); the vertical velocity is left alone
      if (airborneBefore && (this.pos.x !== before.x || this.pos.y !== before.y || this.pos.z !== before.z)) {
        const prevBox = bodyBox({ pos: before, radius: R, height: H });
        const prevCol: Box3 = { min: { x: prevBox.min.x, y: footprintGround(ctx.physics, before), z: prevBox.min.z }, max: prevBox.max };
        const nowBox = bodyBox({ pos: this.pos, radius: R, height: H });
        const nowCol: Box3 = { min: { x: nowBox.min.x, y: footprintGround(ctx.physics, this.pos), z: nowBox.min.z }, max: nowBox.max };
        const bad = ctx.physics.zonesAt(nowCol).some((z) => isHazardKind(z.kind) && !boxesOverlap(z.box, prevCol));
        if (bad) {
          this.pos.x = before.x;
          this.pos.y = before.y;
          this.pos.z = before.z;
        }
      }
      // …nor over the edge of the surface it stands on (a squad-mate pressing it toward a terrace edge)
      const pushedOff = this.grounded && this.pos.y - innerSupport(ctx.physics, this.pos.x, this.pos.z, this.pos.y + 0.3) > TACTICS.defensiveMaxDrop && before.y - innerSupport(ctx.physics, before.x, before.z, before.y + 0.3) <= TACTICS.defensiveMaxDrop;
      if ((this.pos.x !== before.x || this.pos.z !== before.z) && (pushedOff || (!safeFooting(ctx.physics, before, this.pos.x, this.pos.z) && safeFooting(ctx.physics, before, before.x, before.z)))) {
        this.pos.x = before.x;
        this.pos.y = before.y;
        this.pos.z = before.z;
      }
    }
    // final check on every VOLUNTARY move: never step into a hazard or off a deep drop (knockback is involuntary);
    // a DEFENSIVE move (ring, throw band, hold, a pincer heading for its flank) never steps off the surface (S35 / S37)
    // knockback (hurt, stagger: a drop attack's shockwave, a finisher) never carries the body into a hazard either
    // (neither guard vetoes the slide off an un-standable top that the shared helper forced and judged: topExit)
    if (!this.dead && !this.topExit && reacting && (this.vel.x !== 0 || this.vel.z !== 0)) {
      const nx = this.pos.x + this.vel.x * dt;
      const nz = this.pos.z + this.vel.z * dt;
      if (hazardAt(ctx.physics, { x: nx, y: this.pos.y, z: nz }) && !hazardAt(ctx.physics, this.pos)) {
        this.vel.x = 0;
        this.vel.z = 0;
      }
    }
    if (!this.dead && !this.topExit && !reacting && (this.vel.x !== 0 || this.vel.z !== 0)) {
      const nx = this.pos.x + this.vel.x * dt;
      const nz = this.pos.z + this.vel.z * dt;
      const defensive = this.grounded && (this.role === 'ring' || this.role === 'throw' || this.role === 'hold' || this.pincerSpot);
      const offEdge = defensive && this.pos.y - innerSupport(ctx.physics, nx, nz, this.pos.y + MOVE.stepHeight + 0.05) > TACTICS.defensiveMaxDrop && this.pos.y - innerSupport(ctx.physics, this.pos.x, this.pos.z, this.pos.y + 0.3) <= TACTICS.defensiveMaxDrop;
      if (offEdge || (!safeFooting(ctx.physics, this.pos, nx, nz) && safeFooting(ctx.physics, this.pos, this.pos.x, this.pos.z))) {
        this.vel.x = 0;
        this.vel.z = 0;
        this.lungeLeft = 0;
      }
    }
    // close orbit (S30): an alert ninja that hears the player within closeTurnRange of the last known position turns
    // faster, so a player circling it cannot stay outside its cone; cone, wind-up and lunge are unchanged
    const close = this.aware === 'alert' && this.heard && !!this.lastKnown && distXZ(this.pos, this.lastKnown) <= NINJA_AI.closeTurnRange;
    if (!this.dead && !reacting) this.yaw = wrapAngle(dampAngle(this.yaw, this.wantYaw, close ? NINJA_AI.closeTurnGain : NINJA.turnRate, dt));
    // semi-implicit Euler: gravity into velocity first, then move
    this.vel.y = applyGravity(this.vel.y, dt);
    // FORCED displacements (a hop-back, a lunge, knockback) are validated as RESOLVED before they are committed (v4.1 B1):
    // the axis that would carry the body into a hazard / over its drop limit is dropped; the post-gravity vel.y is
    // kept (an airborne body still falls); a refused direction is reported to steering as a blocking contact
    if (!this.dead && !this.topExit && (this.forceVel !== null || reacting || this.action === 'launched') && (this.vel.x !== 0 || this.vel.z !== 0)) {
      // drop limits relative to the support the move BEGAN on: the hop-back defensiveMaxDrop; heavy knockback (stagger /
      // hurt) Infinity — off any ledge onto ground, never into a hazard. The LUNGE's 1.5 m limit is enforced below,
      // after the engine has resolved the step (no sampling here: Infinity, hazards still per zone)
      const limit = this.action === 'backstep' || this.action === 'starRoll' ? TACTICS.defensiveMaxDrop : Infinity;
      const support0 = this.action === 'backstep' ? this.backstepSupport : this.starRoll !== null ? this.starRoll.support : groundTopY(ctx.physics, this.pos.x, this.pos.z, this.pos.y + MOVE.stepHeight + 0.05);
      const r = this.resolvedMove(ctx, this.vel.x * dt, this.vel.z * dt, limit, support0, this.vel.y);
      this.noteRefused(this.vel.x, this.vel.z, r ? r.dx : 0, r ? r.dz : 0);
      this.vel.x = r ? r.dx / dt : 0;
      this.vel.z = r ? r.dz / dt : 0;
      if (!r) this.lungeLeft = 0;
    }
    const body: Body = { pos: this.pos, vel: this.vel, radius: R, height: H };
    const was = this.grounded;
    // the LUNGE's drop limit (v4.3 ruling, part 5): on EVERY strike / recovery frame — grounded before or not — a step
    // the engine resolves to an UNSUPPORTED pose is tested against the lunge's ORIGINAL take-off support: if the ground
    // under the whole resolved footprint is more than TACTICS.pushMaxDrop below it (or there is none, or a hazard the
    // body was not in lies in that column), the HORIZONTAL component is rejected and the step RESOLVED AGAIN without it
    // — gravity, the resulting Y and the ground contact come from that second resolution (never a stale grounded
    // flag). A step that stays grounded (continuous stair descent) is never tested.
    const lunging = !this.dead && (this.action === 'strike' || this.action === 'recover');
    const launchPrev = !this.dead && this.action === 'launched' ? { ...this.pos } : null;
    const before = lunging ? { x: this.pos.x, y: this.pos.y, z: this.pos.z, vy: this.vel.y } : null;
    let c = ctx.physics.moveAndCollide(body, dt, { wasGrounded: was, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
    this.grounded = c.grounded;
    if (before && !c.grounded && (Math.abs(this.pos.x - before.x) > 1e-9 || Math.abs(this.pos.z - before.z) > 1e-9)) {
      const g = footprintGround(ctx.physics, this.pos);
      const col: Box3 = { min: { x: this.pos.x - R, y: g, z: this.pos.z - R }, max: { x: this.pos.x + R, y: this.pos.y + H, z: this.pos.z + R } };
      const hazard = Number.isFinite(g) && ctx.physics.zonesAt(col).some((z) => isHazardKind(z.kind) && !boxesOverlap(z.box, bodyBox({ pos: before, radius: R, height: H })));
      if (!Number.isFinite(g) || this.lungeSupport - g > TACTICS.pushMaxDrop || hazard) {
        this.pos.x = before.x;
        this.pos.y = before.y;
        this.pos.z = before.z;
        this.vel.x = 0;
        this.vel.z = 0;
        this.vel.y = before.vy;
        c = ctx.physics.moveAndCollide(body, dt, { wasGrounded: was, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
        this.grounded = c.grounded;
        this.lungeLeft = 0;
        this.noteRefused(this.lungeDir.x, this.lungeDir.z, 0, 0);
      }
    }
    // LAUNCHED: the airborne body is checked on EVERY resolved step — pure vertical motion included (a straight-up
    // launch under a kill volume): a step that enters a hazard zone the body was not in is undone and resolved again
    // without its rise (and without horizontal drift)
    if (!this.dead && this.action === 'launched' && launchPrev && !this.launchGuardOff) {
      const prevBox = bodyBox({ pos: launchPrev, radius: R, height: H });
      const entered = ctx.physics.zonesAt(this.bounds()).some((z) => isHazardKind(z.kind) && !boxesOverlap(z.box, prevBox));
      if (entered) {
        this.pos.x = launchPrev.x;
        this.pos.y = launchPrev.y;
        this.pos.z = launchPrev.z;
        this.vel.x = 0;
        this.vel.z = 0;
        this.vel.y = Math.min(0, this.vel.y);
        c = ctx.physics.moveAndCollide(body, dt, { wasGrounded: was, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
        this.grounded = c.grounded;
        if (ctx.physics.zonesAt(this.bounds()).some((z) => isHazardKind(z.kind) && !boxesOverlap(z.box, prevBox))) {
          // falling straight into it (no way round): hold the pose this step — but never for long (v5.2 ruling): after
          // LAUNCH_HOLD_MAX the guard is RELEASED for this launch and it falls wherever physics takes it (a kill volume
          // kills, deep water is the ordinary enemy-in-water rule). Only vanished geometry / an appearing hazard gets it
          // here — not the launcher's doing. No teleport of any kind.
          this.pos.x = launchPrev.x;
          this.pos.y = launchPrev.y;
          this.pos.z = launchPrev.z;
          this.vel.y = 0;
          this.launchHeld += dt;
          if (this.launchHeld > LAUNCH_HOLD_MAX) this.launchGuardOff = true;
        }
      }
    }
    // NOTREE: a tree trunk's (or a ward's) TOP is not support for any body — the shared rule (the player's motor has the
    // same): a blade that comes to rest on one — a launch, a knock, a fall — is not grounded there and slides off by a
    // clear exit with safe footing (no wall, hazard or drop deeper than its steering takes)
    // (the options object is built only on such a top: a blade on ordinary ground allocates nothing here)
    if (!this.pinnedOnWall && (c.capStop || (c.grounded && isUnstandableTop(c.groundSolid))) && offTrunkTop(c, body, ctx, { maxDrop: STEER.maxDrop, yaw: this.yaw, home: this.spawnPos, shut: this.steer.closed })) {
      this.grounded = false;
      this.topExit = true;
    } else if (this.grounded) this.topExit = false; // (stood on real ground: its own guards apply again)
    // a refused forced step is a blocking contact for steering (nothing freezes at an edge waiting for it)
    if (this.refusedDir) {
      this.steer.observeWalls([...c.walls, { normal: { x: -this.refusedDir.x, y: 0, z: -this.refusedDir.z }, solid: null }]);
      this.refusedDir = null;
    } else this.steer.observeWalls(c.walls);
    if (this.dead) return;
    this.surface = c.groundSolid ? c.groundSolid.material : ctx.physics.inZone(this.bounds(), 'grass') ? 'grass' : ctx.physics.waterAt(this.pos.x, this.pos.z) ? 'water' : 'terrain';
    if (!this.ledDrop && this.grounded && !was && c.impact.y < -2) ctx.events.emit('land', { id: this.id, pos: { ...this.pos }, impact: -c.impact.y });
    const speed = Math.hypot(this.vel.x, this.vel.z);
    if (this.grounded && speed > 0.5) {
      this.footT += dt;
      const run = speed > NINJA.investigateSpeed + 0.5;
      if (this.footT >= (run ? NINJA_AI.footstepRun : NINJA_AI.footstepWalk)) {
        this.footT = 0;
        ctx.events.emit('footstep', { id: this.id, pos: { ...this.pos }, run, surface: this.surface });
      }
    } else this.footT = 0;
    // knocked out of the world: the ninja is lost (no shout)
    if (ctx.physics.inZone(this.bounds(), 'killVolume') || this.pos.y < ctx.level.bounds.min.y + 2) {
      this.health.damage(this.health.hp);
      this.dead = true;
      this.stopListening();
      this.shoutIn = null;
      this.clearStars();
      this.interruptAction();
    }
  }

  // ---------------------------------------------------------------- view
  private progress(): number {
    switch (this.action) {
      case 'windup':
        return clamp(this.actionT / this.slashTell, 0, 1);
      case 'strike':
        return clamp(this.actionT / Math.max(NINJA.slashLungeTime, NINJA.slashActive), 0, 1);
      case 'recover':
        return clamp(this.actionT / NINJA.slashRecover, 0, 1);
      case 'throwWindup':
        return clamp(this.actionT / this.throwTell, 0, 1);
      case 'throwRelease':
        return clamp(this.actionT / NINJA.throwRelease, 0, 1);
      case 'hurt':
        return clamp(this.actionT / NINJA.hurtTime, 0, 1);
      case 'stagger':
        return clamp(this.actionT / NINJA.staggerTime, 0, 1);
      case 'backstep':
        return clamp(this.actionT / TACTICS.backstepTime, 0, 1);
      case 'starRoll':
        return clamp(this.actionT / TACTICS.starRollTime, 0, 1);
      case 'starParry':
        return clamp(this.actionT / TACTICS.starParryTime, 0, 1);
      case 'down':
        return clamp(this.actionT / KNOCKDOWN.down, 0, 1);
      case 'getUp':
        return clamp(this.actionT / this.getUpTime, 0, 1);
      case 'launched':
        return 0; // airborne: animTime
      case 'mantle':
        return clamp(this.actionT / CLIMB.mantleTime, 0, 1);
      case 'climb':
      case 'climbJump':
      case 'fall':
        return 0; // looping / airborne: animTime
      case 'hop':
        return clamp(this.actionT / PURSUIT.hopTime, 0, 1);
      case 'hang':
        return clamp(this.actionT / PURSUIT.hangTime, 0, 1);
      case 'kick':
        return clamp(this.actionT / PURSUIT.kickTime, 0, 1);
      case 'dropOut':
        return clamp(this.actionT / PURSUIT.dropOutTime, 0, 1);
      default:
        return this.flourish > 0 ? 1 - this.flourish / NINJA_AI.alertFlourish : 0;
    }
  }

  private currentAnim(): AnimState {
    if (this.dead) return this.finished && this.deadTime < REWARD.finisher.duration ? FINISHED_ANIM : this.assassinated ? 'assassinated' : 'dead';
    if (this.lurking) return 'crouch';
    if (this.riseFrames > 0) return 'standUp';
    switch (this.action) {
      case 'hurt':
        return 'hurt';
      case 'stagger':
        return 'stagger';
      case 'backstep':
      case 'starRoll':
        return 'dodge';
      case 'starParry':
        return 'recoil'; // (the blade thrown back by what it met, then up again: characters/pose.ts `bounce`)
      case 'windup':
      case 'throwWindup':
        return 'windup'; // the telegraph of a slash or a throw (enemyTelegraph.kind tells which)
      case 'strike':
        return 'attack';
      case 'recover':
        return 'recover';
      case 'throwRelease':
        return 'throw';
      case 'climbJump':
      case 'hop':
        return 'jump';
      case 'hang':
        return 'ledgeHang';
      case 'kick':
        return 'wallJump';
      case 'dropOut':
      case 'fall':
        return 'fall';
      case 'climb':
        return 'climb';
      case 'mantle':
        return 'mantle';
      case 'standUp':
        return 'standUp';
      case 'down':
        return 'knockdown';
      case 'getUp':
        return 'getUp';
      case 'launched':
        return 'launched';
      case 'none':
        break;
    }
    if (this.seated) return 'sit';
    if (this.flourish > 0) return 'alerted';
    if (!this.grounded) return this.vel.y > 0 ? 'jump' : 'fall';
    const speed = Math.hypot(this.vel.x, this.vel.z);
    if (speed > NINJA.investigateSpeed + 0.5) return 'run';
    if (speed > 0.3) return 'walk';
    if (this.aware === 'suspicious' || this.aware === 'searching') return 'suspicious';
    return 'idle';
  }

  private updateAnim(dt: number): void {
    const a = this.currentAnim();
    if (a !== this.anim) {
      this.anim = a;
      this.animTime = 0;
    } else this.animTime += dt;
  }

  view(): CharacterView {
    // Training is a picture of an idle sentry, never an action. A shout after his update ends it in this very step.
    const drill = this.drills && this.anim === 'idle' && this.aware === 'unaware' && this.grounded
      && distXZ(this.pos, this.post) <= 0.4 && Math.abs(angleDiff(this.yaw, this.postYaw)) < 0.2;
    const v: CharacterView = {
      id: this.id,
      kind: 'ninja',
      pos: { ...this.pos },
      vel: { ...this.vel },
      yaw: this.yaw,
      anim: drill ? 'drill' : this.anim,
      // update, canSleep and sleepsOn all give the squad this step, even when no member updates.
      animTime: drill ? (this.squad?.lastContext as SimContext | null)?.time ?? Math.max(0, this.lastUpdateAt) : this.animTime,
      animProgress: this.dead ? clamp(this.deadTime / NINJA.corpseTime, 0, 1) : this.progress(),
      comboIndex: 0,
      charge: 0,
      grounded: this.grounded,
      wallNormal: this.action === 'kick' && this.link?.kicks ? { ...this.link.kicks[Math.min(this.kickIdx, this.link.kicks.length - 1)].normal } : this.climbing() && this.climb ? { ...this.climb.normal } : null,
      climbDir: this.action === 'climb' ? { x: 0, y: 1 } : null,
      height: H,
      hp: this.health.hp,
      maxHp: this.health.max,
      invulnerable: false,
      hitFlash: this.health.flash01,
      awareness: this.aware,
      hidden: false,
      aim: this.anim === 'throw' && this.aim ? { ...this.aim } : null,
      targetId: this.aware === 'alert' && !this.dead ? this.playerId : null,
    };
    // (set, not spread: the same key in the same place, without a throwaway object per view)
    if (this.action === 'windup') v.telegraph = 'slash';
    else if (this.action === 'throwWindup') v.telegraph = 'throw';
    if (v.telegraph && this.squad?.turn?.beganUnseen(this.id)) v.signHidden = true;
    // COMMIT CUE (`CharacterView.telegraphCommitted`): true exactly while a light hit would no longer interrupt the
    // slash wind-up (renderers key the "now unstoppable" flash on it)
    v.telegraphCommitted = this.commitCue();
    // E-FINISH (CharacterView.finishable / wounded, contract addition pending): typed through a cast until it lands
    const fv = v as CharacterView & { finishable?: boolean; wounded?: boolean };
    fv.finishable = this.finishable();
    fv.wounded = this.wounded();
    // (also his first move, after the star that landed: `n` is then as it was. `t` is the move's own, so a star that finds him rolling does not start it anew)
    if (this.evadingStar()) v.starEvade = { n: this.starGuard.n, kind: this.starRoll !== null ? 'roll' : 'parry', fromYaw: this.starFrom, t: this.progress() };
    else if (this.starGuard.last !== null) {
      const starEvade = starEvadeView(this.starGuard, this.lastUpdateAt);
      if (starEvade) v.starEvade = starEvade;
    }
    return v;
  }
  /**
   * E-FINISH: may the player's FINISHER execute it now? Fodder, while it is open: STAGGERED (a heavy hit, a landing
   * after a knock-off), KNOCKED DOWN (down and getting up) or LAUNCHED (in the air and its landing get-up). Escorts too.
   * Never dead, never while lying in wait or rising from an ambush.
   */
  finishable(): boolean {
    if (this.dead || this.inAmbush()) return false;
    return this.action === 'stagger' || this.action === 'down' || this.action === 'getUp' || this.action === 'launched';
  }
  /** E-FINISH.1: is a 'finisher' hit lethal here (the rule every class shares)? */
  private finisherLethal(hit: HitInfo, ctx: SimContext): boolean {
    const pl = ctx.player;
    if (!pl || !pl.alive() || hit.attackerId === undefined || hit.attackerId !== pl.id) return false;
    if (this.finishable()) return true;
    return (hit as { finisherTier3?: boolean }).finisherTier3 === true && this.wounded();
  }
  /** E-FINISH: at or below REWARD.streak.tier3FinishHpFrac of its health (finishable at streak tier 3, staggered or not). */
  wounded(): boolean {
    return !this.dead && !this.inAmbush() && this.health.hp <= this.health.max * REWARD.streak.tier3FinishHpFrac;
  }

  /** The commit cue: a slash wind-up that a light hit will not interrupt (past commitFrac, or inside flinch immunity). */
  commitCue(): boolean {
    // S48: "a light hit will NOT interrupt this attack", whatever the reason — committed strike or flinch immunity
    return !this.dead && this.action === 'windup' && (this.flinchImmunity > 0 || (TACTICS.committed && this.committedWindup()));
  }

  /** Corpse has been on the ground for NINJA.corpseTime (the game may stop drawing it). */
  corpseExpired(): boolean {
    return this.dead && this.deadTime >= NINJA.corpseTime;
  }
}

/** EnemyFactory for red ninjas. Actor id = spawn.id. */
export const createNinja = (spawn: EnemySpawn, level: Level, deps: EnemyDeps): NinjaActor => new NinjaActor(spawn, deps, level);

/**
 * E-SLEEP, decided once from the level: a blade that is never put to sleep — a member of a boss's group (an escort),
 * one posted in a boss arena (a fort courtyard), or an ambusher whose trigger the player could fire from farther than
 * SLEEP.ambushReach of it (its trigger must be evaluated every step whenever the player could reach it).
 */
function neverSleeps(spawn: EnemySpawn, level: Level | undefined): boolean {
  if (spawn.ambush && distXZ(spawn.pos, spawn.ambush.at) + spawn.ambush.radius > SLEEP.ambushReach) return true;
  if (!level) return false;
  for (const e of level.spawns.enemies) if ((e.boss || e.kind === 'shogun') && e.groupId === spawn.groupId) return true;
  for (const f of level.forts ?? []) {
    const c = f.courtyard;
    const m = SLEEP.arenaMargin;
    if (spawn.pos.x >= c.min.x - m && spawn.pos.x <= c.max.x + m && spawn.pos.z >= c.min.z - m && spawn.pos.z <= c.max.z + m && spawn.pos.y >= c.min.y - m && spawn.pos.y <= c.max.y + m) return true;
  }
  return false;
}

export const isNinja = (a: Actor): a is NinjaActor => a instanceof NinjaActor;
/** Squad members are Actors in practice (blades, archers, phantoms, heavies); the narrow SquadMember type lacks faction. */
const isActorLike = (m: SquadMember): m is SquadMember & Actor => 'faction' in m && 'bounds' in m;

/** Yaw a ninja is facing, as a forward vector (debug draw helper). */
export const ninjaForward = (n: NinjaActor): Vec3 => forwardFromYaw(n.yaw);
