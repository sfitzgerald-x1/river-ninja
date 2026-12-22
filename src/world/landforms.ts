// Terrain variety for the river valley (plan §9.4 "Terrain variety"): the landform hook the assembly calls through the
// sites.ts seam. Pure data, deterministic per seed (ctx.rng + integer-hash noise only). Imports core + world helpers,
// never the assembly.
//
// shapeTerrain (before the river is carved):
//   • strata terraces on the valley sides — the height above the river is quantised into rock beds 3.4–4.6 m thick
//     (one in five a 5.5–7.5 m cliff band): near-level shelves, risers ≥ 55° packed into one grid cell; a noise gate
//     lets whole stretches of slope run through unterraced (natural ramps between the steps);
//   • knolls and hollows (± 1.3 m, ≤ 15°) on the gentle floor;
//   • outcrops — tilted rock slabs (cuestas): a gentle back slope to a crest 2.4–3.4 m up, a rock scarp face in front;
//   • gullies from the foot of the valley sides to the river: 3–4.5 m walkable floor, 2.5–4.5 m deep, ≈ 62° walls,
//     open at the mouth (shallow, at the river bank) and with a ≤ 34° ramp at the head;
//   • the river bed (via TerrainComposer.riverShaper): riffles 0.4–0.6 m deep, a rough bed, gravel bars on inner bends,
//     cut banks on outer bends — never deeper than the plain carve.
//   Every change is multiplied by a site mask: 0 inside each site (with its margin), rising smoothly over 8 m outside.
// placeRocks (after structures and trunks): riser rocks on the terrace steps (ledge grab / wall run / climb) with
// step blocks, outcrop scarp slabs and crest tors, boulder fields laid out as flow lines, fallen-log bridges over the
// gullies, river stepping-stone crossings and rapids rocks, and boulder clusters in any flat meadow still > 24 m wide.
import type { Level, River, Solid, SolidMaterial, TerrainData } from '../core/contract';
import { box3, smoothstep, type Box3, type Rng } from '../core/math';
import { Heightfield } from '../core/terrain';
import type { LevelBuilder } from './builder';
import { MIN_SOLID_GAP, TREE } from './metrics';
import { fbm, hash2, valueNoise } from './noise';
import { siteDistance, siteTouching, type LandformCtx, type LandformHook, type Site } from './sites';
import { rectXZ, terrainRangeExact, type CarveSample, type TerrainComposer } from './terrain';
import { RiverIndex } from './water';

// ---------------------------------------------------------------------------------------------- tuning
/** Blend width (m) outside a site over which landform changes fade in from zero. */
export const SITE_BLEND = 8;
const SITE_CAP = 40;
/** Strata terraces: shelf tilt (share of the base slope a shelf keeps) and bed thicknesses. */
const TILT = 0.12;
const BED = { min: 4.8, max: 5.8, cliffChance: 0.15, cliffMin: 6.5, cliffMax: 8.5 };
const KNOLL_AMP = 1.3;
/** Bed-contour wobble (m): keeps the steps from reading as contour lines; small, so risers stay mostly axis-straight. */
const WOBBLE = 0.9;
/** Base slope (°) from which the walls step in double beds (tall cliff bands, few risers). */
const STEEP_DEG = 38;
/** Set pieces (outcrops, slots, boulder fields) stand within this distance of a site (the paths, lanes, posts)… */
const NEAR_PATH = 36;
/** …and at most this high above the river (the valley floor and its lower sides, not the high country). */
const LOW_GROUND = 26;
/** Gully wall grade (rise per m): ≈ 69°. */
const GULLY_WALL = 3.2;
/** Rock budget for stage 1. */
export const ROCK_BUDGET = 400;
/** Largest flat empty meadow allowed after placeRocks (m, side of a square). */
export const FLAT_TARGET = 24;
const R3 = (v: number) => Math.round(v * 1000) / 1000;
const TREE_KINDS_DECOR = new Set(['pine', 'blossom', 'maple', 'bamboo']);

// ---------------------------------------------------------------------------------------------- public info
export type LandformKind = 'terrace' | 'outcrop' | 'slot-ravine' | 'gully' | 'boulder-field' | 'stepping-stones' | 'rapids' | 'log-bridge' | 'flat-breaker';

export interface LandformFeature {
  kind: LandformKind;
  name: string;
  x: number;
  z: number;
  /** Showcase camera spot (feet height) for the POC. */
  y: number;
  /** What the showcase camera looks at. */
  tx: number;
  tz: number;
  note: string;
}

/** A declared parkour line over the new landforms (RoutePoint-compatible). */
export interface FlowPoint {
  x: number;
  z: number;
  move?: 'walk' | 'vault' | 'jumpUp' | 'climb' | 'gap';
  note?: string;
}
export interface FlowLine {
  name: string;
  kind: LandformKind;
  points: FlowPoint[];
}

export interface LandformInfo {
  features: LandformFeature[];
  lines: FlowLine[];
  /** Hook solids by tag. */
  counts: Record<string, number>;
  /** Wall-clock of the two hook calls (ms). */
  ms: { shape: number; rocks: number };
  /** Gully and slot-ravine floor points (escape tests). */
  floors: { x: number; z: number }[];
  /** Largest flat meadow before / after the flat-breaker pass (m). */
  flat: { before: number; after: number };
}

/** Per built level (keyed by its TerrainData object) what the landform pass made. */
export const LANDFORM_INFO = new WeakMap<TerrainData, LandformInfo>();

// ---------------------------------------------------------------------------------------------- fields
interface State {
  /** LandformOptions.dense. */
  dense: boolean;
  cols: number;
  rows: number;
  ox: number;
  oz: number;
  cs: number;
  /** Distance to the nearest site minus its margin (capped at SITE_CAP); ≤ 0 inside a site. */
  siteD: Float32Array;
  /** 0 inside sites … 1 beyond SITE_BLEND. */
  mask: Float32Array;
  /** Signed distance from the water's edge (negative in the channel; SITE_CAP + when far). */
  edge: Float32Array;
  /** Pre-landform heights. */
  h0: Float64Array;
  /** 1 where the pre-landform ground is ≤ LOW_GROUND above the river. */
  low: Uint8Array;
  seed: number;
  gullies: Gully[];
  outcrops: Outcrop[];
  slots: Slot[];
  features: LandformFeature[];
  shapeMs: number;
  riverRiffle: (sAlong: number) => number;
  riverLen: number[];
}

interface Gully {
  mouthX: number;
  headX: number;
  z0: number;
  amp: number;
  period: number;
  phase: number;
  floorW: number;
  depth: number;
  side: number;
}
/**
 * A slot ravine (close quarters, wall kicks): a raised rock block with a slot through it along `axis`. The slot's floor is
 * the surrounding ground; its two walls are rock SOLIDS (plain, non-climbable kick faces) `gaps[k]` apart in three
 * segments; the block's flanks are ≤ 35° ramps up to the rims; the walls step down along the end ramps.
 */
interface Slot {
  x: number;
  z: number;
  axis: 'x' | 'z';
  /** Floor height (the slot's ground) and the rim height above it. */
  floor: number;
  rise: number;
  /** Half-length of the full-height part, and of the end ramps beyond it. */
  half: number;
  ramp: number;
  /** Gap between the walls per segment (3 segments over the full-height part). */
  gaps: number[];
  /** Outer half-width of the walls (the carved channel). */
  outer: number;
  /** Plateau half-width (rims) and the flank ramp run. */
  plateau: number;
  flank: number;
}
interface Outcrop {
  x: number;
  z: number;
  /** Unit axis the slab rises along (back → crest → scarp). */
  dx: number;
  dz: number;
  a: number;
  b: number;
  h: number;
}

const STATES = new WeakMap<LandformCtx, State>();
/** Scratch buffers reused across builds (a build is synchronous: shapeTerrain → placeRocks), so a valley build does not
 *  churn ~5 MB of typed arrays through the GC. A REUSED BUFFER IS ZEROED, exactly as a fresh one is: a level is a function of
 *  its seed and options only, never of what was built before it in the same process. This is DEFENSIVE: every buffer here is
 *  written before it is read today, so the zeroing changes no level — it keeps that from having to be re-proved. (The order
 *  dependence the world coder found on #451 — 621 trunks and ~11,600 decor records of `buildJourney(2)` built after today's
 *  level — was the grove's sight-line memo in `ascent/build.ts`, not this pool.) `landforms.pool.test.ts` holds it. */
const POOL = new Map<string, Float32Array | Float64Array | Uint8Array | Int32Array | Uint16Array>();
/** (exported for `landforms.pool.test.ts` only) */
export function pooled<T extends Float32Array | Float64Array | Uint8Array | Int32Array | Uint16Array>(key: string, make: (n: number) => T, n: number): T {
  let b = POOL.get(key) as T | undefined;
  if (!b || b.length !== n) POOL.set(key, (b = make(n)));
  else b.fill(0);
  return b;
}
/** Cumulative ms since the start of the last shapeTerrain, per stage (diagnostics). */
export const LANDFORM_PROFILE: Record<string, number> = {};
const prof = (k: string, t0: number) => void (LANDFORM_PROFILE[k] = performance.now() - t0);

const smooth01 = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

function segDist(ax: number, az: number, bx: number, bz: number, x: number, z: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
  const px = x - (ax + dx * t);
  const pz = z - (az + dz * t);
  return Math.sqrt(px * px + pz * pz);
}

/** A vertex grid (TerrainComposer or TerrainData). */
interface GridLike {
  originX: number;
  originZ: number;
  cellSize: number;
  cols: number;
  rows: number;
}
function forGrid(g: GridLike, x0: number, z0: number, x1: number, z1: number, fn: (i: number, x: number, z: number) => void): void {
  const c0 = Math.max(0, Math.ceil((x0 - g.originX) / g.cellSize - 1e-9));
  const c1 = Math.min(g.cols - 1, Math.floor((x1 - g.originX) / g.cellSize + 1e-9));
  const r0 = Math.max(0, Math.ceil((z0 - g.originZ) / g.cellSize - 1e-9));
  const r1 = Math.min(g.rows - 1, Math.floor((z1 - g.originZ) / g.cellSize + 1e-9));
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) fn(r * g.cols + c, g.originX + c * g.cellSize, g.originZ + r * g.cellSize);
}

/** Exact band of the site distance field (sites.ts `siteDistance` metric). */
const SITE_EXACT = 10;
/**
 * Distance field to the sites: exact (sites.ts `siteDistance` minus margin) within SITE_EXACT of every site, a chamfer
 * distance transform beyond it, capped at SITE_CAP. ≤ 0 inside a site.
 */
export function siteField(g: GridLike, sites: readonly Site[], out?: Float32Array): Float32Array {
  const n = g.cols * g.rows;
  const f = (out && out.length === n ? out : new Float32Array(n)).fill(SITE_CAP);
  for (const s of sites) {
    const e = s.margin + SITE_EXACT;
    if (s.rect) {
      const r = s.rect;
      forGrid(g, r.x0 - e, r.z0 - e, r.x1 + e, r.z1 + e, (i, x, z) => {
        const ddx = Math.max(r.x0 - x, 0, x - r.x1);
        const ddz = Math.max(r.z0 - z, 0, z - r.z1);
        const d = Math.sqrt(ddx * ddx + ddz * ddz) - s.margin;
        if (d < f[i]) f[i] = d;
      });
    }
    if (s.line) {
      const l = s.line;
      const segs: [number, number, number, number][] = l.length === 1 ? [[l[0][0], l[0][1], l[0][0], l[0][1]]] : [];
      for (let k = 0; k + 1 < l.length; k++) segs.push([l[k][0], l[k][1], l[k + 1][0], l[k + 1][1]]);
      for (const [ax, az, bx, bz] of segs)
        forGrid(g, Math.min(ax, bx) - e, Math.min(az, bz) - e, Math.max(ax, bx) + e, Math.max(az, bz) + e, (i, x, z) => {
          const d = segDist(ax, az, bx, bz, x, z) - s.margin;
          if (d < f[i]) f[i] = d;
        });
    }
  }
  // chamfer transform beyond the exact band (never lowers an exact value below its true distance by more than ~8 %)
  const cs = g.cellSize;
  const dg = cs * Math.SQRT2;
  const C = g.cols;
  for (let r = 0; r < g.rows; r++)
    for (let c = 0; c < C; c++) {
      const i = r * C + c;
      let v = f[i];
      if (v <= SITE_EXACT) continue;
      if (c > 0) v = Math.min(v, f[i - 1] + cs);
      if (r > 0) {
        v = Math.min(v, f[i - C] + cs);
        if (c > 0) v = Math.min(v, f[i - C - 1] + dg);
        if (c < C - 1) v = Math.min(v, f[i - C + 1] + dg);
      }
      f[i] = v;
    }
  for (let r = g.rows - 1; r >= 0; r--)
    for (let c = C - 1; c >= 0; c--) {
      const i = r * C + c;
      let v = f[i];
      if (v <= SITE_EXACT) continue;
      if (c < C - 1) v = Math.min(v, f[i + 1] + cs);
      if (r < g.rows - 1) {
        v = Math.min(v, f[i + C] + cs);
        if (c < C - 1) v = Math.min(v, f[i + C + 1] + dg);
        if (c > 0) v = Math.min(v, f[i + C - 1] + dg);
      }
      f[i] = Math.max(SITE_EXACT, v);
    }
  return f;
}

/** Signed distance from the water's edge (− inside the channel), within `reach` of it. */
function edgeField(tc: TerrainComposer, river: River, reach: number): Float32Array {
  const f = pooled('edge', (k) => new Float32Array(k), tc.cols * tc.rows).fill(SITE_CAP + reach);
  const p = river.points;
  for (let k = 0; k + 1 < p.length; k++) {
    const a = p[k];
    const b = p[k + 1];
    const R = Math.max(river.widths[k], river.widths[k + 1]) / 2 + reach;
    const ex = b.x - a.x;
    const ez = b.y - a.y;
    const l2 = ex * ex + ez * ez || 1;
    tc.forEachIn(rectXZ(Math.min(a.x, b.x) - R, Math.min(a.y, b.y) - R, Math.max(a.x, b.x) + R, Math.max(a.y, b.y) + R), (i, x, z) => {
      const t = Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.y) * ez) / l2));
      const px = x - (a.x + ex * t);
      const pz = z - (a.y + ez * t);
      const d = Math.sqrt(px * px + pz * pz) - (river.widths[k] + (river.widths[k + 1] - river.widths[k]) * t) / 2;
      if (d < f[i]) f[i] = d;
    });
  }
  return f;
}

/** River surface by z (the valley river runs north–south): the reference "floor" for the strata. */
function surfaceByZ(river: River): (z: number) => number {
  const pts = river.points.map((p, i) => [p.y, river.surfaceY[i]] as [number, number]).sort((a, b) => a[0] - b[0]);
  return (z: number) => {
    if (z <= pts[0][0]) return pts[0][1];
    for (let i = 1; i < pts.length; i++)
      if (z <= pts[i][0]) {
        const [z0, s0] = pts[i - 1];
        const [z1, s1] = pts[i];
        return s0 + ((s1 - s0) * (z - z0)) / (z1 - z0 || 1);
      }
    return pts[pts.length - 1][1];
  };
}

/** River centre x by z. */
function riverXByZ(river: River): (z: number) => number {
  const pts = river.points.map((p) => [p.y, p.x] as [number, number]).sort((a, b) => a[0] - b[0]);
  return (z: number) => {
    if (z <= pts[0][0]) return pts[0][1];
    for (let i = 1; i < pts.length; i++)
      if (z <= pts[i][0]) {
        const [z0, x0] = pts[i - 1];
        const [z1, x1] = pts[i];
        return x0 + ((x1 - x0) * (z - z0)) / (z1 - z0 || 1);
      }
    return pts[pts.length - 1][1];
  };
}

/** Strata bed boundaries above the river surface (m). */
function strataBounds(rng: Rng): number[] {
  const out: number[] = [];
  let b = rng.range(3, 4.5);
  out.push(b);
  while (b < 200) {
    b += rng.chance(BED.cliffChance) ? rng.range(BED.cliffMin, BED.cliffMax) : rng.range(BED.min, BED.max);
    out.push(b);
  }
  return out;
}
function quantize(bounds: number[], v: number): number {
  if (v < bounds[0]) return v;
  let lo = 0;
  let hi = bounds.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (bounds[mid] <= v) lo = mid;
    else hi = mid - 1;
  }
  return bounds[lo] + TILT * (v - bounds[lo]);
}

