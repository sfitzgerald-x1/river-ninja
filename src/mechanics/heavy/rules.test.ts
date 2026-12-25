// New combat rules (user feedback): majors are never assassinated — AMBUSH instead; the slide attack's LEG SWEEP; the
// SPRINT SLASH push. For the heavy samurai, the legacy shogun and the phantom.
import { HEAVY_GUARD } from './heavy';
import { describe, expect, it } from 'vitest';
import type { HitInfo } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, distXZ, forwardFromYaw } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { findAssassinationTarget, findBackstabTarget, isMajorEnemy } from '../shared/perception';
import { deliverHit, makeHit } from '../shared/damage';
import { AMBUSH, COMBAT, DROP, HEAVY, KNOCKDOWN } from '../shared/tuning';
import { alertOn as alertPhantom, flatLevel as phantomLevel, setup as setupPhantom, spawn as phantomSpawn, zone } from '../phantom/testkit';
import { squadFor } from '../enemies';
import type { HeavyActor } from './heavy';
import { alertOn, at, flatLevel, setup, solid, spawn, type World } from './testkit';

const DT = FIXED_DT;
const steps = (s: number) => Math.round(s / DT);
type Spec = { kind: string; damage: number; poise?: number; heavy?: boolean; knock?: number };
const hitAt = (w: { ctx(): never; player: { id: number; pos: { x: number; y: number; z: number } } } | World, target: { id: number; pos: { x: number; z: number } }, spec: Spec) => {
  const ww = w as World;
  const dir = { x: target.pos.x - ww.player.pos.x, z: target.pos.z - ww.player.pos.z };
  const l = Math.hypot(dir.x, dir.z) || 1;
  const k = spec.knock ?? 3;
  const h = makeHit(ww.player, target as never, { kind: spec.kind as HitInfo['kind'], damage: spec.damage, poiseDamage: spec.poise ?? spec.damage, heavy: spec.heavy ?? false, knockback: 0 });
  h.knockback = { x: (dir.x / l) * k, y: 0, z: (dir.z / l) * k };
  return deliverHit(ww.ctx(), target as never, h);
};
const behind = (h: HeavyActor, d = 1.5) => {
  const b = forwardFromYaw(h.yaw + Math.PI);
  return { x: h.pos.x + b.x * d, y: h.pos.y, z: h.pos.z + b.z * d };
};

describe('heavy: a MAJOR — no assassination, an AMBUSH instead', () => {
  it('isMajorEnemy: sneaking right behind it offers a backstab, never an assassination', () => {
    const w = setup([spawn(301, at(0, 0, 8), 0)], at(0, 0, 6.6), flatLevel(), 0);
    w.run(0.3, scriptedInput(['sneak']));
    const h = w.heavies[0];
    expect(isMajorEnemy(h)).toBe(true);
    expect(findAssassinationTarget(w.ctx(), w.player)).toBeNull();
    expect(findBackstabTarget(w.ctx(), w.player)).toBe(h);
  });
  it(`the first hit from behind while unaware: × ${AMBUSH.damageMul} damage and a poise break (its stagger); once per unaware period`, () => {
    const w = setup([spawn(301, at(0, 0, 8), 0)], at(0, 0, 0), flatLevel(), Math.PI);
    w.run(0.05);
    const h = w.heavies[0];
    Object.assign(w.player.pos, behind(h));
    const r = hitAt(w, h, { kind: 'swipe', damage: 10, poise: 8 });
    expect(r.damage).toBeCloseTo(10 * HEAVY.damageTaken * AMBUSH.damageMul, 9);
    expect(r.staggered).toBe(true);
    expect(h.debug().action).toBe('stagger');
    const again = hitAt(w, h, { kind: 'swipe', damage: 10, poise: 8 });
    expect(again.damage).toBeCloseTo(10 * HEAVY.damageTaken * HEAVY.staggeredTaken, 9); // no second ambush
  });
  it('from the front, a shuriken, or once alert: no ambush; a drop attack from any side is one', () => {
    const front = setup([spawn(301, at(0, 0, 8), Math.PI)], at(0, 0, 6.5), flatLevel(), 0);
    front.run(0.05);
    const fr = hitAt(front, front.heavies[0], { kind: 'swipe', damage: 10 }) as { damage: number; deflected?: true };
    expect(fr.damage).toBe(0); // HEAVY-GUARD: his closed front deflects it — and no ambush
    expect(fr.deflected).toBe(true);
    expect(front.heavies[0].debug().action).not.toBe('stagger');
    const star = setup([spawn(301, at(0, 0, 8), 0)], at(0, 0, 4), flatLevel(), 0);
    star.run(0.05);
    expect(hitAt(star, star.heavies[0], { kind: 'shuriken', damage: 6 }).damage).toBeCloseTo(6 * HEAVY.shurikenTaken, 9);
    const alert = setup([spawn(301, at(0, 0, 8), 0)], at(0, 0, 0), flatLevel(), 0);
    alert.run(0.05);
    alertOn(alert, alert.heavies[0] as never);
    Object.assign(alert.player.pos, behind(alert.heavies[0]));
    expect(hitAt(alert, alert.heavies[0], { kind: 'swipe', damage: 10 }).damage).toBeCloseTo(10 * HEAVY.damageTaken, 9);
    const drop = setup([spawn(301, at(0, 0, 8), Math.PI)], at(0, 0, 7), flatLevel(), 0);
    drop.run(0.05);
    expect(hitAt(drop, drop.heavies[0], { kind: 'drop', damage: 20, poise: 30, heavy: true }).damage).toBeCloseTo(20 * HEAVY.damageTaken * AMBUSH.damageMul, 9);
  });
});

