// Stand-ins so every mechanics POC and unit test can run before the real modules merge (3D). Owned by the mechanics lead.
//   StubPlayer     — reference implementation of the Player composition seam (player.ts): a deliberately plain
//                    camera-relative run / sprint / jump / dodge / sneak motor + Health + a pluggable PlayerCombatModule.
//                    No parkour. Combat, enemies and boss use it until src/mechanics/player lands on main, then swap
//                    `new StubPlayer(o)` → `createPlayer(o)`.
//   TrainingDummy  — an enemy-faction punching bag (optionally assassinable, optionally armoured).
//   stubShuriken   — a straight-flying ShurikenFactory for enemies/boss until src/mechanics/combat lands.
// NOT for the integrated game.
import type { Actor, AnimState, Awareness, CharacterKind, CharacterView, HitInfo, ProjectileLike, SimContext } from '../../../core/contract';
import { BODY_SIZE, CROUCH_HEIGHT, moveDirWorld } from '../../../core/contract';
import type { Box3, Vec3 } from '../../../core/math';
import { approach, dampAngle, forwardFromYaw, inflateBox, lerp, segmentBox, yawOf } from '../../../core/math';
import { bodyBox, type Body } from '../../../core/physics';
import { deliverHit, EVADED, Health, NO_HIT, WITHHELD, type HitResultEx, type MechanicsHitInfo } from '../damage';
import type { AlertReason, EnemyActor, ShurikenFactory } from '../enemy';
import { applyGravity, placeOnGround } from '../kinematics';
import { assassinationOpening, concealment, isUnawareForAssassination, type StealthProfile } from '../perception';
import { applySeparation } from '../separation';
import { FREE, noCombat, type MotorDirective, type MotorMode, type MotorView, type PlayerActor, type PlayerCombatModule, type PlayerHud, type PlayerOptions } from '../player';
import { MOVE, PLAYER, PLAYER_ID, STEALTH } from '../tuning';

/** Move the horizontal velocity toward (tx, tz) by at most `step`. */
function steerXZ(vel: Vec3, tx: number, tz: number, step: number): void {
  const dx = tx - vel.x;
  const dz = tz - vel.z;
  const l = Math.hypot(dx, dz);
  if (l <= step || l < 1e-9) {
    vel.x = tx;
    vel.z = tz;
  } else {
    vel.x += (dx / l) * step;
    vel.z += (dz / l) * step;
  }
}

export class StubPlayer implements PlayerActor, MotorView {
  readonly id: number;
  readonly kind = 'player' as const;
  readonly faction = 'player' as const;
  readonly health = new Health(PLAYER.maxHp, PLAYER.hitFlashTime);
  pos: Vec3;
  vel: Vec3 = { x: 0, y: 0, z: 0 };
  yaw: number;
  mode: MotorMode = 'air';
  modeTime = 0;
  grounded = false;
  wallNormal: Vec3 | null = null;
  height: number = BODY_SIZE.player.height;
  sneaking = false;
  sprinting = false;
  dodgeInvulnerable = false;
  private combat: PlayerCombatModule;
  private directive: MotorDirective = FREE;
  private dodgeCooldown = 0;
  private dodgeDir: Vec3 = { x: 0, y: 0, z: 1 };
  private perfectDodged = false;
  private hidden = false;
  private noise = 0;
  private deadTime = 0;
  private hurtFor: number = PLAYER.hitstun;
  private spawn: Vec3;
  private spawnYaw: number;
  private placed = false;

  constructor(opts: PlayerOptions) {
    this.id = opts.id ?? PLAYER_ID;
    this.pos = { ...opts.spawn };
    this.spawn = { ...opts.spawn };
    this.yaw = this.spawnYaw = opts.yaw ?? 0;
    this.combat = opts.combat ?? noCombat();
  }

