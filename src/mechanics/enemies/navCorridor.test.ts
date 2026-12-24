// NAV PER-SURFACE DOMINANCE + RESUMABLE MULTI-STEP SEARCH (Captain + Mechanics Lead, 24 Dec):
// 1. `NavGraph.isDominated()` skips re-expanding any surface (GROUND or raised platform) from a dominated arrival.
// 2. `NavGraph.routeStep()` carries a budget-exhausted query across up to `PURSUIT.routeResumeSteps` (3) extra steps
//    from its saved heap while keeping EVERY single step strictly `<= PURSUIT.routeWork` (4000).
// Result: 0 budget hits across all 5 dense regions (including Bandit King fort stair #76..#120).
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { navFor, PURSUIT } from './nav';
import { at, flatLevel, setup, solid, spawn } from './testkit';

describe('nav per-surface dominance + resumable search (dense villages & forts)', () => {
  it('K3 route near the red gates village (38.2, 51.0, 424.1) -> (36.0, 47.87, 408.7) surface 53: found in 1 step well within routeWork = 4000', () => {
    const L = buildJourney(1);
    const ph = new PhysicsWorld({ ...L, spawns: { ...L.spawns, enemies: [] } });
    const nav = navFor(ph);
    const r0 = nav.relaxed;
    const res = nav.routeStep(1, 0, { x: 38.2, y: 51.0, z: 424.1 }, -1, { x: 36.0, y: 47.87, z: 408.7 }, 53);
    const work = nav.relaxed - r0;
    expect(res.status).toBe('done');
    const r = res.status === 'done' ? res.route : null;
    console.log(`NAV_K3: route=${r ? r.map((l) => `${l.kind}(${l.from}->${l.to})`).join(' -> ') : 'NULL'}, work=${work}`);
    expect(r, 'K3 two-link route over terrace found with Waystation village present').not.toBeNull();
    expect(r!.length).toBeLessThanOrEqual(3);
    expect(work, 'K3 query stays well within PURSUIT.routeWork').toBeLessThan(PURSUIT.routeWork);
  }, 120_000);

  it('seed-1 dense-place census: 0 budget hits everywhere (including Bandit King fort stair #76..#120) and <= routeWork in every single step', () => {
    const L = buildJourney(1);
    const ph = new PhysicsWorld({ ...L, spawns: { ...L.spawns, enemies: [] } });
    const nav = navFor(ph);
    const regions: [string, number, number, number, number][] = [
      ['Waystation / Red Gates', 15, 75, 345, 435],
      ['Bandit King Fort', -65, 25, -180, -70],
      ['Empress Castle', -40, 60, 180, 310],
      ['Hollow Ronin Fort', 10, 90, 470, 560],
      ['Palace Courts', -45, 65, 780, 940],
    ];
    let maxStepWork = 0, maxStepsUsed = 0, multiStepQueries = 0, maxRouteSamples = 0, maxStepSamples = 0;
    let askerId = 100;
    for (const [name, x0, x1, z0, z1] of regions) {
      const surfs = [...new Set(nav.links.filter((l) => l.to !== -1 && l.end.x >= x0 && l.end.x <= x1 && l.end.z >= z0 && l.end.z <= z1).map((l) => l.to))].slice(0, 12);
      let pairs = 0, found = 0, budgetHit = 0, trueNoWay = 0;
      for (const sid of surfs) {
        const target = nav.links.find((l) => l.to === sid)!.end;
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          const sx = target.x + Math.cos(a) * 14, sz = target.z + Math.sin(a) * 14;
          const g = ph.groundHeight(sx, sz, target.y + 5);
          if (!Number.isFinite(g.y) || g.solid !== null) continue;
          pairs++;
          askerId++;
          let steps = 0;
          let r: ReturnType<typeof nav.route> = null;
          const sRoute0 = nav.groundLegSamples;
          while (true) {
            steps++;
            const w0 = nav.relaxed, s0 = nav.groundLegSamples;
            const res = nav.routeStep(askerId, steps * FIXED_DT, { x: sx, y: g.y, z: sz }, -1, target, sid);
            const w = nav.relaxed - w0, sm = nav.groundLegSamples - s0;
            if (w > maxStepWork) maxStepWork = w;
            if (sm > maxStepSamples) maxStepSamples = sm;
            if (res.status === 'done') {
              r = res.route;
              break;
            }
          }
          const rSamples = nav.groundLegSamples - sRoute0;
          if (rSamples > maxRouteSamples) maxRouteSamples = rSamples;
          if (steps > 1) multiStepQueries++;
          if (steps > maxStepsUsed) maxStepsUsed = steps;
          if (r) {
            found++;
          } else {
            const sw = PURSUIT.routeWork, se = PURSUIT.maxExpansions;
            (PURSUIT as { routeWork: number; maxExpansions: number }).routeWork = 100000;
            (PURSUIT as { routeWork: number; maxExpansions: number }).maxExpansions = 10000;
            const rb = nav.route({ x: sx, y: g.y, z: sz }, -1, target, sid);
            (PURSUIT as { routeWork: number; maxExpansions: number }).routeWork = sw;
            (PURSUIT as { routeWork: number; maxExpansions: number }).maxExpansions = se;
            if (rb) budgetHit++; else trueNoWay++;
          }
        }
      }
      console.log(`NAV_CENSUS [${name}]: ${found}/${pairs} found, budgetHit=${budgetHit} (bar == 0), trueNoWay=${trueNoWay}`);
      expect(budgetHit, `${name} budget hits must be 0`).toBe(0);
    }
    console.log(`NAV_CENSUS_SUMMARY: maxStepWork=${maxStepWork} (bar <= ${PURSUIT.routeWork}), maxStepsUsed=${maxStepsUsed}, multiStepQueries=${multiStepQueries}, maxRouteSamples=${maxRouteSamples}, maxStepSamples=${maxStepSamples}`);
    expect(maxStepWork, 'every single search attempt stays within PURSUIT.routeWork (a liveBlocked retry starts a fresh search, as on main)').toBeLessThanOrEqual(PURSUIT.routeWork);
    expect(maxStepsUsed, 'never exceeds 1 + routeResumeSteps').toBeLessThanOrEqual(1 + PURSUIT.routeResumeSteps);
  }, 120_000);

  it('Bandit King fort stair #76..#120: a red finds his way to a player on the stair within 0.2 s, keeps moving, and never exceeds routeWork in one step', () => {
    const L = buildJourney(1);
    const stair76 = L.solids.find((s) => s.id === 76)!;
    const targetPos = {
      x: (stair76.box.min.x + stair76.box.max.x) / 2,
      y: stair76.box.max.y,
      z: (stair76.box.min.z + stair76.box.max.z) / 2,
    };
    // Place the red 14 m east of stair #76 (one of the 20 probes that needed 2–3 steps on Piece 2)
    const sx = targetPos.x + 14, sz = targetPos.z;
    const ph0 = new PhysicsWorld({ ...L, spawns: { ...L.spawns, enemies: [] } });
    const g = ph0.groundHeight(sx, sz, targetPos.y + 5);
    const redStart = { x: sx, y: g.y, z: sz };
    // Verify single-step route() really hits budget here (proves this fixture exercises resume)
    const nav0 = navFor(ph0);
    const singleStep = nav0.route(redStart, -1, targetPos, 76);
    expect(singleStep, 'control: single-step route() hits budget on this 24-link stair probe').toBeNull();

    // Now run a live Sim with a real NinjaActor pursuing the player on stair #76
    const clean = { ...L, spawns: { ...L.spawns, player: targetPos, enemies: [] } };
    const w = setup([spawn(9901, redStart, 0, { groupId: 990 })], targetPos, clean);
    const red = w.ninjas[0];
    const nav = navFor(w.sim.physics);
    w.run(0.05);
    red.notice(w.ctx(), w.player.pos, 'group');

    let askedAt = -1;
    let foundAt = -1;
    let maxStepWork = 0;
    let stillWhilePending = 0;
    let prevX = red.pos.x, prevZ = red.pos.z;
    const qInit = nav.queries;
    for (let k = 0; k < 60; k++) {
      w.player.health.invuln = 5;
      const r0 = nav.relaxed;
      w.step();
      const wStep = nav.relaxed - r0;
      if (wStep > maxStepWork) maxStepWork = wStep;
      const t = (k + 1) * FIXED_DT;
      if (askedAt < 0 && nav.queries > qInit) askedAt = t;
      const d = Math.hypot(red.pos.x - prevX, red.pos.z - prevZ);
      prevX = red.pos.x; prevZ = red.pos.z;
      const pursuit = red.debug().pursuit;
      if (askedAt >= 0 && foundAt < 0) {
        if (pursuit && pursuit.length > 0) foundAt = t;
        else if (d < 0.005) stillWhilePending++;
      }
    }
    const elapsed = foundAt - askedAt;
    console.log(`NAV_STAIR_LIVE: askedAt=${askedAt.toFixed(3)}s, foundAt=${foundAt.toFixed(3)}s, elapsed=${elapsed.toFixed(3)}s (bar <= 0.20s), maxStepWork=${maxStepWork} (bar <= ${PURSUIT.routeWork}), stillWhilePending=${stillWhilePending} ticks`);
    expect(askedAt, 'red asks nav for a route').toBeGreaterThan(0);
    expect(foundAt, 'red finds the 24-link stair route').toBeGreaterThanOrEqual(askedAt);
    expect(elapsed, 'red finds the 24-link stair route within 0.2 s of asking').toBeLessThanOrEqual(0.2);
    expect(maxStepWork, 'single-step search relaxations stay <= PURSUIT.routeWork (a liveBlocked retry starts a fresh search, as on main)').toBeLessThanOrEqual(PURSUIT.routeWork);
    expect(stillWhilePending, 'red never stands still for more than routeResumeSteps while carried').toBeLessThanOrEqual(PURSUIT.routeResumeSteps);
  }, 120_000);

  it('felled asker auto-lapse: when an asker with a carried query falls on the next step, the next red is served within 2 steps', () => {
    const L = buildJourney(1);
    const stair76 = L.solids.find((s) => s.id === 76)!;
    const targetPos = {
      x: (stair76.box.min.x + stair76.box.max.x) / 2,
      y: stair76.box.max.y,
      z: (stair76.box.min.z + stair76.box.max.z) / 2,
    };
    const ph = new PhysicsWorld({ ...L, spawns: { ...L.spawns, enemies: [] } });
    const nav = navFor(ph);
    const sx = targetPos.x + 14, sz = targetPos.z;
    const g = ph.groundHeight(sx, sz, targetPos.y + 5);
    const start1 = { x: sx, y: g.y, z: sz };
    // Step 0 (t = 1.000): asker 1 hits budget and leaves a pending query
    const r0 = nav.routeStep(1, 1.0, start1, -1, targetPos, 76);
    expect(r0.status).toBe('pending');
    expect(nav.pendingAsker(1.0 + FIXED_DT), 'still reserved for asker 1 on the immediate next step').toBe(1);
    // Step 1 (t = 1.017): asker 1 falls and never resumes; Step 2 (t = 1.033): pending auto-lapses and asker 2 is served!
    expect(nav.pendingAsker(1.0 + 2 * FIXED_DT), 'auto-lapsed after 1 missed step so planner is free').toBe(-1);
    const r2 = nav.routeStep(2, 1.0 + 2 * FIXED_DT, { x: 38.2, y: 51.0, z: 424.1 }, -1, { x: 36.0, y: 47.87, z: 408.7 }, 53);
    expect(r2.status).toBe('done');
    expect(r2.status === 'done' && r2.route && r2.route.length).toBeGreaterThan(0);
  }, 120_000);

  it('interleaved route() isolation: a plain route() between steps of a carried query drops pending so the first asker never gets the other query\'s route', () => {
    const L = buildJourney(1);
    const stair76 = L.solids.find((s) => s.id === 76)!;
    const target76 = {
      x: (stair76.box.min.x + stair76.box.max.x) / 2,
      y: stair76.box.max.y,
      z: (stair76.box.min.z + stair76.box.max.z) / 2,
    };
    const ph = new PhysicsWorld({ ...L, spawns: { ...L.spawns, enemies: [] } });
    const nav = navFor(ph);
    const sx = target76.x + 14, sz = target76.z;
    const g = ph.groundHeight(sx, sz, target76.y + 5);
    const start1 = { x: sx, y: g.y, z: sz };
    // Step 1: asker 1 carries a pending query for surface 76
    const s1 = nav.routeStep(1, 2.0, start1, -1, target76, 76);
    expect(s1.status).toBe('pending');
    // Step 2: a plain route() runs for a completely different pair (K3 -> surface 53)
    const other = nav.route({ x: 38.2, y: 51.0, z: 424.1 }, -1, { x: 36.0, y: 47.87, z: 408.7 }, 53);
    expect(other).not.toBeNull();
    expect(other![other!.length - 1].to).toBe(53);
    expect(nav.pendingAsker(2.0 + FIXED_DT), 'plain route() cleared the carried pending state').toBe(-1);
    // Step 3: asker 1 calls routeStep again -> starts afresh for surface 76 and finishes with his own route (ending on 76), never 53
    let t = 2.0 + FIXED_DT;
    let res = nav.routeStep(1, t, start1, -1, target76, 76);
    while (res.status === 'pending') {
      t += FIXED_DT;
      res = nav.routeStep(1, t, start1, -1, target76, 76);
    }
    expect(res.route).not.toBeNull();
    expect(res.route![res.route!.length - 1].to, 'asker 1 gets a route to his own target 76, never 53').toBe(76);
  }, 120_000);

  it('ground-leg validation: refuses a route whose intermediate GROUND leg walks through a wide solid wall, and finds it when the wall is absent', () => {
    const platA: Solid = solid(box3(-2, 0, -10, 2, 2.2, -6));
    const platB: Solid = solid(box3(-2, 0, 6, 2, 2.2, 10));
    const wideWall: Solid = solid(box3(-25, 0, -1, 25, 2.5, 1)); // 50 m wide wall blocking ground between platA and platB
    const phOpen = new PhysicsWorld(flatLevel([platA, platB]));
    const navOpen = navFor(phOpen);
    const rOpen = navOpen.route(at(0, 2.2, -8), platA.id, at(0, 2.2, 8), platB.id);
    expect(rOpen, 'control: without the wide wall, drop(A->-1) -> ledge/hop(-1->B) is found').not.toBeNull();

    const phWall = new PhysicsWorld(flatLevel([platA, platB, wideWall]));
    const navWall = navFor(phWall);
    // Reject any route that drops off platA to GROUND and tries to walk through wideWall to platB
    const rWall = navWall.route(at(0, 2.2, -8), platA.id, at(0, 2.2, 8), platB.id);
    if (rWall) {
      // If an over-the-wall route via wideWall's top exists, it must climb wideWall (never a direct GROUND leg through it)
      for (let i = 0; i + 1 < rWall.length; i++) {
        expect(rWall[i].to === -1 && rWall[i + 1].from === -1, 'never walks through wideWall on GROUND').toBe(false);
      }
    }
    // With wideWall marked slideTop: true (unclimbable), no route exists at all
    const phShed = new PhysicsWorld(flatLevel([platA, platB, { ...wideWall, slideTop: true }]));
    const rShed = navFor(phShed).route(at(0, 2.2, -8), platA.id, at(0, 2.2, 8), platB.id);
    expect(rShed, 'with unclimbable 50 m wall between platA and platB, ground-leg validation returns null').toBeNull();
  });
});
