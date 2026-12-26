// THE PLANNERS' ANSWERS WORKED OUT AHEAD (groundPath.ts, `workAhead`): a search that fetches them finds the same way in the same step and is charged the same, charge by
// charge, as one that works everything out itself; and with all of it done beforehand nothing is left for the search to work out. Two worlds side by side: A plain, B worked ahead.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { box3, Rng, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent';
import { WAY } from '../enemies/wayHome';
import { stubShuriken } from '../shared/testing/stubs';
import { BANDIT_KING } from '../shared/tuning';
import { BANDIT_AI, H, R } from './bandit';
import { AHEAD_SHAPES, aheadBytes, type AheadBox, type AheadGround, type AheadShape, GRID, GroundPlanner, PENDING, type PathResult, workAhead } from './groundPath';
import { KING_AI, KING_H, KING_R, makeBanditKing } from './king';
import { LIEUTENANT } from './lieutenant';
import { at, flatLevel, solid } from './testkit';

// ---------------------------------------------------------------- what is looked at inside
interface AheadStore {
  n: number; y: Float64Array | Float32Array; off: Uint8Array; state: Uint8Array; top: Uint8Array;
  eKnown: Uint8Array; eOk: Uint8Array; eFirst: Uint8Array; sKnown: Uint8Array; sOk: Uint8Array; sFirst: Uint8Array;
  index(i: number, j: number): number;
}
interface RealStore {
  sampled: number; y: Float32Array; off: Uint8Array; state: Uint8Array; top: Uint8Array; eKnown: Uint8Array; eOk: Uint8Array;
  stairs: Map<number, number>; ridges: Map<number, number>; ahead: AheadStore[];
}
type Any = (...a: unknown[]) => unknown;
interface Internals {
  store: RealStore; now: number | null;
  spend(units: number, cell?: boolean): boolean;
  upper(i: number, j: number): ReturnType<GroundPlanner['cell']>;
  sampleCell: Any; sampleUpper: Any; passageAhead: Any; stairAhead: Any; climbEnd: Any; probeLeg: Any;
}
const inside = (p: GroundPlanner) => p as unknown as Internals;
const NO_UPPER = 4;

function same(a: unknown, b: unknown, where: string): void {
  if (!Object.is(a, b)) throw Error(`${where}: expected ${String(a)}, got ${String(b)}`);
}
function sameGrid(a: GroundPlanner, b: GroundPlanner): void {
  const x = inside(a).store, y = inside(b).store;
  for (const k of ['state', 'off', 'y', 'top', 'eKnown', 'eOk'] as const) {
    same(x[k].length, y[k].length, k);
    for (let i = 0; i < x[k].length; i++) if (!Object.is(x[k][i], y[k][i])) same(x[k][i], y[k][i], `${k} slot ${i}`);
  }
  for (const k of ['stairs', 'ridges'] as const) {
    same(x[k].size, y[k].size, k);
    for (const [slot, bits] of x[k]) same(bits, y[k].get(slot), k);
  }
}
function sameRoute(a: PathResult, b: PathResult): void {
  if (!a || !b || a === PENDING || b === PENDING) return same(a, b, 'status');
  same(Array.isArray(a), Array.isArray(b), 'partial');
  const u = Array.isArray(a) ? a : a.partial, v = Array.isArray(b) ? b : b.partial;
  same(u.length, v.length, 'route length');
  for (let i = 0; i < u.length; i++) for (const k of ['x', 'y', 'z'] as const) same(u[i][k], v[i][k], `waypoint ${i} ${k}`);
}

