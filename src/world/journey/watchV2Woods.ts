// THE WOODS ROUND THE WATCH, second version (watchV2.ts; the same switch, `WATCH_V2_ON`, off by default): red and gold maples on both banks from
// the ford (z 416) up to the falls, pines at the falls, and undergrowth between the trunks where bare sand lay. From the river at `eye` only the
// tower's gallery and roof stand over the crowns.
//
// WHAT STAYS OPEN: the camp's clearing, the place where the water wheel turns (of trunks), and the meadow round the tower. Everything an archer in a lookout must see of the stair and the
// meadow lies inside that round meadow, and a straight line between two places in a circle never leaves it: so no trunk can stand in his way.
//
// THE CROWNS UNDER THE SIGHT LINE: a tree near the eye hides more than its height. In the view from `eye` to the tower a tree is only as tall as the
// line to the gallery's underside allows (`tallest`); one that would have to be a bush is left out.
//
// THE HIDDEN TRAIL (`trail`): from the ford past the camp to the tower's meadow, a winding gap between the trunks and nothing more. It is no `Path`: nothing
// is painted or levelled, so from the river there is only wood; the crowns close over it. Old dead lanterns stand beside its turns. The few old trunks
// and low plants on its line go.
//
// THE APPROACH (`approach`): from z 476 to the tower the wood is thinned to a few thick trunks, wide apart, to run between; none stands between the west
// and south lookouts and the way he comes. South of it the wood stays dense.
//
// OLD TRUNKS (`old`): one that could be climbed, or that stands taller than a trunk's column, becomes the plain column of the tree drawn there.
//
// IDS. Solids: `firstId` down to `lastId`, 400 of them; each tree's decor item has its trunk's number (each kind has its own numbers, as in
// waystationVillage.ts). The undergrowth is far more than the numbers left, so it takes the next free ones above all, as the yard's grove does.
//
// After the tower (leg4.ts): it plants round what stands. Spots are thrown over the plan alone, each with numbers of its own; then each is kept or
// dropped on its own ground.
import type { Decor, Solid } from '../../core/contract';
import { box3, Rng } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Heightfield } from '../../core/terrain';
import type { PostStretchJob } from '../ascent/journey';
import { DECOR_SIZE, TREE } from '../metrics';
import { TRUNK_COLUMN_HEIGHT, trunkBaseRadius } from '../trunks';
import { WATCH_V2, WATCH_V2_WHEEL } from './watchV2';
import { WATCH_V2_ON } from './watchV2On';

type Rect = { x0: number; z0: number; x1: number; z1: number };
type XZ = { x: number; z: number };
type Area = Rect & { name: 'pines' | 'east' | 'west'; most: number; water: number };

