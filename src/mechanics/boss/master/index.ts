// THE SHOGUN, REDESIGNED (the run's final boss; plan §11.4 item 4): a master of combat. Spawn `kind: 'shogun',
// boss: 'shogun'`. The legacy brute (createShogun in ../shogun.ts) is untouched.
import type { EnemyFactory } from '../../shared/enemy';
import { makeShogunMaster } from './master';

export const createShogunMaster: EnemyFactory = (spawn, level, deps) => makeShogunMaster(spawn, level, deps);
export { isShogunMaster, MASTER_AI, MH, MR, ShogunMaster, type MasterAttack, type MasterDebug } from './master';
