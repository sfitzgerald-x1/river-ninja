// The shogun (3D): a slow, armoured fort boss. Plan §5 (docs/mechanics/plan.md); numbers from SHOGUN (shared/tuning.ts).
//
//   dormant ─player inside Fort.courtyard & seen / hit / notice(hit|boss|group)→ approach   (bossEngaged once)
//   approach (walk SHOGUN.walkSpeed, turn SHOGUN.turnRate) ─in range & in his cone→ telegraph
//   telegraph ('windup', enemyTelegraph with the real duration, yaw tracks at windupTurnRate) → active (yaw locked) → recover → approach
//   any ─poise ≤ 0→ stagger (SHOGUN.staggerTime, damage × staggerDamageMul) → approach (poise refilled). His ONLY stagger.
//   phase change (HP ≤ 60 % / 30 %) → one 1 s roar per phase crossed (cannot be staggered, shake), after the current action
//   CANCEL (checked first every step, before shockwaves move and before any engaged state runs):
//     player dead or ghosted → at once;  living player outside the courtyard for SHOGUN.leashTime → at once
//     → attack, shockwaves, queued follow-up and target dropped, poise refilled → return to his post → waiting (alert)
//   hp ≤ 0 → dead (bossDefeated once)
//
// He senses only through shared/perception (canSee / canHear) and hits only through deliverHit (wall checks on).
// Every attack owns ONE HitOnce shared by all of its volumes (sweep wedge / slam impact + every ring it releases).
import type { Actor, AnimState, Awareness, CharacterView, EnemySpawn, Fort, HitInfo, Level, SimContext } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { angleDiff, boxContains, boxContainsXZ, clamp, distXZ, forwardFromYaw, Rng, wrapAngle } from '../../core/math';
import { bodyBox, type PhysicsWorld } from '../../core/physics';
import { deliverHit, Health, makeHit, NO_HIT, poiseOf, type HitResultEx } from '../shared/damage';
import { fortOf, type AlertReason, type BossActor } from '../shared/enemy';
import { HitOnce, hostileTo, swipePlaneNormal, targetsInRing, targetsInSphere, targetsInWedge, type Wedge } from '../shared/hitbox';
import { applyGravity, placeOnGround } from '../shared/kinematics';
import { assassinationOpening, canHear, canSee } from '../shared/perception';
import { yawToward } from '../shared/targeting';
import { COMBAT, SHOGUN } from '../shared/tuning';
import { ATTACKS, BOSS_HEIGHT, BOSS_RADIUS, BOSS_VISION, CHEST_HEIGHT, reachableSlamCenter, slamCenter, sweepWedge, telegraphFor, WALK_CONE, type AttackDef, type AttackId } from './attacks';

export type ShogunState = 'dormant' | 'approach' | 'telegraph' | 'active' | 'recover' | 'stagger' | 'roar' | 'return' | 'waiting' | 'dead';

/** An expanding slam shockwave. */
interface Ring {
  center: Vec3;
  radius: number;
  /** Seconds before it starts expanding (phase-3 second ring). */
  delay: number;
  /** The HitOnce of the attack that released it (shared with the impact and its sibling ring). */
  once: HitOnce;
}

/** The attack in progress: its definition, the phase it was started in (everything it does uses that phase), its hits. */
interface AttackRun {
  def: AttackDef;
  phase: 1 | 2 | 3;
  telegraph: number;
  once: HitOnce;
  landed: boolean;
}

/** Snapshot for the POC's debug drawing and for tests (not part of the contract). */
export interface ShogunDebug {
  state: ShogunState;
  stateTime: number;
  poise: number;
  poiseMax: number;
  phase: 1 | 2 | 3;
  /** The current attack's volume: drawn as an outline during the telegraph, filled while active. */
  attack: { id: AttackId; active: boolean; progress: number; wedge?: Wedge; sphere?: { center: Vec3; radius: number } } | null;
  rings: { center: Vec3; radius: number; thickness: number }[];
  /** Queued follow-up (a whiffed sweep queues a slam). */
  forceNext: AttackId | null;
  pendingRoars: number;
  outside: number;
  courtyard: Box3;
}

