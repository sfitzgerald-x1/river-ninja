// Headless (node / vitest) stand-ins for the perf budget tests: the game's sim wiring without the browser (the real
// player, combat kit and every enemy class + boss, like src/game/registry.ts), a scripted player on the route rail, and
// a no-op 2D canvas so the ink world renderer can build its scene graph without a DOM.
import type { Actor, BossId, HitResult, Level } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { emptyInput } from '../core/input';
import { Sim } from '../core/sim';
import { createArcher } from '../mechanics/archer';
import { createBandit, createBanditKing } from '../mechanics/bandit';
import { createShogun } from '../mechanics/boss';
import { createCombatKit } from '../mechanics/combat';
import { createNinja } from '../mechanics/enemies';
import { createHeavy } from '../mechanics/heavy';
import { createPhantom } from '../mechanics/phantom';
import { createPlayer } from '../mechanics/player';
import { createHollowRonin } from '../mechanics/ronin';
import { byClass, spawnEnemies, type EnemyFactory } from '../mechanics/shared/enemy';
import { Rail, type RailPoint } from './route';

function byBoss(bosses: Partial<Record<BossId, EnemyFactory>>, fallback: EnemyFactory): EnemyFactory {
  return (spawn, level, deps) => (spawn.boss ? (bosses[spawn.boss] ?? fallback) : fallback)(spawn, level, deps);
}

export interface GameSim {
  sim: Sim;
  player: Actor;
  /** Advance one fixed step with the player railed `speed` m/s further along the route. */
  step(): void;
  /** metres travelled along the route */
  s: number;
  rail: Rail;
}

/** The integrated game's sim for `level` (same factories as the registry), the player invulnerable on the route rail. */
export function gameSim(level: Level, route: readonly RailPoint[], speed = 9): GameSim {
  const sim = new Sim(level);
  const kit = createCombatKit();
  const player = createPlayer({ spawn: level.spawns.player, yaw: level.spawns.playerYaw, combat: kit.combat });
  sim.add(player);
  (player as { bindEvents?: (e: Sim['events']) => void }).bindEvents?.(sim.events);
  player.receiveHit = (): HitResult => ({ applied: false, damage: 0, killed: false });
  const ninja = byClass({ blade: createNinja, archer: createArcher, heavy: createHeavy, phantom: createPhantom, bandit: createBandit });
  const shogun = byBoss({ hollowRonin: createHollowRonin, banditKing: createBanditKing }, createShogun);
  spawnEnemies(level, { ninja, shogun }, { shuriken: kit.shuriken }, (a) => sim.add(a));
  const rail = new Rail(route);
  let y = player.pos.y;
  const input = emptyInput();
  const g: GameSim = {
    sim,
    player,
    rail,
    s: 0,
    step() {
      g.s = Math.min(rail.length, g.s + speed * FIXED_DT);
      const p = rail.sample(g.s);
      y = sim.physics.groundHeight(p.x, p.z, y + 2.5).y;
      player.pos.x = p.x;
      player.pos.y = y;
      player.pos.z = p.z;
      player.vel.x = Math.sin(p.yaw) * speed;
      player.vel.y = 0;
      player.vel.z = Math.cos(p.yaw) * speed;
      sim.step(input, FIXED_DT);
    },
  };
  return g;
}

/** Install a no-op `document.createElement('canvas')` (2D context that draws nothing) when there is no DOM. */
export function stubCanvas(): void {
  const G = globalThis as Record<string, unknown>;
  if (G.document) return;
  const make = () => {
    const c: Record<string, unknown> = { width: 1, height: 1, style: {} };
    const grad = { addColorStop() {} };
    const ctx = new Proxy({ canvas: c } as Record<string | symbol, unknown>, {
      get(t, k) {
        if (k in t) return t[k];
        if (k === 'getImageData' || k === 'createImageData')
          return (_a: number, _b: number, w = c.width as number, h = c.height as number) => ({ width: w, height: h, data: new Uint8ClampedArray(Math.max(4, w * h * 4)) });
        if (k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createPattern' || k === 'createConicGradient') return () => grad;
        if (k === 'measureText') return () => ({ width: 0 });
        return () => undefined;
      },
      set(t, k, v) {
        t[k] = v;
        return true;
      },
    });
    c.getContext = () => ctx;
    c.addEventListener = () => undefined;
    return c;
  };
  G.document = { createElement: (n: string) => (n === 'canvas' ? make() : { style: {} }) };
}
