// THE VALIDATORS' REACH TABLE (the lead's ruling (a), rn/world-reach-table): containment takes the larger of the shared
// table (best of 400; `MOTOR_REACH.air` without Phase, `.airPhase` with it, mirrored in src/world/airReach.ts) and the
// movement coder's fixture (rn/movement-maze-fixtures @ 15c9633e, NEVER distances). Phase applies north of the Hollow
// Ronin's fort (fort 3) on both layouts: leg 4 on the journey; after his bell on today's layout.
import { describe, expect, it } from 'vitest';
import { airReach, airReachPhase, fixtureNever, lipContain, lipReach, lipReachPhase } from '../airReach';
import { buildAscent } from './build';
import { airAcross, phaseZ, REACH } from './closure';
import { buildJourney } from './journey';

describe('the reach table', () => {
  it('WITHOUT Phase the closure reach is exactly the old one (legs 1–3 cannot move): the fixture never exceeds the shared table × the slack', () => {
    for (let r10 = -120; r10 <= 45; r10++) {
      const rise = r10 / 10;
      for (const onto of ['solid', 'terrain'] as const)
        for (const run of [0, 0.5, 2, 14]) {
          const ru = run >= REACH.runMin ? 14 : 0;
          expect(airAcross(run, rise, onto, false)).toBe(airReach(ru, Math.min(rise, REACH.airRise), onto, 'max') * REACH.slack);
        }
    }
  });
  it('WITH Phase the closure reach is at least the shared Phase row and the fixture, × the slack where the shared row governs', () => {
    for (let r10 = -120; r10 <= 40; r10++) {
      const rise = r10 / 10;
      for (const onto of ['solid', 'terrain'] as const) {
        const a = airAcross(14, rise, onto, true);
        expect(a).toBeGreaterThanOrEqual(airReachPhase(Math.min(rise, REACH.airRise), onto, 'max') * REACH.slack - 1e-9);
        expect(a).toBeGreaterThanOrEqual(airAcross(14, rise, onto, false) - 1e-9);
        if (onto === 'solid') expect(a).toBeGreaterThanOrEqual(fixtureNever(Math.min(rise, REACH.airRise), true) - 1e-9);
      }
    }
    expect(airAcross(14, 0, 'solid', true)).toBeCloseTo(34.99 * 1.05, 2);
  });
  it('the containment lip is the shared lip (and with Phase its launch-0 row) or the fixture where larger: + 4.5 m at 20 m, never 7 m', () => {
    for (const d of [0, 2, 5, 10, 15, 20, 25, 30, 35]) {
      expect(lipContain(d, false)).toBeGreaterThanOrEqual(lipReach(d));
      expect(lipContain(d, true)).toBeGreaterThanOrEqual(Math.max(lipReach(d), lipReachPhase(0, d)));
      expect(lipContain(d, true)).toBeLessThan(7);
    }
    expect(lipContain(20, false)).toBeCloseTo(4.5, 6);
  });
  it('Phase starts north of the Hollow Ronin\'s fort on both layouts', () => {
    const j = buildJourney(1);
    const a = buildAscent(1);
    expect(phaseZ(j)).toBe(j.forts.find((f) => f.id === 3)!.bounds.max.z);
    expect(phaseZ(a)).toBe(a.forts.find((f) => f.id === 3)!.bounds.max.z);
    console.log(`Phase from z ${phaseZ(j)} (journey) / ${phaseZ(a)} (today)`);
  });
});
