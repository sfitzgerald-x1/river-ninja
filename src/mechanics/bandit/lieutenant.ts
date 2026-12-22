// THE BANDIT LIEUTENANT (ninja class 'lieutenant'): the bandits' leader, first gatekeeper of the sakura maze, met with two
// ordinary bandits. A bandit in everything but his fight (senses, leash, walking, coming down from ledges: bandit.ts), and
// his fight asks ONE question at a time:
//   THE REAPING SWING  'sweep' tell 0.8 s → a step and a wide cut round him → a long opening. Nothing stops it: dodge it
//                      (roll through, jump it, get out of reach). After one or two ordinary swings, never twice running,
//                      never begun at a player it cannot reach.
//   THE GUARD          between attacks, for at most 2 s, blade upright: light swings and thrown weapons bounce off his front;
//                      ONE heavy stroke breaks it (as the Ronin's plain guard). Two bounces draw his ordinary swing.
//   THE CLEAVER SWING  the bandit's own.
// His men start no swing while he guards, winds the reaping swing up or recovers from it, and the three never show two
// warnings at once (bandit.ts LEADER_OF_SQUAD). After an attack he steps back and leaves them their turn.
import type { Actor, CharacterView, EnemySpawn, HitInfo, Level, SimContext } from '../../core/contract';
import { angleDiff, clamp, distXZ, forwardFromYaw, type Vec3 } from '../../core/math';

import { Health, type HitResultEx } from '../shared/damage';
import type { EnemyDeps } from '../shared/enemy';
import { facingWedge, type Wedge } from '../shared/hitbox';
import { yawToward } from '../shared/targeting';
import { BANDIT, COMBAT } from '../shared/tuning';
import { BANDIT_AI, BanditActor, LEADER_OF_SQUAD, type SquadLeader } from './bandit';

export const LIEUTENANT = {
  hp: 90, // the lead's start; measured at 90 / 110 / 130
  reap: {
    telegraph: 0.8,
    lock: 0.2, // s before the cut from which he no longer turns
    turnRate: 2.5, // rad/s during the tell until then
    step: 1.2, // m, taken over the end of the tell
    stepTime: 0.35, // s
    active: 0.15,
    recover: 1.3, // the opening
    radius: 2.4, // his blade's reach from his centre (Characters' drawn tip decides in the end)
    arcDeg: 220,
    low: 0.3, // m above his feet: the cut's band, waist-high — feet above `high` clear it
    high: 1.2,
  },
  guard: {
    arcDeg: 55, // half-angle of his closed front, the heavy samurai's and the Ronin's
    max: 2, // s it stays up at most
    min: 0.8, // s before he attacks out of it (min … max drawn per guard, up to `hold`)
    hold: 1.6,
    again: 0.5, // s lowered before he may raise it again
    range: 3.2, // m: he raises it at a player this near
    walkIn: 1.8, // m/s behind it
    bounces: 2, // light swings into it that draw his ordinary swing…
    bounceWindow: 1.2, // …within this long
    stagger: 1.4, // s, broken
  },
  /** s after his attack before he attacks again: his men's turn while one lives, else a breath. */
  yieldMen: 2.2,
  yieldAlone: 0.4,
  stepBack: 4.2, // m he falls back to while it is their turn
  crowd: 2.2, // m: a player who stays this close on him gets the guard instead
  finishHpFrac: 0.5,
} as const;

/** What breaks a raised guard: the Ronin's list. (A light counter after a perfect dodge cannot be told from any other light
 *  swing by the hit alone: its heavy form breaks it, its light form bounces.) */
export function breaksGuard(hit: HitInfo): boolean {
  switch (hit.kind) {
    case 'heavy':
    case 'launcher':
    case 'sprintSlash':
    case 'legSweep':
      return true;
    case 'drop':
      return !!hit.heavy;
    case 'spin':
      return ((hit as { poiseDamage?: number }).poiseDamage ?? 0) >= COMBAT.spin.poiseMax - 1e-6;
    default:
      return false;
  }
}

