// THE BANDIT KING (boss 1, plan §11.4): a large, rash brute with two cleavers and bandit henchmen.
//
//   dormant (at his post; the camp's henchmen stand guard) ─player in his arena (Fort.courtyard) / seen / hit→ ENGAGED
//     (bossEngaged every engagement; the henchmen are told 'boss')
//   engaged: approach (walk BANDIT_KING.walkSpeed) and choose by range —
//     CHARGE   'windup' tell 'rush' (facing tracks at charge.turnRate) → 'rush' along a LOCKED heading at charge.speed for
//              up to charge.maxDistance; a solid (palisade, crate, closed gate) or a drop edge / hazard ahead → WALL
//              STUN ('stagger', charge.wallStun, damage × 1.5); else → 'recover'. Enraged: a second charge right after.
//     FLURRY   'windup' tell 'slash' → three swings flurry.gap apart (the 2nd / 3rd short re-tells), a step with each →
//              'recover' flurry.recover
//     LEAP     'windup' tell 'slam' → airborne to the player's position at take-off (dropStart = the landing ring) →
//              a band-limited ground hit within chop.radius (line of sight) → 'recover' chop.recover
//     THROW    'windup' tell 'throw' → one spinning cleaver (the combat kit's projectile: dodgeable, cuttable)
//   Every strike is admitted by the squad's slash spacing (with his henchmen: never two landings within 0.25 s), every
//   wind-up is COMMITTED (light hits never interrupt him); only a poise break staggers him (BANDIT_KING.staggerTime).
//   HP 66 % / 33 % → two more henchmen vault in at the arena edge (never more than 4 alive); below 33 % he ENRAGES.
//   THE OPEN CAMP (user ruling, arena 1): "the camp stays open, but if you leave, the King and his henchmen chase you
//   (no reset); you can't shake the fight". Once engaged he stays engaged until he is DEFEATED or the PLAYER DIES (then
//   bossDisengaged + full reset: HP, poise, henchmen back to 3, he walks home). While engaged he and his henchmen always
//   know where a detectable player is; a target inside his courtyard gets the camp fight exactly as tuned, a target
//   outside it is PURSUED on foot (through a ground-level opening of his camp's wall, running beyond pursuit.runBeyond).
//   A PHASED / invisible player is lost, not gone: he stays engaged, finishes his strike, flurries the last known
//   position once, then searches round it until he perceives him again.
//   He is MAJOR: never assassinated, and no blow from behind or above counts for more on him, aware or not (the user: "bosses are completely immune").
import type { Actor, AnimState, Awareness, BossId, CharacterView, EnemySpawn, Fort, HitInfo, Level, ProjectileLike, SimContext } from '../../core/contract';
import { BODY_SIZE, BOSS_NAMES, FIXED_DT } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { angleDiff, boxContains, clamp, distXZ, forwardFromYaw, rightFromYaw, Rng, wrapAngle } from '../../core/math';
import { bodyBox, type Body } from '../../core/physics';
import { squadFor, Steering, type Squad, type SteerResult } from '../enemies';
import { armourMul, deliverHit, Health, makeHit, NO_HIT, poiseOf, type HitResultEx, type MechanicsHitInfo, isThrownHit } from '../shared/damage';
import { fortOf, throwShuriken, type AlertReason, type BossActor, type EnemyDeps, type EnemyFactory, type ShurikenFactory } from '../shared/enemy';
import { facingWedge, HitOnce, hostileTo, swipePlaneNormal, targetsInCapsule, targetsInRing, targetsInWedge, type Wedge } from '../shared/hitbox';
import { applyGravity, arriveOnCap, isUnstandableTop, offTrunkTop, placeOnGround } from '../shared/kinematics';
import { canHear, canSee, inPlayerView, stealthOf } from '../shared/perception';
import { chestOf, yawToward } from '../shared/targeting';
import { BANDIT_KING, COMBAT, MOVE, REWARD } from '../shared/tuning';
import { BANDIT_AI, BanditActor, createBanditActor, H as BANDIT_H, isBandit, R as BANDIT_R } from './bandit';
import { AHEAD_SHAPES, type AheadGround, GRID, GroundPlanner, isPartial, PENDING, type PathResult, workAhead } from './groundPath';
import { fireField } from '../shared/fire';
import { addActor, searchSpot, admitId, clearContact, duplicateFound, eligibleOwner, GONE_BOX, KING_OF_SQUAD, purgeClaims, purgeEchoesOf, purgeStale, releaseId, BoundsMemo, contactAllowed, isBurnTick, hazardFor, gateProjectile, noteContact, SlashEchoes, standable, supportedAt, vaultArcClear, waterAtNear } from './common';

const K = BANDIT_KING;
export const KING_R = K.radius;
export const KING_H = K.height;
const CHEST = 1.6;

/** King behaviour values not in the shared table. */
/**
 * THE CHOP LANDING's published reach (its groundTell radius): the least disc round the landing point that contains every
 * feet-centre position the strike can hit. The strike admits a body whose BOX overlaps the K.chop.radius disc
 * (targetsInRing: ring K.chop.radius / 2, thickness K.chop.radius), so a player's feet can be up to his box's
 * half-diagonal beyond it (the box's corner): K.chop.radius + the player's radius x sqrt 2 (3.0 + 0.495 m).
 */
export const CHOP_REACH = BANDIT_KING.chop.radius + BODY_SIZE.player.radius * Math.SQRT2;
/**
 * groundTell ids, unique per OWNER ID for the run (contract: renderers key tells by (ownerId, tellId)): a King replaced
 * under the same id (the run resume's re-spawn) continues his predecessor's count. Scoped to the sim — keyed by its
 * PhysicsWorld, as the squads are — so two sims in one process never share it.
 */
const TELL_IDS = new WeakMap<object, Map<number, number>>();
function nextTellId(world: object, ownerId: number): number {
  let m = TELL_IDS.get(world);
  if (!m) TELL_IDS.set(world, (m = new Map()));
  const n = (m.get(ownerId) ?? 0) + 1;
  m.set(ownerId, n);
  return n;
}
export const KING_AI = {
  // --- K2 (review of 0282290) ---
  waveGap: 4, // s between two owed waves (a double crossing in one hit)
  waveRetry: 0.5, // s between entry searches while no vault entry is valid
  runInFloorBand: 1.5, // m: an entrance box whose bottom is within this of his floor is a RUN-IN (ground level), else a VAULT (wall top)
  runInOutside: 1.2, // m outside the courtyard edge where a run-in reinforcement appears
  noFloorWayFor: 4, // s: no way ends on the player's own floor: he does not ask for one again for this long
  farSpots: [11, 13, 16, 20], // m: rings round a player he cannot reach on which he looks for a cleaver lane when there is none within unreachable.holdRange
  perchDy: 1.2, // m the target's feet above his: PERCHED — no ground attacks; he throws (and leaps onto the perch)
  perchThrowCooldown: 2.5, // s between cleavers while the target stays perched (else cleaverThrow.cooldown)
  belowThrowMin: 1.2, // m: at a target below his floor (down the bank) he throws from as close as this (over the lip)
  perchBand: [5, 14] as readonly number[], // m (horizontal) he throws from at a perched target; he repositions into it
  leapDownMin: 1.5, // m: from above (on a perch himself) he leaps down at a target this close or further
  heightRulesWithin: 12, // m: OPEN CAMP — beyond this (horizontal) a target outside his courtyard is walked to whatever its height
  chargeReachExtra: 4, // m: OPEN CAMP — he charges a target at most charge.maxDistance + this away
  throwRangeMax: 30, // m: OPEN CAMP — the cleaver at a target at most this far (it flies 40 m)
  reachQueryWithin: 40, // m: OPEN CAMP ruling 4 — the reach check's route query is only made this close (beyond: keep closing)
  reachQueryFar: 70, // m: …and this far (in the stream's bed, the player at the other end of his fort, 42 to 50 m off, he took it for granted that he could reach him, and stood)
  heldStop: 1, // s in the stream without a way and without getting on: he stops pushing against the bank…
  heldHome: 3, // …and after this many goes up to his court without any answer (at once after a "no", also one about a place the player has left)
  unreachableAfter: 1.0, // s of failed reach checks before he counts the player unreachable (hysteresis)
  stallGain: 2, // m he must gain on the player over stallTime s of pursuit, or he stands and throws a while
  stallLegNear: 2, // m: the route legs this close to him when a stall's turn begins are the ones excluded
  legExcludeFor: 10, // s: a route leg that stalled him stays out of his replanning (a dynamic solid's change, a reset: at once)
  stallTime: 4, // s
  wadeSlack: 0.1, // m of water his own steps may go beyond the planner's limit (pursuit.wadeDepth): its route passes that near
  lookSame: 1.5, // m: the second look's answer holds for a place this near to the one it was asked for
  lookGood: 3, // s: …and this long
  // IN HIS CAMP (the lead's rule: an enemy never idles while an engaged player is alive, visible and standing anywhere a
  // player can stand): engaged in his courtyard, he has started nothing and closed less than campStallGain m in
  // campStallTime s (his straight steering pressed into a wall between them: the hall's U) → he walks the ground
  // planner's route round it; no route: the cleaver from where he stands, with its tell
  campStallGain: 0.5, // m
  campStallTime: 2.0, // s
  campStallWalk: 1.0, // m/s: under this average over the count (or no line between them) it is a stall
  deadSpotMemory: 10, // s a spot PROVEN out of his reach is remembered: thrown weapons from it are cut at once
  deadSpotRadius: 1.5, // m (horizontal) round a remembered spot; within perchDy of its height
  deadSpotsMax: 64, // a bound 10 s of movement cannot reach (a check completes at most every reachCheckEvery: ≤ 20 in deadSpotMemory)
  goalJump: 3, // m between the goals of two steps: farther apart, and it is another goal, not one that moves
  // HELD BY THE GROUND: a bank too steep to walk is a wall to one edge of his body, and only the physics knows it (his planner and his footing go by his middle)
  heldAfter: 0.25, // s of pushing without getting on, and he steps aside…
  asideFor: 0.4, // …for so long…
  asideDeg: [30, 60, 90] as readonly number[], // …the first of these off his way, either side, in which his body really moves
  asideTries: 2, // such steps within asideNear m of each other, and he asks for another way instead
  asideNear: 1, // m
  warmRadius: 80, // m round his post the ground planner's grids are sampled while he waits (no hitch at his first chase)
  warmBudget: 60, // cells a step (≈ 1.4 ms at the measured 23 µs a cell on the real ascent)
  // …and then, as many units a step of what a search asks between them, the passages and stairs (groundPath.ts, `workAhead`: a cell is 1, twelve passages, six stairs).
  // About 40,000 in all, so a good minute; whatever is not ready when his fight begins is worked out in it, as before. (The captain, 26 Dec: right after loading a phone has the most to do)
  aheadBudget: 10,
  aheadRings: [25, 50, 80], // m round his post: one ring after the other, the inner one first, for what is ready first has to be where he needs it first (the last one: warmRadius)
  waterStop: 0.15, // m: OPEN CAMP — water at least this deep ahead ends a charge / a step-in (no stun: his recovery)
  wadeFrom: 0.2, // m: OPEN CAMP — he walks at pursuit.wadeMul in water at least this deep (deeper than wadeDepth: refused)
  // perception
  dormantRange: 22, // m he notices a player he can see while dormant
  dormantHalfAngleDeg: 70,
  arenaFloorBand: 1.5, // m: a player whose feet are higher above the arena floor has not "entered" it (perches)
  engagedRange: 45,
  engagedHalfAngleDeg: 120,
  feel: 4, // m: engaged, he always knows a player this close
  trackGrace: 1.0, // s he keeps striking at the last perceived position
  eyeHeight: 2.4,
  // movement
  stopDistance: 2.3, // m (centre to centre) he walks in to
  // A BIG MAN CHASING YOU (user, from play): beyond runFrom he closes at his RUN (BANDIT_KING.pursuit.runSpeed, the
  // pursuit's speed reused), inside it he walks the last steps in; while he MOVES outside his tells and openings his
  // body turns onto his travel at moveTurnRate (a 90° change of direction in ≈ 0.13 s: no sideways slide), standing he
  // turns onto the player at BANDIT_KING.turnRate as before; the view says 'run' above runAnimAbove. Tell, retell and
  // opening turn rates are untouched. KING_TEST.legacyCamp keeps the old walk (the regression's 28 / 40).
  runFrom: 7.5, // m to the target (nominal; with hysteresis: he breaks into his run beyond runAbove, drops to his walk
  // inside walkBelow, and keeps a gait at least gaitMin s — a player hovering at the threshold makes no flicker).
  // 8 / 7 m (the lead's ruling 743d3900, bench decent 40): a run from 4.5 m reached the player before he chose his
  // charge (charges 7.9 → 3.5 a fight, wall stuns 4.8 → 2.4: decent 26 → 18 of 40); from 8 m he keeps his charge range
  // and his wall stuns (28 of 40). The charge-priority + longer-run-in-tell variants missed (22 and 16 of 40).
  runAbove: 8,
  walkBelow: 7,
  gaitMin: 0.3, // s
  moveTurnRate: 12, // rad/s
  runAnimAbove: 5, // m/s
  pivotDeg: 45, // ° — from standing, a way off his facing by more than this: he turns first (moveTurnRate), then goes
  // HE DOES NOT OPEN A TELL OFF TARGET (the lead, from the render review: a flurry tell opened 122° away): an attack he
  // decides on while his facing is more than tellAimDeg off his target waits — he stands and PIVOTS onto it at
  // moveTurnRate (neutral: no tell), and the tell opens, at its full length, once he faces within tellAimDeg; after
  // tellAimWait s of pivoting he re-decides (never opening a tell off target). Turn rates DURING tells are unchanged.
  tellAimDeg: 30,
  // A PERCH LEAP RISES AT MOST leapMaxRise m above his feet (the lead's ruling: a big man does not jump a 9 m cliff; a
  // player on the fort's 6 m wall-walk or a tower top has earned being out of his reach unless a walkable route goes
  // up). Read by the leap-landing check, so by the reach check too. Decks and perches up to it stay leapable.
  leapMaxRise: 3.5, // m
  tellAimWait: 0.3, // s
  // a flurry FOLLOW-UP may take longer to align (the review of cb588548: against a 2 m sprint circle every follow-up
  // expired inside 0.3 s — the player ends a swing ~160° behind him; at moveTurnRate against a 12.5 m/s orbit he gains
  // ≈ 5.5° a tick): up to followUpAimWait, the re-tell at its full length once aligned
  followUpAimWait: 0.6, // s
  chainPendingMax: 1.0, // s an enraged second charge stays pending while he pivots onto its target (then dropped)
  insetMargin: 0.1, // m his footprint keeps inside the courtyard
  outOfReach: 2.0, // m: a target this far outside his courtyard (an open side) is out of his reach — the cleaver, not the edge
  decideMin: 0.35, // s between the end of a recovery and his next choice (rash: short)
  decideMax: 0.75,
  // flurry
  flurryStart: 3.5, // m (centre to centre): close enough to flurry
  flurryActive: 0.1, // s of each swing's active frames
  flurryStep: 0.7, // (unused since K8b: no step during the active frames) — kept for the debug readout
  // K8b CONTACT REACH: the flurry's damage follows the blades (BANDIT_KING.flurry.range); he closes the distance with
  // FOOTWORK during the tell and each re-tell — front-loaded, then planted for the swing
  footwork: true, // K8b on (false: the K8a flurry — a 0.7 m slide during each swing's active frames; the bench's "before")
  flurryStepIn: 1.2, // m he may step in per swing (the tell before the first, each re-tell before the next)
  flurryStepSpeed: 6.0, // m/s at the push-off (front-loaded: slowing as the step's budget is spent)
  flurryStandInset: 0.5, // m inside the blade reach he wants to stand (centre to the player's centre)
  flurryContact: 1.25, // m centre to centre: body contact (his 0.8 + the player's 0.35) + 0.1 — never closer
  flurryTurn: 2.4, // rad/s tracking during the first tell and the re-tells
  flurryHeight: 2.4, // m the wedge reaches above his feet
  // charge
  chargeSubstep: 0.2,
  chargeMaxDrop: 0.8, // m: a lower drop ahead is an edge (he stops at the lip and teeters: ledgeTeeter; only a SOLID gives the full stun)
  ledgeTeeter: 1.0, // s 'stagger' at a ledge's lip (a wall: K.charge.wallStun 1.6 s); both at × stunDamageMul (K8b)
  chargeKnockback: 14, // m/s down-range
  chargeLift: 0.3,
  chargeMinLaneClear: 3, // m: he only charges down a lane that is clear at least this far
  chargeChainPause: 0.25, // s between the two charges of an enraged pair
  // leap
  leapFlight: 0.6, // s airborne: the landing ring stays this long (≥ 8 frames to leave a 3 m ring at run speed)
  chopLit: 0.15, // s the landing's announced tell is published lit after the strike (its groundTell duration = leapFlight + this)
  leapApex: 2.4, // m above the higher end
  leapBand: 0.9, // m above the landing ground a body's feet may be and still be hit (a jump clears it)
  leapKnockback: 10,
  leapRangeMax: 11,
  // throw
  throwRelease: 0.25,
  throwRecover: 0.5,
  cleaverRadius: 0.3,
  cleaverLife: 2,
  // poise
  poiseRegenDelay: 2,
  poiseRegen: 15,
  knockbackTakenMul: 0.05,
  // phased player lost
  lostFlurryWithin: 1.5, // s after losing him: one flurry at the last known position
  // K8a.4 CHIP FROM COVER: a damaging hit is fresh evidence (he seeks its source for hitSeek s — not "perceiving" him);
  // hits from a player he cannot perceive or reach: from the chipArm-th within chipWindow s he cuts thrown projectiles
  // out of the air until he perceives a reachable player; unreachableReset s of that pressure → he resets (the
  // Ronin's / Shogun's numbers)
  hitSeek: 3.0,
  chipArm: 2,
  chipWindow: 6,
  unreachableReset: 20,
  lostTurnRate: 0.8, // rad/s while holding the centre
  // henchmen
  henchPostRadius: 3.2,
  vaultTime: 0.65,
  vaultHeight: 2.6, // m above the landing (over the palisade)
  entryInset: 1.4, // m inside the courtyard edge where a henchman lands
  returnCap: 25, // s walking home before he is simply placed there
} as const;

/**
 * TEST ONLY — the camp before the open-arena ruling (the leash and its reset, every move bound to the courtyard, sight-
 * limited tracking, the centre hold): the "old" side of the bench's same-run old / new comparison. Not a tunable; the
 * game never sets it.
 */
/** (`heights` false: near in plan is near, and no throwing place beyond his range: the King before both rules, for the rows that show what they are for; `stream` false: so too for the King
 *  down in the stream, with a player he has no way to; `walls` false: so too for a player near him behind a wall) */
export const KING_TEST = { legacyCamp: false, heights: true, stream: true, walls: true };
/** m round the last known position he and his henchmen search while the player is lost (Phased / invisible). */
const SEARCH_RADIUS = 6;

export type KingAttack = 'charge' | 'flurry' | 'chop' | 'throw';
export type KingState = 'dormant' | 'approach' | 'tell' | 'charge' | 'swing' | 'retell' | 'pivot' | 'leap' | 'release' | 'recover' | 'stun' | 'stagger' | 'hold' | 'return' | 'dead';

export interface KingDebug {
  state: KingState;
  stateTime: number;
  attack: KingAttack | null;
  poise: number;
  phase: 1 | 2 | 3;
  enraged: boolean;
  engaged: boolean;
  swing: number;
  /** Charge lane (planned during the tell, locked during the run). */
  lane: { from: Vec3; to: Vec3; halfWidth: number; locked: boolean } | null;
  /** Leap landing ring. */
  ring: { center: Vec3; radius: number } | null;
  wedge: Wedge | null;
  striking: boolean;
  henchmenAlive: number;
  lost: boolean;
  courtyard: Box3;
  post: Vec3;
  /** s until he may throw again (≤ 0: ready). */
  throwReadyIn: number;
}

export interface KingOptions {
  /** Spawn his henchmen (default true; the POC's "alone" scene turns them off). */
  henchmen?: boolean;
}

const deg = (d: number) => (d * Math.PI) / 180;
/** Does the segment a → b (XZ) pass through box `c` (XZ)? (slab test) */
function segmentCrossesXZ(a: Vec3, b: Vec3, c: Box3): boolean {
  let t0 = 0;
  let t1 = 1;
  for (const [p, d, lo, hi] of [
    [a.x, b.x - a.x, c.min.x, c.max.x],
    [a.z, b.z - a.z, c.min.z, c.max.z],
  ] as const) {
    if (Math.abs(d) < 1e-9) {
      if (p < lo || p > hi) return false;
      continue;
    }
    let u0 = (lo - p) / d;
    let u1 = (hi - p) / d;
    if (u0 > u1) [u0, u1] = [u1, u0];
    t0 = Math.max(t0, u0);
    t1 = Math.min(t1, u1);
    if (t0 > t1) return false;
  }
  return true;
}
/** The physics' ground skin: a grounded body's feet rest this far above its support (core physics EPS). */
const GROUND_SKIN = 0.001;

/** Scratch point for the stall walk's fire probe (read synchronously: reused, no allocation). */
const FIRE_P: Vec3 = { x: 0, y: 0, z: 0 };
const setV = (v: Vec3, x: number, y: number, z: number): Vec3 => {
  v.x = x;
  v.y = y;
  v.z = z;
  return v;
};

/** KING_AI.aheadRings as grounds. A ring begins one cell inside the one before it: the ways between the two are its own. */
function ringsRound(name: string, { x, z }: Vec3): AheadGround[] {
  return KING_AI.aheadRings.map((r, k) => {
    const [x0, z0, x1, z1] = [x - r, z - r, x + r, z + r];
    const q = k ? KING_AI.aheadRings[k - 1] - GRID.cell : 0;
    const boxes = k
      ? [{ x0, z0, x1, z1: z - q }, { x0, z0: z + q, x1, z1 }, { x0, z0: z - q, x1: x - q, z1: z + q }, { x0: x + q, z0: z - q, x1, z1: z + q }]
      : [{ x0, z0, x1, z1 }];
    return { name: `${name}, ${r} m`, boxes, shapes: [AHEAD_SHAPES.king, AHEAD_SHAPES.banditHome] };
  });
}

export class BanditKing implements BossActor {
  readonly id: number;
  readonly kind = 'shogun' as const;
  readonly faction = 'enemy' as const;
  readonly groupId: number;
  /** Separation weight (shared bodyWeightOf): bandits and the player slide round him. */
  readonly bodyWeight = K.bodyWeight;
  /** Major enemy (shared isMajorEnemy): never assassinated. */
  readonly major = true;
  readonly boss: BossId = 'banditKing';
  readonly name = BOSS_NAMES.banditKing;
  readonly fortId: number;
  readonly courtyard: Box3;
  readonly health = new Health(K.hp);
  pos: Vec3;
  vel: Vec3 = { x: 0, y: 0, z: 0 };
  yaw: number;
  poise: number = K.poise;

  private readonly spawn: EnemySpawn;
  private readonly post: Vec3;
  private readonly rng: Rng;
  private readonly steer = new Steering(1);
  private readonly echoes: SlashEchoes;
  private squad: Squad | null = null;
  private placed = false;
  private grounded = false;
  /** Sliding off an un-standable top (a trunk / ward): the shared helper chose the exit; his footing guard stands aside. */
  private topExit = false;
  private wantYaw: number;
  private wish = { x: 0, z: 0 };

  private state: KingState = 'dormant';
  private stateTime = 0;
  private stateLen = 0;
  private aware: Awareness = 'unaware';
  private phase: 1 | 2 | 3 = 1;
  private enraged = false;
  /** Owed henchman waves (sizes), in order; the next may come at nextWaveAt. */
  private waveQueue: number[] = [];
  private nextWaveAt = -Infinity;
  /** Cleavers in flight (invalidated on disengage / defeat). */
  private cleavers: ProjectileLike[] = [];
  /** Throws at a perched target; after each one a LEAP onto the perch is owed (taken as soon as he can land there). */
  private perchThrows = 0;
  private perchLeapOwed = false;
  private perchSpot: Vec3 | null = null;
  private perchSpotUntil = -Infinity;
  /** Phase changes to announce (bossPhase) on the next update — receiveHit has the context, the order matters. */
  private phaseEvents: (2 | 3)[] = [];
  private poiseIdle = Infinity;
  private decideIn = 0;
  /** Seconds in 'approach' since his last attack (the variety rule relaxes after K.idleRelax). */
  private idleT = 0;
  private history: KingAttack[] = [];
  private throwReadyAt = 0;
  /** The sim time of his latest update (debug readouts). */
  private now = 0;
  private defeatedEmitted = false;

  // perception
  private perceived = false;
  /** K8a.4: seeking a hit's source until; recent unanswerable hits; projectiles cut; pressure start. */
  private seekUntil = -Infinity;
  private chipTimes: number[] = [];
  deflectArmed = false;
  /** K8a.5: a chip-timeout reset is LATCHED through the return to camp (the same unreachable player cannot re-engage). */
  resetLatched = false;
  private pressureSince: number | null = null;
  private lastKnown: Vec3 | null = null;
  private lastKnownTime = -Infinity;
  private lostAt: number | null = null;
  private lostFlurryDone = false;
  /** The current target stands inside his courtyard (or the legacy camp): every move is bound to it as tuned. */
  private campTarget = true;
  /** The search round the last known position (a lost player): the current spot and when to pick another. */
  private searchGoal: Vec3 | null = null;
  private searchUntil = -Infinity;
  /** OPEN CAMP ruling 4: no walkable route reaches the player and he is beyond the leap (after a second of failed
   *  checks; a success clears it at once). */
  private unreachable = false;
  private unreachableSince: number | null = null;
  private reachCheckAt = -Infinity;
  private holdSpot: Vec3 | null = null;
  private holdSpotUntil = -Infinity;
  private targetId: number | null = null;

  // the attack in progress
  private attack: KingAttack | null = null;
  private once = new HitOnce();
  private swingIdx = 0;
  private attackYaw = 0;
  private chargeLeft = 0;
  private chargeFrom: Vec3 | null = null;
  private chargeTo: Vec3 | null = null;
  private chargeSecond = false;
  private chainCharge = false;
  private chainSince: number | null = null;
  private leapFrom: Vec3 | null = null;
  private leapTo: Vec3 | null = null;
  private stepLeft = 0;
  private atLastKnown = false;

