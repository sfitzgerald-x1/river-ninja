// THE WATER OF THE MOAT ROUND THE BANDIT KING'S FORT: fills the bed `banditMoat.ts` digs, behind the SAME switch and in the same late job, so that
// ground and water are only ever on together. Two still waters at the river's own height (3.40), FIXED numbers for every seed:
//  - RING, from the river in the south-east round the south, the west and the north to the causeway's west front;
//  - EAST, from the causeway's east front into the pool under the river's small fall.
// Both end 0.3 m BEHIND the sheer faces of the culvert's fronts, so no gap shows where the stone meets the water.
// THE RIVER beside the fort began to sink before the southern mouth: its points there come up to the moat's height, so that no step stands where the
// strip's round end lies in it, and it is wider there (`RIVER_AT_MOUTH`); it drops after them.
// THE CAUSEWAY (x -6 … 2) stays dry earth: the culvert is only drawn (`BANDIT_MOAT_CULVERT`, src/render/world/moatCulvert.ts).
import type { River } from '../core/contract';
import { BANDIT_MOAT, BANDIT_MOAT_LAST, BANDIT_MOAT_ON } from './banditMoat';
import type { LevelBuilder } from './builder';

/** One point of a strip: [x, z, the water's width there]. */
export type MoatPoint = readonly [x: number, z: number, width: number];

/** EVERY NUMBER OF THE TWO STRIPS (tuned with `banditMoatWater.test.ts`) */
export const BANDIT_MOAT_STRIPS: { readonly ring: readonly MoatPoint[]; readonly east: readonly MoatPoint[] } = {
  ring: [
    // the southern mouth: it opens like a fan into the bay `BANDIT_MOAT.mouth` digs, and ends inside the river
    [24, -170.6, 12.7], [22.7, -167.7, 11.1], [19.2, -165.6, 9.6], [16.2, -165.7, 8], [14.5, -166, 6.4],
    // south, under the hill's rock
    [8, -166, 6.2], [-8, -166, 6.2], [-23, -166, 6.4],
    // the south-west corner, west, the north-west corner
    [-26.5, -166, 8.2], [-28.1, -165.3, 9], [-28.2, -161, 7.2], [-28.2, -140, 7], [-28.2, -120, 7], [-28.1, -115.8, 7.8], [-26.5, -115, 6.4],
    // north, narrow beside the way out (x -20 … -18), to the causeway's west front
    [-23.5, -115, 4], [-21.4, -115.1, 3.8], [-20.2, -115.8, 2.3], [-17.8, -115.8, 2.3], [-16.6, -115.1, 3.8], [-14, -115, 4],
    [-12, -115.15, 3.7], [-10, -115.6, 2.75], [-8, -115.85, 2.3], [-7.7, -115.85, 2.3],
  ],
  east: [
    // from the causeway's east front into the pool
    [3.7, -115.85, 2.3], [4, -115.85, 2.3], [6, -115.6, 2.75], [8, -115.15, 3.7], [9.6, -114.2, 5.9], [13, -114.35, 5.3], [17, -114.35, 5.3],
  ],
};

/** The river's points at the southern mouth, [x, z, the height each comes up to, the width it widens to]: it slows and spreads before the bay, level with
 *  the moat, and draws together again below it (5 m wide before and after). Fitted with the ring's first points to the ground's 3.40 line. */
export const RIVER_AT_MOUTH: readonly (readonly [x: number, z: number, y: number, width: number])[] = [
  [20, -158, 3.4, 6.2], [22.6, -160.3, 3.4, 7.3], [26.4, -163.7, 3.4, 8.2], [29, -166, 3.4, 9], [29.6, -169.4, 3.395, 9.3], [30.9, -176.6, 3.385, 7.4], [31.5, -180, 3.33, 5],
];
/** How far (m) a point may lie from its place above: its neighbours are 3 m away and more. */
const PLACE_TOLERANCE = 0.5;

/** THE CULVERT's two mouths, for whoever draws them: `x` is the front's sheer face, `z` the arch's middle, `face` the side along x it looks to, `top`
 *  the fronts' top; the opening is `width` wide and stands `height` over the water. Data only: no solid, no zone, no decor */
export const BANDIT_MOAT_CULVERT = {
  width: 1.2,
  height: 1.9,
  top: 6.02,
  mouths: [
    { x: BANDIT_MOAT.fronts[0][0], z: -115.9, face: -1 },
    { x: BANDIT_MOAT.fronts[1][2], z: -115.9, face: 1 },
  ],
} as const;

/** FOR THE TESTS ONLY: off, the ground is dug and stays dry (the level the water is compared with). The game never touches it. */
export const BANDIT_MOAT_WATER_STEP = { on: true };

const still = (strip: readonly MoatPoint[]): River => ({
  points: strip.map(([x, z]) => ({ x, y: z })),
  widths: strip.map(([, , width]) => width),
  surfaceY: strip.map(() => BANDIT_MOAT.water),
  flow: 0,
});

/** The moving river's record that holds every point of `RIVER_AT_MOUTH`, and their indices in it: found by place, never by index. */
function riverAtMouth(rivers: readonly River[]): { river: River; at: number[] } {
  for (const river of rivers) {
    if (river.flow === 0) continue;
    const at = RIVER_AT_MOUTH.map(([x, z]) => river.points.findIndex((p) => Math.hypot(p.x - x, p.y - z) <= PLACE_TOLERANCE));
    if (at.every((i) => i >= 0)) return { river, at };
  }
  throw new Error(`the moat's water: no moving river has points at ${RIVER_AT_MOUTH.map(([x, z]) => `(${x}, ${z})`).join(', ')} (within ${PLACE_TOLERANCE} m): its course beside the Bandit King's fort has moved`);
}

/** Fills the moat; run right after `applyBanditMoat`, on the same builder. Returns the number of waters added.
 *  (No `leg`: no river of the journey carries one at this stage; the preview's `stampLegs` gives all of them theirs afterwards.) */
export function applyBanditMoatWater(b: LevelBuilder): number {
  if (!BANDIT_MOAT_ON.on || !BANDIT_MOAT_WATER_STEP.on || BANDIT_MOAT_LAST.cells === 0) return 0;
  const { river, at } = riverAtMouth(b.rivers);
  at.forEach((i, k) => {
    river.surfaceY[i] = Math.max(river.surfaceY[i], RIVER_AT_MOUTH[k][2]);
    river.widths[i] = Math.max(river.widths[i], RIVER_AT_MOUTH[k][3]);
  });
  const waters = [still(BANDIT_MOAT_STRIPS.ring), still(BANDIT_MOAT_STRIPS.east)];
  for (const w of waters) b.river(w);
  return waters.length;
}
