// THE GROUND ROUND THE SUMMER VILLAGE's RING (the captain, 2026-12-22): the ring's wall stands at 32.7, and from ground over 24.5
// within 40 m of it he leaps it (8.2 m up; the distance is the lead's of 2026-12-22, from the real player's longest jumps: it was 35). Two places have such
// ground, both the gentle foot of a hill, 24.5 – 29 m, under a slope of about 60°:
//   THE RIGHT BANK, from z 50 to the wall at z 147: it becomes a floor at 22 – 24 m between the river and the hill (the trail
//   winds there), dug back to x −64 … −68 where the hill
//   stands further east, with a level landing at the stone bridge's foot;
//     THE CAMP before the gate (the user, 2026-12-23: "make it a proper camp outside the gate, and make the path more smooth, carve into the valley side"):
//     there the floor is level at the bridge's foot height, back to x −72, and the hill rises from it in one face;
//   SOUTH OF THE SOUTH WALL, z 44 – 84 (the wall's own row: it stands on the finished ground), x 22 – 78: the same foot comes down to 24 m and under.
//   INSIDE, by the back wall's end (36, 157), x 40 – 78, z 122 – 150: the village's floor ran up the same kind of foot to 30.5 m, too close
//   under the end of the wall (34.8). What stands over 23.6 comes down to 25.2 and under; the hill behind it, from 31.5 m on, stays, 6 m
//   and more over it in one step. The bank the wall leans on (north of z 152) and the lane are not touched.
// The hill is its own wall: row by row the floor runs back until the natural ground behind it stands 4 m over it and goes on rising
// too steeply to stand on. The foot keeps a fifth of its own bumps. No step, no ledge, no crest.
//
// A LATE ground edit (`deferLateTerrain`): after every scatter, before anything of the journey's is built, so the ring, the bridge
// and the trees stand on the finished ground. Journey only, behind its own switch, off by default (it goes on with the town).
import type { LevelBuilder } from './builder';

export const RING_GROUND_ON = { on: false };
export const RING_GROUND = {
  /** the highest he may stand on within 40 m of the ring */
  foothold: 24.5,
  /** the floor stays this much under it: where a corner of the face meets the floor his feet stand up to 0.4 over it */
  under: 0.5,
  /** heights over `from` keep `keep` of what they rise over it */
  from: 22.6,
  keep: 0.2,
  /** the wall behind the floor: its first vertex this much over the floor, and rising this much a cell from there on */
  wall: 4,
  rise: 2.6,
  /** the right bank: rows, the river side it starts from (nearer the river south of `southOf`, where the foot reaches down to it; the
   *  bank itself, under `from`, is never touched), the hill side it is dug back to at least, and at most */
  bank: { z0: 50, z1: 146, ease: 4, x0: -48, southOf: 62, southX0: -40, dig: (z: number) => (z < 66 || z > 130 ? -60 : -66 + 2 * Math.round(Math.sin(z / 9))), limit: -84 },
  /** the bridge's foot: level, `half` m each way */
  landing: { x: -61, z: 137.5, half: 3.5, ease: 3, y: 22.5 },
  /** THE CAMP OUTSIDE THE GATE and the path past it: level at `y`, `rough` of bumps on top, from the river side of the path to the hill's new face (its foot at x0),
   *  up to the right bank's wall (z 147) and one row under it, so that no wedge of the old slope is left at the wall's foot. Only ever lower */
  camp: { x0: -72, x1: -54, z0: 118, z1: 148, ease: 8, y: 22.5, rough: 0.1 },
  /** south of the south wall */
  south: { z0: 44, z1: 84, ease: 4, x0: 14, limit: 92 },
  /** beside the village road (it comes in at (13, 78)) what is low enough already stays as it is: the road lies on it */
  road: { x1: 24, z0: 70, low: 24 },
  /** inside the back wall's end: the foot between `from` and `top` keeps `keep` of what it rises; what is higher is hill, and stays */
  inside: { x0: 40, x1: 78, z0: 122, z1: 150, ease: 4, from: 23.6, top: 31.5, foothold: 26 },
};
export type RockBox = { x0: number; z0: number; x1: number; z1: number };
export type RingGroundInfo = { cells: number; open: string[]; rock: RockBox[]; points: number[]; cleared?: unknown };
/** the last build's record (`open`: rows with no hill steep enough behind the floor inside its limit) */
export const RING_GROUND_LAST: RingGroundInfo = { cells: 0, open: [], rock: [], points: [] };
/** The least step the renderer sets stones on (`escarpments`: 70 degrees over a cell of 2 m). */
const SCARP = 5.5;
const NEAR = [-1, 0, 1];
/** the blade rule of `relief.ts` (`deblade`): over 60° down on two opposite sides */
export function isBlade(h: ArrayLike<number>, t: { cols: number; cellSize: number }, i: number): boolean {
  const lim = Math.tan(Math.PI / 3) * t.cellSize;
  const C = t.cols;
  return [[1, 1], [C, 1], [C + 1, Math.SQRT2], [C - 1, Math.SQRT2]].some(([d, k]) => h[i] - h[i - d] > lim * k && h[i] - h[i + d] > lim * k);
}
type ClearEdited = (b: LevelBuilder, changed: Uint8Array, before?: ArrayLike<number>) => unknown;

