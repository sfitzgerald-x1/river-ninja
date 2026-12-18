// THE DRAGON EMPRESS (boss 2). Public API: `createDragonEmpress` (an EnemyFactory; spawn kind 'shogun', boss 'dragonEmpress').
import type { EnemyFactory } from '../shared/enemy';
import { createDragonEmpress as create } from './empress';

export const createDragonEmpress: EnemyFactory = create;
export { EmpressActor, EMPRESS_AI, isEmpress, resetTune, TUNE, type EmpressDebug, type Effect, type Pattern } from './empress';
export { CHANNEL, COURT, empressCourt, PILLAR_TAG, type CourtOptions } from './court';
