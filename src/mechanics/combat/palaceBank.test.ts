// THE ROW of `palaceBank.measure.test.ts`: two blades chase the player over the bank by the palace's east wall and walk home, with the cut
// and without it. Asleep unless JOURNEY_LONG=1. BANK_TRY=n: n runs from seed 1001 instead, with a line a second.
// JOURNEY_LONG=1 npx vitest run src/mechanics/combat/palaceBank.test.ts --maxWorkers=1
import { it } from 'vitest';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
if (env.JOURNEY_LONG === '1') {
  Object.assign(env, { MEASURE: '1', PC_LENS: '1', PC_HEAD: '7172f57e', BANK_SEEDS: env.BANK_TRY ?? '20', BANK_FROM: env.BANK_TRY ? '1001' : '1', BANK_TRACE: env.BANK_TRY ? '1' : '0' });
  const { PALACE_BANK_ON, PALACE_BROOK_ON } = await import('../../world/palaceBank'), { buildJourney } = await import('../../world/ascent/journey');
  // BANK_ONLY=bank | brook: `off` without that one alone (the default: without both)
  const built = (on: boolean) => () => {
    const off = (k: string) => !on && (env.BANK_ONLY ?? k) === k;
    PALACE_BANK_ON.on = !off('bank');
    PALACE_BROOK_ON.on = !off('brook');
    try { return buildJourney(1); } finally { PALACE_BANK_ON.on = PALACE_BROOK_ON.on = true; }
  };
  (globalThis as unknown as { BANK_LEVELS: unknown }).BANK_LEVELS = { on: built(true), off: built(false) };
  await import('./palaceBank.measure.test');
} else it.skip('two blades over the bank by the east wall: only in the long form (JOURNEY_LONG=1)', () => {});
