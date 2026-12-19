/**
 * FROZEN TEST LEVELS (mechanics-internal test kit; owner: mechanics lead).
 *
 * A behaviour fingerprint or a height-budget fixture must stand on geometry that NEVER changes — not on the live game
 * level, which is rebuilt with every level head. This kit cuts a piece out of any `Level` and stores it as plain data:
 *
 *   const piece = cropLevel(someLevel, { min: { x: 40, z: -20 }, max: { x: 110, z: 60 } });
 *   const src = frozenLevelSource(piece, 'KEEP_AND_TOWER');   // TypeScript module text: commit it beside your tests
 *   …
 *   import { KEEP_AND_TOWER } from './fixtures/keepAndTower';
 *   const level = thawLevel(KEEP_AND_TOWER);                   // a fresh Level each call
 *
 * `freezeLevel` / `thawLevel` round-trip EXACTLY (heights as raw float64, everything else as JSON numbers), and a crop
 * keeps the source's terrain grid (origin, cell size, dimensions), so a test running on the thawed piece sees
 * bit-identical terrain, water and solids to the level it was cut from, inside the box — an existing fingerprint taken
 * inside a generous box should not change at all.
 * Decor (no colliders, no gameplay) is dropped. Renderer-only terrain data (`arenaEdges`) is dropped.
 */
import type { Level, TerrainData } from '../../../core/contract';
import type { Box3, Vec3 } from '../../../core/math';

/** A plan rectangle (world x / z). */
export interface PlanBox {
  min: { x: number; z: number };
  max: { x: number; z: number };
}

const inPlan = (p: { x: number; z: number }, b: PlanBox): boolean => p.x >= b.min.x && p.x <= b.max.x && p.z >= b.min.z && p.z <= b.max.z;
const boxMeets = (a: Box3, b: PlanBox): boolean => a.max.x >= b.min.x && a.min.x <= b.max.x && a.max.z >= b.min.z && a.min.z <= b.max.z;

/**
 * The terrain with the SAME origin, cell size and dimensions (so every physics lookup does the same arithmetic and
 * heights inside the box are bit-identical), but with everything outside the box's cells flattened to the nearest
 * edge value of the kept window. `freezeLevel` stores only the window.
 */
function cropTerrain(t: TerrainData, b: PlanBox): TerrainData {
  const c0 = Math.max(0, Math.min(t.cols - 2, Math.floor((b.min.x - t.originX) / t.cellSize)));
  const c1 = Math.min(t.cols - 1, Math.max(c0 + 1, Math.ceil((b.max.x - t.originX) / t.cellSize)));
  const r0 = Math.max(0, Math.min(t.rows - 2, Math.floor((b.min.z - t.originZ) / t.cellSize)));
  const r1 = Math.min(t.rows - 1, Math.max(r0 + 1, Math.ceil((b.max.z - t.originZ) / t.cellSize)));
  const n = t.cols * t.rows;
  const heights: number[] = new Array(n);
  const paint: number[] | undefined = t.paint ? new Array(n) : undefined;
  for (let r = 0; r < t.rows; r++) {
    const sr = r < r0 ? r0 : r > r1 ? r1 : r;
    for (let c = 0; c < t.cols; c++) {
      const sc = c < c0 ? c0 : c > c1 ? c1 : c;
      heights[r * t.cols + c] = t.heights[sr * t.cols + sc];
      if (paint && t.paint) paint[r * t.cols + c] = t.paint[sr * t.cols + sc];
    }
  }
  const out: TerrainData = { originX: t.originX, originZ: t.originZ, cellSize: t.cellSize, cols: t.cols, rows: t.rows, heights };
  if (paint) out.paint = paint;
  return out;
}

/** Whether any segment of the river's ribbon (its centre line widened by half its width) can meet the plan box: a conservative bounds test — it may keep a reach that only passes near a corner, never drops one whose water is inside. */
function riverMeets(r: { points: { x: number; y: number }[]; widths: number[] }, box: { min: { x: number; z: number }; max: { x: number; z: number } }): boolean {
  const n = r.points.length;
  for (let i = 0; i < n; i++) {
    const a = r.points[i];
    const b = r.points[Math.min(i + 1, n - 1)];
    const hw = Math.max(r.widths[i] ?? 0, r.widths[Math.min(i + 1, n - 1)] ?? 0) / 2;
    const x0 = Math.min(a.x, b.x) - hw;
    const x1 = Math.max(a.x, b.x) + hw;
    const z0 = Math.min(a.y, b.y) - hw;
    const z1 = Math.max(a.y, b.y) + hw;
    if (x1 >= box.min.x && x0 <= box.max.x && z1 >= box.min.z && z0 <= box.max.z) return true;
  }
  return false;
}

