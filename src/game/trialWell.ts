// TRIAL ONLY (rn/game-well-trial, never merged): the user tries ONE well, at the Mourners' graveyard. Every new run starts at the way in, as a
// normal run, so that it is saved and a reload is a real one (a practice start saves nothing). Five reds stand in for the mourners (mourners.ts).
import type { Level } from '../core/contract';
import { yawOf } from '../core/math';
import { Heightfield } from '../core/terrain';

/** The Mourners' battle (mourners.ts). */
export const TRIAL_BATTLE = 7701;
/** The fork before the graveyard's trail (forestHunt.design.ts, J19), and the trail's bend he looks toward. */
const START = { x: 97, z: 595 }, TOWARD = { x: 105.2, z: 587 };
/** m round the clearing's middle in which nobody but the five stands: a hunter on alert would keep him from drinking. */
const QUIET = { x: 98, z: 563, r: 60 };

/** With `?well=open`: he starts here, before the well. */
const AT_WELL = { x: 96.6, z: 565 };

/** Right after the level is there, before anything reads its spawns. `?reds=1`: one opponent instead of five, to see the well soon.
 *  True with `?well=open`: a new run starts at the well, with the battle won. */
export function trialWell(level: Level, params = new URLSearchParams()): boolean {
  const battle = level.battles?.find((b) => b.groupId === TRIAL_BATTLE), open = params.get('well') === 'open';
  if (!battle?.well) return console.error('[trial] the graveyard has no battle with a well: nothing changed'), false;
  const [from, to] = open ? [AT_WELL, battle.well] : [START, TOWARD];
  level.spawns.player = { x: from.x, y: new Heightfield(level.terrain).height(from.x, from.z), z: from.z };
  level.spawns.playerYaw = yawOf({ x: to.x - from.x, y: 0, z: to.z - from.z });
  level.spawns.enemies = level.spawns.enemies.filter((e) => e.groupId === battle.groupId || Math.hypot(e.pos.x - QUIET.x, e.pos.z - QUIET.z) > QUIET.r);
  if (params.get('reds') === '1') level.spawns.enemies = level.spawns.enemies.filter((e) => e.groupId !== battle.groupId || e.id === battle.opening?.first);
  return open;
}
