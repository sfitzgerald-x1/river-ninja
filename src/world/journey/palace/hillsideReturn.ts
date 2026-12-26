// THE CLOSED STRIP OUTSIDE THE WEST WALLS: between the palace's west walls and the steep rock behind them (`palaceSlope.ts`) the hill's foot lies
// about 71 m high. No one is meant to come there and nobody could walk out again, so its ground gives the player back, unhurt, to the last safe
// ground he stood on: the court he climbed out of, never a later one (the Mechanics Lead, 2026-12-22). `deepWater`, like the pocket by the
// Shogun's hall; `returnOnly`, because the courts' fights are 1 m away on the other side of the wall: whoever looks ahead passes over it. The boxes begin at the walls' OUTER faces (ground within 0.5 m of such a zone is no safe ground: the walls are 1 m
// thick) and end well under their tops.
import type { Level } from '../../../core/contract';
import { box3 } from '../../../core/math';
import { STRETCH_OF } from '../../stretchRecord';
import { PALACE_BY } from './kit';

export const HILLSIDE = {
  tag: 'closed hillside',
  y0: 60, y1: 77, x0: -90,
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
