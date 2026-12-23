// THE STRONGER SNOW ASSASSIN (the Mechanics Lead's ruling from the forest sweep: PHANTOM.snow = { hp 36, cooldown 2.5 }).
// TOUGHER and MORE OFTEN, never harder-hitting or harder to read: a phantom spawned with `ambush` takes PHANTOM.snow.hp
// and re-vanishes after PHANTOM.snow.cooldown; its strike (PHANTOM.strikeDamage, appearTell, the leap, recover) and the
// found-first assassination are the plain phantom's; a plain phantom is unchanged.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn } from '../../core/contract';
import { makeHit } from '../shared/damage';
import { classVariance } from '../shared/enemy';
import { COMBAT, PHANTOM } from '../shared/tuning';
import { alertOn, at, flatLevel, setup, spawn } from './testkit';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const ambusher = (id: number, x: number, z: number, extra: Partial<EnemySpawn> = {}) =>
  spawn(id, at(x, 0, z), Math.PI, 'phantom', { groupId: 5, ambush: { at: at(0, 0, 0), radius: 5 }, ...extra });

describe('the stronger snow assassin', () => {
  it('36 health: it dies to the fourth light hit (10 / 10 / 14 / 10) and to the fifth shuriken; a plain phantom keeps 24', () => {
    expect(PHANTOM.snow.hp).toBe(36);
    const combo = [...COMBAT.swipes.map((s) => s.damage), COMBAT.swipes[0].damage];
    const lightToKill = (hp: number) => {
      let left = hp;
      for (let i = 0; i < 8; i++) if ((left -= combo[i % combo.length]) <= 0) return i + 1;
      return -1;
    };
    for (const [snow, light, shuriken] of [[true, 4, 5], [false, 3, 3]] as const) {
      const w = setup([snow ? ambusher(501, 0, 6) : spawn(501, at(0, 0, 6), Math.PI, 'phantom', { groupId: 5 })], at(0, 0, -16), flatLevel(), 0);
      const ph = w.phantoms[0] as B;
      expect(ph.maxHp()).toBe(snow ? PHANTOM.snow.hp : PHANTOM.hp);
      expect(lightToKill(ph.maxHp())).toBe(light);
      let n = 0;
      while (!ph.dead && n < 10) {
        ph.receiveHit(makeHit(w.player, ph, { kind: 'shuriken', damage: COMBAT.shurikenDamage, knockback: 0 }), w.ctx());
        n++;
        w.run(0.2);
      }
      expect(n, snow ? 'snow' : 'plain').toBe(shuriken);
    }
  });

  it('the found-first assassination still kills a snow assassin in one', () => {
    // (ambush.test's discovery placement: outside the road trigger, 1.6 m from the hidden one)
    // (behind it: it faces −z, and one in its view it now notices)
    const w = setup([ambusher(501, -6, 4)], at(-6, 0, 6.5), flatLevel(), 0);
    w.run(0.5);
    (w.player as B).pos.z = 5.6;
    w.run(0.3);
    const ph = w.phantoms[0] as B;
    expect(ph.awareness()).toBe('unaware');
    expect(ph.maxHp()).toBe(PHANTOM.snow.hp);
    // (whether the opening exists is the shared perception rule — behind + sneaking, unchanged; what this pins is that an
    // assassination of a found snow assassin kills it outright, 36 health or not)
    ph.receiveHit(makeHit(w.player, ph, { kind: 'assassination', damage: 1, knockback: 0 }), w.ctx());
    expect(ph.dead).toBe(true);
  });

  it('its cooldown is PHANTOM.snow.cooldown (2.5 s), a plain phantom\'s PHANTOM.cooldown (5 s), the same id\'s variance on both', () => {
    expect(PHANTOM.snow.cooldown).toBe(2.5);
    const v = classVariance(501).cooldown;
    for (const snow of [true, false]) {
      const w = setup([snow ? ambusher(501, 0, 6) : spawn(501, at(0, 0, 6), Math.PI, 'phantom', { groupId: 5 })], at(0, 0, -16), flatLevel(), 0);
      const ph = w.phantoms[0] as B;
      ph.endSequence(w.ctx());
      expect(ph.debug().cooldown).toBeCloseTo((snow ? PHANTOM.snow.cooldown : PHANTOM.cooldown) * v, 9);
    }
  });

  it('its strike is the plain one: 1 pip, after the full portal tell, then the full recovery', () => {
    const w = setup([ambusher(501, -6, 4), ambusher(502, 6, 4), ambusher(503, 0, 9)], at(0, 0, -2), flatLevel(), 0);
    const appearAt = new Map<number, number>();
    const rows: { tell: number; dmg: number }[] = [];
    w.sim.events.on('teleport', (e: B) => {
      if (e.phase === 'appear') appearAt.set(e.actorId ?? e.ownerId ?? e.id, w.sim.time);
    });
    w.sim.events.on('hit', (e: B) => {
      if (e.targetId === w.player.id && appearAt.has(e.attackerId)) rows.push({ tell: w.sim.time - appearAt.get(e.attackerId)!, dmg: e.damage });
    });
    const recov: number[] = [];
    const since = new Map<number, number>();
    for (let i = 0; i < 60 * 15; i++) {
      (w.player as B).health.hp = 5;
      w.step();
      for (const ph of w.phantoms as B[]) {
        if (ph.seq === 'recover' && !since.has(ph.id)) since.set(ph.id, w.sim.time);
        if (ph.seq !== 'recover' && since.has(ph.id)) {
          recov.push(w.sim.time - since.get(ph.id)!);
          since.delete(ph.id);
        }
      }
    }
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(r.dmg).toBe(PHANTOM.strikeDamage);
      expect(r.tell).toBeGreaterThanOrEqual(PHANTOM.appearTell - 1e-6);
    }
    expect(recov.length).toBeGreaterThan(0);
    for (const t of recov) expect(t).toBeGreaterThanOrEqual(PHANTOM.recover - 1e-6);
    console.log(`[snow+] strikes ${rows.length}, tell ≥ ${Math.min(...rows.map((r) => r.tell)).toFixed(3)} s, recoveries ${recov.length} ≥ ${Math.min(...recov).toFixed(3)} s`);
  });

  it('a plain phantom alerted by hand is unchanged: 24 health and the 5 s cooldown', () => {
    const w = setup([spawn(601, at(0, 0, 6), Math.PI, 'phantom', { groupId: 6 })], at(0, 0, 0), flatLevel(), 0);
    const ph = w.phantoms[0] as B;
    alertOn(w, ph);
    expect(ph.maxHp()).toBe(24);
    ph.endSequence(w.ctx());
    expect(ph.debug().cooldown).toBeCloseTo(5 * classVariance(601).cooldown, 9);
  });
});
