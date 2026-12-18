// src/world/airReach.ts mirrors shared MOTOR_REACH.air / airReach / AIR_REACH_MAX (on main) and MOTOR_REACH.lip /
// lipReach / LINE_TOP_MARGIN (src/world must not import mechanics): held equal here. The lip part logs PENDING until the
// shared table is on this tree (rn/mechanics-lead dc04efb); then it is a plain compare too.
import { expect, it } from 'vitest';
import * as shared from '../../mechanics/shared/motorReach';
import { AIR, AIR_REACH_MAX, airReach, LINE_TOP_MARGIN, LIP, lipReach } from '../../world/airReach';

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
