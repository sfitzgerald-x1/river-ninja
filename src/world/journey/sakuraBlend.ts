// WHERE THE BAMBOO ENDS AND THE CHERRIES BEGIN (the user, of the ground behind the maze's ford: "We need to blend the bamboo and sakuras better, its a bit awkward having
// them shoot up inside the trees"). The closed bamboo breaks up into groups, the groups into single young canes, and between those the first cherries stand alone before the
// wood closes: one wood runs out while the other begins, over some 20 m.
//  It is planted AFTER the maze's own wood, with dice of its own: it thins the cherries of its strip and plants the canes again, and nothing outside the strip moves.
//  `clearCrowns` holds the rule behind it for the whole level: no cane inside a cherry's crown.
import type { Decor, Level } from '../../core/contract';
import { box3, Rng, type Box3 } from '../../core/math';
import { CAMP_WOODS, CAMP_WOODS_ON } from './campWoods';
import type { Parts } from './kit';
import type { JourneyCtx } from './types';

/** it works only while the maze is on; `clearCrowns` runs whatever this says */
export const SAKURA_BLEND_ON = { on: true };

/** The woods artist's figures, in metres. A drawn crown reaches `radius` times the tree's scale round its foot; a cane's own leaves need `cane` more from its edge to the cane's
 *  middle, a `young-cane`, which is drawn low and thin, only `young` */
export const CROWN = { radius: 2.6, cane: 1.5, young: 0.8 } as const;
export const YOUNG_CANE = 'young-cane';

type P2 = readonly [number, number];
export const SAKURA_BLEND = {
  /** the only ground it changes, and there only what the maze's `cherry.far` reaches from the trail or the approach */
  strip: { x0: 36, z0: -227, x1: 92, z1: -203 },
  /** the borders' middles (z): the closed bamboo ends, the groups give way to young canes, the first cherries, the cherries move together. Each wanders by up to `wander` metres */
  lines: { closed: -224.7, young: -213.5, first: -218.7, near: -211 },
  wander: 2.3,
  /** m between two cherries before and after the last border; a new one goes only where the nearest is at least `fill` off, that is into a gap of over 9 m */
  cherry: { lone: 7, near: 5, fill: { lone: 9, near: 5 }, scale: [0.88, 1.25] as P2 },
  /** groups: canes in each, the gap between two at the closed bamboo and at the young canes, and what is kept from the valley's own standing canes. Heights as the valley's */
  group: { canes: [3, 6] as P2, gap: [3, 5] as P2, valley: 1.6, scale: [0.9, 1.3] as P2 },
  /** young canes: how far apart at first and at the last, never under `least` from any other cane, and how many come in pairs */
  young: { apart: [4, 6.5] as P2, least: 3, pairs: 0.25, scale: [0.32, 0.6] as P2 },
  /** the user looks at the first cherries from here (his picture: he stands at (61.5, -216.5) and looks west, his camera behind him). A cane need not stand IN a crown to look as if it shot up through it:
   *  it is enough that it stands before one (the captain 33a4fe1e). `reach`: crowns farther off than this do not count; `beside`: m kept clear beside the crown's edge; `clear`: no group of canes this near to his camera, where three of them fill the picture */
  look: { from: [66.3, -215.2] as P2, reach: 30, beside: 0.8, clear: 7 },
  /** ferns and shrubs; no spot is left with nothing but ferns within `reach`. (A shrub is not drawn within 1.8 x its scale of a worn path's edge, grove.ts: there it is planted smaller) */
  under: { step: 2.2, space: 1.5, scale: [0.5, 1.1] as P2, shrubs: 0.5, clear: 1.85, reach: 4.2 },
  /** THE HIDING PLACE beside the path, the first past the ford's three (the Mechanics Lead 2a6af405): the canes that hid him there are gone, so tall grass does, and only while he crouches.
   *  `at`: where it was; the grass lies as near to that as the path and the trunks let it. half: of its side; off: from the path's edge; high: over the ground */
  hide: { at: [60.4, -216.9] as P2, within: 3.5, half: 1.3, off: 0.3, high: 1.2 },
  /** bare: from the path's edge to a cane's middle, a plant's or a trunk's bark. trunk: from a trunk to every other solid, box to box (the validator's figure; a body needs 1 m) */
  bare: 1.02,
  trunk: 1.21,
  slope: 35,
} as const;

