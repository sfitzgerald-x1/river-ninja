// The SORCERER enemy class. Public API: `createSorcerer` (an EnemyFactory): byClass({ …, sorcerer: createSorcerer }).
import type { EnemyFactory } from '../shared/enemy';
import { createSorcerer as create } from './sorcerer';

export const createSorcerer: EnemyFactory = create;
export { isSorcerer, SorcererActor, SORCERER_AI, type SorcererDebug } from './sorcerer';
export { CLOSE, SORCERER, type Spell } from './spells';
export { FLIGHT, Ground } from './flight';
export { beginWarp, cancelWarp, pickWarpSpot, stepWarp, WARP, warpPresence, type WarpSpotOpts, type WarpState } from './warp';
