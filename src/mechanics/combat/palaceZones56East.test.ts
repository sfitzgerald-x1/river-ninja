// The east ward, the pair by the mill: 20 fights at 7 hearts on the level as built, and the same 20 on a level built without the two new return
// zones (PALACE_STAGES.springShelf and .northCrease = false). Every pair has to be the same fight, step for step (PCD); PCX shows what the
// switch takes out, PCZ who was told of either zone.
// One row of palaceCourts.measure.test.ts for GitHub's "Tests on demand"; asleep in every run but the long form (JOURNEY_LONG=1). Never merged.
import { it } from 'vitest';
import { PALACE_STAGES } from '../../world/journey/palace/palace';

const g = globalThis as unknown as { process: { env: Record<string, string | undefined> }; PC_STAGES?: unknown };
if (g.process.env.JOURNEY_LONG === '1') {
  g.PC_STAGES = PALACE_STAGES;
  Object.assign(g.process.env, { MEASURE: '1', PC_LENS: '1', PC_FULL: '1', PC_DIGEST: '1', PC_PAIR: '1', PC_ZONEWHO: '1', PC_ZONETAGS: 'closed shelf,closed crease', PC_HEAD: '898f081f', PC_COURT: 'eastward', PC_VAR: 'built,nozones56', PC_HP: '7', PC_SEEDS: g.process.env.PC_TRY ?? '20', PC_FROM: g.process.env.PC_TRY ? '1001' : '1', PC_TRACE: g.process.env.PC_TRY ? '1' : '0', PC_BOT: 'launch' });
  await import('./palaceCourts.measure.test');
} else it.skip('only in the long form', () => {});
