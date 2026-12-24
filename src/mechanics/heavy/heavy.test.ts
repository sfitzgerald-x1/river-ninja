// Heavy samurai: attacks (telegraphs, volumes, damage, answers, recoveries), armour and poise, the anti-spam shove,
// assassination, leash / overhead rules, squads at a gate, determinism and cost. StubPlayer unless noted (real kit where
// the feel matters: poise maths, dodges).
import { HEAVY_V2 } from './heavy';
import { describe, expect, it } from 'vitest';
import type { HitInfo } from '../../core/contract';
import { FIXED_DT, GRAVITY } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, distXZ } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { deliverHit, makeHit } from '../shared/damage';
import { jumpArc } from '../shared/kinematics';
import { COMBAT, HEAVY, MOVE, PLAYER , AMBUSH} from '../shared/tuning';
import { HEAVY_AI, HEAVY_GUARD, type HeavyActor, type HeavyAttack } from './heavy';
import { alertOn, at, flatLevel, gateLevel, setup, setupReal, solid, spawn, type World } from './testkit';

const DT = FIXED_DT;
const WAIST_TOP = 0.92 + HEAVY.sweep.halfHeight; // the sweep band's top above its feet
const steps = (s: number) => Math.round(s / DT);
const TELL: Record<HeavyAttack, { kind: string; t: number; active: number; recover: number }> = {
  cleave: { kind: 'slam', t: HEAVY.cleave.telegraph, active: HEAVY.cleave.active, recover: HEAVY.cleave.recover },
  sweep: { kind: 'sweep', t: HEAVY.sweep.telegraph, active: HEAVY.sweep.active, recover: HEAVY.sweep.recover },
  // THE SLICE (HEAVY_V2.thrust.cut): 'active' is the lunge (a full 4.1 m from a 5 m start) and then the planted finisher's
  // 15 ticks; the cut lands on its tick 5; then the thrust's own recovery
  thrust: { kind: 'thrust', t: HEAVY.thrust.telegraph, active: HEAVY.thrust.active + HEAVY_V2.thrust.cut.ticks / 60, recover: HEAVY_V2.thrust.cut.recover },
  shove: { kind: 'slash', t: HEAVY_GUARD.riposte.telegraph, active: HEAVY_GUARD.riposte.active, recover: HEAVY_GUARD.riposte.recover }, // HEAVY-GUARD: the riposte
};
const heavyHits = (w: World, h: HeavyActor) => w.events('hit', (p) => p.attackerId === h.id && p.targetId === w.player.id);
const applied = (w: World, h: HeavyActor) => w.events('playerDamaged').filter((e) => (e.p.amount as number) > 0 && heavyHits(w, h).some((x) => x.time === e.time));
const hitHeavy = (w: World, h: HeavyActor, spec: { kind: HitInfo['kind']; damage: number; poise?: number; heavy?: boolean }) =>
  deliverHit(w.ctx(), h, makeHit(w.player, h, { kind: spec.kind, damage: spec.damage, poiseDamage: spec.poise ?? spec.damage, heavy: spec.heavy ?? false, knockback: 3 }));
/** A heavy at distance `d` straight ahead of a player facing +Z (it faces him). */
function duel(d: number, real = false) {
  const w = (real ? setupReal : setup)([spawn(301, at(0, 0, d), Math.PI)], at(0, 0, 0), flatLevel(), 0);
  w.run(0.05);
  return { w, h: w.heavies[0] };
}
/** HEAVY-GUARD: armour and poise as they were are now his FLANKS and BACK — alert him (no ambush) and stand the
 *  (stub) player 1.6 m behind him. */
function toBack(w: World, h: HeavyActor, alert = true) {
  if (alert) alertOn(w, h as never);
  Object.assign(w.player.pos, { x: h.pos.x - Math.sin(h.yaw) * 1.6, y: 0, z: h.pos.z - Math.cos(h.yaw) * 1.6 });
}
function countWhile(w: World, h: HeavyActor, pred: () => boolean, input?: (i: number) => ReturnType<typeof scriptedInput> | undefined, max = 600): number {
  let n = 0;
  while (pred() && n < max) {
    w.step(input?.(n));
    n++;
  }
  return n;
}

