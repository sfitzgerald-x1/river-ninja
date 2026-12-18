// Job 3.7a — the heavy samurai escort: one authoritative reset per disengagement (a restore + its event never clear a
// filter installed since), a dead guard keeps no filter, the ambush opener is never THROWN, and the walk home routes
// ROUND burning ground by tangent waypoints inside its court.
import { describe, expect, it } from 'vitest';
import type { Actor, CharacterView, HitInfo, Level, SimContext } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { box3, distXZ } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { deliverHit, makeHit, NO_HIT } from '../shared/damage';
import { fireField } from '../shared/fire';
import { HEAVY } from '../shared/tuning';
import { at, flatLevel, setup, solid, spawn, type World } from './testkit';

class StubBoss implements Actor {
  readonly kind = 'shogun' as const;
  readonly faction = 'enemy' as const;
  readonly groupId = 1;
  vel: Vec3 = { x: 0, y: 0, z: 0 };
  yaw = 0;
  engaged = false; // after a latched reset the boss has disengaged
  fortId = -1;
  constructor(readonly id: number, public pos: Vec3) {}
  bounds() {
    return bodyBox({ pos: this.pos, radius: 0.45, height: 2 });
  }
  alive() {
    return true;
  }
  update() {}
  receiveHit() {
    return NO_HIT;
  }
  hp() {
    return 100;
  }
  maxHp() {
    return 100;
  }
  awareness() {
    return 'alert' as const;
  }
  canBeAssassinatedBy() {
    return false;
  }
  notice() {}
  bossInfo() {
    return { name: 'Stub Empress', fortId: this.fortId, engaged: this.engaged, phase: 1, boss: 'dragonEmpress' as const };
  }
  view(): CharacterView {
    return {} as CharacterView;
  }
}

type G = { pos: Vec3; poise: number; standDown(c: SimContext, o?: { restore?: boolean }): void; setHitFilter(fn: ((hit: HitInfo, c: SimContext) => boolean) | null): void; awareness(): string; hp(): number; maxHp(): number };
const R = HEAVY.radius; // the heavy's body radius (its bounds)

/** An open court: a fort whose courtyard spans x [x0, 6], z [-6, 14]; the boss in the guards' group owns it. */
function court(x0 = -12, solids = [] as ReturnType<typeof solid>[]): Level {
  const level = flatLevel(solids);
  level.forts.push({ id: 77, name: 'stub court', bounds: box3(x0, 0, -6, 6, 8, 14), courtyard: box3(x0, 0, -6, 6, 8, 14), entrances: [], bossSpawnId: 900 });
  return level;
}
function restored(level: Level, from: Vec3, post: Vec3) {
  const w = setup([spawn(301, post, Math.PI)], at(50, 0, -50), level, 0); // the player far away, out of sight
  const boss = new StubBoss(900, at(3, 0, 12));
  boss.fortId = 77;
  w.sim.add(boss);
  w.run(0.05);
  const h = w.heavies[0] as unknown as G;
  Object.assign(h.pos, { x: from.x, y: 0.001, z: from.z });
  return { w, h, boss };
}
/** Run the walk home: frames in fire, frames with the body outside the court's x / z range, time home (or -1). */
function walkHome(w: World, h: G, post: Vec3, x0: number, limit = 8) {
  const fire = fireField(w.sim.physics);
  let inFire = 0;
  let outside = 0;
  let home = -1;
  const t0 = w.sim.time;
  for (let i = 0; i < Math.round(limit / FIXED_DT) && home < 0; i++) {
    w.step();
    if (fire.burns(w.ctx(), h.pos, 'player')) inFire++;
    if (h.pos.x - R < x0 - 1e-6) outside++;
    if (distXZ(h.pos, post) < 0.6) home = w.sim.time - t0;
  }
  return { inFire, outside, home };
}
const ignite = (w: World, c: Vec3, r: number) => fireField(w.sim.physics).ignite(w.ctx(), { ownerId: 900, faction: 'enemy', pos: c, radius: r, duration: 60, hitKind: 'enemyFire' });

