// THE LEDGE OUTSIDE THE HOLLOW RONIN's FORT, CLOSED (the lead, 2026-12-22; journey only). East of his court, between its wall of
// rock and the river, a shelf stood at 65.5 – 66 m, 10 m wide, from the open hillside at z 470 to the waterfall. The movement
// audit's real player hopped onto it from the gatehouse's top, walked it north, and jumped over the shut seal's corner to
// (74, 61.5, 549), without Phase, on seeds 1 and 100.
//
//  (1) THE RIDGE: the shelf becomes a ridge of rock, its crest wandering between x 68 and 72 and between 72 and 78 m (one straight
//      level line read as a dam from inside his court);
//  (2) THE ROCK WEST OF THE FALL (x 54 – 72, z 538 – 546) stood 68 – 75 m high on most seeds, a place to stand, and was missing or
//      broken on 2, 3, 8, 9, 10 and 100, where the low ground beside the seal ran on under it: a second ridge, across the end of the
//      first and joined to it, crest 80 – 83 m at z 540. Raised only.
//  (3) THE HILL IN FRONT OF THAT ROCK's WEST END, on seeds 6, 7 and 12: a natural one, 73 – 76 m, leaned against it, and where the two met the
//      ground came down to 50° and less: a place to stand. It is cut back from the rock to the river's foot, as every other seed has it there.
// STEEP: 54° and more on every side, 60° on the last step to a crest: he stands on 50.7 at the most, and beside a crest the motor's
// lip rule looks half a pace uphill too. A crest is level ground on its very line, so slide-off STONES (`Solid.slideTop`) lie along it.
//
// NOTHING ELSE CHANGES, no id either: the stones take ids nobody uses (cleared rocks' and trees'), and stand in the list before
// the legs' late pieces, which are last (`LegStructures.late`). The fort, its court, the seal and the waterfall are not touched.
// Placed in `buildJourney` right before those (and so before the stretch).
import { RONIN_ROOF } from './ascent/roninRoof';
import type { Level } from '../core/contract';
import { Heightfield } from '../core/terrain';
import { RELIEF_OF } from './ascent/build';
import { clearEditedCells } from './relief';
import { raiseWatchWestCrags } from './watchCrags';

type Knots = readonly (readonly [number, number])[];
export const RONIN_LEDGE = {
  on: true,
  z0: 470,
  z1: 536,
  x0: 66,
  x1: 76,
  /** the shelf's rim over the court: the ridge's first column, as it was */
  rim: 65.5,
  /** from this row on the river has the columns past `x` already */
  narrow: { z: 530, x: 72 },
  /** the crest's column by row */
  crestX: (z: number): number => (z >= 482 && z <= 494 ? 72 : z >= 506 && z <= 514 ? 68 : 70),
  /** how much higher the crest stands along it: [z, m], linear between */
  crest: [[470, 0.5], [476, 4.5], [482, 1.5], [490, 3.6], [496, 0.4], [502, 2.2], [510, 6], [516, 3.4], [520, 4.8], [528, 0.6], [536, 2.6]] as Knots,
  /** the least steps down from a crest, a 2 m cell each: the first, and the others */
  steps: [3.5, 2.75] as const,
  /** the rock west of the fall: crest row, its lowest height, and how much higher along it by x */
  rock: { x0: 54, x1: 72, z0: 538, z: 540, z1: 546, y: 79.6, crest: [[54, 0], [58, 2.4], [62, 0.6], [66, 3], [70, 1.4], [72, 0.4]] as Knots },
  /** single stones in the hollows the search found */
  hollows: [[69, 495.5]] as Knots,
  /** (3): no ground in here stands higher than `y` (seed 1's own is 52 – 53.4: not touched) */
  foot: { x0: 54, x1: 60, z0: 530, z1: 536, y: 54 },
  stone: { half: 0.725, over: 0.4, tag: 'ledge-cap' },
};
export type RoninLedgeRecord = { edited: number[]; removed: { solids: number[]; decor: number[] }; standing: string[]; caps: number[] };
export const RONIN_LEDGE_OF = new WeakMap<Level, RoninLedgeRecord>();

