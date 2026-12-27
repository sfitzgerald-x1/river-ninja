// THE BUTCHER OVER THE WHOLE GARDEN (spring's act `roams`): he alone, from where his spring leap sets him down, against a player who stands still far off.
// He does not hide while a way over the ground to that player is still being looked for (berserker.ts `farPending`), and that search goes on however he walks and
// whatever he is told meanwhile (`farAsk`): the level as it ships, the real battle runner with its reminder every BATTLE.tellSec, the player held on his
// spot and made whole every step. Autumn's west wood and winter's gravel lie west of the old court of the temple's gate (x -26): the battle's ground holds him, not that court.
// AND NOTHING OF IT NEARER THAN 40 m: a minute of walls, hiding and a moving player with the near planner alone; and one whose own act does not roam keeps his court.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { FIXED_DT, type Battle, type EnemySpawn, type InputState, type Level, type Solid } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, distXZ, type Box3, type Vec3 } from '../../core/math';
import { bodyBox, PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { buildJourney } from '../../world/ascent/journey';
import { palaceLift } from '../../world/journey/palace/courtData';
import { placeGardenGroups } from '../../world/journey/palace/gardenGroups';
import { GARDEN_PLAN as P } from '../../world/journey/palace/gardenPlan';
import { HALL_FIRST_ON } from '../../world/journey/palace/hallIsFirst';
import { TEMPLE_COURT_ON } from '../../world/journey/palace/templeCourt';
import { TEMPLE_COURT_GROUND_ON } from '../../world/palaceGround';
import { GRID, GroundPlanner, isPartial, PENDING } from '../bandit/groundPath';
import { BATTLE, Battles } from '../enemies/battle';
import { onGround } from '../shared/battle';
import { yawToward } from '../shared/targeting';
import { StubPlayer } from '../shared/testing/stubs';
import { BERSERKER as B, BERSERKER_AI as AI, BerserkerActor } from './index';
import { flat, setup, solid, spawn } from './testkit';

const T = 900_000, ID = 3081;
const steps = (s: number) => Math.round(s / FIXED_DT);

let L: Level, garden: Battle, floor: number;
beforeAll(() => {
  const was = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on];
  [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = [true, true, true];
  try { L = buildJourney(1); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = was; }
  garden = placeGardenGroups(L);
  floor = P.floor + palaceLift(L);
}, T);
afterEach(() => vi.restoreAllMocks());

/** The nearest place to x / z (within 4 m) on the garden's floor and the battle's ground where the Butcher, and so the player, has room to stand. */
function spotNear(ph: PhysicsWorld, x: number, z: number): Vec3 {
  for (let r = 0; r <= 4; r += 0.5)
    for (let k = 0; k < (r ? 16 : 1); k++) {
      const a = (k / 16) * Math.PI * 2, q = { x: x + Math.sin(a) * r, y: 0, z: z + Math.cos(a) * r };
      q.y = ph.groundHeight(q.x, q.z, floor + 1).y;
      if (Math.abs(q.y - floor) > 1 || !onGround(garden.ground!, q.x, q.z)) continue;
      if (ph.isFree(bodyBox({ pos: { ...q, y: q.y + 0.1 }, radius: B.radius + 0.2, height: B.height }))) return q;
    }
  throw new Error(`no room to stand near ${x}, ${z}`);
}

/** The garden with him alone in it. */
function lone(): Level {
  const ph = new PhysicsWorld(L), [x, z] = P.berserkerGate.lands;
  const him: EnemySpawn = { ...L.spawns.enemies.find((e) => e.id === ID)!, pos: { x, y: ph.groundHeight(x, z, floor + 1).y, z } };
  const spring = garden.acts![0];
  return {
    ...L,
    spawns: { ...L.spawns, enemies: [him] },
    battles: [{ groupId: garden.groupId, gap: garden.gap, strip: garden.strip, ground: garden.ground, acts: [{ keeper: ID, mains: [ID], ends: 'all', ground: spring.ground, press: spring.press, roams: spring.roams }] }],
  };
}

interface Priv {
  farPending: boolean;
  farMode: boolean;
  farPlanner: GroundPlanner | null;
  planner: GroundPlanner | null;
  court: Box3 | null;
  go(ctx: unknown, goal: Vec3, ...a: unknown[]): unknown;
  climb: { path: Vec3[] | null } | null;
  takeCover(...a: unknown[]): boolean;
}
interface OpenSearch { gi: number; gj: number }
type Answer = 'pending' | 'none' | 'partial' | 'route';

/** `count`: the world's queries are counted as well; false: nothing hangs on them, and the search's milliseconds are its own. */
function roam(at: (ph: PhysicsWorld) => Vec3, seconds: number, count = true) {
  const level = lone(), sim = new Sim(level), ph = sim.physics, battles = new Battles(level), he = at(ph);
  ph.setDynamicSolids((L.barredGates ?? []).filter((g) => !g.shutsBehind).flatMap((g) => g.bar).map((box, i): Solid => ({ id: -1 - i, box, material: 'wood' })));
  const player = new StubPlayer({ spawn: { ...he } }), b = new BerserkerActor(level.spawns.enemies[0]), his = b as unknown as Priv;
  sim.add(player);
  sim.add(b);

  const out = {
    he, from: { ...b.pos }, start: distXZ(b.pos, he), nearest: Infinity, last: { ...b.pos },
    near: Infinity, warned: Infinity, warnedFrom: Infinity, covered: 0, firstCover: Infinity, coverWhilePending: 0,
    /** his searches over the ground: the first answer and the PENDING steps before it; the dearest step, the searches begun anew and the reminders of them all */
    route: { answer: 'pending' as Answer, pendingSteps: 0, maxMs: 0, maxQueries: 0, restarts: 0, reminders: 0 },
    /** the search for a way up, and its first answer */
    climb: { answer: 'pending' as Answer, asked: 0, pendingSteps: 0, firstAnswer: Infinity, set: false },
  };
  sim.events.on('enemyTelegraph', (e) => {
    if (e.enemyId !== ID || out.warned < Infinity) return;
    out.warned = sim.time;
    out.warnedFrom = distXZ(b.pos, he);
  });

  // HIS COVER, and what was still open as he took it
  const takeCover = his.takeCover.bind(b);
  his.takeCover = (...a) => {
    const pending = his.farPending, took = takeCover(...a);
    if (took) {
      out.covered++;
      out.firstCover = Math.min(out.firstCover, sim.time);
      if (pending) out.coverWhilePending++;
    }
    return took;
  };

  // WHAT THE SEARCH COSTS: the time and the world's queries inside one step of it
  let counting = false, queries = 0;
  const ground = ph.groundHeight.bind(ph), free = ph.isFree.bind(ph);
  if (count) {
    ph.groundHeight = (...a: Parameters<PhysicsWorld['groundHeight']>) => {
      if (counting) queries++;
      return ground(...a);
    };
    ph.isFree = (...a: Parameters<PhysicsWorld['isFree']>) => {
      if (counting) queries++;
      return free(...a);
    };
  }
  const notice = b.notice.bind(b);
  b.notice = (...a: Parameters<BerserkerActor['notice']>) => {
    if (a[2] === 'group' && his.farPending) out.route.reminders++;
    notice(...a);
  };
  /** The search the last call left open, and when that was. */
  let open: { search: OpenSearch; at: number } | null = null;
  const path = GroundPlanner.prototype.path;
  vi.spyOn(GroundPlanner.prototype, 'path').mockImplementation(function (this: GroundPlanner, ...a: Parameters<typeof path>) {
    queries = 0;
    counting = true;
    const t0 = performance.now(), r = path.apply(this, a), ms = performance.now() - t0;
    counting = false;
    const answer: Answer = r === PENDING ? 'pending' : r === null ? 'none' : isPartial(r) ? 'partial' : 'route';
    if (this === his.planner) return r; // (the near one: not what is measured here)
    if (this !== his.farPlanner) {
      // (he is alone, and his only other planner is the one for the way up)
      out.climb.asked++;
      if (out.climb.answer !== 'pending') return r;
      out.climb.answer = answer;
      if (r === PENDING) out.climb.pendingSteps++;
      else out.climb.firstAnswer = sim.time;
      return r;
    }
    const q = out.route;
    q.maxMs = Math.max(q.maxMs, ms);
    q.maxQueries = Math.max(q.maxQueries, queries);
    if (q.answer === 'pending') {
      q.answer = answer;
      if (r === PENDING) q.pendingSteps++;
    }
    // (a search begun anew is another object for the same goal, while the one before it was neither answered nor left alone for GRID.staleAfter)
    const gi = Math.round(a[1].x / GRID.cell), gj = Math.round(a[1].z / GRID.cell);
    const now = r === PENDING ? (this as unknown as { opens: OpenSearch[] }).opens.find((o) => o.gi === gi && o.gj === gj) : undefined;
    if (open && r === PENDING && now !== open.search && open.search.gi === gi && open.search.gj === gj && sim.time - open.at <= GRID.staleAfter) q.restarts++;
    open = now ? { search: now, at: sim.time } : null;
    return r;
  });

  const step = () => {
    player.health.hp = player.health.max;
    Object.assign(player.pos, he);
    Object.assign(player.vel, { x: 0, y: 0, z: 0 });
    const yaw = (player.yaw = yawToward(he, b.pos)), i: InputState = scriptedInput([], [], [], yaw);
    i.cameraPos = { x: he.x - Math.sin(yaw) * 3, y: he.y + 2.2, z: he.z - Math.cos(yaw) * 3 };
    i.fovY = Math.PI / 3;
    i.aspect = 16 / 9;
    sim.step(i, FIXED_DT);
    battles.step(sim.context(i, FIXED_DT));
  };
  step(); // (everybody is placed)
  b.notice(sim.context(scriptedInput(), FIXED_DT), { ...he }, 'boss');
  for (let k = steps(seconds); k > 0 && !(out.near < Infinity && out.warned < Infinity); k--) {
    step();
    const d = distXZ(b.pos, he);
    out.nearest = Math.min(out.nearest, d);
    if (d < 6 && Math.abs(b.pos.y - he.y) < B.leapMaxRise) out.near = Math.min(out.near, sim.time);
    out.climb.set ||= !!his.climb?.path;
  }
  out.last = { ...b.pos };
  expect(player.hp(), 'the player is never down').toBeGreaterThan(0);
  expect(b.alive()).toBe(true);
  return out;
}

const s = (t: number) => (t < Infinity ? `${t.toFixed(1)} s` : 'never');
const xyz = (p: Vec3) => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;
const G = P.gravel;
const PLACES = [
  { name: 'autumn-west', x: -50, z: 836 },
  { name: 'winter-gravel', x: (G.x0 + G.x1) / 2, z: (G.z0 + G.z1) / 2 }, // (the oval's middle)
];

describe('the Butcher comes for a player anywhere in the garden', () => {
  for (const { name, x, z } of PLACES)
    it(`${name}: he comes within 6 m and warns, and hides from nobody he still looks for a way to`, () => {
      const r = roam((ph) => spotNear(ph, x, z), 90), q = r.route;
      console.log(`[roam ${name}] player ${xyz(r.he)}, ${r.start.toFixed(0)} m off: < 6 m ${s(r.near)}, first warning ${s(r.warned)} from ${r.warnedFrom.toFixed(1)} m, coverWhilePending=${r.coverWhilePending}, cover steps=${r.covered} (first ${s(r.firstCover)}), nearest ${r.nearest.toFixed(1)} m, ends at ${xyz(r.last)}`);
      // (the milliseconds from a second run in which no query is counted; a clock is printed, not asserted: the machine is not ours alone)
      if (name === 'autumn-west') {
        vi.restoreAllMocks();
        const bare = roam((ph) => spotNear(ph, x, z), 90, false).route;
        console.log(`[roam phone-cost] ${r.start.toFixed(0)} m: maxMs=${bare.maxMs.toFixed(2)} (unspied; ${q.maxMs.toFixed(2)} with the queries counted), maxQueries=${q.maxQueries} (groundHeight + isFree in one step), pendingSteps=${q.pendingSteps} to the first answer (${q.answer}), reminders meanwhile=${q.reminders} (every ${BATTLE.tellSec} s), restarts: ${q.restarts}`);
        expect(bare.pendingSteps, 'both runs are the same search').toBe(q.pendingSteps);
      }
      expect(r.coverWhilePending, 'steps in cover while the way is still looked for').toBe(0);
      expect(q.restarts, 'neither a reminder nor his own walking begins the search anew').toBe(0);
      expect(q.answer, 'the planner has answered').not.toBe('pending');
      expect(r.near, 'within 6 m').toBeLessThan(Infinity);
      expect(r.warned, 'his first warning').toBeLessThan(Infinity);
      expect(r.warnedFrom, 'he warns there, not from afar').toBeLessThanOrEqual(B.rush.maxRange);
    }, T);

  it("summer-tower: no way leads up to its top, and he takes cover as from any other he cannot reach", () => {
    const top = { x: 92.2, y: 90.5, z: 844.7 };
    const r = roam((ph) => {
      const y = ph.groundHeight(top.x, top.z, top.y + 0.5).y;
      expect(y, "the top's floor").toBeCloseTo(top.y, 1);
      return { ...top, y };
    }, 30), c = r.climb;
    const found = c.set ? 'a way up, and he set out on it' : { pending: 'no answer within 30 s', none: 'null, no way up', partial: 'given up without a proof', route: 'a route he may not take (off his ground)' }[c.answer];
    console.log(`[roam summer-tower] climbPlanner: ${found}; first answer ${s(c.firstAnswer)}, asked ${c.asked} steps, ${c.pendingSteps} PENDING; cover steps=${r.covered} (first ${s(r.firstCover)}), < 6 m ${s(r.near)}, first warning ${s(r.warned)}, ends at ${xyz(r.last)}`);
    expect(c.asked, 'he has asked for a way up').toBeGreaterThan(0);
    expect(c.answer, 'proven: no way up').toBe('none');
    expect(c.set, 'he never sets out on one').toBe(false);
    expect(r.covered, 'steps in cover').toBeGreaterThan(0);
  }, T);
});

describe('nothing of it nearer than 40 m', () => {
  it('a minute of walls, hiding and a moving player: the near planner alone, and the far one is never made', () => {
    // a yard 24 m square (34 m from corner to corner), shut in: nobody in it can have a goal 40 m off
    const wall = (x0: number, z0: number, x1: number, z1: number, top = 8) => solid(x0, 0, z0, x1, top, z1);
    const w = setup([spawn(7100, { x: 9, y: 0, z: -9 }, 0)], { x: -9, y: 0, z: 9 }, flat([
      wall(-13, -13, -12, 13), wall(12, -13, 13, 13), wall(-12, -13, 12, -12), wall(-12, 12, 12, 13),
      wall(-1, -8, 0, 8, 4), // a wall across the middle, open at both ends
      wall(6, 5, 9, 8, 6), // a block nobody leaps onto
      wall(-9, -9, -4, -8.5, 6), wall(-9, -4.5, -4, -4, 6), wall(-9, -8.5, -8.5, -4.5, 6), wall(-4.5, -8.5, -4, -4.5, 6), // a pen with no way in
    ]));
    const b = w.berserkers()[0], his = b as unknown as Priv;
    let farthest = 0, farSteps = 0, farMade = 0, coverOnTop = 0, coverFromPen = 0, moved = 0, steps60 = 0;
    const go = his.go.bind(b), takeCover = his.takeCover.bind(b);
    his.go = (ctx, goal, ...a) => {
      farthest = Math.max(farthest, distXZ(b.pos, goal));
      return go(ctx, goal, ...a);
    };
    let t = 0;
    his.takeCover = (...a) => {
      const took = takeCover(...a);
      if (took && t >= 20 && t < 40) coverOnTop++;
      if (took && t >= 40) coverFromPen++;
      return took;
    };
    const place = (): Vec3 => {
      if (t < 20) return { x: -6 + 4 * Math.sin(t * 0.6), y: 0, z: 6 + 4 * Math.cos(t * 0.6) }; // round and round beyond the wall, 2.4 m/s
      if (t < 40) return { x: 7.5 + 0.5 * Math.sin(t), y: 6, z: 6.5 };
      return { x: -6.5 + Math.sin(t), y: 0, z: -6.5 };
    };
    for (let k = 0; k < steps(60); k++) {
      t = k * FIXED_DT;
      const at = place(), before = { ...b.pos };
      Object.assign(w.player.pos, at);
      Object.assign(w.player.vel, { x: 0, y: 0, z: 0 });
      (w.player as StubPlayer).health.hp = (w.player as StubPlayer).health.max;
      if (k % steps(0.5) === 0) b.notice(w.ctx(), { ...at }, 'boss'); // (he is told where the player is, walls or not)
      w.step();
      moved += distXZ(before, b.pos);
      farthest = Math.max(farthest, distXZ(b.pos, at));
      if (his.farMode) farSteps++;
      if (his.farPlanner) farMade++;
      steps60++;
    }
    const near = his.planner as unknown as { gentle: boolean; maxWade: number } | null;
    console.log(`[roam near] ${steps60} steps, walked ${moved.toFixed(0)} m, farthest goal ${farthest.toFixed(1)} m, cover steps: ${coverOnTop} from the one on the block, ${coverFromPen} from the one in the pen; near planner asked=${!!near}, far planner made=${!!his.farPlanner}`);
    // what the minute is about did happen
    expect(farthest, 'the player and every goal stay near').toBeLessThanOrEqual(35);
    expect(moved, 'he has walked').toBeGreaterThan(20);
    expect(coverOnTop, 'he hid from the player on the block').toBeGreaterThan(0);
    expect(near, 'he has asked for a way round').toBeInstanceOf(GroundPlanner);
    // and it was the near planner's alone
    expect(near!.gentle).toBe(false);
    expect(near!.maxWade).toBe(AI.wade);
    expect(farSteps, 'steps in far mode').toBe(0);
    expect(farMade, 'steps with a far planner').toBe(0);
    expect(his.farPlanner).toBeNull();
    b.retire(w.ctx());
  });

  const court = box3(-15, -0.5, -15, 15, 3, 15), whole = [box3(-40, -1, -40, 40, 10, 40)];
  type Acts = NonNullable<Battle['acts']>;
  const COURTS: { id: number; name: string; acts?: Acts; kept: boolean }[] = [
    { id: 7101, name: 'no battle', kept: true },
    { id: 7102, name: 'his own act does not roam, another one does', acts: [{ keeper: 99, mains: [99], roams: true }, { keeper: 7102, mains: [7102] }], kept: true },
    { id: 7103, name: 'no act names him, and one roams', acts: [{ keeper: 99, roams: true }], kept: true },
    { id: 7104, name: 'his own act roams', acts: [{ keeper: 99 }, { keeper: 7104, mains: [7104], roams: true }], kept: false },
    { id: 7105, name: 'he comes later in an act that roams', acts: [{ keeper: 99, roams: true, later: [{ ids: [7105], when: { kind: 'allFallen', ids: [98] } }] }], kept: false },
  ];
  for (const { id, name, acts, kept } of COURTS)
    it(`the barred court ${kept ? 'holds him' : 'does not hold him'}: ${name}`, () => {
      const level: Level = {
        ...flat(),
        barredGates: [{ id: 1, bar: [], court, groups: [71] }],
        ...(acts ? { battles: [{ groupId: 71, gap: 0.4, ground: whole, acts }] } : {}),
      };
      const w = setup([spawn(id, { x: 0, y: 0, z: 0 })], { x: 0, y: 0, z: 12 }, level);
      w.run(0.1);
      const b = w.berserkers()[0], his = b as unknown as Priv;
      if (kept) expect(his.court).toBe(court);
      else expect(his.court).toBeNull();
      b.retire(w.ctx());
    });
});
