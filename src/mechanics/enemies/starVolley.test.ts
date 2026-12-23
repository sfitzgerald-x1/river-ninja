// STRUCK BY A STAR, THE RED MOVES: what the two readers of f93f6622 found (docs/mechanics/star-guard.md; ninja.ts, starRed.ts). A volley may not pin him, a
// parry stands still, a roll that is held up is over, a guard with a box goes on answering, and what a star did to him is no opening for the next.
import { afterEach, describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, distXZ, yawOf, type Vec3 } from '../../core/math';
import { arena, at, bladeSpawn, flatLevel, solid, type Arena } from '../archer/testkit';
import { setStandsBy } from '../shared/battle';
import { deliverHit, makeHit, type HitResultEx } from '../shared/damage';
import { COMBAT, NINJA, STAR } from '../shared/tuning';
import type { NinjaActor } from './index';
import { TACTICS } from './tactics';

const PI = Math.PI, T = { timeout: 600_000 }, ONE = COMBAT.shurikenDamage;
type Inner = { action: string; actionT: number; throwCooldown: number; vel: Vec3; heard: boolean; knockOff(ctx: unknown, stagger: boolean): void };
const inner = (a: NinjaActor): Inner => a as unknown as Inner;
const action = (a: NinjaActor): string => a.debug().action;
const evades = (a: NinjaActor): boolean => action(a) === 'starRoll' || action(a) === 'starParry';
const steps = (s: number): number => Math.round(s / FIXED_DT);
const pass = (w: Arena, s: number): void => {
  for (let k = steps(s); k > 0; k--) w.step();
};
function star(w: Arena, a: NinjaActor, from: Vec3 = w.player.motor.center(), more: { heavy?: boolean; damage?: number } = {}): HitResultEx {
  return deliverHit(w.ctx(), a, { ...makeHit(w.player, a, { kind: 'shuriken', damage: ONE, knockback: 2.5, lift: 0.2, poiseDamage: COMBAT.shurikenPoise, from, ...more }), thrownFrom: { ...from } });
}
const cut = (w: Arena, a: NinjaActor, heavy = false): HitResultEx => deliverHit(w.ctx(), a, makeHit(w.player, a, { kind: heavy ? 'heavy' : 'swipe', damage: 1, knockback: 3, heavy }));
function alerted(id: number, d: number, level: Level = flatLevel(), extra = {}): { w: Arena; a: NinjaActor } {
  const w = arena([bladeSpawn(id, at(0, 0, d), PI, extra)], at(0, 0, 0), { level });
  pass(w, 0.1);
  w.alertAll();
  inner(w.blades[0]).throwCooldown = 9;
  return { w, a: w.blades[0] };
}

const FORM = TACTICS.starChain;
afterEach(() => void (TACTICS.starChain = FORM));

