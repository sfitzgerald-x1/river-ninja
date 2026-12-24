// The heavy on built stairs: DOWN one (downStair: on treads shorter than his radius the next one lies two risers under his feet, and
// the drop rule read it as a ledge), and UP one after a player overhead (a way on foot, asked of a planner, walked point by point).
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { angleDiff, box3, distXZ } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import type { WayAnswer, WayPlanner } from '../shared/wayOnFoot';
import { yawToward } from '../shared/targeting';
import type { HeavyActor } from './heavy';
import { alertOn, at, flatLevel, setup, solid, spawn } from './testkit';

type World = ReturnType<typeof setup>;

const TOP = 4.5; // m: the upper floor
const HALF = 4; // m: it reaches this far from the middle
const RISE = 0.25;
const TREAD = 0.4;
const STEPS = 18;
const LENGTH = STEPS * TREAD;

/** 18 steps from the upper floor's edge down to the ground, 3 m wide; `side` 1: off its +z edge, -1: off its -z edge. */
const stair = (side: 1 | -1): Solid[] =>
  Array.from({ length: STEPS }, (_, k) => {
    const a = side * (HALF + k * TREAD), b = side * (HALF + (k + 1) * TREAD);
    return solid(box3(-1.5, 0, Math.min(a, b), 1.5, TOP - k * RISE, Math.max(a, b)), 'stone', 'stair');
  });
const floorBox = (x = 0): Solid => solid(box3(x - HALF, 0, -HALF, x + HALF, TOP, HALF), 'stone', 'floor');
const twoWays = (): Level => flatLevel([floorBox(), ...stair(1), ...stair(-1)]);
/** The height of a stair at `d` m from the middle. */
const stairY = (d: number): number => (d >= HALF + LENGTH ? 0 : d <= HALF ? TOP : TOP - Math.floor((d - HALF) / TREAD) * RISE);

/** Keeps the player where the test wants him, unhurt. `loud`: he is heard wherever he is. */
class Puppet {
  constructor(
    readonly w: World,
    public spot: Vec3,
    loud: boolean,
  ) {
    if (loud) this.beLoud();
    this.pin();
  }
  beLoud(): void {
    this.w.player.stealth = () => ({ sneaking: false, hidden: false, noiseRadius: 60 });
  }
  private pin(): void {
    const p = this.w.player;
    Object.assign(p.pos, this.spot);
    Object.assign(p.vel, { x: 0, y: 0, z: 0 });
    p.health.hp = p.health.max;
  }
  run(seconds: number, each?: () => void): void {
    for (let i = 0, n = Math.round(seconds / FIXED_DT); i < n; i++) {
      this.w.step();
      this.pin();
      each?.();
    }
  }
  /** Through these points at 14 m/s: never the jump of a respawn. */
  glide(points: Vec3[], each?: () => void): void {
    for (const q of points) {
      const a = { ...this.spot };
      const n = Math.max(1, Math.ceil(Math.hypot(q.x - a.x, q.y - a.y, q.z - a.z) / (14 * FIXED_DT)));
      for (let i = 1; i <= n; i++) {
        this.spot = at(a.x + ((q.x - a.x) * i) / n, a.y + ((q.y - a.y) * i) / n, a.z + ((q.z - a.z) * i) / n);
        this.run(FIXED_DT, each);
      }
    }
  }
}

/** The longest time he has stood still out of reach of the player. */
function standing(hv: HeavyActor, w: World): { step(): void; worst: number } {
  let was = { ...hv.pos }, t = 0;
  const s = {
    worst: 0,
    step() {
      const still = distXZ(was, hv.pos) / FIXED_DT < 0.3;
      const near = distXZ(hv.pos, w.player.pos) <= 3.6 && Math.abs(hv.pos.y - w.player.pos.y) <= 1.4;
      t = still && !near ? t + FIXED_DT : 0;
      s.worst = Math.max(s.worst, t);
      was = { ...hv.pos };
    },
  };
  return s;
}
const reached = (hv: HeavyActor, p: Vec3): boolean => distXZ(hv.pos, p) <= 3.2 && Math.abs(hv.pos.y - p.y) <= 1;

/** A planner that knows the two stairs: round to the foot of the one on the asker's side, and up it. */
function stairPlanner(asked: number[] = []): () => WayPlanner {
  return () => ({
    path(from: Vec3, to: Vec3, now: number): WayAnswer {
      asked.push(now);
      const side = from.z <= 0 ? -1 : 1;
      const out: Vec3[] = [];
      if (Math.abs(from.x) > 2) out.push(at(from.x, 0, side * 13), at(0, 0, side * 13));
      const d0 = Math.abs(from.x) > 2 ? Infinity : Math.abs(from.z) - 0.3;
      for (const d of [11.6, 10, 8.5, 7, 5.5, 4.2]) if (d < d0) out.push(at(0, stairY(d), side * d));
      return [...out, { ...to }];
    },
  });
}
/** A planner that always gives the same answer. */
const always = (answer: WayAnswer, asked: number[]): (() => WayPlanner) => () => ({ path: (_f, _t, now) => (asked.push(now), answer) });

