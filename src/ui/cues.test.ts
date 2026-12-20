import { afterEach, expect, it, vi } from 'vitest';
import type { CharacterView, GameEvents, HudView } from '../core/contract';
import { EventBus } from '../core/events';
import { v3 } from '../core/math';
import { CueQueue, type ControlCue } from './cues';
import { Danger } from './danger';
import { drawCues, pauseSheet } from './controls';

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

it('prioritises an armoured encounter and unlocks the launcher lesson after three player heavies', () => {
  const { tick, view, bus } = setup();
  const offer = (...ids: ControlCue[]) => { view.affordances = ids as HudView['affordances']; };
  offer('attack', 'dodge', 'heavy');
  expect(tick(15)).toBe('heavy');
  const heavy = { ownerId: id, dir: pos, pos, planeNormal: pos, radius: 2, arc: 1, air: false, comboIndex: 0, style: 'heavy' } as const;
  bus.emit('swipe', { ...heavy, ownerId: 19 });
  bus.emit('swipe', heavy); bus.emit('swipe', heavy);
  offer('attack', 'launcher');
  expect(tick(60)).toBe('attack');
  bus.emit('swipe', heavy);
  offer('attack'); expect(tick(55)).not.toBe('launcher');
  offer('attack', 'launcher'); expect(tick(55)).toBe('launcher');
  for (let i = 0; i < 3; i++) bus.emit('swipe', { ...heavy, style: 'launcher' });
  offer('heavy', 'launcher'); expect(tick(60)).toBeUndefined();
});

it.each(['heavy', 'launcher'] as const)('does not replay %s when an opportunity briefly drops out', cue => {
  vi.stubGlobal('localStorage', { getItem: () => cue === 'launcher' ? '{"heavy":3}' : '{}' });
  const { view, tick } = setup();
  const offer = () => { view.affordances = ['attack', cue] as HudView['affordances']; };
  offer(); expect(tick(20)).toBe(cue);
  view.affordances = []; tick(16); offer(); expect(tick(30)).not.toBe(cue);
  view.affordances = []; tick(140); offer(); expect(tick(30)).toBe(cue);
  tick(270); view.affordances = []; tick(1); offer(); expect(tick(35)).not.toBe(cue);
});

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

it('teaches E for auto-aimed shuriken and Click for assassinations in cues and the sheet', () => {
  const { view, tick, q } = setup(); view.mouseLocked = true; view.affordances = ['throw']; tick(25);
  const text: string[] = [];
  const c = new Proxy({ globalAlpha: 1, fillText: (s: string) => text.push(s) }, {
    get(target, key) { return Reflect.get(target, key) ?? (() => {}); },
  }) as unknown as CanvasRenderingContext2D;
  drawCues(c, 1280, 720, q, view); expect(text.slice(0, 2)).toEqual(['E', 'Throw shuriken (auto-aims)']);
  text.length = 0; pauseSheet(c, 1280, 720, false);
  expect(text[text.indexOf('Throw shuriken (auto-aims)') - 1]).toBe('E');
  expect(text[text.indexOf('Right click') + 1]).toContain('Heavy');
  expect(text[text.indexOf('Left, Left, Right') + 1]).toContain('Launcher');
  expect(text[text.indexOf('Assassinate from behind') - 1]).toBe('Left click');
  expect(text[text.indexOf('Plunge from above an unaware foe') - 1]).toBe('Left click');
  expect(text.filter(s => s === 'E')).toHaveLength(1);
  for (const [key, name] of [['X', 'Berserk'], ['R', 'Dragon’s Breath'], ['F', 'Phase']]) {
    expect(text.filter(s => s === key)).toHaveLength(1);
    expect(text[text.indexOf(key) + 1].startsWith(name)).toBe(true);
  }
  expect(text[text.indexOf('Hold to sprint across water') - 1]).toBe('Shift');
  expect(text[text.indexOf('Hold beside a wall to wall-run') - 1]).toBe('Shift');
  expect(text.join(' ')).not.toMatch(/Click \/ F|F \/ Click|Shadow Step|Ink Fire/);
  text.length = 0; view.prompt = 'Ring shrine bell'; tick(); drawCues(c, 1280, 720, q, view);
  expect(text.slice(0, 2)).toEqual(['Click', 'Strike the bell']);
});

