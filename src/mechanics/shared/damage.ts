// Damage, health, poise and knockback helpers shared by player combat, ninjas and the shogun (3D).
// Owned by the mechanics lead.
//
// WHO EMITS WHAT
//   attacker side  — always go through deliverHit(): it calls target.receiveHit() and emits `hit` (applied),
//                    `deflect` (stopped by armour / invulnerability, NOT when evaded by a dodge), plus the
//                    hit-stop (`timeScale`) and `shake` for that hit kind (tuning.ts FEEL).
//   victim side    — receiveHit() applies damage / knockback to itself and emits only victim-owned events:
//                    player: `playerDamaged`, `playerDied`, `perfectDodge`;  boss: `bossDefeated`.
import { hitCrossesEdge, turnsStandingBy } from './battle';
import type { Actor, HitInfo, HitKind, HitResult, SimContext } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { boxCenter, clamp, norm3 } from '../../core/math';
import { evadesStar, starWasted, struckUnderStarRule, underStarRule } from './starGuard';
import { ABILITY, FEEL } from './tuning';
import { assassinationNoise } from './perception';

/**
 * Mechanics-internal hit: the contract HitInfo plus poise damage. Everything built by makeHit() is one.
 * STAGGER RULES (captain decision, contract.ts HitInfo.heavy):
 *  - ninjas and the player: `heavy` always staggers (NINJA.staggerTime / PLAYER.hitstunHeavy); light hits cause
 *    hurt / hitstun only.
 *  - shoguns: ignore hit-stagger entirely. They stagger ONLY when their poise pool breaks. Each hit removes
 *    poiseOf(hit) from the pool — independent of HP resistance (never scaled by damageTakenMul).
 */
export interface MechanicsHitInfo extends HitInfo {
  /** First swipe on the target named when a sneak or Phase backstab began. The attack itself breaks concealment. */
  backstab?: true;
  /**
   * ASK, DON'T HIT: deliver the hit through every gate as usual, but if the receiver WOULD TAKE it, it applies nothing
   * and answers `withheld` (no damage, no stagger, no knockback, no event). Every refusal runs exactly as for a real hit
   * (dodge i-frames and their `perfectDodge`, mercy, phase, an encounter's contact gate and its stamps). For an attack
   * whose damage comes later than its contact test (a rush that ends in a planted cut): the run asks, the cut hits.
   * ONLY THE PLAYER honours it (`Player`, `StubPlayer`); any other receiver treats the hit as real: never send it to one.
   */
  conditional?: true;
  /** Poise removed from targets that have a poise pool (shoguns). Attackers set it from COMBAT (`poise` fields). */
  poiseDamage?: number;
  /**
   * Armour-piercing (the HEAVY stroke, the launcher): receivers skip their armour / guard multipliers below 1
   * (`armourMul`). Exposure bonuses (stagger, stun, exposed, ambush) still apply.
   */
  pierce?: boolean;
  /** Launch speed (m/s, up) for light enemies on the ground (tuning LAUNCH); majors ignore it. */
  launch?: number;
  /** A burst's hit on anyone but its direct target (`pos` = the burst origin): area damage, not an aimed blow. */
  splash?: boolean;
  /**
   * The hit arrives by a PROJECTILE the attacker threw (the player's Fire bolt and its burst; shurikens are recognised
   * by their kind). Receivers that cut projectiles out of the air — a boss answering chip damage it cannot reach, a
   * latched reset — test `isThrownHit`, never `kind === 'shuriken'` alone.
   */
  thrown?: boolean;
  /** Where the thing was thrown from (the player's shuriken: its start). Who is hit by a player he does not see learns the place
   *  from it. Absent: receivers take the attacker's place at the hit. */
  thrownFrom?: Vec3;
  /** The CHARGE LEVEL of the player's Fire bolt that made this hit (direct or splash): 1 a tap, 2 / 3 held
   *  (ABILITY.fire.levels). Absent = 1. Damage, poise and knockback already arrive as values on the hit; receivers read
   *  the level only through `castBreakOf`. */
  level?: 1 | 2 | 3;
  /** The thing that delivered this hit: a projectile's id (its `throw` event's `projectileId`) on its direct hit and on
   *  its burst / splash. Absent for a body's own blow. */
  sourceId?: number;
}

