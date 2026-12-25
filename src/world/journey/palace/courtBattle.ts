// THE BATTLE IN THE TEMPLE's GARDEN, switched off: its eight as ONE battle on one ground, the plan's `ground` and the avenue with the berserker's house, but not the
// terrace he comes in over (the Mechanics Lead's page for the garden, 2026-12-23). Outside the garden wall round it the battle ends. They share one turn. `keeps`: whoever has fallen stays down and whoever is hurt stays hurt for the whole attempt; his
// death or a load makes everybody whole. THE ACTS AND THE WAVES ARE NOT HERE YET: they are the battle's runner's. Until they are, nobody opens the berserker's gate.
// THE GATE DOES NOT WAIT FOR THE BATTLE: it opens when the three keepers have fallen, their people standing or not (`COURT_GATE`).
import type { Battle, Level } from '../../../core/contract';
import { box3, type Box3, type Vec3 } from '../../../core/math';
import { palaceLift } from './graph';
import { COURT_GATE, COURT_POSTS, GARDEN_GROUND, SORCERESS_DUEL } from './courtKeepers';
import { GARDEN_PLAN } from './gardenPlan';

/** THE SWITCH. Without it the eight are an ordinary group. Asked by nobody in the game yet: the tests place the battle themselves. */
export const COURT_BATTLE_ON = { on: false };
/** the group all eight are in */
export const COURT_BATTLE_GROUP = 530;
/** s between the end of one attack and the next warning, whoever's (the Lead's first guess; the count may lengthen it) */
export const COURT_BATTLE_GAP = 0.4;

/** Where the sorceress fights once she is down, on the finished level: the middle of her duel's ground. Without a fighting place of her own her class puts her down
 *  on the ground under the balcony at once, 4.8 m below her post: a test that places her without the battle gives her this one. */
export function sorceressFightsAt(level: Level): Vec3 {
  const D = SORCERESS_DUEL;
  return { x: (D.min.x + D.max.x) / 2, y: GARDEN_PLAN.floor + palaceLift(level), z: (D.min.z + D.max.z) / 2 };
}

/** On the finished level with the garden built and its eight placed: one group, the sorceress's fighting ground below, the gate's group, the battle. */
export function placeCourtBattle(level: Level): Battle {
  const ids = COURT_POSTS.map((p) => p.id), all = level.spawns.enemies.filter((e) => ids.includes(e.id)), gate = level.barredGates?.find((g) => g.id === COURT_GATE.id);
  if (all.length !== COURT_POSTS.length || !gate?.keepers) throw new Error(`the temple's court: ${all.length} of its ${COURT_POSTS.length} are placed, its gate ${gate ? 'waits for no keepers' : 'is missing'}`);
  // (every height in `courtKeepers.ts` is the one the palace was built at; the new valley lifts the finished level)
  const up = palaceLift(level), lifted = (g: Box3) => box3(g.min.x, g.min.y + up, g.min.z, g.max.x, g.max.y + up, g.max.z);
  for (const e of all) e.groupId = COURT_BATTLE_GROUP;
  // (she waits on the balcony and fights below)
  all.find((e) => e.id === 3084)!.fightAt = sorceressFightsAt(level);
  gate.groups = [COURT_BATTLE_GROUP];
  const battle: Battle = { groupId: COURT_BATTLE_GROUP, gap: COURT_BATTLE_GAP, keeps: true, ground: GARDEN_GROUND.map(lifted) };
  level.battles = [...(level.battles ?? []), battle];
  return battle;
}