it.each(['attack', 'charge', 'cutArrow', 'dropAttack', 'plunge', 'assassinate', 'wallRun', 'waterRun'] as const)('maps %s consistently before and after pointer lock', cue => {
  const { view, tick, q } = setup(); view.affordances = [cue];
  const text: string[] = [];
  const c = new Proxy({ globalAlpha: 1, fillText: (s: string) => text.push(s) }, {
    get: (o, k) => Reflect.get(o, k) ?? (() => {}),
  }) as unknown as CanvasRenderingContext2D;
  for (const locked of [false, true]) {
    view.mouseLocked = locked; tick(20); text.length = 0; drawCues(c, 1280, 720, q, view);
    if (cue === 'wallRun' || cue === 'waterRun') expect(text.slice(0, 2)).toEqual(['Shift', expect.stringContaining('Hold')]);
    else expect(text[0]).toBe('Left click');
  }
});

it.each([['berserk', 'X', 'Berserk'], ['fire', 'R', 'Dragon’s Breath'], ['phase', 'F', 'Phase']] as const)('teaches %s only when spendable, even during partial recharge', (id, key, title) => {
  const { q, view, tick } = setup(); view.affordances = []; view.lockOn = pos;
  const skill = { id, unlocked: false, cooldown: 7, cooldownMax: 10, charges: 0 };
  view.abilities = [skill]; expect(tick(20)).toBeUndefined();
  skill.unlocked = true; expect(tick(20)).toBeUndefined();
  skill.charges = id === 'phase' ? 0.5 : 1;
  expect(tick(20)).toBe(id);
  const text: string[] = [];
  const c = new Proxy({ globalAlpha: 1, fillText: (s: string) => text.push(s) }, {
    get: (o, k) => Reflect.get(o, k) ?? (() => {}),
  }) as unknown as CanvasRenderingContext2D;
  drawCues(c, 1280, 720, q, view); expect(text).toEqual([key, title]);
});

it('still teaches shuriken after three Fire casts and accepts both shuriken event forms', () => {
  let saved = '{}';
  vi.stubGlobal('localStorage', { getItem: () => saved, setItem: (_: string, s: string) => { saved = s; } });
  const { bus, view, tick } = setup(); view.affordances = []; tick();
  const shot = { ownerId: id, pos, vel: pos, projectileId: 9 };
  for (let i = 0; i < 3; i++) {
    bus.emit('abilityUsed', { ownerId: id, pos, dir: pos, id: 'fire' });
    bus.emit('throw', { ...shot, kind: 'fireBolt' });
  }
  view.affordances = ['throw']; expect(tick(20)).toBe('throw');
  bus.emit('throw', shot); bus.emit('throw', { ...shot, kind: 'shuriken' });
  expect(JSON.parse(saved)).toEqual({ fire: 3, throw: 2 });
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

it.each([0, 3])('keeps the attack prompt after lesson timeout with %i saved assassinations', uses => {
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ assassinate: uses }) });
  const { q, view, tick } = setup();
  const fillText = vi.fn();
  const c = new Proxy({ fillText, globalAlpha: 1 }, {
    get(target, key) { return Reflect.get(target, key) ?? (() => {}); },
  }) as unknown as CanvasRenderingContext2D;
  expect(tick(30)).toBe('move');
  view.prompt = 'Assassinate';
  for (const frames of [1, 35, 325]) {
    tick(frames); fillText.mockClear(); drawCues(c, 1280, 720, q, view);
    expect(fillText.mock.calls.map(([text]) => text)).toEqual(['Left click', 'Assassinate']);
  }
  expect(q.current).toBeUndefined();
  view.prompt = null; expect(tick(60)).toBe('move');
});

it('does not credit automatic retargets after kills or silent despawns, even immediately after locking', () => {
  let saved = '{}';
  vi.stubGlobal('localStorage', { getItem: () => saved, setItem: (_: string, s: string) => { saved = s; } });
  const { bus, tick, view } = setup();
  bus.emit('lockOn', { targetId: 2 });
  for (const targetId of [2, 3, 4]) {
    bus.emit('hit', { attackerId: id, targetId, pos, damage: 2, dir: pos, heavy: true, killed: true, kind: 'swipe' });
    bus.emit('lockOn', { targetId: targetId + 1 }); tick();
  }
  bus.emit('lockOn', { targetId: 6 });
  expect(JSON.parse(saved)).toEqual({ lockOn: 1 });
  view.affordances = ['switchTarget']; expect(tick(60)).toBe('switchTarget');
});

