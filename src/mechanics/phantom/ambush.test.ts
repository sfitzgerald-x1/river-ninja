// THE PHANTOM AMBUSH (EnemySpawn.ambush, the contract's semantics; the journey's snowy bamboo forest): hidden and passive
// until its group springs — the road trigger (`at`, `radius`, |dy| ≤ 3 m), a hit on an ambusher, or one of them seeing or
// hearing him (notice.test); ONE 'ambush' event
// (≥ 0.6 s tell); no strike before 0.8 s; a player within 2 m of a still-hidden one has FOUND it (passive, assassinable,
// kept while within 3 m). A phantom without the flag is unchanged.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3 } from '../../core/math';
import { resumePlayer } from '../../game/resume';
import { deliverHit, makeHit } from '../shared/damage';
import { PHANTOM_AI } from './phantom';
import { at, flatLevel, setup, setupReal, spawn, zone } from './testkit';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const ROAD = at(0, 0, 0);
const ambusher = (id: number, x: number, z: number, extra: Partial<EnemySpawn> = {}) => spawn(id, at(x, 0, z), Math.PI, 'phantom', { groupId: 5, ambush: { at: ROAD, radius: 5 }, ...extra });
const trio = () => [ambusher(501, -6, 4), ambusher(502, 6, 4), ambusher(503, 0, 9)];

