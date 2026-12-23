// The OLD hall, behind the garden (the switch off), on the same head, 60 fights at 7 hearts: the player and the seeds the old hall was accepted with on 4e2e7004
// (7 hearts: 0 of 60 dead, 5 hearts: 0 of 80; median 1, worst 4). One row of palaceCourts.measure.test.ts for GitHub's "Tests on demand"; asleep in
// every run but the long form (JOURNEY_LONG=1). Never merged.
import { it } from 'vitest';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
if (env.JOURNEY_LONG === '1') {
  Object.assign(env, { MEASURE: '1', PC_LENS: '1', PC_FULL: '1', PC_DIGEST: 'short', PC_HEAD: 'af11907e', PC_COURT: 'hall', PC_HP: env.PC_HEARTS ?? '7', PC_SEEDS: env.PC_TRY ?? '60', PC_FROM: env.PC_TRY ? '1001' : '1', PC_TRACE: env.PC_TRY ? '1' : '0', PC_BOT: 'patient' });
  await import('./palaceCourts.measure.test');
} else it.skip('the hall before the lane: only in the long form (JOURNEY_LONG=1)', () => {});
