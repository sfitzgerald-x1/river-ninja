// THE SAKURA MAZE's GROUND (leg 1, the stretch before the Bandit King; the user: "cut into the valley side some", so that nobody
// shortcuts along the river). The maze coder's plan (approved): the trail leaves the river, runs out into a pocket cut from the
// valley's east side, round the top of a loop and back to the toll bridge. This file is the ground only:
//
//  - THE POCKET: the hillside cut to a level floor inside `cut`; its new face stands sheer (one grid cell), and where the hill
//    behind the edge is low a broken LIP comes up to the crests' height;
//  - THE RIDGES: broken rock standing sheer from the valley floor along the plan's five lines (4 … 8 m wide), closing every way
//    but the trail, up to both stone gates (the gates are the maze coder's); the faces step out in buttresses here and there;
//  - THE OLD GULLY under the trail filled to the floor.
//
// TWO LOCKS. HEIGHT, from the maze (the Mechanics Lead): every crest stands ≥ 9.5 m over the highest place a player can stand within
// 40 m of the ridge's foot, on every seed. And NOBODY STANDS ON A RIDGE, from any side: with the toll gate open he is inside the
// King's fort, its battlements at 16 m, and the Arena Audit's model went over the gate's rock and along these crests past the King's
// seal (seeds 1-3). So a crest is one vertex wide and falls 60 degrees and more to both sides, down to the sheer foot; and as its very
// line is level ground, slide-off STONES lie along it (`sakuraCrestStones`: World Terrain's block from the Ronin's ridge; the maze
// coder places them, with the maze, after every other piece). The stream, the ford, the berserker's court, the King's fort and
// the ground round the blue heavy are not touched.
//
// A LATE edit (`deferLateTerrain`, after every scatter), journey only, behind `SAKURA_GROUND_ON`: off, the level is what it was.
import type { TerrainData } from '../core/contract';
import type { LevelBuilder } from './builder';
import { smoothstep, type Box3 } from '../core/math';
import { Heightfield } from '../core/terrain';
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
  /** THE KING's FORT: its battlements hold him at 16 m, so within `reach` of them a crest stands 9.5 m over that (the Lead) */
  fort: { x0: -24, x1: 18, z0: -162, z1: -118, reach: 42, crest: 24.9 },
  /** down from a crest: the first 2 m, then per metre (60 degrees and more) */
  knife: { first: 3.9, slope: 1.9 },
  /** half a ridge's width: in the middle, and how much it wanders */
  half: { mid: 2.9, vary: 0.9, notch: 1.5, least: 1.75 },
  /** what the maze coder builds in the two gaps, from the ground to the crests: the gates below, rock over them (the checks) */
  gates: { toll: { x0: 30.5, x1: 33.5, z0: -152.2, z1: -137.8 }, water: { x0: 21.8, x1: 36, z0: -171, z1: -168 } },
  /** BUTTRESSES: the faces step out by up to `out` m here and there, so that foot and skyline read as broken cliff, not a cut wall:
   *  never within `trail` m of the trail's centre line, by a gate, over the stream's side or in the berserker's court */
  buttress: { out: 3.6, every: 11, trail: 7, gate: 3, westOf: 29, court: { x0: 34, x1: 54, z0: -154, z1: -135 } },
  /** what else they keep clear of (the maze coder's list; x, z, metres to the rock's foot): camps, the heavy, shrines, the five
   *  large cherries at the way in, the rock row by the Fort shrine; and the line of sight through the way in to the blossom beyond */
  clear: {
    round: [[90.5, -143.2, 7], [57.5, -102.5, 7], [45.1, -173.7, 7], [77, -173, 4.5], [56, -130.5, 4.5], [55.5, -171.2, 2], [61.5, -170.6, 2], [57.5, -179.8, 2], [63.5, -179.6, 2], [69.5, -178.8, 2], /* the pocket's narrow neck: */ [79, -124, 10]] as (readonly [number, number, number])[],
    lines: [{ line: [[38.3, -133.8], [50.6, -135.4]] as XZ[], r: 1.5 }, { line: [[48.6, -180.4], [80, -165]] as XZ[], r: 2 }],
  },
  /** the maze coder's trail (its corner points): only what the buttresses keep clear of */
  trail: [[64.5, -197.5], [65, -192], [58, -189], [49.5, -187], [45.5, -181.5], [47.5, -175.5], [55, -175.4], [64, -176], [73.5, -172], [83, -167], [92, -163], [97, -156.5], [94.5, -150], [87.5, -150], [81, -152], [80, -145], [85, -138.5], [84.5, -131.5], [78.5, -125], [72.8, -116], [69.5, -107.5], [67.5, -99.5], [61.5, -93], [54.5, -90.8], [48.8, -94.5], [47.6, -103.5], [48.6, -113], [46.3, -120], [45.2, -126.5], [49.5, -131.3], [55.3, -134.3], [57.6, -139], [56.3, -143.5], [51.5, -146.6], [45.5, -147.6], [39, -147.2], [31, -145]] as XZ[],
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

