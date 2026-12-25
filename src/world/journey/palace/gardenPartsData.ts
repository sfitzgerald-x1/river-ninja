// Data-only exports shared by world drawing and palace layout builders,
// so render/world never pulls templeCourt/stretch into the startup bundle (guarded by levelImports.test.ts).
import { Rng } from '../../../core/math';
import { GARDEN_PLAN, type P2 } from './gardenPlan';

const r3 = (v: number) => Math.round(v * 1000) / 1000;

const SEASONS = ['summer', 'autumn', 'spring', 'winter'] as const;
export type Season = (typeof SEASONS)[number];

/** What the plan leaves to the building. */
export const GARDEN_PARTS = {
  bridge: {
    /** no plank stands higher over the one before it: he sprints over the arch and keeps the ground */
    riser: 0.21,
    /** the end planks lie this much over the floor, so that ground and wood are not drawn in one plane */
    lip: 0.02,
    /** more than a riser, so that no daylight shows between two planks */
    thick: 0.3,
    rail: { wide: 0.2, high: 0.7 },
  },
  /** Two boxes across each other, level on top: neither is wider than a slide-off top may be, and together they hide him from every side. `arm`: how far the
   *  short one stands off the middle along the rock, `off`: the long one across it */
  rock: { long: 3, deep: 2, high: 2.3, body: 1.3, across: 1.4, arm: [-0.5, 0.3, 0.5, -0.2, 0.1], off: [0.15, -0.2, 0, 0.2] },
  /** (low enough that he runs over it without a hitch: he steps over 0.4 m) */
  stone: { long: 1.1, deep: 0.8, high: 0.2 },
  /** Read by `gardenLayouts.ts`, which sets the trees. A tree's scale and seed hang on its number in its season's list. `tag`: the season's name follows it */
  tree: {
    tag: 'garden-tree-', seedStep: 101,
    summer: { scales: [1.2, 1, 1.1], seed: 3001 },
    autumn: { scales: [1.1, 1.25, 1], seed: 5001 },
    spring: { scales: [1.2, 1, 1.3, 1.1], seed: 11 },
    winter: { scales: [1.1, 1.25, 1], seed: 7001 },
  },
  bamboo: { /** m between a place's middle and its canes */ spread: 0.4, seed: 0x6a2d },
} as const;

/** The drawn records that stand in a solid of the garden's (a lantern in its column): `buildTempleCourt` takes out what is drawn inside
 *  its pieces, and has to leave these. */

export interface GardenCane { season: Season; x: number; z: number; /** the canes of one clump share it */ clump: number }

/** THE BAMBOO, thin over summer: every place of the plan with its one, two or three canes, a little apart; the same every time. No solid, only drawn */
export function gardenBamboo(): GardenCane[] {
  const B = GARDEN_PARTS.bamboo;
  return GARDEN_PLAN.thinBamboo.flatMap(([x, z, n], clump) => {
    const turn = new Rng(B.seed + clump).range(0, 2 * Math.PI);
    return Array.from({ length: n }, (_, q): GardenCane => {
      const t = turn + (q * 2 * Math.PI) / n, out = n > 1 ? B.spread : 0;
      return { season: 'summer', x: r3(x + out * Math.cos(t)), z: r3(z + out * Math.sin(t)), clump };
    });
  });
}

export interface GardenPath { points: P2[]; width: number; main: boolean; /** stepping stones in moss: no paving is drawn between them */ stepping: boolean }

/** THE PATHS' MIDDLE LINES: a smooth curve through every point of the plan, a point about every half metre. Over the bridge it runs dead straight and meets
 *  both ends square: a curve that swung there would leave the planks. */
export function gardenPaths(): GardenPath[] {
  const { path, sidePaths, pathWide, sidePathWide, steppingPaths } = GARDEN_PLAN;
  // (the main path is none of the side paths: the plan counts those from 0)
  return [path, ...sidePaths].map((line, i) => ({ points: curve(line), width: i ? sidePathWide : pathWide, main: i === 0, stepping: i > 0 && steppingPaths.includes(i - 1) }));
}

function curve(p: readonly P2[]): P2[] {
  const B = GARDEN_PLAN.bridge, last = p.length - 1;
  const onBridge = ([x, z]: P2) => x >= B.x0 && x <= B.x1 && z >= B.z0 && z <= B.z1;
  const long = p.slice(1).map((q, i) => Math.hypot(q[0] - p[i][0], q[1] - p[i][1]));
  const way = long.map((l, i): P2 => [(p[i + 1][0] - p[i][0]) / l, (p[i + 1][1] - p[i][1]) / l]);
  const over = long.map((_, i) => onBridge(p[i]) && onBridge(p[i + 1]));
  // the direction in each point: the bridge's own, or between the two pieces' that meet there, the shorter one counting more
  const dir = p.map((_, i): P2 => {
    if (i === 0 || over[i]) return way[Math.min(i, last - 1)];
    if (i === last || over[i - 1]) return way[i - 1];
    const x = way[i - 1][0] * long[i] + way[i][0] * long[i - 1], z = way[i - 1][1] * long[i] + way[i][1] * long[i - 1], l = Math.hypot(x, z);
    return l > 1e-6 ? [x / l, z / l] : way[i];
  });
  const out: P2[] = [];
  for (let i = 0; i < last; i++) {
    const n = Math.max(1, Math.ceil(long[i] / 0.5));
    for (let k = 0; k < n; k++) {
      // (Hermite's cubic)
      const t = k / n, h1 = (t - 1) ** 2 * t, h2 = t * t * (3 - 2 * t), h3 = t * t * (t - 1);
      const at = (c: 0 | 1) => r3((1 - h2) * p[i][c] + h2 * p[i + 1][c] + long[i] * (h1 * dir[i][c] + h3 * dir[i + 1][c]));
      out.push([at(0), at(1)]);
    }
  }
  return [...out, p[last]];
}
