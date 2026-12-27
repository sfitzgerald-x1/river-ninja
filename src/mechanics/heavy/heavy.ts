// The HEAVY samurai (ninja class 'heavy'): a blue-armoured gate guard with a two-handed nōdachi — the enemy that makes
// spam clicking fail. Slow (walks, never runs, no jumps / climbs), turns slowly, leashed to its post. Armoured: light hits
// never flinch it; only a poise break (charge spins, finishers, an ambush) staggers it, and then it takes extra
// damage. Three heavy, telegraphed strikes (2 pips each) and an anti-spam SHOVE:
//
//   guard / alert ─approach (walk)→ choose by range + where the player stands:
//     CLEAVE  'windup' (telegraph 'slam')   → 'slam'   (narrow overhead line)     → 'recover' (the big punish window)
//     SWEEP   'windup' (telegraph 'sweep')  → 'sweep'  (wide arc at waist height) → 'recover'
//     THRUST  'windup' (telegraph 'thrust') → 'thrust' (lunge down a line)        → 'recover'
//     SHOVE   'windup' (telegraph 'slash')  → 'shove'  (0 damage, knockback)      → 'recover' (short) → thrust if in range
//   Every attack (the shove too) is admitted by the squad first: a slash slot clear of every squad-mate's, then a melee
//   token (held until its strike ends). The thrust is a kinematic lunge in ≤ 0.2 m sub-steps that stops at the first
//   body, wall, unsupported drop, hazard or the leash; no velocity survives it.
//   poise ≤ 0 → 'stagger' (open, damage × staggerDamageMul) → poise refilled.  Leash: never further than guardLeash
//   from its post (it holds the edge facing the player, then walks back and re-guards).
//   STRUCK by a player who stands beyond that leash he comes after him: twice as far for 6 s (shared/leashStretch.ts); a blow
//   from beyond even that costs him nothing. Never out of his guardBox by it, nor into another group's fight (stretchBars).
//   IN A BATTLE (Level.battles names his group) he takes the shared turn (shared/turn.ts) and a place near the player, and the battle's
//   ground takes the place of his leash; he sees, hears, steps and begins no attack across its edge. Beside another group's battle he is the
//   ordinary enemy he always was, until his class has its part (`bound`): never one who is deaf over an edge the player's hits cross.
//   HIS ENTRANCE (`enter` / `skipEnter`: a battle's keeper): he walks out of his door and raises his guard, harmless and unharmed.
//   HIS LEAP (HEAVY_LEAP; only in a battle whose level data names `leaps`): with the player on another platform and no way there on foot he
//   goes to the marked place, crouches for a second and leaps, one platform at a time, up or down. No warning, no blow, no turn.
import { claimLiveId } from '../boss/shared/liveIds';
import type { Actor, AnimState, Awareness, Battle, CharacterView, EnemySpawn, HitInfo, Level, SimContext } from '../../core/contract';
import { BODY_SIZE, FIXED_DT, MAX_WALK_SLOPE_DEG } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { restoreStep, snapStep } from '../boss/shared/stepguard';
import { armourMul } from '../shared/damage';
import { LeashStretch } from '../shared/leashStretch';
import { angleDiff, box3, clamp, dist3, distXZ, forwardFromYaw, lerp3, Rng, wrapAngle } from '../../core/math';
import { bodyBox, solidOverlaps, type Body } from '../../core/physics';
import { hazardAt, NinjaActor, Squad, squadFor, Steering, type SteerResult } from '../enemies';
import { keepOnSide } from '../enemies/edge';
import { BERSERK_RESPECT, BerserkRespect, inBerserk } from '../shared/berserkRespect';
import { arrivedInAct, battleOf, closedGround, edgeBetween, heldGround, inArena, keepsToEdge, nearestInArena, onGround, standsBy, wrongSide } from '../shared/battle';
import { deliverHit, Health, isThrownHit, makeHit, NO_HIT, poiseOf, scaledHp, type HitResultEx, type MechanicsHitInfo } from '../shared/damage';
import { classVariance, isBossActor, isEnemyActor, type AlertReason, type EnemyActor, type EnemyDeps } from '../shared/enemy';
import { fireField } from '../shared/fire';
import { clearPath, facingWedge, HitOnce, hostileTo, swipePlaneNormal, targetsInCapsule, targetsInWedge, type Wedge } from '../shared/hitbox';
import { drillOrder } from '../enemies/drillYard';
import { applyGravity, arriveOnCap, isUnstandableTop, offTrunkTop, onCapAt, placeOnGround } from '../shared/kinematics';
import { BACKSTAB_DAMAGE, canHear, canSee, detectionRate, inPicture, isBackstabHit, isPhased, isUnawareForAssassination, stealthOf, type Sighting, walkerSpeed } from '../shared/perception';
import { applySeparation, passesThroughBodies } from '../shared/separation';
import { planCovers, RunLedger, RUN_LEDGER_STATS } from '../boss/shared/runledger';
import { yawToward } from '../shared/targeting';
import { TURN } from '../shared/turn';
import { AMBUSH, COMBAT, DROP, HEAVY, KNOCKDOWN, MOVE, NINJA, REWARD } from '../shared/tuning';
import { bodyNearby, memberAtRest } from '../shared/rest';
import { isAmbushHit } from './ambush';
import { watchGallery, SECOND_ENTRY, type Gallery } from './gallery';
import { BoundsMemo } from '../boss/shared/boundsmemo';
import { gentlePlanner, GRID, isPartial, PENDING } from '../bandit/groundPath';
import { newWayAsker, wayOnFoot, type WayAsker, type WayPlanner } from '../shared/wayOnFoot';
import { LastLook } from '../shared/lastLook';

export const R = HEAVY.radius;
export const H = HEAVY.height;
/** Chest (strike origin) and waist (sweep band centre) heights above the feet. */
export const CHEST = H * 0.62;
export const WAIST = H * 0.45;

/** Heavy behaviour timings not in the tuning table. */
export const HEAVY_AI = {
  alertFlourish: 0.4,
  suspiciousPause: 0.6,
  lookSweep: 1.1,
  lookSweepDeg: 60,
  respawnJump: 6,
  waitFound: 6, // m: a heavy lying in wait rises when the player comes this near him…
  waitBand: 3, // m: …within this height of him (his trigger's too, as for every ambush)
  hitRevealRange: 4,
  engageDistance: 2.1, // m (centre to centre) it walks in to before a close strike
  holdDistance: 3.4, // m it waits at while the squad's melee tokens are taken
  closeRange: 2.6, // cleave / sweep reach for choosing (the volumes themselves are bigger)
  frontDeg: 35, // |bearing| ≤ this: "in front"
  flankDeg: 100, // ≤ this (beyond front): "flanking" → the sweep
  thrustConeDeg: 15, // ± deg: the thrust needs the player this close to its line
  joinHold: 0.5, // s after he stood by in a battle (Battle.standBy) before his first warning
  leashHold: 4, // s holding the leash edge before walking back to re-guard
  overhead: 1.4, // m the player's feet above its own beyond which he is out of reach (a roof / ledge)
  armourBreakPoise: 25, // poise of a single hit from which hyper-armour no longer absorbs it (combo finisher 16 < 25 ≤ a drop's 30)
  plungeClear: Math.max(3, DROP.aimRadius + 0.5), // m it keeps from a player standing above it (out of his drop attack's aim)
  lungeSubstep: 0.2, // m: the lunge moves in sub-steps no longer than this (each one checked)
  evadeMargin: 0.4, // m beyond a drop attack's landing ring it steps to
  evadeRearm: 1.5, // s after an evasion ends before it reacts to another dive
} as const;

/** HIS ENTRANCE as a battle's keeper (`enter`): the walk out of his door, then his guard comes up; 3 s at most. */
export const HEAVY_ENTRANCE = {
  speed: 3.0, // m/s: heavy steps (a longer way is walked faster, so that walkMax holds)
  walkMax: 2.6, // s
  // Summer's climb shot: three flights and two runs in 1.7 s. Only enter(), never a leap in the fight.
  flight: 0.3,
  run: 0.4, // s between landings and the next take-off on summer's marks
  runSpeedMax: 8, // m/s: allow longer on a wider terrace
  raise: HEAVY_AI.alertFlourish, // s: the guard comes up ('alerted')
  clear: 6.01, // m (centre to centre) he keeps from the player: 6, and a little for rounding (the runner moves whoever stands nearer than 6)
} as const;
/** A marked leap of a battle's ground: the take-off and landing places at the foot of a step and on its top (feet points). He uses it both ways. */
export interface BattleLeap { readonly low: Vec3; readonly high: Vec3; }
/** HIS LEAP between the platforms of such a battle. */
export const HEAVY_LEAP = {
  windup: 1.0, // s he crouches at the take-off (no warning: it strikes nobody)
  flight: 0.55, // s in the air
  apex: 1.2, // m above the higher end
  settle: 0.3, // s he stands as he lands
  postAttackHold: 0.8, // s after the landing in which he begins no attack: the punish window
  playerClear: 2.0, // m (in plan) he lands from the player at the least
  retryWait: 1.0, // s until he asks again when no landing place is free
  ledgeDepthMin: 2.5, // m of floor the landing needs along his line
  levelTol: HEAVY_AI.overhead, // m: a player no farther above or below him is on his own level
  endTol: 1.2, // m: an end of a leap this near his height is on his platform
  startWithin: 0.8, // m from the take-off place he may leap from
  rimStep: 0.5, // m between the landing places he looks at to either side of the mark…
  rimReach: 6, // m …and how far along the rim
  rimHalf: 0.8, // m of floor to either side of the landing place
  footPatience: 1.5, // s he waits for a planner that is still looking for a way on foot (he walks to the take-off meanwhile)
  skipFor: 4, // s a leap that failed him comes last in his choice
  lags: [0, 0.1, 0.2] as readonly number[], // the share of the flight he rises (or falls) straight, close to the step's face: the first that is clear
} as const;
/** One marked leap in the direction he needs it. */
interface LeapStep { leap: BattleLeap; from: Vec3; mark: Vec3 }
/** The leap under way: the crouch, the flight, the landing. */
interface Leap { phase: 'windup' | 'flight' | 'land'; t: number; from: Vec3; to: Vec3; lag: number }
/** A piece of an entrance up the platforms: an approach, a run between marks, or a flight. */
interface EntryLeg { leap: boolean; from: Vec3; to: Vec3; secs: number }
const NO_LEAPS: readonly BattleLeap[] = [];
/** The flight from `a` to `b` at `f` 0..1: a parabola whose top is HEAVY_LEAP.apex above the higher end. */
function leapPoint(a: Vec3, b: Vec3, f: number, lag: number): Vec3 {
  const top = Math.max(a.y, b.y) + HEAVY_LEAP.apex, up = Math.sqrt(top - a.y), s = f * (up + Math.sqrt(top - b.y)) - up;
  const g = b.y > a.y ? Math.max(0, (f - lag) / (1 - lag)) : Math.min(1, f / (1 - lag));
  return { x: a.x + (b.x - a.x) * g, y: top - s * s, z: a.z + (b.z - a.z) * g };
}

/** The entrance under way: s since it began, s of its walk and its speed, where he stops, and whether he has stopped. `legs`: the way up the
 *  platforms still before that walk (none: a door on the level), and s into the first of them. */
interface Entrance {
  legs: EntryLeg[];
  legT: number;
  t: number;
  walk: number;
  speed: number;
  end: Vec3;
  up: boolean;
}

/** The largest drop under its centre it steps down (a step, as the physics snaps down; anything deeper is a gap). */
const STEP_DOWN = Math.max(MOVE.stepHeight, MOVE.snapDown) + 0.05;
/** tan of the steepest slope a player can walk (the river-bank footing rule): steeper terrain is a wall to everyone. */
const WALK_TAN = Math.tan((MAX_WALK_SLOPE_DEG * Math.PI) / 180);

/** UP AFTER A PLAYER OVERHEAD: he asks for a way on foot (shared/wayOnFoot.ts) and walks it. */
const CLIMB = {
  askEvery: 1, // s from one answer to his next question
  noWayFor: 20, // s a proven "no way" stands at the longest…
  sameXZ: 3, // m …while the player stays this near the place it was asked about (a route: the same)
  noWayY: 0.5, // m …and this near its height
  routeY: 0.8, // m the player's height may change before a route is asked for anew
  reachXZ: 0.9, // m: a point of the route is reached
  reachY: 0.5, // m: must actually reach the waypoint's height (don't turn off a ramp/stair early)
  look: 0.45, // m he looks ahead on the route: any farther, a stair's third riser reads as a wall to his steering
  stuck: 1.5, // s without headway before he drops the route
} as const;
/** The one heavy of a world that steps his planner in this step. */
const climbBudget = new WeakMap<object, { time: number; id: number }>();
/** The ground planner in the words of the shared question (as the bandits'), for his body, high floors too. */
const climbPlanner = (phys: SimContext['physics'], floors: 1 | 2): WayPlanner => {
  const g = gentlePlanner(phys, R, H, STEP_DOWN, true, floors);
  return {
    path: (from, to, now) => {
      const r = g.path(from, to, 1, now);
      if (r === PENDING) return 'unknown';
      if (isPartial(r)) return 'unproven';
      return r ?? 'none';
    },
  };
};

export type HeavyAttack = 'cleave' | 'sweep' | 'thrust' | 'shove';

/** Palace only, independent of the Watch. Both fight immediately unless the count calls for a stagger. */
export const KNIGHTS_HALL = { first: 3527, second: 3528, SECOND_ENTRY: true, seconds: 12, lostHp: 90 };
/**
 * HEAVY-GUARD (user: "its combat mechanics suck, its really easy to just sit in front of and attack without much
 * risk"; the lead's design, approved by the captain): HIS FRONT IS ARMOUR, HIS BACK IS NOT. Within ± arcDeg of his facing
 * the player's sword and shurikens meet his guard, by what he is doing:
 *  - neutral (idle, approach, circling, turning): light hits and shurikens are DEFLECTED (0 HP, deflectPoise poise);
 *  - in a wind-up or an active swing: × windupMul of the armoured damage, 0 poise, no flinch;
 *  - in his recovery: × recoverMul;
 * outside the arc (flanks, back) any state but stagger takes the armoured damage (× 1) with its poise; staggered (poise or
 * guard broken) × HEAVY.staggeredTaken from any side. The second deflect inside riposteWindow s starts the RIPOSTE (a
 * pommel strike). (Local until the lead moves these into the shared HEAVY table.)
 */
export const HEAVY_GUARD = {
  arcDeg: 55,
  deflectPoise: 0, // the lead's ruling: mashing his front must never open him (was 4: a masher wore his guard down)
  windupMul: 0.25,
  recoverMul: 0.6,
  riposteWindow: 1.2,
  // the POMMEL (the lead's ruling: honest steel): reach 1.37 m from his centre (Characters' measured pommel point: 1.3737 m) (+ the target's radius), a narrow 60° arc, and a
  // step-in of up to stepIn m during the tell so a player at sword range is still reached
  // (its warning: 0.6 s, as short as his thrust's; at 0.4 s the Hunt Bench counted 34 in 24 fights that an ordinary player could not answer in time)
  riposte: { telegraph: 0.6, active: 0.1, recover: 0.6, radius: 1.37, arcDeg: 60, damage: 1, knockback: 10, stepIn: 1.0 },
  turnRate: 2.8, // rad/s in neutral (HEAVY.turnRate 3.5 today): a run around him at 2 m radius clearly beats it
} as const;
/**
 * HEAVY v2 (the user: "more realistic and deadly … a bit more agile"; the lead's approved plan). His identity stays —
 * a closed front, open flanks / back / recovery, slow telegraphed 2-pip cuts, no turning in recovery, every tell,
 * active and recovery time unchanged. What changes:
 *  - THE VOLUMES COME TO THE STEEL, in reach and in time (the renderer's measured nodachi, rn/characters-heavy 478591ee):
 *    the sweep hits PROGRESSIVELY — each active tick only the sector its tip crossed since the last tick, at the tip's
 *    reach for that bearing, one direction (−81° → +80°); the thrust's capsule grows with the extension and its lunge is
 *    cut so a standing player is hit from the same 6.75 m; the cleave is a narrow strip to the blade's per-tick reach,
 *    falling from chest height to the ground; the sweep and the cleave STEP into the swing over the tell's last 0.35 s.
 *  - DEADLIER: the thrust from 3.1 m (no dead band), and no free waiting — when nothing fits he closes in and cuts.
 *  - AGILE: a faster neutral turn and walk, a PIVOT to re-face a flanker, a CLOSING STEP into range — but a ROLL breaks
 *    his read (while the player rolls, and `rollLag` s after, he turns at his wind-up rate and starts no pivot).
 */
export const HEAVY_V2 = {
  turnRate: 4.0, // rad/s in neutral (HEAVY_GUARD.turnRate 2.8 before)
  walkSpeed: 3.6, // m/s (HEAVY.walkSpeed 3.2 before)
  rollTurnRate: HEAVY.turnRateWindup, // rad/s while the player rolls (and rollLag s after): a roll breaks his read
  rollLag: 0.25,
  stepWindow: 0.35, // s: the swing's step is taken over the tell's LAST stepWindow s, planted by the first active tick
  sweep: {
    step: 0.65,
    // the tip's bearing (deg, his yaw-relative, + toward +x when he faces +z) and horizontal reach (m) on each active
    // tick at 60 Hz (p = k / 8.4), then its end (p = 1)
    bearings: [-81.135, -62.536, -42.917, -23.098, -3.295, 16.693, 36.891, 56.603, 74.185, 80] as readonly number[],
    reaches: [2.034, 2.144, 2.289, 2.431, 2.519, 2.518, 2.432, 2.301, 2.166, 2.128] as readonly number[],
    startDeg: -85, // the first tick's sector opens here
    widthDeg: 4, // ± the blade's width
    halfHeight: HEAVY.sweep.halfHeight,
  },
  cleave: {
    step: 0.8,
    halfWidth: 0.55, // was 0.7: the blade's line
    // per active progress p: the tip's reach ahead of his centre and the blade's height (first contact high, then down)
    p: [0, 0.5, 1] as readonly number[],
    reach: [2.504, 2.562, 2.34] as readonly number[],
    bladeY: [1.614, 1.14, 0] as readonly number[],
    above: 0.3, // the band reaches the blade's height + this, down to the ground
  },
  thrust: {
    minRange: 3.1, // was 3.5: no dead band between the cuts and the thrust
    lunge: 4.1, // was 5.0: with the honest reach a standing player is hit from the same 6.75 m
    // the capsule's far end (its radius included) from his chest, on each of the 12 active ticks
    depths: [2.254, 2.342, 2.424, 2.496, 2.557, 2.604, 2.635, 2.649, 2.649, 2.649, 2.649, 2.649] as readonly number[],
    /**
     * THE SLICE (the user: "any rush attacks … end in a slice, rather than just a rush with the point of the sword"; the
     * Lead's ruling): NO blade while he lunges; at his stop (a body, a wall, a hazard, or the full lunge) he plants for
     * `ticks` ticks and CUTS on tick `contactTick` (k counted from the stop: the first planted tick is k = 1): a wedge of
     * `reach` m, `arcDeg` wide, from his chest. THE HIT = that wedge ∩ (the lane he was to run — `depths`' last reach
     * beyond the full lunge, radius `HEAVY.thrust.halfWidth` — ∪ the same wedge at the stop predicted when the lunge
     * starts: the first solid along the line, else the full lunge). Then `recover` s.
     */
    // reach: the thrust's farthest blade reach (depths' last, 2.649), so a standing player at 7 m is still cut. THE HIT is the
    // old thrust's own capsule at full extension (thrustCutCapsule: the Lead's ruling — never wider than the attack it
    // replaces); arcDeg is only the swipe event's drawn arc (2·atan(0.55 / 2.10) ≈ 30°: the capsule's width at its tip)
    // recover (the Lead's ruling): the player's opening after the cut's contact is at least main's at every distance — 77
    // ticks from contact to free, against main's 68–76 (3.1–7 m); the melee token still releases as the recovery BEGINS
    cut: { reach: 2.65, arcDeg: 30, contactTick: 5, ticks: 15, recover: 1.1 },
  },
  /**
   * THE ESCORT'S ATTACK SET (the lead's ruling): a heavy escorting an ENGAGED boss fights with the sweep and the thrust
   * only — no cleave, the narrow overhead a player cannot watch for beside the boss's own casts. The lone heavy and the
   * gate keep all three. (Measured beside the Empress: her average row 17 → 22 of 40; skilled 20; spam 0.)
   */
  escortAttacks: ['sweep', 'thrust', 'shove'] as readonly HeavyAttack[],
  /** …PLUS the cleave against a target he SEES in Berserk on the tick the attack is chosen: the escort's answer to
   *  Berserk (measured beside the Empress: her Berserk rush 38 → 33 of 40; average 23, skilled 20, spam 0). */
  escortVsBerserk: ['sweep', 'thrust', 'shove', 'cleave'] as readonly HeavyAttack[],
  /** s held at a fire's edge before he GOES ROUND it by his wall-follow (the escort's existing re-plan point). */
  fireDetourAfter: 0.6,
  pivot: { time: 0.47, dist: 0.74, turnRate: 6.0, cooldown: 3.0, offDeg: 65, within: 4 }, // turnRate 4.5 → 6.0 and offDeg 70 → 65 (measured: at 4.5 / 70 a player RUNNING round him at 1.6 m hit his flank in 36 of 40; at 6.0 / 65 in 0; the roll past unchanged at 21 of 40)
  stepIn: { dist: 1.2, time: 0.4, cooldown: 2.0, min: 3.1, max: 6, frontDeg: 35 },
} as const;
/** THE PLAYER'S BERSERK (shared/berserkRespect.ts; docs/mechanics/berserk-respect.md): how HE gives ground. He cannot run, so once it
 *  has cost him more than half he does not flee: he plants himself and closes his front to every blow; his back stays open. */
export const HEAVY_BERSERK = {
  speed: Math.min(HEAVY_V2.walkSpeed, BERSERK_RESPECT.giveGround), // m/s backward at most
  faceDeg: 60, // he steps back only with the player this near his facing (else he turns first): never a walk with his back to him
  ahead: 0.3, // m of room for his body he wants behind him (a wall there: he is cornered, and stands)
  otherPosts: 24, // m: he backs no nearer than this to another group's post
  after: 0.5, // s from its end to his next warning, at the least
} as const;
/** m: beyond his own leash he comes no nearer than this to the post of another group that lives (two groups never fight at once). */
export const STRETCH_OTHER_POSTS = 18;
/** A fire patch the detour refers to (the fire field's id; its centre and radius when it was met). */
export type FirePatchRef = { id: number; x: number; z: number; r: number };
/** HEAVY v2 fix pass 6: all of a heavy's wait / detour state, in one object. */
export interface FireDetourState {
  wait: number;
  held: FirePatchRef | null;
  detour: FirePatchRef | null;
  side: 0 | 1 | -1;
  flipped: boolean;
  detoured: FirePatchRef | null;
  noWay: FirePatchRef | null;
}
function newFireDetourState(): FireDetourState {
  return { wait: 0, held: null, detour: null, side: 0, flipped: false, detoured: null, noWay: null };
}
/**
 * HEAVY v2 fix pass 6 — EVERY FLAG THAT CHANGES WHAT HE IS DOING, read for his mode key. The key is built from this list,
 * and the mode test iterates this same list (a flag added here without a test case fails it).
 */
export const HEAVY_MODE_FLAGS: readonly { name: string; read: (h: Record<string, any>, ctx: SimContext) => unknown }[] = [ // eslint-disable-line @typescript-eslint/no-explicit-any
  { name: 'stoodDown', read: (h) => h.stoodDown },
  { name: 'restorePending', read: (h) => h.restorePending },
  { name: 'resetDue', read: (h) => h.resetDue },
  { name: 'homeAfterReset', read: (h) => h.homeAfterReset },
  { name: 'awareness', read: (h) => h.aware },
  { name: 'escort', read: (h) => (h.escortBoss ? h.escortBoss.id : 0) },
  { name: 'walkHome', read: (h) => h.leashOut >= HEAVY_AI.leashHold },
  { name: 'target', read: (_h, ctx) => (ctx.player ? ctx.player.id : -1) },
  { name: 'targetAlive', read: (_h, ctx) => !!ctx.player && ctx.player.alive() },
  { name: 'respawn', read: (h) => h.respawns },
  { name: 'stagger', read: (h) => h.action === 'stagger' },
  { name: 'dead', read: (h) => h.dead },
];
function heavyModeKey(h: unknown, ctx: SimContext): string {
  return HEAVY_MODE_FLAGS.map((f) => String(f.read(h as Record<string, any>, ctx))).join('|'); // eslint-disable-line @typescript-eslint/no-explicit-any
}
/** Linear interpolation over a table (xs ascending). */
function lerpTable(xs: readonly number[], ys: readonly number[], x: number): number {
  if (x <= xs[0]) return ys[0];
  for (let i = 1; i < xs.length; i++)
    if (x <= xs[i]) {
      const t = (x - xs[i - 1]) / (xs[i] - xs[i - 1] || 1);
      return ys[i - 1] + (ys[i] - ys[i - 1]) * t;
    }
  return ys[ys.length - 1];
}
/** The sweep tip's progress points (p of each listed bearing). */
const SWEEP_P: readonly number[] = HEAVY_V2.sweep.bearings.map((_, k, a) => (k === a.length - 1 ? 1 : k / (HEAVY.sweep.active * 60)));
/** The sweep tip's bearing (deg) at active progress p ∈ [0, 1]. */
export function sweepBearingAt(p: number): number {
  return lerpTable(SWEEP_P, HEAVY_V2.sweep.bearings, p);
}
/** The sweep tip's reach (m) at bearing b (deg). */
export function sweepReachAt(b: number): number {
  return lerpTable(HEAVY_V2.sweep.bearings, HEAVY_V2.sweep.reaches, b);
}
/** The thrust's capsule far end (from his chest, radius included) at active progress p. */
/** The recovery after an attack: the thrust's after its finisher (HEAVY_V2.thrust.cut.recover), the others' own. */
export function recoverOf(a: AttackDef): number {
  return a.id === 'thrust' ? HEAVY_V2.thrust.cut.recover : a.recover;
}
export function thrustDepthAt(p: number): number {
  const d = HEAVY_V2.thrust.depths;
  return lerpTable(d.map((_, k) => k / (d.length - 1)), d, p);
}
/** The farthest a thrust reaches a standing player from (his centre to the player's near edge). */
export const THRUST_MAX = HEAVY_V2.thrust.lunge + HEAVY_V2.thrust.depths[HEAVY_V2.thrust.depths.length - 1];

/** What his FRONT does to a hit right now (CharacterView.guard): 'deflect' — closed (neutral); 'heavy' — × windupMul (a
 *  wind-up or an active swing); 'light' — × recoverMul (his recovery); 'open' — staggered, dead or retired. */
export type HeavyGuardLevel = 'deflect' | 'heavy' | 'light' | 'open';
/** HitResultEx additions (contract / shared additions pending): a FULL deflect by his guard (`deflected`: the swing
 *  bounces — combat's recoil), or the armour level a REDUCED hit met (`armoured`). */
export interface HeavyHitResult extends HitResultEx {
  deflected?: true;
  armoured?: 'heavy' | 'light';
}

type Action = 'none' | 'windup' | 'active' | 'recover' | 'stagger';

interface AttackDef {
  id: HeavyAttack;
  telegraphKind: 'slam' | 'sweep' | 'thrust' | 'slash';
  anim: AnimState;
  telegraph: number;
  active: number;
  recover: number;
  damage: number;
  knockback: number;
}
export const HEAVY_ATTACKS: Readonly<Record<HeavyAttack, AttackDef>> = {
  cleave: { id: 'cleave', telegraphKind: 'slam', anim: 'slam', telegraph: HEAVY.cleave.telegraph, active: HEAVY.cleave.active, recover: HEAVY.cleave.recover, damage: HEAVY.damage, knockback: HEAVY.cleave.knockback },
  sweep: { id: 'sweep', telegraphKind: 'sweep', anim: 'sweep', telegraph: HEAVY.sweep.telegraph, active: HEAVY.sweep.active, recover: HEAVY.sweep.recover, damage: HEAVY.damage, knockback: HEAVY.sweep.knockback },
  thrust: { id: 'thrust', telegraphKind: 'thrust', anim: 'thrust', telegraph: HEAVY.thrust.telegraph, active: HEAVY.thrust.active, recover: HEAVY.thrust.recover, damage: HEAVY.damage, knockback: HEAVY.thrust.knockback },
  // HEAVY-GUARD: the shove is now the RIPOSTE (a pommel strike after the second deflect inside riposteWindow): 1 pip
  shove: { id: 'shove', telegraphKind: 'slash', anim: 'shove', telegraph: HEAVY_GUARD.riposte.telegraph, active: HEAVY_GUARD.riposte.active, recover: HEAVY_GUARD.riposte.recover, damage: HEAVY_GUARD.riposte.damage, knockback: HEAVY_GUARD.riposte.knockback },
};

export interface HeavyDebug {
  awareness: Awareness;
  action: Action;
  actionT: number;
  attack: HeavyAttack | null;
  poise: number;
  spam: number;
  cooldown: number;
  history: HeavyAttack[];
  post: Vec3;
  leashOut: number;
  holdsMelee: boolean;
  shoveQueued: boolean;
  evading: boolean;
  /** The lunge so far (m of ACTUAL displacement) while thrusting. */
  lunged: number;
  /** The current attack's volume (POC draw): wedge / line (capsule a→b, radius). */
  volume: { wedge?: Wedge; line?: { a: Vec3; b: Vec3; radius: number } } | null;
}

const deg = (d: number) => (d * Math.PI) / 180;

export class HeavyActor implements EnemyActor {
  readonly id: number;
  readonly kind = 'ninja' as const;
  /** Separation weight (shared bodyWeightOf): a blade or the player push it a third as far as one another. */
  readonly bodyWeight = 3;
  /** A MAJOR enemy (shared isMajorEnemy): never assassinated; the first hit from behind / above while unaware is an AMBUSH. */
  readonly major = true;
  readonly faction = 'enemy' as const;
  private readonly gardenLeader: EnemySpawn['gardenLeader'];
  readonly groupId: number;
  readonly health: Health;
  /** His answer to the player's Berserk ('none' always while his class is not on BERSERK_RESPECT.classes), and when the last one he answered ended. */
  private readonly respect: BerserkRespect;
  private berserkEndedAt = -Infinity;
  /** STRUCK FROM BEYOND HIS LEASH, HE COMES (shared/leashStretch.ts). In a battle its ground holds him, and this is not asked. */
  private readonly leashStretch = new LeashStretch();
  /** The other groups' members with their posts (looked up once), for stretchBars. */
  private otherGroups: readonly { groupId: number; pos: Vec3 }[] | null = null;
  /** His route up was taken while the leash was stretched (judged again when that ends). */
  private climbStretched = false;
  /** EnemySpawn.guardBox, read as he backs away from a Berserk, for a way up and while his leash is stretched; and the posts of the other groups (looked up once). */
  private readonly guardBox: Box3 | null;
  private readonly postGround: readonly Box3[] | null;
  private signHidden = false;
  private otherPosts: readonly Vec3[] | null = null;
  pos: Vec3;
  vel: Vec3 = { x: 0, y: 0, z: 0 };
  yaw: number;
  poise: number = HEAVY.poise;

  private readonly rng: Rng;
  private readonly steer: Steering;
  private readonly variance: { speed: number; cooldown: number };
  private readonly post: Vec3;
  private readonly postYaw: number;
  private readonly drills: boolean;
  private drillTime = 0; // picture only: even a skipped update observes this step's sim clock
  private order: ReturnType<typeof drillOrder>;
  // ESCORT (a living, engaged boss in its squad / fort): hold footwork, token rest, fire discipline (HEAVY.escort)
  private escortBoss: Actor | null = null;
  private groupBossId: number | null = null; // the boss of its own group (once seen), for the stand-down / reset events
  private stoodDown = false;
  private fireWaitSince = -1; // (kept for debug / tests) held at a fire's edge with no side open since
  private homeRoute: Vec3[] | null = null; // (job 3.7a) tangent waypoints round fire to its post (ends at the post)
  private homePlanAt = -Infinity; // next re-plan when no side is open
  private legBest = Infinity; // (job 3.8) closest approach to the current waypoint, and since when
  private legSince = 0;
  private penalised: { p: Vec3; until: number }[] = []; // (job 3.8) waypoints whose leg stalled (a body in the way)
  private legStart: Vec3 | null = null; // (job 3.9a) where the current leg began (a validated clear point to back up to)
  private stallBlockers: { id: number; pos: Vec3; wp: Vec3 }[] = []; // (job 3.10) bodies in stalled legs, where they stood, the leg's waypoint
  private homeWait: { blockers: { id: number; pos: Vec3; wp: Vec3 }[]; fireSig: string; retryAt: number; at: Vec3 } | null = null; // (job 3.10)
  private routeStart: Vec3 | null = null; // (job 3.10) where the current route was planned from (between the bypasses)
  private retrying = false; // (job 3.11) walking a timed retry: a stall sends it straight back to waiting
  private retryReplans = 0; // (job 3.11) re-plans inside the lane during this timed retry (at most one)
  private retryFrom: { id: number; pos: Vec3 }[] = []; // (job 3.11) where the bodies stood when this retry began
  private stallLog: { wp: Vec3; side: number; best: number }[] = []; // (job 3.11) every actual stall of this trip home
  private sideBlockers = new Map<number, { id: number; pos: Vec3; wp: Vec3 }>(); // (job 3.12) each side's last blocker, kept across retries

  private restorePending = false; // (job 3.7a) a synchronous restore ran: the next bossDisengaged is the same reset
  private homeAfterReset = false; // (job 3.6) walking back to its post after a restore: the same fire-aware route home
  private hitFilter: ((hit: HitInfo, ctx: SimContext) => boolean) | null = null; // (job 3.6) a boss-installed refusal
  private resetDue = false; // its boss disengaged (an encounter reset): back to the post, full HP and poise, unaware
  private unlistenBoss: (() => void)[] = [];
  /** (B-RESUME.2 C) removed from the sim by the game (`retire`): nothing of this instance acts any more */
  retired = false;
  /** (H-RETIRE) the player's current death has been answered (the stand-down runs once per death). */
  private deathSeen = false;
  /** (B-RESUME.3) a second LIVE actor with an id already live in this sim: rejected before it registers anything — inert */
  inert = false;
  private idClaimed = false;
  private escortRestUntil = -Infinity;
  private holdGoal: Vec3 | null = null;
  private holdGoalAt = -Infinity;
  private approachBest = Infinity; // escort: progress of an approach with a token (a stalled one gives it back)
  private approachSince = 0;
  private fireBlocked = false; // escort: integrate refused this step's move because of fire
  private admissionSince = -1; // escort: in range with a token since (no wind-up admitted yet)
  private holdTight = false; // escort: the hold goal is a near-crowdMin retreat (stop close to it)

