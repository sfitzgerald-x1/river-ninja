// Deep-water hazard volumes for the ascent's flowing river, merged into few large boxes (a linear zone scan stays
// cheap). The rule is the valley's, tested with real bodies (validate.ts waterHazardProblems): a body standing on the
// bed must touch no 'deepWater' zone where its feet are < 0.8 m under the surface (or anywhere dry, or in the calm pond
// and the court's channel), and must touch one where they are ≥ 1.5 m under a hazard river's surface.
//
// How: the river corridor is sampled on a 0.5 m grid — each cell's body feet (the highest ground under a standing
// footprint), slope and depth under every water there. A cell where a body must stay untouched (shallow, dry, calm
// water) caps the ceiling of any box its body could overlap at its feet − margin; a cell where a body stands ≥ 1.5 m
// deep in a hazard river needs a box over it whose ceiling clears its feet + margin. Greedy: take the uncovered deep
// cell with the HIGHEST feet, grow an axis-aligned box from it round-robin while the ceiling the caps allow still clears
// that cell — every uncovered deep cell inside has lower feet, so the box covers them all — then the next.
import type { River } from '../../core/contract';
import { box3, type Box3 } from '../../core/math';
import type { Heightfield } from '../../core/terrain';
/** The player's body radius (core BODY_SIZE / mechanics: 0.35 m). */
const BODY_RADIUS = 0.35;
import { DEEP_MIN, RiverIndex, WADE_MAX } from '../water';

/** Sample grid (m) and the vertical margin (m) kept between a ceiling and the feet it must clear / spare. */
export const HAZARD_GRID = { cell: 0.5, margin: 0.04, corridor: 1.5 } as const;
/** Cells this much shallower than 1.5 m still get a box (bodies between the 0.5 m samples). */
const REQUIRE_SLACK = 0.15;
/** The slot's sheer sides: on the 2 m heightfield a side spans up to a diagonal cell (2.8 m) of ramp. */
const SIDE_BAND = 2.5;

