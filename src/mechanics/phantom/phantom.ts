// The PHANTOM ninja class (plan §9.2): an ink assassin. Unaware it guards / patrols and perceives like a blade ninja
// (NINJA vision, detection meter, suspicious → alert, hearing, group shouts). Alert, it vanishes in an ink swipe and leaps
// out of a portal from somewhere the player is not looking:
//
//   alert ─firstVanishDelay→ VANISH (teleport 'vanish', presence 1 → 0 over vanishTime; hittable while presence ≥ 0.5:
//   a hit cancels and staggers) → GONE (unseenTime: no body) → TELL at the appear point (teleport 'appear' +
//   enemyTelegraph 'slash' of appearTell + leapTime, anim 'portal', presence 0 → 1; hittable from 0.5: a hit interrupts)
//   → LEAP (leapTime, swept ballistic arc at the PERCEIVED player, anim 'leapStrike') → STRIKE (strikeRadius / strikeArcDeg
//   wedge, line of sight, 1 pip) → RECOVER (on the ground, open) → COOLDOWN (squad ring, no melee) → vanish again.
//   No valid appear point after PHANTOM.maxTries (one per TRY_GAP s): it keeps to the ring and retries every
//   FALLBACK_RETRY s (it does not melee like a blade).
//
// While its presence is below PHANTOM.hittablePresence (late vanish, gone, early tell) alive() is FALSE: hits, separation,
// soft / lock targeting and squad pruning all skip it; bounds() stays where its body is (or will be).
import type { Actor, AnimState, Awareness, CharacterView, EnemySpawn, HitInfo, Level, SimContext } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { clamp, dampAngle, dist3, distXZ, forwardFromYaw, Rng, wrapAngle } from '../../core/math';
import { bodyBox, type Body } from '../../core/physics';
import { NinjaActor, safeFooting, Squad, squadFor, Steering, type SteerResult } from '../enemies';
import { deliverHit, Health, makeHit, NO_HIT, type HitResultEx } from '../shared/damage';
import { classVariance, isEnemyActor, type AlertReason, type EnemyActor, type EnemyDeps } from '../shared/enemy';
import { facingWedge, HitOnce, hostileTo, swipePlaneNormal, targetsInWedge, type Wedge } from '../shared/hitbox';
import { applyGravity, placeOnGround } from '../shared/kinematics';
import { assassinationOpening, canHear, canSee, detectionRate, isUnawareForAssassination, type Sighting } from '../shared/perception';
import { applySeparation } from '../shared/separation';
import { chestOf, yawToward } from '../shared/targeting';
import { MOVE, NINJA, PHANTOM } from '../shared/tuning';
import { APPEAR, bodyFree, CHEST, H, landingFor, leapPoint, R, searchAppearPoint, type AppearSearch } from './appear';

/** Phantom timings not in the tuning table. */
export const PHANTOM_AI = {
  tryGap: 0.4, // s between appear-point searches (PHANTOM.maxTries of them)
  fallbackRetry: 1.0, // s between searches once the tries ran out (fighting from the ring meanwhile)
  alertFlourish: 0.4,
  patrolPause: 1.5,
  suspiciousPause: 0.6,
  lookSweep: 1.1,
  lookSweepDeg: 70,
  hitRevealRange: 4,
  respawnJump: 6,
  investigateCap: 25,
  strikeSpacing: 0.25, // s: the squad's slash spacing around the phantom's strike (enemies TACTICS.slashSpacing)
  maxHold: 2, // s a phantom may stay gone beyond unseenTime waiting for a free slash slot; then it comes back unseen-struck
} as const;

type Seq = 'none' | 'vanish' | 'gone' | 'tell' | 'leap' | 'recover';
type React = 'none' | 'hurt' | 'stagger';
export type PhantomRole = 'guard' | 'patrol' | 'return' | 'investigate' | 'search' | 'chase' | 'ring' | 'sequence';

export interface PhantomDebug {
  awareness: Awareness;
  role: PhantomRole;
  seq: Seq;
  seqT: number;
  presence: number;
  react: React;
  meter: number;
  lastKnown: Vec3 | null;
  /** The last appear-point search (candidates with their verdicts, the view used, the chosen point). */
  search: AppearSearch | null;
  appearAt: Vec3 | null;
  leapTo: Vec3 | null;
  tries: number;
  fallback: boolean;
  cooldown: number;
  holdsStrike: boolean;
}

/** One phantom per squad sequences at a time: the squad → phantom id holding the "teleport" lock. */
const seqLock = new WeakMap<Squad, number>();

const deg = (d: number) => (d * Math.PI) / 180;

