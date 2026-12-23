// The east ward, the pair by the mill, with the lowered bank and the raised brook bed and without both: 20 fights each at 7 hearts, the same seeds.
// PCE: on every step how deep in water each of them stands, and whether the player is held or shakes on the bank. PCW: who parts first.
// One row of palaceCourts.measure.test.ts for GitHub's "Tests on demand"; asleep in every run but the long form (JOURNEY_LONG=1). Never merged.
import { it } from 'vitest';
import { PALACE_BANK_ON, PALACE_BROOK_ON } from '../../world/palaceBank';

const g = globalThis as unknown as { process: { env: Record<string, string | undefined> }; PC_STAGES?: unknown };
if (g.process.env.JOURNEY_LONG === '1') {
  g.PC_STAGES = {
    get bank() { return PALACE_BANK_ON.on; }, set bank(v: boolean) { PALACE_BANK_ON.on = v; },
    get brook() { return PALACE_BROOK_ON.on; }, set brook(v: boolean) { PALACE_BROOK_ON.on = v; },
  };
  Object.assign(g.process.env, { MEASURE: '1', PC_LENS: '1', PC_FULL: '1', PC_DIGEST: '1', PC_PAIR: '1', PC_GROUND: '60,70,774,840', PC_HEAD: '7172f57e', PC_COURT: 'eastward', PC_VAR: 'built,nobankbrook', PC_HP: '7', PC_SEEDS: g.process.env.PC_TRY ?? '20', PC_FROM: g.process.env.PC_TRY ? '1001' : '1', PC_TRACE: g.process.env.PC_TRY ? '1' : '0', PC_BOT: 'launch' });
  await import('./palaceCourts.measure.test');
} else it.skip('the east ward with the bank and without it: only in the long form (JOURNEY_LONG=1)', () => {});
