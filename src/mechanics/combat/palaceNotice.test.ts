// The four palace courts with whites, 10 fights each at 7 hearts, one hash a step (PCH, PCD): the same on main a8221862 and on e57a4868 (the whites'
// new noticing) if the palace stays as it is. One row of palaceCourts.measure.test.ts for GitHub's "Tests on demand"; asleep in every run but the
// long form (JOURNEY_LONG=1). Never merged.
import { it } from 'vitest';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
if (env.JOURNEY_LONG === '1') {
  Object.assign(env, { MEASURE: '1', PC_LENS: '1', PC_FULL: '1', PC_DIGEST: '1', PC_HEAD: 'a8221862', PC_COURT: 'drill,garden,patiowest,ward', PC_HP: '7', PC_SEEDS: env.PC_TRY ?? '10', PC_FROM: env.PC_TRY ? '1001' : '1', PC_BOT: 'launch' });
  await import('./palaceCourts.measure.test');
} else it.skip('the four courts with whites: only in the long form (JOURNEY_LONG=1)', () => {});
