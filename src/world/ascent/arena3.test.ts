// ARENA 3 (the journey coder's loan): THE WARD AND THE GATEHOUSE helpers (written here; the world coder lifts them into
// arenaKit.ts for every boss arena)
import { describe, expect, it } from 'vitest';
import { box3, type Box3 } from '../../core/math';
import { LevelBuilder } from '../builder';
import { TerrainComposer } from '../terrain';
import { entranceGatehouse, wardsOf } from './arena3';

const overlap = (a: Box3, b: Box3) => a.min.x < b.max.x - 1e-6 && b.min.x < a.max.x - 1e-6 && a.min.y < b.max.y - 1e-6 && b.min.y < a.max.y - 1e-6 && a.min.z < b.max.z - 1e-6 && b.min.z < a.max.z - 1e-6;
const inside = (bs: Box3[], x: number, y: number, z: number) => bs.some((b) => x >= b.min.x - 1e-6 && x <= b.max.x + 1e-6 && y >= b.min.y - 1e-6 && y <= b.max.y + 1e-6 && z >= b.min.z - 1e-6 && z <= b.max.z + 1e-6);
const flat = (y: number) => {
  const tc = new TerrainComposer(-10, -10, 1, 61, 61);
  tc.forEachIn({ x0: -10, z0: -10, x1: 50, z1: 50 }, (i) => {
    tc.heights[i] = y;
  });
  return new LevelBuilder('wards', tc.toData());
};

describe('wardsOf: the boss ward (Fort.wards)', () => {
  const bounds = box3(0, 9, 0, 32, 22, 32.4);
  const floor = 10;
  const gate = box3(9, floor, 0, 13, floor + 4, 0.6);
  const W = wardsOf(bounds, floor, [gate]);

  it('slabs 0.4 m thick just outside the bounds, from the floor − 3 to the floor + 14', () => {
    for (const s of W) {
      expect(Math.min(s.max.x - s.min.x, s.max.z - s.min.z)).toBeCloseTo(0.4, 6);
      expect(s.min.y).toBeCloseTo(floor - 3, 6);
      expect(s.max.y).toBeCloseTo(floor + 14, 6);
      // outside: no slab cuts into the bounds' footprint
      expect(overlap({ min: { ...s.min, y: 0 }, max: { ...s.max, y: 100 } }, { min: { ...bounds.min, y: 0 }, max: { ...bounds.max, y: 100 } })).toBe(false);
    }
  });

  it('butt-jointed: no two slabs overlap', () => {
    for (let i = 0; i < W.length; i++) for (let j = i + 1; j < W.length; j++) expect(overlap(W[i], W[j]), `${i} × ${j}`).toBe(false);
  });

  it('closes the whole ring (corners included) except over the gate, which the gatehouse closes', () => {
    const y = floor + 1;
    const ring: [number, number][] = [];
    for (let t = -0.2; t <= 32.2; t += 0.25) ring.push([t, -0.2], [t, 32.6]);
    for (let t = -0.2; t <= 32.6; t += 0.25) ring.push([-0.2, t], [32.2, t]);
    const open = ring.filter(([x, z]) => !inside(W, x, y, z));
    expect(open.every(([x, z]) => z < 0 && x >= gate.min.x - 1e-6 && x <= gate.max.x + 1e-6), JSON.stringify(open.slice(0, 5))).toBe(true);
    expect(open.length).toBeGreaterThan(0);
  });

  it('floorAt: a slab over a channel bed below the floor − 3 goes down to 0.5 m under the bed; the others keep floor − 3', () => {
    const bed = (x: number, z: number) => (x > 32 && z > 10 && z < 14 ? floor - 5 : floor);
    const C = wardsOf(bounds, floor, [gate], bed);
    const east = C.filter((s) => s.min.x >= 32 - 1e-6);
    expect(east.length).toBeGreaterThan(0);
    for (const s of east) expect(s.min.y).toBeCloseTo(floor - 5.5, 6);
    for (const s of C.filter((q) => q.min.x < 32 - 1e-6)) expect(s.min.y).toBeCloseTo(floor - 3, 6);
    for (let i = 0; i < C.length; i++) for (let j = i + 1; j < C.length; j++) expect(overlap(C[i], C[j])).toBe(false);
  });

  it('with no openings it is four slabs; an opening on another side splits only that side', () => {
    expect(wardsOf(bounds, floor)).toHaveLength(4);
    const east = box3(32, floor, 14, 32.6, floor + 4, 18);
    const E = wardsOf(bounds, floor, [east]);
    expect(E).toHaveLength(5);
    expect(inside(E, 32.2, floor + 1, 16)).toBe(false);
    expect(inside(E, 32.2, floor + 1, 13)).toBe(true);
  });
});

describe('entranceGatehouse', () => {
  it('posts either side and a lintel from the door to the top: the shut door has no standable top under `top`', () => {
    const b = flat(10);
    const gate = box3(9, 10, 0, 13, 14, 0.6);
    const [a, c, lintel] = entranceGatehouse(b, gate, 10, 22, 103);
    expect(a.box.max.x).toBeCloseTo(9, 6);
    expect(c.box.min.x).toBeCloseTo(13, 6);
    expect(lintel.box.min.y).toBeCloseTo(14, 6);
    for (const s of [a, c, lintel]) expect(s.box.max.y).toBeCloseTo(22, 6);
    // through the wall and the ward's plane: 0.4 m beyond the door on both faces
    for (const s of [a, c, lintel]) {
      expect(s.box.min.z).toBeCloseTo(-0.4, 6);
      expect(s.box.max.z).toBeCloseTo(1.0, 6);
    }
    // the lintel spans the door exactly (no gap a body fits through between the door's top and the lintel)
    expect(lintel.box.min.x).toBeCloseTo(9, 6);
    expect(lintel.box.max.x).toBeCloseTo(13, 6);
    // with the wards: the gate's span is closed by the gatehouse, the posts meet the ward's split
    const W = wardsOf(box3(0, 9, 0, 32, 22, 32.4), 10, [gate]);
    const south = W.filter((s) => s.max.z <= 0 + 1e-6);
    expect(south.map((s) => [s.min.x, s.max.x])).toEqual([
      [0, 9],
      [13, 32],
    ]);
  });
});
