// A HEAVY LYING IN WAIT (EnemySpawn.ambush + armAfter; the Mechanics Lead's ruling for the palace's drawbridge hall): he stands in
// plain sight until the squad he waits for is dead and the player is in his trigger, or the player comes within 6 m, or a hit or
// the gate's alarm reaches him; then he fights as any heavy. After the player's resume he waits again.
import { describe, expect, it } from 'vitest';
import { BarredGates, STALL_ALERT_S } from '../../core/barredGates';
import { box3 } from '../../core/math';
import { AUTO } from '../combat/autoTarget';
import { deliverHit, makeHit } from '../shared/damage';
import { AMBUSH, HEAVY } from '../shared/tuning';
import { HEAVY_AI } from './heavy';
import { scriptedInput } from '../../core/input';
import { Rng } from '../../core/math';
import { alertOn, at, flatLevel, setup, setupReal, spawn } from './testkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const AMB = { at: at(0, 0, 10), radius: 12, armAfter: [508] };
/** he waits at (0, 0, 20), facing the player's side; two reds of group 508 stand far to one side, facing away */
function hall(player = at(0, 0, 0), ambush: B = AMB, reds = true) {
  const list = [spawn(3020, at(0, 0, 20), Math.PI, 'heavy', { groupId: 521, ...(ambush ? { ambush } : {}) })];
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
    w.sim.level.barredGates = [{ id: 5, bar: [box3(-2, 0, 40, 2, 4, 41)], court: box3(-45, -0.5, -45, 45, 6, 39), groups: [508, 521] }];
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
  it('THE REDS’ ALARM does not raise him (he is his own group, 521): alert, they fight the player for 20 s, 8–12 m from him, and shout', () => {
    const { w, h, reds } = hall(at(0, 0, -30), { ...AMB, radius: 20 });
    expect(h.groupId).not.toBe(508);
    w.run(0.1);
    const near: number[] = [];
    let blows = 0;
    w.sim.events.on('hit', (e: B) => e.targetId === w.player.id && blows++);
    reds().forEach((r, i) => Object.assign(r.pos, at(9 + 3 * i, 0, 16)));
    for (let k = 0; k < 20 * 60; k++) {
      const a = k / 300; // (he moves about, 8 to 12 m from the heavy)
      const d = 10 + 1.8 * Math.sin(k / 97);
      put(w, Math.cos(a % 1.2) * d, 20 - Math.sin(a % 1.2) * d);
      w.player.hpNow = 6;
      if (w.player.health) w.player.health.hp = w.player.health.max;
      if (k % 120 === 0) for (const r of reds()) (r.notice(w.ctx(), { ...w.player.pos }, 'sight'), r.shout?.(w.ctx()));
      w.step();
      near.push(Math.hypot(w.player.pos.x - h.pos.x, w.player.pos.z - h.pos.z));
      if (h.awareness() !== 'unaware') throw new Error(`raised at ${(k / 60).toFixed(1)} s`);
    }
    console.log(`[wait] 20 s of the reds’ fight ${Math.min(...near).toFixed(1)}–${Math.max(...near).toFixed(1)} m from him: reds ${reds().map((r) => r.awareness()).join(', ')}, ${blows} blows on the player; he still waits`);
    expect(Math.min(...near)).toBeGreaterThan(HEAVY_AI.waitFound);
    expect(reds().every((r) => r.awareness() === 'alert')).toBe(true);
    expect(blows).toBeGreaterThan(0);
    expect(h.waiting).toBe(true);
  }, 60_000);

  it('THE DEAD STAY DEAD: killed, then the player dies and resumes: still dead, his gate does not count him, nothing stands at his post', () => {
    const { w, h, reds } = hall(at(0, 0, 11));
    w.sim.level.barredGates = [{ id: 5, bar: [box3(-2, 0, 40, 2, 4, 41)], court: box3(-45, -0.5, -45, 45, 6, 39), groups: [520, 521] }];
    const gate = new BarredGates(w.sim, { warn: () => {} }) as B;
    w.run(0.1);
    for (const r of reds()) kill(w, r);
    w.run(2);
    expect(h.awareness(), 'risen').toBe('alert');
    kill(w, h);
    expect(h.hp()).toBe(0);
    w.sim.events.emit('playerDied', { pos: { ...w.player.pos } } as B);
    w.run(1);
    put(w, 0, -40);
    w.sim.events.emit('playerRespawn', { pos: { ...w.player.pos } } as B);
    for (let k = 0; k < 20 * 60; k++) {
      w.step();
      gate.step();
      expect(h.alive()).toBe(false);
      expect(h.hp()).toBe(0);
    }
    expect(gate.counted(gate.gates[0])).toEqual([]);
    expect(gate.isOpen(5)).toBe(true);
    put(w, 0, 19);
    w.run(3);
    expect(w.sim.actors.filter((a: B) => a !== w.player && a.alive() && Math.hypot(a.pos.x - h.post.x, a.pos.z - h.post.z) < 5)).toEqual([]);
    expect(w.events('enemyTelegraph', (q: B) => q.enemyId === h.id && (q as B).time > w.sim.time - 3).length).toBe(0);
  }, 60_000);
});

