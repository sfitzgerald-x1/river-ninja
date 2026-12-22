// River queries with a spatial index (same nearest-segment semantics as core physics `riverSample`), and the
// deep-water hazard volumes built from the carved riverbed.
import type { Level, River } from '../core/contract';
import { box3, type Box3 } from '../core/math';
import { Heightfield } from '../core/terrain';

export interface RiverHit {
  dist: number;
  halfWidth: number;
  surfaceY: number;
}

const CELL = 16;

/**
 * Nearest-segment lookups on a river centreline, bucketed on a 16 m grid. For any point within `reach` of the
 * centreline the result equals core `riverSample` (same segment order and tie rule); farther points return null.
 */
export class RiverIndex {
  private grid = new Map<number, number[]>();
  readonly reach: number;

  constructor(
    readonly river: River,
    reach?: number,
  ) {
    const r = river;
    this.reach = reach ?? Math.max(...r.widths) / 2 + 4;
    for (let i = 0; i < r.points.length - 1; i++) {
      const a = r.points[i];
      const b = r.points[i + 1];
      const x0 = Math.floor((Math.min(a.x, b.x) - this.reach) / CELL);
      const x1 = Math.floor((Math.max(a.x, b.x) + this.reach) / CELL);
      const z0 = Math.floor((Math.min(a.y, b.y) - this.reach) / CELL);
      const z1 = Math.floor((Math.max(a.y, b.y) + this.reach) / CELL);
      for (let cx = x0; cx <= x1; cx++)
        for (let cz = z0; cz <= z1; cz++) {
          const k = (cx + 4096) * 8192 + (cz + 4096);
          let arr = this.grid.get(k);
          if (!arr) this.grid.set(k, (arr = []));
          arr.push(i);
        }
    }
  }

  sample(x: number, z: number): RiverHit | null {
    const segs = this.grid.get((Math.floor(x / CELL) + 4096) * 8192 + (Math.floor(z / CELL) + 4096));
    if (!segs) return null;
    const r = this.river;
    let best: RiverHit | null = null;
    for (const i of segs) {
      const a = r.points[i];
      const b = r.points[i + 1];
      const ex = b.x - a.x;
      const ez = b.y - a.y;
      const l2 = ex * ex + ez * ez || 1;
      const t = Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.y) * ez) / l2));
      const dist = Math.hypot(x - (a.x + ex * t), z - (a.y + ez * t));
      if (!best || dist < best.dist) best = { dist, halfWidth: (r.widths[i] + (r.widths[i + 1] - r.widths[i]) * t) / 2, surfaceY: r.surfaceY[i] + (r.surfaceY[i + 1] - r.surfaceY[i]) * t };
    }
    return best && best.dist <= this.reach ? best : null;
  }

  /** Water surface at x/z when inside the channel, else null. */
  surfaceAt(x: number, z: number): number | null {
    const s = this.sample(x, z);
    return s && s.dist <= s.halfWidth ? s.surfaceY : null;
  }
}

/** Depth bands (m of water above the feet). Source: tuning.ts MOVE.shallowDepth (0.8) and the 1.5 m deep-water rule. */
export const WADE_MAX = 0.8;
export const DEEP_MIN = 1.5;
/** Hazard ceiling below the local water surface: bodies with feet deeper than this touch the zone. Between the bands. */
export const HAZARD_CEILING = 1.05;
/** Body half-width (BODY_SIZE.player.radius). */
const BODY_RADIUS = 0.35;
/** Surface spread within a cell (m) above which the cell is split into SUB_CELL squares. */
const SURFACE_STEP = 0.4; // < 1.5 − HAZARD_CEILING = 0.45: deep bodies stay under the ceiling
const SUB_CELL = 0.5;

/**
 * Deep-water hazard volumes for one river: one box per terrain cell (merged into runs along each grid row) whose top
 * sits HAZARD_CEILING below the LOWEST local surface in that cell. A body standing in water shallower than WADE_MAX
 * never reaches a zone top; a body standing in water deeper than DEEP_MIN always does.
 */
export function deepWaterBoxes(river: River, hf: Heightfield, bounds: Box3, include: (x: number, z: number) => boolean = () => true): Box3[] {
  const idx = new RiverIndex(river);
  const d = hf.data;
  const half = d.cellSize / 2;
  const out: Box3[] = [];
  const hwMax = Math.max(...river.widths) / 2;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of river.points) {
    minX = Math.min(minX, p.x - hwMax);
    maxX = Math.max(maxX, p.x + hwMax);
    minZ = Math.min(minZ, p.y - hwMax);
    maxZ = Math.max(maxZ, p.y + hwMax);
  }
  const c0 = Math.max(0, Math.floor((Math.max(minX, bounds.min.x) - d.originX) / d.cellSize));
  const c1 = Math.min(d.cols - 1, Math.ceil((Math.min(maxX, bounds.max.x) - d.originX) / d.cellSize));
  const r0 = Math.max(0, Math.floor((Math.max(minZ, bounds.min.z) - d.originZ) / d.cellSize));
  const r1 = Math.min(d.rows - 1, Math.ceil((Math.min(maxZ, bounds.max.z) - d.originZ) / d.cellSize));
  const pad = BODY_RADIUS + 0.05; // a body centred up to this far outside a cell still overlaps it
  /** Surface / terrain extremes over a rectangle grown by the body radius. */
  const probe = (x: number, z: number, hx: number, hz: number) => {
    let sMin = Infinity;
    let sMax = -Infinity;
    let hMin = Infinity;
    const ox = [-hx - pad, -hx, 0, hx, hx + pad];
    const oz = [-hz - pad, -hz, 0, hz, hz + pad];
    for (const dx of ox)
      for (const dz of oz) {
        const s = idx.surfaceAt(x + dx, z + dz);
        if (s !== null) {
          sMin = Math.min(sMin, s);
          sMax = Math.max(sMax, s);
        }
        if (Math.abs(dx) <= hx && Math.abs(dz) <= hz) hMin = Math.min(hMin, hf.height(x + dx, z + dz));
      }
    return { sMin, sMax, hMin };
  };
  for (let r = r0; r <= r1; r++) {
    let run: { x0: number; x1: number; top: number; bottom: number } | null = null;
    const z = d.originZ + r * d.cellSize;
    const flush = () => {
      if (run) out.push(box3(run.x0, run.bottom, z - half, run.x1, run.top, z + half));
      run = null;
    };
    for (let c = c0; c <= c1; c++) {
      const x = d.originX + c * d.cellSize;
      const near = idx.sample(x, z);
      if (!near || near.dist > near.halfWidth + d.cellSize + pad || !include(x, z)) {
        flush();
        continue;
      }
      const p = probe(x, z, half, half);
      if (!(p.sMin < Infinity) || p.sMin - p.hMin <= HAZARD_CEILING + 0.02) {
        flush();
        continue;
      }
      if (p.sMax - p.sMin > SURFACE_STEP) {
        // the surface changes fast here (the foot of a fall): 0.5 m sub-cells, each with its own ceiling
        flush();
        const sub = SUB_CELL / 2;
        for (let sx = x - half + sub; sx < x + half; sx += SUB_CELL)
          for (let sz = z - half + sub; sz < z + half; sz += SUB_CELL) {
            const q = probe(sx, sz, sub, sub);
            if (!(q.sMin < Infinity) || q.sMin - q.hMin <= HAZARD_CEILING + 0.02) continue;
            out.push(box3(sx - sub, Math.floor(q.hMin - 1), sz - sub, sx + sub, Math.round((q.sMin - HAZARD_CEILING) * 1000) / 1000, sz + sub));
          }
        continue;
      }
      const top = Math.round((p.sMin - HAZARD_CEILING) * 1000) / 1000;
      const bottom = Math.floor(p.hMin - 1);
      if (run && Math.abs((run as { top: number }).top - top) <= 0.03) {
        const rr = run as { x0: number; x1: number; top: number; bottom: number };
        rr.x1 = x + half;
        rr.top = Math.min(rr.top, top);
        rr.bottom = Math.min(rr.bottom, bottom);
      } else {
        flush();
        run = { x0: x - half, x1: x + half, top, bottom };
      }
    }
    flush();
  }
  return mergeRows(out);
}

