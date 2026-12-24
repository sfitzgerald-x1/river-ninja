// Wisps (the Hollow Ronin's ghost ninjas) are runtime actors of his fight, never authored level spawns. Owned by the captain.
import type { EnemyFactory } from '../mechanics/shared/enemy';

/** A level spawn with `class: 'wisp'` is a data error, rejected loudly here (otherwise `byClass` would silently spawn a
 *  blade in its place). */
export function rejectWispSpawns(factory: EnemyFactory): EnemyFactory {
  return (spawn, level, deps) => {
    if (spawn.class === 'wisp' && !spawn.ground?.length) {
      throw new Error(`EnemySpawn ${spawn.id}: class 'wisp' without ground is a runtime actor of the Hollow Ronin's fight, never an authored level spawn`);
    }
    return factory(spawn, level, deps);
  };
}