describe('the move', () => {
  // GUARDS: `vel` set to 0 in beginEvasion where he has no roll (without it 0.7 m on, and over the lip)
  it('a red who parries in the middle of a run stands still, beside a lip too', T, () => {
    for (const lip of [false, true]) {
      const level = lip ? flatLevel([solid(box3(-6, 0, 3, 6, 3, 14))]) : flatLevel();
      const w = arena([bladeSpawn(6700, at(0, lip ? 3 : 0, lip ? 3.35 : 4), PI)], at(0, 0, lip ? 1.3 : 0.5), { level }), a = w.blades[0]; // (up there he is 3 m higher: within 4 m all the same)
      pass(w, 0.1);
      w.alertAll();
      a.starGuard.until = w.sim.time + STAR.guard;
      inner(a).vel = { x: 0, y: 0, z: -NINJA.chaseSpeed };
      const p0 = { ...a.pos };
      expect(star(w, a).deflected).toBe(true);
      expect(action(a)).toBe('starParry');
      while (evades(a)) w.step();
      expect(distXZ(a.pos, p0), lip ? 'at a lip' : 'on the flat').toBeLessThan(0.05);
      expect(a.pos.y, 'he is still up there').toBeGreaterThan(p0.y - 0.05);
    }
  });
  // GUARDS: `stuck` and `top` in rollStep (without both he makes up 1.3 m in one step)
  it('a roll that is held up for 0.25 s is over: what he missed is never made up in one step', T, () => {
    const { w, a } = alerted(6701, 12);
    a.starGuard.until = w.sim.time + STAR.guard;
    star(w, a);
    expect(action(a)).toBe('starRoll');
    const p0 = { ...a.pos }, top = ((PI / 2) * TACTICS.starRollMax) / TACTICS.starRollTime;
    let most = 0;
    for (let k = 0; evades(a) && k < 60; k++) {
      const b = { ...a.pos };
      w.step();
      most = Math.max(most, distXZ(a.pos, b));
      if (k < steps(0.25)) Object.assign(a.pos, { x: p0.x, z: p0.z });
    }
    expect(most).toBeLessThanOrEqual(top * FIXED_DT + 1e-6);
    expect(distXZ(a.pos, p0), 'and he does not go on').toBeLessThan(0.2);
  });
  // GUARDS: `heard` in beginEvasion (without it he rolls out of the reach of one who stands behind him)
  it('struck from behind and from afar, with the player beside him by now, he answers in place', T, () => {
    const w = arena([bladeSpawn(6702, at(0, 0, 8), 0)], at(0, 0, 0)), a = w.blades[0];
    pass(w, 0.1);
    const from = w.player.motor.center();
    expect(star(w, a, from).applied).toBe(true);
    // (he runs up while the star's flinch lasts)
    let n = 0;
    while (!evades(a) && n++ < 40) {
      Object.assign(w.player.pos, at(0, 0, 5.8));
      w.player.vel.z = 7;
      w.step(w.input(['forward']));
    }
    expect(a.debug().seen, 'he has not seen him').toBe(false);
    expect(action(a)).toBe('starParry');
  });
});

