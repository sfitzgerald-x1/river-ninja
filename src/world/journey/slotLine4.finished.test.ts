// The movement coder's `src/mechanics/player/slotLine4.test.ts` ON THE FINISHED LEVEL (the lead: gorge proofs run on the finished
// level): its body unchanged, every composeLegN(seed) it calls returning the real buildJourney(seed) (see ./mode.ts). The
// file lives here so the movement coder's own file does not change.
import { setFinishedMode } from './mode';
setFinishedMode(true);
await import('../../mechanics/player/slotLine4.test');
