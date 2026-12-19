// The open camp's ground planner (groundPath.ts): narrow ways route at any offset from the cell lines, deep water and
// tall rises are no way, and warming samples the grid ahead of time.
import { describe, expect, it } from 'vitest';
import { box3, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { BANDIT_KING } from '../shared/tuning';
import { GRID, GroundPlanner, PENDING, type PathResult } from './groundPath';
import { flatLevel } from './testkit';

const K = BANDIT_KING;
const king = (lv: ReturnType<typeof flatLevel>) => new GroundPlanner(new PhysicsWorld(lv), K.radius, K.height, K.walkMaxDrop, K.pursuit.wadeDepth);
/** A wall across x (z −0.5 … 0.5) with a gap of `w` m centred on x = `off`. */
const gapLevel = (w: number, off: number) =>
  flatLevel([
    { id: 1, box: box3(-30, 0, -0.5, off - w / 2, 3, 0.5), material: 'stone' },
    { id: 2, box: box3(off + w / 2, 0, -0.5, 30, 3, 0.5), material: 'stone' },
  ]);
const throughGap = (path: PathResult) => Array.isArray(path) && path.every((q) => Math.abs(q.x) < 25);

describe('groundPath: the King-sized ground planner', () => {
  it('a 2 m gap (his body is 1.6 m) routes at every offset from the 1.5 m cell lines; a 1.5 m gap never does', () => {
    for (const off of [0, 0.25, 0.5, 0.75, 1.0, 1.25]) {
      expect(throughGap(king(gapLevel(2.0, off)).path({ x: off, y: 0, z: -10 }, { x: off, y: 0, z: 10 })), `2 m at ${off}`).toBe(true);
      expect(throughGap(king(gapLevel(1.5, off)).path({ x: off, y: 0, z: -10 }, { x: off, y: 0, z: 10 })), `1.5 m at ${off}`).toBe(false);
    }
  });
  it("a wall THINNER than a cell (a 0.3 m palisade) is never walked through: the route goes round its end, at every offset", () => {
    for (const off of [0, 0.4, 0.75, 1.1]) {
      const lv = flatLevel([{ id: 1, box: box3(-12, 0, off - 0.15, 12, 3, off + 0.15), material: 'wood' }]);
      for (const p of [king(lv), new GroundPlanner(new PhysicsWorld(lv), 0.35, 1.8, 2)]) {
        const path = p.path({ x: 0, y: 0, z: -6 }, { x: 0, y: 0, z: 6 });
        expect(path, `offset ${off}`).not.toBeNull();
        const pts = [{ x: 0, y: 0, z: -6 }, ...(path as Vec3[])];
        for (let i = 1; i < pts.length; i++) {
          const a = pts[i - 1];
          const b = pts[i];
          if ((a.z - off) * (b.z - off) < 0) {
            const x = a.x + ((b.x - a.x) * (off - a.z)) / (b.z - a.z);
            expect(Math.abs(x), `offset ${off}: crosses the wall line at x ${x.toFixed(2)}`).toBeGreaterThan(12);
          }
        }
      }
    }
  });
  it('deep water and a tall rise are no way; shallow water and a gentle slope are', () => {
    const river = (surface: number) => ({ ...flatLevel(), rivers: [{ points: [{ x: -60, y: 0 }, { x: 60, y: 0 }], widths: [6, 6], surfaceY: [surface, surface], flow: 0 }] });
    expect(king(river(0.6)).path({ x: 0, y: 0, z: -10 }, { x: 0, y: 0, z: 10 })).not.toBeNull();
    expect(king(river(1.5)).path({ x: 0, y: 0, z: -10 }, { x: 0, y: 0, z: 10 })).toBeNull();
    const step = (h: number) => flatLevel([], [], (_x, z) => (z > 0 ? h : 0));
    expect(king(step(2.5)).path({ x: 0, y: 0, z: -10 }, { x: 0, y: 2.5, z: 10 }, 1.2)).toBeNull();
    const ramp = flatLevel([], [], (_x, z) => Math.max(0, Math.min(3, z * 0.3)));
    expect(king(ramp).path({ x: 0, y: 0, z: -10 }, { x: 0, y: 3, z: 15 }, 1.2)).not.toBeNull();
  });
  it('a query with a step time shares that step\'s sampling budget: out of it, PENDING; the same query next step goes further, and the route it finally returns equals the unbudgeted one', () => {
    const lv = gapLevel(2.0, 0.4);
    const free = king(lv).path({ x: 0.4, y: 0, z: -60 }, { x: 0.4, y: 0, z: 60 });
    const p = new GroundPlanner(new PhysicsWorld(lv), K.radius, K.height, K.walkMaxDrop, K.pursuit.wadeDepth);
    let r = p.path({ x: 0.4, y: 0, z: -60 }, { x: 0.4, y: 0, z: 60 }, Infinity, 0);
    expect(r).toBe(PENDING);
    let steps = 1;
    let last = p.stats().sampled;
    while (r === PENDING && steps < 200) {
      r = p.path({ x: 0.4, y: 0, z: -60 }, { x: 0.4, y: 0, z: 60 }, Infinity, steps * (1 / 60));
      const now = p.stats().sampled;
      expect(now - last).toBeLessThanOrEqual(GRID.stepWork + 1); // never more than a step's budget of new cells
      last = now;
      steps++;
    }
    expect(Array.isArray(r)).toBe(true);
    expect(r).toEqual(free);
  });
  it('warm(): samples the disc a budget at a time, then a query there samples nothing new', () => {
    const p = king(gapLevel(2.0, 0.4));
    let calls = 0;
    while (!p.warm({ x: 0, y: 0, z: 0 }, 20, 100)) calls++;
    expect(calls).toBeGreaterThan(5); // ≈ 560 cells at 100 a call
    const n = p.stats().sampled;
    p.path({ x: 0.4, y: 0, z: -8 }, { x: 0.4, y: 0, z: 8 });
    expect(p.stats().sampled - n).toBeLessThanOrEqual(Math.ceil((2 * GRID.margin) / GRID.cell) * 4); // only the window's rim beyond the disc
  });
});
