// THE BANDIT KING: identity / major rules, no backstab, armour and poise, every attack (tell, damage, answer window with the
// real player, line of sight), the wall stun (palisade, crate, ledge, closed gate, thin cover), henchmen (start, waves,
// cap, entry points), enrage, engage / disengage / reset / defeat events, a phased player, determinism and cost.
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import type { Action, HitKind } from '../../core/contract';
import { BOSS_NAMES, FIXED_DT } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { box3, boxContains, distXZ } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { isBossActor } from '../shared/enemy';
import { findAssassinationTarget, findBackstabTarget, isMajorEnemy, type StealthProfile } from '../shared/perception';
import { StubPlayer } from '../shared/testing/stubs';
import { BANDIT_KING } from '../shared/tuning';
import { CAMP, campLevel, kingSpawn } from './arena';
import { KING_AI, type BanditKing, KING_TEST } from './king';
import { at, flatLevel, setup, setupReal, solid, zone, type World } from './kingkit';

// CI timing (shared, loaded runners): every test in this file gets an explicit 30 s budget — ≥ 6 × the slowest local wall
// time in the bandit suite (2.6 s) — instead of vitest's 5 s default; tests that set their own budget keep it
vi.setConfig({ testTimeout: 30_000 });

const DT = FIXED_DT;
const K = BANDIT_KING;
const steps = (s: number) => Math.round(s / DT);
const kingHits = (w: World, k: BanditKing) => w.events('hit', (p) => p.attackerId === k.id && p.targetId === w.player.id);
const KSPAWN = (x: number, z: number, yaw: number, extra = {}) => ({ id: 900, kind: 'shogun' as const, boss: 'banditKing' as const, pos: at(x, 0, z), yaw, groupId: 9, ...extra });

/** The King at (0, 0, d) facing a player at the origin (who faces +Z), flat ground, no fort (a 30 m arena round him). */
function duel(d: number, real = false, level = flatLevel(), henchmen = false) {
  const w = (real ? setupReal : setup)([KSPAWN(0, d, Math.PI)], at(0, 0, 0), level, 0, { henchmen });
  w.run(0.05);
  return { w, k: w.king() };
}
const hitKing = (w: World, k: BanditKing, kind: HitKind, damage: number, poise?: number, from: StubPlayer | World['player'] = w.player) =>
  deliverHit(w.ctx(), k, makeHit(from, k, { kind, damage, poiseDamage: poise ?? damage, knockback: 3 }));
function untilState(w: World, k: BanditKing, pred: () => boolean, input?: () => ReturnType<typeof scriptedInput>, max = 1200): number {
  let n = 0;
  while (!pred() && n < max) {
    w.step(input?.());
    n++;
  }
  return n;
}

