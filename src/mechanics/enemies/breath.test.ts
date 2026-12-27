import { expect, it } from 'vitest';
import { FIXED_DT, type Battle } from '../../core/contract';
import { box3 } from '../../core/math';
import { Battles, gardenProblems } from './battle';
import { at, flatLevel, setup, spawn } from './testkit';

it('spring: the pair due at 62.05 waits through the breath and signs again behind the four', () => {
  for (const wall of [false, true]) check(wall);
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