describe('heavy: the backstab raises only the stealth light, never lowers an ambush', () => {
  const light = COMBAT.swipes[0];
  const floor = 3 * light.damage * HEAVY.damageTaken;
  function open(degrees = 0, sneaking = true) {
    const a = degrees * Math.PI / 180;
    const w = setup([spawn(301, at(0, 0, 0), 0)], at(1.5 * Math.sin(a), 0, -1.5 * Math.cos(a)), flatLevel());
    w.run(0.1, scriptedInput(sneaking ? ['sneak'] : [])); // settle on the ground before checking the published gait
    expect(w.player.stealth().sneaking).toBe(sneaking);
    const h = w.heavies[0];
    expect(h.awareness()).toBe('unaware');
    return { w, h };
  }
  for (const mode of ['sneak', 'phase', 'started']) {
    it(`${mode}: 3× armoured light, immediate alert, normal ambush stagger; no repeat while alert`, () => {
      const { w, h } = open(0, mode === 'sneak');
      if (mode === 'phase') w.player.stealth = () => ({ sneaking: false, phased: true, hidden: true, noiseRadius: 0 });
      const hit = makeHit(w.player, h, { kind: 'swipe', damage: light.damage, poiseDamage: light.poise, knockback: 0 });
      if (mode === 'started') hit.backstab = true; // concealment already ended during the swing
      const r = deliverHit(w.ctx(), h, hit);
      expect(r.damage).toBeCloseTo(floor, 9);
      expect(r.staggered).toBe(true);
      expect(h.guardBroken()).toBe(true);
      expect(h.awareness()).toBe('alert');
      expect(findBackstabTarget(w.ctx(), w.player)).toBeNull();
      expect(deliverHit(w.ctx(), h, hit).damage).toBeCloseTo(light.damage * HEAVY.damageTaken * HEAVY.staggeredTaken, 9);
    });
  }
  it('75° off his back: still a ×2 ambush, outside the 70° prompt and damage floor', () => {
    const { w, h } = open(75);
    expect(findBackstabTarget(w.ctx(), w.player)).toBeNull();
    const r = hitAt(w, h, { kind: 'swipe', damage: light.damage });
    expect(r.damage).toBeCloseTo(light.damage * HEAVY.damageTaken * AMBUSH.damageMul, 9);
    expect(r.staggered).toBe(true);
  });
  for (const [name, kind, damage, heavy] of [
    ['strong third swipe', 'swipe', COMBAT.swipes[2].damage, true],
    ['charged spin', 'spin', COMBAT.spin.damageMax, true],
    ['boosted light', 'swipe', 20, false],
    ['low drop', 'drop', DROP.directDamageMin, true],
    ['high drop', 'drop', DROP.directDamageMax, true],
    ['edge of shockwave', 'drop', DROP.waveDamageMin, false],
  ] as const) {
    it(`${name}: unchanged double damage and poise break`, () => {
      const { w, h } = open(kind === 'drop' ? 180 : 0);
      const r = hitAt(w, h, { kind, damage, heavy, poise: 1 });
      expect(r.damage).toBeCloseTo(damage * HEAVY.damageTaken * AMBUSH.damageMul, 9);
      expect(r.staggered).toBe(true);
    });
  }
});

