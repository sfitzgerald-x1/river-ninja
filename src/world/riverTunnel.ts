// THE BROOK COMES OUT OF THE VALLEY SIDE (the user, of a brook that simply began in the grass of the summer wood with a round end: "have it go
// into a tunnel in the valleyside"). The brook's first point moves 19 m up, through the wood to the foot of the valley side and on into a
// short cave under a natural arch. The water runs OUT of it, as it always ran: down to the farm and over its little fall.
//  - THE BED is dug on `rows` from the old start to the cave's end, in the line the brook already has. Only lowered, never raised.
//  - THE CAVE: the ground is a heightfield, so the bed's last two columns make a slot open to the sky; `roof` closes it with rock
//    (slide-off tops, far under the hillside's own height beside them). It ends after `end` − `mouth` m against solid rock, and is as
//    wide and high as a body needs to turn round and walk out again.
//  - The hillside over it is drawn as it was, with the arch in it: `src/render/world/tunnelMouth.ts`.
// THE OTHER TWO SOURCES (the user: "do the other two the same way"), in the autumn wood and the winter forest, are the same cave in their own
// rock. All numbers of a source stand in the summer mouth's own coordinates (the rock's front in the cell x 72 … 74, the water's middle at
// z 121, the hill toward +x); `at` lays that frame on the map. So one code digs, closes and draws all three.
// The last step of `buildJourney`, after every wood is planted and every id given: what stood on the dug ground goes, nothing else moves.
import type { Level, River, Solid } from '../core/contract';
import { box3 } from '../core/math';
import { riverSample } from '../core/physics';
import { Heightfield } from '../core/terrain';
import { STRETCH_OF } from './stretchRecord';

export const RIVER_TUNNEL_ON = { on: true };
export const RIVER_TUNNEL = {
  /** where the brook began: [x, z] */
  start: [58, 121] as const,
  /** its new points upstream of that, from the cave's end down: x, z, width, the water's height over the old start's */
  points: [[77.4, 121, 3, 0.42], [72.6, 121, 3, 0.36], [68, 121.1, 3.1, 0.27], [63, 120.95, 3, 0.14]] as readonly (readonly [number, number, number, number])[],
  /** the dug columns and rows of the ground's 2 m grid, and how far under the water the bed lies */
  dug: { x0: 60, x1: 76, rows: [120, 122] as readonly number[], deep: 0.44 },
  /** the cave: its mouth's plane, its end, the middle, the ceiling over the water */
  mouth: 72.7, end: 76.2, z: 121, half: 1.75, high: 3.3,
  /** the rock over the slot, in ledges that climb with the hillside: where each one's face stands (it reaches back to the next), and its top */
  roof: [[72.4, 28.7], [72.95, 30.3], [73.7, 32.3], [74.7, 34.4], [75.8, 36.8], [76.9, 39]] as readonly (readonly [number, number])[],
  roofEnd: 77.9,
  /** the rock on both sides of the mouth: z0, z1 */
  jambs: [[118.2, 119.3], [122.7, 123.8]] as readonly (readonly [number, number])[],
  roofZ: [118.2, 123.8] as const,
  plants: [
    ['grass', 'fern', 71.3, 123.7, 1.25], ['grass', 'fern', 70.4, 118.7, 1.2], ['grass', 'fern', 71.6, 118.6, 1], ['reeds', '', 69.6, 122.9, 0.8], ['reeds', '', 66.4, 119.5, 0.75],
    ['grass', 'fern', 67.2, 123.5, 1.1], ['grass', 'fern', 63.4, 118.9, 1.15], ['reeds', '', 62.2, 122.9, 0.7], ['grass', 'fern', 60.2, 119.2, 1],
  ] as readonly (readonly ['grass' | 'reeds', string, number, number, number])[],
  /** stones lying half sunk in the water and at its edge: x, z, radius, top over the water */
  boulders: [[70.5, 119.75, 0.62, 0.5], [71.2, 122.95, 0.72, 0.62], [68.9, 122.6, 0.46, 0.34], [65.9, 119.7, 0.55, 0.42], [63.9, 122.5, 0.4, 0.28]] as readonly (readonly [number, number, number, number])[],
  id: -5200,
  tag: 'river-tunnel',
} as const;