  get motor(): MotorView {
    return this;
  }
  center(): Vec3 {
    return { x: this.pos.x, y: this.pos.y + this.height * 0.6, z: this.pos.z };
  }
  private body(): Body {
    return { pos: this.pos, vel: this.vel, radius: BODY_SIZE.player.radius, height: this.height };
  }
  bounds(): Box3 {
    return bodyBox(this.body());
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
  heal(pips: number): number {
    if (!this.alive() || pips <= 0) return 0;
    const before = this.health.hp;
    this.health.hp = Math.min(this.health.max, before + Math.floor(pips));
    return this.health.hp - before;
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

  /** The stub has no hazard returns: its only anchor is `spawn`, which a respawn does not move. */
  resetHazardReturnAnchors(): void {}

  respawn(pos: Vec3, ctx: SimContext): void {
    this.pos.x = pos.x;
    this.pos.y = pos.y;
    this.pos.z = pos.z;
    this.vel.x = this.vel.y = this.vel.z = 0;
    this.health.reset();
    this.deadTime = 0;
    this.dodgeCooldown = 0;
    this.perfectDodged = false;
    this.sneaking = false;
    this.sprinting = false;
    this.height = BODY_SIZE.player.height;
    this.grounded = false;
    this.wallNormal = null;
    this.clearCombatState();
    this.mode = 'air';
    this.modeTime = 0;
    this.combat.interrupt('respawn');
    ctx.events.emit('playerRespawn', { pos: { ...pos } });
  }

  private die(ctx: SimContext): void {
    this.setMode('dead');
    this.sneaking = false;
    this.sprinting = false;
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
    if ((hit as MechanicsHitInfo).conditional) return WITHHELD; // asked, not hit: he would have taken it
    const r = this.health.damage(hit.damage, PLAYER.hurtInvuln);
    ctx.events.emit('playerDamaged', { hp: this.health.hp, maxHp: this.health.max, amount: r.damage });
    this.vel.x = hit.knockback.x;
    this.vel.y = hit.knockback.y;
    this.vel.z = hit.knockback.z;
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
    if (!this.placed) {
      this.placed = true;
      placeOnGround(ctx.physics, this.pos);
    }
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
    // 3. motor — one-shots first
    if (d.snapYaw !== undefined) this.yaw = d.snapYaw;
    if (d.snapTo && ctx.physics.isFree(bodyBox({ pos: { x: d.snapTo.x, y: d.snapTo.y + 0.02, z: d.snapTo.z }, radius: BODY_SIZE.player.radius, height: this.height }))) {
      this.pos.x = d.snapTo.x;
      this.pos.y = d.snapTo.y + 0.02;
      this.pos.z = d.snapTo.z;
    }
    if (d.setVelXZ) {
      this.vel.x = d.setVelXZ.x;
      this.vel.z = d.setVelXZ.z;
    }
    if (d.setVelY !== undefined) this.vel.y = d.setVelY;
    const wish = this.mode === 'hurt' ? { x: 0, y: 0, z: 0 } : moveDirWorld(input);
    const wishMag = Math.hypot(wish.x, wish.z);
    if (this.mode !== 'dodge' && input.pressed.dodge && d.allowDodge && this.dodgeCooldown <= 0 && this.mode !== 'hurt') {
      const fwd = forwardFromYaw(this.yaw);
      this.dodgeDir = wishMag > 0.1 ? { x: wish.x / wishMag, y: 0, z: wish.z / wishMag } : { x: -fwd.x, y: 0, z: -fwd.z }; // no input: back-step
      if (wishMag > 0.1) this.yaw = yawOf(this.dodgeDir);
      this.dodgeCooldown = MOVE.dodgeCooldown;
      this.perfectDodged = false;
      this.setMode('dodge');
      this.directive = FREE; // the dodge cancels the combat action: its anim / invulnerability must not linger
      this.combat.interrupt('dodge');
      ctx.events.emit('dodge', { id: this.id, pos: { ...this.pos }, dir: { ...this.dodgeDir }, air: !this.grounded });
    }
    if (this.mode === 'dodge') {
      const sp = lerp(MOVE.dodgeSpeedStart, MOVE.dodgeSpeedEnd, this.modeTime / MOVE.dodgeTime);
      this.vel.x = this.dodgeDir.x * sp;
      this.vel.z = this.dodgeDir.z * sp;
      this.dodgeInvulnerable = this.modeTime >= MOVE.dodgeIFrameStart && this.modeTime <= MOVE.dodgeIFrameEnd;
      if (this.modeTime >= MOVE.dodgeTime) this.setMode(this.grounded ? 'ground' : 'air');
    } else this.dodgeInvulnerable = false;
    const m = this.directive; // FREE if a dodge just started
    this.sneaking = input.down.sneak && this.grounded && this.mode === 'ground';
    this.sprinting = !this.sneaking && this.mode === 'ground' && wishMag > 0.1 && m.faceYaw === undefined && (input.down.sprint || input.held.dodge >= MOVE.sprintHold);
    this.height = this.sneaking || this.mode === 'dodge' ? CROUCH_HEIGHT : BODY_SIZE.player.height;
    if (this.mode !== 'dodge' && this.mode !== 'hurt') {
      const strafing = m.faceYaw !== undefined && !this.sprinting;
      const top = Math.min(this.sneaking ? MOVE.sneakSpeed : this.sprinting ? MOVE.sprintSpeed : strafing ? MOVE.strafeSpeed : MOVE.runSpeed, m.maxSpeed ?? Infinity);
      const moving = wishMag > 0.01 && m.moveScale > 0;
      const rate = this.grounded ? (moving ? MOVE.groundAccel : MOVE.groundDecel) : moving ? MOVE.airAccel : MOVE.airDecel;
      if (!m.setVelXZ) steerXZ(this.vel, wish.x * top * m.moveScale, wish.z * top * m.moveScale, rate * dt);
      if (strafing) this.yaw = dampAngle(this.yaw, m.faceYaw!, MOVE.faceTurnRate, dt);
      else if (moving && m.allowTurn) this.yaw = dampAngle(this.yaw, yawOf(wish), MOVE.turnRate, dt);
      if (input.pressed.jump && this.grounded && m.allowJump) {
        this.vel.y = MOVE.jumpSpeed;
        this.grounded = false;
        ctx.events.emit('jump', { id: this.id, pos: { ...this.pos }, kind: 'ground' });
      }
    }
    this.step(ctx, m);
    if (!this.alive()) return;
    // like the real motor: sneaking is a property of the final movement state — never in the air
    this.sneaking = this.sneaking && this.grounded && this.mode === 'ground';
    // stealth outputs
    this.hidden = concealment(ctx.physics, this.bounds(), this.sneaking) !== null && !m.anim;
    const speed = Math.hypot(this.vel.x, this.vel.z);
    const moveNoise = !this.grounded || speed < 0.5 ? 0 : this.sneaking ? STEALTH.noiseSneak : speed > MOVE.runSpeed + 1 ? STEALTH.noiseSprint : speed > MOVE.walkSpeed + 0.5 ? STEALTH.noiseRun : STEALTH.noiseWalk;
    this.noise = Math.max(m.quiet ? 0 : moveNoise, m.noise ?? 0); // a quiet directive silences the motor's own noise
  }

  /** Semi-implicit Euler (tuning.ts convention): gravity into velocity first, then move. */
  private step(ctx: SimContext, d: MotorDirective): void {
    this.vel.y = applyGravity(this.vel.y, ctx.dt, ctx.input.down.jump, d.gravityScale);
    const wasGrounded = this.grounded;
    if (this.alive()) applySeparation(ctx, this, this.body(), wasGrounded); // bodies are solid (a dodge passes through)
    const c = ctx.physics.moveAndCollide(this.body(), ctx.dt, { wasGrounded, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
    this.grounded = c.grounded;
    this.wallNormal = null;
    if (this.grounded && !wasGrounded && c.impact.y < -2) ctx.events.emit('land', { id: this.id, pos: { ...this.pos }, impact: -c.impact.y });
    if (this.mode === 'ground' || this.mode === 'air') this.setMode(this.grounded ? 'ground' : 'air');
    // hazard rule (the stub's "safe ground" is its spawn): a kill volume / the kill plane costs PLAYER.hazardDamage and
    // returns him; WATER NEVER HURTS (user rule) — a 'deepWater' zone is boundary water: the current returns him to
    // safe ground with no pip lost, no `playerDamaged`, no hurt reaction.
    const b = this.bounds();
    const lethal = ctx.physics.inZone(b, 'killVolume') || this.pos.y < ctx.level.bounds.min.y + 2;
    const swept = !lethal && ctx.physics.inZone(b, 'deepWater');
    if (this.alive() && (lethal || swept)) {
      let killed = false;
      if (lethal) {
        const r = this.health.damage(PLAYER.hazardDamage, PLAYER.hurtInvuln);
        ctx.events.emit('playerDamaged', { hp: this.health.hp, maxHp: this.health.max, amount: r.damage });
        killed = r.killed;
      }
      if (killed) this.die(ctx);
      else {
        this.pos.x = this.spawn.x;
        this.pos.y = this.spawn.y;
        this.pos.z = this.spawn.z;
        placeOnGround(ctx.physics, this.pos);
        this.vel.x = this.vel.y = this.vel.z = 0;
        this.yaw = this.spawnYaw;
        this.clearCombatState();
        if (lethal) this.combat.interrupt('hurt');
      }
    }
  }

  view(): CharacterView {
    const o = this.directive.anim;
    const speed = Math.hypot(this.vel.x, this.vel.z);
    const base: AnimState =
      this.mode === 'dead' ? 'dead' : this.mode === 'hurt' ? 'hurt' : this.mode === 'dodge' ? 'dodge' : !this.grounded ? (this.vel.y > 0 ? 'jump' : 'fall') : this.sneaking ? (speed > 0.3 ? 'sneak' : 'crouch') : speed > MOVE.runSpeed + 1 ? 'sprint' : speed > MOVE.walkSpeed + 0.5 ? 'run' : speed > 0.3 ? 'walk' : 'idle';
    return {
      id: this.id,
      kind: 'player',
      pos: { ...this.pos },
      vel: { ...this.vel },
      yaw: this.yaw,
      anim: o?.anim ?? base,
      animTime: o?.time ?? this.modeTime,
      // every timed state reports 0..1 progress so the renderer can scrub its clip (plan §1.6)
      animProgress: o?.progress ?? (this.mode === 'dodge' ? Math.min(1, this.modeTime / MOVE.dodgeTime) : this.mode === 'hurt' ? Math.min(1, this.modeTime / this.hurtFor) : 0),
      comboIndex: o?.comboIndex ?? 0,
      charge: o?.charge ?? 0,
      grounded: this.grounded,
      wallNormal: null,
      climbDir: null,
      height: this.height,
      hp: this.health.hp,
      maxHp: this.health.max,
      invulnerable: this.dodgeInvulnerable || !!this.directive.invulnerable,
      hitFlash: this.health.flash01,
      awareness: 'unaware',
      hidden: this.hidden,
      aim: o?.aim ?? null,
      targetId: this.directive.targetId ?? null,
    };
  }
}

export interface DummyOptions {
  id: number;
  pos: Vec3;
  kind?: Exclude<CharacterKind, 'player'>;
  yaw?: number;
  hp?: number;
  /** Multiplier on incoming damage (0.5 = shogun-like armour). */
  damageTakenMul?: number;
  /** Respawn with full HP this many seconds after dying (0 = stay dead). */
  reviveAfter?: number;
  /** Starts 'unaware' (assassinable); any hit makes it 'alert'. Default 'alert'. */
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
  pos: Vec3;
  vel: Vec3 = { x: 0, y: 0, z: 0 };
  yaw: number;
  /** Every hit received, newest last (for tests). */
  readonly log: HitInfo[] = [];
  private aware: Awareness;
  private deadTime = 0;
  private hurt = 0;
  private assassinated = false;
  private grounded = false;
  private placed = false;

  constructor(private opts: DummyOptions) {
    this.id = opts.id;
    this.kind = opts.kind ?? 'ninja';
    this.groupId = opts.groupId ?? 0;
    this.pos = { ...opts.pos };
    this.yaw = opts.yaw ?? 0;
    this.health = new Health(opts.hp ?? 30);
    this.aware = opts.awareness ?? 'alert';
  }

  private get size() {
    return BODY_SIZE[this.kind];
  }
  bounds(): Box3 {
    return bodyBox({ pos: this.pos, radius: this.size.radius, height: this.size.height });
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
  notice(ctx: SimContext, _at: Vec3, reason: AlertReason): void {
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
    this.vel = { ...hit.knockback };
    this.hurt = 0.3;
    this.assassinated = r.killed && hit.kind === 'assassination';
    if (!r.killed) this.notice(ctx, hit.pos, 'hit');
    return { applied: true, damage: r.damage, killed: r.killed };
  }

  update(ctx: SimContext): void {
    if (!this.placed) {
      this.placed = true;
      placeOnGround(ctx.physics, this.pos);
    }
    this.health.tick(ctx.dt);
    this.hurt = Math.max(0, this.hurt - ctx.dt);
    if (!this.alive()) {
      this.deadTime += ctx.dt;
      if (this.opts.reviveAfter && this.deadTime >= this.opts.reviveAfter) {
        this.health.reset();
        this.deadTime = 0;
        this.pos = { ...this.opts.pos };
        placeOnGround(ctx.physics, this.pos);
        this.vel = { x: 0, y: 0, z: 0 };
        this.aware = this.opts.awareness ?? 'alert';
      }
    }
    this.vel.y = applyGravity(this.vel.y, ctx.dt);
    if (this.grounded) {
      this.vel.x = approach(this.vel.x, 0, 40 * ctx.dt);
      this.vel.z = approach(this.vel.z, 0, 40 * ctx.dt);
    }
    const c = ctx.physics.moveAndCollide({ pos: this.pos, vel: this.vel, radius: this.size.radius, height: this.size.height }, ctx.dt, { wasGrounded: this.grounded });
    this.grounded = c.grounded;
  }

  view(): CharacterView {
    const anim: AnimState = !this.alive() ? (this.assassinated ? 'assassinated' : 'dead') : this.hurt > 0 ? 'hurt' : 'idle';
    return {
      id: this.id,
      kind: this.kind,
      pos: { ...this.pos },
      vel: { ...this.vel },
      yaw: this.yaw,
      anim,
      animTime: this.alive() ? 0 : this.deadTime,
      animProgress: this.alive() && this.hurt > 0 ? 1 - this.hurt / 0.3 : 0,
      comboIndex: 0,
      charge: 0,
      grounded: this.grounded,
      wallNormal: null,
      climbDir: null,
      height: this.size.height,
      hp: this.health.hp,
      maxHp: this.health.max,
      invulnerable: false,
      hitFlash: this.health.flash01,
      awareness: this.aware,
      hidden: false,
      aim: null,
      targetId: null,
    };
  }
}

/**
 * Minimal ShurikenFactory: flies straight and resolves the EARLIEST impact along each step's segment — a hostile
 * body (segmentBox entry t on the body box inflated by the shuriken radius) or a solid / the terrain (raycast t).
 * Replace with combat's CombatKit.shuriken.
 */
export const stubShuriken: ShurikenFactory = (ctx, spec) => {
  const id = ctx.nextId();
  const pos = { ...spec.pos };
  const vel = { ...spec.vel };
  let life = spec.life ?? 1.6;
  let live = true;
  let stuck = false;
  let spin = 0;
  const p: ProjectileLike = {
    id,
    alive: () => live,
    update(c) {
      if (stuck) {
        life -= c.dt;
        if (life <= 0) live = false;
        return;
      }
      const d = { x: vel.x * c.dt, y: vel.y * c.dt, z: vel.z * c.dt };
      const next = { x: pos.x + d.x, y: pos.y + d.y, z: pos.z + d.z };
      const wall = c.physics.raycast(pos, next);
      let bestT = wall ? wall.t : Infinity;
      let target: Actor | null = null;
      for (const a of c.actors) {
        if (!a.alive() || a.faction === spec.faction) continue;
        const h = segmentBox(pos, d, inflateBox(a.bounds(), 0.18));
        if (h && h.t < bestT) {
          bestT = h.t;
          target = a;
        }
      }
      if (target) {
        const at = { x: pos.x + d.x * bestT, y: pos.y + d.y * bestT, z: pos.z + d.z * bestT };
        const sp = Math.hypot(vel.x, vel.z) || 1;
        deliverHit(c, target, { attackerId: spec.ownerId, kind: spec.hitKind, damage: spec.damage, knockback: { x: (vel.x / sp) * 2.5, y: 1, z: (vel.z / sp) * 2.5 }, pos: at, heavy: false, ...(spec.poiseDamage !== undefined ? { poiseDamage: spec.poiseDamage } : {}) });
        c.events.emit('projectileImpact', { projectileId: id, pos: { ...at }, normal: { x: -vel.x / sp, y: 0, z: -vel.z / sp }, onEntity: true });
        live = false;
        return;
      }
      if (wall) {
        pos.x = wall.point.x;
        pos.y = wall.point.y;
        pos.z = wall.point.z;
        stuck = true;
        life = 2;
        c.events.emit('projectileImpact', { projectileId: id, pos: { ...pos }, normal: wall.normal, onEntity: false });
        return;
      }
      pos.x = next.x;
      pos.y = next.y;
      pos.z = next.z;
      spin += 30 * c.dt;
      life -= c.dt;
      if (life <= 0) live = false;
    },
    view: () => ({ id, kind: spec.kind ?? 'shuriken', owner: spec.faction, pos: { ...pos }, vel: { ...vel }, spin, stuck }),
  };
  return p;
};
