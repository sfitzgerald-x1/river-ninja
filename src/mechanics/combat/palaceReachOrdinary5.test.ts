// The Arrow Walk with version 2's ordinary player, 80 fights at 5 hearts, no powers and no throws: before and after the archers' 40 m bow.
// One row of palaceCourts.measure.test.ts for GitHub's "Tests on demand"; asleep in every run but the long form (JOURNEY_LONG=1). Never merged.
import { it } from 'vitest';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
if (env.JOURNEY_LONG === '1') {
  Object.assign(env, { MEASURE: '1', PC_LENS: '1', PC_FULL: '1', PC_DIGEST: 'short', PC_HEAD: '4e47257a', PC_COURT: 'lane', PC_HP: '5', PC_SEEDS: env.PC_TRY ?? '80', PC_FROM: env.PC_TRY ? '1001' : '1', PC_TRACE: env.PC_TRY ? '1' : '0', PC_BOT: 'stretch', PC_WHO: 'ordinary' });
  await import('./palaceCourts.measure.test');
} else it.skip('only in the long form', () => {});
