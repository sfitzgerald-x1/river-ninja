import { expect, it, vi } from 'vitest';
import { DISENGAGE_HOLD, InkHud } from './index';
import type { AbilityView, GameEvents, HudView } from '../core/contract';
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
  const c = new Proxy({ fillText, globalAlpha: 1, createLinearGradient: () => ({ addColorStop() {} }) }, {
    get(target, key) { return Reflect.get(target, key) ?? (() => {}); },
  }) as unknown as CanvasRenderingContext2D;
  const view: HudView = { hp: 5, maxHp: 5, shuriken: 0, shurikenMax: 0, charge: 0, boss: null,
    hidden: false, prompt: null, paused: false, dead: true, lockOn: null,
    run: { state: 'dead', time: 73.75, kills: 17, bosses: 2, rank: null } };
  function draw(dt = 0.3) {
    fillText.mockClear(); hud.update(dt, view); hud.draw(c, 1280, 720, 0, vi.fn());
    return fillText.mock.calls.map(([text]) => text);
  }
  bus.emit('abilityUnlocked', { id: 'fire', pos: v3() });
  // The death beat: the body falls in the world under the ordinary HUD, with no sheet over it.
  view.run = { state: 'running', time: 73.75, kills: 17, bosses: 2 };
  expect(draw()).not.toContain('Defeated');
  view.run = { state: 'dead', time: 73.75, kills: 17, bosses: 2, rank: null };
  // Brushed in first, then the score and the restart hint, all within FALLEN_IN of runEnd.
  expect(draw(0.3)).toEqual(['Fallen']);
  expect(draw(0.7)).toEqual(['Fallen', '01:13.750', '17 kills   ·   2/4 bosses defeated', expect.stringContaining('Play again')]);
  const result = { time: 99, kills: 28, bosses: 4, completed: true, at: 123, deaths: 0 };
  view.run = { ...result, result, rank: null, state: 'won' };
  expect(draw()).toEqual(['Victory', '01:39.000', '28 kills   ·   4/4 bosses defeated', 'No deaths']);
  bus.emit('runStart', { at: 0 });
  view.dead = false; view.run = { state: 'running', time: 0, kills: 0, bosses: 0 };
  const labels = draw(); expect(labels).toContain('00:00'); expect(labels).not.toContain('NEW ABILITY');
  bus.emit('bossEngaged', { enemyId: 2, name: 'The Bandit King', fortId: 1, boss: 'banditKing' });
  expect(draw()).toContain('The Bandit King'); hud.dispose();
});

it('dismisses only the engaged boss title on first attack, not the ability ceremony', () => {
  const hud = new InkHud(), bus = new EventBus<GameEvents>(); hud.attach(bus);
  const fillText = vi.fn(), pos = v3();
  const c = new Proxy({ fillText, globalAlpha: 1 }, {
    get(target, key) { return Reflect.get(target, key) ?? (() => {}); },
  }) as unknown as CanvasRenderingContext2D;
  const view: HudView = { hp: 5, maxHp: 5, shuriken: 0, shurikenMax: 0, charge: 0, boss: null,
    hidden: false, prompt: null, paused: false, dead: false, lockOn: null };
  function labels() {
    fillText.mockClear(); hud.update(0.25, view); hud.draw(c, 960, 540, 0, vi.fn());
    return fillText.mock.calls.map(([text]) => text);
  }
  const engage = () => bus.emit('bossEngaged', { enemyId: 5, name: 'The Hollow Ronin', boss: 'hollowRonin', fortId: 3 });
  const blink = (actorId: number) => bus.emit('teleport', { actorId, phase: 'vanish', from: pos, to: pos, duration: 0.4 });
  engage(); blink(5); expect(labels()).not.toContain('The Hollow Ronin'); // 3 → click, before first draw
  engage(); blink(1); expect(labels()).toContain('The Hollow Ronin');
  for (const phase of ['vanish', 'appear'] as const) {
    bus.emit('teleport', { actorId: 5, phase, from: pos, to: pos, duration: 0.6, entrance: 'seatedShogun' });
    expect(labels()).toContain('The Hollow Ronin'); // scene events are not a first attack
  }
  bus.emit('enemyTelegraph', { enemyId: 5, kind: 'fire', duration: 1, pos });
  expect(labels()).not.toContain('The Hollow Ronin');
  engage(); bus.emit('abilityUsed', { ownerId: 5, id: 'fire', pos, dir: pos });
  expect(labels()).not.toContain('The Hollow Ronin');
  bus.emit('abilityUnlocked', { id: 'phase', pos }); blink(5);
  expect(labels()).toContain('NEW ABILITY'); hud.dispose();
});

