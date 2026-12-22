// The ascent's terrain: the grid, the rivers (from the layout table) and — until the terrain coder's relief lands —
// a PLACEHOLDER RELIEF built from the layout: a sunken corridor along every path and over every stop, sealed by a
// sheer bank, with forested slopes beyond and a rim at the bounds. Swapping in the real relief is one line in
// buildAscent (the `landforms.shapeTerrain` hook replaces `placeholderRelief`).
import type { River } from '../../core/contract';
import { clamp, smoothstep } from '../../core/math';
import { fbm, ridged } from '../noise';
import { PAINT, rectXZ, TerrainComposer, type RectXZ } from '../terrain';
import { ASCENT, type AscentLayout, type Rect } from './layout';

/** The heightfield grid: 2 m cells over the bounds plus one cell. */
export const GRID = { originX: -152, originZ: -462, cell: 2, cols: 153, rows: 386 } as const; // bounds ± 2 m (layout v0.8: z0 −460)
/** Depth of the flowing river and the pond; the lantern court's reflecting channel. */
export const RIVER_DEPTH = 2.6;
/** The Empress's reflecting channel, RELATIVE to her court's pad (step S): 15.75 m in from its south edge, from 2.5 m to
 *  31.5 m in from its west edge. `CHANNEL` is today's (A2's pad x −37 …, z 0 …). */
export const channelOf = (s: { pad?: { x0: number; z0: number } }) => ({ z: s.pad!.z0 + 15.75, width: 3.5, depth: 0.3, x0: s.pad!.x0 + 2.5, x1: s.pad!.x0 + 31.5 }) as const;
export const CHANNEL = { z: 15.75, width: 3.5, depth: 0.3, x0: -34.5, x1: -5.5 } as const;
/** Height of the sheer bank that seals the placeholder corridor (m) and its horizontal run. */
const BANK = 9;
const BANK_RUN = 3;
/** Flat apron round every pad / annex and either side of a path, inside the bank (m). */
const APRON = 3;

/** The terrain grid of a build: today's fixed `GRID` for today's layout; for any other layout (the journey) the terrain
 *  coder's preview grid over its bounds (2 m cells from the bounds' corner rounded down) — the grid its legs are built on. */
export const newComposer = (L: AscentLayout = ASCENT): TerrainComposer => {
  if (L === ASCENT) return new TerrainComposer(GRID.originX, GRID.originZ, GRID.cell, GRID.cols, GRID.rows);
  const B = L.bounds;
  const cs = 2;
  const ox = Math.floor(B.x0 / cs) * cs;
  const oz = Math.floor(B.z0 / cs) * cs;
  return new TerrainComposer(ox, oz, cs, Math.ceil((B.x1 - ox) / cs) + 1, Math.ceil((B.z1 - oz) / cs) + 1);
};

// ----------------------------------------------------------------------------------------------- rivers
/** The flowing river in two parts: from the spring into the pond, and from the pond's spill to the south edge. */
export function ascentRivers(L: AscentLayout = ASCENT): { upper: River; lower: River; pond: River; channel: River } {
  const pts = L.river.points;
  const pondIn = pts.findIndex((p) => p[1] === L.pond.surfaceY);
  const toRiver = (ps: [number, number, number][], flow: number): River => ({
    points: ps.map(([x, , z]) => ({ x, y: z })),
    widths: ps.map(() => L.river.width),
    surfaceY: ps.map(([, y]) => y),
    flow,
  });
  const upper = toRiver(pts.slice(0, pondIn + 1), 1.6);
  const lower = toRiver(pts.slice(L.pond.spill), 1.8);
  // the pond: a closed ring round the island, each point midway between the island's edge and the shore, as wide as
  // that gap — a level surface everywhere (flow 0)
  const P = L.pond;
  const ring: { x: number; y: number }[] = [];
  const widths: number[] = [];
  const n = 28;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const R = 1 / Math.sqrt((c / P.rx) ** 2 + (s / P.rz) ** 2);
    const m = (R + P.island.r) / 2;
    ring.push({ x: Math.round((P.centre[0] + c * m) * 1000) / 1000, y: Math.round((P.centre[1] + s * m) * 1000) / 1000 });
    widths.push(Math.round((R - P.island.r) * 1000) / 1000);
  }
  const pond: River = { points: ring, widths, surfaceY: ring.map(() => P.surfaceY), flow: 0 };
  const A2 = L.stops.find((s) => s.id === 'A2')!;
  // (her court's channel in HER frame: pad-relative, = CHANNEL on today's layout — on the journey it was carved at today's
  // absolute place, outside her court)
  const CH = channelOf(A2);
  const channel: River = {
    points: [
      { x: CH.x0, y: CH.z },
      { x: (CH.x0 + CH.x1) / 2, y: CH.z },
      { x: CH.x1, y: CH.z },
    ],
    widths: [CH.width, CH.width, CH.width],
    surfaceY: [A2.y - 0.05, A2.y - 0.05, A2.y - 0.05],
    flow: 0,
  };
  return { upper, lower, pond, channel };
}