export class LieutenantActor extends BanditActor implements SquadLeader {
  override readonly health = new Health(LIEUTENANT.hp);
  /** Shared isMajorEnemy: a stealth strike is never a kill. */
  readonly major = true;
  private reaping = false;
  private swings = 0; // ordinary swings since the last reaping swing
  private guardUp = false;
  private guardT = 0;
  private guardLen = 0;
  private guardAgain = -Infinity;
  private bounced: number[] = [];
  private broken = false;
  private yieldUntil = -Infinity;
  /** Bench counters. */
  readonly stats = { guards: 0, breaks: 0, bounces: 0, reaps: 0, swings: 0 };

  // ---------------------------------------------------------------- the guard
  guardLevel(): 'deflect' | 'open' {
    return this.guardUp && this.action === 'none' && this.alive() ? 'deflect' : 'open';
  }
  guardBroken(): boolean {
    return this.alive() && this.broken && this.action === 'stagger';
  }
  inFront(p: Vec3): boolean {
    const dx = p.x - this.pos.x;
    const dz = p.z - this.pos.z;
    return dx * dx + dz * dz < 1e-9 || Math.abs(angleDiff(this.yaw, Math.atan2(dx, dz))) <= (LIEUTENANT.guard.arcDeg * Math.PI) / 180 + 1e-9;
  }
  private lower(ctx: SimContext): void {
    if (!this.guardUp) return;
    this.guardUp = false;
    this.guardAgain = ctx.time + LIEUTENANT.guard.again;
  }
  /** SquadLeader: his men hold back now. */
  holds(): boolean {
    return this.guardLevel() === 'deflect' || (this.reaping && (this.action === 'windup' || this.action === 'active' || this.action === 'recover'));
  }

  override receiveHit(hit: HitInfo, ctx: SimContext): HitResultEx {
    const p = ctx.player;
    const his = !!p && hit.attackerId === p.id;
    if (his && this.guardLevel() === 'deflect' && this.inFront(p.pos) && hit.kind !== 'assassination' && hit.kind !== 'fire') {
      if (!breaksGuard(hit)) {
        this.squad?.wake();
        this.becomeAlert(ctx, 'hit', { ...p.pos });
        this.stats.bounces++;
        if (hit.kind !== 'shuriken') {
          this.bounced = this.bounced.filter((t) => ctx.time - t <= LIEUTENANT.guard.bounceWindow);
          this.bounced.push(ctx.time);
        }
        return { applied: false, damage: 0, killed: false, deflected: true };
      }
      this.stats.breaks++;
      this.lower(ctx);
      const r = super.receiveHit(hit, ctx);
      if (r.applied && !r.killed) {
        // (whatever broke it, he reels: a leg cut's fall is the one that takes him down instead)
        if (this.action !== 'down') this.setAction('stagger', LIEUTENANT.guard.stagger);
        this.broken = true;
        return { ...r, staggered: true };
      }
      return r;
    }
    // nothing stops the reaping swing once its warning is up: the hit costs him health and no more
    if (this.reaping && (this.action === 'windup' || this.action === 'active') && this.alive() && hit.kind !== 'finisher') {
      const r = this.health.damage(hit.damage);
      if (r.killed) this.die(false, hit);
      return { applied: true, damage: r.damage, killed: r.killed };
    }
    return super.receiveHit(hit, ctx);
  }
  override canBeAssassinatedBy(): boolean {
    return false;
  }
  override finishable(): boolean {
    return super.finishable() && this.health.hp <= this.health.max * LIEUTENANT.finishHpFrac;
  }

  // ---------------------------------------------------------------- update
  override update(ctx: SimContext): void {
    super.update(ctx);
    if (this.squad && LEADER_OF_SQUAD.get(this.squad) !== this) LEADER_OF_SQUAD.set(this.squad, this);
    if (this.action !== 'none' || this.aware !== 'alert' || this.dead) this.lower(ctx);
    if (this.action !== 'stagger') this.broken = false;
    if (this.action !== 'windup' && this.action !== 'active' && this.action !== 'recover') this.reaping = false;
  }
  private menAlive(): boolean {
    for (const m of this.squad!.members.values()) if ((m as unknown) !== this && m.alive()) return true;
    return false;
  }

