import { expect, it, vi } from 'vitest';
import { InkHud } from './index';
import type { GameEvents, HudView } from '../core/contract';
import { EventBus } from '../core/events';
import { v3 } from '../core/math';

it('lifts two red chips together without flashing remaining health, then clears on timeout or respawn', () => {
  const hud = new InkHud(), bus = new EventBus<GameEvents>(); hud.attach(bus);
  const view: HudView = { hp: 3, maxHp: 5, shuriken: 0, shurikenMax: 0, charge: 0, boss: null,
    hidden: false, prompt: null, paused: false, dead: false, lockOn: null };
  const fillRect = vi.fn(), translate = vi.fn();
  const c = new Proxy({ fillRect, translate, globalAlpha: 1 }, {
    get(target, key) { return Reflect.get(target, key) ?? (() => {}); },
  }) as unknown as CanvasRenderingContext2D;
  function draw(dt: number) {
    fillRect.mockClear(); translate.mockClear();
    hud.update(dt, view); hud.draw(c, 1280, 720, 0, vi.fn());
    return fillRect.mock.calls.filter(([x, y, w, h]) => x === -10 && y === -4 && w === 20 && h === 8).length;
  }
  bus.emit('playerDamaged', { hp: 3, maxHp: 5, amount: 2 });
  expect(draw(0.12)).toBe(2);
  expect(translate).toHaveBeenCalledWith(84, 0); expect(translate).toHaveBeenCalledWith(108, 0);
  expect(fillRect).not.toHaveBeenCalledWith(0, -12, 119, 12);
  expect(draw(0.5)).toBe(0);
  bus.emit('playerDamaged', { hp: 3, maxHp: 5, amount: 2 });
  bus.emit('playerRespawn', { pos: v3() }); expect(draw(0.01)).toBe(0);
  bus.emit('playerDamaged', { hp: 3, maxHp: 5, amount: 1 });
  expect(draw(0.01)).toBe(0); expect(fillRect).toHaveBeenCalledWith(0, -12, 119, 12);
});

it('owns the run-end screen even when the legacy death flag is set, then resets the title on restart', () => {
  const hud = new InkHud(), bus = new EventBus<GameEvents>(); hud.attach(bus);
  expect(hud.drawsRun).toBe(true);
  const fillText = vi.fn();
  const c = new Proxy({ fillText, globalAlpha: 1 }, {
    get(target, key) { return Reflect.get(target, key) ?? (() => {}); },
  }) as unknown as CanvasRenderingContext2D;
  const view: HudView = { hp: 5, maxHp: 5, shuriken: 0, shurikenMax: 0, charge: 0, boss: null,
    hidden: false, prompt: null, paused: false, dead: true, lockOn: null,
    run: { state: 'dead', time: 73.75, kills: 17, bosses: 2, rank: null } };
  function draw() {
    fillText.mockClear(); hud.update(0.3, view); hud.draw(c, 1280, 720, 0, vi.fn());
    return fillText.mock.calls.map(([text]) => text);
  }
  bus.emit('abilityUnlocked', { id: 'inkFire', pos: v3() });
  expect(draw()).toEqual(expect.arrayContaining(['Leaderboard', 'REACHED BOSS  III', '01:13.750    ·    17 kills']));
  bus.emit('runStart', { at: 0 });
  view.dead = false; view.run = { state: 'running', time: 0, kills: 0, bosses: 0 };
  const labels = draw(); expect(labels).toContain('00:00'); expect(labels).not.toContain('NEW ABILITY');
  bus.emit('bossEngaged', { enemyId: 2, name: 'The Bandit King', fortId: 1, boss: 'banditKing' });
  expect(draw()).toContain('The Bandit King'); hud.dispose();
});

it('projects a visible target only and adds the left-hand interaction key once', () => {
  const hud = new InkHud();
  const view: HudView = { hp: 4, maxHp: 5, shuriken: 4, shurikenMax: 5, charge: 0, boss: null,
    hidden: true, prompt: 'Assassinate', paused: false, dead: false, lockOn: v3(1, 2, 3) };
  const fillText = vi.fn(), translate = vi.fn();
  const wash = vi.fn(() => ({ addColorStop: vi.fn() }));
  const c = new Proxy({ fillText, translate, globalAlpha: 1, createRadialGradient: wash }, {
    get(target, key) { return Reflect.get(target, key) ?? (() => {}); },
  }) as unknown as CanvasRenderingContext2D;
  const project = vi.fn(() => ({ visible: true, x: 334, y: 71 }));
  hud.update(0.01, view); hud.draw(c, 640, 480, 0, project);
  expect(project).toHaveBeenCalledWith(view.lockOn);
  expect(translate).toHaveBeenCalledWith(334, 71);
  expect(fillText.mock.calls.slice(-2).map(([text]) => text)).toEqual(['E', 'Assassinate']);
  translate.mockClear(); project.mockReturnValue({ visible: false, x: 334, y: 71 });
  view.prompt = 'E — Assassinate'; hud.update(0.01, view); hud.draw(c, 640, 480, 0, project);
  expect(translate).not.toHaveBeenCalledWith(334, 71);
  expect(wash).toHaveBeenCalledOnce();
  expect(translate).toHaveBeenCalledWith(320, 240);
  translate.mockClear(); view.hidden = false;
  hud.update(1, view); hud.draw(c, 640, 480, 0, project);
  expect(translate).not.toHaveBeenCalledWith(320, 240);
  expect(fillText.mock.calls.slice(-2).map(([text]) => text)).toEqual(['E', 'Assassinate']);
});
