// Stand-ins so every mechanics POC and unit test can run before the real modules merge. Owned by the mechanics lead.
//   StubPlayer     — reference implementation of the Player composition seam (player.ts): a deliberately plain
//                    run / jump / dodge motor + Health + a pluggable PlayerCombatModule. Combat, enemies and boss
//                    use it until src/mechanics/player lands on main, then swap `new StubPlayer(o)` → `createPlayer(o)`.
//   TrainingDummy  — an enemy-faction punching bag (optionally assassinable, optionally armoured).
//   stubShuriken   — a straight-flying ShurikenFactory for enemies/boss until src/mechanics/combat lands.
// NOT for the integrated game.
import type { Actor, AnimState, Awareness, CharacterKind, CharacterView, Facing, HitInfo, ProjectileLike, SimContext } from '../../../core/contract';
import { BODY_SIZE, CROUCH_HEIGHT } from '../../../core/contract';
import type { AABB, Vec2 } from '../../../core/math';
import { approach, inflate } from '../../../core/math';
import { bodyBounds, type Body } from '../../../core/physics';
import { deliverHit, EVADED, Health, NO_HIT, type HitResultEx } from '../damage';
import type { AlertReason, EnemyActor, ShurikenFactory } from '../enemy';
import { segmentRectT } from '../hitbox';
import { applyGravity } from '../kinematics';
import { assassinationOpening, isUnawareForAssassination, type StealthProfile } from '../perception';
import { FREE, noCombat, type MotorDirective, type MotorMode, type MotorView, type PlayerActor, type PlayerCombatModule, type PlayerHud, type PlayerOptions } from '../player';
import { MOVE, PLAYER, PLAYER_ID, STEALTH } from '../tuning';

export class StubPlayer implements PlayerActor, MotorView {
  readonly id: number;
  readonly kind = 'player' as const;
  readonly faction = 'player' as const;
  readonly health = new Health(PLAYER.maxHp, PLAYER.hitFlashTime);
  pos: Vec2;
  vel: Vec2 = { x: 0, y: 0 };
  facing: Facing = 1;
  mode: MotorMode = 'air';
  modeTime = 0;
  grounded = false;
  wallSide: -1 | 0 | 1 = 0;
  height: number = BODY_SIZE.player.h;
  sneaking = false;
  dodgeInvulnerable = false;
  private combat: PlayerCombatModule;
  private directive: MotorDirective = FREE;
  private dodgeCooldown = 0;
  private dodgeDir: Facing = 1;
  private perfectDodged = false;
  private hidden = false;
  private noise = 0;
  private deadTime = 0;
  private hurtFor: number = PLAYER.hitstun;
  private spawn: Vec2;

  constructor(opts: PlayerOptions) {
    this.id = opts.id ?? PLAYER_ID;
    this.pos = { ...opts.spawn };
    this.spawn = { ...opts.spawn };
    this.combat = opts.combat ?? noCombat();
  }

  get motor(): MotorView {
    return this;
  }
  center(): Vec2 {
    return { x: this.pos.x, y: this.pos.y - this.height * 0.55 };
  }
  bounds(): AABB {
    return bodyBounds({ pos: this.pos, w: BODY_SIZE.player.w, h: this.height });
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
    return 'unaware';
  }
  stealth(): StealthProfile {
    return { sneaking: this.sneaking, hidden: this.hidden, noiseRadius: this.noise };
  }
  hud(): PlayerHud {
    return { ...this.combat.hud(), hp: this.health.hp, maxHp: this.health.max, hidden: this.hidden, dead: !this.alive() };
  }

  private setMode(m: MotorMode): void {
    if (this.mode !== m) {
      this.mode = m;
      this.modeTime = 0;
    }
  }

  /** Drop everything combat asked for and every stealth output (hurt / death / respawn). */
  private clearCombatState(): void {
    this.directive = FREE;
    this.dodgeInvulnerable = false;
    this.hidden = false;
    this.noise = 0;
  }

