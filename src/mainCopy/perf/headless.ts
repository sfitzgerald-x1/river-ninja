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

/** Install a no-op `document.createElement('canvas')` (2D context that draws nothing) when there is no DOM, and a no-op
 *  `Path2D` (the court's dragon seal is painted with them) when there is none. */
export function stubCanvas(): void {
  const G = globalThis as Record<string, unknown>;
  G.Path2D ??= class {
    addPath() {}
    moveTo() {}
    lineTo() {}
    arc() {}
    arcTo() {}
    ellipse() {}
    rect() {}
    roundRect() {}
    quadraticCurveTo() {}
    bezierCurveTo() {}
    closePath() {}
  };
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
  // an <img> that "decodes" to 1×1 without reading anything: textures exist (so their owners can dispose them) but
  // carry no pixels; nothing is uploaded headless
  const img = () => {
    const on: Record<string, ((e: unknown) => void)[]> = {};
    const el: Record<string, unknown> = {
      style: {},
      width: 1,
      height: 1,
      naturalWidth: 1,
      naturalHeight: 1,
      addEventListener: (t: string, f: (e: unknown) => void) => (on[t] ??= []).push(f),
      removeEventListener: (t: string, f: (e: unknown) => void) => (on[t] = (on[t] ?? []).filter((g) => g !== f)),
    };
    Object.defineProperty(el, 'src', { set: () => setTimeout(() => (on.load ?? []).forEach((f) => f({ type: 'load' })), 0) });
    return el;
  };
  G.document = {
    createElement: (n: string) => (n === 'canvas' ? make() : n === 'img' ? img() : { style: {} }),
    createElementNS: (_ns: string, n: string) => (n === 'canvas' ? make() : n === 'img' ? img() : { style: {} }),
  };
  G.self ??= globalThis;
}

/**
 * Serve the shipped `public/` assets to three's loaders in node: relative URLs resolve against a local origin and
 * `fetch` reads the file from disk (`root` = the repo's public/ directory). Images are not decoded (no DOM): textures
 * stay empty, geometry / materials / instancing are the shipped ones. Returns the undo.
 */
export async function serveShippedAssets(root: string): Promise<() => void> {
  const fs = (await import(/* @vite-ignore */ 'node:fs/promises' as string)) as { readFile(p: string): Promise<Uint8Array> };
  const G = globalThis as Record<string, unknown>;
  const OrigRequest = G.Request as typeof Request;
  const origFetch = G.fetch as typeof fetch;
  const ORIGIN = 'http://shipped.assets/';
  const hadProgress = 'ProgressEvent' in G;
  // three's FileLoader reports download progress with ProgressEvent (a DOM class node lacks)
  if (!hadProgress)
    G.ProgressEvent = class {
      constructor(
        readonly type: string,
        init: { lengthComputable?: boolean; loaded?: number; total?: number } = {},
      ) {
        Object.assign(this, init);
      }
    };
  G.Request = class extends OrigRequest {
    constructor(input: RequestInfo | URL, init?: RequestInit) {
      super(typeof input === 'string' ? new URL(input, ORIGIN).href : input, init);
    }
  };
  G.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, ORIGIN);
    if (url.origin + '/' !== ORIGIN && url.protocol !== 'file:') return origFetch(input, init);
    const path = url.protocol === 'file:' ? decodeURIComponent(url.pathname).replace(/^.*\/nature\//, 'nature/') : decodeURIComponent(url.pathname).replace(/^\//, '');
    const body = await fs.readFile(`${root.replace(/\/$/, '')}/${path}`);
    return new Response(body as unknown as BodyInit, { status: 200 });
  };
  return () => {
    G.Request = OrigRequest;
    G.fetch = origFetch;
    if (!hadProgress) delete G.ProgressEvent;
  };
}
