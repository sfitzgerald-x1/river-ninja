// the drill yard round ORDINARY: 0.65 missed, 0.33 s. One row of palaceCourts.measure.test.ts for GitHub's "Tests on demand", which can hand a test
// no settings of its own: it sleeps in every run but the long form (JOURNEY_LONG=1). This branch is never merged.
import { it } from 'vitest';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
if (env.JOURNEY_LONG === '1') {
  Object.assign(env, { MEASURE: '1', PC_LENS: '1', PC_FULL: '1', PC_DIGEST: 'short', PC_HEAD: '4b78ea7e', PC_COURT: 'drill', PC_HP: '7', PC_SEEDS: '60', PC_BOT: 'standard', PC_REACT: '0.33', PC_MISS: '0.65' });
  await import('./palaceCourts.measure.test');
} else it.skip('only in the long form', () => {});
