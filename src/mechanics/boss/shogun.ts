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
import { FIXED_DT } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { angleDiff, boxContains, clamp, distXZ, forwardFromYaw, Rng, sphereOverlapsBox, wrapAngle } from '../../core/math';
import type { Contacts } from '../../core/physics';
import { bodyBox, type PhysicsWorld } from '../../core/physics';
import { deliverHit, Health, makeHit, NO_HIT, poiseOf, type HitResultEx } from '../shared/damage';
import { fortOf, type AlertReason, type BossActor } from '../shared/enemy';
import { clearPath, closestPointOnSegment, HitOnce, hostileTo, swipePlaneNormal, targetsInCapsule, targetsInRing, targetsInSphere, targetsInWedge, type Wedge } from '../shared/hitbox';
import { applyGravity, placeOnGround } from '../shared/kinematics';
import { passesThroughBodies } from '../shared/separation';
import { assassinationOpening, canHear, canSee } from '../shared/perception';
import { chestOf, yawToward } from '../shared/targeting';
import { COMBAT, SHOGUN } from '../shared/tuning';
import { ATTACKS, BELOW_DISTANCE, BOSS_HEIGHT, BOSS_RADIUS, BOSS_VISION, CHAIN_CHANCE, CHEST_HEIGHT, reachableSlamCenter, sweepWedge, telegraphFor, thrustCapsule, UNREACHABLE_WAIT, upSlashCenter, WALK_CONE, WALL_STUN_ANGLE_DEG, type AttackDef, type AttackId } from './attacks';

/** 'stun' = thrust wall stun (anim 'stagger', damage × staggerDamageMul, poise untouched); 'stagger' = poise break. */
export type ShogunState = 'dormant' | 'approach' | 'telegraph' | 'active' | 'recover' | 'stagger' | 'stun' | 'roar' | 'return' | 'waiting' | 'dead';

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
  /** The second sweep of a phase-2+ sweep → sweep chain (short telegraph, mirrored: comboIndex 1). */
  chained: boolean;
}

/** Snapshot for the POC's debug drawing and for tests (not part of the contract). */
export interface ShogunDebug {
  state: ShogunState;
  stateTime: number;
  poise: number;
  poiseMax: number;
  phase: 1 | 2 | 3;
  /** The current attack's volume: drawn as an outline during the telegraph, filled while active. */
  attack: { id: AttackId; active: boolean; progress: number; chained: boolean; wedge?: Wedge; sphere?: { center: Vec3; radius: number }; lane?: { a: Vec3; b: Vec3; radius: number } } | null;
  rings: { center: Vec3; radius: number; thickness: number }[];
  /** Queued follow-up (a whiffed sweep queues a slam). */
  forceNext: AttackId | null;
  pendingRoars: number;
  outside: number;
  /** Seconds the player has been out of reach overhead; ≥ UNREACHABLE_WAIT → he goes to wait below him. */
  unreachable: number;
  courtyard: Box3;
}

