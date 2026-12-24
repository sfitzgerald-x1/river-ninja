// THE WOODS BEHIND THE BANDIT CAMP (the user, playing: "this region behind the bandit camp arena should be more densely
// wooded to encourage progression towards the gate"). The flat ground west of the Bandit King's fort runs on to a dead end
// and looked like a way on; it is now bamboo and cherry with undergrowth, dense growth to push through, and the stair to
// the gate is the one clear way.
//
// Planting only: no enemy, no ground change, nothing already there moved or cleared. Bamboo is drawn, never solid (his
// earlier ruling); a cherry's trunk is a round solid nobody can stand on. Applied last (`late`), so no id moves.
import type { Solid } from '../../core/contract';
import { box3, Rng } from '../../core/math';
import { trunkBaseRadius } from '../trunks';
import { denseCover } from './denseCover';
import { Parts } from './kit';
import type { JourneyCtx, LegStructures } from './types';

type P2 = readonly [number, number];
const mm = (v: number) => Math.round(v * 1000) / 1000;

/** the camp's woods on or off (one feature: off, the journey is as before it) */
export const CAMP_WOODS_ON = { on: true };

export const CAMP_WOODS = {
  box: { x0: -92, z0: -168, x1: -36, z1: -120.5 },
  /** the open ground kept beside the round rocks (solids 35, 36): their south-east corner of the box */
  open: { x: -44, z: -142 },
  rocks: { at: [-37.4, -133.8] as P2, clear: 4.6 },
  /** the stair's foot and landing, and the two watchmen's posts and patrol there: the growth's edge stays this far off
   *  (the Mechanics Lead: 8 m, so their fight is in the open and he cannot strike from cover and step back in) */
  watch: [[-38, -114], [-38, -119.5], [-36, -115], [-33, -110], [-28, -110], [-22, -110], [-12, -110]] as P2[],
  watchClear: 8.6,
  /** steeper ground than this is left to the hillside's own bamboo (degrees) */
  slope: 46,
  /** `footMax`: no cherry stands higher than this (y): its trunk's top, 1.8 m up, stays under the shelf beyond the King's seal */
  cherry: { space: 5.2, clear: 2.1, scale: [0.85, 1.25] as const, footMax: 14.4 },
  /** the shelf beyond the King's seal and its rock crest (World Terrain): ground over `y` in this rectangle. No trunk within `off` m plus its
   *  radius of it: a trunk beside a barrier is something to kick off */
  shelf: { x0: -92, x1: -46, z0: -130, z1: -104, y: 15, off: 3 },
  /** no trunk within this (m) plus its radius of a line that contains him: its slide-off top could shed him over the edge */
  contain: 3,
  /** canes: closer on the flat he sees, thinner toward the dead end */
  cane: { space: 1.45, far: 2.2, farX: -72, clear: 0.5, scale: [0.85, 1.3] as const },
  under: { step: 1.5, clear: 0.4 },
  /** the dense growth's boxes: m over their highest floor, the most their floor rises, how many at most */
  growth: { above: 8.8, rise: 5, max: 30, floorMax: 60 },
} as const;

/** metres from a line of points */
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

/** Is this point in the woods? (`slopeDeg`: the ground's slope there) */
export function inCampWoods(x: number, z: number, slopeDeg: number): boolean {
  const W = CAMP_WOODS;
  if (x < W.box.x0 || x > W.box.x1 || z < W.box.z0 || z > W.box.z1) return false;
  if (x > W.open.x && z > W.open.z) return false;
  if (slopeDeg >= W.slope || along(W.watch, x, z) < W.watchClear) return false;
  return Math.hypot(x - W.rocks.at[0], z - W.rocks.at[1]) >= W.rocks.clear;
}

/** is this point at least `m` metres from every one of these? */
export const farFrom = (list: readonly P2[], x: number, z: number, m: number): boolean => list.every(([a, b]) => Math.hypot(a - x, b - z) >= m);

/** jittered points over the woods' box, in a shuffled order, so no row shows */
export function woodPoints(rng: Rng, step: number): P2[] {
  const W = CAMP_WOODS, out: [number, number, number][] = [];
  for (let z = W.box.z0; z < W.box.z1; z += step) for (let x = W.box.x0; x < W.box.x1; x += step) out.push([x + rng.range(0, step), z + rng.range(0, step), rng.next()]);
  return out.sort((a, b) => a[2] - b[2]).map(([x, z]) => [x, z] as const);
}

/** The rules of this ground, for whatever is planted on it: these woods, or the campfire's in their place (campfire.ts). `stays`: which of
 *  the solids already there count */