it('flashes only new phases of the engaged boss, freezing on pause and clearing on disengage', () => {
  const hud = new InkHud(), bus = new EventBus<GameEvents>(); hud.attach(bus);
  const fillText = vi.fn(), c = new Proxy({ fillText, globalAlpha: 1 }, {
    get(target, key) { return Reflect.get(target, key) ?? (() => {}); },
  }) as unknown as CanvasRenderingContext2D;
  const boss = { name: 'Ronin', hp: 7, maxHp: 18 }, view = { boss, hp: 5, maxHp: 5 } as HudView;
  function draw(dt = 0) {
    fillText.mockClear(); hud.update(dt, view); hud.draw(c, 960, 540, 0, vi.fn());
    return fillText.mock.calls.map(([text]) => text).filter(text => text.startsWith('Phase '));
  }
  const event = { enemyId: 4, fortId: 3 };
  bus.emit('bossEngaged', { ...event, name: boss.name });
  bus.emit('bossPhase', { ...event, phase: 1 }); bus.emit('bossPhase', { ...event, enemyId: 8, phase: 2 });
  expect(draw()).toEqual([]);
  bus.emit('bossPhase', { ...event, phase: 2 }); expect(draw(0.25)).toEqual(['Phase II']);
  hud.update(2, { ...view, paused: true }); expect(draw()).toEqual(['Phase II']);
  expect(draw(1.5)).toEqual([]); bus.emit('bossPhase', { ...event, phase: 2 }); expect(draw()).toEqual([]);
  bus.emit('bossPhase', { ...event, phase: 3 }); expect(draw()).toEqual(['Phase III']);
  // A disengage ends the fight once it has held (a boss flapping at a doorway re-engages first).
  bus.emit('bossDisengaged', event); expect(draw()).toEqual(['Phase III']); expect(draw(DISENGAGE_HOLD + 0.1)).toEqual([]); hud.dispose();
});

it('masks only the feinting target until one exit remains, even when locks change or fake arrivals are late', () => {
  const hud = new InkHud(), bus = new EventBus<GameEvents>(); hud.attach(bus);
  const pos = v3(1, 0, -5);
  const view: HudView = { hp: 4, maxHp: 5, shuriken: 4, shurikenMax: 5, charge: 0, boss: null,
    hidden: false, prompt: null, paused: false, dead: false, lockOn: pos };
  const c = new Proxy({ globalAlpha: 1 }, { get: (target, key) => Reflect.get(target, key) ?? (() => {}) }) as unknown as CanvasRenderingContext2D;
  const project = vi.fn(() => ({ visible: true, x: 200, y: 80 }));
  const visible = () => { project.mockClear(); hud.update(0, view); hud.draw(c, 960, 540, 0, project); return !!project.mock.calls.length; };
  const open = (portalId: number) => bus.emit('teleport', { actorId: 2, phase: 'appear', portalId, from: pos, to: pos, duration: 0.6 });
  const cancel = (portalId: number) => bus.emit('teleportCancelled', { actorId: 2, portalId, pos, reason: 'feint' });
  bus.emit('lockOn', { targetId: 2 }); expect(visible()).toBe(true);
  open(0); expect(visible()).toBe(true);
  open(1); open(2); open(2); expect(visible()).toBe(false);
  bus.emit('lockOn', { targetId: 3 }); expect(visible()).toBe(true);
  bus.emit('lockOn', { targetId: 2 }); cancel(1); expect(visible()).toBe(false);
  cancel(2); expect(visible()).toBe(true);
  open(1); open(2); expect(visible()).toBe(true);
  bus.emit('teleport', { actorId: 2, phase: 'vanish', from: pos, to: pos, duration: 0.3 });
  open(0); open(1); expect(visible()).toBe(false);
  bus.emit('bossDisengaged', { enemyId: 2, fortId: 3 }); expect(visible()).toBe(true);
  open(1); open(2); expect(visible()).toBe(false);
  bus.emit('runStart', { at: 0 }); bus.emit('lockOn', { targetId: 2 }); expect(visible()).toBe(true);
});

