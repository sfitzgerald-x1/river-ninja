// THE BROKEN CRAGS BY THE WATCH AND THE WATERFALL (journey only): dark rock at 94 to 104 m on both sides of the waterfall's cleft, over the basin where the
// Watch tower stands (108, 514). Two parts, because the ground they stand on is finished at two different times:
//  - THE EAST (x 88 to 128, z 530 to 540), `applyWatchCrags`: a LATE edit (`deferLateTerrain`), so nothing outside its own cells changes;
//  - THE WEST (x 66 to 74, z 478 to 540), `raiseWatchWestCrags`: on the ridge outside the Hollow Ronin's fort. `closeRoninLedge` SETS x 66 to 76, z 470 to 536
//    to 65 - 78 m after every late edit: raised with the east it would be cut down again. So it runs right after that step, in `buildJourney`.
// WHAT STAYS: z 542 and north (the bamboo valley); the cleft x 78 to 84; the basin's floor and the tower's, z 528 and south of it in the east; the Ronin's yard, x 64
// and west. The river is 10 m wide here and the fall's sheet covers x 75 to 85: so x 76 and x 86 stay as well.
// THE ROCK is blocks (`west`, `east`: the nearest one gives a vertex its height), each with a dip and `rough` on it: steps between them, no level line.
// NO BLADES (`terrainRibs`): both ends are cut across their corners, and `noBlades` lowers what would still stand out like a knife.
// EAST OF x 120 IT STAYS UNDER 95: `applyForestGround` later raises these rows to the highest ground it finds at x 120 to 136; anything higher there would
// lift every notch of the row to one level line. For the same reason nothing west of it is lower than `east.low`.
import type { Level, TerrainData } from '../core/contract';
import { clamp, smoothstep } from '../core/math';
import { Heightfield } from '../core/terrain';
import type { LevelBuilder } from './builder';

export const WATCH_CRAGS_ON = { on: true };
type Block = readonly [x: number, z: number, y: number];
export const WATCH_CRAGS = {
  west: {
    x0: 66, x1: 74, z0: 484, z1: 540,
    /** the south end, on the inner columns: down into the old ridge between these two rows */
    taper: { z0: 476, z1: 482 },
    low: 94.4,
    blocks: [[72, 486, 97.4], [68, 491, 102.6], [73, 496, 99.4], [68, 502, 96.2], [72, 508, 101.6], [67, 514, 102.8], [73, 519, 97.2], [67, 524, 99.4], [72, 529, 102.4], [68, 534, 96.4], [72, 539, 99.8]] as readonly Block[],
    pines: 5,
  },
  east: {
    x0: 88, x1: 126, z0: 530, z1: 540,
    low: 95.1,
    blocks: [[89, 537, 97.6], [94, 532, 102.4], [95, 539, 99.2], [100, 535, 96.8], [105, 531, 101.2], [106, 538, 102.8], [111, 534, 97.6], [115, 530, 102.2], [116, 538, 99.4]] as readonly Block[],
    /** from here on the quiet shoulder that runs into the hillside */
    shoulder: { x0: 120, y: 94.5, rough: 0.2 },
    /** the front row stands back here [from x, to x], but only where the ground at its foot is under `foot`: over it that would be a ledge */
    recesses: [[98, 102], [110, 112]] as readonly (readonly [number, number])[],
    foot: 55,
    pines: 10,
  },
  high: 104,
  dip: { x: -0.22, z: 0.16 },
  rough: 1.5,
  /** a fir's foot stands at least this high, and this far from the next one */
  pine: { y: 95, apart: 4, tag: 'watch-crag' },
};
/** Its rock, declared to the ground's validators (`ReliefInfo.declared`): steeper than 70 degrees on purpose. It covers both parts. */
export const WATCH_CRAGS_FACES = { kind: 'cliff' as const, name: 'the crags by the Watch and the waterfall', rect: { x0: 62, x1: 130, z0: 474, z1: 542 } };

