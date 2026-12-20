// gorgeStarts.test.ts (the start matrices) ON THE FINISHED LEVEL, SEED 2: THE LONG FORM ONLY (`JOURNEY_LONG=1`; the lead's
// gate runs it on every level pick). By default CI runs the matrices on seed 1, the seed the game ships (gorgeStarts.finished.test.ts).
import { it } from 'vitest';
import { longForm, setFinishedMode } from './mode';
setFinishedMode(true, 2);
if (longForm()) await import('./gorgeStarts.test');
else it.skip('the start matrices on seed 2: the long form only (JOURNEY_LONG=1)', () => {});
