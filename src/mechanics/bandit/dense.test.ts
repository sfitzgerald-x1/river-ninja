// DENSE GROWTH for the bandits (the Mechanics Lead's rule; shared/perception.ts, enemies/dense.test.ts for the blades): a
// waiting road ambush misses a careful sneaker, a runner is heard, walks are slowed as he is. THE REAL PLAYER on real input.
import { describe, expect, it } from 'vitest';
import type { InputState, Zone } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { classVariance } from '../shared/enemy';
import { DENSE_FULL_DEPTH, denseDepth } from '../shared/growth';
import { BANDIT, MOVE } from '../shared/tuning';
import type { BanditActor } from './bandit';
import { at, flatLevel, setupReal, spawn, zone } from './testkit';

const PI = Math.PI;
const strip = (dense: boolean, r = 40) => flatLevel([], [{ ...zone('thicket', box3(-r, -1, -r, r, 8, r)), ...(dense ? { dense: true } : {}) } as Zone]);
const waiting = (id: number, x: number, z: number, road = at(0, 0, 4), radius = 9) => spawn(id, at(x, 0, z), 0, { groupId: 41, ambush: { at: road, radius } });
type W = ReturnType<typeof setupReal>;
const toward = (w: W, q: Vec3, sneak: boolean): InputState => scriptedInput(sneak ? ['forward', 'sneak'] : ['forward'], [], [], Math.atan2(q.x - w.player.pos.x, q.z - w.player.pos.z));
const sprung = (w: W) => w.events('ambush').length;
const one = (w: W, id: number) => w.bandits().find((b) => b.id === id)! as BanditActor;

describe('bandits in dense growth', () => {
  it('a sneaker passes 4 m behind a waiting ambush unnoticed; in an ordinary thicket the same walk springs it', () => {
    for (const dense of [true, false]) {
      const w = setupReal([waiting(4101, 0, 0), waiting(4102, 5, 1)], at(-9, 0, -4), strip(dense), PI / 2);
      for (let i = 0; i < 600 && w.player.pos.x < 6; i++) w.step(toward(w, at(7, 0, -4), true));
      expect(sprung(w), dense ? 'dense' : 'ordinary').toBe(dense ? 0 : 1);
    }
  });
  it('he is noticed in front of its face within 2.5 m, started there or circled round from behind', () => {
    const w = setupReal([waiting(4111, 0, 0)], at(0, 0, 1.95), strip(true), PI);
    for (let i = 0; i < 60; i++) w.step(scriptedInput(['sneak']));
    expect(sprung(w)).toBe(1);
    const c = setupReal([waiting(4112, 0, 0)], at(0, 0, -4), strip(true));
    const go = (q: Vec3) => { for (let i = 0; i < 300 && distXZ(c.player.pos, q) > 0.04 && !sprung(c); i++) c.step(toward(c, q, true)); };
    go(at(0, 0, -1.7));
    for (let i = 0; i < 60; i++) c.step(scriptedInput(['sneak']));
    expect(sprung(c), 'behind it').toBe(0);
    for (let d = 170; d >= 0 && !sprung(c); d -= 5) go(at(2.2 * Math.sin((d * PI) / 180), 0, 2.2 * Math.cos((d * PI) / 180)));
    expect(sprung(c), 'in front of it').toBe(1);
  });
  it('a runner outside the circle springs it by ear, at its own share of the 12 m, and it looks where he was', () => {
    const w = setupReal([waiting(4121, 0, 0, at(0, 0, 30), 2)], at(0, 0, -16), strip(true));
    for (let i = 0; i < 300 && !sprung(w); i++) w.step(toward(w, at(0, 0, 20), false));
    expect(sprung(w)).toBe(1);
    const d = distXZ(w.player.pos, one(w, 4121).pos), spot = { ...w.player.pos };
    expect(d).toBeLessThanOrEqual(12 * BANDIT.hearingMul + 0.1);
    expect(d).toBeGreaterThan(12 * BANDIT.hearingMul - 0.5);
    expect(distXZ((one(w, 4121) as unknown as { squad: { ambushSpot: Vec3 } }).squad.ambushSpot, spot)).toBeLessThan(0.1);
  });
  it('it chases him no faster than he runs there, and keeping pace is not being stuck', () => {
    const w = setupReal([spawn(4131, at(0, 0, -60), 0, { groupId: 42 })], at(0, 0, -54), strip(true, 90));
    const b = one(w, 4131);
    let top = 0, held = false;
    for (let i = 0; i < 12 * 60; i++) {
      w.player.health.hp = w.player.health.max;
      (b as unknown as { notice(c: unknown, at: Vec3, why: string): void }).notice(w.ctx(), { ...w.player.pos }, 'group');
      const from = { ...b.pos };
      w.step(scriptedInput(['forward']));
      if (i > 60) top = Math.max(top, distXZ(b.pos, from) * 60);
      held ||= (b as unknown as { stuckTries: number }).stuckTries > 0;
    }
    expect(top).toBeGreaterThan(MOVE.dense.run - 0.4);
    expect(top).toBeLessThan(MOVE.dense.run + 0.15);
    expect(held, 'no detour, no holding').toBe(false);
  });
  it('where nobody stands in dense growth nothing changes: an ambush and the brawl after it, step for step, with and without dense growth elsewhere in the level', () => {
    const run = (elsewhere: boolean) => {
      const zones = [zone('thicket', box3(-30, -1, -30, 30, 8, 30)), ...(elsewhere ? [{ ...zone('thicket', box3(45, -1, 45, 58, 8, 58)), dense: true } as Zone] : [])];
      const w = setupReal([waiting(4141, 0, 0), waiting(4142, 3, 1)], at(-14, 0, 4), flatLevel([], zones), PI / 2);
      const out: string[] = [];
      for (let i = 0; i < 600; i++) {
        w.player.health.hp = w.player.health.max;
        w.step(i % 50 < 25 ? scriptedInput(['forward'], i % 25 === 0 ? ['attack'] : [], [], Math.atan2(4 - w.player.pos.x, 4 - w.player.pos.z)) : scriptedInput([]));
        out.push(w.bandits().map((b) => `${b.awareness()} ${b.pos.x},${b.pos.y},${b.pos.z},${b.yaw}`).join(';'));
      }
      expect(sprung(w)).toBe(1);
      return out;
    };
    expect(run(true)).toEqual(run(false));
  });
});