it.each(['dead', 'won'] as const)('switches desktop hints to touch even on a hybrid and hides desktop keys on %s results', state => {
  const hud = new InkHud(), bus = new EventBus<GameEvents>(); hud.attach(bus);
  const view: HudView & { touchControls?: boolean } = {
    hp: 4, maxHp: 5, shuriken: 4, shurikenMax: 5, charge: 0, boss: null, hidden: false, lockOn: null,
    prompt: 'Click — Assassinate', paused: false, dead: false, mouseLocked: undefined, affordances: [],
    abilities: [ { id: 'fire', unlocked: true, cooldown: 0, cooldownMax: 15 },
      { id: 'phase', unlocked: false, cooldown: 0, cooldownMax: 30 } ],
  };
  const text: string[] = [], record = (s: string) => text.push(s);
  const c = new Proxy({ globalAlpha: 1, fillText: record, strokeText: record, createLinearGradient: () => ({ addColorStop() {} }) }, {
    get: (t, k) => Reflect.get(t, k) ?? (() => {}),
  }) as unknown as CanvasRenderingContext2D;
  const draw = (v: HudView, dt = 0.35) => {
    text.length = 0; hud.update(dt, v); hud.draw(c, 390, 844, 0, vi.fn()); return text.join('|');
  };
  bus.emit('abilityLocked', { id: 'phase' });
  expect(draw(view)).toContain('Left click|Assassinate');
  expect(text).toContain('R'); expect(text).toContain('Locked · defeat the Hollow Ronin');
  view.touchControls = true;
  expect(draw(view)).not.toMatch(/click|assassinate|locked|\bR\b/i);
  view.prompt = null; view.affordances = ['attack', 'charge', 'throw', 'fire'];
  bus.emit('abilityUnlocked', { id: 'fire', pos: v3() });
  expect(draw(view)).toContain('Dragon’s Breath    ·    Tap');
  expect(draw(view)).not.toMatch(/click|hold to charge|\b[ER]\b/i);
  view.paused = true;
  expect(draw(view)).toContain('Phase · defeat the Hollow Ronin');
  // The camera gesture is distinct from the Attack button on touch.
  expect(text).toContain('Powers'); expect(text).toContain('Combat tips'); expect(text).toContain('Tap Attack');
  expect(text).toContain('Hold Attack'); expect(text).not.toContain('Tap right side');
  expect(text.join('|')).not.toMatch(/Drag (left|right) side|Push to rim|Jump|Dodge|Sneak|Lock on|Assassinate|Movement|Sword & camera/);
  expect(text).not.toContain('Beat a mini-boss'); expect(text).not.toContain('Win a power and full hearts'); expect(text).toContain('Beat a mini-boss to win his power and full hearts');
  expect(text.join('|')).not.toMatch(/bell/i);
  expect(text).toContain('Tap the play button at top right to resume');
  expect(text.join('|')).not.toMatch(/click|mouse|space|shift|tab|\b[XRFEQZ]\b/i);
  // Results receive a fresh view without the now-disposed touch controls.
  delete view.touchControls;
  const end = draw({ ...view, paused: false, run: { state, kills: 8, bosses: state === 'won' ? 4 : 2, time: 47 } }, 2);
  if (state === 'won') {
    expect(end).toContain('Victory');
    expect(end).not.toMatch(/play again/i); // one real HTML button instead
  } else expect(end).toContain('Tap to play again');
  expect(text.join('|')).not.toMatch(/click|space/i);
  hud.dispose();
});

