// THE TEMPLE GARDEN's BUILDING BLOCKS: the arched bridge, the cover rocks, the stones at the water, the lanterns and the trees of four
// seasons as solids; the trees again, the bamboo and the paths as places, for the drawing. Every place comes from `gardenPlan.ts` and is read when the garden is built, never
// while the modules load: a thing moves by its own line there. What a thing looks like hangs on its number in its list, not on its place, so moving one
// changes nothing else.
//
// Part of `buildTempleCourt`; the two files import each other, so nothing of templeCourt.ts may be read here while the module loads.
import type { Decor, Level, Solid } from '../../../core/contract';
import { box3, Rng } from '../../../core/math';
import { DECOR_SIZE } from '../../metrics';
import { trunkBaseRadius } from '../../trunks';
import { GARDEN_PLAN, type P2, type Rect } from './gardenPlan';
import { MAINS, mid, moveDecor, r3, removeSolids, type Site } from './templeCourt';

/** (the order the drawing gets them in, and the groves are counted in) */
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
  /** (he steps over 0.4 m) */
  stone: { long: 1.1, deep: 0.8, high: 0.35 },
  /** a tree's scale and seed hang on its number in its season's list. `tag`: the season's name follows it */
  tree: {
    tag: 'garden-tree-', seedStep: 101,
    summer: { scales: [1.2, 1, 1.1], seed: 3001 },
    autumn: { scales: [1.1, 1.25, 1], seed: 5001 },
    spring: { scales: [1.2, 1, 1.3, 1.1], seed: 11 },
    winter: { scales: [1.1, 1.25, 1], seed: 7001 },
  },
  bamboo: { clumps: 72, canes: [2, 3] as [number, number], /** m between a clump's middle and its canes */ spread: 0.4, /** and between its middle and the grove's edge; in a grove too narrow for either they stand in a row along it */ edge: 0.5, seed: 0x6a2d },
} as const;

/** The drawn records that stand in a solid of the garden's (a lantern in its column): `buildTempleCourt` takes out what is drawn inside
 *  its pieces, and has to leave these. */
export const GARDEN_DECOR_OF = new WeakMap<Level, Set<number>>();

const of = <T>(list: readonly T[], i: number): T => list[i % list.length];

// ---------------------------------------------------------------------------------------------- the bridge
/** One slab per plank, so he walks through under it over the ice; only the ends, over the shore, go down into the bank. */
function bridge(S: Site): void {
  const { b } = S, B = GARDEN_PLAN.bridge, K = GARDEN_PARTS.bridge, floor = GARDEN_PLAN.floor, arch = B.crown - K.lip;
  // (a parabola is steepest at its ends: `half` planks on each side of the middle one keep the first rise within the riser)
  let half = 1;
  while ((arch * (2 * half - 1)) / half ** 2 > K.riser) half++;
  const n = 2 * half + 1, long = (B.z1 - B.z0) / n;
  for (let i = 0; i < n; i++) {
    const z0 = r3(B.z0 + long * i), z1 = i === n - 1 ? B.z1 : r3(B.z0 + long * (i + 1));
    const top = r3(floor + K.lip + arch * (1 - ((i - half) / half) ** 2)), under = r3(top - K.thick), rail = r3(top + K.rail.high);
    b.solid(box3(B.x0, under > floor ? under : r3(b.low(B.x0, z0, B.x1, z1) - 0.6), z0, B.x1, top, z1), 'wood', 'garden-bridge');
    b.solid(box3(B.x0, top, z0, r3(B.x0 + K.rail.wide), rail, z1), 'wood', 'garden-bridge-rail', { slideTop: true });
    b.solid(box3(r3(B.x1 - K.rail.wide), top, z0, B.x1, rail, z1), 'wood', 'garden-bridge-rail', { slideTop: true });
  }
}

// ---------------------------------------------------------------------------------------------- the rocks and the stones
/** a box round (x, z), `long` along x, or along z when `turned`; `du` and `dv`: its middle off that place, along and across. `high` over the LOWEST ground
 *  under it: on a bank the side toward the water is the one he has to step up */
function boulder(S: Site, [x, z]: P2, turned: boolean, du: number, dv: number, long: number, deep: number, high: number, tag: string): Solid {
  const [cx, cz, hx, hz] = turned ? [x + dv, z + du, deep / 2, long / 2] : [x + du, z + dv, long / 2, deep / 2];
  const x0 = r3(cx - hx), x1 = r3(cx + hx), z0 = r3(cz - hz), z1 = r3(cz + hz);
  const low = S.b.low(x0, z0, x1, z1);
  return S.b.solid(box3(x0, r3(low - 0.6), z0, x1, r3(low + high), z1), 'rock', tag);
}

