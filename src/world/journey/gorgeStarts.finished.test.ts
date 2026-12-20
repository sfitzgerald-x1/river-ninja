// gorgeStarts.test.ts ON THE FINISHED LEVEL, its single-seed proofs on SEED 1: the same test body, every composeLegN(seed)
// returning the real buildJourney(seed) (see ./mode.ts). Runs in npm run check and CI by default, beside the composed suite.
import { setFinishedMode } from './mode';
setFinishedMode(true, 1);
await import('./gorgeStarts.test');
