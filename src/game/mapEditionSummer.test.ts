// THE SUMMER EDITION (the maze and the walled village), for a run saved on the map before it: whichever shrine he had last reached,
// "Continue" puts him at a safe place on the right side of the village and of every living boss; whoever the update moved or replaced
// stands again, the dead of the unchanged parts stay dead, and nobody scores twice.
// The old map is the level with the four switches off, the new one with all of them on, so this holds before and after they are on by
// default. Its number: the entry's in MAP_EDITIONS once it is there, else the next free one.
import { afterAll, describe, expect, it } from 'vitest';
import type { EnemySpawn, GameEvents, Level } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { BarredGates } from '../core/barredGates';
import { EventBus } from '../core/events';
import { emptyInput } from '../core/input';
import type { Vec3 } from '../core/math';
import { Sim } from '../core/sim';
import { buildJourney } from '../world';
import { FALLS_HILL_ON } from '../world/fallsHill';
import { SUMMER_TOWN, SUMMER_TOWN_ON, townRuns } from '../world/journey/summerTown';
import { SUMMER_WOOD_ON } from '../world/journey/summerWood';
import { RING_GROUND_ON } from '../world/ringGround';
import { quietStartProblem } from '../world/shrines';
import { MAP_EDITIONS, carryOver, currentEdition, unseenEditions, type MapEdition } from './mapEdition';
import edition1 from './mapRosters/edition1.json';
import edition2 from './mapRosters/edition2.json';
import { components } from './registry';
import { pastUnbeatenBoss, previousShrinePos, resolveResumePose, resumeAt, resumePoint, resumePointsOf, routeFacts } from './resume';
import { RunTracker } from './run';
import { applySaveToLevel, fortGroups, levelShape, parseSave, provenWins, resumePoseOf, serializeSave, type RunSave } from './runSave';
import { bossExitProblems, retiredShrineProblems } from './shrineBarriers';

const T = { timeout: 600_000 };
const KEY = { level: 'journey', seed: 1 };

// ---------------------------------------------------------------------------------------------------------------- the two maps
const SWITCHES = [SUMMER_TOWN_ON, SUMMER_WOOD_ON, RING_GROUND_ON, FALLS_HILL_ON];
const WERE = SWITCHES.map((s) => s.on);
afterAll(() => SWITCHES.forEach((s, k) => { s.on = WERE[k]; }));
const build = (on: boolean): Level => {
  for (const s of SWITCHES) s.on = on;
  return buildJourney(1);
};
const OLD = build(false);
const NEW = build(true);

// ---------------------------------------------------------------------------------------------------------------- the entry
/** the entry itself, once the captain has added it (group 205 is the rice camp's, and nobody else's) */
const LANDED = MAP_EDITIONS.find((e) => e.changed.groups?.includes(205));
const ENTRY: MapEdition = {
  edition: LANDED?.edition ?? currentEdition(MAP_EDITIONS) + 1,
  news: 'The summer wood is now a maze full of camps, and the village beyond it has a wall around it.',
  // the ford's ambush (201) and the bend's two (203), both gone; the village squad (202); the rice camp (205), the berserker (206), the maze's camps (210-212)
  changed: { groups: [201, 202, 203, 205, 206, 210, 211, 212] },
};
const EDITIONS: MapEdition[] = [...MAP_EDITIONS.filter((e) => e.edition < ENTRY.edition), ENTRY];
/** the edition of a run saved just before it */
const BEFORE = currentEdition(EDITIONS.slice(0, -1));

// ---------------------------------------------------------------------------------------------------------------- the enemies
/** [id, class or boss, group, x, y, z], as mapRoster.test.ts records them */
type Row = [number, string, number, number, number, number];
const row = (e: EnemySpawn): Row => [e.id, e.boss ?? (e.kind === 'shogun' ? 'shogun' : (e.class ?? 'blade')), e.groupId, e.pos.x, e.pos.y, e.pos.z];
/** The same enemy, posted a little differently (m): mapRoster.test.ts's own bound. */
const NEAR = 3;
const same = (a: Row, b: Row): boolean => a[1] === b[1] && a[2] === b[2] && Math.hypot(a[3] - b[3], a[4] - b[4], a[5] - b[5]) <= NEAR;
const enemies = (l: Level): Map<number, Row> => new Map(l.spawns.enemies.map((e) => [e.id, row(e)]));
const WAS = enemies(OLD);
const NOW = enemies(NEW);
/** leg 2's, on the old map */
const LEG2 = [...WAS.keys()].filter((id) => id >= 2000 && id < 2100).sort((a, b) => a - b);
const ascending = (ids: Iterable<number>): number[] => [...new Set(ids)].sort((a, b) => a - b);

