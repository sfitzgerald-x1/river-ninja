// LEG 1's TWO AMBUSHERS BEFORE THE BANDIT KING (leg1Ambush.ts): on the real `buildJourney`, the two blades exist with their
// explicit ids (2300 / 2301, group 300) and the ambush field, pass the journey's squad rules (spawn ground and slope, the
// fight ground), and a real player walking the road past the trigger springs the group exactly once.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { createPlayer } from '../../mechanics/player';
import { driveRoute } from '../../poc/world/routeDriver';
import { buildJourney, JOURNEY_PARTS } from '../ascent/journey';
import { LEG1_AMBUSH } from './leg1Ambush';
import { journeyProblems } from './validate';

const T = { timeout: 300_000 };
const A = LEG1_AMBUSH;
const built = new Map<number, Level>();
const journeyOf = (seed: number): Level => {
  if (!built.has(seed)) built.set(seed, buildJourney(seed));
  return built.get(seed)!;
};

describe("leg 1's two ambushers before the Bandit King", () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: ninjas 2300 / 2301, group 300, blades with the ambush field; the squad rules clean`, T, () => {
      const L = journeyOf(seed);
      const P = JOURNEY_PARTS.get(L)!;
      const es = L.spawns.enemies.filter((e) => e.groupId === A.group);
      expect(es.map((e) => e.id).sort()).toEqual([2300, 2301]);
      for (const [k, e] of es.sort((a, b) => a.id - b.id).entries()) {
        expect(e.kind).toBe('ninja');
        expect(e.class).toBe('blade');
        expect(e.leg).toBe(1);
        expect(e.pos.x).toBe(A.hides[k][0]);
        expect(e.pos.z).toBe(A.hides[k][1]);
        expect(e.ambush?.radius).toBe(A.trigger.radius);
        expect(e.ambush?.at.x).toBe(A.trigger.x);
        expect(e.ambush?.at.z).toBe(A.trigger.z);
      }
      const s = P.legs[2].also![0].structures;
      const problems = journeyProblems(L, s, P.ctx);
      // THE ONE RULE THIS GROUP SKIPS: the ford rule, by name (the lead's ruling (A)); without the waiver, exactly it
      const bare = structuredClone(s);
      for (const sq of bare.squads) delete sq.waive;
      const unwaived = journeyProblems(L, bare, P.ctx);
      // THE KEPT RULES, with their numbers: the scout (every other group's posts) ≥ 15 m from the centre, ≥ 12 m from the
      // edge; both hides ≥ 6 m beyond the edge and ahead of it on the road
      const others = L.spawns.enemies.filter((e) => e.groupId !== A.group);
      const near = Math.min(...others.map((e) => Math.hypot(e.pos.x - A.trigger.x, e.pos.z - A.trigger.z)));
      const beyond = A.hides.map(([x, z]) => Math.hypot(x - A.trigger.x, z - A.trigger.z) - A.trigger.radius);
      console.log(`LEG1 AMBUSH seed ${seed}: ${es.map((e) => `${e.id} ${e.class} (${e.pos.x}, ${e.pos.y.toFixed(2)}, ${e.pos.z})`).join(', ')}; group ${A.group}; trigger (${A.trigger.x}, ${es[0].ambush!.at.y.toFixed(2)}, ${A.trigger.z}) r ${A.trigger.radius}; nearest other group's post ${near.toFixed(1)} m from its centre (edge ${(near - A.trigger.radius).toFixed(1)}); hides ${beyond.map((b) => b.toFixed(1)).join(' / ')} m beyond its edge; problems ${problems.length}; without the ford waiver: ${[...new Set(unwaived)].join('; ')} (×${unwaived.length}, once per member)`);
      expect(problems).toEqual([]);
      // (the validator reports it once per member: every problem without the waiver is the ford rule, and there is one)
      expect(unwaived.length).toBeGreaterThan(0);
      for (const u of unwaived) expect(u).toMatch(/^squad LA: its trigger's edge .* from water/);
      expect(new Set(unwaived).size).toBe(1);
      expect(near).toBeGreaterThanOrEqual(15 - 1e-6);
      expect(near - A.trigger.radius).toBeGreaterThanOrEqual(12 - 1e-6);
      for (const b of beyond) expect(b).toBeGreaterThanOrEqual(6);
      for (const [, z] of A.hides) expect(z).toBeGreaterThan(A.trigger.z);
    });

  for (const off of [-1.6, 1.6])
  it(`seed 1: a real player walking the road's ${off < 0 ? 'west' : 'east'} edge (${off} m off its line) past the trigger springs the group exactly once`, T, () => {
    const L = journeyOf(1);
    const road = JOURNEY_PARTS.get(L)!.legs[2].also![0].structures.checks.road;
    // the road from ≈ 25 m before the trigger to ≈ 20 m past it
    const k = road.reduce((b, q, i) => (Math.hypot(q.x - A.trigger.x, q.z - A.trigger.z) < Math.hypot(road[b].x - A.trigger.x, road[b].z - A.trigger.z) ? i : b), 0);
    const arc = (i: number, j: number) => { let d = 0; for (let n = Math.min(i, j); n < Math.max(i, j); n++) d += Math.hypot(road[n + 1].x - road[n].x, road[n + 1].z - road[n].z); return d; };
    let i0 = k; while (i0 > 0 && arc(i0, k) < 25) i0--;
    let i1 = k; while (i1 < road.length - 1 && arc(k, i1) < 20) i1++;
    // (offset perpendicular to the road, + to its east: the road runs north here, so + x)
    const route = road.slice(i0, i1 + 1).map((q, n, a) => {
      const b = a[Math.min(n + 1, a.length - 1)], c = a[Math.max(n - 1, 0)];
      const L2 = Math.hypot(b.x - c.x, b.z - c.z) || 1;
      return { x: q.x + ((b.z - c.z) / L2) * off, z: q.z - ((b.x - c.x) / L2) * off };
    });
    const sim = new Sim(structuredClone(L));
    const springs: { groupId: number }[] = [];
    sim.events.on('ambush', (e) => springs.push(e));
    const p = createPlayer({ spawn: { x: route[0].x, y: sim.physics.groundHeight(route[0].x, route[0].z).y, z: route[0].z }, yaw: 0 });
    sim.add(p);
    components.spawnEnemies(sim, sim.level);
    for (let t = 0; t < 30; t++) sim.step(emptyInput(), FIXED_DT);
    const r = driveRoute(sim, p, route, { legTimeout: 20 });
    for (let t = 0; t < 120; t++) sim.step(emptyInput(), FIXED_DT);
    const ours = springs.filter((e) => e.groupId === A.group);
    console.log(`LEG1 AMBUSH walk (${off} m): ${route.length} road points (${route[0].x.toFixed(1)}, ${route[0].z.toFixed(1)}) → (${route[route.length - 1].x.toFixed(1)}, ${route[route.length - 1].z.toFixed(1)}), ${r.legs} legs (failure ${r.failure}); ambush events ${springs.map((e) => e.groupId).join(', ') || 'none'}; group ${A.group} sprung ${ours.length}×`);
    expect(ours).toHaveLength(1);
  });
});
