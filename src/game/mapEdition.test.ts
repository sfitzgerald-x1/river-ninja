import { describe, expect, it } from 'vitest';
import { BOSS_ORDER, type Checkpoint, type EnemySpawn, type Fort, type Level } from '../core/contract';
import type { Vec3 } from '../core/math';
import { applySaveToLevel, levelShape, parseSave, serializeSave, RunStore, saveKey, type LockManagerLike, type RunSave, type SaveStorage } from './runSave';
import { MAP_EDITIONS, carryOver, currentEdition, editionToSave, editionsOf, unseenEditions, type MapEdition } from './mapEdition';
import type { RouteFacts } from './resume';
import { buildJourney } from '../world';
import { pastUnbeatenBoss, resumeAt, resumePoint, shrinesOf } from './resume';
import { RunTracker } from './run';
import { EventBus } from '../core/events';
import type { GameEvents } from '../core/contract';
import { cardKey } from './updateCard';

const KEY = { level: 'journey', seed: 1 };
const EDITIONS: MapEdition[] = [
  { edition: 1, news: '', changed: {} },
  { edition: 2, news: 'The sakura wood is a maze now.', changed: { groups: [20] } },
  { edition: 3, news: 'A bamboo valley.', changed: { ids: [[300, 399]] } },
];
const at = (z: number) => ({ x: 0, y: 0, z });
const enemy = (id: number, groupId: number) => ({ id, kind: 'ninja', groupId, pos: at(id), yaw: 0 }) as EnemySpawn;
const shrine = (id: number, z: number): Checkpoint => ({ id, shrine: true, pos: at(z), name: `s${id}` });
const court = (z: number) => ({ min: { x: -5, y: 0, z }, max: { x: 5, y: 5, z: z + 20 } });
const level = (o: Partial<Level> = {}) =>
  ({
    spawns: { player: at(0), playerYaw: 0, enemies: [enemy(100, 10), enemy(200, 20), enemy(201, 20), enemy(300, 30)] },
    checkpoints: [shrine(1, 10), shrine(2, 50), shrine(3, 150)],
    paths: [{ id: 'road', main: true, points: [at(0), at(300)] }],
    forts: [{ id: 1, bossSpawnId: 901, courtyard: court(100), bounds: court(100), entrances: [] }],
    ...o,
  }) as unknown as Level;
const save = (o: Partial<RunSave> = {}): RunSave => ({
  v: 1, ...KEY, shrine: 3, shrines: [1, 2, 3], pose: { x: 1, y: 0, z: 150, yaw: 0 }, time: 500, kills: 7.5, deaths: 2, bosses: 1,
  beaten: [{ fortId: 1, boss: 'banditKing' }], rung: [], abilities: ['berserk'], killed: [100, 200, 300, 999], counted: [100, 200, 300, 999], spent: [], savedAt: 0, ...o,
});
const facts = (l: Level, bad: number[] = []): RouteFacts => ({
  standable: (id) => !bad.includes(id),
  pastBoss: (id, b) => pastUnbeatenBoss(l, resumePoint(l, id, { pos: at(0), yaw: 0 }).pos, b),
});
const carried = (s: RunSave, l = level(), bad: number[] = []) => carryOver(s, unseenEditions(s, EDITIONS), l, facts(l, bad));