describe('heavy: the LEG SWEEP (slide attack)', () => {
  it(`not in a wind-up: it buckles ${KNOCKDOWN.heavyBuckle} s (anim stagger, normal damage), then ${KNOCKDOWN.heavyImmunity} s immunity (poise only)`, () => {
    const w = setup([spawn(301, at(0, 0, 9), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    w.run(0.05);
    const h = w.heavies[0];
    alertOn(w, h as never);
    w.run(0.5);
    // HEAVY-GUARD: from his flank / back (on his closed front a leg cut is a GUARD BREAK: guard.test)
    Object.assign(w.player.pos, { x: h.pos.x - Math.sin(h.yaw) * 1.6, y: 0, z: h.pos.z - Math.cos(h.yaw) * 1.6 });
    const r = hitAt(w, h, { kind: 'legSweep', damage: 8, poise: 10 });
    expect(r.damage).toBeCloseTo(8 * HEAVY.damageTaken, 9);
    expect(h.view().anim === 'stagger' || h.debug().action === 'stagger').toBe(true);
    let n = 0;
    while (h.debug().action === 'stagger' && n < 200) {
      w.step();
      n++;
    }
    expect(Math.abs(n * DT - KNOCKDOWN.heavyBuckle)).toBeLessThanOrEqual(2 * DT);
    const poise = h.poise;
    hitAt(w, h, { kind: 'legSweep', damage: 1, poise: 5 });
    expect(h.debug().action).not.toBe('stagger'); // immune: poise only
    expect(h.poise).toBe(poise - 5);
  });
  it('inside a wind-up: only the poise damage — the strike stays committed', () => {
    const w = setup([spawn(301, at(0, 0, 2.2), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    w.run(0.05);
    const h = w.heavies[0];
    h.debugStartAttack('sweep', w.ctx());
    Object.assign(w.player.pos, { x: h.pos.x - Math.sin(h.yaw) * 1.6, y: 0, z: h.pos.z - Math.cos(h.yaw) * 1.6 }); // from behind (front: 0 poise)
    hitAt(w, h, { kind: 'legSweep', damage: 1, poise: 10 });
    expect(h.debug().action).toBe('windup');
    expect(h.poise).toBe(HEAVY.poise - 10);
  });
  it('a sprint slash barely moves it and never pushes it into a wall', () => {
    const w = setup([spawn(301, at(0, 0, 2), Math.PI)], at(0, 0, 0), flatLevel([solid(box3(-3, 0, 2.6, 3, 3, 3))]), 0);
    w.run(0.05);
    const h = w.heavies[0];
    alertOn(w, h as never);
    const from = { ...h.pos };
    for (let k = 0; k < 4; k++) {
      hitAt(w, h, { kind: 'sprintSlash', damage: 1, poise: 1, knock: 14 });
      w.run(0.2);
      expect(w.sim.physics.isFree(bodyBox({ pos: { ...h.pos, y: h.pos.y + 0.05 }, radius: HEAVY.radius - 0.02, height: HEAVY.height - 0.1 }))).toBe(true);
    }
    // HEAVY-GUARD: from his front a sprint slash is a light hit his guard DEFLECTS (no push at all); the second deflect
    // starts the riposte, whose step-in moves him TOWARD the player — never back into the wall
    expect(h.pos.z).toBeLessThanOrEqual(from.z + 0.05);
    expect(distXZ(from, h.pos)).toBeLessThan(0.8 + HEAVY_GUARD.riposte.stepIn);
  });
});

describe('phantom (light): the LEG SWEEP knocks it down; the sprint slash pushes it (never into a hazard)', () => {
  it(`down ${KNOCKDOWN.down} s + getting up ${KNOCKDOWN.getUp} s (anims knockdown / getUp), hits never extend it, its strike is released; then ${KNOCKDOWN.immunity} s of immunity`, () => {
    const w = setupPhantom([phantomSpawn(101, at(0, 0, 4), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    w.run(0.05);
    const ph = w.phantoms[0];
    alertPhantom(w, ph);
    w.run(0.2);
    hitAt(w as never, ph, { kind: 'legSweep', damage: 1, knock: 2 });
    w.step();
    expect(ph.view().anim).toBe('knockdown');
    expect(ph.debug().holdsStrike || ph.debug().holdsMelee).toBe(false);
    const seen: string[] = [];
    let n = 0;
    while (n < 200) {
      if (n === 10) hitAt(w as never, ph, { kind: 'swipe', damage: 1 }); // never extends it
      w.step();
      n++;
      const a = ph.view().anim;
      if (seen.at(-1) !== a) seen.push(a);
      if (a !== 'knockdown' && a !== 'getUp') break;
    }
    expect(seen.slice(0, 2)).toEqual(['knockdown', 'getUp']);
    expect(Math.abs(n * DT - (KNOCKDOWN.down + KNOCKDOWN.getUp))).toBeLessThanOrEqual(2 * DT);
    hitAt(w as never, ph, { kind: 'legSweep', damage: 1, knock: 0 });
    w.step();
    expect(ph.view().anim).toBe('hurt'); // immune: only a flinch
  });
  it('S4: from a GROUND-LEAP tell (token and reservation live), a leg sweep releases both in the squad', () => {
    // a sealed six-metre room, both inside: no portal point exists → the ground leap (it holds a melee token)
    const room = [solid(box3(-3.5, 0, -3.5, 3.5, 4, -3)), solid(box3(-3.5, 0, 3, 3.5, 4, 3.5)), solid(box3(-3.5, 0, -3, -3, 4, 3)), solid(box3(3, 0, -3, 3.5, 4, 3)), solid(box3(-3.5, 4, -3.5, 3.5, 4.4, 3.5), 'wood')];
    const w = setupPhantom([phantomSpawn(101, at(-2.2, 0, -2.2), Math.PI / 4)], at(2.2, 0, 2.2), phantomLevel(room), -Math.PI * 0.75);
    w.run(0.05);
    const ph = w.phantoms[0];
    alertPhantom(w, ph);
    for (let i = 0; i < 600 && !(ph.debug().ground && ph.debug().seq === 'tell'); i++) w.step();
    expect(ph.debug().ground && ph.debug().seq === 'tell').toBe(true);
    const sq = squadFor(w.sim.physics, 1);
    const reserved = () => (sq as unknown as { slashAt: Map<number, number> }).slashAt.has(ph.id);
    expect(sq.melee.has(ph.id)).toBe(true); // the live token
    expect(reserved()).toBe(true); // the live slash reservation
    hitAt(w as never, ph, { kind: 'legSweep', damage: 1, knock: 0 });
    expect(sq.melee.has(ph.id)).toBe(false);
    expect(reserved()).toBe(false);
    expect(ph.debug().holdsStrike || ph.debug().holdsMelee).toBe(false);
  });
  it('a sprint slash pushes it back like a blade, but never off a ledge into deep water', () => {
    const w = setupPhantom([phantomSpawn(101, at(0, 0, 1.5), 0)], at(0, 0, 0), phantomLevel([], [zone('deepWater', box3(-5, -2, 3.2, 5, 0.5, 9))]), 0);
    w.run(0.05);
    const ph = w.phantoms[0];
    const from = { ...ph.pos };
    hitAt(w as never, ph, { kind: 'sprintSlash', damage: 1, knock: 9 });
    w.run(1);
    expect(ph.pos.z - from.z).toBeGreaterThan(0.3);
    expect(w.sim.physics.inZone(bodyBox({ pos: ph.pos, radius: 0.3, height: 1.6 }), 'deepWater')).toBe(false);
  });
});

void steps;