  private placed = false;
  private grounded = false;
  private wantYaw: number;
  private wish = { x: 0, z: 0 };

  // perception
  private aware: Awareness = 'unaware';
  private meter = 0;
  private seen = false;
  private heard = false;
  private sinceSeen = Infinity;
  private lastKnown: Vec3 | null = null;
  private lastKnownTime = -Infinity;
  private stim: Vec3 | null = null;
  private suspPause = 0;
  private suspTime = 0;
  private arrived = false;
  private searchT = 0;
  private lookT = 0;
  private lookBase = 0;
  private lookSide: 1 | -1 = 1;
  private flourish = 0;
  private shoutIn: number | null = null;
  private alertReason: AlertReason = 'sight';
  private prevPlayerPos: Vec3 | null = null;
  private readonly lastLook = new LastLook();
  private respawned = false;
  private unlisten: (() => void) | null = null;
  private playerId: number | null = null;

  // combat
  private squad: Squad | null = null;
  private action: Action = 'none';
  private actionT = 0;
  private attack: AttackDef | null = null;
  private attackYaw = 0;
  private hitOnce = new HitOnce();
  private cooldown = 0;
  private history: HeavyAttack[] = [];
  private poiseIdle = Infinity;
  private lightHits: number[] = [];
  /** A shove earned by spam, valid until this sim time (held through a committed strike). */
  private shoveUntil = -Infinity;
  private now = 0;
  private leashOut = 0;
  /** The lunge: time left, ACTUAL displacement so far, stopped (body / wall / drop / hazard / leash), view velocity. */
  private lungeTime = 0;
  private lunged = 0;
  private lungeStopped = false;
  private lungeVel = { x: 0, z: 0 };
  /** Drop-attack evasion: the point outside the landing ring it steps to, until. */
  private evadeTo: Vec3 | null = null;
  private evadeUntil = -Infinity;
  private pendingDrop: { ownerId: number; from: Vec3; to: Vec3; radius: number; duration: number } | null = null;
  /** One reaction per dive (owner + origin), and none again until rearmAt after an evasion ends. */
  private lastDive = '';
  private ambushUsed = false;
  /** LYING IN WAIT (`EnemySpawn.ambush`, heavies too; the Mechanics Lead's ruling for the palace's drawbridge hall): he stands at
   *  his post in plain sight, blind to sight and noise, until he RISES (`rises`), a hit reaches him, or an alarm does (the
   *  barred gate's stall alert). Null: every other heavy, for whom nothing here runs. */
  private readonly wait: { at: Vec3; radius: number; after: readonly number[] } | null;
  private waiting: boolean;
  private waitAgain = false;
  /** A leg-sweep buckle (a short stagger without the stagger damage multiplier), and the immunity after it. */
  private buckled = false;
  private buckleImmuneUntil = -Infinity;
  private evadeRearmAt = -Infinity;
  private unlistenDrop: (() => void) | null = null;

  // IN A BATTLE: read afresh at the start of each of his steps, so nothing of it is kept over a respawn. Without one they stay as here.
  /** The battle's ground while it takes the place of his leash (heldGround). */
  private held: readonly Box3[] | null = null;
  /** Last legal footing after arrival, for a shove beyond the open act's strip. */
  private arenaFoot: Vec3 | null = null;
  /** He stands by (Battle.standBy): he keeps his post and begins nothing. */
  private keeps = false;
  private gallery: Gallery | null = null;
  private gallerySince: number | null = null;
  private hallAlarm: number | null = null;
  private hallWaiting = false;
  private galleryEntered = false;
  private frontFlank = false;
  // Tower watch follows stand-by. Fighting on the terrace pauses the clock without releasing him.
  private towerBelow = 0;
  private towerReleased = false;
  private towerWatching = false;
  /** He stood by and has begun nothing since; and the last step he stood by. (His first warning then: myTurn.) */
  private fresh = false;
  private keptAt = 0;
  /** He may be near the player on foot (turn.mayPress). */
  private mayClose = true;
  /** His entrance (`enter`), and where it left him: standing by after it he keeps that place, not his post. Both null unless `enter` is called. */
  private entrance: Entrance | null = null;
  private stand: Vec3 | null = null;

  // UP AFTER A PLAYER OVERHEAD
  /** Another planner than his own (tests). */
  wayPlanner: ((phys: SimContext['physics']) => WayPlanner) | null = null;
  private wayPlan: { phys: SimContext['physics']; floors: 1 | 2; plan: WayPlanner } | null = null; // his own, never shared
  private readonly wayAsker: WayAsker = newWayAsker();
  /** The route he walks, the point he is walking to, and where the player stood when it was asked for. */
  private climbRoute: Vec3[] | null = null;
  private climbIdx = 0;
  private climbTarget: Vec3 | null = null;
  private climbStuck = 0; // s without headway on it
  private climbAskAt = -Infinity; // no new question before this
  private noClimb: { pos: Vec3; time: number; solids: number } | null = null; // a proven "no way"

  // HIS LEAP (HEAVY_LEAP; all of it stays as here without a battle that names leaps)
  private leap: Leap | null = null;
  private leapLandUntil = -Infinity; // he begins no attack before this
  private deferredStagger = false; // his poise broke in the air: he staggers as he lands
  private leapGoal: LeapStep | null = null; // the leap he is walking to
  private leapFloor: Vec3 | null = null; // where the player last STOOD (in a jump he is on no platform)
  private leapSince: number | null = null; // since when the player has been on another platform
  private leapAskAt = -Infinity; // no landing place was free: no new look before this
  private leapStuck = 0; // s without headway to the take-off
  private readonly leapSkip = new Map<BattleLeap, number>(); // leaps that failed him, until when

  // death / anim
  private dead = false;
  private assassinated = false;
  private deadTime = 0;
  private anim: AnimState = 'idle';
  private animTime = 0;

  constructor(
    spawn: EnemySpawn,
    private readonly deps: EnemyDeps,
  ) {
    this.health = new Health(scaledHp(HEAVY.hp, spawn));
    this.respect = new BerserkRespect(this.health.max, 'heavy');
    this.id = spawn.id;
    this.groupId = spawn.groupId;
    this.gardenLeader = spawn.gardenLeader;
    this.guardBox = spawn.guardBox ?? null;
    this.postGround = spawn.guardBox ? [spawn.guardBox] : null;
    this.pos = { ...spawn.pos };
    this.post = { ...spawn.pos };
    this.yaw = this.wantYaw = this.postYaw = spawn.yaw;
    this.drills = spawn.rest === 'drill';
    this.rng = new Rng((Math.imul(spawn.id, 3266489917) ^ 0x51a3) >>> 0);
    this.steer = new Steering(this.rng.chance(0.5) ? 1 : -1, { radius: HEAVY.radius, height: HEAVY.height, jumps: false });
    this.variance = classVariance(spawn.id);
    this.wait = spawn.ambush ? { at: { ...spawn.ambush.at }, radius: spawn.ambush.radius, after: spawn.ambush.armAfter ?? [] } : null;
    this.waiting = !!this.wait;
    void this.deps;
  }

