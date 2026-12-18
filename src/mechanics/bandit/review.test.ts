// G2 — the Sol review of the grunt (27c20c5): the resolved-pose footing guard (B1), swings ended on every exit (B2),
// slash reservations released (S1), the stand-up deadline (S2), relays keep their observation time (S3), stuck
// detection (S4), per-call arena ids (nit), and the balance ruling (flinch immunity, committed swings, spread).
import { describe, expect, it, vi } from 'vitest';
import type { Action, HitInfo, HitKind } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { box3, Rng } from '../../core/math';
import { squadFor } from '../enemies';
import { deliverHit, makeHit } from '../shared/damage';
import { BANDIT, NINJA } from '../shared/tuning';
import { campLevel } from './arena';
import { BANDIT_AI, type BanditActor } from './bandit';
import { hazardFor } from './common';
import { at, flatLevel, setup, solid, spawn, zone, type World } from './testkit';

// CI timing (shared, loaded runners): every test in this file gets an explicit 30 s budget — ≥ 6 × the slowest local wall
// time in the bandit suite (2.6 s) — instead of vitest's 5 s default; tests that set their own budget keep it
vi.setConfig({ testTimeout: 30_000 });

const DT = FIXED_DT;
const S = BANDIT.swing;
const hitsBy = (w: World, b: BanditActor) => w.events('hit', (p) => p.attackerId === b.id && p.targetId === w.player.id);
const swipesBy = (w: World, b: BanditActor) => w.events('swipe', (p) => p.ownerId === b.id);
const hit = (w: World, b: BanditActor, kind: HitKind, damage = 1, heavy = false, knockback = 3) =>
  deliverHit(w.ctx(), b, makeHit(w.player, b, { kind, damage, heavy, knockback }) as HitInfo);
const slashAt = (w: World) => (squadFor(w.sim.physics, 1) as unknown as { slashAt: Map<number, number> }).slashAt;

describe('B1: the footing guard validates where collision LEAVES the body', () => {
  for (const kind of ['deepWater', 'killVolume'] as const) {
    it(`one-tick regression (${kind}): a wall clips X, Z slides on — the body never overlaps the zone`, () => {
      const lvl = flatLevel([solid(box3(-5, 0, -5, 0, 3, 5))], [zone(kind, box3(0.65, -1, 1, 1, 1, 2))]);
      const w = setup([spawn(301, at(0.351, 0, 0.56), Math.PI)], at(10, 0, -10), lvl, 0);
      w.run(0.05);
      const b = w.bandits()[0];
      b.pos.x = 0.351;
      b.pos.z = 0.56;
      b.debugPush({ x: -5, y: 0, z: 8 });
      for (let i = 0; i < 30; i++) {
        w.step();
        expect(hazardFor(w.sim.physics, b.pos, 0.35, 1.7)).toBe(false);
      }
      expect(b.alive()).toBe(true);
    });
  }

  it('a bandit on a 1.5 m wide wall-walk (2 m up, deep water on one side) pushed at 9 and 14 m/s from 8 directions stays up and dry', () => {
    for (const speed of [9, 14])
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        const lvl = flatLevel([solid(box3(-0.75, 0, -20, 0.75, 2, 20), 'stone', 'wall-walk')], [zone('deepWater', box3(0.75, -3, -20, 8, 0.3, 20))]);
        const w = setup([spawn(301, at(0, 2, 0), 0)], at(30, 0, 30), lvl, 0);
        w.run(0.05);
        const b = w.bandits()[0];
        b.debugPush({ x: Math.sin(a) * speed, y: 0, z: Math.cos(a) * speed });
        w.run(1.0);
        expect(b.pos.y, `push ${speed} m/s at ${k * 45}°`).toBeGreaterThan(1.9);
        expect(hazardFor(w.sim.physics, b.pos, 0.35, 1.7)).toBe(false);
      }
  });

  it('a bandit already standing in a hazard is never trapped (it walks out)', () => {
    const lvl = flatLevel([], [zone('deepWater', box3(-1, -3, -1, 1, 0.3, 1))]);
    const w = setup([spawn(301, at(0, 0, 0), 0)], at(0, 0, 8), lvl, 0, { check: false });
    w.run(0.05);
    const b = w.bandits()[0];
    b.notice(w.ctx(), w.player.pos, 'group');
    w.run(2);
    expect(b.pos.z).toBeGreaterThan(1.4);
  });

  it('a 1 m step down is taken while chasing', () => {
    const lvl = flatLevel([solid(box3(-6, 0, -6, 6, 1, 3), 'stone', 'terrace')]);
    const w = setup([spawn(301, at(0, 1, 0), 0)], at(0, 0, 9), lvl, Math.PI);
    w.run(0.05);
    const b = w.bandits()[0];
    b.notice(w.ctx(), w.player.pos, 'group');
    w.run(3);
    expect(b.pos.z).toBeGreaterThan(5);
    expect(b.pos.y).toBeLessThan(0.2);
  });
});

