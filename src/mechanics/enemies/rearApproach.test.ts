import { describe, expect, it } from 'vitest';
import { scriptedInput } from '../../core/input';
import { distXZ } from '../../core/math';
import { at, setup, setupReal, spawn } from '../bandit/testkit';
import { findApproachTarget, findAssassinationTarget } from '../shared/perception';

const run = scriptedInput(['forward']);
const blade = scriptedInput(['forward'], ['attack']);
const origin = at(0, 0, 0);

describe('footsteps behind a guard', () => {
  for (const cls of ['blade', 'bandit', 'archer'] as const) {
    it(`${cls}: seeing him once during a rear investigation shuts contact and preview even if he circles back`, () => {
      const w = setupReal([spawn(91, { ...origin }, 0, {}, cls)], at(0, 0, -3));
      const n = w.enemies[0];
      for (let tick = 0; tick < 14; tick++) w.step(run);
      expect(n.awareness()).toBe('suspicious');
      expect(findAssassinationTarget(w.ctx(), w.player)?.target.id).toBe(91);
      Object.assign(w.player.pos, at(0, 0, 2));
      w.step();
      expect(n.awareness()).toBe('suspicious');
      const behind = (d: number) => Object.assign(w.player.pos, at(n.pos.x - d * Math.sin(n.yaw), 0, n.pos.z - d * Math.cos(n.yaw)));
      behind(1.8);
      expect(findAssassinationTarget(w.ctx(), w.player)).toBeNull();
      behind(4);
      expect(findApproachTarget(w.ctx(), w.player)).toBeNull();
      Object.assign(w.player.pos, at(0, 0, 2));
      w.run(0.35);
      expect(n.awareness()).toBe('alert');
      Object.assign(w.player.pos, at(0, 0, -55)); // beyond even an alert archer's 44 m sight
      w.run(20);
      expect(n.awareness()).toBe('unaware');
      behind(1.8);
      expect(findAssassinationTarget(w.ctx(), w.player)?.target.id).toBe(91);
    });
    it(`${cls}: the player can run in from 7 m and take the first opening`, () => {
      const w = setupReal([spawn(91, { ...origin }, 0, {}, cls)], at(0, 0, -7));
      const n = w.enemies[0];
      for (let i = 0; i < 70 && !findAssassinationTarget(w.ctx(), w.player); i++) w.step(run);
      expect(n.awareness()).toBe('suspicious');
      expect(w.player.stealth().sneaking).toBe(false);
      expect(w.player.vel.z).toBeGreaterThan(8);
      expect(findAssassinationTarget(w.ctx(), w.player)?.target.id).toBe(91);
      w.step(blade);
      w.run(0.6);
      expect(w.events('assassinate')).toHaveLength(1);
      expect(n.hp()).toBe(0);
    });
    it(`${cls}: seeing him breaks the hesitation; alert closes the opening`, () => {
      const w = setup([spawn(91, { ...origin }, 0, {}, cls)], at(0, 0, -3));
      const n = w.enemies[0];
      w.run(0.15, run);
      expect(n.awareness()).toBe('suspicious');
      Object.assign(w.player.pos, at(0.5, 0, 1.7));
      Object.assign(w.player.vel, origin);
      w.run(0.35);
      expect(n.awareness()).toBe('alert');
      Object.assign(w.player.pos, at(n.pos.x - Math.sin(n.yaw), 0, n.pos.z - Math.cos(n.yaw)));
      expect(findAssassinationTarget(w.ctx(), w.player)).toBeNull();
    });
  }
  it('a lieutenant reacts to footsteps immediately, without the grunt’s pause', () => {
    const w = setup([spawn(91, { ...origin }, 0, {}, 'lieutenant')], at(0, 0, -3));
    w.player.stealth = () => ({ sneaking: false, hidden: false, noiseRadius: 7 });
    w.step();
    expect(w.enemies[0].awareness()).toBe('suspicious');
    expect(w.enemies[0].yaw).not.toBeCloseTo(0);
  });
  it('an archer finishes her turn to the noise before sweeping, even with the runner pressing into her', () => {
    const w = setupReal([spawn(91, { ...origin }, 0, {}, 'archer')], at(0, 0, -10));
    const sprint = scriptedInput(['forward', 'sprint']);
    let opened = false, closed = false;
    for (let i = 0; i < 100; i++) {
      w.step(sprint);
      const contact = !!findAssassinationTarget(w.ctx(), w.player);
      if (closed) expect(contact).toBe(false);
      if (opened && !contact) closed = true;
      if (contact) opened = true;
    }
    expect(closed).toBe(true);
    expect(w.enemies[0].awareness()).toBe('alert');
  });
  for (const cls of ['blade', 'bandit'] as const) {
    for (const seated of [false, true]) it(`${cls}: ${seated ? 'seated' : 'patrolling'} turns after 36 ticks, not prolonged by repeated noise`, () => {
      const w = setup([spawn(91, { ...origin }, 0, seated ? { rest: 'sit' } : { patrol: [at(0, 0, 10), at(0, 0, 18)] }, cls)], at(0, 0, -18));
      const n = w.enemies[0];
      w.run(0.5);
      if (!seated) expect(n.pos.z).toBeGreaterThan(0);
      const here = { ...n.pos }, yaw = n.yaw;
      Object.assign(w.player.pos, at(here.x, 0, here.z - 3));
      w.player.stealth = () => ({ sneaking: false, hidden: false, noiseRadius: 7 });
      for (let i = 0; i < 36; i++) {
        w.step();
        expect(n.awareness()).toBe('suspicious');
        expect(n.yaw).toBeCloseTo(yaw);
        // Patrol motion brakes through the normal motor; it must come to rest, not keep walking.
        expect(distXZ(here, n.pos)).toBeLessThan(0.13);
        if (i > 8) expect(Math.hypot(n.vel.x, n.vel.z)).toBeLessThan(0.01);
      }
      w.step();
      expect(n.yaw).not.toBeCloseTo(yaw);
      w.run(0.35);
      Object.assign(w.player.pos, at(here.x, 0, here.z - 1.5));
      expect(findAssassinationTarget(w.ctx(), w.player)).toBeNull();
    });
    it(`${cls}: a waiting guard is not given away at 5 m, still open for contact`, () => {
      const w = setupReal([spawn(91, { ...origin }, 0, { ambush: { at: at(0, 0, 10), radius: 3 } }, cls)], at(0, 0, -4));
      w.run(0.1);
      expect(findApproachTarget(w.ctx(), w.player)).toBeNull();
      Object.assign(w.player.pos, at(0, 0, -1.6));
      expect(findAssassinationTarget(w.ctx(), w.player)?.target.id).toBe(91);
    });
    it(`${cls}: a sprung guard is not an unaware rear target in his rise`, () => {
      const w = setup([spawn(91, { ...origin }, 0, { ambush: { at: at(0, 0, -5), radius: 3 } }, cls)], at(0, 0, -5));
      w.run(0.1);
      expect(w.events('ambush')).toHaveLength(1);
      Object.assign(w.player.pos, at(0, 0, -1.6));
      expect(findAssassinationTarget(w.ctx(), w.player)).toBeNull();
    });
  }
});
