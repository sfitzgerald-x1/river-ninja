// Bandit module (plan §11.4 boss 1): the bandit grunt (NinjaClass 'bandit') and THE BANDIT KING.
// Wiring (src/game/registry.ts): ninja: byClass({ …, bandit: createBandit }),
//   shogun: byBoss({ …, banditKing: createBanditKing }, createShogun) — `withBanditKing(fallback)` is the same routing
//   for callers without byBoss (the POC and the tests use it).
import type { EnemyFactory } from '../shared/enemy';
import { createBanditActor } from './bandit';

/** EnemyFactory for `class: 'bandit'` ninja spawns. */
export const createBandit: EnemyFactory = createBanditActor;

export { BanditActor, BANDIT_AI, isBandit, type BanditDebug } from './bandit';
export { CAMP, campLevel, campFort, campSolids, campfireBandits, kingSpawn, type CampOptions } from './arena';
export { BanditKing, createBanditKing, isKing, KING_AI, makeBanditKing, withBanditKing, type KingAttack, type KingDebug, type KingOptions, type KingState } from './king';
export { createLieutenant, isLieutenant, LIEUTENANT, LieutenantActor } from './lieutenant';
