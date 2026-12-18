// B-FIRE: Fire can be HELD to charge up to three charges into one bolt (ABILITY.fire.levels: burst 3.5 / 5.0 / 6.5 m,
// direct 18 / 32 / 48, poise 25 / 45 / 70, cast-break weight 2 / 3 / 4). Receivers read a hit's OWN level:
// `HitInfo.level?: 1 | 2 | 3` (combat sets it; a typed cast until the contract has it). The master's cast-break counts the
// hit's own weight (castBreakOf); the Ronin's splash-evade and a guard's hit filter read the hit, not a constant; and the
// level-3 bolt's 70 poise on each fresh receiver — who staggers outright.
import { describe, expect, it } from 'vitest';
import type { Actor, HitInfo } from '../../../core/contract';
import { deliverHit, isThrownHit, makeHit } from '../../shared/damage';
import { ABILITY, HEAVY, RONIN, SHOGUN, SHOGUN_MASTER as M } from '../../shared/tuning';
import { harness } from '../testing';
import { setup as heavySetup, spawn as heavySpawn, flatLevel, at as hat } from '../../heavy/testkit';
import { setup as phantomSetup, spawn as phantomSpawn, flatLevel as phFlat } from '../../phantom/testkit';
import { at as rat, roninSpawns, setup as roninSetup } from '../../ronin/testkit';
import { castBreakOf } from '../../shared/damage';
import { at, setup } from './testkit';

type Lv = 1 | 2 | 3;
const L = (lv: Lv) => ABILITY.fire.levels[lv - 1];
/** A Fire hit as combat sends it: kind 'fire', thrown; `splash` for the burst; `level` the charges held. */
function fireHit(att: Actor, tgt: Actor, lv: Lv, splash: boolean, over: { damage?: number; poise?: number } = {}): HitInfo {
  const l = L(lv);
  return {
    ...makeHit(att, tgt, { kind: 'fire', damage: over.damage ?? (splash ? l.splashDamage : l.damage), poiseDamage: over.poise ?? (splash ? l.splashPoise : l.poise), knockback: l.knockback, from: { ...att.pos } }),
    thrown: true,
    ...(splash ? { splash: true } : {}),
    level: lv,
  } as HitInfo;
}
const shuriken = (att: Actor, tgt: Actor) => makeHit(att, tgt, { kind: 'shuriken', damage: 2, poiseDamage: 0, knockback: 0 });

describe('B-FIRE: castBreakOf reads the hit itself', () => {
  it('weights: a shuriken 1; a direct Fire 2 / 3 / 4 by level (no level = 1); its splash 0; a burn tick 0', () => {
    const w = setup(at(0, 0, -2));
    const p = w.player;
    const m = w.master;
    expect(castBreakOf(shuriken(p, m))).toBe(1);
    expect([1, 2, 3].map((lv) => castBreakOf(fireHit(p, m, lv as Lv, false)))).toEqual([2, 3, 4]);
    expect([1, 2, 3].map((lv) => castBreakOf(fireHit(p, m, lv as Lv, true)))).toEqual([0, 0, 0]);
    const noLevel = { ...fireHit(p, m, 1, false) } as HitInfo & { level?: number };
    delete noLevel.level;
    expect(castBreakOf(noLevel)).toBe(2);
    expect(castBreakOf(makeHit(p, m, { kind: 'fire', damage: 1, poiseDamage: 0, knockback: 0 }))).toBe(0); // a burn tick: not thrown
  });

  it(`the master's cast (break at ${M.fire.breakShurikens}): a level-3 Fire ALONE breaks it; level 2 alone does not, level 2 + one shuriken does; a level-3 splash counts nothing`, () => {
    const cases: [string, (w: ReturnType<typeof setup>) => HitInfo[], boolean][] = [
      ['level 3 alone', (w) => [fireHit(w.player, w.master, 3, false, { damage: 4, poise: 0 })], true],
      ['level 2 alone', (w) => [fireHit(w.player, w.master, 2, false, { damage: 4, poise: 0 })], false],
      ['level 2 + a shuriken', (w) => [fireHit(w.player, w.master, 2, false, { damage: 4, poise: 0 }), shuriken(w.player, w.master)], true],
      ['level 1 + a shuriken', (w) => [fireHit(w.player, w.master, 1, false, { damage: 4, poise: 0 }), shuriken(w.player, w.master)], false],
      ['level-3 splash × 3', (w) => [0, 1, 2].map(() => fireHit(w.player, w.master, 3, true, { damage: 4, poise: 0 })), false],
    ];
    for (const [label, hits, breaks] of cases) {
      const w = setup(at(0, 0, -2));
      const m = w.master;
      w.run(0.05);
      m.notice(w.ctx(), { ...w.player.pos }, 'boss');
      m.debugSetPhase(w.ctx(), 2);
      for (let k = 0; k < 180 && m.debug().state !== 'idle'; k++) w.step();
      m.debugStartAttack('fire', w.ctx());
      w.run(0.4);
      expect(m.debug().state, label).toBe('levitate');
      for (const h of hits(w)) deliverHit(w.ctx(), m, h);
      expect(m.debug().state, label).toBe(breaks ? 'fall' : 'levitate');
    }
  });
});

