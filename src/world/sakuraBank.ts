// THE SAKURA MAZE'S TRAIL IS LEVELLED ACROSS where it runs along the hillside (z -148 to -100, x 58 and more): it lay on the ground as it was, tilted sideways by up to
// 29 degrees. A LATE ground edit (`deferLateTerrain`), journey only, right after the gully's fill (`sakuraGround.ts`) and before anything of the maze's is built, so its
// trees, lanterns and camps stand on the finished ground:
//  - AN EARTH BENCH, cut and filled as the far bank's is (`autumnBank.ts`): level across the trail and 1.4 m each side; uphill a bank at 58 degrees until it meets
//    the ground, downhill a shoulder at 28.
//  - ITS COURSE AND ITS HEIGHT ARE THE OLD ONES: the middle follows the ground, only its kinks eased to `maxGrade`.
//  - IT FADES OUT over the first and last 4 m, quickly at first: the ground is still tilted by 20 degrees at z -100, and 2 m before it the trail has to be level already.
//  - NO CELL OUTSIDE `keep` CHANGES: north of it stands the curving fence, west of it camp 2, south of it the lieutenant's camp.
// Off, the level is what it was.
import type { Box3 } from '../core/math';
import type { TerrainData } from '../core/contract';
import { Heightfield } from '../core/terrain';
import type { LevelBuilder } from './builder';
import { SAKURA_MAZE, sakuraTrail } from './journey/sakuraMaze';

type XZ = [number, number];
export const SAKURA_BANK_ON = { on: true };
export const SAKURA_BANK = {
  width: SAKURA_MAZE.width,
  margin: 1.4,
  cutDeg: 58,
  fillDeg: 28,
  reach: 12,
  maxGrade: 0.28,
  fade: 4,
  /** the cut bank's stones and plants: one place every `step` metres, this `share` of them taken, `from` … `to` metres past the bench's edge; `cleared`: half the side of the square
   *  the maze clears round each point of its trail (3.2), and a little */
  dress: { step: 0.9, share: 0.4, from: 0.1, to: 2.6, cleared: 3.3 },
  /** the stretch of the trail that is levelled */
  stretch: { z0: -148, z1: -100, x0: 58 },
  /** the only ground that may change: whole cells, so a vertex on its edge stays */
  keep: { x0: 57, z0: -150, z1: -100 },
} as const;

/** the levelled stretch of the trail as it is walked, cut at z0 and z1 exactly */
export function sakuraBankLine(): XZ[] {
  const { z0, z1, x0 } = SAKURA_BANK.stretch;
  const way = sakuraTrail();
  const inside = ([x, z]: readonly [number, number]) => x >= x0 && z >= z0 && z <= z1;
  const first = way.findIndex(inside);
  let last = first;
  while (last + 1 < way.length && inside(way[last + 1])) last++;
  if (first < 1 || last + 1 >= way.length) throw new Error('sakura bank: the trail does not run through its stretch');
  const cut = (a: readonly [number, number], b: readonly [number, number], z: number): XZ => [a[0] + ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]), z];
  const line: XZ[] = [cut(way[first - 1], way[first], z0), ...way.slice(first, last + 1).map(([x, z]): XZ => [x, z]), cut(way[last], way[last + 1], z1)];
  return line.filter((p, i) => !i || Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1]) > 1e-6);
}

/** metres along the line, at each of its points */
const along = (pts: readonly XZ[]): number[] => {
  let s = 0;
  return pts.map((p, k) => (s += k ? Math.hypot(p[0] - pts[k - 1][0], p[1] - pts[k - 1][1]) : 0));
};

/** the bench's heights: half-way between the highest line under the ground and the lowest line over it that keep to `maxGrade`, so it leaves the ground as little as it can */
function eased(s: readonly number[], y0: readonly number[]): number[] {
  const G = SAKURA_BANK.maxGrade;
  return s.map((a) => (Math.min(...y0.map((y, k) => y + G * Math.abs(s[k] - a))) + Math.max(...y0.map((y, k) => y - G * Math.abs(s[k] - a)))) / 2);
}

/** the nearest point of the line: how far, how far along, and the bench's height there */
function nearest(pts: readonly XZ[], s: readonly number[], y: readonly number[], x: number, z: number): { dist: number; s: number; y: number } {
  const near = { dist: Infinity, s: 0, y: 0 };
  for (let k = 1; k < pts.length; k++) {
    const [ax, az] = pts[k - 1], ex = pts[k][0] - ax, ez = pts[k][1] - az;
    const u = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez)));
    const dist = Math.hypot(ax + ex * u - x, az + ez * u - z);
    if (dist < near.dist) Object.assign(near, { dist, s: s[k - 1] + (s[k] - s[k - 1]) * u, y: y[k - 1] + (y[k] - y[k - 1]) * u });
  }
  return near;
}

