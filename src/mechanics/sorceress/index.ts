// The SORCERESS enemy class. Public API: `createSorceress` (an EnemyFactory): byClass({ …, sorceress: createSorceress }).
import type { EnemyFactory } from '../shared/enemy';
import { createSorceress as create } from './sorceress';

export const createSorceress: EnemyFactory = create;
export { isSorceress, SorceressActor, type SorceressDebug } from './sorceress';
export { SORCERESS, type LightPhase, type SorceressSpell, type WardState } from './spells';