// ---------------------------------------------------------------- one world with its planners
/** What the searches of a planner had to work out themselves. */
interface Worked { cells: number; uppers: number; passages: number; stairs: number }
interface Side {
  phys: PhysicsWorld;
  planners: GroundPlanner[];
  /** Every charge (the refused ones too) and every floor read, in order; emptied after each question. */
  log: unknown[];
  worked: Worked;
  asks: { ground: number; free: number };
  /** The cells read since it was last reset. */
  read: { i0: number; i1: number; j0: number; j1: number };
}
const nothingRead = () => ({ i0: Infinity, i1: -Infinity, j0: Infinity, j1: -Infinity });
function side(level: Level, shape: AheadShape, planners = 1): Side {
  const phys = new PhysicsWorld(level);
  const s: Side = { phys, planners: [], log: [], worked: { cells: 0, uppers: 0, passages: 0, stairs: 0 }, asks: { ground: 0, free: 0 }, read: nothingRead() };
  const ground = phys.groundHeight.bind(phys), free = phys.isFree.bind(phys);
  phys.groundHeight = (x, z, fromY, out) => (s.asks.ground++, ground(x, z, fromY, out));
  phys.isFree = (b) => (s.asks.free++, free(b));
  for (let k = 0; k < planners; k++) {
    const p = new GroundPlanner(phys, shape.radius, shape.height, shape.maxDrop, shape.maxWade, shape.deck, false, shape.floors, shape.gentle);
    p.gentle = shape.gentle;
    const priv = inside(p);
    const spend = priv.spend.bind(p), cell = p.cell.bind(p), upper = priv.upper.bind(p);
    priv.spend = (units, isCell) => {
      const ok = spend(units, isCell);
      s.log.push('spend', units, isCell, ok);
      return ok;
    };
    p.cell = (i, j) => {
      const c = cell(i, j), r = s.read;
      r.i0 = Math.min(r.i0, i);
      r.i1 = Math.max(r.i1, i);
      r.j0 = Math.min(r.j0, j);
      r.j1 = Math.max(r.j1, j);
      s.log.push('cell', i, j, c.x, c.z, c.y, c.ok, c.top, c.foot);
      return c;
    };
    priv.upper = (i, j) => {
      const c = upper(i, j);
      s.log.push('upper', i, j, c.x, c.z, c.y, c.ok, c.top, c.foot);
      return c;
    };
    // (the two samplers run only when nothing was there to fetch; the two leg questions answer null then)
    for (const [name, kind] of [['sampleCell', 'cells'], ['sampleUpper', 'uppers']] as const) {
      const f = priv[name].bind(p);
      priv[name] = (...a) => (s.worked[kind]++, f(...a));
    }
    for (const [name, kind] of [['passageAhead', 'passages'], ['stairAhead', 'stairs']] as const) {
      const f = priv[name].bind(p);
      priv[name] = (...a) => {
        const r = f(...a);
        if (r === null) s.worked[kind]++;
        return r;
      };
    }
    s.planners.push(p);
  }
  return s;
}
/** Forget what the searches have sampled (what was worked out ahead stays). */
function cool(p: GroundPlanner): void {
  const S = inside(p).store;
  S.sampled = 0;
  for (const k of ['state', 'y', 'off', 'top', 'eKnown', 'eOk'] as const) S[k].fill(0);
  S.stairs.clear();
  S.ridges.clear();
}

// ---------------------------------------------------------------- the comparison
type Way = [from: Vec3, to: Vec3];
/** Questions one planner is asked one after the other; several lanes ask in the same steps. */
interface Lane { who: number; ways: Way[] }
interface Dear { ground: number; free: number }
interface Outcome { steps: number; finished: number; found: number; dearA: Dear; dearB: Dear }
/** Ask both worlds the same in the same steps, and throw at the first difference. `each`: before the questions of a step. `cold`: forget the store after so many questions. */
function sideBySide(a: Side, b: Side, lanes: Lane[], o: { each?: (step: number, now: number) => void; cold?: number } = {}): Outcome {
  const got: Outcome = { steps: 0, finished: 0, found: 0, dearA: { ground: 0, free: 0 }, dearB: { ground: 0, free: 0 } };
  const next = lanes.map(() => 0), waited = lanes.map(() => 0);
  while (lanes.some((l, k) => next[k] < l.ways.length)) {
    const now = ++got.steps / 60;
    o.each?.(got.steps, now);
    for (const s of [a, b]) s.asks.ground = s.asks.free = 0;
    for (let k = 0; k < lanes.length; k++) {
      const { who, ways } = lanes[k];
      if (next[k] >= ways.length) continue;
      const [from, to] = ways[next[k]], p = a.planners[who], q = b.planners[who];
      const u = p.path(from, to, 1, now), v = q.path(from, to, 1, now), where = `step ${got.steps}, lane ${k}, question ${next[k]}`;
      for (let i = 0; i < Math.max(a.log.length, b.log.length); i++) if (!Object.is(a.log[i], b.log[i])) same(a.log[i], b.log[i], `${where}, entry ${i}`);
      a.log.length = b.log.length = 0;
      same(p.stats().sampled, q.stats().sampled, `${where}, sampled`);
      same(p.lastExpanded, q.lastExpanded, `${where}, expanded`);
      sameRoute(u, v);
      if (u === PENDING) {
        if (++waited[k] > 10000) throw Error(`${where}: stalled`);
        continue;
      }
      waited[k] = 0;
      next[k]++;
      got.finished++;
      if (Array.isArray(u)) got.found++;
      if (o.cold && next[k] % o.cold === 0) {
        sameGrid(p, q);
        cool(p);
        cool(q);
      }
    }
    for (const [s, d] of [[a, got.dearA], [b, got.dearB]] as const) if (s.asks.ground + s.asks.free > d.ground + d.free) Object.assign(d, s.asks);
  }
  for (let k = 0; k < a.planners.length; k++) sameGrid(a.planners[k], b.planners[k]);
  return got;
}

