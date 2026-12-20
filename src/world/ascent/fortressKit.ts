// THE SHOGUN's FORTRESS — the world coder's pieces of the shell (the lead's approval of Variant B r3.1; the journey coder's
// step-2 split; `src/world/journey/PLAN-fortress.md`). Journey only. The journey coder's `fortress.ts` builds the shell as a
// late structure on leg 4 and CALLS these for its specs:
//  - THE WATER GATE (`waterGateSpec`): where the curtain crosses the river, one solid slab across the opening from ≥ 0.6 m
//    under the bed's lowest point on the line up to the curtain's top (80) — far above the water's surface + the lip rule
//    (61.6 + 6.7 + 0.8 = 69.1), so no swimmer passes under it and no water run skims over; the bars are drawn on it; the
//    curtain's runs meet its end faces on both banks (no strip 0.5–1.4 m); the river stays one record passing through;
//  - G0, THE MAIN GATEHOUSE: `gatehouseSpecs` (arenaKit.ts) — the same posts and lintel as every arena's entrance gatehouse;
//  - INNER GATE 2 (`splitInnerGate2`, called by `buildJourney` once the fortress structure exists): a 3 m gap in his court's
//    west wall at x −22, z 809 … 812 (floor 78) — the wall (#371 on seed 1) keeps its id, shortened in place to the gap's
//    north side; its south piece joins the fortress structure's solids (an id inside its late range: nothing renumbers).
import type { Level } from '../../core/contract';
import type { Box3 } from '../../core/math';
import { box3 } from '../../core/math';
import type { LegStructures, SolidSpec } from '../journey/types';

export const WATER_GATE = {
  /** the opening across the river on the curtain line (the plan: x 67 … 79; the water x 68 … 77.25 at 61.60) */
  x0: 67,
  x1: 79,
  z0: 679,
  z1: 682,
  /** the curtain's top */
  top: 80,
  /** m under the bed's lowest point on the line */
  under: 0.6,
} as const;

/** The water gate's slab: `bedAt` gives the ground (river bed) height; its bottom is ≥ `under` m below the lowest point. */
export function waterGateSpec(bedAt: (x: number, z: number) => number, group: number): SolidSpec & { key: string } {
  const W = WATER_GATE;
  let lo = Infinity;
  for (let x = W.x0; x <= W.x1 + 1e-9; x += 0.25) for (let z = W.z0; z <= W.z1 + 1e-9; z += 0.25) lo = Math.min(lo, bedAt(x, z));
  const bottom = Math.floor((lo - W.under) * 100) / 100;
  return { box: box3(W.x0, bottom, W.z0, W.x1, W.top, W.z1), material: 'stone', tag: 'water-gate', group, key: 'water-gate' };
}

export const INNER_GATE2 = {
  /** his court's west wall line (x −22 … −21.4) and the gap in it (3 m, floor 78) */
  x0: -22,
  x1: -21.4,
  z0: 809,
  z1: 812,
} as const;

/** Inner gate 2: when a fortress structure rides leg 4's `late`, cut the gap into his court's west wall — the wall keeps its
 *  id, shortened to the gap's north side; its south piece is appended to the fortress structure's solids. Returns the
 *  wall's id (or null when there is no fortress structure or no such wall). */
export function splitInnerGate2(level: Level, fortress: LegStructures | undefined): number | null {
  if (!fortress) return null;
  const G = INNER_GATE2;
  const w = level.solids.find((q) => q.tag === 'temple-wall' && q.group === 104 && Math.abs(q.box.min.x - G.x0) < 1e-6 && Math.abs(q.box.max.x - G.x1) < 1e-6 && q.box.min.z < G.z0 && q.box.max.z > G.z1);
  if (!w) return null;
  const b: Box3 = w.box;
  fortress.solids.push({ box: box3(b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, G.z0), material: w.material, tag: w.tag, group: w.group, key: 'inner-gate2-south' });
  w.box = box3(b.min.x, b.min.y, G.z1, b.max.x, b.max.y, b.max.z);
  return w.id;
}

/** The fortress structure on a journey's leg 4 `late` list (the journey coder's: its checks carry `fortress`), if any. */
export function fortressStructure(leg4: LegStructures | undefined): LegStructures | undefined {
  return leg4?.late?.find((a) => (a.structures.checks as { fortress?: unknown }).fortress)?.structures;
}
