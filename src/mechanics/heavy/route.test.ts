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
import { terrainFromFn } from '../../core/terrain';
import { emptyInput } from '../../core/input';
import { at, flatLevel, setup, setupReal, solid, spawn, type World } from './testkit';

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
    w.player.pos = at(-4, 0, 3); // within melee reach so LeashStretch admits the killing swipe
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
  it('the guard STARTS IN SHALLOW WATER (her court: a 3 m channel along z 0.5–3.5, the bed 0.2 m down, its banks sloping up): the route is found, home within 8 s, never in fire', () => {
    const post = at(-4, 0, 6);
    const level = court();
    // the bed: 0.2 m down for |z − 2| ≤ 1.2, sloping back up to 0 at |z − 2| = 1.5 (a 0.5 m terrain grid)
    level.terrain = terrainFromFn(-60, -60, 0.5, 241, 241, (_x, z) => {
      const d = Math.abs(z - 2);
      return d <= 1.2 ? -0.2 : d >= 1.5 ? 0 : -0.2 * (1.5 - d) / 0.3;
    });
    // and SHALLOW water in it (wadeable, not a deepWater zone: ordinary walkable ground for the route)
    level.rivers.push({ points: [{ x: -19, y: 2 }, { x: 19, y: 2 }], widths: [3, 3], surfaceY: [-0.05, -0.05], flow: 0.6 });
    const { w, h } = restored(level, at(-4, 0, 6), post);
    expect(w.sim.physics.waterAt(-4, 2)?.depth ?? 0).toBeGreaterThan(0.1);
    h.standDown(w.ctx(), { restore: true });
    w.step();
    Object.assign(h.pos, { x: -4, y: 0.001, z: 2 });
    ignite(w, at(-4, 0, 4), 1.2);
    const res = walkHome(w, h, post, -12);
    console.log(`[route] channel bank: home ${res.home.toFixed(2)} s, in fire ${res.inFire}`);
    expect(res.inFire).toBe(0);
    expect(res.home).toBeGreaterThan(0);
  });
});

describe('job 3.8: separation never pushes a boss guard into fire or out of its court; a body never stalls the way home', () => {
  function realWorld(level: Level, extra: ReturnType<typeof spawn>[] = []) {
    const w = setupReal([spawn(301, at(-4, 0, 6), Math.PI), ...extra], at(10, 0, -10), level, 0);
    const boss = new StubBoss(900, at(3, 0, 12));
    boss.fortId = 77;
    w.sim.add(boss);
    w.run(0.05);
    return { w, h: w.heavies[0] as unknown as G };
  }
  const walkInto = (w: World, target: Vec3, frames: number, probe: () => void) => {
    for (let i = 0; i < frames; i++) {
      const p = w.player.pos;
      w.step({ ...emptyInput(), move: { x: 0, y: 1 }, cameraYaw: Math.atan2(target.x - p.x, target.z - p.z) });
      probe();
    }
  };
  it('BLOCKER: a radius-1.209 patch on its post; the restored guard settled at its edge; the real player walks straight into him for 4 s → 0 frames in fire', () => {
    const { w, h } = realWorld(court());
    Object.assign(h.pos, { x: -4, y: 0.001, z: 2.5 });
    ignite(w, at(-4, 0, 6), 1.209);
    h.standDown(w.ctx(), { restore: true });
    w.run(3); // settles at the fire's edge (≈ 1 cm outside it)
    Object.assign(w.player.pos, { x: -4, y: 0, z: 1.5 });
    const fire = fireField(w.sim.physics);
    let inFire = 0;
    let moved = 0;
    const p0 = { ...h.pos };
    let closest = Infinity;
    walkInto(w, h.pos, 240, () => {
      if (fire.burns(w.ctx(), h.pos, 'player')) inFire++;
      moved = Math.max(moved, distXZ(h.pos, p0));
      closest = Math.min(closest, distXZ(h.pos, w.player.pos));
    });
    console.log(`[route] pushed toward a patch on its post: in fire ${inFire}, max displacement ${moved.toFixed(2)} m, closest ${closest.toFixed(2)} m`);
    expect(closest).toBeLessThan(R + 0.45); // the player really presses him
    expect(inFire).toBe(0);
  });
  it('BLOCKER: at the x −4.9 court edge a body pressing a returning guard outward → 0 frames outside the court', () => {
    const { w, h } = realWorld(court(-4.9));
    Object.assign(h.pos, { x: -4.39, y: 0.001, z: 4 }); // 1 cm inside the court's inset edge
    h.standDown(w.ctx(), { restore: true });
    Object.assign(w.player.pos, { x: -3.65, y: 0, z: 4 }); // overlapping him from +x
    let outside = 0;
    walkInto(w, h.pos, 180, () => {
      if (h.pos.x - R < -4.9 - 1e-6) outside++;
    });
    expect(outside).toBe(0);
  });
  it('SHOULD: a stood-down squad-mate at (−5.5, 0, 3.1) beside the left tangent: the guard tries the other side and gets home within 8 s', () => {
    const level = court();
    const w = setup([spawn(301, at(-4, 0, 6), Math.PI), spawn(302, at(-5.5, 0, 3.1), Math.PI)], at(50, 0, -50), level, 0);
    const boss = new StubBoss(900, at(3, 0, 12));
    boss.fortId = 77;
    w.sim.add(boss);
    w.run(0.05);
    const h = w.heavies.find((x) => x.id === 301) as unknown as G;
    const mate = w.heavies.find((x) => x.id === 302) as unknown as G;
    mate.standDown(w.ctx());
    Object.assign(h.pos, { x: -4, y: 0.001, z: 2 });
    ignite(w, at(-4, 0, 4), 1.2);
    h.standDown(w.ctx(), { restore: true });
    const res = walkHome(w, h, at(-4, 0, 6), -12, 8);
    console.log(`[route] squad-mate beside the left tangent: home ${res.home.toFixed(2)} s, in fire ${res.inFire}`);
    expect(res.inFire).toBe(0);
    expect(res.home).toBeGreaterThan(0);
  });
});

