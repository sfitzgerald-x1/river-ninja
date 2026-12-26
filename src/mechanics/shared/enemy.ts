// Enemy-side seams (3D): actor interfaces the game / other mechanics rely on, projectile + spawn factories,
// HUD assembly. Owned by the mechanics lead.
import type { Actor, BossId, EnemySpawn, Faction, Fort, HitKind, HudView, Level, NinjaClass, ProjectileLike, ProjectileView, SimContext } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { hash01 } from '../../core/math';
import { CLASS_VARIANCE } from './tuning';
import { isPlayerActor } from './player';
import type { StarEvasion, StarGuard, StarThrow } from './starGuard';

export type AlertReason = 'sight' | 'noise' | 'hit' | 'group' | 'body' | 'boss';

/** Implemented by red ninjas and shoguns. */
export interface EnemyActor extends Actor {
  readonly groupId: number;
  /**
   * Force this enemy to (at least) react to something at `at`:
   * 'group' / 'hit' / 'boss' → alert immediately; 'noise' / 'body' → suspicious, investigate `at`.
   */
  notice(ctx: SimContext, at: Vec3, reason: AlertReason): void;
  /** A nearby assassination is an individual noise even for one lying in wait. Default: notice(..., 'noise'). */
  noticeAssassination?(ctx: SimContext, at: Vec3): void;
  /** State gate only for an incoming assassination. Never permission to strike beyond normal reach. */
  openToApproach?(attacker: Actor): boolean;
  /** Only for suspicion begun by footsteps behind. Seeing the runner shuts that rear window until calm. */
  readonly rearInquiry?: 'heard' | 'seen';
  /**
   * Optional (the LAUNCHER, plan §11.10): can a launch hit throw this enemy into the air RIGHT NOW? True only when
   * it is a light class, grounded, has a body, and is outside its knockdown / launch immunity. Enemies that cannot
   * be launched at all (majors; classes without a 'launched' reaction) do not implement it — combat shows the
   * launcher cue only when this exists and returns true.
   */
  launchable?(): boolean;
  /** Optional, all three together: this class has taken the rule 'struck by a star, he moves' (starGuard.ts says how). The rule's state… */
  readonly starGuard?: StarGuard;
  /** …is he busy now, so that a star lands on him ('star': in a stagger or a fall a star caused, no further one lands;
   *  'rise': in the rise a star woke him into, one more does)… */
  starBusy?(ctx: SimContext): boolean | 'star' | 'rise';
  /** …and a star has struck him (`star.landed`: he moves within STAR.react s, the answer is null) or is evaded now (his way of it, begun). */
  evadeStar?(ctx: SimContext, star: StarThrow): StarEvasion | null;
  /** …and, for a class that needs it: does he turn this star, whatever he is doing, because it comes from where he has no answer to it? It only
   *  sparks ('guard'); he has noticed the thrower as by a hit. (The archers of a fort with `shortBows`, from beyond their bow. Absent: never.) */
  turnsStar?(ctx: SimContext, star: StarThrow): boolean;
  /** …and, for a class that wants it: TOLD of each star of the player's that has just done nothing to him, whichever rule turned it, exactly once a star and after all is
   *  decided, so he may count them; nothing he does here may change the fight. True: it is time to tell the player to use his sword (`deflect.swordOnly`). */
  starWasted?(): boolean;
}

export const isEnemyActor = (a: Actor): a is EnemyActor => a.faction === 'enemy' && typeof (a as Partial<EnemyActor>).notice === 'function';

/**
 * An enemy that leaves a corpse other guards can discover (every ninja class: blade, archer, phantom, heavy): dead,
 * and `corpseExpired()` still false (NINJA.corpseTime). Body discovery uses `hasCorpse`, never `instanceof`.
 */
export interface CorpseActor extends EnemyActor {
  corpseExpired(): boolean;
}
export const hasCorpse = (a: Actor): a is CorpseActor =>
  isEnemyActor(a) && typeof (a as Partial<CorpseActor>).corpseExpired === 'function';

