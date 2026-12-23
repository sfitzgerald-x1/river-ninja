// The gate box, by the older player its recording was made with (not behind the game's camera): 20 fights at 7 hearts on the level as built, and the same 20 on a level built without gate 1's cure: the lower landing before gate 11 and the copings on the first court's side walls
// (PALACE_STAGES.lowLanding and .barbicanWall = false). Every pair has to be the same fight, step for step (PCD); PCW names whoever parts first.
// One row of palaceCourts.measure.test.ts for GitHub's "Tests on demand"; asleep in every run but the long form (JOURNEY_LONG=1). Never merged.
import { it } from 'vitest';
import { PALACE_STAGES } from '../../world/journey/palace/palace';

const g = globalThis as unknown as { process: { env: Record<string, string | undefined> }; PC_STAGES?: unknown };
if (g.process.env.JOURNEY_LONG === '1') {
  g.PC_STAGES = PALACE_STAGES;
  Object.assign(g.process.env, { MEASURE: '1', PC_LENS: '1', PC_FULL: '1', PC_DIGEST: '1', PC_PAIR: '1', PC_HEAD: '43aa5b42', PC_COURT: 'gatebox', PC_VAR: 'built,nogate1', PC_HP: '7', PC_SEEDS: g.process.env.PC_TRY ?? '20', PC_FROM: g.process.env.PC_TRY ? '1001' : '1' });
  await import('./palaceCourts.measure.test');
} else it.skip('only in the long form', () => {});
