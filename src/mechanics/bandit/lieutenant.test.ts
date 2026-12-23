// THE BANDIT LIEUTENANT: his guard, his reaping swing and his men's turns (the bars are measured in lieutenant.measure.test.ts).
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type HitInfo } from '../../core/contract';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { GameEye, senseFor } from '../combat/fighter';
import { COMBAT } from '../shared/tuning';
import { isBandit } from './bandit';
import { breaksGuard, isLieutenant, LIEUTENANT, type LieutenantActor } from './lieutenant';
import { terrainFromFn } from '../../core/terrain';
import { at, flatLevel, setup, setupReal, solid, spawn, zone } from './testkit';

type W = ReturnType<typeof setup>;
type Peek = { guardUp: boolean; reaping: boolean; action: string; actionT: number; swings: number; rng: { chance(p: number): boolean } };
const him = (w: W) => w.sim.actors.find((a) => a.id === 900) as unknown as LieutenantActor & { pos: Vec3 };
const peek = (w: W) => him(w) as unknown as Peek;
/** Him alone (or with his two), alerted, the player held at `d` m in front of him. */
function stage(d = 2, men = 0, solids: Parameters<typeof flatLevel>[0] = []) {
  const w = setup([spawn(900, at(0, 0, 0), 0, {}, 'lieutenant'), ...[1, 2].slice(0, men).map((k) => spawn(900 + k, at(k === 1 ? -4 : 4, 0, -1), 0))], at(0, 0, d), flatLevel(solids), Math.PI);
  const hold = (p: Vec3 = at(0, 0, d)) => {
    Object.assign(w.player.pos, p);
    Object.assign(w.player.vel, at(0, 0, 0)); // (held: he does not fall either)
    (w.player as unknown as { health: { hp: number; max: number } }).health.hp = (w.player as unknown as { health: { max: number } }).health.max;
  };
  const step = (p?: Vec3) => {
    hold(p);
    w.step();
  };
  step();
  for (const a of w.sim.actors) (a as unknown as { notice?(c: unknown, at: Vec3, r: string): void }).notice?.(w.ctx(), { ...w.player.pos }, 'group');
  const until = (f: () => boolean, s = 12, p?: Vec3) => {
    for (let i = 0; i < s / FIXED_DT; i++) {
      if (f()) return true;
      step(p);
    }
    return f();
  };
  return { w, step, until };
}
const hit = (w: W, kind: HitInfo['kind'], damage: number, extra: object = {}): HitInfo =>
  ({ attackerId: w.player.id, damage, kind, pos: { ...him(w).pos }, knockback: at(0, 0, -3), heavy: false, ...extra }) as never;

describe('his kind', () => {
  it('a lieutenant spawn makes a lieutenant, a bandit spawn never does', () => {
    const { w } = stage(8, 2);
    expect(w.sim.actors.filter(isLieutenant).map((a) => a.id)).toEqual([900]);
    const men = w.sim.actors.filter((a) => isBandit(a) && !isLieutenant(a));
    expect(men.map((a) => a.id).sort()).toEqual([901, 902]);
    for (const m of men) {
      expect(m.view().ninjaClass).toBe('bandit');
      expect(m.view().guard).toBeUndefined();
      expect(m.view().maxHp).toBe(50);
    }
  });
});

describe('his body', () => {
  it('stands 1.9 m tall, drawn and hit alike', () => {
    const { w } = stage();
    const b = him(w).bounds();
    expect(b.max.y - b.min.y).toBeCloseTo(1.9, 6);
    expect(him(w).view().height).toBe(1.9);
  });
});

describe('his height', () => {
  /** A beam 1.80 m up across the straight way to the player; where its box and his body ever meet, and how near he comes. */
  const underBeam = (cls: 'lieutenant' | 'bandit') => {
    const beam = solid(box3(-3, 1.8, 4, 3, 2.6, 4.4));
    const w = setup([spawn(900, at(0, 0, 0), 0, {}, cls)], at(0, 0, 9), flatLevel([beam]), Math.PI, { check: false });
    w.step();
    const a = w.sim.actors.find((x) => x.id === 900)!;
    (a as unknown as { notice(c: unknown, p: Vec3, r: string): void }).notice(w.ctx(), { ...w.player.pos }, 'group');
    let inside = 0;
    let under = false;
    let near = Infinity;
    for (let i = 0; i < 25 * 60; i++) {
      Object.assign(w.player.pos, at(0, 0, 9));
      (w.player as unknown as { health: { hp: number; max: number } }).health.hp = 4;
      w.step();
      const b = a.bounds();
      const over = b.min.x < beam.box.max.x && b.max.x > beam.box.min.x && b.min.z < beam.box.max.z && b.max.z > beam.box.min.z;
      if (over && b.max.y > beam.box.min.y + 1e-6 && b.min.y < beam.box.max.y) inside++;
      if (over) under = true;
      near = Math.min(near, distXZ(a.pos, w.player.pos));
    }
    return { inside, under, near };
  };
  it('a beam at 1.80 m: he goes round it to the player and is never inside it; his man walks under it', () => {
    const he = underBeam('lieutenant');
    expect(he.inside).toBe(0);
    expect(he.near).toBeLessThan(3);
    expect(underBeam('bandit')).toMatchObject({ inside: 0, under: true });
  });
});

