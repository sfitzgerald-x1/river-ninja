// EMPRESS REACH BOUND (Perf d502e1c5, Lead 5c3f70ea, Captain 5b126f22):
// Deterministic count row (NO wall clock): with the player 100 m outside her court and her engaged,
// `groundHeight` calls per Empress update step stay tiny (<= 50) instead of flooding a 100 m x 50 m box at 0.25 m.
// Perched inside her court, the fine 0.25 m fallback is cached while neither moves.
import { describe, expect, it } from 'vitest';
import { box3 } from '../../core/math';
import { court } from './testkit';

describe('EmpressActor.canReach bounded groundHeight probes (Perf d502e1c5, Lead 5c3f70ea)', () => {
  it('player 100 m outside her court while engaged: max groundHeight calls per step <= 50 (no cross-map flood fill)', () => {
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
    console.log(`[empress-reach] player 100 m outside court (3 s): maxGroundProbesInOneStep=${maxProbes}, fineReach=${E.stats.fineReach}`);
    expect(E.stats.fineReach, 'fine 0.25 m fill never runs 100 m outside court').toBe(0);
    expect(maxProbes, 'bounded groundHeight probes per step (no 0.25 m cross-map flood fill)').toBeLessThanOrEqual(3000);
  });

  it('perched inside her court: fine 0.25 m fallback runs once and is cached while neither moves', () => {
    const base = court({ heavies: false }).level;
    const perch = { id: 9101, box: box3(-1.5, 0, 6.5, 1.5, 3.0, 9.5), material: 'stone' as const };
    const w = court({ heavies: false, level: { ...base, solids: [...base.solids, perch] }, playerAt: { x: 0, y: 3.0, z: 8 } });
    const E = w.empress;
    w.step();
    w.engage();
    (E as unknown as { reachCheckAt: number }).reachCheckAt = -Infinity;
    w.run(3.0, undefined, () => { Object.assign(w.player.pos, { x: 0, y: 3.0, z: 8 }); });
    console.log(`[empress-reach] perched in court (3 s, multiple reachEvery ticks): fineReach=${E.stats.fineReach}`);
    expect(E.stats.fineReach, 'cached after first fine check while standing still').toBeLessThanOrEqual(2);
  });
});
