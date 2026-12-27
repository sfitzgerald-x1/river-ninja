// THE PALACE FORTRESS's GROUND (the user approved the palace fortress "as drawn"; the lead's request to the terrain coder,
// for the world coder's `rn/world-palace`): five pieces of ground inside the fortress, in the stretched journey's
// coordinates, cut after the stretch (a post-stretch terrain edit, as the forest's ground) and before the legs' post-stretch
// jobs:
//   (1) THE DRILL YARD     level 68    x −40 … 62,  z 788.6 … 822   (the rim at its far west left as it is)
//   (2) THE ARROW WALK+W3  level 68    x −40 … 40,  z 823.5 … 831.5
//   (3) THE HALL           level 68    x −40 … −28, z 833 … 869
//   (4) THE DRY MOAT       floor 65    x −28 … −24, z 836 … 869  (a plain box cut: the world coder builds its steps and its
//                                                                  stepped bank as solids)
//   (5) THE NW YARD        level 72.5  x −58 … −45, z 918 … 932, and on to the rock in the north and the stairwell's wall in the east (x −34,
//                          z 920 … 935): the ground dropped 3.5 m there before the rock rose, a groove he slid into and stuck in (World
//                          Construction's trace: 23 times); the column under the wall (x −32) goes with it, level with the stairwell's floor: lower, a groove opened
//                          beside it; 10 cm lower, a lip of 1.5 cm at z 918 – 920 (`lips.test.ts`)
//   (6) THE STABLE's COVERED PASSAGE   67.5  x −39.5 … −34, z 797 … 815 (inside the drill yard: its roof's underside 71.5)
// THE GRID: a rect's vertices are the 2 m grid's vertices inside it, set to its height (not those within a metre of it:
// that took the terrace's own first row, z 870, down from 72.5 under the hall's and the moat's north ends). The blend is the
// 2 m cell beside each rect's edge: no vertex outside the rects changes. Where two rects share a vertex the
// LATER one wins (the moat's floor over the hall's edge column x −28: the hall's level ground runs to x −30, its wall over the
// moat's hall-side face). A vertex above `rim` (the yard's west rim, 92 m) is rock, not yard: left as it is.
// WHAT STOOD ON THE CHANGED CELLS: decor and natural rocks and trunks go (recorded, ids never reused); structures, spawns and
// checkpoints are reported, never moved (the palace's own pieces replace the old fortress's there).
import type { Level } from '../core/contract';
import { RELIEF_OF } from './ascent/build';
import { applyPalaceBank } from './palaceBank';
import { applyGardenValley, dressGardenValley } from './gardenValley';
import { GARDEN_BIG } from './journey/palace/gardenBig';
import { GARDEN_PLAN } from './journey/palace/gardenPlan';
import { AUTUMN_WIDER, AUTUMN_WIDER_ON } from './journey/palace/autumnWider';
import { WATER_BOX, waterCalm, waterEdge } from './journey/palace/gardenWaters';
import { innerMazeHeight, innerMazeWaits } from './journey/palace/innerMaze';
import { palaceRimVertex, shapePalaceRim } from './palaceRim';
import { applyPalaceSlope } from './palaceSlope';
import { PALACE_GROUND_ON } from './relief';
import type { StretchRecord } from './stretch';

