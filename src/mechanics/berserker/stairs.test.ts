// THE BERSERKER AND A PLAYER OVERHEAD: he takes the stair to a deck he cannot leap onto, and down again; he hides only where there is no way
// on foot on his own ground. Wooden walks on open lawn (decks at 3.6 and 6.6 m, 0.4 m thick, the ground under them free), real steering and planner;
// the player is put on his spot every step and stays whole.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, clamp, dist3, distXZ, type Vec3 } from '../../core/math';
import { GroundPlanner } from '../bandit/groundPath';
import { MOVE } from '../shared/tuning';
import { arenaLevel, arenaSpawns } from './arena';
import { BERSERKER as B, type BerserkerActor } from './index';
import { alert, at, flat, setup, solid, spawn, type World } from './testkit';

const LOW = 3.6, HIGH = 6.6, THICK = 0.4, TREAD = 0.42;
vi.setConfig({ testTimeout: 60_000 }); // (whole fights, and a search over the whole lawn where there is no way)
/** s: the longest he may neither come nor attack. */
const LULL = 4;
const wood = { material: 'wood' } as const;

/** A stair up to `top` whose head is at x = `head`, its foot `dir` of it. */
function stair(head: number, dir: 1 | -1, top: number): Solid[] {
  const n = Math.round(top / (top === HIGH ? 0.3 : 0.24)), rise = top / n;
  expect(rise).toBeLessThanOrEqual(MOVE.stepHeight);
  return Array.from({ length: n }, (_, k) => {
    const a = head + dir * TREAD * k, b = head + dir * TREAD * (k + 1);
    return solid(Math.min(a, b), -1, -1.5, Math.max(a, b), top - rise * k, 1.5, wood);
  });
}
const deck = (x0: number, x1: number, top: number, half = 2): Solid => solid(x0, top - THICK, -half, x1, top, half, wood);
/** A walk over the lawn; the foot of its one stair is 30 m from under the player at x = 0. */
function walk(top: number): Solid[] {
  const head = 30 - TREAD * Math.round(top / (top === HIGH ? 0.3 : 0.24));
  return [deck(-4, head, top), ...stair(head, 1, top)];
}

interface Priv {
  wayTo(...a: unknown[]): boolean;
  climb: { path: Vec3[] | null } | null;
  wayPlanner: unknown;
}
const priv = (b: BerserkerActor) => b as unknown as Priv;
const onWay = (b: BerserkerActor) => !!priv(b).climb?.path;

function put(w: World, p: Vec3): void {
  w.player.health.hp = w.player.health.max;
  Object.assign(w.player.pos, p);
  Object.assign(w.player.vel, at(0, 0, 0));
}
/** He at `from`, alert to a player at `he`. */
function fight(level: Level, from: Vec3, he: Vec3) {
  const w = setup([spawn(701, from)], he, level);
  const b = w.berserkers()[0];
  put(w, he);
  w.step();
  alert(w, b);
  return { w, b };
}
/** The longest time in which he neither came 2 m on nor attacked (one who waits or hides does not come). */
function lulls(w: World, b: BerserkerActor) {
  let mark = { ...b.pos }, since = w.sim.time;
  const out = {
    worst: 0,
    look(): void {
      if (b.debug().waiting) mark = { ...b.pos };
      if (b.attacking() || dist3(mark, b.pos) >= 2) {
        mark = { ...b.pos };
        since = w.sim.time;
      }
      out.worst = Math.max(out.worst, w.sim.time - since);
    },
  };
  return out;
}
/** Steps until `ok`, the player where `he` has him; returns the seconds, or Infinity. */
function until(w: World, max: number, he: (t: number) => Vec3, ok: () => boolean, each: () => void = () => {}): number {
  for (let t = 0; t < max; t += FIXED_DT) {
    put(w, he(t));
    w.step();
    each();
    if (ok()) return t;
  }
  return Infinity;
}
const reached = (w: World, b: BerserkerActor) => Math.abs(b.pos.y - w.player.pos.y) <= 0.5 && distXZ(b.pos, w.player.pos) <= 2.5;

