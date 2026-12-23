// THE FIRST 60 m ARCHER POST (meadow C, north of the hamlet north road; Captain 4e22acf8 & Lead 5d9c0d02):
// One archer (#2260) on the reachable meadow at (2.5, 23.9, 160), with a two-blade outpost (#2261, #2262)
// 40–43 m ahead on the north road at (30, 130) and (31.5, 128.5), all in group 274.
//
// In the snowy valley, Hunt 1 (L.hunts[0], x -65.5..116, z 562..658) covers 100% of the snow road and
// leaves 0 spots outside hunt grounds with >= 20 m open beyond 40 m. Meadow C is outside all hunt zones,
// reachable on foot (104/104 standing places), has clear LOS + 60 m ballistic arcs to the outpost outside
// any other group's ground, and gives the archer `watch` points on the road so she keeps to her post.
import type { EnemySpawn } from '../../core/contract';
import { yawOf } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import type { PostStretchJob } from '../ascent/journey';
import { feet } from './leg2';

type P2 = readonly [number, number];

export const SNOW_POST_ON = { on: true };

export const SNOW_POST = {
  group: 274,
  archer: {
    id: 2260,
    at: [2.5, 160] as P2,
    watch: [[30, 130], [22, 136]] as readonly P2[],
  },
  outpost: [
    { id: 2261, at: [30, 130] as P2, faces: [34, 124] as P2 },
    { id: 2262, at: [31.5, 128.5] as P2, faces: [34, 124] as P2 },
  ],
  /** Starting place on the north road just before the outpost, facing the pair and meadow C. */
  start: { x: 34, z: 124, yaw: -40 },
} as const;

export const snowPostAfterStretch: PostStretchJob = (level) => {
  if (!SNOW_POST_ON.on) return;
  const hf = new Heightfield(level.terrain);
  const h = (x: number, z: number) => hf.height(x, z);
  const [ax, az] = SNOW_POST.archer.at;
  const [wx, wz] = SNOW_POST.archer.watch[0];
  const archer: EnemySpawn = {
    id: SNOW_POST.archer.id,
    kind: 'ninja',
    class: 'archer',
    pos: feet(h, ax, az),
    yaw: yawOf({ x: wx - ax, y: 0, z: wz - az }),
    groupId: SNOW_POST.group,
    leg: 2,
    watch: SNOW_POST.archer.watch.map(([x, z]) => ({ x, y: h(x, z) + 1.2, z })),
  };
  const blades: EnemySpawn[] = SNOW_POST.outpost.map(({ id, at: [x, z], faces: [fx, fz] }) => ({
    id,
    kind: 'ninja',
    class: 'blade',
    pos: feet(h, x, z),
    yaw: yawOf({ x: fx - x, y: 0, z: fz - z }),
    groupId: SNOW_POST.group,
    leg: 2,
  }));
  level.spawns.enemies.push(archer, ...blades);
};
