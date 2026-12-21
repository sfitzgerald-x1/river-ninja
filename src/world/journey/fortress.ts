// THE SHOGUN's FORTRESS — STEP 2a, the shell's first landing (Variant B r3.1, approved by the user; the lead's step-2 plan and
// rulings; `src/world/journey/PLAN-fortress.md`). Journey only: a late structure on leg 4, applied after the cemetery and the
// forest loop, so nothing on main renumbers (one contiguous block of appended solids).
//  - THE OUTER CURTAIN rim to rim at z 679 … 682, top 80 (out of reach from both sides), its end runs meeting the sheer rims
//    (x ≈ −40, x ≈ 112) where the rock first stands at its top, butting G0's posts and the water gate's end faces (no strip); five 3.5 m towers on its south face;
//  - G0, the main gatehouse at the climb's foot (the world coder's `gatehouseSpecs`: posts flanking the 4 m opening x 24 … 28);
//  - THE WATER GATE (the world coder's `waterGateSpec`): one slab across the river from under its bed to 80;
//  - W0's side walls (x 14, x 38; inner walls, top 70) with their 3 m side gates at z 698.5 … 701.5;
//  - the north line at z 718 (top 71.5): the stable yard's and the water yard's north walls and W0's own, butting the sanmon's
//    posts (the sanmon stays as it is: W0's inner gate); the water yard's east wall at x 62 (z 682 … 718);
//  - every wall's footprint (+ 2 m) cleared of natural trunks and rocks (no wedge beside a wall).
// INNER GATE 2 (the world coder's split of his court's west wall) waits for step 2c: this structure's `checks` carry no
// `fortress` field until then.
import { box3, type Box3 } from '../../core/math';
import { gatehouseSpecs } from '../ascent/arenaKit';
import { waterGateSpec } from '../ascent/fortressKit';
import { Parts } from './kit';
import type { JourneyCtx, LegStructures } from './types';

export const FORTRESS = {
  /** explicit bases for the late structure (it has no spawns) */
  ninja: 0,
  group: 0,
  curtain: { z0: 679, z1: 682, top: 80, runs: [[-42, 22], [30, 67], [79, 114]] as [number, number][] },
  /** (the third tower set east of the plan's x 44.25 to x 60: there it stood 1.65 m from the teahouse's roof — a chimney — and
   *  60 … 63.5 keeps clear of the teahouse, of T2's platform (x 50.25 … 53.75, step 3) and of the water gate) */
  towers: { x0s: [-29.75, -5.75, 60, 80.25, 94.25], w: 3.5, z0: 676.5 },
  /** G0's door: the 4 m opening over the road's end at (26, 63, 680); its lintel's underside */
  g0: { x0: 24, x1: 28, doorTop: 69.5 },
  w0: { xs: [14, 38], thick: 1, z0: 682, z1: 718.6, gate: [698.5, 701.5] as [number, number], top: 70 },
  /** the north line at z 718: the sanmon's front posts stand at x 24.13 … 24.98 and 31.02 … 31.88 (z 717.77 … 718.63) */
  north: { z0: 717.8, z1: 718.6, top: 71.5, spans: [[-42, 13.5], [14.5, 24.13], [31.88, 37.5], [38.5, 61.5]] as [number, number][] },
  eastWall: { x0: 61.5, x1: 62.5, z0: 682, z1: 718.6, top: 71.5 },
  clearMargin: 5, // (the chimney rule looks 3.5 m out; a boulder's centre stands up to ≈ 1.5 m beyond its face — seed 10's #25 / #26)
} as const;

