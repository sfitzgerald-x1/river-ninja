// THE ROAD AMBUSH (K8 bench fixture; the user: "You can get ambushed on the road from enemies hiding in the bamboo."):
// a straight road north through a bamboo grove — thickets 3 m off the road on both sides — with 2 or 3 bandits lying
// in wait in them (`EnemySpawn.ambush`: they spring when the player comes within `radius` of the road point `at`).
import type { EnemySpawn, Level, Zone } from '../../core/contract';
import { box3, type Vec3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';

export const ROAD = {
  groupId: 90,
  trigger: { x: 0, y: 0, z: 6 } as Vec3, // the road point
  radius: 4.5,
  start: { x: 0, y: 0, z: -12 } as Vec3,
  end: 30, // z: past here the road is walked
} as const;

/** The grove's thickets: x 3 … 7 on both sides of the road, z −2 … 14. */
export const roadThickets = (): Zone[] => [
  { id: 2, kind: 'thicket', box: box3(-7, 0, -2, -3, 3, 14), tag: 'bamboo' },
  { id: 3, kind: 'thicket', box: box3(3, 0, -2, 7, 3, 14), tag: 'bamboo' },
];

/** n (2 or 3) ambushers in the thickets, ≥ 3 m off the road, facing it. */
export function roadAmbushers(n: number, firstId = 900): EnemySpawn[] {
  const spots: { p: Vec3; yaw: number }[] = [
    { p: { x: -4.5, y: 0, z: 7 }, yaw: Math.PI / 2 },
    { p: { x: 4.5, y: 0, z: 5 }, yaw: -Math.PI / 2 },
    { p: { x: -4.5, y: 0, z: 3 }, yaw: Math.PI / 2 },
  ];
  return spots.slice(0, n).map((s, k) => ({
    id: firstId + k,
    kind: 'ninja' as const,
    class: 'bandit' as const,
    pos: { ...s.p },
    yaw: s.yaw,
    groupId: ROAD.groupId,
    ambush: { at: { ...ROAD.trigger }, radius: ROAD.radius },
  })) as EnemySpawn[];
}

export function roadLevel(): Level {
  return {
    name: 'the bamboo road (bench)',
    bounds: box3(-60, -30, -60, 60, 60, 60),
    terrain: terrainFromFn(-60, -60, 1, 121, 121, () => 0),
    solids: [],
    zones: roadThickets(),
    rivers: [],
    decor: [],
    spawns: { player: { ...ROAD.start }, playerYaw: 0, enemies: [] },
    forts: [],
    checkpoints: [],
    backdrop: { paper: '#f2eee4', ink: '#151515', wash: '#5d7b9b', accent: '#f08a4b', sunDir: { x: 0.4, y: 0.8, z: 0.3 }, fog: 0.006, seed: 51 },
  };
}
