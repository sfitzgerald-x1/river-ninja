// The search for surfaces in the same plane (coplanar.ts), on small quads whose answer is known by hand.
import { describe, expect, it } from 'vitest';
import { coplanar, type Overlap, type Soup } from './coplanar';

type V3 = [number, number, number];
interface Quad {
  corners: V3[];
  twoSided: boolean;
}

/** The parallelogram at `o` with edges `u` and `v`; its front is the side u × v points to. */
function quad(o: V3, u: V3, v: V3, twoSided = false): Quad {
  const at = (s: number, t: number): V3 => [o[0] + s * u[0] + t * v[0], o[1] + s * u[1] + t * v[1], o[2] + s * u[2] + t * v[2]];
  return { corners: [at(0, 0), at(1, 0), at(1, 1), at(0, 0), at(1, 1), at(0, 1)], twoSided };
}
const up = (x: number, y: number, z: number, size: number, twoSided = false) => quad([x, y, z], [0, 0, size], [size, 0, 0], twoSided);
const down = (x: number, y: number, z: number, size: number, twoSided = false) => quad([x, y, z], [size, 0, 0], [0, 0, size], twoSided);

const soupOf = (quads: Quad[]): Soup => ({
  xyz: new Float32Array(quads.flatMap((q) => q.corners.flat())),
  both: Uint8Array.from(quads.flatMap((q) => [Number(q.twoSided), Number(q.twoSided)])),
});
const search = (...quads: Quad[]): Overlap[] => coplanar(soupOf(quads));

/** Area of a flat polygon in space: the triangles from its first corner, added as vectors. */
function areaOf(corners: number[][]): number {
  const total = [0, 0, 0];
  const [o] = corners;
  for (let i = 1; i + 1 < corners.length; i++) {
    const p = corners[i].map((value, axis) => value - o[axis]);
    const q = corners[i + 1].map((value, axis) => value - o[axis]);
    for (let axis = 0; axis < 3; axis++) total[axis] += p[(axis + 1) % 3] * q[(axis + 2) % 3] - p[(axis + 2) % 3] * q[(axis + 1) % 3];
  }
  return Math.hypot(...total) / 2;
}
const sum = (pairs: Overlap[], key: 'area' | 'tight') => pairs.reduce((total, pair) => total + pair[key], 0);