it('projects a visible target only and adds the assassination binding once', () => {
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
  expect(fillText.mock.calls.slice(-2).map(([text]) => text)).toEqual(['Left click', 'Assassinate']);
  translate.mockClear(); project.mockReturnValue({ visible: false, x: 334, y: 71 });
  view.prompt = 'Click — Assassinate'; hud.update(0.01, view); hud.draw(c, 640, 480, 0, project);
  expect(translate).not.toHaveBeenCalledWith(334, 71);
  expect(wash).toHaveBeenCalledOnce();
  expect(translate).toHaveBeenCalledWith(320, 240);
  translate.mockClear(); view.hidden = false;
  hud.update(1, view); hud.draw(c, 640, 480, 0, project);
  expect(translate).not.toHaveBeenCalledWith(320, 240);
  expect(fillText.mock.calls.slice(-2).map(([text]) => text)).toEqual(['Left click', 'Assassinate']);
});

it('marks the throw auto-target at its projected position, hides it with no target, and lets lock-on win', () => {
  const hud = new InkHud(), bus = new EventBus<GameEvents>(); hud.attach(bus);
  const target = v3(3, 1.3, -12);
  const view = { hp: 5, maxHp: 5, shuriken: 3, shurikenMax: 5, charge: 0, boss: null,
    hidden: false, prompt: null, paused: false, dead: false, lockOn: null, throwTarget: target } as HudView & { throwTarget: typeof target | null };
  const translate = vi.fn(), arc = vi.fn();
  const c = new Proxy({ translate, arc, globalAlpha: 1 }, {
    get(t, key) { return Reflect.get(t, key) ?? (() => {}); },
  }) as unknown as CanvasRenderingContext2D;
  const project = vi.fn((p: { x: number; y: number; z: number }) => ({ visible: true, x: 400 + p.x * 10, y: 300 - p.y * 10 }));
  const draw = (time: number) => { translate.mockClear(); arc.mockClear(); project.mockClear(); hud.update(1 / 60, view); hud.draw(c, 1280, 720, time, project); };
  const pip = () => arc.mock.calls.filter(([x, y, r]) => x === 0 && y === 0 && r === 6.5).length;
  draw(0);
  expect(project).toHaveBeenCalledWith(target);
  expect(translate).toHaveBeenCalledWith(430, 287);
  expect(pip()).toBe(1);
  // No target: no mark.
  view.throwTarget = null; draw(0.1);
  expect(translate).not.toHaveBeenCalledWith(430, 287); expect(pip()).toBe(0);
  // A lock-on target wins the throw, and shows only as lock-on.
  view.throwTarget = target; view.lockOn = target; draw(0.2);
  expect(pip()).toBe(0);
  // Off screen: nothing drawn.
  view.lockOn = null; project.mockImplementation(() => ({ visible: false, x: 0, y: 0 })); draw(0.3);
  expect(pip()).toBe(0);
});

