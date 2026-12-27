import { expect, it } from 'vitest';
import { FIXED_DT, type Battle } from '../../core/contract';
import { box3 } from '../../core/math';
import { Battles, gardenProblems } from './battle';
import { at, flatLevel, setup, spawn } from './testkit';
import { nearestExits } from './regroup';

function doorCompany() {
  const of = [[11, 12, 13, 14], [15, 16, 17, 18]];
  const spec: Battle = { groupId: 1, gap: 0.4, ground: [box3(-50, -1, -10, 50, 8, 10)],
    hides: ['gate', 'wall'].map((id, i) => ({ id, at: at(30, 0, i * 5), exit: at(27, 0, i * 5), maxAtOnce: 4, sign: i ? 'wall' : 'door' })),
    acts: [{ keeper: 10, mains: [10], ends: 'all', company: [19, 20], maxAlive: 16,
      tides: { of, from: ['gate', 'wall'], breathSec: 3 },
      later: [{ ids: [21], when: { kind: 'allFallen', ids: [15] } }] }] };
  expect(gardenProblems(spec)).toEqual([]);
  const level = flatLevel();
  level.battles = [spec];
  level.spawns.enemies = Array.from({ length: 12 }, (_, i) => spawn(10 + i, at(1, 0, 0), 0));
  const w = setup(level.spawns.enemies, at(0, 0, 0), level), runner = new Battles(level);
  const signs: number[][] = [], calls: number[][] = [];
  for (let f = 0; f <= 11 * 60; f++) {
    if (f === 4 * 60) for (const id of of[0]) w.ninjas[id - 10].health.hp = 0;
    if (f === 8 * 60) w.ninjas[5].health.hp = 0;
    const out = runner.step({ ...w.ctx(), time: f * FIXED_DT });
    for (const s of out.hideSigns ?? []) signs.push([f / 60, ...s.ids]);
    for (const a of out.arrivals ?? []) calls.push([f / 60, ...a.ids]);
  }
  return { signs, calls };
}

it('the door company enters on the first step despite the first tide reserving its sign', () => {
  const { signs, calls } = doorCompany();
  expect(signs[0]).toEqual([0, 11, 12, 13, 14]);
  expect(calls.filter(c => c[1] === 19 || c[1] === 11)).toEqual([[0, 19, 20], [3, 11, 12, 13, 14]]);
});

it('a later reserved sign still holds back a direct call even with room to spare', () => {
  // The wall four are already in at 7 s, so only the sign (not a due tide) holds #21 when #15 falls at 8 s.
  const { signs, calls } = doorCompany();
  expect(signs[1]).toEqual([7, 15, 16, 17, 18]);
  expect(calls.filter(c => c[1] === 15 || c[1] === 21)).toEqual([[7, 15, 16, 17, 18], [10, 21]]);
});

it('spring: the pair due at 62.05 waits through the breath and signs again behind the four', () => {
  for (const wall of [false, true]) check(wall);
});

