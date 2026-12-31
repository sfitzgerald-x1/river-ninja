// BROKEN ROCK where the ground stands up like a wall cut with a knife (the user, from the roofs of the autumn waystation: "the valley
// shape in the distance here is a bit unnatural"): the plateau above the switchbacks and the crag between the Hollow Ronin's yard and
// the Watch. DRAWN ONLY. The heightfield is not touched: he runs, slides and stands on exactly the ground he had. The cells of these
// faces leave the drawn floor's index and come back as a finer skin in the same buffers (the same material, blocks and draws):
//  - columns of rock with their own setback, narrow gullies between them, beds that step back as they rise, chipped faces, rubble in
//    the mouths of the gullies;
//  - a crest that rises and falls between the trees.
// THE RULE: under the crest the skin stands out of the solid by at most `out` (0.12 m), and as high as his body comes (`touch`: a jump and a
// double jump, 3.8 m, and himself; steep ground takes no wall run and no climb) it lies at most `in` (0.15 m) behind it: no hand leans on
// air. Above that it goes in as deep as it likes, and over the crest, where nobody comes, rock stands on top.
// Whatever grows there keeps its ground: the skin is the old ground around every root (`pins`).
import * as T from 'three';
import type { Level } from '../../core/contract';
import { clamp, smoothstep, type Box3 } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import { CRAG_HILL, hillFoot, hillY, onCrag, stones } from './cragHill';

export const BROKEN_ROCK_ON = { on: true };
type Rect = { x0: number; z0: number; x1: number; z1: number };
interface Rock {
  name: string;
  /** whole cells of the ground's 2 m grid */
  cells: readonly Rect[];
  not: readonly Rect[];
  /** a corner of the ground that tells this place from any other level: [x, z, at least this high, x, z, at most this high] */
  sign: readonly [number, number, number, number, number, number];
  /** m: a facet's height on the wall, its width */
  tall: number; wide: number;
  /** m: how wide a column is; how deep its setback, a gully, one bed's step; how much a crest may rise and drop */
  column: number; set: number; gully: number; bed: number; rise: number; drop: number;
  /** m per metre of height: how much the whole face leans back */
  lean: number;
  /** never deeper than this (a thin ridge has a back side) */
  most: number;
  /** m between fallen blocks in the chutes (0: none) */
  blocks: number;
  /** the crest's shape is spent this far in from the lip */
  inland: number;
}
export const BROKEN_ROCK: { out: number; in: number; touch: number; rocks: readonly Rock[] } = {
  out: 0.12,
  in: 0.14,
  touch: 5.8,
  rocks: [
    {
      name: 'the plateau above the switchbacks',
      cells: [{ x0: 18, z0: 430, x1: 78, z1: 442 }, { x0: 68, z0: 442, x1: 78, z1: 470 }],
      // (the practice slot: its dip, its bench, its two short walls)
      not: [{ x0: 18, z0: 430, x1: 34, z1: 436 }],
      sign: [50, 436, 61, 50, 430, 53],
      tall: 1.05, wide: 0.68, column: 3.7, set: 2.2, gully: 3.4, bed: 0.62, rise: 3.4, drop: 2.8, lean: 0.05, most: 4.2, blocks: 2.1, inland: 5,
    },
    {
      name: 'the crag by the Watch',
      cells: [{ x0: 62, z0: 474, x1: 78, z1: 540 }],
      not: [],
      sign: [70, 500, 90, 82, 500, 56],
      tall: 2.1, wide: 0.95, column: 6.2, set: 1.3, gully: 2.7, bed: 0.38, rise: 5.6, drop: 4.4, lean: 0.03, most: 2.9, blocks: 3.4, inland: 3.6,
    },
  ],
};

const fract = (v: number) => v - Math.floor(v);
const hash = (a: number, b: number, c = 0) => fract(Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453);
/** value noise in space, −1 … 1 */
function noise(x: number, y: number, z: number): number {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  const f = (t: number) => t * t * (3 - 2 * t), u = f(x - i), v = f(y - j), w = f(z - k);
  let s = 0;
  for (let n = 0; n < 8; n++) {
    const a = n & 1, b = (n >> 1) & 1, c = n >> 2;
    s += (a ? u : 1 - u) * (b ? v : 1 - v) * (c ? w : 1 - w) * hash(i + a, k + c, j + b);
  }
  return 2 * s - 1;
}
/** the column at (x, z): its number, and how far the next one's edge is (m) */
function column(x: number, z: number, size: number): { a: number; b: number; edge: number } {
  const u = x / size, v = z / size, i = Math.floor(u), j = Math.floor(v);
  let d1 = Infinity, d2 = Infinity, a = 0, b = 0;
  for (let q = -1; q <= 1; q++) for (let p = -1; p <= 1; p++) {
    const cx = i + p + 0.5 + 0.8 * (hash(i + p, j + q, 1) - 0.5), cz = j + q + 0.5 + 0.8 * (hash(i + p, j + q, 2) - 0.5);
    const d = Math.hypot(u - cx, v - cz), id = (i + p) * 57 + (j + q) * 1013;
    if (d < d1) (d2 = d1), (b = a), (d1 = d), (a = id);
    else if (d < d2) (d2 = d), (b = id);
  }
  return { a, b, edge: (d2 - d1) * size * 0.5 };
}