  protected override combat(ctx: SimContext): void {
    const G = LIEUTENANT.guard;
    const t = this.target(ctx);
    const level = !!t && this.grounded && Math.abs(t.at.y - this.pos.y) <= 1;
    const d = t ? distXZ(this.pos, t.at) : Infinity;
    const theirs = !this.guardUp && ctx.time < this.yieldUntil && this.menAlive();
    if (!t || !level || d > (theirs ? LIEUTENANT.stepBack + 1 : G.range + (this.guardUp ? 0.8 : 0))) {
      this.lower(ctx);
      super.combat(ctx);
      return;
    }
    const face = yawToward(this.pos, t.at);
    // THEIR TURN: he falls back and leaves his men the player; one who stays on him meets the guard
    if (theirs && d > LIEUTENANT.crowd) {
      this.releaseMelee();
      if (d < LIEUTENANT.stepBack) {
        const l = Math.max(d, 1e-3);
        this.moveTo(ctx, { x: this.pos.x + ((this.pos.x - t.at.x) / l) * 2, y: this.pos.y, z: this.pos.z + ((this.pos.z - t.at.z) / l) * 2 }, BANDIT.walkSpeed, 0.2);
      }
      this.wantYaw = face;
      return;
    }
    if (!this.guardUp && ctx.time >= this.guardAgain) {
      this.guardUp = true;
      this.guardT = 0;
      this.guardLen = this.rng.range(G.min, G.hold);
      this.bounced = [];
      this.stats.guards++;
    }
    if (!this.guardUp) {
      this.wantYaw = face; // (lowered for a moment: he stands and faces him)
      return;
    }
    this.guardT += ctx.dt;
    const drawn = this.bounced.length >= G.bounces;
    if ((drawn || this.guardT >= this.guardLen) && this.attack(ctx, t.actor, t.at, d, drawn)) {
      this.lower(ctx);
      return;
    }
    if (this.guardT >= G.max - 1e-9) {
      this.lower(ctx);
      this.wantYaw = face;
      return;
    }
    if (d > BANDIT_AI.engageDistance + 0.2) this.moveTo(ctx, t.at, G.walkIn, BANDIT_AI.engageDistance);
    this.wantYaw = face;
  }
  /** One attack out of the guard: `riposte` = the ordinary swing two bounces drew. */
  private attack(ctx: SimContext, foe: Actor, at: Vec3, d: number, riposte: boolean): boolean {
    this.rearmAt = -Infinity;
    const reap = !riposte && this.swings > 0 && (this.swings >= 2 || d > BANDIT_AI.swingStart || this.rng.chance(0.5));
    if (reap) {
      if (!this.canReach(ctx, foe, at, d) || !this.openStrike(ctx, at, LIEUTENANT.reap.telegraph, 'sweep')) return false;
      this.reaping = true;
      this.swings = 0;
      this.stats.reaps++;
      return true;
    }
    if (d > BANDIT_AI.swingStart || Math.abs(angleDiff(this.yaw, yawToward(this.pos, at))) > (BANDIT_AI.swingConeDeg * Math.PI) / 180) return false;
    if (!this.openStrike(ctx, at, BANDIT.swing.telegraph, 'slash')) return false;
    this.reaping = false;
    this.swings++;
    this.stats.swings++;
    return true;
  }
  /** (the lead: no attack started that he knows cannot arrive) step and blade reach him, nothing solid between, footing for the step. */
  private canReach(ctx: SimContext, foe: Actor, at: Vec3, d: number): boolean {
    const L = LIEUTENANT.reap;
    const b = foe.bounds();
    if (d > L.step + L.radius + (b.max.x - b.min.x) / 2 - 0.3) return false;
    if (!ctx.physics.lineOfSight({ x: this.pos.x, y: this.pos.y + 1, z: this.pos.z }, { x: at.x, y: at.y + 1, z: at.z })) return false;
    const s = Math.min(L.step, Math.max(0, d - BANDIT_AI.shuffleStop));
    const l = Math.max(d, 1e-3);
    return s < 1e-3 || this.supported(ctx, this.pos, this.pos.x + ((at.x - this.pos.x) / l) * s, this.pos.z + ((at.z - this.pos.z) / l) * s);
  }
  /** (bandit.ts would swing on its own as he walks in: his attacks only ever come out of the guard) */
  protected override startSwing(): boolean {
    return false;
  }

