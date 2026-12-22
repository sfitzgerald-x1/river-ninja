// THE SUMMER WOOD (leg 2; the user: "I want the tree density thicker here too, to force you along the road to face the enemies",
// then "this whole region should really be a summer forrest maze with bandit and ninja camps"). The right bank from the red gate's
// landing to the arched bridge: green trees from the river to the hill, slow undergrowth between them, and the road winding through.
//
// ONE RECIPE with the far bank's autumn wood (farBank.ts, the same trees, gaps and slow ground), in green: a tree every 2.4 m or
// more, 1.6 m bark to bark, trunks nobody stands on or climbs; ferns beside the road, so the way ahead reads; dense growth
// (`Zone.dense`) everywhere off the road. The road is TOWN_ROAD (summerRoad.ts); the wood keeps off it.
import type { Level } from '../../core/contract';
import { box3, Rng } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { TRUNK_COLUMN_HEIGHT, trunkBaseRadius } from '../trunks';
import { Parts } from './kit';
import { feet } from './leg2';
import { TOWN_ROAD } from './summerRoad';
import type { JourneyCtx, LegStructures } from './types';

/** Off: the right bank as it is (the village's own switch is SUMMER_TOWN_ON; the wood needs the village) */
export const SUMMER_WOOD_ON = { on: false };

export const SUMMER_WOOD = {
  z0: -12,
  z1: 136,
  /** the hill's foot: [z, x], the wood grows from here ... */
  hill: [[-12, -58], [8, -56], [14, -52], [30, -54], [46, -59], [60, -59.5], [72, -63.5], [84, -65.5], [96, -67.5], [108, -67.5], [120, -69.5], [132, -71.5], [136, -71.5]],
  /** ... to this far from the water (the slow growth goes on 3 m over it: without that, the shore was a free way past every camp) */
  bank: 0.6,
  /** clearings [x, z, radius]: the three camps, the two shrines */
  clear: [[-44, 54, 5.5], [-42.5, 87, 5.5], [-60, 131.5, 5], [-58.5, 115.5, 4], [-24.5, -4, 4]],
  /** THE CAMPS on the road's long lanes, one fight each, out of each other's sight: bandits, bandits, and three reds before the bridge.
   *  Groups 210, 211, 212 (`late` in leg4.ts); an id is never used again */
  camps: [
    { key: 'wood camp 1', of: 'bandit', fire: [-44.3, 50.3], who: [[2040, -47, 51], [2041, -41.6, 50.6], [2042, -44, 57.4]] },
    { key: 'wood camp 2', of: 'bandit', fire: [-44.5, 87.2], who: [[2043, -44.4, 84.2], [2044, -44.6, 90.2], [2045, -46.6, 87.2]] },
    { key: 'bridge guard', of: 'blade', fire: [-61.9, 127.9], who: [[2046, -63.5, 131], [2047, -62.7, 134], [2048, -55, 132.8]] },
  ],
  /** the open bank before the bridge */
  view: { x0: -63, x1: -46, z0: 121 },
  /** the way to the falls camp, off the first bend: open ground, a narrower path */
  falls: [[-34, 1], [-46, -3], [-58, -10], [-66, -20]],
  /** THE REED BEDS [z0, z1] across the river, from the wood to the town's wall: without them, wading up the middle passed every camp */
  reeds: { beds: [[94, 106], [109, 120]], cell: 1.1 },
  /** the slow shallows, shown (World Art 2): waist-high tufts, staggered from the bank out to where the slow growth ends, the water in
   *  sight between them, no gap wide enough to look like a safe lane */
  fringe: { out: 3.4, cell: 1.25, scale: [0.65, 0.95] },
  tree: { space: 2.4, gap: 1.6, road: 2.8, water: 1.6, slope: 45, scale: [1.25, 1.65] },
  under: { cell: 1.5, road: 2.2, low: 4.6 },
  /** a slow box's top over the highest ground under it, and over any rock in it */
  top: { ground: 8, rock: 4.4 },
} as const;