  // ---------------------------------------------------------------- Actor basics
  /** An immutable snapshot; the same object may be returned while the actor has not moved. */
  bounds(): Box3 {
    return this.boundsMemo.get(this.pos, R, H);
  }
  private readonly boundsMemo = new BoundsMemo();
  alive(): boolean {
    // (H-RETIRE) a retired heavy is gone from the encounter: not alive, inert to hits and notices (as every class)
    if (this.inert || this.retired) return false;
    return !this.dead;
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
  /** Shared (combat/lockOn.ts): nothing aims at him during his entrance. */
  untargetableNow(): boolean {
    return this.entrance !== null;
  }
  /** A major enemy is never assassinated (see AMBUSH in receiveHit instead). */
  canBeAssassinatedBy(_attacker: Actor): boolean {
    return false;
  }

  debug(): HeavyDebug {
    let volume: HeavyDebug['volume'] = null;
    if (this.attack && (this.action === 'windup' || this.action === 'active')) {
      if (this.attack.id === 'sweep' || this.attack.id === 'shove') volume = { wedge: this.wedgeFor(this.attack.id) };
      else if (this.attack.id === 'thrust' && this.thrustCutT >= 0) volume = { line: this.thrustCutCapsule() };
      else volume = { line: this.lineFor(this.attack.id) };
    }
    return {
      awareness: this.aware,
      action: this.action,
      actionT: this.actionT,
      attack: this.attack?.id ?? null,
      poise: this.poise,
      spam: this.lightHits.length,
      cooldown: this.cooldown,
      history: [...this.history],
      post: { ...this.post },
      leashOut: this.leashOut,
      holdsMelee: !!this.squad?.melee.has(this.id),
      shoveQueued: this.shoveUntil >= this.now,
      evading: !!this.evadeTo,
      lunged: this.lunged,
      volume,
    };
  }

  // ---------------------------------------------------------------- awareness (as ninjas)
  private setAwareness(ctx: SimContext, level: Awareness, reason: AlertReason): void {
    if (this.aware === level) return;
    this.aware = level;
    this.steer.resetEpisode();
    ctx.events.emit('awareness', { enemyId: this.id, pos: { ...this.pos }, level, reason });
  }
  private know(at: Vec3, time: number): void {
    if (time < this.lastKnownTime) return;
    this.lastKnown = { ...at };
    this.lastKnownTime = time;
  }
  private becomeSuspicious(ctx: SimContext, at: Vec3, reason: AlertReason): void {
    this.stim = { ...at };
    this.suspTime = 0;
    this.arrived = false;
    if (this.aware === 'suspicious') return;
    this.suspPause = HEAVY_AI.suspiciousPause;
    this.wantYaw = yawToward(this.pos, at);
    this.setAwareness(ctx, 'suspicious', reason);
  }
  private becomeAlert(ctx: SimContext, reason: AlertReason, at: Vec3 | null, time = ctx.time): void {
    if (at) this.know(at, time);
    this.waiting = false;
    this.meter = 1;
    this.sinceSeen = Math.min(this.sinceSeen, 0);
    if (this.aware === 'alert') return;
    this.alertReason = reason;
    this.flourish = this.action === 'none' ? HEAVY_AI.alertFlourish : 0;
    if (this.flourish > 0) this.plant();
    if (at) this.wantYaw = yawToward(this.pos, at);
    this.leashOut = 0;
    this.setAwareness(ctx, 'alert', reason);
    if (reason !== 'group' && this.shoutIn === null) this.shoutIn = NINJA.shoutDelay;
  }
  private becomeSearching(ctx: SimContext): void {
    this.clearRiposte();
    this.wayAsker.held = null; // (a route he has found he keeps: search)
    this.abortAttack();
    this.meter = 0.5;
    this.searchT = 0;
    this.arrived = false;
    this.setAwareness(ctx, 'searching', this.alertReason);
  }
  private becomeUnaware(ctx: SimContext): void {
    this.clearRiposte();
    this.clearClimb();
    this.forgetLeap();
    this.ambushUsed = false; // a new unaware period
    this.releaseMelee();
    this.meter = 0;
    this.stim = null;
    this.setAwareness(ctx, 'unaware', this.alertReason);
  }

  notice(ctx: SimContext, at: Vec3, reason: AlertReason): void {
    if (this.retired) return; // (H-RETIRE) a stale reference's notice reaches nothing
    if (!this.claimId(ctx)) return;
    if (ctx.player && !ctx.player.alive()) return; // (B-RESUME.3) no alarm is taken while the player is dead (the death beat)
    if (this.dead || this.entrance) return; // (his entrance ends with him alert to the player)
    if (reason === 'group' || reason === 'hit' || reason === 'boss') {
      this.becomeAlert(ctx, reason, at);
      return;
    }
    if (this.waiting) return; // (lying in wait: deaf to noise)
    if (this.aware === 'alert') return;
    if (this.aware === 'searching') {
      this.know(at, ctx.time);
      this.searchT = 0;
      this.arrived = false;
      return;
    }
    this.becomeSuspicious(ctx, at, reason);
  }

  /** Nearby assassination (shared/perception): wakes this individual (even if lying in wait) to investigate the victim as
   *  suspicious, with no shout, no squad spring, and no player knowledge; preserves battle, towerHold, and armAfter gates. */
  noticeAssassination(ctx: SimContext, at: Vec3): void {
    if (!this.waiting) return this.notice(ctx, at, 'noise');
    if (this.retired || this.dead || this.entrance || !this.claimId(ctx)) return;
    if (ctx.player && !ctx.player.alive()) return;
    if (this.aware !== 'unaware' || this.held || this.towerWatching) return;
    if (this.wait && this.wait.after.length > 0 && ctx.actors.some((a) => isEnemyActor(a) && this.wait!.after.includes(a.groupId) && a.hp() > 0 && !(a as { retired?: boolean }).retired && !a.gone?.())) return;
    this.waiting = false;
    this.becomeSuspicious(ctx, at, 'noise');
  }

  // ---------------------------------------------------------------- hits: armour + poise, never a flinch
  receiveHit(hit: HitInfo, ctx: SimContext): HitResultEx {
    const result = this.takeHit(hit, ctx);
    // After armour, guard and filters. Where the player stood (or stands now) doesn't matter.
    if (result.damage > 0 && hit.attackerId === ctx.player?.id && battleOf(ctx.level, this.groupId)?.towerHold?.id === this.id) {
      this.towerReleased = true;
      this.towerWatching = false;
    }
    return result;
  }

  private takeHit(hit: HitInfo, ctx: SimContext): HitResultEx {
    if (this.retired) return NO_HIT; // (H-RETIRE) a stale reference's hit lands on nothing
    if (!this.claimId(ctx)) return NO_HIT;
    if (this.dead) return NO_HIT;
    // A projectile may arrive before our first AI update or during the walk-in.
    const gallery = this.squad ? this.gallery : watchGallery(ctx, this.groupId);
    if (gallery?.unanswered(ctx, hit, this.galleryEntered && this.mayClose ? this.pos : undefined)) return { ...NO_HIT, deflected: true };
    if (this.entrance) return NO_HIT;
    // (job 3.6) a filter its boss installed is asked FIRST: true = refuse — not applied (the shared delivery emits one
    // `deflect`), no damage, no poise, no alert, no awareness change, no reaction
    if (this.hitFilter && this.hitFilter(hit, ctx)) return NO_HIT;
    // THE PLAYER BEYOND HIS LEASH: from farther than twice its length a blow costs him nothing and he learns nothing of it; from nearer
    // it lands as ever, and he comes. (In a battle its ground is the bound, and this is not asked.)
    const pl = ctx.player;
    let fromBeyond = false;
    if (!this.held && pl && hit.attackerId === pl.id) {
      const was = this.leashStretch.stretched(ctx.time);
      const dFromPost = distXZ(pl.pos, this.post);
      if (!this.leashStretch.struck(ctx.time, dFromPost, HEAVY.guardLeash, HEAVY_V2.thrust.lunge + HEAVY_V2.thrust.cut.reach)) return NO_HIT;
      fromBeyond = dFromPost > HEAVY.guardLeash;
      if (fromBeyond && !was) {
        this.leashOut = 0; // (he may be on his way home from the leash's end)
        this.noClimb = null; // (a "no way up" was judged on the shorter leash)
      }
    }
    // Only an actual light swipe, not an execution or assassination downgraded below, can earn the backstab floor.
    const lightSwipe = hit.kind === 'swipe' && !hit.heavy;
    // H-FINISH: a FINISHER is lethal ONLY from the LIVING PLAYER on a heavy finishable ON THIS TICK (its guard broken at
    // or below REWARD.finisher.heavyHpFrac — finishable()) → executed; any other finisher (incl. the streak's tier-3
    // marker: a heavy is not fodder) lands as an ORDINARY non-heavy swipe with its stated damage (armour as a swipe)
    if ((hit.kind as string) === FINISHER_KIND && !this.finisherLethal(hit, ctx)) hit = { ...hit, kind: 'swipe', heavy: false };
    if ((hit.kind as string) === FINISHER_KIND) {
      const r = this.health.damage(Math.max(hit.damage, this.health.hp));
      this.die(false);
      this.finished = true;
      const by = ctx.actors.find((a) => a.id === hit.attackerId);
      if (by) this.yaw = this.wantYaw = yawToward(this.pos, by.pos);
      this.vel.x = 0;
      this.vel.z = 0;
      this.updateAnim(0); // the 'finished' pose from this very tick
      return { applied: true, damage: r.damage, killed: true, executed: true };
    }
    // never assassinated: an 'assassination' hit that still arrives counts as a sword finisher (damage and poise)
    if (hit.kind === 'assassination') {
      const f = COMBAT.swipes[2];
      hit = { ...hit, kind: 'swipe', damage: f.damage, heavy: true, poiseDamage: f.poise } as HitInfo;
    }
    // AMBUSH: the first player hit (not a shuriken) while unaware, from behind or from above — once per unaware period
    const ambush = !this.ambushUsed && isUnawareForAssassination(this.aware) && isAmbushHit(ctx, this, hit);
    if (ambush) this.ambushUsed = true;
    // HEAVY-GUARD: his FRONT (± HEAVY_GUARD.arcDeg) against the PLAYER's hits, by what he is doing (see HEAVY_GUARD)
    const air = this.leap?.phase === 'flight'; // (in the air he guards nothing, and no blow ends the leap)
    const front = !!pl && hit.attackerId === pl.id && !ambush && !air && this.action !== 'stagger' && this.inFront(pl.pos);
    // (this Berserk has cost him more than half: his front turns EVERYTHING of the player's, guard breakers too, and answers nothing)
    if (front && this.respect.state() === 'away') return this.deflect(ctx, hit);
    let armoured: 'heavy' | 'light' | undefined;
    let frontMul = 1;
    // HEAVY v2: FROM HIS FRONT, A BERSERK HIT NEVER BUILDS POISE; FROM HIS FLANK OR BACK IT ALWAYS DOES (the Ronin's /
    // the Shogun's convention) — in neutral and in his recovery alike (his wind-up / swing take none from the front
    // anyway); read live on the tick the hit connects; damage unchanged. (`front` already excludes his stagger.)
    let berserkFront = false;
    if (front) {
      const level = this.guardLevel();
      berserkFront = inBerserk(pl!);
      const m = hit as MechanicsHitInfo;
      const directFire = hit.kind === 'fire' && isThrownHit(hit) && m.splash !== true;
      const fullSpin = hit.kind === 'spin' && poiseOf(hit) >= COMBAT.spin.poiseMax - 1e-6;
      const breaker = fullSpin || directFire || (hit.kind === 'drop' && !!hit.heavy) || hit.kind === 'legSweep';
      const light = !hit.heavy && !breaker && hit.kind !== 'fire';
      if (level === 'deflect' && breaker) return this.breakGuard(ctx, hit);
      // (while he backs away from a Berserk its light cuts LAND on his front, armoured and without poise: he begins nothing then, so his
      // front would otherwise never open, and the first cut's bounce would keep the combo from ever reaching its heavy third)
      const gives = berserkFront && this.respect.state() === 'wary';
      if (level === 'deflect' && light && !gives) return this.deflect(ctx, hit);
      if (level === 'heavy') {
        // hyper-armour in front: × windupMul of the armoured damage, 0 poise, no flinch, no interruption
        const projectileW = hit.kind === 'shuriken';
        const armourW = projectileW ? HEAVY.shurikenTaken : armourMul(hit, HEAVY.damageTaken);
        const rw = this.health.damage(hit.damage * armourW * HEAVY_GUARD.windupMul);
        this.respect.took(rw.damage);
        this.poiseIdle = 0;
        this.becomeAlert(ctx, 'hit', { ...pl!.pos });
        if (rw.killed) {
          this.die(false);
          return { applied: true, damage: rw.damage, killed: true };
        }
        return { applied: true, damage: rw.damage, killed: false, armoured: 'heavy' } as HeavyHitResult;
      }
      if (level === 'light') {
        frontMul = HEAVY_GUARD.recoverMul;
        armoured = 'light';
      }
    }
    // projectile armour keyed explicitly on the thrown kinds; every other hit (swipe, spin, drop, …) takes the melee value
    const projectile = hit.kind === 'shuriken' || hit.kind === 'enemyShuriken' || hit.kind === 'enemyArrow';
    const armour = projectile ? HEAVY.shurikenTaken : armourMul(hit, HEAVY.damageTaken); // the heavy stroke / launcher pierce it
    const open = this.action === 'stagger' && !this.buckled ? HEAVY.staggeredTaken : 1;
    // Keep the full 80° ambush, drops, waves and poise break. The narrower stealth opening can only raise damage.
    const damage = hit.damage * armour * open * frontMul * (ambush ? AMBUSH.damageMul : 1);
    const backstab = ambush && lightSwipe && isBackstabHit(ctx, this, hit);
    const r = this.health.damage(backstab ? Math.max(damage, BACKSTAB_DAMAGE * HEAVY.damageTaken) : damage);
    this.respect.took(r.damage);
    this.poiseIdle = 0;
    const p = ctx.player;
    const seenAttacker = !!p && p.alive() && p.id === hit.attackerId && distXZ(p.pos, this.pos) <= HEAVY_AI.hitRevealRange;
    // (struck from beyond his leash he learns where it came from: else he would look for him where the star met him, at his own feet)
    const place = fromBeyond ? ((hit as MechanicsHitInfo).thrownFrom ?? pl!.pos) : seenAttacker ? p!.pos : { x: hit.pos.x, y: this.pos.y, z: hit.pos.z };
    this.becomeAlert(ctx, 'hit', place);
    if (r.killed) {
      this.die(false);
      return { applied: true, damage: r.damage, killed: true };
    }
    let staggered = false;
    const tag = armoured ? ({ armoured } as Partial<HeavyHitResult>) : {};
    if (ambush && AMBUSH.heavyPoiseBreak && !air && this.action !== 'stagger') {
      // the ambush breaks its poise: its normal stagger
      this.poise = 0;
      this.abortAttack();
      this.action = 'stagger';
    this.plant();
      this.plant();
      this.actionT = 0;
      this.buckled = false;
      this.lightHits = [];
      this.clearRiposte();
      return { applied: true, damage: r.damage, killed: false, staggered: true };
    }
    // LEG SWEEP (slide attack): not in a wind-up / strike → it buckles to a knee (KNOCKDOWN.heavyBuckle, anim 'stagger',
    // normal damage), then heavyImmunity; inside a committed strike: only the hit's poise damage (below)
    const committedNow = this.action === 'windup' || this.action === 'active';
    if (hit.kind === 'legSweep' && !committedNow && !air && this.action !== 'stagger' && ctx.time >= this.buckleImmuneUntil) {
      this.abortAttack();
      this.action = 'stagger';
    this.plant();
      this.plant();
      this.actionT = 0;
      this.buckled = true;
      this.buckleImmuneUntil = ctx.time + KNOCKDOWN.heavyBuckle + KNOCKDOWN.heavyImmunity;
      return { applied: true, damage: r.damage, killed: false, staggered: true };
    }
    // HYPER-ARMOUR on a committed strike: sword swipes (the whole combo, finisher included) during its wind-up / strike
    // take no poise — a masher eats the strike; charge spins and assassinations always do. Poise breaks come from the
    // punish windows (recovery, between attacks) or a spin.
    // A BIG blow always counts (poise ≥ armourBreakPoise: a drop attack's direct hit, which arrives as 'swipe' until
    // the contract has 'drop'; a full spin).
    const committed = this.action === 'windup' || this.action === 'active';
    const big = (hit.kind === 'drop' && hit.heavy) || poiseOf(hit) >= HEAVY_AI.armourBreakPoise;
    if (this.action !== 'stagger' && !berserkFront && (!committed || hit.kind !== 'swipe' || big)) {
      this.poise -= poiseOf(hit);
      if (this.poise <= 0 && air) {
        this.poise = 0;
        this.deferredStagger = true;
      } else if (this.poise <= 0) {
        this.poise = 0;
        this.abortAttack();
        this.action = 'stagger';
    this.plant();
        this.plant();
      this.plant();
        this.actionT = 0;
        this.lightHits = [];
        this.clearRiposte();
        staggered = true;
      }
    }
    // (HEAVY-GUARD: the old anti-spam shove — three light hits in 1.6 s — is gone: the riposte answers his deflects)
    return { applied: true, damage: r.damage, killed: false, staggered, ...tag };
  }

  /** HEAVY-GUARD: a light hit or shuriken met his closed front — 0 HP, deflectPoise poise; the second deflect inside
   *  riposteWindow queues the RIPOSTE. The shared delivery emits `deflect` (applied false, not evaded). */
  private deflect(ctx: SimContext, hit: HitInfo): HeavyHitResult {
    this.poiseIdle = 0;
    const p = ctx.player;
    this.becomeAlert(ctx, 'hit', p ? { ...p.pos } : { x: hit.pos.x, y: this.pos.y, z: hit.pos.z });
    this.poise -= HEAVY_GUARD.deflectPoise;
    if (HEAVY_GUARD.deflectPoise > 0 && this.poise <= 0) {
      // worn down: his guard gives (the same stagger as a guard break)
      this.poise = 0;
      this.staggerNow(false);
      return { applied: false, damage: 0, killed: false, deflected: true, staggered: true };
    }
    this.deflects = this.deflects.filter((t) => ctx.time - t <= HEAVY_GUARD.riposteWindow + 1e-9);
    this.deflects.push(ctx.time);
    if (this.deflects.length >= 2) {
      this.deflects = [];
      this.shoveUntil = ctx.time + HEAVY_GUARD.riposteWindow;
    }
    return { applied: false, damage: 0, killed: false, deflected: true };
  }
  /** HEAVY-GUARD: a GUARD BREAKER (the fully charged spin, a direct Fire, a drop attack, the slide's leg cut) on his
   *  closed front: the hit's armoured damage, then his guard-broken stagger (HEAVY.staggerTime, × staggeredTaken). */
  private breakGuard(ctx: SimContext, hit: HitInfo): HeavyHitResult {
    const projectile = hit.kind === 'shuriken';
    const armour = projectile ? HEAVY.shurikenTaken : armourMul(hit, HEAVY.damageTaken);
    const r = this.health.damage(hit.damage * armour);
    this.respect.took(r.damage);
    this.poiseIdle = 0;
    const p = ctx.player;
    this.becomeAlert(ctx, 'hit', p ? { ...p.pos } : { x: hit.pos.x, y: this.pos.y, z: hit.pos.z });
    if (r.killed) {
      this.die(false);
      return { applied: true, damage: r.damage, killed: true };
    }
    this.poise = 0;
    this.staggerNow(false);
    return { applied: true, damage: r.damage, killed: false, staggered: true };
  }
  private staggerNow(buckle: boolean): void {
    this.abortAttack();
    this.action = 'stagger';
    this.plant();
    this.actionT = 0;
    this.buckled = buckle;
    this.lightHits = [];
    this.deflects = [];
    this.clearRiposte();
  }
  /** HEAVY-GUARD: metres stepped toward the target in this riposte's tell. */
  private riposteStepped = 0;
  /**
   * HEAVY-GUARD: the riposte's STEP-IN during its tell — up to HEAVY_GUARD.riposte.stepIn toward the target at an even
   * pace over the tell, planted before the active frames; stopped by solids, drops / hazards / fire (the lunge's own
   * checks) and at body contact. Kinematic (his velocity stays rooted); the step's velocity is published (lungeVel).
   */
  private riposteStep(ctx: SimContext, p: Actor | null): void {
    const dt = ctx.dt;
    const R2 = HEAVY_GUARD.riposte;
    this.lungeVel = { x: 0, z: 0 };
    const left = R2.stepIn - this.riposteStepped;
    if (!p || left <= 1e-6) return;
    const dx = p.pos.x - this.pos.x;
    const dz = p.pos.z - this.pos.z;
    const d = Math.hypot(dx, dz);
    const contact = R + BODY_SIZE.player.radius + 0.05;
    const want = Math.min((R2.stepIn / R2.telegraph) * dt, left, Math.max(0, d - contact));
    if (want <= 1e-6 || d < 1e-6) return;
    const f = { x: dx / d, z: dz / d };
    const next = { x: this.pos.x + f.x * want, y: this.pos.y, z: this.pos.z + f.z * want };
    if (!this.lungeOk(ctx, this.pos, next) || this.fireInto(ctx, this.pos, next)) {
      // (fix pass 5: the riposte's step-in is a step of his will: never into fire, as every step)
      this.riposteStepped = R2.stepIn;
      return;
    }
    const before = { ...this.pos };
    const body: Body = { pos: this.pos, vel: { x: (f.x * want) / dt, y: 0, z: (f.z * want) / dt }, radius: R, height: H };
    const c = ctx.physics.moveAndCollide(body, dt, { wasGrounded: this.grounded, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
    this.grounded = c.grounded;
    if (this.enteredHazard(ctx, before)) {
      this.pos.x = before.x;
      this.pos.y = before.y;
      this.pos.z = before.z;
      this.riposteStepped = R2.stepIn;
      return;
    }
    const moved = distXZ(before, this.pos);
    this.riposteStepped += moved;
    if (c.walls.length || moved < want * 0.5) this.riposteStepped = R2.stepIn;
    this.lungeVel = { x: (this.pos.x - before.x) / dt, z: (this.pos.z - before.z) / dt };
  }
  /** HEAVY v2: metres stepped into the current sweep / cleave (its tell's last stepWindow s). */
  private swingStepped = 0;
  /**
   * HEAVY v2: the STEP INTO THE SWING — the sweep 0.65 m, the cleave 0.80 m, evenly over the tell's LAST stepWindow s,
   * along his facing as it is on each tick (it tracks the target only at his wind-up turn rate), planted by the first
   * active tick. Stopped by solids, drops, hazards and fire (the lunge's own checks) and at his target's body + 0.1 m:
   * it never shoves. Kinematic; its velocity is published (lungeVel).
   */
  private swingStep(ctx: SimContext, p: Actor | null, a: AttackDef): void {
    const dt = ctx.dt;
    this.lungeVel = { x: 0, z: 0 };
    const total = a.id === 'sweep' ? HEAVY_V2.sweep.step : HEAVY_V2.cleave.step;
    const left = total - this.swingStepped;
    if (left <= 1e-6 || this.actionT < a.telegraph - HEAVY_V2.stepWindow - 1e-9) return;
    const f = forwardFromYaw(this.yaw);
    let want = Math.min((total / HEAVY_V2.stepWindow) * dt, left);
    if (p && p.alive()) {
      // never into his target: stop at its body + 0.1 m along the step's line
      const pb = p.bounds();
      const pr = (pb.max.x - pb.min.x) / 2;
      const ahead = (p.pos.x - this.pos.x) * f.x + (p.pos.z - this.pos.z) * f.z;
      const lateral = Math.abs((p.pos.x - this.pos.x) * f.z - (p.pos.z - this.pos.z) * f.x);
      if (ahead > 0 && lateral < R + pr + 0.1) want = Math.min(want, Math.max(0, ahead - Math.sqrt(Math.max(0, (R + pr + 0.1) ** 2 - lateral ** 2))));
    }
    if (want <= 1e-6) {
      if (p) this.swingStepped = total; // at his body: planted
      return;
    }
    const next = { x: this.pos.x + f.x * want, y: this.pos.y, z: this.pos.z + f.z * want };
    if (!this.footOk(ctx, this.pos, next)) {
      this.swingStepped = total;
      return;
    }
    const before = { ...this.pos };
    const body: Body = { pos: this.pos, vel: { x: (f.x * want) / dt, y: 0, z: (f.z * want) / dt }, radius: R, height: H };
    const c = ctx.physics.moveAndCollide(body, dt, { wasGrounded: this.grounded, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
    this.grounded = c.grounded;
    if (this.enteredHazard(ctx, before)) {
      this.pos.x = before.x;
      this.pos.y = before.y;
      this.pos.z = before.z;
      this.swingStepped = total;
      return;
    }
    const moved = distXZ(before, this.pos);
    this.swingStepped += moved;
    if (c.walls.length || moved < want * 0.5) this.swingStepped = total;
    this.lungeVel = { x: (this.pos.x - before.x) / dt, z: (this.pos.z - before.z) / dt };
  }
  /** HEAVY v2: this step's moveTo is the engaged approach (the lighter v2 pace); reset by every moveTo. */
  private fightPace = false;
  /**
   * HEAVY v2 fix pass — THE ONE VETO FOR ALL HIS FOOTWORK (the closing step, the pivot's step, the steps into a swing),
   * on selection and on every tick of advancement: the step's end stays inside his ORDINARY leash (only the thrust's
   * lunge has the extra allowance), never into fire his body is not already in, a hazard / kill volume / deep water (the
   * centre-support rule), nor through a body; a ward is a solid (his collision stops him at it).
   */
  private footOk(ctx: SimContext, from: Vec3, next: Vec3): boolean {
    if (!this.boundOk(ctx, from, next)) return false;
    // fire: never into it; standing in it, only a step that ends clear of it or nearer its edge (a way out) — never deeper
    if (this.fireInto(ctx, from, next)) return false;
    return this.lungeOk(ctx, from, next, true, 0);
  }
  /**
   * THE BOUND every move of his own will obeys (footwork, swing steps, the detour round a fire): the step's end inside
   * his ordinary 14 m leash (curLeash — not the approach's goal clamp + engage distance, not the thrust's
   * allowance), or at least no farther out than he stands; an escort without a melee token also keeps its band about
   * the player (holdMin … holdMax), or at least does not leave it further.
   */
  private boundOk(ctx: SimContext, from: Vec3, next: Vec3): boolean {
    if (!this.leashOk(from, next)) return false;
    const p = ctx.player;
    if (this.escortBoss && p && p.alive() && !this.squad?.melee.has(this.id)) {
      const E = HEAVY.escort;
      const a = distXZ(from, p.pos);
      const b = distXZ(next, p.pos);
      if (b < E.holdMin - 0.05 && b < a) return false;
      if (b > E.holdMax + 0.05 && b > a) return false;
    }
    return true;
  }
  /** boundOk's first half: his leash, or in a battle its ground. */
  private leashOk(from: Vec3, next: Vec3): boolean {
    if (this.held) return onGround(this.held, next.x, next.z) || !onGround(this.held, from.x, from.z);
    const dn = distXZ(next, this.post);
    return !(dn > this.curLeash(this.now) + 1e-9 && dn > distXZ(from, this.post) - 1e-9);
  }
  /** His leash now, m: his own, or the stretched one while a blow from beyond it is fresh. (In a battle its ground takes its place.) */
  private curLeash(now: number): number {
    return this.held ? HEAVY.guardLeash : this.leashStretch.leash(now, HEAVY.guardLeash);
  }
  /**
   * WHERE THE STRETCHED LEASH NEVER TAKES HIM (asked by `supported`, so by every step, push and lunge): out of his guardBox; and, beyond
   * his own leash, onto another battle's ground or nearer to the post of another group that lives. Gates and seals are solids, and stop him as ever.
   */
  private stretchBars(ctx: SimContext, from: Vec3, x: number, z: number): boolean {
    if (this.held || !this.leashStretch.stretched(ctx.time)) return false;
    if (this.guardBox) {
      const b = this.guardBox;
      const out = (px: number, pz: number) => Math.hypot(px - clamp(px, b.min.x, b.max.x), pz - clamp(pz, b.min.z, b.max.z));
      const gap = out(x, z);
      if (gap > 0 && gap > out(from.x, from.z)) return true;
    }
    const next = { x, y: from.y, z };
    if (distXZ(next, this.post) <= HEAVY.guardLeash) return false;
    if (wrongSide(ctx.physics, this, x, z) && !wrongSide(ctx.physics, this, from.x, from.z)) return true;
    this.otherGroups ??= ctx.level.spawns.enemies.filter((e) => e.groupId !== this.groupId).map((e) => ({ groupId: e.groupId, pos: e.pos }));
    for (const g of this.otherGroups) {
      const d = distXZ(next, g.pos);
      if (d < STRETCH_OTHER_POSTS && d < distXZ(from, g.pos) && ctx.actors.some((a) => a.faction === 'enemy' && (a as { groupId?: number }).groupId === g.groupId && a.alive())) return true;
    }
    return false;
  }
  /** A move from `from` to `next` that goes INTO player-burning fire: into a patch he is not in, or deeper into one he is in. */
  private fireInto(ctx: SimContext, from: Vec3, next: Vec3): boolean {
    const to = { x: next.x, y: from.y, z: next.z };
    if (!this.burnsPlayerSide(ctx, to)) return false;
    return !this.burnsPlayerSide(ctx, from) || this.fireDepth(ctx, to) >= this.fireDepth(ctx, from) - 1e-6;
  }
  /** The player-burning patch `q` stands deepest in (id, centre, radius), or null. */
  private patchAt(ctx: SimContext, q: Vec3): { id: number; x: number; z: number; r: number } | null {
    let best: { id: number; x: number; z: number; r: number } | null = null;
    let deep = 0;
    for (const z of fireField(ctx.physics).views())
      if (z.faction !== 'player') {
        const d = z.radius - distXZ(q, z.pos);
        if (d > deep) {
          deep = d;
          best = { id: z.id, x: z.pos.x, z: z.pos.z, r: z.radius };
        }
      }
    return best;
  }
  /** How deep `q` stands inside the player-burning fire: the largest (radius − distance) over the patches covering it. */
  private fireDepth(ctx: SimContext, q: Vec3): number {
    let d = 0;
    for (const z of fireField(ctx.physics).views()) if (z.faction !== 'player') d = Math.max(d, z.radius - distXZ(q, z.pos));
    return d;
  }
  /** HEAVY v2: the sweep's last tested bearing (deg), for the progressive sector. */
  private sweepPrevDeg: number | null = null;

  // ---------------------------------------------------------------- HEAVY v2 footwork (pivot, closing step)
  /** The footwork in progress (CharacterView.footwork 'pivot' | 'stepIn'). */
  private fw: { kind: 'pivot' | 'stepIn'; t: number; dur: number; dir: { x: number; z: number }; speed: number; moved: number; dist: number } | null = null;
  private pivotCd = 0;
  private stepInCd = 0;
  private rollEndAt = -Infinity;
  private wasRolling = false;
  /** Is the player mid-roll, or within rollLag s of one? (the roll breaks his read) */
  private readBroken(ctx: SimContext): boolean {
    return ctx.time - this.rollEndAt <= HEAVY_V2.rollLag + 1e-9 || this.wasRolling;
  }
  /** Track the player's roll (a dodge) once a step. */
  private watchRoll(ctx: SimContext): void {
    const p = ctx.player;
    const rolling = !!p && p.alive() && (p.view() as { anim?: string }).anim === 'dodge';
    if (this.wasRolling && !rolling) this.rollEndAt = ctx.time;
    this.wasRolling = rolling;
  }
  /** Start / advance footwork in neutral. True while a footwork owns this step (no attack starts during it). */
  /**
   * HEAVY v2 fix pass: cancel the footwork in progress (perception lost, a veto, an action): its movement stops, a
   * closing step's melee token goes back (the cut it was for will not come), and on a lost target he turns toward the
   * last-known point at his neutral rate.
   */
  private cancelFootwork(lostTarget: boolean): void {
    const fw = this.fw;
    if (!fw) return;
    this.fw = null;
    this.wish = { x: 0, z: 0 };
    // a cancelled or vetoed footwork OWNS THAT TICK: he stops, and nothing else moves him until his next think
    this.vel.x = 0;
    this.vel.z = 0;
    this.fwHalt = true;
    if (fw.kind === 'stepIn') this.releaseMelee();
    if (lostTarget && this.lastKnown) this.wantYaw = yawToward(this.pos, this.lastKnown);
  }
  /** HEAVY v2 fix pass: a footwork was cancelled this step — it owns the tick (no other behaviour moves him). */
  private fwHalt = false;
  /** HEAVY v2 fix pass: PERCEPTION IS CHECKED EVERY TICK OF EVERY FOOTWORK (called each step before he acts). */
  private footworkPerception(): void {
    if (this.fw && !this.seen && !this.heard) this.cancelFootwork(true);
  }
  private footwork(ctx: SimContext, p: Actor, dxz: number, off: number, pick: HeavyAttack | null): boolean {
    const dt = ctx.dt;
    // HE PIVOTS / CLOSES ONLY ON WHAT HE PERCEIVES THIS STEP — every tick, a footwork in progress too: a player he
    // neither sees nor hears (gone into Phase or a thicket, or within the lose-sight grace) cancels it, and he turns
    // toward the last-known point at his neutral rate
    if (!this.seen && !this.heard) {
      if (!this.fw) return false;
      this.cancelFootwork(true);
      return true; // (the cancelled footwork owns this tick)
    }
    if (this.fw) {
      const fw = this.fw;
      fw.t += dt;
      const left = fw.dist - fw.moved;
      // the closing step stops at his target's body + 0.1 m
      let speed = fw.speed;
      if (fw.kind === 'stepIn') {
        const pb = p.bounds();
        const pr = (pb.max.x - pb.min.x) / 2;
        if (dxz - R - pr - 0.1 <= speed * dt) speed = 0;
      }
      if (fw.t >= fw.dur - 1e-9 || left <= 1e-6 || speed <= 0) {
        // done (a closing step keeps its token for the cut that follows)
        this.fw = null;
        this.wish = { x: 0, z: 0 };
        return false;
      }
      // the common veto on every tick of advancement
      const next = { x: this.pos.x + fw.dir.x * speed * dt, y: this.pos.y, z: this.pos.z + fw.dir.z * speed * dt };
      if (!this.footOk(ctx, this.pos, next)) {
        this.cancelFootwork(false);
        return true; // (the vetoed footwork owns this tick: he stops)
      }
      this.wish = { x: fw.dir.x * speed, z: fw.dir.z * speed };
      fw.moved += Math.hypot(this.vel.x, this.vel.z) * dt;
      return true;
    }
    if (this.readBroken(ctx) || this.topExit) return false; // (no footwork starts while he slides off a trunk top)
    const P = HEAVY_V2.pivot;
    if (this.pivotCd <= 0 && off > P.offDeg && dxz <= P.within) {
      // a crossover step WITH the player's circling (along his tangent, the way he is going — so his bearing changes
      // more slowly), turning hard to bring him back in front; a player standing still: the step goes toward his side
      const toP = { x: p.pos.x - this.pos.x, z: p.pos.z - this.pos.z };
      const tl = Math.hypot(toP.x, toP.z) || 1;
      const tan = { x: -toP.z / tl, z: toP.x / tl }; // one perpendicular of the line to him
      const pv = p.view().vel;
      const along = pv.x * tan.x + pv.z * tan.z;
      let dir = along >= 0 ? tan : { x: -tan.x, z: -tan.z };
      if (Math.abs(along) < 0.5) {
        const side = angleDiff(this.yaw, yawToward(this.pos, p.pos)) >= 0 ? 1 : -1;
        const f = forwardFromYaw(this.yaw);
        const r = { x: f.z * side, z: -f.x * side };
        dir = r.x * toP.x + r.z * toP.z >= 0 ? r : { x: -r.x, z: -r.z };
      }
      // the common veto on selection: the step's first tick and its end
      const sp = P.dist / P.time;
      if (!this.footOk(ctx, this.pos, { x: this.pos.x + dir.x * sp * dt, y: this.pos.y, z: this.pos.z + dir.z * sp * dt })) return false;
      if (!this.footOk(ctx, this.pos, { x: this.pos.x + dir.x * P.dist, y: this.pos.y, z: this.pos.z + dir.z * P.dist })) return false;
      this.fw = { kind: 'pivot', t: 0, dur: P.time, dir, speed: P.dist / P.time, moved: 0, dist: P.dist };
      this.pivotCd = P.cooldown;
      this.wish = { x: dir.x * (P.dist / P.time), z: dir.z * (P.dist / P.time) };
      return true;
    }
    const S = HEAVY_V2.stepIn;
    // the closing step obeys what his approach obeys: it TAKES a squad melee token (held through the step and the cut
    // that follows; released on cancel), the common veto; never for a boss's guard (its movement is the escort's / the
    // post's), whose footwork is the pivot only
    if (!pick && this.groupBossId === null && this.squad && this.stepInCd <= 0 && off <= S.frontDeg && dxz >= S.min && dxz <= S.max) {
      const l = Math.max(1e-6, dxz);
      const dir = { x: (p.pos.x - this.pos.x) / l, z: (p.pos.z - this.pos.z) / l };
      const end = { x: this.pos.x + dir.x * S.dist, y: this.pos.y, z: this.pos.z + dir.z * S.dist };
      const sp = S.dist / S.time;
      if (!this.footOk(ctx, this.pos, { x: this.pos.x + dir.x * sp * dt, y: this.pos.y, z: this.pos.z + dir.z * sp * dt })) return false;
      if (!this.footOk(ctx, this.pos, end)) return false;
      const held = this.squad.melee.has(this.id);
      if (!held && !this.squad.requestMelee(this.id)) return false;
      this.fw = { kind: 'stepIn', t: 0, dur: S.time, dir, speed: S.dist / S.time, moved: 0, dist: S.dist };
      this.stepInCd = S.cooldown;
      this.wish = { x: dir.x * (S.dist / S.time), z: dir.z * (S.dist / S.time) };
      return true;
    }
    return false;
  }

  /** HEAVY-GUARD: times of his recent deflects (the riposte's count). */
  private deflects: number[] = [];
  /** HEAVY-GUARD fix pass: the riposte's count AND its queue go together — every reset, stand-down, resume, leash,
   *  walk home, guard break and the riposte's own start clears both (a deflect never carries across them). */
  private clearRiposte(): void {
    this.shoveUntil = -Infinity;
    this.deflects = [];
  }

  private die(silent: boolean): void {
    this.clearFireDetour(); // (fix pass 6: death empties it directly)
    this.clearClimb();
    this.abortAttack();
    this.releaseMelee();
    this.endAction(); // a lethal hit mid-strike (or mid-stagger): the body stops; nothing carries on
    if (this.leap?.phase === 'flight') this.vel.y = 0; // (struck dead in the air: he drops from where he is)
    this.dropLeap();
    this.vel.x = 0;
    this.vel.z = 0;
    this.dead = true;
    this.gallery?.forget(this.id, this.now);
    this.assassinated = silent;
    this.shoutIn = null;
    this.clearRiposte();
    this.evadeTo = null;
    this.unlisten?.();
    this.unlisten = null;
    this.unlistenDrop?.();
    this.unlistenDrop = null;
    for (const u of this.unlistenBoss) u(); // (B-RESUME.2) a dead guard keeps no bus handler for the rest of the run
    this.unlistenBoss = [];
    this.hitFilter = null; // (job 3.7a) a dead guard keeps no boss callback
  }

  /**
   * (B-RESUME.2 C) The game is about to REMOVE this living heavy (an unbeaten boss's group re-spawned on a resume, or a
   * road group reset): any wind-up or strike is aborted (no hit is delivered), its token, ring slot, slash reservation
   * and intervals released, its listeners and hit filter dropped. After this nothing of the instance affects the sim.
   * On a dead heavy: a no-op (it holds nothing).
   */
  /** (B-RESUME.4) its ACTUAL death (a corpse) — not a bodyless moment: a corpse no longer owns its id */
  idDead(): boolean {
    return this.dead;
  }
  /** (B-RESUME.3) the id claim, made before ANY handler, squad join, engagement or hit of this instance */
  private claimId(ctx: SimContext): boolean {
    if (this.inert) return false;
    if (!this.idClaimed) {
      this.idClaimed = true;
      if (!claimLiveId(ctx, this, 'heavy')) return false;
    }
    return true;
  }

  retire(ctx: SimContext): void {
    if (this.retired) return;
    this.retired = true;
    this.entrance = null;
    this.dropLeap();
    if (this.inert) return; // an inert duplicate holds nothing — and must never release the original's claims
    if (!this.dead) {
      this.abortAttack();
      this.releaseMelee();
      this.endAction();
      if (this.squad) {
        this.squad.release(this.id);
        this.squad.cancelSlash(this.id);
        this.squad.releaseIntervalsOf(this.id);
      }
    }
    if (this.squad && this.squad.members.get(this.id) === (this as unknown)) {
      this.squad.turn?.drop(this.id, ctx.time);
      this.gallery?.forget(this.id, ctx.time);
      this.squad.members.delete(this.id);
    }
    this.unlisten?.();
    this.unlisten = null;
    this.unlistenDrop?.();
    this.unlistenDrop = null;
    for (const u of this.unlistenBoss) u();
    this.unlistenBoss = [];
    this.hitFilter = null;
  }

  // ---------------------------------------------------------------- update
  update(ctx: SimContext): void {
    if (this.drills) this.drillTime = ctx.time;
    if (this.entrance) return this.runEntrance(ctx, this.entrance);
    const post = this.independentPost(ctx);
    if (this.retired || this.inert || (!post && !this.bound(ctx))) return this.step(ctx);
    const from = { ...this.pos };
    this.held = post ?? heldGround(ctx.physics, this);
    if (!arrivedInAct(ctx.physics, this)) this.arenaFoot = null;
    else if (this.grounded && this.inPlay(ctx, from)) this.arenaFoot = from;
    this.keeps = !this.dead && standsBy(ctx.physics, this);
    if (KNIGHTS_HALL.SECOND_ENTRY && this.id === KNIGHTS_HALL.second && !this.dead && !this.keeps &&
        this.aware === 'alert' && battleOf(ctx.level, this.groupId)?.room) {
      this.hallAlarm ??= ctx.time;
      const first = this.squad?.members.get(KNIGHTS_HALL.first);
      this.hallWaiting = ctx.time - this.hallAlarm < KNIGHTS_HALL.seconds - 1e-9 && first instanceof HeavyActor &&
        first.alive() && first.maxHp() - first.hp() < KNIGHTS_HALL.lostHp;
      this.keeps = this.hallWaiting;
    }
    if (this.gallery && !this.dead && !this.keeps && !this.galleryEntered && this.squad?.turn && this.aware === 'alert' && ctx.player?.alive()) {
      this.gallerySince ??= ctx.time;
      if (this.gallery.ready(ctx, this.id, ctx.time - this.gallerySince, SECOND_ENTRY)) {
        if (this.enter(ctx, this.pos, this.gallery.flank(this.post)) > 0) {
          this.galleryEntered = true;
          return;
        }
      } else this.keeps = true;
    }
    if (this.keeps) {
      this.fresh = true;
      this.keptAt = ctx.time;
      this.sightStep = null;
      this.sightRetry = -Infinity;
    }
    const tower = battleOf(ctx.level, this.groupId)?.towerHold;
    if (tower?.id === this.id) this.watchTower(ctx, tower);
    this.askPlace(ctx);
    this.step(ctx);
    // (the edge stops whatever moved him, as a wall does; a lunge it stops is over, and he plants for its cut)
    if (keepOnSide(ctx, this.steer.closed, from, this, R, H) && this.action === 'active' && this.lungeTime > 0) this.lungeStopped = true;
    // An independent guard has no turn runner. The camera may hit rock partway through a tell.
    if (post) this.signHidden = this.action === 'windup' && !this.shown(ctx, this.pos);
    this.settleTurn(ctx);
  }

  /** The battle runner must not reserve the keeper's place for a spectator. */
  holdsOff(): boolean {
    return this.towerWatching || this.hallWaiting;
  }

  private resetTower(): void {
    this.towerBelow = 0;
    this.towerReleased = this.towerWatching = false;
  }

  /** Check the same footprint that collision grounds, against the actual drum at the leap mark.
   * The boxes overlap lower floors at the corners; a foothold, a hang and a jump aren't a stand. */
  private onPlatform(ctx: SimContext, p: Actor, box: Box3): boolean {
    const feet = p.pos;
    if (feet.y < box.min.y || feet.y > box.max.y || !onGround([box], feet.x, feet.z, BODY_SIZE.player.radius)) return false;
    for (const { high } of this.leaps(ctx)) {
      if (Math.abs(high.y - feet.y) > 0.05 || !onGround([box], high.x, high.z)) continue;
      const floor = ctx.physics.groundHeight(high.x, high.z, high.y + 0.05);
      if (floor.solid && Math.abs(floor.y - feet.y) <= 0.05 && solidOverlaps(floor.solid,
        bodyBox({ pos: { ...feet, y: feet.y - 0.06 }, radius: BODY_SIZE.player.radius, height: 0.06 }))) return true;
    }
    return false;
  }

  private watchTower(ctx: SimContext, tower: NonNullable<Battle['towerHold']>): void {
    const p = ctx.player;
    if (p && !p.alive()) return this.resetTower();
    this.towerWatching = false;
    if (!p || this.dead || this.keeps || !this.held || this.towerReleased) return;
    if (this.aware === 'unaware' || this.aware === 'suspicious') return; // still behind the door
    const grounded = p.view().grounded;
    const top = grounded && this.onPlatform(ctx, p, tower.top);
    const terrace = grounded && this.onPlatform(ctx, p, tower.terrace);
    // Only planted feet pause the clock: jumps and hanging by the rim count as time off both platforms.
    if (!top && !terrace) this.towerBelow += ctx.dt;
    this.towerReleased = top || this.towerBelow >= tower.belowSec - 1e-9;
    this.towerWatching = !this.towerReleased && !terrace;
    // A committed cut keeps its warning and turn through the last active frame.
    if (this.towerWatching && this.action !== 'windup' && this.action !== 'active') this.squad?.turn?.drop(this.id, ctx.time);
  }

  /** Only a standalone post (the cave) turns its box into held ground. For a battle member,
   * heldGround may deliberately return null: keep his own leash, not a new battle edge. */
  private independentPost(ctx: SimContext): readonly Box3[] | null {
    return this.postGround && !battleOf(ctx.level, this.groupId) ? this.postGround : null;
  }

  /** Do the battles' rules bind him? A MEMBER of any battle, also of one without a ground (it has the turn, standing by and its sleep), and one
   *  whose class has its part. Anyone else is the ordinary enemy he always was, beside another group's edge too. */
  private bound(ctx: SimContext): boolean {
    return !!ctx.level.battles && (!!battleOf(ctx.level, this.groupId) || keepsToEdge(ctx.physics, this));
  }
  /** Does an edge that binds him lie between him and the player, or does his battle sleep? */
  private edge(ctx: SimContext, him: Actor | null): boolean {
    return this.bound(ctx) && edgeBetween(ctx, this, him);
  }

  // ---------------------------------------------------------------- in a battle: the shared turn (shared/turn.ts), its ground, standing by
  /** One warning at a time: may his begin now? The last check before one. `owed`: it answers the player's blows. */
  private myTurn(ctx: SimContext, warning: number, owed: boolean, p: Actor): boolean {
    const t = this.squad?.turn;
    // Even a queued pommel answer waits for his place and a visible warning.
    if (this.gallery && (!t || !this.galleryEntered || !this.mayClose || !this.gallery.target(p.pos, this.pos) || !this.shown(ctx, this.pos))) return false;
    if (!t) return true;
    // (the Mechanics Lead: one who stood by begins nothing for half a second, and his first warning shows his whole figure)
    if (this.fresh) {
      if (ctx.time - this.keptAt < HEAVY_AI.joinHold - 1e-9) return false;
      if (!this.shown(ctx, this.pos)) {
        // Don't queue an invisible warning. Only the tower knight moves to
        // clear the obstruction, and only if he may press in this battle.
        if (this.action === 'none' && this.mayClose && this.leaps(ctx).length && !this.sightStep && ctx.time >= this.sightRetry) {
          this.sightStep = this.visibleStrike(ctx, p);
          this.sightRetry = ctx.time + 0.25;
        }
        return false;
      }
    }
    return t.ask(this.id, ctx.time, owed, warning);
  }
  /** THE ONE PLACE WHERE HIS TURN ENDS, at the end of each of his steps, whatever ended the attack (its last active tick, a stagger, his
   *  death, the player's): he no longer winds up or strikes. (Only `retire` has no such step: it drops the turn itself.) */
  private settleTurn(ctx: SimContext): void {
    const t = this.squad?.turn;
    if (!t || !t.mine(this.id) || (!this.dead && (this.action === 'windup' || this.action === 'active'))) return;
    if (this.squad!.members.get(this.id) === (this as unknown)) {
      t.end(this.id, ctx.time); // a corpse never ends the turn of a fresh one
      this.gallery?.spent(this.id, ctx.time);
    }
  }
  /** At most so many press the player on foot: may he? Alert he always wants to, so he asks every step. */
  private askPlace(ctx: SimContext): void {
    const t = this.squad?.turn, p = ctx.player;
    this.mayClose = !this.gallery;
    if (!t || this.dead || this.keeps || this.towerWatching || !p || !p.alive() || this.aware !== 'alert' || this.respect.state() !== 'none') return; // (backing away from a Berserk he wants no place)
    if (this.gallery) {
      this.mayClose = this.galleryEntered && this.gallery.target(p.pos, this.pos) && !t.heldBack(this.id, ctx.time)
        && this.gallery.press(ctx, this.id, distXZ(this.pos, p.pos));
    } else this.mayClose = t.mayPress(this.id, ctx.time, distXZ(this.pos, p.pos));
  }
  /** m from the player outside which he holds off without a place; 0: he has one, or there is no such limit. */
  private offAt(ctx: SimContext): number {
    const near = this.mayClose ? undefined : this.squad?.turn?.limit(ctx.time)?.within;
    return near === undefined ? 0 : near + TURN.clear;
  }
  /** No place near the player: he backs out of the limit, or waits outside it, guard up and his eyes on him. Has he no way back and the
   *  player has come up to him, he answers with a close cut (it is owed). */
  private holdOff(ctx: SimContext, p: Actor, dxz: number, off: number, want: number): void {
    this.cancelFootwork(false);
    this.releaseMelee();
    const out = this.offAt(ctx);
    let r: SteerResult = 'arrived';
    if (dxz < out) {
      const l = dxz || 1, far = out + 1.5;
      r = this.moveTo(ctx, this.leashed({ x: p.pos.x + ((this.pos.x - p.pos.x) / l) * far, y: this.pos.y, z: p.pos.z + ((this.pos.z - p.pos.z) / l) * far }), 0.5);
    } else if (out > 0 && dxz > out + 3) {
      this.fightPace = true;
      this.moveTo(ctx, this.leashed(p.pos), out + 1.5);
    }
    this.wantYaw = want;
    if (r === 'moving' || dxz > HEAVY_AI.closeRange + 0.4 || this.cooldown > 0 || !this.grounded) return;
    const pick = this.choose(ctx, p, dxz, off);
    if (pick) this.startAttack(ctx, pick, p, true);
  }
  private inPlay(ctx: SimContext, q: Vec3): boolean {
    return (!this.gallery || this.gallery.inside(q.x, q.z)) && inArena(ctx.physics, this, q.x, q.z, q.y);
  }
  /** After displacement retrace the last step, even during a tower watch. */
  private returnToArena(ctx: SimContext): boolean {
    if (this.inPlay(ctx, this.pos)) return false;
    this.cancelFootwork(false);
    this.clearClimb();
    this.releaseMelee();
    this.evadeTo = null;
    const back = [this.arenaFoot, this.stand, this.post, this.lastKnown].find(q => q && this.inPlay(ctx, q))
      ?? nearestInArena(ctx.physics, this, this.pos);
    if (back) this.moveTo(ctx, back, 0);
    return true;
  }
  /** Is he on the wrong side of his own unwon battle's edge (set or pushed there)? Then its ground, else null. */
  private strayed(ctx: SimContext): readonly Box3[] | null {
    if (!wrongSide(ctx.physics, this, this.pos.x, this.pos.z)) return null;
    return battleOf(ctx.level, this.groupId)?.ground ?? null; // (none: he stands on another's)
  }
  /** Off his ground all the same: straight back in before anything else, and nothing begun on the way (startAttack refuses it). */
  private comeIn(ctx: SimContext): boolean {
    const ground = this.aware === 'unaware' ? null : this.strayed(ctx); // (unaware he walks to his post, which lies on it)
    if (!ground) return false;
    this.cancelFootwork(false);
    this.releaseMelee();
    this.fightPace = true;
    this.moveTo(ctx, this.inside(ground, this.pos), 0.1);
    return true;
  }
  /** The point of this ground nearest to `p`, a little inside its edge. */
  private inside(ground: readonly Box3[], p: Vec3): Vec3 {
    let best = p, d = Infinity;
    for (const b of ground) {
      const mx = Math.min(0.3, (b.max.x - b.min.x) / 2), mz = Math.min(0.3, (b.max.z - b.min.z) / 2);
      const q = { x: clamp(p.x, b.min.x + mx, b.max.x - mx), y: p.y, z: clamp(p.z, b.min.z + mz, b.max.z - mz) };
      if (distXZ(q, p) < d) [best, d] = [q, distXZ(q, p)];
    }
    return best;
  }
  /** While he stands by: at his post, facing the player, guard up (neutral: his front is closed); he starts and answers nothing. The blow
   *  that wakes him is turned by the shared code (turnsStandingBy), so receiveHit never sees it. */
  private keepPost(ctx: SimContext, p: Actor): void {
    const known = !this.edge(ctx, p);
    if (this.aware !== 'alert') this.becomeAlert(ctx, 'group', known ? p.pos : null);
    if (known) this.know(p.pos, ctx.time);
    this.sinceSeen = this.flourish = this.leashOut = 0; // (he does not give him up by his own clock)
    this.cancelFootwork(false);
    this.clearRiposte();
    this.clearClimb();
    this.evadeTo = null;
    this.squad?.release(this.id);
    const place = this.stand ?? this.post;
    if (this.towerWatching) {
      // Stay on the platform we reached, not on a route back to the entrance or after a stale sighting.
      this.forgetLeap();
      this.sightStep = null;
      this.plant();
    } else if (distXZ(this.pos, place) > 0.4) this.moveTo(ctx, place, 0.3);
    if (this.lastKnown) this.wantYaw = yawToward(this.pos, this.lastKnown);
  }

  // ---------------------------------------------------------------- HIS ENTRANCE (a battle's keeper): a picture and no fight
  /** He walks out of his door from `from` to `to`, or as far as he stays HEAVY_ENTRANCE.clear from the player, and raises his guard: harmless
   *  and unharmed. Returns how long it takes (s); 0: he is dead or gone, and nothing begins. */
  enter(ctx: SimContext, from: Vec3, to: Vec3): number {
    if (this.retired || this.dead || !this.claimId(ctx)) return 0;
    const E = HEAVY_ENTRANCE;
    this.now = ctx.time;
    this.dropAll(ctx);
    this.waiting = false;
    this.placed = true;
    this.setDown(ctx, from);
    const legs = this.entryLegs(ctx, to);
    if (legs.length) return this.beginClimbIn(ctx, legs, to);
    if (distXZ(this.pos, to) > 1e-3) this.yaw = yawToward(this.pos, to);
    this.wantYaw = this.yaw;
    const end = this.entryStop(ctx, to), way = distXZ(this.pos, end);
    const walk = way > 1e-3 ? Math.min(way / E.speed, E.walkMax) : 0;
    this.entrance = { legs, legT: 0, t: 0, walk, speed: walk > 0 ? way / walk : 0, end, up: walk === 0 };
    this.flourish = walk === 0 ? E.raise : 0;
    this.setAwareness(ctx, 'alert', 'group');
    this.meetPlayer(ctx);
    this.updateAnim(0);
    return walk + E.raise;
  }
  /** The entrance is over in this very step: he stands where it would have left him, guard up. Nothing happens if there is none. */
  skipEnter(ctx: SimContext): void {
    const e = this.entrance;
    if (!e) return;
    this.now = ctx.time;
    if (e.legs.length) this.endClimbIn(ctx, e);
    if (!e.up) e.end = this.entryStop(ctx, e.end);
    this.endEntrance(ctx, e);
  }
  /** One step of it, in place of `step`: he perceives, decides and begins nothing. */
  private runEntrance(ctx: SimContext, e: Entrance): void {
    const dt = ctx.dt, total = e.walk + HEAVY_ENTRANCE.raise;
    this.now = ctx.time;
    this.squad?.join(this);
    this.health.tick(dt);
    if (e.legs.length) return this.climbIn(ctx, e);
    e.t += dt;
    this.vel.x = this.vel.z = 0;
    if (!e.up) {
      // (asked again each step: the player may have come nearer)
      const stop = this.entryStop(ctx, e.end), left = distXZ(this.pos, stop);
      if (left > 1e-6) {
        const v = Math.min(e.speed, left / dt), vx = ((stop.x - this.pos.x) / left) * v, vz = ((stop.z - this.pos.z) / left) * v;
        // (never off a drop or into deep water)
        if (this.supported(ctx, this.pos, this.pos.x + vx * dt, this.pos.z + vz * dt)) {
          this.vel.x = vx;
          this.vel.z = vz;
        }
      }
    }
    // (no applySeparation: nobody moves him, and he pushes nobody)
    this.vel.y = applyGravity(this.vel.y, dt);
    const c = ctx.physics.moveAndCollide({ pos: this.pos, vel: this.vel, radius: R, height: H }, dt, { wasGrounded: this.grounded, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
    this.grounded = c.grounded;
    if (!e.up && e.t >= e.walk - 1e-9) {
      e.up = true;
      this.plant();
      if (distXZ(this.pos, e.end) > 0.05) e.end = { ...this.pos }; // (held up on the way: his place is here)
    }
    if (e.up) this.flourish = Math.max(0, total - e.t);
    if (e.t >= total - 1e-9) return this.endEntrance(ctx, e);
    this.updateAnim(dt);
  }
  /** THE WAY UP THE PLATFORMS to a place more than 2 m above him: a walk to each leap's foot, and the leap; none if the leaps do not lead there. */
  private entryLegs(ctx: SimContext, to: Vec3): EntryLeg[] {
    const all = this.battleLeaps(ctx), legs: EntryLeg[] = [];
    let at: Vec3 = { ...this.pos };
    while (all.length && to.y - at.y > 2) {
      let best: BattleLeap | null = null, cost = Infinity;
      for (const l of all) {
        if (Math.abs(l.low.y - at.y) > HEAVY_LEAP.endTol || l.high.y - at.y < 0.5 || l.high.y > to.y + HEAVY_LEAP.endTol) continue;
        const c = distXZ(at, l.low) + distXZ(l.high, to);
        if (c < cost) [best, cost] = [l, c];
      }
      if (!best) return [];
      const way = distXZ(at, best.low);
      if (way > 0.05) {
        const E = HEAVY_ENTRANCE, secs = legs.length ? Math.max(E.run, way / E.runSpeedMax) : way / E.speed;
        legs.push({ leap: false, from: at, to: { ...best.low }, secs });
      }
      legs.push({ leap: true, from: { ...best.low }, to: { ...best.high }, secs: HEAVY_ENTRANCE.flight });
      at = { ...best.high };
    }
    return legs;
  }
  /** He begins at the foot of the platforms; from the last one it is the walk and the guard of every entrance. */
  private beginClimbIn(ctx: SimContext, legs: EntryLeg[], to: Vec3): number {
    const E = HEAVY_ENTRANCE, way = distXZ(legs[legs.length - 1].to, to);
    const walk = way > 1e-3 ? Math.min(way / E.speed, E.walkMax) : 0;
    this.entrance = { legs, legT: 0, t: 0, walk, speed: walk > 0 ? way / walk : 0, end: { ...to }, up: walk === 0 };
    this.yaw = this.wantYaw = yawToward(this.pos, legs[0].to);
    this.setAwareness(ctx, 'alert', 'group');
    this.meetPlayer(ctx);
    this.updateAnim(0);
    return legs.reduce((t, l) => t + l.secs, 0) + walk + E.raise;
  }
  /** One step of the way up: nobody moves him, and he strikes nobody. */
  private climbIn(ctx: SimContext, e: Entrance): void {
    const dt = ctx.dt, l = e.legs[0], remaining = l.secs - e.legT;
    e.legT += dt;
    // When his post IS the last landing, turn in the air to face the player instead of snapping round as his guard comes up.
    if (e.up && e.legs.length === 1 && ctx.player) {
      this.wantYaw = yawToward(l.to, ctx.player.pos);
      this.yaw = wrapAngle(this.yaw + angleDiff(this.yaw, this.wantYaw) * (dt / Math.max(dt, remaining)));
    } else {
      this.wantYaw = yawToward(l.from, l.to);
      this.yaw = wrapAngle(this.yaw + clamp(angleDiff(this.yaw, this.wantYaw), -HEAVY_V2.turnRate * dt, HEAVY_V2.turnRate * dt));
    }
    if (l.leap) {
      this.airStep(leapPoint(l.from, l.to, clamp(e.legT / l.secs, 0, 1), 0), dt);
    } else {
      const left = distXZ(this.pos, l.to), v = Math.min(distXZ(l.from, l.to) / l.secs, left / dt);
      this.vel = { x: left > 1e-6 ? ((l.to.x - this.pos.x) / left) * v : 0, y: applyGravity(this.vel.y, dt), z: left > 1e-6 ? ((l.to.z - this.pos.z) / left) * v : 0 };
      const c = ctx.physics.moveAndCollide({ pos: this.pos, vel: this.vel, radius: R, height: H }, dt, { wasGrounded: this.grounded, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
      this.grounded = c.grounded;
    }
    if (e.legT >= l.secs - 1e-9) {
      // (held up on the way, he is at its end all the same: the next leap begins there)
      if (l.leap || distXZ(this.pos, l.to) > 0.05) this.setDown(ctx, l.to);
      this.vel = { x: 0, y: 0, z: 0 };
      e.legs.shift();
      e.legT -= l.secs; // (so that the whole takes the time `enter` gave)
      if (!e.legs.length) this.endClimbIn(ctx, e);
    }
    this.updateAnim(dt);
  }
  /** He is on the last platform (run out or skipped): the walk to his place begins, or his guard comes up. */
  private endClimbIn(ctx: SimContext, e: Entrance): void {
    const last = e.legs[e.legs.length - 1];
    if (last) this.setDown(ctx, last.to);
    e.legs = [];
    this.vel = { x: 0, y: 0, z: 0 };
    if (e.up && ctx.player) this.yaw = yawToward(e.end, ctx.player.pos); // skipped mid-climb: same facing as a watched landing
    else if (distXZ(this.pos, e.end) > 1e-3) this.yaw = yawToward(this.pos, e.end);
    this.wantYaw = this.yaw;
    if (e.up) this.flourish = HEAVY_ENTRANCE.raise;
  }
  /** The one end of it, run out or skipped. */
  private endEntrance(ctx: SimContext, e: Entrance): void {
    this.setDown(ctx, e.end);
    this.entrance = null;
    this.stand = { ...this.pos };
    this.vel = { x: 0, y: 0, z: 0 };
    this.wantYaw = this.yaw;
    this.flourish = 0;
    this.pendingDrop = null; // (a dive begun meanwhile is no concern of his)
    this.meetPlayer(ctx);
    this.updateAnim(0);
    this.animTime = 0;
  }
  /** The farthest point from where he is toward `to` with the player never nearer than HEAVY_ENTRANCE.clear: `to` itself if that is free, his
   *  own place if the player is that near already. */
  private entryStop(ctx: SimContext, to: Vec3): Vec3 {
    const p = ctx.player?.alive() ? ctx.player : null, way = distXZ(this.pos, to);
    if (!p || way < 1e-6) return { ...to };
    const ux = (to.x - this.pos.x) / way, uz = (to.z - this.pos.z) / way;
    const x = p.pos.x - this.pos.x, z = p.pos.z - this.pos.z, along = x * ux + z * uz, d2 = x * x + z * z, clear2 = HEAVY_ENTRANCE.clear ** 2;
    const half = clear2 - (d2 - along * along);
    const room = d2 <= clear2 ? 0 : along <= 0 || half <= 0 ? Infinity : Math.max(0, along - Math.sqrt(half));
    if (room >= way - 1e-6) return { ...to };
    return { x: this.pos.x + ux * room, y: this.pos.y + ((to.y - this.pos.y) * room) / way, z: this.pos.z + uz * room };
  }
  /** Set on the ground at `at`; he stays where he is if his body has no room there, and is never grounded on a slide-off top. */
  private setDown(ctx: SimContext, at: Vec3): void {
    const g = ctx.physics.groundHeight(at.x, at.z, at.y + 1.5);
    const s = placeOnGround(ctx.physics, { x: at.x, y: Math.min(at.y, g.y), z: at.z }, R);
    if (!ctx.physics.isFree(bodyBox({ pos: { x: s.x, y: s.y + 0.02, z: s.z }, radius: R, height: H - 0.05 }))) return;
    this.pos = s;
    this.grounded = !arriveOnCap(ctx.physics, s.x, s.y, s.z, R, H);
  }
  /** He knows the player as if he had watched him all along (nothing is perceived during the entrance). */
  private meetPlayer(ctx: SimContext): void {
    const p = ctx.player?.alive() ? ctx.player : null;
    this.meter = 1;
    this.sinceSeen = 0;
    this.playerId = p ? p.id : null;
    this.prevPlayerPos = p ? { ...p.pos } : null; // (however far he ran meanwhile, that is no respawn)
    this.lastLook.look(ctx.time);
    if (p && !isPhased(p)) this.know(p.pos, ctx.time);
  }
  /** Whatever he was at is over, and all he held of his squad goes back: the start of an entrance, and of a fight begun over. */
  private dropAll(ctx: SimContext): void {
    this.entrance = this.stand = this.arenaFoot = null;
    this.resetTower();
    this.sightStep = null;
    this.sightRetry = -Infinity;
    this.dropLeap();
    this.clearClimb();
    this.clearFireDetour();
    this.clearRiposte();
    this.abortAttack();
    this.endAction(); // (a stagger too)
    this.buckled = false;
    const sq = this.squad;
    if (sq && sq.members.get(this.id) === (this as unknown)) {
      sq.release(this.id);
      sq.cancelSlash(this.id);
      sq.turn?.drop(this.id, ctx.time);
    }
    this.fw = this.evadeTo = this.pendingDrop = this.stim = this.shoutIn = this.homeRoute = null;
    this.fwHalt = this.topExit = this.homeAfterReset = this.seen = this.heard = false;
    this.cooldown = this.pivotCd = this.stepInCd = this.leashOut = this.flourish = 0;
    this.lightHits = [];
    this.poise = HEAVY.poise;
    this.poiseIdle = Infinity;
    this.wish = { x: 0, z: 0 };
    this.vel = { x: 0, y: 0, z: 0 };
    this.steer.resetEpisode();
  }
  /** His battle starts over with him still in it: at his post again as at the start of the level, whole and unaware, nothing of the last fight
   *  kept, and the turn free. Nothing for a dead one: the game puts a fresh one in his place. */
  restart(ctx: SimContext): void {
    if (this.dead || this.retired || !this.claimId(ctx)) return;
    this.dropAll(ctx);
    this.gallery?.forget(this.id, ctx.time);
    this.galleryEntered = this.frontFlank = false;
    this.gallerySince = this.hallAlarm = null;
    this.hallWaiting = false;
    this.resetPost(ctx);
    this.health.reset();
    this.poiseIdle = Infinity;
    this.respect.step(false, false);
    this.homeAfterReset = this.keeps = this.fresh = this.respawned = this.waitAgain = this.wasRolling = false;
    this.waiting = !!this.wait;
    this.prevPlayerPos = null;
    this.lastLook.look(ctx.time); // (nor what he slept through before)
    this.sinceSeen = Infinity;
    this.lastKnownTime = this.berserkEndedAt = this.buckleImmuneUntil = this.evadeRearmAt = this.rollEndAt = -Infinity;
    this.lastDive = '';
    this.history = [];
    this.keptAt = 0;
    this.pos = { ...this.post };
    this.yaw = this.wantYaw = this.postYaw;
    this.placed = this.grounded = false; // (his next step places him, as at the start)
    this.anim = 'idle';
    this.animTime = 0;
  }

  // ---------------------------------------------------------------- the player's Berserk (HEAVY_BERSERK; shared/berserkRespect.ts)
  /** Once every step, before he decides anything. One who does not know of him, stands by or has stood down is 'none'. */
  private heedBerserk(ctx: SimContext): void {
    const p = ctx.player, was = this.respect.state();
    const knows = !this.keeps && !this.stoodDown && (this.aware === 'alert' || this.aware === 'searching');
    const now = this.respect.step(!!p && p.alive() && inBerserk(p), knows);
    if (was === 'none' && now === 'none') return;
    this.clearRiposte(); // (what he turns or takes meanwhile earns no riposte, then or later)
    if (now === 'none') this.berserkEndedAt = ctx.time;
  }
  /** Does he begin nothing now: it runs, or has only just ended? (Asked by startAttack, where every attack of his begins.) */
  private holdsBack(ctx: SimContext): boolean {
    return this.respect.state() !== 'none' || ctx.time < this.berserkEndedAt + HEAVY_BERSERK.after - 1e-9;
  }
  /** WARY: he walks backward, his guard to the player, as far as his own ground goes; cornered, he stands. AWAY: he stands planted and turns
   *  with him at his own slow rate. One he has lost: he stands and faces the place he last knew. */
  private answerBerserk(ctx: SimContext): void {
    this.cancelFootwork(false);
    this.clearFireDetour();
    this.clearClimb();
    this.releaseMelee();
    this.evadeTo = null;
    this.leashOut = 0;
    const p = this.target(ctx);
    const him = p && (this.seen || this.heard) ? p.pos : this.lastKnown;
    if (him) {
      this.wantYaw = yawToward(this.pos, him);
      const l = distXZ(this.pos, him);
      if (p && this.respect.state() === 'wary' && this.grounded && l > 1e-6 && Math.abs(angleDiff(this.yaw, this.wantYaw)) <= deg(HEAVY_BERSERK.faceDeg)) {
        const speed = Math.min(HEAVY_BERSERK.speed, walkerSpeed(ctx, this.pos, HEAVY_V2.walkSpeed * this.variance.speed));
        const dir = { x: (this.pos.x - him.x) / l, z: (this.pos.z - him.z) / l };
        if (this.backOk(ctx, dir, speed * ctx.dt)) {
          this.wish = { x: dir.x * speed, z: dir.z * speed };
          return;
        }
      }
    }
    if (this.grounded) this.plant(); // (he stops where he is: nothing carries him over the edge he stopped at)
  }
  /** May he take this step backward: inside his leash or his battle's ground and his box, no nearer another group's post, on safe footing, out
   *  of fire, with room behind him? */
  private backOk(ctx: SimContext, dir: { x: number; z: number }, step: number): boolean {
    const from = this.pos;
    const next = { x: from.x + dir.x * step, y: from.y, z: from.z + dir.z * step };
    if (!this.leashOk(from, next)) return false;
    if (this.guardBox && !onGround([this.guardBox], next.x, next.z) && onGround([this.guardBox], from.x, from.z)) return false;
    this.otherPosts ??= ctx.level.spawns.enemies.filter((e) => e.groupId !== this.groupId).map((e) => e.pos);
    for (const q of this.otherPosts) {
      const d = distXZ(next, q);
      if (d < HEAVY_BERSERK.otherPosts && d < distXZ(from, q)) return false;
    }
    if (this.fireInto(ctx, from, next) || !this.supported(ctx, from, next.x, next.z)) return false;
    const room = { x: from.x + dir.x * HEAVY_BERSERK.ahead, y: from.y + MOVE.stepHeight + 0.01, z: from.z + dir.z * HEAVY_BERSERK.ahead };
    return ctx.physics.isFree(bodyBox({ pos: room, radius: R, height: H - MOVE.stepHeight - 0.05 }));
  }

  private step(ctx: SimContext): void {
    if (this.retired) return;
    if (!this.claimId(ctx)) return;
    const dt = ctx.dt;
    if (!this.placed) {
      this.placed = true;
      placeOnGround(ctx.physics, this.pos, R);
    }
    if (!this.dead && !this.unlisten) this.unlisten = ctx.events.on('playerRespawn', () => {
      this.resetTower();
      this.respawned = true;
      this.respawns++;
      this.waitAgain = !!this.wait;
    });
    if (!this.dead && !this.unlistenDrop)
      this.unlistenDrop = ctx.events.on('dropStart', (e) => {
        if (e.ownerId !== this.id) this.pendingDrop = { ownerId: e.ownerId, from: { ...e.from }, to: { ...e.to }, radius: e.radius, duration: e.duration };
      });
    if (!this.dead && !this.unlistenBoss.length) {
      // its boss's end: on bossDefeated it stands down AT ONCE (inside the event: no strike is delivered on or after that
      // frame); on bossDisengaged it resets to its post on its next step
      this.unlistenBoss.push(ctx.events.on('bossDefeated', (e) => e.enemyId === this.groupBossId && this.lowerWeapon()));
      this.unlistenBoss.push(
        ctx.events.on('bossDisengaged', (e) => {
          if (e.enemyId !== this.groupBossId) return;
          // (job 3.7a) ONE authoritative reset per disengagement: a restore the boss already ran for it makes this a
          // no-op (it must not clear a filter installed since)
          if (this.restorePending) this.restorePending = false;
          else this.resetDue = true;
        }),
      );
    }
    this.now = ctx.time;
    if (this.climbStretched && !this.leashStretch.stretched(ctx.time)) {
      // (the stretch is over: a route that leads beyond his own leash is over with it)
      this.climbStretched = false;
      if (this.climbRoute && !this.climbRoute.slice(this.climbIdx).every((wp) => this.ownGround(wp))) this.clearClimb();
    }
    this.restorePending = false; // a restore not followed by its event in the same step: nothing to swallow later
    if (!this.squad) {
      this.squad = squadFor(ctx.physics, this.groupId);
      const world = ctx.physics, closed = this.bound(ctx) ? closedGround(world, this) : undefined;
      const gallery = this.gallery = watchGallery(ctx, this.groupId);
      // The ordinary edge still binds outsiders. For an admitted fighter the
      // narrower edge also stops steering, separation, a retreat and a lunge.
      this.steer.closed = gallery ? (from, x, z) => !!closed?.(from, x, z) || !gallery.inside(x, z)
        : closed && battleOf(ctx.level, this.groupId)?.acts?.length
        ? (from, x, z) => closed(from, x, z) || (!inArena(world, this, x, z, from.y) && inArena(world, this, from.x, from.z, from.y))
        : closed;
      const box = this.independentPost(ctx);
      if (box) {
        const edge = this.steer.closed;
        this.steer.closed = (from, x, z) => !!edge?.(from, x, z) || (!onGround(box, x, z) && onGround(box, from.x, from.z));
      }
      // (B-RESUME) a FRESH heavy finding a different member under its id (its predecessor, removed by the game's resume)
      // inherits none of its tokens, slot, slash reservation or intervals
      const prev = this.squad.members.get(this.id);
      if (prev && prev !== (this as unknown)) {
        // (B-RESUME.4) the id claim has already made this heavy the id's owner: a different member under the id is its
        // predecessor (removed, retired or dead) — only its claims are dropped
        this.squad.release(this.id);
        this.squad.cancelSlash(this.id);
        this.squad.releaseIntervalsOf(this.id);
        gallery?.forget(this.id, ctx.time);
      }
    }
    if (!this.dead) this.squad.join(this); // (B-RESUME.4) a corpse never rejoins: a fresh same-id heavy takes the id over
    this.health.tick(dt);
    this.steer.clearOutputs();
    this.steer.tick(dt);
    this.wish = { x: 0, z: 0 };
    this.modeCheck(ctx); // (fix pass 6: at the top of every update, before any early return)
    if (this.dead) {
      this.deadTime += dt;
      // H-FINISH: a finished heavy holds its pose where it was struck for REWARD.finisher.duration, then drops
      if (!this.finished || this.deadTime >= REWARD.finisher.duration) this.integrate(ctx); // (dead: checked at the top; nothing changes after)
      this.updateAnim(dt);
      return;
    }
    this.heedBerserk(ctx);
    if (this.leap?.phase === 'flight') {
      // IN THE AIR he only watches: nothing else moves him, and whatever else is due waits for the ground
      this.pendingDrop = null; // (nor does he step out of a dive)
      this.perceive(ctx);
      this.fly(ctx, this.leap);
      this.updateAnim(dt);
      return;
    }
    if (this.groupBossId === null) this.groupBossId = this.findGroupBossId(ctx);
    if (this.groupBossId !== null && this.groupBoss?.id !== this.groupBossId) this.groupBoss = ctx.actors.find((a) => a.id === this.groupBossId) ?? null;
    if (this.resetDue) this.resetPost(ctx);
    if (this.waitAgain) {
      // the player's resume: home, and he lies in wait again, with the health he had
      const hp = this.health.hp;
      this.resetPost(ctx);
      this.health.hp = hp;
      this.waitAgain = false;
      this.waiting = true;
    }
    this.modeCheck(ctx); // (a reset may have changed his mode)
    if (this.stoodDown) {
      // stood down: weapon lowered, it walks back to its post and waits there (no perception, no attack). Held at a
      // fire's edge for more than 3 s, it tries a fire-safe waypoint 1.5 m to either side before retrying (job 3.3)
      this.escortBoss = null;
      this.modeCheck(ctx);
      this.walkHomeFireAware(ctx);
      this.modeCheck(ctx); // (fix pass 7: THE INVARIANT — checked as the last thing before he moves, on every path)
      this.integrate(ctx);
      this.updateAnim(dt);
      return;
    }
    // (job 3.7a) ANY guard of a boss that is unaware, away from its post and not escorting walks home by the fire-aware
    // route — not only one restored away from it (a guard moved or pushed after its restore takes the same way home)
    if (!this.homeAfterReset && this.groupBossId !== null && this.aware === 'unaware' && (distXZ(this.pos, this.post) > 0.4 || this.burnsPlayerSide(ctx, this.pos)) && !this.findEscortBoss(ctx)) {
      this.homeAfterReset = true;
      this.clearRiposte();
      this.homeRoute = null;
      this.homePlanAt = -Infinity;
    }
    this.modeCheck(ctx); // (home-after-reset may have just begun)
    if (this.homeAfterReset) {
      // (job 3.6) after a restore it walks home by the SAME fire-aware route as a stood-down guard, until it stands on
      // its post; it still perceives, and an alert or its boss re-engaging lifts this at once
      this.perceive(ctx);
      if (this.aware !== 'unaware' || this.findEscortBoss(ctx) || (distXZ(this.pos, this.post) <= 0.4 && !this.burnsPlayerSide(ctx, this.pos))) {
        this.homeAfterReset = false;
        this.fireWaitSince = -1;
      } else {
        this.modeCheck(ctx); // (perception may have changed his awareness)
        this.walkHomeFireAware(ctx);
        this.modeCheck(ctx); // (fix pass 7: THE INVARIANT — checked as the last thing before he moves, on every path)
        this.integrate(ctx);
        this.updateAnim(dt);
        return;
      }
    }
    this.flourish = Math.max(0, this.flourish - dt);
    this.lightHits = this.lightHits.filter((t) => ctx.time - t <= HEAVY.spamWindow + 1e-9);
    // a shove earned during a committed strike stays queued through it (it fires from the recovery)
    if ((this.action === 'windup' || this.action === 'active') && this.shoveUntil >= ctx.time) this.shoveUntil = Math.max(this.shoveUntil, ctx.time + ctx.dt * 2);
    if (this.pendingDrop) {
      if (!this.leap) this.onDropStart(ctx, this.pendingDrop); // (crouched for his leap he takes it)
      this.pendingDrop = null;
    }
    if (this.action !== 'stagger') {
      this.poiseIdle += dt;
      if (this.poiseIdle >= HEAVY.poiseRegenDelay - 1e-9) this.poise = Math.min(HEAVY.poise, this.poise + HEAVY.poiseRegen * dt);
    }
    if (this.action === 'none') this.cooldown = Math.max(0, this.cooldown - dt);
    this.pivotCd = Math.max(0, this.pivotCd - dt);
    this.stepInCd = Math.max(0, this.stepInCd - dt);
    this.watchRoll(ctx);
    if (this.action !== 'none' && this.fw) this.fw = null; // (an action took over: a closing step's token is the cut's)
    this.fwHalt = false;
    this.perceive(ctx);
    this.escortBoss = this.aware === 'alert' ? this.findEscortBoss(ctx) : null;
    this.modeCheck(ctx);
    if (ctx.player && !ctx.player.alive()) {
      this.shoutIn = null; // (B-RESUME.3) a shout queued before the death is dropped
      // (H-RETIRE) THE DEATH STAND-DOWN, once per death (as every class): nothing is finished on the body — a wind-up
      // and a queued riposte are dropped, the melee token goes back — and it stops pursuing (searching, then home, as its
      // resume rule does); an escort's boss resets the encounter itself
      if (!this.deathSeen) {
        this.deathSeen = true;
        this.clearRiposte();
        this.clearClimb();
        this.clearLeapGoal();
        if (this.action === 'windup') this.abortAttack();
        this.releaseMelee();
        if (this.aware === 'alert') this.becomeSearching(ctx);
      }
    } else this.deathSeen = false;
    if (this.shoutIn !== null) {
      this.shoutIn -= dt;
      if (this.shoutIn <= 0) this.shout(ctx);
    }
    if (this.action !== 'none') this.runAction(ctx);
    else if (this.leap) this.standLeap(ctx, this.leap);
    else if (ctx.level.battles && this.returnToArena(ctx)) this.leashOut = 0;
    else if ((this.keeps || this.towerWatching) && ctx.player?.alive()) this.keepPost(ctx, ctx.player);
    else if (this.bound(ctx) && this.comeIn(ctx)) this.evadeTo = null;
    else if (this.respect.state() !== 'none' && this.flourish <= 0) this.answerBerserk(ctx);
    else if (this.gallery && !this.mayClose && ctx.player?.alive() && this.galleryEntered) {
      // The spare holds his own side, not a moving spot on the player's ring.
      // Leaving the floor brings the other one back too. Only switch ends
      // if the player has actually approached the post and the other is clear.
      this.cancelFootwork(false);
      this.releaseMelee();
      this.clearClimb();
      if (!this.gallery.target(ctx.player.pos) && !this.edge(ctx, ctx.player)) {
        this.sinceSeen = 0;
        if (this.aware !== 'alert') this.becomeAlert(ctx, 'group', null);
      }
      let flank = this.gallery.flank(this.post, this.frontFlank);
      if (distXZ(flank, ctx.player.pos) < 7) {
        const other = this.gallery.flank(this.post, !this.frontFlank);
        if (distXZ(other, ctx.player.pos) > 7.5) {
          this.frontFlank = !this.frontFlank;
          flank = other;
        }
      }
      if (distXZ(this.pos, flank) > 0.35) {
        this.fightPace = true;
        this.moveTo(ctx, flank, 0.25);
      } else this.plant();
      this.wantYaw = yawToward(this.pos, ctx.player.pos);
    } else if (this.evadeTo && ctx.time <= this.evadeUntil) {
      if (this.moveTo(ctx, this.evadeTo, 0.15) !== 'moving') this.endEvade(ctx);
    } else if (this.evadeTo) {
      this.endEvade(ctx); // expired: back to normal behaviour next step
    } else if (this.fwHalt) {
      // (a footwork cancelled in perception this step owns it: he stands)
      this.wish = { x: 0, z: 0 };
    } else if (this.flourish > 0) {
      if (this.lastKnown) this.wantYaw = yawToward(this.pos, this.lastKnown);
    } else {
      switch (this.aware) {
        case 'unaware':
          this.guard(ctx);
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
    this.modeCheck(ctx); // (fix pass 7: THE INVARIANT — checked as the last thing before he moves, on every path)
    this.integrate(ctx);
    this.updateAnim(dt);
  }

  private perceive(ctx: SimContext): void {
    const dt = ctx.dt;
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    this.seen = false;
    this.heard = false;
    this.playerId = p ? p.id : null;
    if (!p) {
      this.sinceSeen += dt;
      this.footworkPerception();
      if (this.action === 'windup') this.abortAttack();
      if (this.aware !== 'alert') this.meter = Math.max(0, this.meter - NINJA.detectDrain * dt);
      if (this.aware === 'alert' && this.sinceSeen >= NINJA.trackGrace + NINJA.loseSightTime) this.becomeSearching(ctx);
      return;
    }
    const was = this.lastLook.look(ctx.time) ?? this.prevPlayerPos, jumped = !!was && dist3(was, p.pos) > HEAVY_AI.respawnJump;
    this.prevPlayerPos = { ...p.pos };
    if (this.respawned || jumped) {
      this.clearRiposte();
      this.respawned = false;
      if (this.aware === 'alert') this.becomeSearching(ctx);
    }
    if (this.waiting) {
      if (this.rises(ctx, p)) this.becomeAlert(ctx, 'sight', p.pos);
      return;
    }
    const alertish = this.aware === 'alert' || this.aware === 'searching';
    const s: Sighting = canSee(ctx, this, p, {
      range: alertish ? HEAVY.visionRangeAlert : HEAVY.visionRange,
      halfAngleDeg: NINJA.visionHalfAngleDeg,
      upDeg: NINJA.visionUpDeg,
      downDeg: NINJA.visionDownDeg,
      eyeHeight: H - 0.15,
    });
    this.heard = canHear(this.pos, p) && !this.edge(ctx, p); // (canSee asks it itself)
    // The yard relays a position, not sight or permission to cut.
    const order = drillOrder(this);
    this.order = order && (order.last || order.close) && !isPhased(p) && !stealthOf(p).untargetable && !this.edge(ctx, p) ? order : undefined;
    if (this.order && (!s.seen || this.aware !== 'alert')) this.becomeAlert(ctx, 'group', p.pos);
    if (!s.seen && !this.heard) this.footworkPerception(); // (every tick: a footwork on a target he lost is cancelled)
    if (s.seen) {
      this.seen = true;
      this.meter = Math.min(1, this.meter + detectionRate(s, p, NINJA) * dt);
      this.sinceSeen = 0;
      this.know(p.pos, ctx.time);
      if (this.aware === 'alert') this.squad?.share(p.pos, ctx.time, 3);
    } else {
      this.sinceSeen += dt;
      if (this.aware !== 'alert') this.meter = Math.max(0, this.meter - NINJA.detectDrain * dt);
    }
    switch (this.aware) {
      case 'unaware':
      case 'suspicious':
        if (this.meter >= 1) this.becomeAlert(ctx, 'sight', p.pos);
        else if (s.seen && this.meter >= NINJA.suspiciousAt) this.becomeSuspicious(ctx, p.pos, 'sight');
        else if (this.heard) this.becomeSuspicious(ctx, p.pos, 'noise');
        break;
      case 'alert':
        if (!s.seen && this.heard) this.know(p.pos, ctx.time);
        if (this.sinceSeen >= NINJA.trackGrace + NINJA.loseSightTime && this.action === 'none' && !this.leap) this.becomeSearching(ctx);
        break;
      case 'searching':
        if (s.seen) this.becomeAlert(ctx, 'sight', p.pos);
        else if (this.heard) {
          this.know(p.pos, ctx.time);
          this.searchT = 0;
          this.arrived = false;
        }
        break;
    }
  }

  /** Lying in wait: does the player raise him now? Within HEAVY_AI.waitFound of him; or inside his trigger with every member of the
   *  groups he waits for (`armAfter`) dead or gone from the level (judged afresh each step: nothing is kept over a resume). */
  private rises(ctx: SimContext, p: Actor): boolean {
    if (this.edge(ctx, p)) return false;
    const near = (q: Vec3, r: number) => distXZ(p.pos, q) <= r && Math.abs(p.pos.y - q.y) <= HEAVY_AI.waitBand;
    if (near(this.pos, HEAVY_AI.waitFound)) return true;
    const w = this.wait!;
    return near(w.at, w.radius) && !ctx.actors.some((a) => isEnemyActor(a) && w.after.includes(a.groupId) && a.hp() > 0 && !(a as { retired?: boolean }).retired && !a.gone?.());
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

  // ---------------------------------------------------------------- on foot (guard / investigate / search / return)
  private moveTo(ctx: SimContext, goal: Vec3, arrive: number, near = false): SteerResult {
    // A goal past the strip (e.g. stepping back): stop on the legal side along
    // the line of approach. Only the shared predicate knows the open ground.
    if (ctx.level.battles && !this.inPlay(ctx, goal)) {
      let inside = this.pos, outside = goal;
      for (let i = 0; i < 12; i++) {
        const q = lerp3(inside, outside, 0.5);
        if (this.inPlay(ctx, q)) inside = q;
        else outside = q;
      }
      goal = inside;
    }
    this.moveGoal = { x: goal.x, z: goal.z, t: ctx.time };
    // (on a battle's ground he looks no farther than his goal: one close to the edge is reached, the edge beyond it is no wall; `near`: the same)
    const r = this.steer.seek(ctx.physics, { pos: this.pos, vel: this.vel, grounded: this.grounded }, goal, walkerSpeed(ctx, this.pos, (this.fightPace ? HEAVY_V2.walkSpeed : HEAVY.walkSpeed) * this.variance.speed), arrive, ctx.dt, near || this.held !== null);
    this.fightPace = false;
    this.wish = { ...this.steer.wish };
    if (this.steer.moveYaw !== null) this.wantYaw = this.steer.moveYaw;
    return r;
  }
  private outOfLeash(p: Vec3): boolean {
    if (this.held) return !onGround(this.held, p.x, p.z);
    return distXZ(this.post, p) > this.curLeash(this.now) + HEAVY_AI.engageDistance;
  }
  /** Goals are clamped inside its leash (in a battle: onto its ground). */
  private leashed(p: Vec3): Vec3 {
    if (this.held) return this.outOfLeash(p) ? this.inside(this.held, p) : p;
    const dx = p.x - this.post.x;
    const dz = p.z - this.post.z;
    const d = Math.hypot(dx, dz);
    const leash = this.curLeash(this.now);
    if (d <= leash) return p;
    return { x: this.post.x + (dx / d) * leash, y: p.y, z: this.post.z + (dz / d) * leash };
  }
  private guard(ctx: SimContext): void {
    if (distXZ(this.pos, this.post) > 0.4) {
      if (this.moveTo(ctx, this.post, 0.3) === 'moving') return;
    }
    this.wantYaw = this.postYaw;
  }
  private lookAround(dt: number): void {
    this.lookT += dt;
    if (this.lookT >= HEAVY_AI.lookSweep) {
      this.lookT = 0;
      this.lookSide = this.lookSide === 1 ? -1 : 1;
    }
    this.wantYaw = this.lookBase + this.lookSide * deg(HEAVY_AI.lookSweepDeg);
  }
  private startLook(): void {
    this.lookT = 0;
    this.lookBase = this.yaw;
    this.lookSide = this.rng.chance(0.5) ? 1 : -1;
  }
  private investigate(ctx: SimContext): void {
    const stim = this.leashed(this.stim ?? this.pos);
    if (this.suspPause > 0) {
      this.suspPause -= ctx.dt;
      this.wantYaw = yawToward(this.pos, stim);
    } else if (!this.arrived) {
      if (this.moveTo(ctx, stim, 0.8) !== 'moving') {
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
    this.searchT += ctx.dt;
    // (on a route up he goes on to where he last knew him: walls hide a player up there while he goes round to the stair)
    if (this.searchT < NINJA.searchTime && this.followClimb(ctx, this.lastKnown)) return;
    if (this.searchT < NINJA.searchTime && this.leapSince !== null && this.otherFloor(ctx, this.lastKnown) && this.goLeap(ctx)) return; // (nor does he give up a leap he was going to)
    // a player last seen beyond the leash is searched for from its post (it never wanders out after him)
    const lk = !this.lastKnown || this.outOfLeash(this.lastKnown) ? this.post : this.leashed(this.lastKnown);
    if (!this.arrived) {
      if (this.moveTo(ctx, lk, this.searchDistance(ctx, lk)) !== 'moving') {
        this.arrived = true;
        this.startLook();
      }
    } else this.lookAround(ctx.dt);
    if (this.searchT >= NINJA.searchTime) this.becomeUnaware(ctx);
  }

  // ---------------------------------------------------------------- alert: approach + choose a strike
  private target(ctx: SimContext): Actor | null {
    const p = ctx.player;
    if (!p || !p.alive()) return null;
    if (this.seen || this.heard || this.sinceSeen <= NINJA.trackGrace) return p;
    return null;
  }

  /** The tower can hide him between sightings. Don't walk inside the plunge clearance
   * on the way to the last known ledge, only to back out again when he reappears. */
  private searchDistance(ctx: SimContext, at: Vec3): number {
    return this.leaps(ctx).length && at.y - this.pos.y > HEAVY_AI.overhead ? HEAVY_AI.plungeClear + 0.5 : 0.8;
  }

  private combat(ctx: SimContext): void {
    const p = this.target(ctx);
    if (!p) {
      this.releaseMelee();
      if (this.wayAsker.held && this.lastKnown) this.askClimb(ctx, this.lastKnown); // (an open question goes on until it is answered)
      if (this.followClimb(ctx, this.lastKnown)) return;
      if (this.otherFloor(ctx, this.lastKnown) && this.goLeap(ctx)) return;
      if (this.lastKnown && this.outOfLeash(this.lastKnown)) {
        // last seen beyond its leash: hold the edge, then walk back to its post (it does not chase out of sight)
        this.leashOut += ctx.dt;
        this.moveTo(ctx, this.leashOut >= HEAVY_AI.leashHold ? this.post : this.leashed(this.lastKnown), 0.4);
      } else if (this.lastKnown) {
        const stop = this.searchDistance(ctx, this.lastKnown);
        this.moveTo(ctx, this.leashed(this.lastKnown), this.mayClose ? stop : Math.max(stop, this.offAt(ctx) + 1));
        if (stop > 0.8) this.wantYaw = yawToward(this.pos, this.lastKnown);
      }
      return;
    }
    const tp = p.pos;
    const dxz = distXZ(this.pos, tp);
    const dy = tp.y - this.pos.y;
    // HEAVY v2 fix pass: his HEADING follows what he perceives — inside the lose-sight grace (neither seen nor heard)
    // he turns toward the last-known point, never the live position of a player he cannot perceive
    const perceived = this.seen || this.heard;
    const want = yawToward(this.pos, perceived || !this.lastKnown ? tp : this.lastKnown);
    const off = Math.abs(angleDiff(this.yaw, want)) * (180 / Math.PI);
    this.wantYaw = want;
    // LEASH: a player beyond it → hold the edge facing him; after a while walk back and re-guard (alert)
    const beyond = this.outOfLeash(tp);
    if (beyond) {
      this.leashOut += ctx.dt;
      this.releaseMelee();
      this.clearClimb();
      this.clearLeapGoal();
      const edge = this.leashed(tp);
      if (this.leashOut >= HEAVY_AI.leashHold) {
        this.clearRiposte(); // disengaged
        if (this.moveTo(ctx, this.post, 0.3) !== 'moving') this.wantYaw = want;
      } else if (distXZ(this.pos, edge) > 0.5) this.moveTo(ctx, edge, 0.4);
      this.wantYaw = want;
      return;
    }
    this.leashOut = 0;
    // UP AFTER HIM: is there a way on foot to where he stands? (With the player no higher than `overhead` and no route, nothing of this runs)
    // (`hops`: his battle has leaps, and the player stands on another platform, above or below: the same question first)
    const hops = this.otherFloor(ctx, tp);
    if (dy > HEAVY_AI.overhead || hops) {
      if (!this.climbRoute) this.askClimb(ctx, tp);
    } else if (!this.climbRoute) this.wayAsker.held = null;
    if (this.climbRoute && this.followClimb(ctx, tp)) {
      this.releaseMelee();
      return;
    }
    // NO WAY ON FOOT, and a marked leap toward him
    if (hops && this.goLeap(ctx)) {
      this.releaseMelee();
      return;
    }
    // OUT OF REACH ABOVE (roof / ledge), and no way up: keep facing him, step back out of plunge range
    if (dy > HEAVY_AI.overhead) {
      this.releaseMelee();
      if (dxz < HEAVY_AI.plungeClear) {
        const away = { x: this.pos.x - tp.x, z: this.pos.z - tp.z };
        const l = Math.hypot(away.x, away.z) || 1;
        const goal = this.leashed({ x: tp.x + (away.x / l) * (HEAVY_AI.plungeClear + 0.5), y: this.pos.y, z: tp.z + (away.z / l) * (HEAVY_AI.plungeClear + 0.5) });
        this.moveTo(ctx, goal, 0.3);
      } else if (this.mayClose && dxz > HEAVY_AI.plungeClear + 0.5 && (this.leaps(ctx).length || (!this.held && this.leashStretch.stretched(ctx.time)))) {
        // In the tower fight or struck from beyond his leash: come as near as he may and ask for the way up from there.
        this.fightPace = true;
        this.moveTo(ctx, this.leashed(tp), HEAVY_AI.plungeClear + 0.2);
      }
      this.wantYaw = want;
      return;
    }
    // ESCORT footwork (a boss fights beside it): hold the band without a token, rest after a strike, respect fire
    if (this.escortBoss && this.escort(ctx, p, this.escortBoss, want)) return;
    // the anti-spam shove fires as soon as it is free to act (and the squad admits it)
    if (this.gallery && !this.gallery.target(p.pos)) {
      // The stair head is in sword reach, not a destination for a lunge.
      this.cancelFootwork(false);
      this.plant();
      this.wantYaw = want;
      if (this.cooldown <= 0 && this.mayClose && this.grounded && off <= 30) this.startAttack(ctx, 'cleave', p);
      return;
    }
    if (this.shoveUntil >= ctx.time && dxz <= RIPOSTE_START && this.startAttack(ctx, 'shove', p)) return;
    // V2's 3.6 m/s is his fastest walk (ordinary travel is 3.2). Close
    // even while turning. Once in band, the usual ring and owed cut apply.
    if (this.order && dxz > 9.5) {
      this.cancelFootwork(false);
      this.releaseMelee();
      this.fightPace = true;
      this.moveTo(ctx, this.leashed(tp), 8);
      return;
    }
    if (!this.mayClose && !this.order?.last) return this.holdOff(ctx, p, dxz, off, want);
    if (this.sightStep && this.stepIntoView(ctx, p)) return;
    const pick = this.cooldown <= 0 && this.grounded && !this.fw ? this.choose(ctx, p, dxz, off) : null;
    // HEAVY v2 footwork (neutral only): the pivot re-faces a flanker; the closing step takes him into range when
    // nothing fits (every cut after it plays its full tell)
    if (!this.escortBoss && this.grounded && this.footwork(ctx, p, dxz, off, pick)) return;
    if (pick && this.startAttack(ctx, pick, p)) return;
    if (this.sightStep && pick) return; // don't walk back into cover while waiting for the turn
    this.sightStep = null;
    // approach (walk) to engage distance; while the squad's melee slots are taken hold a little further out
    // (with a shared turn the tokens step aside: his place near the player is the turn's, mayClose)
    const tokens = !!this.squad?.turn || !!this.squad?.melee.has(this.id) || (this.squad?.melee.size ?? 0) < NINJA.meleeTokens;
    const stop = tokens ? HEAVY_AI.engageDistance : HEAVY_AI.holdDistance;
    if (dxz > stop + 0.2 && off < 60) {
      this.fightPace = true; // HEAVY v2: the engaged approach at the lighter pace
      this.moveTo(ctx, this.leashed(tp), stop);
    }
  }

  // ---------------------------------------------------------------- up after a player overhead (CLIMB)
  /** No route and no open question any more. (A proven "no way" keeps its own rules: askClimb.) */
  private clearClimb(): void {
    this.climbRoute = null;
    this.climbTarget = null;
    this.climbIdx = 0;
    this.climbStuck = 0;
    this.wayAsker.held = null;
  }
  /** Is there something under these feet? (A player in the middle of a jump stands nowhere a way could lead to.) */
  private standsOn(ctx: SimContext, feet: Vec3): boolean {
    return !ctx.physics.isFree(bodyBox({ pos: { x: feet.x, y: feet.y - 0.1, z: feet.z }, radius: BODY_SIZE.player.radius - 0.05, height: 0.08 }));
  }
  /** Does a proven "no way" still stand for a player here? */
  private noWay(ctx: SimContext, tp: Vec3): boolean {
    const c = this.noClimb;
    if (!c) return false;
    const solids = ctx.level.solids.length + ctx.physics.dynamicSolids().length;
    return Math.abs(tp.y - c.pos.y) < CLIMB.noWayY && distXZ(tp, c.pos) < CLIMB.sameXZ && solids === c.solids && ctx.time < c.time + CLIMB.noWayFor;
  }
  /** One step of his question. A route found is his from this step on; without one he does what he always did. */
  private askClimb(ctx: SimContext, tp: Vec3): void {
    if (!this.wayAsker.held) {
      if (!this.standsOn(ctx, tp)) return;
      if (this.noWay(ctx, tp)) return;
      this.noClimb = null;
      if (ctx.time < this.climbAskAt) return;
    }
    const b = climbBudget.get(ctx.physics);
    if (b && b.time === ctx.time && b.id !== this.id) return; // (another heavy's turn: the next step)
    climbBudget.set(ctx.physics, { time: ctx.time, id: this.id });
    const to = this.wayAsker.held?.to ?? { ...tp }; // (the answer is about the place first asked for)
    if (!this.inPlay(ctx, to)) {
      this.wayAsker.held = null;
      return;
    }
    const askedFrom = this.wayAsker.held?.from;
    // Spring's raised walk has lawn underneath. Only a goal above the tower's approach
    // floor needs both layers; ordinary guards and the marked terraces keep their map.
    const leaps = this.leaps(ctx);
    const floors = leaps.length && to.y - this.approachHeight(ctx, to, BODY_SIZE.player.radius, leaps) > HEAVY_AI.overhead ? 2 : 1;
    if (this.wayPlan?.phys !== ctx.physics || this.wayPlan.floors !== floors) {
      const plan = this.wayPlanner?.(ctx.physics) ?? climbPlanner(ctx.physics, floors);
      this.wayPlan = { phys: ctx.physics, floors, plan };
    }
    const r = wayOnFoot(this.wayAsker, this.wayPlan.plan, this.pos, to, ctx.time, GRID.stairRise + 0.1);
    if (r === 'unknown') return;
    this.climbAskAt = ctx.time + CLIMB.askEvery;
    if (r === 'unproven') return;
    if (r === 'none' || !r.length || !r.every((wp) => this.ownGround(wp) && this.inPlay(ctx, wp))) {
      this.noClimb = { pos: { ...to }, time: ctx.time, solids: ctx.level.solids.length + ctx.physics.dynamicSolids().length };
      return;
    }
    const stretched = !this.held && this.leashStretch.stretched(ctx.time);
    if (stretched && askedFrom && distXZ(this.pos, askedFrom) > CLIMB.sameXZ) return; // (he has walked on since he asked: asked anew from here)
    this.cancelFootwork(false);
    this.climbStretched = stretched;
    this.climbRoute = r;
    this.climbIdx = 0;
    this.climbStuck = 0;
    this.climbTarget = { ...to };
  }
  /** Does this point of a route lie on his own ground: his battle's, his box's, else his leash's? */
  private ownGround(wp: Vec3): boolean {
    if (this.held && !onGround(this.held, wp.x, wp.z)) return false;
    if (this.guardBox && !onGround([this.guardBox], wp.x, wp.z)) return false;
    return !!this.held || !!this.guardBox || distXZ(wp, this.post) <= this.curLeash(this.now) + 1;
  }
  /** One step along his route to the player at `tp` (where he last knew him, once lost). False: he has none, or it has just ended. */
  private followClimb(ctx: SimContext, tp: Vec3 | null): boolean {
    const route = this.climbRoute, asked = this.climbTarget;
    if (!route || !asked || !tp) return false;
    const up = tp.y - this.pos.y; // (where he has leaps he walks down to him by a route too)
    const there = (this.leaps(ctx).length ? Math.abs(up) : up) <= HEAVY_AI.overhead && distXZ(this.pos, tp) <= HEAVY_AI.closeRange + 1;
    // (a hop on the spot is no move to another floor: his height counts where he stands)
    const moved = distXZ(tp, asked) > CLIMB.sameXZ || (Math.abs(tp.y - asked.y) > CLIMB.routeY && this.standsOn(ctx, tp));
    while (this.climbIdx < route.length && distXZ(this.pos, route[this.climbIdx]) < CLIMB.reachXZ && Math.abs(this.pos.y - route[this.climbIdx].y) < CLIMB.reachY) this.climbIdx++;
    if (there || moved || this.climbIdx >= route.length || !this.inPlay(ctx, route[this.climbIdx])) {
      this.clearClimb();
      return false;
    }
    const wp = route[this.climbIdx];
    // toward the point by a goal close ahead of him (CLIMB.look), so that a stair is a floor to his steering and not a wall
    const k = Math.min(1, CLIMB.look / Math.max(distXZ(this.pos, wp), 1e-6));
    this.fightPace = true;
    const r = this.moveTo(ctx, { x: this.pos.x + (wp.x - this.pos.x) * k, y: wp.y, z: this.pos.z + (wp.z - this.pos.z) * k }, 0.1, true);
    this.moveGoal = { x: wp.x, z: wp.z, t: ctx.time }; // (his way round a fire is judged by the point itself)
    this.climbStuck = r !== 'moving' || Math.hypot(this.vel.x, this.vel.z) < 0.3 ? this.climbStuck + ctx.dt : 0;
    if (this.climbStuck > CLIMB.stuck) {
      this.clearClimb();
      this.climbAskAt = ctx.time + CLIMB.askEvery;
    }
    return true;
  }

  // ---------------------------------------------------------------- HIS LEAP between a battle's platforms (HEAVY_LEAP)
  /** The leaps his battle's level data names (`leaps`, not in the contract yet); none for anyone else. */
  private battleLeaps(ctx: SimContext): readonly BattleLeap[] {
    return (battleOf(ctx.level, this.groupId) as (Battle & { leaps?: readonly BattleLeap[] }) | undefined)?.leaps ?? NO_LEAPS;
  }
  /** …while its ground takes the place of his leash. */
  private leaps(ctx: SimContext): readonly BattleLeap[] {
    return this.held ? this.battleLeaps(ctx) : NO_LEAPS;
  }
  /** He is going to no leap any more. (One under way goes on.) */
  private clearLeapGoal(): void {
    this.leapGoal = null;
    this.leapSince = null;
    this.leapStuck = 0;
  }
  /** …and nothing is kept of where the player stood, or of the leaps that failed him. */
  private forgetLeap(): void {
    this.clearLeapGoal();
    this.leapFloor = null;
    this.leapAskAt = -Infinity;
    this.leapSkip.clear();
  }
  /** Nothing of a leap is left, one under way included (whoever calls it says where he stands then). */
  private dropLeap(): void {
    this.leap = null;
    this.deferredStagger = false;
    this.leapLandUntil = -Infinity;
    this.forgetLeap();
  }
  /** A separate roof at a terrace's height is not that terrace. Find the highest marked
   * platform under the player's footprint (including a step or a prop on it). Outside
   * the tower he must descend to the lawn; the walking planner still gets the real feet. */
  private approachHeight(ctx: SimContext, feet: Vec3, radius: number, leaps: readonly BattleLeap[]): number {
    let y = Infinity;
    for (const l of leaps) y = Math.min(y, l.low.y);
    if (feet.y <= y + HEAVY_LEAP.levelTol) return feet.y;
    const column = bodyBox({ pos: { ...feet, y: y - 0.1 }, radius, height: feet.y - y + 0.2 });
    for (const { high } of leaps) {
      if (high.y <= y || high.y > feet.y + 0.1) continue;
      const floor = ctx.physics.groundHeight(high.x, high.z, high.y + 0.1);
      if (floor.solid && Math.abs(floor.y - high.y) <= 0.1 && solidOverlaps(floor.solid, column)) y = high.y;
    }
    return y;
  }
  /** Does the player (at `tp`, or last known there) stand on another platform of his ground, above or below him? */
  private otherFloor(ctx: SimContext, tp: Vec3 | null): boolean {
    const leaps = this.leaps(ctx);
    if (!leaps.length) return false;
    if (tp && this.inPlay(ctx, tp) && this.standsOn(ctx, tp)) this.leapFloor = { ...tp, y: this.approachHeight(ctx, tp, BODY_SIZE.player.radius, leaps) };
    const at = this.leapFloor;
    // Once on the separate stair himself, he must not head back to a tower take-off.
    if (at && this.inPlay(ctx, at) && !this.outOfLeash(at) && Math.abs(at.y - this.approachHeight(ctx, this.pos, R, leaps)) > HEAVY_LEAP.levelTol) {
      this.leapSince ??= ctx.time;
      return true;
    }
    this.clearLeapGoal();
    return false;
  }
  /** Does it start on his platform and bring him nearer the player's height? */
  private leapHelps(from: Vec3, mark: Vec3, at: Vec3): boolean {
    return Math.abs(from.y - this.pos.y) <= HEAVY_LEAP.endTol && Math.abs(mark.y - at.y) < Math.abs(this.pos.y - at.y) - 0.5;
  }
  /** The next leap toward a player at `at`: the shortest way by its two ends; one that has just failed him comes last. */
  private nextLeap(ctx: SimContext, at: Vec3): LeapStep | null {
    let best: LeapStep | null = null, cost = Infinity;
    const tower = battleOf(ctx.level, this.groupId)?.towerHold;
    for (const leap of this.leaps(ctx)) {
      if (tower?.id === this.id && !this.towerReleased && leap.low.y < tower.terrace.min.y) continue;
      const [from, mark] = at.y > this.pos.y ? [leap.low, leap.high] : [leap.high, leap.low];
      if (!this.leapHelps(from, mark, at) || !onGround(this.held!, from.x, from.z) || !this.inPlay(ctx, from)) continue;
      const c = distXZ(this.pos, from) + distXZ(mark, at) + (ctx.time < (this.leapSkip.get(leap) ?? -Infinity) ? 1000 : 0);
      if (c < cost) [best, cost] = [{ leap, from, mark }, c];
    }
    return best;
  }
  /** This leap failed him (no way to it, or no landing): another first, if there is one. */
  private skipLeap(ctx: SimContext, g: LeapStep): void {
    this.leapSkip.set(g.leap, ctx.time + HEAVY_LEAP.skipFor);
    this.leapGoal = null;
    this.leapStuck = 0;
  }
  /** One step toward the take-off, and there the crouch begins. False: no leap leads to him. */
  private goLeap(ctx: SimContext): boolean {
    const at = this.leapFloor;
    if (!at || !this.grounded || this.topExit) return false;
    let g = this.leapGoal;
    if (!g || !this.inPlay(ctx, g.from) || !this.leapHelps(g.from, g.mark, at)) {
      g = this.leapGoal = this.nextLeap(ctx, at);
      this.leapStuck = 0;
    }
    if (!g) return false;
    this.cancelFootwork(false);
    const d = distXZ(this.pos, g.from), close = d <= 0.25;
    // (only where he has no way on foot: proven, or not found in good time)
    const noFoot = this.noWay(ctx, at) || ctx.time - (this.leapSince ?? ctx.time) >= HEAVY_LEAP.footPatience - 1e-9;
    if (d <= HEAVY_LEAP.startWithin && noFoot && ctx.time >= this.leapAskAt - 1e-9) {
      const land = this.pickLeapLand(ctx, g, close);
      if (land) {
        this.leap = { phase: 'windup', t: 0, from: { ...this.pos }, ...land };
        this.evadeTo = null;
        this.clearRiposte();
        this.clearFireDetour();
        this.plant();
        this.wantYaw = yawToward(this.pos, land.to);
        return true;
      }
      if (close) {
        this.leapAskAt = ctx.time + HEAVY_LEAP.retryWait;
        this.skipLeap(ctx, g);
      }
    }
    if (d <= 0.15) {
      this.wantYaw = yawToward(this.pos, g.mark);
      return true;
    }
    this.fightPace = true;
    const r = this.moveTo(ctx, g.from, 0.1);
    this.leapStuck = !close && (r !== 'moving' || Math.hypot(this.vel.x, this.vel.z) < 0.3) ? this.leapStuck + ctx.dt : 0;
    if (this.leapStuck > CLIMB.stuck) {
      this.skipLeap(ctx, g);
      this.steer.resetEpisode();
    }
    return true;
  }
  /** Where he lands: on the mark, or, if that is taken, at the nearest free place along the rim to either side. Null: nowhere now. `near`: he
   *  is at the take-off place itself (farther off, a flight that is not clear only means: go nearer). */
  private pickLeapLand(ctx: SimContext, g: LeapStep, near: boolean): { to: Vec3; lag: number } | null {
    const d = distXZ(g.from, g.mark);
    if (d < 1e-6) return null;
    const ux = (g.mark.x - g.from.x) / d, uz = (g.mark.z - g.from.z) / d;
    // Keep the usual landings first. On a descent a curved rim can have enough
    // depth only between a shallow sample and one inside the player's clearance.
    // At take-off, try those gaps too before waiting on the very same samples.
    const refine = near && g.mark.y < g.from.y;
    for (let pass = 0; pass <= (refine ? 1 : 0); pass++) {
      for (let k = pass / 2; k * HEAVY_LEAP.rimStep <= HEAVY_LEAP.rimReach + 1e-9; k++) {
        for (const side of k ? [1, -1] : [1]) {
          const off = side * k * HEAVY_LEAP.rimStep;
          const to = this.landOk(ctx, { x: g.mark.x - uz * off, y: g.mark.y, z: g.mark.z + ux * off }, ux, uz);
          if (!to) continue;
          const lag = HEAVY_LEAP.lags.find((q) => this.flightClear(ctx, to, q));
          if (lag !== undefined) return { to, lag };
          if (!near) return null;
        }
      }
    }
    return null;
  }
  /** May he land at `q`, coming along (ux, uz)? The feet point there, or null. */
  private landOk(ctx: SimContext, q: Vec3, ux: number, uz: number): Vec3 | null {
    if (!this.held || !onGround(this.held, q.x, q.z)) return null;
    const p = ctx.player;
    if (p && p.alive() && distXZ(q, p.pos) < HEAVY_LEAP.playerClear) return null;
    const y = ctx.physics.groundHeight(q.x, q.z, q.y + 0.4).y;
    if (Math.abs(y - q.y) > 0.4) return null;
    const to = { x: q.x, y: y + 0.001, z: q.z };
    if (!this.inPlay(ctx, to) || hazardAt(ctx.physics, to, R - BODY_SIZE.ninja.radius) || onCapAt(ctx.physics, to.x, y, to.z, R, H) || this.burnsPlayerSide(ctx, to)) return null;
    if (!ctx.physics.isFree(bodyBox({ pos: { x: to.x, y: to.y + 0.05, z: to.z }, radius: R, height: H - 0.1 }))) return null;
    for (const o of ctx.actors) {
      if (o === this || o === p || !o.alive() || passesThroughBodies(o)) continue;
      const b = o.bounds();
      if (b.max.y > y && b.min.y < y + H && distXZ(o.pos, to) < R + (b.max.x - b.min.x) / 2 + 0.1) return null;
    }
    const w = HEAVY_LEAP.rimHalf;
    if (!this.floorAt(ctx, to.x - uz * w, y, to.z + ux * w) || !this.floorAt(ctx, to.x + uz * w, y, to.z - ux * w)) return null;
    // THE LEDGE'S DEPTH along his line: floor without a break before him and behind him (to the centimetre; 4 cm for the probes' own size)
    let deep = 0;
    for (const s of [1, -1]) {
      let r = 0;
      const more = (by: number) => this.floorAt(ctx, to.x + ux * s * (r + by), y, to.z + uz * s * (r + by));
      while (r < HEAVY_LEAP.ledgeDepthMin && more(0.1)) r += 0.1;
      for (let i = 0; i < 10 && more(0.01); i++) r += 0.01;
      deep += r;
      if (deep >= HEAVY_LEAP.ledgeDepthMin - 0.04) return to;
    }
    return null;
  }
  /** Is there floor at this height, with nothing standing on it? */
  private floorAt(ctx: SimContext, x: number, y: number, z: number): boolean {
    if (Math.abs(ctx.physics.groundHeight(x, z, y + 0.3).y - y) > 0.3) return false;
    return ctx.physics.isFree(bodyBox({ pos: { x, y: y + MOVE.stepHeight + 0.05, z }, radius: 0.02, height: 1 }));
  }
  /** Is every frame of the flight from where he stands clear of solids with his whole body, and on his ground? */
  private flightClear(ctx: SimContext, to: Vec3, lag: number): boolean {
    const n = Math.ceil(HEAVY_LEAP.flight / FIXED_DT);
    for (let k = 1; k <= n; k++) {
      const q = leapPoint(this.pos, to, k / n, lag);
      if (!this.inPlay(ctx, q) || this.steer.closed?.(this.pos, q.x, q.z)) return false;
      if (!ctx.physics.isFree(bodyBox({ pos: { x: q.x, y: q.y + 0.05, z: q.z }, radius: R, height: H - 0.1 }))) return false;
    }
    return true;
  }
  /** His leap with his feet on the ground: the crouch (he looks once more before he goes), and the landing. */
  private standLeap(ctx: SimContext, l: Leap): void {
    l.t += ctx.dt;
    if (l.phase === 'land') {
      if (l.t >= HEAVY_LEAP.settle - 1e-9) this.leap = null;
      return;
    }
    const p = this.target(ctx), at = this.otherFloor(ctx, p ? p.pos : null) ? this.leapFloor : null, g = this.leapGoal;
    if (!at || !g || !this.inPlay(ctx, this.pos) || !this.leapHelps(g.from, g.mark, at) || !this.grounded || this.keeps || this.towerWatching || this.respect.state() !== 'none' || !ctx.player?.alive()) {
      this.leap = null; // (there is nothing to leap for any more)
      return;
    }
    this.wantYaw = yawToward(this.pos, l.to);
    if (l.t < HEAVY_LEAP.windup - 1e-9) return;
    const land = this.pickLeapLand(ctx, g, true);
    if (!land) {
      this.leap = null;
      this.leapAskAt = ctx.time + HEAVY_LEAP.retryWait;
      return;
    }
    this.plant();
    this.clearClimb();
    this.leap = { phase: 'flight', t: 0, from: { ...this.pos }, ...land };
  }
  /** One step of a flight: he is where the curve says. */
  private airStep(next: Vec3, dt: number): void {
    this.vel = { x: (next.x - this.pos.x) / dt, y: (next.y - this.pos.y) / dt, z: (next.z - this.pos.z) / dt };
    this.grounded = false;
    this.pos = next;
  }
  /** IN THE AIR: no will of his own, no shove. As he lands he strikes nobody; a poise broken on the way staggers him now. */
  private fly(ctx: SimContext, l: Leap): void {
    l.t += ctx.dt;
    const f = clamp(l.t / HEAVY_LEAP.flight, 0, 1), next = leapPoint(l.from, l.to, f, l.lag);
    const shut = !ctx.physics.isFree(bodyBox({ pos: { x: next.x, y: next.y + 0.05, z: next.z }, radius: R, height: H - 0.1 }));
    if (!shut) {
      this.airStep(next, ctx.dt);
      if (l.t < HEAVY_LEAP.flight - 1e-9) return;
    }
    // (something closed in his way: he drops from here, and the ground is the physics' business)
    this.vel = { x: 0, y: 0, z: 0 };
    this.leapLandUntil = ctx.time + HEAVY_LEAP.postAttackHold;
    this.leap = shut ? null : { ...l, phase: 'land', t: 0 };
    if (!shut) this.grounded = !arriveOnCap(ctx.physics, this.pos.x, this.pos.y, this.pos.z, R, H);
    this.clearClimb();
    this.noClimb = null; // (a new platform: a way on foot may lead on from here)
    this.leapGoal = null;
    this.steer.resetEpisode();
    if (!this.deferredStagger) return;
    this.deferredStagger = false;
    this.poise = 0;
    this.staggerNow(false);
  }
  /** Called off in the air: on the ground below him, or where his body has no room there (against the step's face), at one end of his leap. */
  private comeDown(ctx: SimContext, l: Leap): void {
    const below = { x: this.pos.x, y: ctx.physics.groundHeight(this.pos.x, this.pos.z, this.pos.y + 0.5).y + 0.001, z: this.pos.z };
    const room = (q: Vec3) => ctx.physics.isFree(bodyBox({ pos: { x: q.x, y: q.y + 0.02, z: q.z }, radius: R, height: H - 0.05 }));
    this.pos = { ...([below, l.from, l.to].find(room) ?? l.from) };
    this.grounded = !arriveOnCap(ctx.physics, this.pos.x, this.pos.y, this.pos.z, R, H);
    this.vel = { x: 0, y: 0, z: 0 };
    if (this.deferredStagger) this.poise = HEAVY.poise;
  }
  /** What his body shows of a leap, his own or his entrance's: which part of it, how far through, and is he on the way up? */
  private leapPose(): { phase: Leap['phase']; k: number; rising: boolean } | null {
    const L = HEAVY_LEAP, l = this.leap, e = this.entrance?.legs[0];
    if (l) return { phase: l.phase, k: clamp(l.t / (l.phase === 'windup' ? L.windup : l.phase === 'flight' ? L.flight : L.settle), 0, 1), rising: l.t === 0 || this.vel.y > 0 };
    if (!e?.leap) return null;
    const t = this.entrance!.legT;
    // Crouched at the mark while the camera is still at the door; take off on the first moving tick.
    return t <= 1e-9 ? { phase: 'windup', k: 1, rising: false } : { phase: 'flight', k: clamp(t / e.secs, 0, 1), rising: this.vel.y > 0 };
  }

  // ---------------------------------------------------------------- escort
  /** A living, ENGAGED boss in its own squad (same group): then it fights as the boss's escort. */
  /** The boss of its own group (any boss actor sharing its groupId), alive or not. */
  private findGroupBossId(ctx: SimContext): number | null {
    for (const a of ctx.actors) if (a !== this && a.kind === 'shogun' && isBossActor(a) && a.groupId === this.groupId && a.bossInfo().boss) return a.id;
    return null;
  }
  /**
   * THE BOSS'S HOOK (the Dragon Empress calls it for each living guard of her group BEFORE emitting `bossDefeated`, and
   * with `restore: true` on an encounter reset): any wind-up or strike in progress is cancelled at once — nothing is
   * delivered on or after this step — its melee token and reservations go back, and it stands down (weapon lowered,
   * back to its post, no further attacks in this encounter). With `restore: true` it returns to its post with full HP
   * and poise, unaware, ready to escort again when the boss re-engages. (The same happens on its own when it sees
   * `bossDefeated` / `bossDisengaged` for its group's boss — idempotent.)
   */
  standDown(ctx: SimContext, opts?: { restore?: boolean }): void {
    this.clearFireDetour(); // (fix pass 6: a stand-down — restore or not — empties the wait / detour state directly)
    this.clearClimb();
    if (opts?.restore) {
      const leaping = !!this.leap;
      this.dropLeap();
      this.resetPost(ctx);
      if (leaping && !this.dead) {
        // (taken out of a leap he has no way home from there: he is at his post at once)
        this.setDown(ctx, this.post);
        this.vel = { x: 0, y: 0, z: 0 };
        this.yaw = this.wantYaw = this.postYaw;
        this.homeAfterReset = false;
      }
      this.restorePending = !this.dead;
    }
    else this.lowerWeapon();
  }
  private lowerWeapon(): void {
    if (this.dead) return;
    this.clearRiposte();
    this.clearClimb();
    this.abortAttack();
    if (this.action === 'stagger') this.endAction();
    this.escortBoss = null;
    this.flourish = 0; // (job 3.2 B3) no rooting state survives a stand-down
    this.cooldown = 0;
    this.stoodDown = true;
  }
  /**
   * Its boss DISENGAGED (an encounter reset): full HP and poise, unaware, walking back to its post; a stand-down is
   * lifted. Called on its next step after the `bossDisengaged` event for its group's boss; public for a boss to call.
   */
  /** (job 3.8) Is `b` unsafe where `a` was not: burning the player's side, outside its court, or unsupported? */
  private newlyUnsafe(ctx: SimContext, a: Vec3, b: Vec3): boolean {
    if (this.burnsPlayerSide(ctx, b) && !this.burnsPlayerSide(ctx, a)) return true;
    if (!this.inCourt(ctx, b.x, b.z) && this.inCourt(ctx, a.x, a.z)) return true;
    return !this.supported(ctx, a, b.x, b.z) && this.supported(ctx, a, a.x, a.z);
  }
  /**
   * Back to its post without entering fire (job 3.7a): when the straight line home crosses burning ground it routes round
   * it by TANGENT waypoints (each side of the patch, offset by its radius + own radius + 0.3 m, widened for overlapping
   * patches, chained over at most 3), keeping every resolved step inside its court (the boss's courtyard, else its leash),
   * on safe footing and out of fire; the shortest open route wins. Only when no side is open does it wait at the fire's
   * edge, re-planning every 0.5 s.
   */
  private walkHomeFireAware(ctx: SimContext): void {
    // (job 3.10) fire is checked BEFORE it is declared home: a patch lit on its post sends it out to the nearest valid
    // point, where it waits until the patch has gone, then it walks back onto the post
    if (this.burnsPlayerSide(ctx, this.pos)) {
      const out = this.clearOfFire(ctx);
      this.homeRoute = null;
      this.homeWait = null;
      if (out) this.moveTo(ctx, out, 0.1);
      return;
    }
    if (distXZ(this.pos, this.post) <= 0.4) {
      this.homeRoute = null;
      this.homeWait = null;
      this.retrying = false;
      this.stallLog = [];
      this.legBest = Infinity;
      this.stallBlockers = [];
      this.sideBlockers.clear();
      this.fireWaitSince = -1;
      return;
    }
    // (job 3.12) BOTH sides' blocker records are kept across timed retries and checked EVERY step — waiting or walking a
    // retry: a recorded blocker that has moved ≥ 0.3 m from where it stood clears that side's stale penalties and stall
    // history, and it re-plans at once
    for (const [side, b] of [...this.sideBlockers]) {
      const a = ctx.actors.find((x) => x.id === b.id);
      if (a && a.alive() && distXZ(a.pos, b.pos) < 0.3) continue;
      this.sideBlockers.delete(side);
      this.penalised = this.penalised.filter((q) => this.sideOf(ctx, q.p) !== side);
      this.stallLog = this.stallLog.filter((e) => e.side !== side);
      this.homeWait = null;
      this.retrying = false;
      this.homeRoute = null;
      this.homePlanAt = -Infinity;
      this.legBest = Infinity;
    }
    // (job 3.10 / 3.11) both bypasses ACTUALLY stalled: it WAITS at its safe point facing its post; it retries when a
    // recorded blocker has moved (≥ 0.3 m from where it stood when its leg stalled), the fire changes (a patch lit /
    // gone), or 3 s have passed — always; never on a penalty's expiry alone
    if (this.homeWait) {
      const W = this.homeWait;
      const fireChanged = this.fireSig(ctx) !== W.fireSig;
      const timed = ctx.time >= W.retryAt;
      if (fireChanged || timed) {
        this.homeWait = null;
        if (fireChanged) this.penalised = [];
        else {
          // (job 3.11 / 3.12) every 3 s, ALWAYS, whoever the blocker is — the fallback when nothing is known to have
          // moved: it walks the side whose stalls got furthest, with ordinary separation, until it actually stalls (a
          // body that moves in EITHER lane is caught every step by the kept blocker records, above); the other side's
          // waypoints stay penalised for the attempt
          let bestSide = 0;
          let bestBest = Infinity;
          for (const e of this.stallLog) if (e.best < bestBest) {
            bestBest = e.best;
            bestSide = e.side;
          }
          this.penalised = this.stallLog.filter((e) => e.side !== bestSide).map((e) => ({ p: { ...e.wp }, until: ctx.time + 4 }));
          this.retrying = true;
          this.retryReplans = 0;
          this.retryFrom = ctx.actors.filter((a) => a !== this && a.alive()).map((a) => ({ id: a.id, pos: { ...a.pos } }));
        }
        this.stallBlockers = [];
        this.homeRoute = null;
        this.homePlanAt = -Infinity;
        this.legBest = Infinity;
      } else {
        // it waits at the point its route was planned from (between the bypasses, nearest either lane opening)
        if (distXZ(this.pos, W.at) > 0.3) this.moveTo(ctx, W.at, 0.2);
        else this.wantYaw = yawToward(this.pos, this.post);
        return;
      }
    }
    // drop reached waypoints; a route whose next leg is no longer open is re-planned
    while (this.homeRoute && this.homeRoute.length > 1 && distXZ(this.pos, this.homeRoute[0]) <= 0.3) {
      this.legStart = { ...this.homeRoute[0] };
      this.homeRoute.shift();
    }
    if (this.homeRoute && !this.legOpen(ctx, this.pos, this.homeRoute[0])) this.homeRoute = null;
    // (job 3.8) a leg that makes no progress (0.75 s without closing 0.2 m — a body in the way; bodies are never part of
    // the route's validity) is PENALISED and re-planned at once, so the other side is tried
    if (this.homeRoute) {
      // (job 3.11) progress = the REMAINING route length (here → each waypoint → its post), carried across waypoint
      // advances and re-plans of an invalid leg; it restarts only with a new attempt (after a stall, a retry or a wake)
      let d = distXZ(this.pos, this.homeRoute[0]);
      for (let k = 1; k < this.homeRoute.length; k++) d += distXZ(this.homeRoute[k - 1], this.homeRoute[k]);
      const dw = distXZ(this.pos, this.homeRoute[0]);
      if (d < this.legBest - 0.2) {
        this.legBest = d;
        this.legSince = ctx.time;
      } else if (ctx.time - this.legSince > 0.75 && this.homeRoute.length > 1 && dw <= 1.1 && this.legOpen(ctx, this.pos, this.homeRoute[1])) {
        // (job 3.11) held just short of a waypoint (a body standing on it) with the next leg open: the waypoint is reached
        // (not progress by itself: the clock runs on, and the shorter remaining route counts once it is really walked)
        this.legStart = { ...this.homeRoute[0] };
        this.homeRoute.shift();
      } else if (ctx.time - this.legSince > 0.75) {
        // (job 3.11) an ACTUAL stall — the only thing that blocks a lane. Its waypoint is penalised and tagged with its
        // SIDE of the fire; it re-plans at once, and any open route that avoids every stalled waypoint is taken (also a
        // different line through the same lane). Only when both sides have stalled (or a timed retry stalls) and no such
        // route is left does it wait
        const wp = { ...this.homeRoute[0] };
        const side = this.sideOf(ctx, wp);
        this.penalised.push({ p: wp, until: ctx.time + 4 });
        this.stallLog.push({ wp, side, best: this.legBest });
        const blocker = this.nearestBody(ctx, 2.5);
        if (blocker) {
          this.stallBlockers.push({ id: blocker.id, pos: { ...blocker.pos }, wp });
          this.sideBlockers.set(side, { id: blocker.id, pos: { ...blocker.pos }, wp }); // (job 3.12) kept across retries
        }
        this.homeRoute = null;
        this.homePlanAt = -Infinity;
        const viaPenalised = (r: Vec3[]) => r.some((q) => this.penalised.some((pq) => distXZ(pq.p, q) < 0.6));
        let alt = this.planHome(ctx, this.pos, 0);
        if ((!alt || viaPenalised(alt)) && this.legStart && distXZ(this.pos, this.legStart) > 0.3 && this.legOpen(ctx, this.pos, this.legStart)) {
          const rest = this.planHome(ctx, this.legStart, 0);
          if (rest && !viaPenalised(rest)) alt = [{ ...this.legStart }, ...rest];
        }
        const bothSides = this.stallLog.some((e) => e.side !== side);
        // a timed retry gets one more line through the lane only if the body it stalled against has actually YIELDED
        // (moved ≥ 0.1 m since the retry began: separation is working); otherwise it waits again at once
        const was = blocker ? this.retryFrom.find((b) => b.id === blocker.id) : undefined;
        const yielded = !!blocker && !!was && distXZ(blocker.pos, was.pos) >= 0.1;
        const retrySpent = this.retrying && (this.retryReplans >= 1 || !yielded);
        if (this.retrying) this.retryReplans++;
        if (((!alt || viaPenalised(alt)) && (bothSides || this.retrying)) || retrySpent) {
          const rs = this.routeStart;
          // the first time it backs up to where its route was planned from; a timed retry waits where it stalled
          const at = !this.retrying && rs && !this.burnsPlayerSide(ctx, rs) && this.legOpen(ctx, this.pos, rs) ? { ...rs } : { ...this.pos };
          this.retrying = false;
          this.homeWait = { blockers: [...this.sideBlockers.values()], fireSig: this.fireSig(ctx), retryAt: ctx.time + 3, at };
          return;
        }
        if (alt && !viaPenalised(alt)) {
          this.homeRoute = alt;
          this.legBest = Infinity;
          this.legSince = ctx.time;
        }
      }
    }
    const pen = this.penalised.length;
    this.penalised = this.penalised.filter((q) => q.until > ctx.time);
    if (this.penalised.length < pen) {
      // (job 3.9a) a penalty EXPIRES into a real re-plan from scratch, with no memory of the stall
      this.homeRoute = null;
      this.homePlanAt = -Infinity;
    }
    // (job 3.8) a START in fire (e.g. pushed in) is never a reason for no route: its first leg is the shortest way out
    if (this.burnsPlayerSide(ctx, this.pos)) {
      const out = this.clearOfFire(ctx);
      this.homeRoute = null;
      if (out) this.moveTo(ctx, out, 0.1);
      return;
    }
    if (!this.homeRoute && ctx.time >= this.homePlanAt) {
      this.homeRoute = this.planHome(ctx, this.pos, 0);
      // (job 3.9a) no route from a stalled pose: back up to the start of the blocked leg (a validated clear point) and
      // plan from there
      const back = this.legStart;
      if (!this.homeRoute && back && distXZ(this.pos, back) > 0.3 && this.legOpen(ctx, this.pos, back)) {
        const rest = this.planHome(ctx, back, 0);
        if (rest) this.homeRoute = [{ ...back }, ...rest];
      }
      if (this.homeRoute) {
        this.legStart = { ...this.pos };
        if (!this.penalised.length) this.routeStart = { ...this.pos }; // (job 3.10) the first plan of this trip home
      }
      this.homePlanAt = ctx.time + 0.5;
      if (this.legBest === Infinity) this.legSince = ctx.time; // (a new attempt only; an invalid leg's re-plan keeps the clock)
    }
    if (!this.homeRoute) {
      // no side open: wait at the fire's edge (the integrate boundary stops it there)
      if (this.fireWaitSince < 0) this.fireWaitSince = ctx.time;
      this.moveTo(ctx, this.post, 0.3);
      return;
    }
    this.fireWaitSince = -1;
    const next = this.homeRoute[0];
    this.moveTo(ctx, next, this.homeRoute.length > 1 ? 0.25 : 0.3);
  }
  /** (job 3.10) The identity of the fire round it: hostile patch ids (a patch lit or gone changes it). */
  private fireSig(ctx: SimContext): string {
    return fireField(ctx.physics)
      .views()
      .filter((v) => v.faction !== 'player')
      .map((v) => v.id)
      .join(',');
  }
  /** (job 3.10) The nearest other living body within `within` m (what stands in a stalled leg). */
  private nearestBody(ctx: SimContext, within: number): Actor | null {
    let best: Actor | null = null;
    let bd = within;
    for (const a of ctx.actors) {
      if (a === this || !a.alive()) continue;
      const d = distXZ(a.pos, this.pos);
      if (d < bd) {
        bd = d;
        best = a;
      }
    }
    return best;
  }
  /** (job 3.11) Which side (±1) of the nearest hostile patch's patch → post axis a waypoint lies on. */
  private sideOf(ctx: SimContext, wp: Vec3): number {
    let best: { c: Vec3; r: number } | null = null;
    let bd = Infinity;
    for (const p of this.hostilePatches(ctx)) {
      const d = distXZ(p.c, wp) - p.r;
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    if (!best) return 1;
    const ax = this.post.x - best.c.x;
    const az = this.post.z - best.c.z;
    return ax * (wp.z - best.c.z) - az * (wp.x - best.c.x) >= 0 ? 1 : -1;
  }
  /** Patches that burn the player's side (what an escort keeps out of). */
  private hostilePatches(ctx: SimContext): { c: Vec3; r: number }[] {
    return fireField(ctx.physics)
      .views()
      .filter((v) => v.faction !== 'player')
      .map((v) => ({ c: v.pos, r: v.radius }));
  }
  /** Its court: the courtyard of its boss's fort (inset by its radius), else null (its leash circle applies). */
  private courtRect(ctx: SimContext): { x0: number; z0: number; x1: number; z1: number } | null {
    const boss = this.groupBossId === null ? null : ctx.actors.find((a) => a.id === this.groupBossId);
    const fortId = boss && isBossActor(boss) ? boss.bossInfo().fortId : -1;
    const fort = ctx.level.forts.find((f) => f.id === fortId);
    if (!fort) return null;
    const c = fort.courtyard;
    return { x0: c.min.x + R, z0: c.min.z + R, x1: c.max.x - R, z1: c.max.z - R };
  }
  private inCourt(ctx: SimContext, x: number, z: number): boolean {
    const c = this.courtRect(ctx);
    if (c) return x >= c.x0 && x <= c.x1 && z >= c.z0 && z <= c.z1;
    if (this.held) return onGround(this.held, x, z);
    return Math.hypot(x - this.post.x, z - this.post.z) <= this.curLeash(ctx.time);
  }
  /** A leg of the route is open: every 0.2 m sample is in its court, supported, body-free and not burning. */
  private legOpen(ctx: SimContext, a: Vec3, b: Vec3, fromFire = false): boolean {
    const d = distXZ(a, b);
    const n = Math.max(1, Math.ceil(d / 0.2));
    let from = a;
    let left = !fromFire; // (job 3.9a) an escape may cross the fire it starts in until it first leaves it
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      const q = { x: a.x + (b.x - a.x) * t, y: from.y, z: a.z + (b.z - a.z) * t };
      const burning = this.burnsPlayerSide(ctx, q);
      if (!burning) left = true;
      if (!this.inCourt(ctx, q.x, q.z) || !this.supported(ctx, from, q.x, q.z) || (burning && left)) return false;
      const g = ctx.physics.groundHeight(q.x, q.z, from.y + MOVE.stepHeight + 0.05);
      const y = Number.isFinite(g.y) ? g.y : from.y;
      // body clearance ABOVE step height (a sloped bank or a kerb under the body's edge is walkable ground, not a wall)
      if (!ctx.physics.isFree(bodyBox({ pos: { x: q.x, y: y + MOVE.stepHeight, z: q.z }, radius: R, height: H - MOVE.stepHeight }))) return false;
      from = { x: q.x, y, z: q.z };
    }
    return true;
  }
  /** Waypoints from `from` to its post round hostile fire (ending at the post), or null when no side is open. */
  private planHome(ctx: SimContext, from: Vec3, depth: number): Vec3[] | null {
    const post = this.post;
    const patches = this.hostilePatches(ctx);
    const dx = post.x - from.x;
    const dz = post.z - from.z;
    const L = Math.hypot(dx, dz);
    if (L < 1e-6) return [post];
    const u = { x: dx / L, z: dz / L };
    // the first patch the straight line crosses (with a small margin)
    let first: { c: Vec3; r: number } | null = null;
    let firstT = Infinity;
    for (const p of patches) {
      const t = clamp((p.c.x - from.x) * u.x + (p.c.z - from.z) * u.z, 0, L);
      const ex = from.x + u.x * t - p.c.x;
      const ez = from.z + u.z * t - p.c.z;
      if (Math.hypot(ex, ez) <= p.r + 0.15 && t < firstT) {
        first = p;
        firstT = t;
      }
    }
    if (!first) return this.legOpen(ctx, from, post) ? [post] : null;
    if (depth >= 3) return null;
    let best: Vec3[] | null = null;
    let bestLen = Infinity;
    // (job 3.9a) tangents on more than one axis: the line home from here, the patch → post axis and the here → patch axis
    // (from a pose skewed against the patch's edge the first alone can put both sides outside a narrow court or into
    // the fire)
    const axes: { x: number; z: number }[] = [u];
    for (const [vx, vz] of [
      [post.x - first.c.x, post.z - first.c.z],
      [first.c.x - from.x, first.c.z - from.z],
    ]) {
      const l = Math.hypot(vx, vz);
      if (l > 1e-6 && axes.every((q) => Math.abs(q.x * (vx / l) + q.z * (vz / l)) < 0.999)) axes.push({ x: vx / l, z: vz / l });
    }
    for (const ax of axes)
    for (const s of [1, -1]) {
      const n = { x: -ax.z * s, z: ax.x * s };
      // widen for patches overlapping this one (stacked fire is passed as one blob)
      let d = first.r;
      let along0 = -first.r;
      let along1 = first.r;
      for (const q of patches) {
        if (Math.hypot(q.c.x - first.c.x, q.c.z - first.c.z) > first.r + q.r + 2 * R + 0.6) continue;
        const off = (q.c.x - first.c.x) * n.x + (q.c.z - first.c.z) * n.z;
        const al = (q.c.x - first.c.x) * ax.x + (q.c.z - first.c.z) * ax.z;
        d = Math.max(d, off + q.r);
        along0 = Math.min(along0, al - q.r);
        along1 = Math.max(along1, al + q.r);
      }
      d += R + (this.retrying ? 0.08 : 0.3); // (job 3.11) a timed retry hugs the fire, pressing a body in the lane outward
      const mk = (al: number): Vec3 => ({ x: first!.c.x + n.x * d + ax.x * al, y: from.y, z: first!.c.z + n.z * d + ax.z * al });
      const A = mk(along0 * 0.8);
      const B = mk(along1 * 0.8);
      if (!this.legOpen(ctx, from, A) || !this.legOpen(ctx, A, B)) continue;
      const rest = this.planHome(ctx, B, depth + 1);
      if (!rest) continue;
      let len = distXZ(from, A) + distXZ(A, B);
      let prev = B;
      for (const w of rest) {
        len += distXZ(prev, w);
        prev = w;
      }
      if (this.penalised.some((q) => distXZ(q.p, A) < 0.6 || distXZ(q.p, B) < 0.6)) len += 1000; // (job 3.8) a stalled side: last resort
      if (len < bestLen) {
        bestLen = len;
        best = [A, B, ...rest];
      }
    }
    return best;
  }
  /**
   * (job 3.6) A boss installs a hit filter on its guard: while set, `receiveHit` asks it first and `true` REFUSES the
   * hit (not applied, one `deflect`, nothing else changes). `null` clears it; a full reset (`resetPost`) clears it too.
   */
  setHitFilter(fn: ((hit: HitInfo, ctx: SimContext) => boolean) | null): void {
    this.hitFilter = fn;
  }
  private resetPost(ctx: SimContext): void {
    this.resetTower();
    this.resetDue = false;
    this.clearFireDetour(); // (fix pass 6: a reset empties it directly)
    this.leashStretch.reset();
    if (this.dead) return;
    this.clearRiposte();
    this.abortAttack();
    if (this.action === 'stagger') this.endAction();
    this.health.hp = this.health.max;
    this.poise = HEAVY.poise;
    this.poiseIdle = 0;
    this.stoodDown = false;
    this.fireWaitSince = -1;
    this.homeAfterReset = distXZ(this.pos, this.post) > 0.4; // (job 3.6) the fire-aware walk home
    this.homeRoute = null;
    this.homePlanAt = -Infinity;
    this.legStart = null;
    this.penalised = [];
    this.stallBlockers = [];
    this.homeWait = null;
    this.routeStart = null;
    this.retrying = false;
    this.stallLog = [];
    this.sideBlockers.clear();
    this.legBest = Infinity;
    this.hitFilter = null; // (job 3.6) a full reset clears a boss's filter
    this.escortBoss = null;
    this.flourish = 0; // (job 3.2 B3)
    this.lastKnown = null;
    this.evadeTo = null;
    this.becomeUnaware(ctx);
  }
  private findEscortBoss(ctx: SimContext): Actor | null {
    for (const a of ctx.actors) {
      if (a === this || !a.alive() || a.kind !== 'shogun' || !isBossActor(a)) continue;
      const info = a.bossInfo();
      if (!info.boss || !info.engaged) continue;
      if (a.groupId === this.groupId) return a; // the boss's OWN squad (one melee pool): fort membership alone is not enough
    }
    return null;
  }
  /** Does fire at `q` burn the PLAYER's side (the boss's fire — it does not hurt the escort, but it keeps out of it)? */
  private burnsPlayerSide(ctx: SimContext, q: Vec3): boolean {
    return fireField(ctx.physics).burns(ctx, q, 'player');
  }
  private playerInFire(ctx: SimContext, p: Actor): boolean {
    return this.burnsPlayerSide(ctx, p.pos);
  }
  /**
   * One escort step (true = handled): lit under it → walk out; the player in fire → no token, hold ≥ the band (≥
   * fireClear); no token (or resting after its strike) → hold `holdMin`–`holdMax` m, never inside `crowdMin`; with a
   * token → the ordinary approach and strike (false).
   */
  private escort(ctx: SimContext, p: Actor, boss: Actor, want: number): boolean {
    const E = HEAVY.escort;
    const sq = this.squad!;
    if (this.burnsPlayerSide(ctx, this.pos)) {
      this.giveBackToken(ctx); // an uncommitted token goes back while it evacuates
      const out = this.clearOfFire(ctx);
      if (out) this.moveTo(ctx, out, 0.1);
      this.wantYaw = want;
      return true;
    }
    if (this.playerInFire(ctx, p)) {
      this.releaseMelee();
      this.holdBand(ctx, p, boss);
      this.wantYaw = want;
      return true;
    }
    let hasToken = sq.melee.has(this.id);
    // a STALLED approach (no progress toward the player for 0.6 s, or its step refused by fire) gives an uncommitted token
    // back, with a back-off of tokenRest — the other guard asks at once
    if (hasToken) {
      const d = distXZ(this.pos, p.pos);
      if (d > HEAVY_AI.engageDistance + 0.5) {
        if (d < this.approachBest - 0.25) {
          this.approachBest = d;
          this.approachSince = ctx.time;
        } else if (ctx.time - this.approachSince > 0.6 || this.fireBlocked) {
          this.giveBackToken(ctx);
          hasToken = false;
        }
      } else {
        this.approachBest = d;
        this.approachSince = ctx.time;
        // in range with the token: a strike must be ADMITTED within 0.6 s (a squad reservation may keep denying it)
        if (this.admissionSince < 0) this.admissionSince = ctx.time;
        else if (ctx.time - this.admissionSince > 0.6) {
          this.giveBackToken(ctx);
          hasToken = false;
        }
      }
      if (d > HEAVY_AI.engageDistance + 0.5) this.admissionSince = -1;
    }
    if (!hasToken && (ctx.time < this.escortRestUntil || !sq.requestMelee(this.id))) {
      this.holdBand(ctx, p, boss);
      this.wantYaw = want;
      return true;
    }
    if (!hasToken) {
      // just took it: the approach clock starts now
      this.approachBest = distXZ(this.pos, p.pos);
      this.approachSince = ctx.time;
    }
    void E;
    return false;
  }
  /** An uncommitted token (no wind-up started) goes back; it may not ask again for tokenRest. */
  private giveBackToken(ctx: SimContext): void {
    if (this.action !== 'none' || !this.squad?.melee.has(this.id)) return;
    this.releaseMelee();
    this.escortRestUntil = ctx.time + HEAVY.escort.tokenRest;
    this.approachBest = Infinity;
    this.admissionSince = -1;
  }
  /** The nearest point out of player-burning ground (16 bearings × 0.6–4 m), supported and free. */
  private clearOfFire(ctx: SimContext): Vec3 | null {
    for (const r of [0.6, 1.2, 2, 3, 4]) {
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        const q = { x: this.pos.x + Math.sin(a) * r, y: this.pos.y, z: this.pos.z + Math.cos(a) * r };
        // (job 3.9a) the exit AND its route stay inside the court; the route may cross the fire it starts in only until
        // it has left it — the nearest valid exit wins
        if (this.holdPointOk(ctx, q, false) && (this.groupBossId === null || (this.inCourt(ctx, q.x, q.z) && this.legOpen(ctx, this.pos, q, true)))) return q;
      }
    }
    return null;
  }
  private holdPointOk(ctx: SimContext, q: Vec3, inLeash = true): boolean {
    const g = ctx.physics.groundHeight(q.x, q.z, this.pos.y + MOVE.stepHeight + 0.05);
    if (!Number.isFinite(g.y) || Math.abs(g.y - this.pos.y) > MOVE.stepHeight + 0.05) return false;
    const at = { x: q.x, y: g.y, z: q.z };
    if (hazardAt(ctx.physics, at) || this.burnsPlayerSide(ctx, at)) return false;
    if (!this.inPlay(ctx, at) || this.steer.closed?.(this.pos, at.x, at.z)) return false;
    if (inLeash && (this.held ? !onGround(this.held, at.x, at.z) : distXZ(at, this.post) > this.curLeash(ctx.time))) return false;
    return ctx.physics.isFree(bodyBox({ pos: { x: at.x, y: at.y + 0.05, z: at.z }, radius: R, height: H - 0.1 }));
  }
  /**
   * HOLD: a point `holdMin`–`holdMax` m from the player, preferring the side between the player and the boss, nearest
   * to where it stands (no long walks round the player); kept for 0.6 s while it stays valid (no jitter). With no
   * valid point it stands where it is if that is legal; it never walks closer than `crowdMin`.
   */
  private holdBand(ctx: SimContext, p: Actor, boss: Actor): void {
    const E = HEAVY.escort;
    const tp = p.pos;
    const valid = (q: Vec3) => {
      const d = distXZ(q, tp);
      return d >= E.holdMin - 0.05 && d <= E.holdMax + 0.05 && this.holdPointOk(ctx, q) && this.routeOk(ctx, q, tp);
    };
    // a TIGHT retreat goal (a refined corridor point) is kept while its point and route stay valid: the periodic band
    // search must not discard it and restart the samples from the current radius
    const keepTight = this.holdTight && !!this.holdGoal && distXZ(this.pos, tp) < E.crowdMin && this.holdPointOk(ctx, this.holdGoal) && this.routeOk(ctx, this.holdGoal, tp);
    if (!keepTight && (!this.holdGoal || ctx.time - this.holdGoalAt > 0.6 || !valid(this.holdGoal))) {
      const base = Math.atan2(boss.pos.x - tp.x, boss.pos.z - tp.z);
      const cur = clamp(distXZ(this.pos, tp), E.holdMin, E.holdMax);
      let best: Vec3 | null = null;
      let bestScore = Infinity;
      for (let k = 0; k < 24; k++) {
        const a = base + ((k % 2 ? 1 : -1) * Math.ceil(k / 2) * Math.PI) / 12;
        const dev = (Math.ceil(k / 2) * Math.PI) / 12;
        for (const r of [cur, (E.holdMin + E.holdMax) / 2, E.holdMin, E.holdMax]) {
          const q = { x: tp.x + Math.sin(a) * r, y: this.pos.y, z: tp.z + Math.cos(a) * r };
          const score = distXZ(this.pos, q) + dev * 1.5;
          if (score < bestScore && valid(q)) { // (last: it walks the whole way there)
            bestScore = score;
            best = q;
          }
        }
      }
      this.holdGoal = best;
      this.holdGoalAt = ctx.time;
      this.holdTight = false;
    }
    const d = distXZ(this.pos, tp);
    if (!keepTight && !this.holdGoal && d < E.crowdMin) {
      // no band point (a corridor, a corner): the nearest point at least crowdMin away — shorter and angled retreats —
      // whose ROUTE is clear and never brings it closer to him
      let best: Vec3 | null = null;
      let bestD = Infinity;
      const away = Math.atan2(this.pos.x - tp.x, this.pos.z - tp.z);
      for (const r of [E.crowdMin, E.crowdMin + 0.2, (E.crowdMin + E.holdMin) / 2, E.holdMin]) {
        for (let k = 0; k < 16; k++) {
          const a = away + ((k % 2 ? 1 : -1) * Math.ceil(k / 2) * Math.PI) / 8;
          const q = { x: tp.x + Math.sin(a) * r, y: this.pos.y, z: tp.z + Math.cos(a) * r };
          if (!this.holdPointOk(ctx, q) || !this.routeOk(ctx, q, tp)) continue;
          const dd = distXZ(this.pos, q);
          if (dd < bestD) {
            bestD = dd;
            best = q;
          }
        }
      }
      if (!best) {
        // nothing reaches crowdMin: the safest reachable point farther from him than now
        let far = d;
        let farA = 0;
        for (let r = d + 0.25; r < E.crowdMin - 1e-6; r += 0.25) {
          for (let k = 0; k < 16; k++) {
            const a = away + ((k % 2 ? 1 : -1) * Math.ceil(k / 2) * Math.PI) / 8;
            const q = { x: tp.x + Math.sin(a) * r, y: this.pos.y, z: tp.z + Math.cos(a) * r };
            if (r > far && this.holdPointOk(ctx, q) && this.routeOk(ctx, q, tp)) {
              far = r;
              farA = a;
              best = q;
            }
          }
        }
        // no coarse sample survives (the space ends within 0.25 m): bisect from the CURRENT radius straight away from him
        if (!best) {
          far = d;
          farA = away;
          let lo = d;
          let hi = Math.min(d + 0.25, E.crowdMin);
          for (let it = 0; it < 6; it++) {
            const mid = (lo + hi) / 2;
            const q = { x: tp.x + Math.sin(away) * mid, y: this.pos.y, z: tp.z + Math.cos(away) * mid };
            if (this.holdPointOk(ctx, q) && this.routeOk(ctx, q, tp)) {
              lo = mid;
              best = q;
            } else hi = mid;
          }
          if (best && lo - d < 0.02) best = null; // nothing worth a step
        }
        // refine the LAST sample on its bearing: bisect between the farthest valid radius and the next 0.25 m step
        // (capped at crowdMin), so the retreat ends as far out as the space really allows
        else {
          let lo = far;
          let hi = Math.min(far + 0.25, E.crowdMin);
          for (let it = 0; it < 5; it++) {
            const mid = (lo + hi) / 2;
            const q = { x: tp.x + Math.sin(farA) * mid, y: this.pos.y, z: tp.z + Math.cos(farA) * mid };
            if (this.holdPointOk(ctx, q) && this.routeOk(ctx, q, tp)) {
              lo = mid;
              best = q;
            } else hi = mid;
          }
        }
      }
      this.holdGoal = best;
      this.holdGoalAt = ctx.time;
      this.holdTight = !!best;
    }
    const tol = this.holdTight ? 0.05 : 0.5;
    const gd = this.holdGoal ? distXZ(this.pos, this.holdGoal) : 0;
    if (this.holdGoal && gd > tol) {
      if (this.holdTight) {
        // a short retreat whose straight ROUTE is already validated (routeOk): walk straight at it — the steering's
        // look-ahead would shy away from the wall just behind the point
        const sp = Math.min(walkerSpeed(ctx, this.pos, HEAVY.walkSpeed * this.variance.speed), gd / 0.25);
        this.wish = { x: ((this.holdGoal.x - this.pos.x) / gd) * sp, z: ((this.holdGoal.z - this.pos.z) / gd) * sp };
      } else this.moveTo(ctx, this.holdGoal, 0.4);
    }
  }
  /** The straight route to `q`: supported, free and unburnt every 0.4 m, and never closer to the player than now (−0.3). */
  private routeOk(ctx: SimContext, q: Vec3, tp: Vec3): boolean {
    const len = distXZ(this.pos, q);
    const now = distXZ(this.pos, tp);
    const n = Math.max(1, Math.ceil(len / 0.4));
    let from = this.pos;
    for (let i = 1; i <= n; i++) {
      const s = { x: this.pos.x + ((q.x - this.pos.x) * i) / n, y: this.pos.y, z: this.pos.z + ((q.z - this.pos.z) * i) / n };
      if (distXZ(s, tp) < Math.min(now, HEAVY.escort.crowdMin) - 0.3) return false;
      if (!this.holdPointOk(ctx, s, false) || !this.supported(ctx, from, s.x, s.z)) return false;
      from = s;
    }
    return true;
  }

  private sightStep: { goal: Vec3; player: Vec3 } | null = null;
  private sightRetry = -Infinity;

  private shown(ctx: SimContext, q: Vec3): boolean {
    return inPicture(ctx, { ...q, y: q.y + 0.15 }) && inPicture(ctx, { ...q, y: q.y + H - 0.1 });
  }

  /** A rail or the lip of a stone can hide his feet even inside sword range.
   * Look outwards from his current stance, not from the player. Test the lane
   * of a longer thrust too: sometimes the nearest clear stance is a step back. */
  private visibleStrike(ctx: SimContext, p: Actor) {
    if (!this.grounded || (!this.seen && !this.heard)) return null;
    const away = yawToward(p.pos, this.pos);
    const cam = ctx.input.cameraPos, behind = distXZ(p.pos, cam);
    for (let ring = 1; ring <= 15; ring++) {
      const r = ring * 0.2;
      for (let i = 0; i < 24; i++) {
        const f = forwardFromYaw(away + i * Math.PI / 12);
        const q = { x: this.pos.x + r * f.x, y: this.pos.y, z: this.pos.z + r * f.z };
        const d = distXZ(q, p.pos);
        if (d > HEAVY.thrust.maxRange || !this.shown(ctx, q)) continue;
        // If the player tracks him, a sidestep can hide his feet behind the very
        // same lip again. Require a clear angle from behind the player as well.
        if (d > 0 && behind > 0 && ctx.input.aspect) {
          const back = { x: p.pos.x + (p.pos.x - q.x) * behind / d, y: cam.y, z: p.pos.z + (p.pos.z - q.z) * behind / d };
          if (!ctx.physics.lineOfSight(back, { ...q, y: q.y + 0.15 }) || !ctx.physics.lineOfSight(back, { ...q, y: q.y + H - 0.1 })) continue;
        }
        const chest = { ...q, y: q.y + CHEST };
        if (d >= HEAVY_V2.thrust.minRange) {
          if (!ctx.physics.lineOfSight(chest, { ...p.pos, y: p.pos.y + 1 }) || !this.thrustReaches(ctx, p, q)) continue;
        } else if (d > Math.min(sweepReachAt(0), Math.max(...HEAVY_V2.cleave.reach)) || !clearPath(ctx, chest, p.bounds())) continue;
        let from = this.pos;
        for (let j = 1; j <= ring; j++) {
          const next = { x: this.pos.x + j * 0.2 * f.x, y: q.y, z: this.pos.z + j * 0.2 * f.z };
          if (!this.holdPointOk(ctx, next) || !this.footOk(ctx, from, next)) break;
          if (j === ring) return { goal: q, player: { ...p.pos } };
          from = next;
        }
      }
    }
    return null;
  }

  private stepIntoView(ctx: SimContext, p: Actor): boolean {
    const { goal, player } = this.sightStep!;
    const d = distXZ(goal, this.pos);
    if (!this.fresh || !this.grounded || (!this.seen && !this.heard) || dist3(player, p.pos) > 0.4 ||
        !this.leaps(ctx).length || !this.footOk(ctx, this.pos, goal)) {
      this.sightStep = null;
      return false;
    }
    if (d < 0.03) {
      this.plant();
      // Hold this angle through admission. Never assume a planned sightline is
      // still clear: the player can turn the camera without taking a step.
      if (!this.shown(ctx, this.pos)) this.sightStep = null;
      return false;
    }
    const speed = Math.min(walkerSpeed(ctx, this.pos, HEAVY_V2.walkSpeed * this.variance.speed), d / 0.1);
    const x = (goal.x - this.pos.x) * speed / d, z = (goal.z - this.pos.z) * speed / d;
    const next = { x: this.pos.x + x * ctx.dt, y: this.pos.y, z: this.pos.z + z * ctx.dt };
    if (!this.footOk(ctx, this.pos, next) || !this.holdPointOk(ctx, next)) {
      this.sightStep = null;
      return false;
    }
    this.wish = { x, z };
    return true;
  }

  /** Range + where the player stands; never the same attack three times running. */
  /**
   * HEAVY v2: the attacks his role allows (null = all). An escort of an engaged boss: HEAVY_V2.escortAttacks — plus the
   * cleave (escortVsBerserk) against a target he SEES this tick in Berserk (its published state).
   */
  attackSet(target: Actor | null = null): readonly HeavyAttack[] | null {
    if (!this.escortBoss) return null;
    return target && this.seen && inBerserk(target) ? HEAVY_V2.escortVsBerserk : HEAVY_V2.escortAttacks;
  }
  private choose(ctx: SimContext, p: Actor, dxz: number, off: number): HeavyAttack | null {
    const set = this.attackSet(p);
    const ok = (a: HeavyAttack) => (!set || set.includes(a)) && !(this.history.length >= 2 && this.history[0] === a && this.history[1] === a);
    const t = HEAVY.thrust;
    if (dxz >= HEAVY_V2.thrust.minRange && dxz <= t.maxRange && off <= HEAVY_AI.thrustConeDeg && ok('thrust') && ctx.physics.lineOfSight(this.chest(), { x: p.pos.x, y: p.pos.y + 1, z: p.pos.z }) && this.thrustReaches(ctx, p))
      return 'thrust';
    if (dxz > HEAVY_AI.closeRange + 0.4) return null;
    if (off <= HEAVY_AI.frontDeg) {
      const order: HeavyAttack[] = this.rng.chance(0.5) ? ['cleave', 'sweep'] : ['sweep', 'cleave'];
      return order.find(ok) ?? null;
    }
    if (off <= HEAVY_AI.flankDeg) return ok('sweep') ? 'sweep' : null;
    return null; // behind it: it has to turn first (slowly)
  }

  /**
   * Start `id` at `p` if the squad admits it — a slash slot clear of every squad-mate's landing, then a melee token —
   * for EVERY attack, the shove too. Only once admitted does it end what it was doing (a recovery) and consume a queued
   * shove. Returns whether it started. EVERY attack of his begins here: in a battle never across its edge nor from off his ground,
   * and only in his turn (`owed`: an answer to the player's blows goes first; refused, he stays as he is, guard up, and asks again).
   */
  private startAttack(ctx: SimContext, id: HeavyAttack, p: Actor, owed = id === 'shove'): boolean {
    if (this.holdsBack(ctx)) return false; // (the player's Berserk; before the turn is asked for)
    if (this.leap || ctx.time < this.leapLandUntil - 1e-9) return false; // (nor in a leap or just after one: the punish window)
    if (this.bound(ctx) && (this.keeps || this.towerWatching || !this.inPlay(ctx, this.pos) || edgeBetween(ctx, this, p) || this.strayed(ctx))) return false;
    // NOTHING of his STARTS while he slides off a trunk / ward top (an attack or a queued riposte waits for real ground;
    // a riposte whose window has passed by then is simply dropped)
    if (this.topExit) return false;
    const def = HEAVY_ATTACKS[id];
    const landAt = ctx.time + def.telegraph;
    const sq = this.squad!;
    if (this.escortBoss && this.playerInFire(ctx, p)) return false; // an escort never STARTS a strike on a player in fire
    if (!sq.canSlash(this.id, landAt)) return false;
    if (!this.myTurn(ctx, def.telegraph, owed, p)) return false;
    if (!sq.requestMelee(this.id)) return false;
    sq.reserveSlash(this.id, landAt);
    // (the thrust's cut comes after its lunge, inside the ticks he stands planted)
    this.fresh = false;
    this.sightStep = null;
    const latest = landAt + def.active + (id === 'thrust' ? HEAVY_V2.thrust.cut.ticks * FIXED_DT : 0) + 0.1;
    sq.turn?.begin(this.id, ctx.time, latest);
    this.gallery?.committed(this.id, ctx.time, latest);
    this.admissionSince = -1;
    this.endAction();
    if (id === 'shove') {
      this.clearRiposte();
      this.lightHits = [];
      this.riposteStepped = 0;
    }
    if (id === 'sweep' || id === 'cleave') {
      this.swingStepped = 0;
      this.sweepPrevDeg = null;
    }
    this.attack = def;
    this.action = 'windup';
    this.plant();
    this.actionT = 0;
    this.hitOnce = new HitOnce();
    this.wantYaw = yawToward(this.pos, p.pos);
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: def.telegraphKind, duration: def.telegraph });
    return true;
  }

  private runAction(ctx: SimContext): void {
    const dt = ctx.dt;
    this.actionT += dt;
    const a = this.attack;
    const p = this.target(ctx);
    switch (this.action) {
      case 'windup': {
        if (!a) return this.endAction();
        if (p) this.wantYaw = yawToward(this.pos, p.pos); // tracks at the wind-up turn rate (integrate)
        if (a.id === 'shove') this.riposteStep(ctx, p);
        else if (a.id === 'sweep' || a.id === 'cleave') this.swingStep(ctx, p, a);
        if (this.actionT >= a.telegraph - 1e-9) {
          this.action = 'active';
          this.actionT = 0;
          this.attackYaw = this.yaw; // locked from here
          if (a.id === 'thrust') {
            // the lunge runs in integrate (kinematic, sub-stepped) and sweeps the blade every step
            this.lungeTime = HEAVY.thrust.active;
            this.thrustFrame = 0;
            this.thrustDepth = HEAVY_V2.thrust.depths[0];
            this.lunged = 0;
            this.lungeStopped = false;
            this.thrustCutT = -1;
            this.thrustLedger.clear();
            this.thrustPlan = this.planThrust(ctx);
            this.thrustT0 = ctx.time;
          } else this.strikeFrame(ctx, true);
        }
        break;
      }
      case 'active': {
        if (!a) return this.endAction();
        if (a.id === 'thrust') {
          // THE SLICE: the lunge carries no blade; from its stop he plants and cuts (k = 1 on the first planted tick)
          // (SIM time, not ticks: hit-stop and slow motion scale dt) — k = t / FIXED_DT, the cut when k crosses contactTick
          const C = HEAVY_V2.thrust.cut;
          const before = Math.max(0, this.thrustCutT);
          if (this.thrustCutT < 0) {
            if (this.lungeTime <= 0 || this.lungeStopped) {
              this.stopLunge();
              this.thrustCutT = ctx.dt;
            }
          } else this.thrustCutT += ctx.dt;
          if (this.thrustCutT >= 0) {
            const tc = C.contactTick * FIXED_DT - 1e-6;
            if (before < tc && this.thrustCutT >= tc) this.thrustCut(ctx, a);
            if (this.thrustCutT >= C.ticks * FIXED_DT - 1e-6) this.toRecover(a);
          }
        } else if (this.actionT < a.active - 1e-9) this.strikeFrame(ctx, false);
        else this.toRecover(a);
        break;
      }
      case 'recover': {
        if (!a) return this.endAction();
        // a spammer during its recovery gets shoved out (that is the shove's point) — once the squad admits it
        if (this.shoveUntil >= ctx.time && p && distXZ(this.pos, p.pos) <= RIPOSTE_START && this.startAttack(ctx, 'shove', p)) return;
        if (this.actionT >= recoverOf(a) - 1e-9) {
          const wasShove = a.id === 'shove';
          this.endAction();
          this.cooldown = wasShove ? 0 : HEAVY.attackCooldown * this.variance.cooldown;
          // after the shove: follow with a thrust if the range fits (and the squad admits it). Shove → thrust is ONE
          // sequence: an escort's token rest starts after the thrust's recovery, not between the two
          // (HEAVY-GUARD: the riposte's recovery is a recovery like any other — no shove → thrust follow-up any more)
          const followed = false;
          if (this.escortBoss && !followed) this.escortRestUntil = ctx.time + HEAVY.escort.tokenRest; // back to the band before asking again
        }
        break;
      }
      case 'stagger': {
        if (this.buckled && this.actionT >= KNOCKDOWN.heavyBuckle - 1e-9) {
          // a leg-sweep buckle: back up, poise unchanged
          this.buckled = false;
          this.endAction();
          this.cooldown = HEAVY.attackCooldown * this.variance.cooldown;
        } else if (!this.buckled && this.actionT >= HEAVY.staggerTime - 1e-9) {
          this.poise = HEAVY.poise;
          this.poiseIdle = Infinity;
          this.endAction();
          this.cooldown = HEAVY.attackCooldown * this.variance.cooldown;
        }
        break;
      }
      case 'none':
        break;
    }
  }

  /** The strike is over: recovery starts, the token is released, nothing of the lunge survives. */
  private toRecover(a: AttackDef): void {
    this.action = 'recover';
    this.plant();
    this.actionT = 0;
    this.history = [a.id, ...this.history].slice(0, 2);
    this.releaseMelee();
    this.stopLunge();
  }

  private stopLunge(): void {
    this.lungeTime = 0;
    this.lungeStopped = false;
    this.lungeVel = { x: 0, z: 0 };
    this.vel.x = 0;
    this.vel.z = 0;
  }

  private endAction(): void {
    this.action = 'none';
    this.actionT = 0;
    this.attack = null;
    this.stopLunge();
  }
  /** His battle has no ground and falls asleep (enemies/battle.ts): an open warning and a riposte he is owed are over at once, and the turn is
   *  free. A strike that has begun still lands. */
  callOff(ctx: SimContext): void {
    this.clearRiposte();
    this.clearClimb();
    if (this.action === 'windup') this.abortAttack();
    if (this.leap?.phase === 'flight') this.comeDown(ctx, this.leap);
    this.dropLeap();
    this.settleTurn(ctx);
  }
  /** An attack cut short (stagger, death, poise break, player lost): its slot and token go back, the body stops. */
  private abortAttack(): void {
    if (this.attack && (this.action === 'windup' || this.action === 'active')) this.squad?.cancelSlash(this.id);
    this.releaseMelee();
    this.stopLunge();
    if (this.leap?.phase !== 'flight') this.leap = null; // (a crouch is over with it; a flight is not)
    if (this.action !== 'stagger') this.endAction();
  }
  private releaseMelee(): void {
    this.squad?.releaseMelee(this.id);
    this.admissionSince = -1; // a released token ends any admission wait (the next one starts its own clock)
  }

  /** HEAVY v2 fix pass: the thrust's displayed active frame (0 on its first tick) and that frame's blade depth. */
  private thrustFrame = 0;
  private thrustDepth: number = HEAVY_V2.thrust.depths[0];
  /** The displayed active frame's progress through the depth table (thrustDepthAt(thrustP()) = this frame's depth). */
  thrustP(): number {
    return this.thrustFrame / (HEAVY_V2.thrust.depths.length - 1);
  }
  private chest(): Vec3 {
    return { x: this.pos.x, y: this.pos.y + CHEST, z: this.pos.z };
  }

  /** The current strike's volumes. */
  wedgeFor(id: HeavyAttack): Wedge {
    const yaw = this.action === 'active' ? this.attackYaw : this.yaw;
    if (id === 'shove') {
      const c = this.chest();
      return { ...facingWedge(c, yaw, HEAVY_GUARD.riposte.radius, HEAVY_GUARD.riposte.arcDeg, 0), yMin: this.pos.y, yMax: this.pos.y + H };
    }
    const c = { x: this.pos.x, y: this.pos.y + WAIST, z: this.pos.z };
    return { ...facingWedge(c, yaw, HEAVY.sweep.radius, HEAVY.sweep.arcDeg, 0), yMin: c.y - HEAVY.sweep.halfHeight, yMax: c.y + HEAVY.sweep.halfHeight };
  }
  lineFor(id: HeavyAttack): { a: Vec3; b: Vec3; radius: number } {
    const yaw = this.action === 'active' ? this.attackYaw : this.yaw;
    const f = forwardFromYaw(yaw);
    const c = this.chest();
    if (id === 'thrust') {
      // during the wind-up: the whole lane; while lunging: the blade ahead of the body
      const reach = (this.action === 'active' ? this.thrustDepth : HEAVY_V2.thrust.depths[HEAVY_V2.thrust.depths.length - 1]) - HEAVY.thrust.halfWidth;
      const len = this.action === 'active' ? reach : HEAVY_V2.thrust.lunge + reach;
      return { a: c, b: { x: c.x + f.x * len, y: c.y, z: c.z + f.z * len }, radius: HEAVY.thrust.halfWidth };
    }
    // cleave: a narrow line from the body to `length` ahead, chest height down to the ground (radius covers it)
    const y = this.pos.y + 0.9;
    // HEAVY v2: to the blade's reach this tick (the renderer's profile), half-width 0.55
    const reach = this.action === 'active' && this.attack?.id === 'cleave' ? lerpTable(HEAVY_V2.cleave.p, HEAVY_V2.cleave.reach, clamp(this.actionT / HEAVY.cleave.active, 0, 1)) : Math.max(...HEAVY_V2.cleave.reach);
    return { a: { x: this.pos.x + f.x * 0.3, y, z: this.pos.z + f.z * 0.3 }, b: { x: this.pos.x + f.x * reach, y, z: this.pos.z + f.z * reach }, radius: HEAVY_V2.cleave.halfWidth };
  }

  // ---------------------------------------------------------------- the thrust's lunge (B1 / B3 / S1 / S3)
  /** Can the lunge step from `from` to `next`? Leash, bodies (a dodging player passes), support under the CENTRE, hazards. */
  private lungeOk(ctx: SimContext, from: Vec3, next: Vec3, bodies = true, leashAllow: number = HEAVY.thrust.lunge): boolean {
    // (in a battle its ground is the bound, not the leash: `supported` below refuses the step over its edge)
    if (!this.held && distXZ(next, this.post) > this.curLeash(ctx.time) + leashAllow + 1e-6) return false; // (the thrust's leash allowance as before; footwork passes 0)
    // an escort's thrust stops at the boss's fire (selection and every lunge substep; a committed tell may then whiff)
    // (also when it already stands in fire — a patch lit under an active lunge stops it at once)
    if (this.escortBoss && this.burnsPlayerSide(ctx, { x: next.x, y: from.y, z: next.z })) return false;
    if (bodies) {
      for (const o of ctx.actors) {
        if (o === this || !o.alive() || passesThroughBodies(o)) continue;
        const ob = o.bounds();
        if (ob.max.y <= next.y || ob.min.y >= next.y + H) continue;
        if (distXZ(o.pos, next) < R + (ob.max.x - ob.min.x) / 2 - 1e-6) return false;
      }
    }
    return this.supported(ctx, from, next.x, next.z);
  }

  /**
   * THE footing rule for every move it makes (walk, separation push, lunge): the ground under the proposed CENTRE is at
   * most a step below (a gap whose far edge a footprint corner would touch is a drop), and it is not a hazard.
   */
  private supported(ctx: SimContext, from: Vec3, x: number, z: number): boolean {
    if (this.steer.closed?.(from, x, z)) return false; // (the edge of an unwon battle's ground: no step of his crosses it)
    if (this.stretchBars(ctx, from, x, z)) return false;
    const g = ctx.physics.groundHeight(x, z, from.y + MOVE.stepHeight + 0.05);
    if (!Number.isFinite(g.y)) return false;
    if (from.y - g.y > STEP_DOWN && !this.downSlope(ctx, from, x, z, g.y) && !this.downStair(ctx, from, x, z, g.y, !!g.solid)) return false;
    if (hazardAt(ctx.physics, { x, y: g.y, z })) return false;
    if (onCapAt(ctx.physics, x, g.y, z, R, H)) return false; // (#470: the full footprint on a slideTop cap — the shared probe, not the centre sample)
    // its FOOTPRINT, not only its centre: never into a hazard zone its body was not already in
    const next = bodyBox({ pos: { x, y: g.y, z }, radius: R, height: H });
    const now = bodyBox({ pos: from, radius: R, height: H });
    for (const k of ['killVolume', 'deepWater'] as const) if (ctx.physics.inZone(next, k) && !ctx.physics.inZone(now, k)) return false;
    return true;
  }

  /**
   * (the river bank, the user's find) A step the drop rule refused, looked at again. On a bank his square box RESTS on
   * the uphill side of its footprint, up to R√2 × tan(walk limit) above the ground under his centre, so every step down
   * the slope read as a drop and he stood at the edge. The step is allowed when (a) he RESTS ON A SLOPE, not over a ledge:
   * from under his centre out to his footprint's corners the ground rises with no step steeper than a walkable slope
   * (sampled every 0.1 m in eight directions — a ledge's face fails it and the old rule stands) and NO SOLID carries any
   * part of his footprint (terrain banks only); (b) the ground under the
   * step is at most STEP_DOWN below the ground under his centre; and (c) that ground falls no steeper than a player can
   * walk (MAX_WALK_SLOPE_DEG, + 5 cm). Only steps the drop rule refused are looked at again: level ground and stairs are
   * unchanged.
   */
  private downSlope(ctx: SimContext, from: Vec3, x: number, z: number, gy: number): boolean {
    const g0 = this.slopeRest(ctx, from);
    if (g0 === null) return false; // (a)
    const drop = g0 - gy;
    if (drop > STEP_DOWN) return false; // (b)
    return drop <= Math.hypot(x - from.x, z - from.z) * WALK_TAN + 0.05; // (c)
  }

  /**
   * A step the drop rule and the bank rule refused, looked at once more: DOWN A BUILT STAIR. His box rests on the tread behind his centre, so
   * on treads shorter than his radius the next one lies two risers under his feet. Allowed when his centre is over a SOLID (a tread: a bank's
   * terrain is downSlope's) at most a step under his feet (a), the ground at the step and half way to it is at most a step lower again (b, c),
   * and all of it, from his feet to the step, falls no steeper than he can walk (d). That is measured over the half of his body behind his
   * centre too: one tick's step is 6 cm, and a whole riser on it would be a cliff. A ledge of more than STEP_DOWN in one piece fails (b).
   */
  /**
   * (built box stairs, Summer's ruined tower: 0.25 m × 0.40 m treads) A step down refused by the corner drop rule and not on a
   * terrain bank (`downSlope`): on built steps with tread depth < R (0.50 m), his uphill footprint corner rests up to two treads
   * above his centre. Allowed when every 0.25 m sample from his uphill footprint edge across his centre to `(x, z)` drops by at
   * most STEP_DOWN (0.45 m) per sample, and the overall drop from `from.y` to `gy` stays within a walkable slope (<= 50°).
   * A sheer 0.60 m or 1.00 m plinth fails the single-sample <= STEP_DOWN check on its edge and stays refused.
   */
  private downStair(ctx: SimContext, from: Vec3, x: number, z: number, gy: number, endSolid: boolean): boolean {
    const dx = x - from.x, dz = z - from.z, d = Math.hypot(dx, dz);
    if (d < 1e-6) return false;
    // A built stair ends on a solid tread or on a flat floor (never stepping off a solid deck onto a steep terrain bank)
    if (!endSolid && ctx.physics.terrain && ctx.physics.terrain.slopeDeg(x, z) > 15) return false;
    const ux = dx / d, uz = dz / d;
    if (from.y - gy > (R + d) * WALK_TAN + 0.05) return false; // overall slope <= 50°
    // Walk from the uphill footprint edge (-R) through centre (0) to the probe (+d) in <= 0.25 m steps: every drop must be <= STEP_DOWN,
    // and every intermediate tread (before landing at the bottom) must be a solid step.
    const total = R + d, n = Math.max(2, Math.ceil(total / 0.25));
    let prevY = from.y;
    for (let i = 1; i <= n; i++) {
      const s = -R + (total * i) / n;
      const h = i === n ? { y: gy, solid: endSolid } : ctx.physics.groundHeight(from.x + ux * s, from.z + uz * s, prevY + 0.05);
      if (!Number.isFinite(h.y) || prevY - h.y > STEP_DOWN) return false;
      if (i < n && !h.solid) return false;
      prevY = h.y;
    }
    return true;
  }

  /** The ground under his centre if his body rests on a walkable slope there (not over a ledge), else null. Cached per
   *  pose and tick: the steering asks for many steps from one pose. */
  private slopeRestKey = { t: NaN, x: NaN, y: NaN, z: NaN, g: null as number | null };
  private slopeRest(ctx: SimContext, from: Vec3): number | null {
    const k = this.slopeRestKey;
    if (k.t === ctx.time && k.x === from.x && k.y === from.y && k.z === from.z) return k.g;
    k.t = ctx.time;
    k.x = from.x;
    k.y = from.y;
    k.z = from.z;
    k.g = null;
    const g0 = ctx.physics.groundHeight(from.x, from.z, from.y + 0.05).y;
    if (!Number.isFinite(g0)) return null;
    const rest = from.y - g0;
    if (rest < -1e-6 || rest > R * Math.SQRT2 * WALK_TAN + 0.02) return null;
    // TERRAIN BANKS ONLY (the heavy reviewer's corner): if any SOLID's top carries any part of his footprint at his rest
    // height, the old rule stands — a box has edges, and an edge is a ledge (the rays below could miss a corner between
    // them). A riverbank is terrain.
    const under = box3(from.x - R, from.y - 0.03, from.z - R, from.x + R, from.y + 0.02, from.z + R);
    for (const sd of ctx.physics.querySolids(under)) if (sd.box.max.y >= from.y - 0.03 && sd.box.max.y <= from.y + 0.02) return null;
    const STEP = 0.1;
    const reach = R * Math.SQRT2;
    for (let d = 0; d < 8; d++) {
      const ux = Math.sin((d * Math.PI) / 4);
      const uz = Math.cos((d * Math.PI) / 4);
      const lim = d % 2 ? reach : R;
      let prev = g0;
      for (let r = STEP; r <= lim + 1e-6; r += STEP) {
        const g = ctx.physics.groundHeight(from.x + ux * r, from.z + uz * r, from.y + 0.05).y;
        if (!Number.isFinite(g)) return null;
        if (Math.abs(g - prev) > STEP * WALK_TAN + 0.02) return null; // a face, not a slope
        prev = g;
      }
    }
    k.g = g0;
    return g0;
  }

  /** Is its body (at its current pose) now in a kill volume / deep water that it was not in at `before`? */
  private enteredHazard(ctx: SimContext, before: Vec3): boolean {
    const now = this.bounds();
    const was = bodyBox({ pos: before, radius: R, height: H });
    for (const k of ['killVolume', 'deepWater'] as const) if (ctx.physics.inZone(now, k) && !ctx.physics.inZone(was, k)) return true;
    return false;
  }

  /** Would a thrust from here reach `p` along a supported path (the same predicate as the lunge)? */
  private thrustReaches(ctx: SimContext, p: Actor, from = this.pos): boolean {
    const f = forwardFromYaw(yawToward(from, p.pos));
    const pb = p.bounds();
    const pr = (pb.max.x - pb.min.x) / 2;
    const d = distXZ(from, p.pos);
    const limit = Math.min(HEAVY_V2.thrust.lunge, Math.max(0, d - R - pr));
    let travel = 0;
    let at = { ...from };
    while (travel < limit - 1e-9) {
      const s = Math.min(HEAVY_AI.lungeSubstep, limit - travel);
      const next = { x: at.x + f.x * s, y: at.y, z: at.z + f.z * s };
      if (!this.lungeOk(ctx, at, next, false)) break;
      const g = ctx.physics.groundHeight(next.x, next.z, at.y + MOVE.stepHeight + 0.05);
      // a rise it cannot mount (more than a step), or no room for its body at the stepped foot, ends the path
      if (g.y - at.y > MOVE.stepHeight + 1e-6) break;
      // (the body above a step's height must be free: a taller rise, a low beam or a wall stops it; a mountable step does not)
      const foot = Math.max(at.y, g.y) + MOVE.stepHeight + 0.01;
      if (!ctx.physics.isFree(bodyBox({ pos: { x: next.x, y: foot, z: next.z }, radius: R, height: H - MOVE.stepHeight - 0.05 }))) break;
      at = { x: next.x, y: g.y, z: next.z };
      travel += s;
    }
    return d <= travel + HEAVY_V2.thrust.depths[HEAVY_V2.thrust.depths.length - 1] + pr; // the full extension's far end (radius included)
  }

  /**
   * One step of the lunge: dashSpeed × min(dt, time left), in ≤ lungeSubstep sub-steps, each checked with lungeOk and
   * moved through physics; the 5 m budget counts ACTUAL displacement. Stops for good at a body, a wall, a drop, a hazard
   * or the leash. The blade is swept from where the step started to where it ended (+ reach) — every step, the last too.
   */
  private lungeStep(ctx: SimContext): void {
    const dt = ctx.dt;
    // HEAVY v2 fix pass: the blade's sample is THIS displayed active frame's (frame 0 → 2.254 m), taken before the
    // frame advances; the body's travel is accounted separately (lunged)
    const D = HEAVY_V2.thrust.depths;
    this.thrustFrame = clamp(Math.round((HEAVY.thrust.active - this.lungeTime) / dt), 0, D.length - 1);
    this.thrustDepth = D[this.thrustFrame];
    const h = Math.min(dt, this.lungeTime);
    this.lungeTime -= h;
    if (this.lungeTime <= 1e-9) this.lungeTime = 0;
    const f = forwardFromYaw(this.attackYaw);
    const speed = HEAVY_V2.thrust.lunge / HEAVY.thrust.active;
    const want = Math.max(0, Math.min(speed * h, HEAVY_V2.thrust.lunge - this.lunged));
    const start = { ...this.pos };
    const n = Math.max(1, Math.ceil(want / HEAVY_AI.lungeSubstep - 1e-9));
    const s = want / n;
    for (let i = 0; i < n && s > 1e-9; i++) {
      const next = { x: this.pos.x + f.x * s, y: this.pos.y, z: this.pos.z + f.z * s };
      if (!this.lungeOk(ctx, this.pos, next)) {
        this.lungeStopped = true;
        break;
      }
      const before = { ...this.pos };
      const body: Body = { pos: this.pos, vel: { x: (f.x * s) / dt, y: 0, z: (f.z * s) / dt }, radius: R, height: H };
      const c = ctx.physics.moveAndCollide(body, dt, { wasGrounded: this.grounded, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
      this.grounded = c.grounded;
      if (this.enteredHazard(ctx, before)) {
        // the RESOLVED pose (after wall resolution) must not enter a hazard its body was not in: roll the substep back
        this.pos.x = before.x;
        this.pos.y = before.y;
        this.pos.z = before.z;
        this.lungeStopped = true;
        break;
      }
      const moved = distXZ(before, this.pos);
      this.lunged += moved;
      if (c.walls.length || moved < s * 0.5) {
        this.lungeStopped = true; // a wall ends the lunge
        break;
      }
    }
    if (this.lunged >= HEAVY_V2.thrust.lunge - 1e-6) this.lungeTime = 0;
    this.lungeVel = { x: (this.pos.x - start.x) / dt, z: (this.pos.z - start.z) / dt };
    // THE SLICE (rule B, final form: boss/shared/runledger): MAIN's RUN WITH ONLY THE DAMAGE TAKEN OUT — main's blade this
    // frame (this step's start chest → this displayed frame's tip, the line from his chest), in main's order with main's
    // one hit per body: a body the receiver would REFUSE gets main's exact delivery and is spared by the finisher; one main
    // would have LANDED on is withheld for the cut. A body under its plan footprint it never touches (a jump over the
    // blade) is spared.
    {
      const c = this.chest();
      const reach = this.thrustDepth - HEAVY.thrust.halfWidth;
      const from = { x: start.x, y: start.y + CHEST, z: start.z };
      const tip = { x: c.x + f.x * reach, y: c.y, z: c.z + f.z * reach };
      const hostile = hostileTo(this.faction);
      const L = this.thrustLedger;
      for (const t of ctx.actors) if (t !== this && t.alive() && hostile(t) && planCovers(from, tip, HEAVY.thrust.halfWidth, t.bounds())) L.planned.add(t.id);
      for (const t of targetsInCapsule(ctx, from, tip, HEAVY.thrust.halfWidth, hostile, { origin: c })) {
        L.touched.add(t.id);
        if (!this.hitOnce.first(t.id)) continue;
        // main's delivery, CONDITIONAL: every gate as on main (the receiver's refusals, an encounter gate on the receiver
        // — the Empress's contact spacing, which stamps on an admitted attempt as main's hit did), only a landing withheld
        const a = this.attack!;
        const hp0 = t.hp();
        const r = deliverHit(ctx, t, { ...makeHit(this, t, { kind: 'enemySlash', heavy: true, damage: a.damage, knockback: a.knockback }), conditional: true });
        if (t.hp() < hp0 || r.applied) RUN_LEDGER_STATS.landedDuringRun++;
        if (r.withheld) L.withheld.add(t.id);
        else {
          RUN_LEDGER_STATS.refusedDuringRun++;
          L.refused.add(t.id);
        }
      }
    }
  }

  /** THE SLICE's plan, made as the lunge starts: the lane he is to run and the stop predicted there (the first solid
   *  along the line at chest height, else the full lunge). */
  private planThrust(ctx: SimContext): { lane: { a: Vec3; b: Vec3 }; stop: Vec3 } {
    const f = forwardFromYaw(this.attackYaw);
    const c = this.chest();
    const L = HEAVY_V2.thrust.lunge;
    const far = HEAVY_V2.thrust.depths[HEAVY_V2.thrust.depths.length - 1] - HEAVY.thrust.halfWidth;
    const hit = ctx.physics.raycast(c, { x: c.x + f.x * L, y: c.y, z: c.z + f.z * L });
    const run = hit ? Math.max(0, hit.t * L - (R + 0.05)) : L;
    return {
      lane: { a: c, b: { x: c.x + f.x * (L + far), y: c.y, z: c.z + f.z * (L + far) } },
      stop: { x: this.pos.x + f.x * run, y: this.pos.y, z: this.pos.z + f.z * run },
    };
  }
  private thrustPlan: { lane: { a: Vec3; b: Vec3 }; stop: Vec3 } | null = null;
  /** THE SLICE's run record (rule B, final form). */
  private readonly thrustLedger = new RunLedger();
  /** Seconds since the lunge stopped (−1 while lunging; one dt on the first planted tick). */
  private thrustCutT = -1;
  /** k: the finisher's tick from the stop (−1 while lunging; 1 on the first planted tick at normal speed). */
  get thrustCutK(): number {
    return this.thrustCutT < 0 ? -1 : Math.floor(this.thrustCutT / FIXED_DT + 1e-6);
  }
  /** The finisher's region from `at`: THE OLD THRUST's OWN CAPSULE at its full extension (the Lead's ruling) — from his chest
   *  along his locked heading to the tip (the reach 2.65 m less the radius), radius the thrust's half-width: a tight cut
   *  down that line, never wider than the attack it replaces. */
  thrustCutCapsule(at: Vec3 = this.pos, depth: number = HEAVY_V2.thrust.cut.reach): { a: Vec3; b: Vec3; radius: number } {
    const f = forwardFromYaw(this.attackYaw);
    const c = { x: at.x, y: at.y + CHEST, z: at.z };
    const tip = depth - HEAVY.thrust.halfWidth;
    return { a: c, b: { x: c.x + f.x * tip, y: c.y, z: c.z + f.z * tip }, radius: HEAVY.thrust.halfWidth };
  }
  /** THE SLICE's cut: the wedge at his ACTUAL stop ∩ (the lane ∪ the wedge at the predicted stop). */
  /** Sim time the lunge began (the old blade's frames count from it). */
  private thrustT0 = 0;
  /** The old blade's depth at this moment of the thrust (its frames: HEAVY_V2.thrust.depths, then full extension). */
  private thrustDepthNow(ctx: SimContext): number {
    const D = HEAVY_V2.thrust.depths;
    return D[clamp(Math.round((ctx.time - this.thrustT0) / FIXED_DT), 0, D.length - 1)];
  }
  private thrustCut(ctx: SimContext, a: AttackDef): void {
    // (the invariant: never a hit main would not have made) the cut reaches no farther than main's blade did at this tick —
    // an early stop's contact falls inside the old blade's extension frames
    const k = this.thrustCutCapsule(this.pos, this.thrustDepthNow(ctx));
    const f = forwardFromYaw(this.attackYaw);
    ctx.events.emit('swipe', { ownerId: this.id, pos: { ...k.a }, dir: { x: f.x, y: 0, z: f.z }, planeNormal: swipePlaneNormal({ x: f.x, y: 0, z: f.z }, 30), radius: HEAVY_V2.thrust.cut.reach, arc: deg(HEAVY_V2.thrust.cut.arcDeg), comboIndex: 0, air: false });
    const plan = this.thrustPlan;
    const hostile = hostileTo(this.faction);
    const lane = new Set(plan ? targetsInCapsule(ctx, plan.lane.a, plan.lane.b, HEAVY.thrust.halfWidth, hostile).map((t) => t.id) : []);
    const pk = plan ? this.thrustCutCapsule(plan.stop) : null;
    const predicted = new Set(pk ? targetsInCapsule(ctx, pk.a, pk.b, pk.radius, hostile).map((t) => t.id) : []);
    for (const t of targetsInCapsule(ctx, k.a, k.b, k.radius, hostile, { origin: k.a })) {
      if (!lane.has(t.id) && !predicted.has(t.id)) continue;
      // ONLY a body main's blade would have LANDED on during the run (withheld) — still in the cut at contact. Anyone else
      // (refused during the run, passed over / under, or never reached: one who walks in after the stop, when main's
      // blade was gone) is never cut: the slice never hits anyone main would not have hit
      if (!this.thrustLedger.withheld.has(t.id) || this.thrustLedger.spared(t.id)) continue;
      deliverHit(ctx, t, makeHit(this, t, { kind: 'enemySlash', heavy: true, damage: a.damage, knockback: a.knockback }));
    }
  }

  // ---------------------------------------------------------------- drop-attack response (S7)
  /**
   * A visible drop attack whose landing ring covers it: an UNCOMMITTED heavy steps (walk speed) to the nearest valid
   * point outside the ring (leash, walls, footing, hazards respected). A committed one (wind-up / strike / recovery /
   * stagger) takes it. Nothing happens merely because the player is airborne.
   */
  private endEvade(ctx: SimContext): void {
    this.evadeTo = null;
    this.evadeRearmAt = ctx.time + HEAVY_AI.evadeRearm;
    this.lastDive = ''; // a new dive from the same spot after the re-arm is a new dive
  }

  private onDropStart(ctx: SimContext, e: { ownerId: number; from: Vec3; to: Vec3; radius: number; duration: number }): void {
    if (this.dead || this.action !== 'none' || this.aware !== 'alert' || this.keeps) return;
    if (ctx.time < this.evadeRearmAt || this.evadeTo) return;
    const key = `${e.ownerId}:${e.from.x.toFixed(2)},${e.from.y.toFixed(2)},${e.from.z.toFixed(2)}`;
    if (key === this.lastDive) return; // one reaction per dive
    // only a living hostile it can perceive: the dive's origin in a clear line from its chest, or the player it sees
    const owner = ctx.actors.find((a) => a.id === e.ownerId);
    if (!owner || !owner.alive() || owner.faction === this.faction || this.edge(ctx, owner)) return;
    const seesOwner = (owner === ctx.player && this.seen) || ctx.physics.lineOfSight(this.chest(), e.from);
    if (!seesOwner) return;
    if (distXZ(this.pos, e.to) >= e.radius + R) return; // a dive whose ring misses it is not this dive's reaction
    const out = e.radius + R + HEAVY_AI.evadeMargin;
    let ax = this.pos.x - e.to.x;
    let az = this.pos.z - e.to.z;
    if (Math.hypot(ax, az) < 1e-3) {
      const f = forwardFromYaw(this.yaw);
      ax = -f.x;
      az = -f.z;
    }
    const base = Math.atan2(ax, az);
    let best: Vec3 | null = null;
    let bestD = Infinity;
    for (const k of [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6]) {
      const yaw = base + (k * Math.PI) / 6;
      const c = { x: e.to.x + Math.sin(yaw) * out, y: this.pos.y, z: e.to.z + Math.cos(yaw) * out };
      if (this.held ? !onGround(this.held, c.x, c.z) : distXZ(c, this.post) > this.curLeash(ctx.time)) continue;
      if (!this.supported(ctx, this.pos, c.x, c.z)) continue;
      if (!ctx.physics.lineOfSight({ x: this.pos.x, y: this.pos.y + 0.6, z: this.pos.z }, { x: c.x, y: this.pos.y + 0.6, z: c.z })) continue;
      const d = distXZ(this.pos, c);
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    if (!best) return;
    this.lastDive = key; // recorded only once it actually evades this dive
    this.evadeTo = best;
    this.evadeUntil = ctx.time + e.duration + 0.6;
  }

  private strikeFrame(ctx: SimContext, first: boolean): void {
    const a = this.attack!;
    const hostile = hostileTo(this.faction);
    let targets: Actor[] = [];
    if (a.id === 'sweep') {
      // HEAVY v2: PROGRESSIVE — only the sector the tip crossed since the last tick (± the blade's width), each slice at
      // the tip's reach for its bearing; one direction, −81° → +80° (the swipe event's sweep sense, comboIndex 0)
      const w = this.wedgeFor('sweep');
      if (first) ctx.events.emit('swipe', { ownerId: this.id, pos: { ...w.center }, dir: { ...w.dir }, planeNormal: swipePlaneNormal(w.dir, 0), radius: HEAVY_V2.sweep.reaches[4], arc: (160 * Math.PI) / 180, comboIndex: 0, air: false });
      // tick k at p = k / 8.4 (the renderer's poses); the last active tick carries the blade to its end (+80°, p = 1)
      const pNow = this.actionT + ctx.dt >= a.active - 1e-9 ? 1 : clamp(this.actionT / a.active, 0, 1);
      const from = this.sweepPrevDeg ?? HEAVY_V2.sweep.startDeg;
      const to = sweepBearingAt(pNow);
      this.sweepPrevDeg = to;
      const lo = Math.min(from, to) - HEAVY_V2.sweep.widthDeg;
      const hi = Math.max(from, to) + HEAVY_V2.sweep.widthDeg;
      const c = { x: this.pos.x, y: this.pos.y + WAIST, z: this.pos.z };
      const n = Math.max(1, Math.ceil((hi - lo) / 4));
      const seen = new Set<Actor>();
      for (let i = 0; i < n; i++) {
        const a0 = lo + ((hi - lo) * i) / n;
        const a1 = lo + ((hi - lo) * (i + 1)) / n;
        const mid = (a0 + a1) / 2;
        const wedge: Wedge = { ...facingWedge(c, this.attackYaw + (mid * Math.PI) / 180, sweepReachAt(clamp(mid, HEAVY_V2.sweep.bearings[0], 80)), a1 - a0, 0), yMin: c.y - HEAVY_V2.sweep.halfHeight, yMax: c.y + HEAVY_V2.sweep.halfHeight };
        for (const t of targetsInWedge(ctx, wedge, hostile)) seen.add(t);
      }
      targets = [...seen];
    } else if (a.id === 'shove') {
      const w = this.wedgeFor(a.id);
      // (the pommel is no blade: no sword-swipe arc event for it)
      if (first && a.id !== 'shove') ctx.events.emit('swipe', { ownerId: this.id, pos: { ...w.center }, dir: { ...w.dir }, planeNormal: swipePlaneNormal(w.dir, a.id === 'sweep' ? 0 : 30), radius: w.radius, arc: w.arc, comboIndex: 0, air: false });
      targets = targetsInWedge(ctx, w, hostile);
    } else {
      if (first && a.id === 'cleave') ctx.events.emit('shake', { trauma: 0.25 });
      const l = this.lineFor(a.id);
      // the cleave's line reaches from chest height down to the ground: test the body boxes against a capsule whose
      // radius covers ±0.9 m vertically at the line's height
      targets = targetsInCapsule(ctx, l.a, l.b, a.id === 'cleave' ? Math.max(l.radius, 0.9) : l.radius, hostile, { origin: this.chest() }).filter(
        (t) => a.id !== 'cleave' || this.withinLine(t, l),
      );
      if (a.id === 'cleave') {
        // HEAVY v2 fix pass: NO HIT BEYOND THE MEASURED TIP along the blade — the capsule's end cap would round 0.55 m
        // past it; the body's nearest edge along his facing must be within the tip's reach (lateral half-width kept)
        const f = forwardFromYaw(this.attackYaw);
        const tipReach = (l.b.x - this.pos.x) * f.x + (l.b.z - this.pos.z) * f.z;
        targets = targets.filter((t) => {
          const tb = t.bounds();
          const tr = (tb.max.x - tb.min.x) / 2;
          return (t.pos.x - this.pos.x) * f.x + (t.pos.z - this.pos.z) * f.z - tr <= tipReach + 1e-9;
        });
        // HEAVY v2: the falling blade's height band this tick — from its height + `above` down to the ground
        const pNow = clamp(this.actionT / a.active, 0, 1);
        const top = this.pos.y + lerpTable(HEAVY_V2.cleave.p, HEAVY_V2.cleave.bladeY, pNow) + HEAVY_V2.cleave.above;
        targets = targets.filter((t) => t.bounds().min.y <= top);
      }
    }
    for (const t of targets) {
      if (!this.hitOnce.first(t.id)) continue;
      // the riposte is a POMMEL: a blunt, non-blade hit (kind 'enemyRush', the contract's body / impact enemy hit), light, no stun
      deliverHit(ctx, t, makeHit(this, t, { kind: a.id === 'shove' ? 'enemyRush' : 'enemySlash', heavy: a.id !== 'shove', damage: a.damage, knockback: a.knockback }));
    }
  }

  /** The cleave is NARROW: the target's body must overlap the line's ±halfWidth strip horizontally. */
  private withinLine(t: Actor, l: { a: Vec3; b: Vec3; radius: number }): boolean {
    const b = t.bounds();
    const cx = (b.min.x + b.max.x) / 2;
    const cz = (b.min.z + b.max.z) / 2;
    const half = (b.max.x - b.min.x) / 2;
    const dx = l.b.x - l.a.x;
    const dz = l.b.z - l.a.z;
    const len2 = dx * dx + dz * dz;
    const s = clamp(((cx - l.a.x) * dx + (cz - l.a.z) * dz) / len2, 0, 1);
    const px = l.a.x + dx * s;
    const pz = l.a.z + dz * s;
    return Math.hypot(cx - px, cz - pz) <= HEAVY_V2.cleave.halfWidth + half;
  }

  // ---------------------------------------------------------------- body
  /**
   * HEAVY v2 fix pass 3 — GOING ROUND A PATCH: while the way he wants to go (`wish`) still runs into the patch (its
   * radius + his body), he walks along its edge instead — the tangent on the side nearer his way (kept once chosen), with
   * a slight outward lean, at his wanted speed. (A circular patch cannot be followed by the steering's plane-wall
   * deflection: any deflection short of the tangent still enters it.) The step is vetoed like every move: the fire
   * check, his ordinary leash — and a wall stops it, so with no way round (a doorway on fire) he waits at the edge.
   */
  private detour(ctx: SimContext, wx: number, wz: number): { x: number; z: number; stop?: boolean } {
    const dp = this.detourPatch!;
    const same = (a: { id: number } | null, b: { id: number } | null) => !!a && !!b && a.id === b.id; // (by the fire field's patch id)
    const sp = Math.hypot(wx, wz);
    // his WAY: toward the goal his walking is headed for this step (not the steering's momentary deflection), else his wish
    const g = this.moveGoal && this.moveGoal.t >= ctx.time - 1e-9 ? this.moveGoal : null;
    const gx = g ? g.x - this.pos.x : wx;
    const gz = g ? g.z - this.pos.z : wz;
    const gl = Math.hypot(gx, gz) || 1;
    const ux = gx / gl;
    const uz = gz / gl;
    const ox = this.pos.x - dp.x;
    const oz = this.pos.z - dp.z;
    const l = Math.hypot(ox, oz) || 1;
    const nx = ox / l;
    const nz = oz / l;
    // does the ray along his way meet the patch grown by his body? (else: no detour — straight on)
    const rr = dp.r + R + 0.05;
    const along = -(ox * ux + oz * uz);
    const perp2 = ox * ox + oz * oz - along * along;
    if (along <= 0 || perp2 >= rr * rr || (g && gl < along - Math.sqrt(Math.max(0, rr * rr - perp2)))) {
      // his way no longer runs into the patch (or his goal is short of it): straight on, his steering as usual
      this.detourSide = 0;
      return { x: wx, z: wz };
    }
    if (same(dp, this.noWayRound)) return { x: 0, z: 0, stop: true }; // (no way round this patch: he waits at its edge)
    if (this.detourSide === 0) {
      this.detourSide = -nz * ux + nx * uz >= 0 ? 1 : -1;
      this.detourFlipped = false;
    }
    for (;;) {
      const tx = -nz * this.detourSide;
      const tz = nx * this.detourSide;
      let dx = tx + 0.25 * nx;
      let dz = tz + 0.25 * nz;
      const dl = Math.hypot(dx, dz);
      dx /= dl;
      dz /= dl;
      const next = { x: this.pos.x + dx * sp * ctx.dt, y: this.pos.y, z: this.pos.z + dz * sp * ctx.dt };
      // the way round must be open: the step's veto, his leash, footing — and room for his body a short way ahead (a
      // wall there means this side is closed)
      const ahead = { x: this.pos.x + dx * 0.3, y: this.pos.y + MOVE.stepHeight + 0.01, z: this.pos.z + dz * 0.3 };
      // another patch across this way (a second, larger one lit over his): it becomes the obstacle he goes round,
      // judged on its own radius, from the next step
      if (this.fireInto(ctx, this.pos, next)) {
        const other = this.patchAt(ctx, next);
        if (other && other.id !== dp.id && other.r > dp.r) {
          this.detourPatch = other;
          this.detoured = other;
          this.detourSide = 0;
          return { x: 0, z: 0, stop: true };
        }
      }
      const open =
        this.boundOk(ctx, this.pos, next) &&
        !this.fireInto(ctx, this.pos, next) &&
        this.supported(ctx, this.pos, next.x, next.z) &&
        ctx.physics.isFree(bodyBox({ pos: ahead, radius: R, height: H - MOVE.stepHeight - 0.05 }));
      if (open) return { x: dx * sp, z: dz * sp };
      if (this.detourFlipped) {
        // both sides closed: no way round inside his leash — he waits at the edge (no oscillation, no creep)
        this.noWayRound = dp;
        return { x: 0, z: 0, stop: true };
      }
      this.detourFlipped = true;
      this.detourSide = this.detourSide === 1 ? -1 : 1;
    }
  }
  /**
   * HEAVY v2 fix pass 6 — ALL WAIT / DETOUR STATE IN ONE OBJECT (fs): the patch he is held at and the time held, the
   * patch he is going round, its side and flip, the "gone round once" and "no way round" marks. One reset empties it.
   * (The old field names stay as accessors onto it, for readability and for the pinned probes.)
   */
  private fs: FireDetourState = newFireDetourState();
  private get fireWait(): number {
    return this.fs.wait;
  }
  private set fireWait(v: number) {
    this.fs.wait = v;
  }
  private get heldAt(): FirePatchRef | null {
    return this.fs.held;
  }
  private set heldAt(v: FirePatchRef | null) {
    this.fs.held = v;
  }
  private get detourPatch(): FirePatchRef | null {
    return this.fs.detour;
  }
  private set detourPatch(v: FirePatchRef | null) {
    this.fs.detour = v;
  }
  private get detourSide(): 0 | 1 | -1 {
    return this.fs.side;
  }
  private set detourSide(v: 0 | 1 | -1) {
    this.fs.side = v;
  }
  private get detourFlipped(): boolean {
    return this.fs.flipped;
  }
  private set detourFlipped(v: boolean) {
    this.fs.flipped = v;
  }
  private get detoured(): FirePatchRef | null {
    return this.fs.detoured;
  }
  private set detoured(v: FirePatchRef | null) {
    this.fs.detoured = v;
  }
  private get noWayRound(): FirePatchRef | null {
    return this.fs.noWay;
  }
  private set noWayRound(v: FirePatchRef | null) {
    this.fs.noWay = v;
  }
  /** Is any wait / detour state set? */
  fireDetourActive(): boolean {
    const f = this.fs;
    return f.wait > 0 || !!f.held || !!f.detour || f.side !== 0 || f.flipped || !!f.detoured || !!f.noWay;
  }
  /** Empty the wait / detour state (and let his steering re-plan from where he stands). */
  private clearFireDetour(): void {
    if (!this.fireDetourActive()) return;
    this.fs = newFireDetourState();
    this.steer.resetEpisode();
  }
  /** His mode key last validated (HEAVY_MODE_FLAGS). */
  private lastMode = '';
  /** Player respawns seen (a mode flag). */
  private respawns = 0;
  /**
   * HEAVY v2 fix pass 6 — THE MODE CHECK: the key is built from HEAVY_MODE_FLAGS — EVERY flag that changes what he is
   * doing — and validated at the top of every update before any early return, and again at each point an update
   * changes one of them before he moves (after a reset, on the stood-down and home-after-reset paths, once his escort is
   * known). A changed key empties the wait / detour state on that step.
   */
  private modeCheck(ctx: SimContext): void {
    const mode = heavyModeKey(this, ctx);
    if (mode === this.lastMode) return;
    if (this.lastMode !== '') this.clearFireDetour();
    this.lastMode = mode;
  }
  /**
   * THE WAIT / DETOUR IS OVER by itself (the patch burned out, or he is clear of it): the patch, the hold, the side and
   * its flip and the timer are cleared — and the "gone round once" / "no way round" marks too when the patch is out —
   * and his steering re-plans from where he stands.
   */
  private endFireDetour(patchOut: boolean): void {
    const keep = patchOut ? null : { detoured: this.fs.detoured, noWay: this.fs.noWay };
    this.fs = newFireDetourState();
    if (keep) {
      this.fs.detoured = keep.detoured;
      this.fs.noWay = keep.noWay;
    }
    this.steer.resetEpisode();
  }
  /** Where his own walking is headed this step (moveTo's goal): the detour judges "the way is through the patch" by it. */
  private moveGoal: { x: number; z: number; t: number } | null = null;
  /** The patch he has gone round once, and one he found no way round (he waits at it); cleared when it burns out. */
  /**
   * HEAVY v2 fix pass 5 — A STANDING STATE HE ENTERS BY CHOICE DOES NOT CARRY HIM: on entering the alert flourish, a
   * tell, a recovery or a stagger his walking velocity is zeroed (the fire veto in integrate also applies in every state
   * as the safety net).
   */
  private plant(): void {
    this.vel.x = 0;
    this.vel.z = 0;
  }
  /** HEAVY v2 fix pass 3: seconds held at a fire's edge; the patch he is held at; the patch he is going round. */
  /** NOTREE: sliding off an un-standable (trunk / ward) top since offTrunkTop last acted; cleared on real ground. */
  private topExit = false;
  private integrate(ctx: SimContext): void {
    const dt = ctx.dt;
    const thrusting = !this.dead && this.action === 'active' && this.attack?.id === 'thrust';
    if (thrusting && this.lungeTime > 0 && !this.lungeStopped) this.lungeStep(ctx);
    if (thrusting) {
      // the lunge is kinematic (lungeStep): no velocity of it survives, ever
      this.vel.x = 0;
      this.vel.z = 0;
    }
    const rooted = this.dead || this.flourish > 0 || this.action !== 'none';
    let wx = rooted ? 0 : this.wish.x;
    let wz = rooted ? 0 : this.wish.z;
    if (!rooted && this.detourPatch && !this.escortBoss && (wx !== 0 || wz !== 0)) {
      const d = this.detour(ctx, wx, wz);
      wx = d.x;
      wz = d.z;
      if (d.stop) {
        // the detour's veto OWNS THE TICK (as a vetoed footwork's): he stops — no momentum carries him on
        this.vel.x = 0;
        this.vel.z = 0;
      }
    }
    // NOTREE: sliding off a trunk / ward top (offTrunkTop set the exit's velocity): its own will, friction and edge
    // guards wait until it has real ground under it again
    if (!thrusting && !this.topExit) {
      const rate = (this.grounded ? NINJA.accel : NINJA.accel * 0.5) * (this.dead ? 0.35 : 1) * dt;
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
    }
    if (!this.dead) {
      // solid bodies, always (also right after a lunge halts or a rolling player turns solid inside it: weighted push-out)
      const before = { ...this.pos };
      applySeparation(ctx, this, { pos: this.pos, vel: this.vel, radius: R, height: H }, this.grounded);
      if ((this.pos.x !== before.x || this.pos.z !== before.z) && !this.supported(ctx, before, this.pos.x, this.pos.z) && this.supported(ctx, before, before.x, before.z)) this.pos = before;
      // (job 3.8) a boss's guard: a separation push that makes its pose NEWLY unsafe (in fire, outside its court) is
      // rejected — the full pre-separation pose stays and the pusher slides off it
      else if (this.groupBossId !== null && (this.pos.x !== before.x || this.pos.z !== before.z) && this.newlyUnsafe(ctx, before, this.pos)) this.pos = before;
    }
    // never a voluntary step into a hazard / off a drop (the same centre-support rule as the lunge)
    this.fireBlocked = false;
    if (!this.dead && !this.topExit && (this.vel.x !== 0 || this.vel.z !== 0)) {
      const nx = this.pos.x + this.vel.x * dt;
      const nz = this.pos.z + this.vel.z * dt;
      if (!this.supported(ctx, this.pos, nx, nz) && this.supported(ctx, this.pos, this.pos.x, this.pos.z)) {
        this.vel.x = 0;
        this.vel.z = 0;
      } else if (this.detourPatch && !rooted && !this.boundOk(ctx, this.pos, { x: nx, y: this.pos.y, z: nz })) {
        // the detour's FINAL movement (after acceleration) obeys his bound too
        this.vel.x = 0;
        this.vel.z = 0;
      } else if (this.fireInto(ctx, this.pos, { x: nx, y: this.pos.y, z: nz })) {
        // HEAVY v2 fix pass — THE FIRE VETO EVERY MOVE OF HIS OWN WILL PASSES (his approach, his walk home, a guard's
        // escort footwork; the footwork and swing steps check it too, in footOk): never into fire he is not in, and from
        // inside it only a way out. A knock or a launch (he is rooted then) is not his will and is exempt; a boss's guard
        // (escorting, stood down or walking home) waits at the fire's edge whatever it is doing (job 3.2 S1); the
        // thrust's committed lunge keeps its own rule.
        this.vel.x = 0;
        this.vel.z = 0;
        this.fireBlocked = true;
        // the patch he is held at (the deepest one at the refused step): after fireDetourAfter he goes round it
        if (!this.detourPatch) {
          let best: { id: number; x: number; z: number; r: number } | null = null;
          let deep = -Infinity;
          for (const z of fireField(ctx.physics).views())
            if (z.faction !== 'player') {
              const d = z.radius - Math.hypot(nx - z.pos.x, nz - z.pos.z);
              if (d > deep) {
                deep = d;
                best = { id: z.id, x: z.pos.x, z: z.pos.z, r: z.radius };
              }
            }
          if (best && deep > 0 && !this.escortBoss) this.heldAt = best; // (an escort never detours: no hold is kept)
        }
      }
    }
    // HEAVY v2 fix pass 3 — GO ROUND, NEVER ACROSS: held at a fire's edge for fireDetourAfter s, he goes round the patch
    // by his existing wall-follow (the patch is fed to his steering as a wall); the detour obeys the fire veto above and
    // his leash / band; with no way round (a doorway on fire) the wall-follow gives up and he waits, as before
    this.fireWait = this.fireBlocked ? this.fireWait + dt : 0;
    const same = (a: { id: number } | null, b: { id: number } | null) => !!a && !!b && a.id === b.id; // (by the fire field's patch id)
    // (an ESCORT never detours — the lead's ruling: it holds beside her fire; an explicit guard, not only a consequence of
    // its band planner re-planning first)
    if (this.fireBlocked && this.fireWait >= HEAVY_V2.fireDetourAfter - 1e-9 && this.heldAt && !this.detourPatch && !this.escortBoss) {
      // one way round per patch: held at a patch he has already gone round once means there is no way round it (his
      // detour came back to it, e.g. a doorway on fire) — he waits at its edge until it burns out
      if (same(this.heldAt, this.detoured)) {
        this.noWayRound = this.heldAt;
        this.detourPatch = this.heldAt; // (held by it: detour() keeps him standing while his way runs through it)
      }
      else if (!same(this.heldAt, this.noWayRound)) {
        this.detourPatch = this.heldAt;
        this.detoured = this.heldAt;
      }
    }
    if (this.detourPatch) {
      const dp = this.detourPatch;
      // keyed to THE PATCH (its id), not to any fire at its old centre: when it ends the detour ends and re-evaluates
      const live = fireField(ctx.physics).views().some((z) => z.id === dp.id);
      if (!live || Math.hypot(this.pos.x - dp.x, this.pos.z - dp.z) > dp.r + R + 1.0) this.endFireDetour(!live);
    }
    for (const k of ['detoured', 'noWayRound'] as const) {
      const q = this[k];
      if (q && !fireField(ctx.physics).views().some((z) => z.id === q.id)) {
        this[k] = null;
        if (!this.detourPatch) this.endFireDetour(true);
      }
    }
    if (!this.fireBlocked && !this.detourPatch) this.heldAt = null;
    // HEAVY-GUARD: no turning in his recovery either (a step past him ends behind him for the whole recovery), and a
    // slower neutral turn (HEAVY_GUARD.turnRate): outrunning his turn is a way to his back
    if (!this.dead && this.action !== 'stagger' && this.action !== 'active' && this.action !== 'recover') {
      let rate: number = this.action === 'windup' ? (this.attack?.id === 'cleave' ? HEAVY.cleaveTurnRate : HEAVY.turnRateWindup) : HEAVY_V2.turnRate;
      if (this.action === 'none' && this.fw?.kind === 'pivot') rate = HEAVY_V2.pivot.turnRate;
      if (this.action === 'none' && this.respect.state() !== 'none') rate = HEAVY_GUARD.turnRate; // (the player's Berserk: whoever runs round him beats it)
      // HEAVY v2 THE GUARD: a ROLL breaks his read — while the player rolls (and rollLag s after) he turns no faster
      // than in a wind-up
      if (this.action === 'none' && this.readBroken(ctx)) rate = Math.min(rate, HEAVY_V2.rollTurnRate);
      const d = angleDiff(this.yaw, this.wantYaw);
      this.yaw = wrapAngle(this.yaw + clamp(d, -rate * dt, rate * dt));
    }
    this.vel.y = applyGravity(this.vel.y, dt);
    const beforeMove = { ...this.pos };
    const snap = snapStep(this.pos, this.vel, this.grounded);
    const body: Body = { pos: this.pos, vel: this.vel, radius: R, height: H };
    const c = ctx.physics.moveAndCollide(body, dt, { wasGrounded: this.grounded, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
    this.grounded = c.grounded;
    // NOTREE: a tree trunk's (or a ward's) TOP is not support for any body (the shared rule; the blade and the player
    // have it): a heavy that comes to rest on one — a knock, a launch, a fall — is not grounded there and slides off by a
    // clear exit with safe footing (no wall, hazard or deep drop). (Options built only on such a top.)
    if ((c.capStop || (c.grounded && isUnstandableTop(c.groundSolid))) && offTrunkTop(c, body, ctx, { yaw: this.yaw, home: this.post, shut: this.steer.closed })) {
      this.grounded = false;
      this.topExit = true;
    } else if (this.grounded) this.topExit = false; // (on real ground: its own guards apply again)
    if (!this.dead && !this.topExit && this.groupBossId !== null && (this.pos.x !== beforeMove.x || this.pos.z !== beforeMove.z) && this.newlyUnsafe(ctx, beforeMove, this.pos)) {
      // (job 3.8) ordinary movement too: a resolved pose newly in fire / outside its court / unsupported is put back
      if (snap.grounded) this.grounded = restoreStep(this.pos, this.vel, snap);
      else {
        this.pos.x = beforeMove.x;
        this.pos.z = beforeMove.z;
      }
      this.vel.x = 0;
      this.vel.z = 0;
    }
    if (!this.dead && this.enteredHazard(ctx, beforeMove)) {
      // the collision-RESOLVED pose (judged at its resolved height) never enters a hazard zone its body was not already
      // in. A rejected GROUNDED step (a step-up included) puts the whole pose back — x, y, z, vertical velocity,
      // grounded (shared rule with the Shogun master: boss/shared/stepguard.ts); an airborne fall keeps only x / z back
      if (snap.grounded) this.grounded = restoreStep(this.pos, this.vel, snap);
      else {
        this.pos.x = beforeMove.x;
        this.pos.z = beforeMove.z;
        this.vel.x = 0;
        this.vel.z = 0;
      }
    }
    this.steer.observeWalls(c.walls);
    if (this.dead) return;
    if (ctx.physics.inZone(this.bounds(), 'killVolume') || this.pos.y < ctx.level.bounds.min.y + 2) {
      this.health.damage(this.health.hp);
      this.die(false);
    }
  }

  // ---------------------------------------------------------------- view
  private progress(): number {
    const leap = this.dead || this.action !== 'none' ? null : this.leapPose();
    if (leap) return leap.k;
    const t = this.actionT;
    const a = this.attack;
    switch (this.action) {
      case 'windup':
        return a ? clamp(t / a.telegraph, 0, 1) : 0;
      case 'active':
        // the thrust's finisher: k / ticks from the stop (contact at contactTick / ticks); the lunge: its own time
        if (a?.id === 'thrust' && this.thrustCutT >= 0) return clamp(this.thrustCutT / (HEAVY_V2.thrust.cut.ticks * FIXED_DT), 0, 1);
        return a ? clamp(t / a.active, 0, 1) : 0;
      case 'recover':
        return a ? clamp(t / recoverOf(a), 0, 1) : 0;
      case 'stagger':
        return clamp(t / (this.buckled ? KNOCKDOWN.heavyBuckle : HEAVY.staggerTime), 0, 1);
      default:
        return this.flourish > 0 ? 1 - this.flourish / HEAVY_AI.alertFlourish : 0;
    }
  }

  private currentAnim(): AnimState {
    if (this.dead) return this.finished && this.deadTime < REWARD.finisher.duration ? FINISHED_ANIM : this.assassinated ? 'assassinated' : 'dead';
    switch (this.action) {
      case 'windup':
        return 'windup';
      case 'active':
        // the thrust's finisher publishes the existing cut animation (Characters' choice): 'attack'
        if (this.attack?.id === 'thrust' && this.thrustCutT >= 0) return 'attack';
        return this.attack?.anim ?? 'attack';
      case 'recover':
        return 'recover';
      case 'stagger':
        return 'stagger';
      case 'none':
        break;
    }
    const leap = this.leapPose();
    if (leap) return leap.phase === 'windup' ? 'crouch' : leap.phase === 'land' ? 'land' : leap.rising ? 'jump' : 'fall';
    if (this.flourish > 0) return 'alerted';
    if (!this.grounded) return 'fall';
    if (Math.hypot(this.vel.x, this.vel.z) > 0.3) return 'walk';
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
    // View only: a shout after his update still ends practice on this step.
    const drill = this.drills && this.anim === 'idle' && this.aware === 'unaware' && this.grounded
      && distXZ(this.pos, this.post) <= 0.4 && Math.abs(angleDiff(this.yaw, this.postYaw)) < 0.2;
    return {
      id: this.id,
      kind: 'ninja',
      ninjaClass: 'heavy',
      gardenLeader: this.gardenLeader,
      pos: { ...this.pos },
      vel:
        (this.action === 'active' && this.attack?.id === 'thrust') || (this.action === 'windup' && (this.attack?.id === 'shove' || this.attack?.id === 'sweep' || this.attack?.id === 'cleave'))
          ? { x: this.lungeVel.x, y: this.vel.y, z: this.lungeVel.z }
          : { ...this.vel },
      yaw: this.yaw,
      anim: drill ? 'drill' : this.anim,
      animTime: drill ? this.drillTime : this.animTime,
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
      aim: null,
      targetId: this.aware === 'alert' && !this.dead ? this.playerId : null,
      ...(this.entrance ? { untargetable: true } : null),
      ...(this.action === 'windup' && this.attack ? {
        telegraph: this.attack.telegraphKind,
        ...(this.signHidden || this.squad?.turn?.beganUnseen(this.id) ? { signHidden: true } : {}),
      } : {}),
      // commit cue: its wind-ups are never interrupted by light hits
      telegraphCommitted: !this.dead && this.action === 'windup',
      // HEAVY-GUARD (contract #241): his front's level, its half-angle, a broken guard
      guard: this.guardLevel(),
      // HEAVY v2 footwork (CharacterView.footwork 'pivot' | 'stepIn', footworkT 0 → 1)
      ...(this.fw ? { footwork: this.fw.kind, footworkT: clamp(this.fw.t / this.fw.dur, 0, 1) } : null),
      guardArcDeg: HEAVY_GUARD.arcDeg,
      guardBroken: this.guardBroken(),
      // H-FINISH (CharacterView.finishable / wounded: contract additions pending, typed through a cast until they land)
      ...({ finishable: this.finishable(), wounded: this.wounded() } as Partial<CharacterView>),
    };
  }

  /** Tests / POC: alert and start `id` at the player right now (squad rules still apply; returns whether it started). */
  debugStartAttack(id: HeavyAttack, ctx: SimContext): boolean {
    const p = ctx.player;
    if (!p || this.dead || this.entrance || this.action === 'stagger') return false;
    this.becomeAlert(ctx, 'hit', p.pos);
    this.flourish = 0;
    this.endAction();
    this.yaw = this.wantYaw = yawToward(this.pos, p.pos);
    if (!this.startAttack(ctx, id, p)) return false;
    // called between steps: the next step runs at the same sim time as this telegraph, so its first tick must not
    // count (as for an attack chosen inside update, whose wind-up starts counting on the following step)
    if (this.action === 'windup') this.actionT = -ctx.dt;
    return this.action === 'windup';
  }

  corpseExpired(): boolean {
    return this.dead && this.deadTime >= NINJA.corpseTime;
  }

  // ---------------------------------------------------------------- H-FINISH (REWARD.finisher)
  /** Killed by a finisher: the corpse opens with the 'finished' pose (REWARD.finisher.duration). */
  private finished = false;
  // ---------------------------------------------------------------- HEAVY-GUARD: his front
  /** What his front does to a hit right now (the view's `guard`): see HeavyGuardLevel. */
  guardLevel(): HeavyGuardLevel {
    // (a dead heavy is open; an inert duplicate or a retired heavy is not in the encounter and its receiver refuses
    // everything — its VIEW stays exactly as it was: the duplicate-id rule is that it never changes, inside or out)
    if (this.dead || this.leap?.phase === 'flight') return 'open'; // (in the air his front turns nothing: receiveHit)
    if (this.respect.state() === 'away' && this.action !== 'stagger') return 'deflect'; // (closed, whatever he is doing: receiveHit)
    switch (this.action) {
      case 'none':
        return 'deflect';
      case 'windup':
      case 'active':
        return 'heavy';
      case 'recover':
        return 'light';
      default:
        return 'open';
    }
  }
  /** Is `p` inside his front arc (± HEAVY_GUARD.arcDeg about his facing, in plan)? */
  inFront(p: Vec3): boolean {
    const dx = p.x - this.pos.x;
    const dz = p.z - this.pos.z;
    if (dx * dx + dz * dz < 1e-9) return true;
    return Math.abs(angleDiff(this.yaw, Math.atan2(dx, dz))) <= (HEAVY_GUARD.arcDeg * Math.PI) / 180 + 1e-9;
  }

  // ---------------------------------------------------------------- HEAVY-GUARD: a broken guard
  /**
   * Is his GUARD BROKEN right now? His guard-broken stagger — a guard breaker on his closed front, a poise break, or an
   * ambush's — NOT the leg-sweep buckle from his flank / back (a short knee, not a broken guard). The predicate the
   * view's guardBroken and (later) the finisher read.
   */
  guardBroken(): boolean {
    return !this.dead && this.action === 'stagger' && !this.buckled;
  }
  /** H-FINISH: may the player's FINISHER execute it now? Only with his guard broken at or below REWARD.finisher.heavyHpFrac. */
  finishable(): boolean {
    if (this.dead || this.retired || this.inert) return false;
    return this.guardBroken() && this.health.hp <= this.health.max * REWARD.finisher.heavyHpFrac;
  }
  /** At or below REWARD.finisher.heavyHpFrac (CharacterView.wounded: one guard break away from an execution). */
  wounded(): boolean {
    return !this.dead && !this.retired && !this.inert && this.health.hp <= this.health.max * REWARD.finisher.heavyHpFrac;
  }
  /** H-FINISH: is a 'finisher' hit lethal here? The living player's, on a heavy finishable THIS tick (no tier 3). */
  private finisherLethal(hit: HitInfo, ctx: SimContext): boolean {
    const pl = ctx.player;
    if (!pl || !pl.alive() || hit.attackerId === undefined || hit.attackerId !== pl.id) return false;
    return this.finishable();
  }

  // ---------------------------------------------------------------- H-SLEEP (Actor.canSleep; shared/rest)
  /** The boss of its own group, once seen (H-SLEEP: a boss's guard is never at rest while the boss lives). */
  private groupBoss: Actor | null = null;
  /**
   * H-SLEEP (RestingActor): is this heavy doing NOTHING — placed at its post (≤ 0.4 m), unaware with an empty meter, no
   * action / cool-down / flourish / shout / evade / queued drop reaction / leash timer, not stood down, resetting or
   * walking home, not escorting, settled on its post yaw, grounded and motionless, poise full and no hit timer running,
   * and NOT a guard of a living boss? (Its own canSleep conditions without the group and body checks: blades, archers and
   * bandits sharing its group ask it.) The heavy discovers no bodies, so it has no "unseen body" rule.
   */
  atRest(): boolean {
    if (this.inert || this.retired) return true;
    if (this.dead || !this.placed || !this.idClaimed || !this.squad) return false;
    if (this.groupBoss && this.groupBoss.alive()) return false;
    if (this.aware !== 'unaware' || this.meter > 0 || this.stim !== null || this.respawned) return false;
    if (this.action !== 'none' || this.cooldown > 0 || this.flourish > 0 || this.shoutIn !== null) return false;
    if (this.evadeTo !== null || this.pendingDrop !== null || this.leashOut > 0) return false;
    if (this.stoodDown || this.resetDue || this.homeAfterReset || this.homeRoute !== null || this.escortBoss !== null) return false;
    if (!this.grounded || this.vel.x !== 0 || this.vel.y !== 0 || this.vel.z !== 0 || this.wish.x !== 0 || this.wish.z !== 0) return false;
    if (distXZ(this.pos, this.post) > 0.4 || Math.abs(wrapAngle(this.yaw - this.wantYaw)) > 1e-9) return false;
    if (this.poise < HEAVY.poise || this.health.invuln > 0 || this.health.flash > 0) return false;
    return true;
  }
  /**
   * H-SLEEP (Actor.canSleep): only at rest (atRest), no other living body within the shared clearance that is not itself
   * at rest (bodyNearby), and its GROUP wholly at rest — every living member memberAtRest, no boss (a boss's guard never
   * sleeps), no squad token held by a member on the current roster. ONE scan per group per step, from the step's
   * context. A corpse ticks until it has expired. An inert duplicate or a retired heavy: true (it never acts).
   */
  canSleep(ctx?: SimContext): boolean {
    if (this.drills && ctx) this.drillTime = ctx.time;
    const sleeps = this.sleepNow(ctx);
    if (ctx) this.lastLook.asked(ctx.time, sleeps !== false, ctx.player?.alive() ? ctx.player.pos : null);
    return sleeps;
  }
  /** Not asked (Actor.sleepsOn): he notes where the player is, as his question would. */
  sleepsOn(ctx: SimContext): boolean {
    if (this.drills) this.drillTime = ctx.time;
    if (!this.inert && !this.retired && !(this.dead ? this.grounded && this.corpseExpired() : this.atRest())) return false;
    this.lastLook.asked(ctx.time, true, ctx.player?.alive() ? ctx.player.pos : null);
    return true;
  }
  private sleepNow(ctx?: SimContext): boolean {
    if (this.inert || this.retired) return true;
    if (this.dead) return this.grounded && this.corpseExpired();
    if (!ctx || !this.atRest()) return false;
    if (bodyNearby(ctx, this)) return false;
    return heavyGroupAtRest(this, this.squad, ctx);
  }
}


/** HEAVY-GUARD: the riposte starts when the player is within reach AFTER its step-in (pommel + step-in + his radius):
 *  a masher at sword range is never riposte-proof. */
const RIPOSTE_START = HEAVY_GUARD.riposte.radius + HEAVY_GUARD.riposte.stepIn + BODY_SIZE.player.radius;
/** H-FINISH: the finisher HitKind and the victim's 'finished' pose (contract additions pending: typed casts). */
const FINISHER_KIND = 'finisher';
const FINISHED_ANIM = 'finished' as AnimState;

/** H-SLEEP: the group read's cache, keyed by the step's context OBJECT plus its actors array (identity, length) and time. */
const GROUP_READ = new WeakMap<object, { actors: readonly unknown[]; len: number; time: number; groups: Map<number, boolean> }>();
function heavyGroupAtRest(self: HeavyActor, sq: Squad | null, ctx: SimContext): boolean {
  let c = GROUP_READ.get(ctx);
  if (!c || c.actors !== ctx.actors || c.len !== ctx.actors.length || c.time !== ctx.time) GROUP_READ.set(ctx, (c = { actors: ctx.actors, len: ctx.actors.length, time: ctx.time, groups: new Map() }));
  const hit = c.groups.get(self.groupId);
  if (hit !== undefined) return hit;
  let rest = true;
  const live = new Set<number>();
  for (const a of ctx.actors) {
    if (!isEnemyActor(a) || a.groupId !== self.groupId || !a.alive()) continue;
    live.add(a.id);
    if (a === self) continue;
    if ((a as { kind?: string }).kind === 'shogun' || isBossActor(a) || !memberAtRest(a)) {
      rest = false;
      break;
    }
  }
  if (rest && sq) {
    const held = (ids: Iterable<number> | undefined) => {
      if (ids) for (const id of ids) if (live.has(id)) return true;
      return false;
    };
    if (held(sq.melee) || held((sq as unknown as { throwers?: Set<number> }).throwers)) rest = false;
  }
  c.groups.set(self.groupId, rest);
  return rest;
}

/** EnemyFactory for heavies (wire it as byClass({ …, heavy: createHeavy })). Actor id = spawn.id. */
export const createHeavy = (spawn: EnemySpawn, _level: Level, deps: EnemyDeps): HeavyActor => new HeavyActor(spawn, deps);
export const isHeavy = (a: Actor): a is HeavyActor => a instanceof HeavyActor;
