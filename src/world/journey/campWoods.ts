// THE WOODS BEHIND THE BANDIT CAMP (the user, playing: "this region behind the bandit camp arena should be more densely
// wooded to encourage progression towards the gate"). The flat ground west of the Bandit King's fort runs on to a dead end
// and looked like a way on; it is now bamboo and cherry with undergrowth, dense growth to push through, and the stair to
// the gate is the one clear way.
//
// Planting only: no enemy, no ground change, nothing already there moved or cleared. Bamboo is drawn, never solid (his
// earlier ruling); a cherry's trunk is a round solid nobody can stand on. Applied last (`late`), so no id moves.
import { box3, Rng } from '../../core/math';
import { trunkBaseRadius } from '../trunks';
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
  /** canes: closer on the flat he sees, thinner toward the dead end */
  cane: { space: 1.45, far: 2.2, farX: -72, clear: 0.5, scale: [0.85, 1.3] as const },
  under: { step: 1.5, clear: 0.4 },
  zone: { row: 4, cell: 4, maxRise: 2.4, above: 3 },
} as const;

const along = (line: readonly P2[], x: number, z: number): number => {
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

export function journeyCampWoods(ctx: JourneyCtx): LegStructures {
  const W = CAMP_WOODS;
  const P = new Parts(ctx.terrain, 1, 0);
  const h = (x: number, z: number) => P.hf.height(x, z);
  const slope = (x: number, z: number) => (Math.atan(Math.hypot(h(x + 1, z) - h(x - 1, z), h(x, z + 1) - h(x, z - 1)) / 2) * 180) / Math.PI;
  const inside = (x: number, z: number) => inCampWoods(x, z, slope(x, z));
  const rng = new Rng(ctx.seed * 6151 + 17);
  const solids = ctx.ground.solids.filter((s) => s.box.max.x > W.box.x0 - 4 && s.box.min.x < W.box.x1 + 4 && s.box.max.z > W.box.z0 - 4 && s.box.min.z < W.box.z1 + 4);
  const clearOf = (x: number, z: number, m: number) => solids.every((s) => Math.hypot(Math.max(s.box.min.x - x, 0, x - s.box.max.x), Math.max(s.box.min.z - z, 0, z - s.box.max.z)) > m);
  const farFrom = (list: readonly P2[], x: number, z: number, m: number) => list.every(([a, b]) => Math.hypot(a - x, b - z) >= m);
  /** jittered points over the box, in a shuffled order, so no row shows */
  const points = (step: number): P2[] => {
    const out: [number, number, number][] = [];
    for (let z = W.box.z0; z < W.box.z1; z += step) for (let x = W.box.x0; x < W.box.x1; x += step) out.push([x + rng.range(0, step), z + rng.range(0, step), rng.next()]);
    return out.sort((a, b) => a[2] - b[2]).map(([x, z]) => [x, z] as const);
  };

  // the cherries, clear of one another and of every solid by more than a body
  const trunks: P2[] = [];
  for (const [px, pz] of points(1.2)) {
    // (to the millimetre, as the level stores them: a trunk's centre is its tree's exactly)
    const [x, z] = [mm(px), mm(pz)];
    if (!inside(x, z) || h(x, z) > W.cherry.footMax || !clearOf(x, z, W.cherry.clear) || !farFrom(trunks, x, z, W.cherry.space)) continue;
    const scale = rng.range(...W.cherry.scale);
    const seed = rng.int(1, 1 << 30);
    const r = mm(trunkBaseRadius('blossom', scale, seed) as number);
    const y = h(x, z);
    trunks.push([x, z]);
    P.decor('blossom', x, z, { y, scale, seed, yaw: rng.range(0, Math.PI * 2), tag: 'camp-woods' });
    P.solid(box3(x - r, y - 0.6, z - r, x + r, y + 1.8, z + r), 'wood', { tag: 'trunk', shape: 'cylinder' }).climbable = false;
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
  // the dense growth itself: rows of boxes that follow the ground, each cell wholly inside the woods
  const Z = W.zone;
  const whole = (x: number, z: number) => [0, 0.5, 1].every((a) => [0, 0.5, 1].every((b) => inside(x + a * Z.cell, z + b * Z.row)));
  for (let z = W.box.z0; z + Z.row <= W.box.z1; z += Z.row) {
    let from: number | null = null;
    let min = 0, max = 0;
    const close = (x: number) => {
      if (from !== null) P.out.zones.push({ kind: 'thicket', dense: true, box: box3(from, min - 0.1, z, x, max + Z.above, z + Z.row), tag: 'camp woods' });
      from = null;
    };
    for (let x = W.box.x0; x < W.box.x1; x += Z.cell) {
      if (!whole(x, z)) { close(x); continue; }
      const g = P.range(x, z, x + Z.cell, z + Z.row);
      if (from !== null && Math.max(max, g.max) - Math.min(min, g.min) > Z.maxRise) close(x);
      if (from === null) (from = x), (min = g.min), (max = g.max);
      else (min = Math.min(min, g.min)), (max = Math.max(max, g.max));
    }
    close(W.box.x1);
  }
  return P.out;
}
