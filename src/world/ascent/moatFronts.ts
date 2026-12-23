// THE CULVERT's TWO STONE FRONTS in the moat round the Bandit King's fort (`banditMoat.ts`). An earth causeway carries the road over the moat to the
// north breach; an arch is DRAWN on a small, steep stone front on each side of it, so that the water looks as if it ran through under the road.
//  These are the fronts themselves: two solid blocks from the walls' foot to the bank, a sheer face to the water, their footprints
//  `BANDIT_MOAT.fronts`. Nothing runs through them, and the ground behind them is the causeway.
//  THE TOP is walked on like the road beside it (so no `slideTop`), 2 cm over it, so that no grass shows through. Not climbable: the way out of the
//  water is the bank beside each block.
// Only where the moat is dug in this level. No other piece gets another number: the two take ids far below 0 (which of the low ones are free
// changes with the switches of the copings), and they stand in the list beside the fort's own stones (`lowWall.test.ts`: the palace's coping is the last).
import type { Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { BANDIT_MOAT, hasBanditMoat } from '../banditMoat';

export const MOAT_FRONTS = {
  tag: 'moat-front',
  /** the road is 6.0; the ground inside a footprint reaches 6.001 */
  top: 6.02,
  /** the moat's bed is 2.7 */
  foot: 2,
  /** the top of the fort's north wall, by which it is found (its outer face is the line the fronts start from) */
  wallTop: 13,
} as const;

/** the piece of the fort's north wall a front stands against: its outer face on the front's back line, its top at `wallTop`, beside the front in x */
export function moatFrontWall(level: Level, [x0, z0, x1]: readonly [number, number, number, number]): Solid | undefined {
  return level.solids.find(({ box }) => Math.abs(box.max.z - z0) < 0.01 && Math.abs(box.max.y - MOAT_FRONTS.wallTop) < 0.01 && box.min.x < x1 && box.max.x > x0);
}

/** Adds the two fronts; returns their ids ([] where no moat is dug). */
export function addMoatFronts(level: Level): number[] {
  if (!hasBanditMoat(level.terrain)) return [];
  const F = MOAT_FRONTS;
  const used = new Set(level.solids.map((s) => s.id));
  let id = -2100;
  return BANDIT_MOAT.fronts.map((front) => {
    const [x0, z0, x1, z1] = front;
    const wall = moatFrontWall(level, front);
    while (used.has(id)) id--;
    const at = level.solids.map((s) => wall?.group !== undefined && s.group === wall.group).lastIndexOf(true);
    level.solids.splice(at < 0 ? level.solids.length : at + 1, 0, {
      id,
      box: box3(x0, F.foot, z0, x1, F.top, z1),
      material: 'stone',
      tag: F.tag,
      ...(wall?.group !== undefined ? { group: wall.group } : {}),
      ...(wall?.leg !== undefined ? { leg: wall.leg } : {}),
    });
    return id--;
  });
}
