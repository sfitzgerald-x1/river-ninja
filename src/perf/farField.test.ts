import { describe, expect, it } from 'vitest';
import type { TerrainData } from '../core/contract';
import { clipFromZ, farVariant, halve } from './farField';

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
