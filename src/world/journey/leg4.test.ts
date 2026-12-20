// leg4's suite on the COMPOSED legs: THE LONG FORM ONLY (`JOURNEY_LONG=1`; the lead's CI budget: by default every PR runs the
// cheap checks on the finished level, finished.default.test.ts). The body is leg4.body.ts.
import { it } from 'vitest';
import { longForm } from './mode';
if (longForm()) await import('./leg4.body');
else it.skip('leg4 (composed legs): the long form only (JOURNEY_LONG=1)', () => {});
