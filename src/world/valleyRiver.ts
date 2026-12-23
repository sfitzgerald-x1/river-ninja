// THE LOWER RIVER, WADED (the forest owner; the lead: no place where no hunter can reach him once they are awake): between the old
// waterfall by the Ronin and the cliff's line its bed stands at most `deep` m under its own water — a hunter wades 0.8 m, and it
// stood 0.91 m deep under the first bridge. Raise only, under the water only: its level, its banks and what stands beside it are
// as they were, and the bed stays far under the highest ground within 35 m of the cliff (63.7 – 63.9 m), so no margin moves.
//
// ORDER (`newValley.ts`): once the gorge's water and the lower river are one record (its last width and surface), before the hunters are
// laid. The lower bridge stands already: its deck lies on its banks, not on the bed.
import type { Level } from '../core/contract';
import { PhysicsWorld } from '../core/physics';

export const VALLEY_RIVER = {
  on: true,
  /** the rows (z): from north of the old fall (the hunt's own reach begins at 562; the water by the fall stays as it was) to the last row before
   *  the gorge's floor: there the gorge's return takes over (`VALLEY_GORGE.mouth`), and its floor stays as deep as it is: nobody stands in it */
  z0: 550,
  z1: 656,
  /** m under the surface at the grid's vertices; what is drawn and waded between them is no deeper than `limit` */
  deep: 0.6,
  limit: 0.7,
};

export const VALLEY_RIVER_OF = new WeakMap<Level, number[]>();

export function wadeRiver(level: Level): void {
  const R = VALLEY_RIVER;
  if (!R.on || VALLEY_RIVER_OF.has(level)) return;
  const t = level.terrain;
  const world = new PhysicsWorld({ ...level, solids: [], zones: [] });
  const raised: number[] = [];
  const up: [number, number][] = [];
  for (let r = Math.ceil((R.z0 - t.originZ) / t.cellSize); t.originZ + r * t.cellSize <= R.z1; r++)
    for (let c = 0; c < t.cols; c++) {
      const x = t.originX + c * t.cellSize;
      if (x < 40 || x > 110) continue;
      const w = world.waterAt(x, t.originZ + r * t.cellSize);
      // (the main river's own water, not the brook's: that is the water coder's)
      if (!w || Math.max(...w.river.widths) < 6 || w.depth <= R.deep) continue;
      up.push([r * t.cols + c, w.surfaceY - R.deep]);
    }
  for (const [i, y] of up) (t.heights[i] = y), raised.push(i);
  VALLEY_RIVER_OF.set(level, raised);
}
