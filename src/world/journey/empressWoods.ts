// THE WOODS ROUND THE DRAGON EMPRESS's CASTLE (the user, at the torii before her gate: "the woods around the empress castle should be
// thick"; plan approved by him 2026-12-22). Meadow with a few single trees ran round her walls on three sides. It is now a summer
// wood with undergrowth and dense growth to push through: west of her walls and south to the cliff road, east along the river, and beyond
// the river to the cliff under the thousand gates. What stays open: the road with her first sight through the torii (`sight`); a narrow
// trail from the torii along the east bank; and at its end a round glade (`glade`), where his den comes (den.ts, later).
//
// Planting only, as behind the bandit camp (campWoods.ts): no enemy, no ground change, nothing already there moved or cleared. A tree's
// trunk is a round solid nobody can stand on or climb. Applied late, after the gates' and the camp's woods: no id on the legs moves.
// Every plant draws from numbers of its own, so one more or fewer (a ground edit under it) never shifts the others.
import type { Solid } from '../../core/contract';
import { box3, Rng } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import { empressDenOn } from '../empressDen';
import { trunkBaseRadius } from '../trunks';
import { denseCover } from './denseCover';
import { Parts } from './kit';
import { gatePathCentred } from './leg3';
import { boxOffWay, PATH_CLEAR_ON } from './pathClear';
import type { JourneyCtx, LegStructures, SolidSpec } from './types';

type P2 = readonly [number, number];
type Rect = { x0: number; z0: number; x1: number; z1: number };
const mm = (v: number) => Math.round(v * 1000) / 1000;

export const EMPRESS_WOODS_ON = { on: true };
/** The user's wish for the way to the maple wellspring (Captain 7585018d): direct sightline cleared, subtle trail stones, more bank cover. */
export const DEN_WAY_ON = { on: true };
export const DEN_WAY = {
  line: [[27, 211], [36, 220], [45, 229], [52, 237], [62, 248]] as readonly P2[],
  clear: 4.0,
  /** Five trees flagged by World Art 2 (baf8a761) as hiding the wider maple crown from glade edge, trail and road */
  crownSpots: [[48.271, 238.284], [53.698, 232.713], [20.7, 225.9], [13.552, 220.708], [37.364, 227.09]] as readonly P2[],
  spotR: 1.8,
} as const;
export const inDirectWay = (x: number, z: number, m = 0): boolean =>
  DEN_WAY_ON.on && (along(DEN_WAY.line, x, z) < DEN_WAY.clear + m || DEN_WAY.crownSpots.some(([cx, cz]) => Math.hypot(x - cx, z - cz) < DEN_WAY.spotR + m));
/** her trees' decor tag: World Art's light summer crowns (`summer summer-wood`), and this wood's own name for its tests */
export const EMPRESS_WOODS_TAG = 'summer summer-wood empress-woods';

