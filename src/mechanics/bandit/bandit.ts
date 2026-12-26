// The BANDIT grunt (ninja class 'bandit'): a loud cleaver brawler — deliberately simpler and sloppier than a blade.
//
//   unaware (post / patrol / SITTING at a camp) ─sight meter / noise→ suspicious (turn, walk to it, look) ─meter full→
//   alert (shout to the squad after NINJA.shoutDelay) → chase at BANDIT.chaseSpeed → SWING:
//     'windup' (telegraph 'slash', BANDIT.swing.telegraph, shuffling in) → 'attack' (wide wedge, active) → 'recover'
//   Every swing is admitted by the squad first: a slash slot clear of every squad-mate's landing (TACTICS.slashSpacing),
//   then a melee token, and at most BANDIT.maxWindups bandit wind-ups per squad at once.
//   lost sight → searching → unaware (walks back to its post, sits down again if it rests).
// Reactions: it FLINCHES on a hit (the wind-up is interrupted, the slot and the token go back) — but after a flinch it is
// immune to light hits for BANDIT.flinchImmunity (they still damage), and past BANDIT.commitFrac of its tell a light
// hit no longer stops the swing (it trades; view().telegraphCommitted); a heavy hit or a push always staggers it; knockback (the sprint attack's push) carries it, never into a hazard or off a drop;
// the slide attack's leg cut (HitKind 'legSweep') KNOCKS IT DOWN (shared KNOCKDOWN). No shurikens, no ring, no climbing.
// It senses only through shared/perception and acts only on PERCEIVED positions; it hits only through deliverHit.
import type { Actor, AnimState, Awareness, CharacterView, EnemySpawn, HitInfo, Level, SimContext, Solid } from '../../core/contract';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { angleDiff, boxContains, boxesOverlap, clamp, dist3, distXZ, forwardFromYaw, Rng, wrapAngle } from '../../core/math';
import { bodyBox, type Body, type PhysicsWorld, type WallContact } from '../../core/physics';
import { groundTopY } from '../enemies/steer';
import { drillOrder } from '../enemies/drillYard';
import { keepOnSide } from '../enemies/edge';
import { FODDER_HP } from '../enemies/ninja';
import { JUMP_CLEARANCE, NinjaActor, Squad, squadFor, STEER, Steering, type SteerResult } from '../enemies';
import { gentlePlanner, GRID, GroundPlanner, isPartial, PENDING, warmUpSearch } from './groundPath';
import { battleOf, closedGround, edgeBetween, heldGround, inArena, keepsToEdge, nearestInArena, ownGround, standsBy, wrongSide } from '../shared/battle';
import { deliverHit, EVADED, Health, makeHit, NO_HIT, type HitResultEx, type MechanicsHitInfo, isThrownHit } from '../shared/damage';
import { classVariance, hasCorpse, isEnemyActor, type AlertReason, type EnemyActor, type EnemyDeps } from '../shared/enemy';
import { boxInWedge, clearPath, facingWedge, HitOnce, hostileTo, swipePlaneNormal, targetsInWedge, type Wedge } from '../shared/hitbox';
import { applyGravity, arriveOnCap, isUnstandableTop, offTrunkTop, placeOnGround, supportOnCap } from '../shared/kinematics';
import { assassinationOpening, investigatingAssassination, inRearArc, isMajorEnemy, REAR_STARTLE, canSee, detectionRate, isPhased, isUnawareForAssassination, sensesWaiting, springsWaiting, stealthOf, walkerSpeed, type Sighting, type SpringCause } from '../shared/perception';
import { denseDepth, denseSpeed } from '../shared/growth';
import { applySeparation } from '../shared/separation';
import { clearStarGuard, makeStarGuard, starEvadeView, underStarRule, type StarEvasion, type StarGuard, type StarThrow } from '../shared/starGuard';
import { yawToward } from '../shared/targeting';
import { hitCameFrom, isFarThrow, UnseenThrow } from '../shared/unseenThrow';
import { newWayAsker, wayOnFoot, type WayPlanner } from '../shared/wayOnFoot';
import { BANDIT, BANDIT_KING, KNOCKDOWN, MOVE, NINJA, REWARD, STEALTH } from '../shared/tuning';
import { HOLD, type HoldMember } from '../enemies/squad';
import { bodyNearby, memberAtRest } from '../shared/rest';
import { LastLook } from '../shared/lastLook';
import { ANIM_GET_UP, ANIM_KNOCKDOWN, admitId, clearContact, duplicateFound, KING_OF_SQUAD, searchSpot, type SquadKing, purgeStale, releaseId, BoundsMemo, GONE_BOX, contactAllowed, hazardFor, isLegSweep, noteContact, standable, supportedAt, VAULT_LIFT, vaultArcClear, vaultPoint, waterAtNear } from './common';
import { wadeSpeed } from './water';

export const R = BODY_SIZE.ninja.radius;
/** A mid-vault retarget's alternate touchdown lies within this (m, horizontal) / VAULT_ALT_DY (m) of the original. */
export const VAULT_ALT_RADIUS = 1.5;
export const VAULT_ALT_DY = 0.4;
/** A retarget's glide is never shorter than this (s). */
export const VAULT_MIN_ARC = 0.2;
/** The touchdown's occupancy is watched over the vault's last this-many seconds (steps are always validated). */
export const VAULT_TOUCHDOWN_WATCH = 0.25;
export const H = BODY_SIZE.ninja.height;
const CHEST = 1.15;

/** Bandit behaviour timings / distances not in the shared table. */
/** Ambush groups (by squad) that have sprung: once per group. */
/** The finisher HitKind and the victim's 'finished' anim (contract additions pending: typed through casts until then). */
const FINISHER_KIND = 'finisher';
const FINISHED_ANIM = 'finished' as AnimState;
/** A sprung ambush, per squad: the GENERATION that sprang (the member objects), so a late clean-up of an old instance
 *  never clears a fresh group's mark (K-RESUME.1). */
const sprungGroups = new WeakMap<object, Set<object>>();
/** A re-armed ambush (the player died): its trigger springs only after the player has been OUTSIDE it once — a resume
 *  pose inside the trigger is not an entry (K-RESUME.1). */
const needExitGroups = new WeakSet<object>();
/** Clear the group's ambush mark — only if `who` belongs to the generation that sprang it. */
function clearSprung(sq: object, who: object): boolean {
  if (!sprungGroups.get(sq)?.has(who)) return false;
  sprungGroups.delete(sq);
  return true;
}

export const BANDIT_AI = {
  // --- the AMBUSH (K8) ---
  ambushFound: 2, // m (XZ): the player this close to a hidden ambusher has FOUND it (it stays passive: the opening)
  ambushFoundKeep: 3, // m (XZ): …while he stays this close
  sleepTriggerReach: 55, // m (K-SLEEP): an ambusher whose trigger reaches farther than this from its hide never sleeps
  ambushBand: 3, // m: the vertical band of the trigger and of discovery (a route above or below springs nothing)
  ambushRise: 0.6, // s: the tell — it rises out of the bamboo (rustle, 'standUp') before it moves
  ambushNoStrike: 0.8, // s after the spring before its first strike may land
  alertFlourish: 0.4, // s 'alerted' (rooted) on going alert
  suspiciousPause: 0.6,
  lookSweep: 1.1,
  lookSweepDeg: 60,
  visionRangeAlert: 24,
  visionHalfAngleDeg: 50,
  visionUpDeg: 30,
  alertUpDeg: 45,
  eyeHeight: 1.55,
  // RESTING (EnemySpawn.rest 'sit'): relaxed senses, a slow stand-up (BANDIT.sitStandUp: the punish window)
  sitVisionMul: 0.6,
  sitHalfAngleDeg: 40,
  sitHearingMul: 0.7,
  sitStandAfter: 1.0, // s of continued suspicion before a seated bandit stands up to look
  seatedHeight: 1.15, // m: hit box while seated / in the first half of the stand-up
  // combat
  // m (centre to centre): starts its wind-up this close — unchanged: the wind-up's shuffle (windupShuffle to
  // shuffleStop) carries it inside the blade's reach before the strike; starting closer crowded the player (the King's
  // fight: decent 13 / 20, skilled 16 / 20 at 1.75 m vs 15 / 20 and 20 / 20 at 2.0 m, B-REACH bench)
  swingStart: 2.0,
  swingDy: 1.0, // m: max |Δy| of the feet for a swing
  swingConeDeg: 70, // the player within this of its facing
  engageDistance: 1.5, // m it walks in to while it has (or may take) a token
  windupShuffle: 1.6, // m/s it keeps walking in during the wind-up (stops at shuffleStop)
  shuffleStop: 1.3,
  windupTurnRate: 5, // rad/s tracking during the wind-up; locked while active
  turnRate: 9,
  rearm: 0.6, // s after its strike before it may take a melee token again
  shieldGap: 0.75, // m between bodies, a lieutenant's men in line behind him
  coverRadius: 4.5, // m they look for something solid to stand behind, a few straight steps away (a walk round it in the open costs more than it saves)
  coverOff: 4, // m from the player in plan: the foot of his perch is no cover, one step to its edge and he sees them
  overhead: 1.6, // m the player's feet above its own beyond which it cannot reach (it waits below)
  // A PLAYER WHO HANGS from an edge (hangsNow)
  dangleAfter: 0.3, // s he has hung before it counts: a passing grab in the middle of a climb changes nothing
  dangleSlack: 0.02, // m over `overhead` that still is `overhead`: feet rest a hair above what they stand on
  // A LEDGE HIS WAY UP DOES NOT LEAD OFF (stepsDown)
  ledgeTries: 2, // ways up from one floor that have failed, before…
  ledgeDrop: 2.7, // …he may step down this far, m, however far off the player is
  // A WAY ON FOOT to a player above its reach (takeWayUp)
  wayGiveUp: 1.5, // s without headway along the route: it gives the way up…
  wayBlocked: 0.3, // s without headway on the last metre of a way up: he strikes from where he stands
  wayPushed: 2, // s after a blow that carried it: off its way by that, it asks again and does not count it
  wayQueue: 8, // s it waits for a mate who stands in its way there, before that counts as no headway
  wayReplan: 3, // s it stands and waits for a new way after a gate has closed the old one
  wayMoved: 3, // m …until the player has moved this far from where he stood (a route is asked anew after as much)
  wayHeadway: 0.25, // m the rest of the route must shrink by to count as headway
  wayAgain: 2, // times it asks afresh after it was shoved or fell off its route, before it gives up
  // THE WAY HOME (goHome), when the straight walk to its post has given up
  homeAgain: 6, // s from one answer of its planner to its next question; with no way at all it stands that long, then tries again
  homeShun: 30, // s a leg of the grid's route that its own legs do not take is left out of its next questions
  homeRim: 3, // s along an edge without coming nearer: the straight walk has given up (round an open rim it would pace for ever)
  homeStall: 8, // s without coming nearer at all, edge or no edge: the same
  homeInset: 0.2, // m in from the edge of the step that holds it up: where it first steps to, its middle over nothing
  maxDrop: 1.5, // m: it is never pushed (nor shuffles, nor patrols) off a deeper drop; a move it CHOOSES: comeDownLimit
  comeDownNear: 3.5, // m (XZ): a player this near but too far below to swing at — it steps off beside him
  comeDownReach: 12, // m (XZ): a drop it cannot climb back only with him this near; how far it looks for an edge to step off
  ledgeAfter: 0.5, // s standing above him before it counts as on a ledge
  hitRevealRange: 4,
  // UNSEEN THROW, two switches (each half is measured alone):
  throwTellsWhere: true as boolean, // a thrown hit tells him the place it was thrown from (off: the place he was struck at)
  unseenCap: true as boolean, // hits thrown from beyond visionRangeAlert cost him at most UNSEEN_THROW.cap until he sees the player
  respawnJump: 6,
  wayRetry: 4, // s after which it asks again for a way up to a roof it has given up
  // (a blow from the steps begins a riser lower and half a metre farther off than on the ground: the player's sword reaches that far down, and
  // it shuffles in through the tell; begun later, it came after his)
  stairDy: 1.3,
  stairStart: 2.5,
  stairNext: 4, // s from one such blow to the next: in between it climbs
  hangs: 0.3, // s at rest on a solid, alert, before it looks whether its middle is past the edge
  hurledDrop: 40, // m: over the rim of a roof marked throwOff, by a heavy blow or a rush
  pushFriction: 20, // m/s² while knocked back (≈ 2 m of travel from a 9 m/s push)
  // --- G2 balance (review of 27c20c5: "aimed mash is nearly free"): hp, flinchImmunity, commitFrac, pushFlinch,
  // spreadDeg and holdDistance are in shared BANDIT now ---
  retaliate: true, // a flinch that ends with the player in reach: its next swing may start at once (no cooldown / re-arm wait)
  // --- S4: stuck detection while chasing ---
  stuckTime: 1.5, // s without closing 0.5 m on the player (not attacking) → try another approach side
  stuckProgress: 0.5,
  detourTime: 1.5, // s spent on one detour
  detourTries: 3, // then it holds at range and taunts
  holdRange: 4.5, // m it holds at after giving up
  holdTime: 4, // s it holds before trying again (or as soon as the player moves holdMoved m)
  holdMoved: 3,
  bodySightRange: 12,
  bodyFoundRange: 2,
  patrolPause: 1.5,
  footstep: 0.3,
  fleeMax: 10, // s a fleeing henchman runs before it leaves anyway
  rejectMemory: 0.5, // s a refused move direction stays a blocking contact for the steerer
  edgeFlipAfter: 1.0, // s following an edge on one side without moving → the other side (once), then give up
  // LETS GO (EnemySpawn.letGo)
  letGoAfter: 1, // s without a break, too far from his post and the player too far from him: he goes home
  letGoHit: 4, // s after a hit from the player in which he does not
  cutOffNear: 8, // m round the place where he found no way home: cut off still
  // STARS (shared/starGuard.ts): the ORDINARY bandits have taken the rule (the user has tried it: "Feels right, carry on"); the lieutenant has it anyway
  starRule: true as boolean,
  // …a Bandit King's men too? NO, BY THE LEAD'S BAR: with it a decent player who throws won 64 of 120 instead of 73 (at most 6 fewer; 160 fights on the journey's fort, 91bf5312). In his
  // fort they take stars as they did when the user approved his fight
  starRuleKingsMen: false as boolean,
  // …and his ways of evading one
  duckTime: 0.35, // s, thrown from afar: he ducks and comes on
  slipTime: 0.3, // s, thrown from near by: he slips it where he stands…
  slipSpeed: 1, // m/s across its line (0.3 m in all)…
  slipRoom: 0.35, // m of footing that takes
  // A BATTLE (Level.battles)
  ringMin: 8, // m from the player: without a place near him he holds between this…
  ringMax: 12, // …and this
  walkInNear: 0.6, // m: walking in (walkIn) he is there…
  walkInStuck: 1.5, // s without getting nearer, and he stops where he is…
  walkInMax: 8, // …as after this long
} as const;

/** For the tests only. `news` false: news of where the player stands now has no time, as before. `hang` false: the rules for a player who hangs, and for a ledge no way up leads off, are off, and all is as it was. `past` false: on a raised walk he minds
 *  the nearest mate before him only (besideMates), and all is as it was without pastMates. `edge` false: with his middle over an edge every direction is refused (overEdge). */
export const BANDIT_TEST = { hang: true, news: true, past: true, edge: true };

/** He hangs from an edge, or moves along it by his hands. (Not one who climbs, pulls himself over or runs along a wall.) */
const HANGS: ReadonlySet<AnimState> = new Set<AnimState>(['ledgeHang', 'shimmy']);
/** Since when a player has hung (null: he does not), as of the step `at`: looked at once a step, however many bandits ask. */
const hangClock = new WeakMap<Actor, { at: number; since: number | null }>();
/** Has the player hung for dangleAfter s? Read from what he shows (view()), as the battle's own rule reads it. */
function hangsNow(ctx: SimContext): boolean {
  const p = ctx.player;
  if (!BANDIT_TEST.hang || !p?.alive()) return false;
  let h = hangClock.get(p);
  if (!h || h.at !== ctx.time) {
    const v = p.view();
    const on = !v.grounded && HANGS.has(v.motorAnim ?? v.anim);
    // (nobody looked in the step before this one: the time starts over)
    const kept = h && ctx.time > h.at && ctx.time - h.at < 1.5 * FIXED_DT ? h.since : null;
    h = { at: ctx.time, since: on ? (kept ?? ctx.time) : null };
    hangClock.set(p, h);
  }
  return h.since !== null && ctx.time - h.since >= BANDIT_AI.dangleAfter - 1e-9;
}

/** Its swing as the shared table defines it (attackPhase durations). */
const SWING = BANDIT.swing;

type Action = 'none' | 'windup' | 'active' | 'recover' | 'hurt' | 'stagger' | 'down' | 'getUp' | 'standUp' | 'vault';

export interface BanditDebug {
  awareness: Awareness;
  action: Action;
  actionT: number;
  meter: number;
  seated: boolean;
  cooldown: number;
  holdsMelee: boolean;
  knockdownImmunity: number;
  post: Vec3;
  lastKnown: Vec3 | null;
  /** The swing's wedge while winding up / striking (POC draw). */
  wedge: Wedge | null;
  /** Holding at range after failed approaches (S4). */
  holding: boolean;
}

const deg = (d: number) => (d * Math.PI) / 180;

/** Source ranks of a known player position (as the blades' KNOW): at an equal observation time a higher rank wins. */
export const BANDIT_KNOW = { relayed: 0, thrown: 0.5, hit: 1, heard: 2, sight: 3 } as const; // UNSEEN THROW: thrown = the place a throw came from

/** UNSEEN THROW: the answer to a thrown hit past the cap, as the lieutenant's guard answers one it turns (the spark shows). */
const TURNED: Readonly<HitResultEx> = Object.freeze({ applied: false, damage: 0, killed: false, deflected: true });

/** Bandit swings in progress (wind-up or strike) per squad: BANDIT.maxWindups and the spread rule read it. */
const windups = new WeakMap<Squad, Set<number>>();
const windupsOf = (sq: Squad): Set<number> => {
  let s = windups.get(sq);
  if (!s) windups.set(sq, (s = new Set()));
  return s;
};

/** A LIEUTENANT leading a squad (lieutenant.ts sets it): his men take turns with him, one warning at a time, and start none
 *  while he guards, winds up his wide swing or recovers from it. No squad without one is ever in here. */
export interface SquadLeader {
  readonly id: number;
  alive(): boolean;
  holds(): boolean;
  readonly pos: Vec3;
  /** Where the player stands out of their reach, up on a perch — until he is down and has LANDED; else null. While it is
   *  set his men keep out of the throwing line and none of them begins a strike. */
  besieged(): Readonly<Vec3> | null;
  /** Is he after the player now (alive and alert)? */
  fights(): boolean;
}
export const LEADER_OF_SQUAD = new WeakMap<Squad, SquadLeader>();

/** The ground planner in the words of the shared question (wayOnFoot.ts). (1: a route ends on a floor within 1 m of the
 *  goal's height.) `shun`: it leaves out the legs excluded from that planner (excludeLeg). */
const wayPlannerOf = (p: GroundPlanner, shun = false): WayPlanner => ({
  path: (from, to, now) => {
    const r = p.path(from, to, 1, now, shun);
    if (r === PENDING) return 'unknown';
    if (isPartial(r)) return 'unproven';
    return r ?? 'none';
  },
});
/** A point of a way on foot: `tight` where the floor steps up or falls away within a metre of it (a stair, a ledge: walked
 *  exactly), `rest` the length of the route from it to the end. */
interface WayPoint extends Vec3 {
  tight: boolean;
  rest: number;
  /** Not the planner's: put in to go round by a corner (addWayPoint). */
  corner?: true;
}
/** A route it is walking: up to a player above its reach, or home. */
/** The enemies of a world by place, sorted ONCE a step however many ask (a queue of climbers looked through all of them each). They move on within the
 *  step, a tenth of a metre as a rule: `NEAR.reach` has room for that, and whoever asks measures again. One who is SET somewhere else within the
 *  step (off a tree's top, home, a white ninja's vanishing) is missed until the next: a "nobody" that decides something is asked of all (mateAhead). */
const NEAR = { cell: 3, reach: 1.1 + 0.5 } as const; // m
interface Near {
  time: number;
  of: readonly Actor[];
  n: number;
  cells: Map<number, Actor[]>;
}
const nearBy = new WeakMap<PhysicsWorld, Near>();
const nearKey = (i: number, j: number): number => (i + 32768) * 65536 + (j + 32768);
/** Every enemy within `reach` of `p` in plan, and a few beyond, added to `out`. */
function enemiesRound(ctx: SimContext, p: Readonly<Vec3>, reach: number = NEAR.reach, out: Actor[] = []): Actor[] {
  let g = nearBy.get(ctx.physics);
  if (!g || g.time !== ctx.time || g.of !== ctx.actors || g.n !== ctx.actors.length) {
    g = { time: ctx.time, of: ctx.actors, n: ctx.actors.length, cells: new Map() };
    for (const a of ctx.actors) {
      if (!isEnemyActor(a)) continue;
      const k = nearKey(Math.floor(a.pos.x / NEAR.cell), Math.floor(a.pos.z / NEAR.cell));
      const c = g.cells.get(k);
      if (c) c.push(a);
      else g.cells.set(k, [a]);
    }
    nearBy.set(ctx.physics, g);
  }
  for (let i = Math.floor((p.x - reach) / NEAR.cell); i <= Math.floor((p.x + reach) / NEAR.cell); i++)
    for (let j = Math.floor((p.z - reach) / NEAR.cell); j <= Math.floor((p.z + reach) / NEAR.cell); j++) {
      const c = g.cells.get(nearKey(i, j));
      if (c) for (const a of c) out.push(a);
    }
  return out;
}

/** The cells round its own knownFloor looks at: the eight directions, 1 to 4 cells out, then those between them, 2 and 3 out (from a
 *  platform's corner a post may stand in all eight). */
const SEEK_ROUND: readonly (readonly [number, number])[] = (() => {
  const out: [number, number][] = [];
  for (let k = 0; k < 32; k++) {
    const a = ((k % 8) * Math.PI) / 4;
    const m = 1 + Math.floor(k / 8);
    out.push([Math.round(Math.sin(a)) * m, Math.round(Math.cos(a)) * m]);
  }
  for (const m of [2, 3])
    for (let di = -m; di <= m; di++)
      for (let dj = -m; dj <= m; dj++) if (Math.max(Math.abs(di), Math.abs(dj)) === m && di !== 0 && dj !== 0 && Math.abs(di) !== Math.abs(dj)) out.push([di, dj]);
  return out;
})();
/** The player's own heavy strokes: not Fire, not anything thrown. */
const MELEE_THROWS: ReadonlySet<HitInfo['kind']> = new Set<HitInfo['kind']>(['heavy', 'swipe', 'spin', 'drop']);
/** Where overOpenGround looks under a deck: at the place itself, then 1 m to each side (he may stand on the rim, or right over a pillar). */
const UNDER_DECK: readonly (readonly [number, number])[] = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]];
/** WAYS ON A RAISED WALK (deckWay): where he or the player stands on a deck over open ground, and nowhere else. */
const DECK = {
  look: 0.25, // s from one look at whether that is so to the next; the answer is kept
  queries: 12, // ground queries all of this may make in one step of one bandit
  beside: 2.5, // m in plan: that near him, on his height and with nothing between, the way has served…
  besideEvery: 0.1, // …asked this often, s
  gain: 0.5, // m nearer in…
  gainIn: 0.7, // …this long, s, or he makes no headway
  ahead: 3, // m of the straight line to one on his height: a rail or an edge in it, and he asks at once…
  stands: 1.5, // …and stands there for the answer this long at most, s: the line would lead him along the rail, away from the way
  waits: 6, // m from the player, on his height: here one held up by a mate waits his turn; farther off he queues on the way
  queues: 3, // times he has stood a whole wayGiveUp behind a mate before he asks for another way
  again: 1, // s after a way given up behind a mate
  joins: 8, // points of a new way (1.5 m each) he may have walked past while the answer was made…
  joinsOff: 1, // …and this near, m, to the leg he then goes on from
  close: 0.8, // m to a mate ahead: he takes that one's speed
  spread: 8, // ids over which the next questions are spread…
  retry: 0.25, // …s from one to the next after a no
  held: 0.25, // s without…
  heldGain: 0.1, // …coming this much nearer to the way's next point, m: something holds him
  past: 0.5, // m along a wall to its nearer end, at most, and the longest he takes for it, s
  pastGap: 0.05, // m he then stands clear of it
  // MATES WHO STAND BEFORE HIM (caught, pastMates)
  caught: 0.3, // s without headway before several who stand there, and he goes round; until then besideMates alone, as ever…
  caughtOne: 0.5, // …and before one: him he mostly gets past without
  still: 0.2, // m/s: slower than this he stands
  sees: 3.6, // m: so far off a mate may belong to the obstacle that begins within `close` (a walk's whole width)
  room: 0.02, // m left between two bodies that pass
  on: 0.5, // m on, there must be room, and floor
  keeps: 0.3, // s after the last of them was near: the side he took is forgotten
  turns: 1, // s from one change of side to the next…
  turnsLate: 5, // …and after two without headway
  backs: 0.4, // s he may step straight back out of a gap that is none, until he makes headway
  passes: 1.5, // m: beside a point of the way they stand on, and beyond it, he has passed it…
  onPoint: 1.05, // …one of them this near to it, m: he does not get to it (two bodies' halves and the 0.35 m that count as there)
} as const;
/** The directions pastMates tries, from the way's own to straight back in steps of 15 degrees: cosine and sine. */
const TURNS: readonly (readonly [number, number])[] = Array.from({ length: 13 }, (_, k) => [Math.cos((k * Math.PI) / 12), Math.sin((k * Math.PI) / 12)] as const);
/** …those up to here lead round, the last two back. */
const TURNS_ROUND = 10;
// pastMates' scratch, filled anew by each call and read by nobody after it: who is round him, those who stand in the way (the obstacle's own first) and
// how near his middle may come to each, those who walk the same way, the direction it settles on, a body.
const ROUND: Actor[] = [];
const STANDERS: Actor[] = [];
const ROOM: number[] = [];
const WALKERS: Actor[] = [];
const GO = { x: 0, z: 0, v: 0 };
const BODY_AT: Box3 = { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } };

/** A place the ordinary or the higher map (`high`), in its generation `gen`, has said no to, and the map with two floors a place is asked about;
 *  `twoGen`: that one's own generation. */
interface Second {
  at: Vec3;
  high: boolean;
  gen: number;
  twoGen: number;
}
/** Where knownFloor looks next, and what its legs did not get to. */
interface FloorSeek {
  seek: number;
  failed: Vec3[];
}
interface Way {
  /** Where the player stood when it was asked for (the way home: its post). */
  at: Vec3;
  path: WayPoint[];
  /** The point it is walking to. */
  i: number;
  /** s it has waited for a mate in its way since its last headway. */
  queued?: number;
  /** Found on the higher map (GRID.deckHigh). */
  high?: boolean;
  /** The planner's generation it was made in (a gate opened or closed since: void). */
  gen: number;
  /** Found on the map with two floors a place, in this generation of it. `high` and `gen` are then those of the map that had said no: a way
   *  given up is refused in that one's terms. */
  twoGen?: number;
  /** The shortest length left so far, and s since that last shrank. */
  best: number;
  stuck: number;
  /** Something stands in the straight line to this point: its steering takes it there. */
  round: boolean;
  /** On a raised walk (alongWay, `deck`): how often he has stood behind a mate; the point he is held before, the nearest he has come to it and
   *  s since; the point he has already stepped past a corner for, and that step while it lasts. */
  queues?: number;
  heldAt?: number;
  heldD?: number;
  heldT?: number;
  turned?: number;
  past?: { axis: 'x' | 'z'; to: number; until: number } | null;
}

/** The step in which a bandit of this world last put a NEW question to a planner (a way up, or home): one a step. A whole camp loses
 *  the player in the same step, and six first questions at once made that step 3 to 6 ms long. */
const askedAt = new WeakMap<object, number>();
const mayAsk = (ctx: SimContext): boolean => {
  if (askedAt.get(ctx.physics) === ctx.time) return false;
  askedAt.set(ctx.physics, ctx.time);
  return true;
};

/** Who waits to put a question about a raised walk, by world: since when, and when he last said so. */
const askers = new WeakMap<object, Map<object, { id: number; since: number; seen: number }>>();
/** mayAsk for one of several who all want to: whoever has waited longest is first (at the same time: the lowest id). One who has stopped asking
 *  keeps his place for three steps only. */
const mayAskInTurn = (ctx: SimContext, who: object, id: number): boolean => {
  let all = askers.get(ctx.physics);
  if (!all) askers.set(ctx.physics, (all = new Map()));
  let mine = all.get(who);
  if (!mine) all.set(who, (mine = { id, since: ctx.time, seen: ctx.time }));
  mine.seen = ctx.time;
  for (const [k, o] of all) {
    if (ctx.time - o.seen > 3.5 * FIXED_DT) all.delete(k);
    else if (o !== mine && (o.since < mine.since || (o.since === mine.since && o.id < id))) return false;
  }
  if (!mayAsk(ctx)) return false;
  all.delete(who);
  return true;
};

/** ITS WALK HOME (goHome): straight at its post; that has given up, it asks its planner ('ask'); it walks the route; or it
 *  stands and waits until it tries again. */
interface Home {
  stage: 'straight' | 'ask' | 'way' | 'wait';
  way: Way | null;
  /** Nothing under its middle: the place on the step holding it up that it steps in to before it asks. */
  spot: Vec3 | null;
  /** The step in, or the wait, is over at this time. */
  until: number;
  /** No question before this time. */
  next: number;
  /** The straight walk: the nearest it has come to its post, and s it has since followed an edge. */
  near: number;
  rim: number;
  /** …and s since then altogether. */
  stall: number;
  /** Routes turned down since the straight walk gave up (a leg of each breaks its footing rule). */
  tries: number;
  /** It waits because there is NO way (else: its legs gave a way up, or the next question is not due yet). */
  none: boolean;
  /** Asked of the higher map: settled when a question begins. */
  high: boolean;
  /** Asked of the map with two floors a place: that one has said no, and it stands on a deck over open ground. */
  two: boolean;
  /** After a "no": the place knownFloor looks at next; 0: not yet looked, -1: done. */
  seek: number;
  /** Floors knownFloor chose and its legs did not get to (a mate, a wall no probe saw): another one the next time. */
  failed: Vec3[];
}

/** Scratch points for the chasing henchman's line-of-sight probe (read synchronously by the physics query: reused, no
 *  allocation per step). */
const LOS_A: Vec3 = { x: 0, y: 0, z: 0 };
const LOS_B: Vec3 = { x: 0, y: 0, z: 0 };
const setV = (v: Vec3, x: number, y: number, z: number): Vec3 => {
  v.x = x;
  v.y = y;
  v.z = z;
  return v;
};

export class BanditActor implements EnemyActor, HoldMember {
  readonly id: number;
  readonly kind = 'ninja' as const;
  readonly faction = 'enemy' as const;
  groupId: number;
  readonly health = new Health(BANDIT.hp);
  /** One of the garden's many (EnemySpawn.fodder): FODDER_HP health (not in the drill yard), and a longer warning from behind the player's back. */
  readonly fodder: boolean;
  /** UNSEEN THROW: what hits thrown from farther off than he can see have cost him since he last saw the player. */
  private readonly unseenThrow = new UnseenThrow();
  pos: Vec3;
  vel: Vec3 = { x: 0, y: 0, z: 0 };
  yaw: number;

  /** Its standing height, m: what is hit, and what every clearance on its way asks for (a taller kind sets its own). */
  protected readonly stand: number = H;
  protected readonly rng: Rng;
  private readonly steer: Steering;
  private readonly variance: { speed: number; cooldown: number };
  private post: Vec3;
  /** #470: where it goes if every exit off an un-standable top is blocked (its validated spawn). */
  private readonly topHome: Vec3;
  private postYaw: number;
  private rests: boolean;
  private readonly route: Vec3[] | null;
  private routeIdx = 0;
  private routePause = 0;

  private placed = false;
  protected grounded = false;
  protected wantYaw: number;
  protected wish = { x: 0, z: 0 };
  protected jumpWish = false;
  /** COMING DOWN: the deepest drop this step's own walk may take (moveTo sets it; every update starts at maxDrop). */
  protected dropLimit: number = BANDIT_AI.maxDrop;
  /** It last stood on a solid's top (a block, a deck), not on terrain. */
  protected onSolid = false;
  /** The height its feet last STOOD at: how far below it he is never counts its own jump. */
  private stoodY = -Infinity;
  /** s it has stood above him without a break; on a ledge (trackLedge). */
  private ledgeT = 0;
  private ledged = false;
  /** The floor (a solid's top) from which his way up has failed, and how often; the landing he steps off to, and when he looks for one again. */
  private failedUp: { at: Vec3; n: number } | null = null;
  private offTo: { at: Vec3; until: number } | null = null;
  private offNext = -Infinity;
  /** The player hangs from an edge in this step (hangsNow). */
  protected hung = false;
  protected pushing = false;
  /** …by a blow that may carry it over the rim of a roof marked for it (Solid.throwOff), and the solid it last stood on. */
  private hurled = false;
  private stoodOn: Solid | null = null;
  /** When a blow last carried it. */
  private pushedAt = -Infinity;
  /** Sliding off an un-standable top (a trunk / ward): the shared helper chose a safe exit; its own guards stand aside. */
  private topExit = false;

  // perception
  protected aware: Awareness = 'unaware';
  private meter = 0;
  protected seen = false;
  protected heard = false;
  private sinceSeen = Infinity;
  private lastKnown: Vec3 | null = null;
  private lastKnownTime = -Infinity;
  private lastKnownRank = -1;
  private stim: Vec3 | null = null;
  private suspPause = 0;
  private startleUntil = 0;
  rearInquiry?: 'heard' | 'seen';
  private sprung = false;
  private suspTime = 0;
  private seatedSusp = 0;
  private arrived = false;
  private searchT = 0;
  /** OPEN CAMP: the search round a lost player's last known position (its King still engaged). */
  private searchGoal: Vec3 | null = null;
  private searchUntil = -Infinity;
  private lookT = 0;
  private lookBase = 0;
  private lookSide: 1 | -1 = 1;
  protected flourish = 0;
  private shoutIn: number | null = null;
  private alertReason: AlertReason = 'sight';
  private prevPlayerPos: Vec3 | null = null;
  private readonly lastLook = new LastLook();
  private playerId: number | null = null;
  protected seated: boolean;
  /** TRAINING AT HIS POST (EnemySpawn.rest 'drill'): a pose and nothing else ('drill', on the sim's clock). In everything he does and notices he is a standing
   *  sentry, so he asks the world nothing for it and sleeps like one. */
  private drills = false;
  /** THE DRILL YARD's word to him in this step (enemies/drillYard.ts), undefined everywhere else: `close`, he has fallen behind, far from the player; `last`, he is
   *  one of the last alive. Either way he knows where the player is, as from a mate's word, and comes by a route (chaseGoal). His turn he asks for as ever. */
  private order: ReturnType<typeof drillOrder>;
  private bodyAt: Vec3 | null = null;
  private readonly bodiesSeen = new Set<number>();

  // combat
  protected squad: Squad | null = null;
  protected action: Action = 'none';
  protected actionT = 0;
  protected actionLen = 0;
  protected attackYaw = 0;
  private hitOnce = new HitOnce();
  protected cooldown = 0;
  protected rearmAt = -Infinity;
  protected kdImmune = 0;
  protected flinchImmune = 0;
  /** A stand-up's deadline: no swing before it, whatever happens meanwhile (S2). */
  private standUpUntil = -Infinity;
  // S4 stuck detection
  private bestDist = Infinity;
  private noProgressT = 0;
  /** Dense growth (trackProgress): its place at the last call, and the ground made toward him since it last counted. */
  private strideFrom: Vec3 | null = null;
  private stride = 0;
  private stuckTries = 0;
  private detour: Vec3 | null = null;
  private detourUntil = -Infinity;
  private detourArrive = 0.5; // m
  private holdUntil = -Infinity;
  private holdAnchor: Vec3 | null = null;
  private stallT = 0;
  /** Longest continuous stall (s) seen: pressing toward a goal without moving, not attacking / holding (tests). */
  maxStall = 0;
  private now = 0;
  // vault (a henchman arriving over the palisade): kinematic arc from → to
  /**
   * The vault (K4): ONE arc at a time, on its own clock — from `vaultFrom` to `vaultTo` over `vaultLen` s with a
   * `vaultLift` parabola; `vaultOrig` is the original touchdown (immutable: an alternate lies within 1.5 m / 0.4 m of
   * it); at most one retarget per vault.
   */
  private vaultFrom: Vec3 | null = null;
  private vaultTo: Vec3 | null = null;
  private vaultOrig: Vec3 | null = null;
  private vaultT = 0;
  private vaultLen = 0;
  private vaultLift = 0;
  private vaultRetargeted = false;

