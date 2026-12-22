// The ronin (NinjaClass 'wanderer'): an ordinary enemy with a draw slash, a frontal guard and a shuriken for runners.
// Not the Hollow Ronin (src/mechanics/ronin). Wiring (src/game/registry.ts): byClass({ …, wanderer: createWanderer }).
import type { EnemyFactory } from '../shared/enemy';
import { WandererActor } from './wanderer';

export const createWanderer: EnemyFactory = (spawn, _level, deps) => new WandererActor(spawn, deps);

export { WandererActor, isWanderer, type WandererAction, type WandererDebug } from './wanderer';
export { WANDERER, WANDERER_AI, WANDERER_ROW } from './tuning';
export { RONIN_POST_CLEAR, roninPostProblems } from './placement';