/** What `workAhead` does, counted where the work is done: every sampler and probe of every planner, until `off`. */
function meter() {
  const proto = inside(GroundPlanner.prototype), n = { cells: 0, uppers: 0, stairs: 0, probes: 0 };
  let sampling = 0; // (a cell's own look for a stair is part of the cell)
  const was = { sampleCell: proto.sampleCell, sampleUpper: proto.sampleUpper, climbEnd: proto.climbEnd, probeLeg: proto.probeLeg };
  for (const [name, kind] of [['sampleCell', 'cells'], ['sampleUpper', 'uppers']] as const)
    proto[name] = function (this: unknown, ...a: unknown[]) {
      n[kind]++;
      sampling++;
      try {
        return was[name].apply(this, a);
      } finally {
        sampling--;
      }
    };
  for (const [name, kind] of [['climbEnd', 'stairs'], ['probeLeg', 'probes']] as const)
    proto[name] = function (this: unknown, ...a: unknown[]) {
      if (!sampling) n[kind]++;
      return was[name].apply(this, a);
    };
  return { n, units: () => n.cells + n.uppers + n.stairs / 6 + n.probes / 12, off: () => void Object.assign(proto, was) };
}
/** All of it at once; the units it took. */
function allAhead(s: Side, ground: AheadGround): number {
  const m = meter();
  try {
    expect(workAhead(s.phys, ground, 0, Infinity)).toBe(true);
    return m.units();
  } finally {
    m.off();
  }
}
/** Some of it: until at least `units` are done. */
function someAhead(s: Side, ground: AheadGround, units: number): void {
  const m = meter();
  try {
    while (m.units() < units) if (workAhead(s.phys, ground, 0, 50)) throw Error('that was all of it');
  } finally {
    m.off();
  }
}
const NONE: Worked = { cells: 0, uppers: 0, passages: 0, stairs: 0 };