  // death / anim
  protected dead = false;
  private assassinated = false;
  /** It LEFT the world (despawned / fled / vault called off): `gone()` — the Sim removes it. A killed bandit is dead,
   *  not gone: its corpse stays. */
  private left = false;
  private deadTime = 0;
  private anim: AnimState = 'idle';
  private animTime = 0;
  private stepT = 0;
  /** FLEE: where it runs to, and until when. */
  private fleeTo: Vec3 | null = null;
  private fleeUntil = -Infinity;
  /** Updates received (tests: an actor added mid-step is updated exactly once that step). */
  updateCount = 0;
  private vaultAborted = false;
  /** The AMBUSH: its road trigger, whether it still lies in wait, and the spring (rise until, no strike before). */
  private readonly ambush: { at: Vec3; radius: number; keen?: true } | null;
  private readonly ambushHome: Vec3;
  protected lurking: boolean;
  /** The player found it (within ambushFound; kept while within ambushFoundKeep): passive, and the opening. */
  private found = false;
  /** Frames of the rise (the tell) left: ONE counted transition, never a time comparison (K8a.2 B1). */
  protected riseFrames = 0;
  /** Sim time of the tick it sprang on (its rise counts from the NEXT tick). */
  private springTime = -Infinity;
  /** Set by its King while a chip-timeout reset is latched: a player at such a position is not perceived (K8a.5). */
  ignorePlayer: ((at: Vec3) => boolean) | null = null;
  private noStrikeUntil = -Infinity;
  /** Motor rejections fed back to the steerer as blocking contacts (B2). */
  private rejects: { nx: number; nz: number; until: number }[] = [];
  private walls: WallContact[] = [];
  /** Edge-follow state (B2): the goal it is for, the committed side, time without progress, side flips. */
  private edge: { goal: Vec3; side: 1 | -1; stuck: number; flips: number } | null = null;
  /** LETS GO (EnemySpawn.letGo): the distances; null: he never does, and nothing below is ever touched. */
  protected readonly letGo: { readonly post: number; readonly gap: number } | null;
  /** He has let go and is on his way to his post ('searching' to everybody else): ended by whatever changes his awareness. */
  private goingHome = false;
  /** CUT OFF: where he found no way home. Until he is home he is never unaware (nor whole): he searches, tries the way again, and searches; and on his
   *  way he meets a player he perceives at any distance. Null: not cut off, or he has got away from there since. */
  private cutAt: Vec3 | null = null;
  /** On his way home: the yaw back the way he has come. */
  private cameFrom = 0;
  /** s both distances have been passed without a break. */
  private letGoT = 0;
  /** His lieutenant has let go while he was in the middle of a swing or freshly hit: he follows as soon as that is over. */
  private letGoCalled = false;
  /** The player's last hit keeps him after the player until then. */
  private letGoKept = -Infinity;
  /** STRUCK BY A STAR, HE MOVES (shared/starGuard.ts): undefined for a kind that has not taken the rule. */
  get starGuard(): StarGuard | undefined {
    return !BANDIT_AI.starRuleKingsMen && this.kingsMan() ? undefined : this.ownStarGuard;
  }
  private readonly ownStarGuard: StarGuard | undefined = BANDIT_AI.starRule || this.starClass() !== 'bandit' ? makeStarGuard(this.starClass()) : undefined;
  /** The flinch he is in came from a star of the player's: he evades the next one out of it. */
  private starFlinch = false;
  /** Is it a star of the player's that has woken him from his ambush? */
  private starRise = false;
  /** The way he slips a near star (unit); null: no room, he does it on the spot. */
  private slip: { x: number; z: number } | null = null;

  // A BATTLE (Level.battles): nothing here is ever touched without one
  /** He stands by in this step; may he go near the player in it (SharedTurn.mayPress)? */
  protected keeps = false;
  private mayClose = true;
  /** Walking in from outside (walkIn): where to, the nearest he has come, s since, and when he stops anyway. */
  private arriving: { to: Vec3; near: number; stuck: number; until: number } | null = null;
  /** He begins no warning before this (walkIn). */
  private quietTo = -Infinity;
  /** THE RING: is he backing away or coming on; the side he yields to; where he sees the player from, and when he looks for it again. */
  private ringGo: 'back' | 'on' | null = null;
  private ringSide = 1;
  private ringSpot: Vec3 | null = null;
  private ringAt = -Infinity;

  constructor(
    spawn: EnemySpawn,
    private readonly deps: EnemyDeps,
    level?: Level,
  ) {
    this.id = spawn.id;
    this.groupId = spawn.groupId;
    this.fodder = spawn.fodder === true && spawn.class !== 'lieutenant'; // (he has his own health)
    // (as the red's: where `debugHp` is set it is a test's, and his health is left alone)
    // (in the drill yard's battle, `yard`, a marked man has his class's health, the user's word: there the mark is for the turn and the warnings alone)
    if (this.fodder && spawn.debugHp === undefined && !(level && battleOf(level, spawn.groupId)?.yard)) this.health.hp = this.health.max = Math.min(this.health.max, FODDER_HP);
    this.pos = { ...spawn.pos };
    this.post = { ...spawn.pos };
    this.topHome = { ...spawn.pos };
    this.yaw = this.wantYaw = this.postYaw = spawn.yaw;
    this.rests = spawn.rest === 'sit';
    this.seated = this.rests;
    this.drills = spawn.rest === 'drill';
    this.route = spawn.patrol && spawn.patrol.length > 1 ? spawn.patrol.map((p) => ({ ...p })) : null;
    this.rng = new Rng((Math.imul(spawn.id, 2246822519) ^ 0xba4d) >>> 0);
    this.steer = new Steering(this.rng.chance(0.5) ? 1 : -1);
    this.variance = classVariance(spawn.id);
    this.ambush = spawn.ambush ? { at: { ...spawn.ambush.at }, radius: spawn.ambush.radius, keen: spawn.ambush.keen } : null;
    this.ambushHome = { ...spawn.pos };
    this.lurking = !!this.ambush;
    this.letGo = spawn.letGo ? { post: spawn.letGo.post, gap: spawn.letGo.gap } : null; // LETS GO
    if (this.lurking) this.seated = false;
    void this.deps; // no shurikens: bandits never throw
  }

  // ---------------------------------------------------------------- Actor basics
  bounds(): Box3 {
    // a body that has left takes no room anywhere (nothing can collide with or target it)
    if (this.left) return GONE_BOX;
    return this.boundsMemo.get(this.pos, R, this.lowPose() ? BANDIT_AI.seatedHeight : this.stand);
  }
  private readonly boundsMemo = new BoundsMemo();
  private lowPose(): boolean {
    if (this.dead) return false;
    if (this.seated || this.action === 'down') return true;
    return (this.action === 'standUp' && this.actionT < BANDIT.sitStandUp / 2) || (this.action === 'getUp' && this.actionT < KNOCKDOWN.getUp / 2);
  }
  alive(): boolean {
    return !this.dead && !this.retired;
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
  /** Like every light enemy: unaware (or suspicious) — or the attacker PHASED (it cannot perceive him) — sneaking
   *  behind it or plunging from above kills it. */
  canBeAssassinatedBy(attacker: Actor): boolean {
    return this.openToApproach(attacker, true) && assassinationOpening(attacker, this) !== null;
  }
  openToApproach(attacker: Actor, contact = false): boolean {
    if (this.lurking && !contact) return false; // a distant cue must not give the ambush away
    return this.alive() && this.action !== 'vault' && ((!this.sprung && isUnawareForAssassination(this.aware)) || isPhased(attacker));
  }
  isSeated(): boolean {
    return this.seated;
  }
  /** Removed from the world without a corpse (a henchman sent away on an arena reset). */
  isGone(): boolean {
    return this.left;
  }
  /** Shared separation: while vaulting it has no body in the world (it neither shoves nor is shoved; its own swept-body
   *  and landing checks keep it out of everyone). */
  get noBodyContact(): boolean {
    return this.action === 'vault' && !this.left;
  }
  /** Contract `Actor.gone()`: true once it LEFT (never for a corpse) — the Sim removes it after the actor loop. */
  gone(): boolean {
    return this.left;
  }

  debug(): BanditDebug {
    const swinging = this.action === 'windup' || this.action === 'active';
    return {
      awareness: this.aware,
      action: this.action,
      actionT: this.actionT,
      meter: this.meter,
      seated: this.seated,
      cooldown: this.cooldown,
      holdsMelee: !!this.squad?.melee.has(this.id),
      knockdownImmunity: this.kdImmune,
      post: { ...this.post },
      lastKnown: this.lastKnown ? { ...this.lastKnown } : null,
      wedge: swinging ? this.wedge() : null,
      holding: this.now < this.holdUntil && !!this.holdAnchor,
    };
  }

  // ---------------------------------------------------------------- awareness
  private setAwareness(ctx: SimContext, level: Awareness, reason: AlertReason): void {
    if (this.aware === level) return;
    this.aware = level;
    if (level !== 'suspicious') { this.startleUntil = 0; this.rearInquiry = undefined; }
    if (level === 'unaware') this.sprung = false;
    this.goingHome = false; // LETS GO (startHome sets it again after this)
    if (level === 'unaware') this.cutAt = null;
    this.dropHome(); // (whatever it has noticed, or lost: a walk home begins afresh)
    this.steer.resetEpisode();
    ctx.events.emit('awareness', { enemyId: this.id, pos: { ...this.pos }, level, reason });
  }
  /** Learn a player position observed at `time` by a source of `rank` (BANDIT_KNOW): older observations are ignored,
   *  and at an equal time a lower-ranked source (a relay) never overwrites a higher one (direct sight). */
  private know(at: Vec3, time: number, rank: number = BANDIT_KNOW.sight): void {
    if (time < this.lastKnownTime || (time === this.lastKnownTime && rank < this.lastKnownRank)) return;
    this.lastKnown = { ...at };
    this.lastKnownTime = time;
    this.lastKnownRank = rank;
  }
  private becomeSuspicious(ctx: SimContext, at: Vec3, reason: AlertReason): void {
    this.stim = { ...at };
    this.suspTime = 0;
    this.arrived = false;
    if (this.aware === 'suspicious') return;
    this.suspPause = BANDIT_AI.suspiciousPause;
    this.seatedSusp = 0;
    this.wantYaw = yawToward(this.pos, at);
    this.setAwareness(ctx, 'suspicious', reason);
  }
  protected becomeAlert(ctx: SimContext, reason: AlertReason, at: Vec3 | null, time = ctx.time, rank: number = reason === 'group' ? BANDIT_KNOW.relayed : reason === 'hit' ? BANDIT_KNOW.hit : BANDIT_KNOW.sight): void {
    if (at) this.know(at, time, rank);
    this.meter = 1;
    this.sinceSeen = Math.min(this.sinceSeen, 0);
    if (this.aware === 'alert') return;
    this.alertReason = reason;
    const busy = this.action !== 'none';
    this.flourish = busy ? 0 : BANDIT_AI.alertFlourish;
    if (at && distXZ(at, this.pos) > 0.3) this.wantYaw = yawToward(this.pos, at);
    this.setAwareness(ctx, 'alert', reason);
    if (this.seated) this.standUp(ctx.time);
    if (reason !== 'group' && reason !== 'boss' && this.shoutIn === null) this.shoutIn = NINJA.shoutDelay;
  }
  private becomeSearching(ctx: SimContext): void {
    this.abortSwing(true);
    this.dropWay();
    this.meter = 0.5;
    this.searchT = 0;
    this.arrived = false;
    this.setAwareness(ctx, 'searching', this.alertReason);
  }
  private becomeUnaware(ctx: SimContext): void {
    this.abortSwing(true);
    this.dropWay();
    this.wayRefused = null; // (what failed in this fight says nothing about the next)
    this.wayLost = 0;
    this.dropHome(); // (stood down, or sent off, while unaware already: setAwareness does nothing then)
    this.meter = 0;
    this.stim = null;
    this.bodyAt = null;
    this.setAwareness(ctx, 'unaware', this.alertReason);
  }

  noticeAssassination(ctx: SimContext, at: Vec3): void {
    if (!this.lurking) return this.notice(ctx, at, 'noise');
    if (!this.admit(ctx) || this.dead || this.sentOff()) return;
    this.becomeSuspicious(ctx, at, 'noise');
    this.spring(ctx, ctx.time); // this guard alone, not the road trigger
  }

  notice(ctx: SimContext, at: Vec3, reason: AlertReason): void {
    if (!this.admit(ctx) || this.dead) return;
    if (!ctx.player || !ctx.player.alive()) return; // K-RESUME: a dead player is nobody's quarry
    if (this.sentOff() || (reason !== 'body' && this.apart(ctx, ctx.player))) return; // (a body is no word of him)
    if (this.lurking && reason !== 'hit') return; // lying in wait: deaf to shouts and stirs
    if (this.goingHome && reason !== 'hit' && reason !== 'boss') return; // LETS GO: deaf on his way home
    if (reason === 'group') {
      // a squad-mate's shout: the shouter shared its observation (with its ORIGINAL time) on the squad first — take that,
      // never a relay older than what this bandit already knows (S3)
      const sq = this.squad;
      if (sq?.center && Math.hypot(sq.center.x - at.x, sq.center.z - at.z) < 0.01) this.relay(ctx, sq.center, sq.centerTime);
      // (an alert one who is told where the player stands NOW, as a battle's runner tells him once a second: as good as seen now. Without a time it
      // would lose to the squad's last sighting, however old, and the last man standing would be told his own old place again and again)
      else this.relay(ctx, at, BANDIT_TEST.news && this.aware === 'alert' && dist3(at, ctx.player.pos) < 0.01 ? ctx.time : -Infinity);
      return;
    }
    if (reason === 'hit' || reason === 'boss') {
      this.becomeAlert(ctx, reason, at);
      return;
    }
    if (this.aware === 'alert') return;
    if (this.aware === 'searching') {
      this.know(at, ctx.time);
      this.searchT = 0;
      this.arrived = false;
      return;
    }
    this.becomeSuspicious(ctx, at, reason);
  }

  /** A relayed observation stamped with when it was OBSERVED: alert, learning it only if it is newer than its own. */
  relay(ctx: SimContext, at: Vec3, observedAt: number): void {
    if (this.dead) return;
    if (this.lurking) return;
    if (this.goingHome) return; // LETS GO: deaf on his way home
    if (this.deaf(ctx)) return;
    // the squad may share a fresher — or an equally fresh but better-ranked (a mate's direct sighting) — observation:
    // take that with its own rank (the blades' (time, rank) precedence)
    const sq = this.squad;
    let rank: number = BANDIT_KNOW.relayed;
    if (sq?.center && (sq.centerTime > observedAt || (sq.centerTime === observedAt && sq.centerRank > BANDIT_KNOW.relayed))) {
      at = sq.center;
      observedAt = sq.centerTime;
      rank = sq.centerRank;
    }
    if (observedAt === -Infinity && this.lastKnown) this.becomeAlert(ctx, 'group', null);
    else this.becomeAlert(ctx, 'group', at, observedAt === -Infinity ? ctx.time : observedAt, rank);
  }

  // ---------------------------------------------------------------- hits: flinch, with immunity and commitment
  receiveHit(hit: HitInfo, ctx: SimContext): HitResultEx {
    if (!this.admit(ctx) || this.dead) return NO_HIT;
    this.squad?.wake(); // SQUAD HOLD: a hit member wakes its whole cell
    // in the air over the palisade: not there yet — attacks pass through silently (no deflect, no impact)
    if (this.action === 'vault') return EVADED;
    // standing down after its King's latched reset (K8a.6): a thrown hit from that player outside the arena is cut like
    // one at the King — no damage, no alert (shared delivery emits `deflect`); attacks from inside are never refused
    if (isThrownHit(hit) && ctx.player && hit.attackerId === ctx.player.id && this.ignorePlayer?.(ctx.player.pos)) return { applied: false, damage: 0, killed: false };
    // K-FINISH — THE RECEIVER RULE (every class): a 'finisher' is LETHAL only from the LIVING PLAYER while this bandit
    // is finishable ON THIS TICK by its own published flag, or with the streak's tier-3 marker on a wounded bandit not
    // lying in wait, rising or dead. Any other finisher lands as an ORDINARY light hit (a non-heavy 'swipe') with its own
    // stated damage, through the normal path below — never `executed`.
    if ((hit.kind as string) === FINISHER_KIND && !this.finisherLethal(hit, ctx)) hit = { ...hit, kind: 'swipe', heavy: false };
    if ((hit.kind as string) === FINISHER_KIND) {
      const r = this.health.damage(Math.max(hit.damage, this.health.hp));
      this.mine()?.noteHurt(ctx.time);
      this.die(false, { ...hit, knockback: { x: 0, y: 0, z: 0 } });
      const own = this.mine();
      if (own) {
        own.release(this.id); // its tokens, on this very tick
        windupsOf(own).delete(this.id);
      }
      this.vel = { x: 0, y: 0, z: 0 };
      this.pushing = false;
      this.finishedHold = REWARD.finisher.duration;
      const by = ctx.actors.find((a) => a.id === hit.attackerId);
      if (by) this.yaw = this.wantYaw = yawToward(this.pos, by.pos);
      this.updateAnim(0); // the 'finished' pose from this very tick
      return { applied: true, damage: r.damage, killed: true, executed: true };
    }
    // K-RESUME.1: the player lies dead — a late hit (a shuriken already in flight) deals its damage and nothing else:
    // no spring, no alert, no reaction
    const playerDead = !ctx.player || !ctx.player.alive();
    // struck in its hiding place (a silent assassination is not a strike): the whole group springs
    const star = hit.kind === 'shuriken' && !!ctx.player && hit.attackerId === ctx.player.id;
    if (!star) this.starFlinch = this.starRise = false; // (what a star has done to him ends with any other hit)
    if (this.lurking && hit.kind !== 'assassination' && !playerDead) {
      this.starRise = star;
      this.found = false;
      this.springGroup(ctx, this);
      // its group already sprang (it was found and stayed passive): it springs on its own — no second `ambush` event,
      // and its hit reaction below still applies (K8a.3 B1)
      if (this.lurking) this.spring(ctx, ctx.time);
    }
    const silent = hit.kind === 'assassination';
    const p = ctx.player;
    const fromPlayer = !!p && p.id === hit.attackerId;
    // UNSEEN THROW: past the cap it is turned (no damage, no flinch, no push), but he still learns the place and goes for it. From
    // within his alerted sight nothing is capped: a volley into his back is stealth, and he turns and sees who threw it
    const capped = BANDIT_AI.unseenCap && this.placesThrows() && fromPlayer && !playerDead && !this.seen && hit.damage > 0 && this.thrownFromAfar(hit);
    const counts = capped ? this.unseenThrow.allows(hit.damage) : hit.damage;
    if (capped && counts <= 0) {
      if (this.goingHome) return TURNED; // (LETS GO: it sparks off him and he walks on)
      this.learnFromHit(ctx, hit);
      this.seated = false;
      return TURNED;
    }
    const r = this.health.damage(silent ? Math.max(hit.damage, this.health.hp) : counts);
    if (capped) this.unseenThrow.took(r.damage);
    if (fromPlayer && r.damage > 0 && !playerDead) this.squad?.noteHurt(ctx.time);
    if (r.killed) {
      this.die(silent, silent ? null : hit);
      return { applied: true, damage: r.damage, killed: true };
    }
    if (playerDead) return { applied: true, damage: r.damage, killed: false };
    if (fromPlayer && r.damage > 0) this.keepAfter(ctx, (hit as MechanicsHitInfo).thrownFrom); // LETS GO
    this.learnFromHit(ctx, hit);
    this.seated = false;
    // DOWN (knocked down / getting up): damage only — hits never restart or extend it
    if (this.action === 'down' || this.action === 'getUp') return { applied: true, damage: r.damage, killed: false };
    // the slide attack's leg cut: knocked down, unless immune (then it only flinches)
    if (isLegSweep(hit) && this.kdImmune <= 0) {
      this.abortSwing(true);
      this.setAction('down', KNOCKDOWN.down);
      this.vel.x = hit.knockback.x;
      this.vel.z = hit.knockback.z;
      this.shove(false);
      return { applied: true, damage: r.damage, killed: false, staggered: true };
    }
    // a heavy hit or a hard push (sprint slash, fire burst, finisher, spin, drop) always interrupts: a stagger / flinch
    const push = Math.hypot(hit.knockback.x, hit.knockback.z) >= BANDIT.pushFlinch;
    const strong = hit.heavy || push || hit.kind === 'drop';
    if (!strong) {
      // light: no flinch while flinching, inside the flinch immunity, or once the swing is committed — damage only
      const committed = this.committedSwing();
      if (this.action === 'hurt' || this.action === 'stagger' || this.flinchImmune > 0 || committed) return { applied: true, damage: r.damage, killed: false };
    }
    this.abortSwing(true);
    this.flourish = 0;
    this.setAction(hit.heavy ? 'stagger' : 'hurt', hit.heavy ? NINJA.staggerTime : NINJA.hurtTime);
    this.starFlinch = star;
    this.vel = { x: hit.knockback.x, y: Math.max(this.vel.y, Math.min(hit.knockback.y, 4)), z: hit.knockback.z };
    this.shove(!isThrownHit(hit) && (hit.kind === 'rush' || hit.kind === 'heavy' || (!!hit.heavy && MELEE_THROWS.has(hit.kind))));
    this.pushedAt = ctx.time;
    return { applied: true, damage: r.damage, killed: false, staggered: hit.heavy };
  }

  private thrownFromAfar(hit: HitInfo): boolean {
    const eye = { x: this.pos.x, y: this.pos.y + BANDIT_AI.eyeHeight, z: this.pos.z };
    return isThrownHit(hit) && isFarThrow((hit as MechanicsHitInfo).thrownFrom, eye, BANDIT_AI.visionRangeAlert, dist3); // (as canSee measures)
  }
  /** UNSEEN THROW: alert, with what the hit tells him of the player (alive). One that says where it was thrown from: that place, on
   *  the ground there (unless he sees him: then where he is). Any other: where he is, from close by, else the place it struck. */
  private learnFromHit(ctx: SimContext, hit: HitInfo): void {
    if (this.sentOff()) return;
    if (this.apart(ctx, ctx.player)) {
      // (thrown before he stepped out: it wakes him, and tells him and his mates nothing)
      this.becomeAlert(ctx, 'hit', null);
      this.shoutIn = null;
      return;
    }
    const p = ctx.player;
    const his = !!p && p.id === hit.attackerId && p.alive();
    const from = his && BANDIT_AI.throwTellsWhere && this.placesThrows() ? hitCameFrom(hit, (x, z, y) => ctx.physics.groundHeight(x, z, y).y) : null;
    if (from) {
      this.becomeAlert(ctx, 'hit', this.seen ? p!.pos : from, ctx.time, BANDIT_KNOW.thrown);
      return;
    }
    const close = his && distXZ(p!.pos, this.pos) <= BANDIT_AI.hitRevealRange;
    this.becomeAlert(ctx, 'hit', close ? p!.pos : { x: hit.pos.x, y: this.pos.y, z: hit.pos.z });
  }
  /** UNSEEN THROW: may he swing at the place he takes the player to be at? A place he only has from a throw or from a mate is
   *  one to go to: there he must see or hear him first. */
  private strikesThere(ctx: SimContext): boolean {
    if (this.apart(ctx, ctx.player)) return false;
    return !BANDIT_AI.throwTellsWhere || !this.placesThrows() || this.seen || this.heard || this.lastKnownRank > BANDIT_KNOW.thrown;
  }
  /** Every push begins here: whether it may carry him over the rim of a roof is this hit's own, never one before it. */
  private shove(hurled: boolean): void {
    this.pushing = true;
    this.hurled = hurled;
  }

  // ---------------------------------------------------------------- the player's stars (shared/starGuard.ts)
  /** The name of his class under the rule. */
  protected starClass(): string {
    return 'bandit';
  }
  starBusy(_ctx: SimContext): boolean | 'star' | 'rise' {
    // (rising out of his hiding place: a warning like any other, unless a star has woken him)
    if (this.riseFrames > 0) return this.starRise ? 'rise' : true;
    if (this.action === 'hurt') return !this.starFlinch; // (asked first: the star's own knock lifts him off his feet for a moment)
    if (this.action !== 'none' && this.action !== 'stagger') return true;
    if (this.action === 'none' && this.grounded) return false;
    return this.starFlinch ? 'star' : true; // (staggered, or in the air: was it a star that did it?)
  }
  evadeStar(ctx: SimContext, star: StarThrow): StarEvasion | null {
    // (one that lands has told him already, learnFromHit; one he evades tells him the same: where it was thrown from, a place to go to and not to
    // strike at, unless he sees him)
    if (!star.landed && (!this.seen || this.aware !== 'alert') && ctx.player && !this.ignorePlayer?.(ctx.player.pos) && !this.deaf(ctx)) {
      const woken = this.aware !== 'alert';
      this.becomeAlert(ctx, 'hit', { x: star.from.x, y: groundTopY(ctx.physics, star.from.x, star.from.z, star.from.y), z: star.from.z }, ctx.time, BANDIT_KNOW.thrown);
      if (woken) this.flourish = 0; // (as after a hit: it would root him)
    }
    if (star.landed) return null; // (receiveHit has woken him: he comes on as ever)
    this.keepAfter(ctx, star.from); // LETS GO: a star he evades keeps him as one that lands does
    if (!star.near) return { kind: 'duck', time: BANDIT_AI.duckTime };
    this.slip = this.slipWay(ctx, star.fromYaw);
    return { kind: 'step', time: BANDIT_AI.slipTime };
  }
  /** Across the star's line, to the one side and the other by turns (a pouch of stars moves him no farther than one does). */
  private slipWay(ctx: SimContext, fromYaw: number): { x: number; z: number } | null {
    const first = this.starGuard!.n % 2 ? 1 : -1;
    for (const side of [first, -first]) {
      const d = forwardFromYaw(fromYaw + (side * Math.PI) / 2);
      if (this.slipFooting(ctx, d)) return { x: d.x, z: d.z };
    }
    return null;
  }
  /** Footing over the whole slip, on his own level, and no water deeper than he wades (a river need not have a zone). */
  private slipFooting(ctx: SimContext, d: Vec3): boolean {
    if (!this.bodyFreeAhead(ctx, d)) return false;
    for (const l of [0.1, 0.2, BANDIT_AI.slipRoom]) {
      const x = this.pos.x + d.x * l;
      const z = this.pos.z + d.z * l;
      if (!supportedAt(ctx.physics, this.pos, x, z, R, this.stand, MOVE.stepHeight) || this.barred(x, z)) return false;
      const w = waterAtNear(ctx.physics, x, z);
      if (w && w.surfaceY - ctx.physics.groundHeight(x, z, this.pos.y + MOVE.stepHeight).y > BANDIT_KING.pursuit.wadeDepth) return false;
    }
    return true;
  }
  /** Is he evading a star now (for as long as the view says so)? */
  protected evading(): boolean {
    return !!this.starGuard && starEvadeView(this.starGuard, this.now) !== undefined;
  }
  /** One step of slipping a near star, in place of combat(): none of its clocks (no headway, a detour) counts the time he stands. */
  private slipsStar(ctx: SimContext): boolean {
    if (!this.evading() || this.starGuard!.last!.kind !== 'step') return false;
    if (this.slip) {
      this.wish = { x: this.slip.x * BANDIT_AI.slipSpeed, z: this.slip.z * BANDIT_AI.slipSpeed };
      this.dropLimit = MOVE.stepHeight; // (he stays on his level, within the sword's reach)
    }
    const t = this.target(ctx);
    this.wantYaw = t ? yawToward(this.pos, t.at) : this.starGuard!.last!.fromYaw;
    return true;
  }
  private forgetStars(): void {
    if (this.starGuard) clearStarGuard(this.starGuard);
  }

  protected die(silent: boolean, hit: HitInfo | null): void {
    this.forgetStars();
    this.abortSwing(true);
    this.mine()?.cancelSlash(this.id);
    this.endAction();
    this.dead = true;
    this.assassinated = silent;
    this.seated = false;
    this.shoutIn = null;
    if (hit) {
      this.vel = { x: hit.knockback.x * 0.6, y: 0, z: hit.knockback.z * 0.6 };
      this.shove(false);
    } else this.vel = { x: 0, y: 0, z: 0 };
  }

  // ---------------------------------------------------------------- arena hooks (the Bandit King's henchmen)
  /** Vault in over the palisade: a kinematic hop from `from` to the standable `to` over `duration` s, then alert. */
  vaultIn(ctx: SimContext, from: Vec3, to: Vec3, duration: number, alertAt: Vec3): void {
    this.pos = { ...from };
    this.post = { ...to };
    this.postYaw = yawToward(to, alertAt);
    this.yaw = this.wantYaw = this.postYaw;
    this.seated = false;
    this.vaultFrom = { ...from };
    this.vaultTo = { ...to };
    this.vaultOrig = { ...to };
    this.vaultT = 0;
    this.vaultLen = duration;
    this.vaultLift = VAULT_LIFT;
    this.vaultRetargeted = false;
    this.placed = true;
    this.setAction('vault', duration);
    this.anim = 'vault'; // its view is read before its first update (it joins after the step's actor loop)
    this.animTime = 0;
    this.becomeAlert(ctx, 'boss', alertAt);
    this.flourish = 0;
    ctx.events.emit('jump', { id: this.id, pos: { ...from }, kind: 'ground' });
  }
  private landingTaken(ctx: SimContext, q: Vec3): boolean {
    for (const o of ctx.actors) {
      if (o === this || !o.alive()) continue;
      const ob = o.bounds();
      const or = (ob.max.x - ob.min.x) / 2;
      if (distXZ(o.pos, q) < R + or + 0.05 && Math.abs(o.pos.y - q.y) < 1.8) return true;
    }
    return false;
  }
  /**
   * THE one mid-vault retarget (K4): a new arc from the CURRENT pose to an alternate touchdown within
   * VAULT_ALT_RADIUS (horizontal) / VAULT_ALT_DY of the ORIGINAL one — supported, dry, free of bodies now — over the
   * time left (never under VAULT_MIN_ARC s), as a straight glide (no second lift), swept clear of solids and of every
   * living body where it is now. False when there is none (or the retarget is spent).
   */
  private retargetVault(ctx: SimContext): boolean {
    if (this.vaultRetargeted) return false;
    this.vaultRetargeted = true;
    const o = this.vaultOrig!;
    const len = Math.max(this.vaultLen - this.vaultT, VAULT_MIN_ARC);
    const cands: Vec3[] = [];
    for (const r of [0.6, 0.9, 1.2, VAULT_ALT_RADIUS])
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        const spot = standable(ctx.physics, o.x + Math.sin(a) * r, o.z + Math.cos(a) * r, o.y, R, this.stand);
        if (!spot || distXZ(spot, o) > VAULT_ALT_RADIUS + 1e-6 || Math.abs(spot.y - o.y) > VAULT_ALT_DY) continue;
        if (this.landingTaken(ctx, spot) || hazardFor(ctx.physics, spot, R, this.stand)) continue;
        if (!vaultArcClear(ctx.physics, this.pos, spot, len, ctx.dt, R, this.stand, 0) || this.arcMeetsBody(ctx, this.pos, spot, len, 0)) continue;
        cands.push(spot);
      }
    if (!cands.length) return false;
    // the alternate farthest from where the bodies about it will be (each one's position VAULT_MIN_ARC s ahead at its
    // current velocity) — clear of a player running through — the least swerve breaking ties
    const ahead = ctx.actors
      .filter((a) => a !== this && a.alive())
      .map((a) => ({ x: a.pos.x + a.vel.x * VAULT_MIN_ARC * 1.5, z: a.pos.z + a.vel.z * VAULT_MIN_ARC * 1.5 }));
    const room = (q: Vec3) => Math.min(4, ...ahead.map((a) => Math.hypot(q.x - a.x, q.z - a.z)));
    cands.sort((p, q) => room(q) - room(p) || distXZ(p, this.pos) - distXZ(q, this.pos));
    this.vaultFrom = { ...this.pos };
    this.vaultTo = cands[0];
    this.post = { ...cands[0] };
    this.vaultT = 0;
    this.vaultLen = len;
    this.vaultLift = 0;
    this.setAction('vault', len);
    return true;
  }
  /** Would the arc from `a` to `b` over `duration` pass through a living body where it stands now? */
  private arcMeetsBody(ctx: SimContext, a: Vec3, b: Vec3, duration: number, lift: number): boolean {
    const n = Math.max(1, Math.ceil(duration / ctx.dt) + 1);
    for (let k = 1; k <= n; k++) if (this.bodyOverlapAt(ctx, vaultPoint(a, b, k / n, lift))) return true;
    return false;
  }
  /** Does a body of ours at `q` overlap a living actor (the player included) where it stands now? */
  private bodyOverlapAt(ctx: SimContext, q: Vec3): boolean {
    const box = bodyBox({ pos: q, radius: R, height: this.stand });
    for (const o of ctx.actors) if (o !== this && o.alive() && boxesOverlap(box, o.bounds())) return true;
    return false;
  }
  /** The swept body of one step from `p` to `q`: clear of solids and of living bodies now? */
  private stepClear(ctx: SimContext, p: Vec3, q: Vec3): boolean {
    const n = Math.max(1, Math.ceil(dist3(p, q) / 0.1));
    for (let k = 1; k <= n; k++) {
      const f = k / n;
      const x = { x: p.x + (q.x - p.x) * f, y: p.y + (q.y - p.y) * f, z: p.z + (q.z - p.z) * f };
      if (!ctx.physics.isFree(bodyBox({ pos: { x: x.x, y: x.y + 0.02, z: x.z }, radius: R - 0.01, height: this.stand - 0.04 }))) return false;
      if (this.bodyOverlapAt(ctx, x)) return false;
    }
    return true;
  }
  /** The vault arc now flown (tests / debug): from, to, duration, lift, and its clock. */
  vaultArc(): { from: Vec3; to: Vec3; len: number; lift: number; t: number; orig: Vec3; retargeted: boolean } | null {
    if (this.action !== 'vault' || !this.vaultFrom || !this.vaultTo || !this.vaultOrig) return null;
    return { from: { ...this.vaultFrom }, to: { ...this.vaultTo }, len: this.vaultLen, lift: this.vaultLift, t: this.vaultT, orig: { ...this.vaultOrig }, retargeted: this.vaultRetargeted };
  }
  /** No safe landing: the vault is called off — it drops back out over the wall (leaves; the King requeues it). */
  private abortVault(): void {
    this.vaultAborted = true;
    this.vaultFrom = this.vaultTo = this.vaultOrig = null;
    this.despawn();
  }
  /** Did its vault get called off (the King owes the arrival again)? */
  wasVaultAborted(): boolean {
    return this.vaultAborted;
  }

