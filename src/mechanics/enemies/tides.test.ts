import { expect, it } from 'vitest';
import { FIXED_DT, type Battle } from '../../core/contract';
import { box3 } from '../../core/math';
import { Battles, gardenProblems } from './battle';
import { at, flatLevel, setup, spawn, solid } from './testkit';

it('a breath after both opening fours, even with two lost; no tide after the mains, even one signed', () => {
  const of = [[11, 12, 13, 14], [15, 16, 17, 18], [19, 20, 21, 22], [23, 24, 25, 26]];
  const tides = { of, from: ['a', 'b', 'a', 'b'], opening: 2, entrance: true as const, breathSec: 5, endWithMains: true as const };
  const battle: Battle = { groupId: 1, gap: 0.4, ground: [box3(-50, -1, -10, 50, 8, 10)],
    hides: ['a', 'b'].map((id, i) => ({ id, at: at(30, 0, i * 5), exit: at(27, 0, i * 5), maxAtOnce: 4, sign: 'door' })),
    acts: [{ keeper: 10, mains: [10], ends: 'all', maxAlive: 14, tides }] };
  expect(gardenProblems(battle)).toEqual([]);
  for (const bad of [{ breathSec: -1 }, { breathSec: Infinity }, { breathSec: NaN }, { afterMains: true as const }]) {
    expect(gardenProblems({ ...battle, acts: [{ ...battle.acts![0], tides: { ...tides, ...bad } }] })).not.toEqual([]);
  }
  // Drive just the runner's clock, the actors' feet and their falls. No motor or AI can rescue the two upstairs.
  function fight(wall?: number) {
    const level = flatLevel(wall === undefined ? [] : [solid(box3(wall - 2, 0, -9, wall - 1, 5, 9))]);
    level.battles = [battle];
    level.spawns.enemies = [10, ...of.flat()].map(id => spawn(id, at(30, 0, 0), 0));
    const w = setup(level.spawns.enemies, at(-30, 0, 0), level), runner = new Battles(level);
    const man = (id: number) => w.ninjas[id - 10];
    const kill = (...ids: number[]) => ids.forEach(id => { man(id).health.hp = 0; });
    const signs: number[] = [], calls: number[] = [], wins: number[] = [];
    let frame = 0;
    const until = (seconds: number, move?: (t: number) => void) => {
      while (frame <= Math.round(seconds / FIXED_DT)) {
        const time = frame++ * FIXED_DT;
        move?.(time);
        const out = runner.step({ ...w.ctx(), time });
        if (out.hideSigns?.length) signs.push(time);
        for (const a of out.arrivals ?? []) if (a.ids.some(id => id >= 19)) calls.push(time);
        if (out.won.length) wins.push(time);
      }
    };
    until(0);
    return { man, kill, until, signs, calls, wins, player: w.player };
  }
  const f = fight();
  f.kill(12, 13, 14, 16, 17, 18);
  // Upstairs: improve by one metre at 3 s, then pace over that same metre without making progress.
  f.until(23, t => {
    for (const id of [11, 15]) Object.assign(f.man(id).pos, at(-20 - Math.floor(t / 3) % 2, 5, 0));
  });
  console.log('upstairs pair sign/call', f.signs, f.calls);
  expect(f.signs).toEqual([20]); // last best at 3, then 12 out of reach, 5 quiet and the full 3 of the sign
  expect(f.calls).toEqual([23]);
  f.man(19).pos.x = -28;
  f.kill(20, 21, 22);
  f.until(34);
  expect(f.signs).toEqual([20, 31 + FIXED_DT]); // last man quiet for 3, then 5; he is still alive
  f.kill(10); // the very step the fourth is due
  f.until(38);
  console.log('quiet survivor sign/call', f.signs.slice(1), f.calls.slice(1));
  expect(f.calls).toEqual([23]);
  expect(f.wins).toEqual([]); // even one nearby must fall
  f.kill(19);
  f.until(39);
  expect(f.wins).toHaveLength(1); // the two upstairs cannot hold the end either

  // From 60 m out, turn sideways for 10 m round a wall. Even a late turn must not start the breath.
  for (const turn of [6, 24, 36, 48]) {
    const detour = fight(30 - turn);
    detour.kill(...of[0]);
    detour.until(33, t => {
      const m = 2.4 * t, side = Math.max(0, Math.min(10, m - turn));
      const pos = at(Math.max(-30, 30 - m + side), 0, Math.min(side, 80 - m));
      for (const id of of[1]) Object.assign(detour.man(id).pos, pos);
    });
    detour.kill(...of[1]); // within 0.8 m of the player
    detour.until(42);
    console.log('60 m at 2.4 m/s, lateral leg after', turn, 'm; sign/call', detour.signs, detour.calls);
    expect(detour.signs).toEqual([38 + FIXED_DT]);
    expect(detour.calls).toEqual([41 + FIXED_DT]);
  }
  // Once in reach, then the player runs away: 4 m in 4 s still counts without a new nearest.
  const chase = fight();
  chase.kill(...of[0]);
  chase.until(20, t => {
    chase.player.pos.x = -Math.min(30, 6 * t);
    for (const id of of[1]) chase.man(id).pos.x = 2 - t;
  });
  console.log('player retreat sign/call', chase.signs, chase.calls);
  expect(chase.signs).toEqual([]);
  const run = fight();
  run.kill(...of[0]);
  run.until(18, t => { for (const id of of[1]) run.man(id).pos.x = 30 - 2 * t; });
  expect(run.signs).toEqual([]); // all four still gaining ground from 60 m off
  run.kill(...of[1]);
  run.until(27);
  expect(run.signs).toEqual([23 + FIXED_DT]);
  expect(run.calls).toEqual([26 + FIXED_DT]);
});
