// DEEP WATER for any enemy on foot (water.ts): is a place too deep, and the nearest dry one he can walk to.
import { describe, expect, it } from 'vitest';
import type { Level, Solid, Zone } from '../../core/contract';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { terrainFromFn } from '../../core/terrain';
import { buildJourney } from '../../world/ascent/journey';
import { NEAREST_DRY_MOST, nearestDry, tooDeep, WADES } from './water';
import { at, flatLevel, solid, zone } from '../bandit/testkit';

const BODY = { radius: 0.35, height: 1.8 };
const GRADE = Math.tan((27 * Math.PI) / 180);
/** The bed of a river along x, 1.8 m deep, its banks (y 0) `half` m from its middle, 27 degrees. */
const bed = (z: number, half = 6) => -Math.min(1.8, Math.max(0, (half - Math.abs(z)) * GRADE));
/** A river along x with this bed, its surface at y 0. */
const river = (h: (x: number, z: number) => number, solids: Solid[] = [], zones: Zone[] = [], wide = 200): PhysicsWorld => {
  const level: Level = {
    ...flatLevel(solids, zones),
    terrain: terrainFromFn(-30, -30, 0.25, 241, 241, h),
    rivers: [{ points: [{ x: -90, y: 0 }, { x: 90, y: 0 }], widths: [wide, wide], surfaceY: [0, 0], flow: 0 }],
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

describe('what the search may not do', () => {
  it('never through deeper water: the far bank behind a channel is none, though the near one is barred', () => {
    // (he stands 1.2 m deep on a shelf; the near bank is a wall, the far one lies beyond a channel 2.5 m deep)
    const shelf = (z: number) => (z < -4 ? 0.5 : z < 2 ? -1.2 : z < 8 ? -2.5 : z < 11 ? -2.5 + (z - 8) * 0.9 : 0.2);
    const phys = river((_x, z) => shelf(z));
    expect(nearestDry(phys, at(0, -1.2, 0), BODY)).toBeNull();
    // (the same bed without the channel: there is a way)
    expect(nearestDry(river((_x, z) => Math.max(-1.2, shelf(z))), at(0, -1.2, 0), BODY)).not.toBeNull();
  });
  it('never over an edge he may not cross, not even to a place beyond that he may', () => {
    // (he may be up to 4 m from the middle, where it is 1.02 m deep, and again beyond the bank, 8 m from it: the dry ground between is barred)
    const ring = (_x: number, z: number) => Math.abs(z) < 4 || Math.abs(z) > 8;
    expect(tooDeep(plain, 0, 0, 3.9)).toBe(true);
    expect(tooDeep(plain, 0, 0.05, 8.5)).toBe(false);
    expect(nearestDry(plain, FROM, BODY, WADES, ring)).toBeNull();
    expect(nearestDry(plain, FROM, BODY, WADES, () => true)).not.toBeNull();
    // (a ring that takes in the shallows: there he stops, inside it)
    expect(Math.abs(nearestDry(plain, FROM, BODY, WADES, (_x, z) => Math.abs(z) < 5)!.z)).toBeLessThan(5);
  });
  it('one who stands outside comes in once: not in, out over barred ground, and in again', () => {
    const z0 = (z: number) => Math.abs(z);
    expect(nearestDry(plain, FROM, BODY, WADES, (_x, z) => (z0(z) > 2 && z0(z) < 2.6) || z0(z) > 4.1)).toBeNull();
    expect(nearestDry(plain, FROM, BODY, WADES, (_x, z) => z0(z) > 2)).not.toBeNull();
  });
  it('the asker gets the whole leg: a barred strip 12 cm wide is not stepped over', () => {
    const strip = (_x: number, z: number, _fromX: number, fromZ: number) => !(Math.min(Math.abs(z), Math.abs(fromZ)) < 3.42 && Math.max(Math.abs(z), Math.abs(fromZ)) > 3.3);
    expect(nearestDry(plain, FROM, BODY, WADES, strip)).toBeNull();
  });
  it('not through a hazard at the height of his feet', () => {
    const low = [-1, 1].map((s) => zone('killVolume', box3(-30, -1.8, s > 0 ? 3 : -3.2, 30, -1.45, s > 0 ? 3.2 : -3)));
    expect(nearestDry(river((_x, z) => bed(z), [], low), FROM, BODY)).toBeNull();
  });
  it('not into a current on the way (a deepWater zone), out of one he stands in', () => {
    // (a strip 30 cm wide before each bank, where the river itself is no deeper than where he stands)
    const strips = (from: number, to: number) => [-1, 1].map((s) => zone('deepWater', box3(-30, -1.8, s > 0 ? from : -to, 30, 0.5, s > 0 ? to : -from)));
    const phys = (zones: Zone[]) => river((_x, z) => bed(z), [], zones);
    expect(nearestDry(plain, FROM, BODY)).not.toBeNull();
    expect(nearestDry(phys(strips(3.3, 3.6)), FROM, BODY)).toBeNull();
    // (he stands in one: out of it, but not through the next)
    const his = zone('deepWater', box3(-30, -1.8, -2, 30, 0.5, 2));
    expect(nearestDry(phys([his]), FROM, BODY)).not.toBeNull();
    expect(nearestDry(phys([his, ...strips(3.3, 3.6)]), FROM, BODY)).toBeNull();
  });
  it('not down a cliff: 5 m is none, 1 m is a way', () => {
    const edge = (drop: number) => river((_x, z) => (Math.abs(z) < 2.99 ? -1.8 : -1.8 - drop), [], [], 5.5);
    expect(nearestDry(edge(5), FROM, BODY)).toBeNull();
    const down = nearestDry(edge(1), FROM, BODY)!;
    expect(down.y).toBeCloseTo(-2.8, 1); // (at the foot of the step, not on its face)
  });
  it('deeper water beside his middle counts too, as wide as he is', () => {
    // (a lane 1.2 m wide between walls, closed behind him; 1.2 m deep, with a hole 1.85 m deep under his one shoulder)
    const walls = [solid(box3(0.6, -3, -2, 0.8, 2, 12)), solid(box3(-0.8, -3, -2, -0.6, 2, 12)), solid(box3(-0.8, -3, -1.2, 0.8, 2, -1))];
    const lane = (hole: boolean) => river((x, z) => (hole && x > 0.2 && z > 2 && z < 3 ? -1.85 : Math.min(0.2, -1.2 + Math.max(0, z - 4) * 0.5)), walls);
    expect(nearestDry(lane(true), at(0, -1.2, 0), BODY)).toBeNull();
    expect(nearestDry(lane(false), at(0, -1.2, 0), BODY)).not.toBeNull();
  });
  it('no more work than it says, also when there is none', () => {
    const phys = river(() => -1.8);
    let floors = 0;
    const was = phys.groundHeight.bind(phys);
    phys.groundHeight = ((...a: Parameters<typeof was>) => { floors++; return was(...a); }) as typeof phys.groundHeight;
    expect(nearestDry(phys, at(0, -1.8, 0), BODY)).toBeNull();
    console.log(`[water] none within reach: ${floors} looks at the floor, at most ${NEAREST_DRY_MOST} strides`);
    expect(floors).toBeGreaterThan(100);
    expect(floors).toBeLessThanOrEqual(5 * NEAREST_DRY_MOST + 1);
  });
});

describe('on the banks of the journey, as built', () => {
  it('every deep place it finds a way out of: dry, on foot, and nowhere deeper on the way', () => {
    const phys = new PhysicsWorld(buildJourney(1));
    const depth = (x: number, z: number) => { const w = phys.waterAt(x, z); return w ? w.surfaceY - phys.terrainHeight(x, z) : 0; };
    let deep = 0, out = 0, far = 0;
    const none: string[] = [];
    for (const r of phys.level.rivers) for (let i = 0; i + 1 < r.points.length; i++) for (const s of [-0.35, 0, 0.35]) {
      const a = r.points[i], b = r.points[i + 1], l = Math.hypot(b.x - a.x, b.y - a.y) || 1, half = (r.widths[i] + r.widths[i + 1]) / 2;
      const x = (a.x + b.x) / 2 - ((b.y - a.y) / l) * half * s, z = (a.y + b.y) / 2 + ((b.x - a.x) / l) * half * s;
      if (!phys.terrain.inside(x, z) || depth(x, z) <= WADES + 0.1 || depth(x, z) > 6) continue;
      deep++;
      const from = at(x, phys.terrainHeight(x, z), z), q = nearestDry(phys, from, BODY);
      if (!q) { // (how the ground rises round it, metre by metre, w = water)
        const rise = ([['N', 0, 1], ['E', 1, 0], ['S', 0, -1], ['W', -1, 0]] as const).map(([n, i, j]) => `${n} ${[1, 2, 3, 4, 5, 6].map((m) => `${(phys.terrainHeight(x + i * m, z + j * m) - from.y).toFixed(1)}${depth(x + i * m, z + j * m) > 0 ? 'w' : ''}`).join(' ')}`);
        none.push(`(${x.toFixed(1)}, ${from.y.toFixed(1)}, ${z.toFixed(1)}) ${depth(x, z).toFixed(1)} m deep [${rise.join(' | ')}]`);
        continue;
      }
      out++;
      const d = Math.hypot(q.x - x, q.z - z), n = Math.ceil(d / 0.1);
      far = Math.max(far, d);
      expect(tooDeep(phys, q.x, q.y + 0.05, q.z)).toBe(false);
      for (let k = 1; k <= n; k++) expect(depth(x + ((q.x - x) * k) / n, z + ((q.z - z) * k) / n), `(${x.toFixed(1)}, ${z.toFixed(1)}) to (${q.x.toFixed(1)}, ${q.z.toFixed(1)})`).toBeLessThan(depth(x, z) + 0.25);
    }
    console.log(`[water] the journey, seed 1: ${deep} deep places, a way out of ${out}, the farthest ${far.toFixed(1)} m | none from ${none.join(' ')}`);
    expect(deep).toBeGreaterThan(3);
    expect(out).toBeGreaterThan(0);
  });
});
