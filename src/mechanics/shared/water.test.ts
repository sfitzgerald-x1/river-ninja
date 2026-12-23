// DEEP WATER for any enemy on foot (water.ts): is a place too deep, and the nearest dry one he can walk to.
import { describe, expect, it } from 'vitest';
import type { Level, Solid, Zone } from '../../core/contract';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { terrainFromFn } from '../../core/terrain';
import { buildJourney } from '../../world/ascent/journey';
import { NEAREST_DRY_MOST, nearestDry, tooDeep, WADES } from './water';
import { at, flatLevel, solid, zone } from '../bandit/testkit';
import { StubPlayer } from './testing/stubs';
import { MOVE } from './tuning';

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
/** A leg's answer for a plain "may he stand there?": where he may not, he is outside. */
const standing = (ok: boolean) => (ok ? 'inside' : 'outside');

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
    expect(nearestDry(plain, FROM, BODY, WADES, (_x, z) => standing(z < 0))!.z).toBeLessThan(-4.1);
    expect(nearestDry(plain, FROM, BODY, WADES, () => 'outside')).toBeNull();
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
    const ring = (_x: number, z: number) => standing(Math.abs(z) < 4 || Math.abs(z) > 8);
    expect(tooDeep(plain, 0, 0, 3.9)).toBe(true);
    expect(tooDeep(plain, 0, 0.05, 8.5)).toBe(false);
    expect(nearestDry(plain, FROM, BODY, WADES, ring)).toBeNull();
    expect(nearestDry(plain, FROM, BODY, WADES, () => 'inside')).not.toBeNull();
    // (a ring that takes in the shallows: there he stops, inside it)
    expect(Math.abs(nearestDry(plain, FROM, BODY, WADES, (_x, z) => standing(Math.abs(z) < 5))!.z)).toBeLessThan(5);
  });
  it('one who stands outside comes in once: not in, out over barred ground, and in again', () => {
    const z0 = (z: number) => Math.abs(z);
    expect(nearestDry(plain, FROM, BODY, WADES, (_x, z) => standing((z0(z) > 2 && z0(z) < 2.6) || z0(z) > 4.1))).toBeNull();
    expect(nearestDry(plain, FROM, BODY, WADES, (_x, z) => standing(z0(z) > 2))).not.toBeNull();
  });
  it('the asker gets the whole leg: a barred strip 12 cm wide is not stepped over', () => {
    const strip = (_x: number, z: number, _fromX: number, fromZ: number) => standing(!(Math.min(Math.abs(z), Math.abs(fromZ)) < 3.42 && Math.max(Math.abs(z), Math.abs(fromZ)) > 3.3));
    expect(nearestDry(plain, FROM, BODY, WADES, strip)).toBeNull();
  });
  it("'blocked' bars one who stands outside too: a keep-out before the ground he may come in to", () => {
    // (his ground begins 2.5 m from the middle; a strip 12 cm wide before it, nearer to him)
    const asks = (bar: 'outside' | 'blocked') => (_x: number, z: number, _fromX: number, fromZ: number) =>
      Math.min(Math.abs(z), Math.abs(fromZ)) < 1.81 && Math.max(Math.abs(z), Math.abs(fromZ)) > 1.69 ? bar : standing(Math.abs(z) >= 2.5);
    expect(nearestDry(plain, FROM, BODY, WADES, asks('outside')), 'not come in yet: outside bars nothing').not.toBeNull();
    expect(nearestDry(plain, FROM, BODY, WADES, asks('blocked'))).toBeNull();
  });
  it("'blocked' where he stands: null, and no leg is asked about, though every one of them were free", () => {
    let asked = 0;
    const q = nearestDry(plain, FROM, BODY, WADES, (x, z, fromX, fromZ) => (asked++, x === fromX && z === fromZ ? 'blocked' : 'inside'));
    expect([q, asked]).toEqual([null, 1]);
  });
  it('through a gap and under a beam only with his whole body: 1 cm too tight is none, as for the motor', () => {
    const big = { radius: 0.42, height: 1.9 };
    const his = zone('deepWater', box3(-10, -1, -1, 10, 0.5, 1.1));
    const ahead = (x: number, z: number) => standing(Math.abs(x) < 0.01 && z >= 0);
    const gap = (wide: number) => [solid(box3(-10, -0.2, 1, -wide / 2, 2, 1.2)), solid(box3(wide / 2, -0.2, 1, 10, 2, 1.2))];
    const beam = (under: number) => [solid(box3(-10, under, 1, 10, 3, 1.2))];
    const got = (solids: Solid[]) => {
      const phys = new PhysicsWorld(flatLevel(solids, [his]));
      const q = nearestDry(phys, at(0, 0, 0), big, WADES, ahead);
      if (!q) return 'none';
      const b = { pos: at(0, 0.001, 0), vel: at(0, 0, 0), ...big };
      for (let i = 0; i < 180; i++) {
        b.vel = at(0, -0.5, Math.min(3, Math.max(0, 60 * (q.z - b.pos.z))));
        phys.moveAndCollide(b, 1 / 60, { stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown, wasGrounded: true });
      }
      return Math.abs(b.pos.z - q.z) < 0.05 ? 'gets there' : `stands at ${b.pos.z.toFixed(2)}, sent to ${q.z.toFixed(2)}`;
    };
    expect([got([]), got(gap(0.86)), got(gap(0.83)), got(beam(1.92)), got(beam(1.87))]).toEqual(['gets there', 'gets there', 'none', 'gets there', 'none']);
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
  describe.each([null, 0.4])('currents with river surface %s', (surface) => {
    const big = { radius: 0.42, height: 1.9 };
    const ahead = (x: number, z: number) => standing(Math.abs(x) < 0.01 && z >= 0);
    const strip = (a: number, b: number, more: Partial<Zone> = {}): Zone => ({ ...zone('deepWater', box3(-10, -1, a, 10, 0.5, b)), ...more });
    const go = (...zones: Zone[]) => {
      const level: Level = { ...flatLevel([], zones), rivers: surface === null ? [] : [{ points: [{ x: -90, y: 0 }, { x: 90, y: 0 }], widths: [180, 180], surfaceY: [surface, surface], flow: 0 }] };
      return nearestDry(new PhysicsWorld(level), at(0, 0, 0), big, WADES, ahead);
    };
    const first = strip(-2, 0.35);
    it('leaves its starting current, or both if its starting footprint touches both', () => {
      expect(go(first)!.z).toBeGreaterThanOrEqual(0.35 + big.radius);
      expect(go(first, strip(0.35, 4.5))!.z).toBeGreaterThanOrEqual(4.5 + big.radius);
    });
    it.each([0.3, 0.7, 1.2])('does not enter a second current across a %s m gap', (gap) => {
      const next = 0.35 + gap, goal = go(first, strip(next, 4.5));
      expect(goal ? goal.z + big.radius : -Infinity).toBeLessThanOrEqual(next);
    });
    it('counts a returnOnly current on the way and at the goal', () => {
      expect(go(first, strip(0.65, 1, { returnOnly: true })), 'on the way').toBeNull();
      // (below his soles, so no bar on the way; under every place he could stop at)
      const under = { ...zone('deepWater', box3(-10, -0.4, 0.9, 10, -0.1, 30)), returnOnly: true as const };
      expect(go(first, under), 'at the goal').toBeNull();
    });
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
    expect(floors).toBeLessThanOrEqual(5.5 * NEAREST_DRY_MOST + 1);
    // (the dearest there is: shallow water everywhere, a current under the floor and a hazard that refuses every goal)
    // (three bodies search in the same simulated step; each stride that has footing asks `may` once, after the one question of where he stands)
    const sim = new Sim({
      ...flatLevel([], [zone('deepWater', box3(-40, -0.9, -40, 40, -0.6, 40)), zone('killVolume', box3(-40, -0.4, -40, 40, -0.1, 40))]),
      rivers: [{ points: [{ x: -90, y: 0 }, { x: 90, y: 0 }], widths: [180, 180], surfaceY: [0.4, 0.4], flow: 0 }],
    });
    let total = 0;
    const its = sim.physics.groundHeight.bind(sim.physics);
    sim.physics.groundHeight = ((...a: Parameters<typeof its>) => { total++; return its(...a); }) as typeof sim.physics.groundHeight;
    const searches: { strides: number; floors: number; found: boolean }[] = [];
    for (const x of [-3, 0, 3]) {
      const one = new StubPlayer({ spawn: at(x, 0, 0), yaw: 0 });
      one.update = (ctx) => {
        const before = total;
        let asked = 0;
        const q = nearestDry(ctx.physics, at(x, 0, 0), { radius: 0.42, height: 1.9 }, WADES, () => (asked++, 'inside'));
        searches.push({ strides: asked - 1, floors: total - before, found: q !== null });
      };
      sim.add(one);
    }
    total = 0;
    sim.step(undefined, 1 / 60);
    console.log(`[water] the dearest, three in one step: ${searches.map((s) => `${s.strides} strides, ${s.floors} looks at the floor`).join(' | ')} | ${total} looks in all`);
    expect(NEAREST_DRY_MOST).toBe(1280);
    const dearest = { strides: 1280, floors: 7041, found: false };
    expect(searches).toEqual([dearest, dearest, dearest]);
    expect(total).toBeLessThanOrEqual(21_123);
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
