// REDS FOLLOW HIM INDOORS (Battle.indoors; the Mechanics Lead, 6cdf4000): through the pagoda's east door, up its stair of 17 steps, out on the balcony, and
// back out after him. THE FIXTURE IS HAND-BUILT, NOT THE REAL HELPER: `courtPagoda.ts` is not in this tree. From the brief: a lower room shut on three sides, a
// door in the east, 17 steps up 4.8 m, a door 2.6 m wide to the balcony, its rail 0.7 m and `slideTop`. Of my own: the ground plan and the tread (0.36 m).
// RED CONTROL: `INDOORS_OFF=1 npx vitest run src/mechanics/enemies/pagodaInside.test.ts` runs rows 1 to 4 without the rule; they are meant to fail then.
// GUARDS: each row names the code that makes it green.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Battle, type EnemySpawn, type Level, type Solid } from '../../core/contract';
import { box3, dist3, distXZ, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { GRID, warmUpSearch } from '../bandit/groundPath';
import { newWayAsker, wayOnFoot, type WayAnswer } from '../shared/wayOnFoot';
import { Battles } from './battle';
import type { NinjaActor } from './index';
import { INDOORS, indoorPlanner, indoorTicket } from './indoorWay';
import { at, flatLevel, setup, solid, spawn, type World } from './testkit';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
const ON = env?.INDOORS_OFF !== '1';
const G = 78;
const SLOW = 120_000;

// ------------------------------------------------------------------------------------------ the pagoda
const FLOOR = 4.8; // m: the upper floor and the balcony
const STAIR = { steps: 17, tread: 0.36, foot: 1.6, z0: -4.2, z1: -2.4 }; // it rises to the west along the north wall
const TOP = STAIR.foot - STAIR.steps * STAIR.tread; // x where the last tread ends
const ROOF = 7.2;
function pagoda(): Solid[] {
  const wood = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Solid => solid(box3(x0, y0, z0, x1, y1, z1), 'wood');
  const rail = (x0: number, z0: number, x1: number, z1: number): Solid => ({ ...wood(x0, FLOOR, z0, x1, FLOOR + 0.7, z1), slideTop: true, tag: 'rail' });
  const steps = Array.from({ length: STAIR.steps }, (_, i) =>
    wood(STAIR.foot - (i + 1) * STAIR.tread, 0, STAIR.z0, STAIR.foot - i * STAIR.tread, ((i + 1) * FLOOR) / STAIR.steps, STAIR.z1));
  return [
    // the walls: west and north through both storeys; south shut below; east with the door (2.4 m wide, 2.6 m high)
    wood(-6.2, 0, -4.5, -5.9, ROOF, 4.5),
    wood(-6.2, 0, -4.5, 5, ROOF, -4.2),
    wood(-6.2, 0, 4.2, 5, FLOOR - 0.2, 4.5),
    wood(4.7, 0, -4.5, 5, ROOF, -1.2),
    wood(4.7, 0, 1.2, 5, ROOF, 4.5),
    wood(4.7, 2.6, -1.2, 5, ROOF, 1.2),
    // the stair, and the wall beside it up to the floor above
    ...steps,
    wood(-5.9, 0, STAIR.z1, STAIR.foot, FLOOR - 0.2, STAIR.z1 + 0.15),
    // the upper floor, open over the stair
    wood(-6.2, FLOOR - 0.2, STAIR.z1, 5, FLOOR, 4.5),
    wood(-6.2, FLOOR - 0.2, -4.5, TOP, FLOOR, STAIR.z1),
    wood(STAIR.foot, FLOOR - 0.2, -4.5, 5, FLOOR, STAIR.z1),
    // `upperDoor`, 2.6 m wide, in the upper storey's south wall
    wood(-6.2, FLOOR, 4.2, -1.3, ROOF, 4.5),
    wood(1.3, FLOOR, 4.2, 5, ROOF, 4.5),
    wood(-6.2, ROOF, -4.5, 5, ROOF + 0.2, 4.5),
    // the balcony and its shut rail
    wood(-6.2, FLOOR - 0.2, 4.5, 5, FLOOR, 7.8),
    rail(-6.2, 7.65, 5, 7.8),
    rail(-6.2, 4.5, -6.05, 7.65),
    rail(4.85, 4.5, 5, 7.65),
  ];
}
const inRoom = (p: Vec3): boolean => p.x > -5.9 && p.x < 4.7 && p.z > -4.2 && p.z < 4.2;
const ROOM = at(-3.5, 0, 1.5);
const BALCONY = at(-3, FLOOR, 6.3);

// ------------------------------------------------------------------------------------------ the fight
type Indoors = boolean | undefined;
/** `indoors` undefined: the field is absent, as in every battle on main. */
function levelOf(solids: Solid[], enemies: EnemySpawn[], indoors: Indoors): Level {
  const battle: Battle = { groupId: G, gap: 0.4, pressing: { max: 3, within: 6 }, ground: [box3(-40, 0, -40, 40, 0, 40)], ...(indoors === undefined ? {} : { indoors }) };
  const l: Level = { ...flatLevel(solids), battles: [battle] };
  l.spawns = { ...l.spawns, enemies };
  return l;
}
const red = (id: number, x: number, z: number): EnemySpawn => spawn(id, at(x, 0, z), Math.atan2(-x, -z), { groupId: G });
const five = (): EnemySpawn[] => [red(7801, 11, 5), red(7802, 11, -6), red(7803, 0, 12), red(7804, -11, 2), red(7805, -10, -7)];
interface Fight { w: World; b: Battles; resets: number }
function begin(solids: Solid[], enemies: EnemySpawn[], indoors: Indoors, he: Vec3): Fight {
  const l = levelOf(solids, enemies, indoors);
  const f: Fight = { w: setup(enemies, he, l), b: new Battles(l), resets: 0 };
  f.w.step();
  for (const n of f.w.ninjas) n.notice(f.w.ctx(), { ...he }, 'group');
  return f;
}
/** `secs` s with the battle's runner; he is at `where(t)` in every step, and stays whole. */
function run(f: Fight, secs: number, where: (t: number) => Vec3, each: (t: number) => void = () => {}): void {
  const { w } = f, t0 = w.sim.time;
  for (let i = 0; i < Math.round(secs / FIXED_DT); i++) {
    w.player.health.hp = w.player.health.max;
    Object.assign(w.player.pos, where(w.sim.time - t0));
    Object.assign(w.player.vel, { x: 0, y: 0, z: 0 });
    w.step();
    f.resets += f.b.step(w.ctx()).reset.length;
    each(w.sim.time - t0);
  }
}
/** Has he a place near the player? (private: who has none holds off, and may stand still) */
const presses = (n: NinjaActor): boolean => (n as unknown as { mayClose: boolean }).mayClose && n.awareness() === 'alert';
const near = (n: NinjaActor, he: Vec3, m: number): boolean => distXZ(n.pos, he) <= m && Math.abs(n.pos.y - he.y) <= 1;

interface Visit {
  /** s until a red stood within 2.5 m of him, and who; Infinity: none did. */
  beside: number;
  who: number;
  /** When that one was in the east door, half way up the stair, in `upperDoor` (his last time there before he was beside him). */
  door: number;
  stair: number;
  upper: number;
  /** Reds inside at once at the most (either storey), and who was ever in. Outside at once at the fewest. */
  most: number;
  entered: number;
  leastOut: number;
  /** The longest a pressing red not yet beside him stood within 1 m, s; the longest without a warning or somebody coming nearer, s. */
  stood: number;
  quiet: number;
  /** Did anybody walk a way of the new rule? */
  walked: boolean;
  resets: number;
}
function visit(he: Vec3, indoors: Indoors, secs = 20): Visit {
  const f = begin(pagoda(), five(), indoors, he), { w } = f;
  const v: Visit = { beside: Infinity, who: 0, door: NaN, stair: NaN, upper: NaN, most: 0, entered: 0, leastOut: Infinity, stood: 0, quiet: 0, walked: false, resets: 0 };
  const been = new Map(w.ninjas.map((n) => [n.id, { door: NaN, stair: NaN, upper: NaN }]));
  const anchor = new Map(w.ninjas.map((n) => [n.id, { p: { ...n.pos }, t: 0 }]));
  const reach = new Map(w.ninjas.map((n) => [n.id, dist3(n.pos, he)]));
  const entered = new Set<number>();
  let lively = 0, told = w.events('enemyTelegraph').length;
  run(f, secs, () => he, (t) => {
    const inside = w.ninjas.filter((n) => inRoom(n.pos)).length;
    for (const n of w.ninjas) {
      const p = n.pos, b = been.get(n.id)!, a = anchor.get(n.id)!;
      if (p.x > 4.4 && p.x < 5.3 && Math.abs(p.z) < 1.2 && p.y < 1) b.door = t;
      if (p.x < 0 && p.x > TOP && p.z < STAIR.z1 && p.y > 1.4 && p.y < 4.6) b.stair = t;
      if (Math.abs(p.x) < 1.3 && p.z > 4 && p.z < 4.7 && p.y > FLOOR - 0.3) b.upper = t;
      if (inRoom(p)) entered.add(n.id);
      if (v.beside === Infinity && near(n, he, 2.5)) Object.assign(v, { beside: t, who: n.id, ...b });
      const full = !inRoom(p) && inside >= INDOORS.maxRouted; // (as many are with him as may be: this one waits outside)
      if (!presses(n) || full || near(n, he, 2.9) || n.debug().action !== 'none' || dist3(p, a.p) > 1) Object.assign(a, { p: { ...p }, t });
      v.stood = Math.max(v.stood, t - a.t);
      const d = dist3(p, he), r = reach.get(n.id)!;
      if (d <= r - 0.3) lively = t;
      if (d <= r - 0.3 || d > r) reach.set(n.id, d);
      if (n.indoorWay(w.sim.time - FIXED_DT) === 'walking') v.walked = true;
    }
    const tells = w.events('enemyTelegraph').length;
    if (tells > told) lively = t;
    told = tells;
    v.quiet = Math.max(v.quiet, t - lively);
    v.most = Math.max(v.most, inside);
    v.leastOut = Math.min(v.leastOut, w.ninjas.length - inside);
  });
  v.entered = entered.size;
  v.resets = f.resets;
  return v;
}
const line = (name: string, v: Visit): void =>
  console.log(`[pagoda] ${name}: beside him ${v.beside.toFixed(2)} s (#${v.who}; door ${v.door.toFixed(2)}, stair ${v.stair.toFixed(2)}, upper door ${v.upper.toFixed(2)}); inside at most ${v.most}, ever ${v.entered}, outside at least ${v.leastOut}; stood ${v.stood.toFixed(2)} s, quiet ${v.quiet.toFixed(2)} s; walked ${v.walked}`);
/** (rows 1 to 3 read the same two fights) */
const done = new Map<string, Visit>();
const seen = (name: 'room' | 'balcony', on: boolean): Visit => {
  const k = `${name}, indoors ${on}`;
  let v = done.get(k);
  if (!v) {
    done.set(k, (v = visit(name === 'room' ? ROOM : BALCONY, on)));
    line(k, v);
  }
  return v;
};

describe('the pagoda, with the rule', () => {
  it('1. he stands in the lower room: a red is beside him within 20 s, two or three come in, the others stay outside', { timeout: SLOW }, () => {
    // GUARDS: goIndoors / askIndoors (stuckSec, the planner), and INDOORS.maxRouted with Battle.pressing for how many
    const v = seen('room', ON);
    expect(v.resets, 'the battle never starts over').toBe(0);
    expect(v.beside).toBeLessThanOrEqual(20);
    expect(v.most).toBeGreaterThanOrEqual(2);
    expect(v.most).toBeLessThanOrEqual(3);
    expect(v.leastOut, 'the rest outside').toBeGreaterThanOrEqual(2);
  });
  it('2. he stands on the balcony, 4.8 m up: a red comes in by the east door, up the stair, out of the upper door, beside him within 20 s', { timeout: SLOW }, () => {
    // GUARDS: indoorPlanner's second floor (GRID.deckTwo, floors 2), and walkIndoors on a stair (straight up it, no hop)
    const v = seen('balcony', ON);
    expect(v.resets).toBe(0);
    expect(v.beside).toBeLessThanOrEqual(20);
    expect(v.door, 'through the east door').toBeGreaterThan(0);
    expect(v.stair, 'then up the stair').toBeGreaterThan(v.door);
    expect(v.upper, 'then out of the upper door').toBeGreaterThan(v.stair);
  });
  it.each(['room', 'balcony'] as const)('3. %s: nobody who presses him stands about on the way, and there is always something going on', { timeout: SLOW }, (name) => {
    // GUARDS: INDOORS.legStall and the question asked again from where he is; noProgress held while the answer is near.
    // (who has no place near him, Battle.pressing, holds off outside and may stand: he is not on the way)
    const v = seen(name, ON);
    expect(v.beside, 'somebody came at all').toBeLessThanOrEqual(20);
    expect(v.stood).toBeLessThanOrEqual(4);
    expect(v.quiet).toBeLessThan(4);
  });
  it('4. he walks out and round to the far side: they come out after him, nobody is shut in for more than 4 s', { timeout: SLOW }, () => {
    // GUARDS: goIndoors has no idea of "in" or "out": an inner wall between them is a wall
    const f = begin(pagoda(), five(), ON, ROOM), { w } = f;
    run(f, 10, () => ROOM);
    const inAtFirst = w.ninjas.filter((n) => inRoom(n.pos)).length;
    expect(inAtFirst, 'some are in with him').toBeGreaterThan(0);
    // (on foot, 7 m/s: a jump of 6 m in one step would be a respawn to them)
    const way = [ROOM, at(3, 0, 0), at(7, 0, 0), at(7, 0, 9.5), at(-10, 0, 9.5), at(-10, 0, 1.5)];
    const walk = (t: number): Vec3 => {
      let left = t * 7;
      for (let i = 1; i < way.length; i++) {
        const d = distXZ(way[i - 1], way[i]);
        if (left < d) return at(way[i - 1].x + ((way[i].x - way[i - 1].x) * left) / d, 0, way[i - 1].z + ((way[i].z - way[i - 1].z) * left) / d);
        left -= d;
      }
      return way[way.length - 1];
    };
    const since = new Map<number, number>();
    let shut = 0, out = NaN;
    run(f, 18, walk, (t) => {
      if (Number.isNaN(out) && w.player.pos.x > 5) out = t;
      if (Number.isNaN(out)) return;
      for (const n of w.ninjas) {
        if (!inRoom(n.pos)) since.delete(n.id);
        else {
          if (!since.has(n.id)) since.set(n.id, t);
          shut = Math.max(shut, t - since.get(n.id)!);
        }
      }
    });
    const nearest = Math.min(...w.ninjas.map((n) => distXZ(n.pos, w.player.pos)));
    console.log(`[pagoda] he leaves after ${out.toFixed(2)} s, ${inAtFirst} were in; longest inside after that ${shut.toFixed(2)} s; ${since.size} in at the end, the nearest ${nearest.toFixed(2)} m from him`);
    expect(f.resets).toBe(0);
    expect(shut).toBeLessThanOrEqual(4);
    expect(since.size, 'nobody inside at the end').toBe(0);
    expect(nearest, 'they are after him').toBeLessThanOrEqual(6);
  });
});

/** Summer's tower: 3.5 m, sheer, no stair. */
const tower = (): Solid[] => [solid(box3(-3, 0, -3, 3, 3.5, 3), 'wood')];
describe("summer's tower: there is no way on foot", () => {
  const he = at(0, 3.5, 0);
  it('5. the question is answered "none", and the reds climb it by the nav graph, with the rule as without', { timeout: SLOW }, () => {
    // GUARDS: 'none' and the open question both fall through to pursue(); a red on his way to a take-off does not ask
    const phys = new PhysicsWorld(flatLevel(tower()));
    const planner = indoorPlanner(phys), asker = newWayAsker();
    let r: WayAnswer = 'unknown', steps = 0;
    for (; r === 'unknown' && steps < 6000; steps++) r = wayOnFoot(asker, planner, at(8, 0, 0), he, steps * FIXED_DT, GRID.stairRise + 0.1);
    console.log(`[pagoda] the tower: ${Array.isArray(r) ? 'a way' : r} after ${steps} steps`);
    expect(r).toBe('none');
    const climb = (indoors: Indoors) => {
      const f = begin(tower(), five(), indoors, he), { w } = f;
      let up = Infinity, walked = false;
      run(f, 20, () => he, (t) => {
        if (up === Infinity && w.ninjas.some((n) => n.pos.y > 3.4 && n.view().grounded)) up = t;
        walked ||= w.ninjas.some((n) => n.indoorWay(w.sim.time - FIXED_DT) === 'walking');
      });
      return { up, walked, climbs: w.climbStarts() };
    };
    const on = climb(true), off = climb(undefined);
    console.log(`[pagoda] the tower: up after ${on.up.toFixed(2)} s with the rule, ${off.up.toFixed(2)} s without; climbs ${on.climbs} and ${off.climbs}`);
    expect(on.walked, 'nobody walks a way that is not there').toBe(false);
    expect(on.up).toBeLessThanOrEqual(20);
    expect(off.up).toBeLessThanOrEqual(20);
  });
});

describe('a battle without the rule', () => {
  /**
   * MAIN'S OWN HASH of this fight. Not known where this was written (nothing could be run there). To pin it: check out main's ninja.ts (6793f6f6), run this
   * row (it fails only on `indoor`, which main has not), and put the printed hash here. Null: only what can be said without main is checked.
   */
  const MAIN = null as string | null;
  it('6. plays step for step the same: absent and false alike, and nothing of the rule is ever begun', { timeout: SLOW }, () => {
    // GUARDS: indoorsOn() is the only thing asked. (A battle of today cannot tell absent from false; that it is MAIN's fight is for the pinned hash)
    const fight = (indoors: Indoors) => {
      const f = begin(pagoda(), five(), indoors, ROOM), { w } = f;
      const num = new Float64Array(1), bits = new Uint32Array(num.buffer);
      let h = 2166136261, touched = false;
      const add = (x: number): void => {
        num[0] = x;
        for (const b of bits) h = Math.imul(h ^ b, 16777619) >>> 0;
      };
      run(f, 15, (t) => (t < 8 ? ROOM : BALCONY), () => {
        for (const n of w.ninjas) {
          for (const x of [n.pos.x, n.pos.y, n.pos.z, n.vel.x, n.vel.y, n.vel.z, n.yaw, n.hp()]) add(x);
          for (const c of `${n.awareness()} ${n.debug().role} ${n.debug().action}`) add(c.charCodeAt(0));
          touched ||= (n as unknown as { indoor: unknown }).indoor !== null;
        }
        add(w.events('enemyTelegraph').length);
      });
      return { hash: h.toString(16), touched };
    };
    const absent = fight(undefined), off = fight(false);
    console.log(`[pagoda] without the rule: hash ${absent.hash}`);
    expect(absent.touched, 'no state of the rule').toBe(false);
    expect(off).toEqual(absent);
    if (MAIN !== null) expect(absent.hash).toBe(MAIN);
  });
});

it('7. what it costs: four reds ask the two-floor planner in the same steps (at most one served per step, under gentle cell budget)', { timeout: SLOW }, () => {
  // GUARDS: indoorTicket (at most 1 asker served per sim step) and `gentle` (new cells sampled per step <= GRID.askCells).
  // Prints wall-clock time for the Mac bar (< 16 ms) without making CI flaky on loaded machines (Lead 8debb7e0).
  warmUpSearch(); // (as the game does while it loads)
  const phys = new PhysicsWorld(flatLevel(pagoda()));
  const askers = [at(9, 0, 5), at(9, 0, -6), at(0, 0, 10), at(-9, 0, 2)].map((from) => ({ from, planner: indoorPlanner(phys), asker: newWayAsker(), answer: 'unknown' as WayAnswer }));
  let longest = 0, steps = 0, maxServed = 0, maxCells = 0, prevSampled = askers[0].planner.sampled();
  for (; steps < 3000 && askers.some((q) => q.answer === 'unknown'); steps++) {
    const now = steps * FIXED_DT;
    const t0 = performance.now();
    let served = 0;
    for (const q of askers) {
      if (q.answer !== 'unknown') continue;
      if (!indoorTicket(phys, q, now)) continue;
      served++;
      q.answer = wayOnFoot(q.asker, q.planner, q.from, BALCONY, now, GRID.stairRise + 0.1);
    }
    longest = Math.max(longest, performance.now() - t0);
    maxServed = Math.max(maxServed, served);
    const nowSampled = askers[0].planner.sampled();
    maxCells = Math.max(maxCells, nowSampled - prevSampled);
    prevSampled = nowSampled;
  }
  console.log(`[pagoda] four askers: all answered after ${steps} steps, max ${maxServed} served/step, max ${maxCells} new cells/step (budget ${GRID.askCells}), longest step ${longest.toFixed(2)} ms`);
  for (const q of askers) expect(Array.isArray(q.answer), `a way from ${q.from.x}, ${q.from.z}`).toBe(true);
  expect(maxServed, 'at most one asker served per step').toBeLessThanOrEqual(1);
  expect(maxCells, 'new cells sampled in one step stay within gentle budget').toBeLessThanOrEqual(GRID.askCells);
});

it('8. the red control: the same two visits with `indoors: false`, printed beside those with it', { timeout: SLOW }, () => {
  // (the rows themselves without the rule: INDOORS_OFF=1. Here only that the rule is really off: whether a red finds the door by chance is main's business)
  for (const name of ['room', 'balcony'] as const) {
    const off = seen(name, false), on = seen(name, true);
    expect(off.walked, `${name}: off`).toBe(false);
    expect(on.walked, `${name}: on`).toBe(true);
  }
  expect(INDOORS.maxRouted).toBe(3);
});

it('under the balcony is not inside: three bystanders cannot keep the first blade out of the upper room', { timeout: SLOW }, () => {
  const he = at(-3, FLOOR, 1);
  const waiting = [red(7802, 0, 6), red(7803, 2, 6), red(7804, -2, 6)];
  const f = begin(pagoda(), [red(7801, 8, 0), ...waiting], true, he);
  f.w.sim.level.battles![0].indoorRooms = [box3(-5.9, -0.1, -4.2, 4.7, FLOOR - 0.2, 4.2), box3(-5.9, FLOOR - 0.2, -4.2, 4.7, ROOF, 4.2)];
  let arrived = Infinity, stalled = 0, most = 0, walked = false;
  const n = f.w.ninjas[0];
  let anchor = { ...n.pos }, atAnchor = 0;
  run(f, 20, () => he, t => {
    waiting.forEach((post, i) => Object.assign(f.w.ninjas[i + 1].pos, post.pos));
    if (near(n, he, 2.5)) arrived = Math.min(arrived, t);
    const stair = n.pos.y > 0.1 && n.pos.y < FLOOR - 0.1 && n.pos.z < STAIR.z1;
    if (!stair || dist3(anchor, n.pos) > 0.5) {
      anchor = { ...n.pos };
      atAnchor = t;
    }
    if (stair) { walked = true; stalled = Math.max(stalled, t - atAnchor); }
    most = Math.max(most, f.w.ninjas.filter(admitted).length);
  });
  expect(arrived).toBeLessThanOrEqual(20);
  expect(walked).toBe(true);
  expect(stalled).toBeLessThanOrEqual(4);
  expect(most).toBeLessThanOrEqual(2);
});

const admitted = (n: NinjaActor) => !!(n as unknown as { admittedRoom?: unknown }).admittedRoom;

it('a full room reserves neither a pressing place nor a nomination for the waiting blade', { timeout: SLOW }, () => {
  const he = at(1, 0, 0);
  const posts = [red(7801, 0, -1), red(7802, 0, 1), red(7803, 4.9, 0)];
  const f = begin(pagoda(), posts, true, he);
  const b = f.w.sim.level.battles![0];
  b.indoorRooms = [box3(-5.9, -0.1, -4.2, 4.7, FLOOR - 0.2, 4.2)];
  const limit = b.pressing!.max - 1; // keeper's place
  const waiting = f.w.ninjas[2];
  const { turn } = (waiting as unknown as { squad: { turn: {
    places: Map<number, unknown>; waiters: Map<number, unknown>; blades: { next: number | null }; holds(id: number): boolean;
  } } }).squad;
  let full = 0, most = 0, reserved = 0;
  run(f, 5, () => he, () => {
    const count = f.w.ninjas.filter(admitted).length;
    most = Math.max(most, count);
    if (count === limit && !admitted(waiting)) {
      full++;
      const id = waiting.id;
      if (presses(waiting) || turn.places.has(id) || turn.waiters.has(id) || turn.blades.next === id || turn.holds(id)) reserved++;
    }
    f.w.ninjas.forEach((n, i) => Object.assign(n.pos, posts[i].pos));
  });
  expect(most).toBe(limit);
  expect(full).toBeGreaterThan(180);
  expect(reserved).toBe(0);
});
