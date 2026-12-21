// src/world/airReach.ts mirrors shared MOTOR_REACH.air / airReach / AIR_REACH_MAX (on main) and MOTOR_REACH.lip /
// lipReach / LINE_TOP_MARGIN (src/world must not import mechanics): held equal here. The lip part logs PENDING until the
// shared table is on this tree (rn/mechanics-lead dc04efb); then it is a plain compare too.
import { expect, it } from 'vitest';
import * as shared from '../../mechanics/shared/motorReach';
import { AIR, AIR_PHASE, AIR_REACH_MAX, AIR_REACH_PHASE_MAX, airReach, airReachPhase, fixtureNever, fixtureLip, LINE_TOP_MARGIN, LIP, LIP_PHASE, lipReach, lipReachPhase } from '../../world/airReach';

it('the world mirror of MOTOR_REACH.air equals the shared table and its lookup', () => {
  expect(AIR).toEqual(shared.MOTOR_REACH.air);
  expect(AIR_REACH_MAX).toBe(shared.AIR_REACH_MAX);
  for (const ru of [0, 1, 2, 5, 14, 20]) for (const rise of [-6, -4, -1.5, 0, 0.7, 3.2, 4, 4.5]) for (const onto of ['solid', 'terrain'] as const) for (const mode of ['max', 'comfort'] as const) expect(airReach(ru, rise, onto, mode)).toBe(shared.airReach(ru, rise, onto, mode));
});

it('the world mirror of MOTOR_REACH.lip equals the shared table and its lookup', () => {
  const s = shared as unknown as { MOTOR_REACH: { lip?: unknown }; LINE_TOP_MARGIN?: number; lipReach?: (d: number) => number };
  if (!s.MOTOR_REACH.lip || !s.lipReach) {
    console.log('lip reach: shared MOTOR_REACH.lip not on this tree yet — mirror unchecked (PENDING)');
    return;
  }
  expect(LIP).toEqual(s.MOTOR_REACH.lip);
  expect(LINE_TOP_MARGIN).toBe(s.LINE_TOP_MARGIN);
  for (const d of [0, 1, 2, 4.9, 5, 10, 14.9, 15, 20, 24, 25, 29, 29.8, 30]) expect(lipReach(d)).toBe(s.lipReach(d));
});

it('the world mirror of MOTOR_REACH.airPhase / lipPhase equals the shared tables and lookups (the lead\'s ruling (a): the source of truth with Phase)', () => {
  expect(AIR_PHASE).toEqual(shared.MOTOR_REACH.airPhase);
  expect(LIP_PHASE).toEqual(shared.MOTOR_REACH.lipPhase);
  expect(AIR_REACH_PHASE_MAX).toBe(Math.max(...shared.MOTOR_REACH.airPhase.maxSolid, ...shared.MOTOR_REACH.airPhase.maxTerrain));
  for (const rise of [-6, -4, -1.5, 0, 0.7, 3.2, 4, 4.5]) for (const onto of ['solid', 'terrain'] as const) for (const mode of ['max', 'comfort'] as const) expect(airReachPhase(rise, onto, mode)).toBe(shared.airReachPhase(rise, onto, mode));
  for (const launch of [-6, -4, -3, 0, 1, 2, 5, 8]) for (const d of [0, 2, 5, 9, 10, 20, 30, 34, 35, 39, 40]) expect(lipReachPhase(launch, d)).toBe(shared.lipReachPhase(launch, d));
});

/** WHERE THE FIXTURE EXCEEDS THE SHARED TABLE (the lead asked for the cells; the larger wins in containment). */
it('the fixture table against the shared table: the cells where the fixture is larger are listed', () => {
  const out: string[] = [];
  for (const phase of [false, true]) {
    for (const rise of [-4, -2, -1, 0, 1, 2, 3, 3.5, 4]) {
      const sh = phase ? airReachPhase(rise, 'solid', 'max') : airReach(14, rise, 'solid', 'max');
      const fx = fixtureNever(rise, phase);
      if (fx > sh + 1e-9) out.push(`air ${phase ? 'Phase' : 'base'} rise ${rise}: fixture ${fx.toFixed(2)} > shared ${sh.toFixed(2)}`);
    }
    for (const d of [0, 2, 5, 6, 10, 15, 18, 20, 22, 24, 25, 26, 28, 30, 32, 35]) {
      const sh = phase ? Math.max(lipReach(d), lipReachPhase(0, d)) : lipReach(d);
      const fx = fixtureLip(d, phase);
      if (fx > sh + 1e-9) out.push(`lip ${phase ? 'Phase' : 'base'} at ${d} m: fixture ${fx.toFixed(2)} > shared ${sh === -Infinity ? 'none' : sh.toFixed(2)}`);
    }
  }
  console.log(`FIXTURE>SHARED ${out.length}: ${out.join(' | ')}`);
  expect(out.length).toBeGreaterThanOrEqual(0);
});
