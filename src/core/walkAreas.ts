// Where a body can walk: every place to stand in a few large boxes, searched once, connected places under one number. Owned by
// the captain. The barred gates ask it who could walk back into a court (`barredGates.ts`).
//
// The rules are those of `courtFloor` there (slopes, steps, one jump, the hop over the empty strip beside a block), with two
// differences: every place starts an area of its own, at any height, and a `climbable` solid joins the ground at the foot of
// its faces with its top. IT IS SYMMETRIC: a mere drop joins nothing, so whoever can get there can get back.
//
// THE SEARCH IS SLOW (≈ 0.5 s for the palace), so the file of a prebuilt level carries its result (`pack`, `WALKS_OF`), and
// `WalkAreas.of` takes it from there. What comes out of the file answers exactly as the search would.
import type { Level, Solid } from './contract';
import { MAX_WALK_SLOPE_DEG } from './contract';
import type { Box3, Vec3 } from './math';
import type { PhysicsWorld } from './physics';
import type { Heightfield } from './terrain';

/** m: the grid. Larger is faster and coarser; not under HALF, or more than one cell beside a block is empty and no hop spans it. */
export const WALK_CELL = 0.3;
/** m to every side of a court in which the ground is searched. */
export const WALK_M = 40;
/** m: a walker's step. */
export const STEP = 0.4;
/** m: one plain jump of the player's (a low roof above a walk, a weapon rack). */
export const WAYS_HOP = 1.6;
/** m: slack for a body between two cells. */
export const FLOOR_SLACK = 0.6;
/** m: half a body's width, and its height. */
const HALF = 0.25;
const TALL = 1.7;
/** m from a face within which the nearest place to stand lies: nearer than HALF there is no room, and then comes one cell. */
const REACH = HALF + WALK_CELL + 0.01;
/** m: half the width of a probe at one point. */
const POINT = 0.01;
/** m over a step within which nothing may stand in the way (the next stair tread is no wall). */
const OVER_STEP = STEP + 0.01;
/** The slack of `PhysicsWorld.isFree` against the terrain. */
const GROUND_EPS = 0.001;

/** Numbers 0 … n that are joined in pairs; `of` names the group a number is in. */
export class Joined {
  private readonly up: Int32Array;
  constructor(n: number) {
    this.up = new Int32Array(n + 1);
    for (let i = 0; i <= n; i++) this.up[i] = i;
  }
  of(k: number): number {
    const up = this.up;
    while (up[k] !== k) k = up[k] = up[up[k]];
    return k;
  }
  join(a: number, b: number): void {
    this.up[this.of(a)] = this.of(b);
  }
}

/** Boxes that lie together, and the one box around them. */
interface Region {
  around: Box3;
  boxes: Box3[];
}

/** One region's cells. A cell's places are `start[cell]` up to `start[cell + 1]`, each with its height and its area. */
interface Grid {
  x0: number;
  z0: number;
  nx: number;
  nz: number;
  /** 1 = the cell was searched. */
  on: Uint8Array;
  start: Int32Array;
  y: Float64Array;
  area: Int32Array;
}

/** A search as plain JSON data. */
export interface PackedWalks {
  /** What it was made for: the boxes searched, and the dynamic solids that stood there (the gates' bars). */
  boxes: Box3[];
  bars: Box3[];
  /** `WalkAreas.count`. */
  count: number;
  /** Every height that is a solid's top, once. */
  tops: number[];
  /** Every different cell content, once: null = not searched; else its places as pairs of numbers, in the order the search made
   *  them: the height (0 = the terrain's at the cell's centre, k = `tops[k - 1]`), and the area. */
  cells: (number[] | null)[];
  /** `runs`: pairs of numbers, an index into `cells` and how many cells in a row have that content, row after row. */
  grids: { x0: number; z0: number; nx: number; nz: number; runs: number[] }[];
}

/** The search that came with a level's file. It lies beside the level, as `STRETCH_OF` does: a copy of the level has none. */
export const WALKS_OF = new WeakMap<Level, PackedWalks>();

/** The same boxes in the same order, to the last bit? */
const sameBoxes = (a: readonly Box3[], b: readonly Box3[]): boolean =>
  a.length === b.length && a.every((p, i) => (['x', 'y', 'z'] as const).every((k) => p.min[k] === b[i].min[k] && p.max[k] === b[i].max[k]));

