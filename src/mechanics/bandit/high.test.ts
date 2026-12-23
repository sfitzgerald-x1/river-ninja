// A FLOOR HIGHER THAN THE ORDINARY MAP KNOWS, over another floor: the roof of the sakura watchtower, 2.2 m over the archer's platform, with its second flight
// (the user, of the two under it: "They should be able to climb up and chase you."). The camp coder's own measures on seed 1, on flat ground, moved
// by whole cells of the planner's grid (x - 60, z + 66).
import { describe, expect, it } from 'vitest';
import type { Actor, Level } from '../../core/contract';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { BANDIT_AI, type BanditActor } from './bandit';
import { PhysicsWorld } from '../../core/physics';
import { gentlePlanner, GRID, GroundPlanner } from './groundPath';
import { at, flatLevel, setupReal, solid, spawn } from './testkit';

type Held = Actor & { vel: Vec3; health: { hp: number; max: number; invuln: number } };
type Peek = { highGround: unknown; homeHigh: unknown; wayGround: unknown; seated: boolean };
const peek = (b: BanditActor) => b as unknown as Peek;
const RISER = 0.292;
const FLOOR = 12 * RISER;
const ROOF = FLOOR + 2.2;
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
    for (const b of s.bs) if (b.view().grounded && q.y - b.pos.y <= BANDIT_AI.swingDy) up.add(b.id);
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
  it.each([4, 7])('three mates stand across the first stair for %i s: he waits behind them, then goes on up', (secs) => {
    const across = [-1, -2, -3].map((z) => at(-3.3, RISER * 6 + 0.001, z));
    const s = stage(tower(true), [at(-13, 0, -2), ...across], TOP);
    const [him, ...three] = s.bs;
    let up = Infinity;
    for (let i = 1; i <= 35 * 60 && up === Infinity; i++) {
      // (held there, then gone)
      three.forEach((b, k) => { Object.assign(b.pos, i < secs * 60 ? across[k] : at(-40, 0, 30 + 3 * k)); Object.assign(b.vel, at(0, 0, 0)); });
      s.step(TOP);
      if (him.view().grounded && ROOF - him.pos.y <= BANDIT_AI.swingDy) up = i / 60;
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
