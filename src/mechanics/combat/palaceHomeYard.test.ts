// THE ROW of `palaceHomeYard.measure.test.ts`, asleep unless JOURNEY_LONG=1: twenty pairs. YARD_TRY=<n>: n pairs from seed 1001, with the trace.
// JOURNEY_LONG=1 npx vitest run src/mechanics/combat/palaceHomeYard.test.ts --maxWorkers=1
import { describe, it } from 'vitest';

const env = ((globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {}) as Record<string, string | undefined>;
if (env.JOURNEY_LONG === '1') {
  // (set before the file is loaded: it and the camera's switch read them as they load)
  Object.assign(env, {
    MEASURE: '1', PC_LENS: '1', PC_HEAD: 'ea51e352',
    YARD_SEEDS: env.YARD_TRY ?? '20', YARD_FROM: env.YARD_TRY ? '1001' : '1', YARD_TRACE: env.YARD_TRY ? '1' : '0',
  });
  await import('./palaceHomeYard.measure.test');
} else describe("the drill yard's fight after the lure, and without", () => { it.skip('twenty pairs (JOURNEY_LONG=1)', () => undefined); });
