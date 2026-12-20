import { expect, it, vi } from 'vitest';
import { DISENGAGE_HOLD, InkHud, RESUME_WINDOW } from './index';
import type { GameEvents, HudView } from '../core/contract';
import { EventBus } from '../core/events';

/** A canvas that records whether the boss bar printed her name this frame. */
function paper() {
  const texts: string[] = [];
  const state = { globalAlpha: 1, fillStyle: '' as unknown, strokeStyle: '' as unknown };
  const c = new Proxy(state as Record<string, unknown>, {
    get(t, k) {
      if (k === 'fillText') return (s: string) => texts.push(s);
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop() {} });
      if (k === 'measureText') return () => ({ width: 100 });
      return Reflect.get(t, k) ?? (() => {});
    },
    set(t, k, v) { t[k as string] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
  return { c, texts };
}
const NAME = 'The Dragon Empress';
const empress = { name: NAME, hp: 80, maxHp: 120, id: 'dragonEmpress' } as NonNullable<HudView['boss']>;
const view = (engaged: boolean): HudView => ({ hp: 3, maxHp: 5, shuriken: 3, shurikenMax: 5, charge: 0, boss: engaged ? empress : null,
  hidden: false, prompt: null, paused: false, dead: false, lockOn: null } as HudView);
const engage = { enemyId: 7, fortId: 2, name: NAME, boss: 'dragonEmpress' as const };

function rig() {
  const hud = new InkHud('test.flap'), bus = new EventBus<GameEvents>(); hud.attach(bus);
  const intro = vi.spyOn((hud as unknown as { run: { introduce: () => void } }).run, 'introduce');
  /** Run `seconds` of 0.1 s frames with the game's boss view on or off; how many frames drew her bar. */
  const run = (seconds: number, engaged: boolean) => {
    let bar = 0, frames = 0;
    for (let t = 0; t < seconds - 1e-6; t += 0.1) {
      const p = paper(); hud.update(0.1, view(engaged)); hud.draw(p.c, 1280, 720, 0, () => ({ visible: false, x: 0, y: 0 }));
      frames++; if (p.texts.includes(NAME)) bar++;
    }
    return { bar, frames };
  };
  return { hud, bus, intro, run };
}

it('a boss flapping at her door (20 engage/disengage pairs, 0.5 s apart) gives one intro and a bar that never drops', () => {
  const { bus, intro, run } = rig();
  bus.emit('bossEngaged', engage);
  let bar = 0, frames = 0;
  for (let k = 0; k < 20; k++) {
    let r = run(0.5, true); bar += r.bar; frames += r.frames;
    bus.emit('bossDisengaged', { enemyId: 7, fortId: 2 });
    r = run(0.5, false); bar += r.bar; frames += r.frames;
    bus.emit('bossEngaged', engage);
  }
  expect(intro).toHaveBeenCalledTimes(1);
  expect(bar).toBe(frames);
});

it('a real disengage clears after the hold; the same boss within the window resumes, after it introduces again', () => {
  const { bus, intro, run } = rig();
  bus.emit('bossEngaged', engage); run(1, true);
  bus.emit('bossDisengaged', { enemyId: 7, fortId: 2 });
  expect(run(DISENGAGE_HOLD - 0.15, false).bar).toBeGreaterThan(0); // still held
  run(0.3, false);
  expect(run(0.3, false).bar).toBe(0); // the hold has passed: the bar is gone
  bus.emit('bossEngaged', engage); run(0.3, true);
  expect(intro).toHaveBeenCalledTimes(1); // resumed inside the window: no new card
  bus.emit('bossDisengaged', { enemyId: 7, fortId: 2 }); run(DISENGAGE_HOLD + RESUME_WINDOW + 0.5, false);
  bus.emit('bossEngaged', engage);
  expect(intro).toHaveBeenCalledTimes(2); // a new fight after the window introduces as today
});

it('a defeat clears the bar at once', () => {
  const { bus, run } = rig();
  bus.emit('bossEngaged', engage); run(0.5, true);
  bus.emit('bossDefeated', { enemyId: 7, fortId: 2, boss: 'dragonEmpress' });
  expect(run(0.1, false).bar).toBe(0);
});
