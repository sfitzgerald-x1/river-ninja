// STARS FROM AFAR against the bandit lieutenant (docs/mechanics/star-guard.md, his line of the table): the first lands, then his guard is up toward the
// thrower for 3 s and he comes on behind it, his men as ever. The player is held by hand; a star strikes with where it was thrown from, as the real one tells.
import { describe, expect, it } from 'vitest';
import type { Actor, HitInfo, Level } from '../../core/contract';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { deliverHit, makeHit, type MechanicsHitInfo } from '../shared/damage';
import { isBandit, type BanditActor } from './bandit';
import { isLieutenant, LIEUTENANT, type LieutenantActor } from './lieutenant';
import { STAR } from '../shared/tuning';
import { at, flatLevel, setup, spawn } from './testkit';

type Held = Actor & { vel: Vec3; health: { hp: number; max: number; invuln: number } };
const field = (): Level => ({ ...flatLevel(), bounds: box3(-60, -30, -60, 60, 60, 60), terrain: terrainFromFn(-60, -60, 1, 121, 121, () => 0) });

function stage(playerAt: Vec3, men = 2, letGo?: { post: number; gap: number }) {
  const w = setup([spawn(900, at(0, 0, 0), 0, letGo ? { letGo } : {}, 'lieutenant'), ...Array.from({ length: men }, (_, i) => spawn(901 + i, at(i ? 2.5 : -2.5, 0, -1), 0))], playerAt, field(), 0, { check: false });
  const all = w.sim.actors.filter(isBandit) as BanditActor[], he = all.find(isLieutenant) as LieutenantActor, p = w.player as unknown as Held;
  const step = (q: Vec3 = playerAt) => {
    Object.assign(p.pos, q);
    Object.assign(p.vel, at(0, 0, 0));
    p.health.hp = p.health.max;
    p.health.invuln = 5;
    w.step();
  };
  /** A star of his that was let go at `from`. */
  const star = (from: Vec3 = p.pos) => {
    const hit = makeHit(w.player, he, { kind: 'shuriken', damage: 8, knockback: 2.5 }) as HitInfo as MechanicsHitInfo;
    hit.thrownFrom = { x: from.x, y: from.y + 1.4, z: from.z };
    return deliverHit(w.ctx(), he, hit);
  };
  step();
  for (const b of all) b.notice(w.ctx(), { ...p.pos } as Vec3, 'boss');
  return { w, he, men: all.filter((b) => b !== he), p, step, star };
}
const REACH = LIEUTENANT.guard.range + 0.8;

