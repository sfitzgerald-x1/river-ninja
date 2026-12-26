// Everything a save names by number besides enemies and shrines: spent ink caches, opened and reached gates, hidden finds, crossings.
// A number is never used again for another thing, or an old save would take the wrong one away. mapRosters/things.json lists every one
// the journey has ever had: where it first stood, and the edition it came with.
//   A new one: `MAP_ROSTER=1 npx vitest run src/game/mapThings.test.ts` adds it, in the merge that brings it; no recorded row is ever changed.
//   One that was moved: name it in MOVES; a part of the map that was moved as a whole: MOVED (mapRosters.testkit.ts).
import { beforeAll, describe, expect, it } from 'vitest';
import { memberIds } from '../core/barredGates';
import type { Level } from '../core/contract';
import type { Box3, Vec3 } from '../core/math';
import { buildJourney } from '../world';
import { MAP_EDITIONS, currentEdition, type MapEdition } from './mapEdition';
import { MOVED, NEAR, RECORDING, apart, names, placeToday, r1, readRows, rostersOf, writeRows, type Moved, type Roster } from './mapRosters.testkit';

type Kind = 'cache' | 'gate' | 'crossing' | 'find';
/** [kind, id, x, y, z, the edition it came with] */
type Thing = [Kind, number, number, number, number, number];
/** Things that were moved on purpose, by kind and id ('gate 4'): where to, and why. */
type Moves = Record<string, { to: [number, number, number]; why: string }>;
const MOVES: Moves = {
  'find 704': { to: [-55.1, 67.4, 671.2], why: 'the fourth shuriken moved from the snowy lookout to the lantern stone beyond D5; old runs keep it' },
  'gate 5': { to: [-30, 84, 832.8], why: "the hall comes before the lane: gate 5 now closes its south landing (way out to the Arrow Walk)" },
  'gate 2': { to: [32, 84, 822.8], why: "the drill yard's way out stands opposite its entrance now, before the tunnel to the garden" },
  'gate 4': { to: [0, 84.3, 895.5], why: "the temple court is now the four-seasons garden: gate 4 closes its north exit into the forecourt" },
};
/** Gatekeepers who may stay dead for a run that continues though their gate is new to it, and why. */
const MAY_STAY_DEAD: Record<number, string> = {};
/** Editions that may change a court whose gate an older save can have open, and why. */
const GATE_MAY_BE_OPEN: Record<number, string> = {
  7: "heavy 3020 moved 10.8 m to face the hall's new door and stands again; if an older save already has gate 5 open, it stays open and he is never locked in (verified with mapThings without this line: gate 5 was the only gate flagged)",
  13: "forecourt reds 3033 and 3034 moved 12.7 m with the reshaped forecourt north of the garden and stand again; if an older save already has gate 8 open, it stays open",
  18: "the drill yard's five stand again among 31 new ones; if an older save already has the yard's gate 2 open, it stays open and he is never locked in",
  19: "the drill yard's 23 stand again in new places; if an older save already has the yard's gate 2 open, it stays open and he is never locked in",
  20: "the sanmon's gates 1 and 11 wait for the two knights of the fifth room now; a save that has them open passed there before the rooms were built, or still has the four rooms before them to win",
};

const RECORD = 'MAP_ROSTER=1 npx vitest run src/game/mapThings.test.ts';

const middle = (b: Box3): Vec3 => ({ x: (b.min.x + b.max.x) / 2, y: (b.min.y + b.max.y) / 2, z: (b.min.z + b.max.z) / 2 });
/** The level's numbered things: a gate at the middle of its first bar box, a crossing at the middle of its landing. */
export function thingsOf(l: Partial<Pick<Level, 'pickups' | 'barredGates' | 'crossings' | 'finds'>>, edition: number): Thing[] {
  const thing = (kind: Kind, id: number, p: Vec3): Thing => [kind, id, r1(p.x), r1(p.y), r1(p.z), edition];
  return [
    ...(l.pickups ?? []).map((c) => thing('cache', c.id, c.pos)),
    ...(l.barredGates ?? []).map((g) => thing('gate', g.id, middle(g.bar[0]))),
    ...(l.crossings ?? []).map((c) => thing('crossing', c.id, middle(c.landing))),
    ...(l.finds ?? []).map((f) => thing('find', f.id, f.pos)),
  ];
}
const nameOf = (t: Thing): string => `${t[0]} ${t[1]}`;

export function thingProblems(old: readonly Thing[], now: readonly Thing[], moved: readonly Moved[], moves: Moves): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const t of now) {
    const name = nameOf(t), was = old.find((o) => nameOf(o) === name);
    if (seen.has(name)) out.push(`${name} is on the map twice: give one of them its own number`);
    seen.add(name);
    if (!was) {
      out.push(`${name} is not in mapRosters/things.json: record it with ${RECORD}`);
      continue;
    }
    const off = apart([t[2], t[3], t[4]], moves[name]?.to ?? placeToday([was[2], was[3], was[4]], was[5], moved));
    if (off > NEAR) out.push(`${name} is ${off.toFixed(1)} m from ${moves[name] ? 'where MOVES puts it' : `its place on edition ${was[5]}`}: give the new one its own number, or name the move`);
  }
  return out;
}

