// The King-pass follow-ups (lead, after the grunt's approval at ff73645): bossPhase at 66 % / 33 %, henchmen FLEE when
// the King falls, a henchman added mid-step is updated exactly once that tick, and the relay / hearing precedence.
import { describe, expect, it, vi } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { distXZ } from '../../core/math';
import { squadFor } from '../enemies';
import { deliverHit, makeHit } from '../shared/damage';
import { BANDIT_KING } from '../shared/tuning';
import { CAMP, campLevel, kingSpawn } from './arena';
import { BANDIT_AI } from './bandit';
import { at, flatLevel, setup, spawn } from './kingkit';

// CI timing (shared, loaded runners): every test in this file gets an explicit 30 s budget — ≥ 6 × the slowest local wall
// time in the bandit suite (2.6 s) — instead of vitest's 5 s default; tests that set their own budget keep it
vi.setConfig({ testTimeout: 30_000 });

const DT = FIXED_DT;
const K = BANDIT_KING;

describe('the Bandit King: bossPhase, fleeing henchmen, mid-step henchmen', () => {
  it('bossPhase { phase, boss } is emitted once at 66 % and once at 33 %', () => {
    const w = setup([kingSpawn()], at(0, 0, -10), campLevel(), 0);
    w.run(0.5);
    const k = w.king();
    k.debugSetHpFrac(0.6);
    w.run(0.1);
    k.debugSetHpFrac(0.3);
    w.run(0.1);
    k.debugSetHpFrac(0.25);
    w.run(0.1);
    const ph = w.events('bossPhase');
    expect(ph.map((e) => e.p.phase)).toEqual([2, 3]);
    expect(ph[0].p).toMatchObject({ enemyId: k.id, fortId: CAMP.fortId, boss: 'banditKing' });
  });

  it('when the King falls his living henchmen FLEE to the nearest way out and leave (no corpse); they never strike again', () => {
    const w = setup([kingSpawn()], at(0, 0, -10), campLevel(), 0);
    w.run(1.5);
    const k = w.king();
    const living = w.bandits().filter((b) => b.alive());
    expect(living.length).toBe(K.henchmen.start);
    deliverHit(w.ctx(), k, makeHit(w.player, k, { kind: 'swipe', damage: 99999, knockback: 1 }));
    w.step();
    const t0 = w.sim.time;
    expect(living.every((b) => b.isFleeing())).toBe(true);
    w.run(BANDIT_AI.fleeMax + 0.5);
    expect(living.every((b) => !b.alive() && b.isGone())).toBe(true);
    expect(w.events('hit', (p) => living.some((b) => b.id === p.attackerId)).filter((e) => e.time > t0)).toHaveLength(0);
    // they ran toward an exit (the camp edge), not at the player
    for (const b of living) expect(Math.max(Math.abs(b.pos.x), Math.abs(b.pos.z))).toBeGreaterThan(CAMP.inner - 4);
  }, 60000);

  it("a henchman spawned during the King's update (a wave) joins after the actor loop: NOT updated in its spawn step, once per step after — and for that one step it already stands at its vault start (invulnerable, off the ground, clear of geometry)", () => {
    const w = setup([kingSpawn()], at(0, 0, -10), campLevel(), 0);
    w.run(0.5);
    const k = w.king();
    const before = new Set(w.bandits().map((b) => b.id));
    k.debugSetHpFrac(0.6);
    w.step(); // the wave spawns inside this step (from the King's update); the per-tick body check ran after it
    const fresh = w.bandits().filter((b) => !before.has(b.id));
    expect(fresh.length).toBeGreaterThan(0);
    for (const b of fresh) {
      expect(w.sim.actors.includes(b)).toBe(true); // visible to this step's projectiles and the next step's bodies
      expect(b.updateCount).toBe(0);
      const v = b.view();
      expect(v.anim).toBe('vault');
      expect(v.invulnerable).toBe(true);
      expect(b.pos.y).toBeGreaterThan(2); // its vault start (landing + 2.6 m), never the origin
      expect(Math.hypot(b.pos.x, b.pos.z)).toBeGreaterThan(5);
      expect(deliverHit(w.ctx(), b, makeHit(w.player, b, { kind: 'shuriken', damage: 5, knockback: 1 })).applied).toBe(false);
    }
    w.step();
    for (const b of fresh) expect(b.updateCount).toBe(1);
    w.step();
    for (const b of fresh) expect(b.updateCount).toBe(2);
    void DT;
  });
});

describe('grunt: relay / hearing precedence (review items)', () => {
  it("an UNAWARE recipient takes the squad's equal-time direct sighting over an equal-time relay", () => {
    const w = setup([spawn(301, at(0, 0, 20), 0)], at(30, 0, 30), flatLevel(), 0);
    w.run(0.05);
    const b = w.bandits()[0];
    const t = w.sim.time;
    squadFor(w.sim.physics, 1).share(at(4, 0, 4), t, 3); // a mate SAW the player at (4, 0, 4) at t
    b.relay(w.ctx(), at(-3, 0, 0), t); // a relay of an older-ranked observation with the same time
    expect(distXZ(b.debug().lastKnown!, at(4, 0, 4))).toBeLessThan(1e-6);
  });
});
