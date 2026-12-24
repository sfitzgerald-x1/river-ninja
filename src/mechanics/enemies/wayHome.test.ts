// THE WAY HOME of a red who has lost the player (wayHome.ts, the Lead's 26e4bf82): the palace's case in a small room. Its north wall
// has one open door at x 0; the posts lie 25 m beyond it, far to one side, so the straight way home meets the wall beside the door.
// GUARDS: each row names the code that makes it green.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level, type Solid } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, distXZ, forwardFromYaw, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import type { NinjaActor } from './index';
import { at, flatLevel, setup, solid, spawn, zone, type World } from './testkit';
import { GRID } from '../bandit/groundPath';
import { newWayAsker, wayOnFoot, type WayPlanner } from '../shared/wayOnFoot';
import { footPlanner, mayWalk, RouteLook, Trail, WAY, WayHome, type WayPhase } from './wayHome';

/** What the rows read of a red's inside. */
interface Inside {
  wayHome: WayHome | null;
  trail: Trail | null;
  returning: boolean;
  rearm: boolean;
  rng: object;
  keepTrail(): void;
  grounded: boolean;
  startWayHome(ctx: unknown): void;
}
const of = (n: NinjaActor) => n as unknown as Inside;
const phase = (n: NinjaActor): WayPhase | null => of(n).wayHome?.phase ?? null;

const FAR = at(-50, 0, -50); // where the player stands, out of everything
/** The room: x -10..20, z -12..0, its door `width` m wide round x 0 in the north wall (z 0..1). */
const room = (width = 1): Solid[] => [
  solid(box3(-11, 0, 0, -width / 2, 5, 1)),
  solid(box3(width / 2, 0, 0, 21, 5, 1)),
  solid(box3(-11, 0, -13, 21, 5, -12)),
  solid(box3(-11, 0, -12, -10, 5, 0)),
  solid(box3(20, 0, -12, 21, 5, 0)),
];
const POST = at(17, 0, 26);

/** Put him there, having heard something on the very spot: he looks round, and turns for home about 4 s later. */
function leaveAt(w: World, n: NinjaActor, p: Vec3): void {
  n.pos.x = p.x;
  n.pos.z = p.z;
  n.notice(w.ctx(), { ...p }, 'noise');
}
/** Lure him on his own feet from noise to noise. */
function lead(w: World, n: NinjaActor, points: readonly Vec3[]): void {
  for (const p of points) {
    n.notice(w.ctx(), { ...p }, 'noise');
    expect(until(w, 20, () => distXZ(n.pos, p) < 1), `lured to ${p.x}, ${p.z}; he is at ${n.pos.x.toFixed(1)}, ${n.pos.z.toFixed(1)}`).toBeLessThan(Infinity);
  }
}
/** Seconds until `ok` (Infinity: not within `max`). */
function until(w: World, max: number, ok: () => boolean): number {
  const t0 = w.sim.time;
  for (let i = 0; i < max * 60; i++) {
    if (ok()) return w.sim.time - t0;
    w.step();
  }
  return ok() ? w.sim.time - t0 : Infinity;
}
const isHome = (n: NinjaActor, post: Vec3) => n.awareness() === 'unaware' && !of(n).returning && distXZ(n.pos, post) < 0.4;

