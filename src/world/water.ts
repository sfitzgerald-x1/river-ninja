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
        if (edge > 12 && !still.some((s) => s.surfaceAt(end.x, end.z) !== null)) out.push(`water ${i}: ends at (${end.x.toFixed(1)}, ${end.z.toFixed(1)}) — neither a fall's lip nor the level's edge`);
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
