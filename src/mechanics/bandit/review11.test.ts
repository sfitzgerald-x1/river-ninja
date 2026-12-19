// K8a.4 — CHIP FROM COVER: a damaging hit is fresh evidence (he leaves 'hold' and seeks its source); hits he cannot
// answer (from a player he cannot perceive or reach) arm a deflect from the second within 6 s — thrown projectiles are
// cut out of the air until he perceives a reachable player; 20 s of that pressure and he resets the encounter.
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import type { Actor, EnemySpawn, HitKind, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, type Vec3 } from '../../core/math';
import { deliverHit, makeHit, type MechanicsHitInfo } from '../shared/damage';
import { fireField } from '../shared/fire';
import type { StealthProfile } from '../shared/perception';
import { BANDIT_KING } from '../shared/tuning';
import { kingSpawn } from './arena';
import { ASCENT, ascentCampLevel, ascentSpawns as ascentSpawnsK } from './ascent';
import { KING_AI, KING_TEST } from './king';
import { at, setup, type World } from './kingkit';

// CI timing (shared, loaded runners): every test in this file gets an explicit 30 s budget — ≥ 6 × the slowest local wall
// time in the bandit suite (2.6 s) — instead of vitest's 5 s default; tests that set their own budget keep it
vi.setConfig({ testTimeout: 30_000 });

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
  // the camp before the open-arena ruling (the leash and its reset): KING_TEST.legacyCamp, the bench's "old" side
  beforeEach(() => void (KING_TEST.legacyCamp = true));
  afterEach(() => void (KING_TEST.legacyCamp = false));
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

describe('K8a.5: the chip-timeout reset is LATCHED through the return to camp', () => {
  // the chip-timeout reset and its latch exist only in the camp before the open-arena ruling (ruling 4 removed them):
  // KING_TEST.legacyCamp
  beforeEach(() => void (KING_TEST.legacyCamp = true));
  afterEach(() => void (KING_TEST.legacyCamp = false));
  it('the reviewer repro: engaged near the north opening, the player throws from (0, 0, 21) until the deflect arms, then stands still — ONE bossDisengaged, no bossEngaged while he stays (shurikens still cut), three seated unaware henchmen, 420 HP; then he walks into the camp → the fight starts (one bossEngaged)', () => {
    const w = setup([...ascentSpawnsK()], at(0, 0, 10), ascentCampLevel(), Math.PI);
    const k = w.king();
    w.run(0.6, undefined, () => godMode(w));
    expect(k.engaged).toBe(true);
    const spot = at(0, 0, 21);
    // he backs out north (in view), then throws: the 2nd unanswerable hit arms the deflect
    w.run(1.5, undefined, () => {
      Object.assign(w.player.pos, spot);
      godMode(w);
    });
    let n = 0;
    while (!k.deflectArmed && n++ < 10) {
      shuriken(w);
      w.run(0.3, undefined, () => {
        Object.assign(w.player.pos, spot);
        godMode(w);
      });
    }
    expect(k.deflectArmed).toBe(true);
    const engagedBefore = w.events('bossEngaged').length;
    // stands still, no more throws: the 20 s timeout, then 25 s more on the same spot (one more shuriken half-way)
    for (let i = 0; i < Math.round(45 / DT); i++) {
      Object.assign(w.player.pos, spot);
      w.step();
      godMode(w);
      if (i === Math.round(35 / DT)) expect(shuriken(w).applied).toBe(false);
    }
    expect(w.events('bossDisengaged')).toHaveLength(1);
    expect(w.events('bossEngaged').length).toBe(engagedBefore);
    expect(k.engaged).toBe(false);
    expect(k.health.hp).toBe(K.hp);
    const hench = w.bandits().filter((b) => b.alive());
    const dis = w.events('bossDisengaged')[0]?.time ?? 0;
    console.log('[k8a.5] after the reset:', JSON.stringify(w.events('awareness').filter((e) => e.time >= dis).map((e) => [e.time.toFixed(2), e.p.enemyId, e.p.level, e.p.reason])), hench.map((h) => [h.id, h.awareness(), h.isSeated(), h.pos.x.toFixed(1), h.pos.z.toFixed(1)]));
    expect(hench).toHaveLength(3);
    for (const h of hench) {
      expect(h.awareness()).toBe('unaware');
      expect(h.isSeated()).toBe(true);
    }
    // he walks into the camp: the fight starts normally
    const from = { ...spot };
    const to = at(0, 0, 4);
    const steps = Math.ceil(Math.hypot(to.z - from.z, to.x - from.x) / 4 / DT);
    for (let i = 1; i <= steps + Math.round(2 / DT); i++) {
      const f = Math.min(1, i / steps);
      Object.assign(w.player.pos, { x: from.x, y: 0, z: from.z + (to.z - from.z) * f });
      w.step();
      godMode(w);
    }
    expect(w.events('bossEngaged').length).toBe(engagedBefore + 1);
    expect(k.engaged).toBe(true);
  }, 60_000);
});

