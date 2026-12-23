// Test helpers for the Hollow Ronin specs (imported by *.test.ts and the POC's arena module only).
import type { EnemySpawn, GameEvents, InputState, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { box3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { terrainFromFn } from '../../core/terrain';
import { createCombatKit } from '../combat';
import { createNinja } from '../enemies';
import { createPhantom, type PhantomActor } from '../phantom';
import { createPlayer } from '../player';
import { byClass, type ShurikenFactory } from '../shared/enemy';
import type { PlayerActor } from '../shared/player';
import { StubPlayer, stubShuriken } from '../shared/testing/stubs';
import { createHollowRonin, type HollowRonin } from './index';

export interface Logged {
  type: keyof GameEvents;
  p: Record<string, unknown>;
  time: number;
}
export const at = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
export const RONIN_ID = 990;
export const GROUP = 9;

let nextId = 9100;
export const solid = (b: ReturnType<typeof box3>, material: Solid['material'] = 'stone', tag = 'test'): Solid => ({ id: nextId++, box: b, material, tag });

/**
 * The graveyard arena: 32 × 32 m of flat ground (centre at the origin), low grave stones (0.6–0.9 m) in rows, two
 * broken walls (2.2 m high, gapped), bounded by a 3 m wall ring.
 */
export function graveyard(): Level {
  const solids: Solid[] = [];
  // the boundary (with a 2 m margin of open ground inside the level bounds)
  solids.push(solid(box3(-17, 0, -17, 17, 3, -16)), solid(box3(-17, 0, 16, 17, 3, 17)), solid(box3(-17, 0, -16, -16, 3, 16)), solid(box3(16, 0, -16, 17, 3, 16)));
  // grave stones: 0.5 × 0.25 m slabs in three rows (low enough to see over, enough to block a dash or a portal)
  for (const z of [-9, -3, 7]) for (const x of [-11, -7, -3, 3, 7, 11]) solids.push(solid(box3(x - 0.25, 0, z - 0.12, x + 0.25, z === -3 ? 0.9 : 0.6, z + 0.12), 'stone', 'grave'));
  // two broken walls (a gap in each)
  solids.push(solid(box3(-12, 0, 11, -6, 2.2, 11.5), 'stone', 'ruin'), solid(box3(-4, 0, 11, -1, 1.4, 11.5), 'stone', 'ruin'));
  solids.push(solid(box3(5, 0, -13.5, 5.5, 2.2, -8), 'stone', 'ruin'), solid(box3(5, 0, -6, 5.5, 1.2, -4), 'stone', 'ruin'));
  return {
    name: 'Hollow Ronin graveyard',
    bounds: box3(-20, -10, -20, 20, 30, 20),
    terrain: terrainFromFn(-20, -20, 1, 41, 41, () => 0),
    solids,
    zones: [],
    rivers: [],
    decor: [],
    spawns: { player: { x: 0, y: 0, z: -12 }, playerYaw: 0, enemies: [] },
    forts: [],
    checkpoints: [],
    backdrop: { paper: '#f2eee4', ink: '#151515', wash: '#5d7b9b', accent: '#f08a4b', sunDir: { x: 0, y: 1, z: 0 }, fog: 0, seed: 1 },
  };
}

/** The Ronin's spawn (and, `phantoms` > 0, theirs: the level spawns them with his groupId). */
export function roninSpawns(phantoms = 0, ronin: Vec3 = at(0, 0, 2), yaw = Math.PI): EnemySpawn[] {
  const s: EnemySpawn[] = [{ id: RONIN_ID, kind: 'shogun', boss: 'hollowRonin', pos: ronin, yaw, groupId: GROUP }];
  const ph = [at(-6, 0, 4), at(6, 0, 4), at(0, 0, 9)];
  for (let k = 0; k < phantoms; k++) s.push({ id: 991 + k, kind: 'ninja', class: 'phantom', pos: ph[k], yaw: Math.PI, groupId: GROUP });
  return s;
}

const ninjaFactory = byClass({ blade: createNinja, phantom: createPhantom });

function world<P extends PlayerActor>(spawns: EnemySpawn[], level: Level, player: P, shuriken: ShurikenFactory) {
  const sim = new Sim(level);
  const log: Logged[] = [];
  sim.events.onAny((type, p) => log.push({ type, p: p as Record<string, unknown>, time: sim.time }));
  sim.add(player); // player FIRST
  const enemies = spawns.map((s) => (s.kind === 'shogun' ? createHollowRonin(s, level, { shuriken }) : ninjaFactory(s, level, { shuriken })));
  for (const e of enemies) sim.add(e);
  // the Ronin is the spawn that IS him (a real level gives him its own id; the bench fixture's is RONIN_ID)
  const ri = spawns.findIndex((s) => s.boss === 'hollowRonin');
  const roninActor = ri >= 0 ? enemies[ri] : enemies.find((e) => e.id === RONIN_ID);
  const ronin = roninActor as unknown as HollowRonin;
  const phantoms = enemies.filter((e) => e !== roninActor) as unknown as PhantomActor[];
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
  return { sim, log, player, enemies, ronin, phantoms, step, run, ctx, events };
}

export function setup(spawns: EnemySpawn[], playerAt: Vec3, level: Level = graveyard(), playerYaw = 0) {
  return world(spawns, level, new StubPlayer({ spawn: playerAt, yaw: playerYaw }), stubShuriken);
}
export function setupReal(spawns: EnemySpawn[], playerAt: Vec3, level: Level = graveyard(), playerYaw = 0) {
  const kit = createCombatKit();
  return world(spawns, level, createPlayer({ spawn: playerAt, yaw: playerYaw, combat: kit.combat }), kit.shuriken);
}
export type World = ReturnType<typeof setup> | ReturnType<typeof setupReal>;

/** Engage him on the player right now. */
export function engage(w: World): void {
  w.ronin.notice(w.ctx(), { ...w.player.pos }, 'boss');
}

/** (the rework: an evade opens nothing) An EXPOSED Ronin for a hit spec: his own step-strike, stepped into its recovery
 *  (the window every opening now comes from). The cut lands on a standing player (its opening × RONIN.exposedDamageMul). */
export function exposeByStrike(w: World, maxSeconds = 4): void {
  const r = w.ronin;
  if (!r.debugStartAttack('step', w.ctx())) throw new Error('exposeByStrike: no step-strike');
  for (let i = 0; i < Math.round(maxSeconds / FIXED_DT) && r.debug().state !== 'recover'; i++) w.step();
  if (!r.exposed()) throw new Error('exposeByStrike: not exposed');
}
