// THE FLAT ROCK NORTH OF THE BANDIT KING's ROAD, CUT BACK FROM HIS FORT (the Mechanics Lead and the captain, 2026-12-23; journey only).
// The rock beside the temple stairs, x -28 to -12, 17.6 to 19 m high, is one step from the ground behind the King's shut seal. Its front edge stood 16 m
// from the fort's parapet (y 13), and the real player came to 1.38 m under it: nobody got up, but 3 m is the least beside a way past a living boss.
//
// ITS FRONT CORNER GOES, down to the road's level: the nearest place to stand is then 22 m and more from the parapet, on every seed. Not raised instead:
// a higher front would stand before the red sun in the view from inside the fort. The pillar of rock beside the stairs, x -34 to -30, stays whole, and so
// do the road and the bandits' posts on it. The rock's edge wanders from seed to seed, so what goes is whatever stands over `rock` inside the box.
// A LATE edit (`deferLateTerrain`): nothing outside its own cells changes. It only ever digs.
import { Heightfield } from '../core/terrain';
import type { LevelBuilder } from './builder';

export const KING_ROCK_ON = { on: true };
export const KING_ROCK = {
  /** the vertices it may lower, edges included */
  box: { x0: -28, x1: -12, z0: -108, z1: -98 },
  /** higher than this is rock */
  rock: 12,
  /** the new ground: the road's (6.0) and a little more, rising towards the new face */
  floor: 6.3,
  rise: 0.12,
  rough: 0.5,
};
const rough = (x: number, z: number) => 0.5 + 0.5 * Math.sin(x * 0.71 + z * 0.37 + 1.3) * Math.sin(z * 0.53 - x * 0.29 + 0.4);

/** What `clearEditedCells` (relief.ts) does: passed in, so this file reads nothing of the relief's. */
type ClearEdited = (b: LevelBuilder, changed: Uint8Array, before: ArrayLike<number>) => { decor: number; solids: { id: number; tag: string; at: [number, number, number] }[]; structures: number[] };
/** The last build's edit (for the tests). */
export const KING_ROCK_LAST: { cells: number; cleared: ReturnType<ClearEdited> | null } = { cells: 0, cleared: null };

export function applyKingRock(b: LevelBuilder, king: boolean, clear: ClearEdited): number {
  Object.assign(KING_ROCK_LAST, { cells: 0, cleared: null });
  if (!KING_ROCK_ON.on || !king) return 0;
  const { box, rock, floor, rise } = KING_ROCK;
  const t = b.terrain, cs = t.cellSize, before = Float64Array.from(t.heights), changed = new Uint8Array(t.cols * t.rows);
  const at = (x: number, z: number) => Math.round((z - t.originZ) / cs) * t.cols + Math.round((x - t.originX) / cs);
  const down: number[] = [];
  for (let z = box.z0; z <= box.z1; z += cs)
    for (let x = box.x0; x <= box.x1; x += cs) {
      const i = at(x, z);
      if (before[i] <= rock) continue;
      t.heights[i] = floor + rise * Math.max(0, z - box.z0 - 4) + KING_ROCK.rough * rough(x, z);
      changed[i] = 1;
      down.push(i);
      // (the ground in front of it, as the road's shoulder is painted; the new face below)
      if (t.paint) t.paint[i] = t.paint[at(x, box.z0 - cs)];
    }
  if (t.paint) {
    const hf = new Heightfield(t);
    for (const i of down)
      for (const j of [i, i - 1, i + 1, i - t.cols, i + t.cols]) if (hf.slopeDeg(t.originX + (j % t.cols) * cs, t.originZ + Math.floor(j / t.cols) * cs) > 35) t.paint[j] = 2;
  }
  Object.assign(KING_ROCK_LAST, { cells: down.length, cleared: clear(b, changed, before) });
  return down.length;
}
