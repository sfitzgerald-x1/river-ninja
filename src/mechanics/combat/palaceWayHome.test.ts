// 3048 and 3049 lured in through the postern and lost there, on the way home (ea51e352) joined with the lowered bank (7c249e8a): are both back at the mill
// within 90 s in at least 18 of 20. One row of palaceBank.measure.test.ts (`off` = the level as it is). Asleep unless JOURNEY_LONG=1. BANK_TRY=n: n
// runs from seed 1001 instead, with a line a second. Never merged.
import { it } from 'vitest';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
if (env.JOURNEY_LONG === '1') {
  Object.assign(env, { MEASURE: '1', PC_LENS: '1', PC_HEAD: 'ea51e352+7c249e8a', BANK_ONE: '1', BANK_END: 'door', BANK_SEEDS: env.BANK_TRY ?? '20', BANK_FROM: env.BANK_TRY ? '1001' : '1', BANK_TRACE: env.BANK_TRY ? '1' : '0' });
  await import('./palaceBank.measure.test');
} else it.skip('the way home through the postern: only in the long form (JOURNEY_LONG=1)', () => {});