it('marks Fire’s own target as a second, flame-tinted mark: at its projected position, apart from the throw mark, hidden without one, lock-on wins', () => {
  const hud = new InkHud(), bus = new EventBus<GameEvents>(); hud.attach(bus);
  const target = v3(3, 1.3, -12), flame = v3(-2, 1.3, -9);
  const view = { hp: 5, maxHp: 5, shuriken: 3, shurikenMax: 5, charge: 0, boss: null, hidden: false, prompt: null,
    paused: false, dead: false, lockOn: null, throwTarget: target, fireTarget: flame } as HudView & { throwTarget: typeof target | null; fireTarget: typeof flame | null };
  const translate = vi.fn(), arc = vi.fn(), quadraticCurveTo = vi.fn(), fills: string[] = [];
  const c = new Proxy({ translate, arc, quadraticCurveTo, globalAlpha: 1, fillStyle: '', fill() { fills.push((c as unknown as { fillStyle: string }).fillStyle); } }, {
    get(t, key) { return Reflect.get(t, key) ?? (() => {}); },
  }) as unknown as CanvasRenderingContext2D;
  const project = vi.fn((p: { x: number; y: number; z: number }) => ({ visible: true, x: 400 + p.x * 10, y: 300 - p.y * 10 }));
  const draw = (time: number) => { translate.mockClear(); arc.mockClear(); quadraticCurveTo.mockClear(); fills.length = 0; project.mockClear(); hud.update(1 / 60, view); hud.draw(c, 1280, 720, time, project); };
  const throwPip = () => arc.mock.calls.filter(([x, y, r]) => x === 0 && y === 0 && r === 6.5).length;
  const tongues = () => fills.filter(f => f === '#ffb23d').length; // the ember flame tongue at Fire's foe
  draw(0);
  // Both marks, each at its own foe: the throw's round pip at the throw target, Fire's flame tongue at its own.
  expect(project).toHaveBeenCalledWith(flame);
  expect(translate).toHaveBeenCalledWith(430, 287); expect(translate).toHaveBeenCalledWith(380, 287);
  expect(throwPip()).toBe(1); expect(tongues()).toBe(1);
  // No separate Fire pick: only the throw mark.
  view.fireTarget = null; draw(0.1);
  expect(tongues()).toBe(0); expect(throwPip()).toBe(1); expect(translate).not.toHaveBeenCalledWith(380, 287);
  // Lock-on wins over both.
  view.fireTarget = flame; view.lockOn = target; draw(0.2);
  expect(tongues()).toBe(0); expect(throwPip()).toBe(0);
  // Off screen: nothing.
  view.lockOn = null; project.mockImplementation(() => ({ visible: false, x: 0, y: 0 })); draw(0.3);
  expect(tongues()).toBe(0);
});

it('hides Fire’s mark on the throw mark’s own foe, without a ready charge, and just outside the viewport', () => {
  const hud = new InkHud(), bus = new EventBus<GameEvents>(); hud.attach(bus);
  const target = v3(3, 1.3, -12), flame = v3(-2, 1.3, -9);
  const fire = (o: Partial<AbilityView> = {}): AbilityView => ({ id: 'fire', unlocked: true, cooldown: 0, cooldownMax: 6, charges: 2, chargesMax: 3, ...o });
  const view: HudView = { hp: 5, maxHp: 5, shuriken: 3, shurikenMax: 5, charge: 0, boss: null, hidden: false, prompt: null,
    paused: false, dead: false, lockOn: null, throwTarget: target, fireTarget: flame, abilities: [fire()] };
  const fills: string[] = [];
  const c = new Proxy({ globalAlpha: 1, fillStyle: '', fill() { fills.push((c as unknown as { fillStyle: string }).fillStyle); } }, {
    get(t, key) { return Reflect.get(t, key) ?? (() => {}); },
  }) as unknown as CanvasRenderingContext2D;
  let at = (p: { x: number; y: number }) => ({ visible: true, x: 400 + p.x * 10, y: 300 - p.y * 10 });
  const project = vi.fn((p: { x: number; y: number; z: number }) => at(p));
  const flames = () => { fills.length = 0; project.mockClear(); hud.update(1 / 60, view); hud.draw(c, 1280, 720, 0, project); return fills.filter(f => f === '#ffb23d').length; };
  expect(flames()).toBe(1);
  // The same foe as the throw mark (combat's coordinates for both): one mark only, and Fire's is never projected.
  view.fireTarget = v3(3, 1.3, -12); expect(flames()).toBe(0);
  expect(project.mock.calls.length).toBe(1);
  view.fireTarget = flame;
  // Spent: no charge left while it refills: hidden, and not projected.
  view.abilities = [fire({ charges: 0, cooldown: 2 })]; expect(flames()).toBe(0); expect(project.mock.calls.length).toBe(1);
  // A refill timer alone does not hide it while a charge remains.
  view.abilities = [fire({ charges: 1, cooldown: 2 })]; expect(flames()).toBe(1);
  // Just outside the viewport (inside the projector's overscan): hidden; just inside: drawn.
  at = p => ({ visible: true, x: p.x === flame.x ? -4 : 430, y: 287 }); expect(flames()).toBe(0);
  at = p => ({ visible: true, x: p.x === flame.x ? 1284 : 430, y: 287 }); expect(flames()).toBe(0);
  at = p => ({ visible: true, x: p.x === flame.x ? 4 : 430, y: p.x === flame.x ? 724 : 287 }); expect(flames()).toBe(0);
  at = p => ({ visible: true, x: p.x === flame.x ? 4 : 430, y: 287 }); expect(flames()).toBe(1);
});

