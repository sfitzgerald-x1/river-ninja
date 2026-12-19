// NOTREE for the bandit grunt and the Bandit King (lead 063fc4cb): a tree trunk's (or a boss ward's) TOP is no support —
// shared `offTrunkTop` / `isUnstandableTop` (src/mechanics/shared/kinematics.ts). A body that comes to rest on one
// slides off within 0.5 s by a clear, safe exit (never into a kill volume or deep water); no voluntary move, spot
// search or leap landing ever chooses one.
import { describe, expect, it, vi } from 'vitest';
import type { Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { kingSpawn, campLevel } from './arena';
import { standable, supportedAt } from './common';
import { at, flatLevel, setup, spawn, zone } from './kingkit';

vi.setConfig({ testTimeout: 30_000 });

const trunk = (x: number, z: number, top = 1.8, r = 0.3): Solid => ({ id: 77001 + Math.round(x * 10 + z), box: box3(x - r, -0.6, z - r, x + r, top, z + r), material: 'wood', tag: 'trunk', shape: 'cylinder' });
const inBox = (p: { x: number; y: number; z: number }, b: { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } }) =>
  p.x >= b.min.x && p.x <= b.max.x && p.z >= b.min.z && p.z <= b.max.z && p.y >= b.min.y - 0.5 && p.y <= b.max.y;

describe('the bandit grunt', () => {
  it('placed on a trunk top with a kill volume on one side and deep water on the other: off within 0.5 s, into neither, grounded on real ground', () => {
    const kill = zone('killVolume', box3(0.5, -5, -3, 4, 3, 3));
    const water = zone('deepWater', box3(-4, -5, -3, -0.5, 3, 3));
    const t = trunk(0, 0);
    const w = setup([spawn(301, at(0, 1.8, 0), 0)], at(0, 0, -40), flatLevel([t], [kill, water]), 0);
    const b = w.bandits()[0];
    let off = -1;
    let bad = 0;
    for (let i = 1; i <= 120; i++) {
      w.step();
      if (inBox(b.pos, kill.box) || inBox(b.pos, water.box)) bad++;
      if (off < 0 && Math.hypot(b.pos.x, b.pos.z) > 0.3 + 0.4) off = i; // its footprint clear of the top
    }
    console.log(`[trunks] grunt: its footprint off the top after ${off} ticks (${((off * 1) / 60).toFixed(2)} s); ended at (${b.pos.x.toFixed(2)}, ${b.pos.y.toFixed(2)}, ${b.pos.z.toFixed(2)}), alive ${b.alive()}; ticks in a hazard ${bad}`);
    expect(off).toBeGreaterThan(0);
    expect(off).toBeLessThanOrEqual(30);
    expect(bad).toBe(0);
    expect(b.alive()).toBe(true);
    expect(b.pos.y).toBeLessThan(0.1);
  });

  it('never walks onto a trunk top, and a trunk top is no standing spot', () => {
    const t = trunk(0, 0, 0.3, 0.8); // a low, wide stump: within a step, still un-standable
    const phys = new PhysicsWorld(flatLevel([t]));
    expect(supportedAt(phys, at(-1.5, 0, 0), 0, 0, 0.4, 1.8, 1.5)).toBe(false);
    expect(standable(phys, 0, 0, 0.3, 0.4, 1.8)).toBeNull();
    expect(standable(phys, -2, 0, 0, 0.4, 1.8)).not.toBeNull();
  });
});

describe('the Bandit King', () => {
  it('placed on a trunk top in his court: off within 0.5 s and never back on it', () => {
    const lv = campLevel();
    const k0 = kingSpawn();
    const t = trunk(k0.pos.x + 3, k0.pos.z);
    lv.solids.push(t);
    const w = setup([{ ...k0, pos: at(t.box.min.x + 0.3, 1.8, t.box.min.z + 0.3) }], at(0, 0, -60), lv, 0, { henchmen: false });
    const k = w.king();
    let off = -1;
    let back = 0;
    let landed = false;
    for (let i = 1; i <= 240; i++) {
      w.step();
      const d = Math.hypot(k.pos.x - (t.box.min.x + 0.3), k.pos.z - (t.box.min.z + 0.3));
      if (off < 0 && d > 0.3 + 0.8) off = i; // his footprint (0.8 m) clear of the top
      if (off > 0 && k.pos.y < 0.1) landed = true;
      if (landed && k.pos.y > 1.0) back++; // back on the top after reaching real ground
    }
    console.log(`[trunks] King: his footprint off the top after ${off} ticks; ticks back on top afterwards ${back}; ended at y ${k.pos.y.toFixed(2)}`);
    expect(off).toBeGreaterThan(0);
    expect(off).toBeLessThanOrEqual(30);
    expect(back).toBe(0);
  });

  it('his leap never lands on a trunk top (the landing search rejects it)', () => {
    const lv = campLevel();
    const k0 = kingSpawn();
    const t = trunk(k0.pos.x, k0.pos.z + 6, 1.8, 1.0); // a broad stump top 6 m in front of him
    lv.solids.push(t);
    const w = setup([k0], at(0, 0, -60), lv, 0, { henchmen: false });
    w.step();
    const k = w.king() as unknown as { leapLanding: (ctx: unknown, at: { x: number; y: number; z: number }, targetLevel?: boolean) => { y: number } | null };
    const onTop = k.leapLanding(w.ctx(), at(k0.pos.x, 1.8, k0.pos.z + 6), true);
    console.log(`[trunks] King's leap onto a trunk top: ${onTop ? `lands at y ${onTop.y.toFixed(2)}` : 'no landing'}`);
    expect(onTop === null || onTop.y < 0.5).toBe(true);
  });
});

describe('the ground planner (the chase stack)', () => {
  it('a broad, low trunk stump between two points is no floor: the route goes round it, never over its top', async () => {
    const { GroundPlanner } = await import('./groundPath');
    const { BANDIT_KING: K } = await import('../shared/tuning');
    // a stump 3 × 3 m, 0.3 m tall (within a step: only the un-standable rule keeps a route off its top)
    const stump: Solid = { id: 77999, box: box3(-1.5, -0.6, -1.5, 1.5, 0.3, 1.5), material: 'wood', tag: 'trunk', shape: 'cylinder' };
    for (const p of [new GroundPlanner(new PhysicsWorld(flatLevel([stump])), K.radius, K.height, K.walkMaxDrop, K.pursuit.wadeDepth), new GroundPlanner(new PhysicsWorld(flatLevel([stump])), 0.35, 1.8, 2)]) {
      const path = p.path({ x: 0, y: 0, z: -8 }, { x: 0, y: 0, z: 8 });
      expect(Array.isArray(path)).toBe(true);
      const over = (path as { x: number; y: number; z: number }[]).filter((q) => Math.abs(q.x) < 1.5 && Math.abs(q.z) < 1.5);
      console.log(`[trunks] planner: ${(path as unknown[]).length} waypoints, ${over.length} over the stump's top`);
      expect(over.length).toBe(0);
    }
  });
});