describe('a red who has lost the player gets home', () => {
  // GUARDS: startWayHome / findHome, WayHome.ask and 'walk'. Without them he is stuck at the wall and does not come home.
  it('a wall with one open door 3 to 14 m beside his straight way: home within 90 s from 20 of 20 places', () => {
    let home = 0, asked = 0;
    const failed: string[] = [];
    for (let i = 0; i < 20; i++) {
      const x = 3 + (11 * i) / 19;
      const w = setup([spawn(900 + i, POST, 0)], FAR, flatLevel(room()));
      w.run(0.05);
      const n = w.ninjas[0];
      leaveAt(w, n, at(x, 0, -1));
      let did = false;
      const t = until(w, 90, () => {
        did ||= of(n).wayHome !== null;
        return isHome(n, POST);
      });
      if (did) asked++;
      if (t < Infinity) home++;
      else failed.push(`x ${x.toFixed(1)}: at ${n.pos.x.toFixed(1)}, ${n.pos.z.toFixed(1)} (${phase(n)})`);
      expect(n.debug().post).toEqual(POST);
    }
    console.log(`WAY HOME: ${home} of 20 home, ${asked} of them had been stuck`);
    expect(failed).toEqual([]);
    expect(asked, 'the straight way does fail here: else this row guards nothing').toBeGreaterThan(9);
  });

  // GUARDS: getsNoNearer. Without it he asks only when travel()'s 6 s are over (the palace's first court: he stood at its wall for up to 5.4 s of them).
  // (Held on the spot by the row: in this room he walks up and down along the wall and never stands.)
  it('held on one spot of his straight way home he asks after 2 s; one going back to his hide does not', () => {
    const asksAfter = (x: number, rearm: boolean): number => {
      const w = setup([spawn(960, POST, 0)], FAR, flatLevel(room()));
      w.run(0.05);
      const n = w.ninjas[0];
      leaveAt(w, n, at(x, 0, -1));
      expect(until(w, 10, () => of(n).returning && n.awareness() === 'unaware')).toBeLessThan(Infinity);
      of(n).rearm = rearm;
      const p = { ...n.pos };
      return until(w, 4, () => {
        n.pos.x = p.x;
        n.pos.z = p.z;
        return of(n).wayHome !== null;
      });
    };
    for (const x of [3, 6, 9, 12]) {
      const t = asksAfter(x, false);
      expect(t, `x ${x}`).toBeGreaterThan(1.9);
      expect(t, `x ${x}`).toBeLessThan(2.1);
      expect(asksAfter(x, true), `x ${x}, going back to his hide`).toBe(Infinity);
    }
  });

  // GUARDS: getsNoNearer, by the distance to his goal and not by one spot. At the palace's east wall he went up and down for 11 s before he asked (the palace bench 4ce1c343).
  it('pacing up and down a wall at a full walk, 5 m each way, never nearer to his post: he asks after 2 s', () => {
    const w = setup([spawn(966, POST, 0)], FAR, flatLevel(room()));
    w.run(0.05);
    const n = w.ninjas[0];
    leaveAt(w, n, at(9, 0, -1));
    expect(until(w, 10, () => of(n).returning && n.awareness() === 'unaware')).toBeLessThan(Infinity);
    const p = { ...n.pos }, t0 = w.sim.time;
    const t = until(w, 12, () => {
      const far = ((w.sim.time - t0) * 3) % 10;
      n.pos.x = p.x - (far < 5 ? far : 10 - far);
      n.pos.z = p.z;
      return of(n).wayHome !== null;
    });
    expect(t).toBeGreaterThan(1.9);
    expect(t).toBeLessThan(2.1);
  });

  // GUARDS: getsNoNearer, the pause measured from the end of the step before. From its beginning, against the present step's dt, the first short step looks like a pause.
  it('a hit-stop while he stands held: he asks after 2 s all the same', () => {
    const w = setup([spawn(963, POST, 0)], FAR, flatLevel(room()));
    w.run(0.05);
    const n = w.ninjas[0];
    leaveAt(w, n, at(6, 0, -1));
    expect(until(w, 10, () => of(n).returning && n.awareness() === 'unaware')).toBeLessThan(Infinity);
    const p = { ...n.pos }, t0 = w.sim.time;
    for (let i = 0; i < 400 && !of(n).wayHome; i++) {
      n.pos.x = p.x;
      n.pos.z = p.z;
      w.sim.step(emptyInput(), i >= 90 && i < 100 ? FIXED_DT * 0.05 : FIXED_DT);
    }
    expect(w.sim.time - t0).toBeGreaterThan(1.9);
    expect(w.sim.time - t0).toBeLessThan(2.1);
  });

  // GUARDS: `yielded`. Making way for a mate who cannot be pushed is no wall: what he had stood before does not count on, nor does the waiting itself.
  it('held up for 1.8 s, then a mate in a manoeuvre before him for 3 s: he waits, asks nothing, and goes home', () => {
    const w = setup([spawn(964, at(0, 0, 0), 0), spawn(965, at(30, 0, 30), 0)], FAR, flatLevel([]));
    const [n, mate] = w.ninjas;
    n.wayPlanner = () => {
      throw new Error('he asked, though he was only making way');
    };
    w.run(0.05);
    leaveAt(w, n, at(0, 0, 18));
    expect(until(w, 10, () => of(n).returning && n.pos.z < 14)).toBeLessThan(Infinity);
    const p = { ...n.pos };
    w.run(1.8, undefined, () => {
      n.pos.x = p.x;
      n.pos.z = p.z;
    });
    mate.inManoeuvre = () => true;
    let waited = 0;
    w.run(3, undefined, () => {
      Object.assign(mate.pos, { x: p.x, y: n.pos.y, z: p.z - 0.9 });
      if (Math.hypot(n.pos.x - p.x, n.pos.z - p.z) < 0.1) waited++;
    });
    expect(waited, 'he does make way: else this row guards nothing').toBeGreaterThan(150);
    mate.inManoeuvre = () => false;
    Object.assign(mate.pos, { x: 30, z: 30 });
    expect(until(w, 20, () => isHome(n, at(0, 0, 0)))).toBeLessThan(Infinity);
  });

  // GUARDS: WAY.asksAfter and the clock's fresh start. Red with a shorter time, or if the standing were added up over two stops.
  it('held up twice for 1.5 s on a clear way home: he asks nothing', () => {
    const w = setup([spawn(961, at(0, 0, 0), 0)], FAR, flatLevel([]));
    const n = w.ninjas[0];
    n.wayPlanner = () => {
      throw new Error('he asked, though he was only held up for a moment');
    };
    w.run(0.05);
    leaveAt(w, n, at(0, 0, 18));
    expect(until(w, 10, () => of(n).returning && n.pos.z < 16)).toBeLessThan(Infinity);
    for (const next of [12, 8]) {
      const p = { ...n.pos };
      w.run(1.5, undefined, () => {
        n.pos.x = p.x;
        n.pos.z = p.z;
      });
      expect(until(w, 10, () => n.pos.z < next)).toBeLessThan(Infinity);
    }
    expect(until(w, 20, () => isHome(n, at(0, 0, 0)))).toBeLessThan(Infinity);
  });

  // (the palace's case played through; it names no single line of its own)
  it('two at once, as at the palace: neither keeps the other in the door', () => {
    // (both posts in ONE cell of the planner, and the two start 5 m apart: with one planner for both, each question would throw the other's search away)
    const posts = [at(16, 0, 26), at(17.2, 0, 26)];
    const w = setup(posts.map((p, i) => spawn(930 + i, p, 0)), FAR, flatLevel(room()));
    w.run(0.05);
    w.ninjas.forEach((n, i) => leaveAt(w, n, at(4 + 5 * i, 0, -1)));
    expect(until(w, 120, () => w.ninjas.every((n, i) => isHome(n, posts[i])))).toBeLessThan(Infinity);
  });

  // GUARDS: the order in behaveUnaware (straight on until stuck) and keepTrail, which may change nothing he does. Red once a planner is made,
  // a random number drawn or a step altered before he is stuck.
  it('a clear way home: no question, and step for step the same with a wall far away, and without the trail', () => {
    const trace = (solids: Solid[], bare: boolean): string[] => {
      const w = setup([spawn(940, at(0, 0, 0), 1)], FAR, flatLevel(solids));
      const n = w.ninjas[0];
      n.wayPlanner = () => {
        throw new Error('he asked, though his way is clear');
      };
      if (bare) of(n).keepTrail = () => {};
      w.run(0.05);
      n.notice(w.ctx(), at(3, 0, 14), 'noise');
      const out: string[] = [];
      w.run(25, undefined, () => out.push(JSON.stringify([n.pos, n.vel, n.yaw, of(n).returning, of(n).rng])));
      expect(isHome(n, at(0, 0, 0))).toBe(true);
      expect(of(n).trail?.n ?? 0, 'the way he came is forgotten at home').toBe(0);
      return out;
    };
    const plain = trace([], false);
    expect(trace([solid(box3(-50, 0, 50, 50, 5, 51))], false)).toEqual(plain);
    expect(trace([], true)).toEqual(plain);
  });

  // GUARDS: keepTrail and phase 'back'. Without them he stands in the room for good: this planner never finds a way.
  it('a planner that proves nothing: he goes back the way he came', () => {
    const w = setup([spawn(950, POST, 0)], FAR, flatLevel(room(2)));
    const n = w.ninjas[0];
    n.wayPlanner = (): WayPlanner => ({ path: () => 'unproven' });
    w.run(0.05);
    lead(w, n, [at(0, 0, 4), at(0, 0, -4), at(8, 0, -4)]);
    let back = false;
    expect(until(w, 200, () => {
      back ||= phase(n) === 'back';
      return isHome(n, POST);
    })).toBeLessThan(Infinity);
    expect(back).toBe(true);
  });

  // GUARDS: newOnTrail (with a look alone he stands for good beside the open door: the straight line to the next point of his path cuts the corner)
  it('back round a corner he hugged on his way in: he trusts the way he came, unless something new stands in it', () => {
    for (const shut of [false, true]) {
      const w = setup([spawn(951, POST, 0)], FAR, flatLevel(room(2))), n = w.ninjas[0];
      n.wayPlanner = (): WayPlanner => ({ path: () => 'unproven' });
      w.run(0.05);
      lead(w, n, [at(0.6, 0, 3), at(0.6, 0, -0.45), at(8, 0, -0.45)]);
      // (the door shuts behind him: a gate's leaf, which the game sets up as a dynamic solid)
      if (shut) w.sim.physics.setDynamicSolids([solid(box3(-1, 0, 0, 1, 5, 1))]);
      const t = until(w, 100, () => isHome(n, POST));
      if (!shut) expect(t, 'the door is open').toBeLessThan(Infinity);
      else {
        expect(t, 'the door is shut').toBe(Infinity);
        expect(n.pos.z, 'he is inside').toBeLessThan(0);
        expect(phase(n), 'and stands').toBe('wait');
      }
    }
  });

  // GUARDS: WAY.lookAgain in `open` (the captain, 5c66a9fb): looked at once for each point, he runs against the leaf for 6 s
  it('a gate that shuts while he is on his way to the point behind it: within a second he stands', () => {
    const w = setup([spawn(956, POST, 0)], FAR, flatLevel(room(2))), n = w.ninjas[0];
    n.wayPlanner = (): WayPlanner => ({ path: () => 'unproven' });
    w.run(0.05);
    lead(w, n, [at(0.6, 0, 3), at(0.6, 0, -0.45), at(8, 0, -0.45)]);
    expect(until(w, 100, () => phase(n) === 'back' && (of(n).trail!.last()?.z ?? -9) > 0 && n.pos.z < -0.36), 'before the door, on his way to a point in it or behind it').toBeLessThan(Infinity);
    w.step();
    w.sim.physics.setDynamicSolids([solid(box3(-1, 0, 0, 1, 5, 1))]);
    expect(until(w, 1, () => phase(n) === 'wait'), 'he stands').toBeLessThan(Infinity);
  });

  // GUARDS: the limits in findHome's `open` (Sol on 26307621: he waded 1.2 m deep, his limit is 0.9)
  it('his own path through water deeper than he wades is no way back; through shallower it is', () => {
    for (const deep of [1.2, 0.6]) {
      const level = flatLevel();
      level.rivers.push({ points: [{ x: -40, y: 18 }, { x: 40, y: 18 }], widths: [1.6, 1.6], surfaceY: [deep, deep], flow: 0 });
      const w = setup([spawn(955, POST, 0)], FAR, level), n = w.ninjas[0];
      n.wayPlanner = (): WayPlanner => ({ path: () => 'unproven' });
      w.run(0.05);
      n.pos.z = 14;
      n.notice(w.ctx(), at(17, 0, 13), 'noise');
      expect(until(w, 30, () => n.awareness() === 'unaware' && of(n).returning)).toBeLessThan(Infinity);
      // (he came through the brook in a fight: his path, set by hand)
      const t = (of(n).trail = new Trail());
      t.solids = w.sim.physics.level.solids.length;
      for (const z of [26, 24, 22, 20, 18.2, 16.1, 14.5]) t.add(17, 0, z);
      n.pos.z = 14.5;
      of(n).startWayHome(w.ctx());
      let most = 0;
      const t1 = until(w, 25, () => {
        const q = w.sim.physics.waterAt(n.pos.x, n.pos.z);
        if (q) most = Math.max(most, q.surfaceY - n.pos.y);
        return isHome(n, POST);
      });
      expect(most, `${deep} m deep: how deep he stood`).toBeLessThanOrEqual(deep > WAY.wade ? 0 : deep + 0.05);
      if (deep > WAY.wade) expect([t1, phase(n)]).toEqual([Infinity, 'wait']);
      else expect(t1, 'home').toBeLessThan(25);
    }
  });

  // GUARDS: findHome's `grounded` (without it he asks from 1.5 m up in the air)
  it('in the air he does not ask: only once he stands', () => {
    const w = setup([spawn(952, POST, 0)], FAR, flatLevel()), n = w.ninjas[0], heights: number[] = [];
    n.wayPlanner = (): WayPlanner => ({ path: (from) => (heights.push(from.y), 'unproven') });
    w.run(0.05);
    lead(w, n, [at(17, 0, 12)]);
    expect(until(w, 20, () => n.awareness() === 'unaware' && of(n).returning)).toBeLessThan(Infinity);
    n.pos.y = 1.5;
    of(n).grounded = false;
    of(n).startWayHome(w.ctx());
    w.run(1.5);
    expect(heights.length).toBeGreaterThan(0);
    expect(Math.max(...heights)).toBeLessThan(0.1);
  });

  // GUARDS: `nextAt = now` in reached (without it he stands 20 s, his post in plain sight)
  it('his path begins a few metres from his post (he left it by a leap): there he looks again at once', () => {
    const w = setup([spawn(953, POST, 0)], FAR, flatLevel()), n = w.ninjas[0];
    n.wayPlanner = (): WayPlanner => ({ path: () => 'unproven' });
    w.run(0.05);
    n.pos.z = POST.z - 6;
    lead(w, n, [at(17, 0, 12)]);
    expect(of(n).trail!.at(0).z, 'the premise').toBeLessThan(POST.z - 5);
    expect(until(w, 20, () => n.awareness() === 'unaware' && of(n).returning)).toBeLessThan(Infinity);
    of(n).startWayHome(w.ctx());
    expect(until(w, 12, () => isHome(n, POST)), 'home, 14 m on').toBeLessThan(12);
  });

  // GUARDS: WayHome.open and keepTrail's 'walk' (without them 46 m in two minutes); phase 'wait' and its clock, the post that stays (behaveUnaware), noWay's "no running to and fro", the planner's sync with the
  // dynamic solids. On main his post was the place where he gave up, and he never came home.
  it('his post walled in for good: he stands, awake, his post unchanged; the wall opens: home after the next try', () => {
    const w = setup([spawn(960, POST, 0)], FAR, flatLevel());
    const n = w.ninjas[0];
    w.run(0.05);
    lead(w, n, [at(17, 0, 12)]);
    const ring = [box3(15, 0, 24, 19, 5, 24.5), box3(15, 0, 27.5, 19, 5, 28), box3(15, 0, 24.5, 15.5, 5, 27.5), box3(18.5, 0, 24.5, 19, 5, 27.5)].map((b) => solid(b));
    w.sim.physics.setDynamicSolids(ring);
    // (once round the walls on his straight way, once back along his path to where it is shut: 25 s, not 40)
    expect(until(w, 120, () => phase(n) === 'wait'), 'he stands').toBeLessThan(30);
    w.run(0.5); // (he comes to a stand)
    let path = 0, last = { ...n.pos };
    w.run(120, undefined, () => {
      path += distXZ(n.pos, last);
      last = { ...n.pos };
      // the Lead's limit a: standing for the time being he is neither asleep nor at home
      if (n.canSleep(w.ctx()) !== false || n.atRest() || n.holdReady()) throw new Error('he sleeps');
    });
    expect(path, 'm in two minutes').toBeLessThan(1);
    expect(of(n).wayHome!.tries, 'he did try again').toBeGreaterThan(1);
    expect(n.debug().post).toEqual(POST);
    w.sim.physics.setDynamicSolids([]);
    expect(until(w, 60 + 30, () => isHome(n, POST))).toBeLessThan(Infinity);
  });

  // GUARDS: `wayHome = null` in setAwareness (and that `post` was never overwritten).
  it('noticed on the way: he fights at once, and afterwards goes to his OLD post', () => {
    const w = setup([spawn(970, POST, 0)], FAR, flatLevel(room()));
    const n = w.ninjas[0];
    w.run(0.05);
    leaveAt(w, n, at(8, 0, -1));
    expect(until(w, 90, () => phase(n) === 'walk' && distXZ(n.vel, at(0, 0, 0)) > 1)).toBeLessThan(Infinity);
    const f = forwardFromYaw(n.yaw);
    w.player.pos = at(n.pos.x + f.x * 3, 0, Math.min(-0.6, n.pos.z + f.z * 3));
    const t = until(w, 2, () => {
      if (n.awareness() !== 'unaware') expect(of(n).wayHome).toBe(null);
      return n.awareness() === 'alert';
    });
    expect(t).toBeLessThan(Infinity);
    w.player.pos = { ...FAR };
    expect(until(w, 150, () => isHome(n, POST))).toBeLessThan(Infinity);
    expect(n.debug().post).toEqual(POST);
  });
  it('a noise and a call end it too, while he stands and waits', () => {
    for (const why of ['noise', 'group'] as const) {
      const w = setup([spawn(975, POST, 0)], FAR, flatLevel(room()));
      const n = w.ninjas[0];
      n.wayPlanner = (): WayPlanner => ({ path: () => 'none' });
      w.run(0.05);
      leaveAt(w, n, at(8, 0, -4));
      expect(until(w, 150, () => phase(n) === 'wait')).toBeLessThan(Infinity);
      n.notice(w.ctx(), at(5, 0, -8), why);
      expect(of(n).wayHome).toBe(null);
      expect(n.awareness()).toBe(why === 'noise' ? 'suspicious' : 'alert');
    }
  });

  // GUARDS: the patrol's part of behaveUnaware. On main its route was null for good.
  it('a patrol behind a shut door stands, and goes on with its round when the door opens', () => {
    const round = [at(4, 0, 10), at(-4, 0, 10)];
    const w = setup([spawn(980, round[0], 0, { patrol: round })], FAR, flatLevel(room(2)));
    const n = w.ninjas[0];
    w.run(0.05);
    w.sim.physics.setDynamicSolids([solid(box3(-1, 0, 0, 1, 5, 1))]);
    leaveAt(w, n, at(3, 0, -5));
    expect(until(w, 400, () => phase(n) === 'wait')).toBeLessThan(Infinity);
    expect(n.debug().route).toEqual(round);
    w.sim.physics.setDynamicSolids([]);
    const seen = new Set<number>();
    expect(until(w, 60 + 60, () => {
      round.forEach((p, i) => distXZ(n.pos, p) < 0.4 && seen.add(i));
      return seen.size === 2;
    })).toBeLessThan(Infinity);
  });

  // Prints only. Three ask on one step: one with the wall and its door in his way, all of them on cold cells.
  it('the cost of three who ask on the same step', () => {
    const posts = [POST, at(14, 0, 26), at(20, 0, 28)];
    const w = setup(posts.map((p, i) => spawn(990 + i, p, 0)), FAR, flatLevel(room()));
    w.run(0.05);
    w.ninjas.forEach((n, i) => leaveAt(w, n, at(4 + 3 * i, 0, -2)));
    expect(until(w, 10, () => w.ninjas.every((n) => of(n).returning))).toBeLessThan(Infinity);
    for (const n of w.ninjas) of(n).startWayHome(w.ctx());
    let worst = 0, steps = 0;
    for (let i = 0; i < 600; i++) {
      if (w.ninjas.some((n) => phase(n) === 'ask')) steps++;
      const t = performance.now();
      w.step();
      worst = Math.max(worst, performance.now() - t);
    }
    console.log(`WAY HOME cost: ${worst.toFixed(2)} ms the longest step, ${steps} steps with a question open`);
  });
});