/** Merge boxes of consecutive rows with the same x extent and tops within 0.1 m (the lower top wins). */
function mergeRows(boxes: Box3[]): Box3[] {
  const out: Box3[] = [];
  const open = new Map<string, Box3>();
  for (const b of boxes) {
    const key = `${b.min.x}|${b.max.x}`;
    const o = open.get(key);
    if (o && Math.abs(o.max.z - b.min.z) < 1e-6 && Math.abs(o.max.y - b.max.y) <= 0.1) {
      o.max.z = b.max.z;
      o.max.y = Math.min(o.max.y, b.max.y);
      o.min.y = Math.min(o.min.y, b.min.y);
    } else {
      const c = box3(b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z);
      open.set(key, c);
      out.push(c);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------- the water data rule
/** Steepest water surface a river record may carry (degrees, per segment): a run, never a fall. */
export const RIVER_MAX_SLOPE = 10;
/** Deepest water any record may stand over (m): deeper = water hanging over a drop (a gorge, a fall's face). */
export const WATER_MAX_DEPTH = 3.5;

/** A fall's record — the captain's `Level.falls?: Fall[]` (branch captain/level-falls, same shape): `lip` = the centre of
 *  the upper water's surface at the edge, `foot` = the pool's surface below it, `dir` = the flow, `halfWidth` = half the
 *  falling sheet's width, `drop`. World Art draws the waterfall from it. */
export interface Fall {
  lip: { x: number; y: number; z: number };
  foot: { x: number; y: number; z: number };
  dir: { x: number; z: number };
  halfWidth: number;
  drop: number;
}
/** The typed shim for `Level.falls` until the contract on main carries it. */
export function withFalls(level: Level): Level & { falls?: Fall[] } {
  return level as Level & { falls?: Fall[] };
}

/**
 * NO RIBBON OVER AIR (the user's "floating river": the lead's rule, so a ribbon wider than its bed over a shelf edge
 * cannot hide from a centre-line test): along every water record, every 1 m, at its two EDGES (± its half-width) and at
 * each end cap's tip, the ground stands no more than 1.0 m under the surface — unless the point lies in another record's
 * water (a join), or in a fall's own ground (its curtain's footprint, grown 2 m, 3 m round its lip's line, or its plunge
 * pool — within 25 m of its foot, deep by design): those falls are named in `waived`. (The centre line is the data rule's: ≤ WATER_MAX_DEPTH + 0.3 under the surface.)
 */
export function ribbonProblems(level: Level, falls: readonly Fall[]): { problems: string[]; waived: string[] } {
  const hf = new Heightfield(level.terrain);
  const idx = level.rivers.map((r) => new RiverIndex(r));
  const frames = falls.map((f) => curtainFrame(f, level.rivers));
  const waived = new Set<string>();
  const fallAt = (x: number, z: number) => {
    for (let k = 0; k < falls.length; k++) {
      const f = falls[k];
      const a = (x - f.lip.x) * f.dir.x + (z - f.lip.z) * f.dir.z;
      const l = Math.abs((x - f.lip.x) * f.dir.z - (z - f.lip.z) * f.dir.x);
      if ((Math.abs(a) <= 3 && l <= f.halfWidth + 3) || frames[k].inCut(x, z, 2) || Math.hypot(x - f.foot.x, z - f.foot.z) <= 25) {
        waived.add(`fall (${f.lip.x.toFixed(1)}, ${f.lip.y.toFixed(1)}, ${f.lip.z.toFixed(1)})`);
        return true;
      }
    }
    return false;
  };
  const out: string[] = [];
  level.rivers.forEach((r, ri) => {
    const n = r.points.length;
    const check = (x: number, z: number, sy: number, what: string) => {
      const g = hf.height(x, z);
      if (sy - g <= 1.0) return;
      if (idx.some((ix, j) => {
        if (j === ri) return false;
        const k = ix.sample(x, z);
        return !!k && k.dist <= k.halfWidth;
      })) return;
      if (fallAt(x, z)) return;
      out.push(`water ${ri}: its ${what} at (${x.toFixed(1)}, ${z.toFixed(1)}) stands ${(sy - g).toFixed(2)} m over the ground`);
    };
    for (let k = 0; k + 1 < n; k++) {
      const a = r.points[k];
      const b = r.points[k + 1];
      const L = Math.hypot(b.x - a.x, b.y - a.y);
      if (L < 1e-6) continue;
      const nx = -(b.y - a.y) / L;
      const nz = (b.x - a.x) / L;
      for (let t = 0; t <= L + 1e-6; t += 1) {
        const u = Math.min(1, t / L);
        const sy = r.surfaceY[k] + (r.surfaceY[k + 1] - r.surfaceY[k]) * u;
        const hw = (r.widths[k] + (r.widths[k + 1] - r.widths[k]) * u) / 2;
        const cx = a.x + (b.x - a.x) * u;
        const cz = a.y + (b.y - a.y) * u;
        for (const sd of [-1, 1]) check(cx + nx * hw * sd, cz + nz * hw * sd, sy, 'edge');
      }
    }
    if (n >= 2) {
      for (const [e, o, k] of [[r.points[n - 1], r.points[n - 2], n - 1], [r.points[0], r.points[1], 0]] as const) {
        const L = Math.hypot(e.x - o.x, e.y - o.y) || 1;
        const hw = r.widths[k] / 2;
        check(e.x + ((e.x - o.x) / L) * hw, e.y + ((e.y - o.y) / L) * hw, r.surfaceY[k], 'end cap');
      }
    }
  });
  return { problems: out, waived: [...waived] };
}

/**
 * THE CURTAIN ON THE ROCK (the user: "the waterfall sits a bit off of the cliff … the water stream isnt levitating"): per
 * fall, across the curtain's width (its half-width − 0.2 m, every 0.5 m):
 *  - THE FACE: walking out along the fall's direction from 1 m behind its lip line, the ground first falls 1 m under the
 *    lip's surface within 0.3 m of the line — or, for a short drop, within the 2 m grid cell's own slope from the
 *    shelf (lip − 0.35) to the pool's bank (foot + 0.05): 2 × 0.65 / (drop − 0.4) + 0.05 m (0.64 m at 2.6 m, 0.98 m at
 *    1.8 m; 0.3 m from a drop of 5.2 m); in the curtain's outermost metre, where it meets its banks, 0.3 m more (the
 *    bank's own rock); a bed under the stream's own water is no face — reported per fall, never hidden; a fall left on its
 *    course (a brook's, under 4 m wide) is held to 1.5 m and its air is reported, not asserted;
 *  - NO AIR UNDER THE STREAM'S LAST METRES: from 3 m behind the line to it, ground not under water stands ≤ 0.65 m
 *    under the lip's surface (the curtain's top rolls over it: World Art's sheet), and under water the depth is the
 *    data rule's (≤ WATER_MAX_DEPTH + 0.3).
 */
export function lipProblems(level: Level, falls: readonly Fall[]): { fall: string; face: { worst: number; tol: number }; air: number; problems: string[] }[] {
  const hf = new Heightfield(level.terrain);
  const idx = level.rivers.map((r) => new RiverIndex(r));
  return falls.map((f) => {
    const ux = f.dir.x;
    const uz = f.dir.z;
    const P = (a: number, l: number) => ({ x: f.lip.x + ux * a - uz * l, z: f.lip.z + uz * a + ux * l });
    // (a fall left on its course — one whose plunge reach starts off its plumb foot: the grid cannot put a sheer face on
    // a diagonal line; its face is held to the grid cell's own diagonal, 1.5 m, and named in the report)
    const onGrid = Math.abs(ux) < 1e-9 || Math.abs(uz) < 1e-9;
    const tol = onGrid ? Math.max(0.3, (2 * 0.65) / Math.max(0.5, f.drop - 0.4) + 0.05) : 1.5;
    const problems: string[] = [];
    let worstFace = 0;
    let air = 0;
    const name = `fall (${f.lip.x.toFixed(1)}, ${f.lip.y.toFixed(1)}, ${f.lip.z.toFixed(1)}) drop ${f.drop.toFixed(1)}${onGrid ? '' : ' (on its course, off the grid)'}`;
    const wetAt = (x: number, z: number) =>
      idx.some((ix) => {
        const k = ix.sample(x, z);
        return !!k && k.dist <= k.halfWidth && Math.abs(k.surfaceY - f.lip.y) < 0.5;
      });
    for (let l = -(f.halfWidth - 0.2); l <= f.halfWidth - 0.2 + 1e-6; l += 0.5) {
      // (the curtain's outermost metre meets its banks: the bank's own rock may stand ≤ 0.3 m further out)
      const tl = Math.abs(l) > f.halfWidth - 1 ? tol + 0.3 : tol;
      let face = NaN;
      for (let a = -1; a <= 3; a += 0.02) {
        const p = P(a, l);
        if (wetAt(p.x, p.z)) continue; // (a bed under the stream's own water is no face: the sheet starts at the water)
        if (hf.height(p.x, p.z) < f.lip.y - 1) {
          face = a;
          break;
        }
      }
      const dev = isNaN(face) ? Infinity : Math.abs(face);
      if (dev > worstFace) worstFace = dev;
      if (dev > tl) problems.push(`${name}: the face ${isNaN(face) ? 'nowhere within 3 m' : `${face.toFixed(2)} m`} off the curtain's line at ${l.toFixed(1)} m across`);
      for (let a = -3; a <= 0; a += 0.25) {
        const p = P(a, l);
        const g = hf.height(p.x, p.z);
        const wet = wetAt(p.x, p.z);
        const gap = f.lip.y - g - (wet ? WATER_MAX_DEPTH : 0.35);
        if (gap > air) air = gap;
        if (gap > 0.3 && onGrid) problems.push(`${name}: ${gap.toFixed(2)} m of air under the stream ${(-a).toFixed(2)} m behind the line at ${l.toFixed(1)} m across`);
      }
    }
    return { fall: name, face: { worst: +worstFace.toFixed(2), tol: +tol.toFixed(2) }, air: +air.toFixed(2), problems };
  });
}

/**
 * THE WATER DATA RULE (the user: "make sure the river isnt folding like this"): the renderer draws one ribbon per
 * `Level.rivers` entry and core's water queries read the same entries, so a surface interpolated across a fall is a
 * tilted sheet in both. Checks, per level:
 *  - every flowing record: each segment's surface slope ≤ RIVER_MAX_SLOPE and never rising downstream;
 *  - still water (flow 0) is flat;
 *  - no two records overlap in plan (each with its round end caps: core clamps to the end points) at different heights
 *    (> 0.25 m apart);
 *  - no water over a drop: under every record the ground lies ≤ WATER_MAX_DEPTH (+ 0.3) below its surface;
 *  - with `falls` (`Level.falls`): every boundary between consecutive flowing records with a height change has exactly one record
 *    whose lip is within the upper reach's half-width + 1 m of its end and within 0.5 m of its surface, whose foot is
 *    within the lower reach's half-width + 2.5 m of its start and within 0.5 m of its surface; lip → foot ≤ 2.5 m
 *    across (near-vertical); halfWidth ≤ the upper reach's half-width. A flowing record's end that is no fall's lip lies within
 *    12 m of the level's edge (or in still water).
 */
export function validateWater(level: Level, waterfalls?: readonly Fall[]): string[] {
  const out: string[] = [];
  const tan = Math.tan((RIVER_MAX_SLOPE * Math.PI) / 180);
  const rv = level.rivers;
  rv.forEach((r, i) => {
    const n = r.points.length;
    if (r.widths.length !== n || r.surfaceY.length !== n) return;
    if (r.flow === 0) {
      if (r.surfaceY.some((y) => Math.abs(y - r.surfaceY[0]) > 1e-6)) out.push(`water ${i}: still water is not flat`);
      return;
    }
    for (let k = 0; k + 1 < n; k++) {
      const L = Math.hypot(r.points[k + 1].x - r.points[k].x, r.points[k + 1].y - r.points[k].y);
      const d = r.surfaceY[k + 1] - r.surfaceY[k];
      if (d > 1e-6) out.push(`water ${i}: the surface rises ${d.toFixed(2)} m downstream at (${r.points[k + 1].x.toFixed(1)}, ${r.points[k + 1].y.toFixed(1)})`);
      if (Math.abs(d) > tan * L + 1e-6) out.push(`water ${i}: a ${((Math.atan2(Math.abs(d), L) * 180) / Math.PI).toFixed(0)}° surface at (${r.points[k].x.toFixed(1)}, ${r.points[k].y.toFixed(1)}) — a fall folded into a record (max ${RIVER_MAX_SLOPE}°)`);
    }
  });
  // overlaps in plan at different heights
  const idx = rv.map((r) => new RiverIndex(r, Math.max(...r.widths) / 2 + 1));
  const bb = rv.map((r) => {
    const hw = Math.max(...r.widths) / 2;
    return { x0: Math.min(...r.points.map((p) => p.x)) - hw, x1: Math.max(...r.points.map((p) => p.x)) + hw, z0: Math.min(...r.points.map((p) => p.y)) - hw, z1: Math.max(...r.points.map((p) => p.y)) + hw };
  });
  for (let a = 0; a < rv.length; a++)
    for (let b = a + 1; b < rv.length; b++) {
      const x0 = Math.max(bb[a].x0, bb[b].x0);
      const x1 = Math.min(bb[a].x1, bb[b].x1);
      const z0 = Math.max(bb[a].z0, bb[b].z0);
      const z1 = Math.min(bb[a].z1, bb[b].z1);
      if (x0 > x1 || z0 > z1) continue;
      let hit: string | null = null;
      for (let x = x0; x <= x1 && !hit; x += 1)
        for (let z = z0; z <= z1 && !hit; z += 1) {
          const sa = idx[a].sample(x, z);
          const sb = idx[b].sample(x, z);
          if (sa && sb && sa.dist <= sa.halfWidth && sb.dist <= sb.halfWidth && Math.abs(sa.surfaceY - sb.surfaceY) > 0.25) hit = `water ${a} (${sa.surfaceY.toFixed(1)}) and water ${b} (${sb.surfaceY.toFixed(1)}) overlap at (${x.toFixed(1)}, ${z.toFixed(1)})`;
        }
      if (hit) out.push(hit);
    }
  // no water over a drop: under every record (end caps included) the ground is ≤ WATER_MAX_DEPTH below its surface
  const hfd = level.terrain ? new Heightfield(level.terrain) : null;
  if (hfd) rv.forEach((r, i) => {
    const ix = idx[i];
    let hit: string | null = null;
    for (let x = bb[i].x0; x <= bb[i].x1 && !hit; x += 1)
      for (let z = bb[i].z0; z <= bb[i].z1 && !hit; z += 1) {
        const k = ix.sample(x, z);
        if (!k || k.dist > k.halfWidth) continue;
        const d = k.surfaceY - hfd.height(x, z);
        if (d > WATER_MAX_DEPTH + 0.3) hit = `water ${i}: ${d.toFixed(1)} m of water over (${x.toFixed(1)}, ${z.toFixed(1)}) — water hanging over a drop (≤ ${WATER_MAX_DEPTH})`;
      }
    if (hit) out.push(hit);
  });
  if (waterfalls) {
    const flowing = rv.map((r, i) => ({ r, i })).filter((q) => q.r.flow > 0);
    const still = rv.filter((r) => r.flow === 0).map((r) => new RiverIndex(r));
    const used = new Set<number>();
    for (const { r, i } of flowing) {
      const n = r.points.length;
      const end = { x: r.points[n - 1].x, z: r.points[n - 1].y, y: r.surfaceY[n - 1], hw: r.widths[n - 1] / 2 };
      const wi = waterfalls.findIndex((w) => Math.hypot(w.lip.x - end.x, w.lip.z - end.z) <= end.hw + 1);
      if (wi < 0) {
        const B = level.bounds;
        const edge = Math.min(end.x - B.min.x, B.max.x - end.x, end.z - B.min.z, B.max.z - end.z);
        // (or a JOIN: a tributary ending inside another flowing record's water at its level, ± 2 cm)
        const joins = idx.some((o, j) => {
          if (j === i || rv[j].flow === 0) return false;
          const k = o.sample(end.x, end.z);
          return !!k && k.dist <= k.halfWidth && Math.abs(k.surfaceY - end.y) <= 0.02;
        });
        if (edge > 12 && !joins && !still.some((s) => s.surfaceAt(end.x, end.z) !== null)) out.push(`water ${i}: ends at (${end.x.toFixed(1)}, ${end.z.toFixed(1)}) — neither a fall's lip, a join nor the level's edge`);
        continue;
      }
      used.add(wi);
      const w = waterfalls[wi];
      if (Math.abs(w.lip.y - end.y) > 0.5) out.push(`waterfall ${wi}: lip ${w.lip.y.toFixed(2)} vs the upper reach's end ${end.y.toFixed(2)}`);
      if (w.halfWidth > r.widths[n - 1] / 2 + 1e-6) out.push(`waterfall ${wi}: ${w.halfWidth * 2} m wide, wider than its river (${r.widths[n - 1]} m)`);
      if (Math.hypot(w.foot.x - w.lip.x, w.foot.z - w.lip.z) > 2.5) out.push(`waterfall ${wi}: lip → foot ${Math.hypot(w.foot.x - w.lip.x, w.foot.z - w.lip.z).toFixed(1)} m across (≤ 2.5: near-vertical)`);
      const next = flowing.find((q) => q.r !== r && Math.hypot(q.r.points[0].x - w.foot.x, q.r.points[0].y - w.foot.z) <= q.r.widths[0] / 2 + 2.5);
      if (!next) out.push(`waterfall ${wi}: no reach starts in its pool at (${w.foot.x.toFixed(1)}, ${w.foot.z.toFixed(1)})`);
      else if (Math.abs(next.r.surfaceY[0] - w.foot.y) > 0.5) out.push(`waterfall ${wi}: foot ${w.foot.y.toFixed(2)} vs the pool reach's start ${next.r.surfaceY[0].toFixed(2)}`);
    }
    // (a fall fed by STILL water — the pond's spill: its lip on the pond's edge at the pond's level, a reach starting in
    // its pool)
    waterfalls.forEach((w, k) => {
      if (used.has(k)) return;
      const fed = rv.find((r) => r.flow === 0 && new RiverIndex(r).surfaceAt(w.lip.x, w.lip.z) !== null);
      if (!fed) {
        out.push(`waterfall ${k}: no reach ends at its lip`);
        return;
      }
      if (Math.abs(fed.surfaceY[0] - w.lip.y) > 0.5) out.push(`waterfall ${k}: lip ${w.lip.y.toFixed(2)} vs the still water's ${fed.surfaceY[0].toFixed(2)}`);
      const next = flowing.find((q) => Math.hypot(q.r.points[0].x - w.foot.x, q.r.points[0].y - w.foot.z) <= q.r.widths[0] / 2 + 2.5);
      if (!next) out.push(`waterfall ${k}: no reach starts in its pool at (${w.foot.x.toFixed(1)}, ${w.foot.z.toFixed(1)})`);
    });
  }
  return out;
}

/** The steepest segment of any flowing record (degrees) — the report's number. */
export function maxRiverSlope(level: Level): number {
  let m = 0;
  for (const r of level.rivers)
    if (r.flow > 0)
      for (let k = 0; k + 1 < r.points.length; k++) {
        const L = Math.hypot(r.points[k + 1].x - r.points[k].x, r.points[k + 1].y - r.points[k].y);
        m = Math.max(m, (Math.atan2(Math.abs(r.surfaceY[k + 1] - r.surfaceY[k]), L) * 180) / Math.PI);
      }
  return m;
}

/** The motor's water-run tolerances, until the movement coder's measured numbers land (the stricter wins). */
export const WATER_RUN = {
  /** A kerb: a surface step (m) between two samples 0.25 m apart that differs from the steps either side of it (the
   *  level's target; the motor follows ≤ 0.15 m at a join and ≤ 20 % slope within a record — the movement coder). */
  kerb: 0.02,
  /** Nothing within this (m) under the surface where a run passes or starts (a bar, a bank lip). */
  hidden: 0.3,
  /** A bank a runner leaves or enters: a step ≤ this (m) … */
  step: 0.34,
  /** … or a ramp ≤ this (°) … */
  rampDeg: 25,
  /** … or a clear drop of at least this (m): nothing in between (an ambiguous lip catches the feet). */
  drop: 1,
} as const;

/**
 * BOUNDARY WATER (the lead, 18:51): a submerged zone does not stop a water-runner (a skim tests the standing body), so
 * PLAYABLE water carries no zone, and a 'deepWater' zone that exists is a BOUNDARY: tagged with its reason, its top
 * ≥ 0.5 m above the surface over its whole footprint, spanning the water bank to bank (no runnable strip beside it).
 * It stays within `BOUNDARY_OVER` m of the surface unless it is a crossing's curtain (`Crossing.curtain`; the lead, 2026-12-22).
 */
export const BOUNDARY_OVER = 3;
export function boundaryZoneProblems(level: Level, waterAt: (x: number, z: number) => { surfaceY: number } | null): string[] {
  const out: string[] = [];
  const zones = level.zones.filter((z) => z.kind === 'deepWater');
  const sameBox = (a: Box3, b: Box3) => (['x', 'y', 'z'] as const).every((k) => a.min[k] === b.min[k] && a.max[k] === b.max[k]);
  const curtains = (level.crossings ?? []).flatMap((c) => (c.curtain ? [c.curtain] : []));
  for (const c of level.crossings ?? []) if (c.curtain && !zones.some((z) => sameBox(z.box, c.curtain!))) out.push(`crossing ${c.id}: no deepWater zone with its curtain's box`);
  const inZone = (x: number, z: number) => zones.some((q) => x >= q.box.min.x && x <= q.box.max.x && z >= q.box.min.z && z <= q.box.max.z);
  for (const zn of zones) {
    const B = zn.box;
    if (!zn.tag) out.push(`zone ${zn.id}: a deepWater zone without its reason (tag)`);
    let low = Infinity;
    let high = -Infinity;
    for (let x = B.min.x; x <= B.max.x + 1e-6; x += Math.max(0.5, (B.max.x - B.min.x) / 8))
      for (let z = B.min.z; z <= B.max.z + 1e-6; z += Math.max(0.5, (B.max.z - B.min.z) / 8)) {
        const w = waterAt(x, z);
        if (w) (low = Math.min(low, B.max.y - w.surfaceY)), (high = Math.max(high, B.max.y - w.surfaceY));
      }
    // (a sheet of it standing in the air is a crossing's curtain, and the crossing's record says so)
    if (high > BOUNDARY_OVER && !curtains.some((c) => sameBox(c, B))) out.push(`zone ${zn.id} (${zn.tag ?? '?'}): its top ${high.toFixed(1)} m above the water, and it is no crossing's curtain (at most ${BOUNDARY_OVER} m else)`);
    if (low < 0.5) out.push(`zone ${zn.id} (${zn.tag ?? '?'}): its top only ${low.toFixed(2)} m above the surface (a boundary reaches ≥ 0.5 m above it)`);
    // bank to bank: 0.75 m outside the box on each SIDE (across the flow) is dry or another boundary zone — its upstream
    // and downstream ends meet the water it bounds (the flow there: the nearest record's segment)
    const cx = (B.min.x + B.max.x) / 2;
    const cz = (B.min.z + B.max.z) / 2;
    let fd = { x: 0, z: 1 };
    let best = Infinity;
    for (const rv of level.rivers)
      for (let k = 0; k + 1 < rv.points.length; k++) {
        const a = rv.points[k];
        const c = rv.points[k + 1];
        const ex = c.x - a.x;
        const ez = c.y - a.y;
        const L2 = ex * ex + ez * ez || 1;
        const t = Math.max(0, Math.min(1, ((cx - a.x) * ex + (cz - a.y) * ez) / L2));
        const d = Math.hypot(a.x + ex * t - cx, a.y + ez * t - cz);
        if (d < best) {
          best = d;
          const L = Math.sqrt(L2);
          fd = { x: ex / L, z: ez / L };
        }
      }
    const strip: string[] = [];
    const sx = Math.max(0.5, (B.max.x - B.min.x) / 8);
    const sz = Math.max(0.5, (B.max.z - B.min.z) / 8);
    // (a side whose outward normal runs along the flow — |n·flow| > 0.7 — is an end)
    if (Math.abs(fd.z) <= 0.7)
      for (let x = B.min.x; x <= B.max.x + 1e-6; x += sx)
        for (const z of [B.min.z - 0.75, B.max.z + 0.75]) if (waterAt(x, z) && !inZone(x, z)) strip.push(`(${x.toFixed(1)}, ${z.toFixed(1)})`);
    if (Math.abs(fd.x) <= 0.7)
      for (let z = B.min.z; z <= B.max.z + 1e-6; z += sz)
        for (const x of [B.min.x - 0.75, B.max.x + 0.75]) if (waterAt(x, z) && !inZone(x, z)) strip.push(`(${x.toFixed(1)}, ${z.toFixed(1)})`);
    // (a strip where the boundary's water runs on beyond the level's edge is no strip)
    const inside = strip.filter((t) => {
      const [x, z] = t.slice(1, -1).split(', ').map(Number);
      const b = level.bounds;
      return x > b.min.x + 1 && x < b.max.x - 1 && z > b.min.z + 1 && z < b.max.z - 1;
    });
    if (inside.length) out.push(`zone ${zn.id} (${zn.tag ?? '?'}): runnable water beside it at ${inside.slice(0, 4).join(', ')} (a boundary spans the water bank to bank)`);
  }
  return out;
}

/**
 * WATER IS SMOOTH TO RUN ON (the user, 18:09: "make sure all water is smooth for when running on it"; the lead's rule):
 * what the motor samples — core's `PhysicsWorld.waterAt`, the first record that covers a point with water over its ground —
 * checked on a 0.25 m grid over every record, and across every record every 2 m:
 *  1. CONTINUITY: no KERB — a step between two neighbouring wet samples larger than WATER_RUN.kerb that differs by more
 *     than WATER_RUN.kerb from the steps on both sides of it (a riffle's even slope is no kerb, a seam, a sawtooth or a
 *     lip is) — except within 3 m of a declared fall's lip or foot: only a declared fall ends a run;
 *  2. NOTHING HIDDEN: across a record, from its deepest point out to either bank the bed never rises and falls again
 *     within WATER_RUN.hidden of the surface (a bar or a bank lip under the water), and no rock solid's top lies within
 *     (0, WATER_RUN.hidden] under the surface it stands in (stepping stones stand above it);
 *  3. BANKS: where the water ends, the ground within 2 m beyond it is a step (≤ WATER_RUN.step at 0.5 m), a ramp
 *     (≤ tan WATER_RUN.rampDeg × 1 m at 1 m) or a clear drop (≥ WATER_RUN.drop within 2 m) — never an ambiguous lip.
 * Returns problems, the worst first per rule (at most 40).
 */
export function waterRunProblems(level: Level, waterAt: (x: number, z: number) => { surfaceY: number; depth: number; river: River } | null, ground: (x: number, z: number) => number, falls: readonly Fall[] = []): string[] {
  const out: string[] = [];
  const nearFall = (x: number, z: number) => falls.some((f) => Math.hypot(f.lip.x - x, f.lip.z - z) < 3 || Math.hypot(f.foot.x - x, f.foot.z - z) < 3);
  const h = 0.25;
  // 1. kerbs, along x and along z
  let kerbs = 0;
  const kerbAt: string[] = [];
  const kerbCells = new Set<number>();
  for (const rv of level.rivers) {
    let x0 = Infinity;
    let z0 = Infinity;
    let x1 = -Infinity;
    let z1 = -Infinity;
    for (const [k, p] of rv.points.entries()) {
      const w = rv.widths[k] / 2 + 1;
      x0 = Math.min(x0, p.x - w);
      x1 = Math.max(x1, p.x + w);
      z0 = Math.min(z0, p.y - w);
      z1 = Math.max(z1, p.y + w);
    }
    for (const axis of [0, 1]) {
      const [a0, a1, b0, b1] = axis === 0 ? [x0, x1, z0, z1] : [z0, z1, x0, x1];
      for (let b = Math.floor(b0 / h) * h; b <= b1; b += h) {
        const ys: (number | null)[] = [];
        for (let a = Math.floor(a0 / h) * h; a <= a1; a += h) {
          const [x, z] = axis === 0 ? [a, b] : [b, a];
          const w = nearFall(x, z) ? null : waterAt(x, z);
          ys.push(w && w.river === rv ? w.surfaceY : w ? w.surfaceY : null);
        }
        for (let k = 1; k + 2 < ys.length; k++) {
          const [p, q, r, s] = [ys[k - 1], ys[k], ys[k + 1], ys[k + 2]];
          if (q === null || r === null) continue;
          const d = r - q;
          if (Math.abs(d) <= WATER_RUN.kerb) continue;
          const dp = p === null ? 0 : q - p;
          const dn = s === null ? 0 : s - r;
          if (Math.abs(d - dp) > WATER_RUN.kerb && Math.abs(d - dn) > WATER_RUN.kerb) {
            kerbs++;
            const a = Math.floor(a0 / h) * h + k * h;
            const [x, z] = axis === 0 ? [a, b] : [b, a];
            const cell = Math.floor(x / 4) * 100000 + Math.floor(z / 4);
            if (!kerbCells.has(cell) && kerbAt.length < 8) kerbAt.push(`(${x.toFixed(2)}, ${z.toFixed(2)}) ${q.toFixed(3)}→${r.toFixed(3)}`);
            kerbCells.add(cell);
          }
        }
      }
    }
  }
  if (kerbs) out.push(`water: ${kerbs} kerb(s) in ${kerbCells.size} 4 m cell(s) on the surface a runner meets (> ${WATER_RUN.kerb} m, not a riffle's slope, not at a declared fall): ${kerbAt.join(', ')}`);
  // 2 + 3. cross-sections every 2 m along every record
  let hidden = 0;
  let lips = 0;
  const hiddenAt: string[] = [];
  const lipAt: string[] = [];
  for (const rv of level.rivers) {
    for (let k = 0; k + 1 < rv.points.length; k++) {
      const A = rv.points[k];
      const B = rv.points[k + 1];
      const L = Math.hypot(B.x - A.x, B.y - A.y);
      if (L < 1e-6) continue;
      const ux = (B.x - A.x) / L;
      const uz = (B.y - A.y) / L;
      for (let t = 0; t < L; t += 2) {
        const cx = A.x + ux * t;
        const cz = A.y + uz * t;
        if (nearFall(cx, cz)) continue;
        const hw = (rv.widths[k] + (rv.widths[k + 1] - rv.widths[k]) * (t / L)) / 2;
        for (const side of [-1, 1]) {
          // out from the centre to the bank: the bed (depth) never rises then falls again within `hidden` of the surface
          let minDepth = Infinity;
          let lastWet: { d: number; y: number } | null = null;
          let u = 0;
          for (; u <= hw + 3; u += h) {
            const x = cx - uz * u * side;
            const z = cz + ux * u * side;
            const w = waterAt(x, z);
            if (!w || w.river !== rv) break;
            if (w.depth < minDepth) minDepth = w.depth;
            else if (minDepth < WATER_RUN.hidden && w.depth > minDepth + 0.05) {
              hidden++;
              if (hiddenAt.length < 6) hiddenAt.push(`(${x.toFixed(1)}, ${z.toFixed(1)}) a bar ${minDepth.toFixed(2)} m under`);
              break;
            }
            lastWet = { d: u, y: w.surfaceY };
          }
          if (!lastWet) continue;
          // the bank beyond the water's edge
          const at = (dd: number) => {
            const x = cx - uz * (lastWet!.d + dd) * side;
            const z = cz + ux * (lastWet!.d + dd) * side;
            const w = waterAt(x, z);
            return w ? null : ground(x, z) - lastWet!.y;
          };
          const h05 = at(0.5);
          const h1 = at(1);
          const hmax = Math.max(...[0.5, 1, 1.5, 2].map((dd) => at(dd) ?? -Infinity));
          if (h05 === null || h1 === null) continue; // (more water beyond: another record's)
          const stepOk = h05 <= WATER_RUN.step && h1 <= WATER_RUN.step + Math.tan((WATER_RUN.rampDeg * Math.PI) / 180) * 0.5;
          const rampOk = h1 <= Math.tan((WATER_RUN.rampDeg * Math.PI) / 180) * 1 + 0.02;
          const dropOk = hmax >= WATER_RUN.drop;
          if (!stepOk && !rampOk && !dropOk) {
            lips++;
            if (lipAt.length < 6) lipAt.push(`(${(cx - uz * (lastWet.d + 0.5) * side).toFixed(1)}, ${(cz + ux * (lastWet.d + 0.5) * side).toFixed(1)}) +${h05.toFixed(2)} / +${h1.toFixed(2)} / max +${hmax.toFixed(2)}`);
          }
        }
      }
    }
  }
  if (hidden) out.push(`water: ${hidden} bar(s) or lip(s) within ${WATER_RUN.hidden} m under the surface: ${hiddenAt.join(', ')}`);
  if (lips) out.push(`water: ${lips} ambiguous bank lip(s) (not a step ≤ ${WATER_RUN.step} m, a ramp ≤ ${WATER_RUN.rampDeg}° or a drop ≥ ${WATER_RUN.drop} m): ${lipAt.join(', ')}`);
  // NO SOLID STANDS UP OUT OF WATER A RUNNER USES (the movement coder's diagnosis: a runner mantles onto it): no solid
  // (but a stepping stone — a crossing, not a run) with its top above the surface over water, or within 1 m of a mouth or
  // a join (a record's end); a top under the surface is run over. A declared fall ends a run: its rock work (within 4 m
  // of its lip or foot) is its own
  // (a record's end at a declared fall is the fall, not a join; the fall's own rock work — its climbing rocks, its pool's
  // rim — stands within 14 m of its foot, where a run has ended)
  const atFall = (x: number, z: number, r: number) => falls.some((f) => Math.hypot(f.lip.x - x, f.lip.z - z) < r || Math.hypot(f.foot.x - x, f.foot.z - z) < r);
  // (an end is a MOUTH or a JOIN only where it meets other water: a source up a hanging valley, or a still record's own
  // ring closing on itself, is no join)
  const flowIdx = level.rivers.map((rv) => new RiverIndex(rv, 8));
  const ends = level.rivers
    .flatMap((rv, k) =>
      rv.flow === 0
        ? []
        : [{ ...rv.points[0], r: rv.widths[0] / 2, k }, { ...rv.points[rv.points.length - 1], r: rv.widths[rv.widths.length - 1] / 2, k }],
    )
    .filter((e) => !atFall(e.x, e.y, 3))
    .filter((e) =>
      flowIdx.some((o, j) => {
        if (j === e.k) return false;
        const h = o.sample(e.x, e.y);
        return !!h && h.dist <= h.halfWidth + 2;
      }),
    );
  const sub: string[] = [];
  for (const s of level.solids) {
    if (s.tag === 'stepping-stone' || s.tag === 'seal') continue;
    const B = s.box;
    const cx0 = (B.min.x + B.max.x) / 2;
    const cz0 = (B.min.z + B.max.z) / 2;
    if (atFall(cx0, cz0, 14)) continue;
    const m = ends.some((e) => Math.hypot(e.x - cx0, e.y - cz0) < e.r + 3) ? 1 : 0;
    let wet: { surfaceY: number } | null = null;
    for (const [qx, qz] of [[cx0, cz0], [B.min.x - m, B.min.z - m], [B.max.x + m, B.min.z - m], [B.min.x - m, B.max.z + m], [B.max.x + m, B.max.z + m]]) {
      const w = waterAt(qx, qz);
      if (w && (!wet || w.surfaceY > wet.surfaceY)) wet = w;
    }
    if (!wet || B.max.y <= wet.surfaceY + 0.05 || B.min.y > wet.surfaceY + 2.5) continue;
    sub.push(`solid ${s.id} ${s.tag ?? s.material} (${((B.min.x + B.max.x) / 2).toFixed(1)}, ${((B.min.z + B.max.z) / 2).toFixed(1)}) top +${(B.max.y - wet.surfaceY).toFixed(2)} m`);
  }
  if (sub.length) out.push(`water: ${sub.length} solid(s) standing up out of (or within 1 m of) runnable water: ${sub.slice(0, 8).join(', ')}`);
  return out;
}

/**
 * WATER AT ITS EDGE (the lead, from the movement coder's A2 trace): (a) a WALL — a terrain vertex within 1 m outside a
 * record's water line, under no other water, standing more than 0.05 m BELOW that water's surface (a fall's face
 * excepted) — is a problem; (b) DEEP EDGES — vertices within 1 m inside the line deeper than 0.3 m — are counted (a
 * reported number, not a rule).
 */
export function waterEdgeProblems(level: Level, falls: readonly Fall[] = []): { walls: string[]; deepEdges: number } {
  const t = level.terrain;
  const idx = level.rivers.map((r) => new RiverIndex(r));
  // (a fall's curtain footprint is its drop, not a bank: the sheet as World Art draws it, to where it lands)
  const curtains = new Map(falls.map((f) => [f, curtainFrame(f, level.rivers)] as const));
  const walls: string[] = [];
  let deepEdges = 0;
  const seen = new Set<number>();
  level.rivers.forEach((rv, k) => {
    const hw = Math.max(...rv.widths) / 2;
    const xs = rv.points.map((q) => q.x);
    const zs = rv.points.map((q) => q.y);
    const c0 = Math.max(0, Math.floor((Math.min(...xs) - hw - 2 - t.originX) / t.cellSize));
    const c1 = Math.min(t.cols - 1, Math.ceil((Math.max(...xs) + hw + 2 - t.originX) / t.cellSize));
    const r0 = Math.max(0, Math.floor((Math.min(...zs) - hw - 2 - t.originZ) / t.cellSize));
    const r1 = Math.min(t.rows - 1, Math.ceil((Math.max(...zs) + hw + 2 - t.originZ) / t.cellSize));
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) {
        const x = t.originX + c * t.cellSize;
        const z = t.originZ + r * t.cellSize;
        const h = idx[k].sample(x, z);
        if (!h) continue;
        const g = t.heights[r * t.cols + c];
        if (h.dist > h.halfWidth && h.dist <= h.halfWidth + 1) {
          if (g >= h.surfaceY - 0.05) continue;
          if (idx.some((o) => { const q = o.sample(x, z); return !!q && q.dist <= q.halfWidth; })) continue;
          if (falls.some((f) => {
            const a = (x - f.lip.x) * f.dir.x + (z - f.lip.z) * f.dir.z;
            const lat = Math.abs((x - f.lip.x) * f.dir.z - (z - f.lip.z) * f.dir.x);
            // (and its lip's shelf — the stream's last metres over rock to the curtain's line, `lipShelf`, which World Art's
            // sheet covers from the stream's end to the line: the user's levitating waterfall)
            return (a > -1.5 && a < Math.hypot(f.foot.x - f.lip.x, f.foot.z - f.lip.z) + 1 && lat < f.halfWidth + 2) || (a >= -4.1 && a <= 0.1 && lat <= f.halfWidth + Math.min(2.2, 0.6 * f.halfWidth) + 0.1) || curtains.get(f)!.inFoot(x, z, 2);
          })) continue;
          if (walls.length < 12) walls.push(`water ${k}: ground (${x}, ${z}) ${g.toFixed(2)} is ${(h.surfaceY - g).toFixed(2)} m under the water beside it (${h.surfaceY.toFixed(2)})`);
          else walls.push('');
        } else if (h.dist <= h.halfWidth && h.dist > h.halfWidth - 1 && h.surfaceY - g > 0.3 && !seen.has(r * t.cols + c)) {
          seen.add(r * t.cols + c);
          deepEdges++;
        }
      }
  });
  // (and the ground itself, sampled 1 m outside the water line every metre along each record — the movement coder's
  // measure: the player's foot 1 m out — no more than 0.1 m under the water beside it; the bilinear ground between a
  // wet vertex and a dry one)
  const hf = new Heightfield(t);
  level.rivers.forEach((rv, k) => {
    for (let j = 0; j + 1 < rv.points.length; j++) {
      const a = rv.points[j];
      const b = rv.points[j + 1];
      const L = Math.hypot(b.x - a.x, b.y - a.y);
      if (L < 1e-6) continue;
      const nx = -(b.y - a.y) / L;
      const nz = (b.x - a.x) / L;
      for (let s = 0; s <= L; s += 1) {
        const t2 = s / L;
        const cx = a.x + (b.x - a.x) * t2;
        const cz = a.y + (b.y - a.y) * t2;
        const hw = (rv.widths[j] + (rv.widths[j + 1] - rv.widths[j]) * t2) / 2;
        const sY = rv.surfaceY[j] + (rv.surfaceY[j + 1] - rv.surfaceY[j]) * t2;
        for (const sd of [-1, 1]) {
          const x = cx + nx * (hw + 1) * sd;
          const z = cz + nz * (hw + 1) * sd;
          if (idx.some((o) => { const q = o.sample(x, z); return !!q && q.dist <= q.halfWidth; })) continue;
          // (a CONFLUENCE's corner: within a grid cell of another record's water line the bilinear ground blends the two
          // shallow margins — both banks of the corner are water's edge, not a bank a runner steps out onto)
          if (idx.some((o, j) => { if (j === k) return false; const q = o.sample(x, z); return !!q && q.dist <= q.halfWidth + 2; })) continue;
          if (falls.some((f) => {
            const aa = (x - f.lip.x) * f.dir.x + (z - f.lip.z) * f.dir.z;
            const lat = Math.abs((x - f.lip.x) * f.dir.z - (z - f.lip.z) * f.dir.x);
            // (within a grid cell of the footprint: the bilinear ground there blends the lip's dry edge into the drop)
            const cf = curtains.get(f)!;
            // (the plunge cut takes a full cell beside the sheet: its band, grown by that cell, is the fall's drop too)
            const near = [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]].some(([ox, oz]) => cf.inFoot(x + ox, z + oz, 2));
            return (aa > -1.5 - f.halfWidth && aa < Math.hypot(f.foot.x - f.lip.x, f.foot.z - f.lip.z) + 1 && lat < f.halfWidth + 3) || near;
          })) continue;
          const g = hf.height(x, z);
          // (0.15 m: the motor follows a step that small — the movement coder's join tolerance — and the bilinear ground
          // between a wet vertex and a dry one never meets the line exactly)
          if (g < sY - 0.155) walls.push(walls.length < 12 ? `water ${k}: ground 1 m out at (${x.toFixed(1)}, ${z.toFixed(1)}) ${g.toFixed(2)} is ${(sY - g).toFixed(2)} m under the water beside it` : '');
        }
      }
    }
  });
  return { walls, deepEdges };
}

/** A fall's CURTAIN as World Art draws it: from the lip down to the foot across its width; its footprint (the lead) is
 *  lip → foot + 1.5 m along the flow, the width + 0.5 m each side. `along` 0 at the lip; the lip's own column (under the
 *  sheet's top, which runs out level from the lip toward the foot) is `along` < `lipZone`. */
export function curtainFrame(f: Fall, rivers: readonly River[] = []): { along: (x: number, z: number) => number; lat: (x: number, z: number) => number; footA: number; land: number; lipZone: number; end: number; half: number; inFoot: (x: number, z: number, margin?: number) => boolean; inCut: (x: number, z: number, margin?: number) => boolean } {
  const ux = f.dir.x;
  const uz = f.dir.z;
  const along = (x: number, z: number) => (x - f.lip.x) * ux + (z - f.lip.z) * uz;
  const lat = (x: number, z: number) => Math.abs((x - f.lip.x) * uz - (z - f.lip.z) * ux);
  const footA = Math.max(0, along(f.foot.x, f.foot.z));
  const half = f.halfWidth + 0.5;
  // THE SHEET AS WORLD ART DRAWS IT: from the lip's line (across the flow into the lip) to where it LANDS — the plunge
  // reach's round start (≥ 2 m past the declared foot), across that record's own direction (a course may turn at a
  // fall: the A1 cascade turns ≈ 90°). The footprint: that quadrilateral, its sides + 0.5 m, run 1.5 m past the landing.
  let landPt = { x: f.foot.x, z: f.foot.z };
  let landDir = { x: ux, z: uz };
  let land = footA;
  for (const r of rivers) {
    if (r.flow <= 0 || r.points.length < 2) continue;
    const s0 = r.points[0];
    if (Math.hypot(s0.x - f.foot.x, s0.y - f.foot.z) > r.widths[0] / 2 + 6 || Math.abs(r.surfaceY[0] - f.foot.y) > 0.5) continue;
    const s1 = r.points[1];
    const L = Math.hypot(s1.x - s0.x, s1.y - s0.y) || 1;
    landPt = { x: s0.x, z: s0.y };
    landDir = { x: (s1.x - s0.x) / L, z: (s1.y - s0.y) / L };
    land = Math.max(footA, along(s0.x, s0.y));
  }
  // (a fall on the grid — `dir` along an axis, the lip on a vertex row: the user's levitating waterfall — hangs PLUMB:
  // World Art's sheet drops straight down the face across its full width to the pool and is no longer swung toward the
  // receiving reach, so its footprint is the rectangle from the lip's line to as far as the sheet lands, + 1.5 m)
  const plumb = Math.abs(ux) < 1e-9 || Math.abs(uz) < 1e-9;
  const quadOf = (m: number, swung = false) => {
    const hh = half + m;
    const pl = plumb && !swung;
    const ext = pl
      ? { x: f.lip.x + ux * (land + 1.5 + m), z: f.lip.z + uz * (land + 1.5 + m) }
      : { x: landPt.x + landDir.x * (1.5 + m), z: landPt.z + landDir.z * (1.5 + m) };
    const ed = pl ? { x: ux, z: uz } : landDir;
    return [
      { x: f.lip.x - uz * hh, z: f.lip.z + ux * hh },
      { x: f.lip.x + uz * hh, z: f.lip.z - ux * hh },
      { x: ext.x + ed.z * hh, z: ext.z - ed.x * hh },
      { x: ext.x - ed.z * hh, z: ext.z + ed.x * hh },
    ];
  };
  const quads = new Map<number, { x: number; z: number }[]>();
  const cross = (a: { x: number; z: number }, b: { x: number; z: number }, x: number, z: number) => (b.x - a.x) * (z - a.z) - (b.z - a.z) * (x - a.x);
  const lipZone = Math.max(0.6, footA - 0.6);
  // (ground under the UPPER water — the pond's ring past a spill's lip, an upper reach's round end — is the lip's own: it
  // stays the dry edge the banks rule keeps; lowered, the upper water stood as a column over the plunge — a swimmer's
  // elevator up the fall)
  const upper = rivers.filter((r) => Math.max(...r.surfaceY) > f.foot.y + 1).map((r) => new RiverIndex(r));
  const underUpper = (x: number, z: number) =>
    upper.some((u) => {
      const k = u.sample(x, z);
      return !!k && k.dist <= k.halfWidth + 0.75 && k.surfaceY > f.foot.y + 1;
    });
  // (`margin`: the footprint grown by that much on its sides and past the landing — the plunge cut takes a full cell
  // beside the sheet, so no rendered triangle climbs from a low vertex to a wall vertex through the sheet's edge)
  const inQuad = (quad: { x: number; z: number }[], x: number, z: number) => {
    let pos = 0;
    let neg = 0;
    for (let k = 0; k < 4; k++) {
      const c = cross(quad[k], quad[(k + 1) % 4], x, z);
      if (c > 1e-9) pos++;
      else if (c < -1e-9) neg++;
    }
    return pos === 0 || neg === 0;
  };
  const inFoot = (x: number, z: number, margin = 0) => {
    if (along(x, z) < lipZone) return false;
    if (underUpper(x, z)) return false;
    let quad = quads.get(margin);
    if (!quad) quads.set(margin, (quad = quadOf(margin)));
    return inQuad(quad, x, z);
  };
  // (the plunge's CUT — not the sheet: the plumb footprint AND the quad swung to where the receiving reach starts, so
  // the bank between a plumb sheet and a turning pool is cut as before: left standing, it hid the user's fall from the
  // shrine's stairs — World Art's frame)
  const swungQ = new Map<number, { x: number; z: number }[]>();
  const inCut = (x: number, z: number, margin = 0) => {
    if (inFoot(x, z, margin)) return true;
    // (only where the pool turns away from the plumb line by > 2 m: a straight course's swung quad only widened the cut
    // onto the rock work beside it)
    if (!plumb || lat(landPt.x, landPt.z) <= 2 || along(x, z) < lipZone || underUpper(x, z)) return false;
    let quad = swungQ.get(margin);
    if (!quad) swungQ.set(margin, (quad = quadOf(margin, true)));
    return inQuad(quad, x, z);
  };
  return { along, lat, footA, land, lipZone, end: land + 1.5, half, inFoot, inCut };
}
/** Inside a fall's curtain footprint, past the lip's own column (where nothing may rise through the sheet). */
export function inCurtain(falls: readonly Fall[], x: number, z: number, rivers: readonly River[] = []): boolean {
  return curtainTest(falls, rivers)(x, z);
}

/** `inCurtain` for many points against the same falls and rivers: every fall's frame (and its upper-water indices) built
 *  ONCE — per call they were rebuilt for every fall at every point, most of the water phase's time. Same answers. */
export function curtainTest(falls: readonly Fall[], rivers: readonly River[] = []): (x: number, z: number) => boolean {
  const frames = falls.map((f) => curtainFrame(f, rivers));
  return (x, z) => frames.some((c) => c.inFoot(x, z));
}

/**
 * NOTHING THROUGH A CURTAIN (the lead: two terrain spikes stood through the spill's white water): for every fall, inside
 * its curtain footprint past the lip's own column, no terrain vertex and no solid rises more than 0.1 m above the plunge
 * pool's surface (the foot); and the curtain's foot lands in water (a hole or a floor the sheet does not reach — water
 * hanging in the air — is the opposite defect: the pool's water under the foot across the fall's width).
 */
export function curtainProblems(level: Level, falls: readonly Fall[], waterAt?: (x: number, z: number) => { surfaceY: number } | null): { through: string[]; hanging: string[]; worst: { fall: string; over: number }[] } {
  const t = level.terrain;
  const through: string[] = [];
  const hanging: string[] = [];
  const worst: { fall: string; over: number }[] = [];
  for (const f of falls) {
    const c = curtainFrame(f, level.rivers);
    const name = `fall at (${f.lip.x.toFixed(1)}, ${f.lip.z.toFixed(1)})`;
    let over = -Infinity;
    const R = c.end + c.half + 2;
    const c0 = Math.max(0, Math.floor((f.lip.x - R - t.originX) / t.cellSize));
    const c1 = Math.min(t.cols - 1, Math.ceil((f.lip.x + R - t.originX) / t.cellSize));
    const r0 = Math.max(0, Math.floor((f.lip.z - R - t.originZ) / t.cellSize));
    const r1 = Math.min(t.rows - 1, Math.ceil((f.lip.z + R - t.originZ) / t.cellSize));
    // (the INTERPOLATED ground — what physics and the renderer draw — every 0.5 m over the footprint: a 2 m vertex grid
    // missed a wall vertex one cell outside whose triangles climbed through the sheet's edge; the lip's own row excepted)
    const hf = new Heightfield(t);
    const x0 = t.originX + c0 * t.cellSize;
    const z0 = t.originZ + r0 * t.cellSize;
    const x1 = t.originX + c1 * t.cellSize;
    const z1 = t.originZ + r1 * t.cellSize;
    let flagged = 0;
    for (let z = z0; z <= z1; z += 0.5)
      for (let x = x0; x <= x1; x += 0.5) {
        if (!c.inFoot(x, z)) continue;
        const a = c.along(x, z);
        const h = hf.height(x, z) - f.foot.y;
        // (the lip's own row — the face — only where it stays BEHIND the sheet: the sheet runs straight from the lip to
        // where it lands; a face standing in front of it is a rock through the curtain)
        const sheet = (f.lip.y - f.foot.y) * (1 - Math.min(1, a / Math.max(0.5, c.land)));
        if (a < c.lipZone + t.cellSize && h <= sheet - 0.2) continue;
        over = Math.max(over, h);
        if (h > 0.1 && flagged++ < 4) through.push(`${name}: ground (${x.toFixed(1)}, ${z.toFixed(1)}) ${h.toFixed(2)} m over its pool`);
      }
    for (const s of level.solids) {
      const B = s.box;
      if (B.max.y <= f.foot.y + 0.1) continue;
      // the solid's footprint against the curtain's (sampled at its corners, edges' middles and centre)
      const pts: [number, number][] = [];
      for (const u of [0, 0.5, 1]) for (const v of [0, 0.5, 1]) pts.push([B.min.x + (B.max.x - B.min.x) * u, B.min.z + (B.max.z - B.min.z) * v]);
      if (pts.some(([x, z]) => c.inFoot(x, z))) {
        const h = B.max.y - f.foot.y;
        over = Math.max(over, h);
        through.push(`${name}: solid ${s.id} ${s.tag ?? s.material} ${h.toFixed(2)} m over its pool`);
      }
    }
    worst.push({ fall: name, over });
    // (upper water reaching past the lip over the sheet's top — the pond's ribbon 2 m past the spill's lip line: its
    // ground kept dry stood as cones through the curtain)
    {
      const ups = level.rivers.filter((r) => Math.max(...r.surfaceY) > f.foot.y + 1).map((r) => new RiverIndex(r));
      let past = 0;
      for (let a = c.lipZone; a <= Math.max(c.lipZone, c.footA) + 3; a += 0.5)
        for (let l = -f.halfWidth; l <= f.halfWidth; l += 0.5) {
          const x = f.lip.x + f.dir.x * a - f.dir.z * l;
          const z = f.lip.z + f.dir.z * a + f.dir.x * l;
          if (ups.some((u) => { const k = u.sample(x, z); return !!k && k.dist <= k.halfWidth && k.surfaceY > f.foot.y + 1; })) past = Math.max(past, a);
        }
      // (≤ 1 m: the water's own rounded edge at its lip — a ribbon covers its edge + 0.5 m; more is water over the sheet)
      if (past > 0.01) through.push(`${name}: upper water reaches ${past.toFixed(1)} m past the lip, over the curtain`);
    }
    // (where the sheet LANDS — the plunge reach's start, World Art's base — across the middle 60 % of its width: the pool's
    // water at the foot's level ± 0.3 m)
    if (waterAt) {
      const recv = level.rivers.find((r) => r.flow > 0 && r.points.length >= 2 && Math.hypot(r.points[0].x - f.foot.x, r.points[0].y - f.foot.z) <= r.widths[0] / 2 + 6 && Math.abs(r.surfaceY[0] - f.foot.y) <= 0.5);
      if (!recv) hanging.push(`${name}: no plunge water receives the curtain`);
      else {
        // (across the receiving record's own start: its first segment's direction — the course turns at a fall)
        const s0 = recv.points[0];
        const s1 = recv.points[1];
        const L = Math.hypot(s1.x - s0.x, s1.y - s0.y) || 1;
        // (a plumb fall whose pool reach starts straight below its sheet — a course turning at its foot — lands across
        // its OWN direction there; otherwise across the receiving record's own start)
        const plumbF = (Math.abs(f.dir.x) < 1e-9 || Math.abs(f.dir.z) < 1e-9) && Math.abs((s0.x - f.lip.x) * f.dir.z - (s0.y - f.lip.z) * f.dir.x) < 0.5;
        const aS = (s0.x - f.lip.x) * f.dir.x + (s0.y - f.lip.z) * f.dir.z;
        const o = plumbF ? { x: f.lip.x + f.dir.x * (aS + 0.3), y: f.lip.z + f.dir.z * (aS + 0.3) } : null;
        const dx = plumbF ? f.dir.x : (s1.x - s0.x) / L;
        const dz = plumbF ? f.dir.z : (s1.y - s0.y) / L;
        for (const u of [-0.6, -0.3, 0, 0.3, 0.6]) {
          const x = o ? o.x - dz * u * f.halfWidth : s0.x + dx * 0.3 - dz * u * f.halfWidth;
          const z = o ? o.y + dx * u * f.halfWidth : s0.y + dz * 0.3 + dx * u * f.halfWidth;
          const w = waterAt(x, z);
          if (!w || Math.abs(w.surfaceY - f.foot.y) > 0.3) hanging.push(`${name}: the curtain lands at (${x.toFixed(1)}, ${z.toFixed(1)}) ${w ? `in water at ${w.surfaceY.toFixed(2)} (foot ${f.foot.y.toFixed(2)})` : 'on no water'}`);
        }
      }
    }
  }
  return { through, hanging, worst };
}

/**
 * A FLAT WATER RECORD ENDS AT A LIP (the pond's ring ran up to 1.75 m past the spill's lip line: the ground kept under it
 * stood as a face in front of the sheet): returns `rec` densified to ≤ 1 m between points, with its outer edge pulled
 * back where it covers the sheet's band past any of `falls`' lips (its edge + 0.75 m behind the lip line) — each point
 * shifted inward along the ring's own normal by half the retreat and narrowed by it (the inner edge stays), the retreat
 * tapered over 6 m either side so neighbouring segments vary smoothly (core's sampler takes the nearest segment).
 */
export function trimAtLips(rec: River, falls: readonly Fall[]): River {
  const P: { x: number; y: number }[] = [];
  const W: number[] = [];
  const Y: number[] = [];
  for (let i = 0; i + 1 < rec.points.length; i++) {
    const a = rec.points[i];
    const b = rec.points[i + 1];
    const m = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y)));
    for (let k = 0; k < m; k++) {
      const t = k / m;
      P.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      W.push(rec.widths[i] + (rec.widths[i + 1] - rec.widths[i]) * t);
      Y.push(rec.surfaceY[i] + (rec.surfaceY[i + 1] - rec.surfaceY[i]) * t);
    }
  }
  P.push({ ...rec.points[rec.points.length - 1] });
  W.push(rec.widths[rec.widths.length - 1]);
  Y.push(rec.surfaceY[rec.surfaceY.length - 1]);
  const n = P.length;
  const closed = Math.hypot(P[0].x - P[n - 1].x, P[0].y - P[n - 1].y) < 1e-6;
  const cx = P.reduce((s2, q) => s2 + q.x, 0) / n;
  const cz = P.reduce((s2, q) => s2 + q.y, 0) / n;
  const need = new Array<number>(n).fill(0);
  for (const f of falls) {
    if (Math.abs(Y[0] - f.lip.y) > 0.6) continue;
    const half = f.halfWidth + 0.5;
    for (let j = 0; j < n; j++) {
      const a = (P[j].x - f.lip.x) * f.dir.x + (P[j].y - f.lip.z) * f.dir.z;
      const l = Math.abs((P[j].x - f.lip.x) * f.dir.z - (P[j].y - f.lip.z) * f.dir.x);
      const h = W[j] / 2;
      const hh = h + 0.75;
      const off = l - half;
      if (off >= hh) continue;
      const reach = a + (off <= 0 ? hh : Math.sqrt(hh * hh - off * off));
      need[j] = Math.max(need[j], reach - 0.3);
    }
  }
  const tap = need.slice();
  for (let j = 0; j < n; j++)
    for (let d = 1; d <= 6; d++)
      for (const k of [j - d, j + d]) {
        const kk = closed ? (((k % (n - 1)) + (n - 1)) % (n - 1)) : k;
        if (kk < 0 || kk >= n) continue;
        tap[kk] = Math.max(tap[kk], need[j] * (1 - d / 7));
      }
  if (closed) tap[n - 1] = tap[0] = Math.max(tap[0], tap[n - 1]);
  const Q = P.map((q) => ({ ...q }));
  for (let j = 0; j < n; j++) {
    const v = Math.min(tap[j], W[j] - 0.6);
    if (v <= 0.005) continue;
    const pa = P[j === 0 ? (closed ? n - 2 : 0) : j - 1];
    const pb = P[j === n - 1 ? (closed ? 1 : n - 1) : j + 1];
    let nx = -(pb.y - pa.y);
    let nz = pb.x - pa.x;
    const nl = Math.hypot(nx, nz) || 1;
    nx /= nl;
    nz /= nl;
    if (nx * (cx - P[j].x) + nz * (cz - P[j].y) < 0) {
      nx = -nx;
      nz = -nz;
    }
    Q[j] = { x: P[j].x + (nx * v) / 2, y: P[j].y + (nz * v) / 2 };
    W[j] -= v;
  }
  if (closed) {
    Q[n - 1] = { ...Q[0] };
    W[n - 1] = W[0];
  }
  return { ...rec, points: Q, widths: W, surfaceY: Y };
}

