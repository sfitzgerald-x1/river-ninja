// A HEAVY LYING IN WAIT (EnemySpawn.ambush + armAfter; the Mechanics Lead's ruling for the palace's drawbridge hall): he stands in
// plain sight until the squad he waits for is dead and the player is in his trigger, or the player comes within 6 m, or a hit or
// the gate's alarm reaches him; then he fights as any heavy. After the player's resume he waits again.
import { describe, expect, it } from 'vitest';
import { BarredGates, STALL_ALERT_S } from '../../core/barredGates';
import { box3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { AMBUSH, HEAVY } from '../shared/tuning';
import { HEAVY_AI } from './heavy';
import { at, flatLevel, setup, spawn } from './testkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const AMB = { at: at(0, 0, 10), radius: 12, armAfter: [508] };
/** he waits at (0, 0, 20), facing the player's side; two reds of group 508 stand far to one side, facing away */
function hall(player = at(0, 0, 0), ambush: B = AMB, reds = true) {
  const list = [spawn(3020, at(0, 0, 20), Math.PI, 'heavy', { groupId: 520, ...(ambush ? { ambush } : {}) })];
  if (reds) for (const [id, x] of [[3018, 34], [3019, 37]]) list.push(spawn(id, at(x, 0, 34), 0, 'blade', { groupId: 508 }));
  const level = flatLevel() as B;
  level.spawns = { ...level.spawns, enemies: list }; // (the gate reads its members from the authored spawns)
  const w = setup(list, player, level, 0) as B;
  return { w, h: w.heavies[0] as B, reds: () => w.sim.actors.filter((a: B) => a.groupId === 508) as B[] };
}
const kill = (w: B, a: B) => deliverHit(w.ctx(), a, makeHit(w.player, a, { kind: 'swipe', damage: 1e4, poiseDamage: 0, heavy: true, knockback: 0 }));
const put = (w: B, x: number, z: number) => Object.assign(w.player.pos, { x, z });

describe('a heavy lying in wait', () => {
  it('in plain sight of him, in his trigger, the reds alive: he stands at his post, unaware; an ordinary heavy there is on him', () => {
    const a = hall(), b = hall(at(0, 0, 0), null);
    for (const q of [a, b]) (put(q.w, 0, 11), q.w.run(10));
    expect(a.h.awareness()).toBe('unaware');
    expect(Math.hypot(a.h.pos.x, a.h.pos.z - 20)).toBeLessThan(0.05);
    expect(a.h.view().presence ?? 1).toBe(1);
    expect(b.h.awareness()).toBe('alert');
  });
  it('the reds dead: he rises when the player is in his trigger, not before', () => {
    const { w, h, reds } = hall(at(0, 0, -30));
    w.run(0.1);
    kill(w, reds()[0]);
    put(w, 0, 11);
    w.run(2);
    expect(h.awareness(), 'one red lives').toBe('unaware');
    put(w, 0, -30);
    kill(w, reds()[1]);
    w.run(2);
    expect(h.awareness(), 'outside his trigger').toBe('unaware');
    put(w, 0, 11);
    w.run(0.1);
    expect(h.awareness()).toBe('alert');
    w.run(8);
    expect(w.events('enemyTelegraph', (p: B) => p.enemyId === h.id).length, 'he fights').toBeGreaterThan(0);
  });
  it('no reds in the level at all (a reload pruned them): the trigger alone raises him', () => {
    const { w, h } = hall(at(0, 0, 11), AMB, false);
    w.run(0.1);
    expect(h.awareness()).toBe('alert');
  });
  it('the reds alive: he rises for a player within 6 m, a hit from afar, or the gate’s alarm; not for a noise', () => {
    const near = hall(at(0, 0, 20 - HEAVY_AI.waitFound - 0.2));
    near.w.run(3);
    expect(near.h.awareness()).toBe('unaware');
    put(near.w, 0, 20 - HEAVY_AI.waitFound + 0.2);
    near.w.run(0.1);
    expect(near.h.awareness()).toBe('alert');
    const hit = hall();
    hit.w.run(0.1);
    deliverHit(hit.w.ctx(), hit.h, makeHit(hit.w.player, hit.h, { kind: 'shuriken', damage: 5, poiseDamage: 1, heavy: false, knockback: 0 }));
    expect(hit.h.awareness()).toBe('alert');
    const alarm = hall();
    alarm.w.run(0.1);
    alarm.h.notice(alarm.w.ctx(), at(0, 0, 0), 'noise');
    expect(alarm.h.awareness()).toBe('unaware');
    alarm.h.notice(alarm.w.ctx(), at(0, 0, 0), 'group');
    expect(alarm.h.awareness()).toBe('alert');
  });
  it('the player dies with him ALREADY RISEN: on resume he goes home and waits again, his health as it was; the reds judged afresh', () => {
    const { w, h, reds } = hall(at(0, 0, 11));
    w.run(0.1);
    for (const r of reds()) kill(w, r);
    w.run(4);
    put(w, h.pos.x - Math.sin(h.yaw) * 1.6, h.pos.z - Math.cos(h.yaw) * 1.6); // (behind him: his front would turn it)
    deliverHit(w.ctx(), h, makeHit(w.player, h, { kind: 'swipe', damage: 30, poiseDamage: 1, heavy: false, knockback: 0 }));
    expect(h.awareness(), 'risen').toBe('alert');
    const hp = h.hp();
    expect(hp).toBeLessThan(h.maxHp());
    put(w, 0, -40);
    w.sim.events.emit('playerRespawn', { pos: { ...w.player.pos } } as B);
    w.run(20);
    expect(h.awareness()).toBe('unaware');
    expect(Math.hypot(h.pos.x, h.pos.z - 20)).toBeLessThan(0.5);
    expect(h.hp()).toBe(hp);
    put(w, 0, 11);
    w.run(0.1);
    expect(h.awareness(), 'the reds are still dead').toBe('alert');
  });
  it('the first blow from behind on one who waits keeps its bonus: damage × AMBUSH.damageMul and his poise broken', () => {
    const { w, h } = hall();
    w.run(0.1);
    put(w, 0, 21.4); // (set down behind him between two steps: on foot he rises at 6 m)
    const r = deliverHit(w.ctx(), h, makeHit(w.player, h, { kind: 'swipe', damage: 10, poiseDamage: 1, heavy: false, knockback: 0 }));
    expect(r.applied).toBe(true);
    expect(h.maxHp() - h.hp()).toBeCloseTo(10 * HEAVY.damageTaken * AMBUSH.damageMul, 1);
    w.run(0.05);
    expect(h.view().anim).toBe('stagger');
  });
  it('THE REAL GATE: he counts for it while he waits (the reds dead, it stays shut), its alarm raises him after STALL_ALERT_S, and it opens once he is dead', () => {
    const { w, h, reds } = hall(at(0, 0, 8), { at: at(0, 0, 20), radius: 0 });
    w.sim.level.barredGates = [{ id: 5, bar: [box3(-2, 0, 40, 2, 4, 41)], court: box3(-45, -0.5, -45, 45, 6, 39), groups: [508, 520] }];
    const gate = new BarredGates(w.sim, { warn: () => {} });
    let open = 0;
    w.sim.events.on('barredGate', () => open++);
    w.run(0.1);
    for (const r of reds()) kill(w, r);
    let rose = -1;
    for (let k = 0; k < (STALL_ALERT_S + 15) * 60 && rose < 0; k++) {
      w.step();
      gate.step();
      if (h.awareness() === 'alert') rose = k / 60;
    }
    console.log(`[wait] the real gate raised him after ${rose.toFixed(1)} s`);
    expect(open, 'shut the whole time he waited').toBe(0);
    expect(rose).toBeGreaterThan(STALL_ALERT_S - 1);
    expect(rose).toBeLessThan(STALL_ALERT_S + 2);
    // (12 m off, within the ground he defends from his post as any heavy: he comes and strikes)
    w.run(15);
    expect(w.events('enemyTelegraph', (p: B) => p.enemyId === h.id).length, 'he fights').toBeGreaterThan(0);
    expect(open).toBe(0);
    kill(w, h);
    for (let k = 0; k < 5 * 60; k++) (w.step(), gate.step());
    expect(open, 'its last member dead').toBe(1);
  }, 60_000);
  it('OFF BY DEFAULT: a heavy without `ambush` never waits — nothing of it is set up, and a resume leaves him as today', () => {
    const { w, h } = hall(at(0, 0, 0), null);
    w.run(0.1);
    expect(h.wait).toBeNull();
    expect(h.waiting).toBe(false);
    w.sim.events.emit('playerRespawn', { pos: { ...w.player.pos } } as B);
    w.run(1);
    expect(h.waiting).toBe(false);
    expect(h.waitAgain).toBe(false);
  });
});
