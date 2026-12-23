// The garden and out over the drawbridge, archer 3014 shooting, the pagoda opened inside: he goes up first and assassinates her from behind,
// then fights the court (each climb: PCK). 20 fights at 7 hearts and 20 at 5, seeds 1 to 20.
// One row of palaceCourts.measure.test.ts for GitHub's "Tests on demand"; asleep in every run but the long form (JOURNEY_LONG=1). Never merged.
import { it } from 'vitest';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
if (env.JOURNEY_LONG === '1') {
  Object.assign(env, { MEASURE: '1', PC_LENS: '1', PC_FULL: '1', PC_DIGEST: 'short', PC_HEAD: '20ef9739', PC_COURT: 'gardenout', PC_VAR: 'goesup', PC_HP: '7,5', PC_SEEDS: '20', PC_BOT: 'launch' });
  await import('./palaceCourts.measure.test');
} else it.skip('only in the long form', () => {});