// ---------------------------------------------------------------------------------------------------------------- the runs
/** every shrine and boss exit a run can have been saved at, in route order */
const REACHED = resumePointsOf(OLD);
/** A run whose last resume point was `id`: every one before it reached, the bosses on the way there beaten and nobody else. */
function saved(id: number, o: Partial<RunSave> = {}): RunSave {
  const k = REACHED.findIndex((c) => c.id === id);
  const at = REACHED[k];
  const beaten = OLD.forts.filter((f) => at.pos.z > f.courtyard.max.z || f.id === at.bossExit).map((f) => ({ fortId: f.id }));
  const dead = ascending(OLD.spawns.enemies.filter((e) => e.pos.z < at.pos.z).map((e) => e.id));
  const s: RunSave = {
    v: 1, ...KEY, shrine: id, shrines: REACHED.slice(0, k + 1).map((c) => c.id), pose: { ...at.pos, yaw: 0 }, shape: levelShape(OLD), time: 900, kills: dead.length + 0.5, deaths: 3,
    bosses: 0, beaten, rung: [], abilities: [], killed: dead, counted: dead, spent: ascending((OLD.pickups ?? []).map((p) => p.id)), savedAt: 0, edition: BEFORE, ...o,
  };
  return provenWins(parseSave(serializeSave(s), KEY)!, OLD); // (through the store, as every load)
}

/** The page's load of a saved run on the new map, in main.ts's order. */
function load(s0: RunSave) {
  const level = structuredClone(NEW);
  const sim = new Sim(level, { activation: true });
  const proven = provenWins(s0, level);
  const barred = new BarredGates(sim, { opened: proven.opened ?? [], warn: () => {}, error: () => {} }); // (the bars are solid before he is placed)
  const route = routeFacts(level, sim.physics);
  const c = carryOver(proven, unseenEditions(proven, EDITIONS), level, route);
  const start = { pos: { ...level.spawns.player }, yaw: level.spawns.playerYaw };
  const removed = applySaveToLevel(level, c);
  const last = resumeAt(level, c, route);
  const pt = resumePoint(level, last, start);
  const pose = resolveResumePose(sim.physics, pt, last !== null && last === c.shrine ? resumePoseOf(c, level) : null, start.pos, previousShrinePos(level, pt.shrineId));
  return { level, sim, barred, c, removed, last, pt, pose };
}

// ---------------------------------------------------------------------------------------------------------------- where he stands
const S = SUMMER_TOWN;
/** the ring's west side at z: its wall on the river, the main gate's line in the gateway, the second gate's north of the grate */
const westWall = (z: number): number =>
  z >= S.river.z ? S.exit.x : (townRuns().find(({ key, run: [x0, z0, x1, z1] }) => key.startsWith('river-') && x0 === x1 && z >= z0 && z <= z1)?.run[0] ?? S.main.x);
/** 0 before the main gate, 1 within the walls, 2 past the second gate. (The south wall runs along z 84, the back wall along z 157.) */
const side = (p: Vec3): 0 | 1 | 2 => (p.z < 84 ? 0 : p.z > S.back.z ? 2 : p.x > westWall(p.z) ? 1 : p.z < S.river.z ? 0 : 2);
/** the lines across the valley that part its compartments: the arenas and the palace's barred gates, as `retiredShrineProblems` has them
 *  (it leaves out a gate that stands along the valley, as both of the village's do: `side` is for those) */
const LINES = [
  ...NEW.forts.map((f) => (f.courtyard.min.z + f.courtyard.max.z) / 2),
  ...(NEW.barredGates ?? []).flatMap((g) => g.bar.filter((b) => b.max.z - b.min.z <= b.max.x - b.min.x).map((b) => (b.min.z + b.max.z) / 2)),
];

describe('the entry', () => {
  it('names exactly the groups with an enemy who is new, gone, moved or replaced', () => {
    const touched = new Set<number>();
    for (const id of new Set([...WAS.keys(), ...NOW.keys()])) {
      const [a, b] = [WAS.get(id), NOW.get(id)];
      if (a && b && same(a, b)) continue;
      for (const r of [a, b]) if (r) touched.add(r[2]);
    }
    expect(ascending(touched)).toEqual(ENTRY.changed.groups);
    expect(ENTRY.changed.ids).toBeUndefined();
    if (LANDED) expect(LANDED.changed, 'the entry in mapEdition.ts').toEqual(ENTRY.changed);
  });
  it('a run saved just before it is asked once; one of the first edition hears of both', () => {
    const s = saved(10);
    expect(unseenEditions(s, EDITIONS)).toEqual([ENTRY]);
    expect(unseenEditions(saved(10, { edition: undefined }), EDITIONS).map((e) => e.edition)).toEqual(EDITIONS.slice(1).map((e) => e.edition));
    const again = parseSave(serializeSave(load(s).c), KEY);
    expect(again?.edition).toBe(ENTRY.edition);
    expect(unseenEditions(again, EDITIONS)).toEqual([]);
  }, T.timeout);
});

