// THE HIGHER GROUND (the user's new valley, the captain's 6c80654d and the forest owner's order): everything north of the cliff
// goes up in ONE step — ground, distant hills, water, buildings, enemies, shrines, gates — so nothing there moves against the
// rest. The cliff is the step itself, right across the valley at z 658; the river falls over it; one broad slope climbs it on the
// east bank.
//
// ORDER: after everything that is placed at the old heights (the palace, its gates, garrison and shrines), before the hunters'
// forest, whose trails climb the cliff and are laid on the finished ground (leg 4's post-stretch jobs).
import type { Fall, Level, River, TerrainData } from '../core/contract';
import { smoothstep } from '../core/math';
import { Heightfield } from '../core/terrain';
import { RELIEF_OF } from './ascent/build';
import { realStandable } from './forestGround';
import type { StretchRecord } from './stretch';

export const NORTH_LIFT = {
  on: true,
  /** the first raised row: the cliff's face is the one 2 m cell south of it */
  z: 658,
  /** the lift, m: one number for everything north of the line (12: in the river the edge is the lip's own bed, which must stand
   *  9.5 m over the highest place he reaches near it — up to 63.9 m — on every seed; 10 left 6.7) */
  dy: 12,
  /** the river's sill under the lip: its bed at most this far under the water on the cliff's row (0.3 left the edge 9.41 m over
   *  the climb's foot on seed 1; the lead's floor is 9.5: on earth, with every ability, a real player's feet got to 7.95) */
  sill: 0.15,
  /** the cliff's EDGE (the lead's rule: 9.5 m; 55 m, from the real player's longest jumps with Phase, 2026-12-22): at each
   *  point `over` m above the highest place a player reaches within `reach` m of its foot — higher than the raised ground where it must be, eased back to it over `back` m */
  edge: { over: 9.6, reach: 55, back: 10 },
  /** THE LOOKOUT's SHELF (x 42 … 58): level from the edge to `flat`, so nothing stands up in front of him; it runs out west to `x`, and
   *  north before the lit trail to the stables, whose ground stays (`end`: 2.5 m south of its line) */
  shelf: { x: 36, x0: 42, x1: 58, flat: 676, y: 76.5, end: (x: number): number => (x < 42 ? 682.6 - (42 - x) * 0.95 : Math.min(687, 683.5 + 0.44 * (x - 44))) },
  /** THE SNOW BANK behind the lookout (world construction's heights): the ledge grows out of it instead of standing on a level floor.
   *  Over the shelf, per 2 m vertex; rows from `z0`, columns from `x0`. The edge's row and the gorge's rim stay at the shelf's height */
  bank: { x0: 50, z0: 660, over: [[1.2, 2.0, 2.0, 1.2], [1.0, 2.0, 2.0, 1.2], [0.4, 1.1, 1.4, 1.0], [0, 0.4, 0.7, 0.6]] },
  /** THE RISE in the maze's floor that alone would push that shelf up by as much as 2.6 m (most on seeds 3, 9 and 11): pressed to `keep`
   *  of what it stands over `from`, on the seeds where ground he stands on within reach of the shelf's edge is over `when` */
  rise: { x0: 16, x1: 42, z0: 592, z1: 620, ease: 4, when: 67, from: 65.3, keep: 0.35 },
  /** the rims rise ahead of the line, over `z0` … the line, wherever they stand well over the floor: no step on the skyline */
  rim: { z0: 598, lo: 82, hi: 96 },
  /** THE EAST BANK's FOOT: from x0 the bank's own 27–50° slope is a face, so the highest ground beside the cliff is the floor.
   *  Sheer (k) for `over` m, then on up at `on` (54°, past the 50.7° he stands on) until the hillside itself is higher: NO SHELF.
   *  (It ended in a flat one, 10 m wide, up to z 656: seed 6's natural hill at (106, 71, 544) led onto it and over the cliff, and
   *  a player who fell in there took 38 s to leave. It runs into the valley's edge, to 144: ended at 134 to 140 it left a dip before that edge, flat enough
   *  to stand in, 100 m up; at 144 there is none) */
  eastFoot: { x0: 112, z0: 542, k: 3, over: 12, on: 1.4, x1: 144 },
  /** THE HILL AT ITS SOUTH END: seed 6 has a natural one, 71 m at (106, 544), right against that face: he scrambled 13 m up beside
   *  it (the movement audit; it led nowhere). Cut down to the forest's floor on any seed that has one */
  hill: { x0: 86, x1: 112, z0: 542, z1: 556, y: 64.5 },
  /** THE WEST END, closed twice (the hop flood on 60fac2dd: from the ledges south of the forest up the natural hillside at the
   *  stair's south-west corner, onto the west wall's flat top at 80 m, north along it and over the line with Phase).
   *  corner: the hillside is a face from x0 west, over rows z0 … z1 (the west foot's own face begins at 562);
   *  rib: across the wall's top, a knife `over` m above it, from z0 to the line */
  westEnd: { corner: { x0: -34, x1: -76, z0: 536, z1: 560, k: 3, top: 88 }, rib: { x0: -52, x1: -84, z0: 638, k: 3, over: 11 } },
  /** THE CLIMB: the broad slope, x0 … x1, from the floor at z0 to the raised ground at z1 — cut INTO the cliff, not built up
   *  before it: a slope rising south of the line stood at 69.7 m 16 m from the river's lip at 73 (the movement audit), a way
   *  past the cliff from its side; now nothing south of the line stands over 64.5, and the cutting's walls close the rest */
  /** (`flank`: beside it, within 14 m, the edge stands 7.5 m over the climb's own top — nobody on the slope, or on the rocks
   *  beside it, reaches the edge but by the top itself; from the river's bank on: the water's edge is the lift's) */
  climb: { x0: 98, x1: 112, z0: 652, z1: 684, flank: { within: 14, over: 7.5, x0: 86 }, wall: { x0: 86, z1: 674, z2: 682 } },
  river: { x0: 60, x1: 92 },
  /** THE BRIDGES' BANKS (the water coder's decks, x 68 … 86): flat for 3 m beyond each end, at the lower deck's height; the
   *  upper one's by the lift */
  banks: { y: 62.8, x: [66, 68, 86, 88], z: [[628, 632], [688, 694]] },
} as const as {
  on: boolean; z: number; dy: number; sill: number;
  edge: { over: number; reach: number; back: number };
  bank: { x0: number; z0: number; over: number[][] };
  shelf: { x: number; x0: number; x1: number; flat: number; y: number; end: (x: number) => number };
  rise: { x0: number; x1: number; z0: number; z1: number; ease: number; when: number; from: number; keep: number };
  rim: { z0: number; lo: number; hi: number };
  eastFoot: { x0: number; z0: number; k: number; over: number; on: number; x1: number };
  hill: { x0: number; x1: number; z0: number; z1: number; y: number };
  westEnd: { corner: { x0: number; x1: number; z0: number; z1: number; k: number; top: number }; rib: { x0: number; x1: number; z0: number; k: number; over: number } }; climb: { x0: number; x1: number; z0: number; z1: number; flank: { within: number; over: number; x0: number }; wall: { x0: number; z1: number; z2: number } }; river: { x0: number; x1: number };
  banks: { y: number; x: number[]; z: number[][] };
};

