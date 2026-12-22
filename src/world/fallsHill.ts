// THE HILLSIDE BY THE FALLS CAMP (leg 2; the user's walled village: "a town wall that you cannot climb"). From the camp's
// floor a player climbed the shoulder beside the side stream's fall into its hanging valley, up that valley's north flank and
// onto the high ground, and came down over the town wall from above. The fall's own cliff now runs on along the hillside:
//
//  - THE CLIFF: from the fall north round the corner of the floor, and south to the King's band, one grid cell of face (≥ 11 m
//    in 2 m, ≈ 80°) standing on the camp's floor, its foot stepping in and out and its rim uneven; behind the rim the ground
//    climbs on until it meets the hillside that was there. Raise only;
//  - THE GORGE: the hanging valley's banks stand sheer over its floor in the same way, and the cliff near its mouth stands over
//    that floor too. The hut's roof in the camp (27.0) is within a climb of the fall's lip (34.4), which is the waterfall's and
//    stays where it is: whoever got up there finds no way on;
//  - THE SHOULDERS beside the fall (they stood 7 … 8 m under the hanging valley's floor) come down to the camp's floor;
//  - THE RIB: a rock ridge across the high ground behind the town wall's end (z 146), a second safeguard only: whoever stood up
//    there could still jump down over the wall, so it is the cliff that closes the way.
//
// The stream, its lip, its curtain and its pool (z −40 … −20) are not touched. A LATE edit (after every scatter:
// `deferLateTerrain`), journey only, behind `FALLS_HILL_ON`: off, the level is what it was; on, no id moves (what stood on an
// edited cell is removed, its id stays used).
import type { LevelBuilder } from './builder';
import { valueNoise } from './noise';

export const FALLS_HILL_ON = { on: false };

export const FALLS_HILL = {
  /** the last low column of the camp's floor by z (linear between, rounded to the grid): the face stands between it and the next */
  foot: [[-120, -90], [-116, -90], [-112, -86], [-100, -84], [-92, -86], [-84, -86], [-76, -90], [-68, -88], [-60, -90], [-52, -88], [-42, -88], [-18, -88], [-12, -86], [-6, -88], [-2, -84], [0, -82]] as [number, number][],
  /** the rows of the stream, its banks and its curtain: left alone */
  stream: { z0: -40, z1: -20, x0: -138 },
  /** east of here the row z −40 lies outside the stream's bank (a trench beside it): it belongs to the gorge's side */
  trench: { z: -40, x1: -98 },
  /** the cliff's ends: raised in full between, nothing beyond */
  z0: -120,
  z1: 0,
  /** the rim's height (world y): lowest near the gorge's mouth and `southOf` it, how much its noise adds, and the face's first
   *  vertex (a break in the cliff, too narrow and steep to stand on) */
  rim: { lo: 48, south: 39, southOf: -80, vary: 3, first: 36 },
  /** how the ground climbs on behind the rim (m per m) */
  back: 0.6,
  /** footholds on the floor side stand no higher than this near the fall (its lip: 34.4) */
  floorTop: 24,
  shoulders: [{ x0: -90, x1: -80, z0: -18, z1: 0 }, { x0: -90, x1: -80, z0: -50, z1: -42 }],
  /** the old slope's toe north of the pool: what stands between the floor and `under` comes down to the floor, so the face rises
   *  from the floor itself */
  toe: { x0: -84, x1: -64, z0: 0, z1: 10, floor: 23, under: 33 },
  /** the rib: its south face on `z`, `over` m above the highest ground within `reach` south of it, falling back to the north */
  rib: { x0: -138, x1: -86, z: 146, over: 10, reach: 36, back: 0.9, backTo: 166 },
} as const;

export interface HillGrid { originX: number; originZ: number; cellSize: number; cols: number; rows: number }

/** The last low column at z. */
export function fallsHillFoot(z: number): number {
  const F = FALLS_HILL.foot;
  let x: number = F[0][1];
  for (let k = 1; k < F.length; k++) if (z >= F[k - 1][0]) x = F[k - 1][1] + (F[k][1] - F[k - 1][1]) * Math.min(1, (z - F[k - 1][0]) / (F[k][0] - F[k - 1][0]));
  return Math.round(x / 2) * 2;
}

