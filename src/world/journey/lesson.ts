// LEG 3's LESSON, TAKEN OUT (the user, 2026-12-22, on the two rock faces beside the road before the slot gorge: "I dont
// understand the purpose of this structure" … "Remove them"). It was a short wall-run slot at x 21 … 32, z 430.5 … 436.1:
// two faces, two banners, a flag line, and a 2 m dip between them. What is left is the switchback's own bench, level.
//
// NOTHING ELSE MOVES: every pass of the build still sees the lesson's footprint (leg 3 lists its pieces in `gone`), so no
// tree, rock or shrub is placed differently and no id shifts; `removeLesson` then runs LAST: it takes the pieces off (their
// ids left unused), raises the dip to its bench, and lifts whatever stood in the dip with it.
import type { Level } from '../../core/contract';
import { Heightfield } from '../../core/terrain';
import { LEG3_SLOT } from '../relief';
import type { LegStructures } from './types';

/** off = the level as it was before (the test's comparison) */
export const LESSON_GONE = { on: true };

/** where the lesson stood: the pieces leg 3 still reserves (z of the inner faces; `thick` outward) and the clear round them */
const LS = LEG3_SLOT.lesson;
export const LESSON_PLACE = { x0: 21, x1: 32, south: LS.z0 - 0.3, north: LS.z1 - 1.1, thick: 1.2, top: LS.bench.y + 3.9, bench: LS.bench } as const;

export interface LessonRemoved {
  solids: number[];
  decor: number[];
  /** terrain vertices raised (index → old height) */
  raised: Map<number, number>;
  lifted: number;
}

export function removeLesson(level: Level, legs: readonly LegStructures[]): LessonRemoved | null {
  const leg3 = legs.find((s) => s.leg === 3);
  const gone = leg3?.gone;
  if (!LESSON_GONE.on || !leg3 || !gone) return null;
  // (a structure's box and position objects ARE the level's: matched by identity, never by place)
  const boxes = new Set<object>(gone.solids.map((s) => s.box));
  const spots = new Set<object>(gone.decor.map((d) => d.pos));
  const out: LessonRemoved = { solids: [], decor: [], raised: new Map(), lifted: 0 };
  level.solids = level.solids.filter((s) => !(boxes.has(s.box) && out.solids.push(s.id)));
  level.decor = level.decor.filter((d) => !(spots.has(d.pos) && out.decor.push(d.id)));
  leg3.solids = leg3.solids.filter((s) => !boxes.has(s.box));
  leg3.decor = leg3.decor.filter((d) => !spots.has(d.pos));
  leg3.gone = undefined;
  // THE DIP: every vertex of the bench under the bench's height, up to it (raise only)
  const t = level.terrain;
  const H = t.heights as number[];
  const B = LS.bench;
  const before = new Heightfield({ ...t, heights: Array.from(H) });
  for (let r = Math.ceil((B.z0 - t.originZ) / t.cellSize); t.originZ + r * t.cellSize <= B.z1; r++)
    for (let c = Math.ceil((B.x0 - t.originX) / t.cellSize); t.originX + c * t.cellSize <= B.x1; c++) {
      const i = r * t.cols + c;
      if (H[i] >= B.y - 1e-6) continue;
      out.raised.set(i, H[i]);
      H[i] = B.y;
    }
  // …and what stood on the raised ground comes up with it
  const after = new Heightfield(t);
  const up = (x: number, z: number) => after.height(x, z) - before.height(x, z);
  const near = (x: number, z: number) => x > B.x0 - 2 && x < B.x1 + 2 && z > B.z0 - 2 && z < B.z1 + 2;
  for (const d of level.decor) if (near(d.pos.x, d.pos.z) && up(d.pos.x, d.pos.z) > 1e-6) (d.pos.y += up(d.pos.x, d.pos.z)), out.lifted++;
  return out;
}