const EPS = 1e-6;
/** Deceleration of a received knockback impulse (m/s²). */
const FRICTION = 30;
/** Arrival tolerance at his post (m). */
const ARRIVE = 0.15;
const { slam } = SHOGUN;

export class Shogun implements BossActor {
  readonly kind = 'shogun' as const;
  readonly faction = 'enemy' as const;
  readonly id: number;
  readonly groupId: number;
  readonly name: string;
  readonly fortId: number;
  readonly courtyard: Box3;
  readonly health = new Health(SHOGUN.hp);
  pos: Vec3;
  vel: Vec3 = { x: 0, y: 0, z: 0 };
  yaw: number;
  poise: number = SHOGUN.poise;
  /** POC hook: G = ghost (he ignores the player). */
  readonly debug = { ignorePlayer: false };

  private state: ShogunState = 'dormant';
  private stateTime = 0;
  private attack: AttackRun | null = null;
  private forceNext: AttackId | null = null;
  private rings: Ring[] = [];
  private phase: 1 | 2 | 3 = 1;
  private pendingRoars = 0;
  private engagedEmitted = false;
  private defeatedEmitted = false;
  private aware: Awareness = 'unaware';
  private ambushUsed = false;
  private staggerFor = 0;
  private poiseIdle = Infinity;
  private outside = 0;
  private deadTime = 0;
  private grounded = false;
  private placed = false;
  /** Received knockback (already resisted), decaying; composed with his walking velocity every step. */
  private push = { x: 0, z: 0 };
  /** Dormant: yaw he turns toward after hearing something (he still has to SEE the player to engage). */
  private lookYaw: number | null = null;
  private targetId: number | null = null;
  /** Sign of his last engaged turn: kept while the player is behind his shoulders so he commits to one direction. */
  private turnDir: -1 | 0 | 1 = 0;
  private physics: PhysicsWorld | null = null;
  private readonly rng: Rng;
  private readonly spawn: EnemySpawn;

  constructor(spawn: EnemySpawn, fort: Fort | null) {
    this.spawn = spawn;
    this.id = spawn.id;
    this.groupId = spawn.groupId;
    this.pos = { ...spawn.pos };
    this.yaw = spawn.yaw;
    this.fortId = fort?.id ?? spawn.fortId ?? -1;
    this.name = fort ? `${fort.name} Shogun` : 'Shogun';
    // no fort record: a 30 × 30 m arena around the spawn
    const p = spawn.pos;
    this.courtyard = fort ? fort.courtyard : { min: { x: p.x - 15, y: p.y - 1, z: p.z - 15 }, max: { x: p.x + 15, y: p.y + 12, z: p.z + 15 } };
    this.rng = new Rng((Math.imul(spawn.id, 2654435761) ^ 0x5badf00d) >>> 0);
  }

