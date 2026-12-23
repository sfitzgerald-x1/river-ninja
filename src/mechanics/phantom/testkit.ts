// Test helpers for the phantom specs (imported by *.test.ts only).
import { NORTH_LIFT_OF } from '../../world/northLift';
import type { Actor, EnemySpawn, GameEvents, InputState, Level, NinjaClass, Solid, Zone } from '../../core/contract';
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
import { createPhantom } from './index';
import type { PhantomActor } from './phantom';

export interface Logged {
  type: keyof GameEvents;
  p: Record<string, unknown>;
  time: number;
}

export const at = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
export function spawn(id: number, pos: Vec3, yaw: number, cls: NinjaClass = 'phantom', extra: Partial<EnemySpawn> = {}): EnemySpawn {
  return { id, kind: 'ninja', class: cls, pos, yaw, groupId: 1, ...extra };
}

const factory = byClass({ blade: createNinja, phantom: createPhantom });

/** (E-SLEEP benches) run the testkit's worlds with core's actor activation on (`new Sim(level, { activation })`). */
export const TESTKIT = { activation: false };

function world<P extends PlayerActor>(spawns: EnemySpawn[], level: Level, player: P, shuriken: ShurikenFactory) {
  const sim = new Sim(level, { activation: TESTKIT.activation });
  const log: Logged[] = [];
  sim.events.onAny((type, p) => log.push({ type, p: p as Record<string, unknown>, time: sim.time }));
  sim.add(player); // player FIRST
  const enemies = spawns.map((s) => factory(s, level, { shuriken }));
  for (const e of enemies) sim.add(e);
  const phantoms = enemies.filter((e): e is PhantomActor => (e.view().ninjaClass ?? 'blade') === 'phantom') as PhantomActor[];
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
  return { sim, log, player, enemies, phantoms, step, run, ctx, events };
}

export function setup(spawns: EnemySpawn[], playerAt: Vec3, level: Level, playerYaw = 0) {
  return world(spawns, level, new StubPlayer({ spawn: playerAt, yaw: playerYaw }), stubShuriken);
}
export function setupReal(spawns: EnemySpawn[], playerAt: Vec3, level: Level, playerYaw = 0) {
  const kit = createCombatKit();
  return world(spawns, level, createPlayer({ spawn: playerAt, yaw: playerYaw, combat: kit.combat }), kit.shuriken);
}
export type World = ReturnType<typeof setup>;

let nextId = 7000;
export const solid = (b: ReturnType<typeof box3>, material: Solid['material'] = 'stone', tag = 'test'): Solid => ({ id: nextId++, box: b, material, tag });
export const zone = (kind: Zone['kind'], b: ReturnType<typeof box3>): Zone => ({ id: nextId++, kind, box: b });

/** A hand-built level: terrain from `height` (flat by default) on x/z −60…60, plus the given solids and zones. */
export function flatLevel(solids: Solid[] = [], zones: Zone[] = [], height: (x: number, z: number) => number = () => 0): Level {
  return {
    name: 'phantom spec level',
    bounds: box3(-60, -30, -60, 60, 60, 60),
    terrain: terrainFromFn(-60, -60, 1, 121, 121, height),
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

/** Alert a phantom on the player right now (a sighting at the player's position). */
export function alertOn(w: World | ReturnType<typeof setupReal>, a: Actor): void {
  (a as unknown as { notice(ctx: unknown, at: Vec3, reason: string): void }).notice(w.ctx(), { ...w.player.pos }, 'group');
}

/** m: how far the ground north of the valley's cliff (the palace with it) stands over the heights these tests name: the level's own
 *  record (world/northLift.ts), 0 on a level without it. */
export const upOf = (level: Level): number => NORTH_LIFT_OF.get(level)?.dy ?? 0;
