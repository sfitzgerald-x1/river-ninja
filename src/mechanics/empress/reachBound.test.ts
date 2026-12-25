// BOUNDED INCREMENTAL WALKABLE REACHABILITY FOR THE DRAGON EMPRESS:
// Deterministic probe-count & equivalence rows (no wall clock assertions):
// 1. Far away (100 m outside her fight area) while engaged: no cross-map flood fill (fineReach = 0).
// 2. Near (unreachable perch inside her court): incremental 0.25 m A* stays bounded per step.
// 3. Narrow 0.9 m doorway 25 m apart across her full court: incremental 0.25 m A* finds the route.
// 4. Latched dormant state walking on unreachable ground: incremental search stays bounded per step.
// 5. Equivalence on seed 1's real Dragon Empress lantern court: 1,000 pairs (10 diverse sources × 100 targets) match
//    `fireReachFrom(..., { cell: 0.25, ignoreFire: true })` 100 %.
// 6. Running to and fro for 10 s along a long unreachable wall-walk: running job finishes and marks unreachable <= 1 s.
// 7. Latched after perch → leaves fight area → re-enters through the door: unlatches within one check.
import { describe, expect, it } from 'vitest';
import { box3, Rng, type Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { fireReachFrom } from '../shared/firepath';
import { EMPRESS } from '../shared/tuning';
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

  it('near (unreachable perch inside her court): incremental FineReachJob probes per step <= 500', () => {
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
    const wallL = { id: 9201, box: box3(-17, 0, -0.3, -0.05, 4, 0.3), material: 'stone' as const };
    const wallR = { id: 9202, box: box3(0.95, 0, -0.3, 17, 4, 0.3), material: 'stone' as const };
    const w = court({ heavies: false, level: { ...base, solids: [...base.solids, wallL, wallR] }, playerAt: { x: -4, y: 0, z: -12.5 } });
    const rect = { x0: -17, z0: -15, x1: 17, z1: 15 };
    const job = new FineReachJob({ x: -4, y: 0, z: -12.5 }, { x: 4, y: 0, z: 12.5 }, rect);
    let steps = 0;
    while (!job.advance(w.ctx(), 80)) steps++;
    console.log(`[empress-reach] 25 m apart through 0.9 m doorway: ok=${job.ok}, steps=${steps}`);
    expect(job.ok, 'incremental full-court 0.25 m search finds narrow doorway 25 m apart').toBe(true);
  });

  it('latched state while walking on unreachable ground: no synchronous full search (probes per step <= 2500)', () => {
    const base = court({ heavies: false }).level;
    const roof = { id: 9301, box: box3(-6, 0, 6.5, 6, 3.0, 9.5), material: 'stone' as const };
    const w = court({ heavies: false, level: { ...base, solids: [...base.solids, roof] }, playerAt: { x: -4, y: 3.0, z: 8 } });
    const E = w.empress;
    w.step();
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

  it('equivalence on seed 1 real Dragon Empress lantern court: 1,000 pairs match fireReachFrom(..., cell 0.25) 100 %', { timeout: 120_000 }, () => {
    const L = buildJourney(1);
    const fort = L.forts.find((f) => f.id === 2)!;
    const c = fort.courtyard;
    const rect = { x0: c.min.x, z0: c.min.z, x1: c.max.x, z1: c.max.z };
    const w = court({ heavies: false, level: L, playerAt: { x: -20, y: 30, z: 238 } });
    const ctx = w.ctx();
    const rng = new Rng(1337);
    // 10 diverse sources: floor centre, pillar feet, plinth perches, near gates/edges
    const sources: Vec3[] = [
      { x: -20, y: 30, z: 238 },
      { x: -34.3, y: 34.2, z: 225.8 },
      { x: -28.8, y: 34.2, z: 225.8 },
      { x: -13.3, y: 34.2, z: 222.8 },
      { x: -7.8, y: 34.2, z: 222.8 },
      { x: -20, y: 30, z: 225 },
      { x: -20, y: 30, z: 249 },
      { x: -32, y: 30, z: 238 },
      { x: -8, y: 30, z: 238 },
      { x: -14, y: 30, z: 232 },
    ];
    let pairs = 0, mismatches = 0, trues = 0, falses = 0;
    for (const a of sources) {
      const flood = fireReachFrom(ctx, a, { rect, cell: 0.25, ignoreFire: true });
      for (let t = 0; t < 100; t++) {
        const bx = c.min.x + 1 + rng.next() * (c.max.x - c.min.x - 2);
        const bz = c.min.z + 1 + rng.next() * (c.max.z - c.min.z - 2);
        const by = ctx.physics.groundHeight(bx, bz, c.max.y).y;
        const b: Vec3 = { x: bx, y: Number.isFinite(by) ? by : 30, z: bz };
        const ref = flood.reaches(b);
        const job = new FineReachJob(a, b, rect);
        while (!job.advance(ctx, 200)) { /* run to exhaustion */ }
        pairs++;
        if (ref) trues++; else falses++;
        if (job.ok !== ref) mismatches++;
      }
    }
    console.log(`[empress-reach] seed 1 lantern court equivalence: pairs=${pairs} (true=${trues}, false=${falses}), mismatches=${mismatches}`);
    expect(mismatches, 'FineReachJob matches fireReachFrom(cell 0.25) on every pair').toBe(0);
  });

  it('running to and fro for 10 s along a 28 m bank across deep water: marks unreachable within 1 s (never reset forever)', () => {
    const w = court({ heavies: false, playerAt: { x: -10, y: 0, z: -11.5 } });
    w.level.zones.push({ id: 9401, kind: 'deepWater', box: box3(-17, -2, -4, 17, 0.5, 4) });
    const E = w.empress;
    w.step();
    w.engage();
    (E as unknown as { reachCheckAt: number }).reachCheckAt = -Infinity;
    let firstUnreachAt = Infinity;
    for (let s = 0; s < 10 * 60; s++) {
      const t = s / 60;
      Object.assign(w.player.pos, { x: Math.sin(t * 1.4) * 12, y: 0, z: -11.5 });
      w.step();
      if (!(E as unknown as { reachable: boolean }).reachable && firstUnreachAt === Infinity) firstUnreachAt = t;
    }
    const unreachT = (E as unknown as { unreachT: number }).unreachT;
    console.log(`[empress-reach] 10 s running on 28 m bank across deep water: firstUnreachAt=${firstUnreachAt.toFixed(2)}s, unreachT=${unreachT.toFixed(2)}s`);
    expect(firstUnreachAt, 'marks unreachable promptly despite continuous movement').toBeLessThanOrEqual(1.0);
    expect(unreachT, 'unreachT advances cleanly').toBeGreaterThanOrEqual(8.5);
  });

  it('latched on perch -> leaves fight area -> walks back in through the door: unlatches within one check', () => {
    const w = court({ heavies: false, playerAt: { x: 0, y: 0, z: 5 } });
    const E = w.empress;
    w.step();
    (E as unknown as { latched: number | null; outsideLatch: boolean; latchCheckAt: number }).latched = w.player.id;
    (E as unknown as { outsideLatch: boolean }).outsideLatch = false;
    (E as unknown as { latchCheckAt: number }).latchCheckAt = -Infinity;
    // Step outside her fight area for 1 s
    Object.assign(w.player.pos, { x: 0, y: 0, z: 45 });
    w.run(1.0);
    // Walk back inside her court through the door
    Object.assign(w.player.pos, { x: 0, y: 0, z: 8 });
    const tEnter = w.sim.time;
    let unlatchedAt = Infinity;
    for (let s = 0; s < 2 * 60; s++) {
      w.step();
      if ((E as unknown as { latched: number | null }).latched === null && unlatchedAt === Infinity) unlatchedAt = w.sim.time - tEnter;
    }
    console.log(`[empress-reach] latch leave -> re-enter: unlatchedAfter=${unlatchedAt.toFixed(2)}s (reachEvery=${EMPRESS.unreach.reachEvery}s)`);
    expect(unlatchedAt, 'unlatches within one reachEvery check of re-entering').toBeLessThanOrEqual(EMPRESS.unreach.reachEvery + 0.05);
  });
});
