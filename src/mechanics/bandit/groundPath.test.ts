// The open camp's ground planner (groundPath.ts): narrow ways route at any offset from the cell lines, deep water and
// tall rises are no way, and warming samples the grid ahead of time.
import { describe, expect, it } from 'vitest';
import { box3, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { BANDIT_KING } from '../shared/tuning';
import { gentlePlanner, GRID, GroundPlanner, PENDING, type PathResult } from './groundPath';
import { fortBenchLevel } from './fortBench';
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

// He stands on the highest ground under his footprint, not on that under his middle: on ground that falls away to one side a wide body has room where the test from
// under its middle finds none. Only the King's own planner looks a second time (`footing`).
describe('groundPath: the second look at his real footing', () => {
  const planner = (lv: ReturnType<typeof flatLevel>, footing: boolean) => new GroundPlanner(new PhysicsWorld(lv), K.radius, K.height, K.walkMaxDrop, K.pursuit.wadeDepth, GRID.deckAbove, footing);
  const both = (lv: ReturnType<typeof flatLevel>) => [planner(lv, false), planner(lv, true)] as const;
  /** a bank across his way, `sx` and `sz` m up per m along x and z, between flat ground at 0 and at 4 m */
  const bank = (sx: number, sz: number) => flatLevel([], [], (x, z) => Math.max(0, Math.min(4, sx * x + sz * z)));
  const feet = (p: PhysicsWorld, x: number, z: number) => Math.max(...[[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]].map(([i, j]) => p.terrainHeight(x + i * K.radius * 0.9, z + j * K.radius * 0.9)));
  const LOW: Vec3 = { x: -12, y: 0, z: 0 }, HIGH: Vec3 = { x: 15, y: 4, z: 0 };

  it('a bank of 37 degrees that falls away sideways: no way without it, up and down with it', () => {
    // (0.595: past the level's edge the ground goes on level along z, and there too it is too steep for a body measured from under its middle: no way round)
    const [today, his] = both(bank(0.595, 0.45));
    expect(Array.isArray(today.path(LOW, HIGH, 1.2))).toBe(false);
    expect(Array.isArray(his.path(LOW, HIGH, 1.2))).toBe(true);
    expect(Array.isArray(his.path(HIGH, LOW, 1.2))).toBe(true);
  });
  it('a way that begins on the bank is the same from where his feet stand as from the ground under his middle', () => {
    const lv = bank(0.55, 0.45), ph = new PhysicsWorld(lv), his = planner(lv, true);
    for (const [x, z] of [[3, 1.5], [4.5, 0], [1.5, 3]]) {
      const y = ph.terrainHeight(x, z), up = feet(ph, x, z);
      expect(up - y).toBeGreaterThan(0.6);
      const ground = his.path({ x, y, z }, LOW, 1.2);
      expect(Array.isArray(ground)).toBe(true);
      expect(his.path({ x, y: up, z }, LOW, 1.2), `from (${x}, ${z})`).toEqual(ground);
    }
  });
  it('a longer step may rise more, as steep as before: straight up a bank that rises between the axes', () => {
    const route = planner(bank(0.4, 0.4), true).path({ x: -9, y: 0, z: -9 }, { x: 12, y: 4, z: 12 }, 1.2) as Vec3[];
    expect(Array.isArray(route)).toBe(true);
    const rises = route.slice(1).map((q, i) => q.y - route[i].y);
    expect(Math.max(...rises)).toBeGreaterThan(GRID.maxRise);
    expect(Math.max(...rises)).toBeLessThanOrEqual(GRID.maxRise * Math.SQRT2 + 1e-6);
  });
  it('beside a cliff he stands on the ground before it, not up on it: every place there as without it', () => {
    const [today, his] = both(flatLevel([], [], (_x, z) => (z > 0 ? 6 : 0)));
    for (let i = -8; i <= 8; i++) for (let j = -6; j <= 6; j++) {
      for (const p of [today, his]) p.cell(i, j); // (the first answer is unrounded, later ones come from the store)
      expect({ ...his.cell(i, j), foot: undefined }, `cell ${i}, ${j}`).toEqual({ ...today.cell(i, j), foot: undefined });
    }
  });
  it('at his own fort it only adds places: each one of today stands as it did', () => {
    const [today, his] = both(fortBenchLevel());
    let added = 0;
    const changed: string[] = [];
    for (let i = -40; i <= 40; i++) for (let j = -40; j <= 40; j++) {
      for (const p of [today, his]) p.cell(i, j);
      const a = today.cell(i, j), b = his.cell(i, j);
      if (!a.ok) { if (b.ok) added++; } else if (!b.ok || a.x !== b.x || a.y !== b.y || a.z !== b.z) changed.push(`${i}, ${j}`);
    }
    expect(changed).toEqual([]);
    expect(added).toBeGreaterThan(0);
  }, 60_000);
});

describe('groundPath: built stairs for one who drops no more than 0.45 m at once (the blue knight)', () => {
  /** `n` steps of `rise` by `tread` m up along z from z = `oz`, 3 m wide, to a floor; `gap`: this step is missing (its place is as high as the one before it). */
  const stair = (rise: number, tread: number, n: number, ox: number, oz: number, gap = -1) => {
    const steps = Array.from({ length: n }, (_, k) => ({ id: k + 1, box: box3(ox - 1.5, -1, oz + tread * k, ox + 1.5, rise * (k === gap ? k : k + 1), oz + tread * (k + 1)), material: 'stone' as const }));
    const lv = flatLevel([...steps, { id: 99, box: box3(ox - 4, -1, oz + tread * n, ox + 4, rise * n, oz + tread * n + 8), material: 'stone' as const }]);
    const ways = (drop: number) => {
      const p = gentlePlanner(new PhysicsWorld(lv), 0.5, 2.05, drop, true);
      const foot = { x: ox, y: 0, z: oz - 4 }, head = { x: ox, y: rise * n, z: oz + tread * n + 3 };
      return [p.path(foot, head, 1), p.path(head, foot, 1)].map((r) => Array.isArray(r));
    };
    return ways;
  };
  const OFFSETS = [0, 0.3, 0.6, 0.9, 1.2];
  // RED without `-dy > this.maxDrop` in `step`: two cells catch two or three risers, 0.5 or 0.75 m, and every way down is refused.
  it('steps of 0.25 m (the ruined tower, the palace garden): up and down, wherever they stand on the grid', () => {
    for (const tread of [0.4, 0.417, 0.422, 0.433]) for (const ox of OFFSETS) for (const oz of OFFSETS)
      expect(stair(0.25, tread, 18, ox, oz)(0.45), `tread ${tread} at ${ox}, ${oz}: [up, down]`).toEqual([true, true]);
  });
  it('but no real drop: not off a floor 0.75 m up without steps, nor down a stair with a step missing (0.5 m at once)', () => {
    for (const ox of OFFSETS) for (const oz of OFFSETS) {
      expect(stair(0.75, 0.4, 1, ox, oz)(0.45), `a floor 0.75 m up at ${ox}, ${oz}`).toEqual([false, false]);
      expect(stair(0.25, 0.42, 18, ox, oz, 9)(0.45), `the tenth step missing at ${ox}, ${oz}`).toEqual([false, false]);
    }
  });
});
