// A2 (Sol review of Part A): the phantom's forced-displacement guard works on the COLLISION-RESOLVED position (never off
// a perch higher than 1.5 m, never into deep water / a kill volume); a downed phantom is still pushed; a leg sweep that
// lands knocks it down even in its committed leap; a phased attacker can assassinate it.
import { describe, expect, it } from 'vitest';
import type { HitInfo } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { box3, distXZ } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { deliverHit, makeHit } from '../shared/damage';
import { alertOn, at, flatLevel, setup, solid, spawn, zone, type World } from './testkit';
import type { PhantomActor } from './phantom';
import { H } from './appear';
import { PHANTOM } from '../shared/tuning';
import { applyGravity } from '../shared/kinematics';
import { FIXED_DT } from '../../core/contract';

const push = (w: World, ph: PhantomActor, kind: string, k: Vec3, damage = 1) => {
  const h = makeHit(w.player, ph, { kind: kind as HitInfo['kind'], damage, knockback: 0 });
  h.knockback = { ...k };
  return deliverHit(w.ctx(), ph, h);
};
const inWater = (w: World, ph: PhantomActor) => w.sim.physics.inZone(bodyBox({ pos: ph.pos, radius: 0.35, height: 1.7 }), 'deepWater') || w.sim.physics.inZone(bodyBox({ pos: ph.pos, radius: 0.35, height: 1.7 }), 'killVolume');

describe('the forced-displacement guard (collision-resolved)', () => {
  it('repro 1: knocked (0, 1.35, 9) m/s toward the edge of a 1.5 m platform with deep water beyond: never below the platform, 0 frames in the water', () => {
    const level = flatLevel([solid(box3(-4, 0, -4, 4, 1.5, 2))], [zone('deepWater', box3(-6, -3, 2, 6, 0.6, 12))]);
    const w = setup([spawn(101, at(0, 1.5, 1.5), 0)], at(0, 1.5, -3), level, 0);
    w.run(0.05);
    const ph = w.phantoms[0];
    push(w, ph, 'swipe', { x: 0, y: 1.35, z: 9 });
    let wet = 0;
    let minY = Infinity;
    w.run(2, undefined, () => {
      if (inWater(w, ph)) wet++;
      if (ph.view().grounded) minY = Math.min(minY, ph.pos.y);
    });
    expect(wet).toBe(0);
    expect(ph.pos.y).toBeGreaterThan(1.4);
    expect(minY).toBeGreaterThan(1.4);
  });

  it('repro 2: a diagonal hit beside a wall (the wall clips x, z carries on toward the water): never in the water', () => {
    const level = flatLevel([solid(box3(0.6, 0, -6, 1.2, 3, 6))], [zone('deepWater', box3(-6, -3, 1.2, 0.6, 0.6, 12))]);
    const w = setup([spawn(101, at(0.2, 0, 0.4), 0)], at(-3, 0, -3), level, 0);
    w.run(0.05);
    const ph = w.phantoms[0];
    push(w, ph, 'swipe', { x: 9, y: 0, z: 9 });
    let wet = 0;
    w.run(2, undefined, () => (wet += inWater(w, ph) ? 1 : 0));
    expect(wet).toBe(0);
  });

  it('a 1.5 m-wide wall walk 2 m up: knocked at 9 and 14 m/s from 8 directions it never leaves the top', () => {
    for (const speed of [9, 14]) {
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        const level = flatLevel([solid(box3(-0.75, 0, -12, 0.75, 2, 12))]);
        const w = setup([spawn(101, at(0, 2, 0), 0)], at(0, 2, -6), level, 0);
        w.run(0.05);
        const ph = w.phantoms[0];
        push(w, ph, 'swipe', { x: Math.sin(a) * speed, y: 0, z: Math.cos(a) * speed });
        w.run(1.5);
        expect(ph.pos.y, `${speed} m/s, ${k * 45}°`).toBeGreaterThan(1.9);
      }
    }
  });

  it('open ground: a 9 m/s push still carries it (unchanged); a 1 m step down is taken', () => {
    const w = setup([spawn(101, at(0, 0, 2), 0)], at(0, 0, -4), flatLevel(), 0);
    w.run(0.05);
    const ph = w.phantoms[0];
    const from = { ...ph.pos };
    push(w, ph, 'swipe', { x: 0, y: 0, z: 9 });
    let d = 0;
    w.run(0.6, undefined, () => (d = Math.max(d, distXZ(from, ph.pos)))); // the push (afterwards the alerted phantom runs back in)
    console.log(`[phantom] open-ground 9 m/s push: ${d.toFixed(2)} m`);
    expect(d).toBeGreaterThan(1.5);
    const step = setup([spawn(101, at(0, 1, 1.4), 0)], at(0, 1, -3), flatLevel([solid(box3(-4, 0, -4, 4, 1, 1.8))]), 0);
    step.run(0.05);
    const ph2 = step.phantoms[0];
    push(step, ph2, 'swipe', { x: 0, y: 0, z: 9 });
    let offStep = false;
    step.run(0.8, undefined, () => (offStep ||= ph2.pos.z > 1.8 + 0.3 && ph2.pos.y < 0.1 && ph2.view().grounded));
    expect(offStep).toBe(true); // knocked off the 1 m step onto the ground below
  });
});