/** Inside the playable interior (away from the sheer rim of the world): 1, fading to 0 toward the rim. */
/** The level bounds the current build uses (set by shapeTerrain from ctx.bounds): `interior` fades toward its edges. */
let RIM: Box3 = box3(-294, -40, -294, 294, 220, 294);
/** Fades (m inside the bounds) toward the west / east edges, the north edge and the south edge. */
const RIM_FADE = { x: [62, 42], north: [56, 38], south: [44, 28] } as const;
function interior(x: number, z: number): number {
  const B = RIM;
  const dx = Math.min(x - B.min.x, B.max.x - x);
  return smoothstep(RIM_FADE.x[1], RIM_FADE.x[0], dx) * smoothstep(RIM_FADE.north[1], RIM_FADE.north[0], B.max.z - z) * smoothstep(RIM_FADE.south[1], RIM_FADE.south[0], z - B.min.z);
}

// ---------------------------------------------------------------------------------------------- shapeTerrain
function shapeTerrain(tc: TerrainComposer, ctx: LandformCtx, opts: LandformOptions = {}): void {
  const t0 = performance.now();
  RIM = ctx.bounds;
  const rng = ctx.rng;
  const seed = rng.int(1, 1 << 28);
  const n = tc.cols * tc.rows;
  const h0 = pooled('h0', (k) => new Float64Array(k), n);
  h0.set(tc.heights);
  const siteD = siteField(tc, ctx.sites, pooled('siteD', (k) => new Float32Array(k), n));
  // protected ground (e.g. the ascent's seal cliffs) counts as a site: no height change, no solid
  if (opts.protect) for (let r = 0; r < tc.rows; r++) for (let c = 0; c < tc.cols; c++) if (opts.protect(tc.vx(c), tc.vz(r))) siteD[r * tc.cols + c] = -1;
  prof('sites', t0);
  const mask = pooled('mask', (k) => new Float32Array(k), n);
  for (let i = 0; i < n; i++) mask[i] = smooth01(siteD[i] / SITE_BLEND);
  const edge = edgeField(tc, ctx.river, 30);
  prof('edge', t0);
  const surfZ = surfaceByZ(ctx.river);
  const riverX = riverXByZ(ctx.river);
  const cs = tc.cellSize;
  const cols = tc.cols;
  // the reference ground the terraces, set pieces and gullies measure heights from: the river surface at the same z
  // (a valley along its river), or the caller's floor (the ascent: its shelf elevations)
  const ref = pooled('ref', (k) => new Float32Array(k), n);
  for (let r = 0; r < tc.rows; r++) {
    const z = tc.vz(r);
    const sz = surfZ(z);
    for (let c = 0; c < cols; c++) ref[r * cols + c] = opts.floorRef ? opts.floorRef(tc.vx(c), z) : sz;
  }
  // base slope (4 m baseline) of the pre-landform terrain
  const slope0 = pooled('slope0', (k) => new Float32Array(k), n);
  for (let r = 0; r < tc.rows; r++)
    for (let c = 0; c < cols; c++) {
      const cl = Math.max(0, c - 1);
      const cr = Math.min(cols - 1, c + 1);
      const rd = Math.max(0, r - 1);
      const ru = Math.min(tc.rows - 1, r + 1);
      const gx = (h0[r * cols + cr] - h0[r * cols + cl]) / ((cr - cl) * cs);
      const gz = (h0[ru * cols + c] - h0[rd * cols + c]) / ((ru - rd) * cs);
      slope0[r * cols + c] = (Math.atan(Math.sqrt(gx * gx + gz * gz)) * 180) / Math.PI;
    }
  const st: State = {
    cols,
    rows: tc.rows,
    ox: tc.originX,
    oz: tc.originZ,
    cs,
    siteD,
    mask,
    edge,
    h0,
    low: pooled('low', (k) => new Uint8Array(k), n),
    seed,
    gullies: [],
    outcrops: [],
    slots: [],
    features: [],
    shapeMs: 0,
    riverRiffle: () => 0,
    dense: !!opts.dense,
    riverLen: [],
  };
  STATES.set(ctx, st);
  for (let i = 0; i < n; i++) st.low[i] = h0[i] - ref[i] < LOW_GROUND ? 1 : 0;
  const H = tc.heights;

  prof('slope0', t0);
  // --- 1. strata terraces + knolls / hollows
  const slotKeep = opts.noSlots ? null : selectSlots(tc, st, rng);
  prof('slots', t0);
  const bounds = strataBounds(rng);
  const thick = bounds.filter((_, k) => k % 2 === 0);
  // the low-frequency noise fields (30–60 m wavelengths) on a 6 m lattice, bilinear in between
  const wobF = coarse(tc, (x, z) => WOBBLE * fbm(x, z, seed + 11, 48, 3));
  const gateF = coarse(tc, (x, z) => fbm(x, z, seed + 13, 60, 2));
  const knollF = coarse(tc, (x, z) => fbm(x, z, seed + 17, 30, 3));
  prof('noise', t0);
  for (let r = 0; r < tc.rows; r++) {
    const z = tc.vz(r);
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      const m = mask[i];
      if (m <= 0) continue;
      const x = tc.vx(c);
      const v = h0[i] - ref[i];
      const s0 = slope0[i];
      // terraces: wobbling bed contours, gated by low-frequency noise (unterraced stretches = natural ramps)
      const wob = wobF(c, r);
      const gate = s0 >= 42 ? 1 : Math.max(smoothstep(-0.025, 0.025, gateF(c, r) + 0.18), smoothstep(34, 42, s0));
      // steep walls (> 44° before) step in double beds: 9–11 m cliff bands with 4–6 m ledges instead of 2 m slivers
      const steepW = s0 <= STEEP_DEG - 1 ? 0 : s0 >= STEEP_DEG + 1 ? 1 : smoothstep(STEEP_DEG - 1, STEEP_DEG + 1, s0);
      const qv = steepW >= 1 ? quantize(thick, v + wob) : steepW <= 0 ? quantize(bounds, v + wob) : quantize(bounds, v + wob) * (1 - steepW) + quantize(thick, v + wob) * steepW;
      const dq = qv - wob - v;
      let dh = opts.noTerraces ? 0 : gate * dq * (slotKeep ? 1 - slotKeep[i] : 1); // terraces run out to the world's rim too (its walls become stepped cliffs, never climbable)
      // knolls and hollows on the gentle floor, away from the river
      if (!opts.noKnolls && s0 < 12 && edge[i] > 3) {
        const inner = interior(x, z);
        if (inner > 0) dh += inner * KNOLL_AMP * knollF(c, r) * (1 - smoothstep(6, 12, s0)) * smoothstep(3, 12, edge[i]);
      }
      H[i] = h0[i] + dh * m;
    }
  }

  // 1-vertex slivers (a spine or a channel the bed wobble leaves between two risers) become plain shelf / riser
  prof('strata', t0);
  despeckle(tc, st);
  prof('despeckle', t0);
  // --- no pits: a closed depression the terraces left deeper than PIT_MAX is filled (before the gullies and slots,
  // which are open by design: a gully runs out at its mouth and climbs out by ramps at its head and at every site)
  fillPits(tc, st);
  prof('pits', t0);
  // --- 2. outcrops (cuestas) on open, gentle ground
  const cand: number[] = [];
  for (let r = 4; r < tc.rows - 4; r += 3)
    for (let c = 4; c < cols - 4; c += 3) {
      const i = r * cols + c;
      // open, gentle ground near the paths (within NEAR_PATH of a site), on the valley floor or its lower sides
      if (slope0[i] < 9 && siteD[i] > (opts.dense ? 11 : 20) && siteD[i] < NEAR_PATH && edge[i] > (opts.dense ? 14 : 22) && h0[i] - ref[i] < LOW_GROUND && interior(tc.vx(c), tc.vz(r)) > 0.99) cand.push(i);
    }
  shuffle(cand, rng);
  const dirs: [number, number][] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  for (const i of cand) {
    if (opts.noOutcrops || st.outcrops.length >= 16) break;
    const c = i % cols;
    const x = tc.vx(c);
    const z = tc.vz((i - c) / cols);
    if (st.outcrops.some((o) => Math.hypot(o.x - x, o.z - z) < (opts.dense ? 32 : 42)) || st.slots.some((o) => Math.hypot(o.x - x, o.z - z) < (opts.dense ? 36 : 45))) continue;
    const [dx, dz] = rng.pick(dirs);
    const o: Outcrop = { x, z, dx, dz, a: rng.range(9, 13), b: rng.range(8, 11), h: rng.range(2.5, 3.3) };
    const R = Math.max(o.a, o.b) + 3;
    // the whole footprint must be outside sites (with blend room) and gentle
    let ok = true;
    tc.forEachIn(rectXZ(x - R, z - R, x + R, z + R), (j) => {
      if (siteD[j] < 3 || edge[j] < 6) ok = false;
    });
    if (!ok) continue;
    st.outcrops.push(o);
    const uc = 0.45 * o.a;
    tc.forEachIn(rectXZ(x - R, z - R, x + R, z + R), (j, px, pz) => {
      const u = (px - x) * dx + (pz - z) * dz;
      const w = -(px - x) * dz + (pz - z) * dx;
      const p = u < uc ? smoothstep(-o.a, uc, u) : 1 - smoothstep(uc, uc + 2.6, u);
      const q = 1 - smoothstep(0.25 * o.b, o.b, Math.abs(w));
      H[j] += o.h * p * q * mask[j];
    });
    st.features.push({ kind: 'outcrop', name: `outcrop ${st.outcrops.length}`, x: x + dx * (uc + 12) + dz * 6, z: z + dz * (uc + 12) + dx * 6, y: 0, tx: x + dx * uc, tz: z + dz * uc, note: `${(2 * o.a).toFixed(0)} × ${(2 * o.b).toFixed(0)} m, crest ${o.h.toFixed(1)} m, scarp to ${dx ? (dx > 0 ? '+x' : '−x') : dz > 0 ? '+z' : '−z'}` });
  }

  prof('outcrops', t0);
  if (!opts.noSlots) shapeSlots(tc, st);
  // --- 3. gullies: from the foot of the valley sides down to the river, along x
  const zs: number[] = [];
  for (let z = -250; z <= 250; z += 22) zs.push(z + rng.range(-6, 6));
  shuffle(zs, rng);
  for (const z0 of zs) {
    if (opts.noGullies || st.gullies.length >= 9) break;
    const side = rng.chance(0.5) ? 1 : -1;
    const rx = riverX(z0);
    const sample = (x: number) => {
      const c = Math.round((x - tc.originX) / cs);
      const r = Math.round((z0 - tc.originZ) / cs);
      return c >= 0 && c < cols && r >= 0 && r < tc.rows ? r * cols + c : -1;
    };
    // mouth: 4 m outside the water's edge
    let x = rx;
    let guard = 0;
    while (guard++ < 60) {
      const i = sample(x);
      if (i < 0 || edge[i] >= 4) break;
      x += side * 2;
    }
    const mouthX = x;
    // head: where the side rises 6 m above the river or turns steeper than 24°
    let headX = NaN;
    for (let k = 0; k < 70; k++) {
      x += side * 2;
      const i = sample(x);
      if (i < 0) break;
      if (h0[i] - ref[i] > 6 || slope0[i] > 24) {
        headX = x + side * 4;
        break;
      }
    }
    if (!Number.isFinite(headX)) continue;
    const len = Math.abs(headX - mouthX);
    if (len < 26 || len > 110) continue;
    // mostly open ground (sites crossing it are fine: the gully fades out there and climbs back to the surface)
    let open = 0;
    let tot = 0;
    for (let xx = mouthX; Math.abs(xx - mouthX) <= len; xx += side * 2) {
      const i = sample(xx);
      if (i < 0) continue;
      tot++;
      if (siteD[i] > 8) open++;
      if (interior(xx, z0) < 1) tot += 100;
    }
    if (open < 0.55 * tot) continue;
    if (st.gullies.some((g) => Math.abs(g.z0 - z0) < 30)) continue;
    if (st.slots.some((sl) => { const [a0, b0, a1, b1] = slotRect(sl, 6); return z0 + 8 > b0 && z0 - 8 < b1 && Math.max(mouthX, headX) > a0 && Math.min(mouthX, headX) < a1; })) continue;
    const g: Gully = { mouthX, headX, z0, amp: rng.range(1.5, 3), period: rng.range(12, 18), phase: rng.range(0, 6.28), floorW: rng.range(3.2, 4.5), depth: opts.dense ? rng.range(2.1, 2.6) : rng.range(2.8, 4.4), side }; // dense (the ascent): ≤ 2.6 m lips, a jump out anywhere
    st.gullies.push(g);
    carveGully(tc, st, g);
    const mid = (mouthX + headX) / 2;
    st.features.push({ kind: 'gully', name: `gully ${st.gullies.length}`, x: mid, z: gullyZ(g, mid) - 12, y: 0, tx: mid, tz: gullyZ(g, mid), note: `${len.toFixed(0)} m long, floor ${g.floorW.toFixed(1)} m, up to ${g.depth.toFixed(1)} m deep` });
  }

  prof('gullies', t0);
  // --- 4. the river bed (applied by carveRiver after this call)
  if (!opts.noRiver) installRiverShaper(tc, ctx, st);
  st.shapeMs = performance.now() - t0;
}

/** Slot ravines: 1–2 per valley on open, gentle ground off the sites (wall-kick alleys + a high rim line). Chosen on the
 *  pre-landform ground (before the terraces, which then leave their footprint alone); shaped by `shapeSlots`. */
function selectSlots(tc: TerrainComposer, st: State, rng: Rng): Float32Array {
  const cols = tc.cols;
  const keep = pooled('keep', (k) => new Float32Array(k), cols * tc.rows).fill(0); // 1 = no terracing here (the slot's footprint; a short fade: a long one leaves partial risers)
  const cand: number[] = [];
  for (let r = 6; r < tc.rows - 6; r += 3)
    for (let c = 6; c < cols - 6; c += 3) {
      const i = r * cols + c;
      if (st.siteD[i] > (st.dense ? 9 : 16) && st.siteD[i] < NEAR_PATH && st.edge[i] > (st.dense ? 10 : 16) && st.low[i] && interior(tc.vx(c), tc.vz(r)) > 0.99) cand.push(i);
    }
  shuffle(cand, rng);
  let tries = 0;
  for (const i of cand) {
    if (st.slots.length >= 2) break;
    const c = i % cols;
    const x = tc.vx(c);
    const z = tc.vz((i - c) / cols);
    if (st.slots.some((o) => Math.hypot(o.x - x, o.z - z) < 90)) continue;
    const axis: 'x' | 'z' = rng.chance(0.5) ? 'x' : 'z';
    const rise = rng.range(5, 6.2);
    const gaps = [rng.range(2.6, 3.2), rng.range(3.4, 4), rng.range(2.5, 3)];
    const outer = Math.max(...gaps) / 2 + 1.4;
    const sl: Slot = { x, z, axis, floor: 0, rise, half: 13, ramp: 9, gaps, outer, plateau: outer + 2.2, flank: rise / Math.tan((33 * Math.PI) / 180) };
    const [x0, z0, x1, z1] = slotRect(sl, 0);
    // quick reject on the footprint's corners, then the full check: gentle, open, off-site
    const vi = (px: number, pz: number) => Math.round((pz - tc.originZ) / tc.cellSize) * cols + Math.round((px - tc.originX) / tc.cellSize);
    if ([vi(x0, z0), vi(x1, z0), vi(x0, z1), vi(x1, z1)].some((j) => j < 0 || j >= tc.heights.length || st.siteD[j] < 6 || st.edge[j] < 6)) continue;
    if (++tries > 200) break;
    let ok = true;
    let sum = 0;
    let n = 0;
    let lo = Infinity;
    let hi = -Infinity;
    tc.forEachIn(rectXZ(x0 - 4, z0 - 4, x1 + 4, z1 + 4), (j) => {
      if (st.siteD[j] < 4 || st.edge[j] < 6) ok = false;
      const h = tc.heights[j];
      sum += h;
      n++;
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    });
    if (!ok || hi - lo > 4) continue;
    sl.floor = sum / n;
    st.slots.push(sl);
    const [k0, l0, k1, l1] = slotRect(sl, 10);
    tc.forEachIn(rectXZ(k0, l0, k1, l1), (j, px, pz) => {
      const dx = Math.max(x0 - px, 0, px - x1);
      const dz = Math.max(z0 - pz, 0, pz - z1);
      keep[j] = Math.max(keep[j], 1 - smoothstep(0, 2, Math.sqrt(dx * dx + dz * dz)));
    });
  }
  return keep;
}

/** The slot's footprint rectangle (x0, z0, x1, z1), grown by `pad`. */
function slotRect(sl: Slot, pad: number): [number, number, number, number] {
  const U = sl.half + sl.ramp + 1 + pad;
  const W = sl.plateau + sl.flank + 1 + pad;
  return sl.axis === 'x' ? [sl.x - U, sl.z - W, sl.x + U, sl.z + W] : [sl.x - W, sl.z - U, sl.x + W, sl.z + U];
}