export { PALACE_GROUND_ON };
export const PALACE_CREASE_ON = { on: true };
export const PALACE_GROUND = {
  rects: [
    { name: 'the drill yard', x0: -40, x1: 62, z0: 788.6, z1: 822, y: 68 },
    { name: 'the arrow walk and W3', x0: -40, x1: 40, z0: 823.5, z1: 831.5, y: 68 },
    { name: 'the hall', x0: -40, x1: -28, z0: 833, z1: 869, y: 68 },
    { name: 'the dry moat', x0: -28, x1: -24, z0: 836, z1: 869, y: 65 },
    { name: 'the NW yard', x0: -58, x1: -45, z0: 918, z1: 932, y: 72.5 },
    { name: "the NW yard's north strip", x0: -58, x1: -33.4, z0: 920, z1: 935, y: 72.5 },
    { name: "under the stairwell's west wall", x0: -32.6, x1: -31.4, z0: 920, z1: 935, y: 72.5 },
    // (the lead's fd3aa209: the stable's covered passage needs a 4 m ceiling under a roof whose underside is 71.5 — the
    // drill yard's strip there 0.5 m lower; its 2 m blend cells at both ends and along its sides a 14° ramp, never a step)
    { name: "the stable's covered passage", x0: -39.5, x1: -34, z0: 797, z1: 815, y: 67.5 },
  ],
  /** THE EAST WARD's CREASE (the combat coder's falls, 2026-12-22): its floor dropped 0.35 m in the last 2 m before the cliff at z 900, a V with the face
   *  that held him: the last row before it (z 898) stands as high as the one in front of it. Only raised */
  crease: { x0: 94, x1: 104, z: 898, like: 896 },
  /** a rect's vertices: within `snap` m of it (0: inside it) */
  snap: 0,
  /** above this a vertex is the rim's rock, not the yard's ground */
  rim: 80,
} as const;

/** THE TEMPLE GARDEN (169 m four-seasons garden): reads every measure from `GARDEN_BIG` (+ unchanged `GARDEN_PLAN.lake`). OFF: the palace as it is. */
export const TEMPLE_COURT_GROUND_ON = { on: true };
const GARDEN_EAST = Math.max(112, GARDEN_BIG.bounds.x1);
export const TEMPLE_COURT_GROUND = {
  /** level at `GARDEN_PLAN.floor` (68) over `x -57..112, z 833..897`, snapped to 2 m grid. With `AUTUMN_WIDER_ON` from z 823.5 on, there only up to x 28 (the tunnel and the brook lie east of it);
   *  without it the ground south of `hallCorner.z = 853` ends at `x = -28` */
  court: {
    x0: Math.floor(GARDEN_BIG.bounds.x0 / 2) * 2,
    x1: Math.ceil(GARDEN_EAST / 2) * 2,
    get z0(): number { return AUTUMN_WIDER_ON.on ? AUTUMN_WIDER.ground.z0 : Math.floor(GARDEN_BIG.bounds.z0 / 2) * 2; },
    z1: Math.ceil(GARDEN_BIG.bounds.z1 / 2) * 2,
    y: GARDEN_PLAN.floor,
  },
  hallCorner: GARDEN_BIG.hallCorner,
  /** frozen great lake, plain ground at `lake.ice` (66.9), 1.1 m under the floor, walkable banks everywhere */
  lake: GARDEN_PLAN.lake,
  /** wadeable spring-corner small lake (`GARDEN_BIG.shallow`, 0.65 m deep) */
  shallow: GARDEN_BIG.shallow,
  /** summer's stream + basin (`GARDEN_PLAN.stream`), extended north from (72, 858) to (72, 862) into the border arm */
  stream: GARDEN_PLAN.stream,
  streamLine: [...GARDEN_PLAN.stream.line, [72, 862] as readonly [number, number]],
  streamCutWide: GARDEN_PLAN.stream.wide,
  /** second river arm along the border between spring and summer (`GARDEN_PLAN.border`) */
  border: GARDEN_PLAN.border,
  /** the cut for the great stair into the terrace (78): built steps cover it, unchanged behind the inner wall */
  stair: { x0: -8, x1: 8, z0: 902, z1: 914, y: 67.4 },
  /** behind the inner wall east of x 42 (x 42..62, z 898..914): lower the leftover 89-91 m rock stump below the 79 m inner wall */
  stump: { x0: 42, x1: 62, z0: 898, z1: 914, cap: 75 },
  /** three closed enemy rooms behind the outer walls (flush gates, all level at 68, roofed by Garrison) */
  gateRooms: [
    { x0: 112, x1: 120, z0: 874, z1: 886 }, // spring (east wall)
    { x0: -66, x1: -57, z0: 866, z1: 880 }, // winter (west wall)
    { x0: 48, x1: 60, z0: 822, z1: 833 },   // summer (south wall)
  ] as const,
  /** behind the new east wall at x 112 (x 114..136, z 836..900): the valley's east mountain stands here (`gardenValley.ts`, which replaced the smooth skirt) */
  eastSlope: { x0: Math.ceil(GARDEN_EAST / 2) * 2 + 2, x1: 136, z0: 836, z1: 900 },
  /** @deprecated no longer applied (both slabs and the x = 44 rule are removed) */
  rock: { x: 44, z0: 870, z1: 898, least: 68 },
} as const;

