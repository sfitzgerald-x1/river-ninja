// Job 3 receivers: the right-click HEAVY stroke pierces armour (`armourMul`) on the heavy samurai, the legacy shogun
// and the Shogun master; the LAUNCHER throws a phantom up ('launched', outside its leap; `launchable()` for the cue);
// heavies and bosses take its poise only (no launch). Plus: the master's bolts per cast against a player NOT in mercy.
import { describe, expect, it } from 'vitest';
import type { HitInfo } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { deliverHit, makeHit, type MechanicsHitInfo } from '../shared/damage';
import { HEAVY, SHOGUN } from '../shared/tuning';
import { alertOn, at as hat, flatLevel, setup as heavySetup, spawn as heavySpawn } from '../heavy/testkit';
import { at, engage, MASTER_ID, masterSpawn, setupReal, templeHall } from './master/testkit';
import { MASTER_AI } from './master/master';
import { harness } from './testing';
import { setup as phantomSetup, spawn as phantomSpawn, flatLevel as pFlat, alertOn as pAlert } from '../phantom/testkit';

const strike = (ctx: never, from: { id: number; pos: { x: number; y: number; z: number } }, to: { receiveHit(h: HitInfo, c: never): unknown }, extra: Partial<MechanicsHitInfo>) =>
  deliverHit(ctx, to as never, { ...makeHit(from as never, to as never, { kind: 'swipe', damage: 20, poiseDamage: 10, heavy: true, knockback: 0 }), ...extra } as HitInfo) as { applied: boolean; damage: number };

describe('job 3: pierce (armourMul)', () => {
  it('the heavy samurai: a piercing heavy stroke skips its melee armour (× 1 instead of × damageTaken); shurikens keep theirs', () => {
    const a = heavySetup([heavySpawn(301, hat(0, 0, 4), Math.PI)], hat(0, 0, 0), flatLevel(), 0);
    a.run(0.05);
    alertOn(a, a.heavies[0] as never);
    const plain = strike(a.ctx() as never, a.player, a.heavies[0], {});
    const b = heavySetup([heavySpawn(301, hat(0, 0, 4), Math.PI)], hat(0, 0, 0), flatLevel(), 0);
    b.run(0.05);
    alertOn(b, b.heavies[0] as never);
    const pierced = strike(b.ctx() as never, b.player, b.heavies[0], { pierce: true });
    expect(plain.damage).toBeCloseTo(20 * HEAVY.damageTaken, 6);
    expect(pierced.damage).toBeCloseTo(20, 6);
  });
  it('the Shogun master: pierce is harmless (his armour is already × 1) and the launch moves him not at all', () => {
    const w = setupReal(at(0, 0, 3.6), masterSpawn(at(0, 0, 6)), templeHall());
    w.run(0.05);
    engage(w);
    w.run(0.2);
    const y0 = w.master.pos.y;
    const r = strike(w.ctx() as never, w.player, w.master, { pierce: true, launch: 9 });
    w.step();
    expect(r.applied).toBe(true);
    expect(w.master.pos.y).toBeCloseTo(y0, 6);
  });
  it('the legacy shogun takes the pierce in full (× 1 instead of × damageTakenMul)', () => {
    const mk = () => {
      const h = harness({ player: { x: 0, y: 0, z: 2 } });
      h.step(3);
      h.boss.notice(h.ctx(), { ...h.player.pos }, 'boss');
      h.step(Math.round(2 / FIXED_DT)); // past his engage roar
      return h;
    };
    const a = mk();
    const plain = strike(a.ctx() as never, a.player, a.boss, {});
    const b = mk();
    const pierced = strike(b.ctx() as never, b.player, b.boss, { pierce: true });
    expect(plain.applied && pierced.applied).toBe(true);
    expect(pierced.damage / plain.damage).toBeCloseTo(1 / SHOGUN.damageTakenMul, 3);
  });
});

