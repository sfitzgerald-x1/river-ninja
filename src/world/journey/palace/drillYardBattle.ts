// THE DRILL YARD AS ONE BATTLE: 23 who train, and everybody comes at the first alarm. Calmer than its first version of 36 (the user, 2026-12-26: "its hard - there should
// be 4 archers practicing on targets, rather than up on the rafters. We can drop the ronin and the white ninjas and keep the other groups, spread them out more so there is time
// to react to everything"). Each group has a part of the yard to itself, 20 m and more from middle to middle, and nobody stands within 18 m of the shrine:
//   C  the blue knight and eight reds, ahead of him to the right as he comes in: the nearest group
//   A  four archers at the four round targets in the east; the berserker, 20 m from them by the weapon racks, belongs to their block
//   D  the lieutenant and eight bandits, far in the west, before the gate he leaves by
// The men on the floor have their backs to the entrance, their leader before them; the archers shoot along the east wall, away from every way of his. Nobody stands within 5 m of the south walk's edge.
// It begins with the alarm, not on a mark. The three who stood here before the 36 keep their ids (3004-3006 among C's reds).
import type { Battle, NinjaClass } from '../../../core/contract';
import { box3, yawOf, type Box3 } from '../../../core/math';
import { AUTUMN_WIDER, AUTUMN_WIDER_ON } from './autumnWider';
import { DRILL_YARD } from './drillYard';
import type { GarrisonPost } from './garrison';

export const YARD_GROUP = 501;
const FLOOR = 68, SOUTH = yawOf({ x: 0, y: 0, z: 1 });

interface Block {
  /** (each leader with his class's own health: the user, of the yard's people, "they should have normal health") */
  leader: { id: number; class: NinjaClass; at: [number, number] };
  men: { class: NinjaClass; ids: number[] };
  /** where the men's columns (x) and rows (z) stand; `ids` go row by row */
  x: number[]; z: number[];
  y: number;
  yaw: number;
}
const from = (id: number, n: number): number[] => Array.from({ length: n }, (_, i) => id + i);
export const YARD_BLOCKS: Record<'A' | 'C' | 'D', Block> = {
  // (each archer 10 m before a round target: every other of the seven posts, `render/world/drillYard.ts`)
  A: { leader: { id: 3400, class: 'berserker', at: [37.5, 813.4] }, men: { class: 'archer', ids: from(3401, 4) }, x: DRILL_YARD.posts.xs.filter((_, i) => i % 2 === 0), z: [802], y: FLOOR, yaw: SOUTH },
  C: { leader: { id: 3416, class: 'heavy', at: [13.9, 813.2] }, men: { class: 'blade', ids: [3004, 3005, 3006, ...from(3417, 5)] }, x: [11.2, 13, 14.8, 16.6], z: [809.2, 811], y: FLOOR, yaw: SOUTH },
  // (the lieutenant keeps his 130)
  D: { leader: { id: 3422, class: 'lieutenant', at: [-16, 808.6] }, men: { class: 'bandit', ids: from(3423, 8) }, x: [-18.7, -16.9, -15.1, -13.3], z: [804.5, 806.3], y: FLOOR, yaw: SOUTH },
};

export const YARD_POSTS: readonly GarrisonPost[] = Object.values(YARD_BLOCKS).flatMap(({ leader: l, men, x, z, y, yaw }): GarrisonPost[] => [
  { id: l.id, space: 'KD', group: YARD_GROUP, class: l.class, at: [l.at[0], y, l.at[1]], yaw, rest: 'drill' },
  ...men.ids.map((id, i): GarrisonPost => ({ id, space: 'KD', group: YARD_GROUP, class: men.class, at: [x[i % x.length], y, z[Math.floor(i / x.length)]], yaw, rest: 'drill', fodder: true })),
]);

/** THE DOORSTEP: the ground before the sanmon with the shrine, outside the battle */
export const YARD_DOORSTEP = { x0: 24, x1: 33, z1: 799 };
/** The battle's ground: the yard's floor but for the doorstep, and both wall-walks, so that nobody steps out of it by going up there.
 *  The south walk but for autumn's gate tower, which cuts it in two: the room in there is the garden's. */
export function yardGround(): Box3[] {
  const { floor: F, w1, w2 } = DRILL_YARD, S = YARD_DOORSTEP, Q = AUTUMN_WIDER.gate, box = (x0: number, z0: number, x1: number, z1: number): Box3 => box3(x0, 60, z0, x1, 95, z1);
  return [box(F.x0, w1.z0, S.x0, F.z1), box(S.x0, S.z1, S.x1, F.z1), box(S.x1, w1.z0, F.x1, F.z1),
    ...(AUTUMN_WIDER_ON.on ? [box(w2.x0, w2.z0, Q.x0, w2.z1), box(Q.x1, w2.z0, w2.x1, w2.z1)] : [box(w2.x0, w2.z0, w2.x1, w2.z1)])];
}
/** The first alarm wakes everybody; four press him at once (the runner: the Enemies coder's). The other blocks turn to him and raise their weapons for 1.5 s before they run. */
export const yardBattle = (): Battle => ({
  groupId: YARD_GROUP,
  gap: 0.4,
  pressing: { max: 4, within: 6 },
  yard: { blocks: Object.values(YARD_BLOCKS).map(({ leader, men }) => ({ leader: leader.id, ranks: [...men.ids] })), raiseSec: 1.5, waysPerStep: 3 },
  // (the archers' arrows have a turn of their own, beside the blades'. Two enemies' hits fall 0.8 s apart: his dodge protects him again after 0.8 s, so he can answer
  // every blow in turn; 0.4 was too hard for the user. 2 s of pause after an arrow, or the archers loosed 16 and 20 a minute)
  lanes: { far: [...YARD_BLOCKS.A.men.ids], sep: 0.8, gap: 2 },
  ground: yardGround(),
});
