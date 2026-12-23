// BENCH, never merged: sakuraPerch.measure.test.ts with its switch on, for GitHub's runner (it takes only paths). Asleep but in the long form.
import { it } from 'vitest';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
if (env.JOURNEY_LONG === '1') {
  Object.assign(env, { MEASURE: '1', RUNS: '20' });
  await import('./sakuraPerch.measure.test');
} else it.skip('only in the long form', () => {});
