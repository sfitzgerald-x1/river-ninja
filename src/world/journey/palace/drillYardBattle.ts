// THE DRILL YARD AS ONE BATTLE (the user, 2026-12-26): four leaders with eight men each, 36 in all, and everybody comes at the first alarm.
// Positions, facings and reasons: the Bandit coder's page (drill-yard-36). Nothing built in the yard moves for it.
//   D  the lieutenant and eight bandits, beside the stable      C  the blue knight and eight reds
//   B  the ronin and eight white assassins, on the dais          A  the berserker and eight archers, facing the drill posts
// A leader stands in front of his two rows of four. The blocks stand 10 m apart, B and A 39 m, and nobody within 20 m of the shrine.
// It begins with the alarm, not on a mark. The five who stood here before keep their ids (3004-3006 among C's reds, 3007 and 3008 among B's whites).
import type { Battle, NinjaClass } from '../../../core/contract';
import { box3, yawOf, type Box3 } from '../../../core/math';
import { DRILL_YARD } from './drillYard';
import type { GarrisonPost } from './garrison';

export const YARD_GROUP = 501;
const FLOOR = 68, SOUTH = yawOf({ x: 0, y: 0, z: 1 }), AT_THE_POSTS = yawOf({ x: -0.62, y: 0, z: 0.78 });

interface Block {
  /** `hpMul`: his health in the garden (berserker 400, knight 270, ronin 165) */
  leader: { id: number; class: NinjaClass; at: [number, number]; hpMul?: number };
  men: { class: NinjaClass; ids: number[] };
  /** the first man of each row, m between two men, and the two rows' z */
  x: number; step: number; z: [number, number];
  y: number;
  yaw: number;
}
const from = (id: number, n: number): number[] => Array.from({ length: n }, (_, i) => id + i);
export const YARD_BLOCKS: Record<'A' | 'B' | 'C' | 'D', Block> = {
  A: { leader: { id: 3400, class: 'berserker', at: [60, 807.6], hpMul: 2 }, men: { class: 'archer', ids: from(3401, 8) }, x: 50, step: 3, z: [802.4, 805.2], y: FLOOR, yaw: AT_THE_POSTS },
  B: { leader: { id: 3409, class: 'wanderer', at: [7, 807.3], hpMul: 1.5 }, men: { class: 'phantom', ids: [3007, 3008, ...from(3410, 6)] }, x: 3.5, step: 2.43, z: [802.8, 805], y: DRILL_YARD.dais.top, yaw: SOUTH },
  C: { leader: { id: 3416, class: 'heavy', at: [-10.6, 809], hpMul: 1.5 }, men: { class: 'blade', ids: [3004, 3005, 3006, ...from(3417, 5)] }, x: -14.6, step: 2.65, z: [803, 806], y: FLOOR, yaw: SOUTH },
  // (the lieutenant keeps his 130)
  D: { leader: { id: 3422, class: 'lieutenant', at: [-29, 809] }, men: { class: 'bandit', ids: from(3423, 8) }, x: -33, step: 2.65, z: [803, 806], y: FLOOR, yaw: SOUTH },
};

export const YARD_POSTS: readonly GarrisonPost[] = Object.values(YARD_BLOCKS).flatMap(({ leader: l, men, x, step, z, y, yaw }): GarrisonPost[] => [
  { id: l.id, space: 'KD', group: YARD_GROUP, class: l.class, at: [l.at[0], y, l.at[1]], yaw, ...(l.hpMul ? { hpMul: l.hpMul } : {}) },
  ...men.ids.map((id, i): GarrisonPost => ({ id, space: 'KD', group: YARD_GROUP, class: men.class, at: [x + (i % 4) * step, y, z[i < 4 ? 0 : 1]], yaw, fodder: true, ...(men.class === 'phantom' ? { snowAssassin: true } : {}) })),
]);

/** THE DOORSTEP: the ground before the sanmon with the shrine, outside the battle */
export const YARD_DOORSTEP = { x0: 24, x1: 33, z1: 799 };
/** The battle's ground: the yard's floor but for the doorstep, and both wall-walks, so that nobody steps out of it by going up there. */
export function yardGround(): Box3[] {
  const { floor: F, w1, w2 } = DRILL_YARD, S = YARD_DOORSTEP, box = (x0: number, z0: number, x1: number, z1: number): Box3 => box3(x0, 60, z0, x1, 95, z1);
  return [box(F.x0, w1.z0, S.x0, F.z1), box(S.x0, S.z1, S.x1, F.z1), box(S.x1, w1.z0, F.x1, F.z1), box(w2.x0, w2.z0, w2.x1, w2.z1)];
}
/** The first alarm wakes everybody; four press him at once (the runner: the Enemies coder's). `raiseSec` 0 in this first build: they come without raising their weapons first. */
export const yardBattle = (): Battle => ({
  groupId: YARD_GROUP,
  gap: 0.4,
  pressing: { max: 4, within: 6 },
  yard: { blocks: Object.values(YARD_BLOCKS).map(({ leader, men }) => ({ leader: leader.id, ranks: [...men.ids] })), raiseSec: 0, waysPerStep: 3 },
  // (two turns: the archers' arrows, and everybody else)
  lanes: { far: [...YARD_BLOCKS.A.men.ids], sep: 1 },
  ground: yardGround(),
});