// ---------------------------------------------------------------- the yard: two flights and a deck over the lawn, clutter, a wall with a gate, and hills round it
const GAP = { x0: 8, x1: 10.5, z: 24 };
const hills = (x: number, z: number) => (0.7 * Math.sin(x * 0.21) * Math.cos(z * 0.17) + 0.3 * Math.sin(z * 0.4 + x * 0.1)) * Math.min(1, Math.max(0, (Math.hypot(x, z) - 14) / 6));
const gate = (): Solid => ({ id: 990001, box: box3(GAP.x0, -2, GAP.z - 0.15, GAP.x1, 3, GAP.z + 0.15), material: 'wood', tag: 'gate' });
function yard(): Level {
  const rng = new Rng(11), solids: Solid[] = [], steps = 18, rise = 0.25, tread = 0.417, head = -12 + steps * tread, end = 4;
  for (let k = 0; k < steps; k++) {
    solids.push(solid(box3(-1.5, -1, -12 + tread * k, 1.5, rise * (k + 1), -12 + tread * (k + 1)), 'stone'));
    solids.push(solid(box3(-1.5, -1, end + tread * (steps - k - 1), 1.5, rise * (k + 1), end + tread * (steps - k)), 'stone'));
  }
  solids.push(solid(box3(-4, 4.1, head, 4, 4.5, end), 'wood'));
  solids.push(solid(box3(-60, -2, GAP.z - 0.15, GAP.x0, 3, GAP.z + 0.15), 'stone'), solid(box3(GAP.x1, -2, GAP.z - 0.15, 60, 3, GAP.z + 0.15), 'stone'));
  for (let k = 0; k < 70; k++) {
    const x = rng.range(-45, 40), z = rng.range(-45, 45), y = hills(x, z);
    if (Math.hypot(x, z) < 19 || Math.abs(z - GAP.z) < 7) continue;
    solids.push(solid(box3(x, y - 2, z, x + rng.range(1, 6), y + [0.35, 0.8, 1.2, 2.5][k % 4], z + rng.range(0.5, 4)), 'wood'));
  }
  return flatLevel(solids, [], hills);
}
const on = (x: number, z: number): Vec3 => at(x, hills(x, z), z);
const YARD_WAYS: Way[] = (() => {
  const rng = new Rng(5), lawn = on(0, -16), deck = at(0.4, 4.5, 0.3), under = on(3, 0), out: Way[] = [];
  out.push([lawn, deck], [deck, lawn], [deck, under], [under, deck], [on(9, 18), on(9, 30)], [on(9, 30), deck], [deck, on(12, 32)], [on(-20, 20), on(-20, 28)]);
  for (let k = 0; k < 16; k++) out.push([on(rng.range(-40, 40), rng.range(-40, 40)), on(rng.range(-40, 40), rng.range(-40, 40))]);
  return out;
})();
const ALL_ROUND: AheadBox = { x0: -80, z0: -80, x1: 80, z1: 80 };
const ground = (shapes: AheadShape[], boxes: AheadBox[] = [ALL_ROUND], name = 'yard'): AheadGround => ({ name, boxes, shapes });
const SHAPES = ['banditTwo', 'banditWay', 'banditHomeHigh', 'berserkerRoute', 'heavyTwo', 'redIndoors'] as const;
const one = (ways: Way[]): Lane[] => [{ who: 0, ways }];

