// The audience hall before the lane (HALL_FIRST_ON), 80 fights at 5 hearts: the player and the seeds the old hall was accepted with on 4e2e7004
// (7 hearts: 0 of 60 dead, 5 hearts: 0 of 80; median 1, worst 4). One row of palaceCourts.measure.test.ts for GitHub's "Tests on demand"; asleep in
// every run but the long form (JOURNEY_LONG=1). Never merged.
import { it } from 'vitest';
import { HALL_FIRST_ON } from '../../world/journey/palace/hallIsFirst';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
if (env.JOURNEY_LONG === '1') {
  HALL_FIRST_ON.on = true;
  Object.assign(env, { MEASURE: '1', PC_LENS: '1', PC_FULL: '1', PC_DIGEST: 'short', PC_HEAD: '9605cd10', PC_COURT: 'hallfirst', PC_HP: env.PC_HEARTS ?? '5', PC_SEEDS: env.PC_TRY ?? '80', PC_FROM: env.PC_TRY ? '1001' : '1', PC_TRACE: env.PC_TRY ? '1' : '0', PC_BOT: 'patient' });
  await import('./palaceCourts.measure.test');
} else it.skip('the hall before the lane: only in the long form (JOURNEY_LONG=1)', () => {});