// ----------------------------------------------------------------------------------------------- corridor
interface Capsule {
  ax: number;
  az: number;
  ay: number;
  bx: number;
  bz: number;
  by: number;
  hw: number;
}
const flatRects = (L: AscentLayout): { r: Rect; y: number }[] => L.stops.flatMap((s) => [...(s.pad ? [s.pad] : []), ...(s.annex ?? [])].map((r) => ({ r, y: s.y })));
const capsules = (L: AscentLayout, extra: number): Capsule[] =>
  L.paths.flatMap((p) => p.points.slice(1).map((b, i) => ({ ax: p.points[i][0], ay: p.points[i][1], az: p.points[i][2], bx: b[0], by: b[1], bz: b[2], hw: p.width / 2 + extra })));
/** Distance from a point to a capsule's centre segment, and the path height at the closest point. */
function capsuleHit(c: Capsule, x: number, z: number): { d: number; y: number } {
  const ex = c.bx - c.ax;
  const ez = c.bz - c.az;
  const t = clamp(((x - c.ax) * ex + (z - c.az) * ez) / (ex * ex + ez * ez || 1), 0, 1);
  return { d: Math.hypot(x - (c.ax + ex * t), z - (c.az + ez * t)), y: c.ay + (c.by - c.ay) * t };
}
const rectDist = (r: Rect, x: number, z: number) => Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1));

/**
 * The corridor as a distance field on the terrain grid (computed once: the layout is constant): per vertex the distance
 * beyond the nearest path's walked band (`dp`, m) and beyond the nearest pad / annex (`dr`), with that shape's height.
 * Out to FIELD_REACH m; farther vertices hold FIELD_REACH.
 */
const FIELD_REACH = 90;
interface Field {
  dp: Float32Array;
  yp: Float32Array;
  dr: Float32Array;
  yr: Float32Array;
}
let fieldMemo: Field | null = null;
/** Forget the corridor field (each build calls it first: the field is the layout's, and a layout edited in place between two builds
 *  — the same object, new numbers — must not read the last build's; Sol on #475). */
export function resetCorridorField(): void {
  fieldMemo = null;
}
function corridorField(L: AscentLayout = ASCENT): Field {
  if (fieldMemo && L === ASCENT) return fieldMemo;
  const n = GRID.cols * GRID.rows;
  const f: Field = { dp: new Float32Array(n).fill(FIELD_REACH), yp: new Float32Array(n), dr: new Float32Array(n).fill(FIELD_REACH), yr: new Float32Array(n) };
  const visit = (x0: number, z0: number, x1: number, z1: number, fn: (i: number, x: number, z: number) => void) => {
    const c0 = Math.max(0, Math.ceil((x0 - GRID.originX) / GRID.cell));
    const c1 = Math.min(GRID.cols - 1, Math.floor((x1 - GRID.originX) / GRID.cell));
    const r0 = Math.max(0, Math.ceil((z0 - GRID.originZ) / GRID.cell));
    const r1 = Math.min(GRID.rows - 1, Math.floor((z1 - GRID.originZ) / GRID.cell));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) fn(r * GRID.cols + c, GRID.originX + c * GRID.cell, GRID.originZ + r * GRID.cell);
  };
  const R = FIELD_REACH;
  for (const c of capsules(L, 0))
    visit(Math.min(c.ax, c.bx) - c.hw - R, Math.min(c.az, c.bz) - c.hw - R, Math.max(c.ax, c.bx) + c.hw + R, Math.max(c.az, c.bz) + c.hw + R, (i, x, z) => {
      const h = capsuleHit(c, x, z);
      const d = Math.max(0, h.d - c.hw);
      if (d < f.dp[i]) (f.dp[i] = d), (f.yp[i] = h.y);
    });
  for (const q of flatRects(L))
    visit(q.r.x0 - R, q.r.z0 - R, q.r.x1 + R, q.r.z1 + R, (i, x, z) => {
      const d = rectDist(q.r, x, z);
      if (d < f.dr[i]) (f.dr[i] = d), (f.yr[i] = q.y);
    });
  if (L === ASCENT) fieldMemo = f;
  return f;
}
/** Bilinear sample of a field array at x/z. */
function sampleField(a: Float32Array, x: number, z: number): number {
  const fx = clamp((x - GRID.originX) / GRID.cell, 0, GRID.cols - 1.000001);
  const fz = clamp((z - GRID.originZ) / GRID.cell, 0, GRID.rows - 1.000001);
  const c = Math.floor(fx);
  const r = Math.floor(fz);
  const tx = fx - c;
  const tz = fz - r;
  const n = GRID.cols;
  return (a[r * n + c] * (1 - tx) + a[r * n + c + 1] * tx) * (1 - tz) + (a[(r + 1) * n + c] * (1 - tx) + a[(r + 1) * n + c + 1] * tx) * tz;
}

