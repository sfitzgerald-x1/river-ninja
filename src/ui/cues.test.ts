import { afterEach, expect, it, vi } from 'vitest';
import type { CharacterView, GameEvents, HudView } from '../core/contract';
import { EventBus } from '../core/events';
import { v3 } from '../core/math';
import { CueQueue, type ControlCue } from './cues';
import { Danger } from './danger';
import { drawCues, pauseLayout, pauseSheet } from './controls';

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
  expect(text.join(' ')).not.toMatch(/bell|shrine/i);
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
    if (cue === 'cutArrow') expect(text[1], 'a bolt of fire is cut as well as an arrow').toBe('Cut it down');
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

it.each([false, true])('shows Backstab on Attack only during the live opportunity (mouse locked: %s)', locked => {
  const { q, view, tick } = setup();
  view.mouseLocked = locked;
  const fillText = vi.fn();
  const c = new Proxy({ fillText, globalAlpha: 1 }, {
    get(target, key) { return Reflect.get(target, key) ?? (() => {}); },
  }) as unknown as CanvasRenderingContext2D;
  const words = (frames: number) => {
    tick(frames); fillText.mockClear(); drawCues(c, 1280, 720, q, view);
    return fillText.mock.calls.map(([text]) => text);
  };
  view.affordances = ['backstab'];
  expect(words(1).slice(0, 2)).toEqual(['Left click', 'Backstab']);
  view.affordances = ['attack', 'dropAttack', 'backstab'];
  view.prompt = 'Backstab';
  const held = words(330);
  expect(held.slice(0, 2)).toEqual(['Left click', 'Backstab']);
  expect(held.filter(text => text === 'Backstab')).toHaveLength(1);
  view.affordances = ['attack'];
  expect(words(1)).not.toContain('Backstab');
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

/** A canvas that notes where on the page each piece of text is set (translations and scales only). */
function page() {
  const at: { s: string; x: number; y: number }[] = [];
  let m = { sx: 1, sy: 1, x: 0, y: 0 };
  const saved: (typeof m)[] = [];
  const c = new Proxy({ globalAlpha: 1,
    save: () => { saved.push({ ...m }); }, restore: () => { m = saved.pop() ?? m; },
    translate: (x: number, y: number) => { m = { ...m, x: m.x + m.sx * x, y: m.y + m.sy * y }; },
    scale: (x: number, y: number) => { m = { ...m, sx: m.sx * x, sy: m.sy * y }; },
    fillText: (s: string, x: number, y: number) => { at.push({ s, x: m.x + m.sx * x, y: m.y + m.sy * y }); },
    measureText: (s: string) => ({ width: s.length * 9 }),
    createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }) }, {
    get(target, key) { return Reflect.get(target, key) ?? (() => {}); },
  }) as unknown as CanvasRenderingContext2D;
  const find = (s: string, nth = 0) => at.filter(t => t.s === s)[nth];
  return { c, words: () => at.map(t => t.s), x: (s: string) => find(s).x, y: (s: string, nth = 0) => find(s, nth).y };
}
const BOSS_LINE = 'Beat a mini-boss to win his power and full hearts', HINT = 'Tap the play button at top right to resume';

