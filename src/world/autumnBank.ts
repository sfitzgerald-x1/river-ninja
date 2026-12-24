// THE FAR BANK's TRAIL IS CARVED where it climbs the valley's side (leg 3's autumn wood, `journey/farBank.ts`): on its two sloped stretches, the loop up the
// south valley wall and the climb in the north, it ran straight over a hillside of up to 39 degrees. A LATE ground edit (`deferLateTerrain`), journey only:
//  - AN EARTH BENCH, cut and filled as the roads' are (`benchRoads`, relief.ts): level across the trail and 0.6 m each side; uphill a bank at 55 degrees until it
//    meets the ground, downhill a shoulder at 32.
//  - ITS GRADE: 1 in 5 at most where the stretch's two ends allow it (the loop: its hump is cut down); where they lie too far apart in height, one even
//    climb from end to end, so neither end has a step.
//  - A BLIND END LEAVES THE BENCH AT THE BENCH'S OWN HEIGHT, not at the old ground's: that lay 3 m over the south loop's new floor.
// Off, the level is what it was.
import type { TerrainData } from '../core/contract';
import type { Box3 } from '../core/math';
import { Heightfield } from '../core/terrain';
import type { LevelBuilder } from './builder';
import { smoothWay } from './journey/smoothWay';

type XZ = [number, number];
export const AUTUMN_BANK_ON = { on: true };
export const AUTUMN_BANK = {
  width: 3.2,
  margin: 1.6,
  cutDeg: 62,
  fillDeg: 30,
  reach: 16,
  maxGrade: 0.20,
  stretches: [{ name: 'south-loop', z0: 282, z1: 310, x0: 94 }, { name: 'north-climb', z0: 382, z1: 416, x0: 94 }],
} as const;

/** THE TRAIL AS DRAWN: `FAR_BANK.trail` over again. `journey/farBank.ts` cannot be read from here: it reads the gates' fork, that reads leg 3, and leg 3 reads
 *  `relief.ts`, which reads this file. autumnBank.test.ts holds that `autumnTrail()` is `farBankTrail()`, point for point: move one, move both. */
export const AUTUMN_TRAIL_DRAWN = {
  main: [[67, 283], [80, 286], [96, 284], [109, 292], [108, 303], [96, 311], [86, 312], [81, 318], [83, 326], [90, 335], [90, 342], [90, 349], [95, 357], [104, 357], [109, 364], [106, 371], [97, 371], [86, 368], [85, 380], [97, 383], [112, 386], [113, 398], [103, 411], [106, 416], [95, 419], [86, 415]] as XZ[],
  ends: [[[109, 292], [113, 296], [117, 303]], [[109, 364], [113, 366], [118, 373]], [[97, 384], [93, 389], [93, 396]]] as XZ[][],
  straight: { x: 90, z0: 336, z1: 348 },
};
const TRAIL = AUTUMN_TRAIL_DRAWN;
/** the blind ends that leave the two stretches, by their index in the trail's lines (0 is the main way) */
const BLIND_ENDS = [1, 3] as const;

/** the trail's lines, smoothed: the main way, then its blind ends (`farBankTrail`) */
export function autumnTrail(): XZ[][] {
  const S = TRAIL.straight;
  const main = smoothWay(TRAIL.main, { pin: (x, z) => Math.abs(x - S.x) < 0.8 && z > S.z0 && z < S.z1 });
  const on = ([x, z]: XZ) => main.reduce((b, q) => (Math.hypot(q[0] - x, q[1] - z) < Math.hypot(b[0] - x, b[1] - z) ? q : b));
  return [main, ...TRAIL.ends.map((e) => smoothWay([on(e[0]), ...e.slice(1)]))];
}

