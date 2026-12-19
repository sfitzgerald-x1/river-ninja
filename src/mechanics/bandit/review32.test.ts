// ARENA 1 chase confirmation (821d40ff) — the reviewer's planner repros pinned: a gate that OPENS ends the immunity and
// he routes through; a gate that CLOSES across his route makes him re-plan (here: no other way — he holds and throws,
// never walks into the leaves); four same-body searches all finish (a FIFO, no eviction); and a pursuit that stops
// gaining makes him stand and throw while the search goes on (no immunity).
import { describe, expect, it, vi } from 'vitest';
import { FIXED_DT, type Level } from '../../core/contract';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { PhysicsWorld, bodyBox } from '../../core/physics';
import { terrainFromFn } from '../../core/terrain';
import { kingSpawn } from './arena';
import { ascentFort } from './ascent';
import { GRID, GroundPlanner, PENDING } from './groundPath';
import { KING_AI, KING_H, KING_R } from './king';
import { at, flatLevel, setupReal, solid } from './kingkit';

vi.setConfig({ testTimeout: 120_000 });

const opts = { autoRespawn: false, check: false, henchmen: false };
type W = ReturnType<typeof setupReal>;
const court = { ...ascentFort(), gate: undefined, courtyard: box3(-4, -2, -5, 4, 12, 4) };
const plain = (solids: Level['solids'] = []): Level => ({ ...flatLevel(solids), bounds: box3(-90, -50, -100, 90, 70, 400), terrain: terrainFromFn(-90, -100, 1, 181, 501, () => 0), forts: [court] });
const spawn = { ...kingSpawn(), pos: at(0, 0, 0), yaw: 0 };
const step = (w: W, n: number) => {
  for (let i = 0; i < n; i++) {
    w.player.health.hp = w.player.health.max;
    w.step();
  }
};
const boot = (w: W) => {
  step(w, 1);
  w.king().notice(w.ctx(), w.player.pos, 'hit');
  step(w, 1);
};
const pin = (w: W, p: Vec3) => {
  Object.assign(w.player.pos, p);
  Object.assign(w.player.vel, at(0, 0, 0));
};
/** A wall across z 10 from x −100 to 100 with one GATE (a dynamic solid) at x −26.4 … −23.6: a dogleg. */
const GATE = solid(box3(-26.4, 0, 10, -23.6, 6, 10.25));
const dogleg = () => plain([solid(box3(-100, 0, 10, -26.4, 6, 10.25)), solid(box3(-23.6, 0, 10, 100, 6, 10.25))]);

