/** Distance (m) past her ground's edge beyond which mid-air lights dispel visibly under keepsToGround (Lead 4b5a2564). */
const LIGHT_EDGE_MARGIN = 3.0;
// THE SORCERESS (ninja class 'sorceress'), a mini-boss. The user: "it can deflect some of your shurikens, and fireballs with a magic
// shield so you need to wait for the shield to drop after your first throw or attack while its attacking. However, if you run up and
// jump to attack it, it works just fine."
//
//   She fights as the sorcerer does (his height, his distances, his opening, his way of giving ground), with one new question, THE SHIELD: her WARD
//   (spells.ts `Ward`) is up as the fight begins and turns whatever is thrown. A blow of his blade costs her its damage, breaks it and does not move
//   her; for 2 s she is open, and THE NEXT HIT, thrown or struck, lands and WARPS her to another place of her ground, in his picture
//   (sorcerer/warp.ts), where the shield is up again. If none comes it is up again where she is.
//   Her spells: THREE LIGHTS that fly to where his chest is, hang there and come back (from half her health down every other cast is of SIX: two fans of
//   three, the second through the gaps of the first); to one who stands under her, THE BURST; and, 8 s into the fight and then every 12 s at most, THE
//   PETAL TSUNAMI (spells.ts `Tsunami`). Only the blade breaks her shield.
//   No sight of him for 3 s warps her too. A charge under way waits for the warp and runs on from where she arrives; the wave does not wait.
//   While he is in BERSERK (shared/berserkRespect.ts) she gives ground and begins nothing.
//   With EnemySpawn.fightAt she waits and casts high up at `pos` (stage 'perch'), COMES DOWN once ('down', 2 s or more) and stays down ('ground').
//   IN A HEART BATTLE (shared/battle.ts, shared/turn.ts) she takes her turn, keeps to its ground and stands by until her act; as its keeper she may ENTER
//   in three warps (`enter`, `skipEnter`). None of it runs in a level without battles.
//
// Written anew after sorcerer.ts, whose pieces are private (so that the two can be brought together later): perceive, know, setAwareness, notice,
// shout, target, learnFromHit, strikeByDive, rebook, the tail of tryCast, settleTurn, takeWay, giveGround, dart, flyTo, fly, fall.
// Left out here: his patrol, posts under a roof, two of him keeping apart, his hanging lower near a player who stands far below.
import type { Actor, Battle, AnimState, Awareness, CharacterView, EnemySpawn, HitInfo, Level, SimContext } from '../../core/contract';
import { BODY_SIZE } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { boxContains, clamp, dampAngle, dist3, distXZ, forwardFromYaw, lerp, rightFromYaw, Rng, wrapAngle, yawOf } from '../../core/math';
import { bodyBox, type Body } from '../../core/physics';
import { ARCHER_AI, shotBookFor } from '../archer';
import { maySlot, noteArrow, stampEligible, type Eligibility, type PressureArcher, type PressureFacts } from '../archer/pressure';
import { DROP_HIT_KIND, dropNumbers } from '../combat/drop';
import { NinjaActor, squadFor, type Squad } from '../enemies';
import { battleOf, keepsToEdge, closedGround, edgeBetween, heldGround, onGround, standsBy, struckStandingBy, wrongSide } from '../shared/battle';
import { onActiveGround } from '../shared/battle';
import { StallClock } from '../shared/stallClock';
import { BERSERK_RESPECT, BerserkRespect, inBerserk, type Respect } from '../shared/berserkRespect';
import { deliverHit, EVADED, Health, isThrownHit, makeHit, NO_HIT, scaledHp, type HitResultEx } from '../shared/damage';
import { bossHoldsAlliesAt, classVariance, isEnemyActor, type AlertReason, type EnemyActor, type EnemyDeps } from '../shared/enemy';
import { applyGravity, isUnstandableTop, offTrunkTop } from '../shared/kinematics';
import { inFrame, canHear, canSee, detectionRate, isPhased, isStealthAttempt } from '../shared/perception';
import { bodyNearby } from '../shared/rest';
import { chestOf, isStairGuard, yawToward } from '../shared/targeting';
import { AMBUSH, DROP, NINJA, STEALTH } from '../shared/tuning';
import { CLOSE, FLIGHT, Ground, isSorcerer, SORCERER, SORCERER_AI } from '../sorcerer';
import { Crossing } from '../sorcerer/flight';
import { inGlade, nearShrine, wholeOnScreen } from '../sorcerer/spells';
import { beginWarp, cancelWarp, pickWarpSpot, stepWarp, WARP, warpPresence, type WarpState } from '../sorcerer/warp';
import { burst, Carry, isBlade, leavesAt, Light, releaseTime, SixHits, SORCERESS, Tsunami, Ward, type SorceressSpell, type WardState } from './spells';

const R = BODY_SIZE.ninja.radius;
const H = BODY_SIZE.ninja.height;
const deg = (d: number) => (d * Math.PI) / 180;
/** s to either side of a light's arrival that the squad's schedule keeps free for it. */
const LANDS = 0.1;
/** m her chest is over her feet: the middle of the burst's ball */
const MIDDLE = H / 2;
/** Warps in one spell that its turn's time limit allows for. */
const WARPS = 4;

/** Her entrance under way: where its warps end (the last: where she fights), which of them is next or under way, and s she still hangs before it. */
interface Entrance {
  from: Vec3;
  to: Vec3;
  t: number;
  dur: number;
}

/** charge: the lights gather · cast: they leave · draw: the ward draws in for the burst · wave: the tsunami, from its swelling until it has broken */
type Act = 'none' | 'charge' | 'cast' | 'draw' | 'wave';
export type SorceressStage = 'perch' | 'down' | 'ground';
export interface SorceressDebug {
  act: Act;
  actT: number;
  stage: SorceressStage;
  ward: WardState;
  /** s until her broken shield is up again (0: it is) */
  wardLeft: number;
  /** what she is doing about his Berserk */
  respect: Respect;
  awareness: Awareness;
  /** her own lights in the air */
  lights: number;
  lift: number;
  restLeft: number;
  stillLeft: number;
  gone: boolean;
  waiting: string | null;
}

const LIVE = new WeakMap<object, Map<number, SorceressActor>>();

/** Hold sideways drift & stallClock while wholeOnScreen and refused only by 'the shared turn'. Keep true: turning it off raises maple wood silence to 22.6 s net (Lead b3fa1c10). */
export const LADY_HOLD_ON_TURN = { on: true } as const;

export class SorceressActor implements EnemyActor, PressureArcher {
  readonly id: number;
  readonly kind = 'ninja' as const;
  readonly faction = 'enemy' as const;
  /** Part D: Never assassinated (including while Phased), no prompt; stealth attempts warp her immediately. */
  readonly major = true;
  readonly groupId: number;
  private readonly season?: 'autumn';
  private readonly tune?: EnemySpawn['sorceressTune'];
  /** Optional half-HP maple-hall gallery perch (Sakura coder 263793b6). */
  private readonly gallery: { at: Vec3; box: Box3; avoid?: Box3[] } | null;
  private avoidBoxes: Box3[] = [];
  private galleryState: 'none' | 'to' | 'on' | 'back' = 'none';
  private galleryTrips = 0;
  private galleryOutFor = 0;
  private galleryPlayerInHall = false;
  private galleryRetryAt = -Infinity;
  private galleryArcIdx = 0;
  private galleryArcOrigin: Vec3 | null = null;
  private galleryCastSinceBack = false;
  private galleryFlight: { pts: Vec3[]; t: number; dur: number } | null = null;
  private tuneStallFor = 0;
  readonly fortId: number | undefined;
  readonly health: Health;
  pos: Vec3;
  vel: Vec3 = { x: 0, y: 0, z: 0 };
  yaw: number;

  private readonly variance: { cooldown: number };
  private readonly rng: Rng;
  private readonly post: Vec3;
  private readonly postYaw: number;
  /** the middle of her ground */
  private readonly home: Vec3;
  /** she waits high up, away from her ground */
  private readonly perched: boolean;
  private readonly boxes: readonly Box3[] | null;
  private readonly calls: readonly Box3[];

  // where she is
  private stage: SorceressStage;
  private way: Crossing | null = null;
  private wayT = 0;
  /** s the whole of it takes */
  private wayTime: number = SORCERESS.down.time;
  private ground: Ground | null = null;
  private lift = 0;
  private wantYaw: number;
  private wish = { x: 0, z: 0 };
  private heading: { x: number; z: number } | null = null;
  private planAt = 0;
  private side: 1 | -1;
  private dartUntil = -Infinity;
  private dartAt = -Infinity;
  private gave: number | null = null;
  private gaveAt = { x: 0, z: 0 };
  private stayUntil = -Infinity;
  /** s a spell has been due while he is under her and does not see her whole */
  private hiddenAbove = 0;
  /** s he has been off her ground */
  private offFor = 0;
  /** the warp under way */
  private slip: WarpState | null = null;
  /** warps taken during the current spell (1st arrival waits 0.5 s, later arrivals wait 0.25 s) */
  private chargeWarps = 0;
  private entrance: Entrance | null = null;
  /** she has entered: if she stands by after that (the game still shows it) she stays in the air */
  private entered = false;
  /** no place is looked for before this */
  private slipAt = -Infinity;
  /** a hit of his has earned a warp that found no place yet: tried until then */
  private owedUntil = -Infinity;
  private quietUntil = -Infinity;

  // senses
  private aware: Awareness = 'unaware';
  private alertReason: AlertReason = 'sight';
  private meter = 0;
  private seen = false;
  private outsideSince = Infinity;
  private balcony = false;
  /** True when the autumn Lady fights a player standing inside `battle.indoorRooms` (Captain 216bac90, Lead c9db3272). */
  private indoors = false;
  /** Seconds refused for 'line'/'sight' while player is on the balcony; >= 1.5 s engages seekIndoorLine + indoorRaise (Lead 9f7e9383). */
  private balconyLineLostFor = 0;
  /** (Lead b641c4b5, garden acts only) Seconds refused for 'his picture' while player is upThere(); >= 3 s moves her via the floor's existing search/warp. */
  private upPicLostFor = 0;
  /** (Lead f11bc9c9 + b253045d, garden acts only) Shared StallClock + 1-ring-per-step Step 1/2 search state (no Step 3). */
  private stallClock = new StallClock();
  /** s on end that she has not been whole in his picture while his lens is at his back (`SORCERESS.cramped`) */
  private crampedFor = 0;
  /** no place in his picture for her: his lens is cramped, or her search came up empty often enough */
  private noPlace = false;
  private lastIndoorsCastAt = -Infinity;
  /** consecutive failed warpOff attempts for non-season sorceresses (#2158, #2251) */
  private warpOffFails = 0;
  /** (stepForth) she has still to show herself: until she sets off, or casts where he sees her */
  private forth = false;
  private stallSearch: { cands: Array<{ r: number; a: number }>; idx: number; step1: { pos: Vec3; score: number; plan?: { spell: SorceressSpell; warning: number; longest: number } } | null; step2: { pos: Vec3; score: number } | null } | null = null;
  /** (Lead 7a5346f5 + 48cd3f90, garden acts only) Spell booked when slipping into a Step-1 in-view spot with the turn held; null otherwise. */
  private stallBookedSpell: SorceressSpell | null = null;
  /** Cached battle reference when this sorceress belongs to a battle with `acts` (looked up once, Lead ae52fff5 #3). */
  private seasonBattle: Battle | null = null;
  /** Sorted clear-flight spots from the last completed indoor search; rotated after each cast with zero new rays. */
  private indoorSpots: { x: number; z: number }[] = [];
  /** Per-1m-cell cache of clear spots & door-line wait spot (Lead 1f6fd6c4: revisit a cell = 0 rays; tryCast still verifies LOS). */
  private indoorCache = new Map<string, { spots: { x: number; z: number }[]; wait: { x: number; z: number } | null; passes: number }>();
  private indoorSpotIdx = 0;
  private indoorWait: { x: number; z: number } | null = null;
  private indoorForP: Vec3 | null = null;
  private indoorNextAt = -Infinity;
  private indoorStuckFor = 0;
  private indoorDetour: { x: number; z: number } | null = null;
  private indoorDetourUntil = -Infinity;
  private indoorDetourSide = 1;
  private indoorStuckFlips = 0;
  private indoorBestDist = Infinity;
  private indoorArrivedGoal: { x: number; z: number } | null = null;
  /** In-flight incremental search (<= 24 rays/step); always finishes & applies before a new search may start. */
  private indoorJob: {
    p: Vec3;
    idx: number;
    found: { x: number; z: number; cost: number }[];
    wait: { x: number; z: number; cost: number } | null;
    roomMid: Vec3;
    rooms: readonly Box3[];
    phase: number;
  } | null = null;
  private chargingUp = false;
  private heard = false;
  private sinceSeen = Infinity;
  private lastKnown: Vec3 | null = null;
  private lastKnownVel: Vec3 = { x: 0, y: 0, z: 0 };
  private lastKnownAt = -Infinity;
  private prevPlayerPos: Vec3 | null = null;
  private prevReturns: number | null = null;
  private playerId: number | null = null;
  /** where he last had something under his feet */
  private stood: Vec3 | null = null;
  /** s he has now been moving away from her */
  private leavesFor = 0;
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

  // her spells
  readonly ward = new Ward();
  private act: Act = 'none';
  private actT = 0;
  private sent = 0;
  private lights: Light[] = [];
  /** the cast under way is of six lights; the next one is, if she has no more than half her health by then */
  private six = false;
  private sixNext = true;
  /** the six under way: what they have cost him, and the middle line of their fans (null: not laid down yet) */
  private sixHits = new SixHits();
  private fan: { x: number; z: number; yaw: number } | null = null;
  private wave: Tsunami | null = null;
  /** her next wave is not before this (∞: she is in no fight) */
  private waveAt = Infinity;
  /** he is carried along by it */
  private carry: Carry | null = null;
  private restLeft = 0;
  private restFrom = 0;
  private stillLeft = 0;
  private setBack = 0;
  private booked: { from: number; to: number } | null = null;
  private slotTo: number | null = null;
  private slotLeft = 0;
  private readonly elig: Eligibility = { eligibleAt: -Infinity, eligibleSince: -Infinity, waitFor: null, admitAt: -Infinity };
  private answers: number[] = [];
  private waiting: string | null = null;
  /** his Berserk, and from when on she may begin a spell after it */
  private readonly respect: BerserkRespect;
  private calmFrom = -Infinity;
  /** this Berserk has cost her more than she bears, and she has broken away from it */
  private fled = false;

  // struck, dead, lifecycle
  private struckT = 0;
  private struckFor = 0;
  private hard = false;
  /** the blow she reels from has only broken her shield: it does not keep her from beginning a spell */
  private braced = false;
  private dive: Vec3 | null = null;
  private diveStruckAt = -Infinity;
  private dead = false;
  private landed = false;
  private deadTime = 0;
  private squad: Squad | null = null;
  private admission: 'pending' | 'admitted' | 'inert' = 'pending';
  private retired = false;
  private unlisten: (() => void)[] = [];
  private lastCtx: SimContext | null = null;
  // in a heart battle (Level.battles)
  private keeps = false;
  /** the battle's (or her company's) ground that takes the place of her leash; null: none does */
  private held: readonly Box3[] | null = null;
  private wokenAt: number | null = null;
  private astray = false;
  private anim: AnimState = 'idle';
  private animTime = 0;

  /** (benches, tests) */
  readonly stats = { casts: { lights: 0, burst: 0, wave: 0 }, broken: 0, calledOff: 0, slips: { blows: 0, hider: 0 }, bounced: 0, cameDownAt: NaN, arrivedAt: NaN, indoorRaysPerStepMax: 0, indoorFallbackWarps: 0, indoorFlightArrivals: 0, step2Warps: 0, stallTurnWarps: 0, stallTurnCharges: 0, stallTurnDropped: {} as Record<string, number>, groupAlarms: 0 };

