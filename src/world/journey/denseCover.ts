// DENSE GROWTH LAID SO THAT IT SLOWS (shared/growth.ts): the depth a body stands in is measured to the nearest side of ONE box, whole
// at 2.5 m, and a box ends at its top. Rows of narrow boxes therefore slow almost nothing: 4 m rows are never deeper than 2 m,
// nothing at all on every seam, and a jump clears a low top. This covers any piece of ground with few, large, OVERLAPPING boxes, so
// that nearly every place in it stands as deep in some box as the shape allows. No randomness, no imports: the same in, the same out.

export interface CoverIn {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** is this point in the growth? (say yes INSIDE a rock face too: the growth then reaches its foot, with no clear strip along it) */
  thick: (x: number, z: number) => boolean;
  height: (x: number, z: number) => number;
  /** ground above this (y) is a face or a crest, not a floor: it does not count for a box's floor or top */
  floorMax: number;
  /** m over the highest floor in the box (sampled each metre: allow half a metre over the 8 he must never clear) */
  above: number;
  /** the most a box's floor may rise across it (m) */
  rise: number;
  /** the most boxes */
  max: number;
}
export interface CoverBox { x0: number; z0: number; x1: number; z1: number; y0: number; y1: number }

/** the depth at which the growth slows him fully (growth.ts DENSE_FULL_DEPTH), and the depth aimed for, so that no seam falls short */
const FULL = 2.5;
const AIM = 3;

/** `share`: the part of the slow-down he gets on average in the growth, `best`: what its shape allows; `full`: the part of its area at
 *  full effect; `short`: places the shape lets stand fully deep (3 m from every edge) that do not */
export function denseCover(C: CoverIn): { boxes: CoverBox[]; share: number; best: number; full: number; short: number } {
  const nx = Math.floor(C.x1 - C.x0), nz = Math.floor(C.z1 - C.z0);
  const at = (c: number, r: number) => r * nx + c;
  const mask = new Uint8Array(nx * nz), floor = new Float64Array(nx * nz).fill(NaN);
  for (let r = 0; r < nz; r++)
    for (let c = 0; c < nx; c++) {
      const x = C.x0 + c, z = C.z0 + r;
      let all = true;
      for (const [a, b] of [[0.5, 0.5], [0.05, 0.05], [0.95, 0.05], [0.05, 0.95], [0.95, 0.95]]) if (!C.thick(x + a, z + b)) { all = false; break; }
      if (!all) continue;
      mask[at(c, r)] = 1;
      const h = C.height(x + 0.5, z + 0.5);
      if (h <= C.floorMax) floor[at(c, r)] = h;
    }
  // how deep the best box round a cell's centre could be: half the largest square of growth centred on it, whole at FULL
  const target = new Float64Array(nx * nz);
  for (let r = 0; r < nz; r++)
    for (let c = 0; c < nx; c++) {
      if (!mask[at(c, r)] || Number.isNaN(floor[at(c, r)])) continue;
      let k = 0;
      grow: for (; k < 3; k++) {
        const q = k + 1;
        for (let i = -q; i <= q; i++)
          for (const [a, b] of [[c + i, r - q], [c + i, r + q], [c - q, r + i], [c + q, r + i]]) if (a < 0 || b < 0 || a >= nx || b >= nz || !mask[at(a, b)]) break grow;
      }
      target[at(c, r)] = Math.min(AIM, k + 0.5);
    }
  const have = new Float64Array(nx * nz);
  const boxes: CoverBox[] = [];
  const range = (a: number, b: number, c: number, d: number, lo: number, hi: number): [number, number] | null => {
    for (let r = b; r < d; r++) for (let q = a; q < c; q++) { const i = at(q, r); if (!mask[i]) return null; const f = floor[i]; if (!Number.isNaN(f)) (lo = Math.min(lo, f)), (hi = Math.max(hi, f)); }
    return hi - lo <= C.rise ? [lo, hi] : null;
  };
  while (boxes.length < C.max) {
    // the worst-served cell, the deepest first
    let worst = -1, need = 0.45;
    for (let i = 0; i < target.length; i++) { const w = target[i] - have[i]; if (w > need + 1e-9) (need = w), (worst = i); }
    if (worst < 0) break;
    const c0 = worst % nx, r0 = Math.floor(worst / nx);
    let k = Math.round(target[worst] - 0.5), got: [number, number] | null = null;
    for (; k >= 0; k--) if ((got = range(c0 - k, r0 - k, c0 + k + 1, r0 + k + 1, Infinity, -Infinity))) break;
    if (!got) { target[worst] = have[worst]; continue; }
    let [a, b, c, d] = [c0 - k, r0 - k, c0 + k + 1, r0 + k + 1];
    let [lo, hi] = got;
    for (let moved = true; moved; ) {
      moved = false;
      for (const s of [0, 1, 2, 3]) {
        const strip: [number, number, number, number] = s === 0 ? [a - 1, b, a, d] : s === 1 ? [c, b, c + 1, d] : s === 2 ? [a, b - 1, c, b] : [a, d, c, d + 1];
        if (strip[0] < 0 || strip[1] < 0 || strip[2] > nx || strip[3] > nz) continue;
        const g = range(...strip, lo, hi);
        if (!g) continue;
        [lo, hi] = g;
        if (s === 0) a--; else if (s === 1) c++; else if (s === 2) b--; else d++;
        moved = true;
      }
    }
    for (let r = b; r < d; r++) for (let q = a; q < c; q++) { const i = at(q, r); have[i] = Math.max(have[i], Math.min(AIM, q + 0.5 - a, c - q - 0.5, r + 0.5 - b, d - r - 0.5)); }
    if (have[worst] < target[worst] - 0.45) target[worst] = have[worst]; // (the ground's rise keeps it from standing deeper)
    boxes.push({ x0: C.x0 + a, z0: C.z0 + b, x1: C.x0 + c, z1: C.z0 + d, y0: lo - 1, y1: hi + C.above });
  }
  let sum = 0, ideal = 0, n = 0, full = 0, short = 0;
  const slow = (d: number) => Math.min(1, d / FULL);
  for (let i = 0; i < mask.length; i++) if (mask[i] && !Number.isNaN(floor[i])) {
    sum += slow(have[i]);
    ideal += slow(Math.max(target[i], have[i]));
    if (have[i] >= FULL) full++;
    else if (target[i] >= AIM) short++;
    n++;
  }
  return { boxes, share: n ? sum / n : 0, best: n ? ideal / n : 0, full: n ? full / n : 0, short };
}
