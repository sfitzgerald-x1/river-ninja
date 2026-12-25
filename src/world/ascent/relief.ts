// The ascent's terrain grid and its walking corridor (a distance field round the layout's paths, pads and annexes). The
// relief itself is the terrain coder's: buildAscent's `landforms.shapeTerrain` hook.
import { clamp } from '../../core/math';
import { TerrainComposer, type RectXZ } from '../terrain';
import { ASCENT, type AscentLayout, type Rect } from './layout';

/** The heightfield grid: 2 m cells over the bounds plus one cell. */
export const GRID = { originX: -152, originZ: -462, cell: 2, cols: 153, rows: 386 } as const; // bounds ± 2 m (layout v0.8: z0 −460)
/** The Empress's reflecting channel, RELATIVE to her court's pad (step S): 15.75 m in from its south edge, from 2.5 m to
 *  31.5 m in from its west edge. `CHANNEL` is today's (A2's pad x −37 …, z 0 …). */
export const channelOf = (s: { pad?: { x0: number; z0: number } }) => ({ z: s.pad!.z0 + 15.75, width: 3.5, depth: 0.3, x0: s.pad!.x0 + 2.5, x1: s.pad!.x0 + 31.5 }) as const;
export const CHANNEL = { z: 15.75, width: 3.5, depth: 0.3, x0: -34.5, x1: -5.5 } as const;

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
