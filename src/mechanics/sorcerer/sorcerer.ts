import { fireField } from '../shared/fire';
import { StallClock } from '../shared/stallClock';
// THE SORCERER (ninja class 'sorcerer'). The user, 2026-12-22, having fought the first version: "I take back the cool off, he
// should be able to fly at all times, requiring you to use your ranged attacks to defeat him", and "the sorceror should also
// always try to maintain distance from you, forcing you to have to fight him with ranged attacks".
//
//   unaware (stands at his post: SORCERER.calmAloft) → suspicious (looks) → alert, sensing as a red ninja does: he TAKES OFF
//     → searching → flies home and lands
//   alert: keeps 10–12 m away over his own ground (flight.ts), giving ground slower than the player runs, at ONE height → THE WARNING, 1.7 s
//     (a storm's 2.2), backing off from who comes on → the spell leaves him → he flies on and is free, for 3 s or until he warps, and never for less than
//     SORCERER.fan.pace after his last ball → …
//     Between two spells there is NO RECHARGE: no pose, no light in his staff (`castPhase` is published only in a cast), no hanging still.
//   HIS SPELLS (spells.ts, fire.ts): nine fireballs in three threes that turn after the player ('bolts'); at half his health or less, first of all and then at
//     most every third cast, a STORM ('fan'): twenty-four that climb, hang over the ground and fall; the ring; the cage, with six fireballs into it.
//     Nobody nearer than SORCERER.fan.near is thrown at: he makes room first (`hasRoom`; the storm, which comes from above, needs none).
//     (SORCERER.close = false is the way he moved before: 15–18 m away, darting away whenever the player gets near, and no warp)
//   HE EVADES (the user: "no hes easier because forcing him to warp keeps him from attacking. He should warp before getting hit and can only
//     be hit while mid cast with a shuriken"; SORCERER.warp.on, `evades`):
//     - outside a cast nothing reaches him once he is alert: he is gone in violet smoke BEFORE the blow lands (warp.ts, 0.35 s), and where he
//       arrives he begins his next cast at once, with its full warning (but SORCERER.fan.pace after his last ball at the soonest). So a warp never breaks an
//       attack, it brings the next one sooner;
//     - mid-cast (from the first step of the warning to the end of the casting pose) a SHURIKEN lands and costs him health, and the spell goes on
//       as if nothing had been; anything else makes him warp, and he finishes the same cast from his new place;
//     - who attempts a stealth strike from behind or a direct drop from above while he is unaware/suspicious: he warps immediately (Part D, no assassination).
//     He never lands until he is killed: then he falls out of the sky.
//     (SORCERER.warp.on = false, or SORCERER.close = false: the way he took blows before. A light one or a shuriken set the charge back, by 1.2 s
//     at most in all; one with weight, a drop attack or Ink Fire, broke it and threw him about)
//   IN THE PLAYER'S BERSERK (shared/berserkRespect.ts, once 'sorcerer' is on its list) he hovers back and begins no charge until 0.5 s after it ends.
//   With EnemySpawn.fightAt he WAITS in one place (it may hang in the air, above a roof) and FIGHTS over another: roused he glides
//     across (flight.ts `Crossing`), casting nothing on the way; calm again he glides back.
//
// He cannot be assassinated (including while Phased); aloft he cannot be felled or executed. Stealth attempts from behind or above warp him immediately. The player's shurikens refill all through a fight (COMBAT.shurikenRegen), so there is one again for a later cast.
//
// WHAT MAKES HIM FAIR, in code (not only by placement):
//  - one sorcerer at a time has a cast or fire in the air (`busySorcerer`); each cast also takes one of the archers' shared
//    turns (archer/pressure), the squad's throw token, a slot in its 0.8 s shot book and its 0.25 s blow spacing;
//  - the FIREBALLS and the STORM start only while his whole figure is on the player's screen; otherwise only the RING, whose warning lies at
//    the player's feet, or THE CAGE, whose circle lies round the player (its fireballs follow all the same); how they fly and hurt: fire.ts;
//  - WHICH SPELL (`pickSpell`): the cage round one who keeps running or keeps to one patch of ground, the ring round one who stands, else
//    the bolts; never the same three times running, the bolts apart; no cage right after a cage, nor at one who comes at him; no storm while a ring or a cage stands, at a player
//    under a roof, or where more than three of his battle live (`mayStorm`);
//  - THE CAGE goes along with the player for the first part of its warning, then lies still; it stands only on bare open ground
//    (spells.ts `cageStands`), hurts only in its fire, and his death puts it out;
//  - no cast at a player outside his own ground, unless he struck first (one answer a hit);
//  - no cast at a player near a resume shrine (unless he struck first: the archers' answer rule) or in a lantern glade;
//  - he keeps a clear line to the player and stays inside throwing and lock-on range;
//  - where his fire may burn: spells.ts `patchAllowed`.
//
// WHERE HE MAY STAND (the Lead's rules for whoever places him; NOT checked here. The seconds and spells below were measured before SORCERER.warp):
//  - alone he is the light one (the user finds him easy one on one, and leaves it so): against a player who only runs in and strikes he
//    falls in about 6 s, after one spell. But he does get his spell off, against the sword or any hand of shurikens, in 9 fights of 10;
//  - never with an archer who has a clear shot at the same ground, nor with a heavy; with a ronin, a berserker or a second
//    sorcerer only where the user has put them together, and only by a squad's own measured row;
//  - 20 m of clear ground beside water, or 40 m dry (anything over 1.2 m high is a wall to him).
//  - patrol points: he walks straight from one to the next. At a parapet or another top nobody can stand on, low as it is, he turns
//    back and does not go round it: lay the way so that none stands across it.
// (Measured 2026-12-22 and set aside: noticing an open walker from 26 m. Alone he still got a spell off in only 35 fights of 60,
// for any hit breaks a charge; the noticing up close must then stay a red's, or a throw from thick growth no longer counts double.)
import type { Actor, Battle, AnimState, Awareness, CharacterView, EnemySpawn, HitInfo, Level, SimContext, Solid } from '../../core/contract';
import { BODY_SIZE } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { approach, clamp, damp, dampAngle, dist3, distXZ, forwardFromYaw, rightFromYaw, Rng, wrapAngle, yawOf } from '../../core/math';
import { bodyBox, type Body } from '../../core/physics';
import { ARCHER_AI, shotBookFor } from '../archer';
import { maySlot, noteArrow, stampEligible, type Eligibility, type PressureArcher, type PressureFacts } from '../archer/pressure';
import { DROP_HIT_KIND, dropNumbers } from '../combat/drop';
import { NinjaActor, squadFor, type Squad } from '../enemies';
import { deliverHit, EVADED, Health, makeHit, NO_HIT, type HitResultEx } from '../shared/damage';
import { BERSERK_RESPECT, BerserkRespect, inBerserk } from '../shared/berserkRespect';
import { bossHoldsAlliesAt, classVariance, isEnemyActor, type AlertReason, type EnemyActor, type EnemyDeps } from '../shared/enemy';
import { battleOf, closedGround, edgeBetween, heldGround, standsBy, struckStandingBy, wrongSide } from '../shared/battle';
import { arrivedInAct, onActiveGround } from '../shared/battle';
import { applyGravity, arriveOnCap, isUnstandableTop, nearestOffCap, offTrunkTop } from '../shared/kinematics';
import { isPhased, isStealthAttempt, canHear, canSee, detectionRate } from '../shared/perception';
import { bodyNearby } from '../shared/rest';
import { chestOf, yawToward } from '../shared/targeting';
import { DROP, KNOCKDOWN, NINJA, REWARD, STEALTH } from '../shared/tuning';
import { newStorm, newVolley, rainEvery, type Rain, type Storm, type Volley } from './fire';
import { Crossing, FLIGHT, Ground } from './flight';
import { CAGE_HALF, CLOSE, Fire, floorUnder, inGlade, nearestOn, nearShrine, onSteps, PALM, RAIN_LANDS, roofOver, SORCERER, terrainUnder, throwsFor, warningOf, wholeOnScreen, type Cage, type Spell } from './spells';
import { beginWarp, cancelWarp, pickWarpSpot, stepWarp, WARP, warpPresence, type WarpSpotOpts, type WarpState } from './warp';

const R = BODY_SIZE.ninja.radius;
const H = BODY_SIZE.ninja.height;
const deg = (d: number) => (d * Math.PI) / 180;

/** Behaviour timings and distances that are not his numbers (SORCERER). */
export const SORCERER_AI = {
  accel: 16, // m/s²
  climb: 5, // m/s down, landing or as the ground under him falls away
  replan: 0.2, // s between choices of a way
  bearings: 16,
  look: 3, // m looked ahead along each
  tooClose: 4, // m over the ground: nearer than this he would hang over the player's head
  hitTraceBack: 8, // m back along a blow: where he looks for whoever threw it
  respawnJump: 6,
  suspiciousPause: 0.6,
  lookSweep: 1.1,
  lookSweepDeg: 60,
  patrolPause: 1.5,
  alertFlourish: 0.4,
  crossFrom: 3, // m he rises, when he waits on the ground, before he sets off across
  crumb: 1.5, // m between the points of the way he came, kept so that he can always fly home
  answerFor: 3, // s: a player who struck him from a shrine may be answered once
  risen: 0.1, // m short of his height: near enough to be up
  waits: 0.6, // s at most by which a spell that was set back waits for a mate's blow promised for the same moment
  settled: 0.5, // s: the last of a charge, in which his height over the ground is kept: the place a spell comes from must not shift
  warpLater: 0.05, // s of warning left at least after the second and any later warp in one cast (after the first: WARP.afterCharge)
  afterBerserk: 0.5, // s from the end of the player's Berserk to his next charge at the soonest
} as const;

type Act = 'none' | 'charge' | 'cast';
/** A spell he could begin now. ground: the middle of a ring, or of a cage. */
interface Cast {
  spell: Spell;
  ground?: Vec3;
}
/** Thrown about in the air; or, not yet aloft, a light enemy's flinch, stagger or knockdown. */
type Struck = 'reel' | 'hurt' | 'stagger' | 'down';
export interface SorcererDebug {
  act: Act;
  actT: number;
  struck: Struck | null;
  lift: number;
  awareness: Awareness;
  meter: number;
  spell: Spell | null;
  restLeft: number;
  waiting: string | null;
  darting: boolean;
  /** backing off from a player who came too near (SORCERER.close) */
  giving: boolean;
  /** between his vanishing and his being whole again */
  warping: boolean;
  lastKnown: Vec3 | null;
}

const LIVE = new WeakMap<object, Map<number, SorcererActor>>();

/** s to either side of a fan's arrival that the squad's schedule keeps free for it. */
const LANDS = 0.1;
/** rad/s: the most of a player's turning he follows with a fan (a sharp turn is not taken for a circle). */
const TURN_MAX = 1.2;

/** s: sim times are sums of steps. */
const SAME = 1e-6;

/** m: his feet nearer to the ground than this, he walks. */
const AFOOT = 0.3;

/** A bridge's deck, by its tag. */
const isDeck = (s: Solid): boolean => s.tag?.endsWith('-deck') === true;
/** Nothing to stand on: a top that sheds everybody, a parapet, a post. */
const passedOver = (s: Solid): boolean => s.slideTop === true || s.tag?.endsWith('-rail') === true || s.tag?.endsWith('-post') === true;

export class SorcererActor implements EnemyActor, PressureArcher {
  readonly id: number;
  readonly kind = 'ninja' as const;
  readonly faction = 'enemy' as const;
  readonly groupId: number;
  readonly fortId: number | undefined;
  readonly health = new Health(SORCERER.hp);
  pos: Vec3;
  vel: Vec3 = { x: 0, y: 0, z: 0 };
  yaw: number;

  private readonly variance: { cooldown: number };
  private readonly rng: Rng;
  private readonly post: Vec3;
  private readonly postYaw: number;
  private readonly route: Vec3[] | null;
  private routeIdx = 0;
  private routePause = 0;

  // flight
  private ground: Ground | null = null;
  private wantYaw: number;
  /** the velocity he wants over the ground this step */
  private wish = { x: 0, z: 0 };
  private heading: { x: number; z: number } | null = null;
  private planAt = 0;
  private side: 1 | -1;
  private dartUntil = -Infinity;
  private dartAt = -Infinity;
  private dashEnd = -Infinity;
  // (the next five only while SORCERER.close is true)
  /** s the player has now been nearer than CLOSE.leave.within, without a break */
  private nearFor = 0;
  /** giving ground: m over the ground he has gone in this go, or null; where he was a step ago; and until when he then stays */
  private gave: number | null = null;
  private gaveAt = { x: 0, z: 0 };
  private stayUntil = -Infinity;
  /** s this charge has been set back by light blows and shurikens */
  private setBack = 0;
  /** the other sorcerers near enough to matter to where he goes in this step (`crowd` is asked for every bearing) */
  private others: SorcererActor[] = [];
  /** when the spell he charges is booked to land, with his mates */
  private booked: { from: number; to: number } | null = null;
  /** what `restLeft` began at */
  private restFrom = 0;
  private trail: Vec3[] = [];
  /** m a roof over him holds him lower than he would hang */
  private under = 0;
  /** m his feet are above the ground under him: 0 standing at his post, SORCERER.height in a fight */
  private lift = 0;
  private readonly rests: boolean;

  // waiting in one place, fighting over another (EnemySpawn.fightAt)
  /** the middle of his fighting ground, or null when that is his post */
  private fightAt: Vec3 | null;
  /** his post hangs in the air */
  private perched = false;
  /** the way between his post and his fighting ground; null when his post lies in it */
  private way: Crossing | null = null;
  /** he has come to the way's end and flies freely over his ground */
  private crossed = false;
  /** m of the way behind him, and m/s along it (less than 0: homeward) */
  private over = 0;
  private pace = 0;
  /** where the player last had something under his feet, or was in the water */
  private stood: Vec3 | null = null;

  // senses
  private aware: Awareness = 'unaware';
  private alertReason: AlertReason = 'sight';
  private meter = 0;
  private seen = false;
  private heard = false;
  private sinceSeen = Infinity;
  private lastKnown: Vec3 | null = null;
  private lastKnownVel: Vec3 = { x: 0, y: 0, z: 0 };
  /** How fast the player's course is seen to turn, rad/s, smoothed over about a quarter of a second. */
  private seenTurn = 0;
  private lastKnownAt = -Infinity;
  private prevPlayerPos: Vec3 | null = null;
  /** where the player has stayed since `since` (seen from above: hopping on the spot is standing), and his last spells begun: SORCERER.ringFor. Counted only while
   *  he is alert and sees him: after a death, a return, a time behind cover or in a new fight it begins anew */
  private stay: { at: Vec3; since: number } | null = null;
  private last: Spell[] = [];
  /** casts he has begun since his last storm left him */
  private sinceStorm = Infinity;
  /** when he was first free to choose the next one (null: not since the last) */
  private freeAt: number | null = null;
  /** where the player has been in the last SORCERER.cage.patch.still s, step by step: his speed, and his course (rad, counted on past a full turn) */
  private path: { t: number; x: number; z: number; v: number; h: number }[] = [];
  /** his velocity, smoothed over SORCERER.cage.ease s: the middle of a cage lies ahead of him by it */
  private readonly going = { x: 0, z: 0 };
  /** mates' warnings that are open (id → until when), and fire that somebody else has announced */
  private readonly warnings = new Map<number, number>();
  private readonly tells = new Map<string, { a: Vec3; b: Vec3; r: number; until: number }>();
  /** cages announced or standing, his own and any other's (→ when they are gone at the latest), and when the last one fell */
  private readonly cages = new Map<string, number>();
  private cageFell = -Infinity;
  private prevReturns: number | null = null;
  private playerId: number | null = null;
  private stim: Vec3 | null = null;
  private pauseT = 0;
  private lookT = 0;
  private lookBase = 0;
  private arrived = false;
  private stateT = 0;
  private flourish = 0;
  private shoutIn: number | null = null;
  private readonly playerShots = new Set<number>();
  private noiseAt: Vec3 | null = null;

  // his casts
  private act: Act = 'none';
  private actT = 0;
  private spell: Spell | null = null;
  private castAt: Vec3 | null = null;
  /** between the fans of a cage: s left of the casting pose, and whether the next one has been told */
  private pose = 0;
  private told = false;
  private restLeft = 0;
  private readonly fire: Fire;
  /** the balls of this cast that have still to leave him: how many, how many have, s until the next, and the three it belongs to; or the rain */
  private throwing: { left: number; thrown: number; next: number; three: Volley; storm: Storm; rain?: Rain } | null = null;
  /** when a ball last left him */
  private threwAt = -Infinity;
  /** s he is in the pose of a cast whose balls are leaving him */
  private poseFor: number = SORCERER.release;
  /** s he has looked for room to throw in, since the last ball that left him */
  private roomFor = 0;
  private slotTo: number | null = null;
  private slotLeft = 0;
  private readonly elig: Eligibility = { eligibleAt: -Infinity, eligibleSince: -Infinity, waitFor: null, admitAt: -Infinity };
  private answers: number[] = [];
  private waiting: string | null = null;

  // struck, dead, lifecycle
  /** he is on his way from one place to another: nothing touches him (warp.ts) */
  private warp: WarpState | null = null;
  /** mid-cast: what `actT` is when he arrives */
  private warpTo = 0;
  /** shuriken hits already landed in the current cast (at most SORCERER.warp.perCast) */
  private castHits = 0;
  /** warps in this cast so far */
  private castWarps = 0;
  /** 0..1, how much of him is there (read by the player's combat as well as by the view) */
  presence = 1;
  private readonly respect = new BerserkRespect(SORCERER.hp, 'sorcerer');
  /** no charge begins before this (the player's Berserk has just ended) */
  private holdUntil = -Infinity;
  private struck: Struck | null = null;
  private struckT = 0;
  private struckFor = 0;
  private hard = false;
  private dive: Vec3 | null = null;
  private diveStruckAt = -Infinity;
  private dead = false;
  private landed = false;
  private finished = false;
  private deadTime = 0;
  private squad: Squad | null = null;
  private admission: 'pending' | 'admitted' | 'inert' = 'pending';
  private retired = false;
  private unlisten: (() => void)[] = [];
  private lastCtx: SimContext | null = null;
  // in a heart battle (Level.battles)
  /** he stands by: at his post, on his feet, his eyes on the player, starting nothing */
  private keeps = false;
  /** the player's blow that woke him from it */
  private wokenAt: number | null = null;
  /** he is on the wrong side of a battle's edge: he goes back to his place, and begins nothing out there */
  private astray = false;
  private anim: AnimState = 'levitate';
  private animTime = 0;

  /** (benches, tests) */
  readonly stats = { /** spells that have left him. fan: every throw, a storm and a cage's last three too */ casts: { fan: 0, ring: 0 }, /** … of them storms (rains) */ storms: 0, /** … and cages that rose */ cages: 0, /** … and times he was gone before a blow landed */ warps: 0, deckWarps: 0, deckWarpNone: 0, safetyWarps: 0, safetyCastWarps: 0,
    windowSkipped: 0,
    windowFireChecksMax: 0,
    windowCapUses: 0,
    windowPhysQueriesMax: 0,
    step2Warps: 0,
    step3Casts: 0,
    step3Hearts: 0,
    step2PhysQMax: 0,
    step3MarksInPic: 0,
    step3MarksTotal: 0,
    hasRoomWarps: 0,
    preChargeRoomWarps: 0,
    roomWarpCharges: 0,
    roomWarpDropped: {} as Record<string, number>,
    roomWarpsAt: [] as number[],
    closeCharges: 0, stallWarps: 0, floorRings: 0, hiddenCharges: 0, starBlockedCharges: 0, castsBeyondRail: 0, ringsRunning: 0, volleysIntoCover: 0, volleysIntoCoverWay: 0, volleysIntoCoverCam: 0, shiftsBeforeVolley: 0, deckClearFlights: 0, deckCircles: 0, broken: 0, calledOff: 0, darts: 0, alertAt: NaN, alertFrom: NaN, chargeAt: NaN, chargeFrom: NaN, diedAt: NaN };

  constructor(
    spawn: EnemySpawn,
    private readonly deps: EnemyDeps,
  ) {
    this.id = spawn.id;
    this.groupId = spawn.groupId;
    this.fortId = spawn.fortId;
    this.pos = { ...spawn.pos };
    this.post = { ...spawn.pos };
    this.fightAt = spawn.fightAt ? { ...spawn.fightAt } : null;
    this.yaw = this.wantYaw = this.postYaw = spawn.yaw;
    this.route = spawn.patrol && spawn.patrol.length > 1 ? spawn.patrol.map((p) => ({ ...p })) : null;
    this.rests = spawn.rest === 'sit' && !this.route;
    this.rng = new Rng((Math.imul(spawn.id, 2654435761) ^ 0x50c3) >>> 0);
    this.side = this.rng.chance(0.5) ? 1 : -1;
    this.variance = classVariance(spawn.id);
    this.fire = new Fire(spawn.id);
    // no burn tick of his lands on top of a squad-mate's blow
    this.fire.mayBurn = (at) => !SORCERER.close || !this.alive() || distXZ(at, this.pos) >= CLOSE.clean;
    this.fire.his = (at) => this.ground?.held === true || distXZ(at, this.fightAt ?? this.post) <= SORCERER.leash;
    this.fire.mostPatches = (ctx) => (this.living(ctx) > SORCERER.patch.crowd.over ? SORCERER.patch.crowd.most : undefined);
    this.fire.admit = (ctx, victim) => { if (victim === ctx.player && this.step3Cast && this.step3Hits >= 1) return false; const ok = victim !== ctx.player || !this.squad || (this.squad.canSlash(this.id, ctx.time, ctx.time) && (this.squad.turn?.mayTick(this.id, ctx.time) ?? true)); if (ok && victim === ctx.player && this.step3Cast) { this.step3Hits++; this.stats.step3Hearts++; } return ok; };
  }

