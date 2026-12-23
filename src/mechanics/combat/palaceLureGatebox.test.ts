// THE LURE ROW OF THE GATE BOX ON THE NEW GATE RULE (a sleeping row: nothing without JOURNEY_LONG=1; NEVER MERGED). `palaceLure.measure.test.ts` with
// LU_CLEAN=1: he lures the court out, gets back in by each of the three ways, holds for 60 s, then kills everyone. Measured (`LU2`, `LU2 SUM`): c1
// does a gate open although one who could walk back is alive, c2 who stands outside, c3 does the gate open on their deaths, c4 does it ever stay
// shut with nobody holding it. 20 seeds each way; LU_TRY=n: a try, n seeds from 1001 on, `sprint` only, traced.
import { it } from 'vitest';

const env = ((globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {});
if (env.JOURNEY_LONG === '1') {
  Object.assign(env, { MEASURE: '1', LU_CLEAN: '1', LU_STAGE: 'all', LU_BACK: 'sprint,phase,hide', LU_SEEDS: '20', LU_FROM: '1', LU_COURT: 'gatebox' });
  if (env.LU_TRY) Object.assign(env, { LU_SEEDS: env.LU_TRY, LU_FROM: '1001', LU_BACK: 'sprint', LU_TRACE: '1' });
  await import('./palaceLure.measure.test');
} else it.skip('only in the long form', () => {});
