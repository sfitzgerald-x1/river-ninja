import { expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { box3 } from '../../core/math';
import { archerSpawn, arena, at, bladeSpawn, flatLevel } from '../archer/testkit';
import { Battles } from './battle';
import { squadFor } from './squad';

it('spring: an open draw finishes; no new bid wins in the break or sign; the next needs no extra lane pause', () => {
  const level = flatLevel(), of = [[11, 12, 13, 14], [15, 16, 17, 18]];
  level.battles = [{ groupId: 1, gap: 0.4, ground: [box3(-50, -1, -50, 50, 8, 50)],
    lanes: { far: [19], gap: 2 },
    hides: [{ id: 'door', at: at(30, 0, 0), exit: at(27, 0, 0), maxAtOnce: 4, sign: 'door' }],
    acts: [{ keeper: 10, mains: [10], ends: 'all', company: [19], maxAlive: 16,
      tides: { of, from: ['door', 'door'], entrance: true, breathSec: 3, breathHoldsBows: true } }] }];
  const blades = [10, ...of.flat()].map(id => bladeSpawn(id, at(id, 0, -8), 0));
  level.spawns.enemies = [...blades, archerSpawn(19, at(0, 0, 18), Math.PI)];
  const w = arena(level.spawns.enemies, at(0, 0, 0), { level, player: 'stub' }), runner = new Battles(level);
  for (const n of w.blades) n.update = () => {};
  let admitted = -1;
  for (let frame = 1; frame <= 8 * 60; frame++) {
    w.step();
    if (frame === 60) for (const n of w.blades) if (of[0].includes(n.id)) n.health.hp = 0;
    const out = runner.step(w.ctx());
    for (const a of out.arrivals ?? []) {
      if (a.ids.includes(15)) admitted = frame;
      for (const id of a.ids) a.tide?.handBack(id);
    }
    if (frame === 3 * 60 || frame === 6 * 60) expect(squadFor(w.sim.physics, 1).turn!.ask(19, w.sim.time)).toBe(false);
  }
  const draws = w.events('enemyTelegraph', p => p.kind === 'shoot');
  expect(draws).toHaveLength(2);
  expect(draws[0].time).toBeLessThan(1);
  expect(w.releases(19)[0].time).toBeGreaterThan(1);
  expect(w.releases(19)[0].time - draws[0].time).toBeCloseTo(Number(draws[0].p.duration), 3);
  expect(admitted).toBe(7 * 60);
  // The turn picks last frame's bidders. Ask at admission, draw one step later.
  expect(draws[1].time).toBeCloseTo((admitted + 1) * FIXED_DT, 5);
});