describe('coplanar', () => {
  it('finds an exact overlap', () => {
    const pairs = search(up(0, 5, 0, 4), up(1, 5, 1, 2));
    expect(sum(pairs, 'area')).toBeCloseTo(4, 3);
    expect(sum(pairs, 'tight')).toBeCloseTo(4, 3);
    for (const pair of pairs) expect(pair.y).toBeCloseTo(5, 5);
  });

  it('finds surfaces 14 mm apart, but not as tight, and not 20 mm apart', () => {
    const near = search(up(0, 5, 0, 4), up(1, 5.014, 1, 2));
    expect(sum(near, 'area')).toBeCloseTo(4, 3);
    expect(sum(near, 'tight')).toBe(0);
    expect(search(up(0, 5, 0, 4), up(1, 5.02, 1, 2))).toEqual([]);
  });

  it('ignores one-sided surfaces that face opposite ways, and finds them when one is two-sided', () => {
    expect(search(up(0, 5, 0, 4), down(1, 5, 1, 2))).toEqual([]);
    expect(sum(search(up(0, 5, 0, 4), down(1, 5, 1, 2, true)), 'area')).toBeCloseTo(4, 3);
    expect(sum(search(up(0, 5, 0, 4, true), down(1, 5, 1, 2)), 'area')).toBeCloseTo(4, 3);
  });

  it('ignores neighbours that share an edge', () => {
    expect(search(up(0, 5, 0, 4), up(4, 5, 0, 4))).toEqual([]);
  });

  it('measures a partial overlap', () => {
    const pairs = search(up(0, 5, 0, 4), up(3, 5, 2.5, 4));
    expect(sum(pairs, 'area')).toBeCloseTo(1.5, 3);
    expect(sum(pairs, 'tight')).toBeCloseTo(1.5, 3);
  });

  it('counts only the band under 15 mm where two planes cross at a shallow angle', () => {
    const slope = (rise: number) => quad([0, 5 - 2 * rise, 0], [0, 0, 4], [4, 4 * rise, 0]);
    // rising 3 cm per metre: within 15 mm for 0.5 m on each side of the crossing, 4 m long; within 1 mm for 1/30 m
    const pairs = search(up(0, 5, 0, 4), slope(0.03));
    expect(sum(pairs, 'area')).toBeCloseTo(4, 3);
    expect(sum(pairs, 'tight')).toBeCloseTo(4 / 15, 3);
    expect(search(up(0, 5, 0, 4), slope(Math.tan((6 * Math.PI) / 180)))).toEqual([]); // steeper than 5 degrees
  });

  it('reports the side the one-sided surface is seen from', () => {
    const stone = up(0, 5, 0, 4);
    const boards = down(1, 5.005, 1, 2, true); // wound downwards, drawn from both sides
    for (const pairs of [search(stone, boards), search(boards, stone)]) {
      expect(sum(pairs, 'area')).toBeCloseTo(4, 3);
      for (const pair of pairs) expect(pair.ny).toBeCloseTo(1, 5);
    }
    const ceiling = search(up(1, 5, 1, 2, true), down(0, 5, 0, 4));
    expect(ceiling.length).toBeGreaterThan(0);
    for (const pair of ceiling) expect(pair.ny).toBeCloseTo(-1, 5);
  });

  it('sees two two-sided surfaces from above', () => {
    const pairs = search(down(0, 5, 0, 4, true), down(1, 5, 1, 2, true));
    expect(sum(pairs, 'area')).toBeCloseTo(4, 3);
    for (const pair of pairs) expect(pair.ny).toBeCloseTo(1, 5);
  });

  it('finds vertical walls facing along x and along z', () => {
    const facingX = (x: number, from: number, size: number) => quad([x, from, from], [0, size, 0], [0, 0, size]);
    const facingZ = (z: number, from: number, size: number) => quad([from, from, z], [size, 0, 0], [0, size, 0]);
    const alongX = search(facingX(-3, 0, 4), facingX(-3.01, 1, 2));
    expect(sum(alongX, 'area')).toBeCloseTo(4, 3);
    for (const pair of alongX) expect(pair.nx).toBeCloseTo(1, 5);
    const alongZ = search(facingZ(7, 0, 4), facingZ(7.01, 1, 2));
    expect(sum(alongZ, 'area')).toBeCloseTo(4, 3);
    for (const pair of alongZ) expect(pair.nz).toBeCloseTo(1, 5);
    expect(search(facingX(-3, 0, 4), facingX(-3.02, 1, 2))).toEqual([]);
  });

  it('finds a small surface in the middle of a large triangle, far from its corners', () => {
    const pairs = search(up(-50, 5, -50, 100), up(13, 5, -21, 0.5));
    expect(sum(pairs, 'area')).toBeCloseTo(0.25, 4);
    for (const pair of pairs) {
      expect(pair.x).toBeGreaterThan(13);
      expect(pair.x).toBeLessThan(13.5);
      expect(pair.z).toBeGreaterThan(-21);
      expect(pair.z).toBeLessThan(-20.5);
    }
  });

  it('gives the outline of overlaps from the asked size on', () => {
    // a slope that rises 1 in 4, and two smaller patches 1 cm above it: 2.06 and 0.13 m² per half
    const patch = (at: number, size: number) => quad([at, 5.01 + at / 4, at], [0, 0, size], [size, size / 4, 0]);
    const quads = [quad([0, 5, 0], [0, 0, 4], [4, 1, 0]), patch(1, 2), patch(3.2, 0.5)];
    const plain = search(...quads);
    expect(plain).toHaveLength(4);
    for (const pair of plain) expect(pair.outline).toBeUndefined();

    const size = Math.min(...plain.map(({ area }) => area).filter((area) => area > 1)); // exactly one of the areas
    const pairs = coplanar(soupOf(quads), undefined, undefined, size);
    expect(pairs.map(({ outline, ...pair }) => pair)).toEqual(plain);
    expect(pairs.filter(({ outline }) => outline)).toHaveLength(2);
    for (const { area, outline } of pairs) {
      expect(outline !== undefined).toBe(area >= size);
      if (!outline) continue;
      const corners = Array.from({ length: outline.length / 3 }, (_, i) => outline.slice(i * 3, i * 3 + 3));
      expect(corners.length).toBeGreaterThanOrEqual(3);
      for (const [x, y] of corners) expect(y).toBeCloseTo(5.01 + x / 4, 5); // (measured on the smaller one: the patch)
      expect(areaOf(corners)).toBeCloseTo(area, 6);
    }
  });

  it('reports a pair once though it spans many cells', () => {
    const pairs = search(up(0, 5, 0, 10), up(0, 5, 0, 10));
    // both quads are split along the same diagonal: each half lies on its twin and only touches the other half
    expect(pairs.map(({ a, b }) => `${a}-${b}`).sort()).toEqual(['0-2', '1-3']);
    expect(sum(pairs, 'area')).toBeCloseTo(100, 2);
  });
});
