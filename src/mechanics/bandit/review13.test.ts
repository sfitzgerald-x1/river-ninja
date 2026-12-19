// K8b.1 — the review of K8b: the CHARGE connects by BODY CONTACT (his footprint swept along the step's travel, + 0.1 m);
// the flurry's STEP-IN never enters a living body and is the only travel of the tell (no approach velocity carried in);
// a player hugging him is still hit (no dead zone inside blade reach). On the shared BANDIT_KING numbers.
import { describe, expect, it, vi } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { box3, distXZ } from '../../core/math';
import { BANDIT_KING } from '../shared/tuning';
import { KING_AI } from './king';
import { at, flatLevel, setup, setupReal, spawn } from './kingkit';

// CI timing (shared, loaded runners): every test in this file gets an explicit 30 s budget — ≥ 6 × the slowest local wall
// time in the bandit suite (2.6 s) — instead of vitest's 5 s default; tests that set their own budget keep it
vi.setConfig({ testTimeout: 30_000 });

const DT = FIXED_DT;
const K = BANDIT_KING;
const KING_R = K.radius;

/** A charge from `d` m at a standing player; returns the centre-to-centre distance at each of his hits. */
function chargeContact(d: number, opts: { offset?: number; wall?: boolean } = {}) {
  const lvl = opts.wall ? flatLevel([{ id: 97_001, box: box3(-6, 0, -0.95, 6, 3.2, -0.36), material: 'wood', tag: 'palisade' }]) : flatLevel();
  const w = setup([{ id: 900, kind: 'shogun', boss: 'banditKing', pos: at(0, 0, d), yaw: Math.PI, groupId: 9 }], at(0, 0, 0), lvl, 0, { henchmen: false });
  w.run(0.05);
  const k = w.king();
  const contacts: number[] = [];
  w.sim.events.on('hit', (e) => {
    if (e.attackerId === k.id && e.targetId === w.player.id) contacts.push(distXZ(k.pos, w.player.pos));
  });
  expect(k.debugStartAttack('charge', w.ctx())).toBe(true);
  let locked = false;
  for (let i = 0; i < Math.round(2.5 / DT); i++) {
    w.step();
    if (!locked && k.currentState() === 'charge') {
      locked = true;
      if (opts.offset) w.player.pos.x += opts.offset;
    }
  }
  return { contacts, stunned: w.events('wallContact', (e) => e.id === k.id).length > 0 };
}

describe('K8b.1: the charge connects by BODY CONTACT', () => {
  it('straight from 8 m at a standing player: hit at ≤ 1.3 m centre to centre (his radius + the player\'s + 0.1)', () => {
    const r = chargeContact(8);
    console.log(`[k8b.1] charge contact, straight: ${r.contacts.map((c) => c.toFixed(3)).join(', ')} m`);
    expect(r.contacts.length).toBe(1);
    expect(r.contacts[0]).toBeLessThanOrEqual(1.3);
  });
  it('0.8 m lateral offset after the lock: a hit (if any) at ≤ 1.3 m', () => {
    const r = chargeContact(8, { offset: 0.8 });
    console.log(`[k8b.1] charge contact, 0.8 m offset: ${r.contacts.map((c) => c.toFixed(3)).join(', ') || 'no hit'}`);
    for (const c of r.contacts) expect(c).toBeLessThanOrEqual(1.3);
  });
  it('a player hugging a wall: a hit (if any) only at body contact; the wall still stuns him', () => {
    const r = chargeContact(8, { wall: true });
    console.log(`[k8b.1] charge contact, wall-hugging: ${r.contacts.map((c) => c.toFixed(3)).join(', ') || 'no hit'}, wall stun ${r.stunned}`);
    for (const c of r.contacts) expect(c).toBeLessThanOrEqual(1.3);
  });
  it(`the lane he draws is his body + margin: half-width ${KING_R} + ${K.charge.contactMargin} m`, () => {
    const w = setup([{ id: 900, kind: 'shogun', boss: 'banditKing', pos: at(0, 0, 8), yaw: Math.PI, groupId: 9 }], at(0, 0, 0), flatLevel(), 0, { henchmen: false });
    w.run(0.05);
    w.king().debugStartAttack('charge', w.ctx());
    w.step();
    expect(w.king().debugInfo().lane?.halfWidth).toBeCloseTo(KING_R + K.charge.contactMargin, 6);
  });
});