describe('which runs are asked', () => {
  it('an older edition or none at all is asked; today’s edition, no run, or a single edition is not', () => {
    expect(unseenEditions(save(), EDITIONS).map((e) => e.edition)).toEqual([2, 3]); // (no edition = the first)
    expect(unseenEditions(save({ edition: 2 }), EDITIONS).map((e) => e.news)).toEqual(['A bamboo valley.']);
    expect(unseenEditions(save({ edition: 3 }), EDITIONS)).toEqual([]);
    expect(unseenEditions(null, EDITIONS)).toEqual([]); // no run, a practice start, after a victory: the store loads none
    expect(unseenEditions(save(), MAP_EDITIONS.slice(0, 1))).toEqual([]); // (a map with one edition asks nobody)
    expect(unseenEditions(save(), MAP_EDITIONS)).toEqual(MAP_EDITIONS.slice(1)); // (however many there are)
  });
  it('an older page that saves a newer run leaves its edition as it is, so nobody is asked twice', () => {
    const older = EDITIONS.slice(0, 2); // (a page from before edition 3, still open)
    expect([editionToSave(null, older), editionToSave(save(), older), editionToSave(save({ edition: 2 }), EDITIONS)]).toEqual([2, 2, 3]);
    const kept = save({ edition: editionToSave(save({ edition: 3 }), older) });
    expect([kept.edition, unseenEditions(parseSave(serializeSave(kept), KEY), EDITIONS)]).toEqual([3, []]);
  });
  it('the editions are numbered 1, 2, 3 …, and each after the first says what is new', () => {
    MAP_EDITIONS.forEach((e, i) => expect([e.edition, !!e.news]).toEqual([i + 1, i > 0]));
    expect(currentEdition(editionsOf('ascent'))).toBe(1);
  });
});

describe('Continue', () => {
  it('keeps the shrine, powers, clock, score, deaths and bosses, and is on today’s edition', () => {
    const s = save();
    const c = carried(s);
    expect(c).toMatchObject({ shrine: 3, shrines: [1, 2, 3], pose: s.pose, time: 500, kills: 7.5, deaths: 2, bosses: 1, beaten: s.beaten, abilities: ['berserk'], edition: 3 });
    expect(unseenEditions(parseSave(serializeSave(c), KEY), EDITIONS)).toEqual([]);
  });
  it('in the changed parts the enemies stand again, and a reused id removes nobody', () => {
    const l = level();
    const c = carried(save(), l);
    expect(c.killed).toEqual([100]); // 200: a changed group; 300: a changed range; 999: nobody has it today
    applySaveToLevel(l, c);
    expect(l.spawns.enemies.map((e) => e.id)).toEqual([200, 201, 300]);
    expect(carried(save({ edition: 2 })).killed).toEqual([100, 200]); // edition 2 was already seen
  });
  it('the old kills stay counted and are not counted twice', () => {
    const bus = new EventBus<GameEvents>();
    const run = new RunTracker(bus, () => 1);
    run.start();
    run.restore(carried(save()));
    const kill = (targetId: number) => bus.emit('hit', { targetId, attackerId: 1, killed: true, kind: 'swipe', damage: 9, pos: at(0) } as unknown as GameEvents['hit']);
    const before = run.snapshot().kills;
    kill(200);
    expect(run.snapshot().kills).toBe(before);
    kill(201);
    expect(run.snapshot().kills).toBeGreaterThan(before);
  });
  it('a moved shrine is still his, where it stands now', () => {
    const l = level({ checkpoints: [shrine(1, 10), shrine(2, 50), shrine(3, 260)] });
    const c = carried(save(), l);
    expect(c.shrine).toBe(3);
    expect(resumePoint(l, c.shrine, { pos: at(0), yaw: 0 }).pos.z).toBe(260);
  });
  it('a shrine that is gone, unsafe or past an unbeaten boss: the latest reached one without a fault, else the start', () => {
    const gone = level({ checkpoints: [shrine(1, 10), shrine(2, 50)] });
    expect(carried(save(), gone)).toMatchObject({ shrine: 2, shrines: [1, 2], pose: null });
    expect(carried(save(), level(), [3, 2]).shrine).toBe(1);
    expect(carried(save({ beaten: [], bosses: 0 }))).toMatchObject({ shrine: 2, shrines: [1, 2] });
    expect(carried(save(), level(), [1, 2, 3]).shrine).toBeNull();
    expect(carried(save({ shrine: null, shrines: [] })).shrine).toBeNull();
  });
  it('a retired shrine: the one the table names, though another reached one is nearer; an exit is carried like a shrine', () => {
    const l = level({ checkpoints: [shrine(1, 10), shrine(2, 50)], retiredShrines: [{ id: 3, to: 1 }] });
    expect(carried(save(), l)).toMatchObject({ shrine: 1, shrines: [1, 2], pose: null });
    const exits = level({ checkpoints: [shrine(1, 10), shrine(2, 50), { id: 9, pos: at(260), bossExit: 1 }], retiredShrines: [{ id: 3, to: 9 }] });
    expect(carried(save(), exits)).toMatchObject({ shrine: 9, shrines: [1, 2, 9] });
  });
});