/**
 * SHALLOW EDGES (the lead: the level must not lean on the motor's deep-entry allowance): wherever a bank meets a reach
 * as a LOW bank — dry ground within 2 m standing < 1 m over the water — the water within 1 m inside the water line is
 * ≤ 0.3 m deep (+ 1 cm). Exempt: the plunge pools (within 12 m of a fall's foot), a face (the bank ≥ 1 m over the water:
 * nobody steps off there), and `exempt` (a declared pool — the washed-out gap's, kept deep to its edge for a miss).
 */
export function shallowEdgeProblems(level: Level, falls: readonly Fall[] = [], exempt: (x: number, z: number) => boolean = () => false): string[] {
  const t = level.terrain;
  const idx = level.rivers.map((r) => new RiverIndex(r));
  const out: string[] = [];
  for (let r = 0; r < t.rows; r++)
    for (let c = 0; c < t.cols; c++) {
      const x = t.originX + c * t.cellSize;
      const z = t.originZ + r * t.cellSize;
      let best: { dist: number; hw: number; sY: number; k: number } | null = null;
      idx.forEach((ix, k) => {
        const s = ix.sample(x, z);
        if (s && s.dist <= s.halfWidth && (!best || s.halfWidth - s.dist < best.hw - best.dist)) best = { dist: s.dist, hw: s.halfWidth, sY: s.surfaceY, k };
      });
      if (!best) continue;
      const b = best as { dist: number; hw: number; sY: number; k: number };
      if (b.dist <= b.hw - 1) continue;
      const d = b.sY - t.heights[r * t.cols + c];
      if (d <= 0.31) continue;
      if (falls.some((f) => Math.hypot(x - f.foot.x, z - f.foot.z) < 12) || exempt(x, z)) continue;
      let low = false;
      for (let a = 0; a < 360 && !low; a += 30) {
        const ox = x + Math.cos((a * Math.PI) / 180) * 2;
        const oz = z + Math.sin((a * Math.PI) / 180) * 2;
        if (idx.some((ix) => { const s2 = ix.sample(ox, oz); return !!s2 && s2.dist <= s2.halfWidth; })) continue;
        const ci = Math.round((ox - t.originX) / t.cellSize);
        const ri = Math.round((oz - t.originZ) / t.cellSize);
        if (ci < 0 || ri < 0 || ci >= t.cols || ri >= t.rows) continue;
        if (t.heights[ri * t.cols + ci] - b.sY < 1) low = true;
      }
      if (low && out.length < 12) out.push(`water ${b.k}: (${x}, ${z}) ${d.toFixed(2)} m deep ${(b.hw - b.dist).toFixed(2)} m inside a low bank's water line`);
    }
  return out;
}

