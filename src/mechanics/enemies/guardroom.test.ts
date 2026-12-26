import { expect, it } from 'vitest';
import { BarredGates } from '../../core/barredGates';
import { box3 } from '../../core/math';
import { onGround } from '../shared/battle';
import { deliverHit, makeHit } from '../shared/damage';
import { Battles } from './battle';
import { squadFor } from './squad';
import { at, flatLevel, setupReal, solid, spawn } from './testkit';

// Backs to the open entrance at z=0. The opposite door counts all six, never the neighbour.
function guardroom() {
  const floor = [box3(-6, 0, 0, 6, 5, 14)];
  const level = flatLevel([
    box3(-6.5, 0, 0, -6, 5, 14), box3(6, 0, 0, 6.5, 5, 14), box3(-6, 5, 0, 6, 5.5, 14),
    ...[0, 14].flatMap(z => [box3(-6, 0, z - .2, -1.5, 5, z), box3(1.5, 0, z - .2, 6, 5, z)]),
    box3(-3, 0, 7, 3, .8, 8),
  ].map(b => solid(b)));
  const posts = [-3, -1.8, -.6, .6, 1.8, 3].map((x, i) => spawn(3500 + i, at(x, 0, 6), 0, { groupId: 541 }));
  level.spawns.enemies = [...posts, spawn(3510, at(0, 0, 16), Math.PI, { groupId: 542 })];
  level.battles = [{ groupId: 541, gap: .4, room: true, ground: floor },
    { groupId: 542, gap: .4, room: true, ground: [box3(-6, 0, 14.2, 6, 5, 28)] }];
  level.barredGates = [{ id: 41, bar: [box3(-1.5, 0, 14, 1.5, 5, 14.2)], court: floor[0], groups: [541] }];
  const w = setupReal(level.spawns.enemies, at(-.6, 0, -1), level);
  const gates = new BarredGates(w.sim), b = new Battles(level), guards = w.ninjas.slice(0, 6);
  const step = () => {
    w.player.health.hp = w.player.health.max;
    w.step();
    const out = b.step(w.ctx());
    gates.step();
    return out;
  };
  const hit = (i: number, kind: 'assassination' | 'swipe' | 'shuriken', damage: number) =>
    deliverHit(w.ctx(), guards[i], makeHit(w.player, guards[i], { kind, damage, knockback: 0 }));
  for (let i = 0; i < 30; i++) step();
  expect(guards.every(a => a.awareness() === 'unaware')).toBe(true);
  return { w, gates, b, guards, floor, step, hit };
}

it('one guardroom: a silent entrance, its own alarm, four places and a door kept down to the last guard', () => {
  const { w, gates, b, guards, floor, step, hit } = guardroom();
  const inside = at(-.6, 0, 4.7);
  Object.assign(w.player.pos, inside);
  step();
  expect(guards[2].canBeAssassinatedBy(w.player)).toBe(true);
  expect(hit(2, 'assassination', 999).killed).toBe(true);
  for (let i = 0; i < 60; i++) step();
  expect(b.roomAlarm(541)).toBe(false);
  expect(guards.filter(a => a.alive()).map(a => a.awareness())).toEqual(Array(5).fill('unaware'));
  expect(gates.facts()[0].holders?.length).toBe(5);
  expect(hit(1, 'swipe', 1).applied).toBe(true);
  b.step(w.ctx());
  expect(b.roomAlarm(541)).toBe(true);
  expect(guards.filter(a => a.alive()).every(a => a.awareness() === 'alert')).toBe(true);
  expect(squadFor(w.sim.physics, 541).turn?.limit(w.sim.time)?.max).toBe(4);
  let escapes = 0, outsideWake = 0, shortThrows = 0;
  w.sim.events.on('throw', ({ ownerId }) => {
    const a = guards.find(g => g.id === ownerId);
    if (a && Math.hypot(a.pos.x - w.player.pos.x, a.pos.z - w.player.pos.z) < 8) shortThrows++;
  });
  for (let i = 0; i < 3600; i++) {
    Object.assign(w.player.pos, at(0, 0, i < 1800 ? .6 : 12));
    step();
    for (const a of guards) if (a.alive() && !onGround(floor, a.pos.x, a.pos.z)) escapes++;
    if (w.ninjas[6].awareness() !== 'unaware' || b.roomAlarm(542)) outsideWake++;
  }
  expect({ escapes, outsideWake, shortThrows }).toEqual({ escapes: 0, outsideWake: 0, shortThrows: 0 });
  for (const [n, i] of [0, 1, 3, 4, 5].entries()) {
    expect(hit(i, 'swipe', 999).killed, `guard ${3500 + i}`).toBe(true);
    const out = b.step(w.ctx());
    gates.step();
    expect(gates.facts()[0].holders?.length).toBe(4 - n);
    if (n < 4) expect(gates.isOpen(41)).toBe(false);
    expect(out.won).toEqual(n === 4 ? [541] : []);
  }
  expect(b.roomAlarm(541)).toBe(false);

  const entry = guardroom();
  expect(entry.hit(1, 'shuriken', 1).applied).toBe(true);
  expect(entry.b.step(entry.w.ctx()).reset).toEqual([]);
  expect(entry.b.roomAlarm(541)).toBe(true);
  expect(entry.guards.every(a => a.awareness() === 'unaware')).toBe(true);
  expect(entry.hit(1, 'shuriken', 1).applied).toBe(false);
  Object.assign(entry.w.player.pos, inside);
  entry.step();
  expect(entry.guards.every(a => a.awareness() === 'alert')).toBe(true);
  expect(entry.hit(0, 'swipe', 999).killed).toBe(true);
  Object.assign(entry.w.player.pos, at(0, 0, -1));
  expect(entry.b.step(entry.w.ctx()).reset).toEqual([]);
  expect(entry.b.roomAlarm(541)).toBe(true);
  expect(entry.guards[1].hp()).toBe(entry.guards[1].maxHp() - 1);
  Object.assign(entry.w.player.pos, inside);
  expect(entry.guards[2].canBeAssassinatedBy(entry.w.player)).toBe(false);
  entry.step();
  expect(entry.guards.filter(a => a.awareness() === 'alert' && a.alive())).toHaveLength(5);
  entry.b.restart(541);
  expect(entry.b.roomAlarm(541)).toBe(false);
});
