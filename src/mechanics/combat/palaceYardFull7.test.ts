// The north-west yard in full: 60 fights at 7 hearts, every one fought, with a step log (PCT) to show what the heavy's blows met.
// One row of palaceCourts.measure.test.ts for GitHub's "Tests on demand"; asleep in every run but the long form (JOURNEY_LONG=1). Never merged.
import { it } from 'vitest';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
if (env.JOURNEY_LONG === '1') {
  Object.assign(env, { MEASURE: '1', PC_LENS: '1', PC_FULL: '1', PC_DIGEST: 'short', PC_TRACE: '1', PC_HEAD: '20ef9739', PC_COURT: 'nwyard', PC_HP: '7', PC_SEEDS: '60', PC_BOT: 'patient' });
  await import('./palaceCourts.measure.test');
} else it.skip('only in the long form', () => {});