/** Metres along a polyline to the point nearest (x, z). */
const alongLine = (x: number, z: number, L: readonly XZ[]): number => {
  let [best, at, s] = [Infinity, 0, 0];
  for (let k = 1; k < L.length; k++) {
    const [a, b] = [L[k - 1], L[k]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const u = Math.max(0, Math.min(1, ((x - a[0]) * (b[0] - a[0]) + (z - a[1]) * (b[1] - a[1])) / (len * len || 1)));
    const d = Math.hypot(x - a[0] - (b[0] - a[0]) * u, z - a[1] - (b[1] - a[1]) * u);
    if (d < best) [best, at] = [d, s + len * u];
    s += len;
  }
  return at;
};

/** How far a face steps out at (x, z): 0 … `buttress.out`, 0 where something must stay clear. `line` is the ridge's (or the cut's)
 *  own: one buttress about every `every` m along it, unevenly spaced and never two alike, the two sides out of step. */
export function buttressAt(x: number, z: number, n: number, line: readonly XZ[]): number {
  const B = SAKURA_GROUND.buttress;
  if (x < B.westOf || (x > B.court.x0 && x < B.court.x1 && z > B.court.z0 && z < B.court.z1)) return 0;
  if (byGate(x, z, B.gate)) return 0;
  if (lineD(x, z, SAKURA_GROUND.trail) < B.trail) return 0;
  // (a face's foot lies one grid step, 2 m, out from the vertex that carries it)
  const K = SAKURA_GROUND.clear;
  if (K.round.some(([a, b, m]) => Math.hypot(x - a, z - b) < m + 2) || K.lines.some((q) => lineD(x, z, q.line) < q.r + 2)) return 0;
  const s = alongLine(x, z, line);
  const [a, b] = [line[0], line[line.length - 1]];
  const side = (b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (x - a[0]) > 0 ? 0 : 0.5;
  const wave = Math.sin(2 * Math.PI * (s / B.every + side + 0.22 * valueNoise(s / 9, side, 6251 + n)));
  return B.out * (0.8 + 0.2 * valueNoise(s / 6, 3, 6261 + n)) * smoothstep(-0.15, 0.25, wave);
}

/** 0 … 1: how much a ridge's face steps back at (x, z), between its buttresses. */
const byGate = (x: number, z: number, m: number): boolean => Object.values(SAKURA_GROUND.gates).some((g) => x > g.x0 - m && x < g.x1 + m && z > g.z0 - m && z < g.z1 + m);
const notchAt = (x: number, z: number, n: number, line: readonly XZ[]): number => byGate(x, z, 7) ? 0 : smoothstep(0.1, 0.5, Math.sin(2 * Math.PI * (alongLine(x, z, line) / 9 + 0.25 * valueNoise(x / 9, z / 9, 6271 + n))));

const byFort = (x: number, z: number): boolean => {
  const F = SAKURA_GROUND.fort;
  return Math.hypot(Math.max(F.x0 - x, 0, x - F.x1), Math.max(F.z0 - z, 0, z - F.z1)) <= F.reach;
};
/** A ridge's crest as grid vertices [x, z, height], each a neighbour of the next: one vertex wide, never level for long. */
const CRESTS = new Map<number, [number, number, number][]>();
export function crestOf(n: number): [number, number, number][] {
  const had = CRESTS.get(n);
  if (had) return had;
  const { line, crest } = SAKURA_GROUND.ridges[n];
  const raw: [number, number][] = [];
  for (let k = 1; k < line.length; k++) {
    const [a, b] = [line[k - 1], line[k]];
    const m = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * 4));
    for (let i = 0; i <= m; i++) {
      let x = a[0] + ((b[0] - a[0]) * i) / m;
      const z = a[1] + ((b[1] - a[1]) * i) / m;
      if (n === 1 && x > 60 && Math.abs(z + 149) < 6) x -= 2.4 * smoothstep(6, 2, Math.abs(z + 149));
      const p: [number, number] = [Math.round(x / 2) * 2, Math.round(z / 2) * 2];
      const q = raw[raw.length - 1];
      if (!q || q[0] !== p[0] || q[1] !== p[1]) raw.push(p);
    }
  }
  // (a corner cell between two diagonal neighbours goes)
  const out: [number, number][] = [raw[0]];
  for (let i = 1; i < raw.length; i++) {
    const q = out[out.length - 1];
    const nx = raw[i + 1];
    if (nx && Math.abs(nx[0] - q[0]) <= 2 && Math.abs(nx[1] - q[1]) <= 2) continue;
    out.push(raw[i]);
  }
  const K = out.map(([x, z], i): [number, number, number] => [x, z, (byFort(x, z) ? SAKURA_GROUND.fort.crest + 0.9 * (1 + Math.sin(i / 1.9 + 2 * valueNoise(i / 5, n, 6291))) : crest + 1.8 * (1 + Math.sin(i / 1.9 + 2 * valueNoise(i / 5, n, 6291)))) + 0.7 * (1 + valueNoise(i / 1.7, n, 6293))]);
  // (by the water gate's east end the maze coder's stones top out at 24.5 and 25.8: this last one stands clear of both)
  if (n === 4) K[K.length - 1][2] += 0.7;
  CRESTS.set(n, K);
  return K;
}
/** [distance to the crest's line, its height there] */
function crestNear(x: number, z: number, K: readonly [number, number, number][]): [number, number] {
  let [best, c] = [Infinity, 0];
  for (let k = 0; k < K.length; k++) {
    const [ax, az, ah] = K[Math.max(0, k - 1)];
    const [bx, bz, bh] = K[k];
    const l2 = (bx - ax) ** 2 + (bz - az) ** 2;
    const u = l2 ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l2)) : 0;
    const d = Math.hypot(x - ax - (bx - ax) * u, z - az - (bz - az) * u);
    if (d < best - 1e-9) [best, c] = [d, ah + (bh - ah) * u];
  }
  return [best, c];
}

