// THE GORGE's WATER AND THE LOWER RIVER AS ONE STREAM (the user, of two pieces of water that met at a hard edge: "this should just
// connect to the wider river"). The gorge is cut with a river record of its own, rim to rim, and the narrow lower river laid end to
// end with it at the cliff (`valleyGorge.ts`): drawn, the narrow one's round end lies on the wide one, with a dark band across. Here
// they become one record.
//  - A river's edge is measured from the nearest stretch of its middle line, so a bend or a change of width leaves dry floor beside
//    it. So the middle line drifts evenly down the whole gorge to where the lower river starts, always wide enough to reach under
//    both rims' faces; and it narrows only south of the cut's floor, where the banks stand over the water and hide it.
// Nothing else changes: the ground, the zones, the waterfall, and the lower river from `narrow` on.
// Call after the gorge is cut.
import type { Level, River } from '../core/contract';
import { smoothstep } from '../core/math';
import { VALLEY_GORGE, VALLEY_GORGE_OF } from './valleyGorge';

export const GORGE_RIVER = {
  /** the last row at the gorge's width, and the first at the lower river's (the floor's first row is z 658; the bank's, 656) */
  wide: 656.7,
  narrow: 651.5,
  /** rows between them, so that the water's pattern follows without a fold */
  steps: 10,
  /** it starts narrowing at once, by this much more than an even ease: the first bank rows are low on some seeds, and the water
   *  must not reach in over them */
  early: 0.45,
  /** of water under each rim's face */
  under: 0.5,
};

export function joinGorgeRiver(level: Level): void {
  if (!VALLEY_GORGE.on || !VALLEY_GORGE_OF.has(level)) return;
  const G = GORGE_RIVER;
  const end = (r: River) => r.points[r.points.length - 1];
  const gorge = level.rivers.find((r) => r.points.length === 2 && r.points[0].y > VALLEY_GORGE.z1 - 4 && Math.abs(end(r).y - VALLEY_GORGE.z0) < 3);
  const lower = gorge && level.rivers.find((r) => r !== gorge && Math.abs(r.points[0].y - end(gorge).y) < 0.01 && Math.abs(r.points[0].x - end(gorge).x) < gorge.widths[1] / 2);
  if (!gorge || !lower) throw new Error('the gorge river: its two records not found');
  const [top] = gorge.points;
  const [west, east] = [top.x - gorge.widths[0] / 2, top.x + gorge.widths[0] / 2];
  const water = gorge.surfaceY[0];
  // (the lower river at the row it narrows to)
  let k = 1;
  while (lower.points[k].y > G.narrow) k++;
  const [a, b] = [lower.points[k - 1], lower.points[k]];
  const f = (G.narrow - a.y) / (b.y - a.y);
  const mix = (p: number, q: number) => p + (q - p) * f;
  const mouth = { x: mix(a.x, b.x), y: G.narrow };
  const across = (x: number) => 2 * (Math.max(x - west, east - x) + G.under);
  const [w0, w1] = [across(mouth.x), mix(lower.widths[k - 1], lower.widths[k])];
  const s1 = mix(lower.surfaceY[k - 1], lower.surfaceY[k]);
  // (eased by the width's ratio, not its metres: each row narrows by about the same share, so the pattern is squeezed evenly)
  const rows = Array.from({ length: G.steps + 1 }, (_, i) => {
    const t = i / G.steps;
    return { z: G.wide + (G.narrow - G.wide) * t, w: w0 * (w1 / w0) ** (smoothstep(0, 1, t) + G.early * t * (1 - t) ** 2), s: water + (s1 - water) * t };
  });
  const joined: River = {
    ...lower,
    points: [{ ...top }, ...rows.map((q) => ({ x: mouth.x, y: q.z })), ...lower.points.slice(k)],
    widths: [across(top.x), ...rows.map((q) => q.w), ...lower.widths.slice(k)],
    surfaceY: [water, ...rows.map((q) => q.s), ...lower.surfaceY.slice(k)],
  };
  level.rivers = level.rivers.flatMap((r) => (r === gorge ? [joined] : r === lower ? [] : [r]));
}