export const WATCH_V2_WOODS = {
  leg: 3,
  /** the trunks' ids, and their decor's: from the first down to the last (watchV2.ts ends at -4499) */
  firstId: -4500,
  lastId: -4899,
  /** where trees stand, the first that holds a place counts; `most` trees each, 400 in all; `water`: m from a trunk's middle to the river */
  areas: [
    { name: 'pines', x0: 72, z0: 505, x1: 126, z1: 528, most: 60, water: 1 },
    { name: 'east', x0: 92, z0: 418, x1: 123, z1: 500, most: 270, water: 1.6 },
    { name: 'west', x0: 76, z0: 420, x1: 83, z1: 522, most: 70, water: 0.8 },
  ] as Area[],
  /** the camp of four reds; the meadow, 10 m round the tower's foot of 9 m; and the south reveal at (100, 486) where the hidden trail opens onto the tower */
  camp: { x: 104, z: 443, r: 9 },
  meadow: { x: WATCH_V2.x, z: WATCH_V2.z, r: 19 },
  reveal: { x: 103, z: 493, r: 10 },
  /** where the water wheel turns, seen from above, and 1.5 m round it: no trunk's bark comes in, old or new */
  wheel: { x: WATCH_V2_WHEEL.center.x, z: WATCH_V2_WHEEL.center.z, r: WATCH_V2_WHEEL.r + 1.5 },
  tree: {
    /** one spot to a cell this wide; the closest two trunks, middle to middle (and never under TREE.minGap between their boxes) */
    cell: 0.9,
    space: 2,
    /** bark to anything else built, to a path's edge, to a man's post or a checkpoint */
    solid: 1.3,
    path: 1.5,
    post: 1.5,
    /** degrees: steeper ground is bare rock */
    slope: 45,
    maple: [1.25, 1.65] as const,
    pine: [1.1, 1.5] as const,
    /** the smallest that is still a tree */
    least: 0.7,
  },
  /** the hidden trail: its line, straight from turn to turn; `half` m of free ground to each side, bark to line; a low plant's and a tall one's middle that
   *  much farther off; within `edge` m of the line the undergrowth is never thinned out. On the ford's side it leaves the far bank's painted trail */
  trail: {
    line: [
      [92, 418], [94, 421.5], [97, 424.6], [96, 429], [98.8, 432.6],
      // (along the west side of the camp's clearing)
      [98.4, 437], [97.6, 443.5], [100.2, 450.6],
      [99, 455.6], [102, 460.4], [100, 466], [103.4, 471.4], [101.6, 477.4], [100.8, 482], [100, 486],
    ] as (readonly [number, number])[],
    half: 1.1,
    low: 0.2,
    tall: 0.7,
    edge: 4,
    /** the way in at the maple gap; before the camp; out of the camp towards the tower; the wood's middle. No light in them (the tag's drawing), sunk `sink` m.
     *  `old`: bark of an old trunk, and any low plant's middle, to a lantern; `trunk`: of a new one; `shrub`: the red shrub behind each, on the side away from the trail */
    lanterns: [
      { x: 96.3, z: 421.2, yaw: 0.35 },
      { x: 100.6, z: 432.4, yaw: 1.1 },
      { x: 97.2, z: 455.8, yaw: -0.5 },
      { x: 105.2, z: 471.2, yaw: 2.2 },
    ],
    lantern: { tag: 'forest-lantern-dark', scale: 0.8, sink: 0.12, old: 0.6, trunk: 1.4, shrub: 0.9 },
  },
  /** the last metres before the tower: the way he comes, from the edge of the opening to the tower's foot; new trunks on the east bank from `z0` on stand
   *  `space` m apart and are at least `r` m thick. `lookouts`: those that face it (their landings' places in WATCH_V2.landings: west, south, and the top
   *  one in the south); no new trunk within `clear` m, bark to line, of their lines to it. `stand`: m out from the landing where the archer stands, at his cover;
   *  `side`: how far he may step to either side of its middle */
  approach: { line: [[100, 476], [100, 486], [108, 504]] as (readonly [number, number])[], z0: 476, space: 3.6, r: 0.3, lookouts: [0, 1, 5], clear: 0.4, stand: 1.55, side: 1.3 },
  /** where old trunks are set right, and how far (m) a trunk's middle may stand from its tree's */
  old: { x0: 74, z0: 408, x1: 126, z1: 532, pair: 0.5 },
  /** the view from the river: the eye, `under` m left below the gallery's underside, a crown's half width at scale 1 */
  view: { x: 86, y: 52, z: 422, under: 1, crown: 4.7 },
  /** the undergrowth: a piece to a cell this wide, `most` in all; m from the water, a path's edge, anything built, a post. None in the camp or on the meadow, which
   *  keeps the grass it has */
  under: { cell: 1.5, most: 1300, water: 0.5, path: 0.6, solid: 0.4, post: 1.2, slope: 45 },
} as const;

const W = WATCH_V2_WOODS;
const BY = 'the watch woods';
const TREES: ReadonlySet<string> = new Set(['pine', 'maple', 'blossom', 'bamboo']);
const r3 = (v: number): number => Math.round(v * 1000) / 1000;
const inRect = (q: Rect, x: number, z: number): boolean => x >= q.x0 && x <= q.x1 && z >= q.z0 && z <= q.z1;
const inOpen = (x: number, z: number, m = 0): boolean => [W.camp, W.meadow, W.reveal].some((c) => Math.hypot(x - c.x, z - c.z) < c.r + m);
/** a trunk `r` m thick to each side reaches in where the wheel turns */
const inWheel = (x: number, z: number, r: number): boolean => Math.hypot(x - W.wheel.x, z - W.wheel.z) < W.wheel.r + r;
/** the area a place belongs to */
export const watchV2WoodsArea = (x: number, z: number): Area | undefined => W.areas.find((a) => inRect(a, x, z));