const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
function resample(line: readonly (readonly [number, number])[], step = 2): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < line.length; i++) {
    const [ax, az] = line[i], [bx, bz] = line[i + 1], d = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(d / step));
    for (let k = 0; k < n; k++) out.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  }
  const last = line[line.length - 1];
  out.push([last[0], last[1]]);
  return out;
}

/** what the temple garden sets a vertex to; null: not its */
export function templeCourtHeight(x: number, z: number, was: number): number | null {
  const { court: Q, hallCorner: HC, lake: L, shallow: Sh, stream: Stm, border: Br, stair: S, stump: St } = TEMPLE_COURT_GROUND;
  const inside = (r: { x0: number; x1: number; z0: number; z1: number }) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
  if (inside(S)) return S.y;
  for (const r of TEMPLE_COURT_GROUND.gateRooms) if (inside(r)) return Q.y;
  // Frozen great lake: plain ground at L.ice (66.9), 1.1 m under floor, gentle walkable bank all round
  const ul = Math.hypot((x - L.x) / L.rx, (z - L.z) / L.rz);
  if (ul < 1) return ul <= 0.72 ? L.ice : L.ice + (Q.y - L.ice) * smooth(0.72, 1, ul);
  // Spring-corner small lake: open water, wadeable everywhere (0.65 m deep), softened bank to us = 1.15 so diagonal 2 m rim cells like (50, 892) don't cut a sharp corner
  const us = Math.hypot((x - Sh.x) / Sh.rx, (z - Sh.z) / Sh.rz);
  if (us < 1.15) return us <= 0.62 ? Sh.bed : us <= 1.0 ? Sh.bed + (Sh.surface - Sh.bed) * smooth(0.62, 1.0, us) : Sh.surface + (Q.y - Sh.surface) * smooth(1.0, 1.15, us);
  // Unified running-water bed cut by `gardenWaters.ts` (`waterEdge` & `waterCalm`): full bed to d <= -0.35, waterline 67.85 at d = -0.05, floor 68 at d >= +0.35
  if (x >= WATER_BOX.x0 - 2 && x <= WATER_BOX.x1 + 2 && z >= WATER_BOX.z0 - 2 && z <= WATER_BOX.z1 + 2) {
    const d = waterEdge(x, z);
    if (d < 0.35) {
      const bed = Stm.bed + (Br.pool.bed - Stm.bed) * waterCalm(x, z);
      if (d <= -0.35) return bed;
      if (d < -0.05) return bed + (Stm.surface - bed) * smooth(-0.35, -0.05, d);
      return Stm.surface + (Q.y - Stm.surface) * smooth(-0.05, 0.35, d);
    }
  }
  // Level garden floor over x -58..112, z 832..898, and with the wider autumn over x -58..28 from z 824 on.
  // (without it: south of hallCorner.z snapped down to 2 m grid = z 852 ends at x = -28, so z = 853 is flat at 68 under the wall)
  const wider = AUTUMN_WIDER_ON.on, A = AUTUMN_WIDER.ground;
  const minX = !wider && z < Math.floor(HC.z / 2) * 2 ? HC.x : Q.x0, maxX = z < Math.floor(GARDEN_BIG.bounds.z0 / 2) * 2 ? A.x1 : Q.x1;
  // (the row under the yard's north wall, west of the yard: left on the hill it came up to 68.5 and more at the wall's garden face, half a metre before the first level row)
  if (wider && z === A.footZ && x >= Q.x0 && x <= A.footX1) return Q.y;
  if (x >= minX && x <= maxX && z >= Q.z0 && z <= Q.z1) return Q.y;
  // Lower the leftover 89-91 m rock stump behind the inner wall (x 42..62, z 898..914) below the 79 m inner wall
  if (inside(St)) return was > St.cap ? St.cap : null;
  return null;
}

