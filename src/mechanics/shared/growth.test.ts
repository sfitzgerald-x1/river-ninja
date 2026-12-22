import { describe, expect, it } from 'vitest';
import type { Hunt, Level, SimContext, Zone } from '../../core/contract';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { DENSE_MAX_DEPTH, denseDepth, HUNT_GROWTH_TOP } from './growth';

const flat = (edit: (L: Level) => void): Pick<SimContext, 'level' | 'physics'> => {
  const level = makeTestLevel();
  level.solids.length = 0;
  level.zones = [];
  level.hunts = undefined;
  level.terrain = terrainFromFn(-60, -60, 2, 61, 61, () => 0);
  edit(level);
  return { level, physics: new PhysicsWorld(level) };
};
const seg = (x: number, z: number, a: { x: number; z: number }, b: { x: number; z: number }) => {
  const ex = b.x - a.x, ez = b.z - a.z, t = Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.z) * ez) / (ex * ex + ez * ez || 1)));
  return Math.hypot(a.x + t * ex - x, a.z + t * ez - z);
};
const trail = [[-40, -10], [-22, 6], [-4, 2], [10, 18], [31, 9], [44, 12]].map(([x, z]) => ({ x, y: 0, z }));
const spur = [[10, 18], [12, 40]].map(([x, z]) => ({ x, y: 0, z }));
const bounds = [[-45, -35], [38, -40], [47, 5], [40, 45], [-10, 48], [-48, 20]].map(([x, z]) => ({ x, z }));
const hunt = (flagged: boolean) => ({ id: 1, bounds, trails: ['a', 'b'], clearings: [{ pos: { x: -4, y: 0, z: 2 }, radius: 6 }], glades: [{ pos: { x: 25, y: 0, z: -20 }, radius: 5 }], ...(flagged ? { denseOffTrail: true } : {}) }) as unknown as Hunt;
const forest = (flagged: boolean) => flat((L) => { L.paths = ['a', 'b'].map((id, i) => ({ id, points: i ? spur : trail, width: 3, surface: 'earth' as const })); L.hunts = [hunt(flagged)]; });

