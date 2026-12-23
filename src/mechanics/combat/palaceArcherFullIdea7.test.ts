// The garden and out over the drawbridge, the same, but silent while he is at the entrance or on the drawbridge: seeds 21 to 60 at 7 hearts, on from the 20 of 8f717c93.
// One row of palaceCourts.measure.test.ts for GitHub's "Tests on demand"; asleep in every run but the long form (JOURNEY_LONG=1). Never merged.
import { it } from 'vitest';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
if (env.JOURNEY_LONG === '1') {
  Object.assign(env, { MEASURE: '1', PC_LENS: '1', PC_FULL: '1', PC_DIGEST: 'short', PC_HEAD: '20ef9739', PC_COURT: 'gardenout', PC_VAR: 'toldidea', PC_HP: '7', PC_FROM: '21', PC_SEEDS: '40', PC_BOT: 'launch' });
  await import('./palaceCourts.measure.test');
} else it.skip('only in the long form', () => {});
