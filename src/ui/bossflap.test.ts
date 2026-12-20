import { expect, it, vi } from 'vitest';
import { DISENGAGE_HOLD, InkHud, RESUME_WINDOW } from './index';
import type { GameEvents, HudView } from '../core/contract';
import { EventBus } from '../core/events';

/** A canvas that records each frame's text: the boss bar prints the name at (0, -20); anything else is the intro card. */
function paper() {
  const texts: { s: string; x: number; y: number }[] = [];
  const state = { globalAlpha: 1, fillStyle: '' as unknown, strokeStyle: '' as unknown };
  const c = new Proxy(state as Record<string, unknown>, {
    get(t, k) {
      if (k === 'fillText') return (s: string, x: number, y: number) => texts.push({ s, x, y });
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
const view = (boss: HudView['boss'], paused = false): HudView => ({ hp: 3, maxHp: 5, shuriken: 3, shurikenMax: 5, charge: 0,
  boss, hidden: false, prompt: null, paused, dead: false, lockOn: null } as HudView);
const engage = { enemyId: 7, fortId: 2, name: NAME, boss: 'dragonEmpress' as const };
const off = { enemyId: 7, fortId: 2 };

type Frames = { bar: number; intro: number; frames: number; phase: string[] };
function rig(simTime?: () => number, renderTime?: () => number) {
  const hud = new InkHud('test.flap'), bus = new EventBus<GameEvents>(); hud.attach(bus, simTime, renderTime);
  const run = (hud as unknown as { run: { introduce: () => void; dismissIntro: (id: number) => void } }).run;
  const intro = vi.spyOn(run, 'introduce'), dismiss = vi.spyOn(run, 'dismissIntro');
  /** `seconds` of 0.1 s frames with this boss view: how many drew her bar, how many her intro card, which phase plaques. */
  const play = (seconds: number, boss: HudView['boss'] = null, paused = false): Frames => {
    const r: Frames = { bar: 0, intro: 0, frames: 0, phase: [] };
    for (let t = 0; t < seconds - 1e-6; t += 0.1) {
      const p = paper(); hud.update(0.1, view(boss, paused)); hud.draw(p.c, 1280, 720, 0, () => ({ visible: false, x: 0, y: 0 }));
      r.frames++;
      if (p.texts.some(q => q.s === NAME && q.x === 0 && q.y === -20)) r.bar++;
      if (p.texts.some(q => q.s.includes(NAME) && !(q.x === 0 && q.y === -20))) r.intro++;
      for (const q of p.texts) if (q.s.startsWith('Phase ') && !r.phase.includes(q.s)) r.phase.push(q.s);
    }
    return r;
  };
  return { hud, bus, intro, dismiss, play };
}

it('a boss flapping at her door (20 engage/disengage pairs, 0.5 s apart): one intro, and her bar on every frame', () => {
  const { bus, intro, play } = rig();
  bus.emit('bossEngaged', engage);
  let bar = 0, frames = 0;
  for (let k = 0; k < 20; k++) {
    let r = play(0.5, empress); bar += r.bar; frames += r.frames;
    bus.emit('bossDisengaged', off);
    r = play(0.5, null); bar += r.bar; frames += r.frames; // the game's view drops her: the HUD holds her bar
    bus.emit('bossEngaged', engage);
  }
  expect(intro).toHaveBeenCalledTimes(1);
  expect(bar).toBe(frames);
});

it('counts the intro card apart from the bar: the card shows once, at the start, and is not restarted by flaps', () => {
  const { bus, play } = rig();
  bus.emit('bossEngaged', engage);
  const first = play(0.5, empress);
  expect(first.intro).toBeGreaterThan(0); expect(first.bar).toBe(first.frames);
  for (let k = 0; k < 8; k++) { bus.emit('bossDisengaged', off); play(0.5, null); bus.emit('bossEngaged', engage); play(0.5, empress); }
  expect(play(0.5, empress).intro).toBe(0); // the 3.7 s card has run out and no flap restarted it
});

it('a real disengage clears after the hold; the same boss within the window resumes without a card; later, a new intro', () => {
  const { bus, intro, play } = rig();
  bus.emit('bossEngaged', engage); play(1, empress);
  bus.emit('bossDisengaged', off);
  expect(play(DISENGAGE_HOLD - 0.15, null).bar).toBeGreaterThan(0); // still held
  play(0.3, null);
  expect(play(0.3, null).bar).toBe(0); // the hold has passed
  bus.emit('bossEngaged', engage); play(0.3, empress);
  expect(intro).toHaveBeenCalledTimes(1); // resumed inside the window: no new card
  bus.emit('bossDisengaged', off); play(DISENGAGE_HOLD + RESUME_WINDOW + 0.5, null);
  bus.emit('bossEngaged', engage);
  expect(intro).toHaveBeenCalledTimes(2); // a new fight after the window
});

it('a defeat clears the bar at once', () => {
  const { bus, play } = rig();
  bus.emit('bossEngaged', engage); play(0.5, empress);
  bus.emit('bossDefeated', { ...off, boss: 'dragonEmpress' });
  expect(play(0.1, null).bar).toBe(0);
});

it.each([
  ['playerDied', { pos: { x: 0, y: 0, z: 0 } }],
  ['playerRespawn', { pos: { x: 0, y: 0, z: 0 } }],
  ['runStart', { at: 0 }],
  ['runEnd', { result: {}, rank: null }],
] as const)('%s ends every encounter at once: no held bar, no intro card, no resume', (event, payload) => {
  for (const held of [true, false]) {
    const { bus, intro, dismiss, play } = rig();
    bus.emit('bossEngaged', engage); play(0.3, empress); // her card is up
    if (held) bus.emit('bossDisengaged', off);
    bus.emit(event, payload as never);
    expect(dismiss).toHaveBeenCalledWith(7);
    const after = play(0.1, null);
    expect(after.bar).toBe(0); expect(after.intro).toBe(0);
    bus.emit('bossEngaged', engage); // engaging again is a new fight (her card again), not a resume
    expect(intro).toHaveBeenCalledTimes(2);
  }
});

it('a resume skips only the card: the phase follows her events, so her next real Phase II still shows', () => {
  for (const ended of [true, false]) { // resumed after the hold, or a flap inside it
    const { bus, intro, play } = rig();
    bus.emit('bossEngaged', engage); play(4, empress);
    bus.emit('bossPhase', { ...off, phase: 2 }); expect(play(0.3, empress).phase).toEqual(['Phase II']);
    play(1.5, empress);
    bus.emit('bossDisengaged', off); play(ended ? DISENGAGE_HOLD + 0.2 : 0.4, null);
    bus.emit('bossEngaged', engage);
    bus.emit('bossPhase', { ...off, phase: 1 }); // she re-engages at full health
    expect(play(0.5, empress).phase).toEqual([]);
    expect(intro).toHaveBeenCalledTimes(1);
    bus.emit('bossPhase', { ...off, phase: 2 }); // her next real transition
    expect(play(0.3, empress).phase).toEqual(['Phase II']);
  }
});

it('a pause freezes the hold: on the sim clock, and without one on the unpaused frames', () => {
  // Without a sim clock: paused frames do not count.
  let r = rig();
  r.bus.emit('bossEngaged', engage); r.play(0.5, empress);
  r.bus.emit('bossDisengaged', off);
  r.play(3, null, true); // paused (the pause sheet covers the HUD; the hold must not run out behind it)
  const back = r.play(0.5, null);
  expect(back.bar).toBe(back.frames); // still held after 3 s of pause
  r.play(0.6, null); expect(r.play(0.2, null).bar).toBe(0);
  // On the sim clock: wall frames do not count; sim time does.
  let sim = 10;
  r = rig(() => sim);
  r.bus.emit('bossEngaged', engage); r.play(0.5, empress);
  r.bus.emit('bossDisengaged', off);
  const frozen = r.play(3, null);
  expect(frozen.bar).toBe(frozen.frames);
  sim += DISENGAGE_HOLD + 0.05;
  expect(r.play(0.1, null).bar).toBe(0);
});

it('hands off to another boss: the held fight ends (its card, its portals), and the held bar keeps no stale stage', () => {
  const { hud, bus, intro, dismiss, play } = rig();
  const portals = (hud as unknown as { portals: { end: (id: number) => void } }).portals;
  const ended = vi.spyOn(portals, 'end');
  const shogun = { name: 'The Shogun', hp: 40, maxHp: 60, id: 'shogun', stage: 2 } as NonNullable<HudView['boss']>;
  bus.emit('bossEngaged', { enemyId: 5, fortId: 4, name: 'The Shogun', boss: 'shogun' }); play(0.5, shogun);
  bus.emit('bossDisengaged', { enemyId: 5, fortId: 4 });
  bus.emit('bossEngaged', engage);
  expect(dismiss).toHaveBeenCalledWith(5); expect(ended).toHaveBeenCalledWith(5);
  expect(intro).toHaveBeenCalledTimes(2);
  play(0.5, empress);
  bus.emit('bossDisengaged', off);
  expect(play(0.3, null).bar).toBeGreaterThan(0); // her held bar
  const held = (hud as unknown as { lastBoss: NonNullable<HudView['boss']> }).lastBoss;
  expect(held.name).toBe(NAME); expect(held.id).toBe('dragonEmpress'); expect(held.stage).toBeUndefined();
});

it('any re-engage starts the phase over (the Ronin resets to Phase I without announcing it): his next Phase II shows', () => {
  for (const gap of [0.4, DISENGAGE_HOLD + 0.2]) { // inside the hold, and a resume after it
    const { bus, play } = rig();
    bus.emit('bossEngaged', engage); play(4, empress);
    bus.emit('bossPhase', { ...off, phase: 2 }); expect(play(0.3, empress).phase).toEqual(['Phase II']);
    play(1.5, empress);
    bus.emit('bossDisengaged', off); play(gap, null);
    bus.emit('bossEngaged', engage); // no Phase I event
    play(0.5, empress);
    bus.emit('bossPhase', { ...off, phase: 2 });
    expect(play(0.3, empress).phase).toEqual(['Phase II']);
  }
});

it('a 1 s hold holds through 60 ticks and clears on the 61st: stamped at its step\'s end, measured on committed sim time', () => {
  const dt = 1 / 60;
  let tick = 0;
  const { bus, play } = rig(() => (tick + 1) * dt, () => tick * dt);
  bus.emit('bossEngaged', engage); play(0.1, empress);
  bus.emit('bossDisengaged', off); // in tick 1 (stamped 1/60)
  for (tick = 1; tick <= 60; tick++) expect(play(0.1, null).bar).toBe(1); // held through tick 60
  expect(tick).toBe(61); expect(play(0.1, null).bar).toBe(0); // clears on tick 61
});

it('a re-engage after the hold ran out (before the next render) does not cancel it: the old fight ends first', () => {
  let sim = 10;
  const { hud, bus, intro, play } = rig(() => sim);
  const ended = vi.spyOn((hud as unknown as { portals: { end: (id: number) => void } }).portals, 'end');
  bus.emit('bossEngaged', engage); play(0.3, empress);
  bus.emit('bossDisengaged', off);
  sim = 10 + DISENGAGE_HOLD + 0.05; // no render between
  bus.emit('bossEngaged', engage);
  expect(ended).toHaveBeenCalledWith(7); // the held fight ended…
  expect(intro).toHaveBeenCalledTimes(1); // …and this one resumed it (inside the window): no new card
});

it('draws no bar on the death frame, even when the game view still carries the boss; again after the shrine resume', () => {
  const { bus, play } = rig();
  bus.emit('bossEngaged', engage); expect(play(0.3, empress).bar).toBe(3);
  bus.emit('playerDied', { pos: { x: 0, y: 0, z: 0 } });
  expect(play(0.3, empress).bar).toBe(0); // the lethal hit landed after the boss updated: her view is still there
  bus.emit('playerRespawn', { pos: { x: 0, y: 0, z: 0 } });
  bus.emit('bossEngaged', engage);
  expect(play(0.2, empress).bar).toBe(2);
});
