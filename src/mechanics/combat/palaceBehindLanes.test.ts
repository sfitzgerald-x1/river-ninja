// The gate box, the Arrow Walk and the storehouse alleys: how often a red is given a place beside the player with a wall (or a post) between them, 20 fights at 7 hearts.
// One row of palaceCourts.measure.test.ts for GitHub's "Tests on demand"; asleep in every run but the long form (JOURNEY_LONG=1). Never merged.
import { it } from 'vitest';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
if (env.JOURNEY_LONG === '1') {
  Object.assign(env, { MEASURE: '1', PC_LENS: '1', PC_FULL: '1', PC_DIGEST: 'short', PC_BEHIND: '1', PC_HEAD: '9dac2b43', PC_COURT: 'gatebox,lane,alleys', PC_HP: '7', PC_SEEDS: '20' });
  await import('./palaceCourts.measure.test');
} else it.skip('only in the long form', () => {});
