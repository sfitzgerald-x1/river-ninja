// THE SHOGUN, REDESIGNED (final boss of the run; plan §11.4 item 4; numbers: shared SHOGUN_MASTER). Black and gold, a
// master of combat — not a brute: human-sized, quick, and he has what the player has (rush, fire, the shadow step).
//
//   PHASE 1 (100–66 %) THE SWORD
//     CHAIN    tell 0.5 s ('slash') → three cuts 140° / 2.6 m (1, 1, 2 pips), the second 0.35 s after the first, the
//              THIRD DELAYED 0.6 s (it catches a panic roll); each cut has its own `enemyTelegraph` (its real lead time)
//              and a step; he re-aims between cuts by at most 60°; recover 0.9 s = the punish window.
//     COUNTER  two LIGHT sword hits on him within 0.8 s (outside a stagger / recovery / roar) → a 0.25 s sidestep with
//              i-frames to the player's flank → tell 0.35 s ('slash') → a cut (2 pips) → recover 0.8 s. A single timed
//              hit, a finisher, a spin, a drop attack, a shuriken or a hit in his recovery is never countered.
//     RUSH     from ≥ 5 m: tell 0.6 s ('rush', facing locked at 0.4 s) → 10 m in 0.25 s (half-width 1.0 m, 2 pips,
//              'enemyRush'); stops at solids, ledges and bodies, no stun; recover 0.9 s.
//   PHASE 2 (66–33 %) + FIRE: he levitates (≤ 2.0 m, under the ceiling), charges 1.0 s ('fire'), casts three fire bolts
//              (real projectiles through the kit's factory, view kind 'fireBolt', hit 'enemyFire', 1 pip; dodgeable,
//              cuttable) at the player's perceived position and lead; each leaves burning ground (2.2 m, 4 s; never
//              > 30 % of the floor, never on water, never cutting the last unburnt path between the two of them).
//              Three shuriken hits during one levitation, a drop attack or the player's Fire burst BREAK it: he falls,
//              stunned 1.5 s. Cooldown 6 s; a completed cast lands into a 1.0 s recovery.
//   PHASE 3 (33–0 %) + SHADOW STEP: after every third combo, or when the player is out of sight > 1.5 s or on a perch he
//              cannot reach: vanish 0.3 s → a portal behind / beside the player (blink rules of src/mechanics/ronin) →
//              tell 0.45 s ('leap') → one cut (2 pips) → EXPOSED 0.7 s (× 1.25, no counter). Cooldown 4 s. Rush →
//              chain and fire → step chain into each other.
//   ANTI-AIR   a diving player (feet > 1.2 m above him, ≤ 3 m away, falling): tell 0.4 s ('slash') → a rising cut, 1 pip.
//   PHASES     `bossPhase` at 66 % and 33 %, each with a 1.2 s ROAR (invulnerable; pushes a near player back ≈ 3 m, no
//              damage). Poise 120 (heavy hits only: finishers, spins, drops, bursts) → stagger 1.8 s, damage × 1.5.
//   ABILITIES  the player's BERSERK: he gives ground, circles and casts instead of feeding hits into invincibility.
//              FIRE: its burst pushes him and breaks a levitation; he sidesteps a visible bolt when free (≤ 1 per 4 s).
//              PHASE: a phased player is LOST, not gone — one rush at the last known position, then he holds the hall's
//              centre, turning; the shadow strike that ends it lands × 1.5 but never staggers him.
import type { Actor, AnimState, CharacterView, EnemySpawn, Fort, GameEvents, HitInfo, Level, ProjectileLike, SimContext } from '../../../core/contract';
import { BOSS_NAMES } from '../../../core/contract';
import type { Box3, Vec3 } from '../../../core/math';
import { angleDiff, clamp, distXZ, forwardFromYaw, Rng, wrapAngle } from '../../../core/math';
import { bodyBox, type Body } from '../../../core/physics';
import { hazardAt, Steering } from '../../enemies';
import { isAmbushHit } from '../../heavy/ambush';
import { blinkSpotOk, findPortal, gateSideOf, handoffGapFor, handoffPoint, safePointNear, type Blinker } from '../../ronin/blink';
import { deliverHit, Health, makeHit, NO_HIT, poiseOf, type HitResultEx } from '../../shared/damage';
import { fortOf, throwShuriken, type AlertReason, type BossActor, type EnemyDeps, type ShurikenSpec } from '../../shared/enemy';
import { fireField } from '../../shared/fire';
import { facingWedge, HitOnce, hostileTo, swipePlaneNormal, targetsInCapsule, targetsInSphere, targetsInWedge, type Wedge } from '../../shared/hitbox';
import { applyGravity, placeOnGround } from '../../shared/kinematics';
import { canSee, stealthOf } from '../../shared/perception';
import { applySeparation, passesThroughBodies } from '../../shared/separation';
import { yawToward } from '../../shared/targeting';
import { ABILITY, AMBUSH, COMBAT, MOVE, NINJA, SHOGUN_MASTER as M } from '../../shared/tuning';

export const MR = M.radius;
export const MH = M.height;
const CHEST = MH * 0.62;

/** Master timings not in the shared table (propose to the lead after measuring). */
export const MASTER_AI = {
  vision: { range: 30, halfAngleDeg: 85, upDeg: 60, downDeg: 60, eyeHeight: MH - 0.15 },
  feel: 3.0, // m: he feels a player this close even out of sight
  chainRange: 3.0, // m: starts the chain at or inside this (the cut reaches 2.6 from his chest + a step)
  circleRange: [2.4, 3.4] as readonly number[],
  circleSpeed: 3.2,
  cutStep: 0.6, // m he steps with each cut
  cutStepTime: 0.12,
  cutKnockback: 5,
  reaimDeg: 60, // max re-aim between cuts
  windupTurnRate: 4.0, // rad/s while a tell tracks the player
  turnRate: 9.0,
  windupCloseTo: 1.9, // m: during the chain's tell he closes in to this…
  windupCloseSpeed: M.runSpeed, // …at his full run (a backing player is caught; a roll still beats it)
  attackGap: 0.25, // s between a recovery's end and the next attack
  rushCooldown: 2.5,
  rushRecoverChained: 0.3, // phase 3: a rush that lands near the player flows into the chain
  sidestepDist: 2.2,
  boltDodgeCooldown: 4,
  boltSpeed: 17,
  boltRadius: 0.3,
  boltSpacing: 0.12, // s between the three bolts
  boltLead: 0.45, // s of the player's velocity added to the 2nd and 3rd bolts' aim
  boltSpread: 1.6, // m lateral offset of the 3rd bolt
  riseTime: 0.3,
  descendTime: 0.3,
  fireCoverageCap: 0.3,
  fireChanceClose: 0.35, // phase 2+: share of attack decisions that are a cast when fire is ready
  stunDamageMul: 1.5,
  antiAir: { telegraph: 0.4, radius: 1.8, lift: 2.6, damage: 1, recover: 0.6, minAbove: 1.2, maxDist: 3.0 },
  stepRadii: [1.7, 2.0, 2.3] as readonly number[],
  stepBands: [-1.0, -2.6] as readonly number[],
  stepVanish: 0.3,
  lostSightTime: 1.5,
  roarTime: 1.2,
  roarPush: 9, // m/s ≈ 3 m of push-back on the player's hurt deceleration
  roarRadius: 4.5,
  leashTime: 6,
  giveGround: 7, // m he keeps from a berserk player
  minHitSpacing: 0.25, // s: no two damaging hits on the player closer than this (any source)
  shadowStrikeWindow: 0.35, // s after the player stops being phased during which a hit is "the shadow strike"
} as const;

type State =
  | 'dormant'
  | 'idle'
  | 'chainWindup'
  | 'chain'
  | 'counterStep'
  | 'counterWindup'
  | 'counterCut'
  | 'rushWindup'
  | 'rush'
  | 'levitate'
  | 'cast'
  | 'descend'
  | 'fall'
  | 'stun'
  | 'stepVanish'
  | 'stepTell'
  | 'antiAirWindup'
  | 'recover'
  | 'stagger'
  | 'roar'
  | 'dodge'
  | 'return'
  | 'waiting'
  | 'limbo' // a step that went bad: bodyless and untouchable, ≤ 1 s looking for a free point (shared blink rules)
  | 'dead';
export type MasterAttack = 'chain' | 'rush' | 'fire' | 'step' | 'antiAir' | 'counter';

export interface MasterDebug {
  state: State;
  stateT: number;
  phase: 1 | 2 | 3;
  poise: number;
  attack: MasterAttack | null;
  exposed: boolean;
  counterHits: number;
  counterArmed: boolean;
  berserkAnswer: boolean;
  lostPlayer: boolean;
  fireCoverage: number;
  firePatches: number;
  levitation: number;
  breakShurikens: number;
  portal: Vec3 | null;
  stepCandidates: { ground: number; spot: number; line: number };
  combos: number;
  cooldowns: { fire: number; rush: number; step: number };
  rushLine: { a: Vec3; b: Vec3 } | null;
  chainCut: number;
}

export class ShogunMaster implements BossActor {
  readonly id: number;
  readonly kind = 'shogun' as const;
  readonly faction = 'enemy' as const;
  readonly groupId: number;
  readonly major = true;
  readonly bodyWeight = M.bodyWeight;
  readonly health = new Health(M.hp);
  pos: Vec3;
  vel: Vec3 = { x: 0, y: 0, z: 0 };
  yaw: number;
  poise: number = M.poise;

  private readonly rng: Rng;
  private readonly steer: Steering;
  private readonly post: Vec3;
  private readonly postYaw: number;
  private readonly fort: Fort | null;
  private gateClosed = false;
  private unlisten: (() => void)[] = [];
  private listening = false;