/** THE STONES: slide-off rock along every crest (World Terrain's block from the Ronin's ridge), as plain boxes in a fixed order. */
export function sakuraCrestStones(t: TerrainData): Box3[] {
  if (!SAKURA_GROUND_ON.on) return [];
  const hf = new Heightfield(t);
  const w = 0.725;
  const out: Box3[] = [];
  const stone = (x0: number, z0: number, x1: number, z1: number) => {
    let [lo, hi] = [Infinity, -Infinity];
    for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) {
      const y = hf.height(x0 + ((x1 - x0) * i) / 8, z0 + ((z1 - z0) * j) / 8);
      lo = Math.min(lo, y);
      hi = Math.max(hi, y);
    }
    out.push({ min: { x: x0, y: Math.min(lo, hi - 1.6) - 0.4, z: z0 }, max: { x: x1, y: hi + 0.4 + 0.03 * (out.length % 3), z: z1 } });
  };
  SAKURA_GROUND.ridges.forEach((_, n) => {
    const K = crestOf(n);
    for (let k = 0; k + 1 < K.length; k++) {
      const [x, z] = K[k];
      const [a, b] = [K[k + 1][0] - x, K[k + 1][1] - z];
      const [first, final] = [k === 0, k + 2 === K.length];
      // (one a cell along the crest, out over its ends; three small ones where it changes column)
      if (a && b) for (const f of [0.2, 0.5, 0.8]) stone(x + a * f - w, z + b * f - w, x + a * f + w, z + b * f + w);
      else if (a) stone(Math.min(x, x + a) - ((a > 0 ? first : final) ? w : 0), z - w, Math.max(x, x + a) + ((a > 0 ? final : first) ? w : 0), z + w);
      else stone(x - w, Math.min(z, z + b) - ((b > 0 ? first : final) ? w : 0), x + w, Math.max(z, z + b) + ((b > 0 ? final : first) ? w : 0));
    }
  });
  // (single stones in the hollows a fine search finds beside the crests: where two ridges meet, or one meets the hill)
  const covered = (x: number, z: number) => out.some((c) => x > c.min.x - 0.3 && x < c.max.x + 0.3 && z > c.min.z - 0.3 && z < c.max.z + 0.3);
  const cells = new Set(SAKURA_GROUND.ridges.flatMap((_, n) => crestOf(n).flatMap(([x, z]) => [-8, -6, -4, -2, 0, 2, 4, 6].flatMap((a) => [-8, -6, -4, -2, 0, 2, 4, 6].map((b) => `${x + a},${z + b}`)))));
  const floor = SAKURA_GROUND.cut.floor + 4.5;
  for (const key of [...cells].sort()) {
    const [cx, cz] = key.split(',').map(Number);
    for (let tries = 0; tries < 5; tries++) {
      let [n, sx, sz] = [0, 0, 0];
      // (every 6 cm; where the ground is far steeper than he can stand on, every 12 cm is enough to know it)
      for (let i = 0; i < 32; i++) for (let j = 0; j < 32; j++) {
        const [x, z] = [cx + i / 16, cz + j / 16];
        if ((i & 1 || j & 1) && hf.slopeDeg(cx + (i & ~1) / 16, cz + (j & ~1) / 16) > 62) continue;
        if (hf.height(x, z) < floor || !standsOn(hf, x, z) || covered(x, z)) continue;
        if (Math.min(...SAKURA_GROUND.ridges.map((q) => lineD(x, z, q.line))) > 6.5) continue;
        n++, (sx += x), (sz += z);
      }
      if (!n) break;
      stone(sx / n - w, sz / n - w, sx / n + w, sz / n + w);
    }
  }
  return out;
}
/** where the real player stands (the movement coder's rule, `motor.ts`): within the walk limit, or on a rounded lip */
export function standsOn(hf: Heightfield, x: number, z: number): boolean {
  if (hf.slopeDeg(x, z) <= 50.74) return true;
  const n = hf.normal(x, z);
  const l = Math.hypot(n.x, n.z) || 1;
  const [qx, qz] = [x - (0.35 * n.x) / l, z - (0.35 * n.z) / l];
  if (hf.slopeDeg(qx, qz) > 50) return false;
  let sup = hf.height(x, z);
  for (const [a, b] of [[0.315, 0.315], [0.315, -0.315], [-0.315, 0.315], [-0.315, -0.315]]) sup = Math.max(sup, hf.height(x + a, z + b));
  return Math.abs(hf.height(qx, qz) - sup) <= 0.1;
}

