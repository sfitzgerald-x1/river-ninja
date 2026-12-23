// Sneaking past close under the Arrow Walk's gallery, as built and with watch points on the lane for its two archers (3012, 3013):
// three lines (z 826, 826.75, 827.5), seeds 1 to 20 each (every run: PCN2; the sums: PCN2 SUM).
// palaceLaneSneak.measure.test.ts for GitHub's "Tests on demand"; asleep in every run but the long form (JOURNEY_LONG=1). Never merged.
import { it } from 'vitest';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
if (env.JOURNEY_LONG === '1') {
  Object.assign(env, { MEASURE: '1', PC_SEEDS: env.PC_TRY ?? '20' });
  await import('./palaceLaneSneak.measure.test');
} else it.skip('only in the long form', () => {});
