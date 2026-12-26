// THE DRILL YARD AS ONE BATTLE (the user, 2026-12-26): four leaders with eight men each, 36 in all, and everybody comes at the first alarm.
// Positions, facings and reasons: the Bandit coder's page (drill-yard-36). Nothing built in the yard moves for it.
// Laid out as a fan round the gate he comes in by (the captain, 2026-12-26): from the sanmon, looking straight ahead, he sees them at once; the men on the floor have their backs to him, the archers on the walk behind them face him.
//   C  the blue knight and eight reds, in the middle, 12 m from the shrine
//   D  the lieutenant and eight bandits, a column between the reds and the dais
//   B  the ronin and eight white assassins, on the dais's near corner       A  the berserker at the drill posts, his eight archers in a row on the south walk above him
// The men stand in rows, their leader before them. The blocks are 6 m and more apart, none looks into another or at the doorstep, and nobody stands within 5 m of the south walk's edge.
// It begins with the alarm, not on a mark. The five who stood here before keep their ids (3004-3006 among C's reds, 3007 and 3008 among B's whites).
import type { Battle, NinjaClass } from '../../../core/contract';
import { box3, yawOf, type Box3 } from '../../../core/math';
import { DRILL_YARD } from './drillYard';
import { LADDER } from './kit';
import type { GarrisonPost } from './garrison';

export const YARD_GROUP = 501;
const FLOOR = 68, SOUTH = yawOf({ x: 0, y: 0, z: 1 }), NORTH = yawOf({ x: 0, y: 0, z: -1 }), WEST = yawOf({ x: -1, y: 0, z: 0 });

interface Block {
  /** `hpMul`: his health in the garden (berserker 400, knight 270, ronin 165) */
  leader: { id: number; class: NinjaClass; at: [number, number]; hpMul?: number; /** absent = as his men */ yaw?: number };
  men: { class: NinjaClass; ids: number[] };
  /** where the men's columns (x) and rows (z) stand; `ids` go row by row */
  x: number[]; z: number[];
  y: number;
  yaw: number;
}
const from = (id: number, n: number): number[] => Array.from({ length: n }, (_, i) => id + i);
export const YARD_BLOCKS: Record<'A' | 'B' | 'C' | 'D', Block> = {
  // (each archer at his own gap in the south walk's low battlements, looking down the way the player comes in)
  A: { leader: { id: 3400, class: 'berserker', at: [43, 810.2], hpMul: 2, yaw: SOUTH }, men: { class: 'archer', ids: from(3401, 8) }, x: [12.25, 16.25, 20.25, 24.25, 28.25, 32.25, 36.25, 40.25], z: [819.6], y: LADDER.deck, yaw: NORTH },
  B: { leader: { id: 3409, class: 'wanderer', at: [10.3, 807.5], hpMul: 1.5 }, men: { class: 'phantom', ids: [3007, 3008, ...from(3410, 6)] }, x: [11.9, 13.5], z: [803, 804.5, 806, 807.5], y: DRILL_YARD.dais.top, yaw: WEST },
  C: { leader: { id: 3416, class: 'heavy', at: [30.9, 813.2], hpMul: 1.5 }, men: { class: 'blade', ids: [3004, 3005, 3006, ...from(3417, 5)] }, x: [28.1, 29.9, 31.7, 33.5], z: [809, 810.9], y: FLOOR, yaw: SOUTH },
  // (the lieutenant keeps his 130)
  D: { leader: { id: 3422, class: 'lieutenant', at: [21.3, 813.4] }, men: { class: 'bandit', ids: from(3423, 8) }, x: [20.3, 22.1], z: [807.1, 808.7, 810.3, 811.9], y: FLOOR, yaw: SOUTH },
};

export const YARD_POSTS: readonly GarrisonPost[] = Object.values(YARD_BLOCKS).flatMap(({ leader: l, men, x, z, y, yaw }): GarrisonPost[] => [
  { id: l.id, space: 'KD', group: YARD_GROUP, class: l.class, at: [l.at[0], y, l.at[1]], yaw: l.yaw ?? yaw, rest: 'drill', ...(l.hpMul ? { hpMul: l.hpMul } : {}) },
  ...men.ids.map((id, i): GarrisonPost => ({ id, space: 'KD', group: YARD_GROUP, class: men.class, at: [x[i % x.length], y, z[Math.floor(i / x.length)]], yaw, rest: 'drill', fodder: true, ...(men.class === 'phantom' ? { snowAssassin: true } : {}) })),
]);

/** THE DOORSTEP: the ground before the sanmon with the shrine, outside the battle */
export const YARD_DOORSTEP = { x0: 24, x1: 33, z1: 799 };
/** The battle's ground: the yard's floor but for the doorstep, and both wall-walks, so that nobody steps out of it by going up there. */
export function yardGround(): Box3[] {
  const { floor: F, w1, w2 } = DRILL_YARD, S = YARD_DOORSTEP, box = (x0: number, z0: number, x1: number, z1: number): Box3 => box3(x0, 60, z0, x1, 95, z1);
  return [box(F.x0, w1.z0, S.x0, F.z1), box(S.x0, S.z1, S.x1, F.z1), box(S.x1, w1.z0, F.x1, F.z1), box(w2.x0, w2.z0, w2.x1, w2.z1)];
}
/** The first alarm wakes everybody; six press him at once (the runner: the Enemies coder's). The other blocks turn to him and raise their weapons for 1.5 s before they run: the blocks stand so close that this is his time with the first one (the Mechanics Lead). */
export const yardBattle = (): Battle => ({
  groupId: YARD_GROUP,
  gap: 0.4,
  pressing: { max: 6, within: 6 },
  yard: { blocks: Object.values(YARD_BLOCKS).map(({ leader, men }) => ({ leader: leader.id, ranks: [...men.ids] })), raiseSec: 1.5, waysPerStep: 3 },
  // (the archers' arrows have a turn of their own, beside the blades'. Two enemies' hits may fall 0.4 s apart, not 0.8: the user picked "more than four attack at once",
  // and at 0.8 one blade nearly always waited for another. It is never two hearts at once: for 0.8 s after a blow lands nothing hurts him, `hurtInvuln`)
  // (2 s of pause after an arrow, not the battle's 0.4: since the archers shoot past their own side they loosed 16 and 20 a minute, over the captain's bar of
  // 10 to 14, and in one of the two minutes the swords came less often beside them)
  lanes: { far: [...YARD_BLOCKS.A.men.ids], sep: 0.4, gap: 2 },
  ground: yardGround(),
});
