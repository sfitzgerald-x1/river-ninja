import * as T from 'three';
import { describe, expect, it } from 'vitest';
import type { Level, TerrainData } from '../core/contract';
import { farGround } from '../render/world/ground';
import { applyFarVariant, clipFromZ, farVariant, halve, standInBounds } from './farField';

const grid = (originX: number, originZ: number, cols: number, rows: number, cellSize: number): TerrainData => ({
  originX, originZ, cols, rows, cellSize,
  heights: Array.from({ length: cols * rows }, (_, i) => i),
  paint: Array.from({ length: cols * rows }, (_, i) => i % 3),
});
const main = grid(-150, -460, 151, 676, 2); // z -460 … 890
const north = grid(-238, 890, 120, 41, 4);
const west = grid(-238, 60, 45, 416, 2);
const east = grid(150, 60, 45, 416, 2);

describe('far-field variants', () => {
  it('A all, C the north field only, none nothing', () => {
    expect(farVariant([north, west, east], main, 'A')).toHaveLength(3);
    expect(farVariant([north, west, east], main, 'C')).toEqual([north]);
    expect(farVariant([north, west, east], main, 'none')).toEqual([]);
  });
  it('B: the sides start at the first row at or past z 400, heights and paint sliced with it', () => {
    const [n, w] = farVariant([north, west, east], main, 'B');
    expect(n).toBe(north);
    expect(w.originZ).toBe(400);
    expect(w.rows).toBe(416 - 170);
    expect(w.heights).toHaveLength(45 * w.rows);
    expect(w.heights[0]).toBe(170 * 45);
    expect(w.paint![0]).toBe((170 * 45) % 3);
    expect(clipFromZ(west, 2000)).toBeNull();
    expect(farVariant([north, west, east], main, 'E')[1].originZ).toBe(250);
  });
  it('D: sides at twice the spacing, every other vertex from the first', () => {
    const h = halve(east);
    expect([h.cols, h.rows, h.cellSize]).toEqual([23, 208, 4]);
    expect(h.heights[1]).toBe(2);
    expect(h.heights[23]).toBe(2 * 45);
    const [, w] = farVariant([north, west, east], main, 'D');
    expect(w.cellSize).toBe(4);
  });
});

describe('the variant reaches the SHIPPED far renderer in place of the stock fields (no second layer)', () => {
  const level = () => ({
    terrain: main,
    farTerrain: [north, west, east],
    backdrop: { sunDir: { x: 0.3, y: 0.5, z: -0.8 }, accent: '#a33' } as unknown as Level['backdrop'],
  });
  const zRange = (m: T.Mesh) => {
    m.geometry.computeBoundingBox();
    const b = m.geometry.boundingBox!;
    return [b.min.x, b.max.x, b.min.z, b.max.z];
  };
  it('C: only the north ridge is drawn — neither stock side ridge is left in', () => {
    const l = level();
    applyFarVariant(l, 'C');
    const meshes = farGround(l, new T.Texture());
    expect(meshes).toHaveLength(1);
    const [x0, x1, z0] = zRange(meshes[0]);
    expect(z0).toBeGreaterThanOrEqual(890); // the north field, z 890 …
    expect([x0, x1]).toEqual([-238, -238 + 119 * 4]);
    expect(meshes.every((m) => zRange(m)[2] >= 890)).toBe(true); // no field from z 60 (the sides)
  });
  it('stock leaves all three; none draws nothing; B and E start the sides at 400 / 250', () => {
    const s = level();
    const authored = s.farTerrain;
    applyFarVariant(s, 'stock');
    expect(s.farTerrain).toBe(authored); // stock: the very same array, untouched
    expect(farGround(s, new T.Texture())).toHaveLength(3);
    const n = level();
    applyFarVariant(n, 'none');
    expect(farGround(n, new T.Texture())).toHaveLength(0);
    for (const [v, z] of [['B', 400], ['E', 250]] as const) {
      const l = level();
      applyFarVariant(l, v);
      const sides = farGround(l, new T.Texture()).map(zRange).filter((r) => r[2] < 890);
      expect(sides.map((r) => r[2]), v).toEqual([z, z]);
    }
  });
});

describe('stand points stay inside the playable bounds', () => {
  const bounds = { min: { x: -150, y: -40, z: -460 }, max: { x: 150, y: 160, z: 890 } };
  it('inside: accepted; outside, huge or non-finite: refused (never reaches physics)', () => {
    expect(standInBounds({ x: 55, z: 767 }, bounds)).toBe(true);
    expect(standInBounds({ x: 55, z: 767, y: 78 }, bounds)).toBe(true);
    for (const s of [{ x: 151, z: 0 }, { x: 0, z: 891 }, { x: 1e300, z: 0 }, { x: 0, z: -1e12 }, { x: NaN, z: 0 }, { x: 0, z: 0, y: Infinity }])
      expect(standInBounds(s, bounds), JSON.stringify(s)).toBe(false);
  });
});