/** What `clearEditedCells` (relief.ts) does: passed in, so this file reads nothing of the relief's. */
type ClearEdited = (b: LevelBuilder, changed: Uint8Array, before: ArrayLike<number>, withTrees?: boolean) => { decor: number; solids: { id: number; tag: string; at: [number, number, number] }[]; structures: number[] };
/** The last build's edit, for the tests. `kept`: the highest solid, had it stood on edited ground (see below) */
export const SAKURA_BANK_LAST: { cells: number; droppedTrunks: number; bankDecor: number; kept: number | null; cleared: ReturnType<ClearEdited> | null } = { cells: 0, droppedTrunks: 0, bankDecor: 0, kept: null, cleared: null };

const TREES = new Set<string>(['pine', 'maple', 'blossom', 'bamboo']);
const hash = (x: number, z: number) => {
  const v = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return v - Math.floor(v);
};

/** Pre-bank terrain heights and removed ground-trunk boxes tied to the edited terrain object so `sakuraMaze.ts` reads pre-bank slope/clearance during planting without shifting its RNG. */
export const SAKURA_BANK_BEFORE = new WeakMap<TerrainData, { hf: Heightfield; removed: { tag?: string; box: Box3 }[] }>();

export function applySakuraBank(b: LevelBuilder, journey: boolean, clear: ClearEdited): number {
  Object.assign(SAKURA_BANK_LAST, { cells: 0, droppedTrunks: 0, bankDecor: 0, kept: null, cleared: null });
  if (!SAKURA_BANK_ON.on || !journey) return 0;
  const A = SAKURA_BANK, t = b.terrain, H = t.heights, cs = t.cellSize;
  const before = Float64Array.from(H), changed = new Uint8Array(H.length);
  const was = new Heightfield({ ...t, heights: Array.from(before) });
  const pts = sakuraBankLine(), s = along(pts), total = s[s.length - 1];
  // Set each interior bench point to its downhill edge height so the bench is cut into the uphill side without needing > 0.35 m of fill
  const y0 = pts.map(([x, z], k) => {
    const yc = was.height(x, z);
    if (k === 0 || k === pts.length - 1) return yc;
    const p = pts[k - 1], q = pts[k + 1], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    const nx = -(q[1] - p[1]) / l, nz = (q[0] - p[0]) / l, w = A.width / 2;
    return Math.min(yc, was.height(x + nx * w, z + nz * w), was.height(x - nx * w, z - nz * w));
  });
  const y = eased(s, y0);
  const half = A.width / 2 + A.margin, far = half + A.reach;
  const tCut = Math.tan((A.cutDeg * Math.PI) / 180), tFill = Math.tan((A.fillDeg * Math.PI) / 180);
  /** 0 at both ends of the stretch, 1 from `fade` metres in */
  const weight = (a: number) => 1 - (1 - Math.max(0, Math.min(1, Math.min(a, total - a) / A.fade))) ** 2;

  let cells = 0;
  for (let i = 0; i < H.length; i++) {
    const x = t.originX + (i % t.cols) * cs, z = t.originZ + Math.floor(i / t.cols) * cs;
    if (x - cs < A.keep.x0 || z - cs < A.keep.z0 || z + cs > A.keep.z1) continue;
    const near = nearest(pts, s, y, x, z);
    if (near.dist > far) continue;
    const e = Math.max(0, near.dist - half);
    const ceil = near.y + e * tCut;
    // Cut-only bench (never raises ground > 0.35 m, staying strictly below the Mechanics Lead's 0.5 m reach threshold near the King's wall and leaving camp 2's side path gentle)
    const floor = Math.min(before[i] + 0.35, near.y - e * tFill);
    const target = before[i] + (Math.min(ceil, Math.max(floor, before[i])) - before[i]) * weight(near.s);
    if (Math.abs(target - before[i]) <= 0.01) continue;
    H[i] = target;
    changed[i] = 1;
    // (the bank he sees above the trail is bare earth)
    if (t.paint && e > 0 && target < before[i] - 0.1) t.paint[i] = 0;
    cells++;
  }
  if (!cells) return 0;
  const beforeSolids = new Map(b.solids.map((s) => [s.id, { tag: s.tag, box: s.box }]));
  const last = b.solids.reduce((m, q) => (q.id > m.id ? q : m), b.solids[0]);
  const cleared = clear(b, changed, before, true);
  const removedBoxes = cleared.solids.map((q) => beforeSolids.get(q.id)).filter((bx): bx is { tag: string | undefined; box: Box3 } => !!bx);
  SAKURA_BANK_BEFORE.set(t, { hf: new Heightfield({ ...t, heights: Array.from(before) }), removed: removedBoxes });
  let droppedTrunks = cleared.solids.filter((q) => q.tag.endsWith('/trunk')).length; // (its tags are `material/tag`)

  // (a tree left on the cut's face or over its edge goes, body and all; the others are seated in the new soil)
  const now = new Heightfield(t);
  const onEdited = (x: number, z: number) => {
    const i = Math.floor((z - t.originZ) / cs) * t.cols + Math.floor((x - t.originX) / cs);
    return !!(changed[i] || changed[i + 1] || changed[i + t.cols] || changed[i + t.cols + 1]);
  };
  const gone: XZ[] = [];
  for (let k = b.decor.length - 1; k >= 0; k--) {
    const d = b.decor[k], { x, z } = d.pos;
    if (!TREES.has(d.kind) || !onEdited(x, z)) continue;
    const g = now.height(x, z), rim = Math.min(now.height(x + 0.8, z), now.height(x - 0.8, z), now.height(x, z + 0.8), now.height(x, z - 0.8));
    if (now.slopeDeg(x, z) > 42 || g - rim > 0.6) {
      gone.push([x, z]);
      b.decor.splice(k, 1);
    } else d.pos.y = Math.min(d.pos.y, g);
  }
  for (let k = b.solids.length - 1; k >= 0; k--) {
    const { tag, box: q } = b.solids[k];
    if (tag !== 'trunk' || !gone.some(([x, z]) => Math.hypot((q.min.x + q.max.x) / 2 - x, (q.min.z + q.max.z) / 2 - z) < 0.3)) continue;
    removedBoxes.push({ tag, box: q });
    b.solids.splice(k, 1);
    droppedTrunks++;
  }
  // (NO ID MOVES: the journey's structures are numbered from the highest solid that stands, so that one never goes: see `applySakuraGround`)
  if (last && !b.solids.includes(last)) {
    const dy = now.height((last.box.min.x + last.box.max.x) / 2, (last.box.min.z + last.box.max.z) / 2) - 0.3 - last.box.min.y;
    last.box.min.y += dy;
    last.box.max.y += dy;
    b.solids.push(last);
    if (last.tag === 'trunk') droppedTrunks--;
    cleared.solids = cleared.solids.filter((q) => q.id !== last.id);
    SAKURA_BANK_LAST.kept = last.id;
  }

  // THE CUT BANK, dressed with a few stones, ferns and bushes: drawn only. (None where the maze clears the undergrowth afterwards, a square round each point of its trail)
  let bankDecor = 0;
  const { step, share, from, to, cleared: square } = A.dress;
  const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
  for (let gz = Math.min(...zs) - far; gz < Math.max(...zs) + far; gz += step)
    for (let gx = Math.min(...xs) - far; gx < Math.max(...xs) + far; gx += step) {
      const k = hash(gx, gz);
      if (k > share) continue;
      const x = gx + (hash(gx + 3, gz) - 0.5) * step, z = gz + (hash(gx, gz + 7) - 0.5) * step;
      const near = nearest(pts, s, y, x, z);
      if (near.dist < half + from || near.dist > half + to || !onEdited(x, z)) continue;
      const g = now.height(x, z);
      if (g < near.y + 0.25 || sakuraTrail().some((p) => Math.max(Math.abs(p[0] - x), Math.abs(p[1] - z)) < square)) continue;
      const o = { yaw: hash(gx + 11, gz + 5) * Math.PI * 2, seed: Math.floor(hash(gx + 19, gz + 23) * 1e6) }, kind = k / share;
      if (kind < 0.35) b.decorAt('rock', x, z, { ...o, y: g - 0.1, scale: 0.25 + kind * 0.5, tag: 'sakura-bank' });
      else if (kind < 0.75) b.decorAt('grass', x, z, { ...o, y: g - 0.05, scale: 0.5 + kind * 0.5, tag: 'fern' });
      else b.decorAt('grass', x, z, { ...o, y: g - 0.05, scale: 0.2 + kind * 0.5, tag: 'bush' });
      bankDecor++;
    }
  Object.assign(SAKURA_BANK_LAST, { cells, droppedTrunks, bankDecor, cleared });
  return cells;
}
