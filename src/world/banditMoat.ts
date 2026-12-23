// THE MOAT ROUND THE BANDIT KING'S FORT (the user, 2026-12-23: "we should use the trough of land around the bandit fort, lower it further to the river
// level and fill it with water like a moat"; "Shallow, full moat though, I want it wrapping through the backside sneak path").
//
// This file is THE GROUND ONLY: the dry trough outside the west and north walls (`FORT_BLUFF`, relief.ts) goes down to a bed 0.7 m under the river, and
// a new one is cut along the south wall, where the hill's foot steps back for it. Still water at `water` fills it, a step of its own. In the east the
// river closes the ring. A LATE edit (`deferLateTerrain`): nothing outside its own cells changes. It only ever digs.
//  - THE FORT'S SIDE falls steeply from the walls' foot, which keeps its height, into the water: nobody stands there. `steep` names those strips.
//  - THE OUTER SIDE he walks up everywhere it is not rock: 27 degrees in the west; in the north beside the road at `out`, at the corner and up both
//    sides of the causeway beside the culvert's fronts; in the south from x 8 on. West of that the hill's rock stands right behind the water, 34 m long: there he wades on to
//    either end.
//  - DRY as before: the road and its two bandits (z -110), the causeway before the north breach, the toll bridge and its stones.
//  - 0.7 m: he wades, and so can the King (0.9 m at most). What is dug here is never deeper than 0.8 m (the Mechanics Lead). In the north-east it runs
//    into the pool under the river's small fall, 1 m and more, which was there before.
import { Heightfield } from '../core/terrain';
import type { TerrainData } from '../core/contract';
import type { LevelBuilder } from './builder';

export const BANDIT_MOAT_ON = { on: false };

export const BANDIT_MOAT = {
  /** the river's surface beside the fort */
  water: 3.4,
  bed: 2.7,
  /** the fort's floor, the walls' foot and the road */
  floor: 6,
  /** west: bed columns, then the bank's three, the first of them under water. AT MOST 1 M UP A CELL: the King's and the bandits' planner takes no more than
   *  0.9 m on 1.5 m, and they have to get out here after the player (the bandit coder: 0.75) */
  west: { bed: [-28, -26], bank: [[-30, 3], [-32, 4], [-34, 5]], z0: -164, z1: -122 },
  /** the corner by the road to the stairs, which keeps its height at x -34: the bank is one column */
  corner: { x: -32, y: 4.35, bed: -30, z0: -120, z1: -114 },
  /** north: bed rows, from the corner to the causeway and from the causeway to the river. The row along the wall runs right up to the causeway, to the
   *  culvert's mouths; in the row beside the road the causeway's sides stay a way up out of the water,
   *  for the King too (1 m a cell): [metres from the causeway, height] */
  north: { bed: [-116, -114], x0: -30, x1: 16, causeway: [-6, 2], up: { z: -114, at: [[2, 5], [4, 4], [6, 3]] } },
  /** THE CULVERT's two stone fronts, [x0, z0, x1, z1], for whoever builds them: solid blocks from the walls' foot to the way up, a sheer face to the
   *  water, the top level with the road (6.0; built at 6.02, so that no grass shows through). The ground behind them is the causeway: no gap, and nothing runs through. The arch on them is drawn,
   *  its middle at z -115.85: there the water is 1.15 m wide */
  fronts: [[-8, -118, -6, -114.8], [2, -118, 4, -114.8]],
  /** the way out toward the road in the middle of the north side */
  out: { x: [-20, -18], z: -114, y: 4.35 },
  /** south: bed rows from the corner into the river; the bank's row; and the rock's row behind it, set back where the hill stands. 5.2 m of water (the user,
   *  2026-12-23: "can we widen the moat behind the fort a touch? Carve into the valleyside a bit"; it was 3.2), all of it from the hill's side.
   *  `rest`: in the middle of the long stretch without a way out the bank runs one row further back, on foot out of the water and a dead end: rock behind it
   *  and on both sides, 9 m and more. `foot`: the bed's last row before it, so that the way up to `y` is 1 m in 2: the King and his men follow him there. `river`: from this x on it is the narrower arm it was, bank and all: there the water meets the river's */
  south: { bed: [-168, -166, -164], x0: -30, x1: 24, river: { x: 18, bank: -168 }, bank: [-170, 4.35], rock: [-172, 13.4], rest: { x: [-12, -10, -8], z: -172, foot: 3, y: 4 } },
  /** the steep strips between the walls' foot and the water, [x0, z0, x1, z1]: World Art's rock and moss */
  steep: [[-26, -164, -24, -116], [-26, -118, -8, -116], [4, -118, 16, -116], [-26, -164, 18, -162]],
  /** the hill's rock behind the southern water, the same way: from the narrow bank (4.35) up over the cut into the hill as it was */
  hillRock: [[-30, -174, 6, -170]],
} as const;

