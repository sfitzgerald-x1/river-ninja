import { expect, it } from 'vitest';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import { box3, distXZ } from '../../core/math';
import { bodyBox, PhysicsWorld } from '../../core/physics';
import { INDOORS } from './indoorWay';
import { Steering } from './steer';
import { at, flatLevel, setup, solid, spawn } from './testkit';

it('walks across a tread from under the stairwell lip without jumping or clipping', () => {
  // Autumn, upper room, start 10, #3263. Translate the pagoda by (0, -68, -850.5), keeping the planner grid aligned.
  // On tread 9 his head is at 4.224; the floor and the rail start at 4.272. The raised feeler wants 4.594.
  const top = 4.765, under = 4.272;
  const from = at(0.59, 2.523, 0.84), aim = at(1.02, top, 0.4);
  const steps = Array.from({ length: 17 }, (_, i) => solid(box3(-3.3, 0, 0.9, 3.5 - 0.4 * i, Math.round(top * (i + 1) / 17 * 1000) / 1000, 3.444)));
  const level = flatLevel([
    ...steps,
    solid(box3(-6, under, -5, 6, top, 0.75)),
    solid(box3(-6, 0, 0.75, -3.3, top, 3.444)),
    solid(box3(-6, 0, 3.444, 6, 8, 3.744)),
    { ...solid(box3(-3.3, under, 0.75, 3.5, top + 0.9, 0.9)), slideTop: true },
  ]);
  level.battles = [{ groupId: 1, ground: [box3(-20, 0, -20, 20, 0, 20)], gap: 0.4, pressing: { max: 3, within: 6 }, indoors: true, indoorRooms: [box3(-6, top - 0.1, -5, 6, 8, 3.444)] }];
  const s = spawn(3263, from, 0);
  level.spawns.enemies = [s];
  const w = setup([s], aim, level), n = w.ninjas[0];
  w.step();
  n.notice(w.ctx(), aim, 'group');
  for (let i = 0; i < 3 / FIXED_DT && n.indoorWay(w.sim.time - FIXED_DT) !== 'walking'; i++) w.step();
  expect(n.indoorWay(w.sim.time - FIXED_DT)).toBe('walking');
  const goal = n.debug().goal!;
  expect(goal.y).toBeCloseTo(from.y);
  expect(distXZ(n.pos, goal)).toBeGreaterThan(2);
  for (let i = 0; i < 0.6 / FIXED_DT && distXZ(n.pos, goal) > INDOORS.arrive; i++) {
    w.step();
    expect(w.sim.physics.isFree(bodyBox({ pos: n.pos, ...BODY_SIZE.ninja }))).toBe(true);
  }
  expect(w.events('jump')).toHaveLength(0);
  expect(distXZ(n.pos, goal)).toBeLessThanOrEqual(INDOORS.arrive);
});

it('retries only a false headroom refusal, never a real low ceiling or a closed way', () => {
  const st = new Steering(), from = at(0, 0, 0), dir = at(0, 0, 1);
  const under = (height: number) => st.fitsUnder(new PhysicsWorld(flatLevel([solid(box3(-2, height, 0.4, 2, 3, 2))])), from, dir, 2);
  expect(under(1.75)).toBe(true);
  expect(under(1.68)).toBe(false);
  expect(under(2.5), 'ordinary clearance is not an excuse to override a block').toBe(false);
  st.closed = (_from, _x, z) => z > 1;
  expect(under(1.75), 'closed at the far probe').toBe(false);
});
