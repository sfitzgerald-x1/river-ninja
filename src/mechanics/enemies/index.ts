// Enemy ninjas & stealth AI. Public API: `createNinja` (an EnemyFactory) — see docs/mechanics/plan.md §4.
import type { EnemyFactory } from '../shared/enemy';
import { createNinja as create } from './ninja';

export const createNinja: EnemyFactory = create;
export { NinjaActor, NINJA_AI, isNinja, type NinjaDebug, type NinjaRole } from './ninja';
export { Squad, squadFor, squadsOf, FLANK_SPACING, type SquadMember } from './squad';
