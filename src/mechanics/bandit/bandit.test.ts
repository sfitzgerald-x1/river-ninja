// The bandit grunt: the swing (telegraph, damage, dodge window with the real player, walls), flinch / stagger / push /
// knockdown rules, sitting (senses, stand-up, assassination), squad admission and spacing, footing, corpses,
// determinism and cost. StubPlayer unless noted.
import { describe, expect, it, vi } from 'vitest';
import type { Action, HitInfo, HitKind } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { box3, distXZ, Rng } from '../../core/math';
import { squadFor } from '../enemies';
import { deliverHit, makeHit } from '../shared/damage';
import { hasCorpse } from '../shared/enemy';
import { findAssassinationTarget, type StealthProfile } from '../shared/perception';
import { StubPlayer, stubShuriken } from '../shared/testing/stubs';
import { BANDIT, COMBAT, KNOCKDOWN, NINJA } from '../shared/tuning';
import { BANDIT_AI, type BanditActor } from './bandit';
import { ANIM_GET_UP, ANIM_KNOCKDOWN } from './common';
import { at, flatLevel, setup, setupReal, solid, spawn, zone, type World } from './testkit';

// CI timing (shared, loaded runners): every test in this file gets an explicit 30 s budget — ≥ 6 × the slowest local wall
// time in the bandit suite (2.6 s) — instead of vitest's 5 s default; tests that set their own budget keep it
vi.setConfig({ testTimeout: 30_000 });

const DT = FIXED_DT;
const steps = (s: number) => Math.round(s / DT);
const S = BANDIT.swing;
const banditHits = (w: World, b: BanditActor) => w.events('hit', (p) => p.attackerId === b.id && p.targetId === w.player.id);

/** A bandit at distance `d` straight ahead of a player facing +Z (it faces him). */
function duel(d: number, real = false, level = flatLevel()) {
  const w = (real ? setupReal : setup)([spawn(301, at(0, 0, d), Math.PI)], at(0, 0, 0), level, 0);
  w.run(0.05);
  return { w, b: w.bandits()[0] };
}
const hitBandit = (w: World, b: BanditActor, kind: HitKind | 'legSweep', damage = 1, heavy = false, knockback = 3) =>
  deliverHit(w.ctx(), b, makeHit(w.player, b, { kind: kind as HitKind, damage, heavy, knockback }) as HitInfo);

function countWhile(w: World, pred: () => boolean, input?: () => ReturnType<typeof scriptedInput>, max = 900): number {
  let n = 0;
  while (pred() && n < max) {
    w.step(input?.());
    n++;
  }
  return n;
}

describe('bandit grunt: identity', () => {
  it("is a 'ninja' of class 'bandit' with BANDIT.hp (proposed for BANDIT.hp), leaves a corpse that expires after NINJA.corpseTime", () => {
    const { w, b } = duel(5);
    const v = b.view();
    expect(v.kind).toBe('ninja');
    expect(v.ninjaClass).toBe('bandit');
    expect(b.maxHp()).toBe(BANDIT.hp);
    expect(hasCorpse(b)).toBe(true);
    hitBandit(w, b, 'swipe', 100);
    expect(b.alive()).toBe(false);
    expect(b.corpseExpired()).toBe(false);
    w.run(NINJA.corpseTime + 0.1);
    expect(b.corpseExpired()).toBe(true);
    expect(b.view().anim).toBe('dead');
  });
});