/** the lines that are carved: the main way's pieces inside the stretches (each a segment past the edge), then the blind ends */
export function autumnLines(): { main: XZ[][]; ends: XZ[][] } {
  const trail = autumnTrail();
  const way = trail[0];
  const main: XZ[][] = [];
  for (const s of AUTUMN_BANK.stretches) {
    const inside = ([x, z]: XZ) => x >= s.x0 && z >= s.z0 && z <= s.z1;
    let piece: XZ[] = [];
    for (let k = 1; k < way.length; k++) {
      if (inside(way[k - 1]) || inside(way[k])) {
        if (!piece.length) main.push((piece = [way[k - 1]]));
        piece.push(way[k]);
      } else piece = [];
    }
  }
  return { main, ends: BLIND_ENDS.map((i) => trail[i]) };
}

/** the bench's heights along a line, from the ground's: both ends stay as given */
function graded(pts: readonly XZ[], y0: readonly number[]): number[] {
  const last = pts.length - 1;
  const ds = pts.map((p, k) => (k ? Math.hypot(p[0] - pts[k - 1][0], p[1] - pts[k - 1][1]) : 0));
  const total = ds.reduce((a, d) => a + d, 0);
  const G = AUTUMN_BANK.maxGrade;
  if (Math.abs(y0[last] - y0[0]) > total * G) {
    let s = 0;
    return ds.map((d) => y0[0] + ((y0[last] - y0[0]) * (s += d)) / total);
  }
  const y = [...y0];
  for (let k = 1; k <= last; k++) y[k] = Math.min(y[k], y[k - 1] + ds[k] * G);
  for (let k = last - 1; k >= 0; k--) y[k] = Math.min(y[k], y[k + 1] + ds[k + 1] * G);
  return y;
}

type Bench = { pts: XZ[]; y: number[] };
/** the nearest point of the benches: how far, and the bench's height there */
function nearest(benches: readonly Bench[], x: number, z: number): { dist: number; y: number } {
  const near = { dist: Infinity, y: 0 };
  for (const { pts, y } of benches)
    for (let k = 1; k < pts.length; k++) {
      const [ax, az] = pts[k - 1];
      const ex = pts[k][0] - ax;
      const ez = pts[k][1] - az;
      const u = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
      const dist = Math.hypot(ax + ex * u - x, az + ez * u - z);
      if (dist < near.dist) Object.assign(near, { dist, y: y[k - 1] + (y[k] - y[k - 1]) * u });
    }
  return near;
}

/** What `clearEditedCells` (relief.ts) does: passed in, so this file reads nothing of the relief's. */
type ClearEdited = (b: LevelBuilder, changed: Uint8Array, before: ArrayLike<number>, withTrees?: boolean) => { decor: number; solids: { id: number; tag: string; at: [number, number, number] }[]; structures: number[] };
/** The last build's edit, for the tests. */
export const AUTUMN_BANK_LAST: { cells: number; minSouthX: number; droppedTrunks: number; bankDecor: number; cleared: ReturnType<ClearEdited> | null } = { cells: 0, minSouthX: Infinity, droppedTrunks: 0, bankDecor: 0, cleared: null };

/** Pre-bank heights and removed solid boxes tied to the edited terrain object so `farBank.ts` does not flip a tree/shrub decision outside edited cells. */
export const AUTUMN_BANK_BEFORE = new WeakMap<TerrainData, { heights: Float64Array; removed: Box3[] }>();

