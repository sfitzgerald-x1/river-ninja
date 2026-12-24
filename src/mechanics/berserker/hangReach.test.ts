// THE BERSERKER AND A PLAYER WHO HANGS OVER HIM (the Lead's ruling): up to 1.8 m his combo goes for him, for the blow reaches that high; higher he
// begins nothing that cannot land, but takes the way on foot to the top the player hangs from, and hides where there is none. At his own level and
// below nothing differs. The player is put on his spot every step (air under his feet) and stays whole.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { SharedTurn } from '../shared/turn';
import { arenaLevel, arenaSpawns } from './arena';
import { BERSERKER as B, BERSERKER_AI as AI, type BerserkerActor } from './index';
import { alert, at, flat, setup, solid, spawn, type World } from './testkit';

vi.setConfig({ testTimeout: 60_000 }); // (a search over the whole lawn where there is no way)
const TOP = 3.6, THICK = 0.4, TREAD = 0.42, STEPS = 15;
/** s: the longest he may stand under him before something comes of it. */
const LULL = 4;
const wood = { material: 'wood' } as const;

interface Priv {
  wayTo(...a: unknown[]): boolean;
  fits(...a: unknown[]): boolean;
  chopLanding(ctx: unknown, at: Vec3): Vec3 | null;
  spent(a: string): boolean;
  climbGoal(...a: unknown[]): Vec3;
  chopReaches(...a: unknown[]): boolean;
  seen: boolean;
  climb: { path: Vec3[] | null } | null;
}
const priv = (b: BerserkerActor) => b as unknown as Priv;
const onWay = (b: BerserkerActor) => !!priv(b).climb?.path;

function put(w: World, p: Vec3): void {
  w.player.health.hp = w.player.health.max;
  Object.assign(w.player.pos, p);
  Object.assign(w.player.vel, at(0, 0, 0));
}
/** He at `from`, alert to a player at `he`. */
function fight(level: Level, from: Vec3, he: Vec3, hpMul = 1) {
  const w = setup([spawn(701, from, Math.PI, { hpMul })], he, level);
  const b = w.berserkers()[0];
  put(w, he);
  w.step();
  put(w, he);
  alert(w, b);
  return { w, b };
}
/** Steps until `ok`, the player where `he` has him; returns the seconds, or Infinity. */
function until(w: World, max: number, he: (t: number) => Vec3, ok: () => boolean, each: () => void = () => {}): number {
  for (let t = 0; t < max; t += FIXED_DT) {
    put(w, he(t));
    w.step();
    each();
    if (ok()) return t;
  }
  return Infinity;
}
const tells = (w: World) => w.events('enemyTelegraph').map((e) => e.p.kind);
const hits = (w: World) => w.events('hit', (p) => p.targetId === w.player.id).length;

/** The combo comes for a player who hangs at `he`: warned of in full within LULL s, and it lands. */
function comboLands(w: World, b: BerserkerActor, he: Vec3): void {
  const t = until(w, LULL, () => he, () => tells(w).length > 0);
  expect(t, 'a warning opens').toBeLessThan(LULL);
  expect(w.events('enemyTelegraph')[0].p).toMatchObject({ enemyId: b.id, kind: 'slash', duration: B.combo.telegraph });
  expect(b.stats.highCombos).toBeGreaterThan(0);
  const warned = w.events('enemyTelegraph')[0].time;
  expect(until(w, 1.5, () => he, () => hits(w) > 0), 'the blow lands').toBeLessThan(1.5);
  expect(w.events('hit', (p) => p.targetId === w.player.id)[0].time - warned, 'after the full warning').toBeGreaterThanOrEqual(B.combo.telegraph - 1e-6);
  expect(w.events('playerDamaged', (p) => (p.amount as number) > 0).length).toBeGreaterThan(0);
}

afterEach(() => vi.restoreAllMocks());