/** What the file lists after recording: the old rows as they are, and the first of each number it did not have. */
export function withNew(old: readonly Thing[], now: readonly Thing[]): Thing[] {
  const out = [...old];
  for (const t of now) if (!out.some((o) => nameOf(o) === nameOf(t))) out.push(t);
  return out.sort((a, b) => a[0].localeCompare(b[0]) || a[1] - b[1]);
}

/** A barred gate, the edition it came with, and whom it waits for. */
interface Court { gate: number; since: number; keepers: boolean; members: readonly { id: number; group: number }[] }
/** (A gate that is not recorded yet has no edition: `thingProblems` names it.) */
export const courtsOf = (l: Pick<Level, 'forts' | 'spawns' | 'barredGates'>, things: readonly Thing[]): Court[] =>
  (l.barredGates ?? []).flatMap((g) => {
    const was = things.find((t) => t[0] === 'gate' && t[1] === g.id);
    const ids = memberIds(l, g);
    return was ? [{ gate: g.id, since: was[5], keepers: !!g.keepers, members: l.spawns.enemies.filter((e) => ids.has(e.id)).map((e) => ({ id: e.id, group: e.groupId })) }] : [];
  });

/** A gate is open at a load when none of its keepers lives. One who stood on the map before his gate did can be dead in a save that
 *  never saw the gate: the edition that brought it must make him stand again. */
export function deadKeepers(courts: readonly Court[], rosters: readonly Roster[], editions: readonly MapEdition[], may: Record<number, string>): string[] {
  return courts.filter((c) => c.keepers).flatMap((c) => {
    const brought = editions.find((e) => e.edition === c.since);
    return c.members
      .filter(({ id }) => !may[id] && rosters.some((r) => r.edition < c.since && r.rows.some((q) => q[0] === id)))
      .filter(({ id, group }) => !brought || !names(brought.changed, id, group))
      .map(({ id }) => `enemy ${id} keeps gate ${c.gate} but is older than it: name him in edition ${c.since}'s \`changed\`, or in MAY_STAY_DEAD with the reason`);
  });
}

/** A save keeps its open gates. An edition that makes the court of an older gate stand again can so leave it standing behind an open gate.
 *  (Not a gate with keepers: at a load that one is open exactly when none of them lives, whatever the save says.) */
export function openCourts(courts: readonly Court[], editions: readonly MapEdition[], may: Record<number, string>): string[] {
  return editions.filter((e) => !may[e.edition]).flatMap((e) =>
    courts
      .filter((c) => !c.keepers && c.since < e.edition && c.members.some((m) => names(e.changed, m.id, m.group)))
      .map((c) => `edition ${e.edition} makes the court of gate ${c.gate} stand again, but the gate is from edition ${c.since} and can be open in a save: give the new court a gate with its own number, or name the edition in GATE_MAY_BE_OPEN with the reason`));
}