describe('the phantom ambush (EnemySpawn.ambush)', () => {
  it('lies in wait: in plain sight 20 m off it stays unaware; the road trigger springs ONE ambush; no strike before 0.8 s', () => {
    const w = setup(trio(), at(0, 0, -16), flatLevel(), 0);
    w.run(3); // the player stands in plain view, facing them
    for (const ph of w.phantoms) expect(ph.awareness()).toBe('unaware');
    expect(w.events('ambush')).toHaveLength(0);
    expect(w.events('teleport')).toHaveLength(0);
    // he walks onto the road point
    (w.player as B).pos.z = -2;
    let t0 = -1;
    for (let i = 0; i < 360; i++) {
      w.step();
      if (t0 < 0 && w.events('ambush').length) t0 = w.sim.time;
    }
    const amb = w.events('ambush');
    expect(amb).toHaveLength(1);
    expect(amb[0].p.duration).toBeGreaterThanOrEqual(0.6);
    for (const ph of w.phantoms) expect(ph.awareness()).not.toBe('unaware');
    const strikes = w.events('swipe').filter((e) => w.phantoms.some((ph) => ph.id === e.p.ownerId)).map((e) => e.time);
    const hits = w.events('hit').filter((e) => w.phantoms.some((ph) => ph.id === e.p.attackerId)).map((e) => e.time);
    const first = Math.min(...strikes, ...hits);
    console.log(`[ambush] sprung at ${t0.toFixed(2)} s; first strike +${(first - t0).toFixed(2)} s; strikes at +${strikes.map((t) => (t - t0).toFixed(2)).join(', ')}`);
    expect(first - t0).toBeGreaterThanOrEqual(PHANTOM_AI.ambushNoStrike - 1e-9);
  });

  it('a phantom WITHOUT the flag in the same place sees him and goes alert (unchanged)', () => {
    const w = setup([spawn(510, at(0, 0, 4), Math.PI, 'phantom', { groupId: 6 })], at(0, 0, -10), flatLevel(), 0);
    w.run(4);
    expect(w.phantoms[0].awareness()).not.toBe('unaware');
  });

  it('discovery: within 2 m of a hidden one he has FOUND it — passive and assassinable; the spring leaves it passive while he stays within 3 m', () => {
    const w = setup(trio(), at(-6, 0, 6.5), flatLevel(), 0); // 2.5 m behind 501 (it faces −z, and one in its view it now notices), outside the road trigger
    w.run(0.5);
    const found = w.phantoms.find((ph) => ph.id === 501)!;
    (w.player as B).pos.z = 5.6; // 1.6 m from it
    w.run(0.3);
    expect(found.awareness()).toBe('unaware');
    expect(w.events('ambush')).toHaveLength(0);
    // the group springs (a hit on ANOTHER hidden ambusher), he stays beside the found one
    const other = w.phantoms.find((ph) => ph.id === 503)!;
    other.receiveHit(makeHit(w.player, other, { kind: 'shuriken', damage: 0, knockback: 0 }), w.ctx());
    w.run(0.5);
    expect(w.events('ambush')).toHaveLength(1);
    expect(other.awareness()).not.toBe('unaware');
    expect(found.awareness()).toBe('unaware'); // found: passive while he stays within ambushKeep, and it has not seen a hit of his on another since
    // he walks away: it joins
    (w.player as B).pos.z = -6;
    w.run(0.5);
    expect(found.awareness()).not.toBe('unaware');
  });

  it('a hit on a hidden ambusher springs its group', () => {
    const w = setup(trio(), at(0, 0, -16), flatLevel(), 0);
    w.run(0.5);
    const a = w.phantoms[0];
    a.receiveHit(makeHit(w.player, a, { kind: 'shuriken', damage: 0, knockback: 0 }), w.ctx());
    w.run(0.5);
    expect(w.events('ambush')).toHaveLength(1);
    for (const ph of w.phantoms) expect(ph.awareness()).not.toBe('unaware');
  });

  // ---- the boss reviewer's read of 5fbbbdb
  const states = (w: { phantoms: { awareness(): string }[] }) => w.phantoms.map((ph) => ph.awareness());
  const killAndResume = (w: ReturnType<typeof setupReal>) => {
    deliverHit(w.ctx(), w.player, { ...makeHit(w.phantoms[0], w.player, { damage: 5, kind: 'hazard', knockback: 0 }), heavy: true });
    expect(w.player.alive()).toBe(false);
    w.run(1.0);
    resumePlayer(w.player, at(0, 0, -16), w.ctx());
  };

  it('a SHRINE RESUME after the spring: back to hidden at their posts, the latch cleared — walking in springs it again with its tell', () => {
    const w = setupReal(trio(), at(0, 0, -4.9), flatLevel());
    w.run(0.9);
    expect(w.events('ambush')).toHaveLength(1);
    killAndResume(w);
    w.run(0.95);
    const s1 = states(w);
    w.run(18);
    const s2 = states(w);
    expect(s1.every((x) => x === 'unaware')).toBe(true);
    expect(s2.every((x) => x === 'unaware')).toBe(true);
    for (const ph of w.phantoms) expect(Math.hypot(ph.pos.x - (ph as B).post.x, ph.pos.z - (ph as B).post.z)).toBeLessThan(0.05);
    expect(w.events('ambush')).toHaveLength(1);
    (w.player as B).pos.z = -2;
    w.run(1.0);
    console.log(`[ambush] resume: 0.95 s ${s1.join('/')}, 18.95 s ${s2.join('/')}; walking back in: ${w.events('ambush').length} ambush events, ${states(w).join('/')}`);
    expect(w.events('ambush')).toHaveLength(2);
    expect(states(w).every((x) => x !== 'unaware')).toBe(true);
  });

  it('a death BEFORE the spring leaves them hidden (one spring later); one dead member: the re-spring raises the other two', () => {
    const w = setupReal(trio(), at(0, 0, -16), flatLevel());
    w.run(0.9);
    killAndResume(w);
    w.run(1);
    expect(w.events('ambush')).toHaveLength(0);
    expect(states(w).every((x) => x === 'unaware')).toBe(true);
    // one member dies after a spring, then a resume: two rise on the re-spring
    const v = setupReal(trio(), at(0, 0, -4.9), flatLevel());
    v.run(0.9);
    const dead = v.phantoms[0];
    deliverHit(v.ctx(), dead, makeHit(v.player, dead, { kind: 'swipe', damage: 99, knockback: 0 }));
    expect(dead.alive()).toBe(false);
    killAndResume(v);
    v.run(1);
    (v.player as B).pos.z = -2;
    v.run(1);
    const alive = v.phantoms.filter((ph) => ph.alive());
    expect(v.events('ambush')).toHaveLength(2);
    expect(alive).toHaveLength(2);
    expect(alive.every((ph) => ph.awareness() !== 'unaware')).toBe(true);
  });

  it('a NON-lethal hazard return does not reset a sprung ambush', () => {
    const lv = flatLevel([], [zone('killVolume', box3(-2, -1, -1, 2, 3, 2))]);
    const h = setupReal(trio(), at(0, 0, -10), lv);
    for (let i = 0; i < 120 && !(h.player as B).hazardReturns; i++) h.step(scriptedInput(['forward', 'sprint']));
    expect((h.player as B).hazardReturns).toBe(1);
    expect(h.player.alive()).toBe(true);
    h.run(0.5);
    expect(h.events('ambush')).toHaveLength(1);
    expect(states(h).some((x) => x !== 'unaware')).toBe(true);
  });

  it('discovery on the spring tick does not depend on the actors\' update order', () => {
    const s = trio().map((sp, i) => (i === 2 ? { ...sp, pos: at(0, 0, 1.5), yaw: 0 } : sp));
    const rows: string[] = [];
    for (const order of [s, [s[2], s[0], s[1]]]) {
      const w = setupReal(order, at(0, 0, 0), flatLevel());
      w.step(scriptedInput(['sneak']));
      const f = w.phantoms.find((ph) => ph.id === 503)!;
      rows.push(`[${order.map((e) => e.id).join(',')}] ambush ${w.events('ambush').length}, #503 ${f.awareness()} assassinable ${f.canBeAssassinatedBy(w.player)}`);
      expect(w.events('ambush')).toHaveLength(1);
      expect(f.awareness()).toBe('unaware');
      expect(f.canBeAssassinatedBy(w.player)).toBe(true);
    }
    console.log(`[ambush] update order: ${rows.join(' · ')}`);
  });

  it('a MIXED group: an ordinary blade\'s shout springs the flagged phantoms THROUGH the spring (with its cue), never around it', () => {
    const p = (id: number, x: number, z: number) => spawn(id, at(x, 0, z), Math.PI, 'phantom', { groupId: 5, ambush: { at: ROAD, radius: 5 } });
    const w = setupReal([p(501, 6, 1), p(502, -6, 1), spawn(503, at(0, 0, -3), Math.PI, 'blade', { groupId: 5 })], at(0, 0, -10), flatLevel());
    w.run(6);
    const amb = w.events('ambush');
    const ports = w.events('teleport', (e) => e.actorId === 501 || e.actorId === 502);
    console.log(`[ambush] mixed group: ${amb.length} ambush event(s) at ${amb.map((e) => e.time.toFixed(2)).join(',')}; phantom portals from ${ports.length ? ports[0].time.toFixed(2) : '-'}; ${w.phantoms.map((ph) => ph.awareness()).join('/')}`);
    // every flagged phantom that woke did so through ONE spring with its cue, before any portal of theirs
    if (w.phantoms.some((ph) => ph.awareness() !== 'unaware')) {
      expect(amb).toHaveLength(1);
      if (ports.length) expect(ports[0].time).toBeGreaterThanOrEqual(amb[0].time);
    }
  });

  it('a resume INSIDE the trigger never springs it: no cue while he stays, exactly one when he leaves and comes back', () => {
    const rows: string[] = [];
    for (const [d, deadOne] of [[0, false], [3, false], [4.99, false], [5, false], [3, true]] as [number, boolean][]) {
      const w = setupReal(trio(), at(0, 0, -4.9), flatLevel());
      w.run(0.9);
      expect(w.events('ambush')).toHaveLength(1);
      if (deadOne) {
        const v = w.phantoms[0];
        deliverHit(w.ctx(), v, makeHit(w.player, v, { kind: 'swipe', damage: 99, knockback: 0 }));
      }
      deliverHit(w.ctx(), w.player, { ...makeHit(w.phantoms[1], w.player, { damage: 5, kind: 'hazard', knockback: 0 }), heavy: true });
      w.run(1.0);
      resumePlayer(w.player, at(0, 0, -d), w.ctx());
      w.run(2);
      const inside = w.events('ambush').length - 1;
      (w.player as B).pos.z = -8; // out past radius + 1
      w.run(0.5);
      (w.player as B).pos.z = -2; // and back in
      w.run(1);
      const total = w.events('ambush').length - 1;
      rows.push(`${d} m${deadOne ? ' (one dead)' : ''}: ${inside} cue(s) inside, ${total} after leaving and returning`);
      expect(inside).toBe(0);
      expect(total).toBe(1);
      expect(w.phantoms.filter((ph) => ph.alive()).every((ph) => ph.awareness() !== 'unaware')).toBe(true);
    }
    // a resume OUTSIDE (5.3 m), then walking in: one cue
    const o = setupReal(trio(), at(0, 0, -4.9), flatLevel());
    o.run(0.9);
    deliverHit(o.ctx(), o.player, { ...makeHit(o.phantoms[1], o.player, { damage: 5, kind: 'hazard', knockback: 0 }), heavy: true });
    o.run(1.0);
    resumePlayer(o.player, at(0, 0, -5.3), o.ctx());
    o.run(1);
    const before = o.events('ambush').length - 1;
    (o.player as B).pos.z = -2;
    o.run(1);
    rows.push(`5.3 m: ${before} cue(s) before walking in, ${o.events('ambush').length - 1} after`);
    expect(before).toBe(0);
    expect(o.events('ambush').length - 1).toBe(1);
    console.log(`[ambush] resume inside: ${rows.join(' · ')}`);
  });
});
