// A2 (Sol review of Part A): the phantom's forced-displacement guard works on the COLLISION-RESOLVED position (never off
// a perch higher than 1.5 m, never into deep water / a kill volume); a downed phantom is still pushed; a leg sweep that
// lands knocks it down even in its committed leap; a phased attacker can assassinate it.
import { describe, expect, it } from 'vitest';
import type { HitInfo } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { box3, distXZ } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { deliverHit, makeHit } from '../shared/damage';
import { animOf } from '../heavy/ambush';
import { alertOn, at, flatLevel, setup, solid, spawn, zone, type World } from './testkit';
import type { PhantomActor } from './phantom';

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
    expect(ph.view().anim).toBe(animOf('knockdown'));
    const from = { ...ph.pos };
    const t0 = ph.view().animProgress;
    push(w, ph, 'sprintSlash', { x: 0, y: 0, z: 9 });
    w.run(0.2);
    expect(distXZ(from, ph.pos)).toBeGreaterThan(0.5);
    expect(ph.view().anim).toBe(animOf('knockdown'));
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
    expect(ph.view().anim).toBe(animOf('knockdown'));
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
