// The combat kit: one per Sim — the player's combat module + the shuriken factory, sharing a registry of the live
// shurikens the factory created (the access path for cutting enemy shurikens out of the air). Owned by combat.
import type { ProjectileLike } from '../../core/contract';
import type { ShurikenFactory } from '../shared/enemy';
import type { CombatKit } from '../shared/player';
import { createPlayerCombat, type PlayerCombat } from './playerCombat';
import { createShuriken } from './shuriken';

export interface CombatKitEx extends CombatKit {
  combat: PlayerCombat;
}

export function createCombatKit(): CombatKitEx {
  const live: ProjectileLike[] = [];
  const projectiles = (): readonly ProjectileLike[] => {
    let n = 0;
    for (const p of live) if (p.alive()) live[n++] = p;
    live.length = n;
    return live;
  };
  const shuriken: ShurikenFactory = (ctx, spec) => {
    const p = createShuriken(ctx, spec);
    projectiles(); // prune while we are here
    live.push(p);
    return p;
  };
  return { combat: createPlayerCombat({ shuriken, projectiles }), shuriken, projectiles };
}
