// THE BANDIT KING'S WAYS WORKED OUT WHILE HE WAITS (king.ts, `warmGrids`): first the cells round his post, as before, then what a search asks between them (groundPath.ts,
// `workAhead`), KING_AI.aheadBudget units a step, and nothing of it once he is up. It may cost him less, and must not change what he does: two worlds side by side, one with
// everything ready, one with only the cells. (That a search finds and pays the same is groundPathAhead.test.ts; here it is the King.)
import { afterEach, describe, expect, it } from 'vitest';
import type { EnemySpawn, Level, SimContext } from '../../core/contract';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { makeHit } from '../shared/damage';
import { BANDIT_KING } from '../shared/tuning';
import { BANDIT_AI, H, R } from './bandit';
import { type AheadGround, GRID, GroundPlanner, workAhead } from './groundPath';
import { type BanditKing, KING_AI, KING_H, KING_R } from './king';
import { setupReal } from './kingkit';

const T = 900_000;
/** Steps within which all of it has to be ready (a minute and a half). */
const LONGEST = 5400;
const RINGS = KING_AI.aheadRings.length;
type P3 = readonly [number, number, number];

// ---------------------------------------------------------------- what is looked at inside
interface AheadStore {
  n: number; phase: number; y: Float64Array; off: Uint8Array; state: Uint8Array; top: Uint8Array;
  eKnown: Uint8Array; eOk: Uint8Array; eFirst: Uint8Array; sKnown: Uint8Array; sOk: Uint8Array; sFirst: Uint8Array;
  index(i: number, j: number): number;
}
type Any = (...a: unknown[]) => unknown;
interface Planner { store: { ahead: AheadStore[] }; sampleCell: Any }
interface Inside {
  warmed: boolean;
  planner: GroundPlanner | null;
  henchPlanner: GroundPlanner | null;
  aheadGrounds: readonly AheadGround[];
  canReach(ctx: SimContext, at: Vec3): boolean | null;
}
const inside = (k: BanditKing): Inside => k as unknown as Inside;
const aheadOf = (p: GroundPlanner | null): AheadStore[] => (p ? (p as unknown as Planner).store.ahead : []);
/** Everything is ready, for him and for his men. */
const ready = (k: BanditKing): boolean => {
  const { warmed, planner, henchPlanner } = inside(k);
  return warmed && [planner, henchPlanner].every((p) => aheadOf(p).length === RINGS && aheadOf(p).every((a) => a.phase === 2));
};

const BUDGET: number = KING_AI.aheadBudget;
/** 0: `workAhead` does nothing at all, and he has only his cells. */
const budget = (units: number): void => {
  (KING_AI as { aheadBudget: number }).aheadBudget = units;
};
let stop: (() => void) | null = null;
afterEach(() => {
  budget(BUDGET);
  stop?.();
  stop = null;
});

/** Every `warm` and every working `workAhead`, and what was worked out in them, counted where the work is done (a cell 1, six stairs or twelve passages 1: `workAhead`). */
function watch() {
  const proto = GroundPlanner.prototype as unknown as Record<'warm' | 'workOn' | 'sampleCell' | 'sampleUpper' | 'climbEnd' | 'probeLeg', Any>;
  const { warm, workOn, sampleCell, sampleUpper, climbEnd, probeLeg } = proto;
  const n = { warms: 0, warmCells: 0, aheads: 0, cells: 0, stairs: 0, probes: 0 };
  let at: 'warm' | 'ahead' | null = null, sampling = false; // (a cell's own look for a stair is part of the cell)
  const within = (what: 'warm' | 'ahead', f: Any): Any =>
    function (this: unknown, ...a: unknown[]) {
      if (what === 'warm') n.warms++;
      else n.aheads++;
      at = what;
      try {
        return f.apply(this, a);
      } finally {
        at = null;
      }
    };
  const sampler = (f: Any): Any =>
    function (this: unknown, ...a: unknown[]) {
      if (at === 'warm') n.warmCells++;
      else if (at === 'ahead') n.cells++;
      sampling = true;
      try {
        return f.apply(this, a);
      } finally {
        sampling = false;
      }
    };
  const leg = (kind: 'stairs' | 'probes', f: Any): Any =>
    function (this: unknown, ...a: unknown[]) {
      if (at === 'ahead' && !sampling) n[kind]++;
      return f.apply(this, a);
    };
  Object.assign(proto, {
    warm: within('warm', warm), workOn: within('ahead', workOn), sampleCell: sampler(sampleCell), sampleUpper: sampler(sampleUpper), climbEnd: leg('stairs', climbEnd), probeLeg: leg('probes', probeLeg),
  });
  stop = () => void Object.assign(proto, { warm, workOn, sampleCell, sampleUpper, climbEnd, probeLeg });
  /** What one step did. */
  return (step: () => void) => {
    Object.assign(n, { warms: 0, warmCells: 0, aheads: 0, cells: 0, stairs: 0, probes: 0 });
    step();
    return { ...n, units: n.cells + n.stairs / 6 + n.probes / 12 };
  };
}

