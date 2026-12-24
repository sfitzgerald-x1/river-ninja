import { describe, expect, it } from 'vitest';
import type { Decor, Zone } from '../core/contract';
import { box3, v3 } from '../core/math';
import { Rustle } from './rustle';

const plant = (x: number, z: number, more: Partial<Decor> = {}): Decor => ({ id: 1, kind: 'grass', tag: 'fern', pos: v3(x, 0, z), yaw: 0, scale: 1, seed: 1, ...more });
const zone = (kind: 'grass' | 'thicket'): Zone => ({ id: 1, kind, box: box3(-2, 0, 0, 2, 1, 30) }) as Zone;
/** He goes along z from `a` to `b`, `v` m/s at 60 pictures a second: where it rustles */
const walk = (r: Rustle, a: number, b: number, v = 8.5, x = 0, y = 0): number[] => {
  const at: number[] = [];
  for (let z = a; z <= b; z += v / 60) if (r.step(v3(x, y, z))) at.push(z);
  return at;
};
const bed = (n: number, more?: Partial<Decor>) => Array.from({ length: n }, (_, i) => plant(0, 5 + i * 0.5, more));

describe('the brush', () => {
  it('rustles as he comes in, once for a single plant; beside, above and far below it nothing does', () => {
    const one = () => new Rustle({ decor: [plant(0, 5, { tag: undefined })], zones: [] }); // (a tuft of grass, 1.2 m wide)
    const at = walk(one(), 0, 12);
    expect(at).toHaveLength(1);
    expect(at[0]).toBeGreaterThan(4.3);
    expect(at[0]).toBeLessThan(4.7);
    expect(walk(one(), 0, 12, 8.5, 1.2)).toEqual([]);
    expect(walk(one(), 0, 12, 8.5, 0, 1.5)).toEqual([]);
    expect(walk(one(), 0, 12, 8.5, 0, -1)).toEqual([]);
  });

  it('a thicket is one: as many for a dense bed as for a thin one of the same length', () => {
    const thin = walk(new Rustle({ decor: bed(40), zones: [] }), 0, 30);
    const dense = walk(new Rustle({ decor: [...bed(40), ...bed(40), ...bed(40)], zones: [] }), 0, 30);
    expect(dense).toEqual(thin);
    expect(thin.length).toBeGreaterThan(12);
    expect(thin.length).toBeLessThan(18);
  });

  it('follows the way and not the time: the same places at a sneak and at a sprint, so half as many a second at half the speed', () => {
    const r = () => new Rustle({ decor: bed(40), zones: [] });
    const slow = walk(r(), 0, 30, 2.2), fast = walk(r(), 0, 30, 12);
    expect(Math.abs(slow.length - fast.length)).toBeLessThanOrEqual(2);
  });

  it('is silent where he stands, also in the middle of it, and where he is set down', () => {
    const r = new Rustle({ decor: bed(40), zones: [] });
    walk(r, 0, 10);
    for (let i = 0; i < 300; i++) expect(r.step(v3(0, 0, 10))).toBe(false);
    expect(r.step(v3(0, 0, 20))).toBe(false);
    // set down out of the air into the middle of it, hardly to the side; then he walks on
    const from = new Rustle({ decor: bed(40), zones: [] });
    walk(from, 0, 3);
    for (let z = 3; z <= 10; z += 0.14) from.step(v3(0, 10, z));
    expect(from.step(v3(0, 0, 10.2))).toBe(false);
    expect(from.step(v3(0, 0, 10.4))).toBe(true);
    // falling into it, as fast as he can fall, is no such leap
    const falls = new Rustle({ decor: bed(40), zones: [] });
    let y = 10, heard = 0;
    falls.step(v3(0, y, 10));
    for (let z = 10; y > 0; z += 0.1) { y = Math.max(0, y - 1.4); if (falls.step(v3(0, y, z + 0.1))) heard++; }
    expect(heard).toBe(1);
  });

  it('bushes are wider than ferns, and grow with their scale; trees and flowers are none', () => {
    const at = (more: Partial<Decor>, x: number) => walk(new Rustle({ decor: [plant(0, 5, more)], zones: [] }), 0, 12, 8.5, x).length > 0;
    expect([at({}, 1.1), at({ tag: 'bush' }, 1.1), at({ scale: 2 }, 1.1)]).toEqual([false, true, true]);
    expect(at({ kind: 'reeds', tag: undefined }, 0)).toBe(true);
    expect(at({ kind: 'pine' }, 0)).toBe(false);
  });

  it('tall grass and dense growth rustle over their whole length', () => {
    expect(walk(new Rustle({ decor: [], zones: [zone('grass')] }), -5, 20).length).toBeGreaterThan(12);
    expect(walk(new Rustle({ decor: [], zones: [zone('thicket')] }), -5, 20)).toEqual([]); // (the game says how deep he is in)
    expect(walk(new Rustle({ decor: [], zones: [] }, (p) => (p.z > 0 ? 0.5 : 0)), -5, 20).length).toBeGreaterThan(12);
  });
});