function shapeSlots(tc: TerrainComposer, st: State): void {
  st.slots.forEach((sl, k) => {
    const [x0, z0, x1, z1] = slotRect(sl, 0);
    const { x, z, axis } = sl;
    tc.forEachIn(rectXZ(x0, z0, x1, z1), (j, px, pz) => {
      const u = Math.abs(axis === 'x' ? px - x : pz - z);
      const w = Math.abs(axis === 'x' ? pz - z : px - x);
      const along = u <= sl.half ? 1 : Math.max(0, 1 - (u - sl.half) / sl.ramp);
      const across = w <= sl.plateau ? 1 : Math.max(0, 1 - (w - sl.plateau) / sl.flank);
      const top = sl.floor + sl.rise * Math.min(along, across);
      const m = st.mask[j];
      if (w <= sl.outer + 0.01) tc.heights[j] += (sl.floor - tc.heights[j]) * m; // the slot floor (under the walls too)
      else if (top > tc.heights[j]) tc.heights[j] += (top - tc.heights[j]) * m;
    });
    const U = sl.half + sl.ramp + 1;
    const fx = axis === 'x' ? x - U - 8 : x + 4;
    const fz = axis === 'x' ? z + 4 : z - U - 8;
    st.features.push({ kind: 'slot-ravine', name: `slot ravine ${k + 1}`, x: fx, z: fz, y: 0, tx: x, tz: z, note: `walls ${sl.gaps.map((g) => g.toFixed(1)).join(' / ')} m apart, ${sl.rise.toFixed(1)} m tall, ${2 * sl.half} m long (+ ${sl.ramp} m stepped ends)` });
  });
}

/** A noise field sampled every 3rd vertex (6 m) and interpolated bilinearly: f(col, row). */
function coarse(tc: TerrainComposer, fn: (x: number, z: number) => number): (c: number, r: number) => number {
  const S = 3;
  const cw = Math.ceil((tc.cols - 1) / S) + 1;
  const rw = Math.ceil((tc.rows - 1) / S) + 1;
  const v = new Float32Array(cw * rw);
  for (let j = 0; j < rw; j++) for (let k = 0; k < cw; k++) v[j * cw + k] = fn(tc.vx(k * S), tc.vz(j * S));
  return (c: number, r: number) => {
    const k = Math.min(cw - 2, Math.floor(c / S));
    const j = Math.min(rw - 2, Math.floor(r / S));
    const tx = c / S - k;
    const tz = r / S - j;
    const i = j * cw + k;
    return (v[i] * (1 - tx) + v[i + 1] * tx) * (1 - tz) + (v[i + cw] * (1 - tx) + v[i + cw + 1] * tx) * tz;
  };
}

/** 3 × 3 median where it differs from the vertex by > 1.2 m (only where the pass may change heights): removes 1-vertex
 *  spines and channels between quantised risers, keeps the steps themselves (a median preserves edges). */
function despeckle(tc: TerrainComposer, st: State): void {
  const H = tc.heights;
  const C = tc.cols;
  const src = pooled('src', (k) => new Float64Array(k), H.length);
  src.set(H);
  const w = new Float64Array(9);
  for (let r = 1; r < tc.rows - 1; r++)
    for (let c = 1; c < C - 1; c++) {
      const i = r * C + c;
      if (st.mask[i] <= 0) continue;
      // cheap pre-check: a sliver differs from the mean of its 4 neighbours by > 1 m
      const mean4 = (src[i - 1] + src[i + 1] + src[i - C] + src[i + C]) / 4;
      if (Math.abs(mean4 - src[i]) < 1) continue;
      let k = 0;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) w[k++] = src[i + dr * C + dc];
      w.sort();
      const m = w[4];
      if (Math.abs(m - src[i]) > 1.2) H[i] = src[i] + (m - src[i]) * st.mask[i];
    }
  // trenches 1–2 vertices wide (along x, z or a diagonal) deeper than PIT_MAX: fill their floor up to 0.2 m under the
  // lower lip (a partial fill would leave a 45–52° step) (a slot between two risers is not a gully: those are carved later, on purpose)
  for (let pass = 0; pass < 1; pass++)
    for (let r = 2; r < tc.rows - 2; r++)
      for (let c = 2; c < C - 2; c++) {
        const i = r * C + c;
        if (st.mask[i] <= 0) continue;
        for (const d of [1, C, C + 1, C - 1]) {
          const lip1 = Math.min(H[i - d], H[i + d]);
          if (lip1 - H[i] > PIT_MAX) H[i] += (lip1 - 0.2 - H[i]) * st.mask[i];
          const lip2 = Math.min(H[i - d], H[i + 2 * d]);
          const floor2 = Math.max(H[i], H[i + d]);
          if (lip2 - floor2 > PIT_MAX) {
            H[i] = Math.max(H[i], H[i] + (lip2 - 0.2 - H[i]) * st.mask[i]);
            H[i + d] = Math.max(H[i + d], H[i + d] + (lip2 - 0.2 - H[i + d]) * st.mask[i + d]);
          }
        }
      }
}

/** Deepest closed depression (m) the landform pass may leave: a jump + double jump gets out (ENVELOPE.safeDoubleStep 3.2). */
export const PIT_MAX = 2.4;

/**
 * Priority-flood from the outlets (the grid border and the river channel): the spill level of every vertex; where the
 * landform pass may change heights (mask > 0) a vertex more than PIT_MAX below its spill level is raised to it − PIT_MAX.
 * Quantised terraces turn a shallow hollow (or a dip of the contour wobble) into a 4–5 m pit; this undoes that.
 */
function fillPits(tc: TerrainComposer, st: State): void {
  const H = tc.heights;
  const C = tc.cols;
  const n = C * tc.rows;
  const spill = pooled('spill', (k) => new Float64Array(k), n);
  const done = pooled('done', (k) => new Uint8Array(k), n).fill(0);
  // bucketed priority flood (0.05 m buckets: the order within a bucket does not matter at this tolerance)
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < n; i++) {
    if (H[i] < lo) lo = H[i];
    if (H[i] > hi) hi = H[i];
  }
  const Q = 0.05;
  const nb = Math.ceil((hi - lo) / Q) + 2;
  const head = new Int32Array(nb).fill(-1);
  const link = pooled('link', (k) => new Int32Array(k), n);
  const push = (i: number) => {
    const b = Math.floor((spill[i] - lo) / Q);
    link[i] = head[b];
    head[b] = i;
  };
  for (let i = 0; i < n; i++) {
    const c = i % C;
    const r = (i - c) / C;
    if (c === 0 || r === 0 || c === C - 1 || r === tc.rows - 1 || st.edge[i] < 0) {
      spill[i] = H[i];
      done[i] = 1;
      push(i);
    }
  }
  for (let b = 0; b < nb; b++)
    while (head[b] >= 0) {
      const i = head[b];
      head[b] = link[i];
      const c = i % C;
      for (const j of [c > 0 ? i - 1 : -1, c < C - 1 ? i + 1 : -1, i - C, i + C]) {
        if (j < 0 || j >= n || done[j]) continue;
        done[j] = 1;
        spill[j] = Math.max(H[j], spill[i]);
        push(j);
      }
    }
  for (let i = 0; i < n; i++) {
    // a pit deeper than PIT_MAX is filled up to 0.3 m under its spill level (a partial fill would leave a 2.4 m step:
    // exactly the 45–52° band the motor dislikes)
    if (spill[i] - H[i] > PIT_MAX && st.mask[i] > 0) H[i] += (spill[i] - 0.3 - H[i]) * st.mask[i];
  }
}

function shuffle<T>(a: T[], rng: Rng): void {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
}

const gullyZ = (g: Gully, x: number) => g.z0 + g.amp * Math.sin((x - g.mouthX) / g.period + g.phase);
/** Depth taper along a gully: 0 at the mouth, full after 12 m, back to 0 over the last 11 m to the head. */
const gullyTaper = (g: Gully, x: number) => {
  const fromMouth = (x - g.mouthX) * g.side;
  const toHead = (g.headX - x) * g.side;
  return smoothstep(0, 12, fromMouth) * smoothstep(0, 11, toHead);
};

function carveGully(tc: TerrainComposer, st: State, g: Gully): void {
  const H = tc.heights;
  const x0 = Math.min(g.mouthX, g.headX);
  const x1 = Math.max(g.mouthX, g.headX);
  const reach = g.floorW / 2 + g.amp + 6;
  // floor profile along x: today's ground on the centreline (terraces included), smoothed over ± 6 m so a riser the
  // gully crosses becomes a ≤ 25° ramp in its floor, minus the tapered depth
  const Hc = tc.heights;
  const floorAt = (x: number) => {
    let s = 0;
    let k = 0;
    for (let d = -6; d <= 6; d += 2) {
      s += sampleH(Hc as Float64Array, st, x + d, gullyZ(g, x + d));
      k++;
    }
    return s / k - g.depth * gullyTaper(g, x);
  };
  const floors = new Map<number, number>();
  tc.forEachIn(rectXZ(x0, g.z0 - reach, x1, g.z0 + reach), (i, x, z) => {
    let f = floors.get(x);
    if (f === undefined) floors.set(x, (f = floorAt(x)));
    const off = Math.abs(z - gullyZ(g, x));
    const target = f + Math.max(0, off - g.floorW / 2) * GULLY_WALL;
    if (target < H[i]) H[i] += (target - H[i]) * st.mask[i];
  });
}

function sampleH(h: Float64Array, st: State, x: number, z: number): number {
  const fx = Math.max(0, Math.min(st.cols - 1.000001, (x - st.ox) / st.cs));
  const fz = Math.max(0, Math.min(st.rows - 1.000001, (z - st.oz) / st.cs));
  const c = Math.floor(fx);
  const r = Math.floor(fz);
  const tx = fx - c;
  const tz = fz - r;
  const n = st.cols;
  return (h[r * n + c] * (1 - tx) + h[r * n + c + 1] * tx) * (1 - tz) + (h[(r + 1) * n + c] * (1 - tx) + h[(r + 1) * n + c + 1] * tx) * tz;
}

// ---------------------------------------------------------------------------------------------- river character
/** Centre depth above which a stretch is left alone (pools, the plunge pool, the mouths): no new pools, no shallower hazards. */
const RIVER_DEEP = 1.25;
/** Surface gradient (m/m) above which a stretch is a fall and left alone. */
const RIVER_STEEP = 0.12;

function installRiverShaper(tc: TerrainComposer, ctx: LandformCtx, st: State): void {
  const r = ctx.river;
  const p = r.points;
  const len: number[] = [];
  const cum: number[] = [0];
  for (let k = 0; k + 1 < p.length; k++) {
    len.push(Math.hypot(p[k + 1].x - p[k].x, p[k + 1].y - p[k].y) || 1);
    cum.push(cum[k] + len[k]);
  }
  st.riverLen = cum;
  // signed bend per point (+ = turning left), smoothed over its neighbours
  const turn = p.map((_, k) => {
    if (k === 0 || k === p.length - 1) return 0;
    const ax = p[k].x - p[k - 1].x;
    const az = p[k].y - p[k - 1].y;
    const bx = p[k + 1].x - p[k].x;
    const bz = p[k + 1].y - p[k].y;
    return Math.atan2(ax * bz - az * bx, ax * bx + az * bz);
  });
  const bend = turn.map((_, k) => (turn[Math.max(0, k - 1)] + 2 * turn[k] + turn[Math.min(p.length - 1, k + 1)]) / 4);
  const steep = len.map((l, k) => Math.abs(r.surfaceY[k + 1] - r.surfaceY[k]) / l > RIVER_STEEP);
  const seed = st.seed;
  const riffle = (s: number) => smoothstep(0.05, 0.4, valueNoise(s / 38, 0.5, seed + 23));
  st.riverRiffle = riffle;
  tc.riverShaper = (target: number, k: CarveSample) => {
    const m = st.mask[k.i] * interior(k.x, k.z);
    if (m <= 0 || k.depth > RIVER_DEEP || steep[k.seg] || (k.seg > 0 && steep[k.seg - 1]) || (k.seg + 1 < steep.length && steep[k.seg + 1])) return target;
    const a = p[k.seg];
    const ex = p[k.seg + 1].x - a.x;
    const ez = p[k.seg + 1].y - a.y;
    const sideSign = Math.sign(ex * (k.z - a.y) - ez * (k.x - a.x)) || 1; // + = left of the flow
    const b = bend[k.seg] + (bend[k.seg + 1] - bend[k.seg]) * k.t;
    const inner = Math.sign(b) === sideSign ? Math.min(1, Math.abs(b) / 0.2) : 0;
    const outer = Math.sign(b) === -sideSign ? Math.min(1, Math.abs(b) / 0.2) : 0;
    const s = cum[k.seg] + k.t * len[k.seg];
    const hw = k.halfWidth;
    let nt: number;
    if (k.dist < hw) {
      const u = k.dist / hw;
      const cur = k.surfaceY - target;
      let want = cur;
      // riffles: a shallow rocky stretch
      want = Math.min(want, cur + (0.42 + 0.25 * u - cur) * riffle(s));
      // a rough bed (only ever shallower)
      want -= 0.2 * Math.max(0, valueNoise(k.x / 2.2, k.z / 2.2, seed + 29));
      // gravel bar on the inside of a bend, peaking at 0.75 of the half-width
      const bar = inner * Math.max(0, 1 - Math.abs(u - 0.78) / 0.2);
      if (bar > 0) want = Math.min(want, want + (-0.15 - want) * bar);
      if (u < 0.4) want = Math.max(want, Math.min(cur, 0.32));
      nt = k.surfaceY - Math.min(cur, want);
    } else {
      // banks: a cut bank on the outside of a bend (≤ 34°), a gravel beach on the inside (≥ 11°)
      const deg = Math.max(11, Math.min(34, 18 + 16 * outer - 7 * inner + 4 * valueNoise(s / 14, 2.5, seed + 31)));
      nt = k.surfaceY + (k.dist - hw) * Math.tan((deg * Math.PI) / 180);
    }
    return target + (nt - target) * m;
  };
}

// ---------------------------------------------------------------------------------------------- placeRocks
class RockPlacer {
  readonly hf: Heightfield;
  count = 0;
  readonly counts: Record<string, number> = {};
  private blockers: Box3[] = [];

  constructor(
    readonly b: LevelBuilder,
    readonly st: State,
    readonly sites: readonly Site[],
    readonly bounds: Box3,
  ) {
    this.hf = b.hf;
    const keepDecor = new Set(['torii', 'lantern', 'stoneLantern', 'banner', 'house', 'pagoda', 'fence', 'boat', 'bridge']);
    for (const d of b.decor) if (keepDecor.has(d.kind)) this.blockers.push(box3(d.pos.x - 2, -1e3, d.pos.z - 2, d.pos.x + 2, 1e3, d.pos.z + 2));
    for (const z of b.zones) if (z.kind === 'deepWater') this.blockers.push(z.box);
    // bamboo groves become 'thicket' zones after this pass, and a thicket may hold no other solid: keep rocks out of
    // every grove's footprint (canes linked within 6 m), grown by 2 m
    const bam = b.decor.filter((d) => d.kind === 'bamboo');
    const parent = bam.map((_, i) => i);
    const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    for (let i = 0; i < bam.length; i++)
      for (let j = i + 1; j < bam.length; j++)
        if (Math.abs(bam[i].pos.x - bam[j].pos.x) < 6 && Math.abs(bam[i].pos.z - bam[j].pos.z) < 6) parent[find(i)] = find(j);
    const groves = new Map<number, Box3>();
    bam.forEach((d, i) => {
      const k = find(i);
      const g = groves.get(k);
      if (!g) groves.set(k, box3(d.pos.x - 2, -1e3, d.pos.z - 2, d.pos.x + 2, 1e3, d.pos.z + 2));
      else {
        g.min.x = Math.min(g.min.x, d.pos.x - 2);
        g.min.z = Math.min(g.min.z, d.pos.z - 2);
        g.max.x = Math.max(g.max.x, d.pos.x + 2);
        g.max.z = Math.max(g.max.z, d.pos.z + 2);
      }
    });
    this.blockers.push(...groves.values());
  }

  /** Terrain min / max under a box footprint (exact for the bilinear surface). */
  range(x0: number, z0: number, x1: number, z1: number): { min: number; max: number } {
    return terrainRangeExact(this.hf, this.b.terrain, { x0, z0, x1, z1 });
  }

  siteFree(box: Box3): boolean {
    if (siteTouching(this.sites, box)) return false;
    const st = this.st;
    const c0 = Math.max(0, Math.floor((box.min.x - 1 - st.ox) / st.cs));
    const c1 = Math.min(st.cols - 1, Math.ceil((box.max.x + 1 - st.ox) / st.cs));
    const r0 = Math.max(0, Math.floor((box.min.z - 1 - st.oz) / st.cs));
    const r1 = Math.min(st.rows - 1, Math.ceil((box.max.z + 1 - st.oz) / st.cs));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (st.siteD[r * st.cols + c] < 0.6) return false;
    return true;
  }