/** One heavy at `post`, alerted to the player at `spot`. */
function scene(level: Level, post: Vec3, yaw: number, spot: Vec3, plan: (() => WayPlanner) | null, loud = true) {
  const w = setup([spawn(911, post, yaw)], spot, level, 0);
  const hv = w.heavies[0];
  hv.wayPlanner = plan;
  const pup = new Puppet(w, spot, loud);
  pup.run(FIXED_DT);
  alertOn(w, hv as never);
  return { w, hv, pup };
}

describe('the heavy down a built stair', () => {
  it('from the upper floor down 18 steps of 0.25 × 0.40 m to a player at the foot: he never stands 3 s on the way', () => {
    const { w, hv, pup } = scene(twoWays(), at(0, TOP, 0), 0, at(0, 0, 12.6), null);
    const s = standing(hv, w);
    let done = false;
    pup.run(12, () => {
      if (!done) s.step();
      done ||= reached(hv, w.player.pos);
    });
    expect(done, `he is at (${hv.pos.x.toFixed(2)}, ${hv.pos.y.toFixed(2)}, ${hv.pos.z.toFixed(2)})`).toBe(true);
    expect(s.worst).toBeLessThanOrEqual(3);
  }, 30_000);

  type Foot = { supported(c: unknown, from: Vec3, x: number, z: number): boolean };

  for (const h of [0.6, 1.0])
    it(`a sheer ${h} m ledge is still refused on all four sides, and he never drops off it`, () => {
      const L = flatLevel([solid(box3(-3, 0, -3, 3, h, 3), 'stone', 'plinth')]);
      for (const [ux, uz] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
        const { w, hv, pup } = scene(L, at(0, h, 0), 0, at(ux * 6, 0, uz * 6), null);
        const edge = at(ux * 2.97, h, uz * 2.97);
        for (const step of [0.06, 0.2, 0.5]) expect((hv as unknown as Foot).supported(w.ctx(), edge, edge.x + ux * step, edge.z + uz * step), `side (${ux}, ${uz}), a step of ${step} m`).toBe(false);
        let low = Infinity;
        pup.run(8, () => (low = Math.min(low, hv.pos.y)));
        expect(low, `side (${ux}, ${uz})`).toBeGreaterThan(h - 0.05);
      }
    }, 60_000);

  it('the foot of a stair too steep to walk (two risers of 0.4 m on a 0.1 m tread) is a ledge', () => {
    const w = setup([spawn(912, at(0, 0.8, 0), 0)], at(0, 0, 8), flatLevel([solid(box3(-3, 0, -3, 3, 0.8, 3)), solid(box3(-3, 0, 3, 3, 0.4, 3.1))]), 0);
    const hv = w.heavies[0] as unknown as Foot;
    expect(hv.supported(w.ctx(), at(0, 0.8, 3.07), 0, 3.13)).toBe(false);
  });
});

describe('the heavy up after a player overhead', () => {
  it('two stairs, the player out of sight and silent on the upper floor: under way within 4 s, and up to him; then he leaps off, and the heavy comes down to him', () => {
    const post = at(6, 0, 0);
    const { w, hv, pup } = scene(twoWays(), post, -Math.PI / 2, at(0, TOP + 0.002, -1), stairPlanner(), false);
    pup.run(4);
    expect(distXZ(hv.pos, post), 'under way').toBeGreaterThan(2);
    let up = false;
    pup.run(14, () => (up ||= reached(hv, w.player.pos) && hv.pos.y > TOP - 0.3));
    expect(up, `he is at (${hv.pos.x.toFixed(2)}, ${hv.pos.y.toFixed(2)}, ${hv.pos.z.toFixed(2)})`).toBe(true);
    // off by the stair he came up (heard: he goes over the heavy's head and down behind his back)
    pup.beLoud();
    pup.glide([at(0, 5.2, -4), at(0, 0, -12.6)]);
    let down = false;
    pup.run(12, () => (down ||= reached(hv, w.player.pos)));
    expect(down, `he is at (${hv.pos.x.toFixed(2)}, ${hv.pos.y.toFixed(2)}, ${hv.pos.z.toFixed(2)})`).toBe(true);
  }, 30_000);

  it('a minute of it, up and off by the two ways in turn: every time he comes, and he never stands 4 s', () => {
    const { w, hv, pup } = scene(twoWays(), at(6, 0, 0), -Math.PI / 2, at(0, TOP + 0.002, -1), stairPlanner());
    const s = standing(hv, w);
    let came = false;
    const each = () => {
      s.step();
      came ||= reached(hv, w.player.pos);
    };
    pup.run(12, each);
    expect(came, 'the first time up').toBe(true);
    // off the +z side, up it again, off the -z side, up it again
    const legs: [string, Vec3[]][] = [
      ['down +z', [at(0, 5.2, 4), at(0, 0, 12.6)]],
      ['up +z', [at(0, 5.2, 4), at(0, TOP + 0.002, 1)]],
      ['down -z', [at(0, 5.2, -4), at(0, 0, -12.6)]],
      ['up -z', [at(0, 5.2, -4), at(0, TOP + 0.002, -1)]],
    ];
    for (let k = 0; w.sim.time < 60; k++) {
      const [name, way] = legs[k % 4];
      pup.glide(way, each);
      came = false;
      pup.run(12, each);
      expect(came, `${name} (leg ${k + 1}): he is at (${hv.pos.x.toFixed(2)}, ${hv.pos.y.toFixed(2)}, ${hv.pos.z.toFixed(2)})`).toBe(true);
    }
    expect(s.worst).toBeLessThanOrEqual(4);
  }, 60_000);

  it('his own planner: round to a ramp of earth and up it, onto a 4.5 m terrace', () => {
    const height = (x: number, z: number): number => {
      if (z >= 4) return TOP;
      if (z <= -6) return 0;
      const flank = Math.max(0, Math.min(1, (7.5 - Math.abs(x - 6)) / 4.5));
      return ((TOP * (z + 6)) / 10) * flank;
    };
    const L: Level = { ...flatLevel(), terrain: terrainFromFn(-60, -60, 1, 121, 121, height) };
    const post = at(0, 0, -5);
    const { w, hv, pup } = scene(L, post, 0, at(0, TOP + 0.002, 6), null);
    pup.run(4);
    expect(distXZ(hv.pos, post), 'under way').toBeGreaterThan(2);
    let up = false;
    pup.run(20, () => (up ||= reached(hv, w.player.pos)));
    expect(up, `he is at (${hv.pos.x.toFixed(2)}, ${hv.pos.y.toFixed(2)}, ${hv.pos.z.toFixed(2)})`).toBe(true);
  }, 60_000);

  it('a route that leaves his ground is no way: he stays, and asks no more', () => {
    const asked: number[] = [];
    const post = at(0, 0, -11);
    const far = [at(0, 0, -20), at(0, 1.5, -27), at(0, 3, -27), at(0, TOP, -20), at(0, TOP, -1)];
    const { hv, pup } = scene(flatLevel([floorBox()]), post, 0, at(0, TOP + 0.002, -1), always(far, asked));
    pup.run(5);
    expect(distXZ(hv.pos, post)).toBeLessThan(0.1);
    expect(asked).toHaveLength(1);
  });
});

