// NO LOOSE ROCK IN RUNNABLE WATER, NO STAIRCASE UP A FALL (the seam review's seven rocks): the finished level has no rock
// that `wetRock` flags, on the always-on seeds. Mutations: a boulder in a river reach; a 3 m-high rock beside a fall's
// foot (a step up the fall), while a low plunge stone there stays allowed.
import { describe, expect, it } from 'vitest';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { buildAscent } from './build';
import { wetRockProblems } from './validate';

describe('no wet rocks', () => {
  for (const seed of [1, 2, 3, 7, 42])
    it(`seed ${seed}: no rock stands up out of runnable water or steps up a fall`, { timeout: 120_000 }, () => {
      const l = buildAscent(seed);
      expect(wetRockProblems(l, new PhysicsWorld(l))).toEqual([]);
    });
  it('the rule bites: a boulder in a reach; a tall rock by a fall foot (a low plunge stone passes)', { timeout: 120_000 }, () => {
    const l = structuredClone(buildAscent(1));
    const p0 = new PhysicsWorld(l);
    const r = l.rivers.find((q) => q.points.length > 3)!;
    const { x: rx, y: rz } = r.points[Math.floor(r.points.length / 2)]; // (Vec2.y holds world z)
    const ws = p0.waterAt(rx, rz)!.surfaceY;
    const f = (l.falls ?? []).find((q) => q.foot.y > 20)!;
    const id = Math.max(...l.solids.map((s) => s.id)) + 1;
    l.solids.push({ id, box: box3(rx - 0.6, ws - 1, rz - 0.6, rx + 0.6, ws + 0.8, rz + 0.6), material: 'rock', tag: 'rock', shape: 'cylinder' });
    l.solids.push({ id: id + 1, box: box3(f.foot.x + 3, f.foot.y - 1, f.foot.z - 0.6, f.foot.x + 4.2, f.foot.y + 3, f.foot.z + 0.6), material: 'rock', tag: 'rock', shape: 'cylinder' });
    l.solids.push({ id: id + 2, box: box3(f.foot.x - 4.2, f.foot.y - 1, f.foot.z - 0.6, f.foot.x - 3, f.foot.y + 0.6, f.foot.z + 0.6), material: 'rock', tag: 'rock', shape: 'cylinder' });
    const m = wetRockProblems(l, new PhysicsWorld(l)).join(' ');
    expect(m).toMatch(new RegExp(`rock ${id} `));
    expect(m).toMatch(new RegExp(`rock ${id + 1} `));
    expect(m).not.toMatch(new RegExp(`rock ${id + 2} `));
  });
});