/** -1 … 1, uneven from vertex to vertex, the same on every seed */
const rough = (x: number, z: number) => Math.sin(x * 1.9 + z * 0.7) * Math.sin(z * 1.3 - x * 0.5 + 0.8);
function crag(blocks: readonly Block[], low: number, x: number, z: number): number {
  const [bx, bz, y] = blocks.reduce((a, b) => (Math.hypot(x - b[0], z - b[1]) < Math.hypot(x - a[0], z - a[1]) ? b : a));
  const { dip, high } = WATCH_CRAGS;
  return clamp(y + dip.x * (x - bx) + dip.z * (z - bz) + WATCH_CRAGS.rough * rough(x, z), low, high);
}

/** a vertex to raise: how high, and how much of the way there (1: all of it) */
type Target = { x: number; z: number; y: number; part: number };
function eastTargets(height: (x: number, z: number) => number, cs: number): Target[] {
  const { x0, x1, z0, z1, low, blocks, shoulder: S, recesses, foot } = WATCH_CRAGS.east;
  // (a recess whole or not at all: half of one would leave single vertices standing)
  const open = recesses.filter(([a, b]) => {
    for (let x = a; x <= b; x += cs) if (height(x, z0) >= foot || height(x, z0 - cs) >= foot) return false;
    return true;
  });
  const out: Target[] = [];
  for (let z = z0; z <= z1; z += cs)
    for (let x = x0; x <= x1; x += cs) {
      // (the corners, cut across)
      if (x === x0 && (z < z0 + 2 * cs || z === z1)) continue;
      if (z === z0 && (x < x0 + 2 * cs || x === x1 || open.some(([a, b]) => x >= a && x <= b))) continue;
      if (x >= 120 && z >= 540) continue;
      out.push({ x, z, y: x >= S.x0 ? S.y + S.rough * rough(x, z) : crag(blocks, low, x, z), part: 1 });
    }
  return out;
}
function westTargets(cs: number): Target[] {
  const { x0, x1, z0, z1, taper, low, blocks } = WATCH_CRAGS.west;
  const out: Target[] = [];
  for (let z = taper.z0; z <= z1; z += cs)
    for (let x = x0; x <= x1; x += cs) {
      if ((z < z0 || z === z1) && (x === x0 || x === x1)) continue;
      out.push({ x, z, y: crag(blocks, low, x, z), part: smoothstep(taper.z0, taper.z1, z) });
    }
  return out;
}

const TAN60 = Math.sqrt(3);
/** Lowers every raised vertex both of whose neighbours along a line fall away steeper than 60 degrees (`terrainRibs`), never under the old ground. */
function noBlades(t: TerrainData, before: ArrayLike<number>, raised: readonly number[]): void {
  const H = t.heights, C = t.cols, lim = TAN60 * t.cellSize;
  const lines = [[1, 1], [C, 1], [C + 1, Math.SQRT2], [C - 1, Math.SQRT2]] as const;
  for (let round = 0, moved = true; moved && round < 100; round++) {
    moved = false;
    for (const i of raised) {
      const y = Math.max(before[i], Math.min(...lines.map(([s, w]) => Math.max(H[i - s], H[i + s]) + lim * w - 0.01)));
      if (y < H[i] - 1e-9) (H[i] = y), (moved = true);
    }
  }
}

type Ground = Pick<LevelBuilder, 'terrain' | 'solids' | 'decor' | 'zones'>;
/** What `clearEditedCells` (relief.ts) does: passed in, so this file reads nothing of the relief's. */
type ClearEdited = (b: Ground, changed: Uint8Array, before: ArrayLike<number>, withTrees: boolean) => { decor: number; solids: { id: number; tag: string }[]; structures: number[] };
type Part = { points: number[]; low: number; high: number; pines: number[]; cleared: ReturnType<ClearEdited> };
/** The last build's edit, each part with the vertices it raised, their lowest and highest, its firs' ids and what it cleared (for the tests). */
export const WATCH_CRAGS_LAST: { east: Part | null; west: Part | null } = { east: null, west: null };