export function shapeRingGround(H: LevelBuilder['terrain']['heights'], t: { originX: number; originZ: number; cellSize: number; cols: number; rows: number }): { changed: Uint8Array; open: string[] } {
  const G = RING_GROUND;
  const cs = t.cellSize;
  const at = (x: number, z: number) => Math.round((z - t.originZ) / cs) * t.cols + Math.round((x - t.originX) / cs);
  const was = Float64Array.from(H);
  const changed = new Uint8Array(t.cols * t.rows);
  const open: string[] = [];
  const low = (y: number) => (y > G.from ? G.from + (y - G.from) * G.keep : y);
  const strip = (z0: number, z1: number, ease: number, from: (z: number) => number, dir: 1 | -1, dig: (z: number) => number, limit: number, name: string) => {
    for (let z = z0 - ease + cs; z <= z1; z += cs) {
      const w = Math.min(1, (z - (z0 - ease)) / ease);
      const h = (x: number) => was[at(x, z)];
      const x0 = from(z);
      // the floor's last vertex on this row
      let f = x0;
      const stands = (x: number) => h(x + dir * cs) - low(h(x)) >= G.wall && h(x + 2 * dir * cs) - h(x + dir * cs) >= G.rise && h(x + 3 * dir * cs) - h(x + 2 * dir * cs) >= G.rise;
      while ((f - dig(z)) * dir < 0 || !stands(f)) {
        f += dir * cs;
        if ((f - limit) * dir > 0) break;
      }
      if ((f - limit) * dir > 0) {
        open.push(`${name} z ${z}`);
        continue;
      }
      for (let x = x0; (f - x) * dir >= 0; x += dir * cs) {
        if (name === 'south' && z >= G.road.z0 && x <= G.road.x1 && h(x) <= G.road.low) continue;
        // (what was hill, dug: the floor goes on as it came)
        const y = Math.min(low(h(x)), G.from + (G.foothold - G.under - G.from));
        const to = h(x) + (y - h(x)) * w;
        const i = at(x, z);
        if (Math.abs(to - H[i]) > 0.02) (H[i] = to), (changed[i] = 1);
      }
    }
  };
  const B = G.bank;
  strip(B.z0, B.z1, B.ease, (z) => (z < B.southOf ? B.southX0 : B.x0), -1, B.dig, B.limit, 'right bank');
  const S = G.south;
  strip(S.z0, S.z1, S.ease, () => S.x0, 1, () => S.x0, S.limit, 'south');
  // NO BLADE: a corner of the hill that the floor passes on two opposite sides stands as a thin tooth of rock: it goes down to the floor as well
  for (let round = 0; round < 4; round++) {
    const teeth: number[] = [];
    for (let i = 0; i < changed.length; i++) if (!changed[i] && NEAR.some((a) => NEAR.some((b) => changed[i + a + b * t.cols])) && isBlade(H, t, i) && !isBlade(was, t, i)) teeth.push(i);
    if (!teeth.length) break;
    for (const i of teeth) (H[i] = Math.min(low(was[i]), G.foothold - G.under)), (changed[i] = 1);
  }
  const N = G.inside;
  for (let z = N.z0 - N.ease + cs; z <= N.z1; z += cs)
    for (let x = N.x0; x <= N.x1; x += cs) {
      const i = at(x, z);
      const y = was[i];
      if (y <= N.from || y > N.top) continue;
      const to = y - (y - N.from) * (1 - G.keep) * Math.min(1, (z - (N.z0 - N.ease)) / N.ease);
      if (y - to > 0.02) (H[i] = to), (changed[i] = 1);
    }
  const L = G.landing;
  const r = L.half + L.ease;
  for (let z = Math.ceil((L.z - r) / cs) * cs; z <= L.z + r; z += cs)
    for (let x = Math.ceil((L.x - r) / cs) * cs; x <= L.x + r; x += cs) {
      const d = Math.max(Math.abs(x - L.x), Math.abs(z - L.z)) - L.half;
      const w = d <= 0 ? 1 : Math.max(0, 1 - d / L.ease);
      const i = at(x, z);
      if (w > 0 && Math.abs(H[i] - L.y) > 0.02) (H[i] += (L.y - H[i]) * w), (changed[i] = 1);
    }
  const C = G.camp;
  for (let z = C.z0 - C.ease + cs; z <= C.z1; z += cs) {
    const w = Math.min(1, (z - (C.z0 - C.ease)) / C.ease);
    // (one cell further back where the bank's floor runs there already, or where the first step up would be too low for the renderer's stones: `SCARP`)
    let x0 = C.x0;
    while (x0 - cs >= B.limit && H[at(x0 - cs, z)] < C.y + SCARP + 0.2) x0 -= cs;
    for (let x = x0; x <= C.x1; x += cs) {
      const i = at(x, z);
      const y = C.y + C.rough * (0.5 + 0.5 * Math.sin(x * 0.9 + z * 0.4) * Math.sin(z * 0.7 - x * 0.3));
      if (H[i] - y > 0.02) (H[i] += (y - H[i]) * w), (changed[i] = 1);
    }
  }
  return { changed, open };
}

