// THE HOLLOW RONIN (boss 3): a teleporting katana boss backed by phantoms — POISED (he evades any hit that would land)
// vs EXPOSED (0.9 s after every teleport of his own and during recoveries). Public API: `createHollowRonin` (an
// EnemyFactory for spawns `kind: 'shogun', boss: 'hollowRonin'`). See docs/mechanics/plan.md §11.4 item 3.
import type { EnemyFactory } from '../shared/enemy';
import { createHollowRonin as create } from './ronin';

export const createHollowRonin: EnemyFactory = create;
export { HollowRonin, isHollowRonin, RONIN_AI, type RoninDebug } from './ronin';
