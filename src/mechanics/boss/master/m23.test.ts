// Master M2.3: the last correctness items of the M2.1 review (real bolts through his gate at the actual contact; the
// fire flood's final edge; a rejected grounded step-up restores the whole pose; the whiff counter is armed before the
// generic opening) and cut 1's roll window after M2.2.
import { describe, expect, it } from 'vitest';
import type { CharacterView, HitInfo } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { box3 } from '../../../core/math';
import { bodyBox } from '../../../core/physics';
import { emptyInput, scriptedInput } from '../../../core/input';
import { SHOGUN_MASTER as M } from '../../shared/tuning';
import { fireLeavesPath } from '../../shared/firepath';
import { MASTER_AI } from './master';
import { at, engage, pastEngageBeat, MASTER_ID, masterSpawn, setup, setupReal, solid, templeHall, zone } from './testkit';
import { setup as heavySetup, alertOn, flatLevel, spawn as heavySpawn } from '../../heavy/testkit';

const steps = (s: number) => Math.round(s / FIXED_DT);
type Priv = { debugSetPhase(c: unknown, p: number): void; debugStartAttack(k: string, c: unknown): boolean; state: string };

describe('M2.3: real bolts through his gate', () => {
  for (const mode of ['refused-then-applied', 'all refused (Berserk stand-in)'] as const) {
    it(`B-1: ${mode} — no two DELIVERIES of his reach the player within ${MASTER_AI.minHitSpacing} s`, () => {
      const w = setupReal(at(0, 0, -7), masterSpawn(at(0, 0, 6)), templeHall());
      w.run(0.05);
      engage(w);
      const m = w.master as unknown as Priv;
      m.debugSetPhase(w.ctx(), 2);
      for (let i = 0; i < steps(3) && m.state !== 'idle'; i++) w.step();
      const deliveries: number[] = [];
      const real = w.player.receiveHit.bind(w.player);
      let first = true;
      (w.player as unknown as { receiveHit: (h: HitInfo, c: unknown) => unknown }).receiveHit = (h: HitInfo, c: unknown) => {
        if (h.attackerId === MASTER_ID && h.damage > 0) deliveries.push(w.sim.time);
        // the first delivery is refused by mercy (or every one, under the Berserk stand-in): refusal must not reopen
        // the gate for the next bolt
        if (mode !== 'refused-then-applied' || first) {
          first = false;
          return { applied: false, damage: 0, killed: false };
        }
        return real(h, c as never);
      };
      expect(m.debugStartAttack('fire', w.ctx())).toBe(true);
      w.run(4);
      let close = 0;
      for (let i = 1; i < deliveries.length; i++) if (deliveries[i] - deliveries[i - 1] < MASTER_AI.minHitSpacing - 1e-6) close++;
      console.log(`[m23] ${mode}: deliveries at ${deliveries.map((t) => t.toFixed(3)).join(', ')}`);
      expect(deliveries.length).toBeGreaterThan(0);
      expect(close).toBe(0);
    });
  }
});

describe('M2.3: the fire flood', () => {
  it('B-2: player and Shogun either side of a thin wall (adjacent cells): the goal needs a VALIDATED final edge — a doorway patch is refused', () => {
    const level = templeHall();
    level.forts = [];
    level.solids = [solid(box3(-5, 0, -8, 5, 3, -7.8)), solid(box3(-5, 0, 7.8, 5, 3, 8)), solid(box3(-5.2, 0, -8, -5, 3, 8)), solid(box3(5, 0, -8, 5.2, 3, 8)), solid(box3(-5, 0, -0.1, 1.6, 3, 0.1)), solid(box3(3.4, 0, -0.1, 5, 3, 0.1))];
    const w = setup(at(-0.25, 0, -0.49), masterSpawn(at(-0.25, 0, 0.49)), level);
    w.run(0.05);
    const rect = { x0: -5, z0: -8, x1: 5, z1: 8 };
    expect(fireLeavesPath(w.ctx(), w.player.pos, w.master.pos, { rect })).toBe(true); // round through the doorway
    expect(fireLeavesPath(w.ctx(), w.player.pos, w.master.pos, { rect, candidate: { pos: at(2.5, 0, 0), radius: M.fire.patchRadius } })).toBe(false);
  });
});