describe('what he goes on doing', () => {
  // GUARDS: the cap on a chain in evadeStar (without it his first warning comes after 2.3 and 2.9 s), replyToStars and starReply (without them 32 of his 40)
  it.each(['waits', 'through'] as const)('a volley of 3, 5 or 7 from 3 or 10 m, %s: he evades for 0.5 s in all, comes on, and strikes', T, (form) => {
    TACTICS.starChain = form;
    for (const d of [3, 10]) for (const n of [3, 5, 7]) for (let k = 0; k < 20; k++) {
      const { w, a } = alerted(6740 + k, d), name = `${n} from ${d} m, red ${k}`, hp = a.hp();
      pass(w, k * FIXED_DT);
      const t0 = w.sim.time;
      let warned = NaN, thrown = 0, evading = 0, most = 0;
      for (let s = 0; s < steps(4); s++) {
        if (thrown < n && s === steps(thrown * COMBAT.throwCooldown)) {
          star(w, a);
          thrown++;
        }
        w.step();
        evading = evades(a) ? evading + 1 : 0;
        most = Math.max(most, evading);
        if (Number.isNaN(warned) && action(a) === 'windup') warned = w.sim.time - t0;
        (w.player as unknown as { health: { heal(n: number): void } }).health.heal(99);
      }
      expect(most * FIXED_DT, `${name}: the longest evasion`).toBeLessThanOrEqual(STAR.evade + FIXED_DT);
      expect(warned, `${name}: his first warning`).toBeLessThanOrEqual(form === 'waits' ? Math.max(d === 3 ? 1.1 : 2.2, (n - 1) * COMBAT.throwCooldown + TACTICS.starHold + 0.25) : d === 3 ? 1.1 : 2.2);
      expect(hp - a.hp(), `${name}: damage`).toBeLessThanOrEqual(form === 'waits' ? ONE : 2 * ONE);
      expect(w.events('hit', (p) => p.targetId === w.player.id).length, `${name}: and it hits`).toBeGreaterThan(0);
    }
  });
  // GUARDS: the time of the move he chooses in evadeStar, not a parry's (without it 0.58 s: Sol on 6e6032f2)
  it('the player steps back or comes up in the middle of a volley: parry and roll together last 0.5 s at most', T, () => {
    const all: number[] = [];
    for (const [first, then] of [[3, 7], [7, 3]]) for (let gap = 1; gap <= 30; gap++) {
      const { w, a } = alerted(6750, first);
      a.starGuard.until = w.sim.time + STAR.guard;
      expect(star(w, a).deflected).toBe(true);
      expect(action(a)).toBe(first < STAR.near ? 'starParry' : 'starRoll');
      let on = 0, most = 0;
      for (let s = 0; s < 60; s++) {
        if (s === gap) Object.assign(w.player.pos, at(0, 0, a.pos.z - then));
        if (s === gap || s === gap + 18) star(w, a);
        w.step();
        on = evades(a) ? on + 1 : 0;
        most = Math.max(most, on);
      }
      all.push(most * FIXED_DT);
      expect(most * FIXED_DT, `from ${first} to ${then} m after ${gap} steps`).toBeLessThanOrEqual(STAR.evade + FIXED_DT + 1e-9);
    }
    console.log(`[star volley] stepping back or up: the longest evasion ${Math.max(...all).toFixed(3)} s`);
  });
  // GUARDS: the clock of the last star in myTurn (by the evasion's end he waits 0.75 s; a star that only sparked off him as he reeled was not counted: 0.07 s)
  it('he waits 0.4 s after the last star, evaded or only sparked off him, and always the same', T, () => {
    const waits: number[] = [];
    for (const heavy of [false, true]) for (const last of heavy ? [0.3, 0.4, 0.55] : [0.3, 0.6, 0.9, 1.5]) for (let k = 0; k < 5; k++) {
      const { w, a } = alerted(6760 + k, 2.2);
      pass(w, k * FIXED_DT);
      star(w, a, undefined, { heavy });
      expect(action(a)).toBe(heavy ? 'stagger' : 'hurt');
      const t0 = w.sim.time;
      for (let s = 1; s <= steps(last); s++) {
        w.step();
        if (s === steps(last) || s % 18 === 0) expect(star(w, a).deflected).toBe(true);
      }
      expect(w.sim.time - t0).toBeCloseTo(last, 6);
      let s = 0;
      while (action(a) !== 'windup' && s++ < 120) w.step();
      waits.push(s * FIXED_DT);
    }
    console.log(`[star volley] his warning after the last star: ${waits.map((t) => t.toFixed(2)).join(' ')}`);
    expect(Math.min(...waits)).toBeGreaterThanOrEqual(TACTICS.starHold - 1e-6);
    expect(Math.max(...waits)).toBeLessThanOrEqual(TACTICS.starHold + 0.05);
  });
  // GUARDS: starReply only out of a volley: rule 4 holds for every other attack
  it('in an attack that no volley came before, every star lands', T, () => {
    const { w, a } = alerted(6770, 2.2);
    for (let k = 0; k < steps(5) && action(a) !== 'windup'; k++) w.step();
    expect(action(a)).toBe('windup');
    pass(w, NINJA.slashTelegraph * 0.8); // (past where a light hit still breaks it off)
    expect([star(w, a).applied, star(w, a).applied, star(w, a).applied]).toEqual([true, true, true]);
  });
  // GUARDS: guardHurtAt / guardOut in evadeStar (without them he throws back for 3 s and forgets the player after 12)
  it('a guard with a box answers one who throws at him from outside it, for as long as he throws', T, () => {
    const { w, a } = alerted(6710, 0, flatLevel(), { guardBox: box3(-2, 0, -2, 2, 3, 2) });
    Object.assign(w.player.pos, at(0, 0, -12));
    inner(a).throwCooldown = 0;
    const heal = (): void => void ((w.player as unknown as { health: { heal(n: number): void } }).health.heal(99), a.health.heal(99));
    const said: string[] = [];
    for (let k = 0; k < steps(20); k++) {
      if (k % steps(2.5) === 0) star(w, a);
      w.step();
      heal();
      said.push(a.debug().awareness);
    }
    const t0 = w.sim.time - 20, back = w.events('enemyTelegraph', (p) => p.enemyId === a.id && p.kind === 'throw').map((e) => e.time - t0);
    console.log(`[star volley] boxed: throws back at ${back.map((t) => t.toFixed(1)).join(' ')}`);
    expect(back.filter((t) => t > 5).length, 'he throws back after the first 5 s too').toBeGreaterThanOrEqual(2);
    expect(said.slice(steps(1)).every((s) => s === 'alert'), 'and never forgets him').toBe(true);
  });
});

