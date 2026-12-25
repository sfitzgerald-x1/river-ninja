// Heightfield sampling. Owned by the captain.
import type { TerrainData } from './contract';
import { clamp, type Vec3 } from './math';

export class Heightfield {
  readonly data: TerrainData;
  readonly maxX: number;
  readonly maxZ: number;
  constructor(data: TerrainData) {
    if (data.heights.length !== data.cols * data.rows) throw new Error(`terrain: heights.length ${data.heights.length} != cols*rows ${data.cols * data.rows}`);
    this.data = data;
    this.maxX = data.originX + (data.cols - 1) * data.cellSize;
    this.maxZ = data.originZ + (data.rows - 1) * data.cellSize;
  }

  /** Raw vertex height (clamped to the grid). */
  vertex(col: number, row: number): number {
    const d = this.data;
    col = clamp(col, 0, d.cols - 1);
    row = clamp(row, 0, d.rows - 1);
    return d.heights[row * d.cols + col];
  }

  /** Bilinear height at world x/z (clamped to the grid edges). */
  height(x: number, z: number): number {
    const d = this.data;
    const fx = clamp((x - d.originX) / d.cellSize, 0, d.cols - 1.000001);
    const fz = clamp((z - d.originZ) / d.cellSize, 0, d.rows - 1.000001);
    const c = Math.floor(fx);
    const r = Math.floor(fz);
    const tx = fx - c;
    const tz = fz - r;
    const lower = r * d.cols + c;
    const upper = (r + 1) * d.cols + c;
    const h00 = d.heights[lower];
    const h10 = d.heights[lower + 1];
    const h01 = d.heights[upper];
    const h11 = d.heights[upper + 1];
    return (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz;
  }

  /** Unit surface normal at x/z (central differences). */
  normal(x: number, z: number): Vec3 {
    return this.normalInto(x, z, { x: 0, y: 1, z: 0 });
  }

  /** Allocation-free `normal`: writes the unit normal at x/z into `out` and returns it. */
  normalInto(x: number, z: number, out: Vec3): Vec3 {
    const e = this.data.cellSize * 0.5;
    const dx = this.height(x + e, z) - this.height(x - e, z);
    const dz = this.height(x, z + e) - this.height(x, z - e);
    const nx = -dx / (2 * e);
    const nz = -dz / (2 * e);
    const l = Math.hypot(nx, 1, nz);
    out.x = nx / l;
    out.y = 1 / l;
    out.z = nz / l;
    return out;
  }

  private readonly slopeNormal = { x: 0, y: 0, z: 0 };

  /** Slope angle in degrees at x/z. */
  slopeDeg(x: number, z: number): number {
    return (Math.acos(clamp(this.normalInto(x, z, this.slopeNormal).y, -1, 1)) * 180) / Math.PI;
  }

  inside(x: number, z: number): boolean {
    return x >= this.data.originX && x <= this.maxX && z >= this.data.originZ && z <= this.maxZ;
  }
}

/** Build TerrainData from a height function (world builders, tests). */
export function terrainFromFn(originX: number, originZ: number, cellSize: number, cols: number, rows: number, fn: (x: number, z: number) => number): TerrainData {
  const heights = new Array<number>(cols * rows);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) heights[r * cols + c] = fn(originX + c * cellSize, originZ + r * cellSize);
  return { originX, originZ, cellSize, cols, rows, heights };
}