  /** Can `box` be added: inside the play area, off every site, clear of trunks by TREE.minGap, of other solids by
   *  MIN_SOLID_GAP unless it overlaps them (`touch` lets it overlap: stacks, step blocks). */
  fits(box: Box3, touch = false, ignoreTrunks = false): boolean {
    const B = this.bounds;
    if (box.min.x < B.min.x + 6 || box.max.x > B.max.x - 6 || box.min.z < B.min.z + 6 || box.max.z > B.max.z - 6) return false;
    if (!this.siteFree(box)) return false;
    for (const k of this.blockers) if (boxXZOverlap(k, box, 0) && k.max.y > box.min.y - 1) return false;
    const G = TREE.minGap + 0.05;
    for (const s of this.b.query(box3(box.min.x - G, box.min.y - 3, box.min.z - G, box.max.x + G, box.max.y + 3, box.max.z + G))) {
      if (s.tag === 'trunk') {
        if (ignoreTrunks) continue;
        return false; // within the trunk clearance
      }
      if (!touch && boxXZOverlap(s.box, box, 0)) return false;
      if (wedge(s.box, box)) return false;
    }
    const g = MIN_SOLID_GAP + 0.05;
    for (const s of this.b.query(box3(box.min.x - g, box.min.y - g, box.min.z - g, box.max.x + g, box.max.y + g, box.max.z + g))) if (!(ignoreTrunks && s.tag === 'trunk') && wedge(s.box, box)) return false;
    return true;
  }

  add(box: Box3, material: SolidMaterial, tag: string, climbable = false): Solid | null {
    if (this.count >= ROCK_BUDGET || !(box.max.x - box.min.x > 0.05 && box.max.y - box.min.y > 0.05 && box.max.z - box.min.z > 0.05)) return null;
    this.count++;
    this.counts[tag] = (this.counts[tag] ?? 0) + 1;
    return this.b.solid(box3(R3(box.min.x), R3(box.min.y), R3(box.min.z), R3(box.max.x), R3(box.max.y), R3(box.max.z)), material, { tag, climbable });
  }

  /** A rock standing on the terrain: footprint x0…x1 / z0…z1, `rise` above the HIGHEST ground under it (flat top), sunk 0.5 m below the lowest. */
  rockBox(x0: number, z0: number, x1: number, z1: number, rise: number): Box3 {
    const { min, max } = this.range(x0, z0, x1, z1);
    return box3(x0, min - 0.5, z0, x1, max + rise, z1);
  }

  tryRock(x0: number, z0: number, x1: number, z1: number, rise: number, tag = 'rock', climbable = false, touch = false): Solid | null {
    const box = this.rockBox(x0, z0, x1, z1, rise);
    if (!this.fits(box, touch)) return null;
    return this.add(box, 'rock', tag, climbable);
  }
}

const boxXZOverlap = (a: Box3, b: Box3, pad: number) => a.min.x < b.max.x + pad && a.max.x > b.min.x - pad && a.min.z < b.max.z + pad && a.max.z > b.min.z - pad;

/** validate.ts gapProblems: two boxes overlapping on two axes (> 0.05) with a 0.001 … MIN_SOLID_GAP gap on the third. */
function wedge(a: Box3, b: Box3): boolean {
  const ov = (k: 'x' | 'y' | 'z') => Math.min(a.max[k], b.max[k]) - Math.max(a.min[k], b.min[k]);
  for (const k of ['x', 'y', 'z'] as const) {
    const others = (['x', 'y', 'z'] as const).filter((o) => o !== k);
    if (others.some((o) => ov(o) <= 0.05)) continue;
    const g = -ov(k);
    // touching or barely overlapping boxes round (1 mm) into a hair gap: demand a real overlap or a real gap
    if (g > -0.02 && g < MIN_SOLID_GAP + 0.05) return true;
  }
  return false;
}

function placeRocks(b: LevelBuilder, ctx: LandformCtx, opts: LandformOptions = {}): void {
  const t0 = performance.now();
  const st = STATES.get(ctx);
  if (!st) return;
  const rng = ctx.rng;
  const P = new RockPlacer(b, st, ctx.sites, ctx.bounds);
  const lines: FlowLine[] = [];
  const features = st.features;
  const hf = b.hf;
  const ground = (x: number, z: number) => b.groundAt(x, z, 0.3);
  for (const f of features) f.y = ground(f.x, f.z);

  // --- slot ravines: the kick walls (first: they must not be crowded out)
  CLEARED.length = 0;
  slotWalls(P, st, features, lines);


  prof('r:slots', t0);
  // --- outcrops: the scarp slab, a crest tor, boulders round the foot; a flow line up the scarp and down the back
  st.outcrops.forEach((o, k) => {
    const uc = 0.45 * o.a;
    const along = (u: number, w: number): [number, number] => [o.x + o.dx * u - o.dz * w, o.z + o.dz * u + o.dx * w];
    const rect = (u0: number, u1: number, w0: number, w1: number) => {
      const [ax, az] = along(u0, w0);
      const [bx, bz] = along(u1, w1);
      return [Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz)] as const;
    };
    const half = 0.5 * o.b;
    const [x0, z0, x1, z1] = rect(uc - 1.2, uc + 2.6, -half, half);
    const slab = P.tryRock(x0, z0, x1, z1, 0.15, 'rock', true);
    if (!slab) return;
    // a tor on the crest, at one end of the slab
    const tw = rng.range(-0.35, 0.35) * o.b;
    const [t0x, t0z, t1x, t1z] = rect(uc - 3.9, uc - 0.9, tw - 1.5, tw + 1.5); // overlaps the slab by 0.3 m (no hair gap)
    P.tryRock(t0x, t0z, t1x, t1z, rng.range(1.5, 2.2), 'rock', false, true);
    // boulders at the scarp foot and on the back slope
    for (let j = 0; j < 4; j++) {
      const u = j < 2 ? uc + rng.range(5, 9) : rng.range(-o.a, uc - 5);
      const w = rng.range(-o.b, o.b);
      const s = j % 2 ? rng.range(1.1, 1.6) : rng.range(1.8, 2.6);
      const [cx, cz] = along(u, w);
      P.tryRock(cx - s / 2, cz - s / 2, cx + s / 2, cz + s / 2, j % 2 ? rng.range(0.7, 1.1) : rng.range(1.5, 2.1));
    }
    // flow line: sprint at the scarp, ledge-grab the slab, over the crest, run down the back slope
    const mid = 0;
    const [ax, az] = along(uc + 10, mid);
    const [bx, bz] = along(uc + 3.6, mid);
    const [cx, cz] = along(uc + 0.6, mid);
    const [dx, dz] = along(-o.a - 2, mid);
    pushLine(P, lines, { name: `outcrop ${k + 1}: scarp grab → crest → back slope`, kind: 'outcrop', points: [{ x: ax, z: az }, { x: bx, z: bz }, { x: cx, z: cz, move: 'jumpUp', note: 'ledge-grab the scarp slab' }, { x: dx, z: dz, note: 'down the back slope' }] });
  });

  prof('r:outcrops', t0);
  // --- gullies: fallen-log bridges where the gully runs straight and deep; a flow line over one
  st.gullies.forEach((g, k) => {
    const x0 = Math.min(g.mouthX, g.headX);
    const x1 = Math.max(g.mouthX, g.headX);
    let logs = 0;
    for (let x = x0 + 14; x < x1 - 12 && logs < 2; x += 2) {
      // straight stretch (the wiggle at an extreme) and deep
      const slopeZ = Math.abs((g.amp / g.period) * Math.cos((x - g.mouthX) / g.period + g.phase));
      if (slopeZ > 0.07) continue;
      const zc = gullyZ(g, x);
      const floor = hf.height(x, zc);
      const halfLen = g.floorW / 2 + g.depth / GULLY_WALL + 2.4;
      const ra = hf.height(x, zc - halfLen + 0.8);
      const rb = hf.height(x, zc + halfLen - 0.8);
      if (Math.abs(ra - rb) > 0.6 || Math.min(ra, rb) - floor < 2.2) continue;
      const bottom = Math.min(ra, rb) - 0.3;
      const box = box3(x - 0.42, bottom, zc - halfLen, x + 0.42, bottom + 0.66, zc + halfLen);
      // the ends rest on the rims: the terrain under each end reaches the log's underside
      if (hf.height(x, zc - halfLen) < bottom || hf.height(x, zc + halfLen) < bottom) continue;
      if (!P.fits(box, false, true)) continue;
      clearTrees(P.b, [box], TREE.minGap + 0.1); // a fallen tree lies where standing ones grew (shim, see clearTrees)
      if (!P.add(box, 'wood', 'log')) continue;
      logs++;
      features.push({ kind: 'log-bridge', name: `log over gully ${k + 1}`, x: x - 6, z: zc - halfLen - 4, y: ground(x - 6, zc - halfLen - 4), tx: x, tz: zc, note: `${(2 * halfLen).toFixed(1)} m log, ${(Math.min(ra, rb) - floor).toFixed(1)} m over the floor` });
      if (logs === 1)
        pushLine(P, lines, {
          name: `gully ${k + 1}: across the fallen log`,
          kind: 'log-bridge',
          points: [
            { x, z: zc - halfLen - 5 },
            { x, z: zc - halfLen + 0.5 },
            { x, z: zc + halfLen + 2, note: 'along the log' },
            { x: x + 4, z: zc + halfLen + 6 },
          ],
        });
      x += 18;
    }
  });

  prof('r:logs', t0);
  // --- terrace risers: rock faces where a riser runs straight along x or z for ≥ 4 m
  riserRocks(P, st, rng, features, lines);

  prof('r:risers', t0);
  // --- river: stepping-stone crossings and rapids rocks
  if (!opts.noStones) riverRocks(P, st, ctx.river, rng, features, lines, !!opts.noRapids);

  prof('r:river', t0);
  // --- boulder fields laid out as flow lines (vault, jump, climb)
  boulderFields(P, st, rng, features, lines);

  prof('r:fields', t0);
  // --- SHIM (assembly bug the new tree positions expose, reported): a decor set down by groundAt on a round trunk's BOX
  // corner, outside the trunk's cylinder, floats — put it back on the terrain
  for (const d of b.decor) {
    if (TREE_KINDS_DECOR.has(d.kind) || d.pos.y < b.th(d.pos.x, d.pos.z) + 0.1) continue;
    for (const t of b.query(box3(d.pos.x - 0.01, d.pos.y - 0.02, d.pos.z - 0.01, d.pos.x + 0.01, d.pos.y + 0.02, d.pos.z + 0.01)))
      if (t.tag === 'trunk' && Math.abs(t.box.max.y - d.pos.y) < 0.01) {
        const r = Math.min(t.box.max.x - t.box.min.x, t.box.max.z - t.box.min.z) / 2;
        if (Math.hypot(d.pos.x - (t.box.min.x + t.box.max.x) / 2, d.pos.z - (t.box.min.z + t.box.max.z) / 2) > r) d.pos.y = R3(b.th(d.pos.x, d.pos.z));
      }
  }
  // --- break up every flat empty meadow still wider than FLAT_TARGET
  const flats = new FlatTracker(b, st);
  const flatBefore = flats.largest().size;
  for (let k = 0; k < 40 && P.count < ROCK_BUDGET - 4 && !opts.noFlatBreakers; k++) {
    const f = flats.largest();
    if (f.size <= FLAT_TARGET) break;
    const cx = f.x;
    const cz = f.z;
    let placed = 0;
    for (let j = 0; j < 12 && placed < 3; j++) {
      const a = rng.range(0, Math.PI * 2);
      const d = j ? rng.range(1, f.size * 0.3) : 0;
      const x = cx + Math.cos(a) * d;
      const z = cz + Math.sin(a) * d;
      const s = rng.range(1.2, 2.6);
      if (P.tryRock(x - s / 2, z - s / 2, x + s / 2, z + s / 2, rng.chance(0.5) ? rng.range(0.7, 1.15) : rng.range(1.6, 2.4))) placed++;
    }
    if (!placed) flats.exclude(cx, cz); // nothing fits there: stop measuring it
    else features.push({ kind: 'flat-breaker', name: `flat breaker ${k + 1}`, x: cx, z: cz - 8, y: ground(cx, cz - 8), tx: cx, tz: cz, note: `in a ${f.size} m flat` });
  }
  const flatAfter = flats.largest().size;
  prof('r:flats', t0);
  const floors: { x: number; z: number }[] = [];
  for (const g of st.gullies) for (let k = 0.2; k < 0.85; k += 0.15) {
    const x = g.mouthX + (g.headX - g.mouthX) * k;
    floors.push({ x, z: gullyZ(g, x) });
  }
  for (const sl of st.slots) for (const u of [-sl.half + 2, 0, sl.half - 2]) floors.push(sl.axis === 'x' ? { x: sl.x + u, z: sl.z } : { x: sl.x, z: sl.z + u });
  LANDFORM_INFO.set(b.terrain, { features, lines, floors, counts: P.counts, ms: { shape: st.shapeMs, rocks: performance.now() - t0 }, flat: { before: flatBefore, after: flatAfter } });
}

/** Declare a flow line only if its walking legs are runnable: no rise > 0.5 m between 0.5 m samples of the ground
 *  (terrain or a solid top) on 'walk' legs, ≤ 1.3 m on 'vault' legs; 'jumpUp', 'climb' and 'gap' legs are not checked. */
function pushLine(P: RockPlacer, lines: FlowLine[], line: FlowLine): boolean {
  const pts = line.points;
  for (let k = 1; k < pts.length; k++) {
    const mv = pts[k].move ?? 'walk';
    if (mv !== 'walk' && mv !== 'vault') continue;
    const a = pts[k - 1];
    const b = pts[k];
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.5));
    let prev = P.b.groundAt(a.x, a.z, 0.3);
    for (let j = 1; j <= n; j++) {
      const g = P.b.groundAt(a.x + ((b.x - a.x) * j) / n, a.z + ((b.z - a.z) * j) / n, 0.3);
      if (g - prev > (mv === 'vault' ? 1.3 : 0.5)) return false;
      prev = g;
    }
  }
  lines.push(line);
  return true;
}

/** Largest square of flat (< FLAT_SLOPE), dry, off-site vertices no solid footprint touches (on the hook's grid). */
class FlatTracker {
  private plain: Uint8Array;
  private seen: number;
  constructor(
    readonly b: LevelBuilder,
    readonly st: State,
  ) {
    const t = b.terrain;
    const H = t.heights;
    const lim = Math.tan((FLAT_SLOPE * Math.PI) / 180) * 2 * t.cellSize;
    this.plain = pooled('plain', (k) => new Uint8Array(k), t.cols * t.rows).fill(0);
    for (let r = 1; r < t.rows - 1; r++)
      for (let c = 1; c < t.cols - 1; c++) {
        const i = r * t.cols + c;
        if (st.siteD[i] <= 0 || st.edge[i] < 0.5) continue;
        const gx = H[i + 1] - H[i - 1];
        const gz = H[i + t.cols] - H[i - t.cols];
        if (gx * gx + gz * gz < lim * lim) this.plain[i] = 1;
      }
    this.seen = 0;
  }
  private sync(): void {
    const t = this.b.terrain;
    const cs = t.cellSize;
    for (; this.seen < this.b.solids.length; this.seen++) {
      const s = this.b.solids[this.seen];
      const c0 = Math.max(0, Math.ceil((s.box.min.x - cs / 2 - t.originX) / cs));
      const c1 = Math.min(t.cols - 1, Math.floor((s.box.max.x + cs / 2 - t.originX) / cs));
      const r0 = Math.max(0, Math.ceil((s.box.min.z - cs / 2 - t.originZ) / cs));
      const r1 = Math.min(t.rows - 1, Math.floor((s.box.max.z + cs / 2 - t.originZ) / cs));
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) this.plain[r * t.cols + c] = 0;
    }
  }
  exclude(x: number, z: number): void {
    const t = this.b.terrain;
    this.plain[Math.round((z - t.originZ) / t.cellSize) * t.cols + Math.round((x - t.originX) / t.cellSize)] = 0;
  }
  largest(): { size: number; x: number; z: number } {
    this.sync();
    const t = this.b.terrain;
    const cs = t.cellSize;
    const dp = pooled('dp', (k) => new Uint16Array(k), t.cols * t.rows).fill(0);
    let best = 0;
    let bi = 0;
    for (let r = 1; r < t.rows; r++)
      for (let c = 1; c < t.cols; c++) {
        const i = r * t.cols + c;
        if (!this.plain[i]) continue;
        const v = Math.min(dp[i - 1], dp[i - t.cols], dp[i - t.cols - 1]) + 1;
        dp[i] = v;
        if (v > best) {
          best = v;
          bi = i;
        }
      }
    const c = bi % t.cols;
    const r = (bi - c) / t.cols;
    const side = Math.max(0, best - 1) * cs;
    return { size: side, x: t.originX + c * cs - side / 2, z: t.originZ + r * cs - side / 2 };
  }
}

