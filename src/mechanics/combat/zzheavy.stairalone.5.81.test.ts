// BENCH, never merged: stairalone, 80 fights at 5 hearts from seed 81, every one fought (the palace bench's row, asleep but in the long form).
import { it } from 'vitest';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
if (env.JOURNEY_LONG === '1') {
  Object.assign(env, { MEASURE: '1', PC_LENS: '1', PC_FULL: '1', PC_DIGEST: 'short', PC_HEAD: 'leash-edge', PC_COURT: 'stairalone', PC_VAR: 'built', PC_HP: '5', PC_FROM: '81', PC_SEEDS: '80', PC_BOT: 'patient' });
  await import('./heavystuck.testkit');
  await import('./palaceCourts.measure.test');
} else it.skip('only in the long form', () => {});