export const EMPRESS_WOODS = {
  /** the three pieces of ground (the river and her walls part them) */
  areas: [
    { x0: -78, z0: 163, x1: -36, z1: 263 }, // west of the river's west bend and of her walls, to the dead end behind them
    { x0: -18, z0: 163, x1: 48, z1: 270 }, // south-east of the torii, and between her east wall and the river
    { x0: 30, z0: 196, x1: 96, z1: 271 }, // the east bank up to the waterfall, the cliff and the hill
  ] as Rect[],
  /** the meadow's own level and the lower slopes: nothing on the rocks over her walls (the thousand gates' ground begins there) */
  top: 37,
  slope: 46,
  /** her first sight, kept open from the CAMERA behind him on the road before the torii to her whole front; no crown reaches in */
  sight: [[-42, 164], [-49, 214], [10, 214], [2, 164]] as P2[],
  crown: 3.5,
  /** THE GREAT TREE's CROWN over the wood (the Captain: seen from the user's own spot before the torii, and from where its trail begins):
   *  from the camera at each, no new tree stands up into the lane to `up` m over the glade, `half` m to each side at the tree.
   *  Undergrowth and lower trees may stand in it. */
  lane: { eyes: [[-26.5, 177.6], [-25.8, 188.1]] as P2[], over: 3, up: 18, half: 9, maple: 8.6 },
  /** her castle with its side galleries, towers and back wall: the build adds some of them after the legs, so `ctx.ground` does not hold
   *  them. `top`: her lowest wall; on ground so high that a trunk's top is under 8.2 m below it, no tree within `far` m */
  castle: { boxes: [{ x0: -41.1, z0: 211.9, x1: 1.1, z1: 247.4 }, { x0: -15, z0: 246, x1: 3, z1: 258.5 }] as Rect[], top: 41, under: 8.2, far: 15 },
  /** ground that late edits move (relief.ts `EMPRESS_RIMS`, `EMPRESS_GROUND`): the crest west and north of her back gate, the floor before
   *  it. The wood keeps `off` m clear, so it is the same wood whether they are on or off (lateEdits.test.ts) */
  edited: { off: 3, boxes: [{ x0: -62, z0: 248, x1: -37, z1: 264 }, { x0: -37, z0: 258, x1: -10, z1: 264 }, { x0: -14, z0: 240, x1: 2, z1: 258 }] as Rect[] },
  road: { clear: 4.2, lines: [[[-28, 150], [-31, 160], [-33, 166], [-33, 172], [-30, 175], [-30, 186], [-26, 188], [-21, 189], [-20, 192], [-20, 216]]] as P2[][] },
  /** the trail to the glade, one body wide with room beside it */
  trail: { clear: 2.4, line: [[-20, 192], [-4, 191.5], [5, 193], [16, 201], [27, 211], [36, 220], [45, 229], [52, 237]] as P2[] },
  glade: { at: [62, 248] as P2, r: 15 },
  shrine: { at: [-26, 190] as P2, clear: 9 },
  walls: 4,
  contain: 3,
  water: 1.2,
  tree: { space: 3.7, clear: 2.1, gap: 1.45, scale: [0.95, 1.5] as const },
  /** `near`: within so many m of the road, the trail or the glade the shrubs are small (the camera stands among them) */
  under: { step: 3.4, clear: 0.4, near: 3 },
  /** `edge`: it begins so many m from the open ground, where the large shrubs do: what slows and hides him is what he sees */
  growth: { above: 8.8, rise: 5, max: 34, floorMax: 60, edge: 2 },
  /** Two seed-1 trees on the trail bend moved across the river so the den's great maple and waterfall show from (36, 220)
   *  (Captain 6d6e7113; World Art 2 verified). Moved in place after planting so counts, ids and all other trees stay unchanged.
   *  (At (20.7, 225.9) scale 1.419 clips `inCrownLane` from the trail start by ~0.04 m; capping to 1.38 clears it.) */
  bendMoves: [
    { from: [35.74, 224.857] as P2, to: [11.0, 229.0] as P2, maxScale: 1.38 },
    { from: [38.698, 228.727] as P2, to: [30.2, 239.2] as P2, maxScale: Infinity },
  ],
} as const;

/** m from a point to a line */
export const along = (line: readonly P2[], x: number, z: number): number => {
  let d = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
    d = Math.min(d, Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t));
  }
  return d;
};
const inPoly = (P: readonly P2[], x: number, z: number): boolean => {
  let c = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) if (P[i][1] > z !== P[j][1] > z && x < ((P[j][0] - P[i][0]) * (z - P[i][1])) / (P[j][1] - P[i][1]) + P[i][0]) c = !c;
  return c;
};

/** Is this point kept open, whatever the ground (road, first sight, trail, glade, shrine)? `m`: a margin */
export function empressOpen(x: number, z: number, m = 0): boolean {
  const W = EMPRESS_WOODS;
  return inPoly(W.sight, x, z) || W.road.lines.some((l) => along(l, x, z) < W.road.clear + m) || along(W.trail.line, x, z) < W.trail.clear + m
    || inDirectWay(x, z, m)
    || Math.hypot(x - W.glade.at[0], z - W.glade.at[1]) < W.glade.r + m || Math.hypot(x - W.shrine.at[0], z - W.shrine.at[1]) < W.shrine.clear + m;
}

/** does a maple of this scale, its foot at (x, y, z), stand up into the great tree's lane? (`h`: the ground) */
export function inCrownLane(h: (x: number, z: number) => number, x: number, y: number, z: number, scale: number): boolean {
  const { lane: L, glade: { at: G } } = EMPRESS_WOODS;
  return L.eyes.some(([ex, ez]) => {
    const dx = G[0] - ex, dz = G[1] - ez, l2 = dx * dx + dz * dz;
    const t = ((x - ex) * dx + (z - ez) * dz) / l2;
    if (t < 0 || t > 1) return false;
    const side = Math.abs((x - ex) * dz - (z - ez) * dx) / Math.sqrt(l2);
    const eye = h(ex, ez) + L.over;
    return side < L.half * t + 4 * scale && y + L.maple * scale > eye + (h(...G) + L.up - eye) * t;
  });
}