/** The armour / guard multiplier a receiver applies to this hit: `mul`, or 1 when the hit pierces a reduction. */
export const armourMul = (hit: HitInfo, mul: number): number => ((hit as MechanicsHitInfo).pierce && mul < 1 ? 1 : mul);
/** True for a hit delivered by something thrown: a shuriken, or any hit marked `thrown` (the player's Fire). */
export const isThrownHit = (hit: HitInfo): boolean => hit.kind === 'shuriken' || (hit as MechanicsHitInfo).thrown === true;
/**
 * A hit's weight toward a casting boss's cast-break count (the Dragon Empress, the Shogun master: `breakShurikens`
 * thrown hits break a cast): a shuriken 1; a DIRECT Fire bolt by its charge level — ABILITY.fire.levels[level − 1]
 * .castBreakWeight (2 / 3 / 4, so a level-3 bolt breaks a cast alone); a Fire burst's splash and any burn tick 0;
 * everything else 0 (a drop attack breaks a cast by its own rule).
 */
export function castBreakOf(hit: HitInfo): number {
  if (hit.kind === 'shuriken') return 1;
  const h = hit as MechanicsHitInfo;
  if (hit.kind !== 'fire' || h.thrown !== true || h.splash === true) return 0;
  // read so that this file also compiles against a tuning.ts WITHOUT the charge levels (main's, until the abilities v2
  // landing): the level table when it exists, else the single weight
  const fire = ABILITY.fire as { castBreakWeight: number; levels?: readonly { castBreakWeight: number }[] };
  return fire.levels ? fire.levels[Math.min(3, Math.max(1, h.level ?? 1)) - 1].castBreakWeight : fire.castBreakWeight;
}
/** Launch speed carried by a hit (0 = none). */
export const launchOf = (hit: HitInfo): number => (hit as MechanicsHitInfo).launch ?? 0;

/** Poise damage carried by a hit; hits that do not say (stubs, hazards) count their raw damage. */
export const poiseOf = (hit: HitInfo): number => (hit as MechanicsHitInfo).poiseDamage ?? hit.damage;

/** receiveHit() may return this richer result (it is assignable to the contract's HitResult). */
export interface HitResultEx extends HitResult {
  /** A `conditional` hit the receiver would have taken: nothing was applied and nothing is emitted (not a deflect). */
  withheld?: boolean;
  /** The hit was avoided by dodge i-frames / post-hit invulnerability: no `deflect` spark is emitted. */
  evaded?: boolean;
  /** The target was staggered / poise-broken by this hit. */
  staggered?: boolean;
  /**
   * FINISHERS (REWARD.finisher): set ONLY by a receiver that accepted a hit of kind 'finisher' as an EXECUTION — the
   * attacker is the living player and the target was finishable on that tick (or the hit carried `finisherTier3` and
   * the target was wounded). Absent when the receiver degraded the finisher to an ordinary swipe, even if that swipe's
   * damage killed. Combat starts the execution, its protection, the heal and the `finisher` event on this, never on
   * `killed`; deliverHit reports a non-executed finisher as kind 'swipe'.
   */
  executed?: true;
  /**
   * GUARDS (the heavy samurai's front): the hit met a closed guard and dealt nothing (`applied: false`). deliverHit
   * emits `deflect` with `guard: true`; the player's combat reads it to bounce the swing (a short recoil recovery, no
   * combo advance) and a thrown weapon to ricochet.
   */
  deflected?: true;
  /** With `deflected`: the target takes no more shurikens until the player's sword has cut it (the bandit lieutenant's limit). Copied into the `deflect` event. */
  swordOnly?: true;
  /**
   * The hit landed through armour at a reduced multiplier: 'heavy' (× 0.25: his wind-up and active swing from the
   * front) or 'light' (× 0.6: his recovery from the front). Absent on a full hit. Copied into the `hit` event.
   */
  armoured?: 'heavy' | 'light';
  /**
   * WHY a hit was refused (set by the player's receiveHit on every refused result; absent on an applied hit). Only
   * 'roll', 'airDash' and 'phase' are DELIBERATE dodges (a roll's, an air dash's or a Phase step's i-frames); 'mercy'
   * is the post-hit window, 'grace' a kill-volume return's, 'berserk' / 'finisher' / 'assassinate' combat's
   * protection, 'spawn' the ink swipe-in. An attacker that rewards a dodge (the Ronin's cut) reads this, never timing.
   */
  evadedBy?: EvadeReason;
}

