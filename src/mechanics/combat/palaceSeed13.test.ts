// The storehouse alleys, seed 13, on the head whose cure covers spotOnSurface() and stand() too: once as built, once without the return
// zones. It has to be the same fight, step for step; the listener names whoever is still told of a zone.
// One row of palaceCourts.measure.test.ts for GitHub's "Tests on demand"; asleep in every run but the long form (JOURNEY_LONG=1). Never merged.
import { it } from 'vitest';
import recordings from './palaceRecordings.json';

const g = globalThis as unknown as { process: { env: Record<string, string | undefined> }; PC_RECORDING?: Record<string, string> };
if (g.process.env.JOURNEY_LONG === '1') {
  Object.assign(g.process.env, { MEASURE: '1', PC_LENS: '1', PC_FULL: '1', PC_DIGEST: '1', PC_TRACE: '1', PC_ZONEWHO: '1', PC_SPOTS: '425-445', PC_HEAD: '9dac2b43', PC_COURT: 'alleys', PC_VAR: 'built,nohill', PC_HP: '7', PC_FROM: '13', PC_SEEDS: '1' });
  g.PC_RECORDING = recordings;
  await import('./palaceCourts.measure.test');
} else it.skip('only in the long form', () => {});