function rocks(S: Site): void {
  const R = GARDEN_PARTS.rock, tag = 'garden-rock';
  GARDEN_PLAN.rocks.forEach((at, i) => {
    const turned = i % 3 === 1;
    boulder(S, at, turned, 0, of(R.off, i), R.long, R.body, R.high, tag).slideTop = true;
    boulder(S, at, turned, of(R.arm, i), 0, R.across, R.deep, R.high, tag).slideTop = true;
  });
}

function stones(S: Site): void {
  const K = GARDEN_PARTS.stone;
  GARDEN_PLAN.stones.forEach((at, i) => boulder(S, at, i % 2 === 1, 0, 0, K.long, K.deep, K.high, 'garden-stone'));
}

// ---------------------------------------------------------------------------------------------- the lanterns and the trees
/** The game's stone lantern as the tea house has it (leg3.ts): a round column of the drawn size. The first is main's own record, moved. */
function lanterns(S: Site, drawn: Set<number>): void {
  const { b, level } = S, M = MAINS.lantern, size = DECOR_SIZE.stoneLantern, r = size.w / 2;
  GARDEN_PLAN.lanterns.forEach(([x, z], i) => {
    const y = r3(b.ph.terrainHeight(x, z));
    b.solid(box3(r3(x - r), r3(y - 0.6), r3(z - r), r3(x + r), r3(y + size.h), r3(z + r)), 'stone', 'garden-lantern', { shape: 'cylinder', slideTop: true });
    if (i === 0) moveDecor(S, 'lantern', { x, y, z });
    else b.addDecor({ ...M, leg: 4, pos: { x, y, z }, seed: M.seed + i, tag: 'garden-lantern' });
    keep(level, drawn, M.kind, x, z);
  });
  // (main's others go: every lantern of the garden is in the plan)
  const G = GARDEN_PLAN.bounds;
  b.removeDecor((d) => d.kind === M.kind && d.tag === M.tag && !drawn.has(d.id) && d.pos.x > G.x0 && d.pos.x < G.x1 && d.pos.z > G.z0 && d.pos.z < G.z1);
}

/** remembers the record that stands at a place */
function keep(level: Level, drawn: Set<number>, kind: Decor['kind'], x: number, z: number): void {
  for (const d of level.decor) if (d.kind === kind && Math.hypot(d.pos.x - x, d.pos.z - z) < 0.01) drawn.add(d.id);
}

export interface GardenTree { season: Season; x: number; z: number; scale: number; seed: number }

/** THE TREES for the drawing, season by season in the plan's order. */
export function gardenTrees(): GardenTree[] {
  const T = GARDEN_PARTS.tree;
  return SEASONS.flatMap((season) => {
    const K: { scales: readonly number[]; seed: number } = T[season];
    return GARDEN_PLAN.trees[season].map(([x, z], i) => ({ season, x, z, scale: of(K.scales, i), seed: K.seed + T.seedStep * i }));
  });
}

/** Solid is only the lowest `trunk` m, a round column as thick as the trunk is drawn, and its top sheds him. NO DRAWN RECORD: the drawing sets the whole tree
 *  on each of these solids, and a record would give it a second one. */
function trees({ b }: Site): void {
  for (const { season, x, z, scale, seed } of gardenTrees()) {
    // (the radius hangs on scale and seed alone; the kind only tells a tree from bamboo)
    const r = trunkBaseRadius('blossom', scale, seed)!, y = r3(b.ph.terrainHeight(x, z));
    b.solid(box3(r3(x - r), r3(y - 0.6), r3(z - r), r3(x + r), r3(y + GARDEN_PLAN.trunk), r3(z + r)), 'wood', GARDEN_PARTS.tree.tag + season, { shape: 'cylinder', slideTop: true, cameraTag: 'fades' }); // (the camera looks past it, as past every slim trunk)
  }
}