/** where the firs stand: the evenest places first */
function firs(t: TerrainData, points: readonly number[], most: number): { x: number; y: number; z: number }[] {
  const { y: least, apart } = WATCH_CRAGS.pine, H = t.heights, C = t.cols, hf = new Heightfield(t);
  const uneven = (i: number) => Math.max(...[1, -1, C, -C].map((s) => Math.abs(H[i + s] - H[i])));
  const out: { x: number; y: number; z: number }[] = [];
  for (const { i } of points.map((i) => ({ i, u: uneven(i) })).sort((a, b) => a.u - b.u || a.i - b.i)) {
    if (out.length >= most) break;
    const cx = t.originX + (i % C) * t.cellSize, cz = t.originZ + Math.floor(i / C) * t.cellSize;
    if (cx >= WATCH_CRAGS.east.shoulder.x0) continue;
    const x = cx + 0.4 * rough(cz, cx), z = cz + 0.4 * rough(cx + 3, cz);
    // (its foot in the rock on the low side too; skip notches where rock within 2 m rises > 2.5 m over the foot and clips the crown)
    const y = Math.min(...[-0.3, 0, 0.3].flatMap((a) => [-0.3, 0, 0.3].map((b) => hf.height(x + a, z + b)))) - 0.1;
    const high = Math.max(...[-2, 0, 2].flatMap((a) => [-2, 0, 2].map((b) => hf.height(x + a, z + b))));
    if (y >= least && high - y <= 2.5 && out.every((q) => Math.hypot(q.x - x, q.z - z) >= apart)) out.push({ x, y, z });
  }
  return out;
}

function raise(g: Ground, targets: readonly Target[], clear: ClearEdited): Omit<Part, 'pines'> {
  const t = g.terrain, H = t.heights, before = Float64Array.from(H), changed = new Uint8Array(H.length);
  const all: number[] = [];
  for (const { x, z, y, part } of targets) {
    const i = Math.round((z - t.originZ) / t.cellSize) * t.cols + Math.round((x - t.originX) / t.cellSize);
    if (part <= 0 || y <= H[i]) continue;
    H[i] += part * (y - H[i]);
    all.push(i);
  }
  noBlades(t, before, all);
  const points = all.filter((i) => H[i] - before[i] > 0.01);
  for (const i of all) if (H[i] - before[i] <= 0.01) H[i] = before[i];
  for (const i of points) {
    changed[i] = 1;
    if (t.paint) t.paint[i] = 2;
  }
  const ys = points.map((i) => H[i]);
  return { points, low: Math.min(...ys), high: Math.max(...ys), cleared: clear(g, changed, before, true) };
}
/** numbers no plant has: with them no other plant changes its own */
function unusedIds(g: Ground): () => number {
  const used = new Set(g.decor.map((d) => d.id));
  let id = 0;
  return () => {
    do id++;
    while (used.has(id));
    return id;
  };
}
const look = (x: number, z: number) => ({ yaw: Math.PI * rough(x + 1, z), scale: 1 + 0.25 * rough(z, x + 2), seed: 1 + Math.floor(1e6 * (0.5 + 0.5 * rough(x, z + 5))) });

/** THE EAST, with the late edits. Returns the vertices raised. */
export function applyWatchCrags(b: LevelBuilder, journey: boolean, clear: ClearEdited): number {
  Object.assign(WATCH_CRAGS_LAST, { east: null, west: null });
  if (!WATCH_CRAGS_ON.on || !journey) return 0;
  const hf = new Heightfield(b.terrain);
  const part = raise(b, eastTargets((x, z) => hf.height(x, z), b.terrain.cellSize), clear);
  const next = unusedIds(b);
  const pines = firs(b.terrain, part.points, WATCH_CRAGS.east.pines).map(({ x, y, z }) => {
    const d = b.decorAt('pine', x, z, { y, tag: WATCH_CRAGS.pine.tag, ...look(x, z) });
    return (d.id = next());
  });
  WATCH_CRAGS_LAST.east = { ...part, pines };
  return part.points.length;
}

/** THE WEST, right after `closeRoninLedge`. The ridge's slide-off stones stay, deep inside the rock. Returns the vertices raised. */
export function raiseWatchWestCrags(level: Level, clear: ClearEdited): number {
  if (!WATCH_CRAGS_ON.on) return 0;
  const part = raise(level, westTargets(level.terrain.cellSize), clear);
  const next = unusedIds(level);
  const pines = firs(level.terrain, part.points, WATCH_CRAGS.west.pines).map(({ x, y, z }) => {
    const id = next();
    level.decor.push({ leg: 3, id, kind: 'pine', pos: { x, y, z }, tag: WATCH_CRAGS.pine.tag, ...look(x, z) });
    return id;
  });
  WATCH_CRAGS_LAST.west = { ...part, pines };
  return part.points.length;
}