/** The fortress shell's late structure (step 2a). */
export function journeyFortress(ctx: JourneyCtx): LegStructures {
  const F = FORTRESS;
  const P = new Parts(ctx.terrain, 4, F.group);
  const g = P.nextGroup();
  // the lowest ground under a footprint, swept every 0.25 m (the kit's 1 m lattice misses a dip between its samples)
  const low = (x0: number, z0: number, x1: number, z1: number) => {
    let m = Infinity;
    const nx = Math.max(1, Math.ceil((x1 - x0) / 0.25));
    const nz = Math.max(1, Math.ceil((z1 - z0) / 0.25));
    for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) m = Math.min(m, P.hf.height(x0 + ((x1 - x0) * i) / nx, z0 + ((z1 - z0) * j) / nz));
    return m;
  };
  const wall = (b: Box3, tag: string, key: string) => {
    P.solid(box3(b.min.x, low(b.min.x, b.min.z, b.max.x, b.max.z) - 0.6, b.min.z, b.max.x, b.max.y, b.max.z), 'stone', { tag, group: g, key });
    const m = F.clearMargin;
    P.clear(b.min.x - m, b.min.z - m, b.max.x + m, b.max.z + m, { trees: true, undergrowth: false, zones: false, rocks: true, outcrops: true });
  };
  // a run that meets a rim ends where the rim's ground first stands at the wall's top across its whole thickness (inward of it
  // the box covers every lower ground; beyond it the rock stands above the top: no strip, nothing buried under the rock)
  const toRock = (x: number, step: number, z0: number, z1: number, top: number) => {
    for (let k = 0; k < 400; k++) {
      let lo = Infinity;
      for (let z = z0; z <= z1 + 1e-9; z += 0.25) lo = Math.min(lo, P.hf.height(x, z));
      if (lo >= top) return Math.round(x * 100) / 100;
      x += step;
    }
    return x;
  };
  const C = F.curtain;
  // the outer curtain's runs and towers (the westmost run from the west rim, the eastmost to the east rim)
  C.runs.forEach(([x0, x1], i) => {
    const a = i === 0 ? toRock(-38, -0.05, C.z0, C.z1, C.top) : x0;
    const b = i === C.runs.length - 1 ? toRock(110, 0.05, C.z0, C.z1, C.top) : x1;
    wall(box3(a, 0, C.z0, b, C.top, C.z1), 'curtain', `curtain-${i}`);
  });
  F.towers.x0s.forEach((x0, i) => wall(box3(x0, 0, F.towers.z0, x0 + F.towers.w, C.top, C.z1), 'curtain-tower', `curtain-tower-${i}`));
  // G0 (the world coder's gatehouse specs), its court W0 (posts flush on the inside)
  for (const s of gatehouseSpecs(box3(F.g0.x0, 0, C.z0, F.g0.x1, F.g0.doorTop, C.z1), C.top, g, low, box3(14, 63, 684, 38, 70, 716))) {
    P.solid(s.box, s.material, { tag: `g0-${s.tag}`, group: g, key: `g0-${s.key}` });
    P.clear(s.box.min.x - F.clearMargin, s.box.min.z - F.clearMargin, s.box.max.x + F.clearMargin, s.box.max.z + F.clearMargin, { trees: true, undergrowth: false, zones: false, rocks: true, outcrops: true });
  }
  // the water gate
  const wg = waterGateSpec((x, z) => P.hf.height(x, z), g);
  P.solid(wg.box, wg.material, { tag: wg.tag, group: g, key: wg.key });
  // W0's side walls, each in two pieces round its 3 m side gate
  const W = F.w0;
  W.xs.forEach((x, i) => {
    const [x0, x1] = [x - W.thick / 2, x + W.thick / 2];
    wall(box3(x0, 0, W.z0, x1, W.top, W.gate[0]), 'barbican-wall', `w0-${i ? 'east' : 'west'}-south`);
    wall(box3(x0, 0, W.gate[1], x1, W.top, W.z1), 'barbican-wall', `w0-${i ? 'east' : 'west'}-north`);
  });
  // the north line at z 718 (the yards' and W0's north walls, butting the sanmon's posts) and the water yard's east wall
  F.north.spans.forEach(([x0, x1], i) => wall(box3(i === 0 ? toRock(-38, -0.05, F.north.z0, F.north.z1, F.north.top) : x0, 0, F.north.z0, x1, F.north.top, F.north.z1), 'yard-wall', `north-${i}`));
  const E = F.eastWall;
  wall(box3(E.x0, 0, E.z0, E.x1, E.top, E.z1), 'yard-wall', 'water-yard-east');
  // both side gates' mouths cleared of natural rocks and trunks, both sides of each wall (the movement coder: decor boulders
  // crowded the east gate's south mouth on seeds 1 and 2) — a cleared rock leaves its id unused; nothing renumbers
  for (const x of W.xs) P.clear(x - 4, W.gate[0] - 6.5, x + 4, W.gate[1] + 6.5, { trees: true, undergrowth: false, zones: false, rocks: true, outcrops: true });
  P.out.checks.fortressShell = { step: '2a' };
  return P.out;
}
