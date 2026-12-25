// The REAL launcher (combat kit: light, light, heavy) against REAL blades, end to end (main 8247cf0 + enemies v5.3).
// Measures what the combat coder asked for: air hits after a launcher, the string's damage vs the plain timed three-hit
// combo, and that a launch hit on a blade that is not launchable() is the ordinary heavy stagger.
import { afterEach, describe, expect, it } from 'vitest';
import type { Action } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { createPlayer } from '../player';
import type { PlayerOptions } from '../shared/player';
import { AT, makeArena, useDepth } from '../combat/testing';
import { createNinja, NinjaActor } from './index';
import { TACTICS } from './tactics';
import { spawn } from './testkit';

const LOG = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.LAUNCH_LOG === '1';
const real = (o: PlayerOptions) => createPlayer(o);
const HEAVY = 'heavy' as Action;
const ALL_ON = { whiffCost: true, rhythm: true, riposte: true, footPlant: true, throwAuto: true };
type Arena = ReturnType<typeof makeArena>;

/** A real blade 1.6 m ahead of the player (−20, 0), facing him, with a deep HP pool for measuring. */
const withBlade = (setup?: (n: NinjaActor) => void) => {
  const w = makeArena(real, AT(-20, 0), 0);
  const n = createNinja(spawn(970, AT(-20, 1.6), Math.PI), w.sim.physics.level, { shuriken: w.kit.shuriken }) as NinjaActor; // (he faces the player: a blow at his back is an assassination now)
  (n as unknown as { health: { hp: number } }).health.hp = 9999;
  w.sim.add(n);
  w.settle();
  setup?.(n);
  return { w, n };
};
/** Steps with bookkeeping: hits on the blade, and which of them landed while it was LAUNCHED (air hits). */
const tracker = (w: Arena, n: NinjaActor) => {
  let air = 0;
  let launched = false;
  const step = (i = emptyInput(), k = 1) => {
    for (let j = 0; j < k; j++) {
      const before = n.debug().action;
      const seen = w.events('hit').filter((h) => h.targetId === n.id).length;
      w.step(i);
      const now = w.events('hit').filter((h) => h.targetId === n.id);
      if (before === 'launched') air += now.length - seen;
      if (n.debug().action === 'launched') launched = true;
    }
  };
  const dmg = () => w.events('hit').filter((h) => h.targetId === n.id).reduce((a, h) => a + (h.damage as number), 0);
  return { step, air: () => air, launched: () => launched, dmg };
};
/** The combat bench's two timed lights (press, wait for the swipe window, press). */
const twoLights = (w: Arena, step: (i?: ReturnType<typeof emptyInput>, k?: number) => void) => {
  step(w.input([], ['attack']));
  step(w.input([], [], ['attack']));
  let k = 0;
  while (!w.log.some((e) => (e[0] as string) === 'swipeWindow') && k++ < 60) step();
  step();
  step(w.input([], ['attack']));
  step(w.input([], [], ['attack']));
  const seen = w.log.filter((e) => (e[0] as string) === 'swipeWindow').length;
  k = 0;
  while (w.log.filter((e) => (e[0] as string) === 'swipeWindow').length === seen && k++ < 60) step();
};
/** L, L, launcher, jump-cancel, two air swipes (combat's measured best timing). */
const launcherString = (w: Arena, t: ReturnType<typeof tracker>) => {
  twoLights(w, t.step);
  t.step(w.input([], [HEAVY]));
  let k = 0;
  while ((w.directives.at(-1)?.anim as { attackPhase?: string } | undefined)?.attackPhase !== 'recovery' && k++ < 30) t.step();
  t.step(w.input(['jump', 'forward'], ['jump']));
  t.step(w.input(['forward'], ['attack']));
  t.step(w.input(['forward'], [], ['attack']));
  t.step(w.input(['forward']), 8);
  t.step(w.input(['forward'], ['attack']));
  t.step(w.input(['forward'], [], ['attack']));
  t.step(emptyInput(), 60);
};
const plainCombo = (w: Arena, t: ReturnType<typeof tracker>) => {
  twoLights(w, t.step);
  t.step(w.input([], ['attack']));
  t.step(w.input([], [], ['attack']));
  t.step(emptyInput(), 40);
};

describe('the REAL launcher (L, L, heavy) on REAL blades', () => {
  useDepth(ALL_ON);
  const backstep0 = TACTICS.backstep;
  afterEach(() => {
    (TACTICS as { backstep: boolean }).backstep = backstep0;
  });
  for (const backstep of [true, false]) {
    it(`string vs plain combo, back-step ${backstep ? 'ON (as shipped)' : 'OFF (isolates the launch)'}`, () => {
      (TACTICS as { backstep: boolean }).backstep = backstep;
      const a = withBlade();
      const ta = tracker(a.w, a.n);
      launcherString(a.w, ta);
      const b = withBlade();
      const tb = tracker(b.w, b.n);
      plainCombo(b.w, tb);
      const kinds = a.w.events('hit').filter((h) => h.targetId === a.n.id).map((h) => `${h.kind}${h.damage}`);
      if (LOG)
        console.log(
          `[real launcher] back-step ${backstep ? 'on' : 'off'}: launched ${ta.launched()}, air hits ${ta.air()}, hits ${kinds.join(' ')}; damage string ${ta.dmg().toFixed(1)} vs plain ${tb.dmg().toFixed(1)} (${((100 * ta.dmg()) / Math.max(1, tb.dmg()) - 100).toFixed(0)} %)`,
        );
      expect(ta.launched()).toBe(true);
      expect(ta.air()).toBeGreaterThanOrEqual(2);
      const gain = ta.dmg() / tb.dmg() - 1;
      expect(gain).toBeGreaterThanOrEqual(0.2 - 1e-9);
      expect(gain).toBeLessThanOrEqual(0.3 + 1e-9);
    });
  }
  it('a launch hit on a blade that is NOT launchable() (inside the shared immunity) is the ordinary heavy stagger', () => {
    (TACTICS as { backstep: boolean }).backstep = false;
    const { w, n } = withBlade();
    const t = tracker(w, n);
    twoLights(w, t.step);
    (n as unknown as { downImmunity: number }).downImmunity = 5;
    expect(n.launchable()).toBe(false);
    const hits0 = w.events('hit').filter((h) => h.targetId === n.id).length;
    t.step(w.input([], [HEAVY]));
    let k = 0;
    while (w.events('hit').filter((h) => h.targetId === n.id).length === hits0 && k++ < 40) t.step();
    const last = w.events('hit').filter((h) => h.targetId === n.id).at(-1)!;
    if (LOG) console.log(`[real launcher] immune blade: hit ${last.kind}, reaction ${n.debug().action}`);
    expect(last.kind).toBe('launcher');
    expect(n.debug().action).toBe('stagger');
    expect(t.launched()).toBe(false);
  });
});