describe('the Bandit King: identity', () => {
  it(`a boss (kind 'shogun', boss 'banditKing', ${BOSS_NAMES.banditKing}), radius ${K.radius} m, height ${K.height} m, ${K.hp} HP, major: never assassinated`, () => {
    const { w, k } = duel(8);
    const v = k.view();
    expect(v.kind).toBe('shogun');
    expect(v.boss).toBe('banditKing');
    expect(isBossActor(k)).toBe(true);
    expect(k.bossInfo()).toMatchObject({ name: BOSS_NAMES.banditKing, boss: 'banditKing', phase: 1 });
    expect(isMajorEnemy(k)).toBe(true);
    expect(k.bodyWeight).toBe(K.bodyWeight);
    const b = k.bounds();
    expect(b.max.x - b.min.x).toBeCloseTo(2 * K.radius, 6);
    expect(b.max.y - b.min.y).toBeCloseTo(K.height, 6);
    expect(k.maxHp()).toBe(K.hp);
    // a sneaking player right behind him gets no prompt
    class Sneaky extends StubPlayer {
      stealth(): StealthProfile {
        return { sneaking: true, hidden: false, noiseRadius: 0 };
      }
    }
    const s = new Sneaky({ spawn: at(0, 0, 9.3), yaw: Math.PI });
    expect(k.canBeAssassinatedBy()).toBe(false);
    expect(findAssassinationTarget(w.ctx(), s)).toBeNull();
  });

  it('IMMUNE to a backstab (the user: "bosses are completely immune and do not have the prompt at all"): unaware, from behind, in front or above, a blow does what it does to him alert', () => {
    // a SNEAKING player inside his arena, behind him: entering sneaking does not engage him (his senses would)
    class Sneaky extends StubPlayer {
      stealth(): StealthProfile {
        return { sneaking: true, hidden: false, noiseRadius: 0 };
      }
    }
    const strike = (kind: HitKind, damage: number, poise: number, yaw = 0) => {
      const w = setup([KSPAWN(0, 0, yaw)], at(0, 0, -1.6), flatLevel(), 0, { henchmen: false });
      const sn = new Sneaky({ spawn: at(0, 0, -1.6), yaw: 0 });
      w.sim.actors[0] = sn;
      w.sim.player = sn;
      if (!yaw) w.run(0.5); // (facing him he would see him within a step: there the blow comes first)
      const k = w.king();
      expect(k.engaged).toBe(false);
      expect(findAssassinationTarget(w.ctx(), sn)).toBeNull();
      expect(findBackstabTarget(w.ctx(), sn)).toBeNull();
      const first = { damage: hitKing(w, k, kind, damage, poise, sn).damage, poise: K.poise - k.poise };
      expect(k.engaged).toBe(true); // (any blow engages him, as ever)
      const before = k.poise;
      return { first, second: { damage: hitKing(w, k, kind, damage, poise, sn).damage, poise: before - k.poise } };
    };
    // a light blow: guarded, and no poise through his hyper-armour
    const light = { damage: 10 * K.damageTakenMul * K.guardedTakenMul, poise: 0 };
    for (const yaw of [0, Math.PI]) {
      const r = strike('swipe', 10, 8, yaw);
      expect(r.first.damage).toBeCloseTo(light.damage, 6);
      expect(r.first.poise).toBe(0);
      expect(r.second).toEqual(r.first);
    }
    // a drop: in full, as always, and no more than that
    const drop = strike('drop', 20, 30);
    expect(drop.first.damage).toBeCloseTo(20 * K.damageTakenMul, 6);
    expect(drop.first.poise).toBeCloseTo(30, 6);
    expect(drop.second).toEqual(drop.first);
  });

  it(`armour: × ${K.damageTakenMul}, × ${K.guardedTakenMul} outside his openings; light hits never interrupt a tell and take no poise there (hyper-armour); a poise break (${K.poise}) staggers him ${K.staggerTime} s`, () => {
    const { w, k } = duel(2.5);
    expect(k.debugStartAttack('flurry', w.ctx())).toBe(true);
    w.run(0.2);
    const r = hitKing(w, k, 'swipe', 10, 8);
    expect(r.damage).toBeCloseTo(10 * K.damageTakenMul * K.guardedTakenMul, 6);
    expect(k.poise).toBe(K.poise);
    expect(k.currentState()).toBe('tell');
    expect(k.view().telegraphCommitted).toBe(true);
    hitKing(w, k, 'spin', 30, 200);
    expect(k.currentState()).toBe('stagger');
    const n = untilState(w, k, () => k.currentState() !== 'stagger');
    expect(Math.abs(n * DT - K.staggerTime)).toBeLessThanOrEqual(2 * DT);
    expect(k.poise).toBe(K.poise);
    // in a recovery (an opening) light hits land in full and take poise
    k.debugStartAttack('flurry', w.ctx());
    untilState(w, k, () => k.currentState() === 'recover');
    const r2 = hitKing(w, k, 'swipe', 10, 8);
    expect(r2.damage).toBeCloseTo(10 * K.damageTakenMul, 6);
    expect(k.poise).toBe(K.poise - 8);
  });
});