const mm = (v: number) => Math.round(v * 1000) / 1000;
const dist = (x: number, z: number, [a, b]: readonly [number, number, ...unknown[]]) => Math.hypot(a - x, b - z);
const segD = (x: number, z: number, a: P2, b: P2): number => {
  const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
};
const middle = (b: Box3): P2 => [(b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2];

/** The four borders at x, from the seed: two slow waves each, so none runs straight across the wood */
export function blendLines(seed: number): (x: number) => { closed: number; young: number; first: number; near: number } {
  const rng = new Rng(seed * 911 + 53), L = SAKURA_BLEND.lines;
  const waves = Array.from({ length: 4 }, () => [rng.range(0, Math.PI * 2), rng.range(0, Math.PI * 2)] as const);
  const wave = (k: number, x: number) => SAKURA_BLEND.wander * (0.6 * Math.sin(x / 6.5 + waves[k][0]) + 0.4 * Math.sin(x / 3.1 + waves[k][1]));
  return (x) => ({ closed: L.closed + wave(0, x), young: L.young + wave(1, x), first: L.first + wave(2, x), near: L.near + wave(3, x) });
}

/** One group's canes round (0, 0), or none if the dice find no good one. The validator knows clumps of up to three canes within 0.5 m of each other, and keeps the canes of two
 *  clumps 0.9 m and their middles 1.4 m apart. So a group is one such clump or two side by side, each cane with two others or more within 1.5 m */
function bunch(rng: Rng, n: number): P2[] {
  const sizes = n === 3 ? [3] : n === 4 ? [2, 2] : n === 5 ? [3, 2] : [3, 3];
  for (let tries = 0; tries < 200; tries++) {
    const to = rng.range(0, Math.PI * 2), apart = rng.range(1.44, 1.47);
    const clumps = sizes.map((k, i) => {
      const [cx, cz] = i ? [Math.sin(to) * apart, Math.cos(to) * apart] : [0, 0], turn = rng.range(0, Math.PI * 2), r = k === 3 ? rng.range(0.215, 0.25) : rng.range(0.18, 0.23);
      return Array.from({ length: k }, (_, j): P2 => { const a = turn + (j * Math.PI * 2) / k + rng.range(-0.08, 0.08); return [cx + Math.sin(a) * r, cz + Math.cos(a) * r]; });
    });
    const all = clumps.flat();
    if (clumps.length > 1) {
      const across = Math.min(...clumps[0].flatMap((p) => clumps[1].map((q) => dist(p[0], p[1], q))));
      if (across < 0.92 || across > 1.3) continue;
    }
    if (all.every((p) => all.filter((q) => q !== p && dist(p[0], p[1], q) < 1.49).length >= 2)) return all;
  }
  return [];
}

export interface BlendGround {
  ctx: JourneyCtx;
  /** degrees */
  slope(x: number, z: number): number;
  /** water within m metres? */
  wet(x: number, z: number, m: number): boolean;
  /** m from the maze's trail, its approach, side paths and clearings (their edges) */
  edge(x: number, z: number): number;
  /** half a trunk */
  trunk(trail: boolean, scale: number, seed: number): number;
  /** the maze's own rules for a cherry: its ground, its camera, its bends, a rock face beside it; and which way a tree looks */
  plantable(x: number, z: number): boolean;
  inView(x: number, z: number): boolean;
  crowdsBend(x: number, z: number): boolean;
  byFace(x: number, z: number): boolean;
  faces(x: number, z: number): number;
  /** the ford's three bandits: the canes round them are their hiding place and stay */
  waiting: readonly P2[];
  /** the maze's figures: a tree nearer to the path than `first` is a trail cherry; nothing beyond `far` is touched */
  cherry: { first: number; far: number };
}

/** Plants it: call once, after the last of the maze's own pieces */
export function plantBlend(P: Parts, g: BlendGround): void {
  const B = SAKURA_BLEND, S = B.strip, { ctx } = g, rng = new Rng(ctx.seed * 5059 + 227), lines = blendLines(ctx.seed);
  const about = (x: number, z: number) => x > S.x0 - 12 && x < S.x1 + 12 && z > S.z0 - 12 && z < S.z1 + 12;
  const inside = (x: number, z: number) => x > S.x0 && x < S.x1 && z > S.z0 && z < S.z1 && g.edge(x, z) < g.cherry.far;
  // (the maze's approach is drawn with five points; the old road itself wanders beside it, and what stands here keeps off both)
  const grove = ctx.layout.paths.find((p) => p.id === 'grove');
  const road = (grove?.points ?? []).filter(([, , z]) => z > S.z0 - 12 && z < -205).map(([x, , z]): P2 => [x, z]);
  const way = (x: number, z: number) => road.reduce((m, q, i) => (i ? Math.min(m, segD(x, z, road[i - 1], q) - grove!.width / 2) : m), g.edge(x, z));

  /** what the maze has already cleared of the valley's own trees and canes */
  const clears = P.out.clear.filter(({ trees, box: b }) => trees && b.max.x > S.x0 - 12 && b.min.x < S.x1 + 12 && b.max.z > S.z0 - 12 && b.min.z < S.z1 + 12);
  const gone = (x: number, z: number) => clears.some(({ box: b }) => x >= b.min.x && x <= b.max.x && z >= b.min.z && z <= b.max.z);
  const takeOut = (x: number, z: number) => P.clear(x - 0.01, z - 0.01, x + 0.01, z + 0.01, { trees: true, undergrowth: false, zones: false });
  /** the strip's points in the order the dice give them, so that no row shows */
  const spots = (step: number): P2[] => {
    const out: [number, number, number][] = [];
    for (let x: number = S.x0; x < S.x1; x += step) for (let z: number = S.z0; z < S.z1; z += step) out.push([x + rng.range(0, step), z + rng.range(0, step), rng.next()]);
    return out.sort((a, b) => a[2] - b[2]).filter(([x, z]) => inside(x, z)).map(([x, z]) => [mm(x), mm(z)] as const);
  };

  // --- the cherries: those that keep their distance stay, the others go, trunk and tree
  const hiding: P2[] = P.out.decor.filter((d) => d.kind === 'bamboo' && g.waiting.some((w) => dist(d.pos.x, d.pos.z, w) < 2.2)).map((d) => [d.pos.x, d.pos.z]);
  const costsHiding = (x: number, z: number, scale: number) => hiding.some((c) => dist(x, z, c) < CROWN.radius * scale + CROWN.cane + 0.01);
  type Standing = { box: Box3; tag?: string };
  let solids: Standing[] = [...ctx.ground.solids.filter((s) => !(s.tag === 'trunk' && gone(...middle(s.box)))), ...P.out.solids]
    .filter(({ box: b }) => b.max.x > S.x0 - 4 && b.min.x < S.x1 + 4 && b.max.z > S.z0 - 4 && b.min.z < S.z1 + 4);
  const isTrunkAt = (s: Standing, x: number, z: number) => s.tag === 'trunk' && dist(x, z, middle(s.box)) < 0.02;
  /** from a trunk of half-width r to a box, corner to corner */
  const toBox = (x: number, z: number, r: number, b: Box3) => Math.hypot(Math.max(b.min.x - x - r, 0, x - r - b.max.x), Math.max(b.min.z - z - r, 0, z - r - b.max.z));
  const space = (x: number, z: number) => (z < lines(x).near ? B.cherry.lone : B.cherry.near);
  /** the crowns: x, z, scale. `loose` are those of the strip, which keep their distance from each other; the rest stand where they stood */
  const crowns: [number, number, number][] = [], loose: P2[] = [];
  const trees = [...P.out.decor.map((d) => ({ d, own: true })), ...ctx.ground.decor.map((d) => ({ d, own: false }))]
    .filter(({ d, own }) => d.kind === 'blossom' && about(d.pos.x, d.pos.z) && (own || !gone(d.pos.x, d.pos.z)));
  const drop = new Set<(typeof trees)[number]['d']>();
  for (const { t: { d, own } } of trees.map((t) => ({ t, turn: rng.next() })).sort((a, b) => a.turn - b.turn)) {
    const { x, z } = d.pos, line = lines(x);
    if (inside(x, z)) {
      const trunk = solids.find((s) => isTrunkAt(s, x, z)), r = trunk ? (trunk.box.max.x - trunk.box.min.x) / 2 : 0, wild = !own && z < line.closed;
      // (its room among the other trees is `loose`; beside anything else it needs its metre)
      const room = way(x, z) - r >= 1 && solids.every((s) => s.tag === 'trunk' || toBox(x, z, r, s.box) >= 1) && loose.every((q) => dist(x, z, q) >= Math.max(space(x, z), space(q[0], q[1])));
      const stays = !costsHiding(x, z, d.scale) && (wild || (z > line.first && room));
      if (!stays) {
        drop.add(d);
        if (!own) takeOut(x, z);
        solids = solids.filter((s) => s !== trunk);
        continue;
      }
      if (!wild) loose.push([x, z]);
    }
    crowns.push([x, z, d.scale]);
  }
  P.out.solids = P.out.solids.filter((s) => s.tag !== 'trunk' || ![...drop].some((d) => isTrunkAt(s, d.pos.x, d.pos.z)));
  P.out.decor = P.out.decor.filter((d) => !drop.has(d));

  // --- new ones, only where a gap of over 9 m would be left
  const roomy = (x: number, z: number, r: number, m: number) => solids.every((s) => toBox(x, z, r, s.box) >= m);
  for (const [x, z] of spots(0.8)) {
    const line = lines(x), free = z < line.near ? B.cherry.fill.lone : B.cherry.fill.near;
    if (z < line.first || !g.plantable(x, z) || g.slope(x, z) >= B.slope || g.wet(x, z, 1.1) || g.inView(x, z) || g.crowdsBend(x, z) || g.byFace(x, z)) continue;
    if (!crowns.every((c) => dist(x, z, c) >= free) || !loose.every((q) => dist(x, z, q) >= Math.max(free, space(q[0], q[1])))) continue;
    const scale = rng.range(...B.cherry.scale), seed = rng.int(1, 1 << 30), trail = g.edge(x, z) < g.cherry.first, r = g.trunk(trail, scale, seed), y = P.hf.height(x, z);
    if (way(x, z) - r < B.bare || !roomy(x, z, r, B.trunk) || costsHiding(x, z, scale)) continue;
    P.decor('blossom', x, z, { y, scale, seed, yaw: g.faces(x, z), tag: trail ? 'sakura-trail' : 'sakura-wall' });
    const s = P.solid(box3(x - r, y - 0.6, z - r, x + r, y + 1.8, z + r), 'wood', { tag: 'trunk', shape: 'cylinder' });
    Object.assign(s, { climbable: false, slideTop: true }); // (its top is inside the drawn tree: never a place to stand or a hold)
    solids.push(s);
    crowns.push([x, z, scale]);
    loose.push([x, z]);
  }

  // --- the valley's canes: up to the first border they stay as they are, but for those in a crown; behind it they go
  /** would a cane here stand before a crown, as the user looks at them? */
  const before = (x: number, z: number): boolean => {
    const { from: [ex, ez], reach, beside, clear } = B.look, dx = x - ex, dz = z - ez, d = Math.hypot(dx, dz);
    if (d < clear) return true;
    return crowns.some(([a, b, scale]) => {
      const cx = a - ex, cz = b - ez, far = Math.hypot(cx, cz), wide = CROWN.radius * scale + beside;
      // (the last: how far the crown's middle is from his line of sight through the cane)
      return inside(a, b) && far < reach && d < far && dx * cx + dz * cz > 0 && Math.abs(dx * cz - dz * cx) < wide * d;
    });
  };
  const shaded = (x: number, z: number, m: number) => crowns.some((c) => dist(x, z, c) < CROWN.radius * c[2] + m + 0.01);
  const valley: P2[] = [...hiding];
  for (const { kind, pos: { x, z } } of ctx.ground.decor) {
    if (kind !== 'bamboo' || !about(x, z) || gone(x, z)) continue;
    if (inside(x, z) && (z >= lines(x).closed || shaded(x, z, CROWN.cane))) takeOut(x, z);
    else valley.push([x, z]);
  }
  /** ground for anything that is only drawn: dry, gentle, off the path, the paving and the rocks */
  const grows = (x: number, z: number) => inside(x, z) && way(x, z) >= B.bare && g.slope(x, z) < B.slope && !g.wet(x, z, 0.5) && roomy(x, z, 0, 0.5);
  const off = (list: readonly P2[], x: number, z: number, m: number) => list.every((q) => dist(x, z, q) >= m);
  /** 0 at the border a, 1 at b */
  const share = (z: number, a: number, b: number) => Math.max(0, Math.min(1, (z - a) / (b - a)));
  const turned = () => rng.range(0, Math.PI * 2);

  // --- the groups, their gaps growing towards the cherries
  const groups: P2[] = [];
  for (const [x, z] of spots(0.9)) {
    const line = lines(x);
    if (z < line.closed || z > line.young) continue;
    const gap = B.group.gap[0] + (B.group.gap[1] - B.group.gap[0]) * share(z, line.closed, line.young);
    const fits = (a: number, b: number) => grows(a, b) && !shaded(a, b, CROWN.cane) && !before(a, b) && off(groups, a, b, gap) && off(valley, a, b, B.group.valley);
    if (!fits(x, z)) continue;
    const n = rng.int(...B.group.canes);
    // (where there is no room for a large group a small one may still stand)
    for (const size of n > 3 ? [n, 3] : [3]) {
      const canes = bunch(rng, size).map(([a, b]): P2 => [mm(x + a), mm(z + b)]);
      if (!canes.length || !canes.every(([a, b]) => fits(a, b))) continue;
      for (const [a, b] of canes) P.decor('bamboo', a, b, { scale: rng.range(...B.group.scale), seed: rng.int(1, 1 << 30), yaw: turned(), tag: 'cane' });
      groups.push(...canes);
      break;
    }
  }

  // --- the young canes, one by one or in pairs
  const young: P2[] = [];
  for (const [x, z] of spots(0.8)) {
    const line = lines(x);
    if (z < line.young) continue;
    const apart = B.young.apart[0] + (B.young.apart[1] - B.young.apart[0]) * share(z, line.young, S.z1);
    const fits = (a: number, b: number) => grows(a, b) && !shaded(a, b, CROWN.young) && !before(a, b) && off(young, a, b, apart) && off(groups, a, b, B.young.least) && off(valley, a, b, B.young.least);
    if (!fits(x, z)) continue;
    const canes: P2[] = [[x, z]];
    if (rng.chance(B.young.pairs)) {
      const a = turned(), m = rng.range(0.36, 0.47), twin: P2 = [mm(x + Math.sin(a) * m), mm(z + Math.cos(a) * m)];
      if (fits(...twin)) canes.push(twin);
    }
    for (const [a, b] of canes) P.decor('bamboo', a, b, { scale: rng.range(...B.young.scale), seed: rng.int(1, 1 << 30), yaw: turned(), tag: YOUNG_CANE });
    young.push(...canes);
  }

  // --- a thicket hides whoever stands in it: where its canes are gone it goes too (the validator's measure, one cane to 16 m² in it or within 2 m; young canes hide nobody)
  const tall = [...valley.filter(([x, z]) => !shaded(x, z, CROWN.cane)), ...groups];
  for (const { kind, dense, box: b } of ctx.ground.zones) {
    const [x, z] = middle(b);
    if (kind !== 'thicket' || dense || !inside(x, z)) continue;
    const n = tall.filter(([a, c]) => a >= b.min.x - 2 && a <= b.max.x + 2 && c >= b.min.z - 2 && c <= b.max.z + 2).length;
    if (n * 16 < (b.max.x - b.min.x) * (b.max.z - b.min.z)) P.clear(x - 0.01, z - 0.01, x + 0.01, z + 0.01, { trees: false, undergrowth: false, zones: true });
  }

  // --- ferns and shrubs between them, and a shrub wherever nothing else would stand
  const plants: P2[] = [], shrubs: P2[] = [], canes = [...valley, ...groups, ...young];
  // (first the tall grass he can crouch in: no trunk, cane or water in it, and off the path)
  const H = B.hide, ring = [-1, -0.5, 0, 0.5, 1], inGrass = (x: number, z: number, [a, b]: P2, m: number) => Math.abs(x - a) < H.half + m && Math.abs(z - b) < H.half + m;
  let hide: P2 | null = null;
  for (let a = -H.within; a <= H.within; a += 0.1) for (let b = -H.within; b <= H.within; b += 0.1) {
    const q: P2 = [mm(H.at[0] + a), mm(H.at[1] + b)];
    if (Math.hypot(a, b) > H.within || (hide && Math.hypot(a, b) >= dist(hide[0], hide[1], H.at))) continue;
    if (ring.some((i) => ring.some((j) => { const x = q[0] + i * H.half, z = q[1] + j * H.half; return way(x, z) < H.off || g.slope(x, z) >= B.slope || g.wet(x, z, 0.2); }))) continue;
    if (canes.some(([x, z]) => inGrass(x, z, q, 0.2)) || solids.some((s) => { const [x, z] = middle(s.box); return s.box.max.y > P.hf.height(x, z) + 0.3 && inGrass(x, z, q, (s.box.max.x - s.box.min.x) / 2 + 0.2); })
      || P.out.solids.some((s) => { const [x, z] = middle(s.box); return s.tag === 'trunk' && inGrass(x, z, q, (s.box.max.x - s.box.min.x) / 2 + 0.2); })) continue;
    hide = q;
  }
  if (hide) {
    const [x, z] = hide, y = P.range(x - H.half, z - H.half, x + H.half, z + H.half);
    P.out.zones.push({ kind: 'grass', box: box3(x - H.half, y.min - 0.05, z - H.half, x + H.half, y.max + H.high, z + H.half), tag: 'sakura-maze' });
  }
  const plant = (x: number, z: number, shrub: boolean) => {
    const size = rng.range(...B.under.scale), scale = shrub ? Math.min(size, way(x, z) / B.under.clear) : size;
    if (scale < B.under.scale[0] || !grows(x, z) || !off(canes, x, z, 0.5) || (hide && inGrass(x, z, hide, 0.4))) return;
    P.decor('grass', x, z, { scale, seed: rng.int(1, 1 << 30), yaw: turned(), tag: shrub ? 'shrub' : 'fern' });
    plants.push([x, z]);
    if (shrub) shrubs.push([x, z]);
  };
  for (const [x, z] of spots(B.under.step)) if (z >= lines(x).closed && off(plants, x, z, B.under.space)) plant(x, z, rng.chance(B.under.shrubs));
  for (let x: number = S.x0; x < S.x1; x += 0.5) for (let z: number = S.z0; z < S.z1; z += 0.5) {
    if (inside(x, z) && off(shrubs, x, z, B.under.reach) && off(canes, x, z, B.under.reach) && crowns.every((c) => dist(x, z, c) >= B.under.reach)) plant(x, z, true);
  }
}

/** The canes `clearCrowns` dropped from a level, as they stood (for the tests and the report) */
export const CROWNS_CLEARED = new WeakMap<Level, Decor[]>();

/** The woods behind the bandit camp keep their canes for now: the user wanted that wood DENSE ("more densely wooded"), and its canes stand between its cherries by design. It needs a planting of its own */
export const spared = (x: number, z: number): boolean => { const { x0, z0, x1, z1 } = CAMP_WOODS.box; return CAMP_WOODS_ON.on && x >= x0 && x <= x1 && z >= z0 && z <= z1; };

/** No cane inside a cherry's crown: where the two collide the cane goes, never the tree. Call it LAST, when everything is planted. Every other piece keeps its number */
export function clearCrowns(level: Level): void {
  const CELL = 8, crowns = new Map<string, Decor[]>(), key = (a: number, b: number) => `${a},${b}`;
  for (const d of level.decor) {
    if (d.kind !== 'blossom') continue;
    const r = CROWN.radius * d.scale + CROWN.cane;
    for (let a = Math.floor((d.pos.x - r) / CELL); a <= Math.floor((d.pos.x + r) / CELL); a++) for (let b = Math.floor((d.pos.z - r) / CELL); b <= Math.floor((d.pos.z + r) / CELL); b++) {
      const list = crowns.get(key(a, b));
      if (list) list.push(d);
      else crowns.set(key(a, b), [d]);
    }
  }
  const dropped: Decor[] = [];
  level.decor = level.decor.filter((d) => {
    if (d.kind !== 'bamboo' || spared(d.pos.x, d.pos.z)) return true;
    const more = d.tag === YOUNG_CANE ? CROWN.young : CROWN.cane, near = crowns.get(key(Math.floor(d.pos.x / CELL), Math.floor(d.pos.z / CELL))) ?? [];
    if (!near.some((t) => Math.hypot(t.pos.x - d.pos.x, t.pos.z - d.pos.z) < CROWN.radius * t.scale + more)) return true;
    dropped.push(d);
    return false;
  });
  CROWNS_CLEARED.set(level, dropped);
}
