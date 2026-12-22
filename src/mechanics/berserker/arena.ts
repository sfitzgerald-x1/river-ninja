// Test grounds for the Berserker (POC page, tests, bench). Pure Level data; nothing here is placed in the game.
//   DUEL  — a 12 × 12 m clearing ringed by trunks, a rock at its edge (the sakura wood's camp)
//   HALL  — a 24 × 24 m walled hall with six pillars and one 1.4 m block (the palace pair)
//   COURT — his court before the toll bridge as the sakura maze plans it (57488737, 2026-12-22): a barred gate behind him,
//           round trunks to bait his rush into; its centre (44, −144.5) is 0, 0 here. COURT3 = without the fourth trunk
//   YARD  — open ground 20 × 20 m with two walls and a crate (with bandits)
import type { EnemySpawn, Level, Solid } from '../../core/contract';
import { box3, type Vec3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';

export type ArenaName = 'duel' | 'hall' | 'yard' | 'court' | 'court3';

export const ARENA_START: Record<ArenaName, Vec3> = {
  duel: { x: 0, y: 0, z: -11 },
  hall: { x: 0, y: 0, z: -4.5 },
  yard: { x: 0, y: 0, z: -12 },
  court: { x: 9.4, y: 0, z: -0.9 }, // on the trail as it enters: (53.4, −145.4)
  court3: { x: 9.4, y: 0, z: -0.9 },
};

const berserker = (id: number, x: number, z: number, groupId: number): EnemySpawn => ({ id, kind: 'ninja', class: 'berserker', pos: { x, y: 0, z }, yaw: Math.PI, groupId });
const bandit = (id: number, x: number, z: number, groupId: number): EnemySpawn => ({ id, kind: 'ninja', class: 'bandit', pos: { x, y: 0, z }, yaw: Math.PI, groupId });

const COURT = box3(-8, -0.5, -6, 6.5, 3, 6);
export const arenaSpawns = (name: ArenaName): EnemySpawn[] =>
  name === 'court' || name === 'court3' ? [{ ...berserker(701, -6.5, -0.5, 71), yaw: Math.PI / 2 }] : name === 'duel' ? [berserker(701, 0, 3, 71)] : name === 'hall' ? [berserker(701, -3.5, 5, 71), berserker(702, 3.5, 5, 71)] : [berserker(701, 0, 5, 71), bandit(711, -4, 4, 71), bandit(712, 4, 4, 71)];

function solids(name: ArenaName): Solid[] {
  let id = 71_000;
  const S = (b: Solid['box'], material: Solid['material'], tag: string, extra: Partial<Solid> = {}): Solid => ({ id: id++, box: b, material, tag, ...extra });
  const trunk = (x: number, z: number, r = 0.45) => S(box3(x - r, 0, z - r, x + r, 9, z + r), 'wood', 'trunk', { shape: 'cylinder' });
  if (name === 'duel') {
    const ring: [number, number][] = [[-6.6, -4.5], [-7, 0], [-6.4, 4.2], [-3, 6.8], [1.2, 7.2], [5, 6], [7, 2.2], [6.8, -5], [-3.8, -7.4], [3.8, -7.6]];
    return [...ring.map(([x, z]) => trunk(x, z)), S(box3(5.6, 0, -2.6, 8, 1.9, 0), 'rock', 'rock')];
  }
  if (name === 'court' || name === 'court3') {
    const post = (x: number, z: number) => S(box3(x - 0.3, 0, z - 0.3, x + 0.3, 1.8, z + 0.3), 'wood', 'trunk', { shape: 'cylinder' });
    return [
      S(box3(-13.5, 0, -9, -10.5, 5, -2.3), 'stone', 'wall'),
      S(box3(-13.5, 0, 1.3, -10.5, 5, 9), 'stone', 'wall'),
      S(box3(-12.5, 0, -2.3, -11.5, 4, 1.3), 'wood', 'gate'), // the bar, shut
      S(box3(-10.5, 0, 6.2, -7, 2.5, 9), 'rock', 'rock'),
      S(box3(-10.5, 0, -9, -7, 2.5, -6.2), 'rock', 'rock'),
      post(4.8, 4.3),
      post(5, -5.1),
      post(-3.2, -5.4),
      ...(name === 'court' ? [post(-4.6, 5.1)] : []),
    ];
  }
  if (name === 'hall') {
    const h = 12;
    const wall = (x0: number, z0: number, x1: number, z1: number) => S(box3(x0, 0, z0, x1, 5, z1), 'plaster', 'wall');
    const pillar = (x: number, z: number) => S(box3(x - 0.5, 0, z - 0.5, x + 0.5, 5, z + 0.5), 'wood', 'pillar');
    return [
      wall(-h - 0.6, -h - 0.6, h + 0.6, -h),
      wall(-h - 0.6, h, h + 0.6, h + 0.6),
      wall(-h - 0.6, -h, -h, h),
      wall(h, -h, h + 0.6, h),
      ...[-6, 0, 6].flatMap((z) => [pillar(-6, z), pillar(6, z)]),
      S(box3(-10.5, 0, 8, -8.5, 1.4, 10), 'wood', 'crate'),
    ];
  }
  return [S(box3(-10.6, 0, -4, -10, 4, 8), 'wood', 'wall'), S(box3(10, 0, -4, 10.6, 4, 8), 'wood', 'wall'), S(box3(-2, 0, 10, 0, 1.4, 12), 'wood', 'crate')];
}

export function arenaLevel(name: ArenaName, enemies: EnemySpawn[] = arenaSpawns(name)): Level {
  return {
    name: `berserker ${name}`,
    bounds: box3(-60, -30, -60, 60, 60, 60),
    terrain: terrainFromFn(-60, -60, 1, 121, 121, () => 0),
    solids: solids(name),
    zones: [],
    rivers: [],
    decor: [],
    spawns: { player: { ...ARENA_START[name] }, playerYaw: 0, enemies },
    forts: [],
    checkpoints: [],
    ...(name === 'court' || name === 'court3' ? { barredGates: [{ id: 1, bar: [], court: COURT, groups: [71] }] } : {}),
    backdrop: { paper: '#f2eee4', ink: '#151515', wash: '#5d7b9b', accent: '#f08a4b', sunDir: { x: 0.4, y: 0.8, z: 0.3 }, fog: 0.006, seed: 71 },
  };
}
