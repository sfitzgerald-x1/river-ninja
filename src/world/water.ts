// River queries with a spatial index (same nearest-segment semantics as core physics `riverSample`), and the
// deep-water hazard volumes built from the carved riverbed.
import type { River } from '../core/contract';
import { box3, type Box3 } from '../core/math';
import type { Heightfield } from '../core/terrain';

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
