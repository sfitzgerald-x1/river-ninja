// @ts-nocheck
// PROOF ONLY, never to be merged: high.test.ts with GRID.askWork 100, measured
import { measure } from './zzAskKit';
measure('high.test.ts', 100);
// A FLOOR HIGHER THAN THE ORDINARY MAP KNOWS, over another floor: the roof of the sakura watchtower, 2.2 m over the archer's platform, with its second flight
// (the user, of the two under it: "They should be able to climb up and chase you."). The camp coder's own measures on seed 1, on flat ground, moved
// by whole cells of the planner's grid (x - 60, z + 66).
import { describe, expect, it } from 'vitest';
import type { Actor, Level } from '../../core/contract';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { BANDIT_AI, type BanditActor } from './bandit';
import { PhysicsWorld } from '../../core/physics';
import { deliverHit, makeHit } from '../shared/damage';
import { gentlePlanner, GRID, GroundPlanner } from './groundPath';
import { at, flatLevel, setupReal, solid, spawn } from './testkit';

type Held = Actor & { vel: Vec3; health: { hp: number; max: number; invuln: number } };
type Peek = { highGround: unknown; homeHigh: unknown; wayGround: unknown; seated: boolean };
const peek = (b: BanditActor) => b as unknown as Peek;
const RISER = 0.292;
const FLOOR = 12 * RISER;
const ROOF = FLOOR + 2.2;
/** The roof, and the place to turn beside it, marked as the level marks them. */
const marked = (l: Level): Level => {
  for (const s of l.solids) if (s.box.max.y > FLOOR + 1.9) s.throwOff = true;
  return l;
};
const tower = (flight: boolean): Level => {
  const s = [];
  // the first stair, 12 risers; the boarded base with the platform on it; four posts; the roof's slab
  for (let i = 0; i < 11; i++) s.push(solid(box3(-6.6 + (6.1 / 11) * i, -1, -3.5, -6.6 + (6.1 / 11) * (i + 1), RISER * (i + 1), -0.5)));
  s.push(solid(box3(-0.5, -1, -3.5, 2.5, FLOOR, -0.5)));
  for (const x of [-0.5, 2.2]) for (const z of [-3.5, -0.8]) s.push(solid(box3(x, FLOOR, z, x + 0.3, FLOOR + 2, z + 0.3)));
  s.push(solid(box3(-0.5, FLOOR + 2, -3.5, 2.5, ROOF, -0.5)));
  if (flight) {
    s.push(solid(box3(-2.6, -1, -0.5, -0.5, FLOOR, 0.8)));
    for (let i = 0; i < 6; i++) s.push(solid(box3(-0.5 + 0.46 * i, -1, -0.5, -0.5 + 0.46 * (i + 1), FLOOR + 0.275 * (i + 1), 0.8)));
    s.push(solid(box3(2.26, -1, -0.5, 3.9, FLOOR + 1.925, 0.8)), solid(box3(2.5, -1, -2.5, 3.9, FLOOR + 1.925, -0.5)));
  }
  return flatLevel(s);
};
const TOP = at(1, ROOF + 0.001, -2);
const FROM: Vec3[] = [at(-13, 0, 2), at(-12, 0, -7), at(-4, 0, 7), at(6, 0, 5)];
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
/** Until all are up beside him: s, and s to the first swing. */
function climb(s: ReturnType<typeof stage>, q: Vec3, secs: number) {
  const up = new Set<number>();
  let all = Infinity;
  let swing = Infinity;
  for (let i = 1; i <= secs * 60 && (all === Infinity || swing === Infinity); i++) {
    s.step(q);
    for (const b of s.bs) if (b.view().grounded && q.y - b.pos.y <= 0.2) up.add(b.id); // (on his floor, not on the steps)
    if (all === Infinity && up.size === s.bs.length) all = i / 60;
    if (swing === Infinity && s.w.events('enemyTelegraph').length) swing = i / 60;
  }
  return { all, swing };
}

