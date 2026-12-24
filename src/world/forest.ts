// Forest & set-dressing helpers: trees (decor + trunk collider), jittered-grid scatter.
import type { DecorKind, Level } from '../core/contract';
import { box3, type Rng } from '../core/math';
import type { LevelBuilder } from './builder';
import { BAMBOO, DECOR_SIZE, TREE, treeHeight, trunkClimbable, trunkHalfWidth, trunkRise } from './metrics';
import type { RectXZ } from './terrain';

export type TreeKind = Extract<DecorKind, 'pine' | 'bamboo' | 'blossom' | 'maple'>;

/**
 * A tree: its decor entry plus its trunk collider (metrics.ts TREE: square, centred on the decor, sunk into the terrain,
 * top at the crown base / perch). Saplings (h < 3 m) and bamboo (soft: decor only) get no collider. Returns false and adds NOTHING when
 * the trunk would come within TREE.minGap of another solid — the caller re-rolls another spot.
 */
/** Trunk options: the ascent's trees are for looks (the user: "climbing them is not important"): a plain cylinder to the
 *  fork, never climbable, and an optional decor tag (season). */
export interface TreeOpts {
  climbable?: boolean;
  /** Trunk height to the fork (m above the ground) and its half width (m). */
  rise?: number;
  halfWidth?: number;
  tag?: string;
}
export function tree(b: LevelBuilder, kind: TreeKind, x: number, z: number, scale: number, yaw: number, opts: TreeOpts = {}): boolean {
  scale = Math.round(scale * 1000) / 1000; // the stored precision: decide sizes on the value the renderer sees
  x = Math.round(x * 1000) / 1000;
  z = Math.round(z * 1000) / 1000;
  const h = treeHeight(kind, scale);
  const y = b.th(x, z);
  if (h >= TREE.saplingH && kind !== 'bamboo') {
    const hw = opts.halfWidth ?? trunkHalfWidth(kind, scale);
    const rect = { x0: x - hw, z0: z - hw, x1: x + hw, z1: z + hw };
    const top = y + (opts.rise ?? trunkRise(kind, scale));
    const probe = box3(rect.x0, b.terrainRange(rect).min - 1, rect.z0, rect.x1, top + 1, rect.z1);
    if (!b.clearOf(probe, TREE.minGap)) return false;
    b.grounded(rect, top, 'wood', { tag: 'trunk', climbable: opts.climbable ?? trunkClimbable(kind, scale), shape: 'cylinder' }, 0.7);
  }
  b.decorAt(kind, x, z, { scale, yaw, y, ...(opts.tag ? { tag: opts.tag } : {}) });
  return true;
}

/** Visit jittered grid points over `rect` with spacing `step` (one candidate per cell). */
export function jitterGrid(rect: RectXZ, step: number, rng: Rng, fn: (x: number, z: number) => void): void {
  for (let z = rect.z0; z < rect.z1; z += step)
    for (let x = rect.x0; x < rect.x1; x += step) {
      const px = x + rng.range(0.1, 0.9) * step;
      const pz = z + rng.range(0.1, 0.9) * step;
      if (px <= rect.x1 && pz <= rect.z1) fn(px, pz);
    }
}

/** True when any solid lies within `r` (x/z) of the point at any height. */
export function nearSolid(b: LevelBuilder, x: number, z: number, r: number): boolean {
  return b.query(box3(x - r, -1e5, z - r, x + r, 1e5, z + r)).length > 0;
}

