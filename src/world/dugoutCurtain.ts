// THE CURTAIN BEFORE THE DUGOUT (the user: "The entrance should be thickly covered in bamboo to hide it"). Behind the maze's dead end D5 a gap in
// the rock leads to a hidden bay. The forest's own scatter, one cane per m², is a thicket he can see through; here stand six and a half, so that from the
// path he sees only canes. This is the RECORD alone (`Level.canePatches`): World Art draws the canes. Nothing here is solid, he walks through.
import type { Level } from '../core/contract';
import { box3 } from '../core/math';
import { DUGOUT } from './dugoutOn';

export const DUGOUT_CURTAIN = {
  id: 1,
  /** from the rock's face past the middle of D5's clearing. The clearing and the trail's end stay open: World Art plants round them. The canes thin out
   *  toward the box's edge, so far east they still stand thick beside the clearing, in front of the hump and its boulders (from there he is to see
   *  only bamboo). And 3 m and more past the gap (z 646 to 650) on both sides: he looks in at a slant too */
  x0: -47.5,
  x1: -36.5,
  z0: 643,
  z1: 655,
  /** well under and over the floor there (66.5): the box counts on the plan */
  y0: 60,
  y1: 75,
  /** canes per m² in all, the forest's own one per m² among them */
  perM2: 6.5,
} as const;

/** Sets the curtain's record on the level. The switch is read on every call: off, the level is left as it is, without the field. */
export function dugoutCurtain(level: Level): void {
  if (!DUGOUT.on) return;
  const C = DUGOUT_CURTAIN;
  level.canePatches = [...(level.canePatches ?? []), { id: C.id, box: box3(C.x0, C.y0, C.z0, C.x1, C.y1, C.z1), perM2: C.perM2 }];
}
