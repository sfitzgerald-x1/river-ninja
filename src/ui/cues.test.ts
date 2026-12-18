import { afterEach, expect, it, vi } from 'vitest';
import type { CharacterView, GameEvents, HudView } from '../core/contract';
import { EventBus } from '../core/events';
import { v3 } from '../core/math';
import { CueQueue } from './cues';
import { Danger } from './danger';

const id = 41, pos = v3();
function setup() {
  const bus = new EventBus<GameEvents>();
  const player = { id, anim: 'idle', grounded: true } as CharacterView;
  const view: HudView = { player, hp: 5, maxHp: 5, shuriken: 3, shurikenMax: 5, charge: 0,
    boss: null, hidden: false, prompt: null, paused: false, dead: false, lockOn: null };
  const q = new CueQueue(); q.attach(bus);
  function tick(n = 1) { for (let i = 0; i < n; i++) q.update(1 / 60, view); return q.current; }
  return { q, bus, player, view, tick };
}
afterEach(() => vi.unstubAllGlobals());

it('invites a click first, then moves from walk to jump, sprint, dodge and sneak without looping', () => {
  const { q, player, view, bus, tick } = setup();
  view.mouseLocked = false; expect(tick(90)).toBeUndefined();
  view.mouseLocked = true; expect(tick(30)).toBe('move'); expect(q.lockAge).toBeCloseTo(0.5);
  player.anim = 'walk'; tick(3); expect(q.alpha).toBeGreaterThan(0); expect(q.alpha).toBeLessThan(1);
  expect(tick(40)).toBe('jump');
  bus.emit('jump', { id, pos, kind: 'ground' }); expect(tick(50)).toBe('sprint');
  player.anim = 'idle'; view.affordances = ['jump', 'sprint', 'sneak'];
  player.anim = 'sprint'; tick(35); view.affordances.push('dodge'); expect(tick(16)).toBe('dodge');
  bus.emit('dodge', { id, pos, dir: pos, air: false }); expect(tick(50)).toBe('sneak');
  player.anim = 'sneak'; expect(tick(500)).toBeUndefined();
  view.paused = true; const age = q.lockAge; tick(90); expect(q.lockAge).toBe(age);
  view.paused = false; view.mouseLocked = false; tick(3); expect(q.lockAge).toBeCloseTo(0.05);
});

it('respects empty affordances, yields to immediate danger, and does not queue stale opportunities', () => {
  const { view, tick } = setup();
  view.affordances = []; expect(tick(150)).toBeUndefined();
  view.affordances = ['move', 'lockOn', 'throw']; expect(tick(16)).toBe('move');
  view.affordances.push('attack'); expect(tick(16)).toBe('attack');
  view.affordances.push('cutArrow'); expect(tick(10)).toBe('cutArrow');
  view.affordances = []; expect(tick(20)).toBeUndefined();
});

it('never learns from enemies, counts one dodge not two, and persists three real uses across lives and reloads', () => {
  let stored = '{bad json';
  vi.stubGlobal('localStorage', { getItem: () => stored, setItem: (_: string, s: string) => { stored = s; } });
  const { view, tick, bus, player } = setup(); view.affordances = ['attack'];
  const swing = { ownerId: 9, pos, dir: pos, planeNormal: pos, arc: 1, radius: 2, comboIndex: 0, air: false };
  tick(20); bus.emit('swipe', swing); expect(tick(20)).toBe('attack');
  player.anim = 'wallRun'; tick(5); player.anim = 'wallRunUp'; tick(20);
  bus.emit('dodge', { id, pos, dir: pos, air: false }); bus.emit('perfectDodge', { id, pos });
  for (let i = 0; i < 3; i++) {
    expect(tick(20)).toBe('attack'); bus.emit('swipe', { ...swing, ownerId: id });
    expect(tick(20)).toBeUndefined(); bus.emit('playerRespawn', { pos }); player.anim = 'idle';
  }
  expect(JSON.parse(stored)).toEqual({ attack: 3, wallRun: 1, dodge: 1 });
  const restored = setup(); restored.view.affordances = ['attack']; expect(restored.tick(50)).toBeUndefined();
});

