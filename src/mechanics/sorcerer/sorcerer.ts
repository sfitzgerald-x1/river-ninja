// THE SORCERER (ninja class 'sorcerer'; user, 2026-12-22: "he can levitate like the empress, but drops after attacking and
// cools for a moment, he can cast a subset of the fire spells of the empress and has a slightly lower hp than a ninja").
//
//   unaware (post / patrol / sitting) → suspicious → alert, exactly as a red ninja senses → searching → walks home
//   alert: keeps 8–14 m on foot, no melee → RISE (0.4 s, to 2.5 m) → CHARGE (1.2 s, the tell) → the spell leaves him and
//     he DROPS on that step → COOL (2.0 s from the landing, rooted: THE OPENING) → REST (1.5 s, walking only) → …
//   ANY hit while he is off the ground breaks the cast (its warning is cancelled), and he lands STUNNED 1.0 s, then cools.
//
// WHAT MAKES HIM FAIR, in code (not only by placement):
//  - one sorcerer at a time has a cast or fire in the air (`busySorcerer`); each cast also takes one of the archers' shared
//    turns (archer/pressure), the squad's throw token, a slot in its 0.8 s shot book and its 0.25 s blow spacing;
//  - the FAN starts only from inside the player's view; otherwise only the RING, whose warning lies at the player's feet;
//  - no cast at a player near a resume shrine (unless he struck first: the archers' answer rule) or in a lantern glade;
//  - where his fire may burn: spells.ts `patchAllowed`.
import type { Actor, AnimState, Awareness, CharacterView, EnemySpawn, HitInfo, Level, SimContext } from '../../core/contract';
import { BODY_SIZE } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { clamp, dampAngle, dist3, distXZ, forwardFromYaw, Rng, wrapAngle } from '../../core/math';
import { bodyBox, type Body } from '../../core/physics';
import { ARCHER_AI, shotBookFor } from '../archer';
import { maySlot, noteArrow, stampEligible, type Eligibility, type PressureArcher, type PressureFacts } from '../archer/pressure';
import { DROP_HIT_KIND, dropNumbers } from '../combat/drop';
import { hazardAt, NinjaActor, safeTravel, squadFor, Steering, type Squad } from '../enemies';
import { deliverHit, EVADED, Health, launchOf, makeHit, NO_HIT, type HitResultEx } from '../shared/damage';
import { bossHoldsAlliesAt, classVariance, isEnemyActor, type AlertReason, type EnemyActor, type EnemyDeps } from '../shared/enemy';
import { applyGravity, isUnstandableTop, offTrunkTop, placeOnGround } from '../shared/kinematics';
import { assassinationOpening, canHear, canSee, detectionRate, inPlayerView, isPhased, isUnawareForAssassination, stealthOf } from '../shared/perception';
import { bodyNearby } from '../shared/rest';
import { applySeparation } from '../shared/separation';
import { chestOf, yawToward } from '../shared/targeting';
import { DROP, KNOCKDOWN, LAUNCH, MOVE, NINJA, REWARD, STEALTH } from '../shared/tuning';
import { Fire, inGlade, nearShrine, PALM, SORCERER, terrainUnder, type Spell } from './spells';

const R = BODY_SIZE.ninja.radius;
const H = BODY_SIZE.ninja.height;
const deg = (d: number) => (d * Math.PI) / 180;

/** Behaviour timings and distances that are not his numbers (SORCERER). */
export const SORCERER_AI = {
  replan: 0.4, // s between choices of where to stand
  fleeReach: 8, // m looked ahead when backing away
  fleeDeg: [0, 30, -30, 60, -60, 90, -90, 120, -120], // bearings tried, from straight away
  pushDrop: 1.5, // m: a blow or a shove never carries him over a deeper edge
  hitRevealRange: 4, // m: an attacker this close and in sight gives his place away; a farther one only a direction …
  hitTraceBack: 8, // … a point this far back along the blow
  respawnJump: 6,
  suspiciousPause: 0.6,
  lookSweep: 1.1,
  lookSweepDeg: 60,
  patrolPause: 1.5,
  alertFlourish: 0.4,
  standUp: 0.6,
  sit: { senseMul: 0.6, halfAngleDeg: 40, eyeHeight: 0.9 },
  returnStall: 6, // s without getting closer to his post before he settles where he is
  answerFor: 3, // s: a player who struck him from a shrine may be answered once
} as const;

type Act = 'none' | 'rise' | 'charge' | 'fall' | 'stun' | 'cool';
type React = 'none' | 'hurt' | 'stagger' | 'down' | 'getUp' | 'launched';

/** One opening, for the benches: from his feet touching down. */
export interface Opening {
  landedAt: number;
  /** knocked out of the air (stun, then cooling) or after his own cast */
  broken: boolean;
  /** player's distance when he landed */
  distance: number;
}
export interface SorcererDebug {
  act: Act;
  actT: number;
  react: React;
  awareness: Awareness;
  meter: number;
  spell: Spell | null;
  openLeft: number;
  restLeft: number;
  waiting: string | null;
  goal: Vec3 | null;
  lastKnown: Vec3 | null;
}