describe('job 3.9a: a lane that opens is taken; the escape from fire stays in the court', () => {
  it('a 5.3 m court, a 1.2 m patch, stationary squad-mates in BOTH bypass lanes: safe while blocked; after the right one leaves → home within 8 s', () => {
    const level = flatLevel();
    // the court: x −6.65 … −1.35 (5.3 m), z −6 … 14
    level.forts.push({ id: 77, name: 'narrow court', bounds: box3(-6.65, 0, -6, -1.35, 8, 14), courtyard: box3(-6.65, 0, -6, -1.35, 8, 14), entrances: [], bossSpawnId: 900 });
    const w = setup([spawn(301, at(-4, 0, 6), Math.PI), spawn(302, at(-5.9, 0, 4), Math.PI), spawn(303, at(-2.1, 0, 4), Math.PI)], at(50, 0, -50), level, 0);
    const boss = new StubBoss(900, at(-4, 0, 12));
    boss.fortId = 77;
    w.sim.add(boss);
    w.run(0.05);
    const h = w.heavies.find((x) => x.id === 301) as unknown as G;
    const left = w.heavies.find((x) => x.id === 302) as unknown as G;
    const right = w.heavies.find((x) => x.id === 303) as unknown as G & { post: Vec3 };
    left.standDown(w.ctx());
    right.standDown(w.ctx());
    Object.assign(h.pos, { x: -4, y: 0.001, z: 2 });
    ignite(w, at(-4, 0, 4), 1.2);
    h.standDown(w.ctx(), { restore: true });
    const fire = fireField(w.sim.physics);
    let inFire = 0;
    for (let i = 0; i < 360; i++) {
      w.step();
      if (fire.burns(w.ctx(), h.pos, 'player')) inFire++;
    }
    expect(inFire).toBe(0);
    // the right squad-mate leaves its lane for good
    right.post = at(-2.1, 0, -5);
    Object.assign(right.pos, { x: -2.1, y: 0.001, z: -5 });
    const res = walkHome(w, h, at(-4, 0, 6), -6.65, 8);
    console.log(`[route] lane opened: home ${res.home.toFixed(2)} s, in fire ${res.inFire}`);
    expect(res.inFire).toBe(0);
    expect(res.home).toBeGreaterThan(0);
  });
  it('a radius-0.45 patch ignited under a returning guard at (−4, 0, 13.45) in a court ending at z 14: it leaves inward at once and never steps outside', () => {
    const post = at(-4, 0, 9);
    const { w, h } = restored(court(), at(-4, 0, 13.45), post);
    h.standDown(w.ctx(), { restore: true });
    ignite(w, at(-4, 0, 13.45), 0.45);
    const fire = fireField(w.sim.physics);
    let inFire = 0;
    let outside = 0;
    let firstOut = -1;
    for (let i = 0; i < 360; i++) {
      w.step();
      const burning = fire.burns(w.ctx(), h.pos, 'player');
      if (burning) inFire++;
      else if (firstOut < 0) firstOut = i;
      if (h.pos.z + R > 14 + 1e-6) outside++;
    }
    console.log(`[route] escape inward: out of the fire after ${firstOut} frames, ${inFire} frames in fire, ${outside} outside`);
    expect(outside).toBe(0);
    expect(firstOut).toBeGreaterThanOrEqual(0);
    expect(firstOut).toBeLessThan(60);
  });
});

