// THE VILLAGE's SIDE WOOD (leg 2; the user, 2026-12-23, standing in the summer village before pale, open ground up to the cliff: "fill out
// the side of the village in the summer region with trees, no part of the valley should be barren"). The ground between the houses and the
// rock becomes a closed summer wood, in the look of the maze outside (summerWood.ts: its maples, its bark gaps, its trunks nobody stands on or
// climbs), with bushes and ferns under it and, thinner, between the houses.
//
// IT ONLY ADDS: no clearing, no zone, no path, no enemy; what stands there today stays, and the new trees keep their distance from it. A seed of its
// own: no other planting moves. A late structure right after the village and the wood (leg4.ts). THE RULES, all in `SUMMER_SIDE`:
//  - a trunk keeps off the walls (nothing beside them is a step or a kick up), the houses (no crown on a roof), every other solid, the road, the
//    water, the fights' ground and the lines on which archer 2008 watches the road;
//  - none on steep ground, and none high on the hill beside the village (x over 40): every trunk sheds him, so none is a step up it;
//  - the undergrowth is drawn only. It keeps off the road, the water, the rice, the fights, the fires, the shrine and the doorways.
// Frame: +Y up, −X is EAST.
import type { Decor, Level, Solid } from '../../core/contract';
import { box3, Rng, type Box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { TRUNK_COLUMN_HEIGHT, trunkBaseRadius } from '../trunks';
import { Parts } from './kit';
import { SUMMER_KEEPERS, TOWN_FIGHTS } from './summerFights';
import { TOWN_ROAD, TOWN_TAKES } from './summerRoad';
import type { JourneyCtx, LegStructures } from './types';

/** Off by default: the village as it was without it. The game's page turns it on with the maze (registry.ts); with the village off it is never built */
export const SUMMER_SIDE_ON = { on: false };

export const SUMMER_SIDE = {
  /** its own seed's salt: the trees', the undergrowth's */
  salt: { trees: 0x6b8d3, under: 0x2f4c9 },
  /** where trees grow [x0, z0, x1, z1]: behind the houses; along the back wall and the hill, from x 14 on (the berserker stuns himself on trees,
   *  and his fight was measured with his two alone: the summer coder) */
  areas: [[49.5, 91, 72, 125], [14, 124, 72, 151]],
  /** `space` trunk to trunk, `gap` bark to bark (old trunks too), `step` of the throws; `hill`: no trunk higher than `top` where x is over `x` */
  tree: { space: 2.4, gap: 1.6, step: 0.9, scale: [1.25, 1.65], slope: 45, hill: { x: 40, top: 28.5 } },
  /** two of World Art's six maples, as in the wood: fewer kinds, fewer draws */
  kinds: { of: 6, use: 2 },
  /** the trunk's column goes this far into the ground */
  foot: 0.6,
  /** the ring's pieces; a trunk's bark keeps `clear` from them */
  wall: { tags: ['town-wall', 'town-tower', 'town-gate-head'], clear: 6.5 },
  /** `clear`: from a house, its eaves included, to a trunk's middle. Within `near` of one the trees are small, and none is wider than its room: `crown` is a
   *  maple's half width at scale 1 (summerWood.ts, `reachOf`), so that no crown lies on a roof */
  house: { tags: ['village-roof', 'porch', 'farm-thatch', 'farm-tile', 'teahouse', 'lodging', 'storehouse', 'bell-tower'], clear: 4.2, near: 9, scale: [0.9, 1.05], crown: 4.8 },
  /** a trunk's bark to the road's middle, its middle to the water */
  road: 4.3,
  water: 1.6,
  /** nothing at all grows here [x, z, radius]: the berserker's square, his two trees, the ink cache, the guard at the brook bridge */
  rings: [
    [...TOWN_FIGHTS.duel.at, 12],
    [...TOWN_FIGHTS.duel.trees[0], 4],
    [...TOWN_FIGHTS.duel.trees[1], 4],
    [...TOWN_FIGHTS.cache.at, 3.5],
    [...TOWN_FIGHTS.bridgeGuard.at, 4],
  ],
  fire: { tree: 5, under: 3 },
  /** the village squad's square [x0, z0, x1, z1], and how far a trunk keeps from it */
  squad: { box: [25, 103, 40, 116], clear: 1.5 },
  /** ARCHER 2008 on H3's ridge (leg2.ts stands her there, `P.ridge`; the test reads her place off the finished level). No trunk within `clear` of a line from
   *  her to a point of the road within `range` of her and north of `z0` */
  archer: { at: [22.5, 113.5], range: 34, z0: 97, clear: 1.6 },
  /** THE UNDERGROWTH over the village's inside: a jittered `cell`, `thick` of them planted in the wood and within `beside` of its trees, `ring` of them within
   *  `wall` of the ring (no tree may stand there), `thin` of them elsewhere. Bushes only in the wood and along the ring: between the houses, where he walks and
   *  fights, and up to `low` from the road's middle ferns alone, so the way ahead reads (as in the wood) */
  under: {
    box: [-20, 85, 72, 156.5], cell: 1.5, thick: 0.7, ring: 0.95, thin: 0.35, beside: 4, wall: 6, slope: 45,
    road: 2.6, low: 4.6, water: 0.5, solid: 0.6, door: 2, paddies: [-16.5, 89, 1, 116], shrine: 5,
    /** the start of the farmyard's fence, where the user stood [x, z, radius]: nothing covers the ninja's legs there (the captain) */
    fenceEnd: [47.2, 89.9, 1.7],
    /** the wood's: the share of bushes, and both scales */
    bushes: 0.5, ringBushes: 0.75, bush: [0.8, 1.25], fern: [0.7, 1.1],
  },
  /** the water is asked every `ring` m out, in `ways` directions */
  wet: { ring: 0.3, ways: 24 },
  /** what stands further than this from the undergrowth's box is no concern of ours */
  reach: 12,
} as const;

type XZ = readonly [number, number];
type Rect = readonly [number, number, number, number];
type Piece = Pick<Solid, 'tag' | 'group' | 'box'>;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const within = (x: number, z: number, [x0, z0, x1, z1]: Rect, m = 0) => x > x0 - m && x < x1 + m && z > z0 - m && z < z1 + m;
/** m on the plan from a point to a box */
const gap = (x: number, z: number, b: Box3) => Math.hypot(Math.max(b.min.x - x, x - b.max.x, 0), Math.max(b.min.z - z, z - b.max.z, 0));
/** … and to a line */
const toLine = (x: number, z: number, p: readonly XZ[]) => {
  let d = Infinity;
  for (let i = 1; i < p.length; i++) {
    const [ax, az] = p[i - 1];
    const [ex, ez] = [p[i][0] - ax, p[i][1] - az];
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
    d = Math.min(d, Math.hypot(ax + ex * t - x, az + ez * t - z));
  }
  return d;
};

/** The wood inside the walls, a late structure of its own (`before`: the village's and the wood's, built just before it). */
export function journeySummerSide(ctx: JourneyCtx, before: readonly LegStructures[]): LegStructures {
  const S = SUMMER_SIDE;
  const T = S.tree;
  const U = S.under;
  const P = new Parts(ctx.terrain, 2, 0);
  const near = (x0: number, z0: number, x1: number, z1: number) => x1 > U.box[0] - S.reach && x0 < U.box[2] + S.reach && z1 > U.box[1] - S.reach && z0 < U.box[3] + S.reach;

  // ---- what stands there. (The two farmhouses and the lowest rice terrace leave in the village's last step, `townRoad`: their ground is free)
  const built: readonly { solids: readonly Piece[]; decor: readonly Pick<Decor, 'kind' | 'tag' | 'pos'>[] }[] = [ctx.ground, ...before];
  const gone = new Set(TOWN_TAKES.farmhouses.map(([x, z]) => ctx.ground.solids.find((s) => s.group !== undefined && /^farm-/.test(s.tag ?? '') && gap(x, z, s.box) === 0)?.group));
  const solids: Piece[] = built.flatMap((b) => b.solids).filter((s) => near(s.box.min.x, s.box.min.z, s.box.max.x, s.box.max.z) && (s.group === undefined || !gone.has(s.group)));
  const [wallTags, houseTags] = [new Set<string>(S.wall.tags), new Set<string>(S.house.tags)];
  const walls = solids.filter((s) => wallTags.has(s.tag ?? ''));
  const houses = solids.filter((s) => houseTags.has(s.tag ?? ''));
  const others = solids.filter((s) => !wallTags.has(s.tag ?? '') && !houseTags.has(s.tag ?? ''));
  const decor = built.flatMap((b) => b.decor.map((d) => ({ kind: d.kind, tag: d.tag, x: d.pos.x, z: d.pos.z }))).filter((d) => near(d.x, d.z, d.x, d.z));
  const fires = decor.filter((d) => d.kind === 'campfire');
  const furniture = decor.filter((d) => d.kind === 'stoneLantern' || d.kind === 'fence'); // (drawn only, but it stands there)
  const oldTrees = decor.filter((d) => (d.kind === 'maple' || d.kind === 'pine' || d.kind === 'blossom') && d.tag !== 'shrub'); // (some on the slopes have no trunk's column)
  const doors = houses.filter((s) => s.tag === 'porch' && s.group !== undefined).flatMap(({ group, box: p }): Rect[] => {
    const body = houses.find((s) => s.group === group && s.tag !== 'porch' && s.tag !== 'village-roof')?.box;
    if (!body) return [];
    const [x, z] = [(p.min.x + p.max.x) / 2, (p.min.z + p.max.z) / 2];
    return [[p.min.x - (x < body.min.x ? U.door : 0), p.min.z - (z < body.min.z ? U.door : 0), p.max.x + (x > body.max.x ? U.door : 0), p.max.z + (z > body.max.z ? U.door : 0)]];
  });

  const { x0: tx0, z0: tz0, x1: tx1, z1: tz1 } = TOWN_TAKES.terrace;
  const rivers = ctx.ground.rivers.filter((r) => {
    const [xs, zs] = [r.points.map((p) => p.x), r.points.map((p) => p.y)];
    const wide = Math.max(...r.widths) / 2;
    return near(Math.min(...xs) - wide, Math.min(...zs) - wide, Math.max(...xs) + wide, Math.max(...zs) + wide) && !r.points.every((p) => within(p.x, p.y, [tx0, tz0, tx1, tz1]));
  });
  const phys = new PhysicsWorld({ name: 'summer-side', terrain: ctx.terrain, solids: [], zones: [], rivers } as unknown as Level);
  const wet = (x: number, z: number, m: number) => {
    if (phys.waterAt(x, z)) return true;
    for (let k = Math.ceil(m / S.wet.ring); k > 0; k--)
      for (let a = 0; a < S.wet.ways; a++) {
        const [d, w] = [Math.min(m, k * S.wet.ring), (a * 2 * Math.PI) / S.wet.ways];
        if (phys.waterAt(x + Math.sin(w) * d, z + Math.cos(w) * d)) return true;
      }
    return false;
  };
  const inRing = (x: number, z: number) => S.rings.some(([a, b, r]) => Math.hypot(x - a, z - b) < r);
  const inArea = (x: number, z: number) => S.areas.some((a) => within(x, z, a));
  const [ax, az] = S.archer.at;
  const watched = TOWN_ROAD.filter(([x, z]) => z > S.archer.z0 && Math.hypot(x - ax, z - az) <= S.archer.range);

  // ---- the trees: thrown over both areas, taken in an order drawn from the seed, each kept where every rule lets it stand
  const rng = new Rng((Math.imul(ctx.seed, 73856093) ^ S.salt.trees) >>> 0 || 1);
  const throws: { x: number; z: number; k: number; seed: number; b: number }[] = [];
  for (const [x0, z0, x1, z1] of S.areas)
    for (let z: number = z0; z < z1; z += T.step)
      for (let x: number = x0; x < x1; x += T.step) throws.push({ x: r3(x + rng.range(0, T.step)), z: r3(z + rng.range(0, T.step)), k: rng.next(), seed: rng.int(1, 1 << 30), b: rng.next() });
  throws.sort((p, q) => p.k - q.k);
  const kept: { x: number; z: number; r: number }[] = [];
  for (const { x, z, seed: first, b } of throws) {
    if (!inArea(x, z) || inRing(x, z) || within(x, z, S.squad.box, S.squad.clear)) continue;
    const y = P.hf.height(x, z);
    if (P.hf.slopeDeg(x, z) > T.slope || (x > T.hill.x && y > T.hill.top)) continue;
    const room = Math.min(...houses.map((s) => gap(x, z, s.box)));
    const [lo, hi] = room < S.house.near ? S.house.scale : T.scale;
    const scale = r3(Math.min(lo + (hi - lo) * b, room / S.house.crown));
    if (room < S.house.clear || scale < lo) continue;
    let seed = first;
    while (((Math.imul(seed ^ (seed >>> 16), 0x45d9f3b) >>> 0) >>> 7) % S.kinds.of >= S.kinds.use) seed++; // (World Art's own choice of a maple by its seed)
    const r = trunkBaseRadius('maple', scale, seed) as number;
    if (toLine(x, z, TOWN_ROAD) < S.road + r) continue;
    if (kept.some((q) => Math.hypot(q.x - x, q.z - z) < Math.max(T.space, q.r + r + T.gap + 0.01))) continue; // (1 cm: the boxes are rounded)
    if (oldTrees.some((q) => Math.hypot(q.x - x, q.z - z) < T.space) || furniture.some((q) => Math.hypot(q.x - x, q.z - z) < T.gap + r)) continue;
    if (fires.some((q) => Math.hypot(q.x - x, q.z - z) < S.fire.tree)) continue;
    if (walls.some((s) => gap(x, z, s.box) < S.wall.clear + r) || others.some((s) => gap(x, z, s.box) < T.gap + r)) continue;
    if (watched.some((p) => toLine(x, z, [S.archer.at, p]) < S.archer.clear) || wet(x, z, S.water)) continue;
    kept.push({ x, z, r });
    P.decor('maple', x, z, { y, scale, seed, yaw: r3(b * Math.PI * 2), tag: 'summer summer-wood' }); // (the wood's own tag: World Art draws it with its two light crowns)
    Object.assign(P.solid(box3(x - r, y - S.foot, z - r, x + r, y + TRUNK_COLUMN_HEIGHT, z + r), 'wood', { tag: 'trunk', shape: 'cylinder' }), { climbable: false, slideTop: true });
  }

  // ---- the undergrowth (drawn only)
  const [sx, sz] = SUMMER_KEEPERS.shrine.at;
  const C = U.cell;
  for (let j = Math.floor(U.box[1] / C); j * C < U.box[3]; j++)
    for (let i = Math.floor(U.box[0] / C); i * C < U.box[2]; i++) {
      const q = new Rng((Math.imul(ctx.seed, 73856093) ^ S.salt.under ^ Math.imul(i * 7 + 7919, 19349663) ^ Math.imul(j, 83492791)) >>> 0 || 1);
      const [x, z, share, k, turn, size] = [r3((i + q.next()) * C), r3((j + q.next()) * C), q.next(), q.next(), q.next(), q.next()];
      const [wood, ring] = [inArea(x, z), walls.some((s) => gap(x, z, s.box) < U.wall)];
      const beside = wood || kept.some((t) => Math.hypot(t.x - x, t.z - z) < U.beside);
      if (share >= (ring ? U.ring : beside ? U.thick : U.thin) || !within(x, z, U.box)) continue;
      const d = toLine(x, z, TOWN_ROAD);
      if (d < U.road || P.hf.slopeDeg(x, z) > U.slope || inRing(x, z) || within(x, z, S.squad.box) || within(x, z, U.paddies) || Math.hypot(x - sx, z - sz) < U.shrine || Math.hypot(x - U.fenceEnd[0], z - U.fenceEnd[1]) < U.fenceEnd[2]) continue;
      if (fires.some((f) => Math.hypot(f.x - x, f.z - z) < S.fire.under) || doors.some((a) => within(x, z, a))) continue;
      if (solids.some((s) => gap(x, z, s.box) < U.solid) || kept.some((t) => Math.hypot(t.x - x, t.z - z) < U.solid + t.r) || furniture.some((f) => Math.hypot(f.x - x, f.z - z) < U.solid) || wet(x, z, U.water)) continue;
      const bush = d >= U.low && ((ring && k < U.ringBushes) || (wood && k < U.bushes));
      const [lo, hi] = bush ? U.bush : U.fern;
      P.decor('grass', x, z, { yaw: r3(turn * Math.PI * 2), scale: r3(lo + (hi - lo) * size), tag: bush ? 'shrub' : 'fern' });
    }
  return P.out;
}