/** The K8a.5 repro up to the chip-timeout reset: the player stands at (0, 0, 21) after arming the deflect. */
function latchedReset(): { w: World; spot: Vec3 } {
  const w = setup([...ascentSpawnsK()], at(0, 0, 10), ascentCampLevel(), Math.PI);
  const k = w.king();
  const spot = at(0, 0, 21);
  const hold = () => {
    Object.assign(w.player.pos, spot);
    godMode(w);
  };
  w.run(0.6, undefined, () => godMode(w));
  w.run(1.5, undefined, hold);
  let n = 0;
  while (!k.deflectArmed && n++ < 10) {
    shuriken(w);
    w.run(0.3, undefined, hold);
  }
  expect(k.deflectArmed).toBe(true);
  for (let i = 0; i < Math.round(22 / DT) && !w.events('bossDisengaged').length; i++) {
    hold();
    w.step();
    godMode(w);
  }
  expect(w.events('bossDisengaged')).toHaveLength(1);
  expect(k.resetLatched).toBe(true);
  return { w, spot };
}

describe('K8a.6: the latch protects the returning camp, and every exit ends it', () => {
  // the chip-timeout reset and its latch exist only in the camp before the open-arena ruling (ruling 4 removed them):
  // KING_TEST.legacyCamp
  beforeEach(() => void (KING_TEST.legacyCamp = true));
  afterEach(() => void (KING_TEST.legacyCamp = false));
  it('(a) the reviewer repro: from (0, 0, 21) a shuriken every 6 s at a RETURNING guard — each is cut (no damage, no alert); at 45 s all three sit unaware', () => {
    const { w, spot } = latchedReset();
    const hench = w.bandits().filter((b) => b.alive());
    expect(hench).toHaveLength(3);
    let cut = 0;
    for (let i = 0; i < Math.round(45 / DT); i++) {
      Object.assign(w.player.pos, spot);
      if (i % Math.round(6 / DT) === 0) {
        const g = hench[(i / Math.round(6 / DT)) % 3];
        const r = deliverHit(w.ctx(), g, makeHit(w.player, g, { kind: 'shuriken', damage: 1, knockback: 0 }));
        if (!r.applied) cut++;
      }
      w.step();
      godMode(w);
    }
    console.log(`[k8a.6] slow shurikens at the returning guards: ${cut} cut`);
    expect(cut).toBeGreaterThanOrEqual(7);
    expect(w.bandits().filter((b) => b.alive())).toHaveLength(3);
    for (const h of hench) {
      expect(h.health.hp).toBe(h.health.max);
      expect(h.awareness()).toBe('unaware');
      expect(h.isSeated()).toBe(true);
    }
    expect(w.events('bossEngaged')).toHaveLength(1); // the first engagement only
  }, 60_000);

  it('(b) the BLADE exit: a swipe from just beyond the north edge during his return ends the latch — one new engagement, and no guard keeps ignoring the player outside', () => {
    const { w } = latchedReset();
    const k = w.king();
    const engaged0 = w.events('bossEngaged').length;
    const edge = at(k.pos.x, 0, 14.4 + 0.6);
    Object.assign(w.player.pos, edge);
    deliverHit(w.ctx(), k, makeHit(w.player, k, { kind: 'swipe', damage: 5, knockback: 0 }));
    expect(k.resetLatched).toBe(false);
    w.run(3, undefined, () => {
      Object.assign(w.player.pos, edge);
      godMode(w);
    });
    expect(w.events('bossEngaged').length).toBe(engaged0 + 1);
    for (const h of w.bandits().filter((b) => b.alive())) expect(!!h.ignorePlayer?.(edge)).toBe(false);
  }, 60_000);
});

