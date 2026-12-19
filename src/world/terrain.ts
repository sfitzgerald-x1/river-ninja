// Terrain composer: build a heightfield in passes (base relief → pads / terraces → river carve → paint) and emit
// contract `TerrainData`. Pure data, deterministic, imports only core.
import type { River, TerrainData } from '../core/contract';
import { clamp, smoothstep } from '../core/math';

/** Axis-aligned x/z rectangle (inclusive). */
export interface RectXZ {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}
export const rectXZ = (x0: number, z0: number, x1: number, z1: number): RectXZ => ({ x0: Math.min(x0, x1), z0: Math.min(z0, z1), x1: Math.max(x0, x1), z1: Math.max(z0, z1) });

/** Per-side blend widths for a pad, by axis side (px = +X side, nx = −X, pz = +Z, nz = −Z). 0 = hard edge (that side is left untouched). */
export interface Blend {
  px: number;
  nx: number;
  pz: number;
  nz: number;
}
const toBlend = (b: number | Partial<Blend>): Blend => (typeof b === 'number' ? { px: b, nx: b, pz: b, nz: b } : { px: b.px ?? 0, nx: b.nx ?? 0, pz: b.pz ?? 0, nz: b.nz ?? 0 });

export const PAINT = { earth: 0, grass: 1, rock: 2, shore: 3, path: 4 } as const;

export interface CarveOptions {
  /** Water depth at the centreline per river point (m). */
  depths: number[];
  /** Bank slope above the waterline, rise per meter (default tan 18°). */
  bankSlope?: number;
  /** How far beyond the water's edge the bank cut may reach (m). */
  bankReach?: number;
}

/** What `carveRiver` knows about a vertex it carves (passed to `TerrainComposer.riverShaper`). */
export interface CarveSample {
  /** Vertex index. */
  i: number;
  x: number;
  z: number;
  /** Distance to the centreline (m). */
  dist: number;
  halfWidth: number;
  surfaceY: number;
  /** Centreline water depth interpolated from CarveOptions.depths. */
  depth: number;
  /** Nearest segment and the parameter along it. */
  seg: number;
  t: number;
}

export class TerrainComposer {
  /**
   * Optional river-bed shaper (the landform pass sets it before the carve): receives the carve's target height for a
   * vertex and returns the one to use instead. The carve still only lowers terrain. Null (default): the plain carve.
   */
  riverShaper: ((target: number, s: CarveSample) => number) | null = null;
  readonly heights: Float64Array;
  readonly paint: Uint8Array;
  /** Per-vertex distance to the nearest river centreline (Infinity when far); filled by carveRiver. */
  readonly riverDist: Float32Array;
  readonly maxX: number;
  readonly maxZ: number;

  constructor(
    readonly originX: number,
    readonly originZ: number,
    readonly cellSize: number,
    readonly cols: number,
    readonly rows: number,
  ) {
    this.heights = new Float64Array(cols * rows);
    this.paint = new Uint8Array(cols * rows).fill(PAINT.grass);
    this.riverDist = new Float32Array(cols * rows).fill(Infinity);
    this.maxX = originX + (cols - 1) * cellSize;
    this.maxZ = originZ + (rows - 1) * cellSize;
  }

  vx(c: number): number {
    return this.originX + c * this.cellSize;
  }
  vz(r: number): number {
    return this.originZ + r * this.cellSize;
  }

  /** Set every vertex from a height function. */
  fill(fn: (x: number, z: number) => number): void {
    for (let r = 0; r < this.rows; r++) for (let c = 0; c < this.cols; c++) this.heights[r * this.cols + c] = fn(this.vx(c), this.vz(r));
  }