/** the heights the moat asks for, by [x, z]; a vertex takes the lower of this and its own */
export function banditMoatTargets(): Map<string, { x: number; z: number; y: number }> {
  const M = BANDIT_MOAT, out = new Map<string, { x: number; z: number; y: number }>();
  const low = (x: number, z: number, y: number) => {
    const k = `${x},${z}`, had = out.get(k);
    if (!had || y < had.y) out.set(k, { x, z, y });
  };
  for (let z = M.west.z0; z <= M.west.z1; z += 2) for (const [x, y] of M.west.bank) low(x, z, y);
  for (let z = M.west.z0 - 2; z <= M.north.bed[1]; z += 2) for (const x of M.west.bed) low(x, z, M.bed);
  for (const z of M.south.bed) if (z < M.west.z0) low(M.corner.x, z, M.corner.y);
  for (let z = M.corner.z0; z <= M.corner.z1; z += 2) {
    low(M.corner.x, z, M.corner.y);
    low(M.corner.bed, z, M.bed);
  }
  const [c0, c1] = M.north.causeway;
  for (const z of M.north.bed)
    for (let x = M.north.x0; x <= M.north.x1; x += 2) {
      const off = x < c0 ? c0 - x : x - c1;
      if (off <= 0) continue;
      const isOut = z === M.out.z && (M.out.x as readonly number[]).includes(x);
      const up = z === M.north.up.z ? M.north.up.at.find(([d]) => d === off) : undefined;
      low(x, z, isOut ? M.out.y : up ? up[1] : M.bed);
    }
  for (let x = M.south.x0; x <= M.south.x1; x += 2) {
    const mouth = x >= M.south.river.x;
    const rest = (M.south.rest.x as readonly number[]).includes(x);
    for (const z of M.south.bed) if (!mouth || z > M.south.river.bank) low(x, z, rest && z === M.south.bed[0] ? M.south.rest.foot : M.bed);
    if (mouth) {
      low(x, M.south.river.bank, M.south.bank[1]);
      continue;
    }
    for (const [z, y] of [M.south.bank, M.south.rock]) low(x, z, y);
    if (rest) for (const z of [M.south.bank[0], M.south.rest.z]) low(x, z, M.south.rest.y);
  }
  return out;
}

/** What `clearEditedCells` (relief.ts) does: passed in, so this file reads nothing of the relief's. */
type ClearEdited = (b: LevelBuilder, changed: Uint8Array, before: ArrayLike<number>) => { decor: number; solids: { id: number; tag: string; at: [number, number, number] }[]; structures: number[] };

/** The last build's edit (for the tests). */
export const BANDIT_MOAT_LAST: { cells: number; cleared: ReturnType<ClearEdited> | null } = { cells: 0, cleared: null };

export function applyBanditMoat(b: LevelBuilder, king: boolean, clear: ClearEdited): number {
  Object.assign(BANDIT_MOAT_LAST, { cells: 0, cleared: null });
  if (!BANDIT_MOAT_ON.on || !king) return 0;
  const t = b.terrain, before = Float64Array.from(t.heights), changed = new Uint8Array(t.cols * t.rows);
  let n = 0;
  for (const { x, z, y } of banditMoatTargets().values()) {
    const i = Math.round((z - t.originZ) / t.cellSize) * t.cols + Math.round((x - t.originX) / t.cellSize);
    if (y > before[i] - 0.01) continue;
    t.heights[i] = y;
    changed[i] = 1;
    n++;
  }
  Object.assign(BANDIT_MOAT_LAST, { cells: n, cleared: clear(b, changed, before) });
  return n;
}

/** Was this level's ground dug for the moat? (its middle in the west, 0.8 m over the bed without it) */
export const hasBanditMoat = (t: TerrainData): boolean => new Heightfield(t).height(-28, -140) < BANDIT_MOAT.water - 0.5;
