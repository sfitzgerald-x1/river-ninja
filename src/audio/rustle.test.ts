import { describe, expect, it } from 'vitest';
import type { Decor, Level, LevelPath, Zone } from '../core/contract';
import { box3, v3, type Vec3 } from '../core/math';
import { Rustle } from './rustle';

/** He goes along z from `a` to `b`, `v` m/s at 60 pictures a second: where it rustles */
const walk = (r: Rustle, a: number, b: number, v = 8.5, x = 0, y = 0): number[] => {
  const at: number[] = [];
  for (let z = a; z <= b; z += v / 60) if (r.step(v3(x, y, z))) at.push(z);
  return at;
};
/** growth that would hide him, from z = 5 to 25, up to 1 m */
const bed = (p: Vec3): boolean => p.z > 5 && p.z < 25 && p.y < 1;
const level = (more: Partial<Level> = {}) => ({ decor: [], zones: [], ...more }) as unknown as Level;
const in_ = (paths?: LevelPath[]) => new Rustle(level({ paths }), bed); // (no zone of the list: the growth of a hunt)
const plant = (z: number, more: Partial<Decor> = {}): Decor => ({ id: 1, kind: 'grass', tag: 'fern', pos: v3(0, 0, z), yaw: 0, scale: 1, seed: 1, ...more });
const zone = (more: Partial<Zone> = {}): Zone => ({ id: 1, kind: 'thicket', box: box3(-5, -1, 5, 5, 2, 25), ...more }) as Zone;

describe('the brush', () => {
  it('rustles where he would be hidden if he crouched, from the moment he comes in, and nowhere else', () => {
    const at = walk(in_(), 0, 40);
    expect(at[0]).toBeGreaterThan(5);
    expect(at[0]).toBeLessThan(5.2);
    expect(at.at(-1)).toBeLessThan(25);
    expect(at.length).toBeGreaterThan(12);
    expect(at.length).toBeLessThan(18);
    expect(walk(in_(), 0, 40, 8.5, 0, 1.5), 'over it').toEqual([]);
    expect(walk(new Rustle(level()), 0, 40), 'nobody says so').toEqual([]);
  });

  it('in a zone that hides, only where a plant is drawn; and no plant rustles that hides nobody', () => {
    const plants = Array.from({ length: 13 }, (_, i) => plant(5 + i * 0.8)); // (to z = 15; from there to 25 the zone is bare)
    const at = walk(new Rustle(level({ zones: [zone()], decor: plants }), bed), 0, 40);
    expect(at.length).toBeGreaterThan(5);
    expect(at.at(-1)).toBeLessThan(16);
    expect(walk(new Rustle(level({ decor: plants }), () => false), 0, 40), 'ferns in the open').toEqual([]);
    expect(walk(new Rustle(level({ zones: [zone({ kind: 'grass' })] }), bed), 0, 40).length, 'tall grass and rice are drawn as a whole').toBeGreaterThan(12);
  });

  it('a fern or a shrub whose leaves would reach onto a path is not drawn, and not heard beside it either; canes are', () => {
    const paths = [{ id: 'p', points: [v3(-3, 0, -5), v3(-3, 0, 50)], width: 3, surface: 'earth' } as LevelPath]; // (its edge is 1.5 m from him)
    const by = (more: Partial<Decor>) => walk(new Rustle(level({ paths, zones: [zone()], decor: [6, 8, 10, 12, 14].map((z) => plant(z, more)) }), bed), 0, 20).length;
    expect(by({}), 'ferns, 1 m wide to a side').toBeGreaterThanOrEqual(3);
    expect(by({ scale: 1.6 }), 'big ones, 1.65 m').toBe(0);
    expect(by({ tag: 'bush' }), 'bushes, 1.8 m').toBe(0);
    expect(by({ kind: 'bamboo', tag: 'cane', scale: 2 })).toBeGreaterThanOrEqual(3);
  });

  it('bushes are wider than ferns and grow with their scale, canes and red shrubs count too; trees and flowers are none', () => {
    const at = (more: Partial<Decor>, x: number) => walk(new Rustle(level({ zones: [zone()], decor: [plant(10, more)] }), bed), 0, 12, 8.5, x).length > 0;
    expect([at({}, 1.1), at({ tag: 'bush' }, 1.1), at({ scale: 2 }, 1.1)]).toEqual([false, true, true]);
    expect([at({ kind: 'reeds', tag: undefined }, 0), at({ kind: 'bamboo', tag: 'cane' }, 0.8), at({ kind: 'maple', tag: 'shrub', scale: 0.6 }, 1)]).toEqual([true, true, true]);
    expect([at({ kind: 'pine' }, 0), at({ kind: 'maple' }, 0)]).toEqual([false, false]);
  });

  it('is silent on a path, also where something that hides reaches over it; beside the path it is heard', () => {
    const path = { id: 'p', points: [v3(0, 0, -5), v3(0, 0, 50)], width: 3, surface: 'earth' } as LevelPath;
    for (const x of [0, 1.4, -1.4]) expect(walk(in_([path]), 0, 40, 8.5, x), `${x} m`).toEqual([]);
    expect(walk(in_([path]), 0, 40, 8.5, 2.6), 'between it and the first canes of a hunt’s growth').toEqual([]);
    expect(walk(in_([path]), 0, 40, 8.5, 2.8).length).toBeGreaterThan(12);
    expect(walk(new Rustle(level({ paths: [path], zones: [zone({ kind: 'grass' })] }), bed), 0, 40, 8.5, 1.7).length, 'tall grass begins at its edge').toBeGreaterThan(12);
    for (const surface of ['stone', 'boards', 'stairs'] as const) expect(walk(in_([{ ...path, surface }]), 0, 40), surface).toEqual([]);
  });

  it('follows the way and not the time: the same places at a sneak and at a sprint, so half as many a second at half the speed', () => {
    const slow = walk(in_(), 0, 30, 2.2), fast = walk(in_(), 0, 30, 12);
    expect(Math.abs(slow.length - fast.length)).toBeLessThanOrEqual(2);
  });

  it('is silent where he stands, also in the middle of it, and where he is set down', () => {
    const r = in_();
    walk(r, 0, 10);
    for (let i = 0; i < 300; i++) expect(r.step(v3(0, 0, 10))).toBe(false);
    expect(r.step(v3(0, 0, 20))).toBe(false);
    // set down out of the air into the middle of it, hardly to the side; then he walks on
    const from = in_();
    walk(from, 0, 3);
    for (let z = 3; z <= 10; z += 0.14) from.step(v3(0, 10, z));
    expect(from.step(v3(0, 0, 10.2))).toBe(false);
    expect(from.step(v3(0, 0, 10.4))).toBe(true);
    // falling into it, as fast as he can fall, is no such leap
    const falls = in_();
    let y = 10, heard = 0;
    falls.step(v3(0, y, 10));
    for (let z = 10; y > 0; z += 0.1) { y = Math.max(0, y - 1.4); if (falls.step(v3(0, y, z + 0.1))) heard++; }
    expect(heard).toBe(1);
  });
});