it('hides the shuriken mark just outside the viewport too (inside the projector’s overscan)', () => {
  const hud = new InkHud(), bus = new EventBus<GameEvents>(); hud.attach(bus);
  const view: HudView = { hp: 5, maxHp: 5, shuriken: 3, shurikenMax: 5, charge: 0, boss: null, hidden: false, prompt: null,
    paused: false, dead: false, lockOn: null, throwTarget: v3(3, 1.3, -12) };
  const arc = vi.fn();
  const c = new Proxy({ arc, globalAlpha: 1 }, { get(t, key) { return Reflect.get(t, key) ?? (() => {}); } }) as unknown as CanvasRenderingContext2D;
  const pips = (x: number, y: number) => {
    arc.mockClear(); hud.update(1 / 60, view); hud.draw(c, 1120, 630, 0, () => ({ visible: true, x, y }));
    return arc.mock.calls.filter(([px, py, r]) => px === 0 && py === 0 && r === 6.5).length;
  };
  expect(pips(-4.03, 300)).toBe(0); expect(pips(1124, 300)).toBe(0); expect(pips(500, -2)).toBe(0); expect(pips(500, 633)).toBe(0);
  expect(pips(4, 300)).toBe(1); expect(pips(1116, 626)).toBe(1);
});

it('keeps both Shogun stages left of the portrait touch buttons and announces the break, not Phase III', () => {
  const hud = new InkHud(), bus = new EventBus<GameEvents>(); hud.attach(bus);
  const view: HudView = { hp: 5, maxHp: 5, shuriken: 0, shurikenMax: 0, charge: 0,
    boss: { name: 'The Shogun', hp: 120, maxHp: 340, id: 'shogun', stage: 1 },
    hidden: false, prompt: null, paused: false, dead: false, lockOn: null };
  const translate = vi.fn(), fillText = vi.fn(), fillRect = vi.fn();
  const c = new Proxy({ translate, fillText, fillRect, globalAlpha: 1 }, {
    get(target, key) { return Reflect.get(target, key) ?? (() => {}); },
  }) as unknown as CanvasRenderingContext2D;
  function portrait() {
    fillText.mockClear(); translate.mockClear(); fillRect.mockClear();
    hud.update(0.016, view); hud.draw(c, 390, 844, 0, vi.fn());
    const [center] = translate.mock.calls.find(([, y]) => y === 844 - 39)!;
    const bars = fillRect.mock.calls.filter(([, y, , h]) => y === -6 && h === 13);
    expect(bars).toHaveLength(2);
    const half = (bars[1][0] + bars[1][2]) / 2;
    expect(center - half - 10).toBeGreaterThan(0);
    expect(center + half + 10).toBeLessThan(250); // left edge of Lock On at 390×844
    return fillText.mock.calls.map(([text]) => text);
  }
  bus.emit('bossEngaged', { enemyId: 4, name: 'The Shogun', fortId: 4, boss: 'shogun' });
  portrait();
  bus.emit('bossPhase', { enemyId: 4, boss: 'shogun', phase: 3, fortId: 4 });
  view.boss = { ...view.boss!, stage: 2, hp: 340 };
  const labels = portrait();
  expect(labels).toContain('Armour Broken'); expect(labels).not.toContain('Phase III');
});