  constructor(spawn: EnemySpawn) {
    this.health = new Health(scaledHp(SORCERESS.hp, spawn));
    this.respect = new BerserkRespect(this.health.max, 'sorceress');
    this.id = spawn.id;
    this.groupId = spawn.groupId;
    this.season = spawn.sorceressSeason;
    this.tune = spawn.sorceressTune;
    if (this.tune?.fastStall) this.stallClock = new StallClock(1.5, 3.0);
    this.gallery = spawn.sorceressGallery ? { at: { ...spawn.sorceressGallery.at }, box: spawn.sorceressGallery.box, avoid: spawn.sorceressGallery.avoid } : null;
    this.fortId = spawn.fortId;
    this.pos = { ...spawn.pos };
    this.post = { ...spawn.pos };
    this.home = { ...(spawn.fightAt ?? spawn.pos) };
    this.perched = !!spawn.fightAt && dist3(spawn.fightAt, spawn.pos) > 0.01;
    this.stage = this.perched ? 'perch' : 'ground';
    this.boxes = spawn.ground?.length ? spawn.ground : null;
    this.calls = spawn.comesDownFor ?? [];
    this.yaw = this.wantYaw = this.postYaw = spawn.yaw;
    this.rng = new Rng((Math.imul(spawn.id, 2654435761) ^ 0x7a11) >>> 0);
    this.side = this.rng.chance(0.5) ? 1 : -1;
    this.variance = classVariance(spawn.id);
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
  canBeAssassinatedBy(_attacker?: Actor): boolean {
    return false;
  }
  /** While she is between two places, and all through her entrance, nothing aims at her and nothing meets her. */
  get noBodyContact(): boolean {
    return this.slip !== null || this.entrance !== null;
  }
  /** Her wounds outlast his leaving her ground: her battle keeps them (Battle.keeps, which means nothing without a ground). */
  keepsWounds(): boolean {
    const level = this.lastCtx?.level;
    const b = level && battleOf(level, this.groupId);
    return !!b?.keeps && !!b.ground;
  }
  lightsOut(): boolean {
    return this.lights.some((l) => l.alive());
  }
  /** A spell under way, or a light of hers in the air. */
  casting(): boolean {
    return (this.alive() && this.act !== 'none') || this.lightsOut();
  }
  /** Where her hand mirror is: the lights leave from it and come back to it. */
  mirror(): Vec3 {
    const r = rightFromYaw(this.yaw);
    return { x: this.pos.x + r.x * SORCERESS.mirror.side, y: this.pos.y + SORCERESS.mirror.up, z: this.pos.z + r.z * SORCERESS.mirror.side };
  }
  debug(): SorceressDebug {
    return { act: this.act, actT: this.actT, stage: this.stage, ward: this.ward.state(), wardLeft: this.ward.left(), respect: this.respect.state(), awareness: this.aware, lights: this.lights.filter((l) => l.alive()).length, lift: this.lift, restLeft: this.restLeft, stillLeft: this.stillLeft, gone: this.slip !== null, waiting: this.waiting };
  }
  /** Her wave, from its swelling until it has broken (null: none): where it is and how high, for who draws it. */
  tsunami(): Tsunami | null {
    return this.wave && this.wave.phase() !== 'over' ? this.wave : null;
  }
  pressureFacts(): PressureFacts {
    const live = this.alive();
    const busy = this.act !== 'none';
    return {
      shootingAt: live && busy ? this.slotTo : null,
      coolingAt: live && !busy && this.slotLeft > 0 ? this.slotTo : null,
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
    if (this.dead || !this.ground || this.casting() || this.slip || this.stage === 'down') return false;
    if (this.aware !== 'unaware' || this.meter > 0 || this.struckFor > 0) return false;
    if (this.vel.x !== 0 || this.vel.y !== 0 || this.vel.z !== 0 || (this.stage === 'ground' && this.lift > 0)) return false;
    if (this.restLeft > 0 || this.slotLeft > 0 || this.flourish > 0 || this.shoutIn !== null || this.noiseAt) return false;
    return Math.abs(wrapAngle(this.yaw - this.wantYaw)) <= 1e-9;
  }
  canSleep(ctx?: SimContext): boolean {
    if (this.admission === 'inert' || this.retired) return true;
    if (!ctx || this.admission !== 'admitted' || !this.squad) return false;
    if (this.dead) return this.landed && this.corpseExpired();
    if (!this.atRest() || bodyNearby(ctx, this)) return false;
    // (from her balcony she notices him farther off than the game's sleep reckons with)
    if (this.stage === 'perch' && ctx.player && dist3(ctx.player.pos, this.pos) < SORCERESS.sight + 10) return false;
    this.squad.observe(ctx);
    return this.squad.atRest(ctx.time);
  }

  // ---------------------------------------------------------------- lifecycle
  /** The one admission step, before she acts or is acted on: one living Sorceress per id; an old instance is stood down. */
  private admit(ctx: SimContext): boolean {
    if (this.admission !== 'pending') return this.admission === 'admitted' && !this.retired;
    if (this.retired) return false;
    const owner = ctx.actors.find((a): a is SorceressActor => a instanceof SorceressActor && a.id === this.id && !a.dead && !a.retired && a.admission !== 'inert');
    if (owner && owner !== this) {
      this.admission = 'inert';
      console.error(`[sorceress] a second living Sorceress with id ${this.id}: it is inert (a spawn id must be unique)`);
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
    this.home.y = this.floor(ctx, this.home.x, this.home.z);
    if (this.stage === 'ground') this.post.y = this.pos.y = this.home.y;
    else this.lift = SORCERER.height;
    this.ground = new Ground(ctx.level, { ...this.home });
    const sb = battleOf(ctx.level, this.groupId);
    this.seasonBattle = sb && (sb as { acts?: unknown[] }).acts?.length ? sb : null;
    this.avoidBoxes = [...(this.gallery?.avoid ?? [])];
    const inAvoidXZ = (x: number, z: number): boolean => this.avoidBoxes.some((q) => x >= q.min.x - R && x <= q.max.x + R && z >= q.min.z - R && z <= q.max.z + R);
    this.ground.edge = (x, z) => inAvoidXZ(x, z) || (this.boxes !== null && !onGround(this.boxes, x, z)) || (!this.astray && this.offSeason(ctx, x, z)) || (!!ctx.level.battles && keepsToEdge(ctx.physics, this) && !this.astray && wrongSide(ctx.physics, this, x, z));
    this.ground.held = this.boxes !== null;
    this.ground.ofTheAct = (c, x, z) => this.seasonBattle !== null && !this.offSeason(c, x, z);
    if (this.ground.at(ctx, this.home.x, this.home.z) === null) console.error(`[sorceress] ${this.id}: the middle of her ground is closed to her (a wall, a bank, or outside her own boxes)`);
    const now = () => this.lastCtx ?? ctx;
    this.unlisten = [
      ctx.events.on('playerDied', () => this.standDown(now())),
      ctx.events.on('playerRespawn', () => {
        this.standDown(now());
        this.startAgain(now());
      }),
      ctx.events.on('dropStart', (e) => {
        if (e.ownerId === this.playerId) this.dive = { ...e.from };
      }),
      ctx.events.on('throw', (e) => {
        if (e.ownerId === this.playerId && (e.kind ?? 'shuriken') === 'shuriken') this.playerShots.add(e.projectileId);
      }),
      ctx.events.on('projectileImpact', (e) => {
        if (this.playerShots.delete(e.projectileId) && !e.onEntity && dist3(e.pos, this.pos) <= STEALTH.noiseImpact) this.noiseAt = { ...e.pos };
      }),
    ];
    return true;
  }
  /** The game removes her: nothing of hers stays behind. Safe twice. */
  retire(ctx: SimContext): void {
    if (this.retired) return;
    // (the tell first: it is taken back while she is still there)
    if (!this.dead) this.breakOff(ctx);
    this.endSlip(ctx, 'removed');
    this.entrance = null;
    this.cutLights();
    this.retired = true;
    const reg = LIVE.get(ctx.physics);
    if (reg?.get(this.id) === this) reg.delete(this.id);
    for (const u of this.unlisten) u();
    this.unlisten = [];
    if (this.squad?.members.get(this.id) !== this) return;
    this.releaseClaims();
    this.squad.turn?.drop(this.id, ctx.time);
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
    this.squad.releaseInterval(`sorceress:${this.id}`);
    this.squad.releaseInterval(`sorceress:${this.id}:back`);
    shotBookFor(this.squad).cancel(this.id);
    this.squad.releaseThrow(this.id);
  }
  private cutLights(): void {
    for (const l of this.lights) l.cut();
    this.lights = [];
  }
  /** The player fell, or the run resumes: her lights go out and she forgets him. */
  private standDown(ctx: SimContext): void {
    this.cutLights();
    this.playerShots.clear();
    if (this.dead || this.retired) return;
    this.skipEnter(ctx);
    this.breakOff(ctx);
    this.endSlip(ctx, 'player fell');
    this.forgetBerserk();
    this.prevPlayerPos = null;
    this.stood = null;
    this.shoutIn = null;
    this.noiseAt = null;
    this.carry = null;
    this.waveAt = Infinity;
    if (this.aware !== 'unaware') this.becomeUnaware(ctx);
    else this.meter = 0;
  }
  /** A new attempt: back at her post, whole. */
  private startAgain(ctx: SimContext): void {
    this.galleryState = 'none'; this.galleryTrips = 0; this.galleryOutFor = 0; this.galleryCastSinceBack = false; this.galleryFlight = null;
    if (this.dead || this.retired) return;
    this.health.hp = this.health.max;
    this.ward.raise();
    this.forgetBerserk();
    this.pos = { ...this.post };
    this.vel = { x: 0, y: 0, z: 0 };
    this.stage = this.perched ? 'perch' : 'ground';
    this.lift = this.perched ? SORCERER.height : 0;
    this.way = null;
    this.yaw = this.wantYaw = this.postYaw;
    this.restLeft = this.restFrom = this.struckT = this.struckFor = this.offFor = this.leavesFor = 0;
    this.quietUntil = this.slipAt = this.owedUntil = this.dartAt = this.lastIndoorsCastAt = -Infinity;
    this.answers = [];
    this.entered = false;
    this.settleTurn(ctx);
  }
  /** Her battle starts over with her still in it: back at her post, unaware, her shield up, nothing of the last fight kept and the turn free. Whole again,
   *  unless her battle keeps its wounds. (His death makes her whole in any battle: 'playerRespawn'.) */
  restart(ctx: SimContext): void {
    if (this.dead || this.retired || !this.admit(ctx)) return;
    this.lastCtx = ctx;
    const hp = this.health.hp;
    this.callOff(ctx);
    this.standDown(ctx);
    this.startAgain(ctx);
    if (this.keepsWounds()) this.health.hp = hp;
    this.stillLeft = this.flourish = this.hiddenAbove = this.chargeWarps = 0;
    this.six = this.braced = this.hard = false;
    this.sixNext = this.calm = true;
    this.fan = this.dive = this.lastKnown = this.stim = this.heading = this.gave = null;
    this.lastKnownAt = this.stayUntil = this.dartUntil = -Infinity;
    this.sinceSeen = Infinity;
    Object.assign(this.elig, { eligibleAt: -Infinity, eligibleSince: -Infinity, waitFor: null, admitAt: -Infinity });
    this.squad!.turn?.drop(this.id, ctx.time);
    this.updateAnim(0);
  }

  // ---------------------------------------------------------------- awareness
  private setAwareness(ctx: SimContext, level: Awareness, reason: AlertReason): void {
    if (this.aware === level) return;
    this.aware = level;
    if (level !== 'alert') { this.stallClock.reset(); this.stallSearch = null; if (this.stallBookedSpell) { this.stallBookedSpell = null; this.squad?.turn?.end(this.id, ctx.time); this.squad?.releaseThrow(this.id); } }
    this.stateT = 0;
    this.arrived = false;
    this.planAt = 0;
    this.heading = null;
    this.dartUntil = -Infinity;
    this.endGive(ctx);
    ctx.events.emit('awareness', { enemyId: this.id, pos: { ...this.pos }, level, reason });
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
    this.flourish = this.struckFor > 0 ? 0 : SORCERER_AI.alertFlourish;
    const first = this.tune?.first ?? SORCERESS.first;
    if (this.restLeft < first) this.rest(first);
    if (this.waveAt === Infinity) this.waveAt = ctx.time + SORCERESS.wave.first; // (the fight begins)
    this.wantYaw = yawToward(this.pos, at);
    this.setAwareness(ctx, 'alert', reason);
    if (reason !== 'group') {
      if (this.tune?.alarmsGroup) {
        this.stats.groupAlarms++;
        this.squad?.share(at, ctx.time, 0);
        for (const a of ctx.actors) {
          if (a === this || !a.alive() || !isEnemyActor(a) || a.groupId !== this.groupId) continue;
          if (ctx.level.battles && (standsBy(ctx.physics, a) || battleOf(ctx.level, this.groupId)?.standBy?.some((w) => w.id === a.id))) continue;
          a.notice(ctx, at, 'group');
        }
      } else {
        this.shoutIn ??= NINJA.shoutDelay;
      }
    }
  }
  private becomeUnaware(ctx: SimContext): void {
    this.meter = 0;
    this.stim = null;
    this.stillLeft = this.setBack = 0;
    this.waveAt = Infinity;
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
    const lost = () => !this.indoors && this.aware === 'alert' && this.sinceSeen >= NINJA.trackGrace + NINJA.loseSightTime && this.act === 'none';
    if (!p) {
      this.leavesFor = 0;
      drain();
      if (lost()) this.lose(ctx);
      return;
    }
    // a hazard put the player back somewhere else: he is lost, and nothing aimed at the old place is kept
    const n = (p as { hazardReturns?: number }).hazardReturns;
    const was = this.prevPlayerPos;
    const moved = n !== undefined ? this.prevReturns !== null && n !== this.prevReturns : !!was && dist3(was, p.pos) > SORCERER_AI.respawnJump;
    this.prevReturns = n ?? null;
    this.leavesFor = was && !moved && ctx.dt > 0 && distXZ(p.pos, this.pos) - distXZ(was, this.pos) > 0.5 * ctx.dt ? this.leavesFor + ctx.dt : 0;
    this.prevPlayerPos = { ...p.pos };
    if (p.view().grounded || !this.stood || moved) this.stood = { ...p.pos };
    if (moved) {
      this.breakOff(ctx);
      this.cutLights();
      if (this.aware === 'alert') this.lose(ctx);
    }
    const awake = this.aware === 'alert' || this.aware === 'searching';
    // (from her balcony she looks out over the whole court; down on the ground she is a red ninja's eyes until she is roused)
    const range = awake ? SORCERESS.sight : this.stage === 'perch' ? SORCERESS.perch.range : NINJA.visionRange;
    const s = canSee(ctx, this, p, { range, halfAngleDeg: NINJA.visionHalfAngleDeg, upDeg: awake ? 90 : NINJA.visionUpDeg, downDeg: awake ? 90 : NINJA.visionDownDeg, eyeHeight: NINJA.eyeHeight }, isStairGuard);
    this.heard = canHear(this.pos, p) && !edgeBetween(ctx, this, p);
    if (s.seen) {
      this.seen = true;
      this.sinceSeen = 0;
      this.meter = Math.min(1, this.meter + detectionRate(s, p, NINJA) * ctx.dt);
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
  /** Where she believes the player is: seen or heard now, else the last sighting carried on for a moment. */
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
    if (this.slip || this.entrance) return EVADED;
    // (the player's blows are turned before they get here, shared/damage.ts; nothing else takes health from one who stands by either)
    if (ctx.level.battles && standsBy(ctx.physics, this)) return { ...NO_HIT, deflected: true };
    const his = !!ctx.player && hit.attackerId === ctx.player.id;
    if (this.tune?.keepsToGround && this.boxes && his) {
      const origin = isThrownHit(hit) ? ((hit as { from?: Vec3 }).from ?? ctx.player?.pos) : ctx.player?.pos;
      if (origin && !onGround(this.boxes, origin.x, origin.z)) return { applied: false, damage: 0, killed: false, deflected: true };
    }
    if (isStealthAttempt(ctx, this, hit)) {
      this.learnFromHit(ctx, hit, his);
      if (his) this.comeDown(ctx);
      const P = ctx.player?.alive() ? ctx.player.pos : this.lastKnown;
      const to = P ? (this.stage === 'perch' ? this.perchPlace(ctx, P) : this.warpPlace(ctx, P, false)) : null;
      this.beginSlip(ctx, to ?? this.pos, false);
      return EVADED;
    }
    return isBlade(hit) ? this.cut(ctx, hit, his) : this.shot(ctx, hit, his);
  }
  /** Something thrown, fire, or a hazard: turned while her shield is up; once it is broken it lands as a blow does, and warps her. */
  private shot(ctx: SimContext, hit: HitInfo, his: boolean): HitResultEx {
    const thrown = isThrownHit(hit);
    if (this.ward.state() === 'up') {
      if (thrown) this.stats.bounced++;
      this.learnFromHit(ctx, hit, his);
      return { applied: false, damage: 0, killed: false, deflected: true, swordOnly: true };
    }
    const r = this.health.damage(hit.damage);
    if (r.damage <= 0) return NO_HIT;
    if (his) {
      this.respect.took(r.damage);
      this.answers.push(ctx.time);
    }
    if (r.killed) {
      this.die(ctx, hit);
      return { applied: true, damage: r.damage, killed: true };
    }
    if (his && this.breaksAway()) this.breakOff(ctx);
    if (thrown && this.struckFor <= 0) this.strike(SORCERER.reel, false);
    this.learnFromHit(ctx, hit, his);
    if (!(his && this.warpOff(ctx))) {
      // (nothing takes her away: it was her one hit all the same)
      this.ward.raise();
      if (thrown) this.pushBack(ctx, hit.kind === 'shuriken' ? CLOSE.staff.shuriken : CLOSE.staff.light);
    }
    return { applied: true, damage: r.damage, killed: false };
  }
  /** The blade. It lands whatever her shield does: it breaks one that is up, and warps her if it was broken already. */
  private cut(ctx: SimContext, hit: HitInfo, his: boolean): HitResultEx {
    if (hit.kind === 'drop' && ctx.time - this.diveStruckAt < 1) return EVADED; // (one dive strikes her once)
    // non-stealth-attempt first hit while unaware/suspicious preserves her old frontal cut damage (actual rear/drop attempts already warped in receiveHit)
    const stealth = hit.kind === 'assassination' || (his && (this.aware === 'unaware' || this.aware === 'suspicious'));
    let dmg = hit.damage;
    if (stealth) dmg = Math.min(hit.kind === 'assassination' ? SORCERESS.stealth : Math.max(SORCERESS.stealth, dmg * AMBUSH.damageMul), Math.max(0, this.health.hp - 1));
    const heavy = hit.heavy || stealth;
    const r = this.health.damage(dmg);
    if (his && r.damage > 0) {
      this.respect.took(r.damage);
      this.answers.push(ctx.time);
    }
    if (r.killed) {
      this.die(ctx, hit);
      return { applied: true, damage: r.damage, killed: true };
    }
    const open = this.ward.state() !== 'up';
    if (!open) this.ward.open();
    const flees = his && this.breaksAway();
    // with weight it breaks the charge (or the wave) and puts out every light still there; any blow stops the drawing-in
    const broke = this.act === 'draw' || ((heavy || flees) && this.act !== 'none');
    if (heavy) this.cutLights();
    if (broke) {
      this.stats.broken++;
      this.breakOff(ctx);
    }
    if (heavy && this.stillLeft <= 0) this.dartAt = Math.min(this.dartAt, ctx.time); // (her dash out is ready when she has caught herself)
    this.strike(heavy ? SORCERER.reelHard : SORCERER.reel, heavy);
    const k = hit.knockback;
    const l = Math.hypot(k.x, k.z);
    if (l > 1e-3 && this.stage === 'ground' && this.stillLeft <= 0 && this.act === 'none') {
      this.vel.x = (k.x / l) * SORCERER.shove;
      this.vel.z = (k.z / l) * SORCERER.shove;
    }
    this.flourish = 0;
    this.endGive(ctx);
    this.learnFromHit(ctx, hit, his);
    if (stealth) this.rest(Math.max(this.restLeft, SORCERER.shaken)); // (struck from hiding, her first charge begins late, once)
    if (his) this.comeDown(ctx);
    const off = his && r.damage > 0 && (open || flees) && this.warpOff(ctx);
    if (open && !off) this.ward.raise(); // (nothing takes her away: it was her one hit all the same)
    // (where nothing takes her away a light blow sets the charge back, as his staff's; but not the blow that only breaks her shield, which does not keep her
    // from beginning either: or who strikes on and on would see fewer spells than who only runs)
    this.braced = !open && !off;
    if (open && !off && !broke && !heavy) this.pushBack(ctx, CLOSE.staff.light);
    return { applied: true, damage: r.damage, killed: false, ...(heavy ? { staggered: true } : {}) };
  }
  /** A light blow or a throw that landed: the charge goes back, never by more than CLOSE.staff.most in all. The drawing-in and lights that leave are not touched. */
  private pushBack(ctx: SimContext, by: number): void {
    const left = CLOSE.staff.most - this.setBack;
    if (this.galleryState === 'on') { this.go(null, 0); return; }
    if (this.act === 'none') {
      const back = Math.max(0, Math.min(by, left, this.restFrom - this.restLeft));
      this.setBack += back;
      this.restLeft += back;
      return;
    }
    if (this.act !== 'charge' || this.actT <= 0) return;
    const back = Math.min(by, left, this.actT);
    if (back <= 0) return;
    this.setBack += back;
    this.actT -= back + this.rebook(ctx, back);
    this.tell(ctx, SORCERESS.charge - this.actT);
  }
  /** Her spell comes `by` s later: the time booked for it with her mates goes along, and waits for a blow one of them has promised for then.
   *  Returns by how much more (s). */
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
    this.book(ctx, b.from + by + more, b.to + by + more);
    return more;
  }
  private book(ctx: SimContext, from: number, to: number): void {
    const sq = this.squad!;
    this.booked = { from, to };
    shotBookFor(sq).reserve(this.id, from, to);
    sq.reserveInterval(`sorceress:${this.id}`, this.id, from, to, ctx.time);
  }
  private tell(ctx: SimContext, duration: number): void {
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: 'fire', duration });
  }
  private rest(s: number): void {
    this.restLeft = this.restFrom = s;
  }
  private restTime(): number {
    return (this.tune?.rest ?? SORCERESS.rest) * Math.max(1, this.variance.cooldown);
  }
  private strike(seconds: number, hard: boolean): void {
    this.struckT = 0;
    this.struckFor = seconds;
    this.hard = hard;
    this.braced = false;
  }
  /** Whatever strikes her wakes her: to the player if he can be seen from up there, else to a point back along the blow. */
  private learnFromHit(ctx: SimContext, hit: HitInfo, his: boolean): void {
    const p = ctx.player;
    if (his && p && !isPhased(p) && !edgeBetween(ctx, this, p) && dist3(p.pos, this.pos) <= SORCERESS.sight && ctx.physics.lineOfSight(chestOf(this), chestOf(p))) return this.becomeAlert(ctx, 'hit', p.pos);
    const k = hit.knockback;
    const l = Math.hypot(k.x, k.z) || 1;
    const x = this.pos.x - (k.x / l) * SORCERER_AI.hitTraceBack;
    const z = this.pos.z - (k.z / l) * SORCERER_AI.hitTraceBack;
    this.becomeAlert(ctx, 'hit', { x, y: ctx.physics.terrainHeight(x, z), z });
  }
  private die(ctx: SimContext, hit: HitInfo): void {
    this.breakOff(ctx);
    this.cutLights();
    this.forgetBerserk();
    this.dead = true;
    this.struckFor = this.stillLeft = 0;
    this.shoutIn = null;
    this.releaseClaims();
    this.settleTurn(ctx);
    const k = hit.knockback;
    const l = Math.hypot(k.x, k.z);
    this.vel = { x: l > 1e-3 ? (k.x / l) * 2 : 0, y: this.lift > 0.3 ? 1 : 0, z: l > 1e-3 ? (k.z / l) * 2 : 0 };
    this.updateAnim(0);
  }
  /** Stop a spell that has not wholly left her: its warning, while it runs, is taken back once, and the pause before the next begins. The lights already in the
   *  air are not its business. */
  private breakOff(ctx: SimContext): void {
    if (this.act === 'none') return;
    if (this.wave ? this.wave.warns() : this.act !== 'cast') this.tell(ctx, 0);
    this.endAct();
    this.releaseLanding();
    this.slotTo = null;
    this.rest(this.restTime());
  }
  private endAct(): void {
    if (this.indoors && this.act === 'cast' && this.indoorSpots.length > 1) this.indoorSpotIdx = (this.indoorSpotIdx + 1) % this.indoorSpots.length;
    this.act = 'none';
    this.wave = null;
    this.actT = this.sent = this.setBack = 0;
    this.ward.cast(false);
  }
  /** The player's dive passing through her body strikes her there (the kit itself only strikes where the dive lands). */
  private strikeByDive(ctx: SimContext): void {
    const p = ctx.player;
    if (!this.dive || !p) return;
    if (p.view().anim !== 'dropAttack') {
      if (p.view().grounded) this.dive = null;
      return;
    }
    if (this.slip || distXZ(p.pos, this.pos) > DROP.directRadius || p.pos.y > this.pos.y + H + 0.2 || p.pos.y < this.pos.y - 0.4) return;
    const n = dropNumbers(this.dive.y - p.pos.y);
    this.dive = null;
    deliverHit(ctx, this, makeHit(p, this, { kind: DROP_HIT_KIND, damage: n.directDamage, knockback: 0, heavy: true, poiseDamage: n.directPoise, from: { ...p.pos } }));
    this.diveStruckAt = ctx.time;
  }

  // ---------------------------------------------------------------- update
  update(ctx: SimContext): void {
    if (!this.admit(ctx)) return;
    if (this.entrance) return this.stepEntrance(ctx, this.entrance);
    if (ctx.level.battles) this.stepBattle(ctx);
    this.step(ctx);
    this.settleTurn(ctx);
  }
  private stepBattle(ctx: SimContext): void {
    // (up on her balcony and on her way down she may be outside the battle's ground: she is not astray)
    const outSeason = this.offSeason(ctx, this.pos.x, this.pos.z);
    this.astray = outSeason || (this.stage === 'ground' && keepsToEdge(ctx.physics, this) && wrongSide(ctx.physics, this, this.pos.x, this.pos.z));
    if (outSeason && (this.act !== 'none' || this.wave)) this.breakOff(ctx);
    this.held = heldGround(ctx.physics, this);
    this.ground!.held = this.boxes !== null || this.held !== null;
    this.keeps = this.alive() && standsBy(ctx.physics, this);
    const blow = struckStandingBy(ctx.physics, this.id);
    if (blow === null || blow === this.wokenAt) return;
    this.wokenAt = blow;
    if (this.alive() && ctx.player?.alive()) this.becomeAlert(ctx, 'hit', ctx.player.pos);
  }
  /** THE ONE PLACE WHERE HER TURN ENDS, whatever ended the spell: she casts no more, her wave has broken and her last light is back or out. */
  private settleTurn(ctx: SimContext): void {
    const t = this.squad?.turn;
    if (t && t.holds(this.id) && this.act === 'none' && !this.stallBookedSpell && !this.lightsOut()) t.end(this.id, ctx.time);
  }
  /** (two lanes) May what she lets go now, and which lands `flight` s from now, land? False: it would be too near a blade's cut. She holds it and asks again. */
  private mayLand(ctx: SimContext, flight: number): boolean {
    return this.squad?.turn?.mayRelease(this.id, ctx.time, flight) ?? true;
  }
  /** She has stood by (the act's leaderHold) and the fight is hers now: she comes out in his picture, or where that is nearest, whatever she could cast from here. */
  stepForth(): void {
    this.forth = this.alive();
  }
  /** Her battle falls asleep, comes to rest, or shows an entrance: a warning, her lights, her wave and a warp are gone in this very step, and the turn is free.
   *  (A warp is over where she is; an entrance, where it leads.) */
  callOff(ctx: SimContext): void {
    if (this.stallBookedSpell) {
      this.stallBookedSpell = null;
      this.squad?.releaseThrow(this.id);
    }
    this.skipEnter(ctx);
    this.breakOff(ctx);
    this.cutLights();
    this.carry = null;
    this.endSlip(ctx, 'called off');
    this.owedUntil = -Infinity;
    this.releaseClaims();
    this.settleTurn(ctx);
  }

  // ---------------------------------------------------------------- her entrance (the garden's act 4): a picture and no fight
  /** She comes down from `from` to over `to` in three warps. She neither hurts nor can be hurt, begins nothing and holds no turn. Returns how long it takes
   *  (s); 0: she is dead or gone. */
  enter(ctx: SimContext, from: Vec3, to: Vec3): number {
    if (this.dead || !this.admit(ctx)) return 0;
    this.lastCtx = ctx;
    this.callOff(ctx);
    this.forgetBerserk();
    this.endGive(ctx);
    this.stage = 'down'; // fan open while floating down (peonyPose)
    this.way = null;
    this.wayT = 0;
    this.stats.cameDownAt = ctx.time;
    const start = { x: from.x, y: from.y + SORCERER.height, z: from.z };
    const end = { x: to.x, y: this.floor(ctx, to.x, to.z) + SORCERER.height, z: to.z };
    this.pos = { ...start };
    this.vel = { x: 0, y: 0, z: 0 };
    this.lift = SORCERER.height;
    this.struckT = this.struckFor = this.stillLeft = this.flourish = 0;
    this.heading = null;
    this.dartUntil = -Infinity;
    this.ward.raise();
    this.meetPlayer(ctx);
    const dur = SORCERESS.down.time;
    this.entrance = { from: start, to: end, t: 0, dur };
    this.updateAnim(0);
    return dur;
  }
  /** The entrance is over at once: she hangs where it leads, ready. Nothing, if none is under way. */
  skipEnter(ctx: SimContext): void {
    const e = this.entrance;
    if (!e) return;
    this.pos = { ...e.to };
    this.endEntrance(ctx);
  }
  /** One step of her smooth float down from the balcony, in place of `step`. */
  private stepEntrance(ctx: SimContext, e: Entrance): void {
    this.lastCtx = ctx;
    this.squad!.join(this);
    this.health.tick(ctx.dt);
    e.t = Math.min(e.dur, e.t + ctx.dt);
    const u = e.dur > 1e-6 ? e.t / e.dur : 1;
    const s = u * u * (3 - 2 * u); // smoothstep float
    const x = lerp(e.from.x, e.to.x, s);
    const z = lerp(e.from.z, e.to.z, s);
    const y = Math.max(lerp(e.from.y, e.to.y, s), this.floor(ctx, x, z) + SORCERER.height);
    this.vel = { x: (x - this.pos.x) / ctx.dt, y: (y - this.pos.y) / ctx.dt, z: (z - this.pos.z) / ctx.dt };
    this.pos = { x, y, z };
    this.meetPlayer(ctx);
    if (e.t >= e.dur - 1e-9) {
      this.pos = { ...e.to };
      this.vel = { x: 0, y: 0, z: 0 };
      return this.endEntrance(ctx);
    }
    this.updateAnim(ctx.dt);
  }
  private endEntrance(ctx: SimContext): void {
    this.entrance = null;
    this.stage = 'ground';
    this.entered = true;
    this.stats.arrivedAt = ctx.time;
    this.ward.raise();
    this.dive = this.noiseAt = null;
    // (he has moved since she last looked: that is no hazard's return)
    this.prevPlayerPos = this.prevReturns = this.stood = null;
    this.leavesFor = 0;
    this.meetPlayer(ctx);
    this.flourish = 0;
    this.quietUntil = ctx.time;
    // her fight begins here, however long she has watched him from above
    this.rest(SORCERESS.first);
    this.waveAt = ctx.time + SORCERESS.wave.first;
    this.settleTurn(ctx);
    this.updateAnim(0);
  }
  /** She knows where he is and faces him (nothing is perceived during the entrance). */
  private meetPlayer(ctx: SimContext): void {
    const p = ctx.player;
    if (!p?.alive()) return;
    this.becomeAlert(ctx, 'group', p.pos, p.vel);
    this.yaw = this.wantYaw = yawToward(this.pos, p.pos);
  }
  private step(ctx: SimContext): void {
    this.lastCtx = ctx;
    const dt = ctx.dt;
    this.squad!.join(this);
    this.health.tick(dt);
    this.lights = this.lights.filter((l) => l.alive());
    this.wish = { x: 0, z: 0 };
    if (!this.dead) {
      this.strikeByDive(ctx);
      if (!this.dead) this.perceive(ctx);
    }
    // The Lady can seek the balcony while it is in sight. No spell through the pagoda wall.
    const p = ctx.player;
    const batPeek = this.season === 'autumn' && this.stage === 'ground' && (this.upThere() || this.tune?.seekPagodaLower) ? battleOf(ctx.level, this.groupId) : null;
    const inPagLower = !!(this.tune?.seekPagodaLower && p?.alive() && !this.upThere() && batPeek?.indoorRooms?.some((b) => boxContains(b, p.pos) && b.min.y < this.home.y + 1.5 && !this.gallery?.avoid?.some((a) => boxContains(a, p.pos))));
    const battle = (this.held || inPagLower) && (this.upThere() || inPagLower) ? batPeek : null;
    const inRoom = !!(battle?.sorceressCastsUp && battle.indoorRooms?.length && p?.alive() && battle.indoorRooms.some(b => boxContains(b, p.pos)));
    this.balcony = !!(this.upThere() && battle?.sorceressCastsUp && battle.indoorRooms?.length && p?.alive() && !inRoom);
    this.indoors = inRoom;
    const upNow = this.stage !== 'perch' && this.upThere();
    if (this.seasonBattle !== null && upNow && this.act === 'none' && this.waiting === 'his picture') {
      this.upPicLostFor += dt;
    } else if (!upNow || this.act === 'charge') {
      this.upPicLostFor = 0;
    }
    if (this.balcony && this.act === 'none' && (!this.seen || this.waiting === 'line' || this.waiting === 'sight')) {
      this.balconyLineLostFor += dt;
    } else if (!this.balcony || this.act === 'charge') {
      this.balconyLineLostFor = 0;
    }
    // (on the ground, and he does not see her whole. `noPlace`: his lens is at his back, a wall behind him or in the stone of it, or her search has found no place in his picture, as when he stares
    // at a wall. She would wait for ever: after `cramped.after` she may begin her lights from outside it. ONE clock for both, the Lead 02b359a9)
    const lens = p ? Math.hypot(ctx.input.cameraPos.x - p.pos.x, ctx.input.cameraPos.y - p.pos.y - 1.5, ctx.input.cameraPos.z - p.pos.z) : Infinity;
    if (this.stage !== 'ground' || upNow || this.aware !== 'alert' || wholeOnScreen(ctx, this.pos)) { this.crampedFor = 0; this.warpOffFails = 0; }
    else this.crampedFor += dt;
    this.noPlace = lens <= SORCERESS.cramped.lens || (!this.stallSearch && this.stallClock.attempt >= SORCERESS.cramped.tries) || this.warpOffFails >= SORCERESS.cramped.tries;
    const seekBalc = this.balcony && (this.balconyLineLostFor >= (this.tune?.fastUp ? 0.8 : 1.5) || this.upPicLostFor >= (this.tune?.fastUp ? 1.5 : 3.0));
    if (!this.indoors && !seekBalc) {
      this.indoorSpots = [];
      this.indoorSpotIdx = 0;
      this.indoorWait = null;
      this.indoorForP = null;
      this.indoorJob = null;
      this.indoorDetour = null;
      this.indoorDetourUntil = -Infinity;
    }
    const seeksUp = this.balcony || this.indoors;
    // OffscreenTells projects the source 1.2 m above her feet. No early cast behind a wall or in a clipped frame.
    if (!seeksUp || !p || !this.seen || !ctx.input.fovY || !ctx.input.aspect || !ctx.physics.lineOfSight(this.mirror(), chestOf(p), isStairGuard)
        || inFrame(ctx.input, { ...this.pos, y: this.pos.y + 1.2 })) this.outsideSince = Infinity;
    else if (this.outsideSince === Infinity) this.outsideSince = ctx.time;
    if (this.dead) {
      if (this.stallBookedSpell) {
        this.stallBookedSpell = null;
        this.squad?.turn?.end(this.id, ctx.time);
        this.squad?.releaseThrow(this.id);
      }
      this.fall(ctx);
      this.updateAnim(dt);
      return;
    }
    this.heed(ctx);
    this.flourish = Math.max(0, this.flourish - dt);
    this.stateT += dt;
    // (dashing, or flying to a better place, she does not gather: as his staff)
    if (this.tune?.restWhileMoving || this.stillLeft > 0 || Math.hypot(this.vel.x, this.vel.z) <= CLOSE.give.speed + 0.1) this.restLeft = Math.max(0, this.restLeft - dt);
    this.stillLeft = Math.max(0, this.stillLeft - dt);
    this.ward.tick(dt);
    if (this.act === 'none' && this.slotLeft > 0 && (this.slotLeft -= dt) <= 0) this.slotTo = null;
    if (this.noiseAt) {
      if ((this.aware === 'unaware' || this.aware === 'suspicious') && !edgeBetween(ctx, this, ctx.player)) this.becomeSuspicious(ctx, this.noiseAt, 'noise');
      this.noiseAt = null;
    }
    if (this.shoutIn !== null && (this.shoutIn -= dt) <= 0) this.shout(ctx);
    if (this.struckFor > 0 && (this.struckT += dt) >= this.struckFor - 1e-9) this.struckFor = 0;
    this.mend(ctx);
    // Beyond LIGHT_EDGE_MARGIN (3.0 m) past her ground's edge, mid-air lights dispel visibly so none reach the stair or shrine, while stepping 1-2 m over the edge cannot wipe a warned volley.
    if (this.tune?.keepsToGround && this.boxes && p?.alive() && this.lights.length && !onGround(this.boxes, p.pos.x, p.pos.z, LIGHT_EDGE_MARGIN)) {
      for (const l of this.lights) l.cut(ctx);
      this.lights = [];
    }
    this.stepWave(ctx);
    if (this.slip) {
      this.stepSlip(ctx);
      this.updateAnim(dt);
      return;
    }
    if (this.stage === 'perch' && !this.keeps && ctx.player?.alive() && !edgeBetween(ctx, this, ctx.player) && this.called(ctx.player.pos)) this.comeDown(ctx);
    if (this.stage === 'down') {
      this.glide(ctx);
      this.updateAnim(dt);
      return;
    }
    if (this.stage === 'ground' && !this.dead && !this.slip && !this.galleryFlight && this.inAvoid(this.pos)) {
      this.breakOff(ctx);
      const escape = this.escapeAvoidSpot(ctx);
      if (escape) { this.beginSlip(ctx, escape, false); this.updateAnim(dt); return; }
    }
        if (this.gallery && this.stage === 'ground' && (this.aware === 'alert' || this.galleryState !== 'none')) {
      if (this.galleryFlight) {
        this.stepGalleryFlight(ctx);
        this.updateAnim(dt);
        return;
      }
      if (this.galleryState === 'none' && this.galleryTrips === 0 && this.health.hp <= this.health.max * 0.5 + 1e-6 && ctx.time >= this.galleryRetryAt) {
        if (this.beginGalleryFlight(ctx, 'to')) { this.updateAnim(dt); return; }
      }
      if (this.galleryState === 'none' && this.galleryTrips === 1 && this.galleryCastSinceBack && this.act === 'none' && this.restLeft > 0 && ctx.time >= this.galleryRetryAt) {
        if (this.beginGalleryFlight(ctx, 'to')) { this.updateAnim(dt); return; }
      }
      if (this.galleryState === 'on') {
        const inHall = !!p?.alive() && distXZ(this.pos, p.pos) <= 12;
        if (inHall && !this.galleryPlayerInHall) this.galleryOutFor = 0;
        this.galleryPlayerInHall = inHall;
        const farOrBelow = !inHall || p!.pos.y < this.gallery.at.y - 1.5;
        const out = farOrBelow && (!p?.alive() || distXZ(this.pos, p.pos) > SORCERESS.sight || !ctx.physics.lineOfSight(this.mirror(), chestOf(p), isStairGuard));
        this.galleryOutFor = out ? this.galleryOutFor + dt : 0;
        if (this.galleryOutFor >= 6.0 - 1e-6) {
          this.beginGalleryFlight(ctx, 'back');
          this.updateAnim(dt);
          return;
        }
      }
    }
    if (!this.keeps && (this.galleryState !== 'on' || this.owedUntil > ctx.time) && this.wantsSlip(ctx)) {
      this.updateAnim(dt);
      return;
    }
    if (this.act !== 'none' && this.act !== 'wave') this.stepCast(ctx);
    const P = this.target(ctx);
    if (this.wave?.warns()) this.wantYaw = this.wave.yaw;
    else if (this.aware === 'alert' && (P ?? this.lastKnown)) this.wantYaw = yawToward(this.pos, (P ?? this.lastKnown)!);
    if (this.stage === 'perch') this.watch(ctx, P);
    else {
      if (this.struckFor > 0 || this.stillLeft > 0 || this.act === 'cast' || this.act === 'draw' || this.act === 'wave') {
        // (struck she is carried; in her opening, and while a spell leaves her or her wave runs, she hangs still. A blow that only broke her shield does not
        // keep her next spell from beginning)
        if (this.struckFor > 0 && this.braced && this.act === 'none' && P && this.aware === 'alert' && !this.astray && !this.keeps && this.due()) this.tryCast(ctx, P);
      } else if (this.act === 'charge') {
        if (P && this.balcony && this.chargingUp) this.takeWay(ctx, P, distXZ(this.pos, P), SORCERER.drift);
        else if (this.indoors && this.chargingUp) this.go(null, 0);
        else if (P && (distXZ(this.pos, P) < CLOSE.keepMin || this.ground!.bank(ctx, this.pos.x, this.pos.z))) this.keepAway(ctx, P, false);
      } else if (this.offSeason(ctx, this.pos.x, this.pos.z)) { this.dartUntil = -Infinity; this.flyBackToSeason(ctx); }
      else if (this.galleryState === 'on') { this.astray = false; this.fight(ctx, P); }
      else if (this.astray && this.aware !== 'unaware') this.flyTo(ctx, this.home, SORCERER.drift, 0.5);
      else if (this.aware === 'unaware') this.goHome(ctx);
      else if (this.aware === 'alert' || this.respect.state() !== 'none') this.fight(ctx, P);
      else this.investigate(ctx, this.aware === 'searching');
      this.fly(ctx);
    }
    this.updateAnim(dt);
  }
  /** Six seconds off her ground, and she is whole again; not where her battle keeps its wounds. */
  private mend(ctx: SimContext): void {
    const p = ctx.player;
    // In any battle, only the battle's own restart() makes a member whole (never her 6 s offFor clock)
    if (!p?.alive() || this.stage === 'down' || this.keepsWounds() || !!battleOf(ctx.level, this.groupId)) {
      this.offFor = 0;
      return;
    }
    // (while she is up there her ground is empty by itself: he has left when he is out of her reach)
    const off = this.stage === 'perch' ? dist3(p.pos, this.pos) > SORCERESS.perch.range : this.boxes ? !onGround(this.boxes, p.pos.x, p.pos.z) : this.held ? !onGround(this.held, p.pos.x, p.pos.z) : distXZ(p.pos, this.home) > SORCERER.leash;
    this.offFor = off ? this.offFor + ctx.dt : 0;
    if (this.offFor < SORCERESS.whole - 1e-9 || this.health.hp >= this.health.max) return;
    this.health.hp = this.health.max;
    this.ward.raise();
  }

  // ---------------------------------------------------------------- her spells
  /** Does x / z belong to her ground? (Her own boxes or her battle's, else her leash; never outside the level.) */
  private hers(ctx: SimContext, x: number, z: number): boolean {
    const G = this.ground!;
    const b = ctx.level.bounds;
    if (x < b.min.x || x > b.max.x || z < b.min.z || z > b.max.z || G.edge?.(x, z)) return false;
    return G.held || distXZ({ x, y: 0, z }, this.home) <= SORCERER.leash;
  }
  /** Her wave as it would rise now: square to where he stands, in front of her. */
  private newWave(ctx: SimContext, P: Vec3): Tsunami {
    const yaw = yawToward(this.pos, P);
    const f = forwardFromYaw(yaw);
    const x = this.pos.x + f.x * SORCERESS.wave.ahead;
    const z = this.pos.z + f.z * SORCERESS.wave.ahead;
    return new Tsunami(ctx, this.id, { x, y: this.floor(ctx, x, z), z }, yaw, (a, b) => this.hers(this.lastCtx ?? ctx, a, b), this.tune?.waveDamage ?? SORCERESS.wave.damage);
  }
  /** The wave keeps rolling even while she warps. At the break she recovers as from any spell; her ward is independent. */
  private stepWave(ctx: SimContext): void {
    if (this.carry && !this.carry.step(ctx)) this.carry = null;
    const w = this.wave;
    if (!w || this.holdsWave(ctx, w)) return;
    w.update(ctx, (a) => (this.carry = new Carry(a, w.dir, (x, z) => this.hers(this.lastCtx ?? ctx, x, z))));
    // (his death has put it out already)
    if (this.wave !== w || w.phase() !== 'over' || this.slip) return;
    this.endAct();
    // She already stood still for the warning and the whole roll. Keep only the usual cast rest and turn tail.
    this.afterSpell(0);
    this.releaseLanding();
  }
  /** Its warning is over with this step, and it may not roll yet (mayLand)? Then it stands where it is. */
  private holdsWave(ctx: SimContext, w: Tsunami): boolean {
    const W = SORCERESS.wave;
    const p = ctx.player;
    if (!p || !w.warns() || w.t + ctx.dt < W.swell + W.rise - 1e-9) return false;
    // (at the soonest: its ends run ahead of its middle)
    const along = (p.pos.x - w.from.x) * w.dir.x + (p.pos.z - w.from.z) * w.dir.z - W.lead - R;
    return !this.mayLand(ctx, Math.max(0, along) / W.speed);
  }
  private stepCast(ctx: SimContext): void {
    this.actT += ctx.dt;
    if (this.act === 'draw') {
      if (this.actT < SORCERESS.burst.draw - 1e-9) return;
      if (!this.mayLand(ctx, 0)) {
        this.actT = SORCERESS.burst.draw;
        return;
      }
      this.endAct();
      this.afterSpell();
      this.stats.casts.burst++;
      this.releaseLanding();
      burst(ctx, this.id, { x: this.pos.x, y: this.pos.y + MIDDLE, z: this.pos.z });
      return;
    }
    if (this.act === 'charge') {
      if (this.actT < SORCERESS.charge - 1e-9) return;
      if (!ctx.player?.alive() || this.sinceSeen > NINJA.trackGrace) {
        this.stats.calledOff++; // the player is out of her sight: nothing leaves her mirror
        this.breakOff(ctx);
        return;
      }
      if (!this.mayLand(ctx, dist3(this.mirror(), chestOf(ctx.player)) / SORCERESS.lights.speed)) {
        this.actT = SORCERESS.charge;
        return;
      }
      this.act = 'cast';
      this.actT = this.sent = 0;
      this.stats.casts.lights++;
      this.sixNext = !this.six; // (a charge that was broken does not count: the six are still to come)
      this.sixHits = new SixHits();
      this.fan = null;
      this.endGive(ctx);
    }
    while (this.sent < this.count() && this.actT >= leavesAt(this.sent, this.six) - 1e-9) if (!this.send(ctx)) return this.breakOff(ctx);
    if (this.sent < this.count() || this.actT < releaseTime(this.six) - 1e-9) return;
    this.endAct();
    this.squad!.releaseThrow(this.id);
  }
  /** Lights in the cast under way. */
  private count(): number {
    return SORCERESS.lights.count * (this.six ? 2 : 1);
  }
  /** Would a cast of lights that begins now be of six? (Above half her health never, and the first below it is) */
  private sixDue(): boolean {
    if (this.health.hp <= this.health.max * SORCERESS.lights.sixAt) return this.sixNext;
    this.sixNext = true;
    return false;
  }
  /** One light leaves the mirror, to where his chest is now; one of six to its own place in the fan, as far away as he is. */
  private send(ctx: SimContext): boolean {
    const p = ctx.player;
    const P = this.target(ctx) ?? this.lastKnown;
    if (!p?.alive() || !P) return false;
    const to = this.seen ? chestOf(p) : { x: P.x, y: P.y + 1, z: P.z };
    const from = this.mirror();
    const L = SORCERESS.lights;
    const three = Math.floor(this.sent / L.count);
    const nth = this.sent % L.count;
    if (this.six) {
      // (both threes keep to the one middle line: so the second flies through the gaps of the first, wherever he has gone meanwhile)
      const F = (this.fan ??= { x: from.x, z: from.z, yaw: yawToward(from, to) });
      const f = forwardFromYaw(F.yaw + deg(L.step) * (nth - (L.count - 1) / 2 + three / 2));
      const r = Math.hypot(to.x - F.x, to.z - F.z);
      to.x = F.x + f.x * r;
      to.z = F.z + f.z * r;
    } else if (this.seen && this.sent === L.ahead) {
      // (where he will be as it gets there: its flight depends on that place in turn)
      const [at, v] = [{ ...to }, this.lastKnownVel];
      for (let i = 0; i < 4; i++) {
        const t = dist3(from, to) / SORCERESS.lights.speed;
        to.x = at.x + v.x * t;
        to.z = at.z + v.z * t;
      }
    }
    const l = new Light(ctx.nextId(), this.id, from, to, () => this.mirror(), nth + 1, this.six ? { hits: this.sixHits, three } : null, this.season);
    this.lights.push(l);
    ctx.spawnProjectile(l);
    noteArrow(ctx.physics, l, this, p.id);
    ctx.events.emit('throw', { ownerId: this.id, projectileId: l.id, pos: { ...from }, vel: l.velocity(), kind: 'light' });
    this.sent++;
    if (this.sent === 1) this.booked = null; // (they leave her: from here on nothing moves them)
    if (this.sent < this.count()) return true;
    this.afterSpell();
    if (SORCERESS.lights.comeBack) {
      const fly = dist3(from, to) / SORCERESS.lights.speed;
      const back = ctx.time + 2 * fly + SORCERESS.lights.hang;
      this.squad!.reserveInterval(`sorceress:${this.id}:back`, this.id, back - fly - 1, back, ctx.time);
    }
    return true;
  }
  /** Her last light has left, the ring has burst or the wave has broken. */
  private afterSpell(still: number = CLOSE.staff.still): void {
    this.owedUntil = -Infinity;
    this.slotLeft = SORCERER.turnTail;
    this.rest(this.restTime());
    this.setBack = 0;
    this.stillLeft = still;
  }
  /** Another caster of her kind, or a sorcerer, casting or with fire in the air. */
  private busyCaster(ctx: SimContext): boolean {
    return ctx.actors.some((a) => a !== this && ((a instanceof SorceressActor && !a.retired && a.casting()) || (isSorcerer(a) && !a.isRetired() && a.casting())));
  }
  /** He is up where she came down from (or in a place that calls her down): from below she casts at nobody there. */
  /** True only in a battle with `acts` when (x, z) lies outside her open act's ground (0 battleOf calls/step, Lead ae52fff5 #3). */
  private offSeason(ctx: SimContext, x: number, z: number): boolean {
    return this.stage === 'ground' && this.seasonBattle !== null && !onActiveGround(ctx.physics, this.seasonBattle, x, z, undefined, false);
  }
  /** Shortest return point inside her open act's ground (clamps to nearest active act box, inset 0.6 m, else `this.home`). */
  private seasonReturn(ctx: SimContext): Vec3 {
    const b = this.seasonBattle;
    const acts = (b as { acts?: { ground?: readonly Box3[]; roams?: boolean; keepers?: readonly number[]; mains?: readonly number[]; members?: readonly number[]; caster?: number }[] } | null)?.acts;
    const own = acts?.find((a) => a.keepers?.includes(this.id) || a.mains?.includes(this.id) || a.members?.includes(this.id) || a.caster === this.id);
    const boxes = [...(own?.roams ? (b?.ground ?? []) : []), ...(acts?.flatMap((a) => a.ground ?? []) ?? [])].filter((q) => onActiveGround(ctx.physics, b!, (q.min.x + q.max.x) / 2, (q.min.z + q.max.z) / 2, undefined, false));
    let best: Vec3 = this.home, bestD = Infinity;
    for (const q of boxes) {
      const m = 0.6;
      const x = clamp(this.pos.x, q.min.x + m, q.max.x - m);
      const z = clamp(this.pos.z, q.min.z + m, q.max.z - m);
      const d = Math.hypot(x - this.pos.x, z - this.pos.z);
      if (d < bestD) { bestD = d; best = { x, y: this.pos.y, z }; }
    }
    return best;
  }
  /** Fly back inside her active season ground at full speed, steering around any solid wall rather than through it (Lead ae52fff5 #2). */
  private flyBackToSeason(ctx: SimContext): void {
    const goal = this.seasonReturn(ctx);
    const dx = goal.x - this.pos.x, dz = goal.z - this.pos.z, d = Math.hypot(dx, dz);
    if (d <= 0.2) return this.go(null, 0);
    const clear = (dir: { x: number; z: number }, probe: number) => {
      for (const t of [0.6, Math.min(probe, d)]) {
        if (ctx.physics.querySolids(bodyBox({ pos: { x: this.pos.x + dir.x * t, y: this.pos.y, z: this.pos.z + dir.z * t }, radius: R, height: H })).length > 0) return false;
      }
      return true;
    };
    const direct = { x: dx / d, z: dz / d };
    if (clear(direct, 2.0)) { this.flyTo(ctx, goal, SORCERER.fly, 0.2); return; }
    const base = Math.atan2(dz, dx);
    for (const off of [0.6, -0.6, 1.2, -1.2, 1.7, -1.7, 2.2, -2.2]) {
      const dir = { x: Math.cos(base + off), z: Math.sin(base + off) };
      if (clear(dir, 2.0)) return this.go(dir, SORCERER.fly);
    }
    this.flyTo(ctx, goal, SORCERER.fly, 0.2);
  }
  private upThere(): boolean {
    if (this.galleryState === 'on') return false;
    const q = this.stood;
    return !!q && this.perched && (this.called(q) || (!this.calls.length && q.y > this.post.y - 1.5));
  }
  private called(q: Vec3): boolean {
    return this.calls.some((b) => q.x >= b.min.x && q.x <= b.max.x && q.y >= b.min.y - 0.05 && q.y <= b.max.y && q.z >= b.min.z && q.z <= b.max.z);
  }
  /** Start a spell if every rule allows it; else say what she waits for. */
  /** Exact spell choice, warning, lasts and longest for a ground/up cast from `fromPos` (shared by tryCast and Step-1 stall booking, Lead 48cd3f90). */
  private planSpell(ctx: SimContext, P: Vec3, fromPos: Vec3, up: boolean) {
    const d = distXZ(fromPos, P);
    const W = SORCERESS.wave;
    // Temporarily evaluate newWave from `fromPos` without mutating this.pos
    const saved = this.pos;
    this.pos = fromPos;
    const wave = !up && this.galleryState !== 'on' && this.stage === 'ground' && !this.astray && d > SORCERESS.burst.within && d < W.ahead + W.travel && ctx.time >= this.waveAt - 1e-9 && this.hers(ctx, P.x, P.z) ? this.newWave(ctx, P) : null;
    this.pos = saved;
    const spell: SorceressSpell = !up && this.stage === 'ground' && d <= SORCERESS.burst.within ? 'burst' : wave?.runsAhead() ? 'wave' : 'lights';
    const L = SORCERESS.lights;
    const six = spell === 'lights' && !up && this.sixDue();
    const warning = spell === 'burst' ? SORCERESS.burst.draw : spell === 'wave' ? W.swell + W.rise : SORCERESS.charge;
    const spread = leavesAt(L.count * (six ? 2 : 1) - 1, six);
    const lasts = spell === 'burst' ? 0 : spell === 'wave' ? W.travel / W.speed : spread;
    const longest = spell === 'burst' ? warning + 0.3 : spell === 'wave' ? warning + lasts + WARP.gone + 0.3 : warning + WARPS * (WARP.gone + SORCERESS.charge - WARP.afterCharge) + CLOSE.staff.most + SORCERER_AI.waits + spread + (2 * L.far) / L.speed + L.hang + 0.3;
    return { spell, wave, six, warning, spread, lasts, longest };
  }
  private tryCast(ctx: SimContext, P: Vec3, bookedSpell: SorceressSpell | null = null): boolean {
    const p = ctx.player!;
    const no = (why: string) => {
      this.waiting = why;
      return false;
    };
    if (this.tune?.keepsToGround && this.boxes && !onGround(this.boxes, P.x, P.z)) return no('off her ground');
    const gInd = Boolean(this.tune?.seekPagodaLower && this.indoors && !this.upThere());
    if (gInd && ctx.time - this.lastIndoorsCastAt < 4.5 - 1e-6) return no('rest');
    if ((!this.seen && !gInd) || edgeBetween(ctx, this, p)) return no('sight');
    if (this.stillLeft > 0) return no('her opening');
    if (this.respect.state() !== 'none' || ctx.time < this.calmFrom - 1e-9) return no('his Berserk');
    if (ctx.time < this.quietUntil) return no('just arrived');
    if (this.lightsOut()) return no('her lights');
    if (this.lift < SORCERER.height - SORCERESS.stray) return no('taking off');
    if (this.dartAt > -Infinity && ctx.time < this.dartAt - CLOSE.leave.every + CLOSE.afterDash) return no('just come out of her dash');
    const d = distXZ(this.pos, P);
    const up = this.stage !== 'perch' && this.upThere();
    if (this.stage === 'perch') {
      if (dist3(this.pos, P) > SORCERESS.perch.range) return no('range');
      if (this.stood && ctx.physics.groundHeight(this.stood.x, this.stood.z, this.stood.y + 0.1).solid) return no('he is not on open ground');
    } else if (up) {
      // Only lights, and only at someone standing above her. `held` requires a live battle; edgeBetween checked his feet on its active ground.
      if (this.stage !== 'ground' || !this.held || !battleOf(ctx.level, this.groupId)?.sorceressCastsUp || !p.view().grounded || (!this.indoors && this.balconyLineLostFor < 1.5 && this.upPicLostFor < 3.0 && p.pos.y <= this.pos.y)) return no('he is up there');
    }
    if (d > SORCERESS.flees.beyond && this.leavesFor >= SORCERESS.flees.after) return no('he leaves');
    if (this.fortId !== undefined && bossHoldsAlliesAt(ctx, this.fortId)) return no('the boss holds');
    if (inGlade(ctx.level, P)) return no('glade');
    this.answers = this.answers.filter((t) => ctx.time - t <= SORCERER_AI.answerFor);
    const sheltered = nearShrine(ctx.level, P, ARCHER_AI.noDraw.shrineR, ARCHER_AI.noDraw.shrineDy);
    if (sheltered && !this.answers.length) return no('shrine');
    if (!ctx.physics.lineOfSight(this.mirror(), chestOf(p), isStairGuard) || !ctx.physics.lineOfSight(chestOf(p), { x: this.pos.x, y: this.pos.y + SORCERESS.mirror.up, z: this.pos.z }, isStairGuard)) return no('line');
    const inPic = up && this.indoors ? inFrame(ctx.input, { ...this.pos, y: this.pos.y + 1.2 }) : wholeOnScreen(ctx, this.pos);
    const crampedAfter = this.tune?.fastStall ? 4.5 : SORCERESS.cramped.after;
    const upWait = this.tune?.fastUp ? 1.0 : 3.0;
    const blind = !up && !inPic && this.stage === 'ground' && (this.noPlace || gInd) && this.crampedFor >= crampedAfter - 1e-9;
    if (!(up && (this.balcony || this.indoors) && ctx.time - this.outsideSince >= upWait - 1e-9) && !inPic && !blind) return no('his picture');
    const W = SORCERESS.wave;
    const L = SORCERESS.lights;
    const { spell, wave, six, warning, spread, lasts, longest } = this.planSpell(ctx, P, this.pos, up || blind || gInd); // (`blind`/`gInd`: her lights only, never a wave into a doorway)
    if (bookedSpell && spell !== bookedSpell) return no('spell changed');
    // from here on she could really cast: she is a waiter in the shared queue
    stampEligible(this.elig, ctx.time, ctx.dt, p.id);
    if (this.busyCaster(ctx)) return no('another caster');
    const at = ctx.time + warning;
    const far = dist3(this.mirror(), chestOf(p));
    // The player can run with the crest. Reserve the whole roll, not just the crossing at his starting place; stepWave releases it at the break.
    const win = spell === 'lights'
      ? { from: at + far / L.speed - LANDS, to: at + far / L.speed + spread + LANDS }
      : { from: at - LANDS, to: at + lasts + LANDS };
    const sq = this.squad!;
    // (in a heart battle the shared turn takes the place of the book: she asks on every step on which she could cast, or she loses her place in its queue)
    if (!bookedSpell) {
      if (sq.turn) {
        if (!sq.turn.ask(this.id, ctx.time, sheltered && this.answers.length > 0, warning, longest)) return no('the shared turn');
      } else {
        if (!shotBookFor(sq).canLand(this.id, win.from, win.to, SORCERER.shotSpacing)) return no('shot spacing');
        for (let t = win.from; t < win.to + 0.1; t += 0.1) if (!sq.canSlash(this.id, Math.min(t, win.to), ctx.time)) return no('blow spacing');
      }
      this.elig.admitAt = ctx.time;
      // In a two-lane heart battle, a caster on the blades' lane (outside lanes.far) answers to the shared turn alone; the archers' budget and throw token do not refuse her.
      const farLane = battleOf(ctx.level, this.groupId)?.lanes?.far;
      const bladesLane = !!sq.turn && !!farLane && !farLane.includes(this.id);
      if (!bladesLane) {
        // (the far lane's next turn is hers by the caster's share: the archers' budget does not keep her from it)
        if (!sq.turn?.farDue(this.id, ctx.time) && !maySlot(ctx.physics, ctx.actors, this, p.id, ctx.time, ctx.dt, false, warning + lasts + SORCERER.turnTail)) return no('turn');
        if (!sq.requestThrow(this.id)) return no('throw token');
      }
    }
    if (sheltered) this.answers.shift();
    this.waiting = null;
    this.slotTo = p.id;
    this.book(ctx, win.from, win.to);
    // When bookedSpell is set, the turn was already begun at the Step-1 stall warp with this exact spell's warning+move and longest+move (Lead 48cd3f90).
    if (!bookedSpell) sq.turn?.begin(this.id, ctx.time, ctx.time + longest);
    this.act = spell === 'burst' ? 'draw' : spell === 'wave' ? 'wave' : 'charge';
    this.chargingUp = blind || (up && (this.balcony || this.indoors));
    this.crampedFor = 0;
    if (gInd) this.lastIndoorsCastAt = ctx.time;
    if (this.gallery && this.galleryState === 'none' && this.galleryTrips === 1) this.galleryCastSinceBack = true;
    this.actT = this.sent = this.chargeWarps = 0;
    this.six = six;
    if (spell === 'wave') {
      this.wave = wave;
      this.waveAt = ctx.time + (this.tune?.waveEvery ?? W.every);
      this.stats.casts.wave++;
      this.endGive(ctx);
      // Stop on the warning line, rather than coasting away while the swell rises.
      this.vel.x = this.vel.z = 0;
    }
    this.ward.cast(true);
    this.wantYaw = yawToward(this.pos, P);
    this.tell(ctx, warning);
    return true;
  }

  // ---------------------------------------------------------------- his Berserk
  /** Once a step, before she decides anything. */
  private heed(ctx: SimContext): void {
    const was = this.respect.state();
    const now = this.respect.step(inBerserk(ctx.player), this.aware === 'alert' || this.aware === 'searching');
    if (was !== 'none' && now === 'none') this.calmFrom = ctx.time + SORCERESS.calm;
    if (now === 'none') this.fled = false;
  }
  /** Has this very hit of his taken her past what she bears of one Berserk? Once in each: she lets go of any spell and warps far away. */
  private breaksAway(): boolean {
    if (this.fled || this.respect.state() === 'none' || this.respect.cost() <= this.health.max * BERSERK_RESPECT.share) return false;
    this.fled = true;
    return true;
  }
  /** (the shared rule has no reset: a step without Berserk ends its count, and the next one begins at nothing) */
  private forgetBerserk(): void {
    this.respect.step(false, false);
    this.calmFrom = -Infinity;
    this.fled = false;
  }
  /** m a warp of hers has to end from him: more than usual once this Berserk has cost her more than half, the very blow that did it included. */
  private keepOff(): number {
    const s = this.respect.state();
    const flees = s === 'away' || (s === 'wary' && this.respect.cost() > this.health.max * BERSERK_RESPECT.share);
    return flees ? BERSERK_RESPECT.keep : WARP.fromPlayer;
  }

  // ---------------------------------------------------------------- the warp
  /** A hit of his has landed on her while she was open: she is off on this very step. False: she may not, or there is no place (it is tried again for a moment). */
  private warpOff(ctx: SimContext): boolean {
    const p = ctx.player;
    if (this.dead || this.slip || this.keeps || this.stage === 'down' || !p?.alive()) return false;
    const to = this.stage === 'perch' ? this.perchPlace(ctx, p.pos) : this.warpPlace(ctx, p.pos, false);
    if (!to) {
      this.owedUntil = ctx.time + SORCERESS.owed.time;
      this.slipAt = ctx.time + SORCERESS.owed.retry;
      return false;
    }
    this.beginSlip(ctx, to, false);
    return true;
  }
  /** On her own clock: a warp still owed to her, or one to a hider. */
  private wantsSlip(ctx: SimContext): boolean {
    const p = ctx.player;
    if (!p?.alive() || ctx.time < this.slipAt || edgeBetween(ctx, this, p)) return false;
    if (ctx.time < this.owedUntil) return this.warpOff(ctx);
    const awake = this.aware === 'alert' || this.aware === 'searching';
    if (this.stage !== 'ground' || this.act !== 'none' || this.astray || !awake || this.respect.state() !== 'none') return false;
    if (this.sinceSeen < SORCERESS.hider.unseen - 1e-9 || this.upThere()) return false;
    const to = this.warpPlace(ctx, p.pos, true);
    if (!to) {
      this.slipAt = ctx.time + SORCERESS.hider.retry;
      return false;
    }
    this.beginSlip(ctx, to, true);
    return true;
  }
  private beginSlip(ctx: SimContext, to: Vec3, hider: boolean): void {
    if (this.gallery && this.galleryState === 'on' && !boxContains(this.gallery.box, to)) { this.galleryState = 'none'; this.galleryCastSinceBack = false; }
    // (the burst is for one who stands under her: gone from there, she does not draw in any more. A charge, or lights still to leave, wait; the wave
    // is on its way without her)
    if (this.act === 'draw') this.breakOff(ctx);
    else if (this.act === 'cast' && this.sent >= this.count()) {
      this.endAct();
      this.squad!.releaseThrow(this.id);
    }
    this.stillLeft = this.struckFor = 0;
    this.owedUntil = this.dartUntil = -Infinity;
    this.vel = { x: 0, y: 0, z: 0 };
    this.endGive(ctx);
    this.slip = beginWarp(ctx, this.id, this.pos, to, hider);
    this.forth = false;
    if (!hider && this.act !== 'none') this.chargeWarps++;
    this.stats.slips[hider ? 'hider' : 'blows']++;
  }
  /** Four rings round the player, the middle of his picture first. */
  private beginStallSearch(ctx: SimContext): void {
    const cf = Math.atan2(Math.cos(ctx.input.cameraYaw), Math.sin(ctx.input.cameraYaw));
    const cands: Array<{ r: number; a: number }> = [];
    for (const r of [3.6, 5.5, 8.5, 11.5]) {
      for (const d of [0, 0.08, -0.08]) cands.push({ r, a: cf + d });
      const nAng = r >= 8.5 ? 24 : 16;
      for (let i = 0; i < nAng; i++) cands.push({ r, a: (i * Math.PI * 2) / nAng });
    }
    this.stallSearch = { cands, idx: 0, step1: null, step2: null };
  }
  /** Steps 1 & 2 (Lead f11bc9c9 + b253045d, autumn acts ground only): 1 ring per step, single pass for both Step 1 (in picture) and Step 2 (nearest middle of picture). */
  private stepLadyStallSearch(ctx: SimContext, P: Vec3): boolean {
    const st = this.stallSearch;
    if (!st) return false;
    const G = this.ground!;
    const camYaw = ctx.input.cameraYaw;
    const chestP = { x: P.x, y: P.y + 1.0, z: P.z };
    const end = Math.min(st.cands.length, st.idx + 12);
    for (; st.idx < end; st.idx++) {
      const { r, a } = st.cands[st.idx];
      const x = P.x + Math.cos(a) * r, z = P.z + Math.sin(a) * r;
      if (this.offSeason(ctx, x, z)) continue;
      const fy = G.at(ctx, x, z);
      if (fy === null || G.bank(ctx, x, z)) continue;
      const ceil = G.room(ctx, x, z);
      const yTop = Math.max(fy + 0.5, Math.min(fy + SORCERER.height, Number.isFinite(ceil) ? ceil - H - 0.1 : Infinity));
      let c1: Vec3 | null = null;
      let c2: Vec3 | null = null;
      for (const y of yTop > fy + 1.2 ? [yTop, fy + 1.0] : [yTop]) {
        const c = { x, y, z };
        if (ctx.physics.querySolids(bodyBox({ pos: c, radius: R, height: H })).length > 0) continue;
        if (!ctx.physics.lineOfSight({ x, y: y + SORCERESS.mirror.up, z }, chestP, isStairGuard)) continue;
        if (!c2) c2 = c;
        if (wholeOnScreen(ctx, c)) { c1 = c; break; }
        const cam = ctx.input.cameraPos;
        if (y === yTop && cam && !ctx.physics.lineOfSight(cam, { x, y: y + H, z })) continue;
        break;
      }
      if (c1) {
        const sc = distXZ(this.pos, c1);
        if (!st.step1 || sc < st.step1.score) st.step1 = { pos: c1, score: sc };
      }
      if (c2) {
        const ang = Math.abs(wrapAngle(yawToward(P, c2) - camYaw));
        if (!st.step2 || ang < st.step2.score) st.step2 = { pos: c2, score: ang };
      }
    }
    if (st.step1) {
      const to = st.step1.pos;
      const sq = this.squad;
      if (sq?.turn && !this.forth) {
        // (he sees her and it is only the turn she waits for. Without a line to him she goes all the same: behind a low thing he sees her over it)
        if (this.waiting !== 'line' && this.waiting !== 'sight' && wholeOnScreen(ctx, this.pos)) {
          this.stallSearch = null;
          return false;
        }
        if (!wholeOnScreen(ctx, to)) {
          this.stallSearch = null;
          return false;
        }
        // Cache plan once per landing spot so newWave/hers never repeats per step while waiting on the turn (Lead dbe0dabd).
        const plan = st.step1.plan ?? (st.step1.plan = (() => {
          const pl = this.planSpell(ctx, P, to, false);
          return { spell: pl.spell, warning: pl.warning, longest: pl.longest };
        })());
        const moveDur = WARP.gone + ctx.dt;
        if (!sq.turn.ask(this.id, ctx.time, false, plan.warning + moveDur, plan.longest + moveDur)) {
          st.idx = st.cands.length;
          this.waiting = 'the shared turn';
          return false;
        }
        if (!sq.requestThrow(this.id)) {
          st.idx = st.cands.length;
          this.waiting = 'throw token';
          return false;
        }
        this.elig.admitAt = ctx.time;
        sq.turn.begin(this.id, ctx.time, ctx.time + plan.longest + moveDur);
        this.stallBookedSpell = plan.spell;
        this.stats.stallTurnWarps++;
      }
      this.stallSearch = null;
      this.beginSlip(ctx, to, false);
      return true;
    }
    if (st.idx < st.cands.length) return false;
    const to = st.step2?.pos ?? null;
    this.stallSearch = null;
    if (to) {
      this.stats.step2Warps++;
      this.beginSlip(ctx, to, false);
      return true;
    }
    return false;
  }
  private warpPlace(ctx: SimContext, P: Vec3, hider: boolean, off = this.keepOff()): Vec3 | null {
    const G = this.ground!;
    // (she arrives in the air and roused, however she stood)
    G.afoot = G.homeward = false;
    return pickWarpSpot(ctx, {
      pos: this.pos,
      player: P,
      height: SORCERER.height,
      ground: G,
      floor: (c, x, z) => this.floor(c, x, z),
      sees: (c, x, z, q) => this.sees(c, x, z, q),
      inside: (x, z) => this.insideEdge(ctx, x, z),
      rng: this.rng,
      hider,
      minFromPlayer: off,
    });
  }
  /** Is x / z well inside her own boxes (true: she has none), and as far on her side of every battle's edge? */
  private insideEdge(ctx: SimContext, x: number, z: number): boolean {
    const b = this.boxes;
    const e = SORCERESS.edge;
    const all = (ok: (x: number, z: number) => boolean) => ok(x, z) && ok(x - e, z) && ok(x + e, z) && ok(x, z - e) && ok(x, z + e);
    if (b && !all((a, c) => onGround(b, a, c))) return false;
    return !ctx.level.battles || !keepsToEdge(ctx.physics, this) || all((a, c) => !wrongSide(ctx.physics, this, a, c));
  }
  /** Struck by a throw on her balcony: another place along it, over the same floor, hanging as high over it as at her post. */
  private perchPlace(ctx: SimContext, P: Vec3): Vec3 | null {
    const S = SORCERESS.perchWarp;
    const under = (x: number, z: number): number => ctx.physics.groundHeight(x, z, this.post.y + 0.1).y;
    const over = this.post.y - under(this.post.x, this.post.z);
    const l = distXZ(this.pos, P) || 1;
    const u = { x: (this.pos.x - P.x) / l, z: (this.pos.z - P.z) / l };
    // (a balcony on her battle's ground is not left either)
    const kept = !!ctx.level.battles && keepsToEdge(ctx.physics, this) && !wrongSide(ctx.physics, this, this.post.x, this.post.z);
    let best: Vec3 | null = null;
    let least = Infinity;
    for (const r of [S.about, 3, 5, 2.5, 6, S.near])
      for (let i = 0; i < 24; i++) {
        const f = forwardFromYaw((i * Math.PI) / 12);
        const x = this.pos.x + f.x * r;
        const z = this.pos.z + f.z * r;
        const y = under(x, z);
        const to = { x, y: y + over, z };
        if (Math.abs(to.y - this.post.y) > S.level || distXZ(to, this.post) > WARP.far || dist3(to, P) < this.keepOff()) continue;
        if (kept && wrongSide(ctx.physics, this, x, z)) continue;
        // (floor under the whole of her, not only under her middle)
        if ([[R, 0], [-R, 0], [0, R], [0, -R]].some(([a, b]) => Math.abs(under(x + a, z + b) - y) > 0.3)) continue;
        if ((ctx.physics.waterAt(x, z)?.depth ?? 0) > 0.05 || !this.fits(ctx, to)) continue;
        if (!ctx.physics.lineOfSight({ x, y: to.y + SORCERESS.mirror.up, z }, { x: P.x, y: P.y + 1, z: P.z }, isStairGuard) || !wholeOnScreen(ctx, to)) continue;
        const c = Math.abs(f.x * u.x + f.z * u.z) * 3 + Math.abs(r - S.about) * 0.5 + this.rng.next() * 0.5;
        if (c >= least) continue;
        least = c;
        best = to;
      }
    return best;
  }
  private stepSlip(ctx: SimContext): void {
    const s = this.slip!;
    const there = stepWarp(ctx, this.id, s, (to) => {
      this.pos = { ...to };
      this.lift = SORCERER.height;
      if (ctx.player?.alive()) this.yaw = this.wantYaw = yawToward(this.pos, ctx.player.pos);
    });
    if (!there) return;
    this.slip = null;
    this.ward.raise(); // (after every warp)
    if (this.stage === 'down') return this.arrive(ctx); // (no way down was free: this warp was it)
    this.dartAt = Math.max(this.dartAt, ctx.time);
    if (s.hider) {
      // (the pause is for one who has not struck her)
      this.quietUntil = ctx.time + SORCERESS.hider.quiet;
      this.sinceSeen = 0;
      if (ctx.player?.alive()) this.becomeAlert(ctx, 'sight', ctx.player.pos);
      return;
    }
    this.quietUntil = ctx.time;
    this.struckFor = 0;
    if (this.act === 'none') this.restLeft = 0; // struck, she answers at once
    else if (this.act !== 'wave') this.runOn(ctx, s.t);
  }
  /** Arrived in the middle of a spell: it runs on from here, and nothing leaves her sooner than WARP.afterCharge from now. */
  private runOn(ctx: SimContext, gone: number): void {
    const due = this.act === 'charge' ? SORCERESS.charge : leavesAt(this.sent, this.six);
    this.fan = null; // (seen from here the old middle line means nothing: what is left of six is aimed anew)
    // (rule 2: the warp never costs her an attack — the charge runs on during the 0.35 s vanish;
    //  nothing leaves sooner than 0.5 s after the 1st arrival, or 0.05 s after repeated warps in the same charge)
    this.actT += gone;
    const wait = this.chargeWarps <= 1 ? WARP.afterCharge : WARP.afterChargeLater;
    const back = Math.max(0, this.actT - (due - wait));
    this.actT -= back;
    if (this.act !== 'charge') return;
    this.actT -= this.rebook(ctx, back);
    this.tell(ctx, SORCERESS.charge - this.actT);
  }
  private endSlip(ctx: SimContext, reason: string): void {
    if (!this.slip) return;
    this.slip = null;
    cancelWarp(ctx, this.id, this.pos, reason);
  }

  // ---------------------------------------------------------------- high up, and down once
  /** On her balcony: she stays exactly where she is, looks, and casts her lights at who stands in the open. */
  private watch(ctx: SimContext, P: Vec3 | null): void {
    this.vel = { x: 0, y: 0, z: 0 };
    if (this.aware === 'unaware') this.wantYaw = this.postYaw;
    else if (this.aware !== 'alert') this.investigate(ctx, this.aware === 'searching');
    else if (P && !this.keeps && this.struckFor <= 0 && this.act === 'none' && this.flourish <= 0 && this.restLeft <= 0) this.tryCast(ctx, P);
    this.turn(ctx.dt);
  }
  private comeDown(ctx: SimContext): void {
    if (this.stage !== 'perch' || this.dead || (ctx.level.battles && standsBy(ctx.physics, this))) return;
    this.breakOff(ctx);
    this.stillLeft = 0;
    this.stage = 'down';
    this.wayT = 0;
    this.stats.cameDownAt = ctx.time;
    if (ctx.player?.alive() && this.aware !== 'alert') this.becomeAlert(ctx, 'sight', ctx.player.pos);
    this.way = this.wayDown(ctx);
    const { time, most, ease } = SORCERESS.down;
    // (as long as it is in the air, its rise over the balcony's edge included)
    let far = 0;
    if (this.way) for (let s = 0.25; s < this.way.len + 0.25; s += 0.25) far += dist3(this.way.at(s - 0.25), this.way.at(Math.min(s, this.way.len)));
    this.wayTime = Math.max(time, ease + far / most);
  }
  /** The way to the middle of her ground, or to the nearest place on it that a way round every solid leads to. */
  private wayDown(ctx: SimContext): Crossing | null {
    for (const r of [0, 1.5, 3, 4.5])
      for (let i = 0; i < (r ? 8 : 1); i++) {
        const f = forwardFromYaw((i * Math.PI) / 4);
        const x = this.home.x + f.x * r;
        const z = this.home.z + f.z * r;
        if (this.ground!.at(ctx, x, z) === null) continue;
        const way = new Crossing(ctx, { ...this.pos }, { x, y: this.floor(ctx, x, z) + SORCERER.height, z });
        let free = way.len > 0.01;
        for (let s = 0.1; s < way.len && free; s += 0.1) free = this.fits(ctx, way.at(s));
        if (free) return way;
      }
    console.error(`[sorceress] ${this.id}: no free way from her place down to her ground (she warps there instead)`);
    return null;
  }
  private fits(ctx: SimContext, pos: Vec3): boolean {
    return ctx.physics.querySolids(bodyBox({ pos, radius: R, height: H })).length === 0;
  }
  /** One step of the way down: `wayTime` in all, its speed even but for the start and the stop. */
  private glide(ctx: SimContext): void {
    const [T, E] = [this.wayTime, SORCERESS.down.ease];
    const was = { ...this.pos };
    const share = (t: number): number => {
      const v = 1 / (T - E); // (of the way, a second)
      if (t < E) return (v * t * t) / (2 * E);
      return t <= T - E ? v * (t - E / 2) : 1 - (v * (T - t) * (T - t)) / (2 * E);
    };
    const t = Math.min(T, this.wayT + ctx.dt);
    const W = this.way;
    this.waiting = 'coming down';
    if (W) {
      const to = W.at(W.len * share(t));
      // (never into anything put in her way since: she waits before it)
      if (this.fits(ctx, to) || !this.fits(ctx, was)) {
        this.pos = to;
        this.wayT = t;
      }
    } else this.wayT = t;
    const P = this.target(ctx) ?? this.lastKnown;
    if (P) this.wantYaw = yawToward(this.pos, P);
    this.turn(ctx.dt);
    this.vel = { x: (this.pos.x - was.x) / ctx.dt, y: (this.pos.y - was.y) / ctx.dt, z: (this.pos.z - was.z) / ctx.dt };
    if (this.wayT < T - 1e-9) return;
    if (!W) return this.warpDown(ctx);
    this.arrive(ctx);
  }
  /** NO WAY DOWN IS FREE (shut shutters): her ordinary warp takes her, its sign and its place too: in his picture, on her ground, never within SORCERESS.down.clear of him.
   *  Is there no such place, she stays up here and asks again. Has she to stand by meanwhile, she is back at her post, as if nobody had called her. */
  private warpDown(ctx: SimContext): void {
    if (this.keeps) {
      this.stage = 'perch';
      return;
    }
    const p = ctx.player;
    if (!p?.alive() || ctx.time < this.slipAt) return;
    const off = Math.max(this.keepOff(), SORCERESS.down.clear), to = this.warpPlace(ctx, p.pos, false, off);
    if (to && distXZ(to, p.pos) >= SORCERESS.down.clear) this.beginSlip(ctx, to, false);
    else this.slipAt = ctx.time + SORCERESS.owed.retry;
  }
  /** She is down: from here she fights on her ground. */
  private arrive(ctx: SimContext): void {
    this.stage = 'ground';
    this.way = null;
    this.vel = { x: 0, y: 0, z: 0 };
    this.lift = SORCERER.height;
    this.stats.arrivedAt = ctx.time;
    this.rest(SORCERESS.first);
  }

  // ---------------------------------------------------------------- where she flies
  private go(dir: { x: number; z: number } | null, speed: number): void {
    this.heading = dir;
    this.wish = dir ? { x: dir.x * speed, z: dir.z * speed } : { x: 0, z: 0 };
  }
  /** Is her next spell due? */
  private due(): boolean {
    return this.flourish <= 0 && this.restLeft <= 0;
  }
  private fight(ctx: SimContext, P: Vec3 | null): void {
    if (!P) return;
    if (this.keeps) return this.go(null, 0);
    if (this.stallBookedSpell && !this.slip) {
      const booked = this.stallBookedSpell;
      this.stallBookedSpell = null;
      if (this.tryCast(ctx, P, booked)) {
        this.stats.stallTurnCharges++;
        this.forth = false;
        if (this.seasonBattle !== null && this.stage === 'ground') {
          this.stallClock.step(ctx.dt, true, false, true);
          this.stallSearch = null;
        }
        return;
      }
      const why = this.waiting ?? 'other';
      this.stats.stallTurnDropped[why] = (this.stats.stallTurnDropped[why] ?? 0) + 1;
      this.squad?.turn?.end(this.id, ctx.time);
      this.squad?.releaseThrow(this.id);
    }
    const due = this.due();
    if (due && this.tryCast(ctx, P)) {
      this.tuneStallFor = 0;
      this.warpOffFails = 0;
      this.forth = false;
      if (this.seasonBattle !== null && this.stage === 'ground') {
        this.stallClock.step(ctx.dt, true, false, true);
        this.stallSearch = null;
      }
      return;
    }
    if (this.tune?.stallClock) {
      if (this.act !== 'none' || !due || (this.waiting !== 'line' && this.waiting !== 'his picture' && this.waiting !== 'sight')) this.tuneStallFor = 0;
      else if ((this.tuneStallFor += ctx.dt) >= 3.0) { this.tuneStallFor = 0; if (this.warpOff(ctx)) this.warpOffFails = 0; else this.warpOffFails++; return; }
    }
    const heldByTurn = LADY_HOLD_ON_TURN.on && this.seasonBattle !== null && this.stage === 'ground' && due && this.waiting === 'the shared turn' && wholeOnScreen(ctx, this.pos);
    if (this.seasonBattle !== null && this.stage === 'ground' && !this.upThere()) {
      // (let go by her battle: she shows herself at once, by the same search as when she cannot reach him)
      if (this.forth && this.aware === 'alert' && !this.stallSearch) this.beginStallSearch(ctx);
      const standing = !this.seen || this.waiting === 'sight' || this.waiting === 'line' || this.waiting === 'his picture';
      if (this.aware === 'alert' && !this.stallSearch && !heldByTurn && this.stallClock.step(ctx.dt, due, standing, false)) {
        this.beginStallSearch(ctx);
      }
      if (this.stallSearch && this.stepLadyStallSearch(ctx, P)) return;
    }
    // (he is up in the pagoda: beside him, as after a blow)
    if (this.forth && this.upThere() && this.aware === 'alert') {
      this.forth = false;
      if (this.warpOff(ctx)) return;
    }
    if (this.indoors && !this.upThere() && this.tune?.seekPagodaLower) { this.seekIndoorLine(ctx, P); if (this.indoorSpots.length > 0 || this.indoorWait !== null || this.indoorJob !== null) { this.wantYaw = yawToward(this.pos, P); return; } }
    if (this.upThere()) {
      if (this.seasonBattle !== null && this.upPicLostFor >= 6.0 && this.warpOff(ctx)) {
        this.upPicLostFor = 0;
        return;
      }
      if (this.balcony) {
        if (this.balconyLineLostFor >= 1.5 || this.upPicLostFor >= 3.0) return this.seekIndoorLine(ctx, P);
        return this.takeWay(ctx, P, distXZ(this.pos, P), SORCERER.drift);
      }
      if (this.indoors) return this.seekIndoorLine(ctx, P);
      if (this.seasonBattle !== null && this.upPicLostFor >= 3.0 && this.warpOff(ctx)) {
        this.upPicLostFor = 0;
        return;
      }
      return this.go(null, 0);
    }
    if (this.respect.state() !== 'none') return this.yieldTo(ctx, P);
    this.keepAway(ctx, P, due && this.waiting === 'his picture', heldByTurn);
  }
  /** Is there a clear line between her mirror, were she hovering at x / z, and a player standing at `P`? */
  /** Smooth extra hover height while seeking a clear doorway line into an elevated indoor room (0 everywhere else). */
  private indoorRaise(ctx: SimContext, x: number, z: number, py = this.stood?.y): number {
    if ((!this.indoors && this.balconyLineLostFor < 1.5 && this.upPicLostFor < 3.0) || py === undefined) return 0;
    return clamp(py + 0.3 - (this.floor(ctx, x, z) + SORCERER.height), 0, 4.5);
  }
  private sees(ctx: SimContext, x: number, z: number, P: Vec3): boolean {
    return ctx.physics.lineOfSight({ x, y: this.floor(ctx, x, z) + SORCERER.height + this.indoorRaise(ctx, x, z, P.y) + SORCERESS.mirror.up, z }, { x: P.x, y: P.y + 1, z: P.z }, isStairGuard);
  }
  /** Clear spell flight from hovering at (x, z) to P's chest (center + ±0.35 m jamb clearance); returns rays cast (<= 4). */
  private clearFlight(ctx: SimContext, x: number, z: number, P: Vec3): { ok: boolean; rays: number } {
    const my = this.floor(ctx, x, z) + SORCERER.height + this.indoorRaise(ctx, x, z, P.y) + SORCERESS.mirror.up;
    const from = { x, y: my, z }, to = { x: P.x, y: P.y + 0.9, z: P.z };
    let rays = 1;
    if (!ctx.physics.lineOfSight(from, to)) return { ok: false, rays };
    rays++;
    if (!ctx.physics.lineOfSight(to, from)) return { ok: false, rays };
    const dx = to.x - from.x, dz = to.z - from.z, len = Math.hypot(dx, dz) || 1;
    const px = (-dz / len) * 0.25, pz = (dx / len) * 0.25;
    rays++;
    if (!ctx.physics.lineOfSight({ x: x + px, y: my, z: z + pz }, to)) return { ok: false, rays };
    rays++;
    if (!ctx.physics.lineOfSight({ x: x - px, y: my, z: z - pz }, to)) return { ok: false, rays };
    return { ok: true, rays };
  }
  /**
   * (Captain 216bac90, Lead c9db3272 — autumn Lady only) Incremental, non-starving search (<= 24 rays/step) for
   * clear outside door/window spots into `battle.indoorRooms`. Finishes any running job before starting another;
   * rotates across distinct found spots after each cast with zero new rays; waits on the door line if none sees P.
   */
  private seekIndoorLine(ctx: SimContext, P: Vec3): void {
    const RADII = [7.5, 9.5, 11.5, 14, 18, 23];
    const ANGLES = 36;
    const TOTAL = RADII.length * ANGLES;
    const RAY_CAP = 8;
    const cellKey = `${Math.round(P.x)},${Math.round(P.y)},${Math.round(P.z)}`;
    const needNew = !this.indoorJob && (
      !this.indoorForP
      || distXZ(P, this.indoorForP) > 1.0
      || (this.indoorSpots.length === 0 && ctx.time >= this.indoorNextAt)
    );
    if (needNew) {
      const cached = this.indoorCache.get(cellKey);
      if (cached && (cached.spots.length > 0 || cached.passes >= 2)) {
        this.indoorSpots = cached.spots.map((q) => ({ ...q }));
        this.indoorSpotIdx = 0;
        this.indoorWait = cached.wait ? { ...cached.wait } : null;
        this.indoorForP = { ...P };
        this.indoorNextAt = ctx.time + 1.0;
      } else {
        const bat = battleOf(ctx.level, this.groupId);
        const rooms = bat?.indoorRooms ?? [];
        const room = rooms.find((b) => boxContains(b, P));
        const roomMid = room ? { x: (room.min.x + room.max.x) / 2, y: P.y, z: (room.min.z + room.max.z) / 2 } : { ...P };
        const phase = ((cached?.passes ?? 0) % 2) * (Math.PI / ANGLES);
        this.indoorJob = { p: { ...P }, idx: 0, found: [], wait: null, roomMid, rooms, phase };
      }
    }
    if (this.indoorJob) {
      const job = this.indoorJob;
      const inAnyRoom = (x: number, z: number) => job.rooms.some((b) => x >= b.min.x - 1.2 && x <= b.max.x + 1.2 && z >= b.min.z - 1.2 && z <= b.max.z + 1.2);
      let rays = 0;
      while (job.idx < TOTAL && rays + 4 <= RAY_CAP) {
        const r = RADII[Math.floor(job.idx / ANGLES)];
        const a = ((job.idx % ANGLES) / ANGLES) * Math.PI * 2 + job.phase;
        job.idx++;
        const x = job.p.x + Math.cos(a) * r, z = job.p.z + Math.sin(a) * r;
        if (inAnyRoom(x, z) || this.offSeason(ctx, x, z) || this.ground!.at(ctx, x, z) === null) continue;
        const cost = distXZ(this.pos, { x, y: 0, z }) + r * 0.25;
        const cf = this.clearFlight(ctx, x, z, job.p);
        rays += cf.rays;
        if (cf.ok) {
          job.found.push({ x, z, cost });
        } else if (rays + 1 <= RAY_CAP) {
          rays++;
          if (this.sees(ctx, x, z, job.roomMid) && (!job.wait || cost < job.wait.cost)) job.wait = { x, z, cost };
        }
      }
      if (rays > this.stats.indoorRaysPerStepMax) this.stats.indoorRaysPerStepMax = rays;
      if (job.idx >= TOTAL) {
        if (this.upPicLostFor >= 3.0) {
          const scored = job.found.map((c) => {
            const y = this.floor(ctx, c.x, c.z) + SORCERER.height + this.indoorRaise(ctx, c.x, c.z, job.p.y);
            return { c, whole: wholeOnScreen(ctx, { x: c.x, y, z: c.z }) ? 0 : 1 };
          });
          scored.sort((a, b) => a.whole - b.whole || a.c.cost - b.c.cost);
          job.found = scored.map((e) => e.c);
        } else {
          job.found.sort((a, b) => a.cost - b.cost);
        }
        const picked: { x: number; z: number }[] = [];
        for (const c of job.found) {
          if (picked.every((q) => Math.hypot(c.x - q.x, c.z - q.z) >= 2.0)) picked.push({ x: c.x, z: c.z });
          if (picked.length >= 6) break;
        }
        this.indoorSpots = picked;
        this.indoorSpotIdx = 0;
        this.indoorWait = job.wait ? { x: job.wait.x, z: job.wait.z } : null;
        this.indoorForP = { ...job.p };
        const k = `${Math.round(job.p.x)},${Math.round(job.p.y)},${Math.round(job.p.z)}`;
        this.indoorNextAt = picked.length === 0 && (this.indoorCache.get(k)?.passes ?? 0) === 0 ? ctx.time : ctx.time + 1.0;
        const prev = this.indoorCache.get(k);
        const passes = (prev?.passes ?? 0) + 1;
        this.indoorCache.set(k, {
          spots: picked.length > 0 ? picked.map((q) => ({ ...q })) : (prev?.spots ?? []),
          wait: this.indoorWait ? { ...this.indoorWait } : (prev?.wait ?? null),
          passes,
        });
        this.indoorJob = null;
      }
    }
    let goal = this.indoorSpots.length > 0
      ? this.indoorSpots[this.indoorSpotIdx % this.indoorSpots.length]
      : this.indoorWait;
    if (this.upPicLostFor >= 3.0 && this.indoorSpots.length > 1) {
      const vis = this.indoorSpots.find((q) => wholeOnScreen(ctx, { x: q.x, y: this.floor(ctx, q.x, q.z) + SORCERER.height + this.indoorRaise(ctx, q.x, q.z, P.y), z: q.z }));
      if (vis) goal = vis;
    }
    if (!goal) return this.go(null, 0);
    if (this.tune?.seekPagodaLower && this.indoors && !this.upThere() && distXZ(this.pos, { x: goal.x, y: 0, z: goal.z }) > 14 && !this.slip) {
      const gy = this.floor(ctx, goal.x, goal.z) + SORCERER.height + this.indoorRaise(ctx, goal.x, goal.z, P.y);
      this.beginSlip(ctx, { x: goal.x, y: gy, z: goal.z }, false);
      return;
    }
    if (distXZ(this.pos, { x: goal.x, y: 0, z: goal.z }) <= 0.35) {
      if (this.indoorArrivedGoal !== goal) { this.indoorArrivedGoal = goal; this.stats.indoorFlightArrivals++; }
      this.indoorStuckFlips = 0; this.indoorBestDist = Infinity;
      if ((!this.seen || this.waiting === 'line') && this.indoorSpots.length > 0) {
        this.indoorStuckFor += ctx.dt;
        if (this.indoorStuckFor >= 0.8) {
          const bad = this.indoorSpots.splice(this.indoorSpotIdx % this.indoorSpots.length, 1)[0];
          const c = this.indoorCache.get(cellKey);
          if (c && bad) {
            c.spots = c.spots.filter((q) => Math.hypot(q.x - bad.x, q.z - bad.z) > 0.1);
            // If every cached spot for this 1 m cell failed `line` (player shifted 0.3-0.5 m inside the cell), allow a fresh search for exact P!
            if (c.spots.length === 0) this.indoorCache.delete(cellKey);
          }
          this.indoorNextAt = ctx.time;
          this.indoorStuckFor = 0;
        }
      } else {
        this.indoorStuckFor = 0;
      }
      return this.go(null, 0);
    }
    // Pattern 2 cure: never delete a valid spot from indoorCache just because the straight flight hit a pagoda corner!
    // When stuck flying round a corner for >= 1.2 s, step outward away from P to clear the eaves/balcony, or cycle spots.
    const distToGoal = distXZ(this.pos, { x: goal.x, y: 0, z: goal.z });
    if (distToGoal < this.indoorBestDist - 1.0) {
      this.indoorBestDist = distToGoal;
      this.indoorStuckFor = 0;
    } else {
      this.indoorStuckFor += ctx.dt;
      if (this.indoorStuckFor >= 1.2) {
        this.indoorDetourSide = -this.indoorDetourSide;
        this.indoorDetour = null;
        this.indoorDetourUntil = -Infinity;
        this.indoorStuckFlips++;
        if (this.indoorStuckFlips >= 2 && this.indoorSpots.length > 0 && !this.slip && !this.offSeason(ctx, goal.x, goal.z)) {
          const gy = this.floor(ctx, goal.x, goal.z) + SORCERER.height + this.indoorRaise(ctx, goal.x, goal.z, P.y);
          this.beginSlip(ctx, { x: goal.x, y: gy, z: goal.z }, true);
          this.stats.indoorFallbackWarps++;
          this.indoorArrivedGoal = goal;
          this.indoorStuckFlips = 0; this.indoorBestDist = Infinity;
        } else if (this.indoorSpots.length > 1) {
          this.indoorSpotIdx = (this.indoorSpotIdx + 1) % this.indoorSpots.length;
        }
        this.indoorStuckFor = 0;
        this.indoorBestDist = distXZ(this.pos, { x: goal.x, y: 0, z: goal.z });
      }
    }
    const dx = goal.x - this.pos.x, dz = goal.z - this.pos.z, d = Math.hypot(dx, dz);
    const direct = { x: dx / d, z: dz / d };
    if (ctx.time < this.indoorDetourUntil && this.indoorDetour && this.ground!.reach(ctx, this.pos, this.indoorDetour, 1.5) >= 1.0) {
      this.go(this.indoorDetour, SORCERER.fly);
    } else if (this.ground!.reach(ctx, this.pos, direct, Math.min(d, 2.5)) >= Math.min(d, 2.0)) {
      this.indoorDetour = null;
      this.flyTo(ctx, { x: goal.x, y: this.pos.y, z: goal.z }, SORCERER.fly, 0.15);
    } else {
      const base = Math.atan2(dz, dx);
      let bestDir: { x: number; z: number } | null = null;
      let bestScore = -Infinity;
      // Committed detour (prefer bearings with >= 3.0 m open reach so she arcs cleanly around NE walls/trees to SE doorway!)
      for (let i = 1; i < 16; i++) {
        const off = (i <= 8 ? i : -(16 - i)) * (Math.PI / 8);
        const dir = { x: Math.cos(base + off), z: Math.sin(base + off) };
        const reach = this.ground!.reach(ctx, this.pos, dir, 6.0);
        if (reach < 0.35) continue;
        const sameSide = (off * this.indoorDetourSide) > 0 ? 1.5 : 0;
        const sc = reach * 2.0 + Math.cos(off) * 1.5 + sameSide;
        if (sc > bestScore) { bestScore = sc; bestDir = dir; }
      }
      this.indoorDetour = bestDir;
      this.indoorDetourUntil = ctx.time + 1.0;
      this.go(bestDir, bestDir ? SORCERER.fly : 0);
    }
  }
  /** GIVING GROUND to a player who is too near: a few metres, slower than he runs, then she stays for a while. */
  private giveGround(ctx: SimContext, P: Vec3, d: number): void {
    const G = CLOSE.give;
    if (this.act === 'charge') {
      this.gave = null;
      return this.takeWay(ctx, P, d, G.charging);
    }
    const v = Math.hypot(this.vel.x, this.vel.z);
    if (this.gave === null && (ctx.time < this.stayUntil || v > G.speed + 1e-6)) return this.go(null, 0);
    if (this.gave !== null) {
      this.gave += Math.hypot(this.pos.x - this.gaveAt.x, this.pos.z - this.gaveAt.z);
      this.gaveAt = { x: this.pos.x, z: this.pos.z };
      if (this.gave + (v * v) / (2 * SORCERER_AI.accel) >= G.far) {
        this.endGive(ctx);
        return this.go(null, 0);
      }
    }
    this.takeWay(ctx, P, d, G.speed);
    if (!this.heading) return this.endGive(ctx);
    if (this.gave !== null) return;
    this.gave = 0;
    this.gaveAt = { x: this.pos.x, z: this.pos.z };
  }
  /** HIS BERSERK: she backs off from him, her face to him, slower than he runs (`away`: as fast as she gives ground in a charge), as far as her
   *  ground, her line to him and his picture allow. Cornered she stays where she is. */
  private yieldTo(ctx: SimContext, P: Vec3): void {
    const G = this.ground!;
    const d = distXZ(this.pos, P);
    this.wantYaw = yawToward(this.pos, P);
    this.endGive(ctx);
    this.dartUntil = -Infinity;
    this.hiddenAbove = 0;
    if (d >= CLOSE.keepMax) return this.go(null, 0);
    const speed = this.respect.state() === 'away' ? CLOSE.give.charging : BERSERK_RESPECT.giveGround;
    if (ctx.time < this.planAt && this.heading && G.reach(ctx, this.pos, this.heading, 0.8) >= 0.8 - 1e-6) return this.go(this.heading, speed);
    this.planAt = ctx.time + SORCERER_AI.replan;
    let best: { x: number; z: number } | null = null;
    let least = Infinity;
    for (let i = 0; i < SORCERER_AI.bearings; i++) {
      const f = forwardFromYaw((i / SORCERER_AI.bearings) * Math.PI * 2);
      const len = G.reach(ctx, this.pos, f, SORCERER_AI.look);
      if (len < 0.8) continue;
      const x = this.pos.x + f.x * len;
      const z = this.pos.z + f.z * len;
      const q = Math.hypot(x - P.x, z - P.z);
      if (q <= d + 0.3 || f.x * (P.x - this.pos.x) + f.z * (P.z - this.pos.z) > 0) continue; // (never toward him)
      const c = Math.max(0, CLOSE.keepMax - q) * 3 + (this.sees(ctx, x, z, P) ? 0 : 8) + Math.max(0, this.aside(ctx, x, z) - 0.45) * 8 + (this.heading ? (1 - (this.heading.x * f.x + this.heading.z * f.z)) * 1.5 : 0);
      if (c >= least) continue;
      least = c;
      best = { x: f.x, z: f.z };
    }
    this.go(best, speed);
  }
  private endGive(ctx: SimContext): void {
    if (this.gave === null) return;
    this.gave = null;
    this.stayUntil = ctx.time + Math.hypot(this.vel.x, this.vel.z) / SORCERER_AI.accel + CLOSE.give.hold;
  }
  /** Keeping her distance, as the sorcerer. Under her a player is not left behind by a dash: her burst is the answer to him. Only when her spell is due and
   *  he does not see her whole from there (`unseen`) does she dash out, once. */
  private keepAway(ctx: SimContext, P: Vec3, unseen: boolean, holdDrift = false): void {
    const G = this.ground!;
    const d = distXZ(this.pos, P);
    if (ctx.time < this.dartUntil && this.heading && G.reach(ctx, this.pos, this.heading, 1) >= 1 - 1e-6) return this.go(this.heading, CLOSE.leave.speed);
    this.dartUntil = -Infinity;
    this.hiddenAbove = unseen && d <= SORCERESS.burst.within ? this.hiddenAbove + ctx.dt : 0;
    if (this.hiddenAbove >= SORCERESS.under && ctx.time >= this.dartAt && this.dart(ctx, P, d)) return;
    if (G.bank(ctx, this.pos.x, this.pos.z)) return this.takeWay(ctx, P, d, SORCERER.fly);
    if (d < CLOSE.keepMin) return this.giveGround(ctx, P, d);
    this.endGive(ctx);
    if (d > CLOSE.keepMax || !this.sees(ctx, this.pos.x, this.pos.z, P)) return this.takeWay(ctx, P, d, SORCERER.fly);
    const out = { x: (this.pos.x - P.x) / d, z: (this.pos.z - P.z) / d };
    if (!wholeOnScreen(ctx, this.pos)) {
      // (cut off by the screen's edge: farther off, if that mends it; else round him, into his picture)
      const more = CLOSE.keepMax - 0.3 - d;
      if (more > 0 && wholeOnScreen(ctx, { x: this.pos.x + out.x * more, y: this.pos.y, z: this.pos.z + out.z * more }) && G.reach(ctx, this.pos, out, 1) >= 1 - 1e-6) return this.go(out, SORCERER.edge);
      if (unseen) return this.takeWay(ctx, P, d, SORCERER.fly);
    }
    if (holdDrift) return this.go(null, 0);
    for (const side of [this.side, -this.side as 1 | -1]) {
      const dir = { x: out.z * side, z: -out.x * side };
      if (G.reach(ctx, this.pos, dir, 1) < 1 - 1e-6) continue;
      this.side = side;
      return this.go(dir, SORCERER.drift);
    }
    this.go(null, 0);
  }
  /** rad between the middle of his picture and a place. */
  private aside(ctx: SimContext, x: number, z: number): number {
    const c = ctx.input.cameraPos;
    return Math.abs(wrapAngle(Math.atan2(x - c.x, z - c.z) - ctx.input.cameraYaw));
  }
  /** At `speed` along the bearing that best mends her distance, her line to the player and her place in his picture. */
  private takeWay(ctx: SimContext, P: Vec3, d: number, speed: number): void {
    const G = this.ground!;
    if (ctx.time < this.planAt && this.heading && G.reach(ctx, this.pos, this.heading, 0.8) >= 0.8 - 1e-6) return this.go(this.heading, speed);
    this.planAt = ctx.time + SORCERER_AI.replan;
    const banked = G.bank(ctx, this.pos.x, this.pos.z);
    const here = G.top(ctx, this.pos.x, this.pos.z);
    // (0.45 rad: well inside the picture's half width)
    const cost = (x: number, z: number): number => {
      const q = Math.hypot(x - P.x, z - P.z);
      return (q < CLOSE.keepMin ? (CLOSE.keepMin - q) * 3 : q > CLOSE.keepMax ? (q - CLOSE.keepMax) * 2 : 0) + (this.sees(ctx, x, z, P) ? 0 : 8) + (G.bank(ctx, x, z) ? 8 + 2 * (G.top(ctx, x, z) - here) : 0) + Math.max(0, this.aside(ctx, x, z) - 0.45) * 8;
    };
    let best: { x: number; z: number } | null = null;
    let least = Infinity;
    for (let i = 0; i < SORCERER_AI.bearings; i++) {
      const f = forwardFromYaw((i / SORCERER_AI.bearings) * Math.PI * 2);
      const len = G.reach(ctx, this.pos, f, SORCERER_AI.look);
      if (len < 0.8 || (this.balcony && G.reach(ctx, this.pos, f, 0.01) < 0.01)) continue;
      const x = this.pos.x + f.x * len;
      const z = this.pos.z + f.z * len;
      const c = cost(x, z) + (Math.hypot(x - P.x, z - P.z) < SORCERER_AI.tooClose ? 10 : 0) + (this.heading ? (1 - (this.heading.x * f.x + this.heading.z * f.z)) * 1.5 : 0);
      if (c >= least) continue;
      least = c;
      best = { x: f.x, z: f.z };
    }
    if (best && (this.balcony || banked || d < CLOSE.keepMin - 1 || least < cost(this.pos.x, this.pos.z) - 0.3)) this.go(best, speed);
    else this.go(null, 0);
  }
  /** One committed dash to wherever, within its reach, leaves the player farthest behind; never through him. */
  private dart(ctx: SimContext, P: Vec3, d: number): boolean {
    const D = CLOSE.leave;
    let best: { x: number; z: number } | null = null;
    let most = d + 2;
    let far = 0;
    for (let i = 0; i < SORCERER_AI.bearings; i++) {
      const f = forwardFromYaw((i / SORCERER_AI.bearings) * Math.PI * 2);
      const len = this.ground!.reach(ctx, this.pos, f, D.reach);
      if (len < 3) continue;
      const x = this.pos.x + f.x * len;
      const z = this.pos.z + f.z * len;
      const t = clamp((P.x - this.pos.x) * f.x + (P.z - this.pos.z) * f.z, 0, len);
      const pass = Math.hypot(this.pos.x + f.x * t - P.x, this.pos.z + f.z * t - P.z);
      if (d > 0.5 && t > 0 && pass < 1.5) continue;
      const v = Math.hypot(x - P.x, z - P.z) - (this.sees(ctx, x, z, P) ? 0 : 6) - this.aside(ctx, x, z) * 2;
      if (v <= most) continue;
      most = v;
      best = { x: f.x, z: f.z };
      far = len;
    }
    if (!best) return false;
    this.endGive(ctx);
    this.hiddenAbove = 0;
    this.dartUntil = ctx.time + far / D.speed;
    this.dartAt = this.dartUntil + D.every;
    this.vel.x = best.x * D.speed;
    this.vel.z = best.z * D.speed;
    this.go(best, D.speed);
    return true;
  }
  /** Fly toward `to` as directly as her ground allows; true when there, or when no nearer point can be flown to. */
  private flyTo(ctx: SimContext, to: Vec3, speed: number, arrive: number): boolean {
    const d = distXZ(this.pos, to);
    if (d <= arrive) return true;
    let best: { x: number; z: number } | null = null;
    let least = d - Math.min(0.2, d / 2);
    const straight = yawToward(this.pos, to);
    for (const off of [0, 25, -25, 50, -50, 75, -75]) {
      const f = forwardFromYaw(straight + deg(off));
      const len = this.ground!.reach(ctx, this.pos, f, Math.min(d, SORCERER_AI.look));
      const q = Math.hypot(this.pos.x + f.x * len - to.x, this.pos.z + f.z * len - to.z);
      if (q >= least) continue;
      least = q;
      best = { x: f.x, z: f.z };
    }
    if (!best) return true;
    this.go(best, Math.min(speed, d * 4));
    this.wantYaw = yawOf({ x: best.x, y: 0, z: best.z });
    return false;
  }
  private investigate(ctx: SimContext, searching: boolean): void {
    const at = searching ? (this.lastKnown ?? this.home) : (this.stim ?? this.pos);
    if (!searching && this.pauseT > 0) {
      this.pauseT -= ctx.dt;
      this.stateT = 0;
      this.wantYaw = yawToward(this.pos, at);
      return;
    }
    if (!this.arrived) {
      // (at her post she only turns and looks; aloft over her ground she goes to see)
      if (this.stage !== 'ground' || this.lift <= 0.3 || this.flyTo(ctx, at, NINJA.investigateSpeed, 6)) {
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
  /** Calm: back to the middle of her ground, and down on her feet. Never back up to where she came down from. */
  private calm = true;
  private goHome(ctx: SimContext): void {
    this.calm = this.flyTo(ctx, this.home, SORCERER.drift, 0.05);
    if (this.calm) this.wantYaw = this.postYaw;
  }

  // ---------------------------------------------------------------- body
  private inAvoid(p: Vec3, pad = R): boolean {
    return this.avoidBoxes.some((q) => p.x >= q.min.x - pad && p.x <= q.max.x + pad && p.z >= q.min.z - pad && p.z <= q.max.z + pad && p.y + H > q.min.y && p.y < q.max.y);
  }
  private escapeAvoidSpot(ctx: SimContext): Vec3 | null {
    const G = this.ground!;
    G.afoot = G.homeward = false;
    for (const r of [3, 5, 8, 12, 16, 22]) {
      for (let i = 0; i < 16; i++) {
        const a = (i * Math.PI) / 8;
        const x = this.pos.x + Math.cos(a) * r, z = this.pos.z + Math.sin(a) * r;
        const y = G.at(ctx, x, z);
        if (y === null) continue;
        const pt = { x, y: y + SORCERER.height, z };
        if (!this.inAvoid(pt) && this.fits(ctx, pt)) return pt;
      }
    }
    return { x: this.home.x, y: this.home.y + SORCERER.height, z: this.home.z };
  }
  private galleryArc(ctx: SimContext, a: Vec3, b: Vec3): Vec3[] | null {
    const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz) || 1;
    const px = -dz / len, pz = dx / len;
    const sample = (bow: number, lift: number): Vec3[] => {
      const steps = Math.max(12, Math.ceil((len + Math.abs(bow) * 1.5) / 0.4));
      const pts: Vec3[] = [];
      for (let i = 0; i <= steps; i++) {
        const u = i / steps, s = u * u * (3 - 2 * u), arc = Math.sin(Math.PI * u);
        pts.push({ x: lerp(a.x, b.x, s) + px * bow * arc, y: lerp(a.y, b.y, s) + lift * arc, z: lerp(a.z, b.z, s) + pz * bow * arc });
      }
      return pts;
    };
    let budget = 200;
    const clearPad = (q: Vec3) => {
      if (this.inAvoid(q, R + 0.1) || --budget < 0) return false;
      return ctx.physics.querySolids(bodyBox({ pos: { x: q.x, y: q.y - 0.1, z: q.z }, radius: R + 0.35, height: H + 0.2 })).length === 0;
    };
    if (!clearPad(b)) return null;
    const specs: [number, number][] = [];
    for (const lift of [1.8, 0.4, 3.0]) for (const bow of [0, -6, 6, -10, 10, -14, 14, -18, 18, -22, 22, -26, 26]) specs.push([lift, bow]);
    if (!this.galleryArcOrigin || distXZ(a, this.galleryArcOrigin) > 3.0 || this.galleryArcIdx >= specs.length) {
      this.galleryArcIdx = 0;
      this.galleryArcOrigin = { ...a };
    }
    while (this.galleryArcIdx < specs.length && budget > 0) {
      const [lift, bow] = specs[this.galleryArcIdx];
      const pts = sample(bow, lift);
      if (pts.every(clearPad)) {
        this.galleryArcIdx = 0;
        this.galleryArcOrigin = null;
        return pts;
      }
      this.galleryArcIdx++;
    }
    if (this.galleryArcIdx >= specs.length) {
      this.galleryArcIdx = 0;
      this.galleryArcOrigin = null;
    }
    return null;
  }
  private beginGalleryFlight(ctx: SimContext, dir: 'to' | 'back'): boolean {
    const g = this.gallery!.at, gb = this.gallery!.box;
    const perch: Vec3 = { x: g.x, y: g.y + 0.85, z: g.z };
    const entry: Vec3 = { x: Math.max(g.x + 1.5, gb.max.x + 0.8), y: g.y + 0.85, z: g.z };
    const straight = (a: Vec3, b: Vec3): Vec3[] => {
      const n = Math.max(4, Math.ceil(dist3(a, b) / 0.2));
      return Array.from({ length: n + 1 }, (_, i) => ({ x: lerp(a.x, b.x, i / n), y: lerp(a.y, b.y, i / n), z: lerp(a.z, b.z, i / n) }));
    };
    let pts: Vec3[];
    if (dir === 'to') {
      const perchFree = !this.inAvoid(perch, 0.05) && ctx.physics.querySolids(bodyBox({ pos: perch, radius: R + 0.15, height: H + 0.1 })).length === 0;
      const arc = perchFree ? this.galleryArc(ctx, { ...this.pos }, entry) : null;
      if (!arc) {
        this.galleryRetryAt = ctx.time + 1.0;
        return false;
      }
      this.breakOff(ctx);
      this.galleryState = dir;
      this.galleryOutFor = 0;
      this.galleryTrips++;
      pts = [...arc, ...straight(entry, perch).slice(1)];
    } else {
      this.breakOff(ctx);
      this.galleryOutFor = 0;
      const p = ctx.player;
      const goal = p?.alive() ? { x: clamp(p.pos.x - 10, this.home.x - 20, this.home.x + 20), y: this.home.y + SORCERER.height, z: p.pos.z } : { x: this.home.x, y: this.home.y + SORCERER.height, z: this.home.z };
      const to = { x: goal.x, y: this.floor(ctx, goal.x, goal.z) + SORCERER.height, z: goal.z };
      const arc = this.galleryArc(ctx, entry, to);
      if (!arc) {
        const safe = this.escapeAvoidSpot(ctx);
        this.galleryState = 'none';
        this.galleryCastSinceBack = false;
        if (safe) this.beginSlip(ctx, safe, false);
        return true;
      }
      this.galleryState = dir;
      pts = [...straight({ ...this.pos }, perch), ...straight(perch, entry).slice(1), ...arc.slice(1)];
    }
    let totalLen = 0;
    for (let i = 1; i < pts.length; i++) totalLen += dist3(pts[i - 1], pts[i]);
    const dur = clamp(totalLen / 18, 1.4, 3.6);
    this.galleryFlight = { pts, t: 0, dur };
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, duration: dur, kind: 'leap' });
    return true;
  }
  private stepGalleryFlight(ctx: SimContext): void {
    const f = this.galleryFlight!;
    f.t = Math.min(f.dur, f.t + ctx.dt);
    const idxF = (f.t / f.dur) * (f.pts.length - 1);
    const i0 = Math.min(f.pts.length - 2, Math.floor(idxF)), frac = idxF - i0;
    const a = f.pts[i0], b = f.pts[i0 + 1];
    this.pos.x = lerp(a.x, b.x, frac);
    this.pos.y = lerp(a.y, b.y, frac);
    this.pos.z = lerp(a.z, b.z, frac);
    this.vel = { x: 0, y: 0, z: 0 };
    this.wantYaw = yawToward(this.pos, f.pts[f.pts.length - 1]);
    this.yaw = dampAngle(this.yaw, this.wantYaw, 10, ctx.dt);
    if (f.t >= f.dur - 1e-9) {
      this.pos = { ...f.pts[f.pts.length - 1] };
      this.lift = SORCERER.height;
      this.galleryFlight = null;
      if (this.galleryState === 'to') {
        this.galleryState = 'on';
        this.restLeft = Math.min(this.restLeft, 0.4);
      } else {
        this.galleryState = 'none';
        this.galleryCastSinceBack = false;
        this.restLeft = Math.min(this.restLeft, 0.4);
        if (ctx.player?.alive() && this.aware !== 'alert') this.becomeAlert(ctx, 'sight', ctx.player.pos);
      }
    }
  }
  private fly(ctx: SimContext): void {
    if (this.gallery && this.galleryState === 'on') {
      const g = this.gallery.box;
      this.pos.x = clamp(this.pos.x + this.vel.x * ctx.dt, g.min.x + 0.3, g.max.x - 0.3);
      this.pos.z = clamp(this.pos.z + this.vel.z * ctx.dt, g.min.z + 0.3, g.max.z - 0.3);
      this.pos.y = this.gallery.at.y + 0.85;
      this.yaw = dampAngle(this.yaw, this.wantYaw, 10, ctx.dt);
      return;
    }
    const dt = ctx.dt;
    const G = this.ground!;
    G.afoot = this.lift < 0.3;
    G.homeward = this.aware === 'unaware';
    const reels = this.struckFor > 0;
    const want = reels ? { x: 0, z: 0 } : this.wish;
    const rate = (reels && this.stillLeft <= 0 && this.act === 'none' ? SORCERER.shove / this.struckFor : SORCERER_AI.accel) * dt;
    const dx = want.x - this.vel.x;
    const dz = want.z - this.vel.z;
    const l = Math.hypot(dx, dz);
    this.vel.x = l <= rate ? want.x : this.vel.x + (dx / l) * rate;
    this.vel.z = l <= rate ? want.z : this.vel.z + (dz / l) * rate;
    const step = Math.hypot(this.vel.x, this.vel.z) * dt;
    if (step > 0) {
      const dir = { x: (this.vel.x * dt) / step, z: (this.vel.z * dt) / step };
      // no step over any of her lines, whatever carries her; from a place she should not be in, she may go home by any
      const nx = this.pos.x + this.vel.x * dt, nz = this.pos.z + this.vel.z * dt;
      const outNow = this.offSeason(ctx, this.pos.x, this.pos.z);
      const crossesOut = !outNow && this.offSeason(ctx, nx, nz);
      const solidFree = (x: number, z: number) => ctx.physics.querySolids(bodyBox({ pos: { x, y: this.pos.y, z }, radius: R, height: H })).length === 0;
      if (!crossesOut && !this.inAvoid({ x: nx, y: this.pos.y, z: nz }) && ((outNow && solidFree(nx, nz)) || G.reach(ctx, this.pos, dir, step) >= step - 1e-9 || (G.at(ctx, this.pos.x, this.pos.z) === null && this.aware === 'unaware'))) {
        this.pos.x = nx;
        this.pos.z = nz;
      } else {
        this.vel.x = this.vel.z = 0;
        if (this.balcony) this.planAt = ctx.time;
      }
    }
    // up into the air when she is roused, down again only at home; the ground under her is followed smoothly, at one height
    const up = (!this.keeps || this.entered) && (this.aware === 'alert' || this.aware === 'searching' || (this.aware === 'unaware' ? !this.calm : this.lift > 0.3));
    this.lift = clamp(this.lift + (up ? SORCERER.takeOff : -SORCERER_AI.climb) * dt, 0, SORCERER.height);
    const rise = clamp(this.floor(ctx, this.pos.x, this.pos.z) + this.lift + this.indoorRaise(ctx, this.pos.x, this.pos.z) - this.pos.y, -SORCERER_AI.climb * dt, SORCERER.takeOff * dt);
    this.pos.y += rise;
    this.vel.y = Math.abs(rise) < 1e-9 ? 0 : rise / dt;
    this.turn(dt);
  }
  private turn(dt: number): void {
    this.yaw = wrapAngle(dampAngle(this.yaw, this.wantYaw, NINJA.turnRate, dt));
    if (this.aware === 'unaware' && Math.abs(wrapAngle(this.yaw - this.wantYaw)) < 1e-3) this.yaw = this.wantYaw;
  }
  /** The ground (or a low solid she passes over, or the water) at x / z. */
  private floor(ctx: SimContext, x: number, z: number): number {
    const y = ctx.physics.groundHeight(x, z, ctx.physics.terrainHeight(x, z) + FLIGHT.low).y;
    return Math.max(y, ctx.physics.waterAt(x, z)?.surfaceY ?? y);
  }
  /** Dead: she falls out of the sky and lies where she lands. */
  private fall(ctx: SimContext): void {
    if (this.landed) {
      this.deadTime += ctx.dt;
      return;
    }
    this.vel.y = applyGravity(this.vel.y, ctx.dt);
    const body: Body = { pos: this.pos, vel: this.vel, radius: R, height: H };
    const c = ctx.physics.moveAndCollide(body, ctx.dt, { wasGrounded: false, stepHeight: 0, snapDown: 0 });
    if ((c.capStop || (c.grounded && isUnstandableTop(c.groundSolid))) && offTrunkTop(c, body, ctx, { home: this.home, shut: closedGround(ctx.physics, this) })) return;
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
    if (this.dead) return 'dead';
    const sends = this.act === 'cast' || (this.wave !== null && !this.wave.warns());
    if (this.struckFor > 0 && (this.hard || !sends)) return this.hard ? 'stagger' : 'hurt';
    if (sends) return 'cast';
    if (this.lift > 0) return 'levitate';
    return this.aware === 'suspicious' ? 'suspicious' : 'idle';
  }
  private updateAnim(dt: number): void {
    const a = this.currentAnim();
    this.animTime = a === this.anim ? this.animTime + dt : 0;
    this.anim = a;
  }
  view(): CharacterView {
    const act = this.dead ? 'none' : this.act;
    const w = act === 'wave' ? this.wave : null;
    const warns = w ? w.warns() : act === 'charge' || act === 'draw';
    const t = w ? w.progress() : act === 'charge' ? this.actT / SORCERESS.charge : act === 'draw' ? this.actT / SORCERESS.burst.draw : act === 'cast' ? this.actT / releaseTime(this.six) : 0;
    const castT = clamp(t, 0, 1);
    return {
      id: this.id,
      kind: 'ninja',
      ninjaClass: 'sorceress',
      pos: { ...this.pos },
      vel: { ...this.vel },
      yaw: this.yaw,
      anim: this.anim,
      animTime: this.animTime,
      animProgress: this.dead ? clamp(this.deadTime / NINJA.corpseTime, 0, 1) : this.struckFor > 0 ? clamp(this.struckT / this.struckFor, 0, 1) : castT,
      comboIndex: 0,
      charge: 0,
      grounded: this.dead ? this.landed : this.lift <= 0,
      wallNormal: null,
      climbDir: null,
      height: H,
      hp: this.health.hp,
      maxHp: this.health.max,
      invulnerable: this.slip !== null || this.entrance !== null,
      hitFlash: this.health.flash01,
      awareness: this.aware,
      hidden: false,
      aim: null,
      targetId: this.aware === 'alert' && !this.dead ? this.playerId : null,
      finishable: false,
      wounded: false,
      ...(this.dead ? {} : { ward: this.ward.state() }),
      ...(!this.dead && this.ward.left() > 0 ? { wardLeft: this.ward.left() } : {}),
      ...(this.dead ? {} : { stage: this.stage === 'perch' ? ('perch' as const) : this.stage === 'down' ? ('descent' as const) : ('duel' as const) }),
      ...(!this.dead && this.stillLeft > 0 ? { openLeft: this.stillLeft } : {}),
      ...(this.slip ? { presence: warpPresence(this.slip) } : {}),
      ...(this.wave?.view() ? { petalWave: this.wave.view() } : {}),
      ...(warns ? { telegraph: 'fire' as const } : {}),
      ...(warns && act === 'charge' && this.chargingUp && this.lastCtx && !wholeOnScreen(this.lastCtx, this.pos) ? { signHidden: true } : {}),
      ...(act !== 'none' ? { castPattern: act === 'draw' ? ('burst' as const) : w ? ('line' as const) : ('lights' as const), castPhase: warns ? ('charge' as const) : ('release' as const), castT } : {}),
      ...(act === 'charge' || act === 'cast' ? { lightCount: this.six ? (6 as const) : (3 as const) } : {}),
      ...(this.season ? { sorceressSeason: this.season } : {}),
      ...(w ? { castAim: w.yaw } : {}),
    };
  }
}

export const createSorceress = (spawn: EnemySpawn, _level: Level, _deps: EnemyDeps): SorceressActor => new SorceressActor(spawn);
export const isSorceress = (a: Actor): a is SorceressActor => a instanceof SorceressActor;
