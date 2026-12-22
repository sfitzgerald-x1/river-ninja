// THE SAKURA MAZE'S GROUND: the generator's gully under the last stretch of the trail, filled (the user, on the first walk: "theres a random
// dip in the ground that has a wedge like shape that we should fix, near the gate").
//
// `landforms.ts` digs a gully across this flat on seven of the first twelve seeds, some 2.5 m deep, and the trail crosses its pointed end
// 21 m before the toll gate. A LATE ground edit (`deferLateTerrain`): nothing outside its own cells changes. It only ever raises, and only
// what lies in a hollow: each such vertex takes the smooth surface spanned between the hollow's edges. It goes on together with the maze
// (`SAKURA_MAZE_ON`); its own switch, so that `lateEdits.test` can build every level with and without it.
import { Heightfield } from '../core/terrain';
import type { LevelBuilder } from './builder';

export const SAKURA_GROUND_ON = { on: false };

export const SAKURA_GROUND = {
  /** the only ground it may touch, each box's edge fixed, no water in them; and only where a hollow at least `least` deep runs in the box (the
   *  other seeds' own gentle ground stays) */
  boxes: [
    /** the gully: from the wall's foot (its face is at x 32.75) to the slope behind the wood */
    { x0: 34, x1: 66, z0: -132, z1: -110, least: 1.5 },
    /** a sharp pit in the wood below camp 1, at (70, -141), on seeds 1, 3, 4 and 5 */
    { x0: 62, x1: 76, z0: -150, z1: -132, least: 1.1 },
  ],
  /** a vertex lies in a hollow when, across z, both sides within this many cells stand at least `deep` higher */
  cells: 5,
  deep: 0.35,
  rounds: 400,
} as const;

type Grid = { originX: number; originZ: number; cellSize: number; cols: number; rows: number };
type Heights = { [i: number]: number; length: number };

/** The edit on a height grid, in place. Returns the vertices it changed (1) or not (0). */
export function fillSakuraGround(H: Heights, g: Grid): Uint8Array {
  const changed = new Uint8Array(g.cols * g.rows);
  for (const box of SAKURA_GROUND.boxes) fillBox(H, g, box, changed);
  return changed;
}

function fillBox(H: Heights, g: Grid, R: (typeof SAKURA_GROUND.boxes)[number], changed: Uint8Array): void {
  const S = SAKURA_GROUND, hollow: number[] = [];
  const col = (x: number) => Math.round((x - g.originX) / g.cellSize), row = (z: number) => Math.round((z - g.originZ) / g.cellSize);
  let deepest = 0;
  for (let r = row(R.z0) + 1; r < row(R.z1); r++)
    for (let c = col(R.x0) + 1; c < col(R.x1); c++) {
      let [a, b] = [-Infinity, -Infinity];
      for (let k = 1; k <= S.cells; k++) { a = Math.max(a, H[(r - k) * g.cols + c]); b = Math.max(b, H[(r + k) * g.cols + c]); }
      const deep = Math.min(a, b) - H[r * g.cols + c];
      deepest = Math.max(deepest, deep);
      if (deep > S.deep) hollow.push(r * g.cols + c);
    }
  if (deepest < R.least) return;
  const was = hollow.map((i) => H[i]);
  for (let n = 0; n < S.rounds; n++) for (const i of hollow) H[i] = (H[i - 1] + H[i + 1] + H[i - g.cols] + H[i + g.cols]) / 4;
  hollow.forEach((i, k) => {
    if (H[i] > was[k] + 0.05) changed[i] = 1;
    else H[i] = was[k];
  });
}

/** What `clearEditedCells` (relief.ts) does: passed in, so this file reads nothing of the relief's. */
type ClearEdited = (b: LevelBuilder, changed: Uint8Array, before: ArrayLike<number>) => { decor: number; solids: { id: number; tag: string; at: [number, number, number] }[]; structures: number[] };

/** The last build's edit (for the tests). */
export const SAKURA_GROUND_LAST: { cells: number; cleared: ReturnType<ClearEdited> | null; logs: number[]; /** the highest solid, kept though it stands on edited ground */ kept: number | null } = { cells: 0, cleared: null, logs: [], kept: null };

export function applySakuraGround(b: LevelBuilder, journey: boolean, clear: ClearEdited): number {
  Object.assign(SAKURA_GROUND_LAST, { cells: 0, cleared: null, logs: [], kept: null });
  if (!SAKURA_GROUND_ON.on || !journey) return 0;
  const before = Float64Array.from(b.terrain.heights), changed = fillSakuraGround(b.terrain.heights, b.terrain);
  SAKURA_GROUND_LAST.cells = changed.reduce((n, v) => n + v, 0);
  if (!SAKURA_GROUND_LAST.cells) return 0;
  const last = b.solids.reduce((m, q) => (q.id > m.id ? q : m), b.solids[0]), cleared = clear(b, changed, before);
  // (the gully's fallen log bridged it: it goes too)
  const logs = new Set(b.solids.filter((q) => q.tag === 'log' && cleared.structures.includes(q.id)).map((q) => q.id));
  for (let i = b.solids.length - 1; i >= 0; i--) if (logs.has(b.solids[i].id)) b.solids.splice(i, 1);
  cleared.structures = cleared.structures.filter((id) => !logs.has(id));
  // (NO ID MOVES: the journey's structures are numbered from the highest solid that stands, so that one never goes; it is raised to the new ground)
  if (last && !b.solids.includes(last)) {
    const y = new Heightfield(b.terrain).height((last.box.min.x + last.box.max.x) / 2, (last.box.min.z + last.box.max.z) / 2), up = Math.max(0, y - 0.3 - last.box.min.y);
    last.box.min.y += up;
    last.box.max.y += up;
    b.solids.push(last);
    cleared.solids = cleared.solids.filter((q) => q.id !== last.id);
    SAKURA_GROUND_LAST.kept = last.id;
  }
  Object.assign(SAKURA_GROUND_LAST, { cleared, logs: [...logs] });
  return SAKURA_GROUND_LAST.cells;
}