describe('the event says how each star was turned away, as it happens (`deflect.by`; Sol f73a3334 on the drawing)', () => {
  const said = (w: Arena) => w.events('deflect').map((e) => [e.p.kind, e.p.guard, e.p.by]);
  // GUARDS: `by` in shared/damage.ts deliverHit, and evadesStar's answer
  it('a roll from afar, a parry up close, also when a cut ends it in the same step; what slides off him in a volley or as he reels: his guard', () => {
    const far = alerted(6790, 10);
    far.a.starGuard.until = far.w.sim.time + STAR.guard;
    star(far.w, far.a);
    expect(said(far.w)).toEqual([['shuriken', true, 'roll']]);
    const close = alerted(6791, 3);
    close.a.starGuard.until = close.w.sim.time + STAR.guard;
    star(close.w, close.a);
    expect(cut(close.w, close.a).applied).toBe(true);
    expect(close.a.view().starEvade, 'the pose is gone before the next picture').toBeUndefined();
    expect(said(close.w)).toEqual([['shuriken', true, 'parry']]);
    const volley = alerted(6792, 3);
    star(volley.w, volley.a);
    for (let k = 0; k < 5; k++) {
      pass(volley.w, COMBAT.throwCooldown);
      star(volley.w, volley.a);
    }
    const kinds = said(volley.w).map((q) => q[2]);
    expect(kinds[0]).toBe('parry');
    expect(kinds.at(-1), 'past the 0.5 s').toBe('guard');
    const reels = alerted(6793, 10);
    star(reels.w, reels.a, undefined, { heavy: true });
    pass(reels.w, 0.1);
    star(reels.w, reels.a);
    expect(action(reels.a)).toBe('stagger');
    expect(said(reels.w)).toEqual([['shuriken', true, 'guard']]);
  });
  it("one who stands by, and a battle's edge: a guard, but no move of his", () => {
    const level: Level = { ...flatLevel(), battles: [{ groupId: 1, gap: 0.4, ground: [box3(-10, 0, 2, 10, 0, 14)] }] };
    const { w, a } = alerted(6794, 8, level);
    a.starGuard.until = w.sim.time + STAR.guard;
    expect(star(w, a), 'he throws from outside the ground').toMatchObject({ applied: false });
    setStandsBy(w.sim.physics, a.id, true);
    Object.assign(w.player.pos, at(0, 0, 4));
    star(w, a);
    expect(said(w)).toEqual([['shuriken', true, undefined], ['shuriken', true, undefined]]);
  });
});

