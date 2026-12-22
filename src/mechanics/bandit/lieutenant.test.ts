// THE BANDIT LIEUTENANT: his guard, his reaping swing and his men's turns (the bars are measured in lieutenant.measure.test.ts).
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type HitInfo } from '../../core/contract';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { isBandit } from './bandit';
import { breaksGuard, isLieutenant, LIEUTENANT, type LieutenantActor } from './lieutenant';
import { at, flatLevel, setup, solid, spawn } from './testkit';

type W = ReturnType<typeof setup>;
type Peek = { guardUp: boolean; reaping: boolean; action: string; actionT: number; swings: number; rng: { chance(p: number): boolean } };
const him = (w: W) => w.sim.actors.find((a) => a.id === 900) as unknown as LieutenantActor & { pos: Vec3 };
const peek = (w: W) => him(w) as unknown as Peek;
/** Him alone (or with his two), alerted, the player held at `d` m in front of him. */
function stage(d = 2, men = 0, solids: Parameters<typeof flatLevel>[0] = []) {
  const w = setup([spawn(900, at(0, 0, 0), 0, {}, 'lieutenant'), ...[1, 2].slice(0, men).map((k) => spawn(900 + k, at(k === 1 ? -4 : 4, 0, -1), 0))], at(0, 0, d), flatLevel(solids), Math.PI);
  const hold = (p: Vec3 = at(0, 0, d)) => {
    Object.assign(w.player.pos, p);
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
  it('neither swing is begun with a wall between them, however near he stands', () => {
    // (the player walled in on all four sides: there is no way round to him)
    const { w, step } = stage(2.6, 0, [solid(box3(-1.5, 0, 1.2, 1.5, 3, 1.5)), solid(box3(-1.5, 0, 4, 1.5, 3, 4.3)), solid(box3(-1.8, 0, 1.2, -1.5, 3, 4.3)), solid(box3(1.5, 0, 1.2, 1.8, 3, 4.3))]);
    for (let i = 0; i < 15 * 60; i++) step();
    expect(him(w).stats.guards).toBeGreaterThan(0); // he stood at the wall, near enough
    expect(w.events('enemyTelegraph', (p) => p.enemyId === 900)).toHaveLength(0);
  });
});

describe('his men', () => {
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
