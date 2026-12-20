// leg3 ON THE FINISHED LEVEL, seed 1: THE LONG FORM ONLY (`JOURNEY_LONG=1`; the lead's gate runs it on every level pick).
// The same test body, every composeLegN(seed) returning the leg-shaped view of the real buildJourney(seed) (./mode.ts). By
// default every PR runs the cheap checks on the finished level instead (finished.default.test.ts).
import { it } from 'vitest';
import { longForm, setFinishedMode } from './mode';
setFinishedMode(true, 1);
if (longForm()) await import('./leg3.body');
else it.skip('leg3 on the finished level (seed 1): the long form only (JOURNEY_LONG=1)', () => {});