describe('the Bandit King: CHARGE', () => {
  it(`tell 'rush' ${K.charge.telegraph} s (committed), then a ${K.charge.speed} m/s bull rush along a locked heading: a standing player 10 m away loses ${K.charge.damage} pips and is knocked down-range`, () => {
    const { w, k } = duel(10);
    expect(k.debugStartAttack('charge', w.ctx())).toBe(true);
    const tele = w.events('enemyTelegraph', (p) => p.enemyId === k.id).at(-1)!;
    expect(tele.p.kind).toBe('rush');
    expect(tele.p.duration).toBe(K.charge.telegraph);
    expect(k.view().telegraph).toBe('rush');
    const n = untilState(w, k, () => k.currentState() === 'charge');
    expect(n).toBe(steps(K.charge.telegraph) + 1);
    w.step();
    expect(k.view().anim).toBe('rush');
    w.run(1);
    const hits = kingHits(w, k);
    expect(hits).toHaveLength(1);
    expect(hits[0].p.kind).toBe('enemyRush');
    expect(hits[0].p.damage).toBe(K.charge.damage);
    expect(w.player.pos.z).toBeLessThan(0); // thrown down-range (the King came from +z)
    // he never ran further than maxDistance
    expect(10 - k.pos.z).toBeLessThanOrEqual(K.charge.maxDistance + 0.15);
  });

  it('he never tracks after the lock: a player who moves 2 m sideways after it is not hit', () => {
    const { w, k } = duel(12);
    k.debugStartAttack('charge', w.ctx());
    untilState(w, k, () => k.currentState() === 'charge');
    w.player.pos.x += 2.0;
    w.run(1.2);
    expect(kingHits(w, k)).toHaveLength(0);
  });

  for (const [name, actions, dist] of [
    ['sidestep (hold right)', 'side', 12],
    ['roll sideways', 'roll', 12],
    ['roll through the lane (forward)', 'through', 12],
    ['sidestep at his minimum range', 'side', K.charge.minRange],
    ['roll sideways at his minimum range', 'roll', K.charge.minRange],
  ] as const) {
    it(`ANSWER (real player) — ${name} (${dist} m): ≥ 8 consecutive frames of input avoid it`, () => {
      const ok: boolean[] = [];
      const tell = steps(K.charge.telegraph) + 1;
      // offsets in frames relative to the lock (negative: before it)
      for (let off = -40; off <= 20; off++) {
        const { w, k } = duel(dist, true);
        k.debugStartAttack('charge', w.ctx());
        const press = tell + off;
        for (let i = 0; i < tell + steps(1.2); i++) {
          let inp = emptyInput();
          if (actions === 'side' && i >= press) inp = scriptedInput(['right'] as Action[], [], [], 0);
          if (actions === 'roll' && i === press) inp = scriptedInput(['right'] as Action[], ['dodge'] as Action[], [], 0);
          if (actions === 'through' && i === press) inp = scriptedInput(['forward'] as Action[], ['dodge'] as Action[], [], 0);
          w.step(inp);
        }
        ok.push(kingHits(w, k).length === 0);
      }
      let best = 0;
      let run = 0;
      for (const o of ok) best = Math.max(best, (run = o ? run + 1 : 0));
      console.log(`[king] charge answer '${name}' at ${dist} m: ${best} consecutive frames (offsets −40…+20 around the lock)`);
      expect(best).toBeGreaterThanOrEqual(8);
    }, 120000);
  }

  it(`WALL STUN into a palisade: ${K.charge.wallStun} s 'stagger', damage × ${K.stunDamageMul}; he never passes through`, () => {
    const lvl = flatLevel([solid(box3(-6, 0, -4.6, 6, 3.2, -4), 'wood', 'palisade')]);
    const { w, k } = duel(8, false, lvl);
    k.debugStartAttack('charge', w.ctx());
    untilState(w, k, () => k.currentState() === 'charge');
    w.player.pos.x += 3;
    const n = untilState(w, k, () => k.currentState() === 'stun');
    expect(n).toBeLessThan(steps(1.0));
    expect(k.pos.z).toBeGreaterThan(-4 + K.radius - 0.01);
    w.step();
    expect(k.view().anim).toBe('stagger');
    const r = hitKing(w, k, 'swipe', 10, 8);
    expect(r.damage).toBeCloseTo(10 * K.damageTakenMul * K.stunDamageMul, 6);
    const m = untilState(w, k, () => k.currentState() !== 'stun');
    expect(Math.abs((m + 1) * DT - K.charge.wallStun)).toBeLessThanOrEqual(2 * DT);
  });

  it('WALL STUN into a crate stack', () => {
    const lvl = flatLevel([solid(box3(-1, 0, -3, 1, 1.6, -1.4), 'wood', 'crate')]);
    const { w, k } = duel(8, false, lvl);
    k.debugStartAttack('charge', w.ctx());
    untilState(w, k, () => k.currentState() === 'charge');
    w.player.pos.x += 3;
    untilState(w, k, () => k.currentState() === 'stun', undefined, steps(1.2));
    expect(k.currentState()).toBe('stun');
    expect(k.pos.z).toBeGreaterThan(-1.4 + K.radius - 0.01);
  });

  it(`he stops at a LEDGE or deep water and TEETERS ${KING_AI.ledgeTeeter} s (a shorter opening than a wall's 1.6 s, at the same × stunDamageMul — K8b) — never off it or in`, () => {
    for (const lvl of [flatLevel([], [], (_x, z) => (z < -2 ? -4 : 0)), flatLevel([], [zone('deepWater', box3(-20, -3, -20, 20, 0.3, -2))])]) {
      const { w, k } = duel(8, false, lvl);
      k.debugStartAttack('charge', w.ctx());
      untilState(w, k, () => k.currentState() === 'charge');
      w.player.pos.x += 3;
      untilState(w, k, () => k.currentState() !== 'charge', undefined, steps(1.2));
      expect(k.currentState()).toBe('stun');
      expect(k.pos.z).toBeGreaterThan(-2);
      expect(k.pos.z).toBeLessThan(-2 + K.radius + 0.6); // he ran to the edge
      expect(k.pos.y).toBeGreaterThan(-0.3);
      expect(w.events('wallContact', (e) => e.id === k.id)).toHaveLength(0);
      const r = hitKing(w, k, 'swipe', 10, 0);
      expect(r.damage).toBeCloseTo(10 * K.damageTakenMul * K.stunDamageMul, 6); // a real opening (K8b): × stunDamageMul, like a wall's stun
      const n = untilState(w, k, () => k.currentState() !== 'stun', undefined, steps(2));
      expect(n * DT).toBeLessThanOrEqual(KING_AI.ledgeTeeter + DT);
    }
  });

  it('a player behind thin cover is not hit (the King stops at the cover, stunned)', () => {
    const lvl = flatLevel([solid(box3(-2, 0, 1.0, 2, 2.8, 1.3), 'wood', 'screen')]);
    const { w, k } = duel(8, false, lvl);
    k.debugStartAttack('charge', w.ctx());
    w.run(K.charge.telegraph + 1.0);
    expect(kingHits(w, k)).toHaveLength(0);
    expect(k.pos.z).toBeGreaterThan(1.3);
  });

  it('a CLOSED ARENA GATE is a wall to him (toll camp: the player outside the gate)', () => {
    const lvl = campLevel({ enemies: [] });
    const w = setup([{ ...kingSpawn(), pos: at(0, 0, -6) }], at(0, 0, -19), lvl, 0, { henchmen: false });
    w.run(0.05);
    const k = w.king();
    k.notice(w.ctx(), w.player.pos, 'hit');
    w.run(0.2);
    expect(w.gates.isClosed(CAMP.fortId)).toBe(true);
    k.debugStartAttack('charge', w.ctx());
    untilState(w, k, () => k.currentState() === 'stun' || k.currentState() === 'recover', undefined, steps(2));
    expect(k.currentState()).toBe('stun');
    expect(k.pos.z).toBeGreaterThan(-14.4 + K.radius - 0.05);
    expect(kingHits(w, k)).toHaveLength(0);
  });
});