const along = (K: Knots, q: number): number => {
  const v = Math.max(K[0][0], Math.min(K[K.length - 1][0], q));
  for (let k = 1; k < K.length; k++) if (v <= K[k][0]) return K[k - 1][1] + ((K[k][1] - K[k - 1][1]) * (v - K[k - 1][0])) / (K[k][0] - K[k - 1][0]);
  return K[K.length - 1][1];
};
/** the ridge's row at z: [x, height] from the rim to the river */
export function ledgeRow(z: number): [number, number][] {
  const R = RONIN_LEDGE;
  const [first, step] = R.steps;
  const c = R.crestX(z);
  const q = along(R.crest, z);
  const n = (c - R.x0) / 2;
  // (where the crest stands one step in from the rim, higher: that side is a cliff)
  const top = R.rim + first + step * (n - 1) + (n === 1 ? 2.4 : 0) + q;
  const out: [number, number][] = [];
  for (let k = 0; k < n; k++) out.push([R.x0 + 2 * k, R.rim + 0.35 * q + (step + 0.12 * q) * k]);
  out.push([c, top]);
  for (let x = c + 2, y = top - first - 0.3 * q; x <= R.x1; x += 2, y -= step + 0.1 * q) out.push([x, y]);
  return z >= R.narrow.z ? out.filter(([x]) => x <= R.narrow.x) : out;
}
/** the rock's column at x: [z, height] over its rows */
export function rockColumn(x: number): [number, number][] {
  const { steps: [first, step], rock: K } = RONIN_LEDGE;
  const q = along(K.crest, x);
  const y = K.y + q - first - 0.2 * q;
  return [[K.z - 2, y], [K.z, K.y + q], [K.z + 2, y], [K.z + 4, y - step - 0.05 - 0.2 * q], [K.z + 6, y - 2 * step - 0.1 - 0.4 * q]];
}

