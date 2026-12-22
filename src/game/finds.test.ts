// The hidden shurikens (finds.ts): his at once, kept through deaths and reloads, never more than the ceiling. The real player,
// combat, save and rewind, in the game's order (main.ts).
import { describe, expect, it } from 'vitest';
import type { Actor, Find, GameEvents, Level, SimContext } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { emptyInput, scriptedInput } from '../core/input';
import { box3, type Vec3 } from '../core/math';
import { Sim } from '../core/sim';
import { terrainFromFn } from '../core/terrain';
import { buildJourney } from '../world';
import type { Player } from '../mechanics/player';
import { COMBAT } from '../mechanics/shared/tuning';
import { Finds, JOURNEY_SECRETS, OLD_RUN_SHURIKENS, findProblems } from './finds';
import { MAP_EDITIONS, carryOver } from './mapEdition';
import { PICKUP_HEIGHT, PICKUP_RADIUS, Pickups } from './pickups';
import { components } from './registry';
import { resumePlayer } from './resume';
import { applySaveToLevel, parseSave, serializeSave, type RunSave } from './runSave';
import { pointOf, resetWorld } from './worldReset';

const KEY = { level: 'ascent', seed: 1 };
const v = (x: number, z: number, y = 0): Vec3 => ({ x, y, z });
const HOME = v(0, 0);
const PLACES: Record<number, Vec3> = { 1: v(10, 0), 2: v(-10, 0), 3: v(0, 10), 4: v(0, -10) };
const find = (id: number, pos: Vec3): Find => ({ id, kind: 'shuriken', pos: { ...pos } });
const FOUR = () => [1, 2, 3, 4].map((id) => find(id, PLACES[id]));
const makeLevel = (finds: Find[] = FOUR(), extra: Partial<Level> = {}): Level =>
  ({
    terrain: terrainFromFn(-30, -30, 1, 61, 61, () => 0),
    solids: [], zones: [], rivers: [], decor: [], forts: [], pickups: [], checkpoints: [],
    finds,
    bounds: box3(-30, -10, -30, 30, 30, 30),
    spawns: { player: { ...HOME }, playerYaw: 0, enemies: [] },
    ...extra,
  }) as unknown as Level;
const save = (o: object = {}): string =>
  JSON.stringify({ v: 1, ...KEY, shrine: null, shrines: [], pose: null, time: 90, kills: 3, deaths: 2, bosses: 0, beaten: [], rung: [], abilities: [], killed: [], counted: [], spent: [], savedAt: 0, ...o });

/** Every shuriken event, as [type, what it says]. */
type Said = ['findTaken', number] | ['set' | 'gained', number];
const ids = (level: Level) => (level.finds ?? []).map((f) => f.id);

/** One page of the game: from the stored save on. (The registry has one combat kit: use a page only until the next is made.) */
function page(stored: string | null = null, level = makeLevel()) {
  const saved = parseSave(stored, KEY);
  if (stored) expect(saved, 'the save loads').not.toBeNull();
  const sim = new Sim(level);
  if (saved) applySaveToLevel(level, saved);
  const player = components.createPlayer(sim, level) as Player;
  const pickups = Pickups.of(level);
  const finds = Finds.of(level, saved);
  sim.events.on('maxShurikenUp', (e) => components.setShurikenMax(e.shurikenMax, e.gained));
  const said: Said[] = [];
  sim.events.on('findTaken', (e) => said.push(['findTaken', e.id]));
  sim.events.on('maxShurikenUp', (e) => said.push([e.gained ? 'gained' : 'set', e.shurikenMax]));
  const spawn = (reason: GameEvents['playerSpawn']['reason']) => {
    sim.events.emit('playerSpawn', { pos: { ...player.pos }, yaw: 0, reason, duration: 0.85 });
    sim.events.emit('maxShurikenUp', { shurikenMax: finds.max, gained: false });
  };
  sim.events.on('playerRespawn', () => spawn('respawn'));
  const ctx = (): SimContext => sim.context(emptyInput(), FIXED_DT);
  /** What is in the storage: written only in a step that says so. */
  let disk = stored;
  const snapshot = (): string => {
    const taken = finds.takenIds();
    const s = JSON.parse(save()) as RunSave;
    return serializeSave({ ...s, ...(taken.length ? { finds: taken } : {}), startShurikens: finds.start });
  };
  const step = (input = emptyInput()) => {
    sim.step(input, FIXED_DT);
    pickups.step(player, sim.events);
    if (finds.step(player, sim.events)) disk = snapshot();
  };
  const run = (seconds: number) => { for (let i = 0; i < Math.round(seconds / FIXED_DT); i++) step(); };
  const go = (p: Vec3) => { player.teleport(p, ctx(), 0); step(); };
  const throwOne = () => { step(scriptedInput([], ['throw'])); run(COMBAT.throwCooldown + 0.1); };
  /** He falls where he stands, and comes back as in the game: the world goes back first, then he is put at `at`. */
  const die = (at: Vec3 = HOME) => {
    for (let i = 0; i < 300 && player.alive(); i++) {
      player.receiveHit({ attackerId: 0, kind: 'hazard', damage: 99, knockback: v(0, 0), pos: { ...player.pos }, heavy: false }, ctx());
      step();
    }
    expect(player.alive()).toBe(false);
    run(2.2);
    resetWorld<SimContext, Actor>(sim, pointOf(saved), [], [], new Set(), [], ctx(), { forget: () => undefined, shut: () => [], refill: (s) => pickups.reset(s), spawn: () => undefined, settle: () => undefined });
    resumePlayer(player, at, ctx());
  };
  const hand = () => [player.hud().shuriken, player.hud().shurikenMax];
  spawn('start');
  run(1.5);
  return { level, player, finds, said, step, run, go, throwOne, die, hand, snapshot, disk: () => disk };
}

