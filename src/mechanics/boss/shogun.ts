// The shogun: a slow, armoured fort boss. Plan §5 (docs/mechanics/plan.md); numbers from SHOGUN (shared/tuning.ts).
//
//   dormant ─player in Fort.arena & seen / hit / notice(hit|boss|group)→ approach   (emit bossEngaged once)
//   approach ─player behind→ turn (SHOGUN.turnTime, no attacks) → approach
//   approach ─in range→ telegraph ('windup', emit enemyTelegraph) → active (sweep|slam) → recover → approach
//   any ─poise ≤ 0→ stagger (SHOGUN.staggerTime, damage × staggerDamageMul) → approach (poise refilled)
//   phase change (HP ≤ 60 % / 30 %) → roar (1 s, stagger-immune, shake) when the current action ends
//   player dead, ignored, or out of the arena for 6 s → return (walk to arena centre, poise refilled) → waiting (alert)
//   hp ≤ 0 → dead (emit bossDefeated once)
//
// Sensing only through shared/perception (canSee / canHear); every hit he deals goes through deliverHit.
import type { Actor, AnimState, Awareness, CharacterView, EnemySpawn, Facing, Fort, HitInfo, Level, SimContext } from '../../core/contract';
import { BODY_SIZE } from '../../core/contract';
import type { AABB, Vec2 } from '../../core/math';
import { approach, clamp, overlaps, Rng } from '../../core/math';
import { bodyBounds } from '../../core/physics';
import { deliverHit, Health, makeHit, NO_HIT, poiseOf, type HitResultEx } from '../shared/damage';
import { fortOf, type AlertReason, type BossActor } from '../shared/enemy';
import { HitOnce, hostileTo, targetsInRect } from '../shared/hitbox';
import { assassinationOpening, canHear, canSee } from '../shared/perception';
import { applyGravity } from '../shared/kinematics';
import { COMBAT, SHOGUN } from '../shared/tuning';
import {
  AMBUSH_STAGGER,
  ATTACKS,
  BOSS_VISION,
  HALF_W,
  LEASH_TIME,
  ROAR_TIME,
  ROAR_TRAUMA,
  SLAM_TRAUMA,
  telegraphFor,
  WAVE_W,
  type AttackDef,
  type AttackId,
} from './attacks';

export type ShogunState = 'dormant' | 'approach' | 'turn' | 'telegraph' | 'active' | 'recover' | 'stagger' | 'roar' | 'return' | 'waiting' | 'dead';

/** A travelling slam ground wave. */
interface Wave {
  x: number; // centre
  y: number; // ground (bottom of the box)
  dir: Facing;
  travelled: number;
  once: HitOnce;
}

/** Snapshot for POC debug drawing and tests (not part of the contract). */
export interface ShogunDebug {
  state: ShogunState;
  stateTime: number;
  poise: number;
  poiseMax: number;
  phase: 1 | 2 | 3;
  /** The current attack's box: outlined during the telegraph, filled while active. */
  attack: { id: AttackId; rect: AABB; active: boolean; progress: number } | null;
  waves: AABB[];
  outOfArena: number;
  arena: AABB;
}

const EPS = 1e-6;
/** Player this far behind his centre (px) counts as "behind" → he turns. */
const BEHIND_DEADZONE = 8;
/** Horizontal friction for knockback / idle sliding (px/s²). */
const FRICTION = 900;
/** Arrival tolerance when walking back to the arena centre (px). */
const ARRIVE = 4;

const H = BODY_SIZE.shogun.h;

export class Shogun implements BossActor {
  readonly kind = 'shogun' as const;
  readonly faction = 'enemy' as const;
  readonly id: number;
  readonly groupId: number;
  readonly name: string;
  readonly fortId: number;
  readonly arena: AABB;
  readonly health = new Health(SHOGUN.hp);
  pos: Vec2;
  vel: Vec2 = { x: 0, y: 0 };
  facing: Facing;
  poise: number = SHOGUN.poise;
  /** POC hooks: G = ghost (he ignores the player). */
  readonly debug = { ignorePlayer: false };

  private state: ShogunState = 'dormant';
  private stateTime = 0;
  /** State to resume after a turn ('dormant' when turning toward a noise, else 'approach'). */
  private turnReturn: ShogunState = 'approach';
  private attack: AttackDef | null = null;
  private attackTelegraph = 0;
  private readonly once = new HitOnce();
  private attackLanded = false;
  private forceNext: AttackId | null = null;
  private waves: Wave[] = [];
  private phase: 1 | 2 | 3 = 1;
  private pendingRoar = false;
  private engagedEmitted = false;
  private defeatedEmitted = false;
  private aware: Awareness = 'unaware';
  private ambushUsed = false;
  private staggerFor = 0;
  private poiseIdle = Infinity;
  private outOfArena = 0;
  private deadTime = 0;
  private readonly rng: Rng;
  private readonly spawn: EnemySpawn;

