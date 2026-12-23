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
// A GUARD BOX of his own (EnemySpawn.guardBox) takes the court's place: his CENTRE never leaves it by any motion, and a player
// outside it cannot wear him down (edge.maxLoss).
// THE PAIR: one attack at a time (mayOpen): the other waits at pair.ringMin–ringMax, out of the arc behind the player.
// With any squad he takes a melee token, the squad's slash spacing and its contact gate, like everyone.
// GROUND: he may always step off what he could jump onto (AI.maxDrop > the steerer's jump), "in reach" counts height, and
// where walking fails he LEAPS DOWN ('hop': no strike) or follows a planned route: no block keeps him.
// Not supported (nothing asks for it): EnemySpawn.ambush, Squad 'hold' dormancy, climbing, throwing.
import type { Actor, AnimState, Awareness, CharacterView, EnemySpawn, HitInfo, SimContext, Solid } from '../../core/contract';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { angleDiff, boxContains, boxesOverlap, clamp, dist3, distXZ, forwardFromYaw, rightFromYaw, Rng, wrapAngle } from '../../core/math';
import { bodyBox, type Body, type WallContact } from '../../core/physics';
import { squadFor, Steering, type Squad, type SteerResult } from '../enemies';
import { admitId, BoundsMemo, clearContact, contactAllowed, GONE_BOX, hazardFor, isProduction, noteContact, purgeStale, releaseId, SlashEchoes, standable, supportedAt } from '../bandit/common';
import { GroundPlanner, isPartial, PENDING } from '../bandit/groundPath';
import { shotBookFor } from '../archer/shots';
import { isAmbushHit } from '../heavy/ambush';
import { armourMul, deliverHit, Health, isThrownHit, makeHit, NO_HIT, type HitResultEx, type MechanicsHitInfo } from '../shared/damage';
import { classVariance, hasCorpse, isEnemyActor, type AlertReason, type EnemyActor } from '../shared/enemy';
import { facingWedge, HitOnce, hostileTo, swipePlaneNormal, targetsInCapsule, targetsInRing, targetsInWedge, type Wedge } from '../shared/hitbox';
import { denseDepth } from '../shared/growth';
import { applyGravity, arriveOnCap, isUnstandableTop, offTrunkTop, placeOnGround } from '../shared/kinematics';
import { assassinationOpening, canSee, detectionRate, inPlayerView, isPhased, isUnawareForAssassination, stealthOf, walkerSpeed } from '../shared/perception';
import { bodyNearby, memberAtRest } from '../shared/rest';
import { applySeparation } from '../shared/separation';
import { yawToward } from '../shared/targeting';
import { AMBUSH, ARCHER, KNOCKDOWN, MOVE, NINJA, REWARD } from '../shared/tuning';
import { BERSERKER as B, BERSERKER_AI as AI } from './tuning';