/** `Finds` alone, with a stand-in for him. */
function touch(list: Find[], pos: Vec3, alive = true, start = 5) {
  const said: unknown[] = [];
  const finds = new Finds(list, start);
  const any = finds.step({ pos, alive: () => alive }, { emit: (type, payload) => void said.push([type, payload]) });
  return { any, said, finds };
}

describe('taking a find', () => {
  it('at full HP: once, `findTaken` and then `maxShurikenUp`', () => {
    const p = page();
    expect(p.player.hp()).toBe(p.player.maxHp());
    p.go(PLACES[1]);
    p.run(1);
    expect(p.said).toEqual([['set', 5], ['findTaken', 1], ['gained', 6]]);
    const { said } = touch([find(1, PLACES[1])], PLACES[1]);
    expect(said).toEqual([['findTaken', { id: 1, kind: 'shuriken', pos: PLACES[1] }], ['maxShurikenUp', { shurikenMax: 6, gained: true }]]);
  });

  it('dead, too far above or below, or too far away: nothing', () => {
    const list = [find(1, v(0, 0, 5))];
    const none = (pos: Vec3, alive = true) => {
      const t = touch(list, pos, alive);
      expect([t.any, t.said, t.finds.takenIds(), t.finds.max]).toEqual([false, [], [], 5]);
    };
    none(v(0, 0, 5), false);
    none(v(0, 0, 5 + PICKUP_HEIGHT + 0.1));
    none(v(0, 0, 5 - PICKUP_HEIGHT - 0.1));
    none(v(PICKUP_RADIUS + 0.1, 0, 5));
    for (const dy of [PICKUP_HEIGHT - 0.1, 0.1 - PICKUP_HEIGHT]) expect(touch(list, v(0, 0, 5 + dy)).any).toBe(true);
  });

  it('two in one step: each counts, each with its own events', () => {
    const { any, said, finds } = touch([find(4, HOME), find(2, HOME)], HOME, true, 3);
    expect(any).toBe(true);
    expect(said).toEqual([
      ['findTaken', { id: 4, kind: 'shuriken', pos: HOME }], ['maxShurikenUp', { shurikenMax: 4, gained: true }],
      ['findTaken', { id: 2, kind: 'shuriken', pos: HOME }], ['maxShurikenUp', { shurikenMax: 5, gained: true }],
    ]);
    expect(finds.takenIds()).toEqual([2, 4]);
  });

  it('he has thrown two: one more fits in his hand, and only that one came back', () => {
    const p = page();
    expect(p.hand()).toEqual([5, 5]);
    p.throwOne();
    p.throwOne();
    expect(p.hand()).toEqual([3, 5]);
    p.go(PLACES[1]);
    expect(p.hand()).toEqual([4, 6]);
  });

  it('a level without finds: `step` emits nothing', () => {
    const level = makeLevel();
    delete level.finds;
    const p = page(null, level);
    p.go(PLACES[1]);
    p.run(1);
    expect([p.said, p.finds.takenIds(), p.hand()]).toEqual([[['set', 5]], [], [5, 5]]);
  });
});