describe('attacks: telegraph, timing, damage, recovery', () => {
  for (const [id, d] of [
    ['cleave', 2.2],
    ['sweep', 2.2],
    ['thrust', 5],
  ] as [HeavyAttack, number][]) {
    it(`${id}: enemyTelegraph '${TELL[id].kind}' of exactly ${TELL[id].t} s, view.telegraph during the wind-up only, a standing player loses ${HEAVY.damage} pips, recovery ${TELL[id].recover} s`, () => {
      const { w, h } = duel(d);
      expect(h.debugStartAttack(id, w.ctx())).toBe(true);
      const tele = w.events('enemyTelegraph', (p) => p.enemyId === h.id).at(-1)!;
      expect(tele.p.kind).toBe(TELL[id].kind);
      expect(tele.p.duration).toBe(TELL[id].t);
      const wind = countWhile(w, h, () => h.debug().action === 'windup');
      expect(wind).toBe(steps(TELL[id].t) + 1); // the step that started it (the debug call sits between steps) + the wind-up
      const act = countWhile(w, h, () => h.debug().action === 'active');
      expect(Math.abs(act * DT - TELL[id].active)).toBeLessThanOrEqual(DT + 1e-9);
      expect(heavyHits(w, h)).toHaveLength(1);
      expect(w.player.hp()).toBe(PLAYER.maxHp - HEAVY.damage);
      const hit = heavyHits(w, h)[0];
      expect(hit.p.kind).toBe('enemySlash');
      expect(hit.p.heavy).toBe(true);
      expect(hit.time - tele.time).toBeGreaterThanOrEqual(TELL[id].t - 1e-9); // never before the telegraph's end
      const rec = countWhile(w, h, () => h.debug().action === 'recover');
      expect(Math.abs(rec * DT - TELL[id].recover)).toBeLessThanOrEqual(DT + 1e-9);
    });
  }

  it('view.telegraph is set exactly while winding up, with the telegraph kind', () => {
    const { w, h } = duel(2.2);
    h.debugStartAttack('sweep', w.ctx());
    const seen = new Set<string>();
    w.run(2, undefined, () => seen.add(`${h.view().anim}|${h.view().telegraph ?? '-'}`));
    expect([...seen].filter((s) => s.includes('sweep|'))).toEqual(['sweep|-']);
    expect(seen.has('windup|sweep')).toBe(true);
    expect([...seen].filter((s) => s.startsWith('windup|'))).toEqual(['windup|sweep']);
  });

  it('cleave: a sidestep out of its narrow line (strafe during the wind-up) is not hit', () => {
    const { w, h } = duel(2.2);
    h.debugStartAttack('cleave', w.ctx());
    w.run(TELL.cleave.t + TELL.cleave.active + 0.2, (t) => (t > 0.3 ? scriptedInput(['right']) : undefined));
    expect(heavyHits(w, h)).toHaveLength(0);
  });

  it('sweep: a jump timed over it is not hit (the waist band ends below a jumping player\'s feet); a standing player is', () => {
    // the jump's apex sits in the middle of the strike: press = strike − (time to apex − active / 2)
    const toApex = MOVE.jumpSpeed / GRAVITY;
    const { w, h } = duel(2.2);
    h.debugStartAttack('sweep', w.ctx());
    const press = steps(TELL.sweep.t) - Math.round((toApex - TELL.sweep.active / 2) / DT);
    expect(jumpArc(MOVE.jumpSpeed, true).apex).toBeGreaterThan(WAIST_TOP + 0.2);
    let i = 0;
    w.run(TELL.sweep.t + TELL.sweep.active + 0.3, () => {
      const k = i++;
      if (k === press) return scriptedInput(['jump'], ['jump']);
      return k > press ? scriptedInput(['jump']) : undefined;
    });
    expect(heavyHits(w, h)).toHaveLength(0);
  });

  it('thrust: a roll sideways as the lunge starts is not hit; a wall in its lane stops the lunge', () => {
    const { w, h } = duel(5);
    h.debugStartAttack('thrust', w.ctx());
    const press = steps(TELL.thrust.t) - Math.ceil(MOVE.dodgeIFrameStart / DT) - 1;
    let i = 0;
    w.run(TELL.thrust.t + TELL.thrust.active + 0.3, () => (i++ === press ? scriptedInput(['right'], ['dodge']) : undefined));
    expect(applied(w, h)).toHaveLength(0);
    // a wall: the heavy stops at it, the player behind it is not hit
    const w2 = setup([spawn(301, at(0, 0, 5), Math.PI)], at(0, 0, 0), flatLevel([solid(box3(-3, 0, 2, 3, 3, 2.6))]), 0);
    w2.run(0.05);
    const h2 = w2.heavies[0];
    h2.debugStartAttack('thrust', w2.ctx());
    w2.run(TELL.thrust.t + TELL.thrust.active + 0.5);
    expect(heavyHits(w2, h2)).toHaveLength(0);
    expect(h2.pos.z).toBeGreaterThan(2.6 + HEAVY.radius - 0.05);
  });
});