/** Merged deep-water boxes for the hazard rivers (`calm`: other waters — never a hazard). */
export function mergedDeepWater(hazard: River[], calm: River[], hf: Heightfield, bounds: Box3): { boxes: Box3[]; uncovered: number } {
  const C = HAZARD_GRID.cell;
  const T0 = performance.now();
  const M = HAZARD_GRID.margin;
  const hIdx = hazard.map((r) => new RiverIndex(r));
  const required = hazardAt(hazard, calm);
  const cIdx = calm.map((r) => new RiverIndex(r));
  const calmBox = calm.map((r) => {
    const hw = Math.max(...r.widths) / 2;
    const xs = r.points.map((p) => p.x);
    const zs = r.points.map((p) => p.y);
    return { x0: Math.min(...xs) - hw, x1: Math.max(...xs) + hw, z0: Math.min(...zs) - hw, z1: Math.max(...zs) + hw };
  });
  // the grid over every hazard river's corridor
  let gx0 = Infinity;
  let gx1 = -Infinity;
  let gz0 = Infinity;
  let gz1 = -Infinity;
  for (const r of hazard) {
    const m = Math.max(...r.widths) / 2 + HAZARD_GRID.corridor + C;
    for (const p of r.points) {
      gx0 = Math.min(gx0, p.x - m);
      gx1 = Math.max(gx1, p.x + m);
      gz0 = Math.min(gz0, p.y - m);
      gz1 = Math.max(gz1, p.y + m);
    }
  }
  gx0 = Math.max(Math.floor(gx0 / C) * C, bounds.min.x) - C / 2;
  gz0 = Math.max(Math.floor(gz0 / C) * C, bounds.min.z) - C / 2;
  gx1 = Math.min(gx1, bounds.max.x);
  gz1 = Math.min(gz1, bounds.max.z);
  const nx = Math.max(0, Math.ceil((gx1 - gx0) / C));
  const nz = Math.max(0, Math.ceil((gz1 - gz0) / C));
  const N = nx * nz;
  // per cell: 0 outside the corridor, 1 sampled; cap = ceiling limit (Infinity: none); need = feet + margin of a deep
  // body (NaN: not required); feet for the box bottom
  const inside = new Uint8Array(N);
  const cap = new Float64Array(N).fill(Infinity);
  const need = new Float64Array(N).fill(NaN);
  const feetOf = new Float64Array(N).fill(NaN);
  // rasterise each hazard river's capsules (half width + corridor) onto the grid
  for (const r of hazard)
    for (let i = 0; i + 1 < r.points.length; i++) {
      const a = r.points[i];
      const b = r.points[i + 1];
      const hw = Math.max(r.widths[i], r.widths[i + 1]) / 2 + HAZARD_GRID.corridor;
      const c0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - hw - gx0) / C));
      const c1 = Math.min(nx - 1, Math.floor((Math.max(a.x, b.x) + hw - gx0) / C));
      const r0 = Math.max(0, Math.floor((Math.min(a.y, b.y) - hw - gz0) / C));
      const r1 = Math.min(nz - 1, Math.floor((Math.max(a.y, b.y) + hw - gz0) / C));
      const ex = b.x - a.x;
      const ez = b.y - a.y;
      const L2 = ex * ex + ez * ez || 1;
      for (let rr = r0; rr <= r1; rr++)
        for (let cc = c0; cc <= c1; cc++) {
          const x = gx0 + (cc + 0.5) * C;
          const z = gz0 + (rr + 0.5) * C;
          const t = Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.y) * ez) / L2));
          if (Math.hypot(x - (a.x + ex * t), z - (a.y + ez * t)) <= hw) inside[rr * nx + cc] = 1;
        }
    }
  const T1 = performance.now();
  const rad = BODY_RADIUS * 0.9;
  const feetAt = (x: number, z: number): number => {
    let feet = hf.height(x, z);
    for (const [dx, dz] of [
      [-rad, -rad],
      [rad, -rad],
      [-rad, rad],
      [rad, rad],
    ])
      feet = Math.max(feet, hf.height(x + dx, z + dz));
    return feet;
  };
  // cells outside the corridor are banks (or calm water): sampled only when a growing box reaches them
  const done = new Uint8Array(N);
  const lazy = (k: number): void => {
    if (done[k]) return;
    done[k] = 1;
    const x = gx0 + ((k % nx) + 0.5) * C;
    const z = gz0 + (Math.floor(k / nx) + 0.5) * C;
    const feet = feetAt(x, z);
    feetOf[k] = feet;
    cap[k] = hf.slopeDeg(x, z) > 50 ? Infinity : feet - M;
  };
  for (let k = 0; k < N; k++) {
    if (!inside[k]) continue;
    done[k] = 1;
    const x = gx0 + ((k % nx) + 0.5) * C;
    const z = gz0 + (Math.floor(k / nx) + 0.5) * C;
    const feet = feetAt(x, z);
    feetOf[k] = feet;
    const steep = hf.slopeDeg(x, z) > 50; // nobody stands at this centre (a fall's face): no cap — but a body just off it may
    let sHaz: number | null = null;
    for (const idx of hIdx) {
      const s = idx.surfaceAt(x, z);
      if (s !== null && (sHaz === null || s < sHaz)) sHaz = s;
    }
    let calmShallow = false;
    let inCalm = false;
    for (const [j, idx] of cIdx.entries()) {
      const bb = calmBox[j];
      if (x < bb.x0 || x > bb.x1 || z < bb.z0 || z > bb.z1) continue;
      const s = idx.surfaceAt(x, z);
      if (s === null) continue;
      inCalm = true;
      if (s - feet < WADE_MAX) calmShallow = true;
    }
    if (steep) continue;
    if (sHaz === null || inCalm || calmShallow || sHaz - feet < WADE_MAX) {
      // dry, calm or shallow: no box may reach this body
      cap[k] = feet - M;
      continue;
    }
    cap[k] = sHaz - WADE_MAX - M; // deep enough to touch, never above the wading line
    if (sHaz - feet >= DEEP_MIN - REQUIRE_SLACK && required(x, z)) need[k] = feet + M;
  }
  const T2 = performance.now();
  // the ceiling a box over cells [c0..c1] × [r0..r1] may have: the caps of every cell a body overlapping it could
  // stand in (the box and one ring of cells round it — a body's radius is under one cell)
  const capOf = (c0: number, c1: number, r0: number, r1: number): number => {
    let m = Infinity;
    for (let rr = Math.max(0, r0 - 1); rr <= Math.min(nz - 1, r1 + 1); rr++)
      for (let cc = Math.max(0, c0 - 1); cc <= Math.min(nx - 1, c1 + 1); cc++) {
        lazy(rr * nx + cc);
        m = Math.min(m, cap[rr * nx + cc]);
      }
    return m;
  };
  const allInside = (c0: number, c1: number, r0: number, r1: number): boolean => c0 >= 1 && r0 >= 1 && c1 <= nx - 2 && r1 <= nz - 2;
  // a summed-area table of the deep cells: "any deep water in this rect?" in O(1)
  const W = nx + 1;
  const sat = new Int32Array(W * (nz + 1));
  for (let rr = 0; rr < nz; rr++)
    for (let cc = 0; cc < nx; cc++) sat[(rr + 1) * W + cc + 1] = (Number.isNaN(need[rr * nx + cc]) ? 0 : 1) + sat[rr * W + cc + 1] + sat[(rr + 1) * W + cc] - sat[rr * W + cc];
  const anyNeed = (c0: number, c1: number, r0: number, r1: number): boolean => {
    if (c1 < c0 || r1 < r0) return false;
    return sat[(r1 + 1) * W + c1 + 1] - sat[r0 * W + c1 + 1] - sat[(r1 + 1) * W + c0] + sat[r0 * W + c0] > 0;
  };
  const order: number[] = [];
  for (let k = 0; k < N; k++) if (!Number.isNaN(need[k])) order.push(k);
  order.sort((a, b) => need[b] - need[a] || a - b);
  const covered = new Uint8Array(N);
  const rects: { c0: number; c1: number; r0: number; r1: number; needMax: number; top: number }[] = [];
  let uncovered = 0;
  for (const k of order) {
    if (covered[k]) continue;
    const floor = need[k];
    let c0 = k % nx;
    let c1 = c0;
    let r0 = Math.floor(k / nx);
    let r1 = r0;
    let top = capOf(c0, c1, r0, r1);
    if (top < floor) {
      uncovered++;
      continue;
    }
    // grow round-robin: +x, −x, +z, −z, one cell at a time, while the box stays in the corridor, the caps still clear
    // this cell, and the new strip holds deep water
    const open = [true, true, true, true];
    while (open.some(Boolean))
      for (let s = 0; s < 4; s++) {
        if (!open[s]) continue;
        const [a0, a1, b0, b1] = s === 0 ? [c1 + 1, c1 + 1, r0, r1] : s === 1 ? [c0 - 1, c0 - 1, r0, r1] : s === 2 ? [c0, c1, r1 + 1, r1 + 1] : [c0, c1, r0 - 1, r0 - 1];
        const n0 = s === 1 ? c0 - 1 : c0;
        const n1 = s === 0 ? c1 + 1 : c1;
        const m0 = s === 3 ? r0 - 1 : r0;
        const m1 = s === 2 ? r1 + 1 : r1;
        // the new ring is the old one plus the strip's own ring
        const grown = Math.min(top, capOf(a0, a1, b0, b1));
        // keep growing a side while deep water lies in the next few rows (a diagonal river needs two sides to grow)
        const L = 6;
        const [l0, l1, k0, k1] = s === 0 ? [a0, a0 + L, b0, b1] : s === 1 ? [a0 - L, a0, b0, b1] : s === 2 ? [a0, a1, b0, b0 + L] : [a0, a1, b0 - L, b0];
        if (!allInside(a0, a1, b0, b1) || !anyNeed(Math.max(0, l0), Math.min(nx - 1, l1), Math.max(0, k0), Math.min(nz - 1, k1)) || grown < floor) {
          open[s] = false;
          continue;
        }
        [c0, c1, r0, r1] = [n0, n1, m0, m1];
        top = grown;
      }
    let needMax = -Infinity;
    for (let rr = r0; rr <= r1; rr++)
      for (let cc = c0; cc <= c1; cc++) {
        const q = rr * nx + cc;
        if (!Number.isNaN(need[q]) && need[q] <= top) {
          covered[q] = 1;
          needMax = Math.max(needMax, need[q]);
        }
      }
    rects.push({ c0, c1, r0, r1, needMax, top });
  }
  const T3 = performance.now();
  // merge pairs whose bounding box is still valid (in the corridor, its caps clearing everything both covered)
  // the union's cap = min(both caps, the cells of the union's ring-grown rect outside both rings)
  const unionCap = (a: (typeof rects)[number], b: (typeof rects)[number], u: { c0: number; c1: number; r0: number; r1: number }, floor: number): number => {
    let m = Math.min(a.top, b.top);
    if (m < floor) return m;
    for (let rr = Math.max(0, u.r0 - 1); rr <= Math.min(nz - 1, u.r1 + 1); rr++) {
      const inA = rr >= a.r0 - 1 && rr <= a.r1 + 1;
      const inB = rr >= b.r0 - 1 && rr <= b.r1 + 1;
      for (let cc = Math.max(0, u.c0 - 1); cc <= Math.min(nx - 1, u.c1 + 1); cc++) {
        if (inA && cc >= a.c0 - 1 && cc <= a.c1 + 1) {
          cc = a.c1 + 1;
          continue;
        }
        if (inB && cc >= b.c0 - 1 && cc <= b.c1 + 1) {
          cc = b.c1 + 1;
          continue;
        }
        lazy(rr * nx + cc);
        m = Math.min(m, cap[rr * nx + cc]);
        if (m < floor) return m;
      }
    }
    return m;
  };
  for (let merged = true; merged; ) {
    merged = false;
    for (let i = 0; i < rects.length; i++)
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i];
        const b = rects[j];
        if (a.c0 > b.c1 + 2 || b.c0 > a.c1 + 2 || a.r0 > b.r1 + 2 || b.r0 > a.r1 + 2) continue; // only neighbours
        const u = { c0: Math.min(a.c0, b.c0), c1: Math.max(a.c1, b.c1), r0: Math.min(a.r0, b.r0), r1: Math.max(a.r1, b.r1), needMax: Math.max(a.needMax, b.needMax), top: 0 };
        if ((u.c1 - u.c0 + 1) * (u.r1 - u.r0 + 1) > 1.6 * ((a.c1 - a.c0 + 1) * (a.r1 - a.r0 + 1) + (b.c1 - b.c0 + 1) * (b.r1 - b.r0 + 1))) continue;
        if (!allInside(u.c0, u.c1, u.r0, u.r1)) continue;
        u.top = unionCap(a, b, u, u.needMax);
        if (u.top < u.needMax) continue;
        rects[i] = u;
        rects.splice(j, 1);
        j = i;
        merged = true;
      }
  }
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  const boxes = rects.map(({ c0, c1, r0, r1, top }) => {
    let bottom = Infinity;
    for (let rr = r0; rr <= r1; rr++) for (let cc = c0; cc <= c1; cc++) bottom = Math.min(bottom, feetOf[rr * nx + cc]);
    return box3(r3(gx0 + c0 * C), Math.floor(bottom - 1), r3(gz0 + r0 * C), r3(gx0 + (c1 + 1) * C), r3(Math.min(top, 1e4)), r3(gz0 + (r1 + 1) * C));
  });
  const T4 = performance.now();
  if ((globalThis as { HZT?: boolean }).HZT) console.log('HZT', (T1 - T0).toFixed(1), (T2 - T1).toFixed(1), (T3 - T2).toFixed(1), (T4 - T3).toFixed(1), 'N', N, 'inside', inside.reduce((a, b) => a + b, 0), 'lazy', done.reduce((a, b) => a + b, 0), 'rects', rects.length);
  return { boxes, uncovered };
}

