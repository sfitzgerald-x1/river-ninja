// THE ROW of `palaceLanding.measure.test.ts`: the first court's four fight the player on the landing before gate 11, on the level as it is and
// with the old, higher landing. Asleep unless JOURNEY_LONG=1. LAND_TRY=n: n runs from seed 1001 instead, with a line a second.
// JOURNEY_LONG=1 npx vitest run src/mechanics/combat/palaceLanding.test.ts --maxWorkers=1
import { it } from 'vitest';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
if (env.JOURNEY_LONG === '1') {
  // (PC_LENS: the camera of the 'launch' rows, `palaceGate1Gate.test.ts`)
  Object.assign(env, { MEASURE: '1', PC_LENS: '1', PC_HEAD: '92770604+', LAND_SEEDS: env.LAND_TRY ?? '20', LAND_FROM: env.LAND_TRY ? '1001' : '1', LAND_TRACE: env.LAND_TRY ? '1' : '0' });
  await import('./palaceLanding.measure.test');
} else it.skip('the four on the landing before gate 11: only in the long form (JOURNEY_LONG=1)', () => {});
