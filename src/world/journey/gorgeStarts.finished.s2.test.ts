// gorgeStarts ON THE FINISHED LEVEL, seed 2: THE LONG FORM ONLY (`JOURNEY_LONG=1`; the lead's gate runs it on every level pick).
// The same test body, every composeLegN(seed) returning the leg-shaped view of the real buildJourney(seed) (./mode.ts). By
// default every PR runs the cheap checks on the finished level instead (finished.default.test.ts).
import { it } from 'vitest';
import { longForm, setFinishedMode } from './mode';
setFinishedMode(true, 2);
if (longForm()) await import('./gorgeStarts.body');
else it.skip('gorgeStarts on the finished level (seed 2): the long form only (JOURNEY_LONG=1)', () => {});
