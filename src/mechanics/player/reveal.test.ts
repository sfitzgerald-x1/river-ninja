// REVEAL (abilities review; the lead's ruling): on the step a PHASE reveal makes the player solid to bodies again — the
// still Phase ending (an attack, its time running out, a hit / hazard interrupt) or the Phase step's blink ending — his
// overlap with every living body is resolved in THAT step, before his view is published and before any later actor tests
// a hit on him: outward from the body's centre, else sideways, else the nearest pose on his own side — never through the
// body. Dodge / air-dash i-frame endings keep the ordinary separation exactly (a roll through a body is untouched). A hit
// that ends his Phase — usually during ANOTHER actor's update — is resolved inside receiveHit, on the hit's own tick.
import { describe, expect, it } from 'vitest';
import { BODY_SIZE, type Actor, type Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { createCombatKit } from '../combat';
import { passesThroughBodies } from '../shared/separation';
import { TrainingDummy } from '../shared/testing/stubs';
import { flatLevel } from './kickkit';
import { inp, rig, type Rig } from './testkit';

const R = BODY_SIZE.player.radius;
const radiusOf = (a: Actor) => {
  const b = a.bounds();
  return Math.min(b.max.x - b.min.x, b.max.z - b.min.z) / 2;
};
const gap = (r: Rig, a: Actor) => Math.hypot(a.pos.x - r.p.pos.x, a.pos.z - r.p.pos.z);
const need = (a: Actor) => R + radiusOf(a);

function setup(solids: Solid[] = [], at = { x: 0, y: 0, z: 0 }) {
  const { combat } = createCombatKit();
  const r = rig(at, { yaw: 0, combat, level: flatLevel(solids) });
  (r.p as unknown as { grantAbility(id: string): void }).grantAbility('phase');
  return r;
}
const dummy = (r: Rig, id: number, x: number, z: number, y = 0.001) => {
  const d = new TrainingDummy({ id, pos: { x, y, z }, awareness: 'unaware' }) as unknown as Actor;
  r.sim.add(d);
  return d;
};
/** The still Phase (ability 3 with the stick centred) — invisible, passing through bodies. */
function goStill(r: Rig) {
  r.step({ yaw: 0, down: ['ability3'], pressed: ['ability3'] });
  for (let k = 0; k < 4 && !passesThroughBodies(r.p); k++) r.step({ yaw: 0 });
  expect(passesThroughBodies(r.p)).toBe(true);
}
/** Place him (phased) at `p`, settled. */
function stand(r: Rig, x: number, z: number) {
  Object.assign(r.p.pos, { x, z });
  for (let k = 0; k < 3; k++) r.step({ yaw: 0 });
  expect(passesThroughBodies(r.p)).toBe(true);
}
/** Step until he turns solid (≤ n steps, with the given input on the first): the tick it happened. */
function revealTick(r: Rig, first: Parameters<Rig['step']>[0], n = 30) {
  for (let i = 0; i < n; i++) {
    const was = passesThroughBodies(r.p);
    r.step(i === 0 ? first : { yaw: 0 });
    if (was && !passesThroughBodies(r.p)) return i;
  }
  return -1;
}
const reveals = (r: Rig) => (r.p as unknown as { revealPushes: number }).revealPushes;
const lastPush = (r: Rig) => (r.p as unknown as { revealLast: number }).revealLast;

describe('REVEAL: turning solid inside a body resolves the overlap on that same step', () => {
  it('an attack ends the still Phase inside a body: clear of it ON the reveal tick, pushed straight out, not hurt, not stopped', () => {
    const r = setup();
    const d = dummy(r, 50, 0, 1.0);
    goStill(r);
    stand(r, 0.1, 0.8); // (0.22 m from its centre: deep inside)
    expect(gap(r, d)).toBeLessThan(need(d));
    expect(revealTick(r, { yaw: 0, pressed: ['attack'] })).toBe(0);
    expect(gap(r, d)).toBeGreaterThanOrEqual(need(d) - 1e-6);
    expect(gap(r, d)).toBeLessThanOrEqual(need(d) + 0.25); // (pushed out, not thrown: overlap + skin, then the step's own motion)
    expect(r.p.pos.z).toBeLessThan(1.0); // (out along the line from its centre: his own side)
    expect(r.p.body.mode).not.toBe('hurt');
    expect(r.sim.physics.isFree(r.p.bounds())).toBe(true);
    // (an attack ends the Phase inside combat's update, BEFORE the motor's move: the move's own body separation may
    //  already clear a small body; the reveal resolves whatever is left — either way he is clear on this tick)
  });

  it('the invisibility running out inside a body: clear on that tick', () => {
    const r = setup();
    const d = dummy(r, 51, 0, 1.0);
    goStill(r);
    stand(r, -0.15, 0.9);
    let t = -1;
    for (let i = 0; i < 1000 && t < 0; i++) {
      const was = passesThroughBodies(r.p);
      r.step({ yaw: 0 });
      if (was && !passesThroughBodies(r.p)) t = i;
    }
    expect(t).toBeGreaterThan(0);
    expect(gap(r, d)).toBeGreaterThanOrEqual(need(d) - 1e-6);
  });

  it('dodge i-frames ending inside a body: NOT a reveal — no push, the ordinary separation only', () => {
    const r = setup();
    const d = dummy(r, 52, 0, 3);
    for (let k = 0; k < 5; k++) r.step({ yaw: 0 });
    r.step({ yaw: 0, down: ['forward', 'dodge'], pressed: ['dodge'] });
    for (let i = 0; i < 60; i++) {
      if (r.p.body.dodgeInvulnerable) Object.assign(d.pos, { x: r.p.pos.x + 0.1, z: r.p.pos.z + 0.15 }); // (a body steps onto him)
      r.step({ yaw: 0, down: ['forward'] });
    }
    expect(reveals(r)).toBe(0);
  });

  it('the Phase step\u2019s blink ending inside a body (it moved onto his end pose): clear on that tick', () => {
    const r = setup();
    const d = dummy(r, 53, 6, 20);
    for (let k = 0; k < 5; k++) r.step({ yaw: 0 });
    r.step({ yaw: 0, down: ['forward', 'ability3'], pressed: ['ability3'] });
    let t = -1;
    for (let i = 0; i < 30 && t < 0; i++) {
      if (passesThroughBodies(r.p)) Object.assign(d.pos, { x: r.p.pos.x + 0.2, z: r.p.pos.z + 0.1 });
      const was = passesThroughBodies(r.p);
      r.step({ yaw: 0 });
      if (was && !passesThroughBodies(r.p)) t = i;
    }
    expect(t).toBeGreaterThanOrEqual(0);
    expect(gap(r, d)).toBeGreaterThanOrEqual(need(d) - 1e-6);
  });

  it('a body against a wall, him between its centre and the wall: he comes out SIDEWAYS — never into the wall, never through the body', () => {
    const wall = { id: 9, box: box3(-4, 0, 1.5, 4, 4, 2), material: 'stone' } as Solid;
    const r = setup([wall]);
    const d = dummy(r, 54, 0, 1.0);
    goStill(r);
    stand(r, 0.05, 1.12); // (past its centre, toward the wall)
    const before = { ...r.p.pos };
    revealTick(r, { yaw: 0, pressed: ['attack'] });
    expect(gap(r, d)).toBeGreaterThanOrEqual(need(d) - 1e-6);
    // never through its centre: still on his own side of the body (the half-plane toward the wall)
    // (measured from his pose before the step: the attack itself moves him a little first, so a sideways push may sit a
    //  few millimetres behind that line — never anywhere near the far side)
    expect((r.p.pos.x - d.pos.x) * (before.x - d.pos.x) + (r.p.pos.z - d.pos.z) * (before.z - d.pos.z)).toBeGreaterThanOrEqual(-0.02);
    expect(r.p.pos.z).toBeLessThan(1.5);
    expect(r.sim.physics.isFree(r.p.bounds())).toBe(true);
    expect(lastPush(r)).toBeLessThanOrEqual(need(d) + 0.02 + 1e-6);
  });

  it('two bodies at once: clear of both on the reveal tick', () => {
    const r = setup();
    const a = dummy(r, 55, -0.45, 1.0);
    const b = dummy(r, 56, 0.45, 1.0);
    goStill(r);
    stand(r, 0, 1.0);
    revealTick(r, { yaw: 0, pressed: ['attack'] });
    expect(gap(r, a)).toBeGreaterThanOrEqual(need(a) - 1e-6);
    expect(gap(r, b)).toBeGreaterThanOrEqual(need(b) - 1e-6);
  });

  it('a body at a ledge, him between it and the drop: never pushed off the drop (deeper than a step)', () => {
    const deck = { id: 8, box: box3(-6, 0, -6, 6, 3, 1.4), material: 'stone' } as Solid; // (a deck 3 m up: the drop beyond z 1.4)
    const r = setup([deck], { x: 0, y: 3, z: 0 });
    const d = dummy(r, 57, 0, 0.75, 3.001);
    goStill(r);
    stand(r, 0, 1.0); // (between it and the edge)
    revealTick(r, { yaw: 0, pressed: ['attack'] });
    expect(gap(r, d)).toBeGreaterThanOrEqual(need(d) - 1e-6);
    for (let k = 0; k < 20; k++) r.step({ yaw: 0 });
    expect(r.p.pos.y).toBeGreaterThan(2.95); // (still on the deck — never pushed off the drop)
  });

  it('a reveal beside a boss ward: he stays on his side of its face', () => {
    const ward = { id: 7, box: box3(-6, 0, 1.6, 6, 6, 2.0), material: 'stone', tag: 'ward' } as Solid;
    const r = setup([ward]);
    const d = dummy(r, 58, 0, 1.0);
    goStill(r);
    stand(r, 0, 1.2); // (between its centre and the ward)
    revealTick(r, { yaw: 0, pressed: ['attack'] });
    expect(gap(r, d)).toBeGreaterThanOrEqual(need(d) - 1e-6);
    expect(r.p.pos.z).toBeLessThan(1.6); // (inside, never across the face)
  });

  it('a hit that ends his Phase during another actor\u2019s update: resolved on the HIT\u2019S OWN TICK, once, and no later hit that tick can land', () => {
    const r = setup();
    const d = dummy(r, 60, 0, 1.0);
    goStill(r);
    stand(r, 0.1, 0.8);
    const ctx = r.sim.context(inp({}), 1 / 60);
    const hit = { attackerId: 60, kind: 'enemySlash', damage: 1, knockback: { x: 0, y: 0, z: 0 }, pos: { ...d.pos }, heavy: false } as Parameters<typeof r.p.receiveHit>[0];
    // (another actor's hit lands after his update this tick)
    const res = r.p.receiveHit(hit, ctx);
    expect(res.applied).toBe(true);
    expect(passesThroughBodies(r.p)).toBe(false);
    expect(gap(r, d)).toBeGreaterThanOrEqual(need(d) - 1e-6); // (apart already on the hit's tick)
    expect(lastPush(r)).toBeLessThanOrEqual(need(d) + 0.02 + 1e-6);
    expect(reveals(r)).toBe(1);
    // the rest of that attacker's hit volumes (or anyone's) this tick, wherever he now stands: refused (hurtInvuln)
    const again = r.p.receiveHit({ ...hit, pos: { ...r.p.pos } }, ctx);
    expect(again.applied).toBe(false);
    expect(reveals(r)).toBe(1);
    // his next step: no second push (the reveal was consumed by the hit)
    const before = { ...r.p.pos };
    r.step({ yaw: 0 });
    expect(reveals(r)).toBe(1);
    expect(Math.hypot(r.p.pos.x - before.x, r.p.pos.z - before.z)).toBeLessThan(0.05); // (only his own hurt-step motion)
    expect(gap(r, d)).toBeGreaterThanOrEqual(need(d) - 1e-6);
  });

  it('every Phase-reveal push is at most his radius + the body\u2019s + the skin (dead centre included)', () => {
    for (const [x, z] of [[0, 1.0], [0.05, 0.95], [0.2, 0.7], [0.3, 1.2]] as const) {
      const r = setup();
      const d = dummy(r, 61, 0, 1.0);
      goStill(r);
      stand(r, x, z);
      revealTick(r, { yaw: 0, pressed: ['attack'] });
      expect(gap(r, d)).toBeGreaterThanOrEqual(need(d) - 1e-6);
      expect(lastPush(r)).toBeLessThanOrEqual(need(d) + 0.02 + 1e-6);
    }
  });

  it('no overlap on the reveal tick: nothing changes (no push)', () => {
    const r = setup();
    dummy(r, 59, 0, 5);
    goStill(r);
    const before = { ...r.p.pos };
    revealTick(r, { yaw: 0, pressed: ['attack'] });
    expect(reveals(r)).toBe(0);
    expect(Math.hypot(r.p.pos.x - before.x, r.p.pos.z - before.z)).toBeLessThan(0.3); // (only the attack's own step)
  });
});
