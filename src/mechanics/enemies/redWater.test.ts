// A RED IN DEEP WATER GETS OUT BEFORE ANYTHING ELSE (redWater.ts; ninja.ts leaveWater). The river of most rows runs along x: its middle at z 10, 1.2 m
// deep within 3 m of it, its banks 5 m from it; too deep from z 6.5 to 13.5.
// GUARDS: each row names the line it protects.
import { afterEach, describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { tooDeep, WADES } from '../shared/water';
import type { WayPlanner } from '../shared/wayOnFoot';
import type { NinjaActor } from './index';
import { RED_WATER, type WayOut } from './redWater';
import { at, flatLevel, setup, setupActivated, solid, spawn, type World } from './testkit';
import { Trail, type WayHome } from './wayHome';

/** What the rows read of a red's inside. */
interface Inside {
  wayOut: WayOut | null;
  wayHome: WayHome | null;
  trail: Trail | null;
  returning: boolean;
  rng: object;
  startWayHome(ctx: unknown): void;
}
const of = (n: NinjaActor) => n as unknown as Inside;
const goalOf = (n: NinjaActor): Vec3 | null => of(n).wayOut?.goal ?? null;

const FAR = at(-50, 0, -50); // where the player stands, out of everything
const bed = (z: number, deep = 1.2, mid = 10) => -Math.min(deep, Math.max(0, (5 - Math.abs(z - mid)) * 0.6));
const canal = (deep = 1.2, mid = 10, solids: Solid[] = []): Level => ({
  ...flatLevel(solids, [], (_x, z) => bed(z, deep, mid)),
  rivers: [{ points: [{ x: -60, y: mid }, { x: 60, y: mid }], widths: [12, 12], surfaceY: [0, 0], flow: 0 }],
});
const deepAt = (w: World, n: NinjaActor) => tooDeep(w.sim.physics, n.pos.x, n.pos.y + 0.05, n.pos.z);
const shove = (n: NinjaActor, z: number) => {
  Object.assign(n.pos, at(0, bed(z) + 0.002, z));
  Object.assign(n.vel, at(0, 0, 0));
};
/** Seconds until `ok` (Infinity: not within `max`); the player does not die meanwhile. */
function until(w: World, max: number, ok: () => boolean, each?: () => void): number {
  const t0 = w.sim.time;
  for (let i = 0; i < max * 60; i++) {
    if (ok()) return w.sim.time - t0;
    w.player.health.hp = w.player.health.max;
    w.step();
    each?.();
  }
  return ok() ? w.sim.time - t0 : Infinity;
}
/** Into the river with him: he is dry within 5 s, and at the end of his way. */
function getsOut(w: World, n: NinjaActor, z = 9, each?: () => void): void {
  shove(n, z);
  expect(deepAt(w, n), 'the premise: too deep').toBe(true);
  expect(until(w, 5, () => !deepAt(w, n) && goalOf(n) === null, each), 'dry').toBeLessThan(5);
}
const isHome = (n: NinjaActor, post: Vec3) => n.awareness() === 'unaware' && !of(n).returning && distXZ(n.pos, post) < 0.4;
/** He is where he is, has heard something there, looks round and turns for home. */
function turnsHome(w: World, n: NinjaActor, p: Vec3): void {
  w.run(0.05);
  Object.assign(n.pos, p);
  n.notice(w.ctx(), { ...p }, 'noise');
  expect(until(w, 15, () => n.awareness() === 'unaware' && of(n).returning), 'on his way home').toBeLessThan(15);
}

afterEach(() => {
  RED_WATER.on = true;
});

describe('pushed into a river 1.2 m deep he gets out, and goes on with what he did', () => {
  // GUARDS: `else if (this.leaveWater(ctx))` in step(), before the switch over his awareness (every row here)
  it('alert', () => {
    const w = setup([spawn(8100, at(0, 0, 2), Math.PI)], at(0, 0, -4), canal()), n = w.ninjas[0];
    expect(until(w, 5, () => n.awareness() === 'alert' && n.debug().action === 'none')).toBeLessThan(5);
    getsOut(w, n);
    expect(n.awareness()).toBe('alert');
    let deep = false;
    expect(until(w, 8, () => distXZ(n.pos, w.player.pos) < 4, () => (deep ||= deepAt(w, n))), 'after him again').toBeLessThan(8);
    expect(deep).toBe(false);
  });

  // GUARDS: the same line, for 'searching'
  it('searching', () => {
    const post = at(0, 0, 2), w = setup([spawn(8110, post, Math.PI)], FAR, canal()), n = w.ninjas[0];
    w.run(0.05);
    n.notice(w.ctx(), at(0, 0, -4), 'group');
    expect(until(w, 10, () => n.awareness() === 'searching' && n.debug().action === 'none')).toBeLessThan(10);
    getsOut(w, n);
    expect([n.awareness(), n.debug().role]).toEqual(['searching', 'search']);
    expect(until(w, 30, () => isHome(n, post)), 'then home').toBeLessThan(30);
  });

  // GUARDS: restsTooDeep in atRest (without it the Sim leaves him asleep in the river) and `returning = true` in outOfWater (without it he stays on the bank)
  it('waiting at his post, asleep', () => {
    const post = at(0, 0, 0), w = setupActivated([spawn(8120, post, 0)], FAR, canal()), n = w.ninjas[0];
    w.run(1);
    expect(n.canSleep(w.ctx()), 'the premise: he sleeps').not.toBe(false);
    getsOut(w, n);
    expect(until(w, 20, () => isHome(n, post)), 'at his post again').toBeLessThan(20);
  });

  // GUARDS: the 'wait' that WayHome.anew leaves alone
  it('waiting on his way home', () => {
    const w = setup([spawn(8130, at(10, 0, -10), 0)], FAR, canal()), n = w.ninjas[0];
    n.wayPlanner = (): WayPlanner => ({ path: () => 'none' });
    turnsHome(w, n, at(0, 0, 0));
    of(n).trail = new Trail();
    of(n).startWayHome(w.ctx());
    expect(until(w, 3, () => of(n).wayHome?.phase === 'wait')).toBeLessThan(3);
    const next = of(n).wayHome!.nextAt;
    getsOut(w, n);
    expect([of(n).wayHome?.phase, of(n).wayHome?.nextAt]).toEqual(['wait', next]);
  });

  // GUARDS: the same line in step(), for a patrol
  it('on patrol', () => {
    const round = [at(-4, 0, 0), at(4, 0, 0)], w = setup([spawn(8140, round[0], 0, { patrol: round })], FAR, canal()), n = w.ninjas[0];
    w.run(3);
    getsOut(w, n);
    const seen = new Set<number>();
    expect(until(w, 40, () => seen.size === 2, () => round.forEach((p, i) => distXZ(n.pos, p) < 0.4 && seen.add(i))), 'his round again').toBeLessThan(40);
  });

  // GUARDS: the same line in step(); for the second, WayHome.anew in outOfWater as well (counted: he asks a second time, from the bank)
  it('on his way home, straight on and along a route', () => {
    for (const route of [false, true]) {
      const post = at(0, 0, -15), w = setup([spawn(8150, post, 0)], FAR, canal()), n = w.ninjas[0], asked: Vec3[] = [];
      n.wayPlanner = (): WayPlanner => ({ path: (from, to) => (asked.push({ ...from }), [{ ...to }]) });
      turnsHome(w, n, at(0, 0, 0));
      if (route) {
        of(n).startWayHome(w.ctx());
        expect(until(w, 3, () => of(n).wayHome?.phase === 'walk')).toBeLessThan(3);
      }
      getsOut(w, n);
      expect(until(w, 30, () => isHome(n, post)), `home, ${route ? 'along a route' : 'straight on'}`).toBeLessThan(30);
      if (route) expect(asked.at(-1)!.z, 'asked anew from the bank').toBeGreaterThan(5);
    }
  });

  // GUARDS: the place of that line AFTER `if (this.action !== 'none')`: an attack that has begun is not broken off
  it('in the middle of an attack: first the attack, then out', () => {
    const w = setup([spawn(8160, at(0, 0, 2), Math.PI)], at(0, 0, -4), canal()), n = w.ninjas[0];
    expect(until(w, 10, () => n.debug().action === 'windup')).toBeLessThan(10);
    shove(n, 9);
    w.step();
    expect([n.debug().action, goalOf(n)]).toEqual(['windup', null]);
    expect(until(w, 3, () => n.debug().action === 'none', () => n.debug().action !== 'none' && expect(goalOf(n)).toBe(null))).toBeLessThan(3);
    expect(until(w, 5, () => !deepAt(w, n) && goalOf(n) === null)).toBeLessThan(5);
  });
});

describe('where he goes', () => {
  // GUARDS: nearestDry in WayOut.step (a place he can WALK to, not the nearest one)
  it('a wall before the nearest bank: to the other one', () => {
    const post = at(0, 0, 20), w = setup([spawn(8200, post, 0)], FAR, canal(1.2, 10, [solid(box3(-60, -3, 7.3, 60, 2, 7.6))])), n = w.ninjas[0];
    w.run(0.05);
    let least = Infinity;
    getsOut(w, n, 9, () => (least = Math.min(least, n.pos.z)));
    expect(n.pos.z).toBeGreaterThan(13);
    expect(least, 'never towards the wall').toBeGreaterThan(8.9);
  });

  // GUARDS: the guard box's line in mayStand (without it he makes for the bank outside, and stands in the river at the edge of his box)
  it('a guard whose nearest bank lies outside his box: out on his own side', () => {
    const post = at(0, 0, 20), w = setup([spawn(8210, post, 0, { guardBox: box3(-20, -5, 8, 20, 10, 30) })], FAR, canal()), n = w.ninjas[0];
    w.run(0.05);
    let least = Infinity;
    getsOut(w, n, 9, () => (least = Math.min(least, n.pos.z)));
    expect(n.pos.z).toBeGreaterThan(13);
    expect(least).toBeGreaterThan(8.9);
    expect(until(w, 20, () => isHome(n, post)), 'at his post again').toBeLessThan(20);
  });

  // GUARDS: `return g` in WayOut.step (asked on every step he would turn round: after the shove the other bank is the nearer one)
  it('two banks equally far: one goal all the way, though he is shoved back past the middle', () => {
    const w = setup([spawn(8220, at(0, 0, 0), 0)], FAR, canal()), n = w.ninjas[0], goals = new Set<string>();
    w.run(0.05);
    let first: Vec3 | null = null, shoved = false;
    getsOut(w, n, 10, () => {
      const g = goalOf(n);
      if (!g) return;
      goals.add(JSON.stringify(g));
      first ??= { ...g };
      if (!shoved && Math.abs(n.pos.z - 10) > 0.5) {
        n.pos.z = 10 - Math.sign(g.z - 10) * 0.5;
        shoved = true;
      }
    });
    expect(shoved).toBe(true);
    expect(goals.size).toBe(1);
    expect(distXZ(n.pos, first!)).toBeLessThan(0.5);
    expect(of(n).wayOut!.asks).toBe(1);
  });

  // GUARDS: RED_WATER.again in WayOut.step (without it he searches on every step) and 'none' in leaveWater (he does what he does without the rule)
  it('no dry place: what he does today, and one search every 5 s', () => {
    const run = (on: boolean) => {
      RED_WATER.on = on;
      const lake: Level = { ...canal(), terrain: flatLevel([], [], () => -1.2).terrain, rivers: [{ points: [{ x: -90, y: 0 }, { x: 90, y: 0 }], widths: [400, 400], surfaceY: [0, 0], flow: 0 }] };
      const w = setup([spawn(8230, at(0, -1.2, 0), 0)], at(0, -1.2, 12), lake), n = w.ninjas[0], out: string[] = [];
      until(w, 12, () => false, () => out.push(JSON.stringify([n.pos, n.vel, n.yaw, n.awareness(), of(n).rng])));
      return { out, asks: of(n).wayOut?.asks ?? 0 };
    };
    const on = run(true), off = run(false);
    expect(on.asks).toBeGreaterThanOrEqual(2);
    expect(on.asks).toBeLessThanOrEqual(3);
    expect(on.out).toEqual(off.out);
  });

  // GUARDS: Steering.dry in probe (without it he runs back in at once, and out again, for as long as he sees the player)
  it('the player on the far bank: he is in it once, not to and fro', () => {
    const w = setup([spawn(8240, at(0, 0, 2), 0)], at(0, 0, 17), canal()), n = w.ninjas[0];
    until(w, 20, () => false);
    expect(of(n).wayOut?.asks ?? 0, 'the premise: he ran in').toBeGreaterThan(0);
    expect(of(n).wayOut!.asks).toBeLessThanOrEqual(2);
    expect(deepAt(w, n)).toBe(false);
  });
});

describe('the way home beside deep water', () => {
  // GUARDS: `w.aside(…) && wetAhead(…)` in findHome (without it he wades 1.2 m deep, as he does with the switch off)
  it('pushed 0.45 m aside, the rest of his leg leads into it: he asks anew and stays dry', () => {
    const play = (on: boolean) => {
      RED_WATER.on = on;
      // (a pool 0.5 m wide beside his way, x 0.3 to 0.8, z 1 to 7, 1.2 m deep)
      const level = flatLevel(), post = at(0, 0, 20);
      level.rivers.push({ points: [{ x: 0.55, y: 1 }, { x: 0.55, y: 7 }], widths: [0.5, 0.5], surfaceY: [1.2, 1.2], flow: 0 });
      const w = setup([spawn(8300, post, 0)], FAR, level), n = w.ninjas[0];
      n.wayPlanner = (): WayPlanner => ({ path: (from, to) => (from.x > 0.2 ? [at(-1.5, 0, from.z), at(-1.5, 0, 9), { ...to }] : [at(0, 0, 9), { ...to }]) });
      turnsHome(w, n, at(0, 0, -4));
      Object.assign(n.pos, at(0, 0, -4));
      of(n).startWayHome(w.ctx());
      expect(until(w, 5, () => of(n).wayHome?.phase === 'walk' && n.pos.z > -1), 'the premise: on his leg').toBeLessThan(5);
      expect(Math.abs(n.pos.x)).toBeLessThan(0.05);
      n.pos.x += 0.45;
      let deepest = 0;
      const home = until(w, 40, () => isHome(n, post), () => {
        const q = w.sim.physics.waterAt(n.pos.x, n.pos.z);
        if (q) deepest = Math.max(deepest, q.surfaceY - n.pos.y);
      });
      return { home, deepest };
    };
    expect(play(false).deepest, 'the case itself').toBeGreaterThan(WADES);
    const r = play(true);
    expect(r.deepest).toBeLessThanOrEqual(WADES);
    expect(r.home, 'home').toBeLessThan(40);
  });
});

describe('who never stands too deep', () => {
  // GUARDS: `if (!deep && !had)` in leaveWater, its measure WADES (standsTooDeep) and `dry = false` until he has been in it
  it('in 0.5 m of water, and far from any river: step for step the same with the switch on and off, 20 s with the player in sight', () => {
    for (const [name, level] of [['0.5 m', () => canal(0.5)], ['far', () => canal(1.2, 50)]] as const) {
      const trace = (on: boolean) => {
        RED_WATER.on = on;
        const w = setup([spawn(8400, at(0, 0, 2), 0)], at(0, 0, 17), level()), n = w.ninjas[0], out: string[] = [];
        let waded = 0, seen = 0;
        until(w, 20, () => false, () => {
          out.push(JSON.stringify([n.pos, n.vel, n.yaw, n.awareness(), n.debug().action, n.debug().role, of(n).rng]));
          if ((w.sim.physics.waterAt(n.pos.x, n.pos.z)?.surfaceY ?? -9) - n.pos.y > 0.4) waded++;
          if (n.debug().seen) seen++;
        });
        expect(of(n).wayOut, 'nothing is made for him').toBe(null);
        return { out, waded, seen };
      };
      const on = trace(true), off = trace(false);
      expect(on.seen, `${name}: the player in sight`).toBeGreaterThan(300);
      if (name === '0.5 m') expect(on.waded, 'he did wade').toBeGreaterThan(20);
      expect(on.out, name).toEqual(off.out);
    }
  });
});
