// A RAISED PATH: a deck over ground that can be walked on. The two maps that keep one floor a place know only the lawn there and say no; the same
// question then goes to the one with two (bandit.ts, askTwo): he follows the player up by the stair, and gets home again. Under it is not on it, and
// where today's maps know the way the third is never made.
import { describe, expect, it } from 'vitest';
import type { Actor, Level } from '../../core/contract';
import { box3, distXZ, type Vec3 } from '../../core/math';
import type { BanditActor } from './bandit';
import { at, flatLevel, setupReal, solid, spawn } from './testkit';

type Held = Actor & { vel: Vec3; health: { hp: number; max: number; invuln: number } };
type Peek = { highGround: unknown; twoGround: unknown; homeTwo: unknown; second: unknown; seated: boolean };
const peek = (b: BanditActor) => b as unknown as Peek;

const TOP = 4.5, RISE = 0.25, STEPS = 18, TREAD = 0.433, HALF = 12;
/** 18 steps, 3 m wide and solid down to the ground, up along z from z = `foot` (`dir` 1) or down to it from smaller z (`dir` -1). */
const stair = (foot: number, dir: 1 | -1) =>
  Array.from({ length: STEPS }, (_, k) => {
    const a = foot + dir * TREAD * k, b = foot + dir * TREAD * (k + 1);
    return solid(box3(-1.5, -1, Math.min(a, b), 1.5, RISE * (k + 1), Math.max(a, b)), 'stone');
  });
/** The path: 4 m wide, 24 m long, 0.4 m thick, open all round, its top at `top`; a stair at each end, or none. */
const raised = (stairs = true, top = TOP): Level => {
  const run = TREAD * STEPS;
  return flatLevel([solid(box3(-2, top - 0.4, -HALF, 2, top, HALF), 'stone'), ...(stairs ? [...stair(-HALF - run, 1), ...stair(HALF + run, -1)] : [])]);
};
const MIDDLE = at(0, TOP + 0.001, 0);
/** On the lawn: to either side, beside a stair, and right under the deck. */
const FROM: Vec3[] = [at(8, 0, 0), at(-9, 0, 7), at(5, 0, -17), at(0.3, 0, 1)];

// (`stage` and `climb` as in high.test.ts; `climb` also looks for whoever is down on the lawn again before he has struck)
function stage(level: Level, from: Vec3[], q: Vec3, rest?: 'sit') {
  const w = setupReal(from.map((p, i) => spawn(900 + i, p, Math.atan2(q.x - p.x, q.z - p.z), rest ? { rest } : {})), q, level, 0, { autoRespawn: false });
  const p = w.player as unknown as Held;
  const bs = w.bandits();
  let n = 0;
  const step = (to: Vec3 = q, tell = true) => {
    Object.assign(p.pos, to);
    Object.assign(p.vel, at(0, 0, 0));
    p.health.hp = p.health.max;
    p.health.invuln = 5;
    if (tell && n++ % 30 === 0) for (const b of bs) b.relay(w.ctx(), { ...p.pos }, w.sim.time);
    w.step();
  };
  step();
  for (const b of bs) b.notice(w.ctx(), { ...p.pos }, 'group');
  return { w, bs, step };
}
const where = (b: BanditActor) => `(${b.pos.x.toFixed(1)}, ${b.pos.y.toFixed(1)}, ${b.pos.z.toFixed(1)}) ${b.debug().action}`;
/** Until all are up beside him and one has struck: s to each (Infinity: not within `secs`), and who fell. */
function climb(s: ReturnType<typeof stage>, q: Vec3, secs: number) {
  const up = new Set<number>(), climbed = new Set<number>(), fell = new Set<number>();
  let all = Infinity;
  let swing = Infinity;
  for (let i = 1; i <= secs * 60 && (all === Infinity || swing === Infinity); i++) {
    s.step(q);
    const blows = s.w.events('enemyTelegraph');
    for (const b of s.bs) {
      if (!b.view().grounded) continue;
      if (q.y - b.pos.y <= 0.2 && Math.abs(b.pos.z) <= HALF) up.add(b.id); // (on the deck, not on the steps)
      // (above the fourth step: he may cross the foot of a stair on his way)
      if (b.pos.y > 1.1) climbed.add(b.id);
      else if (b.pos.y < 0.1 && climbed.has(b.id) && !blows.some((e) => e.p.enemyId === b.id)) fell.add(b.id);
    }
    if (all === Infinity && up.size === s.bs.length) all = i / 60;
    if (swing === Infinity && blows.length) swing = i / 60;
  }
  return { all, swing, fell: fell.size };
}
const told = (r: ReturnType<typeof climb>, s: ReturnType<typeof stage>) => `all up ${r.all.toFixed(1)} s, first swing ${r.swing.toFixed(1)} s, fell ${r.fell}, at ${s.bs.map(where).join(' ')}`;

