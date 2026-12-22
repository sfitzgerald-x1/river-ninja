// The Berserker (NinjaClass 'berserker'): a smaller Bandit King who teaches the King's rush, chop and combo.
// Wiring (src/game/registry.ts): byClass({ …, berserker: createBerserker }).
import type { EnemyFactory } from '../shared/enemy';
import { BerserkerActor } from './berserker';

export const createBerserker: EnemyFactory = (spawn) => new BerserkerActor(spawn);

export { BerserkerActor, BERSERKER_CHOP_REACH, isBerserker, type BerserkerAction, type BerserkerAttack, type BerserkerDebug } from './berserker';
export { BERSERKER, BERSERKER_AI } from './tuning';
