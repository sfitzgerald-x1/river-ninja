// The hidden shurikens (finds.ts): his at once, kept through deaths and reloads, never more than the ceiling. The real player,
// combat, save and rewind, in the game's order (main.ts).
import { describe, expect, it } from 'vitest';
import { BarredGates } from '../core/barredGates';
import type { Actor, BarredGate, Find, GameEvents, Level, SimContext, Solid } from '../core/contract';
import { BODY_SIZE, CROUCH_HEIGHT, FIXED_DT } from '../core/contract';
import { emptyInput, scriptedInput } from '../core/input';
import { box3, type Box3, type Vec3 } from '../core/math';
import { Sim } from '../core/sim';
import { terrainFromFn } from '../core/terrain';
import { buildJourney } from '../world';
import type { Player } from '../mechanics/player';
import { COMBAT } from '../mechanics/shared/tuning';
import { FIND_BELOW, FIND_RADIUS, Finds, JOURNEY_SECRETS, NEW_RUN_SHURIKENS, OLD_RUN_SHURIKENS, findProblems } from './finds';
import { MAP_EDITIONS, carryOver } from './mapEdition';
import { PICKUP_HEIGHT, Pickups } from './pickups';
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
  const hidden = level.finds?.length ?? 0;
  if (saved) applySaveToLevel(level, saved);
  const player = components.createPlayer(sim, level) as Player;
  const pickups = Pickups.of(level);
  const finds = Finds.of(level, saved, hidden);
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
    const s = JSON.parse(save()) as RunSave;
    return serializeSave({ ...s, ...finds.saved() });
  };
  const step = (input = emptyInput()) => {
    sim.step(input, FIXED_DT);
    pickups.step(player, sim.events);
    if (finds.step(player, sim.physics, sim.events)) disk = snapshot();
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

/** A stand-in for him: a body with its feet at `pos`. */
const stand = (pos: Vec3, alive = true, height = BODY_SIZE.player.height) => {
  const r = BODY_SIZE.player.radius;
  return { pos, alive: () => alive, bounds: () => box3(pos.x - r, pos.y, pos.z - r, pos.x + r, pos.y + height, pos.z + r) };
};
const FREE = { lineOfSight: () => true, groundHeight: () => ({ y: 0 }) };
const quiet = { emit: () => undefined };

/** `Finds` alone, with a stand-in for him and nothing in the way. */
function touch(list: Find[], pos: Vec3, alive = true, start = 5) {
  const said: unknown[] = [];
  const finds = new Finds(list, start, list.length);
  const any = finds.step(stand(pos, alive), FREE, { emit: (type, payload) => void said.push([type, payload]) });
  return { any, said, finds };
}

describe('taking a find', () => {
  it('at full HP: once, `findTaken` and then `maxShurikenUp`', () => {
    const p = page();
    expect(p.player.hp()).toBe(p.player.maxHp());
    p.go(PLACES[1]);
    p.run(1);
    expect(p.said).toEqual([['set', 3], ['findTaken', 1], ['gained', 4]]);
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
    none(v(0, 0, 5 - FIND_BELOW - 0.1)); // (from below only half as far as a pip: he comes up to it)
    none(v(FIND_RADIUS + 0.1, 0, 5));
    for (const dy of [PICKUP_HEIGHT - 0.1, 0.1 - FIND_BELOW]) expect(touch(list, v(0, 0, 5 + dy)).any).toBe(true);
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
    expect(p.hand()).toEqual([3, 3]);
    p.throwOne();
    p.throwOne();
    expect(p.hand()).toEqual([1, 3]);
    p.go(PLACES[1]);
    expect(p.hand()).toEqual([2, 4]);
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

describe('never through a wall or a floor', () => {
  const solid = (box: Box3) => ({ id: 1, box, material: 'wood' }) as Solid;
  /** Does he, with his feet at `feet`, take the one find of a level with this one solid? */
  const takes = (box: Box3, at: Vec3, feet: Vec3, height?: number): boolean => {
    const level = makeLevel([find(1, at)], { solids: [solid(box)] });
    return Finds.of(level, null, 1).step(stand(feet, true, height), new Sim(level).physics, quiet);
  };

  it('0.8 m from it with a wall between: nothing; round the wall: his', () => {
    const p = page(null, makeLevel([find(1, PLACES[1])], { solids: [solid(box3(10.3, 0, -2, 10.4, 3, 2))] }));
    p.go(v(10.8, 0));
    p.run(0.5);
    expect([p.said, p.finds.takenIds()]).toEqual([[['set', 3]], []]);
    p.go(v(9.2, 0));
    expect(p.said).toEqual([['set', 3], ['findTaken', 1], ['gained', 4]]);
  });

  it('on a deck over his head: nothing, also crouched under a low one; on the deck: his', () => {
    const deck = (top: number) => box3(-3, top - 0.08, -3, 3, top, 3);
    expect(takes(deck(1.8), v(0, 0, 1.8), HOME)).toBe(false);
    expect(takes(deck(1.8), v(0, 0, 1.8), v(0.8, 0))).toBe(false);
    expect(takes(deck(1.8), v(0, 0, 1.8), v(0.8, 0, 1.8))).toBe(true);
    expect(takes(deck(1.2), v(0, 0, 1.2), v(0.8, 0), CROUCH_HEIGHT)).toBe(false);
  });

  it('its place set 0.3 m too low, under a thin deck, which the level check allows: his on the deck, not from under it', () => {
    const deck = box3(-3, 1.16, -3, 3, 1.2, 3);
    const low = v(0, 0, 1.2 - 0.299);
    expect(findProblems(makeLevel([find(1, low)], { solids: [solid(deck)] }))).toEqual([]);
    expect([takes(deck, low, v(0.5, 0, 1.2)), takes(deck, low, v(0.5, 0), CROUCH_HEIGHT)]).toEqual([true, false]);
  });

  it('on a stone close under a thin deck: his from beside the stone, not from on the deck', () => {
    const under = v(0, 0, 1), deck = box3(-3, 1.2, -3, 3, 1.24, 3), stone = box3(-0.2, 0, -0.2, 0.2, 1, 0.2);
    const level = makeLevel([find(1, under)], { solids: [solid(deck), { ...solid(stone), id: 2 }] });
    expect(findProblems(level)).toEqual([]);
    const takes = (feet: Vec3, height?: number) => Finds.of(level, null, 1).step(stand(feet, true, height), new Sim(level).physics, quiet);
    expect([takes(v(0.5, 0, 1.24)), takes(v(0, 0, 1.24)), takes(v(0.6, 0), CROUCH_HEIGHT)]).toEqual([false, false, true]);
  });

  it('on a stone: his from the ground beside it, up to 1 m', () => {
    const stone = (top: number) => box3(-0.2, 0, -0.2, 0.2, top, 0.2);
    expect(takes(stone(0.4), v(0, 0, 0.4), v(0.6, 0))).toBe(true);
    expect(takes(stone(0.95), v(0, 0, 0.95), v(0.6, 0))).toBe(true);
    expect(takes(stone(1.5), v(0, 0, 1.5), v(0.6, 0))).toBe(false); // (over 1 m: he has to get up to it, FIND_BELOW)
  });

  it('behind a low wall that only his head sees over: his; behind a higher one: nothing', () => {
    const wall = (top: number) => box3(0.25, 0, -3, 0.35, top, 3);
    expect([takes(wall(0.75), HOME, v(0.6, 0)), takes(wall(1.2), HOME, v(0.6, 0))]).toEqual([true, false]);
  });

  it('a shut barred gate between them: nothing; once it is open: his', () => {
    const gate: BarredGate = { id: 7, bar: [box3(-2, 0, 0.4, 2, 4, 0.5)], court: box3(-5, -0.5, -5, 5, 3, 0.4), groups: [] };
    const behind = (opened: number[]): boolean => {
      const level = makeLevel([find(1, HOME)], { barredGates: [gate] });
      const sim = new Sim(level);
      new BarredGates(sim, { opened });
      return Finds.of(level, null, 1).step(stand(v(0, 0.9)), sim.physics, quiet);
    };
    expect([behind([]), behind([7])]).toEqual([false, true]);
  });

  it('the collision is asked only about a find within his reach, and not about one he has', () => {
    let asked = 0;
    const sight = { ...FREE, lineOfSight: () => { asked++; return true; } };
    const finds = new Finds(FOUR(), 5, 4);
    finds.step(stand(HOME), sight, quiet);
    expect(asked).toBe(0);
    for (let i = 0; i < 3; i++) finds.step(stand(PLACES[1]), sight, quiet);
    expect(asked).toBe(2); // (the room over it, and his line to it; once, as then he has it)
  });
});

describe('it is his for the rest of the run', () => {
  it('a death afterwards: still his, it does not come back, and his hand is full with the new number', () => {
    const p = page();
    p.go(PLACES[1]);
    p.throwOne();
    p.die(PLACES[1]); // (he comes back on the very spot)
    expect(p.hand()).toEqual([4, 4]);
    p.run(2);
    expect(p.said).toEqual([['set', 3], ['findTaken', 1], ['gained', 4], ['set', 4]]);
    expect([p.finds.takenIds(), p.hand()]).toEqual([[1], [4, 4]]);
  });

  it('a reload in the step after it: the same maximum, and the level no longer holds it', () => {
    const p = page();
    expect(p.disk()).toBeNull();
    p.go(PLACES[1]); // (one step)
    const q = page(p.disk());
    expect([ids(q.level), q.finds.max, q.hand()]).toEqual([[2, 3, 4], 4, [4, 4]]);
    q.go(PLACES[1]);
    expect(q.said).toEqual([['set', 4]]);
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

  it('the valleys bring the four in any order: whoever began with 5 ends at 7, never above; with 3 he gets there with the last (the captain)', () => {
    const orders = (left: number[]): number[][] => (left.length ? left.flatMap((id) => orders(left.filter((o) => o !== id)).map((rest) => [id, ...rest])) : [[]]);
    for (const [start, hands] of [[5, [5, 6, 7, 7, 7]], [3, [3, 4, 5, 6, 7]], [undefined, [5, 6, 7, 7, 7]]] as const)
      for (const order of orders([1, 2, 3, 4])) {
        // (each valley a new map: the run is saved on the one before and loaded on this one, which hides one more)
        const seen: number[] = [Finds.of({}, { startShurikens: start }, 1).max];
        for (let n = 1; n <= 4; n++) {
          const id = order[n - 1], on = Finds.of(makeLevel([find(id, PLACES[id])]), { startShurikens: start, finds: order.slice(0, n - 1) }, n);
          on.step(stand(PLACES[id]), FREE, quiet);
          seen.push(on.max);
        }
        expect(seen, `began with ${start ?? 'an old save'}, in the order ${order}`).toEqual(hands);
      }
  });

  it('the day a new run begins with fewer, one that goes on keeps what it has; an old save too (the captain)', () => {
    const began = page();
    began.go(PLACES[2]);
    const has = began.hand(), disk = began.disk(), today = COMBAT as { shurikenMax: number }, was = today.shurikenMax;
    try {
      today.shurikenMax = 3;
      expect([has, page(disk).hand()]).toEqual([[NEW_RUN_SHURIKENS + 1, NEW_RUN_SHURIKENS + 1], [NEW_RUN_SHURIKENS + 1, NEW_RUN_SHURIKENS + 1]]);
      expect([page(save()).hand(), page(save({ finds: [1] })).hand()], 'an old save').toEqual([[OLD_RUN_SHURIKENS, OLD_RUN_SHURIKENS], [OLD_RUN_SHURIKENS + 1, OLD_RUN_SHURIKENS + 1]]);
    } finally {
      today.shurikenMax = was;
    }
  });

  it('a new run begins with 3 and has 7 with all four finds (the user)', () => {
    expect([Finds.of({ finds: FOUR() }, null, 4).max, NEW_RUN_SHURIKENS + 4]).toEqual([3, COMBAT.shurikenCeiling]);
  });

  it('a new run: no finds, everything in its place, and it writes down what it began with', () => {
    page(save({ finds: [1, 2, 3, 4], startShurikens: 3 }));
    const p = page();
    expect([ids(p.level), p.finds.takenIds(), p.hand()]).toEqual([[1, 2, 3, 4], [], [NEW_RUN_SHURIKENS, NEW_RUN_SHURIKENS]]);
    const s = parseSave(p.snapshot(), KEY)!;
    expect([s.finds, s.startShurikens]).toEqual([undefined, NEW_RUN_SHURIKENS]);
  });
});

describe('the save', () => {
  it('damaged finds count as none, a damaged start as an old run; the rest loads', () => {
    for (const finds of ['x', null, 7, {}, [1, 'a'], [1, null]]) {
      const s = parseSave(save({ finds, startShurikens: 3 }), KEY)!;
      expect([s.time, s.deaths, s.finds, s.startShurikens]).toEqual([90, 2, undefined, 3]);
      expect(Finds.of({}, s, 0).max).toBe(3);
    }
    for (const startShurikens of ['x', null, {}, [3], -1, 0, 2.5]) {
      const s = parseSave(save({ finds: [1], startShurikens }), KEY)!;
      expect([s.time, s.deaths, s.finds, s.startShurikens]).toEqual([90, 2, [1], undefined]);
      expect(Finds.of({}, s, 1).max).toBe(OLD_RUN_SHURIKENS + 1);
    }
  });

  it('a save that does not say what he began with: the old 5 where the level hides finds, else what every run begins with', () => {
    expect([Finds.of({}, {}, 1).start, Finds.of({}, {}, 0).start]).toEqual([OLD_RUN_SHURIKENS, COMBAT.shurikenMax]);
  });

  it('whatever it says, never above the ceiling; an id twice counts once', () => {
    expect(Finds.of({}, { startShurikens: 99 }, 0).max).toBe(COMBAT.shurikenCeiling);
    const twice = Finds.of({}, { startShurikens: 3, finds: [2, 1, 2] }, 0);
    expect([twice.max, twice.takenIds()]).toEqual([3 + 2, [1, 2]]); // (two finds, not three)
  });

  it('an id the map does not have: it counts, and it is still in the next save', () => {
    const p = page(save({ finds: [900], startShurikens: 3 }));
    expect([ids(p.level), p.hand()]).toEqual([[1, 2, 3, 4], [4, 4]]);
    p.go(PLACES[2]);
    expect(p.hand()).toEqual([5, 5]);
    expect(JSON.parse(p.disk()!)).toMatchObject({ finds: [2, 900], startShurikens: 3 });
  });

  it('a level that hides none: neither field in a new run; a run that has finds already keeps both', () => {
    const fields = (stored: string | null, level: Level) => {
      const { finds, startShurikens } = JSON.parse(page(stored, level).snapshot()) as RunSave;
      return [finds, startShurikens];
    };
    expect(fields(null, makeLevel([]))).toEqual([undefined, undefined]);
    expect(fields(save(), makeLevel([]))).toEqual([undefined, undefined]);
    expect(fields(save({ finds: [2, 1], startShurikens: 3 }), makeLevel([]))).toEqual([[1, 2], 3]);
    expect(fields(save({ startShurikens: 3 }), makeLevel())).toEqual([undefined, 3]);
    expect(fields(save({ finds: [1, 2, 3, 4], startShurikens: 3 }), makeLevel())).toEqual([[1, 2, 3, 4], 3]); // (none left in the level)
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
  it('what he has found of those this map hides; nothing where it hides none', () => {
    const f = Finds.of(makeLevel([find(1, PLACES[1]), find(2, PLACES[2])]), null, 2);
    const before = f.secrets();
    expect(before).toEqual([{ kind: 'shuriken', found: 0, total: 2 }]);
    f.step(stand(HOME), FREE, quiet);
    expect(f.secrets()).toBe(before);
    f.step(stand(PLACES[1]), FREE, quiet);
    expect(f.secrets()).toEqual([{ kind: 'shuriken', found: 1, total: 2 }]);
    expect(Finds.of(makeLevel([find(1, PLACES[1])]), null, 1).secrets(), 'the first valley with one').toEqual([{ kind: 'shuriken', found: 0, total: 1 }]);
    expect(Finds.of(makeLevel([]), null, 0).secrets()).toEqual([]);
  });

  it('the wells he has drunk from come first, where the level has any; the same list until either number changes', () => {
    const f = Finds.of(makeLevel(), null, 4);
    const row = (kind: string, found: number) => ({ kind, found, total: 4 });
    const none = f.secrets(0);
    expect(none).toEqual([row('wellspring', 0), row('shuriken', 0)]);
    expect(f.secrets(0)).toBe(none);
    expect(f.secrets(1)).toEqual([row('wellspring', 1), row('shuriken', 0)]);
    f.step(stand(PLACES[1]), FREE, quiet);
    expect(f.secrets(5), 'never more than the total').toEqual([row('wellspring', 4), row('shuriken', 1)]);
    expect(f.secrets(null)).toEqual([row('shuriken', 1)]);
    expect(Finds.of(makeLevel([]), null, 0).secrets(2)).toEqual([row('wellspring', 2)]);
  });

  it('kept by the save; one from another map is not counted as one of this map\u2019s; an old run counts its finds and not its shurikens', () => {
    const count = (taken: number[]) => Finds.of(makeLevel(), { finds: taken }, 4).secrets()[0].found; // (no `startShurikens`: an old run)
    expect([count([]), count([2]), count([2, 99]), count([1, 2, 3, 4, 99])]).toEqual([0, 1, 1, 4]);
  });

  it('all four taken: 4 of 4, and still after a reload; a level that hides none has no row, also with finds in the save', () => {
    const all = [{ kind: 'shuriken', found: 4, total: 4 }];
    const p = page();
    for (const id of [1, 2, 3, 4]) p.go(PLACES[id]);
    expect(p.finds.secrets()).toEqual(all);
    const q = page(p.disk());
    const row = q.finds.secrets();
    expect([ids(q.level), row]).toEqual([[], all]);
    q.run(0.1);
    expect(q.finds.secrets()).toBe(row);
    expect(page(p.disk(), makeLevel([])).finds.secrets()).toEqual([]);
  });

  it('winter cave: no guard loaded is not a kill; a fallen guardian releases the shuriken once', () => {
    const level = makeLevel([{ ...find(704, HOME), guardId: 2438 }]);
    const finds = Finds.of(level, null, 1), p = stand(HOME);
    const hints: string[] = [], killed = new Set([2437]);
    const touch = () => finds.step(p, FREE, quiet, killed, text => hints.push(text));
    expect([touch(), touch(), finds.takenIds()]).toEqual([false, false, []]);
    expect(hints).toEqual(['Defeat the knight first']);
    killed.add(2438);
    expect([touch(), touch(), finds.takenIds()]).toEqual([true, false, [704]]);
  });

  it('winter cave: the guard and the lock rewind together; an old find is never taken twice', () => {
    for (const [killed, owned] of [[false, false], [true, false], [false, true]]) {
      const level = makeLevel([{ ...find(704, HOME), guardId: 2438 }]);
      level.spawns.enemies.push({ kind: 'ninja', class: 'heavy', id: 2438, groupId: 2611, pos: PLACES[1], yaw: 0 });
      const saved = parseSave(save({ killed: killed ? [2438] : [], finds: owned ? [704] : [] }), KEY)!;
      applySaveToLevel(level, saved);
      const finds = Finds.of(level, saved, 1);
      expect(level.spawns.enemies.length).toBe(killed ? 0 : 1);
      expect(finds.step(stand(HOME), FREE, quiet, new Set(pointOf(saved).killed))).toBe(killed && !owned);
      expect(finds.takenIds()).toEqual(killed || owned ? [704] : []);
    }
  });

  it('the journey never hides more than the count says (once all are placed: exactly as many)', { timeout: 120_000 }, () => {
    expect((buildJourney(1).finds ?? []).length).toBeLessThanOrEqual(JOURNEY_SECRETS.shuriken);
  });

  it('on the finished journey, after every lift and stretch, each find lies on something', { timeout: 120_000 }, () => {
    const level = buildJourney(1);
    expect(findProblems(level)).toEqual([]);
    expect(level.finds?.find(f => f.id === 704)?.guardId).toBe(2438);
  });
});