describe('the player on a raised path with open ground under it', () => {
  it('one bandit, from four places on the lawn: up on it within 20 s, he strikes, and never fell off', { timeout: 120_000 }, () => {
    const bad: string[] = [];
    for (const p of FROM) {
      const s = stage(raised(), [p], MIDDLE), r = climb(s, MIDDLE, 25), row = `from (${p.x}, ${p.z}): ${told(r, s)}`;
      console.log(`[raised] ${row}`);
      if (r.all > 20 || r.swing === Infinity || r.fell) bad.push(row);
    }
    expect(bad).toEqual([]);
  });

  // (at 4.5 m the question changes from the ordinary map to the higher one)
  it.each([4.49, 4.5, 4.51])('its top at %f m: the same', { timeout: 60_000 }, (top) => {
    const q = at(0, top + 0.001, 0), s = stage(raised(true, top), [FROM[0]], q), r = climb(s, q, 25);
    console.log(`[raised] top ${top}: ${told(r, s)}`);
    expect(r.all).toBeLessThanOrEqual(20);
    expect(r.swing).toBeLessThan(Infinity);
    expect(r.fell).toBe(0);
    expect(peek(s.bs[0]).highGround !== null, 'the higher map was asked first').toBe(top + 0.001 > 4.5);
    expect(peek(s.bs[0]).twoGround).not.toBeNull();
  });

  it('two together: both up within 30 s, neither fell off', { timeout: 60_000 }, () => {
    const s = stage(raised(), [at(8, 0, 0), at(9.5, 0, 1.2)], MIDDLE), r = climb(s, MIDDLE, 35);
    console.log(`[raised] two: ${told(r, s)}`);
    expect(r.all).toBeLessThanOrEqual(30);
    expect(r.swing).toBeLessThan(Infinity);
    expect(r.fell).toBe(0);
  });

  // (within a step of the deck's end today's map knows the way up by that stair, 4 m further in only the second one does: pacing there, he must not send the bandit from one stair to the other for ever)
  it.each([1, -1])('the player pacing to and fro at a stair\'s head (%i): up and at him within 30 s all the same, and he never fell off', { timeout: 60_000 }, (end) => {
    const from = [at(8, 0, 0), at(-9, 0, end * -9)], bad: string[] = [];
    for (const p of from) {
      const s = stage(raised(), [p], at(0, TOP + 0.001, end * (HALF - 0.3))), b = s.bs[0];
      let swing = Infinity;
      let climbed = false;
      let fell = false;
      for (let i = 1; i <= 30 * 60 && swing === Infinity; i++) {
        const u = (i / 60) % 3; // 4.5 m in and 4.5 m back in 3 s
        s.step(at(0, TOP + 0.001, end * (HALF - 0.3 - 3 * Math.min(u, 3 - u))));
        if (s.w.events('enemyTelegraph').length) swing = i / 60;
        if (b.pos.y > 1.1) climbed = true;
        else if (climbed && b.view().grounded && b.pos.y < 0.1 && Math.abs(b.pos.z) < HALF) fell = true;
      }
      const row = `from (${p.x}, ${p.z}): first swing ${swing.toFixed(1)} s, fell ${fell}, at ${where(b)}`;
      console.log(`[raised] pacing at the end ${end}, ${row}`);
      if (swing === Infinity || fell) bad.push(row);
    }
    expect(bad).toEqual([]);
  });

  it('no stair: he stays on the lawn, and the two maps are not asked in turn for ever', { timeout: 60_000 }, () => {
    const s = stage(raised(false), [FROM[0]], MIDDLE), b = s.bs[0];
    let asked = 0;
    let open = false;
    for (let i = 0; i < 30 * 60; i++) {
      s.step(MIDDLE);
      const now = peek(b).second !== null;
      if (now && !open) asked++;
      open = now;
    }
    console.log(`[raised] no stair: the second map asked ${asked} times in 30 s, at ${where(b)}`);
    expect(b.view().grounded).toBe(true);
    expect(b.pos.y).toBeLessThan(0.1);
    expect(asked).toBeGreaterThan(0);
    // (once every wayRetry s, 4, and a few times more while he walks in from 8 m)
    expect(asked).toBeLessThanOrEqual(12);
  });

  it('he comes down again: the player set on the lawn beside it, the bandit strikes at him there within 15 s', { timeout: 60_000 }, () => {
    const s = stage(raised(), [FROM[0]], MIDDLE), b = s.bs[0], low = at(3, 0.001, 0);
    expect(climb(s, MIDDLE, 25).all).toBeLessThan(25);
    let t = Infinity;
    for (let i = 1; i <= 15 * 60 && t === Infinity; i++) {
      const n = s.w.events('enemyTelegraph').length;
      s.step(low);
      if (s.w.events('enemyTelegraph').length > n && b.pos.y < 1) t = i / 60;
    }
    console.log(`[raised] the player beside it on the lawn: strikes there after ${t.toFixed(1)} s, at ${where(b)}`);
    expect(t).toBeLessThanOrEqual(15);
  });

  it('home: the player gone for good, he is back at his post on the lawn within 60 s', { timeout: 60_000 }, () => {
    const post = at(-9, 0, 3), far = at(-55, 0.001, -55), s = stage(raised(), [post], MIDDLE, 'sit'), b = s.bs[0];
    expect(climb(s, MIDDLE, 30).all).toBeLessThan(30);
    let home = Infinity;
    for (let i = 1; i <= 60 * 60 && home === Infinity; i++) {
      s.step(far, false);
      if (peek(b).seated && distXZ(b.pos, post) < 0.5 && b.pos.y < 0.1) home = i / 60;
    }
    console.log(`[raised] home after ${home.toFixed(1)} s, at ${where(b)}`);
    expect(home).toBeLessThanOrEqual(60);
  });
});

