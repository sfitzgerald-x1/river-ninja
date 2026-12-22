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
// HEIGHT IS THE LOCK (the Mechanics Lead): every crest stands ≥ 9.5 m over the highest place a player can stand within 40 m of the
// ridge's foot, on every seed. A terrain crest always keeps a strip he could stand on; he must not get up to it. The faces are
// sheer because a slope leaves footholds part of the way up. The stream, the ford, the berserker's court, the King's fort and
// the ground round the blue heavy are not touched.
//
// A LATE edit (`deferLateTerrain`, after every scatter), journey only, behind `SAKURA_GROUND_ON`: off, the level is what it was.
import type { LevelBuilder } from './builder';
import { smoothstep } from '../core/math';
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
  /** half a ridge's width: in the middle, and how much it wanders */
  half: { mid: 2.9, vary: 0.9, notch: 1.5, least: 1.75 },
  /** what the maze coder builds in the two gaps, from the ground to the crests: the gates below, rock over them (the checks) */
  gates: { toll: { x0: 30.5, x1: 33.5, z0: -150, z1: -140 }, water: { x0: 24, x1: 34, z0: -171, z1: -168 } },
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
    // (the long straight stretch beside the pocket bows back by up to 2.4 m: a buttress has no room there)
    const bend = n === 1 && x > 60 && Math.abs(z + 149) < 6 ? 2.4 * smoothstep(6, 2, Math.abs(z + 149)) : 0;
    const d = lineD(x + bend, z, r.line);
    const w = 'half' in r ? r.half : S.half;
    // (between the buttresses the face steps back a little, never thinner than a grid diagonal: it breaks where none may stand)
    const base = w.mid + w.vary * valueNoise(x / 7, z / 7, 6211 + n);
    const half = ('half' in r ? base : Math.max(S.half.least, base - S.half.notch * notchAt(x, z, n, r.line))) + ('half' in r || n === 0 || d > S.half.mid + S.half.vary + S.buttress.out ? 0 : buttressAt(x, z, n, r.line));
    if (d > half) return;
    // (a broken top: always upward from the crest's height, higher along the middle, with taller stands of rock here and there)
    const stand = 4 * smoothstep(0.1, 0.65, valueNoise(x / 11, z / 11, 6231 + n));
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
  if (paint) for (let i = 0; i < changed.length; i++) if (changed[i]) paint[i] = b.terrain.heights[i] > before[i] + 2 && b.terrain.heights[i] >= SAKURA_GROUND.ridges[0].crest ? 2 : b.terrain.heights[i] < before[i] - 0.3 ? 1 : paint[i];
  return SAKURA_GROUND_LAST.cells;
}
