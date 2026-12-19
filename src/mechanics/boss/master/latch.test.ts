// Job 3.7b — the Shogun master's LATCH after his unreachable reset (plan §11.13), and thrown Fire never displacing a
// boss (the master and the legacy shogun; the Ronin is covered in ronin/fire.test.ts).
import { describe, expect, it } from 'vitest';
import type { HitInfo } from '../../../core/contract';
import { box3 } from '../../../core/math';
import { deliverHit, makeHit, type MechanicsHitInfo } from '../../shared/damage';
import { SHOGUN_MASTER as M } from '../../shared/tuning';
import { harness } from '../testing';
import { MASTER_AI } from './master';
import { at, engage, masterSpawn, setup, solid, templeHall } from './testkit';

const fireHit = (w: { player: unknown }, target: unknown, extra: Partial<MechanicsHitInfo> = {}) =>
  ({ ...makeHit(w.player as never, target as never, { kind: 'fire', damage: 18, poiseDamage: 25, heavy: false, knockback: 0 }), thrown: true, knockback: { x: 0, y: 0, z: 10 }, ...extra }) as MechanicsHitInfo as HitInfo;

function perched() {
  const level = templeHall();
  level.solids.push(solid(box3(7.4, 0, -8.6, 8.6, 4.6, -7.4), 'stone', 'perch'));
  // (the perch rule) the 20 s reset now applies only to a player OUTSIDE his hall's bounds (inside, the doors are shut:
  // he answers instead) — this fixture's fort bounds stop at x 7.0, so the pillar top (x 7.4–8.6) is outside them
  level.forts[0] = { ...level.forts[0], bounds: { ...level.forts[0].bounds, max: { ...level.forts[0].bounds.max, x: 7.0 } } };
  const w = setup(at(8, 4.6, -8), masterSpawn(), level);
  w.run(0.05);
  engage(w);
  // until his unreachable reset
  for (let i = 0; i < 60 * (MASTER_AI.unreachableReset + 6) && w.events('bossDisengaged').length === 0; i++) w.step();
  expect(w.events('bossDisengaged').length).toBe(1);
  return w;
}

describe('job 3.7b: the latch after his unreachable reset', () => {
  it('the same perched player throwing shurikens and Fire for 45 s: one bossDisengaged, no bossEngaged, full HP; then onto reachable ground → exactly one bossEngaged', () => {
    const w = perched();
    const engaged0 = w.events('bossEngaged').length;
    for (let k = 0; k < 90; k++) {
      deliverHit(w.ctx(), w.master, makeHit(w.player, w.master, { kind: 'shuriken', damage: 6, poiseDamage: 4, heavy: false, knockback: 0 }));
      deliverHit(w.ctx(), w.master, fireHit(w, w.master));
      deliverHit(w.ctx(), w.master, fireHit(w, w.master, { splash: true } as never));
      w.run(0.5);
    }
    expect(w.events('bossDisengaged').length).toBe(1);
    expect(w.events('bossEngaged').length).toBe(engaged0);
    expect(w.master.hp()).toBe(MASTER_AI.stages.pools[0]); // (the stages: full = stage 1's pool)
    // down onto the hall floor, in his reach
    Object.assign(w.player.pos, { x: 4, y: 0, z: -4 });
    w.run(3);
    expect(w.events('bossEngaged').length).toBe(engaged0 + 1);
  });
  it('a real MELEE hit of the player ends the latch (it lands and re-engages him); a burn tick does not', () => {
    const w = perched();
    w.run(6); // home
    const engaged0 = w.events('bossEngaged').length;
    const tick = deliverHit(w.ctx(), w.master, makeHit({ id: 1, pos: w.master.pos } as never, w.master, { kind: 'fire', damage: 1, poiseDamage: 0, heavy: false, knockback: 0 }));
    expect(tick.applied).toBe(false);
    const cut = deliverHit(w.ctx(), w.master, makeHit(w.player, w.master, { kind: 'swipe', damage: 10, poiseDamage: 8, heavy: false, knockback: 0 }));
    expect(cut.applied).toBe(true);
    expect(w.events('bossEngaged').length).toBe(engaged0 + 1);
  });
  it('the player beyond his leash ends the latch', () => {
    const w = perched();
    Object.assign(w.player.pos, { x: 0, y: 0, z: -(M.leash + 10) });
    w.run(0.5);
    expect((w.master as unknown as { latched: boolean }).latched).toBe(false);
  });
});

describe('job 3.7b: thrown Fire never displaces a boss', () => {
  it('the master: a direct hit and a splash (10 m/s knockback each) add no velocity', () => {
    const w = setup(at(0, 0, 2), masterSpawn(), templeHall());
    w.run(0.05);
    engage(w);
    w.run(0.5);
    let applied = 0;
    for (const extra of [{}, { splash: true }]) {
      const v0 = { ...w.master.vel };
      const r = deliverHit(w.ctx(), w.master, fireHit(w, w.master, extra as never));
      if (!r.applied) continue; // (an evade / untouchable frame: nothing to measure)
      applied++;
      expect(w.master.vel.x).toBeCloseTo(v0.x, 9);
      expect(w.master.vel.z).toBeCloseTo(v0.z, 9);
    }
    expect(applied).toBeGreaterThan(0);
  });
  it('the legacy shogun: a thrown Fire adds no push; a sword hit still does', () => {
    const h = harness({ player: at(0, 0, 2) });
    h.step(3);
    const push = () => ({ ...(h.boss as unknown as { push: { x: number; z: number } }).push });
    const p0 = push();
    deliverHit(h.ctx(), h.boss, fireHit(h, h.boss));
    expect(push()).toEqual(p0);
    deliverHit(h.ctx(), h.boss, { ...makeHit(h.player as never, h.boss, { kind: 'swipe', damage: 10, poiseDamage: 8, heavy: false, knockback: 0 }), knockback: { x: 0, y: 0, z: 10 } } as HitInfo);
    expect(Math.hypot(push().x - p0.x, push().z - p0.z)).toBeGreaterThan(0);
  });
});

