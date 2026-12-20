// THE HOLLOW RONIN's CEMETERY (the user: "it should extend the cemetery through the whole field"; World Art's geometry
// handoff, `ronin-field-dimensions.md`; the Mechanics Lead's collider ruling). Leg 3, journey only: the field west of his
// court, x −13.5…26.45, z 481…522; the lane x 26.5…30 beside his court stays free; nothing below z 481.
// WHAT IS A SOLID (the least collision that still feels solid; every top is a standing place and a launch surface):
//  - a HAKA: ONE box, the upright on its base (the visible stone's footprint, not a filled box of its tilt), its top at
//    the highest corner as drawn; its stepped bases (to + 0.506) are dressing;
//  - a LANTERN and a JIZŌ: one column each;
//  - the LOW WALLS: a box only where the rise is above the motor's 0.40 m step, collinear neighbours of the same height
//    (within 0.08 m) merged into one box, the openings kept; lower sections dress flush with no collider;
//  - SOTOBA, offerings, litter, roots, twigs, the six trails: NO collision (World Art's dressing);
//  - the THREE TREES: the TRUNK ONLY, a column of the journey's trunk height (`TRUNK_COLUMN_HEIGHT`), its radius the
//    trunk's at + 1 m; no limb has a collider.
// Applied AFTER everything else is built (carried by leg 4's `also`), so no solid on main renumbers.
import type { Box3 } from '../../core/math';
import { box3 } from '../../core/math';
import { TRUNK_COLUMN_HEIGHT } from '../trunks';
import { CEMETERY_DATA } from './cemetery.data';
import { Parts } from './kit';
import type { JourneyCtx, LegStructures } from './types';

export const CEMETERY = {
  /** the field (World Art's study boundary's bounding box) */
  field: { x0: -13.5, x1: 26.45, z0: 481, z1: 522 },
  /** the lane beside his court that stays free */
  lane: { x0: 26.5, x1: 30, z0: 489, z1: 521.4 },
  step: 0.4,
  haka: { depth: 0.403, widthLess: 0.036, bury: 0.2 },
  lantern: { r: 0.46, top: 1.745 },
  jizo: { r: 0.33, top: 1.415 },
  wallMergeTop: 0.08,
  /** ground trees and rocks cleared this far round a tall piece (the 0.5–1.4 m wedge band, + 0.05) */
  tallClear: 1.45,
  /** no wall collider on ground steeper than the physics walk limit (a seeded mound under it): dressing only */
  wallMaxSlope: 50,
  /** the ids a leg's `also` needs (no squads: nothing uses them) */
  ninja: 2400,
  group: 400,
} as const;

