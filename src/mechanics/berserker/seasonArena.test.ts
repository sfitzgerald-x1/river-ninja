// THE BERSERKER KEEPS TO THE OPEN ACT'S ARENA (shared/battle.ts `inArena`): the act's ground and the strip round it. Two acts side by side, so that the
// battle's own edge lies 20 m farther out and holds him nowhere near the line: whatever stops him here is the arena. The real player, put back on his spot
// before every step and whole; no runner: the act is opened and his arrival told by hand.
// THE CONTROL: the same fight with the question always answered yes (`guard.on` false) is the class as it was. Each row shows that it goes wrong there.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FIXED_DT, type InputState, type Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, type Vec3 } from '../../core/math';
import { arena, flatLevel } from '../archer/testkit';
import { setActiveActGround, setArrivedInAct, type GardenBattleV2 } from '../shared/battle';
import { yawToward } from '../shared/targeting';
import { BERSERKER as B, type BerserkerActor } from './index';

/** `on` false: every place is in the arena, for everybody. `nowhere`: the line holds, but there is no place to go back to. `calls`: questions asked about `who`. */
const guard = vi.hoisted(() => ({ on: true, nowhere: false, calls: 0, who: null as object | null }));
vi.mock('../shared/battle', async (importOriginal) => {
  const real = await importOriginal<typeof import('../shared/battle')>();
  return {
    ...real,
    inArena: (...a: Parameters<typeof real.inArena>) => {
      if (a[1] === guard.who) guard.calls++;
      return guard.on ? real.inArena(...a) : true;
    },
    nearestInArena: (...a: Parameters<typeof real.nearestInArena>) => (guard.on && !guard.nowhere ? real.nearestInArena(...a) : null),
  };
});
afterEach(() => {
  guard.on = true;
  guard.nowhere = false;
  guard.calls = 0;
  guard.who = null;
});

const G = 79, ID = 7901, STRIP = 4;
const ACT1 = [box3(0, -2, -10, 20, 10, 10)], ACT2 = [box3(20, -2, -10, 40, 10, 10)];
/** The line on act 2's side. */
const LINE = 20 + STRIP;
const P = (x: number, z = 0): Vec3 => ({ x, y: 0, z });
/** The arena by its numbers, whatever `guard` says. */
const within = (q: { x: number; z: number }) => q.x >= -STRIP - 1e-6 && q.x <= LINE + 1e-6 && Math.abs(q.z) <= 10 + STRIP + 1e-6;
/** The player on the outer edge of the strip. */
const EDGE = P(LINE - 0.2);
/** Worst step allowed. By count: his feet 1, a spring back that finds nothing 7 × 3, the attack he keeps and a new choice 11 + 3 + 11, its beginning 4, the lane shown 9. */
const MOST = 64;

interface Inner {
  steer: { seek(phys: unknown, body: unknown, goal: Vec3, ...rest: unknown[]): unknown };
  landable(ctx: unknown, x: number, z: number, y: number): Vec3 | null;
  laneAlong(ctx: unknown, yaw: number): { b: Vec3; halfWidth: number; run: number; barred: boolean };
  returnToArena(ctx: unknown): boolean;
  flourish: number;
  waiting: boolean;
  wanted: string | null;
}

