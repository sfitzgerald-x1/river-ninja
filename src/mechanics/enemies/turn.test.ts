// The shared turn on real reds and the real player: `Level.battles` names their group. Warnings are counted from what is published —
// the telegraphs, the strikes, the shurikens in the air — never from the turn itself.
import { describe, expect, it } from 'vitest';
import { emptyInput } from '../../core/input';
import { box3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { at, flatLevel, setupReal, spawn, type World } from './testkit';

const PI = Math.PI;
function fight(seed: number, turn: boolean, secs = 40, pressing?: { max: number; within: number }) {
  const l = { ...flatLevel([]), ...(turn ? { battles: [{ groupId: 77, gap: 0.4, ...(pressing ? { pressing } : {}) }] } : {}) };
  const reds = [[-3, 9], [3, 9], [-7, 12], [7, 12]].map(([x, z], i) => spawn(7700 + i + 1 + seed * 10, at(x, 0, z), PI, { groupId: 77 }));
  const w = setupReal(reds, at(0, 0, 0), l, 0) as unknown as World;
  w.run(0.1);
  for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
  let two = 0, quiet = 0, longest = 0, near = 0, crowd = '';
  const outside = new Set<number>(), carried = new Map<number, number>();
  let longestCarried = 0;
  const begun = new Set<number>();
  const thrownBy = new Map<number, number>();
  w.sim.events.on('throw', (e) => void thrownBy.set(e.projectileId, e.ownerId));
  for (let i = 0; i < secs * 60; i++) {
    w.player.health.hp = w.player.health.max;
    const was = { ...w.player.pos }, from = new Map(w.ninjas.map((n) => [n.id, { x: n.pos.x, z: n.pos.z }]));
    w.step(emptyInput());
    // WHO PRESSES (the Lead's rule): only who closes in by his own steps. One the player was knocked or walked toward does not, as long as
    // he takes no step nearer himself. Told from the positions alone.
    for (const n of w.ninjas) {
      const far = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
      if (far(n.pos, w.player.pos) >= 6 - 1e-6) { outside.add(n.id); carried.delete(n.id); continue; }
      if (outside.delete(n.id) && far(n.pos, was) >= 6 - 1e-6) carried.set(n.id, 0);
      if (!carried.has(n.id)) continue;
      if (far(n.pos, was) < far(from.get(n.id)!, was) - 0.01) carried.delete(n.id);
      else { carried.set(n.id, carried.get(n.id)! + 1); longestCarried = Math.max(longestCarried, carried.get(n.id)! / 60); }
    }
    const live = w.ninjas.filter((n) => {
      const a = n.debug().action;
      if (a === 'windup' || a === 'throwWindup') begun.add(n.id);
      if (a === 'windup' || a === 'strike' || a === 'throwWindup') return true;
      return w.sim.projectiles.some((q) => {
        const v = q.view();
        return thrownBy.get(q.id) === n.id && q.alive() && !v.stuck && (w.player.pos.x - v.pos.x) * v.vel.x + (w.player.pos.z - v.pos.z) * v.vel.z > 0;
      });
    }).length;
    if (live > 1) two++;
    if (pressing && !crowd) {
      const t = (w.ninjas[0] as unknown as { squad: { turn: { current(): number | null; places: Map<number, { since: number; served: boolean; leaving: number }> } } }).squad.turn;
      const inside = w.ninjas.filter((n) => Math.hypot(n.pos.x - w.player.pos.x, n.pos.z - w.player.pos.z) < 6 - 1e-6 && !carried.has(n.id));
      if (inside.length > 2) crowd = `t ${(i / 60).toFixed(2)} turn ${t.current()}: ` + inside.map((n) => { const q = t.places.get(n.id); return `${n.id} at ${Math.hypot(n.pos.x - w.player.pos.x, n.pos.z - w.player.pos.z).toFixed(2)} m ${n.debug().role}/${n.debug().action} may ${(n as unknown as { mayClose: boolean }).mayClose} place ${q ? `since ${q.since.toFixed(1)}${q.served ? ' served' : ''}${Number.isNaN(q.leaving) ? '' : ' leaving'}` : 'none'}`; }).join(' | ');
    }
    near = Math.max(near, w.ninjas.filter((n) => Math.hypot(n.pos.x - w.player.pos.x, n.pos.z - w.player.pos.z) < 6 - 1e-6 && !carried.has(n.id)).length);
    quiet = live ? 0 : quiet + 1;
    if (i > 180) longest = Math.max(longest, quiet / 60);
  }
  const tells = w.events('enemyTelegraph').length;
  if (crowd) console.log(`CROWD seed ${seed}: ${crowd}`);
  return { two, near, longestCarried, longest, begun: begun.size, tells, sq: (w.ninjas[0] as unknown as { squad: { turn: { stats: { overran: number; clashes: number } } | null } }).squad };
}
describe('four reds that share one turn', () => {
  it('never two warnings at once, all of them attack, none overruns; the same four without it do overlap', () => {
    let overlap = 0;
    for (let s = 0; s < 5; s++) {
      const on = fight(s, true), off = fight(s, false);
      console.log(`TURN seed ${s}: on ${JSON.stringify({ two: on.two, quiet: on.longest, tells: on.tells })} off ${JSON.stringify({ two: off.two, quiet: off.longest, tells: off.tells })}`);
      expect(on.two, `seed ${s}`).toBe(0);
      expect(on.begun).toBe(4);
      expect(on.sq.turn!.stats).toMatchObject({ overran: 0, clashes: 0 });
      expect(off.sq.turn).toBeNull();
      overlap += off.two;
    }
    expect(overlap).toBeGreaterThan(0);
  });
  it('at most two of them within 6 m of a player who stands still, and still all four attack', () => {
    let without = 0;
    for (let s = 0; s < 5; s++) {
      const on = fight(s, true, 40, { max: 2, within: 6 });
      console.log(`PRESS seed ${s}: ${JSON.stringify({ two: on.two, near: on.near, carried: on.longestCarried, quiet: on.longest, tells: on.tells })}`);
      expect(on.two).toBe(0);
      expect(on.near).toBeLessThanOrEqual(2);
      expect(on.longestCarried, 'one he came near by himself backs away').toBeLessThan(3);
      expect(on.begun).toBe(4);
      without = Math.max(without, fight(s, true).near);
    }
    expect(without, 'without the limit').toBeGreaterThan(2);
  });
  it('two guards with a box, both hurt from outside it in the same step: both throw back, never at once', () => {
    const l = { ...flatLevel([]), battles: [{ groupId: 77, gap: 0.4 }] };
    const guard = (id: number, x: number) => spawn(id, at(x, 0, 8), PI, { groupId: 77, guardBox: box3(-7.5, 0, 0.6, 7.5, 0, 11.4) });
    const w = setupReal([guard(7791, -2), guard(7792, 2)], at(0, 0, -5), l, 0) as unknown as World;
    for (let i = 0; i < 90; i++) w.step(emptyInput());
    for (const n of w.ninjas) deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'shuriken', damage: 5, knockback: 0 }));
    let two = 0;
    const threw = new Set<number>();
    for (let i = 0; i < 180; i++) {
      w.player.health.hp = w.player.health.max;
      w.step(emptyInput());
      const live = w.ninjas.filter((n) => n.debug().action === 'throwWindup');
      for (const n of live) threw.add(n.id);
      if (live.length > 1) two++;
    }
    expect(threw.size, 'both answer within 3 s').toBe(2);
    expect(two).toBe(0);
  });
});
