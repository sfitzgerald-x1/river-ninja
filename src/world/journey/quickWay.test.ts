// THE QUICKEST-WAY SEARCH, CALIBRATED (Sol's review of #513: it looked at cell centres, and a clear strip of 22 cm slipped between two).
// The promise the mazes rely on: a clear strip 0.5 m wide or wider through thick growth is found wherever it lies and at any angle.
import { describe, expect, it } from 'vitest';
import { box3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { flatLevel } from '../../mechanics/enemies/testkit';
import type { Solid } from '../../core/contract';
import { quickMap, quickWay, wayText, type XZ } from './quickWay.testkit';

const AREA = { x0: -20, z0: -20, x1: 20, z1: 20 };
const LONG = 30;
/** thick growth everywhere but a strip `wide` m across, through (ox, oz) at `deg` from +z: its edges are sharp, the hardest case */
function strip(wide: number, deg: number, ox: number, oz: number) {
  const a = (deg * Math.PI) / 180;
  const dir: XZ = [Math.sin(a), Math.cos(a)];
  const at = (s: number): XZ => [ox + dir[0] * s, oz + dir[1] * s];
  const depth = (x: number, z: number) => (Math.abs((x - ox) * dir[1] - (z - oz) * dir[0]) < wide / 2 ? 0 : 4);
  return { from: at(-LONG / 2), to: at(LONG / 2), depth };
}
const clear = LONG / 12.5;
const grown = LONG / 4.7;

describe('the quickest-way search finds a clear strip 0.5 m wide', () => {
  const sim = new Sim(flatLevel());
  it('with no strip it wades: the growth costs what it should', () => {
    const w = quickWay(quickMap(sim, AREA, { depth: () => 4 }), [0, -15], [0, 15])!;
    expect(w.secs).toBeGreaterThan(grown * 0.88);
    expect(w.secs).toBeLessThan(grown * 1.05);
  });
  // (off the grid on purpose: 0.07 and 0.18 m are no multiple of a cell or half of one)
  for (const [name, deg] of [['straight along z', 0], ['straight along x', 90], ['at 30 degrees', 30], ['at 60 degrees', 60]] as const)
    it(`${name}, off the grid`, () => {
      for (const [ox, oz] of [[0.07, 0.18], [0.18, 0.07], [0.125, 0.125], [-0.11, 0.21]]) {
        const s = strip(0.5, deg, ox, oz);
        const w = quickWay(quickMap(sim, AREA, { depth: s.depth }), s.from, s.to);
        expect(w!.secs, `through (${ox}, ${oz}): ${wayText(w)}`).toBeLessThan(clear * 1.15);
      }
    });
  it('at every fifth degree and many places: never missed', () => {
    const missed: string[] = [];
    let worst = 0;
    for (let deg = 0; deg < 180; deg += 5)
      for (let k = 0; k < 4; k++) {
        const [ox, oz] = [0.013 + k * 0.067, 0.241 - k * 0.053];
        const s = strip(0.5, deg, ox, oz);
        const w = quickWay(quickMap(sim, AREA, { depth: s.depth }), s.from, s.to);
        worst = Math.max(worst, w!.secs);
        if (w!.secs > clear * 1.15) missed.push(`${deg} degrees through (${ox.toFixed(3)}, ${oz.toFixed(3)}): ${w!.secs.toFixed(2)} s`);
      }
    console.log(`QUICKWAY 0.5 m strips, 36 angles x 4 places: worst ${worst.toFixed(2)} s, clear ground ${clear.toFixed(2)} s, growth ${grown.toFixed(2)} s; missed ${missed.length}`);
    expect(missed).toEqual([]);
  }, 600_000);
  it('a wall is not passed, its gate is; a wall 0.1 m thin holds at any place', () => {
    for (const x of [0, 0.06, 0.13, 0.19]) {
      const wall = (z0: number, z1: number, id: number) => ({ id, box: box3(x, -1, z0, x + 0.1, 4, z1), material: 'stone', tag: 'wall' }) as Solid;
      const shut = new Sim(flatLevel([wall(-30, 30, 1)]));
      expect(quickWay(quickMap(shut, AREA), [-10, 0], [10, 0]), `a shut wall at x ${x}`).toBeNull();
      const gate = new Sim(flatLevel([wall(-30, 8, 1), wall(10, 30, 2)]));
      const w = quickWay(quickMap(gate, AREA), [-10, 0], [10, 0])!;
      expect(w.path.some(([px, pz]) => Math.abs(px - x) < 1 && pz > 8 && pz < 10), wayText(w)).toBe(true);
    }
  });
});