  // ---------------------------------------------------------------- Actor basics
  bounds(): Box3 {
    return bodyBox({ pos: this.pos, radius: BOSS_RADIUS, height: BOSS_HEIGHT });
  }
  alive(): boolean {
    return this.health.alive;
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
  /** Fighting: not dormant, not walking home / waiting at his post, not dead. */
  get engaged(): boolean {
    return this.alive() && this.state !== 'dormant' && this.state !== 'return' && this.state !== 'waiting';
  }
  bossInfo(): { name: string; fortId: number; engaged: boolean; phase: 1 | 2 | 3 } {
    return { name: this.name, fortId: this.fortId, engaged: this.engaged, phase: this.phase };
  }
  currentState(): ShogunState {
    return this.state;
  }

  /** Ambush: only while dormant and only once — sneaking behind him, or plunging from the wall top / tower. */
  canBeAssassinatedBy(attacker: Actor): boolean {
    return this.alive() && this.state === 'dormant' && !this.ambushUsed && assassinationOpening(attacker, this) !== null;
  }

  notice(ctx: SimContext, at: Vec3, reason: AlertReason): void {
    if (!this.alive()) return;
    if (reason === 'hit' || reason === 'boss' || reason === 'group') this.engage(ctx);
    else if (this.state === 'dormant') this.lookYaw = yawToward(this.pos, at);
  }

  // ---------------------------------------------------------------- taking hits
  receiveHit(hit: HitInfo, ctx: SimContext): HitResultEx {
    if (!this.alive()) return NO_HIT;
    // Ambush: an assassination on a dormant shogun = 30 % of max HP (its 9999 is ignored), engage, 1 s stagger.
    if (hit.kind === 'assassination' && this.state === 'dormant' && !this.ambushUsed) {
      this.ambushUsed = true;
      const r = this.health.damage(SHOGUN.ambushDamageFrac * this.health.max);
      this.engage(ctx);
      if (r.killed) {
        this.die(ctx);
        return { applied: true, damage: r.damage, killed: true };
      }
      this.poiseIdle = 0;
      this.enterStagger(SHOGUN.ambushStagger);
      this.updatePhase(ctx);
      return { applied: true, damage: r.damage, killed: false, staggered: true };
    }
    // Engaged he cannot be assassinated: such a hit counts as a sword finisher (damage and poise).
    const asFinisher = hit.kind === 'assassination';
    const raw = asFinisher ? COMBAT.swipes[2].damage : hit.damage;
    const armour = hit.kind === 'shuriken' ? SHOGUN.shurikenTakenMul : SHOGUN.damageTakenMul;
    const staggerMul = this.state === 'stagger' ? SHOGUN.staggerDamageMul : 1;
    const r = this.health.damage(raw * armour * staggerMul);
    this.push.x += hit.knockback.x * SHOGUN.knockbackTakenMul;
    this.push.z += hit.knockback.z * SHOGUN.knockbackTakenMul;
    this.engage(ctx);
    if (r.killed) {
      this.die(ctx);
      return { applied: true, damage: r.damage, killed: true };
    }
    // Every applied hit restarts the poise-regen delay — also during a roar or a stagger.
    this.poiseIdle = 0;
    // Hits never interrupt him (`heavy` included). Only a poise break does — poise is never scaled by his armour.
    let staggered = false;
    if (this.state !== 'stagger' && this.state !== 'roar') {
      this.poise -= asFinisher ? COMBAT.swipes[2].poise : poiseOf(hit);
      if (this.poise <= 0) {
        this.poise = 0;
        this.enterStagger(SHOGUN.staggerTime);
        staggered = true;
      }
    }
    this.updatePhase(ctx);
    return { applied: true, damage: r.damage, killed: false, staggered };
  }

  // ---------------------------------------------------------------- per step
  update(ctx: SimContext): void {
    const dt = ctx.dt;
    this.physics = ctx.physics;
    if (!this.placed) {
      this.placed = true;
      placeOnGround(ctx.physics, this.pos, BOSS_RADIUS);
    }
    this.health.tick(dt);
    this.stateTime += dt;
    if (this.state === 'dead') {
      this.deadTime += dt;
      this.move(ctx, 0);
      return;
    }
    // 1. Target validity and leash FIRST: nothing of an abandoned fight (attack, shockwave) may act this step.
    const target = this.target(ctx);
    const inYard = !!target && boxContains(this.courtyard, target.pos);
    if (this.engaged) {
      this.outside = inYard ? 0 : this.outside + dt;
      if (!target || this.outside >= SHOGUN.leashTime - EPS) this.cancelFight();
    }
    // 2. Shockwaves of the fight in progress.
    this.updateRings(ctx);
    // 3. Poise regeneration.
    if (this.state !== 'stagger') {
      this.poiseIdle += dt;
      if (this.poiseIdle >= SHOGUN.poiseRegenDelay) this.poise = Math.min(SHOGUN.poise, this.poise + SHOGUN.poiseRegen * dt);
    }

    let speed = 0; // forward walking speed this step
    switch (this.state) {
      case 'dormant': {
        if (target && inYard) {
          if (canSee(ctx, this, target, BOSS_VISION).seen) {
            this.engage(ctx);
            break;
          }
          if (canHear(this.chest(), target)) this.lookYaw = yawToward(this.pos, target.pos);
        }
        if (this.lookYaw !== null) this.turnToward(this.lookYaw, SHOGUN.turnRate, dt);
        break;
      }
      case 'approach': {
        if (this.pendingRoars > 0) {
          this.startRoar(ctx);
          break;
        }
        if (target) speed = this.think(ctx, target, inYard);
        break;
      }
      case 'telegraph': {
        if (target) this.turnToward(yawToward(this.pos, target.pos), SHOGUN.windupTurnRate, dt);
        if (this.attack && this.stateTime >= this.attack.telegraph - EPS) this.beginActive(ctx);
        break;
      }
      case 'active': {
        if (this.attack && this.stateTime < this.attack.def.active - EPS) this.activeFrame(ctx);
        else this.enter('recover');
        break;
      }
      case 'recover': {
        const a = this.attack;
        if (!a || this.stateTime >= a.def.recover - EPS) {
          if (a && a.def.id === 'sweep' && !a.landed) this.forceNext = 'slam'; // a whiffed sweep → slam
          this.attack = null;
          this.afterAction(ctx);
        }
        break;
      }
      case 'stagger': {
        if (this.stateTime >= this.staggerFor - EPS) {
          this.poise = SHOGUN.poise;
          this.poiseIdle = Infinity;
          this.afterAction(ctx);
        }
        break;
      }
      case 'roar': {
        if (this.stateTime >= SHOGUN.roarTime - EPS) this.afterAction(ctx); // a second pending roar follows at once
        break;
      }
      case 'return': {
        if (target && inYard) {
          this.enter('approach');
          break;
        }
        const post = this.spawn.pos;
        if (distXZ(this.pos, post) <= ARRIVE) this.enter('waiting');
        else {
          this.turnToward(yawToward(this.pos, post), SHOGUN.turnRate, dt);
          if (Math.abs(angleDiff(this.yaw, yawToward(this.pos, post))) < WALK_CONE) speed = Math.min(SHOGUN.walkSpeed, distXZ(this.pos, post) / dt);
        }
        break;
      }
      case 'waiting': {
        this.turnToward(this.spawn.yaw, SHOGUN.turnRate, dt);
        if (target && inYard) this.enter('approach');
        break;
      }
    }
    this.targetId = this.engaged && target ? target.id : null;
    this.move(ctx, speed);
  }

  /** Engaged decision making: turn toward the player, attack when he is in range and in the cone, else walk. */
  private think(ctx: SimContext, target: Actor, inYard: boolean): number {
    const want = yawToward(this.pos, target.pos);
    let d = angleDiff(this.yaw, want);
    // Committed turn: once the player is behind his shoulders he keeps turning the way he started, so a player who
    // circles him faster than SHOGUN.turnRate stays behind him (the free window) instead of meeting him head-on.
    if (Math.abs(d) > Math.PI / 2 && this.turnDir !== 0 && Math.sign(d) !== this.turnDir) d += this.turnDir * 2 * Math.PI;
    const step = clamp(d, -SHOGUN.turnRate * ctx.dt, SHOGUN.turnRate * ctx.dt);
    this.turnDir = Math.abs(d) > 1e-4 ? (Math.sign(d) as -1 | 1) : 0;
    this.yaw = wrapAngle(this.yaw + step);
    const ang = Math.abs(angleDiff(this.yaw, want));
    const dist = distXZ(this.pos, target.pos);
    if (target.pos.y - this.pos.y <= SHOGUN.maxTargetHeight) {
      const id = this.chooseAttack(dist, ang);
      if (id) {
        this.startAttack(ctx, id);
        return 0;
      }
    }
    // A queued slam closes in to its own range even inside the usual stop distance.
    const stop = this.forceNext ? Math.min(SHOGUN.stopDistance, ATTACKS[this.forceNext].range * 0.9) : SHOGUN.stopDistance;
    // He holds the courtyard: no chasing a player who left it, and never a step out of it.
    if (!inYard || ang >= WALK_CONE || dist <= stop) return 0;
    const f = forwardFromYaw(this.yaw);
    const ahead = SHOGUN.walkSpeed * ctx.dt + BOSS_RADIUS;
    return boxContainsXZ(this.courtyard, this.pos.x + f.x * ahead, this.pos.z + f.z * ahead) ? SHOGUN.walkSpeed : 0;
  }

  private chooseAttack(dist: number, ang: number): AttackId | null {
    const fits = (a: AttackDef) => dist <= a.range && ang <= a.cone;
    if (this.forceNext) {
      // the queued follow-up stays pending until it fits (he closes in for it); nothing else is chosen meanwhile
      const f = ATTACKS[this.forceNext];
      if (!fits(f)) return null;
      this.forceNext = null;
      return f.id;
    }
    if (fits(ATTACKS.slam)) return this.rng.chance(0.5) ? 'sweep' : 'slam';
    if (fits(ATTACKS.sweep)) return 'sweep';
    return null;
  }

  private startAttack(ctx: SimContext, id: AttackId): void {
    const def = ATTACKS[id];
    // the phase is snapshotted here: a threshold crossed mid-attack changes nothing about this attack
    this.attack = { def, phase: this.phase, telegraph: telegraphFor(def, this.phase), once: new HitOnce(), landed: false };
    this.enter('telegraph');
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: def.telegraphKind, duration: this.attack.telegraph });
  }

  private beginActive(ctx: SimContext): void {
    const a = this.attack;
    this.enter('active');
    if (!a) return;
    if (a.def.id === 'sweep') {
      const w = sweepWedge(this.pos, this.yaw);
      ctx.events.emit('swipe', { ownerId: this.id, pos: { ...w.center }, dir: { ...w.dir }, planeNormal: swipePlaneNormal(w.dir, 0), radius: w.radius, arc: w.arc, comboIndex: 0, air: false });
    } else {
      ctx.events.emit('shake', { trauma: slam.trauma });
      // shockwaves only start from a point he can reach (never beyond a wall), and share the attack's HitOnce
      const center = reachableSlamCenter(ctx.physics, this.pos, this.yaw);
      if (center) {
        this.rings.push({ center, radius: 0, delay: 0, once: a.once });
        if (a.phase === 3) this.rings.push({ center: { ...center }, radius: 0, delay: slam.secondRingDelay, once: a.once });
      }
    }
    this.activeFrame(ctx);
  }

  private activeFrame(ctx: SimContext): void {
    const a = this.attack;
    if (!a) return;
    const hostile = hostileTo(this.faction);
    let targets: Actor[];
    if (a.def.id === 'sweep') targets = targetsInWedge(ctx, sweepWedge(this.pos, this.yaw), hostile);
    else {
      const c = reachableSlamCenter(ctx.physics, this.pos, this.yaw) ?? { ...this.pos };
      targets = targetsInSphere(ctx, c, slam.radius, hostile, { origin: this.chest() });
    }
    for (const t of targets) {
      if (!a.once.first(t.id)) continue; // a dodged contact also uses up the attack for that target
      const res = deliverHit(ctx, t, makeHit(this, t, { kind: 'shogunHeavy', heavy: true, damage: a.def.damage, knockback: a.def.knockback }));
      if (res.applied) a.landed = true;
    }
  }

  private updateRings(ctx: SimContext): void {
    if (this.rings.length === 0) return;
    const keep: Ring[] = [];
    for (const ring of this.rings) {
      if (ring.delay > 0) {
        ring.delay -= ctx.dt;
        keep.push(ring);
        continue;
      }
      ring.radius += slam.waveSpeed * ctx.dt;
      if (ring.radius > slam.waveRange + EPS) continue;
      for (const t of targetsInRing(ctx, ring.center, ring.radius, slam.waveThickness, slam.waveBand, hostileTo(this.faction))) {
        if (!ring.once.first(t.id)) continue;
        deliverHit(ctx, t, makeHit(this, t, { kind: 'shogunHeavy', heavy: true, damage: slam.waveDamage, knockback: slam.knockback, from: ring.center }));
      }
      keep.push(ring);
    }
    this.rings = keep;
  }

  private move(ctx: SimContext, speed: number): void {
    const dt = ctx.dt;
    // received knockback decays on its own; walking never overwrites it
    const h = Math.hypot(this.push.x, this.push.z);
    const k = h > 1e-9 ? Math.max(0, h - FRICTION * dt) / h : 0;
    this.push.x *= k;
    this.push.z *= k;
    const f = forwardFromYaw(this.yaw);
    this.vel.x = f.x * speed + this.push.x;
    this.vel.z = f.z * speed + this.push.z;
    this.vel.y = applyGravity(this.vel.y, dt); // semi-implicit Euler: gravity first, then move
    const c = ctx.physics.moveAndCollide({ pos: this.pos, vel: this.vel, radius: BOSS_RADIUS, height: BOSS_HEIGHT }, dt, { wasGrounded: this.grounded });
    this.grounded = c.grounded;
  }

  // ---------------------------------------------------------------- transitions
  private enter(s: ShogunState): void {
    if (s !== 'approach') this.turnDir = 0;
    this.state = s;
    this.stateTime = 0;
  }

  private turnToward(yaw: number, rate: number, dt: number): void {
    const d = angleDiff(this.yaw, yaw);
    this.yaw = wrapAngle(this.yaw + clamp(d, -rate * dt, rate * dt));
  }

  private target(ctx: SimContext): Actor | null {
    const p = ctx.player;
    return p && p.alive() && !this.debug.ignorePlayer ? p : null;
  }

  private chest(): Vec3 {
    return { x: this.pos.x, y: this.pos.y + CHEST_HEIGHT, z: this.pos.z };
  }

  private setAwareness(ctx: SimContext, a: Awareness): void {
    if (this.aware === a) return;
    this.aware = a;
    ctx.events.emit('awareness', { enemyId: this.id, pos: { ...this.pos }, level: a });
  }

  private engage(ctx: SimContext): void {
    if (!this.alive()) return;
    if (!this.engagedEmitted) {
      this.engagedEmitted = true;
      ctx.events.emit('bossEngaged', { enemyId: this.id, fortId: this.fortId, name: this.name });
    }
    this.setAwareness(ctx, 'alert');
    this.lookYaw = null;
    if (!this.engaged) {
      this.outside = 0;
      this.enter('approach');
    }
  }

  /** The fight is over for now (player dead / ghosted / gone too long): drop everything of it and walk home. */
  private cancelFight(): void {
    this.attack = null;
    this.rings = [];
    this.forceNext = null;
    this.targetId = null;
    this.outside = 0;
    this.poise = SHOGUN.poise;
    this.poiseIdle = Infinity;
    this.enter('return');
  }

  private enterStagger(time: number): void {
    this.attack = null;
    this.staggerFor = time;
    this.enter('stagger');
  }

  private afterAction(ctx: SimContext): void {
    if (this.pendingRoars > 0) this.startRoar(ctx);
    else this.enter('approach');
  }

  private startRoar(ctx: SimContext): void {
    this.pendingRoars--;
    this.attack = null;
    this.enter('roar');
    ctx.events.emit('shake', { trauma: SHOGUN.roarTrauma });
  }

  private updatePhase(ctx: SimContext): void {
    const f = this.health.hp / this.health.max;
    const p: 1 | 2 | 3 = f <= SHOGUN.phase3At ? 3 : f <= SHOGUN.phase2At ? 2 : 1;
    if (p <= this.phase) return;
    this.pendingRoars += p - this.phase; // one roar per threshold crossed
    this.phase = p;
    // roar now unless he is mid-action (telegraph / active / recover / stagger / roar finish first)
    if (this.state === 'approach' || this.state === 'return' || this.state === 'waiting') this.startRoar(ctx);
  }

  private die(ctx: SimContext): void {
    this.attack = null;
    this.rings = [];
    this.forceNext = null;
    this.targetId = null;
    this.pendingRoars = 0;
    this.enter('dead');
    if (!this.defeatedEmitted) {
      this.defeatedEmitted = true;
      ctx.events.emit('bossDefeated', { enemyId: this.id, fortId: this.fortId });
    }
  }

  // ---------------------------------------------------------------- POC / test hooks
  /** Force a phase: HP set to that phase's threshold (phase 1 = full HP); engages him and roars on a change. */
  debugForcePhase(p: 1 | 2 | 3, ctx: SimContext): void {
    if (!this.alive()) return;
    this.health.hp = p === 1 ? this.health.max : this.health.max * (p === 2 ? SHOGUN.phase2At : SHOGUN.phase3At);
    this.engage(ctx);
    if (p !== this.phase) {
      this.phase = p;
      this.pendingRoars = 1;
      if (this.state === 'approach') this.startRoar(ctx);
    }
  }

  /** Engage and start an attack's telegraph right now (tests / POC). */
  debugStartAttack(id: AttackId, ctx: SimContext): void {
    if (!this.alive()) return;
    this.engage(ctx);
    this.startAttack(ctx, id);
  }

  debugInfo(): ShogunDebug {
    const a = this.attack;
    let attack: ShogunDebug['attack'] = null;
    if (a && (this.state === 'telegraph' || this.state === 'active')) {
      attack = { id: a.def.id, active: this.state === 'active', progress: this.animProgress() };
      if (a.def.id === 'sweep') attack.wedge = sweepWedge(this.pos, this.yaw);
      else attack.sphere = { center: (this.physics && reachableSlamCenter(this.physics, this.pos, this.yaw)) || slamCenter(this.pos, this.yaw), radius: slam.radius };
    }
    return {
      state: this.state,
      stateTime: this.stateTime,
      poise: this.poise,
      poiseMax: SHOGUN.poise,
      phase: this.phase,
      attack,
      rings: this.rings.filter((r) => r.delay <= 0).map((r) => ({ center: { ...r.center }, radius: r.radius, thickness: slam.waveThickness })),
      forceNext: this.forceNext,
      pendingRoars: this.pendingRoars,
      outside: this.outside,
      courtyard: this.courtyard,
    };
  }

  // ---------------------------------------------------------------- view
  private animProgress(): number {
    const t = this.stateTime;
    switch (this.state) {
      case 'telegraph':
        return clamp(t / (this.attack?.telegraph ?? 1), 0, 1);
      case 'active':
        return clamp(t / (this.attack?.def.active ?? 1), 0, 1);
      case 'recover':
        return clamp(t / (this.attack?.def.recover ?? 1), 0, 1);
      case 'stagger':
        return clamp(t / this.staggerFor, 0, 1);
      case 'roar':
        return clamp(t / SHOGUN.roarTime, 0, 1);
      default:
        return 0;
    }
  }

  private anim(): AnimState {
    switch (this.state) {
      case 'dormant':
      case 'waiting':
        return 'idle';
      case 'approach':
      case 'return':
        return Math.hypot(this.vel.x - this.push.x, this.vel.z - this.push.z) > 0.2 ? 'walk' : 'idle';
      case 'telegraph':
        return 'windup';
      case 'active':
        return this.attack?.def.anim ?? 'attack';
      case 'recover':
        return 'recover';
      case 'stagger':
        return 'stagger';
      case 'roar':
        return 'alerted'; // phase-change roar: no dedicated AnimState; renderers fall back
      case 'dead':
        return 'dead';
    }
  }

  view(): CharacterView {
    return {
      id: this.id,
      kind: 'shogun',
      pos: { ...this.pos },
      vel: { ...this.vel },
      yaw: this.yaw,
      anim: this.anim(),
      animTime: this.state === 'dead' ? this.deadTime : this.stateTime,
      animProgress: this.animProgress(),
      comboIndex: 0,
      charge: 0,
      grounded: this.grounded,
      wallNormal: null,
      climbDir: null,
      height: BOSS_HEIGHT,
      hp: this.health.hp,
      maxHp: this.health.max,
      invulnerable: false,
      hitFlash: this.health.flash01,
      awareness: this.aware,
      hidden: false,
      aim: null,
      targetId: this.targetId,
    };
  }
}

/** Shogun for a spawn: actor id = spawn.id, arena = fortOf(level, spawn).courtyard. */
export function makeShogun(spawn: EnemySpawn, level: Level): Shogun {
  return new Shogun(spawn, fortOf(level, spawn));
}
