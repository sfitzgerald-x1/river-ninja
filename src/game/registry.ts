// Component registry for the integrated game. Owned by the captain.
// Each entry points at the real module once its branch is merged into main; until then a stub.
// Swapping a stub for the real thing is a small change here.
import { gatedSearch } from './debugGate';
import { rejectWispSpawns } from './wispGuard';
import { levelOf } from './runSave';
import type { BossId, CharacterRenderer, EnemySpawn, Hud, HudView, Level, NinjaClass, PostProcessor, VfxSystem, WorldRenderer } from '../core/contract';
import type { Sim } from '../core/sim';
import { InkCharacterRenderer } from '../render/characters';
import { createShogun, createShogunMaster } from '../mechanics/boss';
import { createCombatKit } from '../mechanics/combat';
import { createArcher } from '../mechanics/archer';
import { createBandit, createLieutenant, createBanditKing } from '../mechanics/bandit';
import { createBerserker } from '../mechanics/berserker';
import { createNinja } from '../mechanics/enemies';
import { createHeavy } from '../mechanics/heavy';
import { createPhantom } from '../mechanics/phantom';
import { createHollowRonin } from '../mechanics/ronin';
import { createSorcerer } from '../mechanics/sorcerer';
import { createSorceress } from '../mechanics/sorceress';
import { createWanderer } from '../mechanics/wanderer';
import { createDragonEmpress } from '../mechanics/empress';
import { createWraith } from '../mechanics/wisp';
import { createPlayer } from '../mechanics/player';
import { PLAYER } from '../mechanics/shared/tuning';
import type { PlayerActor } from '../mechanics/shared/player';
import { buildHudView, byClass, spawnEnemies, type EnemyFactory } from '../mechanics/shared/enemy';
import { InkPost } from '../render/ink';
import { InkVfx } from '../render/vfx';
import { InkWorldRenderer } from '../render/world';
import { InkHud } from '../ui';

const landed: Record<string, boolean> = {
  'world layout': true,
  'ink world art': true,
  characters: true,
  'VFX & HUD': true,
  movement: true,
  combat: true,
  enemies: true,
  boss: true,
};

/** Which level the game loads, from the page's query string: THE JOURNEY (`buildJourney`; launch day, the user: "Launch
 *  the journey as far as it is ready" — the user's "more forest and villages between the boss battles"; arenas not yet
 *  live stand closed and end the run as a chapter at their door). `?level=ascent` the previous ascent (`buildAscent`);
 *  `?seed=N` another seed; `?test` the greybox test range. Any other `?level=…` loads the journey.
 *  The builders are LATE imports, on purpose: the public page reads its level from a file (prebuiltLevel.ts) and needs them only
 *  when it has none, so they stay out of what every visit downloads (levelImports.test.ts checks). */
export async function chooseLevel(q: URLSearchParams): Promise<Level> {
  if (q.has('test')) {
    const { makeTestLevel } = await import('../core/testLevel').catch(builderNotLoaded);
    return makeTestLevel();
  }
  const seed = Math.floor(Number(q.get('seed') ?? 1));
  const s = Number.isFinite(seed) && seed > 0 ? seed : 1;
  const { buildAscent, buildJourney } = await import('../world').catch(builderNotLoaded);
  return levelOf(q) === 'journey' ? buildJourney(s) : buildAscent(s);
}

/** The level builder did not arrive (offline, a dropped connection, a new release under an open page). The game cannot start without a
 *  level: this message goes up through main.ts to game.html, which shows it on the loading screen with a Reload link. */
function builderNotLoaded(cause: unknown): never {
  console.error('[level] the level builder did not load', cause);
  throw new Error('The valley could not be downloaded. Check your connection, then reload the page.', { cause });
}

/** Test builds: `?bosshp=N` (N ≥ 1) starts every boss with N hit points, so a tester can finish a fight in one blow and
 *  see what follows (the power card, the run on). Absent or invalid = normal health. The run counts as practice. */
export function debugBossHp(search: string): number | undefined {
  const raw = new URLSearchParams(search).get('bosshp');
  if (raw === null) return undefined;
  const n = Math.floor(Number(raw));
  return Number.isFinite(n) && n >= 1 ? n : undefined;
}

/** Route `kind: 'shogun'` spawns by `EnemySpawn.boss` to each boss's module; unlisted bosses use `fallback`. */
export function byBoss(bosses: Partial<Record<BossId, EnemyFactory>>, fallback: EnemyFactory): EnemyFactory {
  return (spawn, level, deps) => (spawn.boss ? (bosses[spawn.boss] ?? fallback) : fallback)(spawn, level, deps);
}

