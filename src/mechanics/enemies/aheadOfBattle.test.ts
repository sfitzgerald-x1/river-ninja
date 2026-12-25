// THE PLANNERS' ANSWERS READY BEFORE THE FIGHT (aheadOfBattle.ts): when `workAhead` is called, with how much, for which act and for whom; and, with real bandits on a deck with
// stairs, that nothing is left to a search and that nobody takes another step for it. Everything goes through the real Battles.step; `workAhead` alone is listened to here.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Actor, Battle, EnemySpawn, Level, NinjaClass, SimContext } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, type Vec3 } from '../../core/math';
import { AHEAD_SHAPES, aheadMissed, type AheadGround } from '../bandit/groundPath';
import * as camp from '../bandit/testkit';
import type { GardenBattleV2 } from '../shared/battle';
import { AHEAD } from './aheadOfBattle';
import { Battles, GARDEN } from './battle';
import { at, flatLevel, setup, spawn } from './testkit';

interface Call { ground: AheadGround; count: number; done: boolean }
/** `real`: the work is done, but no more than `most` calls of it, each with `count` units if that is set. Not `real`: nothing is done, and the grounds in `ready` are said to be. */
const work = vi.hoisted(() => ({ calls: [] as Call[], real: false, ready: new Set<string>(), most: Infinity, count: undefined as number | undefined }));
vi.mock('../bandit/groundPath', async (actual) => {
  const real = await actual<typeof import('../bandit/groundPath')>();
  const workAhead: typeof real.workAhead = (phys, ground, now, count) => {
    const done = !work.real ? work.ready.has(ground.name) : work.calls.length < work.most && real.workAhead(phys, ground, now, work.count ?? count);
    work.calls.push({ ground, count, done });
    return done;
  };
  return { ...real, workAhead };
});
beforeEach(() => void Object.assign(work, { calls: [], real: false, ready: new Set<string>(), most: Infinity, count: undefined }));
/** The calls since the last look: act and count of each. */
const heard = (): [act: number, count: number][] => work.calls.splice(0).map((c) => [Number(c.ground.name.split('act ')[1]), c.count]);

// ---------------------------------------------------------------- rows a to d: stand-ins on three quarters, side by side along x; he comes from -z
const G = 90, OTHER = 91;
const K1 = 9001, K2 = 9002, K3 = 9003, M1 = 9011, M2 = 9012, M3 = 9013;
const QUARTER = [box3(-20, 0, 0, -10, 0, 20), box3(-5, 0, 0, 5, 0, 20), box3(10, 0, 0, 20, 0, 20)];
const STRIP = 2;
/** Three acts, each a keeper with one man; `who`: the classes of K1, M1, K2, M2, K3, M3. */
const season = (more: Partial<GardenBattleV2> = {}): Battle => ({
  groupId: G, gap: 0.4, ground: [box3(-20, 0, 0, 20, 0, 20)], strip: STRIP,
  acts: [{ keeper: K1, company: [M1], ground: [QUARTER[0]] }, { keeper: K2, company: [M2], ground: [QUARTER[1]] }, { keeper: K3, company: [M3], ground: [QUARTER[2]] }], ...more,
} as unknown as Battle);
type Six = readonly (NinjaClass | undefined)[];
const CAST: Six = ['berserker', 'bandit', 'berserker', 'bandit', 'berserker', 'bandit'];