  // ---------------------------------------------------------------- what others ask
  bounds(): Box3 {
    return bodyBox({ pos: this.pos, radius: R, height: H });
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
  isDead(): boolean {
    return this.dead;
  }
  isRetired(): boolean {
    return this.retired;
  }
  corpseExpired(): boolean {
    return this.dead && this.deadTime >= NINJA.corpseTime;
  }
  /** A cast under way, or fire of his still in the air (a corpse's fireballs count until they land). */
  casting(): boolean {
    return (this.alive() && this.act !== 'none') || this.fire.inAir();
  }
  /** He has no opening any more: after a spell he is free at once. (Asked by the tests of the way he was) */
  inOpening(): boolean {
    return false;
  }
  /** His feet are off the ground: out of a swordsman's reach, or on his way there. */
  aloft(): boolean {
    return this.lift > 0.3;
  }
  /** Part D: Sorcerers cannot be assassinated (including while Phased) and show no prompt; stealth attempts warp him immediately. */
  canBeAssassinatedBy(_attacker?: Actor): boolean {
    return false;
  }
  /** Executable only before he is aloft: staggered or swept off his feet. */
  finishable(): boolean {
    return this.alive() && !this.evasive() && !this.aloft() && (this.struck === 'stagger' || this.struck === 'down');
  }
  wounded(): boolean {
    return this.alive() && !this.evasive() && !this.aloft() && this.health.hp <= this.health.max * REWARD.streak.tier3FinishHpFrac;
  }
  debug(): SorcererDebug {
    return { act: this.act, actT: this.actT, struck: this.struck, lift: this.lift, awareness: this.aware, meter: this.meter, spell: this.spell, restLeft: this.restLeft, waiting: this.waiting, darting: this.dartUntil > (this.lastCtx?.time ?? 0), giving: this.gave !== null, warping: this.warp !== null, lastKnown: this.lastKnown };
  }

  /** The archers' turn budget reads him as a shooter: from the charge to `turnTail` after the cast. Reads only. */
  pressureFacts(): PressureFacts {
    const live = this.alive();
    return {
      shootingAt: live && this.act === 'charge' ? this.slotTo : null,
      coolingAt: live && this.act !== 'charge' && this.slotLeft > 0 ? this.slotTo : null,
      eligibleAt: live ? this.elig.eligibleAt : -Infinity,
      eligibleSince: this.elig.eligibleSince,
      waitsFor: this.elig.waitFor,
      admitAt: live ? this.elig.admitAt : -Infinity,
      fortBidAt: -Infinity,
      fortBid: null,
      fortGapAt: Infinity,
    };
  }

  // ---------------------------------------------------------------- sleep
  atRest(): boolean {
    if (this.admission === 'inert' || this.retired) return true;
    if (this.dead || !this.ground || this.route || this.fire.live()) return false;
    if (this.aware !== 'unaware' || this.meter > 0 || this.act !== 'none' || this.struck || this.warp || this.trail.length) return false;
    if (this.vel.x !== 0 || this.vel.y !== 0 || this.vel.z !== 0) return false;
    if ((this.way || this.perched) && (this.crossed || this.over > 0 || this.pos.y !== this.calmY())) return false;
    if (this.restLeft > 0 || this.slotLeft > 0 || this.flourish > 0 || this.shoutIn !== null || this.noiseAt) return false;
    return Math.abs(wrapAngle(this.yaw - this.wantYaw)) <= 1e-9;
  }
  canSleep(ctx?: SimContext): boolean {
    if (this.admission === 'inert' || this.retired) return true;
    if (!ctx || this.admission !== 'admitted' || !this.squad) return false;
    if (this.dead) return this.landed && this.corpseExpired() && !this.fire.live();
    if (!this.atRest() || bodyNearby(ctx, this)) return false;
    this.squad.observe(ctx);
    return this.squad.atRest(ctx.time);
  }

  // ---------------------------------------------------------------- lifecycle
  /** The one admission step, before he acts or is acted on: one living sorcerer per id; an old instance is stood down. */
  private admit(ctx: SimContext): boolean {
    if (this.admission !== 'pending') return this.admission === 'admitted' && !this.retired;
    if (this.retired) return false;
    const owner = ctx.actors.find((a): a is SorcererActor => a instanceof SorcererActor && a.id === this.id && !a.dead && !a.retired && a.admission !== 'inert');
    if (owner && owner !== this) {
      this.admission = 'inert';
      console.error(`[sorcerer] a second living sorcerer with id ${this.id}: it is inert (a spawn id must be unique)`);
      return false;
    }
    let reg = LIVE.get(ctx.physics);
    if (!reg) LIVE.set(ctx.physics, (reg = new Map()));
    const prev = reg.get(this.id);
    if (prev && prev !== this && !ctx.actors.includes(prev)) prev.retire(ctx);
    reg.set(this.id, this);
    this.admission = 'admitted';
    this.squad = squadFor(ctx.physics, this.groupId);
    this.squad.join(this);
    if (this.fightAt) {
      this.perched = this.post.y > ctx.physics.terrainHeight(this.post.x, this.post.z) + FLIGHT.low;
      if (!this.perched && distXZ(this.fightAt, this.post) < 1e-6) this.fightAt = null; // (he fights where he stands: as without it)
    }
    this.lift = SORCERER.calmAloft || this.perched ? SORCERER.height : 0;
    if (!this.perched) {
      const terr = ctx.physics.terrainHeight(this.post.x, this.post.z);
      if (this.post.y > terr + FLIGHT.low) {
        const top = ctx.physics.groundHeight(this.post.x, this.post.z, this.post.y + 0.5);
        if (top.y > terr + FLIGHT.low && !top.solid?.slideTop && !arriveOnCap(ctx.physics, this.post.x, top.y, this.post.z, R, H)) {
          this.deckY = top.y;
        }
      }
      this.post.y = this.floor(ctx, this.post.x, this.post.z);
      // (a post on a top nobody can stand on: he waits beside it. No physics moves him while he lives, so nothing else would take him off)
      if (arriveOnCap(ctx.physics, this.post.x, this.post.y, this.post.z, R, H)) {
        const off = nearestOffCap(ctx.physics, this.post, R, H);
        if (off) Object.assign(this.post, { x: off.x, y: this.floor(ctx, off.x, off.z), z: off.z });
      }
      this.pos.x = this.post.x;
      this.pos.z = this.post.z;
      this.pos.y = this.post.y + this.lift;
    }
    this.ground = new Ground(ctx.level, { ...(this.fightAt ?? this.post) });
    this.ground.deckY = this.deckY;
    this.ground.canopies = ctx.level.battles?.find((b) => b.groupId === this.groupId)?.canopies ?? [];
    const sb = ctx.level.battles?.find((b) => b.groupId === this.groupId);
    const acts = (sb as { acts?: { ground?: unknown[] }[] } | undefined)?.acts;
    this.seasonBattle = sb && acts?.length && (sb.ground?.length || acts.some((q) => q.ground?.length)) ? sb : null;
    this.movesOn = this.deckY !== null || Boolean(acts?.length);
    if (this.seasonBattle) {
      this.ground.crossesWater = (c, x, z) => this.inSeasonAct(c) && onActiveGround(c.physics, this.seasonBattle!, x, z, undefined, false);
      const ownAct = (this.seasonBattle as { acts?: { roams?: boolean; keepers?: readonly number[]; mains?: readonly number[]; members?: readonly number[]; caster?: number }[] }).acts?.find(
        (a) => a.keepers?.includes(this.id) || a.mains?.includes(this.id) || a.members?.includes(this.id) || a.caster === this.id,
      );
      this.ground.ofTheAct = (c, x, z) => Boolean(ownAct?.roams) && onActiveGround(c.physics, this.seasonBattle!, x, z, undefined, false);
    }
    this.fire.deckY = this.deckY;
    (this.fire as unknown as { balls: { deckY: number | null } }).balls.deckY = this.deckY;
    this.fire.shut = (at) => wrongSide(ctx.physics, this, at.x, at.z);
    this.fire.announced = (c, r, until) => [...this.tells.values()].some((q) => q.until > until && distXZ(nearestOn(q.a, q.b, c), c) <= q.r + r);
    if (ctx.level.battles) this.ground.edge = (x, z) => (!this.astray && this.offSeason(ctx, x, z)) || !this.astray && wrongSide(ctx.physics, this, x, z);
    if (this.fightAt) this.way = this.wayOver(ctx, this.fightAt);
    const now = () => this.lastCtx ?? ctx;
    this.unlisten = [
      ctx.events.on('playerDied', () => this.standDown(now())),
      ctx.events.on('playerRespawn', () => this.standDown(now())),
      ctx.events.on('fireZoneEnd', (e) => this.fire.onZoneEnd(e.id)),
      ctx.events.on('hit', (e) => void (e.attackerId === this.id && this.fire.onHit(now()))),
      ctx.events.on('enemyTelegraph', (e) => void (e.enemyId !== this.id && this.warnings.set(e.enemyId, now().time + e.duration))),
      ctx.events.on('groundTell', (e) => {
        const until = now().time + e.duration;
        if (e.kind === 'fireCage') this.cages.set(`${e.ownerId}:${e.tellId}`, until);
        if (e.ownerId === this.id) return;
        this.warnings.set(e.ownerId, Math.max(this.warnings.get(e.ownerId) ?? 0, now().time + (e.dangerStart ?? e.duration)));
        for (const [k, q] of this.tells) if (q.until <= now().time) this.tells.delete(k);
        // (a cage is not among them: while one stands or is warned there is no second, wherever it lies)
        if (e.kind === 'fireLine' || e.kind === 'fireRing' || e.kind === 'fireDisc' || e.kind === 'meteor') this.tells.set(`${e.ownerId}:${e.tellId ?? until}`, { a: { ...e.a }, b: { ...(e.b ?? e.a) }, r: (e.radius ?? 0) + (e.halfWidth ?? 0), until });
      }),
      ctx.events.on('groundTellCancel', (e) => {
        this.tells.delete(`${e.ownerId}:${e.tellId}`);
        this.cages.delete(`${e.ownerId}:${e.tellId}`);
      }),
      ctx.events.on('groundTellEnd', (e) => {
        this.tells.delete(`${e.ownerId}:${e.tellId}`);
        if (this.cages.delete(`${e.ownerId}:${e.tellId}`)) this.cageFell = now().time;
      }),
      ctx.events.on('dropStart', (e) => {
        if (e.ownerId === this.playerId) this.dive = { ...e.from };
      }),
      ctx.events.on('throw', (e) => {
        if (e.ownerId !== this.playerId || (e.kind ?? 'shuriken') !== 'shuriken') return;
        this.playerShots.add(e.projectileId);
      }),
      ctx.events.on('projectileImpact', (e) => {
        this.fire.onImpact(now(), e);
        if (this.playerShots.delete(e.projectileId) && !e.onEntity && dist3(e.pos, this.pos) <= STEALTH.noiseImpact) this.noiseAt = { ...e.pos };
      }),
    ];
    return true;
  }
  /** The game removes him (a group re-spawned on a resume): nothing of his stays behind. Safe twice. */
  retire(ctx: SimContext): void {
    if (this.retired) return;
    this.retired = true;
    const reg = LIVE.get(ctx.physics);
    if (reg?.get(this.id) === this) reg.delete(this.id);
    this.fire.clear(ctx);
    if (this.warp) cancelWarp(ctx, this.id, this.pos, 'retired');
    this.warp = null;
    for (const u of this.unlisten) u();
    this.unlisten = [];
    if (this.squad?.members.get(this.id) !== this) return;
    this.releaseClaims();
    this.squad.turn?.drop(this.id, ctx.time); // (his bolts are gone with him: nobody waits for them)
  }
  private releaseClaims(): void {
    this.slotTo = null;
    this.slotLeft = 0;
    this.releaseLanding();
    this.squad?.release(this.id);
  }
  private releaseLanding(): void {
    this.booked = null;
    if (!this.squad) return;
    this.squad.releaseInterval(`sorcerer:${this.id}`);
    this.squad.releaseInterval(`sorcerer:${this.id}:late`);
    shotBookFor(this.squad).cancel(this.id);
    this.squad.releaseThrow(this.id);
  }
  /** The player fell, or the run resumes: his fire goes out, he forgets and flies home (his own wounds stay). */
  private standDown(ctx: SimContext): void {
    if (!this.dead && !this.retired) {
      this.breakOff(ctx);
      this.prevPlayerPos = null;
      this.stay = null;
      this.forgetPath();
      this.shoutIn = null;
      this.noiseAt = null;
      if (this.aware !== 'unaware') this.becomeUnaware(ctx);
      else this.meter = 0;
    }
    this.fire.clear(ctx);
    this.playerShots.clear(); // (one that ends in the air is never heard of again)
  }

  // ---------------------------------------------------------------- awareness
  private setAwareness(ctx: SimContext, level: Awareness, reason: AlertReason): void {
    if (this.aware === level) return;
    this.aware = level;
    if (level !== 'alert') { this.stallClock.reset(); this.step2At = -Infinity; if (this.roomWarpPending) { this.roomWarpPending = false; this.squad?.turn?.end(this.id, ctx.time); this.squad?.releaseThrow(this.id); } }
    this.stateT = 0;
    this.arrived = false;
    this.planAt = 0;
    this.heading = null;
    this.dartUntil = -Infinity;
    this.endGive(ctx);
    ctx.events.emit('awareness', { enemyId: this.id, pos: { ...this.pos }, level, reason });
  }
  private watchCourse(vel: Vec3, dt: number): void {
    const was = this.lastKnownVel;
    const moving = Math.hypot(vel.x, vel.z) > 1 && Math.hypot(was.x, was.z) > 1 && dt > 0;
    const most = this.fire.cage && this.fire.cage.litAt !== null ? SORCERER.cage.turn : TURN_MAX;
    const turn = moving ? clamp(wrapAngle(yawOf(vel) - yawOf(was)) / dt, -most, most) : 0;
    this.seenTurn += (turn - this.seenTurn) * Math.min(1, dt / 0.25);
  }
  private forgetPath(): void {
    this.path.length = 0;
    this.going.x = this.going.z = 0;
  }
  private watchPath(p: Actor, now: number, dt: number): void {
    const k = Math.min(1, dt / SORCERER.cage.ease);
    this.going.x += (p.vel.x - this.going.x) * k;
    this.going.z += (p.vel.z - this.going.z) * k;
    const was = this.path.at(-1);
    const v = Math.hypot(p.vel.x, p.vel.z);
    const h = v > 0.5 ? yawOf(p.vel) : (was?.h ?? 0);
    this.path.push({ t: now, x: p.pos.x, z: p.pos.z, v, h: was ? was.h + wrapAngle(h - was.h) : h });
    while (this.path.length > 1 && this.path[1].t <= now - SORCERER.cage.patch.still + SAME) this.path.shift();
  }
  /** Has he kept running, for long enough and on a steady course (a straight one, or an even curve)? */
  private course(now: number): boolean {
    const S = SORCERER.cage.runs;
    const i = this.path.findIndex((q) => q.t > now - S.still + SAME) - 1; // (the last that is old enough)
    if (i < 0) return false;
    const [from, to] = [this.path[i], this.path[this.path.length - 1]];
    const turn = (to.h - from.h) / (to.t - from.t);
    return Math.abs(turn) <= S.turn && this.path.slice(i).every((q) => q.v > S.faster && Math.abs(q.h - from.h - turn * (q.t - from.t)) <= S.sway);
  }
  /** Has he kept to one patch of ground for long enough, moving on it? (Its middle is the middle of his extremes) */
  private patch(now: number): boolean {
    const W = SORCERER.cage.patch;
    if (!this.path.length || this.path[0].t > now - W.still + SAME) return false;
    const gone = this.path.reduce((n, q, i) => (i ? n + Math.hypot(q.x - this.path[i - 1].x, q.z - this.path[i - 1].z) : 0), 0);
    if (gone < W.goes) return false;
    const [xs, zs] = [this.path.map((q) => q.x), this.path.map((q) => q.z)];
    const [x, z] = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2];
    return this.path.every((q) => Math.hypot(q.x - x, q.z - z) <= W.within);
  }
  /** Is the player at `P` coming AT him? (He would run into the fire as it rises.) Right under him any course is. */
  private comesAt(P: Vec3): boolean {
    const v = this.lastKnownVel;
    const [speed, d] = [Math.hypot(v.x, v.z), distXZ(this.pos, P)];
    return speed > 1 && (d < 1.5 || v.x * (this.pos.x - P.x) + v.z * (this.pos.z - P.z) > Math.cos(SORCERER.cage.heads) * speed * d);
  }
  private know(at: Vec3, vel: Vec3 | null, time: number): void {
    if (time < this.lastKnownAt) return;
    this.lastKnown = { ...at };
    this.lastKnownVel = vel ? { x: vel.x, y: 0, z: vel.z } : { x: 0, y: 0, z: 0 };
    this.lastKnownAt = time;
  }
  private becomeSuspicious(ctx: SimContext, at: Vec3, reason: AlertReason): void {
    this.stim = { ...at };
    this.stateT = 0;
    this.arrived = false;
    this.wantYaw = yawToward(this.pos, at);
    if (this.aware === 'suspicious') return;
    this.pauseT = SORCERER_AI.suspiciousPause;
    this.setAwareness(ctx, 'suspicious', reason);
  }
  private becomeAlert(ctx: SimContext, reason: AlertReason, at: Vec3, vel: Vec3 | null = null): void {
    this.know(at, vel, ctx.time);
    this.meter = 1;
    this.sinceSeen = 0;
    if (this.aware === 'alert') return;
    this.alertReason = reason;
    if (Number.isNaN(this.stats.alertAt)) [this.stats.alertAt, this.stats.alertFrom] = [ctx.time, distXZ(this.pos, at)];
    this.flourish = this.struck ? 0 : SORCERER_AI.alertFlourish;
    if (this.restLeft < SORCERER.ready) this.rest(SORCERER.early && Number.isNaN(this.stats.chargeAt) ? 0 : SORCERER.ready);
    this.wantYaw = yawToward(this.pos, at);
    this.setAwareness(ctx, 'alert', reason);
    if (reason !== 'group') this.shoutIn ??= NINJA.shoutDelay;
  }
  private becomeUnaware(ctx: SimContext): void {
    this.meter = 0;
    this.stim = null;
    this.setBack = 0;
    this.stay = null;
    this.last = [];
    this.releaseClaims();
    this.setAwareness(ctx, 'unaware', this.alertReason);
  }
  notice(ctx: SimContext, at: Vec3, reason: AlertReason): void {
    if (this.dead || !this.admit(ctx)) return;
    if (reason === 'group' || reason === 'hit' || reason === 'boss') this.becomeAlert(ctx, reason, at);
    else if (this.aware === 'searching') {
      this.know(at, null, ctx.time);
      this.stateT = 0;
      this.arrived = false;
    } else if (this.aware !== 'alert') this.becomeSuspicious(ctx, at, reason);
  }
  private shout(ctx: SimContext): void {
    this.shoutIn = null;
    const at = this.lastKnown ?? this.pos;
    this.squad!.share(at, this.lastKnownAt, 0);
    for (const a of ctx.actors) {
      if (a === this || !a.alive() || !isEnemyActor(a) || a.groupId !== this.groupId || dist3(a.pos, this.pos) > NINJA.groupAlertRange) continue;
      if (a instanceof NinjaActor) a.relay(ctx, at, this.lastKnownAt);
      else a.notice(ctx, at, 'group');
    }
  }

  private perceive(ctx: SimContext): void {
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    this.seen = this.heard = false;
    this.playerId = p ? p.id : null;
    const drain = () => {
      this.sinceSeen += ctx.dt;
      if (this.aware !== 'alert') this.meter = Math.max(0, this.meter - NINJA.detectDrain * ctx.dt);
    };
    const lost = () => this.aware === 'alert' && this.sinceSeen >= NINJA.trackGrace + NINJA.loseSightTime && this.act !== 'charge';
    if (!p) {
      this.stay = null;
      drain();
      if (lost()) this.lose(ctx);
      return;
    }
    // a hazard put the player back somewhere else: he is lost, and nothing aimed at the old place is kept
    const n = (p as { hazardReturns?: number }).hazardReturns;
    const moved = n !== undefined ? this.prevReturns !== null && n !== this.prevReturns : !!this.prevPlayerPos && dist3(this.prevPlayerPos, p.pos) > SORCERER_AI.respawnJump;
    this.prevReturns = n ?? null;
    this.prevPlayerPos = { ...p.pos };
    if (moved) this.forgetPath();
    this.watchPath(p, ctx.time, ctx.dt);
    if (moved) {
      this.stay = null;
      this.breakOff(ctx);
      this.fire.dropCage(ctx);
      this.fire.cutBolts(ctx);
      if (this.aware === 'alert') this.lose(ctx);
    }
    const awake = this.aware === 'alert' || this.aware === 'searching';
    const s = canSee(ctx, this, p, { range: awake ? NINJA.visionRangeAlert : NINJA.visionRange, halfAngleDeg: NINJA.visionHalfAngleDeg, upDeg: NINJA.visionUpDeg, downDeg: awake ? 90 : NINJA.visionDownDeg, eyeHeight: NINJA.eyeHeight });
    if (!s.seen || this.aware !== 'alert') this.stay = null;
    else if (!this.stay || distXZ(this.stay.at, p.pos) > SORCERER.ringFor.within) this.stay = { at: { ...p.pos }, since: ctx.time };
    this.heard = canHear(this.pos, p) && !edgeBetween(ctx, this, p); // (canSee asks it by itself)
    if (s.seen) {
      this.seen = true;
      this.sinceSeen = 0;
      this.meter = Math.min(1, this.meter + detectionRate(s, p, NINJA) * ctx.dt);
      this.watchCourse(p.vel, ctx.dt);
      this.know(p.pos, p.vel, ctx.time);
      if (this.aware === 'alert') this.squad!.share(p.pos, ctx.time, 3);
    } else drain();
    if (this.aware === 'alert') {
      if (!s.seen && this.heard) this.know(p.pos, null, ctx.time);
      if (lost()) this.lose(ctx);
    } else if (this.aware === 'searching') {
      if (s.seen) this.becomeAlert(ctx, 'sight', p.pos, p.vel);
      else if (this.heard) {
        this.know(p.pos, null, ctx.time);
        this.stateT = 0;
        this.arrived = false;
      }
    } else if (this.meter >= 1) this.becomeAlert(ctx, 'sight', p.pos, p.vel);
    else if (s.seen && this.meter >= NINJA.suspiciousAt) this.becomeSuspicious(ctx, p.pos, 'sight');
    else if (this.heard) this.becomeSuspicious(ctx, p.pos, 'noise');
  }
  private lose(ctx: SimContext): void {
    this.meter = 0.5;
    this.setAwareness(ctx, 'searching', this.alertReason);
  }
  /** Where he believes the player is: seen or heard now, else the last sighting carried on for a moment. */
  private target(ctx: SimContext): Vec3 | null {
    const p = ctx.player;
    if (!p || !p.alive()) return null;
    if (this.seen || this.heard) return { ...p.pos };
    if (this.squad!.center && this.squad!.centerTime > this.lastKnownAt) return { ...this.squad!.center };
    if (!this.lastKnown) return null;
    const t = Math.min(ctx.time - this.lastKnownAt, NINJA.trackGrace);
    return { x: this.lastKnown.x + this.lastKnownVel.x * t, y: this.lastKnown.y, z: this.lastKnown.z + this.lastKnownVel.z * t };
  }