it('never suggests sideways ledge travel while the motor supports only pull-up, jump and drop', () => {
  const { tick, view } = setup();
  view.affordances = ['ledge']; expect(tick(40)).toBeUndefined();
  view.affordances.push('mantle'); expect(tick(10)).toBe('mantle');
});

it('teaches the wall kick and dive on their openings, not for nearby actors', () => {
  const { bus, view, tick, player } = setup();
  view.affordances = ['wallJump']; player.anim = 'wallCling'; expect(tick(8)).toBe('wallJump');
  bus.emit('jump', { id, pos, kind: 'wall' });
  view.affordances = ['dropAttack', 'attack']; expect(tick(16)).toBe('dropAttack');
  const drop = { ownerId: 2, from: pos, to: pos, radius: 2, duration: 0.3 };
  bus.emit('dropStart', drop); expect(tick(15)).toBe('dropAttack');
  bus.emit('dropStart', { ...drop, ownerId: id }); expect(tick(15)).toBe('attack');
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

it('the pause sheet greys and padlocks the powers not won yet, saying how to earn each, from the live ability view', () => {
  const text: string[] = [], alphaAt: Record<string, number> = {};
  const state = { globalAlpha: 1 };
  const stack: number[] = [];
  const c = new Proxy(state as Record<string, unknown>, {
    get(target, key) {
      if (key === 'fillText') return (s: string) => { text.push(s); alphaAt[s] = target.globalAlpha as number; };
      if (key === 'save') return () => stack.push(target.globalAlpha as number);
      if (key === 'restore') return () => { target.globalAlpha = stack.pop() ?? 1; };
      return Reflect.get(target, key) ?? (() => {});
    },
  }) as unknown as CanvasRenderingContext2D;
  const skills = (...won: boolean[]) => (['berserk', 'fire', 'phase'] as const).map((id, i) => ({ id, unlocked: won[i], cooldown: 0, cooldownMax: 30 }));
  // Fresh start: all three locked.
  pauseSheet(c, 1280, 720, false, skills(false, false, false));
  const sheet = text.join(' | ');
  expect(sheet).toContain('Berserk · defeat the Bandit King');
  expect(sheet).toContain('Dragon’s Breath · defeat the Dragon Empress');
  expect(sheet).toContain('Phase · defeat the Hollow Ronin');
  expect(sheet).not.toContain('invincible for 5 s');
  for (const key of ['X', 'R', 'F']) expect(alphaAt[key]).toBeLessThan(0.5);
  // After the Bandit King: Berserk reads as today, the other two stay locked.
  text.length = 0; pauseSheet(c, 1280, 720, false, skills(true, false, false));
  expect(text.join(' | ')).toContain('Berserk · invincible for 5 s');
  expect(text.join(' | ')).not.toContain('defeat the Bandit King');
  expect(alphaAt.X).toBe(1); expect(alphaAt.R).toBeLessThan(0.5);
  // A practice start with every power granted, and a view without abilities: today's sheet.
  for (const view of [skills(true, true, true), undefined]) {
    text.length = 0; pauseSheet(c, 1280, 720, false, view);
    expect(text.join(' | ')).not.toMatch(/defeat the/);
  }
});

it('one Esc opens the menu: the sheet says so, and closes with Esc', () => {
  const text: string[] = [];
  const c = new Proxy({ globalAlpha: 1, fillText: (s: string) => text.push(s), measureText: (s: string) => ({ width: s.length * 9 }),
    createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }) }, {
    get(target, key) { return Reflect.get(target, key) ?? (() => {}); },
  }) as unknown as CanvasRenderingContext2D;
  pauseSheet(c, 1280, 720, false);
  expect(text[text.indexOf('Esc') + 1]).toBe('Menu · frees the mouse');
  expect(text).toContain('Esc  ·  Resume');
  expect(text.some(s => s.includes('Free the mouse') || s.includes('Tab  ·  Resume'))).toBe(false);
});