describe('dodge-through sweeps over every press offset (real player + kit)', () => {
  for (const id of ['sweep', 'thrust', 'cleave'] as HeavyAttack[]) {
    it(`${id}: the frames before the strike in which a roll (sideways for the thrust / cleave, through for the sweep) avoids it`, () => {
      const ok: number[] = [];
      for (let k = 0; k <= 30; k++) {
        const { w, h } = duel(id === 'thrust' ? 5 : 2.2, true);
        h.debugStartAttack(id, w.ctx());
        const press = steps(TELL[id].t) - k;
        let i = 0;
        w.run(TELL[id].t + TELL[id].active + 0.4, () => (i++ === press ? scriptedInput([id === 'sweep' ? 'forward' : 'right'], ['dodge']) : undefined));
        if (applied(w, h).length === 0) ok.push(k);
      }
      // a contiguous window of at least 10 frames (≥ 0.16 s) that contains the i-frame start lead
      expect(ok.length).toBeGreaterThanOrEqual(10);
      const lead = Math.ceil(MOVE.dodgeIFrameStart / DT) + 1;
      expect(ok).toContain(lead);
      console.log(`[heavy] ${id}: a roll pressed ${Math.min(...ok)}–${Math.max(...ok)} frames before the strike avoids it (${ok.length} of 31 offsets)`);
    });
  }
});

