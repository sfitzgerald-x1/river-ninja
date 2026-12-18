// The Player actor (3D): composes the parkour Motor + Health + an injected PlayerCombatModule and implements
// PlayerActor. Follows the per-step order, the receiveHit flow, the no-stale-state rules and the hazard rule of
// docs/mechanics/plan.md §1.1 (reference: shared/testing/stubs.ts StubPlayer).
import type { Awareness, CharacterView, HitInfo, SimContext } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { distXZ } from '../../core/math';
import { EVADED, Health, NO_HIT, type HitResultEx } from '../shared/damage';
import type { StealthProfile } from '../shared/perception';
import { applySeparation } from '../shared/separation';
import { canAttackIn, FREE, noCombat, type MotorDirective, type MotorView, type PlayerActor, type PlayerCombatModule, type PlayerHud, type PlayerOptions } from '../shared/player';
import { MOVE, PLAYER, PLAYER_ID, STEALTH } from '../shared/tuning';
import { LOCAL, Motor } from './motor';

export class Player implements PlayerActor {
  readonly id: number;
  readonly kind = 'player' as const;
  readonly faction = 'player' as const;
  readonly health = new Health(PLAYER.maxHp, PLAYER.hitFlashTime);
  /** The concrete motor (debug HUD, tests); other modules use `motor` (MotorView). */
  readonly body: Motor;
  private combat: PlayerCombatModule;
  /** Directive in force for THIS step (view / receiveHit); FREE while hurt / dead, after respawn and from a dodge start. */
  private directive: MotorDirective = FREE;
  private perfectSerial = -1;
  private hidden = false;
  private noise = 0;
  private deadTime = 0;
  private regenT = 0;
  /** Respawn point: the last checkpoint touched (initially the spawn). */
  respawnPoint: Vec3;
  checkpointId: number | null = null;

  constructor(opts: PlayerOptions) {
    this.id = opts.id ?? PLAYER_ID;
    this.body = new Motor(this.id, opts.spawn, opts.yaw ?? 0);
    // bodies are solid to each other (shared/separation.ts): applied inside every free-moving collision move, with the
    // velocity the mode has just set, so running at a body stops at it; a dodge passes through
    this.body.beforeMove = (ctx, body, grounded) => {
      if (this.alive()) applySeparation(ctx, this, body, grounded);
    };
    this.respawnPoint = { ...opts.spawn };
    this.combat = opts.combat ?? noCombat();
  }

  get motor(): MotorView {
    return this.body;
  }
  /** The motor's own vector (mutations move the player — tests and teleports rely on it). */
  get pos(): Vec3 {
    return this.body.pos;
  }
  get vel(): Vec3 {
    return this.body.vel;
  }
  get yaw(): number {
    return this.body.yaw;
  }
  bounds(): Box3 {
    return this.body.bounds();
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
    return { sneaking: this.body.sneaking, hidden: this.hidden, noiseRadius: this.noise };
  }
  hud(): PlayerHud {
    return { ...this.combat.hud(), hp: this.health.hp, maxHp: this.health.max, hidden: this.hidden, dead: !this.alive() };
  }
  /** The directive in force this step (debug HUD). */
  currentDirective(): Readonly<MotorDirective> {
    return this.directive;
  }

  /** Drop everything combat asked for and every stealth output (hurt / death / respawn / dodge start). */
  private clearCombatState(): void {
    this.directive = FREE;
    this.hidden = false;
    this.noise = 0;
  }

  respawn(pos: Vec3, ctx: SimContext): void {
    this.body.reset(pos, ctx.physics);
    this.health.reset();
    this.deadTime = 0;
    this.regenT = 0;
    this.perfectSerial = -1;
    this.clearCombatState();
    this.combat.interrupt('respawn');
    ctx.events.emit('playerRespawn', { pos: { ...this.body.pos } });
  }

  /** Teleport without healing or events (POC T key). Ignored while dead (use respawn). */
  teleport(pos: Vec3, ctx: SimContext, yaw?: number): void {
    if (!this.alive()) return;
    this.body.reset(pos, ctx.physics, yaw);
    this.clearCombatState();
  }