/** The player's Fire bolt: a THROWN hit (shared isThrownHit — combat marks its direct hit and burst `thrown: true`). */
const fire = (w: World, target: Actor, knockback = 6) => deliverHit(w.ctx(), target, { ...makeHit(w.player, target, { kind: 'fire' as HitKind, damage: 18, knockback }), thrown: true } as MechanicsHitInfo);

describe('K8b.2 addendum: the player\'s FIRE is a projectile (isThrownHit)', () => {
  // the camp before the open-arena ruling (the leash and its reset): KING_TEST.legacyCamp, the bench's "old" side
  beforeEach(() => void (KING_TEST.legacyCamp = true));
  afterEach(() => void (KING_TEST.legacyCamp = false));
  it('cut when the deflect is armed (no damage); lands in an ordinary fight', () => {
    const { w } = behindTheBeam();
    const k = w.king();
    shuriken(w);
    w.step();
    shuriken(w);
    expect(k.deflectArmed).toBe(true);
    const hp = k.health.hp;
    expect(fire(w, k).applied).toBe(false);
    expect(k.health.hp).toBe(hp);
    // an ordinary fight: open ground, perceived, reachable
    const w2 = setup([kingSpawn()], at(4, 0, 4), ascentCampLevel(), 0, { henchmen: false });
    w2.run(0.5);
    const k2 = w2.king();
    const hp2 = k2.health.hp;
    const r = fire(w2, k2);
    expect(r.applied).toBe(true);
    expect(k2.health.hp).toBeLessThan(hp2);
  });

  it('cut at a returning guard while his reset is latched (no damage, no alert)', () => {
    const { w, spot } = latchedReset();
    Object.assign(w.player.pos, spot);
    const g = w.bandits().filter((b) => b.alive())[0];
    const hp = g.health.hp;
    expect(fire(w, g).applied).toBe(false);
    expect(g.health.hp).toBe(hp);
    expect(g.awareness()).toBe('unaware');
  });

  it('Fire\'s push never moves the King (poise only); it pushes a grunt under its forced-move rules', () => {
    const w = setup([kingSpawn()], at(4, 0, 4), ascentCampLevel(), 0, { henchmen: false });
    w.run(0.5);
    const k = w.king();
    const v0 = { x: (k as unknown as { vel: Vec3 }).vel.x, z: (k as unknown as { vel: Vec3 }).vel.z };
    fire(w, k, 12);
    const v1 = (k as unknown as { vel: Vec3 }).vel;
    expect(v1.x).toBe(v0.x);
    expect(v1.z).toBe(v0.z);
    // a grunt in the open is pushed
    const w2 = setup([{ id: 700, kind: 'ninja', class: 'bandit', pos: at(0, 0, 3), yaw: Math.PI, groupId: 70 } as EnemySpawn], at(0, 0, 0), ascentCampLevel(), 0, { henchmen: false });
    w2.run(0.2);
    const g = w2.bandits()[0];
    const z0 = g.pos.z;
    fire(w2, g, 12);
    w2.run(0.4);
    expect(g.pos.z - z0).toBeGreaterThan(0.3);
  });
});

describe('K8b.3: a burn tick never breaks the reset latch', () => {
  // the chip-timeout reset and its latch exist only in the camp before the open-arena ruling (ruling 4 removed them):
  // KING_TEST.legacyCamp
  beforeEach(() => void (KING_TEST.legacyCamp = true));
  afterEach(() => void (KING_TEST.legacyCamp = false));
  it('after the chip reset from (0, 0, 21), a player-owned fire patch under the returning King: it burns him, but no bossEngaged and the latch holds', () => {
    const { w, spot } = latchedReset();
    const k = w.king();
    const engaged0 = w.events('bossEngaged').length;
    const field = fireField(w.sim.physics);
    field.ignite(w.ctx(), { ownerId: w.player.id, faction: 'player', pos: { ...k.pos }, radius: 2.5, duration: 3, hitKind: 'fire' });
    const hp0 = k.health.hp;
    for (let i = 0; i < Math.round(2 / DT); i++) {
      Object.assign(w.player.pos, spot);
      field.update(w.ctx());
      w.step();
      godMode(w);
    }
    console.log(`[k8b.3] burn under the returning King: ${(hp0 - k.health.hp).toFixed(2)} HP burned; latched ${k.resetLatched}`);
    expect(k.health.hp).toBeLessThan(hp0);
    expect(k.resetLatched).toBe(true);
    expect(w.events('bossEngaged').length).toBe(engaged0);
  });
});
