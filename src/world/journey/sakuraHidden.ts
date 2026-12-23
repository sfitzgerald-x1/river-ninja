// THE HIDDEN PATH TO THE FIRST SHURIKEN (the user, 2026-12-23: "Make a path between the two trees over the fire, this will lead to a small clearing with a shuriken
// upgrade that is guarded by a white ninja that chases you"; "he should chase me all the way into the camp"; "well masked from the wall, like dense trees on the
// side to make sure this is the only way to see this"). Behind the fire of the watchtower camp a trodden path goes in between two cherries, bends once and opens into
// a round clearing: the white stands before the find at its far end, in plain sight.
//  It is planted AFTER the maze's own wood, with dice of its own: it takes away what stands on its ground and adds its trees, and no other tree of the maze moves.
import type { Growth, Level, Solid } from '../../core/contract';
import { box3, Rng } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import type { Parts } from './kit';
import { smoothWay } from './smoothWay';

export const SAKURA_HIDDEN_ON = { on: false };

type P2 = readonly [number, number];
export const SAKURA_HIDDEN = {
  /** the two trees behind the fire, as the user photographed them: they stand on every seed, their crowns over the way in */
  gate: [[45.9, -70.3], [46.1, -66.8]] as P2[],
  /** two that close the wedge between the clearing and the camp's fence, where the wood's own spacing finds no room: without them he who slips along the inside of the fence sees in */
  fence: [[43.7, -79.6, 1.2], [46.3, -78.1, 1.2], [41.9, -81.6, 1.05, true], [40.4, -83.3, 1.2], [38.5, -85, 1.25], [43.75, -77.1, 1.3]] as readonly (readonly [number, number, number, boolean?])[],
  /** standing stones that shut the slits between those trunks, x, z, radius: the crowns begin 1.4 m up, and tall shrubs are not drawn so near the maze's path. Each touches its neighbours */
  stones: { at: [[43.1, -80.27, 0.42], [42.76, -80.64, 0.42], [42.43, -81.01, 0.42], [39.75, -83.88, 0.42], [39.32, -84.27, 0.42], [38.92, -84.63, 0.45], [37.75, -85.2, 0.45]] as readonly (readonly [number, number, number])[], high: 2.6 },
  /** (no farther north: on seeds 5 and 11 the rock's foot lies at z -67.8) */
  way: [[48.6, -69], [46.8, -68.5], [45.2, -68.5], [43.2, -68.8], [40.8, -69.1], [38.4, -69.2], [36.5, -70], [35.6, -71.4], [35.5, -72.4]] as P2[],
  /** the runner's way on from the path's mouth, round the fire and the cart to just before the camp's opening, from there inward: the white leads him along it (the Mechanics Lead cfbbd7fd). It has no
   *  width, so it is not drawn: a worn trail through the camp to the two trees would give the place away */
  out: [[51.8, -74.6], [49, -74.4], [48.4, -71.6]] as P2[],
  /** the worn earth, and how far from its middle nothing stands */
  width: 1.8,
  bare: 1.5,
  /** the clearing: x, z, radius (7.5: he appears 4.5 to 7.5 m from the player and lands before him, the boss coder) */
  clearing: [35.5, -76.6, 7.5] as readonly [number, number, number],
  /** the find on its stone at the far end, and the white before it, his face to the way in */
  find: { id: 701, at: [35.5, -81.6] as P2, side: 0.5, high: 0.5 },
  /** HE IS THE ONE EXCEPTION to "a waiting white looks and listens" (main #644), by decision (the Mechanics Lead c775e34c; `guardOnly` at his spawn): only a step into his
   *  circle (`trigger`) or a hit wakes him. That rule is there so that nobody runs past a white unnoticed; nobody can get past this one, for whoever takes the find
   *  stands in his circle. The way was built so that he is seen only as you step in, and the user called him great like this (version 8) */
  white: { id: 2510, group: 344, at: [35.5, -79.9] as P2, face: [35.5, -70] as P2 },
  /** his circle reaches to the bend, where the player first sees him: he must wake before he can be struck from the path (the boss coder) */
  trigger: { at: [35.5, -76.2] as P2, radius: 8.5 },
  /** where he pursues, x0, z0, x1, z1: the path, the clearing and the camp round the tower, never past the palisade onto the maze's path (the captain). Each overlaps the next; the
   *  palisade's inner face runs from z -83.8 at x 42 to -78.3 at x 52, its opening is at (54, -77); to the north they end at the foot of the rock */
  area: [[25, -84.4, 38.5, -64], [37, -78, 47, -64], [45, -75.8, 66, -63]] as readonly (readonly [number, number, number, number])[],
  /** the wood round it: where it may stand, the cherries (closer than the maze's 3.15 m, and still 1.2 m from bark to bark), and two staggered rows of tall shrubs round the clearing, for at chest
   *  height the crowns hide nothing. `wall`: m from a trunk's middle to the middle of the King's wall, as everywhere in the maze: nothing to push off from beside it. Near a marked path the shrubs are not drawn (1.8 x their scale from its edge: the woods artist), so they stand round the clearing and not along the way */
  wood: { x0: 26, x1: 47.8, z0: -91, z1: -63.5, space: 2.2, bark: 1.2, scale: [1, 1.25] as P2, path: 1.45, ring: 0.7, foot: 8.5, slope: 35, trail: 2.6, camp: 0.7, wall: 4 },
  hedge: { rows: [1.0, 2.3], step: 1.15, scale: [2.3, 2.6] as P2, mouth: 2.1 },
  under: { step: 1.25, scale: [1.6, 2.5] as P2, ring: 0.5, path: 0.5 },
  /** a shrub is not drawn at all within 1.8 x its scale of a worn path's edge (grove.ts): there it is planted as big as it may be, down to `least`; and towards the camp, where there must be no gap,
   *  they stand closer: x0, z0, x1, z1 */
  shrub: { clear: 1.85, least: 0.6, close: [39.5, -80, 47.8, -69.4] as const, step: 0.8 },
} as const;
const H = SAKURA_HIDDEN;