describe('armour and poise (real kit numbers)', () => {
  it(`light hits from behind never flinch it; damage × ${HEAVY.damageTaken}, shuriken × ${HEAVY.shurikenTaken}`, () => {
    const { w, h } = duel(2.2);
    toBack(w, h);
    const r = hitHeavy(w, h, { kind: 'swipe', damage: COMBAT.swipes[0].damage, poise: COMBAT.swipes[0].poise });
    expect(r.damage).toBeCloseTo(COMBAT.swipes[0].damage * HEAVY.damageTaken, 9);
    const s = hitHeavy(w, h, { kind: 'shuriken', damage: COMBAT.shurikenDamage, poise: COMBAT.shurikenPoise });
    expect(s.damage).toBeCloseTo(COMBAT.shurikenDamage * HEAVY.shurikenTaken, 9);
    // a wind-up under a barrage of swipes still comes out
    h.debugStartAttack('sweep', w.ctx());
    for (let k = 0; k < 6; k++) {
      hitHeavy(w, h, { kind: 'swipe', damage: 10, poise: 8 });
      w.step();
      expect(h.view().anim).not.toBe('hurt');
    }
    w.run(TELL.sweep.t);
    expect(heavyHits(w, h)).toHaveLength(1);
  });

  it('from behind: a full combo (8 + 8 + 16) never breaks poise; combo + a full charge spin breaks it; staggered damage × staggeredTaken', () => {
    const { w, h } = duel(2.2);
    toBack(w, h);
    for (const s of COMBAT.swipes) hitHeavy(w, h, { kind: 'swipe', damage: s.damage, poise: s.poise, heavy: s.heavy });
    expect(h.debug().action).not.toBe('stagger');
    expect(h.poise).toBe(HEAVY.poise - COMBAT.swipes.reduce((a, s) => a + s.poise, 0));
    const spin = hitHeavy(w, h, { kind: 'spin', damage: 40, poise: 55, heavy: true });
    expect(spin.staggered).toBe(true);
    expect(h.debug().action).toBe('stagger');
    const r = hitHeavy(w, h, { kind: 'swipe', damage: 10, poise: 8 });
    expect(r.damage).toBeCloseTo(10 * HEAVY.damageTaken * HEAVY.staggeredTaken, 9);
    const len = countWhile(w, h, () => h.debug().action === 'stagger');
    expect(Math.abs((len + 1) * DT - HEAVY.staggerTime)).toBeLessThanOrEqual(DT + 1e-9);
    expect(h.poise).toBe(HEAVY.poise);
  });

  it('hyper-armour from behind: swipes during a wind-up / strike take no poise; a spin does (from the front: 0 poise at all — guard.test)', () => {
    const { w, h } = duel(2.2);
    h.debugStartAttack('cleave', w.ctx());
    toBack(w, h, false);
    for (let k = 0; k < 9; k++) hitHeavy(w, h, { kind: 'swipe', damage: 1, poise: 16, heavy: k % 3 === 2 });
    expect(h.poise).toBe(HEAVY.poise);
    hitHeavy(w, h, { kind: 'spin', damage: 1, poise: 55, heavy: true });
    expect(h.poise).toBe(HEAVY.poise - 55);
  });

  it(`poise regenerates ${HEAVY.poiseRegen}/s after ${HEAVY.poiseRegenDelay} s without poise damage`, () => {
    const { w, h } = duel(12); // out of its reach: it walks, no attacks for a while
    toBack(w, h);
    hitHeavy(w, h, { kind: 'shuriken', damage: 0, poise: 20 });
    const low = h.poise;
    w.run(HEAVY.poiseRegenDelay - 0.1);
    expect(h.poise).toBe(low);
    w.run(1.1);
    expect(h.poise).toBeGreaterThan(low + HEAVY.poiseRegen * 0.9 - 0.5);
  });
});

describe('the player\'s DROP attack (hand-built hits; kind \'swipe\' until the contract has \'drop\')', () => {
  const drop = (poise: number, damage = 20) => ({ kind: 'swipe' as const, damage, poise, heavy: true });
  it('a direct hit with poiseDamage 60 breaks a fresh heavy, 30 does not; damage × damageTaken (never the shuriken value)', () => {
    const a = duel(6);
    const r = hitHeavy(a.w, a.h, drop(HEAVY.poise));
    expect(r.staggered).toBe(true);
    expect(r.damage).toBeCloseTo(20 * HEAVY.damageTaken, 9);
    const b = duel(6);
    const r2 = hitHeavy(b.w, b.h, drop(30));
    expect(r2.staggered).toBe(false);
    expect(b.h.poise).toBe(HEAVY.poise - 30);
    // during a committed wind-up too (hyper-armour absorbs swipes, never a big blow)
    const c = duel(2.2);
    c.h.debugStartAttack('cleave', c.w.ctx());
    toBack(c.w, c.h, false); // (from the front a wind-up takes 0 poise: guard.test)
    expect(hitHeavy(c.w, c.h, drop(HEAVY.poise)).staggered).toBe(true);
  });
  it("HEAVY-GUARD: a drop attack's direct hit on his closed front breaks his guard; its shockwave's light hit is deflected", () => {
    const a = duel(6);
    const r = deliverHit(a.w.ctx(), a.h, makeHit(a.w.player, a.h, { kind: 'drop', damage: 20, poiseDamage: 30, heavy: true, knockback: 0 }));
    expect(r.applied).toBe(true);
    expect(a.h.debug().action).toBe('stagger');
    const b = duel(6);
    const s = hitHeavy(b.w, b.h, { kind: 'swipe', damage: 6, poise: 6, heavy: false }); // shockwave (light)
    expect((s as { deflected?: true }).deflected).toBe(true);
  });
  it('from directly overhead or behind on a guarding heavy: armour only (no frontal guard); after the stagger it turns to face the player', () => {
    const w = setup([spawn(301, at(0, 0, 4), 0)], at(0, 0, 2), flatLevel(), 0); // the player BEHIND it, it faces away
    w.run(0.05);
    const h = w.heavies[0];
    const r = hitHeavy(w, h, drop(HEAVY.poise, 30));
    expect(r.applied).toBe(true);
    expect(r.damage).toBeCloseTo(30 * HEAVY.damageTaken * AMBUSH.damageMul, 9); // unaware + from behind: an AMBUSH
    expect(h.debug().action).toBe('stagger');
    w.run(HEAVY.staggerTime + 1.2);
    const want = Math.atan2(w.player.pos.x - h.pos.x, w.player.pos.z - h.pos.z);
    expect(Math.abs(Math.atan2(Math.sin(h.yaw - want), Math.cos(h.yaw - want)))).toBeLessThan(0.35);
  });
});

