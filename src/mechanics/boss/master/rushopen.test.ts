// THE SLICE's PLANT AND STAGE 2's OPENING RULE (the Lead's ruling on the boss reviewer's approval of 42c5cb0): main's rush
// went from its stop straight into `recover` — an opening, full damage; the slice plants 12 ticks (its cut on tick 5) in
// state `rush`, so an early shuriken did half. Now the plant is an opening FROM THE CUT's CONTACT TICK on; the swing's
// wind-up (stop … stop + 4) stays × MASTER_AI.stage2.outsideOpening; stage 1 has no opening rule and is untouched.
import { describe, expect, it } from 'vitest';
import type { HitInfo } from '../../../core/contract';
import { deliverHit, makeHit } from '../../shared/damage';
import { MASTER_AI } from './master';
import { at, engage, masterSpawn, pastEngageBeat, setup, templeHall, type World } from './testkit';

type Priv = { debugSetPhase(c: unknown, p: number): void; debugStartAttack(k: string, c: unknown): boolean; state: string; breaking: boolean; cooldown: number; rushCutK: number; stage: number };
const priv = (w: World) => w.master as unknown as Priv;
/** Stage `stage` against an invulnerable stub 8 m in front of him; returns the per-k damage of one hit of `kind`. */
function plantDamage(stage: 1 | 2, kind: HitInfo['kind'], k: number): { dmg: number; state: string } {
  const w = setup(at(0, 0, -2), masterSpawn(at(0, 0, 6)), templeHall());
  (w.player as unknown as { receiveHit: () => unknown }).receiveHit = () => ({ applied: true, damage: 0, killed: false });
  w.run(0.05);
  engage(w);
  pastEngageBeat(w);
  if (stage === 2) {
    priv(w).debugSetPhase(w.ctx(), 3);
    for (let i = 0; i < 600 && !(priv(w).state === 'idle' && !priv(w).breaking); i++) w.step();
    w.run(MASTER_AI.stages.firstAttack + 0.05);
  }
  expect(priv(w).stage).toBe(stage);
  priv(w).cooldown = 99;
  expect(priv(w).debugStartAttack('rush', w.ctx())).toBe(true);
  for (let i = 0; i < 300 && !(priv(w).state === 'rush' && priv(w).rushCutK >= k); i++) w.step();
  expect(priv(w).rushCutK).toBe(k);
  const hp0 = w.master.hp();
  deliverHit(w.ctx(), w.master, makeHit(w.player, w.master, { kind, damage: 10, poiseDamage: 0, heavy: false, knockback: 0 }));
  return { dmg: hp0 - w.master.hp(), state: priv(w).state };
}
/** The same hit in a recovery (an opening): the full damage. */
function recoverDamage(stage: 1 | 2, kind: HitInfo['kind']): number {
  const w = setup(at(0, 0, -2), masterSpawn(at(0, 0, 6)), templeHall());
  (w.player as unknown as { receiveHit: () => unknown }).receiveHit = () => ({ applied: true, damage: 0, killed: false });
  w.run(0.05);
  engage(w);
  pastEngageBeat(w);
  if (stage === 2) {
    priv(w).debugSetPhase(w.ctx(), 3);
    for (let i = 0; i < 600 && !(priv(w).state === 'idle' && !priv(w).breaking); i++) w.step();
    w.run(MASTER_AI.stages.firstAttack + 0.05);
  }
  priv(w).cooldown = 99;
  priv(w).state = 'recover';
  const hp0 = w.master.hp();
  deliverHit(w.ctx(), w.master, makeHit(w.player, w.master, { kind, damage: 10, poiseDamage: 0, heavy: false, knockback: 0 }));
  return hp0 - w.master.hp();
}

describe('the rush plant and stage 2’s opening', () => {
  it('stage 2: a shuriken from the cut’s contact tick on does the full (recovery) damage; during stop … stop + 4 it is × outsideOpening', () => {
    const full = recoverDamage(2, 'shuriken');
    const C = MASTER_AI.rushCut.contactTick;
    const rows: string[] = [];
    for (const k of [1, 2, C - 1, C, C + 2, MASTER_AI.rushCut.ticks - 1]) {
      const r = plantDamage(2, 'shuriken', k);
      rows.push(`k ${k}: ${r.dmg.toFixed(2)}`);
      if (k >= C) expect(r.dmg).toBeCloseTo(full, 6);
      else expect(r.dmg).toBeCloseTo(full * MASTER_AI.stage2.outsideOpening, 6);
    }
    console.log(`[rushopen] stage 2, a 10-damage shuriken: recovery ${full.toFixed(2)} · in the plant ${rows.join(' · ')}`);
    expect(full).toBeGreaterThan(0);
  });
  it('stage 1 is untouched: a hit in the plant does what it did (no opening rule in stage 1)', () => {
    const full = recoverDamage(1, 'swipe' as HitInfo['kind']);
    for (const k of [1, MASTER_AI.rushCut.contactTick, MASTER_AI.rushCut.contactTick + 3]) expect(plantDamage(1, 'swipe' as HitInfo['kind'], k).dmg).toBeCloseTo(full, 6);
  });
});
