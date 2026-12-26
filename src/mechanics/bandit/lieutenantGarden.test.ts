// THE LIEUTENANT ON SPRING's BUILT WALK (seed 1, the garden's switches on): from where he steps out of the gate to a player on the raised walk, before whom he used to raise his guard and stay
// 12 to 16 m off. Only what is public is asked of him: his place, view(), debug(), stats, and the event log. (The same rows on a walk of the test's own: flat ground, no garden round it.)
import { beforeAll, describe, expect, it } from 'vitest';
import type { Actor, EnemySpawn, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { doorTag } from '../../world/journey/palace/gardenDoors';
import { groupStage, placeGardenGroups, type GardenCome } from '../../world/journey/palace/gardenGroups';
import { HALL_FIRST_ON } from '../../world/journey/palace/hallIsFirst';
import { TEMPLE_COURT_ON } from '../../world/journey/palace/templeCourt';
import { TEMPLE_COURT_GROUND_ON } from '../../world/palaceGround';
import { createArcher } from '../archer';
import { createCombatKit } from '../combat';
import type { BanditActor } from './bandit';
import { gentlePlanner, GRID } from './groundPath';
import { createBandit } from './index';
import { isLieutenant, LIEUTENANT, type LieutenantActor } from './lieutenant';
import { at, setupReal, spawn, type WorldOptions } from './testkit';

type Held = Actor & { vel: Vec3; health: { hp: number; max: number; invuln: number } };
const T = 600_000, HIM = 3098;
/** The bars, in s and m. */
const BAR = { under: 4, still: 4, warning: 25 } as const;
const BESIDE = { near: 4, level: 1.2 } as const;
const show = (p: Vec3) => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;
const s1 = (t: number) => (t === Infinity ? 'NEVER' : `${t.toFixed(1)} s`);
const yawTo = (p: Vec3, q: Vec3) => Math.atan2(q.x - p.x, q.z - p.z);

// ---------------------------------------------------------------- the garden, built once
let garden: Level, ph: PhysicsWorld, him: GardenCome, back: GardenCome[];
/** The length of the way on foot from the player to a body (the example rows' measure): null where the map knows none from just there. */
let left: (player: Vec3, body: Vec3) => number | null;

beforeAll(() => {
  const was = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on];
  TEMPLE_COURT_ON.on = TEMPLE_COURT_GROUND_ON.on = HALL_FIRST_ON.on = true;
  try {
    garden = buildJourney(1);
    placeGardenGroups(garden);
  } finally {
    [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = was;
  }
  // (first who comes from where, then the leaves out: the stage is known by them)
  const stage = groupStage(garden)!, all = garden.solids.length;
  him = stage.arrivals[1].find((c) => c.id === HIM)!;
  back = stage.returns[1] ?? [];
  garden.solids = garden.solids.filter((s) => s.tag !== doorTag(1));
  ph = new PhysicsWorld(garden);
  const map = gentlePlanner(new PhysicsWorld(garden), 0.35, LIEUTENANT.height, GRID.maxRise, true, 2, true);
  left = (player, body) => {
    const way = map.path(player, body, 1);
    if (!Array.isArray(way)) return null;
    let l = 0, a = player;
    for (const p of way) {
      l += distXZ(a, p);
      a = p;
    }
    return l;
  };
  console.log(`[garden] ${all - garden.solids.length} leaves out; the lieutenant from ${show(him.from)} to ${show(him.to)}; ${back.length} come back in the refill`);
  expect(all - garden.solids.length, "the gate's leaves").toBe(2);
  expect(him.class).toBe('lieutenant');
}, T);

/** Feet on what lies at x, z, near the height y. */
const on = ([x, y, z]: readonly [number, number, number]): Vec3 => at(x, ph.groundHeight(x, z, y + 0.6).y + 0.001, z);

// ---------------------------------------------------------------- a fight
/** The player held where `step` says, whole; everybody alerted on him, and the bandits told of him every half second, as in the probe. */
function stage(spawns: EnemySpawn[], q: Vec3, opts: WorldOptions = {}) {
  const level: Level = { ...garden, spawns: { ...garden.spawns } }; // (setupReal puts its own people in)
  const w = setupReal(spawns, { ...q }, level, 0, { autoRespawn: false, ...opts });
  const p = w.player as unknown as Held;
  const hold = (to: Vec3): void => {
    Object.assign(p.pos, to);
    Object.assign(p.vel, at(0, 0, 0));
    p.health.hp = p.health.max;
    p.health.invuln = 5;
  };
  hold(q);
  for (const b of w.bandits()) b.notice(w.ctx(), { ...q }, 'group');
  let n = 0;
  const step = (to: Vec3 = q): void => {
    hold(to);
    if (n++ % 30 === 0) for (const b of w.bandits()) b.relay(w.ctx(), { ...to }, w.sim.time);
    w.step();
  };
  const he = w.bandits().find(isLieutenant) as LieutenantActor;
  let seen = 0;
  /** How many warnings of his have begun since this was last asked. */
  const warnings = (): number => {
    let k = 0;
    for (; seen < w.log.length; seen++) if (w.log[seen].type === 'enemyTelegraph' && w.log[seen].p.enemyId === HIM) k++;
    return k;
  };
  return { w, level, he, step, warnings };
}
const lieutenant = (): EnemySpawn => spawn(HIM, { ...him.to }, him.yaw, {}, 'lieutenant');
const beside = (b: BanditActor, q: Vec3): boolean => distXZ(b.pos, q) <= BESIDE.near && Math.abs(b.pos.y - q.y) <= BESIDE.level;
const guards = (he: LieutenantActor): boolean => he.view().guard === 'deflect';

/** His headway: 0.5 m less of the way than ever before, or he makes none. The way is asked every 0.2 s; `busy`: beside the player, or in an attack. */
class Headway {
  still = 0;
  longest = 0;
  /** where he stood in the longest */
  where: Vec3 | null = null;
  /** s until the first of it */
  under = Infinity;
  /** m of the way, as last known */
  now: number | null = null;
  /** how often it was asked, and how often the map knew no way */
  asked = 0;
  none = 0;
  private best = Infinity;
  private n = 0;
  private t = 0;
  step(q: Vec3, he: LieutenantActor, busy: boolean): void {
    this.t += FIXED_DT;
    this.still += FIXED_DT;
    if (this.n++ % 12 === 0) {
      this.asked++;
      const l = (this.now = left(q, he.pos));
      if (l === null) this.none++;
      else if (this.best === Infinity) this.best = l;
      else if (l <= this.best - 0.5) {
        this.best = l;
        this.gains();
      }
    }
    if (busy) this.gains();
    if (this.still > this.longest) {
      this.longest = this.still;
      this.where = { ...he.pos };
    }
  }
  private gains(): void {
    this.still = 0;
    this.under = Math.min(this.under, this.t);
  }
  row(): string {
    return `under way ${s1(this.under)}, longest without headway ${this.longest.toFixed(1)} s${this.where ? ` at ${show(this.where)}` : ''} (way asked ${this.asked} times, none known ${this.none})`;
  }
}
/** The longest time he has stayed within 0.5 m of one place while `when` held without a break. */
class Stands {
  longest = 0;
  where: Vec3 | null = null;
  private t = 0;
  private from: Vec3 | null = null;
  step(p: Vec3, when: boolean): void {
    if (!when || !this.from || distXZ(p, this.from) > 0.5) {
      this.from = when ? { ...p } : null;
      this.t = 0;
      return;
    }
    this.t += FIXED_DT;
    if (this.t > this.longest) {
      this.longest = this.t;
      this.where = { ...p };
    }
  }
  row(): string {
    return `${this.longest.toFixed(1)} s${this.where ? ` at ${show(this.where)}` : ''}`;
  }
}

/** He alone, until his first warning beside the player, or for 25 s. */
function alone(q: Vec3) {
  const s = stage([lieutenant()], q), way = new Headway();
  let there = Infinity, warning = Infinity, guard = Infinity, duel = 0;
  for (let i = 1; i <= BAR.warning * 60 && warning === Infinity; i++) {
    s.step();
    const near = beside(s.he, q), t = i * FIXED_DT;
    if (near) there = Math.min(there, t);
    if (s.warnings() > 0 && near) warning = t;
    // (BESIDE him he takes his guard up for 0.8 to 1.6 s before every first attack, on the lawn as well: that is his fight, not the fault. It is printed, not judged)
    if (guards(s.he)) {
      if (near) duel += FIXED_DT;
      else guard = Math.min(guard, t);
    }
    if (there === Infinity) way.step(q, s.he, false);
  }
  const sieges = s.he.stats.sieges;
  const row = `${way.row()}; beside him ${s1(there)}, first warning beside him ${s1(warning)}; guard raised away from him ${s1(guard)}, sieges ${sieges}, guard up beside him ${duel.toFixed(1)} s; at ${show(s.he.pos)}, ${distXZ(s.he.pos, q).toFixed(1)} m off`;
  return { way, there, warning, guard, sieges, row };
}

// ---------------------------------------------------------------- the rows
const SOUTH: readonly [number, number, number] = [68, 83.6, 870];
const PLACES: { name: string; p: readonly [number, number, number] }[] = [
  { name: 'the lower deck, south arm', p: SOUTH },
  { name: 'the lower deck, north arm', p: [68, 83.6, 887] },
  { name: 'the high stage, under the cherry', p: [72.5, 86.6, 876] },
  { name: 'the head of the near steps to the stage', p: [56.3, 86.6, 877] },
  { name: 'the head of the far steps to the stage', p: [84.8, 86.6, 873] },
  { name: 'the head of the west flight from the lawn', p: [46.8, 83.6, 877.5] },
  { name: 'the head of the south-east flight from the lawn', p: [83.2, 83.6, 869] },
  { name: 'the head of the north-east flight from the lawn', p: [83.2, 83.6, 886] },
];

describe("the lieutenant on spring's built walk", () => {
  it.each(PLACES)('1. $name: under way within 4 s, never 4 s without headway, a warning beside the player within 25 s, no guard raised on the way', ({ name, p }) => {
    const q = on(p);
    expect(Math.abs(q.y - p[1]), `the deck at ${show(q)}`).toBeLessThan(0.1);
    const r = alone(q);
    console.log(`[garden] 1. ${name}, player ${show(q)}: ${r.row}`);
    expect.soft(r.way.under, 'under way').toBeLessThanOrEqual(BAR.under);
    expect.soft(r.way.longest, 'without headway').toBeLessThanOrEqual(BAR.still);
    expect.soft(r.warning, 'a warning beside him').toBeLessThanOrEqual(BAR.warning);
    expect.soft(r.guard, 's until a guard raised away from him').toBe(Infinity);
    expect.soft(r.sieges, 'sieges').toBe(0);
  }, T);

  it('2. a player who hops between the lower deck and the lawn beside it, every 10 s for 60 s: he never stands below the deck, nor with his guard up, for more than 4 s', () => {
    const up = on(SOUTH);
    expect(Math.abs(up.y - SOUTH[1])).toBeLessThan(0.1);
    // (6 m at once would count as a respawn. The deck's edge is at z 868 here: 1.5 m before it, or where there is room nearest to that)
    const spots = [866.5, 866.3, 866.7].flatMap((z) => [68, 67.5, 68.5, 67, 69].map((x) => on([x, him.to.y, z])));
    const down = spots.find((p) => Math.abs(p.y - him.to.y) < 0.2 && Math.hypot(distXZ(p, up), up.y - p.y) < 5.5 && !ph.waterAt(p.x, p.z) && ph.isFree(box3(p.x - 0.35, p.y + 0.3, p.z - 0.35, p.x + 0.35, p.y + 1.75, p.z + 0.35)));
    if (!down) throw new Error(`no room on the lawn beside ${show(up)}: tried ${spots.map(show).join(' ')}`);
    const s = stage([lieutenant()], up), below = new Stands(), guard = new Stands();
    let blows = 0, onDeck = 0;
    for (let i = 0; i < 60 * 60; i++) {
      const high = Math.floor(i / 600) % 2 === 0;
      s.step(high ? up : down);
      const k = s.warnings();
      blows += k;
      if (high) onDeck += k;
      below.step(s.he.pos, high && s.he.pos.y < up.y - 1);
      guard.step(s.he.pos, guards(s.he));
    }
    console.log(`[garden] 2. hopping between ${show(up)} and ${show(down)}: stood below the deck at most ${below.row()}, with his guard up at most ${guard.row()}; warnings ${blows}, ${onDeck} of them with the player on the deck; sieges ${s.he.stats.sieges}`);
    expect.soft(below.longest, 's below the deck').toBeLessThanOrEqual(4);
    expect.soft(guard.longest, 's with his guard up').toBeLessThanOrEqual(4);
  }, T);

  // (to a player on the south arm the six are up long before him, and nobody stands in his way; at the head of a flight they fight on its steps, and he has to get past them)
  it.each([
    { where: 'on the south arm, three on each flight', p: SOUTH, jam: false },
    { where: 'at the head of the south-east flight, all six on it', p: [83.2, 83.6, 869] as const, jam: true },
    { where: 'at the head of the far steps, all six on the flight before them', p: [84.8, 86.6, 873] as const, jam: true },
  ])('3. six bandits on the steps ahead of him and the refill behind him, the player $where: a warning of his beside the player within 25 s, never 4 s without headway', ({ where, p, jam }) => {
    // BY HAND, not by the battle's runner. It cannot play this order: one of the refill comes only if the one he stands for has fallen (gardenWaves.ts `refill.for`), so with these six alive it
    // brings back three bandits, not nine, and it sends six reds with the lieutenant besides.
    const q = on(p), S = 869, N = 886;
    /** Where a body rests on a flight: on the highest tread under its middle and its corners. */
    const rest = (x: number, z: number): Vec3 =>
      at(x, Math.max(...[[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]].map(([i, j]) => ph.groundHeight(x + i * 0.34, z + j * 0.34, SOUTH[1] + 0.5).y)) + 0.01, z);
    // (the south flight and the north one: whose post lies on which side, gardenWaves.ts; 3094 and 3095 run up these two there)
    const six = ([[3094, 85.4, S], [3121, 87.2, S], [3096, 89, S], [3095, 85.4, N], [3120, 87.2, N], [3122, 89, N]] as const).map(([id, x, z], i) => ({ id, pos: jam ? rest(85.2 + 1.6 * Math.floor(i / 2), i % 2 ? S + 0.7 : S - 0.7) : rest(x, z) }));
    for (const m of six) expect(m.pos.y, `${m.id} on the flight at ${show(m.pos)}`).toBeGreaterThan(him.to.y + 0.2);

    // (no check of the bodies: they are put where they are, and what the row asks is another thing)
    const s = stage([lieutenant(), ...six.map((m) => spawn(m.id, m.pos, yawTo(m.pos, q), { fodder: true }))], q, { check: false });
    const { w, he } = s, deps = { shuriken: createCombatKit().shuriken };

    /** s after his entrance: five archers (nobody comes back for the four who are left out, OFF_THE_WALK), then nine bandits, never more than four at once. */
    const DUE: readonly (readonly [secs: number, ids: readonly number[]])[] = ([
      [9, [3132, 3133, 3134]], [12, [3135, 3136, 3137]], [15, [3138, 3139, 3140, 3141]], [22, [3142, 3143, 3144]], [29, [3145, 3146, 3147]], [36, [3148, 3149]],
    ] as [number, number[]][]).map(([secs, ids]) => [secs, ids.filter((id) => back.some((m) => m.id === id))] as const);
    const leads: { man: Actor; path: Vec3[]; legs: number[]; secs: number; t: number }[] = [];
    let came = 0;
    /** An archer is led to her post as the game leads her (game/gardenGroups.ts comeIn: 4.5 m/s, at most 8 s, the last 5 m a leap if it is higher up); a bandit runs from behind the gate by himself. */
    const comesIn = (id: number): void => {
      const c = back.find((m) => m.id === id);
      if (!c) throw new Error(`${id} is not in the refill`);
      const bow = c.class === 'archer', post = { ...c.to };
      const one: EnemySpawn = spawn(id, bow ? post : { ...c.from }, c.yaw, { fodder: true, ...(bow ? { patrol: [{ ...c.to }] } : {}) }, c.class);
      const man = (bow ? createArcher : createBandit)(one, s.level, deps);
      w.sim.add(man);
      man.notice(w.ctx(), { ...q }, 'group');
      came++;
      if (!bow) return;
      const path = [c.from, ...(c.by ?? [])].map((p) => ({ ...p })), last = path[path.length - 1], far = distXZ(last, c.to);
      if (c.to.y - last.y > 1.5 && far > 5) {
        const u = 1 - 5 / far, x = last.x + (c.to.x - last.x) * u, z = last.z + (c.to.z - last.z) * u;
        path.push(at(x, ph.groundHeight(x, z, last.y + 0.6).y, z));
      }
      path.push({ ...c.to });
      const legs = path.slice(1).map((p, i) => Math.hypot(distXZ(path[i], p), p.y - path[i].y));
      Object.assign(man.pos, c.from);
      leads.push({ man, path, legs, secs: Math.min(legs.reduce((a, b) => a + b, 0) / 4.5, 8), t: 0 });
    };
    const lead = (): void => {
      for (const l of leads) {
        if (l.t >= l.secs) continue;
        l.t = Math.min(l.secs, l.t + FIXED_DT);
        let m = (l.t / l.secs) * l.legs.reduce((a, b) => a + b, 0), i = 0;
        while (i < l.legs.length - 1 && m > l.legs[i]) m -= l.legs[i++];
        const a = l.path[i], b = l.path[i + 1], v = Math.min(1, m / Math.max(l.legs[i], 1e-6)), leaps = i === l.legs.length - 1 && b.y - a.y > 1.5;
        Object.assign(l.man.pos, at(a.x + (b.x - a.x) * v, a.y + (b.y - a.y) * v + (leaps ? 8 * v * (1 - v) : 0), a.z + (b.z - a.z) * v));
        Object.assign(l.man.vel, at(0, 0, 0));
      }
    };

    const way = new Headway(), ahead = new Map<number, { all: number; held: number }>();
    let there = Infinity, warning = Infinity, guard = Infinity, blows = 0, due = 0;
    for (let i = 1; i <= 40 * 60; i++) {
      while (due < DUE.length && (i - 1) * FIXED_DT >= DUE[due][0] - 1e-9) for (const id of DUE[due++][1]) comesIn(id);
      lead();
      s.step();
      const near = beside(he, q), t = i * FIXED_DT, k = s.warnings();
      blows += k;
      if (near) there = Math.min(there, t);
      if (guards(he) && !near) guard = Math.min(guard, t);
      // (until his first warning beside the player: after an attack he falls back 4.2 m to leave his men their turn, and that is no way he does not make)
      if (warning < Infinity) continue;
      if (k > 0 && near) warning = t;
      way.step(q, he, near || he.debug().action !== 'none');
      // WHO STANDS AHEAD OF HIM: within 2.5 m, on his level, with less of the way before him. `held`: while he himself has made no headway for half a second
      if (i % 12 !== 1 || near || way.now === null) continue;
      for (const b of w.bandits()) {
        if (b.id === HIM || !b.alive() || distXZ(b.pos, he.pos) > 2.5 || Math.abs(b.pos.y - he.pos.y) > 1.5) continue;
        const l = left(q, b.pos);
        if (l === null || l >= way.now) continue;
        const a = ahead.get(b.id) ?? { all: 0, held: 0 };
        a.all += 0.2;
        if (way.still > 0.5) a.held += 0.2;
        ahead.set(b.id, a);
      }
    }
    const who = [...ahead].sort((a, b) => b[1].all - a[1].all).map(([id, a]) => `${id} ${a.all.toFixed(1)} s (${a.held.toFixed(1)} s of it while he made no headway)`);
    console.log(`[garden] 3. player ${where}: six ahead, ${came} behind him, player ${show(q)}: ${way.row()}; beside him ${s1(there)}, first warning beside him ${s1(warning)}, ${blows} warnings in 40 s; guard raised away from him ${s1(guard)}, sieges ${he.stats.sieges}; at ${show(he.pos)}`);
    console.log(`[garden] 3. ahead of him: ${who.join(', ') || 'nobody'}`);
    console.log(`[garden] 3. the six at the end: ${six.map((m) => { const b = w.bandits().find((x) => x.id === m.id); return `${m.id} ${b ? show(b.pos) : 'gone'}`; }).join(', ')}`);
    expect(came, 'the whole refill').toBe(14);
    expect.soft(warning, 'a warning of his beside him').toBeLessThanOrEqual(BAR.warning);
    expect.soft(way.longest, 'without headway').toBeLessThanOrEqual(BAR.still);
  }, T);

  it('4. the lawn, a control (green before the change too): he comes up and warns', () => {
    const q = on([58, 80, 882.6]);
    expect(Math.abs(q.y - 80), `the lawn at ${show(q)}`).toBeLessThan(0.1);
    const r = alone(q);
    console.log(`[garden] 4. the lawn, player ${show(q)}: ${r.row}`);
    expect.soft(r.there, 'beside him').toBeLessThanOrEqual(BAR.warning);
    expect.soft(r.warning, 'a warning beside him').toBeLessThanOrEqual(BAR.warning);
  }, T);
});
