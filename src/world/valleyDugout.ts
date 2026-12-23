// THE DUGOUT BESIDE THE MAZE: a hidden bay in the cliff west of the bamboo maze's dead end D5 (-37, 650), uneven in outline, open to the sky. He
// walks in on the level through a 4 m gap in the rock face (z 646 … 650, x -48). THE SPUR: a low hump of ground in front of the gap, 1.5 to 3.1 m
// over the bay's floor, hides it from the clearing; it runs into the west cliff in the south, and he goes round or over it. The ground does nearly
// all of it: 82 vertices of the 2 m grid, nothing is built.
//
// THE TABLE's heights are absolute and the same on every seed. The bay's floor is one level, 66.5; the vertices round it are the foot of its walls,
// each so high that from it to the floor, and on up to the old cliff, it is too steep to stand on: a wall left as it fell would have had ledges.
// Most vertices only go DOWN, the ten marked `true` (the spur, and the rock at its root) only UP: where the ground is past that height
// already it stays as it is, and the record says so.
//
// THE ROWS z 640 AND z 656 ARE NEVER TOUCHED. z 656 is the foot of the cliff between the lower and the upper valley, and that cliff is a LOCK: who gets
// up it has gone round the climb. The bay ends one row before it, and the spur stays low and south of it, so that it is no step up.
//
// ORDER: right after the hollow behind the graves (`newValley.ts`): on the lift's finished ground, before all that is built on it and before the hunters are laid.
import type { Level } from '../core/contract';
import { Heightfield } from '../core/terrain';
import { DUGOUT } from './dugoutOn';
import { NORTH_LIFT_OF } from './northLift';
import type { StretchRecord } from './stretch';

export const VALLEY_DUGOUT = {
  /** the bay's floor, m */
  floor: 66.5,
  /** the vertex whose colour the bay takes: D5's own ground, the clearing's snow (it lies between two columns of the grid, x -38 and -36: the one nearer the bay) */
  snow: [-38, 650] as [x: number, z: number],
  /** z, and on that row the x and the height it is set to; `true`: this one goes up, all others go down */
  // ((-54, 642) is left as the valley has it: dug to 88 beside (-52, 642) it left a gentle piece of ground right at a drop, where a falling player was held;
  // World Terrain, 1,955 falls a seed: 1 / 2 / 1 held with it, none without)
  rows: [
    [642, [[-44, 68.0, true], [-46, 68.7, true], [-56, 74], [-58, 66.5], [-60, 66.5], [-62, 66.5], [-64, 73], [-66, 86]]],
    [644, [[-44, 69.3, true], [-46, 68.2, true], [-48, 68.5, true], [-50, 79, true], [-54, 80], [-56, 66.5], [-58, 66.5], [-60, 66.5], [-62, 66.5], [-64, 66.5], [-66, 66.5], [-68, 77], [-70, 91]]],
    [646, [[-42, 68.9, true], [-44, 69.6, true], [-48, 66.5], [-50, 66.5], [-52, 66.5], [-54, 66.5], [-56, 66.5], [-58, 66.5], [-60, 66.5], [-62, 66.5], [-64, 66.5], [-66, 66.5], [-68, 66.5], [-70, 66.5], [-72, 88]]],
    [648, [[-42, 69.6, true], [-48, 66.5], [-50, 66.5], [-52, 66.5], [-54, 66.5], [-56, 66.5], [-58, 66.5], [-60, 66.5], [-62, 66.5], [-64, 66.5], [-66, 66.5], [-68, 66.5], [-70, 66.5], [-72, 75]]],
    [650, [[-42, 69.2, true], [-48, 66.5], [-50, 66.5], [-52, 66.5], [-54, 66.5], [-56, 66.5], [-58, 66.5], [-60, 66.5], [-62, 66.5], [-64, 66.5], [-66, 66.5], [-68, 66.5], [-70, 66.5], [-72, 80]]],
    [652, [[-50, 74], [-52, 78], [-54, 76], [-56, 66.5], [-58, 66.5], [-60, 66.5], [-62, 66.5], [-64, 66.5], [-66, 66.5], [-68, 75], [-70, 90]]],
    [654, [[-56, 80], [-58, 66.5], [-60, 66.5], [-62, 66.5], [-64, 75], [-66, 86]]],
  ] as [z: number, at: [x: number, y: number, up?: true][]][],
};
export type ValleyDugoutRecord = { edited: number[]; removed: number[]; standing: string[] };
export const VALLEY_DUGOUT_OF = new WeakMap<Level, ValleyDugoutRecord>();

export function valleyDugout(level: Level, rec?: StretchRecord): void {
  const D = VALLEY_DUGOUT;
  if (!DUGOUT.on || !NORTH_LIFT_OF.has(level) || VALLEY_DUGOUT_OF.has(level)) return;
  const t = level.terrain;
  const cs = t.cellSize;
  const H = t.heights;
  const at = (x: number, z: number) => Math.round((z - t.originZ) / cs) * t.cols + Math.round((x - t.originX) / cs);
  const edited = new Set<number>();
  const standing: string[] = [];
  // (the clearing's colour is read before the first vertex changes; what is steep turns to rock again below)
  const snow = t.paint?.[at(...D.snow)];
  for (const [z, row] of D.rows)
    for (const [x, y, up] of row) {
      const i = at(x, z);
      if (H[i] === y) continue; // (there already: nothing to do, and nothing to report)
      if (up ? H[i] > y : H[i] < y) {
        standing.push(`the ground at (${x}, ${z}) is ${up ? 'higher' : 'lower'} already: ${H[i].toFixed(2)}, not ${y}`);
        continue;
      }
      H[i] = y;
      edited.add(i);
      if (t.paint && snow !== undefined) t.paint[i] = snow;
    }
  if (t.paint) {
    const hf = new Heightfield(t);
    for (const i of edited) for (const j of [i, i - 1, i + 1, i - t.cols, i + t.cols]) if (hf.slopeDeg(t.originX + (j % t.cols) * cs, t.originZ + Math.floor(j / t.cols) * cs) > 35) t.paint[j] = 2;
  }

  // what stood there: trunks, rocks and decor go; anything built, and any enemy, is reported
  const replaced = rec ? (rec.replaced ??= []) : [];
  const by = 'the dugout beside the maze';
  const on = (x: number, z: number) => {
    const k = Math.floor((z - t.originZ) / cs) * t.cols + Math.floor((x - t.originX) / cs);
    return [0, 1, t.cols, t.cols + 1].some((o) => edited.has(k + o));
  };
  const removed: number[] = [];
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
  VALLEY_DUGOUT_OF.set(level, { edited: [...edited], removed, standing });
}