describe('S1 / S2: a downed phantom is pushed; a leg sweep knocks down even a committed leap', () => {
  it('S1: a sprint slash on a DOWNED phantom pushes it (still down, the knockdown not extended)', () => {
    const w = setup([spawn(101, at(0, 0, 2), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    w.run(0.05);
    const ph = w.phantoms[0];
    push(w, ph, 'legSweep', { x: 0, y: 0, z: 0 });
    w.run(0.1);
    expect(ph.view().anim).toBe('knockdown');
    const from = { ...ph.pos };
    const t0 = ph.view().animProgress;
    push(w, ph, 'sprintSlash', { x: 0, y: 0, z: 9 });
    w.run(0.2);
    expect(distXZ(from, ph.pos)).toBeGreaterThan(0.5);
    expect(ph.view().anim).toBe('knockdown');
    expect(ph.view().animProgress).toBeGreaterThan(t0);
  });

  const toLeap = (w: World, ph: PhantomActor) => {
    alertOn(w, ph);
    for (let i = 0; i < 900 && ph.debug().seq !== 'leap'; i++) w.step();
    expect(ph.debug().seq).toBe('leap');
  };
  it('S2: a leg sweep on leap frame 0 knocks it down: sequence, token and reservation released; a plain light hit on the same frame only damages it', () => {
    const w = setup([spawn(101, at(0, 0, 8), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    w.run(0.05);
    const ph = w.phantoms[0];
    toLeap(w, ph);
    push(w, ph, 'legSweep', { x: 0, y: 0, z: 0 });
    expect(ph.debug().seq).toBe('none');
    expect(ph.debug().holdsStrike).toBe(false);
    expect(ph.debug().holdsMelee).toBe(false);
    w.step();
    expect(ph.view().anim).toBe('knockdown');
    const w2 = setup([spawn(101, at(0, 0, 8), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    w2.run(0.05);
    const ph2 = w2.phantoms[0];
    toLeap(w2, ph2);
    const hp = ph2.hp();
    push(w2, ph2, 'swipe', { x: 0, y: 0, z: 0 });
    expect(ph2.hp()).toBeLessThan(hp);
    expect(ph2.debug().seq).toBe('leap');
  });

  it('add-on: a PHASED attacker can assassinate an alert phantom from behind', () => {
    const w = setup([spawn(101, at(0, 0, 2), 0)], at(0, 0, 0.9), flatLevel(), 0);
    w.run(0.05);
    const ph = w.phantoms[0];
    alertOn(w, ph);
    expect(ph.canBeAssassinatedBy(w.player)).toBe(false);
    (w.player as unknown as { stealth: () => object }).stealth = () => ({ sneaking: false, hidden: true, untargetable: true, phased: true, noiseRadius: 0 });
    Object.assign(w.player.pos, { x: ph.pos.x - Math.sin(ph.yaw) * 0.9, y: 0, z: ph.pos.z - Math.cos(ph.yaw) * 0.9 });
    expect(ph.canBeAssassinatedBy(w.player)).toBe(true);
  });
});

describe('A3: rejected movement is a wall to steering; the retry keeps its vertical speed', () => {
  const deck = () => [solid(box3(-6, 0, -6, 6, 2, 2))]; // a 2 m deck ending at z = 2 (a drop the guard refuses)
  it('patrol (0, 0, 4) → (2, 2, 0) from a 2 m deck: it skips the unreachable waypoint, reaches the second, never leaves the deck', () => {
    const w = setup([spawn(101, at(0, 2, 0), 0, 'phantom', { patrol: [at(0, 0, 4), at(2, 2, 0)] })], at(0, 0, -45), flatLevel(deck()), Math.PI);
    w.run(0.05);
    const ph = w.phantoms[0];
    let reached = false;
    let minY = Infinity;
    w.run(12, undefined, () => {
      if (distXZ(ph.pos, at(2, 2, 0)) < 0.8) reached = true;
      minY = Math.min(minY, ph.pos.y);
    });
    expect(ph.awareness()).toBe('unaware');
    expect(reached).toBe(true);
    expect(minY).toBeGreaterThan(1.9);
  });
  it('alerted on a player standing below the 2 m edge: it never freezes — it takes its teleport sequence (or another way) and acts again', () => {
    const w = setup([spawn(101, at(0, 2, -2), 0)], at(0, 0, 5), flatLevel(deck()), Math.PI);
    w.run(0.05);
    const ph = w.phantoms[0];
    alertOn(w, ph);
    let still = 0;
    let longestStill = 0;
    let last = { ...ph.pos };
    w.run(12, undefined, () => {
      const idle = distXZ(last, ph.pos) < 1e-4 && ph.debug().seq === 'none' && ph.view().anim !== 'recover';
      still = idle ? still + 1 : 0;
      longestStill = Math.max(longestStill, still);
      last = { ...ph.pos };
    });
    const tells = w.events('enemyTelegraph', (p) => p.enemyId === ph.id);
    console.log(`[phantom] below-the-deck chase: ${tells.length} telegraphs in 12 s, longest frozen ${(longestStill / 60).toFixed(2)} s`);
    expect(tells.length).toBeGreaterThanOrEqual(2); // it acts, recovers, acts again
    // standing out its cooldown (facing him) is not a freeze; anything longer is
    expect(longestStill).toBeLessThan(Math.round((PHANTOM.cooldown * 1.3 + 1) / FIXED_DT));
  });
  it('should-fix: the vertical-only retry keeps the post-gravity vertical speed (airborne, a low beam over the water ahead)', () => {
    // airborne 8 m up (beyond the steering drop limit, so the intended-endpoint pre-check stands aside), rising at 1 m/s; ahead (z > 0.4): deep water
    // below and a beam just above its head — the rejected pass hits the beam (vy 0); the vertical-only retry must not
    const Y = 8;
    const level = flatLevel([solid(box3(-5, Y + H + 0.005, 0.4, 5, Y + 3, 9))], [zone('deepWater', box3(-6, -3, 0.4, 6, 0.6, 12))]);
    const w = setup([spawn(101, at(0, 0, 0.04), 0)], at(0, 0, -6), level, 0);
    const ph = w.phantoms[0];
    w.step();
    Object.assign(ph.pos, { x: 0, y: Y, z: 0.04 });
    ph.vel.y = 1.5; // rising (job 3.1 S1: an airborne push never LIFTS — vy = min(current, knockback.y) = 1)
    push(w, ph, 'swipe', { x: 0, y: 1, z: 9 });
    w.step();
    expect(ph.pos.z).toBeCloseTo(0.04, 6); // the step was refused (the water)
    expect(ph.vel.y).toBeCloseTo(applyGravity(1, FIXED_DT), 3); // and it kept rising
  });
});
