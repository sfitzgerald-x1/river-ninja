// A wood of flagged trunks (`tag: 'trunk'`, `slideTop`) is filed in squares: a footing check asks only the trunks beside
// it. The answer must be the one the whole list gives, and the work must not grow with the wood.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { terrainFromFn } from '../../core/terrain';
import { CAP_PROBES, onCapAt } from './kinematics';

let seed = 11;
const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
const at: [number, number, number][] = Array.from({ length: 800 }, () => [rnd() * 120 - 60, rnd() * 120 - 60, 0.15 + rnd() * 0.5]);
/** The same trees, tagged as trunks (filed) or as anything else (the whole list, as every flagged solid was). */
const wood = (tag: string): Solid[] =>
  at.map(([x, z, r], i) => ({ id: 100 + i, box: box3(x - r, -0.5, z - r, x + r, 3, z + r), material: 'wood', tag, shape: 'cylinder', slideTop: true }) as Solid);
const world = (solids: Solid[]): PhysicsWorld =>
  new PhysicsWorld({ terrain: terrainFromFn(-80, -80, 4, 41, 41, () => 0), solids, zones: [], rivers: [], bounds: box3(-80, -20, -80, 80, 60, 80) } as unknown as Level);

describe('flagged trunks in squares', () => {
  it('answers and probes exactly as the whole list does', () => {
    const near = world(wood('trunk')), all = world(wood('post'));
    let yes = 0;
    const same = (x: number, y: number, z: number, r: number): void => {
      const n0 = CAP_PROBES.n, a = onCapAt(near, x, y, z, r, 1.7), n1 = CAP_PROBES.n, b = onCapAt(all, x, y, z, r, 1.7), n2 = CAP_PROBES.n;
      if (a !== b || n1 - n0 !== n2 - n1) throw new Error(`(${x}, ${y}, ${z}) r ${r}: ${a} with ${n1 - n0} probes, the whole list ${b} with ${n2 - n1}`);
      if (a) yes++;
    };
    for (let i = 0; i < 6000; i++) same(rnd() * 130 - 65, rnd() * 4, rnd() * 130 - 65, [0.35, 0.9, 1.9, 1.98, 1.9801, 2.5][i % 6]);
    // (1.98 is a half-width of exactly 2 m with the 2 cm margin: the last one looked up; 1.9801 is the first that reads them all)
    expect(1.98 + 0.02).toBe(2);
    // the footprint's own edges against each trunk's, and the squares' seams beside it
    for (const [x, z, r] of at.slice(0, 200)) for (const f of [0.35, 0.9, 1.98, 1.9801]) for (const e of [-1e-9, 0, 1e-9]) {
      const d = r + f + 0.02 + e;
      same(x - d, 3, z, f); same(x + d, 3, z, f); same(x, 3, z - d, f); same(x + d, 3, z + d, f);
      same(Math.round(x / 4) * 4 + e, 3, z, f); same(x, 3, Math.round(z / 4) * 4 + e, f);
    }
    expect(yes).toBeGreaterThan(500);
  });
  it('a non-finite place asks the whole list, as before', () => {
    const near = world(wood('trunk')), all = world(wood('post'));
    for (const v of [NaN, Infinity, -Infinity]) for (const [x, z] of [[v, 0], [0, v], [v, v]]) {
      const n0 = CAP_PROBES.n; const a = onCapAt(near, x, 3, z, 0.35, 1.7); const n1 = CAP_PROBES.n; const b = onCapAt(all, x, 3, z, 0.35, 1.7);
      expect([a, n1 - n0]).toEqual([b, CAP_PROBES.n - n1]);
    }
  });
  it('a check far from every trunk but a few reads only those few', () => {
    let reads = 0;
    const solids = wood('trunk').map((s) => { const box = s.box; return Object.defineProperty({ ...s }, 'box', { get: () => (reads++, box), enumerable: true }) as Solid; });
    const ph = world(solids);
    onCapAt(ph, 0, 30, 0, 0.35, 1.7); // (files them)
    reads = 0;
    for (let i = 0; i < 1000; i++) onCapAt(ph, rnd() * 120 - 60, 30, rnd() * 120 - 60, 0.35, 1.7); // (30 m up: no probe, the look-up alone)
    expect(reads / 1000).toBeLessThan(20); // (the whole list: 800)
  });
  it('MOVING A FLAGGED TRUNK IN PLACE IS A FAILURE: a wood that moves one turns its own tests red', () => {
    const solids = wood('trunk'), ph = world(solids);
    for (let i = 0; i < 2000; i++) onCapAt(ph, 0, 30, 0, 0.35, 1.7); // (planted trees: never)
    solids[417].box.min.x += 0.5;
    solids[417].box.max.x += 0.5;
    expect(() => { for (let i = 0; i < solids.length; i++) onCapAt(ph, 0, 30, 0, 0.35, 1.7); }).toThrow(/trunk moved after it was filed/);
  });
});
