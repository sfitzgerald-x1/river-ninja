// Test helpers for the sorcerer's specs and fights (imported by *.test.ts and the bench only).
import { createWanderer } from '../wanderer';
import type { EnemySpawn, GameEvents, InputState, Level, NinjaClass, Solid, Zone } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { ThirdPersonCamera } from '../../core/camera';
import { emptyInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { box3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { terrainFromFn } from '../../core/terrain';
import { createArcher } from '../archer';
import { createBandit } from '../bandit';
import { createCombatKit } from '../combat';
import { createNinja } from '../enemies';
import { createPlayer } from '../player';
import { byClass, spawnEnemies, type EnemyActor } from '../shared/enemy';
import { createSorcerer, isSorcerer } from './index';

export interface Logged {
  type: keyof GameEvents;
  p: Record<string, unknown>;
  time: number;
}
export const at = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
export const spawn = (id: number, pos: Vec3, yaw = Math.PI, extra: Partial<EnemySpawn> = {}, cls: NinjaClass = 'sorcerer'): EnemySpawn => ({ id, kind: 'ninja', class: cls, pos, yaw, groupId: 1, ...extra });
let nextSolid = 7000;
export const solid = (b: Solid['box'], extra: Partial<Solid> = {}): Solid => ({ id: nextSolid++, box: b, material: 'stone', ...extra });

export function flat(o: { solids?: Solid[]; zones?: Zone[]; height?: (x: number, z: number) => number; extra?: Partial<Level> } = {}): Level {
  return {
    name: 'sorcerer spec level',
    bounds: box3(-80, -30, -80, 80, 60, 80),
    terrain: terrainFromFn(-80, -80, 1, 161, 161, o.height ?? (() => 0)),
    solids: o.solids ?? [],
    zones: o.zones ?? [],
    rivers: [],
    decor: [],
    spawns: { player: { x: 0, y: 0, z: 0 }, playerYaw: 0, enemies: [] },
    forts: [],
    checkpoints: [],
    backdrop: { paper: '#f2eee4', ink: '#151515', wash: '#5d7b9b', accent: '#f08a4b', sunDir: { x: 0, y: 1, z: 0 }, fog: 0, seed: 1 },
    ...o.extra,
  };
}

/** The real player and the real combat kit, then the enemies. The camera looks along `camera()` unless an input says otherwise. */
export function arena(spawns: EnemySpawn[], playerAt: Vec3 = at(0, 0, 0), o: { level?: Level; yaw?: number; activation?: boolean; maxHp?: number } = {}) {
  const level = o.level ?? flat();
  level.spawns.enemies = spawns;
  const sim = new Sim(level, { activation: o.activation ?? false });
  const log: Logged[] = [];
  sim.events.onAny((type, p) => log.push({ type, p: p as Record<string, unknown>, time: sim.time }));
  const kit = createCombatKit();
  const player = createPlayer({ spawn: playerAt, yaw: o.yaw ?? 0, combat: kit.combat, autoRespawn: false, ...(o.maxHp ? { maxHp: o.maxHp } : {}) });
  sim.add(player);
  const enemies: EnemyActor[] = spawnEnemies(level, { ninja: byClass({ blade: createNinja, bandit: createBandit, archer: createArcher, sorcerer: createSorcerer, wanderer: createWanderer }) }, { shuriken: kit.shuriken }, (a) => sim.add(a));
  let cam = o.yaw ?? 0;
  // THE GAME'S CAMERA, at its resting pitch: every step's input carries where it stands and looks, as the game's does
  const rig = new ThirdPersonCamera();
  rig.snap(player.pos, cam);
  const through = (i: InputState): InputState => {
    rig.yaw = i.cameraYaw;
    rig.follow(player.pos, FIXED_DT, sim.physics);
    i.cameraPitch = rig.pitch;
    i.cameraPos = { ...rig.position };
    i.aimDir = rig.forward();
    return i;
  };
  const blank = (): InputState => ({ ...emptyInput(), cameraYaw: cam });
  const step = (i: InputState = blank()) => sim.step(through(i), FIXED_DT);
  const run = (seconds: number, input?: (t: number) => InputState, stop?: () => boolean) => {
    for (let n = Math.round(seconds / FIXED_DT); n > 0; n--) {
      step(input?.(sim.time) ?? blank());
      if (stop?.()) return true;
    }
    return false;
  };
  const ctx = () => sim.context(blank(), FIXED_DT);
  const events = (type: keyof GameEvents, f: (p: Record<string, unknown>) => boolean = () => true) => log.filter((e) => e.type === type && f(e.p));
  const alertAll = () => {
    for (const e of enemies) e.notice(ctx(), { ...player.pos }, 'group');
  };
  return { rig, sim, log, kit, player, enemies, sorcerers: enemies.filter(isSorcerer), step, run, ctx, events, alertAll, look: (y: number) => (cam = y), level };
}
export type Arena = ReturnType<typeof arena>;
