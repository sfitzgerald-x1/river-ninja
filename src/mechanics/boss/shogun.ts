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
import { claimLiveId } from './shared/liveIds';
import type { Actor, AnimState, Awareness, CharacterView, EnemySpawn, Fort, HitInfo, Level, SimContext } from '../../core/contract';
import { FIXED_DT, GRAVITY } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { armourMul, isThrownHit } from '../shared/damage';
import { angleDiff, boxContains, clamp, distXZ, forwardFromYaw, Rng, sphereOverlapsBox, wrapAngle } from '../../core/math';
import type { Contacts } from '../../core/physics';
import { bodyBox, type PhysicsWorld } from '../../core/physics';
import { deliverHit, Health, makeHit, NO_HIT, poiseOf, type HitResultEx } from '../shared/damage';
import { fortOf, type AlertReason, type BossActor } from '../shared/enemy';
import { clearPath, closestPointOnSegment, HitOnce, hostileTo, swipePlaneNormal, targetsInCapsule, targetsInRing, targetsInSphere, targetsInWedge, type Wedge } from '../shared/hitbox';
import { applyGravity, offTrunkTop, placeOnGround } from '../shared/kinematics';
import { passesThroughBodies } from '../shared/separation';
import { canHear, canSee } from '../shared/perception';
import { isAmbushHit } from '../heavy/ambush';
import { chestOf, yawToward } from '../shared/targeting';
import { AMBUSH, COMBAT, SHOGUN } from '../shared/tuning';
import { ATTACKS, BELOW_DISTANCE, BOSS_HEIGHT, BOSS_RADIUS, BOSS_VISION, CHAIN_CHANCE, CHEST_HEIGHT, reachableSlamCenter, sweepWedge, telegraphFor, thrustCapsule, UNREACHABLE_WAIT, upSlashCenter, WALK_CONE, WALL_STUN_ANGLE_DEG, type AttackDef, type AttackId } from './attacks';
import { BoundsMemo } from './shared/boundsmemo';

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
  /** Its damage, fixed by the phase snapshotted at the slam's telegraph (ringDamage). */
  damage: number;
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
  /** Remaining detour waypoints around a solid that blocked his walk, or null. */
  detour: Vec3[] | null;
  /** Anti-air lockout left (s) after a whiffed anti-air. */
  antiAirLock: number;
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
/** After an anti-air that hit nothing: no anti-air against that player until a ground attack was tried, or this long (s). */
const ANTI_AIR_RETRY = 4;
/** Attack selection survives an unsupported blip this short (s) — stepping, a bump — if the ground is near below. */
const COYOTE = 0.1;
const COYOTE_DROP = 0.35;
/** Blocked progress: this long (s) of intended walking with < STUCK_RATIO of the intended distance covered → detour. */
const STUCK_TIME = 0.4;
const STUCK_RATIO = 0.25;
/** Detour waypoints keep this clearance (m) from the blocking solid, beyond his radius. */
const DETOUR_MARGIN = 0.35;
/** A detour waypoint counts as reached within this distance (m). */
const WP_REACHED = 0.3;
/** Detours tried (alternating sides) before he rests DETOUR_REST s and starts over. */
const DETOUR_TRIES = 4;
const DETOUR_REST = 2;
/** Solids up to this above his feet do not block his walk line: core's step-up (default stepHeight) walks him onto them. */
const WALK_STEP_OVER = 0.4;
/** A dash steps over solids up to the default step height; taller ones stop it (a wall → stun). */
const DASH_STEP_OVER = 0.4;
/** Footprint outside the courtyard by more than this (m): he shuffles back in before he may attack. */
const INSIDE_TOL = 0.02;

/** An attack's damage by the phase snapshotted at its telegraph: phase 3 uses `damageEnraged` where the attack has one. */
function damageOf(a: { def: AttackDef; phase: 1 | 2 | 3 }): number {
  return a.phase === 3 && a.def.damageEnraged !== undefined ? a.def.damageEnraged : a.def.damage;
}

/**
 * A slam's shockwave damage by the snapshotted phase: waveDamage, scaled in phase 3 like the impact
 * (× damageEnraged / damage). Equal values today (3 / 3) → 1 in every phase; with damage 1 / damageEnraged 2 → 1, then 2.
 */