function build(o: { him: Vec3; he: Vec3; arrived?: boolean; acts?: boolean }) {
  const battle: GardenBattleV2 = { groupId: G, gap: 0.4, strip: STRIP, ground: [...ACT1, ...ACT2], acts: [{ keeper: ID, ground: ACT1 }, { keeper: ID + 1, ground: ACT2 }] };
  const base = flatLevel();
  const level: Level = o.acts === false ? base : { ...base, battles: [battle as NonNullable<Level['battles']>[number]] };
  const w = arena([{ id: ID, kind: 'ninja', class: 'berserker', pos: { ...o.him }, yaw: yawToward(o.him, o.he), groupId: G }], o.he, { level });
  const b = w.enemies[0] as BerserkerActor;
  if (o.acts !== false) {
    setActiveActGround(w.sim.physics, G, ACT1);
    if (o.arrived !== false) setArrivedInAct(w.sim.physics, G, new Set([ID]));
  }
  guard.who = b;
  const inner = b as unknown as Inner;
  const health = (w.player as unknown as { health: { hp: number; max: number } }).health;
  /** Every point his legs were sent to. */
  const goals: Vec3[] = [];
  const seek = inner.steer.seek.bind(inner.steer);
  inner.steer.seek = (phys, body, goal, ...rest) => {
    goals.push({ ...goal });
    return seek(phys, body, goal, ...rest);
  };
  /** Where he stood at each warning. */
  const warned: Vec3[] = [];
  w.sim.events.on('enemyTelegraph', (e) => {
    if (e.enemyId === ID) warned.push({ ...b.pos });
  });
  const f = {
    w, b, inner, goals, warned, he: { ...o.he },
    hits: (kind?: string) => w.events('hit', (p) => p.attackerId === ID && p.targetId === w.player.id && (kind === undefined || p.kind === kind)).length,
    lands: () => w.events('land', (p) => p.id === ID).map((e) => e.p.pos as Vec3),
    lanes: () => w.events('groundTell', (p) => p.ownerId === ID && p.kind === 'rushLane').map((e) => e.p as unknown as { b: Vec3; halfWidth: number }),
    step(): void {
      health.hp = health.max;
      Object.assign(w.player.pos, f.he);
      Object.assign(w.player.vel, { x: 0, y: 0, z: 0 });
      const yaw = yawToward(f.he, b.pos), i: InputState = scriptedInput([], [], [], yaw);
      i.cameraPos = { x: f.he.x - Math.sin(yaw) * 4, y: f.he.y + 2.2, z: f.he.z - Math.cos(yaw) * 4 };
      i.fovY = Math.PI / 3;
      i.aspect = 16 / 9;
      w.sim.step(i, FIXED_DT);
    },
    /** `each` may end it by returning true. */
    run(secs: number, each: () => boolean | void = () => {}): boolean {
      for (let k = Math.round(secs / FIXED_DT); k > 0; k--) {
        f.step();
        if (each() === true) return true;
      }
      return false;
    },
  };
  f.step(); // (he is placed)
  return f;
}

/** `secs` against a player held on the strip's outer edge. */
function edgeFight(secs: number, on = true) {
  guard.on = on;
  const f = build({ him: P(16), he: EDGE });
  f.w.alertAll();
  let farthest = -Infinity, rushed = -Infinity, worst = 0;
  guard.calls = 0;
  f.run(secs, () => {
    farthest = Math.max(farthest, f.b.pos.x);
    if (f.b.debug().action === 'rush') rushed = Math.max(rushed, f.b.pos.x);
    worst = Math.max(worst, guard.calls);
    guard.calls = 0;
  });
  const out = {
    warnings: f.warned.length,
    warnedOutside: f.warned.filter((q) => !within(q)).length,
    goalsOutside: f.goals.filter((q) => !within(q)).length,
    landsOutside: f.lands().filter((q) => !within(q)).length,
    lanes: f.lanes().length,
    lanesOver: f.lanes().filter((l) => l.b.x > LINE + l.halfWidth + 1e-6).length,
    hits: f.hits(),
    farthest,
    rushed,
    worst,
    arenaCuts: f.b.stats.arenaCuts,
  };
  console.log(`BERSERKER arena, ${secs} s at the edge, guard ${on ? 'on' : 'off'}: ${JSON.stringify(out)}`);
  return out;
}