describe('what he may not cross (the Lead\'s limit b)', () => {
  const a = at(0, 0, 0), route = [at(0, 0, 5), at(0, 0, 10)];
  const free = { inBox: null };
  // GUARDS: mayWalk, one check each.
  it('the edge of a battle\'s ground, his guard box, deep water, a kill volume, a deep river, a wall before the goal', () => {
    const open = new PhysicsWorld(flatLevel());
    expect(mayWalk(open, a, route, free)).toBe(true);
    expect(mayWalk(open, a, route, { ...free, closed: (from, _x, z) => from.z < 7 && z >= 7 })).toBe(false);
    expect(mayWalk(open, a, route, { inBox: (_x, z) => z < 7 })).toBe(false);
    // (thinner than the planner's cells are apart)
    for (const kind of ['deepWater', 'killVolume'] as const) expect(mayWalk(new PhysicsWorld(flatLevel([], [zone(kind, box3(-5, -2, 7, 5, 1, 7.2))])), a, route, free), kind).toBe(false);
    for (const [surface, ok] of [[1.5, false], [0.5, true]] as const) {
      const l = flatLevel();
      l.rivers.push({ points: [{ x: -20, y: 7 }, { x: 20, y: 7 }], widths: [2, 2], surfaceY: [surface, surface], flow: 0 });
      expect(mayWalk(new PhysicsWorld(l), a, route, free), `water ${surface} m deep`).toBe(ok);
    }
    expect(mayWalk(new PhysicsWorld(flatLevel([solid(box3(-5, 0, 8, 5, 5, 8.6))])), a, route, free)).toBe(false);
  });
  // GUARDS: WayHome.ask's `may`, and the question once the other way round.
  it('a route across one of them is no way: he asks once from the other end, then goes no way', () => {
    const asked: Vec3[] = [];
    const h = new WayHome({ path: (from, to) => (asked.push({ ...from }), [{ ...to }]) }, null);
    for (let i = 0; i < 3; i++) expect(h.step(i / 60, a, route[1], () => ({ run: () => false }), () => false, () => false)).toBe(null);
    expect(asked).toEqual([a, route[1]]);
    expect(h.phase).toBe('wait');
    expect(h.nextAt).toBeCloseTo(1 / 60 + WAY.waits[0]);
  });
});

