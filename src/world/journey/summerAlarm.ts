// THE CAMP's ALARM (leg 2): the gate that calls the two reds at the pond's fire, and the step that puts it on their two spawns.
// How they answer is the enemies' own (mechanics/enemies/ninja.ts, `EnemySpawn.alarm`). A step of the village: with the village off nobody calls it.
import type { Level } from '../../core/contract';
import { box3 } from '../../core/math';

/** THE ALARM AT THE POND CAMP (the user, 2026-12-23: "make sure they are alerted as soon as you enter through the first gate unless you are in
 *  stealth", then "instead it should be the last gate as you see the island tree"): the last of the three red gates on the pond stairs, at
 *  (-38, -65.5), the stairs' whole width and 2 m deep, higher than he jumps. It calls leg 2's two reds at their fire; they stand where they
 *  stood. Who comes from anywhere else sets off nothing (the captain) */
export const CAMP_ALARM = { reds: [2000, 2001], gate: [-38, -65.5], box: [-40.5, 18.5, -66.5, -35.5, 26, -64.5] } as const;

/** Puts the gate on the two reds' spawns, and on nobody else's */
export function campAlarm(level: Level): void {
  const [ax0, ay0, az0, ax1, ay1, az1] = CAMP_ALARM.box;
  level.spawns.enemies = level.spawns.enemies.map((e) => ((CAMP_ALARM.reds as readonly number[]).includes(e.id) ? { ...e, alarm: { gates: [box3(ax0, ay0, az0, ax1, ay1, az1)] } } : e));
}