  // ---------------------------------------------------------------- hits
  receiveHit(hit: HitInfo, ctx: SimContext): HitResultEx {
    if (this.dead || !this.admit(ctx)) return NO_HIT;
    if (this.warp) return EVADED;
    if (hit.kind === 'drop' && ctx.time - this.diveStruckAt < 1) return EVADED; // (one dive strikes him once)
    const pl = ctx.player;
    const his = !!pl && hit.attackerId === pl.id;
    if (isStealthAttempt(ctx, this, hit) || this.evades(hit)) {
      this.evade(ctx, hit, his);
      return EVADED;
    }
    const midCastStar = this.evasive() && this.act !== 'none' && hit.kind === 'shuriken';
    if (midCastStar && SORCERER.warp.perCast > 0 && this.castHits >= SORCERER.warp.perCast) {
      this.learnFromHit(ctx, hit, his);
      return { applied: false, damage: 0, killed: false, deflected: true };
    }
    if (hit.kind === 'finisher') {
      const tier3 = (hit as { finisherTier3?: boolean }).finisherTier3 === true && this.wounded();
      if (his && pl.alive() && (this.finishable() || tier3)) {
        const r = this.health.damage(Math.max(hit.damage, this.health.hp));
        this.respect.took(r.damage);
        this.fire.cutBolts(ctx);
        this.finished = true;
        this.yaw = this.wantYaw = yawToward(this.pos, pl.pos);
        this.die(ctx, null);
        return { applied: true, damage: r.damage, killed: true, executed: true };
      }
      hit = { ...hit, kind: 'swipe', heavy: false };
    }
    const r = this.health.damage(hit.damage);
    const prevR = this.respect.state();
    this.respect.took(r.damage);
    const nextR = this.respect.step(inBerserk(ctx.player), this.aware === 'alert');
    if (his && r.damage > 0) {
      this.answers.push(ctx.time);
      if (midCastStar) this.castHits++;
    }
    if (r.killed) {
      this.die(ctx, hit);
      return { applied: true, damage: r.damage, killed: true };
    }
    if (his && prevR !== 'away' && nextR === 'away') {
      this.breakOff(ctx);
      this.evade(ctx, hit, his);
      return { applied: true, damage: r.damage, killed: false };
    }
    if (this.evasive() && this.act !== 'none') {
      // A SHURIKEN MID-CAST: it costs him health, and that is all. The spell goes on to its time
      this.learnFromHit(ctx, hit, his);
      return { applied: true, damage: r.damage, killed: false };
    }
    // struck: thrown along the blow; a heavy one or his own fire breaks the charge, any other sets it back (SORCERER.close)
    const breaks = !SORCERER.close || hit.heavy || hit.kind === 'fire';
    if (breaks) {
      if (this.act === 'charge') this.stats.broken++;
      this.breakOff(ctx);
      if (SORCERER.close) this.fromNothing(ctx);
      else this.restLeft = Math.max(this.restLeft, SORCERER.shaken);
    } else this.pushBack(ctx, hit.kind === 'shuriken' ? CLOSE.staff.shuriken : CLOSE.staff.light);
    if (this.aloft()) this.strike('reel', hit.heavy ? SORCERER.reelHard : SORCERER.reel, hit.heavy);
    else if (hit.kind === 'legSweep') this.strike('down', KNOCKDOWN.down + KNOCKDOWN.getUp, true);
    else if (hit.heavy) this.strike('stagger', NINJA.staggerTime, true);
    else if (!this.struck || this.struck === 'hurt') this.strike('hurt', NINJA.hurtTime, false);
    const k = hit.knockback;
    const l = Math.hypot(k.x, k.z);
    const surprised = his && this.aware !== 'alert';
    // (where he waits in the air, on his way across, and in his warning unless the blow broke it, nothing pushes him aside)
    if (l > 1e-3 && !this.onWay() && !this.hangs() && (breaks || this.act !== 'charge')) {
      this.vel.x = (k.x / l) * SORCERER.shove;
      this.vel.z = (k.z / l) * SORCERER.shove;
    }
    this.flourish = 0;
    this.endGive(ctx);
    this.learnFromHit(ctx, hit, his);
    // (struck from hiding, his FIRST charge begins late, once: the reward for coming unseen. No charge is broken by it: only a blow with
    // weight does that)
    if (surprised && SORCERER.close) this.rest(Math.max(this.restLeft, SORCERER.shaken));
    return { applied: true, damage: r.damage, killed: false, ...(this.struck !== 'hurt' ? { staggered: true } : {}) };
  }
  // ---- HE EVADES (SORCERER.warp)
  /** He watches for blows: he is alert, or in a cast. */
  private evasive(): boolean {
    return SORCERER.warp.on && SORCERER.close && (this.aware === 'alert' || this.act !== 'none');
  }
  /** Is he gone before this one lands? THE RULE, in one place: outside a cast before any of them, mid-cast before all but a shuriken. */
  private evades(hit: HitInfo): boolean {
    if (this.windowLeft > 0) return false;
    return this.evasive() && !(this.act !== 'none' && hit.kind === 'shuriken');
  }
  /** He vanishes before the blow lands. A spell he is charging goes on meanwhile, but never so far that he would release it sooner than the player can
   *  read his new place: WARP.afterCharge s after the first arrival in a cast, SORCERER_AI.warpLater after any later one. */
  private evade(ctx: SimContext, hit: HitInfo, his: boolean): void {
    if (his) this.answers.push(ctx.time); // (he was struck at, and may answer as if it had landed)
    this.learnFromHit(ctx, hit, his);
    const P = ctx.player?.alive() ? ctx.player.pos : this.lastKnown;
    // (on his way across there is no ground of his to arrive on: he is back where he was)
    const to = P && !this.onWay() ? this.warpSpot(ctx, P) : null;
    this.stats.warps++;
    this.vanish(ctx, to ?? this.pos);
  }
  /** He goes in smoke to `to`, before a blow or for room to throw in; a spell he is charging is told anew from there. */
  private vanish(ctx: SimContext, to: Vec3): void {
    this.struck = null;
    this.struckFor = 0;
    this.flourish = 0;
    this.endGive(ctx);
    this.heading = null;
    this.planAt = 0;
    this.dartUntil = -Infinity;
    this.vel = { x: 0, y: 0, z: 0 };
    if (!this.deckCastSpot || distXZ(to, this.deckCastSpot) >= 3.0 - 1e-6) { this.deckCastSpot = null; this.deckRelocFor = 0; }
    this.warp = beginWarp(ctx, this.id, this.pos, to);
    if (this.act !== 'charge') return; // (balls that have still to leave him wait until he is there)
    const fan = this.fanIn(); // (into a cage that stands; else the spell itself)
    const due = fan === null ? warningOf(this.spell) : this.actT + fan;
    const runs = this.actT + WARP.gone;
    this.warpTo = Math.min(runs, due - (this.castWarps++ === 0 ? WARP.afterCharge : SORCERER_AI.warpLater));
    if (runs - this.warpTo > SAME) {
      // (it comes later than was told: his mates hear of it, and a ring or a cage is marked anew, where it was, for the time that is now left)
      this.warpTo -= this.rebook(ctx, runs - this.warpTo);
      const warn = WARP.gone + due - this.warpTo;
      const ring = this.fire.ring;
      const cage = this.spell === 'cage' ? this.fire.cage : null;
      if (ring && ring.litAt === null) {
        this.fire.dropRing(ctx);
        this.fire.warnRing(ctx, ring.centre, warn);
      }
      if (cage && cage.litAt === null) {
        this.fire.dropCage(ctx);
        this.fire.warnCage(ctx, cage.centre, warn);
        this.fire.cage!.lies = cage.lies;
      }
    }
    this.actT = Math.min(this.actT, this.warpTo);
  }
  /** Where he comes out: 4 to 10 m from here, in the player's picture. If there is no such place (the player looks away, or he is shut in), one round
   *  the player; if there is none either, null. */
  /** Step 2 (Lead 831a196f + e4e2cff6, garden acts only): clear-line spot on active ground nearest the middle of the player's picture (smallest camera turn). */
  private warpSpotNearView(ctx: SimContext, P: Vec3, least: number): Vec3 | null {
    const G = this.ground!;
    const camYaw = ctx.input.cameraYaw;
    const chestP = { x: P.x, y: P.y + 1.1, z: P.z };
    let best: { pos: Vec3; ang: number } | null = null;
    let physQ = 0;
    for (const r of [Math.max(least, SORCERER.fan.near), Math.max(least, 6.5), Math.max(least, 12.5)]) {
      for (let i = 0; i < 16; i++) {
        const a = (i * Math.PI * 2) / 16;
        const x = P.x + Math.cos(a) * r, z = P.z + Math.sin(a) * r;
        if (this.offSeason(ctx, x, z)) continue;
        physQ++;
        const fy = G.at(ctx, x, z);
        if (fy === null || G.bank(ctx, x, z)) continue;
        const y = fy + SORCERER.height;
        if (G.inCanopy(x, y, z)) continue;
        const cand = { x, y, z };
        physQ++;
        if (ctx.physics.querySolids(bodyBox({ pos: cand, radius: R, height: H })).length > 0) continue;
        physQ++;
        if (!ctx.physics.lineOfSight({ x, y: y + PALM, z }, chestP)) continue;
        const ang = Math.abs(wrapAngle(yawToward(P, cand) - camYaw));
        if (!best || ang < best.ang) best = { pos: cand, ang };
      }
      if (best) break;
    }
    if (physQ > this.stats.step2PhysQMax) this.stats.step2PhysQMax = physQ;
    return best ? best.pos : null;
  }
  private warpSpot(ctx: SimContext, P: Vec3, minFromPlayer?: number): Vec3 | null {
    const G = this.ground!;
    const was = { afoot: G.afoot, homeward: G.homeward, head: G.head };
    Object.assign(G, { afoot: false, homeward: false, head: null }); // (asked of the open air at his height, whatever he does now)
    const o: WarpSpotOpts = {
      pos: this.pos,
      player: P,
      height: SORCERER.height,
      ground: G,
      floor: (c, x, z) => { const fy = this.floor(c, x, z); return this.deckY !== null ? Math.min(fy, this.ceilingAt(c, x, z, fy) - SORCERER.height) : fy + this.raiseOver(fy); },
      // (he arrives at his full height, and in a warning he keeps it; else he sinks to where the player reaches him, and must see him from there)
      sees: (c, x, z, p) => this.sees(c, x, z, p, this.act === 'charge' ? 0 : undefined),
      rng: this.rng,
      // (never to the other side of a gate or a seal; and one who waits up on a roof goes home by the way he came: never past a wall he could not fly back round)
      inside: (x, z) => !G.parted(this.pos, { x, z }) && !G.inCanopy(x, this.floor(ctx, x, z) + this.raiseOver(this.floor(ctx, x, z)) + SORCERER.height, z) && (this.deckY === null || G.at(ctx, x, z) !== null) && (!(this.way || this.perched) || G.open(ctx, this.pos, { x, y: 0, z })) && (this.deckY === null || this.seenByCamera(ctx, { x, y: Math.min(this.floor(ctx, x, z) + SORCERER.height, this.ceilingAt(ctx, x, z, this.floor(ctx, x, z)) - H), z })),
      // (mid-cast he comes out where he can throw from)
      ...(Math.max(minFromPlayer ?? 0, this.respect.state() === 'away' ? BERSERK_RESPECT.keep : this.act !== 'none' ? SORCERER.keepMin : 0) > 0 ? { minFromPlayer: Math.max(minFromPlayer ?? 0, this.respect.state() === 'away' ? BERSERK_RESPECT.keep : this.act !== 'none' ? SORCERER.keepMin : 0) } : {}),
    };
    const to = pickWarpSpot(ctx, o) ?? pickWarpSpot(ctx, { ...o, hider: true });
    Object.assign(G, was);
    return to;
  }
  /** One step of a warp. True: he is whole again and free to act in this very step. */
  private stepEvade(ctx: SimContext): boolean {
    const s = this.warp!;
    const there = s.appeared;
    if (this.throwing) this.throwing.next = Math.max(0, this.throwing.next - ctx.dt); // (the next ball waits until he is there, but no longer than that)
    if (this.act === 'cast' && !this.throwing) this.stepCast(ctx); // (the spell has left him: only the pose runs out)
    else if (this.act === 'charge') this.chargeOn(ctx);
    const done = stepWarp(ctx, this.id, s, (to) => this.arrive(ctx, s.from, to));
    if (!there && s.appeared && this.act === 'charge') this.warnFromHere(ctx, WARP.gone - s.t);
    this.presence = warpPresence(s);
    if (!done) return false;
    this.warp = null;
    this.presence = 1;
    this.struck = null;
    this.struckFor = 0;
    if (this.act === 'charge') {
      this.actT = this.warpTo; // (from the next step on it runs as ever)
      return false;
    }
    // THE WARP NEVER COSTS HIM AN ATTACK: his next charge begins at once
    this.rest(0);
    this.setBack = 0;
    this.dashEnd = -Infinity;
    return this.act === 'none';
  }
  /** While he is gone his spell goes on, and a cage goes along with the player. */
  private chargeOn(ctx: SimContext): void {
    if (!this.throwing) this.pose = Math.max(0, this.pose - ctx.dt);
    this.actT = Math.min(this.actT + ctx.dt, this.warpTo);
    const P = this.target(ctx);
    if (P) this.takeAlong(ctx, P); // (the cast may end here: the bolts in its place cannot be seen)
  }
  private arrive(ctx: SimContext, from: Vec3, to: Vec3): void {
    if (distXZ(from, to) < SAME) return;
    const tracks = this.aware !== 'unaware' && !this.route;
    if (tracks) this.crumb();
    this.pos = { ...to };
    this.vel = { x: 0, y: 0, z: 0 };
    this.lift = SORCERER.height;
    this.raised = this.dip = this.under = this.nearFor = 0;
    if (tracks) this.crumb();
    const P = this.target(ctx) ?? this.lastKnown;
    if (P) this.yaw = this.wantYaw = yawToward(this.pos, P);
  }
  /** His warning, told anew from the place where he comes out, `back` s before he is whole again. */
  private warnFromHere(ctx: SimContext, back: number): void {
    const fan = this.fanIn();
    const left = back + (fan === null ? warningOf(this.spell) : this.actT + fan) - this.warpTo;
    if (fan === null) this.warnAgain(ctx, left);
    else if (left <= SORCERER.charge) this.tellFan(ctx, left);
  }
  /** THE PLAYER'S BERSERK: he hovers back, slower than the player runs, keeps him in sight and begins nothing. */
  private holdBack(ctx: SimContext, P: Vec3): void {
    this.waiting = 'berserk';
    this.endGive(ctx);
    this.dartUntil = -Infinity;
    const d = distXZ(this.pos, P);
    if (this.stepWindow(ctx)) return;
    if (this.movesOn && this.stepDeckReloc(ctx, P)) return;
    if (this.deckY !== null) {
      if (!this.deckAnchor || distXZ(this.pos, this.deckAnchor) > 0.6) { this.deckAnchor = { ...this.pos }; this.deckStillFor = 0; }
      else this.deckStillFor += ctx.dt;
      if (ctx.time < this.deckCruiseUntil && this.deckGlide(ctx, P)) return;
    }
    if (d < BERSERK_RESPECT.keep || d > CLOSE.keepMax || !this.sees(ctx, this.pos.x, this.pos.z, P) || this.ground!.bank(ctx, this.pos.x, this.pos.z)) this.takeWay(ctx, P, d, BERSERK_RESPECT.giveGround, BERSERK_RESPECT.keep);
    else this.go(null, 0);
    if (this.deckY !== null && (!this.heading || this.deckStillFor >= 0.65 - 1e-6)) this.deckGlide(ctx, P);
  }