interface Man { hp: number; actor: Actor }
const man = (id: number, groupId: number, x: number, z: number): Man => {
  const m = { hp: 100 } as Man;
  m.actor = {
    id, kind: 'ninja', faction: 'enemy', groupId, pos: at(x, 0, z), vel: at(0, 0, 0), yaw: 0, alive: () => m.hp > 0, hp: () => m.hp, maxHp: () => 100, awareness: () => 'alert', callOff: () => {},
    bounds: () => box3(x - 0.4, 0, z - 0.4, x + 0.4, 1.8, z + 0.4), receiveHit: () => ({ applied: false, damage: 0, killed: false }), update: () => {},
  } as unknown as Actor;
  return m;
};
/** The real runner; the men called in are never sent (nobody waits for one who does not come). */
function play(battles: Battle[] = [season()], who: Six = CAST, extra: EnemySpawn[] = []) {
  const people = [K1, M1, K2, M2, K3, M3].map((id, i) => spawn(id, at(i * 6 - 15, 0, 15), 0, { groupId: G, class: who[i] }));
  const flat = flatLevel();
  const level: Level = { ...flat, battles, spawns: { ...flat.spawns, enemies: [...people, ...extra] } };
  const w = setup([], at(0, 0, -10), level), b = new Battles(level);
  const men = new Map([K1, K2, K3].map((id, i) => [id, man(id, G, i * 15 - 15, 19)]));
  const others: Actor[] = [];
  let t = 0;
  const ctx = (): SimContext => ({ ...w.ctx(), time: t, dt: FIXED_DT, actors: [w.player, ...[...men.values()].map((m) => m.actor), ...others] });
  const step = () => {
    const out = b.step(ctx());
    t += FIXED_DT;
    return out;
  };
  return {
    w, b, men, others, ctx, step,
    run: (n: number) => { for (let i = 0; i < n; i++) step(); },
    stand: (x: number, z: number) => void Object.assign(w.player.pos, { x, y: 0, z }),
    state: (groupId = G) => b.reports().find((r) => r.groupId === groupId)!.state,
    /** Steps until the next act opens. */
    toNext(): number {
      for (let n = 1; n < 1000; n++) if (step().entrance) return n;
      throw Error('no act opened');
    },
  };
}
/** Several steps, and what each of them called: one call at the most. */
function each(p: ReturnType<typeof play>, n: number): [number, number][] {
  const all: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    p.step();
    const now = heard();
    // GUARDS "never two in one step"
    expect(now.length).toBeLessThanOrEqual(1);
    all.push(...now);
  }
  return all;
}
const times = <T>(n: number, v: T): T[] => Array.from({ length: n }, () => v);

