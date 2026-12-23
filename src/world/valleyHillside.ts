// THE HILLSIDE EAST OF THE CLIMB (the lead, 2026-12-22): above the climb's east wall a bench, x 114 … 122 and up to 84 m, was a place
// to stand 6 to 7.7 m under the crest of the ridge beside the climb, 22 to 34 m away. The real player jumps farther than the
// tables said, so the ridge must stand 9.5 m over every place within 55 m of it. The foothold goes, the ridge stays as it is:
// ONE ROCK SLOPE, about 58° and uneven, from the edge of the climb's wall straight up into the hill. Raise only; no crest: every
// row ends on the hill's own face, which is steeper still. Shrine 3's pad (x 106 … 114, z 686 … 694) is not touched.
//
// ORDER: after the gorge, which cuts that pad into the hill's foot (`newValley.ts`), before the rock face and all that is built there.
import type { Level } from '../core/contract';
import { Heightfield } from '../core/terrain';
import { NORTH_LIFT_OF } from './northLift';
import type { StretchRecord } from './stretch';
import { VALLEY_GORGE, VALLEY_GORGE_OF } from './valleyGorge';

export const VALLEY_HILLSIDE = {
  on: true,
  z0: 658,
  z1: 710,
  /** the slope's foot: its own height, the column further out where that is low enough to leave */
  foot: { x: 114, out: 116, low: 79.2 },
  /** never lets go of the hill before this column (the bench ends at 122) */
  meet: 124,
  x1: 136,
  /** the rise per 2 m column */
  step: (x: number, z: number): number => 3.25 + 0.45 * Math.sin(x * 0.9 + z * 0.23) + 0.25 * Math.sin(z * 0.61 - x * 0.4),
};
export type ValleyHillsideRecord = { edited: number[]; removed: number[]; standing: string[] };
export const VALLEY_HILLSIDE_OF = new WeakMap<Level, ValleyHillsideRecord>();

export function valleyHillside(level: Level, rec?: StretchRecord): void {
  const V = VALLEY_HILLSIDE;
  if (!V.on || !NORTH_LIFT_OF.has(level) || !VALLEY_GORGE_OF.has(level) || VALLEY_HILLSIDE_OF.has(level)) return;
  const t = level.terrain;
  const cs = t.cellSize;
  const H = t.heights;
  const at = (x: number, z: number) => Math.round((z - t.originZ) / cs) * t.cols + Math.round((x - t.originX) / cs);
  const P = VALLEY_GORGE.pad;
  const edited = new Set<number>();
  for (let z = V.z0; z <= V.z1; z += cs) {
    const besidePad = z >= P.z0 - cs && z <= P.z1 + cs;
    let x = !besidePad && H[at(V.foot.out, z)] <= V.foot.low ? V.foot.out : V.foot.x;
    let y = H[at(x, z)];
    for (x += cs; x <= V.x1; x += cs) {
      y += V.step(x, z);
      const i = at(x, z);
      if (H[i] >= y) {
        y = H[i];
        if (x >= V.meet) break;
      } else (H[i] = y), edited.add(i);
    }
  }
  if (t.paint) {
    const hf = new Heightfield(t);
    for (const i of edited) for (const j of [i, i - 1, i + 1, i - t.cols, i + t.cols]) if (hf.slopeDeg(t.originX + (j % t.cols) * cs, t.originZ + Math.floor(j / t.cols) * cs) > 35) t.paint[j] = 2;
  }

  // what stood there: trunks, rocks and decor go; anything built, and any enemy, is reported
  const replaced = rec ? (rec.replaced ??= []) : [];
  const by = 'the hillside by the climb';
  const on = (x: number, z: number) => {
    const k = Math.floor((z - t.originZ) / cs) * t.cols + Math.floor((x - t.originX) / cs);
    return [0, 1, t.cols, t.cols + 1].some((o) => edited.has(k + o));
  };
  const removed: number[] = [];
  const standing: string[] = [];
  level.solids = level.solids.filter((s) => {
    const { min, max } = s.box;
    const nx = Math.max(1, Math.ceil(max.x - min.x));
    const nz = Math.max(1, Math.ceil(max.z - min.z));
    let hit = false;
    for (let i = 0; !hit && i <= nx; i++) for (let j = 0; !hit && j <= nz; j++) hit = on(min.x + ((max.x - min.x) * i) / nx, min.z + ((max.z - min.z) * j) / nz);
    if (!hit) return true;
    if (s.tag === 'trunk' || (s.material === 'rock' && (s.tag === undefined || s.tag === 'rock'))) return removed.push(s.id), replaced.push({ kind: 'solid', id: s.id, by, removed: true }), false;
    standing.push(`${s.tag ?? s.material} #${s.id}`);
    return true;
  });
  level.decor = level.decor.filter((d) => !on(d.pos.x, d.pos.z) || (replaced.push({ kind: 'decor', id: d.id, by, removed: true }), false));
  for (const e of level.spawns.enemies) if (on(e.pos.x, e.pos.z)) standing.push(`enemy at (${e.pos.x.toFixed(0)}, ${e.pos.z.toFixed(0)})`);
  VALLEY_HILLSIDE_OF.set(level, { edited: [...edited], removed, standing });
}
