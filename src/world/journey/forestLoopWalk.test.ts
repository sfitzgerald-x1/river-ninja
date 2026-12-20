// THE FOREST LOOP's AMBUSHES SPRING ONCE EACH (the lead's ruling (A)): a real player walking the loop road on either edge
// (1.6 m off its line) from ≈ 25 m before each of F3, F4, F5's triggers to ≈ 20 m past it springs that group exactly once
// and no other group. Each walk runs on a copy of the finished level holding only that group of the forest (a sprung group
// attacks the walker; the next group's walk starts fresh). Seed 1 (the long form: seeds 1–3).
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { createPlayer } from '../../mechanics/player';
import { driveRoute } from '../../poc/world/routeDriver';
import { buildJourney } from '../ascent/journey';
import { loopParts } from './forestLoop.testkit';
import { longForm } from './mode';

const SEEDS = longForm() ? [1, 2, 3] : [1];
const T = { timeout: 600000 };

describe('the forest loop: each ambush springs once for a walker on either road edge', () => {
  for (const seed of SEEDS) {
    const L = buildJourney(seed);
    const { leg4, loop } = loopParts(L);
    const road = leg4.checks.road;
    const keys = ['F3', 'F4', 'F5'];
    const squads = [leg4.squads.find((s) => s.key === 'F3')!, ...loop.squads];
    const groupOf = (sq: (typeof squads)[number]) => L.spawns.enemies.find((e) => Math.hypot(e.pos.x - sq.members[0].pos.x, e.pos.z - sq.members[0].pos.z) < 0.01)!.groupId;
    const forestGroups = squads.map(groupOf);
    for (const [k, sq] of squads.entries())
      for (const off of [-1.6, 1.6])
        it(`seed ${seed}: ${keys[k]} — a walker ${off} m off the road's line springs group ${forestGroups[k]} exactly once, and no other`, T, () => {
          const at = sq.members[0].ambush!.at;
          const near = road.reduce((b, q, i) => (Math.hypot(q.x - at.x, q.z - at.z) < Math.hypot(road[b].x - at.x, road[b].z - at.z) ? i : b), 0);
          const arc = (i: number, j: number) => { let d = 0; for (let n = Math.min(i, j); n < Math.max(i, j); n++) d += Math.hypot(road[n + 1].x - road[n].x, road[n + 1].z - road[n].z); return d; };
          let i0 = near; while (i0 > 0 && arc(i0, near) < 25) i0--;
          let i1 = near; while (i1 < road.length - 1 && arc(near, i1) < 20) i1++;
          const route = road.slice(i0, i1 + 1).map((q, n, a) => {
            const b = a[Math.min(n + 1, a.length - 1)], c = a[Math.max(n - 1, 0)];
            const L2 = Math.hypot(b.x - c.x, b.z - c.z) || 1;
            return { x: q.x + ((b.z - c.z) / L2) * off, z: q.z - ((b.x - c.x) / L2) * off };
          });
          const lv: Level = structuredClone(L);
          const others = new Set(forestGroups.filter((_g, j) => j !== k));
          lv.spawns.enemies = lv.spawns.enemies.filter((e) => !others.has(e.groupId));
          const sim = new Sim(lv);
          const springs: { groupId: number }[] = [];
          sim.events.on('ambush', (e) => springs.push(e));
          const p = createPlayer({ spawn: { x: route[0].x, y: sim.physics.groundHeight(route[0].x, route[0].z).y, z: route[0].z }, yaw: 0 });
          sim.add(p);
          components.spawnEnemies(sim, sim.level);
          for (let t = 0; t < 30; t++) sim.step(emptyInput(), FIXED_DT);
          const r = driveRoute(sim, p, route, { legTimeout: 20 });
          for (let t = 0; t < 120; t++) sim.step(emptyInput(), FIXED_DT);
          const ours = springs.filter((e) => e.groupId === forestGroups[k]);
          console.log(`FOREST LOOP WALK seed ${seed} ${keys[k]} (${off} m): ${route.length} points, ${r.legs} legs (failure ${r.failure}); ambush events ${springs.map((e) => e.groupId).join(', ') || 'none'}`);
          expect(ours).toHaveLength(1);
          expect(springs.filter((e) => forestGroups.includes(e.groupId) && e.groupId !== forestGroups[k])).toHaveLength(0);
        });
  }
});
