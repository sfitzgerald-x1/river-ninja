// Test helpers for the heavy-samurai specs (imported by *.test.ts only).
import type { EnemySpawn, GameEvents, InputState, Level, NinjaClass, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { box3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { terrainFromFn } from '../../core/terrain';
import { createCombatKit } from '../combat';
import { createNinja } from '../enemies';
import { createPlayer } from '../player';
import { byClass, type ShurikenFactory } from '../shared/enemy';
import type { PlayerActor } from '../shared/player';
import { StubPlayer, stubShuriken } from '../shared/testing/stubs';
import type { HeavyActor } from './heavy';
import { createHeavy } from './index';
import { createPhantom } from '../phantom';

export interface Logged {
  type: keyof GameEvents;
  p: Record<string, unknown>;
  time: number;
}

export const at = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
export function spawn(id: number, pos: Vec3, yaw: number, cls: NinjaClass = 'heavy', extra: Partial<EnemySpawn> = {}): EnemySpawn {
  return { id, kind: 'ninja', class: cls, pos, yaw, groupId: 1, ...extra };
}

const factory = byClass({ blade: createNinja, heavy: createHeavy, phantom: createPhantom });

function world<P extends PlayerActor>(spawns: EnemySpawn[], level: Level, player: P, shuriken: ShurikenFactory) {
  const sim = new Sim(level);
  const log: Logged[] = [];
  sim.events.onAny((type, p) => log.push({ type, p: p as Record<string, unknown>, time: sim.time }));
  sim.add(player); // player FIRST
  const enemies = spawns.map((s) => factory(s, level, { shuriken }));
  for (const e of enemies) sim.add(e);
  const heavies = enemies.filter((e) => e.view().ninjaClass === 'heavy') as unknown as HeavyActor[];
  const step = (input: InputState = emptyInput(), dt = FIXED_DT) => sim.step(input, dt);
  const run = (seconds: number, input: InputState | ((t: number) => InputState | void) = emptyInput(), each?: () => void) => {
    const n = Math.round(seconds / FIXED_DT);
    for (let i = 0; i < n; i++) {
      step((typeof input === 'function' ? input(sim.time) : input) || emptyInput());
      each?.();
    }
  };
  const ctx = () => sim.context(emptyInput(), FIXED_DT);
  const events = (type: keyof GameEvents, filter: (p: Record<string, unknown>) => boolean = () => true) => log.filter((e) => e.type === type && filter(e.p));
  return { sim, log, player, enemies, heavies, step, run, ctx, events };
}

export function setup(spawns: EnemySpawn[], playerAt: Vec3, level: Level, playerYaw = 0) {
  return world(spawns, level, new StubPlayer({ spawn: playerAt, yaw: playerYaw }), stubShuriken);
}
export function setupReal(spawns: EnemySpawn[], playerAt: Vec3, level: Level, playerYaw = 0) {
  const kit = createCombatKit();
  return world(spawns, level, createPlayer({ spawn: playerAt, yaw: playerYaw, combat: kit.combat }), kit.shuriken);
}
export type World = ReturnType<typeof setup> | ReturnType<typeof setupReal>;

let nextId = 8000;
export const solid = (b: ReturnType<typeof box3>, material: Solid['material'] = 'stone', tag = 'test'): Solid => ({ id: nextId++, box: b, material, tag });

export function flatLevel(solids: Solid[] = []): Level {
  return {
    name: 'heavy spec level',
    bounds: box3(-60, -30, -60, 60, 60, 60),
    terrain: terrainFromFn(-60, -60, 1, 121, 121, () => 0),
    solids,
    zones: [],
    rivers: [],
    decor: [],
    spawns: { player: { x: 0, y: 0, z: 0 }, playerYaw: 0, enemies: [] },
    forts: [],
    checkpoints: [],
    backdrop: { paper: '#f2eee4', ink: '#151515', wash: '#5d7b9b', accent: '#f08a4b', sunDir: { x: 0, y: 1, z: 0 }, fog: 0, seed: 1 },
  };
}

/**
 * A fort gate fixture: a 1.5 m wall with a 5 m gate opening at z 10 (x −2.5…2.5), a 1 m raised ramp / plinth in front
 * of it (z 4…10, x −6…6, with a 0.4 m step at its front edge) — the guards stand on the plinth.
 */
export function gateLevel(): Level {
  return flatLevel([
    solid(box3(-30, 0, 10, -2.5, 7, 11.5)),
    solid(box3(2.5, 0, 10, 30, 7, 11.5)),
    solid(box3(-2.5, 4.5, 10, 2.5, 7, 11.5), 'wood', 'gate'),
    solid(box3(-6, 0, 4, 6, 0.4, 10), 'stone', 'ramp'),
  ]);
}

/** Alert an enemy on the player right now. */
export function alertOn(w: World, a: { notice(ctx: never, at: Vec3, reason: 'group'): void }): void {
  a.notice(w.ctx() as never, { ...w.player.pos }, 'group');
}