function riserRocks(P: RockPlacer, st: State, rng: Rng, features: LandformFeature[], lines: FlowLine[]): void {
  const t = P.b.terrain;
  const H = t.heights;
  const cols = t.cols;
  const cs = t.cellSize;
  interface Run {
    axis: 'x' | 'z';
    /** +1: the ground rises toward +axis. */
    dir: number;
    /** Lower vertex column (axis x) / row (axis z) of the riser. */
    at: number;
    from: number;
    to: number;
  }
  const runs: Run[] = [];
  const riser = (i: number, j: number) => {
    const d = H[j] - H[i];
    return Math.abs(d) >= 3.4 && Math.abs(d) <= 6.2 ? Math.sign(d) : 0;
  };
  // faces across x (risers between columns c and c+1) running along z
  for (let c = 2; c < cols - 3; c++) {
    let open: Run | null = null;
    for (let r = 2; r < t.rows - 2; r++) {
      const i = r * cols + c;
      const s = riser(i, i + 1);
      // the shelves below and above are walkable (a landing in front, a shelf on top)
      const okS = s !== 0 && Math.abs(H[i] - H[i - 1]) < 0.9 && Math.abs(H[i + 2] - H[i + 1]) < 0.9 && st.siteD[i] > 2 && st.siteD[i + 1] > 2;
      if (okS && open && open.dir === s) open.to = r;
      else {
        if (open && open.to - open.from >= 2) runs.push(open);
        open = okS ? { axis: 'x', dir: s, at: c, from: r, to: r } : null;
      }
    }
    if (open && open.to - open.from >= 2) runs.push(open);
  }
  for (let r = 2; r < t.rows - 3; r++) {
    let open: Run | null = null;
    for (let c = 2; c < cols - 2; c++) {
      const i = r * cols + c;
      const s = riser(i, i + cols);
      const okS = s !== 0 && Math.abs(H[i] - H[i - cols]) < 0.9 && Math.abs(H[i + 2 * cols] - H[i + cols]) < 0.9 && st.siteD[i] > 2 && st.siteD[i + cols] > 2;
      if (okS && open && open.dir === s) open.to = c;
      else {
        if (open && open.to - open.from >= 2) runs.push(open);
        open = okS ? { axis: 'z', dir: s, at: r, from: c, to: c } : null;
      }
    }
    if (open && open.to - open.from >= 2) runs.push(open);
  }
  // only riser rocks the player meets: within SITE_CAP of a site (the paths, lanes, posts) and inside the play area
  const near = runs.filter((rn) => {
    const i = rn.axis === 'x' ? ((rn.from + rn.to) >> 1) * cols + rn.at : rn.at * cols + ((rn.from + rn.to) >> 1);
    return st.siteD[i] < SITE_CAP - 4 && interior(t.originX + (i % cols) * cs, t.originZ + Math.floor(i / cols) * cs) >= 1;
  });
  runs.length = 0;
  runs.push(...near);
  shuffle(runs, rng);
  const placed: { x: number; z: number }[] = [];
  let lineCount = 0;
  for (const run of runs) {
    if (placed.length >= 90 || P.count >= ROCK_BUDGET - 120) break;
    const n = Math.min(run.to - run.from, 4); // ≤ 8 m long
    const from = run.from + Math.floor(rng.next() * (run.to - run.from - n + 1));
    const to = from + n;
    // lower-side vertex coordinate along the axis and the span across it
    const lowAt = run.dir > 0 ? run.at : run.at + 1;
    const highAt = run.dir > 0 ? run.at + 1 : run.at;
    const a0 = (run.axis === 'x' ? t.originX : t.originZ) + lowAt * cs;
    const a1 = (run.axis === 'x' ? t.originX : t.originZ) + highAt * cs;
    const s0 = (run.axis === 'x' ? t.originZ : t.originX) + from * cs - 0.6;
    const s1 = (run.axis === 'x' ? t.originZ : t.originX) + to * cs + 0.6;
    const front = a0 + Math.sign(a1 - a0) * 0.35; // the face stands just above the riser foot
    const back = a1 + Math.sign(a1 - a0) * 1.2;
    const [x0, z0, x1, z1] = run.axis === 'x' ? [Math.min(front, back), s0, Math.max(front, back), s1] : [s0, Math.min(front, back), s1, Math.max(front, back)];
    const cxm = (x0 + x1) / 2;
    const czm = (z0 + z1) / 2;
    if (placed.some((p) => Math.hypot(p.x - cxm, p.z - czm) < 16)) continue;
    const box = P.rockBox(x0, z0, x1, z1, 0.12);
    const lowY = run.axis === 'x' ? P.hf.height(a0 - Math.sign(a1 - a0) * 0.8, czm) : P.hf.height(cxm, a0 - Math.sign(a1 - a0) * 0.8);
    const face = box.max.y - lowY;
    if (face < 3 || face > 6.4) continue;
    // standing room in front of the face (a level 2.5 m run-up)
    const out = -Math.sign(a1 - a0);
    const probe = (d: number) => (run.axis === 'x' ? P.hf.height(a0 + out * d, czm) : P.hf.height(cxm, a0 + out * d));
    let runUp = true;
    for (let d = 1; d <= 9; d += 1) if (Math.abs(probe(d) - lowY) > 0.9) runUp = false;
    if (!runUp) continue;
    if (!P.fits(box)) continue;
    const climb = face >= 3;
    const rock = P.add(box, 'rock', 'rock', climb);
    if (!rock) break;
    placed.push({ x: cxm, z: czm });
    // a step block in front of the tall faces (jump onto it, then grab the top)
    let step: Solid | null = null;
    if (face > 3.6) {
      // along the axis: from 1.7 m in front of the face to 0.1 m into the rock (touching: no wedge gap)
      const p0 = Math.min(front + out * 1.7, front - out * 0.1);
      const p1 = Math.max(front + out * 1.7, front - out * 0.1);
      const mid = run.axis === 'x' ? czm : cxm;
      const [bx0, bz0, bx1, bz1] = run.axis === 'x' ? [p0, mid - 0.9, p1, mid + 0.9] : [mid - 0.9, p0, mid + 0.9, p1];
      const { min } = P.range(bx0, bz0, bx1, bz1);
      const sbox = box3(bx0, min - 0.5, bz0, bx1, Math.max(lowY + 1.2, min + 0.9), bz1);
      if (P.fits(sbox, true)) step = P.add(sbox, 'rock', 'rock');
    }
    if (features.filter((f) => f.kind === 'terrace').length < 6) {
      const fx = run.axis === 'x' ? a0 + out * 9 : cxm;
      const fz = run.axis === 'x' ? czm : a0 + out * 9;
      features.push({ kind: 'terrace', name: `terrace step ${features.filter((f) => f.kind === 'terrace').length + 1}`, x: fx, z: fz, y: P.b.groundAt(fx, fz, 0.3), tx: cxm, tz: czm, note: `${face.toFixed(1)} m rock face${step ? ' + step block' : ''}${climb ? ', climbable' : ''}` });
    }
    // flow line: run at the face, grab (or hop the step block first), mantle onto the upper shelf, carry on uphill
    if (lineCount < 6) {
      lineCount++;
      const pt = (d: number): [number, number] => (run.axis === 'x' ? [a0 + out * d, czm] : [cxm, a0 + out * d]);
      const pts: FlowPoint[] = [];
      const [sx, sz] = pt(9);
      pts.push({ x: sx, z: sz });
      if (step) {
        const [qx, qz] = pt(0.35 + 0.85);
        pts.push({ x: qx, z: qz, move: 'jumpUp', note: 'onto the step block' });
      }
      const [tx, tz] = pt(-(Math.abs(back - a0) - 0.6));
      pts.push({ x: tx, z: tz, move: 'jumpUp', note: `ledge-grab the ${face.toFixed(1)} m rock face` });
      const [ux, uz] = pt(-(Math.abs(back - a0) + 2.5));
      pts.push({ x: ux, z: uz, note: 'onto the upper shelf' });
      pushLine(P, lines, { name: `terrace step: ${face.toFixed(1)} m face${step ? ' via a step block' : ''}`, kind: 'terrace', points: pts });
    }
  }
}

/**
 * Slot-ravine walls: rock solids lining the slot (plain kick faces), stepping down along the end ramps, a log across the
 * rims. Trees the forest pass planted inside a wall's clearance are taken out first (shim: see clearTrees).
 */
function slotWalls(P: RockPlacer, st: State, features: LandformFeature[], lines: FlowLine[]): void {
  st.slots.forEach((sl, k) => {
    const cs = st.cs;
    const wOut = (Math.floor(sl.outer / cs + 1e-6) + 1) * cs + 0.05; // cover the terrain step up to the first plateau vertex
    const top = sl.floor + sl.rise + 0.1;
    const segs: { u0: number; u1: number; gap: number; top: number }[] = [];
    const third = (2 * sl.half) / 3;
    for (let j = 0; j < 3; j++) segs.push({ u0: -sl.half + j * third - 0.05, u1: -sl.half + (j + 1) * third + 0.05, gap: sl.gaps[j], top });
    const r2 = sl.ramp / 2;
    segs.push({ u0: sl.half - 0.05, u1: sl.half + r2 + 0.05, gap: sl.gaps[2], top });
    segs.push({ u0: sl.half + r2 - 0.05, u1: sl.half + sl.ramp, gap: sl.gaps[2], top: sl.floor + sl.rise / 2 + 0.1 });
    segs.push({ u0: -sl.half - r2 - 0.05, u1: -sl.half + 0.05, gap: sl.gaps[0], top });
    segs.push({ u0: -sl.half - sl.ramp, u1: -sl.half - r2 + 0.05, gap: sl.gaps[0], top: sl.floor + sl.rise / 2 + 0.1 });
    const boxes: Box3[] = [];
    for (const g of segs)
      for (const side of [-1, 1]) {
        const w0 = side > 0 ? g.gap / 2 : -wOut;
        const w1 = side > 0 ? wOut : -g.gap / 2;
        const [x0, z0, x1, z1] = sl.axis === 'x' ? [sl.x + g.u0, sl.z + w0, sl.x + g.u1, sl.z + w1] : [sl.x + w0, sl.z + g.u0, sl.x + w1, sl.z + g.u1];
        boxes.push(box3(x0, sl.floor - 0.6, z0, x1, g.top, z1));
      }
    clearTrees(P.b, boxes, TREE.minGap + 0.1);
    let placed = 0;
    for (const b of boxes) if (P.siteFree(b) && P.add(b, 'rock', 'slot-wall')) placed++;
    // a fallen log across the rims at the middle of the slot (a bridge for the high line)
    const lw = wOut - 0.4;
    const [lx0, lz0, lx1, lz1] = sl.axis === 'x' ? [sl.x - 0.42, sl.z - lw, sl.x + 0.42, sl.z + lw] : [sl.x - lw, sl.z - 0.42, sl.x + lw, sl.z + 0.42];
    const log = box3(lx0, top, lz0, lx1, top + 0.62, lz1);
    clearTrees(P.b, [log], TREE.minGap + 0.1);
    if (P.siteFree(log)) P.add(log, 'wood', 'log');
    const at = (u: number, w: number): [number, number] => (sl.axis === 'x' ? [sl.x + u, sl.z + w] : [sl.x + w, sl.z + u]);
    const f = features.find((ff) => ff.kind === 'slot-ravine' && ff.name === `slot ravine ${k + 1}`);
    if (f) {
      f.y = P.b.groundAt(f.x, f.z, 0.3);
      const [px, pz] = at(0, (sl.gaps[1] / 2 + wOut) / 2);
      f.note += `; ${placed} wall blocks; drop-in perch over the floor at (${px.toFixed(1)}, ${pz.toFixed(1)}), ${(top - sl.floor).toFixed(1)} m; rims ${(wOut - sl.gaps[1] / 2).toFixed(1)}–${(wOut - Math.min(...sl.gaps) / 2).toFixed(1)} m wide + the plateau, flanks ≤ 33°`;
    }
    // lines: through the slot at sprint; along the rim (up the flank, over the log, down the other flank)
    const [ax, az] = at(-sl.half - sl.ramp - 6, 0);
    const [bx, bz] = at(sl.half + sl.ramp + 6, 0);
    lines.push({ name: `slot ravine ${k + 1}: sprint the floor between the walls`, kind: 'slot-ravine', points: [{ x: ax, z: az }, { x: bx, z: bz, note: 'between the kick walls' }] });
    const fl = sl.plateau + sl.flank + 4;
    const [cx, cz] = at(-3, -fl);
    const [dx, dz] = at(-3, -(sl.gaps[1] / 2 + 1.5));
    const [ex, ez] = at(0, -(sl.gaps[1] / 2 + 1.2));
    const [gx, gz] = at(0, sl.gaps[1] / 2 + 1.2);
    const [hx, hz] = at(3, fl);
    lines.push({
      name: `slot ravine ${k + 1}: up the flank, over the log, down the far flank`,
      kind: 'slot-ravine',
      points: [{ x: cx, z: cz }, { x: dx, z: dz, note: 'up the flank onto the rim' }, { x: ex, z: ez }, { x: gx, z: gz, note: 'across the log' }, { x: hx, z: hz, note: 'down the far flank' }],
    });
  });
}

/**
 * SHIM until the seam lets shapeTerrain declare tree keep-outs: take out the trees (decor + trunk solid) the forest pass
 * planted within `gap` of `boxes`. Only used for the slot ravines' walls.
 */