export function journeyCemetery(ctx: JourneyCtx): LegStructures {
  const C = CEMETERY;
  const D = CEMETERY_DATA;
  const P = new Parts(ctx.terrain, 3, C.group);
  const hf = P.hf;
  const lowest = (b: { x0: number; z0: number; x1: number; z1: number }) => Math.min(hf.height(b.x0, b.z0), hf.height(b.x1, b.z0), hf.height(b.x0, b.z1), hf.height(b.x1, b.z1), hf.height((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2));
  const keep = (b: Box3, tag: string, key: string, shape?: 'cylinder', material: 'stone' | 'wood' = 'stone') => {
    P.solid(b, material, { tag, key, ...(shape ? { shape } : {}) });
    // the ground's undergrowth off the piece (+ 0.5 m); its trees and rocks (seeded: they move with the seed) off it by
    // 1.45 m when the piece is TALL (over 1.2 m), so no ground trunk or rock stands 0.5–1.4 m from it (the wedge rule)
    P.clear(b.min.x - 0.5, b.min.z - 0.5, b.max.x + 0.5, b.max.z + 0.5, { trees: true, undergrowth: true, zones: false, rocks: true, outcrops: true });
    const tall = b.max.y - hf.height((b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2) > 1.2;
    // (a ground tree goes by its centre: its trunk's radius, ≤ 0.5 m, is added)
    if (tall) P.clear(b.min.x - C.tallClear - 0.5, b.min.z - C.tallClear - 0.5, b.max.x + C.tallClear + 0.5, b.max.z + C.tallClear + 0.5, { trees: true, undergrowth: false, zones: false, rocks: false });
    if (tall) P.clear(b.min.x - C.tallClear, b.min.z - C.tallClear, b.max.x + C.tallClear, b.max.z + C.tallClear, { trees: false, undergrowth: false, zones: false, rocks: true, outcrops: true });
  };
  D.haka.forEach(([x, z, , rise, capW, , tilt], i) => {
    const hw = (capW - C.haka.widthLess) / 2;
    const hd = C.haka.depth / 2;
    const fp = { x0: x - hw, z0: z - hd, x1: x + hw, z1: z + hd };
    const top = hf.height(x, z) + rise + hw * Math.abs(Math.sin(tilt));
    keep(box3(fp.x0, lowest(fp) - C.haka.bury, fp.z0, fp.x1, top, fp.z1), 'haka', `haka-${i}`);
  });
  D.lantern.forEach(([x, z], i) => {
    const r = C.lantern.r;
    const fp = { x0: x - r, z0: z - r, x1: x + r, z1: z + r };
    keep(box3(fp.x0, lowest(fp) - 0.2, fp.z0, fp.x1, hf.height(x, z) + C.lantern.top, fp.z1), 'cemetery-lantern', `cemetery-lantern-${i}`, 'cylinder');
  });
  D.jizo.forEach(([x, z], i) => {
    const r = C.jizo.r;
    const fp = { x0: x - r, z0: z - r, x1: x + r, z1: z + r };
    keep(box3(fp.x0, lowest(fp) - 0.2, fp.z0, fp.x1, hf.height(x, z) + C.jizo.top, fp.z1), 'jizo', `jizo-${i}`, 'cylinder');
  });
  // the low walls: sections above the step, merged along their line while their tops agree within 0.08 m
  type Sec = { along: 'x' | 'z'; line: number; a0: number; a1: number; t: number; d: number; g: number };
  const secs: Sec[] = D.walls
    .filter(([x, z, , rise, w, dd]) => rise > C.step && [[-w / 2, -dd / 2], [w / 2, -dd / 2], [-w / 2, dd / 2], [w / 2, dd / 2], [0, 0]].every(([ox, oz]) => hf.slopeDeg(x + ox, z + oz) <= C.wallMaxSlope))
    .map(([x, z, , rise, w, dd]) => {
      const along = w > dd ? 'x' : 'z';
      const half = Math.max(w, dd) / 2;
      const fp = along === 'x' ? { x0: x - half, z0: z - dd / 2, x1: x + half, z1: z + dd / 2 } : { x0: x - w / 2, z0: z - half, x1: x + w / 2, z1: z + half };
      return { along, line: along === 'x' ? z : x, a0: (along === 'x' ? x : z) - half, a1: (along === 'x' ? x : z) + half, t: hf.height(x, z) + rise, d: Math.min(w, dd), g: lowest(fp) } as Sec;
    })
    .sort((p, q) => (p.along === q.along ? (p.line === q.line ? p.a0 - q.a0 : p.line - q.line) : p.along < q.along ? -1 : 1));
  const runs: Sec[] = [];
  for (const s of secs) {
    const r = runs[runs.length - 1];
    if (r && r.along === s.along && Math.abs(r.line - s.line) < 0.01 && s.a0 - r.a1 < 0.05 && Math.abs(s.t - r.t) <= C.wallMergeTop) {
      r.a1 = Math.max(r.a1, s.a1);
      r.t = Math.max(r.t, s.t);
      r.g = Math.min(r.g, s.g);
    } else runs.push({ ...s });
  }
  runs.forEach((r, i) => {
    const b = r.along === 'x' ? box3(r.a0, r.g - 0.2, r.line - r.d / 2, r.a1, r.t, r.line + r.d / 2) : box3(r.line - r.d / 2, r.g - 0.2, r.a0, r.line + r.d / 2, r.t, r.a1);
    keep(b, 'cemetery-wall', `cemetery-wall-${i}`);
  });
  // the three trees: the trunk only (World Art draws the tree; the ground's trees there go)
  D.trunks.forEach(([x, z, r], i) => {
    const fp = { x0: x - r, z0: z - r, x1: x + r, z1: z + r };
    P.solid(box3(fp.x0, lowest(fp) - 0.2, fp.z0, fp.x1, hf.height(x, z) + TRUNK_COLUMN_HEIGHT, fp.z1), 'wood', { tag: 'trunk', key: `cemetery-tree-${i}`, shape: 'cylinder' });
    P.clear(x - r - 1.5, z - r - 1.5, x + r + 1.5, z + r + 1.5, { trees: true, undergrowth: true, zones: false, rocks: true, outcrops: true });
  });
  // THE GROUND's BOULDERS (seeded round 'rock' cylinders: World Art composed round seed 1's two; on other seeds they fall
  // elsewhere): one that overlaps a tall piece of ours or stands 0.45–1.45 m from it would be a wedge (or a stone inside a
  // rock) — it goes (a clear on its centre); one touching (≤ 0.45 m) or clear (≥ 1.45 m) stays
  const tallOurs = P.out.solids.filter((q) => q.box.max.y - hf.height((q.box.min.x + q.box.max.x) / 2, (q.box.min.z + q.box.max.z) / 2) > 1.2);
  const gapXZ = (a: Box3, b: Box3) => Math.max(a.min.x - b.max.x, b.min.x - a.max.x, a.min.z - b.max.z, b.min.z - a.max.z);
  for (const r of ctx.ground.solids) {
    if (r.tag !== 'rock' || r.shape !== 'cylinder') continue;
    const bad = tallOurs.some((q) => {
      const g = gapXZ(q.box, r.box);
      const overlap = r.box.max.x > q.box.min.x && r.box.min.x < q.box.max.x && r.box.max.z > q.box.min.z && r.box.min.z < q.box.max.z;
      return overlap || (g > 0.45 && g < C.tallClear);
    });
    if (!bad) continue;
    const cx = (r.box.min.x + r.box.max.x) / 2, cz = (r.box.min.z + r.box.max.z) / 2;
    P.clear(cx - 0.05, cz - 0.05, cx + 0.05, cz + 0.05, { trees: false, undergrowth: false, zones: false, rocks: true });
  }
  return P.out;
}