/** The ground at a vertex, from what it was. */
export function sakuraHeight(x: number, z: number, was: number): number {
  const S = SAKURA_GROUND;
  if (Math.hypot(x - S.heavy.x, z - S.heavy.z) < S.heavy.r) return was;
  const C = S.cut;
  let y = was;
  const hillD = x >= C.lip.west ? lineD(x, z, C.outline.slice(C.hill[0], C.hill[1] + 1)) : Infinity;
  const lip = () => C.lip.top + 1.5 * (1 + valueNoise(x / 4, z / 4, 6201));
  if (insideOutline(x, z, C.outline)) {
    const out = hillD < S.buttress.out ? buttressAt(x, z, 9, C.outline.slice(C.hill[0], C.hill[1] + 1)) : 0;
    y = hillD < out ? Math.max(y, lip() + 0.9 * (out - hillD)) : Math.min(y, C.floor);
  }
  else if (was > C.floor - 0.6 && hillD <= C.lip.width) y = Math.max(y, lip());
  const F = S.fill.rect;
  if (x >= F.x0 && x <= F.x1 && z >= F.z0 && z <= F.z1) y = Math.max(y, S.fill.y);
  S.ridges.forEach((r, n) => {
    const K = crestOf(n);
    const [d, c] = crestNear(x, z, K);
    const w = 'half' in r ? r.half : S.half;
    const base = w.mid + w.vary * valueNoise(x / 7, z / 7, 6211 + n);
    const dl = lineD(x, z, r.line);
    const half = ('half' in r ? base : Math.max(S.half.least, base - S.half.notch * notchAt(x, z, n, r.line))) + ('half' in r || n === 0 || dl > S.half.mid + S.half.vary + S.buttress.out ? 0 : buttressAt(x, z, n, r.line));
    if (d > 0.01 && dl > half && d > 2.01) return;
    // (one vertex wide on top, and from there down on both sides steeper than he can stand on, to the sheer foot)
    y = Math.max(y, d < 0.01 ? c : c - S.knife.first - S.knife.slope * Math.max(0, d - 2));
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
export const SAKURA_GROUND_LAST: { cells: number; cleared: ReturnType<ClearEdited> | null; /** the highest solid, kept though it stands on edited ground: its tag */ kept: string | null } = { cells: 0, cleared: null, kept: null };

export function applySakuraGround(b: LevelBuilder, journey: boolean, clear: ClearEdited): number {
  if (!SAKURA_GROUND_ON.on || !journey) return 0;
  const before = Float64Array.from(b.terrain.heights);
  const changed = shapeSakuraGround(b.terrain.heights, b.terrain);
  SAKURA_GROUND_LAST.cells = changed.reduce((n, v) => n + v, 0);
  const last = b.solids.reduce((m, q) => (q.id > m.id ? q : m), b.solids[0]);
  const cleared = clear(b, changed, before);
  // (a fallen log on edited ground bridged the old gully, which is filled: it goes too)
  const logs = new Set(b.solids.filter((q) => q.tag === 'log' && cleared.structures.includes(q.id)).map((q) => q.id));
  for (let i = b.solids.length - 1; i >= 0; i--) {
    const q = b.solids[i];
    if (!logs.has(q.id)) continue;
    cleared.solids.push({ id: q.id, tag: 'wood/log', at: [(q.box.min.x + q.box.max.x) / 2, q.box.max.y, (q.box.min.z + q.box.max.z) / 2] });
    b.solids.splice(i, 1);
  }
  cleared.structures = cleared.structures.filter((id) => !logs.has(id));
  // (NO ID MOVES: the journey's structures are numbered from the highest solid that stands (`idsAbove`), so the last one never
  // goes: it stays where it lay, a loose rock at the cliff's foot, let down to the new ground where that is lower)
  SAKURA_GROUND_LAST.kept = null;
  if (last && !b.solids.includes(last)) {
    SAKURA_GROUND_LAST.kept = last.tag ?? last.material;
    const hf = new Heightfield(b.terrain);
    let lo = Infinity;
    for (const x of [last.box.min.x, (last.box.min.x + last.box.max.x) / 2, last.box.max.x]) for (const z of [last.box.min.z, (last.box.min.z + last.box.max.z) / 2, last.box.max.z]) lo = Math.min(lo, hf.height(x, z));
    const down = Math.max(0, last.box.min.y - (lo - 0.2));
    last.box.min.y -= down;
    last.box.max.y -= down;
    b.solids.push(last);
    cleared.solids = cleared.solids.filter((q) => q.id !== last.id);
  }
  SAKURA_GROUND_LAST.cleared = cleared;
  // (the renderer's paint: raised rock is rock (2), the pocket's floor is grass (1) — it was the hillside's)
  const paint = b.terrain.paint;
  if (paint) for (let i = 0; i < changed.length; i++) if (changed[i]) paint[i] = b.terrain.heights[i] > before[i] + 2 && b.terrain.heights[i] > SAKURA_GROUND.cut.floor + 2 ? 2 : b.terrain.heights[i] < before[i] - 0.3 ? 1 : paint[i];
  return SAKURA_GROUND_LAST.cells;
}
