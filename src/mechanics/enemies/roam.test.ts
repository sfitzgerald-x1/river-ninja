import { expect, it } from 'vitest';
import { FIXED_DT, type Battle } from '../../core/contract';
import { box3, distXZ } from '../../core/math';
import { onActiveGround } from '../shared/battle';
import { createBandit } from '../bandit';
import { stubShuriken } from '../shared/testing/stubs';
import { Battles } from './battle';
import { nearestExits } from './regroup';
import { at, flatLevel, setup, spawn } from './testkit';

function garden(roams?: true, tides = false, bandit = false) {
  const of = [[11, 12, 13, 14], [15, 16, 17, 18]];
  const battle: Battle = { groupId: 1, gap: 0.4, ground: [box3(-45, -1, -45, 45, 8, 45)],
    hides: ['far', 'near', 'door'].map((id, i) => ({ id, at: at(0, 0, 36 - i * 10), exit: at(0, 0, 35 - i * 10), maxAtOnce: 4, sign: i === 2 ? 'door' : 'wood' })),
    acts: [{ roams, ground: [box3(-10, -1, -10, 10, 8, 10)], keeper: 10, mains: [10], ends: 'all',
      ...(tides ? { tides: { of, from: ['door', 'door'], entrance: true as const, breathSec: 3 } } : { company: [11] }) }] };
  const level = flatLevel();
  level.battles = [battle];
  level.spawns.enemies = (tides ? [10, ...of.flat()] : [10, 11]).map(id => spawn(id, at(id - 10, 0, -4), 0));
  const w = setup(level.spawns.enemies, at(0, 0, 0), level), runner = new Battles(level);
  const grunt = bandit ? createBandit(spawn(12, at(0, 0, -38), 0, { class: 'bandit' }), level, { shuriken: stubShuriken }) : undefined;
  const signs: number[][] = [], resets: number[] = [];
  let frame = 0;
  const until = (s: number, move = false) => {
    while (frame <= Math.round(s / FIXED_DT)) {
      const time = frame++ * FIXED_DT, ctx = { ...w.ctx(), time };
      const out = runner.step(grunt ? { ...ctx, actors: ctx.actors.map(a => a.id === grunt.id ? grunt : a) } : ctx);
      for (const sign of out.hideSigns ?? []) signs.push([time, ...sign.ids]);
      if (out.reset.length) resets.push(time);
      if (move) w.ninjas[1].update(ctx);
    }
  };
  until(0);
  return { ...w, battle, signs, resets, until };
}

it('only a roaming act lets a red pursue across the section; the garden edge still resets it', () => {
  for (const roams of [undefined, true] as const) {
    const w = garden(roams);
    w.player.pos.z = 25;
    w.until(0.1);
    expect(onActiveGround(w.ctx().physics, w.battle, 0, 25, 0, false)).toBe(!!roams);
    if (roams) {
      w.until(11, true);
      expect(w.resets).toEqual([]);
      expect(w.ninjas[1].pos.z).toBeGreaterThan(14);
      // Let the ordinary recent-warning grace expire while still inside.
      w.until(15);
      w.player.pos.z = 70;
      w.until(25);
      expect(w.resets).toEqual([25]);
    } else {
      w.until(10);
      expect(w.resets).toEqual([10]);
    }
  }
});

it('lost walkers: wait through the break, sign together, restart on sight, move the same men twice at most', () => {
  const w = garden(true, true), group = w.ninjas.slice(1, 3);
  const away = () => group.forEach((a, i) => Object.assign(a.pos, at(i, 0, -32)));
  away();
  // Two keep fighting in reach through second 18. The lost pair would otherwise
  // become eligible at 20, mid-break, ahead of the next four.
  Object.assign(w.ninjas[3].pos, at(-1, 0, 0));
  Object.assign(w.ninjas[4].pos, at(1, 0, 0));
  w.until(18 - FIXED_DT);
  w.ninjas[3].health.hp = w.ninjas[4].health.hp = 0;
  w.until(24);
  // Leave the next four at the player's feet. They aren't candidates for a return.
  for (const a of w.ninjas.slice(5)) Object.assign(a.pos, at(1, 0, 0));
  expect(w.signs[0]).toEqual([21, 15, 16, 17, 18]);
  expect(w.signs[1]).toEqual([24, 11, 12]);
  w.until(27 - FIXED_DT);
  w.player.yaw = Math.PI;
  w.until(27);
  expect(group[0].pos.z).toBe(-32);
  w.player.yaw = 0;
  w.until(31 - FIXED_DT);
  expect(w.signs[2]).toEqual([28, 11, 12]);
  expect(group[0].pos.z).toBe(-32);
  w.until(31);
  expect(group.map(a => a.pos.z)).toEqual([25, 25]);
  expect(distXZ(group[0].pos, group[1].pos)).toBeGreaterThanOrEqual(0.99);
  away();
  w.until(55);
  expect(group[0].pos.z).toBe(25);
  away();
  w.until(82);
  expect(group[0].pos.z).toBe(-32);
  expect(w.signs.filter(s => s.includes(11))).toHaveLength(3);

  // The same exit saves 4 m for a red, 13 m for a bandit. Neither may sign.
  const mixed = garden(true, true, true), red = mixed.ninjas[1];
  for (const a of mixed.ninjas.slice(3)) Object.assign(a.pos, at(1, 0, 0));
  red.pos.x = 0;
  red.pos.z = -29;
  mixed.until(22);
  expect(mixed.signs).toEqual([]);
  red.pos.z = -30;
  mixed.until(26);
  expect(mixed.signs).toEqual([[22.25, 11]]);
  expect(red.pos.z).toBe(25);

  const wood = mixed.battle.hides![1];
  const first = (z: number) => nearestExits([{ ...wood, sign: 'ice', exit: at(0, 0, z) }, wood], mixed.player.pos, 12, () => false)[0].sign;
  expect([first(20), first(19.9)]).toEqual(['wood', 'ice']);
});
