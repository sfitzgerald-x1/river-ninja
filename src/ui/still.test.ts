import { afterEach, expect, it, vi } from 'vitest';
import * as brush from '../render/vfx/brush';
import type { GameEvents, HudView } from '../core/contract';
import { EventBus } from '../core/events';
import { PALETTE as P } from '../core/palette';
import { InkHud } from './index';
import { pauseSheet } from './controls';
import * as still from './still';

type Ctx = CanvasRenderingContext2D;
const outline = new Set(['moveTo', 'lineTo', 'arc', 'quadraticCurveTo', 'bezierCurveTo', 'ellipse', 'rect', 'closePath']);
/** A Path2D that can be read back. */
class Kept {
  steps: string[] = [];
  moveTo(...a: number[]) { this.steps.push(`moveTo(${a})`); }
  lineTo(...a: number[]) { this.steps.push(`lineTo(${a})`); }
  arc(...a: number[]) { this.steps.push(`arc(${a})`); }
}
/** A canvas that writes down all that decides its pixels: each mark with its outline, colour and opacity, and each transform, in
 *  order. `ops`: every call made on it and every property set. `path`: those of them that only build an outline. */
function paper() {
  const log: string[] = [], stack: Record<string, unknown>[] = [], count = { ops: 0, path: 0 };
  let state: Record<string, unknown> = { globalAlpha: 1, fillStyle: '' }, steps: string[] = [];
  const c = new Proxy({}, {
    get(_, key) {
      const k = String(key);
      if (k in state) return state[k];
      return (...a: unknown[]) => {
        count.ops++;
        if (k === 'beginPath') { count.path++; steps = []; return; }
        if (outline.has(k)) { count.path++; steps.push(`${k}(${a})`); return; }
        if (k === 'save') stack.push({ ...state });
        if (k === 'restore') state = stack.pop() ?? state;
        const kept = a[0] instanceof Kept ? a[0].steps : null;
        const shape = k === 'fill' || k === 'stroke' || k === 'clip' ? (kept ?? steps).join() : '';
        log.push(`${k}(${kept ? '' : a}) ${JSON.stringify(state)} ${shape}`);
        if (k === 'measureText') return { width: 100 };
        if (k === 'createLinearGradient' || k === 'createRadialGradient') return { addColorStop() {} };
      };
    },
    set(_, key, v) { count.ops++; state[String(key)] = v; return true; },
  }) as unknown as Ctx;
  return { c, log, count, state: () => JSON.stringify(state) };
}
type Paper = ReturnType<typeof paper>;
const painted = (draw: (c: Ctx) => void): Paper => { const p = paper(); draw(p.c); return p; };
const keep = () => vi.stubGlobal('Path2D', Kept);
afterEach(() => vi.unstubAllGlobals());

/** The same frame four times: painted outright (no Path2D), then as the strokes are met, kept and laid again. All must
 *  come out the same. Returns the first and the last. */
function settle(draw: (c: Ctx) => void) {
  const direct = painted(draw); keep();
  for (let i = 0; i < 2; i++) expect(painted(draw).log).toEqual(direct.log);
  const settled = painted(draw);
  expect(settled.log).toEqual(direct.log); expect(settled.state()).toBe(direct.state());
  return { direct: direct.count, settled: settled.count };
}

it('lays a kept stroke down exactly as brush.ts paints it, without building an outline', () => {
  const cases: [string, (b: typeof brush | typeof still, c: Ctx) => void][] = [
    ['streak', (b, c) => b.streak(c, 299, 54, P.paper, 9001)],
    ['thin crescent', (b, c) => b.crescent(c, 22, -1.12, 6.1, 4.6, P.ink, 9002)],
    ['loaded crescent, with its beads', (b, c) => b.crescent(c, 77, -2.8, 5.72, 12, P.scarfRed, 9003)],
  ];
  for (const [name, stroke] of cases) for (const alpha of [1, 0.74]) {
    const at = (b: typeof brush | typeof still) => (c: Ctx) => { c.globalAlpha = alpha; stroke(b, c); };
    const { direct, settled } = settle(at(still));
    vi.unstubAllGlobals();
    keep(); expect(painted(at(still)).log, name).toEqual(painted(at(brush)).log);
    vi.unstubAllGlobals();
    expect(direct.path).toBeGreaterThan(500); expect(settled.path).toBe(0);
    if (name === 'streak') expect(direct.ops - settled.ops).toBe(12 + 12 * 46); // its beginPath and lineTo
  }
});

