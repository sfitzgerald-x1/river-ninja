// The cane-sight helper's own pins (caneSight.testkit.ts): a stem across the line blocks it, one beside it does not, a
// line above its top passes, a stem at an end point is that point's own, and the facing cone is ±60°.
import { describe, expect, it } from 'vitest';
import { caneBlocks, caneGrid, inFacingCone, markLine, markSight, stemRadius } from './caneSight.testkit';

describe('cane sight (test helper)', () => {
  // one cane at (0, 0, 5), r = 0.5: base radius 0.0845 m, height 6.6 + 5.8·fract(8.65) = 10.37 m
  const g = caneGrid(new Float32Array([0, 0, 5, 0.5]));
  it('the stem model', () => {
    expect(stemRadius(0.5, 0)).toBeCloseTo(0.0845, 6);
    expect(stemRadius(0.5, 10.37)).toBeCloseTo(0.0845 * 0.58, 3);
    expect(stemRadius(0.5, 11)).toBeNull();
    expect(stemRadius(0.5, -0.1)).toBeNull();
  });
  it('blocks a line through it; not one 0.1 m beside it; not one above its top; not at an end point', () => {
    expect(caneBlocks(g, { x: 0, y: 1.6, z: 0 }, { x: 0, y: 0.05, z: 10 })).toBe(true);
    expect(caneBlocks(g, { x: 0.1, y: 1.6, z: 0 }, { x: 0.1, y: 0.05, z: 10 })).toBe(false);
    expect(caneBlocks(g, { x: 0, y: 11, z: 0 }, { x: 0, y: 11, z: 10 })).toBe(false);
    expect(caneBlocks(g, { x: 0, y: 1.6, z: 0 }, { x: 0, y: 0.05, z: 5 })).toBe(false);
  });
  it('the ±60° facing cone, and the mark count: one seen sample is enough', () => {
    expect(inFacingCone({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 5 }, 0)).toBe(true);
    expect(inFacingCone({ x: 0, y: 0, z: 0 }, { x: 5, y: 0, z: 3.1 }, 0)).toBe(true); // (58° off his facing)
    expect(inFacingCone({ x: 0, y: 0, z: 0 }, { x: 5, y: 0, z: 2.6 }, 0)).toBe(false); // (62.5°)
    const line = markLine({ x: 0, y: 0, z: 10 }, { x: 2, z: 10 }, () => 0);
    expect(line.length).toBe(5);
    const s = markSight(g, () => true, { x: 0, y: 1.6, z: 0 }, 0, line, { x: 0, y: 1, z: 10 });
    expect(s.ground).toBe(true); // (the samples at x 0.5 … 2 pass beside the stem)
    expect(s.chest).toBe(false); // (the chest straight behind it does not)
  });
});
