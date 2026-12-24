// THE CLIFF ABOVE THE WAYSTATION's TOP SWITCHBACK, STEPPED, with a planting strip at its foot (journey only): a LATE ground edit (`deferLateTerrain`), so
// nothing outside its own cells changes. It was one flat grey wall 64 m long, from the road's bench (51) to the rim (63 and more).
//  - THE STRIP: the bench goes on 6 m into the cliff, level at 51, for maples and golden trees. The ambush's two blades at (40, 430.5) and (48, 430.5) stand on
//    cells it does not touch; the lesson's old place (x to 32), the retaining walls and the ravine neither.
//  - TWO LEDGES for maples, for the eye only: 9.7 m and more over the strip (the Mechanics Lead's lock is 8.8), so nobody gets up and gate 9 stays shut.
//  - A BUTTRESS between them, its toe one vertex row out into the strip, and behind them THREE RISES in broken bays up to 66 to 68 m.
// NO BLADES: every crest is two vertices wide or leans on the rock behind it. The rock's corner east of the strip would stand over two low sides at once
// (`terrainRibs` reads the diagonals too), so that one vertex, `corner`, comes down with the strip.
import type { LevelBuilder } from './builder';

export const SWITCHBACK_CLIFF_ON = { on: true };
type Rect = { x0: number; x1: number; z0: number; z1: number };
export const SWITCHBACK_CLIFF = {
  /** vertices, edges included, as in every rect here */
  strip: { x0: 34, x1: 66, z0: 434, z1: 438, y: 51 },
  corner: [68, 434] as [number, number],
  ledges: [
    // Left ledge: deeper in the west (z 440..444), steps back to z 442..444 at x 44..48, rising and falling organically (60.6..62.4 m)
    { x0: 36, x1: 42, z0: 440, z1: 444, y0: 60.6, y1: 62.4 },
    { x0: 44, x1: 48, z0: 442, z1: 444, y0: 62.0, y1: 61.3 },
    // Right ledge: starts lower & recessed at x 54 (60.3 m), rises organically and runs into the natural eastern slope at x 66 (65.0 m)
    { x0: 54, x1: 66, z0: 440, z1: 444, y0: 60.3, y1: 65.0 },
  ],
  /** sits between the two ledges and juts forward in front of the left ledge's x 44..48 recess */
  buttress: { x0: 50, x1: 52, z0: 440, z1: 444, y: 64.5, top: 65.6 },
  /** each row's height; organic crags breaking up the skyline against the snow */
  rises: { x0: 36, x1: 64, rows: [[446, 66.2], [448, 66.8], [450, 67.3]] as [number, number][], bay: 6, step: 0.9 },
  /** the roughness, m from lowest to highest: on the ledges, and on bare rock */
  rough: { ledge: 0.35, rock: 0.65 },
} as const;
/** Its rock, declared to the ground's validators (`ReliefInfo.declared`), a cell round every vertex it may move: steeper than 70 degrees on purpose. */
export const SWITCHBACK_CLIFF_FACES = { kind: 'cliff' as const, name: 'the stepped cliff above the waystation switchback', rect: { x0: 32, x1: 70, z0: 432, z1: 454 } };

type Grid = { originX: number; originZ: number; cellSize: number; cols: number; rows: number };
type Heights = { [i: number]: number; length: number };
/** 0 to 1, the same on every seed */
const rough = (x: number, z: number) => 0.5 + 0.5 * Math.sin(x * 0.83 + z * 0.41 + 0.7) * Math.sin(z * 0.59 - x * 0.31 + 1.9);
const inside = (r: Rect, x: number, z: number) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
const vertex = (g: Grid, x: number, z: number) => Math.round((z - g.originZ) / g.cellSize) * g.cols + Math.round((x - g.originX) / g.cellSize);