/** m from a point to the nearest of these boxes (0: inside one) */
const boxOff = (boxes: readonly Rect[], x: number, z: number) => Math.min(...boxes.map((c) => Math.hypot(Math.max(c.x0 - x, 0, x - c.x1), Math.max(c.z0 - z, 0, z - c.z1))));

const lerp = ([a, b]: readonly [number, number], t: number) => mm(a + (b - a) * t);
const seedOf = (t: number) => 1 + Math.floor(t * ((1 << 30) - 1));

/** a summer tree's size, look and turn from its own numbers (0 … 1) */
export const summerLook = (u: readonly number[]) => ({ scale: lerp(EMPRESS_WOODS.tree.scale, u[0]), seed: seedOf(u[1]), yaw: u[2] * Math.PI * 2 });
/** one summer tree with its trunk: a round solid nobody can stand on or climb */
export function summerTree(P: Parts, x: number, z: number, look: ReturnType<typeof summerLook>): void {
  const y = P.hf.height(x, z), r = trunkBaseRadius('maple', look.scale, look.seed) as number;
  P.decor('maple', x, z, { y, ...look, tag: EMPRESS_WOODS_TAG });
  Object.assign(P.solid(box3(x - r, y - 0.6, z - r, x + r, y + 1.8, z + r), 'wood', { tag: 'trunk', shape: 'cylinder' }), { climbable: false, slideTop: true });
}

/** THE WOOD's OWN TEST FOR A PLACE (den.ts plants by it too). `late`: what other late pieces plant near here (the gates' wood), which
 *  `ctx.ground` does not hold yet. `treeAt`: may a trunk stand here; `treeFits`: may a tree of this look. The spacing between the new
 *  trees themselves (`tree.space`) is the caller's to keep */
export function empressGround(ctx: JourneyCtx, late: readonly SolidSpec[] = []) {
  const W = EMPRESS_WOODS;
  const hf = new Heightfield(ctx.terrain);
  const h = (x: number, z: number) => hf.height(x, z);
  const slope = (x: number, z: number) => (Math.atan(Math.hypot(h(x + 1, z) - h(x - 1, z), h(x, z + 1) - h(x, z - 1)) / 2) * 180) / Math.PI;
  const whole = { x0: Math.min(...W.areas.map((a) => a.x0)), z0: Math.min(...W.areas.map((a) => a.z0)), x1: Math.max(...W.areas.map((a) => a.x1)), z1: Math.max(...W.areas.map((a) => a.z1)) };
  const near = (b: { min: { x: number; z: number }; max: { x: number; z: number } }, m: number) => b.max.x > whole.x0 - m && b.min.x < whole.x1 + m && b.max.z > whole.z0 - m && b.min.z < whole.z1 + m;
  const solids = [...ctx.ground.solids, ...late].filter((s) => near(s.box, 6));
  const off = (s: (typeof solids)[number], x: number, z: number) => Math.hypot(Math.max(s.box.min.x - x, 0, x - s.box.max.x), Math.max(s.box.min.z - z, 0, z - s.box.max.z));
  const walls = solids.filter((s) => s.tag !== 'trunk' && s.material !== 'rock' && s.box.max.y - s.box.min.y > 5);
  const toCastle = (x: number, z: number) => boxOff(W.castle.boxes, x, z);
  const settled = (x: number, z: number) => boxOff(W.edited.boxes, x, z) > W.edited.off;
  const clearOf = (x: number, z: number, m: number) => toCastle(x, z) > W.walls && solids.every((s) => off(s, x, z) > m) && walls.every((s) => off(s, x, z) > W.walls);
  // m to the nearest water's edge (each reach: its centre line less half its width there)
  const reaches = ctx.ground.rivers.flatMap((r) => r.points.slice(1).map((b, i) => ({ a: r.points[i], b, wa: r.widths[i], wb: r.widths[i + 1] }))).filter((q) => Math.max(q.a.x, q.b.x) > whole.x0 - 20 && Math.min(q.a.x, q.b.x) < whole.x1 + 20 && Math.max(q.a.y, q.b.y) > whole.z0 - 20 && Math.min(q.a.y, q.b.y) < whole.z1 + 20);
  const toWater = (x: number, z: number): number => {
    let d = Infinity;
    for (const { a, b, wa, wb } of reaches) {
      const dx = b.x - a.x, dz = b.y - a.y;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.y) * dz) / (dx * dx + dz * dz || 1)));
      d = Math.min(d, Math.hypot(x - a.x - dx * t, z - a.y - dz * t) - (wa + (wb - wa) * t) / 2);
    }
    return d;
  };
  const { containD, grid: g } = ctx.info;
  const toEdge = (x: number, z: number): number => {
    const c = Math.floor((x - g.originX) / g.cellSize), r = Math.floor((z - g.originZ) / g.cellSize);
    return Math.min(containD[r * g.cols + c], containD[r * g.cols + c + 1], containD[(r + 1) * g.cols + c], containD[(r + 1) * g.cols + c + 1]);
  };
  const inside = (x: number, z: number, m = 0) => W.areas.some((a) => x >= a.x0 && x <= a.x1 && z >= a.z0 && z <= a.z1) && !empressOpen(x, z, m) && settled(x, z) && h(x, z) < W.top && slope(x, z) < W.slope && toWater(x, z) > W.water;
  const edgeOfSight = [...W.sight, W.sight[0]];
  const treeAt = (x: number, z: number) => inside(x, z, 0.9) && !(toEdge(x, z) < W.contain + 0.6) && clearOf(x, z, W.tree.clear) && !(along(edgeOfSight, x, z) < W.crown);
  // (beside the gates' wood by ITS test's measure, along the axes: on a diagonal shorter than the round distance)
  const offLate = (x: number, z: number) => Math.min(Infinity, ...late.map(({ box: q }) => Math.max(q.min.x - x, x - q.max.x, q.min.z - z, z - q.max.z)));
  // (first of all: a body passes beside every trunk, however thick)
  const treeFits = (x: number, z: number, { scale, seed }: { scale: number; seed: number }) => clearOf(x, z, (trunkBaseRadius('maple', scale, seed) as number) + W.tree.gap) && offLate(x, z) >= (trunkBaseRadius('maple', scale, seed) as number) + W.tree.gap && !inCrownLane(h, x, h(x, z), z, scale) && !(toCastle(x, z) < W.castle.far && h(x, z) + 1.8 > W.castle.top - W.castle.under);
  return { h, slope, whole, off, walls, toCastle, settled, clearOf, toWater, inside, treeAt, treeFits };
}

