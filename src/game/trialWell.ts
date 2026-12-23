// TRIAL ONLY (rn/game-well-trial, never merged): the user tries ONE well, at the Mourners' graveyard. Every new run starts at the way in, as a
// normal run, so that it is saved and a reload is a real one (a practice start saves nothing). Five reds stand in for the mourners (mourners.ts).
import type { Level } from '../core/contract';
import { yawOf } from '../core/math';
import { Heightfield } from '../core/terrain';

/** The fork before the graveyard's trail (forestHunt.design.ts, J19), and the trail's bend he looks toward. */
const START = { x: 97, z: 595 }, TOWARD = { x: 105.2, z: 587 };
/** m round the clearing's middle in which nobody but the five stands: a hunter on alert would keep him from drinking. */
const QUIET = { x: 98, z: 563, r: 60 };

/** Right after the level is there, before anything reads its spawns. `reds`: '1' = one opponent instead of five, to see the well soon. */
export function trialWell(level: Level, reds: string | null = null): void {
  const battle = level.battles?.find((b) => b.groupId === 7701);
  if (!battle) return console.error('[trial] the graveyard has no battle: nothing changed');
  level.spawns.player = { x: START.x, y: new Heightfield(level.terrain).height(START.x, START.z), z: START.z };
  level.spawns.playerYaw = yawOf({ x: TOWARD.x - START.x, y: 0, z: TOWARD.z - START.z });
  level.spawns.enemies = level.spawns.enemies.filter((e) => e.groupId === battle.groupId || Math.hypot(e.pos.x - QUIET.x, e.pos.z - QUIET.z) > QUIET.r);
  if (reds === '1') level.spawns.enemies = level.spawns.enemies.filter((e) => e.groupId !== battle.groupId || e.id === battle.opening?.first);
}