/** THE SLOW BOXES [x0, z0, x1, z1], overlapping on purpose (the growth's depth counts inside each box alone). Chosen greedily over a
 *  1 m grid of the wood: every cell stands 2.5 m deep in one of them, or as deep as the wood is there. */
export const SUMMER_WOOD_DENSE: readonly (readonly [number, number, number, number])[] = [
  [-62, 22, -31, 48], [-73, 73, -50, 96], [-31, 1, -12, 17], [-61, 0, -44, 48], [-54, 102, -41, 121], [-20, -13, -12, 25], [-49, 60, -26, 69],
  [-48, -13, -32, -6], [-74, 78, -66, 136], [-39, 57, -30, 78], [-71, 67, -57, 99], [-61, -3, -50, 53], [-62, 23, -28, 40], [-35, 4, -12, 16],
  [-35, 55, -24, 64], [-73, 74, -49, 95], [-20, -13, -14, 36], [-49, 100, -39, 115], [-43, 60, -28, 73], [-44, -13, -33, -4], [-78, 119, -63, 127],
  [-23, 0, -12, 21], [-62, 18, -39, 48], [-40, 21, -34, 50], [-62, 25, -26, 34], [-27, -13, -12, -9], [-53, 60, -25, 66], [-38, 56, -33, 83],
  [-78, 114, -65, 130], [-73, 72, -52, 97], [-56, 103, -39, 112], [-61, -2, -48, 50], [-37, 6, -12, 14], [-73, 75, -47, 83], [-61, -5, -53, 54],
  [-23, 38, -17, 47], [-62, 22, -30, 46], [-69, 60, -59, 100], [-21, 32, -15, 42], [-41, 59, -29, 75], [-53, -13, -32, -9], [-25, 44, -19, 52],
  [-21, -2, -12, 25], [-61, 14, -42, 48], [-72, 70, -55, 98], [-76, 90, -62, 103], [-59, 106, -39, 111], [-29, 52, -22, 59], [-65, 0, -42, 5],
  [-41, -13, -34, -3], [-52, 59, -47, 67], [-26, 1, -12, 19], [-46, 98, -42, 126], [-73, 77, -45, 82], [-26, 47, -20, 54], [-61, -6, -55, 56],
  [-44, 96, -38, 107], [-38, 7, -12, 13], [-45, 60, -27, 71], [-62, 20, -36, 48], [-62, 24, -27, 37], [-32, 54, -23, 62], [-24, 41, -18, 49],
  [-68, 44, -65, 109], [-23, -13, -12, -8], [-63, -1, -45, 12], [-70, 64, -58, 99], [-65, 0, -43, 8], [-73, 74, -48, 85], [-63, 26, -25, 31],
  [-75, 89, -48, 94], [-41, 21, -33, 49], [-51, -13, -32, -8], [-29, 1, -12, 18], [-32, 2, -12, 17], [-51, 60, -26, 68], [-27, 50, -21, 57],
  [-51, 101, -40, 119], [-22, 36, -16, 44], [-63, 26, -57, 59], [-68, 44, -61, 102], [-46, -13, -33, -5], [-69, 60, -63, 104], [-62, 23, -29, 42],
  [-61, -8, -58, 63], [-61, 16, -41, 48], [-22, 0, -12, 23], [-36, 5, -12, 15], [-60, 107, -39, 111], [-58, 105, -39, 111], [-21, -13, -12, -6],
  [-40, 58, -30, 76], [-42, 94, -37, 100], [-61, -4, -51, 53], [-38, 56, -31, 80], [-47, 60, -27, 70], [-30, 0, -26, 17], [-61, 12, -43, 48],
  [-78, 118, -64, 128], [-47, 99, -39, 115], [-61, -7, -56, 57], [-38, -13, -35, -2], [-45, 97, -38, 107], [-80, 133, -65, 136],
  [-54, -13, -32, -10], [-55, 118, -41, 121], [-74, 78, -44, 81], [-62, 18, -49, 51], [-67, 41, -54, 55], [-28, 51, -21, 57], [-72, 69, -64, 105],
  [-30, 53, -22, 59], [-66, 38, -60, 101], [-66, 38, -47, 49], [-40, 92, -37, 100], [-66, 38, -52, 54], [-73, 76, -46, 82], [-43, 95, -37, 100],
  [-33, 3, -12, 16], [-72, 69, -56, 98], [-57, 104, -39, 111], [-72, 71, -54, 97], [-61, 17, -40, 48], [-44, 60, -28, 72], [-41, 22, -32, 49],
  [-62, 19, -38, 48], [-55, 103, -39, 113], [-49, -13, -32, -7], [-42, 60, -29, 74], [-24, 1, -12, 20], [-20, -13, -13, 31], [-41, 93, -37, 100],
  [-38, 56, -32, 82], [-37, 56, -33, 85], [-46, 98, -40, 119],
];