describe('its speed variance never takes a bandit past the growth’s limits', () => {
  // the quickest bandit the spawn ids give (variance is a hash of the id), and the reviewer's own: #2503, who ran at
  // 5.06 m/s and walked at 2.80 in the authored sakura camp
  const quickest = Array.from({ length: 4000 }, (_, i) => i + 1).reduce((a, b) => (classVariance(b).speed > classVariance(a).speed ? b : a));
  type Peek = { edge: unknown; relay(c: unknown, at: Vec3, t: number): void };
  /** Its fastest step with BOTH ends at full depth (or, on clear ground, any step), chasing him or on its round. */
  const fastest = (id: number, how: 'chase' | 'patrol' | 'edge', dense: boolean) => {
    const pts = [at(0, 0, -20), at(0, 0, 20)];
    // 'edge': a 2.5 m trench across its way, open at one end — it follows the edge round
    const lvl = how === 'edge' ? flatLevel([], strip(dense, 90).zones as Zone[], (x, z) => (Math.abs(z) < 2 && x < 14 ? -2.5 : 0)) : strip(dense, 90);
    const w = setupReal([spawn(id, at(0, 0, how === 'edge' ? -8 : -20), 0, { groupId: 43, ...(how === 'patrol' ? { patrol: pts } : {}) })], how === 'patrol' ? at(80, 0, 80) : at(0, 0, how === 'edge' ? 9 : 0), lvl);
    const b = one(w, id);
    const ctx = () => ({ level: w.sim.level, physics: w.sim.physics }) as never;
    let top = 0, steps = 0, edges = 0;
    for (let i = 0; i < 8 * 60; i++) {
      w.player.health.hp = w.player.health.max;
      if (how !== 'patrol') (b as unknown as Peek).relay(w.ctx(), { ...w.player.pos }, w.sim.time);
      const d0 = denseDepth(ctx(), b.pos);
      w.step(how === 'chase' ? scriptedInput(['forward']) : scriptedInput([]));
      if (dense && (d0 < DENSE_FULL_DEPTH || denseDepth(ctx(), b.pos) < DENSE_FULL_DEPTH)) continue;
      steps++;
      if ((b as unknown as Peek).edge) edges++;
      top = Math.max(top, Math.hypot(b.vel.x, b.vel.z));
    }
    return { top, steps, edges };
  };
  for (const [name, id] of [['#2503', 2503], [`#${quickest}, the quickest of 4,000 ids`, quickest]] as const)
    it(`${name}: at most ${MOVE.dense.run} m/s after him and ${MOVE.dense.walk} on its round, along an edge too; in the open its own full speed`, () => {
      const k = classVariance(id).speed;
      expect(k).toBeGreaterThan(1.07);
      const r = { chase: fastest(id, 'chase', true), edge: fastest(id, 'edge', true), patrol: fastest(id, 'patrol', true), open: fastest(id, 'chase', false), openWalk: fastest(id, 'patrol', false) };
      console.log(`[dense] ${name}, variance ${k.toFixed(3)}: chase ${r.chase.top.toFixed(3)}, along an edge ${r.edge.top.toFixed(3)} (${r.edge.edges} edge steps), patrol ${r.patrol.top.toFixed(3)} m/s; in the open ${r.open.top.toFixed(3)} / ${r.openWalk.top.toFixed(3)}`);
      for (const q of [r.chase, r.edge]) {
        expect(q.steps).toBeGreaterThan(200);
        expect(q.top).toBeLessThanOrEqual(MOVE.dense.run + 1e-6);
      }
      expect(r.edge.edges, 'it did follow the edge').toBeGreaterThan(20);
      expect(r.patrol.top).toBeLessThanOrEqual(MOVE.dense.walk + 1e-6);
      expect(r.patrol.top).toBeGreaterThan(MOVE.dense.walk - 0.1);
      expect(r.open.top).toBeCloseTo(BANDIT.chaseSpeed * k, 3);
      expect(r.openWalk.top).toBeCloseTo(BANDIT.walkSpeed * k, 3);
    });
});
