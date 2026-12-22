// THE FOUR GATEKEEPERS of the stables (the user, 2026-12-22: "Put a ronin, sorceror, and 2 red ninjas in the stables and make them
// gatekeepers (required kills to open)"): while one of them lives, the fortress's main gate is shut. Plan: shots/yard-plan.png, approved
// by the captain. What decided the posts is THE LIGHT: the sun stands low in the north, behind the fortress, and the wall's shadow lies
// over the ground before the gate as far as z 709. The ronin is read by the light on his blade, so he stands on the sunlit floor
// in the yard's south, where the player comes in; the sorcerer hangs behind it over the road, his leash (22 m) over most of that floor.
// The yard itself — the barn out of the way, the cover — is stables.ts.
import type { Level } from '../../core/contract';
import { box3, type Box3 } from '../../core/math';

export const GATEKEEPERS = {
  /** one group, one court: all four are awake together, and the gate counts them alone */
  group: 270,
  posts: {
    ronin: { id: 2250, at: [28, 702] as [number, number] },
    sorcerer: { id: 2251, at: [22, 724] as [number, number], hangs: 4.7 },
    // (off the ronin's floor, on the road behind it: a red in his lane makes him hold his draw — the lead)
    red1: { id: 2252, at: [24, 710] as [number, number] },
    // (level ground, seen from both places on the road, 5 to 7 degrees beside red 1: a cart hid (35.5, 709.5), (33.8, 716) is too steep, and
    //  at (39.5, 706.5) he stood in one line with the ronin, 0.6 degrees apart from (7, 693))
    red2: { id: 2253, at: [30.5, 717] as [number, number] },
  },
  /** the sunlit floor he fights the ronin on: clear, level, at least 5 m wide everywhere (17 × 7.6: west of x 13 the ground breaks away
   *  to the road, up to 23°) */
  floor: { x0: 13, x1: 30, z0: 698.8, z1: 706.4 },
  /** THE RONIN's GROUND (he sprints after a runaway to its edge, then goes back): the whole yard up to the wall and across to the paddock, but
   *  nowhere within 16 m of the shrine's ground (4 m round it): one box would come within 7 m of that (the forest owner, the lead) */
  roninGround: [{ x0: 11, x1: 48, z0: 698.8, z1: 748 }, { x0: -12, x1: 11, z0: 708, z1: 748 }],
  /** THE INK CACHE, the one heart between the four and the gate court's four reds (nothing saves at the gate: the user): in the yard, in view
   *  from the road on the way to the open gate, at least 16 m from every post */
  cache: { at: [20, 744] as [number, number], clear: 16, seenFrom: { x: 26, z0: 722, z1: 742 } },
  /** from here he must see all four, the gate and its lock in one picture: the road at the shrine's height, and where it turns in */
  comesIn: [[0, 684], [7, 693]] as [number, number][],
  /** nobody within `quiet` m of the shrine; the ronin `ronin` m off in a clear line, or hidden from it (a shuriken from its edge still hit
   *  him at 30 m, charged Fire at 33) */
  shrine: { quiet: 16, ronin: 36 },
  /** the gate: two leaves in the main gate's opening, from the floor to the lintel; the court the lock counts over: the yard and every post.
   *  `lock`: the drawn lock's middle, as a share of the leaves' height, and how far it stands off their south face (the gates' artist) */
  gate: { id: 20, z0: 750, z1: 750.7, lock: { up: 0.46, off: 0.145 } },
  court: { x0: -14, x1: 52, z0: 694, z1: 748.5 },
} as const;

/** The main gate's opening as built: between its two posts, under its lintel. Throws where there is none. */
export function mainGate(level: Level): { x0: number; x1: number; top: number } {
  const lintel = level.solids.find((s) => s.tag === 'g0-gatehouse-lintel');
  if (!lintel) throw new Error('the gatekeepers: no main gate on this level');
  return { x0: lintel.box.min.x, x1: lintel.box.max.x, top: lintel.box.min.y };
}
/** The shut leaves (`BarredGate.bar`; the artist draws them): they meet in the middle, let into the floor and up to the lintel. */
export function gateLeaves(level: Level, ground: (x: number, z: number) => number): [Box3, Box3] {
  const O = mainGate(level);
  const { z0, z1 } = GATEKEEPERS.gate;
  let low = Infinity;
  for (let x = O.x0; x <= O.x1 + 1e-9; x += 0.5) for (const z of [z0, z1]) low = Math.min(low, ground(x, z));
  const mid = (O.x0 + O.x1) / 2;
  const y0 = Math.round((low - 0.13) * 1000) / 1000;
  return [box3(O.x0, y0, z0, mid, O.top, z1), box3(mid, y0, z0, O.x1, O.top, z1)];
}
/** Is a point in the sun: nothing solid and no hill between it and the sun? */
export function sunlit(level: Level, sees: (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => boolean, p: { x: number; y: number; z: number }): boolean {
  const d = level.backdrop.sunDir;
  const l = Math.hypot(d.x, d.y, d.z);
  return sees(p, { x: p.x + (d.x / l) * 160, y: p.y + (d.y / l) * 160, z: p.z + (d.z / l) * 160 });
}