// ---------------------------------------------------------------------------------------------- the build
const OLD_PLANTS: ReadonlySet<Decor['kind']> = new Set<Decor['kind']>(['grass', 'reeds', 'bamboo']);
/** What grew or lay there before goes first, all of it. */
function clearGround(S: Site): void {
  const { b } = S, P = GARDEN_PLAN, R = GARDEN_PARTS.rock.long / 2, M = MAINS.cherry;
  // (main's snow cherry with its column: the garden's trees are all its own)
  const its = (x: number, z: number) => Math.hypot(x - M.pos.x, z - M.pos.z) < 0.05;
  removeSolids(S, (s) => s.tag === 'trunk' && its(mid(s.box).x, mid(s.box).z));
  b.removeDecor((d) => d.kind === M.kind && d.tag === M.tag && its(d.pos.x, d.pos.z));
  // (every plant of the old ward's, wherever it stands: snowy grass and canes on summer's moss are none of the garden's. A cane's solid goes with it)
  const inside = (x: number, z: number) => x > P.bounds.x0 && x < P.bounds.x1 && z > P.bounds.z0 && z < P.bounds.z1;
  const old = S.level.decor.filter((d) => OLD_PLANTS.has(d.kind) && inside(d.pos.x, d.pos.z));
  removeSolids(S, (s) => !b.added.includes(s) && old.some((d) => d.kind === 'bamboo' && Math.hypot(mid(s.box).x - d.pos.x, mid(s.box).z - d.pos.z) < 0.05));
  b.removeDecor((d) => old.includes(d));
  b.clearAround(P.bridge.x0, P.bridge.z0, P.bridge.x1, P.bridge.z1, 1.5, 1.5);
  for (const [x, z] of P.rocks) b.clearAround(x - R, z - R, x + R, z + R, 1.5, 1.5);
  for (const [x, z] of [...P.stones, ...P.lanterns, ...gardenTrees().map((t): P2 => [t.x, t.z])]) b.clearAround(x - 0.5, z - 0.5, x + 0.5, z + 0.5, 1.5, 1.5);
}

export function gardenParts(S: Site): void {
  const drawn = new Set<number>();
  GARDEN_DECOR_OF.set(S.level, drawn);
  clearGround(S);
  bridge(S);
  rocks(S);
  stones(S);
  lanterns(S, drawn);
  trees(S);
}

// ---------------------------------------------------------------------------------------------- drawn only
export interface GardenCane { season: Season; x: number; z: number; /** the canes of one clump share it */ clump: number }

/** THE BAMBOO: every grove gets clumps by its area, one to each even stretch of its longer side, so there is neither a bare patch nor a knot. Each grove
 *  scatters by itself: one that moves takes its canes along and leaves the others alone. */
export function gardenBamboo(): GardenCane[] {
  const B = GARDEN_PARTS.bamboo, G = SEASONS.flatMap((season) => GARDEN_PLAN.bamboo[season].map((g: Rect) => ({ season, ...g }))), area = G.map((g) => (g.x1 - g.x0) * (g.z1 - g.z0)), all = area.reduce((a, b) => a + b, 0);
  const share = area.map((a) => (B.clumps * a) / all), n = share.map(Math.floor);
  // (what the rounding leaves over goes to the groves that lost most by it)
  const left = B.clumps - n.reduce((a, b) => a + b, 0);
  share.map((s, i) => [s - n[i], i]).sort((p, q) => q[0] - p[0] || p[1] - q[1]).slice(0, left).forEach(([, i]) => n[i]++);
  const out: GardenCane[] = [];
  let clump = 0;
  G.forEach((g, i) => {
    const rng = new Rng(B.seed + i), alongX = g.x1 - g.x0 > g.z1 - g.z0, start = rng.next();
    const [l0, l1, w0, w1] = alongX ? [g.x0, g.x1, g.z0, g.z1] : [g.z0, g.z1, g.x0, g.x1], half = (w1 - w0) / 2;
    const edge = Math.min(B.edge, half), across = Math.min(B.spread, half), [a0, a1, c0, c1] = [l0 + B.edge, l1 - B.edge, w0 + edge, w1 - edge];
    for (let k = 0; k < n[i]; k++, clump++) {
      // (across it by the golden section: two neighbours never stand in one line)
      const a = a0 + ((a1 - a0) * (k + rng.range(0.25, 0.75))) / n[i], c = c0 + (c1 - c0) * ((start + k * 0.618034) % 1);
      const canes = rng.int(...B.canes), turn = rng.range(0, 2 * Math.PI);
      for (let q = 0; q < canes; q++) {
        const t = turn + (q * 2 * Math.PI) / canes, u = a + B.spread * Math.cos(t), v = c + across * Math.sin(t);
        out.push({ season: g.season, x: r3(alongX ? u : v), z: r3(alongX ? v : u), clump });
      }
    }
  });
  return out;
}

export interface GardenPath { points: P2[]; width: number; main: boolean }

/** THE PATHS' MIDDLE LINES: a smooth curve through every point of the plan, a point about every half metre. Over the bridge it runs dead straight and meets
 *  both ends square: a curve that swung there would leave the planks. */
export function gardenPaths(): GardenPath[] {
  return [GARDEN_PLAN.path, ...GARDEN_PLAN.sidePaths].map((line, i) => ({ points: curve(line), width: i ? GARDEN_PLAN.sidePathWide : GARDEN_PLAN.pathWide, main: i === 0 }));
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