describe('K8b.1: the step-in respects living bodies and is the tell\'s only travel', () => {
  it('King, guard and player on one line (z 3.25 / 1.70 / 0): the step-in never enters the guard (0 overlap frames); the swing still comes', () => {
    const w = setup([{ id: 900, kind: 'shogun', boss: 'banditKing', pos: at(0, 0, 3.25), yaw: Math.PI, groupId: 9 }, spawn(910, at(0, 0, 1.7), Math.PI, { groupId: 9 })], at(0, 0, 0), flatLevel(), 0, { henchmen: false });
    w.run(0.05);
    const k = w.king();
    const g = w.bandits().find((b) => b.id === 910)!;
    expect(k.debugStartAttack('flurry', w.ctx())).toBe(true);
    let overlap = 0;
    let swiped = false;
    for (let i = 0; i < Math.round((K.flurry.telegraph + 0.3) / DT); i++) {
      Object.assign(w.player.pos, at(0, 0, 0));
      w.step();
      if (distXZ(k.pos, g.pos) < KING_R + 0.35 - 1e-3) overlap++;
      if (w.events('swipe', (e) => e.ownerId === k.id).length) swiped = true;
    }
    console.log(`[k8b.1] guard between: ${overlap} overlap frames, closest ${distXZ(k.pos, g.pos).toFixed(3)} m, swing ${swiped}`);
    expect(overlap).toBe(0);
    expect(swiped).toBe(true);
  });
  it('a natural approach: walking in at 4 m, the flurry begins — from the tell to the first swipe he travels ≤ the 1.2 m step-in budget (no approach velocity carried in)', () => {
    // (from 5.5 m since his run: from 7 m he now picks his chop before he is in)
    const w = setupReal([{ id: 900, kind: 'shogun', boss: 'banditKing', pos: at(0, 0, 5.5), yaw: Math.PI, groupId: 9 }], at(0, 0, 0), flatLevel(), 0, { henchmen: false });
    const k = w.king();
    const god = () => ((w.player as unknown as { health: { invuln: number } }).health.invuln = 1);
    // engaged and walking in: start the flurry the moment he is 4 m out at walking speed
    let started = false;
    for (let i = 0; i < Math.round(6 / DT) && !started; i++) {
      w.step();
      god();
      const speed = Math.hypot((k as unknown as { vel: { x: number; z: number } }).vel.x, (k as unknown as { vel: { x: number; z: number } }).vel.z);
      // (since the King's run, 2026-12-19: he comes in at 9 m/s and would pick his own attack inside 4 m — the flurry is
      // started as he crosses 4.5 m, at his run: still no approach velocity may be carried into the tell)
      if (k.currentState() === 'approach' && distXZ(k.pos, w.player.pos) <= 4.5 && speed > 2) started = k.debugStartAttack('flurry', w.ctx());
    }
    expect(started).toBe(true);
    const from = { x: k.pos.x, z: k.pos.z };
    const d0 = distXZ(k.pos, w.player.pos);
    let travel = -1;
    for (let i = 0; i < Math.round(1 / DT) && travel < 0; i++) {
      w.step();
      god();
      if (w.events('swipe', (e) => e.ownerId === k.id).length) travel = Math.hypot(k.pos.x - from.x, k.pos.z - from.z);
    }
    console.log(`[k8b.1] natural approach: the flurry began at ${d0.toFixed(2)} m; tell → first swipe travel ${travel.toFixed(3)} m`);
    expect(travel).toBeGreaterThan(0.3); // he did step in
    expect(travel).toBeLessThanOrEqual(KING_AI.flurryStepIn + 0.02);
  });
  it('a player HUGGING him (1.15–1.50 m, centre to centre) is hit by the flurry — no dead zone inside blade reach', () => {
    const misses: number[] = [];
    for (let d = 1.15; d <= 1.5 + 1e-9; d += 0.05) {
      const w = setup([{ id: 900, kind: 'shogun', boss: 'banditKing', pos: at(0, 0, d), yaw: Math.PI, groupId: 9 }], at(0, 0, 0), flatLevel(), 0, { henchmen: false });
      w.run(0.02);
      const k = w.king();
      k.debugStartAttack('flurry', w.ctx());
      w.run(K.flurry.telegraph + 0.2);
      if (!w.events('hit', (e) => e.attackerId === k.id && e.targetId === w.player.id).length) misses.push(+d.toFixed(2));
    }
    console.log(`[k8b.1] hugging sweep 1.15–1.50 m: misses at ${misses.join(', ') || 'none'}`);
    expect(misses).toEqual([]);
  });
});

describe('bounds(): a memoised frozen snapshot (no allocation per call)', () => {
  it('the King and a bandit return the SAME frozen box while they stand still, a NEW one after they move or change pose', () => {
    const w = setup([{ id: 900, kind: 'shogun', boss: 'banditKing', pos: at(0, 0, 8), yaw: Math.PI, groupId: 9 }, spawn(910, at(3, 0, 3), 0, { groupId: 9, rest: 'sit' })], at(0, 0, -20), flatLevel(), 0, { henchmen: false });
    w.run(0.1);
    for (const a of [w.king(), w.bandits().find((b) => b.id === 910)!]) {
      const b1 = a.bounds();
      expect(a.bounds()).toBe(b1);
      expect(Object.isFrozen(b1) && Object.isFrozen(b1.min) && Object.isFrozen(b1.max)).toBe(true);
      const old = { min: { ...b1.min }, max: { ...b1.max } };
      a.pos.x += 0.5;
      const b2 = a.bounds();
      expect(b2).not.toBe(b1);
      expect(b2.min.x).toBeCloseTo(b1.min.x + 0.5, 9);
      expect(b1).toEqual(old); // the old snapshot is never mutated
      a.pos.x -= 0.5;
    }
  });
});