/** The edit on a height grid, in place. Returns the vertices it changed (1) or not (0). */
export function shapeFallsHill(H: { [i: number]: number; length: number }, g: HillGrid): Uint8Array {
  const S = FALLS_HILL;
  const changed = new Uint8Array(g.cols * g.rows);
  const at = (x: number, z: number) => Math.round((z - g.originZ) / g.cellSize) * g.cols + Math.round((x - g.originX) / g.cellSize);
  const set = (i: number, h: number) => {
    if (Math.abs(H[i] - h) < 0.05) return;
    H[i] = h;
    changed[i] = 1;
  };
  const cs = g.cellSize;
  // the shoulders beside the fall, down to the floor
  for (const r of S.shoulders)
    for (let z: number = r.z0; z <= r.z1; z += cs)
      for (let x = Math.max(r.x0, fallsHillFoot(z)); x <= r.x1; x += cs) {
        const i = at(x, z);
        const top = S.floorTop - 0.12 * (x - r.x0) + 0.3 * valueNoise(x / 5, z / 5, 6101);
        if (H[i] > top) set(i, top);
      }
  const T = S.toe;
  for (let z: number = T.z0; z <= T.z1; z += cs)
    for (let x = T.x0; x <= T.x1; x += cs) {
      const i = at(x, z);
      if (H[i] > T.floor && H[i] < T.under) set(i, T.floor - 0.06 * (x - T.x0));
    }
  // the cliff
  for (let z: number = S.z0; z <= S.z1; z += cs) {
    const inStream = z >= S.stream.z0 && z <= S.stream.z1;
    if (inStream && z !== S.trench.z) continue;
    const start = inStream ? S.trench.x1 : fallsHillFoot(z) - cs;
    // (beside the stream the gorge's bank rises straight from its floor, without the break)
    const bank = z === S.stream.z1 + cs || z === S.stream.z0 - cs || inStream;
    const south = Math.min(1, Math.max(0, (S.rim.southOf - z) / 8));
    const lo = S.rim.lo + (S.rim.south - S.rim.lo) * south;
    for (let x = start; x >= S.stream.x0; x -= cs) {
      const i = at(x, z);
      const d = start - x;
      const rim = lo + S.rim.vary * (0.5 + 0.5 * valueNoise(x / 9, z / 7, 6103));
      const top = d === 0 && !bank ? S.rim.first + (rim - lo) + 3 * south : rim + S.back * Math.max(0, d - cs) + 1.2 * valueNoise(x / 4, z / 5, 6105) * Math.min(1, d / 6);
      if (H[i] < top) set(i, top);
    }
  }
  // the rib
  const R = S.rib;
  const was = new Map<number, number>();
  for (let x = R.x0; x <= R.x1; x += cs) {
    let hi = -Infinity;
    for (let xx = Math.max(R.x0, x - R.reach); xx <= Math.min(R.x1, x + R.reach); xx += cs)
      for (let z = R.z - R.reach; z < R.z; z += cs) if (Math.hypot(xx - x, z - R.z) <= R.reach) hi = Math.max(hi, H[at(xx, z)]);
    was.set(x, hi);
  }
  for (let x = R.x0; x <= R.x1; x += cs) {
    // (down the slope's edge the rib's end comes down with it)
    const end = Math.max(0, x + 98) * 1.8;
    const crest = was.get(x)! + R.over + 2 * valueNoise(x / 9, 0.5, 6107) - end;
    for (let z: number = R.z; z <= R.backTo; z += cs) {
      const i = at(x, z);
      const top = crest - R.back * Math.max(0, z - R.z - cs) + 1.5 * valueNoise(x / 5, z / 5, 6109) * Math.min(1, (z - R.z) / 4);
      if (H[i] < top) set(i, top);
    }
  }
  return changed;
}

/** What `clearEditedCells` (relief.ts) does: passed in, so this file reads nothing of the relief's. */
export type ClearEdited = (b: LevelBuilder, changed: Uint8Array, before: ArrayLike<number>) => { decor: number; solids: { id: number; tag: string; at: [number, number, number] }[]; structures: number[] };

/** The last build's edit (for the tests). */
export const FALLS_HILL_LAST: { cells: number; cleared: ReturnType<ClearEdited> | null } = { cells: 0, cleared: null };

export function applyFallsHill(b: LevelBuilder, journey: boolean, clear: ClearEdited): number {
  if (!FALLS_HILL_ON.on || !journey) return 0;
  const before = Float64Array.from(b.terrain.heights);
  const changed = shapeFallsHill(b.terrain.heights, b.terrain);
  FALLS_HILL_LAST.cells = changed.reduce((n, v) => n + v, 0);
  FALLS_HILL_LAST.cleared = clear(b, changed, before);
  return FALLS_HILL_LAST.cells;
}