describe('B-FIRE: a level-3 burst (6.5 m) against the Ronin and a guard', () => {
  it("the Ronin's splash-evade reads the hit: poised → a level-3 splash is EVADED (no damage); exposed → it LANDS (× 1.25, poise only, no push)", () => {
    const w = roninSetup(roninSpawns(0), rat(0, 0, -2));
    const r = w.ronin;
    w.run(0.1);
    r.notice(w.ctx(), { ...w.player.pos }, 'boss');
    w.run(0.5);
    expect(r.debug().poised).toBe(true);
    const hp0 = r.hp();
    const res = deliverHit(w.ctx(), r, fireHit(w.player, r, 3, true));
    expect((res as { evaded?: boolean }).evaded).toBe(true);
    expect(r.hp()).toBe(hp0);
    // exposed (after his evade): the same splash lands — its own damage × the exposed multiplier, no displacement
    for (let k = 0; k < 120 && !r.debug().exposed; k++) w.step();
    expect(r.debug().exposed).toBe(true);
    const pos0 = { ...r.pos };
    const hp1 = r.hp();
    const res2 = deliverHit(w.ctx(), r, fireHit(w.player, r, 3, true));
    expect(res2.applied).toBe(true);
    expect(hp1 - r.hp()).toBeCloseTo(L(3).splashDamage * RONIN.exposedDamageMul, 6);
    w.step();
    expect(Math.hypot(r.pos.x - pos0.x, r.pos.z - pos0.z)).toBeLessThan(0.05);
  });

  it("a guard's hit filter (the boss's latch: refuse the player's THROWN hits) refuses a level-3 bolt and its splash: no damage, no poise", () => {
    const w = heavySetup([heavySpawn(301, hat(0, 0, 4), Math.PI)], hat(0, 0, 0), flatLevel(), 0);
    const g = w.heavies[0] as unknown as { setHitFilter(fn: ((h: HitInfo) => boolean) | null): void; hp(): number; debug(): { poise: number } };
    w.run(0.1);
    g.setHitFilter((h) => isThrownHit(h));
    const hp0 = g.hp();
    const poise0 = g.debug().poise;
    for (const splash of [false, true]) {
      const res = deliverHit(w.ctx(), w.heavies[0], fireHit(w.player, w.heavies[0], 3, splash));
      expect(res.applied, `splash ${splash}`).toBe(false);
    }
    expect(g.hp()).toBe(hp0);
    expect(g.debug().poise).toBe(poise0);
  });
});

describe('B-FIRE: the level-3 bolt (48 damage, 70 poise) on each FRESH receiver — who staggers outright', () => {
  it('master (poise 120) and legacy Shogun (140) do not; a heavy (60) does; the Ronin evades poised and staggers exposed (60); a phantom takes its hurt reaction', () => {
    const rows: string[] = [];
    // the Shogun master
    {
      const w = setup(at(0, 0, -2));
      w.run(0.05);
      w.master.notice(w.ctx(), { ...w.player.pos }, 'boss');
      for (let k = 0; k < 180 && w.master.debug().state !== 'idle'; k++) w.step();
      deliverHit(w.ctx(), w.master, fireHit(w.player, w.master, 3, false));
      w.step();
      rows.push(`master: state ${w.master.debug().state}, poise ${w.master.debug().poise.toFixed(0)} / ${M.poise}`);
      expect(w.master.debug().state).not.toBe('stagger');
    }
    // the legacy Shogun
    {
      const h = harness({ player: { x: 0, y: 0, z: -4 } });
      h.step(30);
      deliverHit(h.ctx(), h.boss, fireHit(h.player, h.boss, 3, false));
      h.step();
      const st = (h.boss as unknown as { state: string }).state;
      rows.push(`legacy Shogun: state ${st} (poise ${SHOGUN.poise})`);
      expect(st).not.toBe('stagger');
    }
    // a heavy samurai
    {
      const w = heavySetup([heavySpawn(301, hat(0, 0, 4), Math.PI)], hat(0, 0, 0), flatLevel(), 0);
      w.run(0.1);
      const hv = w.heavies[0];
      deliverHit(w.ctx(), hv, fireHit(w.player, hv, 3, false));
      w.step();
      const st = (hv as unknown as { debug(): { action: string } }).debug().action;
      rows.push(`heavy: state ${st} (poise ${HEAVY.poise})`);
      expect(st).toBe('stagger');
    }
    // the Hollow Ronin, poised then exposed
    {
      const w = roninSetup(roninSpawns(0), rat(0, 0, -2));
      const r = w.ronin;
      w.run(0.1);
      r.notice(w.ctx(), { ...w.player.pos }, 'boss');
      w.run(0.5);
      const res = deliverHit(w.ctx(), r, fireHit(w.player, r, 3, false));
      expect((res as { evaded?: boolean }).evaded).toBe(true);
      for (let k = 0; k < 120 && !r.debug().exposed; k++) w.step();
      deliverHit(w.ctx(), r, fireHit(w.player, r, 3, false));
      w.step();
      rows.push(`Ronin: poised → evaded; exposed → state ${r.debug().state} (poise ${RONIN.poise})`);
      expect(r.debug().state).toBe('stagger');
    }
    // a phantom
    {
      const w = phantomSetup([phantomSpawn(501, hat(0, 0, 4), Math.PI)], hat(0, 0, 0), phFlat(), 0);
      w.run(0.1);
      const ph = w.phantoms[0];
      const hp0 = ph.hp();
      deliverHit(w.ctx(), ph, fireHit(w.player, ph, 3, false));
      w.step();
      rows.push(`phantom: hp ${hp0} → ${ph.hp()}, react ${ph.debug().react}, alive ${ph.alive()}`);
    }
    console.log(`[b-fire] the level-3 bolt (48 / 70 poise) on fresh receivers:\n  ${rows.join('\n  ')}`);
  });
});