describe('when it works, and how much', () => {
  it('a. not one unit while a battle is fought; on between two acts and while an entrance is shown', () => {
    // RED IF: step() leaves out its `return` for a run that is 'fighting' (calls in the fight), forgets `held` or between() there (none in the entrance, none between the acts),
    // or takes another number than AHEAD.shown.
    const p = play();
    expect(each(p, 3)).toEqual(times(3, [1, AHEAD.near]));
    p.stand(-15, 5);
    expect(each(p, 1), 'the step in which it begins: asked before the run is looked at').toEqual([[1, AHEAD.near]]);
    expect(p.state()).toBe('fighting');
    expect(each(p, 60), 'fought').toEqual([]);
    p.b.holdEntrance(p.ctx(), G);
    expect(each(p, 30), 'an entrance: the act that is open').toEqual(times(30, [1, AHEAD.shown]));
    p.b.releaseEntrance(p.ctx(), G);
    expect(each(p, 60), 'fought again').toEqual([]);
    p.men.get(K1)!.hp = 0;
    expect(each(p, 1), 'he falls in this step').toEqual([]);
    const n = p.toNext();
    expect(n).toBeGreaterThan((GARDEN.actGapSec - 0.1) / FIXED_DT);
    expect(heard(), 'between the two: the next one').toEqual(times(n, [2, AHEAD.shown]));
    p.stand(0, 10);
    expect(each(p, 60), 'the second act').toEqual([]);
  });
  it('a. …`prepare` (he appears after a load) prepares and moves nothing else: no battle begins, nobody in it stirs, no clock runs', () => {
    // RED IF: Battles.prepare() calls step(), or anything of it but the work ahead.
    const p = play();
    p.stand(-15, 5); // (on the first act's ground: a step would begin it)
    const seen = () => JSON.stringify([p.b.reports(), [...p.men.values()].map((m) => [m.hp, m.actor.pos, m.actor.yaw])]), before = seen();
    for (let i = 0; i < 51; i++) p.b.prepare(p.ctx());
    expect(heard()).toEqual(times(51, [1, AHEAD.near]));
    expect(seen()).toBe(before);
    expect(p.state()).toBe('waiting');
    p.step();
    expect(p.state(), 'THE CONTROL: a step does begin it').toBe('fighting');
    heard();
    p.b.prepare(p.ctx());
    expect(heard(), 'and in a fight it prepares nothing').toEqual([]);
  });
  it('a. …nor while ANOTHER battle is fought, one without acts', () => {
    // RED IF: only the runs with a garden are asked whether they are fought.
    const p = play([season(), { groupId: OTHER, gap: 0.4, ground: [box3(-20, 0, -40, 20, 0, -30)] } as Battle], CAST, [spawn(9100, at(0, 0, -35), 0, { groupId: OTHER, class: 'bandit' })]);
    p.others.push(man(9100, OTHER, 0, -35).actor); // (he knows of him: his battle begins at once)
    p.step();
    expect([p.state(), p.state(OTHER)]).toEqual(['waiting', 'fighting']);
    heard();
    expect(each(p, 60)).toEqual([]);
  });

  it('b. the act that comes next, 0 or 1 cleared; the one after it when that is done; one ground a step; again when a gate moves', () => {
    // RED IF: Garden.comesNext leaves out `from` (act 1 with one cleared), next() stops at the first act that is done or goes on past one that is not, step() works on in the same step
    // (each() counts), or a Job does not look at dynamicVersion().
    for (const cleared of [0, 1]) {
      work.ready.clear();
      const p = play();
      p.b.setClearedActs(G, cleared);
      const acts = [1, 2, 3].slice(cleared);
      for (const act of acts) {
        expect(each(p, 5), `${cleared} cleared, act ${act}`).toEqual(times(5, [act, AHEAD.near]));
        work.ready.add(`battle ${G}, act ${act}`);
        expect(each(p, 1), 'it is told that this one is done').toEqual([[act, AHEAD.near]]);
      }
      expect(each(p, 30), 'all done').toEqual([]);
      p.w.sim.physics.setDynamicSolids([]);
      expect(each(p, 10), 'a gate has moved: each looked at once more').toEqual(acts.map((act) => [act, AHEAD.near]));
    }
  });
  it('b. the act\'s own ground, else the battle\'s, each box `strip` wider', () => {
    // RED IF: jobOf() leaves out the strip, or comesNext() gives the battle's ground where the act has its own (or none where it has not).
    const wide = (b: ReturnType<typeof box3>) => ({ x0: b.min.x - STRIP, z0: b.min.z - STRIP, x1: b.max.x + STRIP, z1: b.max.z + STRIP });
    const p = play([season({ acts: [{ keeper: K1, ground: [QUARTER[0], QUARTER[2]] }, { keeper: K2 }] })]);
    p.step();
    expect(work.calls[0].ground.boxes).toEqual([wide(QUARTER[0]), wide(QUARTER[2])]);
    work.ready.add(work.calls[0].ground.name);
    p.run(2);
    expect(work.calls.at(-1)!.ground.boxes).toEqual([wide(box3(-20, 0, 0, 20, 0, 20))]);
  });

  it('c. far, near, beyond: by the distance to its ground', () => {
    // RED IF: a border or a number is another one, or the distance is taken to a middle and not to the nearest edge.
    const p = play();
    for (const [z, count] of [[-0.5, AHEAD.near], [-AHEAD.nearM, AHEAD.near], [-AHEAD.nearM - 0.5, AHEAD.far], [-AHEAD.farM, AHEAD.far], [-AHEAD.farM - 0.5, 0]] as const) {
      p.stand(0, z);
      expect(each(p, 2), `z ${z}`).toEqual(times(count ? 2 : 0, [1, count]));
    }
    p.stand(20 + AHEAD.nearM + 1, 10);
    expect(each(p, 1), 'along x').toEqual([[1, AHEAD.far]]);
  });
  it('c. on its ground, and it has not begun (a mark, `starts`): near', () => {
    // RED IF: only somebody outside the ground is worked for.
    const p = play([season({ starts: box3(18, 0, 18, 20, 0, 20) })]);
    p.stand(0, 10);
    expect(each(p, 5)).toEqual(times(5, [1, AHEAD.near]));
    expect(p.state()).toBe('waiting');
  });
  it('c. nothing while he is dead, for a battle that is won, for one asleep', () => {
    // RED IF: step() does not ask alive(), or takes any state but 'waiting' for one that waits.
    const dead = play();
    expect(each(dead, 1), 'THE CONTROL: alive').toEqual([[1, AHEAD.near]]);
    dead.w.player.health.hp = 0;
    expect(each(dead, 10), 'dead').toEqual([]);
    const won = play();
    won.b.setWon(won.w.sim.physics, G);
    expect(each(won, 10), 'won').toEqual([]);
    const boss = play();
    boss.others.push({ id: 9999, kind: 'shogun', faction: 'enemy', groupId: 99, pos: at(0, 0, 60), notice: () => {}, alive: () => true, hp: () => 50, maxHp: () => 50, bossInfo: () => ({ engaged: true, boss: 'shogun' }) } as unknown as Actor);
    boss.step(); // (it falls asleep in this one)
    heard();
    expect(boss.state()).toBe('asleep');
    expect(each(boss, 10), 'asleep').toEqual([]);
  });

  it('d. the shapes of who fights in that act; an act without them is passed over, a battle without them or without acts gets no call', () => {
    // RED IF: the table names another shape, jobOf() takes everybody of the battle and not of the act, or an act with no shapes is called for (or stops the ones after it).
    const { banditTwo, berserkerTwo, lieutenantTwo } = AHEAD_SHAPES;
    const shapes = (who: Six) => {
      work.calls.length = 0;
      work.ready = new Set([1, 2, 3].map((k) => `battle ${G}, act ${k}`));
      play([season()], who).run(10);
      return work.calls.map((c) => [c.ground.name.split('act ')[1], c.ground.shapes]);
    };
    expect(shapes(['berserker', 'bandit', 'blade', 'lieutenant', 'berserker', 'archer'])).toEqual([['1', [banditTwo, berserkerTwo]], ['2', [lieutenantTwo]], ['3', [berserkerTwo]]]);
    expect(shapes(['bandit', 'lieutenant', 'blade', undefined, 'heavy', 'bandit']), 'nobody in act 2').toEqual([['1', [banditTwo, lieutenantTwo]], ['3', [banditTwo]]]);
    expect(shapes(['blade', undefined, 'heavy', 'archer', 'wanderer', 'sorcerer'])).toEqual([]);
    play([season({ acts: undefined })]).step();
    expect(work.calls, 'without acts').toEqual([]);
  });
  it('d. …everybody of it: the second, the mains, the wave and whoever comes later', () => {
    // RED IF: comesNext() gives only a part of Garden.people().
    const one = (act: object, more: object = {}) => {
      work.calls.length = 0;
      play([season({ acts: [act], ...more } as Partial<GardenBattleV2>)], ['blade', 'bandit', 'blade', 'blade', 'blade', 'blade']).step();
      return work.calls.map((c) => c.ground.shapes);
    };
    const found = [[AHEAD_SHAPES.banditTwo]];
    expect(one({ keeper: K1 }), 'THE CONTROL: he is not in it').toEqual([]);
    expect(one({ keeper: K1, second: M1 })).toEqual(found);
    expect(one({ mains: [K1, M1] })).toEqual(found);
    expect(one({ keeper: K1 }, { waves: [{ ids: [M1] }] })).toEqual(found);
    expect(one({ keeper: K1, later: [{ ids: [M1], when: { kind: 'fallen', id: K1 }, from: [] }] })).toEqual(found);
  });
});

