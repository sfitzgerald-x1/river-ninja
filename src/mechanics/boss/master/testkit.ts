// Test / POC helpers for the Shogun master: the temple hall (the dimensions of the world coder's `buildAscent` hall,
// which is not on main yet) and worlds with the stub or the real player.
import type { EnemySpawn, Fort, GameEvents, InputState, Level, Solid, Zone } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import type { Vec3 } from '../../../core/math';
import { box3 } from '../../../core/math';
import { Sim } from '../../../core/sim';
import { terrainFromFn } from '../../../core/terrain';
import { createCombatKit } from '../../combat';
import { createPlayer } from '../../player';
import type { ShurikenFactory } from '../../shared/enemy';
import type { PlayerActor } from '../../shared/player';
import { StubPlayer, stubShuriken } from '../../shared/testing/stubs';
import { makeShogunMaster, type ShogunMaster } from './master';

export interface Logged {
  type: keyof GameEvents;
  p: Record<string, unknown>;
  time: number;
}
export const at = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
export const MASTER_ID = 980;
export const HALL = { x0: -18, x1: 18, z0: -12, z1: 12, wall: 8.6, ceiling: 8.6, door: { x0: -5, x1: 5, h: 5 } } as const;

let nextId = 9300;
export const solid = (b: ReturnType<typeof box3>, material: Solid['material'] = 'stone', tag = 'hall'): Solid => ({ id: nextId++, box: b, material, tag });
export const zone = (kind: Zone['kind'], b: ReturnType<typeof box3>): Zone => ({ id: nextId++, kind, box: b });

/** The pillars: two rows (inner kick faces 3.8 m apart: centres at z ±2.5, 1.2 m square) at x ±6 and ±12. */
export const PILLARS: Vec3[] = [-12, -6, 6, 12].flatMap((x) => [at(x, 0, -2.5), at(x, 0, 2.5)]);

/**
 * The temple hall: a 36 × 24 m interior (x −18…18, z −12…12) with 8.6 m walls and a ceiling slab at 8.6 m; a 10 m-wide,
 * 5 m-high door in the south wall (z −12) whose `Fort.gate` closes while he is engaged; two rows of 1.2 m pillars
 * (floor to ceiling); standable beams (2 m wide) 4.5–5.0 m along both rows; four braziers. The player approaches from the south.
 */
export function templeHall(): Level {
  const T = 0.8;
  const { x0, x1, z0, z1, wall } = HALL;
  const solids: Solid[] = [
    solid(box3(x0 - T, 0, z1, x1 + T, wall, z1 + T)), // north
    solid(box3(x0 - T, 0, z0 - T, HALL.door.x0, wall, z0)), // south, west of the door
    solid(box3(HALL.door.x1, 0, z0 - T, x1 + T, wall, z0)), // south, east of the door
    solid(box3(HALL.door.x0, HALL.door.h, z0 - T, HALL.door.x1, wall, z0)), // lintel
    solid(box3(x0 - T, 0, z0, x0, wall, z1)), // west
    solid(box3(x1, 0, z0, x1 + T, wall, z1)), // east
    solid(box3(x0 - T, HALL.ceiling, z0 - T, x1 + T, HALL.ceiling + 0.4, z1 + T), 'wood', 'ceiling'),
  ];
  for (const p of PILLARS) solids.push(solid(box3(p.x - 0.6, 0, p.z - 0.6, p.x + 0.6, HALL.ceiling, p.z + 0.6), 'wood', 'pillar'));
  // beams 2 m wide (the boss must be able to portal onto anything the player can stand on)
  for (const z of [-2.5, 2.5]) solids.push(solid(box3(-12.6, 4.5, z - 1.0, 12.6, 5.0, z + 1.0), 'wood', 'beam'));
  for (const [x, z] of [
    [-15, -9],
    [15, -9],
    [-15, 9],
    [15, 9],
  ])
    solids.push(solid(box3(x - 0.4, 0, z - 0.4, x + 0.4, 1.0, z + 0.4), 'stone', 'brazier'));
  const fort: Fort = {
    id: 7,
    name: 'Temple of the Shogun',
    bounds: box3(x0 - T, 0, z0 - T, x1 + T, HALL.ceiling + 0.4, z1 + T),
    courtyard: box3(x0, 0, z0, x1, HALL.ceiling, z1),
    entrances: [box3(HALL.door.x0, 0, z0 - T, HALL.door.x1, HALL.door.h, z0)],
    bossSpawnId: MASTER_ID,
    gate: box3(HALL.door.x0, 0, z0 - T, HALL.door.x1, HALL.door.h, z0),
  };
  return {
    name: 'Temple hall',
    bounds: box3(-30, -10, -30, 30, 30, 30),
    terrain: terrainFromFn(-30, -30, 1, 61, 61, () => 0),
    solids,
    zones: [],
    rivers: [],
    decor: [],
    spawns: { player: { x: 0, y: 0, z: -20 }, playerYaw: 0, enemies: [] },
    forts: [fort],
    checkpoints: [],
    backdrop: { paper: '#f2eee4', ink: '#151515', wash: '#2b2b2b', accent: '#c9a23a', sunDir: { x: 0, y: 1, z: 0 }, fog: 0, seed: 3 },
  };
}