it('ignores denied storage, learns wall and air actions, and distinguishes projectiles from armour deflects', () => {
  const save = vi.fn(() => { throw Error('private'); });
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: save });
  const { tick, bus, view } = setup();
  tick(12); bus.emit('wallContact', { id, pos, normal: pos }); expect(tick(15)).toBe('wallJump');
  bus.emit('jump', { id, pos, kind: 'wall' });
  bus.emit('jump', { id, pos, kind: 'double' });
  view.affordances = ['cutArrow']; tick(15);
  bus.emit('deflect', { targetId: 2, attackerId: id, pos }); expect(tick()).toBe('cutArrow');
  bus.emit('throw', { ownerId: 2, kind: 'arrow', pos, vel: pos, projectileId: 51 });
  bus.emit('deflect', { targetId: 51, attackerId: id, pos }); expect(tick(20)).toBeUndefined();
  expect(save).toHaveBeenCalledTimes(3);
});

it('resets saved mastery only on the pause sheet and detaches its shortcut on resume', () => {
  let stored = '{"jump":3}';
  const target = new EventTarget(); vi.stubGlobal('window', target);
  vi.stubGlobal('localStorage', { getItem: () => stored, setItem: (_: string, s: string) => { stored = s; } });
  const { tick, view, q } = setup(); view.affordances = ['jump'];
  const press = () => target.dispatchEvent(Object.assign(new Event('keydown'), { code: 'KeyZ' }));
  expect(tick()).toBeUndefined(); press(); expect(tick()).toBeUndefined();
  view.paused = true; tick(); press(); expect(q.resetShown).toBe(true); expect(stored).toBe('{}');
  view.paused = false; expect(tick(30)).toBe('jump'); press(); expect(q.resetShown).toBe(false);
});

it('recognises a completed plunge after the prompt vanishes, and charge release during an encounter', () => {
  const written: string[] = [];
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: (_: string, s: string) => written.push(s) });
  const { bus, view, tick } = setup();
  view.prompt = 'Assassinate'; view.affordances = ['plunge', 'attack']; expect(tick(10)).toBe('plunge');
  view.prompt = null; view.affordances = []; tick(25);
  bus.emit('assassinate', { attackerId: id, targetId: 3, pos, yaw: 0 });
  view.affordances = undefined; view.charge = 0.5; expect(tick(20)).toBe('charge');
  bus.emit('chargeRelease', { ownerId: id, pos, charge: 0.7, radius: 2 });
  expect(JSON.parse(written.at(-1)!)).toEqual({ plunge: 1, charge: 1 });
});

it('suppresses the danger wash through impact, pulses, softens in cover and fades after healing', () => {
  const d = new Danger(), { view, player } = setup();
  view.hp = 2; d.update(1, view); expect(d.alpha).toBe(0);
  view.hp = 1; d.damaged(); d.update(0.08, view); expect(d.alpha).toBeLessThan(0.04);
  d.update(1.55 * 0.34 - 0.08, view); const peak = d.alpha; expect(peak).toBeGreaterThan(0.6);
  d.update(0.75, view); expect(d.alpha).toBeLessThan(peak);
  player.anim = 'sneak'; d.update(1.55, view); expect(d.alpha).toBeLessThan(peak / 2);
  player.anim = 'idle'; view.hidden = true; d.update(1.55, view); expect(d.alpha).toBeLessThan(peak / 2);
  view.paused = true; const frozen = d.alpha; d.update(2, view); expect(d.alpha).toBe(frozen);
  view.hp = 5; view.paused = false; d.update(0.08, view); expect(d.alpha).toBeGreaterThan(0);
  d.update(0.5, view); expect(d.alpha).toBe(0);
});
