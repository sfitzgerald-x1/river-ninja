import { expect, it } from 'vitest';
import { FIXED_DT, type Battle } from '../../core/contract';
import { box3 } from '../../core/math';
import { Battles, gardenProblems } from './battle';
import { at, flatLevel, setup, spawn } from './testkit';

// Keep the runner's clock, entrance shield and lake queue; script the two falls.
function winter(first: number, mode: 'none' | 'direct' | 'hidden') {
  const blades = [3080, 3115], mains = [...blades, 3118], shore = ['west', 'east'];
  if (mode !== 'none') mains.push(3365);
  const battle: Battle = { groupId: 1, gap: 0.4, ground: [box3(-50, -1, -10, 50, 8, 10)],
    hides: shore.map((id, i) => ({ id, at: at(30, 0, i), exit: at(25, 0, i), maxAtOnce: 1, sign: 'ice' })),
    acts: [{ keeper: 3080, company: [3115], mains, ends: 'all', maxAlive: 16, later: [
      { ids: [3118], after: 3, when: { kind: 'allFallen', ids: blades } },
      ...[20, 21].map(id => ({ ids: [id], from: shore, after: 3, when: { kind: 'allFallen' as const, ids: blades } })),
      ...(mode === 'none' ? [] : [{ ids: [3365], after: 3, ...(mode === 'hidden' ? { from: shore } : {}),
        when: { kind: 'fallenCount' as const, ids: blades, count: 1 } }]),
    ] }] };
  expect(gardenProblems(battle)).toEqual([]);
  const level = flatLevel();
  level.battles = [battle];
  level.spawns.enemies = [...mains, 20, 21].map(id => spawn(id, at(5, 0, 0), 0));
  const w = setup(level.spawns.enemies, at(0, 0, 0), level), runner = new Battles(level);
  const signs: number[][] = [], calls: number[][] = [];
  let hit = false;
  for (let f = 0; f <= 16 * 60; ++f) {
    if (f === 60) w.ninjas[blades.indexOf(first)].health.hp = 0;
    if (f === 8 * 60) w.ninjas[blades.findIndex(id => id !== first)].health.hp = 0;
    const ctx = { ...w.ctx(), time: f * FIXED_DT }, out = runner.step(ctx);
    if (!f) {
      expect(out.entrance?.[0].keeper).toBe(3080);
      runner.holdEntrance(ctx, 1);
      runner.releaseEntrance(ctx, 1);
      hit = w.player.receiveHit({ attackerId: 3080, kind: 'enemySlash', damage: 1, knockback: at(0, 0, 0), pos: w.player.pos, heavy: false }, ctx).applied;
    }
    for (const s of out.hideSigns ?? []) signs.push([f, ...s.ids]);
    for (const a of out.arrivals ?? []) for (const id of a.ids) calls.push([f, id]);
  }
  return { hit, signs, calls };
}

it('a direct first-fall main comes once after 3 s without changing the opening or any lake wave', () => {
  for (const first of [3080, 3115]) {
    const control = winter(first, 'none'), { hit, signs, calls } = winter(first, 'direct');
    expect(control.hit).toBe(true);
    expect(control.signs).toEqual([[660, 20], [660, 21]]);
    expect(control.calls).toEqual([[0, 3115], [660, 3118], [840, 20], [840, 21]]);
    expect(calls.filter(([, id]) => id === 3365)).toEqual([[240, 3365]]);
    expect({ hit, signs, calls: calls.filter(([, id]) => id !== 3365) }).toEqual(control);
  }
});

it('a first-fall group with a hiding place keeps counted entrance cover and its own full sign', () => {
  const { hit, signs, calls } = winter(3080, 'hidden');
  expect(hit).toBe(false);
  expect(signs[0]).toEqual([240, 3365]);
  expect(calls.filter(([, id]) => id === 3365)).toEqual([[420, 3365]]);
});
