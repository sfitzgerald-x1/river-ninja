// The HEAVY samurai (ninja class 'heavy'): a blue-armoured gate guard with a two-handed nōdachi — the enemy that makes
// spam clicking fail. Slow (walks, never runs, no jumps / climbs), turns slowly, leashed to its post. Armoured: light hits
// never flinch it; only a poise break (charge spins, finishers, assassinations) staggers it, and then it takes extra
// damage. Three heavy, telegraphed strikes (2 pips each) and an anti-spam SHOVE:
//
//   guard / alert ─approach (walk)→ choose by range + where the player stands:
//     CLEAVE  'windup' (telegraph 'slam')   → 'slam'   (narrow overhead line)     → 'recover' (the big punish window)
//     SWEEP   'windup' (telegraph 'sweep')  → 'sweep'  (wide arc at waist height) → 'recover'
//     THRUST  'windup' (telegraph 'thrust') → 'thrust' (lunge down a line)        → 'recover'
//     SHOVE   'windup' (telegraph 'slash')  → 'attack' (0 damage, knockback)      → 'recover' (short) → thrust if in range
//   poise ≤ 0 → 'stagger' (open, damage × staggerDamageMul) → poise refilled.  Leash: never further than guardLeash
//   from its post (it holds the edge facing the player, then walks back and re-guards).
import type { Actor, AnimState, Awareness, CharacterView, EnemySpawn, HitInfo, Level, SimContext } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { angleDiff, clamp, dampAngle, dist3, distXZ, forwardFromYaw, Rng, wrapAngle } from '../../core/math';
import { bodyBox, type Body } from '../../core/physics';
import { NinjaActor, safeFooting, Squad, squadFor, Steering, type SteerResult } from '../enemies';
import { deliverHit, Health, makeHit, NO_HIT, poiseOf, type HitResultEx } from '../shared/damage';
import { classVariance, isEnemyActor, type AlertReason, type EnemyActor, type EnemyDeps } from '../shared/enemy';
import { facingWedge, HitOnce, hostileTo, swipePlaneNormal, targetsInCapsule, targetsInWedge, type Wedge } from '../shared/hitbox';
import { applyGravity, placeOnGround } from '../shared/kinematics';
import { assassinationOpening, canHear, canSee, detectionRate, isUnawareForAssassination, type Sighting } from '../shared/perception';
import { applySeparation, passesThroughBodies } from '../shared/separation';
import { yawToward } from '../shared/targeting';
import { HEAVY, MOVE, NINJA } from '../shared/tuning';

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
  hitRevealRange: 4,
  engageDistance: 2.1, // m (centre to centre) it walks in to before a close strike
  holdDistance: 3.4, // m it waits at while the squad's melee tokens are taken
  closeRange: 2.6, // cleave / sweep reach for choosing (the volumes themselves are bigger)
  frontDeg: 35, // |bearing| ≤ this: "in front"
  flankDeg: 100, // ≤ this (beyond front): "flanking" → the sweep
  thrustConeDeg: 15, // the thrust needs the player this close to its line
  leashHold: 4, // s holding the leash edge before walking back to re-guard
  overhead: 1.4, // m the player's feet above its own: out of reach (a roof / ledge)
  armourBreakPoise: 25, // poise of a single hit from which hyper-armour no longer absorbs it (combo finisher 16 < 25 ≤ a drop's 30)
  plungeClear: 3.0, // m it keeps from a player standing above it (out of plunge range)
} as const;

export type HeavyAttack = 'cleave' | 'sweep' | 'thrust' | 'shove';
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
  shove: { id: 'shove', telegraphKind: 'slash', anim: 'attack', telegraph: HEAVY.shove.telegraph, active: HEAVY.shove.active, recover: HEAVY.shove.recover, damage: HEAVY.shove.damage, knockback: HEAVY.shove.knockback },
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
  /** The current attack's volume (POC draw): wedge / line (capsule a→b, radius). */
  volume: { wedge?: Wedge; line?: { a: Vec3; b: Vec3; radius: number } } | null;
}