/** Implemented by the shogun. */
export interface BossActor extends EnemyActor {
  /** `boss`: which of the run's bosses (HudView.boss.id, bossEngaged.boss); absent on the legacy shogun.
   *  `stage`: a two-stage boss's current stage (the Shogun master: 1 armoured, 2 cracked); `hp()` / `maxHp()` are then
   *  that stage's pool. `buildHudView` passes it on as `HudView.boss.stage`. Absent = a single-stage boss. */
  bossInfo(): { name: string; fortId: number; engaged: boolean; phase: 1 | 2 | 3; boss?: BossId; stage?: 1 | 2 };
  /**
   * Optional: true while this boss's allies must not START an attack — its punish window is the player's duel (the
   * Bandit King's hold rule). Allies outside its own squad (archers on a fort's posts) ask through
   * `bossHoldsAlliesAt`; an attack already released is not recalled. Bosses without the method never hold anyone.
   */
  holdsAllies?(): boolean;
}

export const isBossActor = (a: Actor): a is BossActor => isEnemyActor(a) && typeof (a as Partial<BossActor>).bossInfo === 'function';

/**
 * True while a living boss that guards fort `fortId` is IN ITS FIGHT (`bossInfo().engaged`) and holds its allies
 * (`holdsAllies()`): an ally posted at that fort (EnemySpawn.fortId) starts no attack while this is true. The match is
 * by fort, not by squad: a fort's post archers are their own group. False when the boss is dead, not engaged, at
 * another fort, or has no hold rule. One pass over ctx.actors, no allocation: call it when about to start an attack.
 */
