// Enemy ninjas & stealth AI (3D). Public API: `createNinja` (an EnemyFactory) — see docs/mechanics/plan.md §4.
import type { EnemyFactory } from '../shared/enemy';
import { createNinja as create } from './ninja';

export const createNinja: EnemyFactory = create;
export { NinjaActor, NINJA_AI, isNinja, ninjaForward, type NinjaDebug, type NinjaRole } from './ninja';
export { CLIMB, findClimb, validateClimb, type ClimbPlan } from './climb';
export { forgetSquad, forgetSquads, Squad, squadFor, squadsOf, type SquadMember } from './squad';
export { Steering, STEER, JUMP_CLEARANCE, hazardAt, groundTop, safeFooting, safeTravel, type SteerResult } from './steer';
export { prepareNav } from './nav';
export { alarmProblems } from './alarm';