/** ITS FACES, for the validators (declared rock: `ReliefInfo.declared`): narrow boxes along where this ground meets the hill it was cut into, and
 *  nowhere else, so that a fault on the floor or the hill still shows. Eight metres of rows a box; a gap of more than 8 m starts another */
function faces(t: LevelBuilder['terrain'], changed: Uint8Array): RockBox[] {
  const bands = new Map<number, [number, number][]>();
  for (let i = 0; i < changed.length; i++) {
    if (!changed[i]) continue;
    const c = i % t.cols;
    const [x, z] = [t.originX + c * t.cellSize, t.originZ + Math.floor(i / t.cols) * t.cellSize];
    // (54° and more to a neighbour, the diagonals too)
    const steep = [-1, 0, 1].some((a) => [-t.cols, 0, t.cols].some((b) => Math.abs(t.heights[i + a + b] - t.heights[i]) > 1.4 * t.cellSize * Math.hypot(a, Math.sign(b))));
    if (steep) (bands.get(Math.floor(z / 8)) ?? bands.set(Math.floor(z / 8), []).get(Math.floor(z / 8))!).push([x, z]);
  }
  const out: RockBox[] = [];
  const m = 6;
  for (const V of bands.values()) {
    V.sort((a, b) => a[0] - b[0]);
    let from = 0;
    for (let k = 1; k <= V.length; k++) {
      if (k < V.length && V[k][0] - V[k - 1][0] <= 8) continue;
      const g = V.slice(from, k);
      out.push({ x0: g[0][0] - m, z0: Math.min(...g.map((q) => q[1])) - m, x1: g[g.length - 1][0] + m, z1: Math.max(...g.map((q) => q[1])) + m });
      from = k;
    }
  }
  return out;
}

/** THE RIGHT BANK'S NEW FACE FOR THE RENDERER, the camp's with it: `terrain.arenaEdges` is the only place it sets the mossy stones. Every step between a vertex
 *  this edit moved there and a neighbour, lip first, that `listed` does not have yet. Drawing only. For the level built last. */
export function ringGroundEdges(t: { cols: number; heights: ArrayLike<number> }, listed: readonly number[]): number[] {
  const have = new Set<string>(), out: number[] = [];
  for (let k = 0; k < listed.length; k += 2) have.add(`${listed[k]} ${listed[k + 1]}`);
  for (const i of RING_GROUND_LAST.points)
    for (const j of [i - 1, i + 1, i - t.cols, i + t.cols]) {
      const [lip, foot] = t.heights[i] > t.heights[j] ? [i, j] : [j, i];
      if (t.heights[lip] - t.heights[foot] < SCARP || have.has(`${lip} ${foot}`)) continue;
      have.add(`${lip} ${foot}`);
      out.push(lip, foot);
    }
  return out;
}

export function applyRingGround(b: LevelBuilder, journey: boolean, clear: ClearEdited): number {
  RING_GROUND_LAST.points = [];
  if (!RING_GROUND_ON.on || !journey) return 0;
  const before = Float64Array.from(b.terrain.heights);
  const { changed, open } = shapeRingGround(b.terrain.heights, b.terrain);
  RING_GROUND_LAST.cells = changed.reduce((n, v) => n + v, 0);
  RING_GROUND_LAST.open = open;
  RING_GROUND_LAST.rock = faces(b.terrain, changed);
  const { originX, originZ, cellSize, cols } = b.terrain;
  changed.forEach((v, i) => {
    const [x, z] = [originX + (i % cols) * cellSize, originZ + Math.floor(i / cols) * cellSize];
    if (v && x <= RING_GROUND.camp.x1 && z >= RING_GROUND.bank.z0 && z <= RING_GROUND.camp.z1) RING_GROUND_LAST.points.push(i);
  });
  RING_GROUND_LAST.cleared = clear(b, changed, before);
  return RING_GROUND_LAST.cells;
}
