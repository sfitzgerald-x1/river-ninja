import { describe, expect, it } from 'vitest';
import { Heightfield } from './terrain';

describe('Heightfield.normalInto', () => {
  it('matches normal() exactly and writes into (and returns) the given object', () => {
    const cols = 6;
    const rows = 5;
    const heights = Array.from({ length: cols * rows }, (_, i) => Math.sin(i * 0.7) * 2 + (i % cols) * 0.3);
    const t = new Heightfield({ originX: -5, originZ: -4, cellSize: 2, cols, rows, heights });
    const out = { x: 9, y: 9, z: 9 };
    for (const [x, z] of [[0, 0], [1.3, -2.2], [-3.9, 3.1], [4.4, 1.7]]) {
      const n = t.normal(x, z);
      const r = t.normalInto(x, z, out);
      expect(r).toBe(out);
      expect(out).toEqual(n);
      expect(Math.hypot(out.x, out.y, out.z)).toBeCloseTo(1, 12);
    }
  });
});