  private placed = false;
  private grounded = false;
  private wantYaw: number;
  private wish = { x: 0, z: 0 };
  private state: State = 'dormant';
  private stateT = 0;
  private engaged = false;
  private phase: 1 | 2 | 3 = 1;
  private roarsDue = 0;
  private presence = 1;
  private exposedT = 0;
  private ambushUsed = false;
  private defeatedSent = false;
  private deadTime = 0;
  private anim: AnimState = 'idle';
  private animTime = 0;

  // perception
  private seen = false;
  private lastKnown: Vec3 | null = null;
  private notSeenT = 0;
  private leashOut = 0;
  private lost = false;
  private lostRushDone = false;
  private phasedUntil = -Infinity; // a hit before this is the shadow strike (no poise)
  private berserk = false;
  private lastPlayerDamage = -Infinity;

  // attacks
  private attack: MasterAttack | null = null;
  private cooldown = 0.8;
  private rushCd = 0;
  private fireCd = 0;
  private stepCd = 0;
  private combos = 0;
  private stepDue = false;
  private hitOnce = new HitOnce();
  private recoverFor = 0;
  private cutIndex = 0;
  private cutYaw = 0;
  private cutAt = 0; // stateT of the next cut in the chain
  private stepping = 0; // s of cut-step left
  private counterHits: number[] = [];
  private counterTo: Vec3 | null = null;
  private counterFrom: Vec3 | null = null;
  private rushYaw: number | null = null;
  private rushFrom: Vec3 | null = null;
  private rushLeft = 0;
  private rushStopped = false;
  private rushTravelled = 0;
  private rushChains = false;
  private floorY = 0;
  private lift = 0;
  private boltsLeft = 0;
  private boltT = 0;
  private bolts: { p: ProjectileLike; last: Vec3 }[] = [];
  private firePatches: number[] = [];
  private breakShurikens = 0;
  private portal: Vec3 | null = null;
  private vanishFrom: Vec3 | null = null;
  private stepTargetY = -Infinity;
  private stepRejects = { ground: 0, spot: 0, line: 0 };
  private boltDodgeReady = 0;
  private bestD = Infinity;
  private stuckSince = 0;
  private detour: Vec3 | null = null;
  private detourUntil = -Infinity;
  private detourSide = 1;
  private dodgeFrom: Vec3 | null = null;
  private dodgeTo: Vec3 | null = null;
  private lastValid: Vec3 | null = null;
  private limboSince = -Infinity;
  private frame = 0;

  constructor(spawn: EnemySpawn, level: Level, private readonly deps: EnemyDeps) {
    this.id = spawn.id;
    this.groupId = spawn.groupId;
    this.pos = { ...spawn.pos };
    this.post = { ...spawn.pos };
    this.yaw = this.wantYaw = this.postYaw = spawn.yaw;
    this.fort = fortOf(level, spawn);
    this.rng = new Rng((Math.imul(spawn.id, 2246822519) ^ 0x5bd1) >>> 0);
    this.steer = new Steering(this.rng.chance(0.5) ? 1 : -1);
  }

  // ---------------------------------------------------------------- basics
  bounds(): Box3 {
    return bodyBox({ pos: this.pos, radius: MR, height: MH });
  }
  alive(): boolean {
    return this.state !== 'dead';
  }
  /** shared/separation BodyContact: no body from the vanish until the validated hand-off (and while in limbo). */
  get noBodyContact(): boolean {
    return this.alive() && this.bodyless();
  }
  private bodyless(): boolean {
    return this.state === 'stepVanish' || this.state === 'limbo' || (this.state === 'stepTell' && this.presence < 0.5);
  }
  hp(): number {
    return this.health.hp;
  }
  maxHp(): number {
    return this.health.max;
  }
  awareness() {
    return this.engaged || this.state === 'waiting' ? ('alert' as const) : ('unaware' as const);
  }
  canBeAssassinatedBy(_attacker: Actor): boolean {
    return false; // a major: AMBUSH instead
  }
  bossInfo() {
    return { name: BOSS_NAMES.shogun, fortId: this.fort?.id ?? -1, engaged: this.engaged && this.alive(), phase: this.phase, boss: 'shogun' as const };
  }
  currentState(): State {
    return this.state;
  }
  exposed(): boolean {
    return this.alive() && this.exposedT > 0;
  }
  private fortId(): number {
    return this.fort?.id ?? -1;
  }
  private setState(s: State): void {
    this.state = s;
    this.stateT = 0;
  }
  notice(ctx: SimContext, at: Vec3, reason: AlertReason): void {
    if (!this.alive() || this.state === 'limbo') return;
    if (reason === 'hit' || reason === 'boss' || reason === 'group' || reason === 'sight') {
      this.lastKnown = { ...at };
      this.engage(ctx);
    }
  }

  debug(): MasterDebug {
    const fire = this.physicsFire;
    return {
      state: this.state,
      stateT: this.stateT,
      phase: this.phase,
      poise: this.poise,
      attack: this.attack,
      exposed: this.exposed(),
      counterHits: this.counterHits.length,
      counterArmed: this.counterAllowed(),
      berserkAnswer: this.berserk && this.engaged,
      lostPlayer: this.lost,
      fireCoverage: fire && this.lastCtx ? fire.coverage(this.arenaRect(), 'enemy') : 0,
      firePatches: this.firePatches.length,
      levitation: this.lift,
      breakShurikens: this.breakShurikens,
      portal: this.portal ? { ...this.portal } : null,
      stepCandidates: { ...this.stepRejects },
      combos: this.combos,
      cooldowns: { fire: this.fireCd, rush: this.rushCd, step: this.stepCd },
      rushLine: this.state === 'rushWindup' || this.state === 'rush' ? this.rushLineNow() : null,
      chainCut: this.state === 'chain' ? this.cutIndex : -1,
    };
  }
  private physicsFire: ReturnType<typeof fireField> | null = null;
  private lastCtx: SimContext | null = null;

  // ---------------------------------------------------------------- arena
  inArena(p: Vec3): boolean {
    if (this.fort) {
      const c = this.fort.courtyard;
      return p.x >= c.min.x && p.x <= c.max.x && p.z >= c.min.z && p.z <= c.max.z;
    }
    return distXZ(p, this.post) <= M.leash;
  }
  arenaRect(): { x0: number; z0: number; x1: number; z1: number } {
    if (this.fort) {
      const c = this.fort.courtyard;
      return { x0: c.min.x, z0: c.min.z, x1: c.max.x, z1: c.max.z };
    }
    return { x0: this.post.x - M.leash, z0: this.post.z - M.leash, x1: this.post.x + M.leash, z1: this.post.z + M.leash };
  }
  private arenaCentre(): Vec3 {
    const r = this.arenaRect();
    return { x: (r.x0 + r.x1) / 2, y: this.post.y, z: (r.z0 + r.z1) / 2 };
  }
  private blinker(sideRef?: Vec3): Blinker {
    const side = gateSideOf(this.fort, this.gateClosed, sideRef ?? this.pos);
    return {
      self: this,
      pos: this.pos,
      yaw: this.yaw,
      radius: MR,
      height: MH,
      chest: CHEST,
      inArena: (p) => this.inArena(p),
      sameSide: (p) => side === null || gateSideOf(this.fort, this.gateClosed, p) === side,
    };
  }
  spotOk(ctx: SimContext, p: Vec3, ignore?: Actor): boolean {
    return blinkSpotOk(ctx, this.blinker(), p, ignore);
  }
  /** The shared safe return (ronin/blink.ts): a free point near `from` (default: where he last stood physical). */
  private safePoint(ctx: SimContext, from?: Vec3): Vec3 | null {
    const a = from ?? this.lastValid ?? this.post;
    return safePointNear(ctx, this.blinker(a), a, handoffGapFor(ctx, MR));
  }
  /** A step gone bad: cancelled; bodyless (limbo) until a safe point — at most 1 s, then the reset. */
  private enterLimbo(ctx: SimContext): void {
    if (this.portal) ctx.events.emit('teleportCancelled', { actorId: this.id, pos: { ...this.portal }, reason: 'blocked' });
    this.portal = null;
    this.attack = null;
    this.presence = 0;
    this.limboSince = ctx.time;
    this.setState('limbo');
    this.tryLeaveLimbo(ctx);
  }
  private tryLeaveLimbo(ctx: SimContext): void {
    const q = this.safePoint(ctx, this.engaged ? (this.vanishFrom ?? undefined) : this.post);
    if (q) {
      this.pos = q;
      this.vel = { x: 0, y: 0, z: 0 };
      this.presence = 1;
      if (this.engaged) this.endAction(MASTER_AI.attackGap);
      else this.setState('return');
      return;
    }
    if (this.engaged && ctx.time - this.limboSince >= 1.0 - 1e-9) this.disengage(ctx);
  }

  // ---------------------------------------------------------------- engagement
  private engage(ctx: SimContext): void {
    if (this.engaged || !this.alive() || this.state === 'limbo') return;
    this.engaged = true;
    if (this.state === 'dormant' || this.state === 'waiting' || this.state === 'return') this.setState('idle');
    this.cooldown = 0.6;
    this.leashOut = 0;
    ctx.events.emit('bossEngaged', { enemyId: this.id, fortId: this.fortId(), name: BOSS_NAMES.shogun, boss: 'shogun' });
  }