export type NorthLiftRecord = { dy: number; edge: { x: number; foot: number; y: number; top: number }[]; edited: number[]; spanning: string[] };
export const NORTH_LIFT_OF = new WeakMap<Level, NorthLiftRecord>();

type V3 = { x: number; y: number; z: number };
const isV3 = (o: unknown): o is V3 => !!o && typeof (o as V3).x === 'number' && typeof (o as V3).y === 'number' && typeof (o as V3).z === 'number';
const isBox = (o: unknown): o is { min: V3; max: V3 } => !!o && isV3((o as { min?: unknown }).min) && isV3((o as { max?: unknown }).max);
const isDir = (k: string) => /dir|normal|facing|forward|heading/i.test(k);

/** the ground a body walks to from the forest's start, south of the line: grid vertices, the shallow river waded */
export function walked(hf: Heightfield, t: TerrainData, zEnd: number): { x: number; z: number; y: number }[] {
  const cs = t.cellSize;
  const X0 = -70, X1 = 126, Z0 = 540;
  const C = Math.round((X1 - X0) / cs) + 1;
  const R = Math.round((zEnd - Z0) / cs) + 1;
  const seen = new Uint8Array(C * R);
  const q = [Math.round((564 - Z0) / cs) * C + Math.round((22 - X0) / cs)];
  seen[q[0]] = 1;
  const out: { x: number; z: number; y: number }[] = [];
  while (q.length) {
    const i = q.pop()!;
    const c = i % C;
    const r = Math.floor(i / C);
    const x = X0 + c * cs;
    const z = Z0 + r * cs;
    const y = hf.height(x, z);
    out.push({ x, z, y });
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = c + dc;
      const b = r + dr;
      if (a < 0 || b < 0 || a >= C || b >= R || seen[b * C + a]) continue;
      const xx = X0 + a * cs;
      const zz = Z0 + b * cs;
      if (!realStandable(hf, xx, zz) || hf.height(xx, zz) - y > cs * 1.22) continue;
      seen[b * C + a] = 1;
      q.push(b * C + a);
    }
  }
  return out;
}

