import { expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { distXZ } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { setup as withKnight } from '../heavy/testkit';
import { standsBy } from '../shared/battle';
import { Battles } from './battle';
import { squadFor } from './squad';
import { drillOrder } from './drillYard';
import { at, setup, spawn, wideFlat } from './testkit';

it('the alarm releases waiting blocks at 20, 40 and 60 m one raise apart', () => {
  const level = wideFlat(), groupId = 501, spot = at(0, 0, 0);
  // Rank 54 stands at 20 m, though his leader 52 is behind the 40 m block.
  const blocks = [{ leader: 51, ranks: [] }, { leader: 52, ranks: [54] }, { leader: 53, ranks: [] }, { leader: 55, ranks: [] }];
  level.battles = [{ groupId, ground: [level.bounds], gap: .4, pressing: { max: 4, within: 6 }, lanes: { far: [], sep: .8 },
    yard: { blocks, raiseSec: 1.5, waysPerStep: 3 } }];
  const starts = [at(0, 0, -2), at(20, 0, 0), at(0, 0, 40), at(-60, 0, 0), at(42, 0, 0)];
  level.spawns.enemies = [55, 54, 53, 51, 52].map((id, i) => spawn(id, starts[i], 0, { groupId }));
  const w = setup(level.spawns.enemies, spot, level), battles = new Battles(level);
  w.step();
  battles.step(w.ctx());
  const struck = w.ninjas[0];
  expect(deliverHit(w.ctx(), struck, makeHit(w.player, struck, { kind: 'swipe', damage: 1, knockback: 0 })).applied).toBe(true);
  battles.step(w.ctx());
  const sent: number[] = [], ran: number[] = [], near: number[] = [];
  for (let tick = 0; tick < 16 / FIXED_DT; tick++) {
    w.player.health.hp = w.player.health.max;
    Object.assign(w.player.pos, spot);
    w.ninjas.forEach((a, i) => {
      if (drillOrder(a)) sent[i] ??= tick;
      if (distXZ(a.pos, spot) <= 6) near[i] ??= tick;
    });
    // Measure displacement during the step that starts at this tick, not just permission to move.
    w.step();
    w.ninjas.forEach((a, i) => { if (distXZ(a.pos, starts[i]) > .001) ran[i] ??= tick; });
    battles.step(w.ctx());
  }
  const seconds = (tick: number) => +(tick * FIXED_DT).toFixed(3);
  console.log('yard alarm: 20, 40, 60 m', { startTick: ran.slice(1, 4), startSec: ran.slice(1, 4).map(seconds),
    within6mSec: near.slice(1, 4).map(seconds), firstGapSec: seconds(near[1] - near[0]) });
  expect(sent).toEqual([0, 90, 180, 270, 90]);
  expect(ran.slice(1, 4)).toEqual([90, 180, 270]);

  // His own block was struck: its leader raises only from beyond the pursuit distance.
  const launch = (distance: number, sight = false) => {
    const l = wideFlat();
    l.battles = [{ ...level.battles![0], yard: { blocks: [{ leader: 51, ranks: [52] }, { leader: 53, ranks: [54] }], raiseSec: 1.5, waysPerStep: 3 } }];
    l.spawns.enemies = [at(distance, 0, 0), at(0, 0, -2), at(0, 0, 40), at(0, 0, 42)].map((pos, i) => spawn(51 + i, pos, 0, { groupId }));
    const f = setup(l.spawns.enemies, spot, l), fight = new Battles(l), [leader, red] = f.ninjas;
    f.step(); fight.step(f.ctx());
    if (sight) red.notice(f.ctx(), f.player.pos, 'group');
    else expect(deliverHit(f.ctx(), red, makeHit(f.player, red, { kind: 'swipe', damage: 1, knockback: 0 })).applied).toBe(true);
    fight.step(f.ctx());
    for (let i = 0; i < 60 && fight.reports()[0].state === 'waiting'; i++) {
      f.step(); fight.step(f.ctx());
    }
    expect(fight.reports()[0].state).toBe('fighting');
    expect(drillOrder(red)).toBeDefined();
    for (let t = 0; t <= 90; t++) {
      if (drillOrder(leader)) return seconds(t);
      expect(leader.pos.x).toBeCloseTo(distance, 3);
      f.step(); fight.step(f.ctx());
    }
  };
  const startsByAlarm = { struck: [launch(20), launch(8)], sight: [launch(20, true), launch(8, true)] };
  console.log('first block leader: 20, 8 m', startsByAlarm);
  expect(startsByAlarm).toEqual({ struck: [1.5, 0], sight: [1.5, 0] });
});

it('the yard knight waits for his fourth loss, but eight seconds at least and twelve at most, unless struck', () => {
  function start(cause: 'loss' | 'timeout' | 'blow') {
    const level = wideFlat(), groupId = 501, leader = 61, ranks = [62, 63, 64, 65, 66, 67, 68, 69];
    level.battles = [{ groupId, ground: [level.bounds], gap: .4, pressing: { max: 4, within: 6 },
      yard: { blocks: [{ leader, ranks }], raiseSec: 1.5, waysPerStep: 3 } }];
    const post = at(0, 0, 11);
    level.spawns.enemies = [spawn(leader, post, 0, { groupId, class: 'heavy' }),
      ...ranks.map((id, i) => spawn(id, at(2 * i - 7, 0, 8), 0, { groupId, class: 'blade' }))];
    const w = withKnight(level.spawns.enemies, at(0, 0, 0), level), battles = new Battles(level);
    const [knight, ...reds] = w.enemies;
    w.step(); battles.step(w.ctx());
    const turn = squadFor(w.sim.physics, groupId).turn!;
    const hit = (a: typeof knight, damage: number) => deliverHit(w.ctx(), a, makeHit(w.player, a, { kind: 'shuriken', damage, knockback: 0 }));
    expect(hit(reds[0], 1).applied).toBe(true);
    for (let tick = 0; tick <= 720; tick++) {
      if (cause === 'loss' && tick && tick % 60 === 0 && tick <= 240) expect(hit(reds[tick / 60], 9999).killed).toBe(true);
      if (cause === 'blow' && tick === 180) {
        // A heavy drop gets through his raised guard. A deflection isn't a hit.
        Object.assign(w.player.pos, at(0, 0, 10));
        expect(deliverHit(w.ctx(), knight, makeHit(w.player, knight, { kind: 'drop', damage: 20, heavy: true, knockback: 0 })).applied).toBe(true);
      }
      battles.step(w.ctx());
      if (drillOrder(knight)) return tick * FIXED_DT;
      if (!standsBy(w.sim.physics, knight) || turn.bidding(leader, w.sim.time) || distXZ(knight.pos, post) > .01) throw Error(`knight left his post at ${tick}`);
      w.player.health.hp = w.player.health.max;
      w.step();
    }
    return Infinity;
  }
  const starts = { fourth: start('loss'), timeout: start('timeout'), struck: start('blow') };
  console.log('yard knight: release seconds', starts);
  expect(starts).toEqual({ fourth: 8, timeout: 12, struck: 3 });
});