describe('bandit grunt: the swing', () => {
  it(`telegraph 'slash' of ${S.telegraph} s, view.telegraph only in the wind-up, telegraphCommitted from ${BANDIT.commitFrac * 100} % of it; a standing player loses ${S.damage} pip; recovery ${S.recover} s`, () => {
    const { w, b } = duel(1.8);
    expect(b.debugStartSwing(w.ctx())).toBe(true);
    const tele = w.events('enemyTelegraph', (p) => p.enemyId === b.id).at(-1)!;
    expect(tele.p.kind).toBe('slash');
    expect(tele.p.duration).toBe(S.telegraph);
    let wind = 0;
    while (b.debug().action === 'windup') {
      const v = b.view();
      expect(v.telegraph).toBe('slash');
      expect(v.telegraphCommitted).toBe(b.committedSwing() ? true : undefined);
      expect(v.attackPhase).toBe('startup');
      w.step();
      wind++;
    }
    expect(wind).toBe(steps(S.telegraph) + 1);
    expect(b.view().telegraph).toBeUndefined();
    const act = countWhile(w, () => b.debug().action === 'active');
    expect(Math.abs(act * DT - S.active)).toBeLessThanOrEqual(DT + 1e-9);
    expect(banditHits(w, b)).toHaveLength(1);
    expect(w.player.hp()).toBe(5 - S.damage);
    const rec = countWhile(w, () => b.debug().action === 'recover');
    expect(Math.abs(rec * DT - S.recover)).toBeLessThanOrEqual(DT + 1e-9);
    expect(b.debug().cooldown).toBeGreaterThan(S.cooldown * 0.8);
  });

  it(`wide: ${S.arcDeg}° / ${S.bladeReach} m blade (B-REACH) — a player 60° to its side at 1.6 m is hit`, () => {
    for (const [x, z, hit] of [[1.4, 0.8, true]] as [number, number, boolean][]) {
      const w = setup([spawn(301, at(0, 0, 0), 0)], at(x, 0, z), flatLevel(), Math.PI);
      w.run(0.05);
      const b = w.bandits()[0];
      b.debugStartSwing(w.ctx());
      w.run(S.telegraph + S.active + 0.1);
      expect(banditHits(w, b).length > 0).toBe(hit);
      const wd = b.wedge();
      expect(wd.radius).toBe(S.bladeReach);
      expect(wd.arc).toBeCloseTo((S.arcDeg * Math.PI) / 180, 9);
    }
  });

  it('walls block it: a player behind thin cover inside the wedge is not hit', () => {
    const lvl = flatLevel([solid(box3(-2, 0, 0.9, 2, 2.5, 1.05))]);
    const w = setup([spawn(301, at(0, 0, 0), 0)], at(0, 0, 1.6), lvl, Math.PI);
    w.run(0.05);
    const b = w.bandits()[0];
    b.debugStartSwing(w.ctx());
    w.run(S.telegraph + S.active + S.recover);
    expect(banditHits(w, b)).toHaveLength(0);
  });

  it('DODGE WINDOW (real player): a roll pressed in any of ≥ 8 consecutive frames before the strike avoids it (i-frames or out of reach)', () => {
    const ok: boolean[] = [];
    const maxLead = steps(S.telegraph);
    for (let lead = 1; lead <= maxLead; lead++) {
      const { w, b } = duel(1.7, true);
      b.debugStartSwing(w.ctx());
      const strikeAt = steps(S.telegraph) + 1;
      const press = strikeAt - lead;
      for (let i = 0; i < strikeAt + steps(S.active) + 6; i++) {
        const dodge = i === press;
        const input = scriptedInput(dodge ? (['back'] as Action[]) : [], dodge ? (['dodge'] as Action[]) : [], [], 0);
        w.step(input);
      }
      ok.push(banditHits(w, b).length === 0);
    }
    let best = 0;
    let run = 0;
    for (const o of ok) best = Math.max(best, (run = o ? run + 1 : 0));
    console.log(`[bandit] swing dodge window (roll back): ${best} consecutive frames of ${maxLead}`);
    expect(best).toBeGreaterThanOrEqual(8);
  }, 60000);

  it('a standing-still control is hit (real player)', () => {
    const { w, b } = duel(1.7, true);
    b.debugStartSwing(w.ctx());
    w.run(S.telegraph + S.active + 0.1);
    expect(banditHits(w, b)).toHaveLength(1);
  });
});