describe('within reach of his blow', () => {
  for (const h of [1.2, 1.5, 1.8])
    for (const d of [0.8, 1.2])
      it(`a player hanging ${h} m over him, ${d} m off: the combo, warned of in full, and it lands`, () => {
        const he = at(0, h, 0);
        const { w, b } = fight(flat(), at(0, 0, d), he);
        comboLands(w, b, he);
      });

  it.each([1.2, 1.5, 1.8])('... at %s m in a battle too, and there he asks for the shared turn', (h) => {
    const ask = vi.spyOn(SharedTurn.prototype, 'ask'), begin = vi.spyOn(SharedTurn.prototype, 'begin');
    const he = at(0, h, 0);
    const { w, b } = fight({ ...flat(), battles: [{ groupId: 71, gap: 0.4 }] }, at(0, 0, 1), he);
    comboLands(w, b, he);
    expect(ask).toHaveBeenCalledWith(b.id, expect.any(Number), false, B.combo.telegraph);
    expect(begin.mock.calls[0][0]).toBe(b.id);
  });

  it('the place by the spring: under the edge of the walk, the player hanging 1.8 m over him', () => {
    const base = flat();
    const level: Level = {
      ...base,
      bounds: box3(0, 50, 840, 100, 120, 920),
      terrain: terrainFromFn(0, 840, 1, 101, 81, () => 80),
      // (the player hangs clear of its edge; he himself stands under it)
      solids: [solid(45.98, 83.6 - THICK, 876, 54, 83.6, 887, wood)],
      spawns: { ...base.spawns, player: at(45.6, 80, 881.3) },
    };
    const he = at(45.6, 81.8, 881.3);
    const { w, b } = fight(level, at(46.3, 80, 881.6), he, 2);
    expect(b.maxHp()).toBe(400);
    comboLands(w, b, he);
  });
});

describe('out of reach of his blow', () => {
  it.each([1.9, 2.0, 2.4])('a player hanging %s m over him, nothing to climb to: he begins no attack at all', (h) => {
    const he = at(0, h, 0);
    const { w, b } = fight(flat(), at(0, 0, 1), he);
    until(w, 8, () => he, () => false);
    expect(tells(w)).toEqual([]);
    expect(b.stats).toMatchObject({ rush: 0, chop: 0, combo: 0, highCombos: 0 });
  });

  const HANG = 2.2;
  /** He hangs from the long side (z = 2) of whatever lies there, air under his feet. */
  const he = at(0, HANG, 2.4);
  const head = 30 - TREAD * STEPS;
  const stair: () => Solid[] = () => Array.from({ length: STEPS }, (_, k) => solid(head + TREAD * k, -1, -1.5, head + TREAD * (k + 1), TOP - (TOP / STEPS) * k, 1.5, wood));
  const tops: [string, () => Solid][] = [
    ['deck', () => solid(-4, TOP - THICK, -2, head, TOP, 2, wood)],
    ['ledge', () => solid(-4, -1, -2, head, TOP, 2)],
  ];
  for (const [name, top] of tops)
    it(`hanging ${HANG} m up from a ${name} whose stair is 30 m off: no combo, under way within ${LULL} s, and up to the top`, () => {
      const { w, b } = fight(flat([top(), ...stair()]), at(0, 0, 4), he);
      let start = Infinity;
      const from = w.sim.time;
      const t = until(w, 30, () => he, () => b.pos.y > TOP - 0.1, () => {
        if (onWay(b)) start = Math.min(start, w.sim.time - from);
      });
      expect(start, 'under way').toBeLessThan(LULL);
      expect(t, 'at the top').toBeLessThan(30);
      expect(tells(w), 'nothing begun on the way').toEqual([]);
      expect(b.stats.highCombos).toBe(0);
    });

  it(`hanging ${HANG} m up from a deck without a stair: no combo, and he takes cover`, () => {
    const { w, b } = fight(flat([solid(-2, TOP - THICK, -2, 2, TOP, 2, wood)]), at(0, 0, 4), he);
    const hidden = () => !w.sim.physics.lineOfSight(at(he.x, he.y + 1.5, he.z), at(b.pos.x, b.pos.y + 1.25, b.pos.z));
    let set = false;
    const t = until(w, 12, () => he, () => b.debug().waiting && (hidden() || distXZ(b.pos, he) > 6), () => {
      set ||= onWay(b);
    });
    expect(t, 'in cover').toBeLessThan(12);
    expect(set, 'there was no way').toBe(false);
    expect(tells(w)).toEqual([]);
    expect(b.stats.highCombos).toBe(0);
  });
});

