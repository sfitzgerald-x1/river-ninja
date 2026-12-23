import { expect, it, vi } from 'vitest';
import type { HudView } from '../core/contract';
import { PALETTE as P } from '../core/palette';
import { pauseLayout } from './controls';
import { InkHud } from './index';

type Secrets = HudView['secrets'];
const both: Secrets = [{ kind: 'wellspring', found: 1, total: 4 }, { kind: 'shuriken', found: 1, total: 4 }];
const labels = ['Secrets found', 'Wellsprings', 'Hidden shurikens'];

/** Draws the real HUD; returns its text, and how many marks were filled per colour and outlined. */
function draw(secrets: Secrets, paused = true, w = 1280, h = 720) {
  const text: string[] = [], fills: string[] = [], strokes: string[] = [];
  const state = { globalAlpha: 1, fillStyle: '', strokeStyle: '', fillText: (s: string) => text.push(s),
    fill() { fills.push(state.fillStyle); }, stroke() { strokes.push(state.strokeStyle); },
    createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }) };
  const c = new Proxy(state, { get: (t, k) => Reflect.get(t, k) ?? (() => {}) }) as unknown as CanvasRenderingContext2D;
  const view: HudView = { hp: 3, maxHp: 5, shuriken: 0, shurikenMax: 0, charge: 0, boss: null, hidden: false,
    prompt: null, paused, dead: false, lockOn: null, secrets };
  const hud = new InkHud(); hud.update(0.1, view); hud.draw(c, w, h, 0, vi.fn()); hud.dispose();
  const count = (list: string[], color: string) => list.filter(s => s === color).length;
  return { text, drops: count(fills, P.washDeep), stars: count(fills, P.enemyRed), outlines: count(strokes, P.ink) };
}
const section = (text: string[]) => text.filter(s => labels.includes(s) || /^\d+ \/ \d+$/.test(s));

it('counts each kind on the pause sheet, straight from the view, with a filled mark per find', () => {
  const sheet = draw(both);
  expect(section(sheet.text)).toEqual(['Secrets found', 'Wellsprings', '1 / 4', 'Hidden shurikens', '1 / 4']);
  expect(sheet).toMatchObject({ drops: 1, stars: 1, outlines: 8 });
  const other = draw([{ kind: 'wellspring', found: 0, total: 3 }, { kind: 'shuriken', found: 5, total: 12 }]);
  expect(section(other.text)).toEqual(['Secrets found', 'Wellsprings', '0 / 3', 'Hidden shurikens', '5 / 12']);
  expect(other).toMatchObject({ drops: 0, stars: 5, outlines: 15 });
});

it('puts both kinds on one line without a heading on a short landscape screen', () => {
  const sheet = draw(both, true, 844, 390);
  expect(section(sheet.text)).toEqual(['Wellsprings', '1 / 4', 'Hidden shurikens', '1 / 4']);
  expect(sheet.outlines).toBe(8);
});

it('shows only the kinds it is given, and nothing without totals or outside the pause sheet', () => {
  expect(section(draw([{ kind: 'shuriken', found: 2, total: 6 }, { kind: 'wellspring', found: 0, total: 0 }]).text))
    .toEqual(['Secrets found', 'Hidden shurikens', '2 / 6']);
  for (const none of [undefined, [], [{ kind: 'wellspring', found: 0, total: 0 }]] satisfies Secrets[]) {
    const sheet = draw(none);
    expect(section(sheet.text)).toEqual([]); expect(sheet.outlines).toBe(0);
  }
  expect(section(draw(both, false).text)).toEqual([]);
});

it('leaves the layout alone when there is no section', () => {
  expect(pauseLayout(1280, 720, false)).toMatchObject({ scale: 0.96, top: -317, title: -252, footer: 337, span: 440, band: 0 });
  for (const [w, h, touch] of [[1280, 720, false], [390, 844, true], [568, 320, true], [640, 360, false]] as const)
    for (const none of [[], [{ kind: 'shuriken', found: 0, total: 0 }]] satisfies Secrets[])
      expect(pauseLayout(w, h, touch, none)).toEqual(pauseLayout(w, h, touch));
});

it.each([
  [390, 844, true], [375, 667, true], [320, 568, true], [844, 390, true], [568, 320, true], [500, 315, true],
  [1024, 768, true], [1280, 640, false], [1280, 720, false], [1920, 1080, false], [2560, 1440, false], [900, 1000, false],
])('keeps a clear row either side of New run below the secrets at %i×%i (touch: %s)', (w, h, touch) => {
  const l = pauseLayout(w, h, touch, both), px = (y: number) => l.centerY + l.scale * y;
  expect(l.centerY).toBe(h / 2); // not the squeezed fallback
  // .rn-newrun in style.css: its type size, and the pill's height from it.
  const type = Math.min(30, Math.max(15, Math.min(w * 0.015625, h * 0.02083333)));
  const pill = Math.max(touch ? 44 : 0, type * 2.45 + 2), row = l.scale * l.span / (touch ? 11 : 16);
  expect(l.newRunY - pill / 2 - px(l.secretsY + l.band)).toBeGreaterThanOrEqual(row);
  expect(px(l.tall ? l.second - 21 : l.footer - 15) - l.newRunY - pill / 2).toBeGreaterThanOrEqual(row);
  expect(px(l.top - 40)).toBeGreaterThanOrEqual(0); expect(px(l.footer + 6)).toBeLessThanOrEqual(h);
});

it('still gives New run its own strip in a tiny desktop window', () => {
  const l = pauseLayout(640, 360, false, both);
  expect(l).toMatchObject({ inline: true, centerY: 150, newRunY: 330 });
  expect(l.centerY + l.scale * l.footer).toBeLessThan(300);
});