describe('the RIPOSTE (HEAVY-GUARD: replaces the anti-spam shove)', () => {
  it(`the second deflect inside ${HEAVY_GUARD.riposteWindow} s → a 'slash' tell of ${HEAVY_GUARD.riposte.telegraph} s, ${HEAVY_GUARD.riposte.damage} pip, knockback ${HEAVY_GUARD.riposte.knockback}`, () => {
    const { w, h } = duel(1.8);
    (h as unknown as { cooldown: number }).cooldown = 99;
    for (let k = 0; k < 2; k++) {
      const r = hitHeavy(w, h, { kind: 'swipe', damage: 10, poise: 8 });
      expect((r as { deflected?: true }).deflected).toBe(true);
      w.step();
    }
    // (the first deflect alerted him: the riposte comes once his alert flourish is over, inside the window)
    for (let i = 0; i < 90 && !w.events('enemyTelegraph', (p) => p.enemyId === h.id && p.kind === 'slash').length; i++) w.step();
    const tele = w.events('enemyTelegraph', (p) => p.enemyId === h.id && p.kind === 'slash');
    expect(tele).toHaveLength(1);
    expect(tele[0].p.duration).toBe(HEAVY_GUARD.riposte.telegraph);
    const hp = w.player.hp();
    w.run(HEAVY_GUARD.riposte.telegraph + HEAVY_GUARD.riposte.active + 0.05);
    expect(hp - w.player.hp()).toBe(HEAVY_GUARD.riposte.damage);
    expect(heavyHits(w, h).some((e) => e.p.damage === HEAVY_GUARD.riposte.damage && e.p.heavy === false)).toBe(true);
    expect(distXZ(w.player.pos, h.pos)).toBeGreaterThan(2.0); // thrown out (from the pommel's step-in range)
  });

  it('a shove is dodgeable (a roll in its window)', () => {
    const { w, h } = duel(1.8, true);
    h.debugStartAttack('shove', w.ctx());
    const press = steps(TELL.shove.t) - Math.ceil(MOVE.dodgeIFrameStart / DT) - 1;
    let i = 0;
    w.run(TELL.shove.t + TELL.shove.active + 0.2, () => (i++ === press ? scriptedInput(['forward'], ['dodge']) : undefined));
    expect(heavyHits(w, h)).toHaveLength(0); // rolled through it (i-frames): not shoved
    // control: no roll → shoved
    const c = duel(1.8, true);
    c.h.debugStartAttack('shove', c.w.ctx());
    c.w.run(TELL.shove.t + TELL.shove.active + 0.2);
    expect(heavyHits(c.w, c.h)).toHaveLength(1);
  });

  // (at 0.4 s of warning the shove landed on the very step he rolled: nobody that slow could answer it)
  it('a shove leaves time to answer: a roll begun only 0.4 s after its warning opened gets through', () => {
    const { w, h } = duel(1.8, true);
    h.debugStartAttack('shove', w.ctx());
    let i = 0;
    w.run(TELL.shove.t + TELL.shove.active + 0.2, () => (i++ === steps(0.4) ? scriptedInput(['forward'], ['dodge']) : undefined));
    expect(heavyHits(w, h)).toHaveLength(0);
  });

  it('not triggered by a spin that breaks poise, never during a stagger', () => {
    const { w, h } = duel(2.2);
    hitHeavy(w, h, { kind: 'swipe', damage: 10, poise: 8 });
    hitHeavy(w, h, { kind: 'swipe', damage: 10, poise: 8 });
    hitHeavy(w, h, { kind: 'spin', damage: 40, poise: 55, heavy: true }); // breaks: no shove
    expect(h.debug().action).toBe('stagger');
    for (let k = 0; k < 5; k++) hitHeavy(w, h, { kind: 'swipe', damage: 1, poise: 8 });
    w.run(HEAVY.staggerTime + 0.2);
    expect(w.events('enemyTelegraph', (p) => p.kind === 'slash')).toHaveLength(0);
  });
});