export class PhantomActor implements EnemyActor {
  readonly id: number;
  readonly kind = 'ninja' as const;
  readonly faction = 'enemy' as const;
  readonly groupId: number;
  readonly health = new Health(PHANTOM.hp);
  pos: Vec3;
  vel: Vec3 = { x: 0, y: 0, z: 0 };
  yaw: number;

  private readonly rng: Rng;
  private readonly steer: Steering;
  private readonly variance: { speed: number; cooldown: number };
  private post: Vec3;
  private readonly postYaw: number;
  private route: Vec3[] | null;
  private routeIdx = 0;
  private routePause = 0;

  // body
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
  private lastKnownVel: Vec3 = { x: 0, y: 0, z: 0 };
  private lastKnownTime = -Infinity;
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
  private alertReason: AlertReason = 'sight';
  private prevPlayerPos: Vec3 | null = null;
  private respawned = false;
  private unlisten: (() => void) | null = null;
  private playerId: number | null = null;
  private role: PhantomRole = 'guard';

  // the teleport sequence
  private squad: Squad | null = null;
  private seq: Seq = 'none';
  private seqT = 0;
  private presence = 1;
  private untilVanish = 0; // s: first-vanish delay, then the cooldown
  private nextTry = 0; // s until the next appear search
  private tries = 0;
  private fallback = false;
  private searchCount = 0;
  private lastSearch: AppearSearch | null = null;
  private seqFrom: Vec3 | null = null;
  private appearAt: Vec3 | null = null;
  private leapFrom: Vec3 | null = null;
  private leapTo: Vec3 | null = null;
  private leapStopped = false;
  private hitOnce = new HitOnce();
  private holdsStrike = false;