export function campGround(ctx: JourneyCtx, P: Parts, stays: (s: Solid) => boolean = () => true) {
  const W = CAMP_WOODS;
  const h = (x: number, z: number) => P.hf.height(x, z);
  const slope = (x: number, z: number) => (Math.atan(Math.hypot(h(x + 1, z) - h(x - 1, z), h(x, z + 1) - h(x, z - 1)) / 2) * 180) / Math.PI;
  const inside = (x: number, z: number) => inCampWoods(x, z, slope(x, z));
  const solids = ctx.ground.solids.filter((s) => s.box.max.x > W.box.x0 - 4 && s.box.min.x < W.box.x1 + 4 && s.box.max.z > W.box.z0 - 4 && s.box.min.z < W.box.z1 + 4 && stays(s));
  const clearOf = (x: number, z: number, m: number) => solids.every((s) => Math.hypot(Math.max(s.box.min.x - x, 0, x - s.box.max.x), Math.max(s.box.min.z - z, 0, z - s.box.max.z)) > m);
  const { containD, grid: g } = ctx.info;
  /** m to the nearest line that contains him (the smallest value at the cell's four corners) */
  const toEdge = (x: number, z: number): number => {
    const c = Math.floor((x - g.originX) / g.cellSize), r = Math.floor((z - g.originZ) / g.cellSize);
    return Math.min(containD[r * g.cols + c], containD[r * g.cols + c + 1], containD[(r + 1) * g.cols + c], containD[(r + 1) * g.cols + c + 1]);
  };
  /** does the shelf's rock (or its crest) come within `m` metres? */
  const byShelf = (x: number, z: number, m: number): boolean => {
    const S = W.shelf;
    if (x < S.x0 - m || x > S.x1 + m || z < S.z0 - m || z > S.z1 + m) return false;
    for (let u = -m; u <= m; u += 0.5) for (let v = -m; v <= m; v += 0.5) {
      const [a, b] = [x + u, z + v];
      if (Math.hypot(u, v) <= m && a >= S.x0 && a <= S.x1 && b >= S.z0 && b <= S.z1 && h(a, b) > S.y) return true;
    }
    return false;
  };
  return { h, slope, inside, clearOf, toEdge, byShelf };
}

export function journeyCampWoods(ctx: JourneyCtx): LegStructures {
  const W = CAMP_WOODS;
  const P = new Parts(ctx.terrain, 1, 0);
  const { h, slope, inside, clearOf, toEdge, byShelf } = campGround(ctx, P);
  const rng = new Rng(ctx.seed * 6151 + 17);
  const points = (step: number): P2[] => woodPoints(rng, step);

  // the cherries, clear of one another and of every solid by more than a body
  const trunks: P2[] = [];
  for (const [px, pz] of points(1.2)) {
    // (to the millimetre, as the level stores them: a trunk's centre is its tree's exactly)
    const [x, z] = [mm(px), mm(pz)];
    if (!inside(x, z) || h(x, z) > W.cherry.footMax || byShelf(x, z, W.shelf.off + 1) || toEdge(x, z) < W.contain + 0.6 || !clearOf(x, z, W.cherry.clear) || !farFrom(trunks, x, z, W.cherry.space)) continue;
    const scale = rng.range(...W.cherry.scale);
    const seed = rng.int(1, 1 << 30);
    const r = mm(trunkBaseRadius('blossom', scale, seed) as number);
    const y = h(x, z);
    trunks.push([x, z]);
    P.decor('blossom', x, z, { y, scale, seed, yaw: rng.range(0, Math.PI * 2), tag: 'camp-woods' });
    // (its top is inside the drawn tree: never a place to stand or a hold — contract, `Solid.slideTop`)
    Object.assign(P.solid(box3(x - r, y - 0.6, z - r, x + r, y + 1.8, z + r), 'wood', { tag: 'trunk', shape: 'cylinder' }), { climbable: false, slideTop: true });
  }
  // the bamboo between them: drawn only
  const canes: P2[] = [];
  for (const [x, z] of points(0.8)) {
    if (!inside(x, z) || !clearOf(x, z, W.cane.clear) || !farFrom(trunks, x, z, 0.9) || !farFrom(canes, x, z, x > W.cane.farX ? W.cane.space : W.cane.far)) continue;
    canes.push([x, z]);
    P.decor('bamboo', x, z, { scale: rng.range(...W.cane.scale), seed: rng.int(1, 1 << 30), yaw: rng.range(0, Math.PI * 2), tag: 'cane' });
  }
  // the undergrowth
  for (const [x, z] of points(W.under.step)) {
    if (!inside(x, z) || !clearOf(x, z, W.under.clear)) continue;
    const shrub = rng.chance(0.55);
    P.decor('grass', x, z, { scale: shrub ? rng.range(1.5, 2.5) : rng.range(0.9, 1.4), seed: rng.int(1, 1 << 30), yaw: rng.range(0, Math.PI * 2), tag: shrub ? 'shrub' : 'fern' });
  }
  // the dense growth itself: a few large, overlapping boxes, 8 m high, so that it slows him wherever he stands in it and no jump
  // clears it (denseCover.ts). Steeper ground counts as growth, not as floor: no clear strip is left along the hillside's foot
  const cover = denseCover({
    x0: W.box.x0, z0: W.box.z0, x1: W.box.x1, z1: W.box.z1,
    thick: (x, z) => inCampWoods(x, z, 0),
    height: (x, z) => (slope(x, z) < W.slope ? h(x, z) : Infinity),
    ...W.growth,
  });
  for (const b of cover.boxes) P.out.zones.push({ kind: 'thicket', dense: true, box: box3(b.x0, b.y0, b.z0, b.x1, b.y1, b.z1), tag: 'camp woods' });
  return P.out;
}
