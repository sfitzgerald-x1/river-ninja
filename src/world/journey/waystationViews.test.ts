// waystationViews's suite on the COMPOSED legs: THE LONG FORM ONLY (`JOURNEY_LONG=1`; the lead's CI budget: by default every PR runs the
// cheap checks on the finished level, finished.default.test.ts). The body is waystationViews.body.ts.
import { it } from 'vitest';
import { longForm } from './mode';
if (longForm()) await import('./waystationViews.body');
else it.skip('waystationViews (composed legs): the long form only (JOURNEY_LONG=1)', () => {});