describe('job 3.7a: one authoritative reset per disengagement', () => {
  it('restore → bossDisengaged → install the filter: every later shuriken is refused (the queued reset never clears it)', () => {
    const { w, h } = restored(court(), at(-4, 0, 1), at(-4, 0, 6));
    h.standDown(w.ctx(), { restore: true });
    w.ctx().events.emit('bossDisengaged', { enemyId: 900, fortId: 77, boss: 'dragonEmpress' } as never);
    h.setHitFilter((hit) => hit.kind === 'shuriken');
    const hp0 = h.hp();
    for (let k = 0; k < 4; k++) {
      const r = deliverHit(w.ctx(), h as never, makeHit(w.player as never, h as never, { kind: 'shuriken', damage: 6, poiseDamage: 4, heavy: false, knockback: 0 }));
      expect(r.applied).toBe(false);
      w.run(0.2);
    }
    expect(h.hp()).toBe(hp0);
  });
  it('a bossDisengaged with no restore still resets it on its next step (full HP)', () => {
    const { w, h } = restored(court(), at(-4, 0, 1), at(-4, 0, 6));
    (h as unknown as { health: { hp: number } }).health.hp = 40;
    w.ctx().events.emit('bossDisengaged', { enemyId: 900, fortId: 77, boss: 'dragonEmpress' } as never);
    w.step();
    expect(h.hp()).toBe(h.maxHp());
  });
  it('a dead guard keeps no filter', () => {
    const { w, h } = restored(court(), at(-4, 0, 1), at(-4, 0, 6));
    h.setHitFilter(() => false);
    deliverHit(w.ctx(), h as never, makeHit(w.player as never, h as never, { kind: 'swipe', damage: 9999, poiseDamage: 0, heavy: true, knockback: 0 }));
    expect((h as unknown as { hitFilter: unknown }).hitFilter).toBeNull();
  });
});

describe('job 3.7a: the ambush opener is never thrown', () => {
  it('a THROWN Fire from behind an unaware heavy is not an ambush (× 1); the same unthrown hit from behind is (× 2)', () => {
    const dmg = (thrown: boolean) => {
      const w = setup([spawn(301, at(0, 0, 4), 0)], at(0, 0, 1.5), flatLevel(), 0); // it faces +Z; the player is behind
      w.run(0.05);
      const h = w.heavies[0];
      const hit = { ...makeHit(w.player as never, h, { kind: 'fire', damage: 18, poiseDamage: 25, heavy: false, knockback: 0 }), ...(thrown ? { thrown: true } : {}) } as HitInfo;
      return deliverHit(w.ctx(), h, hit).damage;
    };
    const plain = dmg(false);
    const thrown = dmg(true);
    expect(plain).toBeCloseTo(thrown * 2, 6);
  });
});