/** Why the player refused a hit (see HitResultEx.evadedBy). */
export type EvadeReason = 'roll' | 'airDash' | 'phase' | 'mercy' | 'grace' | 'berserk' | 'finisher' | 'assassinate' | 'spawn';
/** The refusals that count as the player's own, timed dodge. */
export const DELIBERATE_EVADES: readonly EvadeReason[] = ['roll', 'airDash', 'phase'];

export const NO_HIT: Readonly<HitResultEx> = Object.freeze({ applied: false, damage: 0, killed: false });
export const EVADED: Readonly<HitResultEx> = Object.freeze({ applied: false, damage: 0, killed: false, evaded: true });
/** The answer to a `conditional` hit that would have landed (see MechanicsHitInfo.conditional). */
export const WITHHELD: Readonly<HitResultEx> = Object.freeze({ applied: false, damage: 0, killed: false, withheld: true });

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

/** Scale an enemy class's base health by `EnemySpawn.hpMul` (absent, non-finite, <= 0, or `fodder: true` -> `base`).
 *  Rounds up (`Math.ceil`) to at least 1 so whole-hit thresholds never shrink. */
export function scaledHp(base: number, spawn: { hpMul?: number; fodder?: boolean }): number {
  const mul = spawn.hpMul;
  if (spawn.fodder || mul === undefined || !Number.isFinite(mul) || mul <= 0) return base;
  return Math.max(1, Math.ceil(base * mul));
}

/**
 * Knockback impulse pushing `target` horizontally away from `from` at `strength` m/s, plus an upward pop of
 * `lift`·strength. When the two points coincide horizontally, `fallbackDir` (e.g. the attacker's facing) is used.
 */
export function knockbackFrom(from: Vec3, target: Vec3, strength: number, lift = 0.35, fallbackDir: Vec3 = { x: 0, y: 0, z: 1 }): Vec3 {
  let dx = target.x - from.x;
  let dz = target.z - from.z;
  let l = Math.hypot(dx, dz);
  if (l < 1e-6) {
    dx = fallbackDir.x;
    dz = fallbackDir.z;
    l = Math.hypot(dx, dz) || 1;
  }
  return { x: (dx / l) * strength, y: strength * lift, z: (dz / l) * strength };
}

export interface HitSpec {
  kind: HitKind;
  damage: number;
  /** Knockback strength m/s (direction: horizontally away from `from`, default the attacker's position). */
  knockback: number;
  heavy?: boolean;
  /** Poise damage (see MechanicsHitInfo). Player attacks: COMBAT.swipes[i].poise, spin poiseMin..Max, shurikenPoise. */
  poiseDamage?: number;
  /** Contact point for VFX; defaults to the target's body centre. */
  pos?: Vec3;
  from?: Vec3;
  lift?: number;
}

