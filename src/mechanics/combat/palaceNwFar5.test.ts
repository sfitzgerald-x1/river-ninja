// The north-west yard, its heavy 3046 waiting in the far corner until the red is dead: 80 fights at 5 hearts, every one fought.
// One row of palaceCourts.measure.test.ts for GitHub's "Tests on demand"; asleep in every run but the long form (JOURNEY_LONG=1). Never merged.
import { it } from 'vitest';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
if (env.JOURNEY_LONG === '1') {
  Object.assign(env, { MEASURE: '1', PC_LENS: '1', PC_FULL: '1', PC_DIGEST: 'short', PC_TRACE: '1', PC_HEAD: 'c2d06c3e', PC_COURT: 'nwyard', PC_VAR: 'waitsfar', PC_HP: '5', PC_SEEDS: '80', PC_BOT: 'patient' });
  await import('./palaceCourts.measure.test');
} else it.skip('only in the long form', () => {});
