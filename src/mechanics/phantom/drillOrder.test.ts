import { beforeEach, expect, it, vi } from 'vitest';
import { box3, distXZ } from '../../core/math';
import { Sim } from '../../core/sim';
import { FIXED_DT } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { components } from '../../game/registry';
import { HOLD_SWITCH } from '../enemies/squad';
import { wideFlat } from '../enemies/testkit';
import { createShuriken } from '../combat/shuriken';
import { throwShuriken } from '../shared/enemy';
import { findAssassinationTarget } from '../shared/perception';
import { squadFor } from '../enemies';
import { at, flatLevel, setup, setupReal, spawn } from './testkit';

// Only the runner's word is a double. Real battle ground, steering and turn.
const ear = vi.hoisted(() => ({ word: undefined as { last: boolean; close: boolean } | undefined }));
vi.mock('../enemies/drillYard', async (load) => ({ ...await load<typeof import('../enemies/drillYard')>(), drillOrder: () => ear.word }));
beforeEach(() => { ear.word = undefined; });

function yard(range: number, drill = true) {
  const level = flatLevel(), post = spawn(83, at(0, 0, range), 0, 'phantom', drill ? { rest: 'drill' } : {});
  level.spawns.enemies = [post];
  level.battles = [{ groupId: 1, ground: [box3(-40, -1, -40, 40, 5, 40)], gap: 0.4, pressing: { max: 2, within: 6 } }];
  const w = setup([post], at(0, 0, 0), level), a = w.phantoms[0];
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

it('the white is in view at the gate, not a buried ambusher, and a real star hits from 20 m', () => {
  const { w, a } = yard(20);
  const present = () => {
    const v = a.view();
    expect(v.hidden || v.untargetable || v.invulnerable).toBeFalsy();
    expect(v.presence ?? 1).toBe(1);
    expect(a.alive()).toBe(true);
  };
  present();
  const hp = a.hp();
  throwShuriken(w.ctx(), createShuriken, { ownerId: w.player.id, faction: 'player', pos: at(0, 1.1, 0),
    vel: at(0, 0, 40), damage: 5, hitKind: 'shuriken', gravity: 0 });
  for (let i = 0; i < 45 && a.hp() === hp; i++) { present(); w.step(); }
  expect(a.hp()).toBeLessThan(hp);
  expect(a.awareness()).toBe('alert');
  expect(a.view().anim).not.toBe('drill');
  expect(a.view().presence ?? 1).toBe(1);
  const other = yard(20);
  ear.word = { last: false, close: true };
  other.w.step();
  expect(other.a.awareness()).toBe('alert');
  expect(other.a.view().presence ?? 1).toBe(1);
  expect(other.a.view().untargetable).not.toBe(true);
});

it('can be assassinated from behind while in formation', () => {
  const post = spawn(83, at(0, 0, 0), 0, 'phantom', { rest: 'drill' });
  const level = flatLevel();
  level.spawns.enemies = [post];
  level.battles = [{ groupId: 1, ground: [box3(-40, -1, -40, 40, 5, 40)], gap: 0.4 }];
  const w = setupReal([post], at(0, 0, -1.7), level);
  // Both actors must finish their initial floor snap before the sneak press.
  for (let i = 0; i < 6; i++) w.step(scriptedInput(['sneak']));
  expect(w.phantoms[0].view().anim).toBe('drill');
  expect(findAssassinationTarget(w.ctx(), w.player)?.target).toBe(w.phantoms[0]);
  w.step(scriptedInput(['sneak', 'attack'], ['attack']));
  expect(w.events('assassinate')).toHaveLength(1);
  expect(w.phantoms[0].alive()).toBe(false);
});

it('close: a stranded white pursues before its first portal', () => {
  const { w, a, range } = yard(30);
  ear.word = { last: false, close: true };
  w.step();
  expect(a.awareness()).toBe('alert');
  for (let i = 0; i < 240 && range() > 12; i++) w.step();
  expect(range()).toBeLessThanOrEqual(12);
});

it('last: starts with his back turned at 30 m; the turn still decides when the warning opens', () => {
  const { w, a, range, turn } = yard(30);
  turn.hold(a.id, Infinity);
  ear.word = { last: true, close: false };
  w.run(4);
  expect(w.events('enemyTelegraph')).toHaveLength(0);
  turn.hold(a.id, w.sim.time);
  let nearest = Infinity;
  for (let i = 0; i < 8 * 60; i++) {
    w.step();
    if (!a.view().untargetable) nearest = Math.min(nearest, range());
  }
  expect(nearest).toBeLessThan(6);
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
    i === 2 ? 'bandit' : 'phantom', { groupId: 51 + i, rest: 'drill' }));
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
    console.log('phantom 20 s: updates (near, far, bandit)', calls);
    expect(calls[0]).toBe(1201);
    expect(calls[1]).toBeLessThan(10);
    // During the return he faces -Z. At 15 m the real player would be
    // spotted (16 m sight), so stand beyond even alert sight for this leg.
    sim.player!.pos.z = -32;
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