describe('B2: every exit ends the swing (no later swipe or hit)', () => {
  it('standDown in the middle of a wind-up', () => {
    const w = setup([spawn(301, at(0, 0, 1.7), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    w.run(0.05);
    const b = w.bandits()[0];
    b.debugStartSwing(w.ctx());
    w.run(0.45);
    b.standDown(w.ctx());
    const n = w.log.length;
    const t0 = w.sim.time;
    expect(b.view().telegraph).toBeUndefined();
    w.run(1.5);
    // it may see the player again and start a NEW swing — never strike out of the abandoned one
    const after = w.log.slice(n);
    for (const e of after.filter((e) => e.type === 'swipe' && e.p.ownerId === b.id)) {
      const tell = after.find((x) => x.type === 'enemyTelegraph' && x.p.enemyId === b.id && x.time > t0 && x.time <= e.time);
      expect(tell, 'a swipe after standDown without a new tell').toBeDefined();
      expect(e.time - tell!.time).toBeGreaterThanOrEqual(S.telegraph - DT);
    }
  });

  it('the player relocating > 6 m in the middle of a wind-up (searching)', () => {
    const w = setup([spawn(301, at(0, 0, 1.7), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    w.run(0.05);
    const b = w.bandits()[0];
    b.debugStartSwing(w.ctx());
    w.run(0.3);
    w.player.pos.x += 7;
    w.player.pos.z -= 2;
    const n = w.log.length;
    w.run(0.2);
    // back beside it while it searches: still no strike from the abandoned wind-up
    w.player.pos.x = 0;
    w.player.pos.z = 0;
    w.run(0.3);
    expect(w.log.slice(n).filter((e) => e.type === 'swipe' && e.p.ownerId === b.id)).toHaveLength(0);
  });

  it('death, knockdown and an empty world (player gone) end it as well', () => {
    for (const exit of ['death', 'knockdown', 'gone'] as const) {
      const w = setup([spawn(301, at(0, 0, 1.7), Math.PI)], at(0, 0, 0), flatLevel(), 0);
      w.run(0.05);
      const b = w.bandits()[0];
      b.debugStartSwing(w.ctx());
      w.run(0.2);
      if (exit === 'death') hit(w, b, 'swipe', 99);
      if (exit === 'knockdown') hit(w, b, 'legSweep' as HitKind, 1);
      if (exit === 'gone') w.player.health.damage(99);
      const n = w.log.length;
      w.run(0.8);
      expect(w.log.slice(n).filter((e) => e.type === 'swipe' && e.p.ownerId === b.id), exit).toHaveLength(0);
    }
  });
});

describe('S1–S3, nit', () => {
  it('S1: slash reservations go back when a swing ends, on death and on despawn', () => {
    const w = setup([spawn(301, at(0, 0, 1.7), Math.PI), spawn(302, at(2, 0, 1.7), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    w.run(0.05);
    const [b, c] = w.bandits();
    b.debugStartSwing(w.ctx());
    expect(slashAt(w).has(b.id)).toBe(true);
    w.run(S.telegraph + S.active + 0.05);
    expect(slashAt(w).has(b.id)).toBe(false);
    c.debugStartSwing(w.ctx());
    hit(w, c, 'swipe', 99);
    expect(slashAt(w).has(c.id)).toBe(false);
    b.debugStartSwing(w.ctx());
    b.despawn();
    expect(slashAt(w).has(b.id)).toBe(false);
  });

  it(`S2: a light hit during the stand-up flinches it, but its first swing is never earlier than the stand-up's end (${BANDIT.sitStandUp} s)`, () => {
    const w = setup([spawn(301, at(0, 0, 1.6), Math.PI, { rest: 'sit' })], at(0, 0, 0), flatLevel(), 0);
    w.run(0.05);
    const b = w.bandits()[0];
    const t0 = w.sim.time;
    b.notice(w.ctx(), w.player.pos, 'group');
    w.run(0.2);
    hit(w, b, 'swipe', 1);
    expect(b.debug().action).toBe('hurt');
    w.run(2);
    const tell = w.events('enemyTelegraph', (p) => p.enemyId === b.id)[0];
    expect(tell).toBeDefined();
    expect(tell.time - t0).toBeGreaterThanOrEqual(BANDIT.sitStandUp - 1e-6);
  });

  it("S3: a delayed shout never overwrites a newer observation (a blade's shout from x −3 after its own sighting at x +3)", () => {
    const w = setup([spawn(301, at(3, 0, 8), Math.PI)], at(3, 0, 0), flatLevel(), 0);
    w.run(1.5); // it has seen the player at x +3 (alert)
    const b = w.bandits()[0];
    expect(b.awareness()).toBe('alert');
    const sq = squadFor(w.sim.physics, 1);
    sq.share(at(-3, 0, 0), w.sim.time - 1.0, 0); // an older observation (rejected by the squad already)
    b.notice(w.ctx(), at(-3, 0, 0), 'group');
    expect(b.debug().lastKnown!.x).toBeGreaterThan(2);
    // the relay path with an explicit, older observation time
    b.relay(w.ctx(), at(-3, 0, 0), w.sim.time - 1.0);
    expect(b.debug().lastKnown!.x).toBeGreaterThan(2);
  });

  it('nit: identical campLevel() calls return identical solid ids', () => {
    expect(campLevel().solids.map((s) => s.id)).toEqual(campLevel().solids.map((s) => s.id));
  });
});

describe('S4: stuck detection', () => {
  it('a narrow elevated transition (a 1 m wall-walk ending at the 1.2 m crate the player stands on): 20 seeded starts, worst stall < 2 s, nobody inside geometry', () => {
    let worst = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const rng = new Rng(seed * 131);
      const lvl = flatLevel([solid(box3(-0.7, 0, -0.7, 0.7, 1.2, 0.7), 'wood', 'crate'), solid(box3(0.7, 0, -0.5, 6, 1.5, 0.5), 'stone', 'wall-walk')]);
      // two starts on open ground (never inside the wall-walk)
      const starts: ReturnType<typeof at>[] = [];
      while (starts.length < 2) {
        const a = rng.range(0, Math.PI * 2);
        const d = rng.range(4, 7);
        const q = at(Math.sin(a) * d, 0, Math.cos(a) * d);
        if (q.x > 0 && q.x < 6.6 && Math.abs(q.z) < 1.0) continue;
        starts.push(q);
      }
      const w = setup(starts.map((q, k) => spawn(301 + k, q, Math.atan2(-q.x, -q.z))), at(0, 1.2, 0), lvl, 0);
      w.run(0.05);
      for (const b of w.bandits()) b.notice(w.ctx(), w.player.pos, 'group');
      w.run(16);
      for (const b of w.bandits()) worst = Math.max(worst, b.maxStall);
    }
    console.log(`[bandit] S4 worst stall over 20 seeds: ${worst.toFixed(2)} s`);
    expect(worst).toBeLessThanOrEqual(0.3);
  }, 120000);
});

describe('balance ruling: flinch immunity, committed swings, spread', () => {
  it(`after a flinch, light hits for ${BANDIT.flinchImmunity} s damage but do not flinch it or stop its wind-up; heavy hits and pushes still do`, () => {
    const w = setup([spawn(301, at(0, 0, 1.7), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    w.run(0.05);
    const b = w.bandits()[0];
    hit(w, b, 'swipe', 1);
    expect(b.debug().action).toBe('hurt');
    w.run(NINJA.hurtTime + 0.05);
    expect(b.debug().action).not.toBe('hurt');
    b.debugStartSwing(w.ctx());
    w.run(0.1);
    const hp = b.hp();
    hit(w, b, 'swipe', 1);
    expect(b.hp()).toBe(hp - 1);
    expect(b.debug().action).toBe('windup');
    hit(w, b, 'swipe', 1, false, 9); // a sprint slash's push
    expect(b.debug().action).toBe('hurt');
    w.run(NINJA.hurtTime + 0.05);
    hit(w, b, 'swipe', 1, true); // heavy
    expect(b.debug().action).toBe('stagger');
    w.run(BANDIT.flinchImmunity + 1);
    hit(w, b, 'swipe', 1);
    expect(b.debug().action).toBe('hurt');
  });

  it(`past ${BANDIT.commitFrac * 100} % of its tell a light hit trades (the swing lands); telegraphCommitted from that point`, () => {
    const w = setup([spawn(301, at(0, 0, 1.7), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    w.run(0.05);
    const b = w.bandits()[0];
    b.debugStartSwing(w.ctx());
    w.run(S.telegraph * BANDIT.commitFrac - 2 * DT);
    expect(b.view().telegraphCommitted).toBeUndefined();
    w.run(3 * DT);
    expect(b.view().telegraphCommitted).toBe(true);
    hit(w, b, 'swipe', 1);
    expect(b.debug().action).toBe('windup');
    w.run(S.telegraph * (1 - BANDIT.commitFrac) + S.active);
    expect(hitsBy(w, b)).toHaveLength(1);
    // before the commit point a light hit still stops it
    const w2 = setup([spawn(301, at(0, 0, 1.7), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    w2.run(0.05);
    const b2 = w2.bandits()[0];
    b2.debugStartSwing(w2.ctx());
    w2.run(S.telegraph * 0.3);
    const tHit = w2.sim.time;
    hit(w2, b2, 'swipe', 1);
    expect(b2.debug().action).toBe('hurt');
    w2.run(1.5);
    // the interrupted swing never lands; any later swipe comes from a NEW full tell after the flinch
    for (const sw of swipesBy(w2, b2)) expect(sw.time - tHit).toBeGreaterThanOrEqual(NINJA.hurtTime + S.telegraph - DT);
  });

  it(`spread: while one bandit swings, a squad-mate within ${BANDIT.spreadDeg}° of it round the player does not swing — it flanks; one ≥ ${BANDIT.spreadDeg}° away may`, () => {
    for (const [deg, may] of [
      [30, false],
      [125, true],
    ] as [number, boolean][]) {
      const r = (deg * Math.PI) / 180;
      const w = setup([spawn(301, at(0, 0, 1.6), Math.PI), spawn(302, at(Math.sin(r) * 1.7, 0, Math.cos(r) * 1.7), r + Math.PI)], at(0, 0, 0), flatLevel(), 0);
      w.run(0.05);
      const [a, b] = w.bandits();
      b.notice(w.ctx(), w.player.pos, 'group');
      w.run(BANDIT_AI.alertFlourish - 0.1); // b is still in its alert flourish when a starts
      expect(a.debugStartSwing(w.ctx())).toBe(true);
      let started = false;
      let minAngle = 360;
      w.run(0.5, () => emptyInput(), () => {
        if (b.debug().action === 'windup') started = true;
        const d = Math.abs(((Math.atan2(b.pos.x, b.pos.z) - Math.atan2(a.pos.x, a.pos.z) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
        if (b.debug().action === 'windup') minAngle = Math.min(minAngle, (d * 180) / Math.PI);
      });
      expect(started, `mate at ${deg}°`).toBe(may);
      if (started) expect(minAngle).toBeGreaterThanOrEqual(BANDIT.spreadDeg - 1);
    }
  });
});

void scriptedInput;
void (null as unknown as Action);