describe('groundPath: the answers worked out ahead', () => {
  for (const name of SHAPES)
    it(`the yard, ${name}: all of it ahead, half, while the questions are asked, and none: the same ways, steps and charges; with all of it, nothing is left to a search`, () => {
      const shape = AHEAD_SHAPES[name], G = ground([shape]);
      const plain = () => side(yard(), shape);
      // all of it
      const a = plain(), b = plain(), units = allAhead(b, G);
      const got = sideBySide(a, b, one(YARD_WAYS));
      expect(got.finished).toBe(YARD_WAYS.length);
      expect(got.found).toBeGreaterThan(3);
      expect(b.worked, 'worked out inside a search').toEqual(NONE);
      // …THE CONTROL for the counter: with nothing ahead it counts
      for (const kind of ['cells', 'passages', 'stairs'] as const) expect(a.worked[kind], kind).toBeGreaterThan(0);
      if (shape.floors === 2) expect(a.worked.uppers).toBeGreaterThan(0);
      expect(got.dearB.ground + got.dearB.free).toBeLessThan(got.dearA.ground + got.dearA.free);
      console.log({ name, units: Math.ceil(units), steps: got.steps, dearestWithout: got.dearA, dearestWith: got.dearB, workedWithout: a.worked });
      // half of it, by the count of the first run: in the cells for one half, and past them
      for (const part of [0.5, 0.8]) {
        const c = plain();
        someAhead(c, G, units * part);
        sideBySide(plain(), c, one(YARD_WAYS));
      }
      // a few in every step
      const d = plain();
      sideBySide(plain(), d, one(YARD_WAYS), { each: (_, now) => void workAhead(d.phys, G, now, 9) });
      // none
      sideBySide(plain(), plain(), one(YARD_WAYS));
    }, 600_000);

  it('two searches open at once in one planner, and a second planner of the same shape', () => {
    for (const name of ['banditTwo', 'banditWay', 'berserkerRoute'] as const)
      for (const how of ['all', 'as they ask'] as const) {
        const shape = AHEAD_SHAPES[name], G = ground([shape]), a = side(yard(), shape, 2), b = side(yard(), shape, 2);
        if (how === 'all') allAhead(b, G);
        const lanes = [0, 1, 2].map((k): Lane => ({ who: k >> 1, ways: YARD_WAYS.filter((_, i) => i % 3 === k) }));
        const got = sideBySide(a, b, lanes, how === 'all' ? {} : { each: (_, now) => void workAhead(b.phys, G, now, 9) });
        expect(got.finished, `${name}, ${how}`).toBe(YARD_WAYS.length);
      }
  }, 600_000);

  it('a gate opens and shuts while they ask: the same as without, whether it is worked out again or only dropped', () => {
    for (const name of ['banditTwo', 'banditWay', 'berserkerRoute'] as const)
      for (const again of [true, false]) {
        const shape = AHEAD_SHAPES[name], G = ground([shape]), a = side(yard(), shape), b = side(yard(), shape), bar = gate();
        allAhead(b, G);
        let moved = 0;
        const through: Way[] = [YARD_WAYS[4], YARD_WAYS[5], YARD_WAYS[6]];
        const ways = [...through, ...YARD_WAYS.slice(8, 14), ...through, ...YARD_WAYS.slice(14)];
        sideBySide(a, b, one(ways), {
          each: (step, now) => {
            if (moved < 6 && step % (shape.gentle ? 23 : 3) === 0) { // (each move starts the open search over: it must come to rest, or none would end)
              moved++;
              for (const s of [a, b]) s.phys.setDynamicSolids(moved % 2 ? [bar] : []);
            }
            if (again) workAhead(b.phys, G, now, 9);
          },
        });
        expect(moved, 'the gate moved').toBeGreaterThan(2);
      }
  }, 600_000);
  it('…what lies round it is dropped, nothing else, and then it is what a world with the gate shut has', () => {
    for (const name of ['banditTwo', 'banditWay'] as const) {
      const shape = AHEAD_SHAPES[name], G = ground([shape]), b = side(yard(), shape), shut = side(yard(), shape), bar = gate();
      shut.phys.setDynamicSolids([bar]);
      allAhead(shut, G);
      allAhead(b, G);
      const A = inside(b.planners[0]).store.ahead[0], B = inside(shut.planners[0]).store.ahead[0];
      b.phys.setDynamicSolids([bar]);
      b.planners[0].sync();
      const open = A.state.subarray(0, A.n).filter((s) => s === 0).length;
      expect(open).toBeGreaterThan(0);
      expect(open).toBeLessThan(150);
      const near = A.index(Math.round((GAP.x0 + 1) / GRID.cell), Math.round(GAP.z / GRID.cell));
      expect(A.state[near], 'in the gate').toBe(0);
      const m = meter();
      expect(workAhead(b.phys, G, 1, Infinity)).toBe(true);
      m.off();
      expect(m.n.cells, 'only the dropped ones').toBe(open);
      for (let k = 0; k < A.state.length; k++) {
        same(B.state[k], A.state[k], `state ${k}`);
        if (A.state[k] === 2) for (const f of ['y', 'off', 'top'] as const) same(B[f][k], A[f][k], `${f} ${k}`);
      }
      for (const [known, ...answers] of [['eKnown', 'eOk', 'eFirst'], ['sKnown', 'sOk', 'sFirst']] as const)
        for (let k = 0; k < A[known].length; k++) {
          same(B[known][k], A[known][k], `${known} ${k}`);
          for (const f of answers) same(B[f][k] & B[known][k], A[f][k] & A[known][k], `${f} ${k}`);
        }
    }
  }, 300_000);
  it('a solid set up for good between two questions: the same as without', () => {
    const shape = AHEAD_SHAPES.banditTwo, G = ground([shape]);
    for (const again of [true, false]) {
      const a = side(yard(), shape), b = side(yard(), shape);
      allAhead(b, G);
      sideBySide(a, b, one(YARD_WAYS), {
        each: (step, now) => {
          if (step === 12) for (const s of [a, b]) s.phys.addSolid({ ...gate(), id: 990002 });
          if (again) workAhead(b.phys, G, now, 9);
        },
      });
    }
  }, 300_000);

  it('the count holds, and after the last call there is nothing more to do; nothing in a step whose budget is used up', () => {
    const boxes = [{ x0: -9, z0: -15, x1: 9, z1: 6 }, { x0: 4, z0: 3, x1: 14, z1: 28 }];
    const shapes = [AHEAD_SHAPES.banditTwo, AHEAD_SHAPES.banditWay], G = ground(shapes, boxes);
    const m = meter();
    try {
      const totals: number[] = [];
      for (const count of [1, 7, 40, Infinity]) {
        const s = side(yard(), shapes[0]);
        const start = m.units();
        let calls = 0;
        for (let done = false; !done; calls++) {
          const before = m.units();
          done = workAhead(s.phys, G, calls / 60, count);
          expect(m.units() - before, `call ${calls} of ${count}`).toBeLessThanOrEqual(count + 1e-6);
          if (calls > 100_000) throw Error('it never ends');
        }
        const all = m.units();
        totals.push(Math.round((all - start) * 12));
        s.asks.ground = s.asks.free = 0;
        for (let k = 0; k < 5; k++) expect(workAhead(s.phys, G, calls + k, count)).toBe(true);
        expect([m.units(), s.asks.ground, s.asks.free], 'nothing more').toEqual([all, 0, 0]);
      }
      expect(new Set(totals).size, `the same work in the end: ${totals}`).toBe(1);

      const s = side(yard(), AHEAD_SHAPES.berserkerRoute), p = inside(s.planners[0]);
      p.now = 5;
      expect(p.spend(GRID.stepWork)).toBe(true);
      p.now = null;
      const before = m.units();
      expect(workAhead(s.phys, G, 5, 10)).toBe(false);
      expect(m.units()).toBe(before);
      // (RED IF only the very step is compared: the battles' runner calls it when the time has moved on by one)
      expect(workAhead(s.phys, G, 5 + 1 / 60, 10)).toBe(false);
      expect(m.units(), 'right after it').toBe(before);
      expect(workAhead(s.phys, G, 5 + 2 / 60, 10)).toBe(false);
      expect(m.units(), 'a step later').toBeGreaterThan(before);
    } finally {
      m.off();
    }
  }, 300_000);

  // THE CONTROL: the comparison above sees a wrong value, whichever kind it is
  it('a wrong value in the second store is found out', () => {
    const spoil: [what: string, name: keyof typeof AHEAD_SHAPES, how: (A: AheadStore) => void][] = [
      ['one cell on the first way: no room there', 'banditTwo', (A) => {
        const shape = AHEAD_SHAPES.banditTwo, route = side(yard(), shape).planners[0].path(...YARD_WAYS[0], 1) as Vec3[], mid = route[1];
        const n = A.index(Math.round(mid.x / GRID.cell), Math.round(mid.z / GRID.cell));
        expect(A.state[n]).toBe(2);
        A.state[n] = 1;
      }],
      ['the passages', 'banditTwo', (A) => A.eOk.forEach((v, k) => (A.eOk[k] = v ^ 255))],
      ['the passages to an end as first met', 'banditWay', (A) => A.eFirst.forEach((v, k) => (A.eFirst[k] = v ^ 255))],
      ['the stairs', 'banditTwo', (A) => A.sOk.forEach((v, k) => (A.sOk[k] = v ^ 255))],
      ['a height rounded that is met unrounded', 'banditWay', (A) => A.y.forEach((v, k) => (A.y[k] = Math.fround(v)))],
      ['the mark that there is no second floor', 'banditTwo', (A) => A.state.forEach((v, k) => (A.state[k] = v === NO_UPPER ? 1 : v))],
    ];
    for (const [what, name, how] of spoil) {
      const shape = AHEAD_SHAPES[name], a = side(yard(), shape), b = side(yard(), shape);
      allAhead(b, ground([shape]));
      how(inside(b.planners[0]).store.ahead[0]);
      expect(() => sideBySide(a, b, one(YARD_WAYS)), what).toThrow(/expected/);
    }
  }, 300_000);

  it('the shapes have the numbers of those they stand for; the second look of the King stays out', () => {
    const S = AHEAD_SHAPES;
    for (const s of [S.banditWay, S.banditHigh, S.banditTwo, S.redIndoors, S.redHome]) expect([s.radius, s.height, s.maxDrop]).toEqual([R, H, GRID.maxRise]);
    for (const s of [S.banditHome, S.banditHomeHigh, S.banditHomeTwo]) expect([s.radius, s.height, s.maxDrop]).toEqual([R, H, BANDIT_AI.maxDrop]);
    for (const s of [S.lieutenantWay, S.lieutenantHigh, S.lieutenantTwo]) expect([s.radius, s.height, s.maxDrop]).toEqual([R, LIEUTENANT.height, GRID.maxRise]);
    for (const s of [S.lieutenantHome, S.lieutenantHomeHigh, S.lieutenantHomeTwo]) expect([s.radius, s.height, s.maxDrop]).toEqual([R, LIEUTENANT.height, BANDIT_AI.maxDrop]);
    for (const s of [S.redIndoors, S.redHome]) expect(s.maxWade).toBe(WAY.wade);
    expect([S.king.radius, S.king.height]).toEqual([KING_R, KING_H]);

    const phys = new PhysicsWorld(yard());
    workAhead(phys, ground([S.king], [{ x0: -5, z0: -5, x1: 5, z1: 5 }]), 0, Infinity);
    const king = (footing: boolean) => new GroundPlanner(phys, KING_R, KING_H, BANDIT_KING.walkMaxDrop, BANDIT_KING.pursuit.wadeDepth, GRID.deckAbove, footing);
    expect(inside(king(false)).store.ahead.length).toBe(1);
    expect(inside(king(true)).store.ahead.length).toBe(0);
  });

  it('the garden, 90 x 40 m: its bytes', () => {
    const phys = new PhysicsWorld(yard()), box = { x0: -45, z0: -20, x1: 45, z1: 20 };
    workAhead(phys, ground([AHEAD_SHAPES.banditTwo], [box], 'two'), 0, 1);
    workAhead(phys, ground([AHEAD_SHAPES.banditWay], [box], 'one'), 0, 1);
    expect([aheadBytes(phys, 'two'), aheadBytes(phys, 'one')]).toEqual([61 * 27 * 34, 61 * 27 * 18]);
  });
});

