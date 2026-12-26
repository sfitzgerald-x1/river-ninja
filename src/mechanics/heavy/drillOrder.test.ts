import { beforeEach, expect, it, vi } from 'vitest';
import { box3, distXZ } from '../../core/math';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { HOLD_SWITCH } from '../enemies/squad';
import { wideFlat } from '../enemies/testkit';
import { squadFor } from '../enemies';
import { at, flatLevel, setup, spawn } from './testkit';

// Only the runner's word is a double. Real battle ground, steering and turn.
const ear = vi.hoisted(() => ({ word: undefined as { last: boolean; close: boolean } | undefined }));
vi.mock('../enemies/drillYard', async (load) => ({ ...await load<typeof import('../enemies/drillYard')>(), drillOrder: () => ear.word }));
beforeEach(() => { ear.word = undefined; });

function yard(range: number, drill = true) {
  const level = flatLevel(), post = spawn(83, at(0, 0, range), 0, 'heavy', drill ? { rest: 'drill' } : {});
  level.spawns.enemies = [post];
  level.battles = [{ groupId: 1, ground: [box3(-40, -1, -40, 40, 5, 40)], gap: 0.4, pressing: { max: 2, within: 6 } }];
  const w = setup([post], at(0, 0, 0), level), a = w.heavies[0];
  w.step();
  return { w, a, turn: squadFor(w.sim.physics, 1).turn!, range: () => distXZ(w.player.pos, a.pos) };
}

it('practice is a synchronized idle pose; an alert after his update ends it immediately', () => {
  const { w, a } = yard(30);
  for (let i = 0; i < 120; i++) {
    const now = w.sim.time;
    w.step();
    expect(a.view().anim).toBe('drill');
    expect(a.view().animTime).toBeCloseTo(now, 9);
  }
  expect(w.events('enemyTelegraph')).toHaveLength(0);
  expect(w.events('hit')).toHaveLength(0);
  a.notice(w.ctx(), w.player.pos, 'group');
  expect(a.view().anim).not.toBe('drill');
});

it('the released knight covers 8 m in 4 s from 20 m out, then waits in band without a place', () => {
  const { w, range, turn, a } = yard(20);
  turn.hold(a.id, Infinity);
  for (let i = 0; i < 480; i++) {
    ear.word = { last: false, close: range() > 12 };
    w.step();
    if (i === 239) expect(range()).toBeLessThanOrEqual(12);
  }
  expect(range()).toBeGreaterThanOrEqual(6.5);
  expect(range()).toBeLessThanOrEqual(9.5);
  expect(w.events('enemyTelegraph')).toHaveLength(0);
});

it('last: starts with his back turned at 30 m; comes even while his warning is refused', () => {
  const { w, a, range, turn } = yard(30);
  turn.hold(a.id, Infinity);
  ear.word = { last: true, close: false };
  w.run(12);
  expect(range()).toBeLessThan(6);
  expect(w.events('enemyTelegraph')).toHaveLength(0);
  turn.hold(a.id, w.sim.time);
  w.run(4);
  expect(w.events('enemyTelegraph').length).toBeGreaterThan(0);
});

it('no order and neither order: identical ordinary chase step for step', () => {
  const run = (word: typeof ear.word) => {
    ear.word = word;
    const { w, a } = yard(20, false);
    a.notice(w.ctx(), w.player.pos, 'group');
    return Array.from({ length: 480 }, () => {
      w.step();
      return JSON.stringify([a.view(), w.player.hp(), w.log.splice(0)]);
    });
  };
  expect(run(undefined)).toEqual(run({ last: false, close: false }));
});

it('20 s in step with a bandit and a distance sleeper; comes back in step after investigating', () => {
  const level = wideFlat();
  level.spawns.player = at(0, 0, -15);
  level.spawns.enemies = [0, 135, 138].map((z, i) => spawn(701 + i, at(0, 0, z), 0,
    i === 2 ? 'bandit' : 'heavy', { groupId: 51 + i, rest: 'drill' }));
  const sim = new Sim(level, { activation: true });
  components.createPlayer(sim, level);
  components.spawnEnemies(sim, level);
  const men = sim.actors.filter(a => a.faction === 'enemy');
  expect(men).toHaveLength(3);
  const calls = men.map(() => 0);
  men.forEach((a, i) => { const act = a.update.bind(a); a.update = ctx => { calls[i]++; act(ctx); }; });
  const was = HOLD_SWITCH.on;
  HOLD_SWITCH.on = false;
  try {
    for (let i = 0; i <= 1200; i++) {
      const ctx = sim.step(emptyInput(), FIXED_DT);
      if (i) for (const a of men) {
        const v = a.view();
        expect(v.anim).toBe('drill');
        expect(v.animTime).toBe(ctx.time);
      }
    }
    console.log('heavy 20 s: updates (near, far, bandit)', calls);
    expect(calls[0]).toBe(1201);
    expect(calls[1]).toBeLessThan(10);
    const a = men[0];
    const ctx = sim.step(emptyInput(), FIXED_DT);
    if (!('notice' in a) || typeof a.notice !== 'function') throw new Error('no sentry');
    a.notice(ctx, at(0, 0, 4), 'noise');
    expect(a.view().anim).not.toBe('drill');
    let left = false;
    for (let i = 0; i < 1200; i++) {
      const now = sim.step(emptyInput(), FIXED_DT).time;
      if (a.pos.z > 1) left = true;
      if (left && a.view().anim === 'drill') {
        for (const m of men) expect(m.view().animTime).toBe(now);
        return;
      }
    }
    throw new Error(`did not return; away=${left}, z=${a.pos.z}`);
  } finally { HOLD_SWITCH.on = was; }
});