/** a root: `r` m round it the ground stays; `hold` m under it the wall may begin to stand back (more where it grows on the slope itself) */
type Pin = { x: number; y: number; z: number; r: number; hold: number };
/** What the skin knows about one place of the old ground. */
interface Place { nx: number; nz: number; foot: number; top: number; lip: number; reach: number }

/** The old ground round a rock: which way is in, where the wall starts and ends, how far the lip is. */
function survey(level: Level, rock: Rock) {
  const t = level.terrain, H = t.heights, C = t.cols, cs = t.cellSize, hf = new Heightfield(t);
  const at = (c: number, r: number) => H[clamp(r, 0, t.rows - 1) * C + clamp(c, 0, C - 1)];
  const x0 = Math.min(...rock.cells.map((q) => q.x0)) - 2 * cs, x1 = Math.max(...rock.cells.map((q) => q.x1)) + 2 * cs;
  const z0 = Math.min(...rock.cells.map((q) => q.z0)) - 2 * cs, z1 = Math.max(...rock.cells.map((q) => q.z1)) + 2 * cs;
  const c0 = Math.round((x0 - t.originX) / cs), r0 = Math.round((z0 - t.originZ) / cs);
  const w = Math.round((x1 - x0) / cs) + 1, h = Math.round((z1 - z0) / cs) + 1;
  const gx = new Float64Array(w * h), gz = new Float64Array(w * h), foot = new Float64Array(w * h), top = new Float64Array(w * h), reach = new Float64Array(w * h);
  const tops = level.solids.filter((s) => s.tag !== 'trunk' && s.box.max.x > x0 && s.box.min.x < x1 && s.box.max.z > z0 && s.box.min.z < z1 && !buried(hf, s.box)).map((s) => s.box);
  const lips: number[] = [];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const c = c0 + i, r = r0 + j, k = j * w + i;
    let lo = Infinity, hi = -Infinity;
    for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) {
      const y = at(c + a, r + b), q = Math.exp(-0.35 * (a * a + b * b));
      gx[k] += a * q * y; gz[k] += b * q * y;
      lo = Math.min(lo, y); hi = Math.max(hi, y);
    }
    foot[k] = lo; top[k] = hi;
    const y = at(c, r), x = x0 + i * cs, z = z0 + j * cs;
    // (the highest place to stand beside it: the ground at the wall's foot, or a built top)
    let stand = lo;
    for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) { const g = at(c + a, r + b); if (g < lo + 4.5) stand = Math.max(stand, g); }
    for (const { min, max } of tops) if (max.y < hi - 2 && x > min.x - 4 && x < max.x + 4 && z > min.z - 4 && z < max.z + 4) stand = Math.max(stand, max.y);
    reach[k] = stand + BROKEN_ROCK.touch;
    if (y > lo + 7 && Math.min(at(c - 1, r), at(c + 1, r), at(c, r - 1), at(c, r + 1)) < y - 5) lips.push(x0 + i * cs, z0 + j * cs);
  }
  const grid = (g: Float64Array, x: number, z: number) => {
    const u = clamp((x - x0) / cs, 0, w - 1.001), v = clamp((z - z0) / cs, 0, h - 1.001), i = Math.floor(u), j = Math.floor(v), p = u - i, q = v - j, k = j * w + i;
    return (1 - q) * ((1 - p) * g[k] + p * g[k + 1]) + q * ((1 - p) * g[k + w] + p * g[k + w + 1]);
  };
  function place(x: number, z: number): Place {
    let nx = grid(gx, x, z), nz = grid(gz, x, z);
    const d = Math.hypot(nx, nz) || 1;
    let lip = Infinity;
    for (let i = 0; i < lips.length; i += 2) lip = Math.min(lip, Math.hypot(x - lips[i], z - lips[i + 1]));
    return { nx: nx / d, nz: nz / d, foot: grid(foot, x, z), top: grid(top, x, z), lip, reach: grid(reach, x, z) };
  }
  return { hf, place };
}