describe('the Bandit King: FLURRY', () => {
  it(`tell 'slash' ${K.flurry.telegraph} s, three swings ${K.flurry.gap} s apart (short re-tells), a step with each, recovery ${K.flurry.recover} s; a standing player is hit`, () => {
    const { w, k } = duel(2.6);
    k.debugStartAttack('flurry', w.ctx());
    const t0 = w.sim.time;
    w.run(K.flurry.telegraph + 2 * K.flurry.gap + 0.2);
    const sw = w.events('swipe', (p) => p.ownerId === k.id).map((e) => e.time - t0);
    expect(sw).toHaveLength(3);
    expect(sw[0]).toBeCloseTo(K.flurry.telegraph, 1);
    expect(sw[1] - sw[0]).toBeCloseTo(K.flurry.gap, 1);
    expect(sw[2] - sw[1]).toBeCloseTo(K.flurry.gap, 1);
    const tells = w.events('enemyTelegraph', (p) => p.enemyId === k.id);
    expect(tells.map((e) => e.p.duration as number)).toEqual([K.flurry.telegraph, K.flurry.gap - KING_AI.flurryActive, K.flurry.gap - KING_AI.flurryActive]);
    expect(kingHits(w, k).length).toBeGreaterThanOrEqual(1);
    expect(k.currentState()).toBe('recover');
    const n = untilState(w, k, () => k.currentState() !== 'recover');
    expect(Math.abs(n * DT - K.flurry.recover)).toBeLessThanOrEqual(0.2);
  });

  it('ANSWER (real player): a roll back pressed in any of ≥ 8 consecutive frames before the first swing avoids all three', () => {
    const ok: boolean[] = [];
    const first = steps(K.flurry.telegraph) + 1;
    for (let lead = 1; lead <= 30; lead++) {
      const { w, k } = duel(2.6, true);
      k.debugStartAttack('flurry', w.ctx());
      for (let i = 0; i < first + steps(1.5); i++) w.step(i === first - lead ? scriptedInput(['back'] as Action[], ['dodge'] as Action[], [], 0) : emptyInput());
      ok.push(kingHits(w, k).length === 0);
    }
    let best = 0;
    let run = 0;
    for (const o of ok) best = Math.max(best, (run = o ? run + 1 : 0));
    console.log(`[king] flurry answer 'roll back before swing 1': ${best} consecutive frames`);
    expect(best).toBeGreaterThanOrEqual(8);
  }, 60000);
});