/**
 * PLACEHOLDER RELIEF (replaced by the terrain coder's `shapeTerrain`): every path and stop lies in a flat corridor
 * (its own height, `APRON` m either side), walled by a `BANK` m sheer bank; beyond it the slopes rise with noise to
 * ridges, and the rim at the bounds is sheer. Then paths and pads are flattened exactly (see `flattenLayout`).
 */
export function placeholderRelief(tc: TerrainComposer, seed: number, L: AscentLayout = ASCENT): void {
  // paths get a flat apron either side; pads and annexes none (an arena's wall stands on its edge, the bank behind it)
  const F = corridorField(L);
  const B = L.bounds;
  let i = -1;
  tc.fill((x, z) => {
    i++;
    // corridor distance (0 inside) and the corridor's height there (the nearest shape's)
    const dp = Math.max(0, F.dp[i] - APRON);
    const d = Math.min(dp, F.dr[i]);
    const y = dp <= F.dr[i] ? F.yp[i] : F.yr[i];
    if (d === 0) return y;
    // the mirror pond's shelf: level shore ground 1 m over the water round the whole pond (and its island)
    const P = L.pond;
    const e = ((x - P.centre[0]) / (P.rx + 4)) ** 2 + ((z - P.centre[1]) / (P.rz + 4)) ** 2;
    if (e <= 1) return P.surfaceY + 1;
    // a sheer bank from the corridor's very edge (no walkable ledge at its foot)
    const bank = BANK * Math.min(1, d / BANK_RUN);
    const far = Math.max(0, d - BANK_RUN);
    const slope = 0.28 * far + 10 * fbm(x, z, seed * 31 + 7, 70, 4) * Math.min(1, far / 25) + 8 * ridged(x, z, seed * 17 + 3, 110, 3) * Math.min(1, far / 40);
    const edge = Math.min(x - B.x0, B.x1 - x, z - B.z0, B.z1 - z);
    const rim = edge < 16 ? (16 - edge) * 5 : 0;
    return y + bank + slope + rim;
  });
}

/**
 * Exact flats over the layout (with ANY relief): every pad / annex at its stop height, every path's walked band
 * (width + 1 m) at its centre-line height, blending 2 m to the relief beside it.
 */
export function flattenLayout(tc: TerrainComposer, L: AscentLayout = ASCENT): void {
  // pads first, then flat path legs, then stair legs (a stair's ramp wins over the flats it joins: its treads sit on it)
  // (exactly to the pad's edge: no flat ring outside an arena's wall; the last grid cell inside the edge may rise —
  // arena floors are checked 2 m in from their pads)
  for (const f of flatRects(L)) tc.pad(rectXZ(f.r.x0, f.r.z0, f.r.x1, f.r.z1), f.y, 0);
  const caps = capsules(L, 0.5);
  const steep = (c: Capsule) => Math.abs(c.by - c.ay) > Math.hypot(c.bx - c.ax, c.bz - c.az) * Math.tan((5 * Math.PI) / 180);
  for (const c of [...caps.filter((cc) => !steep(cc)), ...caps.filter(steep)]) {
    const box = rectXZ(Math.min(c.ax, c.bx) - c.hw - 2, Math.min(c.az, c.bz) - c.hw - 2, Math.max(c.ax, c.bx) + c.hw + 2, Math.max(c.az, c.bz) + c.hw + 2);
    tc.forEachIn(box, (i, x, z) => {
      const h = capsuleHit(c, x, z);
      if (h.d <= c.hw) tc.heights[i] = h.y;
      else if (h.d < c.hw + 2) {
        const w = smoothstep(0, 1, (h.d - c.hw) / 2);
        tc.heights[i] = h.y + (tc.heights[i] - h.y) * w;
      }
    });
  }
}