// ---------------------------------------------------------------- rows e and f: a real bandit, a deck with a stair at each end over a lawn (bandit/raisedPath.test.ts)
const TOP = 4.5, RISE = 0.25, STEPS = 18, TREAD = 0.433, HALF = 12;
const FIRST = 900;
function deck(): Level {
  const run = TREAD * STEPS;
  const stair = (foot: number, dir: 1 | -1) =>
    Array.from({ length: STEPS }, (_, k) => {
      const a = foot + dir * TREAD * k, b = foot + dir * TREAD * (k + 1);
      return camp.solid(box3(-1.5, -1, Math.min(a, b), 1.5, RISE * (k + 1), Math.max(a, b)), 'stone');
    });
  const level = camp.flatLevel([camp.solid(box3(-2, TOP - 0.4, -HALF, 2, TOP, HALF), 'stone'), ...stair(-HALF - run, 1), ...stair(HALF + run, -1)]);
  return { ...level, battles: [{ groupId: G, gap: 0.4, ground: [box3(-14, 0, -24, 14, 0, 24)], strip: 1, acts: [{ keeper: FIRST }] } as unknown as Battle] };
}
type Held = Actor & { vel: Vec3; health: { hp: number; max: number; invuln: number } };
const WAIT = 900, CHASE = 25 * 60; // steps: he stands outside, 6 m from the ground; then he is on the deck
/** The whole of it: every place of the bandit's, step for step. `most`, `count`: as in `work`. */
function chase(most: number, count?: number) {
  Object.assign(work, { calls: [], real: true, most, count });
  const w = camp.setupReal([camp.spawn(FIRST, at(8, 0, 0), -Math.PI / 2, { groupId: G })], at(0, 0, -30), deck(), 0, { autoRespawn: false });
  const b = new Battles(w.sim.level), he = w.player as unknown as Held, bandit = w.bandits()[0];
  const places: number[] = [];
  let top = 0;
  const step = (to: Vec3) => {
    Object.assign(he.pos, to);
    Object.assign(he.vel, at(0, 0, 0));
    he.health.hp = he.health.max;
    he.health.invuln = 5;
    w.step();
    b.step(w.ctx()); // (after the sim's step, as in the game)
    places.push(bandit.pos.x, bandit.pos.y, bandit.pos.z, bandit.yaw);
    top = Math.max(top, bandit.pos.y);
  };
  for (let i = 0; i < WAIT; i++) step(at(0, 0, -30));
  const ahead = { calls: work.calls.length, done: work.calls.some((c) => c.done), missed: aheadMissed(w.sim.physics) };
  for (let i = 0; i < CHASE; i++) {
    // (in its middle, and later nearer to one stair)
    const to = at(0, TOP + 0.001, i < 15 * 60 ? 0 : 5);
    if (i % 30 === 1) bandit.relay(w.ctx(), { ...to }, w.sim.time);
    step(to);
  }
  return { places, top, ahead, missed: aheadMissed(w.sim.physics), state: b.reports()[0].state };
}
/** The first step in which two chases differ; -1: none. */
const parts = (a: number[], b: number[]): number => (a.length !== b.length ? 0 : Math.floor(a.findIndex((v, k) => !Object.is(v, b[k])) / 4));