  /** Is it lying in wait (an ambusher not yet sprung)? */
  isLurking(): boolean {
    return this.lurking;
  }
  /**
   * LYING IN WAIT (contract `EnemySpawn.ambush`): still and crouched in its cover, blind to sight, ordinary noise and its
   * group's shouts — until its GROUP springs: the player's feet within `radius` of the road point `at` (horizontally,
   * within 3 m vertically), or any ambusher of the group hit. A player within 2 m of it has FOUND it: it stays passive
   * (and assassinable) while he remains within 3 m, and a road trigger does not spring it; it joins the sprung ambush
   * when he moves away. The RISE: ambushRise s of tell before it moves.
   */
  private lurk(ctx: SimContext): void {
    this.vel.x = 0;
    this.vel.z = 0;
    if (!this.lurking) {
      // rising: the tell — no movement, a counted number of frames; then NORMAL PERCEPTION: it looks for him (a clear
      // sight line now → alert at him, the ambusher expects a target); otherwise it investigates the ROAD POINT
      // never on the spring's own tick (a member sprung by a mate that updated earlier must not run one frame ahead)
      if (ctx.time === this.springTime) return;
      if (--this.riseFrames <= 0) {
        this.riseFrames = 0;
        this.flourish = 0;
        this.endRise(ctx);
      }
      return;
    }
    const p = ctx.player;
    if (!p || !p.alive() || !this.ambush) return;
    // the trigger's occupancy is sampled FIRST, whatever else this lurker does this tick (K-RESUME.2): after a re-arm,
    // every tick the player spends outside the trigger counts as the exit an entry needs
    const inside = distXZ(p.pos, this.ambush.at) <= this.ambush.radius && Math.abs(p.pos.y - this.ambush.at.y) <= BANDIT_AI.ambushBand;
    if (!inside && this.squad && needExitGroups.has(this.squad)) {
      // On respawn the whole group must lose sight once, not just leave the smaller road circle.
      if (!this.ambush.keen || !this.waitingMates(ctx, p.pos).some(m => m.keenSight(ctx, p))) needExitGroups.delete(this.squad);
    }
    if (this.apart(ctx, p)) return;
    this.updateFound(p.pos);
    // in DENSE growth his gait decides (perception.ts springsWaiting, every class's rule): one he has found still notices
    // him from the front, or hears him run
    const dense = denseDepth(ctx, p.pos) > 0;
    const noticed = this.keenSight(ctx, p);
    if (this.found && !noticed && !(dense && sensesWaiting(ctx, p, this, BANDIT.hearingMul))) return;
    // its group already sprang (it was found meanwhile, or it lay elsewhere): it joins now
    if (this.squad && sprungGroups.has(this.squad)) {
      this.spring(ctx, ctx.time);
      return;
    }
    // re-armed after the player's death: an entry counts only once he has been outside the trigger
    if (this.squad && needExitGroups.has(this.squad)) return;
    // A sneak depends on their eyes, not the circle: behind their backs or screened by cane is safe.
    const road = inside && !(this.ambush.keen && stealthOf(p).sneaking);
    const cause = noticed ? 'noticed' : dense ? springsWaiting(ctx, p, road, this.waitingMates(ctx, p.pos), BANDIT.hearingMul) : road ? 'circle' : null;
    if (cause) this.springGroup(ctx, null, cause);
  }
  private keenSight(ctx: SimContext, p: Actor): boolean {
    return !!this.ambush?.keen && distXZ(this.pos, p.pos) <= 12.5 && canSee(ctx, this, p, {
      range: 12, halfAngleDeg: 105, denseReveal: 4, eyeHeight: BANDIT_AI.eyeHeight,
      upDeg: NINJA.visionUpDeg, downDeg: NINJA.visionDownDeg,
    }).seen;
  }
  /** The group's bandits still lying in wait, found or not, every one's discovery refreshed for his position first (so the
   *  answer does not depend on update order). */
  private waitingMates(ctx: SimContext, pp: Vec3): BanditActor[] {
    const out = ctx.actors.filter((a): a is BanditActor => a instanceof BanditActor && a.groupId === this.groupId && a.lurking && !a.dead && a.admit(ctx));
    for (const m of out) m.updateFound(pp);
    return out;
  }
  /** Discovery with its hysteresis (found within ambushFound; kept while the player stays within ambushFoundKeep). */
  updateFound(pp: Vec3): void {
    const near = (q: Vec3, r: number) => distXZ(pp, q) <= r && Math.abs(pp.y - q.y) <= BANDIT_AI.ambushBand;
    if (near(this.pos, BANDIT_AI.ambushFound)) this.found = true;
    else if (this.found && !near(this.pos, BANDIT_AI.ambushFoundKeep)) this.found = false;
  }
  /** Does he see him with his alerted sight, whichever way he faces? */
  private seesRound(ctx: SimContext, p: Actor): boolean {
    return canSee(ctx, this, p, { range: this.visionRange(true), halfAngleDeg: 180, upDeg: BANDIT_AI.alertUpDeg, downDeg: NINJA.visionDownDeg, eyeHeight: BANDIT_AI.eyeHeight }).seen;
  }
  /** The rise is over: perception decides — a seen player is engaged, an unseen one is searched for at the road point. */
  private endRise(ctx: SimContext): void {
    if (investigatingAssassination(this)) return; // investigate the victim with ordinary sight, not an ambush's all-round look
    if (this.aware === 'alert' || this.aware === 'searching') return; // a struck member already knows where the blow came from
    const p = ctx.player;
    if (p && p.alive() && this.seesRound(ctx, p)) {
      this.seen = true; // UNSEEN THROW
      this.unseenThrow.saw();
      this.meter = 1;
      this.becomeAlert(ctx, 'sight', p.pos);
      return;
    }
    this.becomeSuspicious(ctx, this.squad?.ambushSpot ?? (this.ambush ? this.ambush.at : this.pos), 'boss');
  }
  /**
   * The group springs (once): every ambush-marked member lying in wait — except one the player has FOUND (it joins
   * later) — rises; ONE `ambush` event for the cover patch (the centroid of the ambushers' spawns); no strike starts
   * before ambushNoStrike after it.
   */
  springGroup(ctx: SimContext, struck: BanditActor | null = null, cause: SpringCause = 'circle'): void {
    if (!this.admit(ctx) || !this.squad) return;
    if (sprungGroups.has(this.squad)) return;
    // only ADMITTED members spring (a same-id duplicate added this step is inert: it never rises, never emits)
    const members = ctx.actors.filter((a): a is BanditActor => a instanceof BanditActor && a.groupId === this.groupId && !!a.ambush && !a.dead && a.admit(ctx));
    sprungGroups.set(this.squad, new Set<object>([this, ...members]));
    const c = { x: 0, y: 0, z: 0 };
    for (const m of members) {
      c.x += m.ambushHome.x / members.length;
      c.y += m.ambushHome.y / members.length;
      c.z += m.ambushHome.z / members.length;
    }
    // ONE group-level discovery pass against the player's pose NOW, before anyone springs: the outcome never depends on
    // which member updates first (a tie goes to discovery: the found one stays passive)
    const p = ctx.player;
    // noticed or heard in dense growth: they look for him where he was, and a member that sensed him rises though found
    const sensed = cause !== 'circle' && !!p && p.alive();
    this.squad.ambushSpot = sensed ? { ...p!.pos } : null;
    if (p && p.alive()) for (const m of members) if (m.lurking && m !== struck) {
      m.updateFound(p.pos);
      if (sensed && (m.keenSight(ctx, p) || sensesWaiting(ctx, p, m, BANDIT.hearingMul))) m.found = false;
    }
    ctx.events.emit('ambush', { groupId: this.groupId, pos: c, duration: BANDIT_AI.ambushRise });
    for (const m of members) if (m.lurking && !m.found) m.spring(ctx, ctx.time);
  }
  /** This ambusher rises (the tell), its first strike starting no sooner than ambushNoStrike after `eventAt`. */
  private spring(ctx: SimContext, eventAt: number): void {
    if (!this.lurking || this.dead) return;
    this.sprung = true;
    this.lurking = false;
    this.found = false;
    this.riseFrames = Math.max(1, Math.round(BANDIT_AI.ambushRise / FIXED_DT));
    this.springTime = ctx.time;
    this.noStrikeUntil = Math.max(eventAt, ctx.time) + BANDIT_AI.ambushNoStrike;
    this.setAwareness(ctx, 'suspicious', 'boss');
  }

  /** Stand down (the boss reset the arena): forget the fight, walk back to the post (and sit, if it rests). */
  standDown(ctx: SimContext): void {
    if (this.dead) return;
    this.forgetStars();
    this.unseenThrow.saw(); // UNSEEN THROW: a new fight
    this.shoutIn = null;
    this.lastKnown = null;
    this.lastKnownTime = -Infinity;
    this.lastKnownRank = -1;
    this.becomeUnaware(ctx);
    this.ignoreBodies(ctx);
    this.health.reset();
  }
  /** Corpses lying around now are old news (a henchman refilled / stood down after a reset): never alarms about them. */
  ignoreBodies(ctx: SimContext): void {
    for (const a of ctx.actors) if (!a.alive() && hasCorpse(a)) this.bodiesSeen.add(a.id);
    this.bodyAt = null;
  }
  /**
   * FLEE (its King fell): drop the fight, run to `exit` and leave the world there (no corpse). It does not attack or
   * perceive meanwhile; hits still land (a fleeing bandit can be cut down). Gives up after fleeMax s and leaves anyway.
   */
  flee(ctx: SimContext, exit: Vec3): void {
    if (this.dead) return;
    this.abortSwing(true);
    this.shoutIn = null;
    this.seated = false;
    this.arriving = null;
    this.mine()?.turn?.drop(this.id, ctx.time); // (in a battle: his turn, his place and his wait; he counts for nobody)
    this.fleeTo = { ...exit };
    this.fleeUntil = ctx.time + BANDIT_AI.fleeMax;
    this.flourish = 0;
    this.becomeUnaware(ctx);
  }
  isFleeing(): boolean {
    return !!this.fleeTo && !this.dead;
  }