describe('who stands again', () => {
  it('all of leg 2 dead: the falls camp stays dead, the village squad and everybody new stands, no reused id removes anyone', T, () => {
    const s = saved(10);
    expect(LEG2.filter((id) => !s.killed.includes(id)), 'he had killed them all').toEqual([]);
    const { c, level, removed } = load(s);
    expect(c.killed.filter((id) => LEG2.includes(id))).toEqual([2000, 2001]);
    // whoever is taken out of the level was dead before, or a beaten boss's man
    const court = new Set(fortGroups(NEW).filter((g) => s.beaten.some((b) => b.fortId === g.fortId)).flatMap((g) => [...g.ids]));
    expect(removed.filter((id) => !court.has(id) && !(s.killed.includes(id) && same(WAS.get(id)!, NOW.get(id)!)))).toEqual([]);
    const alive = new Set(level.spawns.enemies.map((e) => e.id));
    expect([2005, 2007, 2008, 2010].filter((id) => !alive.has(id)), 'the village squad').toEqual([]);
    const fresh = ascending([...NOW.keys()].filter((id) => !WAS.has(id)));
    expect(fresh).toEqual([2020, 2021, 2022, 2023, 2024, 2040, 2041, 2042, 2043, 2044, 2045, 2046, 2047, 2048]);
    expect(fresh.filter((id) => !alive.has(id)), 'the new ones').toEqual([]);
    // and nobody he killed on the unchanged road stands again
    expect(s.killed.filter((id) => alive.has(id) && !ENTRY.changed.groups!.includes(NOW.get(id)![2]))).toEqual([]);
  });
  it('score, clock, deaths and bosses are whole; a second kill of an old enemy adds nothing, a new one counts', T, () => {
    const s = saved(10);
    const { c } = load(s);
    expect(c).toMatchObject({ kills: s.kills, time: s.time, deaths: s.deaths, bosses: s.bosses, beaten: s.beaten, counted: s.counted });
    const bus = new EventBus<GameEvents>();
    const run = new RunTracker(bus, () => 1);
    run.start();
    run.restore(c);
    const kill = (targetId: number): number => {
      bus.emit('hit', { targetId, attackerId: 1, killed: true, kind: 'swipe', damage: 9, pos: { x: 0, y: 0, z: 0 } } as unknown as GameEvents['hit']);
      return run.snapshot().kills;
    };
    for (const id of [2005, 2007, 2008, 2010]) expect(kill(id), `${id} again`).toBe(s.kills);
    expect(kill(2020)).toBeGreaterThan(s.kills);
  });
  it('the new cache and the hidden find are there, whatever he had used up', T, () => {
    const { level } = load(saved(10));
    const fresh = (was: readonly { id: number }[] = [], now: readonly { id: number }[] = []) => now.filter((p) => !was.some((q) => q.id === p.id)).map((p) => p.id);
    const [caches, finds] = [fresh(OLD.pickups, NEW.pickups), fresh(OLD.finds, NEW.finds)];
    expect([caches.length, finds.length]).toEqual([1, 1]);
    expect(level.pickups?.map((p) => p.id)).toEqual(expect.arrayContaining(caches));
    expect(level.finds?.map((p) => p.id)).toEqual(expect.arrayContaining(finds));
  });
});