it('a touch sheet has New run under the title, then the powers and six combat tips, larger, all of it on the page', () => {
  for (const [w, h] of [[390, 664], [390, 844], [360, 640], [320, 568], [412, 915], [320, 480], [280, 653], [540, 720], [768, 1024]]) {
    const p = page(); pauseSheet(p.c, w, h, false, undefined, true);
    const L = pauseLayout(w, h, true), words = p.words();
    expect(words.filter(s => s === 'Tap seal')).toHaveLength(3);
    expect(words).not.toContain('Tap right side');
    expect(words).toEqual(expect.arrayContaining(['Drag to turn the camera', 'Release for a heavy strike', 'Release to spin', 'Tap Silent kill, Plunge or Finish']));
    const order = ['Powers', BOSS_LINE, 'Combat tips', 'Open ground', 'Tap Attack', 'Hold Attack', 'Full ring', 'When shown', 'Star', HINT].map(s => words.indexOf(s));
    expect(order.every(i => i >= 0)).toBe(true); expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(words.join('|')).not.toMatch(/Drag (left|right) side|Push to rim|Jump|Dodge|Sneak|Lock on|Assassinate|Win a power and full hearts|Sword & camera/);
    const k = (p.y('Tap seal', 1) - p.y('Tap seal', 0)) / 50; // the lists' own scale: the powers' rows are 50 units apart
    expect(k).toBeGreaterThan(L.scale); expect(k).toBeLessThanOrEqual(w / 480 + 1e-9);
    // New run, 44 px tall on touch, in the middle across the page: under the title's ink circle (its radius and half
    // its stroke, at the title's scale), 32 px under the resume button (which ends 54 px down), 22 px over the powers
    const pillTop = L.newRunY - 22, pillFoot = L.newRunY + 22;
    expect(L.newRunX).toBe(w / 2);
    expect(pillTop).toBeGreaterThan(h / 2 + L.scale * (L.top + 59 + 10) + 4);
    expect(pillTop).toBeGreaterThanOrEqual(54 + 32);
    expect(p.y('Powers') - 20 * k - pillFoot).toBeGreaterThanOrEqual(22);
    // the tips follow the powers with a section's gap, nothing between them
    const gap = p.y('Combat tips') - 20 * k - (p.y(BOSS_LINE) + 5 * k);
    expect(gap).toBeGreaterThan(40 * k); expect(gap).toBeLessThan(60 * k);
    // nothing leaves the page: the last tip is above the resume hint, and the hint above the screen's foot
    expect(p.y('Throw a shuriken · auto-aims') + 14 * k).toBeLessThan(p.y(HINT) - 12 * L.scale);
    expect(p.y(HINT)).toBeLessThan(h - 4);
    expect(p.x('Powers')).toBeGreaterThan(0); expect(p.x('Combat tips')).toBe(p.x('Powers'));
  }
});

it('a touch sheet on its side stands the powers and New run on the left, the tips on the right', () => {
  for (const [w, h] of [[844, 390], [568, 320], [932, 430], [1024, 768]]) {
    const p = page(); pauseSheet(p.c, w, h, false, undefined, true);
    const L = pauseLayout(w, h, true), k = (p.y('Tap seal', 1) - p.y('Tap seal', 0)) / 50;
    expect(p.x('Powers')).toBeLessThan(w / 2); expect(p.x('Combat tips')).toBeGreaterThan(w / 2);
    expect(p.y('Combat tips')).toBeCloseTo(p.y('Powers'), 6);
    expect(k).toBeGreaterThan(L.scale);
    expect(L.newRunX).toBeCloseTo(p.x('Powers') + 201 * k, 6); // under the middle of the powers' column
    expect(L.newRunY - 22 - (p.y(BOSS_LINE) + 5 * k)).toBeGreaterThanOrEqual(22);
    expect(L.newRunY + 22).toBeLessThan(p.y(HINT) - 12 * L.scale);
    expect(p.y('Throw a shuriken · auto-aims') + 14 * k).toBeLessThan(p.y(HINT) - 12 * L.scale);
    expect(p.y('Powers') - 20 * k).toBeGreaterThan(54 + 8); // the lists start under the top row's buttons
    expect(p.x('Powers')).toBeGreaterThan(0); expect(p.y(HINT)).toBeLessThan(h - 4);
  }
});

it('with keys the sheet keeps its lists: what a boss gives is a line under the powers, not a key', () => {
  const p = page(); pauseSheet(p.c, 1280, 720, false);
  const words = p.words();
  expect(words).not.toContain('Beat a mini-boss'); expect(words).not.toContain('Win a power and full hearts');
  for (const s of ['Movement & powers', 'Sword & camera', BOSS_LINE]) expect(words).toContain(s);
  expect(p.x(BOSS_LINE)).toBeCloseTo(p.x('Movement & powers'), 6);
  // a vine is taken hold of by running at it; everything else that is climbed needs the jump
  expect(words).toContain('Run up to a vine to climb it'); expect(p.y('Run up to a vine to climb it')).toBeGreaterThan(p.y('Jump toward a tree or wall to climb')); expect(p.y('Run up to a vine to climb it')).toBeLessThan(p.y('Climb or swim · Space to leap'));
  expect(p.y(BOSS_LINE)).toBeGreaterThan(p.y('Phase · move: phase jump · still: vanish'));
  // the second list, two rows shorter, keeps step with the first: its last row lies beside the first list's fifteenth
  expect(p.y('Pause or resume')).toBeCloseTo(p.y('Berserk · invincible for 5 s'), 6);
  // and New run stays where it was: midway between the last key and the footer
  const L = pauseLayout(1280, 720, false), scale = 0.96;
  expect(L.scale).toBeCloseTo(scale, 9); expect(L.newRunX).toBe(640);
  expect(L.newRunY).toBeCloseTo(360 + scale * ((-317 + 65 + 34 + 440 * 16 / 17 + 14) + (20 + 317 - 15)) / 2, 6);
});