const deg = (d: number) => (d * Math.PI) / 180;

export class HeavyActor implements EnemyActor {
  readonly id: number;
  readonly kind = 'ninja' as const;
  /** Separation weight (shared bodyWeightOf): a blade or the player push it a third as far as one another. */
  readonly bodyWeight = 3;
  readonly faction = 'enemy' as const;
  readonly groupId: number;
  readonly health = new Health(HEAVY.hp);
  pos: Vec3;
  vel: Vec3 = { x: 0, y: 0, z: 0 };
  yaw: number;
  poise: number = HEAVY.poise;

  private readonly rng: Rng;
  private readonly steer: Steering;
  private readonly variance: { speed: number; cooldown: number };
  private readonly post: Vec3;
  private readonly postYaw: number;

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
  private shoveQueued = false;
  private leashOut = 0;
  private lungeLeft = 0;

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
    this.rng = new Rng((Math.imul(spawn.id, 3266489917) ^ 0x51a3) >>> 0);
    this.steer = new Steering(this.rng.chance(0.5) ? 1 : -1);
    this.variance = classVariance(spawn.id);
    void this.deps;
  }

  // ---------------------------------------------------------------- Actor basics
  bounds(): Box3 {
    return bodyBox({ pos: this.pos, radius: R, height: H });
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
  /** Unaware: sneaking behind it, or a plunge from above, opens an assassination (a kill). Never once it is alert. */
  canBeAssassinatedBy(attacker: Actor): boolean {
    return HEAVY.assassinable && this.alive() && isUnawareForAssassination(this.awareness()) && assassinationOpening(attacker, this) !== null;
  }

  debug(): HeavyDebug {
    let volume: HeavyDebug['volume'] = null;
    if (this.attack && (this.action === 'windup' || this.action === 'active')) {
      if (this.attack.id === 'sweep' || this.attack.id === 'shove') volume = { wedge: this.wedgeFor(this.attack.id) };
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
    this.meter = 1;
    this.sinceSeen = Math.min(this.sinceSeen, 0);
    if (this.aware === 'alert') return;
    this.alertReason = reason;
    this.flourish = this.action === 'none' ? HEAVY_AI.alertFlourish : 0;
    if (at) this.wantYaw = yawToward(this.pos, at);
    this.leashOut = 0;
    this.setAwareness(ctx, 'alert', reason);
    if (reason !== 'group' && this.shoutIn === null) this.shoutIn = NINJA.shoutDelay;
  }
  private becomeSearching(ctx: SimContext): void {
    this.abortAttack();
    this.meter = 0.5;
    this.searchT = 0;
    this.arrived = false;
    this.setAwareness(ctx, 'searching', this.alertReason);
  }
  private becomeUnaware(ctx: SimContext): void {
    this.releaseMelee();
    this.meter = 0;
    this.stim = null;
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
      this.know(at, ctx.time);
      this.searchT = 0;
      this.arrived = false;
      return;
    }
    this.becomeSuspicious(ctx, at, reason);
  }

  // ---------------------------------------------------------------- hits: armour + poise, never a flinch
  receiveHit(hit: HitInfo, ctx: SimContext): HitResultEx {
    if (this.dead) return NO_HIT;
    // an assassination on an unaware heavy kills (as ninjas); once alert it cannot happen (canBeAssassinatedBy)
    if (hit.kind === 'assassination' && isUnawareForAssassination(this.aware)) {
      const r = this.health.damage(this.health.hp);
      this.die(true);
      return { applied: true, damage: r.damage, killed: true };
    }
    // projectile armour keyed explicitly on the thrown kinds; every other hit (swipe, spin, drop, …) takes the melee value
    const projectile = hit.kind === 'shuriken' || hit.kind === 'enemyShuriken' || (hit.kind as string) === 'enemyArrow';
    const armour = projectile ? HEAVY.shurikenTaken : HEAVY.damageTaken;
    const open = this.action === 'stagger' ? HEAVY.staggeredTaken : 1;
    const r = this.health.damage(hit.damage * armour * open);
    this.poiseIdle = 0;
    const p = ctx.player;
    const seenAttacker = !!p && p.alive() && p.id === hit.attackerId && distXZ(p.pos, this.pos) <= HEAVY_AI.hitRevealRange;
    this.becomeAlert(ctx, 'hit', seenAttacker ? p!.pos : { x: hit.pos.x, y: this.pos.y, z: hit.pos.z });
    if (r.killed) {
      this.die(false);
      return { applied: true, damage: r.damage, killed: true };
    }
    let staggered = false;
    // HYPER-ARMOUR on a committed strike: sword swipes (the whole combo, finisher included) during its wind-up / strike
    // take no poise — a masher eats the strike; charge spins and assassinations always do. Poise breaks come from the
    // punish windows (recovery, between attacks) or a spin.
    // A BIG blow always counts (poise ≥ armourBreakPoise: a drop attack's direct hit, which arrives as 'swipe' until
    // the contract has 'drop'; a full spin).
    const committed = this.action === 'windup' || this.action === 'active';
    const big = hit.kind === 'drop' || poiseOf(hit) >= HEAVY_AI.armourBreakPoise;
    if (this.action !== 'stagger' && (!committed || hit.kind !== 'swipe' || big)) {
      this.poise -= poiseOf(hit);
      if (this.poise <= 0) {
        this.poise = 0;
        this.abortAttack();
        this.action = 'stagger';
        this.actionT = 0;
        this.lightHits = [];
        this.shoveQueued = false;
        staggered = true;
      }
    }
    // ANTI-SPAM: light hits (not heavy, no poise break) — three within the window → a shove
    if (!staggered && !hit.heavy && !projectile && this.action !== 'stagger') {
      this.lightHits.push(ctx.time);
      this.lightHits = this.lightHits.filter((t) => ctx.time - t <= HEAVY.spamWindow + 1e-9);
      if (this.lightHits.length >= HEAVY.spamHits) this.shoveQueued = true;
    }
    return { applied: true, damage: r.damage, killed: false, staggered };
  }

  private die(silent: boolean): void {
    this.abortAttack();
    this.releaseMelee();
    this.dead = true;
    this.assassinated = silent;
    this.shoutIn = null;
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
    this.lightHits = this.lightHits.filter((t) => ctx.time - t <= HEAVY.spamWindow + 1e-9);
    if (this.action !== 'stagger') {
      this.poiseIdle += dt;
      if (this.poiseIdle >= HEAVY.poiseRegenDelay - 1e-9) this.poise = Math.min(HEAVY.poise, this.poise + HEAVY.poiseRegen * dt);
    }
    if (this.action === 'none') this.cooldown = Math.max(0, this.cooldown - dt);
    this.perceive(ctx);
    if (this.shoutIn !== null) {
      this.shoutIn -= dt;
      if (this.shoutIn <= 0) this.shout(ctx);
    }
    if (this.action !== 'none') this.runAction(ctx);
    else if (this.flourish > 0) {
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
      if (this.action === 'windup') this.abortAttack();
      if (this.aware !== 'alert') this.meter = Math.max(0, this.meter - NINJA.detectDrain * dt);
      if (this.aware === 'alert' && this.sinceSeen >= NINJA.trackGrace + NINJA.loseSightTime) this.becomeSearching(ctx);
      return;
    }
    const jumped = !!this.prevPlayerPos && dist3(this.prevPlayerPos, p.pos) > HEAVY_AI.respawnJump;
    this.prevPlayerPos = { ...p.pos };
    if (this.respawned || jumped) {
      this.respawned = false;
      if (this.aware === 'alert') this.becomeSearching(ctx);
    }
    const alertish = this.aware === 'alert' || this.aware === 'searching';
    const s: Sighting = canSee(ctx, this, p, {
      range: alertish ? HEAVY.visionRangeAlert : HEAVY.visionRange,
      halfAngleDeg: NINJA.visionHalfAngleDeg,
      upDeg: NINJA.visionUpDeg,
      downDeg: NINJA.visionDownDeg,
      eyeHeight: H - 0.15,
    });
    this.heard = canHear(this.pos, p);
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
        if (this.sinceSeen >= NINJA.trackGrace + NINJA.loseSightTime && this.action === 'none') this.becomeSearching(ctx);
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
  private moveTo(ctx: SimContext, goal: Vec3, arrive: number): SteerResult {
    const r = this.steer.seek(ctx.physics, { pos: this.pos, vel: this.vel, grounded: this.grounded }, goal, HEAVY.walkSpeed * this.variance.speed, arrive, ctx.dt);
    this.wish = { ...this.steer.wish };
    if (this.steer.moveYaw !== null) this.wantYaw = this.steer.moveYaw;
    return r;
  }
  private outOfLeash(p: Vec3): boolean {
    return distXZ(this.post, p) > HEAVY.guardLeash + HEAVY_AI.engageDistance;
  }
  /** Goals are clamped inside its leash. */
  private leashed(p: Vec3): Vec3 {
    const dx = p.x - this.post.x;
    const dz = p.z - this.post.z;
    const d = Math.hypot(dx, dz);
    if (d <= HEAVY.guardLeash) return p;
    return { x: this.post.x + (dx / d) * HEAVY.guardLeash, y: p.y, z: this.post.z + (dz / d) * HEAVY.guardLeash };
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
    // a player last seen beyond the leash is searched for from its post (it never wanders out after him)
    const lk = !this.lastKnown || this.outOfLeash(this.lastKnown) ? this.post : this.leashed(this.lastKnown);
    if (!this.arrived) {
      if (this.moveTo(ctx, lk, 0.8) !== 'moving') {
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

  private combat(ctx: SimContext): void {
    const p = this.target(ctx);
    if (!p) {
      this.releaseMelee();
      if (this.lastKnown && this.outOfLeash(this.lastKnown)) {
        // last seen beyond its leash: hold the edge, then walk back to its post (it does not chase out of sight)
        this.leashOut += ctx.dt;
        this.moveTo(ctx, this.leashOut >= HEAVY_AI.leashHold ? this.post : this.leashed(this.lastKnown), 0.4);
      } else if (this.lastKnown) this.moveTo(ctx, this.leashed(this.lastKnown), 0.8);
      return;
    }
    const tp = p.pos;
    const dxz = distXZ(this.pos, tp);
    const dy = tp.y - this.pos.y;
    const want = yawToward(this.pos, tp);
    const off = Math.abs(angleDiff(this.yaw, want)) * (180 / Math.PI);
    this.wantYaw = want;
    // LEASH: a player beyond it → hold the edge facing him; after a while walk back and re-guard (alert)
    const beyond = this.outOfLeash(tp);
    if (beyond) {
      this.leashOut += ctx.dt;
      this.releaseMelee();
      const edge = this.leashed(tp);
      if (this.leashOut >= HEAVY_AI.leashHold) {
        if (this.moveTo(ctx, this.post, 0.3) !== 'moving') this.wantYaw = want;
      } else if (distXZ(this.pos, edge) > 0.5) this.moveTo(ctx, edge, 0.4);
      this.wantYaw = want;
      return;
    }
    this.leashOut = 0;
    // OUT OF REACH ABOVE (roof / ledge): keep facing him, step back out of plunge range
    if (dy > HEAVY_AI.overhead) {
      this.releaseMelee();
      if (dxz < HEAVY_AI.plungeClear) {
        const away = { x: this.pos.x - tp.x, z: this.pos.z - tp.z };
        const l = Math.hypot(away.x, away.z) || 1;
        const goal = this.leashed({ x: tp.x + (away.x / l) * (HEAVY_AI.plungeClear + 0.5), y: this.pos.y, z: tp.z + (away.z / l) * (HEAVY_AI.plungeClear + 0.5) });
        this.moveTo(ctx, goal, 0.3);
      }
      this.wantYaw = want;
      return;
    }
    // the anti-spam shove fires as soon as it is free to act
    if (this.shoveQueued && dxz <= HEAVY.shove.radius + 0.6) {
      this.startAttack(ctx, 'shove', p);
      return;
    }
    const pick = this.cooldown <= 0 && this.grounded ? this.choose(ctx, p, dxz, off) : null;
    if (pick) {
      this.startAttack(ctx, pick, p);
      return;
    }
    // approach (walk) to engage distance; while the squad's melee slots are taken hold a little further out
    const tokens = !!this.squad?.melee.has(this.id) || (this.squad?.melee.size ?? 0) < NINJA.meleeTokens;
    const stop = tokens ? HEAVY_AI.engageDistance : HEAVY_AI.holdDistance;
    if (dxz > stop + 0.2 && off < 60) this.moveTo(ctx, this.leashed(tp), stop);
  }

  /** Range + where the player stands; never the same attack three times running. */
  private choose(ctx: SimContext, p: Actor, dxz: number, off: number): HeavyAttack | null {
    const ok = (a: HeavyAttack) => !(this.history.length >= 2 && this.history[0] === a && this.history[1] === a);
    const t = HEAVY.thrust;
    if (dxz >= t.minRange && dxz <= t.maxRange && off <= HEAVY_AI.thrustConeDeg && ok('thrust') && ctx.physics.lineOfSight(this.chest(), { x: p.pos.x, y: p.pos.y + 1, z: p.pos.z })) return 'thrust';
    if (dxz > HEAVY_AI.closeRange + 0.4) return null;
    if (off <= HEAVY_AI.frontDeg) {
      const order: HeavyAttack[] = this.rng.chance(0.5) ? ['cleave', 'sweep'] : ['sweep', 'cleave'];
      return order.find(ok) ?? null;
    }
    if (off <= HEAVY_AI.flankDeg) return ok('sweep') ? 'sweep' : null;
    return null; // behind it: it has to turn first (slowly)
  }

  private startAttack(ctx: SimContext, id: HeavyAttack, p: Actor): void {
    const def = HEAVY_ATTACKS[id];
    const landAt = ctx.time + def.telegraph;
    // squad fairness: one of the melee threats while it winds up, and a slash slot clear of everybody else's
    if (id !== 'shove') {
      const sq = this.squad!;
      if (!sq.requestMelee(this.id)) return;
      if (!sq.canSlash(this.id, landAt)) return;
      sq.reserveSlash(this.id, landAt);
    }
    if (id === 'shove') {
      this.shoveQueued = false;
      this.lightHits = [];
    }
    this.attack = def;
    this.action = 'windup';
    this.actionT = 0;
    this.hitOnce = new HitOnce();
    this.wantYaw = yawToward(this.pos, p.pos);
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: def.telegraphKind, duration: def.telegraph });
  }

  private runAction(ctx: SimContext): void {
    const dt = ctx.dt;
    this.actionT += dt;
    const a = this.attack;
    const p = this.target(ctx);
    switch (this.action) {
      case 'windup': {
        if (!a) return this.endAction();
        if (p) this.wantYaw = yawToward(this.pos, p.pos); // tracks at windupTurnRate (integrate)
        if (this.actionT >= a.telegraph - 1e-9) {
          this.action = 'active';
          this.actionT = 0;
          this.attackYaw = this.yaw; // locked from here
          if (a.id === 'thrust') this.lungeLeft = HEAVY.thrust.active;
          this.strikeFrame(ctx, true);
        }
        break;
      }
      case 'active': {
        if (!a) return this.endAction();
        if (this.actionT < a.active - 1e-9) this.strikeFrame(ctx, false);
        else {
          this.action = 'recover';
          this.actionT = 0;
          this.history = [a.id, ...this.history].slice(0, 2);
          if (a.id !== 'shove') this.releaseMelee();
        }
        break;
      }
      case 'recover': {
        if (!a) return this.endAction();
        // a spammer during its recovery gets shoved out (that is the shove's point)
        if (this.shoveQueued && p && distXZ(this.pos, p.pos) <= HEAVY.shove.radius + 0.6) {
          this.endAction();
          this.startAttack(ctx, 'shove', p);
          return;
        }
        if (this.actionT >= a.recover - 1e-9) {
          const wasShove = a.id === 'shove';
          this.endAction();
          this.cooldown = wasShove ? 0 : HEAVY.attackCooldown * this.variance.cooldown;
          // after the shove: follow with a thrust if the range fits
          if (wasShove && p) {
            const d = distXZ(this.pos, p.pos);
            if (d >= HEAVY.thrust.minRange && d <= HEAVY.thrust.maxRange) this.startAttack(ctx, 'thrust', p);
          }
        }
        break;
      }
      case 'stagger': {
        if (this.actionT >= HEAVY.staggerTime - 1e-9) {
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

  private endAction(): void {
    this.action = 'none';
    this.actionT = 0;
    this.attack = null;
    this.lungeLeft = 0;
  }
  private abortAttack(): void {
    if (this.attack && this.attack.id !== 'shove') this.squad?.cancelSlash(this.id);
    this.releaseMelee();
    if (this.action !== 'stagger') this.endAction();
  }
  private releaseMelee(): void {
    this.squad?.releaseMelee(this.id);
  }

  private chest(): Vec3 {
    return { x: this.pos.x, y: this.pos.y + CHEST, z: this.pos.z };
  }

  /** The current strike's volumes. */
  wedgeFor(id: HeavyAttack): Wedge {
    const yaw = this.action === 'active' ? this.attackYaw : this.yaw;
    if (id === 'shove') {
      const c = this.chest();
      return { ...facingWedge(c, yaw, HEAVY.shove.radius, HEAVY.shove.arcDeg, 0), yMin: this.pos.y, yMax: this.pos.y + H };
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
      const len = this.action === 'active' ? HEAVY.thrust.reach : HEAVY.thrust.lunge + HEAVY.thrust.reach;
      return { a: c, b: { x: c.x + f.x * len, y: c.y, z: c.z + f.z * len }, radius: HEAVY.thrust.halfWidth };
    }
    // cleave: a narrow line from the body to `length` ahead, chest height down to the ground (radius covers it)
    const y = this.pos.y + 0.9;
    return { a: { x: this.pos.x + f.x * 0.3, y, z: this.pos.z + f.z * 0.3 }, b: { x: this.pos.x + f.x * HEAVY.cleave.range, y, z: this.pos.z + f.z * HEAVY.cleave.range }, radius: HEAVY.cleave.halfWidth };
  }

  private strikeFrame(ctx: SimContext, first: boolean): void {
    const a = this.attack!;
    const hostile = hostileTo(this.faction);
    let targets: Actor[] = [];
    if (a.id === 'sweep' || a.id === 'shove') {
      const w = this.wedgeFor(a.id);
      if (first) ctx.events.emit('swipe', { ownerId: this.id, pos: { ...w.center }, dir: { ...w.dir }, planeNormal: swipePlaneNormal(w.dir, a.id === 'sweep' ? 0 : 30), radius: w.radius, arc: w.arc, comboIndex: 0, air: false });
      targets = targetsInWedge(ctx, w, hostile);
    } else {
      if (first && a.id === 'cleave') ctx.events.emit('shake', { trauma: 0.25 });
      const l = this.lineFor(a.id);
      // the cleave's line reaches from chest height down to the ground: test the body boxes against a capsule whose
      // radius covers ±0.9 m vertically at the line's height
      targets = targetsInCapsule(ctx, l.a, l.b, a.id === 'cleave' ? Math.max(l.radius, 0.9) : l.radius, hostile, { origin: this.chest() }).filter(
        (t) => a.id !== 'cleave' || this.withinLine(t, l),
      );
    }
    for (const t of targets) {
      if (!this.hitOnce.first(t.id)) continue;
      deliverHit(ctx, t, makeHit(this, t, { kind: 'enemySlash', heavy: true, damage: a.damage, knockback: a.knockback }));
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
    return Math.hypot(cx - px, cz - pz) <= HEAVY.cleave.halfWidth + half;
  }

  // ---------------------------------------------------------------- body
  private integrate(ctx: SimContext): void {
    const dt = ctx.dt;
    const lunging = this.action === 'active' && this.attack?.id === 'thrust' && this.lungeLeft > 0;
    const rooted = this.dead || this.flourish > 0 || this.action === 'windup' || this.action === 'recover' || this.action === 'stagger' || (this.action === 'active' && !lunging);
    let wx = rooted ? 0 : this.wish.x;
    let wz = rooted ? 0 : this.wish.z;
    if (lunging) {
      const h = Math.min(dt, this.lungeLeft);
      this.lungeLeft -= h;
      const speed = HEAVY.thrust.lunge / HEAVY.thrust.active;
      const f = forwardFromYaw(this.attackYaw);
      // stops AT bodies (never into or through them; a dodging player passes): this step's travel is clamped to the
      // first contact along the lane
      let travel = speed * h;
      for (const o of ctx.actors) {
        if (o === this || !o.alive() || passesThroughBodies(o)) continue;
        const ob = o.bounds();
        if (ob.max.y <= this.pos.y || ob.min.y >= this.pos.y + H) continue;
        const or = (ob.max.x - ob.min.x) / 2;
        const ox = o.pos.x - this.pos.x;
        const oz = o.pos.z - this.pos.z;
        const along = ox * f.x + oz * f.z;
        if (along <= 0) continue;
        const lateral = Math.abs(ox * f.z - oz * f.x);
        const reach = R + or;
        if (lateral >= reach) continue;
        // distance along the lane at which the two cylinders touch
        const touch = along - Math.sqrt(reach * reach - lateral * lateral);
        travel = Math.min(travel, Math.max(0, touch - 0.01));
      }
      wx = (f.x * travel) / dt;
      wz = (f.z * travel) / dt;
      // …and never carries it further than guardLeash + one lunge from its post
      if (distXZ({ x: this.pos.x + wx * dt, y: 0, z: this.pos.z + wz * dt }, this.post) > HEAVY.guardLeash + HEAVY.thrust.lunge) {
        wx = 0;
        wz = 0;
      }
      if (wx === 0 && wz === 0) this.lungeLeft = 0;
      this.vel.x = wx;
      this.vel.z = wz;
    } else if (this.action === 'active' && this.attack?.id === 'thrust') {
      // the lunge is over: it stops dead (no slide)
      this.vel.x = 0;
      this.vel.z = 0;
    } else {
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
    if (!this.dead && !lunging) {
      const before = { ...this.pos };
      applySeparation(ctx, this, { pos: this.pos, vel: this.vel, radius: R, height: H }, this.grounded);
      if ((this.pos.x !== before.x || this.pos.z !== before.z) && !safeFooting(ctx.physics, before, this.pos.x, this.pos.z) && safeFooting(ctx.physics, before, before.x, before.z)) this.pos = before;
    }
    // never a voluntary step (or lunge) into a hazard / off a drop
    if (!this.dead && (this.vel.x !== 0 || this.vel.z !== 0)) {
      const nx = this.pos.x + this.vel.x * dt;
      const nz = this.pos.z + this.vel.z * dt;
      if (!safeFooting(ctx.physics, this.pos, nx, nz) && safeFooting(ctx.physics, this.pos, this.pos.x, this.pos.z)) {
        this.vel.x = 0;
        this.vel.z = 0;
        this.lungeLeft = 0;
      }
    }
    if (!this.dead && this.action !== 'stagger' && !(this.action === 'active')) {
      const rate = this.action === 'windup' ? HEAVY.turnRateWindup : HEAVY.turnRate;
      const d = angleDiff(this.yaw, this.wantYaw);
      this.yaw = wrapAngle(this.yaw + clamp(d, -rate * dt, rate * dt));
    }
    void dampAngle;
    this.vel.y = applyGravity(this.vel.y, dt);
    const body: Body = { pos: this.pos, vel: this.vel, radius: R, height: H };
    const c = ctx.physics.moveAndCollide(body, dt, { wasGrounded: this.grounded, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
    this.grounded = c.grounded;
    this.steer.observeWalls(c.walls);
    if (lunging && c.walls.length) this.lungeLeft = 0; // a wall ends the lunge
    if (lunging && this.lungeLeft <= 0) {
      this.vel.x = 0;
      this.vel.z = 0;
    }
    if (this.dead) return;
    if (ctx.physics.inZone(this.bounds(), 'killVolume') || this.pos.y < ctx.level.bounds.min.y + 2) {
      this.health.damage(this.health.hp);
      this.die(false);
    }
  }

  // ---------------------------------------------------------------- view
  private progress(): number {
    const t = this.actionT;
    const a = this.attack;
    switch (this.action) {
      case 'windup':
        return a ? clamp(t / a.telegraph, 0, 1) : 0;
      case 'active':
        return a ? clamp(t / a.active, 0, 1) : 0;
      case 'recover':
        return a ? clamp(t / a.recover, 0, 1) : 0;
      case 'stagger':
        return clamp(t / HEAVY.staggerTime, 0, 1);
      default:
        return this.flourish > 0 ? 1 - this.flourish / HEAVY_AI.alertFlourish : 0;
    }
  }

  private currentAnim(): AnimState {
    if (this.dead) return this.assassinated ? 'assassinated' : 'dead';
    switch (this.action) {
      case 'windup':
        return 'windup';
      case 'active':
        return this.attack?.anim ?? 'attack';
      case 'recover':
        return 'recover';
      case 'stagger':
        return 'stagger';
      case 'none':
        break;
    }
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
    return {
      id: this.id,
      kind: 'ninja',
      ninjaClass: 'heavy',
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
      aim: null,
      targetId: this.aware === 'alert' && !this.dead ? this.playerId : null,
      ...(this.action === 'windup' && this.attack ? { telegraph: this.attack.telegraphKind } : {}),
    };
  }

  /** Tests / POC: alert and start `id` at the player right now (squad rules still apply; returns whether it started). */
  debugStartAttack(id: HeavyAttack, ctx: SimContext): boolean {
    const p = ctx.player;
    if (!p || this.dead || this.action === 'stagger') return false;
    this.becomeAlert(ctx, 'hit', p.pos);
    this.flourish = 0;
    this.endAction();
    this.yaw = this.wantYaw = yawToward(this.pos, p.pos);
    this.startAttack(ctx, id, p);
    // called between steps: the next step runs at the same sim time as this telegraph, so its first tick must not
    // count (as for an attack chosen inside update, whose wind-up starts counting on the following step)
    if (this.action === 'windup') this.actionT = -ctx.dt;
    return this.action === 'windup';
  }

  corpseExpired(): boolean {
    return this.dead && this.deadTime >= NINJA.corpseTime;
  }
}

/** EnemyFactory for heavies (wire it as byClass({ …, heavy: createHeavy })). Actor id = spawn.id. */
export const createHeavy = (spawn: EnemySpawn, _level: Level, deps: EnemyDeps): HeavyActor => new HeavyActor(spawn, deps);
export const isHeavy = (a: Actor): a is HeavyActor => a instanceof HeavyActor;
