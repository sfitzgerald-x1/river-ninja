// THE PHANTOM AMBUSH (EnemySpawn.ambush, the contract's semantics; the journey's snowy bamboo forest): hidden and passive
// until its group springs — the road trigger (`at`, `radius`, |dy| ≤ 3 m) or a hit on an ambusher; ONE 'ambush' event
// (≥ 0.6 s tell); no strike before 0.8 s; a player within 2 m of a still-hidden one has FOUND it (passive, assassinable,
// kept while within 3 m). A phantom without the flag is unchanged.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn } from '../../core/contract';
import { makeHit } from '../shared/damage';
import { PHANTOM_AI } from './phantom';
import { at, flatLevel, setup, spawn } from './testkit';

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
    const w = setup(trio(), at(-6, 0, 1.5), flatLevel(), 0); // 2.5 m behind 501, outside the road trigger
    w.run(0.5);
    const found = w.phantoms.find((ph) => ph.id === 501)!;
    (w.player as B).pos.z = 2.4; // 1.6 m from it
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
});