describe('stealth and reach', () => {
  it('a MAJOR: never assassinated; an assassination hit that still arrives counts as a sword finisher', () => {
    const w = setup([spawn(301, at(0, 0, 8), 0)], at(0, 0, 6.6), flatLevel(), 0); // behind it
    const h = w.heavies[0];
    w.run(0.3, scriptedInput(['sneak']));
    expect(h.awareness()).toBe('unaware');
    expect(h.canBeAssassinatedBy(w.player)).toBe(false);
    expect((h as unknown as { major: boolean }).major).toBe(true);
    alertOn(w, h as never);
    const r = hitHeavy(w, h, { kind: 'assassination', damage: COMBAT.assassinDamage, poise: 55, heavy: true });
    expect(r.killed).toBe(false);
    expect(r.damage).toBeCloseTo(COMBAT.swipes[2].damage * HEAVY.damageTaken, 9);
  });

  it('a player on a roof it cannot reach: it faces him and keeps out of plunge range, never attacks', () => {
    const w = setup([spawn(301, at(0, 0, 4), Math.PI)], at(0, 3.02, 0), flatLevel([solid(box3(-2, 0, -2, 2, 3, 2), 'wood', 'roof')]), 0);
    w.run(0.05);
    const h = w.heavies[0];
    alertOn(w, h as never);
    w.run(6);
    expect(w.events('enemyTelegraph')).toHaveLength(0);
    expect(distXZ(h.pos, w.player.pos)).toBeGreaterThanOrEqual(HEAVY_AI.plungeClear - 0.3);
  });

  it(`leash: a player beyond ${HEAVY.guardLeash} m of its post is not chased beyond it; it walks back and re-guards`, () => {
    const w = setup([spawn(301, at(0, 0, 0), 0)], at(0, 0, 6), flatLevel(), Math.PI);
    w.run(0.05);
    const h = w.heavies[0];
    alertOn(w, h as never);
    let worst = 0;
    w.run(3);
    Object.assign(w.player.pos, { x: 0, y: 0, z: 30 });
    w.run(30, undefined, () => (worst = Math.max(worst, distXZ(h.pos, { x: 0, y: 0, z: 0 }))));
    expect(worst).toBeLessThanOrEqual(HEAVY.guardLeash + HEAVY.thrust.lunge + 0.1);
    expect(distXZ(h.pos, { x: 0, y: 0, z: 0 })).toBeLessThan(1);
  });
});