/** A bamboo grove to grow: an ellipse (centre, radii along x / z). */
export interface GroveSpec {
  name: string;
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  /** The grove's extent: an ellipse (default, a thin fringe toward its rim) or a box (full density up to its sides —
   *  for a grove whose accept rule bounds it, e.g. a valley floor wall to wall). */
  shape?: 'ellipse' | 'box';
  /** Authored paths carved through the grove besides the two meandering ones (e.g. the critical path). */
  paths?: [number, number][][];
  /** Width of the authored paths (default BAMBOO.pathWidth). */
  pathWidth?: number;
  /** Authored clearings besides the generated ones. */
  clearings?: { x: number; z: number; r: number }[];
  /** View lanes (x/z polylines): no cane's centre within `half` m of the line (a sight corridor through the grove). */
  lanes?: { points: [number, number][]; half: number }[];
  /** Denser bamboo along the lanes' flanks: the density field gains `boost` between `half` and `half + width` m. */
  flank?: { width: number; boost: number };
  /** The tallest cane allowed at a point (m): a sight line passes over the bamboo there. Canes are drawn shorter (scale
   *  ≥ 0.35); none where even that would block. */
  heightCap?: (x: number, z: number) => number;
  /** Cane heights (m) for this grove: the generated scale band (0.75 … 1.35) maps onto [min, max]. */
  heights?: [number, number];
  /** Thinner patches (view gaps): a candidate within `r` of a point is kept with probability `keep`. */
  thin?: { x: number; z: number; r: number; keep: number }[];
  /** A ROAD grove: no generated footpaths or clearings — only the authored paths (open roads, never under a thicket)
   *  and clearings cut it. */
  road?: boolean;
}
export interface Cane {
  x: number;
  z: number;
  r: number;
  scale: number;
}
/** Every built level's groves (generator data: paths, clearings, clumps) — read by the validator's bamboo rules. */
export const GROVE_DATA = new WeakMap<Level, BambooGrove[]>();
export interface BambooGrove {
  spec: GroveSpec;
  /** The carved meandering paths (x/z polylines): [0] along the grove's long axis, [1] across it. */
  paths: [number, number][][];
  clearings: { x: number; z: number; r: number }[];
  clumps: { x: number; z: number; R: number; group: number; canes: Cane[] }[];
}

/** Bilinear value noise on a `cell`-m knot grid over a rectangle, knots drawn from `rng` (deterministic). */
function valueNoise(x0: number, z0: number, x1: number, z1: number, cell: number, rng: Rng): (x: number, z: number) => number {
  const nx = Math.ceil((x1 - x0) / cell) + 2;
  const nz = Math.ceil((z1 - z0) / cell) + 2;
  const k: number[] = [];
  for (let i = 0; i < nx * nz; i++) k.push(rng.next());
  return (x, z) => {
    const u = Math.min(nx - 1.001, Math.max(0, (x - x0) / cell));
    const v = Math.min(nz - 1.001, Math.max(0, (z - z0) / cell));
    const i = Math.floor(u);
    const j = Math.floor(v);
    const fu = u - i;
    const fv = v - j;
    const s = (t: number) => t * t * (3 - 2 * t);
    const a = k[j * nx + i] + (k[j * nx + i + 1] - k[j * nx + i]) * s(fu);
    const c = k[(j + 1) * nx + i] + (k[(j + 1) * nx + i + 1] - k[(j + 1) * nx + i]) * s(fu);
    return a + (c - a) * s(fv);
  };
}

/**
 * The distance from (x, z) to a set of polylines, exact within `margin` m (beyond it: some value > margin): the segments
 * are bucketed in a 4 m grid by their bounding box grown by `margin`, so a query tests only the segments near it.
 */
function nearPolys(polys: [number, number][][], margin: number): (x: number, z: number) => number {
  const C = 4;
  const cells = new Map<number, number[]>();
  const segs: [number, number, number, number][] = [];
  const key = (i: number, j: number) => i * 100003 + j;
  for (const poly of polys)
    for (let k = 0; k + 1 < poly.length; k++) {
      const [ax, az] = poly[k];
      const [bx, bz] = poly[k + 1];
      const id = segs.push([ax, az, bx, bz]) - 1;
      for (let i = Math.floor((Math.min(ax, bx) - margin) / C); i <= Math.floor((Math.max(ax, bx) + margin) / C); i++)
        for (let j = Math.floor((Math.min(az, bz) - margin) / C); j <= Math.floor((Math.max(az, bz) + margin) / C); j++) {
          const kk = key(i, j);
          const l = cells.get(kk);
          if (l) l.push(id);
          else cells.set(kk, [id]);
        }
    }
  return (x, z) => {
    const l = cells.get(key(Math.floor(x / C), Math.floor(z / C)));
    if (!l) return margin + 1;
    let best = margin + 1;
    for (const id of l) {
      const [ax, az, bx, bz] = segs[id];
      const ex = bx - ax;
      const ez = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
      best = Math.min(best, Math.hypot(x - (ax + ex * t), z - (az + ez * t)));
    }
    return best;
  };
}

const segDistXZ = (poly: [number, number][], x: number, z: number): number => {
  let best = Infinity;
  for (let i = 0; i + 1 < poly.length; i++) {
    const [ax, az] = poly[i];
    const [bx, bz] = poly[i + 1];
    const ex = bx - ax;
    const ez = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
    best = Math.min(best, Math.hypot(x - (ax + ex * t), z - (az + ez * t)));
  }
  return best;
};

