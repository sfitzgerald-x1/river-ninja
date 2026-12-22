// THE SAKURA MAZE's GROUND (leg 1, the stretch before the Bandit King; the user: "cut into the valley side some", so that nobody
// shortcuts along the river). The maze coder's plan (approved): the trail leaves the river, runs out into a pocket cut from the
// valley's east side, round the top of a loop and back to the toll bridge. This file is the ground only:
//
//  - THE POCKET: the hillside cut to a level floor inside `cut`; its new face stands sheer (one grid cell), and where the hill
//    behind the edge is low a broken LIP comes up to the crests' height;
//  - THE RIDGES: broken rock standing sheer from the valley floor along the plan's five lines (4 … 8 m wide), closing every way
//    but the trail, up to both stone gates (the gates are the maze coder's);
//  - THE OLD GULLY under the trail filled to the floor.
//
// HEIGHT IS THE LOCK (the Mechanics Lead): every crest stands ≥ 9.5 m over the highest place a player can stand within 35 m of the
// ridge's foot, on every seed. A terrain crest always keeps a strip he could stand on; he must not get up to it. The faces are
// sheer because a slope leaves footholds part of the way up. The stream, the ford, the berserker's court, the King's fort and
// the ground round the blue heavy are not touched.
//
// A LATE edit (`deferLateTerrain`, after every scatter), journey only, behind `SAKURA_GROUND_ON`: off, the level is what it was.
import type { LevelBuilder } from './builder';
import { smoothstep } from '../core/math';
import { valueNoise } from './noise';

export const SAKURA_GROUND_ON = { on: false };

type XZ = readonly [number, number];
export const SAKURA_GROUND = {
  cut: {
    floor: 6.2,
    outline: [[60, -181], [66, -184], [76, -184], [86, -176], [97, -168.5], [112.5, -167.5], [112.5, -149], [104, -144], [99, -136], [90, -129], [82, -121], [76.5, -112], [76, -96], [73, -85.5], [56, -86], [56, -96]] as XZ[],
    /** the outline's corners from … to that lie against the hill (the rest opens onto the valley floor) */
    hill: [1, 13] as const,
    lip: { top: 20.4, width: 4.2, west: 69 },
  },
  fill: { y: 4.9, rect: { x0: 34, x1: 64, z0: -128, z1: -106.5 } },
  ridges: [
    { name: "the stream's far bank", crest: 20.4, line: [[1, -172.5], [20, -169.5], [22, -169.5]] as XZ[] },
    { name: 'between the pocket and the bridge', crest: 20.4, line: [[40.5, -165.6], [46.5, -159.8], [58, -166], [70, -163], [73, -152], [71, -138], [65, -124], [61, -116]] as XZ[] },
    { name: 'along the river', crest: 20.4, line: [[32, -138], [32, -132.6], [33.5, -124], [36.5, -112], [37, -100], [42, -86], [57, -79], [74, -83]] as XZ[] },
    { name: 'the north end', crest: 21.5, line: [[57, -79], [66, -80.5], [80, -83]] as XZ[] },
    { name: 'the bridge to the water gate', crest: 20.4, line: [[32, -152], [32, -157.4], [35, -161], [40.5, -165.6], [36.5, -169.5]] as XZ[] },
    // (a thin spur off the hill, so that running past the blue heavy is never out of his sight: its foot within 4 m of the line)
    { name: "the spur by the heavy's yard", crest: 20.9, line: [[78, -187.5], [70, -184], [60.5, -182.5]] as XZ[], half: { mid: 1.7, vary: 0.2 } },
  ],
  /** half a ridge's width: in the middle, and how much it wanders */
  half: { mid: 2.9, vary: 0.9 },
  /** what the maze coder builds in the two gaps, from the ground to the crests: the gates below, rock over them (the checks) */
  gates: { toll: { x0: 30.5, x1: 33.5, z0: -150, z1: -140 }, water: { x0: 24, x1: 34, z0: -171, z1: -168 } },
  /** the blue heavy's yard: nothing changes within r of him */
  heavy: { x: 45.1, z: -173.7, r: 7 },
  /** the footprint: nothing changes outside it */
  bounds: { x0: -2, x1: 114, z0: -188, z1: -76 },
} as const;

export interface GroundGrid { originX: number; originZ: number; cellSize: number; cols: number; rows: number }