describe('the way he came', () => {
  it('five who ask at once, their posts side by side behind a long wall, are all answered while the question may stay open', () => {
    const phys = new PhysicsWorld(flatLevel([solid(box3(-45, 0, 10, 30, 5, 11))])), n = 5;
    const planners = Array.from({ length: n }, () => footPlanner(phys)), done = Array.from({ length: n }, () => Infinity);
    for (let s = 0; s < 60 * WAY.askMax && done.some((d) => d === Infinity); s++)
      planners.forEach((g, i) => {
        if (done[i] !== Infinity) return;
        const r = g.path(at(-20 + 4 * i, 0, 0), at(-14 + 0.7 * i, 0, 20), s / 60);
        if (r === 'unknown') return;
        expect(typeof r, `asker ${i}: a way`).toBe('object');
        done[i] = s / 60;
      });
    console.log(`WAY HOME five at once: answered after ${done.map((t) => t.toFixed(2)).join(', ')} s`);
    expect(Math.max(...done)).toBeLessThan(WAY.askMax);
  });

  // GUARDS: keepTrail's 'walk': no point is dropped where he stands and asks, or he would go "back" to his own feet
  it('shoved away while his question is open: that place is no point of the way he came', () => {
    const w = setup([spawn(954, POST, 0)], FAR, flatLevel()), n = w.ninjas[0];
    n.wayPlanner = (): WayPlanner => ({ path: () => 'unknown' });
    w.run(0.05);
    lead(w, n, [at(17, 0, 12)]);
    expect(until(w, 20, () => n.awareness() === 'unaware' && of(n).returning)).toBeLessThan(Infinity);
    of(n).startWayHome(w.ctx());
    w.run(0.2);
    const points = of(n).trail!.n;
    n.pos.x += 5;
    w.run(0.5);
    expect(phase(n), 'he still asks').toBe('ask');
    expect(of(n).trail!.n).toBe(points);
  });

  // GUARDS: RouteLook's slices, and the floor under the route
  it('a long route is looked at in slices, with the same answer; a cut between two of its points is no way', () => {
    const a = at(0, 0, 0), route = Array.from({ length: 40 }, (_, i) => at((i % 2) * 1.5, 0, 1.5 * (i + 1))), free = { inBox: null };
    const zones = [flatLevel(), flatLevel([], [zone('killVolume', box3(-5, -2, 50, 5, 1, 50.2))])];
    for (const l of zones) {
      const phys = new PhysicsWorld(l), whole = mayWalk(phys, a, route, free), look = new RouteLook(phys, a, route, free);
      let slices = 1, ok = look.run(WAY.looks);
      while (ok === 'more') {
        ok = look.run(WAY.looks);
        slices++;
      }
      expect(ok).toBe(whole);
      expect(slices, 'on more than one step').toBeGreaterThan(3);
    }
    // (two decks 2 m up with 1 m of nothing between them; the route steps from one to the other)
    const decks = (gap: number) => new PhysicsWorld(flatLevel([solid(box3(-3, 0, -3, 3, 2, 1 - gap / 2)), solid(box3(-3, 0, 1 + gap / 2, 3, 2, 6))]));
    const over = [at(0, 2, 0.2), at(0, 2, 2), at(0, 2, 4)];
    expect(mayWalk(decks(0), at(0, 2, -1.3), over, free)).toBe(true);
    expect(mayWalk(decks(1.4), at(0, 2, -1.3), over, free)).toBe(false);
  });

  // GUARDS: the first leg looked at again in WayHome.ask (Sol on 74e763df: pushed 0.45 m he waded 1.2 m deep; his limit is 0.9)
  it('pushed a little aside while he asks, or while the route is looked at: he sets out only on a first leg that is clear from there', () => {
    for (const when of ['asking', 'looking'] as const) for (const push of [0, 0.45, 0.55]) {
      const name = `${when}, pushed ${push} m`, post = at(0, 0, 20), level = flatLevel();
      level.rivers.push({ points: [{ x: 0.25, y: 1 }, { x: 0.25, y: 7 }], widths: [0.16, 0.16], surfaceY: [1.2, 1.2], flow: 0 });
      const w = setup([spawn(957, post, 0)], FAR, level), n = w.ninjas[0];
      let calls = 0;
      n.wayPlanner = (): WayPlanner => ({ path: () => (++calls <= 5 ? 'unknown' : [at(0, 0, 9), { ...post }]) });
      w.run(0.05);
      leaveAt(w, n, at(0, 0, 0));
      expect(until(w, 30, () => n.awareness() === 'unaware' && of(n).returning), name).toBeLessThan(Infinity);
      of(n).trail = new Trail();
      Object.assign(n.pos, at(0, 0, 0));
      Object.assign(n.vel, at(0, 0, 0));
      of(n).startWayHome(w.ctx());
      const looking = () => (of(n).wayHome as unknown as { look: object | null } | null)?.look !== null;
      expect(until(w, 1, () => (when === 'asking' ? calls === 3 : looking())), `${name}: the moment`).toBeLessThan(Infinity);
      expect([phase(n), looking()], `${name}: the premise`).toEqual(['ask', when === 'looking']);
      n.pos.x += push;
      let deepest = 0;
      const home = until(w, 15, () => {
        const q = w.sim.physics.waterAt(n.pos.x, n.pos.z);
        if (q) deepest = Math.max(deepest, q.surfaceY - n.pos.y);
        return isHome(n, post);
      });
      expect(deepest, `${name}: how deep he stood`).toBeLessThanOrEqual(WAY.wade);
      if (push === 0) expect(home, `${name}: home`).toBeLessThan(Infinity);
    }
  });

  // GUARDS: WAY.shoved in step (Sol on 26307621: shoved 2 m, he walked the old spot's answer into the brook)
  it('moved while he asks, or while the route is looked at: he asks anew from where he is, and walks that answer', () => {
    for (const when of ['asking', 'looking'] as const) {
      const asked: Vec3[] = [], from = at(0, 0, 0), to = at(0, 0, 20);
      let calls = 0;
      const h = new WayHome({ path: (f) => (asked.push({ ...f }), when === 'asking' && ++calls < 5 ? 'unknown' : [at(f.x, 0, 10), { ...to }]) }, null);
      let looks = 0;
      const step = (i: number, pos: Vec3) => h.step(i / 60, pos, to, () => ({ run: () => (when === 'looking' && ++looks < 5 ? 'more' : true) }), () => false, () => false);
      for (let i = 0; i < 3; i++) expect(step(i, from), when).toBe(null);
      const now = at(2, 0, 0);
      let goal: Vec3 | null = null;
      for (let i = 3; i < 20 && !goal; i++) goal = step(i, now);
      expect(asked.at(-1), `${when}: asked from`).toEqual(now);
      expect(goal, `${when}: walks`).toEqual(at(2, 0, 10));
    }
  });

  // GUARDS: Trail.add / thin: never more than WAY.crumbs, the ends and the corner kept, a loop forgotten.
  it('at most 24 points, the ends and the corner among them', () => {
    const t = new Trail();
    for (let z = 0; z <= 100; z++) t.add(0, 0, z);
    for (let x = 1; x <= 100; x++) t.add(x, 0, 100);
    expect(t.n).toBe(WAY.crumbs);
    expect(t.at(0)).toEqual(at(0, 0, 0));
    expect(distXZ(t.last()!, at(100, 0, 100))).toBeLessThan(WAY.crumbEvery);
    expect(Array.from({ length: t.n }, (_, i) => t.at(i))).toContainEqual(at(0, 0, 100));
  });
  it('back at an older point, what lay between is forgotten', () => {
    const t = new Trail();
    for (const [x, z] of [[0, 0], [0, 4], [4, 4], [4, 0], [0.2, 0.1]]) t.add(x, 0, z);
    expect(t.n).toBe(1);
  });
});