const R = B.radius;
const H = B.height;
const CHEST = 1.25;
const deg = (d: number) => (d * Math.PI) / 180;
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
  readonly groupId: number;
  readonly bodyWeight = B.bodyWeight;
  /** Shared isMajorEnemy: never assassinated. */
  readonly major = B.major;
  readonly health = new Health(B.hp);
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
  private readonly patrol: Vec3[] | null;
  private patrolIdx = 0;
  private patrolPause = 0;
  private squad: Squad | null = null;
  private admitted = false;
  private retired = false;
  private left = false;
  private neverSleeps = false;
  /** The box his spawn gives him to keep to (null: none, and nothing below that asks for it runs). */
  private readonly guardBox: Box3 | null;
  /** The ground he never leaves: his guardBox, else the barred court he guards (its gate opens when no member of his group
   *  stands in it). */
  private court: Box3 | null = null;
  /** How far inside it his centre stays: a gate counts bodies, so his whole body; a guardBox holds his centre alone. */
  private readonly courtMargin: number;
  /** In a fight, the player really stands beyond the guardBox and his swing's reach (seen or not). */
  private playerOut = false;
  /** Until when he starts no attack on a player who has just come back in. */
  private settleUntil = -Infinity;
  /** Health lost to a player outside the guardBox since he last started an attack. */
  private edgeLoss = 0;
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
  private playerWasAlive = false;

  private action: BerserkerAction = 'none';
  private actionT = 0;
  private actionLen = 0;
  private attack: BerserkerAttack | null = null;
  private history: BerserkerAttack[] = [];
  private once = new HitOnce();
  private attackYaw = 0;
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
  /** When he may spring back again; and, after one, until when his rush waits to be seen (null: no rush owed). */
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

  private dead = false;
  private assassinated = false;
  private deadTime = 0;
  private finishedHold = 0;
  private anim: AnimState = 'idle';
  private animTime = 0;
  private animStep = NaN;
  private footT = 0;
  /** Bench counters. */
  readonly stats = { rush: 0, chop: 0, combo: 0, wallStuns: 0, hops: 0, springs: 0, shortGround: 0, shortFar: 0 };

  constructor(spawn: EnemySpawn) {
    this.id = spawn.id;
    this.groupId = spawn.groupId;
    this.pos = { ...spawn.pos };
    this.post = { ...spawn.pos };
    this.yaw = this.wantYaw = this.postYaw = spawn.yaw;
    this.rests = this.seated = spawn.rest === 'sit';
    this.patrol = spawn.patrol && spawn.patrol.length > 1 ? spawn.patrol.map((p) => ({ ...p })) : null;
    this.rng = new Rng((Math.imul(spawn.id, 2654435761) ^ 0xbe25) >>> 0);
    this.variance = classVariance(spawn.id);
    // (read by its shape: the field is not in this branch's contract yet; the plain `spawn.guardBox` once it is)
    this.guardBox = (spawn as EnemySpawn & { guardBox?: Box3 }).guardBox ?? null;
    this.courtMargin = this.guardBox ? 0 : R;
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
  canBeAssassinatedBy(attacker: Actor): boolean {
    return !this.major && this.alive() && (isUnawareForAssassination(this.aware) || isPhased(attacker)) && assassinationOpening(attacker, this) !== null;
  }
  corpseExpired(): boolean {
    return this.dead && this.deadTime >= NINJA.corpseTime;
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
    this.court = this.guardBox ?? (ctx.level.barredGates ?? []).find((g) => g.groups.includes(this.groupId) && boxContains(g.court, this.post))?.court ?? null;
    this.squad = sq;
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
    this.dropAttack();
    const own = this.mine();
    if (own) {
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
    if (!this.admitted || !this.placed || this.health.flash01 > 0) return false;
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
    if (this.action !== 'recover' && this.action !== 'stun') this.dropAttack();
    this.shoutIn = null;
    this.lastKnown = null;
    this.lastKnownTime = -Infinity;
    this.history = [];
    this.rushOwed = null;
    this.lostBehind = false;
    const own = this.mine();
    if (own) own.center = null;
    this.becomeUnaware(ctx);
    for (const a of ctx.actors) if (!a.alive()) this.bodiesSeen.add(a.id);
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
    const jumped = !!this.prevPlayer && dist3(this.prevPlayer, p.pos) > AI.respawnJump;
    this.prevPlayer = { ...p.pos };
    if (jumped && this.aware === 'alert') this.becomeSearching(ctx);
    const stirred = this.aware === 'alert' || this.aware === 'searching';
    const sight = canSee(ctx, this, p, {
      range: (stirred ? AI.visionRangeAlert : B.visionRange) * (this.seated ? AI.sitVisionMul : 1),
      halfAngleDeg: this.seated ? AI.sitHalfAngleDeg : AI.visionHalfAngleDeg,
      upDeg: stirred ? AI.alertUpDeg : AI.visionUpDeg,
      downDeg: NINJA.visionDownDeg,
      eyeHeight: this.seated ? 1.0 : AI.eyeHeight,
    });
    const noise = stealthOf(p).noiseRadius * B.hearingMul * (this.seated ? AI.sitHearingMul : 1);
    this.heard = noise > 0 && dist3(p.pos, this.pos) <= noise;
    if (this.lostBehind && this.clearLine(ctx, p.pos)) this.lostBehind = false;
    const felt = this.aware === 'alert' && !this.lostBehind && dist3(p.pos, this.pos) <= AI.feel && !isPhased(p) && !stealthOf(p).untargetable;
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
    const at = this.lastKnown ?? this.pos;
    this.squad?.share(at, this.lastKnown ? this.lastKnownTime : ctx.time, 0);
    for (const a of ctx.actors) if (a !== this && a.alive() && isEnemyActor(a) && a.groupId === this.groupId && dist3(a.pos, this.pos) <= NINJA.groupAlertRange) a.notice(ctx, at, 'group');
  }

  // ---------------------------------------------------------------- hits on him
  receiveHit(hit: HitInfo, ctx: SimContext): HitResultEx {
    if (!this.admit(ctx) || this.dead) return NO_HIT;
    this.squad?.wake();
    const p = ctx.player;
    const byPlayer = !!p && p.id === hit.attackerId;
    // (where the player really stands as it lands, seen or not; and in the moment after he comes back in, when he is not yet
    // answered either: hopping over the edge and back gains nothing)
    const beyond = byPlayer && (this.beyondBox(p.pos) || (this.guardBox !== null && ctx.time < this.settleUntil - 1e-9));
    if (hit.kind === 'finisher') {
      if (byPlayer && p.alive() && !beyond && this.finishable()) {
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
    const open = this.isOpen() || this.action === 'down' || this.action === 'getUp' || ambushed;
    const mul = (this.action === 'stun' ? B.stunDamageMul : open ? 1 : armourMul(hit, B.guardedTakenMul)) * (ambushed ? AMBUSH.damageMul : 1);
    let amount = silent ? Math.max(hit.damage, this.health.hp) : hit.damage * mul;
    if (beyond) {
      // NOBODY KILLS HIM FROM OUTSIDE: such hits take edge.maxLoss in all, never his last health; the rest are turned
      const left = Math.min(B.edge.maxLoss - this.edgeLoss, this.health.hp - 1);
      if (left <= 1e-9) {
        if (p.alive()) {
          this.seated = false;
          this.becomeAlert(ctx, 'hit', p.pos);
        }
        return { applied: false, damage: 0, killed: false, deflected: true };
      }
      amount = Math.min(amount, left);
    }
    const r = this.health.damage(amount);
    if (beyond) this.edgeLoss += r.damage;
    if (byPlayer && r.damage > 0 && p.alive()) this.squad?.noteHurt(ctx.time);
    if (r.killed) {
      this.die(silent, hit);
      return { applied: true, damage: r.damage, killed: true };
    }
    const done: HitResultEx = { applied: true, damage: r.damage, killed: false };
    if (!p || !p.alive()) return done;
    this.seated = false;
    // (from beyond his box a hit shows him its thrower: the spot it struck is his own, and he would look for him there)
    this.becomeAlert(ctx, 'hit', byPlayer && (beyond || distXZ(p.pos, this.pos) <= AI.hitRevealRange) ? p.pos : { x: hit.pos.x, y: this.pos.y, z: hit.pos.z });
    // a strike, an opening, a leap down, the ground: damage only — nothing cuts an opening short or stretches it
    if (this.striking() || this.isOpen() || this.action === 'hop' || this.action === 'down' || this.action === 'getUp') return done;
    const telling = this.action === 'tell' || this.action === 'retell';
    if (telling && !(hit.heavy && this.action === 'tell' && this.actionT < B.commitFrac * this.actionLen - 1e-9)) return done;
    const legs = hit.kind === 'legSweep' && this.kdImmune <= 0;
    const push = Math.hypot(hit.knockback.x, hit.knockback.z) >= B.pushFlinch;
    const strong = ambushed || hit.heavy || legs || push || hit.kind === 'drop';
    if (!strong && (this.action === 'hurt' || this.flinchImmune > 0 || isThrownHit(hit))) return done;
    this.dropAttack();
    this.flourish = 0;
    if (legs) this.setAction('down', KNOCKDOWN.down);
    else if (ambushed || hit.heavy) this.setAction('stagger', B.staggerTime);
    else this.setAction('hurt', B.flinchTime);
    this.vel.x = hit.knockback.x;
    this.vel.z = hit.knockback.z;
    this.pushing = true;
    return { ...done, staggered: legs || hit.heavy || ambushed };
  }
  private die(silent: boolean, hit: HitInfo | null): void {
    this.dropAttack();
    this.dead = true;
    this.assassinated = silent;
    this.deadTime = 0;
    this.seated = false;
    this.flourish = 0;
    this.shoutIn = null;
    this.setAction('none', 0);
    this.mine()?.release(this.id);
    if (hit && !silent) {
      this.vel.x = hit.knockback.x;
      this.vel.z = hit.knockback.z;
      this.pushing = true;
    }
  }

  // ---------------------------------------------------------------- update
  update(ctx: SimContext): void {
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
    if (this.guardBox) this.watchEdge(ctx);
    if (this.shoutIn !== null && (this.shoutIn -= dt) <= 0) this.shout(ctx);
    if (this.action !== 'none') this.runAction(ctx);
    else if (this.flourish > 0) {
      if (this.lastKnown) this.wantYaw = yawToward(this.pos, this.lastKnown);
    } else if (this.aware === 'unaware') this.idle(ctx);
    else if (this.aware === 'suspicious') this.investigate(ctx);
    else if (this.aware === 'searching') this.search(ctx);
    else this.combat(ctx);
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
      else if (this.go(ctx, this.patrol[this.patrolIdx], B.walkSpeed, 0.4) !== 'moving') {
        this.patrolIdx = (this.patrolIdx + 1) % this.patrol.length;
        this.patrolPause = AI.patrolPause;
      }
      return;
    }
    if (distXZ(this.pos, this.post) > 0.4 || Math.abs(this.pos.y - this.post.y) > 1.2) {
      this.go(ctx, this.post, B.walkSpeed, 0.3);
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
    this.searchT += ctx.dt;
    if (this.arrived) this.lookAround(ctx.dt);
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
    return partners.every((o) => !o.attacking() && ctx.time >= o.strikeEnd + B.pair.gap - 1e-9);
  }

  private combat(ctx: SimContext): void {
    this.decideIn -= ctx.dt;
    const at = this.target(ctx);
    this.waiting = false;
    if (!at) {
      this.mine()?.releaseMelee(this.id);
      if (this.cover && ctx.time < this.cover.until) {
        this.go(ctx, this.cover.spot, B.chaseSpeed, 0.4);
        return;
      }
      if (this.lastKnown) this.go(ctx, this.lastKnown, B.chaseSpeed, 0.8);
      return;
    }
    const d = distXZ(this.pos, at);
    const dy = at.y - this.pos.y;
    const want = yawToward(this.pos, at);
    const shrine = this.atShrine(ctx, at);
    // a player outside his court beyond his reach is out of it too
    const outside = this.guardBox ? this.playerOut : !this.inCourt(at.x, at.z, B.combo.range);
    if (this.takeCover(ctx, at, shrine || outside || dy > B.leapMaxRise)) return;
    const partners = this.partners(ctx);
    const myTurn = !shrine && this.mayOpen(ctx, partners);
    // with a guardBox: no attack on a player outside it (it could not land, and would clear edgeLoss), nor as he comes back in
    const held = this.guardBox !== null && (outside || ctx.time < this.settleUntil - 1e-9);
    if (myTurn && !held && this.decideIn <= 0 && this.grounded && !this.topExit) {
      if (B.springBack > 0 && ctx.time >= this.springAt && d < 4 && Math.abs(dy) <= AI.sameLevel && this.history.length >= 2 && !this.history.includes('rush') && this.spring(ctx, at)) return;
      // the rush after a spring back starts only while he is on the player's screen
      const shown = this.rushOwed === null || this.onScreen(ctx);
      if (!shown && ctx.time < this.rushOwed!) {
        this.wantYaw = want;
        return;
      }
      const a = this.choose(ctx, at, d, dy, shown && this.mayRushAt(ctx, at));
      if (a) {
        this.wantYaw = want;
        if (Math.abs(angleDiff(this.yaw, want)) > deg(AI.aimDeg)) return; // he turns first: no tell off target
        if (this.start(ctx, a, at)) return;
        this.decideIn = 0.1; // the squad's slot or token is taken: ask again shortly
      }
    }
    if (!myTurn || dy > B.leapMaxRise) {
      this.waitTurn(ctx, at, d, partners.find((o) => o.attacking()) ?? partners[0] ?? null);
      return;
    }
    const level = Math.abs(dy) <= AI.sameLevel;
    const near = level && d <= B.combo.stand + 0.3;
    // near enough, but through a wall: no blow gets there, so he goes on walking (round it; takeCover gives up)
    const walled = near && !this.clearLine(ctx, at);
    // (a player just over his guardBox's edge: right up to it, or he would stop short of a reach he has)
    const over = this.guardBox !== null && !this.inCourt(at.x, at.z);
    if (!near || walled) this.go(ctx, at, d > 5 ? B.chaseSpeed : 4.5, level && !walled && !over ? B.combo.stand : 0.3);
    if (d <= 5 && !(walled && this.routeUntil > ctx.time)) this.wantYaw = want;
  }

  /** Is `at` beyond his guardBox by more than his swing reaches? (false for one without a guardBox) */
  private beyondBox(at: Vec3): boolean {
    const c = this.guardBox;
    // (as far as the blade goes from the nearest place he can stand: off a corner too)
    return c !== null && Math.hypot(at.x - clamp(at.x, c.min.x, c.max.x), at.z - clamp(at.z, c.min.z, c.max.z)) > B.combo.range;
  }
  /** Once a step, with a guardBox: has the player gone beyond his reach, or come back? For one who comes back he leaves his
   *  cover, and starts nothing for edge.settle s. (A fight that begins with the player inside has no such wait: he was never out.) */
  private watchEdge(ctx: SimContext): void {
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    const out = !!p && this.beyondBox(p.pos);
    if (this.playerOut && p && !out) {
      this.settleUntil = ctx.time + B.edge.settle;
      this.cover = this.prog = null;
      this.noReachSince = null;
    }
    this.playerOut = out && (this.aware === 'alert' || this.aware === 'searching');
  }
  /** With a guardBox he rushes only at a player who stands in it: where he takes him to be, and in truth. */
  private mayRushAt(ctx: SimContext, at: Vec3): boolean {
    return !this.guardBox || (this.inCourt(at.x, at.z) && !!ctx.player && this.inCourt(ctx.player.pos.x, ctx.player.pos.z));
  }

  /** Nothing solid between his chest and a player at `at`. */
  private clearLine(ctx: SimContext, at: Vec3): boolean {
    return ctx.physics.lineOfSight({ x: this.pos.x, y: this.pos.y + CHEST, z: this.pos.z }, { x: at.x, y: at.y + 1.0, z: at.z });
  }
  /** Is `at` on a resume shrine's ground? (no attack starts at a player there) */
  private atShrine(ctx: SimContext, at: Vec3): boolean {
    return (ctx.level.checkpoints ?? []).some((c) => c.shrine && distXZ(c.pos, at) <= B.shrine && Math.abs(c.pos.y - at.y) <= 3);
  }
  /**
   * HIGH GROUND IS NO FREE KILL: a player out of his reach (`barred`: too high or at a shrine; else no headway toward him
   * for cover.after s) is not stood under — he goes where that player cannot see him, or backs off when nothing hides him.
   */
  private takeCover(ctx: SimContext, at: Vec3, barred: boolean): boolean {
    const C = B.cover;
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

  /** Waiting: pair.ringMin–ringMax out, never straight behind the player as the attacker sees him (a way out stays). */
  private waitTurn(ctx: SimContext, at: Vec3, d: number, attacker: Actor | null): void {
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
    const r = clamp(d, B.pair.ringMin, B.pair.ringMax);
    if (turn || Math.abs(d - r) > 0.15) {
      const g = { x: at.x + Math.sin(bearing) * r, y: this.pos.y, z: at.z + Math.cos(bearing) * r };
      if (this.supported(ctx, this.pos, g.x, g.z, AI.maxDrop)) this.go(ctx, g, d > 9 ? B.chaseSpeed : B.ringSpeed, 0.2);
      else if (d > r) this.go(ctx, at, B.ringSpeed, r);
    }
    if (d < 9) this.wantYaw = yawToward(this.pos, at);
  }

  private onScreen(ctx: SimContext): boolean {
    return !!ctx.player && inPlayerView(ctx, ctx.player as Actor & { yaw?: number }, { x: this.pos.x, y: this.pos.y + CHEST, z: this.pos.z }, 42);
  }
  private choose(ctx: SimContext, at: Vec3, d: number, dy: number, mayRush: boolean): BerserkerAttack | null {
    const spent = (a: BerserkerAttack) => this.history[0] === a && (B.neverTwice || this.history[1] === a);
    const level = Math.abs(dy) <= AI.sameLevel;
    const clear = this.clearLine(ctx, at);
    if (level && d <= B.combo.start && clear && !spent('combo') && this.rushOwed === null) return 'combo';
    const opts: BerserkerAttack[] = [];
    // the chop: a gap, a target above or below, or right in his face once the combo is spent
    const near = !level || spent('combo') ? 0 : B.chop.minRange;
    if (this.seen && d >= near && d <= B.chop.maxRange && !spent('chop') && this.chopLanding(ctx, at)) opts.push('chop');
    if (mayRush && level && clear && d >= (this.rushOwed !== null ? B.springRushMin : B.rush.minRange) && d <= B.rush.maxRange && !spent('rush') && this.laneClear(ctx, at) && this.laneReaches(ctx, at, d)) opts.push('rush', 'rush');
    // THE LESSON: a rush he can make comes first, until it is one of his last two attacks (so it opens every fight begun
    // from a distance, whatever his id's dice say)
    if (opts.includes('rush') && !this.history.includes('rush')) return 'rush';
    if (opts.length) return opts[Math.min(opts.length - 1, Math.floor(this.rng.next() * opts.length))];
    return level && d <= B.combo.start && clear ? 'combo' : null;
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
    if ((ctx.level.checkpoints ?? []).some((c) => c.shrine && segmentDistXZ(this.pos, end, c.pos) <= B.shrine && Math.abs(c.pos.y - this.pos.y) <= 3)) return false;
    for (const o of ctx.actors) {
      if (o === this || !o.alive() || o.faction !== this.faction || Math.abs(o.pos.y - this.pos.y) > H) continue;
      const dx = o.pos.x - this.pos.x;
      const dz = o.pos.z - this.pos.z;
      const along = dx * f.x + dz * f.z;
      if (along > 0 && along < B.rush.maxDistance + 0.5 && Math.abs(dx * f.z - dz * f.x) < R + 0.7) return false;
    }
    return true;
  }

  /** Squad admission (a slot clear of every mate's strike, a melee token), then the tell. */
  private start(ctx: SimContext, a: BerserkerAttack, at: Vec3): boolean {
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
    if (book && !book.canLand(this.id, times[0], last, ARCHER.shotSpacing)) return false;
    if (!this.echoes.canAll(sq, times) || !sq.requestMelee(this.id)) return false;
    this.echoes.reserve(sq, times);
    book?.reserve(this.id, times[0], last);
    this.attack = a;
    this.rushOwed = null;
    this.edgeLoss = 0; // (only here: stepping in and out at the edge gains a thrower nothing)
    this.stats[a]++;
    this.once = new HitOnce();
    this.swingIdx = 0;
    this.stepLeft = a === 'combo' ? B.combo.stepIn : 0;
    this.locked = false;
    this.prog = null;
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
    const at = this.target(ctx) ?? this.lastKnown;
    switch (this.action) {
      case 'tell':
      case 'retell':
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
        if (++this.swingIdx >= B.combo.swings) this.endStrike(ctx, 'recover', B.combo.recover);
        else {
          const len = B.combo.gap - B.combo.active;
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
    this.attack = null;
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
  }
  private standUp(): void {
    if (!this.seated) return;
    this.seated = false;
    this.flourish = 0;
    this.setAction('standUp', B.sitStandUp);
  }
  /** One strike's contact: once per target, and on the player through the squad's contact gate. */
  private contact(ctx: SimContext, t: Actor): boolean {
    if (!this.once.first(t.id)) return false;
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
   */
  private laneAlong(ctx: SimContext, yaw: number): { a: Vec3; b: Vec3; halfWidth: number; run: number } {
    const f = forwardFromYaw(yaw);
    let len = 0;
    const at = { ...this.pos };
    while (len < B.rush.maxDistance - 1e-9) {
      const x = this.pos.x + f.x * (len + 0.1);
      const z = this.pos.z + f.z * (len + 0.1);
      if (!this.supported(ctx, at, x, z, AI.rushDrop) || this.inGrowth(ctx, x, at.y, z)) break;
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
    const run = Math.min(len, B.rush.maxDistance);
    const halfWidth = R + B.rush.contactMargin + BODY_SIZE.player.radius;
    return {
      a: { x: this.pos.x - f.x * halfWidth, y: this.pos.y, z: this.pos.z - f.z * halfWidth },
      b: { x: this.pos.x + f.x * (run + halfWidth), y: at.y, z: this.pos.z + f.z * (run + halfWidth) },
      halfWidth,
      run,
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
    if (step <= 1e-6 || !this.supported(ctx, this.pos, this.pos.x + f.x * step, this.pos.z + f.z * step, AI.rushDrop)) {
      // his run is spent, or a lip / water ahead: he stops short (at the very first step his lane never lit: it is called off)
      this.endStrike(ctx, 'recover', B.rush.recover);
      return;
    }
    const start = { ...this.pos };
    const body: Body = { pos: this.pos, vel: { x: (f.x * step) / ctx.dt, y: -0.5, z: (f.z * step) / ctx.dt }, radius: R, height: H };
    const c = ctx.physics.moveAndCollide(body, ctx.dt, { wasGrounded: true, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
    this.grounded = c.grounded;
    this.rushLeft -= step;
    // he never slides out of his lane: a glance off something hard ends the run where he last stood on the line
    const aside = Math.abs((this.pos.x - start.x) * f.z - (this.pos.z - start.z) * f.x);
    if (aside > 0.02) this.pos = { ...start };
    if (this.guardBox) this.keepInBox(ctx, start.x, start.y, start.z);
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
    // whatever tall thing stops him stuns him, square on or clipped at a shoulder (the King's rule)
    const wall = c.walls.find((w) => w.normal.x * f.x + w.normal.z * f.z < -0.05);
    const top = !wall ? -Infinity : wall.solid ? wall.solid.box.max.y : ctx.physics.terrainHeight(this.pos.x + f.x * (R + 1), this.pos.z + f.z * (R + 1));
    if (wall && top - this.pos.y >= AI.rushWall) {
      this.stats.wallStuns++;
      ctx.events.emit('shake', { trauma: 0.35 });
      ctx.events.emit('wallContact', { id: this.id, pos: { x: this.pos.x + f.x * R, y: this.pos.y + CHEST, z: this.pos.z + f.z * R }, normal: { ...wall.normal } });
      this.endStrike(ctx, 'stun', B.rush.wallStun);
    } else this.endStrike(ctx, 'recover', B.rush.recover);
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
      if (!ctx.physics.isFree(bodyBox({ pos: { x: p.x, y: p.y + 0.05, z: p.z }, radius: R, height: H - 0.05 }))) return false;
    }
    return true;
  }
  private landable(ctx: SimContext, x: number, z: number, y: number): Vec3 | null {
    const s = standable(ctx.physics, x, z, y, R, H);
    return s && this.inCourt(s.x, s.z) && s.y - this.pos.y <= B.leapMaxRise && this.pos.y - s.y <= B.leapMaxDrop && !this.tooDeep(ctx, s.x, s.z, s.y) ? s : null;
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
      this.endStrike(ctx, 'recover', B.combo.recover); // nowhere to land: he stumbles, open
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
    const prev = { ...this.pos };
    const next = this.arc(clamp(this.actionT / this.actionLen, 0, 1), chop ? B.chop.apex : AI.hopApex);
    this.grounded = false;
    if (!ctx.physics.isFree(bodyBox({ pos: { x: next.x, y: next.y + 0.05, z: next.z }, radius: R, height: H - 0.05 }))) {
      // something shut in his way since he took off (a gate, a ward): never into it — he drops from where he is, no strike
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
    ctx.events.emit('land', { id: this.id, pos: { ...at }, impact: chop ? 12 : 8 });
    if (!chop) {
      this.prog = null;
      this.setAction('land', AI.hopRecover);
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
      if (this.barredGround(ctx, spot) || this.atShrine(ctx, spot)) continue;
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
  /** Is x / z inside his court (courtMargin: with his whole body; in a guardBox his centre, edges inside), `beyond` m of grace
   *  added? (true for one with no court) */
  private inCourt(x: number, z: number, beyond = 0): boolean {
    const c = this.court;
    const m = this.courtMargin - beyond;
    return !c || (x >= c.min.x + m && x <= c.max.x - m && z >= c.min.z + m && z <= c.max.z - m);
  }
  private supported(ctx: SimContext, from: Vec3, x: number, z: number, maxDrop: number): boolean {
    if (!this.inCourt(x, z) && this.inCourt(from.x, from.z)) return false; // (one outside it may always walk back in)
    if (!supportedAt(ctx.physics, from, x, z, R, H, maxDrop)) return false;
    return !this.tooDeep(ctx, x, z, ctx.physics.groundHeight(x, z, from.y + MOVE.stepHeight + 0.05).y);
  }
  /**
   * THE EDGE OF HIS GUARDBOX, for motion that `supported` never judged: a push out of other bodies, a slide along a wall, a way
   * out of a solid or off a trunk's top. After a step begun at x / y / z inside and ended outside he stands at the edge, else
   * where the step began, else (neither is free) where physics left him. One already outside is not moved: he walks back in.
   */
  private keepInBox(ctx: SimContext, x: number, y: number, z: number): void {
    const c = this.guardBox;
    // (1e-6: a point of a leap's arc may round to a hair outside, and he is held all the same)
    if (!c || this.inCourt(this.pos.x, this.pos.z) || !this.inCourt(x, z, 1e-6)) return;
    const ex = clamp(this.pos.x, c.min.x, c.max.x);
    const ez = clamp(this.pos.z, c.min.z, c.max.z);
    const overX = this.pos.x - ex;
    const overZ = this.pos.z - ez;
    // (as laneAlong tests a body: one that only touches a wall is free; and the edge never puts him into water or a kill zone)
    const free = (px: number, py: number, pz: number) => ctx.physics.isFree(bodyBox({ pos: { x: px, y: py + 0.05, z: pz }, radius: R * 0.98, height: H - 0.1 })) && !hazardFor(ctx.physics, { x: px, y: py, z: pz }, R, H);
    if (free(ex, this.pos.y, ez)) {
      this.pos.x = ex;
      this.pos.z = ez;
    } else if (free(x, y, z)) this.pos = { x, y, z };
    else return;
    // as at a wall: none of his speed is left through it. Sliding off a top he may not stand on he is turned back over it instead,
    // or he would hang on its rim at the edge for good
    if (overX !== 0) this.vel.x = this.topExit ? -Math.sign(overX) * Math.abs(this.vel.x) : 0;
    if (overZ !== 0) this.vel.z = this.topExit ? -Math.sign(overZ) * Math.abs(this.vel.z) : 0;
  }
  /** Walk to `goal` (height counts): straight, by a planned route when he is stuck or cannot see it, or by a leap down. */
  private go(ctx: SimContext, goal: Vec3, speed: number, arrive: number): SteerResult {
    const c = this.court;
    const m = this.courtMargin;
    if (c && !this.inCourt(goal.x, goal.z)) goal = { x: clamp(goal.x, c.min.x + m + 0.1, c.max.x - m - 0.1), y: goal.y, z: clamp(goal.z, c.min.z + m + 0.1, c.max.z - m - 0.1) };
    const d = distXZ(this.pos, goal);
    if (d <= arrive && Math.abs(goal.y - this.pos.y) <= 1.2) {
      this.prog = null;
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
    const stuck = ctx.time - this.prog.t;
    if (stuck >= AI.stuckAfter) {
      this.routeUntil = ctx.time + AI.routeFor;
      if (this.pos.y - goal.y > 0.5 && this.hopDown(ctx, goal)) return 'moving';
    }
    const eye = (q: Vec3) => ({ x: q.x, y: q.y + 0.6, z: q.z });
    let wp = goal;
    if (this.routeUntil > ctx.time || (d > 4 && !ctx.physics.lineOfSight(eye(this.pos), eye(goal)))) {
      wp = this.routeTo(ctx, goal) ?? goal;
      // on a route that gets there, headway is counted along it, and he stays on it: going round is not being stuck
      if (this.plan?.whole && this.plan.path?.length) {
        const path = this.plan.path;
        let left = distXZ(this.pos, path[0]);
        for (let i = 1; i < path.length; i++) left += distXZ(path[i - 1], path[i]);
        if (this.prog.left === undefined || left < this.prog.left - AI.progress) {
          this.prog.left = left;
          this.prog.t = ctx.time;
          this.routeUntil = ctx.time + AI.routeFor;
        }
      }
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
      const r = this.planner.path(this.pos, goal, Infinity, ctx.time);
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

  private integrate(ctx: SimContext): void {
    const dt = ctx.dt;
    const fromX = this.pos.x; // (before the push out of other bodies, which moves him too)
    const fromY = this.pos.y;
    const fromZ = this.pos.z;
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
    if (!this.dead && !this.seated && !this.locked && (this.action === 'none' || stepping)) {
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
    if ((c.capStop || (c.grounded && isUnstandableTop(c.groundSolid))) && offTrunkTop(c, body, ctx, { yaw: this.yaw, home: this.post })) this.topExit = true;
    else if (c.grounded) this.topExit = false;
    if (this.guardBox) this.keepInBox(ctx, fromX, fromY, fromZ);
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
      pos: { ...this.pos },
      vel: { ...this.vel },
      yaw: this.yaw,
      anim: this.anim,
      animTime: this.animTime,
      animProgress: this.dead ? clamp(this.deadTime / NINJA.corpseTime, 0, 1) : this.action !== 'none' && this.actionLen > 0 ? clamp(this.actionT / this.actionLen, 0, 1) : this.flourish > 0 ? 1 - this.flourish / AI.alertFlourish : 0,
      comboIndex: this.attack === 'combo' ? Math.min(this.swingIdx, B.combo.swings - 1) : 0,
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
      aim: null,
      targetId: this.aware === 'alert' && !this.dead ? this.playerId : null,
      finishable: this.finishable(),
      wounded: this.alive() && this.health.hp <= this.health.max * B.finishHpFrac,
      ...(this.left ? { presence: 0 } : {}),
      ...(tell ? { telegraph: this.tellKind(), ...(committed ? { telegraphCommitted: true } : {}) } : {}),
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
    if (!p || !this.admit(ctx) || this.dead) return false;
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
/** Horizontal distance from `p` to the segment a–b. */
function segmentDistXZ(a: Vec3, b: Vec3, p: Vec3): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const l2 = dx * dx + dz * dz;
  const t = l2 > 1e-12 ? clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / l2, 0, 1) : 0;
  return Math.hypot(a.x + dx * t - p.x, a.z + dz * t - p.z);
}

export const isBerserker = (a: Actor): a is BerserkerActor => a instanceof BerserkerActor;
