// ROCKS ON THE OPEN SNOW ABOVE THE CLIFF (the forest owner's order; the user's new valley).
//  THE LOOKOUT: from the flat shelf the cliff's edge hides the maze below. This natural ledge — a broken slab, sheer toward the
//  valley and at both ends — stands at the very edge and leans out over it; one rough way of uneven slabs bends up to it from the
//  north, each ≤ 0.38 m over the last: walked, no jump. Its top (3 × 3 m clear) is meant to be stood on. Nothing of it hangs lower
//  than the cliff's edge, so the cliff gains no hold from below.
// Runs after THE LIFT (`newValley.ts`), on the finished ground; every height is read from it. Tag 'snow-crag', not 'rock': the
// hunters' forest clears solids tagged 'rock' from its ground.
import type { Level, Solid } from '../core/contract';
import { box3 } from '../core/math';
import { Heightfield } from '../core/terrain';
import { NORTH_LIFT, NORTH_LIFT_OF } from './northLift';
import type { StretchRecord } from './stretch';

export const SNOW_ROCKS = {
  by: 'the snow rocks',
  /** every piece of a crag; `walk`: the pieces he is meant to walk on (the ledge's top and its way up) */
  tag: 'snow-crag',
  walk: 'snow-crag-top',
  /** `top`: over the highest ground under the ledge; the clear standing place: x ± half, z0 … z1 */
  lookout: { x: 54, half: 1.5, z0: 656.9, z1: 659.9, top: 3 },
};
/** THE LEDGE, piece by piece: [x0, z0, x1, z1] about x 54 (z is the level's), and the top over the shelf (`t`), or under the ledge's
 *  own top (`u`). The cliff's edge row is z 658; a piece south of it hangs, `thick` deep. */
type Piece = { r: [number, number, number, number]; u: number; thick?: number; walk?: boolean };
const EDGE = NORTH_LIFT.z;
const LEDGE: Piece[] = [
  // the slab: three broken plates at one height, their edges out of line, out over the drop
  { r: [-1.5, 656.9, 1.5, EDGE], u: 0, thick: 1.15, walk: true },
  { r: [-0.7, 656.5, 1.9, EDGE], u: 0, thick: 0.9, walk: true },
  { r: [-1.5, EDGE, 1.5, 659.9], u: 0, walk: true },
  { r: [-2.1, EDGE, 0.4, 660.5], u: 0, walk: true },
  // what it broke from: sheer shoulders at both ends, lower, rough
  { r: [-3.7, EDGE, -2.1, 660.9], u: 0.95 },
  { r: [-3.2, 657.3, -1.5, EDGE], u: 1.3, thick: 0.8 }, // (up to the slab: a gap here was a slot over the drop)
  { r: [-4.6, 658.7, -3.7, 660.2], u: 2.05 },
  { r: [3.0, 658.5, 3.8, 659.8], u: 2.3 }, // (inside the gorge's rim, x 58)
];
/** THE WAY UP (the forest owner: "no row of even steps"): the snow bank World Terrain lays against the ledge carries him the first
 *  2 m; the rest is three boulders of clearly different size, set across each other, so that he turns twice: up the bank, west onto
 *  the big one, south over the second onto the slab. `u`: under the ledge's own top; a rise he walks up without a jump each time. */
const BOULDERS: Piece[] = [
  { r: [-2.7, 660.4, -0.4, 663.2], u: 0.76, walk: true }, // the big one, across the bank's top
  { r: [-2.2, 660.4, -0.9, 661.7], u: 0.38, walk: true }, // the second, on its back, against the slab
  { r: [1.4, EDGE, 3.3, 661.8], u: 0.75 }, // the third, east of the way: sheer, never walked on
  { r: [2.1, 661.8, 3.0, 663.1], u: 1.4 }, // … and a small one beside it
];
export interface SnowRocksRecord { lookout: { ids: number[]; walk: number[]; group: number; top: number; ground: number } }
export const SNOW_ROCKS_OF = new WeakMap<Level, SnowRocksRecord>();

export function snowRocks(level: Level, stretch?: StretchRecord): void {
  if (!stretch?.cuts.length || !NORTH_LIFT_OF.get(level)) return;
  const hf = new Heightfield(level.terrain);
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  let next = Math.max(0, ...level.solids.map((q) => q.id), ...(stretch.replaced ?? []).filter((q) => q.kind === 'solid').map((q) => Number(q.id))) + 1;
  // (each crag its own group: World Art draws a group as one rock)
  const group = Math.max(0, ...level.solids.map((q) => q.group ?? 0)) + 1;
  const ids: number[] = [];
  const walk: number[] = [];
  const add = (box: Solid['box'], on: boolean): void => {
    const id = next++;
    level.solids.push({ leg: 4, id, box, material: 'rock', tag: on ? SNOW_ROCKS.walk : SNOW_ROCKS.tag, group });
    (stretch.replaced ??= []).push({ kind: 'solid', id, by: SNOW_ROCKS.by, added: true });
    ids.push(id);
    if (on) walk.push(id);
  };
  const range = (x0: number, z0: number, x1: number, z1: number) => {
    let [lo, hi] = [Infinity, -Infinity];
    for (let x = x0; x <= x1 + 1e-9; x += 0.25) for (let z = z0; z <= z1 + 1e-9; z += 0.25) { const h = hf.height(x, z); lo = Math.min(lo, h); hi = Math.max(hi, h); }
    return { lo, hi };
  };
  const L = SNOW_ROCKS.lookout;
  // (the shelf's own height, at the cliff's edge: behind it the snow banks up)
  const ground = range(L.x - L.half, EDGE, L.x + L.half, EDGE).hi;
  const top = r3(ground + L.top);
  for (const p of [...LEDGE, ...BOULDERS]) {
    const [x0, z0, x1, z1] = [L.x + p.r[0], p.r[1], L.x + p.r[2], p.r[3]];
    const y = r3(top - p.u);
    // (a hanging piece: never under the cliff's edge; a standing one from the ground)
    const under = p.thick !== undefined ? Math.max(range(x0, EDGE, x1, EDGE).hi + 0.05, y - p.thick) : range(x0, Math.max(z0, EDGE), x1, z1).lo - 0.6;
    if (y - under > 0.25) add(box3(r3(x0), r3(under), z0, r3(x1), y, z1), !!p.walk);
  }
  SNOW_ROCKS_OF.set(level, { lookout: { ids, walk, group, top, ground } });
}