describe('job 3: the launcher', () => {
  it('a phantom on its feet is LAUNCHED (anim, airborne, cannot act), lands and gets up; launchable() asks first', () => {
    const w = phantomSetup([phantomSpawn(601, at(0, 0, 4), Math.PI)], at(0, 0, 0), pFlat(), 0);
    w.run(0.05);
    const ph = w.enemies[0] as unknown as { launchable(): boolean; view(): { anim: string }; pos: { y: number }; receiveHit(h: HitInfo, c: never): unknown };
    expect(ph.launchable()).toBe(true);
    strike(w.ctx() as never, w.player, ph, { launch: 8, heavy: true });
    w.step();
    expect(ph.view().anim).toBe('launched');
    let top = 0;
    let anims = new Set<string>();
    for (let i = 0; i < Math.round(2 / FIXED_DT); i++) {
      w.step();
      top = Math.max(top, ph.pos.y);
      anims.add(ph.view().anim);
    }
    expect(top).toBeGreaterThan(0.5); // thrown up (8 m/s: an apex of ≈ 0.9 m)
    expect(anims.has('getUp')).toBe(true);
    void pAlert;
    anims = new Set();
  });
  it('a phantom in its LEAP is not launched (and launchable() says so)', () => {
    const w = phantomSetup([phantomSpawn(601, at(0, 0, 6), Math.PI)], at(0, 0, 0), pFlat(), 0);
    w.run(0.05);
    pAlert(w, w.enemies[0] as never);
    const ph = w.enemies[0] as unknown as { launchable(): boolean; view(): { anim: string }; debug(): { seq: string }; receiveHit(h: HitInfo, c: never): unknown };
    for (let i = 0; i < Math.round(8 / FIXED_DT) && ph.debug().seq !== 'leap'; i++) w.step();
    expect(ph.debug().seq).toBe('leap');
    expect(ph.launchable()).toBe(false);
    strike(w.ctx() as never, w.player, ph, { launch: 8, heavy: false });
    w.step();
    expect(ph.view().anim).not.toBe('launched');
  });
  it('a heavy samurai takes the launcher as poise only (no launch)', () => {
    const w = heavySetup([heavySpawn(301, hat(0, 0, 4), Math.PI)], hat(0, 0, 0), flatLevel(), 0);
    w.run(0.05);
    alertOn(w, w.heavies[0] as never);
    const y0 = w.heavies[0].pos.y;
    strike(w.ctx() as never, w.player, w.heavies[0], { launch: 8 });
    let top = y0;
    for (let i = 0; i < 30; i++) {
      w.step();
      top = Math.max(top, w.heavies[0].pos.y);
    }
    expect(top - y0).toBeLessThan(0.05);
  });
});

describe('the master: bolts per cast against a player NOT in mercy', () => {
  it(`bolts ${MASTER_AI.boltSpacing} s apart: only the first of a cast can land; the others are withheld by the 0.25 s gate (one pip per cast)`, () => {
    const w = setupReal(at(0, 0, -7), masterSpawn(at(0, 0, 6)), templeHall());
    w.run(0.05);
    engage(w);
    const m = w.master as unknown as { debugSetPhase(c: unknown, p: number): void; debugStartAttack(k: string, c: unknown): boolean; state: string };
    m.debugSetPhase(w.ctx(), 2);
    for (let i = 0; i < 200 && m.state !== 'idle'; i++) w.step();
    const applied: number[] = [];
    (w.player as unknown as { receiveHit: (h: HitInfo, c: unknown) => unknown }).receiveHit = (h: HitInfo) => {
      if (h.attackerId === MASTER_ID && h.damage > 0) applied.push(w.sim.time); // never in mercy: every delivery applies
      return { applied: true, damage: h.damage, killed: false };
    };
    expect(m.debugStartAttack('fire', w.ctx())).toBe(true);
    w.run(3);
    console.log(`[job3] one cast, a player never in mercy: ${applied.length} bolt hit(s) at ${applied.map((t) => t.toFixed(3)).join(', ')}`);
    expect(applied.length).toBe(1);
  });
});
