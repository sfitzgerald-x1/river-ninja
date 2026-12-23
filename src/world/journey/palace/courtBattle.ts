// THE BATTLE OF THE TEMPLE's COURT, switched off: the eight of `courtKeepers.ts` as ONE battle with three companies, each on its own ground (the Mechanics
// Lead, 2026-12-23; docs/mechanics/battle-companies.md). They share one turn, so he meets one warning at a time; only the company on whose ground he stands
// begins anything. `keeps`: whoever has fallen stays down and whoever is hurt stays hurt for the whole attempt; his death or a load makes everybody whole.
// THE GATE DOES NOT WAIT FOR THE BATTLE: it opens when the three keepers have fallen, their people standing or not (`COURT_GATE`).
import type { Battle, Level } from '../../../core/contract';
import { COURT_GATE, COURT_GROUNDS, COURT_POSTS, SORCERESS_DUEL } from './courtKeepers';

/** THE SWITCH. Without it the eight are three ordinary groups. Asked by nobody in the game yet: the tests place the battle themselves. */
export const COURT_BATTLE_ON = { on: false };
/** All eight in one group, as a battle needs it: the ronin's number */
export const COURT_BATTLE_GROUP = 530;
/** s between the end of one attack and the next warning, whoever's (the Lead's first guess; the count may lengthen it) */
export const COURT_BATTLE_GAP = 0.4;

/** On the finished level with the court built and its eight placed: one group, the sorceress's fighting ground below, the gate's group, the battle. */
export function placeCourtBattle(level: Level): Battle {
  const ids = COURT_GROUNDS.flatMap((c) => c.ids), eight = level.spawns.enemies.filter((e) => ids.includes(e.id)), gate = level.barredGates?.find((g) => g.id === COURT_GATE.id);
  if (eight.length !== COURT_POSTS.length || !gate?.keepers) throw new Error(`the temple's court: ${eight.length} of its ${COURT_POSTS.length} are placed, its gate ${gate ? 'waits for no keepers' : 'is missing'}`);
  for (const e of eight) e.groupId = COURT_BATTLE_GROUP;
  // (she waits on the balcony and fights below: without a fighting place of her own her class puts her down on the ground under it)
  const D = SORCERESS_DUEL, her = eight.find((e) => e.id === 3084)!;
  her.fightAt = { x: (D.min.x + D.max.x) / 2, y: 68, z: (D.min.z + D.max.z) / 2 };
  gate.groups = [COURT_BATTLE_GROUP];
  const battle: Battle = { groupId: COURT_BATTLE_GROUP, gap: COURT_BATTLE_GAP, keeps: true, companies: COURT_GROUNDS.map(({ ids: members, ground }) => ({ ids: [...members], ground: [...ground] })) };
  level.battles = [...(level.battles ?? []), battle];
  return battle;
}
