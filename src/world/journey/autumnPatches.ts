// TWO BARE PATCHES OF THE AUTUMN VALLEY BECOME WOOD (leg 3's late structure; the user: "no part of the valley should be barren"): the
// slope west of the road's first hairpin, and the meadow between the start of the thousand gates and the river. Maples and a few pines,
// their crowns nearly touching, with undergrowth, in the far bank's recipe (farBank.ts). And one stone lantern at the red footbridge.
//
// Planting only: no enemy, no ground change, no slow ground, nothing that stands is moved or cleared. Built after the gate tops, so no id
// built before it moves. It keeps clear of the late pieces before it, so it differs where one of those is switched off (but for the
// gates' wood and the Empress's, which leg 4 names to it either way).
import type { Level } from '../../core/contract';
import { box3, Rng } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { EMPRESS_DEN_LAST } from '../empressDen';
import { TRUNK_COLUMN_HEIGHT, trunkBaseRadius } from '../trunks';
import { DEN } from './den';
import { along, EMPRESS_WOODS, inCrownLane } from './empressWoods';
import { Parts } from './kit';
import { GATES_WATCHERS, gatePathCentred, LEG3 } from './leg3';
import type { JourneyCtx, LegStructures, SolidSpec } from './types';

type XZ = readonly [number, number];
type Rect = { x0: number; z0: number; x1: number; z1: number };
/** on or off (one feature: off, the journey is as before it) */
export const AUTUMN_PATCHES_ON = { on: true };

export const AUTUMN_PATCHES = {
  /** the slope west of the first hairpin; the meadow between the gates' start and the river */
  patches: { slope: { x0: -40, z0: 392, x1: 6, z1: 417.6 }, meadow: { x0: -2, z0: 250, x1: 52, z1: 296 } } as Record<'slope' | 'meadow', Rect>,
  tree: {
    /** m between two new trunks' middles, and to every tree there was */
    space: 3.6, old: 3.2,
    /** only where at most `n` trees stood within `r` m: the thick parts stay as they are */
    bare: { n: 6, r: 10 },
    /** the leg's limit on solids leaves room for no more */
    most: 115,
    /** one spot is thrown per square of this side (m); the share of pines; the sizes (the far bank's) */
    cell: 0.9, pines: 0.18, maple: [1.25, 1.65] as XZ, pine: [1.1, 1.5] as XZ,
  },
  /** what a trunk's bark keeps clear of (m): a path's edge, any solid but a trunk, an enemy, a shrine, the water; the steepest ground (°);
   *  a containment line (the far bank's rule: one nearer sheds who lands on it over the edge) */
  clear: { path: 3.4, solid: 2.2, enemy: 5, shrine: 6, water: 1.5, slope: 42, rim: 3 },
  /** the sentry beside the hairpin (2107): the straight lines from him to every point of a path within `reach` m stay open, `off` m to each side;
   *  his fight ground is `half` m each way from its middle, `trunk` m more for a trunk's own width */
  sentry: { reach: 26, off: 1.5, half: 7, trunk: 0.7 },
  /** nothing at all east of `x` and south of `z`: a battle's ground (a trunk stays 1 m farther off: the den's ground edit begins there) */
  battle: { x: 49, z: 268, trunk: 1 },
  /** nor round the waterfall's lip, which is seen from (46, 229) */
  lip: { at: [52, 274] as XZ, r: 7 },
  /** view of the Empress's castle from (34, 284) over the gates: leave out the 2–3 trees right in front of that spot (the captain, 2026-12-23) */
  castle: { line: [[34, 284], [20, 270]] as XZ[], off: 2 },
  /** the undergrowth: a piece per cell this wide, at most so many; off a path's edge, a shrine, the water, a solid (m); the steepest ground (°);
   *  within `low` m of a path's edge, on the sentry's ground and in his sight only ferns */
  under: { cell: 2.6, most: 500, path: 0.6, shrine: 2, water: 0.5, solid: 0.4, slope: 45, low: 3 },
  /** THE LANTERN at the south corner of the footbridge's mouth (the captain, 2026-12-23): the nearest place to `at`, `reach` m off at most, that is `off` m
   *  clear of the line he walks round the rail's end and of every path's edge, `solid` m of any solid, and in plain sight from the wood's edge.
   *  `r`: half its width as drawn; `glass`: its light over the ground; `bush`: from this size on scrub is tall, and hides it within `side` m of the sight line
   *  (where no place is free of it, the one farthest from it: a lantern half behind a bush is better than none) */
  lantern: { at: [90, 413.2] as XZ, reach: 1.5, walk: [[91.8, 413], [91.4, 416.5]] as XZ[], off: 1, solid: 0.3, from: [93, 408] as XZ, eye: 1.6, r: 0.4, glass: 1.59, bush: 0.9, side: 0.8, slope: 30 },
} as const;

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const mid = ({ box: b }: Pick<SolidSpec, 'box'>): XZ => [(b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2];
const apart = (a: XZ, x: number, z: number) => Math.hypot(a[0] - x, a[1] - z);
const toBox = ({ x0, z0, x1, z1 }: Rect, x: number, z: number) => Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));

