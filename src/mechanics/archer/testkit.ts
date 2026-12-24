// Test helpers for the archer specs (imported by *.test.ts and the POC only — never by game code).
import type { Action, EnemySpawn, GameEvents, InputState, Level, NinjaClass, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import type { Box3, Vec3 } from '../../core/math';
import { box3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { terrainFromFn } from '../../core/terrain';
import { createCombatKit } from '../combat';
import { createNinja, NinjaActor } from '../enemies';
import { createHeavy } from '../heavy';
import { createPhantom } from '../phantom';
import { createPlayer } from '../player';
import { createBandit, createLieutenant } from '../bandit';
import { createWanderer } from '../wanderer';
import { createBerserker } from '../berserker';
import { createSorcerer } from '../sorcerer';
import { createSorceress } from '../sorceress';
import { createWraith } from '../wisp';
import type { EnemyActor, EnemyFactory } from '../shared/enemy';
import type { PlayerActor } from '../shared/player';
import { StubPlayer } from '../shared/testing/stubs';
import { ArcherActor, createArcher } from './archer';

export interface Logged {
  type: keyof GameEvents;
  p: Record<string, unknown>;
  time: number;
}

export const at = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
export const archerSpawn = (id: number, pos: Vec3, yaw: number, extra: Partial<EnemySpawn> = {}): EnemySpawn => ({ id, kind: 'ninja', pos, yaw, groupId: 1, class: 'archer', ...extra });
export const bladeSpawn = (id: number, pos: Vec3, yaw: number, extra: Partial<EnemySpawn> = {}): EnemySpawn => ({ id, kind: 'ninja', pos, yaw, groupId: 1, ...extra });

/** THE GAME's ROSTER (src/game/registry.ts enemyFactories: byClass over every class a level may author). A Record over every
 *  authored class — the type fails to compile if a new NinjaClass is added without its constructor here, so a class can no
 *  longer fall back to a blade ninja unseen (#455: authored bandits came out as blades). ('wisp' is never a level spawn:
 *  the game rejects one.) */
export const ROSTER: Record<Exclude<NinjaClass, 'wisp'>, EnemyFactory> = { blade: createNinja, archer: createArcher, heavy: createHeavy, phantom: createPhantom, bandit: createBandit, berserker: createBerserker, wanderer: createWanderer, lieutenant: createLieutenant, sorcerer: createSorcerer, sorceress: createSorceress };
/** THE STRICT FACTORY (Sol, #463): a ninja spawn of a class in ROSTER is made by its own constructor; `class` omitted is a
 *  blade (the game's default); a 'wisp' with explicit `ground` (e.g. mausoleum wraith #7716) is made by `createWraith`,
 *  matching `src/game/wispGuard.ts`. Anything else THROWS — a 'wisp' without `ground` or a BOSS — never a silent blade. */
export const factory: EnemyFactory = (spawn, level, deps) => {
  if (spawn.kind !== 'ninja' || spawn.boss !== undefined) throw new Error(`archer testkit: spawn ${spawn.id} is a boss (kind '${spawn.kind}'${spawn.boss ? `, boss '${spawn.boss}'` : ''}): this harness spawns ninjas only`);
  const c = spawn.class ?? 'blade';
  if (c === 'wisp') {
    if (!spawn.ground?.length) throw new Error(`archer testkit: spawn ${spawn.id} has class 'wisp' without ground`);
    return createWraith(spawn, level, deps);
  }
  if (!Object.prototype.hasOwnProperty.call(ROSTER, c)) throw new Error(`archer testkit: spawn ${spawn.id} has class '${c}', not in the roster`);
  return ROSTER[c as keyof typeof ROSTER](spawn, level, deps);
};

let nextSolid = 7000;
export const solid = (b: Box3, material: Solid['material'] = 'stone', extra: Partial<Solid> = {}): Solid => ({ id: nextSolid++, box: b, material, ...extra });

/** A flat 160 × 160 m level (x/z −80…80) plus the given solids. */
export function flatLevel(solids: Solid[] = [], zones: Level['zones'] = []): Level {
  return {
    name: 'archer spec level',
    bounds: box3(-80, -30, -80, 80, 60, 80),
    terrain: terrainFromFn(-80, -80, 1, 161, 161, () => 0),
    solids,
    zones,
    rivers: [],
    decor: [],
    spawns: { player: { x: 0, y: 0, z: 0 }, playerYaw: 0, enemies: [] },
    forts: [],
    checkpoints: [],
    backdrop: { paper: '#f2eee4', ink: '#151515', wash: '#5d7b9b', accent: '#f08a4b', sunDir: { x: 0, y: 1, z: 0 }, fog: 0, seed: 1 },
  };
}

export type PlayerKind = 'real' | 'stub';

/** Player first (update order), then the enemies, the REAL combat kit's projectiles for every arrow. */
export function arena(spawns: EnemySpawn[], playerAt: Vec3, o: { level?: Level; player?: PlayerKind; playerYaw?: number } = {}) {
  const level = o.level ?? flatLevel();
  const sim = new Sim(level);
  const log: Logged[] = [];
  sim.events.onAny((type, p) => log.push({ type, p: p as Record<string, unknown>, time: sim.time }));
  const kit = createCombatKit();
  const player: PlayerActor = (o.player ?? 'real') === 'real' ? createPlayer({ spawn: playerAt, yaw: o.playerYaw ?? 0, combat: kit.combat }) : new StubPlayer({ spawn: playerAt, yaw: o.playerYaw ?? 0, combat: kit.combat });
  sim.add(player);
  const enemies: EnemyActor[] = spawns.map((s) => factory(s, level, { shuriken: kit.shuriken }));
  for (const e of enemies) sim.add(e);
  const archers = enemies.filter((e): e is ArcherActor => e instanceof ArcherActor);
  const blades = enemies.filter((e): e is NinjaActor => e instanceof NinjaActor);
  let cameraYaw = o.playerYaw ?? 0;
  const step = (input: InputState = emptyInput()) => {
    input.cameraYaw = cameraYaw;
    sim.step(input, FIXED_DT);
  };
  const run = (seconds: number, input: InputState | ((t: number) => InputState) = emptyInput(), each?: () => boolean | void) => {
    const n = Math.round(seconds / FIXED_DT);
    for (let i = 0; i < n; i++) {
      step(typeof input === 'function' ? input(sim.time) : input);
      if (each?.() === true) return;
    }
  };
  const ctx = () => sim.context(emptyInput(), FIXED_DT);
  const events = (type: keyof GameEvents, filter: (p: Record<string, unknown>) => boolean = () => true) => log.filter((e) => e.type === type && filter(e.p));
  /** Arrow hits on the player (damage taken). */
  const arrowHits = () => events('hit', (p) => p.kind === 'enemyArrow' && p.targetId === player.id);
  const releases = (id?: number) => events('throw', (p) => p.kind === 'arrow' && (id === undefined || p.ownerId === id));
  /** Make every enemy alert to the player where it stands (a relayed sighting). */
  const alertAll = () => {
    const c = ctx();
    for (const e of enemies) e.notice(c, { ...player.pos }, 'group');
  };
  const input = (down: Action[] = [], pressed: Action[] = [], released: Action[] = []) => scriptedInput(down, pressed, released, cameraYaw);
  return {
    sim,
    log,
    kit,
    player,
    enemies,
    archers,
    blades,
    step,
    run,
    ctx,
    events,
    arrowHits,
    releases,
    alertAll,
    input,
    setCamera: (y: number) => (cameraYaw = y),
    camera: () => cameraYaw,
  };
}

export type Arena = ReturnType<typeof arena>;
