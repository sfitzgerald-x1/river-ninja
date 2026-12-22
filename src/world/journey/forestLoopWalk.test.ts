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
import { FOREST_HUNT_ON } from './forestHunt';
// (the old forest loop's own checks: run with the hunters' forest OFF — the loop as built, before the forest replaces it)
FOREST_HUNT_ON.on = false;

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
    // (EVERY forest ambush group — F1 and F2 too: a walker's run-in crosses F2's trigger, and with the white assassins'
    // pursuit a pursuing group holds every other road trigger — one pursuit at a time, by design)
    const allForest = [...leg4.squads.filter((s) => s.key === 'F1' || s.key === 'F2'), ...squads].map(groupOf);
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
          const others = new Set(allForest.filter((g) => g !== forestGroups[k]));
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
          expect(springs.filter((e) => allForest.includes(e.groupId) && e.groupId !== forestGroups[k])).toHaveLength(0);
        });
    // THE DESIGNED BEHAVIOUR (one pursuit at a time — the white assassins' contract #406): a walker who never fights springs
    // F2, then walks on through F3's trigger. Holds with and without the pursuit code: at F3's threshold, if a living F2
    // member is PURSUING (the pursuit's own state), F3 must NOT spring while it does; if not (main's leashed code), F3
    // springs once. The walker cannot be hit (a non-fighter who never dies).
    it(`seed ${seed}: one pursuit at a time — a walker who never fights springs F2; while F2 pursues, F3 does not spring (leashed: F3 springs once)`, T, () => {
      const f2 = leg4.squads.find((s) => s.key === 'F2')!;
      const f3 = squads[0];
      const g2 = groupOf(f2);
      const g3 = groupOf(f3);
      const at2 = f2.members[0].ambush!.at;
      const at3 = f3.members[0].ambush!.at;
      const nearest = (p: { x: number; z: number }) => road.reduce((b, q, i) => (Math.hypot(q.x - p.x, q.z - p.z) < Math.hypot(road[b].x - p.x, road[b].z - p.z) ? i : b), 0);
      const arc = (i: number, j: number) => { let d = 0; for (let n = Math.min(i, j); n < Math.max(i, j); n++) d += Math.hypot(road[n + 1].x - road[n].x, road[n + 1].z - road[n].z); return d; };
      const k2 = nearest(at2);
      const k3 = nearest(at3);
      let i0 = k2; while (i0 > 0 && arc(i0, k2) < 25) i0--;
      let i1 = k3; while (i1 < road.length - 1 && arc(k3, i1) < 20) i1++;
      // (the road densified to 1 m, so the walk can stop just short of F3's trigger)
      const dense: { x: number; z: number }[] = [];
      for (let n = i0; n < i1; n++) {
        const a = road[n], b = road[n + 1];
        const m = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z)));
        for (let i = 0; i < m; i++) dense.push({ x: a.x + ((b.x - a.x) * i) / m, z: a.z + ((b.z - a.z) * i) / m });
      }
      dense.push({ x: road[i1].x, z: road[i1].z });
      const stop = dense.findIndex((q) => Math.hypot(q.x - at3.x, q.z - at3.z) < f3.members[0].ambush!.radius + 3);
      const lv: Level = structuredClone(L);
      const others = new Set(allForest.filter((g) => g !== g2 && g !== g3));
      lv.spawns.enemies = lv.spawns.enemies.filter((e) => !others.has(e.groupId));
      const sim = new Sim(lv);
      const springs: { groupId: number }[] = [];
      sim.events.on('ambush', (e) => springs.push(e));
      const p = createPlayer({ spawn: { x: dense[0].x, y: sim.physics.groundHeight(dense[0].x, dense[0].z).y, z: dense[0].z }, yaw: 0 });
      (p as unknown as { receiveHit: () => unknown }).receiveHit = () => ({ applied: false, damage: 0, killed: false });
      sim.add(p);
      components.spawnEnemies(sim, sim.level);
      for (let t = 0; t < 30; t++) sim.step(emptyInput(), FIXED_DT);
      const r1 = driveRoute(sim, p, dense.slice(0, Math.max(2, stop)), { legTimeout: 20 });
      const f2Alive = sim.actors.filter((a) => (a as unknown as { groupId?: number }).groupId === g2 && a.alive());
      // (the pursuit's own state — `pursuingNow` on a phantom of the pursuit code, read the way its pursuit.test reads it;
      // absent without that code, so the row takes the leashed branch: a distance cannot tell them apart — a leashed
      // phantom roams 30 m from its post, a post stands up to 19 m from its trigger)
      const pursuing = f2Alive.some((a) => (a as unknown as { pursuingNow?: boolean }).pursuingNow === true);
      const far = Math.max(0, ...f2Alive.map((a) => Math.hypot(a.pos.x - at2.x, a.pos.z - at2.z)));
      const r2 = driveRoute(sim, p, dense.slice(Math.max(1, stop - 1)), { legTimeout: 20 });
      for (let t = 0; t < 120; t++) sim.step(emptyInput(), FIXED_DT);
      const s2 = springs.filter((e) => e.groupId === g2).length;
      const s3 = springs.filter((e) => e.groupId === g3).length;
      console.log(`FOREST LOOP WALK seed ${seed} one-pursuit: F2 (group ${g2}) sprung ${s2}×; at F3's threshold ${f2Alive.length} F2 alive, ${pursuing ? 'PURSUING' : 'not pursuing'} (farthest ${far.toFixed(1)} m from its trigger); F3 (group ${g3}) sprung ${s3}×; legs ${r1.legs} + ${r2.legs} (failures ${r1.failure} / ${r2.failure})`);
      expect(s2).toBe(1);
      expect(s3).toBe(pursuing ? 0 : 1);
    });
  }
});