describe('job 3.10: no pacing when both lanes stay blocked; fire lit on the post', () => {
  // (the reviewer's fixtures, reviewer39.test.ts)
  function narrowed() {
    const minX = -6.65;
    const maxX = -1.35;
    const level = court(minX);
    level.forts[0].bounds.max.x = maxX;
    level.forts[0].courtyard.max.x = maxX;
    const post = at(-4, 0, 6);
    const w = setup([spawn(301, post, Math.PI), spawn(302, at(-5.9, 0, 4), Math.PI), spawn(303, at(-2.1, 0, 4), Math.PI)], at(50, 0, -50), level, 0);
    const boss = new StubBoss(900, at(-4, 0, 12));
    boss.fortId = 77;
    w.sim.add(boss);
    w.run(0.05);
    const [h, left, right] = w.heavies as unknown as (G & { post: Vec3 })[];
    left.standDown(w.ctx());
    right.standDown(w.ctx());
    Object.assign(h.pos, { x: -4, y: 0.001, z: 2 });
    ignite(w, at(-4, 0, 4), 1.2);
    h.standDown(w.ctx(), { restore: true });
    return { w, h, right, post, minX, maxX };
  }
  for (const blocked of [6, 30]) {
    it(`both lanes blocked for ${blocked} s: ≤ 20 m of travel in 30 s (job 3.11), then home within 3 s of a lane opening; never in fire or outside`, () => {
      const { w, h, right, post, minX, maxX } = narrowed();
      const fire = fireField(w.sim.physics);
      let inFire = 0;
      let outside = 0;
      let path = 0;
      let last = { ...h.pos };
      const frame = () => {
        w.step();
        inFire += +fire.burns(w.ctx(), h.pos, 'player');
        outside += +(h.pos.x - R < minX - 1e-6 || h.pos.x + R > maxX + 1e-6 || h.pos.z - R < -6 || h.pos.z + R > 14);
        path += distXZ(last, h.pos);
        last = { ...h.pos };
      };
      for (let i = 0; i < blocked * 60; i++) frame();
      const held = path;
      right.post = at(-2.1, 0, -5);
      Object.assign(right.pos, { ...right.post, y: 0.001 });
      let home = -1;
      for (let i = 1; i <= 480; i++) {
        frame();
        if (distXZ(h.pos, post) < 0.6) {
          home = i / 60;
          break;
        }
      }
      console.log(`[route] both lanes blocked ${blocked} s: travel ${held.toFixed(2)} m, home ${home.toFixed(2)} s after the lane opened`);
      expect(inFire).toBe(0);
      expect(outside).toBe(0);
      if (blocked === 30) expect(held).toBeLessThanOrEqual(20);
      expect(home).toBeGreaterThan(0);
      expect(home).toBeLessThanOrEqual(3);
    });
  }
  for (const trial of [
    { name: 'middle', from: at(-4, 0, 2), post: at(-4, 0, 9), stood: false },
    { name: 'boundary', from: at(-4, 0, 13.45), post: at(-4, 0, 9), stood: false },
    { name: 'corner', from: at(-11.45, 0, 13.45), post: at(-4, 0, 9), stood: false },
    { name: 'on its post, stood down', from: at(-4, 0, 9), post: at(-4, 0, 9), stood: true },
    { name: 'on its post, restored', from: at(-4, 0, 9), post: at(-4, 0, 9), stood: false },
  ]) {
    it(`a radius-0.45 patch ignited under the guard (${trial.name}): out within 1 s, never outside the court`, () => {
      const { w, h } = restored(court(), trial.from, trial.post);
      h.standDown(w.ctx(), trial.stood ? undefined : { restore: true });
      const start = { ...h.pos };
      ignite(w, start, 0.45);
      const fire = fireField(w.sim.physics);
      let firstOut = -1;
      let outside = 0;
      let burning = 0;
      for (let frame = 1; frame <= 360; frame++) {
        w.step();
        if (fire.burns(w.ctx(), h.pos, 'player')) burning++;
        else if (firstOut < 0) firstOut = frame;
        outside += +(h.pos.x - R < -12 - 1e-6 || h.pos.x + R > 6 + 1e-6 || h.pos.z - R < -6 - 1e-6 || h.pos.z + R > 14 + 1e-6);
      }
      console.log(`[route] ignition under the guard (${trial.name}): out after ${firstOut} frames, ${burning} burning, ${outside} outside`);
      expect(outside).toBe(0);
      expect(firstOut).toBeGreaterThan(0);
      expect(burning).toBeLessThan(60);
    });
  }
  it('fire lit on its post: it waits outside, and walks back onto its post once the patch has gone', () => {
    const { w, h } = restored(court(), at(-4, 0, 9), at(-4, 0, 9));
    h.standDown(w.ctx(), { restore: true });
    fireField(w.sim.physics).ignite(w.ctx(), { ownerId: 900, faction: 'enemy', pos: at(-4, 0, 9), radius: 0.45, duration: 3, hitKind: 'enemyFire' });
    w.run(2);
    expect(distXZ(h.pos, at(-4, 0, 9))).toBeGreaterThan(0.45);
    w.run(5);
    expect(distXZ(h.pos, at(-4, 0, 9))).toBeLessThan(0.6);
  });
});