describe('the numbers of the journey’s things across its updates', () => {
  let level: Level;
  beforeAll(() => {
    level = buildJourney(1);
    if (RECORDING) writeRows('things', withNew(readRows<Thing>('things') ?? [], thingsOf(level, currentEdition(MAP_EDITIONS))));
  }, 120_000);
  const recorded = (): Thing[] => {
    const rows = readRows<Thing>('things');
    if (!rows) throw new Error(`mapRosters/things.json does not exist: make it with ${RECORD}`);
    return rows;
  };

  it('every ink cache, gate, crossing and find of today is recorded, and no number has gone to another one', () => {
    expect(recorded().length).toBeGreaterThan(0);
    expect(thingProblems(recorded(), thingsOf(level, currentEdition(MAP_EDITIONS)), MOVED, MOVES)).toEqual([]);
  });

  it('no gate a save can know is out of step with the enemies who hold it', () => {
    const courts = courtsOf(level, recorded());
    expect(courts.length).toBeGreaterThan(0);
    expect(deadKeepers(courts, rostersOf(MAP_EDITIONS), MAP_EDITIONS, MAY_STAY_DEAD)).toEqual([]);
    expect(openCourts(courts, MAP_EDITIONS, GATE_MAY_BE_OPEN)).toEqual([]);
  });

  it('reads each kind off a level: a gate at its first bar, a crossing at its landing', () => {
    const box = (x: number, z: number): Box3 => ({ min: { x, y: 0, z }, max: { x: x + 2, y: 4, z: z + 1 } });
    const l = {
      pickups: [{ id: 1, kind: 'pip', pos: { x: 1.04, y: 2, z: 3 } }],
      barredGates: [{ id: 1, bar: [box(0, 100), box(2, 100)] }],
      crossings: [{ id: 1, landing: box(10, 20) }],
      finds: [{ id: 1, kind: 'scroll', pos: { x: 5, y: 6, z: 7 } }],
    } as unknown as Parameters<typeof thingsOf>[0];
    expect(thingsOf(l, 2)).toEqual([['cache', 1, 1, 2, 3, 2], ['gate', 1, 1, 2, 100.5, 2], ['crossing', 1, 11, 2, 20.5, 2], ['find', 1, 5, 6, 7, 2]]);
    expect(thingsOf({}, 2)).toEqual([]);
  });

  it('finds a number used twice, given to another thing or not recorded; allows a dropped one, a small shift and a named move', () => {
    const old: Thing[] = [['gate', 1, 0, 0, 100, 1], ['gate', 2, 0, 0, 200, 1], ['cache', 1, 50, 0, 0, 1]];
    const faults = (now: Thing[], moved: Moved[] = [], moves: Moves = {}) => thingProblems(old, now, moved, moves);
    expect(faults([['gate', 1, 2, 0, 102, 2], ['cache', 1, 50, 0, 0, 2]])).toEqual([]); // (gate 2 is gone; a cache may have a gate's number)
    expect(faults([['gate', 1, 0, 0, 100, 2], ['gate', 1, 0, 0, 100, 2]])).toEqual(['gate 1 is on the map twice: give one of them its own number']);
    expect(faults([['find', 1, 0, 0, 100, 2]])).toEqual([`find 1 is not in mapRosters/things.json: record it with ${RECORD}`]);
    const later: Thing[] = [['gate', 1, 0, 0, 104, 2]];
    expect(faults(later)[0]).toContain('gate 1 is 4.0 m from its place on edition 1');
    expect(faults(later, [{ upTo: 1, fromZ: 50, by: [0, 0, 4] }])).toEqual([]);
    expect(faults(later, [], { 'gate 1': { to: [0, 0, 104], why: 'the lane grew' } })).toEqual([]);
    expect(faults([['gate', 1, 0, 0, 150, 2]], [], { 'gate 1': { to: [0, 0, 104], why: 'the lane grew' } })[0]).toContain('46.0 m from where MOVES puts it');
  });

  it('recording adds what is missing and changes no recorded row', () => {
    const old: Thing[] = [['gate', 2, 0, 0, 200, 1]];
    expect(withNew(old, [['gate', 2, 0, 0, 900, 3], ['gate', 1, 0, 0, 100, 3], ['cache', 2, 5, 0, 0, 3]])).toEqual([['cache', 2, 5, 0, 0, 3], ['gate', 1, 0, 0, 100, 3], ['gate', 2, 0, 0, 200, 1]]);
    expect(old).toHaveLength(1);
  });

  it('finds a gatekeeper older than his gate whom its edition does not name', () => {
    const rosters: Roster[] = [{ edition: 1, rows: [[7, 'heavy', 70, 0, 0, 0]] }, { edition: 2, rows: [[7, 'heavy', 70, 0, 0, 0], [8, 'heavy', 80, 0, 0, 0]] }];
    const l = {
      forts: [],
      spawns: { enemies: [{ id: 7, kind: 'ninja', groupId: 70 }, { id: 8, kind: 'ninja', groupId: 80 }] },
      barredGates: [{ id: 5, groups: [70, 80], keepers: true }],
    } as unknown as Parameters<typeof courtsOf>[0];
    const courts = courtsOf(l, [['gate', 5, 0, 0, 0, 2]]);
    const faults = (changed: MapEdition['changed'], may: Record<number, string> = {}, of = courts) => deadKeepers(of, rosters, [{ edition: 1, news: '', changed: {} }, { edition: 2, news: '', changed }], may);
    expect(faults({})).toHaveLength(1); // (8 came with the gate: no older save has him dead)
    expect(faults({})[0]).toContain('enemy 7 keeps gate 5 but is older than it');
    expect(faults({ groups: [70] })).toEqual([]);
    expect(faults({ ids: [[7, 7]] })).toEqual([]);
    expect(faults({}, { 7: 'the other keeper holds it' })).toEqual([]);
    expect(faults({}, {}, courts.map((c) => ({ ...c, keepers: false })))).toEqual([]); // (a court to clear, not a keepers' gate)
  });

  it('finds an edition that makes the court of an older gate stand again', () => {
    const court: Court = { gate: 5, since: 2, keepers: false, members: [{ id: 7, group: 70 }] };
    const faults = (edition: number, changed: MapEdition['changed'], may: Record<number, string> = {}) => openCourts([court], [{ edition, news: '', changed }], may);
    expect(faults(3, { groups: [70] })[0]).toContain('edition 3 makes the court of gate 5 stand again');
    expect(faults(3, { ids: [[1, 9]] })).toHaveLength(1);
    expect(faults(2, { groups: [70] })).toEqual([]); // the edition that brought the gate
    expect(faults(3, { groups: [71] })).toEqual([]);
    expect(faults(3, { groups: [70] }, { 3: 'the old gate stands open on purpose' })).toEqual([]);
    expect(openCourts([{ ...court, keepers: true }], [{ edition: 3, news: '', changed: { groups: [70] } }], {})).toEqual([]); // (shut again with them)
  });
});
