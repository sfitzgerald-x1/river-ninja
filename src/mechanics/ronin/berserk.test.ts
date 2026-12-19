// The Hollow Ronin against Berserk at double rate (the Mechanics Lead's ruling): R2 — a hit the player lands during his
// Berserk builds no poise on him — and his health RONIN.hp × 1.4 (RONIN_HP; the measured rows are on the constant).
import { describe, expect, it } from 'vitest';
import type { AbilityId, Action } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { deliverHit, makeHit } from '../shared/damage';
import { ABILITY, RONIN } from '../shared/tuning';
import { aimedAt, roninFight } from './bots';
import { HollowRonin, RONIN_HP } from './ronin';
import { at, engage, graveyard, roninSpawns, setupReal } from './testkit';

type Priv = { exposedT: number; poise: number; debug(): { state: string; poise: number } };

/** The real player 2 m from an engaged Ronin, Berserk granted (and lit when `berserk`); then `n` hits of 8 poise each,
 *  0.1 s apart, with him held exposed (a hit lands, no evade). His states and poise through it. */
function flurry(berserk: boolean, n = 12): { staggered: boolean; poiseDrops: number[] } {
  const w = setupReal(roninSpawns(0), at(0, 0, -2), graveyard(), 0);
  const p = w.player;
  (p as unknown as { combat: { grantAbility?(id: AbilityId): void } }).combat.grantAbility?.('berserk');
  w.step();
  engage(w);
  const r = w.ronin as unknown as Priv;
  if (berserk) {
    for (let i = 0; i < 6 && (p.view() as { berserk?: boolean }).berserk !== true; i++) w.step(aimedAt(p, w.ronin, [], ['ability1']));
    expect((p.view() as { berserk?: boolean }).berserk).toBe(true);
  }
  let staggered = false;
  const poiseDrops: number[] = [];
  for (let k = 0; k < n; k++) {
    r.exposedT = 1;
    const before = r.poise;
    deliverHit(w.ctx(), w.ronin, makeHit(p, w.ronin, { kind: 'swipe', damage: 4, poiseDamage: 8, knockback: 0 }));
    poiseDrops.push(+(before - r.poise).toFixed(6));
    for (let t = 0; t < 6; t++) {
      r.exposedT = 1;
      w.step(aimedAt(p, w.ronin, []));
      if (r.debug().state === 'stagger') staggered = true;
    }
    if (staggered && !berserk) break;
  }
  return { staggered, poiseDrops };
}

describe('the Hollow Ronin against Berserk (R2 + health × 1.4)', () => {
  it(`his health is RONIN.hp × 1.4 = ${RONIN_HP}`, () => {
    const w = setupReal(roninSpawns(0), at(0, 0, -6), graveyard(), 0);
    expect(w.ronin.hp()).toBe(504);
    expect(RONIN_HP).toBe(Math.round(RONIN.hp * 1.4));
  });

  it('a Berserk flurry never staggers him: hits during the player\'s Berserk build no poise', () => {
    const r = flurry(true);
    console.log(`[ronin-berserk] Berserk flurry: staggered ${r.staggered}, poise per hit ${JSON.stringify(r.poiseDrops)}`);
    expect(r.staggered).toBe(false);
    expect(r.poiseDrops.every((d) => d === 0)).toBe(true);
  });

  it('outside Berserk his poise is main\'s: the same hits take their poise and the flurry staggers him', () => {
    const r = flurry(false);
    console.log(`[ronin-berserk] ordinary flurry: staggered ${r.staggered}, poise per hit ${JSON.stringify(r.poiseDrops)}`);
    expect(r.staggered).toBe(true);
    expect(r.poiseDrops.slice(0, -1).every((d) => d === 8)).toBe(true);
  });

  it('with no Berserk the pick differs from main only by his health: at × 1 health, R2 on equals R2 off (three seeded base-kit fights: outcome, time, his remaining health, pips, evades; same process)', () => {
    const run = (r2Off: boolean) => {
      HollowRonin.hpMul = 1;
      HollowRonin.r2Off = r2Off;
      try {
        const got: string[] = [];
        for (const seed of [0, 1, 2]) {
          const f = roninFight('decent', seed, { phantoms: 0, abilities: false, maxTime: 60 });
          got.push(`${seed}:${f.won ? 'W' : f.died ? 'L' : 'T'}${f.t.toFixed(2)} hp${f.hpLeft.toFixed(3)} pips${f.pipsLost} ev${f.evades}`);
        }
        return got;
      } finally {
        HollowRonin.hpMul = 1.4;
        HollowRonin.r2Off = false;
      }
    };
    expect(run(false)).toEqual(run(true));
  }, 300_000);
});

