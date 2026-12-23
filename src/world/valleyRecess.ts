// THE HOLLOW BEHIND THE GRAVES: the graveyard's clearing (its middle at (98, 563)) ends in the east at a sheer rock face. A hollow is cut
// into that face, 2 to 12 m deep, deepest in the middle: 48 vertices of the 2 m grid come down to the clearing's own floor, so he walks
// in on the level. THE FLOOR of a row is its vertex at x 110, the last one before the rock. Lower only, and all the way or not at all:
// a vertex left halfway would be a step up the face. The rock round the hollow stays as it is: the last cell rises from the floor to
// the old face in one, far too steep to stand on.
//
// ORDER: after the lift, whose east foot is this face, and after the river's bed (`newValley.ts`); before all that is built on the finished
// ground, and before the hunters are laid. It does not ask for the gorge: that lies 80 m further north, and the valley is built without it too.
import type { Level } from '../core/contract';
import { Heightfield } from '../core/terrain';
import { GRAVEYARD } from './journey/mournersOn';
import { NORTH_LIFT_OF } from './northLift';
import type { StretchRecord } from './stretch';

export const VALLEY_RECESS = {
  /** null: with the graveyard, which it is cut for (`MOURNERS.on`), so that no empty pit stands there; true or false: by itself, for its own test */
  on: null as boolean | null,
  /** the column whose height is the floor of its row */
  floor: 110,
  /** the vertices that come down: z, and the x on that row */
  rows: [
    [552, [112]],
    [554, [112, 114, 116]],
    [556, [112, 114, 116, 118]],
    [558, [112, 114, 116, 118, 120, 122]],
    [560, [112, 114, 116, 118, 120, 122]],
    [562, [112, 114, 116, 118, 120, 122]],
    [564, [112, 114, 116, 118, 120, 122]],
    [566, [112, 114, 116, 118, 120, 122]],
    [568, [112, 114, 116, 118]],
    [570, [112, 114, 116]],
    [572, [112, 114]],
    [574, [112]],
  ] as [number, number[]][],
};
export type ValleyRecessRecord = { edited: number[]; removed: number[]; standing: string[] };
export const VALLEY_RECESS_OF = new WeakMap<Level, ValleyRecessRecord>();

export function valleyRecess(level: Level, rec?: StretchRecord): void {
  const R = VALLEY_RECESS;
  if (!(R.on ?? GRAVEYARD.on) || !NORTH_LIFT_OF.has(level) || VALLEY_RECESS_OF.has(level)) return;
  const t = level.terrain;
  const cs = t.cellSize;
  const H = t.heights;
  const at = (x: number, z: number) => Math.round((z - t.originZ) / cs) * t.cols + Math.round((x - t.originX) / cs);
  const edited = new Set<number>();
  // (every floor is read before the first vertex moves; the floor's colour comes with it, the clearing's snow: the steep ones turn to rock again below)
  const down = R.rows.flatMap(([z, xs]) => xs.map((x): [number, number, number] => [at(x, z), H[at(R.floor, z)], at(R.floor, z)]));
  for (const [i, y, from] of down)
    if (H[i] > y) {
      H[i] = y;
      edited.add(i);
      if (t.paint) t.paint[i] = t.paint[from];
    }
  if (t.paint) {
    const hf = new Heightfield(t);
    for (const i of edited) for (const j of [i, i - 1, i + 1, i - t.cols, i + t.cols]) if (hf.slopeDeg(t.originX + (j % t.cols) * cs, t.originZ + Math.floor(j / t.cols) * cs) > 35) t.paint[j] = 2;
  }

  // what stood there: trunks, rocks and decor go; anything built, and any enemy, is reported
  const replaced = rec ? (rec.replaced ??= []) : [];
  const by = 'the hollow behind the graves';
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
  VALLEY_RECESS_OF.set(level, { edited: [...edited], removed, standing });
}