describe('the Bandit King: LEAPING CHOP', () => {
  it(`tell 'slam' ${K.chop.telegraph} s, a landing ring (dropStart) at the player's position at take-off, ${K.chop.damage} pips within ${K.chop.radius} m`, () => {
    const { w, k } = duel(7);
    expect(k.debugStartAttack('chop', w.ctx())).toBe(true);
    expect(w.events('enemyTelegraph', (p) => p.enemyId === k.id).at(-1)!.p).toMatchObject({ kind: 'slam', duration: K.chop.telegraph });
    untilState(w, k, () => k.currentState() === 'leap');
    const ds = w.events('dropStart', (p) => p.ownerId === k.id).at(-1)!;
    expect(ds.p.radius).toBe(K.chop.radius);
    expect(ds.p.duration).toBe(KING_AI.leapFlight);
    expect(distXZ(ds.p.to as never, w.player.pos)).toBeLessThan(1.6); // on the player (clipped by his body)
    w.run(KING_AI.leapFlight + 0.1);
    const h = kingHits(w, k);
    expect(h).toHaveLength(1);
    expect(h[0].p.damage).toBe(K.chop.damage);
  });

  it('ANSWER (real player): running out of the ring — starting in any of ≥ 8 consecutive frames — avoids it', () => {
    const ok: boolean[] = [];
    const tell = steps(K.chop.telegraph) + 1;
    for (let off = -10; off <= 30; off++) {
      const { w, k } = duel(7, true);
      k.debugStartAttack('chop', w.ctx());
      for (let i = 0; i < tell + steps(1.0); i++) w.step(i >= tell + off ? scriptedInput(['right'] as Action[], [], [], 0) : emptyInput());
      ok.push(kingHits(w, k).length === 0);
    }
    let best = 0;
    let run = 0;
    for (const o of ok) best = Math.max(best, (run = o ? run + 1 : 0));
    console.log(`[king] leap answer 'run out of the ring': ${best} consecutive frames (offsets −10…+30 around take-off)`);
    expect(best).toBeGreaterThanOrEqual(8);
  }, 60000);
});

