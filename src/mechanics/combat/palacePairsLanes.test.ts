// The gate box, the Arrow Walk and the storehouse alleys: 20 fights at 7 hearts with the return zones behind the west walls as built, and the same 20 with them taken out.
// A COUNT: how many pairs part (the PCD lines), who parts first (PCW), and whose place was refused for a zone on that step (PCL).
// One row of palaceCourts.measure.test.ts for GitHub's "Tests on demand"; asleep in every run but the long form (JOURNEY_LONG=1). Never merged.
import { it } from 'vitest';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
if (env.JOURNEY_LONG === '1') {
  Object.assign(env, { MEASURE: '1', PC_LENS: '1', PC_FULL: '1', PC_DIGEST: '1', PC_ZONEWHO: '1', PC_PAIR: '1', PC_HEAD: '20ef9739', PC_COURT: 'gatebox,lane,alleys', PC_VAR: 'built,nohill', PC_HP: '7', PC_SEEDS: '20' });
  await import('./palaceCourts.measure.test');
} else it.skip('only in the long form', () => {});
