// THE HEAVY'S STAND-OFF, accepted by name (the Mechanics Lead, 2026-12-23): on the steep foot of the hillside round his yard he cannot reach a player, and
// neither can win from it: his armour turns the shurikens (at most 3 of 180 health lost in a minute, measured). These are the places tried on seed 1
// (sakuraPerch.measure.test.ts); on the two marked `struck` he does reach him. If his armour or his leash changes, that test says so.
import type { Vec3 } from '../core/math';

export const HEAVY_STANDOFF = {
  places: [
    [66.8, 7.6, -179.7], [66.8, 7.6, -178.9], [21.1, 5.9, -178.9], [39.1, 3.8, -184.9], [29.4, 6.9, -193.9], [25.6, 6.3, -186.4],
    [70.6, 6.1, -171.4], [68.3, 6.6, -184.9], [66.8, 6.0, -174.4], [23.4, 6.2, -182.7], [27.1, 7.0, -190.2], [36.9, 3.8, -182.7],
  ] as const,
  struck: [[39.1, 3.8, -184.9], [36.9, 3.8, -182.7]] as const,
  /** health he may lose in a one-minute stand on any of them, whatever becomes of the player */
  lost: 24,
  /** m: the rest of the strip lies this near to a named place, and no higher over it */
  near: 8, over: 0.1,
};

/** THE LIEUTENANT'S STAND-OFF, by name (the Mechanics Lead, 2026-12-23): places a player can stand above the lieutenant with no way up for him, accepted because
 *  he raises his guard and loses no more than the hand and one refill: 32 of 130 in a one-minute stand, thrown at all the while (sakuraPerch.measure.test.ts,
 *  row 3: 0 of 40 fell on main 2a3e8b96; if one of them ever costs him more, that row is red and this name does not protect it). Open by name: alone he never swings at a player who jumps
 *  up and down the bank at the last of them */
export const LIEUTENANT_STANDOFF = {
  places: [[75.0, 6.7, -168.7], [69.0, 6.5, -173.2], [72.0, 6.6, -170.9], [78.0, 6.4, -166.4], [75.8, 6.5, -167.9]] as const,
  lost: 32,
  /** m: these five and no more: the row's own grid, a step either way */
  near: 0.8, over: 0.1,
};

interface Standoff { places: readonly (readonly [number, number, number])[]; near: number; over: number }
/** ground of an accepted stand-off: beside a named place, and no higher than the highest of them */
export const onStandoff = (q: Vec3, of: Standoff = HEAVY_STANDOFF) => q.y <= Math.max(...of.places.map((p) => p[1])) + of.over
  && of.places.some((p) => Math.hypot(p[0] - q.x, p[2] - q.z) <= of.near);
