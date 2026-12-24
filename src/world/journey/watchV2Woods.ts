// THE WOODS ROUND THE WATCH, second version (watchV2.ts; the same switch, `WATCH_V2_ON`, off by default): red and gold maples on both banks from
// the ford (z 416) up to the falls, pines at the falls, and undergrowth between the trunks where bare sand lay. From the river at `eye` only the
// tower's gallery and roof stand over the crowns.
//
// WHAT STAYS OPEN: the camp's clearing, and the meadow round the tower. Everything an archer in a lookout must see of the stair and the
// meadow lies inside that round meadow, and a straight line between two places in a circle never leaves it: so no trunk can stand in his way.
//
// THE CROWNS UNDER THE SIGHT LINE: a tree near the eye hides more than its height. In the view from `eye` to the tower a tree is only as tall as the
// line to the gallery's underside allows (`tallest`); one that would have to be a bush is left out.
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
import { WATCH_V2 } from './watchV2';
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
  /** the camp of four reds; and the meadow, 10 m round the tower's foot of 9 m */
  camp: { x: 104, z: 443, r: 9 },
  meadow: { x: WATCH_V2.x, z: WATCH_V2.z, r: 19 },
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
const inOpen = (x: number, z: number, m = 0): boolean => [W.camp, W.meadow].some((c) => Math.hypot(x - c.x, z - c.z) < c.r + m);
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

export const watchV2WoodsAfterStretch: PostStretchJob = (level, parts, stretch) => {
  // (its ground is the stretched valley's, as the tower's)
  if (!WATCH_V2_ON.on || !stretch) return;
  const replaced = (stretch.replaced ??= []);
  const seed = Math.imul(parts.ctx.seed, 73856093);

  // 1. THE OPEN GROUND: the trees that stood in the clearing and on the meadow, each with its trunk
  const middle = ({ box: { min, max } }: Solid): XZ => ({ x: (min.x + max.x) / 2, z: (min.z + max.z) / 2 });
  const goneTree = level.decor.filter((d) => TREES.has(d.kind) && d.tag !== 'shrub' && inOpen(d.pos.x, d.pos.z));
  const goneTrunk = level.solids.filter((s) => {
    if (s.tag !== 'trunk') return false;
    const m = middle(s);
    return inOpen(m.x, m.z, -0.02) || goneTree.some((d) => Math.hypot(d.pos.x - m.x, d.pos.z - m.z) <= 0.01);
  });
  const [offDecor, offSolid] = [new Set(goneTree), new Set(goneTrunk)];
  level.decor = level.decor.filter((d) => !offDecor.has(d));
  level.solids = level.solids.filter((s) => !offSolid.has(s));
  replaced.push(...goneTrunk.map((s) => ({ kind: 'solid' as const, id: s.id, by: BY, removed: true })), ...goneTree.map((d) => ({ kind: 'decor' as const, id: d.id, by: BY, removed: true })));

  // 2. WHAT STANDS
  const hf = new Heightfield(level.terrain);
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
  const T = W.tree;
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
    if (inOpen(x, z, r) || hf.slopeDeg(x, z) > T.slope || wet(x, z, area.water)) continue;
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
      low.push({ turn, d: { leg: W.leg, kind, pos: { x, y: r3(hf.height(x, z)), z }, yaw, scale: r3(s0 + (s1 - s0) * size), seed: own, tag } });
    }
  const under = low.sort((p, q) => p.turn - q.turn).slice(0, U.most).map((p) => p.d);

  // 5. INTO THE LEVEL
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
  const decor = [...plants.map((d, i): Decor => ({ ...d, id: number(i) })), ...under.map((d, i): Decor => ({ ...d, id: next + 1 + i }))];
  // (before the level's last solid, which stays the last)
  level.solids.splice(Math.max(0, level.solids.length - 1), 0, ...solids);
  level.decor.push(...decor);
  replaced.push(...solids.map((s) => ({ kind: 'solid' as const, id: s.id, by: BY, added: true })), ...decor.map((d) => ({ kind: 'decor' as const, id: d.id, by: BY, added: true })));
};
