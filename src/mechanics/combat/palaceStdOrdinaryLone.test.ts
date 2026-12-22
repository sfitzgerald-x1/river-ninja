// ORDINARY against one red, from 5 hearts. One row of palaceCourts.measure.test.ts for GitHub's "Tests on demand", which can hand a test
// no settings of its own: it sleeps in every run but the long form (JOURNEY_LONG=1). This branch is never merged.
import { it } from 'vitest';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
if (env.JOURNEY_LONG === '1') {
  Object.assign(env, { MEASURE: '1', PC_LENS: '1', PC_FULL: '1', PC_DIGEST: 'short', PC_HEAD: '4b78ea7e', PC_COURT: 'drill', PC_VAR: 'lone3004,lone3005,lone3006', PC_HP: '5', PC_SEEDS: '20', PC_BOT: 'standard', PC_REACT: '0.33', PC_MISS: '0.4' });
  await import('./palaceCourts.measure.test');
} else it.skip('only in the long form', () => {});