/** How far in (m, horizontally), how far up, how light or dark (−1 … 1: columns differ, gullies are the darkest): at a point of the old ground. */
function shape(rock: Rock, p: Place, x: number, y: number, z: number) {
  const h = y - p.foot, H = Math.max(1, p.top - p.foot), wall = smoothstep(6, 9, H);
  if (wall <= 0) return { inward: 0, up: 0, tone: 0, part: 0 };
  // (a slow bend, so that no gully runs dead plumb)
  const bx = x + 0.55 * noise(x * 0.3, y * 0.22, z * 0.3 + 9), bz = z + 0.55 * noise(x * 0.3 + 31, y * 0.22, z * 0.3);
  const { a, b, edge } = column(bx, bz, rock.column);
  const pair = hash(Math.min(a, b), Math.max(a, b), 5), deep = pair > 0.44 ? 1 : 0.24 + 0.3 * pair;
  const notch = Math.max(0, 1 - edge / (0.55 + 0.75 * hash(a, b, 6) * deep)) * deep;
  // the beds: every column breaks at heights of its own, a little aslant
  const span = 2.3 + 2.4 * hash(a, 3), dip = 0.22 * (hash(a, 4) - 0.5) * (bx - bz), level = (h + dip) / span + hash(a, 7);
  const steps = Math.floor(level) - Math.floor(hash(a, 7)), slump = smoothstep(0.72, 1, fract(level)) * 0.35;
  const chip = 0.55 * noise(bx * 0.62, y * 0.42, bz * 0.62) + 0.3 * noise(bx * 2.1, y * 1.4, bz * 2.1);
  // (deep only over his reach, and no two columns begin at one height)
  const from = p.reach - p.foot + 2.4 * hash(a, 27), free = smoothstep(from - 1, from + 3, h);
  let inward = free * (rock.set * (0.65 * hash(a, 2) + 0.35 + 0.4 * noise(x * 0.17, y * 0.06, z * 0.17 + 40)) + rock.gully * notch + rock.bed * (steps + slump) + rock.lean * h) + chip * (0.3 + 0.7 * free);
  // (a chute, not a shelf: it may only deepen as it rises)
  inward = Math.min(inward, BROKEN_ROCK.in + Math.max(0, h - from));
  const inland = 1 - smoothstep(0, rock.inland, p.lip), high = smoothstep(0.55, 1, h / H);
  if (y > p.foot + H * 0.8 && p.lip > 1) inward *= inland;
  const head = hash(a, 9) * 2 - 1;
  // (a head comes to a point over the middle of its column: no block with a lid)
  let up = head > 0 ? head * rock.rise * Math.pow(clamp(edge / (rock.column * 0.34), 0, 1), 0.5) * (0.75 + 0.45 * noise(x * 0.75, 8, z * 0.75)) : head * rock.drop * 0.7;
  up += 0.5 * noise(x * 0.9, 3, z * 0.9) * Math.min(1, rock.rise / 2) - rock.drop * notch;
  up *= inland * high;
  // (light and dark as a brush lays them: whole columns, a dark stroke under each bed's edge and a light one on it, black in the gullies)
  const bed = fract(level), under = smoothstep(0.6, 0.93, bed), over = 1 - smoothstep(0, 0.2, bed);
  let tone = 0.06 + 0.5 * (hash(a, 10) - 0.5) + 0.16 * noise(bx * 0.5, y * 0.35, bz * 0.5) + 0.3 * (hash(a, steps, 12) - 0.5) + free * (0.22 * over - 0.34 * under);
  tone = tone * (1 - Math.min(1, notch * 1.4)) - 0.82 * Math.pow(notch, 0.6);
  return { inward: inward * wall, up: up * wall, tone: wall * clamp(tone, -0.85, 0.75), part: wall * smoothstep(0.2, 1.6, h) };
}

const buried = (hf: Heightfield, { min, max }: Box3) => [min.x, max.x].every((x) => [min.z, max.z].every((z) => hf.height(x, z) > max.y + 0.6));

