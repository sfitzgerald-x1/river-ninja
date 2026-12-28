// THE BERSERKER (ninja class 'berserker'): a lean brute with two cleavers who teaches the Bandit King's close questions
// in a smaller form, with the King's own tell kinds —
//   RUSH   'rush' tell → a run along a LOCKED heading (into a tall wall: a stun, damage × stunDamageMul) → recovery
//   CHOP   'slam' tell → a leap at where the player stood at take-off (dropStart + an announced groundTell) → recovery
//   COMBO  'slash' tell → two cleaver swings, the second after a short re-tell → recovery
// He overcommits: a light hit never stops a started attack, a heavy one only in the first commitFrac of its tell, and
// EVERY attack ends in an opening nothing cuts short.
// HIS ROUND: he opens with a rush when he has the distance, never makes the same move twice running, and after two attacks
// in the player's face SPRINGS BACK (no strike) to rush again — to the side that puts a trunk or wall behind the player.
// A BARRED COURT that names his group (Level.barredGates) is never left: its gate counts only who stands in it.
// THE PAIR: one attack at a time (mayOpen): the other waits at pair.ringMin–ringMax, out of the arc behind the player.
// With any squad he takes a melee token, the squad's slash spacing and its contact gate, like everyone.
// GROUND: he may always step off what he could jump onto (AI.maxDrop > the steerer's jump), "in reach" counts height, and
// where walking fails he LEAPS DOWN ('hop': no strike) or follows a planned route: no block keeps him.
// IN A BATTLE (Level.battles names his group: `squad.turn`) the shared turn and its places near the player decide in the pair's stead, he
// never leaves the battle's ground, and he begins no rush that its edge or deep water would cut short, nor any from out of the player's view
// (after a spring back that lands out of it he does not stand and wait to be seen: he comes on for another attack).
// THE EDGE AND A WARNING GIVEN (the header of shared/battle.ts, "already warned of still lands"): sight, hearing, pursuit and every NEW warning,
// a combo's next one too, stop at the edge of unwon ground. A warning already given commits its ONE strike: he aims at where he last had the
// player on his own side, never leaves it, and hits across the edge only as far as he reaches from there. THE ONE INTENDED EXCEPTION to an
// ordinary fight, and it holds as well for an ordinary outsider beside somebody else's unwon ground. The player's own hit is turned out there.
// THE PLAYER'S BERSERK (shared/berserkRespect.ts; `giveGround`): while it runs he opens no warning. WARY he backs off and circles, slower than
// the player; once it has cost him more than half his health he is AWAY: he leaps off and keeps his distance. Always on his own ground, his face to
// the player, in the player's view where he can; cornered he stands and takes it. It draws no dice, and off the rule's list nothing differs.
// HIS ENTRANCE (`enter` / `skipEnter`; a battle's runner calls them): a poise, his chop's leap without the blow, a landing beside whoever stands there.
// Until it is over he deals nothing, takes nothing, warns of nothing and has no turn. Never entered, he fights exactly as without it.
// A PLAYER OVERHEAD (`wayTo` / `followWay`): higher than he leaps, or lower than he leaps down, he asks for a way ON FOOT (shared/wayOnFoot.ts over
// a two-floor planner) and takes the stair; he hides (`takeCover`) only where there is none on his own ground. With the player within his leap
// and no climb begun none of it runs. ONE WHO HANGS OVERHEAD: the combo goes for him up to COMBO_HIGH, where its blow still reaches; higher, with
// no chop that lands at him, the way leads to the top he hangs from (`climbGoal`), and without one he hides as from any other he cannot reach.
// THE OPEN ACT'S ARENA (shared/battle.ts `inArena`): arrived in a battle of acts he chooses no place beyond the open act's ground and its strip, opens no
// warning from out there and walks straight back in (`returnToArena`). A RUSH that would carry him over the line is no refused one: its lane ends at the line.
// One question per place and per attack begun, never one per 0.1 m of ground; `stats.arenaCuts` counts what it changed (0: nothing).
// A GOAL FAR OFF (`farMode`: from FAR_ENTER m until FAR_LEAVE m) has a planner of its own, on the gentle budget, and he hides from nobody he still looks for a way to.
// Nearer than that nothing of it runs. In an act of his own that `roams` he is held by the battle's ground alone, not by a barred court.
// Not supported (nothing asks for it): EnemySpawn.ambush, Squad 'hold' dormancy, climbing, throwing.
import type { Actor, AnimState, Awareness, Battle, CharacterView, EnemySpawn, HitInfo, Level, SimContext, Solid } from '../../core/contract';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { angleDiff, boxContains, boxesOverlap, clamp, dist3, distXZ, forwardFromYaw, rightFromYaw, Rng, wrapAngle } from '../../core/math';
import { bodyBox, type Body, type WallContact } from '../../core/physics';
import { squadFor, Steering, type Squad, type SteerResult } from '../enemies';
import { drillOrder } from '../enemies/drillYard';
import { keepOnSide } from '../enemies/edge';
import { groundTopY } from '../enemies/steer';
import { admitId, BoundsMemo, clearContact, contactAllowed, GONE_BOX, hazardFor, isProduction, noteContact, purgeStale, releaseId, SlashEchoes, standable, supportedAt } from '../bandit/common';
import { gentlePlanner, GRID, GroundPlanner, isPartial, PENDING } from '../bandit/groundPath';
import { shotBookFor } from '../archer/shots';
import { isAmbushHit } from '../heavy/ambush';
import { BERSERK_RESPECT, BerserkRespect, inBerserk, type Respect } from '../shared/berserkRespect';
import { battleOf, closedGround, edgeBetween, inArena, nearestInArena, onGround, standsBy, wrongSide } from '../shared/battle';
import { armourMul, deliverHit, Health, isThrownHit, makeHit, NO_HIT, scaledHp, type HitResultEx, type MechanicsHitInfo } from '../shared/damage';
import { classVariance, hasCorpse, isEnemyActor, type AlertReason, type EnemyActor } from '../shared/enemy';
import { facingWedge, HitOnce, hostileTo, swipePlaneNormal, targetsInCapsule, targetsInRing, targetsInWedge, type Wedge } from '../shared/hitbox';
import { denseDepth } from '../shared/growth';
import { applyGravity, arriveOnCap, isUnstandableTop, offTrunkTop, placeOnGround } from '../shared/kinematics';
import { BACKSTAB_DAMAGE, canSee, detectionRate, inPlayerView, isBackstabHit, isPhased, stealthOf, walkerSpeed, type PlayerCamera, type Sighting } from '../shared/perception';
import { bodyNearby, memberAtRest } from '../shared/rest';
import { applySeparation } from '../shared/separation';
import { inShrineQuiet, type ShrineQuiet } from '../shared/shrineQuiet';
import { yawToward } from '../shared/targeting';
import { TURN } from '../shared/turn';
import { AMBUSH, ARCHER, ENEMY_WADE_DEPTH, KNOCKDOWN, MOVE, NINJA, REWARD } from '../shared/tuning';
import { isFarThrow, UnseenThrow } from '../shared/unseenThrow';
import { nearestDry, tooDeep as waterTooDeep } from '../shared/water';
import { newWayAsker, wayOnFoot, type WayPlanner } from '../shared/wayOnFoot';
import { LastLook } from '../shared/lastLook';
import { BERSERKER as B, BERSERKER_AI as AI } from './tuning';

const R = B.radius;
const H = B.height;
const CHEST = 1.25;
/** m over his own feet up to which the combo goes for a player: the blow reaches feet at H (`wedge`), less a margin (and a hair for rounding). */
const COMBO_HIGH = H - AI.comboMargin + 1e-6;
const deg = (d: number) => (d * Math.PI) / 180;
/** m to his goal, seen from above: beyond the first the far planner takes over, and within the second the near one again, once no far way is left to walk. */
const FAR_ENTER = 40;
const FAR_LEAVE = 32;
/** s without headway on a planned way, pressed against a wall, before the leg he jams on is shut (`shunLeg`): before he hides (cover.after); and s it stays shut. */
const SHUN_AFTER = 2.5;
const SHUN_FOR = 30;
/** Is `id` one of this act's own people, whatever his part in it? */
const actNames = (a: NonNullable<Battle['acts']>[number], id: number): boolean =>
  a.keeper === id || a.second === id || a.caster === id || !!a.mains?.includes(id) || !!a.company?.includes(id) || !!a.later?.some((l) => l.ids.includes(id)) || !!a.refill?.ids.includes(id) || !!a.tides?.of.some((t) => t.includes(id));
/** s without news of the player after which an alert one starts to search. */
const LOSE_AFTER = NINJA.trackGrace + NINJA.loseSightTime;
/** The chop's published reach: every feet position the strike can hit (the King's CHOP_REACH rule). */
export const BERSERKER_CHOP_REACH = B.chop.radius + BODY_SIZE.player.radius * Math.SQRT2;

export type BerserkerAttack = 'rush' | 'chop' | 'combo';
export type BerserkerAction = 'none' | 'tell' | 'rush' | 'leap' | 'swing' | 'retell' | 'recover' | 'stun' | 'hop' | 'hurt' | 'stagger' | 'down' | 'getUp' | 'land' | 'standUp';

export interface BerserkerDebug {
  awareness: Awareness;
  action: BerserkerAction;
  attack: BerserkerAttack | null;
  waiting: boolean;
  lane: { from: Vec3; to: Vec3; halfWidth: number; locked: boolean } | null;
  ring: { center: Vec3; radius: number } | null;
  wedge: Wedge | null;
  striking: boolean;
  post: Vec3;
}

/** The entrance under way: s since it began, whether he has landed, and the way he came (a yaw). */
interface Entrance {
  t: number;
  landed: boolean;
  apex: number;
  yaw: number;
}

/** A climb begun: from his first question about a player out of his leap until he is back on the ground with that player within it. */
interface Climb {
  /** Where the player (or his own post) stood when he last asked, and when that was, or was answered. */
  at: Vec3;
  asked: number;
  /** When it was last looked at: a climb left alone for a while begins with a new question. */
  polled: number;
  /** The way, its first point where he stood when he asked (null: none, or none yet), and the point he makes for. */
  path: Vec3[] | null;
  i: number;
  /** HEADWAY: the least that was left of the way (m), when that was, and when he last walked it. */
  best: number;
  t: number;
  walked: number;
  /** Is it plain walking to the player (`walksTo`)? Asked every AI.climb.look s. */
  plain: boolean;
  plainAt: number;
}

/** Of no group: to him every battle's ground still closed is the wrong side. */
const NOBODY = {};
/** groundTell ids: unique per owner id for the run (a re-spawn under the same id continues the count), per world. */
const TELL_IDS = new WeakMap<object, Map<number, number>>();
function nextTellId(world: object, ownerId: number): number {
  let m = TELL_IDS.get(world);
  if (!m) TELL_IDS.set(world, (m = new Map()));
  const n = (m.get(ownerId) ?? 0) + 1;
  m.set(ownerId, n);
  return n;
}

export class BerserkerActor implements EnemyActor {
  readonly id: number;
  readonly kind = 'ninja' as const;
  readonly faction = 'enemy' as const;
  private readonly gardenLeader: EnemySpawn['gardenLeader'];
  readonly groupId: number;
  readonly bodyWeight = B.bodyWeight;
  /** Shared isMajorEnemy: never assassinated. */
  readonly major = B.major;
  readonly health: Health;
  pos: Vec3;
  vel: Vec3 = { x: 0, y: 0, z: 0 };
  yaw: number;

  private readonly rng: Rng;
  private readonly steer = new Steering(1);
  private readonly echoes: SlashEchoes;
  private readonly variance: { speed: number; cooldown: number };
  private readonly boundsMemo = new BoundsMemo();
  private readonly post: Vec3;
  private readonly postYaw: number;
  private readonly rests: boolean;
  /** TRAINING AT HIS POST (EnemySpawn.rest 'drill'): a pose and nothing else. In everything he does and notices he is a standing sentry. */
  private readonly drills: boolean;
  private readonly patrol: Vec3[] | null;
  private patrolIdx = 0;
  private patrolPause = 0;
  private squad: Squad | null = null;
  private admitted = false;
  private retired = false;
  private left = false;
  private neverSleeps = false;
  /** The barred court he guards (its gate opens when no member of his group stands in it): he never leaves it. */
  private court: Box3 | null = null;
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
  /** What throws from beyond his alerted sight have taken since he last really saw the player. */
  private readonly unseenThrow = new UnseenThrow();
  /** The last such throw: where it was released and when it struck. He turns that way (`farYaw`) and does nothing else about
   *  it: it is no news of where the player is, and any such news ends it (`know`). */
  private farThrow: { from: Vec3; time: number } | null = null;
  private heard = false;
  private sinceSeen = Infinity;
  private lastKnown: Vec3 | null = null;
  private lastKnownTime = -Infinity;
  private stim: Vec3 | null = null;
  private suspPause = 0;
  private suspTime = 0;
  private searchT = 0;
  private arrived = false;
  private lookT = 0;
  private lookBase = 0;
  private lookSide: 1 | -1 = 1;
  private flourish = 0;
  private shoutIn: number | null = null;
  private seated: boolean;
  private bodyAt: Vec3 | null = null;
  private readonly bodiesSeen = new Set<number>();
  private playerId: number | null = null;
  private prevPlayer: Vec3 | null = null;
  private readonly lastLook = new LastLook();
  private playerWasAlive = false;

  private action: BerserkerAction = 'none';
  private actionT = 0;
  private actionLen = 0;
  private attack: BerserkerAttack | null = null;
  private history: BerserkerAttack[] = [];
  private once = new HitOnce();
  private attackYaw = 0;
  /** (a level with battles) Where the warning under way last had the player on his own side of the edge: its aim once he has crossed it. */
  private aimAt: Vec3 | null = null;
  private swingIdx = 0;
  private stepLeft = 0;
  private rushLeft = 0;
  private rushFrom: Vec3 | null = null;
  private leapFrom: Vec3 | null = null;
  private leapTo: Vec3 | null = null;
  /** The announced ground warning of the attack under way: the chop's landing, or the rush's lane once its line is fixed. */
  private groundWarning: { id: number; events: SimContext['events']; off: () => void; lit: boolean } | null = null;
  /** While his aim still turns: the ground he would cover if he ran on this step (view().rushAim). */
  private rushAim: { a: Vec3; b: Vec3; halfWidth: number } | null = null;
  /** The lane of the rush under way, as published. */
  private lane: { a: Vec3; b: Vec3; halfWidth: number; run: number } | null = null;
  /** The rush's line is fixed (as he starts to run; rush.lock s earlier if set): he neither turns nor gives way. */
  private locked = false;
  private decideIn = 0;
  private waiting = false;
  /** Sim time his last strike ended (the partner's turn starts pair.gap later). */
  private strikeEnd = -Infinity;
  /** Since when the player has been out of his reach; when he last took cover from such a player, and where. */
  private noReachSince: number | null = null;
  private coveredAt = -Infinity;
  /** He found no way round a wall to the player: AI.feel does not reach through it until he has a clear line again. */
  private lostBehind = false;
  private cover: { spot: Vec3; until: number } | null = null;
  /** When he may spring back again; and, after one, until when his rush waits to be seen (null: no rush owed; in a battle he does not stand for it). */
  private springAt = -Infinity;
  private rushOwed: number | null = null;
  /** When he last passed up a rush that could not reach the player (stats count each occasion once). */
  private shortAt = -Infinity;
  private flinchImmune = 0;
  private kdImmune = 0;

  private prog: { goal: Vec3; best: number; t: number; left?: number } | null = null;
  private routeUntil = -Infinity;
  private hopTryAt = -Infinity;
  private planner: GroundPlanner | null = null;
  private plan: { goal: Vec3; path: Vec3[] | null; whole: boolean; at: number } | null = null;
  private planGen = 0;
  /** A GOAL FAR OFF (`farTo`, `farRouteTo`): the planner for it, made when first needed; is it in charge; the question under way, held to where he and the goal
   *  were when he asked it, and when he last did; is its answer still out; the last answer; and the world's generation all that is about. */
  private farPlanner: GroundPlanner | null = null;
  private farMode = false;
  private farAsk: { from: Vec3; goal: Vec3; at: number } | null = null;
  private farPending = false;
  private farPlan: { goal: Vec3; path: Vec3[] | null; whole: boolean; at: number } | null = null;
  private farGen = 0;
  /** THE WAY TO A PLAYER OVERHEAD: his own question and planner, and the climb under way (null: none, and nothing differs). */
  private readonly wayAsker = newWayAsker();
  private wayPlanner: WayPlanner | null = null;
  private wayGround: GroundPlanner | null = null;
  private climb: Climb | null = null;
  /** climbGoal's last answer for a player in the air (`top` null: no floor by him), kept for a moment while he hangs still. */
  private ledge: { at: Vec3; top: Vec3 | null; until: number } | null = null;

  // ---- IN A BATTLE (each stays as it is here without one)
  /** The time of the step in hand, a hit's too: his turn ends at it. */
  private clock = 0;
  /** He may be near the player on foot (turn.mayPress), asked once a step. */
  private mayClose = true;
  /** THE DRILL YARD (enemies/drillYard.ts) has called him from afar: he comes at full speed until he is in his band. The order itself ends at 12 m; this does not. */
  private closingBand = false;
  /** The attack he has chosen and waits to begin: kept while it fits, so that waiting draws no dice. */
  private wanted: BerserkerAttack | null = null;
  /** Standing in deep water: his way out (none: null), where he was when he looked for it, how far it still was at the last check, and when the
   *  next check is due: the only time he may search again. Else null. */
  private dry: { goal: Vec3 | null; from: Vec3; left: number; retry: number } | null = null;

  // ---- THE PLAYER'S BERSERK (each stays as it is here while his class is not on the list)
  private readonly respect: BerserkRespect;
  private lastRespect: Respect = 'none';
  /** No warning opens before this: the Berserk has only just ended. */
  private respectCoolUntil = -Infinity;
  /** s he has been out of the player's view under it. */
  private unseenFor = 0;
  /** He has made his first leap away from this Berserk; when he may look for the next one. */
  private brokeAway = false;
  private breakAt = -Infinity;
  /** The way he gives ground (a yaw), and until when he keeps it. */
  private giveYaw: number | null = null;
  private giveUntil = -Infinity;

  /** HIS ENTRANCE; null: none under way, and nothing differs. Its flight is the strikeless leap ('hop'), so runLeap sets him down. */
  private entrance: Entrance | null = null;

  private dead = false;
  private assassinated = false;
  private deadTime = 0;
  private finishedHold = 0;
  private anim: AnimState = 'idle';
  private animTime = 0;
  private animStep = NaN;
  private footT = 0;
  /** Bench counters. */
  readonly stats = { rush: 0, chop: 0, combo: 0, wallStuns: 0, hops: 0, springs: 0, shortGround: 0, shortFar: 0, highCombos: 0, arenaCuts: 0 };

  constructor(spawn: EnemySpawn) {
    this.health = new Health(scaledHp(B.hp, spawn));
    this.respect = new BerserkRespect(this.health.max, 'berserker');
    this.id = spawn.id;
    this.groupId = spawn.groupId;
    this.gardenLeader = spawn.gardenLeader;
    this.pos = { ...spawn.pos };
    this.post = { ...spawn.pos };
    this.yaw = this.wantYaw = this.postYaw = spawn.yaw;
    this.rests = this.seated = spawn.rest === 'sit';
    this.drills = spawn.rest === 'drill';
    this.patrol = spawn.patrol && spawn.patrol.length > 1 ? spawn.patrol.map((p) => ({ ...p })) : null;
    this.rng = new Rng((Math.imul(spawn.id, 2654435761) ^ 0xbe25) >>> 0);
    this.variance = classVariance(spawn.id);
    this.echoes = new SlashEchoes(spawn.id, 4, this);
  }

