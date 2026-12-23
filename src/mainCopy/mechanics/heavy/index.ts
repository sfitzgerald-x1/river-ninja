// Heavy samurai class (3D): a blue-armoured gate guard with a two-handed nōdachi — slow, armoured, poise-based, three
// heavy telegraphed strikes (2 pips) and an anti-spam shove. Public API: `createHeavy` (an EnemyFactory; wire it with byClass).
import type { EnemyFactory } from '../shared/enemy';
import { createHeavy as create } from './heavy';

export const createHeavy: EnemyFactory = create;
export { HeavyActor, HEAVY_AI, HEAVY_ATTACKS, isHeavy, type HeavyAttack, type HeavyDebug } from './heavy';