describe('the player on the outer edge of the strip', () => {
  it.each([30, 60])('%i s: no place, landing, lane or warning beyond the line, and he still warns and hits', (secs) => {
    const o = edgeFight(secs);
    expect(o).toMatchObject({ warnedOutside: 0, goalsOutside: 0, landsOutside: 0, lanesOver: 0 });
    expect(o.rushed, 'no rush carries him over it').toBeLessThanOrEqual(LINE + 1e-6);
    // (a chop comes down on the player's own spot, and the two bodies part: that may shove him out by a body's width)
    expect(o.farthest).toBeLessThan(LINE + 1);
    expect(o.warnings, 'he still warns').toBeGreaterThanOrEqual(secs / 10);
    expect(o.lanes, 'he still rushes').toBeGreaterThan(0);
    expect(o.hits, 'he still hits').toBeGreaterThan(0);
    expect(o.arenaCuts, 'the arena was asked for something').toBeGreaterThan(0);
  });
  // (its printed line has the same fields as the guarded one of the same length: warnings and hits to compare)
  it.each([30, 60])('the control, %i s: without the guard the same fight goes over the line', (secs) => {
    const o = edgeFight(secs, false);
    expect(o.lanesOver).toBeGreaterThan(0);
    expect(o.rushed).toBeGreaterThan(LINE + 0.5);
    expect(o.arenaCuts).toBe(0);
  });

  it('a rush that would carry him over the line begins, ends at the line, and hits the player there', () => {
    const first = (on: boolean) => {
      guard.on = on;
      const f = build({ him: P(16), he: EDGE });
      f.w.alertAll();
      expect(f.run(5, () => f.lanes().length > 0), 'he rushes').toBe(true);
      expect([f.b.stats.rush, f.b.stats.chop, f.b.stats.combo], 'before anything else').toEqual([1, 0, 0]);
      let end = -Infinity;
      expect(f.run(2, () => {
        if (f.b.debug().action === 'rush') end = Math.max(end, f.b.pos.x);
        return f.b.isOpen();
      }), 'it ends in its opening').toBe(true);
      return { end, lane: f.lanes()[0], hits: f.hits('enemyRush'), cuts: f.b.stats.arenaCuts };
    };
    const cut = first(true), full = first(false);
    expect(full.end, 'the control runs over it').toBeGreaterThan(LINE + 0.5);
    // (seven halvings of 10 m: within 0.08 m of the line)
    expect(cut.end).toBeLessThanOrEqual(LINE + 1e-6);
    expect(cut.end).toBeGreaterThan(LINE - 0.1);
    expect(cut.lane.b.x - cut.lane.halfWidth, 'the lane he shows is the one he runs').toBeCloseTo(cut.end, 1);
    expect(cut.hits).toBe(1);
    expect(cut.cuts).toBeGreaterThan(0);
  });

  it('place by place: a landing, a goal and a lane beyond the line', () => {
    const ask = (on: boolean) => {
      guard.on = on;
      const f = build({ him: P(20), he: P(10) }), c = f.w.ctx();
      const east = f.inner.laneAlong(c, Math.PI / 2);
      return { on: f.inner.landable(c, LINE - 0.1, 0, 0), over: f.inner.landable(c, LINE + 0.1, 0, 0), run: east.run, barred: east.barred };
    };
    const a = ask(true), was = ask(false);
    expect(a.on).not.toBeNull();
    expect(a.over).toBeNull();
    expect(was.over).not.toBeNull();
    expect(a.barred, 'cut short is not barred').toBe(false);
    expect(a.run).toBeLessThanOrEqual(LINE - 20 + 1e-6);
    expect(a.run).toBeGreaterThan(LINE - 20 - 0.1);
    expect(was.run).toBeCloseTo(B.rush.maxDistance, 1);
  });
});

