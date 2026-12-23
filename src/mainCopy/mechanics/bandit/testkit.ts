// Test helpers for the bandit specs (imported by *.test.ts only).
import type { Actor, EnemySpawn, GameEvents, InputState, Level, NinjaClass, Solid, Zone } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Box3, Vec3 } from '../../core/math';
import { box3 } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { Sim } from '../../core/sim';
import { terrainFromFn } from '../../core/terrain';
import { createCombatKit } from '../combat';
import { createNinja } from '../enemies';
import { createArcher } from '../archer';
import { createPlayer } from '../player';
import { byClass, spawnEnemies, type EnemyFactory, type ShurikenFactory } from '../shared/enemy';
import type { PlayerActor } from '../shared/player';
import { StubPlayer, stubShuriken } from '../shared/testing/stubs';
import { isBandit, type BanditActor } from './bandit';
import { hazardFor } from './common';
import { createBandit, createLieutenant } from './index';
import { GateController } from '../../core/gates';

export interface Logged {
  type: keyof GameEvents;
  p: Record<string, unknown>;
  time: number;
}

export interface WorldOptions {
  /** Per-tick body check (default on). */
  check?: boolean;
  /** Factory for `kind: 'shogun'` spawns (the King's specs pass theirs). */
  shogun?: EnemyFactory;
  /** The real player respawns by itself after death (default true); false = the game owns the death beat (K-RESUME). */
  autoRespawn?: boolean;
  /** The Sim's activation option (Actor.canSleep: thin / pause far, unaware actors; K-SLEEP). Default off. */
  activation?: boolean;
}

export const at = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
export function spawn(id: number, pos: Vec3, yaw: number, extra: Partial<EnemySpawn> = {}, cls: NinjaClass = 'bandit'): EnemySpawn {
  return { id, kind: 'ninja', class: cls, pos, yaw, groupId: 1, ...extra };
}


/**
 * Per-tick invariant (spec rule): no living bandit-module actor is ever inside solid geometry or in a hazard zone.
 * Throws with the actor and its position.
 */
export function checkBodies(sim: Sim): void {
  for (const a of sim.actors) {
    if (!a.alive() || a.faction !== 'enemy') continue;
    const v = a.view();
    if (v.ninjaClass !== 'bandit' && v.boss !== 'banditKing') continue;
    // (vaulting bodies included: the King sweeps the whole vault arc before he admits an entry — K2 B3)
    const b = a.bounds();
    const r = (b.max.x - b.min.x) / 2;
    const inner = bodyBox({ pos: { x: a.pos.x, y: a.pos.y + 0.06, z: a.pos.z }, radius: r - 0.03, height: b.max.y - b.min.y - 0.1 });
    if (!sim.physics.isFree(inner)) throw new Error(`actor ${a.id} inside geometry at ${a.pos.x.toFixed(2)}, ${a.pos.y.toFixed(2)}, ${a.pos.z.toFixed(2)} (anim ${v.anim})`);
    if (hazardFor(sim.physics, { x: a.pos.x, y: a.pos.y + 0.5, z: a.pos.z }, r - 0.05, b.max.y - b.min.y - 0.5)) throw new Error(`actor ${a.id} in a hazard at ${a.pos.x.toFixed(2)}, ${a.pos.y.toFixed(2)}, ${a.pos.z.toFixed(2)}`);
  }
}

function world<P extends PlayerActor>(spawns: EnemySpawn[], level: Level, player: P, shuriken: ShurikenFactory, opts: WorldOptions = {}) {
  const sim = new Sim(level, { activation: opts.activation ?? false });
  const log: Logged[] = [];
  sim.events.onAny((type, p) => log.push({ type, p: p as Record<string, unknown>, time: sim.time }));
  sim.add(player); // player FIRST
  level.spawns.enemies = spawns;
  const enemies: Actor[] = [];
  const gates = new GateController(sim);
  // archers too (the real fort's post archers: fight(..., { camp: 'fort' }))
  spawnEnemies(level, { ninja: byClass({ blade: createNinja, bandit: createBandit, archer: createArcher, lieutenant: createLieutenant }), ...(opts.shogun ? { shogun: opts.shogun } : {}) }, { shuriken }, (a) => {
    enemies.push(a);
    sim.add(a);
  });
  const check = opts.check ?? true;
  const step = (input: InputState = emptyInput(), dt = FIXED_DT) => {
    sim.step(input, dt);
    gates.step();
    if (check) checkBodies(sim);
  };
  const run = (seconds: number, input: InputState | ((t: number) => InputState | void) = emptyInput(), each?: () => void) => {
    const n = Math.round(seconds / FIXED_DT);
    for (let i = 0; i < n; i++) {
      step((typeof input === 'function' ? input(sim.time) : input) || emptyInput());
      each?.();
    }
  };
  const ctx = () => sim.context(emptyInput(), FIXED_DT);
  const events = (type: keyof GameEvents, filter: (p: Record<string, unknown>) => boolean = () => true) => log.filter((e) => e.type === type && filter(e.p));
  /** Every bandit in the sim (level-spawned and henchmen the King added). */
  const bandits = () => sim.actors.filter(isBandit) as BanditActor[];
  return { sim, log, player, enemies, bandits, gates, step, run, ctx, events };
}

export function setup(spawns: EnemySpawn[], playerAt: Vec3, level: Level = flatLevel(), playerYaw = 0, opts: WorldOptions = {}) {
  return world(spawns, level, new StubPlayer({ spawn: playerAt, yaw: playerYaw }), stubShuriken, opts);
}
/** The REAL player (createPlayer) wired to the REAL combat kit; projectiles from the kit's factory. */
export function setupReal(spawns: EnemySpawn[], playerAt: Vec3, level: Level = flatLevel(), playerYaw = 0, opts: WorldOptions = {}) {
  const kit = createCombatKit();
  return world(spawns, level, createPlayer({ spawn: playerAt, yaw: playerYaw, combat: kit.combat, autoRespawn: opts.autoRespawn ?? true }), kit.shuriken, opts);
}
export type World = ReturnType<typeof setup> | ReturnType<typeof setupReal>;

let nextId = 7000;
export const solid = (b: Box3, material: Solid['material'] = 'wood', tag = 'test'): Solid => ({ id: nextId++, box: b, material, tag });
export const zone = (kind: Zone['kind'], b: Box3): Zone => ({ id: nextId++, kind, box: b });

export function flatLevel(solids: Solid[] = [], zones: Zone[] = [], height: (x: number, z: number) => number = () => 0): Level {
  return {
    name: 'bandit spec level',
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

/** Alert an enemy on the player now. */
export function alertOn(w: World, a: { notice(ctx: never, at: Vec3, reason: 'group'): void }): void {
  a.notice(w.ctx() as never, { ...w.player.pos }, 'group');
}