// (review of 8aa771a) the IMPACT tick decides: a real queued swipe landing on the tick Berserk STARTS builds 0 poise; on
// the tick it ENDS (combat's own Berserk already off, the published view still on) it builds the swing's poise
describe('R2 at the impact tick (the reviewer\'s queued-swipe rig)', () => {
  type Hit = { live: boolean; pub: boolean; poise: number; want: number; hp: number };
  const rig = () => {
    const w = setupReal(roninSpawns(0), at(0, 0, -0.1), graveyard(), 0);
    const p = w.player;
    const r = w.ronin;
    const c = (p as unknown as { combat: { grantAbility(id: string): void; ab: { berserkLeft: number } } }).combat;
    const b = r as unknown as { poise: number; exposedT: number; cooldown: number };
    c.grantAbility('berserk');
    c.grantAbility('fire');
    const live = () => c.ab.berserkLeft > 1e-7;
    const published = () => (p.view() as { berserk?: boolean }).berserk === true;
    const hits: Hit[] = [];
    const orig = r.receiveHit.bind(r);
    r.receiveHit = (h, ctx) => {
      const before = b.poise;
      const l = live();
      const pub = published();
      const res = orig(h, ctx);
      hits.push({ live: l, pub, poise: +(before - b.poise).toFixed(6), want: (h as { poiseDamage?: number }).poiseDamage ?? 0, hp: res.damage });
      return res;
    };
    const step = (pressed: Action[] = [], down: Action[] = []) => w.step(aimedAt(p, r, down, pressed));
    step();
    engage(w);
    b.exposedT = 50;
    b.cooldown = 50;
    return { w, hits, step, published };
  };
  const impactTicks = () => {
    const x = rig();
    x.step(['attack'], ['attack']);
    for (let i = 1; i < 60; i++) {
      x.step();
      if (x.hits.length) return i;
    }
    throw new Error('no swipe landed');
  };
  const run = (which: 'start' | 'end' | 'inside', offset = 0): Hit => {
    const impact = impactTicks();
    const x = rig();
    if (which !== 'start') {
      x.step(['ability1']);
      expect(x.published()).toBe(true);
      const dur = Math.round(ABILITY.berserk.duration / FIXED_DT);
      for (let i = 0; i < dur - impact - 1 - (which === 'inside' ? 3 : 0) + offset; i++) x.step();
    }
    x.step(['attack'], ['attack']);
    for (let i = 1; i <= impact; i++) x.step(i === impact && which === 'start' ? ['ability1'] : []);
    expect(x.hits).toHaveLength(1);
    expect(x.hits[0].hp).toBeGreaterThan(0);
    return x.hits[0];
  };
  it('the swipe that lands on the tick Berserk STARTS builds no poise', () => {
    const h = run('start');
    console.log(`[ronin-berserk] start tick: live ${h.live}, view ${h.pub}, poise ${h.poise} of ${h.want}`);
    expect(h.live).toBe(true);
    expect(h.poise).toBe(0);
  });
  it('the swipe that lands on the tick Berserk ENDS builds its full poise; one inside builds none', () => {
    const inside = run('inside');
    expect(inside.poise).toBe(0);
    const rows = [-1, 0, 1, 2, 3, 4].map((o) => run('end', o));
    console.log(`[ronin-berserk] end ticks: ${rows.map((h) => `live ${h.live}/view ${h.pub} → ${h.poise}`).join(' · ')}`);
    for (const h of rows) expect(h.poise).toBe(h.live ? 0 : h.want); // poise follows the LIVE state at impact, never the view
    // both sides of the end are in the scan (Berserk live → none; ended → full)
    expect(rows.some((h) => h.live)).toBe(true);
    expect(rows.some((h) => !h.live)).toBe(true);
    // the stale-view tick (the view still on, Berserk already ended) appears where the kit's timing produces one (main's
    // 5 s Berserk does; under the abilities kit's doubled attack rate the view and the live state agree on every row):
    // wherever it appears it builds the FULL poise (asserted by the loop above)
    const stale = rows.filter((h) => !h.live && h.pub);
    console.log(`[ronin-berserk] stale-view rows: ${stale.length}`);
  });
});
