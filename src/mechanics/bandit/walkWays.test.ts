// WAYS ON A RAISED WALK (bandit.ts, deckWay): the garden's walk, its middle stage 3.6 m over the lawn with two arms, a high stage at 6.6 m between them, rails along
// the edges, and the lawn under it. Bandits got up to the player, but not along to him, nor down: they stood at the rail over his head, or under his feet.
import { describe, expect, it } from 'vitest';
import type { Actor, EnemySpawn, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { type Box3, box3, distXZ, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import type { BanditActor } from './bandit';
import { gentlePlanner, GRID } from './groundPath';
import { at, flatLevel, setupReal, solid, spawn } from './testkit';

type Held = Actor & { vel: Vec3; health: { hp: number; max: number; invuln: number } };
type Peek = { deckRule: boolean; deck: { on: boolean }; twoGround: unknown; rng: unknown };
const peek = (b: BanditActor) => b as unknown as Peek;
const where = (b: BanditActor) => `(${b.pos.x.toFixed(1)}, ${b.pos.y.toFixed(1)}, ${b.pos.z.toFixed(1)}) ${b.debug().action}`;
const RAIL = { high: 0.7, thick: 0.2 };
const railed = (b: Box3): Solid => ({ ...solid(b, 'wood', 'rail'), slideTop: true });

// ---------------------------------------------------------------- the walk (the garden's own places, moved by X, Z to the origin)
const X = -60, Z = -878, LOW = 3.6, HIGH = 6.6, THICK = 0.35, RISE = 0.25;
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
const RAILS = [...railsOf(LOWER, LOW), ...railsOf(UPPER, HIGH)];
const WALK: Solid[] = [
  ...LOWER.map(([x0, x1, z0, z1]) => solid(box(x0, LOW - THICK, z0, x1, LOW, z1), 'wood')),
  ...UPPER.map(([x0, x1, z0, z1]) => solid(box(x0, HIGH - THICK, z0, x1, HIGH, z1), 'wood')),
  ...flight(39.7, 46, 876, 879, 0, LOW, 1, false),
  ...flight(84, 90.3, 867.5, 870.5, 0, LOW, -1, false),
  ...flight(84, 90.3, 884.5, 887.5, 0, LOW, -1, false),
  ...flight(50, 55.3, 875.5, 878.5, LOW, HIGH, 1, true),
  ...flight(78.7, 84, 871, 875, LOW, HIGH, 1, true),
  ...RAILS,
];

// (`stage` as in raisedPath.test.ts)
function stage(level: Level, from: Vec3[], q: Vec3, extra: Partial<EnemySpawn> = {}, rule = true) {
  const w = setupReal(from.map((p, i) => spawn(900 + i, p, Math.atan2(q.x - p.x, q.z - p.z), extra)), q, level, 0, { autoRespawn: false });
  const p = w.player as unknown as Held;
  const bs = w.bandits();
  for (const b of bs) peek(b).deckRule = rule;
  let n = 0;
  /** ms the world's own step took. */
  const step = (to: Vec3 = q): number => {
    Object.assign(p.pos, to);
    Object.assign(p.vel, at(0, 0, 0));
    p.health.hp = p.health.max;
    p.health.invuln = 5;
    if (n++ % 30 === 0) for (const b of bs) b.relay(w.ctx(), { ...p.pos }, w.sim.time);
    const t0 = performance.now();
    w.step();
    return performance.now() - t0;
  };
  step();
  for (const b of bs) b.notice(w.ctx(), { ...p.pos }, 'group');
  return { w, bs, step };
}
const toRail = (p: Vec3, r: Solid) => Math.hypot(Math.max(r.box.min.x - p.x, 0, p.x - r.box.max.x), Math.max(r.box.min.z - p.z, 0, p.z - r.box.max.z));

/** The length of the way on foot from the player to a bandit: a map of the test's own, asked without a limit. Null: none from just there (in the air, on a rim). */
const measure = () => {
  const map = gentlePlanner(new PhysicsWorld(flatLevel(WALK)), 0.35, 1.7, GRID.maxRise, true, 2, true);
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
const BAR = { under: 4, still: 4, near: 6, level: 1, fall: 1.7, ahead: 2, nearer: 0.25 };

/** The player at one place after the other, `secs` each. What went wrong, and what it took. */
function chase(name: string, from: Vec3[], places: Vec3[], secs: number): string[] {
  const s = stage(flatLevel(WALK), from, places[0]), left = measure(), bad: string[] = [];
  const stood = new Map(s.bs.map((b) => [b.id, b.pos.y]));
  let slowest = 0, steps = 0, falls = 0, seen = s.w.log.length;
  for (const [leg, q] of places.entries()) {
    const of = places.length > 1 ? `${name}, place ${leg + 1}` : name;
    const beside = (b: BanditActor) => distXZ(b.pos, q) <= BAR.near && Math.abs(b.pos.y - q.y) <= BAR.level;
    const men = s.bs.map((b) => ({ b, first: left(q, b.pos), best: Infinity, still: 0, longest: 0, under: Infinity, there: Infinity, rail: 0 }));
    for (let i = 1; i <= secs * 60; i++) {
      const ms = s.step(q);
      if (++steps > 60) slowest = Math.max(slowest, ms);
      const blows = new Set<unknown>();
      for (; seen < s.w.log.length; seen++) if (s.w.log[seen].type === 'enemyTelegraph') blows.add(s.w.log[seen].p.enemyId);
      for (const m of men) {
        const { b } = m, t = i * FIXED_DT;
        if (b.view().grounded) {
          const drop = stood.get(b.id)! - b.pos.y;
          if (drop > BAR.fall) {
            falls++;
            bad.push(`${of}: ${b.id} fell ${drop.toFixed(1)} m, to ${where(b)}, after ${t.toFixed(1)} s`);
          }
          stood.set(b.id, b.pos.y);
        }
        const near = beside(b);
        if (near && m.there === Infinity) m.there = t;
        m.still += FIXED_DT;
        // (one who waits his turn beside him, and one who strikes, does not stand idle)
        if (near || blows.has(b.id) || b.debug().action !== 'none') {
          m.still = 0;
          m.under = Math.min(m.under, t);
        } else if (i % 6 === 0) {
          const l = left(q, b.pos);
          if (l !== null) {
            m.first ??= l;
            if (l < m.best - BAR.nearer) {
              if (m.best < Infinity) m.still = 0;
              m.best = l;
            }
            if (l <= m.first - BAR.ahead) m.under = Math.min(m.under, t);
          }
        }
        m.longest = Math.max(m.longest, m.still);
        const idle = Math.abs(b.pos.y - q.y) > BAR.level && Math.hypot(b.vel.x, b.vel.z) < 0.2 && RAILS.some((r) => Math.abs(r.box.min.y - b.pos.y) < 0.3 && toRail(b.pos, r) <= 0.6);
        m.rail = idle ? m.rail + FIXED_DT : 0;
      }
    }
    for (const m of men) {
      if (m.under > BAR.under) bad.push(`${of}: ${m.b.id} under way after ${m.under.toFixed(1)} s`);
      if (m.longest > BAR.still) bad.push(`${of}: ${m.b.id} came no nearer for ${m.longest.toFixed(1)} s`);
      if (!beside(m.b)) bad.push(`${of}: ${m.b.id} not beside him in the end, at ${where(m.b)}`);
      if (m.rail > 1) bad.push(`${of}: ${m.b.id} stands at a rail above or below him, at ${where(m.b)}`);
    }
    const there = men.map((m) => m.there);
    console.log(`[walk] ${of}, ${from.length}: first beside him ${Math.min(...there).toFixed(1)} s, last ${Math.max(...there).toFixed(1)} s, longest wait ${Math.max(...men.map((m) => m.longest)).toFixed(1)} s, falls ${falls}`);
  }
  console.log(`[walk] ${name}, ${from.length}: longest step ${slowest.toFixed(2)} ms`);
  return bad;
}
/** `n` of them in rows of `row`, `dx` and `dz` apart. */
const troop = (n: number, x: number, y: number, z: number, row: number, dx: number, dz: number) => Array.from({ length: n }, (_, i) => g(x + (i % row) * dx, y, z + Math.floor(i / row) * dz));

const ON = 0.001;
const SOUTH = g(68, LOW + ON, 870), NORTH = g(68, LOW + ON, 887), STAGE = g(72.5, HIGH + ON, 876), LAWN = g(58, ON, 881.5), WEST = g(58, HIGH + ON, 877);

describe("the garden's walk: bandits come along, up and down to the player", () => {
  it('the walk itself: every place of these rows has a way to every other', () => {
    const left = measure(), all = { SOUTH, NORTH, STAGE, LAWN, WEST, lawnWest: g(42, ON, 872), lawnEast: g(100, ON, 879) };
    const none: string[] = [];
    for (const [a, p] of Object.entries(all)) for (const [b, q] of Object.entries(all)) if (a !== b && left(p, q) === null) none.push(`${a} from ${b}`);
    expect(none).toEqual([]);
  }, 60_000);
  // (nine is the most the garden's spring ever has up at once)
  for (const n of [1, 8, 9]) {
    const men = n === 1 ? 'one' : n === 8 ? 'eight' : 'nine', row = n === 9 ? 5 : 4;
    it(`${men} from the lawn in the west, the player on the south arm`, { timeout: 300_000 }, () => {
      expect(chase('along', troop(n, 41.4, 0, 872.4, row, 1.2, -1.3), [SOUTH], 30)).toEqual([]);
    });
    it(`${men} on the high stage, the player on the lawn`, { timeout: 300_000 }, () => {
      expect(chase('down', troop(n, 60, HIGH + ON, 876.3, row, 1.2, 1.4), [LAWN], 30)).toEqual([]);
    });
    it(`${men} on the south arm, the player on the north arm`, { timeout: 300_000 }, () => {
      expect(chase('across', troop(n, 64, LOW + ON, 869.2, row, 1.3, 1.4), [NORTH], 30)).toEqual([]);
    });
    it(`${men} from the east, up by the far steps, the player on the high stage`, { timeout: 300_000 }, () => {
      expect(chase('far steps', troop(n, 100, 0, 878, row, 1.2, 1.4), [STAGE], 30)).toEqual([]);
    });
    it(`${men}, and the player on the move: 20 s each on the north arm, the high stage, the lawn, the high stage in the west and the south arm`, { timeout: 600_000 }, () => {
      expect(chase('on the move', troop(n, 41.4, 0, 872.4, row, 1.2, -1.3), [NORTH, STAGE, LAWN, WEST, SOUTH], 20)).toEqual([]);
    });
  }
});

describe('nobody waits for one who waits for him', () => {
  // (how they stand at the start decides how they come to the corner before the far steps: pushed past it, one has to go back through his mates)
  it.each([[6, 3], [8, 4], [8, 5], [9, 3], [9, 4], [9, 5], [9, 9]])('%i in ranks of %i, up by the far steps: all beside the player within 20 s', { timeout: 120_000 }, (n, row) => {
    const s = stage(flatLevel(WALK), troop(n, 100, 0, 878, row, 1.2, 1.4), STAGE);
    const men = s.bs.map((b) => ({ b, there: Infinity, from: { ...b.pos }, still: 0, longest: 0 }));
    for (let i = 1; i <= 24 * 60; i++) {
      s.step(STAGE);
      for (const m of men) {
        if (m.there < Infinity) continue;
        if (distXZ(m.b.pos, STAGE) <= BAR.near && Math.abs(m.b.pos.y - STAGE.y) <= BAR.level) m.there = i * FIXED_DT;
        if (distXZ(m.b.pos, m.from) >= 1) {
          m.from = { ...m.b.pos };
          m.still = 0;
        } else m.longest = Math.max(m.longest, (m.still += FIXED_DT));
      }
    }
    const last = Math.max(...men.map((m) => m.there)), stood = Math.max(...men.map((m) => m.longest));
    console.log(`[walk] ${n} in ranks of ${row}: the last beside him ${last.toFixed(1)} s, on one metre at most ${stood.toFixed(1)} s`);
    expect(last).toBeLessThanOrEqual(20);
    expect(stood).toBeLessThanOrEqual(4);
  });

  /** A deck over open ground, 1.5 m between its rail and its edge; two on it, each with his way through the other. */
  it('two face to face in a passage 1.5 m wide, a rail on one side: both through within 5 s, neither stands for more than 1.5 s', { timeout: 60_000 }, () => {
    const deck = solid(box3(-12, LOW - THICK, 0, 12, LOW, 1.7), 'wood'), rail = railed(box3(-12, LOW, 1.5, 12, LOW + RAIL.high, 1.7));
    const Y = LOW + ON, HE = at(11, Y, 0.75), s = stage(flatLevel([deck, rail]), [at(-3, Y, 0.75), at(3, Y, 0.75)], HE);
    for (let i = 0; i < 60; i++) s.step(HE);
    const men = s.bs.map((b, k) => {
      const dir = k === 0 ? 1 : -1, x0 = -3 * dir, path = Array.from({ length: 5 }, (_, i) => ({ x: x0 + 1.5 * dir * (i + 1), y: Y, z: 0.75, rest: 1.5 * (4 - i), tight: false }));
      const own = b as unknown as { way: unknown; standsHigh(c: unknown, at: Vec3): boolean; firstMap(c: unknown, high: boolean): { sync(): number }; twoMap(c: unknown): { sync(): number } };
      Object.assign(b.pos, at(x0, Y, 0.75));
      Object.assign(b.vel, at(0, 0, 0));
      const high = own.standsHigh(s.w.ctx(), HE);
      own.way = { at: { ...HE }, high, path, i: 0, gen: own.firstMap(s.w.ctx(), high).sync(), twoGen: own.twoMap(s.w.ctx()).sync(), best: 7.5, stuck: 0, round: false };
      return { b, dir, x0, through: Infinity, still: 0, longest: 0, from: { ...b.pos } };
    });
    for (let i = 1; i <= 8 * 60 && men.some((m) => m.through === Infinity); i++) {
      s.step(HE);
      for (const [k, m] of men.entries()) {
        if (m.through < Infinity) continue;
        if ((m.b.pos.x - men[1 - k].b.pos.x) * m.dir > 0.7) m.through = i * FIXED_DT;
        if (distXZ(m.b.pos, m.from) >= 0.3) {
          m.from = { ...m.b.pos };
          m.still = 0;
        } else m.longest = Math.max(m.longest, (m.still += FIXED_DT));
      }
    }
    console.log(`[walk] face to face: through after ${men.map((m) => m.through.toFixed(1)).join(' and ')} s, stood ${men.map((m) => m.longest.toFixed(1)).join(' and ')} s, at ${men.map((m) => where(m.b)).join(' and ')}`);
    for (const m of men) {
      expect(m.through).toBeLessThanOrEqual(5);
      expect(m.longest).toBeLessThanOrEqual(1.5);
      expect(m.b.pos.y).toBeGreaterThan(LOW - 0.1);
    }
  });
});

describe("the rail's end", () => {
  // (askedBackwards.test.ts, `stage`: the lower deck along the edge at x = 0.75, the flight beyond it up from z = -1.2, the rail between. There all is solid to the
  // ground; here it is boards over open ground, as in the garden: only there does the rule apply)
  const EDGE = 0.75, FOOT = -1.2, LO = 3.625, HI = 6.625, STEPS = 12, TREAD = 0.417, HEAD = FOOT + STEPS * TREAD;
  const slab = (x0: number, z0: number, x1: number, y: number, z1: number) => solid(box3(x0, y - THICK, z0, x1, y, z1));
  const rail = railed(box3(EDGE - RAIL.thick, LO, FOOT, EDGE, LO + 0.6875, HEAD));
  const deck: Solid[] = [
    slab(EDGE - 4, FOOT - 5, EDGE, LO, HEAD),
    slab(EDGE, FOOT - 5, EDGE + 3, LO, FOOT),
    ...Array.from({ length: STEPS }, (_, k) => slab(EDGE, FOOT + TREAD * k, EDGE + 3, LO + RISE * (k + 1), FOOT + TREAD * (k + 1))),
    slab(EDGE - 4, HEAD, EDGE + 3, HI, HEAD + 7),
    rail,
  ];
  const q = at(EDGE + 1.5, HI + ON, HEAD + 3);
  const FROM = [[0, 0], [0, 1.2], [-1.2, 0], [-1.2, 1.2], [0, -1.2], [-1.2, -1.2], [0, 2.4], [-1.2, 2.4]].map(([x, z]) => at(EDGE - 1.5 + x, LO + ON, FOOT + 1.5 * TREAD + z));
  it.each([4, 8])('%i on the lower deck: all beside the player within 8 s, nobody stands for more than 0.75 s at the rail', { timeout: 120_000 }, (n) => {
    const s = stage(flatLevel(deck), FROM.slice(0, n), q), up = new Map<number, number>(), stands = new Map<number, number>(), nears = new Map<number, number>();
    let longest = 0, near = 0;
    for (let i = 1; i <= 15 * 60 && up.size < n; i++) {
      s.step();
      for (const b of s.bs) {
        if (!up.has(b.id) && b.view().grounded && HI - b.pos.y <= 0.2 && distXZ(b.pos, q) <= 3.5) up.set(b.id, i / 60);
        const idle = b.pos.y < HI - 0.5 && Math.hypot(b.vel.x, b.vel.z) < 0.3 && toRail(b.pos, rail) <= 0.6;
        const t = idle ? (stands.get(b.id) ?? 0) + FIXED_DT : 0;
        stands.set(b.id, t);
        longest = Math.max(longest, t);
        // (the bar this row had in askedBackwards.test.ts: how long one is NEAR it, walking or not)
        const by = b.pos.y < HI - 0.5 && toRail(b.pos, rail) <= 0.6 ? (nears.get(b.id) ?? 0) + FIXED_DT : 0;
        nears.set(b.id, by);
        near = Math.max(near, by);
      }
    }
    console.log(`[rail's end] ${n}: beside him at ${[...up.values()].map((t) => t.toFixed(1)).join(', ')} s, longest standing at the rail ${longest.toFixed(2)} s, near it ${near.toFixed(2)} s; ${s.bs.map(where).join(' ')}`);
    expect(s.bs.some((b) => peek(b).twoGround !== null), 'the rule applies here').toBe(true);
    expect(up.size).toBe(n);
    expect(Math.max(...up.values())).toBeLessThanOrEqual(8);
    expect(longest).toBeLessThanOrEqual(0.75);
    if (n === 4) expect(near).toBeLessThanOrEqual(3); // (the bar was set for four; eight queue there)
  });
});

describe('everywhere else he is as he was, step for step', () => {
  const three = (x: number, z: number, y = 0) => [at(x, y, z), at(x + 1.5, y, z + 0.8), at(x - 1.4, y, z + 1.1)];
  const slope = (x: number, _z: number) => 0.25 * x;
  // (each on solids made once: both worlds are of the same ones)
  const SCENES: { name: string; solids: Solid[]; height?: (x: number, z: number) => number; from: Vec3[]; player: (t: number) => Vec3; extra?: Partial<EnemySpawn> }[] = [
    { name: 'flat ground', solids: [], from: three(9, 3), player: (t) => at(t < 8 ? 0 : -9, ON, t < 14 ? 0 : 7) },
    { name: 'below a crate', solids: [solid(box3(-1, 0, -1, 1, 2.4, 1))], from: three(8, 2), player: () => at(0, 2.4 + ON, 0) },
    {
      name: 'a stair without a deck',
      solids: [solid(box3(-2, 0, -2, 2, 3.5, 2), 'stone'), ...Array.from({ length: 11 }, (_, k) => solid(box3(2 + (10 - k) * 0.55, 0, -1.2, 2 + (11 - k) * 0.55, ((k + 1) * 3.5) / 12, 1.2), 'stone'))],
      from: three(-8, 3),
      player: (t) => (t < 13 ? at(0, 3.5 + ON, 0) : at(-6, ON, 0)),
    },
    {
      name: 'a camp on a slope',
      solids: [solid(box3(7, 0, 4, 9, 3.6, 6)), solid(box3(3, 0, -5, 4, 1.8, -4))],
      height: slope,
      from: three(10, 0).map((p) => ({ ...p, y: slope(p.x, p.z) })),
      player: (t) => (t < 10 ? at(-2, slope(-2, 1) + 0.1, 1) : at(6, slope(6, -7) + 0.1, -7)),
      extra: { rest: 'sit' },
    },
  ];
  it.each(SCENES)('$name: the same with the rule and without it, 20 s', { timeout: 120_000 }, ({ solids, height, from, player, extra }) => {
    const run = (rule: boolean) => {
      const s = stage(flatLevel(solids, [], height), from, player(0), extra, rule), rows: string[] = [];
      let on = false;
      for (let i = 0; i < 20 * 60; i++) {
        s.step(player(i / 60));
        rows.push(JSON.stringify(s.bs.map((b) => [b.pos, b.vel, b.yaw, b.debug().action, b.debug().awareness, b.hp(), peek(b).rng])));
        on ||= s.bs.some((b) => peek(b).deck.on);
      }
      return { rows, on, swings: s.w.events('enemyTelegraph').length };
    };
    const now = run(true), was = run(false);
    expect(now.on, 'the rule never applies').toBe(false);
    expect(now.rows.findIndex((r, i) => r !== was.rows[i]), 'the first step that differs').toBe(-1);
    expect(now.swings).toBe(was.swings);
  });
});
