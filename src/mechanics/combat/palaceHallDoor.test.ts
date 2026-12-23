// THE ROWS of `palaceHallDoor.measure.test.ts`: the audience hall by its new door, who notices him (NOTICED), who answers a throw from outside
// (THROWN), who heals (HEALING); one test each, `-t THROWN` picks one. Asleep unless JOURNEY_LONG=1. HALL_TRY=n: n runs from seed 1001 instead, with
// a line a second.
// JOURNEY_LONG=1 npx vitest run src/mechanics/combat/palaceHallDoor.test.ts --maxWorkers=1
import { it } from 'vitest';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
if (env.JOURNEY_LONG === '1') {
  // (PC_LENS: the camera of the 'launch' rows, `palaceGate1Gate.test.ts`)
  Object.assign(env, { MEASURE: '1', PC_LENS: '1', PC_HEAD: '81270d57', HALL_SEEDS: env.HALL_TRY ?? '20', HALL_FROM: env.HALL_TRY ? '1001' : '1', HALL_TRACE: env.HALL_TRY ? '1' : '0' });
  await import('./palaceHallDoor.measure.test');
} else it.skip('the audience hall by its new door: only in the long form (JOURNEY_LONG=1)', () => {});