/** The creator of every ninja class a level may author ('wisp' is a runtime actor and is rejected). A Record over the
 *  contract's class ids: a new id without its creator fails to compile, instead of spawning a red ninja unseen. */
export const NINJA_FACTORIES: Record<NinjaClass, EnemyFactory> = { blade: createNinja, archer: createArcher, heavy: createHeavy, phantom: createPhantom, bandit: createBandit, berserker: createBerserker, wanderer: createWanderer, lieutenant: createLieutenant, sorcerer: createSorcerer, wisp: createWraith, sorceress: createSorceress };

/**
 * TEST LINK ONLY: `?at=<place>&ronin=1` puts the ronin 11 m in front of a practice start in the real level; `ronin=pair` two
 * of them, `ronin=reds` one with two red ninjas (the berserker's link in the same form). Every group with a member within
 * 45 m is left out, so the fight is his. Off without BOTH parameters: `at` is a debug parameter the deployed site removes
 * (debugGate.ts), and a practice start is never a scored run. No level places him.
 */
export function roninTrial(level: Level, q: URLSearchParams, groundY: (x: number, z: number, nearY: number) => number = (_x, _z, y) => y): EnemySpawn[] | null {
  const kind = q.get('ronin');
  if (!q.has('at') || (kind !== '1' && kind !== 'pair' && kind !== 'reds')) return null;
  const p = level.spawns.player;
  const yaw = level.spawns.playerYaw;
  const make = (id: number, cls: 'wanderer' | 'blade', ahead: number, side: number): EnemySpawn => {
    const x = p.x + Math.sin(yaw) * ahead - Math.cos(yaw) * side;
    const z = p.z + Math.cos(yaw) * ahead + Math.sin(yaw) * side;
    return { id, kind: 'ninja', class: cls, pos: { x, y: groundY(x, z, p.y), z }, yaw: yaw + Math.PI, groupId: 9800 };
  };
  const his = kind === 'pair' ? [make(9801, 'wanderer', 11, -1.5), make(9802, 'wanderer', 13, 1.5)] : [make(9801, 'wanderer', 11, 0), ...(kind === 'reds' ? [make(9811, 'blade', 13, -1.5), make(9812, 'blade', 13, 1.5)] : [])];
  const near = new Set(level.spawns.enemies.filter((e) => Math.hypot(e.pos.x - p.x, e.pos.z - p.z) < 45).map((e) => e.groupId));
  for (const b of level.battles ?? []) near.delete(b.groupId); // (a heart battle keeps its members: the game would bring them back)
  return [...level.spawns.enemies.filter((e) => !near.has(e.groupId)), ...his];
}

/**
 * TEST LINK ONLY (the captain's yes, 2026-12-22): `?at=<place>&berserker=1` puts the Berserker 12 m in front of a practice
 * start in the real level; `berserker=pair` two of them, `berserker=bandits` one with two bandits. Every other group with a
 * member within 45 m is left out, so the fight is his. Off without BOTH parameters; `at` is a debug parameter, so the
 * deployed site ignores this (debugGate.ts), and a practice start is never a scored run. No level places him.
 */
export function berserkerTrial(level: Level, q: URLSearchParams): EnemySpawn[] | null {
  const kind = q.get('berserker');
  if (!q.has('at') || (kind !== '1' && kind !== 'pair' && kind !== 'bandits')) return null;
  const p = level.spawns.player;
  const yaw = level.spawns.playerYaw;
  const spot = (ahead: number, side: number) => ({ x: p.x + Math.sin(yaw) * ahead - Math.cos(yaw) * side, y: p.y, z: p.z + Math.cos(yaw) * ahead + Math.sin(yaw) * side });
  const make = (id: number, cls: 'berserker' | 'bandit', ahead: number, side: number): EnemySpawn => ({ id, kind: 'ninja', class: cls, pos: spot(ahead, side), yaw: yaw + Math.PI, groupId: 9700 });
  const his = kind === 'pair' ? [make(9701, 'berserker', 12, -3), make(9702, 'berserker', 12, 3)] : [make(9701, 'berserker', 12, 0), ...(kind === 'bandits' ? [make(9711, 'bandit', 11, -4), make(9712, 'bandit', 11, 4)] : [])];
  const near = new Set(level.spawns.enemies.filter((e) => Math.hypot(e.pos.x - p.x, e.pos.z - p.z) < 45).map((e) => e.groupId));
  for (const b of level.battles ?? []) near.delete(b.groupId); // (a heart battle keeps its members: the game would bring them back)
  return [...level.spawns.enemies.filter((e) => !near.has(e.groupId)), ...his];
}