// (the garden's new tower: solid roofs over its floors, which the player can climb)
describe('a solid roof over the raised path', () => {
  const UNDER = TOP + 2.6, ROOF = UNDER + 0.3; // (room to stand under it)
  const roofed = (): Level => {
    const base = raised();
    return { ...base, solids: [...base.solids, solid(box3(-2.5, UNDER, -4, 2.5, ROOF, 4), 'stone')] };
  };
  const ON_ROOF = at(0, ROOF + 0.001, 0);

  it('the player on the path under it: up beside him within 20 s, he strikes, and never fell off', { timeout: 120_000 }, () => {
    const bad: string[] = [];
    for (const p of FROM) {
      const s = stage(roofed(), [p], MIDDLE), r = climb(s, MIDDLE, 25), row = `from (${p.x}, ${p.z}): ${told(r, s)}`;
      console.log(`[raised] under a roof, ${row}`);
      if (r.all > 20 || r.swing === Infinity || r.fell || s.bs[0].pos.y > UNDER) bad.push(row);
    }
    expect(bad).toEqual([]);
  });

  it('the player on the roof: a way is asked for, there is none, and he stays below: not up the stair and down again', { timeout: 120_000 }, () => {
    const bad: string[] = [];
    for (const p of FROM) {
      const s = stage(roofed(), [p], ON_ROOF), b = s.bs[0];
      let asked = 0;
      let open = false;
      let top = 0;
      let walked = 0;
      for (let i = 0; i < 30 * 60; i++) {
        const was = { ...b.pos };
        s.step(ON_ROOF);
        walked += distXZ(was, b.pos);
        top = Math.max(top, b.pos.y);
        const now = peek(b).second !== null;
        if (now && !open) asked++;
        open = now;
      }
      const row = `from (${p.x}, ${p.z}): asked ${asked} times in 30 s, walked ${walked.toFixed(1)} m, highest ${top.toFixed(2)} m, at ${where(b)}`;
      console.log(`[raised] on the roof, ${row}`);
      if (asked < 1 || asked > 12 || top > 1.1) bad.push(row);
    }
    expect(bad).toEqual([]);
  });

  it('from the path onto the roof and back: he never falls off the path, and strikes again when the player is down beside him', { timeout: 120_000 }, () => {
    const s = stage(roofed(), [FROM[0]], MIDDLE), b = s.bs[0];
    expect(climb(s, MIDDLE, 25).all).toBeLessThanOrEqual(20);
    let low = Infinity;
    for (let i = 0; i < 15 * 60; i++) {
      s.step(ON_ROOF);
      low = Math.min(low, b.pos.y);
    }
    const waits = where(b);
    let t = Infinity;
    for (let i = 1; i <= 15 * 60 && t === Infinity; i++) {
      const n = s.w.events('enemyTelegraph').length;
      s.step(MIDDLE);
      if (s.w.events('enemyTelegraph').length > n && b.pos.y > TOP - 0.2) t = i / 60;
    }
    console.log(`[raised] onto the roof: lowest ${low.toFixed(2)} m in 15 s, waits at ${waits}; the player back on the path: strikes after ${t.toFixed(1)} s, at ${where(b)}`);
    expect(low).toBeGreaterThan(TOP - 0.2);
    expect(t).toBeLessThanOrEqual(15);
  });
});