describe('his guard', () => {
  it('goes up at a player near him, comes down within 2 s, and is published as the heavy samurai publishes his', () => {
    const { w, step, until } = stage();
    expect(until(() => him(w).view().guard === 'deflect', 3)).toBe(true);
    expect(him(w).view()).toMatchObject({ ninjaClass: 'lieutenant', guardArcDeg: 55, guardBroken: false });
    let up = 0;
    let longest = 0;
    for (let i = 0; i < 30 * 60; i++) {
      step();
      up = him(w).view().guard === 'deflect' ? up + FIXED_DT : 0;
      longest = Math.max(longest, up);
      if (up > 0) expect(peek(w).action).toBe('none');
    }
    expect(him(w).stats.guards).toBeGreaterThan(3);
    expect(longest).toBeGreaterThan(0.5);
    expect(longest).toBeLessThanOrEqual(LIEUTENANT.guard.max + 0.02);
  });
  it('light swings and shurikens bounce off his front for nothing; two bounces draw his ordinary swing', () => {
    const { w, until, step } = stage(1.8);
    until(() => him(w).view().guard === 'deflect', 3);
    for (const k of ['shuriken', 'swipe'] as const) expect(him(w).receiveHit(hit(w, k, 10), w.ctx())).toMatchObject({ applied: false, deflected: true });
    expect(him(w).receiveHit(hit(w, 'swipe', 14), w.ctx())).toMatchObject({ applied: false, deflected: true });
    expect(him(w).hp()).toBe(LIEUTENANT.hp);
    step();
    step();
    expect(him(w).view()).toMatchObject({ telegraph: 'slash' });
  });
  it('from the flank or behind there is no guard', () => {
    const { w, until } = stage(1.8);
    until(() => him(w).view().guard === 'deflect', 3);
    Object.assign(w.player.pos, at(0, 0, -1.8));
    expect(him(w).receiveHit(hit(w, 'swipe', 10), w.ctx())).toMatchObject({ applied: true, damage: 10 });
  });
  for (const [kind, damage, extra] of [['heavy', 22, { heavy: true, pierce: true }], ['launcher', 8, { heavy: true, pierce: true }], ['sprintSlash', 12, {}], ['spin', 40, { poiseDamage: 55 }], ['drop', 30, { heavy: true }], ['swipe', 14, { heavy: true }]] as const)
    it(`ONE ${kind === 'swipe' ? 'counter after a perfect dodge (a swipe marked heavy)' : kind} breaks it: the damage, and ${LIEUTENANT.guard.stagger} s of stagger`, () => {
      const { w, until, step } = stage(1.8);
      until(() => him(w).view().guard === 'deflect', 3);
      const h = hit(w, kind, damage, extra);
      expect(breaksGuard(h)).toBe(true);
      expect(him(w).receiveHit(h, w.ctx())).toMatchObject({ applied: true, damage });
      expect(him(w).view()).toMatchObject({ guard: 'open', guardBroken: true });
      let t = 0;
      while (peek(w).action === 'stagger' && t < 3) {
        step(at(0, 0, 12));
        t += FIXED_DT;
      }
      expect(t).toBeCloseTo(LIEUTENANT.guard.stagger, 1);
    });
});

describe('his reaping swing', () => {
  it('0.8 s of warning, never twice running, never first; light and heavy hits do not stop it; then an opening of 1.3 s', () => {
    const { w, until, step } = stage(2.2);
    const order: string[] = [];
    let n = 0;
    until(() => {
      const e = w.events('enemyTelegraph', (p) => p.enemyId === 900);
      for (; n < e.length; n++) order.push(`${e[n].p.kind}:${e[n].p.duration}`);
      return order.length >= 10;
    }, 60);
    expect(order[0]).toBe('slash:0.55');
    expect(order.filter((k) => k.startsWith('sweep')).length).toBeGreaterThan(2);
    order.forEach((k, i) => k.startsWith('sweep') && expect(order[i - 1]).toMatch(/^slash/));
    until(() => peek(w).reaping && peek(w).action === 'windup' && peek(w).actionT > 0.2, 30);
    expect(him(w).receiveHit(hit(w, 'heavy', 22, { heavy: true }), w.ctx())).toMatchObject({ applied: true, damage: 22 });
    expect(peek(w).action).toBe('windup');
    until(() => peek(w).action === 'recover', 2);
    let t = 0;
    while (peek(w).action === 'recover') {
      step();
      t += FIXED_DT;
    }
    expect(t).toBeCloseTo(1.3, 1);
  });
  it('a broken guard is answered at once, with the reaping swing first', () => {
    {
      const { w, until } = stage(1.8);
      until(() => him(w).view().guard === 'deflect', 3);
      him(w).receiveHit(hit(w, 'heavy', 22, { heavy: true, pierce: true }), w.ctx());
      const guards = him(w).stats.guards;
      expect(until(() => peek(w).action === 'windup', LIEUTENANT.guard.stagger + 0.7)).toBe(true);
      expect(him(w).view().telegraph).toBe('sweep');
      expect(him(w).stats.guards).toBe(guards);
    }
  });
  it('the answer runs out 0.6 s after his stagger, whatever the player does: come back later, he meets the guard first', () => {
    const { w, until, step } = stage(1.8);
    until(() => him(w).view().guard === 'deflect', 3);
    him(w).receiveHit(hit(w, 'heavy', 22, { heavy: true, pierce: true }), w.ctx());
    const up = at(0, 1.4, 1.8); // out of his fight's level, as on a ledge (held there)
    until(() => peek(w).action !== 'stagger', 3, up);
    const guards = him(w).stats.guards;
    const tells = w.events('enemyTelegraph').length;
    for (let i = 0; i < 90; i++) step(up);
    expect(w.events('enemyTelegraph')).toHaveLength(tells);
    until(() => him(w).stats.guards > guards || w.events('enemyTelegraph').length > tells, 4);
    expect(him(w).stats.guards).toBe(guards + 1);
    expect(w.events('enemyTelegraph')).toHaveLength(tells);
  });
  it('neither swing is begun with a wall between them, however near he stands', () => {
    // (the player walled in on all four sides: there is no way round to him)
    const { w, step } = stage(2.6, 0, [solid(box3(-1.5, 0, 1.2, 1.5, 3, 1.5)), solid(box3(-1.5, 0, 4, 1.5, 3, 4.3)), solid(box3(-1.8, 0, 1.2, -1.5, 3, 4.3)), solid(box3(1.5, 0, 1.2, 1.8, 3, 4.3))]);
    for (let i = 0; i < 15 * 60; i++) step();
    expect(him(w).stats.guards).toBeGreaterThan(0); // he stood at the wall, near enough
    expect(w.events('enemyTelegraph', (p) => p.enemyId === 900)).toHaveLength(0);
  });
});