  respawn(pos: Vec2, ctx: SimContext): void {
    this.pos = { ...pos };
    this.vel = { x: 0, y: 0 };
    this.health.reset();
    this.deadTime = 0;
    this.dodgeCooldown = 0;
    this.perfectDodged = false;
    this.sneaking = false;
    this.height = BODY_SIZE.player.h;
    this.grounded = false;
    this.wallSide = 0;
    this.clearCombatState();
    this.mode = 'air';
    this.modeTime = 0;
    this.combat.interrupt('respawn');
    ctx.events.emit('playerRespawn', { pos: { ...pos } });
  }

  private die(ctx: SimContext): void {
    this.setMode('dead');
    this.sneaking = false;
    this.clearCombatState();
    this.combat.interrupt('dead');
    ctx.events.emit('playerDied', { pos: { ...this.pos } });
  }

  receiveHit(hit: HitInfo, ctx: SimContext): HitResultEx {
    if (!this.alive()) return NO_HIT;
    if (this.dodgeInvulnerable) {
      if (!this.perfectDodged) {
        this.perfectDodged = true;
        ctx.events.emit('perfectDodge', { id: this.id, pos: { ...this.pos } });
      }
      return EVADED;
    }
    if (this.health.invuln > 0 || this.directive.invulnerable) return EVADED;
    const r = this.health.damage(hit.damage, PLAYER.hurtInvuln);
    ctx.events.emit('playerDamaged', { hp: this.health.hp, maxHp: this.health.max, amount: r.damage });
    this.vel = { ...hit.knockback };
    if (r.killed) this.die(ctx);
    else {
      this.setMode('hurt');
      this.modeTime = 0;
      this.hurtFor = hit.heavy ? PLAYER.hitstunHeavy : PLAYER.hitstun;
      this.clearCombatState();
      this.combat.interrupt('hurt');
    }
    return { applied: true, damage: r.damage, killed: r.killed };
  }