  private die(ctx: SimContext, knockback?: Vec3): void {
    this.body.die(knockback);
    this.deadTime = 0;
    this.clearCombatState();
    this.combat.interrupt('dead');
    ctx.events.emit('playerDied', { pos: { ...this.body.pos } });
  }

  receiveHit(hit: HitInfo, ctx: SimContext): HitResultEx {
    if (!this.alive()) return NO_HIT;
    if (this.body.dodgeInvulnerable) {
      if (this.perfectSerial !== this.body.dodgeSerial) {
        this.perfectSerial = this.body.dodgeSerial;
        ctx.events.emit('perfectDodge', { id: this.id, pos: { ...this.body.pos } });
      }
      return EVADED;
    }
    if (this.health.invuln > 0 || this.directive.invulnerable) return EVADED;
    const r = this.health.damage(hit.damage, PLAYER.hurtInvuln);
    this.regenT = 0;
    ctx.events.emit('playerDamaged', { hp: this.health.hp, maxHp: this.health.max, amount: r.damage });
    if (r.killed) this.die(ctx, hit.knockback);
    else {
      this.body.hurt(hit.knockback, hit.heavy);
      this.clearCombatState();
      this.combat.interrupt('hurt');
    }
    return { applied: true, damage: r.damage, killed: r.killed };
  }

  update(ctx: SimContext): void {
    const dt = ctx.dt;
    const m = this.body;
    // 1. timers: health, respawn, regen, checkpoints
    this.health.tick(dt);
    if (m.mode === 'dead') {
      this.directive = FREE;
      this.hidden = false;
      this.noise = 0;
      this.deadTime += dt;
      if (this.deadTime >= PLAYER.respawnDelay - 1e-9) this.respawn(this.respawnPoint, ctx);
      else m.step(ctx, ctx.input, FREE);
      return;
    }
    // one-time placement + ground support BEFORE combat reads the motor (first update; respawn resolves its own)
    m.prepare(ctx.physics);
    this.regen(dt);
    this.checkpoints(ctx);
    // 2. combat decides (not consulted while hurt: the directive is FREE)
    const d = (this.directive = m.mode === 'hurt' ? FREE : this.combat.update(ctx, this, m));
    // 3. motor
    const res = m.step(ctx, ctx.input, d);
    if (res.dodgeStarted) {
      this.directive = FREE; // the dodge cancels the combat action: its anim / invulnerability / noise must not linger
      this.combat.interrupt('dodge');
    } else if (res.modeChanged && !canAttackIn(m.mode) && !['hurt', 'dead'].includes(m.mode as string)) {
      this.combat.interrupt('parkour');
      // the cancelled action is gone for the rest of this step too; only the lock-on survives
      const keep: MotorDirective = { ...FREE };
      if (d.targetId !== undefined) keep.targetId = d.targetId;
      if (d.faceYaw !== undefined) keep.faceYaw = d.faceYaw;
      this.directive = keep;
    }
    // hazards: −1 pip (not during the mercy window), back to safe ground (dead only at 0 HP)
    const b = m.bounds();
    if (ctx.physics.inZone(b, 'killVolume') || ctx.physics.inZone(b, 'deepWater') || m.pos.y < ctx.level.bounds.min.y + 2) {
      if (this.health.invuln <= 0) {
        const r = this.health.damage(PLAYER.hazardDamage, PLAYER.hurtInvuln);
        this.regenT = 0;
        ctx.events.emit('playerDamaged', { hp: this.health.hp, maxHp: this.health.max, amount: r.damage });
        if (r.killed) {
          this.die(ctx);
          return;
        }
      }
      this.returnToSafeGround(ctx);
      this.clearCombatState();
      this.combat.interrupt('hurt');
      return;
    }
    // 4. stealth outputs
    const dd = this.directive;
    this.hidden = m.sneaking && ctx.physics.inZone(b, 'grass') && !dd.anim;
    this.noise = Math.max(this.moveNoise(res.landImpact), dd.noise ?? 0);
  }