const segD = (x: number, z: number, a: XZ, b: XZ): number => {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const u = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - a[0] - dx * u, z - a[1] - dz * u);
};
/** distance from (x, z) to a polyline */
export const lineD = (x: number, z: number, L: readonly XZ[]): number => {
  let d = Infinity;
  for (let k = 1; k < L.length; k++) d = Math.min(d, segD(x, z, L[k - 1], L[k]));
  return d;
};
export function insideOutline(x: number, z: number, P: readonly XZ[]): boolean {
  let c = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) if (P[i][1] > z !== P[j][1] > z && x < ((P[j][0] - P[i][0]) * (z - P[i][1])) / (P[j][1] - P[i][1]) + P[i][0]) c = !c;
  return c;
}

/** The ground at a vertex, from what it was. */
export function sakuraHeight(x: number, z: number, was: number): number {
  const S = SAKURA_GROUND;
  if (Math.hypot(x - S.heavy.x, z - S.heavy.z) < S.heavy.r) return was;
  const C = S.cut;
  let y = was;
  if (insideOutline(x, z, C.outline)) y = Math.min(y, C.floor);
  else if (x >= C.lip.west && was > C.floor - 0.6 && lineD(x, z, C.outline.slice(C.hill[0], C.hill[1] + 1)) <= C.lip.width) y = Math.max(y, C.lip.top + 1.5 * (1 + valueNoise(x / 4, z / 4, 6201)));
  const F = S.fill.rect;
  if (x >= F.x0 && x <= F.x1 && z >= F.z0 && z <= F.z1) y = Math.max(y, S.fill.y);
  S.ridges.forEach((r, n) => {
    const d = lineD(x, z, r.line);
    const w = 'half' in r ? r.half : S.half;
    const half = w.mid + w.vary * valueNoise(x / 7, z / 7, 6211 + n);
    if (d > half) return;
    // (a broken top: always upward from the crest's height, higher along the middle, with taller stands of rock here and there)
    const stand = 2.2 * smoothstep(0.15, 0.7, valueNoise(x / 11, z / 11, 6231 + n));
    y = Math.max(y, r.crest + 0.8 * (half - d) + 1.6 * (1 + valueNoise(x / 3.1, z / 3.1, 6221 + n)) + stand);
  });
  return y;
}

/** The edit on a height grid, in place. Returns the vertices it changed (1) or not (0). */
export function shapeSakuraGround(H: { [i: number]: number; length: number }, g: GroundGrid): Uint8Array {
  const B = SAKURA_GROUND.bounds;
  const changed = new Uint8Array(g.cols * g.rows);
  for (let z: number = B.z0; z <= B.z1; z += g.cellSize)
    for (let x: number = B.x0; x <= B.x1; x += g.cellSize) {
      const i = Math.round((z - g.originZ) / g.cellSize) * g.cols + Math.round((x - g.originX) / g.cellSize);
      const y = sakuraHeight(x, z, H[i]);
      if (Math.abs(y - H[i]) < 0.05) continue;
      H[i] = y;
      changed[i] = 1;
    }
  return changed;
}

/** What `clearEditedCells` (relief.ts) does: passed in, so this file reads nothing of the relief's. */
type ClearEdited = (b: LevelBuilder, changed: Uint8Array, before: ArrayLike<number>) => { decor: number; solids: { id: number; tag: string; at: [number, number, number] }[]; structures: number[] };

/** The last build's edit (for the tests). */
export const SAKURA_GROUND_LAST: { cells: number; cleared: ReturnType<ClearEdited> | null } = { cells: 0, cleared: null };

export function applySakuraGround(b: LevelBuilder, journey: boolean, clear: ClearEdited): number {
  if (!SAKURA_GROUND_ON.on || !journey) return 0;
  const before = Float64Array.from(b.terrain.heights);
  const changed = shapeSakuraGround(b.terrain.heights, b.terrain);
  SAKURA_GROUND_LAST.cells = changed.reduce((n, v) => n + v, 0);
  SAKURA_GROUND_LAST.cleared = clear(b, changed, before);
  // (the renderer's paint: raised rock is rock (2), the pocket's floor is grass (1) — it was the hillside's)
  const paint = b.terrain.paint;
  if (paint) for (let i = 0; i < changed.length; i++) if (changed[i]) paint[i] = b.terrain.heights[i] > before[i] + 2 && b.terrain.heights[i] >= SAKURA_GROUND.ridges[0].crest ? 2 : b.terrain.heights[i] < before[i] - 0.3 ? 1 : paint[i];
  return SAKURA_GROUND_LAST.cells;
}
