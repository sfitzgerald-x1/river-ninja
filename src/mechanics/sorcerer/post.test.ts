// WHERE HE STANDS WHILE HE IS CALM: never on a top nobody can stand on (Solid.slideTop). No physics moves him while he lives, so nothing
// would ever take him off one. Movement's conditions for his rows in player/arrivalScan.test.ts.
import { expect, it } from 'vitest';
import { BODY_SIZE } from '../../core/contract';
import { box3 } from '../../core/math';
import { onCapAt } from '../shared/kinematics';
import { arena, at, flat, solid, spawn, type Arena } from './testkit';

const { radius, height } = BODY_SIZE.ninja;
const onTop = (w: Arena): boolean => {
  const p = w.sorcerers[0].pos;
  return onCapAt(w.sim.physics, p.x, p.y, p.z, radius, height);
};

it('a post on a top nobody can stand on: from his first step he waits on the ground beside it', () => {
  const level = flat({ solids: [solid(box3(-1, 0, -1, 1, 1, 1), { id: 1, slideTop: true })] });
  const w = arena([spawn(301, at(0, 1, 0))], at(0, 0, -60), { level });
  w.step();
  const p = w.sorcerers[0].pos;
  console.log(`[post] his post on a slide-off top 1 m high: after his first step he is at ${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}`);
  expect(onTop(w)).toBe(false);
  expect(p.y).toBeCloseTo(0, 6);
  expect(Math.hypot(p.x, p.z)).toBeLessThanOrEqual(3 + 1e-6);
  w.run(5);
  expect(onTop(w)).toBe(false);
});

it('a post on a block he can stand on stays where it was put', () => {
  const w = arena([spawn(301, at(0, 1, 0))], at(0, 0, -60), { level: flat({ solids: [solid(box3(-1, 0, -1, 1, 1, 1), { id: 1 })] }) });
  w.step();
  expect(w.sorcerers[0].pos).toEqual(at(0, 1, 0));
});

it('his calm walk never leads over a top nobody can stand on, low as it is: he goes round it or turns back', () => {
  const level = flat({ solids: [solid(box3(-0.15, 0, -1.5, 0.15, 0.6, 1.5), { id: 1, tag: 'brook-arch-rail', slideTop: true })] });
  const w = arena([spawn(301, at(-4, 0, 0), Math.PI / 2, { patrol: [at(-4, 0, 0), at(4, 0, 0)] })], at(0, 0, -60), { level });
  let [steps, least, most] = [0, Infinity, -Infinity];
  w.run(60, undefined, () => {
    if (onTop(w)) steps++;
    least = Math.min(least, w.sorcerers[0].pos.x);
    most = Math.max(most, w.sorcerers[0].pos.x);
    return false;
  });
  console.log(`[post] his patrol across a parapet 0.6 m high, 60 s: ${steps} steps on its top, he walked from x ${least.toFixed(1)} to ${most.toFixed(1)}`);
  expect(most - least).toBeGreaterThan(2); // (he does walk)
  expect(steps).toBe(0);
});
