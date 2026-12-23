// "Is this ground too steep to stand on?": the one rule for it. The player's motor and the world's reach search both ask here.
// It answers for the TERRAIN only: whether a solid carries him there instead, and whether he has the headroom, are the caller's own questions.
// The motor's steps depend on these results bit for bit: keep the order of the operations.
import { BODY_SIZE, MAX_WALK_SLOPE_DEG } from './contract';
import type { Vec3 } from './math';
import type { Heightfield } from './terrain';

/** m: what stands higher than this over the ground under him is no step any more (the player's MOVE.stepHeight). */
export const STAND_STEP = 0.4;
/** The uphill sample of the lip exception must be within this of the footprint support (m). */
export const STAND_LIP_TOL = 0.1;

const BODY_R = BODY_SIZE.player.radius;
/** Ground whose normal y is below this is steeper than MAX_WALK_SLOPE_DEG. */
const WALK_NY = Math.cos((MAX_WALK_SLOPE_DEG * Math.PI) / 180);

/**
 * Core's terrain support under a footprint at (x, z): the highest of the five points the terrain carries him on, his centre and the
 * corners at 0.9 of his radius.
 */
export function footprintHeight(t: Heightfield, x: number, z: number): number {
  const r = BODY_R * 0.9;
  return Math.max(t.height(x, z), t.height(x - r, z - r), t.height(x - r, z + r), t.height(x + r, z - r), t.height(x + r, z + r));
}

/**
 * BEHIND A CLIFF'S TOP EDGE: does the ground under his feet carry him although the averaged normal `n` is too steep? (Asked only where
 * `n` is: it must lean, a level one has no uphill.)
 * The terrain normal is taken over half a grid cell to each side (1 m on the journey), so there it averages
 * the drop into the gentle ground his feet are on, and calls that too steep. Where that ground rises toward the edge he hung there: too
 * steep to stand, and "downhill" by the average was uphill under his feet. So the ground under his feet decides, but only
 *  - where the average looks further than his own footprint does (on a finer grid it is no average over an edge);
 *  - where that ground does not climb the way the average calls uphill, and as far as the average looks that way nothing stands higher than
 *    a step over it: the steepness is the drop's. At the FOOT of a bank it is the bank's, and nothing changes there;
 *  - and only when all five points core stands him on (the centre, the four corners) are joined by ground within the walk limit: a ledge
 *    narrower than his feet never is.
 */
export function behindEdge(t: Heightfield, x: number, z: number, n: Vec3, minNormalY: number): boolean {
  const r = BODY_R * 0.9;
  const reach = t.data.cellSize * 0.5, h = Math.hypot(n.x, n.z);
  if (reach <= r) return false;
  const c = t.height(x, z);
  for (let d = 0.25; d <= 1; d += 0.25) if (t.height(x - (n.x / h) * reach * d, z - (n.z / h) * reach * d) > c + STAND_STEP) return false;
  const nw = t.height(x - r, z - r), ne = t.height(x + r, z - r), sw = t.height(x - r, z + r), se = t.height(x + r, z + r);
  if ((ne + se - nw - sw) * -n.x + (sw + se - nw - ne) * -n.z > 1e-6) return false;
  const grade = Math.sqrt(1 - minNormalY * minNormalY) / minNormalY, side = 2 * r * grade, half = Math.SQRT2 * r * grade;
  return Math.max(Math.abs(nw - ne), Math.abs(sw - se), Math.abs(nw - sw), Math.abs(ne - se)) <= side &&
    Math.max(Math.abs(c - nw), Math.abs(c - ne), Math.abs(c - sw), Math.abs(c - se)) <= half;
}

/**
 * Is the terrain at (x, z), with its normal `n` there, really too steep for him to stand on? Also steep a body radius UPHILL: a steep
 * centre normal with the flat top right uphill is a rounded lip the footprint already stands on, not a slope.
 */
export function tooSteepToStand(t: Heightfield, x: number, z: number, n: Vec3, minNormalY: number = WALK_NY): boolean {
  if (n.y >= minNormalY) return false;
  const h = Math.hypot(n.x, n.z);
  if (h < 1e-9) return true;
  if (behindEdge(t, x, z, n, minNormalY)) return false;
  const ux = x - (n.x / h) * BODY_R;
  const uz = z - (n.z / h) * BODY_R;
  if (t.normal(ux, uz).y < minNormalY) return true;
  // the lip exception needs the walkable uphill sample to BE the support (S1b): within STAND_LIP_TOL of the five-point
  // footprint support there — an unrelated shelf nearby does not count
  return Math.abs(t.height(ux, uz) - footprintHeight(t, x, z)) > STAND_LIP_TOL;
}
