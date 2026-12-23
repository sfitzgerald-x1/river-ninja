// 3048 and 3049 lured in through the postern and lost there, on 77856e3e (rn/enemies-home-sooner): how long do they stand on their way home, how often and where
// do they ask for another (`PCB2 WAY`), are both back at the mill within 90 s. One row of palaceBank.measure.test.ts (`off` = the level as it is).
// Asleep unless JOURNEY_LONG=1. BANK_TRY=n: n runs from seed 1001 instead, with a line a second. Never merged.
import { it } from 'vitest';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
if (env.JOURNEY_LONG === '1') {
  Object.assign(env, { MEASURE: '1', PC_LENS: '1', PC_HEAD: '77856e3e', BANK_ONE: '1', BANK_END: 'door', BANK_SEEDS: env.BANK_TRY ?? '20', BANK_FROM: env.BANK_TRY ? '1001' : '1', BANK_TRACE: env.BANK_TRY ? '1' : '0' });
  await import('./palaceBank.measure.test');
} else it.skip('the way home through the postern: only in the long form (JOURNEY_LONG=1)', () => {});
