// Component registry for the integrated game. Owned by the captain.
// Each entry points at the real module once its branch is merged into main; until then a stub.
// Swapping a stub for the real thing is a small change here.
import type { PlayerCombatModule } from '../mechanics/shared/player';
import type { Actor, BossId, CharacterRenderer, Hud, HudView, Level, PostProcessor, VfxSystem, WorldRenderer } from '../core/contract';
import type { Sim } from '../core/sim';
import { InkCharacterRenderer } from '../render/characters';
import { createShogun } from '../mechanics/boss';
import { createCombatKit } from '../mechanics/combat';
import { createArcher } from '../mechanics/archer';
import { createNinja } from '../mechanics/enemies';
import { createHeavy } from '../mechanics/heavy';
import { createPhantom } from '../mechanics/phantom';
import { createHollowRonin } from '../mechanics/ronin';
import { createPlayer } from '../mechanics/player';
import { buildHudView, byClass, spawnEnemies, type EnemyFactory } from '../mechanics/shared/enemy';
import { InkPost } from '../render/ink';
import { InkVfx } from '../render/vfx';
import { InkWorldRenderer } from '../render/world';
import { buildRiverValley } from '../world';
import { makeTestLevel } from '../core/testLevel';
import { InkHud } from '../ui';

const landed: Record<string, boolean> = {
  'world layout': true,
  'ink world art': true,
  characters: true,
  'VFX & HUD': true,
  movement: true,
  combat: true,
  enemies: true,
  boss: true,
};

/** Route `kind: 'shogun'` spawns by `EnemySpawn.boss` to each boss's module; unlisted bosses use `fallback`. */
export function byBoss(bosses: Partial<Record<BossId, EnemyFactory>>, fallback: EnemyFactory): EnemyFactory {
  return (spawn, level, deps) => (spawn.boss ? (bosses[spawn.boss] ?? fallback) : fallback)(spawn, level, deps);
}

// One combat kit per Sim: player combat + the shuriken factory share its registry.
let kit = createCombatKit();

export const components = {
  // ?test=1 loads the greybox test range instead (handy for checking a single mechanic).
  buildLevel: (): Level => (new URLSearchParams(location.search).has('test') ? makeTestLevel() : buildRiverValley()),
  /** `wrapCombat` (optional): an input-mapping layer around the combat module (the steering movement's SteerDriver). */
  createPlayer(sim: Sim, level: Level, wrapCombat?: (c: PlayerCombatModule) => PlayerCombatModule): Actor {
    kit = createCombatKit();
    const p = createPlayer({ spawn: level.spawns.player, yaw: level.spawns.playerYaw, combat: wrapCombat ? wrapCombat(kit.combat) : kit.combat });
    sim.add(p); // player first: enemies see this step's player state
    // subscribe the player to game events now, so a playerSpawn emitted before the first fixed step is not lost
    (p as { bindEvents?: (events: Sim['events']) => void }).bindEvents?.(sim.events);
    return p;
  },
  spawnEnemies(sim: Sim, level: Level): void {
    // enemy classes by EnemySpawn.ninjaClass; classes whose module has not landed yet (archer) fall back to blades
    const ninja = byClass({ blade: createNinja, archer: createArcher, heavy: createHeavy, phantom: createPhantom });
    const shogun = byBoss({ hollowRonin: createHollowRonin }, createShogun);
    spawnEnemies(level, { ninja, shogun }, { shuriken: kit.shuriken }, (a) => sim.add(a));
  },
  createWorldRenderer: (): WorldRenderer => new InkWorldRenderer(),
  createCharacterRenderer: (): CharacterRenderer => new InkCharacterRenderer(),
  createVfx: (): VfxSystem | null => new InkVfx(),
  createHud: (): Hud | null => new InkHud(),
  createPost: (): PostProcessor | null => new InkPost(),
  hudView(sim: Sim, paused: boolean): HudView {
    const p = sim.player;
    return buildHudView(sim.actors, p, paused);
  },
  status(): string[] {
    const pending = Object.entries(landed)
      .filter(([, v]) => !v)
      .map(([k]) => k);
    return pending.length ? [`<b>3D scaffold.</b> Not merged yet (greybox stand-ins): ${pending.join(', ')}`] : ['All components integrated.'];
  },
};
