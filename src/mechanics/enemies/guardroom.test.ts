import { expect, it } from 'vitest';
import { BarredGates } from '../../core/barredGates';
import { FIXED_DT } from '../../core/contract';
import { setup as setupMixed } from '../phantom/testkit';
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

it('two blades can warn together only in a room that asks for it; hits stay half a second apart', () => {
  // Whites warn for 0.8 s. Ordinary reds warn for only 0.42 s, shorter than the separation itself.
  for (const blades of [1, 2] as const) {
    const level = flatLevel(), groupId = 542, spot = at(0, 0, 6);
    level.battles = [{ groupId, room: true, gap: .5, ground: [box3(-6, 0, 0, 6, 5, 14)],
      ...(blades === 2 ? { lanes: { far: [], sep: .5, blades } } : {}) }];
    level.spawns.enemies = [[-1, 7], [1, 7], [-1, 10], [1, 10]].map(([x, z], i) =>
      spawn(3506 + i, at(x, 0, z), Math.PI, { groupId, class: i < 2 ? 'blade' : 'phantom' }));
    const w = setupMixed(level.spawns.enemies, { ...spot }, level), b = new Battles(level);
    // Keep both flanks in the picture: a white cannot start a leap unseen in a room.
    Object.assign(w.player, { camera: () => ({ pos: at(0, 2, 1), yaw: 0 }) });
    w.step(); // Place the guards and register their squad before the alarm.
    b.step(w.ctx());
    const turn = squadFor(w.sim.physics, groupId).turn!;
    for (const a of w.enemies) a.notice(w.ctx(), { ...spot }, 'group');
    b.step(w.ctx());
    expect(b.roomAlarm(groupId)).toBe(true);
    let peak = 0, last = -Infinity, by = -1, closest = Infinity;
    w.sim.events.on('hit', ({ attackerId, targetId }) => {
      if (targetId !== w.player.id) return;
      if (by !== -1 && by !== attackerId) closest = Math.min(closest, w.sim.time - last);
      by = attackerId;
      last = w.sim.time;
    });
    const pending = new Set<number>(), returned = new Set<number>();
    for (let i = 0; i < 30 / FIXED_DT || (pending.size && i < 31 / FIXED_DT); i++) {
      w.player.health.hp = w.player.health.max;
      Object.assign(w.player.pos, spot);
      w.step();
      b.step(w.ctx());
      let open = 0;
      for (const a of w.enemies) {
        if (!turn.mine(a.id)) {
          if (pending.delete(a.id)) returned.add(a.id);
        } else if (i < 30 / FIXED_DT && a.view().telegraph !== undefined) {
          pending.add(a.id);
          open++;
        }
      }
      peak = Math.max(peak, open);
    }
    console.log('room blades', { blades, peak, closest, returned: returned.size, ...turn.stats });
    expect(peak).toBe(blades);
    expect(closest).toBeLessThan(Infinity);
    expect(closest).toBeGreaterThanOrEqual(.5 - 1e-9);
    expect(returned.size).toBe(w.enemies.length);
    expect(pending.size).toBe(0);
    expect(turn.stats).toMatchObject({ overran: 0, clashes: 0 });
  }
});
