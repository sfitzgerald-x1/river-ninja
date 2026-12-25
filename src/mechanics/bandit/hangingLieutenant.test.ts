/**
 * THE BANDIT LIEUTENANT AND A PLAYER WHO HANGS FROM AN EDGE. Measured before: he took one whose feet hung more than 1 m over his own for one on a perch, held
 * his guard up for 36 of 40 s, and his men stood behind it. The rules are in lieutenant.ts (hangsLow, touchesHung, meetsHung, underHang).
 *
 * The player hangs by his own motor, as in hangingPlayer.test.ts; should no try catch he is held there and the row says SET.
 */
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import type { Level, NinjaClass, Solid } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { box3, forwardFromYaw, type Vec3 } from '../../core/math';
import { NO_HIT } from '../shared/damage';
import { boxInWedge, clearPath, type Wedge } from '../shared/hitbox';
import { BANDIT_TEST, type BanditActor } from './bandit';
import { at, flatLevel, setupReal, solid, spawn } from './testkit';

type World = ReturnType<typeof setupReal>;
type Man = { id: number; pos: Vec3; cls?: NinjaClass };
/** (`held`: he is held there and does not really hang) */
interface Stage { w: World; men: BanditActor[]; held: Vec3 | null }
/** What the rows read of the lieutenant from inside. */
type Peek = { siege: Vec3 | null; stepSpot: unknown; spent: unknown; reaping: boolean; yaw: number };

const LT = 900;
const f2 = (n: number): string => (Number.isFinite(n) ? n.toFixed(2) : 'never');
const say = (s: string): void => console.log(`[hang lt] ${s}`);
const yawTo = (p: Vec3, q: Vec3): number => Math.atan2(q.x - p.x, q.z - p.z);
const peek = (b: BanditActor): Peek => b as unknown as Peek;

const worlds: World[] = [];
const started = Date.now();
afterEach(() => {
  BANDIT_TEST.hang = true;
});
afterAll(() => say(`${worlds.reduce((s, w) => s + w.sim.time, 0).toFixed(0)} s played in ${((Date.now() - started) / 1000).toFixed(1)} s`));

/** A world whose bandits are not in it yet: they come in when the player is where he should be. */
function stage(level: Level, men: readonly Man[], player: Vec3): Stage {
  const w = setupReal(men.map((m) => spawn(m.id, m.pos, yawTo(m.pos, player), {}, m.cls ?? 'bandit')), player, level, 0, { autoRespawn: false, check: false });
  worlds.push(w);
  const all = w.bandits();
  w.sim.actors = w.sim.actors.filter((a) => !all.includes(a as BanditActor));
  for (let i = 0; i < 20; i++) w.step();
  return { w, men: all, held: null };
}
/** One step. The bandits are told of him once a second, as a battle's runner does it. */
function step(s: Stage, i: number, input = emptyInput()): void {
  const hold = (): void => {
    if (!s.held) return;
    Object.assign(s.w.player.pos, s.held);
    Object.assign(s.w.player.vel, at(0, 0, 0));
  };
  hold();
  if (i % 60 === 0) for (const b of s.men) b.notice(s.w.ctx(), { ...s.w.player.pos }, 'group');
  s.w.step(input);
  hold();
}
const enter = (s: Stage): number => {
  s.w.sim.actors.push(...s.men);
  return s.w.sim.time;
};
const hangs = (s: Stage): boolean => s.held !== null || s.w.player.view().anim === 'ledgeHang';