describe('bandit grunt: reactions', () => {
  it('FLINCHES on a light hit before its commit point: no strike, the slash slot and the token go back', () => {
    const { w, b } = duel(1.8);
    b.debugStartSwing(w.ctx());
    w.run(S.telegraph * 0.4);
    const sq = squadFor(w.sim.physics, 1);
    expect(sq.melee.has(b.id)).toBe(true);
    hitBandit(w, b, 'swipe', 5);
    expect(b.debug().action).toBe('hurt');
    expect(sq.melee.has(b.id)).toBe(false);
    expect(sq.canSlash(999, w.sim.time + S.telegraph * 0.1)).toBe(true);
    w.run(0.5);
    expect(banditHits(w, b)).toHaveLength(0);
    // a light hit inside the flinch immunity damages but does not flinch it; after it, it flinches again
    hitBandit(w, b, 'swipe', 5);
    expect(b.debug().action).not.toBe('hurt');
    w.run(BANDIT.flinchImmunity);
    hitBandit(w, b, 'swipe', 5);
    expect(b.debug().action).toBe('hurt');
  });

  it('a heavy hit staggers it (NINJA.staggerTime)', () => {
    const { w, b } = duel(1.8);
    hitBandit(w, b, 'swipe', 5, true);
    expect(b.debug().action).toBe('stagger');
    const n = countWhile(w, () => b.debug().action === 'stagger');
    expect(Math.abs(n * DT - NINJA.staggerTime)).toBeLessThanOrEqual(2 * DT);
  });

  it("a sprint attack's push (9 m/s along the heading) carries it ≈ 2 m", () => {
    const { w, b } = duel(1.8);
    const z0 = b.pos.z;
    hitBandit(w, b, 'swipe', 12, false, 9);
    let d = 0;
    w.run(0.6, undefined, () => (d = Math.max(d, b.pos.z - z0)));
    console.log(`[bandit] sprint-attack push travel ${d.toFixed(2)} m`);
    expect(d).toBeGreaterThan(1.5);
    expect(d).toBeLessThan(3);
  });

  it('a push never carries it into deep water or off a drop deeper than 1.5 m', () => {
    // deep water 1 m behind it
    let lvl = flatLevel([], [zone('deepWater', box3(-5, -3, 3.0, 5, 0.2, 10))]);
    let { w, b } = duel(1.8, false, lvl);
    hitBandit(w, b, 'swipe', 5, true, 14);
    w.run(1.2);
    expect(b.pos.z).toBeLessThan(3.0 - 0.3);
    // a 3 m drop 1 m behind it (terrain falls away)
    lvl = flatLevel([], [], (_x, z) => (z > 2.8 ? -3 : 0));
    ({ w, b } = duel(1.8, false, lvl));
    hitBandit(w, b, 'swipe', 5, true, 14);
    w.run(1.2);
    expect(b.pos.y).toBeGreaterThan(-0.5);
  });

  it(`KNOCKDOWN (leg cut): ${KNOCKDOWN.down} s down + ${KNOCKDOWN.getUp} s up, cannot act, tokens released, hits never extend it, then ${KNOCKDOWN.immunity} s of immunity (a cut only flinches)`, () => {
    const { w, b } = duel(1.8);
    b.debugStartSwing(w.ctx());
    w.run(0.2);
    const sq = squadFor(w.sim.physics, 1);
    expect(sq.melee.has(b.id)).toBe(true);
    hitBandit(w, b, 'legSweep', 8);
    expect(b.debug().action).toBe('down');
    w.step();
    expect(b.view().anim).toBe(ANIM_KNOCKDOWN);
    expect(sq.melee.has(b.id)).toBe(false);
    // a hit mid-down: damage only, no extension
    w.run(0.3);
    hitBandit(w, b, 'swipe', 5);
    hitBandit(w, b, 'legSweep', 1);
    let n = countWhile(w, () => b.debug().action === 'down');
    expect(Math.abs((n + steps(0.3) + 1) * DT - KNOCKDOWN.down)).toBeLessThanOrEqual(2 * DT);
    expect(b.view().anim).toBe(ANIM_GET_UP);
    n = countWhile(w, () => b.debug().action === 'getUp');
    expect(Math.abs(n * DT - KNOCKDOWN.getUp)).toBeLessThanOrEqual(2 * DT);
    expect(banditHits(w, b)).toHaveLength(0);
    // immunity: another leg cut only flinches
    expect(b.debug().knockdownImmunity).toBeGreaterThan(KNOCKDOWN.immunity - 0.1);
    hitBandit(w, b, 'legSweep', 1);
    expect(b.debug().action).toBe('hurt');
    w.run(KNOCKDOWN.immunity + 0.1);
    hitBandit(w, b, 'legSweep', 1);
    expect(b.debug().action).toBe('down');
  });
});