type XZ = readonly [number, number];
const segD = (x: number, z: number, p: readonly XZ[]) => {
  let d = Infinity;
  for (let i = 1; i < p.length; i++) {
    const [ax, az] = p[i - 1];
    const [ex, ez] = [p[i][0] - ax, p[i][1] - az];
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
    d = Math.min(d, Math.hypot(ax + ex * t - x, az + ez * t - z));
  }
  return d;
};
const r3 = (v: number) => Math.round(v * 1000) / 1000;
/** the road outside the wall */
const OUTSIDE = TOWN_ROAD.slice(0, TOWN_ROAD.findIndex(([x, z]) => x > -37.9 && z > 130) + 1);

export function woodAt(x: number, z: number): boolean {
  const W = SUMMER_WOOD;
  if (z < W.z0 || z > W.z1) return false;
  let k = 1;
  while (k < W.hill.length - 1 && W.hill[k][0] < z) k++;
  const [a, b] = [W.hill[k - 1], W.hill[k]];
  if (x < a[1] + ((b[1] - a[1]) * (z - a[0])) / (b[0] - a[0])) return false;
  if (x > W.view.x0 && x < W.view.x1 && z > W.view.z0) return false;
  if (segD(x, z, W.falls) < 2) return false;
  return !W.clear.some(([cx, cz, r]) => Math.hypot(x - cx, z - cz) < r);
}

