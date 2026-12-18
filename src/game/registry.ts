// Component registry for the integrated game. Owned by the captain.
// Each entry points at the real module once its branch is merged into main; until then a stub.
// Swapping a stub for the real thing is a small change here.
import type { Actor, CharacterRenderer, Hud, HudView, Level, PostProcessor, VfxSystem, WorldRenderer } from '../core/contract';
import type { Sim } from '../core/sim';
import { makeTestLevel } from '../core/testLevel';
import { InkCharacterRenderer } from '../render/characters';
import { createShogun } from '../mechanics/boss';
import { buildHudView, spawnEnemies } from '../mechanics/shared/enemy';
import { stubShuriken } from '../mechanics/shared/testing/stubs';
import { InkPost } from '../render/ink';
import { InkVfx } from '../render/vfx';
import { InkWorldRenderer } from '../render/world';
import { InkHud } from '../ui';
import { DemoPlayer } from './demoPlayer';

const landed: Record<string, boolean> = {
  'world layout': false,
  'ink world art': true,
  characters: true,
  'VFX & HUD': true,
  movement: false,
  combat: false,
  enemies: false,
  boss: true,
};

export const components = {
  buildLevel: (): Level => makeTestLevel(),
  createPlayer(sim: Sim, level: Level): Actor {
    const p = new DemoPlayer(level.spawns.player, level.spawns.playerYaw);
    sim.add(p); // player first: enemies see this step's player state
    return p;
  },
  spawnEnemies(sim: Sim, level: Level): void {
    // ninja: createNinja lands with rn/enemies; shuriken: kit.shuriken lands with rn/combat.
    spawnEnemies(level, { shogun: createShogun }, { shuriken: stubShuriken }, (a) => sim.add(a));
  },
  createWorldRenderer: (): WorldRenderer => new InkWorldRenderer(),
  createCharacterRenderer: (): CharacterRenderer => new InkCharacterRenderer(),
  createVfx: (): VfxSystem | null => new InkVfx(),
  createHud: (): Hud | null => new InkHud(),
  createPost: (): PostProcessor | null => new InkPost(),
  hudView(sim: Sim, paused: boolean): HudView {
    const p = sim.player;
    const hv = buildHudView(sim.actors, p, paused);
    // DemoPlayer is not a PlayerActor (no hud()); fill the player part until rn/movement lands.
    if (p && hv.maxHp === 0) return { ...hv, hp: p.hp(), maxHp: p.maxHp() };
    return hv;
  },
  status(): string[] {
    const pending = Object.entries(landed)
      .filter(([, v]) => !v)
      .map(([k]) => k);
    return pending.length ? [`<b>3D scaffold.</b> Not merged yet (greybox stand-ins): ${pending.join(', ')}`] : ['All components integrated.'];
  },
};