/** the greatest height (world y) a tree's top may reach at (x, z), its crown `half` m wide to each side, so that the gallery stays in view from the river */
export function watchV2WoodsTallest(x: number, z: number, half: number): number {
  const V = W.view, G = WATCH_V2.gallery;
  const dx = WATCH_V2.x - V.x, dz = WATCH_V2.z - V.z, far = Math.hypot(dx, dz);
  const along = ((x - V.x) * dx + (z - V.z) * dz) / far;
  const aside = Math.abs((x - V.x) * dz - (z - V.z) * dx) / far;
  if (along <= 0 || along >= far - G.r || aside > (G.r * along) / far + half) return Infinity;
  // (to the gallery's near rim; measured at the crown's near side, where the line is lowest)
  return V.y + ((G.y - G.thick - W.view.under - V.y) * Math.max(0, along - half)) / (far - G.r);
}

/** World Art's hash (render/world/nature.ts `cultivar`): two maples and one pine of the kit, as on the far bank */
function treeSeed(kind: 'maple' | 'pine', seed: number): number {
  for (let s = seed; ; s++) {
    const h = Math.imul(s ^ (s >>> 16), 0x45d9f3b) >>> 0;
    if (kind === 'pine' ? h % 2 === 0 : (h >>> 7) % 6 < 2) return s;
  }
}

const segD = (x: number, z: number, a: XZ, b: XZ): number => {
  const ex = b.x - a.x, ez = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.z) * ez) / (ex * ex + ez * ez || 1)));
  return Math.hypot(a.x + ex * t - x, a.z + ez * t - z);
};

/** m from the hidden trail's line, and the nearest point on it */
export function watchV2TrailNear(x: number, z: number): XZ & { d: number } {
  let best = { x: 0, z: 0, d: Infinity };
  const L = W.trail.line;
  for (let i = 1; i < L.length; i++) {
    const [ax, az] = L[i - 1], ex = L[i][0] - ax, ez = L[i][1] - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez)));
    const q = { x: ax + ex * t, z: az + ez * t }, d = Math.hypot(q.x - x, q.z - z);
    if (d < best.d) best = { ...q, d };
  }
  return best;
}
const toTrail = (x: number, z: number): number => watchV2TrailNear(x, z).d;
const toLantern = (x: number, z: number): number => Math.min(...W.trail.lanterns.map((l) => Math.hypot(l.x - x, l.z - z)));

/** the way to the tower's foot, a point every `step` m or a little less, both ends included */
export function watchV2Approach(step: number): XZ[] {
  const L = W.approach.line;
  return L.flatMap(([x, z], i): XZ[] => {
    if (!i) return [{ x, z }];
    const [ax, az] = L[i - 1], n = Math.ceil(Math.hypot(x - ax, z - az) / step - 1e-9);
    return Array.from({ length: n }, (_, k) => ({ x: ax + ((x - ax) * (k + 1)) / n, z: az + ((z - az) * (k + 1)) / n }));
  });
}
/** where the archer of each lookout may stand: at its cover, in the middle and at both ends, his feet on its floor */
export function watchV2LookoutPosts(): (XZ & { y: number })[][] {
  return WATCH_V2.landings.map(({ y, r1 }, i) => {
    const [ox, oz] = [[0, 1], [-1, 0], [0, -1], [1, 0]][(i + 1) % 4], u = r1 + W.approach.stand;
    return [0, -W.approach.side, W.approach.side].map((v) => ({ x: WATCH_V2.x + ox * u - oz * v, y, z: WATCH_V2.z + oz * u + ox * v }));
  });
}