  // henchmen
  private readonly withHenchmen: boolean;
  private henchmen: BanditActor[] = [];
  /** The camp's henchman posts as the player first sees them (adopted level bandits' posts — sitting or not — or the
   *  ring he made): a reset puts his first three back on them, refills sit where the post sits. */
  private henchPosts: { pos: Vec3; yaw: number; rest: boolean }[] = [];
  private henchSetUp = false;
  private refillPending = false;
  private returnT = 0;

  private deadTime = 0;
  private anim: AnimState = 'idle';
  private animTime = 0;

  constructor(
    spawn: EnemySpawn,
    fort: Fort | null,
    private readonly deps: EnemyDeps,
    private readonly level: Level,
    opts: KingOptions = {},
  ) {
    this.spawn = spawn;
    // TEST BUILDS ONLY (`?bosshp=N`, a practice run): EnemySpawn.debugHp is his starting AND max health; everything
    // expressed as a share of his health (phases, enrage) follows the max. Absent: nothing changes. (Typed through a
    // cast until the contract field is on main.)
    const debugHp = (spawn as EnemySpawn & { debugHp?: number }).debugHp;
    if (typeof debugHp === 'number' && debugHp > 0) {
      this.health.max = debugHp;
      this.health.hp = debugHp;
    }
    this.id = spawn.id;
    this.groupId = spawn.groupId;
    this.pos = { ...spawn.pos };
    this.post = { ...spawn.pos };
    this.yaw = this.wantYaw = spawn.yaw;
    this.fortId = fort?.id ?? spawn.fortId ?? -1;
    const p = spawn.pos;
    this.courtyard = fort ? fort.courtyard : { min: { x: p.x - 15, y: p.y - 1, z: p.z - 15 }, max: { x: p.x + 15, y: p.y + 12, z: p.z + 15 } };
    this.rng = new Rng((Math.imul(spawn.id, 2654435761) ^ 0xb4d1) >>> 0);
    this.echoes = new SlashEchoes(this.id, 4, this);
    this.withHenchmen = opts.henchmen ?? true;
  }