export function applyAutumnBank(b: LevelBuilder, journey: boolean, clear: ClearEdited): number {
  Object.assign(AUTUMN_BANK_LAST, { cells: 0, minSouthX: Infinity, droppedTrunks: 0, bankDecor: 0, cleared: null });
  if (!AUTUMN_BANK_ON.on || !journey) return 0;
  const A = AUTUMN_BANK;
  const t = b.terrain;
  const H = t.heights;
  const hf = new Heightfield(t);
  const lines = autumnLines();
  const ground = (pts: readonly XZ[]) => pts.map(([x, z]) => hf.height(x, z));
  const main = lines.main.map((pts): Bench => ({ pts, y: graded(pts, ground(pts)) }));
  const ends = lines.ends.map((pts): Bench => {
    const y0 = ground(pts);
    const from = nearest(main, ...pts[0]);
    if (from.dist < A.width / 2) y0[0] = from.y;
    return { pts, y: graded(pts, y0) };
  });
  const benches = [...main, ...ends];

  const before = Float64Array.from(H);
  const changed = new Uint8Array(H.length);
  const tCut = Math.tan((A.cutDeg * Math.PI) / 180);
  const tFill = Math.tan((A.fillDeg * Math.PI) / 180);
  const far = A.width / 2 + A.margin + A.reach;
  const all = benches.flatMap((q) => q.pts);
  const col = (x: number) => Math.max(0, Math.min(t.cols - 1, Math.round((x - t.originX) / t.cellSize)));
  const row = (z: number) => Math.max(0, Math.min(t.rows - 1, Math.round((z - t.originZ) / t.cellSize)));
  const [c0, c1] = [col(Math.min(...all.map((p) => p[0])) - far), col(Math.max(...all.map((p) => p[0])) + far)];
  const [r0, r1] = [row(Math.min(...all.map((p) => p[1])) - far), row(Math.max(...all.map((p) => p[1])) + far)];
  let n = 0;
  for (let r = r0; r <= r1; r++)
    for (let c = c0; c <= c1; c++) {
      const i = r * t.cols + c;
      const x = t.originX + c * t.cellSize, z = t.originZ + r * t.cellSize;
      // continuous envelope across main + blind ends so their junction has no vertical step:
      // each bench caps uphill ground at y + e * tCut and supports downhill ground at y - e * tFill
      let ceil = Infinity, floor = -Infinity, minE = Infinity, hit = false;
      for (const b0 of benches) {
        const { dist, y } = nearest([b0], x, z);
        if (dist > far) continue;
        hit = true;
        const e = Math.max(0, dist - A.width / 2 - A.margin);
        if (e < minE) minE = e;
        ceil = Math.min(ceil, y + e * tCut);
        floor = Math.max(floor, y - e * tFill);
      }
      if (!hit) continue;
      const e = minE;
      // continuous across e = 0: inside any flat bench ceil <= y <= floor so min(ceil, max(floor, before)) = min(y)
      const target = Math.min(ceil, Math.max(floor, before[i]));
      if (Math.abs(target - before[i]) <= 0.01) continue;
      H[i] = target;
      changed[i] = 1;
      n++;
      if (z <= 320 && x < AUTUMN_BANK_LAST.minSouthX) AUTUMN_BANK_LAST.minSouthX = x;
      // (the bank he sees above the trail is bare earth)
      if (t.paint && e > 0 && target < before[i] - 0.1) t.paint[i] = 0;
    }
  AUTUMN_BANK_LAST.cells = n;
  const beforeBoxes = new Map(b.solids.map((s) => [s.id, s.box]));
  const cleared = clear(b, changed, before, true);
  const removedBoxes = cleared.solids.map((q) => beforeBoxes.get(q.id)).filter((bx): bx is Box3 => !!bx);
  if (n > 0) AUTUMN_BANK_BEFORE.set(t, { heights: before, removed: removedBoxes });
  AUTUMN_BANK_LAST.cleared = cleared;
  let droppedTrunks = cleared.solids.filter((s) => s.tag === 'trunk').length;
  // Captain's mend #1: remove any tree/trunk left perched on the steep cut face (> 42 deg) or overhanging the cut edge (> 0.6 m),
  // and seat surviving trees near edited cells cleanly into the new soil so no trunk ends flat above the ground.
  const hfNew = new Heightfield(t);
  const onEdited = (x: number, z: number) => {
    const cc = Math.floor((x - t.originX) / t.cellSize), rr = Math.floor((z - t.originZ) / t.cellSize);
    if (cc < 0 || rr < 0 || cc + 1 >= t.cols || rr + 1 >= t.rows) return false;
    const i = rr * t.cols + cc;
    return !!(changed[i] || changed[i + 1] || changed[i + t.cols] || changed[i + t.cols + 1]);
  };
  const TREE_KINDS = new Set<string>(['pine', 'maple', 'blossom', 'sakura', 'willow', 'cedar', 'oak', 'birch', 'deadTree', 'twisted']);
  const dropAt: [number, number][] = [];
  for (let i = b.decor.length - 1; i >= 0; i--) {
    const d = b.decor[i];
    if (!TREE_KINDS.has(d.kind) || !onEdited(d.pos.x, d.pos.z)) continue;
    const { x, z } = d.pos;
    const yNew = hfNew.height(x, z);
    const slope = Math.atan(Math.hypot(hfNew.height(x + 1, z) - hfNew.height(x - 1, z), hfNew.height(x, z + 1) - hfNew.height(x, z - 1)) / 2) * (180 / Math.PI);
    const minRim = Math.min(hfNew.height(x + 0.8, z), hfNew.height(x - 0.8, z), hfNew.height(x, z + 0.8), hfNew.height(x, z - 0.8));
    if (slope > 42 || yNew - minRim > 0.6) {
      dropAt.push([x, z]);
      b.decor.splice(i, 1);
      continue;
    }
    if (Math.abs(d.pos.y - (yNew - 0.12)) > 0.02) d.pos.y = yNew - 0.12;
  }
  if (dropAt.length)
    for (let i = b.solids.length - 1; i >= 0; i--) {
      const s = b.solids[i];
      if (s.tag !== 'trunk') continue;
      const mx = (s.box.min.x + s.box.max.x) / 2, mz = (s.box.min.z + s.box.max.z) / 2;
      if (dropAt.some(([tx, tz]) => Math.hypot(mx - tx, mz - tz) < 1.2)) {
        removedBoxes.push(s.box);
        b.solids.splice(i, 1);
        droppedTrunks++;
      }
    }
  AUTUMN_BANK_LAST.droppedTrunks = droppedTrunks;
  // Captain's mend #2: dress the bare cut bank & foot with stones, ferns, and tufts, and the downhill shoulder with small autumn shrubs (visual decor only, no solids).
  const hash = (x: number, z: number) => {
    const v = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
    return v - Math.floor(v);
  };
  let bankDecor = 0;
  for (let r = r0; r <= r1; r++)
    for (let c = c0; c <= c1; c++) {
      const i = r * t.cols + c;
      if (!changed[i]) continue;
      const x = t.originX + c * t.cellSize, z = t.originZ + r * t.cellSize;
      const { dist, y: benchY } = nearest(benches, x, z);
      if (dist < A.width / 2 + 0.5 || dist > A.width / 2 + A.margin + 4.5) continue;
      const k = hash(x, z);
      if (k > 0.55) continue;
      const jx = x + (hash(x + 3, z) - 0.5) * 1.1, jz = z + (hash(x, z + 7) - 0.5) * 1.1;
      if (!onEdited(jx, jz)) continue;
      const jy = hfNew.height(jx, jz);
      const yaw = hash(x + 11, z + 5) * Math.PI * 2;
      const seed = Math.floor(hash(x + 19, z + 23) * 1e6);
      const uphill = H[i] > benchY + 0.25;
      if (uphill) {
        if (k < 0.2) b.decorAt('rock', jx, jz, { y: jy - 0.1, yaw, scale: 0.25 + k * 0.8, seed, tag: 'autumn-bank' });
        else if (k < 0.4) b.decorAt('grass', jx, jz, { y: jy - 0.05, yaw, scale: 0.75 + k * 0.6, seed, tag: 'fern' });
        else b.decorAt('grass', jx, jz, { y: jy - 0.05, yaw, scale: 0.7 + k * 0.5, seed, tag: 'bush' });
      } else {
        // Downhill shoulder or bank foot: small autumn shrubs, bushes, and ferns
        if (k < 0.22) b.decorAt('maple', jx, jz, { y: jy - 0.08, yaw, scale: 0.45 + k * 1.1, seed, tag: 'shrub' });
        else if (k < 0.4) b.decorAt('grass', jx, jz, { y: jy - 0.05, yaw, scale: 0.8 + k * 0.5, seed, tag: 'bush' });
        else b.decorAt('grass', jx, jz, { y: jy - 0.05, yaw, scale: 0.75 + k * 0.5, seed, tag: 'fern' });
      }
      bankDecor++;
    }
  AUTUMN_BANK_LAST.bankDecor = bankDecor;
  return n;
}