afterEach(() => vi.restoreAllMocks());

describe('the stair to a player overhead', () => {
  for (const top of [LOW, HIGH]) {
    const up = at(0, top, 0);
    /** He has come up to the player on the deck. */
    const climbed = () => {
      const { w, b } = fight(flat(walk(top)), at(0, 0, 8), up);
      const lull = lulls(w, b);
      let start = Infinity;
      const t = until(w, 30, () => up, () => reached(w, b), () => {
        lull.look();
        if (onWay(b)) start = Math.min(start, w.sim.time);
      });
      return { w, b, lull, start, t };
    };

    it(`a deck at ${top} m, its stair 30 m off: under way within ${LULL} s, up the stair and at him, never ${LULL} s without coming`, () => {
      const { b, lull, start, t } = climbed();
      expect(start, 'under way').toBeLessThan(LULL);
      expect(t, 'reached').toBeLessThan(30);
      expect(b.pos.y).toBeGreaterThan(top - 0.5);
      expect(lull.worst).toBeLessThan(LULL);
    });

    it(`... and down again after a player who leaps off the deck at ${top} m`, () => {
      const { w, b, t } = climbed();
      expect(t).toBeLessThan(30);
      const lull = lulls(w, b);
      // (over the side at a run, then down as a body falls)
      const leap = (s: number) => {
        const air = Math.max(0, s - 0.3);
        return at(0, Math.max(0, top - 0.5 * 25 * air * air), Math.min(6, 8 * s));
      };
      const down = until(w, 30, leap, () => w.player.pos.y < 0.1 && b.pos.y < 0.5 && (reached(w, b) || b.attacking()), lull.look);
      expect(down, 'down and at him').toBeLessThan(30);
      expect(lull.worst).toBeLessThan(LULL);
    });
  }

  it('60 s of a player who hops between two decks over a gap of 4 m, each with its own stair: he keeps coming', () => {
    const solids = [deck(-12, -2, LOW), ...stair(-12, -1, LOW), deck(2, 12, LOW), ...stair(12, 1, LOW)];
    const EVERY = 6, HOP = 0.6;
    const he = (t: number) => {
      const n = Math.floor(t / EVERY), k = clamp((t - n * EVERY - (EVERY - HOP)) / HOP, 0, 1), side = n % 2 ? 1 : -1;
      return at(side * 4.5 * (1 - 2 * k), LOW + 6 * k * (1 - k), 0);
    };
    const { w, b } = fight(flat(solids), at(0, 0, 10), he(0));
    const lull = lulls(w, b);
    let high = 0;
    until(w, 60, he, () => false, () => {
      lull.look();
      high = Math.max(high, b.pos.y);
    });
    expect(high, 'he has been up there').toBeGreaterThan(LOW - 0.1);
    expect(lull.worst).toBeLessThan(LULL);
  });
});

/** All that can be seen of him, step by step, and the events of the fight. `asks` false: his twin, who never looks for a way (as he was before). */
function trace(level: Level, from: Vec3, he: (t: number) => Vec3, seconds: number, asks: boolean) {
  const { w, b } = fight(level, from, he(0));
  if (!asks) priv(b).wayTo = () => false;
  const steps: string[] = [];
  until(w, seconds, he, () => false, () => {
    const d = b.debug();
    steps.push([b.pos.x, b.pos.y, b.pos.z, b.yaw, d.action, d.attack, d.waiting, d.awareness].join(' '));
  });
  return { w, b, steps, log: w.log.map((e) => `${e.time} ${e.type}`) };
}
/** Hidden from a player who stands at `he`? */
const hidden = (w: World, b: BerserkerActor, he: Vec3) => !w.sim.physics.lineOfSight(at(he.x, he.y + 1.5, he.z), at(b.pos.x, b.pos.y + 1.25, b.pos.z));