/** The new height at a vertex, and its paint (0 earth, 2 rock; null: as the bench beside the road at the same x). Null: not the edit's. */
function shapeAt(x: number, z: number): { y: number; paint: number | null } | null {
  const { strip, ledges, buttress: B, rises: R, rough: q } = SWITCHBACK_CLIFF;
  if (inside(B, x, z)) return { y: B.y + ((B.top - B.y) * (z - B.z0)) / (B.z1 - B.z0) + q.rock * (rough(x, z) - 0.5) * (z > B.z0 ? 1 : 0), paint: 2 };
  // (the strip's last row is the foot of the faces: rock, so the faces are drawn as rock up to the ledges' earth)
  if (inside(strip, x, z)) return { y: strip.y, paint: z === strip.z1 ? 2 : null };
  for (const l of ledges)
    if (inside(l, x, z)) {
      const u = (x - l.x0) / Math.max(1, l.x1 - l.x0);
      const y = l.y0 + (l.y1 - l.y0) * u + q.ledge * (rough(x, z) - 0.5);
      // (let the east end of the right ledge blend naturally into rock paint where it meets the slope)
      return { y, paint: x >= 64 ? 2 : 0 };
    }
  // (recessed cliff face in front of the shallower half of the left ledge, x 44..48, z 440)
  if (x >= 44 && x <= 48 && z === 440) return { y: strip.y + 0.15 * rough(x, z), paint: 2 };
  const row = R.rows.find(([at]) => at === z);
  if (row && x >= R.x0 && x <= R.x1) return { y: row[1] + Math.sin(x * 0.27 + z * 0.19) * R.step + q.rock * rough(x, z), paint: 2 };
  return null;
}

/** The edit on a height grid, in place, its paint with it. Returns the vertices whose height it changed (1) or not (0). */
export function shapeSwitchbackCliff(H: Heights, g: Grid, paint?: Heights): Uint8Array {
  const changed = new Uint8Array(g.cols * g.rows);
  const { strip, corner: [cx, cz], rises } = SWITCHBACK_CLIFF;
  const set = (i: number, y: number) => {
    // (what already lies there stays to the last digit: the bench's own vertices at the strip's west end)
    if (Math.abs(H[i] - y) <= 0.01) return;
    H[i] = y;
    changed[i] = 1;
  };
  const zEnd = rises.rows[rises.rows.length - 1][0];
  for (let z: number = strip.z0; z <= zEnd; z += g.cellSize)
    for (let x: number = strip.x0; x <= strip.x1; x += g.cellSize) {
      const s = shapeAt(x, z);
      if (!s) continue;
      const i = vertex(g, x, z);
      set(i, s.y);
      if (paint) paint[i] = s.paint ?? paint[vertex(g, x, strip.z0 - g.cellSize)];
    }
  // (the corner: down to the ground south of it, never under the strip, and never up)
  const c = vertex(g, cx, cz);
  set(c, Math.min(H[c], Math.max(strip.y, H[c - g.cols])));
  if (paint && changed[c]) paint[c] = paint[c - g.cols];
  return changed;
}

/** What `clearEditedCells` (relief.ts) does: passed in, so this file reads nothing of the relief's. */
type ClearEdited = (b: LevelBuilder, changed: Uint8Array, before: ArrayLike<number>, withTrees: boolean) => { decor: number; solids: { id: number; tag: string; at: [number, number, number] }[]; structures: number[] };
/** The last build's edit (for the tests). */
export const SWITCHBACK_CLIFF_LAST: { cells: number; cleared: ReturnType<ClearEdited> | null } = { cells: 0, cleared: null };

export function applySwitchbackCliff(b: LevelBuilder, journey: boolean, clear: ClearEdited): number {
  Object.assign(SWITCHBACK_CLIFF_LAST, { cells: 0, cleared: null });
  if (!SWITCHBACK_CLIFF_ON.on || !journey) return 0;
  const before = Float64Array.from(b.terrain.heights);
  const changed = shapeSwitchbackCliff(b.terrain.heights, b.terrain, b.terrain.paint);
  const cells = changed.reduce((n, v) => n + v, 0);
  Object.assign(SWITCHBACK_CLIFF_LAST, { cells, cleared: clear(b, changed, before, true) });
  return cells;
}