  update(ctx: SimContext): void {
    const dt = ctx.dt;
    const input = ctx.input;
    // 1. timers
    this.health.tick(dt);
    this.modeTime += dt;
    this.dodgeCooldown = Math.max(0, this.dodgeCooldown - dt);
    if (this.mode === 'dead') {
      this.directive = FREE;
      this.deadTime += dt;
      if (this.deadTime >= PLAYER.respawnDelay) this.respawn(this.spawn, ctx);
      else this.step(ctx, FREE);
      return;
    }
    if (this.mode === 'hurt' && this.modeTime >= this.hurtFor) this.setMode(this.grounded ? 'ground' : 'air');
    // 2. combat decides, returns the directive (not consulted while hurt: the directive is FREE)
    const d = (this.directive = this.mode === 'hurt' ? FREE : this.combat.update(ctx, this, this));
    // 3. motor
    if (d.face) this.facing = d.face;
    if (d.snapTo && !ctx.physics.blocked(bodyBounds({ pos: d.snapTo, w: BODY_SIZE.player.w, h: this.height - 1 }))) this.pos = { ...d.snapTo };
    if (d.setVelX !== undefined) this.vel.x = d.setVelX;
    if (d.setVelY !== undefined) this.vel.y = d.setVelY;
    let ax = this.mode === 'hurt' ? 0 : input.axis.x;
    if (this.mode === 'dodge') {
      const t = this.modeTime / MOVE.dodgeTime;
      this.vel.x = this.dodgeDir * (MOVE.dodgeSpeedStart + (MOVE.dodgeSpeedEnd - MOVE.dodgeSpeedStart) * t);
      this.dodgeInvulnerable = this.modeTime >= MOVE.dodgeIFrameStart && this.modeTime <= MOVE.dodgeIFrameEnd;
      if (this.modeTime >= MOVE.dodgeTime) this.setMode(this.grounded ? 'ground' : 'air');
      ax = 0;
    } else {
      this.dodgeInvulnerable = false;
      if (input.pressed.dodge && d.allowDodge && this.dodgeCooldown <= 0 && this.mode !== 'hurt') {
        this.dodgeDir = ax !== 0 ? (ax > 0 ? 1 : -1) : this.facing;
        this.facing = this.dodgeDir;
        this.dodgeCooldown = MOVE.dodgeCooldown;
        this.perfectDodged = false;
        this.setMode('dodge');
        this.directive = FREE; // the dodge cancels the combat action: its anim / invulnerability must not linger
        this.combat.interrupt('dodge');
        ctx.events.emit('dodge', { id: this.id, pos: { ...this.pos }, dir: { x: this.dodgeDir, y: 0 }, air: !this.grounded });
      }
    }
    const m = this.directive; // FREE if a dodge just started
    this.sneaking = input.down.sneak && this.grounded && this.mode === 'ground';
    this.height = this.sneaking || this.mode === 'dodge' ? CROUCH_HEIGHT : BODY_SIZE.player.h;
    if (this.mode !== 'dodge' && this.mode !== 'hurt') {
      if (ax !== 0 && m.allowTurn) this.facing = ax > 0 ? 1 : -1;
      const top = Math.min(this.sneaking ? MOVE.sneakSpeed : MOVE.runSpeed, m.maxSpeed ?? Infinity);
      const target = ax * top * m.moveScale;
      const rate = this.grounded ? (ax !== 0 && m.moveScale > 0 ? MOVE.groundAccel : MOVE.groundDecel) : ax !== 0 ? MOVE.airAccel : MOVE.airDecel;
      if (m.setVelX === undefined) this.vel.x = approach(this.vel.x, target, rate * dt);
      if (input.pressed.jump && this.grounded && m.allowJump) {
        this.vel.y = -MOVE.jumpSpeed;
        ctx.events.emit('jump', { id: this.id, pos: { ...this.pos }, kind: 'ground' });
      }
    }
    this.step(ctx, m);
    if (!this.alive()) return;
    // stealth outputs
    this.hidden = this.sneaking && ctx.physics.inZone(this.bounds(), 'grass') && !m.anim;
    const speed = Math.abs(this.vel.x);
    const moveNoise = !this.grounded || speed < 20 ? 0 : this.sneaking ? STEALTH.noiseSneak : speed > MOVE.runSpeed * 0.6 ? STEALTH.noiseRun : STEALTH.noiseWalk;
    this.noise = Math.max(moveNoise, m.noise ?? 0);
  }

  /** Semi-implicit Euler (tuning.ts convention): gravity into velocity first, then move. */
  private step(ctx: SimContext, d: MotorDirective): void {
    this.vel.y = applyGravity(this.vel.y, ctx.dt, ctx.input.down.jump, d.gravityScale);
    const body: Body = { pos: this.pos, vel: this.vel, w: BODY_SIZE.player.w, h: this.height };
    const c = ctx.physics.moveAndCollide(body, ctx.dt);
    const wasGrounded = this.grounded;
    this.grounded = !!c.ground && this.vel.y >= 0;
    this.wallSide = c.wallLeft ? -1 : c.wallRight ? 1 : 0;
    if (this.grounded && !wasGrounded) ctx.events.emit('land', { id: this.id, pos: { ...this.pos }, impact: c.impactY });
    if (this.mode === 'ground' || this.mode === 'air') this.setMode(this.grounded ? 'ground' : 'air');
    // hazard rule: lose PLAYER.hazardDamage and return to safe ground (the stub's "safe ground" is its spawn)
    const b = this.bounds();
    if (this.alive() && (ctx.physics.inZone(b, 'killPlane') || ctx.physics.inZone(b, 'deepWater'))) {
      const r = this.health.damage(PLAYER.hazardDamage, PLAYER.hurtInvuln);
      ctx.events.emit('playerDamaged', { hp: this.health.hp, maxHp: this.health.max, amount: r.damage });
      if (r.killed) this.die(ctx);
      else {
        this.pos = { ...this.spawn };
        this.vel = { x: 0, y: 0 };
        this.clearCombatState();
        this.combat.interrupt('hurt');
      }
    }
  }