  // ---------------------------------------------------------------- Actor basics
  bounds(): Box3 {
    if (this.inert) return GONE_BOX;
    return this.boundsMemo.get(this.pos, KING_R, KING_H);
  }
  private readonly boundsMemo = new BoundsMemo();
  /** K9.3: a duplicate King (a second one live in the sim for his group): nothing of him acts, is hit or is seen. */
  private inert = false;
  private admitted = false;
  /** K-RESUME: retired (the game removes him right after): nothing of this instance runs again. */
  private retired = false;
  /**
   * K-RESUME — contract `Actor.retire`: the game is about to REMOVE him (his unbeaten group re-spawned on a run resume).
   * He leaves nothing behind: an engaged King emits `bossDisengaged` (the gate opens); his attack, leap and slash echoes
   * are dropped; his cleavers in flight are cut at once; his squad claims (roster entry, reservations, tokens, the
   * group's King, the contact stamp he made) and his id are released — only what THIS object holds, never a same-id
   * successor's. He installs no bus handler and wraps nothing on another object, so there is nothing else to remove.
   * His henchmen are retired by the game one by one (each releases its own claims).
   */
  /** K-FINISH: a boss is never finishable (combat's finisher prompt reads this). */
  finishable(): boolean {
    return false;
  }
  /**
   * K-FINISH — THE BLEEDING BOSS (REWARD.boss): each time he drops below a threshold (2/3, 1/3 of his health) he holds
   * one more ink bead, kept until taken; a reset fight starts with none.
   */
  private beadsEarned = 0;
  private beadsTaken = 0;
  private syncBeads(): void {
    const frac = this.health.max > 0 ? this.health.hp / this.health.max : 1;
    let n = 0;
    for (const t of REWARD.boss.thresholds) if (frac < t - 1e-9) n++;
    this.beadsEarned = Math.max(this.beadsEarned, n);
  }
  /** Ink beads he holds now (CharacterView.inkBeads). */
  inkBeads(): number {
    return Math.max(0, this.beadsEarned - this.beadsTaken);
  }
  /**
   * The player's sword hit landed: take one bead? True ONLY inside a BREAK THE PLAYER CAUSED — his wall stun or teeter
   * (a baited charge) or a poise break — while he is alive and holds a bead. Never in his ordinary recoveries (flurry,
   * charge, chop, throw) or anywhere else. Combat heals REWARD.boss.heal pips when it returns true.
   */
  takeInkBead(): boolean {
    if (!this.alive() || this.inkBeads() <= 0) return false;
    if (this.state !== 'stun' && this.state !== 'stagger') return false;
    this.beadsTaken++;
    return true;
  }
  /** K-SLEEP.1 — RestingActor.atRest (shared rest.ts): the King never sleeps, so he never lets a group sleep. */
  atRest(): boolean {
    return false;
  }
  /** A FALLEN King keeps his id reserved while his body is in the sim (until he is retired or removed). */
  holdsId(): boolean {
    return !this.retired && !this.inert;
  }
  /** Rejected by the admitted owner of his id or group: inert in every build (dev throws, production logs once). */
  rejectDuplicate(_ctx: SimContext, ownerId?: number): void {
    if (this.inert || this.retired || this.admitted) return; // an admitted King is never rejected: he is the owner
    this.inert = true;
    duplicateFound(`Bandit King (the group's King is ${ownerId ?? '?'})`, this.id, this.groupId);
  }
  retire(ctx: SimContext): void {
    if (this.retired) return;
    // only the King who still OWNS the encounter opens its gate (a late retire of a replaced King changes nothing)
    const owns = !!this.squad && KING_OF_SQUAD.get(this.squad) === this;
    this.cancelChopTell(); // settled before the fight's end is announced
    if (this.engaged && owns) ctx.events.emit('bossDisengaged', { enemyId: this.id, fortId: this.fortId });
    this.abortAttack();
    this.cutCleavers();
    const sq = this.squad;
    if (sq) {
      if (sq.members.get(this.id) === this) purgeClaims(sq, this.id);
      if (KING_OF_SQUAD.get(sq) === this) KING_OF_SQUAD.delete(sq);
      clearContact(sq, this);
    }
    releaseId(ctx, this);
    this.resetLatched = false;
    this.retired = true;
    this.squad = null;
  }
  /**
   * K9.3 / K9.4 ADMISSION (idempotent), at the start of every entry point that can engage, hurt or alert him (update,
   * receiveHit, notice): ONE King per group and one owner per id. A predecessor no longer in the sim (removed without
   * `retire`: the run resume re-spawns his group under the same ids) leaves nothing behind — its claims and echoes are
   * purged and the newcomer takes its place silently; a second King LIVE IN THE SIM (same id, or the group's) is a
   * duplicate: inert in every build (no damage, no event, no squad, no tell), the original untouched. Nothing assigns
   * his squad except admission.
   */
  private admit(ctx: SimContext): boolean {
    if (this.inert || this.retired) return false;
    if (this.admitted) return true;
    const sq = squadFor(ctx.physics, this.groupId);
    // ONE King per group, the same tie-break as one owner per id: a registered King live in the sim keeps it; else the
    // EARLIEST eligible King of the group in the current sim does (an earlier one not yet admitted still wins)
    const owner = KING_OF_SQUAD.get(sq);
    const kingOfGroup = (a: Actor): a is BanditKing => isKing(a) && a.groupId === this.groupId && eligibleOwner(a);
    // the registered King keeps the group while he is IN THE SIM (alive, or fallen: a defeated group gets no new King)
    const live = owner && owner !== this && ctx.actors.includes(owner as unknown as Actor) && !(owner as unknown as BanditKing).gone() ? owner : null;
    const first = live ? null : ctx.actors.find(kingOfGroup);
    const groupTaken = live ?? (first && first !== this ? first : null);
    if (groupTaken || !admitId(ctx, this)) {
      this.inert = true;
      duplicateFound(`Bandit King (the group's King is ${groupTaken ? groupTaken.id : this.id})`, this.id, this.groupId);
      return false;
    }
    // the owner rejects every LATER live King of its group now (an untouched duplicate never takes over later)
    for (const a of ctx.actors) if (a !== this && kingOfGroup(a)) a.rejectDuplicate(ctx, this.id);
    purgeStale(sq, ctx.actors);
    purgeEchoesOf(sq, this.id);
    KING_OF_SQUAD.set(sq, this);
    this.squad = sq;
    sq.join(this);
    this.admitted = true;
    return true;
  }
  alive(): boolean {
    return !this.inert && !this.retired && this.health.alive;
  }
  /** Contract `Actor.gone()`: a duplicate (or a retired King) is removed after the actor loop (never his corpse). */
  gone(): boolean {
    return this.inert || this.retired;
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
  /** A boss: never assassinated, never backstabbed. */
  canBeAssassinatedBy(): boolean {
    return false;
  }
  get engaged(): boolean {
    return this.alive() && this.state !== 'dormant' && this.state !== 'return' && this.state !== 'dead' && !this.hop;
  }
  bossInfo(): { name: string; fortId: number; engaged: boolean; phase: 1 | 2 | 3; boss: BossId } {
    return { name: this.name, fortId: this.fortId, engaged: this.engaged, phase: this.phase, boss: this.boss };
  }
  /** K9: he is an opening — exactly the damage rule's openings (isOpen: a recovery, a throw's release, a stun — a wall or
   *  a teeter — or a poise break), one predicate so the two never drift apart; his henchmen start no wind-up meanwhile. */
  inOpening(): boolean {
    return this.alive() && this.isOpen();
  }
  /**
   * Shared `BossActor.holdsAllies` (the fort's post archers — their own group — read it by fort through
   * `bossHoldsAlliesAt`): EXACTLY the hold his henchmen obey (bandit.ts, the wind-up admission:
   * `BANDIT_KING.henchmen.holdInOpenings && King.inOpening()`) — true while he is in one of his openings (a recovery,
   * his cleaver's release, a wall stun or teeter, a poise break) and the hold key is on.
   */
  holdsAllies(): boolean {
    return BANDIT_KING.henchmen.holdInOpenings && this.inOpening();
  }
  currentState(): KingState {
    return this.state;
  }
  henchmenList(): readonly BanditActor[] {
    return this.henchmen;
  }

  notice(ctx: SimContext, at: Vec3, reason: AlertReason): void {
    if (!this.admit(ctx) || !this.alive()) return;
    if (reason === 'hit' || reason === 'boss') {
      this.know(at, ctx.time);
      this.engage(ctx);
    } else if (reason === 'group' && this.fightable(ctx)) {
      // a henchman's shout engages him only while the fight can happen (a living player in his arena or leash): a body
      // alarm after a reset, with the player long gone, must not flip the gate shut and open again
      this.know(at, ctx.time);
      this.engage(ctx);
    } else if (this.state === 'dormant') this.wantYaw = yawToward(this.pos, at);
  }

  // ---------------------------------------------------------------- hits: armour, poise
  receiveHit(hit: HitInfo, ctx: SimContext): HitResultEx {
    if (!this.admit(ctx) || !this.alive()) return NO_HIT;
    // K-RESUME.1: the player lies dead — he is resetting his camp (full health): a late hit (a shuriken already in
    // flight) is cut like a chip throw (shared delivery emits `deflect`): no damage, no engagement, no alert
    if (!ctx.player || !ctx.player.alive()) return { applied: false, damage: 0, killed: false };
    // K-FINISH: a boss is NEVER finishable — a 'finisher' lands as an ordinary light hit (a non-heavy 'swipe') with its
    // own stated damage, through his normal path; never `executed`
    if ((hit.kind as string) === 'finisher') hit = { ...hit, kind: 'swipe', heavy: false };
    const p = ctx.player;
    const fromPlayer = !!p && p.id === hit.attackerId;
    // CHIP FROM COVER (K8a.4): once armed — and while a chip-timeout reset is latched (K8a.5) — thrown projectiles are cut
    // out of the air (shared delivery emits `deflect`)
    if (fromPlayer && isThrownHit(hit) && ((this.engaged && this.deflectArmed) || this.resetLatched)) return { applied: false, damage: 0, killed: false };
    // OPEN CAMP ruling 4: from where he cannot go, the player's thrown weapons and Fire (shuriken, bolt, burst, burn) do
    // nothing to him — from the first hit (shared delivery shows the `deflect`)
    if (fromPlayer && (this.unreachable || this.fromDeadSpot(ctx, p!.pos)) && K.unreachable.rangedImmune && (isThrownHit(hit) || isBurnTick(hit) || hit.kind === 'fire')) return { applied: false, damage: 0, killed: false };
    // OPEN CAMP — CUT WHILE PURSUING (the lead's ruling: a kiter who opens a gap and throws must not chip the first boss
    // to death without ever fighting him): while he pursues — the player outside his camp target and beyond
    // pursuit.runBeyond — a thrown weapon from his FRONT half (a shuriken, the Fire bolt's direct hit) is cut (`deflect`);
    // never in his openings, never from behind, never inside runBeyond or in his camp. A Fire burst's splash still lands
    // at his guarded multiplier (its burst is at his feet, not in his hands)
    if (fromPlayer && p && this.cutsWhilePursuing(p, hit)) return { applied: false, damage: 0, killed: false };
    // anything else that reaches him (a blade: the player came to him) ends the latch: the fight starts
    // (K8b.3: a REAL melee blow — not a thrown hit, not a burn tick of the player's fire, whose damage still applies)
    if (fromPlayer && this.resetLatched && !isThrownHit(hit) && !isBurnTick(hit)) this.resetLatched = false;
    // an 'assassination' can only reach him through a lax caller: it counts as a sword finisher
    const asFinisher = hit.kind === 'assassination';
    const raw = asFinisher ? COMBAT.swipes[2].damage : hit.damage;
    // GUARDED: outside his openings (recoveries, the wall stun, a stagger, a throw's release) a blow only half lands —
    // reading his tells and punishing the openings is the fast way; mashing into him is the slow one
    // (a Fire burst's SPLASH while he pursues beyond runBeyond lands at the guarded multiplier: its poise would make it
    // a guard-breaking blow, and a level-3 burst at his feet — 36 — would out-chip the volley the cut refuses him)
    const pursuedSplash = fromPlayer && !!p && (hit as MechanicsHitInfo).splash === true && this.pursuingBeyond(p);
    const big = (poiseOf(hit) >= K.armourBreakPoise || hit.kind === 'drop') && !pursuedSplash;
    const openMul = this.state === 'stun' ? this.stunMul : this.isOpen() || big ? 1 : armourMul(hit, K.guardedTakenMul);
    const r = this.health.damage(raw * armourMul(hit, K.damageTakenMul) * openMul);
    this.syncBeads();
    // a thrown hit's push (a shuriken, the Fire bolt and its burst) never moves him: poise only
    if (!isThrownHit(hit)) {
      this.vel.x += hit.knockback.x * KING_AI.knockbackTakenMul;
      this.vel.z += hit.knockback.z * KING_AI.knockbackTakenMul;
    }
    if (fromPlayer) this.know(p!.pos, ctx.time);
    if (fromPlayer && r.damage > 0 && !this.isPhased(p!)) this.freshEvidence(ctx, p!);
    this.engage(ctx);
    if (r.killed) {
      this.die(ctx);
      return { applied: true, damage: r.damage, killed: true };
    }
    this.poiseIdle = 0;
    let staggered = false;
    // HYPER-ARMOUR: light blows take poise only in his openings (a masher in his face never breaks him); big blows
    // (a full spin, a drop attack) always do
    const armoured = !big && !this.isOpen();
    if (this.state !== 'stagger' && this.state !== 'stun' && !armoured) {
      this.poise -= asFinisher ? COMBAT.swipes[2].poise : poiseOf(hit);
      if (this.poise <= 0 && this.state !== 'leap') {
        this.poise = 0;
        this.enterStagger();
        staggered = true;
      }
    }
    // RASH: struck while he walks in or waits, he answers at once
    if (this.state === 'approach' && fromPlayer) this.decideIn = Math.min(this.decideIn, 0);
    this.updatePhase();
    return { applied: true, damage: r.damage, killed: false, staggered };
  }

  /** His openings: recoveries, a throw's release, the wall stun and a poise stagger. */
  isOpen(): boolean {
    return this.state === 'recover' || this.state === 'release' || this.state === 'stun' || this.state === 'stagger';
  }
  private enterStagger(): void {
    this.abortAttack();
    this.setState('stagger', K.staggerTime);
  }

  private updatePhase(): void {
    const f = this.health.hp / this.health.max;
    const ph: 1 | 2 | 3 = f <= K.henchmen.waves[1] ? 3 : f <= K.henchmen.waves[0] ? 2 : 1;
    // every crossed threshold, in order (one hit 420 → 110 owes phase 2 AND phase 3, and both waves)
    while (this.phase < ph) {
      this.phase = (this.phase + 1) as 2 | 3;
      this.phaseEvents.push(this.phase);
      this.waveQueue.push(K.henchmen.waveSizes[this.phase - 2]);
    }
    if (f < K.enrageBelow) this.enraged = true;
  }

  private die(ctx: SimContext): void {
    this.abortAttack();
    this.phaseEvents = [];
    this.waveQueue = [];
    this.nextWaveAt = -Infinity;
    this.cutCleavers();
    this.setState('dead', 0);
    this.vel = { x: 0, y: this.vel.y, z: 0 };
    if (!this.defeatedEmitted) {
      this.defeatedEmitted = true;
      ctx.events.emit('bossDefeated', { enemyId: this.id, fortId: this.fortId, boss: this.boss });
      // his henchmen lose heart: they FLEE to the nearest way out of the camp and leave (no corpse)
      for (const h of this.aliveHenchmen()) h.flee(ctx, this.exitFor(ctx, h.pos));
    }
  }

  // ---------------------------------------------------------------- engagement
  private engage(ctx: SimContext): void {
    if (!this.alive() || this.resetLatched) return; // latched after a chip timeout: no re-engagement (K8a.5)
    // K-RESUME: a DEAD player starts no fight (a henchman's shout or a stray hit between the death and the resume)
    if (!ctx.player || !ctx.player.alive()) return;
    if (this.aware !== 'alert') {
      this.aware = 'alert';
      ctx.events.emit('awareness', { enemyId: this.id, pos: { ...this.pos }, level: 'alert', reason: 'boss' });
    }
    if (this.engaged) return;
    ctx.events.emit('bossEngaged', { enemyId: this.id, fortId: this.fortId, name: this.name, boss: this.boss });
    this.setState('approach', 0);
    this.decideIn = 0.3;
    const at = this.lastKnown ?? ctx.player?.pos ?? this.pos;
    for (const h of this.henchmen) if (h.alive()) h.notice(ctx, at, 'boss');
  }

  /** The fight is over for now (player dead / gone beyond the leash): reset everything and walk home. */
  private disengage(ctx: SimContext): void {
    this.cancelChopTell(); // a pending announced tell is settled before the fight's end is announced
    ctx.events.emit('bossDisengaged', { enemyId: this.id, fortId: this.fortId });
    this.abortAttack();
    this.health.reset();
    this.deadSpots = [];
    this.beadsEarned = 0; // a reset fight bleeds afresh
    this.beadsTaken = 0;
    this.poise = K.poise;
    this.poiseIdle = Infinity;
    this.phase = 1;
    this.enraged = false;
    this.phaseEvents = []; // no bossPhase after bossDisengaged
    this.waveQueue = [];
    this.nextWaveAt = -Infinity;
    this.cutCleavers(); // nothing of the abandoned fight may land (B2)
    this.steep?.clearExcluded();
    this.looks.plan = this.looks.reach = null;
    this.planner?.clearExcluded(); // a reset fight starts with every route leg open
    this.throwReadyAt = 0;
    this.perchThrows = 0;
    this.perchLeapOwed = false;
    this.lastKnown = null;
    this.lostAt = null;
    this.searchGoal = null;
    this.clearReach();
    this.holdSpot = null;
    this.clearChip();
    this.seekUntil = -Infinity;
    this.targetId = null;
    this.history = [];
    this.aware = 'unaware';
    ctx.events.emit('awareness', { enemyId: this.id, pos: { ...this.pos }, level: 'unaware', reason: 'boss' });
    // henchmen: the first `start` living ones stand down at the camp posts; extras leave; missing ones are refilled
    const living = this.henchmen.filter((h) => h.alive());
    living.forEach((h, k) => (k < K.henchmen.start ? h.standDown(ctx) : h.despawn()));
    // the stayers take the camp's posts back (a vaulted / run-in survivor too), sitting where the post sits
    const free = [...this.henchPosts];
    for (const h of living.slice(0, K.henchmen.start)) {
      if (!free.length) break;
      free.sort((a, b) => distXZ(a.pos, h.pos) - distXZ(b.pos, h.pos));
      const post = free.shift()!;
      h.assignPost(post.pos, post.yaw, post.rest);
    }
    this.henchmen = this.henchmen.filter((h) => h.alive());
    this.refillPending = true;
    this.returnT = 0;
    this.setState('return', 0);
  }

  /** His henchmen's stand-down filter: a player outside his arena while his chip-timeout reset is latched (K8a.6). */
  private readonly latchFilter = (q: Vec3): boolean => this.resetLatched && !boxContains(this.courtyard, q);
  /**
   * The latch ends once the camp is restored (he stands at his post, dormant; every henchman unaware, none owed) and the
   * player is back on ground he can reach inside his arena — or at once when the player backs out beyond the leash, or
   * when the player inside his arena has his henchmen fighting (a grunt saw him walk in).
   */
  private updateLatch(ctx: SimContext): void {
    const p = ctx.player;
    if (!p || !p.alive()) return;
    const beyond = !boxContains(this.courtyard, p.pos) && distXZ(p.pos, this.post) > K.leash;
    const inside = boxContains(this.courtyard, p.pos) && this.reachable(p.pos);
    const hench = this.henchmen.filter((h) => h.alive());
    const restored = this.state === 'dormant' && distXZ(this.pos, this.post) <= 0.6 && !this.refillPending && hench.every((h) => h.awareness() === 'unaware');
    const fighting = hench.some((h) => h.awareness() === 'alert');
    if (beyond || (inside && (restored || fighting))) this.resetLatched = false;
    // standing down: his henchmen do not pursue — nor take thrown hits from — that player outside the arena on their
    // way home. The filter reads the LIVE latch, so every exit (restored, leash, fighting, a blade) ends it at once
    for (const h of hench) h.ignorePlayer = this.latchFilter;
  }

  /** Cleavers still in flight vanish (the kit's projectile `cut()`: removed the way it expires — no impact event). */
  private cutCleavers(): void {
    for (const c of this.cleavers) if (c.alive()) (c as ProjectileLike & { cut?: () => void }).cut?.();
    this.cleavers = [];
  }

  /**
   * Henchmen that LEFT (despawned / fled / vault called off) report `gone()`; the Sim removes them after its actor loop.
   * Here only the King's own bookkeeping: they leave his roster, and a called-off arrival is owed again.
   */
  private pruneGone(ctx: SimContext): void {
    // a henchman whose vault was called off (no safe landing) is owed again: it arrives with the next wave attempt
    const aborted = this.henchmen.filter((h) => h.wasVaultAborted()).length;
    if (aborted && this.engaged && this.alive()) {
      this.waveQueue.unshift(aborted);
      this.nextWaveAt = ctx.time + KING_AI.waveRetry;
    }
    this.henchmen = this.henchmen.filter((h) => !h.isGone());
  }

  // ---------------------------------------------------------------- per step
  update(ctx: SimContext): void {
    const dt = ctx.dt;
    this.now = ctx.time;
    this.stepFrom = { ...this.pos };
    this.stepDt = dt;
    if (!this.placed) {
      this.placed = true;
      placeOnGround(ctx.physics, this.pos, KING_R);
    }
    if (!this.admit(ctx)) return;
    // the group's King — alive or fallen, while he is in the sim — keeps it: a later King of his id or group added
    // since his admission is rejected before it is ever touched (no second bossDefeated from a duplicate)
    for (const a of ctx.actors) if (a !== this && isKing(a) && (a.id === this.id || a.groupId === this.groupId) && eligibleOwner(a)) a.rejectDuplicate(ctx, this.id);
    this.squad!.join(this);
    this.health.tick(dt);
    this.stateTime += dt;
    this.wish = { x: 0, z: 0 };
    this.steer.clearOutputs();
    this.steer.tick(dt);
    this.gaitT += dt;
    this.aimPivotYaw = null; // set again by startAttack while he pivots onto an attack's target
    this.creepPivot = false;
    if (this.state === 'dead') {
      this.deadTime += dt;
      this.pruneGone(ctx);
      this.integrate(ctx, false);
      this.updateAnim(dt);
      return;
    }
    if (!this.henchSetUp) this.setUpHenchmen(ctx);
    this.pruneGone(ctx);
    this.cleavers = this.cleavers.filter((c) => c.alive());
    this.perceive(ctx);
    const p = ctx.player;
    // the camp fight as tuned while BOTH he and his target are inside his courtyard; otherwise the moves are unbound
    // (pursuit) — also back INTO the court after a player who returned there while he is still outside (his route in
    // through an opening, never the camp steering pressing at the wall from outside)
    const aimNow = this.aimPoint(ctx) ?? (p ? p.pos : null);
    this.campTarget = KING_TEST.legacyCamp || !aimNow || (this.outsideBy(aimNow) <= 0 && (!this.engaged || this.outsideBy(this.pos) <= 0));
    // leash / death first: nothing of an abandoned fight acts this step
    // a dead player ends a latched chip reset too (the resume starts a normal encounter)
    if (this.resetLatched && (!p || !p.alive())) this.resetLatched = false;
    if (this.engaged) {
      if (!p || !p.alive()) {
        this.disengage(ctx);
      } else if (KING_TEST.legacyCamp && !this.isPhased(p) && !boxContains(this.courtyard, p.pos) && distXZ(p.pos, this.post) > K.leash) {
        this.disengage(ctx);
      } else if (KING_TEST.legacyCamp && this.deflectArmed) {
        // the chip rule: a perceived, reachable player ends it; unreachableReset of it → he resets the encounter
        if (this.perceived && this.reachable(p.pos)) this.clearChip();
        else if (this.pressureSince !== null && ctx.time - this.pressureSince >= KING_AI.unreachableReset) {
          this.disengage(ctx);
          this.resetLatched = true;
          for (const h of this.henchmen) if (h.alive()) h.ignorePlayer = this.latchFilter;
        }
      }
    }
    if (this.resetLatched) this.updateLatch(ctx);
    if (this.engaged && !KING_TEST.legacyCamp && p && p.alive()) {
      this.syncGeometry(ctx);
      this.updateReach(ctx, p);
    }
    else this.clearReach();
    this.lookAgain(ctx); // (on his way home too)
    for (const ph of this.phaseEvents) ctx.events.emit('bossPhase', { enemyId: this.id, fortId: this.fortId, phase: ph, boss: this.boss });
    this.phaseEvents = [];
    if (this.engaged && this.waveQueue.length > 0 && ctx.time >= this.nextWaveAt) this.spawnWave(ctx);
    if (this.refillPending && !this.engaged) this.refillHenchmen(ctx);
    // poise regen (not while the player is lost to a phase: no regen then)
    if (this.state !== 'stagger' && this.lostAt === null) {
      this.poiseIdle += dt;
      if (this.poiseIdle >= KING_AI.poiseRegenDelay) this.poise = Math.min(K.poise, this.poise + KING_AI.poiseRegen * dt);
    }
    // OPEN CAMP: while he waits at his post the ground planner's grids (his body's and his henchmen's) round his camp are
    // sampled a little each step, so his first chase never pays for them in one frame
    // (and then the ways between their cells; engaged, on his way home or dead: nothing of either)
    if (this.state === 'dormant' && !KING_TEST.legacyCamp) this.warmGrids(ctx);
    let kinematic = false;
    switch (this.state) {
      case 'dormant':
        this.dormant(ctx);
        break;
      case 'return':
        this.walkHome(ctx);
        break;
      case 'approach':
      case 'hold':
        this.fight(ctx);
        break;
      case 'tell':
        this.runTell(ctx);
        break;
      case 'retell':
        this.runRetell(ctx);
        kinematic = this.stepLeft > 0;
        break;
      case 'pivot':
        this.runPivot(ctx);
        break;
      case 'swing':
        this.runSwing(ctx);
        kinematic = true;
        break;
      case 'charge':
        this.runCharge(ctx);
        kinematic = true;
        break;
      case 'leap':
        this.runLeap(ctx);
        kinematic = true;
        break;
      case 'release':
      case 'recover':
      case 'stun':
      case 'stagger':
        this.runTimed(ctx);
        break;
    }
    if (this.state === 'charge' || this.state === 'leap' || this.state === 'swing') kinematic = true;
    this.integrate(ctx, kinematic);
    this.updateAnim(dt);
  }

  /** A living, unphased player inside his arena or within his leash: a fight can happen. */
  private fightable(ctx: SimContext): boolean {
    const p = ctx.player;
    if (!p || !p.alive() || this.isPhased(p)) return false;
    return boxContains(this.courtyard, p.pos) || distXZ(p.pos, this.post) <= K.leash;
  }

  /**
   * Entering his arena engages him — unless the player SNEAKS in or is above the arena floor (on the palisade, a crate
   * stack, the watch platform): then only his senses do, which leaves the first blow to a careful player.
   */
  private enteredArena(p: Actor): boolean {
    if (!boxContains(this.courtyard, p.pos) || this.isPhased(p)) return false;
    if (stealthOf(p).sneaking) return false;
    return p.pos.y - this.post.y <= KING_AI.arenaFloorBand;
  }

  /**
   * A damaging hit from a (non-Phased) player is FRESH EVIDENCE: no longer lost — he seeks the hit's source for hitSeek
   * s (new chops still need current perception). A hit he could not answer (unperceived or unreachable) counts toward
   * the chip rule: from the chipArm-th within chipWindow s he deflects thrown projectiles.
   */
  private freshEvidence(ctx: SimContext, p: Actor): void {
    this.lostAt = null;
    this.lostFlurryDone = false;
    this.seekUntil = ctx.time + KING_AI.hitSeek;
    if (this.state === 'hold') this.setState('approach', 0);
    if (!KING_TEST.legacyCamp) return; // the open camp: no chip rule (ruling 4 replaces it)
    if (this.perceived && this.reachable(p.pos)) return;
    this.chipTimes = this.chipTimes.filter((t) => ctx.time - t <= KING_AI.chipWindow);
    this.chipTimes.push(ctx.time);
    if (this.chipTimes.length >= KING_AI.chipArm && !this.deflectArmed) {
      this.deflectArmed = true;
      this.pressureSince = ctx.time;
    }
  }
  /** On his floor and inside (or just outside) his arena: somewhere he can walk to and strike. */
  private reachable(at: Vec3): boolean {
    return Math.abs(at.y - this.pos.y) <= KING_AI.perchDy && this.outsideBy(at) <= KING_AI.outOfReach;
  }
  private clearChip(): void {
    this.chipTimes = [];
    this.deflectArmed = false;
    this.pressureSince = null;
  }
  private isPhased(p: Actor): boolean {
    const st = stealthOf(p);
    return !!st.phased || !!st.untargetable;
  }

  private know(at: Vec3, time: number): void {
    if (time < this.lastKnownTime) return;
    this.lastKnown = { ...at };
    this.lastKnownTime = time;
  }

  private perceive(ctx: SimContext): void {
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    this.perceived = false;
    this.targetId = null;
    if (!p) return;
    const engaged = this.engaged;
    let sees = false;
    if (!this.isPhased(p)) {
      const s = canSee(ctx, { pos: this.pos, yaw: this.yaw }, p, {
        range: engaged ? KING_AI.engagedRange : KING_AI.dormantRange,
        halfAngleDeg: engaged ? KING_AI.engagedHalfAngleDeg : KING_AI.dormantHalfAngleDeg,
        upDeg: 60,
        downDeg: 60,
        eyeHeight: KING_AI.eyeHeight,
      });
      // OPEN CAMP: engaged, he always knows where a detectable player is (sight lost never ends or blunts the fight)
      sees = s.seen || canHear(this.pos, p) || (engaged && distXZ(p.pos, this.pos) <= KING_AI.feel && Math.abs(p.pos.y - this.pos.y) < 3) || (engaged && !KING_TEST.legacyCamp);
    }
    if (sees) {
      this.perceived = true;
      this.targetId = p.id;
      this.know(p.pos, ctx.time);
      if (this.lostAt !== null) {
        this.lostAt = null;
        if (this.state === 'hold') this.setState('approach', 0);
      }
      if (engaged && !this.resetLatched) this.squad?.share(p.pos, ctx.time, 3);
    } else if (engaged && this.lostAt === null && (this.isPhased(p) || (ctx.time - this.lastKnownTime > KING_AI.trackGrace && ctx.time > this.seekUntil))) {
      // a Phased player — or any player he has not perceived for trackGrace — is LOST: one flurry at the last known
      // position, then he holds the centre (K8a.3 B2: never a new leap on stale information)
      this.lostAt = ctx.time;
      this.lostFlurryDone = false;
    }
    if (this.state === 'dormant' || this.state === 'return') {
      if (sees || this.enteredArena(p)) {
        this.know(p.pos, ctx.time);
        this.engage(ctx);
      }
    }
  }

  /** Where he strikes: the perceived player, else (within trackGrace / while lost) the last known position. */
  private aimPoint(ctx: SimContext): Vec3 | null {
    if (this.perceived && ctx.player) return ctx.player.pos;
    if (this.lastKnown && (ctx.time - this.lastKnownTime <= KING_AI.trackGrace || ctx.time <= this.seekUntil || this.lostAt !== null)) return this.lastKnown;
    return this.lastKnown;
  }

  // ---------------------------------------------------------------- dormant / return
  private dormant(ctx: SimContext): void {
    if (distXZ(this.pos, this.post) > 0.5) this.walkTo(ctx, this.post, 0.4);
    else this.wantYaw = this.spawn.yaw;
  }
  private walkHome(ctx: SimContext): void {
    this.returnT += ctx.dt;
    // left up on a perch (he leapt onto it): HOP down toward his post (no ring, no strike)
    if (this.pos.y - this.post.y > K.walkMaxDrop && this.grounded) {
      const d = Math.max(distXZ(this.pos, this.post), 1e-6);
      const s = Math.min(d, 4);
      const tgt = { x: this.pos.x + ((this.post.x - this.pos.x) / d) * s, y: this.post.y, z: this.pos.z + ((this.post.z - this.pos.z) / d) * s };
      const land = this.leapLanding(ctx, tgt, true);
      if (land) {
        this.hop = true;
        this.leapFrom = { ...this.pos };
        this.leapTo = land;
        this.yaw = this.wantYaw = yawToward(this.pos, land);
        this.setState('leap', KING_AI.leapFlight);
        ctx.events.emit('jump', { id: this.id, pos: { ...this.pos }, kind: 'ground' });
        return;
      }
    }
    if (distXZ(this.pos, this.post) <= 0.6 || this.returnT >= KING_AI.returnCap) {
      if (distXZ(this.pos, this.post) > 0.6) {
        const spot = standable(ctx.physics, this.post.x, this.post.z, this.post.y, KING_R, KING_H);
        if (spot) this.pos = { ...spot };
      }
      this.setState('dormant', 0);
      this.wantYaw = this.spawn.yaw;
      return;
    }
    this.walkTo(ctx, this.post, 0.4);
  }

  private walkTo(ctx: SimContext, goal: Vec3, arrive: number, speed: number = K.walkSpeed): boolean {
    if (!this.campTarget) {
      // a far goal: by the ground planner's route (round the river, a ridge, his camp's wall); near, or no route in the
      // budget: the straight line (his camp's wall rounded by its open entrances)
      // (a goal on another floor is not near, however near it is in plan: under a bridge he stood right below the player for good)
      // (nor is a player behind a wall: straight on he stood against it, or went off to one of his camp's entrances until he was 6 m away, and came back)
      // (on his way up out of the stream: that way and no other question. A running player's new place at every step cost him it, and he went to and fro down there)
      const after = goal !== this.post && !!ctx.player && distXZ(goal, ctx.player.pos) < 1.5;
      if (after && this.homing && this.homeFromBelow()) return this.walkTo(ctx, this.post, 0.5, speed);
      const wp = (distXZ(this.pos, goal) > 6 || this.onAnotherFloor(ctx, goal) || this.walledOff(ctx, goal)) && !this.stallTurn ? this.planWaypoint(ctx, goal) : null;
      if (wp) {
        // (in the stream, and he does not get on along his way: that leg is closed to him for a while, and he asks for another, as in a pursuit)
        this.still.none = null;
        if (this.heldBelow(ctx, goal, 'leg') >= KING_AI.heldHome) {
          this.excludeStalledLeg(ctx);
          this.plan = this.still.leg = null;
        }
        return this.walkOpen(ctx, wp, 0.5, speed);
      }
      this.still.leg = null;
      // down in the stream, and proven that no way leads there, or for heldHome s no answer: up to his court. The straight line ends at the bank, so meanwhile he stands
      const held = this.heldBelow(ctx, goal, 'none');
      if (goal !== this.post && (held >= KING_AI.heldHome || this.noWayTo(goal) || (held > 0 && ctx.time - this.noneAt <= held)) && this.homeFromBelow()) return this.walkTo(ctx, this.post, 0.5, speed);
      if (held >= KING_AI.heldStop || (goal === this.post && this.homing)) {
        this.wish = { x: 0, z: 0 };
        return false;
      }
      const cw = this.campWaypoint(ctx, this.pos, goal);
      return this.walkOpen(ctx, cw, cw === goal ? arrive : 0.5, speed); // a waypoint is walked to, not stopped short of
    }
    const g = this.clampInside(goal);
    const r = this.steer.seek(ctx.physics, { pos: this.pos, vel: this.vel, grounded: this.grounded }, g, speed, arrive, ctx.dt);
    this.wish = { x: this.steer.wish.x, z: this.steer.wish.z };
    if (this.steer.moveYaw !== null) this.wantYaw = this.steer.moveYaw;
    return r === 'moving';
  }

  /** A goal pulled inside the courtyard (his footprint inset). */
  /** How far (m, horizontal) `p` stands outside his courtyard (0 inside). */
  private outsideBy(p: Vec3): number {
    const c = this.courtyard;
    const dx = Math.max(c.min.x - p.x, 0, p.x - c.max.x);
    const dz = Math.max(c.min.z - p.z, 0, p.z - c.max.z);
    return Math.hypot(dx, dz);
  }
  /** A goal pulled inside the courtyard (his footprint inset). */
  private clampInside(p: Vec3): Vec3 {
    const c = this.courtyard;
    const m = KING_R + KING_AI.insetMargin;
    return { x: clamp(p.x, c.min.x + m, c.max.x - m), y: p.y, z: clamp(p.z, c.min.z + m, c.max.z - m) };
  }

  // ---------------------------------------------------------------- engaged: choose and approach
  private fight(ctx: SimContext): void {
    const p = ctx.player!;
    // a PHASED player: finish nothing new except ONE flurry at the last known position, then hold the centre
    if (this.lostAt !== null) {
      const lk = this.lastKnown ?? this.pos;
      if (!this.lostFlurryDone && ctx.time - this.lostAt <= KING_AI.lostFlurryWithin) {
        const d = distXZ(this.pos, lk);
        this.wantYaw = yawToward(this.pos, lk);
        if (d <= KING_AI.flurryStart || ctx.time - this.lostAt >= KING_AI.lostFlurryWithin - 0.6) {
          if (this.startAttack(ctx, 'flurry', lk)) this.lostFlurryDone = true;
        } else this.walkTo(ctx, lk, KING_AI.flurryStart - 0.3, K.walkSpeed);
        return;
      }
      this.lostFlurryDone = true;
      if (this.state !== 'hold') this.setState('hold', 0);
      if (!KING_TEST.legacyCamp) {
        this.searchAround(ctx, lk);
        return;
      }
      const c = this.centre();
      if (distXZ(this.pos, c) > 0.8) this.walkTo(ctx, c, 0.6);
      else this.yaw = wrapAngle(this.yaw + KING_AI.lostTurnRate * ctx.dt);
      this.wantYaw = this.yaw;
      return;
    }
    const at = this.aimPoint(ctx) ?? p.pos;
    const d = distXZ(this.pos, at);
    this.company = d <= KING_AI.heightRulesWithin && Math.abs(at.y - this.pos.y) <= KING_AI.perchDy;
    this.wantYaw = yawToward(this.pos, at);
    this.decideIn -= ctx.dt;
    this.idleT += ctx.dt;
    // the height rules (a perched target, one down a bank) read the target's height against his own floor — in the camp,
    // or near him; a target far off on rising or falling ground (the open camp's pursuit) is simply walked to
    const dy = this.campTarget || d <= KING_AI.heightRulesWithin ? at.y - this.pos.y : 0;
    if (this.unreachable) {
      this.holdAndThrow(ctx, at, d);
      return;
    }
    // a pursuit that has stopped gaining (a partial route's end, a body in the way): not reachable FOR NOW — he stands
    // and throws on his cadence while the search goes on (no ranged immunity: that stays tied to a PROVEN none)
    if (this.pursuitStalled(ctx, d) && this.throwFromHere(ctx, at, d)) return;
    // in his camp: started nothing and closed nothing for campStallTime s → the route round what is in the way
    const detour = this.campStalled(ctx, d);
    this.holdSpot = null;
    if (this.chainCharge && this.decideIn <= 0) {
      // enraged: the second charge of the pair, after its short pause (S3) — PENDING through a pivot onto its target
      // (the facing gate), dropped by the rules that dropped it before or after chainPendingMax s
      this.chainSince ??= ctx.time;
      const ok = dy <= KING_AI.perchDy && d >= 3.5 && this.chargeLaneOk(ctx, at) && ctx.time - this.chainSince <= KING_AI.chainPendingMax + 1e-9;
      if (ok && this.startAttack(ctx, 'charge', at, true)) {
        this.chainCharge = false;
        this.chainSince = null;
        return;
      }
      if (ok && this.aimPivotYaw !== null) return; // pivoting onto it: nothing else this step
      this.chainCharge = false;
      this.chainSince = null;
    }
    // PERCHED target (B1): the height rule bars GROUND attacks only — he throws from a clear lane, and every second
    // throw leaps onto the perch when he can land there
    if (dy > KING_AI.perchDy) {
      if (this.decideIn <= 0 && this.grounded && this.perchAttack(ctx, at, d)) return;
      // OPEN CAMP: a perch a walkable route goes up to (he is not out of reach) — he comes up it on foot (the planner's
      // route; a stalled pursuit stands and throws as everywhere); in his camp the throw rules stay as built
      if (!this.campTarget && !KING_TEST.legacyCamp) {
        this.walkTo(ctx, at, KING_AI.stopDistance, this.pursuitSpeed(d));
        return;
      }
      this.repositionForThrow(ctx, at, d);
      return;
    }
    // a target that stepped out through an OPEN side (beyond the courtyard by outOfReach, still inside his leash): out
    // of his reach like a perch — the cleaver at the perch cadence, never a standoff at the line (K8)
    if (this.campTarget && this.outsideBy(at) > KING_AI.outOfReach) {
      if (this.decideIn <= 0 && this.grounded && this.perchAttack(ctx, at, d)) return;
      this.repositionForThrow(ctx, at, d);
      return;
    }
    this.perchSpot = null;
    // he stands above the target (on a perch himself, or the target went down a bank he will not take): he leaps down
    // at it if he can land there; else — out of reach below — the cleaver, as at a perched target (K8: never a standoff)
    if (-dy > K.walkMaxDrop) {
      if (this.perceived && this.decideIn <= 0 && this.grounded && d >= KING_AI.leapDownMin && this.leapLanding(ctx, at, true) && this.startAttack(ctx, 'chop', at)) return;
      if (this.decideIn <= 0 && this.grounded && this.perchAttack(ctx, at, d)) return;
      if (this.repositionForThrow(ctx, at, d) || this.campTarget || KING_TEST.legacyCamp) return;
      // OPEN CAMP: nowhere on his own floor to throw from, or a spot he does not get to (the fort's wall between them): he comes down to the player by the planner's route, as he comes up to a perched one
      const down = this.planWaypoint(ctx, at);
      if (down) this.walkOpen(ctx, down, 0.5, this.pursuitSpeed(d));
      return;
    }
    // a DETOUR has priority over a strike with no clear lane to the player (the reviewer's west-wall loop: a charge into
    // the wall from the route, a stun, again): while it runs, nothing starts until the route has brought him to a lane
    const blind = detour && !this.laneTo(ctx, at);
    if (this.decideIn <= 0 && this.grounded && Math.abs(dy) < 2.5 && !blind) {
      const pick = this.choose(ctx, at, d);
      if (pick && this.startAttack(ctx, pick, at)) return;
    }
    // the flurry cannot reach from here (cover / a body / an edge between): REPOSITION round it to a spot whose step-in
    // reaches (K8b.2) — never another flurry from the same spot
    if (this.flurryBlocked && d <= KING_AI.flurryStart + 1.5) {
      if (!this.flankGoal || ctx.time >= this.flankUntil) {
        this.flankGoal = this.findSpot(ctx, at, [1.6, 2.1, 2.8, 3.4], (q) => distXZ(q, this.pos) > 0.4 && this.flurryReaches(ctx, at, q));
        this.flankUntil = ctx.time + 1.0;
      }
      if (this.flankGoal) {
        if (detour && this.campDetour(ctx, at, d)) return;
        this.walkTo(ctx, this.flankGoal, 0.3);
        if (KING_TEST.legacyCamp) this.wantYaw = yawToward(this.pos, at); // (today's King faced the target sliding round)
        return;
      }
    } else this.flurryBlocked = false;
    if (detour && this.campDetour(ctx, at, d)) return;
    // OPEN CAMP: the flurry's step-in falls short from here and there is no better place beside the player (a bank, the bed of a stream): he walks closer than he would
    const near = this.flurryBlocked && !this.flankGoal && !this.campTarget ? KING_AI.flurryContact + 0.1 : KING_AI.stopDistance;
    if (d > near) this.walkTo(ctx, at, near, this.pursuitSpeed(d));
  }

  /** The in-camp no-progress count: true while he has started nothing and closed less than campStallGain m on the
   *  player in campStallTime s of his camp fight (an attack, a stun, a leap in between: a fresh count). */
  private campStalled(ctx: SimContext, d: number): boolean {
    if (!this.campTarget || KING_TEST.legacyCamp || !ctx.player?.alive()) {
      this.campProg = null;
      this.campDetouring = false;
      return false;
    }
    const resumed = ctx.time - this.campSeen > 2.5 * ctx.dt;
    this.campSeen = ctx.time;
    const pr = this.campProg;
    // a detour runs until a strike starts from it (a lane it brought him to: the gate below lets a laned strike start
    // at any time) or its route is done or fails (campDetour) — not merely until he is 0.5 m nearer, nor until a lane
    // flickers open at a wall's end (seed 31 paced the U's mouth: the lane came, his straight steering took him back
    // into the U, the detour began again)
    if (pr && !resumed && this.campDetouring) return true;
    if (!pr || resumed || d < pr.d - KING_AI.campStallGain) {
      this.campProg = { d, t: ctx.time, walked: 0 };
      this.campDetouring = false;
      return false;
    }
    pr.walked += Math.hypot(this.vel.x, this.vel.z) * ctx.dt;
    // a STALL, not a chase the player keeps the distance of: he has hardly moved (pressing into a wall, turning on the
    // spot), or a wall stands between them (no line from his head to the player's chest)
    const stuck = () => pr.walked < KING_AI.campStallWalk * (ctx.time - pr.t) || !this.laneTo(ctx, ctx.player!.pos);
    if (!this.campDetouring && ctx.time - pr.t >= KING_AI.campStallTime && stuck()) {
      this.campDetouring = true;
      this.campDetours++;
      this.plan = null; // a fresh route from where he stands
    }
    return this.campDetouring;
  }
  /** Where he stood when a detour last brought him on, and when; the last step it was looked at. */
  private detourFrom: { at: Vec3; t: number; seen: number } | null = null;
  /** CAUGHT ON HIS DETOUR: a route the search found but his body cannot walk (a corner he catches by a few cm) would hold him there for as long as the player stands
   *  still. Not half a metre in KING_AI.stallTime s of walking it: the leg he stands at is closed to his replanning for a while, as in a pursuit's stall. */
  private detourCaught(ctx: SimContext): void {
    const f = this.detourFrom;
    if (!f || ctx.time - f.seen > 2.5 * ctx.dt || distXZ(f.at, this.pos) >= 0.5) this.detourFrom = { at: { ...this.pos }, t: ctx.time, seen: ctx.time };
    else {
      f.seen = ctx.time;
      if (ctx.time - f.t < KING_AI.stallTime) return;
      this.detourFrom = null;
      this.excludeStalledLeg(ctx);
    }
  }
  /** The chase's fallback, in his camp: the ground planner's route round what is in the way; no route (yet): the cleaver
   *  from where he stands if he has a lane, with its normal tell. False: neither (his ordinary steering this step). */
  private campDetour(ctx: SimContext, at: Vec3, d: number): boolean {
    const wp = this.planWaypoint(ctx, at);
    if (wp) {
      this.detourCaught(ctx);
      this.walkOpen(ctx, wp, 0.5, K.walkSpeed);
      return true;
    }
    if (this.throwFromHere(ctx, at, d)) return true;
    // no route: once the search has answered (not still pending), the detour is over — his ordinary steering resumes
    if (this.plan && this.plan.at > -Infinity && !this.plan.path) {
      this.campDetouring = false;
      this.campProg = null;
    }
    return false;
  }
  /** A clear lane from his head to the player's chest (no wall between them). */
  private laneTo(ctx: SimContext, at: Vec3): boolean {
    return ctx.physics.lineOfSight({ x: this.pos.x, y: this.pos.y + KING_H * 0.9, z: this.pos.z }, this.targetChest(ctx, at));
  }
  /** His in-camp detour is under way (bench, tests). */
  detouring(): boolean {
    return this.campDetouring;
  }

  /**
   * OPEN CAMP walking (a goal outside his courtyard): the steerer, and where its way — or the straight line — runs off a
   * drop he will not walk down (K.walkMaxDrop) or into a solid, he FOLLOWS THE EDGE: the first direction by angle from
   * the goal on a committed side that his footing accepts; stuck edgeFlipAfter s on one side → the other side once, then
   * a fresh steering episode.
   */
  private walkOpen(ctx: SimContext, g: Vec3, arrive: number, speed: number): boolean {
    const dx = g.x - this.pos.x;
    const dz = g.z - this.pos.z;
    const gd = Math.hypot(dx, dz);
    const seek = (): SteerResult => {
      const r = this.steer.seek(ctx.physics, { pos: this.pos, vel: this.vel, grounded: this.grounded }, g, speed, arrive, ctx.dt);
      this.wish = { x: this.steer.wish.x, z: this.steer.wish.z };
      if (this.steer.moveYaw !== null) this.wantYaw = this.steer.moveYaw;
      return r;
    };
    if (gd <= arrive || !this.grounded) {
      this.edge = null;
      return seek() === 'moving';
    }
    const gdir = { x: dx / gd, y: 0, z: dz / gd };
    if (this.openPathOk(ctx, gdir)) {
      const r = seek();
      const l = Math.hypot(this.wish.x, this.wish.z);
      if (r === 'moving' && l > 1e-6 && this.openPathOk(ctx, { x: this.wish.x / l, y: 0, z: this.wish.z / l })) {
        if (this.edge) this.steer.resetEpisode();
        this.edge = null;
        return true;
      }
    }
    const base = Math.atan2(gdir.x, gdir.z);
    if (!this.edge || distXZ(this.edge.goal, g) > 2) {
      // the side whose first acceptable direction lies nearer the goal's
      let side: 1 | -1 = 1;
      pick: for (let a = 10; a <= 170; a += 10)
        for (const sd of [1, -1] as const)
          if (this.openPathOk(ctx, { x: Math.sin(base + sd * deg(a)), y: 0, z: Math.cos(base + sd * deg(a)) })) {
            side = sd;
            break pick;
          }
      this.edge = { goal: { ...g }, side, stuck: 0, flips: 0 };
    }
    const e = this.edge;
    let dir: Vec3 | null = null;
    for (let a = 10; a <= 170 && !dir; a += 10) {
      for (const side of [e.side, -e.side as 1 | -1]) {
        if (e.flips === 0 && side !== e.side && a < 170) continue; // committed to one side until it flips
        const y = base + side * deg(a);
        const d = { x: Math.sin(y), y: 0, z: Math.cos(y) };
        if (this.openPathOk(ctx, d)) {
          dir = d;
          break;
        }
      }
    }
    if (!dir || Math.hypot(this.vel.x, this.vel.z) < 0.3) e.stuck += ctx.dt;
    else e.stuck = 0;
    if (e.stuck >= 1.0) {
      e.stuck = 0;
      e.side = -e.side as 1 | -1;
      if (e.flips++ >= 1) {
        this.edge = null;
        this.steer.resetEpisode();
      }
    }
    if (!dir) {
      this.wish = { x: 0, z: 0 };
      return false;
    }
    this.wish = { x: dir.x * speed, z: dir.z * speed };
    this.wantYaw = Math.atan2(dir.x, dir.z);
    return true;
  }
  /** Water too deep for a step of his. Never one that is no deeper than where he stands: at the limit he could not take the first small step out of it, and stood there. */
  private stepTooDeep(ctx: SimContext, x: number, z: number): boolean {
    const w = this.waterDepth(ctx, x, z, this.pos.y);
    return w > K.pursuit.wadeDepth + KING_AI.wadeSlack && w > this.waterDepth(ctx, this.pos.x, this.pos.z, this.pos.y);
  }
  /** His footing along `d` over the next 1.2 m (no drop deeper than walkMaxDrop, no hazard) and room for his body. */
  private openPathOk(ctx: SimContext, d: Vec3): boolean {
    for (const s of [0.1, 0.4, 0.8, 1.2]) {
      const x = this.pos.x + d.x * s;
      const z = this.pos.z + d.z * s;
      if (!supportedAt(ctx.physics, this.pos, x, z, KING_R, KING_H, K.walkMaxDrop) || this.stepTooDeep(ctx, x, z)) return false;
    }
    // a STALL's fallback walk (a new mode, never less careful than his footing probe): no step into the player's live
    // fire — he goes round it or holds. (His ordinary pursuit, charge and leap ignore the player's fire by design: it is
    // the player's damage tool, and his answer to it is his own.)
    if (this.stallTurn) {
      const fire = fireField(ctx.physics);
      // as far ahead as he needs to stop from his speed, and his body's reach beyond that
      const reach = Math.hypot(this.vel.x, this.vel.z) ** 2 / (2 * 30) + KING_R + 0.6;
      for (let s = 0.4; s <= reach + 1e-6; s += 0.4) if (fire.burns(ctx, setV(FIRE_P, this.pos.x + d.x * s, this.pos.y, this.pos.z + d.z * s), 'enemy')) return false;
    }
    const x = this.pos.x + d.x * 0.6;
    const z = this.pos.z + d.z * 0.6;
    return ctx.physics.isFree(bodyBox({ pos: { x, y: this.pos.y + MOVE.stepHeight + 0.02, z }, radius: KING_R * 0.9, height: KING_H - MOVE.stepHeight - 0.05 }));
  }
  private edge: { goal: Vec3; side: 1 | -1; stuck: number; flips: number } | null = null;
  private planner: GroundPlanner | null = null;
  private henchPlanner: GroundPlanner | null = null;
  private warmed = false;
  /** The ground round his post whose answers are worked out ahead, in rings: in each his own planner's first, then his men's (`henchPlanner`: the numbers of `banditHome`). */
  private aheadGrounds: readonly AheadGround[] = [];
  private warmGrids(ctx: SimContext): void {
    if (this.warmed) {
      // (never in a step that has sampled cells; done, it costs next to nothing, until a gate moves. Asked for 0 units it only says whether that ring is done)
      if (!this.aheadGrounds.length) this.aheadGrounds = ringsRound(`king ${this.id}`, this.post);
      for (const ring of this.aheadGrounds) {
        if (workAhead(ctx.physics, ring, ctx.time, 0)) continue;
        workAhead(ctx.physics, ring, ctx.time, KING_AI.aheadBudget);
        return;
      }
      return;
    }
    if (!this.planner) this.planner = new GroundPlanner(ctx.physics, KING_R, KING_H, K.walkMaxDrop, K.pursuit.wadeDepth);
    if (!this.henchPlanner) this.henchPlanner = new GroundPlanner(ctx.physics, BANDIT_R, BANDIT_H, BANDIT_AI.maxDrop);
    const a = this.planner.warm(this.post, KING_AI.warmRadius, KING_AI.warmBudget);
    const b = a && this.henchPlanner.warm(this.post, KING_AI.warmRadius, KING_AI.warmBudget);
    this.warmed = a && b;
  }
  private plan: { goal: Vec3; path: Vec3[] | null; at: number } | null = null;
  /** His current route reaches the player (not a partial one, not none): a detour may lead away from him a while. */
  private planFull = false;
  /** His route is one of the second look's. */
  private planSteep = false;
  /** Where his planner has PROVEN that there is no way, he looks again with his real footing (groundPath.ts, `footing`): over ground that falls away to one side, as
   *  beside the causeway of his moat. IN THE BACKGROUND, on a budget of its own: the "no" is given at once, as before, and only a way it FINDS counts, from then on. So
   *  a player out of his reach on a perch, and everything his men search meanwhile, is as it was. */
  private steep: GroundPlanner | null = null;
  /** Its two questions (his route, his reach check): the place asked for, is it still being searched, and the last answer with a way. */
  private readonly looks: Record<'plan' | 'reach', { goal: Vec3; goalDy: number; avoid: boolean; open: boolean; way: Vec3[] | null; at: number } | null> = { plan: null, reach: null };
  private findWay(ctx: SimContext, ask: 'plan' | 'reach', goal: Vec3, goalDy: number, avoidExcluded: boolean): PathResult {
    if (!this.planner) this.planner = new GroundPlanner(ctx.physics, KING_R, KING_H, K.walkMaxDrop, K.pursuit.wadeDepth);
    const r = this.planner.path(this.pos, goal, goalDy, ctx.time, avoidExcluded);
    // (none only because a leg he could not walk is closed to him for a while: there is a way, and he waits for it as before)
    if (r !== null || (avoidExcluded && this.planner.excluding(ctx.time))) {
      if (r !== PENDING) this.looks[ask] = null;
      if (ask === 'plan' && r !== PENDING) this.planSteep = false;
      return r;
    }
    const l = this.looks[ask];
    const same = !!l && distXZ(l.goal, goal) <= KING_AI.lookSame && Math.abs(l.goal.y - goal.y) <= KING_AI.lookSame;
    const way = same && l.way && ctx.time - l.at <= KING_AI.lookGood ? l.way : null;
    if (!l || !l.open) this.looks[ask] = { goal: { ...goal }, goalDy, avoid: avoidExcluded, open: true, way, at: way ? l!.at : -Infinity };
    if (ask === 'plan') this.planSteep = way !== null;
    return way && way.map((q) => ({ ...q }));
  }
  /** The second look goes on, every step (a question in the background is answered over several). */
  private lookAgain(ctx: SimContext): void {
    for (const ask of ['reach', 'plan'] as const) {
      const l = this.looks[ask];
      if (!l || !l.open) continue;
      if (!this.steep) this.steep = new GroundPlanner(ctx.physics, KING_R, KING_H, K.walkMaxDrop, K.pursuit.wadeDepth, GRID.deckAbove, true);
      const r = this.steep.path(this.pos, l.goal, l.goalDy, ctx.time, l.avoid);
      if (r === PENDING) return; // (one at a time)
      const way = Array.isArray(r) ? r : null; // (a search that ran into its limits proves nothing: the "no" stands)
      const news = way !== null && l.way === null;
      this.looks[ask] = { ...l, open: false, way, at: ctx.time };
      if (!news) continue;
      if (ask === 'plan') this.plan = null; // a way after all: he asks for his route again on this step
      else this.reachCheckAt = ctx.time;
    }
  }
  /** What he has asked his planner for and has no answer about yet, as his men do (bandit.ts `routeAsk`): asked for a RUNNING player's new place on every step, a search
   *  that takes several begins anew each time and never ends (he stood some 4 s so, his way to a place long left). Only while the goal he WANTS moves on, though: he has
   *  others in turn with the player (a place to throw from), and a goal that jumps is another one, asked for at once. */
  private planAsk: { goal: Vec3; want: Vec3; at: number } | null = null;
  /** When his planner last proved that no way leads to a place he asked about. */
  private noneAt = -Infinity;
  /** Where no way ends on the goal's own floor, and until when he takes that for proven. */
  private noFloorWay: { goal: Vec3; until: number } | null = null;
  /** Does `goal` lie on a floor more than perchDy above or below his feet? Both it and the floor under it: a player in the middle of a jump is on his own
   *  floor, and so is one who rests on the rim of a bank with his middle over the drop. */
  private onAnotherFloor(ctx: SimContext, goal: Vec3): boolean {
    if (this.campTarget || KING_TEST.legacyCamp || !KING_TEST.heights) return false;
    if (Math.abs(goal.y - this.pos.y) <= KING_AI.perchDy) return false;
    return Math.abs(ctx.physics.groundHeight(goal.x, goal.z, goal.y + 0.1).y - this.pos.y) > KING_AI.perchDy;
  }
  /** Is `goal` the player (not his post, a place to throw from or to flank him from), with something solid between the two, 1 m over their feet? One line of sight;
   *  walkTo asks it last, only when he is near and on the same floor. */
  private walledOff(ctx: SimContext, goal: Vec3): boolean {
    if (!KING_TEST.walls || goal === this.post || !ctx.player || distXZ(goal, ctx.player.pos) >= 1.5) return false;
    return !ctx.physics.lineOfSight({ x: this.pos.x, y: this.pos.y + 1, z: this.pos.z }, { x: goal.x, y: goal.y + 1, z: goal.z });
  }
  /** The ground planner's next waypoint toward `goal` (replanned every second, or when the goal moved 3 m; a query with
   *  no route waits 2 s), about 4 m ahead along the route; null without a route. */
  private planWaypoint(ctx: SimContext, goal: Vec3): Vec3 | null {
    const p0 = this.plan;
    const wait = p0 && !p0.path ? 2 : 1;
    if (!p0 || ctx.time - p0.at >= wait || ((p0.path || this.homing || this.belowCourt()) && distXZ(p0.goal, goal) > 3)) {
      const a = this.planAsk;
      const asked = a && ctx.time - a.at <= GRID.staleAfter && distXZ(a.want, goal) <= KING_AI.goalJump ? a : { goal: { ...goal }, want: goal, at: 0 };
      asked.want = { ...goal };
      asked.at = ctx.time;
      // a goal on another floor: a way that ends on THAT floor first; a proven "no" to it, and he asks as ever (a way to right below it, to throw or leap from)
      const no = this.noFloorWay;
      // (nor where the reach check has just proven that none leads there, a roof: it asks the same, and asked again he lost the way he was on and ran to and fro in his court)
      const other = this.onAnotherFloor(ctx, asked.goal) && !this.fromDeadSpot(ctx, asked.goal) && !(no && ctx.time < no.until && distXZ(no.goal, asked.goal) <= 3);
      let r = this.findWay(ctx, 'plan', asked.goal, other ? KING_AI.perchDy : Infinity, true);
      if (other && r === null) {
        this.noFloorWay = { goal: { ...asked.goal }, until: ctx.time + KING_AI.noFloorWayFor };
        r = PENDING; // (the other question from the next step on)
      }
      this.planAsk = r === PENDING ? asked : null;
      // PENDING (the step's sampling budget ran out): keep the old route, ask the same again next step
      if (r === PENDING) {
        if (!p0) this.plan = { goal: { ...goal }, path: null, at: -Infinity };
      } else {
        const path = isPartial(r) ? (r.partial.length ? r.partial : null) : r;
        // (no way to where the goal was: that says nothing about where it is now, and he asks for that at once)
        this.plan = { goal: asked.goal, path, at: path || distXZ(asked.goal, goal) <= 3 ? ctx.time : -Infinity };
        this.planFull = Array.isArray(r);
        if (!path) this.noneAt = ctx.time;
      }
    }
    const path = this.plan?.path;
    if (!path || !path.length) return null;
    while (path.length > 1 && distXZ(this.pos, path[0]) < 1.2) {
      // (the route points he passed, the last two: a stalled leg may lie between them — a point "passed" in plan from
      // below a riser he cannot climb)
      this.passed = [this.passed[1] ?? null, path.shift()!].filter((q): q is Vec3 => !!q).slice(-2);
    }
    // the farthest route point within ~5 m that his body reaches in a STRAIGHT line (never a cut corner through a post)
    let k = 0;
    let acc = distXZ(this.pos, path[0]);
    // (up out of the stream point by point: nearly at the top he took the straight line to one farther on, over the bank's edge, and slid down again)
    while (!this.homing && k < path.length - 1 && acc + distXZ(path[k], path[k + 1]) <= 5) {
      acc += distXZ(path[k], path[k + 1]);
      k++;
    }
    for (; k > 0; k--) if (this.straightClear(ctx, path[k])) break;
    // progress ALONG the route: what he covered since the last step toward the waypoint he was walking to then (a body
    // sliding along an edge it cannot cross, or standing at it, covers nothing toward its waypoint)
    if (this.wpFrom) {
      const dx = this.pos.x - this.wpFrom.x;
      const dz = this.pos.z - this.wpFrom.z;
      const ux = this.wpTo!.x - this.wpFrom.x;
      const uz = this.wpTo!.z - this.wpFrom.z;
      const l = Math.hypot(ux, uz);
      if (l > 1e-6) this.routeAdvance += Math.max(0, (dx * ux + dz * uz) / l);
    }
    this.wpFrom = { x: this.pos.x, y: this.pos.y, z: this.pos.z };
    this.wpTo = path[k];
    return path[k];
  }
  /** The last two route points he passed (the stalled leg's search). */
  private passed: Vec3[] = [];
  /** Ground covered toward his route's waypoints (m, cumulative), and where he stood / was heading at the last step. */
  private routeAdvance = 0;
  private wpFrom: Vec3 | null = null;
  private wpTo: Vec3 | null = null;
  /** His body walks straight from here to `q`: room for it every 0.5 m and footing all the way. */
  private straightClear(ctx: SimContext, q: Vec3): boolean {
    const d = distXZ(this.pos, q);
    const n = Math.max(1, Math.ceil(d / 0.5));
    let from = this.pos;
    for (let i = 1; i <= n; i++) {
      const x = this.pos.x + ((q.x - this.pos.x) * i) / n;
      const z = this.pos.z + ((q.z - this.pos.z) * i) / n;
      if (!supportedAt(ctx.physics, from, x, z, KING_R, KING_H, K.walkMaxDrop) || this.waterDepth(ctx, x, z, from.y) > K.pursuit.wadeDepth) return false;
      const y = ctx.physics.groundHeight(x, z, from.y + MOVE.stepHeight + 0.05).y;
      if (!ctx.physics.isFree(bodyBox({ pos: { x, y: y + MOVE.stepHeight + 0.02, z }, radius: KING_R * 0.95, height: KING_H - MOVE.stepHeight - 0.05 }))) return false;
      from = { x, y, z };
    }
    return true;
  }

  /**
   * OPEN CAMP ruling 4 — can he get at the player? Every pursuit.reachCheckEvery s: a player within the leap (a landing
   * on his floor or next to him), or a walking route (the ground planner, his body) to a floor within perchDy of the
   * player's feet next to him, is reachable; the query is SHORT — beyond reachQueryWithin he simply keeps closing
   * (never "unreachable" on a long search). Unreachable after a second of failed checks, reachable at once on a success.
   */
  private updateReach(ctx: SimContext, p: Actor): void {
    if (ctx.time < this.reachCheckAt) return;
    // (down in the stream, and he has no way yet, to the player or up: that question first, the step's budget is one. Asked together, the way came 1.2 s later)
    if ((this.homing || (this.belowCourt() && distXZ(this.pos, p.pos) > KING_AI.reachQueryWithin)) && !this.plan?.path) return;
    this.reachCheckAt = ctx.time + K.pursuit.reachCheckEvery;
    // while the player is untargetable (a Phase step, the stationary invisibility) "reachable" is never restored: a blink
    // is no evidence of a way to him — the checks still run, and a PROVEN failure still counts (a player who turns
    // invisible on a perch the moment he reaches it does not keep the verdict he climbed it with)
    const phased = this.isPhased(p);
    const ok = this.canReach(ctx, p.pos);
    if (ok === null) {
      this.reachCheckAt = ctx.time; // the route query ran out of this step's budget: ask again next step
      return;
    }
    // protection is remembered PER SPOT: a completed check says something only about where the player stands NOW — a
    // dead spot elsewhere goes only when a search proves THAT spot reachable, or it expires (the review of cb588548: a
    // ground check after a gate change had erased a still-unreachable roof's protection)
    if (ok && phased) return; // the last verdict stands
    if (ok) {
      this.clearReach();
      this.deadSpots = this.deadSpots.filter((q) => !this.nearSpot(q, p.pos));
      return;
    }
    // a spot PROVEN out of his reach stays so for KING_AI.deadSpotMemory s: thrown weapons from it are cut at once (a
    // player stepping on and off it faster than the 1 s hysteresis gains nothing)
    // an UNEXPIRED proof is never evicted by count: entries leave by their expiry (pruned first) or by a completed search
    // proving that spot reachable; should the bound ever fill with unexpired entries, the nearest two MERGE (the newer
    // time) rather than one being dropped
    const spots = [...this.deadSpots.filter((q) => ctx.time - q.at < KING_AI.deadSpotMemory && !this.nearSpot(q, p.pos)), { ...p.pos, at: ctx.time }];
    while (spots.length > KING_AI.deadSpotsMax) {
      let bi = 0;
      let bj = 1;
      let bd = Infinity;
      for (let i = 0; i < spots.length; i++)
        for (let j = i + 1; j < spots.length; j++) {
          const d = Math.hypot(spots[i].x - spots[j].x, spots[i].y - spots[j].y, spots[i].z - spots[j].z);
          if (d < bd) [bd, bi, bj] = [d, i, j];
        }
      const a = spots[bi];
      const b = spots[bj];
      spots[bi] = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2, at: Math.max(a.at, b.at) };
      spots.splice(bj, 1);
    }
    this.deadSpots = spots;
    if (this.unreachableSince === null) this.unreachableSince = ctx.time;
    if (ctx.time - this.unreachableSince >= KING_AI.unreachableAfter - 1e-9) this.unreachable = true;
  }
  /** A gate or seal opened or closed (the planner's generation moved): NAVIGATION made against the old geometry is
   *  dropped at once (routes, the pursuit's progress), and reach is checked again this step — but the last PROVEN
   *  ranged protection (out of reach, its dead spots) stays in force until that re-check completes, and "reachable"
   *  stays until a completed search proves no route (a gate anywhere on the map must not open a window on a perch). */
  private planGen = -1;
  private syncGeometry(ctx: SimContext): void {
    if (!this.planner) this.planner = new GroundPlanner(ctx.physics, KING_R, KING_H, K.walkMaxDrop, K.pursuit.wadeDepth);
    this.steep?.sync();
    const g = this.planner.sync();
    if (this.planGen === -1) this.planGen = g;
    if (g === this.planGen) return;
    this.planGen = g;
    this.looks.plan = this.looks.reach = null;
    this.reachCheckAt = ctx.time;
    this.plan = null;
    this.planFull = false;
    this.pursuitProg = null;
    this.stallTurn = false;
  }
  private deadSpots: (Vec3 & { at: number })[] = [];
  private nearSpot(q: Vec3, p: Vec3): boolean {
    return distXZ(q, p) <= KING_AI.deadSpotRadius && Math.abs(q.y - p.y) <= KING_AI.perchDy;
  }
  /** The player throws from a spot proven out of his reach within the last deadSpotMemory s. */
  private fromDeadSpot(ctx: SimContext, p: Vec3): boolean {
    return this.deadSpots.some((q) => ctx.time - q.at < KING_AI.deadSpotMemory && this.nearSpot(q, p));
  }
  private clearReach(): void {
    this.unreachable = false;
    this.unreachableSince = null;
  }
  /** Can he get at `at`? null = not known yet (the route query ran out of this step's sampling budget). */
  private canReach(ctx: SimContext, at: Vec3): boolean | null {
    const d = distXZ(this.pos, at);
    if (d > (KING_TEST.stream ? KING_AI.reachQueryFar : KING_AI.reachQueryWithin)) return true;
    const dy = at.y - this.pos.y;
    if (Math.abs(dy) <= KING_AI.perchDy && d <= KING_AI.flurryStart) return true;
    // a leap that actually brings his ring onto the player (a landing within chop.radius of him, in leaping range)
    const land = d <= KING_AI.leapRangeMax + 1.2 ? this.leapLanding(ctx, at, Math.abs(dy) > KING_AI.perchDy) : null;
    // (…and nothing between: he leapt at a palisade for good, the player 2 m behind it)
    if (land && distXZ(land, at) <= K.chop.radius && (!KING_TEST.heights || ctx.physics.lineOfSight({ x: land.x, y: land.y + 1.2, z: land.z }, this.targetChest(ctx, at)))) return true;
    const r = this.findWay(ctx, 'reach', at, KING_AI.perchDy, false);
    // only a PROVEN none is a failure: a limit (the cap, a clipped window) keeps him pursuing
    return r === PENDING ? null : r !== null;
  }
  /** The pursuit's progress: his best distance to the player (no full route) or where he stood (a full route), and when
   *  he last gained KING_AI.stallGain on it. */
  private pursuitProg: { d: number; adv: number; t: number; full: boolean } | null = null;
  /** The last step pursuitStalled ran (it runs only while he pursues: an attack in between restarts the count). */
  private pursuitSeen = -Infinity;
  /** In-camp no-progress count (campStalled): the distance at the last gain and when; the last step it ran. */
  private campProg: { d: number; t: number; walked: number } | null = null;
  private campSeen = -Infinity;
  private campDetouring = false;
  /** Times the in-camp fallback took over (tests, bench). */
  campDetours = 0;
  /** In a stall's turn: his walking ignores the route that stalled him (the straight line, his camp's entrances). */
  private stallTurn = false;
  /**
   * Open camp: no real progress over KING_AI.stallTime s of pursuit — stalled for the next stallTime s (then he pursues
   * again: a route the search found in the meantime is taken). Progress is measured by what he is doing: with no full
   * route, KING_AI.stallGain m gained on the player; FOLLOWING A FULL ROUTE, stallGain m covered TOWARD ITS WAYPOINTS (a
   * detour first leads away from the player, so his distance to the player says nothing — but a body standing at, or
   * sliding along, the edge of a leg it cannot walk covers nothing toward its waypoint). Only time spent pursuing counts.
   */
  /** A stall's turn has just begun: the leg of his route he could not walk — from his cell to the route's next point —
   *  is excluded from his replanning for KING_AI.legExcludeFor s (the planner would otherwise send him straight back). */
  private excludeStalledLeg(ctx: SimContext): void {
    const path = this.plan?.path;
    if (!this.planner || !this.planFull || !path || !path.length) return;
    // the route's legs (consecutive points, the two he last passed included) that pass within KING_AI.stallLegNear m of
    // where he stands: the one he could not walk is among them (at most three)
    const pts = [...this.passed, ...path.slice(0, 3)];
    let n = 0;
    for (let i = 0; i + 1 < pts.length && n < 3; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const ex = b.x - a.x;
      const ez = b.z - a.z;
      const l2 = ex * ex + ez * ez || 1;
      const t = clamp(((this.pos.x - a.x) * ex + (this.pos.z - a.z) * ez) / l2, 0, 1);
      if (Math.hypot(this.pos.x - (a.x + ex * t), this.pos.z - (a.z + ez * t)) > KING_AI.stallLegNear) continue;
      if ((this.planSteep && this.steep ? this.steep : this.planner).excludeLeg(a, b, ctx.time + KING_AI.legExcludeFor)) n++;
    }
    if (n) {
      this.plan = null; // replan with the legs excluded when the turn is over
      this.planFull = false;
      this.passed = [];
    }
  }
  private pursuitStalled(ctx: SimContext, d: number): boolean {
    if (this.campTarget || KING_TEST.legacyCamp) {
      this.pursuitProg = null;
      this.stallTurn = false;
      return false;
    }
    const full = !!(this.planFull && this.plan?.path);
    const resumed = ctx.time - this.pursuitSeen > 2.5 * ctx.dt; // back from an attack, a stun, a leap: a fresh count
    this.pursuitSeen = ctx.time;
    const pr = this.pursuitProg;
    // a stall's turn runs its stallTime whatever he covers in it (his walking in the turn is not the route's progress)
    if (pr && this.stallTurn && !resumed && ctx.time - pr.t < 2 * KING_AI.stallTime) return true;
    const gained = !pr || resumed || pr.full !== full || (full ? this.routeAdvance - pr.adv >= KING_AI.stallGain : d < pr.d - KING_AI.stallGain);
    if (gained) {
      this.pursuitProg = { d, adv: this.routeAdvance, t: ctx.time, full };
      this.stallTurn = false;
      return false;
    }
    const since = ctx.time - pr.t;
    if (since >= 2 * KING_AI.stallTime) {
      this.pursuitProg = { d, adv: this.routeAdvance, t: ctx.time, full }; // a stall's turn is over: pursue again
      this.stallTurn = false;
      return false;
    }
    const was = this.stallTurn;
    this.stallTurn = since >= KING_AI.stallTime;
    if (this.stallTurn && !was && full) this.excludeStalledLeg(ctx);
    return this.stallTurn;
  }
  /** A cleaver lane from where he stands at a target within throwing range: face it and throw on his cadence. */
  private throwFromHere(ctx: SimContext, at: Vec3, d: number): boolean {
    if (d > KING_AI.throwRangeMax || d < K.cleaverThrow.minRange) return false;
    if (!ctx.physics.lineOfSight(this.releaseOrigin(this.pos, at), this.targetChest(ctx, at))) return false;
    this.wantYaw = yawToward(this.pos, at);
    if (this.state !== 'approach') this.setState('approach', 0);
    if (this.decideIn <= 0 && this.grounded && ctx.time >= this.throwReadyAt) this.startAttack(ctx, 'throw', at);
    return true;
  }
  /** Ruling 4 (b): he holds the nearest walkable ground within unreachable.holdRange of the player with a cleaver lane
   *  and throws on his normal cadence. */
  private holdAndThrow(ctx: SimContext, at: Vec3, d: number): void {
    this.wantYaw = yawToward(this.pos, at);
    const chest = this.targetChest(ctx, at);
    const lane = (q: Vec3) => ctx.physics.lineOfSight(this.releaseOrigin(q, at), chest);
    const range = K.unreachable.holdRange;
    if (d <= range + 1e-6 && lane(this.pos)) {
      this.holdSpot = null;
      if (this.decideIn <= 0 && this.grounded && ctx.time >= this.throwReadyAt) this.startAttack(ctx, 'throw', at);
      return;
    }
    if (!this.holdSpot || ctx.time >= this.holdSpotUntil) {
      // a spot whose cleaver lane holds 0.3 m either way along his line to the player (where he comes to stand is never
      // exactly the spot tested: a grazing lane left him standing laneless, for good)
      const robust = (q: Vec3) => {
        const dq = distXZ(q, at) || 1;
        const ux = (at.x - q.x) / dq;
        const uz = (at.z - q.z) / dq;
        return lane(q) && lane({ x: q.x + ux * 0.3, y: q.y, z: q.z + uz * 0.3 }) && lane({ x: q.x - ux * 0.3, y: q.y, z: q.z - uz * 0.3 });
      };
      const had = this.holdSpot;
      this.holdSpot = this.findSpot(ctx, at, [range - 0.5, range - 2.5, 5, 3.5], (q) => distXZ(q, at) <= range && robust(q));
      // nowhere within his range (a player in a slot too narrow for him): from farther off, as far as the cleaver is thrown; he ran to and fro between his camp's gates
      // (on the player's floor where his own has none: from the bed of a stream he goes up there by his route)
      // (places are looked for at his own height: on his way through a dip he finds none, and keeps the one he has while the cleaver still flies from there)
      if (!this.holdSpot && KING_TEST.heights && had && distXZ(had, at) <= Math.max(...KING_AI.farSpots) + 0.5 && robust(had)) this.holdSpot = had;
      if (!this.holdSpot && KING_TEST.heights && ctx.time >= this.farSearchAt) {
        this.holdSpot = this.findSpot(ctx, at, KING_AI.farSpots, robust) ?? this.findSpot(ctx, at, KING_AI.farSpots, robust, ctx.physics.groundHeight(at.x, at.z, at.y + 0.1).y);
        // (neither height is that of the ground where such a place is: his court's, when he is down in the stream; the stream's on the far side of the south-east tower)
        if (!this.holdSpot && KING_TEST.stream) this.holdSpot = this.findSpot(ctx, at, [range - 0.5, range - 2.5, 5, ...KING_AI.farSpots], (q) => robust(q) && !this.noWayTo(q), null);
        this.farSearchAt = ctx.time + 1; // (two rings of places: not every step while there is none)
      }
      this.holdSpotUntil = ctx.time + 1;
    }
    // (walked onto exactly: a spot's lane was tested at the spot — stopping 0.5 m short of it left him laneless, for good)
    if (this.holdSpot) this.walkTo(ctx, this.holdSpot, 0.12, this.pursuitSpeed(distXZ(this.pos, this.holdSpot)));
    // nowhere at all, and he is down in the stream: up to his court by his way. Straight at the player he stood against the bank for good
    else if (this.homeFromBelow()) this.walkTo(ctx, this.post, 0.5, this.pursuitSpeed(distXZ(this.pos, this.post)));
    else if (d > range) this.walkTo(ctx, at, range, this.pursuitSpeed(d));
    // a cleaver lane from where he stands at a target a little beyond the range: throw anyway (the cadence holds)
    if (d <= KING_AI.throwRangeMax && lane(this.pos) && this.decideIn <= 0 && this.grounded && ctx.time >= this.throwReadyAt) this.startAttack(ctx, 'throw', at);
  }
  /** The player is down there with him: he fights where he stands. */
  private company = false;
  /** Is he lower than his court by more than he strikes up (in the stream's bed)? */
  private belowCourt(): boolean {
    return KING_TEST.stream && !this.campTarget && this.post.y - this.pos.y > KING_AI.perchDy && !this.company;
  }
  /** Has his planner proven that none leads to `goal`? */
  private noWayTo(goal: Vec3): boolean {
    const p = this.plan;
    return KING_TEST.stream && !!p && !p.path && p.at > -Infinity && distXZ(p.goal, goal) <= 3;
  }
  /** Down there, wanting to go somewhere: for how long (s) has he not got half a metre on, without a way (`none`) or along one (`leg`)? */
  private readonly still: Record<'none' | 'leg', { at: Vec3; t: number; seen: number } | null> = { none: null, leg: null };
  private heldBelow(ctx: SimContext, goal: Vec3, how: 'none' | 'leg'): number {
    // (he is where he wants to be, a place to throw from: that is no standing still)
    if (!this.belowCourt() || distXZ(this.pos, goal) <= 1) {
      this.still[how] = null;
      return 0;
    }
    const h = this.still[how];
    const now = h && distXZ(h.at, this.pos) <= 0.5 && ctx.time - h.seen <= 0.5 ? { ...h, seen: ctx.time } : { at: { ...this.pos }, t: ctx.time, seen: ctx.time };
    this.still[how] = now;
    return ctx.time - now.t;
  }
  /** On his way from down there into his court: until he is inside it (half up the bank he turned round, and went down again). */
  private homing = false;
  private homeFromBelow(): boolean {
    if (this.belowCourt()) this.homing = true;
    else if (this.company || this.campTarget || this.outsideBy(this.pos) <= 0) this.homing = false;
    return this.homing;
  }
  /** When he next looks for a throwing place farther off than his range. */
  private farSearchAt = -Infinity;
  /** OPEN CAMP ruling 4: no walkable route reaches the player (his henchmen hold their ground too). */
  cannotReach(): boolean {
    return this.unreachable;
  }

