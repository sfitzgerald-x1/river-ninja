// The drill yard before and after the higher wall at gate 2 (rn/palace-gate2-wall cb7f336c against main c5a81fa2): 20 fights at 7 hearts,
// one hash a step (PCH, PCD). The same on both if only heights changed. One row of palaceCourts.measure.test.ts for GitHub's "Tests on demand";
// asleep in every run but the long form (JOURNEY_LONG=1). Never merged.
import { it } from 'vitest';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
if (env.JOURNEY_LONG === '1') {
  Object.assign(env, { MEASURE: '1', PC_LENS: '1', PC_FULL: '1', PC_DIGEST: '1', PC_HEAD: 'c5a81fa2', PC_COURT: 'drill', PC_HP: '7', PC_SEEDS: env.PC_TRY ?? '20', PC_FROM: env.PC_TRY ? '1001' : '1', PC_BOT: 'launch' });
  await import('./palaceCourts.measure.test');
} else it.skip('the drill yard and the wall at gate 2: only in the long form (JOURNEY_LONG=1)', () => {});