  view(): CharacterView {
    const o = this.directive.anim;
    const speed = Math.abs(this.vel.x);
    const base: AnimState =
      this.mode === 'dead' ? 'dead' : this.mode === 'hurt' ? 'hurt' : this.mode === 'dodge' ? 'dodge' : !this.grounded ? (this.vel.y < 0 ? 'jump' : 'fall') : this.sneaking ? (speed > 10 ? 'sneak' : 'crouch') : speed > 10 ? 'run' : 'idle';
    return {
      id: this.id,
      kind: 'player',
      pos: { ...this.pos },
      vel: { ...this.vel },
      facing: this.facing,
      anim: o?.anim ?? base,
      animTime: o?.time ?? this.modeTime,
      animProgress: o?.progress ?? (this.mode === 'dodge' ? this.modeTime / MOVE.dodgeTime : 0),
      comboIndex: o?.comboIndex ?? 0,
      charge: o?.charge ?? 0,
      grounded: this.grounded,
      wallSide: this.wallSide,
      height: this.height,
      hp: this.health.hp,
      maxHp: this.health.max,
      invulnerable: this.dodgeInvulnerable || !!this.directive.invulnerable,
      hitFlash: this.health.flash01,
      awareness: 'unaware',
      hidden: this.hidden,
      aim: o?.aim ?? null,
    };
  }
}

export interface DummyOptions {
  id: number;
  pos: Vec2;
  kind?: Exclude<CharacterKind, 'player'>;
  facing?: Facing;
  hp?: number;
  /** Multiplier on incoming damage (0.5 = shogun-like armour). */
  damageTakenMul?: number;
  /** Respawn with full HP this many seconds after dying (0 = stay dead). */
  reviveAfter?: number;
  /** Starts 'unaware' (assassinable from behind/above); any hit makes it 'alert'. */
  awareness?: Awareness;
  groupId?: number;
}

/** Stationary enemy-faction target that takes hits and knockback (with gravity + friction). */
export class TrainingDummy implements EnemyActor {
  readonly id: number;
  readonly kind: Exclude<CharacterKind, 'player'>;
  readonly faction = 'enemy' as const;
  readonly groupId: number;
  readonly health: Health;
  pos: Vec2;
  vel: Vec2 = { x: 0, y: 0 };
  facing: Facing;
  /** Every hit received, newest last (for tests). */
  readonly log: HitInfo[] = [];
  private aware: Awareness;
  private deadTime = 0;
  private hurt = 0;
  private assassinated = false;
  private grounded = false;

  constructor(private opts: DummyOptions) {
    this.id = opts.id;
    this.kind = opts.kind ?? 'ninja';
    this.groupId = opts.groupId ?? 0;
    this.pos = { ...opts.pos };
    this.facing = opts.facing ?? -1;
    this.health = new Health(opts.hp ?? 30);
    this.aware = opts.awareness ?? 'alert';
  }