  /** His walking speed toward a target `d` m away: beyond pursuit.runBeyond (open camp) he RUNS. */
  private pursuitSpeed(d: number): number {
    if (KING_TEST.legacyCamp) return K.walkSpeed;
    if (this.gaitT >= KING_AI.gaitMin) {
      const want = this.gaitRun ? d >= KING_AI.walkBelow : d > KING_AI.runAbove;
      if (want !== this.gaitRun) {
        this.gaitRun = want;
        this.gaitT = 0;
      }
    }
    return this.gaitRun ? K.pursuit.runSpeed : K.walkSpeed;
  }
  /** His gait (run / walk, with hysteresis) and how long he has kept it. */
  /** The yaw he pivots onto before an attack's tell (this step), else null; how long he has pivoted for it. */
  private aimPivotYaw: number | null = null;
  private aimPivotT = 0;
  /** He pivots from standing before he goes (this step). */
  private creepPivot = false;
  private gaitRun = false;
  private gaitT = Infinity; // (the first choice is free; the dwell applies after a change)
  /** CUT WHILE PURSUING: a thrown hit (not a burst's splash) from his front half while he pursues beyond runBeyond. */
  private cutsWhilePursuing(p: Actor, hit: HitInfo): boolean {
    if (!this.pursuingBeyond(p)) return false;
    if (!isThrownHit(hit) || (hit as MechanicsHitInfo).splash === true) return false;
    const f = forwardFromYaw(this.yaw);
    return (p.pos.x - this.pos.x) * f.x + (p.pos.z - this.pos.z) * f.z > 0;
  }
  /** Pursuing beyond runBeyond, outside his openings, the player outside his camp target (the cut's zone). */
  private pursuingBeyond(p: Actor): boolean {
    return !KING_TEST.legacyCamp && this.engaged && !this.campTarget && !this.isOpen() && distXZ(this.pos, p.pos) > K.pursuit.runBeyond;
  }
  /** Engaged and pursuing (the open camp): his henchmen track the player with him (bandit.ts reads it). */
  pursuing(): boolean {
    return this.engaged && !KING_TEST.legacyCamp;
  }
  /** Lost player: a slow spread round the last known position (re-picked on arrival or after a few seconds). */
  private searchAround(ctx: SimContext, lk: Vec3): void {
    if (!this.searchGoal || ctx.time >= this.searchUntil || distXZ(this.pos, this.searchGoal) <= 0.8 || distXZ(this.searchGoal, lk) > SEARCH_RADIUS + 0.5) {
      this.searchGoal = searchSpot(ctx, this.rng, lk, this.pos.y, KING_R, KING_H) ?? { ...lk };
      this.searchUntil = ctx.time + 4;
    }
    this.walkTo(ctx, this.searchGoal, 0.6);
  }
  /**
   * OPEN CAMP routing through his camp's wall: between a body inside the courtyard and a goal outside it (or the other
   * way round) with the wall between them, the nearest OPEN ground-level entrance — its inside point, then its outside
   * point; else the goal itself. His henchmen ask it too.
   */
  campWaypoint(ctx: SimContext, from: Vec3, to: Vec3): Vec3 {
    const fi = this.outsideBy(from) <= 0;
    if (!fi && this.outsideBy(to) > 0) return this.roundCamp(ctx, from, to);
    if (fi === this.outsideBy(to) <= 0) return to;
    if (ctx.physics.lineOfSight({ x: from.x, y: from.y + 1, z: from.z }, { x: to.x, y: to.y + 1, z: to.z })) return to;
    let best: { inn: Vec3; out: Vec3 } | null = null;
    let bd = Infinity;
    for (const g of this.gateways(ctx)) {
      const d = fi ? distXZ(from, g.inn) + distXZ(g.out, to) : distXZ(from, g.out) + distXZ(g.inn, to);
      if (d < bd) {
        bd = d;
        best = g;
      }
    }
    if (!best) return to;
    const near = fi ? best.inn : best.out;
    return distXZ(from, near) > 1.0 ? near : fi ? best.out : best.inn;
  }
  /**
   * Both outside his camp with its walls between (the straight line crosses the courtyard and is blocked): round it, by
   * the corner of the courtyard (3 m out) that makes the shorter way and is itself in a straight line from here.
   */
  private roundCamp(ctx: SimContext, from: Vec3, to: Vec3): Vec3 {
    const c = this.courtyard;
    if (!segmentCrossesXZ(from, to, c) || ctx.physics.lineOfSight({ x: from.x, y: from.y + 1, z: from.z }, { x: to.x, y: to.y + 1, z: to.z })) return to;
    const m = 3;
    let best: Vec3 | null = null;
    let bd = Infinity;
    for (const x of [c.min.x - m, c.max.x + m])
      for (const z of [c.min.z - m, c.max.z + m]) {
        const q = { x, y: from.y, z };
        if (distXZ(from, q) < 1.5 || segmentCrossesXZ(from, q, c)) continue;
        const d = distXZ(from, q) + distXZ(q, to);
        if (d < bd) {
          bd = d;
          best = q;
        }
      }
    return best ?? to;
  }
  /** His camp's open ground-level entrances (a closed gate is none): a point inside the courtyard and one outside. */
  private gateways(ctx: SimContext): { inn: Vec3; out: Vec3 }[] {
    const c = this.courtyard;
    const fort = this.level.forts.find((f) => f.id === this.fortId);
    const floor = this.post.y;
    const out: { inn: Vec3; out: Vec3 }[] = [];
    for (const e of fort?.entrances ?? []) {
      if (e.min.y > floor + KING_AI.runInFloorBand) continue; // a wall top: a vault, not a way he walks
      const shrink = { min: { x: e.min.x + 0.05, y: e.min.y + 0.05, z: e.min.z + 0.05 }, max: { x: e.max.x - 0.05, y: e.max.y - 0.05, z: e.max.z - 0.05 } };
      if (!ctx.physics.isFree(shrink)) continue;
      const cx = (e.min.x + e.max.x) / 2;
      const cz = (e.min.z + e.max.z) / 2;
      const sides = [
        { d: Math.abs(cx - c.min.x), nx: -1, nz: 0 },
        { d: Math.abs(c.max.x - cx), nx: 1, nz: 0 },
        { d: Math.abs(cz - c.min.z), nx: 0, nz: -1 },
        { d: Math.abs(c.max.z - cz), nx: 0, nz: 1 },
      ].sort((a, b) => a.d - b.d)[0];
      const ix = clamp(cx, c.min.x + 1, c.max.x - 1);
      const iz = clamp(cz, c.min.z + 1, c.max.z - 1);
      const inn = { x: sides.nx ? (sides.nx < 0 ? c.min.x + 1 : c.max.x - 1) : ix, y: floor, z: sides.nz ? (sides.nz < 0 ? c.min.z + 1 : c.max.z - 1) : iz };
      const o = { x: sides.nx ? (sides.nx < 0 ? e.min.x - 1.5 : e.max.x + 1.5) : cx, y: floor, z: sides.nz ? (sides.nz < 0 ? e.min.z - 1.5 : e.max.z + 1.5) : cz };
      o.y = ctx.physics.groundHeight(o.x, o.z, floor + 2).y;
      out.push({ inn, out: o });
    }
    return out;
  }