describe('the Bandit King: CLEAVER THROW', () => {
  it(`tell 'throw' ${K.cleaverThrow.telegraph} s, one cleaver (ProjectileView.kind 'cleaver') through the kit's factory: a standing player loses ${K.cleaverThrow.damage} pip; cooldown ${K.cleaverThrow.cooldown} s; a strafe avoids it`, () => {
    let { w, k } = duel(12, true);
    expect(k.debugStartAttack('throw', w.ctx())).toBe(true);
    expect(w.events('enemyTelegraph', (p) => p.enemyId === k.id).at(-1)!.p).toMatchObject({ kind: 'throw', duration: K.cleaverThrow.telegraph });
    w.run(K.cleaverThrow.telegraph + 0.05);
    expect(w.events('throw', (p) => p.ownerId === k.id).at(-1)!.p.kind).toBe('cleaver');
    expect(w.sim.projectiles.some((p) => p.view().kind === 'cleaver')).toBe(true);
    w.run(1.2);
    expect(kingHits(w, k)).toHaveLength(1);
    // strafing from the release on avoids it
    ({ w, k } = duel(12, true));
    k.debugStartAttack('throw', w.ctx());
    w.run(K.cleaverThrow.telegraph + 0.02);
    w.run(1.2, scriptedInput(['right'] as Action[], [], [], 0));
    expect(kingHits(w, k)).toHaveLength(0);
  });
});

describe('the Bandit King: henchmen, waves, enrage', () => {
  it(`${K.henchmen.start} henchmen from the start (his squad), ${K.henchmen.waveSizes[0]} more at 66 % and ${K.henchmen.waveSizes[1]} at 33 % — never more than ${K.henchmen.maxAlive} alive — vaulting in at the camp's entrances, landing inside the courtyard`, () => {
    const lvl = campLevel();
    const w = setup([kingSpawn()], at(0, 0, -10), lvl, 0);
    w.run(0.1);
    const k = w.king();
    expect(w.bandits()).toHaveLength(K.henchmen.start);
    expect(w.bandits().every((b) => b.groupId === k.groupId)).toBe(true);
    w.run(0.5);
    expect(k.engaged).toBe(true); // the player is inside the arena
    k.debugSetHpFrac(0.6);
    w.run(0.1);
    let live = w.bandits().filter((b) => b.alive());
    expect(live.length).toBe(K.henchmen.maxAlive); // 3 + 2 capped at 4
    const vaulters = w.bandits().slice(K.henchmen.start);
    expect(vaulters.length).toBe(1);
    w.run(1);
    for (const v of vaulters) {
      expect(boxContains(k.courtyard, v.pos)).toBe(true);
      expect(v.awareness()).toBe('alert');
    }
    // kill two, then the 33 % wave brings two
    for (const b of live.slice(0, 2)) deliverHit(w.ctx(), b, makeHit(w.player, b, { kind: 'swipe', damage: 99, knockback: 1 }));
    k.debugSetHpFrac(0.3);
    w.run(0.1);
    live = w.bandits().filter((b) => b.alive());
    expect(live.length).toBe(K.henchmen.maxAlive);
    expect(k.bossInfo().phase).toBe(3);
  });

  it(`ENRAGE below ${K.enrageBelow * 100} %: tells × ${K.enrageTellMul} and two charges in a row`, () => {
    const { w, k } = duel(11);
    k.debugSetHpFrac(0.3);
    k.debugStartAttack('charge', w.ctx());
    expect(w.events('enemyTelegraph', (p) => p.enemyId === k.id).at(-1)!.p.duration).toBeCloseTo(K.charge.telegraph * K.enrageTellMul, 9);
    untilState(w, k, () => k.currentState() === 'charge');
    w.player.pos.x += 4; // out of the first lane
    w.run(2.0);
    const rush = w.events('enemyTelegraph', (p) => p.enemyId === k.id && p.kind === 'rush');
    expect(rush.length).toBeGreaterThanOrEqual(2);
    expect(rush[1].time - rush[0].time).toBeLessThan(K.charge.telegraph + K.charge.maxDistance / K.charge.speed + KING_AI.chargeChainPause + 0.3);
  });
});

