// THE CAVE'S GROUND: a short level floor cut into the valley side behind the sakura maze's watchtower (the user: "we can hide the first
// shuriken upgrade in a small clearing behind this camp (or carve a small cave into the valley side that can stash it)").
//
// A LATE ground edit (`deferLateTerrain`), as the maze's own (`sakuraGround.ts`): nine vertices go to one height, all the way down, no
// run-out, and nothing else changes. Its stones, trail, candle and find are the maze's (`SAKURA_MAZE.cave`) and stand only while this
// switch is on; without it the maze is what it was, tree for tree.
import { Heightfield } from '../core/terrain';
import type { LevelBuilder } from './builder';

export const CAVE_GROUND_ON = { on: false };

export const CAVE_GROUND = {
  /** the vertices, and the height they all take */
  x: [70, 72, 74],
  z: [-72, -70, -68],
  y: 6.6,
} as const;

type Grid = { originX: number; originZ: number; cellSize: number; cols: number; rows: number };
type Heights = { [i: number]: number; length: number };

/** The edit on a height grid, in place. Returns the vertices it changed (1) or not (0). */
export function digCaveGround(H: Heights, g: Grid): Uint8Array {
  const changed = new Uint8Array(g.cols * g.rows), C = CAVE_GROUND;
  for (const z of C.z) for (const x of C.x) {
    const i = Math.round((z - g.originZ) / g.cellSize) * g.cols + Math.round((x - g.originX) / g.cellSize);
    if (H[i] === C.y) continue;
    H[i] = C.y;
    changed[i] = 1;
  }
  return changed;
}

/** What `clearEditedCells` (relief.ts) does: passed in, so this file reads nothing of the relief's. */
type ClearEdited = (b: LevelBuilder, changed: Uint8Array, before: ArrayLike<number>) => { decor: number; solids: { id: number; tag: string; at: [number, number, number] }[]; structures: number[] };

/** The last build's edit (for the tests). */
export const CAVE_GROUND_LAST: { cells: number; cleared: ReturnType<ClearEdited> | null; /** the highest solid, kept though it stands on edited ground */ kept: number | null } = { cells: 0, cleared: null, kept: null };

export function applyCaveGround(b: LevelBuilder, journey: boolean, clear: ClearEdited): number {
  Object.assign(CAVE_GROUND_LAST, { cells: 0, cleared: null, kept: null });
  if (!CAVE_GROUND_ON.on || !journey) return 0;
  const before = Float64Array.from(b.terrain.heights), changed = digCaveGround(b.terrain.heights, b.terrain);
  CAVE_GROUND_LAST.cells = changed.reduce((n, v) => n + v, 0);
  if (!CAVE_GROUND_LAST.cells) return 0;
  const last = b.solids.reduce((m, q) => (q.id > m.id ? q : m), b.solids[0]), cleared = clear(b, changed, before);
  // (NO ID MOVES: the journey's structures are numbered from the highest solid that stands, so that one never goes; it is set on the new ground)
  if (last && !b.solids.includes(last)) {
    const y = new Heightfield(b.terrain).height((last.box.min.x + last.box.max.x) / 2, (last.box.min.z + last.box.max.z) / 2), move = y - 0.3 - last.box.min.y;
    last.box.min.y += move;
    last.box.max.y += move;
    b.solids.push(last);
    cleared.solids = cleared.solids.filter((q) => q.id !== last.id);
    CAVE_GROUND_LAST.kept = last.id;
  }
  CAVE_GROUND_LAST.cleared = cleared;
  return CAVE_GROUND_LAST.cells;
}