/**
 * Is a place beyond a court on the road: does the way to it from the run's start lead through that court? Worked out from the main
 * paths alone, never from which place lies farther north (that is `pastUnbeatenBoss`). Not by the length of the way either: the palace
 * has two ways to the Shogun, and its last shrines lie farther along the long one than his court along the short one.
 * The level lists its paths in no walking order and with gaps (an arena's floor, a jump), so they are joined into one tree from the
 * start: along each path in steps of 2 m, and from path to path always where the gap to what is joined already is smallest.
 */
function roadOf(l: Level): (to: Vec3, court: Fort['courtyard']) => boolean {
  const flat = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.z - b.z);
  const between = (a: Vec3, b: Vec3, t: number): Vec3 => ({ x: a.x + (b.x - a.x) * t, y: 0, z: a.z + (b.z - a.z) * t });
  const steps = (a: Vec3, b: Vec3, m: number) => {
    const n = Math.max(1, Math.ceil(flat(a, b) / m));
    return Array.from({ length: n }, (_, k) => between(a, b, (k + 1) / n));
  };
  const road = (l.paths ?? []).filter((p) => p.main).flatMap((p, path) => p.points.flatMap((q, i) => steps(p.points[i - 1] ?? q, q, 2)).map((at) => ({ at, path })));
  const nearest = (to: Vec3) => road.reduce((best, q, i) => (flat(q.at, to) < flat(road[best].at, to) ? i : best), 0);
  const before = road.map(() => -1), gap = road.map(() => Infinity), left = new Set(road.keys());
  gap[nearest(l.spawns.player)] = 0;
  while (left.size) {
    let i = -1;
    for (const j of left) if (i < 0 || gap[j] < gap[i]) i = j;
    left.delete(i);
    for (const j of left) {
      const d = Math.abs(i - j) === 1 && road[i].path === road[j].path ? 0 : flat(road[i].at, road[j].at);
      if (d < gap[j]) [gap[j], before[j]] = [d, i];
    }
  }
  return (to, court) => {
    const inside = (q: Vec3) => q.x >= court.min.x && q.x <= court.max.x && q.z >= court.min.z && q.z <= court.max.z;
    // (a shrine beside the road belongs to the road's nearest place)
    for (let i = nearest(to); before[i] >= 0; i = before[i]) if (steps(road[i].at, road[before[i]].at, 0.5).some(inside)) return true;
    return false;
  };
}

describe('the real journey', () => {
  it('no shrine a player can have reached counts as past a boss he has not beaten, and every later one does', () => {
    const l = buildJourney(1);
    const beyond = roadOf(l);
    const bossOf = (f: Fort) => l.spawns.enemies.filter((e) => e.id === f.bossSpawnId).map((e) => e.boss ?? 'shogun')[0];
    const forts = BOSS_ORDER.flatMap((b) => l.forts.filter((f) => bossOf(f) === b));
    expect(forts.map(bossOf)).toEqual(BOSS_ORDER);
    const named = (c: Checkpoint) => `${c.id} ${c.name}`;
    const past = (beaten: number) => shrinesOf(l).filter((c) => pastUnbeatenBoss(l, c.pos, forts.slice(0, beaten).map((f) => ({ fortId: f.id })))).map(named);
    // with n beaten: those beyond the court of the next one
    const later = forts.map((f) => shrinesOf(l).filter((c) => beyond(c.pos, f.courtyard)).map(named));
    later.forEach((names, n) => expect(past(n), `${n} beaten`).toEqual(names));
    expect(past(forts.length)).toEqual([]);
    // (there are such shrines: one before the first boss, one after each of the first three)
    expect(later[0].length).toBeLessThan(shrinesOf(l).length);
    for (const names of later.slice(0, 3)) expect(names.length).toBeGreaterThan(0);
  }, 120_000);
});