describe('beyond the strip', () => {
  const out = (on: boolean) => {
    guard.on = on;
    const f = build({ him: P(16), he: P(21) });
    f.w.alertAll();
    f.b.pos.x = LINE + 3;
    f.b.yaw = -Math.PI / 2;
    let back = NaN;
    const t0 = f.w.sim.time;
    f.run(3, () => {
      if (!within(f.b.pos)) return;
      back = f.w.sim.time - t0;
      return true;
    });
    return { f, back, warnedOutside: f.warned.filter((q) => !within(q)).length };
  };
  it('put 3 m out he is back within 3 s with no warning on the way, and then fights on', () => {
    const o = out(true);
    console.log(`BERSERKER arena, back from 3 m out in ${o.back.toFixed(2)} s`);
    expect(o.back).toBeLessThanOrEqual(3);
    expect(o.warnedOutside).toBe(0);
    expect(o.f.b.stats.arenaCuts).toBeGreaterThan(0);
    expect(o.f.run(6, () => o.f.warned.length > 0), 'inside he warns again').toBe(true);
    expect(o.f.warned.every(within)).toBe(true);
  });
  it('with no place to go back to he is not held there: returnToArena is false, changes nothing, and he walks on', () => {
    const f = build({ him: P(16), he: P(21) });
    f.w.alertAll();
    f.b.pos.x = LINE + 3;
    f.b.yaw = -Math.PI / 2;
    const ask = () => {
      Object.assign(f.inner, { flourish: 0.3, waiting: false, wanted: 'chop' });
      const sent = f.goals.length, back = f.inner.returnToArena(f.w.ctx());
      return { back, flourish: f.inner.flourish, waiting: f.inner.waiting, wanted: f.inner.wanted, sent: f.goals.length - sent };
    };
    guard.nowhere = true;
    expect(ask()).toEqual({ back: false, flourish: 0.3, waiting: false, wanted: 'chop', sent: 0 });
    expect(f.run(3, () => within(f.b.pos)), 'he comes after the player all the same').toBe(true);
    expect(f.warned.filter((q) => !within(q)), 'and still warns nobody from out there').toEqual([]);
    // the control: with a place to go to it is true, and takes him over
    guard.nowhere = false;
    f.b.pos.x = LINE + 3;
    expect(ask()).toMatchObject({ back: true, flourish: 0, waiting: true, wanted: null });
  });
  it('the control: without the guard he opens a warning out there', () => {
    expect(out(false).warnedOutside).toBeGreaterThan(0);
  });
  it('shoved out in the first swing of his combo he gives no second warning', () => {
    const warnings = (on: boolean) => {
      guard.on = on;
      const f = build({ him: P(19.7), he: P(22) });
      f.w.alertAll();
      expect(f.run(5, () => f.b.debug().action === 'swing'), 'he swings').toBe(true);
      f.b.pos.x = LINE + 0.6;
      expect(f.run(3, () => f.b.isOpen()), 'it ends').toBe(true);
      return f.warned.length;
    };
    expect(warnings(false), 'the control: two').toBe(2);
    expect(warnings(true)).toBe(1);
  });
});

it("he gives ground to the player's Berserk along the line, not over it", () => {
  const farthest = (on: boolean) => {
    guard.on = on;
    const f = build({ him: P(23), he: P(21) });
    f.w.alertAll();
    const p = f.w.player as unknown as { view(): object }, plain = p.view.bind(p);
    p.view = () => ({ ...plain(), berserk: true });
    let x = -Infinity;
    f.run(5, () => void (x = Math.max(x, f.b.pos.x)));
    expect(f.warned).toEqual([]);
    return x;
  };
  expect(farthest(false), 'the control').toBeGreaterThan(LINE + 0.25);
  expect(farthest(true)).toBeLessThanOrEqual(LINE + 1e-6);
});

it('the worst single step of a 30 s fight at the edge asks a bounded number of questions', () => {
  const o = edgeFight(30);
  console.log(`BERSERKER arena, worst step: ${o.worst} inArena calls`);
  expect(o.worst).toBeGreaterThan(0);
  expect(o.worst).toBeLessThanOrEqual(MOST);
});

describe('held to no arena', () => {
  it.each([['before his arrival', true], ['without a battle', false]] as const)('%s: the fight is step for step the one without the guard', (_name, acts) => {
    const fight = (on: boolean) => {
      guard.on = on;
      const f = build({ him: P(16), he: EDGE, arrived: false, acts });
      f.w.alertAll();
      const path: number[] = [];
      f.run(20, () => void path.push(f.b.pos.x, f.b.pos.y, f.b.pos.z, f.b.yaw));
      return { path, log: JSON.stringify(f.w.log), warnings: f.warned.length, cuts: f.b.stats.arenaCuts };
    };
    const now = fight(true), was = fight(false);
    expect(now.warnings).toBeGreaterThan(2);
    expect(now.cuts).toBe(0);
    expect(now.path).toEqual(was.path);
    expect(now.log).toBe(was.log);
  });
});