// A HEAVY WITHOUT THE FIELD IS TODAY's (asked for by the Captain): three fights of two ordinary heavies against a real player on
// scripted keys, the second alarmed from the start, the third resumed half-way — each as the attacks they opened (to 0.1 s), the
// hits, their health and where they end (to 0.1 m). Coarse on purpose: the same on macOS and Linux (a hash of every step is not; see
// escort.test.ts's gate-fight pins, exact but only on darwin-arm64). The values were taken with heavy.ts as it was before this rule.
const TODAY: string[] = [
  '1thrust@1.6 1sweep@4.6 2thrust@5.1 | hits 2/5 | 169 hp at -0.5,-4.6; 180 hp at 1.5,0.5',
  '1thrust@0.7 2thrust@2.3 1thrust@3.6 2sweep@5.4 1sweep@6.5 2thrust@8.2 1thrust@9.2 | hits 4/2 | 177 hp at -6.4,12.2; 180 hp at -5.7,13.0',
  '1thrust@2.4 2thrust@3.8 1sweep@5.4 2slam@5.7 1thrust@8.1 2thrust@8.9 | hits 4/3 | 172 hp at 5.5,2.8; 180 hp at 7.0,6.9',
];
function ordinary(seed: number): string {
  const w = setupReal([spawn(301, at(0, 0, 9), Math.PI), spawn(302, at(5, 0, 14), Math.PI)], at(0, 0, 0), flatLevel(), 0) as B, r = new Rng(seed);
  w.player.health.hp = w.player.health.max = 1e5;
  if (seed === 2) for (const h of w.heavies) alertOn(w, h);
  const tells: string[] = [];
  let on = 0, off = 0, k = 0;
  w.sim.events.on('enemyTelegraph', (e: B) => tells.push(`${e.enemyId - 300}${e.kind}@${(k / 60).toFixed(1)}`));
  w.sim.events.on('hit', (e: B) => (e.targetId === w.player.id ? on++ : off++));
  let keys: B[] = [];
  for (; k < 600; k++) {
    if (k % 30 === 0) keys = (['forward', 'left', 'right', 'back'] as B[]).filter(() => r.next() < 0.4);
    if (seed === 3 && k === 300) w.sim.events.emit('playerRespawn', { pos: { ...w.player.pos } } as B);
    w.step(scriptedInput(keys, (r.next() < 0.05 ? ['attack'] : []) as B, [], 0));
  }
  return `${tells.join(' ')} | hits ${on}/${off} | ${w.heavies.map((h: B) => `${Math.round(h.hp())} hp at ${h.pos.x.toFixed(1)},${h.pos.z.toFixed(1)}`).join('; ')}`;
}
describe('a heavy without `ambush`', () => {
  it('fights exactly as before the rule: three pinned fights', () => {
    // (these pins are about the HEAVY: his scripted opponent swings blindly, so he swings by the pick the values were taken with. By today's,
    //  the closest enemy in reach, the same keys land 13 and 10 blows on the heavies in the second and third fight, not 2 and 3.)
    let got: string[];
    const was = AUTO.on;
    AUTO.on = false;
    try {
      got = [1, 2, 3].map(ordinary);
    } finally {
      AUTO.on = was;
    }
    for (const g of got) console.log(`[today] ${g}`);
    expect(got).toEqual(TODAY);
  }, 60_000);
});
