// The edge of a battle's ground stops a red like a wall (NinjaActor.keepOnSide). A wall is something to be pinned against: struck and launched
// toward it again and again he must get his turns as in the open (the Lead, 0d7f5fda). The same blows on the same ground, at its edge and
// in its middle; real red, real player, who stands still between his blows.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3 } from '../../core/math';
import { deliverHit, makeHit, type MechanicsHitInfo } from '../shared/damage';
import { LAUNCH } from '../shared/tuning';
import { at, flatLevel, setupReal, spawn, type World } from './testkit';

const EDGE = 0, MIDDLE = 14;
/** Eight blows from his front toward −z, `every` s apart. */
function pinned(k: number, line: number) {
  const id = 7800 + k * 10 + 1, x = (k % 5) * 2 - 4, sp = [spawn(id, at(x, 0, line + 0.4 + (k % 4) * 0.4), 0, { groupId: 78 })];
  const l: Level = { ...flatLevel([]), battles: [{ groupId: 78, gap: 0.4, ground: [box3(-12, 0, EDGE, 12, 0, 40)] }] };
  l.spawns = { ...l.spawns, enemies: sp };
  const w = setupReal(sp, at(x, 0, line + 3), l, Math.PI) as unknown as World, n = w.ninjas[0], every = 0.9 + (k % 3) * 0.3;
  const step = (s: number) => {
    for (let i = 0; i < Math.round(s * 60); i++) {
      w.player.health.hp = w.player.health.max;
      n.health.hp = n.health.max;
      // (he keeps up with it: always 2.4 m from it, on the side away from the edge)
      Object.assign(w.player.pos, { x: n.pos.x, y: 0, z: Math.max(line + 1, n.pos.z + 2.4) });
      w.step(emptyInput());
    }
  };
  w.run(0.1);
  n.notice(w.ctx(), w.player.pos, 'group');
  step(0.5);
  const told = () => w.events('enemyTelegraph', (e) => e.enemyId === id).length, before = told();
  for (let b = 0; b < 8; b++) {
    const launch = (k + b) % 2 === 0;
    deliverHit(w.ctx(), n, { ...makeHit(w.player, n, { kind: 'swipe', damage: 1, knockback: 0, heavy: true }), knockback: { x: 0, y: 0, z: launch ? -6 : -14 }, ...(launch ? { launch: LAUNCH.vy } : {}) } as MechanicsHitInfo);
    step(every);
  }
  const during = told() - before, from = told(), t0 = w.sim.time;
  let answer = NaN;
  for (let i = 0; i < 80 && Number.isNaN(answer); i++) {
    step(0.1);
    if (told() > from) answer = w.sim.time - t0;
  }
  return { during, answer, z: n.pos.z };
}

describe('the edge is no wall to be pinned against', () => {
  it('struck and launched toward it eight times he gets as many turns as in the open, and answers as soon after the last, 20 runs', () => {
    const edge = Array.from({ length: 20 }, (_, k) => pinned(k, EDGE)), open = Array.from({ length: 20 }, (_, k) => pinned(k, MIDDLE));
    const sum = (r: typeof edge) => r.reduce((s, q) => s + q.during, 0), late = (r: typeof edge) => Math.max(...r.map((q) => (Number.isNaN(q.answer) ? 99 : q.answer)));
    console.log(`WALL: turns during the blows ${sum(edge)} at the edge, ${sum(open)} in the open; answer after the last at the latest ${late(edge).toFixed(1)} s and ${late(open).toFixed(1)} s; ${JSON.stringify(edge.map((q) => q.during))} ${JSON.stringify(open.map((q) => q.during))}`);
    expect(edge.every((q) => q.z >= EDGE - 1e-9)).toBe(true);
    expect(late(edge), 'he answers').toBeLessThan(8);
    expect(late(edge)).toBeLessThanOrEqual(late(open) + 1);
    expect(sum(edge)).toBeGreaterThanOrEqual(sum(open) * 0.8);
  });
});