function ringDamage(phase: 1 | 2 | 3): number {
  const s = ATTACKS.slam;
  return phase === 3 && s.damageEnraged !== undefined && s.damage > 0 ? (slam.waveDamage * s.damageEnraged) / s.damage : slam.waveDamage;
}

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
  private defeatedEmitted = false;
  /** (B-RESUME.2) the player's alive → dead transition, seen on his own update (the death reset, engaged or not) */
  private playerWasAlive = true;
  /** (B-RESUME.2 C) removed from the sim by the game (`retire`): nothing of this instance acts any more */
  retired = false;
  /** (B-RESUME.3) a second LIVE actor with an id already live in this sim: rejected before it registers anything — inert */
  inert = false;
  private idClaimed = false;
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
  /** Thrust dash time left (s): each step moves dashSpeed × min(dt, dashLeft), so the travel is exact at any dt. */
  private dashLeft = 0;
  /** Seconds since he last stood on the ground (grounded-coyote for attack selection). */
  private airTime = 0;
  /** Blocked-progress window for approach / return: where it started and how far he meant to walk since. */
  private walkWindow = { x: 0, z: 0, intended: 0 };
  /** Detour around a solid that blocked him: remaining waypoints and the side (±1) of the blocker he passes on. */
  private detour: { wps: Vec3[]; side: 1 | -1 } | null = null;
  private detourTries = 0;
  private detourRest = 0;
  /** Anti-air lockout (s) after a whiffed anti-air; cleared when he tries a ground attack. */
  private antiAirLock = 0;
  /** Outside the courtyard and body-blocked from walking back in: the clear lateral point he aims for instead. */
  private shuffleAim: Vec3 | null = null;
  private shuffleWin = { x: 0, z: 0, t: 0 };
  private readonly rng: Rng;
  private readonly spawn: EnemySpawn;
  /** #470: the shed velocity off a slideTop cap, kept through the next moves until the footprint is clear. */
  private topExit: { x: number; z: number } | null = null;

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
  /** An immutable snapshot; the same object may be returned while the actor has not moved. */
  bounds(): Box3 {
    return this.boundsMemo.get(this.pos, BOSS_RADIUS, BOSS_HEIGHT);
  }
  private readonly boundsMemo = new BoundsMemo();
  alive(): boolean {
    if (this.inert) return false;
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

  /** A major enemy is never assassinated (shared isMajorEnemy); a dormant shogun is AMBUSHED instead (receiveHit). */
  readonly major = true;
  canBeAssassinatedBy(_attacker: Actor): boolean {
    return false;
  }

  notice(ctx: SimContext, at: Vec3, reason: AlertReason): void {
    if (!this.claimId(ctx)) return;
    if (ctx.player && !ctx.player.alive()) return; // (B-RESUME.3) no alarm is taken while the player is dead (the death beat)
    if (!this.alive()) return;
    if (reason === 'hit' || reason === 'boss' || reason === 'group') this.engage(ctx);
    else if (this.state === 'dormant') this.lookYaw = yawToward(this.pos, at);
  }

  // ---------------------------------------------------------------- taking hits
  receiveHit(hit: HitInfo, ctx: SimContext): HitResultEx {
    if (!this.claimId(ctx)) return NO_HIT;
    if (!this.alive()) return NO_HIT;
    // AMBUSH: the first player hit (not a shuriken) on a DORMANT shogun from behind or from above (a drop attack):
    // damage × AMBUSH.damageMul (after his armour) and poise × AMBUSH.bossPoiseMul — no free stagger, once.
    const ambush = this.state === 'dormant' && !this.ambushUsed && isAmbushHit(ctx, this, hit);
    if (ambush) this.ambushUsed = true;
    // He is never assassinated: an 'assassination' hit counts as a sword finisher (damage and poise).
    const asFinisher = hit.kind === 'assassination';
    const raw = (asFinisher ? COMBAT.swipes[2].damage : hit.damage) * (ambush ? AMBUSH.damageMul : 1);
    const armour = hit.kind === 'shuriken' ? SHOGUN.shurikenTakenMul : armourMul(hit, SHOGUN.damageTakenMul); // pierced by the heavy stroke
    // poise-break stagger and the thrust wall stun both open him up (× 1.5): the stun is the reward for baiting him
    const staggerMul = this.state === 'stagger' || this.state === 'stun' ? SHOGUN.staggerDamageMul : 1;
    const r = this.health.damage(raw * armour * staggerMul);
    if (!isThrownHit(hit)) {
      // (job 3.7b) thrown hits (shurikens, the player's Fire) never displace a boss: poise only, zero impulse
      this.push.x += hit.knockback.x * SHOGUN.knockbackTakenMul;
      this.push.z += hit.knockback.z * SHOGUN.knockbackTakenMul;
    }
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
      this.poise -= (asFinisher ? COMBAT.swipes[2].poise : poiseOf(hit)) * (ambush ? AMBUSH.bossPoiseMul : 1);
      if (this.poise <= 0) {
        this.poise = 0;
        this.enterStagger(SHOGUN.staggerTime);
        staggered = true;
      }
    }
    this.updatePhase(ctx);
    return { applied: true, damage: r.damage, killed: false, staggered };
  }

  /**
   * (B-RESUME.2 C) The game is about to REMOVE this living Shogun (his unbeaten group re-spawned on a resume): an engaged
   * fight is cancelled (attack aborted, shockwaves cleared, `bossDisengaged` so the gate controller OPENS); an idle one
   * only drops its shockwaves. After this nothing of the instance affects the sim. On a beaten Shogun: a no-op.
   */
  /** (B-RESUME.4) its ACTUAL death (a corpse) — not a bodyless moment: a corpse no longer owns its id */
  idDead(): boolean {
    return this.state === 'dead';
  }
  /** (B-RESUME.3) the id claim, made before ANY handler, squad join, engagement or hit of this instance */
  private claimId(ctx: SimContext): boolean {
    if (this.inert) return false;
    if (!this.idClaimed) {
      this.idClaimed = true;
      if (!claimLiveId(ctx, this, 'Shogun')) return false;
    }
    return true;
  }

  retire(ctx: SimContext): void {
    if (this.retired) return;
    this.retired = true;
    if (this.inert) return; // an inert duplicate holds nothing — and must never release the original's claims
    if (this.state === 'dead') return;
    if (this.engaged) this.cancelFight(ctx);
    else this.rings = [];
  }

  // ---------------------------------------------------------------- per step
  update(ctx: SimContext): void {
    if (this.retired) return;
    if (!this.claimId(ctx)) return;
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
    // (B-RESUME.2) the player's DEATH resets the encounter in full even when he had ALREADY leashed out (not engaged at
    // the moment of death): FULL health, phase 1, no roar owed. An engaged Shogun resets through cancelFight below.
    {
      const pAlive = !!ctx.player && ctx.player.alive();
      if (this.playerWasAlive && !pAlive && ctx.player && !this.engaged) {
        this.health.hp = this.health.max;
        this.phase = 1;
        this.pendingRoars = 0;
      }
      this.playerWasAlive = pAlive;
    }
    // 1. Target validity and leash FIRST: nothing of an abandoned fight (attack, shockwave) may act this step.
    const target = this.target(ctx);
    const inYard = !!target && boxContains(this.courtyard, target.pos);
    if (this.engaged) {
      this.outside = inYard ? 0 : this.outside + dt;
      if (!target || this.outside >= SHOGUN.leashTime - EPS) this.cancelFight(ctx, !!ctx.player && !ctx.player.alive());
    }
    // 2. Shockwaves of the fight in progress.
    this.updateRings(ctx);
    if (this.antiAirLock > 0) this.antiAirLock = Math.max(0, this.antiAirLock - dt);
    if (this.detourRest > 0) this.detourRest = Math.max(0, this.detourRest - dt);
    // 3. Poise regeneration.
    if (this.state !== 'stagger') {
      this.poiseIdle += dt;
      if (this.poiseIdle >= SHOGUN.poiseRegenDelay) this.poise = Math.min(SHOGUN.poise, this.poise + SHOGUN.poiseRegen * dt);
    }

    let speed = 0; // forward walking speed this step
    let slide: { x: number; z: number } | null = null; // world-space shuffle (back into the courtyard)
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
        if (!target) break;
        // footprint outside the courtyard (knocked / spawned there): shuffle back in first; attacks resume once inside
        slide = this.inwardSlide(ctx);
        if (slide) {
          this.turnToward(yawToward(this.pos, target.pos), SHOGUN.turnRate, dt);
          break;
        }
        speed = this.think(ctx, target, inYard);
        break;
      }
      case 'telegraph': {
        if (target) this.turnToward(yawToward(this.pos, target.pos), SHOGUN.windupTurnRate, dt);
        if (this.attack && this.stateTime >= this.attack.telegraph - EPS) {
          this.beginActive(ctx);
          // the thrust moves from its very first active frame: dashSpeed × dashTime (6.75 m) at any dt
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
          if (a && a.def.id === 'upSlash' && !a.landed) this.antiAirLock = ANTI_AIR_RETRY; // no anti-air bait loop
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
          this.engage(ctx); // a new fight: bossEngaged again (the gate closes again)
          break;
        }
        const post = this.spawn.pos;
        if (distXZ(this.pos, post) <= ARRIVE) this.enter('waiting');
        else {
          const aim = this.detourWaypoint(ctx, post) ?? post;
          this.turnToward(yawToward(this.pos, aim), SHOGUN.turnRate, dt);
          if (Math.abs(angleDiff(this.yaw, yawToward(this.pos, aim))) < WALK_CONE) speed = Math.min(SHOGUN.walkSpeed, distXZ(this.pos, aim) / dt);
        }
        break;
      }
      case 'waiting': {
        this.turnToward(this.spawn.yaw, SHOGUN.turnRate, dt);
        if (target && inYard) this.engage(ctx);
        break;
      }
    }
    this.targetId = this.engaged && target ? target.id : null;
    const walking = this.state === 'approach' || this.state === 'return';
    const { contacts, clamped } = this.move(ctx, speed, slide);
    if (this.state === 'active' && this.attack?.def.id === 'thrust' && !this.dashDone) this.afterDashMove(ctx, contacts, clamped);
    if (walking && (this.state === 'approach' || this.state === 'return')) {
      const goal = this.state === 'return' ? this.spawn.pos : target?.pos;
      if (goal) this.trackProgress(ctx, goal, speed * dt);
    }
  }

  /**
   * Thrust dash speed for this step. Moves dashSpeed × min(dt, time left) — exact travel at any dt — and ends the dash
   * (→ recover, no stun) at its time, at a courtyard opening (exactly at the line) or before a drop.
   */
  private dashSpeed(ctx: SimContext): number {
    if (this.dashDone || this.dashLeft <= EPS) {
      this.dashDone = false;
      this.enter('recover');
      return 0;
    }
    const h = Math.min(ctx.dt, this.dashLeft);
    this.dashLeft -= h;
    const r = this.dashStep(ctx, this.pos, forwardFromYaw(this.yaw), thrust.dashSpeed * h);
    if (r.end === 'line' || r.end === 'drop') this.dashDone = true; // finish the lunge pose (progress 1) on this step; recover from the next
    return r.travel / ctx.dt;
  }

  /**
   * THE boundary predicate for a dash step of `len` m from `from` along `f` (used both to plan — safeDashTravel — and to
   * execute — dashSpeed): 'wall' = a solid his ACTUAL footprint would touch there (physics stops him: wall stun);
   * 'line' = his footprint would leave the courtyard through an opening (travel = exactly to the line); 'drop' = the
   * ground ahead falls away (no travel).
   */
  private dashStep(ctx: SimContext, from: Vec3, f: Vec3, len: number): { travel: number; end: 'wall' | 'line' | 'drop' | null } {
    const x = from.x + f.x * len;
    const z = from.z + f.z * len;
    if (this.solidAt(ctx, x, z, from.y, DASH_STEP_OVER)) return { travel: len, end: 'wall' };
    if (!this.footprintInside(x, z)) return { travel: this.travelToLine(from, f, len), end: 'line' };
    if (ctx.physics.groundHeight(x + f.x * BOSS_RADIUS, z + f.z * BOSS_RADIUS, from.y + 0.5).y < from.y - 0.6) return { travel: 0, end: 'drop' };
    return { travel: len, end: null };
  }

  /** Does a solid taller than `stepOver` above his feet overlap his actual collision footprint at this centre? */
  private solidAt(ctx: SimContext, x: number, z: number, feet: number, stepOver: number): boolean {
    const b = bodyBox({ pos: { x, y: feet + 0.02, z }, radius: BOSS_RADIUS, height: BOSS_HEIGHT - 0.04 });
    return ctx.physics.querySolids(b).some((s) => s.box.max.y > feet + stepOver && s.box.min.y < feet + BOSS_HEIGHT);
  }

  /** Largest move ≤ len along f that keeps his footprint inside the courtyard (0 if it is already at / past the line). */
  private travelToLine(from: Vec3, f: Vec3, len: number): number {
    const c = this.courtyard;
    let t = len;
    for (const ax of ['x', 'z'] as const) {
      if (f[ax] > 1e-9) t = Math.min(t, (c.max[ax] - BOSS_RADIUS - from[ax]) / f[ax]);
      else if (f[ax] < -1e-9) t = Math.min(t, (c.min[ax] + BOSS_RADIUS - from[ax]) / f[ax]);
    }
    return Math.max(0, t);
  }

  /** Is his whole footprint (centre ± BOSS_RADIUS on x and z) inside the courtyard? */
  private footprintInside(x: number, z: number): boolean {
    return this.outside2(x, z) <= EPS;
  }

  /** How far (m, summed over x and z) his footprint at this centre sticks out of the courtyard. */
  private outside2(x: number, z: number): number {
    const c = this.courtyard;
    const R = BOSS_RADIUS;
    return Math.max(0, c.min.x + R - x) + Math.max(0, x - (c.max.x - R)) + Math.max(0, c.min.z + R - z) + Math.max(0, z - (c.max.z - R));
  }

  /**
   * Courtyard invariant, after EVERY movement of his (walk, dash, knockback): no move may take his footprint further out
   * of the courtyard than it already was. Per axis, clamps to [inset limit, where he was]. Returns whether it clamped.
   */
  private keepInside(before: { x: number; z: number }): boolean {
    const c = this.courtyard;
    let clamped = false;
    for (const ax of ['x', 'z'] as const) {
      const lo = Math.min(c.min[ax] + BOSS_RADIUS, before[ax]);
      const hi = Math.max(c.max[ax] - BOSS_RADIUS, before[ax]);
      const v = clamp(this.pos[ax], lo, hi);
      if (Math.abs(v - this.pos[ax]) > 1e-9) {
        this.pos[ax] = v;
        this.vel[ax] = 0;
        if (ax === 'x') this.push.x = 0;
        else this.push.z = 0;
        clamped = true;
      }
    }
    return clamped;
  }

  /**
   * Already outside (knocked / placed there)? A world-space walk back to the nearest inside point, else null. If a body
   * blocks that walk (0.4 s with < 25 % progress) he aims for a clear lateral point inside instead — bodies stay solid
   * (blockAgainstBodies), and keepInside() never lets him go further out.
   */
  private inwardSlide(ctx: SimContext): { x: number; z: number } | null {
    const dt = ctx.dt;
    if (this.outside2(this.pos.x, this.pos.z) <= INSIDE_TOL) {
      this.shuffleAim = null;
      this.shuffleWin.t = 0;
      return null;
    }
    const c = this.courtyard;
    const inside = { x: clamp(this.pos.x, c.min.x + BOSS_RADIUS, c.max.x - BOSS_RADIUS), y: this.pos.y, z: clamp(this.pos.z, c.min.z + BOSS_RADIUS, c.max.z - BOSS_RADIUS) };
    const w = this.shuffleWin;
    if (w.t === 0) {
      w.x = this.pos.x;
      w.z = this.pos.z;
    }
    w.t += dt;
    if (w.t >= STUCK_TIME - EPS) {
      const moved = Math.hypot(this.pos.x - w.x, this.pos.z - w.z);
      if (moved < SHOGUN.walkSpeed * STUCK_TIME * STUCK_RATIO) this.shuffleAim = this.lateralEntry(ctx, inside);
      w.t = 0;
    }
    if (this.shuffleAim && distXZ(this.pos, this.shuffleAim) <= WP_REACHED) this.shuffleAim = null;
    const aim = this.shuffleAim ?? inside;
    const dx = aim.x - this.pos.x;
    const dz = aim.z - this.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 1e-6) return null;
    const v = Math.min(SHOGUN.walkSpeed, d / dt);
    return { x: (dx / d) * v, z: (dz / d) * v };
  }

  /** A clear point inside, beside `inside` along the courtyard line, that no living body occupies and no solid blocks. */
  private lateralEntry(ctx: SimContext, inside: Vec3): Vec3 | null {
    const nx = inside.x - this.pos.x;
    const nz = inside.z - this.pos.z;
    const nl = Math.hypot(nx, nz) || 1;
    const lat = { x: -nz / nl, z: nx / nl };
    const feet = this.groundFeet(ctx);
    const free = (p: Vec3): boolean => {
      for (const a of ctx.actors) {
        if (a === this || !a.alive()) continue;
        const b = a.bounds();
        if (Math.hypot(a.pos.x - p.x, a.pos.z - p.z) < BOSS_RADIUS + (b.max.x - b.min.x) / 2 + 0.1) return false;
      }
      const len = Math.hypot(p.x - this.pos.x, p.z - this.pos.z);
      const n = Math.max(1, Math.ceil(len / 0.25));
      for (let i = 1; i <= n; i++) {
        const t = i / n;
        if (this.solidAt(ctx, this.pos.x + (p.x - this.pos.x) * t, this.pos.z + (p.z - this.pos.z) * t, feet, WALK_STEP_OVER)) return false;
      }
      return true;
    };
    for (const off of [1.3, 1.6, 1.9, 2.5]) {
      for (const sgn of [1, -1]) {
        const p = this.clampInside({ x: inside.x + lat.x * off * sgn, y: inside.y, z: inside.z + lat.z * off * sgn });
        if (free(p)) return p;
      }
    }
    return null;
  }

  /**
   * Distance a thrust from here along `yaw` could safely travel: steps exactly like the dash (dashStep), ending at a
   * wall, at the courtyard line through an opening, or before a drop.
   */
  private safeDashTravel(ctx: SimContext, yaw: number): number {
    const f = forwardFromYaw(yaw);
    const p = { ...this.pos };
    let total = 0;
    let left = thrust.dashTime;
    while (left > EPS) {
      const h = Math.min(FIXED_DT, left);
      left -= h;
      const r = this.dashStep(ctx, p, f, thrust.dashSpeed * h);
      if (r.end === 'wall') return total;
      total += r.travel;
      if (r.end) return total;
      p.x += f.x * r.travel;
      p.z += f.z * r.travel;
    }
    return total;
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
  private afterDashMove(ctx: SimContext, c: Contacts, clamped: boolean): void {
    const a = this.attack;
    if (!a) return;
    const cap = thrustCapsule(this.pos, this.yaw);
    for (const t of targetsInCapsule(ctx, cap.a, cap.b, cap.radius, hostileTo(this.faction))) {
      if (!a.once.first(t.id)) continue;
      const res = deliverHit(ctx, t, makeHit(this, t, { kind: 'shogunHeavy', heavy: true, damage: damageOf(a), knockback: a.def.knockback }));
      if (res.applied) a.landed = true;
    }
    const f = forwardFromYaw(this.yaw);
    if (c.walls.some((w) => w.normal.x * f.x + w.normal.z * f.z <= -WALL_STUN_COS + EPS)) {
      this.push.x = this.push.z = 0;
      this.vel.x = this.vel.z = 0;
      this.enter('stun');
    } else if (clamped) this.dashDone = true; // the courtyard invariant stopped him at the line: no stun, lunge ends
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

  /** Engaged decision making: turn toward the player (or a detour waypoint), attack when an attack fits, else walk. */
  private think(ctx: SimContext, target: Actor, inYard: boolean): number {
    const dt = ctx.dt;
    const wp = inYard ? this.detourWaypoint(ctx, target.pos) : null;
    const want = yawToward(this.pos, target.pos);
    if (wp) this.turnToward(yawToward(this.pos, wp), SHOGUN.turnRate, dt);
    else {
      let d = angleDiff(this.yaw, want);
      // Committed turn: once the player is behind his shoulders he keeps turning the way he started, so a player who
      // circles him faster than SHOGUN.turnRate stays behind him (the free window) instead of meeting him head-on.
      if (Math.abs(d) > Math.PI / 2 && this.turnDir !== 0 && Math.sign(d) !== this.turnDir) d += this.turnDir * 2 * Math.PI;
      const step = clamp(d, -SHOGUN.turnRate * dt, SHOGUN.turnRate * dt);
      this.turnDir = Math.abs(d) > 1e-4 ? (Math.sign(d) as -1 | 1) : 0;
      this.yaw = wrapAngle(this.yaw + step);
    }
    const ang = Math.abs(angleDiff(this.yaw, want));
    const dist = distXZ(this.pos, target.pos);
    const id = this.canSelectAttack(ctx) ? this.chooseAttack(ctx, target, dist, ang) : null; // never from mid-air (off a dais)
    if (id) {
      this.unreachable = 0;
      this.detour = null;
      this.detourTries = 0;
      this.startAttack(ctx, id);
      return 0;
    }
    // UNREACHABLE OVERHEAD (on a ledge, hanging on the wall, beyond the anti-air): for UNREACHABLE_WAIT s he holds his
    // ground facing the player; then he walks to the point below him and waits there for the drop (poise regenerates
    // as usual; the leash only counts while the player is OUTSIDE the courtyard volume, so a climber inside never resets him).
    if (this.isOverhead(target)) {
      this.unreachable += dt;
      if (this.unreachable < UNREACHABLE_WAIT - EPS || !inYard || dist <= BELOW_DISTANCE) return 0;
      if (wp) return this.walkSpeedToward(wp);
      const v = Math.min(SHOGUN.walkSpeed, (dist - BELOW_DISTANCE) / dt);
      return ang < WALK_CONE ? this.walkSpeedToward(target.pos, v) : 0;
    }
    this.unreachable = 0;
    // He holds the courtyard: no chasing a player who left it, and never a step out of it.
    if (!inYard) return 0;
    if (wp) return this.walkSpeedToward(wp);
    // A queued slam closes in to its own range even inside the usual stop distance.
    const stop = this.forceNext ? Math.min(SHOGUN.stopDistance, ATTACKS[this.forceNext].range * 0.9) : SHOGUN.stopDistance;
    // close enough AND a clear shot: hold (keep turning) until an attack fits; no clear shot (a pillar between): walk on —
    // the blocked-progress detector then takes him around it
    if (dist <= stop && clearPath(ctx, this.chest(), target.bounds())) return 0;
    if (ang >= WALK_CONE) return 0;
    return this.walkSpeedToward(target.pos);
  }

  /**
   * Forward walking speed (≤ walkSpeed, ≤ `cap`), or 0 if facing too far off `aim`. No pre-move courtyard check: the
   * per-axis keepInside() invariant after the physical move clips only the outward component, so along a courtyard edge
   * he still slides tangentially (B3: a whole-move rejection froze his pursuit along the walls).
   */
  private walkSpeedToward(aim: Vec3, cap: number = SHOGUN.walkSpeed): number {
    if (Math.abs(angleDiff(this.yaw, yawToward(this.pos, aim))) >= WALK_CONE) return 0;
    return Math.min(SHOGUN.walkSpeed, cap);
  }

  /** Grounded, or an unsupported blip ≤ COYOTE s with the ground right below (stepping, a bump — never off a ledge). */
  private canSelectAttack(ctx: SimContext): boolean {
    if (this.grounded) return true;
    if (this.airTime > COYOTE + EPS) return false;
    return ctx.physics.groundHeight(this.pos.x, this.pos.z, this.pos.y + 0.05).y >= this.pos.y - COYOTE_DROP;
  }

  // ---------------------------------------------------------------- blocked progress → detour (approach / return)
  private resetWalkWindow(): void {
    this.walkWindow = { x: this.pos.x, z: this.pos.z, intended: 0 };
  }

  /**
   * Blocked-progress detector: once he has meant to walk STUCK_TIME s worth (walkSpeed × STUCK_TIME) but covered less than
   * STUCK_RATIO of it, he plans a detour around the solid in his way (or, already detouring, tries the other side).
   */
  private trackProgress(ctx: SimContext, goal: Vec3, intended: number): void {
    if (intended <= 0) return;
    const w = this.walkWindow;
    w.intended += intended;
    if (w.intended < SHOGUN.walkSpeed * STUCK_TIME - EPS) return;
    const moved = Math.hypot(this.pos.x - w.x, this.pos.z - w.z);
    const stuck = moved < w.intended * STUCK_RATIO;
    this.resetWalkWindow();
    if (stuck) this.planDetour(ctx, goal);
  }

  /** The detour waypoint to walk to now, or null (none, done, or the straight line to the goal is clear again). */
  private detourWaypoint(ctx: SimContext, goal: Vec3): Vec3 | null {
    const d = this.detour;
    if (!d) return null;
    while (d.wps.length && distXZ(this.pos, d.wps[0]) <= WP_REACHED) d.wps.shift();
    if (!d.wps.length || this.walkLineClear(ctx, goal)) {
      this.detour = null;
      if (this.walkLineClear(ctx, goal)) this.detourTries = 0;
      return null;
    }
    return d.wps[0];
  }

  private planDetour(ctx: SimContext, goal: Vec3): void {
    if (this.detourRest > 0) return;
    const blocker = this.blockingSolid(ctx, goal);
    if (!blocker) return;
    const prevSide = this.detour?.side ?? null;
    if (++this.detourTries > DETOUR_TRIES) {
      this.detour = null;
      this.detourTries = 0;
      this.detourRest = DETOUR_REST;
      return;
    }
    const gx = goal.x - this.pos.x;
    const gz = goal.z - this.pos.z;
    const gl = Math.hypot(gx, gz) || 1;
    const dir = { x: gx / gl, z: gz / gl };
    const perp = { x: -dir.z, z: dir.x };
    const m = BOSS_RADIUS + DETOUR_MARGIN;
    const b = blocker;
    const corners = [
      { x: b.min.x - m, z: b.min.z - m },
      { x: b.max.x + m, z: b.min.z - m },
      { x: b.min.x - m, z: b.max.z + m },
      { x: b.max.x + m, z: b.max.z + m },
    ].map((c) => ({ p: (c.x - this.pos.x) * perp.x + (c.z - this.pos.z) * perp.z, d: (c.x - this.pos.x) * dir.x + (c.z - this.pos.z) * dir.z }));
    const latPlus = Math.max(...corners.map((c) => c.p));
    const latMinus = Math.min(...corners.map((c) => c.p));
    const far = Math.min(Math.max(...corners.map((c) => c.d)), gl);
    // the side nearer the target (the shorter way round) first; a detour that got stuck again tries the other side
    const side: 1 | -1 = prevSide !== null ? (-prevSide as 1 | -1) : Math.abs(latPlus) <= Math.abs(latMinus) ? 1 : -1;
    const lat = side > 0 ? latPlus : latMinus;
    const at = (along: number): Vec3 => this.clampInside({ x: this.pos.x + perp.x * lat + dir.x * along, y: this.pos.y, z: this.pos.z + perp.z * lat + dir.z * along });
    this.detour = { wps: [at(0), at(far)], side };
  }

  /** The nearest solid (taller than WALK_STEP_OVER) his body would run into within ≈ 0.4 m toward `goal`. */
  private blockingSolid(ctx: SimContext, goal: Vec3): Box3 | null {
    const gx = goal.x - this.pos.x;
    const gz = goal.z - this.pos.z;
    const gl = Math.hypot(gx, gz) || 1;
    let best: Box3 | null = null;
    let bestD = Infinity;
    const feet = this.groundFeet(ctx);
    for (const ahead of [0.2, 0.4]) {
      const p = { x: this.pos.x + (gx / gl) * ahead, y: feet + 0.02, z: this.pos.z + (gz / gl) * ahead };
      for (const s of ctx.physics.querySolids(bodyBox({ pos: p, radius: BOSS_RADIUS, height: BOSS_HEIGHT - 0.04 }))) {
        if (s.box.max.y <= feet + WALK_STEP_OVER || s.box.min.y >= feet + BOSS_HEIGHT) continue;
        const dx = Math.max(s.box.min.x - this.pos.x, 0, this.pos.x - s.box.max.x);
        const dz = Math.max(s.box.min.z - this.pos.z, 0, this.pos.z - s.box.max.z);
        const d = Math.hypot(dx, dz);
        if (d < bestD) {
          bestD = d;
          best = s.box;
        }
      }
      if (best) return best;
    }
    return best;
  }

  /** Can his body walk the straight line from here to `goal` without touching a solid (taller than WALK_STEP_OVER)? */
  private walkLineClear(ctx: SimContext, goal: Vec3): boolean {
    const gx = goal.x - this.pos.x;
    const gz = goal.z - this.pos.z;
    const len = Math.hypot(gx, gz);
    const n = Math.ceil(len / 0.3);
    const feet = this.groundFeet(ctx);
    for (let i = 1; i <= n; i++) {
      const t = Math.min(1, i / n);
      if (this.solidAt(ctx, this.pos.x + gx * t, this.pos.z + gz * t, feet, WALK_STEP_OVER)) return false;
    }
    return true;
  }

  /** His feet height for walk-blocking decisions: the ground under him (a bump against a step does not lift it). */
  private groundFeet(ctx: SimContext): number {
    return this.grounded ? this.pos.y : Math.min(this.pos.y, ctx.physics.groundHeight(this.pos.x, this.pos.z, this.pos.y + 0.05).y);
  }

  private clampInside(p: Vec3): Vec3 {
    const c = this.courtyard;
    const R = BOSS_RADIUS + 0.05;
    return { x: clamp(p.x, c.min.x + R, c.max.x - R), y: p.y, z: clamp(p.z, c.min.z + R, c.max.z - R) };
  }

  /**
   * An airborne (rising or falling) player must still be in the anti-air's overhead band when it strikes: feet projected ballistically
   * (GRAVITY) to telegraph + half the active time must stay ≥ ANTI_AIR_MIN_FEET above his.
   */
  private staysOverhead(target: Actor): boolean {
    if (Math.abs(target.vel.y) <= 1e-3) return true; // standing on a ledge: stays there
    const t = telegraphFor(ATTACKS.upSlash, this.phase) + upSlash.active / 2;
    const feet = target.pos.y + target.vel.y * t - 0.5 * GRAVITY * t * t;
    return feet >= this.pos.y + ANTI_AIR_MIN_FEET;
  }

  /** Feet above his ground-attack reach (the anti-air, when he has it, already answered within its own reach). */
  private isOverhead(target: Actor): boolean {
    return target.pos.y - this.pos.y > SHOGUN.maxTargetHeight;
  }

  private chooseAttack(ctx: SimContext, target: Actor, dist: number, ang: number): AttackId | null {
    const fits = (a: AttackDef) => this.phase >= a.minPhase && dist >= a.rangeMin && dist <= a.range && ang <= a.cone;
    // a player overhead (on a wall / ledge above him, mid-plunge): only the anti-air (phase 2+) can answer
    // (only when it can actually connect: sphere overlap with the overhead band and a clear path — never a futile swing)
    if (target.pos.y - this.pos.y > SHOGUN.maxTargetHeight) {
      return fits(ATTACKS.upSlash) && this.antiAirLock <= 0 && this.antiAirCanReach(ctx, target) && this.staysOverhead(target) ? 'upSlash' : null;
    }
    // ground attacks need a clear shot from his chest (never a futile swing into a pillar between them)
    if (!clearPath(ctx, this.chest(), target.bounds())) return null;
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
    if (id !== 'upSlash') this.antiAirLock = 0; // a ground attack was tried: the anti-air may answer a jump again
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
    if (a.def.id === 'thrust') {
      this.dashLeft = thrust.dashTime; // the dash moves and hits in update / afterDashMove
      return;
    }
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
        const damage = ringDamage(a.phase);
        this.rings.push({ center, radius: 0, delay: 0, once: a.once, damage });
        if (a.phase === 3) this.rings.push({ center: { ...center }, radius: 0, delay: slam.secondRingDelay, once: a.once, damage });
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
      targets = targetsInSphere(ctx, upSlashCenter(this.pos), upSlash.radius, hostile, { origin: this.chest(), feetMin: this.pos.y + ANTI_AIR_MIN_FEET });
    }
    else {
      targets = targetsInSphere(ctx, this.impactCenter(), slam.radius, hostile, { origin: this.chest() });
    }
    for (const t of targets) {
      if (!a.once.first(t.id)) continue; // a dodged contact also uses up the attack for that target
      const res = deliverHit(ctx, t, makeHit(this, t, { kind: 'shogunHeavy', heavy: true, damage: damageOf(a), knockback: a.def.knockback }));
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
        deliverHit(ctx, t, makeHit(this, t, { kind: 'shogunHeavy', heavy: true, damage: ring.damage, knockback: slam.knockback, from: ring.center }));
      }
      keep.push(ring);
    }
    this.rings = keep;
  }

  private move(ctx: SimContext, speed: number, slide: { x: number; z: number } | null = null): { contacts: Contacts; clamped: boolean } {
    const dt = ctx.dt;
    const before = { x: this.pos.x, z: this.pos.z };
    // received knockback decays on its own; walking never overwrites it
    const h = Math.hypot(this.push.x, this.push.z);
    const k = h > 1e-9 ? Math.max(0, h - FRICTION * dt) / h : 0;
    this.push.x *= k;
    this.push.z *= k;
    const f = forwardFromYaw(this.yaw);
    this.vel.x = f.x * speed + (slide?.x ?? 0) + this.push.x;
    this.vel.z = f.z * speed + (slide?.z ?? 0) + this.push.z;
    // (#470: shedding off a slideTop cap, the shed velocity carries through the next move until the footprint is clear)
    if (this.topExit) {
      this.vel.x = this.topExit.x;
      this.vel.z = this.topExit.z;
    }
    this.blockAgainstBodies(ctx);
    this.vel.y = applyGravity(this.vel.y, dt); // semi-implicit Euler: gravity first, then move
    const body = { pos: this.pos, vel: this.vel, radius: BOSS_RADIUS, height: BOSS_HEIGHT };
    const c = ctx.physics.moveAndCollide(body, dt, { wasGrounded: this.grounded });
    if (c.capStop && offTrunkTop(c, body, ctx, { yaw: this.yaw, home: this.spawn.pos })) this.topExit = { x: this.vel.x, z: this.vel.z }; // (#470: a slideTop cap only; trunk tops as before)
    else if (!c.capStop) this.topExit = null;
    this.grounded = c.grounded;
    this.airTime = c.grounded ? 0 : this.airTime + dt;
    return { contacts: c, clamped: this.keepInside(before) };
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
    if (s !== this.state || s === 'approach' || s === 'return') this.resetWalkWindow();
    if (s !== 'approach' && s !== 'return') this.detour = null;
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

  /**
   * Start (or keep) fighting. `bossEngaged` fires on EVERY engagement — each one is paired with exactly one
   * `bossDisengaged` (cancelFight) or the final `bossDefeated` — so the fort gate closes and re-opens with each fight.
   */
  private engage(ctx: SimContext): void {
    if (!this.alive()) return;
    this.setAwareness(ctx, 'alert');
    this.lookYaw = null;
    if (!this.engaged) {
      ctx.events.emit('bossEngaged', { enemyId: this.id, fortId: this.fortId, name: this.name });
      this.outside = 0;
      this.detour = null; // a detour of the walk home is not this fight's
      this.detourTries = 0;
      this.detourRest = 0;
      this.enter('approach');
    }
  }

  /** The fight is over for now (player dead / ghosted / gone too long): drop everything of it and walk home. On the
   *  player's DEATH (B-RESUME: the run goes on from the last shrine) the encounter resets in full — FULL health, phase 1,
   *  no roar owed — so the player's return is a fresh fight; a ghosted or leashed player leaves his health as it is. */
  private cancelFight(ctx: SimContext, playerDied = false): void {
    ctx.events.emit('bossDisengaged', { enemyId: this.id, fortId: this.fortId }); // the gate re-opens
    if (playerDied) {
      this.health.hp = this.health.max;
      this.phase = 1;
      this.pendingRoars = 0;
    }
    this.unreachable = 0;
    this.detour = null;
    this.detourTries = 0;
    this.detourRest = 0;
    this.antiAirLock = 0;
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
      detour: this.detour ? this.detour.wps.map((w) => ({ ...w })) : null,
      antiAirLock: this.antiAirLock,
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
        if (this.attack?.def.id === 'thrust') return this.dashDone ? 1 : clamp(1 - this.dashLeft / thrust.dashTime, 0, 1);
        return clamp(t / (this.attack?.def.active ?? 1), 0, 1);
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
