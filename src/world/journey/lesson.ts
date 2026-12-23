// LEG 3's LESSON, TAKEN OUT (the user, 2026-12-22, on the two rock faces beside the road before the slot gorge: "I dont
// understand the purpose of this structure" … "Remove them"). It was a short wall-run slot at x 21 … 32, z 430.5 … 436.1:
// two faces, two banners, a flag line, and a 2 m dip between them. What is left is the switchback's own bench, level.
//
// NOTHING ELSE MOVES: every pass of the build still sees the lesson's footprint (leg 3 lists its pieces and its route in
// `gone`), so no tree, rock or shrub is placed differently and no id shifts, a route's neither; `removeLesson` then runs LAST: it
// takes the pieces and the route off (their ids left unused), raises the dip to its bench, and lifts the brush that stood in the
// dip onto the new ground (the captain's yes, on Sol's review of #490). With `LESSON_GONE` off the level is the one before the
// removal, record for record.
import type { Level } from '../../core/contract';
import { Heightfield } from '../../core/terrain';
import { LEG3_SLOT } from '../relief';
import type { LegStructures } from './types';

/** off = the level as it was before (the test's comparison) */
export const LESSON_GONE = { on: true };

/** where the lesson stood: the pieces leg 3 still reserves (z of the inner faces; `thick` outward) and the clear round them */
const LS = LEG3_SLOT.lesson;
export const LESSON_PLACE = { x0: 21, x1: 32, south: LS.z0 - 0.3, north: LS.z1 - 1.1, thick: 1.2, top: LS.bench.y + 3.9, bench: LS.bench, deck: LS.bench.y, kickX: 26.5, landX: 19.8, flagsX: (LS.x0 + LS.x1) / 2 } as const;

export interface LessonRemoved {
  solids: number[];
  decor: number[];
  routes: number[];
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
  const out: LessonRemoved = { solids: [], decor: [], routes: [], raised: new Map(), lifted: 0 };
  level.solids = level.solids.filter((s) => !(boxes.has(s.box) && out.solids.push(s.id)));
  level.decor = level.decor.filter((d) => !(spots.has(d.pos) && out.decor.push(d.id)));
  // (if a build step ever COPIED a leg's boxes or positions instead of sharing them, nothing would match, and the two walls would stand on level ground
  // without a word: so it says so, before anything else is changed)
  if (out.solids.length !== gone.solids.length || out.decor.length !== gone.decor.length)
    throw new Error(`leg 3's lesson: found ${out.solids.length} of ${gone.solids.length} solids and ${out.decor.length} of ${gone.decor.length} plants and flags to take out`);
  leg3.solids = leg3.solids.filter((s) => !boxes.has(s.box));
  leg3.decor = leg3.decor.filter((d) => !spots.has(d.pos));
  // (a route is copied when it is applied, its `start` is not)
  const starts = new Set<object>(gone.routes.map((r) => r.start));
  if (level.routes) level.routes = level.routes.filter((r) => !(starts.has(r.start) && out.routes.push(r.id)));
  leg3.routes = leg3.routes.filter((r) => !starts.has(r.start));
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