/**
 * Where a deep body must be hurt: on a hazard river's slot floor — inside its channel by ≥ SIDE_BAND (the sheer sides'
 * band, up to one 2 m terrain cell across a diagonal, is neither), not in or within 1.5 m of calm water (the pond, the
 * court's channel) and not on a waterfall's step (a
 * fall segment, ± 0.75 m: its surface is a ramp in the data, the water there is the plunge pool's).
 */
export function hazardAt(hazard: River[], calm: River[]): (x: number, z: number) => boolean {
  const h = hazard.map((r) => new RiverIndex(r));
  const c = calm.map((r) => new RiverIndex(r));
  const falls: { ax: number; az: number; ux: number; uz: number; len: number; hw: number }[] = [];
  for (const r of hazard)
    for (let i = 0; i + 1 < r.points.length; i++) {
      const a = r.points[i];
      const b = r.points[i + 1];
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      if (Math.abs(r.surfaceY[i + 1] - r.surfaceY[i]) / len > 1) falls.push({ ax: a.x, az: a.y, ux: (b.x - a.x) / len, uz: (b.y - a.y) / len, len, hw: Math.max(r.widths[i], r.widths[i + 1]) / 2 + 0.5 });
    }
  return (x, z) => {
    // calm water and 1.5 m round it (where the river opens into the pond, the calm body's bed is the same depth)
    if (
      c.some((i) => {
        const q = i.sample(x, z);
        return !!q && q.dist <= q.halfWidth + 1.5;
      })
    )
      return false;
    for (const f of falls) {
      const t = (x - f.ax) * f.ux + (z - f.az) * f.uz;
      if (t >= -0.75 && t <= f.len + 0.75 && Math.abs((x - f.ax) * f.uz - (z - f.az) * f.ux) <= f.hw) return false;
    }
    return h.some((i) => {
      const s = i.sample(x, z);
      return !!s && s.dist <= s.halfWidth - SIDE_BAND;
    });
  };
}