  /** Full reset: HP, phase, poise, his fire, any portal / attack. */
  private disengage(ctx: SimContext): void {
    const midTeleport = this.bodyless();
    this.cancelAttack(ctx);
    this.engaged = false;
    this.health.hp = this.health.max;
    this.phase = 1;
    this.roarsDue = 0;
    this.poise = M.poise;
    this.combos = 0;
    this.stepDue = false;
    this.lost = false;
    this.lostRushDone = false;
    this.quenchFire(ctx);
    // a body only at a validated free point; none → he waits bodyless (disengaged limbo) until one is free
    const body = midTeleport ? this.safePoint(ctx, this.post) ?? this.safePoint(ctx) : { ...this.pos };
    if (body) {
      this.pos = body;
      this.presence = 1;
      this.setState('return');
    } else {
      this.pos = { ...this.post };
      this.presence = 0;
      this.limboSince = ctx.time;
      this.setState('limbo');
    }
    ctx.events.emit('bossDisengaged', { enemyId: this.id, fortId: this.fortId() });
  }
  private quenchFire(ctx: SimContext): void {
    const fire = fireField(ctx.physics);
    for (const id of this.firePatches) fire.quench(ctx, id);
    this.firePatches = [];
  }

  // ---------------------------------------------------------------- hits
  /** Invulnerable now (the roar, the sidestep's i-frames, not physically present)? */
  private untouchable(): boolean {
    // no body, no hit: from the first fade frame of the step (and in limbo) until the validated hand-off
    return this.state === 'roar' || this.state === 'counterStep' || this.state === 'dodge' || this.bodyless() || this.presence < 0.5;
  }
  private counterAllowed(): boolean {
    if (!this.engaged || this.phaseLocked()) return false;
    return this.state === 'idle' || this.state === 'chainWindup' || this.state === 'rushWindup' || this.state === 'antiAirWindup';
  }
  /** States in which nothing reacts (stagger / stun / roar / recovery / exposed). */
  private phaseLocked(): boolean {
    return this.state === 'stagger' || this.state === 'stun' || this.state === 'roar' || this.state === 'recover' || this.exposed();
  }

  receiveHit(hit: HitInfo, ctx: SimContext): HitResultEx {
    if (!this.alive()) return NO_HIT;
    if (this.untouchable()) return { applied: false, damage: 0, killed: false };
    const levitating = this.state === 'levitate' || this.state === 'cast';
    const ambush = this.state === 'dormant' && !this.ambushUsed && isAmbushHit(ctx, this, hit);
    if (ambush) this.ambushUsed = true;
    // a major is never assassinated: such a hit is a sword finisher
    const asFinisher = hit.kind === 'assassination';
    const raw = asFinisher ? COMBAT.swipes[2].damage : hit.damage;
    const heavyish = asFinisher || hit.heavy || hit.kind === 'drop' || hit.kind === 'spin' || (hit.kind === 'fire' && poiseOf(hit) > 0);
    const open = this.state === 'stagger' || this.state === 'stun' ? (this.state === 'stun' ? MASTER_AI.stunDamageMul : M.staggerTime > 0 ? 1.5 : 1) : 1;
    const mul = (this.exposed() ? 1.25 : 1) * (ambush ? AMBUSH.damageMul : 1) * M.damageTakenMul * open;
    const r = this.health.damage(raw * mul);
    if (!this.engaged) {
      this.lastKnown = ctx.actors.find((a) => a.id === hit.attackerId)?.pos ?? hit.pos;
      this.engage(ctx);
    }
    // the player's Fire burst pushes him (his own resistance: half)
    if (hit.kind === 'fire') {
      this.vel.x += hit.knockback.x * 0.5;
      this.vel.z += hit.knockback.z * 0.5;
    }
    if (r.killed) {
      this.die(ctx);
      return { applied: true, damage: r.damage, killed: true };
    }
    this.updatePhase(ctx);
    // a levitation breaks on three shuriken hits, a drop attack or the player's Fire burst
    if (levitating) {
      if (hit.kind === 'shuriken') this.breakShurikens++;
      if (this.breakShurikens >= M.fire.breakShurikens || hit.kind === 'drop' || (hit.kind === 'fire' && poiseOf(hit) > 0)) {
        this.breakCast(ctx);
        return { applied: true, damage: r.damage, killed: false, staggered: true };
      }
    }
    // the shadow strike (the hit that ends the player's phase) lands but never staggers him
    const shadowStrike = ctx.time <= this.phasedUntil;
    let staggered = false;
    if (heavyish && !shadowStrike && this.state !== 'stagger' && this.state !== 'stun') {
      this.poise -= (asFinisher ? COMBAT.swipes[2].poise : poiseOf(hit)) * (ambush ? AMBUSH.bossPoiseMul : 1);
      if (this.poise <= 0) {
        this.poise = 0;
        this.cancelAttack(ctx);
        this.setState('stagger');
        staggered = true;
      }
    }
    // COUNTER: two light sword hits within the window → sidestep + cut
    const light = hit.kind === 'swipe' && !hit.heavy;
    if (light && !staggered) {
      this.counterHits = this.counterHits.filter((t) => ctx.time - t <= M.counter.within + 1e-9);
      this.counterHits.push(ctx.time);
      if (this.counterHits.length >= M.counter.lightHits && this.counterAllowed()) {
        this.counterHits = [];
        this.startCounter(ctx);
      }
    }
    return { applied: true, damage: r.damage, killed: false, staggered };
  }

  private die(ctx: SimContext): void {
    this.cancelAttack(ctx);
    this.presence = 1;
    this.exposedT = 0;
    this.quenchFire(ctx);
    this.setState('dead');
    this.vel = { x: 0, y: this.vel.y, z: 0 };
    if (!this.defeatedSent) {
      this.defeatedSent = true;
      ctx.events.emit('bossDefeated', { enemyId: this.id, fortId: this.fortId(), boss: 'shogun' });
    }
    for (const u of this.unlisten) u();
    this.unlisten = [];
  }

  private updatePhase(ctx: SimContext): void {
    const f = this.health.hp / this.health.max;
    while ((this.phase === 1 && f <= M.phases[0]) || (this.phase === 2 && f <= M.phases[1])) {
      this.phase = (this.phase + 1) as 2 | 3;
      this.roarsDue++;
      emitBossPhase(ctx, { enemyId: this.id, fortId: this.fortId(), phase: this.phase, boss: 'shogun' });
    }
  }

  // ---------------------------------------------------------------- per step
  update(ctx: SimContext): void {
    const dt = ctx.dt;
    this.lastCtx = ctx;
    if (!this.placed) {
      this.placed = true;
      placeOnGround(ctx.physics, this.pos, MR);
    }
    if (!this.listening && this.alive()) {
      this.listening = true;
      this.unlisten.push(ctx.events.on('playerDamaged', (e) => e.amount > 0 && (this.lastPlayerDamage = ctx.time)));
      this.unlisten.push(ctx.events.on('throw', (e) => e.kind === 'fireBolt' && e.ownerId === ctx.player?.id && this.onPlayerBolt(ctx, e.pos, e.vel)));
      if (this.fort) {
        const fortId = this.fort.id;
        this.unlisten.push(ctx.events.on('gate', (e) => e.fortId === fortId && (this.gateClosed = e.closed)));
      }
    }
    const fire = (this.physicsFire = fireField(ctx.physics));
    fire.update(ctx);
    this.health.tick(dt);
    this.steer.clearOutputs();
    this.steer.tick(dt);
    this.wish = { x: 0, z: 0 };
    this.stateT += dt;
    this.trackBolts(ctx);
    if (this.state === 'dead') {
      this.deadTime += dt;
      this.integrate(ctx);
      this.updateAnim(dt);
      return;
    }
    this.exposedT = Math.max(0, this.exposedT - dt);
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.rushCd = Math.max(0, this.rushCd - dt);
    this.fireCd = Math.max(0, this.fireCd - dt);
    this.stepCd = Math.max(0, this.stepCd - dt);
    this.frame++;
    if (this.frame % 6 === 0 && this.presence >= 1 && this.grounded && (this.state === 'idle' || this.state === 'recover' || this.state === 'return' || this.state === 'waiting') && this.spotOk(ctx, this.pos, ctx.player ?? undefined)) this.lastValid = { ...this.pos };
    this.perceive(ctx);
    // the encounter's end is decided BEFORE any state runs: the player dead or gone, or outside the hall too long
    // (paused while he is phased: lost, not gone)
    if (this.engaged) {
      const p = ctx.player;
      if (!p || !p.alive()) this.disengage(ctx);
      else if (!this.lost) {
        this.leashOut = this.inArena(p.pos) ? 0 : this.leashOut + dt;
        if (this.leashOut >= MASTER_AI.leashTime) this.disengage(ctx);
      }
    }
    this.run(ctx);
    this.integrate(ctx);
    this.updateAnim(dt);
  }

  private perceive(ctx: SimContext): void {
    const p = ctx.player;
    this.seen = false;
    this.berserk = false;
    if (!p || !p.alive()) return;
    this.berserk = p.view().berserk === true;
    const st = stealthOf(p);
    const wasLost = this.lost;
    this.lost = this.engaged && !!st.phased;
    if (this.lost) this.phasedUntil = ctx.time + MASTER_AI.shadowStrikeWindow;
    if (wasLost && !this.lost) this.lostRushDone = false;
    if (st.untargetable || st.phased) return;
    if (this.state === 'limbo') return; // no body: nothing engages him
    const s = canSee(ctx, this, p, MASTER_AI.vision);
    // engaged — or walking home / waiting at his post (no longer dormant) — he feels a player right next to him
    const feels = (this.engaged || this.state === 'return' || this.state === 'waiting') && distXZ(p.pos, this.pos) < MASTER_AI.feel;
    if (s.seen || feels) {
      this.seen = true;
      this.lastKnown = { ...p.pos };
      if (!this.engaged && this.inArena(p.pos) && this.state !== 'return') this.engage(ctx);
      else if (!this.engaged && this.inArena(p.pos)) this.engage(ctx);
    }
    this.notSeenT = this.seen ? 0 : this.notSeenT + ctx.dt;
  }