  /** Visit vertices inside an x/z rectangle (clamped to the grid). */
  forEachIn(rect: RectXZ, fn: (i: number, x: number, z: number) => void): void {
    const k = this.clip;
    const x0 = k ? Math.max(rect.x0, k.x0) : rect.x0;
    const x1 = k ? Math.min(rect.x1, k.x1) : rect.x1;
    const z0 = k ? Math.max(rect.z0, k.z0) : rect.z0;
    const z1 = k ? Math.min(rect.z1, k.z1) : rect.z1;
    const c0 = Math.max(0, Math.ceil((x0 - this.originX) / this.cellSize - 1e-9));
    const c1 = Math.min(this.cols - 1, Math.floor((x1 - this.originX) / this.cellSize + 1e-9));
    const r0 = Math.max(0, Math.ceil((z0 - this.originZ) / this.cellSize - 1e-9));
    const r1 = Math.min(this.rows - 1, Math.floor((z1 - this.originZ) / this.cellSize + 1e-9));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) fn(r * this.cols + c, this.vx(c), this.vz(r));
  }

  /**
   * THE CLIP of a per-leg pass (a leg's bounds + margin; `null` = the whole map): while set, `forEachIn` (and so
   * `pad`, `ramp`, …) and every pass that checks `inClip` write only inside it — the pass reads anything.
   */
  clip: RectXZ | null = null;

  /** Whether vertex `i` lies inside the clip (always, with no clip). */
  inClip(i: number): boolean {
    const k = this.clip;
    if (!k) return true;
    const c = i % this.cols;
    const x = this.vx(c);
    const z = this.vz((i - c) / this.cols);
    return x >= k.x0 && x <= k.x1 && z >= k.z0 && z <= k.z1;
  }

  /** Run `fn` with the clip set to `rect` (restored after, also on a throw). */
  clipped<T>(rect: RectXZ | null, fn: () => T): T {
    const prev = this.clip;
    this.clip = rect;
    try {
      return fn();
    } finally {
      this.clip = prev;
    }
  }

  /**
   * Flatten `rect` to height `y`, blending back to the existing terrain over `blend` meters outside it
   * (per side; a 0 side is a hard edge and leaves the terrain beyond it untouched).
   */
  pad(rect: RectXZ, y: number, blend: number | Partial<Blend> = 6): void {
    const b = toBlend(blend);
    const outer = rectXZ(rect.x0 - b.nx, rect.z0 - b.nz, rect.x1 + b.px, rect.z1 + b.pz);
    this.forEachIn(outer, (i, x, z) => {
      const ox = x < rect.x0 ? rect.x0 - x : x > rect.x1 ? x - rect.x1 : 0;
      const oz = z < rect.z0 ? rect.z0 - z : z > rect.z1 ? z - rect.z1 : 0;
      if (ox === 0 && oz === 0) {
        this.heights[i] = y;
        return;
      }
      const bx = x < rect.x0 ? b.nx : b.px;
      const bz = z < rect.z0 ? b.nz : b.pz;
      if ((ox > 0 && bx <= 0) || (oz > 0 && bz <= 0)) return;
      const tx = ox > 0 ? ox / bx : 0;
      const tz = oz > 0 ? oz / bz : 0;
      const t = Math.hypot(tx, tz);
      if (t >= 1) return;
      const w = smoothstep(0, 1, t);
      this.heights[i] = y + (this.heights[i] - y) * w;
    });
  }

  /** Apply a function to every vertex height. */
  apply(fn: (x: number, z: number, h: number, i: number) => number): void {
    for (let r = 0; r < this.rows; r++)
      for (let c = 0; c < this.cols; c++) {
        const i = r * this.cols + c;
        this.heights[i] = fn(this.vx(c), this.vz(r), this.heights[i], i);
      }
  }

  /** Bilinear height at x/z (same interpolation as core Heightfield). */
  sample(x: number, z: number): number {
    const fx = clamp((x - this.originX) / this.cellSize, 0, this.cols - 1.000001);
    const fz = clamp((z - this.originZ) / this.cellSize, 0, this.rows - 1.000001);
    const c = Math.floor(fx);
    const r = Math.floor(fz);
    const tx = fx - c;
    const tz = fz - r;
    const H = this.heights;
    const n = this.cols;
    return (H[r * n + c] * (1 - tx) + H[r * n + c + 1] * tx) * (1 - tz) + (H[(r + 1) * n + c] * (1 - tx) + H[(r + 1) * n + c + 1] * tx) * tz;
  }

  /** Min / max terrain height over a rectangle (vertices inside plus the four corners). */
  range(rect: RectXZ): { min: number; max: number } {
    let min = Infinity;
    let max = -Infinity;
    const take = (h: number) => {
      if (h < min) min = h;
      if (h > max) max = h;
    };
    this.forEachIn(rect, (i) => take(this.heights[i]));
    for (const [x, z] of [
      [rect.x0, rect.z0],
      [rect.x1, rect.z0],
      [rect.x0, rect.z1],
      [rect.x1, rect.z1],
    ])
      take(this.sample(x, z));
    return { min, max };
  }

  /** Slope in degrees at a vertex (central differences). */
  slopeAt(i: number): number {
    const c = i % this.cols;
    const r = (i - c) / this.cols;
    const H = this.heights;
    const n = this.cols;
    const cl = Math.max(0, c - 1);
    const cr = Math.min(this.cols - 1, c + 1);
    const rd = Math.max(0, r - 1);
    const ru = Math.min(this.rows - 1, r + 1);
    const dx = (H[r * n + cr] - H[r * n + cl]) / ((cr - cl) * this.cellSize);
    const dz = (H[ru * n + c] - H[rd * n + c]) / ((ru - rd) * this.cellSize);
    return (Math.atan(Math.hypot(dx, dz)) * 180) / Math.PI;
  }

  /**
   * Carve a river bed: parabolic bed below the surface inside the channel and a bank rising at `bankSlope`
   * outside it. Only lowers terrain. Also records the minimum `riverDist` per vertex over every carved river.
   */
  carveRiver(river: River, opts: CarveOptions): void {
    const bankSlope = opts.bankSlope ?? Math.tan((18 * Math.PI) / 180);
    const reach = opts.bankReach ?? 12;
    const n = this.cols * this.rows;
    const bestHw = new Float32Array(n);
    const bestS = new Float32Array(n);
    const bestD = new Float32Array(n);
    const dist = new Float32Array(n).fill(Infinity); // per call: a second river must not see the first one's distances
    const shaper = this.riverShaper;
    const bestSeg = shaper ? new Int32Array(n) : null;
    const bestT = shaper ? new Float32Array(n) : null;
    const pts = river.points;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const R = Math.max(river.widths[i], river.widths[i + 1]) / 2 + reach;
      const ex = b.x - a.x;
      const ez = b.y - a.y;
      const l2 = ex * ex + ez * ez || 1;
      this.forEachIn(rectXZ(Math.min(a.x, b.x) - R, Math.min(a.y, b.y) - R, Math.max(a.x, b.x) + R, Math.max(a.y, b.y) + R), (v, x, z) => {
        const t = clamp(((x - a.x) * ex + (z - a.y) * ez) / l2, 0, 1);
        const d = Math.hypot(x - (a.x + ex * t), z - (a.y + ez * t));
        if (d < dist[v]) {
          dist[v] = d;
          bestHw[v] = (river.widths[i] + (river.widths[i + 1] - river.widths[i]) * t) / 2;
          bestS[v] = river.surfaceY[i] + (river.surfaceY[i + 1] - river.surfaceY[i]) * t;
          bestD[v] = opts.depths[i] + (opts.depths[i + 1] - opts.depths[i]) * t;
          if (bestSeg && bestT) {
            bestSeg[v] = i;
            bestT[v] = t;
          }
        }
      });
    }
    for (let v = 0; v < n; v++) {
      const d = dist[v];
      if (!(d < Infinity)) continue;
      if (d < this.riverDist[v]) this.riverDist[v] = d;
      const hw = bestHw[v];
      if (d > hw + reach) continue;
      const s = bestS[v];
      let target = d < hw ? s - bestD[v] * (1 - (d / hw) ** 2) - 0.12 * (1 - d / hw) : s + (d - hw) * bankSlope;
      if (shaper && bestSeg && bestT) {
        const c = v % this.cols;
        target = shaper(target, { i: v, x: this.vx(c), z: this.vz((v - c) / this.cols), dist: d, halfWidth: hw, surfaceY: s, depth: bestD[v], seg: bestSeg[v], t: bestT[v] });
      }
      if (target < this.heights[v]) this.heights[v] = target;
    }
  }

  toData(withPaint = true): TerrainData {
    const heights = Array.from(this.heights, (h) => Math.round(h * 1000) / 1000);
    const data: TerrainData = { originX: this.originX, originZ: this.originZ, cellSize: this.cellSize, cols: this.cols, rows: this.rows, heights };
    if (withPaint) data.paint = Array.from(this.paint);
    return data;
  }
}