/**
 * Grow a walkable bamboo grove (metrics BAMBOO; bamboo is SOFT — decor only, no solids): Poisson-disk style dart
 * throwing of clumps of 1–3 thin canes, clump centres 1.4 m apart in the dense knots of a noise field to 2.6 m in the
 * fringes, canes of two clumps ≥ 0.9 m apart, never more than 0.7 canes per m² over any 4 × 4 m square (any position),
 * two meandering 1.6 m cane-free paths along and across the grove, at least one clearing ≥ 4 m across. `allowed(x, z,
 * R)` is the caller's site rule for a clump of radius R (slope, water, keep-outs, lanes, routes); every clump also keeps
 * TREE.minGap from the solids already placed. Each cane = one 'bamboo' decor entry (tag 'cane'): its width is the
 * metrics formula `trunkHalfWidth('bamboo', scale)`, its height 6.8 m × scale.
 */
export function bambooGrove(b: LevelBuilder, spec: GroveSpec, rng: Rng, allowed: (x: number, z: number, R: number) => boolean, firstGroup: number): BambooGrove {
  const B = BAMBOO;
  const alongX = spec.rx >= spec.rz;
  const L = Math.max(spec.rx, spec.rz);
  const S = Math.min(spec.rx, spec.rz);
  const toWorld = (u: number, v: number): [number, number] => (alongX ? [spec.cx + u, spec.cz + v] : [spec.cx + v, spec.cz + u]);
  const toLocal = (x: number, z: number) => (alongX ? { u: x - spec.cx, v: z - spec.cz } : { u: z - spec.cz, v: x - spec.cx });
  const noise = valueNoise(spec.cx - spec.rx - 6, spec.cz - spec.rz - 6, spec.cx + spec.rx + 6, spec.cz + spec.rz + 6, 5, rng);
  const edgeNoise = valueNoise(spec.cx - spec.rx - 6, spec.cz - spec.rz - 6, spec.cx + spec.rx + 6, spec.cz + spec.rz + 6, 7, rng);
  // --- the two paths (meandering, never ruler-straight), extended 2 m beyond the grove's ends
  const p1 = rng.range(0, 6.28);
  const p2 = rng.range(0, 6.28);
  const p3 = rng.range(0, 6.28);
  const along: [number, number][] = [];
  for (let u = -L - 2; !spec.road && u <= L + 2 + 1e-6; u += 0.5) along.push(toWorld(u, 0.24 * S * Math.sin((Math.PI * u) / L + p1) + 0.1 * S * Math.sin((2.3 * Math.PI * u) / L + p2)));
  const u0 = rng.range(-0.3, 0.3) * L;
  const across: [number, number][] = [];
  for (let v = -S - 2; !spec.road && v <= S + 2 + 1e-6; v += 0.5) across.push(toWorld(u0 + 0.3 * S * Math.sin((0.9 * Math.PI * v) / S + p3), v));
  // --- clearings
  const clearings: { x: number; z: number; r: number }[] = [...(spec.clearings ?? [])];
  const area = Math.PI * L * S;
  const nClear = spec.road ? 0 : area > B.clearingArea * 2 ? 2 : 1;
  for (let k = 0; k < nClear; k++) {
    const [x, z] = toWorld(rng.range(-0.55, 0.55) * L, rng.range(-0.45, 0.45) * S);
    clearings.push({ x, z, r: rng.range(B.clearingR[0], B.clearingR[1]) });
  }
  // --- dart throwing
  const clumps: BambooGrove['clumps'] = [];
  const hash = new Map<string, number[]>();
  const key = (x: number, z: number) => `${Math.floor(x / 3)},${Math.floor(z / 3)}`;
  const tries = Math.round(area * 8);
  // the density rule (≤ maxDensity over EVERY window × window square, at any position): checked exactly against the
  // canes placed so far — the densest windows are those with a cane on their min-x edge and one on their min-z edge
  const W = B.window;
  const maxIn = Math.floor(B.maxDensity * W * W + 1e-9);
  const placed: { x: number; z: number }[] = [];
  const cellOf = new Map<string, number[]>();
  const ck = (x: number, z: number) => `${Math.floor(x / W)},${Math.floor(z / W)}`;
  /** Would adding these canes push any W × W window over maxIn canes? */
  const crowded = (cs: Cane[]): boolean => {
    const near: { x: number; z: number }[] = [...cs];
    const seen = new Set<number>();
    for (const c of cs)
      for (let a = -1; a <= 1; a++)
        for (let d = -1; d <= 1; d++)
          for (const k of cellOf.get(`${Math.floor(c.x / W) + a},${Math.floor(c.z / W) + d}`) ?? [])
            if (!seen.has(k)) {
              seen.add(k);
              near.push(placed[k]);
            }
    for (const c of cs) {
      const xs = near.filter((p) => p.x <= c.x && p.x >= c.x - W).map((p) => p.x);
      const zs = near.filter((p) => p.z <= c.z && p.z >= c.z - W).map((p) => p.z);
      for (const wx of xs)
        for (const wz of zs) {
          let n = 0;
          for (const p of near) if (p.x >= wx && p.x <= wx + W && p.z >= wz && p.z <= wz + W) n++;
          if (n > maxIn) return true;
        }
    }
    return false;
  };
  // (the footpaths' distance by a segment grid: only the segments within reach of a cane are tested)
  const maxR = trunkHalfWidth('bamboo', 2);
  const nearAA = nearPolys([along, across], B.pathWidth / 2 + maxR + 0.2);
  const nearP = nearPolys(spec.paths ?? [], Math.max(spec.pathWidth ?? B.pathWidth, B.pathWidth) / 2 + maxR + 0.2);
  for (let t = 0; t < tries; t++) {
    const x = spec.cx + rng.range(-spec.rx, spec.rx);
    const z = spec.cz + rng.range(-spec.rz, spec.rz);
    const { u, v } = toLocal(x, z);
    const rr = spec.shape === 'box' ? Math.max(Math.abs(u) / L, Math.abs(v) / S) : Math.hypot(u / L, v / S);
    const edge = 1 + 0.18 * (edgeNoise(x, z) * 2 - 1) - rr; // > 0 inside the (wobbly) ellipse
    let dn = Math.min(1, Math.max(0, noise(x, z) * 1.4 - 0.2)) * Math.min(1, Math.max(0, edge / 0.3));
    if (spec.flank && spec.lanes?.length) {
      const dl = Math.min(...spec.lanes.map((l) => segDistXZ(l.points, x, z) - l.half));
      if (dl >= 0 && dl <= spec.flank.width && edge > 0) dn = Math.min(1, dn + spec.flank.boost);
    }
    // draw the clump's composition even when rejected (keeps the stream independent of the rules' outcome)
    const n = dn > 0.55 ? rng.int(2, 3) : dn > 0.25 ? rng.int(1, 3) : rng.int(1, 2);
    const ang = rng.range(0, 6.28);
    const scales = [rng.range(0.75, 1.0), rng.range(0.75, 1.0), rng.range(0.75, 1.0)].map((s0) => Math.round((s0 + 0.35 * dn) * 1000) / 1000);
    const thinRoll = spec.thin ? rng.next() : 1; // (drawn only for groves with view gaps: the valley's groves keep their stream)
    if (edge <= 0 || dn < 0.04) continue;
    if (spec.thin?.some((g) => Math.hypot(x - g.x, z - g.z) < g.r && thinRoll > g.keep)) continue;
    if (spec.heights) {
      const [h0, h1] = spec.heights;
      for (let i = 0; i < scales.length; i++) scales[i] = Math.round(((h0 + ((h1 - h0) * Math.min(1, Math.max(0, scales[i] - 0.75))) / 0.6) / DECOR_SIZE.bamboo.h) * 1000) / 1000;
    }
    if (spec.heightCap) {
      const cap = spec.heightCap(x, z) / DECOR_SIZE.bamboo.h;
      if (cap < 0.35) continue;
      for (let i = 0; i < scales.length; i++) scales[i] = Math.round(Math.min(scales[i], cap) * 1000) / 1000;
    }
    const spacing = B.spacing[1] - (B.spacing[1] - B.spacing[0]) * dn;
    const offs: [number, number][] = n === 1 ? [[0, 0]] : n === 2 ? [[-0.16, 0], [0.16, 0]] : [[0.19, 0], [-0.095, 0.165], [-0.095, -0.165]];
    const canes: Cane[] = offs.map(([ox, oz], i) => {
      const cx = x + ox * Math.cos(ang) - oz * Math.sin(ang);
      const cz = z + ox * Math.sin(ang) + oz * Math.cos(ang);
      return { x: Math.round(cx * 1000) / 1000, z: Math.round(cz * 1000) / 1000, r: trunkHalfWidth('bamboo', scales[i]), scale: scales[i] };
    });
    const R = Math.max(...canes.map((c) => Math.hypot(c.x - x, c.z - z) + c.r));
    // the footpaths stay cane-free (every cane's surface ≥ half the path width + 10 cm from the line), the clearings open
    const half = (c: Cane) => B.pathWidth / 2 + c.r + 0.1;
    const halfA = (c: Cane) => Math.max(spec.pathWidth ?? B.pathWidth, B.pathWidth) / 2 + c.r + 0.1;
    if (canes.some((c) => nearAA(c.x, c.z) < half(c) || nearP(c.x, c.z) < halfA(c))) continue;
    if (canes.some((c) => clearings.some((cl) => Math.hypot(c.x - cl.x, c.z - cl.z) < cl.r + 0.05))) continue;
    if (spec.lanes && canes.some((c) => spec.lanes!.some((l) => segDistXZ(l.points, c.x, c.z) < l.half))) continue;
    let ok = true;
    for (let i = -1; i <= 1 && ok; i++)
      for (let j = -1; j <= 1 && ok; j++)
        for (const ci of hash.get(`${Math.floor(x / 3) + i},${Math.floor(z / 3) + j}`) ?? []) {
          const o = clumps[ci];
          const d = Math.hypot(o.x - x, o.z - z);
          if (d < Math.max(spacing, B.spacing[0]) || canes.some((c) => o.canes.some((oc) => Math.hypot(oc.x - c.x, oc.z - c.z) < B.caneGap + 0.02))) {
            ok = false;
            break;
          }
        }
    if (!ok || !allowed(x, z, R) || crowded(canes)) continue;
    // clear of every solid already placed (other trees, structures): TREE.minGap
    const probe = box3(x - R, -1e4, z - R, x + R, 1e4, z + R);
    if (!b.clearOf(probe, TREE.minGap)) continue;
    hash.set(key(x, z), [...(hash.get(key(x, z)) ?? []), clumps.length]);
    for (const c of canes) {
      cellOf.set(ck(c.x, c.z), [...(cellOf.get(ck(c.x, c.z)) ?? []), placed.length]);
      placed.push({ x: c.x, z: c.z });
    }
    clumps.push({ x, z, R, group: firstGroup + clumps.length, canes });
  }
  // --- emit: one decor entry per cane (soft: no collider)
  for (const c of clumps)
    for (const cane of c.canes) {
      const y = b.th(cane.x, cane.z);
      b.decorAt('bamboo', cane.x, cane.z, { scale: cane.scale, yaw: rng.range(0, Math.PI * 2), y, tag: 'cane' });
    }
  return { spec, paths: spec.road ? [...(spec.paths ?? [])] : [along, across, ...(spec.paths ?? [])], clearings, clumps };
}

