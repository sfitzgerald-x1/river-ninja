// The north-west yard (no recording: both sides are fought): 20 fights at 7 hearts against their recording from before the return zones (palaceRecordings.json).
// One row of palaceCourts.measure.test.ts for GitHub's "Tests on demand"; asleep in every run but the long form (JOURNEY_LONG=1). Never merged.
import { it } from 'vitest';
import recordings from './palaceRecordings.json';

const g = globalThis as unknown as { process: { env: Record<string, string | undefined> }; PC_RECORDING?: Record<string, string> };
if (g.process.env.JOURNEY_LONG === '1') {
  Object.assign(g.process.env, { MEASURE: '1', PC_LENS: '1', PC_FULL: '1', PC_DIGEST: 'short', PC_HEAD: 'ed952e94', PC_COURT: 'nwyard', PC_HP: '7', PC_SEEDS: '20', PC_BOT: 'patient' });
  g.PC_RECORDING = recordings;
  await import('./palaceCourts.measure.test');
} else it.skip('only in the long form', () => {});