/**
 * The piece of `level` inside the plan box `box`, as a new self-contained Level (deep-copied: mutating it never
 * touches the source):
 *  - terrain: the same grid (origin, cell size, dimensions), flattened outside the box's cells — heights and every
 *    physics lookup inside the box are bit-identical to the source; only the window is stored when frozen;
 *  - solids, zones, forts: every one whose box MEETS the plan box, kept whole (never clipped);
 *  - rivers: every record whose RIBBON meets the box (any segment's plan bounds, widened by its half width), kept
 *    whole — a reach whose points all lie outside but whose water reaches in is kept; falls with their lip or foot inside;
 *  - enemy spawns, checkpoints, pickups, sections: those positioned inside; paths with a point inside;
 *  - the player spawn: kept if inside, else the box's centre on the terrain;
 *  - decor: dropped (pass `keepDecor` to keep what stands inside); routes: dropped; bounds: the box, with the
 *    source's vertical extent.
 * Cut GENEROUSLY: anything a test can see, hear or reach from inside must be inside the box.
 */
export function cropLevel(level: Level, box: PlanBox, opts: { name?: string; keepDecor?: boolean } = {}): Level {
  const src = JSON.parse(JSON.stringify(level)) as Level; // levels are plain data
  const terrain = cropTerrain(src.terrain, box);
  const centre: Vec3 = { x: (box.min.x + box.max.x) / 2, y: 0, z: (box.min.z + box.max.z) / 2 };
  {
    const c = Math.min(terrain.cols - 1, Math.max(0, Math.round((centre.x - terrain.originX) / terrain.cellSize)));
    const r = Math.min(terrain.rows - 1, Math.max(0, Math.round((centre.z - terrain.originZ) / terrain.cellSize)));
    centre.y = terrain.heights[r * terrain.cols + c];
  }
  const out: Level = {
    name: opts.name ?? `${src.name} (crop)`,
    bounds: {
      min: { x: Math.max(box.min.x, src.bounds.min.x), y: src.bounds.min.y, z: Math.max(box.min.z, src.bounds.min.z) },
      max: { x: Math.min(box.max.x, src.bounds.max.x), y: src.bounds.max.y, z: Math.min(box.max.z, src.bounds.max.z) },
    },
    terrain,
    solids: src.solids.filter((s) => boxMeets(s.box, box)),
    zones: src.zones.filter((z) => boxMeets(z.box, box)),
    rivers: src.rivers.filter((r) => riverMeets(r, box)),
    decor: opts.keepDecor ? src.decor.filter((d) => inPlan((d as unknown as { pos: Vec3 }).pos, box)) : [],
    spawns: {
      player: inPlan(src.spawns.player, box) ? src.spawns.player : centre,
      playerYaw: src.spawns.playerYaw,
      enemies: src.spawns.enemies.filter((e) => inPlan((e as unknown as { pos: Vec3 }).pos, box)),
    },
    forts: src.forts.filter((f) => boxMeets(f.bounds, box)),
    checkpoints: src.checkpoints.filter((c) => inPlan(c.pos, box)),
    backdrop: src.backdrop,
  };
  if (src.falls) out.falls = src.falls.filter((f) => inPlan(f.lip, box) || inPlan(f.foot, box));
  if (src.pickups) out.pickups = src.pickups.filter((p) => inPlan(p.pos, box));
  if (src.sections) out.sections = src.sections.filter((s) => inPlan(s.pos, box));
  if (src.paths) out.paths = src.paths.filter((p) => p.points.some((q) => inPlan(q, box)));
  return out;
}

// --- exact storage ---------------------------------------------------------------------------------------------------

