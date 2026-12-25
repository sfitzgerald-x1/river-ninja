// PAST MATES WHO STAND ON A RAISED WALK (bandit.ts, caught and pastMates). He used to mind the nearest mate alone: between two who stood a metre apart that was now the one, now the
// other, and he turned from side to side on the spot for good. Every row prints its figures, and beside them those with BANDIT_TEST.past off.
import { afterEach, describe, expect, it } from 'vitest';
import type { Actor, NinjaClass, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { type Box3, box3, distXZ, type Vec3 } from '../../core/math';
import { BANDIT_TEST, type BanditActor } from './bandit';
import { at, flatLevel, setupReal, solid, spawn } from './testkit';

type Held = Actor & { vel: Vec3; health: { hp: number; max: number; invuln: number } };
type Spot = readonly [x: number, z: number];
/** What these rows set and read inside him. */
interface Inside {
  way: unknown;
  wayRefused: unknown;
  gain: unknown;
  rng: unknown;
  aside: { side: number };
  dropWay(): void;
  standsHigh(c: unknown, at: Vec3): boolean;
  firstMap(c: unknown, high: boolean): { sync(): number };
  twoMap(c: unknown): { sync(): number };
}
const inside = (b: BanditActor) => b as unknown as Inside;
const show = (t: number) => (t === Infinity ? 'never' : `${t.toFixed(2)} s`);

afterEach(() => void (BANDIT_TEST.past = true));

// ---------------------------------------------------------------- the walks: 4 m wide, rails 0.7 m high inside every edge, open ground 3.25 m under them
const LOW = 3.6, THICK = 0.35, HALF = 2, RAIL = { high: 0.7, thick: 0.2 }, Y = LOW + 0.001, END = 14;
const railed = (b: Box3): Solid => ({ ...solid(b, 'wood', 'rail'), slideTop: true });
const deck = (x0: number, z0: number, x1: number, z1: number) => solid(box3(x0, LOW - THICK, z0, x1, LOW, z1), 'wood');
const rail = (x0: number, z0: number, x1: number, z1: number) => railed(box3(x0, LOW, z0, x1, LOW + RAIL.high, z1));
const IN = HALF - RAIL.thick;
interface Walk { solids: Solid[]; line: Spot[]; he: Vec3 }
/** Along x, the player at its far end. */
const STRAIGHT: Walk = {
  solids: [deck(-END, -HALF, END, HALF), rail(-END, -HALF, END, -IN), rail(-END, IN, END, HALF), rail(-END, -IN, -END + RAIL.thick, IN), rail(END - RAIL.thick, -IN, END, IN)],
  line: Array.from({ length: 16 }, (_, k): Spot => [-10.5 + 1.5 * k, 0]),
  he: at(13, Y, 0),
};
/** Along x to the corner round (0, 0), then along z. */
const CORNER: Walk = {
  solids: [
    deck(-END, -HALF, HALF, HALF),
    deck(-HALF, HALF, HALF, END),
    rail(-END, -HALF, HALF, -IN),
    rail(IN, -IN, HALF, END),
    rail(-END, IN, -IN, HALF),
    rail(-HALF, HALF, -IN, END),
    rail(-END, -IN, -END + RAIL.thick, IN),
    rail(-IN, END - RAIL.thick, IN, END),
  ],
  line: [...Array.from({ length: 8 }, (_, k): Spot => [-10.5 + 1.5 * k, 0]), ...Array.from({ length: 8 }, (_, k): Spot => [0, 1.5 * (k + 1)])],
  he: at(0, Y, 13),
};

// ---------------------------------------------------------------- a play
const START: Spot = [-4.5, 0];
interface Man { b: BanditActor; through: number; at: Vec3; walked: number; sides: number }
interface Play { men: Man[]; rows: string[]; queries: number; low: number; onWay: number }

/** `men` at their places, each with his way along the walk's middle; `mates` stand and never move. `past`: when is he through? */
function play(on: boolean, walk: Walk, men: readonly Spot[], mates: readonly Spot[], secs: number, past: (p: Vec3) => boolean, each: (m: Man, t: number, moved: number) => void = () => {}, cls: NinjaClass = 'archer'): Play {
  BANDIT_TEST.past = on;
  const he = walk.he;
  const w = setupReal([...men.map((p, i) => spawn(900 + i, at(p[0], Y, p[1]), Math.PI / 2)), ...mates.map((p, i) => spawn(950 + i, at(p[0], Y, p[1]), Math.PI / 2, {}, cls))], he, flatLevel(walk.solids), 0, { autoRespawn: false });
  const player = w.player as unknown as Held;
  const bs = w.bandits().filter((b) => b.id < 950);
  expect(bs.length).toBe(men.length);
  let n = 0;
  const step = () => {
    Object.assign(player.pos, he);
    Object.assign(player.vel, at(0, 0, 0));
    player.health.hp = player.health.max;
    player.health.invuln = 5;
    if (n++ % 30 === 0) for (const b of bs) b.relay(w.ctx(), { ...he }, w.sim.time);
    w.step();
  };
  step();
  const standing = w.enemies.filter((a) => a.id >= 950);
  expect(standing.length).toBe(mates.length);
  for (const [i, a] of standing.entries()) {
    Object.assign(a.pos, at(mates[i][0], Y, mates[i][1]));
    Object.assign(a.vel, at(0, 0, 0));
    (a as { update: Actor['update'] }).update = () => {};
  }
  const put = () => {
    for (const [i, b] of bs.entries()) {
      Object.assign(b.pos, at(men[i][0], Y, men[i][1]));
      Object.assign(b.vel, at(0, 0, 0));
    }
  };
  for (const b of bs) b.notice(w.ctx(), { ...he }, 'group');
  // (a second in his place: his alarm is over, and he has looked at what he stands on)
  for (let i = 0; i < 60; i++) {
    step();
    put();
  }
  for (const [i, b] of bs.entries()) {
    const own = inside(b), dir = walk.line.filter((q) => q[1] > 0 || q[0] > men[i][0] + 0.1);
    // (`tight`, as nearly every point of the garden's walk is: only there does he walk by the rule for mates all the time)
    const path = dir.map(([x, z]) => ({ x, y: Y, z, tight: true, rest: 0 }));
    for (let k = path.length - 2; k >= 0; k--) path[k].rest = path[k + 1].rest + distXZ(path[k], path[k + 1]);
    own.dropWay();
    own.wayRefused = own.gain = null;
    const high = own.standsHigh(w.ctx(), he);
    own.way = { at: { ...he }, high, path, i: 0, gen: own.firstMap(w.ctx(), high).sync(), twoGen: own.twoMap(w.ctx()).sync(), best: distXZ(b.pos, path[0]) + path[0].rest, stuck: 0, round: false };
  }
  const out: Play = { men: bs.map((b) => ({ b, through: Infinity, at: { ...b.pos }, walked: 0, sides: 0 })), rows: [], queries: 0, low: Infinity, onWay: 0 };
  const phys = w.sim.physics, ask = phys.groundHeight.bind(phys);
  phys.groundHeight = (...a: Parameters<typeof ask>) => {
    out.queries++;
    return ask(...a);
  };
  const side = new Map<Man, number>();
  for (let i = 1; i <= Math.round(secs * 60); i++) {
    step();
    for (const m of out.men) {
      const moved = distXZ(m.b.pos, m.at);
      m.walked += moved;
      m.at = { ...m.b.pos };
      if (m.through === Infinity && past(m.b.pos)) m.through = i * FIXED_DT;
      const s = inside(m.b).aside.side;
      if (s !== 0 && s !== (side.get(m) ?? s)) m.sides++;
      if (s !== 0) side.set(m, s);
      out.low = Math.min(out.low, m.b.pos.y);
      if (inside(m.b).way) out.onWay++;
      each(m, i * FIXED_DT, moved);
    }
    out.rows.push(JSON.stringify(out.men.map(({ b }) => [b.pos, b.vel, b.yaw, b.debug().action, b.debug().awareness, b.hp(), inside(b).rng])));
  }
  return out;
}
const figures = (p: Play) => `through ${p.men.map((m) => show(m.through)).join(', ')}, sides changed ${p.men.map((m) => m.sides).join(', ')}, lowest feet ${p.low.toFixed(2)} m, ${Math.round((p.queries * 60) / p.rows.length)} ground queries a second`;
const both = (name: string, run: (on: boolean) => Play): { on: Play; off: Play } => {
  const on = run(true), off = run(false);
  console.log(`[past] ${name}: ${figures(on)} | off: ${figures(off)}`);
  return { on, off };
};
const PAIR: Spot[] = [[0, -0.5], [0, 0.5]];

describe('past mates who stand on a raised walk', () => {
  it.each(['archer', 'bandit'] as const)('1. two side by side, 1 m apart, in the middle (%s): past them within 3 s', { timeout: 120_000 }, (cls) => {
    const { on, off } = both(`side by side, ${cls}`, (o) => play(o, STRAIGHT, [START], PAIR, 10, (p) => p.x > 0.7, undefined, cls));
    expect(on.men[0].through).toBeLessThanOrEqual(3);
    expect(on.low).toBeGreaterThan(LOW - 0.1);
    expect(off.men[0].through, 'the control: as it was he is still there after 10 s').toBe(Infinity);
  });

  it('2. one behind the other and half a metre to the side: past them within 3 s', { timeout: 120_000 }, () => {
    const { on, off } = both('one behind the other', (o) => play(o, STRAIGHT, [START], [[0, 0], [1, 0.5]], 10, (p) => p.x > 1.7));
    expect(on.men[0].through).toBeLessThanOrEqual(3);
    expect(on.low).toBeGreaterThan(LOW - 0.1);
    expect(off.men[0].through, 'the control: as it was he is still there after 10 s').toBe(Infinity);
  });

  it('3. three, and 1.5 m free at one rail: past them within 5 s, through that gap', { timeout: 120_000 }, () => {
    // (the last one's side is 1.5 m from the rail)
    const last = IN - 1.5 - 0.35, wall: Spot[] = [[0, last - 1.4], [0, last - 0.7], [0, last]];
    const crossed: number[] = [];
    const { on } = both('a gap at the rail', (o) => {
      let z = NaN;
      const r = play(o, STRAIGHT, [START], wall, 10, (p) => p.x > 0.7, (m) => void (Number.isNaN(z) && m.b.pos.x >= 0 && (z = m.b.pos.z)));
      crossed.push(z);
      return r;
    });
    console.log(`[past] a gap at the rail: he passes them at z = ${crossed[0].toFixed(2)} (the last of them stands at ${last.toFixed(2)}, the rail at ${IN.toFixed(2)}) | off: ${crossed[1].toFixed(2)}`);
    expect(on.men[0].through).toBeLessThanOrEqual(5);
    expect(crossed[0]).toBeGreaterThan(last + 0.6);
    expect(on.low).toBeGreaterThan(LOW - 0.1);
  });

  it('4. the whole width barred: he stands, under 0.2 m walked in 5 s, and stays on the deck', { timeout: 120_000 }, () => {
    const walked: number[] = [];
    const { on } = both('barred', (o) => {
      let from = Infinity, sum = 0;
      // (the 5 s begin when he has come up to them and stands for the first time)
      const r = play(o, STRAIGHT, [START], [[0, -1.2], [0, 0], [0, 1.2]], 8, (p) => p.x > 0.7, (m, t, moved) => {
        if (from === Infinity && m.b.pos.x > -1.2 && moved < 0.001) from = t;
        else if (t > from && t <= from + 5) sum += moved;
        expect(Math.abs(m.b.pos.z)).toBeLessThan(IN);
      });
      walked.push(from === Infinity ? Infinity : sum);
      return r;
    });
    console.log(`[past] barred: walked in 5 s ${walked[0].toFixed(3)} m | off: ${walked[1].toFixed(3)} m`);
    expect(walked[0]).toBeLessThan(0.2);
    expect(on.men[0].through).toBe(Infinity);
    expect(on.low).toBeGreaterThan(LOW - 0.1);
  });

  it.each<{ name: string; mates: Spot[] }>([
    { name: 'one behind the other', mates: [[-0.5, 0], [0.5, 0]] },
    { name: 'side by side', mates: PAIR },
    { name: 'across the corner', mates: [[-0.35, 0.35], [0.35, -0.35]] },
  ])('5. two in a corner of the walk, $name: past them within 5 s', { timeout: 120_000 }, ({ name, mates }) => {
    const { on } = both(`corner, ${name}`, (o) => play(o, CORNER, [START], mates, 10, (p) => p.z > 2.2));
    expect(on.men[0].through).toBeLessThanOrEqual(5);
    expect(on.low).toBeGreaterThan(LOW - 0.1);
  });

  it('6. six one after another past two who stand: all through within 15 s, nobody falls off', { timeout: 120_000 }, () => {
    const six = Array.from({ length: 6 }, (_, k): Spot => [START[0] - 1.2 * k, 0]);
    const { on } = both('six', (o) => play(o, STRAIGHT, six, PAIR, 15, (p) => p.x > 0.7));
    expect(Math.max(...on.men.map((m) => m.through))).toBeLessThanOrEqual(15);
    expect(on.low).toBeGreaterThan(LOW - 0.1);
  });

  it.each(['archer', 'bandit'] as const)('7. one alone in the middle (%s): past him within 3 s', { timeout: 120_000 }, (cls) => {
    const { on, off } = both(`one in the middle, ${cls}`, (o) => play(o, STRAIGHT, [START], [[0, 0]], 10, (p) => p.x > 0.7, undefined, cls));
    expect(on.men[0].through).toBeLessThanOrEqual(3);
    expect(on.low).toBeGreaterThan(LOW - 0.1);
    expect(off.men[0].through, 'the control: as it was he takes longer than that').toBeGreaterThan(3);
  });

  it.each<{ name: string; walk: Walk; mates: Spot[] }>([
    { name: 'nobody', walk: STRAIGHT, mates: [] },
    { name: 'one to the side', walk: STRAIGHT, mates: [[0.4, 0.4]] },
    { name: 'nobody, round the corner', walk: CORNER, mates: [] },
    { name: 'one in the corner', walk: CORNER, mates: [[-0.4, 0.3]] },
  ])('8. $name: step for step as without the rule, and no more ground queries', { timeout: 120_000 }, ({ name, walk, mates }) => {
    const { on, off } = both(name, (o) => play(o, walk, [START], mates, 10, (p) => (walk === CORNER ? p.z > 2.2 : p.x > 1.2)));
    const first = on.rows.findIndex((r, i) => r !== off.rows[i]);
    console.log(`[past] ${name}: first step that differs ${first}; on a way for ${(on.onWay / 60).toFixed(1)} s; ground queries ${on.queries} | off: ${off.queries}`);
    expect(on.onWay, 'he walks a way (else this proves nothing)').toBeGreaterThan(30);
    expect(first).toBe(-1);
    expect(on.queries).toBeLessThanOrEqual(off.queries * 1.1);
  });
});
