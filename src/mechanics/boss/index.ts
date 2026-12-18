// Shogun boss module. Plan §5. The game / POC pages wire it with spawnEnemies(level, { shogun: createShogun }, deps, add).
import type { EnemyFactory } from '../shared/enemy';
import { makeShogun } from './shogun';

/** EnemyFactory for `kind: 'shogun'` spawns. Returns a BossActor (actor id = spawn.id, arena = fortOf(level, spawn)). */
export const createShogun: EnemyFactory = (spawn, level) => makeShogun(spawn, level);

export { Shogun, makeShogun, type ShogunDebug, type ShogunState } from './shogun';
export { ATTACKS, HALF_W, WAVE_W, BOSS_VISION, LEASH_TIME, ROAR_TIME, telegraphFor, type AttackDef, type AttackId } from './attacks';
