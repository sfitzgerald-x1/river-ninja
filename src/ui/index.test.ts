import { expect, it, vi } from 'vitest';
import { InkHud } from './index';
import type { HudView } from '../core/contract';
import { v3 } from '../core/math';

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
  expect(fillText.mock.calls.at(-1)?.[0]).toBe('E — Assassinate');
  translate.mockClear(); project.mockReturnValue({ visible: false, x: 334, y: 71 });
  view.prompt = 'E — Assassinate'; hud.update(0.01, view); hud.draw(c, 640, 480, 0, project);
  expect(translate).not.toHaveBeenCalledWith(334, 71);
  expect(wash).toHaveBeenCalledOnce();
  expect(translate).toHaveBeenCalledWith(320, 240);
  translate.mockClear(); view.hidden = false;
  hud.update(1, view); hud.draw(c, 640, 480, 0, project);
  expect(translate).not.toHaveBeenCalledWith(320, 240);
  expect(fillText.mock.calls.at(-1)?.[0]).toBe('E — Assassinate');
});