describe('job 3.11: a lane is blocked only by an ACTUAL stall (the reviewer\'s reviewer310 fixtures)', () => {
  type Mode = 'clear near' | 'near' | 'player' | 'bodyless' | 'overhead';
  function lane(mode: Mode) {
    const minX = -6.65;
    const maxX = mode === 'clear near' ? -0.35 : -1.35;
    const level = court(minX);
    level.forts[0].bounds.max.x = maxX;
    level.forts[0].courtyard.max.x = maxX;
    const post = at(-4, 0, 6);
    const right = at(-2.1, 0, 4);
    if (mode === 'overhead') level.solids.push(solid(box3(-2.35, 2.6, 3.65, -1.85, 2.95, 4.35)));
    const enemies = [spawn(301, post, Math.PI), spawn(302, at(-5.9, 0, 4), Math.PI)];
    if (mode !== 'player') enemies.push(spawn(303, mode === 'near' ? at(-1.69, 0, 4.52) : mode === 'clear near' ? at(-0.82, 0, 4) : mode === 'overhead' ? at(right.x, 2.951, right.z) : right, Math.PI));
    const w = setupReal(enemies, mode === 'player' ? right : at(50, 0, -50), level, 0);
    const boss = new StubBoss(900, at(-4, 0, 12));
    boss.fortId = 77;
    w.sim.add(boss);
    w.run(0.05);
    const [h, a, b] = w.heavies as unknown as (G & { homeWait: unknown })[];
    for (const o of [a, b]) o?.standDown(w.ctx());
    if (mode === 'bodyless') Object.defineProperty(b, 'noBodyContact', { value: true });
    Object.assign(h.pos, { x: -4, y: 0.001, z: 2 });
    h.standDown(w.ctx());
    const fire = fireField(w.sim.physics);
    fire.ignite(w.ctx(), { ownerId: 900, faction: 'enemy', pos: at(-4, 0, 4), radius: 1.2, duration: 60, hitKind: 'enemyFire' });
    let waits = 0;
    let home = -1;
    let inFire = 0;
    let outside = 0;
    for (let f = 1; f <= 1800 && home < 0; f++) {
      fire.update(w.ctx());
      w.step();
      if (h.homeWait) waits++;
      inFire += +fire.burns(w.ctx(), h.pos, 'player');
      outside += +(h.pos.x - R < minX - 1e-6 || h.pos.x + R > maxX + 1e-6);
      if (distXZ(h.pos, post) <= 0.6) home = f / 60;
    }
    console.log(`[route] lane '${mode}': home ${home.toFixed(2)} s, ${waits} waiting frames`);
    return { waits, home, inFire, outside };
  }
  it('a squad-mate BESIDE the right lane (−0.82, 0, 4), the left blocked: home ≤ 4 s, never waiting', () => {
    const r = lane('clear near');
    expect(r.waits).toBe(0);
    expect(r.home).toBeGreaterThan(0);
    expect(r.home).toBeLessThanOrEqual(4);
  });
  it('a real PLAYER standing in the right lane (−2.1, 0, 4), the left blocked: pushed past by separation, home ≤ 13 s', () => {
    const r = lane('player');
    expect(r.inFire).toBe(0);
    expect(r.outside).toBe(0);
    expect(r.home).toBeGreaterThan(0);
    expect(r.home).toBeLessThanOrEqual(13);
  });
  for (const mode of ['near', 'bodyless', 'overhead'] as Mode[]) {
    it(`a body ${mode === 'near' ? 'at the lane\'s edge' : mode === 'bodyless' ? 'with no body contact in the lane' : 'on a deck 2.95 m above the lane'}: it simply walks the leg — never waiting, home`, () => {
      const r = lane(mode);
      expect(r.waits).toBe(0);
      expect(r.home).toBeGreaterThan(0);
      expect(r.inFire).toBe(0);
    });
  }
});