// ---------------------------------------------------------------- his real fort
let built: { level: Level; king: EnemySpawn; start: Vec3 } | null = null;
/** The journey, built once, the King's own spawn in it and the player's (each world puts its enemies in the level's place). */
const journey = () => {
  if (!built) {
    const level = buildJourney(1);
    built = { level, king: structuredClone(level.spawns.enemies.find((e) => e.boss === 'banditKing')!), start: { ...level.spawns.player } };
  }
  return built;
};
/** He and his men at their posts, the player where the journey begins: nobody has seen him. */
function waiting() {
  const { level, king, start } = journey();
  const w = setupReal([structuredClone(king)], { ...start }, level, 0, { check: false, autoRespawn: false });
  const k = w.king(), ph = w.sim.physics;
  const on = ([x, y, z]: P3): Vec3 => ({ x, y: ph.groundHeight(x, z, y + 0.4).y + 0.001, z });
  /** Hold the player at `at`, whole. */
  const hold = (at: Vec3): void => {
    Object.assign(w.player.pos, at);
    Object.assign(w.player.vel, { x: 0, y: 0, z: 0 });
    w.player.health.hp = w.player.health.max;
  };
  return { w, k, ph, on, hold };
}
/** A place on his court's floor, 10 m from his post, on the middle of a cell, and a bar 6 m high across it (higher than any floor his planner looks for). */
const BAR_AT = { x: -6, z: -136.5 };
const bar = (floor: number, { x, z } = BAR_AT) => ({ id: 990001, box: box3(x - 2, floor - 1, z - 0.2, x + 2, floor + 6, z + 0.2), material: 'wood' as const, tag: 'gate' });