function clearTrees(b: LevelBuilder, boxes: Box3[], gap: number): void {
  const doomed = b.solids.filter((s) => s.tag === 'trunk' && boxes.some((k) => boxXZOverlap(s.box, k, gap)));
  if (!doomed.length) return;
  const ids = new Set(doomed.map((s) => s.id));
  const centres = doomed.map((s) => [(s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2]);
  for (let i = b.solids.length - 1; i >= 0; i--) if (ids.has(b.solids[i].id)) b.solids.splice(i, 1);
  for (let i = b.decor.length - 1; i >= 0; i--) {
    const d = b.decor[i];
    if (centres.some(([x, z]) => Math.abs(d.pos.x - x) < 0.01 && Math.abs(d.pos.z - z) < 0.01)) b.decor.splice(i, 1);
    // anything the assembly set down ON a removed trunk's top goes back to the ground
    else if (doomed.some((t) => d.pos.x >= t.box.min.x && d.pos.x <= t.box.max.x && d.pos.z >= t.box.min.z && d.pos.z <= t.box.max.z && Math.abs(d.pos.y - t.box.max.y) < 0.01)) d.pos.y = R3(b.th(d.pos.x, d.pos.z));
  }
  CLEARED.push(...doomed.map((s) => s.id));
}
/** Trunk ids the last placeRocks took out (diagnostics). */
const CLEARED: number[] = [];

function riverRocks(P: RockPlacer, st: State, river: River, rng: Rng, features: LandformFeature[], lines: FlowLine[], noRapids = false): void {
  const crossings_ = P.sites.filter((s) => s.kind === 'crossing');
  const idx = new RiverIndex(river);
  const hf = P.hf;
  const p = river.points;
  const cum = st.riverLen;
  const calm = (k: number) => river.surfaceY.length > k + 1 && Math.abs(river.surfaceY[k + 1] - river.surfaceY[k]) / (Math.hypot(p[k + 1].x - p[k].x, p[k + 1].y - p[k].y) || 1) < RIVER_STEEP;
  // stepping-stone crossings: straight stretches, well away from the bridges and fords (sites)
  let crossings = 0;
  const order = p.map((_, k) => k).slice(1, -2);
  shuffle(order, rng);
  for (const k of order) {
    if (crossings >= 3) break;
    if (!calm(k) || !calm(k - 1) || !calm(k + 1)) continue;
    // never a second, easier crossing near a bridge, a ford or a designed stepping-stone line (≥ 40 m from every crossing site)
    const mx = p[k].x + (p[k + 1].x - p[k].x) * 0.5;
    const mz = p[k].y + (p[k + 1].y - p[k].y) * 0.5;
    if (crossings_.some((cs) => siteDistance(cs, mx, mz) < 40)) continue;
    const a = p[k];
    const c = p[k + 1];
    const z = a.y + (c.y - a.y) * 0.5;
    const near = idx.sample(a.x + (c.x - a.x) * 0.5, z);
    if (!near || near.dist > 1) continue;
    const xc = a.x + (c.x - a.x) * 0.5;
    const hw = near.halfWidth;
    // stones along x (the river runs roughly along z here)
    if (Math.abs(c.x - a.x) > 0.35 * Math.abs(c.y - a.y)) continue;
    const stones: Box3[] = [];
    const spacing = 2.7;
    const nSt = Math.floor((2 * hw - 1) / spacing);
    let ok = true;
    for (let j = 0; j <= nSt && ok; j++) {
      const x = xc - hw + 0.5 + (j * (2 * hw - 1)) / nSt + rng.range(-0.1, 0.1);
      const zz = z + rng.range(-0.4, 0.4);
      const s = rng.range(1.2, 1.45);
      const { min } = P.range(x - s / 2, zz - s / 2, x + s / 2, zz + s / 2);
      const surf = idx.surfaceAt(x, zz) ?? near.surfaceY;
      const top = Math.max(surf + rng.range(0.24, 0.32), hf.height(x, zz) + 0.3); // ≤ a step above the water: run across
      const box = box3(x - s / 2, min - 0.5, zz - s / 2, x + s / 2, top, zz + s / 2);
      if (!P.fits(box)) ok = false;
      stones.push(box);
    }
    if (!ok || stones.length < 4) continue;
    // standable approach on both banks
    const left = stones[0];
    const right = stones[stones.length - 1];
    const bankL = { x: left.min.x - 4, z };
    const bankR = { x: right.max.x + 4, z };
    if (idx.surfaceAt(bankL.x, bankL.z) !== null || idx.surfaceAt(bankR.x, bankR.z) !== null) continue;
    for (const s of stones) P.add(s, 'rock', 'stepping-stone');
    crossings++;
    features.push({ kind: 'stepping-stones', name: `stepping stones ${crossings}`, x: bankL.x - 6, z: z - 6, y: P.b.groundAt(bankL.x - 6, z - 6, 0.3), tx: xc, tz: z, note: `${stones.length} stones across ${(2 * hw).toFixed(0)} m` });
    lines.push({
      name: `river: stepping stones ${crossings}`,
      kind: 'stepping-stones',
      points: [{ x: bankL.x - 4, z }, { x: bankL.x, z }, ...stones.map((s) => ({ x: (s.min.x + s.max.x) / 2, z: (s.min.z + s.max.z) / 2, move: 'jumpUp' as const, note: 'stone to stone (hop back up if you slip into the water)' })), { x: bankR.x, z, move: 'jumpUp' as const, note: 'up the far bank' }],
    });
  }
  // rapids rocks in the riffles
  let rapids = 0;
  let shown = 0;
  for (let k = 0; k + 1 < p.length && P.count < ROCK_BUDGET - 60 && !noRapids; k++) {
    if (!calm(k)) continue;
    const segLen = cum[k + 1] - cum[k];
    for (let s = 2; s < segLen; s += 3.5) {
      if (st.riverRiffle(cum[k] + s) < 0.6 || !rng.chance(0.4)) continue;
      const t = s / segLen;
      const cx = p[k].x + (p[k + 1].x - p[k].x) * t;
      const cz = p[k].y + (p[k + 1].y - p[k].y) * t;
      const hw = (river.widths[k] + (river.widths[k + 1] - river.widths[k]) * t) / 2;
      const off = rng.range(-0.8, 0.8) * hw;
      const ex = p[k + 1].x - p[k].x;
      const ez = p[k + 1].y - p[k].y;
      const l = Math.hypot(ex, ez) || 1;
      const x = cx - (ez / l) * off;
      const z = cz + (ex / l) * off;
      const surf = idx.surfaceAt(x, z);
      if (surf === null) continue;
      const w = rng.range(0.9, 2.1);
      const d = rng.range(0.9, 1.8);
      const { min } = P.range(x - w / 2, z - d / 2, x + w / 2, z + d / 2);
      if (surf - min < 0.3) continue; // dry here (a bar, or the sheer mouth walls)
      const box = box3(x - w / 2, min - 0.5, z - d / 2, x + w / 2, surf + rng.range(0.25, 0.9), z + d / 2);
      if (!P.fits(box)) continue;
      P.add(box, 'rock', 'rapids-rock');
      rapids++;
      if (shown < 2 && rapids % 8 === 1) {
        shown++;
        const fx = x - (ez / l) * (hw + 8) * Math.sign(off || 1);
        const fz = z + (ex / l) * (hw + 8) * Math.sign(off || 1);
        features.push({ kind: 'rapids', name: `rapids ${shown}`, x: fx, z: fz, y: P.b.groundAt(fx, fz, 0.3), tx: x, tz: z, note: 'a riffle: 0.4–0.6 m of water over a rough bed, rocks breaking the surface' });
      }
    }
  }
}

function boulderFields(P: RockPlacer, st: State, rng: Rng, features: LandformFeature[], lines: FlowLine[]): void {
  const t = P.b.terrain;
  const cols = t.cols;
  const cand: number[] = [];
  for (let r = 6; r < t.rows - 6; r += 4)
    for (let c = 6; c < cols - 6; c += 4) {
      const i = r * cols + c;
      if (st.siteD[i] > 12 && st.siteD[i] < NEAR_PATH && st.edge[i] > 8 && st.low[i] && P.hf.slopeDeg(t.originX + c * t.cellSize, t.originZ + r * t.cellSize) < 14) cand.push(i);
    }
  shuffle(cand, rng);
  const centres: { x: number; z: number }[] = [];
  const dirs: [number, number][] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  for (const i of cand) {
    if (centres.length >= 12 || P.count >= ROCK_BUDGET - 40) break;
    const c = i % cols;
    const x = t.originX + c * t.cellSize;
    const z = t.originZ + ((i - c) / cols) * t.cellSize;
    if (centres.some((q) => Math.hypot(q.x - x, q.z - z) < 40)) continue;
    const [dx, dz] = rng.pick(dirs);
    const at = (u: number, w = 0): [number, number] => [x + dx * u - dz * w, z + dz * u + dx * w];
    // the line: two vault rocks, a jump-up boulder, a climbable big rock with a flat top
    const sq = (u: number, s: number, rise: number, climb = false, touch = false) => {
      const [cx, cz] = at(u);
      return P.tryRock(cx - s / 2, cz - s / 2, cx + s / 2, cz + s / 2, rise, 'rock', climb, touch);
    };
    // the run-up must be clear and gentle
    let clear = true;
    for (let u = -14; u <= 30 && clear; u += 2) {
      const [px, pz] = at(u);
      if (P.hf.slopeDeg(px, pz) > 20) clear = false;
    }
    if (!clear) continue;
    const s1 = sq(0, rng.range(1.2, 1.6), rng.range(0.8, 1.1));
    if (!s1) continue;
    const s2 = sq(7.5, rng.range(1.2, 1.6), rng.range(0.85, 1.15));
    const big = rng.range(3.6, 4.6);
    const s3 = sq(15, rng.range(2.2, 2.8), rng.range(1.6, 1.9));
    const s4 = s3 ? sq(15 + 1.25 + 1.9, 3.8, big - 0.0, true) : null;
    centres.push({ x, z });
    // scattered companions
    for (let j = 0; j < 4; j++) {
      const u = rng.range(-6, 24);
      const w = rng.range(5, 10) * (rng.chance(0.5) ? 1 : -1);
      const [cx, cz] = at(u, w);
      const s = rng.range(1.2, 3);
      P.tryRock(cx - s / 2, cz - s / 2, cx + s / 2, cz + s / 2, s < 2 ? rng.range(0.7, 1.2) : rng.range(1.6, 3.2), 'rock', s >= 2.6);
    }
    const [fx, fz] = at(-12, 6);
    features.push({ kind: 'boulder-field', name: `boulder field ${centres.length}`, x: fx, z: fz, y: P.b.groundAt(fx, fz, 0.3), tx: at(12)[0], tz: at(12)[1], note: 'vault rocks → jump-up boulder → climbable 4 m rock' });
    const pts: FlowPoint[] = [];
    const [ax, az] = at(-12);
    pts.push({ x: ax, z: az });
    if (s2) {
      const [bx, bz] = at(4);
      pts.push({ x: bx, z: bz, move: 'vault', note: 'vault the first rock' });
      const [cx, cz] = at(11);
      pts.push({ x: cx, z: cz, move: 'vault', note: 'vault the second rock' });
    } else {
      const [bx, bz] = at(4);
      pts.push({ x: bx, z: bz, move: 'vault', note: 'vault the rock' });
    }
    if (s3) {
      const [cx, cz] = at(15);
      pts.push({ x: cx, z: cz, move: 'jumpUp', note: 'jump onto the boulder' });
      if (s4) {
        const [ex, ez] = at(15 + 1.25 + 1.9);
        pts.push({ x: ex, z: ez, move: 'jumpUp', note: 'grab the big rock' });
      }
      const [gx, gz] = at(30);
      pts.push({ x: gx, z: gz, note: 'drop off and run on' });
    }
    pushLine(P, lines, { name: `boulder field ${centres.length}: vault, vault, jump, grab`, kind: 'boulder-field', points: pts });
  }
}

// ---------------------------------------------------------------------------------------------- the hook
export interface LandformOptions {
  /** Skip the rock solids (terrain only). */
  noRocks?: boolean;
  noTerraces?: boolean;
  noKnolls?: boolean;
  noOutcrops?: boolean;
  noGullies?: boolean;
  noRiver?: boolean;
  noSlots?: boolean;
  /** Tighter spacing and closer to paths / the river (a narrow valley of shelves rather than wide meadows). */
  dense?: boolean;
  /** Skip the river stones (stepping stones, rapids rocks). */
  noStones?: boolean;
  /** Skip only the rapids rocks (rocks standing up in the riffles: a water-runner mantles onto them — the ascent's water
   *  is runnable everywhere; the stepping stones stay). */
  noRapids?: boolean;
  /** Skip the flat breakers (lone boulders dropped into flat meadows: they read as concrete blocks — the ascent breaks
   *  its flats with foliage instead). */
  noFlatBreakers?: boolean;
  /** Reference ground for terraces / set pieces / gullies (default: the river surface at the same z). */
  floorRef?: (x: number, z: number) => number;
  /** Ground the pass must leave alone like a site (no height change, no solid). */
  protect?: (x: number, z: number) => boolean;
}

export function createLandforms(opts: LandformOptions = {}): LandformHook {
  return {
    shapeTerrain: (tc, ctx) => shapeTerrain(tc, ctx, opts),
    placeRocks: opts.noRocks ? undefined : (b, ctx) => placeRocks(b, ctx, opts),
  };
}

/** The valley's terrain-variety pass (stage 1). */
export const valleyLandforms: LandformHook = createLandforms();

/** Stage-1 landform kinds, their dimensions and the move each invites (for reports and the POC). */
export const LANDFORM_TABLE: { kind: string; dims: string; invites: string }[] = [
  { kind: 'strata terraces', dims: `beds ${BED.min}–${BED.max} m thick above the river (≈ 1 in 7 a ${BED.cliffMin}–${BED.cliffMax} m cliff band; on > 44° walls double beds: 10–12 m cliff bands with 2–6 m ledges), each riser packed into one 2 m cell (≥ 60°), shelves keep ${TILT * 100}% of the base slope; a noise gate leaves ≈ half the gentle slopes as natural ramps`, invites: 'shelves to run, risers are barriers except at riser rocks, ramps and gullies; drop down anywhere' },
  { kind: 'riser rocks', dims: '4–9 m long rock faces on a terrace riser, 3–6.4 m tall, top 0.12 m over the upper shelf, climbable from 3 m; only within 36 m of a path / lane / post', invites: 'ledge grab + mantle, wall run along the face, climb' },
  { kind: 'step blocks', dims: '1.7 × 1.8 m, 1.2 m above the lower shelf, against faces > 3.6 m', invites: 'hop up, then grab the face' },
  { kind: 'knolls & hollows', dims: `± ${KNOLL_AMP} m, 30 m wavelength, ≤ 15°, faded out 3–12 m from the water`, invites: 'rolling sprint ground' },
  { kind: 'outcrops (cuestas)', dims: '18–26 × 16–22 m, crest 2.5–3.3 m, scarp slab 3.8 m deep × 8–11 m wide (climbable face 2.6–3.5 m), crest tor 3 × 3 m, flat top 4–5.5 m over the meadow, 4 boulders round it', invites: 'ledge grab / climb the scarp, wall run along it, jump off the crest; tor = archer / drop-attack perch' },
  { kind: 'slot ravines', dims: '26 m long + 9 m stepped ends each side; rock walls 2.5–4 m apart in 3 segments, 5–6.2 m tall, plain (kick faces); rims 2.3–3 m + the plateau; 33° flanks; a log across the middle', invites: 'wall kicks between the walls (motor v3), drop attacks from the rim, sprint the floor, rim run over the log' },
  { kind: 'gullies', dims: '26–110 m long, floor 3.2–4.5 m, 2.8–4.4 m deep, ≈ 73° walls, ≤ 34° head ramp, shallow mouth 4 m from the water', invites: 'sprint jump across (≤ 7 m), drop in and run the floor, log bridges' },
  { kind: 'fallen-log bridges', dims: '0.84 m wide × 0.66 m, 10–14 m long, ends resting on both rims (top ≤ 0.4 m over the lower rim)', invites: 'sprint across, jump off into the gully' },
  { kind: 'boulder fields', dims: 'a line: vault rocks 1.2–1.6 m wide × 0.8–1.15 m, a jump-up boulder 2.2–2.8 m × 1.6–1.9 m, a big rock 3.8 × 3.8 m × 3.6–4.6 m (climbable, flat top); + 4 companions 1.2–3 m', invites: 'speed vault, vault, jump up, ledge grab, drop' },
  { kind: 'flat breakers', dims: '1–3 boulders 1.2–2.6 m in every flat > 24 m', invites: 'vault / jump' },
  { kind: 'stepping stones', dims: '1.2–1.45 m stones ≥ 2.7 m apart, tops 0.24–0.32 m above the water, 2–3 crossings away from bridges and fords', invites: 'sprint across the river on the stones (the water run carries the gaps)' },
  { kind: 'river character', dims: 'riffles 0.42–0.67 m deep over a rough bed, rapids rocks 0.9–2.1 m breaking the surface by 0.25–0.9 m, gravel bars ≤ 0.15 m over the water on inner bends, banks 11–34° (cut banks outside, beaches inside); never deeper than before; pools, falls and mouths untouched', invites: 'water run, wading, rock perches' },
];

// ---------------------------------------------------------------------------------------------- metrics
/** Slope bands (degrees) reported by `terrainMetrics`. */
export const SLOPE_BANDS = [
  { name: 'meadow ≤ 20°', max: 20 },
  { name: 'walkable 20–35°', max: 35 },
  { name: 'steep 35–45°', max: 45 },
  { name: 'edge 45–52°', max: 52 },
  { name: 'barrier 52–55°', max: 55 },
  { name: 'cliff > 55°', max: 90 },
] as const;

export interface FlatPatch {
  /** Side of the largest square (m) of plain, empty, dry, off-site ground. */
  size: number;
  x: number;
  z: number;
}

export interface TerrainMetrics {
  /** Slope samples measured (4 × 4 per cell inside the bounds, dry, outside every site, not under a solid). */
  vertices: number;
  /** Area share (0…1) per SLOPE_BANDS entry. */
  bands: number[];
  /** Largest flat empty patch (terrain + every solid). */
  flat: FlatPatch;
  /** Largest flat patch ignoring tree trunks (the terrain and rocks / structures alone). */
  flatBare: FlatPatch;
}

/** A vertex is "plain" when its slope is below this and no solid footprint covers it. */
export const FLAT_SLOPE = 8;

/**
 * Terrain metrics of a built level over the play area (inside `level.bounds`, outside the river channel and every site):
 * the slope-band shares (of ground no solid covers — terrain under a rock is not walked on) and the largest flat empty
 * meadow (largest square of vertices with slope < FLAT_SLOPE that no site, water or solid footprint touches).
 */
/** `only`: count only the ground it accepts (e.g. the cells a player can reach). */
/** `foliage`: trees, canes and undergrowth decor break a meadow too (the ascent: a dense level's flats are filled, not
 *  empty). */
export function terrainMetrics(level: Level, sites: readonly Site[], only?: (x: number, z: number) => boolean, foliage = false): TerrainMetrics {
  const t = level.terrain;
  const hf = new Heightfield(t);
  const rivers = level.rivers.map((r) => new RiverIndex(r));
  const n = t.cols * t.rows;
  const B = level.bounds;
  const counted = new Uint8Array(n);
  const plain = new Uint8Array(n);
  const plainBare = new Uint8Array(n);
  const covered = new Uint8Array(n);
  const mark = (arr: Uint8Array, x0: number, z0: number, x1: number, z1: number, pad: number, v: number) => {
    const c0 = Math.max(0, Math.ceil((x0 - pad - t.originX) / t.cellSize));
    const c1 = Math.min(t.cols - 1, Math.floor((x1 + pad - t.originX) / t.cellSize));
    const r0 = Math.max(0, Math.ceil((z0 - pad - t.originZ) / t.cellSize));
    const r1 = Math.min(t.rows - 1, Math.floor((z1 + pad - t.originZ) / t.cellSize));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) arr[r * t.cols + c] = v;
  };
  for (const s of level.solids) if (s.tag !== 'trunk') mark(covered, s.box.min.x, s.box.min.z, s.box.max.x, s.box.max.z, 0, 1);
  const siteD = siteField(t, sites);
  const dry = (x: number, z: number) => !rivers.some((ri) => ri.surfaceAt(x, z) !== null);
  const inB = (x: number, z: number) => x >= B.min.x && x <= B.max.x && z >= B.min.z && z <= B.max.z;
  // flat: per vertex
  for (let r = 0; r < t.rows; r++)
    for (let c = 0; c < t.cols; c++) {
      const x = t.originX + c * t.cellSize;
      const z = t.originZ + r * t.cellSize;
      const i = r * t.cols + c;
      if (!inB(x, z) || siteD[i] <= 0 || !dry(x, z) || (only && !only(x, z))) continue;
      counted[i] = 1;
      if (hf.slopeDeg(x, z) < FLAT_SLOPE) plain[i] = plainBare[i] = 1;
    }
  // slope bands: area samples, 4 × 4 per cell (the gradient the body meets inside a cell, not a vertex average), over
  // cells whose four corners are measured and not covered by a solid
  const counts = new Array<number>(SLOPE_BANDS.length).fill(0);
  let total = 0;
  const q = t.cellSize / 8;
  for (let r = 0; r + 1 < t.rows; r++)
    for (let c = 0; c + 1 < t.cols; c++) {
      const i = r * t.cols + c;
      const corners = [i, i + 1, i + t.cols, i + t.cols + 1];
      if (corners.some((k) => !counted[k] || covered[k])) continue;
      const x0 = t.originX + c * t.cellSize;
      const z0 = t.originZ + r * t.cellSize;
      for (const ox of [q, 3 * q, 5 * q, 7 * q])
        for (const oz of [q, 3 * q, 5 * q, 7 * q]) {
          const sl = hf.slopeDeg(x0 + ox, z0 + oz);
          total++;
          let k = 0;
          while (k < SLOPE_BANDS.length - 1 && sl > SLOPE_BANDS[k].max) k++;
          counts[k]++;
        }
    }
  // solid footprints (grown by half a cell) break the meadow
  for (const s of level.solids) {
    mark(plain, s.box.min.x, s.box.min.z, s.box.max.x, s.box.max.z, t.cellSize / 2, 0);
    if (s.tag !== 'trunk') mark(plainBare, s.box.min.x, s.box.min.z, s.box.max.x, s.box.max.z, t.cellSize / 2, 0);
  }
  if (foliage)
    for (const d of level.decor)
      if (d.kind === 'pine' || d.kind === 'maple' || d.kind === 'blossom' || d.kind === 'bamboo' || d.kind === 'grass' || d.kind === 'reeds' || d.kind === 'rock') mark(plain, d.pos.x, d.pos.z, d.pos.x, d.pos.z, t.cellSize / 2, 0);
  const square = (arr: Uint8Array): FlatPatch => {
    const dp = new Uint16Array(n);
    let best = 0;
    let bi = 0;
    for (let r = 0; r < t.rows; r++)
      for (let c = 0; c < t.cols; c++) {
        const i = r * t.cols + c;
        if (!arr[i]) continue;
        const v = r && c ? Math.min(dp[i - 1], dp[i - t.cols], dp[i - t.cols - 1]) + 1 : 1;
        dp[i] = v;
        if (v > best) {
          best = v;
          bi = i;
        }
      }
    const c = bi % t.cols;
    const r = (bi - c) / t.cols;
    const side = Math.max(0, best - 1) * t.cellSize;
    return { size: side, x: t.originX + c * t.cellSize - side / 2, z: t.originZ + r * t.cellSize - side / 2 };
  };
  return { vertices: total, bands: counts.map((k) => k / Math.max(1, total)), flat: square(plain), flatBare: square(plainBare) };
}