describe('where the third map has nothing to say', () => {
  it('under is not on: the player on the lawn right under the deck is reached over the lawn', { timeout: 60_000 }, () => {
    const q = at(0, 0.001, 0);
    for (const p of [FROM[0], FROM[1]]) {
      const s = stage(raised(), [p], q);
      let top = 0;
      let swing = Infinity;
      for (let i = 1; i <= 20 * 60; i++) {
        s.step(q);
        top = Math.max(top, s.bs[0].pos.y);
        if (swing === Infinity && s.w.events('enemyTelegraph').length) swing = i / 60;
      }
      console.log(`[raised] under it, from (${p.x}, ${p.z}): strikes after ${swing.toFixed(1)} s, never above ${top.toFixed(2)} m`);
      expect(swing).toBeLessThan(20);
      expect(top).toBeLessThan(1);
      expect(peek(s.bs[0]).twoGround).toBeNull();
    }
  });

  // (the watchtower of high.test.ts, with both its flights: its roof lies over a platform with room on it, and the higher map knows the way)
  const RISER = 0.292, FLOOR = 12 * RISER, ROOF = FLOOR + 2.2;
  const watchtower = (): Level => {
    const s = [];
    for (let i = 0; i < 11; i++) s.push(solid(box3(-6.6 + (6.1 / 11) * i, -1, -3.5, -6.6 + (6.1 / 11) * (i + 1), RISER * (i + 1), -0.5)));
    s.push(solid(box3(-0.5, -1, -3.5, 2.5, FLOOR, -0.5)));
    for (const x of [-0.5, 2.2]) for (const z of [-3.5, -0.8]) s.push(solid(box3(x, FLOOR, z, x + 0.3, FLOOR + 2, z + 0.3)));
    s.push(solid(box3(-0.5, FLOOR + 2, -3.5, 2.5, ROOF, -0.5)));
    s.push(solid(box3(-2.6, -1, -0.5, -0.5, FLOOR, 0.8)));
    for (let i = 0; i < 6; i++) s.push(solid(box3(-0.5 + 0.46 * i, -1, -0.5, -0.5 + 0.46 * (i + 1), FLOOR + 0.275 * (i + 1), 0.8)));
    s.push(solid(box3(2.26, -1, -0.5, 3.9, FLOOR + 1.925, 0.8)), solid(box3(2.5, -1, -2.5, 3.9, FLOOR + 1.925, -0.5)));
    return flatLevel(s);
  };
  it("the watchtower's roof: up by today's map as before, the third never made", { timeout: 60_000 }, () => {
    const q = at(1, ROOF + 0.001, -2), s = stage(watchtower(), [at(-13, 0, 2)], q), r = climb(s, q, 25);
    console.log(`[raised] watchtower: ${told(r, s)}`);
    expect(r.all).toBeLessThanOrEqual(20);
    expect(r.swing).toBeLessThan(Infinity);
    expect(peek(s.bs[0]).highGround).not.toBeNull();
    expect([peek(s.bs[0]).twoGround, peek(s.bs[0]).homeTwo]).toEqual([null, null]);
  });
});