describe('a real chase over a deck with stairs', () => {
  it('e. all of it ready: nothing left to a search. f. Half of it, and next to none: something is. The same places in all of them, step for step', { timeout: 600_000 }, () => {
    const plain = chase(0);
    expect(plain.state).toBe('fighting');
    // (he did go up by a stair: else the rows below would say nothing)
    expect(plain.top).toBeGreaterThan(TOP - 0.1);
    expect(plain.missed, 'its ground was never named').toBe(0);

    // RED IF: the shape, the boxes or the act is not the one he plans with or in, an answer is left out, or the counter counts what was fetched.
    const ready = chase(Infinity);
    expect(ready.ahead.done, `done before he steps on the ground, in ${ready.ahead.calls} calls`).toBe(true);
    expect(ready.missed).toBe(0);
    // RED IF: an answer worked out ahead is another one, or working ahead spends the searches' budget.
    expect(parts(plain.places, ready.places)).toBe(-1);

    // THE CONTROL. (A ground counts from the call that names it, and the least that call can do is 1 unit, one cell in the corner.) RED IF: the counter does not count.
    const named = chase(1, 1);
    expect(named.ahead.done).toBe(false);
    expect(named.missed).toBeGreaterThan(0);
    expect(parts(plain.places, named.places)).toBe(-1);

    // RED IF: what is not ready is taken for ready, or a job begun and not finished changes a way.
    const half = chase(Math.floor(ready.ahead.calls / 2));
    expect(half.ahead.done).toBe(false);
    expect(half.missed).toBeGreaterThan(0);
    expect(half.missed, 'some of it was ready').toBeLessThan(named.missed);
    expect(parts(plain.places, half.places)).toBe(-1);
    console.log('[ahead] the chase', { calls: ready.ahead.calls, missed: { ready: ready.missed, half: half.missed, named: named.missed }, top: plain.top });
  });
});
