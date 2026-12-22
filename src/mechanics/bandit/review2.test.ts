// G3 — the re-review of G2 (0e7bd24): the footing guard checks the LANDING and never cancels gravity (B1); steering and
// the motor share one drop rule, and a refused move is fed back to steering (B2); an equal-time relay never overwrites
// direct sight (should).
import { describe, expect, it, vi } from 'vitest';
import type { Action } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, distXZ } from '../../core/math';
import { applyGravity } from '../shared/kinematics';
import { hazardFor } from './common';
import { at, flatLevel, setup, solid, spawn, zone } from './testkit';

// CI timing (shared, loaded runners): every test in this file gets an explicit 30 s budget — ≥ 6 × the slowest local wall
// time in the bandit suite (2.6 s) — instead of vitest's 5 s default; tests that set their own budget keep it
vi.setConfig({ testTimeout: 30_000 });

const DT = FIXED_DT;

describe('B1: the landing is checked before leaving safe support; gravity is never cancelled', () => {
  it("the reviewer's repro: a 1 m shelf ending at z 0.65 over deep water (to y 0.3), pushed (−5, 0, 8) along a wall — it ends standing on the shelf, dry, never frozen in the air", () => {
    const lvl = flatLevel(
      [solid(box3(-5, 0, -5, 0, 3, 5), 'stone', 'wall'), solid(box3(0, 0, -5, 5, 1, 0.65), 'stone', 'shelf')],
      [zone('deepWater', box3(-5, -3, 0.65, 5, 0.3, 5))],
    );
    const w = setup([spawn(301, at(0.351, 1, 0.56), Math.PI)], at(20, 0, -20), lvl, 0);
    w.run(0.05);
    const b = w.bandits()[0];
    b.pos.x = 0.351;
    b.pos.y = 1;
    b.pos.z = 0.56;
    b.debugPush({ x: -5, y: 0, z: 8 });
    let prevY = b.pos.y;
    let frozenAir = 0;
    for (let i = 0; i < Math.round(10 / DT); i++) {
      w.step();
      expect(hazardFor(w.sim.physics, b.pos, 0.35, 1.7)).toBe(false);
      const ground = w.sim.physics.groundHeight(b.pos.x, b.pos.z, b.pos.y + 0.1).y;
      if (b.pos.y - ground > 0.05 && Math.abs(b.pos.y - prevY) < 1e-9) frozenAir++;
      prevY = b.pos.y;
    }
    expect(frozenAir).toBe(0);
    expect(b.pos.y).toBeCloseTo(1, 1);
    expect(b.pos.z).toBeLessThan(0.65 + 0.35);
    expect(b.alive()).toBe(true);
  });

  it('an airborne bandit pushed toward a low beam over a hazard falls with gravity (vertical speed after one frame = gravity’s, not 0)', () => {
    const lvl = flatLevel([solid(box3(0.9, 2.0, -1, 3, 2.3, 1), 'wood', 'beam')], [zone('deepWater', box3(0.9, -3, -3, 6, 0.3, 3))]);
    const w = setup([spawn(301, at(0, 0, 0), 0)], at(20, 0, -20), lvl, 0);
    w.run(0.05);
    const b = w.bandits()[0];
    b.pos.y = 2.4;
    b.vel.y = 0;
    b.debugPush({ x: 9, y: 0, z: 0 });
    w.step();
    expect(b.vel.y).toBeCloseTo(applyGravity(0, DT), 6);
    w.run(2);
    expect(hazardFor(w.sim.physics, b.pos, 0.35, 1.7)).toBe(false);
    expect(b.pos.y).toBeLessThan(0.1); // it came down — on dry ground
  });
});

describe('B2: steering and the motor share one drop rule; refusals are fed back', () => {
  it('a patrol on a U-shaped deck (2 m gap, a bridge at z 3–6) reaches its far waypoint by the bridge and never leaves the deck', () => {
    const lvl = flatLevel([solid(box3(-5, 0, -3, -1, 2, 6), 'wood', 'deck'), solid(box3(1, 0, -3, 5, 2, 6), 'wood', 'deck'), solid(box3(-1, 0, 3, 1, 2, 6), 'wood', 'bridge')]);
    const w = setup([spawn(301, at(-3, 2, 0), Math.PI / 2, { patrol: [at(-3, 2, 0), at(3, 2, 0)] })], at(40, 0, 40), lvl, 0);
    w.run(0.05);
    const b = w.bandits()[0];
    let reached = Infinity;
    let minY = Infinity;
    w.run(25, undefined, () => {
      minY = Math.min(minY, b.pos.y);
      if (reached === Infinity && distXZ(b.pos, at(3, 2, 0)) < 0.6) reached = w.sim.time;
    });
    console.log(`[bandit] U-deck patrol: far waypoint reached at ${reached.toFixed(1)} s, lowest feet ${minY.toFixed(2)} m, worst stall ${b.maxStall.toFixed(2)} s`);
    expect(reached).toBeLessThan(20);
    expect(minY).toBeGreaterThan(1.9);
  }, 60000);

  // (the deck stands in deep water on every side: since bandits come down after him — comeDown.test.ts — a 2 m edge over dry
  // ground IS a way down)
  it('an alerted bandit whose target stands below a 2 m deck edge (no way down: deep water all round it) never freezes: it tries round, then HOLDS AND TAUNTS at range and tries again', () => {
    const moat = [box3(-8, -3, 0, 8, 0.3, 2), box3(-8, -3, -8, 8, 0.3, -6), box3(-8, -3, -6, -6, 0.3, 0), box3(6, -3, -6, 8, 0.3, 0)].map((b) => zone('deepWater', b));
    const lvl = flatLevel([solid(box3(-6, 0, -6, 6, 2, 0), 'wood', 'deck')], moat);
    const w = setup([spawn(301, at(0, 2, -3), 0)], at(0, 0, 3), lvl, Math.PI);
    w.run(0.05);
    const b = w.bandits()[0];
    b.notice(w.ctx(), w.player.pos, 'group');
    let minY = Infinity;
    let holds = 0;
    let wasHolding = false;
    w.run(30, () => scriptedInput([] as Action[]), () => {
      minY = Math.min(minY, b.pos.y);
      const h = b.debug().holding;
      if (h && !wasHolding) holds++;
      wasHolding = h;
    });
    console.log(`[bandit] deck edge above the target: ${holds} hold episodes in 30 s, worst stall ${b.maxStall.toFixed(2)} s`);
    expect(minY).toBeGreaterThan(1.9);
    expect(b.maxStall).toBeLessThanOrEqual(0.3);
    expect(holds).toBeGreaterThanOrEqual(2);
    expect(b.awareness()).toBe('alert');
  }, 60000);
});

describe('should: relay precedence', () => {
  it('an EQUAL-TIME relay never overwrites a direct sighting (time, then rank: sight > heard > hit > relay)', () => {
    const w = setup([spawn(301, at(0, 0, 8), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    w.run(1.5);
    const b = w.bandits()[0];
    expect(b.awareness()).toBe('alert');
    const tSeen = w.sim.time - DT; // its last perceive ran at the previous step's time
    expect(b.debug().lastKnown!.x).toBeCloseTo(0, 6);
    b.relay(w.ctx(), at(-3, 0, 0), tSeen);
    expect(b.debug().lastKnown!.x).toBeCloseTo(0, 6);
    b.relay(w.ctx(), at(-3, 0, 0), tSeen + 0.001); // a NEWER relay is taken
    expect(b.debug().lastKnown!.x).toBeCloseTo(-3, 6);
  });
});
