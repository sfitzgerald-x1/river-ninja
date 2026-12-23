// LEG 1: TWO AMBUSHING NINJAS BEFORE THE BANDIT KING (the user, with the kill-earned heart pips: "We should add a couple
// more enemies before bandit king to help. Maybe two ambushing ninjas?"; the enemies coder's candidate A, the lead's ruling).
// Two BLADES in ONE group lying hidden in the cane patch on the road's − X side (road s ≈ 56–58, 5–7 m off the road, ground
// 7.5–10°, 60–70 canes and a dozen shrubs within 9 m), sprung by a trigger on the road's line (r 3; see `trigger`). The ambush field only
// (`EnemySpawn.ambush`: hidden, a 0.6 s rise, no strike before 0.8 s); one member holds the blade group's thrower token as
// any blade group does (the lead: no new field). Journey only: carried by leg 4's structures (`also`) and applied after it
// with EXPLICIT ids — ninjas 2300 / 2301, group 300 — so no existing id or group number moves; NOTHING ELSE is added or
// cleared (no fight-ground clearing: the canes are the ambush's cover).
import type { Vec3 } from '../../core/math';
import { Parts } from './kit';
import type { JourneyCtx, LegStructures } from './types';

export const LEG1_AMBUSH = {
  key: 'LA',
  ninja: 2300,
  group: 300,
  hides: [
    [52, -378],
    [54, -376],
  ] as [number, number][],
  /** THE TRIGGER (the lead's ruling (A), after the enemies coder's check of e9310b9 found the first move — (56.5, −391)
   *  r 5 — only 10.5 m from the SCOUT's post (60.5, −401), so a fight with him sprang the pair on top of it): r 3 on the
   *  road's line at road s ≈ 48: its centre 15.2 m from the scout (edge 12.2), the hides 7.9 / 8.3 m beyond its edge and
   *  ahead of it on the road, a walker anywhere across the 3.6 m road inside it (both edges with 1.2 m to spare). */
  trigger: { x: 59.5, z: -385.8, radius: 3 },
  /** THE ONE RULE THIS GROUP SKIPS, by name (the lead's ruling): no trigger catching the road's east edge keeps 6 m from
   *  the stream here (its edge at x 66.5, 5.2 m beyond the road's east edge; a brute-force search over every centre and
   *  radius 2.5–7 m found none) */
  waiveFord:
    "the ford rule exists so nobody fights in a ford; here the stream is down the 40–55° bank east of the road and the group's fight square (54, −384) is on the dry patch west of the road, ≥ 12 m from the water",
  /** its fight ground: 12 × 12 m on the cane patch's level ground between the trigger and the hides (5–9°, dry) — the bank
   *  east of the road is 40–55° and the stream */
  fight: [54, -384] as [number, number],
} as const;

export function journeyLeg1Ambush(ctx: JourneyCtx): LegStructures {
  const A = LEG1_AMBUSH;
  const P = new Parts(ctx.terrain, 1, A.group);
  const th = (x: number, z: number) => P.hf.height(x, z);
  const at: Vec3 = { x: A.trigger.x, y: th(A.trigger.x, A.trigger.z), z: A.trigger.z };
  P.out.squads.push({
    key: A.key,
    members: A.hides.map(([x, z]) => ({ kind: 'ninja' as const, class: 'blade' as const, pos: { x, y: th(x, z), z }, yaw: Math.atan2(at.x - x, at.z - z), ambush: { at, radius: A.trigger.radius } })),
    waive: { ford: A.waiveFord },
  });
  P.out.checks.fights.push({ key: A.key, x: A.fight[0], z: A.fight[1], ambush: true });
  // (the validator's walked line: the leg-1 road through the patch, from the layout)
  const near = (p: { points: [number, number, number][] }) => Math.min(...p.points.map(([x, , z]) => Math.hypot(x - at.x, z - at.z)));
  const road = [...ctx.layout.paths].sort((a, b) => near(a) - near(b))[0];
  P.out.checks.road = road.points.map(([x, y, z]) => ({ x, y, z }));
  return P.out;
}