  // reactions / death
  private react: React = 'none';
  private reactT = 0;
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
    const route = spawn.patrol?.map((p) => ({ ...p })) ?? [];
    if (route.length === 1) {
      this.post = route[0];
      this.route = null;
      this.returning = distXZ(this.pos, this.post) > 0.3;
    } else this.route = route.length > 1 ? route : null;
    this.rng = new Rng((Math.imul(spawn.id, 2246822519) ^ 0x7a3f) >>> 0);
    this.steer = new Steering(this.rng.chance(0.5) ? 1 : -1);
    this.variance = classVariance(spawn.id);
    void this.deps;
  }

  // ---------------------------------------------------------------- Actor basics
  bounds(): Box3 {
    return bodyBox({ pos: this.pos, radius: R, height: H });
  }
  /** False while dead, or while its presence is below PHANTOM.hittablePresence (no body to hit, push or lock on). */
  alive(): boolean {
    return !this.dead && this.bodyPresent();
  }
  private bodyPresent(): boolean {
    return this.presence >= PHANTOM.hittablePresence - 1e-9;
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
  isDead(): boolean {
    return this.dead;
  }

  debug(): PhantomDebug {
    return {
      awareness: this.aware,
      role: this.role,
      seq: this.seq,
      seqT: this.seqT,
      presence: this.presence,
      react: this.react,
      meter: this.meter,
      lastKnown: this.lastKnown ? { ...this.lastKnown } : null,
      search: this.lastSearch,
      appearAt: this.appearAt ? { ...this.appearAt } : null,
      leapTo: this.leapTo ? { ...this.leapTo } : null,
      tries: this.tries,
      fallback: this.fallback,
      cooldown: this.untilVanish,
      holdsStrike: this.holdsStrike,
    };
  }

  // ---------------------------------------------------------------- awareness
  private setAwareness(ctx: SimContext, level: Awareness, reason: AlertReason): void {
    if (this.aware === level) return;
    this.aware = level;
    this.steer.resetEpisode();
    ctx.events.emit('awareness', { enemyId: this.id, pos: { ...this.pos }, level, reason });
  }
  private know(at: Vec3, vel: Vec3 | null, time: number): void {
    if (time < this.lastKnownTime) return;
    this.lastKnown = { ...at };
    this.lastKnownVel = vel ? { x: vel.x, y: 0, z: vel.z } : { x: 0, y: 0, z: 0 };
    this.lastKnownTime = time;
  }
  private becomeSuspicious(ctx: SimContext, at: Vec3, reason: AlertReason): void {
    this.stim = { ...at };
    this.suspTime = 0;
    this.arrived = false;
    if (this.aware === 'suspicious') return;
    this.suspPause = PHANTOM_AI.suspiciousPause;
    this.wantYaw = yawToward(this.pos, at);
    this.returning = false;
    this.setAwareness(ctx, 'suspicious', reason);
  }
  private becomeAlert(ctx: SimContext, reason: AlertReason, at: Vec3 | null, vel: Vec3 | null = null, time = ctx.time): void {
    if (at) this.know(at, vel, time);
    this.meter = 1;
    this.sinceSeen = Math.min(this.sinceSeen, 0);
    if (this.aware === 'alert') return;
    this.alertReason = reason;
    this.flourish = this.react !== 'none' ? 0 : PHANTOM_AI.alertFlourish;
    if (at) this.wantYaw = yawToward(this.pos, at);
    this.returning = false;
    this.untilVanish = PHANTOM.firstVanishDelay;
    this.tries = 0;
    this.nextTry = 0;
    this.fallback = false;
    this.setAwareness(ctx, 'alert', reason);
    if (reason !== 'group' && this.shoutIn === null) this.shoutIn = NINJA.shoutDelay;
  }
  private becomeSearching(ctx: SimContext): void {
    this.abortSequence(ctx);
    this.meter = 0.5;
    this.searchT = 0;
    this.arrived = false;
    this.setAwareness(ctx, 'searching', this.alertReason);
  }
  private becomeUnaware(ctx: SimContext): void {
    this.releaseSquad();
    this.meter = 0;
    this.stim = null;
    this.returning = true;
    this.routePause = 0;
    this.setAwareness(ctx, 'unaware', this.alertReason);
  }

  notice(ctx: SimContext, at: Vec3, reason: AlertReason): void {
    if (this.dead) return;
    if (reason === 'group' || reason === 'hit' || reason === 'boss') {
      this.becomeAlert(ctx, reason, at);
      return;
    }
    if (this.aware === 'alert') return;
    if (this.aware === 'searching') {
      this.know(at, null, ctx.time);
      this.searchT = 0;
      this.arrived = false;
      return;
    }
    this.becomeSuspicious(ctx, at, reason);
  }

  // ---------------------------------------------------------------- hits
  receiveHit(hit: HitInfo, ctx: SimContext): HitResultEx {
    if (this.dead || !this.bodyPresent()) return NO_HIT;
    const silent = hit.kind === 'assassination';
    const r = this.health.damage(silent ? Math.max(hit.damage, this.health.hp) : hit.damage);
    // any hit cancels a teleport in progress (vanish / tell / leap): the body is back, fully present, where it is
    const interrupted = this.seq === 'vanish' || this.seq === 'tell' || this.seq === 'leap';
    if (interrupted || this.seq === 'recover') this.endSequence(ctx, false);
    if (r.killed) {
      this.die(ctx, silent);
      return { applied: true, damage: r.damage, killed: true };
    }
    // every light hit flinches (no immunity); heavy hits — and any hit that breaks a teleport — stagger
    this.react = hit.heavy || interrupted ? 'stagger' : 'hurt';
    this.reactT = 0;
    this.vel = { ...hit.knockback };
    this.grounded = false;
    this.flourish = 0;
    const p = ctx.player;
    const seenAttacker = !!p && p.alive() && p.id === hit.attackerId && distXZ(p.pos, this.pos) <= PHANTOM_AI.hitRevealRange;
    this.becomeAlert(ctx, 'hit', seenAttacker ? p!.pos : { x: hit.pos.x, y: this.pos.y, z: hit.pos.z });
    return { applied: true, damage: r.damage, killed: false, staggered: this.react === 'stagger' };
  }

  private die(ctx: SimContext, silent: boolean): void {
    this.endSequence(ctx, false);
    this.releaseSquad();
    this.dead = true;
    this.assassinated = silent;
    this.presence = 1;
    this.shoutIn = null;
    this.react = 'none';
    this.unlisten?.();
    this.unlisten = null;
  }

  // ---------------------------------------------------------------- update
  update(ctx: SimContext): void {
    const dt = ctx.dt;
    if (!this.placed) {
      this.placed = true;
      placeOnGround(ctx.physics, this.pos, R);
    }
    if (!this.dead && !this.unlisten) this.unlisten = ctx.events.on('playerRespawn', () => (this.respawned = true));
    if (!this.squad) this.squad = squadFor(ctx.physics, this.groupId);
    this.squad.join(this);
    this.health.tick(dt);
    this.steer.clearOutputs();
    this.steer.tick(dt);
    this.wish = { x: 0, z: 0 };

    if (this.dead) {
      this.deadTime += dt;
      this.integrate(ctx);
      this.updateAnim(dt);
      return;
    }
    this.flourish = Math.max(0, this.flourish - dt);
    if (this.aware === 'alert' && this.seq === 'none') {
      // the first-vanish delay / cooldown and the search retry run from the moment it is alert (flourish included)
      this.untilVanish = Math.max(0, this.untilVanish - dt);
      this.nextTry = Math.max(0, this.nextTry - dt);
    }
    this.perceive(ctx);
    if (this.shoutIn !== null) {
      this.shoutIn -= dt;
      if (this.shoutIn <= 0) this.shout(ctx);
    }

    if (this.react !== 'none') {
      this.reactT += dt;
      if (this.reactT >= (this.react === 'hurt' ? NINJA.hurtTime : NINJA.staggerTime) - 1e-9) this.react = 'none';
    } else if (this.seq !== 'none') this.runSequence(ctx);
    else if (this.flourish > 0) {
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
      if (this.seq !== 'none') this.abortSequence(ctx);
      if (this.aware !== 'alert') this.meter = Math.max(0, this.meter - NINJA.detectDrain * dt);
      if (this.aware === 'alert' && this.sinceSeen >= NINJA.trackGrace + NINJA.loseSightTime) this.becomeSearching(ctx);
      return;
    }
    const jumped = !!this.prevPlayerPos && dist3(this.prevPlayerPos, p.pos) > PHANTOM_AI.respawnJump;
    this.prevPlayerPos = { ...p.pos };
    if (this.respawned || jumped) {
      this.respawned = false;
      if (this.aware === 'alert') this.becomeSearching(ctx);
      else this.abortSequence(ctx);
    }
    if (this.seq === 'gone' || (this.seq === 'vanish' && !this.bodyPresent())) {
      // no eyes while gone: the perceived position is the remembered one
      this.sinceSeen += dt;
      return;
    }
    const alertish = this.aware === 'alert' || this.aware === 'searching';
    const s: Sighting = canSee(ctx, this, p, {
      range: alertish ? NINJA.visionRangeAlert : NINJA.visionRange,
      halfAngleDeg: NINJA.visionHalfAngleDeg,
      upDeg: NINJA.visionUpDeg,
      downDeg: NINJA.visionDownDeg,
      eyeHeight: NINJA.eyeHeight,
    });
    this.heard = canHear(this.pos, p);
    if (s.seen) {
      this.seen = true;
      this.meter = Math.min(1, this.meter + detectionRate(s, p, NINJA) * dt);
      this.sinceSeen = 0;
      this.know(p.pos, p.vel, ctx.time);
      if (this.aware === 'alert') this.squad?.share(p.pos, ctx.time, 3);
    } else {
      this.sinceSeen += dt;
      if (this.aware !== 'alert') this.meter = Math.max(0, this.meter - NINJA.detectDrain * dt);
    }
    switch (this.aware) {
      case 'unaware':
      case 'suspicious':
        if (this.meter >= 1) this.becomeAlert(ctx, 'sight', p.pos, p.vel);
        else if (s.seen && this.meter >= NINJA.suspiciousAt) this.becomeSuspicious(ctx, p.pos, 'sight');
        else if (this.heard) this.becomeSuspicious(ctx, p.pos, 'noise');
        break;
      case 'alert':
        if (!s.seen && this.heard) {
          this.know(p.pos, null, ctx.time);
          this.squad?.share(p.pos, ctx.time, 2);
        }
        if (this.sinceSeen >= NINJA.trackGrace + NINJA.loseSightTime && this.seq === 'none') this.becomeSearching(ctx);
        break;
      case 'searching':
        if (s.seen) this.becomeAlert(ctx, 'sight', p.pos, p.vel);
        else if (this.heard) {
          this.know(p.pos, null, ctx.time);
          this.searchT = 0;
          this.arrived = false;
        }
        break;
    }
  }

  /**
   * The PERCEIVED player position: the live one while seen / heard, else (within NINJA.trackGrace) the last observed
   * one extrapolated with its observed velocity, else the squad's freshest shared position. Never the live position of
   * an unperceived player.
   */
  perceivedTarget(ctx: SimContext): Vec3 | null {
    const p = ctx.player;
    if (!p || !p.alive()) return null;
    if (this.seen || this.heard) return { ...p.pos };
    const sq = this.squad;
    const lk = this.lastKnown;
    if (sq?.center && (!lk || sq.centerTime > this.lastKnownTime)) return { ...sq.center };
    if (!lk) return null;
    const t = Math.min(ctx.time - this.lastKnownTime, NINJA.trackGrace);
    return { x: lk.x + this.lastKnownVel.x * t, y: lk.y, z: lk.z + this.lastKnownVel.z * t };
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

  // ---------------------------------------------------------------- unaware / suspicious / searching (on foot)
  private moveTo(ctx: SimContext, goal: Vec3, speed: number, arrive: number): SteerResult {
    const r = this.steer.seek(ctx.physics, { pos: this.pos, vel: this.vel, grounded: this.grounded }, goal, speed, arrive, ctx.dt);
    this.wish = { ...this.steer.wish };
    if (this.steer.moveYaw !== null) this.wantYaw = this.steer.moveYaw;
    return r;
  }

  private behaveUnaware(ctx: SimContext): void {
    const v = this.variance.speed;
    if (this.returning) {
      this.role = 'return';
      if (this.route) {
        this.returning = false;
      } else {
        const r = this.moveTo(ctx, this.post, NINJA.patrolSpeed * v, 0.25);
        if (r !== 'moving') {
          if (r === 'blocked') this.post = { ...this.pos };
          this.returning = false;
          this.wantYaw = this.postYaw;
        }
        return;
      }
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
      else this.wantYaw = yawToward(this.pos, this.route[(this.routeIdx + 1) % this.route.length]);
      return;
    }
    const r = this.moveTo(ctx, this.route[this.routeIdx], NINJA.patrolSpeed * v, 0.2);
    if (r === 'arrived') this.routePause = PHANTOM_AI.patrolPause;
    else if (r === 'blocked') this.routeIdx = (this.routeIdx + 1) % this.route.length;
  }

  private lookAround(dt: number): void {
    this.lookT += dt;
    if (this.lookT >= PHANTOM_AI.lookSweep) {
      this.lookT = 0;
      this.lookSide = this.lookSide === 1 ? -1 : 1;
    }
    this.wantYaw = this.lookBase + this.lookSide * deg(PHANTOM_AI.lookSweepDeg);
  }
  private startLook(): void {
    this.lookT = 0;
    this.lookBase = this.yaw;
    this.lookSide = this.rng.chance(0.5) ? 1 : -1;
  }

  private investigate(ctx: SimContext): void {
    this.role = 'investigate';
    const stim = this.stim ?? this.pos;
    if (this.suspPause > 0) {
      this.suspPause -= ctx.dt;
      this.wantYaw = yawToward(this.pos, stim);
    } else if (!this.arrived) {
      const r = this.moveTo(ctx, stim, NINJA.investigateSpeed * this.variance.speed, 0.6);
      if (r !== 'moving') {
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
      const r = this.moveTo(ctx, lk, NINJA.investigateSpeed * this.variance.speed, 0.8);
      if (r !== 'moving') {
        this.arrived = true;
        this.startLook();
      }
    } else this.lookAround(ctx.dt);
    if (this.searchT >= NINJA.searchTime) this.becomeUnaware(ctx);
  }

  // ---------------------------------------------------------------- alert: ring + the teleport sequence
  private combat(ctx: SimContext): void {
    const squad = this.squad!;
    const target = this.perceivedTarget(ctx);
    if (!target || (!this.seen && !this.heard && this.sinceSeen > NINJA.trackGrace)) {
      // lost the player: run to the last observed position (the lose-sight timer runs)
      squad.leaveRing(this.id);
      this.role = 'chase';
      if (this.lastKnown) this.moveTo(ctx, this.lastKnown, NINJA.chaseSpeed * this.variance.speed, 0.8);
      return;
    }
    // keep to the squad's ring (never a melee token) and face the player
    this.role = 'ring';
    const slot = squad.ringSlot(this.id, ctx.time, ctx.physics) ?? target;
    if (this.moveTo(ctx, slot, NINJA.chaseSpeed * this.variance.speed, 0.35) !== 'moving') this.wantYaw = yawToward(this.pos, target);
    if (this.untilVanish > 0 || this.nextTry > 0 || !this.grounded) return;
    if (!this.claimStrikeWindow(ctx)) return; // another phantom of the squad is sequencing, or blades hold the melee slots
    const p = ctx.player!;
    const search = searchAppearPoint(ctx, this, p, target, this.id * 1000 + this.searchCount++);
    this.lastSearch = search;
    if (!search.chosen) {
      this.releaseStrikeWindow();
      this.tries++;
      if (this.tries >= PHANTOM.maxTries) this.fallback = true;
      this.nextTry = this.fallback ? PHANTOM_AI.fallbackRetry : PHANTOM_AI.tryGap;
      return;
    }
    this.tries = 0;
    this.fallback = false;
    this.startVanish(ctx, search.chosen.pos);
  }

  /**
   * One phantom per squad sequences at a time (vanish → strike): the squad's phantom lock. The strike's slash spacing is
   * the squad's slash-landing reservation (enemies v2.1 Squad.canSlash / reserveSlash), taken when the tell starts
   * (reserveStrike).
   */
  private claimStrikeWindow(ctx: SimContext): boolean {
    void ctx;
    const sq = this.squad!;
    const holder = seqLock.get(sq);
    if (holder !== undefined && holder !== this.id) {
      const other = sq.members.get(holder);
      if (other && other instanceof PhantomActor && !other.dead && other.seq !== 'none') return false;
    }
    this.holdsStrike = true;
    seqLock.set(sq, this.id);
    return true;
  }

  /**
   * THE strike-spacing hook (one function): may the strike land at `landAt`, and if so reserve it with the squad so no
   * other member's slash lands within TACTICS.slashSpacing of it (and it of theirs).
   */
  private reserveStrike(landAt: number): boolean {
    const sq = this.squad!;
    if (!sq.canSlash(this.id, landAt)) return false;
    sq.reserveSlash(this.id, landAt);
    return true;
  }

  private releaseStrikeWindow(): void {
    const sq = this.squad;
    this.holdsStrike = false;
    if (!sq) return;
    sq.cancelSlash(this.id);
    if (seqLock.get(sq) === this.id) seqLock.delete(sq);
  }

  private releaseSquad(): void {
    this.releaseStrikeWindow();
    this.squad?.release(this.id);
  }

  private startVanish(ctx: SimContext, to: Vec3): void {
    this.squad!.leaveRing(this.id);
    this.role = 'sequence';
    this.seq = 'vanish';
    this.seqT = 0;
    this.seqFrom = { ...this.pos };
    this.appearAt = { ...to };
    this.hitOnce = new HitOnce();
    ctx.events.emit('teleport', { actorId: this.id, phase: 'vanish', from: { ...this.pos }, to: { ...to }, duration: PHANTOM.vanishTime });
  }

  private runSequence(ctx: SimContext): void {
    const dt = ctx.dt;
    this.seqT += dt;
    const target = this.perceivedTarget(ctx);
    switch (this.seq) {
      case 'vanish': {
        this.presence = clamp(1 - this.seqT / PHANTOM.vanishTime, 0, 1);
        if (this.seqT >= PHANTOM.vanishTime - 1e-9) {
          this.presence = 0;
          this.seq = 'gone';
          this.seqT = 0;
        }
        break;
      }
      case 'gone': {
        this.presence = 0;
        if (this.seqT < PHANTOM.unseenTime - 1e-9) break;
        // the strike must land clear of every squad-mate's slash: hold the portal shut until a slot is free
        if (this.reserveStrike(ctx.time + PHANTOM.appearTell + PHANTOM.leapTime)) this.startTell(ctx, target);
        else if (this.seqT >= PHANTOM.unseenTime + PHANTOM_AI.maxHold - 1e-9) {
          this.pos = { ...this.seqFrom! };
          this.endSequence(ctx, false);
        }
        break;
      }
      case 'tell': {
        this.presence = clamp(this.seqT / PHANTOM.appearTell, 0, 1);
        if (target) this.wantYaw = yawToward(this.pos, target);
        if (this.seqT >= PHANTOM.appearTell - 1e-9) this.startLeap(ctx, target);
        break;
      }
      case 'leap': {
        this.leapStep(ctx);
        if (this.seqT >= PHANTOM.leapTime - 1e-9) {
          this.strike(ctx);
          this.seq = 'recover';
          this.seqT = 0;
        }
        break;
      }
      case 'recover': {
        if (this.seqT >= PHANTOM.recover - 1e-9) this.endSequence(ctx, true);
        break;
      }
      case 'none':
        break;
    }
  }

  private startTell(ctx: SimContext, target: Vec3 | null): void {
    // the chosen point must still hold a body (something may have walked into it); else search again from here
    let at = this.appearAt!;
    const p = ctx.player;
    if (!bodyFree(ctx, at, [this]) && p && target) {
      const again = searchAppearPoint(ctx, this, p, target, this.id * 1000 + this.searchCount++);
      this.lastSearch = again;
      if (!again.chosen) {
        // nowhere to appear: come back where it vanished, no strike
        this.pos = { ...this.seqFrom! };
        this.endSequence(ctx, false);
        return;
      }
      at = again.chosen.pos;
    }
    this.appearAt = { ...at };
    this.pos = { ...at };
    this.vel = { x: 0, y: 0, z: 0 };
    this.grounded = true;
    if (target) this.yaw = this.wantYaw = yawToward(this.pos, target);
    this.seq = 'tell';
    this.seqT = 0;
    this.presence = 0;
    ctx.events.emit('teleport', { actorId: this.id, phase: 'appear', from: { ...this.seqFrom! }, to: { ...at }, duration: PHANTOM.appearTell });
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...at }, kind: 'slash', duration: PHANTOM.appearTell + PHANTOM.leapTime });
  }

  private startLeap(ctx: SimContext, target: Vec3 | null): void {
    this.presence = 1;
    this.seq = 'leap';
    this.seqT = 0;
    this.leapFrom = { ...this.pos };
    this.leapStopped = false;
    // at the PERCEIVED player; never further than leapSpeedMax × leapTime; shortened until the landing is safe
    let to = target ? landingFor(ctx, this.pos, target) : { ...this.pos };
    const max = PHANTOM.leapSpeedMax * PHANTOM.leapTime;
    const d = dist3(this.pos, to);
    if (d > max) to = { x: this.pos.x + ((to.x - this.pos.x) * max) / d, y: this.pos.y + ((to.y - this.pos.y) * max) / d, z: this.pos.z + ((to.z - this.pos.z) * max) / d };
    for (let k = 0; k < 10 && !this.safeLanding(ctx, to); k++) {
      to = { x: this.pos.x + (to.x - this.pos.x) * 0.8, y: to.y, z: this.pos.z + (to.z - this.pos.z) * 0.8 };
      to.y = landingFor(ctx, { ...to, y: this.pos.y + 1 }, { ...to, x: to.x + 1e-3 }).y;
    }
    if (!this.safeLanding(ctx, to)) to = { ...this.pos };
    this.leapTo = to;
    if (target) this.yaw = this.wantYaw = yawToward(this.pos, target);
  }

  private safeLanding(ctx: SimContext, to: Vec3): boolean {
    return safeFooting(ctx.physics, this.pos, to.x, to.z) && Math.abs(ctx.physics.groundHeight(to.x, to.z, to.y + 0.5).y - to.y) < 0.3;
  }

  /** One swept step along the arc: stops (and stays) at the first sample that is not free of solids and bodies. */
  private leapStep(ctx: SimContext): void {
    if (this.leapStopped || !this.leapFrom || !this.leapTo) return;
    const t = clamp(this.seqT / PHANTOM.leapTime, 0, 1);
    const next = leapPoint(this.leapFrom, this.leapTo, t);
    const from = { ...this.pos };
    const n = Math.max(1, Math.ceil(dist3(from, next) / 0.2));
    for (let i = 1; i <= n; i++) {
      const s = { x: from.x + ((next.x - from.x) * i) / n, y: from.y + ((next.y - from.y) * i) / n, z: from.z + ((next.z - from.z) * i) / n };
      if (!bodyFree(ctx, s, [this])) {
        this.leapStopped = true;
        return;
      }
      this.pos = s;
    }
    this.vel = { x: (next.x - from.x) / ctx.dt, y: (next.y - from.y) / ctx.dt, z: (next.z - from.z) / ctx.dt };
  }

  private strikeWedge(): Wedge {
    const c = { x: this.pos.x, y: this.pos.y + CHEST, z: this.pos.z };
    return { ...facingWedge(c, this.yaw, PHANTOM.strikeRadius, PHANTOM.strikeArcDeg, 0), yMin: c.y - PHANTOM.strikeHalfHeight, yMax: c.y + PHANTOM.strikeHalfHeight };
  }

  private strike(ctx: SimContext): void {
    const w = this.strikeWedge();
    ctx.events.emit('swipe', { ownerId: this.id, pos: { ...w.center }, dir: { ...w.dir }, planeNormal: swipePlaneNormal(w.dir, 15), radius: w.radius, arc: w.arc, comboIndex: 0, air: false });
    for (const t of targetsInWedge(ctx, w, hostileTo('enemy'))) {
      if (!this.hitOnce.first(t.id)) continue;
      deliverHit(ctx, t, makeHit(this, t, { kind: 'enemySlash', damage: PHANTOM.strikeDamage, knockback: PHANTOM.strikeKnockback }));
    }
    this.vel = { x: 0, y: 0, z: 0 };
  }

  /** End the sequence: `completed` → cooldown; otherwise an interruption / abort (presence back to 1). */
  private endSequence(ctx: SimContext, completed: boolean): void {
    if (this.seq === 'none') return;
    if (this.seq === 'gone' || (this.seq === 'vanish' && this.presence < 1)) {
      // the body was gone (or going): it is back where it vanished
      if (this.seqFrom && this.seq === 'gone') this.pos = { ...this.seqFrom };
    }
    this.seq = 'none';
    this.seqT = 0;
    this.presence = 1;
    this.leapFrom = this.leapTo = null;
    this.releaseStrikeWindow();
    this.untilVanish = PHANTOM.cooldown * this.variance.cooldown;
    this.nextTry = 0;
    this.role = 'ring';
    void ctx;
    void completed;
  }

  /** Abort (player death / respawn / lost): no strike, body present where it stood (or where it vanished). */
  private abortSequence(ctx: SimContext): void {
    if (this.seq === 'none') {
      this.releaseStrikeWindow();
      return;
    }
    if (this.seqFrom && (this.seq === 'gone' || this.seq === 'vanish')) this.pos = { ...this.seqFrom };
    this.endSequence(ctx, false);
  }

  // ---------------------------------------------------------------- body
  private integrate(ctx: SimContext): void {
    const dt = ctx.dt;
    if (!this.dead && (this.seq === 'gone' || this.seq === 'vanish' || this.seq === 'leap')) {
      // gone / dissolving: no body physics; the leap is kinematic (leapStep)
      if (this.seq !== 'leap') this.vel = { x: 0, y: 0, z: 0 };
      if (this.seq !== 'leap') this.yaw = wrapAngle(dampAngle(this.yaw, this.wantYaw, NINJA.turnRate, dt));
      return;
    }
    const rooted = this.dead || this.flourish > 0 || this.seq === 'tell' || this.seq === 'recover';
    const reacting = this.react !== 'none';
    const want = rooted || reacting ? { x: 0, z: 0 } : this.wish;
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
    if (!this.dead && !reacting && !rooted && this.steer.jump && this.grounded) {
      this.vel.y = NINJA.jumpSpeed;
      this.grounded = false;
    }
    if (!this.dead) {
      const before = { ...this.pos };
      applySeparation(ctx, this, { pos: this.pos, vel: this.vel, radius: R, height: H }, this.grounded);
      if ((this.pos.x !== before.x || this.pos.z !== before.z) && !safeFooting(ctx.physics, before, this.pos.x, this.pos.z) && safeFooting(ctx.physics, before, before.x, before.z)) this.pos = before;
    }
    if (!this.dead && !reacting && (this.vel.x !== 0 || this.vel.z !== 0)) {
      const nx = this.pos.x + this.vel.x * dt;
      const nz = this.pos.z + this.vel.z * dt;
      if (!safeFooting(ctx.physics, this.pos, nx, nz) && safeFooting(ctx.physics, this.pos, this.pos.x, this.pos.z)) {
        this.vel.x = 0;
        this.vel.z = 0;
      }
    }
    if (!this.dead && !reacting) this.yaw = wrapAngle(dampAngle(this.yaw, this.wantYaw, NINJA.turnRate, dt));
    this.vel.y = applyGravity(this.vel.y, dt);
    const body: Body = { pos: this.pos, vel: this.vel, radius: R, height: H };
    const c = ctx.physics.moveAndCollide(body, dt, { wasGrounded: this.grounded, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
    this.grounded = c.grounded;
    this.steer.observeWalls(c.walls);
    if (this.dead) return;
    if (ctx.physics.inZone(this.bounds(), 'killVolume') || this.pos.y < ctx.level.bounds.min.y + 2) {
      this.health.damage(this.health.hp);
      this.die(ctx, false);
    }
  }

  // ---------------------------------------------------------------- view
  private progress(): number {
    if (this.react === 'hurt') return clamp(this.reactT / NINJA.hurtTime, 0, 1);
    if (this.react === 'stagger') return clamp(this.reactT / NINJA.staggerTime, 0, 1);
    switch (this.seq) {
      case 'vanish':
        return clamp(this.seqT / PHANTOM.vanishTime, 0, 1);
      case 'tell':
        return clamp(this.seqT / PHANTOM.appearTell, 0, 1);
      case 'leap':
        return clamp(this.seqT / PHANTOM.leapTime, 0, 1);
      case 'recover':
        return clamp(this.seqT / PHANTOM.recover, 0, 1);
      default:
        return this.flourish > 0 ? 1 - this.flourish / PHANTOM_AI.alertFlourish : 0;
    }
  }

  private currentAnim(): AnimState {
    if (this.dead) return this.assassinated ? 'assassinated' : 'dead';
    if (this.react === 'hurt') return 'hurt';
    if (this.react === 'stagger') return 'stagger';
    switch (this.seq) {
      case 'vanish':
      case 'gone':
      case 'tell':
        return 'portal';
      case 'leap':
        return 'leapStrike';
      case 'recover':
        return 'recover';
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
      ninjaClass: 'phantom',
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
      invulnerable: !this.dead && !this.bodyPresent(),
      hitFlash: this.health.flash01,
      awareness: this.aware,
      hidden: false,
      aim: null,
      targetId: this.aware === 'alert' && !this.dead ? this.playerId : null,
      ...(this.presence < 1 ? { presence: this.presence } : {}),
      ...(this.seq === 'tell' ? { telegraph: 'slash' as const } : {}),
    };
  }
}

/** EnemyFactory for phantoms (wire it as byClass({ …, phantom: createPhantom })). Actor id = spawn.id. */
export const createPhantom = (spawn: EnemySpawn, _level: Level, deps: EnemyDeps): PhantomActor => new PhantomActor(spawn, deps);

export const isPhantom = (a: Actor): a is PhantomActor => a instanceof PhantomActor;

/** Chest of the player as the phantom would aim at it (debug draw). */
export const phantomChestOf = chestOf;
export const PHANTOM_APPEAR = APPEAR;
export const phantomForward = (p: PhantomActor): Vec3 => forwardFromYaw(p.yaw);
