// THE LIEUTENANT GOES BY HIS MEN'S WAYS (bandit.ts takeWayUp and deckWay, lieutenant.ts walksWays): up banks and stairs and along the garden's raised walk, to a player
// before whom he used to raise his guard and stay below. His guard goes up only where those maps know no way, or his legs have given it up.
import { describe, expect, it } from 'vitest';
import type { Actor, EnemySpawn, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { type Box3, box3, distXZ, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { terrainFromFn } from '../../core/terrain';
import { buildJourney } from '../../world/ascent/journey';
import { squadFor } from '../enemies';
import type { BanditActor } from './bandit';
import { KING_OF_SQUAD, type SquadKing } from './common';
import { gentlePlanner, GRID } from './groundPath';
import { isLieutenant, LIEUTENANT, type LieutenantActor } from './lieutenant';
import { at, flatLevel, setupReal, solid, spawn } from './testkit';

type Held = Actor & { vel: Vec3; health: { hp: number; max: number; invuln: number } };
type Peek = { way: object | null; siege: Vec3 | null; rng: unknown; walksWays(): boolean; findsWays(): boolean };
const peek = (b: BanditActor) => b as unknown as Peek;
const show = (p: Vec3) => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;
const s1 = (t: number) => (t === Infinity ? 'never' : `${t.toFixed(1)} s`);
const ON = 0.001;

// ---------------------------------------------------------------- the walk (the builder of walkWays.test.ts: the garden's own places, moved by X, Z to the origin)
const X = -60, Z = -878, LOW = 3.6, HIGH = 6.6, THICK = 0.35, RISE = 0.25;
const RAIL = { high: 0.7, thick: 0.2 };
const railed = (b: Box3): Solid => ({ ...solid(b, 'wood', 'rail'), slideTop: true });
/** A place by the garden's numbers. */
const g = (x: number, y: number, z: number): Vec3 => at(x + X, y, z + Z);
type Rect = readonly [x0: number, x1: number, z0: number, z1: number];
const LOWER: Rect[] = [[46, 50, 867, 888], [50, 62, 867, 871], [62, 74.7, 868, 872], [74.7, 84, 867, 871], [50, 62, 884, 888], [62, 74, 885, 889], [74, 84, 884, 888], [74.7, 78.7, 871, 875]];
const UPPER: Rect[] = [[55.3, 66, 875, 879], [66, 74.7, 874.5, 882.5], [74.7, 87, 875, 879], [84, 87, 871, 875]];
/** Where a flight begins or ends at a deck: the edge x = `x`, from z0 to z1, at that deck's height. */
const OPEN = [
  { y: LOW, x: 46, z0: 876, z1: 879 },
  { y: LOW, x: 84, z0: 867.5, z1: 870.5 },
  { y: LOW, x: 84, z0: 884.5, z1: 887.5 },
  { y: LOW, x: 50, z0: 875.5, z1: 878.5 },
  { y: HIGH, x: 55.3, z0: 875.5, z1: 878.5 },
  { y: LOW, x: 78.7, z0: 871, z1: 875 },
  { y: HIGH, x: 84, z0: 871, z1: 875 },
];
/** What is left of `from`..`to` without `cuts`. */
function without(from: number, to: number, cuts: [number, number][]): [number, number][] {
  let left: [number, number][] = [[from, to]];
  for (const [a, b] of cuts) left = left.flatMap(([p, q]): [number, number][] => (b <= p || a >= q ? [[p, q]] : [[p, Math.min(q, a)], [Math.max(p, b), q]]));
  return left.filter(([p, q]) => q - p > 0.05);
}
const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => box3(x0 + X, y0, z0 + Z, x1 + X, y1, z1 + Z);
/** Along the inside of every edge that no deck of the same height joins, open where a flight begins or ends. */
function railsOf(decks: Rect[], y: number): Solid[] {
  const out: Solid[] = [], t = RAIL.thick, top = y + RAIL.high;
  for (const d of decks) {
    const [x0, x1, z0, z1] = d;
    for (const [x, side] of [[x0, -1], [x1, 1]] as const) {
      const past = x + side * 0.02;
      const cuts = decks.filter((o) => o !== d && o[0] <= past && past <= o[1]).map((o): [number, number] => [o[2], o[3]]);
      for (const o of OPEN) if (o.y === y && Math.abs(o.x - x) < 0.01) cuts.push([o.z0, o.z1]);
      for (const [a, b] of without(z0, z1, cuts)) out.push(railed(box(side < 0 ? x : x - t, y, a, side < 0 ? x + t : x, top, b)));
    }
    for (const [z, side] of [[z0, -1], [z1, 1]] as const) {
      const past = z + side * 0.02;
      const cuts = decks.filter((o) => o !== d && o[2] <= past && past <= o[3]).map((o): [number, number] => [o[0], o[1]]);
      for (const [a, b] of without(x0, x1, cuts)) out.push(railed(box(a, y, side < 0 ? z : z - t, b, top, side < 0 ? z + t : z)));
    }
  }
  return out;
}
/** Steps of RISE from `y0` to the deck at `y1`, whose own edge is the last riser if it is not a whole number of them; solid down to the lawn, or open treads. */
function flight(x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, dir: 1 | -1, open: boolean): Solid[] {
  const n = Math.floor((y1 - y0) / RISE + 1e-6), tread = (x1 - x0) / n;
  return Array.from({ length: n }, (_, k) => {
    const a = dir > 0 ? x0 + tread * k : x1 - tread * (k + 1), y = y0 + RISE * (k + 1);
    return solid(box(a, open ? y - THICK : -1, z0, a + tread, y, z1), 'stone');
  });
}
const WALK: Solid[] = [
  ...LOWER.map(([x0, x1, z0, z1]) => solid(box(x0, LOW - THICK, z0, x1, LOW, z1), 'wood')),
  ...UPPER.map(([x0, x1, z0, z1]) => solid(box(x0, HIGH - THICK, z0, x1, HIGH, z1), 'wood')),
  ...flight(39.7, 46, 876, 879, 0, LOW, 1, false),
  ...flight(84, 90.3, 867.5, 870.5, 0, LOW, -1, false),
  ...flight(84, 90.3, 884.5, 887.5, 0, LOW, -1, false),
  ...flight(50, 55.3, 875.5, 878.5, LOW, HIGH, 1, true),
  ...flight(78.7, 84, 871, 875, LOW, HIGH, 1, true),
  ...railsOf(LOWER, LOW),
  ...railsOf(UPPER, HIGH),
];
const PLACES: { name: string; q: Vec3 }[] = [
  { name: 'the south arm', q: g(68, LOW + ON, 870) },
  { name: 'the north arm', q: g(68, LOW + ON, 887) },
  { name: 'the high stage', q: g(72.5, HIGH + ON, 876) },
  { name: 'the head of the west flight to the stage', q: g(56.3, HIGH + ON, 877) },
  { name: 'the head of the east flight to the stage', q: g(85, HIGH + ON, 873) },
  { name: 'the head of the west flight from the lawn', q: g(47, LOW + ON, 877.5) },
  { name: 'the head of the south-east flight from the lawn', q: g(83, LOW + ON, 869) },
  { name: 'the head of the north-east flight from the lawn', q: g(83, LOW + ON, 886) },
];

// ---------------------------------------------------------------- a fight
/** The player held at `q`, alive; all of them alerted on him, and told of him every half second. */
function stage(level: Level, spawns: EnemySpawn[], q: Vec3, prepare: (b: BanditActor) => void = () => {}) {
  const w = setupReal(spawns, q, level, 0, { autoRespawn: false });
  const p = w.player as unknown as Held;
  const bs = w.bandits();
  for (const b of bs) prepare(b);
  let n = 0;
  const step = (to: Vec3 = q): void => {
    Object.assign(p.pos, to);
    Object.assign(p.vel, at(0, 0, 0));
    p.health.hp = p.health.max;
    p.health.invuln = 5;
    if (n++ % 30 === 0) for (const b of bs) b.relay(w.ctx(), { ...p.pos }, w.sim.time);
    w.step();
  };
  step();
  for (const b of bs) b.notice(w.ctx(), { ...p.pos }, 'group');
  const he = bs.find(isLieutenant) as LieutenantActor;
  let seen = w.log.length;
  /** Who has begun a warning since this was last asked. */
  const warned = (): Set<unknown> => {
    const out = new Set<unknown>();
    for (; seen < w.log.length; seen++) if (w.log[seen].type === 'enemyTelegraph') out.add(w.log[seen].p.enemyId);
    return out;
  };
  /** How many of them have a warning open now. */
  const open = (): number => bs.filter((b) => b.alive() && b.debug().action === 'windup').length;
  return { w, bs, he, step, warned, open };
}
const yawTo = (p: Vec3, q: Vec3) => Math.atan2(q.x - p.x, q.z - p.z);
const lieutenant = (p: Vec3, q: Vec3, extra: Partial<EnemySpawn> = {}) => spawn(900, p, yawTo(p, q), extra, 'lieutenant');
const guards = (he: LieutenantActor) => he.view().guard === 'deflect';

/** The length of the way on foot from the player to him: a map of the test's own, for his height, asked without a limit. Null: none from just there (in the air, on a rim). */
const measure = (level: Level, floors: 1 | 2) => {
  const map = gentlePlanner(new PhysicsWorld(level), 0.35, LIEUTENANT.height, GRID.maxRise, floors === 2, floors, true);
  return (player: Vec3, b: Vec3): number | null => {
    const r = map.path(player, b, 1);
    if (!Array.isArray(r)) return null;
    let l = 0, a = player;
    for (const q of r) {
      l += distXZ(a, q);
      a = q;
    }
    return l;
  };
};
/** His headway along that way: 0.5 m of it, or he makes none. Told every step (`left` asked every 0.2 s). */
class Headway {
  best = Infinity;
  still = 0;
  longest = 0;
  /** s until the first of it */
  under = Infinity;
  private n = 0;
  private t = 0;
  step(left: () => number | null, busy: boolean): void {
    this.t += FIXED_DT;
    this.still += FIXED_DT;
    if (busy) {
      this.still = 0;
      this.under = Math.min(this.under, this.t);
    } else if (this.n % 12 === 0) {
      const l = left();
      if (l !== null && this.best === Infinity) this.best = l;
      else if (l !== null && l <= this.best - 0.5) {
        this.best = l;
        this.still = 0;
        this.under = Math.min(this.under, this.t);
      }
    }
    this.n++;
    this.longest = Math.max(this.longest, this.still);
  }
}
const BESIDE = { near: 4, level: 1.2 };
const beside = (b: BanditActor, q: Vec3) => distXZ(b.pos, q) <= BESIDE.near && Math.abs(b.pos.y - q.y) <= BESIDE.level;

describe("the garden's raised walk", () => {
  it('eight places on it, he alone from the lawn 35 to 50 m east: under way within 4 s, never 4 s without headway, a warning beside the player within 25 s', { timeout: 600_000 }, () => {
    const level = () => flatLevel(WALK), left = measure(level(), 2), bad: string[] = [];
    for (const [k, { name, q }] of PLACES.entries()) {
      const from = at(35 + 2 * k, 0, (k % 3) * 4 - 4), s = stage(level(), [lieutenant(from, q)], q), way = new Headway();
      let there = Infinity, blow = Infinity, wrong = 0;
      for (let i = 1; i <= 25 * 60 && blow === Infinity; i++) {
        s.step();
        const near = beside(s.he, q);
        if (near) there = Math.min(there, i * FIXED_DT);
        if (s.warned().has(900) && near) blow = i * FIXED_DT;
        if (there === Infinity) way.step(() => left(q, s.he.pos), false);
        // (on a way: guard down, no siege, and his men may press)
        if (peek(s.he).way && (guards(s.he) || peek(s.he).siege || s.he.besieged())) wrong++;
      }
      const row = `${name}, from ${show(from)}: under way ${s1(way.under)}, longest without headway ${way.longest.toFixed(1)} s, beside him ${s1(there)}, first warning ${s1(blow)}; at ${show(s.he.pos)}, sieges ${s.he.stats.sieges}, steps guarding on a way ${wrong}`;
      console.log(`[ways] ${row}`);
      if (way.under > 4 || way.longest > 4 || blow > 25 || wrong > 0) bad.push(row);
    }
    expect(bad).toEqual([]);
  });

  it('six bandits on the steps before him: a warning of his beside the player within 25 s, never 4 s without headway while he is not beside him, never two warnings at once', { timeout: 300_000 }, () => {
    const level = () => flatLevel(WALK), left = measure(level(), 2), q = PLACES[0].q, from = g(108, 0, 878);
    const men = Array.from({ length: 6 }, (_, i) => g(98 + (i % 3) * 1.2, 0, 878 + Math.floor(i / 3) * 1.4));
    const s = stage(level(), [lieutenant(from, q), ...men.map((p, i) => spawn(901 + i, p, yawTo(p, q)))], q), way = new Headway();
    let two = 0, blow = Infinity, there = Infinity;
    for (let i = 1; i <= 2 * 60; i++) {
      s.step();
      Object.assign(s.he.pos, from); // (they go 2 s before him)
      Object.assign(s.he.vel, at(0, 0, 0));
      if (s.open() > 1) two++;
    }
    s.warned();
    for (let i = 1; i <= 30 * 60; i++) {
      s.step();
      if (s.open() > 1) two++;
      const near = beside(s.he, q), his = s.warned().has(900);
      if (near) there = Math.min(there, i * FIXED_DT);
      if (his && near) blow = Math.min(blow, i * FIXED_DT);
      way.step(() => left(q, s.he.pos), near || s.he.debug().action !== 'none');
    }
    console.log(`[ways] six before him: beside him ${s1(there)}, his first warning ${s1(blow)}, longest without headway ${way.longest.toFixed(1)} s, two warnings at once on ${two} steps, sieges ${s.he.stats.sieges}; at ${show(s.he.pos)}`);
    expect(blow).toBeLessThanOrEqual(25);
    expect(way.longest).toBeLessThanOrEqual(4);
    expect(two).toBe(0);
  });

  it('a player who hops between the lower deck and the lawn below it, 10 s each, for 60 s: he never stands below the deck, nor with his guard up, for more than 4 s', { timeout: 300_000 }, () => {
    // (5 m from one to the other: 6 at once would count as a respawn)
    const up = PLACES[0].q, down = g(68, ON, 866.5), s = stage(flatLevel(WALK), [lieutenant(g(100, 0, 878), up)], up);
    let below = 0, longest = 0, guard = 0, guarded = 0, blows = 0;
    for (let i = 0; i < 60 * 60; i++) {
      const high = Math.floor(i / 600) % 2 === 0;
      s.step(high ? up : down);
      blows += s.warned().size;
      const stands = Math.hypot(s.he.vel.x, s.he.vel.z) < 0.3;
      below = high && stands && s.he.pos.y < LOW - 1 ? below + FIXED_DT : 0;
      guard = stands && guards(s.he) ? guard + FIXED_DT : 0;
      longest = Math.max(longest, below);
      guarded = Math.max(guarded, guard);
    }
    console.log(`[ways] hopping: stood below the deck at most ${longest.toFixed(1)} s, with his guard up at most ${guarded.toFixed(1)} s, warnings ${blows}, sieges ${s.he.stats.sieges}`);
    expect(longest).toBeLessThanOrEqual(4);
    expect(guarded).toBeLessThanOrEqual(4);
  });
});

describe('the bank in the sakura maze', () => {
  const AT: [number, number][] = [[70.3, -172.4], [68.3, -175.4], [93.3, -164.4], [68.08, -181.5], [68.18, -176.33]];
  const FROM: [number, number][] = [[69.8, -158.9], [76, -160], [72, -164], [72, -156]];
  it('the lieutenant and his two men, five places of the player and four of his: under way within 4 s, there, never 4 s without headway or an attack, never two warnings at once', { timeout: 900_000 }, () => {
    const journey = buildJourney(1), ph = new PhysicsWorld(journey), left = measure(journey, 1), bad: string[] = [];
    const own = journey.spawns.enemies.filter((e) => [2500, 2501, 2502].includes(e.id)).map((e) => ({ ...e }));
    expect(own.map((e) => e.id).sort()).toEqual([2500, 2501, 2502]);
    /** Where a body rests at x, z: on the highest ground under its middle and its corners (slopeStart.test.ts). */
    const rest = (x: number, z: number): Vec3 => {
      const top = ph.terrainHeight(x, z) + 2;
      return at(x, Math.max(...[[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]].map(([i, j]) => ph.groundHeight(x + i * 0.34, z + j * 0.34, top).y)) + 0.01, z);
    };
    for (const [n, [px, pz]] of AT.entries())
      for (const [m, [x, z]] of FROM.entries()) {
        const q = rest(px, pz), from = rest(x, z), whole = n === 0 && m === 0; // (one run goes on to its end: the warnings)
        const level: Level = { ...journey, spawns: { ...journey.spawns } };
        const s = stage(level, own.map((e) => (e.id === 2500 ? { ...e, pos: from, yaw: yawTo(from, q) } : { ...e })), q), way = new Headway();
        let there = Infinity, two = 0, warnings = 0;
        for (let i = 1; i <= 25 * 60 && (whole || there === Infinity); i++) {
          s.step();
          warnings += s.warned().size;
          if (s.open() > 1) two++;
          if (there < Infinity) continue;
          if (distXZ(s.he.pos, q) <= 2.2 && Math.abs(s.he.pos.y - q.y) <= 1) there = i * FIXED_DT;
          way.step(() => left(q, s.he.pos), there < Infinity || s.he.debug().action !== 'none');
        }
        const row = `the player at ${show(q)}, he from ${show(from)}: under way ${s1(way.under)}, there ${s1(there)}, longest without headway ${way.longest.toFixed(1)} s, sieges ${s.he.stats.sieges}; at ${show(s.he.pos)}${whole ? `; 25 s: ${warnings} warnings, two at once on ${two} steps` : ''}`;
        console.log(`[ways] ${row}`);
        if (way.under > 4 || there === Infinity || way.longest > 4 || two > 0 || (whole && warnings < 2)) bad.push(row);
      }
    expect(bad).toEqual([]);
  });
});

describe('where there is no way his guard stays up', () => {
  it('a rock 3 m high: up, and his men hold back; how much later than by his own planner is printed', { timeout: 120_000 }, () => {
    const q = at(0, 3 + ON, 0);
    const run = (ways: boolean) => {
      const s = stage(flatLevel([solid(box3(-1.5, 0, -1.5, 1.5, 3, 1.5), 'stone')]), [lieutenant(at(0, 0, 6), q), spawn(901, at(-3, 0, 6), Math.PI), spawn(902, at(3, 0, 6), Math.PI)], q, (b) => {
        if (!ways && isLieutenant(b)) (b as unknown as Peek).walksWays = () => false; // (as he was: his own planner)
      });
      let up = Infinity, bare = 0, blows = 0, free = 0;
      for (let i = 1; i <= 25 * 60; i++) {
        s.step();
        blows += s.warned().size;
        if (guards(s.he)) up = Math.min(up, i * FIXED_DT);
        else if (up < Infinity) bare++;
        if (up < Infinity && !s.he.besieged()) free++;
      }
      const l = distXZ(s.he.pos, q);
      return { up, bare, blows, free, l, men: s.bs.filter((b) => b !== s.he).map((b) => distXZ(b.pos, q)) };
    };
    const now = run(true), was = run(false);
    console.log(`[ways] the rock: guard up after ${s1(now.up)}, by his own planner ${s1(was.up)}: ${(now.up - was.up).toFixed(2)} s later; down again on ${now.bare} steps; he ${now.l.toFixed(1)} m off, his men ${now.men.map((d) => d.toFixed(1)).join(' and ')} m, warnings ${now.blows}`);
    expect(now.up).toBeLessThan(4);
    expect(now.bare).toBe(0);
    expect(now.free, 'steps on which his men were not held back').toBe(0);
    expect(now.blows).toBe(0);
    for (const d of now.men) expect(d).toBeGreaterThan(now.l);
  });

  const TAN = Math.tan((65 * Math.PI) / 180), face = (r: number, foot: number, top: number) => Math.min(top, Math.max(0, (foot - r) * TAN));
  it.each([
    { name: 'in one face', h: (r: number) => face(r, 1.8, 1.2) },
  ])('a bank of 1.2 m, 65 degrees, $name, no way round it: one try at most, then his guard stays up', { timeout: 120_000 }, ({ name, h }) => {
    const q = at(0, 1.2 + ON, 0), s = stage({ ...flatLevel(), terrain: terrainFromFn(-30, -30, 0.2, 301, 301, (x, z) => h(Math.hypot(x, z))) }, [lieutenant(at(0, 0, 8), q)], q);
    let was = guards(s.he), changes = 0, ways = 0, had = false, up = Infinity, high = 0;
    for (let i = 1; i <= 20 * 60; i++) {
      s.step();
      const now = guards(s.he), has = peek(s.he).way !== null;
      if (now !== was) changes++;
      if (now) up = Math.min(up, i * FIXED_DT);
      if (has && !had) ways++;
      was = now;
      had = has;
      high = Math.max(high, s.he.pos.y);
    }
    console.log(`[ways] the bank ${name}: ways tried ${ways}, guard up after ${s1(up)}, changes ${changes}, highest feet ${high.toFixed(2)} m, at ${show(s.he.pos)}`);
    expect(ways).toBeLessThanOrEqual(1);
    expect(changes).toBeLessThanOrEqual(2);
    expect(guards(s.he)).toBe(true);
  });

  it('a stair that begins 24 m from his post, his border 20 m from it: he does not go there; without a border he does', { timeout: 120_000 }, () => {
    const TOP = 3, N = 11, TREAD = 0.46, EAST = 19, q = at(12, TOP + ON, 0), post = at(0, 0, 0);
    const deck = () => flatLevel([solid(box3(10, 0, -3, EAST, TOP, 3)), ...Array.from({ length: N }, (_, k) => solid(box3(EAST + k * TREAD, 0, -1.5, EAST + (k + 1) * TREAD, TOP - ((k + 1) * TOP) / (N + 1), 1.5), 'stone'))]);
    expect(EAST + N * TREAD).toBeGreaterThan(24);
    const run = (extra: Partial<EnemySpawn>) => {
      const s = stage(deck(), [lieutenant(post, q, extra)], q);
      let far = 0, high = 0, ways = 0;
      for (let i = 0; i < 25 * 60; i++) {
        s.step();
        far = Math.max(far, distXZ(s.he.pos, post));
        high = Math.max(high, s.he.pos.y);
        if (peek(s.he).way) ways++;
      }
      return { far, high, ways, guard: guards(s.he) };
    };
    const kept = run({ letGo: { post: 20, gap: 8 } }), free = run({});
    console.log(`[ways] his border: at most ${kept.far.toFixed(1)} m from his post, feet at most ${kept.high.toFixed(1)} m up, on a way ${(kept.ways / 60).toFixed(1)} s, guard ${kept.guard}; without one ${free.far.toFixed(1)} m, ${free.high.toFixed(1)} m up`);
    expect(kept.ways).toBe(0);
    expect(kept.far).toBeLessThanOrEqual(20);
    expect(kept.high).toBeLessThan(1);
    expect(kept.guard).toBe(true);
    expect(free.high, 'there is a way (else this proves nothing)').toBeGreaterThan(TOP - 0.2);
  });
});

describe('who walks them', () => {
  it("not a lieutenant in a Bandit King's squad", () => {
    const q = at(0, ON, 0), s = stage(flatLevel(), [lieutenant(at(0, 0, 8), q)], q);
    const before = peek(s.he).walksWays();
    const king: SquadKing = { id: 1, alive: () => true, inOpening: () => false, pursuing: () => false, cannotReach: () => false, campWaypoint: (_c, _from, to) => to };
    KING_OF_SQUAD.set(squadFor(s.w.sim.physics, 1), king);
    const after = peek(s.he).walksWays();
    console.log(`[ways] walks ways: ${before} without a King, ${after} with one; finds others: ${peek(s.he).findsWays()}`);
    expect(before).toBe(true);
    expect(after).toBe(false);
  });

  it('three ordinary bandits below a player on a deck with a stair, no lieutenant: step for step as with findsWays in its place', { timeout: 120_000 }, () => {
    const TOP = 3.5, N = 13, TREAD = 0.42, q = at(0, TOP + ON, 0);
    // (made once: both worlds are of the same solids)
    const solids = [solid(box3(-3, TOP - THICK, -3, 3, TOP, 3)), ...Array.from({ length: N }, (_, k) => solid(box3(3 + k * TREAD, 0, -1.5, 3 + (k + 1) * TREAD, TOP - (k + 1) * RISE, 1.5), 'stone'))];
    const run = (old: boolean) => {
      const s = stage(flatLevel(solids), [at(-8, 0, 3), at(-9.4, 0, 1), at(7, 0, 8)].map((p, i) => spawn(901 + i, p, yawTo(p, q))), q, (b) => {
        if (old) peek(b).walksWays = peek(b).findsWays;
      });
      const rows: string[] = [];
      let blows = 0, ways = 0;
      for (let i = 0; i < 25 * 60; i++) {
        s.step();
        blows += s.warned().size;
        ways += s.bs.filter((b) => peek(b).way !== null).length;
        rows.push(JSON.stringify(s.bs.map((b) => [b.pos, b.vel, b.yaw, b.debug().action, b.debug().awareness, b.hp(), peek(b).rng])));
      }
      return { rows, blows, ways };
    };
    const now = run(false), was = run(true), first = now.rows.findIndex((r, i) => r !== was.rows[i]);
    console.log(`[ways] three bandits: first step that differs ${first}, warnings ${now.blows} and ${was.blows}, on a way ${(now.ways / 60).toFixed(1)} s in all`);
    expect(first).toBe(-1);
    expect(now.blows).toBe(was.blows);
    expect(now.ways).toBeGreaterThan(0);
    expect(now.blows).toBeGreaterThan(0);
  });
});