  private target(ctx: SimContext): Actor | null {
    const p = ctx.player;
    return p && p.alive() && !this.lost ? p : null;
  }

  private run(ctx: SimContext): void {
    const p = ctx.player;
    const t = this.stateT;
    switch (this.state) {
      case 'dormant':
        this.wantYaw = this.postYaw;
        return;
      case 'waiting':
        if (this.lastKnown) this.wantYaw = yawToward(this.pos, this.lastKnown);
        return;
      case 'return':
        if (this.moveTo(ctx, this.post, M.runSpeed * 0.6, 0.4) !== 'moving') {
          this.wantYaw = this.postYaw;
          this.setState('waiting');
        }
        return;
      case 'roar':
        if (t >= MASTER_AI.roarTime - 1e-9) this.endAction(MASTER_AI.attackGap);
        return;
      case 'stagger':
        if (t >= M.staggerTime - 1e-9) {
          this.poise = M.poise;
          this.endAction(MASTER_AI.attackGap);
        }
        return;
      case 'stun':
        if (t >= M.fire.breakStun - 1e-9) this.endAction(MASTER_AI.attackGap);
        return;
      case 'recover':
        if (t >= this.recoverFor - 1e-9) {
          if (this.rushChains && this.target(ctx) && distXZ(this.pos, this.target(ctx)!.pos) <= MASTER_AI.chainRange + 0.4) {
            this.rushChains = false;
            this.startChain(ctx);
            return;
          }
          this.rushChains = false;
          this.endAction(MASTER_AI.attackGap);
        }
        return;
      case 'dodge': {
        const k = clamp(t / M.counter.sidestep, 0, 1);
        this.glide(this.dodgeFrom!, this.dodgeTo!, k);
        if (k >= 1) this.endAction(0.2);
        return;
      }
      case 'chainWindup': {
        const tgt = this.target(ctx);
        if (tgt) {
          this.trackYaw(tgt.pos);
          // a master is not walked out of: he closes in during the tell (a roll still beats it; backing away does not)
          const d = distXZ(this.pos, tgt.pos);
          if (d > MASTER_AI.windupCloseTo) {
            const k = MASTER_AI.windupCloseSpeed / d;
            this.wish = { x: (tgt.pos.x - this.pos.x) * k, z: (tgt.pos.z - this.pos.z) * k };
          }
        }
        if (t >= M.chain.telegraph - 1e-9) {
          this.setState('chain');
          this.cutIndex = 0;
          this.cutAt = 0;
          this.cutYaw = this.yaw;
          this.cut(ctx);
        }
        return;
      }
      case 'chain': {
        if (this.cutIndex < 2) {
          const next = this.cutAt + M.chain.gaps[this.cutIndex];
          const tgt = this.target(ctx);
          if (tgt) {
            // re-aim between cuts by at most reaimDeg from the last cut's heading
            const want = yawToward(this.pos, tgt.pos);
            const lim = (MASTER_AI.reaimDeg * Math.PI) / 180;
            this.wantYaw = wrapAngle(this.cutYaw + clamp(angleDiff(this.cutYaw, want), -lim, lim));
          }
          if (t >= next - 1e-9) {
            this.cutIndex++;
            this.cutAt = next;
            this.cut(ctx);
          }
        } else if (t >= this.cutAt + 0.12) {
          this.combos++;
          if (this.phase === 3 && this.combos % M.step.everyNthCombo === 0) this.stepDue = true;
          this.startRecover(M.chain.recover);
        }
        return;
      }
      case 'counterStep': {
        const k = clamp(t / M.counter.sidestep, 0, 1);
        this.glide(this.counterFrom!, this.counterTo!, k);
        const tgt = this.target(ctx);
        if (tgt) this.wantYaw = yawToward(this.pos, tgt.pos);
        if (k >= 1) {
          this.setState('counterWindup');
          ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: 'slash', duration: M.counter.telegraph });
        }
        return;
      }
      case 'counterWindup': {
        const tgt = this.target(ctx);
        if (tgt) this.trackYaw(tgt.pos);
        if (t >= M.counter.telegraph - 1e-9) {
          this.setState('counterCut');
          this.strikeWedge(ctx, this.yaw, M.chain.range, M.chain.arcDeg, M.counter.damage, 0);
          this.startRecover(M.counter.recover);
        }
        return;
      }
      case 'rushWindup': {
        const tgt = this.target(ctx);
        if (t < 0.4 && tgt) this.trackYaw(tgt.pos);
        else if (this.rushYaw === null) this.rushYaw = this.yaw;
        if (t >= M.rush.telegraph - 1e-9) {
          this.rushYaw ??= this.yaw;
          this.yaw = this.rushYaw;
          this.rushFrom = { ...this.pos };
          this.rushLeft = M.rush.time;
          this.rushTravelled = 0;
          this.rushStopped = false;
          this.hitOnce = new HitOnce();
          this.setState('rush');
        }
        return;
      }
      case 'rush':
        if (this.rushLeft <= 1e-9 || this.rushStopped) {
          this.rushChains = this.phase === 3;
          this.startRecover(this.rushChains ? MASTER_AI.rushRecoverChained : M.rush.recover);
        }
        return;
      case 'levitate': {
        const tgt = this.target(ctx);
        if (tgt) this.trackYaw(tgt.pos);
        else if (this.lastKnown) this.trackYaw(this.lastKnown);
        this.pos.y = this.floorY + this.lift * clamp(t / MASTER_AI.riseTime, 0, 1);
        if (t >= M.fire.charge - 1e-9) {
          this.setState('cast');
          this.boltsLeft = M.fire.bolts;
          this.boltT = 0;
        }
        return;
      }
      case 'cast': {
        this.pos.y = this.floorY + this.lift;
        this.boltT -= ctx.dt;
        if (this.boltsLeft > 0 && this.boltT <= 1e-9) {
          this.castBolt(ctx, M.fire.bolts - this.boltsLeft);
          this.boltsLeft--;
          this.boltT = MASTER_AI.boltSpacing;
        }
        if (this.boltsLeft === 0 && this.boltT <= 1e-9) this.setState('descend');
        return;
      }
      case 'descend': {
        this.pos.y = this.floorY + this.lift * (1 - clamp(t / MASTER_AI.descendTime, 0, 1));
        if (t >= MASTER_AI.descendTime - 1e-9) {
          this.pos.y = this.floorY;
          this.lift = 0;
          this.fireCd = M.fire.cooldown;
          // phase 3: fire → step
          if (this.phase === 3) this.stepDue = true;
          this.startRecover(this.phase === 3 ? 0.3 : 1.0);
        }
        return;
      }
      case 'fall':
        if (this.grounded) {
          this.lift = 0;
          this.setState('stun');
        }
        return;
      case 'limbo':
        this.presence = 0;
        this.tryLeaveLimbo(ctx);
        return;
      case 'stepVanish':
        this.presence = clamp(1 - t / MASTER_AI.stepVanish, 0, 1);
        if (t >= MASTER_AI.stepVanish - 1e-9) this.openPortal(ctx);
        return;
      case 'stepTell': {
        const next = clamp(t / M.step.tell, 0, 1);
        // the PHYSICAL hand-off (presence reaching 0.5): valid, and never inside the player's body
        if (this.presence < 0.5 && next >= 0.5) {
          const at = handoffPoint(ctx, this.blinker(this.vanishFrom ?? this.pos), this.pos, handoffGapFor(ctx, MR));
          if (!at) {
            this.enterLimbo(ctx);
            return;
          }
          this.pos = at;
        }
        this.presence = next;
        const tgt = this.target(ctx);
        if (tgt) this.wantYaw = yawToward(this.pos, tgt.pos);
        if (t >= M.step.tell - 1e-9) {
          this.presence = 1;
          const top = Math.max(this.pos.y + MH, this.stepTargetY + 1.2);
          this.strikeWedge(ctx, this.yaw, M.chain.range, 120, 2, 0, top);
          this.exposedT = M.step.exposed;
          this.startRecover(M.step.exposed);
        }
        return;
      }
      case 'antiAirWindup': {
        const tgt = this.target(ctx);
        if (tgt) this.trackYaw(tgt.pos);
        if (t >= MASTER_AI.antiAir.telegraph - 1e-9) {
          const aa = MASTER_AI.antiAir;
          const c = { x: this.pos.x, y: this.pos.y + aa.lift, z: this.pos.z };
          ctx.events.emit('swipe', { ownerId: this.id, pos: c, dir: forwardFromYaw(this.yaw), planeNormal: swipePlaneNormal(forwardFromYaw(this.yaw), 90), radius: aa.radius, arc: Math.PI, comboIndex: 0, air: false });
          this.hitOnce = new HitOnce();
          for (const a of targetsInSphere(ctx, c, aa.radius, hostileTo(this.faction), { origin: { x: this.pos.x, y: this.pos.y + CHEST, z: this.pos.z }, feetMin: this.pos.y + 1.0 })) this.deal(ctx, a, aa.damage, 'enemySlash', 6);
          this.startRecover(aa.recover);
        }
        return;
      }
      case 'idle':
        this.idle(ctx);
        return;
      case 'counterCut':
      case 'dead':
        return;
    }
    void p;
  }

  private endAction(gap: number): void {
    this.attack = null;
    this.cooldown = Math.max(this.cooldown, gap);
    this.setState('idle');
  }
  private startRecover(t: number): void {
    this.recoverFor = t;
    this.setState('recover');
  }
  private trackYaw(at: Vec3): void {
    this.wantYaw = yawToward(this.pos, at);
  }
  private glide(from: Vec3, to: Vec3, k: number): void {
    const e = k * (2 - k); // ease out
    this.pos.x = from.x + (to.x - from.x) * e;
    this.pos.z = from.z + (to.z - from.z) * e;
    this.vel.x = 0;
    this.vel.z = 0;
  }

  // ---------------------------------------------------------------- deciding
  private idle(ctx: SimContext): void {
    const dt = ctx.dt;
    const p = ctx.player;
    if (!this.engaged) {
      this.setState('waiting');
      return;
    }
    if (!p || !p.alive()) return; // (the reset ran before dispatch)
    if (this.roarsDue > 0) {
      this.startRoar(ctx);
      return;
    }
    // LOST (phased): one rush at the last known position, then hold the centre, turning
    if (this.lost) {
      if (!this.lostRushDone && this.lastKnown && this.cooldown <= 0) {
        this.lostRushDone = true;
        if (distXZ(this.pos, this.lastKnown) >= 2 && this.rushReaches(ctx, this.lastKnown, true)) {
          this.startRush(ctx, this.lastKnown);
          return;
        }
      }
      const c = this.arenaCentre();
      if (distXZ(this.pos, c) > 0.8) this.moveTo(ctx, c, M.runSpeed * 0.5, 0.6);
      else this.wantYaw = this.yaw + 1.2 * dt;
      return;
    }
    const tp = p.pos;
    const d = distXZ(this.pos, tp);
    this.wantYaw = yawToward(this.pos, tp);
    // BERSERK: he gives ground and circles; from phase 2 he casts — he feeds no hits into invincibility
    if (this.berserk) {
      if (d < MASTER_AI.giveGround) this.moveAway(ctx, tp, M.runSpeed * 0.55);
      else this.circle(ctx, tp);
      if (this.phase >= 2 && this.fireCd <= 0 && this.cooldown <= 0 && this.grounded && this.seen) this.startFire(ctx);
      return;
    }
    // anti-air: a player diving at him
    const above = tp.y - this.pos.y;
    const falling = (p as unknown as { vel?: Vec3 }).vel ? (p as unknown as { vel: Vec3 }).vel.y < -0.5 : false;
    if (above > MASTER_AI.antiAir.minAbove && d <= MASTER_AI.antiAir.maxDist && falling && this.cooldown <= 0.2) {
      this.startAntiAir(ctx);
      return;
    }
    // unreachable on a perch / out of sight too long
    const perched = above > 2.0 && d < 7;
    if (this.cooldown <= 0 && this.grounded && (this.notSeenT > MASTER_AI.lostSightTime || (perched && this.phase === 3))) {
      if (this.phase === 3 && this.stepCd <= 0 && this.startStep(ctx, this.lastKnown ?? tp)) return;
      if (this.notSeenT > MASTER_AI.lostSightTime && this.lastKnown && this.rushCd <= 0 && this.rushReaches(ctx, this.lastKnown, true)) {
        this.startRush(ctx, this.lastKnown);
        return;
      }
    }
    // movement: run in, circle at sword range — and when his attack is ready, step in to cut (he takes the initiative)
    const ready = this.cooldown <= 0 && this.grounded && this.seen;
    if (ready && d > MASTER_AI.chainRange - 0.2 && d < M.rush.minRange) this.moveTo(ctx, tp, M.runSpeed, MASTER_AI.chainRange - 0.4);
    else if (d > MASTER_AI.circleRange[1] + 0.4) this.moveTo(ctx, tp, M.runSpeed, MASTER_AI.circleRange[1]);
    else if (d < MASTER_AI.circleRange[0]) this.moveAway(ctx, tp, MASTER_AI.circleSpeed);
    else this.circle(ctx, tp);
    this.wantYaw = yawToward(this.pos, tp);
    if (this.cooldown > 0 || !this.grounded || !this.seen) return;
    // choose
    if (this.phase === 3 && this.stepDue && this.stepCd <= 0 && this.startStep(ctx, tp)) return;
    // from phase 2 he also casts from close in (the levitation takes him out of sword reach): fire is a real choice
    if (this.phase >= 2 && this.fireCd <= 0 && this.rng.chance(MASTER_AI.fireChanceClose)) {
      this.startFire(ctx);
      if (this.state === 'levitate') return;
    }
    if (d >= M.rush.minRange) {
      if (this.phase >= 2 && this.fireCd <= 0 && this.rng.chance(0.5)) {
        this.startFire(ctx);
        return;
      }
      if (this.rushCd <= 0 && this.rushReaches(ctx, tp, false)) {
        this.startRush(ctx, tp);
        return;
      }
      return;
    }
    if (d <= MASTER_AI.chainRange) {
      this.startChain(ctx);
      return;
    }
    if (this.phase >= 2 && this.fireCd <= 0 && this.rng.chance(0.02)) this.startFire(ctx);
  }

  private moveAway(ctx: SimContext, from: Vec3, speed: number): void {
    const d = distXZ(this.pos, from) || 1;
    const goal = { x: this.pos.x + ((this.pos.x - from.x) / d) * 2, y: this.pos.y, z: this.pos.z + ((this.pos.z - from.z) / d) * 2 };
    if (this.inArena(goal)) this.moveTo(ctx, goal, speed, 0.3);
    else this.circle(ctx, from);
  }
  private circleSide = 1;
  private circleFlipAt = 0;
  private circle(ctx: SimContext, around: Vec3): void {
    if (ctx.time >= this.circleFlipAt) {
      this.circleFlipAt = ctx.time + this.rng.range(1.5, 3.0);
      if (this.rng.chance(0.4)) this.circleSide = -this.circleSide;
    }
    const a = yawToward(around, this.pos) + this.circleSide * 0.5;
    const r = clamp(distXZ(this.pos, around), MASTER_AI.circleRange[0], MASTER_AI.giveGround);
    const goal = { x: around.x + Math.sin(a) * r, y: this.pos.y, z: around.z + Math.cos(a) * r };
    if (!this.inArena(goal) || this.moveTo(ctx, goal, MASTER_AI.circleSpeed, 0.2) === 'blocked') this.circleSide = -this.circleSide;
  }

  // ---------------------------------------------------------------- the chain
  private startChain(ctx: SimContext): void {
    this.attack = 'chain';
    this.hitOnce = new HitOnce();
    this.setState('chainWindup');
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: 'slash', duration: M.chain.telegraph });
  }
  /** One cut of the chain: a step, the wedge; then the NEXT cut's telegraph with its real lead time. */
  private cut(ctx: SimContext): void {
    this.cutYaw = this.yaw = this.wantYaw = this.state === 'chain' && this.cutIndex > 0 ? this.wantYaw : this.yaw;
    this.stepping = MASTER_AI.cutStepTime;
    const dmg = this.cutIndex === 2 ? M.chain.lastDamage : M.chain.damage;
    this.strikeWedge(ctx, this.yaw, M.chain.range, M.chain.arcDeg, dmg, this.cutIndex);
    if (this.cutIndex < 2) ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: 'slash', duration: M.chain.gaps[this.cutIndex] });
  }
  private strikeWedge(ctx: SimContext, yaw: number, range: number, arcDeg: number, damage: number, comboIndex: number, top?: number): void {
    const c = { x: this.pos.x, y: this.pos.y + CHEST, z: this.pos.z };
    const w: Wedge = { ...facingWedge(c, yaw, range, arcDeg, 0), yMin: this.pos.y, yMax: top ?? this.pos.y + MH };
    ctx.events.emit('swipe', { ownerId: this.id, pos: { ...w.center }, dir: { ...w.dir }, planeNormal: swipePlaneNormal(w.dir, comboIndex === 1 ? -25 : 20), radius: w.radius, arc: w.arc, comboIndex, air: false });
    const once = new HitOnce();
    for (const a of targetsInWedge(ctx, w, hostileTo(this.faction))) if (once.first(a.id)) this.deal(ctx, a, damage, 'enemySlash', MASTER_AI.cutKnockback);
  }
  /** Deliver a hit, never two damaging hits on the player within minHitSpacing (any source, burn ticks included). */
  private deal(ctx: SimContext, a: Actor, damage: number, kind: HitInfo['kind'], knock: number): void {
    if (a === ctx.player && ctx.time - this.lastPlayerDamage < MASTER_AI.minHitSpacing - 1e-9) return;
    deliverHit(ctx, a, makeHit(this, a, { kind, heavy: true, damage, knockback: knock }));
  }

  // ---------------------------------------------------------------- the counter
  private startCounter(ctx: SimContext): void {
    const p = ctx.player;
    if (!p) return;
    this.cancelAttack(ctx);
    this.attack = 'counter';
    this.hitOnce = new HitOnce();
    // to the player's flank (the side he is already on first), never into geometry
    const ax = this.pos.x - p.pos.x;
    const az = this.pos.z - p.pos.z;
    const l = Math.hypot(ax, az) || 1;
    const side = { x: -az / l, z: ax / l };
    let to: Vec3 | null = null;
    for (const s of [1, -1]) {
      for (const r of [MASTER_AI.sidestepDist, MASTER_AI.sidestepDist * 0.6]) {
        const c = { x: p.pos.x + (ax / l) * 1.6 + side.x * s * r, y: this.pos.y, z: p.pos.z + (az / l) * 1.6 + side.z * s * r };
        if (this.glideOk(ctx, c)) {
          to = c;
          break;
        }
      }
      if (to) break;
    }
    this.counterFrom = { ...this.pos };
    this.counterTo = to ?? { ...this.pos };
    this.setState('counterStep');
  }
  /** A short glide to `c`: standable for his body, clear line at knee and chest height, no hazard / fire, in the hall. */
  private glideOk(ctx: SimContext, c: Vec3): boolean {
    const g = ctx.physics.groundHeight(c.x, c.z, this.pos.y + MOVE.stepHeight + 0.05);
    if (!Number.isFinite(g.y) || Math.abs(g.y - this.pos.y) > MOVE.stepHeight) return false;
    const at = { x: c.x, y: g.y + 0.001, z: c.z };
    if (!this.spotOk(ctx, at, ctx.player ?? undefined)) return false;
    const p = ctx.player;
    if (p && distXZ(at, p.pos) < MR + 0.5) return false;
    for (const h of [0.5, CHEST]) if (!ctx.physics.lineOfSight({ x: this.pos.x, y: this.pos.y + h, z: this.pos.z }, { x: at.x, y: at.y + h, z: at.z })) return false;
    c.y = at.y;
    return true;
  }
  /** He sidesteps a visible bolt of the player's Fire when he is free (at most once per boltDodgeCooldown). */
  private onPlayerBolt(ctx: SimContext, pos: Vec3, vel: Vec3): void {
    if (!this.engaged || this.state !== 'idle' || ctx.time < this.boltDodgeReady) return;
    const v = Math.hypot(vel.x, vel.z);
    if (v < 1e-3) return;
    // is it coming at him? the closest approach of the bolt's line to him
    const rx = this.pos.x - pos.x;
    const rz = this.pos.z - pos.z;
    const along = (rx * vel.x + rz * vel.z) / v;
    if (along <= 0) return;
    const off = Math.abs(rx * vel.z - rz * vel.x) / v;
    if (off > ABILITY.fire.burstRadius) return;
    const side = { x: -vel.z / v, z: vel.x / v };
    for (const s of [Math.sign(rx * side.x + rz * side.z) || 1, -(Math.sign(rx * side.x + rz * side.z) || 1)]) {
      for (const r of [ABILITY.fire.burstRadius + 0.6, 2.5]) {
        const c = { x: this.pos.x + side.x * s * r, y: this.pos.y, z: this.pos.z + side.z * s * r };
        if (this.glideOk(ctx, c)) {
          this.boltDodgeReady = ctx.time + MASTER_AI.boltDodgeCooldown;
          this.dodgeFrom = { ...this.pos };
          this.dodgeTo = c;
          this.setState('dodge');
          return;
        }
      }
    }
  }

  // ---------------------------------------------------------------- the rush
  /** A rush path to `goal`: supported, no hazard, inside the hall, no wall before it has carried him to the target
   *  (`blind`: aimed at a remembered position — the line of sight is not required). */
  private rushReaches(ctx: SimContext, goal: Vec3, blind: boolean): boolean {
    const yaw = yawToward(this.pos, goal);
    const f = forwardFromYaw(yaw);
    const d = distXZ(this.pos, goal);
    if (d > M.rush.distance + M.rush.halfWidth) return false;
    if (!blind && !ctx.physics.lineOfSight({ x: this.pos.x, y: this.pos.y + CHEST, z: this.pos.z }, { x: goal.x, y: goal.y + CHEST, z: goal.z })) return false;
    let at = { ...this.pos };
    for (let s = 0.25; s <= Math.min(d, M.rush.distance) - (blind ? 0 : 0.8) + 1e-9; s += 0.25) {
      const next = { x: this.pos.x + f.x * s, y: at.y, z: this.pos.z + f.z * s };
      if (!this.stepOk(ctx, at, next)) return false;
      if (!ctx.physics.isFree(bodyBox({ pos: { x: next.x, y: at.y + MOVE.stepHeight + 0.02, z: next.z }, radius: MR, height: MH - MOVE.stepHeight - 0.05 }))) return false;
      at = { x: next.x, y: ctx.physics.groundHeight(next.x, next.z, at.y + MOVE.stepHeight + 0.05).y, z: next.z };
    }
    return true;
  }
  private stepOk(ctx: SimContext, from: Vec3, next: Vec3): boolean {
    const g = ctx.physics.groundHeight(next.x, next.z, from.y + MOVE.stepHeight + 0.05);
    if (!Number.isFinite(g.y) || from.y - g.y > Math.max(MOVE.stepHeight, MOVE.snapDown) + 0.05) return false;
    if (hazardAt(ctx.physics, { x: next.x, y: g.y, z: next.z })) return false;
    return this.inArena(next) || !this.inArena(from);
  }
  private startRush(ctx: SimContext, goal: Vec3): void {
    this.attack = 'rush';
    this.rushYaw = null;
    this.rushCd = MASTER_AI.rushCooldown;
    this.wantYaw = yawToward(this.pos, goal);
    this.setState('rushWindup');
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: 'rush', duration: M.rush.telegraph });
  }
  private rushLineNow(): { a: Vec3; b: Vec3 } {
    const yaw = this.rushYaw ?? this.yaw;
    const f = forwardFromYaw(yaw);
    const a = this.state === 'rush' && this.rushFrom ? this.rushFrom : this.pos;
    return { a: { ...a }, b: { x: a.x + f.x * M.rush.distance, y: a.y, z: a.z + f.z * M.rush.distance } };
  }
  private rushStep(ctx: SimContext): void {
    const dt = ctx.dt;
    const h = Math.min(dt, this.rushLeft);
    this.rushLeft -= h;
    if (this.rushLeft <= 1e-9) this.rushLeft = 0;
    const f = forwardFromYaw(this.rushYaw!);
    const speed = M.rush.distance / M.rush.time;
    const want = Math.max(0, Math.min(speed * h, M.rush.distance - this.rushTravelled));
    const start = { ...this.pos };
    const n = Math.max(1, Math.ceil(want / 0.25 - 1e-9));
    const s = want / n;
    const p = ctx.player;
    for (let i = 0; i < n && s > 1e-9; i++) {
      const next = { x: this.pos.x + f.x * s, y: this.pos.y, z: this.pos.z + f.z * s };
      if (!this.stepOk(ctx, this.pos, next)) {
        this.rushStopped = true;
        break;
      }
      // stops at a living body that does not pass through (a dodging player does)
      if (p && p.alive() && !passesThroughBodies(p) && distXZ(next, p.pos) < MR + 0.4 && p.pos.y < this.pos.y + MH && p.pos.y + 1.6 > this.pos.y) {
        this.rushStopped = true;
        break;
      }
      const before = { ...this.pos };
      const body: Body = { pos: this.pos, vel: { x: (f.x * s) / dt, y: 0, z: (f.z * s) / dt }, radius: MR, height: MH };
      const c = ctx.physics.moveAndCollide(body, dt, { wasGrounded: this.grounded, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
      this.grounded = c.grounded;
      const moved = distXZ(before, this.pos);
      this.rushTravelled += moved;
      if (c.walls.length || moved < s * 0.5) {
        this.rushStopped = true; // a pillar or a wall: he stops (no stun — he is no brute)
        break;
      }
    }
    if (this.rushTravelled >= M.rush.distance - 1e-6) this.rushLeft = 0;
    const a = { x: start.x, y: start.y + CHEST, z: start.z };
    const b = { x: this.pos.x + f.x * 0.7, y: this.pos.y + CHEST, z: this.pos.z + f.z * 0.7 };
    for (const t of targetsInCapsule(ctx, a, b, M.rush.halfWidth, hostileTo(this.faction), { origin: { x: this.pos.x, y: this.pos.y + CHEST, z: this.pos.z } })) {
      if (!this.hitOnce.first(t.id)) continue;
      this.deal(ctx, t, M.rush.damage, 'enemyRush', 9);
    }
    this.vel.x = 0;
    this.vel.z = 0;
  }

  // ---------------------------------------------------------------- fire
  private startFire(ctx: SimContext): void {
    // the levitation height: up to fire.levitate, under the ceiling
    let lift = M.fire.levitate;
    while (lift > 0.4 && !ctx.physics.isFree(bodyBox({ pos: { x: this.pos.x, y: this.pos.y + lift, z: this.pos.z }, radius: MR, height: MH }))) lift -= 0.1;
    if (lift <= 0.4) return;
    this.attack = 'fire';
    this.lift = lift;
    this.floorY = this.pos.y;
    this.breakShurikens = 0;
    this.vel = { x: 0, y: 0, z: 0 };
    this.setState('levitate');
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: 'fire', duration: M.fire.charge });
  }
  private breakCast(ctx: SimContext): void {
    void ctx;
    this.attack = null;
    this.boltsLeft = 0;
    this.fireCd = M.fire.cooldown;
    this.vel = { x: this.vel.x, y: 0, z: this.vel.z };
    this.grounded = false;
    this.setState('fall');
  }
  private castBolt(ctx: SimContext, k: number): void {
    const p = ctx.player;
    const aim0 = this.target(ctx)?.pos ?? this.lastKnown;
    if (!aim0) return;
    const from = { x: this.pos.x, y: this.pos.y + CHEST, z: this.pos.z };
    const pv = (p as unknown as { vel?: Vec3 })?.vel ?? { x: 0, y: 0, z: 0 };
    const lead = k === 0 ? 0 : MASTER_AI.boltLead;
    let aim = { x: aim0.x + pv.x * lead, y: aim0.y + 0.4, z: aim0.z + pv.z * lead };
    if (k === 2) {
      const yaw = yawToward(from, aim) + Math.PI / 2;
      const s = this.rng.chance(0.5) ? 1 : -1;
      aim = { x: aim.x + Math.sin(yaw) * MASTER_AI.boltSpread * s, y: aim.y, z: aim.z + Math.cos(yaw) * MASTER_AI.boltSpread * s };
    }
    const dx = aim.x - from.x;
    const dy = aim.y - from.y;
    const dz = aim.z - from.z;
    const l = Math.hypot(dx, dy, dz) || 1;
    const v = MASTER_AI.boltSpeed;
    const spec = {
      kind: 'fireBolt',
      radius: MASTER_AI.boltRadius,
      ownerId: this.id,
      faction: this.faction,
      pos: from,
      vel: { x: (dx / l) * v, y: (dy / l) * v, z: (dz / l) * v },
      damage: 1,
      hitKind: 'enemyFire',
      gravity: 0,
      flatTime: 10,
      life: l / v + 0.6,
    } as unknown as ShurikenSpec;
    const proj = throwShuriken(ctx, this.deps.shuriken, spec);
    this.bolts.push({ p: proj, last: { ...from } });
  }
  /** Each bolt lights the ground where it ends (stuck, hit, or expired). */
  private trackBolts(ctx: SimContext): void {
    if (!this.bolts.length) return;
    const keep: typeof this.bolts = [];
    for (const b of this.bolts) {
      const v = b.p.view();
      const ended = !b.p.alive() || v.stuck;
      if (!ended) {
        b.last = { ...v.pos };
        keep.push(b);
        continue;
      }
      this.ignite(ctx, v.stuck ? v.pos : b.last);
    }
    this.bolts = keep;
  }
  /** Burning ground at `at` — unless it would burn more than the cap, lands on water, or cuts the last unburnt path. */
  private ignite(ctx: SimContext, at: Vec3): void {
    if (!this.alive() || !this.engaged) return;
    const g = ctx.physics.groundHeight(at.x, at.z, at.y + 0.5);
    if (!Number.isFinite(g.y) || at.y - g.y > 2.5) return;
    const c = { x: at.x, y: g.y, z: at.z };
    const fire = fireField(ctx.physics);
    const r = this.arenaRect();
    const area = (r.x1 - r.x0) * (r.z1 - r.z0);
    const patch = Math.PI * M.fire.patchRadius * M.fire.patchRadius;
    if (fire.coverage(r, 'enemy') + patch / area > MASTER_AI.fireCoverageCap) return;
    if (!this.pathSurvives(ctx, c)) return;
    const id = fire.ignite(ctx, { ownerId: this.id, faction: 'enemy', pos: c, radius: M.fire.patchRadius, duration: M.fire.burn, hitKind: 'enemyFire' });
    if (id !== null) this.firePatches.push(id);
    // forget expired patches
    const live = new Set(fire.views().map((v) => (v as { id: number }).id));
    this.firePatches = this.firePatches.filter((x) => live.has(x));
  }
  /**
   * Would a new patch at `c` leave a non-burning walkable path (1 m grid, 4-connected) between the player and him?
   * The player's own cell neighbourhood (the patch he may already stand in) counts as passable.
   */
  pathSurvives(ctx: SimContext, c: Vec3 | null): boolean {
    const p = ctx.player;
    if (!p) return true;
    const r = this.arenaRect();
    const fire = fireField(ctx.physics);
    const nx = Math.max(1, Math.floor(r.x1 - r.x0));
    const nz = Math.max(1, Math.floor(r.z1 - r.z0));
    const cell = (x: number, z: number) => [clamp(Math.floor(x - r.x0), 0, nx - 1), clamp(Math.floor(z - r.z0), 0, nz - 1)] as const;
    const blocked = new Uint8Array(nx * nz);
    const pr = M.fire.patchRadius + 0.4;
    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < nz; j++) {
        const x = r.x0 + i + 0.5;
        const z = r.z0 + j + 0.5;
        const nearPlayer = Math.hypot(x - p.pos.x, z - p.pos.z) <= pr;
        const gy = ctx.physics.groundHeight(x, z, p.pos.y + 1.0).y;
        const pt = { x, y: Number.isFinite(gy) ? gy : p.pos.y, z };
        const solid = !ctx.physics.isFree(bodyBox({ pos: { x, y: pt.y + 0.3, z }, radius: 0.3, height: 1.0 }));
        const burning = !nearPlayer && (fire.burns(ctx, pt, 'player') || (c !== null && Math.hypot(x - c.x, z - c.z) <= M.fire.patchRadius + 0.3));
        blocked[i * nz + j] = solid || burning ? 1 : 0;
      }
    }
    const [si, sj] = cell(p.pos.x, p.pos.z);
    const [ti, tj] = cell(this.pos.x, this.pos.z);
    const seen = new Uint8Array(nx * nz);
    const q: number[] = [si * nz + sj];
    seen[q[0]] = 1;
    while (q.length) {
      const k = q.shift()!;
      const i = Math.floor(k / nz);
      const j = k % nz;
      if (Math.abs(i - ti) + Math.abs(j - tj) <= 1) return true;
      for (const [di, dj] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const a = i + di;
        const b = j + dj;
        if (a < 0 || b < 0 || a >= nx || b >= nz) continue;
        const kk = a * nz + b;
        if (seen[kk] || blocked[kk]) continue;
        seen[kk] = 1;
        q.push(kk);
      }
    }
    return false;
  }

  // ---------------------------------------------------------------- the shadow step
  private startStep(ctx: SimContext, target: Vec3): boolean {
    const portal = findPortal(ctx, this.blinker(), target, true, { radii: MASTER_AI.stepRadii, bands: MASTER_AI.stepBands }, this.stepRejects);
    if (!portal) return false;
    this.attack = 'step';
    this.stepDue = false;
    this.stepCd = M.step.cooldown;
    this.portal = portal;
    this.stepTargetY = target.y;
    this.vanishFrom = { ...this.pos };
    this.setState('stepVanish');
    ctx.events.emit('teleport', { actorId: this.id, phase: 'vanish', from: { ...this.pos }, to: { ...portal }, duration: MASTER_AI.stepVanish });
    return true;
  }
  private openPortal(ctx: SimContext): void {
    const portal = this.portal!;
    if (!blinkSpotOk(ctx, this.blinker(this.vanishFrom ?? this.pos), portal, ctx.player ?? undefined)) {
      this.enterLimbo(ctx);
      return;
    }
    this.pos = { ...portal };
    this.vel = { x: 0, y: 0, z: 0 };
    this.presence = 0;
    const p = ctx.player;
    if (p) this.yaw = this.wantYaw = yawToward(this.pos, p.pos);
    ctx.events.emit('teleport', { actorId: this.id, phase: 'appear', from: { ...this.vanishFrom! }, to: { ...portal }, duration: M.step.tell });
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...portal }, kind: 'leap', duration: M.step.tell });
    this.setState('stepTell');
  }

  // ---------------------------------------------------------------- anti-air, roar
  private startAntiAir(ctx: SimContext): void {
    this.attack = 'antiAir';
    this.setState('antiAirWindup');
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: 'slash', duration: MASTER_AI.antiAir.telegraph });
  }
  private startRoar(ctx: SimContext): void {
    this.roarsDue--;
    this.attack = null;
    this.setState('roar');
    ctx.events.emit('shake', { trauma: 0.6 });
    const p = ctx.player;
    if (p && p.alive() && distXZ(p.pos, this.pos) <= MASTER_AI.roarRadius) {
      const d = distXZ(p.pos, this.pos) || 1;
      const hit = makeHit(this, p, { kind: 'enemySlash', heavy: false, damage: 0, knockback: 0 });
      hit.knockback = { x: ((p.pos.x - this.pos.x) / d) * MASTER_AI.roarPush, y: 2, z: ((p.pos.z - this.pos.z) / d) * MASTER_AI.roarPush };
      deliverHit(ctx, p, hit);
    }
  }

  // ---------------------------------------------------------------- cancel
  private cancelAttack(ctx: SimContext): void {
    if (this.state === 'stepVanish' || (this.state === 'stepTell' && this.presence < 1)) {
      ctx.events.emit('teleportCancelled', { actorId: this.id, pos: { ...(this.portal ?? this.pos) }, reason: 'hit' });
      if (this.state === 'stepVanish' && this.vanishFrom) this.pos = this.safePoint(ctx, this.vanishFrom) ?? { ...this.vanishFrom };
    }
    if (this.state === 'levitate' || this.state === 'cast' || this.state === 'descend') {
      this.pos.y = this.floorY;
      this.lift = 0;
    }
    this.attack = null;
    this.portal = null;
    this.presence = 1;
    this.rushLeft = 0;
    this.boltsLeft = 0;
  }

  // ---------------------------------------------------------------- body
  private moveTo(ctx: SimContext, goal: Vec3, speed: number, arrive: number) {
    // BLOCKED-PROGRESS DETOUR: wanting to close in but no nearer for 0.6 s (a brazier, a pillar corner) → a point 2 m to
    // the side (alternating) for 0.8 s
    const d = distXZ(this.pos, goal);
    if (ctx.time < this.detourUntil && this.detour) goal = this.detour;
    else if (d > arrive + 0.3) {
      if (d < this.bestD - 0.25) {
        this.bestD = d;
        this.stuckSince = ctx.time;
      } else if (ctx.time - this.stuckSince > 0.6) {
        this.detourSide = -this.detourSide;
        const ax = goal.x - this.pos.x;
        const az = goal.z - this.pos.z;
        const l = Math.hypot(ax, az) || 1;
        for (const s of [this.detourSide, -this.detourSide]) {
          const c = { x: this.pos.x + (-az / l) * 2 * s + (ax / l) * 0.6, y: this.pos.y, z: this.pos.z + (ax / l) * 2 * s + (az / l) * 0.6 };
          if (this.inArena(c) && ctx.physics.isFree(bodyBox({ pos: { x: c.x, y: c.y + 0.3, z: c.z }, radius: MR, height: MH - 0.35 }))) {
            this.detour = c;
            this.detourUntil = ctx.time + 0.8;
            goal = c;
            break;
          }
        }
        this.bestD = Infinity;
        this.stuckSince = ctx.time;
      }
    } else {
      this.bestD = Infinity;
      this.stuckSince = ctx.time;
    }
    const r = this.steer.seek(ctx.physics, { pos: this.pos, vel: this.vel, grounded: this.grounded }, goal, speed, arrive, ctx.dt);
    this.wish = { ...this.steer.wish };
    if (this.steer.moveYaw !== null) this.wantYaw = this.steer.moveYaw; // he faces where he walks (idle re-aims at the player)
    return r;
  }

  private integrate(ctx: SimContext): void {
    const dt = ctx.dt;
    const nonPhysical = this.bodyless(); // no collision / separation of his own while he has no body
    const kinematicY = this.state === 'levitate' || this.state === 'cast' || this.state === 'descend';
    if (this.state === 'rush' && this.rushLeft > 0 && !this.rushStopped) this.rushStep(ctx);
    if (!nonPhysical && this.state !== 'rush' && this.state !== 'dead') {
      const free = this.state === 'idle' || this.state === 'return' || this.state === 'chainWindup';
      let wx = free ? this.wish.x : 0;
      let wz = free ? this.wish.z : 0;
      if (this.stepping > 0) {
        const f = forwardFromYaw(this.yaw);
        const sp = MASTER_AI.cutStep / MASTER_AI.cutStepTime;
        wx = f.x * sp;
        wz = f.z * sp;
        this.stepping -= dt;
        this.vel.x = wx;
        this.vel.z = wz;
      }
      const rate = NINJA.accel * 1.4 * dt;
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
      if (free && this.steer.jump && this.grounded) {
        this.vel.y = NINJA.jumpSpeed; // vaults low solids
        this.grounded = false;
      }
      if (this.state !== 'counterStep' && this.state !== 'dodge') applySeparation(ctx, this, { pos: this.pos, vel: this.vel, radius: MR, height: MH }, this.grounded);
      if (this.vel.x !== 0 || this.vel.z !== 0) {
        const next = { x: this.pos.x + this.vel.x * dt, y: this.pos.y, z: this.pos.z + this.vel.z * dt };
        if (!this.stepOk(ctx, this.pos, next) || (free && fireField(ctx.physics).burns(ctx, next, 'enemy') && !fireField(ctx.physics).burns(ctx, this.pos, 'enemy'))) {
          this.vel.x = 0;
          this.vel.z = 0;
        }
      }
    }
    if (this.state === 'dead') {
      this.vel.x *= 0.8;
      this.vel.z *= 0.8;
    }
    const locked = this.state === 'rush' || this.state === 'dead' || this.state === 'stagger' || this.state === 'stun' || this.state === 'fall' || (this.state === 'rushWindup' && this.stateT >= 0.4);
    if (!locked) {
      const rate = this.state.endsWith('Windup') || this.state === 'levitate' ? MASTER_AI.windupTurnRate : MASTER_AI.turnRate;
      const d = angleDiff(this.yaw, this.wantYaw);
      this.yaw = wrapAngle(this.yaw + clamp(d, -rate * dt, rate * dt));
    }
    if (nonPhysical || kinematicY) {
      if (kinematicY) {
        // levitating: no gravity; a body pushing him still moves him horizontally (separation), never up through a ceiling
        this.vel.y = 0;
        this.grounded = false;
      }
      return;
    }
    this.vel.y = applyGravity(this.vel.y, dt);
    const body: Body = { pos: this.pos, vel: this.state === 'rush' ? { x: 0, y: this.vel.y, z: 0 } : this.vel, radius: MR, height: MH };
    const c = ctx.physics.moveAndCollide(body, dt, { wasGrounded: this.grounded, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
    this.grounded = c.grounded;
    this.steer.observeWalls(c.walls);
  }

  // ---------------------------------------------------------------- view
  private progress(): number {
    const t = this.stateT;
    switch (this.state) {
      case 'chainWindup':
        return clamp(t / M.chain.telegraph, 0, 1);
      case 'chain': {
        const seg = this.cutIndex < 2 ? M.chain.gaps[this.cutIndex] : 0.12;
        return clamp((t - this.cutAt) / seg, 0, 1);
      }
      case 'counterStep':
      case 'dodge':
        return clamp(t / M.counter.sidestep, 0, 1);
      case 'counterWindup':
        return clamp(t / M.counter.telegraph, 0, 1);
      case 'rushWindup':
        return clamp(t / M.rush.telegraph, 0, 1);
      case 'rush':
        return clamp(1 - this.rushLeft / M.rush.time, 0, 1);
      case 'levitate':
        return clamp(t / M.fire.charge, 0, 1);
      case 'cast':
        return clamp((M.fire.bolts - this.boltsLeft) / M.fire.bolts, 0, 1);
      case 'descend':
        return clamp(t / MASTER_AI.descendTime, 0, 1);
      case 'stun':
        return clamp(t / M.fire.breakStun, 0, 1);
      case 'stepVanish':
        return clamp(t / MASTER_AI.stepVanish, 0, 1);
      case 'stepTell':
        return clamp(t / M.step.tell, 0, 1);
      case 'antiAirWindup':
        return clamp(t / MASTER_AI.antiAir.telegraph, 0, 1);
      case 'recover':
        return clamp(t / Math.max(this.recoverFor, 1e-6), 0, 1);
      case 'stagger':
        return clamp(t / M.staggerTime, 0, 1);
      case 'roar':
        return clamp(t / MASTER_AI.roarTime, 0, 1);
      case 'dead':
        return clamp(this.deadTime / 1.2, 0, 1);
      default:
        return 0;
    }
  }
  private currentAnim(): AnimState {
    switch (this.state) {
      case 'dead':
        return 'dead';
      case 'chainWindup':
      case 'counterWindup':
      case 'rushWindup':
      case 'antiAirWindup':
        return 'windup';
      case 'chain':
        return 'attack';
      case 'counterStep':
      case 'dodge':
        return 'dodge';
      case 'rush':
        return 'rush';
      case 'levitate':
      case 'descend':
        return 'levitate';
      case 'cast':
        return 'cast';
      case 'fall':
        return 'fall';
      case 'stun':
      case 'stagger':
        return 'stagger';
      case 'stepVanish':
      case 'stepTell':
        return 'shadowStep';
      case 'recover':
        return this.stateT < 0.12 && this.attack !== 'rush' && this.attack !== 'fire' ? 'attack' : 'recover';
      case 'roar':
        return 'alerted';
      default:
        if (!this.grounded) return 'fall';
        return Math.hypot(this.vel.x, this.vel.z) > 5 ? 'run' : Math.hypot(this.vel.x, this.vel.z) > 0.3 ? 'walk' : 'idle';
    }
  }
  private updateAnim(dt: number): void {
    const a = this.currentAnim();
    if (a !== this.anim) {
      this.anim = a;
      this.animTime = 0;
    } else this.animTime += dt;
  }

  view(): CharacterView {
    const tele: CharacterView['telegraph'] | undefined =
      this.state === 'chainWindup' || this.state === 'counterWindup' || this.state === 'antiAirWindup' || (this.state === 'chain' && this.cutIndex < 2)
        ? 'slash'
        : this.state === 'rushWindup'
          ? 'rush'
          : this.state === 'levitate'
            ? 'fire'
            : this.state === 'stepTell'
              ? 'leap'
              : undefined;
    return {
      id: this.id,
      kind: 'shogun',
      boss: 'shogun',
      pos: { ...this.pos },
      vel: { ...this.vel },
      yaw: this.yaw,
      anim: this.anim,
      animTime: this.animTime,
      animProgress: this.progress(),
      comboIndex: this.state === 'chain' ? this.cutIndex : 0,
      charge: 0,
      grounded: this.grounded,
      wallNormal: null,
      climbDir: null,
      height: MH,
      hp: this.health.hp,
      maxHp: this.health.max,
      invulnerable: this.untouchable(),
      hitFlash: this.health.flash01,
      awareness: this.awareness(),
      hidden: false,
      aim: null,
      targetId: this.engaged && this.alive() && !this.lost ? 1 : null,
      ...(this.presence < 1 ? { presence: this.presence } : {}),
      ...(tele ? { telegraph: tele } : {}),
      telegraphCommitted: tele !== undefined,
      exposed: this.exposed(),
    };
  }

  corpseExpired(): boolean {
    return false;
  }

  // ---------------------------------------------------------------- test / POC hooks
  /** Start `kind` at the player now (returns whether it started). */
  debugStartAttack(kind: MasterAttack, ctx: SimContext): boolean {
    const p = ctx.player;
    if (!p || !this.alive()) return false;
    this.lastKnown = { ...p.pos };
    this.engage(ctx);
    this.cancelAttack(ctx);
    this.setState('idle');
    this.cooldown = 0;
    switch (kind) {
      case 'chain':
        this.startChain(ctx);
        return true;
      case 'rush':
        this.startRush(ctx, p.pos);
        return true;
      case 'fire':
        this.startFire(ctx);
        return this.state === 'levitate';
      case 'step':
        return this.startStep(ctx, p.pos);
      case 'antiAir':
        this.startAntiAir(ctx);
        return true;
      case 'counter':
        this.startCounter(ctx);
        return true;
    }
  }
  /** Force a phase (HP set to its threshold; the roar plays). */
  debugSetPhase(ctx: SimContext, phase: 2 | 3): void {
    const f = phase === 2 ? M.phases[0] : M.phases[1];
    this.engage(ctx);
    this.health.hp = Math.min(this.health.hp, f * this.health.max);
    this.updatePhase(ctx);
  }
}

function emitBossPhase(ctx: SimContext, e: GameEvents['bossPhase']): void {
  ctx.events.emit('bossPhase', e);
}

export const makeShogunMaster = (spawn: EnemySpawn, level: Level, deps: EnemyDeps): ShogunMaster => new ShogunMaster(spawn, level, deps);
export const isShogunMaster = (a: Actor): a is ShogunMaster => a instanceof ShogunMaster;