/** Largest flat empty meadow (m, side of a square) outside the sites. */
export function largestFlat(level: Level, sites: readonly Site[]): FlatPatch {
  return terrainMetrics(level, sites).flat;
}

/** Stable hash of a level's terrain heights and solids (determinism checks). */
export function levelHash(level: Level): number {
  let h = 0x811c9dc5;
  const mix = (v: number) => {
    h = Math.imul(h ^ (Math.round(v * 1000) | 0), 0x01000193);
  };
  for (const v of level.terrain.heights) mix(v);
  for (const s of level.solids) {
    mix(s.id);
    mix(s.box.min.x);
    mix(s.box.min.y);
    mix(s.box.min.z);
    mix(s.box.max.x);
    mix(s.box.max.y);
    mix(s.box.max.z);
    mix(s.climbable ? 1 : 0);
  }
  return h >>> 0;
}

/** Hash noise re-export for tests (seeded, no Math.random). */
export const _hash2 = hash2;

// ---------------------------------------------------------------------------------------------- escape analysis
/** Rise (m) a player gets onto terrain with a jump + double jump (ENVELOPE.safeDoubleStep 3.2, with margin). */
const ESC_JUMP = 3;
/** Rise onto a SOLID top by jump + ledge grab (ENVELOPE.ledgeGrabStep). */
const ESC_GRAB = 3.6;
/** Climbing out of water onto a bank / onto a solid (swim reach). */
const ESC_SWIM_BANK = 1.2;
/** Rise per m walked up between two terrain cells (≈ 38°: inside the design slope, clear of the motor's 50° edge). */
const ESC_WALK_GRADE = 0.78;
const ESC_SWIM_GRAB = 2.4;

export type EscapeMove = 'walk' | 'drop' | 'jumpUp' | 'climb' | 'swim';
export interface EscapePoint {
  x: number;
  z: number;
  y: number;
}
export interface EscapeReport {
  /** Standable ground cells (vertices) inside the bounds. */
  standable: number;
  /** Cells reachable from the checkpoint-connected ground. */
  reachable: number;
  /** Reachable standable cells with no way back (soft-lock pockets). */
  pockets: EscapePoint[];
  drops: number;
  dropFails: EscapePoint[];
  /** Gully / slot floors and terrain hollows (local minima) tested. */
  floors: number;
  floorFails: EscapePoint[];
  /** The way out from a cell: steps (vertex positions + the move INTO each) to the checkpoint-connected ground. */
  pathOut(x: number, z: number): { x: number; z: number; y: number; move: EscapeMove }[] | null;
  /** Gully / slot floor points and hollows (for real-actor tests). */
  floorPoints: EscapePoint[];
  /** Can the player get to this cell from the checkpoint-connected ground? */
  isReachable(x: number, z: number): boolean;
}

/**
 * Grid escape analysis on the terrain vertices (+ the tops of solids covering them): a cell is standable when its ground
 * is ≤ 50° or a solid top; moves: walk (rise ≤ tan 50° × 2 m between standable cells), drop (any fall), jump up onto
 * terrain (≤ 3 m), jump + ledge grab onto a solid top (≤ 3.6 m) or climb a climbable solid (any), slide down from steep
 * cells, swim between river cells and climb out onto banks (≤ 1.2 m) or solids (≤ 2.4 m). The checkpoint-connected
 * ground is the walk-connected component of every checkpoint and the start; deep-water hazard cells count as safe (the
 * game returns the player to safe ground). A pocket is a reachable standable cell that cannot get back.
 */
export function escapeAnalysis(level: Level, sites: readonly Site[], opts: { drops?: number; seed?: number } = {}): EscapeReport {
  const t = level.terrain;
  const hf = new Heightfield(t);
  const n = t.cols * t.rows;
  const C = t.cols;
  const cs = t.cellSize;
  const B = level.bounds;
  const g = new Float64Array(n);
  const terr = new Float64Array(n);
  const stand = new Uint8Array(n); // 1 terrain ok, 2 solid top
  const climb = new Uint8Array(n);
  const water = new Float64Array(n).fill(NaN);
  const hazard = new Uint8Array(n);
  const inside = new Uint8Array(n);
  const rivers = level.rivers.map((r) => new RiverIndex(r));
  for (let r = 0; r < t.rows; r++)
    for (let c = 0; c < C; c++) {
      const i = r * C + c;
      const x = t.originX + c * cs;
      const z = t.originZ + r * cs;
      terr[i] = g[i] = t.heights[i];
      if (x < B.min.x || x > B.max.x || z < B.min.z || z > B.max.z) continue;
      inside[i] = 1;
      if (hf.slopeDeg(x, z) <= 50) stand[i] = 1;
      for (const ri of rivers) {
        const s = ri.surfaceAt(x, z);
        if (s !== null && s - g[i] > 0.8) water[i] = s;
      }
    }
  // solid tops over vertices (the highest within 12 m of the terrain); bodies cannot stand inside a solid
  const cover = (s: { box: Box3 }, fn: (i: number) => void) => {
    const c0 = Math.max(0, Math.ceil((s.box.min.x - t.originX) / cs));
    const c1 = Math.min(C - 1, Math.floor((s.box.max.x - t.originX) / cs));
    const r0 = Math.max(0, Math.ceil((s.box.min.z - t.originZ) / cs));
    const r1 = Math.min(t.rows - 1, Math.floor((s.box.max.z - t.originZ) / cs));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) fn(r * C + c);
  };
  for (const s of level.solids) {
    if (s.box.max.y - s.box.min.y < 0.2 || s.tag === 'trunk') continue; // a trunk is walked round, not a ground
    cover(s, (i) => {
      if (s.box.max.y > g[i] && s.box.max.y - terr[i] < 12 && s.box.min.y < terr[i] + 1.7) {
        g[i] = s.box.max.y;
        stand[i] = 2;
        climb[i] = s.climbable ? 1 : 0;
        water[i] = NaN;
      }
    });
  }
  for (const zn of level.zones)
    if (zn.kind === 'deepWater')
      cover(zn, (i) => {
        if (stand[i] !== 2) hazard[i] = 1;
      });
  /** Can a body move from cell i to neighbour j? (a DIAGONAL step needs one of its two corner cells open: squeezing
   *  between two cells that both stand > 0.6 m over the step is no way — the interpolated ground there is a ridge) */
  const can = (i: number, j: number): EscapeMove | null => {
    const m = can0(i, j);
    if (!m) return null;
    const ci = i % C;
    const cj = j % C;
    if (ci !== cj && Math.abs(j - i) !== 1) {
      const a = i + (cj - ci); // the corner along x
      const b = j - (cj - ci); // the corner along z
      const top = Math.max(Number.isNaN(water[i]) ? g[i] : water[i], Number.isNaN(water[j]) ? g[j] : water[j]) + 0.6;
      if (g[a] > top && g[b] > top) return null;
    }
    return m;
  };
  const can0 = (i: number, j: number): EscapeMove | null => {
    if (!inside[j]) return null;
    const wi = !Number.isNaN(water[i]);
    const wj = !Number.isNaN(water[j]);
    if (wj) return 'swim';
    const dh = g[j] - g[i];
    if (wi) {
      const s = water[i];
      if (g[j] - s <= ESC_SWIM_BANK && stand[j]) return 'walk';
      if (stand[j] === 2 && g[j] - s <= ESC_SWIM_GRAB) return 'jumpUp';
      if (stand[j] === 2 && climb[j]) return 'climb';
      return null;
    }
    if (dh <= 0) return dh < -0.5 ? 'drop' : 'walk';
    if (!stand[i]) return null; // sliding: only down
    // walking up: the rise must be walkable across one cell in ANY direction (a diagonal crosses the same riser)
    if (stand[j] === 1 && stand[i] === 1 && dh <= ESC_WALK_GRADE * cs) return 'walk';
    if (stand[j] === 2 && dh <= 0.4) return 'walk';
    if (stand[j] === 1 && dh <= ESC_JUMP) return 'jumpUp';
    if (stand[j] === 2 && dh <= ESC_GRAB) return 'jumpUp';
    if (stand[j] === 2 && climb[j]) return 'climb';
    return null;
  };
  const nb = (i: number): number[] => {
    const c = i % C;
    const out: number[] = [];
    for (const dr of [-C, 0, C])
      for (const dc of [-1, 0, 1]) {
        if ((dr === 0 && dc === 0) || (dc < 0 && c === 0) || (dc > 0 && c === C - 1)) continue;
        const j = i + dr + dc;
        if (j >= 0 && j < n) out.push(j);
      }
    return out;
  };
  // the checkpoint-connected ground: walk-connected (both ways) from every checkpoint and the start
  const main = new Uint8Array(n);
  const q: number[] = [];
  const idx = (x: number, z: number) => Math.round((z - t.originZ) / cs) * C + Math.round((x - t.originX) / cs);
  for (const p of [level.spawns.player, ...level.checkpoints.map((c) => c.pos)]) {
    const i = idx(p.x, p.z);
    if (!main[i]) {
      main[i] = 1;
      q.push(i);
    }
  }
  for (let h = 0; h < q.length; h++) {
    const i = q[h];
    for (const j of nb(i)) if (!main[j] && stand[j] && Number.isNaN(water[j]) && can(i, j) === 'walk' && can(j, i) === 'walk') {
      main[j] = 1;
      q.push(j);
    }
  }
  // escape set: reverse search from the main ground (and hazard cells: the game returns the player to safe ground)
  const esc = new Uint8Array(n);
  const next = new Int32Array(n).fill(-1);
  const eq: number[] = [];
  for (let i = 0; i < n; i++)
    if (main[i] || hazard[i]) {
      esc[i] = 1;
      eq.push(i);
    }
  for (let h = 0; h < eq.length; h++) {
    const j = eq[h];
    for (const i of nb(j))
      if (!esc[i] && inside[i] && can(i, j)) {
        esc[i] = 1;
        next[i] = j;
        eq.push(i);
      }
  }
  // reachable: forward from the main ground
  const reach = new Uint8Array(n);
  const rq: number[] = [];
  for (let i = 0; i < n; i++)
    if (main[i]) {
      reach[i] = 1;
      rq.push(i);
    }
  for (let h = 0; h < rq.length; h++) {
    const i = rq[h];
    if (hazard[i]) continue; // the game takes the player out
    for (const j of nb(i))
      if (!reach[j] && can(i, j)) {
        reach[j] = 1;
        rq.push(j);
      }
  }
  const pt = (i: number): EscapePoint => ({ x: t.originX + (i % C) * cs, z: t.originZ + Math.floor(i / C) * cs, y: g[i] });
  let standable = 0;
  let reachable = 0;
  const pockets: EscapePoint[] = [];
  for (let i = 0; i < n; i++) {
    if (!inside[i] || !stand[i] || !Number.isNaN(water[i])) continue;
    standable++;
    if (reach[i]) reachable++;
    if (reach[i] && !esc[i]) pockets.push(pt(i));
  }
  // random drops off the sites (standable, dry)
  const sd = siteField(t, sites);
  let s = ((opts.seed ?? 1) * 2654435761) >>> 0;
  const rnd = () => ((s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0), s / 4294967296);
  const dropFails: EscapePoint[] = [];
  let drops = 0;
  for (let k = 0; k < 200000 && drops < (opts.drops ?? 300); k++) {
    const c = Math.floor(rnd() * C);
    const r = Math.floor(rnd() * t.rows);
    const i = r * C + c;
    if (!inside[i] || !stand[i] || !Number.isNaN(water[i]) || sd[i] <= 0) continue;
    drops++;
    if (!esc[i]) dropFails.push(pt(i));
  }
  // floors: the landform pass's gully / slot floor points and every hollow (a standable cell no lower than none of its 8 neighbours)
  const info = LANDFORM_INFO.get(t);
  const floorPoints: EscapePoint[] = [];
  for (const f of info?.floors ?? []) floorPoints.push({ x: f.x, z: f.z, y: hf.height(f.x, f.z) });
  for (let r = 1; r < t.rows - 1; r++)
    for (let c = 1; c < C - 1; c++) {
      const i = r * C + c;
      if (!inside[i] || stand[i] !== 1 || !Number.isNaN(water[i]) || sd[i] <= 0) continue;
      let low = true;
      for (const j of [i - 1, i + 1, i - C, i + C, i - C - 1, i - C + 1, i + C - 1, i + C + 1]) if (g[j] < g[i] + 0.05) low = false;
      if (low) floorPoints.push(pt(i));
    }
  const floorFails = floorPoints.filter((p) => !esc[idx(p.x, p.z)]);
  const pathOut = (x: number, z: number) => {
    let i = idx(x, z);
    if (!esc[i]) return null;
    const out: { x: number; z: number; y: number; move: EscapeMove }[] = [];
    for (let k = 0; k < 5000 && next[i] >= 0; k++) {
      const j = next[i];
      out.push({ ...pt(j), move: can(i, j)! });
      i = j;
    }
    return out;
  };
  return { standable, reachable, pockets, drops, dropFails, floors: floorPoints.length, floorFails, pathOut, floorPoints, isReachable: (x, z) => !!reach[idx(x, z)] };
}