const BUILT = new WeakSet<LegStructures>();
/** is this the patches' own structure? (for the tests: they name its pieces by the build's record) */
export const isAutumnPatches = (s: LegStructures): boolean => BUILT.has(s);

/** `others`: the late structures before this one, in the order they are applied: what they built and what they cleared */
export function journeyAutumnPatches(ctx: JourneyCtx, others: readonly LegStructures[] = []): LegStructures {
  const A = AUTUMN_PATCHES;
  const C = A.clear;
  const P = new Parts(ctx.terrain, 3, 0);
  const phys = new PhysicsWorld({ terrain: ctx.terrain, solids: [], zones: [], rivers: [...ctx.ground.rivers] } as unknown as Level);
  const th = (x: number, z: number) => P.hf.height(x, z);
  const late = [...new Set(others)];
  // ------------------------------------------------------------------------------------------------ what stands
  const here = (x0: number, z0: number, x1: number, z1: number) => x1 > -60 && x0 < 112 && z1 > 230 && z0 < 440;
  const nearSolid = ({ box: b }: SolidSpec) => here(b.min.x, b.min.z, b.max.x, b.max.z);
  const drawn = (d: LegStructures['decor'][number]) => (d.kind === 'maple' || d.kind === 'pine' || d.kind === 'blossom') && here(d.pos.x, d.pos.z, d.pos.x, d.pos.z);
  let solids: SolidSpec[] = ctx.ground.solids.filter(nearSolid);
  let plants: LegStructures['decor'] = ctx.ground.decor.filter(drawn);
  for (const o of late) {
    // (a late piece takes the trees out of its own clears first: apply.ts)
    const cut = o.clear.filter((c) => c.trees).map((c) => c.box);
    const gone = (x: number, z: number) => cut.some((b) => x >= b.min.x && x <= b.max.x && z >= b.min.z && z <= b.max.z);
    solids = [...solids.filter((s) => s.tag !== 'trunk' || !gone(...mid(s))), ...o.solids.filter(nearSolid)];
    plants = [...plants.filter((d) => !gone(d.pos.x, d.pos.z)), ...o.decor.filter(drawn)];
  }
  // (a tree is its trunk; one that is only drawn counts too)
  const trees = solids.filter((s) => s.tag === 'trunk').map(mid);
  for (const d of plants) if (d.tag !== 'shrub' && !trees.some((t) => apart(t, d.pos.x, d.pos.z) < 0.05)) trees.push([d.pos.x, d.pos.z]);
  // (what the den's clearing took, where it is switched on, counts as standing: so the planting is the same with it and without)
  trees.push(...EMPRESS_DEN_LAST.gone.map(mid));
  // (her castle's back wall is built after the legs: `ctx.ground` does not hold it yet)
  const built: Rect[] = [...solids.filter((s) => s.tag !== 'trunk').map(({ box: b }) => ({ x0: b.min.x, z0: b.min.z, x1: b.max.x, z1: b.max.z })), ...EMPRESS_WOODS.castle.boxes];
  const layout = (id: string) => (ctx.layout.paths.find((p) => p.id === id)?.points ?? []).map(([x, y, z]) => ({ x, y, z }));
  const gates = ctx.layout.paths.find((p) => p.id === 'thousand-gates');
  const paths = [
    ...ctx.layout.paths.map((p) => ({ line: p.points.map(([x, , z]): XZ => [x, z]), half: (p.width ?? 0) / 2 })),
    // (the gates' road as leg 3 draws it, on the middle of her back gate)
    { line: gatePathCentred(layout('thousand-gates'), ctx.seals).map((p): XZ => [p.x, p.z]), half: (gates?.width ?? 0) / 2 },
    ...late.flatMap((o) => o.paths).map((p) => ({ line: p.points.map((q): XZ => [q.x, q.z]), half: (p.width ?? 0) / 2 })),
  ].filter(({ line }) => line.length > 1 && here(Math.min(...line.map((q) => q[0])), Math.min(...line.map((q) => q[1])), Math.max(...line.map((q) => q[0])), Math.max(...line.map((q) => q[1]))));
  const toPath = (x: number, z: number) => Math.min(...paths.map((p) => along(p.line, x, z) - p.half));
  const enemies = [...(GATES_WATCHERS.get(ctx.layout) ?? []), ...late.flatMap((o) => o.squads).flatMap((q) => q.members.map((m) => m.pos))].map((p): XZ => [p.x, p.z]);
  const shrines: XZ[] = [...Object.values(LEG3.shrines).map((s): XZ => [s.x, s.z]), ...late.flatMap((o) => o.checkpoints).filter((c) => c.shrine).map((c): XZ => [c.pos.x, c.pos.z])];
  // ------------------------------------------------------------------------------------------------ what stays open
  const S = LEG3.K3.sentry;
  const seen: XZ[][] = [];
  for (const { line } of paths)
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1], line[i]];
      const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.25));
      for (let k = 0; k <= n; k++) {
        const q: XZ = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n];
        if (apart(S, ...q) <= A.sentry.reach) seen.push([S, q]);
      }
    }
  const inSight = (x: number, z: number, m: number) => apart(S, x, z) < A.sentry.reach + m && seen.some((l) => along(l, x, z) < m);
  const G = LEG3.K3.sentryGround;
  const onGround = (x: number, z: number, m: number) => Math.max(Math.abs(x - G[0]), Math.abs(z - G[1])) < A.sentry.half + m;
  const shut = (x: number, z: number, m: number) => (x > A.battle.x - m && z < A.battle.z) || apart(A.lip.at, x, z) < A.lip.r + m;
  const wet = (x: number, z: number, m: number) => !!phys.waterAt(x, z) || Array.from({ length: 12 }, (_, k) => (k * Math.PI) / 6).some((a) => !!phys.waterAt(x + m * Math.cos(a), z + m * Math.sin(a)));
  // (the steepest true gradient of the plant's own terrain cell, as the far bank's; and the ground's own reading of it)
  const T = ctx.terrain;
  const slope = (x: number, z: number) => {
    const c = Math.max(0, Math.min(T.cols - 2, Math.floor((x - T.originX) / T.cellSize)));
    const r = Math.max(0, Math.min(T.rows - 2, Math.floor((z - T.originZ) / T.cellSize)));
    const h = (i: number, j: number) => T.heights[(r + j) * T.cols + c + i];
    const gx = Math.max(Math.abs(h(1, 0) - h(0, 0)), Math.abs(h(1, 1) - h(0, 1))) / T.cellSize;
    const gz = Math.max(Math.abs(h(0, 1) - h(0, 0)), Math.abs(h(1, 1) - h(1, 0))) / T.cellSize;
    return Math.max(P.hf.slopeDeg(x, z), (Math.atan(Math.hypot(gx, gz)) * 180) / Math.PI);
  };
  const g = ctx.info.grid;
  const at = (v: number, n: number) => Math.max(0, Math.min(n - 1, Math.round(v)));
  const contain = (x: number, z: number) => ctx.info.containD[at((z - g.originZ) / g.cellSize, g.rows) * g.cols + at((x - g.originX) / g.cellSize, g.cols)];
  // ------------------------------------------------------------------------------------------------ the trees
  // Spots thrown over both patches in an order drawn from the seed; the first that keeps every rule stands, so where the most is reached
  // both patches are thinner alike.
  const W = A.tree;
  const areas = Object.values(A.patches);
  const inside = (q: Rect, x: number, z: number) => x >= q.x0 && x <= q.x1 && z >= q.z0 && z <= q.z1;
  const rng = new Rng((Math.imul(ctx.seed, 73856093) ^ 0x4e317) >>> 0 || 1);
  const throws: { x: number; z: number; k: number; seed: number; a: number; b: number }[] = [];
  for (const q of areas)
    for (let z = q.z0; z < q.z1; z += W.cell)
      for (let x = q.x0; x < q.x1; x += W.cell) {
        const t = { x: r3(x + rng.range(0, W.cell)), z: r3(z + rng.range(0, W.cell)), k: rng.next(), seed: rng.int(1, 1 << 30), a: rng.next(), b: rng.next() };
        if (inside(q, t.x, t.z)) throws.push(t);
      }
  throws.sort((p, q) => p.k - q.k);
  const own: XZ[] = [];
  for (const { x, z, a, b, seed: s0 } of throws) {
    if (own.length >= W.most) break;
    if (own.some((t) => apart(t, x, z) < W.space) || trees.some((t) => apart(t, x, z) < W.old)) continue;
    if (trees.filter((t) => apart(t, x, z) <= W.bare.r).length > W.bare.n) continue;
    // (within 45 m of the den's great tree nothing else is red, so only green pines stand there: the captain, 2026-12-23)
    const inGreen = apart(DEN.tree.at, x, z) < DEN.green.r;
    const kind = inGreen || a < W.pines ? ('pine' as const) : ('maple' as const);
    const scale = r3(W[kind][0] + (W[kind][1] - W[kind][0]) * b);
    // (the far bank's two maples and one pine of World Art's: its cultivar hash)
    let seed = s0;
    for (;; seed++) {
      const h = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b) >>> 0;
      if (kind === 'pine' ? h % 2 === 0 : (h >>> 7) % 6 < 2) break;
    }
    const r = trunkBaseRadius(kind, scale, seed) as number;
    if (shut(x, z, A.battle.trunk) || onGround(x, z, A.sentry.trunk) || slope(x, z) > C.slope || contain(x, z) < C.rim + r) continue;
    if (toPath(x, z) < C.path + r || built.some((q) => toBox(q, x, z) < C.solid + r)) continue;
    if (enemies.some((q) => apart(q, x, z) < C.enemy + r) || shrines.some((q) => apart(q, x, z) < C.shrine + r)) continue;
    if (wet(x, z, C.water + r) || inSight(x, z, A.sentry.off + r) || along(A.castle.line, x, z) < A.castle.off + r) continue;
    const y = th(x, z);
    // (the lane to the den's great crown: no maple may stand up into it, den.test.ts)
    if (inCrownLane(th, x, y, z, scale)) continue;
    own.push([x, z]);
    P.decor(kind, x, z, { y, scale, seed, yaw: r3(b * 6.283), tag: 'gates-wood' });
    // (its column's top is inside the drawn tree: never a place to stand or a hold — contract, `Solid.slideTop`)
    Object.assign(P.solid(box3(x - r, y - 0.6, z - r, x + r, y + TRUNK_COLUMN_HEIGHT, z + r), 'wood', { tag: 'trunk', shape: 'cylinder' }), { climbable: false, slideTop: true });
  }
  // ------------------------------------------------------------------------------------------------ the undergrowth (decor only)
  const U = A.under;
  const sown: { x: number; z: number; q: Rng; k: number }[] = [];
  areas.forEach((p, n) => {
    for (let j = 0; p.z0 + j * U.cell < p.z1; j++)
      for (let i = 0; p.x0 + i * U.cell < p.x1; i++) {
        const q = new Rng((Math.imul(ctx.seed, 73856093) ^ Math.imul(i * 7 + (n + 5) * 7919, 19349663) ^ Math.imul(j, 83492791)) >>> 0 || 1);
        const [x, z] = [r3(p.x0 + (i + q.next()) * U.cell), r3(p.z0 + (j + q.next()) * U.cell)];
        if (!inside(p, x, z) || shut(x, z, 0) || toPath(x, z) < U.path || shrines.some((s) => apart(s, x, z) < U.shrine) || slope(x, z) > U.slope || wet(x, z, U.water)) continue;
        if (built.some((s) => toBox(s, x, z) < U.solid)) continue;
        sown.push({ x, z, q, k: q.next() });
      }
  });
  for (const { x, z, q } of sown.sort((a, b) => a.k - b.k).slice(0, U.most)) {
    const k = toPath(x, z) < U.low || onGround(x, z, 0) || inSight(x, z, A.sentry.off) ? 1 : q.next();
    const yaw = r3(q.range(0, Math.PI * 2));
    if (k < 0.3 && apart(DEN.tree.at, x, z) >= DEN.green.r) P.decor('maple', x, z, { yaw, scale: r3(q.range(0.5, 0.8)), tag: 'shrub' });
    else if (k < 0.55) P.decor('grass', x, z, { yaw, scale: r3(q.range(0.8, 1.25)), tag: 'bush' });
    else P.decor('grass', x, z, { yaw, scale: r3(q.range(0.7, 1.1)), tag: 'fern' });
  }
  // ------------------------------------------------------------------------------------------------ the lantern
  // (drawn only, as the fork's own: they have no solid. Without the fork there is no footbridge, and no lantern)
  if (late.some((o) => o.paths.some((p) => p.id === 'fork-footbridge'))) {
    const L = A.lantern;
    const eye = { x: L.from[0], y: th(...L.from) + L.eye, z: L.from[1] };
    const world = new PhysicsWorld({ terrain: ctx.terrain, solids: solids.map((s, id) => ({ ...s, id })), zones: [], rivers: [] } as unknown as Level);
    const tall = plants.filter((d) => d.tag === 'shrub' && d.scale >= L.bush).map((d): XZ => [d.pos.x, d.pos.z]);
    const bushes = (p: XZ) => Math.min(L.side, ...tall.map((q) => along([L.from, p], ...q)));
    const fits = (x: number, z: number) =>
      along(L.walk, x, z) >= L.off + L.r && toPath(x, z) >= L.off + L.r && slope(x, z) <= L.slope && !wet(x, z, L.r + 0.4)
      && solids.every(({ box: b }) => toBox({ x0: b.min.x, z0: b.min.z, x1: b.max.x, z1: b.max.z }, x, z) >= L.r + L.solid)
      && world.lineOfSight(eye, { x, y: th(x, z) + L.glass, z });
    const spots: XZ[] = [];
    for (let i = -6; i <= 6; i++) for (let j = -6; j <= 6; j++) spots.push([L.at[0] + i / 4, L.at[1] + j / 4]);
    const spot = spots.filter((q) => apart(L.at, ...q) <= L.reach && fits(...q)).sort((p, q) => bushes(q) - bushes(p) || apart(L.at, ...p) - apart(L.at, ...q))[0] as XZ | undefined;
    if (spot) P.decor('stoneLantern', spot[0], spot[1], { yaw: r3(Math.PI / 2) });
  }
  BUILT.add(P.out);
  return P.out;
}
