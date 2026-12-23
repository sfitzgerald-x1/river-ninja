import { describe, expect, it } from 'vitest';
import { evenly, smoothWay, turnRadius } from './smoothWay';

const tightest = (p: [number, number][]) => {
  const q = evenly(p, 1);
  let r = Infinity;
  for (let i = 2; i < q.length - 2; i++) r = Math.min(r, turnRadius(q[i - 2], q[i], q[i + 2]));
  return r;
};

describe('smoothWay: a drawn polyline as one flowing curve', () => {
  // (the corner the user pictured: the trail doubles back where two pieces met)
  const HAIRPIN: [number, number][] = [[-8, 577], [-12.89, 576.24], [-17, 579], [-22.08, 577.44], [-25, 573], [-25.21, 578.07], [-22, 582], [-26, 590], [-21, 596]];

  it('the pictured corner: drawn, it turns on a point; smoothed, nowhere tighter than asked, both ends kept', () => {
    expect(tightest(HAIRPIN)).toBeLessThan(1.5);
    for (const radius of [4.5, 5.5]) {
      const p = smoothWay(HAIRPIN, { radius });
      expect(tightest(p)).toBeGreaterThan(radius - 0.5);
      expect(p[0]).toEqual(HAIRPIN[0]);
      expect(p[p.length - 1]).toEqual(HAIRPIN[HAIRPIN.length - 1]);
    }
  });

  it('a straight stays straight, and an even spacing comes back', () => {
    const p = smoothWay([[0, 0], [20, 0], [40, 0]]);
    expect(Math.max(...p.map((q) => Math.abs(q[1])))).toBeLessThan(1e-9);
    for (let i = 1; i < p.length; i++) expect(Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1])).toBeCloseTo(1, 1);
  });

  it('a pinned stretch does not move (a bridge)', () => {
    const p = smoothWay([[0, 0], [10, 6], [14, 6], [34, 6], [38, 6], [48, 0]], { pin: (x, z) => Math.abs(z - 6) < 1e-6 && x > 14 && x < 34 });
    for (const q of p) if (q[0] > 15 && q[0] < 33) expect(q[1]).toBeCloseTo(6, 6);
  });
});