/** He jumps from `foot` at the wall that lies toward `yaw`, and hangs with his feet at `feet`. Returns how. */
function hang(s: Stage, foot: Vec3, yaw: number, feet: number): string {
  const { w } = s, p = w.player, d = forwardFromYaw(yaw);
  let tries = 0;
  for (const back of [0, 0.3, 0.65])
    for (const y of [0.3, 1]) {
      tries++;
      if (p.view().anim === 'ledgeHang') w.step(scriptedInput(['sneak'], ['sneak'])); // (off the hold of the try before)
      Object.assign(p.pos, at(foot.x - d.x * back, foot.y + 0.001, foot.z - d.z * back));
      Object.assign(p.vel, at(0, 0, 0));
      for (let i = 0; i < 90 && (i < 12 || !p.view().grounded); i++) w.step();
      const go = (press: boolean) => ({ ...scriptedInput(['jump'], press ? ['jump'] : [], [], yaw), move: { x: 0, y } });
      w.step(go(true));
      for (let i = 0; i < 90 && p.view().anim !== 'ledgeHang' && !(i > 5 && p.view().grounded); i++) w.step(go(false));
      for (let i = 0; i < 30 && p.view().anim === 'ledgeHang'; i++) w.step();
      if (p.view().anim === 'ledgeHang' && Math.abs(p.pos.y - feet) < 0.05) return `his own motor, try ${tries}`;
    }
  const own = p.view.bind(p);
  s.held = at(foot.x, feet, foot.z);
  p.view = () => ({ ...own(), pos: { ...p.pos }, grounded: false, anim: 'ledgeHang', motorAnim: undefined });
  return `SET, not his own motor (${tries} tries)`;
}

/** A wall whose top he hangs from with his feet at `feet`: his own height and a hand's breadth (0.1 m) below it. Open lawn before it. */
const WALL = 10, FOOT = at(0, 0, WALL - 0.7);
const wall = (feet: number, more: Solid[] = []): Level => flatLevel([solid(box3(-6, -1, WALL, 6, feet + 1.8, WALL + 10), 'stone'), ...more]);

const ALONE: readonly Man[] = [{ id: LT, pos: at(0, 0, WALL - 6), cls: 'lieutenant' }];
const SQUAD: readonly Man[] = [...ALONE, { id: 901, pos: at(1.5, 0, WALL - 7) }, { id: 902, pos: at(-1.5, 0, WALL - 7) }];

/** The greatest height of the hanging feet over his own at which his ordinary swing, and the reaping swing, still touch: his own wedge, the player's
 *  body moved up by 0.05 m at a time, he 1.5 m before him and turned to him. Measured once. */
let reach: { swing: number; reap: number } | null = null;
function reaches(): { swing: number; reap: number } {
  if (reach) return reach;
  const s = stage(wall(1.3), ALONE, FOOT);
  hang(s, FOOT, 0, 1.3);
  const he = s.men[0], p = s.w.player.pos, b = s.w.player.bounds(), ctx = s.w.ctx();
  Object.assign(he.pos, at(p.x, 0, p.z - 1.5));
  peek(he).yaw = 0;
  const highest = (w: Wedge): number => {
    let top = -Infinity;
    for (let k = 0; k <= 60; k++) {
      const h = k / 20, body = { min: { ...b.min, y: h }, max: { ...b.max, y: h + b.max.y - b.min.y } };
      if (boxInWedge(body, w) && clearPath(ctx, w.center, body)) top = h;
    }
    return top;
  };
  const swing = highest(he.wedge());
  peek(he).reaping = true;
  const reap = highest(he.wedge());
  peek(he).reaping = false;
  return (reach = { swing, reap });
}