describe('a stair on the grid', () => {
  // [risers, m each, m of tread]: the watchtower's on eleven seeds, on seed 5, and a steeper one. (Not every stair a body climbs: 0.38 m
  // risers on 0.5 m treads, 37 degrees, are more than stairRise at some places)
  it.each([[12, 0.292, 0.555], [13, 0.282, 0.508], [13, 0.3, 0.47]])('%i risers of %f m, treads %f m deep: a way down it and up it wherever it stands', (n, rise, tread) => {
    const none: string[] = [];
    let before = 0;
    for (let k = 0; k < 15; k++) {
      const x0 = k / 10, top = n * rise, end = x0 + (n - 1) * tread;
      const s = [solid(box3(end, -1, -1.5, end + 3, top, 1.5))];
      for (let i = 0; i < n - 1; i++) s.push(solid(box3(x0 + tread * i, -1, -1.5, x0 + tread * (i + 1), rise * (i + 1), 1.5)));
      const up = at(end + 1.5, top, 0), low = at(x0 - 6, 0, 0), phys = () => new PhysicsWorld(flatLevel(s));
      if (!Array.isArray(gentlePlanner(phys(), 0.35, 1.7, GRID.maxRise).path(up, low, 1))) none.push(`down, foot at ${x0}`);
      if (!Array.isArray(gentlePlanner(phys(), 0.35, 1.7, GRID.maxRise).path(low, up, 1))) none.push(`up, foot at ${x0}`);
      if (!Array.isArray(new GroundPlanner(phys(), 0.35, 1.7, GRID.maxRise).path(up, low, 1))) before++;
    }
    console.log(`[stairs] ${n} x ${rise} / ${tread}: without the stair rule no way down at ${before} of 15 places`);
    expect(none).toEqual([]);
  });
  it('a wall of 1.5 m is still none', () => {
    const phys = new PhysicsWorld(flatLevel([solid(box3(0, -1, -30, 8, 1.5, 30))]));
    expect(gentlePlanner(phys, 0.35, 1.7, GRID.maxRise).path(at(4, 1.5, 0), at(-6, 0, 0), 1)).toBeNull();
  });
});
describe('the roof over the platform', () => {
  it.each([[0.7, -1.4], [1, -3.1], [2, -1], [-0.1, -2]])('two together, the player at (%f, %f) up there: both on the roof within 20 s, none left on the steps', (x, z) => {
    const q = at(x, ROOF + 0.001, z), bad: string[] = [];
    for (const [i, p] of FROM.entries()) {
      const s = stage(tower(true), [p, at(p.x + 1.5, 0, p.z + 1.2)], q);
      const r = climb(s, q, 25);
      if (r.all > 20 || r.swing > 10) bad.push(`from ${i}: swing ${r.swing.toFixed(1)}, all up ${r.all.toFixed(1)}, at ${s.bs.map((b) => `(${b.pos.x.toFixed(1)}, ${b.pos.y.toFixed(1)}, ${b.pos.z.toFixed(1)}) ${b.debug().action}`).join(' ')}`);
    }
    console.log(`[roof] player at (${x}, ${z}): ${bad.length ? bad.join(' | ') : 'all up'}`);
    expect(bad).toEqual([]);
  });
  // (the player fights them on the platform and goes on up: the roof's map does not know the floor they stand on)
  it.each([[1.5, -2], [0.9, -1.2], [2, -3], [0.2, -2.6]])('he stands on the platform at (%f, %f) when the player goes up to the roof: he comes up after him', (x, z) => {
    const s = stage(tower(true), [at(x, FLOOR + 0.001, z)], at(0.5, FLOOR + 0.001, -1.5));
    for (let i = 0; i < 30; i++) s.step(at(0.5, FLOOR + 0.001, -1.5));
    Object.assign(s.bs[0].pos, at(x, FLOOR + 0.001, z));
    const r = climb(s, TOP, 25);
    console.log(`[roof] from the platform (${x}, ${z}): up ${r.all.toFixed(1)}, swing ${r.swing.toFixed(1)}, at (${s.bs[0].pos.x.toFixed(1)}, ${s.bs[0].pos.y.toFixed(1)}, ${s.bs[0].pos.z.toFixed(1)})`);
    expect(r.all).toBeLessThan(20);
  });
  it.each([1, 2, 3, 4])('he stands on step %i of the second flight without a way: he goes on up', (k) => {
    const y = FLOOR + 0.275 * k, s = stage(tower(true), [at(-0.5 + 0.46 * (k - 0.5), y + 0.001, 0.15)], TOP);
    const r = climb(s, TOP, 20);
    console.log(`[roof] from step ${k}, ${(TOP.y - y).toFixed(2)} m under him: up after ${r.all.toFixed(1)} s`);
    expect(r.all).toBeLessThan(10);
  });
  it.each([['the corner between stair and landing', -2.9, FLOOR, -0.1], ['the same, farther out', -2.9, FLOOR, 0.1], ['the first stair, beside the landing', -2.85, RISER * 7, -0.2], ['a corner of the next riser, no room there beside the landing', -3.1, RISER * 8, -0.2], ['the landing\'s outer edge', -1.5, FLOOR, 1.05], ['the same, farther up', -0.9, FLOOR, 1.05]])('he has come to rest over %s: he asks again once he has stepped in', (name, x, y, z) => {
    const s = stage(tower(true), [at(x, y + 0.001, z)], TOP);
    const r = climb(s, TOP, 20);
    console.log(`[edge] ${name}: up after ${r.all.toFixed(1)} s`);
    expect(r.all).toBeLessThan(12);
  });
  it('he has come to rest half over the edge of the second flight: a step in, and on up', () => {
    const s = stage(tower(true), [at(0.4, FLOOR + 0.826, 1.05)], TOP);
    const r = climb(s, TOP, 20);
    console.log(`[roof] half over the edge: up after ${r.all.toFixed(1)} s`);
    expect(r.all).toBeLessThan(10);
  });
  it('knocked back down the stair four times: he comes up all the same', () => {
    const s = stage(tower(true), [at(-13, 0, 2)], TOP), b = s.bs[0] as unknown as { pos: Vec3; push(v: Vec3): void; view(): { grounded: boolean } };
    let n = 0, up = Infinity;
    for (let i = 1; i <= 40 * 60 && up === Infinity; i++) {
      s.step(TOP);
      if (n < 4 && b.view().grounded && b.pos.y > FLOOR + 0.5) {
        n++;
        Object.assign(b.pos, at(-4, RISER * 5 + 0.001, -2));
        (b as unknown as { pushedAt: number }).pushedAt = s.w.sim.time;
      }
      if (n === 4 && b.view().grounded && TOP.y - b.pos.y <= 0.2) up = i / 60;
    }
    console.log(`[roof] knocked back ${n} times: up after ${up.toFixed(1)} s`);
    expect(up).toBeLessThan(40);
  });
  // (west: onto the first stair, under the roof's edge; south and east: the ground)
  it.each([['west', -0.9, -2.1], ['south', 0.7, -4.1], ['east', 4.5, -1]])('one falls off to the %s while his mate fights up there: he comes up again', (name, x, z) => {
    const q = at(1, ROOF + 0.001, -2), s = stage(tower(true), [at(-12, 0, -7), at(-13, 0, 2)], q);
    climb(s, q, 25);
    for (let i = 0; i < 120; i++) s.step(q, false);
    const b = s.bs[0], peek = b as unknown as { way: unknown; wayRefused: { from: unknown } | null; seen: boolean };
    Object.assign(b.pos, at(x, ROOF - 0.5, z));
    Object.assign(b.vel, at(0, 0, 0));
    let was = '', t = Infinity;
    const log: string[] = [];
    for (let i = 1; i <= 25 * 60 && t === Infinity; i++) {
      s.step(q, false);
      const k = `${b.awareness()} ${peek.way ? 'way' : peek.wayRefused ? (peek.wayRefused.from ? 'none' : 'legs') : 'no way'}${peek.seen ? ' sees' : ''}`;
      if (k !== was && log.length < 14) log.push(`${(i / 60).toFixed(1)} ${k} (${b.pos.x.toFixed(1)}, ${b.pos.y.toFixed(1)}, ${b.pos.z.toFixed(1)})`);
      was = k;
      if (i > 30 && b.view().grounded && q.y - b.pos.y <= 0.2) t = i / 60;
    }
    console.log(`[roof] fell ${name}: up again after ${t.toFixed(1)} s | ${log.join(' > ')}`);
    expect(t).toBeLessThan(25);
  });
  for (const men of [1, 2])
    it(`${men === 1 ? 'one bandit' : 'two together'}, from four places: up both flights, the first swing within 10 s, all up within 20 s`, { timeout: 120_000 }, () => {
      const rows = FROM.map((p) => {
        const r = climb(stage(tower(true), men === 1 ? [p] : [p, at(p.x + 1.5, 0, p.z + 1)], TOP), TOP, 30);
        return { r, row: `from (${p.x}, ${p.z}): first swing ${r.swing.toFixed(1)} s, all up ${r.all.toFixed(1)} s` };
      });
      console.log(`[roof] ${men}: ${rows.map((q) => q.row).join(' | ')}`);
      expect(rows.filter((q) => q.r.swing > 10 || q.r.all > 20).map((q) => q.row)).toEqual([]);
    });
  it('and home again from up there, seated at their posts', { timeout: 120_000 }, () => {
    const s = stage(tower(true), [at(-13, 0, 2), at(-12, 0, -7)], TOP, 'sit');
    expect(climb(s, TOP, 30).all).toBeLessThan(30);
    const far = at(-55, 0.001, -55);
    const posts = [at(-13, 0, 2), at(-12, 0, -7)];
    let home = Infinity;
    for (let i = 1; i <= 90 * 60 && home === Infinity; i++) {
      s.step(far, false);
      if (s.bs.every((b, k) => peek(b).seated && distXZ(b.pos, posts[k]) < 0.5 && b.pos.y < 0.1)) home = i / 60;
    }
    console.log(`[roof] home after ${home.toFixed(1)} s; left at ${s.bs.map((b) => `(${b.pos.x.toFixed(1)}, ${b.pos.y.toFixed(1)}, ${b.pos.z.toFixed(1)})`).join(' ')}`);
    expect(home).toBeLessThan(90);
  });
  it('the player on the platform under it, the roof there or not: reached as before, by the ordinary map', () => {
    const q = at(1, FLOOR + 0.001, -2);
    expect(q.y).toBeLessThan(GRID.deckAbove);
    const s = stage(tower(true), [at(-4, 0, 7)], q);
    expect(climb(s, q, 25).all).toBeLessThan(25);
    expect(peek(s.bs[0]).highGround).toBeNull();
  });
  it('he comes down from the roof to the platform while they are on their way: they get him there', () => {
    const low = at(1, FLOOR + 0.001, -2);
    const s = stage(tower(true), [at(-13, 0, 2)], TOP);
    for (let i = 0; i < 4 * 60; i++) s.step(TOP);
    expect(climb(s, low, 25).swing).toBeLessThan(25);
  });
  it.each([4, 7, 14])('three mates stand across the first stair for %i s: he waits behind them, then goes on up', (secs) => {
    const across = [-1, -2, -3].map((z) => at(-3.3, RISER * 6 + 0.001, z));
    const s = stage(tower(true), [at(-13, 0, -2), ...across], TOP);
    const [him, ...three] = s.bs;
    let up = Infinity;
    for (let i = 1; i <= 35 * 60 && up === Infinity; i++) {
      // (held there, then gone)
      three.forEach((b, k) => { Object.assign(b.pos, i < secs * 60 ? across[k] : at(-40, 0, 30 + 3 * k)); Object.assign(b.vel, at(0, 0, 0)); });
      s.step(TOP);
      if (him.view().grounded && ROOF - him.pos.y <= 0.2) up = i / 60;
    }
    console.log(`[roof] behind three mates for ${secs} s: up after ${up.toFixed(1)} s`);
    expect(up).toBeGreaterThan(secs);
    expect(up).toBeLessThan(secs + 15);
  });
  it('without the second flight there is no way: they stay below, and nobody hangs on the first', () => {
    const s = stage(tower(false), [at(-13, 0, 2)], TOP);
    for (let i = 0; i < 25 * 60; i++) s.step(TOP);
    expect(s.bs[0].pos.y).toBeLessThan(FLOOR + 0.1);
    expect(s.w.events('enemyTelegraph')).toHaveLength(0);
  });
});
describe('the player within reach of the last steps', () => {
  it.each([['at the roof\'s edge', at(1.9, ROOF + 0.001, -1)], ['at the head of the steps', at(2.9, FLOOR + 1.926, -0.2)]])('%s: each man\'s first blow begins on the steps', (name, q) => {
    const s = stage(tower(true), [at(-13, 0, 2), at(-12, 0, -7)], q), first = new Map<number, number>(), blows = new Map<number, number[]>();
    let both = Infinity;
    for (let i = 1; i <= 25 * 60; i++) {
      const seen = s.w.events('enemyTelegraph').length;
      s.step(q);
      for (const e of s.w.events('enemyTelegraph').slice(seen)) {
        const id = e.p.enemyId as number, y = s.bs.find((b) => b.id === id)!.pos.y;
        if (!first.has(id)) first.set(id, y);
        blows.set(id, [...(blows.get(id) ?? []), y]);
      }
      if (both === Infinity && s.bs.every((b) => b.view().grounded && q.y - b.pos.y <= 0.35)) both = i / 60;
    }
    console.log(`[steps] ${name}: ${[...blows].map(([id, y]) => `${id} ${y.slice(0, 6).map((v) => (q.y - v).toFixed(2)).join(' ')}`).join(' | ')} m under him; both up after ${both.toFixed(1)} s`);
    expect(first.size).toBe(2);
    expect(Math.min(...first.values())).toBeLessThan(q.y - 0.1);
    // (at the head of the steps he bars the way himself: the one behind goes on striking from where he is)
    if (q.x < 2.5) expect(both).toBeLessThan(20);
    for (const y of blows.values()) expect(y.length).toBeGreaterThan(3);
  });
});
describe('a blow from the steps begins sooner and reaches no farther', () => {
  /** A bandit on the ground under a player who stands 1.2 m up on a block, `off` m away, and does not move. `held`: he may not step in. */
  const blow = (off: number, held: boolean) => {
    const him = at(0, 0.001, 0), q = at(0, 1.201, off), s = stage(flatLevel([solid(box3(-1, 0, off - 0.35, 1, 1.2, off + 2))]), [him], q), b = s.bs[0];
    for (let i = 0; i < 30; i++) { Object.assign(b.pos, him); s.step(q); }
    Object.assign(b, { yaw: 0, cooldown: 0 });
    const steps = b as unknown as { strikesFromStair(ctx: unknown, w: unknown, at: Vec3): boolean }, seen = s.w.log.length;
    const begun = steps.strikesFromStair(s.w.ctx(), { at: q }, q), t0 = s.w.sim.time;
    let hitAt = -1;
    (s.w.player as unknown as Held).health.invuln = 0;
    for (let i = 0; i < 60 && hitAt < 0; i++) {
      if (held) Object.assign(b.pos, him);
      Object.assign(s.w.player.pos, q);
      Object.assign(s.w.player.vel, at(0, 0, 0));
      (s.w.player as unknown as Held).health.invuln = 0;
      s.w.step();
      if (s.w.log.slice(seen).some((e) => e.type === 'playerDamaged')) hitAt = s.w.sim.time - t0;
    }
    return { begun, hitAt, off: Math.hypot(b.pos.x - q.x, b.pos.z - q.z), told: s.w.log.slice(seen).filter((e) => e.type === 'enemyTelegraph').length };
  };
  it('begun 2.4 m off and 1.2 m under a player who stands still: told in full, and it misses from there', () => {
    const r = blow(2.4, true), free = blow(2.4, false), near = blow(1.3, true);
    console.log(`[reach] held at 2.4 m: begun ${r.begun}, hit ${r.hitAt.toFixed(2)} | free: hit ${free.hitAt.toFixed(2)} s, then ${free.off.toFixed(2)} m off | held at 1.3 m: hit ${near.hitAt.toFixed(2)} s`);
    expect(r).toMatchObject({ begun: true, hitAt: -1, told: 1 });
    // (the same scene from where the blade does reach: it lands, and not before the whole tell)
    expect(near.begun).toBe(true);
    expect(near.hitAt).toBeGreaterThan(0.5);
  });
});
describe('home from the rim of the roof', () => {
  // (standing on the roof's edge, his middle over the steps 0.8 to 1.6 m below: the grid had him on those steps, and no way down)
  it.each([0.3, 0.7, 1, 1.3, 1.8])('his middle over the second flight, %f m along it: he is home and seated', (x) => {
    const post = at(-9.8, 0, -5), far = at(50, 0, 50), s = stage(tower(true), [post], far, 'sit'), b = s.bs[0];
    for (let i = 0; i < 40 * 60 && b.awareness() !== 'unaware'; i++) s.step(far, false);
    expect(b.awareness()).toBe('unaware');
    Object.assign(b.pos, at(x, ROOF + 0.001, -0.3));
    Object.assign(b.vel, at(0, 0, 0));
    // (he has walked along the rim in vain and asks for the way from here)
    const him = b as unknown as { goHome(ctx: unknown): boolean; beginAsk(ctx: unknown, h: unknown): void; home: unknown };
    him.goHome(s.w.ctx());
    him.beginAsk(s.w.ctx(), him.home);
    let home = Infinity;
    for (let i = 1; i <= 40 * 60 && home === Infinity; i++) {
      s.step(far, false);
      if (Math.hypot(b.pos.x - post.x, b.pos.z - post.z) < 0.6 && b.pos.y < 0.3) home = i / 60;
    }
    console.log(`[rim] from ${x} m along: home after ${home.toFixed(1)} s, at (${b.pos.x.toFixed(1)}, ${b.pos.y.toFixed(1)}, ${b.pos.z.toFixed(1)})`);
    expect(home).toBeLessThan(40);
  });
});
describe('a queue on the stair', () => {
  type Queue = { mateAhead(ctx: unknown, p: Vec3): boolean };
  const crowd = (n: number, side: number) => {
    const w = setupReal(Array.from({ length: n }, (_, i) => spawn(900 + i, at((i % side) * 1.3 - 20, 0, Math.floor(i / side) * 0.95 - 20), 0)), at(50, 0, 50), flatLevel(), 0, { autoRespawn: false });
    w.step();
    return w;
  };
  it.each([8, 16, 32, 64])('%i climbers: each looks only at those near him', (n) => {
    const w = crowd(n, 4);
    let looked = 0;
    for (const b of w.bandits()) { const was = b.alive.bind(b); b.alive = () => { looked++; return was(); }; }
    const ctx = w.ctx();
    for (const b of w.bandits()) (b as unknown as Queue).mateAhead(ctx, at(b.pos.x, 0, b.pos.z + 5));
    console.log(`[queue] ${n} climbers looked at ${looked} others in one step (all of them: ${n * (n - 1)})`);
    expect(looked).toBeLessThanOrEqual(n * 16);
  });
  it('one set down before him within the same step, after the first look: he does not give the way up for that', () => {
    type Climber = { alongWay(ctx: unknown, w: unknown, speed: number, drop: number): string };
    const go = (ahead: boolean) => {
      const w = setupReal([spawn(900, at(0, 0, 0), 0), spawn(901, at(10, 0, 0), 0)], at(50, 0, 50), flatLevel(), 0, { autoRespawn: false });
      w.step();
      const [b, mate] = w.bandits(), ctx = w.ctx(), p = { ...at(b.pos.x, b.pos.y, b.pos.z + 5), tight: true, rest: 0 };
      expect((b as unknown as Queue).mateAhead(ctx, p)).toBe(false);
      if (ahead) Object.assign(mate.pos, at(b.pos.x, b.pos.y, b.pos.z + 1));
      // (one step before he gives up, no headway made)
      return (b as unknown as Climber).alongWay(ctx, { path: [p], i: 0, best: 5, stuck: BANDIT_AI.wayGiveUp - 1 / 120, at: p, gen: 0 }, 5, 1);
    };
    expect(go(true)).toBe('on');
    expect(go(false)).toBe('stuck');
  });
  it('and finds the same one before him as a look through all of them', () => {
    const w = crowd(40, 8), ctx = w.ctx();
    let yes = 0;
    for (const b of w.bandits()) for (let k = 0; k < 8; k++) {
      const dir = (k * Math.PI) / 4, p = at(b.pos.x + 4 * Math.sin(dir), 0, b.pos.z + 4 * Math.cos(dir));
      // (some of them pushed together, so that there is somebody to find)
      const all = w.bandits().some((a) => { const x = a.pos.x - b.pos.x, z = a.pos.z - b.pos.z, d = Math.hypot(x, z); return a !== b && a.alive() && d < 1.1 && x * (p.x - b.pos.x) + z * (p.z - b.pos.z) > 0.3 * d * 4; });
      expect((b as unknown as Queue).mateAhead(ctx, p)).toBe(all);
      if (all) yes++;
    }
    expect(yes).toBeGreaterThan(0);
  });
});
describe('thrown off a roof marked for it (Solid.throwOff)', () => {
  const HEAVY = { kind: 'heavy', damage: 1, knockback: 9, heavy: true }, RUSH = { kind: 'rush', damage: 1, knockback: 9 };
  const SIDES: [string, Vec3, Vec3][] = [['west', at(0.1, ROOF, -2), at(1.4, ROOF, -2)], ['south', at(1, ROOF, -3), at(1, ROOF, -1.7)], ['east', at(2.1, ROOF, -3.1), at(0.8, ROOF, -3.1)], ['north', at(0.4, ROOF, -0.9), at(0.4, ROOF, -2.2)]];
  /** One bandit up there, struck once from `q`; the lowest he comes in the next 1.5 s (he may be on his way up again by then). */
  const strike = (level: Level, him: Vec3, q: Vec3, hit: object) => {
    const s = stage(level, [him], q);
    for (let i = 0; i < 20; i++) { Object.assign(s.bs[0].pos, him); s.step(q); }
    deliverHit(s.w.ctx(), s.bs[0], makeHit(s.w.player, s.bs[0], hit as never));
    const hp = s.bs[0].hp();
    let low = Infinity;
    for (let i = 0; i < 90; i++) {
      s.step(q);
      low = Math.min(low, s.bs[0].pos.y);
    }
    return { s, b: s.bs[0], hp, low };
  };
  it.each(SIDES)('a heavy blow and a Rush carry him over the %s rim, the fall costs nothing, and he comes back up', (name, him, q) => {
    for (const hit of [HEAVY, RUSH]) {
      const { s, b, hp, low } = strike(marked(tower(true)), him, q, hit);
      expect(low, name).toBeLessThan(ROOF - 0.5);
      expect(b.hp()).toBe(hp);
      const r = climb(s, q, 25);
      console.log(`[off] ${name} ${hit.kind}: lands at ${low.toFixed(1)}, up again after ${r.all.toFixed(1)} s, ${b.awareness()}`);
      expect(b.awareness()).toBe('alert');
      expect(r.all).toBeLessThan(25);
    }
  });
  it.each([['a light swing', { kind: 'swipe', damage: 1, knockback: 9 }], ['the launcher', { kind: 'launcher', damage: 1, knockback: 9 }], ['the sprint attack', { kind: 'sprintSlash', damage: 1, knockback: 9 }], ['Fire', { kind: 'fire', damage: 1, knockback: 14, heavy: true }], ['a shuriken', { kind: 'shuriken', damage: 1, knockback: 9, heavy: true }]])('%s never does', (_name, hit) => {
    for (const [, him, q] of SIDES) expect(strike(marked(tower(true)), him, q, hit).low).toBeGreaterThan(ROOF - 0.35);
  });
  it('a leg sweep after a heavy blow: it is the sweep that counts, and that carries nobody over the rim', () => {
    const him = at(1, ROOF, -3), q = at(1, ROOF, -1.7), s = stage(marked(tower(true)), [him], q), b = s.bs[0];
    for (let i = 0; i < 20; i++) { Object.assign(b.pos, him); s.step(q); }
    // (the heavy blow leaves him where he is: only its permission could stay behind)
    deliverHit(s.w.ctx(), b, makeHit(s.w.player, b, { kind: 'heavy', damage: 1, knockback: 0.1, heavy: true } as never));
    for (let i = 0; i < 90; i++) { Object.assign(b.pos, him); s.step(q); }
    const r = deliverHit(s.w.ctx(), b, makeHit(s.w.player, b, { kind: 'legSweep', damage: 1, knockback: 9 } as never)), did = (b as unknown as { action: string }).action;
    let low = Infinity;
    for (let i = 0; i < 90; i++) { s.step(q); low = Math.min(low, b.pos.y); }
    console.log(`[sweep] applied ${r.applied}, ${did}: lowest ${low.toFixed(2)}, at (${b.pos.x.toFixed(1)}, ${b.pos.z.toFixed(1)})`);
    expect(did).toBe('down');
    expect(low).toBeGreaterThan(ROOF - 0.35);
  });
  it('a roof without the mark holds him, as before', () => {
    for (const [, him, q] of SIDES) expect(strike(tower(true), him, q, HEAVY).low).toBeGreaterThan(ROOF - 0.35);
  });
  it('nobody hits him: the mark changes nothing, step for step, and he never falls off', () => {
    const run = (level: Level) => {
      const s = stage(level, [at(1.8, ROOF, -2.6), at(0.2, ROOF, -1)], TOP), out: number[] = [];
      let low = Infinity;
      for (let i = 0; i < 60 * 60; i++) {
        s.step(at(1 + 1.2 * Math.sin(i / 50), ROOF + 0.001, -2 + 1.2 * Math.cos(i / 37)));
        for (const b of s.bs) {
          out.push(b.pos.x, b.pos.y, b.pos.z, b.yaw);
          low = Math.min(low, b.pos.y);
        }
      }
      return { out, low };
    };
    const a = run(marked(tower(true))), b = run(tower(true));
    console.log(`[off] nobody hits them: lowest ${a.low.toFixed(2)} (platform ${FLOOR.toFixed(2)}, roof ${ROOF.toFixed(2)})`);
    expect(a.out).toEqual(b.out);
    expect(a.low).toBeGreaterThan(FLOOR - 0.1);
  });
  it('the player has jumped down after him: he fights on below', () => {
    const { s, b } = strike(marked(tower(true)), SIDES[1][1], SIDES[1][2], HEAVY);
    const n = s.w.events('enemyTelegraph').length, q = at(3, 0.001, -8);
    let t = Infinity;
    for (let i = 1; i <= 10 * 60 && t === Infinity; i++) { s.step(q); if (s.w.events('enemyTelegraph').length > n) t = i / 60; }
    console.log(`[off] the player below: strikes after ${t.toFixed(1)} s`);
    expect(b.pos.y).toBeLessThan(1);
    expect(t).toBeLessThan(8);
  });
});
