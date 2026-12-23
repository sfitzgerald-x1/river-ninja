// The garden and out over the drawbridge, archer 3014 shooting, the player keeping his place for 3 s from each swing: 20 fights at 7 hearts and 20 at 5, seeds 1 to 20, with what he had of each of her
// draws before him (in the picture and clear, in the picture but hidden, or outside it: PCU).
// One row of palaceCourts.measure.test.ts for GitHub's "Tests on demand"; asleep in every run but the long form (JOURNEY_LONG=1). Never merged.
import { it } from 'vitest';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
if (env.JOURNEY_LONG === '1') {
  Object.assign(env, { MEASURE: '1', PC_LENS: '1', PC_FULL: '1', PC_DIGEST: 'short', PC_HEAD: '20ef9739', PC_COURT: 'gardenout', PC_VAR: 'told', PC_HP: '7,5', PC_SEEDS: '20', PC_BOT: 'launch', PC_STAND: '3' });
  await import('./palaceCourts.measure.test');
} else it.skip('only in the long form', () => {});