/** `secs` s under a hanging player whom nothing hurts. */
function play(name: string, level: Level, men: readonly Man[], feet: number, on: boolean, secs = 40) {
  BANDIT_TEST.hang = on;
  const s = stage(level, men, FOOT), how = hang(s, FOOT, 0, feet), y = s.w.player.pos.y, he = s.men.find((m) => m.id === LT)!;
  let landed = 0, guard = 0, perch = 0, marked = 0, hung = 0, top = 0;
  s.w.player.receiveHit = (hit) => {
    if (hit.attackerId === LT) landed++;
    return { ...NO_HIT };
  };
  const t0 = enter(s);
  for (let i = 0; i < secs * 60; i++) {
    step(s, i);
    if (hangs(s)) hung++;
    if (he.view().guard === 'deflect') guard++;
    if (peek(he).siege) perch++;
    if (peek(he).stepSpot || peek(he).spent) marked++;
    top = Math.max(top, he.pos.y);
  }
  const told = s.w.events('enemyTelegraph'), first = told.length ? told[0].time - t0 : Infinity;
  const who = s.men.map((m) => `${m.id}: ${told.filter((e) => e.p.enemyId === m.id).length}`).join(', ');
  say(`${name}, feet ${feet} (${y.toFixed(3)}), rules ${on ? 'on' : 'off'}, ${how}: ${told.length} warnings in ${secs} s (${who}), first ${f2(first)} s, ${landed} blows of his landed, guard up ${(guard / 60).toFixed(1)} s, for a perch ${(perch / 60).toFixed(1)} s; he got to ${top.toFixed(2)} m`);
  return { told: told.length, own: told.filter((e) => e.p.enemyId === LT).length, first, landed, guard: guard / 60, perch: perch / 60, marked, hungAll: hung === secs * 60, top };
}
type Played = ReturnType<typeof play>;

const HEIGHTS = [1.0, 1.3, 1.52, 1.6];

it('1. how high his blows reach (figures only)', () => {
  const r = reaches();
  say(`his ordinary swing touches up to ${f2(r.swing)} m, the reaping swing up to ${f2(r.reap)} m; a string of its own he has not: one or two ordinary swings running, each with that same wedge`);
});

describe('2. the lieutenant alone, 40 s', () => {
  /** The bars he misses. */
  const misses = (r: Played): string[] => [...(r.first <= 4 ? [] : ['warning']), ...(r.landed >= 6 ? [] : ['blows']), ...(r.perch === 0 ? [] : ['perch'])];
  it.each(HEIGHTS)('feet at %f m', { timeout: 120_000 }, (feet) => {
    const r = play('alone', wall(feet), ALONE, feet, true);
    expect(r.hungAll, 'he hung all the time').toBe(true);
    expect(r.perch, 's with his guard up for a perch').toBe(0);
    expect(r.marked, 'steps with a place marked').toBe(0);
    // (a hair for the rounding of 1.7 - 0.1)
    if (feet <= reaches().swing - 0.1 + 1e-6) expect(misses(r)).toEqual([]);
  });
  it.each([1.3, 1.52])('feet at %f m, the rules off: every bar is missed', { timeout: 120_000 }, (feet) => {
    expect(misses(play('alone', wall(feet), ALONE, feet, false))).toEqual(['warning', 'blows', 'perch']);
  });
});

describe('3. the lieutenant with two men, 40 s', () => {
  // (the Lead's bar: his guard for a perch never up, the three keep coming, and he takes his share of it. The short guard before each of his own attacks is his
  //  fight as everywhere: printed, not judged)
  const misses = (r: Played, own: number): string[] => [
    ...(r.first <= 4 ? [] : ['warning']),
    ...(r.told >= 20 ? [] : ['warnings']),
    ...(r.perch === 0 ? [] : ['perch']),
    ...(r.own >= (own * 2) / 3 ? [] : ['his own']),
  ];
  /** His own attacks at 1.0 m, where he plays as before the rules. */
  let atOne = 0;
  it.each(HEIGHTS)('feet at %f m', { timeout: 120_000 }, (feet) => {
    const r = play('with two men', wall(feet), SQUAD, feet, true);
    if (feet === 1) atOne = r.own;
    expect(r.hungAll, 'he hung all the time').toBe(true);
    expect(atOne, 'his own attacks at 1.0 m').toBeGreaterThan(0);
    expect(misses(r, atOne)).toEqual([]);
  });
  it.each([1.3, 1.52])('feet at %f m, the rules off: every bar is missed', { timeout: 120_000 }, (feet) => {
    expect(misses(play('with two men', wall(feet), SQUAD, feet, false), atOne)).toEqual(['warning', 'warnings', 'perch', 'his own']);
  });
});