describe('where he comes back', () => {
  it.each(REACHED.map((c) => [c.id, c.name ?? ''] as const))('last at %i, %s: safe, no farther on than his own compartment', T, (id) => {
    const was = REACHED.find((c) => c.id === id)!.pos;
    const s = saved(id);
    const { sim, level, c, last, pt, pose } = load(s);
    expect([c.shrine, last], 'his own, where it stands today').toEqual([id, id]);
    // safe: at the point itself (never the one before it, never the start), with room for his body
    expect(['stored', 'point']).toContain(pose.source);
    expect(Math.hypot(pose.pos.x - pt.pos.x, pose.pos.z - pt.pos.z), 'beside it').toBeLessThan(4);
    const { x, y, z } = pose.pos;
    expect(sim.physics.isFree({ min: { x: x - 0.35, y: y + 0.1, z: z - 0.35 }, max: { x: x + 0.35, y: y + 1.7, z: z + 0.35 } }), 'room to stand').toBe(true);
    // on the same side of both gateways, of every arena and of every barred gate
    expect(side(pose.pos), 'the side of the village').toBe(side(was));
    expect(LINES.filter((l) => was.z < l !== z < l), 'lines crossed').toEqual([]);
    expect(pastUnbeatenBoss(level, pose.pos, s.beaten), 'past a living boss').toBe(false);
  });
  it('the Hamlet shrine (8) is the River shrine now: before the main gate, the whole village and its guard ahead of him, seen by nobody', T, () => {
    const s = saved(8);
    const { level, sim, pt, pose } = load(s);
    expect(pt.name).toBe('River shrine');
    expect(side(REACHED.find((c) => c.id === 8)!.pos), 'the old one stood south of the new wall').toBe(0);
    expect(side(pose.pos)).toBe(0);
    // (his saved pose is 78 m off and of another ground: the shrine's own place counts)
    expect(resumePoseOf(s, NEW)).toBeNull();
    expect(pose.source).toBe('point');
    const alive = new Set(level.spawns.enemies.map((e) => e.id));
    expect([2005, 2007, 2008, 2010, 2020, 2021, 2022, 2023, 2024, 2046, 2047, 2048].filter((id) => !alive.has(id))).toEqual([]);
    expect(quietStartProblem(level, sim.physics, pose.pos.x, pose.pos.y, pose.pos.z)).toBeNull();
  });
  it('the Spur shrine (10): past the second gate; the cliff road has a plain checkpoint, no shrine', T, () => {
    const { c, pose } = load(saved(10));
    expect(side(pose.pos)).toBe(2);
    expect(c.shrines).toContain(10);
    expect(c.shrines, 'not given to him').not.toContain(9);
    expect(resumePointsOf(NEW).map((q) => q.id), 'nothing to record for it').not.toContain(9);
  });
  it.each([8, 10])('last at %i: five seconds at the shrine, and he is unhurt; no barred gate opens', T, (id) => {
    const { level, sim, barred, pose } = load(saved(id));
    level.spawns.player = { ...pose.pos };
    const player = components.createPlayer(sim, level);
    components.spawnEnemies(sim, level);
    barred.restore();
    const hp = player.hp();
    for (let k = 0; k < 5 / FIXED_DT; k++) {
      sim.step(emptyInput(), FIXED_DT);
      barred.step();
    }
    expect(player.hp()).toBe(hp);
    expect(Math.hypot(player.pos.x - pose.pos.x, player.pos.z - pose.pos.z)).toBeLessThan(0.5);
    expect(barred.openedIds()).toEqual([]);
  });
  it('no resume point is gone without an entry, and every exit is sound', T, () => {
    expect(retiredShrineProblems(NEW, REACHED.map(({ id, pos }) => ({ id, pos })))).toEqual([]);
    expect(bossExitProblems(NEW)).toEqual([]);
  });
});

describe('the old rosters', () => {
  /** mapRoster.test.ts's SWAPS, with the line this edition needs. 2010 KEEPS HIS ID: he is in `counted`, so a run that continues is not
   *  paid for him twice, and group 202 is in `changed`, so he stands again at his new post. */
  const SWAPS: readonly number[] = [2212, 2010];
  const rosters = [edition1, edition2] as unknown as Row[][];
  const others = (old: readonly Row[]): number[] => old.filter((r) => NOW.has(r[0]) && !same(r, NOW.get(r[0])!)).map((r) => r[0]);
  it('no id of editions 1 and 2 names another enemy, but for the named swaps; 2010 is the only new one', () => {
    for (const old of rosters) {
      expect(others(old).filter((id) => !SWAPS.includes(id))).toEqual([]);
      expect(others(old).filter((id) => id !== 2212)).toEqual([2010]);
    }
  });
  it('the ids of the new enemies, and of those still to come, were never anybody’s', () => {
    const ever = new Set(rosters.flat().map((r) => r[0]));
    const fresh = [...NOW.keys()].filter((id) => !WAS.has(id));
    expect([...fresh, 2025, 2050, 2051, 2052, 2053].filter((id) => ever.has(id))).toEqual([]);
  });
  it('2010, killed at the bend: he stands at the brook bridge, with the squad', T, () => {
    const s = saved(10);
    expect(s.killed).toContain(2010);
    const e = load(s).level.spawns.enemies.find((q) => q.id === 2010)!;
    expect(e.groupId).toBe(202);
    expect(Math.hypot(e.pos.x - WAS.get(2010)![3], e.pos.z - WAS.get(2010)![5])).toBeGreaterThan(NEAR);
  });
});
