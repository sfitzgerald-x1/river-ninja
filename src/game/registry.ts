// Component registry for the integrated game. Owned by the captain.
// Each entry points at the real module once its branch is merged into main; until then a stub.
// Swapping a stub for the real thing is a small change here.
import type { Actor, CharacterRenderer, Hud, HudView, Level, PostProcessor, VfxSystem, WorldRenderer } from '../core/contract';
import { GreyboxWorld } from '../core/greybox';
import type { Sim } from '../core/sim';
import { makeTestLevel } from '../core/testLevel';
import { InkCharacterRenderer } from '../render/characters';
import { InkVfx } from '../render/vfx';
import { InkHud } from '../ui';
import { DemoPlayer } from './demoPlayer';

const landed: Record<string, boolean> = {
  'world layout': false,
  'ink world art': false,
  characters: true,
  'VFX & HUD': true,
  movement: false,
  combat: false,
  enemies: false,
  boss: false,
};

export const components = {
  buildLevel: (): Level => makeTestLevel(),
  createPlayer(sim: Sim, level: Level): Actor {
    const p = new DemoPlayer(level.spawns.player, level.spawns.playerYaw);
    sim.add(p); // player first: enemies see this step's player state
    return p;
  },
  spawnEnemies(_sim: Sim, _level: Level): void {},
  createWorldRenderer: (): WorldRenderer => new GreyboxWorld(),
  createCharacterRenderer: (): CharacterRenderer => new InkCharacterRenderer(),
  createVfx: (): VfxSystem | null => new InkVfx(),
  createHud: (): Hud | null => new InkHud(),
  createPost: (): PostProcessor | null => null,
  hudView(sim: Sim, paused: boolean): HudView {
    const p = sim.player;
    return { hp: p?.hp() ?? 0, maxHp: p?.maxHp() ?? 0, shuriken: 0, shurikenMax: 0, charge: 0, boss: null, hidden: false, prompt: null, lockOn: null, paused, dead: false };
  },
  status(): string[] {
    const pending = Object.entries(landed)
      .filter(([, v]) => !v)
      .map(([k]) => k);
    return pending.length ? [`<b>3D scaffold.</b> Not merged yet (greybox stand-ins): ${pending.join(', ')}`] : ['All components integrated.'];
  },
};
