// The Hollow Ronin against Berserk at double rate (the Mechanics Lead's ruling): R2 — a hit the player lands during his
// Berserk builds no poise on him — and his health RONIN.hp × 1.4 (RONIN_HP; the measured rows are on the constant).
import { describe, expect, it } from 'vitest';
import type { AbilityId } from '../../core/contract';
import { deliverHit, makeHit } from '../shared/damage';
import { RONIN } from '../shared/tuning';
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