  // ---------------------------------------------------------------- Actor basics
  bounds(): Box3 {
    return this.left ? GONE_BOX : this.boundsMemo.get(this.pos, R, this.bodyHeight());
  }
  private bodyHeight(): number {
    const low = !this.dead && (this.seated || this.action === 'down' || (this.action === 'standUp' && this.actionT < B.sitStandUp / 2) || (this.action === 'getUp' && this.actionT < KNOCKDOWN.getUp / 2));
    return low ? AI.seatedHeight : H;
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
  /** Never, from any side or from Phase: from behind he takes a backstab or an ambush instead (receiveHit). */
  canBeAssassinatedBy(_attacker: Actor): boolean {
    return false;
  }
  corpseExpired(): boolean {
    return this.dead && this.deadTime >= NINJA.corpseTime;
  }
  /** Shared BodyContact: flying in, he shoves no player he passes over (he can neither hurt nor be hurt then). */
  get noPlayerContact(): boolean {
    return this.entrance !== null && this.action === 'hop';
  }
  /** In an attack that can still hurt (its tell, its strike): the partner waits. */
  attacking(): boolean {
    return this.alive() && (this.action === 'tell' || this.action === 'retell' || this.striking());
  }
  private striking(): boolean {
    return this.action === 'rush' || this.action === 'leap' || this.action === 'swing';
  }
  /** In the opening after an attack. */
  isOpen(): boolean {
    return this.action === 'recover' || this.action === 'stun' || this.action === 'stagger';
  }
  finishable(): boolean {
    if (!this.alive() || this.health.hp > this.health.max * B.finishHpFrac + 1e-9) return false;
    return this.action === 'stagger' || this.action === 'stun' || this.action === 'down' || this.action === 'getUp';
  }

  // ---------------------------------------------------------------- admission, retire, sleep
  rejectDuplicate(): void {
    if (this.left || this.retired || this.admitted) return;
    this.makeInert();
  }
  private makeInert(): void {
    this.dead = this.left = true;
    const msg = `[berserker] a second live actor ${this.id} in group ${this.groupId}: the newcomer is inert`;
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
    // (his OWN act roams: the battle's ground holds him, not the court. Another act of the same battle that does changes nothing for him)
    const ownActRoams = !!battleOf(ctx.level, this.groupId)?.acts?.some((a) => a.roams && actNames(a, this.id));
    this.court = ownActRoams
      ? null
      : (ctx.level.barredGates ?? []).find((g) => g.groups.includes(this.groupId) && boxContains(g.court, this.post))?.court ?? null;
    this.squad = sq;
    this.steer.closed = closedGround(ctx.physics, this);
    sq.join(this);
    return (this.admitted = true);
  }
  /** The squad while the roster entry under this id is this object. */
  private mine(): Squad | null {
    const m = this.squad?.members.get(this.id);
    return this.squad && (!m || m === this) ? this.squad : null;
  }
  retire(ctx: SimContext): void {
    if (this.retired) return;
    this.clock = ctx.time;
    this.entrance = null;
    this.dropAttack();
    this.dry = null;
    this.endClimb();
    this.openLegs();
    this.endFar();
    const own = this.mine();
    if (own) {
      own.turn?.drop(this.id, ctx.time);
      own.release(this.id);
      own.members.delete(this.id);
      clearContact(own, this);
    }
    releaseId(ctx, this);
    this.retired = this.left = true;
    this.squad = null;
  }
  /** Shared RestingActor: doing nothing whose effect could be seen. */
  atRest(): boolean {
    if (!this.admitted || !this.placed || this.entrance || this.health.flash01 > 0) return false;
    if (this.dead) return this.grounded && this.corpseExpired();
    if (this.patrol || this.aware !== 'unaware' || this.action !== 'none' || !this.grounded || this.pushing || this.topExit) return false;
    if (this.vel.x !== 0 || this.vel.z !== 0 || this.wish.x !== 0 || this.wish.z !== 0) return false;
    if (this.flourish > 0 || this.shoutIn !== null || this.stim || this.bodyAt || this.meter > 0) return false;
    return Math.abs(angleDiff(this.yaw, this.wantYaw)) <= 1e-9 && (this.seated || distXZ(this.pos, this.post) <= 0.4);
  }
  /** Where he last found still ground under him: asked again only once he, or something that moves, has moved. */
  private restOn = { x: NaN, y: NaN, z: NaN, v: -1 };
  private readonly groundOut: { y: number; solid: Solid | null } = { y: 0, solid: null };
  canSleep(ctx?: SimContext): boolean {
    const sleeps = this.sleepNow(ctx);
    if (ctx) this.lastLook.asked(ctx.time, sleeps !== false, ctx.player?.alive() ? ctx.player.pos : null);
    return sleeps;
  }
  private sleepNow(ctx?: SimContext): boolean {
    if (this.left || this.retired) return true;
    if (ctx) this.tickAnim(ctx.time, ctx.dt);
    if (!ctx || this.neverSleeps || !this.atRest() || bodyNearby(ctx, this)) return false;
    // never on something that can move away under him
    const v = ctx.physics.dynamicVersion();
    const r = this.restOn;
    if (r.v !== v || r.x !== this.pos.x || r.y !== this.pos.y || r.z !== this.pos.z) {
      const g = ctx.physics.groundHeight(this.pos.x, this.pos.z, this.pos.y + 0.05, this.groundOut);
      if (g.solid && !ctx.level.solids.includes(g.solid)) return false;
      this.restOn = { x: this.pos.x, y: this.pos.y, z: this.pos.z, v };
    }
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
    this.steer.resetEpisode();
    this.prog = null;
    ctx.events.emit('awareness', { enemyId: this.id, pos: { ...this.pos }, level, reason });
  }
  private know(at: Vec3, time: number): void {
    if (time < this.lastKnownTime) return;
    this.lastKnown = { ...at };
    this.lastKnownTime = time;
    this.farThrow = null;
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
  /** `at` null: roused without learning where the player is; what he knew before stays as old as it is. */
  private becomeAlert(ctx: SimContext, reason: AlertReason, at: Vec3 | null, time = ctx.time): void {
    if (at) {
      this.know(at, time);
      this.sinceSeen = 0;
    }
    this.meter = 1;
    if (this.aware === 'alert') return;
    if (this.action === 'none') this.flourish = AI.alertFlourish;
    if (at && this.lastKnown) this.wantYaw = yawToward(this.pos, this.lastKnown);
    this.setAwareness(ctx, 'alert', reason);
    this.stim = null;
    this.bodyAt = null;
    this.standUp();
    if (reason !== 'group' && reason !== 'boss' && this.shoutIn === null) this.shoutIn = NINJA.shoutDelay;
  }
  private becomeSearching(ctx: SimContext): void {
    if (this.action === 'tell' || this.action === 'retell') this.dropAttack();
    this.meter = 0.5;
    this.searchT = 0;
    this.arrived = false;
    this.setAwareness(ctx, 'searching', 'sight');
  }
  private becomeUnaware(ctx: SimContext): void {
    if (this.action === 'tell' || this.action === 'retell') this.dropAttack();
    this.mine()?.releaseMelee(this.id);
    this.meter = 0;
    this.stim = null;
    this.bodyAt = null;
    this.farThrow = null;
    this.waiting = false;
    this.endClimb();
    this.openLegs();
    this.endFar();
    this.setAwareness(ctx, 'unaware', 'sight');
  }
  notice(ctx: SimContext, at: Vec3, reason: AlertReason): void {
    if (!this.admit(ctx) || this.dead || this.entrance || !ctx.player?.alive()) return; // (his entrance ends with him alert to the player)
    this.clock = ctx.time;
    if (reason !== 'body' && edgeBetween(ctx, this, ctx.player)) return; // (no word of a player beyond a battle's edge reaches him)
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
    if (this.action !== 'recover' && this.action !== 'stun') this.dropAttack();
    this.shoutIn = null;
    this.lastKnown = null;
    this.lastKnownTime = -Infinity;
    this.history = [];
    this.rushOwed = null;
    this.lostBehind = false;
    const own = this.mine();
    if (own) own.center = null;
    this.openLegs();
    this.becomeUnaware(ctx);
    for (const a of ctx.actors) if (!a.alive()) this.bodiesSeen.add(a.id);
  }

  /** Does he see `p` from where both stand NOW, as he is (seated, stirred)? Changes nothing. */
  private sightOf(ctx: SimContext, p: Actor): Sighting {
    const stirred = this.aware === 'alert' || this.aware === 'searching';
    return canSee(ctx, this, p, {
      range: (stirred ? AI.visionRangeAlert : B.visionRange) * (this.seated ? AI.sitVisionMul : 1),
      halfAngleDeg: this.seated ? AI.sitHalfAngleDeg : AI.visionHalfAngleDeg,
      upDeg: stirred ? AI.alertUpDeg : AI.visionUpDeg,
      downDeg: NINJA.visionDownDeg,
      eyeHeight: this.seated ? 1.0 : AI.eyeHeight,
    });
  }
  private perceive(ctx: SimContext): void {
    const dt = ctx.dt;
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    this.seen = this.heard = false;
    this.playerId = p ? p.id : null;
    if (!p) {
      this.sinceSeen += dt;
      this.meter = Math.max(0, this.meter - NINJA.detectDrain * dt);
      return;
    }
    const was = this.lastLook.look(ctx.time) ?? this.prevPlayer, jumped = !!was && dist3(was, p.pos) > AI.respawnJump;
    this.prevPlayer = { ...p.pos };
    if (jumped && this.aware === 'alert') this.becomeSearching(ctx);
    const sight = this.sightOf(ctx, p);
    if (sight.seen) this.unseenThrow.saw(); // (sight alone: neither felt nor heard)
    const noise = stealthOf(p).noiseRadius * B.hearingMul * (this.seated ? AI.sitHearingMul : 1);
    this.heard = noise > 0 && dist3(p.pos, this.pos) <= noise && !edgeBetween(ctx, this, p);
    if (this.lostBehind && this.clearLine(ctx, p.pos)) this.lostBehind = false;
    const felt = this.aware === 'alert' && !this.lostBehind && dist3(p.pos, this.pos) <= AI.feel && !isPhased(p) && !stealthOf(p).untargetable && !edgeBetween(ctx, this, p);
    if (sight.seen || felt) {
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
        // (on a stair his back may be to the player: he first goes to the end of the way, where he last knew him)
        if (Math.min(this.sinceSeen, this.farThrow ? ctx.time - this.farThrow.time : Infinity) >= LOSE_AFTER && this.action === 'none' && !this.climb?.path) this.becomeSearching(ctx);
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
    return !a.alive() && hasCorpse(a) && a.groupId === this.groupId && !a.corpseExpired() && !this.bodiesSeen.has(a.id) && !(a.gone?.() ?? false);
  }
  private discoverBodies(ctx: SimContext): void {
    if (this.bodyAt) return;
    const eye = { x: this.pos.x, y: this.pos.y + (this.seated ? 1.0 : AI.eyeHeight), z: this.pos.z };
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
    // (whoever hears it goes for the place it names: roused by a throw from beyond his sight, with no player to aim at, he names none)
    const known = this.farThrow ? this.target(ctx) : this.lastKnown;
    if (this.farThrow && !known) return;
    const at = known ?? this.pos;
    this.squad?.share(at, known ? this.lastKnownTime : ctx.time, 0);
    for (const a of ctx.actors) if (a !== this && a.alive() && isEnemyActor(a) && a.groupId === this.groupId && dist3(a.pos, this.pos) <= NINJA.groupAlertRange) a.notice(ctx, at, 'group');
  }

  // ---------------------------------------------------------------- hits on him
  receiveHit(hit: HitInfo, ctx: SimContext): HitResultEx {
    if (!this.admit(ctx) || this.dead || this.entrance) return NO_HIT;
    this.clock = ctx.time;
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
    const silent = hit.kind === 'assassination';
    if (silent && this.major) return NO_HIT;
    const ambushed = !silent && this.aware === 'unaware' && isAmbushHit(ctx, this, hit);
    const backstab = !silent && isBackstabHit(ctx, this, hit);
    const open = this.isOpen() || this.action === 'down' || this.action === 'getUp' || ambushed || backstab;
    const mul = (this.action === 'stun' ? B.stunDamageMul : open ? 1 : armourMul(hit, B.guardedTakenMul)) * (ambushed ? AMBUSH.damageMul : 1);
    let amount = silent ? Math.max(hit.damage, this.health.hp) : Math.max(hit.damage * mul, backstab ? BACKSTAB_DAMAGE * B.guardedTakenMul : 0);
    // THROWN FROM BEYOND HIS SIGHT: whether he sees the player is judged as it lands (`seen` is his last update's, and counts
    // a player he only feels); the distance is the throw's own, from his standing eye to the recorded release, against his
    // ALERTED range even while he is unaware or seated. A hit that names no release is an ordinary one. The player's death
    // (he sees no dead player) changes none of this for what is still in the air.
    let far: Vec3 | null = null;
    if (byPlayer && isThrownHit(hit)) {
      const release = (hit as MechanicsHitInfo).thrownFrom;
      if (this.sightOf(ctx, p).seen) this.unseenThrow.saw();
      else if (release && isFarThrow(release, { x: this.pos.x, y: this.pos.y + AI.eyeHeight, z: this.pos.z }, AI.visionRangeAlert, dist3)) far = release;
    }
    if (far) {
      amount = this.unseenThrow.allows(amount);
      if (amount <= 0) {
        if (p?.alive()) this.alertByFarThrow(ctx, far); // turned aside, but he knows which way it came
        return { applied: false, damage: 0, killed: false, deflected: true };
      }
    }
    const r = this.health.damage(amount);
    this.respect.took(r.damage);
    if (far) this.unseenThrow.took(r.damage);
    if (byPlayer && r.damage > 0 && p.alive()) this.squad?.noteHurt(ctx.time);
    if (r.killed) {
      this.die(silent, hit);
      return { applied: true, damage: r.damage, killed: true };
    }
    const done: HitResultEx = { applied: true, damage: r.damage, killed: false };
    if (!p || !p.alive()) return done;
    if (far) this.alertByFarThrow(ctx, far);
    else this.alertByHit(ctx, hit);
    // a strike, an opening, a leap down, the ground: damage only — nothing cuts an opening short or stretches it
    if (this.striking() || this.isOpen() || this.action === 'hop' || this.action === 'down' || this.action === 'getUp') return done;
    const telling = this.action === 'tell' || this.action === 'retell';
    if (telling && !(hit.heavy && this.action === 'tell' && this.actionT < B.commitFrac * this.actionLen - 1e-9)) return done;
    const legs = hit.kind === 'legSweep' && this.kdImmune <= 0;
    const push = Math.hypot(hit.knockback.x, hit.knockback.z) >= B.pushFlinch;
    const strong = ambushed || backstab || hit.heavy || legs || push || hit.kind === 'drop';
    if (!strong && (this.action === 'hurt' || this.flinchImmune > 0 || isThrownHit(hit))) return done;
    this.dropAttack();
    this.flourish = 0;
    if (legs) this.setAction('down', KNOCKDOWN.down);
    else if (ambushed || backstab || hit.heavy) this.setAction('stagger', B.staggerTime);
    else this.setAction('hurt', B.flinchTime);
    this.vel.x = hit.knockback.x;
    this.vel.z = hit.knockback.z;
    this.pushing = true;
    return { ...done, staggered: legs || hit.heavy || ambushed || backstab };
  }
  /** A hit rouses him: toward the player who dealt it if within hitRevealRange, else toward the place it struck. */
  private alertByHit(ctx: SimContext, hit: HitInfo): void {
    const p = ctx.player;
    this.seated = false;
    this.becomeAlert(ctx, 'hit', p && p.id === hit.attackerId && distXZ(p.pos, this.pos) <= AI.hitRevealRange && !edgeBetween(ctx, this, p) ? p.pos : { x: hit.pos.x, y: this.pos.y, z: hit.pos.z });
  }
  /** A throw from beyond his sight rouses him and turns him toward its release: he learns no place to go to or to strike. */
  private alertByFarThrow(ctx: SimContext, release: Vec3): void {
    this.seated = false;
    this.farThrow = { from: { ...release }, time: ctx.time };
    this.becomeAlert(ctx, 'hit', null);
  }
  /** The yaw toward the release of the last such throw, for as long as he stays alert to it and has no player to aim at
   *  (`target`): while he stands, walks or flinches, never in an attack or its opening. */
  private farYaw(ctx: SimContext): number | null {
    const t = this.farThrow;
    if (!t || ctx.time - t.time >= LOSE_AFTER || this.target(ctx)) return null;
    return this.action === 'none' || this.action === 'hurt' || this.action === 'stagger' || this.action === 'standUp' ? yawToward(this.pos, t.from) : null;
  }
  private die(silent: boolean, hit: HitInfo | null): void {
    this.dropAttack();
    this.dry = null;
    this.endClimb();
    this.openLegs();
    this.endFar();
    this.dead = true;
    this.assassinated = silent;
    this.deadTime = 0;
    this.seated = false;
    this.flourish = 0;
    this.shoutIn = null;
    this.setAction('none', 0);
    this.mine()?.release(this.id);
    this.mine()?.turn?.drop(this.id, this.clock);
    if (hit && !silent) {
      this.vel.x = hit.knockback.x;
      this.vel.z = hit.knockback.z;
      this.pushing = true;
    }
  }

  // ---------------------------------------------------------------- update
  update(ctx: SimContext): void {
    this.clock = ctx.time;
    if (this.entrance) return this.runEntrance(ctx, this.entrance);
    if (!ctx.level.battles) return this.step(ctx);
    const from = { ...this.pos };
    this.askPlace(ctx);
    this.step(ctx);
    // THE EDGE stops whatever moved him; a rush or a leap it stops is over (he drops from where he is, no strike)
    if (!keepOnSide(ctx, this.steer.closed, from, this, R, this.bodyHeight())) return;
    if (this.action === 'rush') this.rushStopped(ctx, true);
    else if (this.action === 'leap' || this.action === 'hop') this.cancelStrike();
  }
  /** The edge (or one who stands by) leaves his strike no room to happen: called off like any broken warning, with no opening after it. */
  private cancelStrike(): void {
    this.vel = { x: 0, y: 0, z: 0 };
    this.dropAttack();
  }
  /** His battle has no ground and falls asleep (enemies/battle.ts): an open warning is over at once, and the turn free. A strike under way still finishes. */
  callOff(ctx: SimContext): void {
    this.clock = ctx.time;
    if (this.action === 'tell' || this.action === 'retell') this.dropAttack();
    this.settleTurn();
  }
  /** His run ends here. One that ran has its opening; one the edge (`atEdge`) stopped before its first step never happened. */
  private rushStopped(ctx: SimContext, atEdge: boolean): void {
    if (atEdge && !this.groundWarning?.lit) this.cancelStrike();
    else this.endStrike(ctx, 'recover', B.rush.recover);
  }
  /** Does the edge cross the straight way from him to `to`? */
  private edgeOnWay(to: Vec3): boolean {
    const shut = this.steer.closed, n = Math.ceil(distXZ(this.pos, to) / 0.1);
    if (shut) for (let k = 1; k <= n; k++) if (shut(this.pos, this.pos.x + ((to.x - this.pos.x) * k) / n, this.pos.z + ((to.z - this.pos.z) * k) / n)) return true;
    return false;
  }
  // ---- the battle (shared/turn.ts, shared/battle.ts); each returns at its first line without one
  /** THE ONE PLACE WHERE HIS TURN ENDS, called as his action changes, in the very step: he no longer winds up or strikes. */
  private settleTurn(): void {
    const t = this.mine()?.turn;
    if (t && t.mine(this.id) && !this.attacking()) t.end(this.id, this.clock);
  }
  /** At most so many press the player on foot: may he? Asked while he is near or would come near (not from his cover). */
  private askPlace(ctx: SimContext): void {
    const t = this.squad?.turn, p = ctx.player;
    this.mayClose = !this.dry && this.lastRespect === 'none'; // (in deep water, or giving ground to a Berserk, he takes nobody's place)
    if (!t || !this.mayClose || this.dead || !p?.alive() || this.aware !== 'alert' || standsBy(ctx.physics, this) || edgeBetween(ctx, this, p)) return;
    const d = distXZ(this.pos, p.pos), near = t.limit(ctx.time)?.within;
    this.mayClose = (near === undefined || d < near + TURN.clear || !this.cover) && t.mayPress(this.id, ctx.time, d);
  }
  /** m from the player outside which he holds off without a place; 0: he has one, there is no such limit, or he is one of a yard's last three. */
  private offAt(ctx: SimContext): number {
    const near = this.mayClose || drillOrder(this)?.last ? undefined : this.squad?.turn?.limit(ctx.time)?.within;
    return near === undefined ? 0 : near + TURN.clear;
  }
  /** THE DRILL YARD'S ORDER, once a step after he has looked round; without one nothing here differs. Neither part is a licence to attack: `start` asks for
   *  his turn as ever. CLOSE is kept (`closingBand`) until he is in his band, the farthest `waitTurn` lets him stand. LAST: he knows where the player is,
   *  however far, so he neither loses him nor stops where he last saw him. */
  private heedYard(ctx: SimContext): void {
    const yard = drillOrder(this);
    if (!yard) {
      this.closingBand = false;
      return;
    }
    const p = ctx.player;
    if (yard.close) this.closingBand = true;
    else if (this.closingBand && p && distXZ(this.pos, p.pos) <= Math.max(B.pair.ringMax, this.offAt(ctx) + 1.5) + 0.15) this.closingBand = false;
    if (!yard.last || (this.aware !== 'alert' && this.aware !== 'searching') || !this.yardPrey(ctx)) return;
    if (this.aware === 'searching') {
      this.becomeAlert(ctx, 'group', p!.pos);
      this.flourish = 0; // (he was in the fight already: he does not stop to be startled)
    } else if (!this.seen && !this.heard) {
      this.know(p!.pos, ctx.time);
      this.sinceSeen = 0;
    }
  }
  /** Whom the yard's order leads him to: the living player, on his own side of the edge and not phased. */
  private yardPrey(ctx: SimContext): Actor | null {
    const p = ctx.player;
    return p?.alive() && !isPhased(p) && !edgeBetween(ctx, this, p) ? p : null;
  }
  /** May `a` begin from here at all, his turn aside? Nothing across the edge, from outside it, as he stands by, or that would leave the ground. */
  private allowed(ctx: SimContext, a: BerserkerAttack, at: Vec3): boolean {
    if (!ctx.level.battles) return true;
    if (edgeBetween(ctx, this, ctx.player) || standsBy(ctx.physics, this) || wrongSide(ctx.physics, this, this.pos.x, this.pos.z) || this.offArena(ctx, this.pos)) return false;
    return a === 'rush' ? (!this.squad?.turn || this.onScreen(ctx)) && !this.rushBarred(ctx, at) : a !== 'chop' || !!this.chopLanding(ctx, at);
  }
  /** Would the edge or deep water cut short a rush at `at`, wherever the player stands in it? */
  private rushBarred(ctx: SimContext, at: Vec3, from = this.pos): boolean {
    return !!this.squad?.turn && this.laneAlong(ctx, yawToward(from, at), from, false).barred;
  }
  /** Is x / z in the body of one who stands by (Battle.standBy)? No blow of his own carries him into that one. */
  private onWaiter(ctx: SimContext, x: number, z: number): boolean {
    if (!ctx.level.battles) return false;
    return ctx.actors.some((o) => o !== this && o.alive() && standsBy(ctx.physics, o) && Math.abs(o.pos.y - this.pos.y) < H && Math.hypot(o.pos.x - x, o.pos.z - z) < R + (o.bounds().max.x - o.bounds().min.x) / 2);
  }
  /** Can he step back from a player at `at`? */
  private roomBehind(ctx: SimContext, at: Vec3): boolean {
    const f = forwardFromYaw(yawToward(at, this.pos)), x = this.pos.x + f.x, z = this.pos.z + f.z;
    return this.supported(ctx, this.pos, x, z, AI.maxDrop) && ctx.physics.isFree(bodyBox({ pos: { x, y: this.pos.y + MOVE.stepHeight, z }, radius: R, height: H - MOVE.stepHeight }));
  }
  /** IN DEEP WATER, in a battle (shared/water.ts): straight to the nearest dry place he may stand on, before anything else. None: he stands where he
   *  is, can be hit, has no turn and no place near the player, and looks again every 0.5 s.
   *  THE SEARCH IS DEAR, SO THERE ARE NEVER TWO WITHIN 0.5 s: `retry` is the one gate. When it is due, a way he has come nearer on is kept, unsearched; none
   *  found, no headway, or knocked off the line it was found on: he searches. Off that line before it is due he stands: another line was never looked at. */
  private comeOut(ctx: SimContext): boolean {
    const turn = this.squad?.turn, pos = this.pos;
    if (!turn) {
      this.dry = null;
      return false;
    }
    if (!this.grounded) return false;
    if (!waterTooDeep(ctx.physics, pos.x, pos.y + 0.05, pos.z, ENEMY_WADE_DEPTH)) {
      this.dry = null;
      return false;
    }
    if (this.seated) this.standUp();
    this.flourish = 0;
    this.wanted = null;
    this.prog = null; // (his time in the water is no failure to reach the player)
    this.squad!.releaseMelee(this.id);
    turn.drop(this.id, ctx.time);
    let way = this.dry;
    let onLine = !way?.goal || segmentDistXZ(way.from, way.goal, pos) <= 0.25;
    if (!way || ctx.time >= way.retry - 1e-9) {
      const left = way?.goal ? distXZ(pos, way.goal) : 0;
      if (way?.goal && onLine && way.left - left > 0.2) {
        way.left = left;
        way.retry = ctx.time + 0.5;
      } else {
        const goal = nearestDry(ctx.physics, pos, { radius: R, height: H, drop: AI.maxDrop }, ENEMY_WADE_DEPTH, (x, z, fromX, fromZ) => this.dryLeg(ctx, x, z, fromX, fromZ));
        this.dry = way = { goal, from: { ...pos }, left: goal ? distXZ(pos, goal) : 0, retry: ctx.time + 0.5 };
        onLine = true;
      }
    }
    if (way.goal && onLine) {
      const yaw = yawToward(pos, way.goal), f = forwardFromYaw(yaw);
      this.wantYaw = yaw;
      this.wish = { x: f.x * B.chaseSpeed, z: f.z * B.chaseSpeed };
    }
    return true;
  }
  /**
   * One leg of that way, for nearestDry's `may`. Three rules, each a door that opens inward only: his court, his side of the battles' edges, and off
   * any OTHER battle's unwon ground. 'blocked': somewhere on the leg he would go out through one he is inside of. That is so also when the leg ends well (a
   * forbidden strip narrower than a stride), when it only grazes his ground, and when it leads from plain outside onto foreign ground.
   * 'inside': it ends within all three. 'outside': it ends short of that and breaks none: the wrong side he stands on already, foreign ground
   * he was set down on included, and may come in from. Looked at between all the lines it crosses, and at both its ends.
   */
  private dryLeg(ctx: SimContext, x: number, z: number, fromX: number, fromZ: number): 'inside' | 'outside' | 'blocked' {
    const own = battleOf(ctx.level, this.groupId)?.ground;
    // (asked for nobody's member, wrongSide is true on every ground still closed)
    const foreign = (px: number, pz: number) => wrongSide(ctx.physics, NOBODY, px, pz) && !(own && onGround(own, px, pz));
    const dx = x - fromX, dz = z - fromZ, cuts = [1];
    const cut = (t: number) => void (t > 0 && t < 1 && cuts.push(t));
    const faces = (x0: number, x1: number, z0: number, z1: number) => {
      if (dx) for (const face of [x0, x1]) cut((face - fromX) / dx);
      if (dz) for (const face of [z0, z1]) cut((face - fromZ) / dz);
    };
    for (const b of ctx.level.battles ?? []) for (const q of b.ground ?? []) faces(q.min.x, q.max.x, q.min.z, q.max.z);
    const c = this.court;
    if (c) faces(c.min.x + R, c.max.x - R, c.min.z + R, c.max.z - R); // (inCourt's own lines: his whole body)
    cuts.sort((a, b) => a - b);
    let court = this.inCourt(fromX, fromZ), side = !wrongSide(ctx.physics, this, fromX, fromZ), clear = !foreign(fromX, fromZ);
    /** Goes on to a point: false if that is out through a door. */
    const on = (px: number, pz: number): boolean => {
      const c1 = this.inCourt(px, pz), s1 = !wrongSide(ctx.physics, this, px, pz), f1 = !foreign(px, pz);
      if ((court && !c1) || (side && !s1) || (clear && !f1)) return false;
      court = c1;
      side = s1;
      clear = f1;
      return true;
    };
    let last = 0;
    for (const t of cuts) {
      const mid = (last + t) / 2;
      if (!on(fromX + mid * dx, fromZ + mid * dz)) return 'blocked';
      last = t;
    }
    if (!on(x, z)) return 'blocked';
    return court && side ? 'inside' : 'outside';
  }
  /** Outside his unwon ground: the nearest point of it (inside his court too); else none. (Deep water comes before it: comeOut.) */
  private wayBack(ctx: SimContext): Vec3 | null {
    if (!this.steer.closed || !wrongSide(ctx.physics, this, this.pos.x, this.pos.z)) return null;
    const c = this.court, m = R + 0.1;
    let goal: Vec3 | null = null;
    for (const b of battleOf(ctx.level, this.groupId)?.ground ?? []) {
      const x0 = c ? Math.max(b.min.x, c.min.x + m) : b.min.x, x1 = c ? Math.min(b.max.x, c.max.x - m) : b.max.x;
      const z0 = c ? Math.max(b.min.z, c.min.z + m) : b.min.z, z1 = c ? Math.min(b.max.z, c.max.z - m) : b.max.z;
      if (x0 > x1 || z0 > z1) continue;
      const mx = Math.min(0.3, (x1 - x0) / 2), mz = Math.min(0.3, (z1 - z0) / 2);
      const x = clamp(this.pos.x, x0 + mx, x1 - mx), z = clamp(this.pos.z, z0 + mz, z1 - mz);
      if (!goal || distXZ({ x, y: 0, z }, this.pos) < distXZ(goal, this.pos)) goal = { x, y: ctx.physics.groundHeight(x, z, this.pos.y + 0.3).y, z };
    }
    if (goal && Number.isFinite(goal.y)) return goal;
    // An outsider set down on somebody else's ground heads back to his own post.
    return wrongSide(ctx.physics, this, this.post.x, this.post.z) ? null : this.post;
  }
  /** On the wrong side all the same (set or shoved there): go straight back before fighting. */
  private comeIn(ctx: SimContext): boolean {
    const goal = this.wayBack(ctx);
    if (!goal) return false;
    if (this.seated) this.standUp();
    this.flourish = 0;
    this.waiting = true;
    this.mine()?.releaseMelee(this.id);
    this.go(ctx, goal, B.chaseSpeed, 0.1);
    return true;
  }
  /** Is `q` beyond the arena of the act he has arrived in? One question; each yes is a place, a warning or a way refused, and counted. */
  private offArena(ctx: SimContext, q: Vec3): boolean {
    if (inArena(ctx.physics, this, q.x, q.z, q.y)) return false;
    this.stats.arenaCuts++;
    return true;
  }
  /** The place in the arena nearest to `q`, on its own floor; null: there is none. */
  private arenaSpot(ctx: SimContext, q: Vec3): Vec3 | null {
    const near = nearestInArena(ctx.physics, this, q);
    if (!near) return null;
    const y = ctx.physics.groundHeight(near.x, near.z, q.y + 0.3).y;
    return Number.isFinite(y) ? { x: near.x, y, z: near.z } : near;
  }
  /** His own feet are beyond it (shoved there): straight back in before anything else, and no warning on the way. No place to go back to: false, and he goes on as he was. */
  private returnToArena(ctx: SimContext): boolean {
    if (!this.offArena(ctx, this.pos)) return false;
    const back = this.arenaSpot(ctx, this.pos);
    if (!back) return false;
    if (this.seated) this.standUp();
    this.flourish = 0;
    this.waiting = true;
    this.wanted = this.rushOwed = null;
    this.endClimb();
    const own = this.mine();
    own?.releaseMelee(this.id);
    own?.turn?.drop(this.id, ctx.time);
    this.go(ctx, back, B.chaseSpeed, 0.25);
    return true;
  }
  /** HE STANDS BY (Battle.standBy): at his post, on his feet, facing the player; he starts nothing. */
  private keepPost(ctx: SimContext, p: Actor): void {
    this.waiting = true;
    this.endClimb();
    this.standUp();
    if (this.action !== 'none') return;
    if (distXZ(this.pos, this.post) > 0.15) this.go(ctx, this.post, B.walkSpeed, 0.1);
    if (!edgeBetween(ctx, this, p)) this.wantYaw = yawToward(this.pos, p.pos);
  }

  // ---------------------------------------------------------------- HIS ENTRANCE
  /** He comes in from `from` (a gate's top) to `to` (the floor), harmless and unharmed; returns how long it takes (s). 0: he is dead or gone, and nothing begins. */
  enter(ctx: SimContext, from: Vec3, to: Vec3): number {
    if (!this.admit(ctx) || this.dead) return 0;
    const K = B.entrance;
    this.clock = this.now = ctx.time;
    // whatever he was at is over, and everything he held goes back
    this.entrance = null;
    this.dropAttack();
    this.setAction('none', 0);
    this.squad?.turn?.drop(this.id, ctx.time);
    this.seated = this.pushing = this.topExit = this.waiting = this.seen = this.heard = false;
    this.dry = this.wanted = this.rushOwed = this.prog = this.cover = this.noReachSince = null;
    this.stim = this.bodyAt = this.farThrow = this.shoutIn = this.refused = null;
    this.endClimb();
    this.endFar();
    this.wish = { x: 0, z: 0 };
    this.walls = [];
    this.placed = true;
    this.entrance = { t: 0, landed: false, apex: K.apexes[0], yaw: yawToward(from, to) };
    this.leapFrom = { ...from };
    this.leapTo = this.entrySpot(ctx, to, from);
    // (the flight's own first frame puts him there)
    this.setAction('hop', K.flight);
    this.runLeap(ctx, false);
    this.vel = { x: 0, y: 0, z: 0 };
    this.setAction('none', 0);
    this.flourish = K.poise;
    this.yaw = this.wantYaw = this.entryYaw(ctx, this.entrance);
    this.refreshAnim();
    return K.poise + K.flight + K.settle;
  }
  /** The entrance is over in this very step: he stands where it would have set him down. Nothing happens if there is none. */
  skipEnter(ctx: SimContext): void {
    const e = this.entrance;
    if (!e) return;
    this.clock = this.now = ctx.time;
    // (landed already, he moves only if somebody is in him)
    const inHim = e.landed && this.bodyOn(ctx, this.pos, 0) !== null;
    if (!e.landed || inHim) {
      this.leapFrom = { ...this.pos };
      this.leapTo = this.entrySpot(ctx, this.leapTo ?? this.pos, this.pos);
      this.setAction('hop', B.entrance.flight);
      this.actionT = this.actionLen;
      this.runLeap(ctx, true);
    }
    this.endEntrance(ctx, e);
  }
  private runEntrance(ctx: SimContext, e: Entrance): void {
    const K = B.entrance, dt = ctx.dt, p = ctx.player;
    this.now = ctx.time;
    this.squad?.join(this);
    this.health.tick(dt);
    this.steer.clearOutputs();
    this.steer.tick(dt);
    if (p?.alive()) {
      this.playerWasAlive = true;
      this.prevPlayer = { ...p.pos }; // (however far he runs meanwhile, that is no respawn)
      this.lastLook.look(ctx.time);
    }
    e.t += dt;
    const air = e.t - K.poise, stood = air - K.flight;
    if (air < -1e-9) this.flourish = -air;
    else if (!e.landed) this.flyIn(ctx, e, air);
    else {
      this.actionT = stood;
      if (this.action === 'land' && stood >= K.land - 1e-9) this.setAction('none', 0);
      this.wantYaw = this.entryYaw(ctx, e);
      this.yaw = wrapAngle(this.yaw + clamp(angleDiff(this.yaw, this.wantYaw), -B.turnRate * dt, B.turnRate * dt));
    }
    if (this.entrance && stood >= K.settle - 1e-9) this.endEntrance(ctx, e);
    this.refreshAnim();
    this.tickAnim(ctx.time, dt);
  }
  /** One step of the flight. Its landing gives way to whoever walks onto it, up to the step he comes down. */
  private flyIn(ctx: SimContext, e: Entrance, air: number): void {
    const K = B.entrance;
    this.leapTo = this.entrySpot(ctx, this.leapTo!, this.pos);
    if (this.action !== 'hop') {
      const to = this.leapTo;
      e.apex = K.apexes.find((a) => this.arcClear(ctx, to, a, K.flight)) ?? K.apexes[0];
      this.flourish = 0;
      this.setAction('hop', K.flight);
      if (distXZ(this.pos, to) > 0.1) this.yaw = this.wantYaw = yawToward(this.pos, to);
      ctx.events.emit('jump', { id: this.id, pos: { ...this.pos }, kind: 'ground' });
    }
    this.actionT = Math.min(air, K.flight);
    const done = air >= K.flight - 1e-9;
    this.runLeap(ctx, done);
    if (!done) return;
    e.landed = true;
    if (this.grounded) ctx.events.emit('shake', { trauma: K.shake });
    else this.endEntrance(ctx, e); // (the spot became no footing in flight: he slides off it by the shared rule, like any leap)
  }
  private endEntrance(ctx: SimContext, e: Entrance): void {
    const p = ctx.player?.alive() ? ctx.player : null;
    this.yaw = this.wantYaw = this.entryYaw(ctx, e);
    this.entrance = null;
    this.leapFrom = this.leapTo = null;
    this.setAction('none', 0);
    this.vel = { x: 0, y: 0, z: 0 };
    if (p) {
      this.playerWasAlive = true;
      this.prevPlayer = { ...p.pos };
      this.lastLook.look(ctx.time);
      this.playerId = p.id;
    }
    this.becomeAlert(ctx, 'boss', p ? p.pos : null);
    this.flourish = 0; // (he has made his show)
    this.refreshAnim();
  }
  /** To the player; with none alive, or one exactly under him, the way he came. */
  private entryYaw(ctx: SimContext, e: Entrance): number {
    const p = ctx.player;
    return p?.alive() && distXZ(this.pos, p.pos) > 1e-3 ? yawToward(this.pos, p.pos) : e.yaw;
  }
  /** Who lives and stands at `at`, `room` m of air between the two included? The player counts at any height: he may come down there. */
  private bodyOn(ctx: SimContext, at: Vec3, room: number): Actor | null {
    for (const o of ctx.actors) {
      if (o === this || !o.alive() || (o !== ctx.player && Math.abs(o.pos.y - at.y) >= H)) continue;
      const b = o.bounds();
      if (distXZ(o.pos, at) < R + (b.max.x - b.min.x) / 2 + room - 1e-6) return o;
    }
    return null;
  }
  /** Ground at x / z near height `y` that his entrance may end on: his own side of every edge, inside his court, dry, room for his body. */
  private entryFooting(ctx: SimContext, x: number, z: number, y: number): Vec3 | null {
    if (!this.inCourt(x, z) || wrongSide(ctx.physics, this, x, z)) return null;
    let s = standable(ctx.physics, x, z, y, R, H);
    if (!s) {
      // (sloping ground: standable measures his box from its middle; stood on its highest corner he may have room)
      const g = ctx.physics.groundHeight(x, z, y + 1.5);
      if (g.solid || Math.abs(g.y - y) > 1.6 || !supportedAt(ctx.physics, { x, y: g.y, z }, x, z, R, H, AI.maxDrop)) return null;
      s = placeOnGround(ctx.physics, { x, y: g.y, z }, R);
      if (!ctx.physics.isFree(bodyBox({ pos: { x: s.x, y: s.y + 0.02, z: s.z }, radius: R, height: H - 0.05 }))) return null;
    }
    return this.tooDeep(ctx, s.x, s.z, s.y) ? null : s;
  }
  /** Where he comes down for `near`: there, if it is clear; beside whoever stands on it, or beside ground that will not do, the nearest spot that is
   *  (of two as near, the one toward `side`, where he comes from). Asked again of its own answer it changes nothing until somebody comes too close. */
  private entrySpot(ctx: SimContext, near: Vec3, side: Vec3): Vec3 {
    const K = B.entrance;
    const here = this.entryFooting(ctx, near.x, near.z, near.y);
    const who = this.bodyOn(ctx, near, K.room);
    if (here && !who) return here;
    const c = who ? who.pos : near;
    const w = who?.bounds();
    const first = w ? R + (w.max.x - w.min.x) / 2 + K.beside : 0.5;
    for (const more of [0, 0.5, 1, 1.5, 2.5, 3.5]) {
      let best: Vec3 | null = null;
      let bestD = Infinity;
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2;
        const q = this.entryFooting(ctx, c.x + Math.sin(a) * (first + more), c.z + Math.cos(a) * (first + more), near.y);
        if (!q || this.bodyOn(ctx, q, K.room)) continue;
        const d = distXZ(q, near) + 1e-3 * distXZ(q, side);
        if (d >= bestD) continue;
        // (not through a wall to the next room)
        if (here && !ctx.physics.lineOfSight({ x: here.x, y: here.y + CHEST, z: here.z }, { x: q.x, y: q.y + CHEST, z: q.z })) continue;
        best = q;
        bestD = d;
      }
      if (best) return best;
    }
    return here ?? placeOnGround(ctx.physics, { ...near }, R); // nowhere at all: as asked, and the bodies part by the shared separation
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
    this.perceive(ctx);
    this.heedYard(ctx);
    const respect = this.feelBerserk(ctx);
    if (this.shoutIn !== null && (this.shoutIn -= dt) <= 0) this.shout(ctx);
    if (this.action !== 'none') this.runAction(ctx);
    else if (this.comeOut(ctx)) this.cover = null;
    else if (playerAlive && standsBy(ctx.physics, this)) this.keepPost(ctx, ctx.player!);
    else if (this.comeIn(ctx)) this.cover = null;
    else if (this.returnToArena(ctx)) this.cover = null;
    else if (this.flourish > 0) {
      if (this.lastKnown) this.wantYaw = yawToward(this.pos, this.lastKnown);
    } else if (this.aware === 'unaware') this.idle(ctx);
    else if (this.aware === 'suspicious') this.investigate(ctx);
    else if (this.aware === 'searching') this.search(ctx);
    else if (respect !== 'none') this.giveGround(ctx, respect);
    else this.combat(ctx);
    this.wantYaw = this.farYaw(ctx) ?? this.wantYaw; // (whatever the above looked at; his legs go on as they were)
    if (this.action !== 'rush' && this.action !== 'leap' && this.action !== 'hop') this.integrate(ctx);
    if (!this.dead && (ctx.physics.inZone(this.bounds(), 'killVolume') || this.pos.y < ctx.level.bounds.min.y + 2)) {
      this.health.damage(this.health.hp);
      this.die(false, null);
    }
    // after this step's turn, so it is where he aims NOW
    this.rushAim = null;
    if (this.aiming()) {
      const { a, b, halfWidth } = this.laneAlong(ctx, this.yaw);
      this.rushAim = { a, b, halfWidth };
    }
    this.refreshAnim();
    this.tickAnim(ctx.time, dt);
  }

  // ---------------------------------------------------------------- not fighting
  private idle(ctx: SimContext): void {
    if (this.seated) {
      this.wantYaw = this.postYaw;
      return;
    }
    if (this.patrol) {
      if (this.patrolPause > 0) this.patrolPause -= ctx.dt;
      else if (this.goDown(ctx, this.patrol[this.patrolIdx])) return;
      else if (this.go(ctx, this.patrol[this.patrolIdx], B.walkSpeed, 0.4) !== 'moving') {
        this.patrolIdx = (this.patrolIdx + 1) % this.patrol.length;
        this.patrolPause = AI.patrolPause;
      }
      return;
    }
    if (distXZ(this.pos, this.post) > 0.4 || Math.abs(this.pos.y - this.post.y) > 1.2) {
      if (!this.goDown(ctx, this.post)) this.go(ctx, this.post, B.walkSpeed, 0.3);
      return;
    }
    this.wantYaw = this.postYaw;
    if (this.rests && Math.abs(angleDiff(this.yaw, this.postYaw)) < 0.05 && Math.hypot(this.vel.x, this.vel.z) < 0.05) this.seated = true;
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
    if (this.seated) {
      this.wantYaw = yawToward(this.pos, at);
      this.suspTime += ctx.dt;
      if (this.suspTime >= AI.sitStandAfter || this.bodyAt) this.standUp();
      return;
    }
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
    if (this.wayToKnown(ctx)) {
      this.arrived = false;
      this.followWay(ctx, B.chaseSpeed);
      return;
    }
    this.searchT += ctx.dt;
    if (this.arrived) this.lookAround(ctx.dt);
    else if (this.farThrow) this.startLook(); // he knows a direction and no place: he looks round from where he stands
    else if (this.go(ctx, this.lastKnown ?? this.post, NINJA.investigateSpeed, 0.8) !== 'moving') this.startLook();
    if (this.searchT >= NINJA.searchTime) this.becomeUnaware(ctx);
  }

  // ---------------------------------------------------------------- the fight
  private target(ctx: SimContext): Vec3 | null {
    const p = ctx.player;
    if (!p || !p.alive()) return null;
    if (this.seen || this.heard) return p.pos;
    return this.lastKnown && this.sinceSeen <= NINJA.trackGrace ? this.lastKnown : null;
  }
  /** The other berserkers of this fight (any group: turns are taken by the player's fight, not by the roster). */
  private partners(ctx: SimContext): BerserkerActor[] {
    return ctx.actors.filter((a): a is BerserkerActor => a instanceof BerserkerActor && a !== this && a.alive() && a.aware === 'alert' && distXZ(a.pos, this.pos) <= B.pair.within);
  }
  /** THE PAIR: may he open a tell now? Nobody else is attacking, and the last strike ended pair.gap ago. */
  private mayOpen(ctx: SimContext, partners: BerserkerActor[]): boolean {
    return !!this.squad?.turn || partners.every((o) => !o.attacking() && ctx.time >= o.strikeEnd + B.pair.gap - 1e-9);
  }

  private combat(ctx: SimContext): void {
    this.decideIn -= ctx.dt;
    const at = this.target(ctx);
    this.waiting = false;
    if (!at) {
      this.mine()?.releaseMelee(this.id);
      if (this.wayToKnown(ctx)) {
        this.followWay(ctx, B.chaseSpeed);
        return;
      }
      if (this.cover && ctx.time < this.cover.until) {
        this.go(ctx, this.cover.spot, B.chaseSpeed, 0.4);
        return;
      }
      const called = this.closingBand ? this.yardPrey(ctx) : null;
      if (called) {
        this.go(ctx, called.pos, B.chaseSpeed, Math.max(0.8, this.offAt(ctx) + 1)); // (the yard has called him: to the player himself, not to where he last saw him)
        return;
      }
      // (news too old to chase: he is alert only to a throw from beyond his sight, and stays where he is)
      if (this.lastKnown && (!this.farThrow || this.sinceSeen < LOSE_AFTER)) this.go(ctx, this.lastKnown, B.chaseSpeed, this.mayClose ? 0.8 : Math.max(0.8, this.offAt(ctx) + 1)); // (no place near him: he looks from outside)
      return;
    }
    const d = distXZ(this.pos, at);
    const dy = at.y - this.pos.y;
    const want = yawToward(this.pos, at);
    const shrine = this.atShrine(ctx, at);
    // a player outside his court beyond his reach is out of it too
    const outside = !this.inCourt(at.x, at.z, B.combo.range);
    // overhead, and no blow of his gets up there (a player no higher than the combo reaches costs no look at it)
    const over = dy > B.leapMaxRise || (dy > COMBO_HIGH && !this.chopReaches(ctx, at, d, dy));
    // out of his reach or his leap, up or down: by the stair, if there is one; he hides only where there is none
    const onWay = this.wayTo(ctx, at, at !== this.lastKnown, over);
    if (onWay && (over || -dy > B.leapMaxDrop)) {
      this.followWay(ctx, B.chaseSpeed);
      return;
    }
    if (!onWay && this.takeCover(ctx, at, shrine || outside || over)) return;
    const partners = this.partners(ctx);
    const myTurn = !shrine && this.mayOpen(ctx, partners);
    const turn = this.squad?.turn;
    // (one of a yard's last three comes on without a place; his turn he still asks for, in `start`)
    const closeIn = this.mayClose || !!drillOrder(this)?.last;
    // (without a place near the player: only a combo, at one who has come up to him and leaves him no way back)
    const cornered = !closeIn && d <= B.combo.start && !this.roomBehind(ctx, at);
    if (myTurn && !this.holdsBack(ctx) && (closeIn || cornered) && this.decideIn <= 0 && this.grounded && !this.topExit && !edgeBetween(ctx, this, ctx.player) && !this.offArena(ctx, this.pos)) {
      if (!cornered && B.springBack > 0 && ctx.time >= this.springAt && d < 4 && Math.abs(dy) <= AI.sameLevel && this.history.length >= 2 && !this.history.includes('rush') && this.spring(ctx, at)) return;
      // the rush after a spring back starts only while he is on the player's screen, and in a battle every rush does: out of view he
      // stands and waits for it outside one; in one he goes on below, to another attack or toward the player
      const shown = (!turn && this.rushOwed === null) || this.onScreen(ctx);
      if (!turn && !shown && ctx.time < this.rushOwed!) {
        this.wantYaw = want;
        return;
      }
      const kept = turn && this.wanted && this.fits(ctx, this.wanted, at, d, dy, shown, this.clearLine(ctx, at)) ? this.wanted : null;
      const a = cornered ? (this.fits(ctx, 'combo', at, d, dy, shown, this.clearLine(ctx, at)) ? 'combo' : null) : (kept ?? this.choose(ctx, at, d, dy, shown));
      if (turn) this.wanted = a;
      if (a) {
        this.wantYaw = want;
        if (Math.abs(angleDiff(this.yaw, want)) > deg(AI.aimDeg)) return; // he turns first: no tell off target
        if (this.start(ctx, a, at)) return;
        if (!turn) this.decideIn = 0.1; // the squad's slot or token is taken: ask again shortly
        else if (a !== 'combo') {
          this.waitTurn(ctx, at, d, null, this.closingBand); // (a turn is given only to one who asked in the step before: he asks on every step, from his ring)
          return;
        }
      }
    }
    if (onWay) {
      this.followWay(ctx, B.chaseSpeed); // (up there already, or nearly, and no blow fits from here)
      return;
    }
    if (!myTurn || !closeIn || dy > B.leapMaxRise) {
      this.waitTurn(ctx, at, d, partners.find((o) => o.attacking()) ?? partners[0] ?? null, this.closingBand);
      return;
    }
    const level = dy >= -AI.sameLevel && dy <= COMBO_HIGH; // (where the combo is of use)
    const near = level && d <= B.combo.stand + 0.3;
    // near enough, but through a wall: no blow gets there, so he goes on walking (round it; takeCover gives up)
    const walled = near && !this.clearLine(ctx, at);
    if (!near || walled) this.go(ctx, at, d > 5 ? B.chaseSpeed : 4.5, level && !walled ? B.combo.stand : 0.3);
    else if (turn) this.prog = null; // (he waits beside him for his turn: that is not being stuck)
    if (d <= 5 && !(walled && this.routeUntil > ctx.time)) this.wantYaw = want;
  }

  /** Nothing solid between his chest and a player at `at`. */
  private clearLine(ctx: SimContext, at: Vec3): boolean {
    return ctx.physics.lineOfSight({ x: this.pos.x, y: this.pos.y + CHEST, z: this.pos.z }, { x: at.x, y: at.y + 1.0, z: at.z });
  }
  /** Is `at` on a resume shrine's ground? (no attack starts at a player there) */
  private atShrine(ctx: SimContext, at: Vec3): boolean {
    return inShrineQuiet(ctx.level, at, B.shrine, 3);
  }
  /** Would a charge from here along `f` lead through the own boxes of a shrine that names them (his feet on the ground under the line, as he would run it)? */
  private chargeIntoQuiet(ctx: SimContext, f: Vec3): boolean {
    const own = (ctx.level.checkpoints ?? []).filter((c) => c.shrine && (c as ShrineQuiet).quiet);
    if (!own.length) return false;
    const boxed = { checkpoints: own } as unknown as Level;
    const at = { ...this.pos };
    for (let s = 0; s <= B.rush.maxDistance + 1e-9; s += 0.1) {
      const x = this.pos.x + f.x * s;
      const z = this.pos.z + f.z * s;
      const y = ctx.physics.groundHeight(x, z, at.y + MOVE.stepHeight + 0.05).y;
      if (y > at.y + MOVE.stepHeight + 0.05 || y < at.y - AI.rushDrop) return false; // (a bank or a lip: no charge goes past it)
      Object.assign(at, { x, y, z });
      if (inShrineQuiet(boxed, at, 0)) return true;
    }
    return false;
  }
  /**
   * HIGH GROUND IS NO FREE KILL: a player out of his reach (`barred`: too high or at a shrine; else no headway toward him
   * for cover.after s) is not stood under — he goes where that player cannot see him, or backs off when nothing hides him.
   */
  private takeCover(ctx: SimContext, at: Vec3, barred: boolean): boolean {
    const C = B.cover;
    if (!barred && (this.farMode || distXZ(this.pos, at) > FAR_ENTER) && this.farHolds(ctx, at)) {
      this.noReachSince = this.cover = null;
      return false;
    }
    if (!barred && !(this.prog && ctx.time - this.prog.t >= C.after)) {
      this.noReachSince = this.cover = null;
      return false;
    }
    this.noReachSince ??= barred ? ctx.time : ctx.time - C.after;
    // no way round what stands between them: he stops feeling the player through it, and so loses him
    if (!barred && !this.clearLine(ctx, at)) this.lostBehind = true;
    const wait = ctx.time - this.coveredAt <= C.memory ? C.again : C.after;
    if (ctx.time - this.noReachSince < wait) return false;
    this.waiting = true;
    this.mine()?.releaseMelee(this.id);
    if (!this.cover || ctx.time >= this.cover.until) this.cover = { spot: this.coverSpot(ctx, at) ?? { ...this.pos }, until: ctx.time + C.stay };
    this.coveredAt = ctx.time;
    if (this.go(ctx, this.cover.spot, B.chaseSpeed, 0.4) === 'arrived') this.wantYaw = yawToward(this.pos, at);
    return true;
  }
  /** The nearest standing place the player at `at` has no line to; else the farthest one from him within backOff m. */
  private coverSpot(ctx: SimContext, at: Vec3): Vec3 | null {
    const eye = { x: at.x, y: at.y + 1.5, z: at.z };
    let best: Vec3 | null = null;
    let bestScore = Infinity;
    for (const s of [2, 4, 7, 10, B.cover.reach])
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        const q = this.landable(ctx, this.pos.x + Math.sin(a) * s, this.pos.z + Math.cos(a) * s, this.pos.y);
        if (!q || !this.supported(ctx, this.pos, q.x, q.z, AI.maxDrop)) continue;
        const seen = ctx.physics.lineOfSight(eye, { x: q.x, y: q.y + CHEST, z: q.z }) || ctx.physics.lineOfSight(eye, { x: q.x, y: q.y + 0.4, z: q.z });
        const score = seen ? 1000 - Math.min(distXZ(q, at), B.cover.backOff) : s;
        if (score < bestScore) {
          bestScore = score;
          best = q;
        }
      }
    return best;
  }

  /** Waiting: pair.ringMin–ringMax out, never straight behind the player as the attacker sees him (a way out stays).
   *  `fast`: on his way in to that band he runs, whatever stands in it. */
  private waitTurn(ctx: SimContext, at: Vec3, d: number, attacker: Actor | null, fast = false): void {
    this.waiting = true;
    this.mine()?.releaseMelee(this.id);
    let bearing = Math.atan2(this.pos.x - at.x, this.pos.z - at.z);
    let turn = false;
    if (attacker) {
      const behind = Math.atan2(at.x - attacker.pos.x, at.z - attacker.pos.z);
      const off = angleDiff(behind, bearing);
      if (Math.abs(off) < deg(B.pair.behindDeg)) {
        // a stretch of the circle at a time, so the walk goes round him and not through
        const goal = behind + (off >= 0 ? 1 : -1) * deg(B.pair.behindDeg + 10);
        bearing += clamp(angleDiff(bearing, goal), -deg(35), deg(35));
        turn = true;
      }
    }
    const off = this.offAt(ctx); // (without a place near the player his ring lies outside the limit)
    const r = clamp(d, Math.max(B.pair.ringMin, off + 0.3), Math.max(B.pair.ringMax, off + 1.5));
    const pace = fast && d > r ? B.chaseSpeed : B.ringSpeed;
    if (turn || Math.abs(d - r) > 0.15) {
      const on = (yaw: number): Vec3 => ({ x: at.x + Math.sin(yaw) * r, y: this.pos.y, z: at.z + Math.cos(yaw) * r });
      const g = on(bearing);
      if (this.supported(ctx, this.pos, g.x, g.z, AI.maxDrop) && !this.offArena(ctx, g)) this.go(ctx, g, d > 9 ? B.chaseSpeed : pace, 0.2);
      else if (d > r) this.go(ctx, at, pace, r);
      else if (this.squad?.turn) {
        // no ground straight behind him: out to the side, never round behind the player
        const side = [0.6, -0.6, 1.2, -1.2].map((q) => on(bearing + q)).find((q) => this.supported(ctx, this.pos, q.x, q.z, AI.maxDrop) && !this.offArena(ctx, q));
        if (side) this.go(ctx, side, B.ringSpeed, 0.2);
        else this.prog = null;
      }
    } else if (this.squad?.turn) this.prog = null; // (he waits in his place: that is not being stuck)
    if (d < 9) this.wantYaw = yawToward(this.pos, at);
  }

  private onScreen(ctx: SimContext, p: Vec3 = this.pos): boolean {
    return !!ctx.player && inPlayerView(ctx, ctx.player as Actor & { yaw?: number }, { x: p.x, y: p.y + CHEST, z: p.z }, 42);
  }

  // ---------------------------------------------------------------- THE PLAYER'S BERSERK (shared/berserkRespect.ts)
  /** Once a step, before he decides anything: what the rule asks of him now. */
  private feelBerserk(ctx: SimContext): Respect {
    const rage = inBerserk(ctx.player);
    const r = this.respect.step(rage, rage && this.aware === 'alert' && !edgeBetween(ctx, this, ctx.player));
    if (r === 'none') {
      if (this.lastRespect !== 'none') this.respectCoolUntil = Math.max(this.respectCoolUntil, ctx.time + AI.respect.cool);
      this.unseenFor = 0;
      this.giveYaw = null;
    } else this.unseenFor = this.onScreen(ctx) ? 0 : this.unseenFor + ctx.dt;
    if (r !== 'away') this.brokeAway = false;
    // (one who breaks away does not stop to be startled: a player lost and found again within a step, by a long dash, would hold him `alertFlourish` s)
    else this.flourish = 0;
    return (this.lastRespect = r);
  }
  /** He opens no warning: the player is in Berserk, or was until a moment ago. */
  private holdsBack(ctx: SimContext): boolean {
    return this.lastRespect !== 'none' || ctx.time < this.respectCoolUntil - 1e-9;
  }
  /** WARY or AWAY, between two actions: back from the player, his face to him. Nowhere to go: he stands there and takes what comes. */
  private giveGround(ctx: SimContext, r: Respect): void {
    const K = AI.respect, keep = BERSERK_RESPECT.keep;
    this.waiting = true;
    this.wanted = this.rushOwed = null;
    this.prog = this.cover = this.noReachSince = null; // (giving ground is no failure to reach the player)
    this.endClimb();
    const own = this.mine();
    own?.releaseMelee(this.id);
    own?.turn?.drop(this.id, ctx.time);
    const at = this.target(ctx) ?? this.lastKnown;
    if (!at) return;
    this.wantYaw = yawToward(this.pos, at);
    if (!this.grounded || this.topExit) return;
    const d = distXZ(this.pos, at);
    const lost = this.unseenFor > K.lostAfter;
    if (r === 'away') {
      if (ctx.time >= this.breakAt && d < (this.brokeAway ? K.leapWithin : keep) && this.breakAway(ctx, at, d)) return;
      if (d < keep + K.slack || lost) this.giveStep(ctx, at, d < keep + K.slack ? 0 : deg(90), B.chaseSpeed, lost);
      return;
    }
    if (d >= keep && !lost) return;
    // the farther off he is, the more he circles; from `ring` out he does nothing else
    const drift = K.drift + (90 - K.drift) * clamp((d - K.ring + 1.5) / 1.5, 0, 1);
    this.giveStep(ctx, at, deg(drift), d < K.ring || lost ? BERSERK_RESPECT.giveGround : B.ringSpeed, lost);
  }
  /** Walk away from `at`, about `drift` (radians) to either side of straight away, over ground that stays open ahead. With an edge or a wall close
   *  behind him he goes along it to where there is room, a little toward the player if need be. `lost`: he is out of the player's view, and back into
   *  it comes first, sideways past the player too if that keeps out of his sword's reach. */
  private giveStep(ctx: SimContext, at: Vec3, drift: number, speed: number, lost: boolean): void {
    const K = AI.respect;
    const away = yawToward(at, this.pos);
    const behind = forwardFromYaw(away);
    // (the arena's line close behind him is an edge like any other)
    const cornered = this.openRun(ctx, away, K.cornered, true) < K.cornered || this.offArena(ctx, { x: this.pos.x + behind.x * K.cornered, y: this.pos.y, z: this.pos.z + behind.z * K.cornered });
    const look = cornered ? K.roomAhead : K.lookAhead;
    const back = (yaw: number) => {
      const c = Math.cos(angleDiff(away, yaw));
      if (c >= -0.2) return true;
      const f = forwardFromYaw(yaw);
      const past = segmentDistXZ(this.pos, { x: this.pos.x + f.x * K.lookAhead, y: this.pos.y, z: this.pos.z + f.z * K.lookAhead }, at);
      return ((cornered || lost) && c >= Math.cos(deg(K.flank)) && past >= K.clearOfPlayer) || (lost && c >= Math.cos(deg(K.lostFlank)) && past >= K.lostClear);
    };
    if (this.giveYaw === null || ctx.time >= this.giveUntil || !back(this.giveYaw) || this.openRun(ctx, this.giveYaw, 0.5, true) <= 0) {
      const last = this.giveYaw ?? away + (this.id % 2 ? drift : -drift);
      const off = this.offView(ctx, this.pos);
      let best: number | null = null;
      let bestScore = -Infinity;
      for (let k = 0; k < 16; k++) {
        const yaw = away + (k / 16) * Math.PI * 2;
        const run = back(yaw) ? this.openRun(ctx, yaw, look, true) : 0;
        if (run <= 0) continue;
        const f = forwardFromYaw(yaw);
        const near = Math.min(run, K.lookAhead); // (where he is in the player's view soon, not at the end of a long way)
        const p = { x: this.pos.x + f.x * near, y: this.pos.y, z: this.pos.z + f.z * near };
        if (this.offArena(ctx, p)) continue;
        const off0 = Math.abs(angleDiff(away, yaw)), on = Math.cos(angleDiff(last, yaw));
        let score = cornered ? 0.4 * Math.cos(off0) + (1.5 * run) / look + 0.6 * on : Math.cos(off0 - drift) + (0.6 * run) / look + 0.3 * on;
        if (this.onScreen(ctx, p)) score += lost ? 3 : 1.5;
        if (lost) score += 2 * (off - this.offView(ctx, p));
        if (score > bestScore) {
          bestScore = score;
          best = yaw;
        }
      }
      this.giveYaw = best;
      this.giveUntil = ctx.time + K.rethink;
    }
    if (this.giveYaw === null) return;
    // (from his full speed he needs three quarters of a metre to stop: with less than one open ahead he slows, so he never slides onto what is `keptOff`)
    const top = this.openRun(ctx, this.giveYaw, 1, true) < 1 ? Math.min(speed, BERSERK_RESPECT.giveGround) : speed;
    const f = forwardFromYaw(this.giveYaw), v = Math.min(top, walkerSpeed(ctx, this.pos, top) * this.variance.speed);
    this.wish = { x: f.x * v, z: f.z * v };
  }
  /** How far (radians, level) `p` lies off the middle of the player's view. */
  private offView(ctx: SimContext, p: Vec3): number {
    const he = ctx.player as (Actor & Partial<{ yaw: number; camera(): PlayerCamera | null }>) | null;
    if (!he) return 0;
    const cam = he.camera?.() ?? null;
    return Math.abs(angleDiff(cam ? cam.yaw : (he.yaw ?? 0), yawToward(cam ? cam.pos : he.pos, p)));
  }
  /** m (in half metres, up to `max`) along `yaw` that he may give ground over: footing all the way, no deep water, on his own side and nothing `keptOff`;
   *  `onFoot`: with room for his body too (a leap has its own look at that, arcClear). */
  private openRun(ctx: SimContext, yaw: number, max: number, onFoot: boolean): number {
    const f = forwardFromYaw(yaw);
    let from = this.pos;
    let run = 0;
    for (let s = 0.5; s <= max + 1e-9; s += 0.5) {
      const x = this.pos.x + f.x * s, z = this.pos.z + f.z * s;
      if (!this.supported(ctx, from, x, z, AI.maxDrop)) break;
      const y = ctx.physics.groundHeight(x, z, from.y + MOVE.stepHeight + 0.05).y;
      if (this.keptOff(ctx, { x, y, z })) break;
      if (onFoot && !ctx.physics.isFree(bodyBox({ pos: { x, y: Math.max(y, from.y) + 0.05, z }, radius: R * 0.95, height: H - 0.1 }))) break;
      from = { x, y, z };
      run = s;
    }
    return run;
  }
  /** Ground he does not give way onto: thick growth, a fort's gate, a shrine's (one he stands in already he may cross), and toward another group. */
  private keptOff(ctx: SimContext, p: Vec3): boolean {
    if (this.nearOtherGroup(ctx, p.x, p.z)) return true;
    const gate = (q: Vec3) => (ctx.level.forts ?? []).some((f) => f.gate && boxesOverlap(bodyBox({ pos: q, radius: R, height: H }), f.gate));
    return (this.inGrowth(ctx, p.x, p.y, p.z) && !this.inGrowth(ctx, this.pos.x, this.pos.y, this.pos.z)) || (gate(p) && !gate(this.pos)) || (this.atShrine(ctx, p) && !this.atShrine(ctx, this.pos));
  }
  /** Would x / z bring him within `posts` m of another group's post, or, where he is that near already, nearer to it? */
  private nearOtherGroup(ctx: SimContext, x: number, z: number): boolean {
    for (const e of ctx.level.spawns.enemies) {
      if (e.groupId === undefined || e.groupId === this.groupId) continue;
      const d = Math.hypot(e.pos.x - x, e.pos.z - z);
      if (d < AI.respect.posts && d < distXZ(e.pos, this.pos) - 1e-6) return true;
    }
    return false;
  }
  /** AWAY: his own leap (no strike, no rush after it) to the farthest spot he may stand on, in the player's view and the full distance off (the first
   *  one settles for less). Where there is none, as in a corner of his court: to the farthest there is, past the player and behind his camera too, if
   *  nothing stands between the two there: the player has only to turn round to see him. So too where the view has only a spot short of the full
   *  distance and there is one out of it at that distance, or `leapBetter` m farther off than the one in view. */
  private breakAway(ctx: SimContext, at: Vec3, d: number): boolean {
    const K = AI.respect, keep = BERSERK_RESPECT.keep;
    const away = yawToward(at, this.pos);
    const eye = { x: at.x, y: at.y + AI.eyeHeight, z: at.z };
    this.breakAt = ctx.time + K.leapRetry;
    let to: Vec3 | null = null;
    let best = -Infinity;
    for (const shown of [true, false]) {
      const least = shown ? Math.max(d + 0.5, this.brokeAway ? keep : K.leapLeast) : to ? Math.min(keep, best + K.leapBetter) : Math.max(d + K.leapGain, K.leapCorner);
      const ways = shown ? 24 : 48, less = shown ? 1 : 0.5; // (a corner leaves few spots: a finer look)
      for (let k = 0; k < ways; k++) {
        const yaw = away + ((k % 2 ? 1 : -1) * Math.ceil(k / 2) * Math.PI * 2) / ways;
        const f = forwardFromYaw(yaw);
        let open = -1; // (looked at only for a spot worth it)
        for (let len: number = K.leapMax; len >= K.leapMin; len -= less) {
          const x = this.pos.x + f.x * len, z = this.pos.z + f.z * len;
          const far = Math.hypot(x - at.x, z - at.z);
          if (far <= best || far < least) continue;
          if (segmentDistXZ(this.pos, { x, y: 0, z }, at) < Math.min(d - 1e-3, K.clearOfPlayer)) continue; // (not through him)
          if (open < 0) open = this.openRun(ctx, yaw, K.leapMax, false);
          if (open < len) continue;
          const spot = this.landable(ctx, x, z, this.pos.y);
          if (!spot || Math.abs(spot.y - this.pos.y) > AI.sameLevel) continue;
          if (shown ? !this.onScreen(ctx, spot) : !ctx.physics.lineOfSight(eye, { x: spot.x, y: spot.y + CHEST, z: spot.z })) continue;
          if (ctx.actors.some((o) => o !== this && o.alive() && distXZ(o.pos, spot) < R + 0.6 && Math.abs(o.pos.y - spot.y) < H)) continue;
          if (this.barredGround(ctx, spot) || this.atShrine(ctx, spot) || !this.arcClear(ctx, spot, AI.hopApex, AI.hopFlight)) continue;
          to = spot;
          best = far;
        }
      }
      if (to && best >= keep) break; // (a short one in view: is there a much better one out of it?)
    }
    if (!to) return false;
    this.brokeAway = true;
    this.breakAt = ctx.time + AI.hopFlight + (best >= keep ? K.leapAgain : K.leapOn);
    this.giveYaw = null;
    this.leapFrom = { ...this.pos };
    this.leapTo = to;
    this.yaw = this.wantYaw = yawToward(to, at);
    this.setAction('hop', AI.hopFlight);
    ctx.events.emit('jump', { id: this.id, pos: { ...this.pos }, kind: 'ground' });
    return true;
  }
  private spent(a: BerserkerAttack): boolean {
    return this.history[0] === a && (B.neverTwice || this.history[1] === a);
  }
  /** Can he make `a` at a player at `at` now? (his last attacks aside; `clear`: clearLine) */
  private fits(ctx: SimContext, a: BerserkerAttack, at: Vec3, d: number, dy: number, mayRush: boolean, clear: boolean): boolean {
    const level = Math.abs(dy) <= AI.sameLevel;
    // (upward it goes by what the blow reaches)
    if (a === 'combo') return dy >= -AI.sameLevel && dy <= COMBO_HIGH && d <= B.combo.start && clear;
    // the chop: a gap, a target above or below, or right in his face once the combo is spent
    if (a === 'chop') {
      if (!this.seen || d < (!level || this.spent('combo') ? 0 : B.chop.minRange) || d > B.chop.maxRange) return false;
      const land = this.chopLanding(ctx, at);
      // (none is begun that would come down under a player overhead, nor off his way up at one who hangs)
      return !!land && ((dy <= AI.sameLevel && !this.climb) || land.y + B.chop.band >= at.y - 1e-6);
    }
    return mayRush && level && clear && d >= (this.rushOwed !== null ? B.springRushMin : B.rush.minRange) && d <= B.rush.maxRange && this.laneClear(ctx, at) && !this.rushBarred(ctx, at) && this.laneReaches(ctx, at, d);
  }
  /** Has he a chop for a player at `at`, higher than his combo reaches? One he could begin now; or, from beyond its range, a floor at that player's
   *  feet for it to land on (he comes nearer first). A chop he has just made is none: he makes no move twice running. */
  private chopReaches(ctx: SimContext, at: Vec3, d: number, dy: number): boolean {
    if (this.spent('chop')) return false;
    if (d > B.chop.maxRange) return at.y - ctx.physics.groundHeight(at.x, at.z, at.y + 0.3).y <= B.chop.band;
    return this.fits(ctx, 'chop', at, d, dy, false, false);
  }
  private choose(ctx: SimContext, at: Vec3, d: number, dy: number, mayRush: boolean): BerserkerAttack | null {
    const clear = this.clearLine(ctx, at);
    const fits = (a: BerserkerAttack) => this.fits(ctx, a, at, d, dy, mayRush, clear);
    if (!this.spent('combo') && this.rushOwed === null && fits('combo')) return 'combo';
    const opts: BerserkerAttack[] = [];
    if (!this.spent('chop') && fits('chop')) opts.push('chop');
    if (!this.spent('rush') && fits('rush')) opts.push('rush', 'rush');
    // THE LESSON: a rush he can make comes first, until it is one of his last two attacks (so it opens every fight begun
    // from a distance, whatever his id's dice say)
    if (opts.includes('rush') && !this.history.includes('rush')) return 'rush';
    if (opts.length) return opts[Math.min(opts.length - 1, Math.floor(this.rng.next() * opts.length))];
    return fits('combo') ? 'combo' : null;
  }
  /** Would a rush begun now get to a player who stays at `at`? (the lane he would be shown, laneAlong) */
  private laneReaches(ctx: SimContext, at: Vec3, d: number): boolean {
    if (!B.rush.mustReach) return true;
    const lane = this.laneAlong(ctx, yawToward(this.pos, at));
    if (lane.run + lane.halfWidth >= d - 1e-6) return true;
    if (ctx.time - this.shortAt > 0.5) this.stats[lane.run < B.rush.maxDistance - 1e-6 ? 'shortGround' : 'shortFar']++;
    this.shortAt = ctx.time;
    return false;
  }
  /** The first 3 m of the lane walkable, and no other enemy standing in it. */
  private laneClear(ctx: SimContext, at: Vec3): boolean {
    const f = forwardFromYaw(yawToward(this.pos, at));
    // no thick growth between them (beyond him the run ends at its edge)
    for (let s = 0, d = distXZ(this.pos, at); s <= d + 0.5; s += 0.5) if (this.inGrowth(ctx, this.pos.x + f.x * s, this.pos.y, this.pos.z + f.z * s)) return false;
    const from = { ...this.pos };
    for (let s = 0.5; s <= 3; s += 0.5) {
      const x = this.pos.x + f.x * s;
      const z = this.pos.z + f.z * s;
      if (!this.supported(ctx, from, x, z, AI.rushDrop)) return false;
      const y = ctx.physics.groundHeight(x, z, from.y + MOVE.stepHeight + 0.05).y;
      if (!ctx.physics.isFree(bodyBox({ pos: { x, y: Math.max(y, from.y) + 0.05, z }, radius: R * 0.9, height: H - 0.1 }))) return false;
      from.x = x;
      from.y = y;
      from.z = z;
    }
    // nor across a resume shrine's ground
    const end = { x: this.pos.x + f.x * B.rush.maxDistance, y: this.pos.y, z: this.pos.z + f.z * B.rush.maxDistance };
    if (this.chargeIntoQuiet(ctx, f) || (ctx.level.checkpoints ?? []).some((c) => c.shrine && !(c as ShrineQuiet).quiet && segmentDistXZ(this.pos, end, c.pos) <= B.shrine && Math.abs(c.pos.y - this.pos.y) <= 3)) return false;
    for (const o of ctx.actors) {
      if (o === this || !o.alive() || o.faction !== this.faction || Math.abs(o.pos.y - this.pos.y) > H) continue;
      const dx = o.pos.x - this.pos.x;
      const dz = o.pos.z - this.pos.z;
      const along = dx * f.x + dz * f.z;
      if (along > 0 && along < B.rush.maxDistance + 0.5 && Math.abs(dx * f.z - dz * f.x) < R + 0.7) return false;
    }
    return true;
  }

  /** Squad admission (a slot clear of every mate's strike, a melee token; in a battle his turn, asked last), then the tell. */
  private start(ctx: SimContext, a: BerserkerAttack, at: Vec3): boolean {
    if (this.holdsBack(ctx) || !this.allowed(ctx, a, at)) return false;
    const sq = this.squad!;
    purgeStale(sq, ctx.actors);
    // each state lasts whole steps: the landing times are quantized per state
    const q = (len: number) => Math.ceil((len - 1e-9) / ctx.dt) * ctx.dt;
    const tell = B[a].telegraph;
    const t0 = ctx.time + q(tell);
    const times = a === 'chop' ? [t0 + q(B.chop.flight)] : a === 'combo' ? [t0, t0 + q(B.combo.active) + q(B.combo.gap - B.combo.active)] : [t0, t0 + 0.25, t0 + 0.5];
    this.echoes.release(sq);
    // no arrow of the squad lands within ARCHER.shotSpacing of his rush or chop (the archers read the same book)
    const book = a === 'combo' ? null : shotBookFor(sq);
    const last = a === 'rush' ? t0 + B.rush.maxDistance / B.rush.speed : times[0];
    // Keep these scheduling checks here until a battle pairs him with an archer. That battle must prove that refusals hold no turn,
    // cause no lull over 3 s, and never let two warnings overlap.
    if (book && !book.canLand(this.id, times[0], last, ARCHER.shotSpacing)) return false;
    if (!this.echoes.canAll(sq, times)) return false;
    // (a refusal leaves nothing behind: with a turn the token is always his)
    if (sq.turn && !sq.turn.ask(this.id, ctx.time, false, tell)) return false;
    if (!sq.requestMelee(this.id)) return false;
    // (the whole combo is one turn)
    sq.turn?.begin(this.id, ctx.time, (a === 'combo' ? times[1] + B.combo.active : last) + 0.1);
    this.wanted = null;
    this.echoes.reserve(sq, times);
    book?.reserve(this.id, times[0], last);
    this.attack = a;
    this.rushOwed = null;
    this.stats[a]++;
    if (a === 'combo' && at.y - this.pos.y > AI.sameLevel) this.stats.highCombos++;
    this.once = new HitOnce();
    this.swingIdx = 0;
    this.stepLeft = a === 'combo' ? B.combo.stepIn : 0;
    this.locked = false;
    this.prog = null;
    this.aimAt = { ...at };
    this.wantYaw = yawToward(this.pos, at);
    this.setAction('tell', tell);
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: this.tellKind(), duration: tell });
    return true;
  }
  private tellKind(): 'rush' | 'slam' | 'slash' {
    return this.attack === 'rush' ? 'rush' : this.attack === 'chop' ? 'slam' : 'slash';
  }

  private runAction(ctx: SimContext): void {
    this.actionT += ctx.dt;
    const done = this.actionT >= this.actionLen - 1e-9;
    let at = this.target(ctx) ?? this.lastKnown;
    switch (this.action) {
      case 'tell':
      case 'retell':
        if (ctx.level.battles) {
          if (wrongSide(ctx.physics, this, this.pos.x, this.pos.z)) {
            this.cancelStrike(); // (the edge has closed behind him: from out there he strikes nobody)
            break;
          }
          // the player across the edge: this one strike goes on, at where he last had him
          if (edgeBetween(ctx, this, ctx.player)) at = this.aimAt;
          else if (at) this.aimAt = { ...at };
        }
        if (at && !this.locked) this.wantYaw = yawToward(this.pos, at);
        if (this.attack === 'rush' && !this.locked && this.actionT >= this.actionLen - B.rush.lock - 1e-9) this.fixLane(ctx);
        if (this.attack === 'combo' && at) this.stepIn(ctx, at);
        if (!done) break;
        this.attackYaw = this.yaw;
        if (this.attack === 'rush') {
          this.setAction('rush', B.rush.maxDistance / B.rush.speed);
        } else if (this.attack === 'chop') this.takeOff(ctx, at ?? this.pos);
        else {
          this.once = new HitOnce();
          this.setAction('swing', B.combo.active);
          this.swing(ctx, true);
        }
        break;
      case 'rush':
        this.runRush(ctx);
        break;
      case 'leap':
      case 'hop':
        this.runLeap(ctx, done);
        break;
      case 'swing':
        this.swing(ctx, false);
        if (!done) break;
        // (the player across the edge, or himself off his own ground: the next swing gets no warning, and so is none)
        // (nor does he give one to a player in Berserk)
        if (++this.swingIdx >= B.combo.swings || this.holdsBack(ctx) || edgeBetween(ctx, this, ctx.player) || wrongSide(ctx.physics, this, this.pos.x, this.pos.z) || this.offArena(ctx, this.pos)) this.endStrike(ctx, 'recover', B.combo.recover);
        else {
          const len = B.combo.gap - B.combo.active;
          if (ctx.level.battles && at) this.aimAt = { ...at }; // (as this warning begins: the player may be across by the very next step)
          this.stepLeft = B.combo.stepIn;
          this.setAction('retell', len);
          ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: 'slash', duration: len });
        }
        break;
      case 'down':
        if (done) this.setAction('getUp', KNOCKDOWN.getUp);
        break;
      default: {
        if (!done) break;
        const was = this.action;
        this.setAction('none', 0);
        if (was === 'getUp') this.kdImmune = KNOCKDOWN.immunity;
        if (was === 'hurt') this.flinchImmune = B.flinchImmunity;
        if (was === 'recover' || was === 'stun') this.decideIn = (B.decideMin + this.rng.next() * (B.decideMax - B.decideMin)) * this.variance.cooldown;
      }
    }
  }
  /** The strike is over: slot and token go back, the partner's gap starts, his opening begins. */
  private endStrike(ctx: SimContext, to: 'recover' | 'stun', len: number): void {
    if (this.attack) this.history = [this.attack, ...this.history].slice(0, 2);
    this.strikeEnd = ctx.time;
    this.releaseClaims();
    this.vel = { x: 0, y: 0, z: 0 };
    this.setAction(to, len);
  }
  /** An attack cut short (a heavy hit, death, a lost target): everything it holds goes back. */
  private dropAttack(): void {
    if (this.striking()) this.strikeEnd = this.now;
    this.settleWarning();
    this.releaseClaims();
    if (this.action !== 'none' && this.action !== 'down' && this.action !== 'getUp') this.setAction('none', 0);
    this.attack = this.aimAt = null;
    this.rushFrom = this.leapFrom = this.leapTo = null;
  }
  /** Give back his strike slots, his melee token and his place in the squad's shot book. */
  private releaseClaims(): void {
    const own = this.mine();
    this.echoes.release(own);
    if (!own) return;
    own.releaseMelee(this.id);
    shotBookFor(own).cancel(this.id);
  }
  private setAction(a: BerserkerAction, len: number): void {
    if (a !== 'rush' && a !== 'leap') {
      this.settleWarning();
      this.locked = false;
    }
    this.action = a;
    this.actionT = 0;
    this.actionLen = len;
    if (a === 'none') this.attack = null;
    this.settleTurn();
  }
  private standUp(): void {
    if (!this.seated) return;
    this.seated = false;
    this.flourish = 0;
    this.setAction('standUp', B.sitStandUp);
  }
  /** One strike's contact: once per target, and on the player through the squad's contact gate. Every strike was warned of, so it counts across a
   *  battle's edge too; but only from his own side of it. */
  private contact(ctx: SimContext, t: Actor): boolean {
    if (wrongSide(ctx.physics, this, this.pos.x, this.pos.z) || !this.once.first(t.id)) return false;
    if (t !== ctx.player || !this.squad) return true;
    if (!contactAllowed(this.squad, this.id, ctx.time, ctx)) return false;
    noteContact(this.squad, this.id, ctx.time, this);
    return true;
  }

  // ---------------------------------------------------------------- COMBO
  /** The step into each swing: front-loaded, then planted (integrate walks it, so walls, drops and bodies stop it). */
  private stepIn(ctx: SimContext, at: Vec3): void {
    const d = distXZ(this.pos, at);
    if (this.stepLeft <= 0 || d <= B.combo.stand) return;
    if (this.onWaiter(ctx, this.pos.x + ((at.x - this.pos.x) / d) * 0.1, this.pos.z + ((at.z - this.pos.z) / d) * 0.1)) return;
    const v = Math.min(B.combo.stepSpeed * (0.35 + 0.65 * (this.stepLeft / B.combo.stepIn)), (d - B.combo.stand) / ctx.dt);
    this.wish = { x: ((at.x - this.pos.x) / d) * v, z: ((at.z - this.pos.z) / d) * v };
    this.stepLeft -= v * ctx.dt;
  }
  wedge(): Wedge {
    const yaw = this.action === 'swing' ? this.attackYaw : this.yaw;
    return { ...facingWedge({ x: this.pos.x, y: this.pos.y + CHEST, z: this.pos.z }, yaw, B.combo.range, B.combo.arcDeg, 0), yMin: this.pos.y - 0.2, yMax: this.pos.y + H };
  }
  private swing(ctx: SimContext, first: boolean): void {
    const w = this.wedge();
    if (first) ctx.events.emit('swipe', { ownerId: this.id, pos: { ...w.center }, dir: { ...w.dir }, planeNormal: swipePlaneNormal(w.dir, this.swingIdx % 2 ? -25 : 25), radius: w.radius, arc: w.arc, comboIndex: this.swingIdx, air: false });
    for (const t of targetsInWedge(ctx, w, hostileTo(this.faction))) if (this.contact(ctx, t)) deliverHit(ctx, t, makeHit(this, t, { kind: 'enemySlash', damage: B.combo.damage, knockback: B.combo.knockback }));
  }

  // ---------------------------------------------------------------- RUSH
  /**
   * His line is fixed (as he starts to run, like the King's): from here he neither turns nor is shoved, and the lane published now is
   * exactly the ground the run can hurt — his body and the player's at the sides and both ends (contract 'rushLane').
   */
  private fixLane(ctx: SimContext): void {
    this.locked = true;
    this.attackYaw = this.wantYaw = this.yaw;
    this.vel = { x: 0, y: this.vel.y, z: 0 };
    const lane = this.laneAlong(ctx, this.yaw);
    this.rushLeft = lane.run;
    this.lane = lane;
    this.rushFrom = { ...this.pos };
    // the run's first step comes one step after the tell's last
    const dangerStart = (Math.max(0, Math.ceil((this.actionLen - this.actionT - 1e-9) / ctx.dt)) + 1) * ctx.dt;
    const tellId = this.openWarning(ctx);
    ctx.events.emit('groundTell', { ownerId: this.id, kind: 'rushLane', a: lane.a, b: lane.b, halfWidth: lane.halfWidth, startTime: ctx.time, dangerStart, duration: dangerStart + this.rushLeft / B.rush.speed + ctx.dt, tellId, litEvent: true });
  }
  /**
   * The ground a rush along `yaw` from here would hurt: how far he would get (`run`: to a lip, water or thick growth, or a
   * hand's breadth into whatever stops him) and its rectangle, his body and the player's included. ONE function for the lane
   * he will be held to and for the one shown while he still turns (view().rushAim), so the two never disagree.
   * THE ARENA CUTS IT SHORT AND DOES NOT BAR IT: a lane that would end beyond the line ends at it, whatever lies farther on. `exact` false: only whether it is barred is asked, so
   * the line itself is not looked for.
   */
  private laneAlong(ctx: SimContext, yaw: number, from = this.pos, exact = true): { a: Vec3; b: Vec3; halfWidth: number; run: number; barred: boolean } {
    const f = forwardFromYaw(yaw);
    let len = 0;
    let barred = false; // (in a battle: its edge or deep water is what ends it)
    const at = { ...from };
    while (len < B.rush.maxDistance - 1e-9) {
      const x = from.x + f.x * (len + 0.1);
      const z = from.z + f.z * (len + 0.1);
      if (!this.supported(ctx, at, x, z, AI.rushDrop) || this.inGrowth(ctx, x, at.y, z) || this.onWaiter(ctx, x, z)) {
        barred = !!this.squad?.turn && (!!this.steer.closed?.(at, x, z) || hazardFor(ctx.physics, { x, y: at.y, z }, R, H) || this.tooDeep(ctx, x, z, ctx.physics.groundHeight(x, z, at.y + MOVE.stepHeight + 0.05).y) || waterTooDeep(ctx.physics, x, at.y + MOVE.stepHeight + 0.05, z, ENEMY_WADE_DEPTH));
        break;
      }
      const y = Math.max(ctx.physics.groundHeight(x, z, at.y + MOVE.stepHeight + 0.05).y, at.y - AI.rushDrop);
      if (!ctx.physics.isFree(bodyBox({ pos: { x, y: y + 0.05, z }, radius: R * 0.98, height: H - 0.1 }))) {
        len += 0.5;
        break;
      }
      at.x = x;
      at.y = y;
      at.z = z;
      len += 0.1;
    }
    let run = Math.min(len, B.rush.maxDistance);
    const inside = (s: number) => inArena(ctx.physics, this, from.x + f.x * s, from.z + f.z * s, at.y);
    if (!inside(run) && inArena(ctx.physics, this, from.x, from.z, from.y)) {
      this.stats.arenaCuts++;
      barred = false;
      if (exact) {
        let lo = 0, hi = run;
        for (let k = 0; k < 7; k++) {
          const mid = (lo + hi) / 2;
          if (inside(mid)) lo = mid;
          else hi = mid;
        }
        run = lo;
        // (and the floor there, not where he would have got to)
        at.y = from.y;
        for (let s = 0.1; s <= run + 1e-9; s += 0.1) at.y = Math.max(ctx.physics.groundHeight(from.x + f.x * s, from.z + f.z * s, at.y + MOVE.stepHeight + 0.05).y, at.y - AI.rushDrop);
      }
    }
    const halfWidth = R + B.rush.contactMargin + BODY_SIZE.player.radius;
    return {
      a: { x: from.x - f.x * halfWidth, y: from.y, z: from.z - f.z * halfWidth },
      b: { x: from.x + f.x * (run + halfWidth), y: at.y, z: from.z + f.z * (run + halfWidth) },
      halfWidth,
      run,
      barred,
    };
  }
  /** Inside the lane he published (contract: every target hurt stands in it, though a graze may nudge him off its middle). */
  private inLane(p: Vec3): boolean {
    const l = this.lane;
    if (!l) return false;
    const f = forwardFromYaw(this.attackYaw);
    const along = (p.x - l.a.x) * f.x + (p.z - l.a.z) * f.z;
    return along >= -1e-6 && along <= l.run + 2 * l.halfWidth + 1e-6 && Math.abs((p.x - l.a.x) * f.z - (p.z - l.a.z) * f.x) <= l.halfWidth + 1e-6;
  }
  private runRush(ctx: SimContext): void {
    const f = forwardFromYaw(this.attackYaw);
    const step = Math.min(B.rush.speed * ctx.dt, this.rushLeft);
    const spent = step <= 1e-6;
    if (spent || !this.supported(ctx, this.pos, this.pos.x + f.x * step, this.pos.z + f.z * step, AI.rushDrop) || this.onWaiter(ctx, this.pos.x + f.x * step, this.pos.z + f.z * step)) {
      // his run is spent, or a lip / water ahead: he stops short (at the very first step his lane never lit: it is called off)
      // (was it the edge? asked of the very step refused; a lane it left no length has none, so there as laneAlong looks, 0.1 m on)
      const ahead = spent ? 0.1 : step;
      this.rushStopped(ctx, !!this.steer.closed?.(this.pos, this.pos.x + f.x * ahead, this.pos.z + f.z * ahead));
      return;
    }
    // nor over the arena's line: his lane ends there already, so this is for one that has moved since
    if (!inArena(ctx.physics, this, this.pos.x + f.x * step, this.pos.z + f.z * step, this.pos.y) && inArena(ctx.physics, this, this.pos.x, this.pos.z, this.pos.y)) {
      this.stats.arenaCuts++;
      this.rushStopped(ctx, !this.groundWarning?.lit);
      return;
    }
    const start = { ...this.pos };
    const body: Body = { pos: this.pos, vel: { x: (f.x * step) / ctx.dt, y: -0.5, z: (f.z * step) / ctx.dt }, radius: R, height: H };
    const c = ctx.physics.moveAndCollide(body, ctx.dt, { wasGrounded: true, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
    this.grounded = c.grounded;
    this.rushLeft -= step;
    // he never slides out of his lane: a glance off something hard ends the run where he last stood on the line
    const aside = Math.abs((this.pos.x - start.x) * f.z - (this.pos.z - start.z) * f.x);
    // (nor a hair's breadth over a battle's edge: what he hurts below he hurts from here)
    const overEdge = !!this.steer.closed?.(start, this.pos.x, this.pos.z);
    if (aside > 0.02 || overEdge) this.pos = { ...start };
    const went = (this.pos.x - start.x) * f.x + (this.pos.z - start.z) * f.z;
    // he can hurt from the first step that takes him anywhere: one blocked outright (a gate shut against him) never lights
    // the lane, hurts nobody, and it is called off as he stops
    if (went > 1e-3) this.lightWarning();
    const running = this.groundWarning?.lit === true;
    this.vel = { x: (this.pos.x - start.x) / ctx.dt, y: 0, z: (this.pos.z - start.z) / ctx.dt };
    // BODY CONTACT: his footprint swept along this step (the King's rule)
    const reach = R + B.rush.contactMargin;
    const a = { x: start.x, y: start.y + 1, z: start.z };
    const b = { x: this.pos.x, y: this.pos.y + 1, z: this.pos.z };
    for (const t of running ? targetsInCapsule(ctx, a, b, reach + 0.6, hostileTo(this.faction)) : []) {
      const tb = t.bounds();
      if (segmentDistXZ(start, this.pos, t.pos) > reach + (tb.max.x - tb.min.x) / 2 + 1e-6) continue;
      if (tb.max.y < this.pos.y - 0.05 || tb.min.y > this.pos.y + H || !this.inLane(t.pos) || !this.contact(ctx, t)) continue;
      const side = rightFromYaw(this.attackYaw);
      const s = (t.pos.x - this.pos.x) * side.x + (t.pos.z - this.pos.z) * side.z >= 0 ? 1 : -1;
      const k = B.rush.knockback;
      const hit: MechanicsHitInfo = { ...makeHit(this, t, { kind: 'enemyRush', damage: B.rush.damage, heavy: true, knockback: 0 }), knockback: { x: f.x * k + side.x * s * 4, y: k * 0.3, z: f.z * k + side.z * s * 4 } };
      deliverHit(ctx, t, hit);
    }
    if (this.dead || this.action !== 'rush') return;
    if (went >= step * 0.5) return;
    // turned aside over the edge before his lane ever lit: he never ran, so nothing stuns him, however tall what turned him
    if (overEdge && !this.groundWarning?.lit) {
      this.cancelStrike();
      return;
    }
    // whatever tall thing stops him stuns him, square on or clipped at a shoulder (the King's rule)
    const wall = c.walls.find((w) => w.normal.x * f.x + w.normal.z * f.z < -0.05);
    const top = !wall ? -Infinity : wall.solid ? wall.solid.box.max.y : ctx.physics.terrainHeight(this.pos.x + f.x * (R + 1), this.pos.z + f.z * (R + 1));
    if (wall && top - this.pos.y >= AI.rushWall) {
      this.stats.wallStuns++;
      ctx.events.emit('shake', { trauma: 0.35 });
      ctx.events.emit('wallContact', { id: this.id, pos: { x: this.pos.x + f.x * R, y: this.pos.y + CHEST, z: this.pos.z + f.z * R }, normal: { ...wall.normal } });
      this.endStrike(ctx, 'stun', B.rush.wallStun);
    } else this.rushStopped(ctx, overEdge);
  }

  // ---------------------------------------------------------------- LEAPS (the chop, and the plain leap down)
  private arc(f: number, apex: number): Vec3 {
    return arcPoint(this.leapFrom!, this.leapTo!, f, apex);
  }
  /** Every frame of a leap lasting `flight` s, and halfway between them, clear of solids with his whole body. */
  private arcClear(ctx: SimContext, to: Vec3, apex: number, flight: number): boolean {
    const n = Math.ceil(flight / FIXED_DT) * 2;
    for (let k = 1; k <= n; k++) {
      const p = arcPoint(this.pos, to, k / n, apex);
      if (this.steer.closed?.(this.pos, p.x, p.z) || this.onWaiter(ctx, p.x, p.z)) return false; // (nor over ground beyond a battle's edge, nor onto one who stands by)
      if (!ctx.physics.isFree(bodyBox({ pos: { x: p.x, y: p.y + 0.05, z: p.z }, radius: R, height: H - 0.05 }))) return false;
    }
    return true;
  }
  private landable(ctx: SimContext, x: number, z: number, y: number): Vec3 | null {
    const s = standable(ctx.physics, x, z, y, R, H);
    return s && !this.steer.closed?.(this.pos, s.x, s.z) && this.inCourt(s.x, s.z) && s.y - this.pos.y <= B.leapMaxRise && this.pos.y - s.y <= B.leapMaxDrop && !this.tooDeep(ctx, s.x, s.z, s.y) && !this.offArena(ctx, s) ? s : null;
  }
  /** Where a chop at `at` lands: at the player's own feet, else short of him on the same line; null when nothing will do. */
  private chopLanding(ctx: SimContext, at: Vec3): Vec3 | null {
    if (this.inGrowth(ctx, this.pos.x, this.pos.y, this.pos.z)) return null;
    const g = ctx.physics.groundHeight(at.x, at.z, at.y + 0.3).y; // under him, if he is in the air
    const d = distXZ(this.pos, at);
    for (const back of [0, 0.7, 1.4]) {
      if (back > 0 && back > d - 0.5) break;
      const f = d > 1e-3 ? 1 - back / d : 1;
      const s = this.landable(ctx, this.pos.x + (at.x - this.pos.x) * f, this.pos.z + (at.z - this.pos.z) * f, g);
      if (s && Math.abs(s.y - g) <= 0.6 && !this.inGrowth(ctx, s.x, s.y, s.z) && this.arcClear(ctx, s, B.chop.apex, B.chop.flight)) return s;
    }
    return null;
  }
  private takeOff(ctx: SimContext, at: Vec3): void {
    const d = distXZ(this.pos, at);
    const k = d > B.chop.maxRange ? B.chop.maxRange / d : 1; // he ran out of range during the tell: as far as he leaps
    const land = this.chopLanding(ctx, { x: this.pos.x + (at.x - this.pos.x) * k, y: at.y, z: this.pos.z + (at.z - this.pos.z) * k });
    if (!land) {
      if (edgeBetween(ctx, this, ctx.player) || this.edgeOnWay(at)) this.cancelStrike(); // the edge leaves him no landing
      else this.endStrike(ctx, 'recover', B.combo.recover); // nowhere to land: he stumbles, open
      return;
    }
    this.leapFrom = { ...this.pos };
    this.leapTo = land;
    if (distXZ(this.pos, land) > 0.1) this.yaw = this.attackYaw = this.wantYaw = yawToward(this.pos, land);
    this.setAction('leap', B.chop.flight);
    ctx.events.emit('dropStart', { ownerId: this.id, from: { ...this.pos }, to: { ...land }, duration: B.chop.flight, radius: B.chop.radius });
    const id = this.openWarning(ctx);
    // (the flight's clock starts on the next step: the King's lower bound for the landing tick)
    const dangerStart = ctx.dt + B.chop.flight - FIXED_DT;
    ctx.events.emit('groundTell', { ownerId: this.id, kind: 'landing', a: { ...land }, radius: BERSERKER_CHOP_REACH, duration: dangerStart + AI.chopLit, startTime: ctx.time, tellId: id, dangerStart, litEvent: true });
    ctx.events.emit('jump', { id: this.id, pos: { ...this.pos }, kind: 'ground' });
  }
  /** Open this attack's announced ground warning; it is called off on the very tick the player dies. */
  private openWarning(ctx: SimContext): number {
    this.settleWarning();
    const id = nextTellId(ctx.physics, this.id);
    this.groundWarning = { id, events: ctx.events, off: ctx.events.on('playerDied', () => this.settleWarning()), lit: false };
    return id;
  }
  /** The tick it can first hurt, before any damage check. */
  private lightWarning(): void {
    const g = this.groundWarning;
    if (!g || g.lit) return;
    g.lit = true;
    g.events.emit('groundTellLit', { ownerId: this.id, tellId: g.id });
  }
  /** Retire it once: called off if it never lit, ended if it did. */
  private settleWarning(): void {
    const g = this.groundWarning;
    if (!g) return;
    this.groundWarning = null;
    g.off();
    g.events.emit(g.lit ? 'groundTellEnd' : 'groundTellCancel', { ownerId: this.id, tellId: g.id });
  }
  private runLeap(ctx: SimContext, done: boolean): void {
    const chop = this.action === 'leap';
    const e = this.entrance; // (it comes in from outside the edge, and to a spot already looked at: nothing on the way stops it)
    const prev = { ...this.pos };
    const next = this.arc(clamp(this.actionT / this.actionLen, 0, 1), chop ? B.chop.apex : e ? e.apex : AI.hopApex);
    this.grounded = false;
    if (!e && (this.steer.closed?.(prev, next.x, next.z) || this.onWaiter(ctx, next.x, next.z))) {
      this.cancelStrike(); // the edge closed in mid-flight: he drops here, no landing, no strike
      return;
    }
    if (!e && !ctx.physics.isFree(bodyBox({ pos: { x: next.x, y: next.y + 0.05, z: next.z }, radius: R, height: H - 0.05 }))) {
      // If a gate closes mid-flight, drop here without striking or emitting a landing beyond it.
      this.leapFrom = this.leapTo = null;
      this.vel = { x: 0, y: 0, z: 0 };
      if (chop) this.endStrike(ctx, 'recover', B.chop.recover);
      else this.setAction('none', 0);
      return;
    }
    this.pos = next;
    this.vel = { x: (next.x - prev.x) / ctx.dt, y: (next.y - prev.y) / ctx.dt, z: (next.z - prev.z) / ctx.dt };
    if (!done) return;
    const at = { ...this.leapTo! };
    this.pos = { ...at };
    this.leapFrom = this.leapTo = null;
    this.vel = { x: 0, y: 0, z: 0 };
    if (arriveOnCap(ctx.physics, at.x, at.y, at.z, R, H)) {
      // the spot became no footing in flight: no strike, he falls and slides off by the shared rule
      if (chop) this.endStrike(ctx, 'recover', B.chop.recover);
      else this.setAction('none', 0);
      return;
    }
    this.grounded = true;
    ctx.events.emit('land', { id: this.id, pos: { ...at }, impact: chop || e ? 12 : 8 });
    if (!chop) {
      this.prog = null;
      this.setAction('land', e ? B.entrance.land : AI.hopRecover);
      return;
    }
    this.lightWarning();
    for (const t of targetsInRing(ctx, at, B.chop.radius / 2, B.chop.radius, B.chop.band, hostileTo(this.faction)))
      if (this.contact(ctx, t)) deliverHit(ctx, t, makeHit(this, t, { kind: 'enemySlash', damage: B.chop.damage, heavy: true, knockback: B.chop.knockback, from: at }));
    this.settleWarning();
    ctx.events.emit('shake', { trauma: 0.4 });
    this.endStrike(ctx, 'recover', B.chop.recover);
  }
  /** Is a body of his at x / z (feet `y`) in thick growth? He neither rushes nor leaps from it or into it. Every thicket
   *  counts, and all DENSE GROWTH (shared denseDepth: a dense thicket, or a hunt's ground off its trails). */
  private inGrowth(ctx: SimContext, x: number, y: number, z: number): boolean {
    return ctx.physics.inZone(bodyBox({ pos: { x, y: y + 0.05, z }, radius: R, height: H }), 'thicket') || denseDepth(ctx, { x, y, z }) > 0;
  }
  /** Ground he never springs onto: thick growth, or in a fort's gate (on the way or at the end). */
  private barredGround(ctx: SimContext, to: Vec3): boolean {
    for (let k = 1; k <= 4; k++) {
      const p = { x: this.pos.x + ((to.x - this.pos.x) * k) / 4, y: to.y, z: this.pos.z + ((to.z - this.pos.z) * k) / 4 };
      const body = bodyBox({ pos: p, radius: R, height: H });
      if (this.inGrowth(ctx, p.x, p.y, p.z) || (ctx.level.forts ?? []).some((f) => f.gate && boxesOverlap(body, f.gate))) return true;
    }
    return false;
  }
  /** Spring back from a player in his face to rushing distance (no strike), still facing him; false when nowhere is clear. */
  private spring(ctx: SimContext, at: Vec3): boolean {
    const away = yawToward(at, this.pos);
    let to: Vec3 | null = null;
    for (const turn of [0, 25, -25, 50, -50, 75, -75]) {
      const y = away + deg(turn);
      const x = at.x + Math.sin(y) * B.springBack;
      const z = at.z + Math.cos(y) * B.springBack;
      const spot = this.landable(ctx, x, z, this.pos.y);
      if (!spot || Math.abs(spot.y - this.pos.y) > AI.sameLevel || !this.arcClear(ctx, spot, AI.hopApex, AI.hopFlight)) continue;
      if (ctx.actors.some((o) => o !== this && o.alive() && distXZ(o.pos, spot) < R + 0.6 && Math.abs(o.pos.y - spot.y) < H)) continue;
      if (this.barredGround(ctx, spot) || this.atShrine(ctx, spot) || this.rushBarred(ctx, at, spot)) continue;
      // he likes the side from which something hard stands behind the player: who steps aside sees him run into it
      const stun = this.runsIntoWall(ctx, spot, at);
      if (!to || stun) to = spot;
      if (stun) break;
    }
    if (!to) return false;
    this.springAt = ctx.time + B.springEvery;
    this.rushOwed = ctx.time + AI.hopFlight + B.springWait;
    this.stats.springs++;
    this.leapFrom = { ...this.pos };
    this.leapTo = to;
    this.yaw = this.wantYaw = yawToward(to, at);
    this.setAction('hop', AI.hopFlight);
    ctx.events.emit('jump', { id: this.id, pos: { ...this.pos }, kind: 'ground' });
    return true;
  }
  /** Would a rush from `from` through a player at `at` who steps aside end on a face tall enough to stun him? */
  private runsIntoWall(ctx: SimContext, from: Vec3, at: Vec3): boolean {
    const d = distXZ(from, at);
    if (d < 1) return false;
    const k = (B.rush.maxDistance + R) / d;
    const hit = ctx.physics.raycast({ x: from.x, y: from.y + 1, z: from.z }, { x: from.x + (at.x - from.x) * k, y: from.y + 1, z: from.z + (at.z - from.z) * k });
    return !!hit?.solid && hit.solid.box.max.y - from.y >= AI.rushWall && hit.t * (B.rush.maxDistance + R) > d + R;
  }
  /** Leap down toward `goal` from a place walking cannot leave: the landing nearest the goal, clear of every body. */
  private hopDown(ctx: SimContext, goal: Vec3): boolean {
    if (ctx.time < this.hopTryAt || !this.grounded) return false;
    this.hopTryAt = ctx.time + 0.4;
    let best: Vec3 | null = null;
    let bestD = Infinity;
    const base = yawToward(this.pos, goal);
    for (let k = 0; k < 12; k++)
      for (const s of [1.2, 1.8, 2.6, 3.6, 5]) {
        const y = base + (k / 12) * Math.PI * 2;
        const x = this.pos.x + Math.sin(y) * s;
        const z = this.pos.z + Math.cos(y) * s;
        const g = ctx.physics.groundHeight(x, z, this.pos.y + 0.3).y;
        if (!Number.isFinite(g) || this.pos.y - g < 0.5) continue;
        const d = Math.hypot(x - goal.x, z - goal.z) + Math.abs(g - goal.y);
        if (d >= bestD) continue;
        const spot = this.landable(ctx, x, z, g);
        if (!spot || ctx.actors.some((o) => o !== this && o.alive() && distXZ(o.pos, spot) < R + 0.6 && Math.abs(o.pos.y - spot.y) < H)) continue;
        if (!this.arcClear(ctx, spot, AI.hopApex, AI.hopFlight)) continue;
        best = spot;
        bestD = d;
      }
    if (!best) return false;
    this.stats.hops++;
    this.leapFrom = { ...this.pos };
    this.leapTo = best;
    this.yaw = this.wantYaw = yawToward(this.pos, best);
    this.setAction('hop', AI.hopFlight);
    ctx.events.emit('jump', { id: this.id, pos: { ...this.pos }, kind: 'ground' });
    return true;
  }

  // ---------------------------------------------------------------- on foot
  private tooDeep(ctx: SimContext, x: number, z: number, y: number): boolean {
    const w = ctx.physics.waterAt(x, z);
    return !!w && w.surfaceY - Math.max(y, w.surfaceY - w.depth) > AI.wade;
  }
  /** Is x / z inside his court with his whole body, `beyond` m of grace added? (true for one with no court) */
  private inCourt(x: number, z: number, beyond = 0): boolean {
    const c = this.court;
    const m = R - beyond;
    return !c || (x >= c.min.x + m && x <= c.max.x - m && z >= c.min.z + m && z <= c.max.z - m);
  }
  private supported(ctx: SimContext, from: Vec3, x: number, z: number, maxDrop: number): boolean {
    if (this.steer.closed?.(from, x, z)) return false;
    if (!this.inCourt(x, z) && this.inCourt(from.x, from.z)) return false; // (one outside it may always walk back in)
    if (!supportedAt(ctx.physics, from, x, z, R, H, maxDrop)) return false;
    return !this.tooDeep(ctx, x, z, ctx.physics.groundHeight(x, z, from.y + MOVE.stepHeight + 0.05).y);
  }
  /** Walk to `goal` (height counts): straight, by a planned route when he is stuck or cannot see it, or by a leap down. */
  private go(ctx: SimContext, goal: Vec3, speed: number, arrive: number): SteerResult {
    const c = this.court;
    if (c && !this.inCourt(goal.x, goal.z)) goal = { x: clamp(goal.x, c.min.x + R + 0.1, c.max.x - R - 0.1), y: goal.y, z: clamp(goal.z, c.min.z + R + 0.1, c.max.z - R - 0.1) };
    if (this.offArena(ctx, goal)) goal = this.arenaSpot(ctx, goal) ?? goal;
    const d = distXZ(this.pos, goal);
    if (d <= arrive && Math.abs(goal.y - this.pos.y) <= 1.2) {
      this.prog = null;
      if (this.farMode) this.endFar();
      return 'arrived';
    }
    const v = walkerSpeed(ctx, this.pos, speed) * this.variance.speed; // (dense growth: the player's own limits)
    if (hazardFor(ctx.physics, this.pos, R, H) && d > 1e-3) {
      // knocked into a hazard: the steerer refuses every way, so straight out
      this.wish = { x: ((goal.x - this.pos.x) / d) * v, z: ((goal.z - this.pos.z) / d) * v };
      this.wantYaw = yawToward(this.pos, goal);
      return 'moving';
    }
    const far = dist3(this.pos, goal);
    if (!this.prog || dist3(this.prog.goal, goal) > 3 || far < this.prog.best - AI.progress) this.prog = { goal: { ...goal }, best: far, t: ctx.time };
    const afar = this.farTo(ctx, goal);
    const stuck = ctx.time - this.prog.t;
    if (stuck >= AI.stuckAfter) {
      this.routeUntil = ctx.time + AI.routeFor;
      if (this.pos.y - goal.y > 0.5 && this.hopDown(ctx, goal)) return 'moving';
    }
    const eye = (q: Vec3) => ({ x: q.x, y: q.y + 0.6, z: q.z });
    let wp = goal;
    if ((afar && this.farPending) || this.routeUntil > ctx.time || (d > 4 && !ctx.physics.lineOfSight(eye(this.pos), eye(goal)))) {
      wp = (afar ? this.farRouteTo(ctx, goal) : this.routeTo(ctx, goal)) ?? goal;
      // (no way round leads out of the arena; one who is out there already may take any)
      if (wp !== goal && !inArena(ctx.physics, this, wp.x, wp.z, wp.y) && inArena(ctx.physics, this, this.pos.x, this.pos.z, this.pos.y)) {
        this.stats.arenaCuts++;
        wp = goal;
      }
      // on a route that gets there, headway is counted along it, and he stays on it: going round is not being stuck
      const plan = afar ? this.farPlan : this.plan;
      if (plan?.whole && plan.path?.length) {
        const path = plan.path;
        let left = distXZ(this.pos, path[0]);
        for (let i = 1; i < path.length; i++) left += distXZ(path[i - 1], path[i]);
        if (this.prog.left === undefined || left < this.prog.left - AI.progress) {
          this.prog.left = left;
          this.prog.t = ctx.time;
          this.routeUntil = ctx.time + AI.routeFor;
        }
      }
      // HE JAMS ON IT, held by a wall: that leg is shut, and the way round it asked for at once (`stuck` was counted before this step's headway)
      if (plan?.path?.length && this.walls.length > 0 && ctx.time - this.prog.t >= SHUN_AFTER && this.shunLeg(afar ? this.farPlanner : this.planner, this.pos, plan.path[0], plan.path[1], ctx.time + SHUN_FOR)) {
        if (afar) {
          this.farPlan = this.farAsk = null;
          this.farPending = false;
        } else this.plan = null;
        this.routeUntil = ctx.time + AI.routeFor;
        this.prog.t = ctx.time;
        this.prog.left = undefined;
      }
    } else if (afar) {
      // (he sees his goal and needs no way round: the one in hand is over, and near enough the near planner has him again)
      if (d <= FAR_LEAVE) this.endFar();
      else if (this.farPlan?.path) this.farPlan = null;
    }
    const walls = this.refused && this.refused.until > ctx.time ? [...this.walls, { normal: { x: this.refused.nx, y: 0, z: this.refused.nz }, solid: null }] : this.walls;
    this.steer.observeWalls(walls);
    this.steer.seek(ctx.physics, { pos: this.pos, vel: this.vel, grounded: this.grounded }, wp, v, wp === goal ? arrive : 0.3, ctx.dt);
    this.wish = { x: this.steer.wish.x, z: this.steer.wish.z };
    this.jumpWish = this.steer.jump;
    if (this.steer.moveYaw !== null) this.wantYaw = this.steer.moveYaw;
    return stuck > 8 ? 'blocked' : 'moving';
  }
  /** The next waypoint (about 3 m ahead, in sight) of the ground planner's route; null while there is none. */
  private routeTo(ctx: SimContext, goal: Vec3): Vec3 | null {
    this.planner ??= new GroundPlanner(ctx.physics, R, H, AI.maxDrop, AI.wade);
    const gen = this.planner.sync();
    if (gen !== this.planGen) {
      this.planGen = gen;
      this.plan = null;
    }
    const p = this.plan;
    if (!p || ctx.time - p.at >= (p.path ? 1 : 2) || dist3(p.goal, goal) > 3) {
      const r = this.planner.path(this.pos, goal, Infinity, ctx.time, true);
      if (r !== PENDING) this.plan = { goal: { ...goal }, path: isPartial(r) ? (r.partial.length ? r.partial : null) : r, whole: !isPartial(r), at: ctx.time };
    }
    const path = this.plan?.path;
    if (!path?.length) return null;
    while (path.length > 1 && distXZ(this.pos, path[0]) < 0.8) path.shift();
    let k = 0;
    for (let acc = distXZ(this.pos, path[0]); k < path.length - 1 && (acc += distXZ(path[k], path[k + 1])) <= 3; k++);
    for (; k > 0; k--) if (path[k].y >= this.pos.y - AI.maxDrop && ctx.physics.lineOfSight({ x: this.pos.x, y: this.pos.y + 0.5, z: this.pos.z }, { x: path[k].x, y: path[k].y + 0.5, z: path[k].z })) break;
    return path[k];
  }

  // ---------------------------------------------------------------- A GOAL FAR OFF
  private endFar(): void {
    if (this.farMode && this.prog) this.prog.left = undefined; // (headway along the next way is counted from its own length)
    this.farMode = this.farPending = false;
    this.farAsk = this.farPlan = null;
    this.farGen = 0;
  }
  /** Is this goal the far planner's? From FAR_ENTER m on, until he is within FAR_LEAVE m and the far way in hand is walked. */
  private farTo(ctx: SimContext, goal: Vec3): boolean {
    const d = distXZ(this.pos, goal);
    if (!this.farMode) {
      if (d <= FAR_ENTER) return false;
      this.farMode = true;
      if (this.prog) this.prog.left = undefined;
      return true;
    }
    if (d > FAR_LEAVE) return true;
    // (a way in hand is walked to its end while that end is nearer to the goal than he is: one to somewhere else, a hiding place beside him, has no use for it.
    // Nor has he, once he has made no headway on it for a while)
    const path = this.farPlan?.path;
    if (path && path.length > 1 && distXZ(path[path.length - 1], goal) < d && !(this.prog && ctx.time - this.prog.t >= AI.routeFor)) return true;
    this.endFar();
    return false;
  }
  /** A question nobody has asked for GRID.staleAfter s (an attack, a fall): the planner has dropped it, and so does he. */
  private farStale(ctx: SimContext): void {
    if (!this.farAsk || ctx.time - this.farAsk.at <= GRID.staleAfter) return;
    this.farAsk = null;
    this.farPending = false;
  }
  /** Is it too early to hide from a player far off at `at`? While the way to him is not asked for yet, is still looked for, or is being walked; not once there is none. */
  private farHolds(ctx: SimContext, at: Vec3): boolean {
    this.farStale(ctx);
    const p = this.farPlan;
    // (one beyond the arena he may only walk toward as far as its edge: is that near, the far planner is never asked, and there is nothing to wait for)
    if (!p) return this.farMode || inArena(ctx.physics, this, at.x, at.z, at.y);
    const his = dist3(p.goal, at) <= 3;
    if (this.farPending) return !his || !!p.path; // (asked again about a place no way leads to: that answer stands meanwhile)
    return his && !!p.path && p.path.length > 1;
  }
  /** `routeTo` for a goal far off. The search takes many steps, so it keeps the two ends it began with until it is answered, however he and the goal move
   *  meanwhile; the way he has is followed until then, and a whole one is asked for again only when the goal has moved or he is stuck on it. */
  private farRouteTo(ctx: SimContext, goal: Vec3): Vec3 | null {
    if (!this.farPlanner) {
      this.farPlanner = new GroundPlanner(ctx.physics, R, H, AI.maxDrop, AI.wade);
      this.farPlanner.gentle = true;
    }
    const gen = this.farPlanner.sync();
    if (gen !== this.farGen) {
      this.farGen = gen;
      this.farPlan = this.farAsk = null;
      this.farPending = false;
    }
    this.farStale(ctx);
    // (another place altogether, not the same one moved on)
    if (this.farPlan && dist3(this.farPlan.goal, goal) > FAR_LEAVE) this.farPlan = null;
    if (this.farAsk && dist3(this.farAsk.goal, goal) > FAR_LEAVE) {
      this.farAsk = null;
      this.farPending = false;
    }
    if (!this.farAsk && this.farDue(ctx, goal)) this.farAsk = { from: { ...this.pos }, goal: { ...goal }, at: ctx.time };
    const ask = this.farAsk;
    if (ask) {
      ask.at = ctx.time;
      const r = this.farPlanner.path(ask.from, ask.goal, Infinity, ctx.time, true);
      this.farPending = r === PENDING;
      if (r !== PENDING) {
        const whole = !isPartial(r);
        const path = isPartial(r) ? (r.partial.length ? r.partial : null) : r;
        if (path) this.skipPassed(ctx, path);
        this.farPlan = { goal: ask.goal, path, whole, at: ctx.time };
        this.farAsk = null;
        if (path?.length && this.prog && this.prog.left !== undefined) {
          let left = distXZ(this.pos, path[0]);
          for (let i = 1; i < path.length; i++) left += distXZ(path[i - 1], path[i]);
          this.prog.left = left; // (a new way is no headway by itself)
        }
      }
    }
    const path = this.farPlan?.path;
    if (!path?.length) return null;
    while (path.length > 1 && distXZ(this.pos, path[0]) < 0.8) path.shift();
    let k = 0;
    for (let acc = distXZ(this.pos, path[0]); k < path.length - 1 && (acc += distXZ(path[k], path[k + 1])) <= 3; k++);
    for (; k > 0; k--) if (path[k].y >= this.pos.y - AI.maxDrop && this.seesPoint(ctx, path[k])) break;
    return path[k];
  }
  /** Is it time to ask (again)? Within FAR_LEAVE m never: there he only walks the way he has to its end. */
  private farDue(ctx: SimContext, goal: Vec3): boolean {
    const p = this.farPlan;
    if (!p) return true;
    if (distXZ(this.pos, goal) <= FAR_LEAVE) return false;
    if (dist3(p.goal, goal) > 3) return true;
    const age = ctx.time - p.at;
    if (!p.path) return age >= 2;
    const stuck = !!this.prog && ctx.time - this.prog.t >= AI.stuckAfter;
    return age >= 1 && (!p.whole || p.path.length <= 1 || stuck);
  }
  /** He walked on while the way was looked for: what of it lies behind him is left out, up to the last point beside him (2.5 m, on his level, in sight). */
  private skipPassed(ctx: SimContext, path: Vec3[]): void {
    for (let k = path.length - 1; k > 0; k--) {
      const q = path[k];
      if (distXZ(this.pos, q) > 2.5 || Math.abs(q.y - this.pos.y) > AI.sameLevel || !this.seesPoint(ctx, q)) continue;
      path.splice(0, k);
      return;
    }
  }
  private seesPoint(ctx: SimContext, q: Vec3): boolean {
    return ctx.physics.lineOfSight({ x: this.pos.x, y: this.pos.y + 0.5, z: this.pos.z }, { x: q.x, y: q.y + 0.5, z: q.z });
  }

  // ---------------------------------------------------------------- A PLAYER OVERHEAD: the way on foot
  private endClimb(): void {
    this.climb = this.wayAsker.held = this.ledge = null;
  }
  /** Is there a way on foot to follow now to a player (or a place) he can neither leap up nor down to? Asks for it, a few steps at a time, and again every
   *  AI.climb.again s. `live`: `goal` is where the player IS, in the air or not (no question is asked about a player in the air); else a
   *  place he knows of, taken on the floor under it. Between two on the ground, or within his leap with no climb begun, it returns at once.
   *  `over`: no blow of his reaches that player, though he may be within his leap. `player` false: a place of his own, where nobody hangs. */
  private wayTo(ctx: SimContext, goal: Vec3, live: boolean, over = false, player = true): boolean {
    const rise = goal.y - this.pos.y;
    if (!this.climb && !over && rise <= B.leapMaxRise && -rise <= B.leapMaxDrop) return false;
    const K = AI.climb;
    if (player && (this.climb || over || rise > B.leapMaxRise)) {
      const top = this.climbGoal(ctx, goal);
      if (top.y > this.pos.y + K.level) goal = top; // (he is not up there yet)
    }
    const floor = groundTopY(ctx.physics, goal.x, goal.z, goal.y + 0.05);
    const stands = goal.y - floor <= K.stands;
    const at = live || stands || !Number.isFinite(floor) ? goal : { x: goal.x, y: floor, z: goal.z };
    const asks = (stands || at !== goal) && this.grounded && !this.topExit;
    if (!this.climb && !asks) return false;
    if (!this.needsWay(ctx, at, floor, over)) {
      this.leaveWay(ctx);
      return false;
    }
    // (no way leads to one he may not strike at, nor out of his court)
    if (this.atShrine(ctx, at) || !this.inCourt(at.x, at.z, B.combo.range)) {
      this.leaveWay(ctx);
      return false;
    }
    const c = (this.climb ??= { at: { ...at }, asked: -Infinity, polled: ctx.time, path: null, i: 0, best: Infinity, t: ctx.time, walked: -Infinity, plain: false, plainAt: -Infinity });
    if (ctx.time - c.polled > 1) this.wayAsker.held = c.path = null; // (an attack, a fall, a fight elsewhere: from here, afresh)
    c.polled = ctx.time;
    const moved = distXZ(c.at, at) > K.moved || Math.abs(c.at.y - at.y) > 1;
    if (this.wayAsker.held || (asks && ctx.time >= c.asked + (moved ? K.soon : K.again))) this.askWay(ctx, c, at);
    return c.path !== null;
  }
  /** Where a way to a player at `at` has to lead: to him, if he stands on something. One with air under his feet hangs from something: to the nearest
   *  floor by him about as high as his hands (AI.climb.hang) that is ground of his own; `at` itself when there is none. */
  private climbGoal(ctx: SimContext, at: Vec3): Vec3 {
    const K = AI.climb.hang;
    if (at.y - groundTopY(ctx.physics, at.x, at.z, at.y + 0.05) <= AI.climb.stands) return at;
    const known = this.ledge;
    if (known && ctx.time < known.until && dist3(known.at, at) <= K.still) return known.top ?? at;
    let top: Vec3 | null = null;
    for (const r of K.rings) {
      for (let k = 0; k < K.ways && !top; k++) {
        const a = (k / K.ways) * Math.PI * 2;
        const x = at.x + Math.sin(a) * r, z = at.z + Math.cos(a) * r;
        const y = ctx.physics.groundHeight(x, z, at.y + K.high).y;
        if (y < at.y + K.low) continue;
        const s = standable(ctx.physics, x, z, y, R, H);
        // (standable looks a little higher than it is asked: another floor there leaves no room on this one)
        if (s && Math.abs(s.y - y) < 1e-3 && this.inCourt(x, z) && !wrongSide(ctx.physics, this, x, z) && !this.tooDeep(ctx, x, z, y) && !this.offArena(ctx, s)) top = s;
      }
      if (top) break;
    }
    this.ledge = { at: { ...at }, top, until: ctx.time + K.keep };
    return top ?? at;
  }
  /** Out of his leap (`over`: of his reach); or, once he has begun to climb, on a floor he cannot simply walk to. (`floor`: the one under the player.) */
  private needsWay(ctx: SimContext, at: Vec3, floor: number, over: boolean): boolean {
    const dy = at.y - this.pos.y;
    if (dy > (over ? COMBO_HIGH : B.leapMaxRise) || -dy > B.leapMaxDrop) return true;
    const c = this.climb;
    if (!c) return false;
    // the player is below him and within his leap down: that comes first, the stair only if it gets him nowhere (one he is on already he goes down to its end)
    if (-dy > B.leapMaxRise) return c.path ? c.at.y - at.y <= B.leapMaxRise : this.prog !== null && ctx.time - this.prog.t >= AI.climb.noHop;
    // both on the ground: a fight like any other
    if (this.onGroundAt(ctx, this.pos) && this.onGroundAt(ctx, at)) return false;
    if (ctx.time >= c.plainAt + AI.climb.look) {
      c.plainAt = ctx.time;
      c.plain = this.walksTo(ctx, at, floor);
    }
    return !c.plain;
  }
  private onGroundAt(ctx: SimContext, p: Vec3): boolean {
    return p.y - ctx.physics.terrainHeight(p.x, p.z) <= AI.climb.low;
  }
  /** The way is of no use now; the climb itself is over once he is back on the ground. */
  private leaveWay(ctx: SimContext): void {
    const c = this.climb;
    if (!c) return;
    this.wayAsker.held = c.path = null;
    if (this.grounded && this.onGroundAt(ctx, this.pos)) this.climb = null;
  }
  /** Straight to a player near by on the same floor, with footing and room all the way? (a stair's steps are no such way: those he takes by the route) */
  private walksTo(ctx: SimContext, at: Vec3, floor: number): boolean {
    const d = distXZ(this.pos, at);
    if (d > AI.climb.plain) return false;
    let from = this.pos;
    const n = Math.ceil(Math.max(0, d - B.combo.stand) / 0.3);
    for (let k = 1; k <= n; k++) {
      const s = Math.min(1, (k * 0.3) / d);
      const x = this.pos.x + (at.x - this.pos.x) * s, z = this.pos.z + (at.z - this.pos.z) * s;
      if (!this.supported(ctx, from, x, z, AI.maxDrop)) return false;
      const y = ctx.physics.groundHeight(x, z, from.y + MOVE.stepHeight + 0.05).y;
      if (!ctx.physics.isFree(bodyBox({ pos: { x, y: Math.max(y, from.y) + 0.05, z }, radius: R * 0.9, height: H - 0.1 }))) return false;
      from = { x, y, z };
    }
    return Math.abs(from.y - floor) <= 0.6;
  }
  /** The question itself. While it is open the old way, if he has one, goes on. */
  private askWay(ctx: SimContext, c: Climb, at: Vec3): void {
    const K = AI.climb;
    if (!this.wayPlanner) {
      const ground = (this.wayGround = gentlePlanner(ctx.physics, R, H, AI.maxDrop, true, 2));
      this.wayPlanner = {
        path: (a, b, now) => {
          const r = ground.path(a, b, 1, now, true); // (1: it ends on a floor within 1 m of the player's height; true: round the legs he jammed on, `shunLeg`)
          return r === PENDING ? 'unknown' : isPartial(r) ? 'unproven' : (r ?? 'none');
        },
      };
    }
    if (!this.wayAsker.held) c.at = { ...at };
    const q = this.wayAsker.held ?? { from: { ...this.pos }, to: c.at };
    // (up from below no leg is higher than a stair's; a way that also leads down may take a drop he walks off anywhere)
    const rise = q.to.y - q.from.y > B.leapMaxRise ? GRID.stairRise + 0.1 : AI.maxDrop + 0.1;
    const r = wayOnFoot(this.wayAsker, this.wayPlanner, this.pos, at, ctx.time, rise);
    if (r === 'unknown') return;
    c.asked = ctx.time;
    // a way that leaves his own ground is none
    if (!Array.isArray(r) || !r.every((p) => this.inCourt(p.x, p.z) && !wrongSide(ctx.physics, this, p.x, p.z) && !this.tooDeep(ctx, p.x, p.z, p.y)) || r.some((p) => this.offArena(ctx, p))) {
      c.path = null;
      return;
    }
    const path = [{ ...q.from }, ...r.map((p) => ({ ...p }))];
    // he has moved on while it was looked for: in at the nearest leg of its first part
    let i = 1, off = Infinity, run = 0;
    for (let k = 1; k < path.length && run <= K.join; k++) {
      const g = legGap(path[k - 1], path[k], this.pos), gap = g.d + 2 * Math.abs(g.y - this.pos.y);
      if (gap < off - 1e-6) {
        off = gap;
        i = k;
      }
      run += distXZ(path[k - 1], path[k]);
    }
    if (off > K.off) {
      c.asked = -Infinity; // (too far from it by now: again from here, over ground the planner knows already)
      return;
    }
    if (!c.path) c.t = ctx.time;
    c.path = path;
    c.i = i;
    c.best = this.wayLeft(path, i);
  }
  /** HE JAMMED ON THE LEG a -> b (the planner tries a body a little narrower than his): it is no way until `until`. The planner shuts legs between two
   *  neighbouring cells only, so where a and b are none, the leg he stands on, the next one if he is in b's cell already, or one cell on from him toward b
   *  (b may lie beyond the gap, `skipPassed`: the leg after it is then not the one that holds him). Was one shut? */
  private shunLeg(g: GroundPlanner | null, a: Vec3, b: Vec3, next: Vec3 | undefined, until: number): boolean {
    if (!g) return false;
    if (g.excludeLeg(a, b, until) || g.excludeLeg(this.pos, b, until)) return true;
    const cell = (v: number) => Math.round(v / GRID.cell);
    if (next && cell(this.pos.x) === cell(b.x) && cell(this.pos.z) === cell(b.z) && g.excludeLeg(b, next, until)) return true;
    const d = Math.max(distXZ(this.pos, b), 1e-3);
    const u = { x: (b.x - this.pos.x) / d, z: (b.z - this.pos.z) / d };
    if (g.excludeLeg(this.pos, { x: this.pos.x + u.x * GRID.cell, y: this.pos.y, z: this.pos.z + u.z * GRID.cell }, until)) return true;
    // (a slanting step may end in his own cell: a whole cell along its longer side never does)
    const alongX = Math.abs(u.x) >= Math.abs(u.z);
    return g.excludeLeg(this.pos, { x: this.pos.x + (alongX ? Math.sign(u.x) * GRID.cell : 0), y: this.pos.y, z: this.pos.z + (alongX ? 0 : Math.sign(u.z) * GRID.cell) }, until);
  }
  /** Every leg he was sent round is open again, for all three planners. */
  private openLegs(): void {
    this.wayGround?.clearExcluded();
    this.planner?.clearExcluded();
    this.farPlanner?.clearExcluded();
  }
  /** m of the way still before him. */
  private wayLeft(path: Vec3[], i: number): number {
    let left = distXZ(this.pos, path[i]);
    for (let k = i + 1; k < path.length; k++) left += distXZ(path[k - 1], path[k]);
    return left;
  }
  /** One step along the way at `speed`: straight at its next point, up and down the steps. He is coming all the while: no failure to reach the player. */
  private followWay(ctx: SimContext, speed: number): void {
    const K = AI.climb, c = this.climb, path = c?.path;
    if (!c || !path) return;
    this.prog = this.cover = this.noReachSince = null;
    this.mine()?.releaseMelee(this.id);
    const again = () => {
      c.path = null;
      c.asked = -Infinity;
    };
    if (ctx.time - c.walked > 0.1) {
      c.t = ctx.time;
      c.best = Infinity;
    }
    c.walked = ctx.time;
    const raised = (p: Vec3 | undefined) => !!p && p.y - ctx.physics.terrainHeight(p.x, p.z) > 0.3;
    // a point is passed near it AND at its height: on a stair or a deck right at it, or beside it and already beyond
    for (; c.i < path.length; c.i++) {
      const p = path[c.i], n = path[c.i + 1] as Vec3 | undefined, d = distXZ(this.pos, p);
      if (d >= K.near || Math.abs(this.pos.y - p.y) >= K.level) break;
      const beyond = !!n && (this.pos.x - p.x) * (n.x - p.x) + (this.pos.z - p.z) * (n.z - p.z) > 0;
      if (n && d > K.exact && !beyond && (raised(p) || raised(n))) break;
    }
    if (c.i >= path.length) return again(); // (he is there; whoever has moved on meanwhile is asked about from here)
    const p = path[c.i], n = path[c.i + 1] as Vec3 | undefined;
    // shoved or fallen off it
    const g = legGap(path[c.i - 1], p, this.pos);
    if (g.d > K.off || (this.grounded && Math.abs(g.y - this.pos.y) > K.fallen)) return again();
    const left = this.wayLeft(path, c.i);
    const outside = this.offAt(ctx);
    if (outside > 0 && left <= outside + 1) {
      // (no place near the player is his: he waits for one where he is on the way)
      this.waiting = true;
      c.t = ctx.time;
      const at = this.target(ctx);
      if (at) this.wantYaw = yawToward(this.pos, at);
      return;
    }
    if (left < c.best - AI.progress) {
      c.best = left;
      c.t = ctx.time;
    }
    const stuck = ctx.time - c.t;
    if (stuck > K.giveUp) {
      // (no use, whatever the planner says: round the leg that holds him, asked for at once; where none could be shut, for a while there is no way)
      const shunned = this.shunLeg(this.wayGround, path[c.i - 1], p, n, ctx.time + SHUN_FOR);
      this.wayAsker.held = null;
      c.path = null;
      c.asked = shunned ? -Infinity : ctx.time;
      return;
    }
    if (stuck > K.stuck && ctx.time - c.asked > K.stuck / 2) c.asked = -Infinity;
    const d = Math.max(distXZ(this.pos, p), 1e-3);
    const u = { x: (p.x - this.pos.x) / d, z: (p.z - this.pos.z) / d };
    let v = walkerSpeed(ctx, this.pos, speed) * this.variance.speed;
    if (n && (raised(p) || raised(n))) {
      // slow enough at a corner to turn on the stair, not beside it
      const turn = (u.x * (n.x - p.x) + u.z * (n.z - p.z)) / Math.max(distXZ(p, n), 1e-3);
      if (turn < 0.95) v = Math.min(v, Math.sqrt((1.5 + 3 * Math.max(0, turn)) ** 2 + 60 * Math.max(0, d - K.exact)));
    }
    // A SHORT LOOK AHEAD: no more than the next step of a stair, so that the steps are walked up and not taken for a wall
    const look = Math.min(K.ahead, d);
    // (nor is a step under his knee a wall he is pressed against)
    const walls = this.walls.filter((w) => !w.solid || w.solid.box.max.y > this.pos.y + MOVE.stepHeight + 0.05);
    if (this.refused && this.refused.until > ctx.time) walls.push({ normal: { x: this.refused.nx, y: 0, z: this.refused.nz }, solid: null });
    this.steer.observeWalls(walls);
    this.steer.seek(ctx.physics, { pos: this.pos, vel: this.vel, grounded: this.grounded }, { x: this.pos.x + u.x * look, y: p.y, z: this.pos.z + u.z * look }, v, 0, ctx.dt, true);
    if (this.steer.moveYaw === null) return;
    // (its direction, at his own pace: it would brake for a goal this near)
    const f = forwardFromYaw(this.steer.moveYaw);
    this.wish = { x: f.x * v, z: f.z * v };
    this.jumpWish = this.steer.jump && stuck > K.jump; // (he walks up a stair; he hops only at what has held him)
    this.wantYaw = this.steer.moveYaw;
  }
  /** The way to where he last knew the player, with him out of sight (a throw from beyond his sight begins none). */
  private wayToKnown(ctx: SimContext): boolean {
    return !!this.lastKnown && (!this.farThrow || !!this.climb?.path) && this.wayTo(ctx, this.lastKnown, false);
  }
  /** Home from a deck he climbed to and cannot leap down from. */
  private goDown(ctx: SimContext, goal: Vec3): boolean {
    if ((!this.climb && this.pos.y - goal.y <= B.leapMaxDrop) || !this.wayTo(ctx, goal, false, false, false)) return false;
    this.followWay(ctx, B.walkSpeed);
    return true;
  }

  private integrate(ctx: SimContext): void {
    const dt = ctx.dt;
    const stepping = this.action === 'tell' || this.action === 'retell';
    const rooted = this.dead || this.seated || this.flourish > 0 || (this.action !== 'none' && !stepping);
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
    const drop = this.pushing ? AI.pushDrop : AI.maxDrop;
    if (!this.dead && !this.topExit && !this.locked) applySeparation(ctx, this, { pos: this.pos, vel: this.vel, radius: R, height: H }, this.grounded);
    // never a step off a deeper drop or into deep water (one already there is never held)
    if (!this.topExit && (this.vel.x !== 0 || this.vel.z !== 0) && !this.supported(ctx, this.pos, this.pos.x + this.vel.x * dt, this.pos.z + this.vel.z * dt, drop) && this.supported(ctx, this.pos, this.pos.x, this.pos.z, drop)) {
      const l = Math.hypot(this.vel.x, this.vel.z);
      this.refused = { nx: -this.vel.x / l, nz: -this.vel.z / l, until: ctx.time + 0.5 };
      this.vel.x = this.vel.z = 0;
      this.pushing = false;
    }
    if (!this.dead && !this.seated && !this.locked && (this.action === 'none' || stepping || this.farYaw(ctx) !== null)) {
      const rate = !stepping ? B.turnRate : this.attack === 'rush' ? B.rush.turnRate : this.attack === 'chop' ? AI.chopTurn : AI.comboTurn;
      this.yaw = wrapAngle(this.yaw + clamp(angleDiff(this.yaw, this.wantYaw), -rate * dt, rate * dt));
    }
    this.vel.y = applyGravity(this.vel.y, dt);
    const before = { ...this.pos };
    const body: Body = { pos: this.pos, vel: this.vel, radius: R, height: H };
    const opts = { wasGrounded: this.grounded, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown };
    const vy = this.vel.y;
    let c = ctx.physics.moveAndCollide(body, dt, opts);
    // where the collision LEFT him counts too: a wall can slide him over a hazard
    if (!this.dead && !this.topExit && hazardFor(ctx.physics, this.pos, R, H) && !hazardFor(ctx.physics, before, R, H)) {
      this.pos.x = before.x;
      this.pos.y = before.y;
      this.pos.z = before.z;
      this.vel = body.vel = { x: 0, y: vy, z: 0 };
      this.pushing = false;
      c = ctx.physics.moveAndCollide(body, dt, opts);
    }
    if ((c.capStop || (c.grounded && isUnstandableTop(c.groundSolid))) && offTrunkTop(c, body, ctx, { yaw: this.yaw, home: this.post, shut: this.steer.closed })) this.topExit = true;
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
    switch (this.action) {
      case 'tell':
      case 'retell':
        return 'windup';
      case 'swing':
        return 'attack';
      case 'leap':
        return 'slam';
      case 'hop':
        if (this.entrance) return 'slam'; // (the chop's own leap)
        return this.vel.y > 0 ? 'jump' : 'fall';
      case 'stun':
        return 'stagger';
      case 'down':
        return 'knockdown';
      case 'none':
        break;
      default:
        return this.action;
    }
    if (this.seated) return 'sit';
    if (this.flourish > 0) return 'alerted';
    if (!this.grounded) return this.vel.y > 0 ? 'jump' : 'fall';
    const sp = Math.hypot(this.vel.x, this.vel.z);
    if (sp > 4.6) return 'run';
    if (sp > 0.3) return 'walk';
    return this.aware === 'suspicious' || this.aware === 'searching' ? 'suspicious' : this.drilling() ? 'drill' : 'idle';
  }
  /** He trains only unaware, at his post and facing as the level put him: not on his way home, nor while he still turns. */
  private drilling(): boolean {
    return this.drills && this.aware === 'unaware' && !this.entrance && distXZ(this.pos, this.post) <= 0.4 && Math.abs(angleDiff(this.yaw, this.postYaw)) < 0.2;
  }
  private refreshAnim(): void {
    const a = this.currentAnim();
    if (a === this.anim) return;
    this.anim = a;
    // (the drill runs on the sim's clock: whoever comes back to his post falls in with his mates)
    this.animTime = a === 'drill' ? this.now : 0;
    this.animStep = this.now;
  }
  /** The clip's clock counts every sim step once, asleep or awake. */
  private tickAnim(time: number, dt: number): void {
    if (this.animStep === time) return;
    this.animStep = time;
    this.animTime = this.anim === 'drill' ? time : this.animTime + dt;
  }
  /** Winding up a rush, his line not fixed yet. */
  private aiming(): boolean {
    return this.action === 'tell' && this.attack === 'rush' && !this.locked && !this.dead;
  }
  view(): CharacterView {
    const tell = this.action === 'tell' || this.action === 'retell';
    const phase = tell ? 'startup' : this.striking() ? 'active' : this.action === 'recover' ? 'recovery' : null;
    const committed = this.action === 'retell' || (tell && this.actionT >= B.commitFrac * this.actionLen - 1e-9);
    return {
      id: this.id,
      kind: 'ninja',
      ninjaClass: 'berserker',
      gardenLeader: this.gardenLeader,
      pos: { ...this.pos },
      vel: { ...this.vel },
      yaw: this.yaw,
      anim: this.anim,
      animTime: this.animTime,
      animProgress: this.dead ? clamp(this.deadTime / NINJA.corpseTime, 0, 1) : this.action !== 'none' && this.actionLen > 0 ? clamp(this.actionT / this.actionLen, 0, 1) : this.flourish > 0 ? 1 - this.flourish / AI.alertFlourish : 0,
      comboIndex: this.attack === 'combo' ? Math.min(this.swingIdx, B.combo.swings - 1) : 0,
      charge: 0,
      grounded: this.grounded || (this.entrance !== null && this.action === 'none'), // (he poises on his perch)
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
      aim: null,
      targetId: this.aware === 'alert' && !this.dead ? this.playerId : null,
      finishable: this.finishable(),
      wounded: this.alive() && this.health.hp <= this.health.max * B.finishHpFrac,
      ...(this.left ? { presence: 0 } : {}),
      ...(tell ? { telegraph: this.tellKind(), ...(committed ? { telegraphCommitted: true } : {}), ...(this.mine()?.turn?.beganUnseen(this.id) ? { signHidden: true } : {}) } : {}),
      ...(phase ? { attackPhase: phase } : {}),
      // (asked again here: a hit after this step's update may have broken the wind-up off)
      ...(this.rushAim && this.aiming() ? { rushAim: { ...this.rushAim } } : {}),
    };
  }

  // ---------------------------------------------------------------- POC / tests
  debug(): BerserkerDebug {
    const f = forwardFromYaw(this.action === 'rush' ? this.attackYaw : this.yaw);
    const rushing = this.attack === 'rush' && (this.action === 'tell' || this.action === 'rush');
    const len = this.action === 'rush' ? this.rushLeft : B.rush.maxDistance;
    const combo = this.attack === 'combo' && this.attacking();
    return {
      awareness: this.aware,
      action: this.action,
      attack: this.attack,
      waiting: this.waiting,
      lane: rushing ? { from: { ...(this.action === 'rush' && this.rushFrom ? this.rushFrom : this.pos) }, to: { x: this.pos.x + f.x * len, y: this.pos.y, z: this.pos.z + f.z * len }, halfWidth: R + B.rush.contactMargin, locked: this.action === 'rush' } : null,
      ring: this.action === 'leap' && this.leapTo ? { center: { ...this.leapTo }, radius: B.chop.radius } : null,
      wedge: combo ? this.wedge() : null,
      striking: this.action === 'swing',
      post: { ...this.post },
    };
  }
  /** Alert him and start `a` at the player now (turns and squad rules still apply); returns whether it started. */
  debugStart(ctx: SimContext, a: BerserkerAttack): boolean {
    const p = ctx.player;
    if (!p || !this.admit(ctx) || this.dead || this.entrance || !this.mayClose || !this.allowed(ctx, a, p.pos)) return false;
    this.clock = ctx.time;
    this.becomeAlert(ctx, 'hit', p.pos);
    if ((this.action !== 'none' && this.action !== 'standUp' && this.action !== 'land') || !this.mayOpen(ctx, this.partners(ctx))) return false;
    this.flourish = 0;
    this.yaw = yawToward(this.pos, p.pos);
    return this.start(ctx, a, p.pos);
  }
}

/** A parabola from `a` to `b` whose apex is `apex` m above the higher end. */
function arcPoint(a: Vec3, b: Vec3, f: number, apex: number): Vec3 {
  const top = Math.max(a.y, b.y) + apex;
  const y = (1 - f) * (1 - f) * a.y + 2 * f * (1 - f) * (2 * top - (a.y + b.y) / 2) + f * f * b.y;
  return { x: a.x + (b.x - a.x) * f, y, z: a.z + (b.z - a.z) * f };
}
/** How far `p` is from the leg a–b, level, and the leg's height there. */
function legGap(a: Vec3, b: Vec3, p: Vec3): { d: number; y: number } {
  const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz;
  const t = l2 > 1e-12 ? clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / l2, 0, 1) : 1;
  return { d: Math.hypot(a.x + dx * t - p.x, a.z + dz * t - p.z), y: a.y + (b.y - a.y) * t };
}
/** Horizontal distance from `p` to the segment a–b. */
function segmentDistXZ(a: Vec3, b: Vec3, p: Vec3): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const l2 = dx * dx + dz * dz;
  const t = l2 > 1e-12 ? clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / l2, 0, 1) : 0;
  return Math.hypot(a.x + dx * t - p.x, a.z + dz * t - p.z);
}

export const isBerserker = (a: Actor): a is BerserkerActor => a instanceof BerserkerActor;