describe('denseDepth: one answer to "is he in it, and how deep"', () => {
  it('a flagged hunt: 0 on its trails, clearings, glades and outside; else the distance to the nearest clear edge (0.5 m grid)', () => {
    const c = forest(true);
    let deep = 0, clear = 0;
    for (let x = -55; x <= 55; x += 0.5) for (let z = -55; z <= 55; z += 0.5) {
      let inside = false;
      for (let i = 0, j = bounds.length - 1; i < bounds.length; j = i++) { const p = bounds[i], q = bounds[j]; if (p.z > z !== q.z > z && x < ((q.x - p.x) * (z - p.z)) / (q.z - p.z) + p.x) inside = !inside; }
      const lines = [trail, spur].flatMap((l) => l.slice(1).map((b, i) => seg(x, z, l[i], b) - 2.5));
      const edge = bounds.map((p, i) => seg(x, z, p, bounds[(i + 1) % bounds.length]));
      const want = inside ? Math.max(0, Math.min(DENSE_MAX_DEPTH, ...lines, ...edge, Math.hypot(x + 4, z - 2) - 6, Math.hypot(x - 25, z + 20) - 5)) : 0;
      const got = denseDepth(c, { x, y: 0, z });
      if (Math.abs(got - want) > 1e-6) throw new Error(`(${x}, ${z}): ${got}, want ${want}`);
      if (got > 0) deep++; else clear++;
    }
    expect(deep).toBeGreaterThan(5000);
    expect(clear).toBeGreaterThan(5000);
  });
  it('an unflagged hunt and an unflagged thicket are clear everywhere', () => {
    const c = forest(false);
    c.level.zones.push({ id: 1, kind: 'thicket', box: box3(-20, -1, -20, 20, 6, 20) });
    for (let x = -50; x <= 50; x += 5) for (let z = -50; z <= 50; z += 5) expect(denseDepth(c, { x, y: 0, z })).toBe(0);
  });
  it('a dense thicket: the distance in from its nearest side; clear above its top and outside', () => {
    const c = flat((L) => { L.zones = [{ id: 1, kind: 'thicket', box: box3(0, -1, 0, 20, 6, 30), dense: true } as Zone]; });
    expect(denseDepth(c, { x: 1, y: 0, z: 15 })).toBeCloseTo(1);
    expect(denseDepth(c, { x: 10, y: 5.9, z: 28.5 })).toBeCloseTo(1.5);
    expect(denseDepth(c, { x: 10, y: 0, z: 15 })).toBe(DENSE_MAX_DEPTH);
    expect(denseDepth(c, { x: 10, y: 6, z: 15 })).toBe(0);
    expect(denseDepth(c, { x: -0.1, y: 0, z: 15 })).toBe(0);
  });
  it('a hunt\'s growth ends 8 m above the ground', () => {
    const c = forest(true), at = (y: number) => denseDepth(c, { x: -20, y, z: 30 });
    expect(at(0)).toBeGreaterThan(0);
    expect(at(HUNT_GROWTH_TOP - 0.1)).toBeGreaterThan(0);
    expect(at(HUNT_GROWTH_TOP)).toBe(0);
  });
  it('THE BOUNDARIES (contract text): a corridor, a clearing and a glade are closed, their edges clear', () => {
    const c = flat((L) => {
      L.paths = [{ id: 'a', points: [{ x: -30, y: 0, z: 0 }, { x: 30, y: 0, z: 0 }], width: 3, surface: 'earth' }];
      L.hunts = [{ id: 1, bounds: [{ x: -40, z: -40 }, { x: 40, z: -40 }, { x: 40, z: 40 }, { x: -40, z: 40 }], trails: ['a'], clearings: [{ pos: { x: 0, y: 0, z: 20 }, radius: 4 }], glades: [{ pos: { x: 0, y: 0, z: -20 }, radius: 4 }], denseOffTrail: true } as unknown as Hunt];
    });
    const at = (x: number, z: number, y = 0) => denseDepth(c, { x, y, z });
    expect(at(0, 2.5)).toBe(0);
    expect(at(0, 2.6)).toBeCloseTo(0.1);
    expect(at(0, 16)).toBe(0);
    expect(at(0, 15.9)).toBeCloseTo(0.1);
    expect(at(0, -16)).toBe(0);
    expect(at(0, -15.9)).toBeCloseTo(0.1);
    expect(at(0, -20)).toBe(0); // (a glade is geometry: nothing here reads the truce)
    expect(at(20, 30)).toBe(DENSE_MAX_DEPTH);
    expect(at(20, 30, HUNT_GROWTH_TOP)).toBe(0);
    expect(at(20, 30, HUNT_GROWTH_TOP - 1e-6)).toBe(DENSE_MAX_DEPTH);
    // a separate dense thicket over the glade still slows; where two sources overlap the greater depth counts
    c.level.zones = [{ id: 1, kind: 'thicket', box: box3(-3, 0, -22, 3, 6, -10), dense: true } as Zone];
    expect(at(0, -20)).toBeCloseTo(2);
    expect(at(0, -13)).toBeCloseTo(3);
  });
  it('THE BOUNDARIES of a dense thicket: strictly inside the footprint, its floor in, its top out', () => {
    const c = flat((L) => { L.zones = [{ id: 1, kind: 'thicket', box: box3(0, 1, 0, 20, 6, 30), dense: true } as Zone]; });
    const at = (x: number, y: number, z: number) => denseDepth(c, { x, y, z });
    expect(at(0, 1, 15)).toBe(0);
    expect(at(20, 1, 15)).toBe(0);
    expect(at(0.01, 1, 15)).toBeGreaterThan(0);
    expect(at(10, 1, 15)).toBe(DENSE_MAX_DEPTH);
    expect(at(10, 0.999, 15)).toBe(0);
    expect(at(10, 5.999, 15)).toBe(DENSE_MAX_DEPTH);
    expect(at(10, 6, 15)).toBe(0);
  });
  it('its cost', () => {
    const c = forest(true), none = flat(() => {}), pos = { x: 0, y: 0, z: 0 };
    for (const [n, w] of [['in a flagged forest', c], ['on a level with none', none]] as const) {
      const t0 = performance.now();
      let sum = 0;
      for (let i = 0; i < 200_000; i++) { pos.x = (i % 90) - 45; pos.z = (i % 83) - 41; sum += denseDepth(w, pos); }
      console.log(`DENSE cost ${n}: ${(((performance.now() - t0) / 200_000) * 1000).toFixed(2)} microseconds a call (${sum > 0 ? 'in growth' : 'clear'})`);
    }
  });
});