/** Roots and built things: how much of the shape is left beside them. */
function limits(level: Level, rock: Rock) {
  const inside = (x: number, z: number, m: number) => rock.cells.some((q) => x > q.x0 - m && x < q.x1 + m && z > q.z0 - m && z < q.z1 + m);
  const pins: Pin[] = [], hf = new Heightfield(level.terrain);
  for (const d of level.decor) if (inside(d.pos.x, d.pos.z, 3) && d.kind !== 'mist')
    pins.push({ ...d.pos, r: (d.kind === 'maple' || d.kind === 'pine') && d.tag !== 'shrub' ? 0.6 : 0.25, hold: hf.slopeDeg(d.pos.x, d.pos.z) > 40 ? 2.6 : 0.7 });
  // (a stone buried in the rock, as the Ronin's ridge has them since the crag was raised over it, only says how deep is too deep)
  const boxes = level.solids.filter((s) => s.tag !== 'trunk' && s.box.max.x > rock.cells[0].x0 - 3 && s.box.min.x < rock.cells[0].x1 + 3 && inside((s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2, 12)).map((s) => ({ min: s.box.min, max: s.box.max, buried: buried(hf, s.box) }));
  return (p: Place, x: number, y: number, z: number, inward: number, up: number): [number, number] => {
    let most = rock.most, sink = 1, rise = 1, out = BROKEN_ROCK.out;
    for (const q of pins) {
      const dx = q.x - x, dz = q.z - z;
      if (Math.abs(dx) > 7 || Math.abs(dz) > 7 || y < q.y - 12 || y > q.y + 4) continue;
      const along = dx * p.nx + dz * p.nz, side = Math.abs(dx * p.nz - dz * p.nx);
      // (under a root the wall may stand back a little: an overhang, as roots hold it)
      if (Math.abs(q.y - y) < 4) out = Math.min(out, BROKEN_ROCK.out * smoothstep(q.r + 0.6, q.r + 1.7, Math.hypot(dx, dz)));
      if (along > -1 && y > q.y - 9 && y < q.y + 1.2) most = Math.min(most, Math.max(0, along - q.r - 0.3) + 0.5 * Math.max(0, q.y - y - q.hold) + 5 * smoothstep(q.r + 0.55, q.r + 1.7, side));
    }
    for (const { min, max, buried: deep } of boxes) {
      const d = Math.hypot(Math.max(min.x - x, 0, x - max.x), Math.max(min.y - y, 0, y - max.y), Math.max(min.z - z, 0, z - max.z));
      if (deep) most = Math.min(most, Math.max(0, d - 0.5));
      else if (d < 2.6) (most *= smoothstep(0.7, 2.6, d)), (sink *= smoothstep(0.7, 2.6, d)), (rise *= smoothstep(0.7, 2.6, d));
    }
    const near = rock.wide * rock.wide * 0.75;
    let side = clamp(inward, -out, Math.max(0, most));
    // (no higher rock pushed in over a root)
    for (const q of pins) if (y > q.y - 0.5 && y < q.y + 12) {
      const far = Math.hypot(q.x - x, q.z - z), to = Math.hypot(q.x - x - p.nx * side, q.z - z - p.nz * side);
      if (to < far && to < q.r + 2.4) side *= smoothstep(q.r + 0.7, q.r + 2, to);
    }
    const u = x + p.nx * side, v = z + p.nz * side;
    // (beside a root rock may stand up sooner than it may sink; measured where the point ends up, so no head leans over a root)
    for (const q of pins) if (Math.abs(q.y - y) < 4) {
      const d = Math.min(Math.hypot(q.x - x, q.z - z), Math.hypot(q.x - u, q.z - v));
      if (d < 3) (sink = Math.min(sink, smoothstep(q.r + 0.6, q.r + 1.7, d))), (rise = Math.min(rise, smoothstep(q.r + 0.2 + 1.35 * near, q.r + 0.7 + 2.2 * near, d)));
    }
    return [side, up * (up > 0 ? rise : sink)];
  };
}

export interface Skin { rock: string; first: number; count: number; triangles: number; removed: number }

/** Replace the drawn cells of the rocks in `geometry` (made by `ground()`: its first cols × rows vertices are the grid's), one rock a step. */
export function* breakRock(level: Level, geometry: T.BufferGeometry): Generator<Skin, void, void> {
  const t = level.terrain;
  if (!BROKEN_ROCK_ON.on) return;
  for (const rock of BROKEN_ROCK.rocks) {
    const [hx, hz, hy, lx, lz, ly] = rock.sign, hf = new Heightfield(t);
    const inGrid = rock.cells.every((q) => q.x0 >= t.originX && q.z0 >= t.originZ && q.x1 <= hf.maxX && q.z1 <= hf.maxZ);
    if (!inGrid || t.cellSize !== 2 || hf.height(hx, hz) < hy || hf.height(lx, lz) > ly) continue;
    yield skin(level, rock, geometry);
  }
}
function skin(level: Level, rock: Rock, geometry: T.BufferGeometry): Skin {
  const t = level.terrain, cs = t.cellSize, C = t.cols, H = t.heights;
  const { hf, place } = survey(level, rock), limit = limits(level, rock), buriedAt = stones(level, hf), roots = level.decor.filter((d) => onCrag(d.pos.x, d.pos.z)).map((d) => d.pos);
  const X0 = Math.min(...rock.cells.map((q) => q.x0)), X1 = Math.max(...rock.cells.map((q) => q.x1));
  const Z0 = Math.min(...rock.cells.map((q) => q.z0)), Z1 = Math.max(...rock.cells.map((q) => q.z1));
  // only the cells the shape really moves: the rest stay the old floor's own two triangles
  const wide = (X1 - X0) / cs, mine = new Uint8Array(wide * ((Z1 - Z0) / cs));
  const has = (x: number, z: number) => x >= X0 && x < X1 && z >= Z0 && z < Z1 && mine[Math.floor((z - Z0) / cs) * wide + Math.floor((x - X0) / cs)] === 1;
  for (let k = 0; k < mine.length; k++) {
    const x = X0 + (k % wide) * cs, z = Z0 + Math.floor(k / wide) * cs, inside = (q: Rect) => x >= q.x0 && x < q.x1 && z >= q.z0 && z < q.z1;
    if (!rock.cells.some(inside) || rock.not.some(inside)) continue;
    // (a built thing on the cell: `ground()` fitted the floor to it, and it stays fitted)
    if (level.solids.some((s) => s.tag !== 'trunk' && !buried(hf, s.box) && s.box.max.x > x && s.box.min.x < x + cs && s.box.max.z > z && s.box.min.z < z + cs)) continue;
    for (let n = 0; n < 25 && !mine[k]; n++) {
      const u = x + ((n % 5) + 0.5) * cs / 5, v = z + (Math.floor(n / 5) + 0.5) * cs / 5, y = hf.height(u, v), p = place(u, v), s = shape(rock, p, u, y, v);
      const [inward, up] = limit(p, u, y, v, s.inward, s.up), run = hf.slopeDeg(u, v) > 40 ? 0.2 : 1.2;
      if (Math.abs(up) > 0.12 || Math.abs(inward) > run || (onCrag(u, v) && Math.abs(hillY(u, v, y, buriedAt(u, v)) - y) > 0.15)) mine[k] = 1;
    }
  }
  // one count for a whole row and a whole column of cells: neighbours always share their edges' points
  const across = Math.max(2, Math.round(cs / rock.wide));
  const cuts = (n: number, step: (i: number) => number[]) => Array.from({ length: n }, (_, i) => clamp(Math.ceil(step(i).sort((a, b) => a - b).at(-1)! / rock.tall), across, 24));
  const vh = (x: number, z: number) => H[Math.round((z - t.originZ) / cs) * C + Math.round((x - t.originX) / cs)];
  const cols = cuts((X1 - X0) / cs, (i) => { const x = X0 + i * cs, o = [0]; for (let z = Z0; z < Z1; z += cs) if (has(x, z)) o.push(Math.abs(vh(x + cs, z) - vh(x, z)), Math.abs(vh(x + cs, z + cs) - vh(x, z + cs))); return o; });
  const rows = cuts((Z1 - Z0) / cs, (j) => { const z = Z0 + j * cs, o = [0]; for (let x = X0; x < X1; x += cs) if (has(x, z)) o.push(Math.abs(vh(x, z + cs) - vh(x, z)), Math.abs(vh(x + cs, z + cs) - vh(x + cs, z))); return o; });
  const lines = (from: number, n: number[]) => { const out: number[] = []; n.forEach((k, i) => { for (let j = 0; j < k; j++) out.push(from + (i + j / k) * cs); }); out.push(from + n.length * cs); return out; };
  const xs = lines(X0, cols), zs = lines(Z0, rows);

  if (!geometry.attributes.rockTone) geometry.setAttribute('rockTone', new T.Int8BufferAttribute(new Int8Array(4 * geometry.attributes.position.count), 4, true));
  const src = (Object.entries(geometry.attributes) as [string, T.BufferAttribute][]).filter(([name]) => name !== 'rockTone');
  const old = geometry.attributes.position.count;
  const extra = new Map(src.map(([name]) => [name, [] as number[]]));
  const ids = new Map<number, number>(), drops = new Map<number, number>();
  const tones: number[] = [];
  const seats: { x: number; y: number; z: number; nx: number; nz: number; sx: number; sz: number; size: number; seed: number }[] = [];
  let count = 0;
  // (a cell's corner of the region's edge: any cell around it that is not ours)
  const e = 1e-4;
  const border = (x: number, z: number) => !(has(x - e, z - e) && has(x + e, z - e) && has(x - e, z + e) && has(x + e, z + e));
  // (toward the cells left out the wall comes back to its old face: no shelf in the inner corner)
  const calm = (x: number, z: number) => rock.not.reduce((k, q) => Math.min(k, smoothstep(0.5, 5, Math.hypot(Math.max(q.x0 - x, 0, x - q.x1), Math.max(q.z0 - z, 0, z - q.z1)))), 1);
  const edgeFar = (x: number, z: number) => {
    let d = 1.6;
    for (let a = 0; a < 8; a++) for (const r of [0.4, 0.8, 1.2]) if (r < d && !has(x + r * Math.cos(a * 0.7854), z + r * Math.sin(a * 0.7854))) d = r - 0.4;
    return smoothstep(0, 1.2, d);
  };
  function push(x: number, y: number, z: number, sx: number, sz: number, tone = 0, bare = 0, part = 0, out: readonly [number, number] = [0, 0]): number {
    const c = clamp(Math.floor((sx - t.originX) / cs), 0, C - 2), r = clamp(Math.floor((sz - t.originZ) / cs), 0, t.rows - 2);
    const u = (sx - t.originX) / cs - c, v = (sz - t.originZ) / cs - r, k = r * C + c;
    for (const [name, a] of src) {
      const o = extra.get(name)!;
      if (name === 'position') { o.push(x, y, z); continue; }
      for (let q = 0; q < a.itemSize; q++) {
        const g = (i: number) => a.array[i * a.itemSize + q];
        let w = (1 - v) * ((1 - u) * g(k) + u * g(k + 1)) + v * ((1 - u) * g(k + C) + u * g(k + C + 1));
        if (name === 'paintMix' && q < 3) w += ((q === 2 ? 255 : 0) - w) * bare;
        o.push(a.array instanceof Float32Array ? w : Math.round(w));
      }
    }
    tones.push(tone * 127, part * 127, out[0] * 127, out[1] * 127);
    return old + count++;
  }
  // THE HILL's FOOT over the yard starts as far back as the broken wall below it, or it stands out over the wall as a ledge, and comes forward over
  // the next 14 m, more slowly than the hill leans back: nothing overhangs. One setback for each place along the wall: the hill keeps its shape.
  const feet = new Map<number, { y: number; back: number } | null>();
  function setBack(x: number, z: number, to: number): number {
    if (x > CRAG_HILL.x - 1) return 0;
    const key = Math.round(z * 2);
    let f = feet.get(key);
    if (f === undefined) {
      const at = hillFoot(hf, key / 2);
      f = null;
      if (at) {
        let back = 0;
        for (let n = -3; n <= 3; n++) { const v = key / 2 + 0.6 * n, y = hf.height(at.x, v) - 0.5, p = place(at.x, v), s = shape(rock, p, at.x, y, v); back += Math.max(0, limit(p, at.x, y, v, s.inward, s.up)[0]) / 7; }
        f = { y: at.y, back };
      }
      feet.set(key, f);
    }
    return f ? f.back * (1 - smoothstep(f.y, f.y + 14, to)) : 0;
  }
  function vertex(i: number, j: number): number {
    const key = j * xs.length + i, seen = ids.get(key);
    if (seen !== undefined) return seen;
    let x = xs[i], z = zs[j], id: number;
    if (border(x, z)) id = push(x, hf.height(x, z), z, x, z);
    else {
      // facets of uneven size: slide the point on the old ground first
      const free = edgeFar(x, z);
      const jx = 0.62 * (hash(i, j, 11) - 0.5) * Math.min(xs[i + 1] - x, x - xs[i - 1]), jz = 0.62 * (hash(i, j, 12) - 0.5) * Math.min(zs[j + 1] - z, z - zs[j - 1]);
      x += jx * free; z += jz * free;
      const y = hf.height(x, z), p = place(x, z), s = shape(rock, p, x, y, z);
      const [inward, up] = limit(p, x, y, z, (s.inward > 0.3 ? 0.3 + (s.inward - 0.3) * calm(x, z) : s.inward) * free, s.up * free);
      const hill = hillY(x, z, y, buriedAt(x, z));
      // (on the hill: its own surface, roughened and cracked, and quiet round every root)
      if (Math.abs(hill - y) > 0.3) {
        const root = roots.reduce((d, q) => Math.min(d, Math.hypot(q.x - x, q.z - z)), 9), loose = smoothstep(0.9, 2.2, root) * Math.min(1, Math.abs(hill - y) / 3);
        const rough = 1.5 * noise(x * 0.42, y * 0.05, z * 0.42) + 0.7 * noise(x * 1.1, 4, z * 1.1) - 2.4 * Math.max(0, -s.tone - 0.35);
        const to = hill > y ? hill + rough * loose : Math.min(y + 0.05, hill + rough * loose), keep = setBack(x, z, to) * smoothstep(0.9, 5, root);
        id = push(x + p.nx * keep, to, z + p.nz * keep, x, z, s.tone * free, 1, s.part * free, [-p.nx, -p.nz]);
        ids.set(key, id);
        return id;
      }
      const u = x + p.nx * inward, v = z + p.nz * inward;
      // (a seat for a fallen block: low in the chutes, over his reach, and clear of the last one)
      const over = y - p.reach;
      if (rock.blocks && over > 0.4 && over < 5 && inward > 0.45 && p.top - y > 1.6 && seats.every((q) => Math.hypot(q.x - u, q.z - v) > rock.blocks * (0.7 + 0.9 * hash(i, j, 21))))
        seats.push({ x: u, y, z: v, nx: p.nx, nz: p.nz, sx: x, sz: z, size: Math.min(0.95, 0.3 + 0.42 * inward) * (0.7 + 0.5 * hash(i, j, 22)), seed: i * 31 + j });
      id = push(u, y + up, v, x, z, s.tone * free, p.top - p.foot > 7 ? smoothstep(0.5, 1.4, y - p.foot) * (1 - smoothstep(0.6, 1.6, y + up - p.top + 1.2)) : 0, s.part * free, [-p.nx, -p.nz]);
    }
    ids.set(key, id);
    return id;
  }
  /** the same point 0.3 m down: a hem under the neighbours, so no pixel shows through at the seam */
  function hem(id: number): number {
    const seen = drops.get(id);
    if (seen !== undefined) return seen;
    const k = id - old;
    for (const [name, a] of src) { const o = extra.get(name)!; for (let q = 0; q < a.itemSize; q++) o.push(o[k * a.itemSize + q] - (name === 'position' && q === 1 ? 0.3 : 0)); }
    tones.push(...tones.slice(4 * k, 4 * k + 4));
    drops.set(id, old + count);
    return old + count++;
  }
  const tris: number[] = [];
  for (let j = 0; j < zs.length - 1; j++) for (let i = 0; i < xs.length - 1; i++) {
    const mx = (xs[i] + xs[i + 1]) / 2, mz = (zs[j] + zs[j + 1]) / 2;
    if (!has(mx, mz)) continue;
    const a = vertex(i, j), b = vertex(i, j + 1), c = vertex(i + 1, j + 1), d = vertex(i + 1, j);
    if (hash(i, j, 13) > 0.5) tris.push(a, b, d, b, c, d);
    else tris.push(a, b, c, a, c, d);
    const wx = xs[i + 1] - xs[i], wz = zs[j + 1] - zs[j];
    const seam = (out: boolean, p: number, q: number) => { if (out) { const pp = hem(p), qq = hem(q); tris.push(p, qq, pp, p, q, qq); } };
    seam(!has(mx - wx, mz), a, b); seam(!has(mx, mz + wz), b, c); seam(!has(mx + wx, mz), c, d); seam(!has(mx, mz - wz), d, a);
  }

  // FALLEN BLOCKS: split stones wedged low in the chutes, their outer corners pulled back into the old solid
  const ico = new T.IcosahedronGeometry(1, 0).attributes.position;
  for (const b of seats) {
    const turn = 6.283 * hash(b.seed, 23), c = Math.cos(turn), q = Math.sin(turn), corner = new Map<string, number>();
    const at = (k: number) => {
      const X = ico.getX(k), Y = ico.getY(k), Z = ico.getZ(k), name = [X, Y, Z].map((v) => v.toFixed(2)).join();
      let id = corner.get(name);
      if (id === undefined) {
        const r = b.size * (0.72 + 0.56 * hash(b.seed, corner.size, 24)), cut = (v: number) => clamp(v, -0.66, 0.66);
        let x = b.x - b.nx * 0.12 * b.size + r * (cut(X) * c - cut(Z) * q) * 1.25, z = b.z - b.nz * 0.12 * b.size + r * (cut(X) * q + cut(Z) * c);
        const y = b.y + r * cut(Y) * 0.92 + 0.1 * b.size;
        for (let n = 0; n < 60 && hf.height(x + b.nx * BROKEN_ROCK.out * 0.8, z + b.nz * BROKEN_ROCK.out * 0.8) < y; n++) (x += b.nx * 0.05), (z += b.nz * 0.05);
        corner.set(name, (id = push(x, y, z, b.sx, b.sz, 0.12 * (hash(b.seed, 25) - 0.4), 1, 1, [-b.nx, -b.nz])));
      }
      return id;
    };
    for (let k = 0; k < ico.count; k += 3) tris.push(at(k), at(k + 1), at(k + 2));
  }

  // out go the old triangles of these cells
  const removed = dropTriangles(geometry, has, tris);
  for (const [name, a] of src) {
    const more = extra.get(name)!, all = new (a.array.constructor as Float32ArrayConstructor)(a.array.length + more.length);
    all.set(a.array as unknown as Float32Array); all.set(more, a.array.length);
    geometry.setAttribute(name, new T.BufferAttribute(all, a.itemSize, a.normalized));
  }
  const light = new Int8Array(4 * (old + count));
  light.set(geometry.attributes.rockTone.array); light.set(tones, 4 * old);
  geometry.setAttribute('rockTone', new T.BufferAttribute(light, 4, true));
  dress(geometry, old, tris);
  return { rock: rock.name, first: old, count, triangles: tris.length / 3, removed };
}

/** Takes the triangles whose middle `out` names from a ground of plain floats, puts `more` after the rest, and tells how many went.
 *  The ground has some hundred thousand triangles and every rock and tunnel mouth asks it anew, so it is read straight from its lists. */
export function dropTriangles(geometry: T.BufferGeometry, out: (x: number, z: number) => boolean, more: readonly number[] = []): number {
  const at = geometry.attributes.position.array, was = geometry.index!.array, keep = new Uint32Array(was.length + more.length);
  let n = 0;
  for (let i = 0; i < was.length; i += 3) {
    const a = was[i], b = was[i + 1], c = was[i + 2];
    if (out((at[3 * a] + at[3 * b] + at[3 * c]) / 3, (at[3 * a + 2] + at[3 * b + 2] + at[3 * c + 2]) / 3)) continue;
    keep[n] = a; keep[n + 1] = b; keep[n + 2] = c;
    n += 3;
  }
  const removed = (was.length - n) / 3;
  keep.set(more, n);
  geometry.setIndex(new T.BufferAttribute(keep.slice(0, n + more.length), 1));
  return removed;
}

/** The sun stands behind these walls all day, so their faces lie in one flat shade: the brush lays the tone in. On this level's ground only. */
export function toneRock(ground: T.ShaderMaterial): void {
  const put = (code: string, at: string, by: string) => {
    if (code.split(at).length !== 2) throw new Error(`broken rock: the ground shader has no single "${at}"`);
    return code.replace(at, by);
  };
  ground.vertexShader = 'attribute vec4 rockTone;\nvarying vec4 rockShade;\n' + put(ground.vertexShader, 'surfaceMix=paintMix; grove=canopy;', 'surfaceMix=paintMix; grove=canopy; rockShade=rockTone;');
  // (last of all, over snow, haze and the valley's wash: painted any earlier those cover it. Each facet of the rock by how it
  // turns away from its own wall, lit from the wall's left and above, so no side of a rock goes flat; the skin's tone on top: columns differ, clefts are dark)
  ground.fragmentShader = 'varying vec4 rockShade;\n' + put(ground.fragmentShader, '#include <colorspace_fragment>', `if(rockShade.y>0.) {
          float away=distance(p,cameraPosition), off=smoothstep(12.,55.,away);
          float near=rockShade.y*(1.-.74*smoothstep(58.,135.,away)); // the valley's haze takes it back
          vec3 face=normalize(vec3(rockShade.z,.16,rockShade.w)+vec3(0.,0.,1e-4)), light=.66*face+vec3(-.6*face.z,.45,.6*face.x);
          float lit=1.5*(dot(plane,light)-dot(face,light))+rockShade.x+.28*grain;
          float snowy=smoothstep(.3,.62,gl_FragColor.g);
          vec3 pale=mix(vec3(.17,.18,.195),vec3(.44,.435,.44),off);
          if(lit>0.) gl_FragColor.rgb=mix(gl_FragColor.rgb,max(gl_FragColor.rgb,pale),near*min(1.,1.5*lit));
          else gl_FragColor.rgb*=1.+near*max(-.72,lit*(1.1-.7*snowy));
        }
        #include <colorspace_fragment>`);
}

/** Normals of the new points only (the old ground keeps its own), and bare rock wherever the skin stands steep. */
function dress(geometry: T.BufferGeometry, first: number, tris: readonly number[]): void {
  const { position: p, normal, paintMix } = geometry.attributes, sum = new Float64Array(3 * (p.count - first));
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3();
  for (let i = 0; i < tris.length; i += 3) {
    a.fromBufferAttribute(p, tris[i]); b.fromBufferAttribute(p, tris[i + 1]); c.fromBufferAttribute(p, tris[i + 2]);
    b.sub(a); c.sub(a); b.cross(c);
    for (let k = 0; k < 3; k++) { const o = 3 * (tris[i + k] - first); sum[o] += b.x; sum[o + 1] += b.y; sum[o + 2] += b.z; }
  }
  for (let i = first; i < p.count; i++) {
    const o = 3 * (i - first), l = Math.hypot(sum[o], sum[o + 1], sum[o + 2]) || 1, ny = sum[o + 1] / l;
    normal?.setXYZ(i, sum[o] / l, ny, sum[o + 2] / l);
    if (!paintMix) continue;
    const bare = 1 - smoothstep(0.5, 0.85, ny);
    paintMix.setX(i, paintMix.getX(i) * (1 - bare)); paintMix.setY(i, paintMix.getY(i) * (1 - bare));
    paintMix.setZ(i, paintMix.getZ(i) + (1 - paintMix.getZ(i)) * bare);
  }
}