/** THE BRIDGES' BANKS, flat at the decks' ends: before the bridges are built (they read their tops off this ground) */
export function valleyBanks(level: Level): void {
  if (!NORTH_LIFT.on) return;
  const t = level.terrain;
  const { banks } = NORTH_LIFT;
  for (const [z0, z1] of banks.z)
    for (let z = z0; z <= z1 + 1e-6; z += t.cellSize)
      for (const x of banks.x) t.heights[Math.round((z - t.originZ) / t.cellSize) * t.cols + Math.round((x - t.originX) / t.cellSize)] = banks.y;
}

export function northLift(level: Level, parts?: { legs: unknown[] } | null, rec?: StretchRecord): void {
  const N = NORTH_LIFT;
  if (!N.on || NORTH_LIFT_OF.has(level)) return;
  const L = N.z;
  const D = N.dy;
  const t = level.terrain;
  const cs = t.cellSize;
  const H = t.heights;
  const C = t.cols;
  const base = Float64Array.from(H);
  const X = (c: number) => t.originX + c * cs;
  const Z = (r: number) => t.originZ + r * cs;
  const col = (x: number) => Math.round((x - t.originX) / cs);
  const row = (z: number) => Math.round((z - t.originZ) / cs);
  const rL = row(L);

  // (1) THE GROUND: the north up as one piece; the rims ahead of it
  const rimLift = (z: number, y: number) => D * smoothstep(N.rim.z0, L, z) * smoothstep(N.rim.lo, N.rim.hi, y);
  for (let r = 0; r < t.rows; r++) {
    const z = Z(r);
    if (z < N.rim.z0) continue;
    for (let c = 0; c < C; c++) H[r * C + c] += z >= L - 1e-6 ? D : rimLift(z, H[r * C + c]);
  }
  // (2) THE EAST BANK's FOOT, south of the line
  for (let r = row(N.hill.z0); r <= row(N.hill.z1); r++) for (let c = col(N.hill.x0); c <= col(N.hill.x1); c++) H[r * C + c] = Math.min(H[r * C + c], N.hill.y);
  {
    const E = N.eastFoot;
    for (let r = row(E.z0); r < rL; r++) {
      const foot = H[r * C + col(E.x0)];
      for (let c = col(E.x0) + 1; X(c) <= E.x1; c++) {
        const d = X(c) - E.x0;
        const h = foot + Math.min(E.k * d, E.over + E.on * (d - E.over / E.k));
        if (h > H[r * C + c]) H[r * C + c] = h;
      }
    }
  }
  // (2b) THE WEST END: the corner's face, and the rib across the wall's top
  {
    const E = N.westEnd.corner;
    for (let r = row(E.z0); r <= row(E.z1); r++) {
      const foot = H[r * C + col(E.x0)];
      for (let c = col(E.x0) - 1; X(c) >= E.x1 - 1e-6; c--) {
        const h = Math.min(foot + E.k * (E.x0 - X(c)), E.top);
        if (h > H[r * C + c]) H[r * C + c] = h;
      }
    }
    const V = N.westEnd.rib;
    for (let c = col(V.x1); X(c) <= V.x0 + 1e-6; c++) {
      // (the wall's top on this column, south of the rib)
      let top = -Infinity;
      for (let r = row(V.z0 - 14); r < row(V.z0); r++) top = Math.max(top, H[r * C + c]);
      for (let r = row(V.z0); r < rL; r++) {
        const h = Math.min(top + V.k * (Z(r) - V.z0 + cs), top + V.over);
        if (h > H[r * C + c]) H[r * C + c] = h;
      }
      // (and on over the line, so the raised ground beside it is no lower landing)
      for (let r = rL; r < rL + 4; r++) H[r * C + c] = Math.max(H[r * C + c], top + V.over);
    }
  }
  // (2c) THE RISE in the maze's floor
  {
    const R = N.rise;
    const S = N.shelf;
    const hf = new Heightfield(t);
    const seen = (x: number, z: number) => Math.hypot(Math.max(S.x0 - x, 0, x - S.x1), z - (L - cs)) <= N.edge.reach;
    let high = -Infinity;
    for (let z = R.z0; z <= R.z1; z += cs) for (let x = R.x0; x <= R.x1; x += cs) if (seen(x, z) && realStandable(hf, x, z)) high = Math.max(high, H[row(z) * C + col(x)]);
    if (high > R.when)
      for (let z = R.z0; z <= R.z1; z += cs)
        for (let x = R.x0; x <= R.x1; x += cs) {
          const i = row(z) * C + col(x);
          const w = Math.min(1, Math.min(x - R.x0 + cs, R.x1 + cs - x, z - R.z0 + cs, R.z1 + cs - z) / R.ease);
          if (H[i] > R.from) H[i] -= w * (1 - R.keep) * (H[i] - R.from);
        }
  }
  // (3) THE CLIFF's EDGE: over the highest ground walked to within reach of its foot
  const floor = walked(new Heightfield(t), t, L - cs).filter((p) => p.z >= L - N.edge.reach - cs);
  const K = N.climb;
  const edge: NorthLiftRecord['edge'] = [];
  let climbTop = 0;
  for (let c = col(K.x0); c <= col(K.x1 - 4); c++) climbTop += H[row(K.z1) * C + c] / (col(K.x1 - 4) - col(K.x0) + 1);
  for (let c = 0; c < C; c++) {
    const x = X(c);
    if (x < -60 || x > 130 || (x >= K.x0 - 1e-6 && x <= K.x1 + 1e-6)) continue;
    let top = -Infinity;
    for (const p of floor) if (Math.hypot(p.x - x, p.z - (L - cs)) <= N.edge.reach) top = Math.max(top, p.y);
    if (top === -Infinity) continue;
    const foot = H[(rL - 1) * C + c];
    const river = level.rivers.some((rv) => rv.points.some((p, k) => k > 0 && (p.y - L) * (rv.points[k - 1].y - L) <= 0 && Math.abs(p.x - x) <= rv.widths[k] / 2 + 1));
    if (river) {
      const rv = level.rivers.find((q) => q.points.some((p, k) => k > 0 && (p.y - L) * (q.points[k - 1].y - L) <= 0 && Math.abs(p.x - x) <= q.widths[k] / 2 + 1))!;
      const k = rv.points.findIndex((p, j) => j > 0 && (p.y - L) * (rv.points[j - 1].y - L) <= 0);
      const i = rL * C + c;
      H[i] = Math.max(H[i], Math.min(rv.surfaceY[k], rv.surfaceY[k - 1]) + D - N.sill);
    } else
      for (let r = rL; r < rL + Math.ceil(N.edge.back / cs); r++) {
        const w = 1 - smoothstep(0, N.edge.back, Z(r) - L);
        const i = r * C + c;
        const by = x >= K.flank.x0 && x > K.x0 - K.flank.within && x < K.x1 + K.flank.within ? climbTop + K.flank.over : -Infinity;
        H[i] += w * Math.max(0, Math.max(top + N.edge.over, by) - H[i]);
      }
    edge.push({ x, foot, y: H[rL * C + c], top });
  }
  // (3a) THE LOOKOUT's SHELF, the edge there included
  {
    const S = N.shelf;
    for (let z = L; z <= 687; z += cs)
      for (let x = S.x; x <= S.x1; x += cs) {
        const i = row(z) * C + col(x);
        const end = S.end(x);
        const w = Math.min(1, (x - S.x) / (S.x0 - S.x)) * (z <= S.flat ? 1 : end > S.flat ? Math.max(0, (end - z) / (end - S.flat)) : 0);
        H[i] += w * Math.max(0, S.y - H[i]);
      }
    const B = N.bank;
    B.over.forEach((line, j) => line.forEach((over, i) => (H[row(B.z0 + j * cs) * C + col(B.x0 + i * cs)] += over)));
    for (const e of edge) e.y = H[rL * C + col(e.x)];
  }
  // (3b) THE CUTTING's WEST WALL (the rock line runs beside it): full height from the line to wall.z1, down to the raised ground by
  // wall.z2; a rib that falls away to the west
  {
    const V = K.wall;
    const high = climbTop + K.flank.over;
    for (let r = rL; r <= row(V.z2); r++)
      for (let c = col(V.x0); X(c) < K.x0 - 1e-6; c++) {
        const w = (1 - smoothstep(V.z1, V.z2, Z(r))) * smoothstep(V.x0, K.x0 - cs - 2, X(c));
        const i = r * C + c;
        H[i] = Math.max(H[i], H[i] + w * (high - H[i]));
      }
  }
  // (4) THE CLIMB: one even slope from the floor to the raised ground, cut into the edge and built up before it
  {
    const at = (z: number) => {
      let s = 0;
      let n = 0;
      for (let c = col(K.x0); c <= col(K.x1 - 4); c++) (s += H[row(z) * C + c]), n++;
      return s / n;
    };
    const y0 = at(K.z0);
    const y1 = at(K.z1);
    for (let r = row(K.z0); r <= row(K.z1); r++) {
      const h = y0 + ((y1 - y0) * (Z(r) - K.z0)) / (K.z1 - K.z0);
      for (let c = col(K.x0); c <= col(K.x1); c++) H[r * C + c] = h;
    }
  }
  const edited: number[] = [];
  for (let i = 0; i < H.length; i++) {
    const z = Z(Math.floor(i / C));
    if (Math.abs(H[i] - base[i] - (z >= L - 1e-6 ? D : 0)) > 1e-9) edited.push(i);
  }
  const hf = new Heightfield(t);
  if (t.paint) for (const i of edited) if (Math.abs(X(i % C)) < 130) t.paint[i] = hf.slopeDeg(X(i % C), Z(Math.floor(i / C))) > 35 ? 2 : 0;
  if (t.paint) for (let c = col(-60); c <= col(130); c++) for (const r of [rL - 1, rL]) if (X(c) < K.x0 || X(c) > K.x1) t.paint[r * C + c] = 2;

  // (5) THE DISTANT HILLS: the side fields by the same rule, their seam on the grid's edge; the north field whole
  if (level.farTerrain?.length) {
    const [north, ...sides] = level.farTerrain;
    level.farTerrain = [
      { ...north, heights: Array.from(north.heights, (h) => h + D) },
      ...sides.map((f) => {
        const heights = Array.from(f.heights, (h, i) => {
          const z = f.originZ + Math.floor(i / f.cols) * f.cellSize;
          return h + (z >= L - 1e-6 ? D : z < N.rim.z0 ? 0 : D * smoothstep(N.rim.z0, L, z));
        });
        const west = f.originX < t.originX;
        const sc = west ? f.cols - 1 : 0;
        for (let r = 0; r < f.rows; r++) {
          const z = f.originZ + r * f.cellSize;
          if (z >= N.rim.z0 && z <= Z(t.rows - 1) + 1e-6) heights[r * f.cols + sc] = hf.height(west ? t.originX : X(C - 1), z);
        }
        return { ...f, heights };
      }),
    ];
    const info = RELIEF_OF.get(level);
    if (info) info.farTerrain = level.farTerrain;
  }

  // (6) THE WATER: a reach across the line is two, and falls between them (the form of the fall at z 538)
  const rivers: River[] = [];
  const falls: Fall[] = [];
  for (const rv of level.rivers) {
    const P = rv.points.map((p, k) => ({ x: p.x, z: p.y, w: rv.widths[k], s: rv.surfaceY[k] }));
    const make = (q: typeof P): River => ({ ...rv, points: q.map((p) => ({ x: p.x, y: p.z })), widths: q.map((p) => p.w), surfaceY: q.map((p) => p.s) });
    const n = P.filter((p) => p.z > L).length;
    if (n === 0) rivers.push(rv);
    else if (n === P.length) rivers.push(make(P.map((p) => ({ ...p, s: p.s + D }))));
    else {
      const k = P.findIndex((p, i) => i > 0 && (p.z - L) * (P[i - 1].z - L) <= 0);
      const lerp = (z: number) => {
        for (let i = 1; i < P.length; i++) {
          const [a, b] = [P[i - 1], P[i]];
          if ((a.z - z) * (b.z - z) > 0) continue;
          const f = a.z === b.z ? 0 : (z - a.z) / (b.z - a.z);
          return { x: a.x + (b.x - a.x) * f, z, w: a.w + (b.w - a.w) * f, s: a.s + (b.s - a.s) * f };
        }
        return P[k];
      };
      const lip = lerp(L);
      const hw = lip.w / 2;
      const footZ = L - 1.53;
      const upEnd = lerp(L + hw);
      const lowStart = lerp(footZ - hw + 0.1);
      const southward = P[0].z > P[P.length - 1].z;
      const up = P.filter((p) => p.z > upEnd.z + 0.5).map((p) => ({ ...p, s: p.s + D }));
      const low = P.filter((p) => p.z < lowStart.z - 0.5);
      const u = { ...upEnd, s: upEnd.s + D };
      rivers.push(make(southward ? [...up, u] : [u, ...up]), make(southward ? [lowStart, ...low] : [...low, lowStart]));
      falls.push({ ...(rv.leg !== undefined ? { leg: rv.leg } : {}), lip: { x: lip.x, y: u.s, z: L }, foot: { x: lip.x, y: lowStart.s, z: footZ }, dir: { x: 0, z: -1 }, halfWidth: hw, drop: u.s - lowStart.s } as Fall);
    }
  }
  level.rivers = rivers;

  // (7) EVERYTHING ELSE by its own place: a point north of the line rises; a box whole, by its middle; an enemy as one body, by
  // its post. A zone that spans the line keeps its foot and grows (the kill volume under the world stays under it)
  const seen = new Set<object>();
  const spanning: string[] = [];
  const isEnemy = (o: unknown): o is { pos: V3 } => !!o && isV3((o as { pos?: unknown }).pos) && ['groupId', 'class', 'ambush', 'watch', 'patrol'].some((k) => k in (o as object));
  const up = (o: unknown, by: ((z: number) => number), key = '', name = ''): void => {
    if (!o || typeof o !== 'object' || seen.has(o) || isDir(key)) return;
    seen.add(o);
    if (Array.isArray(o)) return o.forEach((e) => up(e, by, key, name));
    if (isEnemy(o)) {
      const d = by(o.pos.z);
      by = () => d;
    }
    if (isBox(o)) {
      if (!seen.has(o.min) && !seen.has(o.max)) {
        const [a, b] = [by(o.min.z + 1e-6), by(o.max.z - 1e-6)];
        if (a === b) (o.min.y += a), (o.max.y += a);
        else {
          spanning.push(`${name} z ${o.min.z.toFixed(1)}…${o.max.z.toFixed(1)}`);
          if (name.startsWith('zones') || o.max.z - o.min.z > 40) o.max.y += o.max.y > 0 ? D : 0;
          else {
            const d = by((o.min.z + o.max.z) / 2);
            o.min.y += d;
            o.max.y += d;
          }
        }
      }
      seen.add(o.min);
      seen.add(o.max);
    } else if (isV3(o)) o.y += by(o.z);
    for (const [k, v] of Object.entries(o)) if (v && typeof v === 'object') up(v, by, k, name || k);
  };
  const by = (z: number) => (z > L - 1e-6 ? D : 0);
  const SKIP = new Set(['terrain', 'farTerrain', 'backdrop', 'rivers', 'bounds']);
  for (const [k, v] of Object.entries(level)) if (!SKIP.has(k)) up(v, by, k, k);
  for (const leg of parts?.legs ?? []) up(leg, by, 'legs', 'leg');
  level.falls = [...(level.falls ?? []), ...falls];
  level.bounds.max.y += D;

  // (8) WHAT STOOD ON GROUND THIS STEP SHAPED (the face, the edge, the climb): trunks, rocks and decor go; nothing on the face
  const shaped = new Set(edited.filter((i) => X(i % C) > N.westEnd.rib.x1 - 2 && X(i % C) < N.eastFoot.x1 + 2));
  const on = (x: number, z: number) => {
    const c = Math.floor((x - t.originX) / cs);
    const r = Math.floor((z - t.originZ) / cs);
    return (z > L - 3 && z < L + 1 && x > -62 && x < 132) || [0, 1, C, C + 1].some((o) => shaped.has(r * C + c + o));
  };
  if (rec) rec.lift = { z: NORTH_LIFT.z, dy: NORTH_LIFT.dy }; // (read by the journey's validator and tests)
  const replaced = rec ? (rec.replaced ??= []) : [];
  const natural = (s: Level['solids'][number]) => s.tag === 'trunk' || (s.material === 'rock' && (s.tag === undefined || s.tag === 'rock'));
  level.solids = level.solids.filter((s) => {
    if (!natural(s) || !on((s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2)) return true;
    replaced.push({ kind: 'solid', id: s.id, by: 'the higher ground', removed: true });
    return false;
  });
  level.decor = level.decor.filter((d) => {
    if (!on(d.pos.x, d.pos.z)) return true;
    replaced.push({ kind: 'decor', id: d.id, by: 'the higher ground', removed: true });
    return false;
  });
  NORTH_LIFT_OF.set(level, { dy: D, edge, edited, spanning });
}