describe('it is his for the rest of the run', () => {
  it('a death afterwards: still his, it does not come back, and his hand is full with the new number', () => {
    const p = page();
    p.go(PLACES[1]);
    p.throwOne();
    p.die(PLACES[1]); // (he comes back on the very spot)
    expect(p.hand()).toEqual([6, 6]);
    p.run(2);
    expect(p.said).toEqual([['set', 5], ['findTaken', 1], ['gained', 6], ['set', 6]]);
    expect([p.finds.takenIds(), p.hand()]).toEqual([[1], [6, 6]]);
  });

  it('a reload in the step after it: the same maximum, and the level no longer holds it', () => {
    const p = page();
    expect(p.disk()).toBeNull();
    p.go(PLACES[1]); // (one step)
    const q = page(p.disk());
    expect([ids(q.level), q.finds.max, q.hand()]).toEqual([[2, 3, 4], 6, [6, 6]]);
    q.go(PLACES[1]);
    expect(q.said).toEqual([['set', 6]]);
  });

  it('an old save, with neither field: 5; the first two finds make it 6 and 7, the others fill his hand; never 8, and "one more" twice', () => {
    expect([OLD_RUN_SHURIKENS, COMBAT.shurikenCeiling]).toEqual([5, 7]);
    const p = page(save());
    expect(p.hand()).toEqual([5, 5]);
    p.throwOne();
    p.throwOne();
    p.go(PLACES[1]);
    expect(p.hand()).toEqual([4, 6]); // (the new one only)
    p.go(PLACES[2]);
    expect(p.hand()).toEqual([5, 7]);
    for (const id of [3, 4]) {
      p.throwOne();
      expect(p.hand()[0]).toBeLessThan(7);
      p.go(PLACES[id]);
      expect(p.hand()).toEqual([7, 7]);
    }
    expect(p.said).toEqual([['set', 5], ['findTaken', 1], ['gained', 6], ['findTaken', 2], ['gained', 7], ['findTaken', 3], ['set', 7], ['findTaken', 4], ['set', 7]]);
    expect([p.finds.takenIds(), p.hand()]).toEqual([[1, 2, 3, 4], [7, 7]]);
    expect(page(p.disk()).hand()).toEqual([7, 7]);
  });

  it('a run that began with 3: 3, then 4, 5, 6 and 7', () => {
    const p = page(save({ startShurikens: 3 }));
    expect(p.hand()).toEqual([3, 3]);
    for (const id of [1, 2, 3, 4]) {
      p.go(PLACES[id]);
      expect(p.hand()).toEqual([3 + id, 3 + id]);
    }
    expect(JSON.parse(p.disk()!)).toMatchObject({ finds: [1, 2, 3, 4], startShurikens: 3 });
  });

  it('a new run: no finds, everything in its place, and it writes down what it began with', () => {
    page(save({ finds: [1, 2, 3, 4], startShurikens: 3 }));
    const p = page();
    expect([ids(p.level), p.finds.takenIds(), p.hand()]).toEqual([[1, 2, 3, 4], [], [COMBAT.shurikenMax, COMBAT.shurikenMax]]);
    const s = parseSave(p.snapshot(), KEY)!;
    expect([s.finds, s.startShurikens]).toEqual([undefined, COMBAT.shurikenMax]);
  });
});