  constructor(spawn: EnemySpawn, fort: Fort | null) {
    this.spawn = spawn;
    this.id = spawn.id;
    this.groupId = spawn.groupId;
    this.pos = { ...spawn.pos };
    this.facing = spawn.facing;
    this.fortId = fort?.id ?? spawn.fortId ?? -1;
    this.name = fort ? `${fort.name} Shogun` : 'Shogun';
    // no fort record: a 900 px arena around the spawn
    this.arena = fort ? { ...fort.arena } : { x: spawn.pos.x - 450, y: spawn.pos.y - 460, w: 900, h: 460 };
    this.rng = new Rng((Math.imul(spawn.id, 2654435761) ^ 0x5badf00d) >>> 0);
  }

  // ---------------------------------------------------------------- Actor basics
  bounds(): AABB {
    return bodyBounds({ pos: this.pos, w: BODY_SIZE.shogun.w, h: H });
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
  get engaged(): boolean {
    return this.alive() && this.state !== 'dormant' && this.state !== 'return' && this.state !== 'waiting' && !(this.state === 'turn' && this.turnReturn === 'dormant');
  }
  bossInfo(): { name: string; fortId: number; engaged: boolean; phase: 1 | 2 | 3 } {
    return { name: this.name, fortId: this.fortId, engaged: this.engaged, phase: this.phase };
  }
  currentState(): ShogunState {
    return this.state;
  }

  /** Ambush: only while dormant (never once engaged), from behind / above. */
  canBeAssassinatedBy(attacker: Actor): boolean {
    return this.alive() && this.isDormant() && !this.ambushUsed && assassinationOpening(attacker, this) !== null;
  }

  notice(ctx: SimContext, at: Vec2, reason: AlertReason): void {
    if (!this.alive()) return;
    if (reason === 'hit' || reason === 'boss' || reason === 'group') this.engage(ctx);
    else if (this.state === 'dormant' && (at.x - this.pos.x) * this.facing < -BEHIND_DEADZONE) this.beginTurn('dormant');
  }

  // ---------------------------------------------------------------- taking hits
  receiveHit(hit: HitInfo, ctx: SimContext): HitResultEx {
    if (!this.alive()) return NO_HIT;
    // Ambush: one assassination on a dormant shogun = 30 % max HP, engage, 1 s stagger.
    if (hit.kind === 'assassination' && this.isDormant() && !this.ambushUsed) {
      this.ambushUsed = true;
      const r = this.health.damage(SHOGUN.ambushDamageFrac * this.health.max);
      this.engage(ctx);
      if (r.killed) this.die(ctx);
      else {
        this.enterStagger(AMBUSH_STAGGER);
        this.updatePhase(ctx);
      }
      return { applied: true, damage: r.damage, killed: r.killed, staggered: !r.killed };
    }
    // Once engaged he cannot be assassinated: such a hit counts as a finisher swipe (damage and poise).
    const asFinisher = hit.kind === 'assassination';
    const raw = asFinisher ? COMBAT.swipes[2].damage : hit.damage;
    const armour = hit.kind === 'shuriken' ? SHOGUN.shurikenTakenMul : SHOGUN.damageTakenMul;
    const staggerMul = this.state === 'stagger' ? SHOGUN.staggerDamageMul : 1;
    const r = this.health.damage(raw * armour * staggerMul);
    this.vel.x += hit.knockback.x * SHOGUN.knockbackTakenMul;
    this.engage(ctx);
    if (r.killed) {
      this.die(ctx);
      return { applied: true, damage: r.damage, killed: true };
    }
    // Poise: he ignores hit-stagger (light or heavy); only a poise break interrupts him (telegraphs included).
    // poiseOf(hit) arrives on the hit and is never scaled by his HP armour.
    let staggered = false;
    if (this.state !== 'stagger' && this.state !== 'roar') {
      this.poise -= asFinisher ? COMBAT.swipes[2].poise : poiseOf(hit);
      this.poiseIdle = 0;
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
    this.health.tick(dt);
    this.stateTime += dt;
    this.updateWaves(ctx);
    if (this.state === 'dead') {
      this.deadTime += dt;
      this.move(ctx, 0);
      return;
    }
    if (this.state !== 'stagger') {
      this.poiseIdle += dt;
      if (this.poiseIdle >= SHOGUN.poiseRegenDelay) this.poise = Math.min(SHOGUN.poise, this.poise + SHOGUN.poiseRegen * dt);
    }
    const target = this.target(ctx);
    const inArena = !!target && overlaps(target.bounds(), this.arena);
    if (this.engaged) this.outOfArena = inArena ? 0 : this.outOfArena + dt;

    let walk = 0; // desired horizontal speed this step
    switch (this.state) {
      case 'dormant': {
        if (target && inArena) {
          if (canSee(ctx, this, target, BOSS_VISION).seen) this.engage(ctx);
          else if (canHear(this.center(), target) && (target.pos.x - this.pos.x) * this.facing < -BEHIND_DEADZONE) this.beginTurn('dormant');
        }
        break;
      }
      case 'turn': {
        if (this.stateTime >= SHOGUN.turnTime - EPS) {
          this.facing = this.facing === 1 ? -1 : 1;
          this.enter(this.turnReturn);
        }
        break;
      }
      case 'approach': {
        if (this.pendingRoar) {
          this.startRoar(ctx);
          break;
        }
        if (!target || this.outOfArena >= LEASH_TIME) {
          this.beginReturn();
          break;
        }
        walk = this.think(ctx, target);
        break;
      }
      case 'telegraph': {
        if (this.stateTime >= this.attackTelegraph - EPS) {
          this.enter('active');
          this.attackLanded = false;
          this.once.reset();
          if (this.attack?.wave) this.releaseWaves(ctx);
          this.activeFrame(ctx);
        }
        break;
      }
      case 'active': {
        if (this.attack && this.stateTime < this.attack.active - EPS) this.activeFrame(ctx);
        else this.enter('recover');
        break;
      }
      case 'recover': {
        if (this.attack && this.stateTime >= this.attack.recover - EPS) {
          if (this.attack.id === 'sweep' && !this.attackLanded) this.forceNext = 'slam'; // a whiffed sweep → slam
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
        if (this.stateTime >= ROAR_TIME - EPS) this.enter('approach');
        break;
      }
      case 'return': {
        if (target && inArena) {
          this.enter('approach');
          break;
        }
        const cx = this.arena.x + this.arena.w / 2;
        const dx = cx - this.pos.x;
        if (Math.abs(dx) <= ARRIVE) this.enter('waiting');
        else {
          this.facing = dx > 0 ? 1 : -1; // no turn delay while nobody is fighting him
          walk = this.facing * SHOGUN.walkSpeed;
        }
        break;
      }
      case 'waiting': {
        if (target && inArena) this.enter('approach');
        break;
      }
    }
    this.move(ctx, walk);
  }

  /** Engaged decision making. Returns the walk speed for this step. */
  private think(ctx: SimContext, target: Actor): number {
    const dx = target.pos.x - this.pos.x;
    if (dx * this.facing < -BEHIND_DEADZONE) {
      this.beginTurn('approach');
      return 0;
    }
    const front = dx * this.facing - HALF_W; // player centre ahead of his leading edge
    const reachable = target.pos.y > this.pos.y - SHOGUN.slam.h; // feet below the top of his tallest box
    const tw = target.bounds().w / 2;
    if (reachable && front >= -tw) {
      const id = this.chooseAttack(front);
      if (id) {
        this.startAttack(ctx, id);
        return 0;
      }
    }
    if (front < -tw) return -this.facing * SHOGUN.walkSpeed; // hugging him: he steps back to get room
    const stop = Math.min(ATTACKS.sweep.range, ATTACKS.slam.range) * 0.75;
    return front > stop ? this.facing * SHOGUN.walkSpeed : 0;
  }

  private chooseAttack(front: number): AttackId | null {
    const { sweep, slam } = ATTACKS;
    if (this.forceNext) {
      const f = this.forceNext;
      if (front <= ATTACKS[f].range) {
        this.forceNext = null;
        return f;
      }
      if (front > sweep.range) return null;
      this.forceNext = null;
    }
    if (front <= slam.range) return this.rng.chance(0.5) ? 'sweep' : 'slam';
    if (front <= sweep.range) return 'sweep';
    return null;
  }

  private startAttack(ctx: SimContext, id: AttackId): void {
    this.attack = ATTACKS[id];
    this.attackTelegraph = telegraphFor(this.attack, this.phase);
    this.enter('telegraph');
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: this.attack.telegraphKind, duration: this.attackTelegraph });
  }

  private activeFrame(ctx: SimContext): void {
    const a = this.attack;
    if (!a) return;
    const box = a.box(this.pos, this.facing);
    for (const t of targetsInRect(ctx, box, this.center(), hostileTo(this.faction))) {
      if (!this.once.first(t.id)) continue; // an evaded (dodged) contact also consumes the swing for that target
      const res = deliverHit(ctx, t, makeHit(this, t, { kind: 'shogunHeavy', damage: a.damage, knockback: a.knockback, heavy: true }));
      if (res.applied) this.attackLanded = true;
    }
  }

  private releaseWaves(ctx: SimContext): void {
    ctx.events.emit('shake', { trauma: SLAM_TRAUMA });
    const slamW = SHOGUN.slam.w;
    const spawn = (dir: Facing, x: number) => this.waves.push({ x, y: this.pos.y, dir, travelled: 0, once: new HitOnce() });
    spawn(this.facing, this.pos.x + this.facing * (HALF_W + slamW + WAVE_W / 2));
    if (this.phase === 3) spawn(this.facing === 1 ? -1 : 1, this.pos.x - this.facing * (HALF_W + WAVE_W / 2));
    // first hit check happens in updateWaves on the following steps; the impact frame is covered by the slam box
  }

  private updateWaves(ctx: SimContext): void {
    const w = ATTACKS.slam.wave;
    if (!w || this.waves.length === 0) return;
    const keep: Wave[] = [];
    for (const wave of this.waves) {
      const step = w.speed * ctx.dt;
      wave.x += wave.dir * step;
      wave.travelled += step;
      const rect = this.waveRect(wave);
      if (wave.travelled > w.range + EPS || ctx.physics.blocked(rect)) continue;
      for (const t of targetsInRect(ctx, rect, { x: wave.x, y: wave.y - rect.h / 2 }, hostileTo(this.faction))) {
        if (!wave.once.first(t.id)) continue;
        deliverHit(ctx, t, makeHit(this, t, { kind: 'shogunHeavy', damage: w.damage, knockback: w.knockback, heavy: true, from: { x: wave.x - wave.dir * 40, y: wave.y } }));
      }
      keep.push(wave);
    }
    this.waves = keep;
  }

  private waveRect(w: Wave): AABB {
    const h = ATTACKS.slam.wave?.h ?? 0;
    return { x: w.x - WAVE_W / 2, y: w.y - h, w: WAVE_W, h };
  }

  private move(ctx: SimContext, walk: number): void {
    const dt = ctx.dt;
    if (walk !== 0) this.vel.x = walk;
    else this.vel.x = approach(this.vel.x, 0, FRICTION * dt);
    this.vel.y = applyGravity(this.vel.y, dt, false); // semi-implicit Euler: gravity first, then move
    ctx.physics.moveAndCollide({ pos: this.pos, vel: this.vel, w: BODY_SIZE.shogun.w, h: H }, dt);
    const x = clamp(this.pos.x, this.arena.x + HALF_W, this.arena.x + this.arena.w - HALF_W);
    if (x !== this.pos.x) {
      this.pos.x = x;
      this.vel.x = 0;
    }
  }

  // ---------------------------------------------------------------- transitions
  private enter(s: ShogunState): void {
    this.state = s;
    this.stateTime = 0;
  }

  private isDormant(): boolean {
    return this.state === 'dormant' || (this.state === 'turn' && this.turnReturn === 'dormant');
  }

  private target(ctx: SimContext): Actor | null {
    const p = ctx.player;
    return p && p.alive() && !this.debug.ignorePlayer ? p : null;
  }

  private center(): Vec2 {
    return { x: this.pos.x, y: this.pos.y - H / 2 };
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
    if (!this.engaged) {
      this.outOfArena = 0;
      this.enter('approach');
    }
  }

  private beginTurn(after: ShogunState): void {
    this.turnReturn = after;
    this.enter('turn');
  }

  private beginReturn(): void {
    this.poise = SHOGUN.poise;
    this.forceNext = null;
    this.enter('return');
  }

  private enterStagger(time: number): void {
    this.attack = null;
    this.staggerFor = time;
    this.enter('stagger');
  }

  private afterAction(ctx: SimContext): void {
    if (this.pendingRoar) this.startRoar(ctx);
    else this.enter('approach');
  }

  private startRoar(ctx: SimContext): void {
    this.pendingRoar = false;
    this.attack = null;
    this.enter('roar');
    ctx.events.emit('shake', { trauma: ROAR_TRAUMA });
  }

  private updatePhase(ctx: SimContext): void {
    const f = this.health.hp / this.health.max;
    const p: 1 | 2 | 3 = f <= SHOGUN.phase3At ? 3 : f <= SHOGUN.phase2At ? 2 : 1;
    if (p <= this.phase) return;
    this.phase = p;
    this.pendingRoar = true;
    // roar right away unless he is mid-action (telegraph / active / recover / stagger finish first)
    if (this.state === 'approach' || this.state === 'turn' || this.state === 'return' || this.state === 'waiting') this.startRoar(ctx);
  }

  private die(ctx: SimContext): void {
    this.attack = null;
    this.waves = [];
    this.enter('dead');
    if (!this.defeatedEmitted) {
      this.defeatedEmitted = true;
      ctx.events.emit('bossDefeated', { enemyId: this.id, fortId: this.fortId });
    }
  }

  // ---------------------------------------------------------------- POC / test hooks
  /** Force a phase: sets HP to that phase's threshold (phase 1 = full HP) and roars. */
  debugForcePhase(p: 1 | 2 | 3, ctx: SimContext): void {
    if (!this.alive()) return;
    this.health.hp = p === 1 ? this.health.max : this.health.max * (p === 2 ? SHOGUN.phase2At : SHOGUN.phase3At);
    if (p !== this.phase) {
      this.phase = p;
      this.pendingRoar = true;
      this.engage(ctx);
      if (this.state === 'approach' || this.state === 'turn') this.startRoar(ctx);
    }
  }

  /** Engage and start an attack's telegraph immediately (tests / POC). */
  debugStartAttack(id: AttackId, ctx: SimContext): void {
    if (!this.alive()) return;
    this.engage(ctx);
    this.startAttack(ctx, id);
  }

  debugInfo(): ShogunDebug {
    const a = this.attack;
    const showBox = a && (this.state === 'telegraph' || this.state === 'active');
    return {
      state: this.state,
      stateTime: this.stateTime,
      poise: this.poise,
      poiseMax: SHOGUN.poise,
      phase: this.phase,
      attack: showBox && a ? { id: a.id, rect: a.box(this.pos, this.facing), active: this.state === 'active', progress: this.animProgress() } : null,
      waves: this.waves.map((w) => this.waveRect(w)),
      outOfArena: this.outOfArena,
      arena: this.arena,
    };
  }

  /** Back to the spawn, full HP, dormant (POC reset without rebuilding the sim). */
  reset(): void {
    this.health.reset();
    this.pos = { ...this.spawn.pos };
    this.vel = { x: 0, y: 0 };
    this.facing = this.spawn.facing;
    this.poise = SHOGUN.poise;
    this.state = 'dormant';
    this.stateTime = 0;
    this.attack = null;
    this.waves = [];
    this.phase = 1;
    this.pendingRoar = false;
    this.engagedEmitted = false;
    this.defeatedEmitted = false;
    this.aware = 'unaware';
    this.ambushUsed = false;
    this.forceNext = null;
    this.outOfArena = 0;
  }

  // ---------------------------------------------------------------- view
  private animProgress(): number {
    const t = this.stateTime;
    switch (this.state) {
      case 'telegraph':
        return clamp(t / this.attackTelegraph, 0, 1);
      case 'active':
        return clamp(t / (this.attack?.active ?? 1), 0, 1);
      case 'recover':
        return clamp(t / (this.attack?.recover ?? 1), 0, 1);
      case 'stagger':
        return clamp(t / this.staggerFor, 0, 1);
      case 'turn':
        return clamp(t / SHOGUN.turnTime, 0, 1);
      case 'roar':
        return clamp(t / ROAR_TIME, 0, 1);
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
        return Math.abs(this.vel.x) > 5 ? 'walk' : 'idle';
      case 'turn':
      case 'return':
        return 'walk';
      case 'telegraph':
        return 'windup';
      case 'active':
        return this.attack?.anim ?? 'attack';
      case 'recover':
        return 'recover';
      case 'stagger':
        return 'stagger';
      case 'roar':
        return 'alerted'; // phase-change roar (no dedicated AnimState; renderers fall back)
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
      facing: this.facing,
      anim: this.anim(),
      animTime: this.state === 'dead' ? this.deadTime : this.stateTime,
      animProgress: this.animProgress(),
      comboIndex: 0,
      charge: 0,
      grounded: true,
      wallSide: 0,
      height: H,
      hp: this.health.hp,
      maxHp: this.health.max,
      invulnerable: false,
      hitFlash: this.health.flash01,
      awareness: this.aware,
      hidden: false,
      aim: null,
    };
  }
}

/** EnemyFactory for shoguns: actor id = spawn.id, arena = fortOf(level, spawn). */
export function makeShogun(spawn: EnemySpawn, level: Level): Shogun {
  return new Shogun(spawn, fortOf(level, spawn));
}
