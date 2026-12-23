// The audience hall, 20 fights: each step on which a body reaches past the wall's face (PC_TRACE prints the steps before it)
// One row of palaceCourts.measure.test.ts for GitHub's "Tests on demand"; asleep in every run but the long form (JOURNEY_LONG=1). Never merged.
import { it } from 'vitest';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
if (env.JOURNEY_LONG === '1') {
  Object.assign(env, { MEASURE: '1', PC_LENS: '1', PC_FULL: '1', PC_DIGEST: '1', PC_HP: '7', PC_HEAD: '4e2e7004', PC_COURT: 'hall', PC_SEEDS: '20', PC_BOT: 'patient', PC_ZONEWHO: '1', PC_TRACE: '1' });
  await import('./palaceCourts.measure.test');
} else it.skip('only in the long form', () => {});
