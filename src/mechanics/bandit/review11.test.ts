// K8a.4 — CHIP FROM COVER: a damaging hit is fresh evidence (he leaves 'hold' and seeks its source); hits he cannot
// answer (from a player he cannot perceive or reach) arm a deflect from the second within 6 s — thrown projectiles are
// cut out of the air until he perceives a reachable player; 20 s of that pressure and he resets the encounter.
import { describe, expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, type Vec3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import type { StealthProfile } from '../shared/perception';
import { BANDIT_KING } from '../shared/tuning';
import { kingSpawn } from './arena';
import { ASCENT, ascentCampLevel } from './ascent';
import { KING_AI } from './king';
import { at, setup, type World } from './kingkit';

const DT = FIXED_DT;
const K = BANDIT_KING;
const godMode = (w: World) => ((w.player as unknown as { health: { invuln: number } }).health.invuln = 1);
const beam = (): Solid => ({ id: 95_001, box: box3(-6, 1.33, 2.6, 6, 3.9, 4.1), material: 'wood', tag: 'beam' });
const shuriken = (w: World) => deliverHit(w.ctx(), w.king(), makeHit(w.player, w.king(), { kind: 'shuriken', damage: 1, knockback: 0 }));

/** Engage him near the centre, retreat behind the beam to (0, 0, 11), wait for 'hold'. */
function behindTheBeam(): { w: World; spot: Vec3 } {
  const w = setup([{ ...kingSpawn(), pos: at(-4, 0, 0) }], at(-1, 0, 1.5), ascentCampLevel({ extraSolids: [beam()] }), Math.PI, { henchmen: false });
  w.run(0.5, undefined, () => godMode(w));
  expect(w.king().engaged).toBe(true);
  const spot = at(0, 0, 11);
  let held = false;
  for (let i = 0; i < Math.round(10 / DT) && !held; i++) {
    Object.assign(w.player.pos, spot);
    w.step();
    godMode(w);
    held = w.king().currentState() === 'hold';
  }
  expect(held).toBe(true);
  // settled: past his one lost flurry, holding the centre
  w.run(2.0, undefined, () => {
    Object.assign(w.player.pos, spot);
    godMode(w);
  });
  for (let i = 0; i < Math.round(4 / DT) && w.king().currentState() !== 'hold'; i++) {
    Object.assign(w.player.pos, spot);
    w.step();
    godMode(w);
  }
  expect(w.king().currentState()).toBe('hold');
  return { w, spot };
}

describe('K8a.4: chip damage from cover', () => {
  it('the reviewer beam repro: the first damaging hit takes him out of \'hold\' at once; he comes round the beam and attacks within ≈ 4 s', () => {
    const { w, spot } = behindTheBeam();
    const k = w.king();
    const t0 = w.sim.time;
    shuriken(w);
    w.step();
    expect(k.currentState()).not.toBe('hold');
    expect(k.debugInfo().lost).toBe(false);
    let firstTell = Infinity;
    for (let i = 0; i < Math.round(6 / DT) && firstTell === Infinity; i++) {
      Object.assign(w.player.pos, spot);
      w.step();
      godMode(w);
      if (w.events('enemyTelegraph', (e) => e.enemyId === k.id).some((e) => e.time >= t0)) firstTell = w.sim.time - t0;
    }
    console.log(`[k8a.4] beam: first attack tell ${firstTell.toFixed(2)} s after the first hit`);
    expect(firstTell).toBeLessThanOrEqual(4.5);
  });

  it('a cover-thrower lands at most 2 hits before the deflect arms; the rest are cut (deflect, no damage)', () => {
    const { w } = behindTheBeam();
    const k = w.king();
    const hp0 = k.health.hp;
    let landed = 0;
    for (let n = 0; n < 6; n++) {
      const r = shuriken(w);
      if (r.applied && r.damage > 0) landed++;
      w.run(0.25, undefined, () => {
        Object.assign(w.player.pos, at(0, 0, 11));
        godMode(w);
      });
    }
    console.log(`[k8a.4] cover-thrower: ${landed} of 6 landed, ${w.events('deflect', (e) => e.targetId === k.id).length} cut`);
    expect(landed).toBeLessThanOrEqual(2);
    expect(k.deflectArmed).toBe(true);
    expect(w.events('deflect', (e) => e.targetId === k.id).length).toBeGreaterThanOrEqual(4);
    expect(k.health.hp).toBeGreaterThanOrEqual(hp0 - 2 * K.damageTakenMul * 1 - 1e-6);
  });

  it(`a thrower he truly cannot reach (down the bank): he still throws the cleaver; after 2 hits he cuts shurikens; ${KING_AI.unreachableReset} s of it → he resets (full HP)`, () => {
    const deck = at(15.3, -ASCENT.bankDrop, 5);
    const w = setup([kingSpawn()], at(4, 0, 4), ascentCampLevel(), 0, { henchmen: false });
    const k = w.king();
    w.run(1.0, undefined, () => godMode(w));
    expect(k.engaged).toBe(true);
    // the player runs there in his view (6 m/s), then throws from below the lip
    const from = { ...w.player.pos };
    const n = Math.ceil(Math.hypot(deck.x - from.x, deck.z - from.z) / 6 / DT);
    for (let i = 1; i <= n; i++) {
      const f = i / n;
      Object.assign(w.player.pos, { x: from.x + (deck.x - from.x) * f, y: f < 0.92 ? from.y : deck.y, z: from.z + (deck.z - from.z) * f });
      w.step();
      godMode(w);
    }
    w.run(1.0, undefined, () => {
      Object.assign(w.player.pos, deck);
      godMode(w);
    });
    shuriken(w);
    w.step();
    shuriken(w);
    expect(k.deflectArmed).toBe(true);
    const armedAt = w.sim.time;
    const r = shuriken(w);
    expect(r.applied).toBe(false);
    let reset = -1;
    for (let i = 0; i < Math.round((KING_AI.unreachableReset + 3) / DT) && reset < 0; i++) {
      Object.assign(w.player.pos, deck);
      w.step();
      godMode(w);
      if (w.events('bossDisengaged').length) reset = w.sim.time - armedAt;
    }
    const throws = w.events('enemyTelegraph', (e) => e.enemyId === k.id && e.kind === 'throw').length;
    console.log(`[k8a.4] bank thrower: ${throws} cleaver tells, reset ${reset.toFixed(2)} s after the deflect armed`);
    expect(throws).toBeGreaterThanOrEqual(2);
    expect(reset).toBeGreaterThanOrEqual(KING_AI.unreachableReset - DT);
    expect(reset).toBeLessThan(KING_AI.unreachableReset + 0.5);
    expect(k.health.hp).toBe(K.hp);
  }, 30_000);

  it('a PHASED player\'s hit keeps the Phase rules: he stays lost (no fresh evidence, no chip count)', () => {
    const { w } = behindTheBeam();
    const k = w.king();
    (w.player as unknown as { stealth(): StealthProfile }).stealth = () => ({ sneaking: false, hidden: true, untargetable: true, phased: true, noiseRadius: 0 });
    w.step();
    expect(k.debugInfo().lost).toBe(true);
    shuriken(w);
    w.step();
    expect(k.debugInfo().lost).toBe(true);
    expect(k.currentState()).toBe('hold');
    expect(k.deflectArmed).toBe(false);
  });
});
