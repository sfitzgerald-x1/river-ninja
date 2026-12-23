// The north-west yard: 20 fights at 7 hearts on the cured head as built, and the same 20 with the return zones behind the west walls taken
// out. The cure holds if every pair is the same fight, step for step (the PCH lines): the zones then change nothing inside the walls.
// One row of palaceCourts.measure.test.ts for GitHub's "Tests on demand"; asleep in every run but the long form (JOURNEY_LONG=1). Never merged.
import { it } from 'vitest';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
if (env.JOURNEY_LONG === '1') {
  Object.assign(env, { MEASURE: '1', PC_LENS: '1', PC_FULL: '1', PC_DIGEST: '1', PC_HEAD: '9dac2b43', PC_COURT: 'nwyard', PC_VAR: 'built,nohill', PC_HP: '7', PC_SEEDS: '20', PC_BOT: 'patient' });
  await import('./palaceCourts.measure.test');
} else it.skip('only in the long form', () => {});