describe('4. feet at 1.9 m, with two men', () => {
  it('no way to the top: 40 s without a warning, his guard up', { timeout: 120_000 }, () => {
    const r = play('no way up', wall(1.9), SQUAD, 1.9, true);
    expect(r.hungAll, 'he hung all the time').toBe(true);
    expect(r.told).toBe(0);
    expect(r.perch, 's with his guard up for a perch (38 before)').toBeGreaterThanOrEqual(30);
  });
  it('a stair to the top: he goes up', { timeout: 120_000 }, () => {
    const TOP = 1.9 + 1.8, N = 15, TREAD = 0.433;
    const stair = Array.from({ length: N }, (_, k) => solid(box3(6 + TREAD * k, -1, WALL, 6 + TREAD * (k + 1), (TOP / N) * (N - k), WALL + 4)));
    const r = play('a stair', wall(1.9, stair), SQUAD, 1.9, true, 20);
    expect(r.top).toBeGreaterThan(TOP - 0.1);
  });
});

describe('5. what stays: step for step the same with the rules on and off', () => {
  const SECS = 20;
  /** Each step of the three, in full precision. */
  function record(level: Level, him: Vec3, jumps: boolean, on: boolean) {
    BANDIT_TEST.hang = on;
    const s = stage(level, [{ id: LT, pos: at(0, 0, 7), cls: 'lieutenant' }, { id: 901, pos: at(-2, 0, 7) }, { id: 902, pos: at(2, 0, 7) }], him);
    s.w.player.receiveHit = () => ({ ...NO_HIT });
    if (!jumps) s.held = { ...him };
    enter(s);
    const out: string[] = [];
    let guard = 0;
    for (let i = 0; i < SECS * 60; i++) {
      step(s, i, jumps ? scriptedInput(['jump'], s.w.player.view().grounded ? ['jump'] : []) : emptyInput());
      out.push(JSON.stringify(s.men.map((b) => [b.id, b.pos.x, b.pos.y, b.pos.z, peek(b).yaw, b.debug().action, b.view().guard ?? ''])));
      if (s.men.some((b) => b.view().guard === 'deflect')) guard++;
    }
    return { out, told: s.w.events('enemyTelegraph').length, guard: guard / 60 };
  }
  // (the bank of lieutenant.test.ts: 2 m a metre, its edge 1.5 m from the middle)
  const bank = (): Level => flatLevel([], [], (x, z) => Math.max(0, Math.min(1.3, 1.3 - 2 * (Math.max(Math.abs(x), Math.abs(z)) - 1.5))));
  const block = (): Level => flatLevel([solid(box3(-1.5, -1, -1.5, 1.5, 2.5, 1.5))]);
  for (const [name, level, him, jumps] of [
    ['stands on a bank 1.3 m high', bank, at(0, 1.3, 1), false],
    ['stands on a block 2.5 m high, no way up', block, at(0, 2.501, 0), false],
    ['jumps on the spot', () => flatLevel(), at(0, 0, 0), true],
  ] as const)
    it(`the player ${name}`, { timeout: 120_000 }, () => {
      const on = record(level(), him, jumps, true), off = record(level(), him, jumps, false);
      const first = on.out.findIndex((r, i) => r !== off.out[i]);
      say(`the player ${name}: ${on.out.length} steps, the first that differs ${first < 0 ? 'none' : first}; warnings ${on.told} and ${off.told}, guard up ${on.guard.toFixed(1)} and ${off.guard.toFixed(1)} s`);
      expect(first, first < 0 ? '' : `${on.out[first]} / ${off.out[first]}`).toBe(-1);
      expect(on.told).toBe(off.told);
    });
});