it('a touch sheet gives the secrets their place after the lists, and still keeps everything on the page', () => {
  const secrets: HudView['secrets'] = [{ kind: 'wellspring', found: 1, total: 4 }, { kind: 'shuriken', found: 1, total: 4 }];
  // upright: the band, with its heading, under the combat tips; New run stays where it was, on top
  for (const [w, h] of [[390, 844], [390, 664], [375, 667], [360, 640], [320, 568], [768, 1024]]) {
    const p = page(); pauseSheet(p.c, w, h, false, undefined, true, secrets);
    const L = pauseLayout(w, h, true, secrets), k = (p.y('Tap seal', 1) - p.y('Tap seal', 0)) / 50;
    expect(L.newRunY).toBe(pauseLayout(w, h, true).newRunY); expect(L.newRunX).toBe(w / 2);
    expect(p.y('Secrets found') - 20 * k).toBeGreaterThan(p.y('Throw a shuriken · auto-aims') + 14 * k);
    expect(p.y('Wellsprings')).toBeGreaterThan(p.y('Secrets found')); expect(p.y('Hidden shurikens')).toBeGreaterThan(p.y('Wellsprings'));
    expect(p.y('Hidden shurikens') + 8 * k).toBeLessThan(p.y(HINT) - 12 * L.scale);
    expect(p.y('Powers') - 20 * k - (L.newRunY + 22)).toBeGreaterThanOrEqual(22);
    expect(k).toBeGreaterThan(L.scale * 0.999);
  }
  // on its side, a short screen: one line under both columns, no heading; New run still under the powers
  for (const [w, h] of [[844, 390], [568, 320], [500, 315]]) {
    const p = page(); pauseSheet(p.c, w, h, false, undefined, true, secrets);
    const L = pauseLayout(w, h, true, secrets), k = (p.y('Tap seal', 1) - p.y('Tap seal', 0)) / 50;
    expect(L.inline).toBe(true); expect(p.words()).not.toContain('Secrets found');
    expect(p.y('Hidden shurikens')).toBeCloseTo(p.y('Wellsprings'), 6);
    expect(p.y('Wellsprings') - 27 * k).toBeGreaterThan(p.y('Throw a shuriken · auto-aims') + 10 * k);
    expect(p.y('Wellsprings') - 27 * k).toBeGreaterThan(L.newRunY + 22);
    expect(p.y('Wellsprings') + 8 * k).toBeLessThan(p.y(HINT) - 12 * L.scale);
    expect(L.newRunX).toBeLessThan(w / 2);
    expect(L.newRunY - 22 - (p.y(BOSS_LINE) + 5 * k)).toBeGreaterThanOrEqual(22);
  }
  // on its side, a tall screen (a tablet): the band with its heading under both columns
  const p = page(); pauseSheet(p.c, 1024, 768, false, undefined, true, secrets);
  const k = (p.y('Tap seal', 1) - p.y('Tap seal', 0)) / 50;
  expect(p.y('Secrets found') - 20 * k).toBeGreaterThan(p.y('Throw a shuriken · auto-aims') + 14 * k);
  const L = pauseLayout(1024, 768, true, secrets);
  expect(p.y('Hidden shurikens') + 8 * k).toBeLessThan(p.y(HINT) - 12 * L.scale);
  // New run there: under the powers on the left, clear of their last line and of the band's heading under it
  expect(L.inline).toBe(false); expect(L.newRunX).toBeLessThan(1024 / 2);
  expect(L.newRunY - 22 - (p.y(BOSS_LINE) + 5 * k)).toBeGreaterThanOrEqual(22);
  expect(p.y('Secrets found') - 20 * k).toBeGreaterThan(L.newRunY + 22);
});