it('paints a stroke anew when any argument, its colour or its opacity changes', () => {
  keep();
  const at = (b: typeof brush | typeof still, a: number, length: number, width: number, color: string) => painted(c => { c.globalAlpha = a; b.streak(c, length, width, color, 9010); });
  for (let i = 0; i < 3; i++) at(still, 1, 100, 8, P.ink);
  expect(at(still, 1, 100, 8, P.ink).count.path).toBe(0);
  for (const [a, l, w, color] of [[0.5, 100, 8, P.ink], [1, 101, 8, P.ink], [1, 100, 9, P.ink], [1, 100, 8, P.paper]] as const) {
    const p = at(still, a, l, w, color);
    expect(p.count.path).toBe(564); expect(p.log).toEqual(at(brush, a, l, w, color).log);
  }
});

it('a stroke that moves is painted each frame, and does not push out one that stays', () => {
  keep();
  const stays = (c: Ctx) => still.streak(c, 100, 8, P.ink, 9020);
  painted(stays); painted(stays);
  for (let i = 0; i < 100; i++) {
    const moves = (b: typeof brush | typeof still) => painted(c => b.streak(c, 200 + i, 8, P.ink, 9020));
    const p = moves(still);
    expect(p.count.path).toBe(564); expect(p.log).toEqual(moves(brush).log);
    expect(painted(stays).count.path).toBe(0);
  }
});

it('without a Path2D that can draw, every stroke is painted', () => {
  const p = (c: Ctx) => still.streak(c, 100, 8, P.ink, 9030);
  for (const stub of [undefined, class {}]) { vi.stubGlobal('Path2D', stub); for (let i = 0; i < 3; i++) expect(painted(p).count.path).toBe(564); }
});

it('an unchanged HUD frame looks the same and skips 9,898 path calls (9,922 canvas ops); the pause sheet 20,103 (20,107)', () => {
  const hud = new InkHud('test.still'); hud.attach(new EventBus<GameEvents>());
  // (a player not yet there: no lesson comes up)
  const view = { hp: 4, maxHp: 5, shuriken: 3, shurikenMax: 5, charge: 0, boss: null, hidden: false, prompt: null, paused: false, dead: false,
    lockOn: null, mouseLocked: true, player: { id: 1, presence: 0 }, run: { state: 'running', time: 61, kills: 7, deaths: 1, bosses: 0 },
    abilities: [
      { id: 'berserk', unlocked: true, cooldown: 0, cooldownMax: 30 },
      { id: 'fire', unlocked: true, cooldown: 0, cooldownMax: 8, charges: 3, chargesMax: 3 },
      { id: 'phase', unlocked: true, cooldown: 0, cooldownMax: 6, charges: 1, chargesMax: 1 },
    ] } as unknown as HudView;
  hud.update(5, view); // (the mouse's hint has settled into its small key)
  const frame = settle(c => { hud.update(0, view); hud.draw(c, 1280, 720, 1, () => ({ visible: false, x: 0, y: 0 })); });
  // 8 streaks and 6 crescents: his health, the three dials, the clock and the Esc key.
  expect(frame.direct.path - frame.settled.path).toBe(9898);
  expect(frame.direct.ops - frame.settled.ops).toBe(9922);
  vi.unstubAllGlobals();
  // 34 streaks and a crescent.
  const sheet = settle(c => pauseSheet(c, 1280, 720, false));
  expect(sheet.direct.path - sheet.settled.path).toBe(20103);
  expect(sheet.direct.ops - sheet.settled.ops).toBe(20107);
  hud.dispose();
});