describe('stars from afar', () => {
  for (const every of [0.6, 3 - 1 / 60]) it(`one every ${every.toFixed(1)} s from 30 m on open ground: the first lands, no other, and he is there in the time 4 m/s allows`, () => {
    const q = at(0, 0, 30), s = stage(q);
    for (let i = 0; i < 60; i++) s.step();
    const hp = s.he.hp(), from = distXZ(s.he.pos, q);
    let landed = 0, turned = 0, there = Infinity, slow = 0;
    for (let i = 0; i < 20 * 60 && there === Infinity; i++) {
      if (i % Math.round(every * 60) === 0) s.star().applied ? landed++ : turned++;
      s.step();
      if (distXZ(s.he.pos, q) <= REACH) there = (i + 1) / 60;
      if (s.he.view().guard === 'deflect') slow = Math.max(slow, Math.hypot(s.he.vel.x, s.he.vel.z));
    }
    console.log(`[star] every ${every.toFixed(2)} s: ${landed} landed, ${turned} turned, lost ${hp - s.he.hp()}, ${(from - REACH).toFixed(1)} m in ${there.toFixed(1)} s, behind the guard up to ${slow.toFixed(1)} m/s`);
    expect(landed).toBe(1);
    expect(turned).toBeGreaterThan(1);
    expect(there).toBeLessThan((from - REACH) / LIEUTENANT.stars.walkIn / 0.9 + 1);
    expect(slow).toBeLessThan(LIEUTENANT.stars.walkIn * 1.1);
  });

  it('with a border: he does not turn round before a thrower who stands still beyond it, and does once the stars have stopped', () => {
    const go = (stars: boolean) => {
      const q = at(0, 0, 36), s = stage(q, 0, { post: 20, gap: 8 });
      let home = false, near = Infinity;
      for (let i = 0; i < 14 * 60; i++) {
        if (i % 150 === 0 && (stars || i === 0)) s.star();
        s.step();
        home ||= (s.he as unknown as { goingHome: boolean }).goingHome;
        near = Math.min(near, distXZ(s.he.pos, q));
      }
      return { home, near };
    };
    const under = go(true), one = go(false);
    console.log(`[star] border 20 / 8, thrower 36 m off: under stars ${under.home ? 'TURNED ROUND' : 'came on'}, to ${under.near.toFixed(1)} m; after a single one ${one.home ? 'turned round' : 'came on'}, to ${one.near.toFixed(1)} m`);
    expect(under.home).toBe(false);
    expect(under.near).toBeLessThan(REACH);
    expect(one.home).toBe(true);
  });

  it('his men carry on under it: at least 80 % as many blows begun in a minute as without a star', () => {
    const blows = (stars: boolean) => {
      // (the player at the men, he himself held 25 m off by hand: only his guard could stop them)
      const q = at(0, 0, 8), s = stage(q);
      for (let i = 0; i < 60 * 60; i++) {
        Object.assign(s.he.pos, at(0, 0, -17));
        if (stars && i % 60 === 0) s.star();
        s.he.health.hp = LIEUTENANT.hp;
        s.step();
      }
      return s.w.events('enemyTelegraph').filter((e) => e.p.enemyId !== 900).length;
    };
    const with_ = blows(true), without = blows(false);
    console.log(`[star] his men's blows in a minute: ${with_} under stars, ${without} without`);
    expect(without).toBeGreaterThan(10);
    expect(with_).toBeGreaterThanOrEqual(0.8 * without);
  });

  it('3 s without one and the next lands; into his own blow it lands; let go inside his fight it raises nothing', () => {
    const q = at(0, 0, 30), s = stage(q, 0);
    for (let i = 0; i < 60; i++) s.step();
    expect(s.star().applied).toBe(true);
    for (let i = 0; i < 45; i++) s.step();
    expect(s.star()).toMatchObject({ applied: false, deflected: true });
    for (let i = 0; i < 3 * 60 + 2; i++) { Object.assign(s.he.pos, at(0, 0, 0)); s.step(); }
    expect(s.he.view().guard).not.toBe('deflect');
    expect(s.star().applied).toBe(true);
    for (let i = 0; i < 45; i++) s.step();
    // (busy: his own warning)
    (s.he as unknown as { setAction(a: string, t: number): void }).setAction('windup', 0.55);
    expect(s.star().applied).toBe(true);
    const near = stage(at(0, 0, 30), 0);
    for (let i = 0; i < 60; i++) near.step();
    near.star(at(0, 0, near.he.pos.z + STAR.near - 1));
    for (let i = 0; i < 45; i++) near.step();
    expect(near.he.view().guard).not.toBe('deflect');
  });

  it('a heavy blow breaks this guard as it breaks the other, and from behind there is none', () => {
    for (const [kind, extra, z] of [['heavy', { heavy: true }, 1.5], ['swipe', {}, -1.5]] as const) {
      const s = stage(at(0, 0, 30), 0);
      for (let i = 0; i < 60; i++) s.step();
      s.star();
      for (let i = 0; i < 45; i++) s.step();
      expect(s.he.view().guard).toBe('deflect');
      Object.assign(s.p.pos, at(s.he.pos.x, 0, s.he.pos.z + z));
      const hit = deliverHit(s.w.ctx(), s.he, makeHit(s.w.player, s.he, { kind, damage: 10, knockback: 3, ...extra } as never));
      expect(hit.applied, kind).toBe(true);
    }
  });
});