const EPS = 1e-6;
/** Deceleration of a received knockback impulse (m/s²). */
const FRICTION = 30;
/** Arrival tolerance at his post (m). */
const ARRIVE = 0.15;
const { slam, thrust, upSlash } = SHOGUN;
const WALL_STUN_COS = Math.cos((WALL_STUN_ANGLE_DEG * Math.PI) / 180);
/** The anti-air only hits bodies whose feet are at least this far above his (ruling: maxTargetHeight × 0.5 = 1 m). */
const ANTI_AIR_MIN_FEET = SHOGUN.maxTargetHeight * 0.5;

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
  /** The thrust dash was cut short (gate boundary / drop): this step shows 'thrust' at progress 1, recover starts next. */
  private dashDone = false;
  /** Seconds the player has been out of reach overhead (see think). */
  private unreachable = 0;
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
    // poise-break stagger and the thrust wall stun both open him up (× 1.5): the stun is the reward for baiting him
    const staggerMul = this.state === 'stagger' || this.state === 'stun' ? SHOGUN.staggerDamageMul : 1;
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
        if (this.attack && this.stateTime >= this.attack.telegraph - EPS) {
          this.beginActive(ctx);
          // the thrust moves from its very first active frame: 0.45 s × 15 m/s = 6.75 m at any dt
          if (this.attack?.def.id === 'thrust') speed = this.dashSpeed(ctx);
        }
        break;
      }
      case 'active': {
        const a = this.attack;
        if (!a) this.enter('recover');
        else if (a.def.id === 'thrust') speed = this.dashSpeed(ctx);
        else if (this.stateTime < a.def.active - EPS) this.activeFrame(ctx);
        else this.endActive(ctx, target);
        break;
      }
      case 'stun': {
        if (this.stateTime >= thrust.wallStun - EPS) {
          this.attack = null;
          this.afterAction(ctx); // poise is NOT refilled by a wall stun
        }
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
    const contacts = this.move(ctx, speed);
    if (this.state === 'active' && this.attack?.def.id === 'thrust' && !this.dashDone) this.afterDashMove(ctx, contacts);
  }

  /** Thrust dash speed for this step; ends the dash (→ recover, no stun) at its time, at a courtyard opening or a drop. */
  private dashSpeed(ctx: SimContext): number {
    if (this.dashDone || this.stateTime >= thrust.dashTime - EPS) {
      this.dashDone = false;
      this.enter('recover');
      return 0;
    }
    const cut = (): number => {
      this.dashDone = true; // finish the lunge pose (progress 1) on this step; recover from the next
      return 0;
    };
    const f = forwardFromYaw(this.yaw);
    const step = thrust.dashSpeed * ctx.dt;
    const next = { x: this.pos.x + f.x * step, y: this.pos.y, z: this.pos.z + f.z * step };
    // his footprint would leave the courtyard: a wall there stops him with a stun (afterDashMove); an opening (the gate)
    // just ends the dash at the line
    if (!this.footprintInside(next.x, next.z) && !this.wallAt(ctx, next.x, next.z)) return cut();
    const lead = { x: next.x + f.x * BOSS_RADIUS, z: next.z + f.z * BOSS_RADIUS };
    if (ctx.physics.groundHeight(lead.x, lead.z, this.pos.y + 0.5).y < this.pos.y - 0.6) return cut(); // never off a drop
    return thrust.dashSpeed;
  }

  /** Would his body (+ 0.1 m) at this centre touch a solid? — tells a wall from an opening at the courtyard line. */
  private wallAt(ctx: SimContext, x: number, z: number): boolean {
    return !ctx.physics.isFree(bodyBox({ pos: { x, y: this.pos.y + 0.05, z }, radius: BOSS_RADIUS + 0.1, height: BOSS_HEIGHT - 0.1 }));
  }

  /** Is his whole footprint (centre ± BOSS_RADIUS on x and z) inside the courtyard? */
  private footprintInside(x: number, z: number): boolean {
    const c = this.courtyard;
    return x - BOSS_RADIUS >= c.min.x - EPS && x + BOSS_RADIUS <= c.max.x + EPS && z - BOSS_RADIUS >= c.min.z - EPS && z + BOSS_RADIUS <= c.max.z + EPS;
  }

  /**
   * Distance a thrust from here along `yaw` could safely travel: dashSpeed × dashTime, cut short where his footprint
   * would leave the courtyard through an opening or the ground ahead drops away; a wall ends it at the wall.
   */
  private safeDashTravel(ctx: SimContext, yaw: number): number {
    const f = forwardFromYaw(yaw);
    const step = thrust.dashSpeed * FIXED_DT;
    const max = thrust.dashSpeed * thrust.dashTime;
    for (let d = step; d <= max + EPS; d += step) {
      const x = this.pos.x + f.x * d;
      const z = this.pos.z + f.z * d;
      if (this.wallAt(ctx, x, z)) return d - step; // a wall (or any solid) ahead
      if (!this.footprintInside(x, z)) return d - step; // an opening in the courtyard line
      if (ctx.physics.groundHeight(x + f.x * BOSS_RADIUS, z + f.z * BOSS_RADIUS, this.pos.y + 0.5).y < this.pos.y - 0.6) return d - step; // drop
    }
    return max;
  }

  /** Could a thrust started now reach the player at all (safe travel + capsule reach, in height too)? */
  private thrustCanReach(ctx: SimContext, target: Actor): boolean {
    const travel = this.safeDashTravel(ctx, this.yaw);
    const f = forwardFromYaw(this.yaw);
    const a = { x: this.pos.x, y: this.pos.y + CHEST_HEIGHT, z: this.pos.z };
    const b = { x: a.x + f.x * (travel + thrust.reach), y: a.y, z: a.z + f.z * (travel + thrust.reach) };
    const tb = target.bounds();
    if (tb.max.y < a.y - thrust.radius || tb.min.y > a.y + thrust.radius) return false;
    const q = closestPointOnSegment(a, b, { x: target.pos.x, y: a.y, z: target.pos.z });
    const half = (tb.max.x - tb.min.x) / 2;
    // + the wind-up's tracking: he keeps turning toward the player for the whole telegraph
    return Math.hypot(q.x - target.pos.x, q.z - target.pos.z) <= thrust.radius + half + 0.3;
  }

  /** Could the anti-air hit the player now: sphere overlap with the overhead band, and a clear path from his chest? */
  private antiAirCanReach(ctx: SimContext, target: Actor): boolean {
    const b = target.bounds();
    return b.min.y >= this.pos.y + ANTI_AIR_MIN_FEET && sphereOverlapsBox(upSlashCenter(this.pos), upSlash.radius, b) && clearPath(ctx, this.chest(), b);
  }

  /** After a dash step: capsule hits (shared HitOnce), then a wall contact opposing the dash → wall stun. */
  private afterDashMove(ctx: SimContext, c: Contacts): void {
    const a = this.attack;
    if (!a) return;
    const cap = thrustCapsule(this.pos, this.yaw);
    for (const t of targetsInCapsule(ctx, cap.a, cap.b, cap.radius, hostileTo(this.faction))) {
      if (!a.once.first(t.id)) continue;
      const res = deliverHit(ctx, t, makeHit(this, t, { kind: 'shogunHeavy', heavy: true, damage: a.def.damage, knockback: a.def.knockback }));
      if (res.applied) a.landed = true;
    }
    const f = forwardFromYaw(this.yaw);
    if (c.walls.some((w) => w.normal.x * f.x + w.normal.z * f.z <= -WALL_STUN_COS + EPS)) {
      this.push.x = this.push.z = 0;
      this.vel.x = this.vel.z = 0;
      this.enter('stun');
    }
  }

  /** End of a sweep's / slam's / anti-air's strike frames: maybe chain a second sweep (phase 2+), else recover. */
  private endActive(ctx: SimContext, target: Actor | null): void {
    const a = this.attack;
    if (a && a.def.id === 'sweep' && !a.chained && a.phase >= 2 && target) {
      const dist = distXZ(this.pos, target.pos);
      const ang = Math.abs(angleDiff(this.yaw, yawToward(this.pos, target.pos)));
      // range + cone only: a player who jumped the first sweep is still a target — the chain catches the landing
      if (dist <= ATTACKS.sweep.range && ang <= ATTACKS.sweep.cone && this.rng.chance(CHAIN_CHANCE)) {
        this.startAttack(ctx, 'sweep', { chained: true, phase: a.phase });
        return;
      }
    }
    this.enter('recover');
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
    const id = this.grounded ? this.chooseAttack(ctx, target, dist, ang) : null; // never starts an attack mid-air (stepping off a dais)
    if (id) {
      this.unreachable = 0;
      this.startAttack(ctx, id);
      return 0;
    }
    // UNREACHABLE OVERHEAD (on a ledge, hanging on the wall, beyond the anti-air): for UNREACHABLE_WAIT s he holds his
    // ground facing the player; then he walks to the point below him and waits there for the drop (poise regenerates
    // as usual; the leash only counts while the player is OUTSIDE the courtyard volume, so a climber inside never resets him).
    if (this.isOverhead(target)) {
      this.unreachable += ctx.dt;
      if (this.unreachable < UNREACHABLE_WAIT - EPS || !inYard || dist <= BELOW_DISTANCE) return 0;
      const f = forwardFromYaw(this.yaw);
      const v = Math.min(SHOGUN.walkSpeed, (dist - BELOW_DISTANCE) / ctx.dt);
      return ang < WALK_CONE && this.footprintInside(this.pos.x + f.x * v * ctx.dt, this.pos.z + f.z * v * ctx.dt) ? v : 0;
    }
    this.unreachable = 0;
    // A queued slam closes in to its own range even inside the usual stop distance.
    const stop = this.forceNext ? Math.min(SHOGUN.stopDistance, ATTACKS[this.forceNext].range * 0.9) : SHOGUN.stopDistance;
    // He holds the courtyard: no chasing a player who left it, and never a step out of it.
    if (!inYard || ang >= WALK_CONE || dist <= stop) return 0;
    const f = forwardFromYaw(this.yaw);
    const walk = SHOGUN.walkSpeed * ctx.dt;
    return this.footprintInside(this.pos.x + f.x * walk, this.pos.z + f.z * walk) ? SHOGUN.walkSpeed : 0;
  }

  /** Feet above his ground-attack reach (the anti-air, when he has it, already answered within its own reach). */
  private isOverhead(target: Actor): boolean {
    return target.pos.y - this.pos.y > SHOGUN.maxTargetHeight;
  }

  private chooseAttack(ctx: SimContext, target: Actor, dist: number, ang: number): AttackId | null {
    const fits = (a: AttackDef) => this.phase >= a.minPhase && dist >= a.rangeMin && dist <= a.range && ang <= a.cone;
    // a player overhead (on a wall / ledge above him, mid-plunge): only the anti-air (phase 2+) can answer
    // (only when it can actually connect: sphere overlap with the overhead band and a clear path — never a futile swing)
    if (target.pos.y - this.pos.y > SHOGUN.maxTargetHeight) return fits(ATTACKS.upSlash) && this.antiAirCanReach(ctx, target) ? 'upSlash' : null;
    // at range (phase 2+): the thrust, along a clear line, only when the safe dash + reach can contact the player —
    // it overrides a queued slam he could not walk into range for
    if (fits(ATTACKS.thrust) && ctx.physics.lineOfSight(this.chest(), chestOf(target)) && this.thrustCanReach(ctx, target)) {
      this.forceNext = null;
      return 'thrust';
    }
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

  private startAttack(ctx: SimContext, id: AttackId, chain?: { chained: true; phase: 1 | 2 | 3 }): void {
    const def = ATTACKS[id];
    // the phase is snapshotted here (a chained sweep keeps its first sweep's): a threshold crossed mid-attack changes nothing
    const phase = chain?.phase ?? this.phase;
    this.attack = { def, phase, telegraph: telegraphFor(def, phase, !!chain), once: new HitOnce(), landed: false, chained: !!chain };
    this.enter('telegraph');
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: def.telegraphKind, duration: this.attack.telegraph });
  }

  private beginActive(ctx: SimContext): void {
    const a = this.attack;
    this.enter('active');
    if (!a) return;
    if (a.def.id === 'thrust') return; // the dash moves and hits in update / afterDashMove
    if (a.def.id === 'sweep') {
      const w = sweepWedge(this.pos, this.yaw);
      ctx.events.emit('swipe', { ownerId: this.id, pos: { ...w.center }, dir: { ...w.dir }, planeNormal: swipePlaneNormal(w.dir, 0), radius: w.radius, arc: w.arc, comboIndex: a.chained ? 1 : 0, air: false });
    } else if (a.def.id === 'upSlash') {
      const dir = forwardFromYaw(this.yaw);
      ctx.events.emit('swipe', { ownerId: this.id, pos: this.chest(), dir, planeNormal: swipePlaneNormal(dir, 90), radius: upSlash.radius, arc: Math.PI, comboIndex: 0, air: false });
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
    else if (a.def.id === 'upSlash') {
      // overhead only: a body whose feet are below ANTI_AIR_MIN_FEET (e.g. a player who has landed beside him) is not hit
      const minFeet = this.pos.y + ANTI_AIR_MIN_FEET;
      targets = targetsInSphere(ctx, upSlashCenter(this.pos), upSlash.radius, (t) => hostile(t) && t.bounds().min.y >= minFeet, { origin: this.chest() });
    }
    else {
      targets = targetsInSphere(ctx, this.impactCenter(), slam.radius, hostile, { origin: this.chest() });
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

  private move(ctx: SimContext, speed: number): Contacts {
    const dt = ctx.dt;
    // received knockback decays on its own; walking never overwrites it
    const h = Math.hypot(this.push.x, this.push.z);
    const k = h > 1e-9 ? Math.max(0, h - FRICTION * dt) / h : 0;
    this.push.x *= k;
    this.push.z *= k;
    const f = forwardFromYaw(this.yaw);
    this.vel.x = f.x * speed + this.push.x;
    this.vel.z = f.z * speed + this.push.z;
    this.blockAgainstBodies(ctx);
    this.vel.y = applyGravity(this.vel.y, dt); // semi-implicit Euler: gravity first, then move
    const c = ctx.physics.moveAndCollide({ pos: this.pos, vel: this.vel, radius: BOSS_RADIUS, height: BOSS_HEIGHT }, dt, { wasGrounded: this.grounded });
    this.grounded = c.grounded;
    return c;
  }

  /**
   * Bodies are solid (shared/separation): he never yields to anyone, but he must not walk or dash INTO a body either.
   * The part of his velocity toward each overlapping-in-height living body is capped so he stops at its surface — except
   * bodies that pass through others right now (a dodging player: rolling through him stays the answer).
   */
  private blockAgainstBodies(ctx: SimContext): void {
    const mine = this.bounds();
    for (const a of ctx.actors) {
      if (a === this || !a.alive() || passesThroughBodies(a)) continue;
      const b = a.bounds();
      if (b.max.y <= mine.min.y || b.min.y >= mine.max.y) continue;
      const dx = a.pos.x - this.pos.x;
      const dz = a.pos.z - this.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 1e-6) continue;
      const nx = dx / d;
      const nz = dz / d;
      const into = this.vel.x * nx + this.vel.z * nz;
      const allowed = Math.max(0, d - (BOSS_RADIUS + (b.max.x - b.min.x) / 2)) / ctx.dt;
      if (into > allowed) {
        this.vel.x -= nx * (into - allowed);
        this.vel.z -= nz * (into - allowed);
      }
    }
  }

  // ---------------------------------------------------------------- transitions
  private enter(s: ShogunState): void {
    if (s !== 'approach') this.turnDir = 0;
    if (s !== 'active') this.dashDone = false;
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

  /** The slam's impact centre: the reachable point in front of him, or his own feet when none is (S6: also what the POC draws). */
  private impactCenter(): Vec3 {
    return (this.physics && reachableSlamCenter(this.physics, this.pos, this.yaw)) ?? { ...this.pos };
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
    this.unreachable = 0;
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
      attack = { id: a.def.id, active: this.state === 'active', progress: this.animProgress(), chained: a.chained };
      if (a.def.id === 'sweep') attack.wedge = sweepWedge(this.pos, this.yaw);
      else if (a.def.id === 'upSlash') attack.sphere = { center: upSlashCenter(this.pos), radius: upSlash.radius };
      else if (a.def.id === 'thrust') {
        // telegraph: the whole dash lane; active: the live capsule
        const cap = thrustCapsule(this.pos, this.yaw);
        if (this.state === 'active') attack.lane = cap;
        else {
          const f = forwardFromYaw(this.yaw);
          const len = thrust.dashSpeed * thrust.dashTime + thrust.reach;
          attack.lane = { a: cap.a, b: { x: cap.a.x + f.x * len, y: cap.a.y, z: cap.a.z + f.z * len }, radius: thrust.radius };
        }
      } else attack.sphere = { center: this.impactCenter(), radius: slam.radius }; // exactly the centre the impact uses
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
      unreachable: this.unreachable,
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
        return this.dashDone ? 1 : clamp(t / (this.attack?.def.active ?? 1), 0, 1);
      case 'recover':
        return clamp(t / (this.attack?.def.recover ?? 1), 0, 1);
      case 'stagger':
        return clamp(t / this.staggerFor, 0, 1);
      case 'stun':
        return clamp(t / thrust.wallStun, 0, 1);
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
      case 'stun':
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
      comboIndex: this.attack?.chained ? 1 : 0,
      telegraph: this.state === 'telegraph' && this.attack ? this.attack.def.telegraphKind : undefined,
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