function enemyFactories(): { ninja: EnemyFactory; shogun: EnemyFactory } {
  // enemy classes by EnemySpawn.ninjaClass; classes whose module has not landed yet (archer) fall back to blades
  const ninja = rejectWispSpawns(byClass(NINJA_FACTORIES));
  // boss: 'shogun' is the redesigned master swordsman (#98, model #133); spawns without a boss id keep the old Shogun
  const bosses = byBoss({ shogun: createShogunMaster, hollowRonin: createHollowRonin, banditKing: createBanditKing, dragonEmpress: createDragonEmpress }, createShogun);
  const hp = debugBossHp(gatedSearch());
  const shogun: EnemyFactory = hp === undefined ? bosses : (spawn, level, deps) => bosses({ ...spawn, debugHp: hp }, level, deps);
  return { ninja, shogun };
}

// One combat kit per Sim: player combat + the shuriken factory share its registry.
let kit = createCombatKit();

export const components = {
  // The ascent (bamboo road → four bosses up the mountain); ?seed=N another ascent seed, ?test=1 the greybox test range
  // (handy for checking a single mechanic).
  buildLevel: (): Promise<Level> => chooseLevel(new URLSearchParams(gatedSearch())),
  createPlayer(sim: Sim, level: Level): PlayerActor {
    kit = createCombatKit();
    // autoRespawn off: the run is one life; a dead player stays down through the death beat (main.ts FALL_BEAT)
    const p = createPlayer({ spawn: level.spawns.player, yaw: level.spawns.playerYaw, combat: kit.combat, autoRespawn: false, maxHp: PLAYER.hearts.start }); // kill-earned heart pips: start at hearts.start (4), the max follows maxHealthUp
    sim.add(p); // player first: enemies see this step's player state
    // subscribe the player to game events now, so a playerSpawn emitted before the first fixed step is not lost
    (p as { bindEvents?: (events: Sim['events']) => void }).bindEvents?.(sim.events);
    return p;
  },
  spawnEnemies(sim: Sim, level: Level): void {
    level.spawns.enemies = roninTrial(level, new URLSearchParams(gatedSearch()), (x, z, y) => sim.physics.groundHeight(x, z, y + 4).y) ?? level.spawns.enemies;
    level.spawns.enemies = berserkerTrial(level, new URLSearchParams(gatedSearch())) ?? level.spawns.enemies;
    spawnEnemies(level, enemyFactories(), { shuriken: kit.shuriken }, (a) => sim.add(a));
  },
  /** Spawn just `spawns` (a fort group coming back fresh on a resume), exactly as at load. */
  spawnSome(sim: Sim, level: Level, spawns: readonly EnemySpawn[]): void {
    const f = enemyFactories();
    for (const s of spawns) {
      const make = f[s.kind];
      if (make) sim.add(make(s, level, { shuriken: kit.shuriken }));
    }
  },
  /** The world was taken back: these enemies' next kills pay again (PlayerCombat.forgetKills). */
  forgetKills: (ids: Iterable<number>): void => kit.combat.forgetKills(ids),
  /** How many shurikens he can carry; `gained`: he has just taken a find (PlayerCombat.setShurikenMax). */
  setShurikenMax: (max: number, gained: boolean): void => kit.combat.setShurikenMax(max, gained),
  createWorldRenderer: (): WorldRenderer => new InkWorldRenderer(),
  createCharacterRenderer: (): CharacterRenderer => new InkCharacterRenderer(),
  createVfx: (): VfxSystem | null => new InkVfx(),
  createHud: (): Hud | null => new InkHud(),
  createPost: (): PostProcessor | null => new InkPost(),
  hudView(sim: Sim, paused: boolean): HudView {
    const p = sim.player;
    return buildHudView(sim.actors, p, paused);
  },
  status(): string[] {
    const pending = Object.entries(landed)
      .filter(([, v]) => !v)
      .map(([k]) => k);
    return pending.length ? [`<b>3D scaffold.</b> Not merged yet (greybox stand-ins): ${pending.join(', ')}`] : ['All components integrated.'];
  },
};