describe('a gate guarded by two heavies and two blades', () => {
  it('≤ 2 melee threats winding up at once; no two hits on the player within 0.25 s; leash; on the plinth; never in geometry', () => {
    const level = gateLevel();
    const w = setup([spawn(301, at(-2, 0.4, 7.5), Math.PI), spawn(302, at(2, 0.4, 7.5), Math.PI), spawn(401, at(-4, 0, 3), Math.PI, 'blade'), spawn(402, at(4, 0, 3), Math.PI, 'blade')], at(0, 0, -2), level, 0);
    w.run(0.05);
    for (const e of w.enemies) (e as unknown as { notice(c: unknown, a: unknown, r: string): void }).notice(w.ctx(), { ...w.player.pos }, 'group');
    let worstThreats = 0;
    const bad: string[] = [];
    w.run(30, undefined, () => {
      const threats = w.enemies.filter((e) => e.alive() && e.view().anim === 'windup' && e.view().telegraph !== 'throw').length;
      worstThreats = Math.max(worstThreats, threats);
      for (const h of w.heavies) {
        if (distXZ(h.pos, h.debug().post) > HEAVY.guardLeash + HEAVY.thrust.lunge + 0.1) bad.push(`leash ${h.id}`);
        if (!w.sim.physics.isFree(bodyBox({ pos: { x: h.pos.x, y: h.pos.y + 0.05, z: h.pos.z }, radius: HEAVY.radius - 0.02, height: HEAVY.height - 0.1 }))) bad.push(`geometry ${h.id} at ${h.pos.x.toFixed(2)},${h.pos.y.toFixed(2)},${h.pos.z.toFixed(2)}`);
        for (const o of w.enemies) {
          if (o === h || !o.alive()) continue;
          const ob = o.bounds();
          const sum = HEAVY.radius + (ob.max.x - ob.min.x) / 2;
          if (distXZ(o.pos, h.pos) < sum - 0.15 && ob.max.y > h.pos.y && ob.min.y < h.pos.y + HEAVY.height) bad.push(`inside ${o.id} (${distXZ(o.pos, h.pos).toFixed(2)} < ${sum.toFixed(2)})`);
        }
      }
    });
    expect(worstThreats).toBeLessThanOrEqual(2);
    expect([...new Set(bad)]).toEqual([]);
    const hits = w.events('hit', (p) => p.targetId === w.player.id && (p.damage as number) > 0);
    for (let i = 1; i < hits.length; i++) expect(hits[i].time - hits[i - 1].time).toBeGreaterThanOrEqual(0.25 - 1e-6);
  });
});

describe('body weight (shared bodyWeightOf: the heavy declares bodyWeight 3)', () => {
  it('a sprinting player pushes a heavy at most a third as far as he pushes a blade', () => {
    const shove = (cls: 'heavy' | 'blade') => {
      // the enemy stands just ahead, facing away (it keeps still for the measured 0.6 s), the real player sprints into it
      const w = setupReal([spawn(301, at(0, 0, 1.3), 0, cls)], at(0, 0, 0), flatLevel(), 0);
      const e = w.enemies[0];
      const from = { ...e.pos };
      w.run(0.6, scriptedInput(['forward', 'sprint']));
      return distXZ(e.pos, from);
    };
    const heavy = shove('heavy');
    const blade = shove('blade');
    console.log(`[heavy] a 0.6 s sprint into it moves a blade ${blade.toFixed(2)} m, a heavy ${heavy.toFixed(2)} m`);
    expect(blade).toBeGreaterThan(0.05); // bodies are solid: the sprinting player mostly stops at it; what moves is the shared push
    expect(heavy).toBeLessThanOrEqual(blade / 3 + 0.02);
  });
});