export function masterSpawn(pos: Vec3 = at(0, 0, 6), yaw = Math.PI): EnemySpawn {
  return { id: MASTER_ID, kind: 'shogun', boss: 'shogun', pos, yaw, groupId: 98, fortId: 7 };
}

function world<P extends PlayerActor>(spawn: EnemySpawn, level: Level, player: P, shuriken: ShurikenFactory) {
  const sim = new Sim(level);
  const log: Logged[] = [];
  sim.events.onAny((type, p) => log.push({ type, p: p as Record<string, unknown>, time: sim.time }));
  sim.add(player); // player FIRST
  const master = makeShogunMaster(spawn, level, { shuriken }) as ShogunMaster;
  sim.add(master);
  const step = (input: InputState = emptyInput(), dt = FIXED_DT) => sim.step(input, dt);
  const run = (seconds: number, input: InputState | ((t: number) => InputState | void) = emptyInput(), each?: () => void) => {
    const n = Math.round(seconds / FIXED_DT);
    for (let i = 0; i < n; i++) {
      step((typeof input === 'function' ? input(sim.time) : input) || emptyInput());
      each?.();
    }
  };
  const ctx = () => sim.context(emptyInput(), FIXED_DT);
  const events = (type: keyof GameEvents | string, filter: (p: Record<string, unknown>) => boolean = () => true) => log.filter((e) => (e.type as string) === type && filter(e.p));
  return { sim, log, player, master, step, run, ctx, events };
}

export function setup(playerAt: Vec3 = at(0, 0, 2), spawn: EnemySpawn = masterSpawn(), level: Level = templeHall(), yaw = 0) {
  return world(spawn, level, new StubPlayer({ spawn: playerAt, yaw }), stubShuriken);
}
export function setupReal(playerAt: Vec3 = at(0, 0, 2), spawn: EnemySpawn = masterSpawn(), level: Level = templeHall(), yaw = 0) {
  const kit = createCombatKit();
  return world(spawn, level, createPlayer({ spawn: playerAt, yaw, combat: kit.combat }), kit.shuriken);
}
export type World = ReturnType<typeof setup> | ReturnType<typeof setupReal>;

export function engage(w: World): void {
  w.master.notice(w.ctx(), { ...w.player.pos }, 'boss');
}
/** Steps through his ENGAGE BEAT (MASTER_AI.engageBeat, from dormant: he only turns to face the player), for fixtures
 *  that test what he does after it. */
export function pastEngageBeat(w: World): void {
  for (let i = 0; i < 200 && (w.master.view() as { footwork?: string }).footwork === 'engage'; i++) w.step();
}

/** (review of 54ddfd62) step until his post-roar second is over: in it nothing of his starts (a test that starts an
 *  attack right after `debugSetPhase(…, 3)` or a break must wait it out, as a player would see) */
export function pastPostRoar(w: World): void {
  const m = w.master as unknown as { startsLocked(): boolean };
  for (let i = 0; i < 180 && m.startsLocked(); i++) w.step();
}