/** Overlapping boxes share a grid, so no cell is searched twice; far ones don't, so nothing is laid out between them. */
function regions(boxes: readonly Box3[]): Region[] {
  const out: Region[] = [];
  for (const b of boxes) {
    let r: Region = { around: b, boxes: [b] };
    for (let i = 0; i < out.length; ) {
      const p = r.around;
      const q = out[i].around;
      if (p.min.x > q.max.x || p.max.x < q.min.x || p.min.z > q.max.z || p.max.z < q.min.z) {
        i++;
        continue;
      }
      r = {
        around: {
          min: { x: Math.min(p.min.x, q.min.x), y: Math.min(p.min.y, q.min.y), z: Math.min(p.min.z, q.min.z) },
          max: { x: Math.max(p.max.x, q.max.x), y: Math.max(p.max.y, q.max.y), z: Math.max(p.max.z, q.max.z) },
        },
        boxes: [...r.boxes, ...out[i].boxes],
      };
      out.splice(i, 1);
      i = 0; // (it has grown: it may reach one that was passed over)
    }
    out.push(r);
  }
  return out;
}

/** Does a square of half-width `m` around (x, z) lie over the solid's footprint? (`solidOverlaps`, without the heights) */
function over(s: Solid, x: number, z: number, m: number): boolean {
  const { min, max } = s.box;
  if (x + m <= min.x || x - m >= max.x || z + m <= min.z || z - m >= max.z) return false;
  if (s.shape !== 'cylinder') return true;
  const r = Math.min(max.x - min.x, max.z - min.z) / 2;
  const dx = Math.max(Math.abs(x - (min.x + max.x) / 2) - m, 0);
  const dz = Math.max(Math.abs(z - (min.z + max.z) / 2) - m, 0);
  return dx * dx + dz * dz < r * r;
}

/** The centre of a grid's cell `i` along one axis. (`unpack` works heights out from it again: one expression for both.) */
const centre = (v0: number, i: number) => v0 + (i + 0.5) * WALK_CELL;
/** The first and the last of `n` cells whose centres lie between two coordinates. */
const firstCell = (v: number, v0: number) => Math.max(0, Math.ceil((v - v0) / WALK_CELL - 0.5));
const lastCell = (v: number, v0: number, n: number) => Math.min(n - 1, Math.floor((v - v0) / WALK_CELL - 0.5));

export class WalkAreas {
  private grids: Grid[] = [];
  private areas = 0;
  private land: Heightfield;
  private boxes: readonly Box3[];
  private bars: readonly Box3[];

  /** Searches the ground of `boxes` as the world stands now, its dynamic solids included. */
  constructor(ph: PhysicsWorld, boxes: readonly Box3[]) {
    this.land = ph.terrain;
    this.boxes = boxes;
    this.bars = ph.dynamicSolids().map((s) => s.box);
    const w = ph.level.bounds; // (nobody walks round a wall outside the world)
    const inWorld = boxes.map((b): Box3 => ({
      min: { x: Math.max(b.min.x, w.min.x), y: b.min.y, z: Math.max(b.min.z, w.min.z) },
      max: { x: Math.min(b.max.x, w.max.x), y: b.max.y, z: Math.min(b.max.z, w.max.z) },
    }));
    for (const r of regions(inWorld.filter((b) => b.min.x < b.max.x && b.min.z < b.max.z))) this.grids.push(this.search(ph, r));
  }

  /** The ground of `boxes` as the world stands now: from the level's file if that was made for these very boxes and dynamic
   *  solids, else searched. (Terrain and static solids are not compared: they must be as the file has them.) */
  static of(ph: PhysicsWorld, boxes: readonly Box3[]): WalkAreas {
    const known = WALKS_OF.get(ph.level);
    if (known && sameBoxes(known.boxes, boxes) && sameBoxes(known.bars, ph.dynamicSolids().map((s) => s.box))) return WalkAreas.unpack(known, ph.terrain);
    return new WalkAreas(ph, boxes);
  }