/** Carve the rivers, the pond (and raise its island), the court's channel; paint paths, pads, shores, rock. */
export function carveWater(tc: TerrainComposer, L: AscentLayout = ASCENT): ReturnType<typeof ascentRivers> {
  const rv = ascentRivers(L);
  // the flowing river: banks at least 1 m over the surface along it first, so it never floats, then a steep slot
  for (const r of [rv.upper, rv.lower]) {
    for (let i = 0; i + 1 < r.points.length; i++) {
      const a = r.points[i];
      const b = r.points[i + 1];
      const hw = r.widths[i] / 2 + 3;
      tc.forEachIn(rectXZ(Math.min(a.x, b.x) - hw, Math.min(a.y, b.y) - hw, Math.max(a.x, b.x) + hw, Math.max(a.y, b.y) + hw), (v, x, z) => {
        const ex = b.x - a.x;
        const ez = b.y - a.y;
        const t = clamp(((x - a.x) * ex + (z - a.y) * ez) / (ex * ex + ez * ez || 1), 0, 1);
        if (Math.hypot(x - (a.x + ex * t), z - (a.y + ez * t)) > hw) return;
        const s = r.surfaceY[i] + (r.surfaceY[i + 1] - r.surfaceY[i]) * t;
        if (tc.heights[v] < s + 1) tc.heights[v] = s + 1;
      });
    }
    tc.carveRiver(r, { depths: r.points.map(() => RIVER_DEPTH), bankSlope: Math.tan((62 * Math.PI) / 180), bankReach: 5 });
    // a flat-bottomed slot: the whole channel at full depth, its sides sheer (no wading shelf: deep water starts at the
    // bank, so a few long hazard boxes cover it — ascent/hazards.ts)
    for (let i = 0; i + 1 < r.points.length; i++) {
      const a = r.points[i];
      const b = r.points[i + 1];
      const hw = r.widths[i] / 2;
      tc.forEachIn(rectXZ(Math.min(a.x, b.x) - hw, Math.min(a.y, b.y) - hw, Math.max(a.x, b.x) + hw, Math.max(a.y, b.y) + hw), (v, x, z) => {
        const ex = b.x - a.x;
        const ez = b.y - a.y;
        const t = clamp(((x - a.x) * ex + (z - a.y) * ez) / (ex * ex + ez * ez || 1), 0, 1);
        if (Math.hypot(x - (a.x + ex * t), z - (a.y + ez * t)) >= hw) return;
        const sy = r.surfaceY[i] + (r.surfaceY[i + 1] - r.surfaceY[i]) * t;
        tc.heights[v] = Math.min(tc.heights[v], sy - RIVER_DEPTH);
      });
    }
  }
  tc.carveRiver(rv.pond, { depths: rv.pond.points.map(() => L.pond.depth), bankSlope: Math.tan((30 * Math.PI) / 180), bankReach: 2 });
  // the island: flat at its top to 2/3 of its radius, then down to below the water at its edge (dry banks emerge
  // inside the water boundary)
  const I = L.pond.island;
  tc.forEachIn(rectXZ(I.centre[0] - I.r, I.centre[1] - I.r, I.centre[0] + I.r, I.centre[1] + I.r), (v, x, z) => {
    const d = Math.hypot(x - I.centre[0], z - I.centre[1]);
    if (d > I.r) return;
    const top = I.topY;
    const edge = L.pond.surfaceY - 0.6;
    const h = d <= I.r * 0.4 ? top : top + (edge - top) * smoothstep(I.r * 0.4, I.r, d);
    tc.heights[v] = h;
  });
  // (her court's channel: removed — the user's instruction)
  // paint: paths, pads, shores and steep rock
  for (const c of capsules(L, 0.5)) {
    const box = rectXZ(Math.min(c.ax, c.bx) - c.hw, Math.min(c.az, c.bz) - c.hw, Math.max(c.ax, c.bx) + c.hw, Math.max(c.az, c.bz) + c.hw);
    tc.forEachIn(box, (i, x, z) => {
      if (capsuleHit(c, x, z).d <= c.hw) tc.paint[i] = PAINT.path;
    });
  }
  for (const f of flatRects(L)) tc.forEachIn(rectXZ(f.r.x0, f.r.z0, f.r.x1, f.r.z1), (i) => tc.paint[i] === PAINT.path || (tc.paint[i] = PAINT.earth));
  for (let i = 0; i < tc.heights.length; i++) {
    if (tc.riverDist[i] < L.river.width / 2 + 2) tc.paint[i] = PAINT.shore;
    else if (tc.paint[i] !== PAINT.path && tc.slopeAt(i) > 40) tc.paint[i] = PAINT.rock;
  }
  return rv;
}

/** The flat walking corridor (paths ± width/2 + `extra`, pads / annexes + `extra`) as a test: for scatter masks. */
export function inCorridor(x: number, z: number, extra: number, L: AscentLayout = ASCENT): boolean {
  if (L !== ASCENT) {
    for (const c of capsules(L, extra)) if (capsuleHit(c, x, z).d <= c.hw) return true;
    for (const f of flatRects(L)) if (rectDist(f.r, x, z) <= extra) return true;
    return false;
  }
  // the distance field (± 1 m at the grid's resolution: for scatter masks and flood bounds, not for rules)
  const F = corridorField(L);
  return Math.min(sampleField(F.dp, x, z), sampleField(F.dr, x, z)) <= extra;
}
export type { RectXZ };