const LIVE = new WeakMap<object, Map<number, SorcererActor>>();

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

  private readonly variance: { speed: number; cooldown: number };
  private readonly rng: Rng;
  private readonly steer: Steering;
  private post: Vec3;
  private readonly home: Vec3;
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
  private topExit = false;

  // senses
  private aware: Awareness = 'unaware';
  private alertReason: AlertReason = 'sight';
  private meter = 0;
  private seen = false;
  private heard = false;
  private sinceSeen = Infinity;
  private lastKnown: Vec3 | null = null;
  private lastKnownVel: Vec3 = { x: 0, y: 0, z: 0 };
  private lastKnownAt = -Infinity;
  private prevPlayerPos: Vec3 | null = null;
  private prevReturns: number | null = null;
  private playerId: number | null = null;
  private stim: Vec3 | null = null;
  private pauseT = 0;
  private lookT = 0;
  private lookBase = 0;
  private arrived = false;
  private stateT = 0;
  private returning = false;
  private returnBest = Infinity;
  private returnStall = 0;
  private sitting = false;
  private standT = 0;
  private flourish = 0;
  private shoutIn: number | null = null;
  private readonly playerShots = new Set<number>();
  private noiseAt: Vec3 | null = null;

  // the loop
  private act: Act = 'none';
  private actT = 0;
  /** hover: where he rose from and how high he may go */
  private baseY = 0;
  private lift = 0;
  private spell: Spell | null = null;
  private lastSpell: Spell | null = null;
  private castAt: Vec3 | null = null;
  private broken = false;
  private restLeft = 0;
  private readonly fire: Fire;
  private slotTo: number | null = null;
  private readonly elig: Eligibility = { eligibleAt: -Infinity, eligibleSince: -Infinity, waitFor: null, admitAt: -Infinity };
  private answers: number[] = [];
  private waiting: string | null = null;
  private goal: Vec3 | null = null;
  private planAt = 0;
  private dive: { from: Vec3; to: Vec3 } | null = null;
  private diveStruckAt = -Infinity;

  // reactions, death, lifecycle
  private react: React = 'none';
  private reactT = 0;
  private downImmune = 0;
  private juggles = 0;
  private fromLaunch = false;
  private dead = false;
  private finished = false;
  private assassinated = false;
  private deadTime = 0;
  private squad: Squad | null = null;
  private admission: 'pending' | 'admitted' | 'inert' = 'pending';
  private retired = false;
  private unlisten: (() => void)[] = [];
  private lastCtx: SimContext | null = null;
  private anim: AnimState = 'idle';
  private animTime = 0;

  /** (benches, tests) */
  readonly stats = { casts: { fan: 0, ring: 0 }, broken: 0, calledOff: 0, openings: [] as Opening[] };

  constructor(
    spawn: EnemySpawn,
    private readonly deps: EnemyDeps,
  ) {
    this.id = spawn.id;
    this.groupId = spawn.groupId;
    this.fortId = spawn.fortId;
    this.pos = { ...spawn.pos };
    this.post = { ...spawn.pos };
    this.home = { ...spawn.pos };
    this.yaw = this.wantYaw = this.postYaw = spawn.yaw;
    this.route = spawn.patrol && spawn.patrol.length > 1 ? spawn.patrol.map((p) => ({ ...p })) : null;
    this.rests = spawn.rest === 'sit' && !this.route;
    this.sitting = this.rests;
    this.rng = new Rng((Math.imul(spawn.id, 2654435761) ^ 0x50c3) >>> 0);
    this.steer = new Steering(this.rng.chance(0.5) ? 1 : -1);
    this.variance = classVariance(spawn.id);
    this.fire = new Fire(spawn.id);
    // no burn tick of his lands on top of a squad-mate's blow
    this.fire.admit = (ctx, victim) => victim !== ctx.player || !this.squad || this.squad.canSlash(this.id, ctx.time, ctx.time);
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
  /** Off the ground by his own magic: rising, hovering or dropping. */
  airborne(): boolean {
    return this.act === 'rise' || this.act === 'charge' || this.act === 'fall';
  }
  /** A cast under way or fire of his still in the air (a corpse's bolts count until they land). */
  casting(): boolean {
    return (this.alive() && (this.act === 'rise' || this.act === 'charge')) || this.fire.inAir();
  }
  canBeAssassinatedBy(attacker: Actor): boolean {
    if (!this.alive() || this.airborne()) return false;
    return (isUnawareForAssassination(this.aware) || isPhased(attacker)) && assassinationOpening(attacker, this) !== null;
  }
  launchable(): boolean {
    return this.alive() && this.grounded && !this.airborne() && this.react !== 'launched' && this.downImmune <= 0;
  }
  /** Executable: staggered, downed or launched like any light enemy; in the stun of a broken cast only at half health. */
  finishable(): boolean {
    if (!this.alive()) return false;
    if (this.react === 'stagger' || this.react === 'down' || this.react === 'getUp' || this.react === 'launched') return true;
    return this.act === 'stun' && this.health.hp <= this.health.max / 2;
  }
  wounded(): boolean {
    return this.alive() && this.health.hp <= this.health.max * REWARD.streak.tier3FinishHpFrac;
  }
  /** Seconds of his opening left (stun and cooling); 0 when he is not open. */
  openLeft(): number {
    if (this.act === 'stun') return Math.max(0, SORCERER.stun - this.actT) + SORCERER.cool;
    return this.act === 'cool' ? Math.max(0, SORCERER.cool - this.actT) : 0;
  }
  debug(): SorcererDebug {
    return { act: this.act, actT: this.actT, react: this.react, awareness: this.aware, meter: this.meter, spell: this.spell, openLeft: this.openLeft(), restLeft: this.restLeft, waiting: this.waiting, goal: this.goal, lastKnown: this.lastKnown };
  }

  /** The archers' turn budget reads him as a shooter: his turn runs from the rise to the end of the cooling. Reads only. */
  pressureFacts(): PressureFacts {
    const live = this.alive();
    const shooting = this.act === 'rise' || this.act === 'charge';
    const cooling = this.act === 'fall' || this.act === 'stun' || this.act === 'cool';
    return {
      shootingAt: live && shooting ? this.slotTo : null,
      coolingAt: live && cooling ? this.slotTo : null,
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
    if (this.dead || !this.placed || this.route || this.fire.live()) return false;
    if (this.aware !== 'unaware' || this.meter > 0 || this.act !== 'none' || this.react !== 'none' || !this.grounded) return false;
    if (this.vel.x !== 0 || this.vel.y !== 0 || this.vel.z !== 0 || this.wish.x !== 0 || this.wish.z !== 0) return false;
    if (this.restLeft > 0 || this.standT > 0 || this.flourish > 0 || this.downImmune > 0 || this.shoutIn !== null || this.returning || this.noiseAt) return false;
    return Math.abs(wrapAngle(this.yaw - this.wantYaw)) <= 1e-9;
  }
  canSleep(ctx?: SimContext): boolean {
    if (this.admission === 'inert' || this.retired) return true;
    if (!ctx || this.admission !== 'admitted' || !this.squad) return false;
    if (this.dead) return this.grounded && this.corpseExpired() && !this.fire.live();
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
    const now = () => this.lastCtx ?? ctx;
    this.unlisten = [
      ctx.events.on('playerDied', () => this.standDown(now())),
      ctx.events.on('playerRespawn', () => this.standDown(now())),
      ctx.events.on('fireZoneEnd', (e) => this.fire.onZoneEnd(e.id)),
      ctx.events.on('dropStart', (e) => {
        if (e.ownerId === this.playerId) this.dive = { from: { ...e.from }, to: { ...e.to } };
      }),
      ctx.events.on('throw', (e) => {
        if (e.ownerId === this.playerId && (e.kind ?? 'shuriken') === 'shuriken') this.playerShots.add(e.projectileId);
      }),
      ctx.events.on('projectileImpact', (e) => {
        this.fire.onImpact(now(), e.projectileId, e.pos, e.onEntity);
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
    for (const u of this.unlisten) u();
    this.unlisten = [];
    if (this.squad?.members.get(this.id) === this) this.releaseClaims();
  }
  private releaseClaims(): void {
    this.slotTo = null;
    this.releaseLanding();
    this.squad?.release(this.id);
  }
  private releaseLanding(): void {
    if (!this.squad) return;
    this.squad.releaseInterval(`sorcerer:${this.id}`);
    shotBookFor(this.squad).cancel(this.id);
    this.squad.releaseThrow(this.id);
  }
  /** The player fell, or the run resumes: his fire goes out, he forgets and walks home (his own wounds stay). */
  private standDown(ctx: SimContext): void {
    if (this.dead || this.retired) {
      this.fire.clear(ctx);
      return;
    }
    this.breakOff(ctx);
    this.fire.clear(ctx);
    this.prevPlayerPos = null;
    this.shoutIn = null;
    this.noiseAt = null;
    if (this.aware !== 'unaware') this.becomeUnaware(ctx);
    else this.meter = 0;
  }

  // ---------------------------------------------------------------- awareness
  private setAwareness(ctx: SimContext, level: Awareness, reason: AlertReason): void {
    if (this.aware === level) return;
    this.aware = level;
    this.stateT = 0;
    this.arrived = false;
    this.goal = null;
    this.planAt = 0;
    this.steer.resetEpisode();
    if (level !== 'unaware' && this.sitting) {
      this.sitting = false;
      this.standT = SORCERER_AI.standUp;
    }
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
    this.returning = false;
    this.setAwareness(ctx, 'suspicious', reason);
  }
  private becomeAlert(ctx: SimContext, reason: AlertReason, at: Vec3, vel: Vec3 | null = null): void {
    this.know(at, vel, ctx.time);
    this.meter = 1;
    this.sinceSeen = 0;
    if (this.aware === 'alert') return;
    this.alertReason = reason;
    this.flourish = this.react === 'none' && this.act === 'none' ? SORCERER_AI.alertFlourish : 0;
    this.returning = false;
    this.wantYaw = yawToward(this.pos, at);
    this.setAwareness(ctx, 'alert', reason);
    if (reason !== 'group') this.shoutIn ??= NINJA.shoutDelay;
  }
  private becomeUnaware(ctx: SimContext): void {
    this.meter = 0;
    this.stim = null;
    this.returning = true;
    this.returnBest = Infinity;
    this.returnStall = 0;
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
    const lost = () => this.aware === 'alert' && this.sinceSeen >= NINJA.trackGrace + NINJA.loseSightTime && !this.airborne();
    if (!p) {
      drain();
      if (lost()) this.lose(ctx);
      return;
    }
    // a hazard put the player back somewhere else: he is lost, and nothing aimed at the old place is kept
    const n = (p as { hazardReturns?: number }).hazardReturns;
    const moved = n !== undefined ? this.prevReturns !== null && n !== this.prevReturns : !!this.prevPlayerPos && dist3(this.prevPlayerPos, p.pos) > SORCERER_AI.respawnJump;
    this.prevReturns = n ?? null;
    this.prevPlayerPos = { ...p.pos };
    if (moved) {
      this.breakOff(ctx);
      this.fire.cutBolts();
      if (this.aware === 'alert') this.lose(ctx);
    }
    const awake = this.aware === 'alert' || this.aware === 'searching';
    const sit = SORCERER_AI.sit;
    const s = canSee(ctx, this, p, {
      range: awake ? NINJA.visionRangeAlert : NINJA.visionRange * (this.sitting ? sit.senseMul : 1),
      halfAngleDeg: this.sitting ? sit.halfAngleDeg : NINJA.visionHalfAngleDeg,
      upDeg: NINJA.visionUpDeg,
      downDeg: NINJA.visionDownDeg,
      eyeHeight: this.sitting ? sit.eyeHeight : NINJA.eyeHeight,
    });
    this.heard = this.sitting ? stealthOf(p).noiseRadius * sit.senseMul > dist3(p.pos, this.pos) : canHear(this.pos, p);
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
    const pl = ctx.player;
    const his = !!pl && hit.attackerId === pl.id;
    if (hit.kind === 'finisher') {
      const tier3 = (hit as { finisherTier3?: boolean }).finisherTier3 === true && this.wounded();
      if (his && pl.alive() && (this.finishable() || tier3)) {
        const r = this.health.damage(Math.max(hit.damage, this.health.hp));
        this.fire.cutBolts(); // (an execution never costs a heart to its victim's last bolt)
        this.finished = true;
        this.yaw = this.wantYaw = yawToward(this.pos, pl.pos);
        this.die(ctx, false);
        this.vel = { x: 0, y: 0, z: 0 };
        this.updateAnim(0);
        return { applied: true, damage: r.damage, killed: true, executed: true };
      }
      hit = { ...hit, kind: 'swipe', heavy: false };
    }
    // the same dive never strikes him twice: once out of the air (strikeByDive), once more where he fell
    if (hit.kind === 'drop' && ctx.time - this.diveStruckAt < 1) return EVADED;
    const silent = hit.kind === 'assassination';
    const r = this.health.damage(silent ? Math.max(hit.damage, this.health.hp) : hit.damage);
    if (his && r.damage > 0) this.answers.push(ctx.time);
    if (r.killed) {
      this.die(ctx, silent);
      return { applied: true, damage: r.damage, killed: true };
    }
    this.flourish = this.standT = 0;
    if (this.sitting) this.sitting = false;
    const done = (staggered: boolean): HitResultEx => {
      this.learnFromHit(ctx, hit, his);
      return { applied: true, damage: r.damage, killed: false, ...(staggered ? { staggered: true } : {}) };
    };
    if (this.airborne()) {
      if (!this.broken) this.stats.broken++;
      this.breakOff(ctx);
      this.broken = true;
      return done(true);
    }
    if (this.react === 'launched') {
      if (this.juggles < LAUNCH.juggleMax) this.vel.y = LAUNCH.juggleVy * LAUNCH.juggleFalloff ** this.juggles++;
      return done(true);
    }
    if (this.react === 'down' || this.react === 'getUp') return done(false);
    // (his opening runs on through every reaction: a hit never ends or lengthens it)
    if (this.launchable() && launchOf(hit) > 0) {
      this.setReact('launched');
      this.juggles = 0;
      this.fromLaunch = true;
      this.vel = { x: hit.knockback.x * 0.2, y: launchOf(hit), z: hit.knockback.z * 0.2 };
      this.grounded = false;
    } else if (hit.kind === 'legSweep' && this.downImmune <= 0 && this.grounded) {
      this.setReact('down');
      this.vel = { x: hit.knockback.x * 0.3, y: 0, z: hit.knockback.z * 0.3 };
    } else {
      const was = this.react;
      if (hit.heavy) this.setReact('stagger');
      else if (was !== 'stagger') this.setReact('hurt');
      this.vel = { ...hit.knockback, y: this.grounded ? hit.knockback.y : Math.min(this.vel.y, hit.knockback.y) };
      this.grounded = false;
    }
    return done(this.react !== 'hurt');
  }
  private setReact(r: React): void {
    this.react = r;
    this.reactT = 0;
  }
  /** A surviving hit alerts him; it gives the attacker's place away only from close by and in sight. */
  private learnFromHit(ctx: SimContext, hit: HitInfo, his: boolean): void {
    const p = ctx.player;
    if (his && p && distXZ(p.pos, this.pos) <= SORCERER_AI.hitRevealRange && !isPhased(p) && ctx.physics.lineOfSight(chestOf(this), chestOf(p))) return this.becomeAlert(ctx, 'hit', p.pos);
    const k = hit.knockback;
    const l = Math.hypot(k.x, k.z);
    if (l < 1e-3) return this.becomeAlert(ctx, 'hit', this.lastKnown ?? this.pos);
    const from = chestOf(this);
    const to = { x: from.x - (k.x / l) * SORCERER_AI.hitTraceBack, y: from.y, z: from.z - (k.z / l) * SORCERER_AI.hitTraceBack };
    const wall = ctx.physics.raycast(from, to);
    const at = wall ? wall.point : to;
    this.becomeAlert(ctx, 'hit', { x: at.x, y: ctx.physics.groundHeight(at.x, at.z, at.y).y, z: at.z });
  }
  private die(ctx: SimContext, silent: boolean): void {
    this.dead = true;
    this.assassinated = silent;
    this.fire.dropRing(ctx); // (bolts already thrown fly on, as an archer's arrow does; ground already burning burns out)
    this.act = 'none';
    this.react = 'none';
    this.spell = null;
    this.shoutIn = null;
    this.releaseClaims();
  }
  /** Stop a cast that has not left him: its warnings are taken back and he falls. */
  private breakOff(ctx: SimContext): void {
    if (this.act === 'rise' || this.act === 'charge') {
      ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: 'fire', duration: 0 });
      this.fire.dropRing(ctx);
      this.releaseLanding();
      this.spell = null;
      this.startFall();
    }
  }
  private startFall(): void {
    this.act = 'fall';
    this.actT = 0;
    this.vel = { x: 0, y: 0, z: 0 };
    this.grounded = false;
  }
  /** The player's dive passing through his hovering body strikes him there (the kit itself only strikes at the ground). */
  private strikeByDive(ctx: SimContext): void {
    const p = ctx.player;
    const d = this.dive;
    if (!d || !p) return;
    if (p.view().anim !== 'dropAttack') {
      if (ctx.time - this.diveStruckAt > 1 && p.view().grounded) this.dive = null;
      return;
    }
    if (!this.airborne() || distXZ(p.pos, this.pos) > DROP.directRadius || p.pos.y > this.pos.y + H + 0.2 || p.pos.y < this.pos.y - 0.2) return;
    this.dive = null;
    const n = dropNumbers(d.from.y - p.pos.y);
    const at = ctx.time;
    deliverHit(ctx, this, makeHit(p, this, { kind: DROP_HIT_KIND, damage: n.directDamage, knockback: 0, heavy: true, poiseDamage: n.directPoise, from: { ...p.pos } }));
    this.diveStruckAt = at;
  }

  // ---------------------------------------------------------------- update
  update(ctx: SimContext): void {
    if (!this.admit(ctx)) return;
    this.lastCtx = ctx;
    const dt = ctx.dt;
    if (!this.placed) {
      this.placed = true;
      placeOnGround(ctx.physics, this.pos, R);
      this.supportY = this.pos.y;
    }
    this.squad!.join(this);
    this.health.tick(dt);
    this.fire.update(ctx);
    this.wish = { x: 0, z: 0 };
    this.steer.clearOutputs();
    this.steer.tick(dt);
    if (this.dead) {
      this.deadTime += dt;
      if (!this.finished || this.deadTime >= REWARD.finisher.duration) this.integrate(ctx);
      this.updateAnim(dt);
      return;
    }
    this.flourish = Math.max(0, this.flourish - dt);
    this.standT = Math.max(0, this.standT - dt);
    this.downImmune = Math.max(0, this.downImmune - dt);
    this.stateT += dt;
    this.strikeByDive(ctx);
    if (!this.dead) this.perceive(ctx);
    if (this.dead) return;
    if (this.noiseAt) {
      if (this.aware === 'unaware' || this.aware === 'suspicious') this.becomeSuspicious(ctx, this.noiseAt, 'noise');
      this.noiseAt = null;
    }
    const helpless = this.react === 'down' || this.react === 'getUp' || this.react === 'launched';
    if (this.shoutIn !== null && !helpless && (this.shoutIn -= dt) <= 0) this.shout(ctx);
    this.stepReaction(dt);
    this.stepLoop(ctx);
    const free = this.react === 'none' && this.act === 'none' && this.standT <= 0;
    if (free && this.flourish > 0) {
      if (this.lastKnown) this.wantYaw = yawToward(this.pos, this.lastKnown);
    } else if (free) {
      if (this.aware === 'unaware') this.idle(ctx);
      else if (this.aware === 'alert') this.fight(ctx);
      else this.investigate(ctx, this.aware === 'searching');
    }
    this.integrate(ctx);
    this.updateAnim(dt);
  }

  private stepReaction(dt: number): void {
    if (this.react === 'none') return;
    this.reactT += dt;
    if (this.react === 'launched') {
      if (this.grounded && this.reactT > 0.1) this.setReact('getUp');
      return;
    }
    if (this.reactT < this.reactLength() - 1e-9) return;
    if (this.react === 'down') return this.setReact('getUp');
    if (this.react === 'getUp') this.downImmune = KNOCKDOWN.immunity;
    this.fromLaunch = false;
    this.setReact('none');
  }

  // ---------------------------------------------------------------- the loop: rise, charge, fall, stun, cool, rest
  private stepLoop(ctx: SimContext): void {
    if (this.act === 'none') {
      this.restLeft = Math.max(0, this.restLeft - ctx.dt);
      return;
    }
    this.actT += ctx.dt;
    switch (this.act) {
      case 'rise':
      case 'charge': {
        if (this.act === 'rise') {
          const t = clamp(this.actT / SORCERER.rise, 0, 1);
          this.hoverTo(ctx, this.lift * (1 - (1 - t) * (1 - t)));
          if (t >= 1) {
            this.act = 'charge';
            this.actT = 0;
            this.vel = { x: 0, y: 0, z: 0 };
            // THE RING is laid where the player stands as the charge begins, and stays there: the whole charge is its warning
            if (this.spell === 'ring') {
              const now = this.target(ctx);
              const g = (now && terrainUnder(ctx.physics, now)) ?? this.castAt!;
              this.castAt = { ...g };
              this.fire.warnRing(ctx, g, SORCERER.charge);
            }
          }
        }
        const P = this.target(ctx);
        // (the ring's place is fixed; the fan follows him until it leaves)
        if (P && this.spell === 'fan') this.castAt = P;
        if (this.castAt) this.wantYaw = yawToward(this.pos, this.castAt);
        if (this.act === 'charge' && this.actT >= SORCERER.charge - 1e-9) this.release(ctx);
        break;
      }
      case 'fall':
        if (this.grounded) {
          this.land(ctx);
        }
        break;
      case 'stun':
        if (this.actT >= SORCERER.stun - 1e-9) {
          this.act = 'cool';
          this.actT = 0;
        }
        break;
      case 'cool':
        if (this.actT >= SORCERER.cool - 1e-9) {
          this.act = 'none';
          this.actT = 0;
          this.slotTo = null;
          this.restLeft = SORCERER.rest * this.variance.cooldown;
        }
        break;
    }
  }
  private hoverTo(ctx: SimContext, h: number): void {
    const y = this.baseY + h;
    if (y <= this.pos.y) return;
    // (something moved over him since he started: he hovers under it)
    if (!ctx.physics.isFree(bodyBox({ pos: { x: this.pos.x, y: y + 0.05, z: this.pos.z }, radius: R, height: H }))) return;
    this.vel = { x: 0, y: (y - this.pos.y) / Math.max(ctx.dt, 1e-6), z: 0 };
    this.pos.y = y;
    this.grounded = false;
  }
  private release(ctx: SimContext): void {
    const p = ctx.player;
    const spell = this.spell;
    if (spell === 'ring' && this.fire.ring) {
      this.fire.light(ctx);
      this.stats.casts.ring++;
    } else if (spell === 'fan' && p && p.alive() && this.sinceSeen <= NINJA.trackGrace && this.castAt) {
      const chest = this.seen ? chestOf(p) : { x: this.castAt.x, y: this.castAt.y + 1, z: this.castAt.z };
      for (const b of this.fire.castFan(ctx, { x: this.pos.x, y: this.pos.y + PALM, z: this.pos.z }, chest, this.deps)) noteArrow(ctx.physics, b, this, p.id);
      this.stats.casts.fan++;
    } else {
      // the player is out of his sight: nothing leaves his hand; he drops and cools all the same
      this.stats.calledOff++;
      this.breakOff(ctx);
      return;
    }
    this.lastSpell = spell;
    this.startFall();
  }
  private land(ctx: SimContext): void {
    this.act = this.broken ? 'stun' : 'cool';
    this.actT = 0;
    this.squad!.releaseThrow(this.id);
    const p = ctx.player;
    this.stats.openings.push({ landedAt: ctx.time, broken: this.broken, distance: p ? distXZ(p.pos, this.pos) : NaN });
    this.broken = false;
    this.spell = null;
  }

  /** Another sorcerer casting at the player, or with fire still in the air (whoever's group he is in). */
  private busySorcerer(ctx: SimContext): boolean {
    return ctx.actors.some((a) => a !== this && a instanceof SorcererActor && !a.retired && a.casting());
  }
  /** Which spell, if any, he may cast at a player standing at `P` now. */
  private pickSpell(ctx: SimContext, P: Vec3): { spell: Spell; ground: Vec3 | null } | null {
    const p = ctx.player!;
    const ground = terrainUnder(ctx.physics, P);
    const w = ground && ctx.physics.waterAt(P.x, P.z);
    const ring = ground && !(w && w.depth > 0.05) ? ground : null;
    const fan = inPlayerView(ctx, p, { x: this.pos.x, y: this.pos.y + PALM, z: this.pos.z }, SORCERER.viewHalfDeg);
    if (fan && (!ring || this.lastSpell !== 'fan')) return { spell: 'fan', ground: null };
    return ring ? { spell: 'ring', ground: ring } : null;
  }
  /** Start a cast if every rule allows it; else say what he waits for. */
  private tryCast(ctx: SimContext, P: Vec3): boolean {
    const p = ctx.player!;
    const no = (why: string) => {
      this.waiting = why;
      return false;
    };
    if (!this.seen || !this.grounded) return no('sight');
    if (distXZ(this.pos, P) > SORCERER.castRange) return no('range');
    if (this.fortId !== undefined && bossHoldsAlliesAt(ctx, this.fortId)) return no('the boss holds');
    if (inGlade(ctx.level, P)) return no('glade');
    this.answers = this.answers.filter((t) => ctx.time - t <= SORCERER_AI.answerFor);
    const sheltered = nearShrine(ctx.level, P, ARCHER_AI.noDraw.shrineR, ARCHER_AI.noDraw.shrineDy);
    if (sheltered && !this.answers.length) return no('shrine');
    // room to hover, and a clear line from up there
    let lift = 0;
    for (let y = 0.25; y <= SORCERER.height + 1e-6; y += 0.25) {
      if (!ctx.physics.isFree(bodyBox({ pos: { x: this.pos.x, y: this.pos.y + y + 0.05, z: this.pos.z }, radius: R, height: H }))) break;
      lift = y;
    }
    if (lift < SORCERER.minHeight) return no('ceiling');
    if (!ctx.physics.lineOfSight({ x: this.pos.x, y: this.pos.y + lift + PALM, z: this.pos.z }, chestOf(p))) return no('line');
    const pick = this.pickSpell(ctx, P);
    if (!pick) return no('no spell');
    // from here on he could really cast: he is a waiter in the shared queue
    stampEligible(this.elig, ctx.time, ctx.dt, p.id);
    if (this.busySorcerer(ctx)) return no('another sorcerer');
    // when it lands: the fan from the soonest a player running into it is met, to its flight past him; the ring while it closes
    const at = ctx.time + SORCERER.rise + SORCERER.charge;
    const d = distXZ(this.pos, P);
    const win = pick.spell === 'ring' ? { from: at, to: at + SORCERER.ring.closeTime } : { from: at + Math.max(0, d - 1) / (SORCERER.fan.speed + MOVE.sprintSpeed), to: at + (d + 1) / SORCERER.fan.speed };
    const sq = this.squad!;
    const book = shotBookFor(sq);
    if (!book.canLand(this.id, win.from, win.to, SORCERER.shotSpacing)) return no('shot spacing');
    for (let t = win.from; t < win.to + 0.1; t += 0.1) if (!sq.canSlash(this.id, Math.min(t, win.to), ctx.time)) return no('blow spacing');
    this.elig.admitAt = ctx.time;
    if (!maySlot(ctx.physics, ctx.actors, this, p.id, ctx.time, ctx.dt, false, SORCERER.rise + SORCERER.charge + SORCERER.cool)) return no('turn');
    if (!sq.requestThrow(this.id)) return no('throw token');
    if (sheltered) this.answers.shift();
    this.waiting = null;
    this.slotTo = p.id;
    book.reserve(this.id, win.from, win.to);
    sq.reserveInterval(`sorcerer:${this.id}`, this.id, win.from, win.to, ctx.time);
    this.spell = pick.spell;
    this.castAt = { ...(pick.ground ?? P) };
    this.baseY = this.pos.y;
    this.lift = lift;
    this.broken = false;
    this.act = 'rise';
    this.actT = 0;
    this.goal = null;
    this.vel = { x: 0, y: 0, z: 0 };
    this.wantYaw = yawToward(this.pos, P);
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: 'fire', duration: SORCERER.rise + SORCERER.charge });
    return true;
  }

  // ---------------------------------------------------------------- on foot
  private moveTo(ctx: SimContext, goal: Vec3, speed: number, arrive: number, face = true): 'arrived' | 'moving' | 'blocked' {
    const r = this.steer.seek(ctx.physics, { pos: this.pos, vel: this.vel, grounded: this.grounded }, goal, speed * this.variance.speed, arrive, ctx.dt);
    this.wish = { x: this.steer.wish.x, z: this.steer.wish.z };
    if (face && this.steer.moveYaw !== null) this.wantYaw = this.steer.moveYaw;
    return r;
  }
  private fight(ctx: SimContext): void {
    const P = this.target(ctx);
    if (!P) return;
    this.wantYaw = yawToward(this.pos, P);
    if (this.restLeft <= 0 && this.tryCast(ctx, P)) return;
    const resting = this.restLeft > 0;
    const speed = resting ? SORCERER.walkSpeed : SORCERER.moveSpeed;
    const d = distXZ(this.pos, P);
    if (ctx.time >= this.planAt) {
      this.planAt = ctx.time + SORCERER_AI.replan;
      this.goal = d < SORCERER.keepMin ? this.awayFrom(ctx, P, d) : null;
    }
    if (this.goal) this.moveTo(ctx, this.goal, speed, 0.4, false);
    else if (d > SORCERER.keepMax || !this.seen || (!resting && this.waiting === 'line')) this.moveTo(ctx, P, speed, SORCERER.keepMin + 1, !this.seen);
  }
  /** The point within reach that gains the most distance from `P`: safe footing, no deep drop on the way. */
  private awayFrom(ctx: SimContext, P: Vec3, d0: number): Vec3 | null {
    const back = yawToward(P, this.pos);
    let best: Vec3 | null = null;
    let gain = 0.75;
    for (const b of SORCERER_AI.fleeDeg) {
      const f = forwardFromYaw(back + deg(b));
      const from = { x: this.pos.x, y: this.pos.y + 0.9, z: this.pos.z };
      const wall = ctx.physics.raycast(from, { x: from.x + f.x * SORCERER_AI.fleeReach, y: from.y, z: from.z + f.z * SORCERER_AI.fleeReach });
      const len = safeTravel(ctx.physics, this.pos, f, Math.max(0, (wall ? wall.t : 1) * SORCERER_AI.fleeReach - 0.6), 0.5);
      const q = { x: this.pos.x + f.x * len, y: this.pos.y, z: this.pos.z + f.z * len };
      const g = distXZ(q, P) - d0 - Math.abs(b) * 0.005;
      if (g <= gain) continue;
      gain = g;
      best = q;
    }
    return best;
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
      if (this.moveTo(ctx, at, NINJA.investigateSpeed, searching ? 3 : 1.2) !== 'moving') {
        this.arrived = true;
        this.lookT = 0;
        this.lookBase = this.yaw;
        if (!searching) this.stateT = 0;
      } else if (!searching && this.stateT > SORCERER_AI.returnStall) this.arrived = true;
    } else {
      this.lookT += ctx.dt;
      this.wantYaw = this.lookBase + Math.sin((this.lookT / SORCERER_AI.lookSweep) * Math.PI) * deg(SORCERER_AI.lookSweepDeg);
    }
    if (searching ? this.stateT >= NINJA.searchTime : this.arrived && this.stateT >= NINJA.suspiciousTime) this.becomeUnaware(ctx);
  }
  private idle(ctx: SimContext): void {
    if (this.route) {
      this.returning = false;
      if (this.routePause > 0) {
        this.routePause -= ctx.dt;
        if (this.routePause <= 0) this.routeIdx = (this.routeIdx + 1) % this.route.length;
      } else if (this.moveTo(ctx, this.route[this.routeIdx], NINJA.patrolSpeed, 0.3) !== 'moving') this.routePause = SORCERER_AI.patrolPause;
      return;
    }
    if (!this.returning) {
      this.wantYaw = this.postYaw;
      return;
    }
    const d = distXZ(this.pos, this.post);
    if (d < this.returnBest - 0.1) {
      this.returnBest = d;
      this.returnStall = 0;
    } else this.returnStall += ctx.dt;
    if (this.moveTo(ctx, this.post, NINJA.patrolSpeed, 0.25) === 'moving' && this.returnStall < SORCERER_AI.returnStall) return;
    this.returning = false;
    this.wish = { x: 0, z: 0 };
    this.wantYaw = this.postYaw;
    if (distXZ(this.pos, this.post) > 1) this.post = { ...this.pos }; // (no way home: he settles here)
    this.sitting = this.rests;
  }

  // ---------------------------------------------------------------- body
  /** May his feet go to x / z: no hazard, and no drop deeper than `drop` below where he last stood? */
  private footing(ctx: SimContext, x: number, z: number, drop: number): boolean {
    const y = ctx.physics.groundHeight(x, z, this.pos.y + MOVE.stepHeight).y;
    return this.supportY - y <= drop && !hazardAt(ctx.physics, { x, y, z });
  }
  private integrate(ctx: SimContext): void {
    const dt = ctx.dt;
    // (rising and hovering are placed by hoverTo: no gravity, no shoves)
    if (this.act === 'rise' || this.act === 'charge') {
      this.yaw = wrapAngle(dampAngle(this.yaw, this.wantYaw, NINJA.turnRate, dt));
      return;
    }
    const reeling = this.react !== 'none' || this.dead;
    const want = reeling || this.act !== 'none' ? { x: 0, z: 0 } : this.wish;
    const rate = NINJA.accel * (this.grounded ? 1 : 0.5) * (reeling ? 0.35 : 1) * dt;
    const dx = want.x - this.vel.x;
    const dz = want.z - this.vel.z;
    const l = Math.hypot(dx, dz);
    if (!this.topExit) {
      this.vel.x = l <= rate ? want.x : this.vel.x + (dx / l) * rate;
      this.vel.z = l <= rate ? want.z : this.vel.z + (dz / l) * rate;
    }
    if (this.steer.jump && this.grounded && !reeling && this.act === 'none') {
      this.vel.y = NINJA.jumpSpeed;
      this.grounded = false;
    }
    if (!this.dead) {
      const before = { ...this.pos };
      applySeparation(ctx, this, { pos: this.pos, vel: this.vel, radius: R, height: H }, this.grounded);
      if ((before.x !== this.pos.x || before.z !== this.pos.z) && !this.footing(ctx, this.pos.x, this.pos.z, SORCERER_AI.pushDrop) && this.footing(ctx, before.x, before.z, SORCERER_AI.pushDrop)) this.pos = before;
      // a blow never carries him into a hazard or over a deep edge (on his own feet the steering already sees to it)
      if (!this.topExit && (this.vel.x || this.vel.z) && !this.footing(ctx, this.pos.x + this.vel.x * dt, this.pos.z + this.vel.z * dt, reeling ? SORCERER_AI.pushDrop : 6)) this.vel.x = this.vel.z = 0;
      if (this.react === 'none' && this.act !== 'stun') this.yaw = wrapAngle(dampAngle(this.yaw, this.wantYaw, NINJA.turnRate, dt));
    }
    this.vel.y = applyGravity(this.vel.y, dt);
    if (!this.dead && this.vel.y > 0 && !hazardAt(ctx.physics, this.pos) && hazardAt(ctx.physics, { x: this.pos.x, y: this.pos.y + this.vel.y * dt, z: this.pos.z })) this.vel.y = 0;
    const body: Body = { pos: this.pos, vel: this.vel, radius: R, height: H };
    const c = ctx.physics.moveAndCollide(body, dt, { wasGrounded: this.grounded, stepHeight: MOVE.stepHeight, snapDown: this.act === 'fall' ? 0 : MOVE.snapDown });
    if ((c.capStop || (c.grounded && isUnstandableTop(c.groundSolid))) && offTrunkTop(c, body, ctx, { home: this.home })) this.topExit = true;
    else if (c.grounded) this.topExit = false;
    this.grounded = c.grounded;
    if (this.grounded) this.supportY = this.pos.y;
    this.steer.observeWalls(c.walls);
    if (!this.dead && (ctx.physics.inZone(this.bounds(), 'killVolume') || this.pos.y < ctx.level.bounds.min.y + 2)) {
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
        return this.fromLaunch ? LAUNCH.landGetUp : KNOCKDOWN.getUp;
      default:
        return 0.6;
    }
  }
  private currentAnim(): AnimState {
    if (this.dead) return this.finished && this.deadTime < REWARD.finisher.duration ? 'finished' : this.assassinated ? 'assassinated' : 'dead';
    if (this.react !== 'none') return this.react === 'down' ? 'knockdown' : this.react;
    switch (this.act) {
      case 'rise':
      case 'charge':
        return 'levitate';
      case 'fall':
        return this.spell && !this.broken ? 'cast' : 'fall';
      case 'stun':
        return 'stagger';
      case 'cool':
        return 'recover';
    }
    if (this.standT > 0) return 'standUp';
    if (this.sitting) return 'sit';
    if (this.flourish > 0) return 'alerted';
    if (!this.grounded) return this.vel.y > 0 ? 'jump' : 'fall';
    const v = Math.hypot(this.vel.x, this.vel.z);
    if (v > NINJA.investigateSpeed + 0.5) return 'run';
    if (v > 0.3) return 'walk';
    return this.aware === 'suspicious' || this.aware === 'searching' ? 'suspicious' : 'idle';
  }
  private progress(): number {
    if (this.dead) return clamp(this.deadTime / NINJA.corpseTime, 0, 1);
    if (this.react !== 'none') return clamp(this.reactT / this.reactLength(), 0, 1);
    switch (this.act) {
      case 'none':
        return this.standT > 0 ? 1 - this.standT / SORCERER_AI.standUp : this.flourish > 0 ? 1 - this.flourish / SORCERER_AI.alertFlourish : 0;
      case 'fall':
        return clamp(this.actT / 0.4, 0, 1);
      default:
        return clamp(this.actT / SORCERER[this.act], 0, 1);
    }
  }
  private updateAnim(dt: number): void {
    const a = this.currentAnim();
    this.animTime = a === this.anim ? this.animTime + dt : 0;
    this.anim = a;
  }
  view(): CharacterView {
    const up = !this.dead && (this.act === 'rise' || this.act === 'charge');
    const leaving = !this.dead && this.act === 'fall' && this.spell !== null && !this.broken;
    const open = this.dead ? 0 : this.openLeft();
    return {
      id: this.id,
      kind: 'ninja',
      ninjaClass: 'sorcerer',
      pos: { ...this.pos },
      vel: { ...this.vel },
      yaw: this.yaw,
      anim: this.anim,
      animTime: this.animTime,
      animProgress: this.progress(),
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
      finishable: this.finishable(),
      wounded: this.wounded(),
      ...(up ? { telegraph: 'fire' as const } : {}),
      ...((up || leaving) && this.spell
        ? {
            castPattern: this.spell,
            castPhase: up ? (this.act as 'rise' | 'charge') : ('release' as const),
            castT: this.progress(),
            ...(this.castAt ? { castAim: yawToward(this.pos, this.castAt) } : {}),
          }
        : {}),
      ...(open > 0 ? { exposed: true, exposedLeft: open } : {}),
    };
  }
}

export const createSorcerer = (spawn: EnemySpawn, _level: Level, deps: EnemyDeps): SorcererActor => new SorcererActor(spawn, deps);
export const isSorcerer = (a: Actor): a is SorcererActor => a instanceof SorcererActor;
