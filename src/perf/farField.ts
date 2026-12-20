// Draw-only far ground (`Level.farTerrain`) in the perf harness, for costing it before a renderer draws it: the variants
// the lead rules between, and what the added meshes cost in GPU buffers. `&far=A|B|C|D` on the perf page (none: not
// drawn, today's game). The fields are drawn the way the contract says the ground renderer will ("draws it like
// `terrain`"): one mesh per field through the ground's own builder and material (see the perf page).
//   A: as built.  B: the north field, and the side fields only from z >= 400.  C: the north field only.
//   D: A with the side fields resampled to 4 m (every other row and column; draw-cost only — the seam is approximate).
//   E: the north field, and the side fields only from z >= 250 (the terrain coder's middle extent).
import type { TerrainData } from '../core/contract';

export type FarVariant = 'none' | 'A' | 'B' | 'C' | 'D' | 'E';
export const FAR_VARIANTS: readonly FarVariant[] = ['none', 'A', 'B', 'C', 'D', 'E'];
/** B's southern limit of the side fields (m). */
export const FAR_B_Z0 = 400;
/** E's southern limit of the side fields (m). */
export const FAR_E_Z0 = 250;

/** The north field: the one lying wholly north of the main grid (its z origin at or past the grid's far edge). */
const isNorth = (f: TerrainData, main: TerrainData) => f.originZ >= main.originZ + (main.rows - 1) * main.cellSize - 1e-6;

/** Rows from the first one at or beyond z0 (null when none are). */
export function clipFromZ(f: TerrainData, z0: number): TerrainData | null {
  const r0 = Math.max(0, Math.ceil((z0 - f.originZ) / f.cellSize - 1e-9));
  if (r0 >= f.rows) return null;
  const take = <T>(a: T[] | undefined) => a?.slice(r0 * f.cols);
  return { ...f, originZ: f.originZ + r0 * f.cellSize, rows: f.rows - r0, heights: take(f.heights)!, paint: take(f.paint), scarps: undefined } as TerrainData;
}

/** Every other row and column (cell size doubled), keeping the first row and column (the seam side). */
export function halve(f: TerrainData): TerrainData {
  const cols = Math.floor((f.cols - 1) / 2) + 1;
  const rows = Math.floor((f.rows - 1) / 2) + 1;
  const pick = <T>(a: T[] | undefined) => {
    if (!a) return undefined;
    const out = new Array<T>(cols * rows);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out[r * cols + c] = a[2 * r * f.cols + 2 * c];
    return out;
  };
  // the east field's seam is its first column, the west field's its LAST: keep the column on the seam side
  return { ...f, cols, rows, cellSize: f.cellSize * 2, heights: pick(f.heights)!, paint: pick(f.paint), scarps: undefined } as TerrainData;
}

export function farVariant(fields: readonly TerrainData[] | undefined, main: TerrainData, v: FarVariant): TerrainData[] {
  if (!fields?.length || v === 'none') return [];
  const north = fields.filter((f) => isNorth(f, main));
  const sides = fields.filter((f) => !isNorth(f, main));
  if (v === 'A') return [...fields];
  if (v === 'C') return north;
  if (v === 'B' || v === 'E') return [...north, ...sides.map((f) => clipFromZ(f, v === 'B' ? FAR_B_Z0 : FAR_E_Z0)).filter((f): f is TerrainData => !!f)];
  return [...north, ...sides.map(halve)]; // D
}

/** GPU bytes of a geometry's buffers (every attribute + the index), as uploaded. */
export function geometryBytes(g: { attributes: Record<string, { array: ArrayLike<number> & { byteLength?: number } }>; index: { array: { byteLength: number } } | null }): number {
  let b = 0;
  for (const a of Object.values(g.attributes)) b += a.array.byteLength ?? 0;
  return b + (g.index?.array.byteLength ?? 0);
}