const segD = (x: number, z: number, a: P2, b: P2): number => {
  const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
};
/** the path as it is walked */
export const hiddenWay = (): P2[] => smoothWay(H.way, { radius: 2.2 });
const wayD = (way: readonly P2[], x: number, z: number) => way.reduce((m, p, i) => (i ? Math.min(m, segD(x, z, way[i - 1], p)) : m), Infinity);
const ringD = (x: number, z: number) => Math.hypot(x - H.clearing[0], z - H.clearing[1]) - H.clearing[2];

export interface HiddenGround {
  seed: number;
  /** degrees */
  slope(x: number, z: number): number;
  /** m from the maze's own trail, side paths and clearings (their edges) */
  edge(x: number, z: number): number;
  /** m from the edge of the maze's worn paths alone */
  worn(x: number, z: number): number;
  /** m to the nearest piece of the watchtower camp, and to the King's wall's middle line */
  watch(x: number, z: number): number;
  wall(x: number, z: number): number;
  /** m to the nearest of the valley's own rocks */
  rock(x: number, z: number): number;
  /** would its crown hide the tower from the path? */
  hidesTower(x: number, z: number): boolean;
  /** half a trunk */
  trunk(trail: boolean, scale: number, seed: number): number;
}

/** Plants it: call once, after the last of the maze's own pieces */
export function plantHidden(P: Parts, g: HiddenGround): void {
  const way = hiddenWay(), rng = new Rng(g.seed * 6143 + 701), h = (x: number, z: number) => P.hf.height(x, z), mm = (v: number) => Math.round(v * 1000) / 1000;
  const W = H.wood, mid = (b: { min: { x: number; z: number }; max: { x: number; z: number } }): P2 => [(b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2];
  /** on the path or in the clearing, with `m` to spare */
  const open = (x: number, z: number, m: number) => wayD(way, x, z) < H.bare + m || ringD(x, z) < m;

  /** the strip between clearing and camp: the screen stands here, close up to the camp's open ground */
  const screens = (x: number, z: number) => x > 41.5 && x < W.x1 && z < -69.5 && z > -80;

  // --- its ground is cleared: of the maze's own trees and plants, and of whatever the valley had there
  const own = (tag?: string) => tag === 'sakura-trail' || tag === 'sakura-wall';
  const goes = new Set(P.out.decor.filter((d) => d.kind !== 'campfire' && d.kind !== 'stoneLantern' && ((own(d.tag) ? wayD(way, d.pos.x, d.pos.z) < W.path + 0.5 || ringD(d.pos.x, d.pos.z) < W.ring + 0.6
    // (the maze's own here face the camp and are bare below 3.7 m: they hide nothing, and stand in the screen's place)
    || screens(d.pos.x, d.pos.z) : open(d.pos.x, d.pos.z, 0.3))
    || (own(d.tag) && [...H.gate, ...H.fence].some(([x, z]) => Math.hypot(d.pos.x - x, d.pos.z - z) < W.space)))));
  P.out.decor = P.out.decor.filter((d) => !goes.has(d));
  const bare = new Set([...goes].filter((d) => own(d.tag)).map((d) => `${d.pos.x},${d.pos.z}`));
  P.out.solids = P.out.solids.filter((s) => { if (s.tag !== 'trunk') return true; const [x, z] = mid(s.box); return ![...bare].some((k) => { const [a, b] = k.split(',').map(Number); return Math.hypot(a - x, b - z) < 0.02; }); });
  for (const [x, z] of way) P.clear(x - 2.4, z - 2.4, x + 2.4, z + 2.4, { trees: true, undergrowth: true, zones: true, rocks: true, outcrops: true });
  for (let x = -8; x <= 8; x += 2) for (let z = -8; z <= 8; z += 2) if (Math.hypot(x, z) < H.clearing[2] + 1.6) P.clear(H.clearing[0] + x - 1.05, H.clearing[1] + z - 1.05, H.clearing[0] + x + 1.05, H.clearing[1] + z + 1.05, { trees: true, undergrowth: true, zones: true, rocks: true, outcrops: true });

  // --- the cherries: first the two he goes in between, then the wood that closes it off
  const stand: [number, number, number][] = P.out.solids.filter((s) => s.tag === 'trunk').map((s) => [...mid(s.box), (s.box.max.x - s.box.min.x) / 2]);
  const faces = (x: number, z: number) => {
    const near = way.reduce((p, q) => (Math.hypot(q[0] - x, q[1] - z) < Math.hypot(p[0] - x, p[1] - z) ? q : p));
    return ringD(x, z) < Math.hypot(near[0] - x, near[1] - z) ? Math.atan2(H.clearing[0] - x, H.clearing[1] - z) : Math.atan2(near[0] - x, near[1] - z);
  };
  const cherry = (px: number, pz: number, scale: number, trail: boolean, seed = rng.int(1, 1 << 30)) => {
    const [x, z] = [mm(px), mm(pz)], r = g.trunk(trail, scale, seed), y = h(x, z);
    P.decor('blossom', x, z, { y, scale, seed, yaw: faces(x, z), tag: trail ? 'sakura-trail' : 'sakura-wall' });
    Object.assign(P.solid(box3(x - r, y - 0.6, z - r, x + r, y + 1.8, z + r), 'wood', { tag: 'trunk', shape: 'cylinder' }), { climbable: false, slideTop: true });
    stand.push([x, z, r]);
  };
  for (const [x, z] of H.gate) cherry(x, z, 1.22, true);
  H.fence.forEach(([x, z, scale, slim = false], k) => cherry(x, z, scale, slim, g.seed * 31 + 71 + k));
  for (const [x, z, r] of H.stones.at) {
    Object.assign(P.solid(box3(x - r, h(x, z) - 0.6, z - r, x + r, h(x, z) + H.stones.high, z + r), 'rock', { tag: 'rock', shape: 'cylinder' }), { climbable: false, slideTop: true });
    stand.push([x, z, r]);
  }
  /** room for a trunk: on gentle ground at the valley's floor, and no gap beside it that would hold a body (a metre and more, or none) */
  const steep = (x: number, z: number, m: number) => Array.from({ length: 12 }, (_, k) => (k * Math.PI) / 6).some((a) => g.slope(x + Math.cos(a) * m, z + Math.sin(a) * m) > 50);
  const fits = (x: number, z: number, r: number) => x > W.x0 && x < W.x1 && z > W.z0 && z < W.z1 && h(x, z) < W.foot && g.slope(x, z) < W.slope && !steep(x, z, r + 0.6) && !steep(x, z, r + W.bark)
    && wayD(way, x, z) - r > W.path && ringD(x, z) - r > W.ring && g.edge(x, z) - r > (screens(x, z) ? W.camp : W.trail) && g.watch(x, z) - r > W.bark && g.rock(x, z) - r > W.bark && g.wall(x, z) > W.wall && !g.hidesTower(x, z)
    && stand.every(([a, b, q]) => { const d = Math.hypot(a - x, b - z); return d > W.space && d - q - r > W.bark; });
  /** on the rock's side of the path. Only there a tree by the path is one bare below 3.7 m, for the camera's sake: those on the camp's side carry blossom from 1.5 m up, for they are the screen */
  const north = (x: number, z: number) => z > way.reduce((p, q) => (Math.hypot(q[0] - x, q[1] - z) < Math.hypot(p[0] - x, p[1] - z) ? q : p))[1];
  const spots: [number, number, number][] = [];
  for (let x = W.x0; x < W.x1; x += 0.6) for (let z = W.z0; z < W.z1; z += 0.6) spots.push([x + rng.range(0, 0.6), z + rng.range(0, 0.6), rng.next()]);
  // (first the camp's side, whose screen may have no hole; then the nearest to the clearing, so the ring closes tight; the rest as the dice fall)
  const turn = ([x, z]: readonly [number, number, number]) => (screens(x, z) ? 0 : ringD(x, z) < 2.6 ? 1 : 2);
  spots.sort((a, b) => turn(a) - turn(b) || a[2] - b[2]);
  for (const [x, z] of spots) {
    const scale = rng.range(...W.scale), seed = rng.int(1, 1 << 30), trail = wayD(way, x, z) < 3 && ringD(x, z) > 2 && north(x, z);
    if (fits(x, z, g.trunk(trail, scale, seed))) cherry(x, z, scale, trail, seed);
  }

  // --- the undergrowth: the two rows round the clearing, then thick everywhere between the trunks (towards the camp only tall shrubs: his knees would show between low ones)
  const plant = (x: number, z: number, size: number, tag: 'shrub' | 'fern') => {
    if (!stand.every(([a, b, r]) => Math.hypot(a - x, b - z) > r + 0.15)) return;
    const seed = rng.int(1, 1 << 30), yaw = rng.range(0, Math.PI * 2), scale = tag === 'fern' ? size : Math.min(size, Math.min(g.worn(x, z), wayD(way, x, z) - H.width / 2) / H.shrub.clear);
    if (scale >= H.shrub.least) P.decor('grass', x, z, { scale, seed, yaw, tag });
  };
  const grows = (x: number, z: number) => h(x, z) < W.foot + 1 && g.slope(x, z) < 45 && g.wall(x, z) > 1.2 && g.edge(x, z) > 0.6 && g.watch(x, z) > 0.7;
  const [cx, cz, cr] = H.clearing;
  H.hedge.rows.forEach((out, row) => {
    const r = cr + out, n = Math.round((2 * Math.PI * r) / H.hedge.step);
    for (let k = 0; k < n; k++) {
      const a = ((k + (row % 2) / 2) * 2 * Math.PI) / n, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      if (wayD(way, x, z) > H.hedge.mouth && grows(x, z)) plant(x, z, rng.range(...H.hedge.scale), 'shrub');
    }
  });
  for (let x = W.x0; x < W.x1; x += H.under.step) for (let z = W.z0; z < W.z1; z += H.under.step) {
    const px = x + rng.range(0, H.under.step), pz = z + rng.range(0, H.under.step), mixed = rng.chance(0.7), wall = screens(px, pz), shrub = mixed || wall;
    if (wayD(way, px, pz) > H.width / 2 + H.under.path && ringD(px, pz) > H.under.ring && grows(px, pz)) plant(px, pz, wall ? rng.range(...H.hedge.scale) : shrub ? rng.range(...H.under.scale) : rng.range(0.9, 1.4), shrub ? 'shrub' : 'fern');
  }
  const [sx0, sz0, sx1, sz1] = H.shrub.close;
  for (let x = sx0; x < sx1; x += H.shrub.step) for (let z = sz0; z < sz1; z += H.shrub.step) {
    const px = x + rng.range(0, H.shrub.step), pz = z + rng.range(0, H.shrub.step), size = rng.range(...H.hedge.scale);
    if (wayD(way, px, pz) > H.width / 2 + H.under.path && ringD(px, pz) > H.under.ring && grows(px, pz)) plant(px, pz, size, 'shrub');
  }

  // --- the worn path, the find's stone, and the white before it
  P.out.paths.push({ id: 'sakura-hidden-out', width: 0, surface: 'earth', points: H.out.map(([x, z]) => ({ x, y: h(x, z), z })) });
  P.out.paths.push({ id: 'sakura-hidden', width: H.width, surface: 'earth', points: way.map(([x, z]) => ({ x, y: h(x, z), z })) });
  const [fx, fz] = H.find.at, f = H.find.side / 2, under = P.range(fx - f, fz - f, fx + f, fz + f);
  Object.assign(P.solid(box3(fx - f, under.min - 0.6, fz - f, fx + f, under.max + H.find.high, fz + f), 'rock', { tag: 'find-stone', group: H.white.group }), { climbable: false, slideTop: true });
  const [wx, wz] = H.white.at, [tx, tz] = H.trigger.at;
  P.out.squads.push({
    key: 'SM-hidden',
    members: [{ id: H.white.id, kind: 'ninja', class: 'phantom', pos: { x: wx, y: h(wx, wz), z: wz }, yaw: Math.atan2(H.white.face[0] - wx, H.white.face[1] - wz),
      ambush: { at: { x: tx, y: h(tx, tz), z: tz }, radius: H.trigger.radius, guardOnly: true, pursue: true, pursuePath: ['sakura-hidden-out', 'sakura-hidden'], pursueArea: H.area.map(([x0, z0, x1, z1]) => box3(x0, -5, z0, x1, 30, z1)) } }],
  });
}

/** What only the finished level can hold: no growth on the path and in the clearing, and the find on its stone */
export function finishHidden(level: Level, growth: Growth): void {
  const y = (x: number, z: number) => new PhysicsWorld(level).terrainHeight(x, z), [cx, cz, r] = H.clearing;
  growth.trails.push('sakura-hidden');
  growth.clearings!.push({ pos: { x: cx, y: y(cx, cz), z: cz }, radius: r });
  const stone: Solid | undefined = level.solids.find((s) => s.tag === 'find-stone' && Math.hypot((s.box.min.x + s.box.max.x) / 2 - H.find.at[0], (s.box.min.z + s.box.max.z) / 2 - H.find.at[1]) < 0.1);
  if (!stone) throw new Error('the hidden path: the stone its find lies on is not there');
  level.finds = [...(level.finds ?? []), { id: H.find.id, kind: 'shuriken', pos: { x: H.find.at[0], y: stone.box.max.y, z: H.find.at[1] } }];
}