  /** Leave without a corpse (an extra henchman on an arena reset; a fleeing one at its exit). */
  despawn(): void {
    if (this.dead) return;
    this.fleeTo = this.arriving = null;
    this.abortSwing(true);
    this.mine()?.turn?.drop(this.id);
    this.mine()?.cancelSlash(this.id);
    this.mine()?.release(this.id);
    this.mine()?.members.delete(this.id); // S4: a body that left is no squad member
    this.endAction();
    this.dead = true;
    this.left = true;
    this.deadTime = NINJA.corpseTime;
    this.vel = { x: 0, y: 0, z: 0 };
  }
  /** The post it returns to (and the King's reset uses). */
  postOf(): Vec3 {
    return { ...this.post };
  }
  /** Its post's facing, and whether it sits there. */
  postYawOf(): number {
    return this.postYaw;
  }
  restsAtPost(): boolean {
    return this.rests;
  }
  /** A new post (the King's reset puts his stayers back on the camp's posts): it walks there — and sits, if `rest`. */
  assignPost(pos: Vec3, yaw: number, rest: boolean): void {
    this.post = { ...pos };
    this.postYaw = yaw;
    this.rests = rest;
    this.drills = false; // (his training belongs to the post the level gave him)
    this.dropHome();
  }
  /**
   * Move to another squad (the King's out-of-arena group members): it leaves its squad's roster, reservations and
   * alerts behind; its next update joins the new one.
   */
  regroup(groupId: number): void {
    if (groupId === this.groupId) return;
    this.abortSwing(true);
    this.dropWay();
    this.dropHome();
    this.steer.closed = undefined; // (another group, another ground)
    this.mine()?.turn?.drop(this.id);
    this.mine()?.cancelSlash(this.id);
    this.mine()?.release(this.id);
    this.mine()?.members.delete(this.id);
    this.squad = null;
    this.groupId = groupId;
  }
  /**
   * K9.3 / K9.4 ADMISSION (idempotent), at the start of every entry point that can engage, hurt, alert or spring it
   * (update, receiveHit, notice, springGroup): one owner per id — a later one while the owner is LIVE IN THE SIM is a
   * duplicate, inert in every build (no damage, no event, no squad, no tell); a predecessor no longer in the sim is
   * purged (its roster entry, reservation, tokens, wind-up) and replaced silently. Nothing assigns its squad but this.
   */
  private admitted = false;
  /** K-RESUME: retired (the game removes it right after): nothing of this instance runs again. */
  private retired = false;
  /** K-RESUME: an ambusher whose sprung group was abandoned by the player's death walks back to its hide and lies in
   *  wait again on arrival. */
  private rearm = false;
  /** K-RESUME: the player was alive on its last update (a death is seen as the transition). */
  private playerWasAlive = false;
  /**
   * K-RESUME — contract `Actor.retire`: the game is about to REMOVE it (its boss's unbeaten group re-spawned on a run
   * resume). It leaves nothing behind: its swing is dropped, its squad claims (roster entry, token, wind-up, reservation,
   * the contact stamp it made) and its id are released — only what THIS object holds — and its group's ambush mark is
   * cleared so a fresh group under the same ids lies in wait again. No bus handler, nothing wrapped on another object.
   */
  retire(ctx: SimContext): void {
    if (this.retired) return;
    this.forgetStars();
    this.abortSwing(true);
    const own = this.mine();
    if (own) {
      own.turn?.drop(this.id, ctx.time);
      own.cancelSlash(this.id);
      own.release(this.id);
      own.members.delete(this.id);
      windupsOf(own).delete(this.id);
      clearContact(own, this);
    }
    if (this.squad) clearSprung(this.squad, this);
    releaseId(ctx, this);
    this.retired = true;
    this.left = true;
    this.squad = null;
  }
  /**
   * K-RESUME — STAND-DOWN without replacement (the player died; also for bandits outside forts, which the resume does
   * not re-spawn): aggro dropped, every claim released, back to its post unaware; it KEEPS its damage, except with `letGo` in a
   * living lieutenant's squad: then it is whole again once it is home (mendAtPost). An ambusher of a
   * sprung group walks back to its hide and lies in wait again (the group's mark cleared: the next approach is a normal
   * ambush). A King's henchman is also stood down by its King (who resets the camp).
   */
  private playerDown(ctx: SimContext): void {
    this.unseenThrow.saw(); // UNSEEN THROW: a new fight
    this.abortSwing(true);
    this.shoutIn = null;
    this.lastKnown = null;
    this.lastKnownTime = -Infinity;
    this.lastKnownRank = -1;
    this.stim = null;
    const own = this.mine();
    if (own) {
      own.turn?.drop(this.id, ctx.time);
      own.cancelSlash(this.id);
      own.release(this.id);
      windupsOf(own).delete(this.id);
      own.center = null;
    }
    if (this.fleeTo) return; // a fleeing bandit (its King fell) keeps running for the exit
    // an ambusher of a sprung group — one that rose, or a SURVIVOR still lying in wait (found, never risen) — clears its
    // own generation's spring mark and re-arms it with the exit requirement (K-RESUME.2)
    if (this.ambush && own && clearSprung(own, this)) needExitGroups.add(own);
    if (this.ambush) this.found = false;
    if (this.ambush && !this.lurking) {
      this.riseFrames = 0;
      this.rearm = true;
      this.seated = false;
      this.post = { ...this.ambushHome };
    }
    if (!this.goingHome) this.becomeUnaware(ctx); // (LETS GO: on his way home already, he goes on as he is)
    this.ignoreBodies(ctx);
  }
  private neverSleeps = false;
  /** K-FINISH: seconds left of the 'finished' pose (an executed corpse held in place). */
  private finishedHold = 0;
  /**
   * K-FINISH: may the player's FINISHER execute it now? Fodder while it is OPEN: STAGGERED (NINJA.staggerTime, a heavy
   * hit), KNOCKED DOWN (KNOCKDOWN.down) or GETTING UP (KNOCKDOWN.getUp). Henchmen too. Never dead, never lying in wait
   * or rising from an ambush, never in the air over a palisade.
   */
  finishable(): boolean {
    if (this.dead || this.left || this.retired || this.lurking || this.riseFrames > 0) return false;
    return this.action === 'stagger' || this.action === 'down' || this.action === 'getUp';
  }
  /** K-FINISH: at or below REWARD.streak.tier3FinishHpFrac of its health (finishable at streak tier 3, open or not). */
  wounded(): boolean {
    if (this.dead || this.left || this.retired || this.lurking || this.riseFrames > 0 || this.action === 'vault') return false;
    return this.health.hp <= this.health.max * REWARD.streak.tier3FinishHpFrac + 1e-9;
  }
  /** K-FINISH: is a 'finisher' hit lethal here (the rule every class shares)? */
  private finisherLethal(hit: HitInfo, ctx: SimContext): boolean {
    const pl = ctx.player;
    if (!pl || !pl.alive() || hit.attackerId !== pl.id) return false;
    if (this.finishable()) return true;
    return (hit as { finisherTier3?: boolean }).finisherTier3 === true && this.wounded();
  }
  /**
   * K-SLEEP (Actor.canSleep, the Sim's `activation`, off by default): may the Sim thin or skip this bandit's updates?
   * True ONLY while that cannot be noticed — a bandit OUTSIDE forts that has been admitted (placed, in its squad), is
   * 'unaware' and MOTIONLESS (seated, at its post, or lying in wait): no action, no patrol route, no move or turn
   * requested, no residual speed or push, no flourish / pending shout / stimulus / detection meter, not rising or
   * re-arming, not returning to its post, on the ground; its squad at rest (no token held, no ambush sprung, every living
   * mate unaware, no unseen body of its group lying fresh); never a King's henchman, never a post inside a fort, never an
   * ambusher whose trigger reaches beyond sleepTriggerReach of its hide (the player inside its trigger is then always
   * within the Sim's full-rate radius). A body sleeps only once it has expired. Field reads and a walk over its own small
   * squad; allocates nothing. Every event that wakes it (a hit, a shout, a notice) changes these fields directly, so the
   * next evaluation sees it without an update.
   */
  canSleep(ctx?: SimContext): boolean | 'hold' {
    const sleeps = this.sleepNow(ctx);
    if (ctx) this.noteLook(ctx, sleeps !== false);
    return sleeps;
  }
  private noteLook(ctx: SimContext, sleeps: boolean): void {
    this.lastLook.asked(ctx.time, sleeps, ctx.player?.alive() && !this.lurking && !(this.riseFrames > 0) && !this.ignorePlayer?.(ctx.player.pos) ? ctx.player.pos : null);
  }
  /** Not asked (Actor.sleepsOn): his clip's clock and the player's place, as his question would have them. */
  sleepsOn(ctx: SimContext): boolean {
    if (!this.left && !this.retired) {
      this.stepAnimClock(ctx);
      if (this.squad?.heldUp || !this.atRestOwn(null)) return false;
    }
    this.noteLook(ctx, true);
    return true;
  }
  private sleepNow(ctx?: SimContext): boolean | 'hold' {
    if (this.left || this.retired) return true; // inert / gone: nothing of it runs
    // the clip's clock counts this step whatever the Sim then does with it (see stepAnimClock)
    if (ctx) this.stepAnimClock(ctx);
    // the shared rule (src/mechanics/shared/rest.ts) needs the step's context: without it, never
    if (!ctx || this.neverSleeps || !this.squad || KING_OF_SQUAD.has(this.squad)) return false; // where it stands: never
    if (!this.atRestOwn(ctx)) return false;
    if (bodyNearby(ctx, this)) {
      this.squad.wake(); // SQUAD HOLD: a body close enough to touch a member wakes its whole cell
      return false;
    }
    const sq = this.squad;
    if (sprungGroups.has(sq)) return false;
    // THE GROUP, class-agnostic and from the CURRENT sim (the same membership body discovery uses): every living member
    // of its group at rest (memberAtRest: the member's own atRest(), else unaware and motionless); no fresh body of its
    // group lying unseen. Squad claims of members no longer in the sim are ignored (they are not in ctx.actors).
    for (const a of ctx.actors) {
      if (a === this || (a as { groupId?: number }).groupId !== this.groupId) continue;
      if (a.alive()) {
        if (!memberAtRest(a)) return false;
      } else if (this.unseenBody(a)) return false;
    }
    // SQUAD HOLD: its whole cell is held this step (Squad.holdNow: every member ready, nothing in the wake box) — the Sim
    // skips it at any distance; otherwise the distance tiers as before
    if (this.dormant && this.meter === 0 && sq.holdNow(ctx)) {
      // held: its own at-rest bookkeeping for this step, once (the Sim skips its update)
      this.heldTick(ctx);
      return 'hold';
    }
    return true;
  }
  /** A corpse of its group, fresh, that it has not seen (it is about to find it). */
  private unseenBody(a: Actor): boolean {
    // (his group first: the held ones ask this of every actor there is, on every step, and nearly all of them are of another)
    return (a as { groupId?: number }).groupId === this.groupId && !a.alive() && hasCorpse(a) && !a.corpseExpired() && !this.bodiesSeen.has(a.id) && !(a as { isGone?: () => boolean }).isGone?.();
  }
  /** The sim time of its last update() or heldTick(): each step's clocks advance exactly once, by one or the other. */
  private tickedAt = NaN;
  /** SQUAD HOLD is offered only from its second update on (its first update admits and places it). */
  private get dormant(): boolean {
    return this.updateCount > 0;
  }
  // ---------------------------------------------------------------- SQUAD HOLD (HoldMember)
  // STATED LIMITS (accepted by the lead from the bandit reviewer's read of a22783ee):
  //  - a dynamic solid (a gate leaf, a bar) moving NEAR a held grunt — not touching it — changes an internal steering
  //    output its update would have recomputed (Steering's wall memory); nothing of its view() or its events changes;
  //  - an already-hidden corpse's own clocks (deadTime, its finish hold) diverge from the full-rate game after the corpse
  //    expires (it is never drawn again).
  // Its passive drawn clock (animTime) is the same at full rate, dormant by distance and held: see stepAnimClock.
  /**
   * SQUAD HOLD (HoldMember): may this grunt be held this step — its own at-rest conditions (canSleep's, the support
   * included), its detection meter empty, its turn settled where its next update would leave it (a held guard faces
   * exactly where an updated one would), its idle a fixed point (a camp rester standing at its post would sit down on
   * its next update), no fresh body of its group unseen, its group not sprung, its feet ON terrain or on one of the level's
   * own solids and no dynamic solid touching its body (holdSupport). A King's henchman (KING_OF_SQUAD) never. (A body
   * close enough to touch it is its own canSleep's test: it wakes the cell.)
   */
  holdReady(): boolean {
    if (this.left || this.retired || this.dead) return true;
    // the step's context: the squad's (Squad.holdNow records it before asking any member)
    const ctx = this.squad?.lastContext as SimContext | null | undefined;
    if (!ctx || !this.squad || this.neverSleeps || KING_OF_SQUAD.has(this.squad) || sprungGroups.has(this.squad)) return false;
    if (this.meter !== 0 || this.topExit || !this.dormant) return false;
    if (!this.atRestOwn(null)) return false;
    if (!this.holdSupport(ctx)) return false;
    if (!this.lurking) {
      if (this.wantYaw !== this.postYaw) return false;
      if (this.rests && !this.seated) return false;
      if (!this.seated) {
        const d = angleDiff(this.yaw, this.wantYaw);
        const rate = BANDIT_AI.turnRate * FIXED_DT;
        if (wrapAngle(this.yaw + clamp(d, -rate, rate)) !== this.yaw) return false;
      }
    }
    for (const a of ctx.actors) if (a !== this && this.unseenBody(a)) return false;
    return true;
  }
  /**
   * SQUAD HOLD support: its feet ON terrain or on one of the level's own solids (within 0.02 m of its top), and no
   * dynamic solid (a gate's leaf, a lift, a bar) touching its body — a support or a wall that can change while it is held
   * would leave it standing in the air or inside it. Re-checked whenever it moved, the dynamic solids changed
   * (physics.dynamicVersion) or the level's solid list grew; cached otherwise.
   */
  private holdSupport(ctx: SimContext): boolean {
    const p = this.pos;
    // (#470 gate C, in front of the cache — checked on every call; the cache and its key exactly as on main)
    if (supportOnCap(ctx.physics, p.x, p.y, p.z, R, this.stand)) return false;
    const v = ctx.physics.dynamicVersion();
    const n = ctx.level.solids.length;
    const c = this.holdAt;
    if (c && c.x === p.x && c.y === p.y && c.z === p.z && c.v === v && c.n === n) return c.ok;
    const g = ctx.physics.groundHeight(p.x, p.z, p.y + 0.05, this.groundOut);
    let ok = Number.isFinite(g.y) && Math.abs(p.y - g.y) <= 0.02 && (g.solid === null || ctx.level.solids.includes(g.solid));
    if (ok) {
      const body = bodyBox({ pos: p, radius: R + 0.02, height: this.stand + 0.02 });
      for (const d of ctx.physics.dynamicSolids()) if (boxesOverlap(body, d.box)) ok = false;
    }
    this.holdAt = { x: p.x, y: p.y, z: p.z, v, n, ok };
    return ok;
  }
  private holdAt: { x: number; y: number; z: number; v: number; n: number; ok: boolean } | null = null;
  /**
   * SQUAD HOLD (HoldMember): its post grown by everything that reaches it before the next step's test — its sight
   * (seated or standing, unaware), the loudest sound it hears (× BANDIT.hearingMul), the body-discovery range, and a
   * lurker's trigger circle (with its band) and found radius; plus HOLD.travel.
   */
  growWakeBox(box: { min: Vec3; max: Vec3 } | null): { min: Vec3; max: Vec3 } {
    const hear = Math.max(STEALTH.noiseThicketSprint, STEALTH.noiseSprint, STEALTH.noiseLand, STEALTH.noiseImpact) * BANDIT.hearingMul + 1;
    const r = Math.max(this.visionRange(false), hear, BANDIT_AI.bodySightRange, BANDIT_AI.ambushFoundKeep + BANDIT_AI.ambushBand) + HOLD.travel;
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
    if (this.ambush && this.lurking) add(this.ambush.at, this.ambush.radius + BANDIT_AI.ambushBand + HOLD.travel);
    return b;
  }
  /**
   * SQUAD HOLD (HoldMember): the step's at-rest bookkeeping of a HELD grunt, run by its cell in place of update() —
   * exactly what update() changes for a grunt at rest with the player outside its wake box, in update()'s order: its
   * clock, its health and steering clocks, its wish cleared, the player's death (its stand-down), its
   * flourish / knockdown / flinch / cooldown clocks; a lurker's trigger step (lurk: the player is outside the trigger);
   * else its perception's bookkeeping (nothing seen or heard: the player's id and position noted, its last-seen clock)
   * and its idle (facing its post). Its integration at rest is a fixed point (no speed, settled on static ground, its turn
   * settled: holdReady); its animation clock runs.
   */
  heldTick(ctx: SimContext): void {
    if (this.left || this.retired || this.dead) return;
    if (this.tickedAt === ctx.time) return; // once per step: its update or this, never both
    this.tickedAt = ctx.time;
    const dt = ctx.dt;
    this.now = ctx.time;
    // (updateCount counts update() runs — the sleep tests' measure of work: a held step is not one)
    this.health.tick(dt);
    this.steer.clearOutputs();
    this.steer.tick(dt);
    this.wish = { x: 0, z: 0 };
    this.jumpWish = false;
    this.dropLimit = BANDIT_AI.maxDrop;
    const playerAlive = !!ctx.player && ctx.player.alive();
    if (this.playerWasAlive !== playerAlive) this.forgetStars(); // (at his death and at his return: a late star may have struck in between)
    if (this.playerWasAlive && !playerAlive) this.playerDown(ctx);
    this.playerWasAlive = playerAlive;
    this.flourish = Math.max(0, this.flourish - dt);
    this.kdImmune = Math.max(0, this.kdImmune - dt);
    this.flinchImmune = Math.max(0, this.flinchImmune - dt);
    if (this.action === 'none' && this.grounded) this.starFlinch = false; // (he stands again)
    if (this.action === 'none') this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.lurking || this.riseFrames > 0) {
      this.lurk(ctx);
      return;
    }
    // perceive, at rest outside every sense (its wake box): nothing seen or heard
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    this.seen = false;
    this.heard = false;
    this.playerId = p ? p.id : null;
    if (p && !this.ignorePlayer?.(p.pos)) this.prevPlayerPos = { ...p.pos };
    if (p && !this.ignorePlayer?.(p.pos)) this.lastLook.look(ctx.time);
    this.sinceSeen += dt;
    this.meter = Math.max(0, this.meter - NINJA.detectDrain * dt);
    this.idle(ctx);
    // (the clip's clock: already counted by its canSleep this step — stepAnimClock)
  }
  /**
   * K-SLEEP.1 — RestingActor.atRest (shared rest.ts): this bandit is doing NOTHING — its own canSleep conditions without
   * the group check, the body-clearance check and the where-it-stands policy (a post in a fort, a long-reach trigger, a
   * King's group: those keep IT awake, not a mate), so a squad-mate of any class can ask without recursion.
   */
  atRest(): boolean {
    return this.atRestOwn(null);
  }
  private atRestOwn(ctx: SimContext | null): boolean {
    if (!this.admitted || !this.squad || !this.placed) return false;
    // a timer whose expiry is visible keeps it awake: the hit flash
    if (this.health.flash01 > 0) return false;
    if (this.dead) return this.grounded && this.corpseExpired() && (!ctx || this.staticSupport(ctx));
    if (this.route !== null || this.aware !== 'unaware' || this.action !== 'none' || !this.grounded) return false;
    if (this.vel.x !== 0 || this.vel.z !== 0 || this.wish.x !== 0 || this.wish.z !== 0 || this.pushing || Math.abs(angleDiff(this.yaw, this.wantYaw)) > 1e-9) return false;
    if (this.flourish > 0 || this.shoutIn !== null || this.stim !== null || this.bodyAt !== null || this.meter > 0) return false;
    if (this.riseFrames > 0 || this.rearm || this.fleeTo || this.arriving || (this.lurking && this.found)) return false;
    if (!this.lurking && !this.seated) {
      if (ctx ? !this.atPost(ctx) : distXZ(this.pos, this.post) > 0.4) return false;
      // (its squad's hold asks without a world: a floor more than 1 m over or under its post's is not home either, or it would be held there)
      if (!ctx && Math.abs(this.pos.y - this.post.y) > 1 && this.findsWays()) return false;
    }
    return !ctx || this.staticSupport(ctx);
  }
  /**
   * K-SLEEP.1: it stands on STATIC support — terrain, or a solid of the level's own list (never a dynamic solid: a gate
   * seal, a lift). One ground query when it has settled, cached while it has not moved (the cache key is its feet
   * position): a guard at its post pays it once.
   */
  private supportAt: Vec3 | null = null;
  private supportStatic = false;
  private staticSupport(ctx: SimContext): boolean {
    const p = this.pos;
    // (#470 gate C, IN FRONT of the cache — checked on every call, the cache and its key exactly as on main: a slideTop cap
    //  under the footprint is no support; with nothing flagged near, a broad-phase compare and on to the cached answer)
    if (supportOnCap(ctx.physics, p.x, p.y, p.z, R, this.stand)) return false;
    const c = this.supportAt;
    if (c && c.x === p.x && c.y === p.y && c.z === p.z) return this.supportStatic;
    const g = ctx.physics.groundHeight(p.x, p.z, p.y + 0.05, this.groundOut);
    this.supportStatic = g.solid === null || ctx.level.solids.includes(g.solid);
    this.supportAt = { x: p.x, y: p.y, z: p.z };
    return this.supportStatic;
  }
  private readonly groundOut: { y: number; solid: Solid | null } = { y: 0, solid: null };
  /** Rejected by the admitted owner of its id: inert in every build (dev throws, production logs once). */
  rejectDuplicate(_ctx: SimContext, _ownerId?: number): void {
    if (this.left || this.retired || this.admitted) return;
    this.dead = true;
    this.left = true;
    duplicateFound('bandit', this.id, this.groupId);
  }
  private admit(ctx: SimContext): boolean {
    if (this.left || this.retired) return false;
    if (this.admitted && this.squad) return true;
    if (!this.admitted && !admitId(ctx, this)) {
      this.dead = true;
      this.left = true;
      duplicateFound('bandit', this.id, this.groupId);
      return false;
    }
    const sq = squadFor(ctx.physics, this.groupId);
    // K-SLEEP: a post inside a fort's courtyard, or a road ambush whose trigger reaches beyond SLEEP_REACH of its hide,
    // never sleeps (decided once: posts inside forts and triggers do not move)
    this.neverSleeps =
      (ctx.level.forts ?? []).some((f) => boxContains(f.courtyard, this.post)) ||
      (!!this.ambush && distXZ(this.ambushHome, this.ambush.at) + this.ambush.radius > BANDIT_AI.sleepTriggerReach);
    purgeStale(sq, ctx.actors);
    const w = windupsOf(sq);
    for (const id of [...w]) if (!sq.members.has(id) && id !== this.id) w.delete(id);
    w.delete(this.id);
    this.squad = sq;
    sq.join(this);
    this.admitted = true;
    return true;
  }
  /** Its squad, for a RELEASE — only while the roster entry under its id is this object (OBJECT-IDENTITY-safe: a late
   *  clean-up of an old instance strips nothing a fresh same-id one holds). */
  protected mine(): Squad | null {
    const s = this.squad;
    if (!s) return null;
    const m = s.members.get(this.id);
    return !m || m === this ? s : null;
  }

  // ---------------------------------------------------------------- update
  update(ctx: SimContext): void {
    if (!ctx.level.battles || !this.bound(ctx)) return this.step(ctx);
    const from = { ...this.pos };
    // (one who breaks runs out over it)
    this.steer.closed = this.fleeTo ? undefined : (this.steer.closed ?? this.closedTo(ctx.physics));
    this.keeps = !this.dead && standsBy(ctx.physics, this);
    this.askPlace(ctx);
    this.step(ctx);
    if (this.left || this.retired) return;
    keepOnSide(ctx, this.steer.closed, from, this, R, this.stand);
    if (this.evading() || this.starFlinch) this.mine()?.turn?.keep(this.id, ctx.time);
    this.settleTurn(ctx);
  }

  // ---------------------------------------------------------------- a battle (Level.battles; shared/battle.ts, shared/turn.ts)
  /** Has an edge, or a shared turn, anything to say to him: a member of a battle, or one whose class keeps to the edges? */
  private bound(ctx: SimContext): boolean {
    return !!battleOf(ctx.level, this.groupId) || keepsToEdge(ctx.physics, this);
  }
  /** Does the edge of a battle's ground lie between him and the player? (Without battles: no, at once.) */
  protected apart(ctx: SimContext, him: Actor | null): boolean {
    return edgeBetween(ctx, this, him);
  }
  /** closedGround, and on top of it the open act's arena (shared/battle.ts inArena): from inside no step leads out of it. */
  private closedTo(world: PhysicsWorld): Steering['closed'] {
    const closed = closedGround(world, this);
    return closed && ((from, x, z) => closed(from, x, z) || (!inArena(world, this, x, z, from.y) && inArena(world, this, from.x, from.z, from.y)));
  }
  /** Is x/z (at height `y`) beyond the open act's arena, and he inside it? No place of his own. */
  protected leavesArena(ctx: SimContext, x: number, z: number, y = this.pos.y): boolean {
    return !inArena(ctx.physics, this, x, z, y) && inArena(ctx.physics, this, this.pos.x, this.pos.z, this.pos.y);
  }
  /** `goal`, or where the straight line to it leaves the arena. (One who breaks runs out over it.) */
  private cutToArena(ctx: SimContext, goal: Vec3): Vec3 {
    if (this.fleeTo || !this.leavesArena(ctx, goal.x, goal.z, goal.y)) return goal;
    const { x, y, z } = this.pos;
    const on = (k: number): Vec3 => ({ x: x + (goal.x - x) * k, y: y + (goal.y - y) * k, z: z + (goal.z - z) * k });
    let k = 0;
    for (let half = 0.5; half > 0.005; half /= 2) {
      const q = on(k + half);
      if (inArena(ctx.physics, this, q.x, q.z, q.y)) k += half;
    }
    return on(k);
  }
  /** Are his own feet on the wrong side of his battle's edge, or beyond the open act's arena? */
  private strayed(ctx: SimContext): boolean {
    return wrongSide(ctx.physics, this, this.pos.x, this.pos.z) || !inArena(ctx.physics, this, this.pos.x, this.pos.z, this.pos.y);
  }
  /** Would a step to here take him over the edge? */
  protected barred(x: number, z: number): boolean {
    return !!this.steer.closed?.(this.pos, x, z);
  }
  /** On his way in, or, in a battle, out of it for good: no senses, no word, no blow of his. */
  protected sentOff(): boolean {
    return !!this.arriving || (!!this.fleeTo && !!this.squad?.turn);
  }
  /** Nothing tells him of the player now, his blows neither. */
  protected deaf(ctx: SimContext): boolean {
    return this.sentOff() || this.apart(ctx, ctx.player);
  }
  /** He begins no swing now, whatever the turn says. */
  private silent(ctx: SimContext): boolean {
    if (ctx.time < this.quietTo - 1e-9) return true;
    if (!ctx.level.battles || !this.bound(ctx)) return false;
    return this.keeps || !this.mayClose || this.deaf(ctx) || this.strayed(ctx);
  }
  /** (the lieutenant's: in the player's Berserk he wants no place) */
  protected wantsPlace(_ctx: SimContext): boolean {
    return true;
  }
  /** (the lieutenant's: his next swing answers a broken guard) */
  protected owes(): boolean {
    return false;
  }
  /** s a cut of this kind falls. */
  protected cutTime(_kind: 'slash' | 'sweep'): number {
    return SWING.active;
  }
  /** May he be near the player in this step? Asked once a step, before anything else in it. */
  private askPlace(ctx: SimContext): void {
    this.mayClose = true;
    const t = this.mine()?.turn;
    const p = ctx.player;
    if (!t || !p || !p.alive() || this.dead || this.aware !== 'alert' || this.keeps || this.sentOff() || this.lurking || this.riseFrames > 0) return;
    if (this.apart(ctx, p) || this.strayed(ctx)) return;
    if (!this.wantsPlace(ctx)) {
      // (a swing already warned of is finished first)
      if (this.action !== 'windup' && this.action !== 'active') t.drop(this.id, ctx.time);
      this.mayClose = false;
      return;
    }
    this.mayClose = t.mayPress(this.id, ctx.time, distXZ(this.pos, p.pos)) || !t.limit(ctx.time);
  }
  /** THE ONE PLACE WHERE HIS TURN ENDS: he holds it and is in no swing any more, whatever has ended that. */
  private settleTurn(ctx: SimContext): void {
    const t = this.mine()?.turn;
    if (!t) return;
    if (this.dead) t.drop(this.id, ctx.time);
    else if (t.mine(this.id) && this.action !== 'windup' && this.action !== 'active') t.end(this.id, ctx.time);
  }
  /** The battle calls him off: an open warning is over in this very call; a cut already falling still lands. */
  callOff(ctx: SimContext): void {
    if (this.action === 'windup') this.abortSwing(true);
    this.settleTurn(ctx);
  }
  /**
   * ARRIVING: from where he stands, outside the ground too, he walks to `to`, with no senses, no shout and no swing; a blow on the way is no
   * reason to stop. There (or where he can get no nearer) he is alert to the player, and begins no warning before `quietTo` (sim time).
   */
  walkIn(ctx: SimContext, to: Vec3, quietTo: number): void {
    if (!this.admit(ctx) || this.dead) return;
    this.abortSwing(true);
    this.mine()?.turn?.drop(this.id, ctx.time);
    this.shoutIn = null;
    this.flourish = 0;
    this.seated = false;
    this.lurking = false;
    this.riseFrames = 0;
    this.fleeTo = null;
    this.becomeUnaware(ctx);
    this.steer.resetEpisode();
    this.quietTo = quietTo;
    this.arriving = { to: { ...to }, near: Infinity, stuck: 0, until: ctx.time + BANDIT_AI.walkInMax };
  }
  /** One step of it. */
  private walksIn(ctx: SimContext, a: { to: Vec3; near: number; stuck: number; until: number }): void {
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    // (what perceive() keeps from step to step)
    this.heard = false;
    this.playerId = p ? p.id : null;
    if (p) this.prevPlayerPos = { ...p.pos };
    if (p) this.lastLook.look(ctx.time);
    this.sinceSeen += ctx.dt;
    if (this.action !== 'none') this.runAction(ctx); // (struck: the time on his back does not count as standing still)
    else {
      if (this.moveTo(ctx, a.to, BANDIT.chaseSpeed, BANDIT_AI.walkInNear) === 'blocked') this.steer.resetEpisode();
      const d = distXZ(this.pos, a.to);
      if (d < a.near - BANDIT_AI.wayHeadway) {
        a.near = d;
        a.stuck = 0;
      } else a.stuck += ctx.dt;
    }
    if (distXZ(this.pos, a.to) > BANDIT_AI.walkInNear && a.stuck < BANDIT_AI.walkInStuck - 1e-9 && ctx.time < a.until - 1e-9) return;
    this.arriving = null;
    this.wish = { x: 0, z: 0 };
    this.jumpWish = false;
    this.steer.resetEpisode();
    // (one posted off his own ground has no way back there: his post is where he was sent)
    if (wrongSide(ctx.physics, this, this.post.x, this.post.z)) {
      this.post = { ...a.to };
      Object.assign(this.topHome, a.to);
    }
    if (!p || this.apart(ctx, p)) return;
    this.becomeAlert(ctx, 'group', p.pos);
  }
  /** OUTSIDE HIS GROUND all the same (put there, thrown there), or beyond the open act's arena: straight back in, before anything else. */
  private comeIn(ctx: SimContext): boolean {
    let to = inArena(ctx.physics, this, this.pos.x, this.pos.z, this.pos.y) ? null : nearestInArena(ctx.physics, this, this.pos);
    if (to) this.turnsBack(ctx);
    const own = !to && wrongSide(ctx.physics, this, this.pos.x, this.pos.z) ? ownGround(ctx.level, this) : undefined;
    for (const b of own ?? []) {
      const mx = Math.min(0.3, (b.max.x - b.min.x) / 2);
      const mz = Math.min(0.3, (b.max.z - b.min.z) / 2);
      const q = { x: clamp(this.pos.x, b.min.x + mx, b.max.x - mx), y: this.pos.y, z: clamp(this.pos.z, b.min.z + mz, b.max.z - mz) };
      if (!to || distXZ(q, this.pos) < distXZ(to, this.pos)) to = q;
    }
    if (!to) return false;
    this.seated = false;
    this.leavesOff();
    this.dropHome(); // (a walk home begins afresh from in there)
    if (this.moveTo(ctx, to, BANDIT.chaseSpeed, 0.1) === 'blocked') this.steer.resetEpisode();
    return true;
  }
  /** (the lieutenant's: he is on his way back into the arena) */
  protected turnsBack(_ctx: SimContext): void {}
  /** STANDING BY: at his post, his eyes on the player once he knows of him, nothing begun. */
  private keepPost(ctx: SimContext): boolean {
    if (!this.keeps || this.aware === 'unaware') return false;
    this.leavesOff();
    if (distXZ(this.pos, this.post) > 0.4 && this.moveTo(ctx, this.post, BANDIT.walkSpeed, 0.3) === 'blocked') this.steer.resetEpisode();
    const at = this.aware === 'suspicious' ? (this.bodyAt ?? this.stim) : (this.target(ctx)?.at ?? this.lastKnown);
    if (at) this.wantYaw = yawToward(this.pos, at);
    // (his doubt, or his search, ends here as it would out there)
    if (this.aware === 'suspicious' && (this.suspTime += ctx.dt) >= NINJA.suspiciousTime) this.becomeUnaware(ctx);
    else if (this.aware === 'searching' && (this.searchT += ctx.dt) >= NINJA.searchTime) this.becomeUnaware(ctx);
    return true;
  }
  /** The player is beyond the edge: he stands and looks after him until he has lost him (perceive). */
  private looksAfter(): void {
    this.leavesOff();
    if (this.lastKnown) this.wantYaw = yawToward(this.pos, this.lastKnown);
  }
  /** What he was about in the chase is over. */
  private leavesOff(): void {
    this.releaseMelee();
    this.dropWay();
    this.resetStuck();
    this.detour = null;
    this.holdAnchor = null;
  }
  /**
   * NO PLACE NEAR THE PLAYER FOR HIM NOW (SharedTurn.mayPress): he holds between ringMin and ringMax m from him, on foot, facing him, and where
   * nothing solid is between them. True: this step's walking is done.
   */
  protected holdsRing(ctx: SimContext, at: Readonly<Vec3> | null): boolean {
    if (this.mayClose || !at) return false;
    const A = BANDIT_AI;
    this.leavesOff();
    const d = distXZ(this.pos, at);
    // (half a metre in, or one, before he stops: or he would take a step at every one of the player's)
    this.ringGo = d < A.ringMin + (this.ringGo === 'back' ? 0.5 : 0) ? 'back' : d > A.ringMax - (this.ringGo === 'on' ? 1 : 0) ? 'on' : null;
    if (this.ringGo === 'back') this.backsOff(ctx, at);
    else if (this.ringGo === 'on') {
      const to = { ...at }, wp = this.order ? this.chaseGoal(ctx, to) : to;
      if (this.moveTo(ctx, wp, BANDIT.chaseSpeed, wp === to ? A.ringMax - 1 : 0.4) === 'blocked') this.steer.resetEpisode();
    } else if (!this.clearFrom(ctx, this.pos, at)) {
      if (ctx.time >= this.ringAt) {
        this.ringAt = ctx.time + 0.5;
        this.ringSpot = this.openSpot(ctx, at, d);
      }
      if (this.ringSpot && this.moveTo(ctx, this.ringSpot, BANDIT.walkSpeed, 0.3) !== 'moving') this.ringSpot = null;
    }
    this.wantYaw = yawToward(this.pos, at);
    return true;
  }
  /** Away from him at walking speed: straight back, else to a side, as far as there is footing and ground of his. */
  private backsOff(ctx: SimContext, at: Readonly<Vec3>): void {
    const back = yawToward(at, this.pos);
    for (const a of [0, 25, 50, 75, 90])
      for (const s of a ? [this.ringSide, -this.ringSide] : [this.ringSide]) {
        const y = back + s * deg(a);
        const dir = { x: Math.sin(y), y: 0, z: Math.cos(y) };
        if (!this.pathOk(ctx, dir) || !this.bodyFreeAhead(ctx, dir)) continue;
        this.ringSide = s;
        const v = this.pace(ctx, BANDIT.walkSpeed);
        this.wish = { x: dir.x * v, z: dir.z * v };
        return;
      }
  }
  /** Nothing solid between a body at `q` and the player at `at`? */
  private clearFrom(ctx: SimContext, q: Readonly<Vec3>, at: Readonly<Vec3>): boolean {
    return ctx.physics.lineOfSight(setV(LOS_A, q.x, q.y + BANDIT_AI.eyeHeight, q.z), setV(LOS_B, at.x, at.y + CHEST, at.z));
  }
  /** The place on the ring nearest round to his own from which he sees the player. */
  private openSpot(ctx: SimContext, at: Readonly<Vec3>, d: number): Vec3 | null {
    const own = yawToward(at, this.pos);
    for (let a = 15; a <= 105; a += 15)
      for (const s of [this.ringSide, -this.ringSide])
        for (const r of [d, BANDIT_AI.ringMin + 1, BANDIT_AI.ringMax - 1]) {
          const b = own + s * deg(a);
          const q = standable(ctx.physics, at.x + Math.sin(b) * r, at.z + Math.cos(b) * r, this.pos.y, R, this.stand);
          if (q && !this.barred(q.x, q.z) && this.clearFrom(ctx, q, at)) return q;
        }
    return null;
  }

  /** One step of his own, in a battle or not. */
  private step(ctx: SimContext): void {
    const dt = ctx.dt;
    if (!this.placed) {
      this.placed = true;
      placeOnGround(ctx.physics, this.pos, R);
    }
    this.now = ctx.time;
    this.tickedAt = ctx.time;
    this.updateCount++;
    // GONE (despawned / fled / vault called off): fully inert — the Sim removes it after this step's actor loop.
    if (!this.admit(ctx)) return;
    this.squad!.join(this);
    this.health.tick(dt);
    this.steer.clearOutputs();
    this.steer.tick(dt);
    this.wished = this.wish.x !== 0 || this.wish.z !== 0;
    this.wish = { x: 0, z: 0 };
    this.jumpWish = false;
    this.dropLimit = BANDIT_AI.maxDrop;
    if (this.dead) {
      this.deadTime += dt;
      // K-FINISH: an executed bandit holds the 'finished' pose IN PLACE (an airborne one too: no fall, no drift) for
      // REWARD.finisher.duration, then drops like any corpse
      if (this.finishedHold > 0) this.finishedHold = Math.max(0, this.finishedHold - dt);
      else if (!this.left) this.integrate(ctx);
      this.updateAnim(dt);
      return;
    }
    const playerAlive = !!ctx.player && ctx.player.alive();
    if (this.playerWasAlive !== playerAlive) this.forgetStars(); // (at his death and at his return: a late star may have struck in between)
    if (this.playerWasAlive && !playerAlive) this.playerDown(ctx);
    this.playerWasAlive = playerAlive;
    this.flourish = Math.max(0, this.flourish - dt);
    this.kdImmune = Math.max(0, this.kdImmune - dt);
    this.flinchImmune = Math.max(0, this.flinchImmune - dt);
    if (this.action === 'none' && this.grounded) this.starFlinch = false; // (he stands again)
    if (this.action === 'none') this.cooldown = Math.max(0, this.cooldown - dt);
    this.hung = hangsNow(ctx);
    this.seen = false; // UNSEEN THROW: true only from THIS step's own perception (none while it flees, lies in wait or vaults)
    if (this.fleeTo) {
      // fleeing: no senses, no shouts, no swings — run for the exit, then leave
      if (this.action === 'none') {
        const r = this.moveTo(ctx, this.fleeTo, BANDIT.chaseSpeed, 0.6);
        if (r !== 'moving' || ctx.time >= this.fleeUntil) {
          this.despawn();
          this.updateAnim(dt);
          return;
        }
      } else this.runAction(ctx);
      this.integrate(ctx);
      this.updateAnim(dt);
      return;
    }
    if (this.arriving) {
      this.walksIn(ctx, this.arriving);
      this.integrate(ctx);
      this.updateAnim(dt);
      return;
    }
    if (this.lurking || this.riseFrames > 0) {
      this.lurk(ctx);
      this.integrate(ctx);
      this.updateAnim(dt);
      return;
    }
    // LETS GO: on his way home none of what follows runs (no senses, no shout, no fight, none of their timers)
    // (a battle's ground takes the place of his own leash)
    if (this.letGo && (!this.squad!.turn || heldGround(ctx.physics, this) === null) && this.lettingGo(ctx, this.letGo)) {
      this.integrate(ctx);
      this.updateAnim(dt);
      return;
    }
    if (this.action !== 'vault') this.perceive(ctx);
    this.trackLedge(ctx);
    if (this.shoutIn !== null) {
      this.shoutIn -= dt;
      if (this.shoutIn <= 0) this.shout(ctx);
    }
    if (this.action !== 'none') this.runAction(ctx);
    else if (this.squad!.turn && (this.comeIn(ctx) || this.keepPost(ctx))) this.flourish = 0;
    else if (this.flourish > 0) {
      if (this.lastKnown) this.wantYaw = yawToward(this.pos, this.lastKnown);
    } else {
      switch (this.aware) {
        case 'unaware':
          this.idle(ctx);
          break;
        case 'suspicious':
          this.investigate(ctx);
          break;
        case 'alert':
          if (!this.slipsStar(ctx)) this.combat(ctx);
          break;
        case 'searching':
          this.search(ctx);
          break;
      }
    }
    this.integrate(ctx);
    this.updateAnim(dt);
  }

  private visionRange(alertish: boolean): number {
    return (alertish ? BANDIT_AI.visionRangeAlert : BANDIT.visionRange) * (this.seated ? BANDIT_AI.sitVisionMul : 1);
  }

  /** Hears the player: its noise radius × BANDIT.hearingMul (× sitHearingMul while seated) reaches its head. */
  private hears(ctx: SimContext, p: Actor): boolean {
    if (this.apart(ctx, p)) return false; // (canSee asks the same itself)
    const r = stealthOf(p).noiseRadius * BANDIT.hearingMul * (this.seated ? BANDIT_AI.sitHearingMul : 1);
    if (r <= 0) return false;
    const b = p.bounds();
    const c = { x: (b.min.x + b.max.x) / 2, y: (b.min.y + b.max.y) / 2, z: (b.min.z + b.max.z) / 2 };
    return Math.hypot(c.x - this.pos.x, c.y - this.pos.y - 1, c.z - this.pos.z) <= r;
  }

  private perceive(ctx: SimContext): void {
    const dt = ctx.dt;
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    this.seen = false;
    this.heard = false;
    this.playerId = p ? p.id : null;
    this.order = drillOrder(this);
    // standing down after its King's latched reset (K8a.5): the player he could not reach is not pursued from home
    if (!p || this.ignorePlayer?.(p.pos)) {
      this.sinceSeen += dt;
      if (this.action === 'windup' || this.action === 'active') this.abortSwing(true);
      if (this.aware !== 'alert') this.meter = Math.max(0, this.meter - NINJA.detectDrain * dt);
      if (this.aware === 'alert' && this.sinceSeen >= NINJA.trackGrace + NINJA.loseSightTime) this.becomeSearching(ctx);
      return;
    }
    const was = this.lastLook.look(ctx.time) ?? this.prevPlayerPos, jumped = !!was && dist3(was, p.pos) > BANDIT_AI.respawnJump;
    this.prevPlayerPos = { ...p.pos };
    if (jumped) this.forgetStars();
    if (jumped && this.aware === 'alert') this.becomeSearching(ctx);
    const alertish = this.aware === 'alert' || this.aware === 'searching';
    const s: Sighting = canSee(ctx, this, p, {
      range: this.visionRange(alertish),
      halfAngleDeg: this.seated ? BANDIT_AI.sitHalfAngleDeg : BANDIT_AI.visionHalfAngleDeg,
      upDeg: alertish ? BANDIT_AI.alertUpDeg : BANDIT_AI.visionUpDeg,
      downDeg: NINJA.visionDownDeg,
      eyeHeight: this.seated ? 1.0 : BANDIT_AI.eyeHeight,
    });
    this.heard = this.hears(ctx, p);
    // OPEN CAMP (arena 1): while its King is engaged a henchman always knows where a DETECTABLE player is — sight lost
    // never sends it searching or home (a Phased / invisible player: it searches round his last known position)
    const tracked = !!this.pursuingKing() && !isPhased(p) && !stealthOf(p).untargetable;
    if (tracked && this.aware !== 'alert' && !this.lurking && this.action !== 'vault') this.becomeAlert(ctx, 'boss', p.pos);
    const sent = !!this.order && (this.order.last || (this.order.close && alertish)) && !this.apart(ctx, p) && !isPhased(p) && !stealthOf(p).untargetable;
    if (s.seen) {
      this.seen = true;
      if (this.rearInquiry) this.rearInquiry = 'seen';
      this.meter = Math.min(1, this.meter + detectionRate(s, p, NINJA) * dt);
      this.sinceSeen = 0;
      this.know(p.pos, ctx.time);
      if (this.aware === 'alert') this.squad?.share(p.pos, ctx.time, 3);
    } else if (tracked) {
      this.seen = true;
      this.sinceSeen = 0;
      this.know(p.pos, ctx.time);
    } else {
      this.sinceSeen += dt;
      if (this.aware !== 'alert') this.meter = Math.max(0, this.meter - NINJA.detectDrain * dt);
    }
    const told = !this.seen && (sent ? { ...p.pos } : alertish && !this.apart(ctx, p) && this.toldAbove(ctx));
    if (told) this.know(told, ctx.time, BANDIT_KNOW.relayed);
    // (as the yard's word ends he has the usual time to see the player for himself, or he would start searching in that very step)
    if (told && sent) this.sinceSeen = Math.min(this.sinceSeen, NINJA.trackGrace + ctx.dt);
    if (this.seen) this.unseenThrow.saw(); // UNSEEN THROW: he saw him (or his King's pursuit made him know)
    switch (this.aware) {
      case 'unaware':
      case 'suspicious':
        if (this.meter >= 1) this.becomeAlert(ctx, 'sight', p.pos);
        else if (told) this.becomeAlert(ctx, 'group', told); // (one of the yard's last: he comes, whatever he was at)
        else if (s.seen && this.meter >= NINJA.suspiciousAt) this.becomeSuspicious(ctx, p.pos, 'sight');
        else if (this.heard) {
          if (this.aware === 'unaware' && !s.seen && inRearArc(this, p) && !isMajorEnemy(this)) {
            this.startleUntil = ctx.time + REAR_STARTLE;
            this.rearInquiry = 'heard';
          }
          this.becomeSuspicious(ctx, p.pos, 'noise');
        }
        else this.discoverBodies(ctx);
        break;
      case 'alert':
        if (!s.seen && this.heard) this.know(p.pos, ctx.time, BANDIT_KNOW.heard);
        // (on a way up to him it walks on though the tower itself hides him: the way ends, or is given up, soon enough)
        if (this.sinceSeen >= NINJA.trackGrace + NINJA.loseSightTime && (this.action === 'none' || this.action === 'recover') && !this.pursuingKing() && !this.way && !told) this.becomeSearching(ctx);
        break;
      case 'searching':
        if (s.seen) this.becomeAlert(ctx, 'sight', p.pos);
        else if (told) this.becomeAlert(ctx, 'group', told);
        else if (this.heard) {
          this.know(p.pos, ctx.time, BANDIT_KNOW.heard);
          this.searchT = 0;
          this.arrived = false;
        }
        break;
    }
  }

  /** Where a mate sees him THIS step, standing out of reach above it: from under a roof it cannot see him itself, and would give him
   *  up while its mate fights him up there. (A jump is no place to stand: on the level nothing changes.) */
  private toldAbove(ctx: SimContext): Vec3 | false {
    const sq = this.squad;
    const c = sq?.center;
    if (!c || ctx.time - sq.centerTime > 1.5 * ctx.dt || c.y - this.pos.y <= BANDIT_AI.overhead || !this.findsWays()) return false;
    return c.y - groundTopY(ctx.physics, c.x, c.z, c.y + 0.05) <= 0.05 ? c : false;
  }
  /** A squad-mate's corpse in view (any class with a corpse) → suspicious, walk to it; arriving raises the alarm. */
  private discoverBodies(ctx: SimContext): void {
    if (this.bodyAt) return;
    const eye = { x: this.pos.x, y: this.pos.y + BANDIT_AI.eyeHeight, z: this.pos.z };
    const f = forwardFromYaw(this.yaw);
    for (const a of ctx.actors) {
      if (a === this || a.alive() || !hasCorpse(a) || a.groupId !== this.groupId || a.corpseExpired() || this.bodiesSeen.has(a.id)) continue;
      if ((a as { isGone?: () => boolean }).isGone?.()) continue;
      const c = { x: a.pos.x, y: a.pos.y + 0.3, z: a.pos.z };
      const dx = c.x - eye.x;
      const dz = c.z - eye.z;
      const flat = Math.hypot(dx, dz);
      if (Math.hypot(dx, c.y - eye.y, dz) > BANDIT_AI.bodySightRange) continue;
      const half = this.seated ? BANDIT_AI.sitHalfAngleDeg : BANDIT_AI.visionHalfAngleDeg;
      if (flat > 0.3 && (dx * f.x + dz * f.z) / flat < Math.cos(deg(half))) continue;
      if (!ctx.physics.lineOfSight(eye, c)) continue;
      this.bodiesSeen.add(a.id);
      this.bodyAt = { ...a.pos };
      this.becomeSuspicious(ctx, a.pos, 'body');
      return;
    }
  }

  private shout(ctx: SimContext): void {
    this.shoutIn = null;
    const at = this.lastKnown ?? this.pos;
    const observedAt = this.lastKnown ? this.lastKnownTime : ctx.time;
    this.squad?.share(at, observedAt, 0);
    for (const a of ctx.actors) {
      if (a === this || !a.alive() || !isEnemyActor(a) || a.groupId !== this.groupId) continue;
      if (dist3(a.pos, this.pos) > NINJA.groupAlertRange) continue;
      if (a instanceof NinjaActor || a instanceof BanditActor) a.relay(ctx, at, observedAt);
      else a.notice(ctx, at, 'group');
    }
  }

  // ---------------------------------------------------------------- on foot
  protected moveTo(ctx: SimContext, goal: Vec3, speed: number, arrive: number): SteerResult {
    goal = this.cutToArena(ctx, goal);
    this.dropLimit = this.comeDownLimit(ctx);
    if (hazardFor(ctx.physics, this.pos, R, this.stand)) {
      // standing in a hazard (knocked there, spawned there): the steerer refuses every probe — walk straight out
      const dx = goal.x - this.pos.x;
      const dz = goal.z - this.pos.z;
      const l = Math.hypot(dx, dz);
      if (l <= arrive) return 'arrived';
      const v = walkerSpeed(ctx, this.pos, speed);
      this.wish = { x: (dx / l) * v, z: (dz / l) * v };
      this.wantYaw = Math.atan2(dx, dz);
      return 'moving';
    }
    // B2: the steerer's own probes accept drops its motor refuses (STEER.maxDrop 6 m vs BANDIT_AI.maxDrop). When THE
    // motor rule refuses the straight line to the goal, it follows the edge itself: the first direction (by angle from the
    // goal) on a committed side that the motor rule accepts; no way on that side for edgeFlipAfter s → the other side once,
    // then it gives up ('blocked': the caller re-paths / skips the waypoint). Every refusal is also fed to the steerer
    // as a blocking contact facing it.
    const dx = goal.x - this.pos.x;
    const dz = goal.z - this.pos.z;
    const gd = Math.hypot(dx, dz);
    if (gd <= arrive) {
      this.edge = null;
      return this.steerTo(ctx, goal, speed, arrive);
    }
    const g = { x: dx / gd, y: 0, z: dz / gd };
    if (!this.grounded || this.pathOk(ctx, g, gd)) {
      if (this.edge) this.steer.resetEpisode(); // round the edge: a fresh steering episode (its old give-up is stale)
      this.edge = null;
      const r = this.steerTo(ctx, goal, speed, arrive);
      const l = Math.hypot(this.wish.x, this.wish.z);
      if (r === 'blocked' && this.grounded && this.outFromUnder(ctx, g, speed)) return 'moving';
      if (r !== 'moving' || l < 1e-6 || !this.grounded) return r;
      const dir = { x: this.wish.x / l, y: 0, z: this.wish.z / l };
      if (this.pathOk(ctx, dir, gd)) return r;
      this.reject(ctx, dir); // the steerer's detour leads off an edge: fall through to the edge-follow
    } else this.reject(ctx, g);
    if (!this.edge || distXZ(this.edge.goal, goal) > 1) this.edge = { goal: { ...goal }, side: this.pickSide(ctx, g), stuck: 0, flips: 0 };
    const e = this.edge;
    const base = Math.atan2(g.x, g.z);
    let dir: Vec3 | null = null;
    for (let a = 20; a <= 170; a += 10) {
      const y = base + e.side * deg(a);
      const d = { x: Math.sin(y), y: 0, z: Math.cos(y) };
      if (this.pathOk(ctx, d) && this.bodyFreeAhead(ctx, d)) {
        dir = d;
        break;
      }
    }
    if (!dir || Math.hypot(this.vel.x, this.vel.z) < 0.3) e.stuck += ctx.dt;
    else e.stuck = 0;
    if (e.stuck >= BANDIT_AI.edgeFlipAfter) {
      e.stuck = 0;
      if (e.flips++ >= 1) {
        this.wish = { x: 0, z: 0 };
        return 'blocked';
      }
      e.side = -e.side as 1 | -1;
    }
    if (!dir) {
      this.wish = { x: 0, z: 0 };
      this.jumpWish = false;
      return 'moving';
    }
    const v = this.pace(ctx, speed);
    this.wish = { x: dir.x * v, z: dir.z * v };
    this.jumpWish = false;
    this.wantYaw = Math.atan2(dir.x, dir.z);
    return 'moving';
  }

  /**
   * COMING DOWN (the user: "when on a ledge, it looks like barbarians cant come back down"): its steerer JUMPS it onto
   * anything up to JUMP_CLEARANCE (≈ 1.82 m), but its footing rule refused every drop over maxDrop (1.5 m) — a block
   * between the two took it up and kept it there. It is ON A LEDGE once it has STOOD more than a swing's height above the
   * player it is after for ledgeAfter s (not while it jumps a crate), until it stands level with him again or he is no
   * longer its quarry. Only then does anything differ from its ordinary footing: it may step off a SOLID by any drop it
   * could jump back up (it never jumps a terrain bank: none there), and with him within comeDownReach a deeper one, at most
   * maxDrop past his own level and never over the blades' limit (STEER.maxDrop). Hazards are refused as ever.
   */
  private trackLedge(ctx: SimContext): void {
    if (!this.grounded) {
      if (!this.ledged) this.ledgeT = 0; // (a hop starts the count again; a descent under way is not broken off)
      return;
    }
    const up = this.preyBelow(ctx) > BANDIT_AI.swingDy;
    this.ledgeT = up ? this.ledgeT + ctx.dt : 0;
    this.ledged = up && this.ledgeT >= BANDIT_AI.ledgeAfter - 1e-9;
  }
  private comeDownLimit(ctx: SimContext): number {
    if (!this.ledged) return BANDIT_AI.maxDrop;
    const p = ctx.player;
    const deep = p && distXZ(this.pos, p.pos) <= BANDIT_AI.comeDownReach ? Math.min(STEER.maxDrop, this.preyBelow(ctx) + BANDIT_AI.maxDrop) : 0;
    return Math.max(this.onSolid ? JUMP_CLEARANCE : BANDIT_AI.maxDrop, deep, this.triedUp() ? BANDIT_AI.ledgeDrop : 0);
  }
  /** Is `at` on the floor he stands on, or last stood on? */
  private sameFloor(at: Readonly<Vec3>): boolean {
    return Math.abs(this.stoodY - at.y) <= MOVE.stepHeight && distXZ(this.pos, at) <= BANDIT_AI.wayMoved;
  }
  /** Has his way up from the floor he stands on failed ledgeTries times? */
  private triedUp(): boolean {
    if (this.failedUp && this.grounded && !this.sameFloor(this.failedUp.at)) this.failedUp = null; // (he has got away from there)
    return BANDIT_TEST.hang && !!this.failedUp && this.failedUp.n >= BANDIT_AI.ledgeTries;
  }
  /** His way `w` is over, by `r`. Counted if it led UP from a solid's top and it was his own legs that failed: no shove. (Only one who finds ways
   *  of his own: never the lieutenant.) */
  private failsUp(ctx: SimContext, w: Way, r: 'end' | 'off' | 'stuck'): void {
    if (r === 'end' || (r === 'off' && ctx.time - this.pushedAt < BANDIT_AI.wayPushed)) return;
    if (!this.onSolid || !this.findsWays() || w.path[w.i].y <= this.stoodY + MOVE.stepHeight) return;
    if (this.failedUp && this.sameFloor(this.failedUp.at)) this.failedUp.n++;
    else this.failedUp = { at: { x: this.pos.x, y: this.stoodY, z: this.pos.z }, n: 1 };
  }
  /** ON A LEDGE HIS WAY UP DOES NOT LEAD OFF, the player below him: he would jump at the deck's edge and fall back for good. He steps down at the
   *  nearest edge instead, and goes on from the ground. True: this step's walking is that. */
  private stepsDown(ctx: SimContext, t: { actor: Actor; at: Vec3 } | null): boolean {
    const tp = t ? t.at : this.lastKnown;
    if (!tp || !this.ledged || !this.triedUp()) {
      this.offTo = null;
      return false;
    }
    if (this.offTo && ctx.time >= this.offTo.until) this.offTo = null;
    if (!this.offTo) {
      if (ctx.time < this.offNext) return false;
      if (this.grounded) {
        this.offNext = ctx.time + BANDIT_AI.wayRetry;
        const q = this.wayDown(ctx, tp);
        if (!q) return false;
        this.offTo = { at: q, until: ctx.time + BANDIT_AI.wayGiveUp + distXZ(this.pos, q) / BANDIT.walkSpeed };
      }
    }
    this.dropWay();
    this.releaseMelee();
    if (this.offTo) this.stepOff(ctx, this.offTo.at, BANDIT.walkSpeed);
    else {
      this.wish = { x: 0, z: 0 }; // (still in the air from his last jump: first he comes down)
      this.jumpWish = false;
    }
    this.wantYaw = yawToward(this.pos, tp);
    return true;
  }
  /** How far below it the player it is AFTER stands now: seen or heard this step, or lost for no longer than trackGrace and
   *  still about where it lost him (a block's edge hides him from it). 0 otherwise: searching, going home, he is elsewhere. */
  private preyBelow(ctx: SimContext): number {
    const p = this.aware === 'alert' ? this.target(ctx)?.actor : null;
    if (!p) return 0;
    if (!this.seen && !this.heard && (!this.lastKnown || distXZ(p.pos, this.lastKnown) > BANDIT_AI.holdMoved)) return 0;
    return Math.min(this.stoodY, this.pos.y) - p.pos.y;
  }
  /** COMING DOWN: the nearest free floor beside the player at `tp`, on his level, that nobody stands on and that it can
   *  walk off to in a straight line (its own footing rule all the way); null when there is none. */
  private landingBeside(ctx: SimContext, tp: Vec3): Vec3 | null {
    this.dropLimit = this.comeDownLimit(ctx);
    const base = Math.atan2(this.pos.x - tp.x, this.pos.z - tp.z);
    let best: Vec3 | null = null;
    let bestD = Infinity;
    for (const r of [1.4, 2.2])
      for (let a = 0; a < 360; a += 30) {
        const q = standable(ctx.physics, tp.x + Math.sin(base + deg(a)) * r, tp.z + Math.cos(base + deg(a)) * r, tp.y, R, this.stand);
        if (!q || this.pos.y - q.y <= BANDIT_AI.swingDy) continue; // (not the ledge itself)
        const d = distXZ(this.pos, q);
        if (d >= bestD || ctx.actors.some((o) => o !== this && o.alive() && distXZ(o.pos, q) < 2 * R + 0.1 && Math.abs(o.pos.y - q.y) < this.stand)) continue;
        if (!this.clearWayDown(ctx, q, tp)) continue;
        best = q;
        bestD = d;
      }
    return best;
  }
  /** The straight way to `q` keeps its footing rule, its body free of solids and clear of the player at `tp`, and really
   *  leads DOWN: stepping there from up here it comes to rest at `q`, not on a deck that runs on above it. */
  private clearWayDown(ctx: SimContext, q: Vec3, tp: Vec3): boolean {
    if (Math.abs(ctx.physics.groundHeight(q.x, q.z, this.pos.y + MOVE.stepHeight + 0.05).y - q.y) > 0.1) return false;
    // … and its whole body falls clear there: no corner of it still rests on the ledge's lip
    if (!ctx.physics.isFree(bodyBox({ pos: { x: q.x, y: q.y + 0.05, z: q.z }, radius: R + 0.02, height: this.pos.y - q.y + 0.5 }))) return false;
    const l = distXZ(this.pos, q);
    const n = Math.max(1, Math.ceil(l / 0.25));
    const start = distXZ(this.pos, tp);
    for (let i = 1; i <= n; i++) {
      const x = this.pos.x + ((q.x - this.pos.x) * i) / n;
      const z = this.pos.z + ((q.z - this.pos.z) * i) / n;
      if (!this.supported(ctx, this.pos, x, z) || this.barred(x, z)) return false;
      if (!ctx.physics.isFree(bodyBox({ pos: { x, y: this.pos.y + 0.05, z }, radius: R * 0.9, height: this.stand - 0.1 }))) return false;
      if (Math.hypot(x - tp.x, z - tp.z) < Math.min(start, 2 * R) - 0.05) return false;
    }
    return true;
  }
  /** Walk off to the landing `q` below: done only once it has really LEFT the edge. Its body is held up by the lip until it
   *  is a whole radius past it, so near `q` it walks on, straight at it, where a walk would count as arrived. */
  private stepOff(ctx: SimContext, q: Vec3, speed: number): SteerResult {
    const r = this.moveTo(ctx, q, speed, 0.2);
    if (r !== 'arrived' || !this.grounded || this.pos.y - q.y <= BANDIT_AI.swingDy) return r;
    const dx = q.x - this.pos.x;
    const dz = q.z - this.pos.z;
    const l = Math.hypot(dx, dz);
    if (l < 1e-3) return r;
    const v = Math.min(BANDIT_AI.windupShuffle, l / ctx.dt);
    this.wish = { x: (dx / l) * v, z: (dz / l) * v };
    this.jumpWish = false;
    return 'moving';
  }
  /** COMING DOWN, no landing beside him (he stands under the deck it is on, say): the nearest edge it can walk straight to
   *  and step off, out to comeDownReach — the point just past it. Asked once per detour, not every step. */
  private wayDown(ctx: SimContext, tp: Vec3): Vec3 | null {
    this.dropLimit = this.comeDownLimit(ctx);
    let best: Vec3 | null = null;
    let bestD = Infinity;
    for (let a = 0; a < 360; a += 22.5) {
      const dx = Math.sin(deg(a));
      const dz = Math.cos(deg(a));
      for (let d = 0.5; d < Math.min(bestD, BANDIT_AI.comeDownReach); d += 0.5) {
        const x = this.pos.x + dx * d;
        const z = this.pos.z + dz * d;
        if (!this.supported(ctx, this.pos, x, z) || this.barred(x, z)) break;
        const g = ctx.physics.groundHeight(x, z, this.pos.y + MOVE.stepHeight + 0.05).y;
        if (this.pos.y - g <= BANDIT_AI.swingDy) continue; // (still up)
        const q = standable(ctx.physics, x, z, g, R, this.stand);
        if (q && this.clearWayDown(ctx, q, tp)) {
          best = q;
          bestD = d;
          break;
        }
      }
    }
    return best;
  }
  /**
   * The speed it really makes when it asks for `speed`: its own variance, then — LAST, so nothing is multiplied on after
   * it — dense growth's limit for the gait it asked for (walkerSpeed's gait rule). A quick bandit never outruns the limit;
   * a slow one is as much slower than it as it is in the open. Clear of dense growth: speed × variance, as ever.
   * On its feet in WATER it is as slow as the player (water.ts); growth in the water: the lower of the two, as for him.
   * (Only one with a border: bordered.)
   */
  protected pace(ctx: SimContext, speed: number): number {
    const k = this.variance.speed;
    const wade = this.grounded && this.bordered() ? wadeSpeed(ctx.physics, this.pos) : 1;
    if (wade < 1) return Math.min(this.dryPace(ctx, speed), speed * k * wade);
    return this.dryPace(ctx, speed);
  }
  private dryPace(ctx: SimContext, speed: number): number {
    const k = this.variance.speed;
    if (k <= 1) return walkerSpeed(ctx, this.pos, speed) * k;
    const depth = denseDepth(ctx, this.pos);
    return depth > 0 ? denseSpeed(speed * k, speed <= MOVE.walkSpeed + 0.25 ? MOVE.dense.walk : MOVE.dense.run, depth) : speed * k;
  }
  /** The plain steerer (walls, jumps, hazards), with the motor's refusals as extra blocking contacts. */
  private steerTo(ctx: SimContext, goal: Vec3, speed: number, arrive: number): SteerResult {
    this.steer.observeWalls(this.contacts());
    const r = this.steer.seek(ctx.physics, { pos: this.pos, vel: this.vel, grounded: this.grounded }, goal, this.pace(ctx, speed), arrive, ctx.dt, !!this.squad?.turn); // (a member's: whoever only lives in a level with a battle walks as ever)
    this.wish = { x: this.steer.wish.x, z: this.steer.wish.z };
    this.jumpWish = this.steer.jump;
    if (this.steer.moveYaw !== null) this.wantYaw = this.steer.moveYaw;
    return r;
  }

  /** The side (±1) whose first motor-acceptable direction is nearer the goal direction (ties: the steerer's side). */
  private pickSide(ctx: SimContext, g: Vec3): 1 | -1 {
    const base = Math.atan2(g.x, g.z);
    for (let a = 20; a <= 170; a += 10)
      for (const s of [1, -1] as const) {
        const y = base + s * deg(a);
        const d = { x: Math.sin(y), y: 0, z: Math.cos(y) };
        if (this.pathOk(ctx, d) && this.bodyFreeAhead(ctx, d)) return s;
      }
    return 1;
  }
  /** Room for the body half a metre along `dir` (solids). */
  private bodyFreeAhead(ctx: SimContext, d: Vec3): boolean {
    const x = this.pos.x + d.x * 0.5;
    const z = this.pos.z + d.z * 0.5;
    return ctx.physics.isFree(bodyBox({ pos: { x, y: this.pos.y + MOVE.stepHeight + 0.02, z }, radius: R * 0.9, height: this.stand - MOVE.stepHeight - 0.05 }));
  }

  /** UNDER A LOW ROOF (a bridge's underside a hand over his head): the steerer looks along every direction with the body lifted by a step, and there that fits
   *  nowhere, so it refuses them all and gives up for as long as the goal stays. Only where the lifted body does not fit at his OWN place: he walks by the edge rule's
   *  two questions (footing, room for the body as it stands), the direction nearest the goal first. False: that is not it, or there is no such direction. */
  private outFromUnder(ctx: SimContext, g: Vec3, speed: number): boolean {
    const lifted = { pos: { x: this.pos.x, y: this.pos.y + MOVE.stepHeight + 0.02, z: this.pos.z }, radius: R * 0.85, height: this.stand - 0.05 };
    if (ctx.physics.isFree(bodyBox(lifted))) return false;
    const base = Math.atan2(g.x, g.z);
    for (let a = 0; a <= 180; a += 20)
      for (const s of a === 0 || a === 180 ? [1] : [1, -1]) {
        const d = { x: Math.sin(base + s * deg(a)), y: 0, z: Math.cos(base + s * deg(a)) };
        if (!this.pathOk(ctx, d) || !this.bodyFreeAhead(ctx, d)) continue;
        const v = this.pace(ctx, speed);
        this.wish = { x: d.x * v, z: d.z * v };
        this.wantYaw = Math.atan2(d.x, d.z);
        this.steer.resetEpisode(); // (its giving up was for this place)
        return true;
      }
    return false;
  }

  /** The motor's footing rule along `dir` over the next 0.75 m (sampled from 3 cm: a cut corner is refused too). A battle's edge
   *  counts no farther than `far`, where he is going: a place just inside it can be reached. */
  private pathOk(ctx: SimContext, dir: Vec3, far = Infinity): boolean {
    let carried = false;
    for (const d of [0.03, 0.1, 0.3, 0.5, 0.75]) {
      const x = this.pos.x + dir.x * d;
      const z = this.pos.z + dir.z * d;
      if (d <= far && this.barred(x, z)) return false;
      if (this.supported(ctx, this.pos, x, z)) carried = true;
      else if (carried || d > R || !this.overEdge(ctx, this.pos.x, this.pos.z) || !this.overEdge(ctx, x, z)) return false;
    }
    return true;
  }
  /** ONLY THE RIM OF HIS BODY CARRIES HIM (he jumped onto a stair from its open side, and came down with his middle beside it): the floor under his middle lies deeper
   *  than he may step. Every direction begins over that drop then, the one back onto the stair too, and he stood there for good. So as far as his body reaches it does
   *  not count, if what comes after it carries him (the motor's own check lets him go for the same reason, integrate()). */
  private overEdge(ctx: SimContext, x: number, z: number): boolean {
    return BANDIT_TEST.edge && this.grounded && this.pos.y - ctx.physics.groundHeight(x, z, this.pos.y + MOVE.stepHeight + 0.05).y > this.edgeLimit() + 0.02 && !hazardFor(ctx.physics, { x, y: this.pos.y, z }, R, this.stand);
  }
  /** A refused move becomes a blocking contact (facing it) for the steerer, for BANDIT_AI.rejectMemory s. */
  private reject(ctx: SimContext, dir: Vec3): void {
    this.rejects = this.rejects.filter((r) => r.until > ctx.time && r.nx * -dir.x + r.nz * -dir.z < 0.95);
    this.rejects.push({ nx: -dir.x, nz: -dir.z, until: ctx.time + BANDIT_AI.rejectMemory });
  }
  /** The last move's wall contacts plus the live motor rejections. */
  private contacts(): WallContact[] {
    const out = [...this.walls];
    for (const r of this.rejects) if (r.until > this.now) out.push({ normal: { x: r.nx, y: 0, z: r.nz }, solid: null });
    return out;
  }
  /** At its post, and on the post's own floor: a landing right over it is not home. (A Bandit King's man, who finds no ways of his
   *  own: by the place on the map alone.) */
  private atPost(ctx: SimContext): boolean {
    if (distXZ(this.pos, this.post) > 0.4) return false;
    if (Math.abs(this.pos.y - this.post.y) <= MOVE.stepHeight || !this.findsWays()) return true;
    // (a level may give a post's height a little off its floor; on the bare ground both stand on the same one, however steep)
    const g = ctx.physics.groundHeight(this.post.x, this.post.z, this.post.y + MOVE.stepHeight, this.groundOut);
    return Math.abs(this.pos.y - g.y) <= MOVE.stepHeight || (!g.solid && this.pos.y - ctx.physics.terrainHeight(this.pos.x, this.pos.z) <= MOVE.stepHeight);
  }
  private idle(ctx: SimContext): void {
    if (this.letGo && !this.squad?.turn && this.health.hp < this.health.max && this.atPost(ctx)) this.mendAtPost(); // (home, and unaware: however the fight has ended)
    if (this.seated) {
      this.wantYaw = this.postYaw;
      return;
    }
    if (this.route) {
      if (this.routePause > 0) {
        this.routePause -= ctx.dt;
        return;
      }
      const goal = this.route[this.routeIdx];
      if (this.moveTo(ctx, goal, BANDIT.walkSpeed, 0.4) !== 'moving') {
        this.routeIdx = (this.routeIdx + 1) % this.route.length;
        this.routePause = BANDIT_AI.patrolPause;
        this.steer.resetEpisode();
      }
      return;
    }
    const away = !this.atPost(ctx);
    const own = this.findsWays();
    if (!away) this.dropHome();
    else if (own ? this.goHome(ctx) : this.moveTo(ctx, this.post, BANDIT.walkSpeed, 0.3) === 'moving') return;
    this.wantYaw = this.postYaw;
    // back in its hide after an abandoned ambush (or no way there): it lies in wait again
    if (this.rearm) {
      this.rearm = false;
      this.lurking = true;
      this.sprung = false;
      this.found = false;
      return;
    }
    // back at a camp post, and only there: sit down again (a seated one never gets up to walk)
    if (this.rests && !(away && own) && Math.abs(angleDiff(this.yaw, this.postYaw)) < 0.2 && Math.hypot(this.vel.x, this.vel.z) < 0.3) this.seated = true;
  }
  private lookAround(dt: number): void {
    this.lookT += dt;
    if (this.lookT >= BANDIT_AI.lookSweep) {
      this.lookT = 0;
      this.lookSide = this.lookSide === 1 ? -1 : 1;
    }
    this.wantYaw = this.lookBase + this.lookSide * deg(BANDIT_AI.lookSweepDeg);
  }
  private startLook(): void {
    this.lookT = 0;
    this.lookBase = this.yaw;
    this.lookSide = this.rng.chance(0.5) ? 1 : -1;
  }
  private investigate(ctx: SimContext): void {
    if (this.startleUntil) {
      if (this.seen && ctx.player) this.stim = { ...ctx.player.pos };
      else if (ctx.time + 1e-9 < this.startleUntil) { this.wantYaw = this.yaw; return; }
      // He cannot turn while seated. Don't stack another second of waiting on the rear hesitation.
      if (this.seated) this.standUp(ctx.time);
      this.startleUntil = 0;
    }
    const stim = this.bodyAt ?? this.stim ?? this.pos;
    if (this.seated) {
      // seated: it turns its head; it stands up only if the suspicion lasts
      this.wantYaw = yawToward(this.pos, stim);
      this.seatedSusp += ctx.dt;
      this.suspTime += ctx.dt;
      if (this.seatedSusp >= BANDIT_AI.sitStandAfter || this.bodyAt) this.standUp(ctx.time);
      else if (this.suspTime >= NINJA.suspiciousTime) this.becomeUnaware(ctx);
      return;
    }
    if (this.suspPause > 0) {
      this.suspPause -= ctx.dt;
      this.wantYaw = yawToward(this.pos, stim);
    } else if (!this.arrived) {
      const r = this.barred(stim.x, stim.z) ? 'blocked' : this.moveTo(ctx, stim, NINJA.investigateSpeed, this.bodyAt ? 1.2 : 0.8);
      if (r !== 'moving') {
        this.arrived = true;
        this.startLook();
        if (this.bodyAt) {
          const found = r === 'arrived' && distXZ(this.pos, this.bodyAt) <= BANDIT_AI.bodyFoundRange + 0.5;
          const at = this.bodyAt;
          this.bodyAt = null;
          if (found) this.becomeAlert(ctx, 'body', at);
        }
      }
    } else {
      this.suspTime += ctx.dt;
      this.lookAround(ctx.dt);
      if (this.suspTime >= NINJA.suspiciousTime) this.becomeUnaware(ctx);
    }
  }
  private search(ctx: SimContext): void {
    this.searchT += ctx.dt;
    const lk = this.lastKnown ?? this.post;
    if (!this.arrived) {
      if (this.barred(lk.x, lk.z) || this.moveTo(ctx, lk, NINJA.investigateSpeed, 0.8) !== 'moving') {
        this.arrived = true;
        this.startLook();
      }
    } else this.lookAround(ctx.dt);
    if (this.searchT < NINJA.searchTime) return;
    if (this.cutAt) this.startHome(ctx); // (LETS GO: nobody is unaware out there; the way may be open by now)
    else this.becomeUnaware(ctx);
  }

  // ---------------------------------------------------------------- alert: chase and swing
  /** The perceived player (seen / heard, or within trackGrace of the last sighting at its last observed spot). */
  protected target(ctx: SimContext): { actor: Actor; at: Vec3 } | null {
    const p = ctx.player;
    if (!p || !p.alive()) return null;
    if (this.seen || this.heard) return { actor: p, at: p.pos };
    if (this.lastKnown && this.sinceSeen <= NINJA.trackGrace) return { actor: p, at: this.lastKnown };
    return null;
  }

  /** Where the player stands on a perch that his LIVING lieutenant, another than himself, is besieged from; else null. */
  private leadersPerch(): Readonly<Vec3> | null {
    const lead = this.squad ? LEADER_OF_SQUAD.get(this.squad) : undefined;
    return lead && lead.id !== this.id && lead.alive() ? lead.besieged() : null;
  }
  protected combat(ctx: SimContext): void {
    if (this.apart(ctx, ctx.player)) return this.looksAfter();
    // (one whom the drill yard sends comes on: its word is before his lieutenant's cover, or he would stand behind something at the yard's other end for good)
    const perch = this.order?.close || this.order?.last ? null : this.leadersPerch();
    if (perch) {
      this.dropWay(); // (it stands elsewhere when the siege ends)
      this.keepOutOfLine(ctx, LEADER_OF_SQUAD.get(this.squad!)!, perch);
      return;
    }
    const t = this.target(ctx);
    if (this.stepsIn(ctx)) return;
    if (this.holdsRing(ctx, t?.at ?? this.lastKnown)) return;
    if (this.stepsDown(ctx, t)) return;
    if (this.takeWayUp(ctx, t)) return;
    if (!t) {
      this.releaseMelee();
      const king = this.pursuingKing();
      if (king && this.lastKnown) {
        // its King's fight goes on: a slow spread round the player's last known position
        const lk = this.lastKnown;
        if (!this.searchGoal || ctx.time >= this.searchUntil || distXZ(this.pos, this.searchGoal) <= 0.8 || distXZ(this.searchGoal, lk) > 6.5) {
          this.searchGoal = searchSpot(ctx, this.rng, lk, this.pos.y, R, this.stand) ?? { ...lk };
          this.searchUntil = ctx.time + 4;
        }
        this.moveTo(ctx, king.campWaypoint(ctx, this.pos, this.searchGoal), NINJA.investigateSpeed, 0.6);
        return;
      }
      if (this.lastKnown) this.moveTo(ctx, this.order ? this.chaseGoal(ctx, this.lastKnown) : this.lastKnown, BANDIT.chaseSpeed, 0.8);
      return;
    }
    const tp = t.at;
    const dxz = distXZ(this.pos, tp);
    const dy = tp.y - this.pos.y;
    const want = yawToward(this.pos, tp);
    const off = Math.abs(angleDiff(this.yaw, want)) * (180 / Math.PI);
    this.wantYaw = want;
    if (dy > BANDIT_AI.overhead + (this.hung ? BANDIT_AI.dangleSlack : 0)) {
      // out of reach above (a roof / crate stack) and no way up on foot (takeWayUp): it waits below, shouting and facing him (no climbing, no throws)
      this.releaseMelee();
      if (dxz > 2.5) {
        const wp = this.chaseGoal(ctx, tp);
        this.moveTo(ctx, wp, this.chaseSpeedTo(dxz), wp === tp ? 2.5 : 0.4);
      }
      this.wantYaw = want;
      return;
    }
    // SPREAD: a second bandit swings only from ≥ spreadDeg round the player from one already swinging; it flanks first
    // (in a battle the shared turn is instead of it)
    const spread = this.squad!.turn ? null : this.flankGoal(ctx, tp);
    const flank = spread?.goal ?? null;
    if (spread && !flank) {
      // no standable flank right now: it waits its turn where it is (no swing, no pressing)
      this.releaseMelee();
      this.wantYaw = want;
      return;
    }
    if (!spread && this.cooldown <= 0 && this.grounded && dxz <= BANDIT_AI.swingStart && (Math.abs(dy) <= BANDIT_AI.swingDy || this.reachesHung(ctx, t)) && off <= BANDIT_AI.swingConeDeg && this.strikesThere(ctx) && this.startSwing(ctx, tp)) {
      this.resetStuck();
      return;
    }
    // OPEN CAMP ruling 4: the King cannot get at the player — his henchmen hold their ground within the cleaver's range
    if (this.pursuingKing()?.cannotReach() && dxz <= BANDIT_KING.unreachable.holdRange) {
      this.releaseMelee();
      this.wantYaw = want;
      return;
    }
    const sq = this.squad!;
    const mayToken = !!sq.turn || sq.melee.has(this.id) || (sq.melee.size < NINJA.meleeTokens && ctx.time >= this.rearmAt);
    const stop = mayToken ? BANDIT_AI.engageDistance : BANDIT.holdDistance;
    // S4: stuck → detours, then a hold at range
    if (ctx.time < this.holdUntil && this.holdAnchor && distXZ(this.holdAnchor, tp) < BANDIT_AI.holdMoved) {
      if (dxz < BANDIT_AI.holdRange - 0.5) this.moveTo(ctx, { x: this.pos.x + (this.pos.x - tp.x), y: this.pos.y, z: this.pos.z + (this.pos.z - tp.z) }, BANDIT.walkSpeed, 0.2);
      this.wantYaw = want;
      return;
    }
    if (this.holdAnchor) {
      this.holdAnchor = null;
      this.resetStuck();
    }
    if (this.detour && ctx.time < this.detourUntil) {
      if (this.moveTo(ctx, this.detour, BANDIT.chaseSpeed, this.detourArrive) !== 'moving') this.detour = null;
      this.trackStall(ctx);
      return;
    }
    this.detour = null;
    // COMING DOWN: a player close by but more than a swing's height BELOW is not in reach however near he stands — it
    // steps off beside him first (not onto him: his body fills the way straight down). No landing there, or the way to it
    // blocked: that is no progress, and soon a detour to an edge it can step off (trackProgress)
    if (this.ledged && this.grounded && dy < -BANDIT_AI.swingDy && dxz <= BANDIT_AI.comeDownNear) {
      const spot = this.landingBeside(ctx, tp);
      this.releaseMelee();
      if (spot && this.stepOff(ctx, spot, Math.min(BANDIT.chaseSpeed, 4.5)) === 'blocked') this.noProgressT += ctx.dt;
      this.trackProgress(ctx, tp, spot ? distXZ(this.pos, spot) : dxz);
      this.trackStall(ctx);
      return;
    }
    const goal = flank ?? tp;
    if (flank || dxz > stop + 0.15) {
      // a waypoint on the way (his camp's opening, the planner's route) is walked TO, never stopped short of by the
      // hold distance (the stuck-at-the-opening bug)
      const wp = this.chaseGoal(ctx, goal);
      const r = this.moveTo(ctx, wp, dxz > 5 ? this.chaseSpeedTo(dxz) : Math.min(BANDIT.chaseSpeed, 4.5), wp !== goal ? 0.4 : flank ? 0.4 : stop);
      if (r === 'blocked') this.noProgressT += ctx.dt; // a refused path counts double toward the detour
      this.trackProgress(ctx, flank ?? tp, flank ? distXZ(this.pos, flank) : dxz);
      this.trackStall(ctx);
    } else this.resetStuck();
    this.wantYaw = flank && distXZ(this.pos, flank) > 0.6 ? this.wantYaw : want;
  }

  /** The player HANGS, his feet at most `overhead` over his own: would his blow reach him from where he stands now (the shuffle of the wind-up only
   *  brings him nearer)? Asked of the blow's own wedge, turned to him, and the player's body, with nothing solid between: what `strike` asks. */
  protected reachesHung(ctx: SimContext, t: { actor: Actor; at: Vec3 }): boolean {
    if (!this.hung || !this.grounded || !(this.seen || this.heard)) return false;
    const dy = t.at.y - this.pos.y;
    if (dy < -BANDIT_AI.swingDy || dy > BANDIT_AI.overhead + BANDIT_AI.dangleSlack) return false;
    const w = { ...this.wedge(), dir: forwardFromYaw(yawToward(this.pos, t.at)) };
    const body = t.actor.bounds();
    return boxInWedge(body, w) && clearPath(ctx, w.center, body);
  }
  /** For his way a player who HANGS stands on the ground below him: that place, or null (he does not hang, or not about where this one takes him
   *  to be: as preyBelow). */
  protected underHang(ctx: SimContext, t: { actor: Actor; at: Vec3 } | null): Vec3 | null {
    const q = t ? t.at : this.lastKnown;
    if (!this.hung || !ctx.player || !q) return null;
    const { x, y, z } = ctx.player.pos;
    if (distXZ(ctx.player.pos, q) > BANDIT_AI.holdMoved) return null;
    return { x, y: ctx.physics.groundHeight(x, z, y + 0.05, this.groundOut).y, z };
  }

  /** A LIEUTENANT's man while the player throws from a perch: behind something solid a few steps away if there is, else behind
   *  the lieutenant's raised guard, on the line from the perch. */
  private keepOutOfLine(ctx: SimContext, lead: SquadLeader, perch: Readonly<Vec3>): void {
    this.releaseMelee();
    this.resetStuck();
    this.detour = null;
    if (ctx.time >= this.coverAt) {
      this.coverAt = ctx.time + 0.5;
      this.cover = this.findCover(ctx, perch);
    }
    let goal = this.cover;
    if (!goal) {
      let k = 1;
      for (const m of this.squad!.members.values()) if (m.id !== lead.id && m.id < this.id && m.alive() && (!this.squad!.turn || (m instanceof BanditActor && !m.isFleeing()))) k++;
      const dx = lead.pos.x - perch.x;
      const dz = lead.pos.z - perch.z;
      const l = Math.max(Math.hypot(dx, dz), 1e-3);
      const ux = dx / l;
      const uz = dz / l;
      goal = { x: lead.pos.x + ux * BANDIT_AI.shieldGap * k, y: lead.pos.y, z: lead.pos.z + uz * BANDIT_AI.shieldGap * k };
      // still in FRONT of him, he in the way: round his side first (he is falling back meanwhile)
      const mx = this.pos.x - lead.pos.x;
      const mz = this.pos.z - lead.pos.z;
      const side = mx * uz - mz * ux;
      if (mx * ux + mz * uz < 0.35 && Math.abs(side) < 0.95) {
        const s = side < 0 ? -1.15 : 1.15;
        goal = { x: lead.pos.x + ux * 0.8 + uz * s, y: lead.pos.y, z: lead.pos.z + uz * 0.8 - ux * s };
      }
    }
    if (distXZ(this.pos, goal) > 0.12) {
      this.moveTo(ctx, goal, BANDIT.chaseSpeed, 0.1);
    }
    this.wantYaw = yawToward(this.pos, perch);
  }
  private cover: Vec3 | null = null;
  private coverAt = -Infinity;
  /** The nearest place within coverRadius that no throw from the perch reaches: where it stands, if that is one. */
  private findCover(ctx: SimContext, perch: Readonly<Vec3>): Vec3 | null {
    if (this.hiddenFrom(ctx, perch, this.pos)) return { ...this.pos };
    if (this.cover && this.hiddenFrom(ctx, perch, this.cover)) return this.cover;
    for (let r = 1.5; r <= BANDIT_AI.coverRadius + 1e-9; r += 1.5)
      for (let k = 0; k < 16; k++) {
        const a = (k * Math.PI) / 8;
        const q = standable(ctx.physics, this.pos.x + Math.sin(a) * r, this.pos.z + Math.cos(a) * r, this.pos.y, R, this.stand);
        if (q && this.reachable(ctx, q) && this.hiddenFrom(ctx, perch, q) && !hazardFor(ctx.physics, q, R, this.stand)) return q;
      }
    return null;
  }
  /** Is a body at `q` hidden from throws off the perch: knees, chest and head, on both sides? */
  private hiddenFrom(ctx: SimContext, perch: Readonly<Vec3>, q: Vec3): boolean {
    const dx = q.x - perch.x;
    const dz = q.z - perch.z;
    const l = Math.hypot(dx, dz);
    if (l < BANDIT_AI.coverOff) return false;
    for (const y of [0.3, 1, this.stand - 0.05])
      for (const s of [-R, 0, R])
        if (ctx.physics.lineOfSight(setV(LOS_A, perch.x, perch.y + 1.2, perch.z), setV(LOS_B, q.x + (dz / l) * s, q.y + y, q.z - (dx / l) * s))) return false;
    return true;
  }

  // ---------------------------------------------------------------- a way on foot to a player above its reach
  protected way: Way | null = null;
  private wayGround: GroundPlanner | null = null;
  private wayPlan: WayPlanner | null = null;
  private readonly wayAsk = newWayAsker();
  /** No way to the player where he stood (`at`): not asked for again until he has moved wayMoved m from there or a gate has
   *  opened or closed. `from`: where IT stood when the planner found none (from elsewhere there may be one: asked again once
   *  it has moved as far); null when its own legs gave the way up, or the search ended without a proof. */
  private wayRefused: { at: Vec3; gen: number; from: Vec3 | null; high: boolean; t: number } | null = null;
  /** The higher map (GRID.deckHigh): only for one who stands more than deckAbove over the ground, on a roof over a platform. */
  private highGround: GroundPlanner | null = null;
  private highPlan: WayPlanner | null = null;
  /** The map with two floors a place, for a player on a deck over open ground (a raised path). NEVER asked first: only what one of the two
   *  above has said no to (askTwo). */
  private twoGround: GroundPlanner | null = null;
  private twoPlan: WayPlanner | null = null;
  /** The question is with that map, from one of theirs saying no until its own answer. */
  private second: Second | null = null;
  /** What it last found a way for. */
  private byTwo: Second | null = null;
  /** The higher map does not know the floor under it (a platform with the roof over it): first to the nearest it knows, then the question. */
  private toMap: (FloorSeek & { spot: Vec3 | null; until: number; there: boolean }) | null = null;
  /** s it has stood still on a solid (stepsIn), and the place it steps in to. */
  private hangT = 0;
  private inTo: { at: Vec3; until: number } | null = null;
  /** When it last began a blow from a stair (strikesFromStair). */
  private stairBlow = -Infinity;
  /** The map the question it waits on was put to. */
  private askedHigh = false;
  /** A gate opened or closed while it was on its way to `at`: the new question goes on, half-way up too, whatever becomes of the old way.
   *  With that gone it stands and waits for the answer, until `until` at most (straight on would lead off the stair's side). */
  private replan: { at: Vec3; until: number } | null = null;
  /** Times it came off its route on the way to this place. */
  private wayLost = 0;

  // ON A RAISED WALK (deckWay)
  /** Tests: false, and he is as he was without that rule. */
  private deckRule = true;
  /** The last look at whether he (`mine`) or the player (`theirs`) stands on a deck over open ground, and one under way: place `k` of UNDER_DECK
   *  under him, then under the player (-1: none). */
  private readonly deck = { on: false, mine: false, theirs: false, next: -Infinity, k: -1, own: null as Vec3 | null, his: null as Vec3 | null };
  /** Ground queries this rule has made in the step `at`. */
  private readonly looked = { at: -1, n: 0 };
  /** He wanted to walk in the step before this one. */
  private wished = false;
  /** Without a way: how near he was to the player when he last made headway, and s since. */
  private gain: { d: number; t: number } | null = null;
  private besideAt = -Infinity;
  /** Is the straight line to him barred within DECK.ahead (barredAhead): the last look, when the next is due, and since when it has been. */
  private readonly bar = { is: false, next: -Infinity, since: Infinity };
  /** No new question before this. */
  private askNext = -Infinity;
  /** Which way his way leads him, and in which step that was (his mates look at it). */
  private goes: { x: number; z: number; t: number } | null = null;
  /** Going round mates who stand (caught, pastMates): s one has stood before him since his last headway (DECK.caughtOne at most), the side he has taken
   *  (0: none), when one of them was last near, when he last changed it, how often and how long he has stepped straight back since his last headway. */
  private readonly aside = { held: 0, side: 0, seen: -Infinity, turned: -Infinity, turns: 0, back: 0 };

  /** Off the way, and the question it waits on is dropped with it: a held one would answer for a place he has left. */
  protected dropWay(): void {
    this.way = null;
    this.toMap = null;
    this.replan = null;
    this.wayAsk.held = null;
    this.second = null;
    this.aside.held = 0;
  }
  protected refuseWay(at: Readonly<Vec3>, gen: number, from: Vec3 | null, high: boolean): void {
    this.dropWay();
    this.wayRefused = { at: { ...at }, gen, from, high, t: this.now };
  }
  /**
   * A player ABOVE ITS REACH (a watchtower with a stair): if there is a way on foot it takes it, and keeps to it until he is
   * within its swing's height or the way ends: halfway up the stair he is no longer `overhead`, and the straight line to him
   * leads off its side. True when this step's walking is done; false: everything as if there were no way. Only a player above
   * its reach is ever asked about; with him on its level this does nothing and makes nothing.
   * One it does not perceive but has been told of, or lost, counts where it believes him (knownPlace): the way to THAT place.
   * `walks` false: everything up to the answer and no step along it (asksWay).
   * One who HANGS counts as standing on the ground below him (underHang): a place to go to, so nobody's feet are asked about and no blow is struck
   * at it from a stair. Where a blow reaches him as he hangs, no way is needed.
   */
  private takeWayUp(ctx: SimContext, t: { actor: Actor; at: Vec3 } | null, walks = true): boolean {
    const under = this.underHang(ctx, t);
    if (under) {
      if (t && this.reachesHung(ctx, t)) {
        this.dropWay();
        return false;
      }
      t = null;
      // (what was asked, or refused, about the place in the air where he hangs, or where he stood before, says nothing about this one)
      if (this.wayAsk.held && Math.abs(this.wayAsk.held.from.y - under.y) > BANDIT_AI.swingDy) this.wayAsk.held = this.second = null;
      if (this.wayRefused && Math.abs(this.wayRefused.at.y - under.y) > BANDIT_AI.swingDy) {
        this.wayRefused = null;
        this.wayLost = 0;
      }
    }
    const at = under ?? (t ? t.at : this.knownPlace(ctx));
    if (!at) {
      this.dropWay();
      return false;
    }
    if (this.deckRule && this.walksWays() && this.onDeck(ctx, t, at)) {
      const done = this.deckWay(ctx, t, at, walks);
      if (done !== null) return done;
    }
    const dy = at.y - this.pos.y;
    // (under a player on a roof it goes by a way from anywhere on the steps: knocked off it there, or held up by a mate, it stood too low to
    // strike and too high to count as below him)
    const above = dy > BANDIT_AI.overhead || (dy > MOVE.stepHeight && this.grounded && this.onSolid && !!t && t.actor.view().grounded && this.standsHigh(ctx, at)) || this.outOfSwing(at, dy);
    // (its height counts where it STANDS: a hop beside the stair does not bring it up to him)
    const to = this.way?.at ?? this.replan?.at;
    if (to && ((this.grounded && dy <= BANDIT_AI.swingDy && !this.stillClimbs(dy)) || (!above && dist3(at, to) > BANDIT_AI.wayMoved))) this.dropWay();
    if (!this.way && !above && !this.replan) {
      this.dropWay();
      if (dy <= BANDIT_AI.swingDy) this.wayLost = 0;
      if (this.wayRefused && this.leftPlace(at, this.wayRefused)) this.wayRefused = null;
      return false;
    }
    if (!this.walksWays()) {
      this.dropWay();
      return false;
    }
    // (drops no deeper than the rises a body walks, and `backwards`: asked from the top down, the way must do for the way up)
    const high = this.standsHigh(ctx, at);
    const ground = this.firstMap(ctx, high);
    const gen = ground.sync();
    if (this.second && this.second.twoGen !== this.twoGround!.sync()) this.second = this.wayAsk.held = null; // (a gate: the first map may know a way now)
    // (while the second question is open the first is answered already, for the place it was asked about, whichever map that was)
    if (!this.second) {
      if (high !== this.askedHigh) this.wayAsk.held = null; // (a question put to the other map)
      this.askedHigh = high;
    }
    const byTwo = this.way?.twoGen !== undefined; // (good until a gate moves, whichever of the other two maps he now stands on)
    const stale = !!this.way && (byTwo ? this.way.twoGen !== this.twoGround!.sync() : this.way.gen !== gen || !!this.way.high !== high);
    if (stale) this.replan ??= { at: { ...this.way!.at }, until: Infinity };
    const no = this.wayRefused;
    // (on a roof 3 m wide he never moves on by wayMoved: there a no, or a few shoves off the stair, hold for wayRetry s only)
    if (no && ((no.high && ctx.time >= no.t + BANDIT_AI.wayRetry) || no.gen !== gen || no.high !== high || this.leftPlace(at, no) || (no.from && distXZ(this.pos, no.from) > BANDIT_AI.wayMoved))) {
      this.wayRefused = null;
      this.wayLost = 0;
    }
    // (he has moved on up there, or a gate has opened or closed somewhere: asked anew, the old way walked until the answer comes.
    // After a gate also half-way up, where he is no longer `above`: dropped there, it would walk off the stair's side)
    // (up on such a deck, or at the head of its stair, the higher map does not know the floor under it: on a way of the other map, or just off one,
    // it would be walked back down to a floor that map knows, for the same no as before)
    const led = this.byTwo;
    const told = byTwo || (!!led && led.high === high && led.gen === gen && dist3(at, led.at) <= BANDIT_AI.wayMoved);
    if (high && above && !told && !this.second && !this.wayRefused && !this.wayAsk.held && !this.way?.high && this.grounded) {
      const off = this.ontoMap(ctx, ground);
      if (off === null) {
        if (!this.askTwo(ctx, at, gen, high)) this.refuseWay(at, gen, { ...this.pos }, high); // (no such floor near by)
      } else if (off) {
        this.way = null;
        this.releaseMelee();
        this.wantYaw = yawToward(this.pos, at);
        return true;
      }
    }
    if ((above || this.replan) && !this.wayRefused && (!this.way || stale || dist3(at, this.way.at) > BANDIT_AI.wayMoved)) this.askWay(ctx, at, t ? t.actor : null, gen, high);
    else this.wayAsk.held = this.second = null;
    if (!walks || !this.follows(at, dy)) return false;
    if (this.way && t && this.strikesFromStair(ctx, this.way, at)) return true;
    if (this.way) return this.walkWay(ctx, this.way, at);
    if (this.toMap?.there && (this.wayAsk.held || this.second)) {
      this.wish = { x: 0, z: 0 }; // (it stands where the answer will begin)
      this.jumpWish = false;
      this.wantYaw = yawToward(this.pos, at);
      return true;
    }
    if (!this.replan || ctx.time >= this.replan.until) return false;
    this.wish = { x: 0, z: 0 };
    this.jumpWish = false;
    this.wantYaw = yawToward(this.pos, at);
    return true;
  }
  /** What takeWayUp and deckWay know by now of the place `at`: he is on a way (or keeps to an old one until the answer comes); they have found
   *  none; or it is open: not asked yet, or still searching. It only reads. */
  protected wayTo(at: Readonly<Vec3>): 'way' | 'none' | 'open' {
    if (this.way || this.replan) return 'way';
    return this.wayRefused && !this.leftPlace(at, this.wayRefused) ? 'none' : 'open';
  }
  /** The question put, or put again, by takeWayUp's own rules, without a step along the way it finds. Is there one now? (The higher map may have
   *  him walk to the nearest floor it knows, as ever, before it can be asked at all.) */
  protected asksWay(ctx: SimContext, t: { actor: Actor; at: Vec3 } | null): boolean {
    this.takeWayUp(ctx, t, false);
    return this.way !== null;
  }
  /** Is `at` another place than the one a no was about? (`no.from` null: his own legs gave the way up, or the search had no proof) */
  protected leftPlace(at: Readonly<Vec3>, no: { readonly at: Vec3; readonly from: Vec3 | null }): boolean {
    return dist3(at, no.at) > BANDIT_AI.wayMoved;
  }
  /** (the lieutenant's: a player `dy` over him, less than BANDIT_AI.overhead, below whom he stands and can't strike) */
  protected outOfSwing(_at: Readonly<Vec3>, _dy: number): boolean {
    return false;
  }
  /** Does he walk the way he has, or only keep the answer for now? (the lieutenant's) */
  protected follows(_at: Readonly<Vec3>, _dy: number): boolean {
    return true;
  }
  /** On a raised walk, he on the player's height and more than a swing away: does a rail or an edge bar the straight line to him? */
  protected railBetween(ctx: SimContext, t: { actor: Actor; at: Vec3 }, d: number): boolean {
    return this.deckRule && d > BANDIT_AI.swingStart && this.walksWays() && this.onDeck(ctx, t, t.at) && this.barredAhead(ctx, t.at, d);
  }
  /** IN THE DRILL YARD'S BATTLE (`yard`) AND IN A CLOSED ROOM'S (`room`) a planner of his own is told which ground is not his: beyond the battle's edge. Else the shortest way might lead over it, and a
   *  way that does is none for him (askWay). Everywhere else nothing is asked: the garden's seasons are counted without it, and ten of spring's twelve fights moved. */
  protected keepsGround(ctx: SimContext, g: GroundPlanner): GroundPlanner {
    g.off = this.steer.closed && this.closedIn(ctx) ? (x, z, y) => this.notHis(ctx, { x, y, z }) : null;
    return g;
  }
  private closedIn(ctx: SimContext): boolean {
    const b = battleOf(ctx.physics.level, this.groupId);
    return !!(b?.yard || b?.room);
  }
  private notHis(ctx: SimContext, q: Readonly<Vec3>): boolean {
    return this.barred(q.x, q.z) || this.leavesArena(ctx, q.x, q.z, q.y);
  }
  /** The map that keeps one floor a place: the higher one for a player `high` over the ground. */
  private firstMap(ctx: SimContext, high: boolean): GroundPlanner {
    const g = high ? (this.highGround ??= gentlePlanner(ctx.physics, R, this.stand, GRID.maxRise, true, 1, true)) : (this.wayGround ??= gentlePlanner(ctx.physics, R, this.stand, GRID.maxRise, false, 1, true));
    return this.keepsGround(ctx, g);
  }
  /** …and the one that keeps two. (`backwards`: asked from the player down to itself) */
  private twoMap(ctx: SimContext): GroundPlanner {
    return this.keepsGround(ctx, (this.twoGround ??= gentlePlanner(ctx.physics, R, this.stand, GRID.maxRise, true, 2, true)));
  }

  // ---------------------------------------------------------------- along, up and down a raised walk
  /** May `n` more ground queries be made in this step? Then they are counted as made. */
  private afford(ctx: SimContext, n: number): boolean {
    const l = this.looked;
    if (l.at !== ctx.time) {
      l.at = ctx.time;
      l.n = 0;
    }
    if (l.n + n > DECK.queries) return false;
    l.n += n;
    return true;
  }
  /** Does he, or the player at `at`, stand on a deck over open ground? Looked at one place a step (four queries at most), all of them once every
   *  DECK.look s, and the answer kept. While he is on a way there he keeps to it over whatever is built, also down a flight that is solid to the
   *  ground: let go of half-way down, he would step off its side. */
  private onDeck(ctx: SimContext, t: { actor: Actor; at: Vec3 } | null, at: Readonly<Vec3>): boolean {
    const s = this.deck;
    const n = UNDER_DECK.length;
    if (s.k < 0 && ctx.time >= s.next) {
      s.next = ctx.time + DECK.look;
      s.k = 0;
      s.own = this.grounded ? { ...this.pos } : null; // (in the air nobody stands anywhere: the last answer holds)
      s.his = !t || t.actor.view().grounded ? { ...at } : null;
    }
    if (s.k >= 0) {
      if (s.k === 0 && !s.own) s.k = n;
      if (s.k >= n && !s.his) s.k = 2 * n;
      const own = s.k < n;
      const q = own ? s.own : s.his;
      if (s.k < 2 * n && q && this.afford(ctx, 4)) {
        const yes = this.deckAt(ctx, q, UNDER_DECK[s.k % n], true);
        s.k++;
        if (yes || s.k % n === 0) {
          if (own) s.mine = yes;
          else s.theirs = yes;
          s.k = own && !yes ? n : 2 * n;
          if (own && yes) s.theirs = false; // (one is enough: the other is looked at when this one is no longer there)
        }
      }
      if (s.k >= 2 * n) s.k = -1;
    }
    s.on = s.mine || s.theirs || (s.on && this.onSolid && (!!this.way || !!this.replan));
    if (!s.on) this.gain = null;
    return s.on;
  }
  /**
   * ON A RAISED WALK (a deck over open ground, under him or under the player) the straight line leads to a rail, up the wrong flight or under the
   * deck. So whenever he makes no headway there, the player above, below or level, he asks the map with two floors a place, and keeps the way until
   * he is beside him. True: this step's walking is done; false: he fights and walks as without a way, and nobody else is asked; null: there is
   * none (kept as every no is), and all is as it is without this rule. (`walks`: as in takeWayUp)
   */
  private deckWay(ctx: SimContext, t: { actor: Actor; at: Vec3 } | null, at: Readonly<Vec3>, walks: boolean): boolean | null {
    const dy = at.y - this.pos.y;
    const d = distXZ(this.pos, at);
    const level = Math.abs(dy) <= BANDIT_AI.swingDy;
    if ((this.way || this.replan || this.wayAsk.held) && this.besideHim(ctx, at, d, dy)) {
      this.dropWay();
      this.wayLost = 0;
      this.gain = null;
      return false;
    }
    const w = this.way;
    if (w) this.gain = null;
    const slow = !w && this.noHeadway(ctx, d);
    const barred = !w && level && d > BANDIT_AI.swingStart && this.barredAhead(ctx, at, d);
    if (!barred) this.bar.since = Infinity;
    const need = !!this.replan || !!this.wayAsk.held || (!(level && d <= BANDIT_AI.swingStart) && (!level || slow || barred));
    if (!w && !need) {
      this.second = null;
      if (this.wayRefused && this.leftPlace(at, this.wayRefused)) this.wayRefused = null;
      return false;
    }
    const high = this.standsHigh(ctx, at);
    const gen = this.firstMap(ctx, high).sync(); // (a no is kept in that map's terms, whoever says it)
    const twoGen = this.twoMap(ctx).sync();
    const no = this.wayRefused;
    if (no) {
      const over = ctx.time >= no.t + BANDIT_AI.wayRetry + (this.id % DECK.spread) * DECK.retry;
      if (!over && no.gen === gen && no.high === high && !this.leftPlace(at, no) && !(no.from && distXZ(this.pos, no.from) > BANDIT_AI.wayMoved)) return null;
      this.wayRefused = null;
      this.wayLost = 0;
    }
    const stale = !!w && (w.twoGen !== undefined ? w.twoGen !== twoGen : w.gen !== gen || !!w.high !== high);
    if (w && !stale && dist3(at, w.at) <= BANDIT_AI.wayMoved) this.replan = this.second = this.wayAsk.held = null;
    else {
      if (w) this.replan ??= { at: { ...w.at }, until: Infinity }; // (the old way is walked until the answer is there)
      if (this.second?.twoGen !== twoGen) this.wayAsk.held = this.second = null; // (another map's question, or a gate has moved)
      if (this.wayAsk.held || w || ctx.time >= this.askNext) {
        if (!this.wayAsk.held) this.second = { at: { ...at }, high, gen, twoGen };
        this.askWay(ctx, at, t ? t.actor : null, gen, high, true);
        if (this.wayRefused !== null) return null;
      }
    }
    if (!walks) return false;
    const on = this.way;
    if (on) return (t !== null && this.strikesFromStair(ctx, on, at)) || this.walkDeck(ctx, on, at, d, level);
    if (this.replan) {
      if (ctx.time < this.replan.until) return this.standsFor(at);
      this.replan = null;
      return false;
    }
    if (!barred) return false;
    if (this.bar.since === Infinity) this.bar.since = ctx.time;
    return ctx.time - this.bar.since < DECK.stands && this.standsFor(at);
  }
  /** Is there a rail, a wall or an edge in the first DECK.ahead m of the straight line to him? Looked at every DECK.look s, the answer kept. */
  private barredAhead(ctx: SimContext, at: Readonly<Vec3>, d: number): boolean {
    const b = this.bar;
    const n = 3;
    if (ctx.time < b.next || !this.grounded || !this.afford(ctx, n)) return b.is;
    b.next = ctx.time + DECK.look;
    const l = Math.min(d, DECK.ahead);
    const dx = ((at.x - this.pos.x) / d) * l;
    const dz = ((at.z - this.pos.z) / d) * l;
    const knee = this.pos.y + MOVE.stepHeight + 0.05;
    b.is = !ctx.physics.lineOfSight(setV(LOS_A, this.pos.x, knee, this.pos.z), setV(LOS_B, this.pos.x + dx, knee, this.pos.z + dz));
    let y = this.pos.y;
    for (let k = 1; k <= n && !b.is; k++) {
      const g = ctx.physics.groundHeight(this.pos.x + (dx * k) / n, this.pos.z + (dz * k) / n, y + MOVE.stepHeight + 0.05, this.groundOut).y;
      b.is = Math.abs(g - y) > MOVE.stepHeight * 2; // (a stair's slope over 1 m is none)
      y = g;
    }
    return b.is;
  }
  /** Within DECK.beside of him, on his height, and nothing between them that would stop his feet: the way has served. Not from the last treads
   *  below him (stillClimbs): a fight begun there would keep his mates on the stair. */
  private besideHim(ctx: SimContext, at: Readonly<Vec3>, d: number, dy: number): boolean {
    if (!this.grounded || d > DECK.beside || Math.abs(dy) > BANDIT_AI.swingDy || ctx.time < this.besideAt || this.stillClimbs(dy)) return false;
    const n = 8;
    if (!this.afford(ctx, n - 1)) return false;
    this.besideAt = ctx.time + DECK.besideEvery;
    // (a rail may stand between two of the places looked at: the line at knee height meets it)
    if (!ctx.physics.lineOfSight(setV(LOS_A, this.pos.x, this.pos.y + MOVE.stepHeight + 0.05, this.pos.z), setV(LOS_B, at.x, at.y + MOVE.stepHeight + 0.05, at.z))) return false;
    let y = this.pos.y;
    for (let k = 1; k <= n; k++) {
      const g = k < n ? ctx.physics.groundHeight(this.pos.x + ((at.x - this.pos.x) * k) / n, this.pos.z + ((at.z - this.pos.z) * k) / n, y + MOVE.stepHeight + 0.05, this.groundOut).y : at.y;
      if (Math.abs(g - y) > MOVE.stepHeight + 0.02) return false;
      y = g;
    }
    return true;
  }
  /** Less than DECK.gain m nearer to him in DECK.gainIn s, although he wants to be: he walks, or is farther off than those who wait their turn. */
  private noHeadway(ctx: SimContext, d: number): boolean {
    const g = this.gain;
    if (!g || d <= g.d - DECK.gain || !(this.wished || d > BANDIT.holdDistance + 0.15)) {
      this.gain = { d, t: 0 };
      return false;
    }
    g.t += ctx.dt;
    return g.t >= DECK.gainIn - 1e-9;
  }
  /** He stands where he is, his eyes on him. */
  private standsFor(at: Readonly<Vec3>): true {
    this.releaseMelee();
    this.wish = { x: 0, z: 0 };
    this.jumpWish = false;
    this.wantYaw = yawToward(this.pos, at);
    return true;
  }
  /** One step along a way on a raised walk (walkWay's part there). False: it is over. */
  private walkDeck(ctx: SimContext, w: Way, at: Readonly<Vec3>, d: number, level: boolean): boolean {
    const r = this.alongWay(ctx, w, BANDIT.chaseSpeed, GRID.maxRise, true);
    if (r === 'on') {
      this.releaseMelee();
      this.wantYaw = yawToward(this.pos, at);
      return true;
    }
    if (this.replan) {
      // (the old way has ended before the new answer is in)
      this.way = null;
      this.replan.until = ctx.time + BANDIT_AI.wayReplan;
      return this.standsFor(at);
    }
    if (r === 'end') {
      // (where he was when it was asked for, and he has gone on; or level with him, and something stands between: the next question, from here)
      if (level || dist3(at, w.at) > 1) this.dropWay();
      else this.refuseWay(w.at, w.gen, null, !!w.high);
      return false;
    }
    if (r === 'stuck' && this.mateAhead(ctx, w.path[w.i], true)) {
      if (level && d <= DECK.waits) {
        // (they stand round him already: he waits his turn like any other)
        this.dropWay();
        this.askNext = ctx.time + DECK.again + (this.id % DECK.spread) * 0.1;
        return false;
      }
      w.queues = (w.queues ?? 0) + 1;
      w.stuck = w.queued = 0;
      if (w.queues < DECK.queues) return this.standsFor(at);
    } else {
      this.failsUp(ctx, w, r);
      if (!(r === 'off' && ctx.time - this.pushedAt < BANDIT_AI.wayPushed) && this.wayLost++ >= BANDIT_AI.wayAgain) {
        this.refuseWay(w.at, w.gen, null, !!w.high);
        return false;
      }
    }
    // shoved off it, held by something (his mates had pushed him to a rail beside it), or behind them for too long: he stands until there is
    // another from here. Straight at him would lead off the flight's side
    this.dropWay();
    this.replan = { at: { ...w.at }, until: ctx.time + BANDIT_AI.wayReplan };
    return this.standsFor(at);
  }
  /** Is there a floor at (x, z) that he can step onto from where he stands, no more than a step up or down? One ground query. */
  private floorBeside(ctx: SimContext, x: number, z: number): boolean {
    const g = ctx.physics.groundHeight(x, z, this.pos.y + MOVE.stepHeight + 0.05, this.groundOut);
    return !isUnstandableTop(g.solid) && Math.abs(g.y - this.pos.y) <= MOVE.stepHeight + 0.02;
  }
  /** HELD BY A CORNER: a way may pass a rail's end nearer than half his width, and he walks against it. Then along that wall's face, just past its
   *  nearer end, once for each point of the way. True: this step's walking is that. `d`: m to the point `p`, that way (ux, uz). */
  private roundsCorner(ctx: SimContext, w: Way, p: Readonly<WayPoint>, d: number, ux: number, uz: number, speed: number): boolean {
    if (w.past) {
      const { axis, to, until } = w.past;
      const left = to - this.pos[axis];
      if (Math.abs(left) > 0.02 && ctx.time < until && this.grounded) {
        const v = Math.min(this.pace(ctx, speed), 0.3 + 12 * Math.abs(left), Math.abs(left) / ctx.dt) * Math.sign(left);
        this.wish = axis === 'x' ? { x: v, z: 0 } : { x: 0, z: v };
        this.jumpWish = false;
        this.dropLimit = MOVE.stepHeight;
        return true;
      }
      w.past = null;
      w.heldAt = undefined;
    }
    if (w.heldAt !== w.i || d <= (w.heldD ?? 0) - DECK.heldGain) {
      w.heldAt = w.i;
      w.heldD = d;
      w.heldT = 0;
      return false;
    }
    if (this.wished) w.heldT = (w.heldT ?? 0) + ctx.dt;
    if ((w.heldT ?? 0) < DECK.held - 1e-9 || w.turned === w.i || !this.grounded) return false;
    for (const c of this.walls) {
      const b = c.solid;
      if (!b || b.shape === 'cylinder' || c.normal.x * ux + c.normal.z * uz > -0.3) continue;
      if (b.tag !== 'trunk' && !b.slideTop && p.y > this.pos.y - MOVE.stepHeight && b.box.max.y - this.pos.y <= JUMP_CLEARANCE) continue; // (that he hops onto: alongWay)
      const axis = Math.abs(c.normal.x) > 0.5 ? 'z' : 'x';
      const a = b.box.min[axis] - R - DECK.pastGap;
      const e = b.box.max[axis] + R + DECK.pastGap;
      const to = Math.abs(a - this.pos[axis]) <= Math.abs(e - this.pos[axis]) ? a : e;
      if (Math.abs(to - this.pos[axis]) > DECK.past) continue;
      if (axis === 'x' ? this.leavesArena(ctx, to, this.pos.z) : this.leavesArena(ctx, this.pos.x, to)) continue;
      if (!this.afford(ctx, 2)) return false; // (the next step)
      const q = { x: this.pos.x, y: this.pos.y + MOVE.stepHeight + 0.02, z: this.pos.z };
      const half = { ...q };
      q[axis] = to;
      half[axis] = (to + this.pos[axis]) / 2;
      w.turned = w.i;
      if (!this.floorBeside(ctx, half.x, half.z) || !this.floorBeside(ctx, q.x, q.z)) return false;
      if (!ctx.physics.isFree(bodyBox({ pos: q, radius: R, height: this.stand - MOVE.stepHeight - 0.05 }))) return false;
      w.past = { axis, to, until: ctx.time + DECK.past };
      return this.roundsCorner(ctx, w, p, d, ux, uz, speed);
    }
    return false;
  }
  /** Going (ux, uz) on a raised walk with a mate right ahead. One who walks the same way: at that one's speed, so that nobody is pushed. One who
   *  comes toward him, or stands there with no way of his own: past him, where there is a floor (two who meet both keep to the same hand). */
  private besideMates(ctx: SimContext, ux: number, uz: number, v: number): { x: number; z: number; v: number } {
    let near: Actor | null = null;
    let nd: number = DECK.close;
    for (const a of enemiesRound(ctx, this.pos)) {
      if (a === this || !a.alive() || Math.abs(a.pos.y - this.pos.y) > 1.2) continue;
      const l = distXZ(a.pos, this.pos);
      if (l >= nd || (a.pos.x - this.pos.x) * ux + (a.pos.z - this.pos.z) * uz <= 0.5 * l) continue;
      near = a;
      nd = l;
    }
    if (!near) return { x: ux, z: uz, v };
    const x = near.pos.x - this.pos.x;
    const z = near.pos.z - this.pos.z;
    const his = near instanceof BanditActor && near.goes && ctx.time - near.goes.t <= 2.5 * FIXED_DT ? near.goes : null;
    if (his && his.x * x + his.z * z >= -0.3 * nd) return { x: ux, z: uz, v: Math.min(v, Math.max(0, near.vel.x * ux + near.vel.z * uz)) };
    const first = his || x * uz - z * ux <= 0 ? 1 : -1; // (round one who stands: the side he is less in the way on)
    for (const s of [first, -first]) {
      const dx = 0.5 * ux + 0.87 * s * uz;
      const dz = 0.5 * uz - 0.87 * s * ux;
      // (not into a rail: held against it he stood in the way of those who waited for him, and all of them for good)
      if (this.walls.some((c) => c.normal.x * dx + c.normal.z * dz < -0.3)) continue;
      if (this.leavesArena(ctx, this.pos.x + dx * 0.5, this.pos.z + dz * 0.5)) continue;
      if (this.afford(ctx, 1) && this.floorBeside(ctx, this.pos.x + dx * 0.5, this.pos.z + dz * 0.5)) return { x: dx, z: dz, v: Math.min(v, BANDIT.walkSpeed) };
    }
    return { x: ux, z: uz, v: 0 };
  }

  /** Does this one stand, and mean to? Not one with a way, or who waits for the answer to a question about one: he goes on in a moment. */
  private standsThere(ctx: SimContext, a: Actor): boolean {
    if (Math.hypot(a.vel.x, a.vel.z) >= DECK.still) return false;
    return !(a instanceof BanditActor) || !(a.way || a.replan || a.wayAsk.held || (a.goes && ctx.time - a.goes.t <= 2.5 * FIXED_DT));
  }
  /** Does one who stands bar this point of the way, so that nobody gets to it? */
  private pointBarred(ctx: SimContext, p: Readonly<Vec3>): boolean {
    ROUND.length = 0;
    for (const a of enemiesRound(ctx, p, DECK.onPoint, ROUND))
      if (a !== this && a.alive() && Math.abs(a.pos.y - p.y) <= 1.2 && distXZ(a.pos, p) < DECK.onPoint && this.standsThere(ctx, a)) return true;
    return false;
  }
  /** CAUGHT: DECK.caught s without headway before mates who stand, DECK.caughtOne before one (alongWay sets the clock back on any headway), or going
   *  round some already. Only then pastMates; a crowd in motion keeps to besideMates. On the player's height and near him nobody is: there he waits his
   *  turn. No ground query. */
  private caught(ctx: SimContext, w: Way, ux: number, uz: number): boolean {
    const s = this.aside;
    if (ctx.time - s.seen > DECK.keeps) {
      s.side = 0;
      if (ctx.time - s.turned > DECK.turnsLate) s.turns = 0;
    }
    if (Math.abs(w.at.y - this.pos.y) <= BANDIT_AI.swingDy && distXZ(this.pos, w.at) <= DECK.waits) {
      s.held = s.side = 0;
      return false;
    }
    let stand = 0;
    ROUND.length = 0;
    for (const a of enemiesRound(ctx, this.pos, DECK.close, ROUND)) {
      if (a === this || !a.alive() || Math.abs(a.pos.y - this.pos.y) > 1.2) continue;
      const x = a.pos.x - this.pos.x;
      const z = a.pos.z - this.pos.z;
      if (Math.hypot(x, z) < DECK.close && x * ux + z * uz > 0 && this.standsThere(ctx, a)) stand++;
    }
    // (it runs back, not to nothing: pressed against him he may be beside him for a step)
    s.held = stand > 0 ? Math.min(s.held + ctx.dt, DECK.caughtOne) : Math.max(0, s.held - ctx.dt);
    return this.grounded && (s.side !== 0 || s.held >= (stand > 1 ? DECK.caught : DECK.caughtOne) - 1e-9);
  }
  /**
   * PAST MATES WHO STAND BEFORE HIM on a raised walk, once he is caught. besideMates looks at the nearest alone: between two who stand a metre apart that
   * is now the one, now the other, and he turned from side to side on the spot; and round one who stands on a point of the way he walked for good. Here
   * all of them count. Those he does not fit between are one obstacle; he takes a side of the whole of it, keeps it until he is past, and goes the way's
   * own direction or the nearest to it on that side with room.
   * True: GO says where to, and how fast at most (0: they all stand and neither side has room, so does he). False: nobody in the way, or no room only
   * for now, among men who move: besideMates, as ever.
   */
  private pastMates(ctx: SimContext, w: Way, ux: number, uz: number): boolean {
    const s = this.aside;
    ROUND.length = STANDERS.length = WALKERS.length = ROOM.length = 0;
    let n = 0; // (the first n of STANDERS are the obstacle)
    let meets = false;
    for (const a of enemiesRound(ctx, this.pos, DECK.sees, ROUND)) {
      if (a === this || !a.alive() || Math.abs(a.pos.y - this.pos.y) > 1.2) continue;
      const x = a.pos.x - this.pos.x;
      const z = a.pos.z - this.pos.z;
      const l = Math.hypot(x, z);
      if (l > DECK.sees) continue;
      const on = x * ux + z * uz;
      const his = a instanceof BanditActor && a.goes && ctx.time - a.goes.t <= 2.5 * FIXED_DT ? a.goes : null;
      if (his && (on > 0.5 * l ? his.x * x + his.z * z >= -0.3 * l : his.x * ux + his.z * uz > 0)) {
        WALKERS.push(a);
        continue;
      }
      const b = a.bounds();
      STANDERS.push(a);
      ROOM.push(R + (b.max.x - b.min.x) / 2 + DECK.room);
      if (l >= DECK.close || on <= -0.1 * l) continue;
      this.toObstacle(n++, STANDERS.length - 1);
      meets ||= his !== null;
    }
    if (n === 0) return false;
    for (let i = 0; i < n; i++)
      for (let j = n; j < STANDERS.length; j++) if (distXZ(STANDERS[i].pos, STANDERS[j].pos) < ROOM[i] + ROOM[j]) this.toObstacle(n++, j);
    if (s.side !== 0) s.seen = ctx.time;
    if (this.roomAmong(ux, uz)) return false;

    let k = s.side !== 0 ? this.turnAside(ctx, s.side, ux, uz) : 0;
    if (k === 0 && (s.side === 0 || ctx.time - s.turned >= (s.turns >= 2 ? DECK.turnsLate : DECK.turns))) {
      // which side: measured across the leg he walks, for beside the obstacle the point itself may lie right across it
      const p = w.path[w.i];
      const from = w.i > 0 ? w.path[w.i - 1] : null;
      let fx = ux;
      let fz = uz;
      if (from) {
        const l = distXZ(from, p);
        const lx = (p.x - from.x) / Math.max(l, 1e-3);
        const lz = (p.z - from.z) / Math.max(l, 1e-3);
        if (l > 0.3 && lx * ux + lz * uz > 0) {
          fx = lx;
          fz = lz;
        }
      }
      const to = w.path[w.i + 1] ?? p;
      const across = (to.x - this.pos.x) * fz - (to.z - this.pos.z) * fx;
      const one = this.outermost(n, 1, fx, fz);
      const two = this.outermost(n, -1, fx, fz);
      // (m to its flank and from there back to the way; two who meet both keep to the same hand)
      const first = meets || this.sideways(one, 1, fx, fz, across) <= this.sideways(two, -1, fx, fz, across) + 1e-6 ? 1 : -1;
      for (let t = 0; t < 2 && k === 0; t++) {
        const side = t === 0 ? first : -first;
        if (side === s.side || !this.fitsBeside(ctx, side === 1 ? one : two, side, fx, fz)) continue;
        k = this.turnAside(ctx, side, ux, uz);
        if (k <= 0) continue;
        if (s.side !== 0) {
          s.turned = ctx.time;
          s.turns++;
        }
        s.side = side;
        s.seen = ctx.time;
      }
    }
    if (k <= 0) {
      if (k === 0) {
        // (one of those in his way moves, or will: there is room in a moment, and standing he would hold up those behind him)
        for (const a of WALKERS) if (distXZ(a.pos, this.pos) < DECK.close) return false;
        for (let i = 0; i < n; i++) if (!this.standsThere(ctx, STANDERS[i])) return false;
      }
      GO.x = ux;
      GO.z = uz;
      GO.v = 0;
      return true;
    }
    if (k > TURNS_ROUND) s.back += ctx.dt;
    let v: number = BANDIT.walkSpeed;
    for (const a of WALKERS) {
      const x = a.pos.x - this.pos.x;
      const z = a.pos.z - this.pos.z;
      const l = Math.hypot(x, z);
      if (l < DECK.close && x * ux + z * uz > 0 && x * GO.x + z * GO.z > 0.5 * l) v = Math.min(v, Math.max(0, a.vel.x * GO.x + a.vel.z * GO.z));
    }
    GO.v = v;
    return true;
  }
  /** STANDERS[j] becomes number `i` of the obstacle. */
  private toObstacle(i: number, j: number): void {
    const a = STANDERS[i];
    const r = ROOM[i];
    STANDERS[i] = STANDERS[j];
    ROOM[i] = ROOM[j];
    STANDERS[j] = a;
    ROOM[j] = r;
  }
  /** Which of the obstacle's `n` stands farthest out on `side`, across the direction (fx, fz)? */
  private outermost(n: number, side: number, fx: number, fz: number): number {
    let best = 0;
    let far = -Infinity;
    for (let i = 0; i < n; i++) {
      const p = STANDERS[i].pos;
      const out = side * (p.x * fz - p.z * fx) + ROOM[i];
      if (out <= far) continue;
      far = out;
      best = i;
    }
    return best;
  }
  /** m sideways to the flank beside STANDERS[i], and from there to a place `across` him. */
  private sideways(i: number, side: number, fx: number, fz: number, across: number): number {
    const p = STANDERS[i].pos;
    const out = side * ((p.x - this.pos.x) * fz - (p.z - this.pos.z) * fx) + ROOM[i];
    return Math.abs(out) + Math.abs(out - side * across);
  }
  /** Is there floor, and room for him, on `side` of STANDERS[i], the outermost there? One ground query. */
  private fitsBeside(ctx: SimContext, i: number, side: number, fx: number, fz: number): boolean {
    const p = STANDERS[i].pos;
    const x = p.x + side * ROOM[i] * fz;
    const z = p.z - side * ROOM[i] * fx;
    if (this.leavesArena(ctx, x, z) || !this.afford(ctx, 1)) return false;
    const g = ctx.physics.groundHeight(x, z, p.y + MOVE.stepHeight + 0.05, this.groundOut);
    return !isUnstandableTop(g.solid) && Math.abs(g.y - p.y) <= MOVE.stepHeight + 0.02 && this.fitsAt(ctx, x, g.y, z);
  }
  /** Nothing solid over a step's height where he would stand at (x, z)? */
  private fitsAt(ctx: SimContext, x: number, y: number, z: number): boolean {
    const r = R - 0.01;
    BODY_AT.min.x = x - r;
    BODY_AT.min.y = y + MOVE.stepHeight + 0.02;
    BODY_AT.min.z = z - r;
    BODY_AT.max.x = x + r;
    BODY_AT.max.y = y + this.stand - 0.03;
    BODY_AT.max.z = z + r;
    return ctx.physics.isFree(BODY_AT);
  }
  /** Half a metre along (dx, dz), does he come nearer to none of STANDERS than the bodies allow? (To one he already touches: no nearer than he is.) */
  private roomAmong(dx: number, dz: number): boolean {
    for (let i = 0; i < STANDERS.length; i++) if (this.meetsOn(STANDERS[i], ROOM[i], dx, dz)) return false;
    return true;
  }
  private meetsOn(a: Actor, room: number, dx: number, dz: number): boolean {
    const x = a.pos.x - this.pos.x;
    const z = a.pos.z - this.pos.z;
    const on = x * dx + z * dz;
    if (on <= 0) return false;
    const l2 = x * x + z * z;
    const t = Math.min(on, DECK.on);
    return l2 - 2 * t * on + t * t < Math.min(room * room, l2) - 1e-4;
  }
  /** The direction nearest to (ux, uz) on `side` that has room among his mates, no rail and floor: into GO, and its number in TURNS. 0: there is none;
   *  -1: no ground query left in this step to ask with. */
  private turnAside(ctx: SimContext, side: number, ux: number, uz: number): number {
    const last = this.aside.back < DECK.backs ? TURNS.length - 1 : TURNS_ROUND;
    turn: for (let k = 1; k <= last; k++) {
      const [c, q] = TURNS[k];
      const dx = c * ux + q * side * uz;
      const dz = c * uz - q * side * ux;
      if (!this.roomAmong(dx, dz) || this.leavesArena(ctx, this.pos.x + dx * DECK.on, this.pos.z + dz * DECK.on)) continue;
      // (one who walks the same way: ahead of him he sets the pace, behind him he gives way; right beside him he is in the way unless he goes there too)
      for (const a of WALKERS) {
        const x = a.pos.x - this.pos.x;
        const z = a.pos.z - this.pos.z;
        const on = x * ux + z * uz;
        if (on > 0 && on <= 0.5 * Math.hypot(x, z) && a.vel.x * dx + a.vel.z * dz <= 0.2 && this.meetsOn(a, 2 * R + DECK.room, dx, dz)) continue turn;
      }
      for (const b of this.walls) if (b.normal.x * dx + b.normal.z * dz < -0.3) continue turn;
      if (!this.fitsAt(ctx, this.pos.x + dx * 0.1, this.pos.y, this.pos.z + dz * 0.1)) continue;
      if (!this.afford(ctx, 1)) return -1;
      if (!this.floorBeside(ctx, this.pos.x + dx * DECK.on, this.pos.z + dz * DECK.on)) continue;
      GO.x = dx;
      GO.z = dz;
      return k;
    }
    return 0;
  }

  /** On the last steps, the player within its reach already: a blow from there, with the tell of any other, and only then on up. Nobody walks
   *  the last metre inside his sword's reach without one of his own. One, then it climbs, so that it does not stay there with a mate
   *  behind it (barred, it does: then the way is dropped and it fights from where it is). */
  private strikesFromStair(ctx: SimContext, w: Way, at: Readonly<Vec3>): boolean {
    const dy = at.y - this.pos.y;
    if (!this.grounded || this.cooldown > 0 || this.pos.y >= w.at.y - 0.1 || Math.abs(dy) > BANDIT_AI.stairDy || distXZ(this.pos, at) > BANDIT_AI.stairStart) return false;
    if (ctx.time < this.stairBlow + BANDIT_AI.stairNext) return false;
    if (Math.abs(angleDiff(this.yaw, yawToward(this.pos, at))) * (180 / Math.PI) > BANDIT_AI.swingConeDeg || !this.startSwing(ctx, at)) return false;
    this.stairBlow = ctx.time;
    this.wish = { x: 0, z: 0 };
    this.jumpWish = false;
    this.resetStuck();
    return true;
  }
  /** Within his swing's height, but not on his floor yet: it goes on up first. A fight begun on the last treads would stay there, and a
   *  mate behind it on the stair. Not when something bars the rest of the way, or he has come down to it. */
  private stillClimbs(dy: number): boolean {
    const w = this.way;
    return !!w && dy > 0.1 && this.pos.y < w.at.y - 0.1 && w.stuck < BANDIT_AI.wayBlocked;
  }
  /** Onto a floor the higher map knows. True: looking for one, or on its way there; false: it stands on one; null: none near by. */
  private ontoMap(ctx: SimContext, g: GroundPlanner): boolean | null {
    const own = g.look(Math.round(this.pos.x / GRID.cell), Math.round(this.pos.z / GRID.cell), ctx.time);
    if (own?.ok && Math.abs(own.y - this.pos.y) <= GRID.maxRise) {
      if (this.toMap) this.toMap.there = true;
      return false;
    }
    this.wish = { x: 0, z: 0 };
    this.jumpWish = false;
    if (!own) return true;
    const m = (this.toMap ??= { seek: 1, failed: [], spot: null, until: 0, there: false });
    if (m.spot) {
      const d = distXZ(this.pos, m.spot);
      if (d > 0.1 && ctx.time < m.until) {
        const v = Math.min(BANDIT.chaseSpeed, 6 * d) / d;
        this.wish = { x: (m.spot.x - this.pos.x) * v, z: (m.spot.z - this.pos.z) * v };
        return true;
      }
      if (d <= 0.1) {
        m.there = true; // (its middle may round to a neighbour that is not known: the floor it stands on is)
        return false;
      }
      m.failed.push(m.spot);
      m.spot = null;
      m.seek = 1;
    }
    const q = this.knownFloor(ctx, g, m);
    if (q === null) return null;
    if (q) {
      m.spot = q;
      m.until = ctx.time + distXZ(this.pos, q) / BANDIT.walkSpeed + 1;
    }
    return true;
  }
  /** Thrown or shoved, it has come to rest with its middle past an edge: from there its footing rule refuses every way, and it would stand
   *  there for good. First a step in, onto what holds it. True: on that step. (Nobody in a Bandit King's squad: his fight is as it was.) */
  private stepsIn(ctx: SimContext): boolean {
    const s = this.inTo;
    if (s) {
      const d = distXZ(this.pos, s.at);
      if (d > 0.1 && ctx.time < s.until && this.grounded) {
        const v = Math.min(BANDIT.walkSpeed, 4 * d) / d;
        this.wish = { x: (s.at.x - this.pos.x) * v, z: (s.at.z - this.pos.z) * v };
        this.jumpWish = false;
        return true;
      }
      this.inTo = null;
      // (what it was told of the way up while it hung there was about a place over nothing: asked again from here)
      this.wayAsk.held = this.second = null;
      this.wayRefused = null;
    }
    const still = this.grounded && this.onSolid && !this.ledged && this.action === 'none' && Math.hypot(this.vel.x, this.vel.z) < 0.1 && this.findsWays();
    this.hangT = still ? this.hangT + ctx.dt : 0;
    if (this.hangT < BANDIT_AI.hangs) return false;
    this.hangT = 0;
    const at = this.stepHolding(ctx);
    if (at) this.inTo = { at, until: ctx.time + BANDIT_AI.wayGiveUp };
    return false;
  }
  /** A floor higher over the ground than the ordinary map knows? */
  private standsHigh(ctx: SimContext, q: Readonly<Vec3>): boolean {
    return q.y - ctx.physics.terrainHeight(q.x, q.z) > GRID.deckAbove;
  }
  /** Is `q` on a deck with ground under it that this body could stand on? (The two maps that keep one floor a place know only that ground.)
   *  Asked only after a no. */
  private overOpenGround(ctx: SimContext, q: Readonly<Vec3>): boolean {
    for (const place of UNDER_DECK) if (this.deckAt(ctx, q, place, false)) return true;
    return false;
  }
  /** …at one place of UNDER_DECK, by four ground queries at most. `bare`: only the ground itself counts as ground, not a floor built on it (the
   *  platform under a watchtower's roof: the maps that keep one floor a place know their way there). */
  private deckAt(ctx: SimContext, q: Readonly<Vec3>, [dx, dz]: readonly [number, number], bare: boolean): boolean {
    const x = q.x + dx;
    const z = q.z + dz;
    let g = ctx.physics.groundHeight(x, z, q.y + 0.05, this.groundOut);
    if (!g.solid || q.y - g.y > MOVE.stepHeight) return false;
    // down through what the deck is made of (boards on a beam), as thick as that is
    for (let n = 0; n < 3 && g.solid; n++) {
      const under: number = g.solid.box.min.y;
      g = ctx.physics.groundHeight(x, z, under, this.groundOut);
      if (under - g.y < this.stand || (bare && g.solid)) continue;
      const feet = { x, y: g.y, z };
      // (something may stand there and reach up INTO the deck: the look down passes that over)
      return !hazardFor(ctx.physics, feet, R, this.stand) && ctx.physics.isFree(bodyBox({ pos: { x, y: feet.y + MOVE.stepHeight + 0.02, z }, radius: R * 0.9, height: this.stand - MOVE.stepHeight - 0.05 }));
    }
    return false;
  }
  /** One of today's maps (`high`, `gen`) has said no to `at`: if that is a deck over open ground, the same question goes to the map with two
   *  floors a place, from the next step on. False: it is not one, and the no stands. */
  private askTwo(ctx: SimContext, at: Readonly<Vec3>, gen: number, high: boolean): boolean {
    if (!this.overOpenGround(ctx, at)) return false;
    const ground = this.twoMap(ctx);
    this.second = { at: { ...at }, high, gen, twoGen: ground.sync() };
    if (this.toMap) this.toMap.there = true; // (it stands where it is until the answer)
    return true;
  }
  /** May it ask a planner of its own for a way (up to him, or home)? Never in a Bandit King's squad (pursuing or not), never a
   *  squad's leader (the lieutenant walks ways to the player only: walksWays). */
  private findsWays(): boolean {
    return !KING_OF_SQUAD.has(this.squad!) && !(this as unknown as Partial<SquadLeader>).besieged;
  }
  /** May it go by such ways to the PLAYER (takeWayUp)? The lieutenant too, though he finds no others. */
  protected walksWays(): boolean {
    return this.findsWays();
  }
  /** Is this point of a way to the player, or the leg to it `from` the one before, no place for it? */
  protected offLimits(ctx: SimContext, q: Readonly<Vec3>, _from: Readonly<Vec3>): boolean {
    return this.notHis(ctx, q);
  }
  /** The last known place, on the floor there: he may have been seen, or told of, in mid-jump, and nobody stands up there. (The
   *  highest floor under his whole body: at a rim his middle may be over nothing.) */
  private knownPlace(ctx: SimContext): Vec3 | null {
    const lk = this.lastKnown;
    if (!lk || lk.y - this.pos.y <= BANDIT_AI.swingDy) return lk; // (not above it whatever is under him)
    const y = groundTopY(ctx.physics, lk.x, lk.z, lk.y + 0.05);
    return lk.y - y > 0.05 ? { x: lk.x, y, z: lk.z } : lk;
  }
  /** The question itself, from HIS place (`at`) down to its own: a tower's top is small, so a "no" comes at once. Begun only with
   *  both on their feet (from the top of a jump there is never a way); `foe` null: it does not perceive him, only knows the place.
   *  `inTurn`: asked on a raised walk, where many ask at once (mayAskInTurn). */
  private askWay(ctx: SimContext, at: Readonly<Vec3>, foe: Actor | null, gen: number, high: boolean, inTurn = false): void {
    if (!this.wayAsk.held && (!(this.grounded && (!foe || foe.view().grounded)) || !(inTurn ? mayAskInTurn(ctx, this, this.id) : mayAsk(ctx)))) return;
    const two = this.second;
    const plan = two ? (this.twoPlan ??= wayPlannerOf(this.twoGround!)) : high ? (this.highPlan ??= wayPlannerOf(this.highGround!)) : (this.wayPlan ??= wayPlannerOf(this.wayGround!));
    const from = this.wayAsk.held?.from ?? { ...(two ? two.at : at) };
    const r = wayOnFoot(this.wayAsk, plan, from, this.pos, ctx.time, GRID.stairRise + 0.1);
    if (r === 'unknown') return;
    if (!two && r === 'none' && this.askTwo(ctx, from, gen, high)) return;
    // (a no of the second map's is kept in the first one's terms: neither is asked again before those are met)
    if (two) ({ gen, high } = two);
    if (r === 'none' || r === 'unproven') {
      this.refuseWay(from, gen, r === 'none' ? { ...this.pos } : null, high);
      return;
    }
    // its own copy (the route is the planner's), turned round: from beside it (the last point is where it stood) up to him
    const path: WayPoint[] = [];
    for (let k = r.length - 2; k >= -1; k--) this.addWayPoint(ctx, path, k >= 0 ? r[k] : from);
    const off = path.findIndex((q, k) => this.offLimits(ctx, q, k ? path[k - 1] : this.pos));
    // (in the drill yard and in a closed room, over ground that is not his: from another place there may be a way round it, so he asks again once he stands elsewhere)
    if (off >= 0) return this.refuseWay(from, gen, this.closedIn(ctx) && this.notHis(ctx, path[off]) ? { ...this.pos } : null, high);
    for (let k = path.length - 2; k >= 0; k--) path[k].rest = path[k + 1].rest + distXZ(path[k], path[k + 1]);
    // it has walked on while the search ran: in at the nearest point of the open ground before the first tight one
    let i = 0;
    while (i + 1 < path.length && !path[i].tight && !path[i + 1].tight && distXZ(this.pos, path[i + 1]) < distXZ(this.pos, path[i])) i++;
    // (on a raised walk nearly every point is tight: there in at the leg he stands on already. Sent back to where he had asked, each turned round into
    // his mates)
    if (inTurn)
      for (let k = Math.min(path.length - 1, i + DECK.joins); k > i; k--)
        if (this.offLeg(path[k - 1], path[k]) <= DECK.joinsOff && this.walksTo(ctx, path[k])) {
          i = k;
          break;
        }
    this.replan = null;
    this.second = null;
    if (two) this.byTwo = two;
    this.way = { at: { ...from }, high, path, i, gen, twoGen: two?.twoGen, best: distXZ(this.pos, path[i]) + path[i].rest, stuck: 0, round: false };
    this.resetStuck();
    this.detour = null; // (one from before would call it off the stair at the top)
    if (inTurn) {
      this.holdUntil = -Infinity; // (nor does he hold back up there for what failed down here)
      this.holdAnchor = null;
    }
  }
  /** m in plan from him to the leg from `a` to `b`. */
  private offLeg(a: Readonly<Vec3>, b: Readonly<Vec3>): number {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const t = clamp(((this.pos.x - a.x) * dx + (this.pos.z - a.z) * dz) / Math.max(dx * dx + dz * dz, 1e-6), 0, 1);
    return Math.hypot(this.pos.x - a.x - t * dx, this.pos.z - a.z - t * dz);
  }
  /** Can he walk straight to `q`: nothing at knee height in the line, and no more than a step up or down anywhere on it? */
  private walksTo(ctx: SimContext, q: Readonly<Vec3>): boolean {
    const knee = MOVE.stepHeight + 0.05;
    if (!ctx.physics.lineOfSight(setV(LOS_A, this.pos.x, this.pos.y + knee, this.pos.z), setV(LOS_B, q.x, q.y + knee, q.z))) return false;
    const n = Math.max(1, Math.ceil(distXZ(this.pos, q) / 0.4));
    let y = this.pos.y;
    for (let k = 1; k <= n; k++) {
      const g = ctx.physics.groundHeight(this.pos.x + ((q.x - this.pos.x) * k) / n, this.pos.z + ((q.z - this.pos.z) * k) / n, y + knee, this.groundOut).y;
      if (Math.abs(g - y) > MOVE.stepHeight + 0.02) return false;
      y = g;
    }
    return Math.abs(y - q.y) <= MOVE.stepHeight;
  }
  /** Add `p` to the way; a leg cut slantwise across a corner with nothing under it goes round by that corner instead (the
   *  planner compares the two cells' heights, not what lies between them). `home`: every leg is judged by its own footing rule
   *  (stepsAlong) instead. False: the leg to `p` does not pass, and no corner helps (it is added all the same). */
  private addWayPoint(ctx: SimContext, path: WayPoint[], p: Readonly<Vec3>, home = false): boolean {
    const a = path[path.length - 1];
    const walks = (u: Readonly<Vec3>, v: Readonly<Vec3>) => (home ? this.stepsAlong(ctx, u, v) : this.footingAlong(ctx, u, v));
    const slant = !!a && Math.abs(a.x - p.x) > 0.3 && Math.abs(a.z - p.z) > 0.3;
    let good = true;
    if (a && (slant || home) && !walks(a, p)) {
      good = false;
      for (let s = 0; slant && s < 2; s++) {
        const x = s ? a.x : p.x;
        const z = s ? p.z : a.z;
        const c = { x, y: ctx.physics.groundHeight(x, z, Math.max(a.y, p.y) + MOVE.stepHeight).y, z };
        if (!walks(a, c) || !walks(c, p)) continue;
        path.push({ ...c, tight: true, rest: 0, corner: true });
        good = true;
        break;
      }
    }
    let tight = false;
    for (let s = 0; s < 4 && !tight; s++) {
      const g = ctx.physics.groundHeight(p.x + (s === 0 ? 1 : s === 1 ? -1 : 0), p.z + (s === 2 ? 1 : s === 3 ? -1 : 0), p.y + JUMP_CLEARANCE, this.groundOut);
      tight = Math.abs(g.y - p.y) > MOVE.stepHeight;
    }
    path.push({ x: p.x, y: p.y, z: p.z, tight, rest: 0 });
    return good;
  }
  /** Is there floor under the straight line from `a` to `b`, nowhere more than a step below the lower of the two? */
  private footingAlong(ctx: SimContext, a: Readonly<Vec3>, b: Readonly<Vec3>): boolean {
    const n = Math.max(1, Math.ceil(distXZ(a, b) / 0.25));
    const low = Math.min(a.y, b.y) - MOVE.stepHeight;
    for (let k = 1; k < n; k++) if (ctx.physics.groundHeight(a.x + ((b.x - a.x) * k) / n, a.z + ((b.z - a.z) * k) / n, Math.max(a.y, b.y) + MOVE.stepHeight, this.groundOut).y < low) return false;
    return true;
  }
  /** One step along the way up, facing the player (at `at`). False: it has ended, or is given up. */
  private walkWay(ctx: SimContext, w: Way, at: Readonly<Vec3>): boolean {
    // (no step of its way is deeper than maxRise: it never walks off the stair's high side)
    const r = this.alongWay(ctx, w, BANDIT.chaseSpeed, GRID.maxRise);
    if (r !== 'on' && this.replan) {
      // the old way has ended before the new answer is in (the gate that closed stands on it)
      this.way = null;
      this.replan.until = ctx.time + BANDIT_AI.wayReplan;
      this.wish = { x: 0, z: 0 };
      this.jumpWish = false;
      this.wantYaw = yawToward(this.pos, at);
      return true;
    }
    if (r !== 'on' && this.grounded && at.y - this.pos.y <= BANDIT_AI.swingDy) {
      this.dropWay(); // (up there: the way has served)
      return false;
    }
    if (r === 'end' && dist3(at, w.at) > 1) {
      // (it has come to where he WAS when it asked; he has gone on up meanwhile. Nothing wrong with the way: the next question, from here)
      this.dropWay();
      return false;
    }
    if (r !== 'on') {
      // shoved or fallen off it: it asks afresh from where it is, a few times at most. The end, and he is still too high (he
      // stands on something up there), or no headway: no use walking it again
      // (knocked back, or a mate stands in it: nothing said about the way)
      const mate = r === 'stuck' && this.mateAhead(ctx, w.path[w.i], true);
      if (!mate) this.failsUp(ctx, w, r);
      if ((r === 'off' && (ctx.time - this.pushedAt < BANDIT_AI.wayPushed || this.wayLost++ < BANDIT_AI.wayAgain)) || mate) this.dropWay();
      else this.refuseWay(w.at, w.gen, null, !!w.high);
      return false;
    }
    this.releaseMelee();
    this.wantYaw = yawToward(this.pos, at); // (it keeps its eyes on him: turned away it would lose him)
    return true;
  }
  /** One step along any way, at `speed`, over drops of at most `drop`. 'on': it walks; 'end': the last point is reached; 'off':
   *  shoved or fallen off the route; 'stuck': no headway for wayGiveUp s. `deck`: on a raised walk he minds his mates and the rails' ends. */
  private alongWay(ctx: SimContext, w: Way, speed: number, drop: number, deck = false): 'on' | 'end' | 'off' | 'stuck' {
    const P = w.path;
    let p = P[w.i];
    let n: WayPoint | undefined = P[w.i + 1];
    let d = distXZ(this.pos, p);
    // (gone round mates who stand on a point, he may be too far to one side of it ever to come near it)
    const round = deck && BANDIT_TEST.past && this.aside.side !== 0 && ctx.time - this.aside.seen <= DECK.keeps;
    // points passed: within a metre in the open; on a stair or a ledge at the point itself, or just beside it and already beyond
    for (;;) {
      const exact = p.tight || !!n?.tight;
      const beyond = !!n && d < (round ? DECK.passes : 0.5) && (this.pos.x - p.x) * (n.x - p.x) + (this.pos.z - p.z) * (n.z - p.z) > 0 && (d < 0.5 || this.pointBarred(ctx, p));
      if (d >= (exact ? 0.35 : 1) && !beyond) break;
      if (!n) return 'end';
      p = n;
      n = P[++w.i + 1];
      d = distXZ(this.pos, p);
      w.round = false;
    }
    // shoved or fallen off it: it is not where the route goes on
    const from = w.i > 0 ? P[w.i - 1] : null;
    const left = d + p.rest;
    if (left > w.best + 2 || (this.grounded && from && this.pos.y < Math.min(from.y, p.y) - 0.6)) return 'off';
    // HEADWAY is what is left of the way, not how near he is (a stair may lead away from him first). The grid's cells are 1.5 m:
    // it can take two faces of a steep bank for two easy steps, and only its legs find out
    if (left < w.best - BANDIT_AI.wayHeadway) {
      w.best = left;
      w.stuck = w.queued = 0;
      this.aside.held = this.aside.turns = this.aside.back = 0;
    } else if ((p.tight || n?.tight) && (w.queued ?? 0) < BANDIT_AI.wayQueue && this.mateAhead(ctx, p, w.stuck + ctx.dt >= BANDIT_AI.wayGiveUp - 1e-9)) {
      // (a mate on the stair before it: he will move on, or be done there; the way is as good as it was)
      w.queued = (w.queued ?? 0) + ctx.dt;
    } else w.stuck += ctx.dt;
    if (w.stuck >= BANDIT_AI.wayGiveUp - 1e-9) return 'stuck';
    let past = false;
    if (deck) {
      const l = Math.max(d, 1e-3);
      const ux = (p.x - this.pos.x) / l;
      const uz = (p.z - this.pos.z) / l;
      this.goes = { x: ux, z: uz, t: ctx.time };
      past = BANDIT_TEST.past && this.caught(ctx, w, ux, uz) && this.pastMates(ctx, w, ux, uz);
      if (!past && this.roundsCorner(ctx, w, p, d, ux, uz, speed)) return 'on';
    }
    if (!past && (w.round || (w.stuck > 0.4 && !p.tight))) {
      // a post or a mate in the open: its ordinary steering takes it round, as far as this point
      w.round = true;
      this.moveTo(ctx, p, speed, 0.3);
    } else {
      // straight at the point: its steering looks 1.5 m ahead and hops up stairs, cuts their corners or shies from the wall beyond
      const l = Math.max(d, 1e-3);
      const ux = (p.x - this.pos.x) / l;
      const uz = (p.z - this.pos.z) / l;
      let v = this.pace(ctx, speed);
      if (n && (p.tight || n.tight)) {
        // slow enough at a corner to turn on the stair, not beside it
        const turn = (ux * (n.x - p.x) + uz * (n.z - p.z)) / Math.max(distXZ(p, n), 1e-3);
        if (turn < 0.95) {
          const c = 1.5 + 3 * Math.max(0, turn);
          v = Math.min(v, Math.sqrt(c * c + 60 * Math.max(0, d - 0.35)));
        }
      }
      if (!this.grounded) v = Math.min(v, 3, 4 * d); // (a hop onto a stair 2.4 m wide must come down on it)
      if (past) GO.v = Math.min(GO.v, v);
      const go = past ? GO : deck && this.grounded ? this.besideMates(ctx, ux, uz, v) : null;
      this.wish.x = go ? go.x * go.v : ux * v;
      this.wish.z = go ? go.z * go.v : uz * v;
      this.dropLimit = drop;
      // the way may join a stair from the SIDE, over a riser its feet do not climb (the planner looked from above, where that is
      // a drop of less than maxRise): held against it for a moment, it hops up. Never a bank: that is terrain
      this.jumpWish = this.grounded && w.stuck > 0.2 && p.y > this.pos.y - MOVE.stepHeight && this.heldBySolid(ux, uz);
    }
    return 'on';
  }
  /** Does another enemy stand right before it, on the way to `p`? `sure`: it gives the way up on a no, so a no is asked of every enemy (once a way). */
  private mateAhead(ctx: SimContext, p: Readonly<Vec3>, sure = false): boolean {
    return this.oneAhead(enemiesRound(ctx, this.pos), p) || (sure && this.oneAhead(ctx.actors, p));
  }
  private oneAhead(of: readonly Actor[], p: Readonly<Vec3>): boolean {
    const l = Math.max(distXZ(this.pos, p), 1e-3);
    for (const a of of) {
      if (a === this || !isEnemyActor(a) || !a.alive() || Math.abs(a.pos.y - this.pos.y) > 1.2) continue;
      const x = a.pos.x - this.pos.x;
      const z = a.pos.z - this.pos.z;
      const d = Math.hypot(x, z);
      if (d < 1.1 && x * (p.x - this.pos.x) + z * (p.z - this.pos.z) > 0.3 * d * l) return true;
    }
    return false;
  }
  /** Pressed, going (ux, uz), against a solid it may jump onto? */
  private heldBySolid(ux: number, uz: number): boolean {
    for (const c of this.walls) if (c.solid && c.solid.tag !== 'trunk' && !c.solid.slideTop && c.normal.x * ux + c.normal.z * uz < -0.3 && c.solid.box.max.y - this.pos.y <= JUMP_CLEARANCE) return true;
    return false;
  }

  // ---------------------------------------------------------------- the way home
  private home: Home | null = null;
  private homeGround: GroundPlanner | null = null;
  /** …and the higher map, for one who begins his way home on a floor the ordinary one does not know. */
  private homeHigh: GroundPlanner | null = null;
  private homeHighPlan: WayPlanner | null = null;
  private homePlan: WayPlanner | null = null;
  /** …and the one with two floors a place, for one on a deck over open ground whom neither has got home. */
  private homeTwo: GroundPlanner | null = null;
  private homeTwoPlan: WayPlanner | null = null;
  private readonly homeAsk = newWayAsker();

  private dropHome(): void {
    this.home = null;
    this.homeAsk.held = null;
  }
  /** The straight walk home from its beginning: what the steering or an edge it followed concluded earlier does not count. */
  private walkStraight(h: Home): void {
    h.stage = 'straight';
    h.way = null;
    h.near = distXZ(this.pos, this.post);
    h.near = distXZ(this.pos, this.post);
    h.rim = h.stall = 0;

    this.steer.resetEpisode();
  }
  /**
   * UNAWARE AND AWAY FROM ITS POST: straight home; where that gives up (a tower's rim, a stair's edge, a corner its steering
   * finds no way out of) by its planner's route, over drops its ordinary footing rule allows. No such way: it stands where it
   * is and tries again every homeAgain s. True: it is on its way (or about to be); false: there is no way.
   * Where the straight walk works this asks nothing and makes nothing.
   */
  private goHome(ctx: SimContext): boolean {
    if (this.leavesArena(ctx, this.post.x, this.post.z, this.post.y)) {
      this.dropHome(); // (posted beyond the open act's arena: as long as it is open there is no way)
      return false;
    }
    if (!this.home) this.walkStraight((this.home = { stage: 'straight', way: null, spot: null, until: 0, next: -Infinity, near: 0, rim: 0, stall: 0, tries: 0, none: false, high: false, two: false, seek: 0, failed: [] }));
    const h = this.home;
    if (h.stage === 'wait') {
      if (ctx.time < h.until) return this.waitHome(h, h.until, h.none);
      // (no way a moment ago: it asks again from where it stands, it does not pace the rim first)
      if (h.none) this.beginAsk(ctx, h);
      else this.walkStraight(h);
    }
    if (h.stage === 'way') {
      const w = h.way!;
      // (a gate has opened or closed: the route is void)
      const r = this.homeMap(ctx, h).sync() === w.gen ? this.alongWay(ctx, w, BANDIT.walkSpeed, BANDIT_AI.maxDrop) : 'off';
      if (r === 'on') {
        if (Math.hypot(this.wish.x, this.wish.z) > 0.1) this.wantYaw = Math.atan2(this.wish.x, this.wish.z);
        return true;
      }
      if (r === 'stuck') {
        // the grid takes this leg for a way and its legs do not (or a mate stands there): another one the next time
        let a = w.i - 1;
        let b = w.i;
        while (a > 0 && w.path[a].corner) a--;
        while (w.path[b].corner) b++;
        if (a >= 0) this.homeMap(ctx, h).excludeLeg(w.path[a], w.path[b], ctx.time + BANDIT_AI.homeShun);
        h.way = null;
        return this.waitHome(h, Math.max(h.next, ctx.time + 1), false);
      }
      this.walkStraight(h); // (its end lies within a metre of the post; shoved off the route it may stand anywhere)
    }
    if (h.stage === 'straight') {
      const moving = this.moveTo(ctx, this.post, BANDIT.walkSpeed, 0.3) === 'moving';
      const d = distXZ(this.pos, this.post);
      if (d < h.near - 0.5) {
        h.near = d;
        h.rim = h.stall = 0;
      } else {
        h.stall += ctx.dt;
        if (this.edge) h.rim += ctx.dt;
      }
      if (moving && h.rim < BANDIT_AI.homeRim && h.stall < BANDIT_AI.homeStall) return true;
      this.wish = { x: 0, z: 0 };
      this.jumpWish = false;
      if (ctx.time < h.next) return this.waitHome(h, h.next, false);
      this.beginAsk(ctx, h);
    }
    return this.askHome(ctx, h);
  }
  private homeMap(ctx: SimContext, h: Home): GroundPlanner {
    if (h.two) return (this.homeTwo ??= gentlePlanner(ctx.physics, R, this.stand, BANDIT_AI.maxDrop, true, 2));
    if (h.high) return (this.homeHigh ??= gentlePlanner(ctx.physics, R, this.stand, BANDIT_AI.maxDrop, true));
    return (this.homeGround ??= gentlePlanner(ctx.physics, R, this.stand, BANDIT_AI.maxDrop));
  }
  private beginAsk(ctx: SimContext, h: Home): void {
    h.stage = 'ask';
    h.tries = 0;
    h.high = this.standsHigh(ctx, this.pos);
    h.two = false;
    h.seek = 0;
    h.spot = this.stepHolding(ctx);
    h.until = ctx.time + BANDIT_AI.wayGiveUp;
  }
  private waitHome(h: Home, until: number, none: boolean): boolean {
    h.stage = 'wait';
    h.until = until;
    h.none = none;
    this.wantYaw = this.postYaw;
    return !none;
  }
  /** Its middle over nothing: first the step IN; then the question, from where it stands to its post. */
  private askHome(ctx: SimContext, h: Home): boolean {
    if (h.spot) {
      const d = distXZ(this.pos, h.spot);
      if (d > 0.1 && ctx.time < h.until) {
        // straight at it, not by moveTo: its look ahead refuses every way from a place that is itself past the edge
        const v = Math.min(BANDIT.walkSpeed, 4 * d) / d;
        this.wish = { x: (h.spot.x - this.pos.x) * v, z: (h.spot.z - this.pos.z) * v };
        this.wantYaw = yawToward(this.pos, h.spot);
        return true;
      }
      if (d > 0.1 && h.seek < 0) h.failed.push(h.spot);
      h.spot = null;
    }
    if (h.seek > 0) {
      const q = this.knownFloor(ctx, this.homeMap(ctx, h), h);
      if (q === undefined) return true;
      h.seek = -1;
      if (!q) {
        if (h.two || !this.findsWays() || !this.overOpenGround(ctx, this.pos)) return this.waitHome(h, h.next, true);
        h.two = true; // (that map has given up: the same question once more, to the one that knows the deck)
        h.seek = h.tries = 0;
        return true;
      }
      h.spot = q; // (there first, then the question again)
      h.until = ctx.time + distXZ(this.pos, q) / BANDIT.walkSpeed + 1;
      return true;
    }
    if (!this.homeAsk.held && (!this.grounded || !mayAsk(ctx))) return true;
    const ground = this.homeMap(ctx, h);
    const plan = h.two ? (this.homeTwoPlan ??= wayPlannerOf(ground, true)) : h.high ? (this.homeHighPlan ??= wayPlannerOf(ground, true)) : (this.homePlan ??= wayPlannerOf(ground, true));
    const gen = ground.sync();
    const from = this.homeAsk.held?.from ?? { ...this.pos };
    // (a level may give a post's height a little off its floor)
    const to = { x: this.post.x, y: ctx.physics.groundHeight(this.post.x, this.post.z, this.post.y + MOVE.stepHeight).y, z: this.post.z };
    const r = wayOnFoot(this.homeAsk, plan, from, to, ctx.time, BANDIT_AI.maxDrop + 0.1);
    if (r === 'unknown') return true;
    h.next = ctx.time + BANDIT_AI.homeAgain;
    if (r === 'none' || r === 'unproven') {
      if (h.seek < 0) return this.waitHome(h, h.next, true);
      h.seek = 1;
      return true;
    }
    const path: WayPoint[] = [];
    this.addWayPoint(ctx, path, from, true);
    for (let k = 0; k < r.length; k++) {
      // the grid compares the floors under two cells' MIDDLES; on a stair its feet stand a riser higher, and the edge it walks off
      // may be higher still. A leg its footing rule would refuse is left out and the question put again (the last leg is not the
      // search's: it ends beside the goal)
      if (this.addWayPoint(ctx, path, r[k], true) || k === r.length - 1 || h.tries >= GRID.maxExcluded) continue;
      if (!ground.excludeLeg(k ? r[k - 1] : from, r[k], ctx.time + BANDIT_AI.homeShun)) continue;
      h.tries++;
      return true;
    }
    for (let k = path.length - 2; k >= 0; k--) path[k].rest = path[k + 1].rest + distXZ(path[k], path[k + 1]);
    h.way = { at: to, path, i: 0, gen, best: distXZ(this.pos, path[0]) + path[0].rest, stuck: 0, round: false };
    h.stage = 'way';
    return true;
  }
  /**
   * The planner said no, and perhaps only because it does not know the floor it stands on: it keeps ONE floor a place, and of a landing
   * over open ground that is the ground. The nearest floor it does know, straight across what holds it (the top of the stair it came
   * up by); null: it stands on a known one, or there is none within 6 m; undefined: not yet looked at all (four places a step).
   * (Its own height goes with every look: a map with two floors a place answers for the one it stands on, the others take no notice.)
   */
  private knownFloor(ctx: SimContext, g: GroundPlanner, h: FloorSeek): Vec3 | null | undefined {
    const i = Math.round(this.pos.x / GRID.cell);
    const j = Math.round(this.pos.z / GRID.cell);
    if (h.seek === 1) {
      const own = g.look(i, j, ctx.time, this.pos.y);
      if (!own) return undefined;
      if (own.ok && Math.abs(own.y - this.pos.y) <= GRID.maxRise) {
        // (on a rim, half over the steps below: the grid has it on those steps already, and the first leg from up here is deeper than any
        // it may take. Down onto them first)
        const at = { x: i * GRID.cell, y: own.y, z: j * GRID.cell };
        const lies = this.pos.y - own.y > MOVE.stepHeight && !h.failed.some((q) => distXZ(q, at) < 0.1) && this.stepsAlong(ctx, this.pos, at, true);
        return lies ? at : null;
      }
    }
    for (let n = 0; n < 4; n++, h.seek++) {
      const k = h.seek - 1;
      if (k >= SEEK_ROUND.length) {
        h.failed = []; // (none left: all of them again the next time)
        return null;
      }
      const c = g.look(i + SEEK_ROUND[k][0], j + SEEK_ROUND[k][1], ctx.time, this.pos.y);
      if (!c) return undefined; // (the step's cells are spent: here again on the next)
      if (c.ok && !h.failed.some((q) => distXZ(q, c) < 0.5) && this.stepsAlong(ctx, this.pos, c, true)) return { x: c.x, y: c.y, z: c.z };
    }
    return undefined;
  }
  /**
   * Its middle over a drop deeper than maxDrop: the place on the step that really holds it up, a little in from the edge, nearest
   * to its middle; null when its middle has a floor. Its feet rest on that very top, so the top reaches in under its body: the
   * place is at most its half width and homeInset away along either axis, level with its feet, and the straight line there
   * leads off the drop, never over a new one. Only one with room for its body counts.
   */
  private stepHolding(ctx: SimContext): Vec3 | null {
    const p = this.pos;
    if (!this.grounded || p.y - ctx.physics.groundHeight(p.x, p.z, p.y + 0.05, this.groundOut).y <= BANDIT_AI.maxDrop) return null;
    let best: Vec3 | null = null;
    const offer = (x: number, z: number) => {
      const q = { x, y: p.y, z };
      if ((best && distXZ(p, q) >= distXZ(p, best)) || this.leavesArena(ctx, x, z)) return;
      // (from step height up: on a stair the next riser reaches in under its feet, and it steps up onto it)
      if (ctx.physics.isFree(bodyBox({ pos: { x, y: p.y + MOVE.stepHeight + 0.02, z }, radius: R * 0.9, height: this.stand - MOVE.stepHeight - 0.05 }))) best = q;
    };
    for (const s of ctx.physics.querySolids(bodyBox({ pos: { x: p.x, y: p.y - MOVE.stepHeight, z: p.z }, radius: R, height: MOVE.stepHeight + 0.05 }))) {
      const b = s.box;
      // (its own top, or the next riser down: beside a landing the corner it rests on may have no room for it)
      if (b.max.y - p.y > 0.05 || p.y - b.max.y > MOVE.stepHeight || isUnstandableTop(s)) continue;
      const cx = (b.min.x + b.max.x) / 2;
      const cz = (b.min.z + b.max.z) / 2;
      const hx = Math.max(0, (b.max.x - b.min.x) / 2 - BANDIT_AI.homeInset);
      const hz = Math.max(0, (b.max.z - b.min.z) / 2 - BANDIT_AI.homeInset);
      if (s.shape === 'cylinder') {
        const l = Math.max(distXZ(p, { x: cx, y: 0, z: cz }), 1e-3);
        const k = Math.min(1, Math.min(hx, hz) / l);
        offer(cx + (p.x - cx) * k, cz + (p.z - cz) * k);
      } else offer(clamp(p.x, cx - hx, cx + hx), clamp(p.z, cz - hz, cz + hz));
    }
    // (the ground itself holds it by a corner of its feet: the lip of a sheer bank)
    for (const sx of [-0.9, 0.9]) for (const sz of [-0.9, 0.9]) if (Math.abs(ctx.physics.terrainHeight(p.x + sx * R, p.z + sz * R) - p.y) <= 0.05) offer(p.x + sx * R, p.z + sz * R);
    return best;
  }
  /** Do its feet get from `a` to `b` in a straight line by its ordinary footing rule? Its feet stand on the HIGHEST floor under its
   *  whole body, and a drop counts from there. `onto`: with room for its body all along (no wall
   *  across it), and do they then stand on `b`'s own floor, not on one over it? */
  private stepsAlong(ctx: SimContext, a: Readonly<Vec3>, b: Readonly<Vec3>, onto = false): boolean {
    const n = Math.max(1, Math.ceil(distXZ(a, b) / 0.25));
    const f = { x: a.x, y: groundTopY(ctx.physics, a.x, a.z, a.y + MOVE.stepHeight), z: a.z };
    for (let k = 1; k <= n; k++) {
      const x = a.x + ((b.x - a.x) * k) / n;
      const z = a.z + ((b.z - a.z) * k) / n;
      if (!supportedAt(ctx.physics, f, x, z, R, this.stand, BANDIT_AI.maxDrop) || this.steer.closed?.(a, x, z)) return false;
      f.x = x;
      f.y = groundTopY(ctx.physics, x, z, f.y + MOVE.stepHeight);
      f.z = z;
      if (onto && !ctx.physics.isFree(bodyBox({ pos: { x, y: f.y + MOVE.stepHeight + 0.02, z }, radius: R * 0.9, height: this.stand - MOVE.stepHeight - 0.05 }))) return false;
    }
    return b.y - f.y <= MOVE.stepHeight && (!onto || f.y - b.y <= MOVE.stepHeight);
  }

  // ---------------------------------------------------------------- LETS GO (EnemySpawn.letGo)
  /**
   * He lets go of a player who runs away: more than `post` m from his post and the player more than `gap` m from him (in plan), both
   * for letGoAfter s, and he walks home. Only a player he perceives within `gap` again, or a hit, brings him round. Home, or with no
   * way there, he searches (endHome). True: he is on his way home and this step's walking is done; false: the step goes on as ever.
   */
  private lettingGo(ctx: SimContext, far: { readonly post: number; readonly gap: number }): boolean {
    if (KING_OF_SQUAD.has(this.squad!)) return false;
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    const away = !p || distXZ(p.pos, this.pos) > far.gap;
    if (!this.goingHome) {
      const siege = this.leadersPerch() !== null; // (his lieutenant holds a perch: he stays with him)
      this.letGoT = p && away && !siege && this.aware === 'alert' && distXZ(this.pos, this.post) > far.post ? this.letGoT + ctx.dt : 0;
      // (within the gap he fights on, and lets go by his own clock; and the call is void once his lieutenant, struck or met on his way, fights again)
      if (!p || !away || siege || LEADER_OF_SQUAD.get(this.squad!)?.fights()) this.letGoCalled = false;
      if (!this.letGoCalled && this.letGoT < BANDIT_AI.letGoAfter - 1e-9) return false;
      if (!this.freeToGo(ctx)) return false;
      this.startHome(ctx);
    }
    // what perceive() keeps from step to step (without it his first look round would take the player for one who has respawned)
    this.seen = false;
    this.heard = false;
    this.playerId = p ? p.id : null;
    if (p) this.prevPlayerPos = { ...p.pos };
    if (p) this.lastLook.look(ctx.time);
    this.sinceSeen += ctx.dt;
    // (a player nobody can perceive, Phase, is not met by coming near; nor one behind a wall or high above him who makes no noise)
    // (one who has been cut off before is not deaf again with every try)
    if (p && (!away || this.cutAt) && !isPhased(p) && !stealthOf(p).untargetable && (this.seesRound(ctx, p) || this.hears(ctx, p))) {
      this.becomeAlert(ctx, 'sight', p.pos);
      return false;
    }
    this.trackLedge(ctx); // (nobody is below him now: his ordinary footing)
    if (this.atPost(ctx)) {
      this.dropHome();
      if (this.grounded && Math.hypot(this.vel.x, this.vel.z) < 0.3) this.endHome(ctx);
      return true;
    }
    if (Math.hypot(this.vel.x, this.vel.z) > 1) this.cameFrom = Math.atan2(-this.vel.x, -this.vel.z);
    // (as an ordinary bandit in idle(), the lieutenant too: straight on alone he would stand deaf and wounded before the first wall)
    if (!this.goHome(ctx)) this.endHome(ctx); // (no way: search() has him try it again)
    return true;
  }
  /** His way home is over, at his post or where there is no way on: he searches there as ever, with all his senses, looking about him
   *  round the way he has come (whoever followed him is there). Unaware, and whole (idle), only when that has ended. */
  private endHome(ctx: SimContext): void {
    this.goingHome = false;
    this.dropHome();
    this.steer.resetEpisode();
    this.becomeSearching(ctx); // (he is 'searching' already: setAwareness does nothing, so its part is done above)
    this.arrived = true; // (nowhere to go first)
    this.startLook();
    this.lookBase = this.cameFrom;
    this.cutAt = this.atPost(ctx) ? null : { ...this.pos };
  }
  /** Something beyond a fresh hit keeps him after the player (the lieutenant: one who throws at him from a perch). */
  protected heldHere(_ctx: SimContext): boolean {
    return false;
  }
  /** Nothing keeps him: no swing or fall to finish first, no fresh hit. */
  private freeToGo(ctx: SimContext): boolean {
    return this.action === 'none' && ctx.time >= this.letGoKept - 1e-9 && !this.heldHere(ctx);
  }
  /** A hit from the player: he stays after him for a while, however far he is. (`_from`: where it was thrown from, if it was; the lieutenant's.) */
  protected keepAfter(ctx: SimContext, _from?: Readonly<Vec3>): void {
    if (!this.letGo || this.deaf(ctx)) return;
    this.letGoKept = ctx.time + BANDIT_AI.letGoHit;
    this.letGoT = 0;
  }
  /** He turns round: every claim on the squad goes back, and what he was about in the fight is over. */
  private startHome(ctx: SimContext): void {
    this.abortSwing(true);
    this.mine()?.cancelSlash(this.id);
    this.windupDone();
    this.shoutIn = null;
    this.flourish = 0;
    this.dropWay();
    this.wayRefused = null;
    this.wayLost = 0;
    this.resetStuck();
    this.detour = null;
    this.holdUntil = -Infinity;
    this.holdAnchor = null;
    this.edge = null;
    this.cover = null;
    this.coverAt = -Infinity;
    this.stim = this.bodyAt = null;
    this.lastKnown = null;
    this.lastKnownTime = -Infinity;
    this.lastKnownRank = -1;
    this.meter = 0;
    this.letGoT = 0;
    this.letGoCalled = false;
    this.setAwareness(ctx, 'searching', this.alertReason);
    this.dropHome(); // (he was searching already: setAwareness has done nothing)
    this.steer.resetEpisode();
    this.goingHome = true;
    if (this.cutAt && distXZ(this.cutAt, this.pos) > BANDIT_AI.cutOffNear) this.cutAt = null; // (he has got away from there since)
    this.cameFrom = this.yaw; // (at his post already: he goes on looking where he looked)
    this.onLetGo(ctx);
  }
  /** He has just let go (the lieutenant takes his men along). */
  protected onLetGo(_ctx: SimContext): void {}
  /** His lieutenant has let go: he does too, in this very step, unless the player is within his own gap. */
  letGoWithLeader(ctx: SimContext): void {
    const p = ctx.player;
    if (!this.letGo || this.goingHome || !this.alive() || this.lurking || this.riseFrames > 0) return;
    if (!p || !p.alive() || distXZ(p.pos, this.pos) <= this.letGo.gap) return;
    if (this.aware === 'unaware') {
      if (this.atPost(ctx)) this.mendAtPost(); // (home before him; one who is out on his round knows nothing of the fight and is left alone)
    } else if (this.freeToGo(ctx)) this.startHome(ctx);
    else this.letGoCalled = true;
  }
  /** Home and unaware: a lieutenant who lives, and his men, are whole again, whether they let go of the player or lost him from sight (an
   *  ordinary camp keeps the health it has). A keeper worn down from round a corner would be a free win. */
  private mendAtPost(): void {
    if (LEADER_OF_SQUAD.get(this.squad!)?.alive()) this.health.reset();
  }

  /** WADING (pace) is for now only for one who has a border (`letGo`): every other bandit, and lieutenant, is as before it (the captain: it comes to all
   *  with the fort's moat). Never for a Bandit King's man, whether his King pursues or not, BY NAME AND FOR NOW: the user has approved his fight as it is. */
  private bordered(): boolean {
    return this.letGo !== null && !this.kingsMan();
  }
  /** THE CAP ON FAR THROWS and WHAT A THROW TELLS (receiveHit, learnFromHit, strikesThere): for everyone under the STAR RULE, and for one with a border.
   *  (One who took the place he was struck at for the thrower's would swing there at nothing, and, busy with that, take every star that follows.) */
  private placesThrows(): boolean {
    return this.bordered() || underStarRule(this) !== null;
  }
  private kingsMan(): boolean {
    return !!this.squad && KING_OF_SQUAD.has(this.squad);
  }
  /** Its group's King, while he is engaged in the open camp (null otherwise, and for a bandit of no King). */
  private pursuingKing(): SquadKing | null {
    const k = this.squad ? KING_OF_SQUAD.get(this.squad) : undefined;
    return k && k.alive() && k.pursuing() ? k : null;
  }
  /**
   * OPEN CAMP: the way to `goal` while its King pursues — through his camp's wall by an open entrance; and when its
   * straight steering makes no progress for 1.0 s, or a solid stands on the straight line, by the ground planner's route
   * (groundPath.ts, sized for its own body: the same cell cache as every bandit's), as the King follows his. Else the
   * goal itself. One whom the drill yard sends (`order`) goes the same way, without a camp's wall.
   */
  private chaseGoal(ctx: SimContext, goal: Vec3): Vec3 {
    const k = this.pursuingKing();
    if (!k && !this.order?.close && !this.order?.last) return goal;
    const d = distXZ(this.pos, goal);
    if (!this.prog || distXZ(this.prog.goal, goal) > 4 || d < this.prog.best - 0.5) this.prog = { goal: { ...goal }, best: d, t: ctx.time };
    const stuck = ctx.time - this.prog.t >= 1.0;
    if (d > 6 && (stuck || this.planUntil > ctx.time || !ctx.physics.lineOfSight(setV(LOS_A, this.pos.x, this.pos.y + 0.5, this.pos.z), setV(LOS_B, goal.x, goal.y + 0.5, goal.z)))) {
      if (stuck) this.planUntil = ctx.time + 3; // follow the route a while once straight steering stalled
      const wp = this.routeWaypoint(ctx, goal);
      if (wp) return wp;
    }
    return k ? k.campWaypoint(ctx, this.pos, goal) : goal;
  }
  private prog: { goal: Vec3; best: number; t: number } | null = null;
  private planUntil = -Infinity;
  private planner: GroundPlanner | null = null;
  private plan: { goal: Vec3; path: Vec3[] | null; at: number } | null = null;
  /** The ground planner's next waypoint toward `goal` (replanned every second or when the goal moved 3 m; no route:
   *  retried after 2 s), about 4 m ahead; null without a route. */
  private planGen = 0;
  /** What he has asked the planner for and has no answer about yet. A search takes several steps: whoever asks for a RUNNING player's new place on each of them begins a new one
   *  every time and never gets an answer (three of the King's men stood 11 to 19 s so, their route for a place long left). */
  private routeAsk: { goal: Vec3; at: number } | null = null;
  private routeWaypoint(ctx: SimContext, goal: Vec3): Vec3 | null {
    if (!this.planner) this.planner = new GroundPlanner(ctx.physics, R, this.stand, BANDIT_AI.maxDrop);
    this.keepsGround(ctx, this.planner);
    // a gate or seal opened or closed since this route was made: it is void
    const g = this.planner.sync();
    if (g !== this.planGen) {
      this.planGen = g;
      this.plan = null;
      this.routeAsk = null;
    }
    const p0 = this.plan;
    const wait = p0 && !p0.path ? 2 : 1;
    if (!p0 || ctx.time - p0.at >= wait || (p0.path && distXZ(p0.goal, goal) > 3)) {
      const asked = this.routeAsk && ctx.time - this.routeAsk.at <= GRID.staleAfter ? this.routeAsk : { goal: { ...goal }, at: 0 };
      asked.at = ctx.time;
      const r = this.planner.path(this.pos, asked.goal, Infinity, ctx.time);
      this.routeAsk = r === PENDING ? asked : null;
      // PENDING (the step's sampling budget ran out): keep the old route, ask the same again next step
      if (r === PENDING) {
        if (!p0) this.plan = { goal: { ...goal }, path: null, at: -Infinity };
      } else this.plan = { goal: asked.goal, path: isPartial(r) ? (r.partial.length ? r.partial : null) : r, at: ctx.time };
    }
    const path = this.plan?.path;
    if (!path || !path.length) return null;
    while (path.length > 1 && distXZ(this.pos, path[0]) < 1.0) path.shift();
    let k = 0;
    let acc = distXZ(this.pos, path[0]);
    while (k < path.length - 1 && acc + distXZ(path[k], path[k + 1]) <= 4) {
      acc += distXZ(path[k], path[k + 1]);
      k++;
    }
    // a shortcut never aims at a waypoint lower than he may drop (it would steer him straight off a ledge the route
    // walks down by its steps, where his drop guard holds him at the edge for good)
    for (; k > 0; k--) if (path[k].y >= this.pos.y - BANDIT_AI.maxDrop && ctx.physics.lineOfSight({ x: this.pos.x, y: this.pos.y + 0.5, z: this.pos.z }, { x: path[k].x, y: path[k].y + 0.5, z: path[k].z })) break;
    return path[k];
  }
  /** Chase speed toward a target `d` m away: beyond pursuit.runBeyond, while its King pursues, it RUNS. */
  private chaseSpeedTo(d: number): number {
    return this.pursuingKing() && d > BANDIT_KING.pursuit.runBeyond ? BANDIT.pursuitRunSpeed : BANDIT.chaseSpeed;
  }

  /** Bandits of its squad currently winding up or striking (not itself). */
  private swingingMates(ctx: SimContext): Actor[] {
    const sq = this.squad!;
    const out: Actor[] = [];
    for (const id of windupsOf(sq)) {
      if (id === this.id) continue;
      const a = ctx.actors.find((x) => x.id === id);
      if (a && a.alive()) out.push(a);
    }
    return out;
  }

  /**
   * SPREAD: while a squad-mate is swinging and this bandit stands within spreadDeg of it round the player, the point to
   * walk to first (≥ spreadDeg away round the player, at its engage distance, on the nearer side); null when clear.
   */
  private flankGoal(ctx: SimContext, tp: Vec3): { goal: Vec3 | null } | null {
    const mates = this.swingingMates(ctx);
    if (!mates.length) return null;
    const mine = Math.atan2(this.pos.x - tp.x, this.pos.z - tp.z);
    const need = deg(BANDIT.spreadDeg);
    const clear = (b: number) => mates.every((m) => Math.abs(angleDiff(b, Math.atan2(m.pos.x - tp.x, m.pos.z - tp.z))) >= need - 1e-6);
    if (clear(mine)) return null;
    const base = Math.atan2(mates[0].pos.x - tp.x, mates[0].pos.z - tp.z);
    const r = BANDIT_AI.engageDistance + 0.2;
    let best: Vec3 | null = null;
    let bestD = Infinity;
    for (const side of [1, -1])
      for (const extra of [0, 20, 40]) {
        const b = base + side * (need + deg(extra));
        if (!clear(b)) continue;
        const q = standable(ctx.physics, tp.x + Math.sin(b) * r, tp.z + Math.cos(b) * r, this.pos.y, R, this.stand);
        if (!q || !this.reachable(ctx, q)) continue;
        const d = Math.abs(angleDiff(mine, b));
        if (d < bestD) {
          bestD = d;
          best = q;
        }
      }
    return { goal: best };
  }

  /** A side goal it can walk to: on its own level (± 1 m), supported, a clear line at knee height. */
  private reachable(ctx: SimContext, q: Vec3): boolean {
    if (Math.abs(q.y - this.pos.y) > 1.0) return false;
    if (!this.supported(ctx, this.pos, q.x, q.z) || this.barred(q.x, q.z)) return false;
    return ctx.physics.lineOfSight({ x: this.pos.x, y: this.pos.y + 0.6, z: this.pos.z }, { x: q.x, y: q.y + 0.6, z: q.z });
  }

  private resetStuck(): void {
    this.bestDist = Infinity;
    this.noProgressT = 0;
    this.stuckTries = 0;
    this.stallT = 0;
    this.strideFrom = null;
    this.stride = 0;
  }
  /** No progress toward the player for stuckTime → a detour to another side; after detourTries → hold at range. */
  private trackProgress(ctx: SimContext, tp: Vec3, d: number): void {
    if (d < this.bestDist - BANDIT_AI.stuckProgress) {
      this.bestDist = d;
      this.noProgressT = 0;
      return;
    }
    this.noProgressT += ctx.dt;
    // in DENSE growth it is held to his own pace: ground made TOWARD him is progress though the gap does not shrink
    if (denseDepth(ctx, this.pos) > 0) {
      const l = distXZ(this.pos, tp);
      if (this.strideFrom && l > 1e-3) this.stride += ((this.pos.x - this.strideFrom.x) * (tp.x - this.pos.x) + (this.pos.z - this.strideFrom.z) * (tp.z - this.pos.z)) / l;
      this.strideFrom = { ...this.pos };
      if (this.stride >= BANDIT_AI.stuckProgress) {
        this.stride = 0;
        this.noProgressT = 0;
        return;
      }
    } else this.strideFrom = null;
    if (this.noProgressT < BANDIT_AI.stuckTime) return;
    this.noProgressT = 0;
    this.bestDist = d;
    this.stuckTries++;
    if (this.stuckTries > BANDIT_AI.detourTries) {
      this.holdUntil = ctx.time + BANDIT_AI.holdTime;
      this.holdAnchor = { ...tp };
      this.detour = null;
      return;
    }
    // he is below: the nearest edge it can step off, kept to until it is there
    if (this.ledged && this.grounded && tp.y - this.pos.y < -BANDIT_AI.swingDy) {
      const q = this.wayDown(ctx, tp);
      if (q) {
        this.detour = q;
        this.detourArrive = 0.1; // (past the edge, not near it)
        this.detourUntil = ctx.time + Math.max(BANDIT_AI.detourTime, (distXZ(this.pos, q) / BANDIT.chaseSpeed) * 2);
        this.steer.resetEpisode();
        return;
      }
    }
    // a detour: step back and round to the side (alternating), on safe ground
    const away = Math.atan2(this.pos.x - tp.x, this.pos.z - tp.z);
    const side = this.stuckTries % 2 ? 1 : -1;
    for (const a of [70, 110, 40, 150]) {
      const b = away + side * deg(a);
      const q = standable(ctx.physics, tp.x + Math.sin(b) * Math.max(3.5, d), tp.z + Math.cos(b) * Math.max(3.5, d), this.pos.y, R, this.stand);
      if (!q || !this.reachable(ctx, q)) continue;
      this.detour = q;
      this.detourArrive = 0.5;
      this.detourUntil = ctx.time + BANDIT_AI.detourTime;
      this.steer.resetEpisode();
      return;
    }
  }
  /** Stall metric: pressing toward a goal while barely moving. */
  private trackStall(ctx: SimContext): void {
    const want = Math.hypot(this.wish.x, this.wish.z);
    const sp = Math.hypot(this.vel.x, this.vel.z);
    if (want > 1 && sp < 0.3 && this.action === 'none') {
      this.stallT += ctx.dt;
      this.maxStall = Math.max(this.maxStall, this.stallT);
    } else this.stallT = 0;
  }

  /** Is a living squad-mate in a swing it has begun: its warning, or the cut itself? (In a battle the shared turn asks instead.) */
  protected mateStriking(): boolean {
    const sq = this.squad;
    if (!sq || sq.turn) return false;
    for (const id of windupsOf(sq)) if (id !== this.id && sq.members.get(id)?.alive()) return true;
    return false;
  }

  /** Squad admission (slot clear of every squad-mate's landing, the wind-up cap, a melee token), then the wind-up. */
  protected startSwing(ctx: SimContext, at: Vec3): boolean {
    if (this.evading()) return false; // (nor is a token asked for)
    return this.openStrike(ctx, at, SWING.telegraph, 'slash');
  }
  /** A strike's tell of `telegraph` s opens, if the squad admits it. */
  protected openStrike(ctx: SimContext, at: Vec3, telegraph: number, kind: 'slash' | 'sweep'): boolean {
    const sq = this.squad!;
    // K9.4: nothing of a mate REMOVED from the sim (without retire, and with no same-id successor to purge it) holds a
    // token, a wind-up, a reservation or a slash echo any more
    purgeStale(sq, ctx.actors);
    if (this.silent(ctx)) return false;
    const turn = sq.turn; // (a battle's: it is instead of the bandits' own pairing)
    // one of the many behind the player's back warns longer (turn.ts behindWarning)
    if (this.fodder && turn) telegraph = Math.max(telegraph, turn.behindWarning(this.id, ctx.time) ?? 0);
    const landAt = ctx.time + telegraph;
    if (ctx.time < this.rearmAt && !sq.melee.has(this.id)) return false;
    if (ctx.time < this.standUpUntil - 1e-9) return false; // S2: a flinch during the stand-up never shortens it
    if (ctx.time < this.noStrikeUntil - 1e-9) return false; // an ambusher's first strike STARTS ≥ ambushNoStrike after the spring
    const w = windupsOf(sq);
    for (const id of w) if (!sq.members.get(id)?.alive()) w.delete(id);
    if (BANDIT_KING.henchmen.holdInOpenings && KING_OF_SQUAD.get(sq)?.inOpening()) return false; // K9: his openings are his own
    if (!turn && w.size >= BANDIT.maxWindups) return false;
    const lead = LEADER_OF_SQUAD.get(sq);
    if (lead && lead.alive() && lead.besieged()) return false;
    if (!turn && lead && (w.size > 0 || (lead.id !== this.id && lead.alive() && lead.holds()))) return false;
    if (!sq.canSlash(this.id, landAt)) return false;
    // (asked last: one who is handed the turn and then refuses holds everybody up)
    if (turn && !turn.ask(this.id, ctx.time, this.owes(), telegraph)) return false;
    if (!sq.requestMelee(this.id)) return false;
    turn?.begin(this.id, ctx.time, landAt + this.cutTime(kind) + 0.1);
    sq.reserveSlash(this.id, landAt);
    w.add(this.id);
    this.setAction('windup', telegraph);
    this.hitOnce = new HitOnce();
    this.wantYaw = yawToward(this.pos, at);
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind, duration: telegraph });
    return true;
  }

  protected runAction(ctx: SimContext): void {
    const dt = ctx.dt;
    this.actionT += dt;
    const done = this.actionT >= this.actionLen - 1e-9;
    switch (this.action) {
      case 'windup': {
        const t = this.target(ctx);
        if (t) {
          this.wantYaw = yawToward(this.pos, t.at);
          // a brawler: it keeps shuffling in through the wind-up
          const d = distXZ(this.pos, t.at);
          if (d > BANDIT_AI.shuffleStop) {
            const f = forwardFromYaw(this.yaw);
            this.wish = { x: f.x * BANDIT_AI.windupShuffle, z: f.z * BANDIT_AI.windupShuffle };
          }
        }
        if (done) {
          this.attackYaw = this.yaw;
          this.setAction('active', SWING.active);
          this.strike(ctx, true);
        }
        break;
      }
      case 'active':
        if (!done) this.strike(ctx, false);
        else {
          // the swing is over: its slot (S1), token and place in the squad's swinging set go back
          // TODO(S5): reserve the swing's whole active interval once Squad.reserveInterval is on main
          this.windupDone();
          this.mine()?.cancelSlash(this.id);
          this.releaseMelee();
          this.rearmAt = ctx.time + BANDIT_AI.rearm;
          this.setAction('recover', SWING.recover);
        }
        break;
      case 'recover':
        if (done) {
          this.endAction();
          this.cooldown = SWING.cooldown * this.variance.cooldown;
        }
        break;
      case 'hurt':
        if (done) {
          this.endAction();
          this.flinchImmune = BANDIT.flinchImmunity;
          if (BANDIT_AI.retaliate) {
            this.cooldown = 0;
            this.rearmAt = -Infinity;
          }
        }
        break;
      case 'stagger':
      case 'standUp':
        if (done) this.endAction();
        break;
      case 'down':
        if (done) this.setAction('getUp', KNOCKDOWN.getUp);
        break;
      case 'getUp':
        if (done) {
          this.endAction();
          this.kdImmune = KNOCKDOWN.immunity;
        }
        break;
      case 'vault': {
        // K4: one arc on its own clock; the touchdown taken, or the next step blocked (solids, or a living body WHERE IT
        // IS NOW) → the one retarget; blocked again / no alternate → the vault is CALLED OFF (no body, no hit)
        // (the touchdown is judged when it is imminent: a body passing under early in the hop is gone by then)
        if (this.vaultLen - this.vaultT <= VAULT_TOUCHDOWN_WATCH && this.landingTaken(ctx, this.vaultTo!) && !this.retargetVault(ctx)) {
          this.abortVault();
          break;
        }
        let tNext = Math.min(this.vaultT + dt, this.vaultLen);
        let next = vaultPoint(this.vaultFrom!, this.vaultTo!, tNext / this.vaultLen, this.vaultLift);
        if (!this.stepClear(ctx, this.pos, next)) {
          if (!this.retargetVault(ctx)) {
            this.abortVault();
            break;
          }
          tNext = Math.min(dt, this.vaultLen);
          next = vaultPoint(this.vaultFrom!, this.vaultTo!, tNext / this.vaultLen, this.vaultLift);
          if (!this.stepClear(ctx, this.pos, next)) {
            this.abortVault();
            break;
          }
        }
        this.vaultT = tNext;
        this.pos = next; // exactly on the accepted arc (the last tick lands on its end: no snap)
        this.vel = { x: 0, y: 0, z: 0 };
        if (this.vaultT >= this.vaultLen - 1e-9) {
          this.pos = { ...this.vaultTo! };
          this.vaultFrom = this.vaultTo = this.vaultOrig = null;
          // (#470 gate B) landing on a slideTop cap (moved under the landing after take-off): handed off — not grounded,
          // no `land`; the vault ends and his NOTREE shed (the shared exit, home if boxed in) takes him from the air
          const capped = arriveOnCap(ctx.physics, this.pos.x, this.pos.y, this.pos.z, R, this.stand);
          this.grounded = !capped;
          this.endAction();
          if (!capped) ctx.events.emit('land', { id: this.id, pos: { ...this.pos }, impact: 6 });
        }
        break;
      }
      case 'none':
        break;
    }
  }

  protected strike(ctx: SimContext, first: boolean): void {
    const w = this.wedge();
    if (first) ctx.events.emit('swipe', { ownerId: this.id, pos: { ...w.center }, dir: { ...w.dir }, planeNormal: swipePlaneNormal(w.dir, this.cutTilt()), radius: w.radius, arc: w.arc, comboIndex: 0, air: false });
    for (const t of targetsInWedge(ctx, w, hostileTo(this.faction))) {
      if (!this.hitOnce.first(t.id)) continue;
      // the squad's contact gate (K2 S2): withheld when a squad-mate's strike reached the player within 0.25 s
      if (t === ctx.player && this.squad) {
        if (!contactAllowed(this.squad, this.id, ctx.time, ctx)) continue;
        noteContact(this.squad, this.id, ctx.time, this);
      }
      deliverHit(ctx, t, makeHit(this, t, { kind: 'enemySlash', damage: SWING.damage, knockback: NINJA.slashKnockback }));
    }
  }

  /** Degrees the drawn cut is tilted. */
  protected cutTilt(): number {
    return 25;
  }

  /** The swing's wedge (chest apex, BANDIT.swing range / arc, feet to head). */
  wedge(): Wedge {
    const yaw = this.action === 'active' ? this.attackYaw : this.yaw;
    const c = { x: this.pos.x, y: this.pos.y + CHEST, z: this.pos.z };
    // B-REACH: the swing hits only where the steel goes — the wedge's radius is the blade (BANDIT.swing.bladeReach, the
    // cleaver's measured tip) from the grunt's centre; the target's own body adds its radius (the wedge tests its box)
    return { ...facingWedge(c, yaw, SWING.bladeReach, SWING.arcDeg, 0), yMin: this.pos.y - 0.2, yMax: this.pos.y + H };
  }

  protected setAction(a: Action, len: number): void {
    this.action = a;
    this.actionT = 0;
    this.actionLen = len;
  }
  protected endAction(): void {
    this.action = 'none';
    this.actionT = 0;
    this.actionLen = 0;
  }
  protected windupDone(): void {
    const own = this.mine();
    if (own) windupsOf(own).delete(this.id);
  }
  /** Its swing is cut short (hit, death, lost target): the slot, the token and the wind-up count go back. */
  protected abortSwing(endIt = false): void {
    if (this.action === 'windup' || this.action === 'active') {
      this.mine()?.cancelSlash(this.id);
      this.windupDone();
      this.rearmAt = this.now + BANDIT_AI.rearm;
      if (endIt) this.endAction();
    }
    this.releaseMelee();
  }
  protected releaseMelee(): void {
    this.mine()?.releaseMelee(this.id);
  }
  private standUp(time: number): void {
    if (!this.seated) return;
    this.seated = false;
    this.seatedSusp = 0;
    this.flourish = 0;
    this.setAction('standUp', BANDIT.sitStandUp);
    this.standUpUntil = time + BANDIT.sitStandUp;
  }

  /** Past BANDIT.commitFrac of its tell (or striking): a light hit no longer stops the swing. */
  committedSwing(): boolean {
    // (counted back from the blow: a longer warning is stopped for longer, and commits as late as the ordinary one)
    return (this.action === 'windup' && this.actionLen - this.actionT <= (1 - BANDIT.commitFrac) * SWING.telegraph + 1e-9) || this.action === 'active';
  }

  // ---------------------------------------------------------------- body
  private integrate(ctx: SimContext): void {
    const dt = ctx.dt;
    if (this.action === 'vault') return; // kinematic (runAction)
    const rooted = this.dead || this.seated || this.flourish > 0 || (this.action !== 'none' && this.action !== 'windup');
    if (this.pushing) {
      // knocked back: the push decays by friction (not by the walk's acceleration), so a sprint attack carries it ≈ 2 m
      const sp = Math.hypot(this.vel.x, this.vel.z);
      const ns = Math.max(0, sp - BANDIT_AI.pushFriction * dt);
      if (sp > 1e-6) {
        this.vel.x *= ns / sp;
        this.vel.z *= ns / sp;
      }
      if (ns <= 0.5) this.pushing = false;
    } else if (!this.topExit) {
      const wx = rooted ? 0 : this.wish.x;
      const wz = rooted ? 0 : this.wish.z;
      const rate = (this.grounded ? NINJA.accel : NINJA.accel * 0.4) * dt;
      const dx = wx - this.vel.x;
      const dz = wz - this.vel.z;
      const l = Math.hypot(dx, dz);
      if (l <= rate) {
        this.vel.x = wx;
        this.vel.z = wz;
      } else {
        this.vel.x += (dx / l) * rate;
        this.vel.z += (dz / l) * rate;
      }
      if (!rooted && this.jumpWish && this.grounded && this.vel.y <= 0) this.vel.y = NINJA.jumpSpeed;
    }
    if (!this.dead && !this.topExit) {
      // crowding: the separation push moves the body through physics — its RESOLVED pose must be safe too (B1)
      const before = { ...this.pos };
      applySeparation(ctx, this, { pos: this.pos, vel: this.vel, radius: R, height: this.stand }, this.grounded);
      if ((this.pos.x !== before.x || this.pos.z !== before.z) && !this.safeMove(ctx, before, BANDIT_AI.maxDrop)) this.setPos(before); // (a mate's push, not its own step)
    }
    // never a step (voluntary or pushed) into a hazard or off a drop deeper than BANDIT_AI.maxDrop
    if (!this.topExit && (this.vel.x !== 0 || this.vel.z !== 0)) {
      const nx = this.pos.x + this.vel.x * dt;
      const nz = this.pos.z + this.vel.z * dt;
      if (!this.supported(ctx, this.pos, nx, nz) && this.supported(ctx, this.pos, this.pos.x, this.pos.z)) {
        const l = Math.hypot(this.vel.x, this.vel.z);
        if (!this.pushing && this.grounded) this.reject(ctx, { x: this.vel.x / l, y: 0, z: this.vel.z / l });
        this.vel.x = 0;
        this.vel.z = 0;
        this.pushing = false;
      }
    }
    if (!this.dead && this.action !== 'active' && this.action !== 'down' && this.action !== 'getUp' && this.action !== 'stagger' && !this.seated) {
      const rate = this.action === 'windup' ? BANDIT_AI.windupTurnRate : BANDIT_AI.turnRate;
      const d = angleDiff(this.yaw, this.wantYaw);
      this.yaw = wrapAngle(this.yaw + clamp(d, -rate * dt, rate * dt));
    }
    this.vel.y = applyGravity(this.vel.y, dt);
    const body: Body = { pos: this.pos, vel: this.vel, radius: R, height: this.stand };
    const opts = { wasGrounded: this.grounded, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown };
    const before = { ...this.pos };
    const velBefore = { ...this.vel };
    let c = ctx.physics.moveAndCollide(body, dt, opts);
    // B1: validate where collision LEFT the body — and what it would land on there (a wall can clip one axis and slide it
    // over a hazard): unsafe → back, keep only the vertical component (gravity is never cancelled: an airborne body
    // falls). A body already in such a place is never trapped (safeMove).
    if (!this.dead && !this.topExit && !this.safeMove(ctx, before)) {
      const hx = this.pos.x - before.x;
      const hz = this.pos.z - before.z;
      const hl = Math.hypot(hx, hz);
      if (hl > 1e-6 && this.grounded && !this.pushing) this.reject(ctx, { x: hx / hl, y: 0, z: hz / hl });
      this.setPos(before);
      this.vel.x = 0;
      this.vel.z = 0;
      this.vel.y = velBefore.y;
      this.pushing = false;
      c = ctx.physics.moveAndCollide(body, dt, opts);
    }
    // NOTREE (shared rule, the blade's and the player's too): a tree trunk's (or a ward's) TOP is no support — a grunt
    // that comes to rest on one (knocked, shoved, fallen) is not grounded there and slides off by the shared helper's
    // clear, safe exit; its own footing guards stand aside until it is on real ground again (topExit)
    if ((c.capStop || (c.grounded && isUnstandableTop(c.groundSolid))) && offTrunkTop(c, body, ctx, { yaw: this.yaw, home: this.homeOff(ctx), shut: this.steer.closed })) this.topExit = true;
    else if (c.grounded) this.topExit = false;
    this.grounded = c.grounded;
    if (c.grounded) {
      this.onSolid = !!c.groundSolid;
      this.stoodOn = c.groundSolid;
      this.stoodY = this.pos.y;
    }
    this.walls = c.walls;
    this.steer.observeWalls(this.contacts());
    if (this.dead) return;
    const sp = Math.hypot(this.vel.x, this.vel.z);
    if (this.grounded && sp > 1) {
      this.stepT -= dt;
      if (this.stepT <= 0) {
        this.stepT = BANDIT_AI.footstep * (sp > 5 ? 0.8 : 1.2);
        ctx.events.emit('footstep', { id: this.id, pos: { ...this.pos }, run: sp > 5, surface: c.groundSolid ? c.groundSolid.material : 'terrain' });
      }
    }
    if (ctx.physics.inZone(this.bounds(), 'killVolume') || this.pos.y < ctx.level.bounds.min.y + 2) {
      this.health.damage(this.health.hp);
      this.die(false, null);
    }
  }

  /** Where he is put if every way off such a top is blocked: his spawn, or the nearest place to it in the open act's arena. (One object for each: the
   *  shared helper counts by it.) */
  private homeOff(ctx: SimContext): Vec3 {
    const h = this.topHome;
    const near = inArena(ctx.physics, this, h.x, h.z, h.y) ? null : nearestInArena(ctx.physics, this, h);
    return near ? Object.assign(this.arenaHome, near) : h;
  }
  private readonly arenaHome: Vec3 = { x: 0, y: 0, z: 0 };
  /** The deepest drop its motor lets it go over now. */
  private edgeLimit(): number {
    if (!this.pushing) return this.dropLimit;
    return this.hurled && this.stoodOn?.throwOff ? BANDIT_AI.hurledDrop : BANDIT_AI.maxDrop;
  }
  protected supported(ctx: SimContext, from: Vec3, x: number, z: number): boolean {
    return supportedAt(ctx.physics, from, x, z, R, this.stand, this.edgeLimit());
  }

  /** Move the body in place (the motor's Body shares this.pos). */
  private setPos(p: Vec3): void {
    this.pos.x = p.x;
    this.pos.y = p.y;
    this.pos.z = p.z;
  }

  /**
   * Is the RESOLVED pose `p` safe coming from `from`: no hazard overlap now, its LANDING (the support under it: where this
   * step leaves it to come down) not in a hazard either, and that support at most maxDrop below the support it left?
   */
  private safePose(ctx: SimContext, from: Vec3, p: Vec3, maxDrop: number): boolean {
    if (hazardFor(ctx.physics, p, R, this.stand)) return false;
    const gFrom = ctx.physics.groundHeight(from.x, from.z, from.y + MOVE.stepHeight + 0.05).y;
    const gNew = ctx.physics.groundHeight(p.x, p.z, Math.max(p.y, from.y) + MOVE.stepHeight + 0.05).y;
    if (p.y - gNew > 0.05 && hazardFor(ctx.physics, { x: p.x, y: gNew, z: p.z }, R, this.stand)) return false;
    return gFrom - gNew <= maxDrop + 0.02;
  }
  /** The move from `before` to the current pose is acceptable (or `before` itself was already unsafe: never trapped). */
  private safeMove(ctx: SimContext, before: Vec3, maxDrop: number = this.edgeLimit()): boolean {
    if (this.safePose(ctx, this.pos, this.pos, maxDrop) && this.safePose(ctx, before, this.pos, maxDrop)) return true;
    return !this.safePose(ctx, before, before, maxDrop);
  }

  // ---------------------------------------------------------------- view
  private progress(): number {
    if (this.action !== 'none') return this.actionLen > 0 ? clamp(this.actionT / this.actionLen, 0, 1) : 0;
    return this.flourish > 0 ? 1 - this.flourish / BANDIT_AI.alertFlourish : 0;
  }

  private currentAnim(): AnimState {
    if (this.dead && this.finishedHold > 0) return FINISHED_ANIM;
    if (this.dead) return this.assassinated ? 'assassinated' : 'dead';
    switch (this.action) {
      case 'windup':
        return 'windup';
      case 'active':
        return 'attack';
      case 'recover':
        return 'recover';
      case 'hurt':
        return 'hurt';
      case 'stagger':
        return 'stagger';
      case 'down':
        return ANIM_KNOCKDOWN;
      case 'getUp':
        return ANIM_GET_UP;
      case 'standUp':
        return 'standUp';
      case 'vault':
        return 'vault';
      case 'none':
        break;
    }
    if (this.lurking) return 'crouch';
    if (this.riseFrames > 0) return 'standUp';
    if (this.seated) return 'sit';
    if (this.flourish > 0) return 'alerted';
    if (!this.grounded) return this.vel.y > 0 ? 'jump' : 'fall';
    const sp = Math.hypot(this.vel.x, this.vel.z);
    if (sp > 4.2) return 'run';
    if (sp > 0.3) return 'walk';
    if (this.aware === 'suspicious' || this.aware === 'searching') return 'suspicious';
    return this.drilling() ? 'drill' : 'idle';
  }
  /** He trains only unaware, at his post and facing as the level put him: not on his way home, nor while he still turns. */
  private drilling(): boolean {
    return this.drills && this.aware === 'unaware' && !this.arriving && distXZ(this.pos, this.post) <= 0.4 && Math.abs(angleDiff(this.yaw, this.postYaw)) < 0.2;
  }

  /**
   * The clip's clock — MAIN's full-rate clock in EVERY mode (the lead's rule: a passive drawn clock is the same at full
   * rate, dormant by distance and held): 0 on the update its clip changes, else + each SIM STEP's own dt (hit-stop scales
   * it), added ONCE per step by whichever sees the step first — its canSleep (asked every step with activation on,
   * whatever tier it lands in: full, thin, dormant or held) or, with activation off, its update. A thin update's lumped
   * dt and a held step add nothing more, so there is nothing to catch up on waking. (The phantom's shape, #448.)
   */
  private stepAnimClock(ctx: SimContext): void {
    if (this.animStep === ctx.time) return;
    this.animStep = ctx.time;
    this.animTime = this.anim === 'drill' ? ctx.time : this.animTime + ctx.dt;
  }
  /** The sim time whose dt the clip clock already holds (see stepAnimClock). */
  private animStep = NaN;
  private updateAnim(dt: number): void {
    const a = this.currentAnim();
    if (a !== this.anim) {
      this.anim = a;
      // (the drill runs on the sim's clock: whoever comes back to his post falls in with his mates)
      this.animTime = a === 'drill' ? this.now : 0;
    } else if (this.animStep !== this.now) {
      // its update saw the step first (activation off; or a hit's pose call, dt 0): main's `+= dt`
      this.animStep = this.now;
      this.animTime = a === 'drill' ? this.now : this.animTime + dt;
    }
  }

  view(): CharacterView {
    const phase = this.action === 'windup' ? 'startup' : this.action === 'active' ? 'active' : this.action === 'recover' ? 'recovery' : null;
    const starEvade = this.starGuard && starEvadeView(this.starGuard, this.now);
    return {
      id: this.id,
      kind: 'ninja',
      ninjaClass: 'bandit',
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
      height: this.lowPose() ? BANDIT_AI.seatedHeight : this.stand,
      hp: this.health.hp,
      maxHp: this.health.max,
      invulnerable: this.action === 'vault',
      hitFlash: this.health.flash01,
      awareness: this.aware,
      hidden: false,
      aim: null,
      targetId: this.aware === 'alert' && !this.dead ? this.playerId : null,
      ...(this.left ? { presence: 0 } : {}),
      ...(this.action === 'windup' ? { telegraph: 'slash' as const, ...(this.committedSwing() ? { telegraphCommitted: true } : {}) } : {}),
      // (begun from outside the player's picture: the mark hangs at his place, also where he stands inside the frame behind something)
      ...(this.action === 'windup' && this.squad?.turn?.beganUnseen(this.id) ? { signHidden: true } : {}),
      ...(phase ? { attackPhase: phase } : {}),
      ...(starEvade ? { starEvade } : {}),
      // K-FINISH (CharacterView.finishable / wounded: contract addition pending, typed through a cast until it lands)
      ...({ finishable: this.finishable(), wounded: this.wounded() } as object),
    };
  }

  /** Tests: a knockback push of `vel` (m/s) right now, as a hit would give it. */
  debugPush(vel: Vec3): void {
    this.vel = { ...vel };
    this.shove(false);
  }

  /** Tests / POC: alert and start a swing at the player now (squad rules still apply; returns whether it started). */
  debugStartSwing(ctx: SimContext): boolean {
    const p = ctx.player;
    if (!p || this.dead) return false;
    this.becomeAlert(ctx, 'hit', p.pos);
    this.flourish = 0;
    this.seated = false;
    if (this.action !== 'none') this.endAction();
    this.yaw = this.wantYaw = yawToward(this.pos, p.pos);
    this.cooldown = 0;
    this.rearmAt = -Infinity;
    this.standUpUntil = -Infinity;
    if (!this.startSwing(ctx, p.pos)) return false;
    this.actionT = -ctx.dt; // called between steps: the next step's tick is the wind-up's first
    return true;
  }

  corpseExpired(): boolean {
    return this.dead && this.deadTime >= NINJA.corpseTime;
  }
}

/** EnemyFactory for bandits (wire it as byClass({ …, bandit: createBandit })). Actor id = spawn.id. */
export const createBanditActor = (spawn: EnemySpawn, level: Level, deps: EnemyDeps): BanditActor => {
  warmUpSearch(); // (once a visit, while the level is being filled)
  return new BanditActor(spawn, deps, level);
};
export const isBandit = (a: Actor): a is BanditActor => a instanceof BanditActor;