  /** The search as JSON data. */
  pack(): PackedWalks {
    const tops: number[] = [];
    const topAt = new Map<number, number>();
    const cells: (number[] | null)[] = [];
    const cellAt = new Map<string, number>();
    const grids = this.grids.map(({ x0, z0, nx, nz, on, start, y, area }) => {
      const runs: number[] = [];
      for (let c = 0; c < nx * nz; c++) {
        let cell: number[] | null = null;
        if (on[c]) {
          cell = [];
          const t = this.land.height(centre(x0, c % nx), centre(z0, Math.floor(c / nx)));
          for (let k = start[c]; k < start[c + 1]; k++) {
            let ref = y[k] === t ? 0 : topAt.get(y[k]);
            if (ref === undefined) topAt.set(y[k], (ref = tops.push(y[k])));
            cell.push(ref, area[k]);
          }
        }
        const key = cell ? cell.join() : 'not searched';
        let at = cellAt.get(key);
        if (at === undefined) cellAt.set(key, (at = cells.push(cell) - 1));
        if (runs.length && runs[runs.length - 2] === at) runs[runs.length - 1]++;
        else runs.push(at, 1);
      }
      return { x0, z0, nx, nz, runs };
    });
    return { boxes: structuredClone([...this.boxes]), bars: structuredClone([...this.bars]), count: this.areas, tops, cells, grids };
  }

  /** `pack` undone. `terrain`: that of the level searched. The data is taken as sound (`parsePrebuilt` checks a file's). */
  static unpack(data: PackedWalks, terrain: Heightfield): WalkAreas {
    const w = Object.create(WalkAreas.prototype) as WalkAreas; // (the constructor would search)
    w.land = terrain;
    w.boxes = data.boxes;
    w.bars = data.bars;
    w.areas = data.count;
    w.grids = data.grids.map(({ x0, z0, nx, nz, runs }): Grid => {
      let n = 0;
      for (let r = 0; r < runs.length; r += 2) n += ((data.cells[runs[r]]?.length ?? 0) / 2) * runs[r + 1];
      const on = new Uint8Array(nx * nz);
      const start = new Int32Array(nx * nz + 1);
      const y = new Float64Array(n);
      const area = new Int32Array(n);
      let c = 0;
      let k = 0;
      for (let r = 0; r < runs.length; r += 2) {
        const cell = data.cells[runs[r]];
        for (const end = c + runs[r + 1]; c < end; c++) {
          start[c] = k;
          if (!cell) continue;
          on[c] = 1;
          for (let q = 0; q < cell.length; q += 2) {
            y[k] = cell[q] ? data.tops[cell[q] - 1] : terrain.height(centre(x0, c % nx), centre(z0, Math.floor(c / nx)));
            area[k++] = cell[q + 1];
          }
        }
      }
      start[c] = k;
      return { x0, z0, nx, nz, on, start, y, area };
    });
    return w;
  }

  /** The highest area number (they start at 1; some are unused). */
  get count(): number {
    return this.areas;
  }

  /** The areas at `p` or right beside it, as `courtFloor` answers; empty = no place to stand there. */
  at(p: Vec3): number[] {
    const out: number[] = [];
    const n = Math.ceil(FLOOR_SLACK / WALK_CELL);
    for (const g of this.grids) {
      const ci = Math.floor((p.x - g.x0) / WALK_CELL);
      const cj = Math.floor((p.z - g.z0) / WALK_CELL);
      for (let j = Math.max(0, cj - n); j <= Math.min(g.nz - 1, cj + n); j++)
        for (let i = Math.max(0, ci - n); i <= Math.min(g.nx - 1, ci + n); i++) {
          if (Math.hypot(g.x0 + (i + 0.5) * WALK_CELL - p.x, g.z0 + (j + 0.5) * WALK_CELL - p.z) > FLOOR_SLACK) continue;
          const c = j * g.nx + i;
          for (let k = g.start[c]; k < g.start[c + 1]; k++) if (Math.abs(g.y[k] - p.y) <= FLOOR_SLACK && !out.includes(g.area[k])) out.push(g.area[k]);
        }
    }
    return out;
  }

  /** Does the point lie over searched ground, at whatever height? */
  covers(p: Vec3): boolean {
    return this.grids.some((g) => {
      const i = Math.floor((p.x - g.x0) / WALK_CELL);
      const j = Math.floor((p.z - g.z0) / WALK_CELL);
      return i >= 0 && j >= 0 && i < g.nx && j < g.nz && g.on[j * g.nx + i] === 1;
    });
  }