  private get size() {
    return BODY_SIZE[this.kind];
  }
  bounds(): AABB {
    return bodyBounds({ pos: this.pos, w: this.size.w, h: this.size.h });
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
  notice(ctx: SimContext, _at: Vec2, reason: AlertReason): void {
    const next: Awareness = reason === 'noise' || reason === 'body' ? 'suspicious' : 'alert';
    if (this.aware === next || this.aware === 'alert') return;
    this.aware = next;
    ctx.events.emit('awareness', { enemyId: this.id, pos: { ...this.pos }, level: next });
  }
  canBeAssassinatedBy(attacker: Actor): boolean {
    return this.alive() && isUnawareForAssassination(this.aware) && assassinationOpening(attacker, this) !== null;
  }

  receiveHit(hit: HitInfo, ctx: SimContext): HitResultEx {
    if (!this.alive()) return NO_HIT;
    this.log.push(hit);
    const r = this.health.damage(hit.damage * (this.opts.damageTakenMul ?? 1));
    this.vel = { x: hit.knockback.x, y: hit.knockback.y };
    this.hurt = 0.3;
    this.assassinated = r.killed && hit.kind === 'assassination';
    if (!r.killed) this.notice(ctx, hit.pos, 'hit');
    return { applied: true, damage: r.damage, killed: r.killed };
  }

  update(ctx: SimContext): void {
    this.health.tick(ctx.dt);
    this.hurt = Math.max(0, this.hurt - ctx.dt);
    if (!this.alive()) {
      this.deadTime += ctx.dt;
      if (this.opts.reviveAfter && this.deadTime >= this.opts.reviveAfter) {
        this.health.reset();
        this.deadTime = 0;
        this.pos = { ...this.opts.pos };
        this.vel = { x: 0, y: 0 };
        this.aware = this.opts.awareness ?? 'alert';
      }
    }
    this.vel.y = applyGravity(this.vel.y, ctx.dt, false);
    if (this.grounded) this.vel.x = approach(this.vel.x, 0, 1800 * ctx.dt);
    const c = ctx.physics.moveAndCollide({ pos: this.pos, vel: this.vel, w: this.size.w, h: this.size.h }, ctx.dt);
    this.grounded = !!c.ground;
  }

  view(): CharacterView {
    const anim: AnimState = !this.alive() ? (this.assassinated ? 'assassinated' : 'dead') : this.hurt > 0 ? 'hurt' : 'idle';
    return {
      id: this.id,
      kind: this.kind,
      pos: { ...this.pos },
      vel: { ...this.vel },
      facing: this.facing,
      anim,
      animTime: this.alive() ? 0 : this.deadTime,
      animProgress: 0,
      comboIndex: 0,
      charge: 0,
      grounded: this.grounded,
      wallSide: 0,
      height: this.size.h,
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

/** Minimal ShurikenFactory: flies straight, hits the first hostile actor or solid. Replace with combat's createShuriken. */
export const stubShuriken: ShurikenFactory = (ctx, spec) => {
  const id = ctx.nextId();
  const pos = { ...spec.pos };
  const vel = { ...spec.vel };
  let life = spec.life ?? 1.6;
  let live = true;
  let stuck = false;
  let rotation = 0;
  const p: ProjectileLike = {
    id,
    alive: () => live,
    update(c) {
      if (stuck) {
        life -= c.dt;
        if (life <= 0) live = false;
        return;
      }
      const next = { x: pos.x + vel.x * c.dt, y: pos.y + vel.y * c.dt };
      // earliest impact along this step's segment wins: solids (raycast t) vs hostile bodies (entry t)
      const wall = c.physics.raycast(pos, next);
      let bestT = wall ? wall.t : Infinity;
      let target: Actor | null = null;
      for (const a of c.actors) {
        if (!a.alive() || a.faction === spec.faction) continue;
        const t = segmentRectT(pos, next, inflate(a.bounds(), 6));
        if (t !== null && t < bestT) {
          bestT = t;
          target = a;
        }
      }
      if (target) {
        const at = { x: pos.x + (next.x - pos.x) * bestT, y: pos.y + (next.y - pos.y) * bestT };
        deliverHit(c, target, { attackerId: spec.ownerId, kind: spec.hitKind, damage: spec.damage, knockback: { x: Math.sign(vel.x) * 120, y: -40 }, pos: at, heavy: false });
        c.events.emit('projectileImpact', { projectileId: id, pos: { ...at }, normal: { x: -Math.sign(vel.x), y: 0 }, onEntity: true });
        live = false;
        return;
      }
      if (wall) {
        pos.x = wall.point.x;
        pos.y = wall.point.y;
        stuck = true;
        life = 2;
        c.events.emit('projectileImpact', { projectileId: id, pos: { ...pos }, normal: wall.normal, onEntity: false });
        return;
      }
      pos.x = next.x;
      pos.y = next.y;
      rotation += 25 * c.dt;
      life -= c.dt;
      if (life <= 0) live = false;
    },
    view: () => ({ id, kind: 'shuriken', owner: spec.faction, pos: { ...pos }, vel: { ...vel }, rotation, stuck }),
  };
  return p;
};
