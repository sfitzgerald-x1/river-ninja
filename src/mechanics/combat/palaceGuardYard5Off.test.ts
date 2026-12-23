// The north-west yard, 80 fights at 5 hearts, the sword's own turn (#543) OFF (AUTO.on = false): the state before #543 on the same head. PCR: his swings turned by the
// heavy's guard, how many of them the auto-turn had pointed at him, the recoils, and the hits he took within a second of one.
// One row of palaceCourts.measure.test.ts for GitHub's "Tests on demand"; asleep in every run but the long form (JOURNEY_LONG=1). Never merged.
import { it } from 'vitest';
import { AUTO } from './autoTarget';

const g = globalThis as unknown as { process: { env: Record<string, string | undefined> }; PC_AUTO_SWITCH?: typeof AUTO };
if (g.process.env.JOURNEY_LONG === '1') {
  AUTO.on = false;
  g.PC_AUTO_SWITCH = AUTO;
  Object.assign(g.process.env, { MEASURE: '1', PC_LENS: '1', PC_FULL: '1', PC_DIGEST: 'short', PC_GUARD: '1', PC_TRACE: '1', PC_HEAD: '20ef9739', PC_COURT: 'nwyard', PC_HP: '5', PC_SEEDS: '80', PC_BOT: 'patient' });
  await import('./palaceCourts.measure.test');
} else it.skip('only in the long form', () => {});
