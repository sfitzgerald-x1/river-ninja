// Component registry for the integrated game. Owned by the captain.
// Each entry points at the real module once its branch is merged into main; until then a stub.
// Swapping a stub for the real thing is a small change here.
import type { Actor, CharacterRenderer, Hud, HudView, Level, PostProcessor, VfxSystem, WorldRenderer } from '../core/contract';
import type { Sim } from '../core/sim';
import { makeTestLevel } from '../core/testLevel';
import { InkCharacterRenderer } from '../render/characters';
import { createShogun } from '../mechanics/boss';
import { createCombatKit } from '../mechanics/combat';
import { buildHudView, spawnEnemies } from '../mechanics/shared/enemy';
import { StubPlayer } from '../mechanics/shared/testing/stubs';
import { InkPost } from '../render/ink';
import { InkVfx } from '../render/vfx';
import { InkWorldRenderer } from '../render/world';
import { InkHud } from '../ui';

const landed: Record<string, boolean> = {
  'world layout': false,
  'ink world art': true,
  characters: true,
  'VFX & HUD': true,
  movement: false,
  combat: true,
  enemies: false,
  boss: true,
};

// One combat kit per Sim: player combat + the shuriken factory share its registry.
let kit = createCombatKit();

export const components = {
  buildLevel: (): Level => makeTestLevel(),
  createPlayer(sim: Sim, level: Level): Actor {
    kit = createCombatKit();
    // StubPlayer (shared reference motor) until rn/movement lands; then createPlayer({ spawn, yaw, combat: kit.combat }).
    const p = new StubPlayer({ spawn: level.spawns.player, yaw: level.spawns.playerYaw, combat: kit.combat });
    sim.add(p); // player first: enemies see this step's player state
    return p;
  },
  spawnEnemies(sim: Sim, level: Level): void {
    // ninja: createNinja lands with rn/enemies.
    spawnEnemies(level, { shogun: createShogun }, { shuriken: kit.shuriken }, (a) => sim.add(a));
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
