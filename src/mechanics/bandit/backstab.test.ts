// BACKSTAB (the user: "Blue knights, berserkers and lieutenants, should allow a backstab if you sneak up on them that does 3x a normal attack's damage"),
// for the bandit lieutenant. (The Bandit King is immune: king.test.ts.)
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type HitKind } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { distXZ, type Vec3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { BACKSTAB_DAMAGE, findAssassinationTarget, type StealthProfile } from '../shared/perception';
import { StubPlayer } from '../shared/testing/stubs';
import { COMBAT, DROP, NINJA } from '../shared/tuning';
import type { LieutenantActor } from './lieutenant';
import { at, flatLevel, setup, setupReal, spawn } from './testkit';

const LIGHT = COMBAT.swipes[0].damage;
type Peek = { action: string; actionLen: number; health: { hp: number; max: number } };

/** Him at the origin, facing +Z and unaware; the player 1.6 m off, behind him or in front. */
function stage(o: { front?: boolean; stealth?: Partial<StealthProfile>; alert?: boolean } = {}) {
  class P extends StubPlayer {
    stealth(): StealthProfile {
      return { sneaking: false, hidden: false, noiseRadius: 0, ...o.stealth };
    }
  }
  const from: Vec3 = at(0, 0, o.front ? 1.6 : -1.6);
  const w = setup([spawn(900, at(0, 0, 0), 0, {}, 'lieutenant')], from, flatLevel(), 0);
  const p = new P({ spawn: from, yaw: o.front ? Math.PI : 0 });
  w.sim.actors[0] = p;
  w.sim.player = p;
  w.step();
  const him = w.sim.actors.find((a) => a.id === 900) as unknown as LieutenantActor;
  expect(him.awareness()).toBe('unaware');
  if (o.alert) him.notice(w.ctx(), { ...p.pos }, 'group');
  if (o.alert) expect(him.awareness()).toBe('alert');
  const peek = him as unknown as Peek;
  const strike = (kind: HitKind, damage: number, heavy = false) => {
    const hp = peek.health.hp;
    const r = deliverHit(w.ctx(), him, makeHit(p, him, { kind, damage, knockback: 3, heavy }));
    expect(hp - peek.health.hp).toBeCloseTo(r.damage, 6);
    return { damage: r.damage, does: [peek.action, peek.actionLen], aware: him.awareness() };
  };
  return { w, p, him, strike };
}
const SNEAK = { sneaking: true };

describe('the lieutenant: a backstab', () => {
  it(`a light swipe from behind, sneaking or phased, does ${BACKSTAB_DAMAGE}: 3 × an ordinary one, and staggers him as a heavy blow does`, () => {
    expect(BACKSTAB_DAMAGE).toBe(3 * LIGHT);
    expect(stage().strike('swipe', LIGHT)).toEqual({ damage: LIGHT, does: ['hurt', NINJA.hurtTime], aware: 'alert' }); // (upright: an ordinary hit)
    const heavy = stage().strike('swipe', COMBAT.swipes[2].damage, true);
    expect(heavy).toEqual({ damage: COMBAT.swipes[2].damage, does: ['stagger', NINJA.staggerTime], aware: 'alert' });
    for (const stealth of [SNEAK, { phased: true } as Partial<StealthProfile>]) expect(stage({ stealth }).strike('swipe', LIGHT)).toEqual({ ...heavy, damage: BACKSTAB_DAMAGE });
  });
  it('once: the next swipe of the same combo is an ordinary one', () => {
    const s = stage({ stealth: SNEAK });
    expect(s.strike('swipe', LIGHT).damage).toBe(BACKSTAB_DAMAGE);
    expect(s.strike('swipe', LIGHT).damage).toBe(LIGHT);
  });
  it('not from the front, not once he is alert, not with a star, not with a strong blow', () => {
    expect(stage({ stealth: SNEAK, front: true }).strike('swipe', LIGHT).damage).toBe(LIGHT);
    expect(stage({ stealth: SNEAK, alert: true }).strike('swipe', LIGHT).damage).toBe(LIGHT);
    expect(stage({ stealth: SNEAK }).strike('shuriken', 8).damage).toBe(8);
    expect(stage({ stealth: SNEAK }).strike('swipe', COMBAT.swipes[2].damage, true).damage).toBe(COMBAT.swipes[2].damage); // (the combo's strong third blow)
  });
  it(`a drop onto him unaware does what it does today, but at least ${BACKSTAB_DAMAGE}; on him alert it stays as it is`, () => {
    const drop = (d: number, o: Parameters<typeof stage>[0] = {}) => stage(o).strike('drop', d, true);
    const { directDamageMin: low, directDamageMax: high } = DROP;
    const alert = drop(low, { alert: true });
    expect(alert.damage).toBe(low);
    for (const front of [false, true]) {
      expect(drop(low, { front })).toEqual({ ...alert, damage: BACKSTAB_DAMAGE });
      expect(drop(high, { front })).toEqual({ ...alert, damage: high });
    }
  });
  it('the shockwave of a drop beside him is no backstab', () => {
    expect(stage().strike('drop', DROP.waveDamageMin).damage).toBe(DROP.waveDamageMin);
    expect(stage().strike('drop', DROP.waveDamageMax).damage).toBe(DROP.waveDamageMax);
  });
  it('he is still never assassinated', () => {
    const { w, p, him } = stage({ stealth: SNEAK });
    expect(him.canBeAssassinatedBy()).toBe(false);
    expect(findAssassinationTarget(w.ctx(), p)).toBeNull();
  });
  it('the real player: he sneaks up from 4 m and strikes: 3 ×; he walks up and strikes: 1 ×', () => {
    const play = (sneak: boolean) => {
      const w = setupReal([spawn(900, at(0, 0, 0), 0, {}, 'lieutenant')], at(0, 0, -4), flatLevel(), 0);
      const him = w.sim.actors.find((a) => a.id === 900) as unknown as LieutenantActor & Peek;
      const held = (sneak ? ['forward', 'sneak'] : ['forward']) as never;
      let struck = '';
      for (let i = 0; i < 6 / FIXED_DT && him.health.hp === him.health.max; i++) {
        const near = distXZ(w.player.pos, him.pos) <= 1.9;
        if (near && !struck) struck = him.awareness();
        w.step(scriptedInput(held, (near ? ['attack'] : []) as never, [], 0));
      }
      return { struck, damage: him.health.max - him.health.hp };
    };
    const sneaking = play(true);
    const upright = play(false);
    console.log(`[backstab] the real player: sneaking ${JSON.stringify(sneaking)}, upright ${JSON.stringify(upright)}`);
    expect(sneaking).toEqual({ struck: 'unaware', damage: BACKSTAB_DAMAGE });
    expect(upright.damage).toBe(LIGHT);
  });
});
