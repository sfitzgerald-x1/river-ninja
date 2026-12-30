// THE RONIN (ninja class 'wanderer'): a lone duelist, an ordinary enemy (the Hollow Ronin is a boss: src/mechanics/ronin).
// PLACEMENT, FOR LEVEL AUTHORS (the mechanics lead's ruling, 2026-12-22): PLACE HIM ALONE, as a duel. Never in a group with red
// ninjas, anywhere: with two of them he adds 5 deaths in 240 to a player two hearts down, over the bar of 1 in 50. Never with
// a heavy, a sorcerer or a berserker, nor where an archer has a clear shot at the same ground. This stands until a squad with
// him is measured inside its bar. Where he is meant to fight he needs a straight of 15 m or more, at least 5 m wide, free of
// growth at FULL DEPTH (more than DENSE_FULL_DEPTH = 2.5 m in from a trail, a clearing or an edge): no part of the lane his
// draw can hurt (2.4 m wide, through the player) may reach it. The band before that is no hindrance to him.
// NO POST within 36 m in clear line of a resume shrine, and no place within reach of his ground that he can neither reach nor
// throw at (he throws at nobody within 15 m of a shrine, nor in a hunt's lantern glade): there he can only take cover.
//   DRAW SLASH  'rush' tell (the settle; his SWORD is the only warning, nothing on the ground; begun while the player has his
//               whole figure on screen, or has looked away from him for view.unseen s (mayDrawUnseen), and struck only once enough of the warning was his to see: showSign) → the line is
//               fixed (`commitAt`, `telegraphCommitted`) → a straight lunge that cuts as he passes → 'recover', his back to the
//               player and the guard down: the opening
//   CUT         'slash' tell → one swing → recovery (anim 'attack', attackPhase 'recovery') → perhaps a step back
//   SHURIKEN    'throw' tell, only at a player who is leaving (`leaving`)
//   GUARD       between attacks, facing the player: a light blow or a shuriken from the front is stopped (`deflected`, the
//               heavy samurai's report). Guard breakers stagger him; two quick blocks make him answer with the cut.
// The lane of the draw is checked on the ground he will run (planLane: it ends before a wall, a gate, a drop, water, a thicket
// or a top nobody may stand on) and over all it can hurt (clearOfGrowth: never growth at full depth); it is not started unless
// it passes the player.
// With other enemies on the player he STANDS BY (standBy). TWO RONIN take turns (mayOpen); with any squad he uses its melee / throw tokens, slash spacing and contact gate.
// IN A BATTLE (Level.battles names his group: `squad.turn`) his manners toward the others give way to the shared turn and its places
// (shared/turn.ts; the contact gate and the archers' spacing stay), he fights beside them, and without boxes of his own the battle's ground takes the place of his leash. PLACEMENT's "alone" does not hold there: a battle is measured whole.
// Not supported (nothing asks for it): EnemySpawn.rest, EnemySpawn.ambush, Squad 'hold' dormancy, climbing.
import type { Actor, AnimState, Awareness, CharacterView, EnemySpawn, HitInfo, ProjectileLike, SimContext, Solid } from '../../core/contract';
import { BODY_SIZE } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { angleDiff, boxContains, clamp, dampAngle, dist3, distXZ, forwardFromYaw, norm3, rightFromYaw, Rng, sub3, wrapAngle } from '../../core/math';
import { bodyBox, type Body, type WallContact, type WaterHit } from '../../core/physics';
import { PRESSURE, turnsInUse } from '../archer/pressure';
import { shotBookFor } from '../archer/shots';
import { admitId, BoundsMemo, clearContact, contactAllowed, GONE_BOX, hazardFor, isBurnTick, isProduction, noteContact, purgeStale, releaseId, riverSegmentsBuffer, riverSegmentsNear, SlashEchoes, supportedAt, waterAtNear, type RiverSegments } from '../bandit/common';
import { GroundPlanner, isPartial, PENDING } from '../bandit/groundPath';
import { JUMP_CLEARANCE, squadFor, Steering, type Squad, type SteerResult } from '../enemies';
import { drillOrder } from '../enemies/drillYard';
import { keepOnSide } from '../enemies/edge';
import { watchGallery, type Gallery } from '../heavy/gallery';
import { navFor, supportAt } from '../enemies/nav';
import { battleOf, closedGround, edgeBetween, heldGround, inArena, nearestInArena, onGround as inBoxes, standsBy, struckStandingBy, wrongSide } from '../shared/battle';
import { deliverHit, EVADED, Health, isThrownHit, makeHit, NO_HIT, scaledHp, type HitResultEx, type MechanicsHitInfo } from '../shared/damage';
import { classVariance, hasCorpse, isEnemyActor, throwShuriken, type AlertReason, type EnemyActor, type EnemyDeps } from '../shared/enemy';
import { facingWedge, HitOnce, hostileTo, swipePlaneNormal, targetsInCapsule, targetsInWedge, type Wedge } from '../shared/hitbox';
import { applyGravity, arriveOnCap, isUnstandableTop, offTrunkTop, placeOnGround } from '../shared/kinematics';
import { DENSE_FULL_DEPTH, denseDepth, denseSpeed, denseTouched, HUNT_GROWTH_TOP } from '../shared/growth';
import { isStealthAttempt, canSee, detectionRate, inPicture, isPhased, stealthOf, walkerSpeed } from '../shared/perception';
import { bodyNearby, memberAtRest } from '../shared/rest';
import { applySeparation } from '../shared/separation';
import { inShrineQuiet } from '../shared/shrineQuiet';
import { BERSERK_RESPECT, BerserkRespect, inBerserk } from '../shared/berserkRespect';
import { chestOf, isStairGuard, leadPoint, yawToward } from '../shared/targeting';
import { TURN } from '../shared/turn';
import { ARCHER, COMBAT, KNOCKDOWN, MOVE, NINJA, REWARD } from '../shared/tuning';
import { LastLook } from '../shared/lastLook';
import { WANDERER as W, WANDERER_AI as AI, WANDERER_ROW as ROW } from './tuning';
import { stairWish, WANDERER_LEAP, WandererLeaper, wandererMarksFor, type WandererLeapHost } from './leap';

const R = W.radius;
const H = W.height;
const CHEST = 1.2;
/** m from the player at which he stops in his entrance. */
const ENTRANCE_CLEAR = R + BODY_SIZE.player.radius + AI.entrance.clear;
const deg = (d: number) => (d * Math.PI) / 180;
/** Can this shuriken still hit him: in flight, not stuck, not yet past him? */
function shotLive(q: ProjectileLike, him: Actor | null): boolean {
  if (!q.alive() || !him) return false;
  const v = q.view(), c = chestOf(him);
  return !v.stuck && (c.x - v.pos.x) * v.vel.x + (c.z - v.pos.z) * v.vel.z > -0.5 * Math.hypot(v.vel.x, v.vel.z);
}
/** The run of a draw: its heading, and m of it. */
interface Lane {
  yaw: number;
  length: number;
}
/** WHAT LIES ROUND ONE WAY from where he stands, asked once for all of its points (`roundWay`) and dropped with it: nothing moves meanwhile. */
interface Round {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  /** Can any of it lie in a hunt's growth or one of Level.growths; in a thicket zone, dense or not? */
  grown: boolean;
  thicket: boolean;
  /** The river segments near it, from the first question on (null: ask the whole level). */
  wet?: RiverSegments | null;
  /** m along the way before which no point can be deep in growth (see `barred`). */
  shallowTo: number;
}
/** (a battle in acts) s after a mate's warning in which no shuriken of his begins. */
const MATE_WARNED = 2;
/** (a battle in acts) m a point of his way may lie over or under his feet and still be made for past the ones before it. */
const RAMP_RISE = 0.35;
type Nav = ReturnType<typeof navFor>;
const NOT_WALKED = new WeakMap<Nav, { of: number; ids: ReadonlySet<number> }>();
/** The ids of the graph's links that are not walked (hops, drops, climbs), gathered once a graph. */
function notWalked(nav: Nav): ReadonlySet<number> {
  let n = NOT_WALKED.get(nav);
  if (n?.of !== nav.links.length) NOT_WALKED.set(nav, (n = { of: nav.links.length, ids: new Set(nav.links.filter((l) => l.kind !== 'walk').map((l) => l.id)) }));
  return n.ids;
}
export type WandererAction =
  | 'none'
  | 'drawTell'
  | 'lunge'
  | 'spent' // after a draw: his back is the opening
  | 'cutTell'
  | 'cut'
  | 'cutRecover'
  | 'leap' // the jump back that ends an exchange
  | 'brake' // out of the sprint
  | 'skid' // braced, struck by a breaker
  | 'throwTell'
  | 'throwRelease'
  | 'block'
  | 'hurt'
  | 'stagger'
  | 'down'
  | 'getUp';

export interface WandererDebug {
  awareness: Awareness;
  action: WandererAction;
  guard: 'deflect' | 'open';
  waiting: boolean;
  leavingFor: number;
  /** The draw's hurt lane, on the line through the player; `locked` once it can no longer turn. */
  lane: { from: Vec3; to: Vec3; halfWidth: number; locked: boolean } | null;
  wedge: Wedge | null;
  post: Vec3;
}

export class WandererActor implements EnemyActor {
  readonly id: number;
  readonly kind = 'ninja' as const;
  readonly faction = 'enemy' as const;
  private readonly gardenLeader: EnemySpawn['gardenLeader'];
  readonly groupId: number;
  readonly health: Health;
  pos: Vec3;
  vel: Vec3 = { x: 0, y: 0, z: 0 };
  yaw: number;

  private readonly rng: Rng;
  private readonly steer = new Steering(1);
  private readonly echoes: SlashEchoes;
  private readonly variance: { speed: number; cooldown: number };
  private readonly boundsMemo = new BoundsMemo();
  /** Room for the river segments of one `Round`, made once. */
  private segments: RiverSegments | null = null;
  private readonly post: Vec3;
  private readonly postYaw: number;
  private readonly patrol: Vec3[] | null;
  /** Training pose at his post while unaware (`EnemySpawn.rest === 'drill'`). */
  private readonly drills: boolean;
  /** Sim clock observed on both awake and sleep paths so a far sleeper stays in step. */
  private drillTime = 0;
  private patrolIdx = 0;
  private patrolPause = 0;
  private squad: Squad | null = null;
  private admitted = false;
  private retired = false;
  private left = false;
  private neverSleeps = false;
  private placed = false;
  private grounded = false;
  private topExit = false;
  private pushing = false;
  private wish = { x: 0, z: 0 };
  private jumpWish = false;
  private wantYaw: number;
  private walls: WallContact[] = [];
  private refused: { nx: number; nz: number; until: number } | null = null;
  private now = 0;

  private aware: Awareness = 'unaware';
  private meter = 0;
  private seen = false;
  private heard = false;
  private sinceSeen = Infinity;
  private lastKnown: Vec3 | null = null;
  private lastKnownTime = -Infinity;
  private stim: Vec3 | null = null;
  private suspTime = 0;
  private suspPause = 0;
  private searchT = 0;
  private arrived = false;
  private lookT = 0;
  private lookBase = 0;
  private lookSide: 1 | -1 = 1;
  private flourish = 0;
  private shoutIn: number | null = null;
  private bodyAt: Vec3 | null = null;
  private readonly bodiesSeen = new Set<number>();
  private playerId: number | null = null;
  private prevPlayer: Vec3 | null = null;
  private readonly lastLook = new LastLook();
  private playerWasAlive = false;

  private action: WandererAction = 'none';
  private actionT = 0;
  private actionLen = 0;
  private once = new HitOnce();
  private attackYaw = 0;
  private laneLen = 0;
  private laneLeft = 0;
  private lanePass = 0; // m along the lane at which he passes the player
  private laneFrom: Vec3 | null = null;
  private locked = false;
  /** In this tell: s for which he may still be covered without a mark (view.blink, once a warning, however often he is covered); whether he himself was
   *  read just before that. */
  private forgiven = W.view.blink;
  private himself = true;
  /** THE MARK HANGS AT HIS PLACE (CharacterView.signHidden): the drawing goes by it, and so does he. */
  private signHidden = false;
  private swiped = false;
  private stepLeft = 0;
  private stepYaw = 0;
  private stepRun = 0;
  private drawsInARow = 0;
  private decideIn = 0;
  private waiting = false;
  /** Leaving the player to the others (standBy): the spot he holds, and when it was last looked for. */
  private standing = false;
  private spot: { at: Vec3 | null; when: number } | null = null;
  /** Hurt while he stood by: he answers with one attack, whoever else is fighting. */
  private challenged = false;
  /** s left in which a blow counts as begun while the player was invisible (Phase); and the ids of throws begun so. */
  private ghost = 0;
  private readonly ghostShots = new Set<number>();
  private bolt: { pos: Vec3; vel: Vec3; at: number } | null = null;
  private boltReady = 0;
  /** s the player has stood where he can neither be reached nor thrown at. */
  private helplessFor = 0;
  /** TAKING COVER from the place `from` until `until`: the spot he makes for, and spots he could not get to. */
  private cover: { from: Vec3; until: number; spot: Vec3 | null; next: number; bad: Vec3[]; clear: number } | null = null;
  private unlisten: (() => void) | null = null;
  private strikeEnd = -Infinity;
  private flinchImmune = 0;
  private kdImmune = 0;
  /** s of BRACED left (see guard.bracedMax); an attack made ends it. */
  private braced = 0;
  /** He has stepped back since his last attack: not again before the next. */
  private stepped = false;
  private noAnswer = 0;
  private openBlows = 0;
  private broken = false;
  private blocks: number[] = [];
  private answer = false;
  /** The cut under way answers two blocks: its tell is guarded. */
  private answering = false;
  /** WARY: he took an attack back at a runner, or with his way blocked. Until he strikes again his cuts are
   *  wound up behind the blade. */
  private wary = false;
  /** The strike under way has drawn blood: no opening worth the name follows. */
  private struck = false;
  private leavingFor = 0;
  /** His whole figure is on the player's screen on this step, and for how long it has not been (s, while alert; see `trackUnseen`). */
  private inView = false;
  private unseenFor = 0;
  /** The draw's warning under way began unseen: the arrow carries it from its first step, and a runner is let go. */
  private unseenDraw = false;
  private throwReady = 0;
  private aim: Vec3 | null = null;
  private readonly thrown: ProjectileLike[] = [];

  private prog: { goal: Vec3; best: number; t: number } | null = null;
  private routeUntil = -Infinity;
  private planner: GroundPlanner | null = null;
  private plan: { goal: Vec3; path: Vec3[] | null; at: number; whole: boolean; byLinks?: true } | null = null;
  private planGen = 0;
  /** (Battle.wandererLeaps) two-floor stair walker & marked-break leaper; null for every other wanderer. */
  private leaper: WandererLeaper | null = null;
  private unreachable = 0;
  /** Where the player has been standing (see `unreachable`). */
  private perch: Vec3 | null = null;
  /** Shurikens thrown in this escape (at most flee.perEscape). */
  private escapeThrows = 0;
  private throwAtPerch = false;
  /** LIGHT FEET: what they are doing between attacks. */
  private foot: { kind: 'circle' | 'closer' | 'wider' | 'flat' | 'in' | 'out' | 'rest'; left: number; side: 1 | -1 } = { kind: 'rest', left: 0, side: 1 };
  /** The way his feet go (his face stays on the player): it bends, it never snaps. Null = standing. */
  private path: number | null = null;
  private hop: { t: number; x: number; z: number } | null = null;
  private hopReady = 0;
  /** SPRINTING after a player who runs away: the side he passes on, since when he has not seen him. */
  private chase: { side: 1 | -1; blind: number } | null = null;
  private brakeFrom = { x: 0, z: 0 };
  /** The boxes the level gave him (EnemySpawn.ground); null = chase.limit round his post. */
  private readonly ground: readonly Box3[] | null;
  /** Posts of the other groups of this level (their spawn ids) and how far he keeps from each, looked up once. */
  private otherPosts: { id: number; x: number; z: number; keep: number }[] | null = null;
  /** The player is BERSERK and he has seen it: where it found him, whether his one break is spent, … */
  private fury: { from: Vec3; side: 1 | -1; broke: boolean; pinned: number; leapReady: number } | null = null;
  /** BERSERK, THE SHARED RULE (shared/berserkRespect.ts; W.respect): with his word on its list it takes the place of `fury`, which then never
   *  begins; without it `respect` is 'none' for good and he is what he was. */
  private readonly follows = BERSERK_RESPECT.classes.has('wanderer');
  private readonly respect: BerserkRespect;
  /** His feet while it runs: the side he turns to first; `going`: he is on his way out to BERSERK_RESPECT.keep; no leap before `next`; s for which
   *  the player has not had him in the picture. */
  private yielding: { side: 1 | -1; going: boolean; next: number; hid: number } = { side: 1, going: false, next: -Infinity, hid: 0 };
  /** The posts of every other group, and how near he may come to each (W.respect.others). */
  private strangers: { id: number; x: number; z: number; keep: number }[] | null = null;
  /** The player's stroke under way comes from above (or straight at the head). */
  private strokeHigh = false;
  /** Head-on blows he has turned aside in a row: left, right, high in turn (a bounce restarts the player's combo, so his combo
   *  step is always the first and tells nothing). */
  private headOn = 0;
  private lastParry = -Infinity;
  private parried: { side: 'left' | 'right' | 'high'; seq: number } = { side: 'high', seq: 0 };
  private parryT = 0;

  // ---- IN A BATTLE (each stays as it is here without one)
  /** The battle's ground while it takes the place of his leash (heldGround), read once a step. */
  private held: readonly Box3[] | null = null;
  /** Watch gallery containment (group 245 while either knight lives; null once both fall or in any other fight). */
  private gallery: Gallery | null = null;
  /** He may be near the player on foot (turn.mayPress), asked once a step. */
  private mayClose = true;
  /** The shuriken of his present turn: the turn lasts until it is past the player. */
  private turnShot: ProjectileLike | null = null;
  /** THE WAITING RONIN (standsBy): he keeps his post. `fresh`: he has, and has begun nothing since. `wokenAt`: the blow that woke him. */
  private keeps = false;
  private fresh = false;
  private wokenAt: number | null = null;
  /** THE STEP ASIDE under way (AI.aside), and whether this attempt has had its own. `n`: from the player to him as it began. */
  private aside: { at: Vec3; from: number; n: { x: number; z: number }; far: number; again: boolean } | null = null;
  private asideDone = false;
  /** Since it began he has not been inside his own boxes: until he is, only the battle's ground binds him (no running back past the player). */
  private astray = false;
  /** THE FLOOR (W.first.still): s he could not begin although the player sees all of him but his feet; s he has hardly left `spot`. */
  private footless = 0;
  private stuck = { at: { x: 0, z: 0 }, t: 0 };
  /** COVER KEPT BETWEEN THEM (W.trunk): when his last attack began (none yet: when the fight did), whether a blow of the player's has landed on
   *  him since, and the way round he is taking: `at` the place with a free line he makes for, looked for anew at `next`. */
  private begunAt = -Infinity;
  private stung = false;
  private round: { side: 1 | -1; at: Vec3 | null; next: number } | null = null;
  /** Nothing of his begins before this moment, neither blade nor shuriken (Infinity: he is still in that leap). */
  private quietTo = -Infinity;
  /** THE KEEPER'S ENTRANCE under way (`enter`). `t`: s into it; `speed`: his pace on the walk; `yaw`: the way he came. Null everywhere else. */
  private entrance: { from: Vec3; to: Vec3; t: number; walkDur: number; totalDur: number; speed: number; yaw: number } | null = null;
  /** (a battle in acts) When each mate last had a warning open, by his id (`mayThrow`). */
  private mateWarnAt = new Map<number, number>();
  /** Cached `Battle.acts` flag: read once on first update so non-act ronins pay nothing per step. */
  private acts: boolean | null = null;
  /** Last `ctx.time` when `walkLinks` queried `nav.route` (throttled to at most once per second). */
  private walkLinkAt = -Infinity;
  /** (benches, tests) How often a way of walk links took the place of one the planner had not found (`walkLinks`): 0 outside a battle in acts. */
  static navFallbacks = 0;
  static resetNavFallbacks(): void {
    WandererActor.navFallbacks = 0;
  }

  private dead = false;
  private assassinated = false;
  private deadTime = 0;
  private finishedHold = 0;
  private anim: AnimState = 'idle';
  private animTime = 0;
  private animStep = NaN;
  private footT = 0;
  /** Bench counters: attacks started (`unseenDraws`: those of the draws that began unseen), blocks, guard breaks, and the length of each opening (s). */
  readonly stats = { breakAways: 0, startBacks: 0, floors: 0, draws: 0, unseenDraws: 0, chases: 0, cuts: 0, throws: 0, blocks: 0, breaks: 0, openings: [] as number[] };
  private openT = 0;

  constructor(
    spawn: EnemySpawn,
    private readonly deps: EnemyDeps,
  ) {
    this.health = new Health(scaledHp(ROW.hp, spawn));
    this.respect = new BerserkRespect(this.health.max, 'wanderer');
    this.id = spawn.id;
    this.groupId = spawn.groupId;
    this.gardenLeader = spawn.gardenLeader;
    this.pos = { ...spawn.pos };
    this.post = { ...spawn.pos };
    this.ground = spawn.ground?.length ? spawn.ground.map((b) => ({ min: { ...b.min }, max: { ...b.max } })) : null;
    this.yaw = this.wantYaw = this.postYaw = spawn.yaw;
    this.patrol = spawn.patrol && spawn.patrol.length > 1 ? spawn.patrol.map((p) => ({ ...p })) : null;
    this.drills = spawn.rest === 'drill';
    this.rng = new Rng((Math.imul(spawn.id, 2654435761) ^ 0x1a1d0) >>> 0);
    this.variance = classVariance(spawn.id);
    this.echoes = new SlashEchoes(spawn.id, 2, this);
  }

