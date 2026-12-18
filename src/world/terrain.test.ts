import { describe, expect, it, vi } from 'vitest';
import { Heightfield } from '../core/terrain';
import { LevelBuilder } from './builder';
import { fbm, valueNoise } from './noise';
import { rectXZ, TerrainComposer } from './terrain';

// these suites build the valley and step real physics: a loaded machine must not trip vitest's 5 s default
vi.setConfig({ testTimeout: 60_000 });

describe('TerrainComposer', () => {
  it('pads flatten exactly inside and blend per side (0 = hard edge)', () => {
    const tc = new TerrainComposer(0, 0, 2, 51, 51);
    tc.fill(() => 10);
    tc.pad(rectXZ(40, 40, 60, 60), 0, { nx: 10, px: 0 });
    expect(tc.sample(50, 50)).toBe(0);
    expect(tc.sample(34, 50)).toBeGreaterThan(0); // blended on the −X side
    expect(tc.sample(34, 50)).toBeLessThan(10);
    expect(tc.sample(62, 50)).toBe(10); // hard +X edge
    expect(tc.sample(50, 64)).toBe(10); // pz = 0 by default in the object form
  });

  it('carves a river bed below the surface and only lowers terrain', () => {
    const tc = new TerrainComposer(0, 0, 2, 51, 51);
    tc.fill(() => 2);
    const river = { points: [{ x: 50, y: 0 }, { x: 50, y: 100 }], widths: [10, 10], surfaceY: [1, 1], flow: 1 };
    tc.carveRiver(river, { depths: [1, 1] });
    expect(tc.sample(50, 50)).toBeLessThan(1 - 0.9);
    expect(tc.sample(56, 50)).toBeGreaterThan(1);
    expect(tc.sample(90, 50)).toBe(2);
    for (const h of tc.heights) expect(h).toBeLessThanOrEqual(2);
  });

  it('S8: carving a second, disjoint river leaves the first one intact', () => {
    const one = new TerrainComposer(0, 0, 2, 51, 51);
    one.fill(() => 2);
    const a = { points: [{ x: 20, y: 0 }, { x: 20, y: 100 }], widths: [8, 8], surfaceY: [1, 1], flow: 1 };
    const b = { points: [{ x: 80, y: 0 }, { x: 80, y: 100 }], widths: [8, 8], surfaceY: [1.5, 1.5], flow: 1 };
    one.carveRiver(a, { depths: [1, 1] });
    const afterA = one.heights.slice();
    one.carveRiver(b, { depths: [1, 1] });
    for (let r = 0; r < one.rows; r++)
      for (let c = 0; c < 26; c++) expect(one.heights[r * one.cols + c]).toBe(afterA[r * one.cols + c]);
    const only = new TerrainComposer(0, 0, 2, 51, 51);
    only.fill(() => 2);
    only.carveRiver(b, { depths: [1, 1] });
    for (let r = 0; r < one.rows; r++) for (let c = 26; c < one.cols; c++) expect(one.heights[r * one.cols + c]).toBe(only.heights[r * one.cols + c]);
    expect(one.riverDist[25 * 51 + 10]).toBeCloseTo(0);
    expect(one.riverDist[25 * 51 + 40]).toBeCloseTo(0);
  });

  it('emits contract TerrainData readable by core Heightfield', () => {
    const tc = new TerrainComposer(-10, -10, 2, 11, 11);
    tc.fill((x, z) => x * 0.1 + z * 0.2);
    const d = tc.toData();
    expect(d.heights.length).toBe(121);
    expect(d.paint!.length).toBe(121);
    expect(new Heightfield(d).height(2, 4)).toBeCloseTo(1, 3);
  });

  it('noise is deterministic and bounded', () => {
    expect(valueNoise(3.3, 7.1, 5)).toBe(valueNoise(3.3, 7.1, 5));
    for (let i = 0; i < 200; i++) {
      const n = fbm(i * 3.7, i * -1.3, 9, 20);
      expect(Math.abs(n)).toBeLessThanOrEqual(1);
    }
  });
});

describe('LevelBuilder', () => {
  it('places feet on the highest surface under a footprint and allocates ids', () => {
    const tc = new TerrainComposer(-20, -20, 2, 21, 21);
    tc.fill(() => 1);
    const b = new LevelBuilder('t', tc.toData());
    const s = b.grounded(rectXZ(-1, -1, 1, 1), 3, 'rock', { tag: 'rock' });
    expect(s.box.min.y).toBeCloseTo(0.4);
    expect(b.feet(0, 0).y).toBeCloseTo(3.02);
    expect(b.feet(5, 5).y).toBeCloseTo(1.02);
    const [a, c] = b.squad(4, [
      { x: 5, z: 5, yaw: 0 },
      { x: 6, z: 5, yaw: 0, patrol: [[6, 5], [6, 9]] },
    ]);
    expect([a.id, c.id]).toEqual([100, 101]);
    expect(c.patrol![1].y).toBeCloseTo(1.02);
    expect(b.clearOf(s.box, 0.5)).toBe(false);
  });
});