/** where the summer mouth's coordinates lie on the map: x = `x` + `m` · (x' − 72), z = `z` + (z' − 121) */
export interface Frame { x: number; m: 1 | -1; z: number }
export interface Source {
  name: 'summer' | 'autumn' | 'winter';
  leg: number;
  at: Frame;
  /** where the brook began, on the map */
  start: readonly [number, number];
  points: readonly (readonly [number, number, number, number])[];
  /** between the start and the straight bed: a winding course, its bed and soft banks cut round the line */
  winds: boolean;
  dug: { x0: number; x1: number; rows: readonly number[]; deep: number };
  mouth: number; z: number; half: number; high: number;
  roof: readonly (readonly [number, number])[]; roofEnd: number; roofZ: readonly [number, number];
  /** the hillside runs on over the cave: `roof` is low steps, drawn as one slope of so many m a metre through the middle of each */
  grade?: number;
  /** … and its edge over the mouth has sagged: below this z by so many m, less and less up to `to` */
  slump?: { z: number; by: number; to: number };
  jambs: readonly (readonly [number, number])[];
  /** a body that lands on the ledges slides off (they stand in a cliff), or may stay (they lie in a slope he walks on anyway) */
  slides: boolean;
  plants: readonly (readonly ['grass' | 'reeds' | 'rock', string, number, number, number])[];
  boulders: readonly (readonly [number, number, number, number])[];
  id: number;
}
const same = { points: RIVER_TUNNEL.points, dug: RIVER_TUNNEL.dug, mouth: RIVER_TUNNEL.mouth, z: RIVER_TUNNEL.z, half: RIVER_TUNNEL.half, high: RIVER_TUNNEL.high, roof: RIVER_TUNNEL.roof, roofEnd: RIVER_TUNNEL.roofEnd, roofZ: RIVER_TUNNEL.roofZ, jambs: RIVER_TUNNEL.jambs, plants: RIVER_TUNNEL.plants, boulders: RIVER_TUNNEL.boulders, id: RIVER_TUNNEL.id };
export const SOURCES: readonly Source[] = [
  { ...same, name: 'summer', leg: 2, at: { x: 72, m: 1, z: 121 }, start: RIVER_TUNNEL.start, winds: false, slides: true },
  {
    // THE AUTUMN WOOD: no wall here but the valley side's slope (36°), which he walks on. The brook comes out of a cut that deepens into it.
    ...same, name: 'autumn', leg: 3, at: { x: -8, m: -1, z: 343 }, start: [6, 342.5], winds: false, slides: false,
    points: [[77.4, 121, 3, 0.4], [72.6, 121, 3, 0.35], [68, 121.05, 3.1, 0.26], [63, 120.8, 3.3, 0.13]],
    high: 3,
    roof: Array.from({ length: 14 }, (_, k) => [72.4 + 0.4 * k, 46 + 0.28 * k] as const), roofEnd: 78, grade: 0.7, slump: { z: 120.5, by: 0.45, to: 73.6 },
    plants: [['grass', 'bush', 70.6, 124.2, 0.9], ['grass', 'fern', 68.2, 118.4, 1], ['grass', 'bush', 65, 118.6, 0.85], ['grass', 'fern', 62.8, 123.6, 0.95], ['grass', 'bush', 73.2, 117.5, 1], ['grass', 'bush', 73.6, 124.7, 1.1], ['grass', 'fern', 75.2, 117.7, 1]],
    boulders: [[70.4, 119.7, 0.6, 0.5], [71.1, 122.9, 0.68, 0.58], [67.7, 122.7, 0.45, 0.34], [64.6, 119.4, 0.52, 0.4], [61.4, 122.3, 0.38, 0.26]],
    id: -5240,
  },
  {
    // THE WINTER FOREST: flat ground up to the cliff in the west. The brook winds there through the bamboo and crosses one trail, ankle deep;
    // it keeps 4 m off the trail's lantern (local 59.1, 115.1).
    ...same, name: 'winter', leg: 4, at: { x: -48, m: -1, z: 639 }, start: [-14, 625], winds: true, slides: true,
    points: [[77.4, 121, 3, 0.42], [72.6, 121, 3, 0.39], [68, 121, 3, 0.36], [64.6, 121.2, 3, 0.33], [60.6, 121.5, 3, 0.29], [57, 120, 3.1, 0.25], [54, 116.8, 3, 0.2], [50.6, 112.8, 3, 0.15], [46.4, 109.7, 3.1, 0.1], [42, 108, 3, 0.05]],
    dug: { x0: 64, x1: 76, rows: [120, 122], deep: 0.44 },
    roof: [[72.4, 70.9], [73, 73.4], [73.6, 76.2], [74.3, 79.8], [75, 85], [75.8, 90.5], [76.85, 93.5]], roofEnd: 77.9,
    plants: [['grass', 'sasa', 70.2, 124.1, 0.9], ['grass', 'sasa', 69.4, 118.2, 1], ['grass', 'sasa', 65.4, 123.9, 0.9], ['grass', 'sasa', 60, 123.9, 0.85]],
    boulders: [[70.5, 119.7, 0.62, 0.5], [71.2, 122.9, 0.7, 0.6], [68.4, 122.7, 0.46, 0.34], [65.7, 119.5, 0.54, 0.4], [62.4, 122.9, 0.42, 0.28]],
    id: -5280,
  },
];
/** THE MAP AS IT WAS BEFORE THE SOURCES, for whoever scatters plants with one running row of random numbers: scattered on the map as it is, the new
 *  water would shift every plant after it. Rivers from their old start, no cave, the slot in the rock filled from both sides. Null without sources. */
