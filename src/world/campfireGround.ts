// THE CAMPFIRE CLEARING's GROUND: a level ring in the wood behind the Bandit King's fort, for the great cherry, the fire and the well
// (journey/campfire.ts).
//
// A LATE ground edit (`deferLateTerrain`), as the sakura maze's (sakuraGround.ts): nothing outside its own cells changes. It raises and
// lowers: the ring to one height, and a run-out round it back to the ground as it was. It goes on together with the clearing
// (`CAMPFIRE_ON`); its own switch, so that every level can be built with and without it.
import { smoothstep } from '../core/math';
import { Heightfield } from '../core/terrain';
import type { LevelBuilder } from './builder';

export const CAMPFIRE_GROUND_ON = { on: false };

export const CAMPFIRE_GROUND = {
  /** the ring's centre (x, z), its radius and its height */
  at: [-53, -134],
  r: 12,
  y: 6,
  /** the run-out ends here (m from the centre) */
  out: 15.5,
  /** no vertex north of this changes: the foot of a shelf, whose heights are part of another proof */
  zMax: -122,
  /** outside the ring, ground higher than this stays as it was */
  high: 11,
  /** the round rocks at the wood's east edge stand in the user's own picture (solids 35 and 36): no vertex of a cell under them changes. x, z, m */
  keep: [[-37.4, -132.9, 4.1], [-37.4, -135.5, 4.1]],
  /** a change smaller than this is not made */
  least: 0.05,
} as const;

type Grid = { originX: number; originZ: number; cellSize: number; cols: number; rows: number };
type Heights = { [i: number]: number; length: number };

/** The edit on a height grid, in place. Returns the vertices it changed (1) or not (0). */
export function levelCampfireGround(H: Heights, g: Grid): Uint8Array {
  const S = CAMPFIRE_GROUND, changed = new Uint8Array(g.cols * g.rows);
  for (let r = 0; r < g.rows; r++) {
    const z = g.originZ + r * g.cellSize;
    if (z > S.zMax || z < S.at[1] - S.out) continue;
    for (let c = 0; c < g.cols; c++) {
      const x = g.originX + c * g.cellSize, d = Math.hypot(x - S.at[0], z - S.at[1]), i = r * g.cols + c;
      if (S.keep.some(([a, q, m]) => Math.hypot(x - a, z - q) < m)) continue;
      if (d >= S.out || (d > S.r && H[i] > S.high)) continue;
      const y = S.y + (H[i] - S.y) * smoothstep(S.r, S.out, d);
      if (Math.abs(y - H[i]) <= S.least) continue;
      H[i] = y;
      changed[i] = 1;
    }
  }
  return changed;
}

/** What `clearEditedCells` (relief.ts) does: passed in, so this file reads nothing of the relief's. */
type ClearEdited = (b: LevelBuilder, changed: Uint8Array, before: ArrayLike<number>) => { decor: number; solids: { id: number; tag: string; at: [number, number, number] }[]; structures: number[] };

/** The last build's edit (for the tests). */
export const CAMPFIRE_GROUND_LAST: { cells: number; cleared: ReturnType<ClearEdited> | null; logs: number[]; /** the highest solid, kept though it stands on edited ground */ kept: number | null } = { cells: 0, cleared: null, logs: [], kept: null };

export function applyCampfireGround(b: LevelBuilder, journey: boolean, clear: ClearEdited): number {
  Object.assign(CAMPFIRE_GROUND_LAST, { cells: 0, cleared: null, logs: [], kept: null });
  if (!CAMPFIRE_GROUND_ON.on || !journey) return 0;
  const before = Float64Array.from(b.terrain.heights), changed = levelCampfireGround(b.terrain.heights, b.terrain);
  CAMPFIRE_GROUND_LAST.cells = changed.reduce((n, v) => n + v, 0);
  if (!CAMPFIRE_GROUND_LAST.cells) return 0;
  const last = b.solids.reduce((m, q) => (q.id > m.id ? q : m), b.solids[0]), cleared = clear(b, changed, before);
  // (a fallen log counts as a structure there; on this ground it goes, as the maze's does)
  const logs = new Set(b.solids.filter((q) => q.tag === 'log' && cleared.structures.includes(q.id)).map((q) => q.id));
  for (let i = b.solids.length - 1; i >= 0; i--) if (logs.has(b.solids[i].id)) b.solids.splice(i, 1);
  cleared.structures = cleared.structures.filter((id) => !logs.has(id));
  // (NO ID MOVES: the journey's structures are numbered from the highest solid that stands, so that one never goes; it is set on the new
  // ground, up or down)
  if (last && !b.solids.includes(last)) {
    const y = new Heightfield(b.terrain).height((last.box.min.x + last.box.max.x) / 2, (last.box.min.z + last.box.max.z) / 2), by = y - 0.3 - last.box.min.y;
    last.box.min.y += by;
    last.box.max.y += by;
    b.solids.push(last);
    cleared.solids = cleared.solids.filter((q) => q.id !== last.id);
    logs.delete(last.id);
    CAMPFIRE_GROUND_LAST.kept = last.id;
  }
  Object.assign(CAMPFIRE_GROUND_LAST, { cleared, logs: [...logs] });
  return CAMPFIRE_GROUND_LAST.cells;
}
