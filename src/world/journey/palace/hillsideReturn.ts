// THE CLOSED STRIP OUTSIDE THE WEST WALLS: between the palace's west walls and the steep rock behind them (`palaceSlope.ts`) the hill's foot lies
// about 71 m high. No one is meant to come there and nobody could walk out again, so its ground gives the player back, unhurt, to the last safe
// ground he stood on: the court he climbed out of, never a later one (the Mechanics Lead, 2026-12-22). `deepWater`, like the pocket by the
// Shogun's hall; `returnOnly`, because the courts' fights are 1 m away on the other side of the wall: whoever looks ahead passes over it. The boxes begin at the walls' OUTER faces (ground within 0.5 m of such a zone is no safe ground: the walls are 1 m
// thick) and end well under their tops.
import type { Level } from '../../../core/contract';
import { box3 } from '../../../core/math';
import { STRETCH_OF } from '../../stretch';
import { PALACE_BY } from './kit';

export const HILLSIDE = {
  tag: 'closed hillside',
  y0: 60, y1: 76, x0: -90,
  /** [the walls' outer face, z from, z to]: beside the drill yard, the lane, the hall, the alleys and the north-west yard */
  strips: [[-40.5, 788.6, 822], [-41, 822, 833], [-42, 833, 869], [-58, 869, 935]] as [number, number, number][],
};

export function returnFromHillside(level: Level): void {
  const H = HILLSIDE, rec = STRETCH_OF.get(level);
  for (const [x1, z0, z1] of H.strips) {
    const id = Math.max(0, ...level.zones.map((z) => z.id)) + 1;
    level.zones.push({ id, kind: 'deepWater', box: box3(H.x0, H.y0, z0, x1, H.y1, z1), tag: H.tag, returnOnly: true });
    if (rec) (rec.replaced ??= []).push({ kind: 'zone', id, by: PALACE_BY, added: true });
  }
}

/** THE SPRING's SHELF: the bed of the spring in the rock over the wards (y 92.5; he could stand in it at x 84.65 to 85.45, z 900.45 to 911.40, seeds 1 to
 *  12), from which its fall drops. Nobody has got there; whoever does is given back, like on the strip (the Mechanics Lead, 2026-12-23). A zone and not
 *  rock, which would take the fall away. Its top ends under the mountain's edge beside it (104.0 and higher). */
export const SPRING_SHELF = { tag: 'closed shelf', x0: 83, x1: 87, y0: 92, y1: 104, z0: 900, z1: 914 };

/** THE CREASE at the map's north edge, over 30 m beyond the upper ward: its low last row (85.1 at (58, 990)), where of 470 bodies let fall on it 240 still
 *  hung between the rocks after 8 s (World Terrain; the Mechanics Lead, 2026-12-23). Not above 106: the rock's top beside it begins at 106.9. */
export const NORTH_CREASE = { tag: 'closed crease', x0: 50, x1: 61, y0: 84, y1: 106, z0: 988, z1: 990 };

export const returnFromShelf = (level: Level): void => returnFrom(level, SPRING_SHELF);
export const returnFromCrease = (level: Level): void => returnFrom(level, NORTH_CREASE);
function returnFrom(level: Level, S: typeof SPRING_SHELF): void {
  const id = Math.max(0, ...level.zones.map((z) => z.id)) + 1;
  level.zones.push({ id, kind: 'deepWater', box: box3(S.x0, S.y0, S.z0, S.x1, S.y1, S.z1), tag: S.tag, returnOnly: true });
  const rec = STRETCH_OF.get(level);
  if (rec) (rec.replaced ??= []).push({ kind: 'zone', id, by: PALACE_BY, added: true });
}
