// The Arrow Walk with version 2's ordinary player, as built and with watch points on the lane for its two archers (3012, 3013):
// 20 fights each at 7 hearts and at 5, seeds 1 to 20, no powers and no throws (every draw and hit: PCU).
// One row of palaceCourts.measure.test.ts for GitHub's "Tests on demand"; asleep in every run but the long form (JOURNEY_LONG=1). Never merged.
import { it } from 'vitest';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
if (env.JOURNEY_LONG === '1') {
  Object.assign(env, { MEASURE: '1', PC_LENS: '1', PC_FULL: '1', PC_DIGEST: 'short', PC_HEAD: '4e47257a', PC_COURT: 'lane', PC_VAR: 'built,lanewatch', PC_HP: env.PC_TRY ? '7' : '7,5', PC_SEEDS: env.PC_TRY ?? '20', PC_FROM: env.PC_TRY ? '1001' : '1', PC_TRACE: env.PC_TRY ? '1' : '0', PC_BOT: 'stretch', PC_WHO: 'ordinary' });
  await import('./palaceCourts.measure.test');
} else it.skip('only in the long form', () => {});