describe('job 3.7a: a proper way ROUND a fire', () => {
  for (const r of [0.45, 1.2, 2.2]) {
    it(`a radius-${r} patch on the line home in an open court: home within 8 s, 0 frames in fire, 0 outside the court`, () => {
      const post = at(-4, 0, 9);
      const { w, h } = restored(court(), at(-4, 0, 0.5), post);
      ignite(w, at(-4, 0, 4.8), r);
      h.standDown(w.ctx(), { restore: true });
      const res = walkHome(w, h, post, -12);
      console.log(`[route] r ${r}: home ${res.home.toFixed(2)} s, in fire ${res.inFire}, outside ${res.outside}`);
      expect(res.inFire).toBe(0);
      expect(res.outside).toBe(0);
      expect(res.home).toBeGreaterThan(0);
    });
  }
  it('the Empress probe (guard (−4, 0, 2), post (−4, 0, 6), a radius-1.2 patch at (−4, 0, 4)): home within 8 s, never in fire', () => {
    const post = at(-4, 0, 6);
    const { w, h } = restored(court(), at(-4, 0, 2), post);
    ignite(w, at(-4, 0, 4), 1.2);
    h.standDown(w.ctx(), { restore: true });
    const res = walkHome(w, h, post, -12);
    console.log(`[route] Empress probe: home ${res.home.toFixed(2)} s, in fire ${res.inFire}`);
    expect(res.inFire).toBe(0);
    expect(res.home).toBeGreaterThan(0);
  });
  it('the court edge at x −4.9: it takes the other side and never leaves the court', () => {
    const post = at(-4, 0, 6);
    const { w, h } = restored(court(-4.9), at(-4, 0, 2), post);
    ignite(w, at(-4, 0, 4), 1.2);
    h.standDown(w.ctx(), { restore: true });
    const res = walkHome(w, h, post, -4.9);
    console.log(`[route] court edge −4.9: home ${res.home.toFixed(2)} s, outside ${res.outside}`);
    expect(res.outside).toBe(0);
    expect(res.inFire).toBe(0);
    expect(res.home).toBeGreaterThan(0);
  });
  it('a wall on one side: it takes the open side', () => {
    const post = at(-4, 0, 6);
    const { w, h } = restored(court(-12, [solid(box3(-7, 0, 2.5, -5.4, 3, 5.5))]), at(-4, 0, 2), post);
    ignite(w, at(-4, 0, 4), 1.2);
    h.standDown(w.ctx(), { restore: true });
    let minX = Infinity;
    const fire = fireField(w.sim.physics);
    let inFire = 0;
    let home = -1;
    for (let i = 0; i < Math.round(8 / FIXED_DT) && home < 0; i++) {
      w.step();
      minX = Math.min(minX, h.pos.x);
      if (fire.burns(w.ctx(), h.pos, 'player')) inFire++;
      if (distXZ(h.pos, post) < 0.6) home = i * FIXED_DT;
    }
    console.log(`[route] wall on the left: home ${home.toFixed(2)} s, min x ${minX.toFixed(2)}`);
    expect(inFire).toBe(0);
    expect(home).toBeGreaterThan(0);
    expect(minX).toBeGreaterThan(-4.3); // it went right (+x), not toward the wall
  });
  it('two overlapping patches on the line home: one route round both, home within 8 s, never in fire', () => {
    const post = at(-4, 0, 8);
    const { w, h } = restored(court(), at(-4, 0, 0.5), post);
    ignite(w, at(-4, 0, 3.6), 1.1);
    ignite(w, at(-3.1, 0, 4.6), 1.1);
    h.standDown(w.ctx(), { restore: true });
    const res = walkHome(w, h, post, -12);
    console.log(`[route] two overlapping patches: home ${res.home.toFixed(2)} s, in fire ${res.inFire}`);
    expect(res.inFire).toBe(0);
    expect(res.home).toBeGreaterThan(0);
  });
  it('the Empress order: restored NEAR its post, THEN moved to (−4, 0, 2) and a radius-1.2 patch lit at (−4, 0, 4): home within 8 s, never in fire', () => {
    const post = at(-4, 0, 6);
    const { w, h } = restored(court(), at(-4, 0, 6), post);
    h.standDown(w.ctx(), { restore: true });
    w.ctx().events.emit('bossDisengaged', { enemyId: 900, fortId: 77, boss: 'dragonEmpress' } as never);
    w.step();
    Object.assign(h.pos, { x: -4, y: 0.001, z: 2 });
    ignite(w, at(-4, 0, 4), 1.2);
    const res = walkHome(w, h, post, -12);
    console.log(`[route] Empress order (moved after the restore): home ${res.home.toFixed(2)} s, in fire ${res.inFire}`);
    expect(res.inFire).toBe(0);
    expect(res.home).toBeGreaterThan(0);
  });
});