/**
 * Exact min / max of the (bilinear) terrain over an x/z rectangle. A bilinear patch takes its extremes on its border, so
 * it is enough to sample the grid vertices inside the rectangle, its four corners, and every point where a grid line
 * (x or z) crosses one of its edges — between those the terrain is linear along the edge.
 */
export function terrainRangeExact(hf: { height(x: number, z: number): number }, d: TerrainData, rect: RectXZ): { min: number; max: number } {
  let min = Infinity;
  let max = -Infinity;
  const take = (h: number) => {
    if (h < min) min = h;
    if (h > max) max = h;
  };
  const c0 = Math.max(0, Math.ceil((rect.x0 - d.originX) / d.cellSize - 1e-9));
  const c1 = Math.min(d.cols - 1, Math.floor((rect.x1 - d.originX) / d.cellSize + 1e-9));
  const r0 = Math.max(0, Math.ceil((rect.z0 - d.originZ) / d.cellSize - 1e-9));
  const r1 = Math.min(d.rows - 1, Math.floor((rect.z1 - d.originZ) / d.cellSize + 1e-9));
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) take(d.heights[r * d.cols + c]);
  for (const [x, z] of [
    [rect.x0, rect.z0],
    [rect.x1, rect.z0],
    [rect.x0, rect.z1],
    [rect.x1, rect.z1],
  ])
    take(hf.height(x, z));
  for (let c = c0; c <= c1; c++) {
    const x = d.originX + c * d.cellSize;
    take(hf.height(x, rect.z0));
    take(hf.height(x, rect.z1));
  }
  for (let r = r0; r <= r1; r++) {
    const z = d.originZ + r * d.cellSize;
    take(hf.height(rect.x0, z));
    take(hf.height(rect.x1, z));
  }
  return { min, max };
}

/**
 * Steepest terrain grade (degrees) a body of radius `r` meets walking from x/z in direction (dx, dz) (unit): the
 * surface slope at its centre and at the four footprint corners, and the rise over r + 0.4 m ahead and behind (core
 * physics blocks sustained walking up anything steeper than ≈ 50° over that span).
 */
export function footprintGrade(hf: { height(x: number, z: number): number; slopeDeg(x: number, z: number): number }, x: number, z: number, dx: number, dz: number, r = 0.35): number {
  let g = hf.slopeDeg(x, z);
  for (const [ox, oz] of [
    [r, r],
    [r, -r],
    [-r, r],
    [-r, -r],
  ])
    g = Math.max(g, hf.slopeDeg(x + ox, z + oz));
  const span = r + 0.4;
  const h = hf.height(x, z);
  for (const sgn of [1, -1]) {
    const rise = Math.abs(hf.height(x + dx * span * sgn, z + dz * span * sgn) - h);
    g = Math.max(g, (Math.atan2(rise, span) * 180) / Math.PI);
  }
  return g;
}
