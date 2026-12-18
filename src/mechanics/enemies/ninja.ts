// Red enemy ninja (3D): body, awareness FSM, squad combat (melee + throw), reactions. Plan §4.
// Senses the player ONLY through shared/perception; deals every hit through shared/damage deliverHit.
// Numbers come from shared/tuning NINJA / MOVE; NINJA_AI holds the few behaviour timings the table does not cover.
import type { Actor, AnimState, Awareness, CharacterView, EnemySpawn, HitInfo, Level, SimContext, SurfaceKind } from '../../core/contract';
import { BODY_SIZE } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { clamp, dampAngle, distXZ, forwardFromYaw, norm3, Rng, sub3, wrapAngle } from '../../core/math';
import { bodyBox, type Body } from '../../core/physics';
import { deliverHit, Health, makeHit, NO_HIT, type HitResultEx } from '../shared/damage';
import { isEnemyActor, throwShuriken, type AlertReason, type EnemyActor, type EnemyDeps } from '../shared/enemy';
import { deg, facingWedge, HitOnce, hostileTo, swipePlaneNormal, targetsInWedge, type Wedge } from '../shared/hitbox';
import { applyGravity, placeOnGround } from '../shared/kinematics';
import { assassinationOpening, canHear, canSee, detectionRate, isUnawareForAssassination, type Sighting } from '../shared/perception';
import { chestOf, yawToward } from '../shared/targeting';
import { MOVE, NINJA } from '../shared/tuning';
import { squadFor, type Squad } from './squad';
import { hazardAt, Steering } from './steer';

const R = BODY_SIZE.ninja.radius;
const H = BODY_SIZE.ninja.height;

/** Behaviour timings not in the tuning table (plan §4 states them). */
export const NINJA_AI = {
  patrolPause: 1.5, // s at each patrol point
  suspiciousPause: 0.6, // s: turn to the stimulus before walking to it
  alertFlourish: 0.4, // s: 'alerted' reaction (rooted)
  lookSweep: 1.1, // s between yaw sweeps while investigating / searching
  lookSweepDeg: 70, // yaw sweep amplitude
  unreachableTime: 2, // s without progress toward the player → hold and throw
  unreachableRetry: 3, // s as an "unreachable" thrower before trying to path again
  overheadRate: 6, // the player standing overhead (roof / cliff / crate) counts as no progress this many times faster
  progressStep: 1, // m the distance to the player must shrink to count as progress
  trackGrace: 0.6, // s after losing sight an alert ninja still knows where the player is
  meleeRearm: 0.8, // s after releasing a melee token before taking one again (lets others rotate in)
  throwHoldMax: 2.5, // s a thrower may hold its token without getting a shot off
  throwRelease: 0.15, // s 'throw' pose after the shuriken leaves
  throwSpawnAhead: 0.5, // m from the chest toward the player
  meleeLevel: 1.0, // |Δy| of the feet allowed for a slash
  lungeStop: 0.9, // m (centre to centre): the lunge never carries closer than this
  slashTiltDeg: 15, // swipe event plane tilt (diagonal cut)
  footstepWalk: 0.32,
  footstepRun: 0.24,
} as const;

type Action = 'none' | 'windup' | 'strike' | 'recover' | 'throwWindup' | 'throwRelease' | 'hurt' | 'stagger';
export type NinjaRole = 'none' | 'patrol' | 'guard' | 'return' | 'investigate' | 'search' | 'chase' | 'melee' | 'ring' | 'throw';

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
  seen: boolean;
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
  groupId: number;
}

export class NinjaActor implements EnemyActor {
  readonly id: number;
  readonly kind = 'ninja' as const;
  readonly faction = 'enemy' as const;
  readonly groupId: number;
  readonly health = new Health(NINJA.hp);
  pos: Vec3;
  vel: Vec3 = { x: 0, y: 0, z: 0 };
  yaw: number;

  private readonly rng: Rng;
  private readonly steer: Steering;
  private readonly post: Vec3;
  private readonly postYaw: number;
  private readonly route: Vec3[] | null;
  private routeIdx = 0;
  private routePause = 0;