export function beforeSources(level: Level): Pick<Level, 'rivers' | 'solids' | 'terrain'> | null {
  if (!level.solids.some((s) => s.tag === RIVER_TUNNEL.tag)) return null;
  const t = level.terrain, heights = Array.from(t.heights);
  let rivers = level.rivers;
  for (const S of SOURCES) {
    const at = (r: River) => r.points.findIndex((p) => Math.hypot(p.x - S.start[0], p.y - S.start[1]) < 0.6);
    rivers = rivers.map((r) => { const k = r.flow > 0 && Math.abs(r.points[0].x - (S.at.x + S.at.m * (S.points[0][0] - 72))) < 0.1 ? at(r) : 0; return k > 0 ? { ...r, points: r.points.slice(k), widths: r.widths.slice(k), surfaceY: r.surfaceY.slice(k) } : r; });
    const h = (x: number, z: number) => Math.round((S.at.z + z - 121 - t.originZ) / t.cellSize) * t.cols + Math.round((S.at.x + S.at.m * (x - 72) - t.originX) / t.cellSize), [a, b] = S.dug.rows;
    for (let x = 72; x <= S.dug.x1; x += t.cellSize) { const lo = t.heights[h(x, a - 2)], hi = t.heights[h(x, b + 2)]; heights[h(x, a)] = lo + (hi - lo) / 3; heights[h(x, b)] = lo + (2 * (hi - lo)) / 3; }
  }
  return { rivers, solids: level.solids.filter((s) => s.tag !== RIVER_TUNNEL.tag), terrain: { ...t, heights } };
}
/** the brook of a source: the one that starts there (before the cave is opened), or null */
const brookOf = (level: Level, S: Source) => level.rivers.find((r) => Math.hypot(r.points[0].x - S.start[0], r.points[0].y - S.start[1]) < 0.6 && r.flow > 0);