function bytesToB64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function b64ToBytes(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

interface FrozenTerrain {
  originX: number;
  originZ: number;
  cellSize: number;
  cols: number;
  rows: number;
  /** the stored window [c0, r0, c1, r1] (inclusive vertices); everything outside it repeats its nearest edge */
  win: [number, number, number, number];
  h64: string; // the window's heights, row-major, little-endian float64, base64
  p8?: string; // the window's paint as bytes, base64
}

interface Span {
  lo: number;
  hi: number;
  /** every line along this axis is equal: any two adjacent lines describe the array, so the span is free to move */
  free: boolean;
}

/** Along one axis of `a` (cols × rows, row-major): the smallest span of lines outside which the lines just repeat the span's nearest edge. */
function edgeSpan(a: ArrayLike<number>, cols: number, rows: number, axis: 'row' | 'col'): Span {
  const n = axis === 'row' ? rows : cols;
  const eq = (i: number, j: number): boolean => {
    if (axis === 'row') {
      for (let c = 0; c < cols; c++) if (!Object.is(a[i * cols + c], a[j * cols + c])) return false;
    } else {
      for (let r = 0; r < rows; r++) if (!Object.is(a[r * cols + i], a[r * cols + j])) return false;
    }
    return true;
  };
  let lo = 0;
  while (lo < n - 1 && eq(lo, lo + 1)) lo++;
  if (lo >= n - 1) return { lo: 0, hi: 1, free: true }; // constant along this axis
  let hi = n - 1;
  while (hi > lo + 1 && eq(hi, hi - 1)) hi--;
  return { lo, hi, free: false };
}
/** One span valid for both (a superset of a valid span is valid; a free span takes the other's). */
function joinSpans(x: Span, y: Span | null): Span {
  if (!y || y.free) return x;
  if (x.free) return y;
  return { lo: Math.min(x.lo, y.lo), hi: Math.max(x.hi, y.hi), free: false };
}

/** `level` as a JSON string that `thawLevel` restores exactly. Decor and renderer-only terrain data are not stored. */
export function freezeLevel(level: Level): string {
  const t = level.terrain;
  const rowSpan = joinSpans(edgeSpan(t.heights, t.cols, t.rows, 'row'), t.paint ? edgeSpan(t.paint, t.cols, t.rows, 'row') : null);
  const colSpan = joinSpans(edgeSpan(t.heights, t.cols, t.rows, 'col'), t.paint ? edgeSpan(t.paint, t.cols, t.rows, 'col') : null);
  const win: [number, number, number, number] = [colSpan.lo, rowSpan.lo, colSpan.hi, rowSpan.hi];
  const [c0, r0, c1, r1] = win;
  const wc = c1 - c0 + 1;
  const wr = r1 - r0 + 1;
  const f64 = new Float64Array(wc * wr);
  const p8 = t.paint ? new Uint8Array(wc * wr) : null;
  for (let r = 0; r < wr; r++)
    for (let c = 0; c < wc; c++) {
      f64[r * wc + c] = t.heights[(r0 + r) * t.cols + (c0 + c)];
      if (p8 && t.paint) p8[r * wc + c] = t.paint[(r0 + r) * t.cols + (c0 + c)];
    }
  const frozenTerrain: FrozenTerrain = { originX: t.originX, originZ: t.originZ, cellSize: t.cellSize, cols: t.cols, rows: t.rows, win, h64: bytesToB64(new Uint8Array(f64.buffer)) };
  if (p8) frozenTerrain.p8 = bytesToB64(p8);
  return JSON.stringify({ frozenLevel: 1, ...level, terrain: frozenTerrain, decor: [] });
}

/** A fresh Level from `freezeLevel`'s string. */
export function thawLevel(frozen: string): Level {
  const o = JSON.parse(frozen) as Record<string, unknown> & { terrain: FrozenTerrain };
  if (o.frozenLevel !== 1) throw new Error('thawLevel: not a frozen level (use freezeLevel / frozenLevelSource)');
  const ft = o.terrain;
  const [c0, r0, c1, r1] = ft.win;
  const wc = c1 - c0 + 1;
  const bytes = b64ToBytes(ft.h64);
  const f64 = new Float64Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 8);
  const p8 = ft.p8 ? b64ToBytes(ft.p8) : null;
  const n = ft.cols * ft.rows;
  const heights: number[] = new Array(n);
  const paint: number[] | undefined = p8 ? new Array(n) : undefined;
  for (let r = 0; r < ft.rows; r++) {
    const wrow = (r < r0 ? r0 : r > r1 ? r1 : r) - r0;
    for (let c = 0; c < ft.cols; c++) {
      const wcol = (c < c0 ? c0 : c > c1 ? c1 : c) - c0;
      heights[r * ft.cols + c] = f64[wrow * wc + wcol];
      if (paint && p8) paint[r * ft.cols + c] = p8[wrow * wc + wcol];
    }
  }
  const terrain: TerrainData = { originX: ft.originX, originZ: ft.originZ, cellSize: ft.cellSize, cols: ft.cols, rows: ft.rows, heights };
  if (paint) terrain.paint = paint;
  const { frozenLevel: _v, ...rest } = o;
  void _v;
  return { ...(rest as unknown as Level), terrain };
}

/**
 * TypeScript module text holding a frozen level: `export const <exportName> = '…';` — write it to a file in YOUR paths
 * (for example `src/mechanics/<module>/fixtures/<name>.ts`) from a one-off scratch script, commit it, and load it with
 * `thawLevel(<exportName>)`. `note` goes into the header (say what the piece is and what it was cut from).
 */
export function frozenLevelSource(level: Level, exportName: string, note = ''): string {
  const json = freezeLevel(level);
  return `// GENERATED test fixture (shared/testing/frozenLevel.ts). Do not edit by hand.${note ? `\n// ${note}` : ''}\n// ${level.solids.length} solids, ${level.zones.length} zones, terrain grid ${level.terrain.cols} × ${level.terrain.rows} @ ${level.terrain.cellSize} m (window stored)\nexport const ${exportName} = ${JSON.stringify(json)};\n`;
}
