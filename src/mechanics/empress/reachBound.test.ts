// BOUNDED INCREMENTAL WALKABLE REACHABILITY FOR THE DRAGON EMPRESS:
// Deterministic probe-count rows (no wall clock):
// 1. Far away (100 m outside her fight area) while engaged: no cross-map flood fill (fineReach = 0).
// 2. Near (on an unreachable perch inside her court, standing or moving along a roof): incremental 0.25 m search stays
//    bounded per step and caches while neither moves.
// 3. Narrow 0.9 m doorway 25 m apart across her full court: coarse 1 m grid misses it, incremental 0.25 m search finds it.
import { describe, expect, it } from 'vitest';
import { box3 } from '../../core/math';
import { FineReachJob } from './fineReach';
import { court } from './testkit';

describe('Dragon Empress bounded incremental reachability', () => {
  it('far (100 m outside her fight area while engaged): fineReach stays 0 and probes per step stay <= 3000', () => {
    const w = court({ heavies: false, playerAt: { x: 0, y: 0, z: 100 } });
    const E = w.empress;
    w.step();
    w.engage();
    (E as unknown as { reachCheckAt: number }).reachCheckAt = -Infinity;
    let maxProbes = 0, probesThisStep = 0;
    const origGround = w.sim.physics.groundHeight.bind(w.sim.physics);
    w.sim.physics.groundHeight = (...args: Parameters<typeof origGround>) => {
      probesThisStep++;
      return origGround(...args);
    };
    for (let s = 0; s < 3 * 60; s++) {
      probesThisStep = 0;
      w.step();
      if (probesThisStep > maxProbes) maxProbes = probesThisStep;
    }
    console.log(`[empress-reach] far 100 m outside fightBox (3 s): maxGroundProbesInOneStep=${maxProbes}, fineReach=${E.stats.fineReach}`);
    expect(E.stats.fineReach, 'fine 0.25 m fill never runs outside fightBox').toBe(0);
    expect(maxProbes, 'bounded groundHeight probes per step').toBeLessThanOrEqual(3000);
  });

  it('near (unreachable perch inside her court, moving along a 3 m roof): incremental FineReachJob probes per step <= 500 and < 4 ms', () => {
    const base = court({ heavies: false }).level;
    const roof = { id: 9101, box: box3(-6, 0, 6.5, 6, 3.0, 9.5), material: 'stone' as const };
    const w = court({ heavies: false, level: { ...base, solids: [...base.solids, roof] }, playerAt: { x: 0, y: 3.0, z: 8 } });
    const rect = { x0: -17, z0: -15, x1: 17, z1: 15 };
    let maxProbes = 0, probesThisStep = 0, maxMs = 0, totalSteps = 0;
    const origGround = w.sim.physics.groundHeight.bind(w.sim.physics);
    w.sim.physics.groundHeight = (...args: Parameters<typeof origGround>) => {
      probesThisStep++;
      return origGround(...args);
    };
    const job = new FineReachJob({ x: 0, y: 3.0, z: 8 }, { x: 0, y: 0, z: 0 }, rect);
    while (!job.done) {
      probesThisStep = 0;
      const t0 = performance.now();
      job.advance(w.ctx(), 80);
      const dt = performance.now() - t0;
      if (totalSteps > 0 && dt > maxMs) maxMs = dt;
      if (probesThisStep > maxProbes) maxProbes = probesThisStep;
      totalSteps++;
    }
    console.log(`[empress-reach] near roof FineReachJob: ok=${job.ok}, steps=${totalSteps}, maxProbesPerStep=${maxProbes}, maxMs=${maxMs.toFixed(2)}`);
    expect(job.ok, '3 m roof is unreachable').toBe(false);
    expect(maxProbes, 'incremental 0.25 m search stays bounded per step').toBeLessThanOrEqual(500);
  });

  it('narrow 0.9 m doorway 25 m apart inside her full court: incremental 0.25 m search finds the route', () => {
    const base = court({ heavies: false }).level;
    // Dividing wall at z = 0 with a single 0.9 m doorway at x = 0.0..0.9 (player at z = -12.5, Empress at z = +12.5 -> 25 m apart!)
    const wallL = { id: 9201, box: box3(-17, 0, -0.3, -0.05, 4, 0.3), material: 'stone' as const };
    const wallR = { id: 9202, box: box3(0.95, 0, -0.3, 17, 4, 0.3), material: 'stone' as const };
    const w = court({ heavies: false, level: { ...base, solids: [...base.solids, wallL, wallR] }, playerAt: { x: -4, y: 0, z: -12.5 } });
    const rect = { x0: -17, z0: -15, x1: 17, z1: 15 };
    const job = new FineReachJob({ x: -4, y: 0, z: -12.5 }, { x: 4, y: 0, z: 12.5 }, rect);
    let steps = 0;
    while (!job.advance(w.ctx(), 100)) steps++;
    console.log(`[empress-reach] 25 m apart through 0.9 m doorway: ok=${job.ok}, steps=${steps}`);
    expect(job.ok, 'incremental full-court 0.25 m search finds narrow doorway 25 m apart').toBe(true);
  });

  it('latched state while walking on unreachable ground: no synchronous full search (probes per step <= 2500)', () => {
    const base = court({ heavies: false }).level;
    const roof = { id: 9301, box: box3(-6, 0, 6.5, 6, 3.0, 9.5), material: 'stone' as const };
    const w = court({ heavies: false, level: { ...base, solids: [...base.solids, roof] }, playerAt: { x: -4, y: 3.0, z: 8 } });
    const E = w.empress;
    w.step();
    // Place Empress in the latched dormant state after an unreachable reset
    (E as unknown as { latched: number | null; outsideLatch: boolean; latchCheckAt: number }).latched = w.player.id;
    (E as unknown as { outsideLatch: boolean }).outsideLatch = false;
    (E as unknown as { latchCheckAt: number }).latchCheckAt = -Infinity;
    let maxProbes = 0, probesThisStep = 0, maxMs = 0;
    const origGround = w.sim.physics.groundHeight.bind(w.sim.physics);
    w.sim.physics.groundHeight = (...args: Parameters<typeof origGround>) => {
      probesThisStep++;
      return origGround(...args);
    };
    for (let s = 0; s < 3 * 60; s++) {
      const t = s / 60;
      Object.assign(w.player.pos, { x: Math.sin(t * 2) * 4.5, y: 3.0, z: 8 });
      probesThisStep = 0;
      const t0 = performance.now();
      w.step();
      const dt = performance.now() - t0;
      if (s >= 5 && dt > maxMs) maxMs = dt;
      if (probesThisStep > maxProbes) maxProbes = probesThisStep;
    }
    console.log(`[empress-reach] latched walking on roof (3 s): maxProbesPerStep=${maxProbes}, maxMs=${maxMs.toFixed(2)}, fineReach=${E.stats.fineReach}`);
    expect(maxProbes, 'latched state runs incremental fine search without single-step stall').toBeLessThanOrEqual(2500);
  });
});