export interface PalaceGroundRecord {
  edited: number[];
  removed: { solids: number[]; decor: number };
  structuresOnEdited: string[];
  spawnsOnEdited: string[];
  checkpointsOnEdited: string[];
}
export const PALACE_GROUND_OF = new WeakMap<Level, PalaceGroundRecord>();

/** the vertices a rect sets (the grid's, within `snap` m of it) */
export function palaceRectVertex(rect: (typeof PALACE_GROUND.rects)[number], x: number, z: number): boolean {
  const s = PALACE_GROUND.snap + 1e-6;
  return x >= rect.x0 - s && x <= rect.x1 + s && z >= rect.z0 - s && z <= rect.z1 + s;
}

/** a vertex this step only raises, outside its rects: the ward's crease, the gorge's rim, the rock behind the upper ward */
export function palaceRaisedVertex(x: number, z: number): boolean {
  const c = PALACE_GROUND.crease;
  return (PALACE_CREASE_ON.on && z === c.z && x >= c.x0 && x <= c.x1) || palaceRimVertex(x, z);
}

/** THE DRY MOAT's CUT: its floor's rect and its two faces (the 2 m cells either side, x −30 … −22) — for a validator that
 *  samples the ground near it (the frozen lake's shore rule: the moat's garden-side face is the garden's edge, not the
 *  lake's shore) */
export function inPalaceMoatCut(x: number, z: number): boolean {
  if (!PALACE_GROUND_ON.on) return false;
  const M = PALACE_GROUND.rects.find((r) => r.name === 'the dry moat')!;
  return x >= M.x0 - 2 - 1e-6 && x <= M.x1 + 2 + 1e-6 && z >= M.z0 - 2 - 1e-6 && z <= M.z1 + 2 + 1e-6;
}