describe('at his level and below nothing differs', () => {
  /** His twin, by the rules from before the ruling: a combo only within AI.sameLevel, a chop wherever it finds a landing, no question about a way. */
  function asBefore(b: BerserkerActor): void {
    const p = priv(b), now = p.fits.bind(b);
    p.wayTo = () => false;
    p.fits = (...args) => {
      const [ctx, a, to, d, dy, , clear] = args as [unknown, string, Vec3, number, number, boolean, boolean];
      const level = Math.abs(dy) <= AI.sameLevel;
      if (a === 'combo') return level && d <= B.combo.start && clear;
      if (a === 'chop') return p.seen && d >= (!level || p.spent('combo') ? 0 : B.chop.minRange) && d <= B.chop.maxRange && !!p.chopLanding(ctx, to);
      return now(...args);
    };
  }
  /** All that can be seen of him, step by step, and the events of the fight. */
  function trace(level: Level, from: Vec3, he: (t: number) => Vec3, before: boolean) {
    const { w, b } = fight(level, from, he(0));
    const looks = [vi.spyOn(priv(b), 'climbGoal'), vi.spyOn(priv(b), 'chopReaches')];
    if (before) asBefore(b);
    const steps: string[] = [];
    let highest = -Infinity;
    until(w, 40, he, () => false, () => {
      const d = b.debug();
      highest = Math.max(highest, w.player.pos.y - b.pos.y);
      steps.push([b.pos.x, b.pos.y, b.pos.z, b.yaw, d.action, d.attack, d.waiting, d.awareness].join(' '));
    });
    return { b, steps, highest, log: w.log.map((e) => `${e.time} ${e.type}`), looks: looks.reduce((n, s) => n + s.mock.calls.length, 0) };
  }
  // round the clearing, in and out, with a hop now and then that stays within his level
  const round = (t: number) => at(Math.sin(t * 0.9) * (3 + Math.sin(t * 0.37)), Math.max(0, Math.sin(t * 2.1)) * 0.95, Math.cos(t * 0.9) * (3 + Math.sin(t * 0.37)));
  const below = (t: number) => ({ ...round(t), z: round(t).z - 2 });
  const grounds: [string, () => Level, Vec3, (t: number) => Vec3][] = [
    ['a duel on level ground', () => arenaLevel('duel'), arenaSpawns('duel')[0].pos, round],
    ['down from a block at a player below', () => flat([solid(-4, -1, 4, 4, 1.7, 12)]), at(0, 1.7, 8), below],
  ];
  it.each(grounds)('%s: step for step as before, and not one new question', (_name, level, from, he) => {
    const now = trace(level(), from, he, false);
    const before = trace(level(), from, he, true);
    expect(now.highest).toBeLessThanOrEqual(AI.sameLevel);
    expect(now.steps).toEqual(before.steps);
    expect(now.log).toEqual(before.log);
    expect(now.looks).toBe(0);
    expect(now.b.stats).toEqual(before.b.stats);
    expect(now.b.stats.highCombos).toBe(0);
    expect(now.b.stats.rush + now.b.stats.chop + now.b.stats.combo, 'it was a fight').toBeGreaterThan(5);
    expect(priv(now.b).climb).toBeNull();
  });
});