  // ---------------------------------------------------------------- Actor basics
  bounds(): Box3 {
    return this.left ? GONE_BOX : this.boundsMemo.get(this.pos, R, this.bodyHeight());
  }
  private bodyHeight(): number {
    return !this.dead && (this.action === 'down' || (this.action === 'getUp' && this.actionT < KNOCKDOWN.getUp / 2)) ? AI.lowHeight : H;
  }
  alive(): boolean {
    return !this.dead && !this.retired;
  }
  gone(): boolean {
    return this.left;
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
  /** Ronins cannot be assassinated (including while phased or from above) and show no prompt;
   *  stealth attempts from behind or above are dodged in `onHit`. */
  canBeAssassinatedBy(_attacker: Actor): boolean {
    return false;
  }
  corpseExpired(): boolean {
    return this.dead && this.deadTime >= NINJA.corpseTime;
  }
  private telling(): boolean {
    return this.action === 'drawTell' || this.action === 'cutTell' || this.action === 'throwTell';
  }
  private striking(): boolean {
    return this.action === 'lunge' || this.action === 'cut';
  }
  /** In an attack that can still hurt: the partner waits. */
  attacking(): boolean {
    return this.alive() && (this.telling() || this.striking());
  }
  /** Recovering from an attack that LANDED: being hit by him opens nothing, so his guard is up from its first tick. */
  private shielded(): boolean {
    return this.struck && (this.action === 'spent' || this.action === 'cutRecover');
  }
  /** Free to be hit, and not able to answer yet. */
  isOpen(): boolean {
    return (!this.struck && (this.action === 'spent' || this.action === 'cutRecover')) || this.action === 'stagger' || this.action === 'down' || this.action === 'getUp';
  }
  finishable(): boolean {
    if (!this.alive() || this.health.hp > this.health.max * W.finishHpFrac + 1e-9) return false;
    return this.action === 'stagger' || this.action === 'down' || this.action === 'getUp';
  }
  /** What a light blow from the front meets now. */
  guard(): 'deflect' | 'open' {
    if (this.entrance || !this.alive() || this.aware !== 'alert' || this.flourish > 0 || this.leaper?.inMotion() || (!this.grounded && this.action !== 'leap' && !this.hop) || this.chase) return 'open';
    // between attacks, stepping back out of one — and behind the blade as he winds up his ANSWER to a masher, or anything while WARY
    return this.action === 'none' || this.action === 'block' || this.action === 'leap' || this.action === 'skid' || this.shielded() || (this.action === 'cutTell' && this.answering) || (this.action === 'drawTell' && this.wary) ? 'deflect' : 'open';
  }

  // ---------------------------------------------------------------- admission, retire, sleep
  rejectDuplicate(): void {
    if (this.left || this.retired || this.admitted) return;
    this.makeInert();
  }
  private makeInert(): void {
    this.dead = this.left = true;
    const msg = `[wanderer] a second live actor ${this.id} in group ${this.groupId}: the newcomer is inert`;
    if (!isProduction()) throw new Error(msg);
    console.warn(msg);
  }
  private admit(ctx: SimContext): boolean {
    if (this.left || this.retired) return false;
    if (this.admitted) return true;
    if (!admitId(ctx, this)) {
      this.makeInert();
      return false;
    }
    const sq = squadFor(ctx.physics, this.groupId);
    purgeStale(sq, ctx.actors);
    this.neverSleeps = (ctx.level.forts ?? []).some((f) => boxContains(f.courtyard, this.post));
    this.squad = sq;
    this.gallery = watchGallery(ctx, this.groupId, true);
    const baseClosed = closedGround(ctx.physics, this);
    this.steer.closed = this.gallery
      ? (from, x, z) => (this.gallery ? !this.gallery.inside(x, z) : false) || (baseClosed ? baseClosed(from, x, z) : false)
      : baseClosed;
    sq.join(this);
    const offSwipe = ctx.events.on('swipe', (e) => {
      if (e.ownerId === this.playerId) {
        this.strokeHigh = e.air || e.style === 'launcher' || e.style === 'thrust';
      }
    });
    const offThrow = ctx.events.on('throw', (e) => {
      if (this.ghost > 0 && e.ownerId === this.playerId) {
        this.ghostShots.add(e.projectileId);
        this.ghost = 0;
      }
      if (this.standing && e.kind === 'fireBolt' && e.ownerId === this.playerId) this.bolt = { pos: { ...e.pos }, vel: { ...e.vel }, at: this.now };
    });
    this.unlisten = () => {
      offSwipe();
      offThrow();
    };
    return (this.admitted = true);
  }
  /** The squad while the roster entry under this id is this object. */
  private mine(): Squad | null {
    const m = this.squad?.members.get(this.id);
    return this.squad && (!m || m === this) ? this.squad : null;
  }
  retire(ctx: SimContext): void {
    if (this.retired) return;
    this.dropAttack();
    this.cutThrown();
    const own = this.mine();
    if (own) {
      own.release(this.id);
      own.leave(this.id); // (the last one out: the registry forgets the group, as at load)
      clearContact(own, this);
    }
    releaseId(ctx, this);
    this.retired = this.left = true;
    this.mateWarnAt.clear();
    this.walkLinkAt = -Infinity;
    this.squad = null;
    this.unlisten?.();
    this.unlisten = null;
  }
  private cutThrown(): void {
    for (const p of this.thrown) if (p.alive()) (p as { cut?: () => void }).cut?.();
    this.thrown.length = 0;
  }
  /** Shared RestingActor: doing nothing whose effect could be seen. */
  atRest(): boolean {
    if (!this.admitted || !this.placed || this.health.flash01 > 0) return false;
    if (this.dead) return this.grounded && this.corpseExpired();
    if (this.patrol || this.aware !== 'unaware' || this.action !== 'none' || !this.grounded || this.pushing || this.topExit) return false;
    if (this.vel.x !== 0 || this.vel.z !== 0 || this.wish.x !== 0 || this.wish.z !== 0) return false;
    if (this.flourish > 0 || this.shoutIn !== null || this.stim || this.bodyAt || this.meter > 0) return false;
    return Math.abs(angleDiff(this.yaw, this.wantYaw)) <= 1e-9 && distXZ(this.pos, this.post) <= 0.4;
  }
  private readonly groundOut: { y: number; solid: Solid | null } = { y: 0, solid: null };
  canSleep(ctx?: SimContext): boolean {
    if (this.drills && ctx) this.drillTime = ctx.time;
    const sleeps = this.sleepNow(ctx);
    if (ctx) this.lastLook.asked(ctx.time, sleeps !== false, ctx.player?.alive() ? ctx.player.pos : null);
    return sleeps;
  }
  private sleepNow(ctx?: SimContext): boolean {
    if (this.left || this.retired) return true;
    if (ctx) this.tickAnim(ctx.time, ctx.dt);
    if (!ctx || this.neverSleeps || !this.atRest() || bodyNearby(ctx, this)) return false;
    // never on something that can move away under him
    const g = ctx.physics.groundHeight(this.pos.x, this.pos.z, this.pos.y + 0.05, this.groundOut);
    if (g.solid && !ctx.level.solids.includes(g.solid)) return false;
    for (const a of ctx.actors) {
      if (a === this || (a as { groupId?: number }).groupId !== this.groupId) continue;
      if (a.alive() ? !memberAtRest(a) : this.freshBody(a)) return false;
    }
    return true;
  }

  // ---------------------------------------------------------------- awareness
  private setAwareness(ctx: SimContext, level: Awareness, reason: AlertReason): void {
    if (this.aware === level) return;
    this.aware = level;
    if (level === 'unaware') {
      this.begunAt = -Infinity;
      this.stung = false;
      this.round = null;
    } else if (level === 'alert' && this.begunAt === -Infinity) this.begunAt = ctx.time;
    this.steer.resetEpisode();
    this.prog = null;
    this.perch = null;
    this.escapeThrows = 0;
    this.unreachable = this.leavingFor = this.unseenFor = 0; // (another fight, or none: the looking away is counted anew)
    this.standing = this.challenged = this.wary = false;
    this.bolt = this.spot = null;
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
    this.suspPause = AI.suspiciousPause;
    this.wantYaw = yawToward(this.pos, at);
    this.setAwareness(ctx, 'suspicious', reason);
  }
  private becomeAlert(ctx: SimContext, reason: AlertReason, at: Vec3 | null, time = ctx.time): void {
    if (at) this.know(at, time);
    this.meter = 1;
    this.sinceSeen = 0;
    if (this.aware === 'alert') return;
    if (this.action === 'none') this.flourish = AI.alertFlourish;
    if (this.lastKnown) this.wantYaw = yawToward(this.pos, this.lastKnown);
    this.setAwareness(ctx, 'alert', reason);
    this.stim = null;
    this.bodyAt = null;
    if (reason !== 'group' && reason !== 'boss' && this.shoutIn === null) this.shoutIn = NINJA.shoutDelay;
  }
  private becomeSearching(ctx: SimContext): void {
    if (this.telling()) this.dropAttack();
    this.meter = 0.5;
    this.searchT = 0;
    this.arrived = false;
    this.setAwareness(ctx, 'searching', 'sight');
  }
  private becomeUnaware(ctx: SimContext): void {
    if (this.telling()) this.dropAttack();
    this.leaper?.reset();
    this.chase = null;
    this.mine()?.release(this.id);
    this.meter = 0;
    this.stim = null;
    this.bodyAt = null;
    this.waiting = false;
    this.setAwareness(ctx, 'unaware', 'sight');
  }
  notice(ctx: SimContext, at: Vec3, reason: AlertReason): void {
    if (!this.admit(ctx) || this.dead || !ctx.player?.alive()) return;
    if (reason === 'group') this.becomeAlert(ctx, reason, at, Math.max(this.lastKnownTime, this.squad?.center ? this.squad.centerTime : ctx.time));
    else if (reason === 'hit' || reason === 'boss') this.becomeAlert(ctx, reason, at);
    else if (this.aware === 'searching') {
      this.know(at, ctx.time);
      this.searchT = 0;
      this.arrived = false;
    } else if (this.aware !== 'alert') this.becomeSuspicious(ctx, at, reason);
  }
  /** The player died: the fight is forgotten, he walks home and keeps his damage. */
  private playerDown(ctx: SimContext): void {
    if (!this.isOpen()) this.dropAttack();
    this.leaper?.reset();
    this.cutThrown();
    this.shoutIn = null;
    this.lastKnown = null;
    this.lastKnownTime = -Infinity;
    this.blocks = [];
    this.answer = this.wary = false;
    this.drawsInARow = 0;
    this.cover = null;
    const own = this.mine();
    if (own) own.center = null;
    this.becomeUnaware(ctx);
    for (const a of ctx.actors) if (!a.alive()) this.bodiesSeen.add(a.id);
  }

  private perceive(ctx: SimContext): void {
    const dt = ctx.dt;
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    this.seen = this.heard = false;
    this.ghost = !p ? 0 : isPhased(p) ? AI.ghostFor : Math.max(0, this.ghost - dt);
    this.playerId = p ? p.id : null;
    if (!p) {
      this.sinceSeen += dt;
      this.meter = Math.max(0, this.meter - NINJA.detectDrain * dt);
      return;
    }
    const was = this.lastLook.look(ctx.time) ?? this.prevPlayer, jumped = !!was && dist3(was, p.pos) > AI.respawnJump;
    this.prevPlayer = { ...p.pos };
    if (jumped && this.aware === 'alert') this.becomeSearching(ctx);
    const stirred = this.aware === 'alert' || this.aware === 'searching';
    const sight = canSee(ctx, this, p, {
      range: stirred ? AI.visionRangeAlert : W.visionRange,
      halfAngleDeg: AI.visionHalfAngleDeg,
      upDeg: stirred ? AI.alertUpDeg : AI.visionUpDeg,
      downDeg: NINJA.visionDownDeg,
      eyeHeight: AI.eyeHeight,
    }, isStairGuard);
    const noise = stealthOf(p).noiseRadius * W.hearingMul;
    this.heard = noise > 0 && dist3(p.pos, this.pos) <= noise && !edgeBetween(ctx, this, p);
    const yard = drillOrder(this);
    if (yard && (yard.last || yard.close) && !isPhased(p) && !stealthOf(p).untargetable && !edgeBetween(ctx, this, p)) {
      if (this.aware !== 'alert') this.becomeAlert(ctx, 'group', p.pos);
      this.know(p.pos, ctx.time);
      this.sinceSeen = 0;
    }
    if (sight.seen) {
      this.seen = true;
      this.meter = Math.min(1, this.meter + detectionRate(sight, p, NINJA) * dt);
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
        else if (this.seen && this.meter >= NINJA.suspiciousAt) this.becomeSuspicious(ctx, p.pos, 'sight');
        else if (this.heard) this.becomeSuspicious(ctx, p.pos, 'noise');
        else this.discoverBodies(ctx);
        break;
      case 'alert':
        if (!this.seen && this.heard) {
          this.know(p.pos, ctx.time);
          this.sinceSeen = Math.min(this.sinceSeen, NINJA.trackGrace);
        }
        if (this.sinceSeen >= NINJA.trackGrace + NINJA.loseSightTime && this.action === 'none') this.becomeSearching(ctx);
        break;
      case 'searching':
        if (this.seen) this.becomeAlert(ctx, 'sight', p.pos);
        else if (this.heard) {
          this.know(p.pos, ctx.time);
          this.searchT = 0;
          this.arrived = false;
        }
        break;
    }
  }
  private freshBody(a: Actor): boolean {
    return !a.alive() && hasCorpse(a) && a.groupId === this.groupId && !a.corpseExpired() && !this.bodiesSeen.has(a.id) && !((a as { gone?: () => boolean }).gone?.() ?? false);
  }
  private discoverBodies(ctx: SimContext): void {
    if (this.bodyAt) return;
    const eye = { x: this.pos.x, y: this.pos.y + AI.eyeHeight, z: this.pos.z };
    for (const a of ctx.actors) {
      if (a === this || !this.freshBody(a) || dist3(a.pos, this.pos) > AI.bodySightRange) continue;
      if (distXZ(a.pos, this.pos) > 0.3 && Math.abs(angleDiff(this.yaw, yawToward(this.pos, a.pos))) > deg(AI.visionHalfAngleDeg)) continue;
      if (!ctx.physics.lineOfSight(eye, { x: a.pos.x, y: a.pos.y + 0.3, z: a.pos.z })) continue;
      this.bodiesSeen.add(a.id);
      this.becomeSuspicious(ctx, a.pos, 'body');
      this.bodyAt = { ...a.pos };
      return;
    }
  }
  private shout(ctx: SimContext): void {
    this.shoutIn = null;
    const at = this.lastKnown ?? this.pos;
    this.squad?.share(at, this.lastKnown ? this.lastKnownTime : ctx.time, 0);
    for (const a of ctx.actors) if (a !== this && a.alive() && isEnemyActor(a) && a.groupId === this.groupId && dist3(a.pos, this.pos) <= NINJA.groupAlertRange) a.notice(ctx, at, 'group');
  }

  // ---------------------------------------------------------------- hits on him
  /** Does the blow come from inside the guarded arc? A thrown thing by its flight, a blade by where the player stands. */
  private fromFront(hit: HitInfo, player: Actor): boolean {
    const k = hit.knockback;
    const from = isThrownHit(hit) && Math.hypot(k.x, k.z) > 1e-6 ? Math.atan2(-k.x, -k.z) : yawToward(this.pos, player.pos);
    return Math.abs(angleDiff(this.yaw, from)) <= deg(W.guard.arcDeg) + 1e-9;
  }
  /** Blows a raised guard cannot hold. */
  private static breaks(hit: HitInfo): boolean {
    const m = hit as MechanicsHitInfo;
    if (hit.heavy || m.pierce || hit.kind === 'spin' || hit.kind === 'sprintSlash' || hit.kind === 'drop') return true;
    return hit.kind === 'fire' && m.thrown === true && m.splash !== true;
  }
  receiveHit(hit: HitInfo, ctx: SimContext): HitResultEx {
    if (this.entrance) return NO_HIT;
    if (!this.admit(ctx) || this.dead) return NO_HIT;
    this.gallery = watchGallery(ctx, this.groupId, true);
    if (this.gallery?.unanswered(ctx, hit, this.pos)) return { ...NO_HIT, deflected: true };
    this.squad?.wake();
    const p = ctx.player;
    const byPlayer = !!p && p.id === hit.attackerId;
    if (hit.kind === 'finisher') {
      if (byPlayer && p.alive() && this.finishable()) {
        const r = this.health.damage(this.health.hp);
        this.squad?.noteHurt(ctx.time);
        this.die(false, null);
        this.vel = { x: 0, y: 0, z: 0 };
        this.finishedHold = REWARD.finisher.duration;
        this.yaw = this.wantYaw = yawToward(this.pos, p.pos);
        this.refreshAnim();
        return { applied: true, damage: r.damage, killed: true, executed: true };
      }
      hit = { ...hit, kind: 'swipe', heavy: false };
    }
    if (byPlayer && p.alive() && isStealthAttempt(ctx, this, hit)) {
      this.becomeAlert(ctx, 'hit', p.pos);
      this.wantYaw = yawToward(this.pos, p.pos);
      this.yaw = this.wantYaw;
      this.stepped = false;
      if (!this.startLeap(ctx, p.pos)) {
        this.stepped = true;
        if (this.noAnswer <= 0) this.decideIn = W.leap.thenMin + this.rng.next() * (W.leap.thenMax - W.leap.thenMin);
        this.leapOff(ctx, p.pos, yawToward(p.pos, this.pos), 0);
      }
      this.refreshAnim();
      return EVADED;
    }
    // standing by, or facing a player he may not answer (a shrine's ground, a perch beside one), he is no target for thrown
    // things: he strikes them down, from any side, with or without room to step aside
    if (byPlayer && (this.standing || this.cover !== null || (this.aware === 'alert' && this.helpless(ctx, p.pos))) && (isThrownHit(hit) || hit.kind === 'fire') && !this.isOpen()) {
      if (isBurnTick(hit)) return NO_HIT;
      this.wantYaw = yawToward(this.pos, p.pos);
      return this.block(ctx, p, false);
    }
    if (this.fury && byPlayer && p.alive() && !this.isOpen() && !this.striking() && !(this.telling() && this.committed())) return this.furyHit(ctx, hit, p);
    const breaker = WandererActor.breaks(hit);
    const unseen = byPlayer && !isBurnTick(hit) && (isThrownHit(hit) ? this.ghostShots.has((hit as MechanicsHitInfo).sourceId ?? -1) : this.ghost > 0);
    if (unseen && W.unseen.rung === 2 && this.braced > 0 && this.aware === 'alert' && !this.isOpen()) {
      const k = hit.knockback;
      const from = isThrownHit(hit) && Math.hypot(k.x, k.z) > 1e-6 ? Math.atan2(-k.x, -k.z) : yawToward(this.pos, p.pos);
      if (Math.abs(angleDiff(this.yaw, from)) <= deg(W.unseen.behindDeg)) {
        this.ghost = 0;
        this.wantYaw = yawToward(this.pos, p.pos);
        return this.block(ctx, p, false);
      }
      hit = { ...hit, damage: Math.min(hit.damage, W.unseen.backDamage) };
    }
    const legs = hit.kind === 'legSweep';
    const guarded = byPlayer && this.guard() === 'deflect' && this.fromFront(hit, p);
    if (guarded && !breaker && !legs && (hit.kind === 'swipe' || hit.kind === 'shuriken')) return this.block(ctx, p, hit.kind === 'swipe');
    if (guarded && W.guard.stopsFire && !unseen && hit.kind === 'fire') return isBurnTick(hit) ? NO_HIT : this.block(ctx, p, false);

    const held = breaker && this.braced > 0 && byPlayer && this.fromFront(hit, p) && !this.isOpen() ? W.guard.bracedMul : 1;
    const r = this.health.damage(hit.damage * held);
    this.respect.took(r.damage);
    if (byPlayer && r.damage > 0 && p.alive()) this.squad?.noteHurt(ctx.time);
    if (byPlayer && r.damage > 0 && !isBurnTick(hit)) this.stung = true;
    if (byPlayer && r.damage > 0 && this.standing) {
      this.challenged = true;
      this.decideIn = Math.min(this.decideIn, 0.4);
    }
    if (r.killed) {
      this.die(false, hit);
      return { applied: true, damage: r.damage, killed: true };
    }
    const done: HitResultEx = { applied: true, damage: r.damage, killed: false, ...(held < 1 ? { armoured: 'heavy' as const } : null) };
    if (!p || !p.alive()) return done;
    this.becomeAlert(ctx, 'hit', byPlayer && distXZ(p.pos, this.pos) <= AI.hitRevealRange ? p.pos : { x: hit.pos.x, y: this.pos.y, z: hit.pos.z });
    if (isBurnTick(hit)) return done;
    const hitInCrouch = r.damage > 0 && !!this.leaper?.crouching();
    if (hitInCrouch) this.leaper!.cancelWindup();
    if (byPlayer && !this.cover && this.beyond(ctx, p.pos) && (isThrownHit(hit) || hit.kind === 'fire')) this.cover = { from: { ...p.pos }, until: ctx.time + W.cover.memory, spot: null, next: 0, bad: [], clear: 0 };
    if (unseen && !hitInCrouch) {
      this.ghost = 0;
      // (into a stagger, on the ground, in a strike already under way: it only hurts)
      if (this.action === 'stagger' || this.action === 'down' || this.action === 'getUp' || this.striking() || (this.telling() && this.committed())) return done;
      this.dropAttack();
      this.struck = false;
      this.ready();
      this.braced = W.guard.bracedMax;
      this.stepped = false;
      this.flourish = 0;
      this.wantYaw = yawToward(this.pos, p.pos);
      this.startLeap(ctx, p.pos);
      return done;
    }
    // a strike in progress, a stagger, the ground: damage only
    if (this.action === 'stagger') return this.openBlow(ctx, p, done, breaker ? W.leap.heavyBlows : 1);
    if (this.fury && (this.action === 'down' || this.action === 'getUp')) return this.openBlow(ctx, p, done, breaker ? W.leap.heavyBlows : 1);
    if (this.striking() || this.action === 'down' || this.action === 'getUp') return done;
    const opening = !this.shielded() && (this.action === 'spent' || this.action === 'cutRecover');
    const front = byPlayer && this.fromFront(hit, p);
    // an opening is never stretched: every blow in it lands in full, none staggers him on top of it
    // (after an attack that LANDED only his back is bare: blows there count the same way; his front is guarded or braced)
    if (opening || (this.shielded() && !front)) return this.openBlow(ctx, p, done, breaker ? W.leap.heavyBlows : 1);
    // a light blow never stops a sword attack; a heavy one stops a tell until it is committed
    if ((this.action === 'drawTell' || this.action === 'cutTell') && !breaker && !legs) return done;
    if (this.telling() && this.committed()) return done;
    if (breaker && this.braced > 0 && front) {
      // BRACED: a quarter of the blow, no stagger. On guard he skids back a step; a tell goes on
      if (this.shielded()) this.ready();
      if (!this.telling()) this.skid(ctx, p.pos);
      return done;
    }
    if (legs && this.kdImmune <= 0) this.react(ctx, hit, 'down', KNOCKDOWN.down);
    else if (breaker) {
      this.stats.breaks++;
      this.react(ctx, hit, 'stagger', W.guard.breakTime);
      this.broken = true;
    } else {
      if (this.action === 'hurt' || this.flinchImmune > 0) return done;
      this.react(ctx, hit, 'hurt', W.flinchTime);
      return done;
    }
    return { ...done, staggered: true };
  }
  /** A blow in an opening: after leap.blows of them he breaks away, guard up. */
  private openBlow(ctx: SimContext, p: Actor, done: HitResultEx, weight: number): HitResultEx {
    this.openBlows += weight;
    if (this.openBlows < W.leap.blows) return done;
    const broke = this.action === 'stagger';
    this.struck = false;
    this.ready();
    this.braced = W.guard.bracedMax;
    if (broke) this.broken = false;
    if (this.fury) {
      this.fury.broke = true;
      this.furyLeap(ctx, p.pos, false);
    } else this.startLeap(ctx, p.pos);
    return done;
  }
  /** A blow of a BERSERK player. Front and sides: turned aside, whatever it is. From behind, or a heavy when he has no free step
   *  left (once a Berserk): it hurts him in full, breaks nothing open, and he leaps clear facing the player. */
  private furyHit(ctx: SimContext, hit: HitInfo, p: Actor): HitResultEx {
    const f = this.fury!;
    const k = hit.knockback;
    const thrown = isThrownHit(hit) || hit.kind === 'fire';
    const from = thrown && Math.hypot(k.x, k.z) > 1e-6 ? Math.atan2(-k.x, -k.z) : yawToward(this.pos, p.pos);
    const covered = this.guard() === 'deflect' && Math.abs(angleDiff(this.yaw, from)) <= deg(W.fury.arcDeg);
    // (by a heavy stroke only: a charged spin does up to 40 and is parried like the rest)
    const corner = f.pinned > 0 && !f.broke && !thrown && (hit.kind === 'heavy' || (hit.kind === 'swipe' && hit.heavy));
    if (covered && isBurnTick(hit)) return NO_HIT;
    if (covered && !corner) return this.block(ctx, p, hit.kind !== 'fire' && !isThrownHit(hit));
    const r = this.health.damage(hit.damage);
    this.respect.took(r.damage);
    if (this.follows && r.damage > 0 && p.alive()) {
      this.know(p.pos, ctx.time);
      this.sinceSeen = 0;
    }
    if (r.damage > 0) this.squad?.noteHurt(ctx.time);
    if (r.damage > 0 && !isBurnTick(hit)) this.stung = true;
    if (r.killed) {
      this.die(false, hit);
      return { applied: true, damage: r.damage, killed: true };
    }
    const done: HitResultEx = { applied: true, damage: r.damage, killed: false };
    if (isBurnTick(hit)) return done;
    if (corner) this.stats.breaks++;
    f.broke = true;
    this.dropAttack();
    this.struck = false;
    this.blocks = [];
    this.answer = this.wary = false;
    this.braced = W.guard.bracedMax;
    this.wantYaw = yawToward(this.pos, p.pos);
    f.leapReady = 0;
    if (!this.follows || this.respect.cost() <= this.health.max * BERSERK_RESPECT.share) this.furyLeap(ctx, p.pos, corner);
    return done;
  }
  private react(_ctx: SimContext, hit: HitInfo, to: 'down' | 'stagger' | 'hurt', len: number): void {
    this.dropAttack();
    this.flourish = 0;
    this.blocks = [];
    this.answer = this.wary = false;
    this.setAction(to, len);
    this.vel.x = hit.knockback.x;
    this.vel.z = hit.knockback.z;
    this.pushing = true;
  }
  /** THE BLOCK: no damage; reported as the heavy samurai's (`deflected`), so the sword bounces and a shuriken glances off. */
  private block(ctx: SimContext, p: Actor, blade: boolean): HitResultEx {
    this.stats.blocks++;
    this.parry(p, blade);
    this.know(p.pos, ctx.time);
    this.sinceSeen = 0;
    if (this.shielded()) this.ready();
    const yields = this.fury !== null || this.respect.state() !== 'none';
    if (this.noAnswer > 0 || yields) blade = false;
    this.blocks = this.blocks.filter((t) => ctx.time - t <= W.guard.answerWithin + 1e-9);
    if (blade) this.blocks.push(ctx.time); // (shurikens knocked away from afar are no reason to walk in and cut)
    if (this.blocks.length >= W.guard.answerCount) {
      this.blocks = [];
      this.answer = true;
      this.decideIn = 0;
    }
    // (a blow that meets the guarded wind-up of his answer glances off and does not hold the answer up)
    // (while the player is berserk he parries on the move)
    if (this.action !== 'cutTell' && this.action !== 'drawTell' && this.action !== 'leap' && this.action !== 'skid' && !yields) {
      this.setAction('block', W.guard.jolt);
      this.animTime = 0; // each block plays its jolt from the start
    }
    return { applied: false, damage: 0, killed: false, deflected: true };
  }
  /** THE PARRY, to be drawn: the side the blow comes from (HIS left / right, or high). */
  private parry(p: Actor, blade: boolean): void {
    const off = angleDiff(this.yaw, yawToward(this.pos, p.pos)); // > 0: towards his left
    let side: 'left' | 'right' | 'high' = off > 0 ? 'left' : 'right';
    if (p.pos.y - this.pos.y > 0.9) side = 'high';
    else if (blade && Math.abs(off) <= deg(W.guard.sideDeg)) {
      if (this.now - this.lastParry > W.guard.parryRow) this.headOn = 0;
      side = this.strokeHigh ? 'high' : (['left', 'right', 'high'] as const)[this.headOn++ % 3];
    }
    this.lastParry = this.now;
    this.parried = { side, seq: this.parried.seq + 1 };
    this.parryT = W.guard.parry;
  }
  private die(silent: boolean, hit: HitInfo | null): void {
    this.dropAttack();
    this.leaper?.reset();
    this.dead = true;
    this.assassinated = silent;
    this.deadTime = 0;
    this.flourish = 0;
    this.shoutIn = null;
    this.setAction('none', 0);
    this.mine()?.release(this.id);
    if (hit && !silent) {
      this.vel.x = hit.knockback.x;
      this.vel.z = hit.knockback.z;
      this.pushing = true;
    }
    this.refreshAnim(); // the pose from this very tick
  }

  // ---------------------------------------------------------------- update
  update(ctx: SimContext): void {
    if (this.drills) this.drillTime = ctx.time;
    if (!this.dead && this.inActs(ctx)) this.watchMates(ctx);
    if (this.entrance) {
      this.runEntrance(ctx);
      return;
    }
    this.gallery = watchGallery(ctx, this.groupId, true);
    if (!ctx.level.battles && !this.gallery) {
      this.step(ctx);
      this.showSign(ctx);
      return;
    }
    const from = { ...this.pos };
    this.held = heldGround(ctx.physics, this);
    this.standWatch(ctx);
    this.planAside(ctx);
    if (this.astray && !this.aside && inBoxes(this.ground!, this.pos.x, this.pos.z)) this.astray = false;
    this.askPlace(ctx);
    this.step(ctx);
    // (the edge stops whatever moved him; a lunge that ran into it is over)
    if (keepOnSide(ctx, this.steer.closed, from, this, R, this.bodyHeight()) && this.action === 'lunge') this.endStrike(ctx, 'spent', this.struck ? W.draw.recoverHit : W.draw.recover);
    this.showSign(ctx);
    this.settleTurn(ctx);
  }
  /** Is his battle one in acts (Battle.acts)? Read once on first update. */
  private inActs(ctx: SimContext): boolean {
    if (this.acts === null) this.acts = !!ctx.level.battles?.some((b) => b.groupId === this.groupId && (b.acts?.length ?? 0) > 0);
    return this.acts;
  }
  /** Whose warning is open on this step (`mayThrow`), limited to mates within `clearOf` on the player's level before calling `view()`. */
  private watchMates(ctx: SimContext): void {
    const p = ctx.player;
    if (!p || !p.alive()) return;
    const r = W.flee.clearOf;
    for (const a of ctx.actors) {
      if (a === this || !a.alive() || a.faction !== this.faction) continue;
      if (distXZ(a.pos, p.pos) > r || Math.abs(a.pos.y - p.pos.y) > AI.sameLevel) continue;
      const v = a.view?.() as { telegraph?: unknown } | null | undefined;
      if (v?.telegraph) this.mateWarnAt.set(a.id, ctx.time);
    }
  }
  // ---- THE KEEPER'S ENTRANCE (the garden battle): a gesture and no fight. He neither hurts nor can be hurt, warns of nothing and holds no turn
  /** He comes from `from` to `to`, short of the player if he stands in the way, and draws. Returns how long it takes (s); 0: he is dead or gone. */
  enter(ctx: SimContext, from: Vec3, to: Vec3): number {
    if (this.dead || !this.admit(ctx)) return 0;
    const E = AI.entrance;
    this.now = ctx.time;
    // whatever he was doing is over, a shuriken of his in the air included
    this.dropAttack();
    this.cutThrown();
    this.mine()?.release(this.id);
    this.settleTurn(ctx);
    this.chase = this.hop = this.aside = this.cover = this.round = this.fury = this.spot = this.bolt = null;
    this.path = this.prog = this.plan = this.perch = this.stim = this.bodyAt = null;
    this.mateWarnAt.clear();
    this.walkLinkAt = -Infinity;
    this.asideDone = true; // (this is how he comes into the fight: no step aside after it)
    this.astray = this.ground !== null; // (nor a run back, if it ends outside his own boxes)
    this.pushing = this.topExit = this.jumpWish = this.signHidden = false;
    this.standing = this.challenged = this.waiting = this.answer = this.answering = this.wary = this.struck = this.stepped = false;
    this.blocks = [];
    this.flourish = this.parryT = this.braced = this.ghost = this.helplessFor = this.leavingFor = this.unseenFor = this.unreachable = this.escapeThrows = 0;
    this.begunAt = ctx.time; // (W.trunk counts from here)
    this.stung = false;
    this.steer.resetEpisode();
    this.wish = { x: 0, z: 0 };
    this.vel = { x: 0, y: 0, z: 0 };
    this.placed = true;
    this.setDown(ctx, from);
    const way = distXZ(this.pos, to);
    if (way > 1e-3) this.yaw = yawToward(this.pos, to);
    this.wantYaw = this.yaw;
    const walkDur = clamp(way / W.walkSpeed, E.walkMin, E.walkMax);
    const totalDur = walkDur + E.draw;
    // (a step less than the walk's time: the draw begins on the step on which that is up)
    this.entrance = { from: { ...this.pos }, to: { ...to }, t: 0, walkDur, totalDur, speed: way / (walkDur - ctx.dt), yaw: this.yaw };
    this.setAwareness(ctx, 'alert', 'group');
    this.meetPlayer(ctx);
    this.refreshAnim();
    return totalDur;
  }
  /** The entrance is over at once: he stands where it leads, ready. Nothing, if none is under way. */
  skipEnter(ctx: SimContext): void {
    const e = this.entrance;
    if (!e) return;
    this.now = ctx.time;
    const p = ctx.player?.alive() ? ctx.player : null;
    let at: Vec3 | null = e.to;
    if (p && distXZ(p.pos, e.to) < ENTRANCE_CLEAR && Math.abs(p.pos.y - e.to.y) < H) {
      const way = distXZ(e.from, e.to);
      // (the player is at both ends of it: he stays where he is)
      if (way < 1e-3 || distXZ(p.pos, e.from) < ENTRANCE_CLEAR) at = null;
      else {
        const u = { x: (e.to.x - e.from.x) / way, z: (e.to.z - e.from.z) / way };
        const m = Math.min(way, this.roomBefore(p, { ...e.from, y: e.to.y }, u));
        at = { x: e.from.x + u.x * m, y: e.from.y + ((e.to.y - e.from.y) * m) / way, z: e.from.z + u.z * m };
      }
    }
    if (at) this.setDown(ctx, at);
    this.yaw = this.wantYaw = p ? yawToward(this.pos, p.pos) : e.yaw;
    this.endEntrance(ctx);
    this.refreshAnim();
  }
  /** One step of it, in place of `step`. */
  private runEntrance(ctx: SimContext): void {
    const e = this.entrance!;
    const dt = ctx.dt;
    if (!this.admit(ctx)) return;
    this.now = ctx.time;
    this.squad!.join(this);
    this.health.tick(dt);
    e.t += dt;
    const p = ctx.player?.alive() ? ctx.player : null;
    this.playerId = p ? p.id : null;
    this.vel.x = this.vel.z = 0;
    this.wantYaw = p ? yawToward(this.pos, p.pos) : e.yaw;
    const left = distXZ(this.pos, e.to);
    if (e.t < e.walkDur - 1e-9 && left > 1e-3) {
      const u = { x: (e.to.x - this.pos.x) / left, z: (e.to.z - this.pos.z) / left };
      const v = Math.min(e.speed, left / dt, this.roomBefore(p, this.pos, u) / dt);
      // (never off a drop or into deep water)
      if (v > 1e-3 && this.supported(ctx, this.pos, this.pos.x + u.x * v * dt, this.pos.z + u.z * v * dt, AI.maxDrop)) {
        this.vel.x = u.x * v;
        this.vel.z = u.z * v;
        this.wantYaw = Math.atan2(u.x, u.z);
      }
    }
    this.yaw = wrapAngle(this.yaw + clamp(angleDiff(this.yaw, this.wantYaw), -W.turnRate * dt, W.turnRate * dt));
    // (no applySeparation: nobody moves him, and whoever runs into him is stopped by his own)
    this.vel.y = applyGravity(this.vel.y, dt);
    const c = ctx.physics.moveAndCollide({ pos: this.pos, vel: this.vel, radius: R, height: H }, dt, { wasGrounded: this.grounded, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
    this.grounded = c.grounded;
    this.walls = c.walls;
    if (this.grounded && Math.hypot(this.vel.x, this.vel.z) > 1 && (this.footT -= dt) <= 0) {
      this.footT = AI.footstep * 1.3;
      ctx.events.emit('footstep', { id: this.id, pos: { ...this.pos }, run: false, surface: c.groundSolid ? c.groundSolid.material : 'terrain' });
    }
    if (e.t >= e.totalDur - 1e-9) this.endEntrance(ctx);
    this.refreshAnim();
    this.tickAnim(ctx.time, dt);
  }
  private endEntrance(ctx: SimContext): void {
    this.entrance = null;
    this.vel = { x: 0, y: 0, z: 0 };
    this.flourish = 0;
    this.aware = 'alert';
    this.meetPlayer(ctx);
    this.settleTurn(ctx);
  }
  /** He knows the player as if he had watched him all along (nothing is perceived during the entrance). */
  private meetPlayer(ctx: SimContext): void {
    const p = ctx.player?.alive() ? ctx.player : null;
    this.meter = 1;
    this.sinceSeen = 0;
    this.playerId = p ? p.id : null;
    this.prevPlayer = p ? { ...p.pos } : null;
    this.lastLook.look(ctx.time);
    this.playerWasAlive = true; // (a player who died meanwhile is forgotten on the next step, as ever: `playerDown`)
    if (p && !isPhased(p)) this.know(p.pos, ctx.time);
  }
  /** m he can go from `at` along `u` before he is ENTRANCE_CLEAR from the player. */
  private roomBefore(p: Actor | null, at: Vec3, u: { x: number; z: number }): number {
    if (!p || Math.abs(p.pos.y - at.y) >= H) return Infinity;
    const x = p.pos.x - at.x, z = p.pos.z - at.z, along = x * u.x + z * u.z;
    const half = ENTRANCE_CLEAR ** 2 - (x * x + z * z - along * along);
    return along <= 0 || half <= 0 ? Infinity : Math.max(0, along - Math.sqrt(half));
  }
  /** Set on the ground at `at` (from above it, down onto it); refuses a spot inside a solid, and never grounds on a slide-off cap. */
  private setDown(ctx: SimContext, at: Vec3): void {
    const y = Math.min(at.y, ctx.physics.groundHeight(at.x, at.z, at.y + 1.5).y);
    if (!ctx.physics.isFree(bodyBox({ pos: { x: at.x, y: y + 0.05, z: at.z }, radius: R, height: H - 0.1 }))) return;
    this.pos.x = at.x;
    this.pos.z = at.z;
    this.pos.y = y;
    placeOnGround(ctx.physics, this.pos, R);
    this.grounded = !arriveOnCap(ctx.physics, this.pos.x, this.pos.y, this.pos.z, R, H);
  }
  // ---- the shared turn (shared/turn.ts); each returns at its first line without one
  /** One warning at a time: may his begin now? The last check before one. */
  private myTurn(ctx: SimContext, warning: number, owed = false): boolean {
    if (this.gallery && (!ctx.player?.alive() || !this.gallery.target(ctx.player.pos, this.pos) || !this.wholeInView(ctx))) return false;
    const t = this.squad?.turn;
    // (the first warning of one who stood by shows his whole figure, feet and all: not a close cut without them, nor a throw by its arrow;
    //  on the Watch gallery, EVERY warning requires his whole figure in view)
    return !t || ((!this.fresh || this.wholeInView(ctx)) && t.ask(this.id, ctx.time, owed, warning));
  }
  /** His warning begins, and its last hit is over at most `secs` from now. */
  private beginTurn(ctx: SimContext, secs: number): void {
    this.fresh = false;
    this.footless = this.stuck.t = 0;
    this.begunAt = ctx.time;
    this.stung = false;
    this.round = null;
    this.turnShot = null;
    this.squad?.turn?.begin(this.id, ctx.time, ctx.time + secs + 0.1);
  }
  /** THE ONE PLACE WHERE HIS TURN ENDS, at the end of each of his steps, whatever ended the attack (its last swing, a stagger, a knockdown,
   *  death, a warning taken back, Berserk): he no longer winds up or strikes, and no shuriken of it can still reach the player.
   *  (Only `retire` has no such step: there Squad.leave drops it.) */
  private settleTurn(ctx: SimContext): void {
    const t = this.squad?.turn;
    if (!t || !t.mine(this.id) || this.attacking() || (this.turnShot && shotLive(this.turnShot, ctx.player))) return;
    this.turnShot = null;
    t.end(this.id, ctx.time);
  }
  /** At most so many press the player on foot: may he? His distances lie within the limit, so on alert he always wants a place, but not while he
   *  stands by, steps aside or takes cover, nor from a Berserk player, to whom he gives ground. */
  private askPlace(ctx: SimContext): void {
    const t = this.squad?.turn, p = ctx.player, could = this.mayClose;
    this.mayClose = true;
    if (this.gallery && this.id === this.gallery.keeper) return;
    if (!t || !this.alive() || !p?.alive() || this.aware !== 'alert' || this.keeps || this.fury || this.respect.state() !== 'none' || this.cover || this.aside) return;
    this.mayClose = t.mayPress(this.id, ctx.time, distXZ(this.pos, p.pos));
    if (could && !this.mayClose) this.foot.left = 0; // (what his feet were doing belonged to the nearer ring)
  }
  /** m from the player outside which he holds off without a place; 0: he has one, or there is no such limit. */
  private offAt(ctx: SimContext): number {
    const near = this.mayClose ? undefined : this.squad?.turn?.limit(ctx.time)?.within;
    return near === undefined ? 0 : near + TURN.clear;
  }
  /** No place near the player: on light feet outside it, his eyes on him. */
  private holdOff(ctx: SimContext, at: Vec3, d: number, close = false): void {
    this.waiting = true;
    this.mine()?.releaseMelee(this.id);
    if (close && d > W.foot.ringMax) {
      this.go(ctx, at, W.chaseSpeed, W.foot.ringMin + (W.foot.ringMax - W.foot.ringMin) * 0.5);
      return;
    }
    const far = Math.max(this.offAt(ctx), W.foot.ringMax) + 2;
    if (d > far) this.go(ctx, at, d > far + 4 ? W.chaseSpeed : W.guardSpeed, far - 1);
    else this.lightFeet(ctx, at, d);
  }
  /** THE FLOOR UNDER ALL HIS CARE: in a battle nobody stands before the player for good (a well would stay shut). He wanted to begin and could not,
   *  and it was not the turn that he lacked: after W.first.still s his first warning needs no more than any other of his (chest, head and the
   *  sword seen, not his feet); and if he has hardly moved for as long, unseen (twice as long, if he is
   *  seen), he leaps to another place, W.first.clear m from the player or more and
   *  in his picture, and begins nothing for W.first.calm s after it. No such place: he goes on working his way round. True: he leaps. */
  private notForGood(ctx: SimContext, at: Vec3): boolean {
    const S = W.first.still;
    const seen = this.wholeInView(ctx, false);
    if (this.fresh && seen && (this.footless += ctx.dt) >= S) {
      this.fresh = false;
      this.stats.floors++;
    }
    const k = this.stuck;
    if (Math.hypot(this.pos.x - k.at.x, this.pos.z - k.at.z) > 1) this.stuck = { at: { x: this.pos.x, z: this.pos.z }, t: 0 };
    else if ((k.t += ctx.dt) >= (seen ? 2 * S : S)) { // (one who is seen is to attack: he leaps only if that has not come either)
      k.t -= 0.5; // (no place now: he looks again in half a second)
      const home = yawToward(at, this.pos);
      for (const o of [0, 30, -30, 60, -60, 90, -90, 120, -120, 150, -150, 180]) for (const far of [W.leap.maxDist, 4, 2.5]) {
        const yaw = wrapAngle(home + deg(o)), v = forwardFromYaw(yaw), on = { x: this.pos.x + v.x * far, y: this.pos.y, z: this.pos.z + v.z * far };
        const near = clamp((at.x - this.pos.x) * v.x + (at.z - this.pos.z) * v.z, 0, far); // (where he passes the player nearest)
        if (distXZ(on, at) < W.first.clear || Math.hypot(this.pos.x + v.x * near - at.x, this.pos.z + v.z * near - at.z) < 1) continue;
        if (this.planLane(ctx, yaw, far, AI.laneDrop) < far - 1e-6) continue;
        const lands = this.leapLands(ctx, v, far);
        if (!lands || ![0.15, CHEST, 1.8].every((y) => inPicture(ctx, { ...lands, y: lands.y + y }))) continue;
        this.leapOff(ctx, at, yaw, far);
        this.quietTo = Infinity;
        this.stats.floors++;
        return true;
      }
    }
    return false;
  }
  /** Where a leap of `run` m along `v` comes down: the arc of `runLeap`, step for step, before he takes off. null: something on it stops him. */
  private leapLands(ctx: SimContext, v: { x: number; z: number }, run: number): Vec3 | null {
    let y = this.pos.y;
    let floor = y;
    for (let t = 0; t < 1; ) {
      t = Math.min(1, t + ctx.dt / W.leap.time);
      const x = this.pos.x + v.x * run * t, z = this.pos.z + v.z * run * t;
      floor = ctx.physics.groundHeight(x, z, y + MOVE.stepHeight + 0.05).y;
      y = floor + W.leap.height * 4 * t * (1 - t);
      if (this.offGround(ctx, { x, y, z }) || !ctx.physics.isFree(bodyBox({ pos: { x, y: y + 0.05, z }, radius: R * 0.95, height: H - 0.1 }))) return null;
    }
    const on = { x: this.pos.x + v.x * run, y: floor, z: this.pos.z + v.z * run };
    return arriveOnCap(ctx.physics, on.x, on.y, on.z, R, H) ? null : on;
  }
  /** OUTSIDE HIS GROUND all the same (set or shoved there): straight back in, before he goes on fighting, unless the player is within his cut's reach. */
  private comeIn(ctx: SimContext): boolean {
    if (!this.held || this.aware === 'unaware' || !this.offGround(ctx, this.pos)) return false;
    const at = this.target(ctx);
    if (this.aware === 'alert' && at && distXZ(this.pos, at) <= W.cut.start) return false;
    let goal: Vec3 | null = null;
    const own = this.ground && !this.astray ? this.ground : null;
    const bits = own ? own.flatMap((a) => this.held!.map((h) => ({ min: { x: Math.max(a.min.x, h.min.x), z: Math.max(a.min.z, h.min.z) }, max: { x: Math.min(a.max.x, h.max.x), z: Math.min(a.max.z, h.max.z) } }))) : this.held;
    for (const b of bits) {
      if (b.min.x > b.max.x || b.min.z > b.max.z) continue; // (this box of his lies off the battle's ground)
      const mx = Math.min(0.3, (b.max.x - b.min.x) / 2), mz = Math.min(0.3, (b.max.z - b.min.z) / 2);
      const q = { x: clamp(this.pos.x, b.min.x + mx, b.max.x - mx), y: this.pos.y, z: clamp(this.pos.z, b.min.z + mz, b.max.z - mz) };
      if (!this.offGround(ctx, q) && (!goal || distXZ(q, this.pos) < distXZ(goal, this.pos))) goal = q;
    }
    if (!goal) return false;
    this.chase = this.path = this.hop = null;
    this.waiting = true;
    this.mine()?.release(this.id);
    this.go(ctx, goal, W.chaseSpeed, 0.1);
    return true;
  }
  /** THE WAITING RONIN (Battle.standBy): does he still stand by? The blow that woke him was turned and reported by the shared code
   *  (deliverHit asks turnsStandingBy; `receiveHit` never saw it): here it is only shown, as his block is. */
  private standWatch(ctx: SimContext): void {
    this.keeps = this.alive() && standsBy(ctx.physics, this);
    if (this.keeps) this.fresh = true;
    const blow = struckStandingBy(ctx.physics, this.id);
    if (blow === null || blow === this.wokenAt) return;
    this.wokenAt = blow;
    this.fresh = true;
    if (!this.alive() || !ctx.player) return;
    this.parry(ctx.player, true);
    this.wantYaw = yawToward(this.pos, ctx.player.pos);
    if (this.action !== 'none') return;
    this.setAction('block', W.guard.jolt);
    this.animTime = 0;
  }
  private planAside(ctx: SimContext): void {
    const S = AI.aside, p = this.whereHe(ctx);
    const a = this.aside;
    if (a && (!p || this.aware !== 'alert')) this.aside = null;
    else if (a && p && (ctx.time >= a.from + (a.again ? 1 : S.most) || distXZ(this.pos, a.at) <= 0.5)) {
      const d = Math.max(1e-3, distXZ(p, this.pos)), m = S.from + 0.7;
      // (still within the sword's reach of the fight's beginning: the 3 m start back as well, the lead's ruling)
      if (a.again || d > 6 || d >= a.far + S.from) this.aside = null;
      else {
        this.stats.startBacks++;
        this.aside = { ...a, again: true, from: ctx.time, at: { x: this.pos.x + ((this.pos.x - p.x) / d) * m, y: this.pos.y, z: this.pos.z + ((this.pos.z - p.z) / d) * m } };
      }
    }
    if (this.asideDone || this.aware !== 'alert' || !p) return;
    this.asideDone = true;
    // (not one who stands by, he joins where he is; nor the one all the others wait for)
    const opening = battleOf(ctx.level, this.groupId)?.opening;
    if (!this.ground || !opening || opening.first === this.id || this.keeps) return;
    const area = (b: Box3) => (b.max.x - b.min.x) * (b.max.z - b.min.z);
    const b = this.ground.reduce((a, q) => (area(q) > area(a) ? q : a));
    const x = (b.min.x + b.max.x) / 2, z = (b.min.z + b.max.z) / 2, d = Math.max(1e-3, distXZ(p, this.pos));
    const at = { x, y: ctx.physics.groundHeight(x, z, this.pos.y + 3).y, z };
    if (distXZ(at, this.post) < S.from || wrongSide(ctx.physics, this, x, z) || !inArena(ctx.physics, this, x, z, at.y)) return;
    this.aside = { at, from: ctx.time, far: d, again: false, n: { x: (this.pos.x - p.x) / d, z: (this.pos.z - p.z) / d } };
    this.astray = true;
    this.flourish = 0; // (his guard is up and his feet are free from the first step)
  }
  /** Where the player is, as far as he knows (not through Phase, nor across the edge). */
  private whereHe(ctx: SimContext): Vec3 | null {
    const p = ctx.player;
    return !p?.alive() ? null : isPhased(p) || edgeBetween(ctx, this, p) ? this.lastKnown : p.pos;
  }
  /** His eyes on the player, guard up, starting nothing: straight there, back and round where that would lead him too near the player,
   *  or standing still rather than going round behind him. */
  private goAside(ctx: SimContext, p: Vec3): void {
    const S = AI.aside, { at, from, n } = this.aside!;
    const rx = this.pos.x - p.x, rz = this.pos.z - p.z, d = Math.max(1e-3, Math.hypot(rx, rz)), out = { x: rx / d, z: rz / d };
    const gx = at.x - this.pos.x, gz = at.z - this.pos.z, g = Math.max(1e-3, Math.hypot(gx, gz));
    const k = clamp(-(rx * gx + rz * gz) / (g * g), 0, 1); // (where the straight way passes the player nearest)
    let dir = { x: gx / g, z: gz / g };
    if (Math.hypot(rx + gx * k, rz + gz * k) < Math.min(S.clear, d - 0.05)) {
      const side = out.z * gx - out.x * gz >= 0 ? 1 : -1, back = d < S.clear ? 1 : 0.1;
      const l = Math.hypot(back, 0.8);
      dir = { x: (out.x * back + out.z * side * 0.8) / l, z: (out.z * back - out.x * side * 0.8) / l };
    }
    if (ctx.time < from + S.behind && (rx + dir.x) * n.x + (rz + dir.z) * n.z < 0.5) dir = d < S.clear + 2 ? out : { x: 0, z: 0 };
    const far = Math.min(3, g), straight = dir.x * gx + dir.z * gz > 0.999 * g;
    if (dir.x || dir.z) this.go(ctx, straight ? at : { x: this.pos.x + dir.x * far, y: this.pos.y, z: this.pos.z + dir.z * far }, W.chaseSpeed, 0.3);
    this.wantYaw = yawToward(this.pos, p);
    this.waiting = true;
  }
  /** While he does: at his post, facing the player, guard up; he starts and answers nothing. */
  private keepPost(ctx: SimContext, p: Actor): void {
    const known = !edgeBetween(ctx, this, p) && !isPhased(p);
    if (this.aware !== 'alert') this.becomeAlert(ctx, 'group', known ? p.pos : null);
    if (known) this.know(p.pos, ctx.time);
    this.sinceSeen = this.flourish = this.helplessFor = 0;
    this.chase = this.cover = this.path = this.hop = null;
    this.waiting = true;
    this.mine()?.release(this.id);
    if (distXZ(this.pos, this.post) > 0.15) this.go(ctx, this.post, W.walkSpeed, 0.1);
    if (this.lastKnown) this.wantYaw = yawToward(this.pos, this.lastKnown);
  }
  private step(ctx: SimContext): void {
    const dt = ctx.dt;
    this.now = ctx.time;
    if (!this.placed) {
      this.placed = true;
      placeOnGround(ctx.physics, this.pos, R);
    }
    if (!this.admit(ctx)) return;
    this.squad!.join(this);
    this.health.tick(dt);
    this.steer.clearOutputs();
    this.steer.tick(dt);
    this.wish = { x: 0, z: 0 };
    this.jumpWish = false;
    if (this.dead) {
      this.deadTime += dt;
      if (this.finishedHold > 0) this.finishedHold = Math.max(0, this.finishedHold - dt);
      else this.integrate(ctx);
      this.refreshAnim();
      this.tickAnim(ctx.time, dt);
      return;
    }
    const playerAlive = !!ctx.player && ctx.player.alive();
    if (this.playerWasAlive && !playerAlive) this.playerDown(ctx);
    this.playerWasAlive = playerAlive;
    this.flourish = Math.max(0, this.flourish - dt);
    this.kdImmune = Math.max(0, this.kdImmune - dt);
    this.flinchImmune = Math.max(0, this.flinchImmune - dt);
    if (this.action !== 'stagger' && !this.wary) this.braced = Math.max(0, this.braced - dt);
    this.noAnswer = Math.max(0, this.noAnswer - dt);
    this.parryT = Math.max(0, this.parryT - dt);
    this.hopReady = Math.max(0, this.hopReady - dt);
    if (this.hop && ((this.hop.t += dt) > 0.6 || (this.hop.t > 0.08 && this.grounded) || this.action !== 'none')) this.hop = null;
    this.throwReady = Math.max(0, this.throwReady - dt);
    this.boltReady = Math.max(0, this.boltReady - dt);
    this.perceive(ctx);
    if (!this.keeps) {
      if (this.follows) this.watchRespect(ctx);
      else this.watchFury(ctx);
    }
    this.trackLeaving(ctx);
    this.trackUnseen(ctx);
    // (a runner is caught, not cut: a warning begun unseen is taken back, up to the step on which the lunge would begin. No free opening
    // either, as with every attack he takes back: braced and wary until he strikes again; no leap, he may have to set off after him)
    if (this.unseenDraw && this.running()) {
      this.dropAttack();
      this.wary = true;
      this.braced = W.guard.bracedMax;
    }
    if (this.shoutIn !== null && (this.shoutIn -= dt) <= 0) this.shout(ctx);
    this.dodgeBolt(ctx);
    if (this.action !== 'none' || this.fury || this.hop) this.path = null;
    const marks = this.gallery ? null : wandererMarksFor(ctx, this.groupId, this.id);
    if (this.leaper?.inMotion()) {
      const canGo = this.action === 'none' && !this.keeps && !this.aside && this.respect.state() === 'none' && !this.fury && playerAlive && this.aware === 'alert';
      this.leaper.stepMotion(ctx, this.leapHost(), canGo, marks);
      if (this.leaper.airborne()) {
        this.yaw = dampAngle(this.yaw, this.wantYaw, 12, dt);
        this.refreshAnim();
        this.tickAnim(ctx.time, dt);
        return;
      }
      this.integrate(ctx);
      this.refreshAnim();
      this.tickAnim(ctx.time, dt);
      return;
    }
    if (this.action !== 'none') this.runAction(ctx);
    else if (this.keeps && playerAlive) this.keepPost(ctx, ctx.player!);
    else if (this.gallery && this.aware !== 'unaware' && playerAlive && !this.gallery.target(ctx.player!.pos, this.pos)) this.keepPost(ctx, ctx.player!);
    else if (this.aside && playerAlive) this.goAside(ctx, this.whereHe(ctx) ?? this.lastKnown ?? this.pos);
    else if (this.held && this.comeIn(ctx)) this.path = null;
    else if (this.flourish > 0) {
      if (this.lastKnown) this.wantYaw = yawToward(this.pos, this.lastKnown);
    } else if (this.cover && this.keepCover(ctx)) this.waiting = true;
    else if (this.aware === 'unaware') this.idle(ctx);
    else if (this.aware === 'suspicious') this.investigate(ctx);
    else if (marks && playerAlive && !isPhased(ctx.player!) && !this.keeps && !this.aside && this.respect.state() === 'none' && !this.fury
      && (this.leaper ??= new WandererLeaper()).stepChase(ctx, this.leapHost(), marks, ctx.player!.pos)) {
      if (this.aware !== 'alert') this.becomeAlert(ctx, 'group', ctx.player!.pos);
      this.sinceSeen = 0;
      this.helplessFor = 0;
      this.unreachable = 0;
      this.mine()?.release(this.id);
    } else if (marks && playerAlive && !isPhased(ctx.player!) && !this.keeps && !this.aside && this.respect.state() === 'none' && !this.fury
      && this.leaper?.holdingUnstandable()) {
      if (this.aware !== 'alert') this.becomeAlert(ctx, 'group', ctx.player!.pos);
      this.sinceSeen = 0;
      this.helplessFor = 0;
      this.combat(ctx);
    } else if (this.aware === 'searching') this.search(ctx);
    else this.combat(ctx);
    if (this.action !== 'lunge' && this.action !== 'leap') this.integrate(ctx);
    if (this.isOpen()) this.openT += dt;
    else if (this.openT > 0) {
      this.stats.openings.push(this.openT);
      this.openT = 0;
    }
    if (!this.dead && (ctx.physics.inZone(this.bounds(), 'killVolume') || this.pos.y < ctx.level.bounds.min.y + 2)) {
      this.health.damage(this.health.hp);
      this.die(false, null);
    }
    this.refreshAnim();
    this.tickAnim(ctx.time, dt);
  }

  // ---------------------------------------------------------------- not fighting
  private idle(ctx: SimContext): void {
    if (this.patrol) {
      if (this.patrolPause > 0) this.patrolPause -= ctx.dt;
      else if (this.go(ctx, this.patrol[this.patrolIdx], W.walkSpeed, 0.4) !== 'moving') {
        this.patrolIdx = (this.patrolIdx + 1) % this.patrol.length;
        this.patrolPause = AI.patrolPause;
      }
      return;
    }
    if (distXZ(this.pos, this.post) > 0.4 || Math.abs(this.pos.y - this.post.y) > 1.2) {
      this.go(ctx, this.post, W.walkSpeed, 0.3);
      return;
    }
    this.wantYaw = this.postYaw;
  }
  private startLook(): void {
    this.arrived = true;
    this.lookT = 0;
    this.lookBase = this.yaw;
    this.lookSide = this.rng.chance(0.5) ? 1 : -1;
  }
  private lookAround(dt: number): void {
    if ((this.lookT += dt) >= AI.lookSweep) {
      this.lookT = 0;
      this.lookSide = this.lookSide === 1 ? -1 : 1;
    }
    this.wantYaw = this.lookBase + this.lookSide * deg(AI.lookSweepDeg);
  }
  private investigate(ctx: SimContext): void {
    const at = this.bodyAt ?? this.stim ?? this.pos;
    if (this.suspPause > 0) {
      this.suspPause -= ctx.dt;
      this.wantYaw = yawToward(this.pos, at);
    } else if (!this.arrived) {
      if (this.go(ctx, at, NINJA.investigateSpeed, this.bodyAt ? 1.2 : 0.8) === 'moving') return;
      const body = this.bodyAt;
      this.startLook();
      this.bodyAt = null;
      if (body && distXZ(this.pos, body) <= AI.bodyFoundRange) this.becomeAlert(ctx, 'body', body);
    } else {
      this.suspTime += ctx.dt;
      this.lookAround(ctx.dt);
      if (this.suspTime >= NINJA.suspiciousTime) this.becomeUnaware(ctx);
    }
  }
  private search(ctx: SimContext): void {
    this.searchT += ctx.dt;
    if (this.arrived) this.lookAround(ctx.dt);
    else if (this.go(ctx, this.lastKnown ?? this.post, NINJA.investigateSpeed, 0.8) !== 'moving') this.startLook();
    if (this.searchT >= W.searchTime) this.becomeUnaware(ctx);
  }

  // ---------------------------------------------------------------- the fight
  private target(ctx: SimContext): Vec3 | null {
    const p = ctx.player;
    if (!p || !p.alive()) return null;
    if (this.seen || this.heard) return p.pos;
    return this.lastKnown && this.sinceSeen <= NINJA.trackGrace ? this.lastKnown : null;
  }
  /** The other ronin of this fight, whatever their groups. */
  private partners(ctx: SimContext): WandererActor[] {
    return ctx.actors.filter((a): a is WandererActor => a instanceof WandererActor && a !== this && a.alive() && a.aware === 'alert' && distXZ(a.pos, this.pos) <= W.pair.within);
  }
  /** TWO RONIN: may he open a tell now? Nobody else is attacking, and the last strike ended pair.gap ago. */
  private mayOpen(ctx: SimContext, partners: WandererActor[]): boolean {
    return !!this.squad?.turn || partners.every((o) => !o.attacking() && ctx.time >= o.strikeEnd + W.pair.gap - 1e-9);
  }
  /** The player stands on a resume shrine's ground: no attack starts there. */
  private onShrine(ctx: SimContext, at: Vec3): boolean {
    return inShrineQuiet(ctx.level, at, AI.shrineClear, 3);
  }

  private combat(ctx: SimContext): void {
    this.decideIn -= ctx.dt;
    this.waiting = false;
    // THROWN BEYOND THE STRIP of the open act: back onto its ground before anything else, the player beside him or not (`comeIn` leaves him to fight
    // one within his cut's reach, but out here he may begin nothing)
    if (this.grounded && this.outOfArena(ctx)) {
      const back = nearestInArena(ctx.physics, this, this.pos);
      if (back) {
        this.chase = this.path = this.hop = null;
        this.waiting = true;
        this.mine()?.release(this.id);
        this.go(ctx, back, W.chaseSpeed, 0.3);
        return;
      }
    }
    // (nor does he run after a BERSERK player he has lost sight of: he holds off from where he last knew him)
    const holdNear = this.leaper?.holdingUnstandable() ?? null;
    if (holdNear) {
      this.helplessFor = 0;
      this.perch = { ...holdNear.at };
      this.unreachable = Math.max(this.unreachable, ctx.time - holdNear.since);
    }
    const at = this.target(ctx) ?? (this.respect.state() !== 'none' ? this.lastKnown : null);
    if (!at) {
      if (holdNear) {
        this.wantYaw = yawToward(this.pos, holdNear.at);
        return;
      }
      this.mine()?.release(this.id);
      if (this.lastKnown && this.offGround(ctx, this.lastKnown)) this.letGo(ctx, this.lastKnown);
      else if (this.lastKnown) this.go(ctx, this.lastKnown, W.chaseSpeed, this.mayClose ? 0.8 : Math.max(0.8, this.offAt(ctx) + 1)); // (no place near him: he looks from outside)
      return;
    }
    const d = distXZ(this.pos, at);
    const level = Math.abs(at.y - this.pos.y) <= AI.sameLevel;
    this.helplessFor = !holdNear && this.seen && this.helpless(ctx, at) ? this.helplessFor + ctx.dt : 0;
    if (this.helplessFor >= (this.beyond(ctx, at) ? W.chase.edge : W.cover.after)) {
      this.chase = null;
      this.cover = { from: { ...at }, until: ctx.time + W.cover.memory, spot: null, next: 0, bad: [], clear: 0 };
      this.mine()?.release(this.id);
      this.keepCover(ctx);
      return;
    }
    if (this.fury) {
      this.giveGround(ctx, at, d);
      return;
    }
    if (this.respect.state() === 'away') {
      this.yieldGround(ctx, at, d);
      return;
    }
    if (this.chase && !this.mayClose) {
      this.brake(); // (his place near the player is gone)
      return;
    }
    if (this.mayClose && (this.chase || (!this.standing && !this.mateFighting(ctx, at))) && (this.squad?.turn || this.partners(ctx).every((o) => !o.attacking())) && this.runChase(ctx, at, d)) return;
    const fighting = !this.answer && !this.challenged && this.mateFighting(ctx, at);
    // (by the ground under the player: his jump does not call the ronin in)
    const spot = fighting && Math.abs(ctx.physics.groundHeight(at.x, at.z, at.y + 0.3).y - this.pos.y) <= AI.sameLevel ? this.standSpot(ctx, at, d) : null;
    this.standing = spot !== null;
    if (this.standing) this.decideIn = Math.max(this.decideIn, W.standBy.breath);
    const want = yawToward(this.pos, at);
    const partners = this.partners(ctx);
    const myTurn = this.mayOpen(ctx, partners);
    // (without a place near the player: only a cut, at one who has come up to him, as his answer or because he has no way back)
    // (nor does anything begin across the edge of a battle's ground, at the place where the player was last seen)
    const inReach = !edgeBetween(ctx, this, ctx.player) && (this.mayClose || (d <= W.cut.start && (this.answer || !this.freeStep(ctx, forwardFromYaw(want + Math.PI), W.foot.look))));
    let refused = false; // (he had an attack, and only the turn or a slot was lacking)
    const asked: { lane?: Lane | null } = {}; // (the lane `choose` has planned on this step: he has not moved since)
    if (this.quietTo === Infinity && this.grounded) this.quietTo = ctx.time + W.first.calm; // (he has landed)
    if (myTurn && ctx.time >= this.quietTo - 1e-9 && this.grounded && !this.topExit && !this.onShrine(ctx, at)) {
      if (this.mayThrow(ctx, at)) {
        this.wantYaw = want;
        const thrown = Math.abs(angleDiff(this.yaw, want)) <= deg(AI.aimDeg) ? this.startThrow(ctx) : null;
        // (his turn has not come: he goes on meanwhile, after a runner or below a perch, and asks again on the next step)
        if (thrown !== false || !this.squad?.turn) return;
      }
      if (this.decideIn <= 0 && level && inReach && !this.mateAttacking(ctx, at)) {
        const a = this.choose(ctx, at, d, partners, asked);
        if (a) {
          this.wantYaw = want;
          if (Math.abs(angleDiff(this.yaw, want)) > deg(AI.aimDeg)) return; // he turns first: no tell off target
          if (this.start(ctx, a)) return;
          refused = true;
          if (!this.squad?.turn) this.decideIn = 0.1; // the squad's slot or token is taken: ask again shortly
        }
      }
    }
    if (holdNear) {
      this.wantYaw = want;
      return;
    }
    if (spot) {
      this.standBy(ctx, at, d, spot);
      return;
    }
    if (!myTurn) {
      this.waitTurn(ctx, at, d, partners.find((o) => o.attacking()) ?? partners[0] ?? null);
      return;
    }
    // closing: at a run from afar, then on guard; he keeps the distance of a draw while the next one is due
    // (the lane, the dear part, is planned only where its answer is read, and once: until then neither of the two moves)
    const mayHold = level && this.drawsInARow < 3 && !this.answer && d >= W.draw.minRange && d <= W.draw.maxRange;
    const holdForDraw = (): boolean => mayHold && (asked.lane !== undefined ? asked.lane : (asked.lane = this.laneTo(ctx, at))) !== null;
    const stood = !!this.perch && distXZ(this.perch, at) <= AI.perchMove && Math.abs(this.perch.y - at.y) <= AI.perchMove;
    if (!stood) this.perch = { ...at };
    const drill = drillOrder(this);
    if (this.tooHigh(ctx, at) && !drill?.last) {
      this.unreachable = stood ? this.unreachable + ctx.dt : 0;
      this.standOff(ctx, at, d);
      return;
    }
    if (!this.mayClose && !drill?.last) {
      if (!stood) this.unreachable = 0;
      this.holdOff(ctx, at, d, !!drill?.close);
      return;
    }
    if (this.squad?.turn && this.decideIn <= 0 && !refused && level && this.seen && d < W.draw.maxRange && this.notForGood(ctx, at)) return;
    if (this.keepClear(ctx, at, d)) return;
    // his next attack is not due, or he waits for the player to have him in sight: on guard, on light feet
    // (or he is close, and the player looks elsewhere: he works round into his sight instead of cutting him in the back)
    const unseen = d <= W.draw.minRange && !this.wholeInView(ctx, this.fresh);
    if ((!drill?.last || d <= W.cut.stand + 0.3) && level && d < W.draw.maxRange && ((!this.answer && (this.decideIn > 0 || holdForDraw())) || unseen)) {
      this.lightFeet(ctx, at, d);
      return;
    }
    const walking = (d > W.cut.stand + 0.3 || !level) && (!holdForDraw() || !!drill?.last);
    if (walking) this.go(ctx, at, d > W.draw.maxRange ? W.chaseSpeed : W.guardSpeed, level ? W.cut.stand : 0.3);
    // OUT OF REACH: he wants to come closer and gets nowhere, while the player stays where he is
    if (walking && this.grounded && this.prog && ctx.time - this.prog.t >= AI.stuckAfter && stood) this.unreachable += ctx.dt;
    else if (!walking || !stood) this.unreachable = 0;
    if (d <= W.draw.maxRange) this.wantYaw = want;
  }

  /** He has no answer to a player there: no attack of his may start on it, or it is out of his reach and no throw is allowed. */
  private helpless(ctx: SimContext, at: Vec3): boolean {
    return this.beyond(ctx, at) || this.onShrine(ctx, at) || (this.sheltered(ctx, at) && (this.unreachable > 0 || this.tooHigh(ctx, at)));
  }
  /** An enemy that cannot answer does not stand exposed: out of sight of the player's place, else out of range of it, and there
   *  he waits. False: the cover is over (time is up, or he sees the player where he can fight him). */
  /** Off HIS GROUND: out of his boxes, or without any past the limit from his post, or too near a post of another living group. */
  private offGround(ctx: SimContext, q: Vec3): boolean {
    if (this.gallery && !this.gallery.inside(q.x, q.z)) return true;
    const C = W.chase;
    if (this.steer.closed) {
      // A LEVEL WITH BATTLES: nobody crosses the edge of an unwon one. In his own, its ground takes the place of the limit and of the circles
      if (wrongSide(ctx.physics, this, q.x, q.z)) return true;
      // (an act is open and he has arrived in it: no place of his lies where the player would be outside)
      if (!inArena(ctx.physics, this, q.x, q.z, q.y)) return true;
      if (this.held) return this.ground !== null && !this.astray && !inBoxes(this.ground, q.x, q.z);
    }
    if (!C.on) return false;
    if (this.ground ? !this.ground.some((b) => q.x >= b.min.x && q.x <= b.max.x && q.z >= b.min.z && q.z <= b.max.z) : distXZ(this.post, q) > C.limit) return true;
    this.otherPosts ??= ctx.level.spawns.enemies.filter((e) => e.groupId !== this.groupId && (this.ground !== null || distXZ(e.pos, this.post) < C.limit + C.others)).map((e) => {
      // (a post nearer to his own than that: he may always stand at home, 1 mm to spare, but goes no nearer to it than home is)
      return { id: e.id, x: e.pos.x, z: e.pos.z, keep: Math.min(C.others, distXZ(e.pos, this.post) - 1e-3) };
    });
    for (const o of this.otherPosts) {
      if (Math.hypot(o.x - q.x, o.z - q.z) >= o.keep) continue;
      if (ctx.actors.some((a) => a.id === o.id && a.alive())) return true;
    }
    return false;
  }
  /** His own feet are beyond the strip of the open act he has arrived in (never in any other fight). */
  private outOfArena(ctx: SimContext): boolean {
    return !inArena(ctx.physics, this, this.pos.x, this.pos.z, this.pos.y);
  }
  /** The player stands beyond his ground: from no place on it could even his cut reach him. */
  private beyond(ctx: SimContext, at: Vec3): boolean {
    if (!this.offGround(ctx, at)) return false;
    // (nor from where he comes to a stand before the edge, see `go`: a cut begins within cut.start of the player)
    const reach = Math.min(W.cut.range + BODY_SIZE.player.radius, W.cut.start - (0.5 + 0.12 * W.guardSpeed * this.variance.speed)) - 0.05;
    for (const m of [reach, (reach * 2) / 3, reach / 3])
      for (let k = 0; k < 24; k++) {
        const f = forwardFromYaw(deg(k * 15));
        if (!this.offGround(ctx, { x: at.x + f.x * m, y: at.y, z: at.z + f.z * m })) return false;
      }
    return true;
  }
  private toward(at: Vec3, m: number): Vec3 {
    const d = Math.max(1e-6, distXZ(this.pos, at));
    return { x: this.pos.x + ((at.x - this.pos.x) / d) * m, y: this.pos.y, z: this.pos.z + ((at.z - this.pos.z) / d) * m };
  }
  /** SPRINT after a player who is running away: past him and round in front of him if he only runs, at his heels if he sprints. */
  private runChase(ctx: SimContext, at: Vec3, d: number): boolean {
    const C = W.chase;
    const p = ctx.player!;
    if (!this.chase) {
      if (!C.on || !this.seen || !this.running() || d <= C.from || this.offGround(ctx, this.toward(at, C.worth)) || this.onShrine(ctx, at) || !this.grounded || this.topExit) return false;
      const f = Math.hypot(p.vel.x, p.vel.z);
      const lat = f > 1e-3 ? ((this.pos.x - at.x) * p.vel.z - (this.pos.z - at.z) * p.vel.x) / f : 1;
      this.chase = { side: lat >= 0 ? 1 : -1, blind: 0 };
      this.stats.chases++;
      this.hop = null;
      this.mine()?.releaseMelee(this.id);
    }
    const c = this.chase;
    // (close beside a player he can hear running he knows where he is without looking: he looks where he runs)
    if (!this.seen && !isPhased(p) && distXZ(this.pos, p.pos) < C.near && !edgeBetween(ctx, this, p) && ctx.physics.lineOfSight(chestOf(this), chestOf(p))) {
      this.know(p.pos, ctx.time);
      this.sinceSeen = 0;
      at = p.pos;
      d = distXZ(this.pos, at);
      c.blind = 0;
    } else c.blind = this.seen ? 0 : c.blind + ctx.dt;
    const v = Math.hypot(p.vel.x, p.vel.z);
    const next = { x: this.pos.x + this.vel.x * C.brake, y: this.pos.y, z: this.pos.z + this.vel.z * C.brake };
    const f = v > 1e-3 ? { x: p.vel.x / v, z: p.vel.z / v } : { x: (at.x - this.pos.x) / Math.max(d, 1e-6), z: (at.z - this.pos.z) / Math.max(d, 1e-6) };
    const rel = { x: this.pos.x - at.x, z: this.pos.z - at.z };
    const along = rel.x * f.x + rel.z * f.z;
    const lat = rel.x * f.z - rel.z * f.x;
    // (in front of him the runner looks at him anyway: only from behind does it mean he has turned round)
    if (c.blind > C.unseen || this.offGround(ctx, next) || this.onShrine(ctx, at) || (d <= W.draw.maxRange && (v < 2 || (along < -0.5 && this.facesMe(p)))) || along >= C.ahead) return this.brake();
    const beside = (m: number, s: number): Vec3 => {
      const x = at.x + f.x * m + f.z * s;
      const z = at.z + f.z * m - f.x * s;
      return { x, y: ctx.physics.groundHeight(x, z, at.y + 1.5).y, z };
    };
    const usable = (g: Vec3) => !this.offGround(ctx, g) && Math.abs(g.y - at.y) <= AI.maxDrop && this.supported(ctx, g, g.x, g.z, AI.laneDrop) && this.goodSpot(ctx, g, []);
    let goal: Vec3 | null = null;
    // is there room to get round in front of him before the edge? Where he will be by then, and the place beyond it
    const meet = v < C.speed - 1 ? (C.ahead - along) / (C.speed - v) : Infinity;
    if (v <= C.outrun && v > 2 && !this.offGround(ctx, beside(v * meet + C.ahead, 0)))
      for (const s of [c.side, -c.side] as (1 | -1)[]) {
        // (he changes sides only while he is still behind the player)
        if (s !== c.side && along > -3) break;
        const g = beside(Math.max(along + 6, 0), s * C.side);
        if (!usable(g) || !usable(beside(C.ahead, s * C.side))) continue;
        c.side = s;
        goal = g;
        break;
      }
    // never through him: too close beside him he bears off first
    if (goal && Math.abs(along) < 2.5 && lat * c.side < 1.9) goal = beside(along + 2, c.side * (C.side + 2));
    const speed = C.speed / this.variance.speed;
    if (goal) this.go(ctx, goal, speed, 0.3);
    else if (d > C.behind + 0.5) this.go(ctx, at, d > C.behind + 3 || v > W.chaseSpeed ? speed : W.chaseSpeed, C.behind);
    else this.go(ctx, at, Math.min(speed, v / this.variance.speed), 1.5);
    return true;
  }
  private brake(): boolean {
    this.brakeFrom = { x: this.vel.x, z: this.vel.z };
    this.chase = null;
    this.path = null;
    this.setAction('brake', W.chase.brake);
    return true;
  }
  /** The player got away over the edge of his ground: he looks after him for chase.edge s, then goes home. */
  private letGo(ctx: SimContext, at: Vec3): void {
    this.wantYaw = yawToward(this.pos, at);
    if ((this.helplessFor += ctx.dt) < W.chase.edge) return;
    this.cover = { from: { ...at }, until: ctx.time + W.cover.memory, spot: null, next: 0, bad: [], clear: 0 };
  }
  private keepCover(ctx: SimContext): boolean {
    const c = this.cover!;
    const p = ctx.player;
    // the player is beyond his ground: he goes home, and what is thrown after him he strikes down
    if (this.offGround(ctx, c.from) && !(this.aware === 'alert' && this.seen && p && !this.beyond(ctx, p.pos))) {
      if (this.aware === 'alert' && this.seen && p) c.from = { ...p.pos };
      const watching = this.aware === 'alert' && this.seen;
      if (distXZ(this.pos, this.post) > 0.6) this.go(ctx, this.post, watching ? W.chase.homeWatching : W.chase.home, 0.4);
      if (watching || distXZ(this.pos, this.post) <= 0.6) this.wantYaw = yawToward(this.pos, c.from);
      if (ctx.time >= c.until) this.cover = null;
      return this.cover !== null;
    }
    if (this.aware === 'alert' && this.seen && p) {
      if (this.helpless(ctx, p.pos)) {
        c.from = { ...p.pos };
        c.until = ctx.time + W.cover.memory;
        c.clear = 0;
      } else c.clear += ctx.dt;
    }
    // (he does not go home to stand in clear line of ground he was shot from and cannot answer)
    if (ctx.time >= c.until && !this.hiddenFrom(ctx, this.post, c.from)) c.until = ctx.time + 10;
    if (ctx.time >= c.until || c.clear > 0.3) {
      this.cover = null;
      this.helplessFor = 0;
      return false;
    }
    if (c.spot && this.prog && ctx.time - this.prog.t > 2 && distXZ(this.pos, c.spot) > 0.6) {
      c.bad.push(c.spot);
      c.spot = null;
      this.prog = null;
    }
    if (ctx.time >= c.next && (!c.spot || !this.hiddenFrom(ctx, c.spot, c.from))) {
      c.next = ctx.time + 0.5;
      c.spot = this.coverSpot(ctx, c.from, c.bad);
    }
    if (c.spot && distXZ(this.pos, c.spot) > 0.5) this.go(ctx, c.spot, W.chaseSpeed, 0.4);
    else {
      // he keeps his eyes on that place; steps close by turn him to them (a player who walks up to him is met)
      const heard = this.lastKnown && ctx.time - this.lastKnownTime < 1.5 && distXZ(this.lastKnown, c.from) > AI.shrineClear;
      this.wantYaw = yawToward(this.pos, heard ? this.lastKnown! : c.from);
    }
    return true;
  }
  /** Is a body at `g` safe from a player at `from`, wherever on that footing (±1.5 m) he stands: out of sight, or of range? */
  private hiddenFrom(ctx: SimContext, g: Vec3, from: Vec3): boolean {
    if (distXZ(g, from) >= W.cover.range - 0.5) return true;
    for (const [x, z] of [[0, 0], [1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]]) {
      const e = { x: from.x + x, y: from.y, z: from.z + z };
      if ((x || z) && Math.abs(ctx.physics.groundHeight(e.x, e.z, from.y + 0.5).y - from.y) > 0.5) continue;
      e.y += CHEST;
      for (const h of [0.4, CHEST, H - 0.05]) if (ctx.physics.lineOfSight(e, { x: g.x, y: g.y + h, z: g.z })) return false;
    }
    return true;
  }
  private coverSpot(ctx: SimContext, from: Vec3, bad: readonly Vec3[]): Vec3 | null {
    const away = yawToward(from, this.pos);
    const at = (yaw: number, r: number): Vec3 | null => {
      const x = this.pos.x + Math.sin(yaw) * r;
      const z = this.pos.z + Math.cos(yaw) * r;
      const g = { x, y: ctx.physics.groundHeight(x, z, this.pos.y + 3).y, z };
      if (!Number.isFinite(g.y) || Math.abs(g.y - this.pos.y) > 4 || bad.some((b) => distXZ(b, g) < 1.5) || distXZ(g, from) < 3) return null;
      if (this.held && this.offGround(ctx, g)) return null;
      if (!this.supported(ctx, g, x, z, AI.laneDrop) || this.overgrown(ctx, g)) return null;
      return ctx.physics.isFree(bodyBox({ pos: { x, y: g.y + MOVE.stepHeight, z }, radius: R, height: H - MOVE.stepHeight })) ? g : null;
    };
    for (const r of [0, 3, 6, 10, 15])
      for (let k = 0; k < (r ? 12 : 1); k++) {
        const g = at(away + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * deg(30), r);
        if (g && this.hiddenFrom(ctx, g, from)) return g;
      }
    // no cover near: away, out of range, by whichever way runs farthest
    const want = clamp(W.cover.range + 0.5 - distXZ(this.pos, from), 0, 10);
    let best: { yaw: number; run: number } | null = null;
    for (const o of [0, 25, -25, 50, -50, 80, -80]) {
      const run = this.planLane(ctx, away + deg(o), want, AI.maxDrop) * Math.cos(deg(o));
      if (run > 1 && (!best || run > best.run + 0.5)) best = { yaw: away + deg(o), run };
    }
    return best && at(best.yaw, best.run / Math.cos(best.yaw - away));
  }

  /** The player's footing is higher than he can jump, and no way on foot leads up to it. */
  private tooHigh(ctx: SimContext, at: Vec3): boolean {
    const y = ctx.physics.groundHeight(at.x, at.z, at.y + 0.3).y; // under him: a jump is no perch
    if (y - this.pos.y <= JUMP_CLEARANCE) return false;
    // (proving there is no way up takes the planner seconds: until a way is FOUND he holds off, in sight of the player)
    const goal = { x: at.x, y, z: at.z };
    this.routeTo(ctx, goal);
    return !(this.plan?.whole && dist3(this.plan.goal, goal) <= 3);
  }
  /** Below a perch: back to where he can see its top (under the wall he would lose the player), guard up, facing him. */
  private standOff(ctx: SimContext, at: Vec3, d: number): void {
    const S = AI.standOff;
    const clear = !!ctx.player && ctx.physics.lineOfSight(chestOf(this), chestOf(ctx.player), isStairGuard);
    if ((d < S.near || !this.seen || !clear) && d < S.far) {
      const out = d > 1e-3 ? { x: (this.pos.x - at.x) / d, z: (this.pos.z - at.z) / d } : forwardFromYaw(this.yaw + Math.PI);
      const goal = { x: at.x + out.x * S.far, y: this.pos.y, z: at.z + out.z * S.far };
      if (this.supported(ctx, this.pos, this.pos.x + out.x * 0.5, this.pos.z + out.z * 0.5, AI.maxDrop)) this.go(ctx, goal, W.guardSpeed, 0.3);
    } else if (d > W.flee.maxRange - 3) this.go(ctx, at, W.chaseSpeed, W.flee.maxRange - 4);
    this.wantYaw = yawToward(this.pos, at);
  }

  /** Waiting: pair.ringMin–ringMax out, never straight behind the player as the attacker sees him (a way out stays). */
  private waitTurn(ctx: SimContext, at: Vec3, d: number, attacker: Actor | null): void {
    this.waiting = true;
    this.mine()?.releaseMelee(this.id);
    let bearing = Math.atan2(this.pos.x - at.x, this.pos.z - at.z);
    let turn = false;
    if (attacker) {
      const behind = Math.atan2(at.x - attacker.pos.x, at.z - attacker.pos.z);
      const off = angleDiff(behind, bearing);
      if (Math.abs(off) < deg(W.pair.behindDeg)) {
        const goal = behind + (off >= 0 ? 1 : -1) * deg(W.pair.behindDeg + 10);
        bearing += clamp(angleDiff(bearing, goal), -deg(35), deg(35));
        turn = true;
      }
    }
    const r = clamp(d, W.pair.ringMin, W.pair.ringMax);
    if (turn || Math.abs(d - r) > 0.15) {
      const g = { x: at.x + Math.sin(bearing) * r, y: this.pos.y, z: at.z + Math.cos(bearing) * r };
      if (this.supported(ctx, this.pos, g.x, g.z, AI.maxDrop)) this.go(ctx, g, d > 9 ? W.chaseSpeed : 4.2, 0.2);
      else if (d > r) this.go(ctx, at, 4.2, r);
    }
    if (d < 9) this.wantYaw = yawToward(this.pos, at);
  }

  /** Another enemy (not a ronin: those take turns by `mayOpen`) is winding up or striking at the player. */
  private mateAttacking(ctx: SimContext, at: Vec3): boolean {
    if (this.squad?.turn) return false; // (the turn decides)
    for (const o of ctx.actors) {
      if (o === this || !o.alive() || o.faction !== this.faction || o instanceof WandererActor || distXZ(o.pos, at) > 20) continue;
      const a = o.view().anim;
      if (a === 'windup' || a === 'attack' || a === 'throw' || a === 'bowDraw' || a === 'sweep' || a === 'slam' || a === 'thrust' || a === 'rush') return true;
    }
    return false;
  }
  /** A duelist's manners: others are fighting the player; he watches from standBy.near–far m, guard up, and leaves them room. */
  private standBy(ctx: SimContext, at: Vec3, d: number, spot: Vec3): void {
    this.waiting = true;
    this.mine()?.releaseMelee(this.id);
    if (distXZ(this.pos, spot) > 0.3) this.go(ctx, spot, d > W.standBy.far + 4 ? W.chaseSpeed : 4.2, 0.25);
    this.wantYaw = yawToward(this.pos, at);
  }
  /** Where he stands by: where he is if that is a good place, else the nearest good one round the player, looked for every
   *  0.3 s. Null: there is none (growth all round) — then he does not stand by, he fights. */
  private standSpot(ctx: SimContext, at: Vec3, d: number): Vec3 | null {
    const S = W.standBy;
    const paths = this.matePaths(ctx, at);
    if (d >= S.near && d <= S.far && this.goodSpot(ctx, this.pos, paths)) {
      this.spot = null;
      return { ...this.pos };
    }
    if (this.spot && ctx.time - this.spot.when < 0.3) return this.spot.at;
    const bearing = Math.atan2(this.pos.x - at.x, this.pos.z - at.z);
    let found: Vec3 | null = null;
    for (const r of [clamp(d, S.near + 0.4, S.far - 0.4), (S.near + S.far) / 2]) {
      for (const o of [0, 15, -15, 30, -30, 50, -50, 75, -75, 105, -105, 140, -140, 180]) {
        const x = at.x + Math.sin(bearing + deg(o)) * r;
        const z = at.z + Math.cos(bearing + deg(o)) * r;
        const g = { x, y: ctx.physics.groundHeight(x, z, this.pos.y + MOVE.stepHeight + 0.05).y, z };
        if (Math.abs(g.y - this.pos.y) > AI.maxDrop || !this.supported(ctx, g, x, z, AI.laneDrop) || !this.goodSpot(ctx, g, paths)) continue;
        found = g;
        break;
      }
      if (found) break;
    }
    this.spot = { at: found, when: ctx.time };
    return found;
  }
  private goodSpot(ctx: SimContext, g: Vec3, paths: readonly [Vec3, Vec3][]): boolean {
    if (this.overgrown(ctx, g)) return false;
    if (!ctx.physics.isFree(bodyBox({ pos: { x: g.x, y: g.y + MOVE.stepHeight, z: g.z }, radius: R * 0.95, height: H - MOVE.stepHeight }))) return false;
    for (const [a, b] of paths) {
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const t = clamp(((g.x - a.x) * dx + (g.z - a.z) * dz) / Math.max(1e-6, dx * dx + dz * dz), 0, 1);
      if (Math.hypot(g.x - a.x - dx * t, g.z - a.z - dz * t) < W.standBy.pathClear) return false;
    }
    return true;
  }
  /** The straight way to the player of every enemy fighting him. */
  private matePaths(ctx: SimContext, at: Vec3): [Vec3, Vec3][] {
    const out: [Vec3, Vec3][] = [];
    for (const o of ctx.actors) if (this.isMateAt(o, at)) out.push([o.pos, at]);
    return out;
  }
  private isMateAt(o: Actor, at: Vec3): boolean {
    return o !== this && o.alive() && o.faction === this.faction && !(o instanceof WandererActor) && distXZ(o.pos, at) <= W.standBy.mates && (o as { awareness?: () => Awareness }).awareness?.() === 'alert';
  }
  /** Standing by, a Fire bolt coming at him: his guard cannot stop it, so he steps out of its line. */
  private dodgeBolt(ctx: SimContext): void {
    const b = this.bolt;
    const D = W.standBy.dodge;
    if (!b || ctx.time - b.at < D.react - 1e-9) return;
    this.bolt = null;
    if (this.boltReady > 0 || !this.grounded || (this.action !== 'none' && this.action !== 'block')) return;
    const v = Math.hypot(b.vel.x, b.vel.z);
    if (v < 1e-3) return;
    const rx = this.pos.x - b.pos.x;
    const rz = this.pos.z - b.pos.z;
    const side = { x: -b.vel.z / v, z: b.vel.x / v };
    const off = rx * side.x + rz * side.z;
    if (rx * b.vel.x + rz * b.vel.z <= 0 || Math.abs(off) > D.within) return;
    for (const s of off >= 0 ? [1, -1] : [-1, 1]) {
      const yaw = Math.atan2(side.x * s, side.z * s);
      const run = this.planLane(ctx, yaw, D.dist, AI.laneDrop);
      if (run < D.within + 0.2) continue;
      this.stepYaw = yaw;
      this.stepRun = run;
      this.boltReady = D.cooldown;
      this.setAction('skid', D.time);
      return;
    }
  }
  private mateFighting(ctx: SimContext, at: Vec3): boolean {
    return !this.squad?.turn && ctx.actors.some((o) => this.isMateAt(o, at)); // (in a battle he fights beside them)
  }
  /** The game's own camera, as published with this step's input: where it is, its right, half its picture (tangents), and how far
   *  ahead of it, aside and up or down a point lies. */
  private lens(ctx: SimContext) {
    const p = ctx.player;
    if (!p) return null;
    const i = ctx.input;
    const published = Math.hypot(i.cameraPos.x, i.cameraPos.y, i.cameraPos.z) > 1e-6;
    const eye = published ? i.cameraPos : { x: p.pos.x, y: p.pos.y + 1.6, z: p.pos.z };
    const l = Math.hypot(i.aimDir.x, i.aimDir.y, i.aimDir.z);
    const f = l > 1e-6 ? { x: i.aimDir.x / l, y: i.aimDir.y / l, z: i.aimDir.z / l } : forwardFromYaw(i.cameraYaw);
    const flat = Math.hypot(f.x, f.z);
    if (flat < 1e-3) return null;
    const r = { x: -f.z / flat, z: f.x / flat };
    const u = { x: -f.x * (f.y / flat), y: flat, z: -f.z * (f.y / flat) };
    const see = (q: Vec3) => {
      const dx = q.x - eye.x;
      const dy = q.y - eye.y;
      const dz = q.z - eye.z;
      return { depth: dx * f.x + dy * f.y + dz * f.z, side: Math.abs(dx * r.x + dz * r.z), up: Math.abs(dx * u.x + dy * u.y + dz * u.z) };
    };
    return { eye, r, see, tanY: Math.tan((i.fovY ?? Math.PI / 3) / 2), aspect: i.aspect ?? 16 / 9 };
  }
  /** THE WARNING MUST BE SEEN (the lead's rule: a blade cannot be read from behind the camera, as a lane could): his whole figure is
   *  on the player's screen, nothing solid before it. */
  private wholeInView(ctx: SimContext, feet = true): boolean {
    const c = this.lens(ctx);
    if (!c) return false;
    // (`feet` false, for the close cut: with his back to a wall the player's camera is pushed in and never shows them)
    for (const [side, h] of [[0, 0.15], [0, CHEST], [0, H], [R, CHEST], [-R, CHEST]]) {
      if (!feet && h === 0.15) continue;
      const q = { x: this.pos.x + c.r.x * side, y: this.pos.y + h, z: this.pos.z + c.r.z * side };
      if (!this.shows(ctx, c, q)) return false;
    }
    return true;
  }
  /** One point on the player's screen, 3 % inside its edges, nothing solid before it. */
  private shows(ctx: SimContext, c: NonNullable<ReturnType<WandererActor['lens']>>, q: Vec3): boolean {
    const tanY = c.tanY * 0.97;
    // (his real screen, a phone held upright included; never wider than 16:9, so a very wide window moves nothing)
    const tanX = tanY * Math.min(c.aspect, 16 / 9);
    const v = c.see(q);
    return v.depth >= 0.2 && v.side <= v.depth * tanX && v.up <= v.depth * tanY && ctx.physics.lineOfSight(c.eye, q, isStairGuard);
  }
  /** CAN HIS WARNING BE READ on this step of a tell? The crown of his hat and his chest are in the picture, and nothing covers them or any point of
   *  his sword (view.pose: where they are as he crouches for it, not where they are as he stands). A rail across his hip hides the scabbard's
   *  light while the rest of him is clear. Of the sword it is not asked that it be IN the picture: close up on an upright phone it swings a
   *  hand's breadth past its edge. */
  private readable(ctx: SimContext, a: 'draw' | 'cut'): boolean {
    const c = this.lens(ctx);
    if (!c) return false;
    const f = forwardFromYaw(this.yaw);
    const r = rightFromYaw(this.yaw);
    const running = this.action === 'lunge' || this.action === 'cut'; // (he stands as his tell ended; the blade is out, so he alone is asked for)
    const time = running ? W[a].tell : this.actionT;
    const pose = W.view.pose[this.braced > 0 && this.guard() === 'deflect' ? 'planted' : 'open'] /* (as Characters draws him: stance and guard) */;
    const at = (keys: readonly { t: number; at: readonly (readonly number[])[] }[], inPicture: boolean) => {
      const n = keys.findIndex((k) => k.t > time);
      const to = keys[n < 0 ? keys.length - 1 : n];
      const from = n > 0 ? keys[n - 1] : to;
      const k = n > 0 ? (time - from.t) / (to.t - from.t) : 0;
      for (let i = 0; i < to.at.length; i++) {
        const [ahead, right, up] = [0, 1, 2].map((m) => from.at[i][m] + (to.at[i][m] - from.at[i][m]) * k);
        const y = this.pos.y + up;
        let x = this.pos.x + f.x * ahead + r.x * right;
        let z = this.pos.z + f.z * ahead + r.z * right;
        // (with a wall beside him a point of him can lie inside it: then the place where it meets the wall must be seen)
        const wall = ctx.physics.raycast({ x: this.pos.x, y, z: this.pos.z }, { x, y, z });
        if (wall) {
          const w = Math.max(0, wall.t - 0.05);
          x = this.pos.x + (x - this.pos.x) * w;
          z = this.pos.z + (z - this.pos.z) * w;
        }
        if (inPicture ? !this.shows(ctx, c, { x, y, z }) : !ctx.physics.lineOfSight(c.eye, { x, y, z })) return false;
      }
      return true;
    };
    return at(pose[a].body, true) && (running || at(pose[a].sword, false));
  }
  /** Does the player get a warning of a THROW? He sees him, or the HUD's arrow at the edge of the screen shows for certain. */
  private warned(ctx: SimContext): boolean {
    if (this.wholeInView(ctx) || (this.offPicture(ctx) && this.markSure(ctx))) return true;
    if (this.leaper?.holdingUnstandable()) {
      const c = this.lens(ctx);
      if (c && !this.offPicture(ctx) && ctx.physics.lineOfSight(c.eye, chestOf(this), isStairGuard)) return true;
    }
    return false;
  }
  /** OUT OF THE PICTURE, as the HUD's arrow goes by it (vfx/offscreen.ts): his chest is outside it, hidden or not. By 3 % at least: at
   *  the border the arrow may be off already. */
  private offPicture(ctx: SimContext): boolean {
    const c = this.lens(ctx);
    if (!c) return false;
    const v = c.see({ x: this.pos.x, y: this.pos.y + CHEST, z: this.pos.z });
    const tanY = c.tanY * 1.03;
    return v.depth <= 0 || v.side > v.depth * tanY * c.aspect || v.up > v.depth * tanY;
  }
  /** Is HIS arrow certain to be painted? The HUD shows four marks at most, so at most view.marks other enemies may have one. Only an
   *  `enemyTelegraph` event makes a mark, one per enemy: every place that emits it passes the emitting enemy's own id, and
   *  shurikens, arrows and bolts in flight make none. So whoever is alert (he may begin a warning on any step) or is showing one
   *  counts, wherever he is in the level, the partners too. */
  private markSure(ctx: SimContext): boolean {
    let others = 0;
    for (const a of ctx.actors) {
      if (a === this || !a.alive() || a.faction !== this.faction) continue;
      if ((a as { awareness?: () => Awareness }).awareness?.() !== 'alert') {
        const v = a.view(); // (some bosses say it only in their view)
        if (v.awareness !== 'alert' && !v.telegraph) continue;
      }
      if (++others > W.view.marks) return false;
    }
    return true;
  }
  /** How long the player has not had him wholly in view. Asked here, before he moves; `choose` and the draw's tell use the same answer. */
  private trackUnseen(ctx: SimContext): void {
    const alert = this.aware === 'alert';
    this.inView = alert && this.wholeInView(ctx);
    this.unseenFor = alert && !this.inView ? this.unseenFor + ctx.dt : 0;
  }
  /** NEITHER LOOKING AWAY NOR HIDING HIM IS A SHELTER (the lead's cure): at a player who has not had him wholly in view for view.unseen s he may
   *  begin the draw all the same. Outside the picture the arrow at its edge warns of all of it (where that is certain), inside it the mark at his
   *  place. Not at a runner: that one is caught. */
  private mayDrawUnseen(ctx: SimContext): boolean {
    return this.unseenFor >= W.view.unseen - 1e-9 && !this.chase && !this.running() && (!this.offPicture(ctx) || this.markSure(ctx));
  }
  /** Ground he may use, room for his body and no thick growth, `far` m along `v`. */
  private freeStep(ctx: SimContext, v: { x: number; z: number }, far: number): boolean {
    const x = this.pos.x + v.x * far;
    const z = this.pos.z + v.z * far;
    if (!this.supported(ctx, this.pos, x, z, AI.laneDrop)) return false;
    if (this.offGround(ctx, { x, y: this.pos.y, z }) && !this.offGround(ctx, this.pos)) return false;
    const y = ctx.physics.groundHeight(x, z, this.pos.y + MOVE.stepHeight + 0.05).y;
    return ctx.physics.isFree(bodyBox({ pos: { x, y: y + MOVE.stepHeight, z }, radius: R, height: H - MOVE.stepHeight })) && !this.overgrown(ctx, { x, y, z });
  }
  /** Does he see a BERSERK player? It begins and ends with the player's own state (CharacterView.berserk). */
  private watchFury(ctx: SimContext): void {
    const p = ctx.player;
    const on = !!p && p.alive() && this.aware === 'alert' && this.sinceSeen <= W.fury.seen && distXZ(p.pos, this.pos) <= AI.visionRangeAlert
      && (p as unknown as { view?: () => { berserk?: boolean } }).view?.().berserk === true;
    if (on && !this.fury) {
      this.fury = { from: { ...this.pos }, side: this.rng.chance(0.5) ? 1 : -1, broke: false, pinned: 0, leapReady: 0 };
      this.blocks = [];
      this.chase = null; // (his guard is down while he sprints)
      this.answer = this.challenged = this.standing = this.wary = false;
      if (this.telling() && !this.committed()) this.dropAttack(); // a warning that cannot matter is taken back
    } else if (!on && this.fury) {
      this.fury = null;
      this.noAnswer = 0;
      this.drawsInARow = 0;
      this.throwReady = Math.max(this.throwReady, W.fury.backMin);
      this.decideIn = W.fury.backMin + this.rng.next() * (W.fury.backMax - W.fury.backMin);
    }
  }
  /** Still on his ground, or on his way back to it. */
  private onGround(x: number, z: number): boolean {
    const o = this.fury!.from;
    const there = Math.hypot(x - o.x, z - o.z);
    return there <= W.fury.ground || there < distXZ(this.pos, o) - 1e-6;
  }
  private giveGround(ctx: SimContext, at: Vec3, d: number): void {
    const F = W.fury;
    const f = this.fury!;
    this.waiting = true;
    this.standing = false;
    this.mine()?.releaseMelee(this.id);
    this.wantYaw = yawToward(this.pos, at);
    f.leapReady -= ctx.dt;
    if (this.hop) {
      this.wish = { x: this.hop.x, z: this.hop.z };
      return;
    }
    if (!this.grounded || this.topExit) return;
    const back = yawToward(at, this.pos);
    const far = d > F.keep + 1;
    let v: { x: number; z: number } | null = null;
    // straight back first, then more and more aside; at his distance he only circles
    for (const o of far ? [90, -90] : [0, 30, -30, 60, -60, 90, -90]) {
      const q = forwardFromYaw(back + deg(o * f.side));
      if (!this.onGround(this.pos.x + q.x * F.look, this.pos.z + q.z * F.look) || !this.freeStep(ctx, q, F.look)) continue;
      v = { x: q.x, z: q.z };
      if (o < 0) f.side = f.side === 1 ? -1 : 1; // that way it is free: he keeps to it
      break;
    }
    f.pinned = v || far ? 0 : f.pinned + ctx.dt;
    if (f.leapReady <= 0 && (f.pinned >= F.pinned || (v && d < F.leap.within)) && this.furyLeap(ctx, at, !v)) return;
    if (!v) return; // he stands and parries
    if (d < F.hop.within && this.hopReady <= 0 && this.freeStep(ctx, v, 1.6) && this.onGround(this.pos.x + v.x * 1.6, this.pos.z + v.z * 1.6)) {
      this.hop = { t: 0, x: v.x * F.hop.speed, z: v.z * F.hop.speed };
      this.hopReady = F.hop.cooldown;
      this.vel = { x: this.hop.x, y: W.foot.hop.up, z: this.hop.z };
      this.wish = { x: this.hop.x, z: this.hop.z };
      return;
    }
    const sp = walkerSpeed(ctx, this.pos, far ? W.foot.speed : F.speed);
    this.wish = { x: v.x * sp, z: v.z * sp };
  }
  /** The big leap while the player is berserk: away from him, or (boxed in) past him into the open. Ground judged as for every leap. */
  private furyLeap(ctx: SimContext, at: Vec3, past: boolean): boolean {
    const L = W.leap;
    const f = this.fury!;
    if (!this.grounded || f.leapReady > 0) return false;
    const d = distXZ(this.pos, at);
    const away = yawToward(at, this.pos);
    const plan = (yaw: number, want: number, min: number) => {
      let run = this.planLane(ctx, yaw, want, AI.laneDrop);
      const q = forwardFromYaw(yaw);
      while (run >= min && !this.onGround(this.pos.x + q.x * run, this.pos.z + q.z * run)) run -= 0.25;
      return run >= min ? run : 0;
    };
    let best = { yaw: away, run: 0 };
    if (!past)
      for (const o of [0, 30, -30, 60, -60, 90, -90]) {
        const yaw = wrapAngle(away + deg(o * f.side));
        const run = plan(yaw, clamp(L.toGap - d, L.minDist, L.maxDist), L.minDist);
        if (run > best.run + 0.3) best = { yaw, run };
      }
    if (best.run === 0)
      for (const o of [40, -40, 60, -60, 25, -25]) {
        const yaw = wrapAngle(away + Math.PI + deg(o * f.side));
        const run = plan(yaw, d + W.fury.leap.beyond, d + 1);
        if (run > best.run + 0.3) best = { yaw, run };
      }
    if (best.run === 0) return false;
    f.leapReady = W.fury.leap.cooldown;
    f.pinned = 0;
    this.stepYaw = best.yaw;
    this.stepRun = best.run;
    this.laneFrom = { ...this.pos };
    this.yaw = this.wantYaw = yawToward(this.pos, at);
    this.setAction('leap', L.time);
    ctx.events.emit('jump', { id: this.id, pos: { ...this.pos }, kind: 'ground' });
    return true;
  }
  // ---- BERSERK, the shared rule. None of these runs without his word on its list
  /** What he does about the player's Berserk on this step, asked before he decides anything.
   *  WARY: step for step what he is today (`watchFury`: his own evasions and parry, beginning no attack).
   *  AWAY (past half of his full health): `fury` gives way to `yieldGround` / `breakAway` to 9 m. */
  private watchRespect(ctx: SimContext): void {
    const was = this.respect.state();
    const now = this.respect.step(inBerserk(ctx.player), this.aware === 'alert');
    const y = this.yielding;
    if (now === 'none') {
      if (this.fury) this.watchFury(ctx);
      if (was === 'none') return;
      // (`quietTo` holds whatever would hurry him: an answer to two blocks, the end of a leap or a brake, a shuriken. Infinity: he is still in
      // the air of `notForGood`, and is given the same quiet as he lands)
      this.decideIn = Math.max(this.decideIn, W.respect.after);
      this.throwReady = Math.max(this.throwReady, W.respect.after);
      if (this.quietTo !== Infinity) this.quietTo = Math.max(this.quietTo, ctx.time + W.respect.after);
      this.foot.left = 0;
      return;
    }
    if (now === 'wary') {
      this.watchFury(ctx);
      this.chase = this.path = this.aside = null;
      if (this.telling() && !this.committed()) this.dropAttack();
      return;
    }
    this.fury = null;
    if (was !== 'away') this.yielding = { side: this.rng.chance(0.5) ? 1 : -1, going: true, next: -Infinity, hid: 0 };
    else y.hid = this.inFrameNow(ctx) ? 0 : y.hid + ctx.dt;
    this.chase = this.path = this.aside = null; // (his guard is down while he sprints)
    if (this.telling() && !this.committed()) this.dropAttack(); // (one whose line is fixed runs out)
  }
  /** His chest is in the player's picture, nothing solid before it. */
  private inFrameNow(ctx: SimContext): boolean {
    return inPicture(ctx, { x: this.pos.x, y: this.pos.y + CHEST, z: this.pos.z });
  }
  /** WARY: back from the player, slower than he runs, begins nothing; his guard is what it always is. AWAY: out to BERSERK_RESPECT.keep and out
   *  again each time the player has come near. His face stays on the player. No way out: he stands, and guards as he can. */
  private yieldGround(ctx: SimContext, at: Vec3, d: number): void {
    const A = W.respect, y = this.yielding, slow = BERSERK_RESPECT.giveGround;
    this.waiting = true;
    this.standing = false;
    this.mine()?.releaseMelee(this.id);
    this.wantYaw = yawToward(this.pos, at);
    if (this.hop) { // (one begun before: it runs out, no faster than he may go now)
      const k = Math.min(1, slow / Math.max(1e-6, Math.hypot(this.hop.x, this.hop.z)));
      this.wish = { x: this.hop.x * k, z: this.hop.z * k };
      return;
    }
    if (!this.grounded || this.topExit) return;
    if (this.respect.state() === 'wary') {
      const near = d < A.ring;
      this.backStep(ctx, at, near ? slow : W.foot.speed, !near);
      return;
    }
    if (d >= BERSERK_RESPECT.keep) y.going = false;
    else if (d <= A.near) y.going = true;
    const show = y.hid >= A.show;
    if ((y.going || show) && ctx.time >= y.next - 1e-9) {
      if (this.breakAway(ctx, at, d, show && !y.going)) {
        y.next = ctx.time + W.leap.time + A.again;
        return;
      }
      y.next = ctx.time + A.retry;
    }
    if (show && !y.going) {
      // (no leap into the picture: round the player toward where he looks)
      const a = ctx.input.aimDir;
      y.side = (this.pos.z - at.z) * a.x - (this.pos.x - at.x) * a.z >= 0 ? 1 : -1;
      this.backStep(ctx, at, A.step, true);
    } else this.backStep(ctx, at, y.going ? A.step : W.foot.speed, d >= BERSERK_RESPECT.keep);
  }
  /** One step on his feet: straight back, then more and more aside; `round`: only about the player. False: no free step, he stands. */
  private backStep(ctx: SimContext, at: Vec3, speed: number, round: boolean): boolean {
    const y = this.yielding, back = yawToward(at, this.pos), look = W.respect.look;
    const seen = this.lineFrom(ctx, this.pos, at);
    for (const o of round ? [90, -90] : [0, 30, -30, 60, -60, 90, -90]) {
      const v = forwardFromYaw(back + deg(o * y.side));
      const q = { x: this.pos.x + v.x * look, y: this.pos.y, z: this.pos.z + v.z * look };
      if (!this.freeStep(ctx, v, look) || this.nearStrangers(ctx, q) || (seen && !this.lineFrom(ctx, q, at))) continue;
      if (o < 0) y.side = y.side === 1 ? -1 : 1; // that way it is free: he keeps to it
      const sp = walkerSpeed(ctx, this.pos, speed);
      this.wish = { x: v.x * sp, z: v.z * sp };
      return true;
    }
    return false;
  }
  /** THE LEAP AWAY: as far from the player as BERSERK_RESPECT.keep, by whichever way his ground allows, past the player if that is the only one.
   *  First to a place in the player's picture; else to one in clear line of him (he has only to turn round). The way is walked in
   *  thought (planLane: his ground, gates, the battle's edge, drops, water, growth), so the player can follow him there. `show`: only to come
   *  back into the picture. */
  private breakAway(ctx: SimContext, at: Vec3, d: number, show: boolean): boolean {
    const A = W.respect, p = ctx.player, away = yawToward(at, this.pos);
    // (a player at his heels gains on him while he is in the air)
    const closing = p ? Math.max(0, -this.awaySpeed(p, distXZ(this.pos, p.pos))) : 0;
    const K = BERSERK_RESPECT.keep + 0.5 + closing * W.leap.time;
    const ways = [0, 30, -30, 60, -60, 90, -90, 120, -120, 145, -145].map((o) => {
      const a = deg(o), yaw = wrapAngle(away + a * this.yielding.side), c = Math.cos(a), s = Math.sin(a);
      const want = clamp(-d * c + Math.sqrt(Math.max(0, K * K - d * d * s * s)), A.minRun, A.maxRun);
      return { yaw, along: -d * c, v: forwardFromYaw(yaw), run: this.planLane(ctx, yaw, want, AI.laneDrop) };
    });
    for (const framed of show ? [true] : [true, false]) {
      let best: { yaw: number; run: number; score: number } | null = null;
      for (const w of ways)
        for (let run = w.run; run >= A.minRun; run -= 1) {
          const on = { x: this.pos.x + w.v.x * run, y: this.pos.y, z: this.pos.z + w.v.z * run };
          const land = distXZ(on, at);
          if (land < A.least || (!show && land < d + A.gain)) break; // (a shorter leap ends nearer still)
          const near = clamp(w.along, 0, run); // (where he passes the player)
          if (near > 0 && Math.hypot(this.pos.x + w.v.x * near - at.x, this.pos.z + w.v.z * near - at.z) < A.pass) break;
          if ([0.5, 1].some((k) => this.nearStrangers(ctx, { x: this.pos.x + w.v.x * run * k, y: on.y, z: this.pos.z + w.v.z * run * k }))) continue;
          const lands = this.leapLands(ctx, w.v, run);
          if (!lands || !this.lineFrom(ctx, lands, at) || (framed && ![CHEST, 1.8].every((h) => inPicture(ctx, { ...lands, y: lands.y + h })))) continue;
          const score = Math.min(land, K);
          if (!best || score > best.score + 0.3) best = { yaw: w.yaw, run, score };
          break;
        }
      if (!best) continue;
      this.stats.breakAways++;
      this.braced = W.guard.bracedMax;
      this.leapOff(ctx, at, best.yaw, best.run);
      return true;
    }
    return false;
  }
  /** Too near the post of another living group: he leads no Berserk to them. (Where he stands already, or as near as his own post is, he may be;
   *  never nearer.) */
  private nearStrangers(ctx: SimContext, q: Vec3): boolean {
    this.strangers ??= ctx.level.spawns.enemies.filter((e) => e.groupId !== this.groupId).map((e) => ({ id: e.id, x: e.pos.x, z: e.pos.z, keep: Math.min(W.respect.others, distXZ(e.pos, this.post) - 1e-3) }));
    for (const o of this.strangers) {
      const r = Math.hypot(o.x - q.x, o.z - q.z);
      if (r >= o.keep || r >= Math.hypot(o.x - this.pos.x, o.z - this.pos.z)) continue;
      if (ctx.actors.some((a) => a.id === o.id && a.alive())) return true;
    }
    return false;
  }
  /** Between attacks, on guard: he never stands for long. His face stays on the player. */
  private lightFeet(ctx: SimContext, at: Vec3, d: number): void {
    const F = W.foot;
    this.wantYaw = yawToward(this.pos, at);
    if (this.hop) {
      this.wish = { x: this.hop.x, z: this.hop.z };
      return;
    }
    if (!this.grounded || d < 1e-3) return;
    const out = { x: (this.pos.x - at.x) / d, z: (this.pos.z - at.z) / d };
    // (without a place near the player his ring lies outside it, and he never slips in)
    const off = this.offAt(ctx), ringMin = off ? off + 0.3 : F.ringMin, ringMax = off ? off + 2 : F.ringMax;
    type Way = 'circle' | 'closer' | 'wider' | 'flat' | 'in' | 'out' | 'rest';
    const dir = (k: Way, side: number) => {
      if (k === 'in') return { x: -out.x, z: -out.z };
      if (k === 'out') return { x: out.x, z: out.z };
      const pull = k === 'flat' ? 0 : k === 'closer' ? -0.7 : k === 'wider' ? 0.7 : clamp((clamp(d, ringMin, ringMax) - d) * 0.6, -0.6, 0.6);
      const x = out.z * side + out.x * pull;
      const z = -out.x * side + out.z * pull;
      const l = Math.hypot(x, z);
      return { x: x / l, z: z / l };
    };
    const room = (v: { x: number; z: number }, far: number = F.look) => this.freeStep(ctx, v, far);
    this.foot.left -= ctx.dt;
    if (this.foot.left <= 0 || (this.foot.kind !== 'rest' && !room(dir(this.foot.kind, this.foot.side)))) {
      // a player close by: a light hop back, slantwise when he can
      if (d < F.hop.within && this.hopReady <= 0 && this.rng.chance(F.hop.chance)) {
        const s0 = this.rng.chance(0.5) ? 1 : -1;
        for (const o of d < F.hop.back ? [35 * s0, -35 * s0, 0] : [90 * s0, -90 * s0]) {
          const c = Math.cos(deg(o));
          const s = Math.sin(deg(o));
          const v = { x: out.x * c + out.z * s, z: out.z * c - out.x * s };
          if (!room(v, 0.7) || !room(v, 1.4)) continue;
          this.hop = { t: 0, x: v.x * F.hop.speed, z: v.z * F.hop.speed };
          this.hopReady = F.hop.cooldown;
          this.vel = { x: this.hop.x, y: F.hop.up, z: this.hop.z };
          this.wish = { x: this.hop.x, z: this.hop.z };
          this.foot = { kind: 'rest', left: 0.12, side: this.foot.side };
          return;
        }
      }
      let side: 1 | -1 = this.rng.chance(F.turnBack) ? (this.foot.side === 1 ? -1 : 1) : this.foot.side;
      // out of the player's sight he works round into it: from there he may draw
      if (!this.wholeInView(ctx)) {
        const a = ctx.input.aimDir;
        side = out.z * a.x - out.x * a.z >= 0 ? 1 : -1;
      }
      const slip = !off && this.foot.kind === 'circle' && this.rng.chance(F.slip.chance);
      const first: Way = d > ringMax ? 'closer' : d < ringMin ? (off ? 'out' : 'wider') : slip ? (this.rng.chance(0.5) ? 'closer' : 'wider') : 'circle';
      const ways: [Way, number][] = [[first, side], ['circle', side], ['circle', -side], ['out', side]];
      // (close by his circle slants away from the player: on a strip along a battle's edge only the way straight to the side may be free)
      if (this.squad?.turn) ways.push(['flat', side], ['flat', -side], ['closer', side], ['closer', -side]);
      // (nor does one whose first warning is still to come step out of the picture, too near for the player's camera)
      if (!this.fresh || !this.wholeInView(ctx, false)) ways.push(['in', side]);
      const next = (ways as [Way, 1 | -1][]).find(([k, s]) => !(off && (k === 'in' || k === 'closer')) && room(dir(k, s)));
      if (!next) this.foot = { kind: 'rest', left: 0.15, side };
      else this.foot = { kind: next[0], side: next[1], left: next[0] === 'circle' ? F.circleMin + this.rng.next() * (F.circleMax - F.circleMin) : F.slip.time };
    }
    if (this.foot.kind === 'rest') {
      this.path = null;
      return;
    }
    // the path bends toward the way he wants, at full pace; a turn right round goes by the outside, away from the player
    const goal = dir(this.foot.kind, this.foot.side);
    const want = Math.atan2(goal.x, goal.z);
    const was = this.path ?? (Math.hypot(this.vel.x, this.vel.z) > 1.5 ? Math.atan2(this.vel.x, this.vel.z) : want);
    let turn = angleDiff(was, want);
    if (Math.abs(turn) > 2) {
      const viaOut = angleDiff(was, Math.atan2(out.x, out.z));
      if (Math.sign(viaOut) !== Math.sign(turn)) turn = Math.sign(viaOut) * (2 * Math.PI - Math.abs(turn));
    }
    let way = wrapAngle(was + clamp(turn, -F.bend * ctx.dt, F.bend * ctx.dt));
    let v = { x: Math.sin(way), z: Math.cos(way) };
    // (no room on the curve: he takes the way he knows is free)
    if (!room(v)) {
      way = want;
      v = goal;
    }
    this.path = way;
    const sp = walkerSpeed(ctx, this.pos, F.speed * (this.braced > 0 ? F.braced : 1));
    this.wish = { x: v.x * sp, z: v.z * sp };
  }
  /** Struck by a player who has given him no attack for W.trunk.after s, alone with him: from here `keepClear` may help. */
  private stalled(ctx: SimContext, at: Vec3): boolean {
    return this.stung && this.aware === 'alert' && !this.squad?.turn && ctx.time - this.begunAt >= W.trunk.after - 1e-9 && distXZ(this.pos, at) <= W.draw.maxRange;
  }
  /** The line his attacks ask for first (see `choose`), from `q`. */
  private lineFrom(ctx: SimContext, q: Vec3, at: Vec3): boolean {
    return ctx.physics.lineOfSight({ x: q.x, y: q.y + CHEST, z: q.z }, { x: at.x, y: at.y + 1, z: at.z });
  }
  /** THE FIRST CURE (trunk.clear): something solid is between them, so he can begin nothing, and in the player's reach he would only be struck. He keeps
   *  that far off, guard up, his face to the player, and goes round at the blade's pace, by the side on which the nearest place with a free line lies.
   *  Not while a cut is all he may begin (his answer, or after three draws): for that he has to come close. False: he fights on as ever. */
  private keepClear(ctx: SimContext, at: Vec3, d: number): boolean {
    const C = W.trunk.clear, p = ctx.player;
    if (C <= 0 || !p || d < 1e-3 || this.answer || this.drawsInARow >= 3 || !this.stalled(ctx, at) || this.lineFrom(ctx, this.pos, at)) return false;
    if (!this.round || ctx.time >= this.round.next) this.round = this.wayRound(ctx, at, this.round?.side ?? -1);
    const { side, at: goal } = this.round;
    if (!goal) return false;
    // (a walking player is not heard from here, and he would lose the one who has just struck him; not through Phase, nor one who hides or gets away)
    if (d <= C + 1.5 && !isPhased(p) && !stealthOf(p).hidden && !edgeBetween(ctx, this, p)) {
      this.know(p.pos, ctx.time);
      this.sinceSeen = 0;
    }
    if (this.hop) this.wish = { x: this.hop.x, z: this.hop.z };
    else if (this.grounded) {
      const out = { x: (this.pos.x - at.x) / d, z: (this.pos.z - at.z) / d };
      const pull = clamp((C - d) * 1.5, -0.6, 1.5);
      const x = out.z * side + out.x * pull, z = -out.x * side + out.z * pull, l = Math.hypot(x, z);
      const v = { x: x / l, z: z / l };
      if (this.freeStep(ctx, v, W.foot.look)) {
        const sp = walkerSpeed(ctx, this.pos, W.chaseSpeed * this.variance.speed);
        this.wish = { x: v.x * sp, z: v.z * sp };
        this.path = Math.atan2(v.x, v.z); // (light feet go on from here)
      } else {
        this.path = null;
        this.go(ctx, goal, W.chaseSpeed, 0.3); // (the cover is wider than his circle: by a planned way)
      }
    }
    this.wantYaw = yawToward(this.pos, at);
    return true;
  }
  /** The nearest place at trunk.clear m round the player with a free line and a free lane for the draw. `first`: the side asked first; to begin with
   *  his left, since the draw's body passes the player on that side. */
  private wayRound(ctx: SimContext, at: Vec3, first: 1 | -1): { side: 1 | -1; at: Vec3 | null; next: number } {
    const C = W.trunk.clear, from = yawToward(at, this.pos), next = ctx.time + 0.5;
    for (let k = 1; k <= 12; k++)
      for (const side of [first, -first] as (1 | -1)[]) {
        const o = forwardFromYaw(from + side * deg(15 * k));
        const x = at.x + o.x * C, z = at.z + o.z * C;
        const g = { x, y: ctx.physics.groundHeight(x, z, this.pos.y + 1.5).y, z };
        if (Math.abs(g.y - this.pos.y) > AI.sameLevel || this.offGround(ctx, g) || !this.lineFrom(ctx, g, at) || !this.supported(ctx, g, g.x, g.z, AI.laneDrop) || !this.goodSpot(ctx, g, [])) continue;
        // (both edges of his body on the lane he would run from there, see `laneYaw`)
        const yaw = yawToward(g, at) + Math.asin(W.draw.bodyOffset / Math.max(C, W.draw.bodyOffset * 2));
        const f = forwardFromYaw(yaw), r = rightFromYaw(yaw), far = C + W.draw.minPast;
        const free = [-R, R].every((s) => ctx.physics.lineOfSight({ x: g.x + r.x * s, y: g.y + CHEST, z: g.z + r.z * s }, { x: g.x + r.x * s + f.x * far, y: g.y + CHEST, z: g.z + r.z * s + f.z * far }));
        if (free) return { side, at: g, next };
      }
    return { side: first, at: null, next };
  }
  /** `asked`: is given the lane, if he comes to plan one. */
  private choose(ctx: SimContext, at: Vec3, d: number, partners: WandererActor[], asked: { lane?: Lane | null }): 'draw' | 'cut' | null {
    if (!ctx.physics.lineOfSight({ x: this.pos.x, y: this.pos.y + CHEST, z: this.pos.z }, { x: at.x, y: at.y + 1, z: at.z })) return null;
    // NO ATTACK BEGINS UNSEEN (the captain's rule, the user: his sword is the warning), the close cut included.
    // The one exception is the draw at a player who keeps looking away: the arrow carries its warning (mayDrawUnseen)
    // (nor a cut at a player beyond his ground, which could only miss and leave him open)
    if (d <= W.cut.start) return !this.beyond(ctx, at) && this.wholeInView(ctx, this.fresh) ? 'cut' : null;
    if (this.answer || !this.seen || d < W.draw.minRange || d > W.draw.maxRange || this.drawsInARow >= 3) return null;
    const lane = (asked.lane = this.laneTo(ctx, at));
    if (!lane || !(this.inView || this.mayDrawUnseen(ctx))) return null;
    // no mate (his partner included) in the lane
    const f = forwardFromYaw(lane.yaw);
    for (const o of [...partners, ...ctx.actors]) {
      if (o === this || !o.alive() || o.faction !== this.faction || Math.abs(o.pos.y - this.pos.y) > H) continue;
      const dx = o.pos.x - this.pos.x;
      const dz = o.pos.z - this.pos.z;
      const along = dx * f.x + dz * f.z;
      if (along > 0 && along < lane.length + 1 && Math.abs(dx * f.z - dz * f.x) < R + 0.8) return null;
    }
    return 'draw';
  }

  // ---------------------------------------------------------------- the DRAW's lane
  /** Heading that takes his body bodyOffset to the left of `at` (the blade is on his right). */
  private laneYaw(at: Vec3): number {
    const d = Math.max(distXZ(this.pos, at), W.draw.bodyOffset * 2);
    return wrapAngle(yawToward(this.pos, at) + Math.asin(W.draw.bodyOffset / d));
  }
  /** The run through `at`, as far as the ground allows; null when he cannot get past the player on it. */
  private laneTo(ctx: SimContext, at: Vec3): Lane | null {
    const yaw = this.laneYaw(at);
    const d = distXZ(this.pos, at);
    const body = BODY_SIZE.player.radius;
    const o = this.roundWay(ctx, yaw, d + W.draw.past, W.draw.lead + body + W.draw.bodyOffset + W.draw.halfWidth + body); // (all that `clearOfGrowth` looks at)
    let length = this.planLane(ctx, yaw, d + W.draw.past, AI.laneDrop, o);
    if (length >= d + W.draw.minPast) length = this.clearOfGrowth(ctx, yaw, length, o);
    return length >= d + W.draw.minPast ? { yaw, length } : null;
  }
  /** What lies round the way of `want` m along `yaw`, `side` m (his own body's width at least) to every side of it. */
  private roundWay(ctx: SimContext, yaw: number, want: number, side: number = R): Round {
    const f = forwardFromYaw(yaw);
    const [ex, ez, m] = [this.pos.x + f.x * want, this.pos.z + f.z * want, Math.max(side, R) + 0.01];
    const [x0, x1, z0, z1] = [Math.min(this.pos.x, ex) - m, Math.max(this.pos.x, ex) + m, Math.min(this.pos.z, ez) - m, Math.max(this.pos.z, ez) + m];
    // (growth lies inside its bounds, so none of it outside the box round them)
    const meets = (g: { bounds: readonly { x: number; z: number }[] }): boolean => {
      let [a, b, c, d] = [Infinity, -Infinity, Infinity, -Infinity];
      for (const p of g.bounds) {
        a = Math.min(a, p.x);
        b = Math.max(b, p.x);
        c = Math.min(c, p.z);
        d = Math.max(d, p.z);
      }
      return a <= x1 && b >= x0 && c <= z1 && d >= z0;
    };
    const L = ctx.level;
    const thicket = ctx.physics.inZone({ min: { x: x0, y: -Infinity, z: z0 }, max: { x: x1, y: Infinity, z: z1 } }, 'thicket');
    return { x0, x1, z0, z1, grown: !!L.growths?.some(meets) || !!L.hunts?.some(meets), thicket, shallowTo: -Infinity };
  }
  /** `physics.waterAt` for a point of the way: only the river segments near it are gone through. */
  private waterOn(ctx: SimContext, x: number, z: number, o: Round): WaterHit | null {
    const ph = ctx.physics;
    if (o.wet === undefined) o.wet = riverSegmentsNear(ph, o.x0, o.z0, o.x1, o.z1, (this.segments ??= riverSegmentsBuffer(ph)));
    return o.wet ? waterAtNear(ph, x, z, o.wet) : ph.waterAt(x, z);
  }
  /** Metres (≤ want) his body can run along `yaw` before a solid, a drop, water, dense growth or a top nobody stands on. */
  private planLane(ctx: SimContext, yaw: number, want: number, maxDrop: number, o = this.roundWay(ctx, yaw, want)): number {
    const f = forwardFromYaw(yaw);
    let from = { ...this.pos };
    if (this.barred(ctx, from, 0, o)) return 0;
    let ok = 0;
    for (let s = Math.min(AI.laneStep, want); ; s = Math.min(s + AI.laneStep, want)) {
      const x = this.pos.x + f.x * s;
      const z = this.pos.z + f.z * s;
      // (`supported`, with its ground and its water asked once)
      if (!supportedAt(ctx.physics, from, x, z, R, H, maxDrop)) return ok;
      const y = ctx.physics.groundHeight(x, z, from.y + MOVE.stepHeight + 0.05, this.groundOut).y;
      if (this.tooDeep(ctx, x, z, y, this.waterOn(ctx, x, z, o))) return ok;
      const next = { x, y, z };
      if (this.barred(ctx, next, s, o)) return ok;
      // (solids, live gates included; the ground itself was judged above)
      const box = bodyBox({ pos: { x, y: Math.max(y, from.y) + MOVE.stepHeight, z }, radius: R, height: H - MOVE.stepHeight });
      if (!ctx.physics.isFree(box)) return ok;
      ok = s;
      from = next;
      if (s >= want - 1e-9) return ok;
    }
  }
  /** Metres (≤ len) he may run along `yaw` with NO PART of the lane that can hurt (hurtLane, the target's body included) in
   *  dense growth at FULL depth; its edge band is no bar (the lead's ruling). A depth changes by no more than the distance
   *  moved, so one look clears a whole metre far from it, and only a metre near it is looked at in 0.2 m tiles. */
  private clearOfGrowth(ctx: SimContext, yaw: number, len: number, o: Round): number {
    const f = forwardFromYaw(yaw);
    const r = rightFromYaw(yaw);
    const body = BODY_SIZE.player.radius;
    const half = W.draw.halfWidth + body;
    const end = len + W.draw.lead + body;
    /** Could any point within `reach` of this one be at full depth? */
    const deep = (along: number, side: number, reach: number) => {
      if (!o.grown && !o.thicket) return 0 >= DENSE_FULL_DEPTH - reach; // (its depth is 0 wherever he looks)
      const x = this.pos.x + f.x * along + r.x * (W.draw.bodyOffset + side);
      const z = this.pos.z + f.z * along + r.z * (W.draw.bodyOffset + side);
      const y = ctx.physics.groundHeight(x, z, this.pos.y + 1).y;
      return denseDepth(ctx, { x, y: Number.isFinite(y) ? y : this.pos.y, z }) >= DENSE_FULL_DEPTH - reach;
    };
    const T = 0.2;
    const across = Math.ceil((2 * half) / T);
    for (let s = -body; s < end; s += 1) {
      const e = Math.min(end, s + 1);
      if (!deep((s + e) / 2, 0, Math.hypot(half, (e - s) / 2))) continue;
      const n = Math.ceil((e - s) / T);
      for (let i = 0; i < n; i++)
        for (let k = 0; k < across; k++) if (deep(s + ((i + 0.5) / n) * (e - s), -half + (2 * half * (k + 0.5)) / across, (T / 2) * Math.SQRT2)) return Math.max(0, Math.min(len, s + (i / n) * (e - s) - W.draw.lead - body));
    }
    return len;
  }
  /** His body does not run there, `s` m along the way: a thicket, or dense growth at full depth (its edge band slows and hides nobody).
   *  = denseTouched ? deep : inside; so what his body touches, the dearest question, matters only where the two differ. */
  private barred(ctx: SimContext, at: Vec3, s: number, o: Round): boolean {
    if (this.offGround(ctx, at) && !this.offGround(ctx, this.pos)) return true;
    if (!o.grown && !o.thicket) return false;
    let deep = false;
    if (s >= o.shallowTo) {
      const depth = denseDepth(ctx, at);
      deep = depth >= DENSE_FULL_DEPTH - R;
      // A depth changes by no more than the distance moved, so the next points need not be asked. Not beside a zone, nor from above the
      // growth's top: there it begins at a height, at once
      if (!o.thicket && at.y < ctx.physics.terrainHeight(at.x, at.z) + HUNT_GROWTH_TOP) o.shallowTo = s + (DENSE_FULL_DEPTH - R - depth) - 1e-6;
    }
    if (!deep && !o.thicket) return false;
    const b = bodyBox({ pos: at, radius: R, height: H });
    const inside = o.thicket && ctx.physics.inZone(b, 'thicket');
    return deep === inside ? deep : denseTouched(ctx.physics, b) ? deep : inside;
  }
  /** Any part of his body at `at` would be in a thicket or in dense growth of any kind (a zone, a hunt's, Level.growths). */
  private overgrown(ctx: SimContext, at: Vec3): boolean {
    const b = bodyBox({ pos: at, radius: R, height: H });
    return ctx.physics.inZone(b, 'thicket') || denseTouched(ctx.physics, b);
  }

  // ---------------------------------------------------------------- the SHURIKEN for a runner
  /** How long the player has been running away from him (at most of the speed the ground allows him). An escape ends, and
   *  its count of throws with it, when the player comes back or turns to fight. */
  private trackLeaving(ctx: SimContext): void {
    const p = ctx.player;
    if (!p || !p.alive() || !this.seen || this.aware !== 'alert') {
      this.leavingFor = 0;
      return;
    }
    const d = distXZ(this.pos, p.pos);
    const run = denseSpeed(MOVE.runSpeed, MOVE.dense.run, denseDepth(ctx, p.pos));
    this.leavingFor = this.awaySpeed(p, d) >= W.flee.speedFrac * run - 1e-6 && !this.facesMe(p) ? this.leavingFor + ctx.dt : 0;
    if (d < W.flee.endWithin || (this.facesMe(p) && d <= W.draw.maxRange)) this.escapeThrows = 0;
  }
  /** A RUNNER: the sprint, the shuriken and the unseen draw all ask this one question, so that a player who looks away is always either
   *  chased and thrown at, or drawn at, never neither. */
  private running(): boolean {
    return this.leavingFor >= W.flee.after - 1e-9;
  }
  private awaySpeed(p: Actor, d: number): number {
    return d > 1e-3 ? (p.vel.x * (p.pos.x - this.pos.x) + p.vel.z * (p.pos.z - this.pos.z)) / d : 0;
  }
  private facesMe(p: Actor): boolean {
    const yaw = (p as { yaw?: number }).yaw;
    return yaw !== undefined && Math.abs(angleDiff(yaw, yawToward(p.pos, this.pos))) <= deg(60);
  }
  /** The player is where no shuriken may be thrown at him: near a resume shrine, or in a hunt's lantern glade. */
  private sheltered(ctx: SimContext, at: Vec3): boolean {
    if (inShrineQuiet(ctx.level, at, W.flee.shrineClear, 6)) return true;
    return (ctx.level.hunts ?? []).some((h) => (h.glades ?? []).some((g) => distXZ(g.pos, at) <= g.radius));
  }
  private mayThrow(ctx: SimContext, at: Vec3): boolean {
    const F = W.flee;
    const p = ctx.player!;
    const d = distXZ(this.pos, at);
    const perched = this.unreachable >= F.perchAfter - 1e-9;
    const fleeing = this.running() && d >= F.minRange && this.escapeThrows < F.perEscape;
    if (this.throwReady > 0 || !this.seen || d > F.maxRange || !(perched || fleeing) || this.sheltered(ctx, at)) return false;
    const acts = this.inActs(ctx);
    for (const a of ctx.actors) {
      if (a === this || !a.alive() || a.faction !== this.faction || distXZ(a.pos, p.pos) > F.clearOf) continue;
      if (acts) {
        // (IN ACTS somebody is always near him: only a mate on the player's own level whose warning is open, or was within MATE_WARNED s)
        if (Math.abs(a.pos.y - p.pos.y) > AI.sameLevel) continue;
        const v = a.view?.() as { telegraph?: unknown } | null | undefined;
        if (v?.telegraph || ctx.time - (this.mateWarnAt.get(a.id) ?? -Infinity) <= MATE_WARNED) return false;
        continue;
      }
      if ((a as { awareness?: () => Awareness }).awareness?.() === 'alert') return false; // he is fighting someone else
    }
    if (!ctx.physics.lineOfSight(chestOf(this), chestOf(p), isStairGuard) || !this.warned(ctx)) return false;
    // the archers' limits, read only: never on top of two turns in use, nor within an arrow's spacing
    if (turnsInUse(ctx.physics, ctx.actors, p.id).length >= PRESSURE.k) return false;
    const land = ctx.time + F.tell + dist3(this.pos, at) / F.speedOf;
    if (!shotBookFor(this.squad!).canLand(this.id, land - 0.1, land + 0.1, ARCHER.shotSpacing)) return false;
    this.throwAtPerch = !fleeing;
    return true;
  }
  /** The reason for the throw still holds: he stops the moment the player turns on him, comes back or is out of sight, or has no
   *  warning of it any more. */
  private throwHolds(ctx: SimContext): boolean {
    const p = ctx.player;
    if (!p || !p.alive() || !this.seen || this.sheltered(ctx, p.pos) || !ctx.physics.lineOfSight(chestOf(this), chestOf(p), isStairGuard) || !this.warned(ctx)) return false;
    if (this.throwAtPerch) return !!this.perch && dist3(this.perch, p.pos) <= AI.perchMove * 2;
    return !this.facesMe(p) && this.awaySpeed(p, distXZ(this.pos, p.pos)) > 0;
  }
  private startThrow(ctx: SimContext): boolean {
    if (this.outOfArena(ctx)) return false;
    const p = ctx.player!;
    const tell = this.throwAtPerch && !this.wholeInView(ctx) ? Math.max(W.flee.tell, 0.8) : W.flee.tell;
    if (!this.myTurn(ctx, tell) || !this.squad!.requestThrow(this.id)) return false;
    this.beginTurn(ctx, tell + COMBAT.shurikenLife);
    this.aim = norm3(sub3(chestOf(p), chestOf(this)));
    this.setAction('throwTell', tell);
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: 'throw', duration: tell });
    return true;
  }
  private release(ctx: SimContext): void {
    const p = ctx.player!;
    this.throwReady = W.flee.cooldown;
    if (!this.throwAtPerch) this.escapeThrows++;
    this.stats.throws++;
    const from = chestOf(this);
    const v = W.flee.speedOf;
    const dir = norm3(sub3(leadPoint(from, p, v), from)); // led: a runner is never where he was
    this.aim = dir;
    for (let i = this.thrown.length - 1; i >= 0; i--) if (!this.thrown[i].alive()) this.thrown.splice(i, 1);
    this.thrown.push(throwShuriken(ctx, this.deps.shuriken, { ownerId: this.id, faction: 'enemy', hitKind: 'enemyShuriken', damage: W.flee.damage, pos: from, vel: { x: dir.x * v, y: dir.y * v, z: dir.z * v }, gravity: 0 }));
    if (this.squad?.turn) this.turnShot = this.thrown[this.thrown.length - 1];
    this.strikeEnd = ctx.time;
    this.mine()?.releaseThrow(this.id);
    this.setAction('throwRelease', W.flee.release);
  }

  // ---------------------------------------------------------------- attacks
  /** Squad admission (a slot clear of every mate's strike, a melee token), then the tell. */
  private start(ctx: SimContext, a: 'draw' | 'cut'): boolean {
    if (this.outOfArena(ctx)) return false; // (no warning from beyond the strip)
    const sq = this.squad!;
    purgeStale(sq, ctx.actors);
    const tell = W[a].tell;
    const t0 = ctx.time + tell;
    const times = this.strikeTimes(a, t0);
    this.echoes.release(sq);
    if (!this.echoes.canAll(sq, times) || !this.myTurn(ctx, tell, this.answer || !this.mayClose) || !sq.requestMelee(this.id)) return false;
    this.beginTurn(ctx, tell + (a === 'draw' ? (W.draw.maxRange + 2 + W.draw.past) / W.draw.speed : W.cut.active));
    this.echoes.reserve(sq, times);
    this.once = new HitOnce();
    this.prog = null;
    this.locked = false;
    this.forgiven = W.view.blink;
    this.himself = false;
    this.struck = false;
    // (nothing but `guard` reads it: a WARY cut is the same cut, only a light blow into its warning glances off)
    this.answering = a === 'cut' && (this.answer || this.wary);
    this.answer = this.challenged = this.standing = false;
    this.parryT = 0;
    this.stepLeft = a === 'cut' ? W.cut.stepIn : 0;
    this.drawsInARow = a === 'draw' ? this.drawsInARow + 1 : 0;
    this.stats[a === 'draw' ? 'draws' : 'cuts']++;
    this.stepped = false;
    this.setAction(a === 'draw' ? 'drawTell' : 'cutTell', tell);
    this.unseenDraw = a === 'draw' && !this.inView; // (after setAction, which clears it)
    if (this.unseenDraw) this.stats.unseenDraws++;
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: a === 'draw' ? 'rush' : 'slash', duration: tell });
    return true;
  }
  /** When a strike that begins at `t0` can land: what the squad keeps clear for him. */
  private strikeTimes(a: 'draw' | 'cut', t0: number): number[] {
    return a === 'cut' ? [t0] : [t0 + 0.2, t0 + 0.4];
  }
  /** THE SIGN OF HIS ATTACK, worked out once a step and only here, after he has moved: from the step on which a tell begins for as long as its blow can
   *  still hit the player. He can READ it (see `readable`), or he is out of the picture and the arrow stands at its edge, or, in the picture and not
   *  to be read, the MARK hangs at his place. So he need never hold an attack or take it back because of the view. For view.blink s in all, once a
   *  warning, there is no mark after he himself WAS read in it: a trunk that crosses the camera would make it flicker. Else it comes at once. */
  private showSign(ctx: SimContext): void {
    const a = this.action;
    const kind = a === 'drawTell' || a === 'lunge' ? 'draw' : a === 'cutTell' || a === 'cut' ? 'cut' : null;
    this.signHidden = false;
    if (!kind || ((a === 'lunge' || a === 'cut') && !this.canStillHit(ctx))) return;
    const read = this.readable(ctx, kind);
    if (read || this.offPicture(ctx)) this.himself = read;
    else {
      if (this.himself) this.forgiven -= ctx.dt;
      this.signHidden = !this.himself || this.forgiven < -1e-6;
    }
  }
  /** His blade is out and has not hit the player, nor left him behind (0.7 m: his width, and a step of his own forward). */
  private canStillHit(ctx: SimContext): boolean {
    const p = ctx.player;
    if (!p?.alive() || this.struck) return false;
    if (this.action !== 'lunge') return true;
    const f = forwardFromYaw(this.attackYaw);
    return (p.pos.x - this.pos.x) * f.x + (p.pos.z - this.pos.z) * f.z > -0.7;
  }
  /** AN ATTACK TAKEN BACK IS NEVER A FREE OPENING (the lead's rule): his guard is up from this step, close to the player he leaps to
   *  another place before he tries again, and he is WARY. */
  private takeBack(ctx: SimContext): void {
    this.dropAttack();
    this.decideIn = 0.3;
    this.wary = true;
    this.braced = W.guard.bracedMax; // (until he strikes again: see `update`. The same moment is never his twice, for a heavy either)
    if (ctx.player?.alive()) this.startLeap(ctx, ctx.player.pos);
  }
  /** Past the point where a heavy blow stops the tell. */
  private committed(): boolean {
    if (this.action === 'drawTell') return this.locked;
    return this.action === 'cutTell' && this.actionT >= W.commitFrac * this.actionLen - 1e-9;
  }

  private runAction(ctx: SimContext): void {
    this.actionT += ctx.dt;
    const done = this.actionT >= this.actionLen - 1e-9;
    const at = this.target(ctx) ?? this.lastKnown;
    switch (this.action) {
      case 'drawTell':
        if (!this.locked) {
          if (at) this.wantYaw = this.laneYaw(at);
          if (this.actionT >= W.draw.lockAt - 1e-9 && !this.lockLane(ctx, at)) break;
        }
        if (!done) break;
        this.wary = false;
        this.laneLeft = this.laneLen;
        this.swiped = false;
        this.yaw = this.wantYaw = this.attackYaw;
        this.setAction('lunge', this.laneLen / W.draw.speed);
        this.runLunge(ctx);
        break;
      case 'lunge':
        this.runLunge(ctx);
        break;
      case 'cutTell':
        if (at && !this.committed()) {
          this.wantYaw = yawToward(this.pos, at);
          this.stepIn(ctx, at);
        } else if (at) {
          // THE LINE IS FIXED once he shows it is (`telegraphCommitted`): no turn (integrate), and the rest of the step goes straight on
          const f = forwardFromYaw(this.yaw);
          const ahead = (at.x - this.pos.x) * f.x + (at.z - this.pos.z) * f.z;
          this.wantYaw = this.yaw;
          // (none once the tell has run its time: a held cut stands still)
          if (!done && ahead > W.cut.stand) this.stepIn(ctx, { x: this.pos.x + f.x * ahead, y: at.y, z: this.pos.z + f.z * ahead });
        }
        if (!done) break;
        this.wary = false;
        this.attackYaw = this.yaw;
        this.setAction('cut', W.cut.active);
        this.swing(ctx, true);
        break;
      case 'cut':
        this.swing(ctx, false);
        if (done && this.action === 'cut') this.endStrike(ctx, 'cutRecover', this.struck ? W.cut.recoverHit : W.cut.recover);
        break;
      case 'spent':
      case 'cutRecover':
        if (this.struck && at) this.wantYaw = yawToward(this.pos, at);
        if (!done) break;
        if (this.openBlows > 0) this.braced = W.guard.bracedMax;
        this.ready();
        this.startLeap(ctx, at);
        break;
      case 'leap':
        this.runLeap(ctx, at, done);
        break;
      case 'skid':
        this.runSkid(at);
        if (done) this.setAction('none', 0);
        break;
      case 'brake': {
        const k = Math.max(0, 1 - this.actionT / this.actionLen);
        this.wish = { x: this.brakeFrom.x * k, z: this.brakeFrom.z * k };
        if (at) this.wantYaw = yawToward(this.pos, at);
        if (!done) break;
        this.setAction('none', 0);
        this.decideIn = Math.min(this.decideIn, 0);
        break;
      }
      case 'throwTell':
        if (!this.throwHolds(ctx)) {
          this.dropAttack();
          this.throwReady = 0.5;
          break;
        }
        if (at) this.wantYaw = yawToward(this.pos, at);
        if (ctx.player) this.aim = norm3(sub3(leadPoint(chestOf(this), ctx.player, W.flee.speedOf), chestOf(this)));
        if (done) this.release(ctx);
        break;
      case 'down':
        if (done) this.setAction('getUp', KNOCKDOWN.getUp);
        break;
      case 'block':
        if (at) this.wantYaw = yawToward(this.pos, at);
        if (done) this.setAction('none', 0);
        break;
      default: {
        if (!done) break;
        const was = this.action;
        this.ready();
        if (was === 'getUp') this.kdImmune = KNOCKDOWN.immunity;
        if (was === 'hurt') this.flinchImmune = W.flinchImmunity;
        if (was === 'stagger') {
          this.braced = W.guard.bracedMax;
          this.broken = false;
          this.startLeap(ctx, at);
        }
      }
    }
  }
  private ready(): void {
    this.setAction('none', 0);
    this.aim = null;
    this.decideIn = (W.decideMin + this.rng.next() * (W.decideMax - W.decideMin)) * this.variance.cooldown + (this.struck ? W.afterHit : 0);
    if (this.struck) this.noAnswer = this.decideIn;
    this.struck = false;
  }
  /** The strike is over: slot and token go back, the partner's gap starts, his opening begins. */
  private endStrike(ctx: SimContext, to: 'spent' | 'cutRecover', len: number): void {
    this.strikeEnd = ctx.time;
    // DODGED: his guard can be broken again. It landed: he stays braced a while longer
    this.braced = this.struck && this.braced > 0 ? W.guard.bracedMax : 0;
    this.echoes.release(this.mine());
    this.mine()?.releaseMelee(this.id);
    this.vel = { x: 0, y: 0, z: 0 };
    this.setAction(to, len);
  }
  /** His battle has no ground and falls asleep (enemies/battle.ts): an open warning is over at once, and the turn free. A strike still lands. */
  callOff(ctx: SimContext): void {
    if (this.telling()) this.dropAttack();
    this.settleTurn(ctx);
  }
  /** An attack cut short (a heavy blow, death, a lost target): everything it holds goes back. */
  private dropAttack(): void {
    if (this.striking()) this.strikeEnd = this.now;
    this.echoes.release(this.mine());
    this.mine()?.releaseMelee(this.id);
    this.mine()?.releaseThrow(this.id);
    if (this.action !== 'none') this.setAction('none', 0);
    this.locked = false;
    this.laneFrom = null;
    this.aim = null;
    this.broken = false;
  }
  private setAction(a: WandererAction, len: number): void {
    this.signHidden = false;
    if (a !== 'none') this.chase = null;
    this.openBlows = 0;
    this.unseenDraw = false; // (every way a warning can end comes through here)
    this.action = a;
    this.actionT = 0;
    this.actionLen = len;
  }
  /** One strike's contact: once per target, and on the player through the squad's contact gate. */
  private contact(ctx: SimContext, t: Actor): boolean {
    if (!this.once.first(t.id)) return false;
    if (t !== ctx.player || !this.squad) return true;
    if (!contactAllowed(this.squad, this.id, ctx.time, ctx)) return false;
    noteContact(this.squad, this.id, ctx.time, this);
    return true;
  }

  // ---------------------------------------------------------------- DRAW SLASH
  /** The line is fixed: from here he cannot turn. False (called off) when he could no longer get past the player on it. */
  /** The run he would fix on this step, or null (he would call the draw off). */
  private laneNow(ctx: SimContext, at: Vec3 | null): { yaw: number; length: number } | null {
    const lane = at && Math.abs(at.y - this.pos.y) <= AI.sameLevel ? this.laneTo(ctx, at) : null;
    return lane && lane.length <= W.draw.maxRange + 2 + W.draw.past ? lane : null;
  }
  private lockLane(ctx: SimContext, at: Vec3 | null): boolean {
    const lane = this.laneNow(ctx, at);
    if (!lane) {
      // (cover in his line: taken back, his guard up, or stepping behind a trunk would be a free opening)
      this.takeBack(ctx);
      return false;
    }
    this.locked = true;
    this.attackYaw = lane.yaw;
    this.laneLen = lane.length;
    this.lanePass = distXZ(this.pos, at!);
    this.laneFrom = { ...this.pos };
    this.yaw = this.wantYaw = lane.yaw;
    return true;
  }
  /** The locked lane as the ground a target's FEET must be on to be hit (its body included): what is published. */
  hurtLane(): { from: Vec3; to: Vec3; halfWidth: number } {
    return this.laneRect(this.laneFrom ?? this.pos, this.attackYaw, this.laneLen);
  }
  private laneRect(o: Vec3, yaw: number, length: number): { from: Vec3; to: Vec3; halfWidth: number } {
    const f = forwardFromYaw(yaw);
    const r = rightFromYaw(yaw);
    const body = BODY_SIZE.player.radius;
    const p = (s: number) => ({ x: o.x + r.x * W.draw.bodyOffset + f.x * s, y: o.y, z: o.z + r.z * W.draw.bodyOffset + f.z * s });
    return { from: p(-body), to: p(length + W.draw.lead + body), halfWidth: W.draw.halfWidth + body };
  }
  private runLunge(ctx: SimContext): void {
    const D = W.draw;
    const f = forwardFromYaw(this.attackYaw);
    const r = rightFromYaw(this.attackYaw);
    const step = Math.min(D.speed * ctx.dt, this.laneLeft);
    if (step <= 1e-6 || !this.supported(ctx, this.pos, this.pos.x + f.x * step, this.pos.z + f.z * step, AI.laneDrop)) {
      this.endStrike(ctx, 'spent', this.struck ? D.recoverHit : D.recover);
      return;
    }
    const start = { ...this.pos };
    const inside = !this.offGround(ctx, start);
    const body: Body = { pos: this.pos, vel: { x: (f.x * step) / ctx.dt, y: -0.5, z: (f.z * step) / ctx.dt }, radius: R, height: H };
    const c = ctx.physics.moveAndCollide(body, ctx.dt, { wasGrounded: true, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
    // where the collision LEFT him counts: slid off his ground, the step is taken back and the strike is over
    if (inside && this.offGround(ctx, this.pos)) {
      this.pos.x = start.x;
      this.pos.y = start.y;
      this.pos.z = start.z;
      this.endStrike(ctx, 'spent', this.struck ? D.recoverHit : D.recover);
      return;
    }
    this.grounded = c.grounded;
    this.laneLeft -= step;
    const went = (this.pos.x - start.x) * f.x + (this.pos.z - start.z) * f.z;
    this.vel = { x: (this.pos.x - start.x) / ctx.dt, y: 0, z: (this.pos.z - start.z) / ctx.dt };
    // the steel crosses the lane about the line through the player: half-width D.halfWidth, D.lead ahead of his centre
    const a = { x: start.x, y: start.y + CHEST, z: start.z };
    const b = { x: this.pos.x + f.x * D.lead, y: this.pos.y + CHEST, z: this.pos.z + f.z * D.lead };
    let hitSomeone = false;
    for (const t of targetsInCapsule(ctx, a, b, D.bodyOffset + D.halfWidth + 0.5, hostileTo(this.faction))) {
      const tb = t.bounds();
      const tr = (tb.max.x - tb.min.x) / 2;
      const dx = t.pos.x - start.x;
      const dz = t.pos.z - start.z;
      const along = dx * f.x + dz * f.z;
      const side = dx * r.x + dz * r.z - D.bodyOffset;
      if (denseDepth(ctx, t.pos) >= DENSE_FULL_DEPTH) continue; // (his lane never enters growth; one who is deep in it is safe)
      if (Math.abs(side) > D.halfWidth + tr || along < -tr || along > went + D.lead + tr) continue;
      if (tb.max.y < this.pos.y + 0.2 || tb.min.y > this.pos.y + H || !this.contact(ctx, t)) continue;
      hitSomeone = true;
      const k = D.knockback;
      const hit = deliverHit(ctx, t, { ...makeHit(this, t, { kind: 'enemyRush', damage: ROW.drawDamage, heavy: true, knockback: 0 }), knockback: { x: r.x * k * 0.7 + f.x * k * 0.7, y: k * 0.3, z: r.z * k * 0.7 + f.z * k * 0.7 } });
      if (hit.applied && t === ctx.player) this.struck = true;
    }
    if (!this.swiped && (hitSomeone || this.laneLen - this.laneLeft + D.lead >= this.lanePass)) {
      this.swiped = true;
      ctx.events.emit('swipe', { ownerId: this.id, pos: { ...b }, dir: { ...r }, planeNormal: swipePlaneNormal(r, 10), radius: D.bodyOffset + D.halfWidth, arc: deg(150), comboIndex: 0, air: false });
    }
    if (this.dead || this.action !== 'lunge') return;
    if (went < step * 0.5 || this.laneLeft <= 1e-6) this.endStrike(ctx, 'spent', this.struck ? D.recoverHit : D.recover); // spent, or something new in the way
  }

  // ---------------------------------------------------------------- CUT and the step back
  private stepIn(ctx: SimContext, at: Vec3): void {
    const d = distXZ(this.pos, at);
    if (this.stepLeft <= 0 || d <= W.cut.stand) return;
    const v = Math.min(W.cut.stepSpeed, (d - W.cut.stand) / ctx.dt);
    this.wish = { x: ((at.x - this.pos.x) / d) * v, z: ((at.z - this.pos.z) / d) * v };
    this.stepLeft -= v * ctx.dt;
  }
  private wedge(): Wedge {
    const yaw = this.action === 'cut' ? this.attackYaw : this.yaw;
    return { ...facingWedge({ x: this.pos.x, y: this.pos.y + CHEST, z: this.pos.z }, yaw, W.cut.range, W.cut.arcDeg, 0), yMin: this.pos.y - 0.2, yMax: this.pos.y + H };
  }
  private swing(ctx: SimContext, first: boolean): void {
    const w = this.wedge();
    if (first) ctx.events.emit('swipe', { ownerId: this.id, pos: { ...w.center }, dir: { ...w.dir }, planeNormal: swipePlaneNormal(w.dir, 25), radius: w.radius, arc: w.arc, comboIndex: 0, air: false });
    for (const t of targetsInWedge(ctx, w, hostileTo(this.faction))) if (this.contact(ctx, t)) {
        const hit = deliverHit(ctx, t, makeHit(this, t, { kind: 'enemySlash', damage: W.cut.damage, knockback: W.cut.knockback }));
        if (hit.applied && t === ctx.player) this.struck = true;
      }
  }
  /** THE LEAP BACK, along ground checked as the slash's lane is (planLane), to `leap.toGap` m from the player. */
  private startLeap(ctx: SimContext, at: Vec3 | null): boolean {
    const L = W.leap;
    if (!at || this.stepped || !this.grounded || this.aware !== 'alert') return false;
    const d = distXZ(this.pos, at);
    if (d > L.within) return false;
    const away = yawToward(at, this.pos);
    // straight back, or the clearest way within 60° of it
    let best = { yaw: away, run: 0 };
    for (const o of [0, 30, -30, 60, -60]) {
      const yaw = wrapAngle(away + deg(o));
      const run = this.planLane(ctx, yaw, clamp(L.toGap - d, L.minDist, L.maxDist), AI.laneDrop);
      if (run > best.run + 0.3) best = { yaw, run };
    }
    if (best.run < L.minDist) return false; // boxed in: he simply guards
    this.stepped = true;
    if (this.noAnswer <= 0) this.decideIn = L.thenMin + this.rng.next() * (L.thenMax - L.thenMin);
    this.leapOff(ctx, at, best.yaw, best.run);
    return true;
  }
  private leapOff(ctx: SimContext, at: Vec3, yaw: number, run: number): void {
    this.stepYaw = yaw;
    this.stepRun = run;
    this.laneFrom = { ...this.pos };
    this.yaw = this.wantYaw = yawToward(this.pos, at);
    this.setAction('leap', W.leap.time);
    ctx.events.emit('jump', { id: this.id, pos: { ...this.pos }, kind: 'ground' });
  }
  private runLeap(ctx: SimContext, at: Vec3 | null, done: boolean): void {
    const f = forwardFromYaw(this.stepYaw);
    const from = this.laneFrom!;
    const t = clamp(this.actionT / this.actionLen, 0, 1);
    const x = from.x + f.x * this.stepRun * t;
    const z = from.z + f.z * this.stepRun * t;
    const floor = ctx.physics.groundHeight(x, z, this.pos.y + MOVE.stepHeight + 0.05).y;
    const y = floor + W.leap.height * 4 * t * (1 - t);
    // (something new in the way, a gate say, or the edge of his ground: he drops where he is)
    const over = this.offGround(ctx, { x, y, z }) && !this.offGround(ctx, this.pos);
    const free = !over && ctx.physics.isFree(bodyBox({ pos: { x, y: y + 0.05, z }, radius: R * 0.95, height: H - 0.1 }));
    const prev = { ...this.pos };
    if (free) this.pos = { x, y, z };
    this.vel = { x: (this.pos.x - prev.x) / ctx.dt, y: (this.pos.y - prev.y) / ctx.dt, z: (this.pos.z - prev.z) / ctx.dt };
    this.grounded = false;
    if (at) this.yaw = this.wantYaw = yawToward(this.pos, at);
    if (!done && free) return;
    // (#470 gate B) the ground was judged at the take-off: a slideTop cap that came under him since is no landing. Not
    // grounded, no `land`: he falls from here and the shared exit (integrate) takes him off it
    this.grounded = free && !arriveOnCap(ctx.physics, x, floor, z, R, H);
    this.vel = { x: 0, y: 0, z: 0 };
    this.laneFrom = null;
    this.setAction('none', 0);
    if (this.grounded) ctx.events.emit('land', { id: this.id, pos: { ...this.pos }, impact: 7 });
  }
  /** Braced and struck by a breaker: pushed back a step on his feet, guard up. */
  private skid(ctx: SimContext, from: Vec3): void {
    const S = W.guard.skid;
    const yaw = yawToward(from, this.pos);
    this.stepYaw = yaw;
    this.stepRun = this.planLane(ctx, yaw, S.dist, AI.laneDrop);
    this.setAction('skid', S.time);
  }
  private runSkid(at: Vec3 | null): void {
    const f = forwardFromYaw(this.stepYaw);
    const v = this.stepRun / this.actionLen;
    this.vel.x = this.wish.x = f.x * v;
    this.vel.z = this.wish.z = f.z * v;
    if (at) this.wantYaw = yawToward(this.pos, at);
  }

  // ---------------------------------------------------------------- on foot
  private tooDeep(ctx: SimContext, x: number, z: number, y: number, w = ctx.physics.waterAt(x, z)): boolean {
    return !!w && w.surfaceY - Math.max(y, w.surfaceY - w.depth) > AI.wade;
  }
  private supported(ctx: SimContext, from: Vec3, x: number, z: number, maxDrop: number): boolean {
    if (!supportedAt(ctx.physics, from, x, z, R, H, maxDrop)) return false;
    return !this.tooDeep(ctx, x, z, ctx.physics.groundHeight(x, z, from.y + MOVE.stepHeight + 0.05).y);
  }
  /** Walk to `goal` (height counts): straight, or by a planned route when he is stuck or cannot see it. */
  private go(ctx: SimContext, goal: Vec3, speed: number, arrive: number): SteerResult {
    const d = distXZ(this.pos, goal);
    if (d <= arrive && Math.abs(goal.y - this.pos.y) <= 1.2) {
      this.prog = null;
      return 'arrived';
    }
    const v = walkerSpeed(ctx, this.pos, speed * this.variance.speed); // (dense growth slows him as it slows the player)
    if (hazardFor(ctx.physics, this.pos, R, H) && d > 1e-3) {
      // knocked into a hazard: the steerer refuses every way, so straight out
      this.wish = { x: ((goal.x - this.pos.x) / d) * v, z: ((goal.z - this.pos.z) / d) * v };
      this.wantYaw = yawToward(this.pos, goal);
      return 'moving';
    }
    const far = dist3(this.pos, goal);
    if (!this.prog || dist3(this.prog.goal, goal) > 3 || far < this.prog.best - AI.progress) this.prog = { goal: { ...goal }, best: far, t: ctx.time };
    if (ctx.time - this.prog.t >= AI.stuckAfter) this.routeUntil = ctx.time + AI.routeFor;
    const eye = (q: Vec3) => ({ x: q.x, y: q.y + 0.6, z: q.z });
    let wp = goal;
    if (this.routeUntil > ctx.time || (d > 4 && !ctx.physics.lineOfSight(eye(this.pos), eye(goal))) || (this.inActs(ctx) && (goal.y - this.pos.y > JUMP_CLEARANCE || this.pos.y - goal.y > AI.sameLevel))) wp = this.routeTo(ctx, goal) ?? goal;
    const walls = this.refused && this.refused.until > ctx.time ? [...this.walls, { normal: { x: this.refused.nx, y: 0, z: this.refused.nz }, solid: null }] : this.walls;
    this.steer.observeWalls(walls);
    const r = this.steer.seek(ctx.physics, { pos: this.pos, vel: this.vel, grounded: this.grounded }, wp, v, wp === goal ? arrive : 0.3, ctx.dt);
    this.wish = { x: this.steer.wish.x, z: this.steer.wish.z };
    this.jumpWish = this.steer.jump;
    if (this.inActs(ctx) && wp !== goal && this.plan?.whole) this.jumpWish = false;
    // the edge of his ground: he stops at it, whatever he is after
    const w = Math.hypot(this.wish.x, this.wish.z);
    if (w > 0.1) {
      const q = (m: number) => ({ x: this.pos.x + (this.wish.x / w) * m, y: this.pos.y, z: this.pos.z + (this.wish.z / w) * m });
      // (his post may lie right on it: on the way home he looks no farther than home)
      const look = goal === this.post ? Math.min(0.5 + w * 0.12, d) : 0.5 + w * 0.12;
      // (beyond the strip the first metres of his way back lie beyond it too: nothing stops him there as long as he comes nearer)
      const back = () => this.outOfArena(ctx) && distXZ(q(0.5), goal) < distXZ(this.pos, goal);
      if (this.offGround(ctx, q(look)) && (!this.offGround(ctx, this.pos) || (!this.held && !back() && distXZ(q(0.5), this.post) > distXZ(this.pos, this.post)))) {
        this.wish = { x: 0, z: 0 };
        this.jumpWish = false;
      }
    }
    if (Math.hypot(this.wish.x, this.wish.z) > 0.1) this.wantYaw = Math.atan2(this.wish.x, this.wish.z);
    return wp !== goal && r === 'arrived' ? 'moving' : r;
  }
  private leapHost(): WandererLeapHost {
    const self = this;
    return {
      id: this.id,
      get pos() { return self.pos; },
      set pos(v) { self.pos = v; },
      get vel() { return self.vel; },
      set vel(v) { self.vel = v; },
      get grounded() { return self.grounded; },
      set grounded(v) { self.grounded = v; },
      get wantYaw() { return self.wantYaw; },
      set wantYaw(v) { self.wantYaw = v; },
      held: this.held,
      offGround: (c, q) => this.offGround(c, q),
      walkTo: (c, wp, speed, arrive, _stair) => {
        const r = this.go(c, wp, speed, arrive);
        this.jumpWish = false;
        if (r === 'blocked' || this.steer.following) {
          this.wish = stairWish(this.pos, wp, speed, this.steer.closed);
          this.wantYaw = yawToward(this.pos, wp);
        }
        return r;
      },
      onLanded: (c, shut) => {
        this.quietTo = Math.max(this.quietTo, c.time + WANDERER_LEAP.postAttackHold);
        this.fresh = !!c.player && Math.abs(this.pos.y - c.player.pos.y) <= WANDERER_LEAP.levelTol;
        this.steer.resetEpisode();
        this.plan = null;
        if (shut) this.grounded = false;
      },
      onLeapCancel: () => {
        this.steer.resetEpisode();
      },
    };
  }
  private routeTo(ctx: SimContext, goal: Vec3): Vec3 | null {
    this.planner ??= new GroundPlanner(ctx.physics, R, H, AI.maxDrop, AI.wade);
    const gen = this.planner.sync();
    if (gen !== this.planGen) {
      this.planGen = gen;
      this.plan = null;
    }
    const p = this.plan;
    const keepLinks = !!p?.byLinks && !!p.path?.length && dist3(p.goal, goal) <= 3 && ctx.time - p.at < 8;
    if (!keepLinks && (!p || ctx.time - p.at >= (p.path ? 1 : 2) || dist3(p.goal, goal) > 3)) {
      // (to a floor at the goal's own height: the ground beside a block is no way onto it)
      const floor = { x: goal.x, y: ctx.physics.groundHeight(goal.x, goal.z, goal.y + 0.3).y, z: goal.z };
      const r = this.planner.path(this.pos, floor, AI.sameLevel, ctx.time);
      if (r !== PENDING) {
        // (in acts, on a deck over the goal: the 2D planner sees only the lower floor and returns a path starting below his feet)
        const over = this.inActs(ctx) && this.pos.y - floor.y > AI.sameLevel && Array.isArray(r) && (r.length === 1 || Math.abs(r[0].y - this.pos.y) > AI.sameLevel);
        this.plan = { goal: { ...goal }, path: isPartial(r) ? (r.partial.length ? r.partial : null) : r, at: ctx.time, whole: !!r && !isPartial(r) && !over };
        if (!this.plan.whole && this.inActs(ctx)) this.walkLinks(ctx, goal, floor);
      }
    }
    const path = this.plan?.path;
    if (!path?.length) return null;
    while (path.length > 1 && distXZ(this.pos, path[0]) < 0.8) path.shift();
    let k = 0;
    for (let acc = distXZ(this.pos, path[0]); k < path.length - 1 && (acc += distXZ(path[k], path[k + 1])) <= 3; k++);
    // (in acts: up or down a ramp from point to point. The look below goes over its foot, or through under the deck)
    if (k > 0 && this.inActs(ctx)) for (let j = 1; j <= k; j++) if (Math.abs(path[j].y - this.pos.y) > RAMP_RISE) k = j - 1;
    for (; k > 0; k--) if (path[k].y >= this.pos.y - AI.maxDrop && ctx.physics.lineOfSight({ x: this.pos.x, y: this.pos.y + 0.5, z: this.pos.z }, { x: path[k].x, y: path[k].y + 0.5, z: path[k].z })) break;
    return path[k];
  }
  /** A WAY ON FOOT THE PLANNER HAS NOT FOUND (a battle in acts: up onto the winter bridge): the reds' graph from the solid he stands on to the
   *  one under `floor`, taken only if every link of it is walked and ends in his arena. To or from bare ground there is none: the graph has no walk link
   *  on or off the terrain. */
  private walkLinks(ctx: SimContext, goal: Vec3, floor: Vec3): void {
    if (ctx.time - this.walkLinkAt < 1) return;
    const nav = navFor(ctx.physics);
    // (never disturb a red ninja's resumable route search in progress; defer without burning the 1 s cooldown)
    if (nav.pendingAsker(ctx.time) !== -1) return;
    this.walkLinkAt = ctx.time;
    const from = supportAt(ctx.physics, this.pos.x, this.pos.z, this.pos.y + 0.5).id;
    const to = supportAt(ctx.physics, floor.x, floor.z, floor.y + 0.5).id;
    if (from === null || to === null || from === to) return;
    if (!inArena(ctx.physics, this, floor.x, floor.z, floor.y)) return;
    // (down from a deck the reds' shortest way is a drop over its edge: ask once for the way on foot alone)
    const links = nav.route(this.pos, from, floor, to, [], this.pos.y - floor.y > AI.sameLevel ? notWalked(nav) : undefined);
    if (!links?.length || !links.every((l) => l.kind === 'walk' && inArena(ctx.physics, this, l.end.x, l.end.z, l.end.y))) return;
    const path: Vec3[] = [];
    for (const l of links) path.push({ ...l.start }, { ...l.end });
    // (if the last link lands on ground and the goal is still behind the deck, step clear to one side of the foot so GroundPlanner doesn't walk back onto the ramp)
    const tail = links[links.length - 1].end;
    if (distXZ(tail, floor) <= 2 || ctx.physics.lineOfSight({ x: tail.x, y: tail.y + 0.6, z: tail.z }, { x: floor.x, y: floor.y + 0.6, z: floor.z })) path.push({ ...floor });
    else {
      const dx = floor.x - tail.x, dz = floor.z - tail.z, m = Math.hypot(dx, dz) || 1;
      for (const s of [1, -1]) {
        const sx = tail.x + (-dz / m) * 3.5 * s, sz = tail.z + (dx / m) * 3.5 * s;
        const sy = ctx.physics.groundHeight(sx, sz, tail.y + 1).y;
        if (inArena(ctx.physics, this, sx, sz, sy) && Math.abs(sy - tail.y) <= AI.maxDrop) { path.push({ x: sx, y: sy, z: sz }); break; }
      }
    }
    this.plan = { goal: { ...goal }, path, at: ctx.time, whole: true, byLinks: true };
    WandererActor.navFallbacks++;
  }

  /** The edges no way off a top may cross: the battle's and his arena's, the two `integrate` holds him at (else he would stay up there at the strip's end). */
  private shut(ctx: SimContext): Steering['closed'] {
    const closed = this.steer.closed;
    return closed && ((from, x, z) => closed(from, x, z) || (!inArena(ctx.physics, this, x, z, from.y) && inArena(ctx.physics, this, from.x, from.z, from.y)));
  }
  private integrate(ctx: SimContext): void {
    const dt = ctx.dt;
    const stepping = this.action === 'cutTell' || this.action === 'skid' || this.action === 'brake';
    const rooted = this.dead || this.flourish > 0 || (this.action !== 'none' && !stepping);
    if (this.pushing) {
      const sp = Math.hypot(this.vel.x, this.vel.z);
      const ns = Math.max(0, sp - AI.pushFriction * dt);
      if (sp > 1e-6) {
        this.vel.x *= ns / sp;
        this.vel.z *= ns / sp;
      }
      if (ns <= 0.5) this.pushing = false;
    } else if (!this.topExit) {
      const wx = rooted ? 0 : this.wish.x;
      const wz = rooted ? 0 : this.wish.z;
      const rate = (this.grounded ? NINJA.accel * (stepping ? 2 : 1) : NINJA.accel * 0.4) * dt;
      const dx = wx - this.vel.x;
      const dz = wz - this.vel.z;
      const l = Math.hypot(dx, dz);
      const k = l <= rate ? 1 : rate / l;
      this.vel.x = k === 1 ? wx : this.vel.x + dx * k;
      this.vel.z = k === 1 ? wz : this.vel.z + dz * k;
      if (!rooted && this.jumpWish && this.grounded && this.vel.y <= 0) this.vel.y = NINJA.jumpSpeed;
    }
    const drop = this.pushing ? AI.pushDrop : this.action === 'skid' ? AI.laneDrop : AI.maxDrop;
    if (!this.dead && !this.topExit) {
      const stood = { ...this.pos };
      applySeparation(ctx, this, { pos: this.pos, vel: this.vel, radius: R, height: H }, this.grounded);
      // (nor does a body that leans on him push him off his ground)
      if (this.offGround(ctx, this.pos) && !this.offGround(ctx, stood)) {
        this.pos.x = stood.x;
        this.pos.y = stood.y;
        this.pos.z = stood.z;
      }
    }
    // never a step off a deeper drop or into deep water (one already there is never held)
    if (!this.topExit && (this.vel.x !== 0 || this.vel.z !== 0) && !this.supported(ctx, this.pos, this.pos.x + this.vel.x * dt, this.pos.z + this.vel.z * dt, drop) && this.supported(ctx, this.pos, this.pos.x, this.pos.z, drop)) {
      const l = Math.hypot(this.vel.x, this.vel.z);
      this.refused = { nx: -this.vel.x / l, nz: -this.vel.z / l, until: ctx.time + 0.5 };
      this.vel.x = this.vel.z = 0;
      this.pushing = false;
    }
    const turns = this.action === 'none' || this.action === 'block' || (this.action === 'cutTell' && !this.committed()) || this.action === 'skid' || this.action === 'throwTell' || (this.action === 'drawTell' && !this.locked);
    if (!this.dead && turns) {
      const p = ctx.player;
      const near = this.aware === 'alert' && !!p && distXZ(p.pos, this.pos) < W.guard.near;
      const rate = this.action === 'cutTell' ? 3 : this.action === 'brake' ? 16 : this.fury ? W.fury.turnRate : this.respect.state() === 'away' ? W.turnRate : near && !this.keeps ? W.guard.turnRate : W.turnRate;
      this.yaw = wrapAngle(this.yaw + clamp(angleDiff(this.yaw, this.wantYaw), -rate * dt, rate * dt));
    }
    this.vel.y = applyGravity(this.vel.y, dt);
    const before = { ...this.pos };
    // THE EDGE OF HIS GROUND holds whatever moves him, a blow included: no step over it
    const inside = !this.dead && !this.offGround(ctx, this.pos);
    if (inside) {
      const k = dt * 1.5;
      if (this.offGround(ctx, { x: this.pos.x + this.vel.x * k, y: this.pos.y, z: this.pos.z + this.vel.z * k })) {
        if (!this.offGround(ctx, { x: this.pos.x + this.vel.x * k, y: this.pos.y, z: this.pos.z })) this.vel.z = 0;
        else if (!this.offGround(ctx, { x: this.pos.x, y: this.pos.y, z: this.pos.z + this.vel.z * k })) this.vel.x = 0;
        else this.vel.x = this.vel.z = 0;
      }
    }
    const body: Body = { pos: this.pos, vel: this.vel, radius: R, height: H };
    const opts = { wasGrounded: this.grounded, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown };
    const vy = this.vel.y;
    let c = ctx.physics.moveAndCollide(body, dt, opts);
    // where the collision LEFT him counts too: a wall can slide him over a hazard, or off his ground (it moves him along x, then z)
    const slidOff = inside && this.offGround(ctx, this.pos);
    if (slidOff || (!this.dead && !this.topExit && hazardFor(ctx.physics, this.pos, R, H) && !hazardFor(ctx.physics, before, R, H))) {
      this.pos.x = before.x;
      this.pos.y = before.y;
      this.pos.z = before.z;
      this.vel = body.vel = { x: 0, y: vy, z: 0 };
      this.pushing = false;
      c = ctx.physics.moveAndCollide(body, dt, opts);
    }
    if ((c.capStop || (c.grounded && isUnstandableTop(c.groundSolid))) && offTrunkTop(c, body, ctx, { yaw: this.yaw, home: this.post, shut: this.shut(ctx) })) this.topExit = true;
    else if (c.grounded) this.topExit = false;
    this.grounded = c.grounded;
    this.walls = c.walls;
    const sp = Math.hypot(this.vel.x, this.vel.z);
    if (!this.dead && this.grounded && sp > 1 && (this.footT -= dt) <= 0) {
      this.footT = AI.footstep * (sp > 5 ? 0.8 : 1.3);
      ctx.events.emit('footstep', { id: this.id, pos: { ...this.pos }, run: sp > 5, surface: c.groundSolid ? c.groundSolid.material : 'terrain' });
    }
  }

  // ---------------------------------------------------------------- view
  private currentAnim(): AnimState {
    if (this.dead) return this.finishedHold > 0 ? 'finished' : this.assassinated ? 'assassinated' : 'dead';
    if (this.entrance) return this.entrance.t >= this.entrance.walkDur - 1e-9 ? 'alerted' : Math.hypot(this.vel.x, this.vel.z) > 0.3 ? 'walk' : 'idle';
    const a: WandererAction = this.shielded() ? 'none' : this.action;
    switch (a) {
      case 'drawTell':
      case 'cutTell':
      case 'throwTell':
        return 'windup';
      case 'lunge':
        return 'rush';
      case 'spent':
        return 'recover';
      case 'cut':
      case 'cutRecover':
        return 'attack';
      case 'throwRelease':
        return 'throw';
      case 'block':
        return 'recoil';
      case 'down':
        return 'knockdown';
      case 'hurt':
      case 'stagger':
      case 'getUp':
        return a;
      case 'leap':
        return 'jump';
      case 'none':
      case 'skid':
      case 'brake':
        break;
    }
    const lAnim = this.leaper?.anim();
    if (lAnim) return lAnim;
    if (this.flourish > 0) return 'alerted';
    if (!this.grounded && !this.hop) return this.vel.y > 0 ? 'jump' : 'fall';
    const sp = Math.hypot(this.vel.x, this.vel.z);
    if (this.action === 'brake') return 'skid';
    if (this.chase && sp > W.chaseSpeed + 0.5) return 'sprint';
    if (sp > 4.6 && this.action !== 'skid') return 'run';
    if (sp > 0.3) return 'walk';
    return this.aware === 'suspicious' || this.aware === 'searching' ? 'suspicious' : 'idle';
  }
  private refreshAnim(): void {
    const a = this.currentAnim();
    if (a === this.anim) return;
    this.anim = a;
    this.animTime = 0;
    this.animStep = this.now;
  }
  /** The clip's clock counts every sim step once, asleep or awake. */
  private tickAnim(time: number, dt: number): void {
    if (this.animStep === time) return;
    this.animStep = time;
    this.animTime += dt;
  }
  view(): CharacterView {
    const tell = this.telling();
    const e = this.entrance;
    const t01 = this.action !== 'none' && this.actionLen > 0 ? clamp(this.actionT / this.actionLen, 0, 1) : 0;
    const phase = tell ? 'startup' : this.striking() ? 'active' : !this.shielded() && (this.action === 'spent' || this.action === 'cutRecover') ? 'recovery' : null;
    const drill = this.drills && this.anim === 'idle' && this.aware === 'unaware' && !this.patrol && this.action === 'none'
      && (this.grounded || !this.placed) && distXZ(this.pos, this.post) <= 0.4 && Math.abs(this.pos.y - this.post.y) <= 1.2
      && Math.abs(angleDiff(this.yaw, this.postYaw)) < 0.08;
    return {
      id: this.id,
      kind: 'ninja',
      ninjaClass: 'wanderer',
      gardenLeader: this.gardenLeader,
      pos: { ...this.pos },
      vel: { ...this.vel },
      yaw: this.yaw,
      anim: drill ? 'drill' : this.anim,
      animTime: drill ? this.drillTime : this.animTime,
      animProgress: this.dead ? clamp(this.deadTime / NINJA.corpseTime, 0, 1) : e ? clamp((e.t - e.walkDur) / (e.totalDur - e.walkDur), 0, 1) : this.flourish > 0 && this.action === 'none' ? 1 - this.flourish / AI.alertFlourish : t01,
      comboIndex: 0,
      charge: 0,
      grounded: this.grounded,
      wallNormal: null,
      climbDir: null,
      height: this.bodyHeight(),
      radius: R,
      hp: this.health.hp,
      maxHp: this.health.max,
      invulnerable: false,
      hitFlash: this.health.flash01,
      awareness: this.aware,
      hidden: false,
      aim: this.action === 'throwTell' || this.action === 'throwRelease' ? this.aim : null,
      targetId: this.aware === 'alert' && !this.dead ? this.playerId : null,
      guard: this.guard(),
      guardArcDeg: W.guard.arcDeg,
      // BRACED is its own stance: 'planted' (a breaker will not stagger him), 'guard' otherwise
      ...(this.guard() === 'deflect' || this.braced > 0 ? { stance: this.braced > 0 ? ('planted' as const) : ('guard' as const) } : {}),
      finishable: this.finishable(),
      wounded: this.alive() && this.health.hp <= this.health.max * W.finishHpFrac,
      ...(this.broken && this.action === 'stagger' ? { guardBroken: true } : {}),
      ...(this.left ? { presence: 0 } : {}),
      ...(this.action === 'leap' ? { footwork: 'hop' as const, footworkT: t01 } : this.action === 'skid' ? { footwork: 'backstep' as const, footworkT: t01 } : this.hop ? { footwork: 'hop' as const, footworkT: clamp(this.hop.t / ((2 * W.foot.hop.up) / MOVE.gravity), 0, 1) } : {}),
      ...(tell ? { telegraph: this.action === 'drawTell' ? ('rush' as const) : this.action === 'cutTell' ? ('slash' as const) : ('throw' as const), ...(this.committed() ? { telegraphCommitted: true } : {}), ...(this.action === 'drawTell' ? { commitAt: W.draw.lockAt / W.draw.tell } : this.action === 'cutTell' ? { commitAt: W.commitFrac } : {}) } : {}),
      ...(this.signHidden ? { signHidden: true } : {}),
      ...(this.parryT > 0 && this.guard() === 'deflect' ? { parry: { ...this.parried } } : {}),
      ...(phase ? { attackPhase: phase } : {}),
    };
  }

  // ---------------------------------------------------------------- POC / tests
  debug(): WandererDebug {
    let lane: WandererDebug['lane'] = null;
    if (this.action === 'drawTell' || this.action === 'lunge') {
      const yaw = this.locked ? this.attackYaw : this.yaw;
      const f = forwardFromYaw(yaw);
      const r = rightFromYaw(yaw);
      const o = this.locked && this.laneFrom ? this.laneFrom : this.pos;
      const len = (this.locked ? this.laneLen : W.draw.minRange) + W.draw.lead;
      const from = { x: o.x + r.x * W.draw.bodyOffset, y: o.y, z: o.z + r.z * W.draw.bodyOffset };
      lane = { from, to: { x: from.x + f.x * len, y: o.y, z: from.z + f.z * len }, halfWidth: W.draw.halfWidth, locked: this.locked };
    }
    return {
      awareness: this.aware,
      action: this.action,
      guard: this.guard(),
      waiting: this.waiting,
      leavingFor: this.leavingFor,
      lane,
      wedge: this.action === 'cutTell' || this.action === 'cut' ? this.wedge() : null,
      post: { ...this.post },
    };
  }
}

export const isWanderer = (a: Actor): a is WandererActor => a instanceof WandererActor;