// ---------------------------------------------------------------------------------------------- natural rock is not a box
/** Tags of the declared parkour faces: the only rock boxes allowed (flat faces the motor runs / kicks / grabs), each set
 *  INTO a slope (≥ ROCK_FACE_BURIED of its footprint's rim inside the terrain). */
export const PARKOUR_FACE_TAGS = new Set(['runnable', 'grab']);
export const ROCK_FACE_BURIED = 0.5;

/**
 * THE CAPTAIN'S RULE FOR NATURAL ROCK: a rock solid that is not a declared parkour face is ROUND — a near-square box
 * becomes the vertical cylinder inscribed in it (`shape: 'cylinder'`, flat top, same height); an elongated one becomes
 * a row of overlapping round pieces (diameter its short side, tops equal: walkable as one) along its long axis. Boxes
 * ≤ 0.5 m across, parkour faces (`runnable` / `grab`), seals and non-rock solids are left alone. Returns the counts.
 */
/**
 * ROCKS A RULE DROPS AFTER THEY ARE PLACED (the lead's rule: on today's layout no solid that exists on main changes its
 * id): a rule that removes a landform rock as soon as it is placed records it here instead; `roundRocks` removes it — and
 * every piece it was split into — after its split, so every id main's level used is used the same way.
 */
const PENDING_DROPS = new WeakMap<LevelBuilder, Set<Solid>>();
/** LATE GROUND EDITS (the lead's rule: a late ground edit changes nothing outside the cells it edits — not a solid, not a
 *  decor item, not a zone, on any seed): a pass queues itself here from the landform hook and the assembly runs the queue
 *  (`runLateTerrain`) after EVERY scatter of its own, just before the level is built — so no stream that accepts or rejects
 *  by the ground ever sees the edit. Each job removes only what stands on its own cells. */
const LATE_TERRAIN = new WeakMap<LevelBuilder, ((b: LevelBuilder) => void)[]>();
export function deferLateTerrain(b: LevelBuilder, job: (b: LevelBuilder) => void): void {
  const q = LATE_TERRAIN.get(b);
  if (q) q.push(job);
  else LATE_TERRAIN.set(b, [job]);
}
export function runLateTerrain(b: LevelBuilder): number {
  const jobs = LATE_TERRAIN.get(b);
  if (!jobs) return 0;
  LATE_TERRAIN.delete(b);
  for (const job of jobs) job(b);
  return jobs.length;
}
export function deferRockDrop(b: LevelBuilder, so: Solid): void {
  let set = PENDING_DROPS.get(b);
  if (!set) PENDING_DROPS.set(b, (set = new Set()));
  set.add(so);
}

export function roundRocks(b: LevelBuilder): { cylinders: number; split: number; pieces: number; clustered: number; lowered: number; joined: number } {
  let cylinders = 0;
  let split = 0;
  let pieces = 0;
  const list = [...b.solids];
  for (const s of list) {
    if (s.material !== 'rock' || s.shape === 'cylinder' || PARKOUR_FACE_TAGS.has(s.tag ?? '') || s.tag === 'seal') continue;
    const w = s.box.max.x - s.box.min.x;
    const d = s.box.max.z - s.box.min.z;
    if (Math.max(w, d) <= 0.5) continue;
    if (Math.max(w, d) / Math.min(w, d) <= 1.5) {
      s.shape = 'cylinder';
      cylinders++;
      continue;
    }
    const along = w > d ? 'x' : 'z';
    const long = Math.max(w, d);
    const short = Math.min(w, d);
    const n = Math.ceil(long / short);
    const step = (long - short) / (n - 1);
    const lo = along === 'x' ? s.box.min.x : s.box.min.z;
    const sq = (k: number) => {
      const a0 = lo + step * k;
      return along === 'x'
        ? box3(a0, s.box.min.y, s.box.min.z, a0 + short, s.box.max.y, s.box.max.z)
        : box3(s.box.min.x, s.box.min.y, a0, s.box.max.x, s.box.max.y, a0 + short);
    };
    const drop = PENDING_DROPS.get(b)?.has(s);
    for (let k = 1; k < n; k++) {
      const pc = b.solid(sq(k), 'rock', { tag: s.tag, climbable: s.climbable, shape: 'cylinder' });
      if (drop) deferRockDrop(b, pc);
    }
    const first = sq(0);
    s.box = first;
    s.shape = 'cylinder';
    split++;
    pieces += n;
  }
  const lone = clusterRocks(b);
  // (until no gap is left: closing one pair can open another next to it)
  let joined = 0;
  for (let k = 0; k < 6; k++) {
    const n = closeRockGaps(b);
    joined += n;
    if (!n) break;
  }
  // (the rocks a rule dropped go now, pieces and all, after every id main's level used is used — the cluster and the gap
  // passes saw them as main did)
  const pend = PENDING_DROPS.get(b);
  if (pend?.size) {
    // (with the rock a cluster made round it after it — a later id touching it: its mates stood for it alone)
    const firstPend = [...pend];
    for (const so of b.solids) {
      if (pend.has(so) || so.material !== 'rock' || PARKOUR_FACE_TAGS.has(so.tag ?? '') || so.tag === 'seal' || so.tag === 'stepping-stone') continue;
      const B = so.box;
      if (firstPend.some((q) => so.id > q.id && B.min.x <= q.box.max.x + 0.1 && B.max.x >= q.box.min.x - 0.1 && B.min.z <= q.box.max.z + 0.1 && B.max.z >= q.box.min.z - 0.1)) pend.add(so);
    }
    for (let i = b.solids.length - 1; i >= 0; i--) if (pend.has(b.solids[i])) b.solids.splice(i, 1);
    PENDING_DROPS.delete(b);
  }
  return { cylinders, split, pieces, ...lone, joined };
}

/**
 * NO WEDGE GAPS between rocks (the structures coder's validator: a body wedges in a gap under 0.8 m): two rock solids
 * whose footprints stand 0–0.8 m apart (and overlap in height) are joined — the smaller one's facing side stretches
 * across the gap + 0.15 m along the axis that separates them, so they touch as one cluster. Stepping stones, seals and parkour
 * faces never move. Returns the rocks moved.
 */
export function closeRockGaps(b: LevelBuilder): number {
  const fixed = (s: { tag?: string }) => PARKOUR_FACE_TAGS.has(s.tag ?? '') || s.tag === 'seal' || s.tag === 'stepping-stone';
  const rocks = b.solids.filter((s) => s.material === 'rock');
  let moved = 0;
  for (let a = 0; a < rocks.length; a++)
    for (let c = a + 1; c < rocks.length; c++) {
      const A = rocks[a].box;
      const B = rocks[c].box;
      if (A.max.y < B.min.y || B.max.y < A.min.y) continue;
      const gx = Math.max(A.min.x - B.max.x, B.min.x - A.max.x);
      const gz = Math.max(A.min.z - B.max.z, B.min.z - A.max.z);
      const gap = Math.max(gx, gz);
      if (!(gap > 0 && gap < 0.8)) continue;
      const areaA = (A.max.x - A.min.x) * (A.max.z - A.min.z);
      const areaB = (B.max.x - B.min.x) * (B.max.z - B.min.z);
      let [mv, st] = areaA <= areaB ? [rocks[a], rocks[c]] : [rocks[c], rocks[a]];
      if (fixed(mv)) [mv, st] = [st, mv];
      if (fixed(mv)) continue;
      const m = mv.box;
      const t = st.box;
      const step = gap + 0.15;
      // (the facing side STRETCHES across the gap — never a move: moving a rock to close one gap opened another against
      // a third, and the rounds cycled — the structures coder's fort layout kept rocks 31 / 32 0.26 m apart)
      if (gx >= gz) {
        if ((t.min.x + t.max.x) / 2 > (m.min.x + m.max.x) / 2) mv.box = box3(m.min.x, m.min.y, m.min.z, m.max.x + step, m.max.y, m.max.z);
        else mv.box = box3(m.min.x - step, m.min.y, m.min.z, m.max.x, m.max.y, m.max.z);
      } else if ((t.min.z + t.max.z) / 2 > (m.min.z + m.max.z) / 2) mv.box = box3(m.min.x, m.min.y, m.min.z, m.max.x, m.max.y, m.max.z + step);
      else mv.box = box3(m.min.x, m.min.y, m.min.z - step, m.max.x, m.max.y, m.max.z);
      moved++;
    }
  return moved;
}

/** The tallest a round rock may stand ALONE (m over the ground at its centre): taller ones belong to a cluster. */
export const LONE_ROCK_MAX = 1.2;

const roundR = (s: Solid) => Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z) / 2;
const centreOf = (s: Solid) => ({ x: (s.box.min.x + s.box.max.x) / 2, z: (s.box.min.z + s.box.max.z) / 2 });

/** Round rock solids standing more than LONE_ROCK_MAX over the ground with no other rock touching them (within 0.3 m). */
export function loneTallRocks(solids: readonly Solid[], th: (x: number, z: number) => number): Solid[] {
  const rocks = solids.filter((s) => s.material === 'rock' && s.shape === 'cylinder' && !PARKOUR_FACE_TAGS.has(s.tag ?? '') && s.tag !== 'seal');
  return rocks.filter((s) => {
    const c = centreOf(s);
    if (s.box.max.y - th(c.x, c.z) <= LONE_ROCK_MAX + 0.01) return false;
    const r = roundR(s);
    return !solids.some((o) => {
      if (o === s || o.material !== 'rock') return false;
      const oc = centreOf(o);
      const or = o.shape === 'cylinder' ? roundR(o) : Math.hypot(o.box.max.x - o.box.min.x, o.box.max.z - o.box.min.z) / 2;
      return Math.hypot(oc.x - c.x, oc.z - c.z) < r + or + 0.3 && o.box.max.y > s.box.min.y && o.box.min.y < s.box.max.y;
    });
  });
}

/**
 * THE ROCK RULE (the review: "lone round drums over 1.2 m read as oil drums"): every round rock over LONE_ROCK_MAX with
 * no rock touching it gets a CLUSTER — two companions of 0.55–0.75 × its radius and 0.45–0.75 × its height,
 * overlapping it on its UPHILL side (seated into the slope, away from the path below), their bases sunk 0.2 m under the
 * lowest ground of their footprints. A companion that would touch any non-rock solid (a trunk, a building) is not
 * placed; a rock left with none is lowered to LONE_ROCK_MAX. Deterministic (hashes of the rock's position).
 */
export function clusterRocks(b: LevelBuilder): { clustered: number; lowered: number } {
  let clustered = 0;
  let lowered = 0;
  for (const s of loneTallRocks(b.solids, (x, z) => b.th(x, z))) {
    const c = centreOf(s);
    const r = roundR(s);
    const h = s.box.max.y - b.th(c.x, c.z);
    // uphill: the direction the ground rises most within 2r
    let up = 0;
    let best = -Infinity;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const g = b.th(c.x + Math.cos(a) * 2 * r, c.z + Math.sin(a) * 2 * r);
      if (g > best) {
        best = g;
        up = a;
      }
    }
    let placed = 0;
    for (const [k, da] of [[0, -0.9], [1, 0.9], [2, 0]] as const) {
      if (placed >= 2) break;
      const hh = hash2(Math.round(c.x * 10) + k * 7919, Math.round(c.z * 10), 4441);
      const rc = r * (0.55 + 0.2 * hh);
      const hc = Math.max(0.5, h * (0.45 + 0.3 * hash2(Math.round(c.x * 10), Math.round(c.z * 10) + k * 104729, 4447)));
      const a = up + da;
      const d = r + rc * 0.45;
      const x = c.x + Math.cos(a) * d;
      const z = c.z + Math.sin(a) * d;
      let g0 = Infinity;
      for (const [ox, oz] of [[0, 0], [rc, 0], [-rc, 0], [0, rc], [0, -rc]]) g0 = Math.min(g0, b.th(x + ox, z + oz));
      const box = box3(x - rc, g0 - 0.2, z - rc, x + rc, g0 + hc, z + rc);
      // (no overlap with anything but rock, and no wedge gap < MIN_SOLID_GAP to any solid it does not overlap)
      const hit = b.solids.some((o) => {
        if (o === s || o.box.min.y >= box.max.y || o.box.max.y <= box.min.y) return false;
        const gx = Math.max(o.box.min.x - box.max.x, box.min.x - o.box.max.x);
        const gz = Math.max(o.box.min.z - box.max.z, box.min.z - o.box.max.z);
        const gap = Math.max(gx, gz);
        if (gap < 0) return o.material !== 'rock';
        return gap < MIN_SOLID_GAP + 0.05;
      });
      if (hit) continue;
      b.solid(box, 'rock', { tag: s.tag === 'tor' ? 'outcrop' : (s.tag ?? 'outcrop'), shape: 'cylinder' });
      placed++;
    }
    if (placed) clustered++;
    else {
      s.box = box3(s.box.min.x, s.box.min.y, s.box.min.z, s.box.max.x, b.th(c.x, c.z) + LONE_ROCK_MAX, s.box.max.z);
      lowered++;
    }
  }
  return { clustered, lowered };
}

/** The share of a box's footprint rim (0.3 m outside it, every 0.5 m) where the terrain stands at or above its mid-height. */
export function buriedShare(hf: Heightfield, box: Box3, others: readonly Solid[] = []): number {
  const mid = (box.min.y + box.max.y) / 2;
  let n = 0;
  let inside = 0;
  const x0 = box.min.x - 0.3;
  const x1 = box.max.x + 0.3;
  const z0 = box.min.z - 0.3;
  const z1 = box.max.z + 0.3;
  // (a rim sample inside the next rock of a run of faces counts as buried: one long face built of several boxes)
  const inRock = (x: number, z: number) => others.some((o) => o.box !== box && o.material === 'rock' && x >= o.box.min.x && x <= o.box.max.x && z >= o.box.min.z && z <= o.box.max.z && mid >= o.box.min.y && mid <= o.box.max.y);
  const sample = (x: number, z: number) => {
    n++;
    if (hf.height(x, z) >= mid || inRock(x, z)) inside++;
  };
  for (let x = x0; x <= x1 + 1e-6; x += 0.5) {
    sample(x, z0);
    sample(x, z1);
  }
  for (let z = z0 + 0.5; z < z1 - 1e-6; z += 0.5) {
    sample(x0, z);
    sample(x1, z);
  }
  return n ? inside / n : 0;
}

/** Validator of the rule: no rock box > 0.5 m across unless a declared parkour face, and every parkour-face box
 *  ≥ ROCK_FACE_BURIED buried. */
export function validateRocks(level: Level): string[] {
  const hf = new Heightfield(level.terrain);
  const out: string[] = [];
  for (const s of level.solids) {
    if (s.material !== 'rock' || s.shape === 'cylinder' || s.tag === 'seal') continue;
    const w = s.box.max.x - s.box.min.x;
    const d = s.box.max.z - s.box.min.z;
    const at = `(${((s.box.min.x + s.box.max.x) / 2).toFixed(1)}, ${((s.box.min.z + s.box.max.z) / 2).toFixed(1)})`;
    if (PARKOUR_FACE_TAGS.has(s.tag ?? '')) {
      const near = level.solids.filter((o) => o.box.max.x > s.box.min.x - 1 && o.box.min.x < s.box.max.x + 1 && o.box.max.z > s.box.min.z - 1 && o.box.min.z < s.box.max.z + 1);
      const share = buriedShare(hf, s.box, near);
      if (share < ROCK_FACE_BURIED) out.push(`rock ${s.id} (${s.tag}) at ${at}: a parkour face standing free (${(share * 100).toFixed(0)} % of its rim in the slope, ≥ ${ROCK_FACE_BURIED * 100} %)`);
    } else if (Math.max(w, d) > 0.5) out.push(`rock ${s.id} (${s.tag ?? 'untagged'}) at ${at}: a ${w.toFixed(1)} × ${d.toFixed(1)} m box — natural rock is round (shape 'cylinder') or relief`);
  }
  for (const s of loneTallRocks(level.solids, (x, z) => hf.height(x, z))) {
    const c = centreOf(s);
    out.push(`rock ${s.id} (${s.tag ?? 'untagged'}) at (${c.x.toFixed(1)}, ${c.z.toFixed(1)}): a lone round rock ${(s.box.max.y - hf.height(c.x, c.z)).toFixed(1)} m tall — over ${LONE_ROCK_MAX} m a rock stands in a cluster (clusterRocks) or is lowered`);
  }
  return out;
}
