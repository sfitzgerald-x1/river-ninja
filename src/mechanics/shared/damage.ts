// Damage, health and knockback helpers shared by player combat, ninjas and the shogun. Owned by the mechanics lead.
//
// WHO EMITS WHAT
//   attacker side  — always go through deliverHit(): it calls target.receiveHit() and emits `hit` (applied),
//                    `deflect` (blocked by armour / invulnerability, NOT when evaded by a dodge), plus the
//                    hit-stop (`timeScale`) and `shake` for that hit kind (tuning.ts FEEL).
//   victim side    — receiveHit() applies damage/knockback to itself and emits only victim-owned events:
//                    player: `playerDamaged`, `playerDied`, `perfectDodge`;  boss: `bossDefeated`.
import type { Actor, HitInfo, HitKind, HitResult, SimContext } from '../../core/contract';
import type { Vec2 } from '../../core/math';
import { clamp, norm } from '../../core/math';
import { FEEL } from './tuning';

/**
 * Mechanics-internal hit: the contract HitInfo plus poise damage. Everything built by makeHit() is one.
 * STAGGER RULES (captain decision, contract.ts HitInfo.heavy):
 *  - ninjas and the player: `heavy` always staggers (NINJA.staggerTime / PLAYER.hitstunHeavy); light hits cause
 *    hurt / hitstun only.
 *  - shoguns: ignore hit-stagger entirely. They stagger ONLY when their poise pool breaks. Each hit removes
 *    poiseOf(hit) from the pool — independent of HP resistance (never scaled by damageTakenMul).
 */
export interface MechanicsHitInfo extends HitInfo {
  /** Poise removed from targets that have a poise pool (shoguns). Attackers set it from COMBAT (`poise` fields). */
  poiseDamage?: number;
}

/** Poise damage carried by a hit; hits that do not say (stubs, hazards) count their raw damage. */
export const poiseOf = (hit: HitInfo): number => (hit as MechanicsHitInfo).poiseDamage ?? hit.damage;

/** receiveHit() may return this richer result (it is assignable to the contract's HitResult). */
export interface HitResultEx extends HitResult {
  /** The hit was avoided by dodge i-frames / post-hit invulnerability: no `deflect` spark is emitted. */
  evaded?: boolean;
  /** The target was staggered / poise-broken by this hit. */
  staggered?: boolean;
}

export const NO_HIT: Readonly<HitResultEx> = Object.freeze({ applied: false, damage: 0, killed: false });
export const EVADED: Readonly<HitResultEx> = Object.freeze({ applied: false, damage: 0, killed: false, evaded: true });

/** HP pool with post-hit invulnerability and hit-flash timers. One per actor. */
export class Health {
  hp: number;
  /** Seconds of invulnerability left (post-hit mercy window). */
  invuln = 0;
  /** Seconds of hit flash left. */
  flash = 0;
  /** Seconds since damage was last taken. */
  sinceHit = Infinity;

  constructor(
    public max: number,
    private flashTime = 0.18,
  ) {
    this.hp = max;
  }

  get alive(): boolean {
    return this.hp > 0;
  }

  /** 0..1 for CharacterView.hitFlash. */
  get flash01(): number {
    return clamp(this.flash / this.flashTime, 0, 1);
  }

  tick(dt: number): void {
    this.invuln = Math.max(0, this.invuln - dt);
    this.flash = Math.max(0, this.flash - dt);
    this.sinceHit += dt;
  }

  /** Subtract damage (already scaled by resistances). `invulnFor` starts the mercy window. */
  damage(amount: number, invulnFor = 0): { damage: number; killed: boolean } {
    if (!this.alive || amount <= 0) return { damage: 0, killed: false };
    const dealt = Math.min(this.hp, amount);
    this.hp -= dealt;
    this.flash = this.flashTime;
    this.sinceHit = 0;
    this.invuln = Math.max(this.invuln, invulnFor);
    return { damage: dealt, killed: this.hp <= 0 };
  }

  heal(amount: number): void {
    if (this.alive) this.hp = Math.min(this.max, this.hp + amount);
  }

  reset(): void {
    this.hp = this.max;
    this.invuln = 0;
    this.flash = 0;
    this.sinceHit = Infinity;
  }
}

/**
 * Knockback impulse pushing `target` away from `from`: horizontal `strength` px/s plus an upward pop of
 * `lift`·strength (y is down, so the pop is negative).
 */
export function knockbackFrom(from: Vec2, target: Vec2, strength: number, lift = 0.35): Vec2 {
  const dir = target.x >= from.x ? 1 : -1;
  return { x: dir * strength, y: -strength * lift };
}

export interface HitSpec {
  kind: HitKind;
  damage: number;
  /** Knockback strength px/s (direction: away from `from`, default the attacker's position). */
  knockback: number;
  heavy?: boolean;
  /** Poise damage (see MechanicsHitInfo). Player attacks: COMBAT.swipes[i].poise, spin poiseMin..Max, shurikenPoise. */
  poiseDamage?: number;
  /** Contact point for VFX; defaults to the target's body centre. */
  pos?: Vec2;
  from?: Vec2;
  lift?: number;
}

/** Build a hit (contract HitInfo + poiseDamage) from a spec. */
export function makeHit(attacker: Actor | { id: number; pos: Vec2 }, target: Actor, spec: HitSpec): MechanicsHitInfo {
  const b = target.bounds();
  return {
    attackerId: attacker.id,
    kind: spec.kind,
    damage: spec.damage,
    knockback: knockbackFrom(spec.from ?? attacker.pos, target.pos, spec.knockback, spec.lift),
    pos: spec.pos ?? { x: b.x + b.w / 2, y: b.y + b.h / 2 },
    heavy: spec.heavy ?? false,
    ...(spec.poiseDamage !== undefined ? { poiseDamage: spec.poiseDamage } : {}),
  };
}

/**
 * THE way to hit something. Calls target.receiveHit and emits `hit` / `deflect` + hit-stop + shake.
 * The hit object is passed to receiveHit untouched, so `poiseDamage` reaches the target (read it with poiseOf()).
 * Returns the (possibly extended) result so the attacker can react (pogo, combo, perfect-dodge whiff).
 */
export function deliverHit(ctx: SimContext, target: Actor, hit: MechanicsHitInfo): HitResultEx {
  const res = target.receiveHit(hit, ctx) as HitResultEx;
  if (res.applied) {
    const dir = norm(hit.knockback);
    ctx.events.emit('hit', {
      attackerId: hit.attackerId,
      targetId: target.id,
      pos: hit.pos,
      damage: res.damage,
      kind: hit.kind,
      dir: dir.x === 0 && dir.y === 0 ? { x: 1, y: 0 } : dir,
      killed: res.killed,
      heavy: hit.heavy,
    });
    const feel = FEEL[hit.kind];
    if (feel.duration > 0) ctx.events.emit('timeScale', { scale: feel.scale, duration: feel.duration });
    if (feel.trauma > 0) ctx.events.emit('shake', { trauma: res.killed ? Math.min(1, feel.trauma * 1.4) : feel.trauma });
  } else if (!res.evaded && target.alive()) {
    ctx.events.emit('deflect', { attackerId: hit.attackerId, targetId: target.id, pos: hit.pos });
  }
  return res;
}