/**
 * The densest `w` × `w` square over a set of points (closed edges, any position): the maximum is reached by a square
 * with a point on its min-x edge and a point on its min-z edge, so only those are tested. Returns its count and corner.
 */
export function densestWindow(pts: { x: number; z: number }[], w: number): { n: number; x: number; z: number } {
  let best = { n: 0, x: 0, z: 0 };
  if (!pts.length) return best;
  const cell = new Map<string, number[]>();
  const k = (x: number, z: number) => `${Math.floor(x / w)},${Math.floor(z / w)}`;
  pts.forEach((p, i) => cell.set(k(p.x, p.z), [...(cell.get(k(p.x, p.z)) ?? []), i]));
  for (const p of pts) {
    // squares whose min-x edge is p.x: their points lie in p's cell column and the next
    const near: { x: number; z: number }[] = [];
    for (let a = 0; a <= 1; a++) for (let d = -1; d <= 1; d++) for (const i of cell.get(`${Math.floor(p.x / w) + a},${Math.floor(p.z / w) + d}`) ?? []) near.push(pts[i]);
    const inX = near.filter((q) => q.x >= p.x && q.x <= p.x + w);
    for (const q of inX) {
      if (q.z > p.z || q.z < p.z - w) continue; // the min-z edge on a point at or below p (p must be inside)
      let n = 0;
      for (const r of inX) if (r.z >= q.z && r.z <= q.z + w) n++;
      if (n > best.n) best = { n, x: p.x, z: q.z };
    }
  }
  return best;
}