describe('determinism, variance, cost', () => {
  it('two runs produce identical event logs', () => {
    const run = () => {
      const w = setup([spawn(301, at(0, 0, 4), Math.PI), spawn(401, at(3, 0, 5), Math.PI, 'blade')], at(0, 0, 0), flatLevel(), 0);
      w.run(0.05);
      for (const e of w.enemies) (e as unknown as { notice(c: unknown, a: unknown, r: string): void }).notice(w.ctx(), { ...w.player.pos }, 'group');
      w.run(15);
      return JSON.stringify(w.log.map((e) => [e.type, e.time, e.p]));
    };
    expect(run()).toEqual(run());
  });

  it('per-step cost with 3 alerted heavies', () => {
    const w = setup([spawn(301, at(-3, 0, 5), Math.PI), spawn(302, at(3, 0, 5), Math.PI), spawn(303, at(0, 0, 7), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    w.run(0.05);
    for (const h of w.heavies) alertOn(w, h as never);
    const t0 = performance.now();
    w.run(10);
    const ms = (performance.now() - t0) / steps(10);
    console.log(`[heavy] 3 alerted heavies: ${ms.toFixed(3)} ms per sim step (incl. the player)`);
    expect(ms).toBeLessThan(4);
  });

  it('views say kind ninja, ninjaClass heavy, height HEAVY.height; bounds use HEAVY.radius', () => {
    const { h } = duel(3);
    expect(h.view().kind).toBe('ninja');
    expect(h.view().ninjaClass).toBe('heavy');
    expect(h.view().height).toBe(HEAVY.height);
    const b = h.bounds();
    expect(b.max.x - b.min.x).toBeCloseTo(2 * HEAVY.radius, 9);
  });

  describe('EnemySpawn.hpMul', () => {
    it('absent plays step for step as today; 1.5x scales full health, blow count, wounded share, Berserk respect share, and restart/standDown restore', () => {
      const trace = (hpMul?: number) => {
        const w = setup([{ ...spawn(380, at(0, 0, 5), Math.PI), ...(hpMul === undefined ? {} : { hpMul }) }], at(0, 0, 0), flatLevel(), 0);
        w.run(0.05);
        const h = w.heavies[0];
        alertOn(w, h as never);
        const out: string[] = [];
        w.run(4, undefined, () => {
          w.player.health.hp = w.player.health.max;
          const v = h.view();
          out.push(`${v.hp}/${v.maxHp}:${h.pos.x.toFixed(3)},${h.pos.z.toFixed(3)}:${v.anim}`);
        });
        return out;
      };
      expect(trace(undefined)).toEqual(trace(1));

      const expected = Math.ceil(HEAVY.hp * 1.5);
      // 1.5x back-hits (alerted, unguarded, piercing, no poise stagger) take Math.ceil(expected / 10) blows of 10 dmg (27 vs 18 at 1x)
      const countBlows = (hpMul?: number) => {
        const w = setup([{ ...spawn(381, at(0, 0, 5), 0), ...(hpMul === undefined ? {} : { hpMul }) }], at(0, 0, 0), flatLevel(), 0);
        w.run(0.05);
        const h = w.heavies[0];
        alertOn(w, h as never);
        let hits = 0;
        while (h.alive() && hits < 100) {
          deliverHit(w.ctx(), h, { ...makeHit(w.player, h, { kind: 'swipe', damage: 10, knockback: 0 }), pierce: true, poiseDamage: 0 });
          hits++;
        }
        return { max: h.maxHp(), viewMax: h.view().maxHp, hits };
      };
      expect(countBlows(undefined)).toEqual({ max: HEAVY.hp, viewMax: HEAVY.hp, hits: Math.ceil(HEAVY.hp / 10) });
      expect(countBlows(1.5)).toEqual({ max: expected, viewMax: expected, hits: Math.ceil(expected / 10) });

      // Wounded share, Berserk respect share, and restart/standDown restore to scaled maxHp
      const w2 = setup([{ ...spawn(382, at(0, 0, 5), Math.PI), hpMul: 1.5 }], at(0, 0, 0), flatLevel(), 0);
      w2.run(0.05);
      const h2 = w2.heavies[0];
      alertOn(w2, h2 as never);
      const respect = (h2 as unknown as { respect: { step(on: boolean, aware: boolean): string; took(d: number): void } }).respect;
      expect(respect.step(true, true)).toBe('wary');
      respect.took(HEAVY.hp * 0.5 + 5); // > half of unscaled HEAVY.hp, < half of 1.5x
      expect(respect.step(true, true)).toBe('wary');
      respect.took(expected * 0.5);
      expect(respect.step(true, true)).toBe('away');

      h2.health.damage(expected - 10);
      expect(h2.hp()).toBe(10);
      h2.restart(w2.ctx());
      expect(h2.hp()).toBe(expected);
      expect(h2.maxHp()).toBe(expected);
      h2.health.damage(40);
      h2.standDown(w2.ctx(), { restore: true });
      expect(h2.hp()).toBe(expected);
    });
  });
});