/** `late`: as in `empressGround` */
export function journeyEmpressWoods(ctx: JourneyCtx, late: readonly SolidSpec[] = []): LegStructures {
  const W = EMPRESS_WOODS;
  const P = new Parts(ctx.terrain, 2, 0);
  // Where the den's clearing (../empressDen.ts) has moved the ground, everything is DECIDED by the place as it was, its ground and the trunks and rocks
  // the clearing took away (or a tree goes into their gap), and only stands on the new ground: a tree
  // more or fewer would move the ids of all that is built later, up to the palace, and the thickets are laid one by one, each by those before it
  // (empressDen.test.ts, lateEdits.test.ts). Without the clearing `moved` is empty, and this is the ground itself
  const T = ctx.terrain;
  const { moved, gone: taken } = empressDenOn(T);
  const heights = moved.length ? Array.from(T.heights) : T.heights;
  for (const m of moved) heights[m.i] = mm(m.was);
  // (only their boxes are asked: no piece of the level, so no id of it)
  const gone = taken.map(({ box }): Solid => ({ id: -1, box, material: 'wood', tag: 'trunk' }));
  const { h, slope, whole, off, walls, toCastle, settled, clearOf, toWater, inside, treeAt, treeFits } = empressGround(moved.length ? { ...ctx, terrain: { ...T, heights }, ground: { ...ctx.ground, solids: [...ctx.ground.solids, ...gone] } } : ctx, late);
  const rng = new Rng(ctx.seed * 7727 + 41);
  // (each with its own four numbers, 0 … 1)
  const points = (step: number): [number, number, number[]][] => {
    const out: [number, number, number, number[]][] = [];
    for (let z = whole.z0; z < whole.z1; z += step) for (let x = whole.x0; x < whole.x1; x += step) out.push([x + rng.range(0, step), z + rng.range(0, step), rng.next(), [rng.next(), rng.next(), rng.next(), rng.next()]]);
    return out.sort((a, b) => a[2] - b[2]).map(([x, z, , u]) => [x, z, u]);
  };
  const cell = new Map<string, P2[]>();
  const tooNear = (x: number, z: number, m: number): boolean => {
    const [c, r] = [Math.floor(x / 6), Math.floor(z / 6)];
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [a, b] of cell.get(`${c + i},${r + j}`) ?? []) if (Math.hypot(a - x, b - z) < m) return true;
    return false;
  };

  // the summer trees
  for (const [px, pz, u] of points(1.3)) {
    const [x, z] = [mm(px), mm(pz)];
    if (tooNear(x, z, W.tree.space) || !treeAt(x, z)) continue;
    const look = summerLook(u);
    if (!treeFits(x, z, look)) continue;
    const k = `${Math.floor(x / 6)},${Math.floor(z / 6)}`;
    cell.set(k, [...(cell.get(k) ?? []), [x, z]]);
    summerTree(P, x, z, look);
  }
  for (const { from: [fx, fz], to: [tx, tz], maxScale } of W.bendMoves) {
    const i = P.out.decor.findIndex((d) => Math.hypot(d.pos.x - fx, d.pos.z - fz) < 0.05);
    if (i < 0) continue;
    const d = P.out.decor[i], s = P.out.solids[i];
    const look = { scale: Math.min(d.scale!, maxScale), seed: d.seed!, yaw: d.yaw! };
    if (tooNear(tx, tz, W.tree.space) || !treeAt(tx, tz) || !treeFits(tx, tz, look)) continue;
    const y = P.hf.height(tx, tz), r = trunkBaseRadius('maple', look.scale, look.seed) as number;
    d.pos = { x: tx, y, z: tz };
    d.scale = look.scale;
    s.box = box3(tx - r, y - 0.6, tz - r, tx + r, y + 1.8, tz + r);
    const k = `${Math.floor(tx / 6)},${Math.floor(tz / 6)}`;
    cell.set(k, [...(cell.get(k) ?? []), [tx, tz]]);
  }
  // the undergrowth
  for (const [x, z, u] of points(W.under.step)) {
    if (!inside(x, z) || !clearOf(x, z, W.under.clear)) continue;
    const shrub = u[3] < 0.55;
    P.decor('grass', x, z, { scale: lerp(empressOpen(x, z, W.under.near) ? (shrub ? [1.1, 1.6] : [0.8, 1.2]) : shrub ? [2, 3.2] : [1.2, 1.9], u[0]), seed: seedOf(u[1]), yaw: u[2] * Math.PI * 2, tag: shrub ? 'shrub' : 'fern' });
  }
  // the dense growth (denseCover.ts), piece by piece
  const spots = moved.map((m) => ({ x: T.originX + (m.i % T.cols) * T.cellSize, z: T.originZ + Math.floor(m.i / T.cols) * T.cellSize, y: m.now }));
  // (the first metres of the thousand gates' road run through the wood's north edge: its boxes are laid as if it were not there, then each it
  //  crosses gives the road free, so that no box elsewhere moves. The line as leg 3 draws it: on the middle of her back gate)
  const gates = PATH_CLEAR_ON.on ? ctx.layout.paths.find((p) => p.id === 'thousand-gates') : undefined;
  const road = gates ? gatePathCentred(gates.points.map(([x, y, z]) => ({ x, y, z })), ctx.seals).map((p): P2 => [p.x, p.z]) : [];
  for (const a of W.areas) {
    const cover = denseCover({
      ...a,
      thick: (x, z) => !empressOpen(x, z, W.growth.edge) && h(x, z) < W.top + 3 && toWater(x, z) > W.water && settled(x, z) && toCastle(x, z) > 1 && walls.every((s) => off(s, x, z) > 1),
      height: (x, z) => (slope(x, z) < W.slope && h(x, z) < W.top ? h(x, z) : Infinity),
      above: W.growth.above, rise: W.growth.rise, max: W.growth.max, floorMax: W.growth.floorMax,
    });
    for (const b of cover.boxes) {
      // (a box over moved ground reaches down to it)
      const y0 = Math.min(b.y0, ...spots.filter((q) => q.x >= b.x0 && q.x <= b.x1 && q.z >= b.z0 && q.z <= b.z1).map((q) => mm(q.y) - 1));
      for (const q of gates ? boxOffWay(b, road, gates.width) : [b]) {
        // (boxes overlap, so their pieces repeat one another: a piece that lies whole in a box already laid adds nothing)
        if (q !== b && P.out.zones.some(({ box: o }) => o.min.x <= q.x0 && o.max.x >= q.x1 && o.min.z <= q.z0 && o.max.z >= q.z1 && o.min.y <= y0 && o.max.y >= b.y1)) continue;
        P.out.zones.push({ kind: 'thicket', dense: true, box: box3(q.x0, y0, q.z0, q.x1, b.y1, q.z1), tag: 'empress woods' });
      }
    }
  }
  return P.out;
}