describe('the Bandit King: engagement', () => {
  // the camp before the open-arena ruling (the leash and its reset): KING_TEST.legacyCamp, the bench's "old" side
  beforeEach(() => void (KING_TEST.legacyCamp = true));
  afterEach(() => void (KING_TEST.legacyCamp = false));
  it('dormant until the player enters his arena: bossEngaged { boss } on every engagement; the gate closes', () => {
    const w = setup([kingSpawn()], at(0, 0, -24), campLevel(), 0);
    w.run(1);
    const k = w.king();
    expect(k.engaged).toBe(false);
    w.player.pos.z = -12;
    w.run(0.3);
    expect(k.engaged).toBe(true);
    const e = w.events('bossEngaged');
    expect(e).toHaveLength(1);
    expect(e[0].p).toMatchObject({ enemyId: k.id, fortId: CAMP.fortId, boss: 'banditKing', name: BOSS_NAMES.banditKing });
    expect(w.gates.isClosed(CAMP.fortId)).toBe(true);
  });

  it(`leaving the arena alive beyond his leash (${K.leash} m): bossDisengaged and a FULL reset (HP, henchmen back to ${K.henchmen.start}, walks home); engaging again re-emits bossEngaged`, () => {
    const w = setup([kingSpawn()], at(0, 0, -10), campLevel(), 0);
    w.run(0.5);
    const k = w.king();
    expect(k.engaged).toBe(true);
    k.debugSetHpFrac(0.5);
    w.run(0.2);
    for (const b of w.bandits().filter((b) => b.alive()).slice(0, 3)) deliverHit(w.ctx(), b, makeHit(w.player, b, { kind: 'swipe', damage: 99, knockback: 1 }));
    w.player.pos.z = -45; // gone, alive
    w.run(0.2);
    expect(w.events('bossDisengaged')).toHaveLength(1);
    expect(k.hp()).toBe(K.hp);
    expect(k.bossInfo().phase).toBe(1);
    w.run(8);
    expect(w.bandits().filter((b) => b.alive()).length).toBe(K.henchmen.start);
    expect(distXZ(k.pos, CAMP.kingPos)).toBeLessThan(0.8);
    expect(k.currentState()).toBe('dormant');
    w.player.pos.z = -10;
    w.run(0.3);
    expect(w.events('bossEngaged')).toHaveLength(2);
  });

  it('the player dying disengages him; his death emits bossDefeated { boss } once', () => {
    let w = setup([kingSpawn()], at(0, 0, -10), campLevel(), 0);
    w.run(0.5);
    w.player.health.damage(99);
    w.run(0.1);
    expect(w.events('bossDisengaged')).toHaveLength(1);
    w = setup([kingSpawn()], at(0, 0, -10), campLevel(), 0, { henchmen: false });
    w.run(0.5);
    const k = w.king();
    deliverHit(w.ctx(), k, makeHit(w.player, k, { kind: 'swipe', damage: 9999, knockback: 1 }));
    deliverHit(w.ctx(), k, makeHit(w.player, k, { kind: 'swipe', damage: 9999, knockback: 1 }));
    w.run(0.5);
    const d = w.events('bossDefeated');
    expect(d).toHaveLength(1);
    expect(d[0].p).toMatchObject({ enemyId: k.id, fortId: CAMP.fortId, boss: 'banditKing' });
    expect(w.gates.isClosed(CAMP.fortId)).toBe(false);
  });

  it('a PHASED player is lost, not gone: engaged (no reset, gate shut, no poise regen), one flurry at the last known position within 1.5 s, then he holds the centre; henchmen search', () => {
    class Ghost extends StubPlayer {
      phased = false;
      stealth(): StealthProfile {
        return this.phased ? { sneaking: false, hidden: true, untargetable: true, phased: true, noiseRadius: 0 } : super.stealth();
      }
    }
    const w = setup([kingSpawn()], at(0, 0, -10), campLevel(), 0);
    const g = new Ghost({ spawn: at(2, 0, 3), yaw: 0 });
    w.sim.actors[0] = g;
    w.sim.player = g;
    w.run(1.0);
    const k = w.king();
    expect(k.engaged).toBe(true);
    // wait until he is free to act, then the player phases
    untilState(w, k, () => k.currentState() === 'approach');
    hitKing(w, k, 'swipe', 1, 30, g);
    const poise = k.poise;
    g.phased = true;
    const lostAt = w.sim.time;
    const where = { ...g.pos };
    g.pos.x = -10;
    g.pos.z = -10;
    w.run(2.0);
    const fl = w.events('enemyTelegraph', (p) => p.enemyId === k.id && p.kind === 'slash' && (p.duration as number) === K.flurry.telegraph).filter((e) => e.time >= lostAt);
    expect(fl).toHaveLength(1);
    expect(fl[0].time - lostAt).toBeLessThanOrEqual(KING_AI.lostFlurryWithin + 1e-6);
    w.run(4);
    expect(k.engaged).toBe(true);
    expect(w.events('bossDisengaged')).toHaveLength(0);
    expect(w.gates.isClosed(CAMP.fortId)).toBe(true);
    expect(k.currentState()).toBe('hold');
    expect(k.poise).toBeLessThanOrEqual(poise + 1e-6);
    expect(w.bandits().filter((b) => b.alive()).every((b) => b.awareness() !== 'alert')).toBe(true);
    void where;
    // he perceives him again → the fight resumes
    g.phased = false;
    g.pos.x = k.pos.x;
    g.pos.z = k.pos.z - 4;
    w.run(0.5);
    expect(k.currentState()).not.toBe('hold');
  });
});