/** A winding line through the points, one every 1.2 m or so: the river's own corners stay round. */
function winding(q: readonly { x: number; z: number; w: number; y: number }[]): { x: number; z: number; w: number; y: number }[] {
  const out = [q[0], q[1]];
  for (let i = 1; i + 1 < q.length; i++) {
    const [p, a, b, n] = [q[i - 1], q[i], q[i + 1], q[Math.min(q.length - 1, i + 2)]], steps = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.z - a.z) / 1.2));
    for (let k = 1; k <= steps; k++) {
      const t = k / steps, spline = (c: 'x' | 'z') => a[c] + 0.5 * t * (b[c] - p[c] + t * (2 * p[c] - 5 * a[c] + 4 * b[c] - n[c] + t * (3 * (a[c] - b[c]) + n[c] - p[c])));
      out.push(k === steps ? b : { x: spline('x'), z: spline('z'), w: a.w + (b.w - a.w) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  return out;
}

export function openRiverTunnel(level: Level): number {
  if (!RIVER_TUNNEL_ON.on) return 0;
  return SOURCES.reduce((n, S) => n + openSource(level, S), 0);
}
function openSource(level: Level, S: Source): number {
  const brook = brookOf(level, S), t = level.terrain, cs = t.cellSize;
  if (!brook) return 0;
  const X = (x: number) => S.at.x + S.at.m * (x - 72), Z = (z: number) => S.at.z + (z - 121);
  const y0 = brook.surfaceY[0], old = Float64Array.from(t.heights);
  const local = { x: 72 + S.at.m * (brook.points[0].x - S.at.x), z: brook.points[0].y - S.at.z + 121, w: brook.widths[0], y: y0 };
  const knots = [...S.points.map(([x, z, w, up]) => ({ x, z, w, y: y0 + up })), local], line = S.winds ? winding(knots) : knots;
  const water = (x: number) => { const i = Math.max(1, line.findIndex((q) => q.x <= x)), a = line[i - 1], b = line[i]; return b.y + (a.y - b.y) * Math.max(0, Math.min(1, (x - b.x) / (a.x - b.x))); };
  const post = (x: number, z: number) => Math.round((Z(z) - t.originZ) / cs) * t.cols + Math.round((X(x) - t.originX) / cs);
  for (const z of S.dug.rows) for (let x = S.dug.x0; x <= S.dug.x1; x += cs) {
    const i = post(x, z);
    t.heights[i] = Math.min(t.heights[i], water(x) - S.dug.deep);
  }
  const first = line.slice(0, -1);
  if (S.winds) {
    // (cut only: the bed under the water, and beside it a bank that rises 0.5 m a metre from just over it)
    const run = { ...brook, points: line.map((q) => ({ x: q.x, y: q.z })), widths: line.map((q) => q.w), surfaceY: line.map((q) => q.y) } as River, zs = line.map((q) => q.z);
    for (let z = Math.floor(Math.min(...zs) / cs - 3) * cs; z <= Math.max(...zs) + 6; z += cs) for (let x = Math.ceil(local.x / cs) * cs; x < S.dug.x0; x += cs) {
      const near = riverSample(run, x, z)!, out = near.dist - near.halfWidth, i = post(x, z);
      if (out < 3) t.heights[i] = Math.min(t.heights[i], out <= 0.2 ? near.surfaceY - S.dug.deep * Math.min(1, Math.max(0.35, (0.2 - out) / 1)) : near.surfaceY + 0.06 + 0.5 * out);
    }
  }
  brook.points = [...first.map((q) => ({ x: X(q.x), y: Z(q.z) })), ...brook.points];
  brook.widths = [...first.map((q) => q.w), ...brook.widths];
  brook.surfaceY = [...first.map((q) => q.y), ...brook.surfaceY];

  // what stood on ground that moved goes; its ids stay unused
  const was = new Heightfield({ ...t, heights: Array.from(old) }), now = new Heightfield(t);
  const on = (x: number, z: number) => Math.abs(now.height(x, z) - was.height(x, z)) > 0.02;
  const rec = STRETCH_OF.get(level), replaced = rec ? (rec.replaced ??= []) : [], by = S.name === 'summer' ? 'the brook out of the valley side' : `the ${S.name} brook out of the rock`;
  level.solids = level.solids.filter((s) => {
    if (s.tag !== 'trunk' || !on((s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2)) return true;
    replaced.push({ kind: 'solid', id: s.id, by, removed: true });
    return false;
  });
  level.decor = level.decor.filter((d) => {
    if (!on(d.pos.x, d.pos.z)) return true;
    replaced.push({ kind: 'decor', id: d.id, by, removed: true });
    return false;
  });

  // the rock over the slot and beside the mouth; what is drawn there takes its shape from these very boxes
  const ceiling = water(S.mouth) + S.high, lay = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => box3(Math.min(X(x0), X(x1)), y0, Z(z0), Math.max(X(x0), X(x1)), y1, Z(z1));
  const rock = { leg: S.leg, tag: RIVER_TUNNEL.tag, material: 'rock', climbable: false } as const;
  const roof: Solid[] = [
    ...S.roof.flatMap(([x0, top], k) => {
      const x1 = S.roof[k + 1]?.[0] ?? S.roofEnd, sunk = S.slump ? S.slump.by * (1 - ((x0 + x1) / 2 - S.roof[0][0]) / (S.slump.to - S.roof[0][0])) : 0;
      return S.slump && sunk > 0.1 ? [lay(x0, ceiling, S.roofZ[0], x1, top - sunk, S.slump.z), lay(x0, ceiling, S.slump.z, x1, top, S.roofZ[1])] : [lay(x0, ceiling, S.roofZ[0], x1, top, S.roofZ[1])];
    }),
    ...S.jambs.map(([z0, z1]) => lay(S.roof[0][0], ceiling - S.high - 1, z0, 73.6, ceiling, z1)),
  ].map((box, k) => ({ ...rock, ...(S.slides ? { slideTop: true } : {}), id: S.id - k, box }));
  const rocks = S.boulders.map(([x, z, r, top], k): Solid => ({ ...rock, id: S.id - roof.length - k, shape: 'cylinder', box: lay(x - r, Math.min(now.height(X(x), Z(z)), water(x)) - 0.7, z - r, x + r, water(x) + top, z + r) }));
  roof.push(...rocks);
  level.solids.push(...roof);
  // a few plants at the new banks (numbers after the last one used)
  let id = level.decor.reduce((m, d) => Math.max(m, d.id), 0);
  for (const [kind, tag, x, z, scale] of S.plants) {
    id++;
    level.decor.push({ id, leg: S.leg, kind, ...(tag ? { tag } : {}), pos: { x: X(x), y: now.height(X(x), Z(z)), z: Z(z) }, yaw: (id * 2.4) % 6.283, scale, seed: id * 71 });
    replaced.push({ kind: 'decor', id, by, added: true });
  }
  for (const s of roof) replaced.push({ kind: 'solid', id: s.id, by, added: true });
  return roof.length;
}
