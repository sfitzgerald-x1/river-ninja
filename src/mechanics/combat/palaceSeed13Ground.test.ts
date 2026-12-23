// The storehouse alleys, seed 13: the one fight that still differs from its recording on the cured head. Here the hillside behind
// the west wall is not lowered (PALACE_SLOPE_ON), once with the return zones and once without: is it the ground, or both together?
// One row of palaceCourts.measure.test.ts for GitHub's "Tests on demand"; asleep in every run but the long form (JOURNEY_LONG=1). Never merged.
import { it } from 'vitest';
import { PALACE_SLOPE_ON } from '../../world/palaceSlope';
import recordings from './palaceRecordings.json';

const g = globalThis as unknown as { process: { env: Record<string, string | undefined> }; PC_RECORDING?: Record<string, string> };
if (g.process.env.JOURNEY_LONG === '1') {
  Object.assign(g.process.env, { MEASURE: '1', PC_LENS: '1', PC_FULL: '1', PC_DIGEST: '1', PC_TRACE: '1', PC_ZONEWHO: '1', PC_SPOTS: '425-445', PC_HEAD: '54c23145, hillside not lowered', PC_COURT: 'alleys', PC_VAR: 'built,nohill', PC_HP: '7', PC_FROM: '13', PC_SEEDS: '1' });
  PALACE_SLOPE_ON.on = false; // (before the bench builds its level)
  g.PC_RECORDING = recordings;
  await import('./palaceCourts.measure.test');
} else it.skip('only in the long form', () => {});