export function applyPalaceGround(level: Level, rec: StretchRecord): void {
  if (!PALACE_GROUND_ON.on) return;
  const P = PALACE_GROUND;
  const t = level.terrain;
  const H = t.heights;
  const cs = t.cellSize;
  const C = t.cols;
  const X = (c: number) => t.originX + c * cs;
  const Z = (r: number) => t.originZ + r * cs;
  const changed = new Uint8Array(H.length);
  for (const R of P.rects) {
    const c0 = Math.max(0, Math.ceil((R.x0 - P.snap - 1e-6 - t.originX) / cs));
    const c1 = Math.min(C - 1, Math.floor((R.x1 + P.snap + 1e-6 - t.originX) / cs));
    const r0 = Math.max(0, Math.ceil((R.z0 - P.snap - 1e-6 - t.originZ) / cs));
    const r1 = Math.min(t.rows - 1, Math.floor((R.z1 + P.snap + 1e-6 - t.originZ) / cs));
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) {
        if (!palaceRectVertex(R, X(c), Z(r))) continue;
        const i = r * C + c;
        if (H[i] > P.rim) continue;
        if (Math.abs(H[i] - R.y) > 1e-6) {
          H[i] = R.y;
          changed[i] = 1;
        }
      }
  }
  // THE INDOOR MAZE's FLOOR south of the drill yard (the old outer court), but for the entry stair's cut: `innerMaze.ts`. The few vertices under
  // the old stair to W1's door are levelled there, once that stair is gone: the drill yard is built on this ground first, and stays as it was
  for (let i = 0; i < H.length; i++) {
    const y = innerMazeHeight(X(i % C), Z(Math.floor(i / C)), H[i]);
    if (y === null || Math.abs(H[i] - y) <= 1e-6) continue;
    if (!innerMazeWaits(X(i % C), Z(Math.floor(i / C)))) H[i] = y;
    changed[i] = 1;
  }
  const at = (x: number, z: number) => Math.round((z - t.originZ) / cs) * C + Math.round((x - t.originX) / cs);
  if (TEMPLE_COURT_GROUND_ON.on) {
    for (let i = 0; i < H.length; i++) {
      const y = templeCourtHeight(X(i % C), Z(Math.floor(i / C)), H[i]);
      if (y === null || Math.abs(H[i] - y) <= 1e-6) continue;
      H[i] = y;
      changed[i] = 1;
    }
    for (const i of applyGardenValley(level)) changed[i] = 1; // (the mountains round the garden: `gardenValley.ts`)
  }
  if (PALACE_CREASE_ON.on && !TEMPLE_COURT_GROUND_ON.on)
    for (let x = P.crease.x0; x <= P.crease.x1; x += cs) {
      const y = H[at(x, P.crease.like)];
      if (y > H[at(x, P.crease.z)] + 1e-6) (H[at(x, P.crease.z)] = y), (changed[at(x, P.crease.z)] = 1);
    }
  // (the slot gorge's rim and the rock behind the upper ward: `palaceRim.ts`; when the garden is on, both gorge slabs & ridge go)
  const rock = shapePalaceRim(t, TEMPLE_COURT_GROUND_ON.on);
  for (const i of rock) changed[i] = 1;
  // (paint: the yards' ground plain, the moat's faces rock, and when the garden is on the frozen great lake's ice = 5 up to the bank's foot)
  if (t.paint) for (let i = 0; i < H.length; i++) if (changed[i]) t.paint[i] = 0;
  if (t.paint) for (const i of rock) t.paint[i] = 2;
  if (t.paint && TEMPLE_COURT_GROUND_ON.on) {
    const L = TEMPLE_COURT_GROUND.lake;
    for (let i = 0; i < H.length; i++) {
      const u = Math.hypot((X(i % C) - L.x) / L.rx, (Z(Math.floor(i / C)) - L.z) / L.rz);
      if (u <= 0.78) t.paint[i] = 5;
    }
  }
  // When the garden is on: remove the old palace river through the garden (z 833..898), keeping the brook south of the south wall
  // (ending at the water grille near z 833) and the fall's pool behind the north wall (z >= 898), then add the garden's three still waters.
  if (TEMPLE_COURT_GROUND_ON.on) {
    // South wall outer face is z = 831.5; cut each south brook using its REAL width near z = 831.5 (minus half-width minus 0.5 m) so its round cap stays strictly behind the south wall.
    const SOUTH_WALL_OUTER = 831.5, zNorth = 898;
    const clipped: typeof level.rivers = [];
    for (const rv of level.rivers) {
      const inGarden = rv.points.some((p) => p.y > SOUTH_WALL_OUTER && p.y < zNorth && p.x >= -58 && p.x <= 114);
      if (!inGarden) {
        clipped.push(rv);
        continue;
      }
      const P = rv.points.map((p, k) => ({ x: p.x, z: p.y, w: rv.widths[k], s: rv.surfaceY[k] }));
      let maxSouthW = 0;
      for (const p of P) if (p.z >= 818 && p.z <= 840) maxSouthW = Math.max(maxSouthW, p.w);
      const zSouth = SOUTH_WALL_OUTER - maxSouthW / 2 - 0.5;
      const cross = (a: (typeof P)[number], b: (typeof P)[number], z: number) => {
        const t0 = (z - a.z) / (b.z - a.z || 1);
        return { x: a.x + (b.x - a.x) * t0, z, w: a.w + (b.w - a.w) * t0, s: a.s + (b.s - a.s) * t0 };
      };
      const make = (pts: typeof P) => ({
        ...rv,
        points: pts.map((p) => ({ x: p.x, y: p.z })),
        widths: pts.map((p) => p.w),
        surfaceY: pts.map((p) => p.s),
      });
      // South brook (z <= zSouth, stopping so its end-cap stays south of the garden lawn except right at the water grille)
      const south: typeof P = [];
      for (let k = 0; k < P.length; k++) {
        if (P[k].z <= zSouth) {
          if (k > 0 && P[k - 1].z > zSouth) south.push(cross(P[k - 1], P[k], zSouth));
          south.push(P[k]);
        } else if (k > 0 && P[k - 1].z <= zSouth) {
          south.push(cross(P[k - 1], P[k], zSouth));
        }
      }
      if (south.length >= 2) clipped.push(make(south));
      // North fall pool behind the north wall (z >= zNorth, shifted north of the wall's face so its cap doesn't bleed into z <= 897)
      const north: typeof P = [];
      for (let k = 0; k < P.length; k++) {
        if (P[k].z >= zNorth) {
          if (k > 0 && P[k - 1].z < zNorth) north.push(cross(P[k - 1], P[k], zNorth));
          north.push(P[k]);
        } else if (k > 0 && P[k - 1].z >= zNorth) {
          north.push(cross(P[k - 1], P[k], zNorth));
        }
      }
      if (north.length >= 2) {
        const zMin = zNorth + Math.max(...north.map((p) => p.w)) / 2 + 0.2;
        clipped.push(make(north.map((p) => ({ ...p, z: Math.max(p.z, zMin) }))));
      } else if (north.length === 1) {
        const p = north[0], z0 = Math.max(p.z, zNorth + p.w / 2 + 0.2);
        clipped.push(make([{ ...p, z: z0 }, { ...p, z: z0 + 0.5 }]));
      }
    }
    level.rivers = clipped;

    const Sh = TEMPLE_COURT_GROUND.shallow;
    const half = Math.max(0.1, Sh.rx - Sh.rz);
    level.rivers.push({
      leg: 4,
      points: [{ x: Sh.x - half, y: Sh.z }, { x: Sh.x + half, y: Sh.z }],
      widths: [(Sh.rz + 1) * 2, (Sh.rz + 1) * 2],
      surfaceY: [Sh.surface, Sh.surface],
      flow: 0,
    });
    // Two unified running-water ribbons, generously wider (+2.0 m under dry banks) so EVERY point where `terrain.height(x, z) < 67.85` has a water zone and the bed itself is the single shared waterline for both wading and drawing.
    const Stm = TEMPLE_COURT_GROUND.stream, SLine = TEMPLE_COURT_GROUND.streamLine, Br = TEMPLE_COURT_GROUND.border, B = Stm.basin, BP = Br.pool;
    const ribbon = (line: readonly (readonly [number, number])[], surface: number, pool?: { x: number; z: number; rx: number }) => {
      const pts = resample(line, 1.5);
      return {
        leg: 4 as const,
        points: pts.map(([px, pz]) => ({ x: px, y: pz })),
        widths: pts.map(([px, pz]) => {
          // At the south stream grille endpoint (z < 834), keep the ribbon width to Stm.wide + 0.8 (radius 2.2 m, ending at z 831.3 under the south wall) so every wet bank inside the garden is covered while avoiding overlap with water 0 at (75.8, 830.5).
          if (pz < 834) return Stm.wide + 0.8;
          const p = pool && Math.hypot(px - pool.x, pz - pool.z) < 2.8 ? 2 * (pool.rx + 2.0) : 0;
          return Math.max(Stm.wide + 4.0, 2 * Math.max(0, -waterEdge(px, pz) + 2.0), p);
        }),
        surfaceY: pts.map(() => surface),
        flow: 0,
      };
    };
    level.rivers.push(ribbon(SLine, Stm.surface, B));
    level.rivers.push(ribbon([...Br.line, [BP.x - (BP.rx - BP.rz), BP.z] as readonly [number, number]], Br.surface, BP));
  }
  const onCell = (x: number, z: number) => {
    const c = Math.floor((x - t.originX) / cs);
    const r = Math.floor((z - t.originZ) / cs);
    for (const [dc, dr] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const cc = c + dc;
      const rr = r + dr;
      if (cc >= 0 && rr >= 0 && cc < C && rr < t.rows && changed[rr * C + cc]) return true;
    }
    return false;
  };
  const touches = (b: { min: { x: number; z: number }; max: { x: number; z: number } }) => {
    for (let x = b.min.x; x <= b.max.x + 1e-6; x += Math.max(0.25, Math.min(1, b.max.x - b.min.x)))
      for (let z = b.min.z; z <= b.max.z + 1e-6; z += Math.max(0.25, Math.min(1, b.max.z - b.min.z))) if (onCell(Math.min(x, b.max.x), Math.min(z, b.max.z))) return true;
    return false;
  };
  const natural = (s: Level['solids'][number]) => s.tag === 'trunk' || (s.material === 'rock' && (s.tag === undefined || s.tag === 'rock'));
  const replaced = (rec.replaced ??= []);
  const by = 'the palace ground';
  const removedSolids: number[] = [];
  const structuresOnEdited: string[] = [];
  level.solids = level.solids.filter((s) => {
    if (!touches(s.box)) return true;
    if (natural(s)) {
      removedSolids.push(s.id);
      replaced.push({ kind: 'solid', id: s.id, by, removed: true });
      return false;
    }
    structuresOnEdited.push(`#${s.id} ${s.tag ?? ''}`);
    return true;
  });
  let decor = 0;
  level.decor = level.decor.filter((d) => {
    if (!onCell(d.pos.x, d.pos.z)) return true;
    decor++;
    replaced.push({ kind: 'decor', id: d.id, by, removed: true });
    return false;
  });
  const spawnsOnEdited = level.spawns.enemies.filter((e) => onCell(e.pos.x, e.pos.z)).map((e) => e.id);
  const checkpointsOnEdited = level.checkpoints.filter((k) => onCell(k.pos.x, k.pos.z)).map((k) => k.id);
  // (its faces declared, as the forest's: a cell any of whose corners it changed, and the cells beside them)
  const rInfo = RELIEF_OF.get(level);
  if (rInfo) {
    const prev = rInfo.extraFeature;
    rInfo.extraFeature = (x, z) => {
      if (prev?.(x, z)) return true;
      const c = Math.floor((x - t.originX) / cs);
      const r = Math.floor((z - t.originZ) / cs);
      for (let dr = -1; dr <= 2; dr++)
        for (let dc = -1; dc <= 2; dc++) {
          const cc = c + dc;
          const rr = r + dr;
          if (cc >= 0 && rr >= 0 && cc < C && rr < t.rows && changed[rr * C + cc]) return true;
        }
      return false;
    };
  }
  PALACE_GROUND_OF.set(level, {
    edited: [...changed.keys()].filter((i) => changed[i]),
    removed: { solids: removedSolids, decor },
    structuresOnEdited,
    spawnsOnEdited: spawnsOnEdited.map(String),
    checkpointsOnEdited: checkpointsOnEdited.map(String),
  });
  applyPalaceSlope(level, rec, TEMPLE_COURT_GROUND_ON.on && AUTUMN_WIDER_ON.on); // (the hillside outside the west walls: `palaceSlope.ts`)
  applyPalaceBank(level, rec); // (the bank outside the east walls and the brook beside it: `palaceBank.ts`)
  if (TEMPLE_COURT_GROUND_ON.on) dressGardenValley(level); // (their paint, pines and boulders, on the finished ground)
}
