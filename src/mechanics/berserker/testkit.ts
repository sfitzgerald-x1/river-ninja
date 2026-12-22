// Test helpers for the Berserker's specs and bench (imported by *.test.ts only).
import type { AbilityId, Actor, EnemySpawn, GameEvents, InputState, Level, Solid, Zone } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, type Vec3 } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { Sim } from '../../core/sim';
import { terrainFromFn } from '../../core/terrain';
import { createBandit } from '../bandit';
import { hazardFor } from '../bandit/common';
import { createCombatKit } from '../combat';
import { createNinja } from '../enemies';
import { createPlayer } from '../player';
import { byClass, spawnEnemies } from '../shared/enemy';
import { StubPlayer, stubShuriken } from '../shared/testing/stubs';
import { createBerserker, isBerserker, type BerserkerActor } from './index';

export interface Logged {
  type: keyof GameEvents;
  p: Record<string, unknown>;
  time: number;
}
export const at = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
export const spawn = (id: number, pos: Vec3, yaw = Math.PI, extra: Partial<EnemySpawn> = {}): EnemySpawn => ({ id, kind: 'ninja', class: 'berserker', pos, yaw, groupId: 71, ...extra });
let nextId = 8000;
export const solid = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, extra: Partial<Solid> = {}): Solid => ({ id: nextId++, box: box3(x0, y0, z0, x1, y1, z1), material: 'stone', tag: 'test', ...extra });
export const zone = (kind: Zone['kind'], x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Zone => ({ id: nextId++, kind, box: box3(x0, y0, z0, x1, y1, z1) });

export function flat(solids: Solid[] = [], zones: Zone[] = [], height: (x: number, z: number) => number = () => 0): Level {
  return {
    name: 'berserker spec',
    bounds: box3(-60, -30, -60, 60, 60, 60),
    terrain: terrainFromFn(-60, -60, 1, 121, 121, height),
    solids,
    zones,
    rivers: [],
    decor: [],
    spawns: { player: at(0, 0, 0), playerYaw: 0, enemies: [] },
    forts: [],
    checkpoints: [],
    backdrop: { paper: '#f2eee4', ink: '#151515', wash: '#5d7b9b', accent: '#f08a4b', sunDir: { x: 0, y: 1, z: 0 }, fog: 0, seed: 1 },
  };
}

/** `real`: the real player and combat kit; else the stub player (it stands where it is put). */
export function setup(spawns: EnemySpawn[], playerAt: Vec3, level: Level = flat(), opts: { real?: boolean; hearts?: number; activation?: boolean; powers?: AbilityId[] } = {}) {
  const sim = new Sim(level, { activation: opts.activation ?? false });
  const log: Logged[] = [];
  sim.events.onAny((type, p) => log.push({ type, p: p as unknown as Record<string, unknown>, time: sim.time }));
  const kit = createCombatKit();
  for (const id of opts.powers ?? []) kit.combat.grantAbility?.(id);
  const player = opts.real ? createPlayer({ spawn: playerAt, yaw: 0, combat: kit.combat, autoRespawn: false, maxHp: opts.hearts ?? 4 }) : new StubPlayer({ spawn: playerAt, yaw: 0 });
  sim.add(player);
  spawnEnemies({ ...level, spawns: { ...level.spawns, enemies: spawns } }, { ninja: byClass({ blade: createNinja, bandit: createBandit, berserker: createBerserker }) }, { shuriken: opts.real ? kit.shuriken : stubShuriken }, (a) => sim.add(a));
  const berserkers = () => sim.actors.filter(isBerserker) as BerserkerActor[];
  const step = (input: InputState = emptyInput()) => {
    sim.step(input, FIXED_DT);
    for (const b of berserkers()) checkBody(sim, b);
  };
  const run = (seconds: number, each?: () => InputState | void) => {
    for (let i = Math.round(seconds / FIXED_DT); i > 0; i--) step(each?.() ?? emptyInput());
  };
  const events = (type: keyof GameEvents, ok: (p: Record<string, unknown>) => boolean = () => true) => log.filter((e) => e.type === type && ok(e.p));
  return { sim, log, player, berserkers, step, run, events, ctx: () => sim.context(emptyInput(), FIXED_DT) };
}
export type World = ReturnType<typeof setup>;

/** Every step: a living berserker is never inside a solid or in a hazard. */
export function checkBody(sim: Sim, b: BerserkerActor): void {
  if (!b.alive()) return;
  const box = b.bounds();
  const r = (box.max.x - box.min.x) / 2;
  const where = `${b.id} at ${b.pos.x.toFixed(2)}, ${b.pos.y.toFixed(2)}, ${b.pos.z.toFixed(2)} (${b.debug().action})`;
  if (!sim.physics.isFree(bodyBox({ pos: at(b.pos.x, b.pos.y + 0.08, b.pos.z), radius: r - 0.04, height: box.max.y - box.min.y - 0.14 }))) throw new Error(`berserker inside a solid: ${where}`);
  if (hazardFor(sim.physics, at(b.pos.x, b.pos.y + 0.5, b.pos.z), r - 0.05, 1)) throw new Error(`berserker in a hazard: ${where}`);
}
export const alert = (w: World, b: Actor & { notice(c: never, p: Vec3, r: 'boss'): void }): void => b.notice(w.ctx() as never, { ...w.player.pos }, 'boss');