  /** His charge is broken: he begins from nothing, and his dash out is free, if the player is still near him when he has caught himself. */
  private fromNothing(ctx: SimContext): void {
    this.rest(this.restTime());
    this.setBack = 0;
    this.dartAt = Math.min(this.dartAt, ctx.time);
  }
  /** A light blow or a shuriken: the charge goes back, never by more than CLOSE.staff.most in all. */
  private pushBack(ctx: SimContext, by: number): void {
    const left = CLOSE.staff.most - this.setBack;
    if (this.act !== 'charge') {
      const back = Math.min(by, left, this.restFrom - this.restLeft);
      this.setBack += back;
      this.restLeft += back;
      return;
    }
    // (his spell still waits for a mate's blow, after the last one that set it back: its time was told anew, and it does not come a moment sooner)
    if (this.actT <= 0) return;
    const ring = this.fire.ring;
    const cage = this.spell === 'cage' ? this.fire.cage : null; // (one that still burns after a broken cast is no part of this spell)
    if (cage && cage.litAt !== null) return; // (it stands: its fans leave him at their time)
    if (ring || cage) {
      // (a ring or a cage is warned anew for its full time, or its time is not touched at all: none burns on less)
      if (this.actT > left) return;
      this.setBack += this.actT;
      this.fire.dropRing(ctx);
      if (cage) this.fire.dropCage(ctx);
      this.actT = -this.rebook(ctx, this.actT);
      const warn = warningOf(this.spell) - this.actT;
      if (ring) this.fire.warnRing(ctx, ring.centre, warn);
      if (cage) {
        // (its middle is again along with him; where it cannot stand there, it is warned where it was, if that still holds him)
        const P = this.target(ctx);
        const along = P && this.seen ? this.fire.cageAt(ctx, P, this.going, this.seenTurn) : cage.centre;
        const to = this.fire.cageStands(ctx, along, warn) ? along : P && this.holds(cage, P) && this.fire.cageStands(ctx, cage.centre, warn) ? cage.centre : null;
        if (!to) return this.toBolts(ctx, true);
        this.fire.warnCage(ctx, to, warn);
      }
      this.warnAgain(ctx);
      return;
    }
    const back = Math.min(by, left, this.actT);
    if (back <= 0) return;
    this.setBack += back;
    this.actT -= back + this.rebook(ctx, back);
    this.warnAgain(ctx);
  }
  /** His spell comes `by` s later: the time booked for it with his mates goes along (they struck at the moment his ring closed). If one of them
   *  has a blow promised for then, his waits for it: returns by how much more (s). */
  private rebook(ctx: SimContext, by: number): number {
    const b = this.booked;
    const sq = this.squad;
    if (!b || !sq) return 0;
    const free = (x: number): boolean => {
      for (let t = b.from + by + x; t < b.to + by + x + 0.1; t += 0.1) if (!sq.canSlash(this.id, Math.min(t, b.to + by + x), ctx.time)) return false;
      return true;
    };
    let more = 0;
    while (more < SORCERER_AI.waits && !free(more)) more += 0.1;
    if (!free(more)) more = 0;
    this.book(ctx, { from: b.from + by + more, to: b.to + by + more });
    return more;
  }
  /** His spell lands from … to: told to his mates, in the shot book and among their blows. */
  private book(ctx: SimContext, win: { from: number; to: number }): void {
    this.booked = { ...win };
    shotBookFor(this.squad!).reserve(this.id, win.from, win.to);
    this.squad!.reserveInterval(`sorcerer:${this.id}`, this.id, win.from, win.to, ctx.time);
  }
  /** The warning lasts until the spell leaves him, set back or not: told anew with what is left of it (its sign went out up to 1.2 s early, and
   *  who rolled at it rolled too soon). */
  private warnAgain(ctx: SimContext, left = warningOf(this.spell) - this.actT): void {
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: 'fire', duration: left });
  }
  private rest(s: number): void {
    this.restLeft = this.restFrom = s;
  }
  private strike(how: Struck, seconds: number, hard: boolean): void {
    this.struck = how;
    this.struckT = 0;
    this.struckFor = seconds;
    this.hard = hard;
  }
  /** A surviving hit alerts him: to the player if he can be seen from up there, else to a point back along the blow. */
  private learnFromHit(ctx: SimContext, hit: HitInfo, his: boolean): void {
    const p = ctx.player;
    if (his && p && !isPhased(p) && !edgeBetween(ctx, this, p) && distXZ(p.pos, this.pos) <= NINJA.visionRangeAlert && ctx.physics.lineOfSight(chestOf(this), chestOf(p))) return this.becomeAlert(ctx, 'hit', p.pos);
    const k = hit.knockback;
    const l = Math.hypot(k.x, k.z) || 1;
    const x = this.pos.x - (k.x / l) * SORCERER_AI.hitTraceBack;
    const z = this.pos.z - (k.z / l) * SORCERER_AI.hitTraceBack;
    this.becomeAlert(ctx, 'hit', { x, y: ctx.physics.terrainHeight(x, z), z });
  }
  private die(ctx: SimContext, hit: HitInfo | null): void {
    this.dead = true;
    this.stats.diedAt = ctx.time;
    this.fire.dropRing(ctx); // (bolts already thrown fly on, as an archer's arrow does; ground already burning burns out)
    this.fire.dropCage(ctx); // (… but the cage goes out with him, on this very step)
    this.act = 'none';
    this.pose = 0;
    this.struck = null;
    this.spell = null;
    this.throwing = null;
    this.shoutIn = null;
    this.releaseClaims();
    // he falls out of the sky, carried a little along the blow
    const k = hit?.knockback ?? { x: 0, y: 0, z: 0 };
    const l = Math.hypot(k.x, k.z);
    this.vel = { x: l > 1e-3 ? (k.x / l) * 2 : 0, y: this.aloft() ? 1 : 0, z: l > 1e-3 ? (k.z / l) * 2 : 0 };
    this.updateAnim(0);
  }
  /** Stop a cast that has not left him, or not all of it: its warnings are taken back, balls he still holds stay with him, and the wait before the next
   *  begins again. */
  private breakOff(ctx: SimContext): void {
    if (this.act === 'cast' && this.throwing) this.endThrow(true);
    if (this.act !== 'charge') return;
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: 'fire', duration: 0 });
    this.fire.dropRing(ctx);
    if (this.spell === 'cage') this.fire.breakCage(ctx); // (one that stands burns on, without his fans)
    this.releaseLanding();
    this.act = 'none';
    this.actT = this.pose = 0;
    this.throwing = null;
    this.setBack = 0; // (the next charge is a new one)
    this.spell = null;
    this.slotTo = null;
    this.rest(this.restTime());
  }
  private restTime(): number {
    return SORCERER.rest * Math.max(1, this.variance.cooldown);
  }
  /** The player's dive passing through his body strikes him there (the kit itself only strikes where the dive lands). */
  private strikeByDive(ctx: SimContext): void {
    const p = ctx.player;
    if (!this.dive || !p) return;
    if (p.view().anim !== 'dropAttack') {
      if (p.view().grounded) this.dive = null;
      return;
    }
    if (distXZ(p.pos, this.pos) > DROP.directRadius || p.pos.y > this.pos.y + H + 0.2 || p.pos.y < this.pos.y - 0.4) return;
    const n = dropNumbers(this.dive.y - p.pos.y);
    this.dive = null;
    const at = ctx.time;
    deliverHit(ctx, this, makeHit(p, this, { kind: DROP_HIT_KIND, damage: n.directDamage, knockback: 0, heavy: true, poiseDamage: n.directPoise, from: { ...p.pos } }));
    this.diveStruckAt = at;
  }

  // ---------------------------------------------------------------- update
  update(ctx: SimContext): void {
    if (!this.admit(ctx)) return;
    this.astray = this.deckY !== null && this.ground!.at(ctx, this.pos.x, this.pos.z) === null;
    if (!ctx.level.battles) return this.step(ctx);
    this.stepBattle(ctx);
    this.step(ctx);
    this.settleTurn(ctx);
  }
  // ---- a heart battle (shared/battle.ts, shared/turn.ts). He flies: he takes no place among those who press the player on foot.
  private stepBattle(ctx: SimContext): void {
    if (wrongSide(ctx.physics, this, this.pos.x, this.pos.z)) this.astray = true;
    this.ground!.held = heldGround(ctx.physics, this) !== null;
    this.keeps = this.alive() && standsBy(ctx.physics, this);
    // (the blow that woke him was turned by the shared code, `receiveHit` never saw it)
    const blow = struckStandingBy(ctx.physics, this.id);
    if (blow === null || blow === this.wokenAt) return;
    this.wokenAt = blow;
    if (this.alive() && ctx.player?.alive()) this.becomeAlert(ctx, 'hit', ctx.player.pos);
  }
  /** THE ONE PLACE WHERE HIS TURN ENDS, whatever ended the spell (it was broken off, he died in its warning, it has come down): he charges no more
   *  and no fire of his is still in the air, a dead one's bolts included. What burns on the ground afterwards holds nobody up. */
  private settleTurn(ctx: SimContext): void {
    const t = this.squad?.turn;
    const stillIn = this.movesOn && this.deckY === null ? this.fire.canStillHit(ctx.player?.pos ?? null) : this.fire.inAir();
    if (t && !this.roomWarpPending && (t.current() === this.id || (this.movesOn && this.deckY === null && t.holds(this.id))) && this.act !== 'charge' && !this.throwing && !stillIn) t.end(this.id, ctx.time);
  }

  /** His battle has no ground and falls asleep (enemies/battle.ts): an open warning, the staff's and the ring's on the ground, is over at once, and the turn
   *  free. Bolts in the air and a ring that is closing still land, their flames stand until then, and the turn is his to the last of them. A cage that
   *  stands goes out: it would hold the player for seconds in a fight that is over. */
  callOff(ctx: SimContext): void {
    this.breakOff(ctx);
    this.fire.dropCage(ctx);
    this.settleTurn(ctx);
  }
  private step(ctx: SimContext): void {
    this.lastCtx = ctx;
    const dt = ctx.dt;
    this.squad!.join(this);
    this.health.tick(dt);
    this.fire.update(ctx);
    this.wish = { x: 0, z: 0 };
    if (!this.dead) {
      this.strikeByDive(ctx);
      if (!this.dead) this.perceive(ctx);
      const was = this.respect.state();
      const is = this.respect.step(inBerserk(ctx.player), this.aware === 'alert');
      if (is === 'none' && was !== 'none') this.holdUntil = ctx.time + SORCERER_AI.afterBerserk;
      if (is === 'away' && was !== 'away') this.breakOff(ctx); // (nothing more leaves him; what is in the air still comes down)
    }
    if (this.dead) {
      this.fall(ctx);
      this.updateAnim(dt);
      return;
    }
    this.others = ctx.actors.filter((a): a is SorcererActor => a !== this && a instanceof SorcererActor && distXZ(a.pos, this.pos) < 2 * SORCERER.leash + SORCERER.apart);
    this.flourish = Math.max(0, this.flourish - dt);
    if (this.windowLeft > 0) {
      this.windowTotal += dt;
      const baseY = this.windowSpot ? this.windowSpot.y : this.floor(ctx, this.pos.x, this.pos.z);
      const atSpot = !this.windowSpot || distXZ(this.pos, this.windowSpot) <= 1.0;
      const reached = atSpot && this.pos.y - baseY <= 0.85;
      if (reached) this.windowReached = true;
      if (!this.windowReached && this.windowSpot) {
        const dSpot = distXZ(this.pos, this.windowSpot);
        if (dSpot < this.windowBestDist - 0.15) { this.windowBestDist = dSpot; this.windowStallFor = 0; }
        else if (dSpot > 1.0 && Math.hypot(this.vel.x, this.vel.z) < 0.6) { this.windowStallFor += dt; }
        if (this.windowStallFor >= 0.5 - 1e-6 || this.windowTotal >= 2.0 - 1e-6) this.windowLeft = 0;
      }
      if (this.windowLeft > 0) {
        if (!reached && this.windowTotal >= 4.0 && !this.windowCapped) { this.windowCapped = true; this.stats.windowCapUses++; }
        if (reached || this.windowTotal >= 4.0) this.windowLeft = Math.max(0, this.windowLeft - dt);
        if (this.windowHpStart - this.health.hp >= this.health.max / 3 - 1e-6) this.windowLeft = 0;
      }
      if (this.windowLeft <= 0) { this.deckCastSpot = { ...this.pos }; this.windowSpot = null; this.windowTotal = 0; this.deckRelocFor = 0; }
    }
    this.stateT += dt;
    this.restLeft = Math.max(0, this.restLeft - dt);
    if (this.act !== 'charge' && this.slotLeft > 0 && (this.slotLeft -= dt) <= 0) this.slotTo = null;
    if (this.noiseAt) {
      if ((this.aware === 'unaware' || this.aware === 'suspicious') && !edgeBetween(ctx, this, ctx.player)) this.becomeSuspicious(ctx, this.noiseAt, 'noise');
      this.noiseAt = null;
    }
    if (this.shoutIn !== null && (this.shoutIn -= dt) <= 0) this.shout(ctx);
    if (this.struck && (this.struckT += dt) >= this.struckFor - 1e-9) this.struck = null;
    if (this.warp && !this.stepEvade(ctx)) {
      this.updateAnim(dt);
      return;
    }
    if (SORCERER.close && !this.keeps) this.stepClose(ctx);
    if (this.act !== 'none') this.stepCast(ctx);
    if (this.fightAt) this.watchFooting(ctx);
    if (this.onWay()) {
      this.glide(ctx);
      this.updateAnim(dt);
      return;
    }
    if (!this.struck && (this.act === 'charge' || this.throwing)) {
      // in the warning, and while his fireballs leave him, he hangs still, unless the player comes on: then he backs off (or makes a dash for room)
      const P = this.target(ctx);
      if (this.windowLeft <= 0 && P && (ctx.time < this.dartUntil || distXZ(this.pos, P) < (SORCERER.close ? SORCERER.keepMin : SORCERER.keepMin) || (SORCERER.close && this.ground!.bank(ctx, this.pos.x, this.pos.z)))) this.keepAway(ctx, P);
    } else if (!this.struck) {
      if (!this.astray) this.astrayStuckFor = 0;
      if (this.windowLeft <= 0 && this.astray && this.aware !== 'unaware') {
        if (this.deckY !== null) this.returnToDeck(ctx);
        else this.flyTo(ctx, this.fightAt ?? this.post, SORCERER.fly, 0.5);
      }
      else if (this.aware === 'unaware') this.idle(ctx);
      else if (this.aware === 'alert' || (this.deckY !== null && this.aware === 'searching' && !!ctx.player?.alive() && ctx.player.pos.y >= this.deckY - 3.0)) { this.aware = 'alert'; this.fight(ctx); }
      else this.investigate(ctx, this.aware === 'searching');
    }
    this.fly(ctx);
    this.stepSafetyNet(ctx);
    this.updateAnim(dt);
  }
  /** Outermost safety net (Captain 0b119d4b): no state (astray, waiting, act, ring aftermath) can stop or reset it. */
  private stepSafetyNet(ctx: SimContext): void {
    if (this.deckY === null) return;
    const p = ctx.player;
    const casts = this.stats.casts.fan + this.stats.casts.ring;
    const onFloor = this.deckY === null || (!!p && p.pos.y >= this.deckY - 3.0);
    const active = this.alive() && this.aware === 'alert' && !this.keeps && !this.warp && !this.way && this.respect.state() === 'none' && !!p?.alive() && onFloor && !edgeBetween(ctx, this, p);
    const mateWait = this.waiting === 'turn' || this.waiting === 'busy' || this.waiting === 'token' || this.waiting === 'slot';
    if (!p || !active || casts !== this.safetyLastCasts || this.act === 'charge' || this.throwing || mateWait) {
      this.safetyLastCasts = casts;
      this.safetyAnchor = { ...this.pos };
      this.safetyFor = 0;
      if (!this.warp) this.safetyCastFor = 0;
      return;
    }
    this.safetyCastFor += ctx.dt;
    if (this.fire.inAir() || !this.safetyAnchor || distXZ(this.pos, this.safetyAnchor) > 1.0) {
      this.safetyAnchor = { ...this.pos };
      this.safetyFor = 0;
    } else {
      this.safetyFor += ctx.dt;
    }
    const stillTrip = this.safetyFor >= 4.0 - 1e-6;
    const castTrip = this.safetyCastFor >= 8.0 - 1e-6;
    if (!stillTrip && !castTrip) return;
    this.safetyFor = 0;
    this.safetyCastFor = 0;
    this.safetyAnchor = { ...this.pos };
    if (this.act === 'cast') this.endThrow(false);
    this.astray = false;
    this.dartUntil = -Infinity;
    this.deckCruiseUntil = -Infinity;
    const to = this.warpSpot(ctx, p.pos, SORCERER.fan.near) ?? this.warpSpot(ctx, p.pos, 4) ?? (this.deckY !== null ? this.deckWarpFallback(ctx, p.pos) : null);
    if (to) {
      if (stillTrip) this.stats.safetyWarps++;
      else this.stats.safetyCastWarps++;
      this.vanish(ctx, to);
    }
  }

  // ---------------------------------------------------------------- his casts
  private dartFor(ctx: SimContext, dir: { x: number; z: number }, len: number): void {
    const D = SORCERER.close ? CLOSE.leave : SORCERER.dart;
    this.endGive(ctx);
    this.dartUntil = ctx.time + len / D.speed;
    this.dartAt = this.dartUntil + D.every;
    this.dashEnd = this.dartUntil;
    this.vel.x = dir.x * D.speed;
    this.vel.z = dir.z * D.speed;
    this.go(dir, D.speed);
  }
  private stepCast(ctx: SimContext): void {
    this.actT += ctx.dt;
    this.stepThrow(ctx);
    if (this.act === 'cast') {
      if (!this.throwing && this.actT >= this.poseFor - 1e-9) {
        this.act = 'none';
        this.spell = null;
        this.squad!.releaseThrow(this.id);
        if (this.movesOn && this.deckY === null && this.deckCastSpot) this.startWindow(ctx);
      }
      return;
    }
    if (this.throwing || this.act !== 'charge') return;
    this.pose = Math.max(0, this.pose - ctx.dt);
    // (the ring's place is fixed; the cage goes along with him for the first part of its warning; a fan follows him until it leaves, also one into a cage)
    const P = this.target(ctx);
    if (P) this.takeAlong(ctx, P);
    if (this.act !== 'charge') return;
    const cage = this.spell === 'cage' ? this.fire.cage : null;
    if (P && (this.spell === 'bolts' || this.spell === 'fan' || (cage && cage.litAt !== null))) this.castAt = P;
    if (this.castAt) this.wantYaw = yawToward(this.pos, this.castAt);
    if (this.actT < warningOf(this.spell) - 1e-9) return;
    if (!cage) return this.release(ctx);
    if (cage.litAt === null) return this.rise(ctx);
    const left = this.fanIn()!;
    // (the second fan has a warning of its own, as long as any spell's)
    if (!this.told && left <= SORCERER.charge + 1e-9) this.tellFan(ctx, left);
    if (left <= 1e-9) this.release(ctx);
  }
  /** s until the next fan into the cage that stands leaves him; null: he is not at that. */
  private fanIn(): number | null {
    const c = this.act === 'charge' && this.spell === 'cage' ? this.fire.cage : null;
    if (!c || c.litAt === null) return null;
    const F = SORCERER.cage.fans;
    return SORCERER.charge + F.first + (F.most - c.fans) * F.every - this.actT;
  }
  private tellFan(ctx: SimContext, left: number): void {
    this.told = true;
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: 'fire', duration: left });
  }
  /** Is a player at `P` inside this cage, or at its rim? */
  private holds(cage: Cage, P: Vec3): boolean {
    return distXZ(cage.centre, P) <= SORCERER.cage.radius + CAGE_HALF;
  }
  /** THE CAGE GOES ALONG WITH HIM until SORCERER.cage.lies s before it rises. At the first place where it could not stand it stops for good, if where it
   *  is still holds him; else it is taken back and the bolts come. (Out of his sight he cannot lead it on: it stays) */
  private takeAlong(ctx: SimContext, P: Vec3): void {
    const cage = this.spell === 'cage' ? this.fire.cage : null;
    const left = SORCERER.charge - this.actT;
    if (!cage || cage.litAt !== null || cage.lies || !this.seen) return;
    if (left <= SORCERER.cage.lies - SAME) {
      cage.lies = true;
      return;
    }
    const to = this.fire.cageAt(ctx, P, this.going, this.seenTurn);
    if (this.fire.cageStands(ctx, to, left)) {
      this.fire.moveCage(ctx, to);
      this.castAt = { ...to };
    } else if (this.holds(cage, P)) cage.lies = true;
    else this.toBolts(ctx);
  }
  /** His cage rises; its fans leave him SORCERER.cage.fans after that, in the same cast. If it may not stand there any more, the bolts come now. */
  private rise(ctx: SimContext): void {
    if (this.fire.lightCage(ctx)) {
      this.booked = null; // (nothing moves it from here on)
      this.stats.cages++;
      return this.tellFan(ctx, this.fanIn()!);
    }
    this.toBolts(ctx);
    if (this.act === 'charge') this.release(ctx);
  }
  /** A cage that cannot stand is taken back, and the bolts come instead at the end of the same warning, if the player sees him; else the cast is off.
   *  `anew`: that warning has been set back, and is told again. */
  private toBolts(ctx: SimContext, anew = false): void {
    this.fire.dropCage(ctx);
    const P = this.target(ctx);
    if (!P || !wholeOnScreen(ctx, this.pos)) {
      this.stats.calledOff++;
      return this.breakOff(ctx);
    }
    this.asBolts();
    this.castAt = P;
    const lands = ctx.time + Math.max(0, SORCERER.charge - this.actT) + this.fire.flightTo(this.pos, P);
    this.book(ctx, { from: lands - LANDS, to: lands + throwsFor(SORCERER.fan.threes) + LANDS });
    if (anew) this.warnAgain(ctx);
  }
  /** The spell he has begun becomes the bolts. */
  private asBolts(): void {
    this.spell = 'bolts';
    this.last = [...this.last.slice(0, -1), 'bolts'];
  }
  /** THE WARNING IS OVER: the ring lights, or the first fireball leaves him (`stepThrow` sends the others after it), once there is room for it. */
  private release(ctx: SimContext): void {
    const p = ctx.player;
    // (he has run in under a roof since the warning began: nothing would come through it)
    if (this.spell === 'fan' && p?.alive() && roofOver(ctx, p.pos)) this.asBolts();
    const spell = this.spell;
    if (spell === 'ring' && this.fire.ring) {
      this.booked = null; // (it leaves him: from here on nothing moves it)
      this.fire.light(ctx);
      this.stats.casts.ring++;
      if (this.fire.ring && !terrainUnder(ctx.physics, this.fire.ring.centre)) this.stats.floorRings++;
      this.ringStreak++;
      if (this.ringStreak > this.stats.ringsRunning) this.stats.ringsRunning = this.ringStreak;
      return this.pass(SORCERER.release, 0);
    }
    if (spell === 'ring' || !p || !p.alive() || this.sinceSeen > NINJA.trackGrace || !this.castAt) {
      this.stats.calledOff++; // the player is out of his sight: nothing leaves his hand
      return this.breakOff(ctx);
    }
    if (spell === 'fan') return this.releaseRain(ctx, p);
    if (!this.hasRoom(ctx, this.castAt)) return;
    this.booked = null;
    const cage = spell === 'cage' ? this.fire.cage : null;
    // (into a ring of fire that holds him never the nine, whichever cast it stands from)
    const stands = this.fire.cage;
    const threes = cage || (stands && stands.litAt !== null && this.holds(stands, p.pos)) ? SORCERER.fan.caged : SORCERER.fan.threes;
    const takes = throwsFor(threes);
    const more = cage !== null && --cage.fans > 0;
    const storm = newStorm();
    this.throwing = { left: threes * SORCERER.fan.balls, thrown: 0, next: 0, three: newVolley(storm), storm };
    const lands = ctx.time + this.fire.flightTo(this.pos, this.castAt);
    if (more) {
      // (one more throw to come: the same cast goes on, booked from the rise to the last of them)
      this.pose = SORCERER.release;
      this.told = false;
    } else {
      this.stats.casts.fan++;
      this.ringStreak = 0;
      this.squad!.reserveInterval(`sorcerer:${this.id}`, this.id, cage ? ctx.time : lands - LANDS, lands + takes + LANDS, ctx.time);
      // (after a cage he waits as long as when its two threes came `cage.fans.every` apart)
      this.pass(Math.max(SORCERER.release, takes + ctx.dt), takes, cage ? SORCERER.cage.fans.every + throwsFor(1) : 0);
    }
    this.stepThrow(ctx, true);
  }
  /** THE STORM leaves him: its map is laid round the player, and its balls climb to it one by one. */
  private releaseRain(ctx: SimContext, p: Actor): void {
    if (this.step3Cast && this.step3Rain) {
      const near = this.step3Rain.lights.filter((l) => distXZ(l.at, p.pos) <= 2.0 + 1e-6);
      if (!near.length || !near.every((l) => wholeOnScreen(ctx, l.at))) {
        this.step3Rain = null;
        this.step3Cast = false;
        this.stats.calledOff++;
        this.breakOff(ctx);
        return;
      }
    }
    this.booked = null;
    const rain = this.step3Rain ?? this.fire.layRain(ctx, p.pos, this.rng);
    this.step3Rain = null;
    this.throwing = { left: rain.left, thrown: 0, next: 0, three: newVolley(rain.storm), storm: rain.storm, rain };
    this.sinceStorm = 0;
    this.stats.casts.fan++;
    this.ringStreak = 0;
    this.stats.storms++;
    this.squad!.reserveInterval(`sorcerer:${this.id}`, this.id, ctx.time + RAIN_LANDS.from - LANDS, ctx.time + RAIN_LANDS.to + LANDS, ctx.time);
    this.pass(SORCERER.storm.climb + ctx.dt, SORCERER.storm.climb);
    this.stepThrow(ctx, true);
  }
  /** The warning is behind him: the pose, for `pose` s, and then he is free. `takes`: s until the last of the spell has left him; `more`: s he waits longer. */
  private pass(pose: number, takes: number, more = 0): void {
    if (this.movesOn) { this.deckCastSpot = { ...this.pos }; this.deckRelocFor = 0; }
    this.act = 'cast';
    this.actT = this.pose = 0;
    this.poseFor = pose;
    this.slotLeft = SORCERER.turnTail + takes;
    this.rest(Math.max(this.restTime() + more, takes + SORCERER.fan.pace));
    this.setBack = 0;
  }
  /** The next fireball leaves him when it is due, at where the player then is. `first`: in the very step in which the warning ends. */
  private stepThrow(ctx: SimContext, first = false): void {
    const T = this.throwing;
    if (!T) return;
    if (!first) T.next -= ctx.dt;
    if (T.next > 1e-9) return;
    const p = ctx.player;
    if (T.rain) return this.throwRain(ctx, T, T.rain);
    const P = this.target(ctx);
    if (!p?.alive() || !P) return this.endThrow(false);
    this.castAt = P;
    this.wantYaw = yawToward(this.pos, P);
    if (!this.hasRoom(ctx, P)) {
      T.next = 0;
      return;
    }
    const F = SORCERER.fan;
    const palm = { x: this.pos.x, y: this.pos.y + PALM, z: this.pos.z };
    if (this.deckY !== null && T.thrown % F.balls === 0) {
      const aim = chestOf(p);
      const dx = aim.x - palm.x, dy = aim.y - palm.y, dz = aim.z - palm.z;
      const dist = Math.hypot(dx, dy, dz);
      const probeLen = Math.min(dist, F.speed * 0.5);
      const probe = dist > 1e-4 ? { x: palm.x + (dx / dist) * probeLen, y: palm.y + (dy / dist) * probeLen, z: palm.z + (dz / dist) * probeLen } : aim;
      const wayBlocked = !ctx.physics.lineOfSight(palm, probe);
      const camBlocked = !this.cameraRaysClear(ctx, this.pos);
      const offRail = !this.nearDeck(ctx, this.pos.x, this.pos.z);
      if (wayBlocked || camBlocked || offRail) {
        const to = this.warpSpot(ctx, P, F.near) ?? this.warpSpot(ctx, P, 4.5) ?? this.deckWarpFallback(ctx, P);
        if (to) {
          this.stats.shiftsBeforeVolley++;
          this.vanish(ctx, to);
          T.next = 0;
          return;
        }
        // No clear spot to shift to -> cancel remaining volleys cleanly (0 balls thrown into cover!)
        return this.endThrow(false);
      }
    }
    const ball = this.fire.throwBall(ctx, this.deps, palm, P, T.three);
    noteArrow(ctx.physics, ball, this, p.id);
    this.threwAt = ctx.time;
    T.left--;
    T.thrown++;
    if (T.left <= 0) return this.endThrow(false);
    const whole = T.thrown % F.balls === 0;
    if (whole) T.three = newVolley(T.storm);
    T.next = whole ? F.every : F.apart;
  }
  /** The balls of a rain that are due (they come faster than every second step: what is left of a step counts for the next). Its map follows the player, so
   *  it does not matter here whether he sees him. */
  private throwRain(ctx: SimContext, T: NonNullable<SorcererActor['throwing']>, rain: Rain): void {
    const p = ctx.player;
    if (!p?.alive()) return this.endThrow(false);
    this.wantYaw = yawToward(this.pos, p.pos);
    while (T.left > 0 && T.next <= 1e-9) {
      noteArrow(ctx.physics, this.fire.throwRain(ctx, this.deps, { x: this.pos.x, y: this.pos.y + PALM, z: this.pos.z }, rain), this, p.id);
      this.threwAt = ctx.time;
      T.left--;
      T.thrown++;
      T.next += rainEvery();
    }
    if (T.left <= 0) this.endThrow(false);
  }
  /** No more balls leave him in this cast. `off`: the cast is over with it, and the wait before the next begins again. (A rain's balls that are up already
   *  still climb, hang and fall) */
  private endThrow(off: boolean): void {
    if (this.movesOn && !this.deckCastSpot && this.throwing && this.throwing.thrown > 0) { this.deckCastSpot = { ...this.pos }; this.deckRelocFor = 0; }
    if (this.throwing?.rain) this.throwing.rain.left = 0;
    this.throwing = null;
    this.roomFor = 0;
    if (!off) return;
    this.act = 'none';
    this.actT = 0;
    this.spell = null;
    this.squad?.releaseThrow(this.id);
    this.rest(this.restTime());
  }
  /** MAY A BALL LEAVE HIM NOW, at a player at `P`? Not from nearer than SORCERER.fan.near: a ball would be there before he could answer it. Then he makes
   *  room first, in one dash; if there is no way to dash, or the player keeps up with him, he goes in smoke; and he throws from where he arrives. The
   *  clock of the cast stands still meanwhile. After SORCERER.room.most s of it he gives it up. */
  private hasRoom(ctx: SimContext, P: Vec3): boolean {
    const d = distXZ(this.pos, P);
    const dashes = ctx.time < this.dartUntil;
    const nearMin = this.deckY !== null ? 4.5 : SORCERER.fan.near;
    if (d >= nearMin && !dashes) {
      this.roomFor = 0;
      return true;
    }
    const begins = this.roomFor === 0;
    this.roomFor += ctx.dt;
    this.actT -= ctx.dt;
    if (this.roomFor >= SORCERER.room.most) {
      this.roomFor = 0;
      if (this.act === 'cast') this.endThrow(false);
      else {
        this.stats.calledOff++;
        this.breakOff(ctx);
      }
      return false;
    }
    if (dashes || this.onWay() || (begins && this.dart(ctx, P, d))) return false;
    if (!begins && this.roomFor < SORCERER.room.flies) return false;
    const to = SORCERER.close && SORCERER.warp.on ? (this.warpSpot(ctx, P, SORCERER.fan.near + 3.5) ?? (this.deckY !== null ? (this.warpSpot(ctx, P, 4.5) ?? this.deckWarpFallback(ctx, P)) : null)) : null;
    if (to && distXZ(to, P) >= nearMin) { this.stats.hasRoomWarps++; this.vanish(ctx, to); }
    return false;
  }

  /** Another sorcerer casting at the player, or with fire still in the air (whoever's group he is in). */
  private busySorcerer(ctx: SimContext): boolean {
    return ctx.actors.some((a) => a !== this && a instanceof SorcererActor && !a.retired && a.casting());
  }
  /** Is anybody else of his group left? (hp, not alive(): a white between two portals is) */
  private mateLeft(): boolean {
    for (const m of this.squad!.members.values()) if (m.id !== this.id && ((m as { hp?(): number }).hp?.() ?? (m.alive() ? 1 : 0)) > 0) return true;
    return false;
  }
  /** How many of his battle live, himself counted: everybody of his group, a fighter who still waits unseen too. */
  private living(ctx: SimContext): number {
    let n = this.dead ? 0 : 1;
    for (const a of ctx.actors) if (a !== this && isEnemyActor(a) && a.groupId === this.groupId && ((a as { hp?(): number }).hp?.() ?? (a.alive() ? 1 : 0)) > 0) n++;
    return n;
  }
  /** Bare dry ground at `P` (or his built floor when `deckY` is set, within 2 m of it), with no flame on steps; else null. */
  private ringGround(ctx: SimContext, P: Vec3): Vec3 | null {
    const terr = terrainUnder(ctx.physics, P);
    const g = terr ?? ((this.deckY !== null || this.movesOn) ? floorUnder(ctx.physics, P) : null);
    if (!g) return null;
    if (this.deckY !== null && Math.abs(g.y - this.deckY) > FLIGHT.cliff) return null;
    if ((ctx.physics.waterAt(P.x, P.z)?.depth ?? 0) > 0.05 || onSteps(ctx.physics, g, SORCERER.ring.outer)) return null;
    if (!terr && this.deckY === null) {
      let ok = 0;
      for (const [dx, dz] of [[1.2, 0], [-1.2, 0], [0, 1.2], [0, -1.2]] as const) {
        if (Math.abs(ctx.physics.groundHeight(g.x + dx, g.z + dz, g.y + 0.5).y - g.y) <= 0.4) ok++;
      }
      if (ok < 3) return null;
    }
    return g;
  }
  /** WHICH SPELL, the one place that says so: those he may cast at a player at `P` now, the one he wants first; the next only if his mates' blows leave
   *  no room for it. Empty: none. */
  private pickSpell(ctx: SimContext, P: Vec3): Cast[] {
    const R = SORCERER.ringFor;
    this.freeAt ??= ctx.time;
    // (never the same one three times running, but for the bolts. Not in a heart battle: waiting there, he would leave his share of the turns to the others)
    const had = (q: Spell) => !this.squad?.turn && this.last.length >= R.running && this.last.every((l) => l === q) && ctx.time - this.freeAt! < R.lapse;
    const raysOk = this.deckY === null || this.cameraRaysClear(ctx, this.pos);
    const inFrame = wholeOnScreen(ctx, this.pos);
    const whole = this.deckY !== null ? (raysOk && (inFrame || this.deckOffScreenFor >= 3.0 - 1e-6)) : inFrame;
    // On a deck, EVERY charge (ring included) requires unobscured camera rays (Lead 03348d23 ruling 1).
    if (this.deckY !== null && !raysOk) return [];
    // (no ring inside a cage that still stands after a broken cast: its way out would lead into the fire)
    const ground = this.fire.cage ? null : this.ringGround(ctx, P);
    const totalCasts = this.stats.casts.fan + this.stats.casts.ring;
    const deckRingCap = this.deckY !== null && (this.last.at(-1) === 'ring' || (this.stats.casts.ring >= 1 && (this.stats.casts.ring + 1) * 3 > totalCasts + 1));
    const ring: Cast | null = ground && !deckRingCap && !(R.on && had('ring')) ? { spell: 'ring', ground } : null;
    const out: Cast[] = whole && this.mayStorm(ctx, P) ? [{ spell: 'fan' }] : [];
    const nearOrStill = (this.stay !== null && ctx.time - this.stay.since >= R.still) || (this.deckY !== null && distXZ(this.pos, P) <= SORCERER.ring.outer + 1.0);
    if (nearOrStill) {
      // (in a heart battle only when nobody else of his is left: a ring is over sooner than bolts in the air, and he would have more than his share of the turn)
      if (R.on && ring && (this.deckY !== null ? whole : !(this.squad?.turn && this.mateLeft()))) return [...out, ring];
    } else {
      const cage = this.cageFor(ctx, P);
      if (cage) out.push(cage);
    }
    if (!whole) return this.deckY !== null ? out : (ring ? [...out, ring] : out);
    return [...out, { spell: 'bolts' }];
  }
  /** THE STORM: at half his health or less, with SORCERER.storm.pause other casts at least since the last one; not with a ring or a cage (his or another's)
   *  still standing, nor at a player under a roof, nor where more than SORCERER.storm.among of his battle live. */
  private mayStorm(ctx: SimContext, P: Vec3): boolean {
    const S = SORCERER.storm;
    if (this.health.hp > SORCERER.hp * S.under || this.sinceStorm < S.pause || this.living(ctx) > S.among || roofOver(ctx, P)) return false;
    return !this.fire.ring && !this.fire.cage && ![...this.cages.values()].some((until) => until > ctx.time);
  }
  /** THE CAGE, for one who keeps running on a steady course, or keeps to one patch of ground, however fast he turns on it. */
  private cageFor(ctx: SimContext, P: Vec3): Cast | null {
    const C = SORCERER.cage;
    // (his older way of moving has none of what is new)
    if (this.deckY !== null || !C.on || !SORCERER.close || !this.seen || this.last.at(-1) === 'cage' || ctx.time < this.cageFell + C.again - SAME) return null;
    // (he runs NOW: one who has run up, stands and throws was taken for a runner, and the sorcerer was dead before the cage's first fan)
    if (Math.hypot(this.lastKnownVel.x, this.lastKnownVel.z) < C.moves) return null;
    if (distXZ(this.pos, P) < C.near || this.comesAt(P) || !(this.course(ctx.time) || this.patch(ctx.time))) return null;
    if (this.fire.cage || [...this.cages.values()].some((until) => until > ctx.time)) return null;
    if (C.alone && this.mateLeft()) return null;
    for (const m of this.squad!.members.values()) if (m.id !== this.id && m.alive() && (this.warnings.get(m.id) ?? 0) > ctx.time) return null;
    const ground = this.fire.cageAt(ctx, P, this.going, this.seenTurn);
    return this.fire.cageStands(ctx, ground, SORCERER.charge) ? { spell: 'cage', ground } : null;
  }
  /** Start a charge if every rule allows it; else say what he waits for. */
  private tryCast(ctx: SimContext, P: Vec3, holdingTurn = false): boolean {
    const p = ctx.player!;
    const no = (why: string) => {
      this.waiting = why;
      return false;
    };
    if (!this.seen || edgeBetween(ctx, this, p)) return no('sight');

    if (ctx.time < this.threwAt + SORCERER.fan.pace - SAME) return no('his last ball has just left him');
    if (this.fire.ring) return no('his ring still closes'); // (after a warp he is ready sooner than that: a second would take its place, and its mark would never end)
    if (this.lift < (SORCERER.early && Number.isNaN(this.stats.chargeAt) ? 0.3 : SORCERER.height - (SORCERER.close ? SORCERER_AI.risen : 1))) return no('taking off');
    if (SORCERER.close && ctx.time < this.dashEnd + CLOSE.afterDash) return no('just come out of his dash');
    // (come across, he settles at his fighting height first)
    if ((this.way || this.perched) && Math.abs(this.pos.y - this.floor(ctx, this.pos.x, this.pos.z) - this.raised + this.dip + this.under - SORCERER.height) > 1) return no('height');
    if (distXZ(this.pos, P) > SORCERER.castRange) return no('range');
    if (this.fortId !== undefined && bossHoldsAlliesAt(ctx, this.fortId)) return no('the boss holds');
    if (inGlade(ctx.level, P)) return no('glade');
    this.answers = this.answers.filter((t) => ctx.time - t <= SORCERER_AI.answerFor);
    const sheltered = nearShrine(ctx.level, P, ARCHER_AI.noDraw.shrineR, ARCHER_AI.noDraw.shrineDy) || (!this.ground!.held && distXZ(P, this.fightAt ?? this.post) > SORCERER.leash)
      || (this.fightAt !== null && this.offHisBank(ctx, P));
    if (sheltered && !this.answers.length) return no('shrine, or off his ground');
    if (this.ground!.inCanopy(this.pos.x, this.pos.y, this.pos.z)) return no('canopy');
    if (!ctx.physics.lineOfSight({ x: this.pos.x, y: this.pos.y + PALM, z: this.pos.z }, chestOf(p))) return no('line');
    if (this.windowLeft > 0) return no('window');
    const tooClose = this.movesOn && this.deckY === null && distXZ(this.pos, P) < 4.5 - 1e-6;
    const need85 = this.deckY === null && this.deckRelocFor < 1.5 - 1e-6 ? 8.5 : 4.5;
    if (this.movesOn && this.deckCastSpot && (distXZ(this.pos, this.deckCastSpot) < 3.0 - 1e-6 || (this.deckY === null && distXZ(this.pos, P) < need85 - 1e-6))) return no('move');
    if (this.deckY !== null && !this.nearDeck(ctx, this.pos.x, this.pos.z)) return no('sight');
    if (this.deckY !== null && (distXZ(this.pos, p.pos) > 20 || !ctx.physics.lineOfSight(chestOf(p), { x: this.pos.x, y: this.pos.y + PALM, z: this.pos.z }))) return no('line');
    const step3Due = this.movesOn && this.deckY === null && this.step2At > -Infinity && ctx.time >= this.step2At + 3.0 - 1e-6 && !wholeOnScreen(ctx, this.pos);
    const step3Waiting = this.movesOn && this.deckY === null && this.step2At > -Infinity && ctx.time < this.step2At + 3.0 - 1e-6 && !wholeOnScreen(ctx, this.pos);
    if (step3Waiting) return no('sight');
    let picks = this.pickSpell(ctx, P);
    let laidStep3Rain: Rain | null = null;
    if (step3Due) {
      // Step 3 (Lead 134c1090 #1 & #2): ONLY 'ring' (ringGround) or 'fan' rain (<=50% HP via mayStorm); NEVER 'cage', NEVER 'bolts'!
      // For 'fan' rain, lay out the rain's actual landing spots now (draws from this.rng even if then refused; fine inside an acts battle) and require EVERY mark within 2.0 m of P to be in the player's picture (re-checked at releaseRain).
      picks = picks.filter((c) => c.spell === 'fan' || c.spell === 'ring');
      if (!picks.length && this.mayStorm(ctx, P)) picks = [{ spell: 'fan' }];
      if (!picks.length) {
        const rg = this.ringGround(ctx, P);
        if (rg !== null) picks = [{ spell: 'ring', ground: rg }];
      }
      picks = picks.filter((c) => {
        if (c.spell === 'ring') return !!c.ground && wholeOnScreen(ctx, c.ground);
        const laid = this.fire.layRain(ctx, P, this.rng);
        const near = laid.lights.filter((l) => distXZ(l.at, P) <= 2.0 + 1e-6);
        if (near.length > 0 && near.every((l) => wholeOnScreen(ctx, l.at))) {
          laidStep3Rain = laid;
          return true;
        }
        return false;
      });
      if (!picks.length) {
        this.step2At = -Infinity;
        return no('no spell');
      }
    }
    if (!picks.length) return no('no spell');
    // from here on he could really cast: he is a waiter in the shared queue
    stampEligible(this.elig, ctx.time, ctx.dt, p.id);
    if (this.busySorcerer(ctx)) return no('another sorcerer');
    // when it lands: from its first ball to its last (booked again, exactly, as it leaves him); the ring while it closes
    const fly = this.fire.flightTo(this.pos, P);
    // (a cage and its threes are one interval, from the moment it rises until the last ball is down)
    const fans = SORCERER.cage.fans.first + (SORCERER.cage.fans.most - 1) * SORCERER.cage.fans.every + throwsFor(SORCERER.fan.caged);
    /** s from the end of the warning until the last of it has left him */
    const takes = (q: Spell): number => (q === 'cage' ? fans : q === 'ring' ? 0 : q === 'fan' ? SORCERER.storm.climb : throwsFor(SORCERER.fan.threes));
    const lands = (q: Cast): { from: number; to: number } => {
      const at = ctx.time + warningOf(q.spell);
      if (q.spell === 'fan') return { from: at + RAIN_LANDS.from - LANDS, to: at + RAIN_LANDS.to + LANDS };
      return q.spell === 'ring' ? { from: at, to: at + SORCERER.ring.closeTime } : { from: q.spell === 'cage' ? at : at + fly - LANDS, to: at + takes(q.spell) + fly + LANDS };
    };
    const sq = this.squad!;
    const book = shotBookFor(sq);
    let pick = picks[0];
    // (in a heart battle the shared turn takes the place of both: nobody else warns or strikes until his last bolt is down. He asks on every step on
    // which he could cast, or he would lose his place in its queue. An answer to a blow is owed)
    if (!holdingTurn) {
      if (sq.turn) {
        if (!sq.turn.ask(this.id, ctx.time, sheltered && this.answers.length > 0, warningOf(pick.spell))) return no('the shared turn');
      } else {
        const taken = (q: Cast): string | null => {
          const w = lands(q);
          if (!book.canLand(this.id, w.from, w.to, SORCERER.shotSpacing)) return 'shot spacing';
          for (let t = w.from; t < w.to + 0.1; t += 0.1) if (!sq.canSlash(this.id, Math.min(t, w.to), ctx.time)) return 'blow spacing';
          return null;
        };
        const free = picks.find((q) => taken(q) === null);
        if (!free) return no(taken(picks[picks.length - 1])!);
        pick = free;
      }
    }
    const win = lands(pick);
    const warning = warningOf(pick.spell);
    const whole = warning + takes(pick.spell); // (s until the last of it has left him)
    const farLane = battleOf(ctx.level, this.groupId)?.lanes?.far;
    const bladesLane = !!sq.turn && !!farLane && !farLane.includes(this.id);
    if (!holdingTurn && !bladesLane) {
      if (!maySlot(ctx.physics, ctx.actors, this, p.id, ctx.time, ctx.dt, false, whole + SORCERER.turnTail)) return no('turn');
      if (!sq.requestThrow(this.id)) return no('throw token');
    }
    if (tooClose) {
      if (!holdingTurn && !this.deckCastSpot && !this.warp && ctx.time >= this.roomWarpAt + 3.0 - 1e-6) {
        const to = this.warpSpot(ctx, P, SORCERER.fan.near) ?? this.warpSpot(ctx, P, 4.5) ?? this.warpSpotNearView(ctx, P, 4.5);
        if (to && distXZ(to, P) >= 4.5 - 1e-6) {
          this.elig.admitAt = ctx.time;
          sq.turn?.begin(this.id, ctx.time, ctx.time + WARP.gone + ctx.dt + whole + CLOSE.staff.most + SORCERER_AI.waits + SORCERER.room.most + 4 * WARP.gone + Math.max(SORCERER.fan.life, RAIN_LANDS.to) + 0.3);
          this.roomWarpAt = ctx.time;
          this.roomWarpPending = true;
          this.stats.preChargeRoomWarps++;
          if (this.stats.roomWarpsAt.length >= 64) this.stats.roomWarpsAt.shift();
          this.stats.roomWarpsAt.push(ctx.time);
          this.vanish(ctx, to);
          return no('move');
        }
      }
      if (!holdingTurn) sq.releaseThrow(this.id);
      return no('move');
    }
    this.elig.admitAt = ctx.time;
    if (sheltered) this.answers.shift();
    this.waiting = null;
    this.slotTo = p.id;
    this.book(ctx, win);
    this.spell = pick.spell;
    this.freeAt = null;
    this.castAt = { ...(pick.ground ?? P) };
    this.last = [...this.last, pick.spell].slice(-SORCERER.ringFor.running);
    this.sinceStorm++;
    this.castHits = 0;
    this.roomFor = 0;
    if (this.deckY !== null) {
      if (!this.cameraRaysClear(ctx, this.pos)) this.stats.hiddenCharges++;
      if (!this.nearDeck(ctx, this.pos.x, this.pos.z)) this.stats.castsBeyondRail++;
      if (ctx.player && !ctx.physics.lineOfSight(chestOf(ctx.player), { x: this.pos.x, y: this.pos.y + 1.0, z: this.pos.z })) this.stats.starBlockedCharges++;
    }
    if (this.deckY === null) { this.deckCastSpot = null; this.deckRelocFor = 0; }
    this.step3Cast = step3Due;
    this.step3Hits = 0;
    this.step3Rain = step3Due && this.spell === 'fan' ? laidStep3Rain : null;
    if (step3Due) { this.stats.step3Casts++; this.stats.step3MarksTotal++; this.stats.step3MarksInPic++; this.step2At = -Infinity; }
    if (this.movesOn && this.deckY === null && distXZ(this.pos, P) < 4.5 - 1e-6) this.stats.closeCharges++;
    this.act = 'charge';
    this.actT = this.castWarps = 0;
    // (at the latest: the warning, set back as far as blows can set it, the time he may take to make room, a few warps, and the longest flight.
    // `settleTurn` ends it when it is really over)
    // When holdingTurn is true, the turn was already begun at the room warp; keeping that first begin's `due` is on the safe side (Lead 6cb1d740).
    if (!holdingTurn) sq.turn?.begin(this.id, ctx.time, ctx.time + whole + CLOSE.staff.most + SORCERER_AI.waits + SORCERER.room.most + 4 * WARP.gone + Math.max(SORCERER.fan.life, RAIN_LANDS.to) + 0.3);
    if (Number.isNaN(this.stats.chargeAt)) [this.stats.chargeAt, this.stats.chargeFrom] = [ctx.time, distXZ(this.pos, P)];
    this.wantYaw = yawToward(this.pos, P);
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: 'fire', duration: warning });
    // THE RING is laid where the player stands as the charge begins, and stays there: the whole charge is its warning
    if (pick.ground && pick.spell === 'ring') this.fire.warnRing(ctx, pick.ground, SORCERER.charge);
    // THE CAGE is laid round him, and goes along with him at first (`takeAlong`)
    if (pick.ground && pick.spell === 'cage') this.fire.warnCage(ctx, pick.ground, SORCERER.charge);
    return true;
  }

  // ---------------------------------------------------------------- waiting here, fighting there (EnemySpawn.fightAt)
  /** The way from his post to his fighting ground, or null when his post already lies in it. */
  private wayOver(ctx: SimContext, to: Vec3): Crossing | null {
    const G = this.ground!;
    if (G.at(ctx, this.post.x, this.post.z) !== null) return null;
    const up = this.perched ? 0 : SORCERER.calmAloft ? SORCERER.height : SORCERER_AI.crossFrom;
    const e = G.entry(ctx, this.post, to);
    if (distXZ(e, this.post) < 1e-6) return null;
    return new Crossing(ctx, { x: this.post.x, y: this.post.y + up, z: this.post.z }, { x: e.x, y: this.floor(ctx, e.x, e.z) + SORCERER.height, z: e.z });
  }
  /** Between his post and his fighting ground, or still waiting at the start of that way: it alone moves him. */
  private onWay(): boolean {
    return this.way !== null && !this.crossed;
  }
  /** Waiting in the air at a post that lies in his fighting ground. */
  private hangs(): boolean {
    return this.perched && !this.way && !this.trail.length && (this.aware === 'unaware' || this.aware === 'suspicious');
  }
  /** The height of his feet while he waits at his post. */
  private calmY(): number {
    return this.perched || !SORCERER.calmAloft ? this.post.y : this.post.y + SORCERER.height;
  }
  private watchFooting(ctx: SimContext): void {
    const p = ctx.player;
    if (!p?.alive()) return;
    const w = ctx.physics.waterAt(p.pos.x, p.pos.z);
    if ((p.view().grounded && !this.onlyTouches(ctx, p.pos)) || (w && p.pos.y < w.surfaceY)) this.stood = { ...p.pos };
  }
  /** The solids whose tops carry a player with his feet at `q`. */
  private carrying(ctx: SimContext, q: Vec3): Solid[] {
    const r = BODY_SIZE.player.radius;
    const under = ctx.physics.querySolids({ min: { x: q.x - r, y: q.y - 0.1, z: q.z - r }, max: { x: q.x + r, y: q.y + 0.02, z: q.z + r } });
    return under.filter((s) => Math.abs(s.box.max.y - q.y) < 0.1);
  }
  /** Nothing but a parapet, a post or a top nobody can stand on is under his feet: he passes over it in a jump or a slide, and still
   *  belongs to the place he last stood on. (With the ground itself under his feet as well, he stands.) */
  private onlyTouches(ctx: SimContext, q: Vec3): boolean {
    const on = this.carrying(ctx, q);
    return on.length > 0 && on.every(passedOver) && Math.abs(ctx.physics.terrainHeight(q.x, q.z) - q.y) >= 0.1;
  }
  /** The far bank, whatever stands over the water (a stepping stone), and a bridge's deck from end to end, over dry ground too, are not
   *  his: judged by where the player last stood, so that a jump on the bridge is still on the bridge. Down in the water itself the
   *  player is fair game. */
  private offHisBank(ctx: SimContext, P: Vec3): boolean {
    const q = this.stood ?? P;
    const on = this.carrying(ctx, q);
    if (on.some(isDeck) || (on.length > 0 && ctx.physics.waterAt(q.x, q.z))) return true;
    return this.ground!.across(ctx, q.x, q.z);
  }
  /** One step on his way: across when he is roused, home when he is calm, still while he is struck or only looks. */
  private glide(ctx: SimContext): void {
    const dt = ctx.dt;
    const W = this.way!;
    if (!this.struck) {
      if (this.aware === 'unaware') this.wantYaw = this.over > 0 ? yawToward(W.end, W.from) : this.postYaw;
      else if (this.aware === 'suspicious') this.investigate(ctx, false);
      else {
        this.wantYaw = yawToward(this.pos, this.target(ctx) ?? W.end);
        if (this.aware === 'searching' && this.stateT >= NINJA.searchTime) this.becomeUnaware(ctx);
      }
    }
    const out = this.aware === 'alert' || this.aware === 'searching';
    if (out) this.waiting = 'crossing';
    const still = this.struck !== null || this.aware === 'suspicious' || (out && this.over === 0 && this.pos.y < W.from.y);
    this.pace = approach(this.pace, still ? 0 : out ? SORCERER.cross : -SORCERER.cross, SORCERER_AI.accel * dt);
    // (homeward he slows down in time to stop exactly at his place)
    if (this.pace < 0) this.pace = Math.max(this.pace, -Math.sqrt(2 * SORCERER_AI.accel * this.over));
    const was = { ...this.pos };
    const behind = this.over;
    this.over = clamp(behind + (this.pace * dt) / Math.hypot(1, W.slope(behind)), 0, W.len);
    if (this.over === 0) this.pace = 0;
    const to = W.at(this.over);
    this.pos.x = to.x;
    this.pos.z = to.z;
    // (over his post itself: up to the way's height before he sets off, down to his place when he is back)
    if (this.over > 0) this.climbTo(to.y, SORCERER.takeOff * dt, SORCERER.takeOff * dt);
    else if (this.struck !== 'stagger' && this.struck !== 'down') this.climbTo(out ? W.from.y : this.calmY(), SORCERER.takeOff * dt, SORCERER_AI.climb * dt);
    // never into anything solid, whatever has been put in his way since (a gate, a seal), nor over the edge of a heart battle's ground: he waits before it
    const shut = (this.over !== behind || this.pos.y !== was.y) && (out || this.over > 0) && this.inSolid(ctx, this.pos) && !this.inSolid(ctx, was);
    if (shut || (this.over !== behind && this.ground?.edge?.(this.pos.x, this.pos.z))) {
      Object.assign(this.pos, was);
      this.over = behind;
      this.pace = 0;
    }
    this.vel = { x: (this.pos.x - was.x) / dt, y: (this.pos.y - was.y) / dt, z: (this.pos.z - was.z) / dt };
    const rose = W.from.y - this.post.y;
    this.lift = this.perched ? SORCERER.height : this.over > 0 ? rose + ((SORCERER.height - rose) * this.over) / W.len : this.pos.y - this.post.y;
    if (out && this.over >= W.len) {
      // over his own ground: from here he flies as he always does, and comes back to this point to go home
      this.crossed = true;
      this.lift = SORCERER.height;
      this.raised = 0;
      this.highMode = false;
      this.highModeAt = -Infinity;
      this.dip = 0;
      this.trail = [{ ...W.end }];
    }
    this.turn(dt);
  }
  private inSolid(ctx: SimContext, pos: Vec3): boolean {
    return ctx.physics.querySolids(bodyBox({ pos, radius: R, height: H })).length > 0;
  }
  /** His feet toward the height `y`, by at most `up` or `down` m; the m he rose. */
  private climbTo(y: number, up: number, down: number): number {
    const d = y - this.pos.y;
    const rise = clamp(d, -down, up);
    this.pos.y = rise === d ? y : this.pos.y + rise;
    return rise;
  }

  // ---------------------------------------------------------------- where he flies
  private go(dir: { x: number; z: number } | null, speed: number): void {
    this.heading = dir;
    const v = speed;
    this.wish = dir ? { x: dir.x * v, z: dir.z * v } : { x: 0, z: 0 };
  }
  private fight(ctx: SimContext): void {
    const P = this.target(ctx);
    if (!P) return;
    this.wantYaw = yawToward(this.pos, P);
    if (this.stepWindow(ctx)) return;
    if (this.keeps) return this.go(null, 0);
    if (this.respect.state() !== 'none') return this.holdBack(ctx, P);
    const castDue = ctx.time >= this.holdUntil - SAME && this.flourish <= 0 && this.restLeft <= 0 && this.act === 'none';
    if (this.deckY !== null && castDue && this.aware === 'alert' && !wholeOnScreen(ctx, this.pos)) {
      if (this.cameraRaysClear(ctx, this.pos)) this.deckOffScreenFor += ctx.dt;
      else this.deckOffScreenFor = Math.max(0, this.deckOffScreenFor - ctx.dt * 0.5);
    } else if (this.deckY !== null && (!castDue || wholeOnScreen(ctx, this.pos))) {
      this.deckOffScreenFor = 0;
    }
    if (this.roomWarpPending && !this.warp) {
      this.roomWarpPending = false;
      if (this.tryCast(ctx, P, true)) {
        this.stats.roomWarpCharges++;
        this.deckStuckFor = 0;
        this.deckIdleFor = 0;
        this.deckOffScreenFor = 0;
        this.deckAnchor = null;
        this.deckStillFor = 0;
        if (this.movesOn && this.deckY === null) this.stallClock.step(ctx.dt, true, false, true);
        return;
      }
      const why = this.waiting ?? 'other';
      this.stats.roomWarpDropped[why] = (this.stats.roomWarpDropped[why] ?? 0) + 1;
      this.squad?.turn?.end(this.id, ctx.time);
      this.squad?.releaseThrow(this.id);
    }
    if (this.movesOn && this.deckY === null && this.step2At > -Infinity && wholeOnScreen(ctx, this.pos)) this.step2At = -Infinity;
    if (castDue && this.tryCast(ctx, P)) {
      if (this.movesOn && this.deckY === null) this.stallClock.step(ctx.dt, true, false, true);
      this.deckStuckFor = 0;
      this.deckIdleFor = 0;
      this.deckOffScreenFor = 0;
      this.deckAnchor = null;
      this.deckStillFor = 0;
      return;
    }
    // Built deck only (Lead d3566c01): keep flying round the gallery / out from behind the shaft, and enforce 2 s stall + 4 s outer cast-due clocks on the result (not on waiting reason).
    if (this.deckY !== null) {
      if (!this.stepDeckReloc(ctx, P) && !this.deckMove(ctx, P)) this.keepAway(ctx, P);
      if (castDue && this.aware === 'alert') {
        this.deckIdleFor += ctx.dt;
        if (Math.hypot(this.vel.x, this.vel.z) < 0.5) this.deckStuckFor += ctx.dt;
        else this.deckStuckFor = 0;
        if (this.deckStuckFor >= 1.2 - 1e-6 || this.deckIdleFor >= 1.6 - 1e-6) {
          this.deckStuckFor = 0;
          this.deckIdleFor = 0;
          // warpSpot at fan.near (or >= 4 m fallback) checks both seenByCamera (2 of 3 clear) and sorcerer's own sees() — never overhead
          const inView = this.warpSpot(ctx, P, SORCERER.fan.near) ?? this.warpSpot(ctx, P, 4);
          const clearHere = this.seen && this.cameraRaysClear(ctx, this.pos);
          const to = inView ?? (clearHere ? null : this.deckWarpFallback(ctx, P));
          if (to) {
            this.stats.deckWarps++;
            this.deckAnchor = null;
            this.deckStillFor = 0;
            this.vanish(ctx, to);
          } else if (!clearHere) {
            this.stats.deckWarpNone++;
            this.deckFlyFar(ctx, P);
          }
        }
      } else {
        this.deckStuckFor = 0;
        this.deckIdleFor = 0;
      }
      return;
    }
    if (this.stepWindow(ctx)) return;
    if (this.movesOn && this.stepDeckReloc(ctx, P)) return;
    this.keepAway(ctx, P);
    // Widened result-based stall clock (Lead e729706a + 831a196f + e4e2cff6 + 97ec39ac):
    // Garden acts battles (movesOn && deckY === null) use shared StallClock with 'line' included + Step 1/2/3;
    // non-acts battles and Watch (deckY !== null) keep main's canopy-only / deckY-only clocks untouched.
    if (this.movesOn && this.deckY === null) {
      const waitingStep3 = this.step2At > -Infinity && ctx.time < this.step2At + 3.0 - 1e-6;
      const standing = this.waiting === 'no spell' || this.waiting === 'sight' || this.waiting === 'canopy' || this.waiting === 'line';
      if (!waitingStep3 && this.aware === 'alert' && this.stallClock.step(ctx.dt, castDue, standing, false)) {
        const raw1 = this.warpSpot(ctx, P, SORCERER.fan.near) ?? this.warpSpot(ctx, P, 4);
        const step1 = raw1 && wholeOnScreen(ctx, raw1) ? raw1 : null;
        if (step1) {
          this.step2At = -Infinity;
          this.stats.stallWarps++;
          this.vanish(ctx, step1);
        } else {
          const step2 = this.warpSpotNearView(ctx, P, SORCERER.fan.near) ?? this.warpSpotNearView(ctx, P, 4) ?? raw1;
          if (step2) {
            this.stats.stallWarps++;
            this.stats.step2Warps++;
            this.step2At = ctx.time + WARP.gone;
            this.vanish(ctx, step2);
          }
        }
      }
    // Outside such a battle: canopy-only clear warp (inert when battle.canopies is absent): if a canopy box blocks charging, warp to a clear spot after 2.0 s.
    } else if (!(this.movesOn && this.deckY === null) && this.ground!.canopies.length > 0 && castDue && this.aware === 'alert' && this.waiting === 'canopy') {
      this.deckIdleFor += ctx.dt;
      if (this.deckIdleFor >= 2.0 - 1e-6) {
        this.deckIdleFor = 0;
        const to = this.warpSpot(ctx, P, SORCERER.fan.near) ?? this.warpSpot(ctx, P, 4);
        if (to) this.vanish(ctx, to);
      }
      this.deckStuckFor = 0;
    } else if (this.deckY !== null && castDue && this.seen && this.waiting === 'no spell') {
      this.deckIdleFor = 0;
      this.deckStuckFor += ctx.dt;
      if (this.deckStuckFor >= 2.0 - 1e-6) {
        this.deckStuckFor = 0;
        this.deckIdleFor = 0;
        const to = this.warpSpot(ctx, P, SORCERER.fan.near) ?? this.warpSpot(ctx, P, 4);
        if (to) { this.stats.stallWarps++; this.vanish(ctx, to); }
      }
    } else { this.deckStuckFor = 0; this.deckIdleFor = 0; }
  }
  /** Over the built deck floor or within 2.0 m outside its rail (Lead 12ba8387 A1: charge & volleys never > 2 m past rail). */
  private nearDeck(ctx: SimContext, x: number, z: number): boolean {
    if (this.deckY === null) return true;
    const G = this.ground!;
    if (G.at(ctx, x, z) !== null) return true;
    for (let i = 0; i < 8; i++) {
      const f = forwardFromYaw((i * Math.PI) / 4);
      if (G.at(ctx, x + f.x * 2.0, z + f.z * 2.0) !== null) return true;
    }
    return false;
  }
  /** At least 2 of 3 camera rays (head, middle, staff hand) clear of solids. */
  private cameraRaysClear(ctx: SimContext, pos: Vec3): boolean {
    const cam0 = ctx.input.cameraPos;
    if (!cam0) return true;
    const dx0 = pos.x - cam0.x, dy0 = pos.y + 1.0 - cam0.y, dz0 = pos.z - cam0.z, dl0 = Math.hypot(dx0, dy0, dz0);
    const nudge = dl0 > 0.7 ? 0.35 / dl0 : 0;
    const cam = { x: cam0.x + dx0 * nudge, y: cam0.y + dy0 * nudge, z: cam0.z + dz0 * nudge };
    const r = rightFromYaw(this.yaw);
    let free = 0;
    if (ctx.physics.lineOfSight(cam, { x: pos.x, y: pos.y + 1.65, z: pos.z })) free++;
    if (ctx.physics.lineOfSight(cam, { x: pos.x, y: pos.y + 0.95, z: pos.z })) free++;
    if (ctx.physics.lineOfSight(cam, { x: pos.x + r.x * 0.45, y: pos.y + PALM, z: pos.z + r.z * 0.45 })) free++;
    return free >= 2;
  }
  /** Built-deck visibility test (Captain 8f5887bf, Lead d3566c01): on screen AND at least 2 of 3 camera rays (head, middle, staff hand) clear of solids. */
  private seenByCamera(ctx: SimContext, pos: Vec3): boolean {
    return wholeOnScreen(ctx, pos) && this.cameraRaysClear(ctx, pos);
  }
  /** Built-deck active flight (Lead d3566c01): fly at once when obscured by shaft/post, and take a fresh circling bearing after 2.2 s within 1 m of one place. */
  private deckMove(ctx: SimContext, P: Vec3): boolean {
    const G = this.ground!;
    if (!this.deckAnchor || distXZ(this.pos, this.deckAnchor) > 1.0) {
      this.deckAnchor = { ...this.pos };
      this.deckStillFor = 0;
    } else this.deckStillFor += ctx.dt;

    // (Lead 126e337f item 2) If holding a heading into a parapet/post (vel < 0.3) for >= 0.6 s, drop cruise and glide on a fresh bearing!
    if (this.heading && Math.hypot(this.vel.x, this.vel.z) < 0.3) {
      this.deckBlockedFor += ctx.dt;
      if (this.deckBlockedFor >= 0.6 - 1e-6) {
        this.deckBlockedFor = 0;
        this.deckCruiseUntil = -Infinity;
        if (this.deckGlide(ctx, P)) return true;
      }
    } else this.deckBlockedFor = 0;
    // Continue an active gallery cruise leg if clear and still moving away from anchor
    if (ctx.time < this.deckCruiseUntil && this.heading && (this.deckCruiseUntil - ctx.time > 0.7 || Math.hypot(this.vel.x, this.vel.z) >= 1.0) && G.reach(ctx, this.pos, this.heading, 1.0) >= 1.0 - 1e-6) {
      this.go(this.heading, SORCERER.fly * 0.85);
      return true;
    }
    const obscured = !this.seenByCamera(ctx, this.pos);
    const lingering = this.deckStillFor >= 0.9 - 1e-6;
    if (lingering && Math.hypot(this.vel.x, this.vel.z) < 0.5 && this.deckGlide(ctx, P)) return true;
    if (!obscured && !lingering) return false;

    let best: { x: number; z: number } | null = null;
    let bestScore = -Infinity;
    for (let i = 0; i < SORCERER_AI.bearings; i++) {
      const f = forwardFromYaw((i / SORCERER_AI.bearings) * Math.PI * 2);
      const len = G.reach(ctx, this.pos, f, 6);
      if (len < 1.5) continue;
      const step = Math.min(len, 4.5);
      const x = this.pos.x + f.x * step;
      const z = this.pos.z + f.z * step;
      const d = Math.hypot(x - P.x, z - P.z);
      if (d > 16) continue; // stay within shuriken reach
      const fg = this.floor(ctx, x, z);
      const at = { x, y: Math.min(fg + SORCERER.height, this.ceilingAt(ctx, x, z, fg)), z };
      if (!ctx.physics.lineOfSight({ x: this.pos.x, y: this.pos.y + 0.9, z: this.pos.z }, { x: at.x, y: at.y + 0.9, z: at.z })) continue;
      const vis = this.seenByCamera(ctx, at);
      const hasLos = this.sees(ctx, x, z, P);
      // Prefer unobscured + sorcerer LOS + comfortable 7..13 m range + orbiting perpendicular to player
      const perp = d > 0.5 ? Math.abs((f.x * (P.z - this.pos.z) - f.z * (P.x - this.pos.x)) / Math.max(0.5, distXZ(this.pos, P))) : 1;
      const sameDir = lingering && this.heading ? Math.max(0, f.x * this.heading.x + f.z * this.heading.z) : 0;
      const score = (vis ? 40 : 0) + (hasLos ? 15 : 0) + (d >= 4.5 && d <= 14 ? 10 : -Math.abs(d - 9)) + perp * 4 + len * 0.5 - sameDir * 35;
      if (score > bestScore) { bestScore = score; best = f; }
    }
    if (!best) { if (lingering) { if (!this.deckGlide(ctx, P)) this.deckFlyFar(ctx, P); return true; } return false; }
    if (obscured) this.stats.deckClearFlights++;
    else this.stats.deckCircles++;
    // Do NOT reset deckStillFor here — it resets only when he actually moves > 1 m from deckAnchor!
    this.deckCruiseUntil = ctx.time + 1.0;
    this.go(best, SORCERER.fly * 0.85);
    return true;
  }
  /** Post-cast relocation (Lead c52c6a2b, deckY only): move >= 3 m along the gallery floor after every cast before beginning the next charge; warp if no 3 m bearing or blocked >= 0.8 s. */
  /** True when this sorcerer belongs to an `acts` battle and has arrived in its open act (Lead d4735fa5). */
  private inSeasonAct(ctx: SimContext): boolean {
    return this.seasonBattle !== null && arrivedInAct(ctx.physics, this);
  }
  /** True only in a battle with `acts` (once arrived) when (x, z) lies off his open act's ground. */
  private offSeason(ctx: SimContext, x: number, z: number): boolean {
    return this.inSeasonAct(ctx) && !onActiveGround(ctx.physics, this.seasonBattle!, x, z, undefined, false);
  }
  /** (Lead 25027a43 + 6962a622 + ab192a6a, open-ground garden `acts` only) Begin the 2.0 s low sword window 3.5..5.0 m from P (preferring in-picture, shortest flight; fallback <=12 m). */
  private startWindow(ctx: SimContext): void {
    const P = ctx.player?.alive() ? ctx.player.pos : this.lastKnown;
    const G = this.ground;
    if (!P || !G) return;
    const patches = fireField(ctx.physics).views();
    let cands = 0, physQ = 0;
    const floorFor = (x: number, z: number, checkPath: boolean): number | null => {
      cands++;
      if (distXZ({ x, y: 0, z }, P) > 12.0 + 1e-6 || this.offSeason(ctx, x, z)) return null;
      physQ++; const gh = ctx.physics.groundHeight(x, z, P.y + 1.5);
      if (Math.abs(gh.y - P.y) > 1.0) return null;
      const elevated = gh.y > ctx.physics.terrainHeight(x, z) + 2.0;
      if (elevated) {
        for (const [ox, oz] of [[1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]]) {
          physQ++; if (Math.abs(ctx.physics.groundHeight(x + ox, z + oz, P.y + 1.5).y - gh.y) > 1.0) return null;
        }
      } else if (G.at(ctx, x, z) === null || G.bank(ctx, x, z)) {
        return null;
      }
      physQ++; if (ctx.physics.querySolids(bodyBox({ pos: { x, y: gh.y + 0.5, z }, radius: R, height: H })).length > 0) return null;
      // Captain 4edd9562 #1: landing spot must be free of other actor bodies (player or enemies).
      for (const a of ctx.actors) {
        if (a.id === this.id || !a.alive()) continue;
        if (Math.hypot(x - a.pos.x, z - a.pos.z) < 1.25 && Math.abs(gh.y - a.pos.y) < 2.2) return null;
      }
      const spotV = { x, y: gh.y, z };
      for (const v of patches) {
        if (Math.hypot(x - v.pos.x, z - v.pos.z) < v.radius + 2.0) return null;
        // Captain 4edd9562 #2: straight way from P to spot must be clear of ALL burning ground!
        if (checkPath && distXZ(nearestOn(P, spotV, v.pos), v.pos) < v.radius + 0.4) return null;
      }
      for (const q of this.tells.values()) {
        if (q.until <= ctx.time) continue;
        if (distXZ(nearestOn(q.a, q.b, spotV), spotV) <= q.r + 1.0) return null;
        if (checkPath && distXZ(nearestOn(P, spotV, q.a), q.a) <= q.r + 0.4) return null;
      }
      return gh.y;
    };
    const dx = this.pos.x - P.x, dz = this.pos.z - P.z;
    const base = Math.atan2(dz, dx);
    type Pick = { x: number; y: number; z: number; inPic: boolean; cost: number };
    const better = (cur: Pick | null, x: number, z: number, checkPath: boolean): Pick | null => {
      const fy = floorFor(x, z, checkPath);
      if (fy === null) return cur;
      const inPic = wholeOnScreen(ctx, { x, y: fy + 0.5, z });
      const cost = distXZ(this.pos, { x, y: 0, z });
      if (!cur || (inPic && !cur.inPic) || (inPic === cur.inPic && cost < cur.cost)) return { x, y: fy, z, inPic, cost };
      return cur;
    };
    let best: Pick | null = null;
    const elevatedP = P.y > ctx.physics.terrainHeight(P.x, P.z) + 2.0;
    const primaryRadii = elevatedP ? [3.5, 2.5, 4.5] : [4.2, 3.5, 5.0];
    for (const r of primaryRadii) {
      for (const off of [0, 0.55, -0.55, 1.1, -1.1, 1.8, -1.8, Math.PI]) {
        best = better(best, P.x + Math.cos(base + off) * r, P.z + Math.sin(base + off) * r, true);
      }
      if (best?.inPic) break;
    }
    if (!best) {
      best = better(best, this.pos.x, this.pos.z, false);
      if (!best) {
        const fbRadii = elevatedP ? [1.5, 0.5] : [Math.min(Math.hypot(dx, dz), 10.5), 8.0, 6.0];
        for (const r of fbRadii) {
          for (const off of [0, 0.65, -0.65, 1.3, -1.3]) best = better(best, P.x + Math.cos(base + off) * r, P.z + Math.sin(base + off) * r, false);
          if (best) break;
        }
      }
    }
    const checks = cands * patches.length;
    if (checks > this.stats.windowFireChecksMax) this.stats.windowFireChecksMax = checks;
    if (physQ > this.stats.windowPhysQueriesMax) this.stats.windowPhysQueriesMax = physQ;
    if (!best || distXZ(this.pos, best) > 12.0 + 1e-6) {
      this.stats.windowSkipped++;
      return;
    }
    this.windowLeft = 2.0;
    this.windowTotal = 0;
    this.windowCapped = false;
    this.windowBestDist = distXZ(this.pos, best);
    this.windowStallFor = 0;
    this.windowReached = false;
    this.windowElevated = best.y > ctx.physics.terrainHeight(best.x, best.z) + 2.0;
    this.windowHpStart = this.health.hp;
    this.dartUntil = -Infinity;
    this.windowSpot = { x: best.x, y: best.y, z: best.z };
  }
  private stepWindow(ctx: SimContext): boolean {
    if (this.windowLeft <= 0) return false;
    const spot = this.windowSpot;
    if (spot) {
      const d = distXZ(this.pos, spot);
      if (d > 0.2) {
        const spd = Math.min(SORCERER.fly, Math.sqrt(2 * SORCERER_AI.accel * Math.max(0, d - 0.1)));
        if (this.windowElevated) {
          this.go({ x: (spot.x - this.pos.x) / d, z: (spot.z - this.pos.z) / d }, Math.max(spd, 0.8));
        } else if (this.flyTo(ctx, spot, Math.max(spd, 0.8), 0.15)) {
          const straight = yawToward(this.pos, spot);
          let found = false;
          for (const off of [0, 25, -25, 50, -50, 75, -75]) {
            const f = forwardFromYaw(straight + deg(off));
            if (ctx.physics.querySolids(bodyBox({ pos: { x: this.pos.x + f.x * 0.8, y: this.pos.y, z: this.pos.z + f.z * 0.8 }, radius: R, height: H })).length === 0) {
              this.go({ x: f.x, z: f.z }, Math.max(spd, 0.8));
              found = true;
              break;
            }
          }
          if (!found) this.go(null, 0);
        }
        return true;
      }
    }
    this.go(null, 0);
    return true;
  }
  private stepDeckReloc(ctx: SimContext, P: Vec3): boolean {
    if (!this.movesOn || !this.deckCastSpot || this.act !== 'none' || this.warp) return false;
    const moved = distXZ(this.pos, this.deckCastSpot);
    if (this.deckY !== null) {
      if (moved >= 3.0 - 1e-6) {
        this.deckCastSpot = null;
        this.deckRelocFor = 0;
        return false;
      }
    } else if (distXZ(this.pos, P) >= (this.deckRelocFor < 1.5 - 1e-6 ? 8.5 : 4.5) && (moved >= 8.5 - 1e-6 || (moved >= 3.5 - 1e-6 && distXZ(this.pos, P) >= 8.5))) {
      this.deckRelocFor = 0;
      return false;
    }
    this.deckRelocFor += ctx.dt;
    if (this.deckRelocFor >= 2.5 - 1e-6) {
      this.deckCastSpot = null;
      this.deckRelocFor = 0;
      return false;
    }
    const G = this.ground!;
    let best: { x: number; z: number } | null = null;
    let bestScore = -Infinity;
    for (let i = 0; i < SORCERER_AI.bearings; i++) {
      const f = forwardFromYaw((i / SORCERER_AI.bearings) * Math.PI * 2);
      const len = G.reach(ctx, this.pos, f, 5.0);
      if (len < 3.0 - 1e-6) continue;
      const step = Math.min(len, 4.0);
      const x = this.pos.x + f.x * step, z = this.pos.z + f.z * step;
      if (!ctx.physics.lineOfSight({ x: this.pos.x, y: this.pos.y + 0.9, z: this.pos.z }, { x, y: this.pos.y + 0.9, z })) continue;
      const awayCast = Math.hypot(x - this.deckCastSpot.x, z - this.deckCastSpot.z);
      const dP = Math.hypot(x - P.x, z - P.z);
      const score = awayCast * 4 + len + (dP >= 4.5 && dP <= 15 ? 8 : -Math.abs(dP - 9));
      if (score > bestScore) { bestScore = score; best = f; }
    }
    // If no 3 m clear bearing exists OR blocked/stalled >= 0.8 s without advancing 1 m from cast spot -> warp to another deck spot!
    if (!best || (this.deckRelocFor >= 0.55 - 1e-6 && moved < 1.0)) {
      let to = this.warpSpot(ctx, P, SORCERER.fan.near) ?? this.warpSpot(ctx, P, 4) ?? (this.deckY !== null ? this.deckWarpFallback(ctx, P) : null);
      if (!to || distXZ(to, this.deckCastSpot) < 3.0) {
        let farBest: Vec3 | null = null, farScore = -Infinity;
        for (const r of [5, 7, 3.5, 9]) {
          for (let i = 0; i < 16; i++) {
            const f = forwardFromYaw((i / 16) * Math.PI * 2);
            const x = this.pos.x + f.x * r, z = this.pos.z + f.z * r;
            if (G.at(ctx, x, z) === null || G.parted(this.pos, { x, z })) continue;
            const dCast = Math.hypot(x - this.deckCastSpot.x, z - this.deckCastSpot.z);
            if (dCast < 3.0) continue;
            const fg = this.floor(ctx, x, z);
            const cand = { x, y: Math.min(fg + (this.deckY !== null ? 0 : this.raiseOver(fg)) + SORCERER.height, this.ceilingAt(ctx, x, z, fg)), z };
            const sc = (this.cameraRaysClear(ctx, cand) ? 50 : 0) + (this.sees(ctx, x, z, P) ? 25 : 0) + dCast;
            if (sc > farScore) { farScore = sc; farBest = cand; }
          }
          if (farBest && farScore >= 50) break;
        }
        to = farBest;
      }
      if (to) {
        this.stats.deckWarps++;
        this.vanish(ctx, to);
        return true;
      }
    }
    if (best) {
      this.go(best, SORCERER.fly);
      return true;
    }
    return this.deckGlide(ctx, P);
  }
  /** Tangential gallery glide (Lead f47d5892 Cause B, deckY only): when cornered with no >=2 m away-bearing, take the best >=1 m bearing along the gallery. */
  private deckGlide(ctx: SimContext, P: Vec3): boolean {
    const G = this.ground!;
    if (ctx.time < this.deckCruiseUntil && this.heading && (this.deckCruiseUntil - ctx.time > 0.55 || Math.hypot(this.vel.x, this.vel.z) >= 0.8) && G.reach(ctx, this.pos, this.heading, 1.0) >= 1.0 - 1e-6) {
      this.go(this.heading, SORCERER.fly * 0.85);
      return true;
    }
    let best: { x: number; z: number } | null = null;
    let bestScore = -Infinity;
    const dxP = P.x - this.pos.x, dzP = P.z - this.pos.z, dP = Math.hypot(dxP, dzP) || 1;
    for (let i = 0; i < SORCERER_AI.bearings; i++) {
      const f = forwardFromYaw((i / SORCERER_AI.bearings) * Math.PI * 2);
      const len = G.reach(ctx, this.pos, f, 4.0);
      if (len < 1.0 - 1e-6) continue;
      const probe = Math.min(len, 2.0);
      if (!ctx.physics.lineOfSight({ x: this.pos.x, y: this.pos.y + 0.9, z: this.pos.z }, { x: this.pos.x + f.x * probe, y: this.pos.y + 0.9, z: this.pos.z + f.z * probe })) continue;
      const perp = Math.abs(f.x * (dzP / dP) - f.z * (dxP / dP));
      const away = -(f.x * (dxP / dP) + f.z * (dzP / dP));
      const sameDir = this.heading ? Math.max(0, f.x * this.heading.x + f.z * this.heading.z) : 0;
      const score = perp * 8 + away * 3 + len * 1.5 - (this.deckStillFor >= 0.9 - 1e-6 ? sameDir * 12 : 0);
      if (score > bestScore) { bestScore = score; best = f; }
    }
    if (!best) return false;
    this.deckCruiseUntil = ctx.time + 0.8;
    this.go(best, SORCERER.fly * 0.85);
    return true;
  }
  /** Unblocked return onto a built deck when astray near a rim/post (cures Seeds 1 & 2 west-rim (99.4, 518.4) 6.57 s freeze). */
  private returnToDeck(ctx: SimContext): void {
    const G = this.ground!;
    const goal = this.fightAt ?? this.post;
    if (!this.deckAnchor || distXZ(this.pos, this.deckAnchor) > 0.5) { this.deckAnchor = { ...this.pos }; this.astrayStuckFor = 0; }
    else this.astrayStuckFor += ctx.dt;
    if (this.flyTo(ctx, goal, SORCERER.fly, 0.5) && this.heading && this.astrayStuckFor < 0.35) return;
    let best: { x: number; z: number } | null = null;
    let bestSpot: Vec3 | null = null;
    let bestDist = Infinity;
    for (let i = 0; i < SORCERER_AI.bearings; i++) {
      const f = forwardFromYaw((i / SORCERER_AI.bearings) * Math.PI * 2);
      for (const step of [1.5, 2.5, 3.5]) {
        const x = this.pos.x + f.x * step;
        const z = this.pos.z + f.z * step;
        if (G.at(ctx, x, z) === null) continue;
        if (!ctx.physics.lineOfSight({ x: this.pos.x, y: this.pos.y + 0.9, z: this.pos.z }, { x, y: this.pos.y + 0.9, z })) continue;
        const dg = Math.hypot(x - goal.x, z - goal.z);
        if (dg < bestDist) {
          bestDist = dg;
          best = f;
          const fg = this.floor(ctx, x, z);
          bestSpot = { x, y: Math.min(fg + SORCERER.height, this.ceilingAt(ctx, x, z, fg)), z };
        }
        break;
      }
    }
    if (best && this.astrayStuckFor < 0.8) { this.go(best, SORCERER.fly); return; }
    const p = ctx.player;
    if (p?.alive()) {
      const to = this.warpSpot(ctx, p.pos, SORCERER.fan.near) ?? this.warpSpot(ctx, p.pos, 4) ?? this.deckWarpFallback(ctx, p.pos) ?? bestSpot;
      if (to) { this.astray = false; this.astrayStuckFor = 0; this.stats.deckWarps++; this.vanish(ctx, to); return; }
    }
    if (best) this.go(best, SORCERER.fly);
  }
  /** Last-resort deck warp when player stares straight into the shaft (no wholeOnScreen spot): any clear deck spot >= 4 m from P with LOS to P so he exits the overhead blind spot and casts a ground-warned ring. */
  private deckWarpFallback(ctx: SimContext, P: Vec3): Vec3 | null {
    const G = this.ground!;
    let best: Vec3 | null = null;
    let bestD = -1;
    for (const r of [9, 8, 7, 6, 5, 4.8, 3.5]) {
      for (let i = 0; i < 24; i++) {
        const f = forwardFromYaw((i * Math.PI) / 12);
        const x = P.x + f.x * r;
        const z = P.z + f.z * r;
        if (G.at(ctx, x, z) === null || G.parted(this.pos, { x, z })) continue;
        if (!this.sees(ctx, x, z, P)) continue;
        const fg = this.floor(ctx, x, z);
        const to = { x, y: Math.min(fg + SORCERER.height, this.ceilingAt(ctx, x, z, fg) - H), z };
        if (!this.cameraRaysClear(ctx, to)) continue;
        if (!ctx.physics.lineOfSight({ x, y: to.y + 1.55, z }, { x: P.x, y: P.y + 1.1, z: P.z })) continue;
        if (ctx.physics.querySolids(bodyBox({ pos: to, radius: R, height: H })).length > 0) continue;
        const d = distXZ(to, P);
        // Prefer spots in front of the player's camera so he lands on screen and casts immediately (e.g. at stair heads)
        const camFwd = forwardFromYaw(ctx.input.cameraYaw);
        const inFront = ((x - P.x) * camFwd.x + (z - P.z) * camFwd.z) / Math.max(0.5, d);
        const score = d + (inFront > 0.25 ? 50 : inFront * 10);
        if (score > bestD) { bestD = score; best = to; }
      }
    }
    return best;
  }
  /** Fallback when warpSpot finds no place on the deck: fly toward the farthest reachable deck bearing from P. */
  private deckFlyFar(ctx: SimContext, P: Vec3): void {
    const G = this.ground!;
    let best: { x: number; z: number } | null = null;
    let far = -1;
    for (let i = 0; i < SORCERER_AI.bearings; i++) {
      const f = forwardFromYaw((i / SORCERER_AI.bearings) * Math.PI * 2);
      const len = G.reach(ctx, this.pos, f, 8);
      if (len < 1.2) continue;
      const d = Math.hypot(this.pos.x + f.x * len - P.x, this.pos.z + f.z * len - P.z);
      if (d > far) { far = d; best = f; }
    }
    if (best) {
      this.deckCruiseUntil = ctx.time + 1.2;
      this.go(best, SORCERER.fly);
    }
  }
  /** Is there a clear line between him, hovering at x / z, and a player standing at `P`? Asked from the height at which he really hangs there, `low` m under
   *  his full one: over ground higher than the player's he sinks (SORCERER.near), and from up where he does not hang he saw over a bank that hid the player. */
  private sees(ctx: SimContext, x: number, z: number, P: Vec3, low?: number): boolean {
    const g = this.floor(ctx, x, z);
    // (in a warning he neither sinks nor rises: `level`. The way he moved before is left as it was)
    const dip = low ?? (!SORCERER.close ? 0 : this.act === 'charge' ? this.dip : this.dipOver(g, SORCERER.height, Math.hypot(x - P.x, z - P.z)));
    return ctx.physics.lineOfSight({ x, y: g + this.raiseOver(g) + SORCERER.height - dip + PALM, z }, { x: P.x, y: P.y + 1, z: P.z });
  }
  /** m he rises above ground `g` when the player stands high above it (hysteresis: on > 3.0 m, off < 2.0 m, 2.0 s dwell, 14 m safety cap). */
  private raiseOver(g: number): number {
    if (!this.highMode || this.aware !== 'alert' || !Number.isFinite(this.footing)) return 0;
    return clamp(this.footing - g, 0, 14);
  }
  /** m he hangs lower than `lift` over ground at the height `g`, with the player `away` m off (over the ground) from him (SORCERER.near). */
  private dipOver(g: number, lift: number, away: number): number {
    const N = SORCERER.near;
    if (!Number.isFinite(this.footing) || away >= (SORCERER.close ? N.within : N.before)) return 0;
    return clamp(g + lift - this.footing - N.over, 0, lift - Math.min(lift, N.clear));
  }
  /** TWO OF HIM KEEP APART: how much too near x / z is to another living sorcerer (m; 0 = far enough, or he is alone). */
  private crowd(ctx: SimContext, x: number, z: number): number {
    let most = 0;
    if (SORCERER.apart > 0) for (const a of this.others) if (a.alive() && !a.retired) most = Math.max(most, SORCERER.apart - Math.hypot(x - a.pos.x, z - a.pos.z));
    return most;
  }
  // ---- close (SORCERER.close)
  /** Every step: how long the player has been near him. */
  private stepClose(ctx: SimContext): void {
    const P = this.aware === 'alert' ? this.target(ctx) : null;
    this.nearFor = P && distXZ(this.pos, P) < CLOSE.leave.within ? this.nearFor + ctx.dt : 0;
  }
  /** The highest his feet may be where he is: his head stays clear of a roof over him. `g`: the floor there. */
  private ceiling(ctx: SimContext, g: number): number {
    return this.ceilingAt(ctx, this.pos.x, this.pos.z, g);
  }
  private ceilingAt(ctx: SimContext, x: number, z: number, g: number): number {
    const G = this.ground!;
    return Math.max(g, G.top(ctx, x, z) + G.room(ctx, x, z) - H - 0.1);
  }
  /** Is it time for his one dash out from under a player who stays near him? */
  private wantsOut(ctx: SimContext): boolean {
    return this.crowded() && ctx.time >= this.dartAt;
  }
  /** The player has stayed under him for a while, and nothing else is going on. */
  private crowded(): boolean {
    return this.nearFor >= CLOSE.leave.after - 1e-9 && this.act !== 'charge' && !this.throwing;
  }
  /** GIVING GROUND to a player who is too near: a few metres, slower than he runs, then he stays for a while. */
  private giveGround(ctx: SimContext, P: Vec3, d: number): void {
    const G = CLOSE.give;
    if (this.act === 'charge' || this.throwing) {
      this.gave = null;
      return this.takeWay(ctx, P, d, G.charging);
    }
    const v = Math.hypot(this.vel.x, this.vel.z);
    // (still carried by his dash, or by coming nearer: he brakes first)
    if (this.gave === null && (ctx.time < this.stayUntil || v > G.speed + 1e-6)) return this.go(null, 0);
    if (this.gave !== null) {
      this.gave += distXZ(this.pos, { ...this.gaveAt, y: 0 });
      this.gaveAt = { x: this.pos.x, z: this.pos.z };
      // (what he needs to stop is part of the way)
      if (this.gave + (v * v) / (2 * SORCERER_AI.accel) >= G.far) {
        this.endGive(ctx);
        return this.go(null, 0);
      }
    }
    this.takeWay(ctx, P, d, G.speed);
    if (!this.heading) return this.endGive(ctx); // (no way is better than where he is)
    if (this.gave !== null) return;
    this.gave = 0;
    this.gaveAt = { x: this.pos.x, z: this.pos.z };
  }
  /** One go is over, whatever ended it: he stops, and stays before the next. */
  private endGive(ctx: SimContext): void {
    if (this.gave === null) return;
    this.gave = null;
    this.stayUntil = ctx.time + Math.hypot(this.vel.x, this.vel.z) / SORCERER_AI.accel + CLOSE.give.hold;
  }

  /**
   * KEEPING HIS DISTANCE. While the distance suits him he drifts sideways at walking pace. Too near, too far or without a
   * clear line, he takes the bearing that mends it best. A player who gets under him is left behind in one committed DART:
   * away if there is room, else round and past him — so he is never cornered and never hangs over the player's head.
   * With SORCERER.close the distance is CLOSE's, too near he only gives ground (`giveGround`), and he dashes out seldom (`wantsOut`).
   */
  private keepAway(ctx: SimContext, P: Vec3): void {
    const G = this.ground!;
    const S = SORCERER;
    const band = S.close ? CLOSE : S;
    const d = distXZ(this.pos, P);
    if (ctx.time < this.dartUntil && this.heading && G.reach(ctx, this.pos, this.heading, 1) >= 1 - 1e-6) return this.go(this.heading, S.close ? CLOSE.leave.speed : S.dart.speed);
    if (this.dartUntil > -Infinity && ctx.time >= this.dartUntil) this.dartUntil = -Infinity;
    if (this.deckY === null && (S.close ? this.wantsOut(ctx) : d < S.dart.within && this.act !== 'charge' && ctx.time >= this.dartAt) && this.dart(ctx, P, d)) return;
    if (S.close) {
      this.dartUntil = -Infinity; // (a dash that met an edge is over: what follows is not flown at its speed)
      if (G.bank(ctx, this.pos.x, this.pos.z)) return this.takeWay(ctx, P, d, S.fly);
      if (d < SORCERER.keepMin) return this.giveGround(ctx, P, d);
      this.endGive(ctx);
    }
    const clear = this.sees(ctx, this.pos.x, this.pos.z, P);
    if (d >= band.keepMin && d <= band.keepMax && clear && !G.bank(ctx, this.pos.x, this.pos.z)) {
      // (crowded by the other one, he drifts to the side that leads away from him)
      if (this.crowd(ctx, this.pos.x, this.pos.z) > 0) {
        const t = { x: (this.pos.z - P.z) / d, z: -(this.pos.x - P.x) / d };
        this.side = this.crowd(ctx, this.pos.x + t.x, this.pos.z + t.z) <= this.crowd(ctx, this.pos.x - t.x, this.pos.z - t.z) ? 1 : -1;
      }
      // (cut off by the screen's edge, and farther off he would not be: there, so that his cast can be seen)
      const out = { x: (this.pos.x - P.x) / d, z: (this.pos.z - P.z) / d };
      const more = band.keepMax - 0.3 - d;
      if (more > 0 && !wholeOnScreen(ctx, this.pos) && wholeOnScreen(ctx, { x: this.pos.x + out.x * more, y: this.pos.y, z: this.pos.z + out.z * more }) && G.reach(ctx, this.pos, out, 1) >= 1 - 1e-6) return this.go(out, S.edge);
      for (const side of [this.side, -this.side as 1 | -1]) {
        const dir = { x: ((this.pos.z - P.z) / d) * side, z: (-(this.pos.x - P.x) / d) * side };
        if (G.reach(ctx, this.pos, dir, 1) < 1 - 1e-6) continue;
        this.side = side;
        return this.go(dir, S.drift);
      }
      return this.go(null, 0);
    }
    this.takeWay(ctx, P, d, S.fly);
  }
  /** At `speed` along the bearing that best mends his distance and his line to the player, chosen anew every SORCERER_AI.replan. */
  private takeWay(ctx: SimContext, P: Vec3, d: number, speed: number, nearest = 0): void {
    const G = this.ground!;
    const S = SORCERER.close ? CLOSE : SORCERER;
    const keepMin = Math.max(S.keepMin, nearest);
    if (ctx.time < this.planAt && this.heading && G.reach(ctx, this.pos, this.heading, 0.8) >= 0.8 - 1e-6) return this.go(this.heading, speed);
    this.planAt = ctx.time + SORCERER_AI.replan;
    G.round(ctx, this.pos, SORCERER_AI.look, () => this.chooseWay(ctx, P, d, speed, keepMin));
  }
  private chooseWay(ctx: SimContext, P: Vec3, d: number, speed: number, keepMin: number): void {
    const G = this.ground!;
    const S = SORCERER.close ? CLOSE : SORCERER;
    const look = SORCERER_AI.look;
    // (off a bank he should not be over he goes first of all, and down: every way that ends lower gains)
    const banked = G.bank(ctx, this.pos.x, this.pos.z);
    const here = G.top(ctx, this.pos.x, this.pos.z);
    const off = (q: number): number => (q < keepMin ? (keepMin - q) * 3 : q > S.keepMax ? (q - S.keepMax) * 2 : 0);
    const cost = (x: number, z: number): number => {
      const q = Math.hypot(x - P.x, z - P.z);
      return off(q) + (this.sees(ctx, x, z, P) ? 0 : 8) + (G.bank(ctx, x, z) ? 8 + 2 * (G.top(ctx, x, z) - here) : 0) + this.crowd(ctx, x, z) * 1.5;
    };
    // THE LEAST each way can cost, wherever it ends: its turn, and his distance where it is best along it. (No way ends over a bank unless he comes off
    // one, and nothing else takes away from a cost.) -Infinity: it is walked in any case, in its turn (`Ground.known`)
    const bounded = !banked && !G.homeward && G.deckY === null;
    const ways: { i: number; f: Vec3; turn: number; from: number }[] = [];
    for (let i = 0; i < SORCERER_AI.bearings; i++) {
      const f = forwardFromYaw((i / SORCERER_AI.bearings) * Math.PI * 2);
      const turn = this.heading ? (1 - (this.heading.x * f.x + this.heading.z * f.z)) * 1.5 : 0;
      let from = -Infinity;
      if (bounded && G.known(this.pos, f, look)) {
        const t = clamp((P.x - this.pos.x) * f.x + (P.z - this.pos.z) * f.z, 0, look);
        const near = Math.hypot(this.pos.x + f.x * t - P.x, this.pos.z + f.z * t - P.z);
        const far = Math.max(d, Math.hypot(this.pos.x + f.x * look - P.x, this.pos.z + f.z * look - P.z));
        from = (far < keepMin ? off(far) : near > Math.max(keepMin, S.keepMax) ? off(near) : 0) + turn - 1e-9; // (a hair for the rounding)
      }
      ways.push({ i, f, turn, from });
    }
    ways.sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : a.i - b.i));
    let best: { x: number; z: number } | null = null;
    let least = Infinity;
    let first = -1; // (of two that cost the same the first bearing wins, whichever was walked first)
    for (const { i, f, turn, from } of ways) {
      if (from > least) break;
      const len = G.reach(ctx, this.pos, f, look);
      if (len < 0.8) continue;
      // (never a way that leads in under the player's nose; a change of course costs a little, so he does not dither)
      const x = this.pos.x + f.x * len;
      const z = this.pos.z + f.z * len;
      const q = Math.hypot(x - P.x, z - P.z);
      if (bounded && off(q) + turn - 1e-9 > least) continue; // (lost already: his line to the player is not asked)
      const c = cost(x, z) + (q < SORCERER_AI.tooClose ? 10 : 0) + turn;
      if (c > least || (c === least && i > first)) continue;
      least = c;
      first = i;
      best = { x: f.x, z: f.z };
    }
    // (with the player near, the best way is taken even when it gains nothing: along the edge of his ground, not hanging at it)
    if (best && (banked || d < keepMin - 1 || least < cost(this.pos.x, this.pos.z) - 0.3)) this.go(best, speed);
    else this.go(null, 0);
  }
  /** One committed dart to wherever, within its reach, leaves the player farthest behind. */
  private dart(ctx: SimContext, P: Vec3, d: number): boolean {
    const D = SORCERER.close ? CLOSE.leave : SORCERER.dart;
    let best: { x: number; z: number } | null = null;
    let most = d + 2;
    let far = 0;
    for (let i = 0; i < SORCERER_AI.bearings; i++) {
      const f = forwardFromYaw((i / SORCERER_AI.bearings) * Math.PI * 2);
      const len = this.ground!.reach(ctx, this.pos, f, D.reach);
      if (len < 3) continue;
      const x = this.pos.x + f.x * len;
      const z = this.pos.z + f.z * len;
      // (round him rather than over his head, when there is a choice)
      const t = clamp((P.x - this.pos.x) * f.x + (P.z - this.pos.z) * f.z, 0, len);
      const pass = Math.hypot(this.pos.x + f.x * t - P.x, this.pos.z + f.z * t - P.z);
      // (his one dash out never leads through the player: cornered, he stays and takes the blow)
      if (SORCERER.close && d > 0.5 && t > 0 && pass < 1.5) continue;
      const v = Math.hypot(x - P.x, z - P.z) - (d > 2.5 && pass < 2.5 ? 12 : 0) - (this.sees(ctx, x, z, P) ? 0 : 6) - this.crowd(ctx, x, z);
      if (v <= most) continue;
      most = v;
      best = { x: f.x, z: f.z };
      far = len;
    }
    if (!best) return false;
    this.dartFor(ctx, best, far);
    this.stats.darts++;
    return true;
  }
  /** Fly toward `to` as directly as his ground allows; true when there, or when no nearer point can be flown to. */
  private flyTo(ctx: SimContext, to: Vec3, speed: number, arrive: number): boolean {
    const d = distXZ(this.pos, to);
    if (d <= arrive) return true;
    let best: { x: number; z: number } | null = null;
    let least = d - 0.2;
    const straight = yawToward(this.pos, to);
    for (const off of [0, 25, -25, 50, -50, 75, -75]) {
      const f = forwardFromYaw(straight + deg(off));
      const len = this.ground!.reach(ctx, this.pos, f, Math.min(d, SORCERER_AI.look));
      const q = Math.hypot(this.pos.x + f.x * len - to.x, this.pos.z + f.z * len - to.z);
      if (q >= least) continue;
      least = q;
      best = { x: f.x, z: f.z };
    }
    if (!best && this.astray) {
      // (blown over a bank, water or trunk outside his battle ground: G.reach refuses every step there, so fly straight back past whatever clears solids)
      for (const off of [0, 25, -25, 50, -50, 75, -75]) {
        const f = forwardFromYaw(straight + deg(off));
        if (ctx.physics.querySolids(bodyBox({ pos: { x: this.pos.x + f.x, y: this.pos.y, z: this.pos.z + f.z }, radius: R, height: H })).length === 0) {
          best = { x: f.x, z: f.z };
          break;
        }
      }
    }
    if (!best) return true;
    this.go(best, Math.min(speed, d / Math.max(ctx.dt, 1e-3)));
    this.wantYaw = yawOf({ x: best.x, y: 0, z: best.z });
    return false;
  }
  private investigate(ctx: SimContext, searching: boolean): void {
    const at = searching ? (this.lastKnown ?? this.post) : (this.stim ?? this.pos);
    if (!searching && this.pauseT > 0) {
      this.pauseT -= ctx.dt;
      this.stateT = 0;
      this.wantYaw = yawToward(this.pos, at);
      return;
    }
    if (!this.arrived) {
      // (standing at his post, or hanging there, he only turns and looks; aloft he goes to see)
      if (this.onWay() || this.hangs() || !this.aloft() || this.flyTo(ctx, at, NINJA.investigateSpeed, 6)) {
        this.arrived = true;
        this.lookT = 0;
        this.lookBase = yawToward(this.pos, at);
        if (!searching) this.stateT = 0;
      }
    } else {
      this.lookT += ctx.dt;
      this.wantYaw = this.lookBase + Math.sin((this.lookT / SORCERER_AI.lookSweep) * Math.PI) * deg(SORCERER_AI.lookSweepDeg);
    }
    if (searching ? this.stateT >= NINJA.searchTime : this.arrived && this.stateT >= NINJA.suspiciousTime) this.becomeUnaware(ctx);
  }
  private idle(ctx: SimContext): void {
    // home: straight there when the way is open, else back along the way he came (every point of it was flown)
    if (this.trail.length) {
      const home = this.way?.end ?? this.post; // (from the way's end he glides home)
      if (this.ground!.open(ctx, this.pos, home)) this.trail.length = 1;
      const to = this.trail[this.trail.length - 1];
      const d = distXZ(this.pos, to);
      const last = this.trail.length === 1;
      if (d > (last ? 0.05 : 0.4)) {
        const dir = { x: (to.x - this.pos.x) / d, z: (to.z - this.pos.z) / d };
        // (the last metre is closed to him, as when his place lies at the corner of a roof and the way there cuts it: he comes down here, and
        // waits here from now on. He hung beside it for good)
        // (and wherever he has got no farther for a second)
        const shut = last && d < 1 && this.ground!.reach(ctx, this.pos, dir, d) < d - 1e-6;
        this.held = Math.hypot(this.vel.x, this.vel.z) < 0.05 ? this.held + ctx.dt : 0;
        if ((shut || this.held > 1) && !this.way && !this.perched && this.ground!.at(ctx, this.pos.x, this.pos.z) !== null) {
          this.held = 0;
          Object.assign(this.post, { x: this.pos.x, y: this.floor(ctx, this.pos.x, this.pos.z), z: this.pos.z });
          this.trail.length = 0;
          this.go(null, 0);
          return;
        }
        this.go(dir, last ? Math.min(SORCERER.drift, d * 4) : SORCERER.drift);
        this.wantYaw = yawOf({ x: dir.x, y: 0, z: dir.z });
        return;
      }
      this.trail.pop();
      if (!last) return;
      this.pos.x = home.x;
      this.pos.z = home.z;
      this.vel.x = this.vel.z = 0;
      if (this.way) {
        this.crossed = false;
        this.over = this.way.len;
        this.pace = 0;
        return;
      }
    }
    if (!this.route || this.perched) {
      this.wantYaw = this.postYaw;
      return;
    }
    if (this.routePause > 0) {
      this.routePause -= ctx.dt;
      if (this.routePause <= 0) this.routeIdx = (this.routeIdx + 1) % this.route.length;
    } else if (this.flyTo(ctx, this.route[this.routeIdx], NINJA.patrolSpeed, 0.3)) this.routePause = SORCERER_AI.patrolPause;
  }

  // ---------------------------------------------------------------- body
  private fly(ctx: SimContext): void {
    const dt = ctx.dt;
    const G = this.ground!;
    G.afoot = this.lift < AFOOT;
    G.homeward = this.aware === 'unaware';
    const roofed = Number.isFinite(G.room(ctx, this.pos.x, this.pos.z));
    G.head = roofed ? this.pos.y - G.top(ctx, this.pos.x, this.pos.z) + H + 0.05 : null;
    // (struck, he is carried: the shove dies away by itself)
    const want = this.struck ? { x: 0, z: 0 } : this.wish;
    const rate = (this.struck && this.act !== 'charge' ? SORCERER.shove / this.struckFor : SORCERER_AI.accel) * dt;
    const dx = want.x - this.vel.x;
    const dz = want.z - this.vel.z;
    const l = Math.hypot(dx, dz);
    this.vel.x = l <= rate ? want.x : this.vel.x + (dx / l) * rate;
    this.vel.z = l <= rate ? want.z : this.vel.z + (dz / l) * rate;
    const step = Math.hypot(this.vel.x, this.vel.z) * dt;
    if (step > 0) {
      const dir = { x: (this.vel.x * dt) / step, z: (this.vel.z * dt) / step };
      // no step over any of his lines, whatever carries him; from a place he should not be in, any step is allowed
      const nx = this.pos.x + this.vel.x * dt, nz = this.pos.z + this.vel.z * dt;
      const backOnDeck = this.deckY === null || G.at(ctx, nx, nz) !== null || Math.hypot(nx - this.post.x, nz - this.post.z) < Math.hypot(this.pos.x - this.post.x, this.pos.z - this.post.z);
      const crossesOut = !this.offSeason(ctx, this.pos.x, this.pos.z) && this.offSeason(ctx, nx, nz);
      const may = !crossesOut && ((this.windowLeft > 0 && ctx.physics.querySolids(bodyBox({ pos: { x: nx, y: this.pos.y, z: nz }, radius: R, height: H })).length === 0) || G.reach(ctx, this.pos, dir, step) >= step - 1e-9 || (this.astray && backOnDeck && ctx.physics.querySolids(bodyBox({ pos: { x: nx, y: this.pos.y, z: nz }, radius: R, height: H })).length === 0) || (G.at(ctx, this.pos.x, this.pos.z) === null && this.aware === 'unaware'));
      if (may) {
        this.pos.x += this.vel.x * dt;
        this.pos.z += this.vel.z * dt;
        if (this.aware !== 'unaware' && !this.route) this.crumb();
      } else this.vel.x = this.vel.z = 0;
    }
    // (out from under the roof his post lies under: he cannot fly in again, so from now on he waits here beside it)
    if (roofed && !this.way && !this.perched && !Number.isFinite(G.room(ctx, this.pos.x, this.pos.z)) && Number.isFinite(G.room(ctx, this.post.x, this.post.z))) {
      Object.assign(this.post, { x: this.pos.x, y: this.floor(ctx, this.pos.x, this.pos.z), z: this.pos.z });
      this.trail.length = 0;
    }
    // up into the air when he is roused, down again only at his post; the ground under him is followed smoothly
    const up = SORCERER.calmAloft || this.perched || this.way !== null || (!this.keeps && (this.aware === 'alert' || this.aware === 'searching' || this.trail.length > 0));
    const floored = this.struck === 'stagger' || this.struck === 'down';
    if (!floored) this.lift = clamp(this.lift + (up ? SORCERER.takeOff : -SORCERER_AI.climb) * dt, 0, SORCERER.height);
    if (this.hangs()) this.vel.y = this.climbTo(this.post.y, SORCERER.takeOff * dt, SORCERER_AI.climb * dt) / dt;
    else this.level(ctx);
    this.turn(dt);
  }
  private turn(dt: number): void {
    this.yaw = wrapAngle(dampAngle(this.yaw, this.wantYaw, NINJA.turnRate, dt));
    if (this.aware === 'unaware' && Math.abs(wrapAngle(this.yaw - this.wantYaw)) < 1e-3) this.yaw = this.wantYaw;
  }
  /** Where the player last stood: a fighter on a rock is out of his reach as one on the ground is. */
  /** Walkable high built floor height if spawned on a deck/gallery above terrain + FLIGHT.low; null on terrain. */
  private deckY: number | null = null;
  /** s on a built deck with a cast due and neither casting nor moving (Lead d3566c01). */
  private deckStuckFor = 0;
  /** s on a built deck with a cast due and none begun, whatever the reason (4 s outer limit, Lead d3566c01). */
  private deckIdleFor = 0;
  /** s unobscured by solids on a deck while outside the player's camera frame (3 s before off-frame charge allowed, Lead 03348d23). */
  private deckOffScreenFor = 0;
  private astrayStuckFor = 0;
  private ringStreak = 0;
  /** Outermost safety-net clock (Captain 0b119d4b): alert + player on ground + neither new cast nor >1 m move for 4 s -> break & warp. */
  private safetyAnchor: Vec3 | null = null;
  private safetyFor = 0;
  /** Outermost cast-only clock (Lead cf943f3e): alert + player alive, no cast begun for 8 s even while moving -> break & warp. */
  private safetyCastFor = 0;
  private safetyLastCasts = 0;
  /** Gallery circling anchor & dwell outside a cast (keeps moving, <= ~3 s per spot). */
  private deckAnchor: Vec3 | null = null;
  private deckStillFor = 0;
  /** True on a built deck (`deckY !== null`) or in a battle with `acts` (garden battles, Lead f3e91cdf); false for all other ground sorcerers. */
  private movesOn = false;
  /** Cached battle reference when in a battle with `acts` and ground (0 battleOf calls/step, Lead d4735fa5). */
  private seasonBattle: Battle | null = null;
  /** (Lead c52c6a2b / f3e91cdf) Where he last cast; must move >= 3 m (or warp) before beginning the next charge, capped at 2.5 s. */
  private deckCastSpot: Vec3 | null = null;
  private deckRelocFor = 0;
  /** (Lead 25027a43, open-ground garden `acts` only) Remaining seconds of the 2.0 s low sword window after a cast. */
  private windowLeft = 0;
  private windowSpot: Vec3 | null = null;
  private windowTotal = 0;
  private windowHpStart = 0;
  private windowCapped = false;
  private windowBestDist = Infinity;
  private windowStallFor = 0;
  private windowReached = false;
  private windowElevated = false;
  /** (Lead 831a196f + e4e2cff6 + 97ec39ac, garden acts only) Shared StallClock + Step 2/3 state. */
  private stallClock = new StallClock();
  private step2At = -Infinity;
  private step3Cast = false;
  private step3Hits = 0;
  private step3Rain: Rain | null = null;
  private roomWarpAt = -Infinity;
  /** True while vanishing for pre-charge room with the shared turn & throw token held (Lead 324db649). */
  private roomWarpPending = false;
  /** (Lead 126e337f, deckY only) s blocked (vel < 0.3) while holding a heading -> pick fresh deckGlide bearing at 0.6 s. */
  private deckBlockedFor = 0;
  private deckCruiseUntil = -Infinity;
  private footing = -Infinity;
  private raised = 0;
  /** High-perch follow mode (Lead 9af82bb9): on > 3.0 m above his ground, off < 2.0 m, 2.0 s dwell, 14 m safety cap. */
  private highMode = false;
  private highModeAt = -Infinity;
  /** s he has made no headway on his way home */
  private held = 0;
  /** m he hangs lower than that, near a player who stands well below the ground under him (SORCERER.near); 0 on level ground */
  private dip = 0;
  /** To his height over the ground under him, or over the player's footing when that is a little higher (FLIGHT.follow); lower when
   *  the player is near and stands so far below that no throw would reach him (SORCERER.near). */
  private level(ctx: SimContext): void {
    const dt = ctx.dt;
    const p = ctx.player;
    if (this.aware !== 'alert') {
      this.footing = -Infinity;
      this.highMode = false;
    } else if (p?.alive() && p.view().grounded) this.footing = p.pos.y;
    const g = this.floor(ctx, this.pos.x, this.pos.z);
    // (in the last of a charge neither changes: he only follows the ground)
    const settled = this.act === 'charge' && warningOf(this.spell) - this.actT <= SORCERER_AI.settled;
    // High-perch follow (Lead 9af82bb9): hysteresis on > 3.0 m, off < 2.0 m, 2.0 s dwell, 14 m safety cap; frozen during charge.
    if (SORCERER.close) {
      if (this.act !== 'charge') {
        const above = Number.isFinite(this.footing) ? this.footing - g : -Infinity;
        if (ctx.time - this.highModeAt >= 2.0 - 1e-6) {
          if (!this.highMode && above > 3.0) { this.highMode = true; this.highModeAt = ctx.time; }
          else if (this.highMode && above < 2.0) { this.highMode = false; this.highModeAt = ctx.time; }
        }
        const aimRaise = this.lift > 1 ? this.raiseOver(g) : 0;
        this.raised = damp(this.raised, aimRaise, 8, dt);
      }
    } else {
      this.raised = damp(this.raised, this.lift > 1 ? clamp(this.footing - g, 0, FLIGHT.follow) : 0, 8, dt);
    }
    // (nor does his height over the ground change while his warning runs, the lead: what the player must never see again is him dropping while he charges)
    if (!SORCERER.close ? !settled : this.act !== 'charge') {
      const aim = this.aware === 'alert' && p?.alive() ? this.dipOver(g, this.lift, distXZ(p.pos, this.pos)) : 0;
      const eased = damp(this.dip, aim, 8, dt);
      // (never ahead of him: he sinks and climbs only so fast, and what he still had to go would shift him in the last of a charge)
      const off = g + this.raised + this.lift - this.under - this.pos.y;
      if (eased > this.dip) this.dip = Math.max(this.dip, Math.min(eased, off + SORCERER_AI.climb * dt));
      else this.dip = Math.min(this.dip, Math.max(eased, off - SORCERER.takeOff * dt));
    }
    // (never into a roof: under one he hangs as much lower as it takes)
    const winApproach =
      this.windowLeft > 0 &&
      this.windowSpot !== null &&
      this.windowElevated &&
      (distXZ(this.pos, this.windowSpot) > 1.2 ||
        ctx.physics.querySolids(bodyBox({ pos: { x: this.pos.x, y: this.windowSpot.y + 0.5, z: this.pos.z }, radius: R + 0.15, height: H })).length > 0);
    const free = this.windowLeft > 0 ? Math.max(g, this.windowSpot ? this.windowSpot.y : g) + (winApproach ? 1.8 : 0.5) : g + this.raised + this.lift - this.dip;
    const ceilBase = this.windowLeft > 0 && this.windowSpot ? Math.max(g, this.windowSpot.y) : this.movesOn && this.deckY === null ? Math.max(g, ctx.physics.groundHeight(this.pos.x, this.pos.z, this.pos.y + 0.5).y) : g;
    const y = winApproach ? free : Math.min(free, Math.max(this.windowLeft > 0 ? ceilBase + 0.5 : -Infinity, this.ceiling(ctx, ceilBase)));
    this.under = free - y;
    let rise = clamp(y - this.pos.y, -SORCERER_AI.climb * dt, SORCERER.takeOff * dt);
    if (this.windowLeft > 0 && rise < 0 && ctx.physics.querySolids(bodyBox({ pos: { x: this.pos.x, y: this.pos.y + rise, z: this.pos.z }, radius: R, height: H })).length > 0) rise = 0;
    this.pos.y += rise;
    this.vel.y = Math.abs(rise) < 1e-9 ? 0 : rise / dt;
  }
  /** The ground (or a low solid he passes over) at x / z. */
  private floor(ctx: SimContext, x: number, z: number): number {
    if (this.deckY !== null) return Math.max(ctx.physics.groundHeight(x, z, this.deckY + FLIGHT.low).y, this.deckY);
    const y = ctx.physics.groundHeight(x, z, ctx.physics.terrainHeight(x, z) + FLIGHT.low).y;
    if (!SORCERER.overWater) return y;
    const w = this.ground ? this.ground.water(ctx, x, z) : ctx.physics.waterAt(x, z); // (`ground` comes after his post's floor)
    return Math.max(y, w?.surfaceY ?? y);
  }
  private crumb(): void {
    if (!this.trail.length) this.trail.push({ ...this.post });
    if (distXZ(this.trail[this.trail.length - 1], this.pos) < SORCERER_AI.crumb) return;
    // (a loop in the way he came is cut short)
    const back = this.trail.findIndex((q) => distXZ(q, this.pos) < SORCERER_AI.crumb * 0.6);
    if (back >= 0) this.trail.length = back + 1;
    else this.trail.push({ ...this.pos });
  }
  /** Dead: he falls out of the sky and lies where he lands. */
  private fall(ctx: SimContext): void {
    if (this.landed || this.finished) {
      this.deadTime += ctx.dt;
      this.landed = true;
      return;
    }
    this.vel.y = applyGravity(this.vel.y, ctx.dt);
    const body: Body = { pos: this.pos, vel: this.vel, radius: R, height: H };
    const c = ctx.physics.moveAndCollide(body, ctx.dt, { wasGrounded: false, stepHeight: 0, snapDown: 0 });
    if ((c.capStop || (c.grounded && isUnstandableTop(c.groundSolid))) && offTrunkTop(c, body, ctx, { home: this.fightAt ?? this.post, shut: closedGround(ctx.physics, this) })) return;
    // (over water he comes to rest on the surface, where the player can see that he is dead)
    const w = ctx.physics.waterAt(this.pos.x, this.pos.z);
    const afloat = !!w && w.depth > 0.3 && this.pos.y <= w.surfaceY;
    if (afloat) this.pos.y = w.surfaceY;
    if (afloat || c.grounded || this.pos.y < ctx.level.bounds.min.y) {
      this.landed = true;
      this.vel = { x: 0, y: 0, z: 0 };
    }
  }

  // ---------------------------------------------------------------- view
  private currentAnim(): AnimState {
    if (this.dead) return this.finished && this.deadTime < REWARD.finisher.duration ? 'finished' : 'dead';
    if (this.struck === 'down') return this.struckT < KNOCKDOWN.down ? 'knockdown' : 'getUp';
    // (a light blow does not keep the spell from leaving him, and must not look as if it had)
    const casts = this.act === 'cast' || this.pose > 0 || this.throwing !== null;
    if (this.struck && (this.hard || !casts)) return this.hard ? 'stagger' : 'hurt';
    if (casts) return 'cast';
    if (this.lift > 0) return 'levitate';
    if (this.aware === 'suspicious') return 'suspicious';
    if (this.vel.x || this.vel.z) return 'walk';
    return this.rests ? 'sit' : 'idle';
  }
  private updateAnim(dt: number): void {
    const a = this.currentAnim();
    this.animTime = a === this.anim ? this.animTime + dt : 0;
    this.anim = a;
  }
  view(): CharacterView {
    const posing = this.act === 'charge' && (this.pose > 0 || this.throwing !== null); // (his fireballs go into the cage)
    const charging = !this.dead && this.act === 'charge' && !posing;
    const leaving = !this.dead && (this.act === 'cast' || posing);
    const fanIn = this.fanIn();
    // (with more than one throw into a cage, its staff fills anew for the next)
    const again = fanIn !== null && this.fire.cage!.fans < SORCERER.cage.fans.most ? clamp(1 - fanIn / SORCERER.cage.fans.every, 0, 1) : null;
    const filled = charging ? clamp(this.actT / warningOf(this.spell), 0, 1) : 0;
    const marks = this.fire.rainMarks();
    const t = leaving ? clamp(posing ? 1 - this.pose / SORCERER.release : this.actT / this.poseFor, 0, 1) : (again ?? filled);
    return {
      id: this.id,
      kind: 'ninja',
      ninjaClass: 'sorcerer',
      pos: { ...this.pos },
      vel: { ...this.vel },
      yaw: this.yaw,
      anim: this.anim,
      animTime: this.animTime,
      animProgress: this.dead ? clamp(this.deadTime / NINJA.corpseTime, 0, 1) : this.struck ? clamp(this.struckT / this.struckFor, 0, 1) : t,
      comboIndex: 0,
      charge: 0,
      grounded: this.dead ? this.landed : this.lift <= 0,
      wallNormal: null,
      climbDir: null,
      height: H,
      hp: this.health.hp,
      maxHp: this.health.max,
      invulnerable: false,
      ...(this.warp ? { presence: this.presence } : {}),
      ...(marks.length ? { rainMarks: marks } : {}),
      hitFlash: this.health.flash01,
      awareness: this.aware,
      hidden: false,
      aim: null,
      targetId: this.aware === 'alert' && !this.dead ? this.playerId : null,
      finishable: this.finishable(),
      wounded: this.wounded(),
      ...(charging && !this.warp && (fanIn === null || fanIn <= SORCERER.charge) ? { telegraph: 'fire' as const } : {}),
      // (ONLY in a cast: between two spells there is nothing to show, and nothing is published)
      ...((charging || leaving) && this.spell
        ? { castPattern: this.spell, castPhase: leaving ? ('release' as const) : ('charge' as const), castT: t, ...(this.castAt ? { castAim: yawToward(this.pos, this.castAt) } : {}) }
        : this.windowLeft > 0
          ? {
              castPhase: 'land' as const,
              castT: clamp(1 - this.windowLeft / 2.0, 0, 1),
              ...(this.windowReached ? { exposed: true, exposedLeft: this.windowLeft } : {}),
            }
          : {}),
    };
  }
}

export const createSorcerer = (spawn: EnemySpawn, _level: Level, deps: EnemyDeps): SorcererActor => new SorcererActor(spawn, deps);
export const isSorcerer = (a: Actor): a is SorcererActor => a instanceof SorcererActor;