it('winter: the shore signs survive a breath; a fourth wisp waits for room, not for the next tide', () => {
  const of = [[11, 12, 13, 14], [15, 16, 17, 18]], wisps = [19, 20, 21, 22];
  const shore = wisps.map(id => `ice-${id}`);
  const spec: Battle = { groupId: 1, gap: 0.4, ground: [box3(-50, -1, -10, 50, 8, 10)],
    hides: ['wood', ...shore].map((id, i) => ({ id, at: at(30, 0, i), exit: at(26 - i, 0, 0), maxAtOnce: i ? 1 : 4, sign: i ? 'ice' : 'wood' })),
    acts: [{ keeper: 10, mains: [10], ends: 'all', maxAlive: 16,
      tides: { of, from: ['wood', 'wood'], entrance: true, breathSec: 3 },
      later: wisps.map(id => ({ ids: [id], from: shore, when: { kind: 'allFallen', ids: [id === 22 ? 12 : 11] } })),
      swell: { of: 10, at: [0.7, 0.3], caps: [3, 3, 3], ids: wisps } }] };
  expect(gardenProblems(spec)).toEqual([]);
  const level = flatLevel();
  level.battles = [spec];
  level.spawns.enemies = [10, ...of.flat(), ...wisps].map(id => spawn(id, at(1, 0, 0), 0));
  const w = setup(level.spawns.enemies, at(0, 0, 0), level), runner = new Battles(level);
  const signs: number[][] = [], calls: number[][] = [];
  for (let f = 0; f <= 9 * 60; f++) {
    if (f === 60) w.ninjas[1].health.hp = 0;
    if (f === 180) for (const n of w.ninjas.slice(2, 5)) n.health.hp = 0;
    if (f === 300) w.ninjas[9].health.hp = 0;
    const out = runner.step({ ...w.ctx(), time: f * FIXED_DT });
    for (const s of out.hideSigns ?? []) signs.push([f / 60, ...s.ids]);
    for (const a of out.arrivals ?? []) if (f > 0) calls.push([f / 60, ...a.ids]);
  }
  expect(signs).toEqual([[1, 19], [1, 20], [1, 21], [5, 22], [6, ...of[1]]]);
  expect(calls).toEqual([[4, 19], [4, 20], [4, 21], [8, 22], [9, ...of[1]]]);
  expect(nearestExits(spec.hides!.slice(0, 2), w.player.pos, 12, () => false, true)[0].sign).toBe('ice');
});

function check(wall: boolean) {
  const of = [[11, 12, 13, 14], [15, 16, 17, 18]], pair = [19, 20];
  const spec: Battle = { groupId: 1, gap: 0.4, ground: [box3(-50, -1, -10, 50, 8, 10)],
    hides: ['gate', 'wood', 'wall'].map((id, i) => ({ id, at: at(30, 0, i * 5), exit: at(27, 0, i * 5), maxAtOnce: 4, sign: i === 2 ? 'wall' : 'door' })),
    acts: [{ keeper: 10, mains: [10, 21], ends: 'all', maxAlive: 16,
      tides: { of, from: ['gate', wall ? 'wall' : 'gate'], entrance: true, breathSec: 3, half: { from: 1, allFallen: [10] } },
      later: [{ ids: pair, from: ['wood'], when: { kind: 'allFallen', ids: [11] } },
        { ids: [21], from: ['gate'], when: { kind: 'allFallen', ids: [10] } }],
      refill: { ids: [22], for: [11], to: 1, from: ['gate'], own: [22] } }] };
  expect(gardenProblems(spec)).toEqual([]);
  const level = flatLevel();
  level.battles = [spec];
  level.spawns.enemies = Array.from({ length: 13 }, (_, i) => spawn(10 + i, at(1, 0, 0), 0));
  const w = setup(level.spawns.enemies, at(0, 0, 0), level), runner = new Battles(level);
  const signs: number[][] = [], calls: number[][] = [];
  for (let f = 0; f <= 70 * 60; f++) {
    if (f === 59 * 60 + 3) w.ninjas[1].health.hp = 0;
    if (f === 60 * 60) for (const id of [10, 12, 13, 14]) w.ninjas[id - 10].health.hp = 0;
    const out = runner.step({ ...w.ctx(), time: f * FIXED_DT });
    for (const s of out.hideSigns ?? []) signs.push([f / 60, ...s.ids]);
    for (const a of out.arrivals ?? []) if (f > 0) calls.push([f / 60, ...a.ids]);
  }
  // Only the lieutenant keeps his original sign at the Butcher's fall, even during the break.
  expect(signs).toEqual([[59.05, ...pair], [60, 21], [63, ...of[1]], [66, ...pair]]);
  // A wall four reserve the full three seconds even though they are admitted at the sign.
  expect(calls.filter(c => c.includes(21))).toEqual([[63, 21]]);
  expect(calls.filter(c => !c.includes(21))).toEqual([[wall ? 63 : 66, ...of[1]], [66, 22], [69, ...pair]]);
}