// ---------------------------------------------------------------- the journey's own questions (groundPath.garbage.test.ts; its `footing` planner has nothing worked out ahead)
describe('groundPath: the answers worked out ahead, on the journey', () => {
  const level = buildJourney(1);
  const post = makeBanditKing(level.spawns.enemies.find((e) => e.boss === 'banditKing')!, level, { shuriken: stubShuriken }).debugInfo().post;
  function questions(): { routes: Way[]; ways: Way[] } {
    const ph = new PhysicsWorld(level), routes: Way[] = [], ways: Way[] = [];
    const floor = (x: number, z: number) => ({ x, z, y: ph.terrainHeight(x, z) });
    for (const tag of ['bridge', 'temple-step']) {
      const solids = level.solids.filter((s) => s.tag === tag);
      expect(solids.length).toBeGreaterThan(0);
      for (const { box: { min, max } } of solids.slice(0, 12)) {
        const x = (min.x + max.x) / 2, z = (min.z + max.z) / 2, alongX = max.x - min.x > max.z - min.z;
        routes.push([{ x, y: max.y, z }, floor(x + (alongX ? 0 : 8), z + (alongX ? 8 : 0))]);
      }
    }
    for (const r of level.rivers.slice(0, 10)) {
      const p = r.points[Math.floor(r.points.length / 2)];
      routes.push([floor(p.x, p.y), floor(p.x + 9, p.y + 3)]);
    }
    for (let i = 0; i < 12; i++) {
      const z = post.z + 4 * i;
      for (let x = post.x - 60; x < post.x + 60; x += 2)
        if (ph.terrain.slopeDeg(x, z) > 40) {
          routes.push([floor(x, z), floor(x + 6, z + 6)]);
          break;
        }
    }
    for (const { points } of level.paths ?? [])
      for (let i = 0; i < points.length; i++) {
        const a = points[i];
        for (let j = i + 1; j < points.length; j++) {
          const b = points[j], d = Math.hypot(a.x - b.x, a.z - b.z);
          if (d < 10) continue;
          if (d < 25) ways.push([{ x: a.x + 0.13, y: a.y, z: a.z - 0.17 }, b]);
          break;
        }
      }
    return { routes, ways: ways.map((_, i) => ways[(i * 137) % ways.length]) };
  }
  const COLD = 32; // questions between two cold starts, so that near ones do not all end in one step
  /** Ask a plain planner: the questions up to the 300th that took more than one step, and the ground each of them read. */
  function scout(shape: AheadShape, all: Way[], cold?: number): { asked: Way[]; boxes: AheadBox[] } {
    const s = side(level, shape), p = s.planners[0], boxes: AheadBox[] = [];
    let step = 0, multi = 0, n = 0;
    for (; n < all.length && multi < 300; n++) {
      if (cold && n && n % cold === 0) cool(p);
      s.read = nothingRead();
      const start = step;
      let r: PathResult = PENDING;
      while (r === PENDING) {
        r = p.path(...all[n], 1, ++step / 60);
        s.log.length = 0;
        if (step - start > 10000) throw Error('stalled');
      }
      if (step - start > 1 && Array.isArray(r)) multi++;
      const { i0, i1, j0, j1 } = s.read, c = GRID.cell;
      if (i0 <= i1) boxes.push({ x0: i0 * c, x1: i1 * c, z0: j0 * c, z1: j1 * c });
    }
    return { asked: all.slice(0, n), boxes };
  }

  for (const name of ['banditTwo', 'banditWay'] as const)
    it(`${name}: the same ways, steps and charges; with all of it ahead nothing is left to a search`, () => {
      const shape = AHEAD_SHAPES[name], Q = questions(), cold = name === 'banditWay' ? COLD : undefined;
      const { asked, boxes } = scout(shape, name === 'banditTwo' ? Q.routes : Q.ways, cold);
      const G = ground([shape], boxes, 'the questions'), a = side(level, shape), b = side(level, shape), units = allAhead(b, G);
      const got = sideBySide(a, b, one(asked), { cold });
      expect(b.worked, 'worked out inside a search').toEqual(NONE);
      expect(a.worked.cells).toBeGreaterThan(0);
      expect(a.worked.passages).toBeGreaterThan(0);
      console.log({ name, questions: asked.length, units: Math.ceil(units), bytes: aheadBytes(b.phys, G.name), steps: got.steps, found: got.found, dearestWithout: got.dearA, dearestWith: got.dearB, workedWithout: a.worked });
      const half = side(level, shape);
      someAhead(half, G, units / 2);
      sideBySide(side(level, shape), half, one(asked), { cold });
      sideBySide(side(level, shape), side(level, shape), one(asked), { cold }); // (nothing ahead)
    }, 900_000);

  it("the King's warming, which goes by a list of the rivers near: the same store with and without", () => {
    const shape = AHEAD_SHAPES.king, r = KING_AI.warmRadius + GRID.cell;
    const a = side(level, shape), b = side(level, shape);
    allAhead(b, ground([shape], [{ x0: post.x - r, z0: post.z - r, x1: post.x + r, z1: post.z + r }], 'the camp'));
    for (let done = false; !done; ) {
      done = a.planners[0].warm(post, KING_AI.warmRadius, KING_AI.warmBudget);
      same(done, b.planners[0].warm(post, KING_AI.warmRadius, KING_AI.warmBudget), 'done');
      same(a.planners[0].stats().sampled, b.planners[0].stats().sampled, 'sampled');
    }
    sameGrid(a.planners[0], b.planners[0]);
    expect(b.worked.cells).toBe(0);
    expect(a.worked.cells).toBeGreaterThan(0);
  }, 300_000);
});
