// The idle red at the edge of his own ground (rn/enemies-edge-slash), before (main e3fa52fe) and after (5889b300): the last stair, 512 (3031, 3032 and the heavy 3030), 80 fights at
// 5 hearts, every one fought (PCI: his longest time without an attack; PCS: the hearts before and after the red's death; PCH: the same fight?).
// One row of palaceCourts.measure.test.ts for GitHub's "Tests on demand"; asleep in every run but the long form (JOURNEY_LONG=1). Never merged.
import { it } from 'vitest';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
if (env.JOURNEY_LONG === '1') {
  Object.assign(env, { MEASURE: '1', PC_LENS: '1', PC_FULL: '1', PC_DIGEST: 'short', PC_HEAD: '5889b300', PC_COURT: 'stairalone', PC_HP: '5', PC_SEEDS: env.PC_TRY ?? '80', PC_FROM: env.PC_TRY ? '1001' : '1', PC_BOT: 'patient' });
  await import('./palaceCourts.measure.test');
} else it.skip('only in the long form', () => {});
