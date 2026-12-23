// THE FIRST 60 m ARCHER POST (post G, snowy valley floor west of the snow road; Captain 116140c2):
// One archer (#2260) on the open snow terrace at (-40, 622), with a two-blade outpost (#2261, #2262)
// 46–48 m ahead on the snow road at (-4, 593) and (0, 596), all in group 274.
//
// After #520's terrain lift the old (-60, 77.8, 580) spot is behind a 67° wall (0 m road view);
// (-40, 66.5, 622) is on the reachable valley floor (0.6° slope), sees 62 m within 40 m + 94 m to 60 m
// (64 m open outside checkpoint rings, 0 blocked arcs, 0 shrines or other groups within 74 m), and
// gives the archer `watch` points on the road so she keeps to her post once alerted.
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
    at: [-40, 622] as P2,
    watch: [[-4, 593], [4, 600]] as readonly P2[],
  },
  outpost: [
    { id: 2261, at: [-4, 593] as P2, faces: [-17, 587] as P2 },
    { id: 2262, at: [0, 596] as P2, faces: [-17, 587] as P2 },
  ],
  /** Starting place on the snow road just before the outpost's sight, facing the road and post G. */
  start: { x: -18, z: 578, yaw: 112 },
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
    leg: 4,
    watch: SNOW_POST.archer.watch.map(([x, z]) => ({ x, y: h(x, z) + 1.2, z })),
  };
  const blades: EnemySpawn[] = SNOW_POST.outpost.map(({ id, at: [x, z], faces: [fx, fz] }) => ({
    id,
    kind: 'ninja',
    class: 'blade',
    pos: feet(h, x, z),
    yaw: yawOf({ x: fx - x, y: 0, z: fz - z }),
    groupId: SNOW_POST.group,
    leg: 4,
  }));
  level.spawns.enemies.push(archer, ...blades);
};