/** The wood and its camps, a late structure of its own (after the village: `town` is what that has built). */
export function journeySummerWood(ctx: JourneyCtx, town: LegStructures): LegStructures {
  const W = SUMMER_WOOD;
  const P = new Parts(ctx.terrain, 2, 0);
  const th = (x: number, z: number) => P.hf.height(x, z);
  const phys = new PhysicsWorld({ name: 'summer-wood', terrain: ctx.terrain, solids: [], zones: [], rivers: [...ctx.ground.rivers] } as unknown as Level);
  // (the right bank: the river's wet side is the wood's end)
  const river = ctx.ground.rivers.flatMap((r) => (r.widths[0] >= 8 ? r.points.map((p, k) => [p.x, p.y, r.widths[k] / 2] as const) : [])).filter(([x, z]) => x > -75 && x < 10 && z > -20 && z < 170).sort((a, b) => a[1] - b[1]);
  const shore = (z: number) => {
    let i = 1;
    while (i < river.length - 1 && river[i][1] < z) i++;
    const [a, b] = [river[i - 1], river[i]];
    const t = Math.max(0, Math.min(1, (z - a[1]) / (b[1] - a[1] || 1)));
    return a[0] - a[2] + (b[0] - b[2] - a[0] + a[2]) * t;
  };
  const grows = (x: number, z: number) => woodAt(x, z) && x < shore(z) - W.bank;
  const wet = (x: number, z: number, m: number) => [[0, 0], [m, 0], [-m, 0], [0, m], [0, -m]].some(([dx, dz]) => !!phys.waterAt(x + dx, z + dz));
  const off = (x: number, z: number) => segD(x, z, OUTSIDE);
  const slope = (x: number, z: number) => (Math.atan(Math.hypot(th(x + 1, z) - th(x - 1, z), th(x, z + 1) - th(x, z - 1)) / 2) * 180) / Math.PI;
  const solids = [...ctx.ground.solids, ...town.solids].filter((s) => s.box.max.x > -95 && s.box.min.x < -10 && s.box.max.z > 0 && s.box.min.z < 150);

  // ---- the trees: thrown over the plan alone, in an order drawn from the seed; then each is kept or dropped on its own ground
  const rng = new Rng((Math.imul(ctx.seed, 73856093) ^ 0x50a3e) >>> 0 || 1);
  const throws: { x: number; z: number; k: number; seed: number; b: number }[] = [];
  for (let z = W.z0; z < W.z1; z += 0.9)
    for (let x = -73; x < -10; x += 0.9) {
      const t = { x: r3(x + rng.range(0, 0.9)), z: r3(z + rng.range(0, 0.9)), k: rng.next(), seed: rng.int(1, 1 << 30), b: rng.next() };
      if (grows(t.x, t.z) && off(t.x, t.z) > W.tree.road) throws.push(t);
    }
  throws.sort((p, q) => p.k - q.k);
  const kept: [number, number, number][] = [];
  for (const t of throws) {
    const { x, z } = t;
    const scale = r3(W.tree.scale[0] + (W.tree.scale[1] - W.tree.scale[0]) * t.b);
    let seed = t.seed; // (two of World Art's six maples: fewer kinds, fewer draws)
    while (((Math.imul(seed ^ (seed >>> 16), 0x45d9f3b) >>> 0) >>> 7) % 6 >= 2) seed++;
    const r = trunkBaseRadius('maple', scale, seed) as number;
    if (kept.some((q) => Math.hypot(q[0] - x, q[1] - z) < Math.max(W.tree.space, q[2] + r + W.tree.gap + 0.05))) continue;
    kept.push([x, z, r]);
    if (slope(x, z) > W.tree.slope || wet(x, z, W.tree.water)) continue;
    if (solids.some((s) => Math.max(s.box.min.x - x, x - s.box.max.x, s.box.min.z - z, z - s.box.max.z) < W.tree.gap + r)) continue;
    const y = th(x, z);
    P.decor('maple', x, z, { y, scale, seed, yaw: r3(t.b * Math.PI * 2), tag: 'summer' });
    Object.assign(P.solid(box3(x - r, y - 0.6, z - r, x + r, y + TRUNK_COLUMN_HEIGHT, z + r), 'wood', { tag: 'trunk', shape: 'cylinder' }), { climbable: false, slideTop: true });
  }

  // ---- the undergrowth (drawn only): bushes and ferns; beside the road ferns alone, so the way ahead reads
  const C = W.under.cell;
  for (let j = Math.floor(W.z0 / C); j * C < W.z1; j++)
    for (let i = Math.floor(-73 / C); i * C < -10; i++) {
      const q = new Rng((Math.imul(ctx.seed, 73856093) ^ Math.imul(i * 7 + 7919, 19349663) ^ Math.imul(j, 83492791)) >>> 0 || 1);
      const x = r3((i + q.next()) * C);
      const z = r3((j + q.next()) * C);
      const d = off(x, z);
      if (!grows(x, z) || d < W.under.road || slope(x, z) > 45 || wet(x, z, 0.5)) continue;
      if (solids.some((s) => x > s.box.min.x - 0.4 && x < s.box.max.x + 0.4 && z > s.box.min.z - 0.4 && z < s.box.max.z + 0.4)) continue;
      const k = d < W.under.low ? 1 : q.next();
      P.decor('grass', x, z, { yaw: r3(q.range(0, Math.PI * 2)), scale: r3(k < 0.5 ? q.range(0.8, 1.25) : q.range(0.7, 1.1)), tag: k < 0.5 ? 'bush' : 'fern' });
    }

  // ---- the reed beds, and the path to the falls
  const beds = W.reeds.beds.map(([z0, z1]) => {
    const [a, b] = [Math.min(shore(z0), shore(z1)) - 0.5, Math.max(...river.filter(([, z]) => z > z0 - 6 && z < z1 + 6).map(([x, , half]) => x + half)) + 1];
    for (let j = 0; z0 + j * W.reeds.cell < z1; j++)
      for (let i = 0; a + i * W.reeds.cell < b; i++) {
        const q = new Rng((Math.imul(ctx.seed, 73856093) ^ Math.imul(i * 7 + 104729, 19349663) ^ Math.imul(j + Math.round(z0), 83492791)) >>> 0 || 1);
        const [x, z] = [r3(a + (i + q.next()) * W.reeds.cell), r3(z0 + (j + q.next()) * W.reeds.cell)];
        if (phys.waterAt(x, z)) P.decor('reeds', x, z, { yaw: r3(q.range(0, Math.PI * 2)), scale: r3(q.range(1.4, 2)), tag: 'summer-reeds' });
      }
    return [Math.floor(a), z0, Math.ceil(b), z1] as const;
  });
  const Q = W.fringe;
  for (let j = 0; W.z0 + j * Q.cell < W.view.z0; j++)
    for (let i = 0; i * Q.cell < Q.out; i++) {
      const q = new Rng((Math.imul(ctx.seed, 73856093) ^ Math.imul(i * 7 + 15485863, 19349663) ^ Math.imul(j, 83492791)) >>> 0 || 1);
      const z = r3(W.z0 + (j + q.next()) * Q.cell);
      const x = r3(shore(z) + (i + (j % 2 ? 0.5 : 0) + q.range(0, 0.6)) * Q.cell);
      const free = W.clear.some(([cx, cz, r]) => Math.hypot(x - cx, z - cz) < r + 0.7) || off(x, z) < 2.6; // (as the slow boxes keep off)
      if (free || x > shore(z) + Q.out || !phys.waterAt(x, z) || beds.some(([, z0, , z1]) => z > z0 && z < z1)) continue;
      P.decor('reeds', x, z, { yaw: r3(q.range(0, Math.PI * 2)), scale: r3(q.range(Q.scale[0], Q.scale[1])), tag: 'summer-reeds' });
    }
  P.out.paths.push({ id: 'falls-trail', points: W.falls.map(([x, z]) => ({ x, y: r3(th(x, z)), z })), width: 2.4, surface: 'earth' });

  // ---- the slow ground
  const rocks = solids.filter((s) => s.material === 'rock' && s.tag !== 'stepping-stone');
  for (const [x0, z0, x1, z1] of [...SUMMER_WOOD_DENSE, ...beds]) {
    const g = P.range(x0, z0, x1, z1);
    const top = rocks.reduce((m, s) => (s.box.max.x > x0 - 1 && s.box.min.x < x1 + 1 && s.box.max.z > z0 - 1 && s.box.min.z < z1 + 1 ? Math.max(m, s.box.max.y + W.top.rock) : m), g.max + W.top.ground);
    P.out.zones.push({ kind: 'thicket', box: box3(x0, r3(g.min - 1), z0, x1, r3(top), z1), tag: 'summer-wood', dense: true });
  }

  // ---- the camps: a fire, and everyone facing it but the last, who watches the road he comes by
  for (const c of W.camps) {
    const [fx, fz] = c.fire;
    P.decor('campfire', fx, fz, { scale: 0.9 });
    P.out.squads.push({
      key: c.key,
      members: c.who.map(([id, x, z], k) => ({ id, kind: 'ninja' as const, class: c.of, pos: feet(th, x, z), yaw: k < 2 ? Math.atan2(fx - x, fz - z) : Math.PI })),
    });
  }
  return P.out;
}
