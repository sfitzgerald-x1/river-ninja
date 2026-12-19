// THE TEACHING HEAVY — THE TOLL-ROAD KEEPER (the user: "there should be one along the path before fighting her to
// familiarize the player"; the lead's ruling iv): leg 1 has exactly one lone heavy before arena 1 — on the road, on flat
// dry clear ground (8 m), ≥ 24 m from every other group and from the camp's gate (≥ 30 m of road), ≥ an archer's alert
// vision + 5 m from every archer post (today's and the ruin plan's), seen from 20 m down the road and facing it — on the
// always-on seeds. Mutations (the lead's): him hidden behind a wall; a blade added to his group; him 6 m from the gate.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn, Level } from '../../core/contract';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { buildAscent } from './build';
import { teachingHeavyProblems } from './validate';

const heavyOf = (l: Level) => l.spawns.enemies.find((e) => e.groupId === 18)!;

describe('the teaching heavy', () => {
  for (const seed of [1, 2, 3, 7, 42])
    it(`seed ${seed}: one lone heavy on leg 1's road, in the open, seen coming`, { timeout: 120_000 }, () => {
      const l = buildAscent(seed);
      const h = heavyOf(l);
      console.log(`teaching heavy (seed ${seed}): enemy ${h.id} at (${h.pos.x}, ${h.pos.y}, ${h.pos.z}) yaw ${h.yaw}`);
      expect(teachingHeavyProblems(l, new PhysicsWorld(l))).toEqual([]);
    });
  it('the rule bites: hidden behind a wall; a blade in his group; 6 m from the camp gate', { timeout: 120_000 }, () => {
    const base = buildAscent(1);
    const h0 = heavyOf(base);
    // a 4 m wall across the road 3 m in front of him (toward the road behind)
    const hid = structuredClone(base);
    const fx = Math.sin(h0.yaw), fz = Math.cos(h0.yaw);
    const cx = h0.pos.x + fx * 3, cz = h0.pos.z + fz * 3;
    hid.solids.push({ id: 99901, box: box3(cx - 0.3 - Math.abs(fz) * 3, h0.pos.y - 0.5, cz - 0.3 - Math.abs(fx) * 3, cx + 0.3 + Math.abs(fz) * 3, h0.pos.y + 4, cz + 0.3 + Math.abs(fx) * 3), material: 'stone', tag: 'wall' });
    expect(teachingHeavyProblems(hid, new PhysicsWorld(hid)).join(' ')).toMatch(/not visible from the road 20 m back/);
    // a blade beside him in his group
    const pair = structuredClone(base);
    const blade: EnemySpawn = { ...structuredClone(heavyOf(pair)), id: 99902, pos: { ...h0.pos, x: h0.pos.x + 2 } };
    (blade as { class?: string }).class = 'blade';
    pair.spawns.enemies.push(blade);
    expect(teachingHeavyProblems(pair, new PhysicsWorld(pair)).join(' ')).toMatch(/0 lone heavies on leg 1/);
    // 6 m from the camp's gate (on the bridge's far end, east of the gate)
    const near = structuredClone(base);
    const hn = heavyOf(near);
    hn.pos = { x: 16 + 2 + 6, y: 6, z: -145 }; // (the open fort's way in: the gatehouse passage at x 14 … 18, z −147.5 … −142.5)
    expect(teachingHeavyProblems(near, new PhysicsWorld(near)).join(' ')).toMatch(/m from arena 1's gate \(≥ 24\)/);
  });
});