describe('bandit grunt: sitting at a camp', () => {
  it('reduced senses: a walking player 13 m in front alerts a standing bandit but not a seated one', () => {
    const seen = (rest: boolean) => {
      const w = setup([spawn(301, at(0, 0, 13), Math.PI, rest ? { rest: 'sit' } : {})], at(0, 0, 0), flatLevel(), 0);
      const b = w.bandits()[0];
      w.run(3);
      return b.awareness();
    };
    expect(seen(false)).toBe('alert');
    expect(seen(true)).not.toBe('alert');
  });

  it(`stands up in ${BANDIT.sitStandUp} s (rooted, no swing) when alerted; low hit box while seated`, () => {
    const w = setup([spawn(301, at(0, 0, 1.8), Math.PI, { rest: 'sit' })], at(0, 0, 0), flatLevel(), 0);
    w.run(0.05);
    const b = w.bandits()[0];
    expect(b.isSeated()).toBe(true);
    expect(b.view().anim).toBe('sit');
    expect(b.bounds().max.y - b.pos.y).toBeLessThan(1.3);
    b.notice(w.ctx(), w.player.pos, 'group');
    expect(b.debug().action).toBe('standUp');
    const n = countWhile(w, () => b.debug().action === 'standUp');
    expect(Math.abs(n * DT - BANDIT.sitStandUp)).toBeLessThanOrEqual(2 * DT);
    expect(w.events('enemyTelegraph', (p) => p.enemyId === b.id)).toHaveLength(0);
  });

  it('assassinable from behind (sneaking) while unaware or seated — not once alert, unless the player is PHASED', () => {
    class Sneaky extends StubPlayer {
      phased = false;
      stealth(): StealthProfile {
        return this.phased ? { sneaking: true, hidden: true, untargetable: true, phased: true, noiseRadius: 0 } : { sneaking: true, hidden: false, noiseRadius: 0 };
      }
    }
    const lvl = flatLevel();
    const w = setup([spawn(301, at(0, 0, 1.0), 0, { rest: 'sit' })], at(0, 0, 0), lvl, 0);
    const sneaky = new Sneaky({ spawn: at(0, 0, 0), yaw: 0 });
    w.sim.actors[0] = sneaky;
    w.sim.player = sneaky;
    w.run(0.05);
    const b = w.bandits()[0];
    const ctx = w.ctx();
    expect(findAssassinationTarget(ctx, sneaky)?.target).toBe(b);
    b.notice(ctx, sneaky.pos, 'group');
    expect(b.awareness()).toBe('alert');
    expect(findAssassinationTarget(ctx, sneaky)).toBeNull();
    sneaky.phased = true;
    expect(findAssassinationTarget(ctx, sneaky)?.target).toBe(b);
    // an assassination kills it silently
    deliverHit(ctx, b, makeHit(sneaky, b, { kind: 'assassination', damage: 9999, knockback: 0 }));
    expect(b.alive()).toBe(false);
    w.step();
    expect(b.view().anim).toBe('assassinated');
    void stubShuriken;
  });

  it('a PHASED player is lost: the alert bandit goes searching at his last perceived position', () => {
    class Ghost extends StubPlayer {
      phased = false;
      stealth(): StealthProfile {
        return this.phased ? { sneaking: false, hidden: true, untargetable: true, phased: true, noiseRadius: 0 } : super.stealth();
      }
    }
    const w = setup([spawn(301, at(0, 0, 6), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    const g = new Ghost({ spawn: at(0, 0, 0), yaw: 0 });
    w.sim.actors[0] = g;
    w.sim.player = g;
    w.run(0.1);
    const b = w.bandits()[0];
    b.notice(w.ctx(), g.pos, 'group');
    w.run(0.5);
    g.phased = true;
    const where = { ...g.pos };
    g.pos.x += 5;
    w.run(NINJA.trackGrace + NINJA.loseSightTime + 0.2);
    expect(b.awareness()).toBe('searching');
    expect(distXZ(b.debug().lastKnown!, where)).toBeLessThan(1.5);
  });
});

describe('bandit grunt: squads', () => {
  it('squad admission over 20 seeded brawls (3 bandits, real player): 0 landings within the slash spacing, ≤ min(maxWindups, tokens) wind-ups at once, never two hits on the player within 0.25 s', () => {
    let violations = 0;
    let maxWind = 0;
    let swings = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const rng = new Rng(seed * 7919);
      const spawns = [0, 1, 2].map((k) => {
        const a = rng.range(0, Math.PI * 2);
        const d = rng.range(3, 6);
        return spawn(301 + k, at(Math.sin(a) * d, 0, Math.cos(a) * d), a + Math.PI);
      });
      const w = setupReal(spawns, at(0, 0, 0), flatLevel(), 0);
      w.step();
      for (const b of w.bandits()) b.notice(w.ctx(), w.player.pos, 'group');
      const lands: number[] = [];
      w.sim.events.on('enemyTelegraph', (e) => lands.push(w.sim.time + e.duration));
      for (let i = 0; i < steps(8) && w.player.alive(); i++) {
        // the player sidesteps in circles (keeps the brawl going)
        w.step(scriptedInput([i % 120 < 60 ? 'left' : 'right'] as Action[], [], [], 0));
        maxWind = Math.max(maxWind, w.bandits().filter((b) => b.debug().action === 'windup').length);
      }
      swings += lands.length;
      const s = [...lands].sort((a, b) => a - b);
      for (let k = 1; k < s.length; k++) if (s[k] - s[k - 1] < 0.25 - 1e-6) violations++;
      const hits = w.events('hit', (p) => p.targetId === w.player.id).map((e) => e.time);
      for (let k = 1; k < hits.length; k++) if (hits[k] - hits[k - 1] < 0.25 - 1e-6) violations++;
    }
    console.log(`[bandit] squad spacing: ${swings} swings over 20 brawls, ${violations} violations, max simultaneous wind-ups ${maxWind}`);
    expect(violations).toBe(0);
    expect(swings).toBeGreaterThan(20);
    expect(maxWind).toBeLessThanOrEqual(Math.min(BANDIT.maxWindups, NINJA.meleeTokens));
  }, 120000);

  it('group alert: one bandit sees the player and the camp is alerted (shout after NINJA.shoutDelay)', () => {
    const w = setup([spawn(301, at(0, 0, 6), Math.PI), spawn(302, at(8, 0, 12), 0), spawn(303, at(-8, 0, 12), 0)], at(0, 0, 0), flatLevel(), 0);
    w.run(2);
    expect(w.bandits().every((b) => b.awareness() === 'alert')).toBe(true);
  });
});

describe('bandit grunt: footing, chase, determinism, cost', () => {
  it(`chases at ≤ BANDIT.chaseSpeed (${BANDIT.chaseSpeed} m/s × variance): a runner out-paces it`, () => {
    const w = setup([spawn(301, at(0, 0, -4), 0)], at(0, 0, 0), flatLevel(), 0);
    w.run(0.05);
    const b = w.bandits()[0];
    b.notice(w.ctx(), w.player.pos, 'group');
    let top = 0;
    w.run(3, scriptedInput(['forward'] as Action[], [], [], 0), () => (top = Math.max(top, Math.hypot(b.vel.x, b.vel.z))));
    expect(top).toBeLessThanOrEqual(BANDIT.chaseSpeed * 1.09);
    expect(distXZ(b.pos, w.player.pos)).toBeGreaterThan(4);
  });

  it('never walks into deep water, a kill volume or down a 9 m gorge while chasing a player across it (a drop it survives, he below it: comeDown.test.ts)', () => {
    for (const [name, lvl] of [
      ['deep water', flatLevel([], [zone('deepWater', box3(-30, -3, 4, 30, 0.3, 8))])],
      ['kill volume', flatLevel([], [zone('killVolume', box3(-30, -3, 4, 30, 0.3, 8))])],
      ['9 m gorge', flatLevel([], [], (_x, z) => (z > 4 ? -9 : 0))],
    ] as const) {
      const w = setup([spawn(301, at(0, 0, 0), 0)], at(0, 0.0, 10), lvl, 0);
      w.run(0.05);
      const b = w.bandits()[0];
      b.notice(w.ctx(), w.player.pos, 'group');
      w.run(5);
      expect(b.pos.z, name).toBeLessThan(4.1);
      expect(b.pos.y).toBeGreaterThan(-0.3);
      expect(b.alive()).toBe(true);
    }
  });

  it('determinism: two identical brawls produce identical event logs', () => {
    const go = () => {
      const w = setupReal([spawn(301, at(2, 0, 4), Math.PI), spawn(302, at(-2, 0, 4), Math.PI)], at(0, 0, 0), flatLevel(), 0);
      w.step();
      for (const b of w.bandits()) b.notice(w.ctx(), w.player.pos, 'group');
      w.run(5, (t) => (Math.floor(t * 3) % 2 ? scriptedInput(['left'] as Action[], ['attack'] as Action[], [], 0) : emptyInput()));
      return JSON.stringify(w.log.map((e) => [e.type, e.time.toFixed(4)]));
    };
    expect(go()).toBe(go());
  });

  it('cost: ms per step for a 4-bandit camp (printed; asserted only with RN_BENCH=1)', () => {
    const w = setup([0, 1, 2, 3].map((k) => spawn(301 + k, at(k * 2 - 3, 0, 8), Math.PI)), at(0, 0, 0), flatLevel(), 0, { check: false });
    w.step();
    for (const b of w.bandits()) b.notice(w.ctx(), w.player.pos, 'group');
    const n = 600;
    const t0 = performance.now();
    w.run(n * DT);
    const ms = (performance.now() - t0) / n;
    console.log(`[bandit] cost: ${ms.toFixed(3)} ms / step (4 bandits + stub player)`);
    if ((globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.RN_BENCH === '1') expect(ms).toBeLessThan(0.5);
  });

  it('BANDIT_AI: waiting bandits hold just outside the player reach (G2: one swipe must not catch the pack); the wind-up\'s shuffle carries the swing inside the blade\'s reach (B-REACH)', () => {
    expect(BANDIT_AI.swingStart - BANDIT_AI.windupShuffle * S.telegraph).toBeLessThanOrEqual(S.bladeReach + 0.35);
    expect(BANDIT.holdDistance).toBeGreaterThan(COMBAT.swipes[0].radius + 2 * 0.35);
  });
});
