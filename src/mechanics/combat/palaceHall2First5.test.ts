// THE NEW HALL, by its new door before the lane (HALL_FIRST_ON on), on main 5473127b: 160 fights at 5 hearts with the decent player, seeds 1 to 160, every one fought (PCS: the
// hearts before and after the red's death, by whom, and each death's place). The Mechanics Lead's bar, fixed before the run (2026-12-23, 16:00):
// the new hall at most 1 of 120 dead at 7 hearts and 2 of 160 at 5; harder than the old one if the mean of the hearts lost differs by more than
// half a heart, or by more than 2 deaths. One row of palaceCourts.measure.test.ts for GitHub's "Tests on demand"; asleep in every run but the
// long form (JOURNEY_LONG=1). Never merged.
import { it } from 'vitest';
import { HALL_FIRST_ON } from '../../world/journey/palace/hallIsFirst';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
if (env.JOURNEY_LONG === '1') {
  HALL_FIRST_ON.on = true;
  Object.assign(env, { MEASURE: '1', PC_LENS: '1', PC_FULL: '1', PC_DIGEST: 'short', PC_HEAD: '5473127b', PC_COURT: 'hallfirst', PC_HP: '5', PC_SEEDS: env.PC_TRY ?? '160', PC_FROM: env.PC_TRY ? '1001' : '1', PC_BOT: 'patient' });
  await import('./palaceCourts.measure.test');
} else it.skip('only in the long form', () => {});
