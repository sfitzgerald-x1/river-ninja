import { expect, it } from 'vitest';
import { InkHud } from './index';
import { DENIED, RunInk } from './run';
import type { AbilityView, GameEvents, HudView } from '../core/contract';
import { EventBus } from '../core/events';
import { flashDenied } from './touch';

/** A canvas that counts the denied mark's strike (a moveTo at the dial's top-left corner, -13, -13). */
function paper() {
  let strikes = 0;
  const state = { globalAlpha: 1, fillStyle: '' as unknown, strokeStyle: '' as unknown };
  const c = new Proxy(state as Record<string, unknown>, {
    get(t, k) {
      if (k === 'moveTo') return (x: number, y: number) => { if (x === -13 && y === -13) strikes++; };
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop() {} });
      if (k === 'measureText') return () => ({ width: 100 });
      return Reflect.get(t, k) ?? (() => {});
    },
    set(t, k, v) { t[k as string] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
  return { c, strikes: () => strikes };
}
const skills = (phaseUnlocked = true): AbilityView[] => [
  { id: 'berserk', unlocked: true, cooldown: 0, cooldownMax: 30 },
  { id: 'fire', unlocked: true, cooldown: 0, cooldownMax: 8, charges: 3, chargesMax: 3 },
  { id: 'phase', unlocked: phaseUnlocked, cooldown: 0, cooldownMax: 6, charges: 1, chargesMax: 1 },
];
const view = (o: Partial<HudView> = {}): HudView => ({ hp: 3, maxHp: 5, shuriken: 3, shurikenMax: 5, charge: 0, boss: null,
  hidden: false, prompt: null, paused: false, dead: false, lockOn: null, abilities: skills(), ...o });

it('flicks a "no" on the refused power’s dial for DENIED seconds, and a repeat restarts it without stacking', () => {
  const hud = new InkHud('test.denied'), bus = new EventBus<GameEvents>(); hud.attach(bus);
  const frame = (v: HudView, dt = 1 / 60) => { const p = paper(); hud.update(dt, v); hud.draw(p.c, 1280, 720, 0, () => ({ visible: false, x: 0, y: 0 })); return p.strikes(); };
  expect(frame(view())).toBe(0);
  bus.emit('abilityDenied', { ability: 'phase', reason: 'geometry' });
  expect(frame(view())).toBe(1); // one strike, on the Phase dial
  for (let t = 0; t < 0.2; t += 1 / 60) frame(view());
  bus.emit('abilityDenied', { ability: 'phase', reason: 'geometry' }); // a rapid repeat
  bus.emit('abilityDenied', { ability: 'phase', reason: 'geometry' });
  expect(frame(view())).toBe(1); // restarted, still one
  let shown = 0;
  for (let t = 0; t < DENIED + 0.1; t += 1 / 60) if (frame(view())) shown += 1 / 60;
  expect(shown).toBeGreaterThan(DENIED - 0.05); expect(shown).toBeLessThan(DENIED + 0.05); // from the repeat, not stacked
  expect(frame(view())).toBe(0);
  // Two powers refused at once: each dial its own.
  bus.emit('abilityDenied', { ability: 'fire', reason: 'cooldown' }); bus.emit('abilityDenied', { ability: 'berserk', reason: 'state' });
  expect(frame(view())).toBe(2);
});

it('never shows on a locked power (its padlock note says why)', () => {
  const hud = new InkHud('test.denied2'), bus = new EventBus<GameEvents>(); hud.attach(bus);
  const p = paper();
  bus.emit('abilityDenied', { ability: 'phase', reason: 'state' });
  hud.update(1 / 60, view({ abilities: skills(false) })); hud.draw(p.c, 1280, 720, 0, () => ({ visible: false, x: 0, y: 0 }));
  expect(p.strikes()).toBe(0);
});

it('times on its own clock and clears with the run', () => {
  const run = new RunInk();
  run.denied('fire'); run.update(0.1); expect(run.deniedFor('fire')).toBeCloseTo(0.1);
  run.denied('fire'); expect(run.deniedFor('fire')).toBe(0);
  run.clear(); expect(run.deniedFor('fire')).toBe(Infinity);
});

it('is safe without a touch layer', () => { expect(() => flashDenied(2)).not.toThrow(); });