/** Build a hit (contract HitInfo + poiseDamage) from a spec. */
export function makeHit(attacker: Actor | { id: number; pos: Vec3 }, target: Actor, spec: HitSpec): MechanicsHitInfo {
  return {
    attackerId: attacker.id,
    kind: spec.kind,
    damage: spec.damage,
    knockback: knockbackFrom(spec.from ?? attacker.pos, target.pos, spec.knockback, spec.lift),
    pos: spec.pos ?? boxCenter(target.bounds()),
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
  if (hitCrossesEdge(ctx, target, hit.attackerId, hit.thrownFrom)) {
    // (it sparks as on a guard; he never learns of it. NOT `deflected` for the player: no recoil, a swing at empty air)
    const d = norm3(hit.knockback);
    ctx.events.emit('deflect', { attackerId: hit.attackerId, targetId: target.id, pos: hit.pos, dir: d.x === 0 && d.y === 0 && d.z === 0 ? { x: 0, y: 1, z: 0 } : d, guard: true, kind: hit.kind });
    return { ...NO_HIT };
  }
  if (turnsStandingBy(ctx, target, hit.attackerId)) {
    // (one who stands by, Battle.standBy: a real parry, so the player's swing does recoil. It wakes him: enemies/battle.ts)
    const d = norm3(hit.knockback);
    ctx.events.emit('deflect', { attackerId: hit.attackerId, targetId: target.id, pos: hit.pos, dir: d.x === 0 && d.y === 0 && d.z === 0 ? { x: 0, y: 1, z: 0 } : d, guard: true, kind: hit.kind });
    return { ...NO_HIT, deflected: true };
  }
  const ruled = underStarRule(target); // (null: a class that has not taken the star rule; nothing below differs for it)
  const by = ruled && evadesStar(ctx, ruled, hit);
  if (by) {
    // (a star he evades, starGuard.ts: the spark and sound of a guard, and the star is spent on it. `by`: how, as it happens; his pose may be another before the next picture)
    const d = norm3(hit.knockback);
    ctx.events.emit('deflect', { attackerId: hit.attackerId, targetId: target.id, pos: hit.pos, dir: d.x === 0 && d.y === 0 && d.z === 0 ? { x: 0, y: 1, z: 0 } : d, guard: true, kind: hit.kind, by, ...(starWasted(ctx, ruled, hit) ? { swordOnly: true as const } : null) });
    return { ...NO_HIT, deflected: true };
  }
  const res = target.receiveHit(hit, ctx) as HitResultEx;
  if (res.withheld) return res; // a conditional hit that would have landed: nothing applied, nothing emitted
  if (res.applied) {
    if (res.killed && hit.kind === 'assassination' && hit.attackerId === ctx.player?.id) assassinationNoise(ctx, target);
    if (ruled && !res.killed) struckUnderStarRule(ctx, ruled, hit);
    // a finisher the receiver did not execute landed as an ordinary swipe: the event and the hit-stop say so
    const kind = (hit.kind as string) === 'finisher' && !res.executed ? ('swipe' as typeof hit.kind) : hit.kind;
    const dir = norm3(hit.knockback);
    ctx.events.emit('hit', {
      attackerId: hit.attackerId,
      targetId: target.id,
      pos: hit.pos,
      damage: res.damage,
      kind,
      dir: dir.x === 0 && dir.y === 0 && dir.z === 0 ? { x: 0, y: 1, z: 0 } : dir,
      killed: res.killed,
      heavy: kind !== hit.kind ? false : hit.heavy, // a degraded finisher is an ordinary, non-heavy swipe
      ...(res.armoured ? { armoured: res.armoured } : null),
    });
    const feel = FEEL[kind];
    if (feel.duration > 0) ctx.events.emit('timeScale', { scale: feel.scale, duration: feel.duration });
    if (feel.trauma > 0) ctx.events.emit('shake', { trauma: res.killed ? Math.min(1, feel.trauma * 1.4) : feel.trauma });
  } else if (!res.evaded && target.alive()) {
    const d = norm3(hit.knockback);
    const told = !!ruled && !!res.deflected && starWasted(ctx, ruled, hit); // (told of each, whatever else the event says)
    ctx.events.emit('deflect', {
      attackerId: hit.attackerId,
      targetId: target.id,
      pos: hit.pos,
      // the blow's direction (as in `hit`), and whether it met a GUARD rather than invulnerability
      dir: d.x === 0 && d.y === 0 && d.z === 0 ? { x: 0, y: 1, z: 0 } : d,
      ...(res.deflected ? { guard: true } : null),
      ...(res.swordOnly ? { swordOnly: true as const, by: 'guard' as const } : told ? { swordOnly: true as const } : null),
      kind: hit.kind, // what was deflected: a sword swing bounces, a thrown weapon ricochets
    });
  }
  return res;
}