export function closeRoninLedge(level: Level): void {
  const R = RONIN_LEDGE;
  if (!R.on || RONIN_LEDGE_OF.has(level)) return;
  const t = level.terrain;
  const cs = t.cellSize;
  const H = t.heights;
  const at = (x: number, z: number) => Math.round((z - t.originZ) / cs) * t.cols + Math.round((x - t.originX) / cs);
  const edited = new Set<number>();
  const set = (x: number, z: number, y: number) => {
    const i = at(x, z);
    if (Math.abs(H[i] - y) > 1e-6) (H[i] = y), edited.add(i);
  };
  for (let x = R.foot.x0; x <= R.foot.x1; x += cs) for (let z = R.foot.z0; z <= R.foot.z1; z += cs) if (H[at(x, z)] > R.foot.y) set(x, z, R.foot.y);
  for (let z = R.z0; z <= R.z1; z += cs) for (const [x, y] of ledgeRow(z)) set(x, z, y);
  for (let x = R.rock.x0; x <= R.rock.x1; x += cs) for (const [z, y] of rockColumn(x)) if (H[at(x, z)] < y) set(x, z, y);
  const hf = new Heightfield(t);
  if (t.paint) for (const i of edited) if (hf.slopeDeg(t.originX + (i % t.cols) * cs, t.originZ + Math.floor(i / t.cols) * cs) > 35) t.paint[i] = 2;

  // what stood on the changed ground: trees, rocks and decor go; anything built is reported, never moved
  const on = (x: number, z: number) => {
    const k = Math.floor((z - t.originZ) / cs) * t.cols + Math.floor((x - t.originX) / cs);
    return [0, 1, t.cols, t.cols + 1].some((o) => edited.has(k + o));
  };
  const used = new Set(level.solids.map((s) => s.id));
  const removed = { solids: [] as number[], decor: [] as number[] };
  const standing: string[] = [];
  level.solids = level.solids.filter((s) => {
    const { min, max } = s.box;
    const nx = Math.max(1, Math.ceil(max.x - min.x));
    const nz = Math.max(1, Math.ceil(max.z - min.z));
    let hit = false;
    for (let i = 0; !hit && i <= nx; i++) for (let j = 0; !hit && j <= nz; j++) hit = on(min.x + ((max.x - min.x) * i) / nx, min.z + ((max.z - min.z) * j) / nz);
    if (!hit) return true;
    if (s.tag === 'trunk' || (s.material === 'rock' && (s.tag === undefined || s.tag === 'rock'))) return removed.solids.push(s.id), false;
    standing.push(`${s.tag ?? s.material} #${s.id}`);
    return true;
  });
  level.decor = level.decor.filter((d) => !on(d.pos.x, d.pos.z) || (removed.decor.push(d.id), false));
  for (const e of level.spawns.enemies) if (on(e.pos.x, e.pos.z)) standing.push(`enemy at (${e.pos.x.toFixed(0)}, ${e.pos.z.toFixed(0)})`);

  // THE STONES, over the ground under them, their feet buried; where two meet their tops differ (no two faces in one plane)
  const caps: number[] = [];
  // (the gatehouse roof's two stones, `ascent/roninRoof.ts`, take the first two unused ids before this step: where they are not built, those two stay
  // free, so that no stone here is numbered by the other step's switch)
  let kept = level.solids.some((s) => s.tag === RONIN_ROOF.tag) ? 0 : 2;
  let free = 0;
  const most = Math.max(...used);
  // (AND WHEN THEY RUN OUT: numbers far below 0, unused too and under the highest, so nothing is renumbered. No level the game builds needs one
  // (17 and more are left on seeds 1 to 12); with the late ground edits off, as `lateEdits.test` builds it, seed 3 clears too few rocks and trees)
  let under = -1000;
  const w = R.stone.half;
  const stone = (x0: number, z0: number, x1: number, z1: number) => {
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i <= 8; i++)
      for (let j = 0; j <= 8; j++) {
        const y = hf.height(x0 + ((x1 - x0) * i) / 8, z0 + ((z1 - z0) * j) / 8);
        lo = Math.min(lo, y);
        hi = Math.max(hi, y);
      }
    do free++;
    while (used.has(free) || kept-- > 0);
    let id = free;
    if (free >= most) {
      while (used.has(under)) under--;
      id = under--;
    }
    level.solids.push({ leg: 3, id, box: { min: { x: x0, y: lo - 1.5, z: z0 }, max: { x: x1, y: hi + R.stone.over + 0.03 * (caps.length % 3), z: z1 } }, material: 'rock', tag: R.stone.tag, slideTop: true });
    caps.push(id);
  };
  for (let z = R.z0; z <= R.z1; z += cs) {
    const a = R.crestX(z);
    const b = z < R.z1 ? R.crestX(z + cs) : a;
    // (one a cell along the crest, the first out over the hillside's foot; three small ones where it changes column)
    if (a === b) stone(a - w, z === R.z0 ? z - w : z, a + w, z + cs);
    else for (const f of [0.2, 0.5, 0.8]) stone(a + (b - a) * f - w, z + cs * f - w, a + (b - a) * f + w, z + cs * f + w);
  }
  const K = R.rock;
  const c = R.crestX(R.z1);
  stone(c - w, K.z0, c + w, K.z);
  for (let x = K.x0; x < K.x1; x += cs) stone(x === K.x0 ? x - w : x, K.z - w, x + cs === K.x1 ? K.x1 + w : x + cs, K.z + w);
  for (const [x, z] of R.hollows) stone(x - w, z - w, x + w, z + w);

  // (its faces are declared after the build, on this level's own record: the generator reads the same list while it shapes the ground)
  const info = RELIEF_OF.get(level);
  if (info) (info.declared ??= []).push({ kind: 'cliff', name: "the ridge outside the Hollow Ronin's fort, and the rock west of the fall", rect: { x0: R.rock.x0 - 2, z0: R.z0 - 2, x1: R.x1 + 2, z1: K.z1 + 2 } });
  RONIN_LEDGE_OF.set(level, { edited: [...edited], removed, standing, caps });
  raiseWatchWestCrags(level, clearEditedCells);
}