describe('ARENA 1 chase confirmation: dynamic solids', () => {
  it('a gate that OPENS: his reach verdict and routes are dropped, the immunity ends, and he routes through to the player', () => {
    const w = setupReal([spawn], at(0, 0, 31), dogleg(), 0, opts);
    const k = w.king();
    w.sim.physics.setDynamicSolids([GATE]);
    boot(w);
    step(w, 360);
    expect(k.cannotReach()).toBe(true);
    w.sim.physics.setDynamicSolids([]);
    const target = { ...w.player.pos };
    let cleared = -1;
    let arrived = -1;
    for (let i = 0; i < 60 * 30 && arrived < 0; i++) {
      pin(w, target);
      step(w, 1);
      if (cleared < 0 && !k.cannotReach()) cleared = i + 1;
      if (distXZ(k.pos, w.player.pos) <= KING_AI.flurryStart + 0.5) arrived = i + 1;
    }
    console.log(`[review32] gate opened: immunity ended after ${(cleared * FIXED_DT).toFixed(2)} s, in fight range after ${(arrived * FIXED_DT).toFixed(2)} s`);
    expect(cleared).toBeGreaterThan(0);
    expect(cleared * FIXED_DT).toBeLessThanOrEqual(0.5);
    expect(arrived).toBeGreaterThan(0);
    expect(k.cannotReach()).toBe(false);
  });

  it('a gate that CLOSES across his route mid-chase: he re-plans (no other way here: he holds and throws) and never walks into the leaves', () => {
    const w = setupReal([spawn], at(0, 0, 31), dogleg(), 0, opts);
    const k = w.king();
    boot(w);
    const target = { ...w.player.pos };
    // he heads for the open gate; close it when he is 8 m short of it
    let closedAt = -1;
    for (let i = 0; i < 60 * 20 && closedAt < 0; i++) {
      pin(w, target);
      step(w, 1);
      if (distXZ(k.pos, at(-25, 0, 10)) < 8) closedAt = i;
    }
    expect(closedAt).toBeGreaterThan(0);
    w.sim.physics.setDynamicSolids([GATE]);
    let overlap = 0;
    let immune = -1;
    for (let i = 0; i < 60 * 12; i++) {
      pin(w, target);
      step(w, 1);
      const body = bodyBox({ pos: k.pos, radius: KING_R, height: KING_H });
      const g = GATE.box;
      if (body.max.x > g.min.x && body.min.x < g.max.x && body.max.z > g.min.z && body.min.z < g.max.z) overlap++;
      if (immune < 0 && k.cannotReach()) immune = i + 1;
    }
    const throws = w.events('throw', (x) => x.ownerId === k.id).length;
    console.log(`[review32] gate closed mid-chase: unreachable after ${(immune * FIXED_DT).toFixed(2)} s, ${overlap} ticks in the gate's leaves, ${throws} cleavers in 12 s`);
    expect(overlap).toBe(0);
    expect(immune).toBeGreaterThan(0);
    expect(immune * FIXED_DT).toBeLessThanOrEqual(4); // the proof (a window grown to 100 m, sliced over steps) + the 1 s hysteresis
  });
});

describe('ARENA 1 chase confirmation: the planner shares its slots', () => {
  it('FOUR same-body searches all finish (a FIFO behind three open slots: none is evicted)', () => {
    const start = at(0, 0, 0);
    const goals = [at(0, 0, 25), at(3, 0, 29), at(6, 0, 32), at(9, 0, 36)];
    const p = new GroundPlanner(new PhysicsWorld(plain([solid(box3(-48, 0, 10, 65, 6, 10.25))])), KING_R, KING_H, 1.6, 0.9);
    const done = goals.map(() => -1);
    for (let i = 0; i < 600 && done.some((x) => x < 0); i++)
      for (let j = 0; j < goals.length; j++) if (done[j] < 0 && p.path(start, goals[j], KING_AI.perchDy, i * FIXED_DT) !== PENDING) done[j] = i;
    console.log(`[review32] four searches finished at ticks ${done.join(', ')}`);
    expect(done.every((x) => x >= 0)).toBe(true);
  });

  it('a pursuit that stops gaining (a partial route under a tiny expansion cap, a low wall he cannot cross): within 6 s he stands and throws — no immunity', () => {
    const grid = GRID as { maxNodes: number };
    const cap = grid.maxNodes;
    grid.maxNodes = 40;
    try {
      // a 1.3 m wall: his body cannot cross it, a cleaver flies over it
      const w = setupReal([spawn], at(0, 0, 25), plain([solid(box3(-48, 0, 10, 65, 1.3, 10.25))]), 0, opts);
      const k = w.king();
      boot(w);
      const target = { ...w.player.pos };
      let firstThrow = -1;
      let immune = 0;
      for (let i = 0; i < 60 * 10; i++) {
        pin(w, target);
        step(w, 1);
        if (k.cannotReach()) immune++;
        if (firstThrow < 0 && w.events('throw', (x) => x.ownerId === k.id).length) firstThrow = i + 1;
      }
      console.log(`[review32] stalled pursuit: first cleaver after ${(firstThrow * FIXED_DT).toFixed(2)} s; immune ${immune} ticks`);
      expect(firstThrow).toBeGreaterThan(0);
      expect(firstThrow * FIXED_DT).toBeLessThanOrEqual(6);
      expect(immune).toBe(0);
    } finally {
      grid.maxNodes = cap;
    }
  });
});
