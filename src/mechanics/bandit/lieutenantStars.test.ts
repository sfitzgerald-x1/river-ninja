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

  it('the very first star lands on him, aware of the player or not, and costs him health (the shared rule once met a method of his by the name of its own optional question)', () => {
    for (const z of [6, 14, 30]) {
      const s = stage(at(0, 0, z), 0), hp = s.he.hp();
      s.step();
      expect(s.star(), `from ${z} m`).toMatchObject({ applied: true, damage: 8 });
      expect(s.he.hp()).toBe(hp - 8);
    }
    const w = setup([spawn(900, at(0, 0, 0), Math.PI, {}, 'lieutenant')], at(0, 0, 14), field(), 0, { check: false }), he = w.bandits()[0], hp = he.hp();
    w.step();
    expect(he.awareness()).toBe('unaware');
    expect(deliverHit(w.ctx(), he, { ...makeHit(w.player, he, { kind: 'shuriken', damage: 8, knockback: 2.5 }), thrownFrom: at(0, 1.4, 14) } as never).applied).toBe(true);
    expect(he.hp()).toBeLessThan(hp);
  });

  it('nobody is killed by stars alone: 32 health, then they glance off his guard, until the player\'s sword has cut him; a blow of his on the player frees nothing', () => {
    for (const by of ['nothing', 'his blow', 'the sword', 'whole again'] as const) {
      const q = at(0, 0, 14), s = stage(q, 1);
      const hold = (n: number) => { for (let i = 0; i < n; i++) { Object.assign(s.he.pos, at(0, 0, 0)); Object.assign(s.men[0].pos, at(-8, 0, -14)); s.step(); } };
      // (a star every 3.2 s: each just after his guard has come down)
      const row = (n: number) => Array.from({ length: n }, () => { hold(192); return s.star(); });
      const hp = s.he.hp(), first = row(8), sparks = s.w.events('deflect', (e) => e.targetId === s.he.id).length;
      expect(first.map((r) => r.applied), by).toEqual([true, true, true, true, false, false, false, false]);
      expect(hp - s.he.hp()).toBe(32);
      expect(sparks).toBe(4);
      expect(s.he.view().starEvade?.kind).toBe('guard');
      expect(s.he.view().guard === 'deflect' || (s.step(), Object.assign(s.he.pos, at(0, 0, 0)), s.he.view().guard === 'deflect'), 'his guard is up').toBe(true);
      if (by === 'his blow') {
        s.p.health.invuln = 0;
        expect(deliverHit(s.w.ctx(), s.w.player, makeHit(s.he, s.w.player, { kind: 'enemySlash', damage: 1, knockback: 0 })).applied).toBe(true);
      }
      if (by === 'the sword') {
        Object.assign(s.p.pos, at(0, 0, -1.4));
        expect(deliverHit(s.w.ctx(), s.he, makeHit(s.w.player, s.he, { kind: 'swipe', damage: 6, knockback: 0 })).applied).toBe(true);
      }
      if (by === 'whole again') s.he.health.reset();
      expect(row(5).map((r) => r.applied), by).toEqual(by === 'nothing' || by === 'his blow' ? [false, false, false, false, false] : [true, true, true, true, false]);
    }
  });

  it('the spark says that only the sword helps now exactly when the limit turns a star, never on an ordinary guarded one, and not after a cut', () => {
    const s = stage(at(0, 0, 14), 0);
    const hold = (n: number) => { for (let i = 0; i < n; i++) { Object.assign(s.he.pos, at(0, 0, 0)); s.step(); } };
    const sparks = () => s.w.events('deflect', (e) => e.targetId === s.he.id).map((e) => e.p);
    const flags = () => sparks().map((p) => p.swordOnly === true);
    // (each star that lands is followed after 1 s by one that meets his guard)
    for (let k = 0; k < 4; k++) {
      hold(192);
      expect(s.star().applied, `star ${k + 1}`).toBe(true);
      hold(60);
      expect(s.star().applied).toBe(false);
    }
    // (after the fourth the limit is reached: from then on it says so, though the guard of 3 s is up as well)
    expect(flags(), 'an ordinary guard, and the limit').toEqual([false, false, false, true]);
    hold(192);
    expect(s.star().applied).toBe(false);
    expect(flags(), 'the limit').toEqual([false, false, false, true, true]);
    Object.assign(s.p.pos, at(0, 0, -1.4));
    expect(deliverHit(s.w.ctx(), s.he, makeHit(s.w.player, s.he, { kind: 'swipe', damage: 6, knockback: 0 })).applied).toBe(true);
    hold(192);
    expect(s.star().applied, 'after the cut').toBe(true);
    hold(60);
    expect(s.star().applied).toBe(false);
    expect(flags().slice(5), 'an ordinary guard again').toEqual([false]);
    // (the same stroke for all of them: the renderer picks it by `by`)
    expect(sparks().map((p) => p.by)).toEqual(Array(6).fill('guard'));
  });

  it('the player never cuts and throws every 2.5 s, in the fight or always 8 m ahead of him: the first star the limit turns says so, within 10 s of the limit at the latest', () => {
    const gaps: number[] = [];
    for (let k = 0; k < 6; k++) {
      // (even runs: he stands 5 m off and is fought, into the lieutenant's own blows a star lands. Odd ones: he never lets him near, and throws one every 3.2 s, just after
      //  his guard of 3 s, until the limit is reached, then as fast as they come back: that guard never comes down any more)
      const q = at(k - 3, 0, 5), s = stage(q, k % 3), ahead = () => {
        const a = Math.atan2(s.he.pos.x, s.he.pos.z + 25) + 0.3, x = 25 * Math.sin(a) - s.he.pos.x, z = 25 * Math.cos(a) - 25 - s.he.pos.z, l = Math.hypot(x, z) || 1;
        return at(s.he.pos.x + (x / l) * 8, 0, s.he.pos.z + (z / l) * 8);
      };
      let taken = 0, spentAt = Infinity, toldAt = Infinity, next = k % 2 ? 60 : 20 * k;
      for (let i = 0; i < 180 * 60 && toldAt === Infinity; i++) {
        if (i === next) {
          taken += s.star().damage;
          next += k % 2 && taken < LIEUTENANT.stars.most ? 192 : 150;
        }
        if (taken >= LIEUTENANT.stars.most && spentAt === Infinity) spentAt = i / 60;
        if (s.w.events('deflect', (e) => e.targetId === s.he.id && e.swordOnly === true).length) toldAt = i / 60;
        s.step(k % 2 ? ahead() : q);
      }
      expect(spentAt, `run ${k}: the limit is reached`).toBeLessThan(170);
      gaps.push(toldAt - spentAt);
    }
    console.log(`[hint] a star every 2.5 s, no cut: told ${gaps.map((g) => g.toFixed(1)).join(' ')} s after the limit was reached`);
    for (const g of gaps) expect(g).toBeLessThanOrEqual(10);
  });

  it('six stars in a row that do nothing to him, though his limit is not reached: the sixth says so, none before it; a cut of the sword and a star that lands start the count again', () => {
    // (a player who always keeps 8 m ahead and throws every 2.5 s: the first lands, his guard of 3 s never comes down again)
    const run = (cutAfter: number, pauseAfter = -1) => {
      const s = stage(at(0, 0, 8), 1), told: number[] = [], landed: number[] = [];
      let n = 0, next = 60;
      for (let i = 0; i < 60 * 60; i++) {
        const a = Math.atan2(s.he.pos.x, s.he.pos.z + 25) + 0.3, x = 25 * Math.sin(a) - s.he.pos.x, z = 25 * Math.cos(a) - 25 - s.he.pos.z, l = Math.hypot(x, z) || 1;
        if (i === next) {
          next += 150;
          const had = s.w.events('deflect', (e) => e.targetId === s.he.id && e.swordOnly === true).length, r = s.star();
          n = r.applied ? 0 : n + 1;
          if (r.applied) landed.push(i);
          // (he waits until the guard of 3 s has come down: the next one lands)
          if (n === pauseAfter) {
            next += 60;
            pauseAfter = -1;
          }
          if (s.w.events('deflect', (e) => e.targetId === s.he.id && e.swordOnly === true).length > had) told.push(n);
          if (n === cutAfter && !told.length) {
            Object.assign(s.p.pos, s.he.pos);
            s.p.pos.z -= 1.4;
            if (deliverHit(s.w.ctx(), s.he, { ...makeHit(s.w.player, s.he, { kind: 'heavy', damage: 1, knockback: 0 }), heavy: true } as never).applied) n = 0;
            cutAfter = -1;
          }
        }
        s.step(at(s.he.pos.x + (x / l) * 8, 0, s.he.pos.z + (z / l) * 8));
      }
      return { told, landed: landed.length, taken: LIEUTENANT.hp - s.he.hp() };
    };
    const plain = run(-1), cut = run(4), pause = run(-1, 4);
    console.log(`[useless] told at useless star ${plain.told[0]} (${plain.told.length} times in 60 s, ${plain.taken} health lost by stars); with a cut after the fourth, at ${cut.told[0]} counted from it; with one that lands after the fourth, at ${pause.told[0]} (${pause.landed} landed)`);
    expect(plain.told[0]).toBe(6);
    expect(plain.taken).toBeLessThan(LIEUTENANT.stars.most);
    expect(cut.told[0]).toBe(6);
    expect(pause.landed, 'the one after his pause landed').toBe(plain.landed + 1);
    expect(pause.told[0]).toBe(6);
  });

  it('the hint changes nothing in the fight: the same minute, step for step, with it and without; and the sixth star is still judged far or near by the shared rule', () => {
    const S = LIEUTENANT.stars as { useless: number }, was = S.useless;
    const minute = (useless: number) => {
      S.useless = useless;
      try {
        const s = stage(at(0, 0, 8), 2), trace: string[] = [];
        for (let i = 0; i < 60 * 60; i++) {
          if (i >= 60 && i % 150 === 60) s.star();
          s.step(at(8 * Math.sin(i / 200) + s.he.pos.x, 0, 8 * Math.cos(i / 200) + s.he.pos.z));
          trace.push([s.he, ...s.men].map((b) => `${b.pos.x.toFixed(6)} ${b.pos.z.toFixed(6)} ${b.hp()}`).join('|'));
        }
        return { trace, told: s.w.events('deflect', (e) => e.targetId === s.he.id && e.swordOnly === true).length };
      } finally {
        S.useless = was;
      }
    };
    const on = minute(was), off = minute(Infinity);
    expect([on.told > 0, off.told]).toEqual([true, 0]);
    expect(on.trace).toEqual(off.trace);
    // (the review's place: 3.873 m off and 1.95 m over his feet, just outside STAR.near by the middle of his body, just inside it by his feet + 1 m)
    const sixth = (useless: number) => {
      S.useless = useless;
      try {
        const s = stage(at(0, 0, 12), 0);
        s.star();
        for (let i = 0; i < 5; i++) s.star();
        const r = s.star({ x: s.he.pos.x, y: s.he.pos.y + 1.95 - 1.4, z: s.he.pos.z + 3.873 } as Vec3);
        return [r.applied, (s.he as unknown as { starFar: boolean }).starFar];
      } finally {
        S.useless = was;
      }
    };
    expect(sixth(was)).toEqual(sixth(Infinity));
    expect(sixth(was)).toEqual([false, true]);
  });

  it('told exactly once of each star that did nothing, by each way one can be turned; never of one that lands, one that is not the player\'s, or a stroke of the sword', () => {
    const told = (s: ReturnType<typeof stage>, act: () => unknown) => {
      const he = s.he as unknown as { starWasted(): boolean }, real = he.starWasted.bind(s.he);
      let n = 0;
      he.starWasted = () => (n++, real());
      act();
      delete (he as Partial<typeof he>).starWasted;
      return n;
    };
    // his guard of 3 s
    const a = stage(at(0, 0, 12), 1);
    expect([told(a, () => expect(a.star().applied).toBe(true)), told(a, () => expect(a.star().deflected).toBe(true))]).toEqual([0, 1]);
    // not the player's
    expect(told(a, () => { for (const kind of ['shuriken', 'enemyShuriken'] as const) deliverHit(a.w.ctx(), a.he, makeHit(a.men[0] as never, a.he, { kind, damage: 8, knockback: 2.5 })); })).toBe(0);
    // staggered by a star, he only sparks
    const b = stage(at(0, 0, 8), 0);
    deliverHit(b.w.ctx(), b.he, { ...makeHit(b.w.player, b.he, { kind: 'shuriken', damage: 8, knockback: 2.5 }), heavy: true, thrownFrom: at(0, 1.4, 8) } as never);
    b.step();
    expect((b.he as unknown as { starBusy(c: unknown): unknown }).starBusy(b.w.ctx())).toBe('star');
    expect(told(b, () => expect(b.star().deflected).toBe(true))).toBe(1);
    // his guard against the sword, up without any star: receiveHit turns it; a swipe it turns is no star
    const c = stage(at(0, 0, 2.2), 0);
    for (let i = 0; i < 20 * 60 && c.he.view().guard !== 'deflect'; i++) c.step();
    expect(c.he.view().guard).toBe('deflect');
    expect(told(c, () => expect(c.star().deflected).toBe(true))).toBe(1);
    expect(told(c, () => expect(deliverHit(c.w.ctx(), c.he, makeHit(c.w.player, c.he, { kind: 'swipe', damage: 10, knockback: 3 })).deflected).toBe(true))).toBe(0);
    // his limit
    const d = stage(at(0, 0, 12), 0);
    expect(d.star().applied).toBe(true);
    (d.he as unknown as { starsTaken: number }).starsTaken = LIEUTENANT.stars.most;
    expect(told(d, () => expect(d.star().deflected).toBe(true))).toBe(1);
    expect(d.w.events('deflect', (e) => e.targetId === d.he.id && e.swordOnly === true)).toHaveLength(1);
    // a stroke that lands, from behind
    const e = stage(at(0, 0, 12), 0);
    Object.assign(e.p.pos, at(e.he.pos.x, 0, e.he.pos.z - 1.4));
    expect(told(e, () => expect(deliverHit(e.w.ctx(), e.he, makeHit(e.w.player, e.he, { kind: 'swipe', damage: 10, knockback: 3 })).applied).toBe(true))).toBe(0);
  });

  it('by each way a star is wasted, the sixth sparks as the five before it: `swordOnly` is only added (and off his limit it is on them all)', () => {
    const six = (s: ReturnType<typeof stage>) => {
      for (let i = 0; i < 6; i++) expect(s.star().deflected).toBe(true);
      return s.w.events('deflect', (e) => e.targetId === s.he.id).slice(-6).map((e) => { const { pos: _, dir: __, ...rest } = e.p as Record<string, unknown>; return rest; });
    };
    const ways: Record<string, () => ReturnType<typeof stage>> = {
      'his guard of 3 s': () => { const s = stage(at(0, 0, 12), 0); expect(s.star().applied).toBe(true); return s; },
      'staggered by a star': () => {
        const s = stage(at(0, 0, 8), 0);
        deliverHit(s.w.ctx(), s.he, { ...makeHit(s.w.player, s.he, { kind: 'shuriken', damage: 8, knockback: 2.5 }), heavy: true, thrownFrom: at(0, 1.4, 8) } as never);
        s.step();
        expect((s.he as unknown as { starBusy(c: unknown): unknown }).starBusy(s.w.ctx())).toBe('star');
        return s;
      },
      'his guard against the sword': () => { const s = stage(at(0, 0, 2.2), 0); for (let i = 0; i < 20 * 60 && s.he.view().guard !== 'deflect'; i++) s.step(); expect(s.he.view().guard).toBe('deflect'); return s; },
      'his limit': () => { const s = stage(at(0, 0, 12), 0); expect(s.star().applied).toBe(true); (s.he as unknown as { starsTaken: number }).starsTaken = LIEUTENANT.stars.most; return s; },
    };
    for (const [name, begin] of Object.entries(ways)) {
      const all = six(begin()), limit = name === 'his limit';
      expect(all[0].by, name).toBe(name === 'his guard against the sword' ? undefined : 'guard');
      expect(all[0].swordOnly, name).toBe(limit ? true : undefined);
      for (const e of all.slice(1, 5)) expect(e, name).toEqual(all[0]);
      expect(all[5], name).toEqual(limit ? all[0] : { ...all[0], swordOnly: true });
    }
  });

  it('a heavy star has staggered him: the ones that only spark off him then count too, and the sixth says so', () => {
    const s = stage(at(0, 0, 8), 0), told: number[] = [];
    const first = deliverHit(s.w.ctx(), s.he, { ...makeHit(s.w.player, s.he, { kind: 'shuriken', damage: 8, knockback: 2.5 }), heavy: true, thrownFrom: at(0, 1.4, 8) } as never);
    expect(first.applied).toBe(true);
    s.step();
    for (let i = 1; i <= 7; i++) {
      expect((s.he as unknown as { starBusy(c: unknown): unknown }).starBusy(s.w.ctx()), 'staggered by a star').toBe('star');
      expect(s.star().applied).toBe(false);
      if (s.w.events('deflect', (e) => e.targetId === s.he.id && e.swordOnly === true).length > told.length) told.push(i);
    }
    expect(told).toEqual([6, 7]);
  });

  it('only a hit of the player\'s sword that hurts him frees the next 32: not one without damage, not fire, not a thrown one', () => {
    for (const [name, extra, frees] of [['a swipe of 6', { kind: 'swipe', damage: 6 }, true], ['a swipe of 0', { kind: 'swipe', damage: 0 }, false], ['fire', { kind: 'fire', damage: 6 }, false], ['a thrown swipe', { kind: 'swipe', damage: 6, thrown: true }, false]] as const) {
      const s = stage(at(0, 0, 14), 0);
      const hold = (n: number) => { for (let i = 0; i < n; i++) { Object.assign(s.he.pos, at(0, 0, 0)); s.step(); } };
      for (let k = 0; k < 4; k++) { hold(192); expect(s.star().applied).toBe(true); }
      hold(192);
      Object.assign(s.p.pos, at(0, 0, -1.4));
      deliverHit(s.w.ctx(), s.he, { ...makeHit(s.w.player, s.he, { kind: 'swipe', damage: 6, knockback: 0 }), ...extra } as never);
      hold(192);
      expect(s.star().applied, name).toBe(frees);
    }
  });

  it.each([8, 6])('one who runs ahead of him at his gap, %s m, for 60 s, a star as often as they come back: it costs him 32 at most', (gap) => {
    const s = stage(at(0, 0, gap), 0, { post: 20, gap });
    const hp = s.he.hp();
    let turns = 0, was = false, landed = 0, glanced = 0;
    for (let i = 0; i < 60 * 60 && s.he.alive(); i++) {
      const home = (s.he as unknown as { goingHome: boolean }).goingHome;
      if (home && !was) turns++;
      was = home;
      if (i % 150 === 0) s.star().applied ? landed++ : glanced++;
      // (round a circle of 25 m, 0.4 m to either side of the gap before him)
      const r = gap + 0.4 * Math.sin((2 * Math.PI * i) / 180), a = Math.atan2(s.he.pos.x, s.he.pos.z + 25) + 0.3;
      const to = { x: 25 * Math.sin(a) - s.he.pos.x, z: 25 * Math.cos(a) - 25 - s.he.pos.z }, l = Math.hypot(to.x, to.z) || 1;
      s.step(at(s.he.pos.x + (to.x / l) * r, 0, s.he.pos.z + (to.z / l) * r));
    }
    console.log(`[line] 60 s at ${gap - 0.4} to ${gap + 0.4} m: he turns round ${turns} times; ${landed} stars landed, ${glanced} glanced off, ${hp - s.he.hp()} health lost, ${s.w.events('enemyTelegraph').length} attacks begun`);
    expect(s.he.alive()).toBe(true);
    expect(hp - s.he.hp()).toBeLessThanOrEqual(32);
    expect(landed + glanced).toBeGreaterThan(20);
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
