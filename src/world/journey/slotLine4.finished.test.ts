// slotLine4 ON THE FINISHED LEVEL: THE LONG FORM ONLY (`JOURNEY_LONG=1`; the lead's gate runs it on every level pick).
// The same test body, every composeLegN(seed) returning the leg-shaped view of the real buildJourney(seed) (./mode.ts). By
// default every PR runs the cheap checks on the finished level instead (finished.default.test.ts).
import { it } from 'vitest';
import { longForm, setFinishedMode } from './mode';
setFinishedMode(true);
if (longForm()) await import('../../mechanics/player/slotLine4.test');
else it.skip('slotLine4 on the finished level: the long form only (JOURNEY_LONG=1)', () => {});