  protected override runAction(ctx: SimContext): void {
    const L = LIEUTENANT.reap;
    const was = this.action;
    if (!this.reaping || (was !== 'windup' && was !== 'active' && was !== 'recover')) {
      super.runAction(ctx);
      if (was === 'active' && this.action === 'recover') this.giveWay(ctx, BANDIT.swing.recover);
      if (was === 'recover' && this.action === 'none') this.cooldown = 0;
      return;
    }
    this.actionT += ctx.dt;
    const done = this.actionT >= this.actionLen - 1e-9;
    if (was === 'windup') {
      const t = this.target(ctx);
      const left = this.actionLen - this.actionT;
      this.wantYaw = this.yaw;
      if (t && left > L.lock) this.wantYaw = this.yaw + clamp(angleDiff(this.yaw, yawToward(this.pos, t.at)), -L.turnRate * ctx.dt, L.turnRate * ctx.dt);
      if (left <= L.stepTime && (!t || distXZ(this.pos, t.at) > BANDIT_AI.shuffleStop)) {
        const f = forwardFromYaw(this.yaw);
        this.wish = { x: (f.x * L.step) / L.stepTime, z: (f.z * L.step) / L.stepTime };
      }
      if (done) {
        this.attackYaw = this.yaw;
        this.setAction('active', L.active);
        this.strike(ctx, true);
      }
    } else if (was === 'active') {
      if (!done) this.strike(ctx, false);
      else {
        this.windupDone();
        this.mine()?.cancelSlash(this.id);
        this.releaseMelee();
        this.setAction('recover', L.recover);
        this.giveWay(ctx, L.recover);
      }
    } else if (done) {
      this.endAction();
      this.cooldown = 0;
    }
  }
  private giveWay(ctx: SimContext, recover: number): void {
    this.yieldUntil = ctx.time + recover + (this.menAlive() ? LIEUTENANT.yieldMen : LIEUTENANT.yieldAlone);
    this.guardAgain = ctx.time + recover + (this.menAlive() ? 0 : LIEUTENANT.yieldAlone);
  }
  override committedSwing(): boolean {
    return this.reaping ? this.action === 'windup' || this.action === 'active' : super.committedSwing();
  }
  protected override cutTilt(): number {
    return this.reaping ? 0 : super.cutTilt();
  }
  override wedge(): Wedge {
    if (!this.reaping) return super.wedge();
    const L = LIEUTENANT.reap;
    const c = { x: this.pos.x, y: this.pos.y + 1, z: this.pos.z };
    return { ...facingWedge(c, this.action === 'active' ? this.attackYaw : this.yaw, L.radius, L.arcDeg, 0), yMin: this.pos.y + L.low, yMax: this.pos.y + L.high };
  }

  override view(): CharacterView {
    const v = super.view();
    return {
      ...v,
      ninjaClass: 'lieutenant',
      // which swing is running, through its warning, cut and recovery: 0 the ordinary one, 1 the reaping swing
      comboIndex: this.reaping ? 1 : 0,
      ...(this.reaping && this.action === 'windup' ? { telegraph: 'sweep' as const } : {}),
      guard: this.guardLevel(),
      guardArcDeg: LIEUTENANT.guard.arcDeg,
      guardBroken: this.guardBroken(),
    };
  }
}

/** EnemyFactory for `class: 'lieutenant'` ninja spawns. */
export const createLieutenant = (spawn: EnemySpawn, _level: Level, deps: EnemyDeps): LieutenantActor => new LieutenantActor(spawn, deps);
export const isLieutenant = (a: Actor): a is LieutenantActor => a instanceof LieutenantActor;