describe('a roof with no way up', () => {
  const spot = at(0, TOP + 0.002, -1);
  const post = at(0, 0, -11);

  it('he asks once, holds his ground facing the player, and asks again once the player is on another roof', () => {
    const asked: number[] = [];
    const { w, hv, pup } = scene(flatLevel([floorBox(), floorBox(10)]), post, 0, spot, always('none', asked));
    pup.run(15);
    expect(asked).toHaveLength(1);
    expect(distXZ(hv.pos, post)).toBeLessThan(0.1);
    expect(Math.abs(angleDiff(hv.yaw, yawToward(hv.pos, w.player.pos)))).toBeLessThan(0.1);
    pup.glide([at(8, TOP + 0.002, -1)]);
    pup.run(0.5);
    expect(asked.length).toBeGreaterThan(1);
  }, 30_000);

  it('the answer stands 20 s, no longer; a hop on the spot does not end it', () => {
    const asked: number[] = [];
    const { pup } = scene(flatLevel([floorBox()]), post, 0, spot, always('none', asked));
    pup.run(5);
    pup.glide([at(0, TOP + 2, -1), spot]);
    pup.run(14);
    expect(asked).toHaveLength(1);
    pup.run(3);
    expect(asked).toHaveLength(2);
    expect(asked[1] - asked[0]).toBeGreaterThanOrEqual(20 - 1e-6);
  }, 30_000);

  it('two heavies: never two of them at their planners in one step, and both get their turn', () => {
    const w = setup([spawn(921, at(-2, 0, -11), 0), spawn(922, at(2, 0, -11), 0)], spot, flatLevel([floorBox()]), 0);
    const asked: { id: number; now: number }[] = [];
    for (const h of w.heavies) {
      let n = 0;
      h.wayPlanner = () => ({ path: (_f, _t, now) => (asked.push({ id: h.id, now }), ++n % 5 ? 'unknown' : 'unproven') });
    }
    const pup = new Puppet(w, spot, true);
    pup.run(FIXED_DT);
    for (const h of w.heavies) alertOn(w, h as never);
    pup.run(3);
    expect(new Set(asked.map((a) => a.id)).size).toBe(2);
    expect(new Set(asked.map((a) => a.now)).size).toBe(asked.length);
  });
});

describe('a player within reach', () => {
  it('on the level and on a 1.2 m block: the planner is never asked', () => {
    const asked: number[] = [];
    const { pup } = scene(flatLevel([solid(box3(3, 0, 3, 6, 1.2, 6))]), at(0, 0, 0), 0, at(0, 0, 6), always('none', asked));
    pup.run(3);
    pup.glide([at(-5, 0, 2), at(0, 0, -5)]);
    pup.run(3);
    pup.glide([at(2, 0, 0), at(4.5, 1.25, 2.6), at(4.5, 1.202, 4.5)]);
    pup.run(4);
    expect(asked).toHaveLength(0);
  }, 30_000);
});