describe('wayHome backwards rail refusal (Lead 1bf80235)', () => {
  /** His way home, asked from his post down to him and turned round; `forward`: asked of the planner that does not know that it is turned. */
  const askBack = (level: Level, post: Vec3, below: Vec3, forward = false): Vec3[] | null => {
    const planners = footPlanner(new PhysicsWorld(level));
    const planner = forward ? planners : planners.back!;
    const asker = newWayAsker();
    for (let i = 0; i < 60 * 10; i++) {
      const r = wayOnFoot(asker, planner, post, below, i * FIXED_DT, GRID.stairRise + 0.1);
      if (r === 'unknown') continue;
      return typeof r === 'string' ? null : [...r.slice(0, -1).reverse(), { ...post }];
    }
    return null;
  };
  /** Does a leg of the route lead over the rail? (Not one high above it, at the flight's head.) */
  const crossesBox = (route: Vec3[], b: { min: Vec3; max: Vec3 }): boolean => {
    const m = 0.05;
    for (let i = 1; i < route.length; i++) {
      const a = route[i - 1], c = route[i];
      if (Math.min(a.y, c.y) >= b.max.y) continue;
      for (let s = 0; s <= 100; s++) {
        const t = s / 100, x = a.x + (c.x - a.x) * t, z = a.z + (c.z - a.z) * t;
        if (x > b.min.x + m && x < b.max.x - m && z > b.min.z + m && z < b.max.z - m) return true;
      }
    }
    return false;
  };
  /** A lower floor along the edge at x = `edge`, beyond the edge a flight up along z from z = `foot` to the higher floor, a rail between the two; before the flight's foot
   *  more of the lower floor: the way round the rail's end. (`turned`: x and z change places.) */
  const railedFlight = (edge: number, foot: number, turned: boolean, lowY: number) => {
    const steps = 12, highY = lowY + 3, tread = 0.417, head = foot + steps * tread;
    const pt = (x: number, y: number, z: number): Vec3 => (turned ? at(z, y, x) : at(x, y, z));
    const bx = (x0: number, z0: number, x1: number, y1: number, z1: number, y0 = -1) => (turned ? box3(z0, y0, x0, z1, y1, x1) : box3(x0, y0, z0, x1, y1, z1));
    const solids: Solid[] = [
      solid(bx(edge - 4, foot - 5, edge, lowY, head)),
      solid(bx(edge, foot - 5, edge + 3, lowY, foot)),
      ...Array.from({ length: steps }, (_, k) => solid(bx(edge, foot + tread * k, edge + 3, lowY + 0.25 * (k + 1), foot + tread * (k + 1)))),
      solid(bx(edge - 4, head, edge + 3, highY, head + 7)),
    ];
    const rail: Solid = { ...solid(bx(edge - 0.2, foot, edge, lowY + 0.6875, head, lowY)), slideTop: true };
    return { level: flatLevel([...solids, rail]), rail, up: pt(edge + 1.5, highY, head + 3), low: pt(edge - 1.5, lowY, foot + 1.5 * tread), pastFoot: (x: number, z: number) => (turned ? x : z) > foot };
  };
  it.each([[0.5], [1]])('a rail beside a flight, the lower floor at %f m: home round its end, never over it, wherever the flight lies on the grid', (lowY) => {
    // GUARDS wayHome.ts footPlanner().back (`backwards = true`). One place is not enough: the fault shows only where the planner's cells (1.5 m) fall right for it, so
    // the forward planner is asked the same, and has to lead over the rail somewhere
    let faults = 0, n = 0;
    for (const turned of [false, true]) for (const edge of [0.75, 1.25, 1.75]) for (const foot of [-2.2, -1.7, -1.2]) {
      const { level, rail, up, low } = railedFlight(edge, foot, turned, lowY), where = `edge ${edge}, foot ${foot}${turned ? ', turned' : ''}`;
      const route = askBack(level, up, low);
      expect(route, `${where}: there is a way`).not.toBeNull();
      expect(crossesBox(route!, rail.box), `${where}: over the rail`).toBe(false);
      const unaware = askBack(level, up, low, true);
      n++;
      if (unaware && crossesBox(unaware, rail.box)) faults++;
    }
    console.log(`[wayhome rail] lower floor ${lowY} m: the forward planner leads over the rail at ${faults} of ${n} places`);
    expect(faults, 'places where the fault shows without the look').toBeGreaterThan(0);
  }, 120_000);
  it('WayHome itself: the way round the rail leads out of his guard box, so he asks from the other end, and is not sent over the rail', () => {
    // GUARDS WayHome.ask: the turned question goes to `planner.back`; and footPlanner().back. The first route (round the flight's foot) is refused at the look along it; the
    // turned one is what the planner still has inside the box: over the rail, unless it knows that he will climb it
    const go = (S: ReturnType<typeof railedFlight>, unaware: boolean) => {
      const phys = new PhysicsWorld(S.level), planner = footPlanner(phys), h = new WayHome(unaware ? { path: planner.path } : planner, null);
      let turned = false;
      for (let i = 0; i < 60 * WAY.askMax * 2 && h.phase === 'ask'; i++) {
        h.step(i * FIXED_DT, S.low, S.up, (from, route) => new RouteLook(phys, from, route, { inBox: S.pastFoot }), () => false, () => false);
        turned ||= h.held?.turned === true;
      }
      const route = h.phase === 'walk' ? [S.low, ...(h as unknown as { route: Vec3[] }).route] : null;
      return { turned, over: route !== null && crossesBox(route, S.rail.box), phase: h.phase };
    };
    let asked = 0, faults = 0, n = 0;
    for (const turned of [false, true]) for (const edge of [0.75, 1.25, 1.75]) for (const foot of [-2.2, -1.7, -1.2]) {
      const S = railedFlight(edge, foot, turned, 0.5), a = go(S, false);
      expect(a.over, `edge ${edge}, foot ${foot}${turned ? ', turned' : ''}: over the rail (${a.phase})`).toBe(false);
      n++;
      if (a.turned) asked++;
      if (go(S, true).over) faults++;
    }
    console.log(`[wayhome rail] WayHome: asked from the other end at ${asked} of ${n} places; without the look sent over the rail at ${faults}`);
    expect(asked, 'places where he asks from the other end').toBeGreaterThan(0);
    expect(faults, 'places where the fault shows without the look').toBeGreaterThan(0);
  }, 120_000);
  it('3 m elevated deck: both forward and reversed planners find a way home across a deck 3 m over terrain (Lead 620895d2)', () => {
    // GUARDS wayHome.ts footPlanner(): 6th arg `GRID.deckAbove` (4.5 m), not 1 m
    const steps: Solid[] = [];
    for (let i = 0; i < 12; i++) steps.push(solid(box3(-2, 0, -10 + i * 0.5, 2, (i + 1) * 0.25, -9.5 + i * 0.5)));
    const deck = solid(box3(-2, 0, -4, 2, 3.0, 4));
    const level = flatLevel([deck, ...steps]);
    const phys = new PhysicsWorld(level), fp = footPlanner(phys);
    const solve = (p: WayPlanner, from: Vec3, to: Vec3) => {
      const asker = newWayAsker();
      for (let i = 0; i < 60 * 10; i++) {
        const r = wayOnFoot(asker, p, from, to, i * FIXED_DT, GRID.stairRise + 0.1);
        if (r !== 'unknown') return typeof r === 'string' ? null : r;
      }
      return null;
    };
    const fwd = solve(fp, at(0, 0, -11), at(0, 3.0, 2));
    const rev = solve(fp.back!, at(0, 3.0, 2), at(0, 0, -11));
    expect(fwd, 'forward planner crosses 3 m deck').not.toBeNull();
    expect(rev, 'reversed planner crosses 3 m deck').not.toBeNull();
  });
});
