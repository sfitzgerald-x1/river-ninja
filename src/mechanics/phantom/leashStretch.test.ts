import { beforeAll, describe, expect, it } from 'vitest';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { onGround } from '../shared/battle';
import { deliverHit, makeHit } from '../shared/damage';
import { inShrineQuiet } from '../shared/shrineQuiet';
import { at, flatLevel, setup, spawn, type World } from './testkit';

// Apply the star at impact. The thrower's feet (not the impact point) set the leash.
function star(w: World) {
  const a = w.phantoms[0];
  return deliverHit(w.ctx(), a, makeHit(w.player, a, { kind: 'shuriken', damage: 1, knockback: 0 }));
}
function hold(w: World, p: Vec3) {
  Object.assign(w.player.pos, p);
  w.player.health.hp = w.player.health.max;
  w.step();
}
const post = at(0, 0, -20);
const lane = (d: number) => at(0, 0, post.z + d);
function guard(d: number) {
  const w = setup([spawn(101, post, 0)], lane(d), flatLevel());
  w.step();
  return w;
}

describe('the post guard answers a star from outside 30 m', () => {
  it.each([31, 60])('comes to the thrower at %i m, never farther than 60, then comes back without healing', d => {
    const w = guard(d), a = w.phantoms[0];
    expect(star(w).applied).toBe(true);
    const hp = a.hp();
    let far = 0, back = Infinity;
    for (let i = 0; i < 16 * 60; i++) {
      hold(w, lane(d));
      const r = distXZ(a.pos, post);
      far = Math.max(far, r);
      if (i > 360 && r <= 30) back = Math.min(back, i / 60);
    }
    expect(w.events('swipe').length).toBeGreaterThan(0);
    // At 31 m he can already land a cut from a step inside the circle.
    expect(far).toBeGreaterThan(d - 3);
    expect(far).toBeLessThanOrEqual(60.001);
    expect(back).toBeLessThan(16);
    expect(a.hp()).toBe(hp);
  });

  it('each new star starts six fresh seconds, then he turns for home', () => {
    const w = guard(46), a = w.phantoms[0];
    expect(star(w).applied).toBe(true);
    for (let i = 0; i < 240; i++) hold(w, lane(46));
    expect(distXZ(a.pos, post)).toBeGreaterThan(30);
    expect(star(w).applied).toBe(true);
    for (let i = 0; i < 360; i++) {
      hold(w, lane(46));
      expect(a.debug().role).not.toBe('return');
    }
    // A warned cut and its recovery finish before he starts walking.
    for (let i = 0; i < 60 && a.debug().role !== 'return'; i++) hold(w, lane(46));
    expect(a.debug().role).toBe('return');
  });

  it('keeps out of a later act and its strip even when they lie outside the battle’s base boxes', () => {
    const level = flatLevel(), later = box3(-6, 0, 27, 6, 3, 37);
    level.battles = [{ groupId: 9, gap: 0.4, ground: [box3(40, 0, 0, 52, 3, 10)],
      acts: [{ keeper: 401 }, { keeper: 402, ground: [later] }] }];
    const w = setup([spawn(101, post, 0)], lane(36), level);
    w.step();
    expect(star(w).applied).toBe(true);
    for (let i = 0; i < 180; i++) hold(w, lane(36));
    expect(distXZ(w.phantoms[0].pos, post)).toBeGreaterThan(30);
    const warnings = w.events('enemyTelegraph').length;
    for (let i = 0; i < 240; i++) {
      hold(w, lane(i < 120 ? 44 : 50));
      if (i % 60 === 0) expect(star(w).applied).toBe(false);
      const { x, z } = w.phantoms[0].pos;
      expect(onGround([later], x, z, 4)).toBe(false);
    }
    expect(w.events('enemyTelegraph')).toHaveLength(warnings);
  });

  it('beyond the doubled leash plus a leap and cut: no damage or wake; in reach at its end: damage', () => {
    const w = guard(70), a = w.phantoms[0], hp = a.hp();
    expect(star(w).applied).toBe(false);
    expect(a.hp()).toBe(hp);
    expect(a.awareness()).toBe('unaware');
    Object.assign(w.player.pos, lane(61));
    expect(star(w).applied).toBe(true);
  });
});

let journey: ReturnType<typeof buildJourney>;
function village(id: number, p: Vec3, mate?: number) {
  const byId = (n: number) => journey.spawns.enemies.find(e => e.id === n)!;
  const s = byId(id);
  const w = setup(mate ? [s, byId(mate)] : [s], { ...p }, journey);
  const a = w.phantoms[0];
  w.step();
  return { w, a, home: s.pos };
}