describe('job 3.8b: the latch ends on reachability only after a GROUNDED 0.5 s dwell', () => {
  const hop = (w: ReturnType<typeof setup>, groundFrames: number) => {
    // down onto reachable floor for `groundFrames`, then back up onto the pillar (a hop)
    Object.assign(w.player.pos, { x: 4, y: 0, z: -4 });
    (w.player as unknown as { grounded: boolean }).grounded = true;
    for (let i = 0; i < groundFrames; i++) w.step();
    Object.assign(w.player.pos, { x: 8, y: 4.6, z: -8 });
    w.run(0.5);
  };
  it('touching reachable ground for 1 frame, or 0.3 s, and hopping back: still latched, 520 HP; an airborne pass never counts', () => {
    const w = perched();
    w.run(8); // home
    const engaged0 = w.events('bossEngaged').length;
    hop(w, 1);
    hop(w, 18);
    // airborne above reachable floor for 1 s
    Object.assign(w.player.pos, { x: 4, y: 0.74, z: -4 });
    (w.player as unknown as { grounded: boolean }).grounded = false;
    for (let i = 0; i < 60; i++) {
      w.player.pos.y = 0.74;
      (w.player as unknown as { grounded: boolean }).grounded = false;
      w.step();
    }
    Object.assign(w.player.pos, { x: 8, y: 4.6, z: -8 });
    w.run(0.5);
    for (let k = 0; k < 4; k++) deliverHit(w.ctx(), w.master, makeHit(w.player, w.master, { kind: 'shuriken', damage: 6, poiseDamage: 4, heavy: false, knockback: 0 }));
    expect((w.master as unknown as { latched: boolean }).latched).toBe(true);
    expect(w.events('bossEngaged').length).toBe(engaged0);
    expect(w.master.hp()).toBe(MASTER_AI.stages.pools[0]); // (the stages: full = stage 1's pool)
  });
  it('standing 0.5 s on reachable ground ends it: exactly one bossEngaged', () => {
    const w = perched();
    w.run(8);
    const engaged0 = w.events('bossEngaged').length;
    Object.assign(w.player.pos, { x: 4, y: 0, z: -4 });
    w.run(1.5);
    expect(w.events('bossEngaged').length).toBe(engaged0 + 1);
  });
  const shutters = (cx: number, cz: number) =>
    [box3(cx - 1.2, 0, cz - 1.2, cx + 1.2, 3, cz - 0.9), box3(cx - 1.2, 0, cz + 0.9, cx + 1.2, 3, cz + 1.2), box3(cx - 1.2, 0, cz - 0.9, cx - 0.9, 3, cz + 0.9), box3(cx + 0.9, 0, cz - 0.9, cx + 1.2, 3, cz + 0.9)].map(
      (b, i) => ({ id: 9900 + i, box: b, material: 'wood' as const, tag: 'shutter' }),
    );
  it('3.9b: shutters close round the grounded player 0.10 s into the dwell → he stays latched; the next Fire is cut', () => {
    const w = perched();
    w.run(8);
    const engaged0 = w.events('bossEngaged').length;
    Object.assign(w.player.pos, { x: 4, y: 0, z: -4 });
    (w.player as unknown as { grounded: boolean }).grounded = true;
    w.run(0.1);
    w.sim.physics.setDynamicSolids(shutters(4, -4)); // (the master's test world has no gate controller)
    expect((w.master as unknown as { reachable(c: unknown, p: unknown): boolean }).reachable(w.ctx(), w.player.pos)).toBe(false);
    w.run(1.5);
    expect((w.master as unknown as { latched: boolean }).latched).toBe(true);
    const r = deliverHit(w.ctx(), w.master, fireHit(w, w.master));
    expect(r.applied).toBe(false);
    expect(w.master.hp()).toBe(MASTER_AI.stages.pools[0]); // (the stages: full = stage 1's pool)
    expect(w.events('bossEngaged').length).toBe(engaged0);
  });
  it('3.9b: in reverse — shut in, then the shutters open: the latch ends within 1.5 s on reachable ground (exactly one bossEngaged)', () => {
    const w = perched();
    w.run(8);
    const engaged0 = w.events('bossEngaged').length;
    const ids = shutters(4, -4);
    w.sim.physics.setDynamicSolids(ids);
    Object.assign(w.player.pos, { x: 4, y: 0, z: -4 });
    (w.player as unknown as { grounded: boolean }).grounded = true;
    w.run(1.2);
    expect((w.master as unknown as { latched: boolean }).latched).toBe(true);
    w.sim.physics.setDynamicSolids([]);
    w.run(1.5);
    expect(w.events('bossEngaged').length).toBe(engaged0 + 1);
  });
});