describe('what a star did to him is no opening for the next (the Lead, 4437e42c)', () => {
  // GUARDS: starMade in receiveHit / starBusy
  it('staggered by a heavy star, the next ones spark; staggered by the sword, a star lands', T, () => {
    const { w, a } = alerted(6720, 10);
    star(w, a, undefined, { heavy: true });
    expect(action(a)).toBe('stagger');
    for (let k = 0; k < 3; k++) {
      pass(w, 0.1);
      expect(action(a)).toBe('stagger');
      expect(star(w, a), `star ${k + 2}`).toMatchObject({ applied: false, deflected: true });
    }
    expect(action(a), 'and it runs on').toBe('stagger');
    // (the second one was reeling from a star when the sword struck him: from then on it is the sword's doing)
    for (const before of [false, true]) {
      const b = alerted(before ? 6723 : 6721, 10);
      b.a.starGuard.until = b.w.sim.time + STAR.guard;
      if (before) {
        b.a.starGuard.until = -Infinity;
        star(b.w, b.a, undefined, { heavy: true });
        pass(b.w, 0.1);
        expect(action(b.a)).toBe('stagger');
      }
      cut(b.w, b.a, true);
      pass(b.w, STAR.afterSword + 0.03); // (past the 0.5 s in which every star lands)
      expect(action(b.a), 'the premise').toBe('stagger');
      expect(star(b.w, b.a).applied, before ? 'star, sword, star' : 'sword, star').toBe(true);
    }
  });
  it('knocked off a wall by one, he takes no other on his way down', T, () => {
    const { w, a } = alerted(6722, 10);
    star(w, a);
    a.pos.y = 4;
    inner(a).knockOff(w.ctx(), true); // (what receiveHit does with a climber)
    pass(w, 0.1);
    expect(action(a)).toBe('fall');
    expect(star(w, a)).toMatchObject({ applied: false, deflected: true });
  });
  // GUARDS: the 1 for a lurker in receiveHit: 16 + 8, then sparks, at any pace
  it('found in his hide and struck there: one more lands while he rises, in Berserk too, and he lives', T, () => {
    for (const every of [COMBAT.throwCooldown, COMBAT.throwCooldown / 2]) for (const n of [3, 7]) {
      const w = arena([bladeSpawn(6730, at(0, 0, 6), 0, { ambush: { at: at(40, 0, 40), radius: 3 } })], at(0, 0, 0)), a = w.blades[0], hp = a.hp();
      pass(w, 0.1);
      expect(a.inAmbush()).toBe(true);
      star(w, a, undefined, { damage: ONE * COMBAT.shurikenSneakMul });
      expect(a.ambushPhase()).toBe('rise');
      for (let k = 1; k < n; k++) {
        pass(w, every);
        star(w, a);
      }
      expect(hp - a.hp(), `${n} stars, one every ${every} s`).toBe(ONE * COMBAT.shurikenSneakMul + ONE);
      expect(a.alive()).toBe(true);
    }
  });
  it('the same with the real player and real throws, at his own pace and in Berserk, 20 of 20', T, () => {
    for (const berserk of [false, true]) for (const n of [3, 7]) {
      const lost = Array.from({ length: 20 }, (_, k) => {
        const w = arena([bladeSpawn(6780 + k, at(0, 0, 5 + k * 0.25), 0, { ambush: { at: at(40, 0, 40), radius: 3 } })], at(0, 0, 0)), a = w.blades[0], hp = a.hp();
        if (berserk) w.kit.combat.grantAbility!('berserk');
        w.kit.combat.setShurikenMax(n, false);
        pass(w, 0.1);
        const thrown = (): number => w.events('throw', (p) => p.ownerId === w.player.id).length;
        const look = (pressed: Parameters<Arena['input']>[1]) => {
          const c = w.player.motor.center(), v = { x: a.pos.x - c.x, y: a.pos.y + 1 - c.y, z: a.pos.z - c.z }, l = Math.hypot(v.x, v.y, v.z) || 1;
          w.setCamera(yawOf(v));
          const i = w.input([], pressed);
          i.cameraPos = { ...c };
          i.aimDir = { x: v.x / l, y: v.y / l, z: v.z / l };
          return i;
        };
        w.step(look(berserk ? ['ability1'] : []));
        for (let s = 0; s < steps(6) && thrown() < n; s++) w.step(look(['throw']));
        for (let s = 0; s < steps(1); s++) w.step(look([]));
        expect(thrown(), 'all were thrown').toBe(n);
        expect(w.events('abilityUsed').length, 'Berserk').toBe(berserk ? 1 : 0);
        expect(a.alive(), `red ${k}, ${n} stars${berserk ? ' in Berserk' : ''}: he lives`).toBe(true);
        return hp - a.hp();
      });
      console.log(`[star volley] ambusher, ${n} real stars${berserk ? ' in Berserk' : ''}: lost ${lost.join(' ')}`);
      expect(Math.max(...lost)).toBeLessThanOrEqual(ONE * COMBAT.shurikenSneakMul + ONE);
      expect(Math.min(...lost), 'the first one hit him').toBeGreaterThanOrEqual(ONE * COMBAT.shurikenSneakMul);
    }
  });
});
