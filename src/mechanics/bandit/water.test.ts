// DEEP WATER for any enemy on foot (water.ts): is a place too deep, and the nearest dry one he can walk to.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { terrainFromFn } from '../../core/terrain';
import { nearestDry, tooDeep } from './water';
import { at, flatLevel, solid, zone } from './testkit';

const WADES = 0.9;
const BODY = { radius: 0.35, height: 1.8 };
const GRADE = Math.tan((27 * Math.PI) / 180);
/** The bed of a river along x, 1.8 m deep, its banks (y 0) `half` m from its middle, 27 degrees. */
const bed = (z: number, half = 6) => -Math.min(1.8, Math.max(0, (half - Math.abs(z)) * GRADE));
/** A river along x with this bed, its surface at y 0. */
const river = (h: (x: number, z: number) => number, solids: Solid[] = []): PhysicsWorld => {
  const level: Level = {
    ...flatLevel(solids),
    terrain: terrainFromFn(-30, -30, 0.25, 241, 241, h),
    rivers: [{ points: [{ x: -90, y: 0 }, { x: 90, y: 0 }], widths: [200, 200], surfaceY: [0, 0], flow: 0 }],
  };
  return new PhysicsWorld(level);
};
const plain = river((_x, z) => bed(z));
const FROM = at(0, -1.8, 1);

describe('too deep', () => {
  it('a river: over the depth he wades, with 1 cm of grace', () => {
    expect(tooDeep(plain, 0, -1.7, 0, WADES)).toBe(true);
    expect(tooDeep(plain, 0, 0, 5, WADES)).toBe(false);
    expect(tooDeep(plain, 0, 0, 5, 0.3)).toBe(true);
    expect(tooDeep(river(() => -0.9), 0, 0, 0, WADES)).toBe(false);
    expect(tooDeep(river(() => -0.93), 0, 0, 0, WADES)).toBe(true);
  });
  it('a zone without a river', () => {
    const phys = new PhysicsWorld(flatLevel([], [zone('deepWater', box3(-4, -1, -3, 4, 0.5, 3))]));
    expect(tooDeep(phys, 0, 0.05, 0, WADES)).toBe(true);
    expect(tooDeep(phys, 0, 0.05, 4, WADES)).toBe(false);
  });
  it('a deck over either is dry, the bed under it is not', () => {
    const deck = () => [solid(box3(13.5, 0.6, -7, 16.5, 0.8, 7))];
    for (const phys of [river((_x, z) => bed(z), deck()), new PhysicsWorld(flatLevel(deck(), [zone('deepWater', box3(-20, -2, -3, 20, 0.5, 3))]))]) {
      expect(tooDeep(phys, 15, 0.85, 0, WADES)).toBe(false);
      expect(tooDeep(phys, 15, 0.1, 0, WADES)).toBe(true);
      expect(tooDeep(phys, 10, 0.85, 0, WADES)).toBe(true);
    }
  });
});

describe('the nearest dry place', () => {
  it('a river: on the nearer bank, just out of the deep part, and null where there is none', () => {
    const q = nearestDry(plain, FROM, BODY, WADES)!;
    expect(q.z).toBeGreaterThan(4.1);
    expect(q.z).toBeLessThan(5);
    expect(q.y).toBeCloseTo(bed(q.z), 1);
    expect(nearestDry(plain, at(0, -1.8, -1), BODY, WADES)!.z).toBeLessThan(-4.1);
    expect(nearestDry(river(() => -1.8), at(0, -1.8, 0), BODY, WADES)).toBeNull();
  });
  it('a zone without a river: his whole body is clear of it', () => {
    const phys = new PhysicsWorld(flatLevel([], [zone('deepWater', box3(-9, -1, -3, 9, 0.5, 3))]));
    const q = nearestDry(phys, at(0, 0, 1), BODY, WADES)!;
    expect(q.z).toBeGreaterThanOrEqual(3 + BODY.radius);
    expect(q.z).toBeLessThan(4.5);
  });
  it('under a deck: not the deck over his head, a place on the bank', () => {
    const q = nearestDry(river((_x, z) => bed(z), [solid(box3(-3, 0.6, -7, 3, 0.8, 7))]), FROM, BODY, WADES)!;
    expect(q.y).toBeLessThan(0);
    expect(Math.abs(q.z)).toBeGreaterThan(4.1);
  });
  it('a bank too steep: the other one, though it is farther', () => {
    const phys = river((_x, z) => (z > 0 ? -Math.min(1.8, Math.max(0, (3 - z) * Math.tan((60 * Math.PI) / 180))) : bed(z)));
    expect(tooDeep(phys, 0, 0, 3, WADES)).toBe(false);
    expect(nearestDry(phys, FROM, BODY, WADES)!.z).toBeLessThan(-4.1);
  });
  it('a wall before the nearer bank: the other one', () => {
    const phys = river((_x, z) => bed(z), [solid(box3(-25, -3, 2, 25, 2, 2.2))]);
    expect(nearestDry(phys, FROM, BODY, WADES)!.z).toBeLessThan(-4.1);
  });
  it('a hump in mid-river is no bank: he goes on over it', () => {
    const phys = river((x, z) => Math.max(bed(z, 8), -0.5 - 0.8 * Math.hypot(x, z - 2.5)));
    expect(tooDeep(phys, 0, 0, 2.5, WADES)).toBe(false);
    const q = nearestDry(phys, at(0, -1.8, 0), BODY, WADES)!;
    expect(Math.abs(q.z)).toBeGreaterThan(6);
  });
  it('a gap 0.8 m wide: through it with a radius of 0.35 m, the other bank with 0.5 m', () => {
    const phys = river((_x, z) => bed(z), [solid(box3(-25, -3, 2, -0.4, 2, 2.2)), solid(box3(0.4, -3, 2, 25, 2, 2.2))]);
    expect(nearestDry(phys, FROM, BODY, WADES)!.z).toBeGreaterThan(4.1);
    expect(nearestDry(phys, FROM, { radius: 0.5, height: 1.8 }, WADES)!.z).toBeLessThan(-4.1);
  });
  it('may: only where he is allowed to stand', () => {
    expect(nearestDry(plain, FROM, BODY, WADES, (_x, z) => z < 0)!.z).toBeLessThan(-4.1);
    expect(nearestDry(plain, FROM, BODY, WADES, () => false)).toBeNull();
  });
});