export const watchV2WoodsAfterStretch: PostStretchJob = (level, parts, stretch) => {
  // (its ground is the stretched valley's, as the tower's)
  if (!WATCH_V2_ON.on || !stretch) return;
  const replaced = (stretch.replaced ??= []);
  const seed = Math.imul(parts.ctx.seed, 73856093);

  // 1. THE OPEN GROUND: the trees that stood in the clearing, on the meadow, in the wheel and in the hidden trail, each with its trunk; and the trail's old low plants
  const H = W.trail;
  const middle = ({ box: { min, max } }: Solid): XZ => ({ x: (min.x + max.x) / 2, z: (min.z + max.z) / 2 });
  const inWay = level.solids.filter((s) => {
    if (s.tag !== 'trunk') return false;
    const m = middle(s), r = (s.box.max.x - s.box.min.x) / 2;
    return inWheel(m.x, m.z, r) || toTrail(m.x, m.z) < H.half + r || toLantern(m.x, m.z) < H.lantern.old + r;
  }).map(middle);
  const lowPlant = (d: Decor): boolean => d.kind === 'grass' || d.tag === 'shrub' || (d.kind === 'rock' && d.tag === 'moss');
  const goneTree = level.decor.filter((d) => {
    const { x, z } = d.pos;
    if (lowPlant(d)) return toTrail(x, z) < H.half + H.low || toLantern(x, z) < H.lantern.old;
    return TREES.has(d.kind) && (inOpen(x, z) || inWay.some((m) => Math.hypot(m.x - x, m.z - z) <= 0.01));
  });
  const goneTrunk = level.solids.filter((s) => {
    if (s.tag !== 'trunk') return false;
    const m = middle(s);
    return inOpen(m.x, m.z, -0.02) || inWay.some((t) => t.x === m.x && t.z === m.z) || goneTree.some((d) => TREES.has(d.kind) && d.tag !== 'shrub' && Math.hypot(d.pos.x - m.x, d.pos.z - m.z) <= 0.01);
  });
  const [offDecor, offSolid] = [new Set(goneTree), new Set(goneTrunk)];
  level.decor = level.decor.filter((d) => !offDecor.has(d));
  level.solids = level.solids.filter((s) => !offSolid.has(s));
  replaced.push(...goneTrunk.map((s) => ({ kind: 'solid' as const, id: s.id, by: BY, removed: true })), ...goneTree.map((d) => ({ kind: 'decor' as const, id: d.id, by: BY, removed: true })));

  // (the old trunks that stay: a climbable or a tall one becomes its own tree's plain column. A new object: nobody else's solid changes)
  const hf = new Heightfield(level.terrain);
  const drawn = level.decor.filter((d) => (d.kind === 'maple' || d.kind === 'pine' || d.kind === 'blossom') && d.tag !== 'shrub' && inRect(W.old, d.pos.x, d.pos.z));
  level.solids = level.solids.map((s) => {
    if (s.tag !== 'trunk') return s;
    const m = middle(s);
    if (!inRect(W.old, m.x, m.z) || (s.climbable !== true && s.box.max.y - hf.height(m.x, m.z) <= TRUNK_COLUMN_HEIGHT + 0.002)) return s;
    const off = (d: Decor): number => Math.hypot(d.pos.x - m.x, d.pos.z - m.z);
    const d = drawn.reduce<Decor | null>((b, q) => (off(q) <= W.old.pair && (!b || off(q) < off(b)) ? q : b), null);
    const r = d && d.tag !== 'great-tree' ? trunkBaseRadius(d.kind, d.scale, d.seed, d.tag) : null;
    if (!d || r === null) return s;
    const { x, z } = d.pos;
    replaced.push({ kind: 'solid', id: s.id, by: BY });
    return { ...s, box: box3(x - r, s.box.min.y, z - r, x + r, r3(hf.height(x, z)) + TRUNK_COLUMN_HEIGHT, z + r), shape: 'cylinder', climbable: false, slideTop: true };
  });

  // 2. WHAT STANDS
  const ph = new PhysicsWorld(level);
  const here: Rect = { x0: 60, z0: 405, x1: 138, z1: 540 };
  const near = level.solids.filter(({ box: { min, max } }) => max.x > here.x0 && min.x < here.x1 && max.z > here.z0 && min.z < here.z1);
  const trunks = near.filter((s) => s.tag === 'trunk').map((s) => ({ ...middle(s), r: (s.box.max.x - s.box.min.x) / 2 }));
  const built = near.filter((s) => s.tag !== 'trunk').map((s) => s.box);
  const lines = (level.paths ?? []).flatMap((p) => p.points.slice(1).map((b, i) => ({ a: p.points[i], b, half: p.width / 2 })))
    .filter(({ a, b }) => Math.max(a.x, b.x) > here.x0 && Math.min(a.x, b.x) < here.x1 && Math.max(a.z, b.z) > here.z0 && Math.min(a.z, b.z) < here.z1);
  /** men, their rounds and the checkpoints, as lines */
  const posts: { a: XZ; b: XZ }[] = [...level.spawns.enemies, ...level.checkpoints].filter((q) => inRect(here, q.pos.x, q.pos.z)).map((q) => ({ a: q.pos, b: q.pos }));
  for (const { patrol } of level.spawns.enemies) if (patrol && patrol.length > 1) patrol.forEach((a, i) => { if (inRect(here, a.x, a.z)) posts.push({ a, b: patrol[(i + 1) % patrol.length] }); });
  const toPath = (x: number, z: number) => lines.reduce((m, l) => Math.min(m, segD(x, z, l.a, l.b) - l.half), Infinity);
  const toPost = (x: number, z: number) => posts.reduce((m, l) => Math.min(m, segD(x, z, l.a, l.b)), Infinity);
  const toBuilt = (x: number, z: number) => built.reduce((m, { min, max }) => Math.min(m, Math.max(min.x - x, x - max.x, min.z - z, z - max.z)), Infinity);
  const wet = (x: number, z: number, m: number) => !!ph.waterAt(x, z) || Array.from({ length: 12 }, (_, k) => (k * Math.PI) / 6).some((a) => !!ph.waterAt(x + m * Math.cos(a), z + m * Math.sin(a)));

  // 3. THE TREES
  const T = W.tree, A = W.approach;
  const posted = watchV2LookoutPosts(), way = watchV2Approach(0.5);
  const views = A.lookouts.flatMap((i) => posted[i].flatMap((a) => way.map((b) => ({ a, b }))));
  const rng = new Rng((seed ^ 0x3a7c5) >>> 0 || 1);
  const all: Rect = { x0: 72, z0: 418, x1: 126, z1: 528 };
  const throws: { x: number; z: number; turn: number; seed: number; a: number; b: number; yaw: number }[] = [];
  for (let z = all.z0; z < all.z1; z += T.cell)
    for (let x = all.x0; x < all.x1; x += T.cell)
      throws.push({ x: r3(x + rng.range(0, T.cell)), z: r3(z + rng.range(0, T.cell)), turn: rng.next(), seed: rng.int(1, 1 << 30), a: rng.next(), b: rng.next(), yaw: r3(rng.range(0, Math.PI * 2)) });
  throws.sort((p, q) => p.turn - q.turn);
  const count: Record<Area['name'], number> = { pines: 0, east: 0, west: 0 };
  const plants: Omit<Decor, 'id'>[] = [];
  const columns: Omit<Solid, 'id'>[] = [];
  for (const { x, z, seed: s0, a, b, yaw } of throws) {
    const area = watchV2WoodsArea(x, z);
    if (!area || count[area.name] >= area.most) continue;
    // (where the west bank's maples run on beside the falls, half of the trees are theirs)
    const kind = area.name === 'pines' && !(inRect(W.areas[2], x, z) && a < 0.5) ? ('pine' as const) : ('maple' as const);
    const y = r3(hf.height(x, z));
    const [lo, hi] = T[kind], tall = DECOR_SIZE[kind].h;
    const full = lo + (hi - lo) * b;
    const scale = Math.floor(Math.min(full, (watchV2WoodsTallest(x, z, W.view.crown * full) - y) / tall) * 1000) / 1000;
    if (scale < T.least) continue;
    const own = treeSeed(kind, s0);
    const r = trunkBaseRadius(kind, scale, own) as number;
    const thin = area.name === 'east' && z >= A.z0;
    if (thin && (r < A.r || trunks.some((t) => Math.hypot(t.x - x, t.z - z) < A.space) || views.some((v) => segD(x, z, v.a, v.b) < A.clear + r))) continue;
    if (toTrail(x, z) < H.half + r || toLantern(x, z) < H.lantern.trunk + r) continue;
    if (inOpen(x, z, r) || inWheel(x, z, r) || hf.slopeDeg(x, z) > T.slope || wet(x, z, area.water)) continue;
    if (trunks.some((t) => Math.hypot(t.x - x, t.z - z) < T.space || Math.max(Math.abs(t.x - x), Math.abs(t.z - z)) < t.r + r + TREE.minGap + 0.01)) continue;
    if (toBuilt(x, z) < T.solid + r || toPath(x, z) < T.path + r || toPost(x, z) < T.post + r) continue;
    trunks.push({ x, z, r });
    count[area.name]++;
    plants.push({ leg: W.leg, kind, pos: { x, y, z }, yaw, scale, seed: own, tag: 'gates-wood' });
    // (its column's top is inside the drawn tree: never a place to stand or a hold — contract, `Solid.slideTop`)
    columns.push({ leg: W.leg, box: box3(x - r, y - 0.6, z - r, x + r, y + TRUNK_COLUMN_HEIGHT, z + r), material: 'wood', tag: 'trunk', shape: 'cylinder', climbable: false, slideTop: true });
  }

  // 4. THE UNDERGROWTH (drawn only): ferns, red shrubs, bushes, mossy stones; no plant inside a trunk
  const U = W.under;
  const low: { turn: number; d: Omit<Decor, 'id'> }[] = [];
  for (let j = Math.floor(all.z0 / U.cell); j * U.cell < all.z1; j++)
    for (let i = Math.floor(all.x0 / U.cell); i * U.cell < all.x1; i++) {
      const q = new Rng((seed ^ Math.imul(i * 7 + 11 * 7919, 19349663) ^ Math.imul(j, 83492791)) >>> 0 || 1);
      const x = r3((i + q.next()) * U.cell), z = r3((j + q.next()) * U.cell);
      const [turn, pick, size, yaw, own] = [q.next(), q.next(), q.next(), r3(q.range(0, Math.PI * 2)), q.int(1, 1 << 30)];
      if (!watchV2WoodsArea(x, z) || inOpen(x, z) || hf.slopeDeg(x, z) > U.slope || wet(x, z, U.water)) continue;
      if (toBuilt(x, z) < U.solid || toPath(x, z) < U.path || toPost(x, z) < U.post || trunks.some((t) => Math.hypot(t.x - x, t.z - z) < t.r + 0.25)) continue;
      const [kind, tag, s0, s1]: [Decor['kind'], string, number, number] =
        pick < 0.42 ? ['grass', 'fern', 0.7, 1.2] : pick < 0.68 ? ['maple', 'shrub', 0.5, 0.8] : pick < 0.86 ? ['grass', 'bush', 0.8, 1.25] : ['rock', 'moss', 0.3, 0.45];
      const off = toTrail(x, z);
      if (off < H.half + (tag === 'shrub' || tag === 'bush' ? H.tall : H.low) || toLantern(x, z) < H.lantern.old) continue;
      // (those beside the trail come first, so that `most` never bares its sides)
      low.push({ turn: off < H.edge ? turn - 1 : turn, d: { leg: W.leg, kind, pos: { x, y: r3(hf.height(x, z)), z }, yaw, scale: r3(s0 + (s1 - s0) * size), seed: own, tag } });
    }
  const under = low.sort((p, q) => p.turn - q.turn).slice(0, U.most).map((p) => p.d);

  // 5. THE HIDDEN TRAIL's LANTERNS, each with a red shrub at its back
  const cues = H.lanterns.flatMap(({ x, z, yaw }, i): Omit<Decor, 'id'>[] => {
    const q = watchV2TrailNear(x, z), k = H.lantern.shrub / q.d;
    const [sx, sz] = [r3(x + (x - q.x) * k), r3(z + (z - q.z) * k)];
    return [
      { leg: W.leg, kind: 'stoneLantern', pos: { x, y: r3(hf.height(x, z) - H.lantern.sink), z }, yaw, scale: H.lantern.scale, seed: i + 1, tag: H.lantern.tag },
      { leg: W.leg, kind: 'maple', pos: { x: sx, y: r3(hf.height(sx, sz)), z: sz }, yaw, scale: 0.55, seed: i + 1, tag: 'shrub' },
    ];
  });

  // 6. INTO THE LEVEL
  const [solidIds, decorIds] = [new Set(level.solids.map((s) => s.id)), new Set(level.decor.map((d) => d.id))];
  const number = (i: number): number => {
    const id = W.firstId - i;
    if (id < W.lastId || solidIds.has(id) || decorIds.has(id)) throw new Error(`the watch woods: id ${id} is taken or past the last`);
    return id;
  };
  const solids = columns.map((s, i): Solid => ({ ...s, id: number(i) }));
  let next = 0;
  for (const d of level.decor) next = Math.max(next, d.id);
  // (a number a removed plant left unused stays unused)
  for (const q of replaced) if (q.kind === 'decor') next = Math.max(next, Number(q.id));
  const decor = [...plants.map((d, i): Decor => ({ ...d, id: number(i) })), ...[...under, ...cues].map((d, i): Decor => ({ ...d, id: next + 1 + i }))];
  // (before the level's last solid, which stays the last)
  level.solids.splice(Math.max(0, level.solids.length - 1), 0, ...solids);
  level.decor.push(...decor);
  replaced.push(...solids.map((s) => ({ kind: 'solid' as const, id: s.id, by: BY, added: true })), ...decor.map((d) => ({ kind: 'decor' as const, id: d.id, by: BY, added: true })));
};