describe('where there is no way', () => {
  it('a ledge without a stair: he takes cover out of sight, step for step as he did before', () => {
    const he = at(0, LOW, 0), level = () => flat([deck(-2, 2, LOW)]);
    const now = trace(level(), at(0, 0, 8), () => he, 15, true);
    const before = trace(level(), at(0, 0, 8), () => he, 15, false);
    expect(now.steps).toEqual(before.steps);
    expect(now.log).toEqual(before.log);
    expect(priv(now.b).wayPlanner, 'he did ask').not.toBeNull();

    const { w, b } = fight(level(), at(0, 0, 8), he);
    expect(until(w, 10, () => he, () => b.debug().waiting && hidden(w, b, he)), 'hidden').toBeLessThan(10);
  });

  const G = box3(-12, -2, -14, 14, 14, 14); // (the walk's stair, x 23.7 to 30, is outside)
  const grounds: [string, Partial<Level>][] = [
    ['court', { barredGates: [{ id: 1, bar: [], court: G, groups: [71] }] }],
    ["battle's ground", { battles: [{ groupId: 71, gap: 0.4, ground: [G] }] }],
  ];
  for (const [name, extra] of grounds)
    it(`a stair outside his ${name} is no way: he never sets out for it, never leaves, and hides`, () => {
      const he = at(0, LOW, 0);
      const { w, b } = fight({ ...flat(walk(LOW)), ...extra }, at(0, 0, 8), he);
      let hid = false, set = false, left = false;
      until(w, 20, () => he, () => false, () => {
        set ||= onWay(b);
        left ||= b.pos.x < G.min.x || b.pos.x > G.max.x || b.pos.z < G.min.z || b.pos.z > G.max.z;
        hid ||= b.debug().waiting && hidden(w, b, he);
      });
      expect({ set, left, hid }).toEqual({ set: false, left: false, hid: true });
    });
});

describe('what does not change', () => {
  for (const top of [LOW, HIGH])
    it(`under a deck at ${top} m he opens with a rush from every rushing distance, and runs it clean`, () => {
      for (const d of [B.rush.minRange + 0.3, 7.5, B.rush.maxRange - 0.5]) {
        const he = at(0, 0, 0);
        const { w, b } = fight(flat([deck(-14, 14, top, 3)]), at(d, 0, 0), he);
        const t = until(w, 5, () => he, () => b.debug().action === 'recover' || b.debug().action === 'stun');
        expect(t, `from ${d} m`).toBeLessThan(5);
        expect(w.events('enemyTelegraph').map((e) => e.p.kind), `from ${d} m`).toEqual(['rush']);
        expect(b.debug().action, `from ${d} m`).toBe('recover');
        expect(b.stats.wallStuns).toBe(0);
        expect(w.events('hit', (p) => p.targetId === w.player.id).length, `from ${d} m`).toBe(1);
      }
    });

  it('a duel on level ground: step for step the same, and not one question to the planner', () => {
    // (every planner of the climb is a gentle one; his ordinary route planner is not)
    let asked = 0;
    const real = GroundPlanner.prototype.path;
    vi.spyOn(GroundPlanner.prototype, 'path').mockImplementation(function (this: GroundPlanner, ...a: Parameters<typeof real>) {
      if (this.gentle) asked++;
      return real.apply(this, a);
    });
    // round the clearing, in and out, with a jump now and then
    const he = (t: number) => at(Math.sin(t * 0.9) * (3 + Math.sin(t * 0.37)), Math.max(0, Math.sin(t * 2.1)) * 1.6, Math.cos(t * 0.9) * (3 + Math.sin(t * 0.37)));
    const from = arenaSpawns('duel')[0].pos;
    const now = trace(arenaLevel('duel'), from, he, 40, true);
    const before = trace(arenaLevel('duel'), from, he, 40, false);
    expect(now.steps).toEqual(before.steps);
    expect(now.log).toEqual(before.log);
    expect(now.b.stats.rush + now.b.stats.chop + now.b.stats.combo, 'it was a fight').toBeGreaterThan(5);
    expect(asked).toBe(0);
    expect(priv(now.b)).toMatchObject({ climb: null, wayPlanner: null });
  });
});