  /** The cleaver's release point from feet `p` facing `toward`. */
  private releaseOrigin(p: Vec3, toward: Vec3): Vec3 {
    const f = forwardFromYaw(yawToward(p, toward));
    return { x: p.x + f.x * 0.9, y: p.y + 2.0, z: p.z + f.z * 0.9 };
  }
  private targetChest(ctx: SimContext, at: Vec3): Vec3 {
    return this.perceived && ctx.player ? chestOf(ctx.player) : { x: at.x, y: at.y + 1.0, z: at.z };
  }
  /** At a perched target: a throw (or, every second throw, a leap onto the perch) when the lane is clear. */
  private perchAttack(ctx: SimContext, at: Vec3, d: number): boolean {
    if (ctx.time < this.throwReadyAt) return false;
    const lane = ctx.physics.lineOfSight(this.releaseOrigin(this.pos, at), this.targetChest(ctx, at));
    // a NEW chop only at a player he perceives NOW (never onto a perch he last saw him on)
    if (this.perceived && this.perchLeapOwed && d <= KING_AI.leapRangeMax + 1.2 && this.leapLanding(ctx, at, true)) return this.startAttack(ctx, 'chop', at);
    const [lo, hi] = this.throwBand(at);
    if (!lane || d < lo - 1e-6 || d > hi + 2) return false;
    return this.startAttack(ctx, 'throw', at);
  }
  /**
   * The horizontal band he throws from at an out-of-reach target: perchBand — but at a target BELOW his floor (down the
   * bank) from close: only near the lip does the cleaver clear it (K8a.2 B3).
   */
  private throwBand(at: Vec3): [number, number] {
    const below = at.y < this.pos.y - KING_AI.perchDy;
    return [below ? KING_AI.belowThrowMin : KING_AI.perchBand[0] - 1, KING_AI.perchBand[1]];
  }
  /** Where he stood when he last got on toward a throwing spot, and when; until when he gives such spots up. */
  private spotFrom: { at: Vec3; t: number; seen: number } | null = null;
  private spotGivenUp = -Infinity;
  /** Walk to a point inside the throw band with a clear cleaver lane to the perched target (kept ≈ 1 s). False: there is none. */
  private repositionForThrow(ctx: SimContext, at: Vec3, d: number): boolean {
    this.wantYaw = yawToward(this.pos, at);
    const chest = this.targetChest(ctx, at);
    const [lo, hi] = this.throwBand(at);
    // a spot is good only if — AFTER the courtyard clamp — it is inside the throw band and has a clear cleaver lane
    const good = (p: Vec3) => {
      const dd = distXZ(p, at);
      return dd >= lo && dd <= hi && ctx.physics.lineOfSight(this.releaseOrigin(p, at), chest);
    };
    const givenUp = !this.campTarget && ctx.time < this.spotGivenUp;
    if (!givenUp && this.perchLeapOwed && ctx.time < this.throwReadyAt + 1.5) {
      // a leap is owed: get within leaping reach of a landing on the perch (from a spot that also has a cleaver lane
      // when one exists); if no such spot can be found he keeps throwing from where he is
      if (this.perceived && this.leapLanding(ctx, at, true)) return true; // in reach: the next decision leaps
      if (!this.perchSpot || ctx.time >= this.perchSpotUntil) {
        this.perchSpot = this.findSpot(ctx, at, [6, 8, 9.5], (q) => !!this.leapLanding(ctx, at, true, q));
        this.perchSpotUntil = ctx.time + 1;
      }
      if (this.perchSpot) {
        this.walkTo(ctx, this.perchSpot, 0.5);
        return true;
      }
    }
    if (good(this.pos)) {
      this.perchSpot = null;
      return true; // in place: wait for the throw
    }
    if (givenUp) return false;
    if (!this.perchSpot || ctx.time >= this.perchSpotUntil) {
      this.perchSpot = this.findSpot(ctx, at, lo < 4 ? [2, 3, 4.5, 6, 8] : [7, 9, 11, 5.5], good);
      this.perchSpotUntil = ctx.time + 1;
    }
    if (!this.perchSpot) return false;
    // OPEN CAMP: a spot behind the wall, too near for the planner: not half a metre in a second of walking to it, and he gives such spots up for a while
    const w = this.spotFrom;
    if (!w || ctx.time - w.seen > 2.5 * ctx.dt || distXZ(w.at, this.pos) >= 0.5) this.spotFrom = { at: { ...this.pos }, t: ctx.time, seen: ctx.time };
    else {
      w.seen = ctx.time;
      if (!this.campTarget && ctx.time - w.t >= 1) {
        this.spotFrom = this.perchSpot = null;
        this.spotGivenUp = ctx.time + KING_AI.stallTime;
        return false;
      }
    }
    this.walkTo(ctx, this.perchSpot, 0.5);
    return true;
  }
  /** The nearest standable spot on his own floor (or at `height`; null: on the ground there, however high) at one of `radii` round `at` that passes `ok` (tested nearest first). */
  private findSpot(ctx: SimContext, at: Vec3, radii: readonly number[], ok: (q: Vec3) => boolean, height: number | null = this.pos.y): Vec3 | null {
    const cands: Vec3[] = [];
    for (const r of radii)
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        const q = { x: at.x + Math.sin(a) * r, y: height ?? this.pos.y, z: at.z + Math.cos(a) * r };
        const c = this.campTarget ? this.clampInside(q) : q;
        const floor = height ?? ctx.physics.groundHeight(c.x, c.z, Math.max(this.pos.y, this.post.y) + KING_AI.perchDy).y;
        const spot = standable(ctx.physics, c.x, c.z, floor, KING_R, KING_H);
        if (spot && Math.abs(spot.y - floor) <= MOVE.stepHeight) cands.push(spot);
      }
    cands.sort((a, b) => distXZ(a, this.pos) - distXZ(b, this.pos));
    for (const q of cands) if (ok(q)) return q;
    return null;
  }

  private centre(): Vec3 {
    const c = this.courtyard;
    return { x: (c.min.x + c.max.x) / 2, y: this.post.y, z: (c.min.z + c.max.z) / 2 };
  }

  /** Rash: at range he charges or leaps (or throws), close in he flurries; at range never the same thing three times running. */
  private choose(ctx: SimContext, at: Vec3, d: number): KingAttack | null {
    // the variety rule gives way when it would leave him with nothing to do (he never stands idle for long)
    const ok = (a: KingAttack) => this.idleT >= K.idleRelax || !(this.history.length >= 2 && this.history[0] === a && this.history[1] === a);
    const opts: [KingAttack, number][] = [];
    // in his face he always flurries (rash: no variety rule up close — standing there to be hit is no option) — but only
    // when its step-in can bring the first swing within reach (K8b.2: cover, a body or an edge between → he moves)
    if (d <= KING_AI.flurryStart) {
      // facing first (K8b.3): if the tell's turn cannot bring the wedge onto the target by the first swing, he turns
      // and commits on a later decision (approach turns him at his walking turn rate)
      if (!this.flurryFacesInTime(at)) {
        this.wantYaw = yawToward(this.pos, at);
        return null;
      }
      if (this.flurryReachesCached(ctx, at)) {
        this.flurryBlocked = false;
        this.flankGoal = null;
        return 'flurry';
      }
      this.flurryBlocked = true;
    }
    const losChest = ctx.player ? ctx.physics.lineOfSight(this.chest(), chestOf(ctx.player)) : false;
    // OPEN CAMP: the charge closes a gap it can cover (never a 14 m dash at a player 200 m down the road), the cleaver
    // flies at a player within its range
    const far = !this.campTarget && d > K.charge.maxDistance + KING_AI.chargeReachExtra;
    if (d >= K.charge.minRange && !far && ok('charge') && this.chargeLaneOk(ctx, at)) opts.push(['charge', 0.5]);
    // the leap only at a player he PERCEIVES now (never at a stale last-known spot: its ring could not reach him)
    if (this.perceived && d >= K.chop.minRange && d <= K.chop.maxRange && ok('chop') && this.leapLanding(ctx, at)) opts.push(['chop', 0.35]);
    // the throw from cleaverThrow.minRange — or from closer when he has been unable to get at the player for a while
    const throwFrom = this.idleT >= K.unreachableThrow.after ? K.unreachableThrow.minRange : K.cleaverThrow.minRange;
    if (d >= throwFrom && (this.campTarget || d <= KING_AI.throwRangeMax) && ctx.time >= this.throwReadyAt && losChest && ok('throw')) opts.push(['throw', 0.35]);
    if (!opts.length) return null;
    let sum = 0;
    for (const [, w] of opts) sum += w;
    let r = this.rng.next() * sum;
    for (const [a, w] of opts) if ((r -= w) <= 0) return a;
    return opts[opts.length - 1][0];
  }

  /** Squad admission (all of the attack's landing times clear of every squad-mate's), then the tell. */
  private startAttack(ctx: SimContext, a: KingAttack, at: Vec3, second = false): boolean {
    // EVERY strike start passes the detour's rule (the captain's reviewer: the drop-down chop started ahead of the lane
    // check): while a detour runs, nothing starts without a clear lane from his head to the player's chest
    if (this.campDetouring && !this.laneTo(ctx, at)) return false;
    if (!this.tellAligned(at)) {
      {
        // off target: pivot onto it first (this step: no tell, no steps); re-decide after tellAimWait (a pending second
        // charge does not re-decide: it waits up to chainPendingMax, fight())
        this.aimPivotYaw = yawToward(this.pos, at);
        this.aimPivotT += ctx.dt;
        if (this.aimPivotT >= KING_AI.tellAimWait && !second) {
          this.aimPivotT = 0;
          this.decideIn = KING_AI.decideMin;
        }
        return false;
      }
    }
    this.aimPivotT = 0;
    const sq = this.squad!;
    const tell = this.tellFor(a, second);
    // the landing instants as his state machine will actually reach them: each state lasts whole frames (it ends on
    // the first frame at or past its length), so the schedule is quantized per state — never a frame early or late
    const q = (len: number) => Math.ceil((len - 1e-9) / ctx.dt) * ctx.dt;
    const t0 = ctx.time + q(tell);
    let times: number[];
    switch (a) {
      case 'flurry': {
        const per = q(KING_AI.flurryActive) + q(K.flurry.gap - KING_AI.flurryActive);
        times = [t0, t0 + per, t0 + 2 * per];
        break;
      }
      case 'charge': {
        const run = K.charge.maxDistance / K.charge.speed;
        times = [t0];
        for (let t = 0.25; t < run + 0.01; t += 0.25) times.push(t0 + t);
        break;
      }
      case 'chop':
        times = [t0 + q(KING_AI.leapFlight)];
        break;
      case 'throw':
        times = [t0 + distXZ(this.pos, at) / K.cleaverThrow.speed];
        break;
    }
    this.echoes.release(sq);
    if (!this.echoes.canAll(sq, times)) return false;
    this.echoes.reserve(sq, times);
    // the strike is admitted: the detour is over (it runs until a strike starts from it) — not only once he is back in
    // approach; a strike the squad's spacing refuses starts nothing and leaves the detour (and its count) as they were
    this.campDetouring = false;
    this.campProg = null;
    this.attack = a;
    this.stepInLeft = a === 'flurry' ? KING_AI.flurryStepIn : 0;
    this.idleT = 0;
    this.chargeSecond = second;
    this.swingIdx = 0;
    this.once = new HitOnce();
    this.atLastKnown = !this.perceived;
    this.wantYaw = yawToward(this.pos, at);
    // the tell starts from a standstill: no approach velocity carries into it (the step-in is the only travel, K8b.1)
    this.vel.x = 0;
    this.vel.z = 0;
    this.wish = { x: 0, z: 0 };
    const kind = a === 'charge' ? 'rush' : a === 'flurry' ? 'slash' : a === 'chop' ? 'slam' : 'throw';
    this.openTell(ctx, 'tell', kind, tell);
    if (a === 'charge') this.planLane(ctx);
    return true;
  }
  /**
   * THE ONE GATE FOR EVERY TELL HE EMITS (first tells, the flurry's follow-ups, the second charge, the chop, the throw):
   * is his facing within KING_AI.tellAimDeg of the target? (The legacy camp: always.) Every tell starts in openTell, and
   * openTell refuses — throws in tests — a tell the gate has not passed (review33 checks the source has no other).
   */
  private tellAligned(at: Vec3): boolean {
    this.gateErrDeg = (Math.abs(angleDiff(this.yaw, yawToward(this.pos, at))) * 180) / Math.PI;
    if (KING_TEST.legacyCamp) return true;
    return this.gateErrDeg <= KING_AI.tellAimDeg + 1e-7;
  }
  /** (Bench / tests) his facing error to the target the gate checked, at the last tell he opened (degrees). */
  tellAimErrDeg(): number {
    return this.openedErrDeg;
  }
  private gateErrDeg = 0;
  private openedErrDeg = 0;
  private openTell(ctx: SimContext, state: 'tell' | 'retell', kind: 'rush' | 'slash' | 'slam' | 'throw', len: number): void {
    this.openedErrDeg = this.gateErrDeg;
    this.setState(state, len);
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind, duration: len });
  }

  private tellFor(a: KingAttack, second = false): number {
    const base = a === 'charge' ? K.charge.telegraph : a === 'flurry' ? K.flurry.telegraph : a === 'chop' ? K.chop.telegraph : K.cleaverThrow.telegraph;
    void second;
    return this.enraged ? base * K.enrageTellMul : base;
  }

  // ---------------------------------------------------------------- the tell
  private runTell(ctx: SimContext): void {
    const at = this.aimPoint(ctx);
    if (at && !(this.lostAt !== null && this.atLastKnown === false && false)) this.wantYaw = yawToward(this.pos, at);
    if (this.attack === 'charge') this.planLane(ctx);
    if (this.attack === 'flurry' && at) this.stepIn(ctx, at);
    if (this.stateTime < this.stateLen - 1e-9) return;
    switch (this.attack) {
      case 'charge':
        this.attackYaw = this.yaw;
        this.chargeLeft = K.charge.maxDistance;
        this.planLane(ctx);
        this.chargeFrom = { ...this.pos };
        this.setState('charge', 0);
        break;
      case 'flurry':
        this.beginSwing(ctx);
        break;
      case 'chop':
        this.beginLeap(ctx, at ?? this.pos);
        break;
      case 'throw':
        this.releaseCleaver(ctx, at);
        break;
      default:
        this.afterAttack(ctx);
    }
  }

  private runTimed(ctx: SimContext): void {
    if (this.stateTime < this.stateLen - 1e-9) return;
    switch (this.state) {
      case 'release':
        this.setState('recover', KING_AI.throwRecover);
        break;
      case 'stagger':
        this.poise = K.poise;
        this.poiseIdle = Infinity;
        this.afterAttack(ctx);
        break;
      default:
        this.afterAttack(ctx);
    }
  }

  private afterAttack(ctx: SimContext): void {
    if (this.attack) this.history = [this.attack, ...this.history].slice(0, 2);
    this.attack = null;
    this.echoes.release(this.squad);
    this.chargeFrom = this.chargeTo = null;
    this.leapFrom = this.leapTo = null;
    this.setState(this.lostAt !== null ? 'hold' : 'approach', 0);
    this.decideIn = KING_AI.decideMin + this.rng.next() * (KING_AI.decideMax - KING_AI.decideMin);
    void ctx;
  }

  /** An attack cut short (poise break, death, reset): the reservations go back, the body stops. */
  private abortAttack(): void {
    this.hop = false;
    this.echoes.release(this.squad);
    this.attack = null;
    this.chainCharge = false;
    this.chargeFrom = this.chargeTo = null;
    this.leapFrom = this.leapTo = null;
    this.stepLeft = 0;
    this.vel.x = 0;
    this.vel.z = 0;
  }

  // ---------------------------------------------------------------- CHARGE
  /** The lane he would run (from his body along his current yaw), clipped where it would stop. */
  private planLane(ctx: SimContext): void {
    const f = forwardFromYaw(this.state === 'charge' ? this.attackYaw : this.yaw);
    const len = this.state === 'charge' ? this.chargeLeft : K.charge.maxDistance;
    const stop = this.travelLimit(ctx, this.pos, f, len, KING_AI.chargeMaxDrop);
    const from = this.state === 'charge' && this.chargeFrom ? this.chargeFrom : { ...this.pos };
    this.chargeTo = { x: this.pos.x + f.x * stop.dist, y: this.pos.y, z: this.pos.z + f.z * stop.dist };
    if (this.state !== 'charge') this.chargeFrom = from;
  }

  /** Is the lane toward `at` clear for at least chargeMinLaneClear m? */
  private chargeLaneOk(ctx: SimContext, at: Vec3): boolean {
    const f = forwardFromYaw(yawToward(this.pos, at));
    return this.travelLimit(ctx, this.pos, f, KING_AI.chargeMinLaneClear, KING_AI.chargeMaxDrop).dist >= KING_AI.chargeMinLaneClear - 1e-6;
  }

  /**
   * How far his body can travel from `from` along `f` (≤ len) in sub-steps: a solid (wall, crate, closed gate) →
   * 'wall'; unsupported ground (a drop deeper than maxDrop, a hazard) → 'edge'; his footprint leaving the courtyard
   * through an opening → 'line'.
   */
  /**
   * The ground under his whole footprint at x / z (searching down from `fromY`): the highest of the terrain at the centre
   * and the four corners at 0.9 × his radius (where the physics samples terrain clearance) and of any solid top under
   * his body (probed at the full radius) — the height a body standing there is placed at.
   */
  private footSupport(ctx: SimContext, x: number, z: number, fromY: number): number {
    // the physics' own support query (core groundUnder): the terrain at the centre and four corners at 0.9 × his
    // radius, and SOLIDS across his ENTIRE footprint (any solid top under any part of it, at or below fromY) — K8b.5:
    // a kerb narrower than the gap between sample points still carries him
    const r = KING_R * 0.9;
    const t = ctx.physics;
    let y = Math.max(t.terrainHeight(x, z), t.terrainHeight(x - r, z - r), t.terrainHeight(x + r, z - r), t.terrainHeight(x - r, z + r), t.terrainHeight(x + r, z + r));
    const probe = { min: { x: x - KING_R, y: fromY - 50, z: z - KING_R }, max: { x: x + KING_R, y: fromY + 1e-4, z: z + KING_R } };
    for (const s of t.querySolids(probe)) if (s.box.max.y <= fromY + 1e-4 && s.box.max.y > y) y = s.box.max.y;
    return y;
  }
  /**
   * His clearance box with feet at `feetY`: the SAME head height as bounds() (feet + KING_H); only the floor is lifted
   * by a small tolerance, so the ground he stands on never counts (K8b.7).
   */
  private clearanceBox(x: number, feetY: number, z: number): Box3 {
    // at the height that will be PUBLISHED: the support plus the physics' ground skin (core EPS, 1 mm) the grounding
    // step adds — so an exact fit is a wall, never a 1 mm overlap (K8b.8)
    const b = bodyBox({ pos: { x, y: feetY + GROUND_SKIN, z }, radius: KING_R, height: KING_H });
    return { min: { x: b.min.x, y: b.min.y + 0.02, z: b.min.z }, max: { ...b.max } };
  }
  /** Where the obstacle that stopped him is: its nearest point at his chest / head height (or the riser's top edge). */
  private noteWallPoint(ctx: SimContext, at: Vec3, f: Vec3, box: Box3 | null, riseY: number): void {
    const chestY = at.y + KING_AI.eyeHeight * 0.6;
    const lead = { x: at.x + f.x * KING_R, z: at.z + f.z * KING_R };
    let best: Vec3 | null = null;
    let bestD = Infinity;
    if (box)
      for (const sd of ctx.physics.querySolids(box)) {
        const q = { x: clamp(lead.x, sd.box.min.x, sd.box.max.x), y: clamp(chestY, sd.box.min.y, sd.box.max.y), z: clamp(lead.z, sd.box.min.z, sd.box.max.z) };
        const d = Math.hypot(q.x - lead.x, q.y - chestY, q.z - lead.z);
        if (d < bestD) {
          bestD = d;
          best = q;
        }
      }
    this.wallPoint = best ?? { x: lead.x, y: Math.max(riseY, at.y + 0.2), z: lead.z };
  }
  private travelLimit(ctx: SimContext, from: Vec3, f: Vec3, len: number, maxDrop: number, wade: number = KING_AI.waterStop): { dist: number; why: 'free' | 'wall' | 'edge' | 'line' | 'stop'; y: number } {
    this.wallPoint = null;
    let at = { ...from };
    let dist = 0;
    const open = !this.campTarget;
    while (dist < len - 1e-9) {
      const s = Math.min(KING_AI.chargeSubstep, len - dist);
      const nx = at.x + f.x * s;
      const nz = at.z + f.z * s;
      // OPEN CAMP (ruling 3): water ahead ends the move — a charge meeting water ends in its ordinary recovery
      if (open && this.waterDepth(ctx, nx, nz, at.y) > wade) return { dist, why: 'stop', y: at.y };
      // OPEN CAMP (ruling 3): a STEEP terrain face (≥ 45° just ahead of his leading edge) at least pursuit.wallFace tall is
      // a wall — he never runs up it
      if (open && this.steepAhead(ctx, at, f) && this.terrainFace(ctx, at, f) >= K.pursuit.wallFace) {
        this.noteWallPoint(ctx, at, f, null, at.y + K.pursuit.wallFace);
        return { dist, why: 'wall', y: at.y };
      }
      // support over his FULL FOOTPRINT (K8b.4): the terrain where the physics' clearance test samples it and any solid
      // top under his body — never the centre's lower floor while the footprint stands on a kerb or an upslope
      const g = { y: this.footSupport(ctx, nx, nz, at.y + MOVE.stepHeight + 0.05) };
      const gy = Math.max(g.y, at.y - maxDrop);
      // a rise taller than a step is a wall; else the FULL-HEIGHT body must fit at the RESOLVED feet height (K8b.6:
      // never a shortened box — a kerb that lifts him under a beam stops him at the last clear pose)
      if (g.y - at.y > MOVE.stepHeight + 1e-3) {
        // OPEN CAMP: a riser is a wall only as a face at least pursuit.wallFace tall — a SOLID (a crate, a low wall) by
        // its top over his feet, the TERRAIN by its face — a lower one (a kerb, a bank's slope, a hummock) just ends the
        // run (his ordinary recovery)
        if (open && (this.solidRise(ctx, nx, nz, at.y) ? g.y - at.y : this.terrainFace(ctx, at, f)) < K.pursuit.wallFace) return { dist, why: 'stop', y: at.y };
        this.noteWallPoint(ctx, at, f, null, g.y);
        return { dist, why: 'wall', y: at.y };
      }
      const ny = g.y >= at.y - maxDrop ? g.y : gy;
      const box = this.clearanceBox(nx, Math.max(ny, g.y), nz);
      if (!ctx.physics.isFree(box)) {
        // OPEN CAMP: an obstacle he would clear standing pursuit.wallFace higher (a crate, a low wall: shorter than the
        // face a wall stun needs) just ends the run — his ordinary recovery
        // (the raised box's floor sits 1 mm under the face height: a face of exactly wallFace still stuns)
        if (open && ctx.physics.isFree(this.clearanceBox(nx, at.y + K.pursuit.wallFace - 0.021 - GROUND_SKIN, nz))) return { dist, why: 'stop', y: at.y };
        this.noteWallPoint(ctx, at, f, box, g.y);
        return { dist, why: 'wall', y: at.y };
      }
      if (!supportedAt(ctx.physics, at, nx, nz, KING_R, KING_H, maxDrop)) return { dist, why: open ? this.dropKind(ctx, at, f) : 'edge', y: at.y };
      // and half his footprint ahead (a bank's lip: never his centre onto its slope)
      const ah = ctx.physics.groundHeight(nx + f.x * KING_R * 0.6, nz + f.z * KING_R * 0.6, at.y + MOVE.stepHeight + 0.05);
      if (!Number.isFinite(ah.y) || at.y - ah.y > maxDrop + 0.02) return { dist, why: open ? this.dropKind(ctx, at, f) : 'edge', y: at.y };
      if (this.campTarget && !this.footprintInside(nx, nz)) {
        // the courtyard's edge: where it is a bank / ledge (the ground just past the CROSSED face drops away) it is an
        // EDGE (he teeters at the lip), else a plain line on open ground. Probed outward across each face his footprint
        // crosses — never along an oblique heading, which can sample the floor still inside (K8a.2 S1)
        const c = this.courtyard;
        const probes: [number, number][] = [];
        if (nx + KING_R > c.max.x + 1e-6) probes.push([c.max.x + 0.4, nz]);
        if (nx - KING_R < c.min.x - 1e-6) probes.push([c.min.x - 0.4, nz]);
        if (nz + KING_R > c.max.z + 1e-6) probes.push([nx, c.max.z + 0.4]);
        if (nz - KING_R < c.min.z - 1e-6) probes.push([nx, c.min.z - 0.4]);
        const ledge = probes.some(([px, pz]) => {
          const lip = ctx.physics.groundHeight(px, pz, at.y + MOVE.stepHeight + 0.05);
          return !Number.isFinite(lip.y) || at.y - lip.y > maxDrop + 0.02 || hazardFor(ctx.physics, { x: px, y: lip.y, z: pz }, 0.2, 1);
        });
        return { dist, why: ledge ? 'edge' : 'line', y: at.y };
      }
      at = { x: nx, y: g.y >= at.y - maxDrop ? g.y : gy, z: nz };
      dist += s;
    }
    return { dist, why: 'free', y: at.y };
  }

  /** OPEN CAMP: the edge ahead of `at` along `f` — a drop at least pursuit.teeterDrop deep is his teeter ('edge'); a
   *  shallower one, water or a hazard just ends the run ('stop'). */
  private dropKind(ctx: SimContext, at: Vec3, f: Vec3): 'edge' | 'stop' {
    let low = at.y;
    for (const d of [0.6, 1.0, 1.5, 2.0]) {
      const x = at.x + f.x * (KING_R + d);
      const z = at.z + f.z * (KING_R + d);
      if (this.waterDepth(ctx, x, z, at.y) > KING_AI.waterStop && at.y - (this.waterSurface(ctx, x, z) ?? at.y) < K.pursuit.teeterDrop) return 'stop';
      const g = ctx.physics.groundHeight(x, z, at.y + MOVE.stepHeight + 0.05).y;
      low = Math.min(low, Number.isFinite(g) ? g : -Infinity);
    }
    return at.y - low >= K.pursuit.teeterDrop - 1e-6 ? 'edge' : 'stop';
  }
  /** Does the terrain just ahead of his leading edge rise at 45° or more (0.5 m in 0.5 m, within 1.5 m)? */
  private steepAhead(ctx: SimContext, at: Vec3, f: Vec3): boolean {
    const t = ctx.physics;
    let prev = t.terrainHeight(at.x + f.x * KING_R, at.z + f.z * KING_R);
    for (const d of [0.5, 1.0, 1.5]) {
      const h = t.terrainHeight(at.x + f.x * (KING_R + d), at.z + f.z * (KING_R + d));
      if (h - prev >= 0.5 - 1e-6) return true;
      prev = h;
    }
    return false;
  }
  /** Is the rise at x / z a solid's top (a riser of a static solid, not the terrain)? */
  private solidRise(ctx: SimContext, x: number, z: number, y: number): boolean {
    const r = KING_R * 0.9;
    const t = ctx.physics;
    const ter = Math.max(t.terrainHeight(x, z), t.terrainHeight(x - r, z - r), t.terrainHeight(x + r, z - r), t.terrainHeight(x - r, z + r), t.terrainHeight(x + r, z + r));
    return ter - y <= MOVE.stepHeight + 1e-3;
  }
  /** How tall the terrain face ahead of `at` along `f` stands (its top within 1.5 m of his leading edge, over its foot:
   *  the lowest ground under or just behind him — a face he has begun to climb still counts whole). */
  private terrainFace(ctx: SimContext, at: Vec3, f: Vec3): number {
    const t = ctx.physics;
    let top = -Infinity;
    for (const d of [0.2, 0.6, 1.0, 1.5]) top = Math.max(top, t.terrainHeight(at.x + f.x * (KING_R + d), at.z + f.z * (KING_R + d)));
    let foot = at.y;
    for (const d of [0, 0.5, 1.0, 1.5]) foot = Math.min(foot, t.terrainHeight(at.x - f.x * d, at.z - f.z * d));
    return top - foot;
  }
  /** Water depth over feet at `feetY` at x / z (0: none — a bridge deck above the water is dry). */
  private waterDepth(ctx: SimContext, x: number, z: number, feetY: number): number {
    const w = waterAtNear(ctx.physics, x, z);
    if (!w) return 0;
    const floor = Math.max(ctx.physics.groundHeight(x, z, feetY + MOVE.stepHeight + 0.05).y, w.surfaceY - w.depth);
    return Math.max(0, w.surfaceY - floor);
  }
  private waterSurface(ctx: SimContext, x: number, z: number): number | null {
    return waterAtNear(ctx.physics, x, z)?.surfaceY ?? null;
  }

  private footprintInside(x: number, z: number): boolean {
    const c = this.courtyard;
    return x - KING_R >= c.min.x - 1e-6 && x + KING_R <= c.max.x + 1e-6 && z - KING_R >= c.min.z - 1e-6 && z + KING_R <= c.max.z + 1e-6;
  }

  private runCharge(ctx: SimContext): void {
    const f = forwardFromYaw(this.attackYaw);
    const want = Math.min(K.charge.speed * ctx.dt, this.chargeLeft);
    const start = { ...this.pos };
    const lim = this.travelLimit(ctx, this.pos, f, want, KING_AI.chargeMaxDrop);
    this.pos = { x: this.pos.x + f.x * lim.dist, y: lim.y, z: this.pos.z + f.z * lim.dist };
    const gs = this.footSupport(ctx, this.pos.x, this.pos.z, this.pos.y + MOVE.stepHeight + 0.05);
    // the height snap never bypasses the clearance check: only to a height where his full body fits
    if (Number.isFinite(gs) && Math.abs(gs - this.pos.y) <= KING_AI.chargeMaxDrop && ctx.physics.isFree(this.clearanceBox(this.pos.x, gs, this.pos.z))) this.pos.y = gs;
    this.chargeLeft -= lim.dist;
    this.vel = { x: f.x * K.charge.speed, y: 0, z: f.z * K.charge.speed };
    // BODY CONTACT (K8b.1): his actual footprint swept along this step's travel — a hit needs the target's centre within
    // his radius + its radius + BANDIT_KING.charge.contactMargin of the segment he covered (a wall he reached first stopped the travel)
    const a = { x: start.x, y: start.y + 1.2, z: start.z };
    const b = { x: this.pos.x, y: this.pos.y + 1.2, z: this.pos.z };
    const reach = KING_R + K.charge.contactMargin;
    for (const t of targetsInCapsule(ctx, a, b, reach + 0.6, hostileTo(this.faction), { origin: { x: start.x, y: start.y + 1.2, z: start.z } })) {
      const tb = t.bounds();
      const tr = Math.min(tb.max.x - tb.min.x, tb.max.z - tb.min.z) / 2;
      if (segmentDistXZ(start, this.pos, t.pos) > reach + tr + 1e-6) continue;
      if (tb.max.y < Math.min(start.y, this.pos.y) - 0.05 || tb.min.y > Math.max(start.y, this.pos.y) + KING_H) continue;
      if (!this.contact(ctx, t)) continue;
      const side = rightFromYaw(this.attackYaw);
      const s = (t.pos.x - this.pos.x) * side.x + (t.pos.z - this.pos.z) * side.z >= 0 ? 1 : -1;
      const hit: MechanicsHitInfo = {
        ...makeHit(this, t, { kind: 'enemyRush', damage: K.charge.damage, heavy: true, knockback: 0 }),
        knockback: { x: f.x * KING_AI.chargeKnockback + side.x * s * 4, y: KING_AI.chargeKnockback * KING_AI.chargeLift, z: f.z * KING_AI.chargeKnockback + side.z * s * 4 },
      };
      deliverHit(ctx, t, hit);
    }
    if (lim.why === 'wall') {
      // WALL STUN (a SOLID only): the intended punish
      this.vel = { x: 0, y: 0, z: 0 };
      this.echoes.release(this.squad);
      this.chainCharge = false;
      this.stunMul = K.stunDamageMul;
      this.setState('stun', K.charge.wallStun);
      this.wallStunCount++;
      ctx.events.emit('shake', { trauma: 0.5 });
      // the effect's origin is the CONTACT: the point of what stopped him nearest his leading surface (K8b.7)
      ctx.events.emit('wallContact', { id: this.id, pos: this.wallPoint ? { ...this.wallPoint } : { x: this.pos.x + f.x * KING_R, y: this.pos.y + KING_AI.eyeHeight * 0.6, z: this.pos.z + f.z * KING_R }, normal: { x: -f.x, y: 0, z: -f.z } });
      return;
    }
    // the run's end, its line out of the arena, or a LEDGE / hazard ahead (a plain stop at the edge: he never goes over,
    // and a ledge is no wall — no stun, his normal recovery)
    if (lim.why === 'edge' && this.chargeLeft > 1e-6) {
      // a LEDGE (the river bank) or a hazard's edge: he stops at the lip and TEETERS — a real opening, shorter than a
      // wall's stun, at the same × stunDamageMul (K8b: the open camp's punish windows)
      this.vel = { x: 0, y: 0, z: 0 };
      this.echoes.release(this.squad);
      this.chainCharge = false;
      this.stunMul = K.stunDamageMul;
      this.setState('stun', KING_AI.ledgeTeeter);
      this.teeterCount++;
      return;
    }
    if (this.chargeLeft <= 1e-6 || lim.why === 'line' || lim.why === 'edge' || lim.why === 'stop') {
      this.vel = { x: 0, y: 0, z: 0 };
      if (this.enraged && !this.chargeSecond && this.lostAt === null) {
        // enraged: a second charge right away (it re-admits through the squad)
        this.history = (['charge'] as KingAttack[]).concat(this.history).slice(0, 2);
        this.attack = null;
        this.echoes.release(this.squad);
        this.chainCharge = true;
        this.chainSince = null;
        this.setState('approach', 0);
        this.decideIn = KING_AI.chargeChainPause;
        return;
      }
      this.setState('recover', K.charge.recover);
    }
  }

  // ---------------------------------------------------------------- FLURRY
  private beginSwing(ctx: SimContext): void {
    if (this.swingIdx === 0) this.swingConnected = false;
    this.attackYaw = this.yaw;
    this.setState('swing', KING_AI.flurryActive);
    this.stepLeft = KING_AI.footwork ? 0 : KING_AI.flurryStep; // planted: no sliding during the active frames (K8b)
    this.strikeSwing(ctx, true);
  }
  private runSwing(ctx: SimContext): void {
    if (!KING_AI.footwork) this.stepForward(ctx, KING_AI.flurryStep / KING_AI.flurryActive);
    this.strikeSwing(ctx, false);
    if (this.stateTime < this.stateLen - 1e-9) return;
    this.swingIdx++;
    const whiffed = this.swingIdx === 1 && !this.swingConnected;
    this.swingConnected = false;
    this.once = new HitOnce();
    // the FIRST swing whiffed because the target stands beyond reach: no re-tell from the same spot — into movement
    if (whiffed) {
      const at = this.aimPoint(ctx);
      const tr = ctx.player ? Math.min(ctx.player.bounds().max.x - ctx.player.bounds().min.x, ctx.player.bounds().max.z - ctx.player.bounds().min.z) / 2 : 0.35;
      if (at && distXZ(this.pos, at) > K.flurry.range + tr + 0.05) {
        this.abortAttack();
        this.flurryBlocked = true;
        this.flankGoal = null;
        this.setState('approach', 0);
        this.decideIn = KING_AI.decideMin;
        return;
      }
    }
    if (this.swingIdx >= K.flurry.swings) {
      this.setState('recover', K.flurry.recover);
      return;
    }
    // the short re-tell before the next swing (the swing lands flurry.gap after the previous one began) — through the
    // facing gate: off target, he PIVOTS first (a neutral beat at moveTurnRate, no warning) and the re-tell opens, its
    // length unchanged, once he faces within tellAimDeg
    const at = this.aimPoint(ctx);
    // his wanted facing is the CURRENT target's before either transition (this step's turn runs after it: a stale one
    // turned the re-tell's first frame off target, and a pivot's first step the wrong way)
    if (at) this.wantYaw = yawToward(this.pos, at);
    if (!at || this.tellAligned(at)) {
      this.openRetell(ctx);
      return;
    }
    this.echoes.release(this.squad);
    this.setState('pivot', KING_AI.followUpAimWait);
  }
  private openRetell(ctx: SimContext): void {
    const len = K.flurry.gap - KING_AI.flurryActive;
    this.stepInLeft = KING_AI.flurryStepIn;
    this.openTell(ctx, 'retell', 'slash', len);
  }
  /** A pivot between flurry swings: onto the target, then the re-tell (its landings re-admitted through the squad);
   *  not aligned within tellAimWait → he re-decides: the flurry ends into its recovery. */
  private runPivot(ctx: SimContext): void {
    const at = this.aimPoint(ctx);
    if (at) this.wantYaw = yawToward(this.pos, at);
    if (at && this.tellAligned(at)) {
      const q = (len: number) => Math.ceil((len - 1e-9) / ctx.dt) * ctx.dt;
      const per = q(KING_AI.flurryActive) + q(K.flurry.gap - KING_AI.flurryActive);
      const t0 = ctx.time + q(K.flurry.gap - KING_AI.flurryActive);
      const times = Array.from({ length: K.flurry.swings - this.swingIdx }, (_, i) => t0 + i * per);
      if (this.squad && this.echoes.canAll(this.squad, times)) {
        this.echoes.reserve(this.squad, times);
        this.openRetell(ctx);
        return;
      }
    }
    if (this.stateTime >= this.stateLen - 1e-9) this.setState('recover', K.flurry.recover);
  }
  private runRetell(ctx: SimContext): void {
    const at = this.aimPoint(ctx);
    if (at) {
      this.wantYaw = yawToward(this.pos, at);
      this.stepIn(ctx, at);
    }
    if (this.stateTime >= this.stateLen - 1e-9) this.beginSwing(ctx);
  }
  /**
   * FOOTWORK (K8b): during the flurry's tell and re-tells he steps toward `at` until he stands flurryStandInset inside
   * his blade reach of it — at most flurryStepIn per swing, front-loaded, never closer than body contact, and only
   * where a forced move may go (no hazard, no drop deeper than 1.5 m, nothing solid).
   */
  private stepIn(ctx: SimContext, at: Vec3): void {
    if (!KING_AI.footwork || this.stepInLeft <= 1e-6) return;
    const used = 1 - this.stepInLeft / KING_AI.flurryStepIn;
    const speed = KING_AI.flurryStepSpeed * (1 - 0.75 * used); // front-loaded: fastest at the push-off
    const st = this.stepTo(ctx, this.pos, at, Math.min(speed * ctx.dt, this.stepInLeft));
    if (!st) return;
    this.pos = st.pos;
    this.stepInLeft -= st.want;
    if (st.blocked) this.stepInLeft = 0;
  }
  /**
   * One step-in move from `from` toward `at` of at most `budget` m (K8b.2: one routine for the step and its
   * prediction): toward the nearest point of his courtyard to the target (a player just past its edge is closed on
   * ALONG the edge), never inside `stand` of the target, swept against solids / drops / the line (travelLimit) and
   * against every living body (stop at contact + 0.1 m) — the final pose's height re-validated at ITS x / z.
   */
  private stepTo(ctx: SimContext, from: Vec3, at: Vec3, budget: number): { pos: Vec3; want: number; blocked: boolean } | null {
    const d = distXZ(from, at);
    const stand = Math.max(KING_AI.flurryContact, K.flurry.range - KING_AI.flurryStandInset);
    if (d <= stand + 1e-6) return null;
    const goal = this.campTarget ? this.clampInside(at) : at;
    const dg = distXZ(from, goal);
    if (dg <= 0.05) return null;
    const want = Math.min(budget, d - stand, dg);
    const f = { x: (goal.x - from.x) / dg, y: 0, z: (goal.z - from.z) / dg };
    // (his step-in is no charge: he takes it in any water he wades, or he would stand before a player in half a metre of it a few cm out of his reach)
    const lim = this.travelLimit(ctx, from, f, want, 1.5, K.pursuit.wadeDepth);
    // and never into a living body (the player or a henchman): stop at contact + 0.1 m (K8b.1)
    let dist = lim.dist;
    for (const o of ctx.actors) {
      if (o === (this as unknown as Actor) || !o.alive() || (o as { noBodyContact?: boolean }).noBodyContact) continue;
      const ob = o.bounds();
      const or = Math.min(ob.max.x - ob.min.x, ob.max.z - ob.min.z) / 2;
      if (!(or > 0) || ob.max.y < from.y || ob.min.y > from.y + KING_H) continue;
      const clear = KING_R + or + 0.1;
      // the largest s ≤ dist with |pos + f s − o| ≥ clear (only while approaching it)
      const rx = o.pos.x - from.x;
      const rz = o.pos.z - from.z;
      const along = rx * f.x + rz * f.z;
      if (along <= 0) continue;
      const perp2 = rx * rx + rz * rz - along * along;
      if (perp2 >= clear * clear) continue;
      const sMax = Math.max(0, along - Math.sqrt(clear * clear - perp2));
      if (sMax < dist) dist = sMax;
    }
    // a step shortened for a body: its height is re-validated at the FINAL x / z (never the unclipped target's floor)
    const end = dist < lim.dist - 1e-9 ? this.travelLimit(ctx, from, f, dist, 1.5, K.pursuit.wadeDepth) : lim;
    return { pos: { x: from.x + f.x * end.dist, y: end.y, z: from.z + f.z * end.dist }, want, blocked: lim.why !== 'free' || dist < lim.dist - 1e-9 };
  }
  /** Can the flurry's tell turn him so the target sits inside the wedge (with a margin) by the first swing? */
  private flurryFacesInTime(at: Vec3): boolean {
    const off = Math.abs(angleDiff(this.yaw, yawToward(this.pos, at)));
    const budget = KING_AI.flurryTurn * this.tellFor('flurry');
    const half = deg(K.flurry.arcDeg / 2);
    return off - budget <= half * 0.8;
  }
  /** flurryReaches from where he stands, re-evaluated at most every 0.1 s (the decision polls it every frame). */
  private flurryReachesCached(ctx: SimContext, at: Vec3): boolean {
    const c = this.reachCache;
    if (c && ctx.time - c.t < 0.1 && distXZ(c.from, this.pos) < 0.05 && distXZ(c.at, at) < 0.05) return c.ok;
    const ok = this.flurryReaches(ctx, at);
    this.reachCache = { t: ctx.time, from: { ...this.pos }, at: { ...at }, ok };
    return ok;
  }
  /** Where the flurry's first step-in (the whole budget) would leave him, and whether the first swing then reaches. */
  private flurryReaches(ctx: SimContext, at: Vec3, from: Vec3 = this.pos): boolean {
    let p = from;
    let left = KING_AI.footwork ? KING_AI.flurryStepIn : 0;
    for (let i = 0; i < 8 && left > 1e-6; i++) {
      const st = this.stepTo(ctx, p, at, left);
      if (!st) break;
      p = st.pos;
      left -= st.want;
      if (st.blocked) break;
    }
    const tr = ctx.player ? Math.min(ctx.player.bounds().max.x - ctx.player.bounds().min.x, ctx.player.bounds().max.z - ctx.player.bounds().min.z) / 2 : 0.35;
    return distXZ(p, at) <= K.flurry.range + tr - 0.05 && ctx.physics.lineOfSight({ x: p.x, y: p.y + 1.6, z: p.z }, { x: at.x, y: at.y + 1.0, z: at.z });
  }
  private strikeSwing(ctx: SimContext, first: boolean): void {
    const w = this.flurryWedge();
    if (first)
      ctx.events.emit('swipe', { ownerId: this.id, pos: { ...w.center }, dir: { ...w.dir }, planeNormal: swipePlaneNormal(w.dir, this.swingIdx % 2 ? -25 : 25), radius: w.radius, arc: w.arc, comboIndex: this.swingIdx, air: false });
    for (const t of targetsInWedge(ctx, w, hostileTo(this.faction))) {
      this.swingConnected = true;
      if (!this.contact(ctx, t)) continue;
      deliverHit(ctx, t, makeHit(this, t, { kind: 'enemySlash', damage: K.flurry.damage, knockback: 8 }));
    }
  }
  /**
   * One strike's contact with `t`: once per strike (HitOnce), and — on the player — the squad's CONTACT GATE: withheld
   * when another squad member's strike landed on him within the slash spacing (S2). Records the contact.
   * TODO(S5): Squad.reserveInterval (origin/rn/enemies) — reserve the whole active interval once it is on main.
   */
  private contact(ctx: SimContext, t: Actor): boolean {
    // once per strike; a strike withheld by the gate stays withheld for its whole active window
    if (!this.once.first(t.id)) return false;
    if (t === ctx.player && this.squad && !contactAllowed(this.squad, this.id, ctx.time, ctx)) return false;
    if (t === ctx.player && this.squad) noteContact(this.squad, this.id, ctx.time, this);
    return true;
  }

  flurryWedge(): Wedge {
    const c = { x: this.pos.x, y: this.pos.y + CHEST, z: this.pos.z };
    const yaw = this.state === 'swing' ? this.attackYaw : this.yaw;
    return { ...facingWedge(c, yaw, K.flurry.range, K.flurry.arcDeg, 0), yMin: this.pos.y - 0.2, yMax: this.pos.y + KING_AI.flurryHeight };
  }
  /** A kinematic step along his facing (footing, solids and living bodies stop it). */
  private stepForward(ctx: SimContext, speed: number): void {
    if (this.stepLeft <= 0) return;
    const f = forwardFromYaw(this.attackYaw);
    let want = Math.min(this.stepLeft, speed * ctx.dt);
    // never into a living body (the player he swings at stays a body's width away)
    for (const o of ctx.actors) {
      if (o === this || !o.alive()) continue;
      const ob = o.bounds();
      const or = (ob.max.x - ob.min.x) / 2;
      const dx = o.pos.x - this.pos.x;
      const dz = o.pos.z - this.pos.z;
      const along = dx * f.x + dz * f.z;
      const lat = Math.abs(dx * f.z - dz * f.x);
      if (along > 0 && lat < KING_R + or) want = Math.min(want, Math.max(0, along - (KING_R + or) - 0.05));
    }
    const lim = this.travelLimit(ctx, this.pos, f, want, MOVE.stepHeight);
    this.pos = { x: this.pos.x + f.x * lim.dist, y: lim.y, z: this.pos.z + f.z * lim.dist };
    this.stepLeft -= want;
    if (lim.why !== 'free') this.stepLeft = 0;
  }

  // ---------------------------------------------------------------- LEAPING CHOP
  /** Where a leap at `at` would land (≤ leapRangeMax, standable, the arc clear), or null. */
  private leapLanding(ctx: SimContext, at: Vec3, targetLevel = false, from: Vec3 = this.pos): Vec3 | null {
    const d = distXZ(from, at);
    if (targetLevel) {
      // onto the target's own surface (a perch, or down from one): a validated footprint at most 1.2 m from it — never
      // a landing the courtyard clamp pulled away from him (a target outside his arena: no ring that cannot reach)
      if (d > KING_AI.leapRangeMax + 1.2 || (this.campTarget && this.outsideBy(at) > KING_R + 1.2)) return null;
      for (const r of [0, 0.6, 1.2])
        for (let k = 0; k < (r === 0 ? 1 : 8); k++) {
          const a = (k / 8) * Math.PI * 2;
          const q = { x: at.x + Math.sin(a) * r, y: at.y, z: at.z + Math.cos(a) * r };
          const c = this.campTarget ? this.clampInside(q) : q;
          const spot = standable(ctx.physics, c.x, c.z, at.y, KING_R, KING_H);
          if (!spot || (this.campTarget && !this.footprintInside(spot.x, spot.z)) || Math.abs(spot.y - at.y) > MOVE.stepHeight) continue;
          if (spot.y - from.y > KING_AI.leapMaxRise) continue;
          if (this.tooDeep(ctx, spot)) continue;
          if (distXZ(spot, at) > 1.25 || distXZ(from, spot) > KING_AI.leapRangeMax) continue;
          if (this.arcClear(ctx, from, spot)) return spot;
        }
      return null;
    }
    const dir = { x: (at.x - this.pos.x) / Math.max(d, 1e-6), z: (at.z - this.pos.z) / Math.max(d, 1e-6) };
    const dd = Math.min(d, KING_AI.leapRangeMax);
    for (const frac of [1, 0.85, 0.7, 0.55]) {
      const s = dd * frac;
      if (s < 2) break;
      const q = { x: this.pos.x + dir.x * s, y: at.y, z: this.pos.z + dir.z * s };
      const c = this.campTarget ? this.clampInside(q) : q;
      // he lands on his own floor (never on a crate stack or the platform: he could not leap at a perched player)
      const spot = standable(ctx.physics, c.x, c.z, this.pos.y, KING_R, KING_H);
      if (!spot || (this.campTarget && !this.footprintInside(spot.x, spot.z)) || Math.abs(spot.y - this.pos.y) > MOVE.stepHeight) continue;
      if (this.tooDeep(ctx, spot)) continue;
      if (this.arcClear(ctx, this.pos, spot)) return spot;
    }
    return null;
  }
  /** A landing in water deeper than he wades (open camp): no leap lands there — none is chosen when no other exists. */
  private tooDeep(ctx: SimContext, spot: Vec3): boolean {
    return !KING_TEST.legacyCamp && this.waterDepth(ctx, spot.x, spot.z, spot.y) > K.pursuit.wadeDepth;
  }
  private arcPoint(a: Vec3, b: Vec3, f: number): Vec3 {
    const top = Math.max(a.y, b.y) + KING_AI.leapApex;
    // a parabola through a (f 0), b (f 1) with its apex at `top`
    const y = (1 - f) * (1 - f) * a.y + 2 * f * (1 - f) * (2 * top - (a.y + b.y) / 2) + f * f * b.y;
    return { x: a.x + (b.x - a.x) * f, y, z: a.z + (b.z - a.z) * f };
  }
  private arcClear(ctx: SimContext, a: Vec3, b: Vec3): boolean {
    // every frame of the flight (the body follows arcPoint exactly), with its full footprint
    const n = Math.ceil(KING_AI.leapFlight / ctx.dt) * 2;
    for (let k = 1; k <= n; k++) {
      const p = this.arcPoint(a, b, k / n);
      if (!ctx.physics.isFree(this.clearanceBox(p.x, p.y, p.z))) return false;
    }
    if (hazardFor(ctx.physics, b, KING_R, KING_H)) return false;
    return true;
  }
  private beginLeap(ctx: SimContext, at: Vec3): void {
    const level = Math.abs(at.y - this.pos.y) > KING_AI.perchDy; // up onto a perch, or down from one
    const land = this.leapLanding(ctx, at, level);
    if (!land) {
      this.setState('recover', 0.4);
      return;
    }
    if (land.y - this.pos.y > KING_AI.perchDy) this.perchLeapOwed = false; // the owed leap onto the perch
    this.leapFrom = { ...this.pos };
    this.leapTo = land;
    this.attackYaw = yawToward(this.pos, land);
    this.yaw = this.attackYaw;
    this.setState('leap', KING_AI.leapFlight);
    ctx.events.emit('dropStart', { ownerId: this.id, from: { ...this.pos }, to: { ...land }, duration: KING_AI.leapFlight, radius: K.chop.radius });
    // the landing as an ANNOUNCED ground tell (contract groundTell.litEvent): warned over the true reach from this tick,
    // lit by groundTellLit on the landing tick before its damage, retired by groundTellEnd after it; called off
    // (groundTellCancel) if the leap ends any other way
    const tellId = nextTellId(ctx.physics, this.id);
    this.chopTell = { id: tellId, events: ctx.events };
    // the player's death settles it ON THAT TICK (the lead's rule), whoever killed him and whenever in the step — not on
    // his own next update. A bus handler only while the tell is pending (K-RESUME: no handler outlives it)
    this.dropTellWatch();
    this.offPlayerDied = ctx.events.on('playerDied', () => this.cancelChopTell());
    // dangerStart from the leap's ACTUAL schedule, not the constant: his flight clock starts counting on the NEXT step
    // (this step's dt is already spent: stateTime advances at the top of update), and he lands on the first step whose
    // count reaches leapFlight. So the landing's age is this step's dt + the flight - the landing step's dt; no step is
    // longer than FIXED_DT, so dt + leapFlight - FIXED_DT is a lower bound in every case (hit-stop at takeoff included)
    // and exact in the ordinary one (dt = FIXED_DT at both ends). The hit itself is unchanged.
    const dangerStart = ctx.dt + KING_AI.leapFlight - FIXED_DT;
    ctx.events.emit('groundTell', {
      ownerId: this.id,
      kind: 'landing',
      a: { ...land },
      radius: CHOP_REACH,
      duration: dangerStart + KING_AI.chopLit,
      startTime: ctx.time,
      tellId,
      dangerStart,
      litEvent: true,
    });
    ctx.events.emit('jump', { id: this.id, pos: { ...this.pos }, kind: 'ground' });
  }
  /** The chop landing's announced tell while it is pending (between its warning and its landing). */
  private chopTell: { id: number; events: SimContext['events'] } | null = null;
  private offPlayerDied: (() => void) | null = null;
  /** Settle the pending chop tell as CALLED OFF (the leap ended before its landing: he died, was retired or reset). */
  /** Drop the playerDied handler a pending tell holds (see beginLeap). */
  private dropTellWatch(): void {
    this.offPlayerDied?.();
    this.offPlayerDied = null;
  }
  private cancelChopTell(): void {
    this.dropTellWatch();
    const t = this.chopTell;
    if (!t) return;
    this.chopTell = null;
    t.events.emit('groundTellCancel', { ownerId: this.id, tellId: t.id });
  }
  private runLeap(ctx: SimContext): void {
    const a = this.leapFrom!;
    const b = this.leapTo!;
    const f = clamp(this.stateTime / this.stateLen, 0, 1);
    const prev = { ...this.pos };
    this.pos = this.arcPoint(a, b, f);
    this.vel = { x: (this.pos.x - prev.x) / ctx.dt, y: (this.pos.y - prev.y) / ctx.dt, z: (this.pos.z - prev.z) / ctx.dt };
    if (f < 1 - 1e-9) return;
    this.pos = { ...b };
    this.vel = { x: 0, y: 0, z: 0 };
    // (#470 gate B) the landing is on a slideTop cap (one moved under it after take-off): HANDED OFF — not grounded, no
    // `land`, no chop (its tell settles as called off, no strike), no ring; he falls from here and his NOTREE shed (the
    // shared exit, home if boxed in) takes him; a hop goes on home, a chop to its recover
    if (arriveOnCap(ctx.physics, b.x, b.y, b.z, KING_R, KING_H)) {
      this.grounded = false;
      this.cancelChopTell();
      this.leapFrom = this.leapTo = null;
      if (this.hop) {
        this.hop = false;
        this.setState('return', 0);
      } else this.setState('recover', K.chop.recover);
      return;
    }
    this.grounded = true;
    if (this.hop) {
      // the hop down from a perch on his way home: a landing, nothing more
      this.hop = false;
      this.leapFrom = this.leapTo = null;
      ctx.events.emit('land', { id: this.id, pos: { ...b }, impact: 10 });
      this.setState('return', 0);
      return;
    }
    // the announced tell: LIT on this tick, before any damage from it
    const tell = this.chopTell;
    this.chopTell = null;
    this.dropTellWatch();
    if (tell) ctx.events.emit('groundTellLit', { ownerId: this.id, tellId: tell.id });
    const hit = targetsInRing(ctx, b, K.chop.radius / 2, K.chop.radius, KING_AI.leapBand, hostileTo(this.faction));
    for (const t of hit) {
      if (!this.contact(ctx, t)) continue;
      deliverHit(ctx, t, makeHit(this, t, { kind: 'enemySlash', damage: K.chop.damage, heavy: true, knockback: KING_AI.leapKnockback, from: b }));
    }
    // …and retired after it: the strike hurts on this tick only (contract groundTellEnd)
    if (tell) ctx.events.emit('groundTellEnd', { ownerId: this.id, tellId: tell.id });
    ctx.events.emit('land', { id: this.id, pos: { ...b }, impact: 14 });
    ctx.events.emit('shake', { trauma: 0.55 });
    this.leapFrom = this.leapTo = null;
    this.ringShow = { center: { ...b }, until: ctx.time + 0.15 };
    if (this.poise <= 0) this.enterStagger();
    else this.setState('recover', K.chop.recover);
  }
  private ringShow: { center: Vec3; until: number } | null = null;
  /** The current leap is a HOP (down from a perch on the way home): no ring, no strike. */
  private hop = false;
  /** Bench counters: charges ended in a wall stun / a ledge teeter. */
  wallStunCount = 0;
  teeterCount = 0;
  /** Where this step began, and its dt: the view publishes the executed velocity from them. */
  private stepFrom: Vec3 | null = null;
  /** The contact point of the obstacle that last stopped a sweep (the wallContact origin). */
  private wallPoint: Vec3 | null = null;
  private stepDt = 0;
  /** K8b.2: the flurry cannot reach from here (he repositions to flankGoal, re-picked every second). */
  private flurryBlocked = false;
  /** The current flurry swing's wedge has found a target (whether or not the hit landed). */
  private swingConnected = false;
  private flankGoal: Vec3 | null = null;
  private flankUntil = 0;
  private reachCache: { t: number; from: Vec3; at: Vec3; ok: boolean } | null = null;
  /** m of step-in left for the coming flurry swing (K8b footwork). */
  private stepInLeft = 0;
  /** Damage × in the current stun: a wall's (K.stunDamageMul) or a ledge teeter's (1). */
  private stunMul: number = K.stunDamageMul;

  // ---------------------------------------------------------------- CLEAVER THROW
  private releaseCleaver(ctx: SimContext, at: Vec3 | null): void {
    // out of his reach above (a perch) or below (down a bank): the faster cleaver cadence
    const perched = !!at && (Math.abs(at.y - this.pos.y) > KING_AI.perchDy || (this.campTarget && this.outsideBy(at) > KING_AI.outOfReach));
    // (OPEN CAMP ruling 4: at a player he cannot reach, his NORMAL cadence)
    this.throwReadyAt = ctx.time + (perched && !this.unreachable ? KING_AI.perchThrowCooldown : K.cleaverThrow.cooldown);
    if (perched) {
      this.perchThrows++;
      this.perchLeapOwed = true;
    }
    const p = ctx.player;
    const origin = { x: this.pos.x + forwardFromYaw(this.yaw).x * 0.9, y: this.pos.y + 2.0, z: this.pos.z + forwardFromYaw(this.yaw).z * 0.9 };
    const aim = this.perceived && p ? chestOf(p) : at ? { x: at.x, y: at.y + 1.0, z: at.z } : null;
    if (aim && ctx.physics.lineOfSight(origin, aim)) {
      const dx = aim.x - origin.x;
      const dy = aim.y - origin.y;
      const dz = aim.z - origin.z;
      const l = Math.hypot(dx, dy, dz) || 1;
      const v = K.cleaverThrow.speed;
      const sq = this.squad;
      const factory: ShurikenFactory = sq ? (c2, spec) => gateProjectile(this.deps.shuriken(c2, spec), sq, this.id, this) : this.deps.shuriken;
      const c = throwShuriken(ctx, factory, {
        kind: 'cleaver',
        radius: KING_AI.cleaverRadius,
        ownerId: this.id,
        faction: 'enemy',
        pos: origin,
        vel: { x: (dx / l) * v, y: (dy / l) * v, z: (dz / l) * v },
        damage: K.cleaverThrow.damage,
        hitKind: 'enemyShuriken',
        gravity: 0,
        life: KING_AI.cleaverLife,
      });
      this.cleavers.push(c);
    }
    this.setState('release', KING_AI.throwRelease);
  }

  // ---------------------------------------------------------------- henchmen
  private setUpHenchmen(ctx: SimContext): void {
    this.henchSetUp = true;
    if (!this.withHenchmen) return;
    // bandits the level already placed in his squad inside his arena are his henchmen (ADOPTION: the level seats them)
    for (const a of ctx.actors) if (isBandit(a) && a.alive() && a.groupId === this.groupId && boxContains(this.courtyard, a.pos)) this.henchmen.push(a);
    // bandits of his group OUTSIDE the arena are no henchmen: they move to a squad of their own (never pulled into his
    // fight by its alerts, never touched by his resets) — a level-authoring slip, said once
    const strays = ctx.actors.filter((a): a is BanditActor => isBandit(a) && a.alive() && a.groupId === this.groupId && !this.henchmen.includes(a));
    if (strays.length) {
      const gid = strayGroupOf(this.groupId);
      for (const b of strays) b.regroup(gid);
      if (!warnedStrays.has(this.id)) {
        warnedStrays.add(this.id);
        console.warn(`[bandit king ${this.id}] ${strays.length} bandit(s) of his group ${this.groupId} stand outside his arena: moved to their own squad ${gid} (only bandits inside Fort.courtyard are his henchmen)`);
      }
    }
    this.henchPosts = this.henchmen.map((h) => ({ pos: h.postOf(), yaw: h.postYawOf(), rest: h.restsAtPost() }));
    // the rest stand round him
    const need = K.henchmen.start - this.henchmen.length;
    for (let k = 0, made = 0; k < 12 && made < need; k++) {
      const a = this.yaw + Math.PI + (k % 2 ? 1 : -1) * (0.9 + Math.floor(k / 2) * 0.5);
      const r = KING_AI.henchPostRadius;
      const c = this.clampInside({ x: this.pos.x + Math.sin(a) * r, y: this.pos.y, z: this.pos.z + Math.cos(a) * r });
      const spot = standable(ctx.physics, c.x, c.z, this.pos.y, 0.35, 1.7);
      if (!spot || this.henchPosts.some((q) => distXZ(q.pos, spot) < 1.2) || distXZ(spot, this.pos) < KING_R + 0.6) continue;
      this.henchPosts.push({ pos: spot, yaw: this.yaw, rest: false });
      this.addHenchman(ctx, spot, this.yaw);
      made++;
    }
  }

  private addHenchman(ctx: SimContext, at: Vec3, yaw: number, rest = false): BanditActor {
    const b = createBanditActor({ id: ctx.nextId(), kind: 'ninja', class: 'bandit', pos: { ...at }, yaw, groupId: this.groupId, ...(rest ? { rest: 'sit' as const } : {}) }, this.level, this.deps);
    this.henchmen.push(b);
    addActor(ctx, b);
    return b;
  }

  private aliveHenchmen(): BanditActor[] {
    return this.henchmen.filter((h) => h.alive());
  }

  /**
   * The next owed wave (K.henchmen.waveSizes, in order; a second one owed by a double crossing comes waveGap s after
   * the first): up to its size arrive at VALID entries — a vault over a wall top, or a run-in from just outside a
   * ground-level entrance (never more than maxAlive alive). No valid entry → retry every waveRetry s.
   */
  private spawnWave(ctx: SimContext): void {
    if (!this.withHenchmen) {
      this.waveQueue = [];
      return;
    }
    const want = Math.min(this.waveQueue[0], K.henchmen.maxAlive - this.aliveHenchmen().length);
    if (want <= 0) {
      this.finishWave(ctx);
      return;
    }
    const p = ctx.player!;
    let made = 0;
    for (const e of this.entryPoints(ctx, p, want)) {
      const b = this.addHenchman(ctx, e.from, yawToward(e.to, p.pos));
      if (e.kind === 'vault') b.vaultIn(ctx, e.from, e.to, KING_AI.vaultTime, p.pos);
      else b.notice(ctx, p.pos, 'boss'); // a RUN-IN: appears just outside the courtyard edge and runs in, alerted
      made++;
    }
    if (made >= want) this.finishWave(ctx);
    else {
      // no valid entry for the rest right now (occupied, blocked, a closed gate): retry shortly
      this.waveQueue[0] -= made;
      this.nextWaveAt = ctx.time + KING_AI.waveRetry;
    }
  }
  private finishWave(ctx: SimContext): void {
    this.waveQueue.shift();
    // a wave still owed (a double crossing) comes waveGap s after this one
    this.nextWaveAt = this.waveQueue.length ? ctx.time + KING_AI.waveGap : -Infinity;
  }

  /** The vault a henchman flies (BanditActor.vaultIn's arc): every frame's body must be clear of solids. */
  private vaultClear(ctx: SimContext, from: Vec3, to: Vec3): boolean {
    return vaultArcClear(ctx.physics, from, to, KING_AI.vaultTime, ctx.dt, BANDIT_R, BANDIT_H);
  }

  /**
   * Where reinforcements come in, from the level's marked entrances (Fort.entrances) — else the arena edge (vaults):
   *  - a WALL-TOP box (its bottom more than runInFloorBand above his floor): a VAULT — a standable landing entryInset
   *    inside the courtyard edge, the hop starting vaultHeight above it, its whole arc swept clear;
   *  - a GROUND-LEVEL box: a RUN-IN — a standable spot runInOutside beyond the nearest courtyard edge, free of bodies; a
   *    CLOSED gate (its box not free) is no way in.
   * The entries farthest from the player win, those out of his camera view first.
   */
  private entryPoints(ctx: SimContext, p: Actor, n: number): { kind: 'vault' | 'run'; from: Vec3; to: Vec3 }[] {
    const c = this.courtyard;
    const fort = this.level.forts.find((f) => f.id === this.fortId);
    const floor = this.post.y;
    const inset = KING_AI.entryInset + 0.35;
    const vaults: Vec3[] = [];
    const runs: Vec3[] = [];
    const onEdge = (x: number, z: number): Vec3 => ({ x: clamp(x, c.min.x + inset, c.max.x - inset), y: floor, z: clamp(z, c.min.z + inset, c.max.z - inset) });
    for (const e of fort?.entrances ?? []) {
      if (e.min.y > floor + KING_AI.runInFloorBand) {
        // a wall top: sample its footprint, pulled inside the courtyard edge
        for (const fx of [0.2, 0.5, 0.8]) for (const fz of [0.2, 0.5, 0.8]) vaults.push(onEdge(e.min.x + (e.max.x - e.min.x) * fx, e.min.z + (e.max.z - e.min.z) * fz));
        continue;
      }
      // ground level: a closed gate (a solid in the opening) is no way in
      const shrink = { min: { x: e.min.x + 0.05, y: e.min.y + 0.05, z: e.min.z + 0.05 }, max: { x: e.max.x - 0.05, y: e.max.y - 0.05, z: e.max.z - 0.05 } };
      if (!ctx.physics.isFree(shrink)) continue;
      // just outside the nearest courtyard edge, across the opening
      const cx = (e.min.x + e.max.x) / 2;
      const cz = (e.min.z + e.max.z) / 2;
      const sides = [
        { d: Math.abs(cx - c.min.x), nx: -1, nz: 0 },
        { d: Math.abs(c.max.x - cx), nx: 1, nz: 0 },
        { d: Math.abs(cz - c.min.z), nx: 0, nz: -1 },
        { d: Math.abs(c.max.z - cz), nx: 0, nz: 1 },
      ].sort((a, b) => a.d - b.d);
      const sd = sides[0];
      const along = sd.nx !== 0 ? [e.min.z, e.max.z] : [e.min.x, e.max.x];
      for (const f of [0.25, 0.5, 0.75]) {
        const t = along[0] + (along[1] - along[0]) * f;
        const out = KING_AI.runInOutside;
        const x = sd.nx !== 0 ? (sd.nx < 0 ? c.min.x - out : c.max.x + out) : clamp(t, c.min.x + 0.5, c.max.x - 0.5);
        const z = sd.nz !== 0 ? (sd.nz < 0 ? c.min.z - out : c.max.z + out) : clamp(t, c.min.z + 0.5, c.max.z - 0.5);
        runs.push({ x, y: floor, z });
      }
    }
    // the perimeter fallback ONLY for a fort with no authored entrances at all: when every authored entrance is blocked
    // (a closed gate) the wave stays queued until one opens (K8a.2 S2)
    if (!(fort?.entrances?.length)) {
      for (let t = 0; t < 1; t += 1 / 24) {
        const w = c.max.x - c.min.x;
        const d = c.max.z - c.min.z;
        const per = 2 * (w + d);
        let s = t * per;
        let q: Vec3;
        if (s < w) q = onEdge(c.min.x + s, c.min.z);
        else if ((s -= w) < d) q = onEdge(c.max.x, c.min.z + s);
        else if ((s -= d) < w) q = onEdge(c.max.x - s, c.max.z);
        else q = onEdge(c.min.x, c.max.z - (s - w));
        vaults.push(q);
      }
    }
    const scored: { kind: 'vault' | 'run'; to: Vec3; score: number }[] = [];
    const score = (spot: Vec3) => distXZ(spot, p.pos) + (!inPlayerView(ctx, p, { x: spot.x, y: spot.y + 1, z: spot.z }, 50) ? 100 : 0);
    for (const q of vaults) {
      const spot = standable(ctx.physics, q.x, q.z, floor, 0.35, 1.7);
      if (!spot) continue;
      // nobody — the player included — on the landing spot, and the whole vault arc clear (B3)
      if (ctx.actors.some((a) => a.alive() && distXZ(a.pos, spot) < (a === p ? 1.6 : 1.2))) continue;
      if (!this.vaultClear(ctx, { x: spot.x, y: spot.y + KING_AI.vaultHeight, z: spot.z }, spot)) continue;
      scored.push({ kind: 'vault', to: spot, score: score(spot) });
    }
    for (const q of runs) {
      const spot = standable(ctx.physics, q.x, q.z, floor, 0.35, 1.7);
      if (!spot || Math.abs(spot.y - floor) > 0.6 || hazardFor(ctx.physics, spot, 0.35, 1.7)) continue;
      if (ctx.actors.some((a) => a.alive() && distXZ(a.pos, spot) < (a === p ? 2.5 : 1.2))) continue;
      scored.push({ kind: 'run', to: spot, score: score(spot) });
    }
    scored.sort((a, b) => b.score - a.score);
    const out: { kind: 'vault' | 'run'; from: Vec3; to: Vec3 }[] = [];
    for (const s of scored) {
      if (out.length >= n) break;
      if (out.some((o) => distXZ(o.to, s.to) < 2.5)) continue;
      out.push({ kind: s.kind, from: s.kind === 'vault' ? { x: s.to.x, y: s.to.y + KING_AI.vaultHeight, z: s.to.z } : { ...s.to }, to: s.to });
    }
    return out;
  }

  /** The nearest way out for a body at `from`: the nearest marked entrance (pulled to the courtyard edge), else the
   *  nearest point of the courtyard edge. */
  private exitFor(ctx: SimContext, from: Vec3): Vec3 {
    const c = this.courtyard;
    const fort = this.level.forts.find((f) => f.id === this.fortId);
    const onEdge = (x: number, z: number): Vec3 => ({ x: clamp(x, c.min.x + 0.6, c.max.x - 0.6), y: from.y, z: clamp(z, c.min.z + 0.6, c.max.z - 0.6) });
    const cands: Vec3[] = (fort?.entrances ?? []).map((e) => onEdge((e.min.x + e.max.x) / 2, (e.min.z + e.max.z) / 2)).filter((q) => q.y === from.y && Math.abs(ctx.physics.groundHeight(q.x, q.z, from.y + 1).y - from.y) < 1);
    if (!cands.length) {
      const dx = Math.min(from.x - c.min.x, c.max.x - from.x);
      const dz = Math.min(from.z - c.min.z, c.max.z - from.z);
      cands.push(dx < dz ? onEdge(from.x - c.min.x < c.max.x - from.x ? c.min.x : c.max.x, from.z) : onEdge(from.x, from.z - c.min.z < c.max.z - from.z ? c.min.z : c.max.z));
    }
    return cands.sort((a, b) => distXZ(a, from) - distXZ(b, from))[0];
  }

  /** After a reset: refill to `start` living henchmen at the camp posts (posts nobody stands on). */
  private refillHenchmen(ctx: SimContext): void {
    if (!this.withHenchmen) {
      this.refillPending = false;
      return;
    }
    const living = this.aliveHenchmen();
    if (living.length >= K.henchmen.start) {
      this.refillPending = false;
      return;
    }
    for (const post of this.henchPosts) {
      if (this.aliveHenchmen().length >= K.henchmen.start) break;
      if (living.some((h) => distXZ(h.postOf(), post.pos) < 0.6)) continue;
      if (ctx.actors.some((a) => a.alive() && distXZ(a.pos, post.pos) < 1.0)) continue;
      const spot = standable(ctx.physics, post.pos.x, post.pos.z, post.pos.y, 0.35, 1.7);
      // a refill takes the post as the player first saw it: its facing, and sitting where it sat
      if (spot) this.addHenchman(ctx, spot, post.yaw, post.rest).ignoreBodies(ctx);
    }
    if (this.aliveHenchmen().length >= K.henchmen.start) this.refillPending = false;
  }

  // ---------------------------------------------------------------- body
  /** HELD BY THE GROUND (KING_AI.heldAfter): s he has pushed without getting on, and the step aside he takes (unit, until when). */
  private heldT = 0;
  private aside: { x: number; z: number; until: number } | null = null;
  /** Where he last stepped aside, when, and how often there in one go. */
  private asideAt: { x: number; z: number; n: number; t: number } | null = null;
  /** The first way aside of the one he wants in which the ground lets his body go, water and drops as for any step of his; null: none. */
  private wayAside(ctx: SimContext): { x: number; z: number } | null {
    const yaw = Math.atan2(this.wish.x, this.wish.z);
    const l = 0.05; // m, one step at 3 m/s
    for (const d of KING_AI.asideDeg)
      for (const side of [1, -1]) {
        const a = yaw + (side * d * Math.PI) / 180;
        const way = { x: Math.sin(a), z: Math.cos(a) };
        const x = this.pos.x + way.x * l;
        const z = this.pos.z + way.z * l;
        if (!supportedAt(ctx.physics, this.pos, x, z, KING_R, KING_H, K.walkMaxDrop) || this.stepTooDeep(ctx, x, z)) continue;
        const body: Body = { pos: { ...this.pos }, vel: { x: (way.x * l) / ctx.dt, y: -0.5, z: (way.z * l) / ctx.dt }, radius: KING_R, height: KING_H };
        ctx.physics.moveAndCollide(body, ctx.dt, { wasGrounded: true, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
        if (Math.hypot(body.pos.x - this.pos.x, body.pos.z - this.pos.z) >= 0.6 * l) return way;
      }
    return null;
  }

  private integrate(ctx: SimContext, kinematic: boolean): void {
    const dt = ctx.dt;
    if (kinematic) {
      if (this.state !== 'leap') {
        // planted (a swing) or moved along the ground by his own sweep (a charge, a step): resolve the ground with the
        // body's own support probe WITHOUT moving horizontally — the published `grounded` stays truthful and his height
        // follows the ground under his whole footprint (a slope included), exactly as a walking step places him
        const body: Body = { pos: this.pos, vel: { x: 0, y: -0.5, z: 0 }, radius: KING_R, height: KING_H };
        const c = ctx.physics.moveAndCollide(body, dt, { wasGrounded: true, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
        // (a trunk / ward top is no support: planted on one he is not grounded — his own moves never put him there)
        this.grounded = c.grounded && !isUnstandableTop(c.groundSolid);
        this.vel.y = 0;
      } else this.grounded = false;
      if (this.state !== 'charge') this.turn(dt);
      return;
    }
    const rooted = this.state !== 'approach' && this.state !== 'hold' && this.state !== 'dormant' && this.state !== 'return';
    // OPEN CAMP: wading (water at least wadeFrom deep under his feet) he walks at pursuit.wadeMul
    const wade = !this.campTarget && this.waterDepth(ctx, this.pos.x, this.pos.z, this.pos.y) >= KING_AI.wadeFrom ? K.pursuit.wadeMul : 1;
    // he PIVOTS before he goes: from (near) standing, his wish more than pivotDeg off his facing → he turns first
    // (moveTurnRate) and only creeps until he faces within it — no sideways start
    let pv = this.aimPivotYaw !== null && this.locomotion() ? 0 : 1; // pivoting onto an attack's target: he stands
    const wl = Math.hypot(this.wish.x, this.wish.z);
    if (pv > 0 && !rooted && this.locomotion() && wl > 1e-6 && Math.hypot(this.vel.x, this.vel.z) <= 0.5) {
      const off = Math.abs(angleDiff(this.yaw, Math.atan2(this.wish.x, this.wish.z)));
      if (off > (KING_AI.pivotDeg * Math.PI) / 180) {
        pv = Math.min(1, 0.45 / wl);
        this.creepPivot = true;
      }
    }
    if (rooted || this.aimPivotYaw !== null || this.campTarget || wl < 0.5 || (this.aside && ctx.time >= this.aside.until)) this.aside = null;
    const go = this.aside ? { x: this.aside.x * wl, z: this.aside.z * wl } : this.wish;
    const wx = rooted ? 0 : go.x * wade * pv;
    const wz = rooted ? 0 : go.z * wade * pv;
    const rate = 30 * dt;
    const dx = wx - this.vel.x;
    const dz = wz - this.vel.z;
    const l = Math.hypot(dx, dz);
    if (this.topExit) {
      // sliding off a trunk / ward top: the shove carries him (his wish takes over on real ground)
    } else if (l <= rate) {
      this.vel.x = wx;
      this.vel.z = wz;
    } else {
      this.vel.x += (dx / l) * rate;
      this.vel.z += (dz / l) * rate;
    }
    // never a step out of the courtyard, off a drop or into a hazard
    if (this.alive() && (this.vel.x !== 0 || this.vel.z !== 0)) {
      const nx = this.pos.x + this.vel.x * dt;
      const nz = this.pos.z + this.vel.z * dt;
      const inside = !this.campTarget || this.footprintInside(nx, nz) || !this.footprintInside(this.pos.x, this.pos.z);
      // OPEN CAMP: never into water deeper than pursuit.wadeDepth; in shallower water he wades (pursuit.wadeMul)
      const deep = !this.campTarget && this.stepTooDeep(ctx, nx, nz);
      if (!this.topExit && (!inside || deep || !supportedAt(ctx.physics, this.pos, nx, nz, KING_R, KING_H, K.walkMaxDrop))) {
        this.vel.x = 0;
        this.vel.z = 0;
      }
    }
    if (this.alive()) this.turn(dt);
    this.vel.y = applyGravity(this.vel.y, dt);
    const body: Body = { pos: this.pos, vel: this.vel, radius: KING_R, height: KING_H };
    const at = { x: this.pos.x, z: this.pos.z };
    const c = ctx.physics.moveAndCollide(body, dt, { wasGrounded: this.grounded, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
    // (nothing solid beside him, and still he gets nowhere: the ground holds him; his first step from standing is some 8 mm)
    // (only on his way: pivoting onto an attack's target he stands, and in an attack he is `rooted`)
    const pushes = !rooted && this.aimPivotYaw === null && !this.campTarget && this.alive() && this.grounded && c.grounded && wl >= 0.5 && !c.walls.some((q) => q.solid);
    this.heldT = pushes && Math.hypot(this.pos.x - at.x, this.pos.z - at.z) < 0.001 ? this.heldT + dt : 0;
    if (this.heldT >= KING_AI.heldAfter) {
      this.heldT = 0;
      const q = this.asideAt;
      const near = q && ctx.time - q.t <= KING_AI.stallTime && Math.hypot(q.x - this.pos.x, q.z - this.pos.z) <= KING_AI.asideNear ? q : { x: this.pos.x, z: this.pos.z, n: 0 };
      if (near.n >= KING_AI.asideTries) {
        // (twice aside and here again: the leg is closed to him for a while, as after a stall, and he asks for another way at once; there may be none, so nothing
        //  more aside at this place until the count has run out)
        this.aside = null;
        if (near.n === KING_AI.asideTries) {
          this.asideAt = { x: near.x, z: near.z, n: near.n + 1, t: ctx.time };
          this.excludeStalledLeg(ctx);
        }
      } else {
        const way = this.wayAside(ctx);
        this.aside = way && { ...way, until: ctx.time + KING_AI.asideFor };
        this.asideAt = { x: near.x, z: near.z, n: near.n + 1, t: ctx.time };
      }
    }
    // NOTREE (the shared rule): a trunk's / ward's TOP is no support — on one he slides off by the shared helper's clear,
    // safe exit, his own footing guard standing aside until he is on real ground (topExit)
    if ((c.capStop || (c.grounded && isUnstandableTop(c.groundSolid))) && offTrunkTop(c, body, ctx, { yaw: this.yaw, home: this.post })) this.topExit = true;
    else if (c.grounded) this.topExit = false;
    this.grounded = c.grounded;
    this.steer.observeWalls(c.walls);
  }

  /** The yaw he is pivoting onto this step (an attack's target, or his way from standing), else null. */
  private pivotLook(): number | null {
    if (this.state === 'pivot') return this.wantYaw;
    if (!this.locomotion()) return null;
    if (this.aimPivotYaw !== null) return this.aimPivotYaw;
    return this.creepPivot ? Math.atan2(this.wish.x, this.wish.z) : null;
  }
  /** Walking or running between attacks (not the legacy camp): the states whose turning and pivot follow his travel. */
  private locomotion(): boolean {
    return !KING_TEST.legacyCamp && (this.state === 'approach' || this.state === 'hold' || this.state === 'return');
  }
  private turn(dt: number): void {
    if (this.state === 'stun' || this.state === 'stagger' || this.state === 'swing' || this.state === 'leap' || this.state === 'charge' || this.state === 'dead') return;
    const loco = this.locomotion();
    const moving = loco && Math.hypot(this.vel.x, this.vel.z) > 0.5;
    const aim = loco && this.aimPivotYaw !== null;
    const pivot = aim || (loco && !moving && Math.hypot(this.wish.x, this.wish.z) > 0.5);
    const rate =
      this.state === 'tell' ? (this.attack === 'charge' ? K.charge.turnRate : this.attack === 'flurry' ? KING_AI.flurryTurn : K.turnRate) : this.state === 'retell' ? KING_AI.flurryTurn : moving || pivot || this.state === 'pivot' ? KING_AI.moveTurnRate : this.state === 'hold' ? (KING_TEST.legacyCamp ? 0 : K.turnRate) : K.turnRate;
    // moving: his body follows his VELOCITY (a big man running at you faces where he goes; the turn onto the player
    // comes when he stops or his tell starts)
    const want = aim ? this.aimPivotYaw! : moving ? Math.atan2(this.vel.x, this.vel.z) : pivot ? Math.atan2(this.wish.x, this.wish.z) : this.wantYaw;
    const d = angleDiff(this.yaw, want);
    this.yaw = wrapAngle(this.yaw + clamp(d, -rate * dt, rate * dt));
  }

  private setState(s: KingState, len: number): void {
    // a leap that ends any way but its landing (the landing clears the tell first) calls its announced tell off
    if (this.state === 'leap' && s !== 'leap') this.cancelChopTell();
    this.state = s;
    this.stateTime = 0;
    this.stateLen = len;
  }

  private chest(): Vec3 {
    return { x: this.pos.x, y: this.pos.y + CHEST, z: this.pos.z };
  }

  // ---------------------------------------------------------------- view
  private currentAnim(): AnimState {
    switch (this.state) {
      case 'dead':
        return 'dead';
      case 'tell':
      case 'retell':
        return 'windup';
      case 'swing':
        return 'attack';
      case 'charge':
        return 'rush';
      case 'leap':
        return this.hop ? 'jump' : 'slam';
      case 'release':
        return 'throw';
      case 'recover':
        return 'recover';
      case 'stun':
      case 'stagger':
        return 'stagger';
      default:
        break;
    }
    if (!this.grounded) return 'fall';
    const sp = Math.hypot(this.vel.x, this.vel.z);
    if (sp > KING_AI.runAnimAbove && !KING_TEST.legacyCamp) return 'run';
    if (sp > 0.3) return 'walk';
    return 'idle';
  }
  private updateAnim(dt: number): void {
    const a = this.currentAnim();
    if (a !== this.anim) {
      this.anim = a;
      this.animTime = 0;
    } else this.animTime += dt;
  }
  private progress(): number {
    if (this.state === 'dead') return clamp(this.deadTime / 2, 0, 1);
    return this.stateLen > 0 ? clamp(this.stateTime / this.stateLen, 0, 1) : 0;
  }

  view(): CharacterView {
    const v = this.viewOf();
    if (this.inert) return { ...v, presence: 0, telegraph: undefined, telegraphCommitted: undefined };
    // K-FINISH (CharacterView.inkBeads / finishable: contract additions pending, typed through a cast until they land)
    return Object.assign(v, { inkBeads: this.inkBeads(), finishable: false });
  }
  private viewOf(): CharacterView {
    // the velocity he actually EXECUTED this step (displacement / dt): a step-in shows its travel, a planted frame 0;
    // knockback velocity stays internal until it moves him (K8b.3)
    const dt = this.stepDt > 0 ? this.stepDt : 1;
    const execVel = this.stepFrom ? { x: (this.pos.x - this.stepFrom.x) / dt, y: (this.pos.y - this.stepFrom.y) / dt, z: (this.pos.z - this.stepFrom.z) / dt } : { x: 0, y: 0, z: 0 };
    const tell = this.state === 'tell' || this.state === 'retell';
    const kind = this.attack === 'charge' ? 'rush' : this.attack === 'flurry' ? 'slash' : this.attack === 'chop' ? 'slam' : this.attack === 'throw' ? 'throw' : null;
    const phase = tell ? 'startup' : this.state === 'swing' || this.state === 'charge' || this.state === 'leap' || this.state === 'release' ? 'active' : this.state === 'recover' ? 'recovery' : null;
    return {
      id: this.id,
      kind: 'shogun',
      boss: this.boss,
      pos: { ...this.pos },
      vel: execVel,
      yaw: this.yaw,
      anim: this.anim,
      animTime: this.animTime,
      animProgress: this.progress(),
      comboIndex: this.attack === 'flurry' ? this.swingIdx : 0,
      charge: 0,
      grounded: this.grounded,
      wallNormal: null,
      climbDir: null,
      height: KING_H,
      hp: this.health.hp,
      maxHp: this.health.max,
      invulnerable: false,
      hitFlash: this.health.flash01,
      awareness: this.aware,
      hidden: false,
      aim: null,
      targetId: this.engaged ? this.targetId : null,
      ...(tell && kind ? { telegraph: kind, telegraphCommitted: true } : {}),
      // PIVOT (turn in place: onto an attack's target before its tell, or onto his way before he goes): the turn's
      // direction and where his head and shoulders already look
      ...(this.pivotLook() !== null ? { turnDir: angleDiff(this.yaw, this.pivotLook()!) >= 0 ? (-1 as const) : (1 as const) /* yaw grows to his left (rightFromYaw) */, lookYaw: this.pivotLook()! } : {}),
      ...(phase ? { attackPhase: phase } : {}),
    };
  }

  // ---------------------------------------------------------------- POC / tests
  debugInfo(): KingDebug {
    let lane: KingDebug['lane'] = null;
    if (this.attack === 'charge' && (this.state === 'tell' || this.state === 'charge') && this.chargeFrom && this.chargeTo) lane = { from: this.chargeFrom, to: this.chargeTo, halfWidth: KING_R + K.charge.contactMargin, locked: this.state === 'charge' };
    let ring: KingDebug['ring'] = null;
    if (this.state === 'leap' && this.leapTo) ring = { center: this.leapTo, radius: K.chop.radius };
    else if (this.ringShow && this.state === 'recover') ring = { center: this.ringShow.center, radius: K.chop.radius };
    const flurry = this.attack === 'flurry' && (this.state === 'tell' || this.state === 'retell' || this.state === 'swing');
    return {
      state: this.state,
      stateTime: this.stateTime,
      attack: this.attack,
      poise: this.poise,
      phase: this.phase,
      enraged: this.enraged,
      engaged: this.engaged,
      swing: this.swingIdx,
      lane,
      ring,
      wedge: flurry ? this.flurryWedge() : null,
      striking: this.state === 'swing',
      henchmenAlive: this.aliveHenchmen().length,
      lost: this.lostAt !== null,
      courtyard: this.courtyard,
      post: { ...this.post },
      throwReadyIn: this.throwReadyAt - this.now,
    };
  }

  /** Engage and start `a` at the player right now (squad rules apply; returns whether it started). */
  debugStartAttack(a: KingAttack, ctx: SimContext): boolean {
    const p = ctx.player;
    if (!this.admit(ctx) || !this.alive() || !p) return false;
    this.know(p.pos, ctx.time);
    this.perceived = true;
    this.engage(ctx);
    if (this.state !== 'approach' && this.state !== 'hold') return false;
    this.yaw = this.wantYaw = yawToward(this.pos, p.pos);
    if (a === 'chop' && !this.leapLanding(ctx, p.pos)) return false;
    if (!this.startAttack(ctx, a, p.pos)) return false;
    this.stateTime = -ctx.dt; // called between steps: the next step's tick is the tell's first
    return true;
  }
  private cycle = 0;
  /** POC key V: the next attack of the cycle charge → flurry → chop → throw, now. */
  debugCycleAttack(ctx: SimContext): string {
    const order: KingAttack[] = ['charge', 'flurry', 'chop', 'throw'];
    for (let k = 0; k < 4; k++) {
      const a = order[(this.cycle + k) % 4];
      if (this.debugStartAttack(a, ctx)) {
        this.cycle = (this.cycle + k + 1) % 4;
        return a;
      }
    }
    return 'busy';
  }
  /** Tests: set HP to a fraction of max (crossing thresholds queues waves / enrage like damage would). */
  debugSetHpFrac(f: number): void {
    this.health.hp = Math.max(1, this.health.max * f);
    this.updatePhase();
  }
}

export const isKing = (a: Actor): a is BanditKing => a instanceof BanditKing;

/** The squad a King's out-of-arena group members are moved to (never a level's own group id: those are ≥ 0). */
export const strayGroupOf = (groupId: number): number => -1_000_000 - groupId;
/** Kings that already warned about strays (once each). */
const warnedStrays = new Set<number>();

/** The King for a spawn: actor id = spawn.id, arena = fortOf(level, spawn).courtyard. */
export function makeBanditKing(spawn: EnemySpawn, level: Level, deps: EnemyDeps, opts: KingOptions = {}): BanditKing {
  return new BanditKing(spawn, fortOf(level, spawn), deps, level, opts);
}

/** EnemyFactory for `kind: 'shogun', boss: 'banditKing'` spawns. */
export const createBanditKing: EnemyFactory = (spawn, level, deps) => makeBanditKing(spawn, level, deps);

/**
 * The game's shogun factory with the Bandit King selected for `spawn.boss === 'banditKing'`; every other shogun spawn
 * goes to `fallback` (e.g. createShogun). Wire: `spawnEnemies(level, { …, shogun: withBanditKing(createShogun) }, …)`.
 */
export function withBanditKing(fallback: EnemyFactory, opts: KingOptions = {}): EnemyFactory {
  return (spawn, level, deps) => (spawn.boss === 'banditKing' ? makeBanditKing(spawn, level, deps, opts) : fallback(spawn, level, deps));
}

/** Horizontal distance from `p` to the segment a–b. */
function segmentDistXZ(a: Vec3, b: Vec3, p: Vec3): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const l2 = dx * dx + dz * dz;
  const t = l2 > 1e-12 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / l2)) : 0;
  return Math.hypot(a.x + dx * t - p.x, a.z + dz * t - p.z);
}
