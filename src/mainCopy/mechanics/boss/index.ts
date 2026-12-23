// Shogun boss module (3D). Plan §5. Wire it with spawnEnemies(level, { shogun: createShogun }, deps, add).
import type { EnemyFactory } from '../shared/enemy';
import { makeShogun } from './shogun';

/** EnemyFactory for `kind: 'shogun'` spawns. Returns a BossActor (actor id = spawn.id, arena = fortOf(level, spawn)). */
export const createShogun: EnemyFactory = (spawn, level) => makeShogun(spawn, level);

export { Shogun, makeShogun, type ShogunDebug, type ShogunState } from './shogun';
export { ATTACKS, BOSS_VISION, CHEST_HEIGHT, reachableSlamCenter, slamCenter, sweepWedge, telegraphFor, type AttackDef, type AttackId } from './attacks';

// THE SHOGUN, REDESIGNED — the run's final boss (spawn `boss: 'shogun'`); see ./master.
export { createShogunMaster, isShogunMaster, MASTER_AI, ShogunMaster, type MasterAttack, type MasterDebug } from './master';