  /**
   * Hazard return (review B1): candidates are validated at the pose they will actually SETTLE at (Motor.safePose).
   * Order: the recent shoreline (last dry, hazard-free grounded pose) and rings around it (0.5 m steps out to 3 m,
   * nearest first); then the long-lived validated last safe ground and rings around it; then the last checkpoint;
   * then the level spawn.
   */
  private returnToSafeGround(ctx: SimContext): void {
    const m = this.body;
    const ph = ctx.physics;
    const cands: Vec3[] = [];
    const around = (base: Vec3) => {
      cands.push({ ...base });
      for (let r = 0.5; r <= 3 + 1e-9; r += 0.5) {
        const n = Math.max(8, Math.round((2 * Math.PI * r) / 0.5));
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2;
          const x = base.x + Math.cos(a) * r;
          const z = base.z + Math.sin(a) * r;
          cands.push({ x, y: ph.groundHeight(x, z, base.y + 1.5).y, z });
        }
      }
    };
    around(m.shore);
    around(m.lastSafe);
    cands.push({ ...this.respawnPoint }, { ...ctx.level.spawns.player });
    for (const c of cands) {
      const placed = m.placedSafe(c, ph);
      if (placed) {
        m.reset(placed, ph);
        return;
      }
    }
    m.reset(ctx.level.spawns.player, ph);
  }

  private moveNoise(landImpact: number): number {
    const m = this.body;
    let n = 0;
    const sp = m.speedXZ();
    if (m.skimming) n = STEALTH.noiseSprint;
    else if (m.mode === 'ground' && m.grounded && sp >= 0.5 && (!m.sneaking || m.wading)) {
      if (m.crouched && sp > MOVE.sneakSpeed + 0.5) n = STEALTH.noiseRun; // crouch-braking out of a slide
      else n = m.sprinting && sp > MOVE.runSpeed * 0.95 ? STEALTH.noiseSprint : sp > MOVE.runSpeed + 1 ? STEALTH.noiseSprint : sp > MOVE.walkSpeed + 0.5 && !m.crouched ? STEALTH.noiseRun : STEALTH.noiseWalk;
      if (m.wading) n *= LOCAL.waterNoiseMul; // shallow water is loud, sneaking or not
    } else if (m.mode === 'slide' || m.mode === 'wallRun' || m.mode === 'dodge') n = STEALTH.noiseRun;
    else if (m.mode === 'swim' && sp >= 0.5) n = STEALTH.noiseWalk;
    if (landImpact > STEALTH.noiseLandSpeed) n = Math.max(n, STEALTH.noiseLand);
    return n;
  }

  private regen(dt: number): void {
    const h = this.health;
    if (h.hp >= h.max || h.sinceHit < PLAYER.regenDelay) {
      this.regenT = 0;
      return;
    }
    this.regenT += dt;
    if (this.regenT >= PLAYER.regenInterval - 1e-9) {
      this.regenT -= PLAYER.regenInterval;
      h.heal(1);
    }
  }

  private checkpoints(ctx: SimContext): void {
    for (const cp of ctx.level.checkpoints) {
      if (distXZ(cp.pos, this.body.pos) > PLAYER.checkpointRadius || Math.abs(cp.pos.y - this.body.pos.y) > PLAYER.checkpointRadius) continue;
      if (this.health.hp < this.health.max) this.health.heal(this.health.max);
      if (this.checkpointId !== cp.id) {
        this.checkpointId = cp.id;
        this.respawnPoint = { ...cp.pos };
        ctx.events.emit('checkpoint', { id: cp.id, pos: { ...cp.pos } });
      }
    }
  }

  view(): CharacterView {
    const m = this.body;
    const o = this.directive.anim;
    return {
      id: this.id,
      kind: 'player',
      pos: { ...m.pos },
      vel: { ...m.vel },
      yaw: m.yaw,
      anim: o?.anim ?? m.anim,
      animTime: o?.time ?? m.animTime,
      animProgress: o?.progress ?? m.animProgress(),
      comboIndex: o?.comboIndex ?? 0,
      charge: o?.charge ?? 0,
      grounded: m.grounded,
      wallNormal: m.wallNormal ? { ...m.wallNormal } : null,
      climbDir: m.mode === 'climb' && m.climbDir ? { ...m.climbDir } : null,
      height: m.height,
      hp: this.health.hp,
      maxHp: this.health.max,
      invulnerable: m.dodgeInvulnerable || !!this.directive.invulnerable,
      hitFlash: this.health.flash01,
      awareness: 'unaware',
      hidden: this.hidden,
      aim: o?.aim ?? null,
      targetId: this.directive.targetId ?? null,
    };
  }
}
