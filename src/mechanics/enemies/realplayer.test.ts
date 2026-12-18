// The player-seam acceptance tests, run against BOTH the StubPlayer and the REAL player (createPlayer + createCombatKit).
import { describe, expect, it } from 'vitest';
import type { InputState } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { dist3 } from '../../core/math';
import { chestOf } from '../shared/targeting';
import { NINJA } from '../shared/tuning';
import { at, perchLevel, setup, setupReal, spawn } from './testkit';

const PI = Math.PI;
type Kind = 'stub' | 'real';
const make = (kind: Kind) => (kind === 'stub' ? setup : setupReal);

/** Seconds until ninja 900 goes alert (Infinity within `max`). */
function alertTime(w: ReturnType<typeof setup> | ReturnType<typeof setupReal>, max: number, input: InputState = emptyInput()): number {
  const t0 = w.sim.time;
  for (let i = 0; i < max * 60; i++) {
    w.step(input);
    const a = w.awarenessOf(900).find((e) => e.level === 'alert');
    if (a) return a.time - t0;
  }
  return Infinity;
}

describe.each(['stub', 'real'] as Kind[])('player seam with the %s player', (kind) => {
  it('sight: alerts quickly at close range, about twice as slowly against a sneaking player', () => {
    const stand = alertTime(make(kind)([spawn(900, at(-10, 0, 5), PI)], at(-10, 0, 2)), 3);
    const sneak = alertTime(make(kind)([spawn(900, at(-10, 0, 5), PI)], at(-10, 0, 2)), 3, scriptedInput(['sneak']));
    expect(stand).toBeLessThan(NINJA.detectTimeNear + 0.1);
    expect(sneak / stand).toBeGreaterThan(1.5);
    expect(sneak / stand).toBeLessThan(2.6);
  });

  it('grass: a sneaking player in the plateau grass is hidden and not seen at 6 m', () => {
    const w = make(kind)([spawn(900, at(-5, 12, 88), 0)], at(-5, 12, 94));
    w.run(4, scriptedInput(['sneak']));
    expect(w.player.stealth().hidden).toBe(true);
    expect(w.awarenessOf(900)).toEqual([]);
  });

  it('noise: running unseen behind a wall makes the ninja suspicious', () => {
    const w = make(kind)([spawn(900, at(-47, 0, 74), -PI / 2)], at(-42.5, 0, 72));
    w.run(0.2);
    w.run(0.5, scriptedInput(['forward']));
    expect(w.player.stealth().noiseRadius).toBeGreaterThan(0);
    expect(w.awarenessOf(900).map((e) => e.level)[0]).toBe('suspicious');
  });

  it('assassination opening: behind needs sneaking; from above does not', () => {
    const w = make(kind)([spawn(900, at(-10, 0, 10), 0)], at(-10, 0, 8.5));
    w.run(0.2);
    const n = w.ninjas[0];
    expect(n.canBeAssassinatedBy(w.player)).toBe(false);
    w.run(0.3, scriptedInput(['sneak']));
    expect(n.canBeAssassinatedBy(w.player)).toBe(true);
    // above: the player on the 5 m crate stack, the ninja just beside it
    const a = make(kind)([spawn(900, at(10, 0, 30.1), 0)], at(10, 5, 28.8));
    a.run(0.3);
    expect(a.player.pos.y).toBeGreaterThan(4.9);
    expect(a.ninjas[0].canBeAssassinatedBy(a.player)).toBe(true);
  });

  it('a melee telegraph dodged by a roll toward the ninja: perfect dodge, no damage', () => {
    const w = make(kind)([spawn(900, at(-10, 0, 6), PI)], at(-10, 0, 4.5));
    w.run(0.1);
    w.ninjas[0].notice(w.ctx(), w.player.pos, 'group');
    let dodged = false;
    w.run(2, (t) => {
      const tel = w.events('enemyTelegraph')[0];
      if (tel && !dodged && t >= tel.time + NINJA.slashTelegraph - 0.05) {
        dodged = true;
        return scriptedInput(['forward'], ['dodge']);
      }
      return emptyInput();
    });
    expect(dodged).toBe(true);
    expect(w.events('perfectDodge').length).toBeGreaterThanOrEqual(1);
    const strikeEnd = w.events('enemyTelegraph')[0].time + NINJA.slashTelegraph + NINJA.slashActive + 0.05;
    expect(w.events('playerDamaged').filter((e) => e.time < strikeEnd)).toEqual([]);
  });

  it('a thrown shuriken dodged with a roll does not hit', () => {
    const w = make(kind)([spawn(900, at(10, 0, 36), PI)], at(10, 5, 28), perchLevel());
    w.run(0.1);
    w.ninjas[0].notice(w.ctx(), w.player.pos, 'group');
    let rolled = -1;
    w.run(6, (t) => {
      if (rolled < 0 && w.events('throw', (p) => p.ownerId === 900).length > 0) {
        rolled = t;
        return scriptedInput(['left'], ['dodge']);
      }
      return emptyInput();
    });
    expect(rolled).toBeGreaterThan(0);
    expect(w.events('playerDamaged').filter((e) => e.time >= rolled && e.time < rolled + 1)).toEqual([]);
  });
});

describe('real player only', () => {
  it('attack behind a sneaking approach assassinates silently (real combat kit)', () => {
    const w = setupReal([spawn(900, at(-10, 0, 10), 0), spawn(901, at(-4, 0, 14), 0)], at(-10, 0, 8.6));
    w.run(0.3, scriptedInput(['sneak']));
    expect(w.player.hud().prompt).not.toBeNull();
    w.run(0.05, scriptedInput(['sneak'], ['attack'])); // assassination is ATTACK in the conditions (interact is gamepad-only)
    w.run(1);
    expect(w.ninjas[0].alive()).toBe(false);
    expect(w.ninjas[0].view().anim).toBe('assassinated');
    expect(w.awarenessOf(901)).toEqual([]);
  });

  it('a ninja shuriken cut out of the air by a swipe (real combat kit)', () => {
    const w = setupReal([spawn(900, at(10, 0, 36), PI)], at(10, 5, 28), perchLevel(), 0);
    w.run(0.1);
    w.ninjas[0].notice(w.ctx(), w.player.pos, 'group');
    let swung = -1;
    w.run(6, (t) => {
      const s = w.sim.projectiles.find((p) => p.view().owner === 'enemy' && !p.view().stuck);
      if (swung < 0 && s && dist3(s.view().pos, chestOf(w.player)) < 3.5) {
        swung = t;
        return scriptedInput([], ['attack']);
      }
      return emptyInput();
    });
    expect(swung).toBeGreaterThan(0);
    expect(w.events('deflect').filter((e) => e.time >= swung && e.time < swung + 0.3)).toHaveLength(1);
    expect(w.events('playerDamaged').filter((e) => e.time >= swung && e.time < swung + 0.5)).toEqual([]);
  });
});