describe('a player on a perch out of their reach', () => {
  /** The three alert round a block 3 m high, the real player on it; `aim` = where he throws, as fast as his hand refills. */
  const perched = (extra: Parameters<typeof flatLevel>[0] = [], half = 1.5, hill?: (x: number, z: number) => number) => {
    const w = setupReal([spawn(900, at(0, 0, 6), Math.PI, {}, 'lieutenant'), spawn(901, at(-3, 0, 6), Math.PI), spawn(902, at(3, 0, 6), Math.PI)], at(0, 3, 0), flatLevel([...(hill ? [] : [solid(box3(-half, 0, -half, half, 3, half))]), ...(extra ?? [])], [], hill), 0, { check: false, autoRespawn: false });
    w.step();
    for (const a of w.sim.actors) (a as unknown as { notice?(c: unknown, p: Vec3, r: string): void }).notice?.(w.ctx(), { ...w.player.pos }, 'group');
    return w;
  };
  const L = (w: ReturnType<typeof perched>) => w.sim.actors.find((a) => a.id === 900) as unknown as LieutenantActor & { pos: Vec3 };
  /** Does HE hold his guard up toward a player above him? (`besieged()` is what his men go by: 1.5 s later at a mere step up.) */
  const guarding = (w: Parameters<typeof L>[0]) => (L(w) as unknown as { siege: Vec3 | null }).siege;
  it('his guard stays up toward him, longer than 2 s; shurikens and Fire bounce, a drop attack breaks it', () => {
    const w = perched();
    w.run(3);
    expect(guarding(w)).not.toBeNull();
    for (let i = 0; i < 8 * 60; i++) {
      w.step();
      expect(L(w).view().guard).toBe('deflect');
    }
    const h = (kind: HitInfo['kind'], extra: object = {}): HitInfo => ({ attackerId: w.player.id, damage: 8, kind, pos: { ...L(w).pos }, knockback: at(0, 0, 3), heavy: false, ...extra }) as never;
    for (const k of [h('shuriken'), h('fire', { thrown: true })]) expect(L(w).receiveHit(k, w.ctx())).toMatchObject({ applied: false, deflected: true });
    expect(L(w).hp()).toBe(LIEUTENANT.hp);
    expect(L(w).receiveHit(h('drop', { heavy: true, damage: 30 }), w.ctx())).toMatchObject({ applied: true });
    expect(L(w).guardBroken()).toBe(true);
  });
  it('his men stand behind him in the open, and behind a wall where there is one', () => {
    const open = perched();
    open.run(6);
    const l = L(open).pos;
    for (const id of [901, 902]) {
      const m = open.sim.actors.find((a) => a.id === id)!.pos;
      expect(Math.hypot(m.x, m.z)).toBeGreaterThan(Math.hypot(l.x, l.z) + 0.5); // farther from the perch than he is…
      expect(Math.abs(Math.atan2(m.x, m.z) - Math.atan2(l.x, l.z))).toBeLessThan(0.12); // …on the same line
    }
    // (two posts beside them: one step sideways and they stand behind steel or stone, not behind him)
    const walled = perched([solid(box3(-5.2, 0, 5, -3.9, 2.8, 5.6)), solid(box3(3.9, 0, 5, 5.2, 2.8, 5.6))]);
    walled.run(6);
    for (const id of [901, 902]) {
      const m = walled.sim.actors.find((a) => a.id === id)!;
      expect(Math.abs(m.pos.x), `${id}`).toBeGreaterThan(3.5);
      expect(walled.sim.physics.lineOfSight(at(0, 4.2, 0), { x: m.pos.x, y: m.pos.y + 1, z: m.pos.z }), `${id}`).toBe(false);
    }
  });
  it('a player 1.2 to 1.5 m up on a bank too steep to climb (his swing ends at 1.0 m) meets the guard within 3 s of him standing below', () => {
    for (const top of [1.2, 1.5]) {
      // (terrain, 2 m of flat top, then about 63 degrees down to his ground)
      const bank = flatLevel([], [], (x, z) => Math.max(0, Math.min(top, top - 2 * (Math.max(Math.abs(x), Math.abs(z)) - 1.5))));
      const w = setupReal([spawn(900, at(0, 0, 6), Math.PI, {}, 'lieutenant')], at(0, top, 1.2), bank, 0, { check: false, autoRespawn: false });
      w.step();
      L(w).notice(w.ctx(), { ...w.player.pos }, 'group');
      let below = 0;
      let bare = 0;
      for (let i = 0; i < 20 * 60; i++) {
        w.step();
        const near = Math.hypot(L(w).pos.x - w.player.pos.x, L(w).pos.z - w.player.pos.z) < 3.5 && w.player.pos.y - L(w).pos.y > 1.0;
        below = near && L(w).view().guard !== 'deflect' ? below + 1 : 0;
        bare = Math.max(bare, below);
      }
      expect(L(w).stats.sieges, `${top} m`).toBeGreaterThan(0);
      expect(bare / 60, `${top} m: s he stood below him with no guard up`).toBeLessThan(3);
      expect(L(w).view().guard).toBe('deflect');
    }
  });
  it('thrown at from such a bank as fast as they refill: before his guard at most the hand and the first to refill land, after it none', () => {
    const kit = COMBAT as { shurikenMax: number };
    const had = kit.shurikenMax;
    kit.shurikenMax = 3; // (the hand he is met with)
    try {
      for (const top of [1.2, 1.5]) {
        const bank = flatLevel([], [], (x, z) => Math.max(0, Math.min(top, top - 2 * (Math.max(Math.abs(x), Math.abs(z)) - 1.5))));
        const w = setupReal([spawn(900, at(0, 0, 11), Math.PI, {}, 'lieutenant')], at(0, top, 1), bank, 0, { check: false, autoRespawn: false });
        const eye = new GameEye(w.sim.physics, w.player, 0);
        w.step();
        L(w).notice(w.ctx(), { ...w.player.pos }, 'group');
        const landed = { before: 0, after: 0 };
        let next = w.sim.time;
        for (let i = 0; i < 40 * 60; i++) {
          const s = senseFor(w.sim, w.player, [L(w)], []);
          const go = !!s.enemies[0] && s.ammo > 0 && s.t >= next;
          if (go) next = s.t + COMBAT.throwCooldown + 0.02;
          const guarded = L(w).view().guard === 'deflect';
          const hp = L(w).hp();
          w.step(eye.see(s.enemies[0] ? s.aim(s.chest(s.enemies[0]), [], go ? ['throw'] : []) : null));
          if (L(w).hp() < hp) landed[guarded ? 'after' : 'before']++;
        }
        expect(L(w).stats.sieges, `${top} m`).toBe(1);
        expect(landed.before, `${top} m`).toBeGreaterThan(0);
        expect(landed.before, `${top} m`).toBeLessThanOrEqual(4);
        expect(landed.after, `${top} m`).toBe(0);
      }
    } finally {
      kit.shurikenMax = had;
    }
  });
  it('a player who hops up such a bank, throws and drops at once: that hit marks the place, and he meets the guard the next time', () => {
    const bank = flatLevel([], [], (x, z) => Math.max(0, Math.min(1.3, 1.3 - 2 * (Math.max(Math.abs(x), Math.abs(z)) - 1.5))));
    const w = setupReal([spawn(900, at(0, 0, 4.2), Math.PI, {}, 'lieutenant')], at(0, 1.3, 1), bank, 0, { check: false, autoRespawn: false });
    const stand = (p: Vec3, s: number, each: () => void = () => {}) => {
      for (let i = 0; i < s * 60; i++) {
        Object.assign(w.player.pos, p);
        Object.assign(w.player.vel, at(0, 0, 0));
        (w.player as unknown as { health: { hp: number; max: number } }).health.hp = 4;
        w.step();
        each();
      }
    };
    w.step();
    L(w).notice(w.ctx(), { ...w.player.pos }, 'group');
    stand(at(0, 1.3, 1), 0.15);
    expect(w.player.pos.y - L(w).pos.y, 'the player is above his reach…').toBeGreaterThan(1.05);
    expect(distXZ(L(w).pos, w.player.pos), '…and he close below').toBeLessThan(3.5);
    expect(w.player.view().grounded).toBe(true);
    expect(L(w).stats.sieges, 'no stand-off yet: he has not waited, and nothing has hit him').toBe(0);
    expect(L(w).receiveHit({ kind: 'shuriken', damage: 8, attackerId: w.player.id, pos: { ...L(w).pos }, knockback: at(0, 0, 0), heavy: false }, w.ctx()).applied).toBe(true);
    expect((L(w) as unknown as { stepSpot: unknown }).stepSpot, 'the hit marks the place').not.toBeNull();
    stand(at(1.6, 0, 2.3), 0.4); // (gone by the next step: down the bank, before him)
    expect(L(w).stats.sieges).toBe(0);
    stand(at(0, 1.3, 1), 0.2);
    expect(L(w).stats.sieges).toBe(1);
    expect(L(w).view().guard).toBe('deflect');
    // he holds his place at first, and falls back once the player stays
    const from = L(w).pos.z;
    stand(at(0, 1.3, 1), 0.8);
    expect(Math.abs(L(w).pos.z - from)).toBeLessThan(0.3);
    stand(at(0, 1.3, 1), 3);
    expect(distXZ(L(w).pos, w.player.pos)).toBeGreaterThan(5);
  });
  it('the remembered place from its other side, where his swing reaches the player: he fights', () => {
    // (a bank of 1.3 m before the player, behind him a terrace only 0.7 m lower)
    const ground = flatLevel([], [], (x, z) => (z > 0 ? Math.max(0, Math.min(1.3, 1.3 - 2 * (Math.max(Math.abs(x), z) - 1.5))) : Math.max(0.6, Math.min(1.3, 1.3 - 2 * (-z - 1.5)))));
    const w = setupReal([spawn(900, at(0, 0, 4.2), Math.PI, {}, 'lieutenant')], at(0, 1.3, 1), ground, 0, { check: false, autoRespawn: false });
    const hold = (p: Vec3) => {
      Object.assign(w.player.pos, p);
      Object.assign(w.player.vel, at(0, 0, 0));
      (w.player as unknown as { health: { hp: number; max: number } }).health.hp = 4;
      w.step();
    };
    w.step();
    L(w).notice(w.ctx(), { ...w.player.pos }, 'group');
    for (let i = 0; i < 9; i++) hold(at(0, 1.3, 1));
    L(w).receiveHit({ kind: 'shuriken', damage: 8, attackerId: w.player.id, pos: { ...L(w).pos }, knockback: at(0, 0, 0), heavy: false }, w.ctx());
    expect((L(w) as unknown as { stepSpot: unknown }).stepSpot).not.toBeNull();
    Object.assign(L(w).pos, at(0, 0.6, -4.5));
    Object.assign(L(w).vel, at(0, 0, 0));
    for (let i = 0; i < 10 * 60; i++) hold(at(0, 1.3, -1.2));
    expect(L(w).stats.sieges).toBe(0);
    expect(w.events('enemyTelegraph').length).toBeGreaterThan(1);
  });
  it('a player on a kerb of 0.5 m, whom his swing reaches, is fought, not stood off', () => {
    const w = setupReal([spawn(900, at(0, 0, 6), Math.PI, {}, 'lieutenant')], at(0, 0.5, 0), flatLevel([solid(box3(-1.5, 0, -1.5, 1.5, 0.5, 1.5))]), 0, { check: false, autoRespawn: false });
    w.step();
    L(w).notice(w.ctx(), { ...w.player.pos }, 'group');
    for (let i = 0; i < 12 * 60; i++) {
      (w.player as unknown as { health: { hp: number; max: number } }).health.hp = 4;
      w.step();
    }
    expect(L(w).stats.sieges).toBe(0);
    expect(w.events('enemyTelegraph').length).toBeGreaterThan(1);
  });
  it.each([
    [0.4, 1.5],
    [0.55, 2.5],
  ])('a hill he can walk up is no step (%f m a metre, %f m high): he goes up and fights, hit on the way or not', (slope, top) => {
    const hill = flatLevel([], [], (x, z) => Math.max(0, Math.min(top, top - slope * (Math.max(Math.abs(x), Math.abs(z)) - 1.5))));
    const w = setupReal([spawn(900, at(0, 0, 10), Math.PI, {}, 'lieutenant')], at(0, top, 1.4), hill, 0, { check: false, autoRespawn: false });
    w.step();
    L(w).notice(w.ctx(), { ...w.player.pos }, 'group');
    let near = false;
    for (let i = 0; i < 15 * 60; i++) {
      (w.player as unknown as { health: { hp: number; max: number } }).health.hp = 4;
      // (every 2 s, and once at the moment he has come close and the player is still above his reach)
      const close = !near && distXZ(L(w).pos, w.player.pos) < 3.4 && w.player.pos.y - L(w).pos.y > 1.02;
      if (close) near = true;
      if (close || i % 120 === 60) L(w).receiveHit({ kind: 'shuriken', damage: 1, attackerId: w.player.id, pos: { ...L(w).pos }, knockback: at(0, 0, 0), heavy: false }, w.ctx());
      w.step();
    }
    if (slope > 0.5) expect(near, 'he was hit close below, the player above his reach').toBe(true);
    expect(w.events('enemyTelegraph').length, 'swings').toBeGreaterThan(1);
    expect(w.events('hit', (p) => p.targetId === w.player.id).length, 'he reached him').toBeGreaterThan(0);
    expect(L(w).stats.sieges).toBe(0);
  });
  it.each([false, true])('a block of that height he still jumps onto (thrown at on the way: %s)', (hit) => {
    const w = setupReal([spawn(900, at(0, 0, 6), Math.PI, {}, 'lieutenant')], at(0, 1.4, 0.8), flatLevel([solid(box3(-2.5, 0, -2.5, 2.5, 1.4, 2.5))]), 0, { check: false, autoRespawn: false });
    w.step();
    L(w).notice(w.ctx(), { ...w.player.pos }, 'group');
    let up = false;
    let hits = 0;
    for (let i = 0; i < 20 * 60 && !up; i++) {
      (w.player as unknown as { health: { hp: number; max: number } }).health.hp = 4;
      if (hit && L(w).pos.y < 0.1 && L(w).view().grounded && distXZ(L(w).pos, w.player.pos) < 3.5 && (hits === 0 || i % 15 === 14)) {
        L(w).receiveHit({ kind: 'shuriken', damage: 1, attackerId: w.player.id, pos: { ...L(w).pos }, knockback: at(0, 0, 0), heavy: false }, w.ctx());
        hits++;
      }
      w.step();
      up = L(w).pos.y > 1.3 && L(w).view().grounded === true;
    }
    if (hit) expect(hits, 'hit close below it').toBeGreaterThan(0);
    expect(up).toBe(true);
    expect(L(w).stats.sieges).toBe(0);
  });
  it('small steps of the player round the height of his swing do not make the guard flicker', () => {
    // (a steep bank, its top 1.05 m high on one side and 0.95 m on the other: he walks to and fro up there)
    const bank = flatLevel([], [], (x, z) => {
      const top = x > 0 ? 1.05 : 0.95;
      return Math.max(0, Math.min(top, top - 2 * (Math.max(Math.abs(x) - 1, Math.abs(z)) - 1.5)));
    });
    const w = setupReal([spawn(900, at(1, 0, 5), Math.PI, {}, 'lieutenant')], at(1, 1.05, 1), bank, 0, { check: false, autoRespawn: false });
    let changes = 0;
    let was = '';
    const hold = (high: boolean) => {
      Object.assign(w.player.pos, high ? at(1, 1.05, 1) : at(-1, 0.95, 1));
      Object.assign(w.player.vel, at(0, 0, 0));
      (w.player as unknown as { health: { hp: number; max: number } }).health.hp = 4;
      w.step();
      const g = String(L(w).view().guard);
      if (g !== was) changes++;
      was = g;
    };
    w.step();
    L(w).notice(w.ctx(), { ...w.player.pos }, 'group');
    for (let i = 0; i < 8 * 60; i++) hold(true);
    expect(guarding(w), 'he holds his guard toward him').not.toBeNull();
    changes = 0;
    for (let i = 0; i < 6 * 60; i++) hold(Math.floor(i / 30) % 2 === 1);
    expect(changes, 'the guard went up or down').toBe(0);
  });
  it('from the steep lip to the top of a ramp 2 to 3 m on: he drops the guard, walks up and fights, 20 of 20', { timeout: 60_000 }, () => {
    const bad: string[] = [];
    for (let n = 0; n < 20; n++) {
      const s = n % 2 ? 3 : 8; // (s before the player steps over: while he still holds his place, and after he has fallen back)
      const x = 2.1 + 0.045 * n;
      // (a bank of 1.3 m: steep before the player, but from x = 1 on a ramp of 0.35 m a metre leads up to the same edge)
      const bank = flatLevel([], [], (x, z) => Math.max(0, Math.min(1.3, 1.3 - (x > 1 && z > 0 ? 0.35 : 2) * (Math.max(Math.abs(x) - 4, Math.abs(z)) - 1.5))));
      const w = setupReal([spawn(900, at(0, 0, 6), Math.PI, {}, 'lieutenant')], at(0, 1.3, 1), bank, 0, { check: false, autoRespawn: false });
      const hold = (p: Vec3) => {
        Object.assign(w.player.pos, p);
        Object.assign(w.player.vel, at(0, 0, 0));
        (w.player as unknown as { health: { hp: number; max: number } }).health.hp = 4;
        w.step();
      };
      w.step();
      L(w).notice(w.ctx(), { ...w.player.pos }, 'group');
      for (let i = 0; i < s * 60; i++) hold(at(0, 1.3, 1));
      expect(guarding(w), 'he guards below the lip').not.toBeNull();
      const tells = w.events('enemyTelegraph').length;
      for (let i = 0; i < 15 * 60; i++) hold(at(x, 1.3, 1));
      if (guarding(w) || L(w).pos.y < 0.5 || w.events('enemyTelegraph').length <= tells) bad.push(`x ${x.toFixed(2)}, ${s} s: guard ${L(w).view().guard}, feet ${L(w).pos.y.toFixed(2)} m, at (${L(w).pos.x.toFixed(1)}, ${L(w).pos.z.toFixed(1)}), swings ${w.events('enemyTelegraph').length - tells}`);
    }
    expect(bad).toEqual([]);
  });
  it('a player pacing across the edge of the remembered place does not make the guard flicker', () => {
    const bank = flatLevel([], [], (x, z) => Math.max(0, Math.min(1.3, 1.3 - 2 * (Math.max(Math.abs(x) - 8, Math.abs(z)) - 1.5))));
    const w = setupReal([spawn(900, at(0, 0, 6), Math.PI, {}, 'lieutenant')], at(0, 1.3, 1), bank, 0, { check: false, autoRespawn: false });
    const spot = () => (L(w) as unknown as { stepSpot: { at: Vec3 } }).stepSpot.at;
    let changes = 0;
    let was = '';
    const hold = (x: number) => {
      Object.assign(w.player.pos, at(x, 1.3, 1));
      Object.assign(w.player.vel, at(0, 0, 0));
      (w.player as unknown as { health: { hp: number; max: number } }).health.hp = 4;
      w.step();
      const g = String(L(w).view().guard);
      if (g !== was) changes++;
      was = g;
    };
    w.step();
    L(w).notice(w.ctx(), { ...w.player.pos }, 'group');
    for (let i = 0; i < 8 * 60; i++) hold(0);
    expect(guarding(w)).not.toBeNull();
    const x0 = spot().x;
    changes = 0;
    for (let i = 0; i < 6 * 60; i++) hold(x0 + (Math.floor(i / 30) % 2 === 1 ? 3.2 : 2.8));
    expect(changes, 'the guard went up or down').toBe(0);
  });
  // (0.25 m cells: a bank of 53 degrees is one here, on the 1 m cells of flatLevel its foot would be a ramp)
  const fine = (h: (x: number, z: number) => number) => ({ ...flatLevel(), terrain: terrainFromFn(-30, -30, 0.25, 241, 241, h) });
  it('what he believes he can walk up is what his legs do: banks of 30 to 70 degrees, straight on and slantwise', () => {
    const wrong: string[] = [];
    const said = { yes: 0, no: 0 };
    for (let deg = 30; deg <= 70; deg += 5)
      for (const top of [1.2, 1.5])
        for (const [x, deep] of [[0, 1], [1.5, 1], [3, 1], [0, 0], [1.5, 0], [0, -0.6]]) { // (`deep`: the edge is at z = 1.4)
          if (deg === 50) continue; // (the limit itself: either answer)
          const grade = Math.tan((deg * Math.PI) / 180);
          const w = setupReal([spawn(900, at(0, 0, 6), Math.PI, {}, 'lieutenant')], at(x, top, deep), fine((_x, z) => Math.max(0, Math.min(top, top - grade * (z - 1.4)))), 0, { check: false, autoRespawn: false });
          w.step();
          const goal = { ...w.player.pos };
          const says = (L(w) as unknown as { walksInto(c: unknown, a: Vec3, reach: number): boolean }).walksInto(w.ctx(), goal, 1);
          const body = { pos: { ...L(w).pos }, vel: at(0, 0, 0), radius: 0.35, height: 1.9 };
          let grounded = true;
          for (let i = 0; i < 4 * 60 && distXZ(body.pos, goal) > 1.5; i++) {
            const d = distXZ(body.pos, goal);
            body.vel = { x: ((goal.x - body.pos.x) / d) * 4, y: grounded ? -1 : body.vel.y - 0.4, z: ((goal.z - body.pos.z) / d) * 4 };
            grounded = w.sim.physics.moveAndCollide(body, 1 / 60, { wasGrounded: grounded, stepHeight: 0.35, snapDown: 0.3 }).grounded;
          }
          const does = distXZ(body.pos, goal) <= 1.55 && goal.y - body.pos.y <= 1;
          said[says ? 'yes' : 'no']++;
          // (within a hand of the height that decides, either answer)
          if (says !== does && Math.abs(goal.y - body.pos.y - 1) > 0.1) wrong.push(`${deg} deg, ${top} m, from ${x} m aside, ${(1.4 - deep).toFixed(1)} m behind the edge: he believes ${says}, his legs ${does} (${distXZ(body.pos, goal).toFixed(2)} m off, ${(goal.y - body.pos.y).toFixed(2)} m below)`);
        }
    expect(wrong).toEqual([]);
    expect(Math.min(said.yes, said.no), 'both answers occur').toBeGreaterThan(16);
  });
  it.each([1.2, 0.3])('a bank of 53 degrees, the player pacing %f m to and fro 1.2 m behind its edge: the guard is up within 2 s of his standing below, and stays up', (step) => {
    const grade = Math.tan((53 * Math.PI) / 180);
    const w = setupReal([spawn(900, at(0, 0, 6), Math.PI, {}, 'lieutenant')], at(0, 1.3, 0.2), fine((_x, z) => Math.max(0, Math.min(1.3, 1.3 - grade * (z - 1.4)))), 0, { check: false, autoRespawn: false });
    w.step();
    L(w).notice(w.ctx(), { ...w.player.pos }, 'group');
    let bare = 0;
    let up = false;
    let drops = 0;
    for (let i = 0; i < 20 * 60; i++) {
      // (1 m from the middle of his walk: across what used to be the edge of one approach)
      Object.assign(w.player.pos, at((step < 1 ? 0.85 : 0) + (Math.floor(i / 30) % 2 ? step : 0), 1.3, 0.2));
      Object.assign(w.player.vel, at(0, 0, 0));
      (w.player as unknown as { health: { hp: number; max: number } }).health.hp = 4;
      w.step();
      const guards = guarding(w) !== null && L(w).view().guard === 'deflect';
      if (!up && !guards && distXZ(L(w).pos, w.player.pos) < 3.5) bare++;
      if (up && !guards) drops++;
      up ||= guards;
    }
    expect(up).toBe(true);
    expect(bare / 60, 's below him without it').toBeLessThanOrEqual(2);
    expect(drops, 'steps on which it was down again').toBe(0);
  });
  it.each([0, 1])('a player 1.3 m up behind a strip of deep water, pacing %f m: it looks walkable and is not; the guard is up 1.5 s after he can get no nearer, and stays', (step) => {
    const shore = { ...fine((_x, z) => Math.max(0, Math.min(1.3, 1.3 - 0.84 * (z - 1)))), zones: [zone('deepWater', box3(-30, -2, 1.6, 30, 1.2, 2.6))] };
    const w = setupReal([spawn(900, at(0, 0, 7), Math.PI, {}, 'lieutenant')], at(0, 1.3, 0.8), shore, 0, { check: false, autoRespawn: false });
    w.step();
    L(w).notice(w.ctx(), { ...w.player.pos }, 'group');
    let bare = 0;
    let up = false;
    let drops = 0;
    let looked = false;
    for (let i = 0; i < 20 * 60; i++) {
      Object.assign(w.player.pos, at(Math.floor(i / 30) % 2 ? step : 0, 1.3, 0.8));
      Object.assign(w.player.vel, at(0, 0, 0));
      (w.player as unknown as { health: { hp: number; max: number } }).health.hp = 4;
      w.step();
      const guards = guarding(w) !== null && L(w).view().guard === 'deflect';
      const near = distXZ(L(w).pos, w.player.pos) < 3.5;
      if (near && !up) looked ||= (L(w) as unknown as { walksInto(c: unknown, a: Vec3, r: number): boolean }).walksInto(w.ctx(), { ...w.player.pos }, 1);
      if (!up && !guards && near) bare++;
      if (up && !guards) drops++;
      up ||= guards;
    }
    expect(looked, 'his look ahead takes it for a way (else this proves nothing)').toBe(true);
    expect(up).toBe(true);
    console.log(`[lieutenant] deep water, pacing ${step} m: guard up ${(bare / 60).toFixed(2)} s after he came within 3.5 m`);
    expect(bare / 60, 's within 3.5 m of him without it (he walks up for the first 0.8 of them)').toBeLessThanOrEqual(2.5);
    expect(drops).toBe(0);
  });
  it('his wait below starts from nothing once the player has walked away, not when he has hopped', () => {
    for (const away of [true, false]) {
      const w = setupReal([spawn(900, at(0, 0, 4), Math.PI, {}, 'lieutenant')], at(0, 1.3, 1), fine((_x, z) => (z < 1.4 ? 1.3 : 0)), 0, { check: false, autoRespawn: false });
      const l = L(w) as unknown as { belowT: number; belowAt: Vec3 | null };
      const hold = (p: Vec3, s: number) => {
        for (let i = 0; i < s * 60; i++) {
          Object.assign(w.player.pos, p);
          Object.assign(w.player.vel, at(0, 0, 0));
          (w.player as unknown as { health: { hp: number; max: number } }).health.hp = 4;
          w.step();
        }
      };
      w.step();
      L(w).notice(w.ctx(), { ...w.player.pos }, 'group');
      hold(at(0, 1.3, 1), 1);
      const had = l.belowT;
      expect(had).toBeGreaterThan(0.4);
      expect(had).toBeLessThan(1.4);
      if (away) {
        // (he runs down the bank, off across the flat and back up)
        for (let i = 1; i <= 120; i++) {
          const k = 1 - Math.abs(1 - i / 60);
          const q = at(6 * k, 0, 1 + 4 * k);
          hold(at(q.x, w.sim.physics.groundHeight(q.x, q.z, 3).y + 0.001, q.z), 1 / 60);
        }
        expect(l.belowAt ? l.belowT : 0, 'back on the bank').toBeLessThan(had - 0.2);
      } else {
        hold(at(1, 2.2, 1.2), 0.1);
        hold(at(0, 1.3, 1), 0.1);
        expect(l.belowT).toBeGreaterThan(had);
      }
    }
  });
  it('at a step up his men hold the line as long as he holds his place, 1.5 s, and leave it when he falls back', () => {
    const w = setupReal([spawn(900, at(0, 0, 4.2), Math.PI, {}, 'lieutenant'), spawn(901, at(2, 0, 5), Math.PI), spawn(902, at(-2, 0, 5), Math.PI)], at(0, 1.3, 1), fine((_x, z) => (z < 1.4 ? 1.3 : 0)), 0, { check: false, autoRespawn: false });
    const hold = () => {
      Object.assign(w.player.pos, at(0, 1.3, 1));
      Object.assign(w.player.vel, at(0, 0, 0));
      (w.player as unknown as { health: { hp: number; max: number } }).health.hp = 4;
      w.step();
    };
    w.step();
    L(w).notice(w.ctx(), { ...w.player.pos }, 'group');
    for (let i = 0; i < 6 * 60 && !guarding(w); i++) hold();
    expect(guarding(w)).not.toBeNull();
    let t = 0;
    for (; t < 3 * 60 && !L(w).besieged(); t++) {
      expect(L(w).view().guard, 'he guards all the while').toBe('deflect');
      hold();
    }
    expect(t / 60).toBeGreaterThan(1.3);
    expect(t / 60).toBeLessThan(1.7);
  });
  it('the player down on his level again: the guard is over, though a steep ridge lies between them', () => {
    // (the bank before him, and a ridge of 0.9 m from x = 1 on that his legs refuse)
    const ground = fine((x, z) => (z < 1.4 && x < 1 ? 1.3 : x > 1 && z > 3 && z < 3.6 ? 0.9 : 0));
    const w = setupReal([spawn(900, at(0, 0, 4.2), Math.PI, {}, 'lieutenant')], at(0, 1.3, 1), ground, 0, { check: false, autoRespawn: false });
    const hold = (p: Vec3) => {
      Object.assign(w.player.pos, p);
      Object.assign(w.player.vel, at(0, 0, 0));
      (w.player as unknown as { health: { hp: number; max: number } }).health.hp = 4;
      w.step();
    };
    w.step();
    L(w).notice(w.ctx(), { ...w.player.pos }, 'group');
    for (let i = 0; i < 8 * 60; i++) hold(at(0, 1.3, 1));
    expect(guarding(w)).not.toBeNull();
    const down = at(3, 0.001, 1.5);
    expect((L(w) as unknown as { walk(c: unknown, a: Vec3): boolean }).walk(w.ctx(), down), 'the straight way is barred').toBe(false);
    for (let i = 0; i < 30; i++) hold(down);
    expect(guarding(w)).toBeNull();
  });
  it('the remembered place is forgotten with the fight', () => {
    const bank = flatLevel([], [], (x, z) => Math.max(0, Math.min(1.3, 1.3 - 2 * (Math.max(Math.abs(x), Math.abs(z)) - 1.5))));
    const w = setupReal([spawn(900, at(0, 0, 4.2), Math.PI, {}, 'lieutenant')], at(0, 1.3, 1), bank, 0, { check: false, autoRespawn: false });
    const spot = () => (L(w) as unknown as { stepSpot: unknown }).stepSpot;
    w.step();
    L(w).notice(w.ctx(), { ...w.player.pos }, 'group');
    for (let i = 0; i < 4 * 60; i++) {
      Object.assign(w.player.pos, at(0, 1.3, 1));
      (w.player as unknown as { health: { hp: number; max: number } }).health.hp = 4;
      w.step();
    }
    expect(spot()).not.toBeNull();
    (w.player as unknown as { health: { hp: number } }).health.hp = 0; // (he dies)
    for (let i = 0; i < 2 * 60; i++) w.step();
    expect(L(w).awareness()).toBe('unaware');
    expect(spot()).toBeNull();
  });
  it('nothing begins until he has landed; then the fight goes on', () => {
    const w = perched();
    w.run(5);
    const tells = () => w.events('enemyTelegraph').length;
    expect(tells()).toBe(0);
    Object.assign(w.player.pos, at(0, 2.6, 3.2)); // he steps off
    let landed = -1;
    for (let i = 0; i < 10 * 60 && tells() === 0; i++) {
      w.step();
      if (landed < 0 && w.player.view().grounded && w.player.pos.y < 0.1) landed = i;
      if (landed < 0) expect(tells()).toBe(0);
    }
    expect(landed).toBeGreaterThan(0);
    expect(tells()).toBeGreaterThan(0);
    expect(guarding(w)).toBeNull();
  });
  it('a height he can walk up to is no perch: stairs, a hill', () => {
    const stairs = perched([0, 1, 2, 3, 4, 5].map((k) => solid(box3(2.25 + k * 1.5, 0, -1.5, 3.75 + k * 1.5, 2.55 - k * 0.45, 1.5))), 2.25);
    stairs.run(4);
    expect(L(stairs).stats.sieges).toBe(0);
    const hill = perched([], 1.5, (x, z) => Math.max(0, 3 - 0.466 * Math.max(0, Math.hypot(x, z) - 1)));
    hill.run(4);
    expect(L(hill).stats.sieges).toBe(0);
  });
  it('a player at the rim right above him is out of reach all the same, and stays so while he walks about up there', () => {
    const w = perched([], 3);
    let off = 0;
    for (let i = 0; i < 12 * 60; i++) {
      Object.assign(w.player.pos, at(2.5 * Math.sin(i / 90), 3, 2.5));
      w.step();
      if (i > 90 && L(w).view().guard !== 'deflect') off++;
    }
    expect(L(w).stats.sieges).toBe(1);
    expect(off).toBe(0);
  });
});

