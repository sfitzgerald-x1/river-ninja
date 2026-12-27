import { expect, it } from 'vitest';
import { FIXED_DT, type Battle } from '../../core/contract';
import { box3 } from '../../core/math';
import { Battles, gardenProblems } from './battle';
import { at, flatLevel, setup, spawn, solid } from './testkit';

it('a breath after both opening fours, even with two lost; only a promised last tide survives the mains', () => {
  const of = [[11, 12, 13, 14], [15, 16, 17, 18], [19, 20, 21, 22], [23, 24, 25, 26]];
  const tides = { of, from: ['a', 'b', 'a', 'b'], opening: 2, entrance: true as const, breathSec: 5, endWithMains: true as const };
  const battle: Battle = { groupId: 1, gap: 0.4, ground: [box3(-50, -1, -10, 50, 8, 10)],
    hides: ['a', 'b'].map((id, i) => ({ id, at: at(30, 0, i * 5), exit: at(27, 0, i * 5), maxAtOnce: 4, sign: 'door' })),
    acts: [{ keeper: 10, mains: [10], ends: 'all', maxAlive: 14, tides }] };
  expect(gardenProblems(battle)).toEqual([]);
  for (const bad of [{ breathSec: -1 }, { breathSec: Infinity }, { breathSec: NaN }, { afterMains: true as const },
    { lastAlways: true as const, endWithMains: undefined }, { lastAlways: true as const, of: [of[0]], from: ['a'], opening: 1 }]) {
    expect(gardenProblems({ ...battle, acts: [{ ...battle.acts![0], tides: { ...tides, ...bad } }] })).not.toEqual([]);
  }
  // Drive just the runner's clock, the actors' feet and their falls. No motor or AI can rescue the two upstairs.
  function fight(wall?: number, spec = battle) {
    const level = flatLevel(wall === undefined ? [] : [solid(box3(wall - 2, 0, -9, wall - 1, 5, 9))]);
    level.battles = [spec];
    level.spawns.enemies = [10, ...spec.acts![0].tides!.of.flat()].map(id => spawn(id, at(30, 0, 0), 0));
    const w = setup(level.spawns.enemies, at(-30, 0, 0), level), runner = new Battles(level);
    const man = (id: number) => w.ninjas[id - 10];
    const kill = (...ids: number[]) => ids.forEach(id => { man(id).health.hp = 0; });
    const signs: number[] = [], calls: number[] = [], wins: number[] = [];
    const signed: number[][] = [], arrived: number[][] = [];
    let frame = 0;
    const until = (seconds: number, move?: (t: number) => void) => {
      while (frame <= Math.round(seconds / FIXED_DT)) {
        const time = frame++ * FIXED_DT;
        move?.(time);
        const out = runner.step({ ...w.ctx(), time });
        for (const s of out.hideSigns ?? []) { signs.push(time); signed.push([...s.ids]); }
        for (const a of out.arrivals ?? []) if (a.ids.some(id => id >= 19)) { calls.push(time); arrived.push([...a.ids]); }
        if (out.won.length) wins.push(time);
      }
    };
    until(0);
    return { man, kill, until, signs, signed, calls, arrived, wins, player: w.player };
  }
  const fifth = [27, 28, 29, 30];
  const autumn: Battle = { ...battle, acts: [{ ...battle.acts![0], tides: { ...tides,
    of: [...of, fifth], from: [...tides.from, 'a'], breathSec: 3, lastAlways: true } }] };
  expect(gardenProblems(autumn)).toEqual([]);
  // Lady falls in the opening, its breath, 3's sign, during 3, in 5's own sign or after 5 is out.
  // Each pair gives her fall and the expected time of the fifth's sign.
  for (const [down, sign] of [[1, 6], [4, 6], [7, 7], [10, 15], [25, 24], [28, 24]]) {
    const a = fight(undefined, autumn);
    a.until(sign + 5, t => {
      if (t === down) a.kill(10);
      if (t === 3) a.kill(...of[0], ...of[1]);
      if (t === 12 && down >= 10) a.kill(...of[2]);
      if (t === 21 && down >= 25) a.kill(...of[3]);
      if (t === sign + 4) a.kill(...fifth.slice(1));
      if (t >= sign + 3) a.man(fifth[0]).pos.x = -28;
    });
    expect(a.signed).toEqual([...of.slice(2, down < 6 ? 2 : down < 15 ? 3 : 4), fifth]);
    expect(a.arrived).toEqual([...of.slice(2, down < 9 ? 2 : down < 18 ? 3 : 4), fifth]);
    expect(a.signs.at(-1)).toBe(sign);
    expect(a.calls.at(-1)).toBe(sign + 3);
    expect(a.wins).toEqual([]);
    a.kill(fifth[0]);
    a.until(sign + 6);
    expect(a.wins).toHaveLength(1);
    console.log('Lady down', down, 'sign/call', a.signs, a.calls, 'admitted', a.arrived);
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

it('five lost 30 m away free at most four places; closing again holds the next admission', () => {
  const of = [[11, 12, 13, 14], [15, 16, 17, 18], [19, 20, 21, 22], [23, 24, 25, 26]];
  const company = [27, 28, 29, 30, 31, 32], later = [33, 34, 35], maxAlive = 15;
  const battle: Battle = { groupId: 1, gap: 0.4, ground: [box3(-50, -1, -10, 50, 8, 10)],
    hides: ['a', 'b'].map((id, i) => ({ id, at: at(30, 0, i * 5), exit: at(27, 0, i * 5), maxAtOnce: 4, sign: 'door' })),
    acts: [{ keeper: 10, mains: [10], ends: 'all', maxAlive, company,
      later: [{ ids: later, when: { kind: 'allFallen', ids: [16, 17, 18] } }],
      tides: { of, from: ['a', 'b', 'a', 'b'], opening: 2, entrance: true, breathSec: 3, endWithMains: true } }] };
  expect(gardenProblems(battle)).toEqual([]);
  const level = flatLevel();
  level.battles = [battle];
  level.spawns.enemies = [10, ...of.flat(), ...company, ...later].map(id => spawn(id, at(0, 0, 0), 0));
  const w = setup(level.spawns.enemies, at(0, 0, 0), level), runner = new Battles(level);
  const man = (id: number) => w.ninjas[id - 10], live = new Set([10]), signs: number[] = [], calls: number[] = [];
  const kill = (...ids: number[]) => ids.forEach(id => { man(id).health.hp = 0; live.delete(id); });
  let frame = 0, peak = 0;
  const until = (s: number) => {
    while (frame <= Math.round(s / FIXED_DT)) {
      const time = frame++ * FIXED_DT, out = runner.step({ ...w.ctx(), time });
      if (out.hideSigns?.length) signs.push(time);
      for (const a of out.arrivals ?? []) {
        if (a.ids.includes(19) || a.ids.includes(23)) calls.push(time);
        for (const id of a.ids) { live.add(id); a.tide?.handBack(id); }
      }
      peak = Math.max(peak, live.size);
    }
  };
  until(0);
  const parked = [11, 12, 13, 14, 15];
  for (const id of parked) man(id).pos.x = 30;
  kill(16, 17, 18); // three replacements fill the cap before anyone is lost
  until(18);
  expect(calls).toEqual([18]); // 12 lost + 3 breath + full 3 s sign
  expect(signs).toEqual([15]);
  expect(live.size).toBe(maxAlive + 4);
  kill(20, 21, 22);
  until(28); // #19 is quiet, not lost. A fifth free place would let the fourth tide in.
  expect(signs).toContain(24 + FIXED_DT);
  expect(calls).toEqual([18]);
  kill(19);
  man(11).pos.x = man(12).pos.x = 29; // both close a metre: only three places free this very step
  until(29);
  expect(calls).toEqual([18]);
  kill(27);
  until(30);
  expect(calls).toEqual([18, 29 + FIXED_DT]);
  expect(parked.every(id => man(id).health.hp > 0)).toBe(true);
  console.log('five parked at 30 m, cap', maxAlive, 'peak alive', peak, 'calls', calls);
  expect(peak).toBe(maxAlive + 4);
});
