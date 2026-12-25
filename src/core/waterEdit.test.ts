import { describe, expect, it } from 'vitest';
import type { Level, River } from './contract';
import { Rng } from './math';
import { PhysicsWorld, riverSample } from './physics';
import { makeTestLevel } from './testLevel';

// The rule for rivers (contract.ts, River): a point or width written in place is seen once `riversChanged` has been called; a new array, another
// length, another river and any surface height at once. (Review #101 asked for all of it live, at the price of every river for every question.)
describe('waterAt sees a river that is changed', () => {
  const setup = (x0: number) => {
    const base = makeTestLevel();
    const probe = new PhysicsWorld({ ...base, rivers: [] });
    const top = Math.max(probe.terrainHeight(x0, 0), probe.terrainHeight(x0 + 3, 0), probe.terrainHeight(x0 + 20, 0)) + 3;
    const river: River = { points: [{ x: x0, y: -50 }, { x: x0, y: 50 }], widths: [2, 2], surfaceY: [top, top], flow: 0 };
    const level: Level = { ...base, rivers: [river] };
    return { level, river };
  };
  it('widened in place: wet there in a fresh world, and in one that has been asked before once it is told', () => {
    const { level, river } = setup(0);
    const w = new PhysicsWorld(level);
    expect(w.waterAt(3, 0)).toBeNull();
    river.widths[0] = 10;
    river.widths[1] = 10;
    w.riversChanged();
    expect(w.waterAt(3, 0)).not.toBeNull();
    expect(new PhysicsWorld(level).waterAt(3, 0)).not.toBeNull();
  });
  it('replacing the centre line with a translated same-length array moves the water', () => {
    const { level, river } = setup(0);
    const w = new PhysicsWorld(level);
    expect(w.waterAt(20, 0)).toBeNull();
    river.points = [{ x: 20, y: -50 }, { x: 20, y: 50 }];
    expect(w.waterAt(20, 0)).not.toBeNull();
  });
  it('a point moved in place: seen once it is told, there and where the water was', () => {
    const { level, river } = setup(0);
    const w = new PhysicsWorld(level);
    expect([w.waterAt(0, 0), w.waterAt(20, 0)].map((q) => !!q)).toEqual([true, false]);
    for (const p of river.points) p.x = 20;
    w.riversChanged();
    expect([w.waterAt(0, 0), w.waterAt(20, 0)].map((q) => !!q)).toEqual([false, true]);
  });
  it('seen without a word: new widths, a longer line, another river, a higher or a lower surface', () => {
    const { level, river } = setup(0), w = new PhysicsWorld(level), surface = river.surfaceY[0];
    expect([w.waterAt(0, 0)?.surfaceY, w.waterAt(3, 0)]).toEqual([surface, null]);
    river.surfaceY[0] = river.surfaceY[1] = surface + 2;
    expect(w.waterAt(0, 0)?.surfaceY).toBe(surface + 2);
    river.surfaceY[0] = river.surfaceY[1] = -1000;
    expect(w.waterAt(0, 0)).toBeNull();
    river.surfaceY[0] = river.surfaceY[1] = surface;
    river.widths = [10, 10];
    expect(w.waterAt(3, 0)).not.toBeNull();
    expect(w.waterAt(0, 60)).toBeNull();
    river.points.push({ x: 0, y: 80 });
    river.widths.push(10);
    river.surfaceY.push(1000);
    expect(w.waterAt(0, 60)).not.toBeNull();
    level.rivers.length = 0;
    expect(w.waterAt(0, 0)).toBeNull();
    level.rivers.push(river);
    expect(w.waterAt(0, 0)).not.toBeNull();
  });
});

// waterAt leaves out a river none of whose segments can reach the place: the answer must stay that of working every river out
describe('waterAt answers as if every river were worked out', () => {
  it('winding rivers of changing width that cross, at random places, on their edges, and after an edit in place', () => {
    const rng = new Rng(7);
    const base = makeTestLevel();
    const rivers: River[] = Array.from({ length: 6 }, () => {
      let x = rng.range(-60, 60), z = rng.range(-60, 60);
      const points = Array.from({ length: 9 }, () => ({ x: (x += rng.range(-14, 14)), y: (z += rng.range(-14, 14)) }));
      return { points, widths: points.map(() => rng.range(0.4, 11)), surfaceY: points.map(() => rng.range(5, 60)), flow: 0 };
    });
    const w = new PhysicsWorld({ ...base, rivers });
    const plain = (x: number, z: number) => {
      for (const river of rivers) {
        const s = riverSample(river, x, z);
        const depth = s && s.dist <= s.halfWidth ? s.surfaceY - w.terrainHeight(x, z) : 0;
        if (s && depth > 0) return { surfaceY: s.surfaceY, depth, river };
      }
      return null;
    };
    let wet = 0, dry = 0;
    const same = (x: number, z: number) => {
      const want = plain(x, z);
      expect(w.waterAt(x, z), `${x}, ${z}`).toEqual(want);
      if (want) wet++;
      else dry++;
    };
    for (let round = 0; round < 3; round++) {
      for (let i = 0; i < 1500; i++) same(rng.range(-110, 110), rng.range(-110, 110));
      // exactly as far from a point as the river is wide there, and a hair to either side: along the axes the box is no wider than that
      for (const r of rivers) r.points.forEach((p, i) => { for (const e of [0, 1e-9, -1e-9]) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) same(p.x + dx * (r.widths[i] / 2 + e), p.y + dz * (r.widths[i] / 2 + e)); });
      // the next round asks the same world about rivers that have moved and widened in place, and tells it
      const r = rng.pick(rivers), i = rng.int(0, r.points.length - 1);
      r.points[i].x += 30;
      r.widths[i] = 25;
      w.riversChanged();
    }
    for (const [x, z] of [[NaN, 0], [0, NaN], [Infinity, 0], [1e300, 1e300]]) expect(w.waterAt(x, z)).toEqual(plain(x, z));
    expect(Math.min(wet, dry)).toBeGreaterThan(500);
  });
});