describe('his men', () => {
  for (const first of ['he', 'his men'] as const)
    it(`behind his raised guard nobody strikes: no man is in a swing while it is up (${first} updated first), not even one begun in the step it goes up`, () => {
      let struck = 0;
      for (let seed = 0; seed < 12; seed++) {
        const he = spawn(900, at(0, 0, 0), 0, {}, 'lieutenant');
        const men = [spawn(901 + seed * 10, at(-1.2 - seed * 0.1, 0, 0.4), 0), spawn(902 + seed * 10, at(1.2 + seed * 0.1, 0, 0.4), 0)];
        const w = setup(first === 'he' ? [he, ...men] : [...men, he], at(0, 0, 1.6), flatLevel(), Math.PI);
        w.step();
        for (const a of w.sim.actors) (a as unknown as { notice?(c: unknown, p: Vec3, r: string): void }).notice?.(w.ctx(), { ...w.player.pos }, 'group');
        const l = him(w);
        for (let i = 0; i < 20 * 60; i++) {
          Object.assign(w.player.pos, at(0, 0, 1.6));
          Object.assign(w.player.vel, at(0, 0, 0));
          (w.player as unknown as { health: { hp: number; max: number } }).health.hp = 5;
          w.step();
          for (const a of w.sim.actors) {
            const p = a as unknown as { id: number; action?: string };
            if (a.faction !== 'enemy' || p.id === 900 || (p.action !== 'windup' && p.action !== 'active')) continue;
            struck++;
            expect(l.view().guard, `seed ${seed}, t ${w.sim.time.toFixed(2)}, man ${p.id} ${p.action}`).toBe('open');
          }
        }
      }
      expect(struck).toBeGreaterThan(100); // (they do take their turns)
    });
  it('open the fight: he hangs back for its first 4 s, and a player who comes close meets the guard at once', () => {
    const far = stage(4.5, 2);
    let n = 0;
    while (n++ < 3.5 * 60) {
      far.step();
      expect(him(far.w).stats.guards).toBe(0);
    }
    expect(far.w.events('enemyTelegraph', (p) => p.enemyId === 900)).toHaveLength(0);
    const near = stage(1.8, 2);
    expect(near.until(() => him(near.w).view().guard === 'deflect', 1.5)).toBe(true);
  });
  it('no warning beside another among the three, none from them while he guards or reaps, and both get their turn', () => {
    const { w, step } = stage(1.6, 2);
    let two = 0;
    let broke = 0;
    let n = 0;
    const holds: boolean[] = [];
    for (let i = 0; i < 40 * 60; i++) {
      holds.push(him(w).holds());
      step();
      if (w.sim.actors.filter((a) => a.faction === 'enemy' && a.view().anim === 'windup').length > 1) two++;
      const e = w.events('enemyTelegraph');
      for (; n < e.length; n++) if (e[n].p.enemyId !== 900 && holds[holds.length - 1] && him(w).holds()) broke++;
    }
    expect(two).toBe(0);
    expect(broke).toBe(0);
    for (const id of [901, 902]) expect(w.events('enemyTelegraph', (p) => p.enemyId === id).length, `${id}`).toBeGreaterThan(1);
    expect(distXZ(him(w).pos, w.player.pos)).toBeLessThan(8);
  });
});