  // body
  private placed = false;
  private grounded = false;
  private surface: SurfaceKind = 'terrain';
  private wantYaw: number;
  private forceVel: Vec3 | null = null;
  private footT = 0;

  // perception / awareness
  private aware: Awareness = 'unaware';
  /** Id of the player actor this ninja perceives (view().targetId while alert). */
  private playerId: number | null = null;
  private meter = 0;
  private seen = false;
  private sighting: Sighting | null = null;
  private sinceSeen = Infinity;
  private lastKnown: Vec3 | null = null;
  private stim: Vec3 | null = null;
  private suspPause = 0;
  private suspTime = 0;
  private arrived = false;
  private lookT = 0;
  private lookBase = 0;
  private lookSide: 1 | -1 = 1;
  private searchT = 0;
  private returning = false;
  private flourish = 0;
  private shoutIn: number | null = null;
  private shoutFlash = 0;

  // combat
  private squad: Squad | null = null;
  private role: NinjaRole = 'none';
  private action: Action = 'none';
  private actionT = 0;
  private hitOnce = new HitOnce();
  private lungeDir: Vec3 = { x: 0, y: 0, z: 1 };
  private lungeSpeed = 0;
  private meleeRearm = 0;
  private throwCooldown: number;
  private throwHold = 0;
  private aim: Vec3 | null = null;
  private progressRef = Infinity;
  private noProgress = 0;
  private unreachable = false;
  private unreachableT = 0;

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
    this.id = spawn.id;
    this.groupId = spawn.groupId;
    this.pos = { ...spawn.pos };
    this.post = { ...spawn.pos };
    this.yaw = this.wantYaw = this.postYaw = spawn.yaw;
    this.route = spawn.patrol && spawn.patrol.length > 0 ? spawn.patrol.map((p) => ({ ...p })) : null;
    this.rng = new Rng((spawn.id * 2654435761) >>> 0);
    this.steer = new Steering(this.rng.chance(0.5) ? 1 : -1);
    this.throwCooldown = this.rng.range(0, NINJA.throwCooldownMin * 0.5);
    if (this.route) this.routeIdx = this.nearestRoutePoint();
  }

  // ---------------------------------------------------------------- Actor basics
  bounds(): Box3 {
    return bodyBox({ pos: this.pos, radius: R, height: H });
  }
  eye(): Vec3 {
    return { x: this.pos.x, y: this.pos.y + NINJA.eyeHeight, z: this.pos.z };
  }
  alive(): boolean {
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
  canBeAssassinatedBy(attacker: Actor): boolean {
    return this.alive() && isUnawareForAssassination(this.awareness()) && assassinationOpening(attacker, this) !== null;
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
      visionRange: this.sighting?.range ?? (alertish ? NINJA.visionRangeAlert : NINJA.visionRange),
      halfAngleDeg: NINJA.visionHalfAngleDeg,
      seen: this.seen,
      lastKnown: this.lastKnown && this.aware !== 'unaware' ? { ...this.lastKnown } : null,
      stimulus: this.aware === 'suspicious' && this.stim ? { ...this.stim } : null,
      post: { ...this.post },
      shoutIn: this.shoutIn,
      shoutFlash: this.shoutFlash,
      unreachable: this.unreachable,
      holdsMelee: !!this.squad?.melee.has(this.id),
      holdsThrow: !!this.squad?.throwers.has(this.id),
      slot: this.squad?.slots.get(this.id) ?? null,
      groupId: this.groupId,
    };
  }

  // ---------------------------------------------------------------- awareness transitions
  private setAwareness(ctx: SimContext, level: Awareness): void {
    if (this.aware === level) return;
    this.aware = level;
    ctx.events.emit('awareness', { enemyId: this.id, pos: { ...this.pos }, level });
  }

  private startLook(): void {
    this.lookT = 0;
    this.lookBase = this.yaw;
    this.lookSide = this.rng.chance(0.5) ? 1 : -1;
  }

  private becomeSuspicious(ctx: SimContext, at: Vec3): void {
    this.stim = { ...at };
    this.suspTime = 0;
    this.arrived = false;
    if (this.aware === 'suspicious') return;
    this.suspPause = NINJA_AI.suspiciousPause;
    this.wantYaw = yawToward(this.pos, at);
    this.returning = false;
    this.setAwareness(ctx, 'suspicious');
  }

  private becomeAlert(ctx: SimContext, reason: AlertReason, at: Vec3 | null): void {
    if (at) this.lastKnown = { ...at };
    this.meter = 1;
    this.sinceSeen = Math.min(this.sinceSeen, 0);
    if (this.aware === 'alert') return;
    this.flourish = this.action === 'hurt' || this.action === 'stagger' ? 0 : NINJA_AI.alertFlourish;
    if (at) this.wantYaw = yawToward(this.pos, at);
    if (!this.unreachable) this.resetProgress();
    this.returning = false;
    this.setAwareness(ctx, 'alert');
    if (reason !== 'group' && this.shoutIn === null) this.shoutIn = NINJA.shoutDelay;
  }

  private becomeSearching(ctx: SimContext): void {
    this.releaseTokens();
    this.meter = 0.5;
    this.searchT = 0;
    this.arrived = false;
    this.setAwareness(ctx, 'searching');
  }

  private becomeUnaware(ctx: SimContext): void {
    this.releaseTokens();
    this.meter = 0;
    this.stim = null;
    this.returning = true;
    this.setAwareness(ctx, 'unaware');
  }

  notice(ctx: SimContext, at: Vec3, reason: AlertReason): void {
    if (this.dead) return;
    if (reason === 'group' || reason === 'hit' || reason === 'boss') {
      this.becomeAlert(ctx, reason, at);
      return;
    }
    // 'noise' | 'body'
    if (this.aware === 'alert') return;
    if (this.aware === 'searching') {
      this.lastKnown = { ...at };
      this.searchT = 0;
      this.arrived = false;
      return;
    }
    this.becomeSuspicious(ctx, at);
  }

  // ---------------------------------------------------------------- hits
  receiveHit(hit: HitInfo, ctx: SimContext): HitResultEx {
    if (this.dead) return NO_HIT;
    const silent = hit.kind === 'assassination';
    const r = this.health.damage(silent ? Math.max(hit.damage, this.health.hp) : hit.damage);
    if (r.killed) {
      this.die(hit, silent);
      return { applied: true, damage: r.damage, killed: true };
    }
    this.interruptAction();
    this.action = hit.heavy ? 'stagger' : 'hurt';
    this.actionT = 0;
    this.vel = { ...hit.knockback };
    this.grounded = false;
    this.flourish = 0;
    const attacker = ctx.actors.find((a) => a.id === hit.attackerId);
    this.becomeAlert(ctx, 'hit', attacker ? attacker.pos : hit.pos);
    return { applied: true, damage: r.damage, killed: false, staggered: hit.heavy };
  }

  private die(hit: HitInfo, silent: boolean): void {
    this.interruptAction();
    this.dead = true;
    this.assassinated = silent;
    this.shoutIn = null;
    this.deadTime = 0;
    this.vel = silent ? { x: 0, y: 0, z: 0 } : { ...hit.knockback };
  }

  private interruptAction(): void {
    this.action = 'none';
    this.actionT = 0;
    this.aim = null;
    this.forceVel = null;
    this.releaseTokens();
  }

  private releaseTokens(): void {
    if (!this.squad) return;
    if (this.squad.melee.has(this.id)) this.meleeRearm = NINJA_AI.meleeRearm;
    this.squad.release(this.id);
  }

  // ---------------------------------------------------------------- update
  update(ctx: SimContext): void {
    const dt = ctx.dt;
    if (!this.placed) {
      this.placed = true;
      placeOnGround(ctx.physics, this.pos, R);
    }
    if (!this.squad) this.squad = squadFor(ctx.physics, this.groupId);
    this.squad.join(this);
    this.health.tick(dt);
    this.steer.reset();
    this.steer.tick(dt);
    this.forceVel = null;
    this.shoutFlash = Math.max(0, this.shoutFlash - dt);

    if (this.dead) {
      this.deadTime += dt;
      this.integrate(ctx);
      this.updateAnim(dt);
      return;
    }

    this.meleeRearm = Math.max(0, this.meleeRearm - dt);
    this.throwCooldown = Math.max(0, this.throwCooldown - dt);
    this.flourish = Math.max(0, this.flourish - dt);

    this.perceive(ctx);
    if (this.shoutIn !== null) {
      this.shoutIn -= dt;
      if (this.shoutIn <= 0) this.shout(ctx);
    }

    if (this.action !== 'none') this.runAction(ctx);
    else if (this.flourish > 0) {
      this.role = 'none';
      if (this.lastKnown) this.wantYaw = yawToward(this.pos, this.lastKnown);
    } else {
      switch (this.aware) {
        case 'unaware':
          this.behaveUnaware(ctx);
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
    if (this.dead) return; // (a hit this step is handled by receiveHit)
    this.integrate(ctx);
    this.updateAnim(dt);
  }

  private perceive(ctx: SimContext): void {
    const dt = ctx.dt;
    const p = ctx.player;
    this.seen = false;
    this.playerId = p ? p.id : null;
    if (!p || !p.alive()) {
      this.sighting = null;
      this.sinceSeen += dt;
      if (this.aware !== 'alert') this.meter = Math.max(0, this.meter - NINJA.detectDrain * dt);
      if (this.aware === 'alert' && this.sinceSeen >= NINJA.loseSightTime) this.becomeSearching(ctx);
      return;
    }
    const alertish = this.aware === 'alert' || this.aware === 'searching';
    const s = canSee(ctx, this, p, {
      range: alertish ? NINJA.visionRangeAlert : NINJA.visionRange,
      halfAngleDeg: NINJA.visionHalfAngleDeg,
      upDeg: NINJA.visionUpDeg,
      downDeg: NINJA.visionDownDeg,
      eyeHeight: NINJA.eyeHeight,
    });
    this.sighting = s;
    if (s.seen) {
      this.seen = true;
      this.meter = Math.min(1, this.meter + detectionRate(s, p, NINJA) * dt);
      this.sinceSeen = 0;
      this.lastKnown = { ...p.pos };
    } else {
      this.sinceSeen += dt;
      if (this.aware !== 'alert') this.meter = Math.max(0, this.meter - NINJA.detectDrain * dt);
      else if (this.sinceSeen < NINJA_AI.trackGrace) this.lastKnown = { ...p.pos };
    }
    const heard = canHear(this.pos, p);
    switch (this.aware) {
      case 'unaware':
      case 'suspicious':
        if (this.meter >= 1) this.becomeAlert(ctx, 'sight', p.pos);
        else if ((s.seen && this.meter >= NINJA.suspiciousAt) || heard) this.becomeSuspicious(ctx, p.pos);
        break;
      case 'alert':
        if (!s.seen && heard) this.lastKnown = { ...p.pos };
        if (this.sinceSeen >= NINJA.loseSightTime) this.becomeSearching(ctx);
        break;
      case 'searching':
        if (this.meter >= 1) this.becomeAlert(ctx, 'sight', p.pos);
        else if (heard) {
          this.lastKnown = { ...p.pos };
          this.searchT = 0;
          this.arrived = false;
        }
        break;
    }
  }

  private shout(ctx: SimContext): void {
    this.shoutIn = null;
    this.shoutFlash = 0.6;
    const at = this.lastKnown ?? ctx.player?.pos ?? this.pos;
    for (const a of ctx.actors) {
      if (a === this || !a.alive() || !isEnemyActor(a) || a.groupId !== this.groupId) continue;
      if (Math.hypot(a.pos.x - this.pos.x, a.pos.y - this.pos.y, a.pos.z - this.pos.z) > NINJA.groupAlertRange) continue;
      a.notice(ctx, at, 'group');
    }
  }

  // ---------------------------------------------------------------- behaviours
  private moveTo(ctx: SimContext, goal: Vec3, speed: number, arrive: number) {
    const r = this.steer.seek(ctx.physics, { pos: this.pos, grounded: this.grounded }, goal, speed, arrive, ctx.dt);
    if (this.steer.moveYaw !== null) this.wantYaw = this.steer.moveYaw;
    return r;
  }

  private nearestRoutePoint(): number {
    let best = 0;
    let bd = Infinity;
    this.route!.forEach((p, i) => {
      const d = distXZ(p, this.pos);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    return best;
  }

  private behaveUnaware(ctx: SimContext): void {
    if (this.returning) {
      this.role = 'return';
      if (this.route) {
        this.routeIdx = this.nearestRoutePoint();
        this.returning = false;
      } else if (this.moveTo(ctx, this.post, NINJA.patrolSpeed, 0.25) !== 'moving') {
        this.returning = false;
        this.wantYaw = this.postYaw;
      }
      return;
    }
    if (!this.route) {
      this.role = 'guard';
      this.wantYaw = this.postYaw;
      return;
    }
    this.role = 'patrol';
    if (this.routePause > 0) {
      this.routePause -= ctx.dt;
      if (this.routePause <= 0) this.routeIdx = (this.routeIdx + 1) % this.route.length;
      else if (this.route.length > 1) this.wantYaw = yawToward(this.pos, this.route[(this.routeIdx + 1) % this.route.length]);
      return;
    }
    const target = this.route[this.routeIdx];
    if (this.moveTo(ctx, target, NINJA.patrolSpeed, 0.2) !== 'moving') this.routePause = this.route.length > 1 ? NINJA_AI.patrolPause : Infinity;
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
    const stim = this.stim ?? this.pos;
    if (this.suspPause > 0) {
      this.suspPause -= ctx.dt;
      this.wantYaw = yawToward(this.pos, stim);
    } else if (!this.arrived) {
      if (this.moveTo(ctx, stim, NINJA.investigateSpeed, 0.6) !== 'moving') {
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
    this.role = 'search';
    this.searchT += ctx.dt;
    const lk = this.lastKnown ?? this.post;
    if (!this.arrived) {
      if (this.moveTo(ctx, lk, NINJA.investigateSpeed, 0.8) !== 'moving') {
        this.arrived = true;
        this.startLook();
      }
    } else this.lookAround(ctx.dt);
    if (this.searchT >= NINJA.searchTime) this.becomeUnaware(ctx);
  }

  private resetProgress(): void {
    this.progressRef = Infinity;
    this.noProgress = 0;
  }

  private combat(ctx: SimContext): void {
    const squad = this.squad!;
    const p = ctx.player;
    const tracking = !!p && p.alive() && this.sinceSeen < NINJA_AI.trackGrace;
    const target = tracking && p ? p.pos : this.lastKnown;
    if (!target) {
      this.role = 'none';
      return;
    }
    const dxz = distXZ(this.pos, target);
    const dy = target.y - this.pos.y;

    // reachability: the player is overhead (roof / cliff), or the distance has not shrunk for a while → hold and throw
    if (this.unreachable) {
      this.unreachableT += ctx.dt;
      if (this.unreachableT >= NINJA_AI.unreachableRetry && !(dy > STEER_RISE && dxz < 4)) {
        this.unreachable = false;
        this.resetProgress();
      }
    }

    if (!tracking && !this.unreachable) {
      // lost the player: run to where they were last seen
      squad.release(this.id);
      this.role = 'chase';
      this.trackProgress(ctx, Math.hypot(dxz, dy), dxz, dy, true);
      this.moveTo(ctx, target, NINJA.chaseSpeed, 0.8);
      return;
    }

    const inMelee = dxz <= NINJA.meleeRange && Math.abs(dy) <= NINJA_AI.meleeLevel;
    const los = !!p && tracking && ctx.physics.lineOfSight(chestOf(this), chestOf(p));

    let role: NinjaRole;
    if (!this.unreachable && (squad.melee.has(this.id) || (this.meleeRearm <= 0 && squad.requestMelee(this.id)))) role = 'melee';
    else if (squad.throwers.has(this.id) || (this.throwCooldown <= 0 && (this.unreachable || (los && dxz <= NINJA.throwRangeMax)) && squad.requestThrow(this.id))) role = 'throw';
    else role = this.unreachable ? 'throw' : 'ring';
    if (role !== 'ring') squad.leaveRing(this.id);
    if (role !== 'melee') squad.releaseMelee(this.id);
    this.role = role;

    if (role === 'melee') {
      this.trackProgress(ctx, Math.hypot(dxz, dy), dxz, dy, !inMelee);
      if (inMelee && this.grounded && p) {
        this.wantYaw = yawToward(this.pos, p.pos);
        this.startWindup(ctx);
      } else {
        this.moveTo(ctx, target, NINJA.chaseSpeed, NINJA.meleeRange * 0.6);
        if (dxz <= NINJA.meleeRange) this.wantYaw = yawToward(this.pos, target);
      }
      return;
    }

    if (role === 'throw') {
      const holds = squad.throwers.has(this.id);
      if (holds) this.throwHold += ctx.dt;
      // keep (or get to) a distance inside the throw band, on our side of the player
      let goal: Vec3 | null = null;
      const away = norm3({ x: this.pos.x - target.x, y: 0, z: this.pos.z - target.z });
      if (dxz < NINJA.throwRangeMin) goal = { x: target.x + away.x * (NINJA.throwRangeMin + 1), y: this.pos.y, z: target.z + away.z * (NINJA.throwRangeMin + 1) };
      else if (dxz > NINJA.throwRangeMax) goal = { x: target.x + away.x * (NINJA.throwRangeMax - 1), y: this.pos.y, z: target.z + away.z * (NINJA.throwRangeMax - 1) };
      const r = goal ? this.moveTo(ctx, goal, NINJA.chaseSpeed, 0.5) : 'arrived';
      if (r !== 'moving') this.wantYaw = yawToward(this.pos, target);
      const inBand = dxz >= NINJA.throwRangeMin - 0.5 && dxz <= NINJA.throwRangeMax + 0.5;
      if (holds && los && p && this.grounded && (inBand || r !== 'moving') && dxz <= NINJA.throwRangeMax + 0.5) this.startThrow(ctx, p);
      else if (holds && this.throwHold >= NINJA_AI.throwHoldMax) {
        squad.releaseThrow(this.id);
        this.throwHold = 0;
        this.throwCooldown = NINJA.throwCooldownMin * 0.5;
      }
      return;
    }

    // ring: circle the player at an evenly spread slot
    const slot = squad.ringSlot(this.id, target);
    if (this.moveTo(ctx, slot, NINJA.chaseSpeed, 0.35) !== 'moving') this.wantYaw = yawToward(this.pos, target);
  }

  /** Progress bookkeeping toward the player; flips `unreachable` after NINJA_AI.unreachableTime without progress. */
  private trackProgress(ctx: SimContext, dist: number, dxz: number, dy: number, wantsCloser: boolean): void {
    if (!wantsCloser) {
      this.resetProgress();
      return;
    }
    const overhead = dy > STEER_RISE && dxz < 4;
    if (!overhead && dist < this.progressRef - NINJA_AI.progressStep) {
      this.progressRef = dist;
      this.noProgress = 0;
    } else this.noProgress += ctx.dt * (overhead ? NINJA_AI.overheadRate : 1);
    if (this.noProgress >= NINJA_AI.unreachableTime) {
      this.unreachable = true;
      this.unreachableT = 0;
      this.noProgress = 0;
      this.squad?.releaseMelee(this.id);
    }
  }

  // ---------------------------------------------------------------- actions
  private startWindup(ctx: SimContext): void {
    this.action = 'windup';
    this.actionT = 0;
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: 'slash', duration: NINJA.slashTelegraph });
  }

  private startThrow(ctx: SimContext, p: Actor): void {
    this.action = 'throwWindup';
    this.actionT = 0;
    this.throwHold = 0;
    this.wantYaw = yawToward(this.pos, p.pos);
    this.aim = norm3(sub3(chestOf(p), chestOf(this)));
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: 'throw', duration: NINJA.throwTelegraph });
  }

  private slashWedge(): Wedge {
    return facingWedge(chestOf(this), this.yaw, NINJA.slashRadius, NINJA.slashArcDeg, NINJA.slashHalfHeight);
  }

  private runAction(ctx: SimContext): void {
    this.role = this.action === 'throwWindup' || this.action === 'throwRelease' ? 'throw' : this.action === 'hurt' || this.action === 'stagger' ? 'none' : 'melee';
    this.actionT += ctx.dt;
    const t = this.actionT;
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    switch (this.action) {
      case 'hurt':
      case 'stagger':
        if (t >= (this.action === 'hurt' ? NINJA.hurtTime : NINJA.staggerTime)) this.endAction();
        return;
      case 'windup':
        if (p) this.wantYaw = yawToward(this.pos, p.pos);
        if (t >= NINJA.slashTelegraph) {
          // strike: lunge toward where the player is now, snap the facing, sweep the wedge
          this.action = 'strike';
          this.actionT = 0;
          this.hitOnce.reset();
          const goal = p ? p.pos : { x: this.pos.x + forwardFromYaw(this.yaw).x, y: this.pos.y, z: this.pos.z + forwardFromYaw(this.yaw).z };
          const flat = distXZ(this.pos, goal);
          if (flat > 1e-3) this.yaw = this.wantYaw = yawToward(this.pos, goal);
          this.lungeDir = forwardFromYaw(this.yaw);
          this.lungeSpeed = clamp((flat - NINJA_AI.lungeStop) / NINJA.slashLungeTime, 0, NINJA.slashLunge);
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
          this.lunge();
          this.strikeHits(ctx);
        }
        return;
      case 'strike':
        if (t < NINJA.slashLungeTime) this.lunge();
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
            this.meleeRearm = NINJA_AI.meleeRearm;
          }
        }
        return;
      case 'throwWindup': {
        if (p) {
          this.wantYaw = yawToward(this.pos, p.pos);
          this.aim = norm3(sub3(chestOf(p), chestOf(this)));
        }
        if (t >= NINJA.throwTelegraph) {
          if (p) {
            const chest = chestOf(this);
            const pc = chestOf(p);
            const d = norm3(sub3(pc, chest));
            const from = { x: chest.x + d.x * NINJA_AI.throwSpawnAhead, y: chest.y + d.y * NINJA_AI.throwSpawnAhead, z: chest.z + d.z * NINJA_AI.throwSpawnAhead };
            if (ctx.physics.lineOfSight(from, pc)) {
              const dir = norm3(sub3(pc, from));
              this.aim = dir;
              throwShuriken(ctx, this.deps.shuriken, {
                ownerId: this.id,
                faction: 'enemy',
                hitKind: 'enemyShuriken',
                damage: NINJA.shurikenDamage,
                pos: from,
                vel: { x: dir.x * NINJA.shurikenSpeed, y: dir.y * NINJA.shurikenSpeed, z: dir.z * NINJA.shurikenSpeed },
                gravity: 0,
              });
            }
          }
          this.action = 'throwRelease';
          this.actionT = 0;
          this.throwCooldown = this.rng.range(NINJA.throwCooldownMin, NINJA.throwCooldownMax);
          this.squad?.releaseThrow(this.id);
        }
        return;
      }
      case 'throwRelease':
        if (t >= NINJA_AI.throwRelease) this.endAction();
        return;
      case 'none':
        return;
    }
  }

  private lunge(): void {
    this.forceVel = { x: this.lungeDir.x * this.lungeSpeed, y: 0, z: this.lungeDir.z * this.lungeSpeed };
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
    const rooted = this.dead || this.flourish > 0 || this.action === 'windup' || this.action === 'recover' || this.action === 'throwWindup' || this.action === 'throwRelease';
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
    if (!this.dead && !reacting) this.yaw = wrapAngle(dampAngle(this.yaw, this.wantYaw, NINJA.turnRate, dt));
    // semi-implicit Euler: gravity into velocity first, then move
    this.vel.y = applyGravity(this.vel.y, dt);
    const body: Body = { pos: this.pos, vel: this.vel, radius: R, height: H };
    const was = this.grounded;
    const c = ctx.physics.moveAndCollide(body, dt, { wasGrounded: was, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
    this.grounded = c.grounded;
    if (this.dead) return;
    this.surface = c.groundSolid ? c.groundSolid.material : ctx.physics.inZone(this.bounds(), 'grass') ? 'grass' : ctx.physics.waterAt(this.pos.x, this.pos.z) ? 'water' : 'terrain';
    if (this.grounded && !was && c.impact.y < -2) ctx.events.emit('land', { id: this.id, pos: { ...this.pos }, impact: -c.impact.y });
    const speed = Math.hypot(this.vel.x, this.vel.z);
    if (this.grounded && speed > 0.5) {
      this.footT += dt;
      const every = speed > NINJA.investigateSpeed + 0.5 ? NINJA_AI.footstepRun : NINJA_AI.footstepWalk;
      if (this.footT >= every) {
        this.footT = 0;
        ctx.events.emit('footstep', { id: this.id, pos: { ...this.pos }, run: speed > NINJA.investigateSpeed + 0.5, surface: this.surface });
      }
    } else this.footT = 0;
    // out of the world: the ninja is lost (no shout)
    if (hazardAt(ctx.physics, this.pos) && ctx.physics.inZone(this.bounds(), 'killVolume')) {
      this.health.damage(this.health.hp);
      this.dead = true;
      this.shoutIn = null;
      this.interruptAction();
    }
  }

  // ---------------------------------------------------------------- view
  private progress(): number {
    switch (this.action) {
      case 'windup':
        return clamp(this.actionT / NINJA.slashTelegraph, 0, 1);
      case 'strike':
        return clamp(this.actionT / Math.max(NINJA.slashLungeTime, NINJA.slashActive), 0, 1);
      case 'recover':
        return clamp(this.actionT / NINJA.slashRecover, 0, 1);
      case 'throwWindup':
        return clamp(this.actionT / NINJA.throwTelegraph, 0, 1);
      case 'throwRelease':
        return clamp(this.actionT / NINJA_AI.throwRelease, 0, 1);
      case 'hurt':
        return clamp(this.actionT / NINJA.hurtTime, 0, 1);
      case 'stagger':
        return clamp(this.actionT / NINJA.staggerTime, 0, 1);
      default:
        return this.flourish > 0 ? 1 - this.flourish / NINJA_AI.alertFlourish : 0;
    }
  }

  private currentAnim(): AnimState {
    if (this.dead) return this.assassinated ? 'assassinated' : 'dead';
    switch (this.action) {
      case 'hurt':
        return 'hurt';
      case 'stagger':
        return 'stagger';
      case 'windup':
      case 'throwWindup':
        return 'windup'; // the telegraph of a slash or a throw (enemyTelegraph.kind tells which)
      case 'strike':
        return 'attack';
      case 'recover':
        return 'recover';
      case 'throwRelease':
        return 'throw';
      case 'none':
        break;
    }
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
    return {
      id: this.id,
      kind: 'ninja',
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
  }

  /** Corpse has been on the ground for NINJA.corpseTime (the game may stop drawing it). */
  corpseExpired(): boolean {
    return this.dead && this.deadTime >= NINJA.corpseTime;
  }
}

/** A rise the ninja cannot jump (m): the target is "overhead" (roof / cliff / crate top). */
const STEER_RISE = 2.2;

/** EnemyFactory for red ninjas. Actor id = spawn.id. */
export const createNinja = (spawn: EnemySpawn, _level: Level, deps: EnemyDeps): NinjaActor => new NinjaActor(spawn, deps);

export const isNinja = (a: Actor): a is NinjaActor => a instanceof NinjaActor;

/** Yaw a ninja is facing, as a forward vector (debug draw helper). */
export const ninjaForward = (n: NinjaActor): Vec3 => forwardFromYaw(n.yaw);
