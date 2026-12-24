// PLAN-BAND PERF & POST-HOLDING (Lead aead858b / Perf 632be7f7):
//  1. At most ONE archer runs planBand in any single simulation step (shared ticket).
//  2. One planBand call is bounded (single-pass ray walk + planMaxProbes cap, no back-to-back ring+far in one step).
//  3. An archer with an authored post (watch / guardBox / fortId) does not search at all while she holds it.
import { describe, expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { archerSpawn, arena, at, flatLevel, solid } from './testkit';

describe('ArcherActor.planBand: per-step ticket, bounded probes, and posted archers', () => {
  it('6 awake archers on a 6-floor stacked tower of landings (30 s): never 2 archers planning in one step, bounded groundHeight probes per step', () => {
    const solids: Solid[] = [];
    const spawns = [];
    for (let f = 0; f < 6; f++) {
      const y = (f + 1) * 3.5;
      solids.push(solid(box3(-8, y - 0.3, 12, 8, y, 22)));
      // Free archers (no watch / guardBox) so all 6 actively plan bands on the stacked floors
      spawns.push(archerSpawn(100 + f, at(-4 + (f % 3) * 4, y, 17), Math.PI, { groupId: 50 }));
    }
    const L = flatLevel(solids);
    const w = arena(spawns, at(0, 0, 2), { level: L, player: 'stub' });
    w.alertAll();
    let maxPlanners = 0, totalPlans = 0, maxProbes = 0, probesThisStep = 0;
    const origGround = w.sim.physics.groundHeight.bind(w.sim.physics);
    w.sim.physics.groundHeight = (...args: Parameters<typeof origGround>) => {
      probesThisStep++;
      return origGround(...args);
    };
    const stepTimes: number[] = [];
    const prevSearches = w.archers.map((a) => a.debug().searches);
    for (let i = 0; i < 30 * 60; i++) {
      probesThisStep = 0;
      const t0 = performance.now();
      w.step();
      const dtMs = performance.now() - t0;
      if (i >= 60) stepTimes.push(dtMs);
      if (probesThisStep > maxProbes) maxProbes = probesThisStep;
      let plannedThisStep = 0;
      for (let k = 0; k < w.archers.length; k++) {
        const cur = w.archers[k].debug().searches;
        if (cur > prevSearches[k]) {
          plannedThisStep += cur - prevSearches[k];
          totalPlans += cur - prevSearches[k];
          prevSearches[k] = cur;
        }
      }
      if (plannedThisStep > maxPlanners) maxPlanners = plannedThisStep;
    }
    stepTimes.sort((a, b) => b - a);
    const p99 = stepTimes[Math.floor(stepTimes.length * 0.01)];
    console.log(`[planband] 6 awake archers on 6-floor tower (30 s): totalPlans=${totalPlans}, maxPlannersInOneStep=${maxPlanners}, maxGroundProbesInOneStep=${maxProbes}, top5=${stepTimes.slice(0, 5).map((x) => x.toFixed(2)).join(', ')} ms, p99=${p99.toFixed(2)} ms`);
    expect(totalPlans, 'unposted archers still plan').toBeGreaterThan(0);
    expect(maxPlanners, 'at most 1 archer plans in any single step').toBeLessThanOrEqual(1);
    expect(maxProbes, 'bounded groundHeight probes per step (no lockstep / unbounded ray walks)').toBeLessThanOrEqual(4000);
  }, 60_000);

  it('an archer with an authored post (watch, guardBox, or fortId), undisturbed, asks for 0 bands in 30 s', () => {
    const spawns = [
      archerSpawn(201, at(-6, 0, 18), Math.PI, { groupId: 61, watch: [at(-6, 1, 2)] }),
      archerSpawn(202, at(0, 0, 18), Math.PI, { groupId: 62, guardBox: box3(-3, -1, 15, 3, 5, 21) }),
      archerSpawn(203, at(6, 0, 18), Math.PI, { groupId: 63, fortId: 1 }),
    ];
    const w = arena(spawns, at(0, 0, 2), { level: flatLevel(), player: 'stub' });
    w.alertAll();
    for (let i = 0; i < 30 * 60; i++) {
      (w.player as unknown as { health: { heal(n: number): void } }).health.heal(9);
      w.step();
    }
    const counts = w.archers.map((a) => ({ id: a.id, searches: a.debug().searches }));
    console.log(`[planband] posted archers (30 s undisturbed): ${counts.map((c) => `#${c.id}=${c.searches}`).join(', ')}`);
    for (const c of counts) expect(c.searches, `posted archer #${c.id} never searches while holding post`).toBe(0);
  }, 60_000);

  it('an archer with a post who is struck off it plans normally once off her post', () => {
    const sp = archerSpawn(204, at(0, 0, 18), Math.PI, { groupId: 64, guardBox: box3(-6, -1, 12, 6, 5, 24) });
    const w = arena([sp], at(0, 0, 2), { level: flatLevel(), player: 'stub' });
    w.alertAll();
    w.run(1);
    expect(w.archers[0].debug().searches).toBe(0);
    // Knock/displace her 3 m off her post
    w.archers[0].pos.x += 3;
    w.run(3);
    expect(w.archers[0].debug().searches, 'plans once displaced off post').toBeGreaterThan(0);
  });

  it('mirror: a posted archer whose direct line is blocked searches within postRadius (2.5 m), finds a shot, and never leaves postRadius', () => {
    // Pillar at (0, 0, 14) blocks straight line from (0, 0, 18) to (0, 0, 2); stepping ~1.5 m sideways within postRadius opens a clear shot
    const pillar = solid(box3(-0.7, 0, 13.3, 0.7, 4, 14.7));
    const sp = archerSpawn(205, at(0, 0, 18), Math.PI, { groupId: 65, watch: [at(0, 1, 2)] });
    const w = arena([sp], at(0, 0, 2), { level: flatLevel([pillar]), player: 'stub' });
    w.alertAll();
    let maxFromPost = 0;
    for (let i = 0; i < 8 * 60; i++) {
      (w.player as unknown as { health: { heal(n: number): void } }).health.heal(9);
      w.step();
      const d = Math.hypot(w.archers[0].pos.x - 0, w.archers[0].pos.z - 18);
      if (d > maxFromPost) maxFromPost = d;
    }
    const draws = w.events('enemyTelegraph', (e) => e.enemyId === 205 && e.kind === 'shoot').length;
    console.log(`[planband] posted mirror (blocked direct line): searches=${w.archers[0].debug().searches}, draws=${draws}, maxFromPost=${maxFromPost.toFixed(2)} m`);
    expect(w.archers[0].debug().searches, 'searches when direct line is blocked').toBeGreaterThan(0);
    expect(draws, 'finds a shot by stepping within postRadius').toBeGreaterThan(0);
    expect(maxFromPost, 'never leaves postRadius (2.5 m)').toBeLessThanOrEqual(2.55);
  });
});