describe('the save', () => {
  it('damaged finds count as none, a damaged start as an old run; the rest loads', () => {
    for (const finds of ['x', null, 7, {}, [1, 'a'], [1, null]]) {
      const s = parseSave(save({ finds, startShurikens: 3 }), KEY)!;
      expect([s.time, s.deaths, s.finds, s.startShurikens]).toEqual([90, 2, undefined, 3]);
      expect(Finds.of({}, s).max).toBe(3);
    }
    for (const startShurikens of ['x', null, {}, [3], -1, 0, 2.5]) {
      const s = parseSave(save({ finds: [1], startShurikens }), KEY)!;
      expect([s.time, s.deaths, s.finds, s.startShurikens]).toEqual([90, 2, [1], undefined]);
      expect(Finds.of({}, s).max).toBe(OLD_RUN_SHURIKENS + 1);
    }
  });

  it('whatever it says, never above the ceiling; an id twice counts once', () => {
    expect(Finds.of({}, { startShurikens: 99 }).max).toBe(COMBAT.shurikenCeiling);
    const twice = Finds.of({}, { startShurikens: 3, finds: [2, 1, 2] });
    expect([twice.max, twice.takenIds()]).toEqual([3 + 2, [1, 2]]); // (two finds, not three)
  });

  it('an id the map does not have: it counts, and it is still in the next save', () => {
    const p = page(save({ finds: [900], startShurikens: 3 }));
    expect([ids(p.level), p.hand()]).toEqual([[1, 2, 3, 4], [4, 4]]);
    p.go(PLACES[2]);
    expect(p.hand()).toEqual([5, 5]);
    expect(JSON.parse(p.disk()!)).toMatchObject({ finds: [2, 900], startShurikens: 3 });
  });

  it('"Continue" on a newer map keeps both', () => {
    const s = parseSave(save({ finds: [1, 900], startShurikens: 3 }), KEY)!;
    const c = carryOver(s, MAP_EDITIONS.slice(1), makeLevel(), { standable: () => true, pastBoss: () => false });
    expect(c).toMatchObject({ finds: [1, 900], startShurikens: 3, edition: MAP_EDITIONS[MAP_EDITIONS.length - 1].edition });
  });
});

describe('the level check', () => {
  const beam = { id: 1, box: box3(4, 4.6, -1, 8, 5, 1), material: 'wood', tag: 'beam' } as Level['solids'][number];
  const problems = (finds: Find[]) => findProblems(makeLevel(finds, { solids: [beam] }));

  it('on the ground, and on a beam 5 m up: no problem', () => {
    expect(problems([find(1, HOME), find(2, v(6, 0, 5)), find(3, v(6, 0))])).toEqual([]); // (3: under the beam)
    expect(findProblems(makeLevel([]))).toEqual([]);
  });

  it('two with one id, and one in the air', () => {
    const doubled = problems([find(1, HOME), find(1, v(6, 0, 5))]);
    expect(doubled).toHaveLength(1);
    expect(doubled[0]).toContain('find 1');
    const air = problems([find(1, HOME), find(2, v(-6, 0, 5)), find(3, v(6, 0, 5.5))]);
    expect(air.map((s) => s.slice(0, 6))).toEqual(['find 2', 'find 3']);
  });
});

describe('the pause menu\u2019s count', () => {
  const quiet = { emit: () => undefined };
  const at = (pos: Vec3) => ({ pos, alive: () => true });

  it('what he has found of the finished journey\u2019s, also where the level does not hold them all yet; nothing where it hides none', () => {
    const f = Finds.of(makeLevel([find(1, PLACES[1]), find(2, PLACES[2])]), null);
    const before = f.secrets();
    expect(before).toEqual([{ kind: 'shuriken', found: 0, total: 4 }]);
    f.step(at(HOME), quiet);
    expect(f.secrets()).toBe(before);
    f.step(at(PLACES[1]), quiet);
    expect(f.secrets()).toEqual([{ kind: 'shuriken', found: 1, total: 4 }]);
    expect(Finds.of(makeLevel([]), null).secrets()).toEqual([]);
  });

  it('kept by the save, also for one this map no longer has; an old run counts its finds and not its shurikens; never more than the total', () => {
    const count = (taken: number[]) => Finds.of(makeLevel(), { finds: taken }).secrets()[0].found; // (no `startShurikens`: an old run)
    expect([count([]), count([2]), count([2, 99]), count([1, 2, 3, 4, 99])]).toEqual([0, 1, 2, 4]);
  });

  it('the journey never hides more than the count says (once all are placed: exactly as many)', { timeout: 120_000 }, () => {
    expect((buildJourney(1).finds ?? []).length).toBeLessThanOrEqual(JOURNEY_SECRETS.shuriken);
  });

  it('on the finished journey, after every lift and stretch, each find lies on something', { timeout: 120_000 }, () => {
    expect(findProblems(buildJourney(1))).toEqual([]);
  });
});