describe('M2.3: a rejected grounded step-up', () => {
  // a 0.30 m step; over it a kill volume whose lower edge is 0.055 m above his standing head
  const fixture = (head: number) => {
    const level = templeHall();
    level.forts = [];
    level.solids.push(solid(box3(-3, 0, 1, 3, 0.3, 3)));
    level.zones.push(zone('killVolume', box3(-3, head + 0.055, 1, 3, 6, 3)));
    return level;
  };
  it('B-3: the Shogun approaching for a chain never overlaps the volume (the whole pose goes back: y, vertical velocity, grounded)', () => {
    const w = setup(at(0, 0, -0.5), masterSpawn(at(0, 0, 5)), fixture(2.0));
    w.run(0.05);
    engage(w);
    let overlap = 0;
    for (let i = 0; i < steps(6); i++) {
      w.step();
      if (w.sim.physics.inZone(bodyBox({ pos: w.master.pos, radius: 0.45, height: 2.0 }), 'killVolume')) overlap++;
    }
    expect(w.master.alive()).toBe(true);
    expect(overlap).toBe(0);
  });
  it('B-3: the heavy samurai (same helper) never overlaps it either', () => {
    const level = flatLevel([solid(box3(-3, 0, 1, 3, 0.3, 3))]);
    level.zones.push(zone('killVolume', box3(-3, 2.05 + 0.055, 1, 3, 6, 3))); // 0.055 m above the heavy's 2.05 m head
    const w = heavySetup([heavySpawn(301, at(0, 0, 5), Math.PI)], at(0, 0, -0.5), level, 0);
    w.run(0.05);
    alertOn(w, w.heavies[0] as never);
    let overlap = 0;
    for (let i = 0; i < steps(6); i++) {
      w.step();
      if (w.sim.physics.inZone(w.heavies[0].bounds(), 'killVolume')) overlap++;
    }
    expect(w.heavies[0].alive()).toBe(true);
    expect(overlap).toBe(0);
  });
});

describe('M2.3: the whiff counter is armed first', () => {
  it("SHOULD: a player 2.95 m in front starts a heavy attack ('heavyAttack' stand-in) and misses → the counter, not a chain", () => {
    // (SHOGUN-PRESENCE: re-based by his reach delta — the counter's trigger distance is a stand-off)
    const w = setup(at(0, 0, 6 - (2.95 + MASTER_AI.chainRange - 3.0)), masterSpawn(at(0, 0, 6)), templeHall());
    w.run(0.05);
    engage(w);
    pastEngageBeat(w); // (SHOGUN-PRESENCE B: after the engage beat)
    w.run(0.6);
    const m = w.master as unknown as Priv;
    for (let i = 0; i < steps(3) && m.state !== 'idle'; i++) w.step();
    const view = w.player.view.bind(w.player);
    let anim: CharacterView['anim'] = 'heavyAttack' as CharacterView['anim'];
    (w.player as unknown as { view: () => CharacterView }).view = () => ({ ...view(), anim }) as CharacterView;
    const states = new Set<string>();
    for (let i = 0; i < steps(0.4); i++) {
      w.step();
      states.add(m.state);
    }
    anim = 'idle';
    for (let i = 0; i < steps(0.3); i++) {
      w.step();
      states.add(m.state);
    }
    expect(states.has('chainWindup')).toBe(false);
    expect([...states].some((s) => s.startsWith('counter'))).toBe(true);
  });
});

describe('M2.3: cut 1 after M2.2', () => {
  it('the real player: a roll avoids CUT 1 over a contiguous window (pressed from the chain tell); standing still it lands; its swipe is where the tell said', () => {
    const contiguous = (xs: number[]) => {
      let best = 0;
      let run = 0;
      for (let k = 0; k <= 60; k++) {
        run = xs.includes(k) ? run + 1 : 0;
        best = Math.max(best, run);
      }
      return best;
    };
    const ok: number[] = [];
    for (let k = 0; k <= 40; k++) {
      const w = setupReal(at(0, 0, 3.6));
      w.run(0.05);
      engage(w);
      (w.master as unknown as Priv).debugStartAttack('chain', w.ctx());
      const cutAt = steps(M.chain.telegraph);
      let i = 0;
      w.run(M.chain.telegraph + 0.3, () => (i++ === cutAt - k ? scriptedInput(['back'], ['dodge']) : emptyInput()));
      const t1 = w.events('swipe', (p) => p.ownerId === MASTER_ID && p.comboIndex === 0)[0]?.time;
      const hit1 = t1 !== undefined && w.events('hit', (p) => p.attackerId === MASTER_ID && p.targetId === w.player.id).some((e) => Math.abs(e.time - t1) < 1e-6);
      if (!hit1) ok.push(k);
    }
    const best = contiguous(ok);
    console.log(`[m23] chain cut 1: roll window ${best} contiguous frames (offsets ${ok.join(',')})`);
    expect(best).toBeGreaterThanOrEqual(28); // unchanged from M2.1
    const c = setupReal(at(0, 0, 3.6));
    c.run(0.05);
    engage(c);
    (c.master as unknown as Priv).debugStartAttack('chain', c.ctx());
    const tTell = c.sim.time;
    c.run(M.chain.telegraph + 0.2);
    const sw = c.events('swipe', (p) => p.ownerId === MASTER_ID && p.comboIndex === 0)[0];
    expect(sw).toBeDefined();
    expect(Math.round((sw.time - tTell) / FIXED_DT)).toBe(steps(M.chain.telegraph) - 1); // tell offset 29 frames, as in M2.1
    expect(c.events('hit', (p) => p.attackerId === MASTER_ID && p.targetId === c.player.id).some((e) => Math.abs(e.time - sw.time) < 1e-6)).toBe(true);
  });
});
