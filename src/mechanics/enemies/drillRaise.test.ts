import { expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { distXZ } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { Battles } from './battle';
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
});