describe('the Bandit King at his post: what is worked out ahead, and when', () => {
  // RED: if `workAhead` is not called, or in the step of a `warm`; if more or fewer units a step are asked for; if his men's come before his own; if a shape's numbers are not
  // those of his planner or of `henchPlanner` (then it has a store of its own, and theirs has nothing ahead); if it never ends, or goes on when all is done.
  it(`the cells first, then the rest, ${BUDGET} units a step, his own before his men's, never both in one step; and it ends`, () => {
    const measure = watch(), { w, k } = waiting(), his = inside(k);
    let steps = 0, warms = 0, most = 0, units = 0;
    const used: number[] = [], rings: number[] = [];
    for (; !ready(k); steps++) {
      expect(steps, 'steps until all is ready').toBeLessThan(LONGEST);
      const wasWarmed = his.warmed, n = measure(() => w.step());
      expect(n.warms > 0 && n.aheads > 0, `step ${steps}: both`).toBe(false);
      expect(n.aheads > 0, `step ${steps}: ahead, once the cells are done`).toBe(wasWarmed);
      expect(n.warmCells, `step ${steps}: cells`).toBeLessThanOrEqual(2 * KING_AI.warmBudget); // (in one step his own disc ends and his men's begins)
      expect(n.units, `step ${steps}: units`).toBeLessThanOrEqual(BUDGET + 1e-6);
      const own = aheadOf(his.planner), theirs = aheadOf(his.henchPlanner);
      theirs.forEach((_, q) => expect(own[q].phase, `step ${steps}, ring ${q}: his own is done when his men's begins`).toBe(2));
      own.slice(1).forEach((_, q) => expect(theirs[q]?.phase, `step ${steps}: ring ${q} is done when the next begins`).toBe(2));
      if (theirs[rings.length]?.phase === 2) rings.push(steps + 1);
      if (n.warms) warms++;
      if (n.aheads) used.push(n.units);
      most = Math.max(most, n.units);
      units += n.units;
    }
    console.log(`[king ahead] ${warms} steps of cells, then ${used.length} steps, ${units.toFixed(0)} units, ${most.toFixed(1)} at most: all ready after ${(steps / 60).toFixed(1)} s, the rings after ${rings.map((n) => (n / 60).toFixed(1)).join(', ')} s`);
    expect(k.currentState()).toBe('dormant');
    expect(warms).toBeGreaterThan(30);
    expect([aheadOf(his.planner).length, aheadOf(his.henchPlanner).length], 'both planners fetch from it').toEqual([RINGS, RINGS]);
    // (the last cell or leg of a step may not fit in any more: 1 unit. A step may also end early over places passed by, and the last one does)
    expect(used.filter((u) => u > BUDGET - 1).length, 'steps that used all of it').toBeGreaterThan(used.length * 0.9);
    // the whole square, to its corners
    const { post } = k.debugInfo(), A = aheadOf(his.planner)[RINGS - 1], r = KING_AI.warmRadius - GRID.cell;
    expect(KING_AI.aheadRings[RINGS - 1], 'as far as his cells').toBe(KING_AI.warmRadius);
    for (const [sx, sz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
      const n = A.index(Math.round((post.x + sx * r) / GRID.cell), Math.round((post.z + sz * r) / GRID.cell));
      expect(n, `corner ${sx}, ${sz}`).toBeGreaterThanOrEqual(0);
      expect(A.state[n], `corner ${sx}, ${sz}`).not.toBe(0);
    }
    for (let i = 0; i < 120; i++) {
      const n = measure(() => w.step());
      expect([n.warms, n.aheads, n.units], 'nothing more').toEqual([0, 0, 0]);
    }
    expect(k.currentState()).toBe('dormant');
  }, T);

  // RED: if warmGrids is also called when he is not 'dormant' (in the fight, on his way home), or if it does not go on when he is back at his post.
  it('engaged before it is finished: not one more unit, also when a gate moves, and the fight goes on; nor on his way home; at his post again it goes on', () => {
    const measure = watch(), { w, k, ph, on, hold } = waiting();
    for (let steps = 0, begun = 0; begun < 20; steps++) {
      expect(steps).toBeLessThan(LONGEST);
      if (measure(() => w.step()).units > 0) begun++;
    }
    const at = on([-8, 6, -140]), from = { ...k.pos };
    hold(at);
    k.notice(w.ctx(), { ...at }, 'boss');
    expect(k.engaged).toBe(true);
    let tells = 0, telling = false, off = 0;
    for (let i = 0; i < 12 * 60; i++) {
      if (i === 6 * 60) ph.setDynamicSolids([...ph.dynamicSolids(), bar(from.y, { x: 8, z: -151.5 })]);
      hold(at);
      const n = measure(() => w.step());
      expect([n.warms, n.aheads], `step ${i} of the fight`).toEqual([0, 0]);
      const tell = k.view().telegraph !== undefined;
      if (tell && !telling) tells++;
      telling = tell;
      off = Math.max(off, distXZ(from, k.pos));
    }
    expect(ready(k), 'it was not finished').toBe(false);
    expect(k.engaged).toBe(true);
    expect(tells, 'attacks he begins').toBeGreaterThan(1);
    expect(off, 'm from his post').toBeGreaterThan(3);
    // the player falls: he walks home
    w.player.health.hp = 0;
    let home = 0;
    for (let i = 0; k.currentState() !== 'dormant'; i++) {
      expect(i, 'steps until he is home').toBeLessThan((KING_AI.returnCap + 5) * 60);
      const n = measure(() => w.step());
      expect([n.warms, n.aheads], `step ${i} of his way home`).toEqual([0, 0]);
      if (k.currentState() === 'return') home++;
    }
    expect(home, 'steps on his way home').toBeGreaterThan(10);
    expect(measure(() => w.step()).units, 'at his post again').toBeGreaterThan(0);
  }, T);

  // RED: if a dead King's update gets as far as warmGrids.
  it('dead before it is finished: not one more unit', () => {
    const measure = watch(), { w, k } = waiting();
    for (let steps = 0, begun = 0; begun < 20; steps++) {
      expect(steps).toBeLessThan(LONGEST);
      if (measure(() => w.step()).units > 0) begun++;
    }
    k.receiveHit(makeHit(w.player, k, { kind: 'swipe', damage: 1e6, knockback: 0 }), w.ctx());
    expect(k.currentState()).toBe('dead');
    for (let i = 0; i < 120; i++) {
      const n = measure(() => w.step());
      expect([n.warms, n.aheads], `step ${i}`).toEqual([0, 0]);
    }
  }, T);

  // RED: if `warmed`, or a flag of one's own, ends it for good; if what the gate touched is not worked out anew (the comparison with a world that had the bar from the start).
  it('a gate moves while he waits: what it touched is worked out again, a few units a step, and is what a world with the gate there has', () => {
    const measure = watch(), { w, k, ph } = waiting(), his = inside(k), floor = k.debugInfo().post.y;
    for (let steps = 0; !ready(k); steps++) {
      expect(steps).toBeLessThan(LONGEST);
      w.step();
    }
    const A = aheadOf(his.planner)[0], place = A.index(Math.round(BAR_AT.x / GRID.cell), Math.round(BAR_AT.z / GRID.cell));
    const was = [...ph.dynamicSolids()];
    /** Move it, and wait until all is ready again. */
    const moved = (list: typeof was): { cells: number; steps: number } => {
      ph.setDynamicSolids(list);
      const got = { cells: 0, steps: 0 };
      for (let idle = false; !idle; got.steps++) {
        expect(got.steps).toBeLessThan(LONGEST);
        const n = measure(() => w.step());
        expect(n.warms, 'his cells are not warmed again').toBe(0);
        expect(n.units).toBeLessThanOrEqual(BUDGET + 1e-6);
        got.cells += n.cells;
        idle = n.aheads === 0;
        if (got.steps === 0) expect(n.aheads, 'he begins in the first step').toBeGreaterThan(0);
      }
      expect(ready(k)).toBe(true);
      expect(his.warmed, '`warmed` stays').toBe(true);
      expect(k.currentState()).toBe('dormant');
      return got;
    };
    expect(A.state[place], 'room for him there').toBe(2);
    const shut = moved([...was, bar(floor)]);
    expect(A.state[place], 'none with the bar there').toBe(1);
    expect(shut.cells, 'cells, for him and his men').toBeGreaterThan(0);
    expect(shut.cells, 'only those round the bar').toBeLessThan(300);

    const fresh = new PhysicsWorld(journey().level);
    fresh.setDynamicSolids([...ph.dynamicSolids()]);
    for (const ring of his.aheadGrounds) expect(workAhead(fresh, ring, 0, Infinity)).toBe(true);
    const theirs = [
      new GroundPlanner(fresh, KING_R, KING_H, BANDIT_KING.walkMaxDrop, BANDIT_KING.pursuit.wadeDepth),
      new GroundPlanner(fresh, R, H, BANDIT_AI.maxDrop),
    ];
    for (const [who, p] of [his.planner, his.henchPlanner].entries()) for (let ring = 0; ring < RINGS; ring++) {
      const a = aheadOf(p)[ring], b = aheadOf(theirs[who])[ring], wrong: string[] = [];
      expect(a.state.length).toBe(b.state.length);
      for (let n = 0; n < a.state.length; n++)
        if (a.state[n] !== b.state[n] || (a.state[n] === 2 && (!Object.is(a.y[n], b.y[n]) || a.off[n] !== b.off[n] || a.top[n] !== b.top[n]))) wrong.push(`cell ${n}`);
      for (const [known, ...answers] of [['eKnown', 'eOk', 'eFirst'], ['sKnown', 'sOk', 'sFirst']] as const)
        for (let n = 0; n < a[known].length; n++) {
          if (a[known][n] !== b[known][n]) wrong.push(`${known} ${n}`);
          for (const f of answers) if ((a[f][n] & a[known][n]) !== (b[f][n] & b[known][n])) wrong.push(`${f} ${n}`);
        }
      expect(wrong.slice(0, 5), who ? 'his men\'s' : 'his own').toEqual([]);
    }

    const open = moved(was);
    expect(A.state[place], 'room again').toBe(2);
    console.log(`[king ahead] a bar in his court: ${shut.cells} cells again, ready after ${shut.steps} steps; taken away: ${open.cells} and ${open.steps}`);
  }, T);
});

// ---------------------------------------------------------------- the fight, side by side
/** One of the two worlds, and what `canReach` asked of it. */
function side(ahead: boolean) {
  const s = { ...waiting(), units: ahead ? BUDGET : 0, asks: 0, all: 0, dearest: 0, unanswered: 0, within: 0, beyond: 0 }, { ph, k } = s;
  const ground = ph.groundHeight.bind(ph), free = ph.isFree.bind(ph), his = inside(k), can = his.canReach.bind(k);
  let asking = false;
  ph.groundHeight = (x, z, fromY, out) => {
    if (asking) s.asks++;
    return ground(x, z, fromY, out);
  };
  ph.isFree = (b) => {
    if (asking) s.asks++;
    return free(b);
  };
  his.canReach = (ctx, at) => {
    asking = true;
    try {
      const r = can(ctx, at);
      if (r === null) s.unanswered++;
      return r;
    } finally {
      asking = false;
    }
  };
  /** From now on: the cells his planner itself has to sample inside `canReach`, within the ground worked out ahead and beyond it. */
  const cells = (): void => {
    const p = his.planner as unknown as Planner, sample = p.sampleCell.bind(p), { post } = k.debugInfo(), r = KING_AI.warmRadius;
    p.sampleCell = (i, j) => {
      const near = Math.abs((i as number) * GRID.cell - post.x) <= r - GRID.cell && Math.abs((j as number) * GRID.cell - post.z) <= r - GRID.cell;
      if (asking) s[near ? 'within' : 'beyond']++;
      return sample(i, j);
    };
  };
  const step = (): void => {
    budget(s.units);
    s.asks = 0;
    s.w.step();
    s.all += s.asks;
    s.dearest = Math.max(s.dearest, s.asks);
  };
  return Object.assign(s, { step, cells });
}
type Side = ReturnType<typeof side>;
/** His place, state and hp, and where his men are. */
const look = ({ k }: Side): unknown[] => [k.pos.x, k.pos.y, k.pos.z, k.currentState(), k.hp(), ...k.henchmenList().flatMap((h) => [h.pos.x, h.pos.y, h.pos.z])];
function same(a: Side, b: Side, where: string): void {
  const x = look(a), y = look(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if (!Object.is(x[i], y[i])) throw Error(`${where}: with everything ready ${x.slice(0, 5).join(', ')}, without ${y.slice(0, 5).join(', ')} (entry ${i})`);
}
/** Both wait until the first has everything ready and the second its cells; then the player is held at one place after the other, `secs` at each. `struck`: a blow on him every second. */
function fight(places: readonly P3[], secs: number, struck: boolean): { a: Side; b: Side; walked: number; begun: number } {
  const a = side(true), b = side(false);
  for (let n = 0; !(ready(a.k) && inside(b.k).warmed); n++) {
    if (n > LONGEST) throw Error('it is never ready');
    a.step();
    b.step();
    same(a, b, `waiting, step ${n}`);
  }
  expect([a.k.currentState(), b.k.currentState()]).toEqual(['dormant', 'dormant']);
  expect([aheadOf(inside(a.k).planner).length, aheadOf(inside(b.k).planner).length, aheadOf(inside(b.k).henchPlanner).length], 'stores ahead: his, and none in the other world').toEqual([RINGS, 0, 0]);
  a.cells();
  b.cells();
  let walked = 0, begun = 0, last = { ...a.k.pos }, telling = false;
  for (let i = 0; i < places.length * secs * 60; i++) {
    const place = places[Math.floor(i / (secs * 60))];
    for (const s of [a, b]) {
      const at = s.on(place);
      s.hold(at);
      if (i % 30 === 0) s.k.notice(s.w.ctx(), at, i ? 'group' : 'boss');
      // (straight to him: whether a sword reaches him from there is not the question)
      if (struck && i % 60 === 30) s.k.receiveHit(makeHit(s.w.player, s.k, { kind: 'swipe', damage: 10, poiseDamage: 8, knockback: 3 }), s.w.ctx());
      s.step();
    }
    same(a, b, `the player at ${place.join(', ')}, step ${i}`);
    walked += distXZ(last, a.k.pos);
    last = { ...a.k.pos };
    const tell = a.k.view().telegraph !== undefined;
    if (tell && !telling) begun++;
    telling = tell;
  }
  expect(a.k.engaged).toBe(true);
  return { a, b, walked, begun };
}

/** Places for the player round his fort (kingStream, kingHeights, kingWade, kingWalled). */
const PLACES = {
  'on the wall in the west': [-21.5, 7.21, -147.5],
  'on the roof in the west': [-23.5, 12.01, -121.5],
  'on the south wall': [-12, 9.5, -154.7],
  'on the tower': [14.5, 15.01, -159.5],
  'in the moat in the west': [-28, 3, -140],
  'in the moat in the south': [-8, 3, -164],
  'on the bank over the stream': [27.5, 6, -127],
  'under the east bridge': [24.5, 3.22, -145.5],
} as const satisfies Record<string, P3>;

describe('the Bandit King in the fight: with everything ready he does the same, for less', () => {
  // RED: if anything fetched is another answer than he would have worked out, or is charged otherwise (a way that comes a step sooner moves him a step sooner); if `workAhead`
  // spends of the searches' budget, or draws on his random numbers.
  it('30 s, the player at six places in turn, a blow on him every second: his place, state and hp the same on every step', () => {
    const P = PLACES, { a, b, walked, begun } = fight([[8, 6, -134], P['on the wall in the west'], P['in the moat in the south'], P['on the tower'], P['under the east bridge'], P['on the south wall']], 5, true);
    console.log(`[king ahead] 30 s: he walks ${walked.toFixed(0)} m, begins ${begun} attacks, ${a.k.hp().toFixed(0)} hp left; ${b.unanswered} steps end without an answer from canReach, which asks ${a.all} questions with everything ready, ${b.all} without`);
    // (something was there to be different)
    expect(walked, 'm').toBeGreaterThan(20);
    expect(begun, 'attacks').toBeGreaterThan(2);
    expect(a.k.hp()).toBeLessThan(a.k.maxHp());
    expect(b.unanswered, 'searches over several steps').toBeGreaterThan(0);
    expect(a.unanswered).toBe(b.unanswered);
    expect(a.all, 'questions in all').toBeLessThan(b.all);
  }, T);

  // RED: if his searches do not fetch what is ready, or the ground is not where he fights; the control, if no place here is a dear one: then the row proves nothing.
  // (`beyond`: cells farther than KING_AI.warmRadius from his post, which nobody has worked out. If it is red with many of those, the ground is too small, not the fetching wrong)
  it('the dearest step of canReach: over 3,000 questions with only the cells, under 3,000 with everything ready', () => {
    const got = Object.entries(PLACES).map(([name, place]) => {
      const { a, b } = fight([place], 8, false);
      console.log(`[king ahead] the player ${name}: the dearest step of canReach ${a.dearest} with everything ready, ${b.dearest} without; cells sampled in it: ${a.within} within, ${a.beyond} beyond, and ${b.within}, ${b.beyond} without`);
      return { name, ready: a.dearest, plain: b.dearest, within: a.within };
    });
    expect(got.filter((g) => g.within > 0), 'a cell of the ground that he had to sample all the same').toEqual([]);
    const dear = got.filter((g) => g.plain > 3000);
    expect(dear.length, 'THE CONTROL: places where a step is dear without it').toBeGreaterThan(0);
    expect(dear.filter((g) => g.ready >= 3000), 'still dear with everything ready').toEqual([]);
  }, T);
});