export function bossHoldsAlliesAt(ctx: Pick<SimContext, 'actors'>, fortId: number): boolean {
  for (const a of ctx.actors) {
    if (!a.alive() || !isBossActor(a) || typeof a.holdsAllies !== 'function') continue;
    const info = a.bossInfo();
    if (info.fortId === fortId && info.engaged && a.holdsAllies()) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Projectiles: combat owns the shuriken implementation; ninjas receive it as a dependency.
// ---------------------------------------------------------------------------
export interface ShurikenSpec {
  /** What flies: a shuriken (default), an archer's arrow, the Bandit King's cleaver or a fire bolt — same rules
   *  (dodgeable, cut by a sword swipe, sticks in solids), other look; the thrower passes radius, speed and hit kind. */
  kind?: ProjectileView['kind'];
  /** Collision radius; defaults from COMBAT (shuriken) — archers pass ARCHER.arrowRadius. */
  radius?: number;
  ownerId: number;
  faction: Faction;
  pos: Vec3;
  vel: Vec3;
  damage: number;
  /** 'shuriken' (player) or 'enemyShuriken'. */
  hitKind: HitKind;
  poiseDamage?: number;
  /** m/s² applied after `flatTime` seconds; defaults from COMBAT. */
  gravity?: number;
  flatTime?: number;
  life?: number;
  /** Asked as it meets a body it would hit: false = it ends on him without harm (`projectileImpact` with `harmless`, and no hit). Absent = it hits.
   *  Only asked for a body it meets, before his dodge is: it never makes a hit of a miss. Nobody else sets it.
   *  (The sorcerer's bolts: nobody is hurt outside the mark on the ground that told him.) */
  harms?: (target: Actor) => boolean;
}

/** Creates (does not spawn) a shuriken projectile. Implemented by src/mechanics/combat (CombatKit.shuriken). */
export type ShurikenFactory = (ctx: SimContext, spec: ShurikenSpec) => ProjectileLike;

/** Spawn a projectile through the factory and emit `throw`. Use this for every throw (player and enemy). */
export function throwShuriken(ctx: SimContext, factory: ShurikenFactory, spec: ShurikenSpec): ProjectileLike {
  const p = factory(ctx, spec);
  ctx.spawnProjectile(p);
  ctx.events.emit('throw', { ownerId: spec.ownerId, projectileId: p.id, pos: { ...spec.pos }, vel: { ...spec.vel }, kind: spec.kind ?? 'shuriken' });
  return p;
}

// ---------------------------------------------------------------------------
// Spawning a level's enemies
// ---------------------------------------------------------------------------
export interface EnemyDeps {
  shuriken: ShurikenFactory;
}

/** src/mechanics/enemies exports `createNinja`, src/mechanics/boss exports `createShogun`, both of this type. */
export type EnemyFactory = (spawn: EnemySpawn, level: Level, deps: EnemyDeps) => EnemyActor;

/**
 * Instantiate every EnemySpawn of a level. Actor id = EnemySpawn.id (so Fort.bossSpawnId finds its shogun);
 * world data keeps spawn ids unique, > PLAYER_ID and < 10000. Add the PLAYER to the Sim before calling this
 * (Sim.step updates actors in insertion order: enemies must see this step's player state).
 */
export function spawnEnemies(level: Level, factories: { ninja?: EnemyFactory; shogun?: EnemyFactory }, deps: EnemyDeps, add: (a: Actor) => void): EnemyActor[] {
  const out: EnemyActor[] = [];
  for (const s of level.spawns.enemies) {
    const f = factories[s.kind];
    if (!f) continue;
    const a = f(s, level, deps);
    out.push(a);
    add(a);
  }
  return out;
}

/** A spawn's ninja class ('blade' when the level sets none). */
export const classOf = (spawn: EnemySpawn): NinjaClass => spawn.class ?? 'blade';

/**
 * One ninja factory out of per-class factories: `spawnEnemies(level, { ninja: byClass({ blade: createNinja, archer:
 * createArcher, phantom: createPhantom }), shogun: createShogun }, …)`. A class without a factory falls back to
 * `blade`, so a level may name classes before their module lands.
 */
export function byClass(factories: { blade: EnemyFactory } & Partial<Record<NinjaClass, EnemyFactory>>): EnemyFactory {
  return (spawn, level, deps) => (factories[classOf(spawn)] ?? factories.blade)(spawn, level, deps);
}

/**
 * Deterministic per-spawn variance (all classes): multiply speeds by `speed` and attack cooldowns by `cooldown`.
 * Stable for a spawn id across runs; spread ± CLASS_VARIANCE around 1.
 */
export function classVariance(spawnId: number): { speed: number; cooldown: number } {
  return {
    speed: 1 + (hash01(spawnId * 2 + 1) * 2 - 1) * CLASS_VARIANCE.speed,
    cooldown: 1 + (hash01(spawnId * 2 + 2) * 2 - 1) * CLASS_VARIANCE.aggression,
  };
}

export const fortOf = (level: Level, spawn: EnemySpawn): Fort | null => level.forts.find((f) => f.bossSpawnId === spawn.id || f.id === spawn.fortId) ?? null;

// ---------------------------------------------------------------------------
// HUD assembly (game + POC pages call this once per frame)
// ---------------------------------------------------------------------------
export function buildHudView(actors: readonly Actor[], player: Actor | null, paused = false): HudView {
  const p = isPlayerActor(player) ? player.hud() : null;
  let boss: HudView['boss'] = null;
  for (const a of actors) {
    if (!isBossActor(a) || !a.alive()) continue;
    const info = a.bossInfo();
    if (info.engaged) {
      boss = { name: info.name, hp: a.hp(), maxHp: a.maxHp(), ...(info.boss ? { id: info.boss } : {}), ...(info.stage ? { stage: info.stage } : {}) };
      break;
    }
  }
  return {
    hp: p?.hp ?? player?.hp() ?? 0,
    maxHp: p?.maxHp ?? player?.maxHp() ?? 0,
    shuriken: p?.shuriken ?? 0,
    shurikenMax: p?.shurikenMax ?? 0,
    charge: p?.charge ?? 0,
    boss,
    hidden: p?.hidden ?? false,
    prompt: p?.prompt ?? null,
    lockOn: p?.lockOn ?? null,
    paused,
    dead: p?.dead ?? (player ? !player.alive() : false),
    ...(p?.affordances ? { affordances: p.affordances } : {}),
    ...(p?.abilities ? { abilities: p.abilities } : {}),
    ...(p?.throwTarget !== undefined ? { throwTarget: p.throwTarget } : {}),
    ...(p?.fireTarget ? { fireTarget: p.fireTarget } : {}),
    ...(p?.lockOutOfReach ? { lockOutOfReach: true } : {}),
    ...(p?.streak ? { streak: p.streak } : {}),
    ...(p?.fireCharge ? { fireCharge: p.fireCharge } : {}),
    ...(p?.chargeStage ? { chargeStage: p.chargeStage } : {}),
  };
}