it('draws two bars for a two-stage boss: the armour drains, then cracks as the second brushes in; others keep one', () => {
  const hud = new InkHud(), bus = new EventBus<GameEvents>(); hud.attach(bus);
  const view: HudView = { hp: 5, maxHp: 5, shuriken: 0, shurikenMax: 0, charge: 0,
    boss: { name: 'The Shogun', hp: 120, maxHp: 340, id: 'shogun', stage: 1 },
    hidden: false, prompt: null, paused: false, dead: false, lockOn: null };
  const fillRect = vi.fn(), stroke = vi.fn();
  const c = new Proxy({ fillRect, stroke, globalAlpha: 1 }, {
    get(target, key) { return Reflect.get(target, key) ?? (() => {}); },
  }) as unknown as CanvasRenderingContext2D;
  const span = 560, seg = (span - 14) / 2;
  const draw = (dt: number) => { fillRect.mockClear(); stroke.mockClear(); hud.update(dt, view); hud.draw(c, 1280, 720, 0, vi.fn()); };
  draw(0.1);
  // Two ink troughs, the armour filled to its pool, the stage to come shown full but held back.
  expect(fillRect).toHaveBeenCalledWith(0, -6, seg, 13); expect(fillRect).toHaveBeenCalledWith(seg + 14, -6, seg, 13);
  expect(fillRect).toHaveBeenCalledWith(0, -4, seg * 120 / 340, 9);
  expect(fillRect).toHaveBeenCalledWith(seg + 14, -4, seg, 9);
  // The break: stage 2 at full; the armour bar cracks (fracture strokes) and the new bar brushes in, then drains.
  view.boss = { ...view.boss!, hp: 340, stage: 2 };
  draw(0.016);
  expect(fillRect).not.toHaveBeenCalledWith(0, -4, expect.any(Number), 9);
  const growing = fillRect.mock.calls.filter(([x, y, , h]) => x === seg + 14 && y === -4 && h === 9).map(a => a[2] as number);
  expect(growing[0]).toBeLessThan(seg * 0.2);
  draw(1.5);
  expect(stroke.mock.calls.length).toBeGreaterThanOrEqual(11);
  expect(fillRect).toHaveBeenCalledWith(seg + 14, -4, seg, 9);
  view.boss = { ...view.boss!, hp: 170 }; draw(0.016);
  expect(fillRect).toHaveBeenCalledWith(seg + 14, -4, seg / 2, 9);
  // A single-stage boss keeps its one bar.
  view.boss = { name: 'The Bandit King', hp: 50, maxHp: 100, id: 'banditKing' }; draw(0.016);
  expect(fillRect).toHaveBeenCalledWith(0, -6, span, 13);
  expect(fillRect).not.toHaveBeenCalledWith(seg + 14, -6, seg, 13);
});

it('balances the HUD canvas while the opening fades into Spring, before the away warning', () => {
  const hud = new InkHud(), stack: number[] = [];
  const view = { bossEntrance: { progress: .3, skippable: false }, hp: 5, maxHp: 5 } as HudView;
  const c = {
    globalAlpha: 1,
    save() { stack.push(this.globalAlpha); },
    restore() { this.globalAlpha = stack.pop()!; },
  };
  for (let i = 1; i <= 15; i++) {
    hud.update(1 / 60, view);
    // The shell wraps only the partially faded frames. beginOverlay resets transforms, not alpha.
    if (i < 15) { c.save(); c.globalAlpha *= i / 15; }
    hud.draw(c as unknown as CanvasRenderingContext2D, 1440, 810, 0, vi.fn());
    if (i < 15) c.restore();
    expect(c.globalAlpha).toBe(1);
    expect(stack).toHaveLength(0);
  }
});