describe('the Bandit King: determinism, cost', () => {
  it('two identical full fights (henchmen, real player mashing) produce identical logs', () => {
    const go = () => {
      const w = setupReal([kingSpawn()], at(0, 0, -6), campLevel(), 0);
      w.run(8, (t) => (Math.floor(t * 4) % 3 ? scriptedInput(['forward'] as Action[], ['attack'] as Action[], [], 0) : scriptedInput(['left'] as Action[], [], [], 0)));
      return JSON.stringify(w.log.map((e) => [e.type, e.time.toFixed(4)]));
    };
    expect(go()).toBe(go());
  }, 60000);

  it('cost: ms per step of the full fight (printed; asserted only with RN_BENCH=1)', () => {
    const w = setup([kingSpawn()], at(0, 0, -6), campLevel(), 0, { check: false });
    w.run(0.5);
    const n = 600;
    const t0 = performance.now();
    w.run(n * DT, (t) => scriptedInput([Math.floor(t) % 2 ? 'left' : 'right'] as Action[], [], [], 0));
    const ms = (performance.now() - t0) / n;
    console.log(`[king] cost: ${ms.toFixed(3)} ms / step (King + henchmen + stub player)`);
    if ((globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.RN_BENCH === '1') expect(ms).toBeLessThan(1);
  });
});