describe('the cut-outs of the extended ring, journey 1', () => {
  beforeAll(() => { journey = buildJourney(1); }, 120_000);

  it('2053: a star still springs the hidden white, and a silent kill still does not', () => {
    const p = at(-10, 20.177, 39);
    const { w, a, home } = village(2053, p);
    expect(a.awareness()).toBe('unaware');
    expect(star(w).applied).toBe(true);
    expect(w.events('ambush')).toHaveLength(1);
    for (let i = 0; i < 180; i++) hold(w, p);
    expect(w.events('swipe').length).toBeGreaterThan(0);
    const v = village(2053, at(home.x - 0.9, home.y, home.z + 0.8));
    v.w.player.sneaking = true;
    expect(v.a.canBeAssassinatedBy(v.w.player)).toBe(true);
    expect(deliverHit(v.w.ctx(), v.a, makeHit(v.w.player, v.a, { kind: 'assassination', damage: 1, knockback: 0 })).killed).toBe(true);
    expect(v.w.events('ambush')).toHaveLength(0);
  });

  it('2053: never enters the other living group across the village', () => {
    const p = at(20, 23.08, 46);
    const { w, a, home } = village(2053, p, 2005);
    expect(star(w).applied).toBe(true);
    const other = journey.spawns.enemies.find(e => e.id === 2005)!.pos;
    let far = 0;
    for (let i = 0; i < 360; i++) {
      hold(w, i < 240 ? p : other);
      const d = distXZ(a.pos, home);
      far = Math.max(d, far);
      if (d > 30) expect(distXZ(a.pos, other)).toBeGreaterThanOrEqual(18);
    }
    expect(far).toBeGreaterThan(30);
  });

  it('the Ronin seal: no passage to the far side by foot or portal', () => {
    const p = at(41, 52, 475);
    for (const id of [128, 129, 130]) {
      const { w, a } = village(id, p);
      const seal = journey.forts.find(f => f.id === 3)!.sealInside!;
      w.sim.events.emit('gate', { fortId: 3, closed: true, seal: true });
      expect(star(w).applied).toBe(false);
      for (let i = 0; i < 360; i++) {
        hold(w, p);
        expect(onGround([seal], a.pos.x, a.pos.z)).toBe(true);
      }
      expect(w.events('enemyTelegraph')).toHaveLength(0);
    }
  });

  it('2100: a metre beyond the den strip, a throw counts and he answers with his cut', () => {
    const open = at(52, 28, 268);
    const { w, a, home } = village(2100, open);
    const den = journey.battles!.find(b => b.groupId === 271)!.ground!;
    expect(onGround(den, open.x, open.z, 4)).toBe(false);
    const hp = a.hp();
    expect(star(w).applied).toBe(true);
    expect(a.hp()).toBeLessThan(hp);
    for (let i = 0; i < 360 && !w.events('swipe').length; i++) {
      hold(w, open);
      expect(onGround(den, a.pos.x, a.pos.z, 4)).toBe(false);
    }
    expect(distXZ(a.pos, home)).toBeGreaterThan(30);
    expect(w.events('swipe').length).toBeGreaterThan(0);
  });

  it.each([2100, 2053])('%i: no free hits from the protected ground, and no answering it', id => {
    // One metre clear of the den's 4 m strip, or just outside the village shrine's quiet.
    const open = id === 2100 ? at(52, 28, 268) : at(-25, 22.42, 126);
    const { w, a, home } = village(id, open);
    const den = journey.battles!.find(b => b.groupId === 271)!.ground!;
    const safe = id === 2100 ? at(55, 28, 266) : journey.checkpoints.find(c => c.id === 94)!.pos;
    const sheltered = (p: Vec3) => onGround(den, p.x, p.z, 4) || inShrineQuiet(journey, p, 4);
    expect(sheltered(open)).toBe(false);
    expect(sheltered(safe)).toBe(true);
    expect(star(w).applied).toBe(true);
    const hp = a.hp();
    for (let i = 0; i < 345 && (distXZ(a.pos, home) <= 30 || !w.events('swipe').length); i++) hold(w, open);
    expect(a.hp()).toBe(hp);
    expect(distXZ(a.pos, home)).toBeGreaterThan(30);
    expect(w.events('swipe').length).toBeGreaterThan(0);
    const warnings = w.events('enemyTelegraph').length;
    const portals = w.events('teleport').length;
    for (let i = 0; i < 600; i++) {
      hold(w, safe);
      if (i % 30 === 0) expect(star(w).applied).toBe(false);
      expect(sheltered(a.pos)).toBe(false);
      if (id === 2100 && w.sim.time >= 9) expect(distXZ(a.pos, home)).toBeLessThan(1);
    }
    if (id === 2053) expect(w.events('teleport')).toHaveLength(portals);
    else expect(w.events('teleport')[portals].time).toBeGreaterThanOrEqual(6);
    expect(w.events('enemyTelegraph')).toHaveLength(warnings);
    expect(a.hp()).toBe(hp);
    expect(distXZ(a.pos, home)).toBeLessThanOrEqual(30);
  }, 60_000);
});