describe('levelShape', () => {
  it('changes when the ground rises on the same grid', () => {
    const t = (h: number) => ({ terrain: { originX: 0, originZ: 0, cellSize: 1, cols: 2, rows: 2, heights: [0, 0, h, h] } }) as unknown as Level;
    expect(levelShape(t(12))).not.toBe(levelShape(t(0)));
    expect(levelShape(t(0))).toBe(levelShape(t(0)));
  });
});

describe('two tabs and the store', () => {
  const memory = (): SaveStorage & { map: Map<string, string> } => {
    const map = new Map<string, string>();
    return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
  };
  const oneLock = (): LockManagerLike => {
    let held = false;
    return {
      request: async (_n: string, _o: unknown, cb: (l: unknown) => unknown) => {
        if (held) return cb(null);
        held = true;
        try {
          return await cb({});
        } finally {
          held = false;
        }
      },
    } as unknown as LockManagerLike;
  };
  it('“Continue” is saved as it is pressed: a reload before he appears asks nobody again and finds the same run (Sol)', async () => {
    const mem = memory(), locks = oneLock(), l = level();
    mem.map.set(saveKey(KEY), serializeSave(save({ killed: [100, 200, 300] })));
    const page = () => { const store = new RunStore(mem, KEY, false, locks), read = store.load()!; return { store, read, unseen: unseenEditions(read, EDITIONS) }; };
    const first = page(), other = page();
    const accepted = carryOver(first.read, first.unseen, l, facts(l));
    expect(first.store.write(accepted), 'without the lock nothing is written').toBe(false);
    await first.store.acquire();
    await other.store.acquire();
    expect([other.store.write(accepted), first.store.write(accepted)], 'only the tab that holds the save').toEqual([false, true]);
    const again = page();
    expect([first.unseen.length, again.unseen]).toEqual([2, []]);
    const plain = (s: RunSave) => ({ ...s, rev: 0, savedAt: 0 });
    expect(plain(carryOver(again.read, again.unseen, l, facts(l)))).toEqual(plain(accepted));
    expect([again.read.killed, resumeAt(l, again.read, facts(l))]).toEqual([[100], resumeAt(l, accepted, facts(l))]);
  });
  it('the first tab’s answer moves the save on; the second tab’s answer changes nothing stored', async () => {
    const mem = memory();
    mem.map.set(saveKey(KEY), serializeSave(save()));
    const locks = oneLock();
    const [a, b] = [new RunStore(mem, KEY, false, locks), new RunStore(mem, KEY, false, locks)];
    const [inA, inB] = [a.load()!, b.load()!];
    expect(unseenEditions(inA, EDITIONS)).toHaveLength(2);
    expect(unseenEditions(inB, EDITIONS)).toHaveLength(2);
    await a.acquire();
    await b.acquire();
    b.write(carried(inB)); // Continue in the tab without the lock
    b.clear(false); // Start fresh there
    expect(unseenEditions(parseSave(mem.map.get(saveKey(KEY))!, KEY), EDITIONS)).toHaveLength(2);
    a.write(carried(inA)); // Continue
    expect(unseenEditions(new RunStore(mem, KEY, false, locks).load(), EDITIONS)).toEqual([]);
    a.clear(false); // Start fresh
    expect(new RunStore(mem, KEY, false, locks).load()).toBeNull();
  });
});

describe('the card’s keys', () => {
  it('Enter takes the highlighted choice; the left hand can move and choose', () => {
    expect(cardKey('Enter', 'fresh')).toEqual({ take: 'fresh' });
    expect(cardKey('KeyD', 'fresh')).toEqual({ focus: 'continue' });
    expect(cardKey('Tab', 'continue')).toEqual({ focus: 'fresh' });
    expect(cardKey('Space', 'continue')).toEqual({ take: 'continue' });
    expect(cardKey('KeyW', 'fresh')).toBeNull();
  });
});