describe('job 3.12: a timed retry never forgets the other lane\'s blocker', () => {
  // (the reviewer's reviewer311 fixture: the 5.3 m court, the 1.2 m patch, a stood-down squad-mate in each bypass lane)
  function lanes() {
    const minX = -6.65;
    const maxX = -1.35;
    const level = court(minX);
    level.forts[0].bounds.max.x = maxX;
    level.forts[0].courtyard.max.x = maxX;
    const w = setupReal([spawn(301, at(-4, 0, 6), Math.PI), spawn(302, at(-5.9, 0, 4), Math.PI), spawn(303, at(-2.1, 0, 4), Math.PI)], at(50, 0, -50), level, 0);
    const boss = new StubBoss(900, at(-4, 0, 12));
    boss.fortId = 77;
    w.sim.add(boss);
    w.run(0.05);
    const [h, left, right] = w.heavies as unknown as (G & { post: Vec3; retrying: boolean })[];
    left.standDown(w.ctx());
    right.standDown(w.ctx());
    Object.assign(h.pos, { x: -4, y: 0.001, z: 2 });
    h.standDown(w.ctx());
    const fire = fireField(w.sim.physics);
    fire.ignite(w.ctx(), { ownerId: 900, faction: 'enemy', pos: at(-4, 0, 4), radius: 1.2, duration: 60, hitKind: 'enemyFire' });
    return { w, h, left, right, fire, minX, maxX };
  }
  /** Run until frame `limit`; at frame `openAt` the given squad-mate walks away for good. Returns seconds from the frame
   *  it has moved 0.3 m to the guard standing on its post (or null), and unsafe / outside frames. */
  function open(side: 'left' | 'right', openAt: number, limit = 2400) {
    const { w, h, left, right, fire, minX, maxX } = lanes();
    const mate = side === 'left' ? left : right;
    let moved = -1;
    let home = -1;
    let inFire = 0;
    let outside = 0;
    let start: Vec3 | null = null;
    for (let f = 1; f <= limit && home < 0; f++) {
      if (f === openAt) {
        mate.post = { ...mate.pos, z: -5 };
        start = { ...mate.pos };
      }
      fire.update(w.ctx());
      w.step();
      if (start && moved < 0 && distXZ(mate.pos, start) >= 0.3) moved = f;
      inFire += +fire.burns(w.ctx(), h.pos, 'player');
      outside += +(h.pos.x - R < minX - 1e-6 || h.pos.x + R > maxX + 1e-6);
      if (distXZ(h.pos, at(-4, 0, 6)) <= 0.6) home = f;
    }
    return { after: home > 0 && moved > 0 ? (home - moved) / 60 : null, inFire, outside };
  }
  function firstRetry(): number {
    const { w, h, fire } = lanes();
    for (let f = 1; f <= 1800; f++) {
      fire.update(w.ctx());
      w.step();
      if (h.retrying) return f;
    }
    return -1;
  }
  it('the reviewer\'s five: the LEFT lane opens on frame 396 / 500 / 690 / 1799, or its squad-mate walks off just after the first retry → home within 5 s', () => {
    const retry = firstRetry();
    expect(retry).toBeGreaterThan(0);
    for (const at0 of [396, 500, 690, 1799, retry + 1]) {
      const r = open('left', at0);
      console.log(`[route] left lane opens on frame ${at0}: home ${r.after?.toFixed(2)} s after it opened`);
      expect(r.inFire).toBe(0);
      expect(r.outside).toBe(0);
      expect(r.after).not.toBeNull();
      expect(r.after!).toBeLessThanOrEqual(5);
    }
  });
  it('either lane opening at every frame offset 0–20 after the first timed retry starts → home within 5 s in all 42', () => {
    const retry = firstRetry();
    let worst = 0;
    for (const side of ['left', 'right'] as const)
      for (let k = 0; k <= 20; k++) {
        const r = open(side, retry + k);
        expect(r.inFire).toBe(0);
        expect(r.outside).toBe(0);
        expect(r.after).not.toBeNull();
        worst = Math.max(worst, r.after!);
      }
    console.log(`[route] lane opening 0–20 frames after the first retry (frame ${retry}), both sides: worst ${worst.toFixed(2)} s`);
    expect(worst).toBeLessThanOrEqual(5);
  });
});