  /** The areas with a place to stand inside the box. */
  inside(b: Box3): number[] {
    const out = new Set<number>();
    for (const g of this.grids)
      for (let j = firstCell(b.min.z, g.z0); j <= lastCell(b.max.z, g.z0, g.nz); j++)
        for (let i = firstCell(b.min.x, g.x0); i <= lastCell(b.max.x, g.x0, g.nx); i++) {
          const c = j * g.nx + i;
          for (let k = g.start[c]; k < g.start[c + 1]; k++) if (g.y[k] >= b.min.y && g.y[k] <= b.max.y) out.add(g.area[k]);
        }
    return [...out];
  }

  private search(ph: PhysicsWorld, r: Region): Grid {
    const x0 = r.around.min.x;
    const z0 = r.around.min.z;
    const nx = Math.max(1, Math.ceil((r.around.max.x - x0) / WALK_CELL));
    const nz = Math.max(1, Math.ceil((r.around.max.z - z0) / WALK_CELL));
    const cells = nx * nz;
    const X = (i: number) => centre(x0, i);
    const Z = (j: number) => centre(z0, j);

    // each cell's height band: that of every box over it
    const on = new Uint8Array(cells);
    const lo = new Float64Array(cells).fill(Infinity);
    const hi = new Float64Array(cells).fill(-Infinity);
    let most = 0; // (places there can be: one on the terrain, one on each solid)
    for (const b of r.boxes)
      for (let j = firstCell(b.min.z, z0); j <= lastCell(b.max.z, z0, nz); j++)
        for (let i = firstCell(b.min.x, x0); i <= lastCell(b.max.x, x0, nx); i++) {
          const c = j * nx + i;
          most += 1 - on[c];
          on[c] = 1;
          lo[c] = Math.min(lo[c], b.min.y);
          hi[c] = Math.max(hi[c], b.max.y);
        }

    // the solids near each cell: all that a body standing at its centre could touch (asking the world per cell is far slower)
    const { min, max } = r.around;
    const solids = ph.querySolids({ min: { x: min.x - 1, y: min.y, z: min.z - 1 }, max: { x: max.x + 1, y: max.y + TALL, z: max.z + 1 } });
    /** Every searched cell whose centre lies within `m` of the solid's footprint. */
    const around = (s: Solid, m: number, f: (c: number, x: number, z: number) => void) => {
      for (let j = firstCell(s.box.min.z - m, z0); j <= lastCell(s.box.max.z + m, z0, nz); j++)
        for (let i = firstCell(s.box.min.x - m, x0); i <= lastCell(s.box.max.x + m, x0, nx); i++) if (on[j * nx + i] && over(s, X(i), Z(j), m)) f(j * nx + i, X(i), Z(j));
    };
    const first = new Int32Array(cells + 1);
    for (const s of solids)
      around(s, HALF, (c, x, z) => {
        first[c + 1]++;
        if (!s.slideTop && over(s, x, z, POINT)) most++;
      });
    for (let c = 0; c < cells; c++) first[c + 1] += first[c];
    const next = first.slice();
    const near = new Int32Array(first[cells]);
    const under = new Float64Array(solids.length);
    const top = new Float64Array(solids.length);
    solids.forEach((s, k) => {
      under[k] = s.box.min.y;
      top[k] = s.box.max.y;
      around(s, HALF, (c) => void (near[next[c]++] = k));
    });

    const land = ph.terrain;
    /** Room for a body at height `y`, from a step above the feet: `isFree`, with the solids at hand. */
    const room = (c: number, x: number, z: number, y: number): boolean => {
      for (let q = first[c]; q < first[c + 1]; q++) if (under[near[q]] < y + TALL && top[near[q]] > y + OVER_STEP) return false;
      const h = y + OVER_STEP + GROUND_EPS;
      const d = HALF * 0.9;
      return land.height(x, z) <= h && land.height(x - d, z - d) <= h && land.height(x + d, z - d) <= h && land.height(x - d, z + d) <= h && land.height(x + d, z + d) <= h;
    };
    const e = land.data.cellSize / 2;
    const steepest = (Math.tan((MAX_WALK_SLOPE_DEG * Math.PI) / 180) * 2 * e) ** 2;
    const walkable = (x: number, z: number): boolean => {
      const dx = land.height(x + e, z) - land.height(x - e, z);
      const dz = land.height(x, z + e) - land.height(x, z - e);
      return dx * dx + dz * dz <= steepest;
    };

    // the places to stand, cell by cell
    const start = new Int32Array(cells + 1);
    const ys = new Float64Array(most);
    const cellOf = new Int32Array(most);
    let n = 0;
    const place = (c: number, y: number) => {
      ys[n] = y;
      cellOf[n++] = c;
    };
    for (let c = 0; c < cells; c++) {
      start[c] = n;
      if (!on[c]) continue;
      const x = X(c % nx);
      const z = Z(Math.floor(c / nx));
      const t = land.height(x, z);
      if (t > hi[c]) continue; // (all of the band is under ground)
      if (t >= lo[c] && walkable(x, z) && room(c, x, z, t)) place(c, t);
      for (let q = first[c]; q < first[c + 1]; q++) {
        const s = near[q];
        const y = top[s];
        if (y <= t || y <= lo[c] || y > hi[c] || solids[s].slideTop || !over(solids[s], x, z, POINT)) continue;
        let known = false; // (two solids side by side, one height)
        for (let k = start[c]; k < n && !known; k++) known = ys[k] === y;
        if (!known && room(c, x, z, y)) place(c, y);
      }
    }
    start[cells] = n;

    // connected places get one number
    const area = new Int32Array(n);
    const queue = new Int32Array(n);
    let own = 0;
    for (let seed = 0; seed < n; seed++) {
      if (area[seed]) continue;
      area[seed] = ++own;
      queue[0] = seed;
      for (let left = 1; left > 0; ) {
        const at = queue[--left];
        const y = ys[at];
        const i = cellOf[at] % nx;
        const j = Math.floor(cellOf[at] / nx);
        for (let d = 0; d < 4; d++) {
          const di = d === 0 ? 1 : d === 1 ? -1 : 0;
          const dj = d === 2 ? 1 : d === 3 ? -1 : 0;
          const a = i + di;
          const b = j + dj;
          if (a < 0 || b < 0 || a >= nx || b >= nz) continue;
          const c = b * nx + a;
          for (let k = start[c]; k < start[c + 1]; k++)
            if (!area[k] && Math.abs(ys[k] - y) <= WAYS_HOP) {
              area[k] = own;
              queue[left++] = k;
            }
          // right beside a block nobody has room to stand: the hop goes over that empty cell, if a body at the higher of the
          // two heights fits through (`courtFloor`)
          if (start[c] < start[c + 1] || !on[c] || a + di < 0 || b + dj < 0 || a + di >= nx || b + dj >= nz) continue;
          const c2 = c + dj * nx + di;
          for (let k = start[c2]; k < start[c2 + 1]; k++)
            if (!area[k] && Math.abs(ys[k] - y) <= WAYS_HOP && room(c, X(a), Z(b), Math.max(y, ys[k]))) {
              area[k] = own;
              queue[left++] = k;
            }
        }
      }
    }

    // what can be climbed joins the ground at the foot of its faces with its top (a strand too narrow to stand on: with what lies
    // level with its top right beside it), unless something reaches out over the climber's head
    const joined = new Joined(own);
    for (const s of solids) {
      if (!s.climbable || s.slideTop) continue;
      const y1 = s.box.max.y;
      let up = 0;
      around(s, REACH, (c) => {
        for (let k = start[c]; k < start[c + 1]; k++) {
          if (Math.abs(ys[k] - y1) > STEP) continue;
          if (up) joined.join(area[k], up);
          else up = area[k];
        }
      });
      if (!up) continue;
      around(s, REACH, (c, x, z) => {
        for (let k = start[c]; k < start[c + 1]; k++) {
          if (ys[k] >= y1 - STEP || ys[k] < s.box.min.y - WAYS_HOP || joined.of(area[k]) === joined.of(up)) continue;
          let clear = true;
          for (let q = first[c]; q < first[c + 1] && clear; q++) clear = solids[near[q]] === s || under[near[q]] >= y1 || top[near[q]] <= ys[k] + OVER_STEP || !over(solids[near[q]], x, z, POINT);
          if (clear) joined.join(area[k], up);
        }
      });
    }
    for (let k = 0; k < n; k++) area[k] = this.areas + joined.of(area[k]);
    this.areas += own;
    return { x0, z0, nx, nz, on, start, y: ys.slice(0, n), area };
  }
}
