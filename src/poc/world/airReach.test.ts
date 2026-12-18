// src/world/airReach.ts mirrors shared MOTOR_REACH.air (src/world must not import mechanics): held equal here. Until the
// table is on main (it is on rn/mechanics-lead 8f1b963) this logs PENDING — when it lands this becomes a plain compare.
import { expect, it } from 'vitest';
import * as shared from '../../mechanics/shared/motorReach';
import { AIR, AIR_REACH_MAX, airReach } from '../../world/airReach';

it('the world mirror of MOTOR_REACH.air equals the shared table (and its lookup)', () => {
  const s = shared as unknown as { MOTOR_REACH: { air?: unknown }; AIR_REACH_MAX?: number; airReach?: typeof airReach };
  if (!s.MOTOR_REACH.air || !s.airReach) {
    console.log('air reach: shared MOTOR_REACH.air not on this tree yet — mirror unchecked (PENDING)');
    return;
  }
  expect(AIR).toEqual(s.MOTOR_REACH.air);
  expect(AIR_REACH_MAX).toBe(s.AIR_REACH_MAX);
  for (const ru of [0, 1, 2, 5, 14, 20]) for (const rise of [-6, -4, -1.5, 0, 0.7, 3.2, 4, 4.5]) for (const onto of ['solid', 'terrain'] as const) for (const mode of ['max', 'comfort'] as const) expect(airReach(ru, rise, onto, mode)).toBe(s.airReach(ru, rise, onto, mode));
});
