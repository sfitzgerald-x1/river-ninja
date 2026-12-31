// Spawn ids are never used again for another enemy: a save names its dead by id. For every edition of the map
// (mapEdition.ts) mapRosters/edition<N>.json lists the enemies it had; today's map may drop one, but an id it still uses
// must be the same enemy: its class, its group and its place.
//   A part of the map that was moved as a whole: name it in MOVED (mapRosters.testkit.ts). A deliberate swap that keeps its id:
//   name it in SWAPS.
//   A new edition: `MAP_ROSTER=1 npx vitest run src/game/mapRoster.test.ts` records it. Only then: it writes the newest edition's
//   roster anew, so on any other day it would hide an enemy added without an edition.
// Only the newest roster must match the map as built. What came and went with an edition is read from its roster and the one before,
// so the row holds for any number of editions.
import { beforeAll, describe, expect, it } from 'vitest';
import { buildJourney } from '../world';
import { MAP_EDITIONS, type MapEdition } from './mapEdition';
import { MOVED, NEAR, RECORDING, apart, names, placeToday, rostersOf, rowOf, writeRows, type Moved, type Roster, type Row } from './mapRosters.testkit';

/** Ids given to another enemy on purpose, and why. */
const SWAPS: Record<number, string> = {
  7716: "the mourners' wraith rises from the fresh grave now, 3.4 m from its old place: its group 7701 is in edition 26's `changed`, so it stands again for a run that continues",
  2251: "the stables' sorcerer is a sorceress now, in the same place: named in edition 23's `changed`, so she stands for a run that continues",
  // (edition 22: the wider autumn; all four are in that edition's `changed`, so they stand again for a run that continues)
  ...Object.fromEntries([3084, 3085, 3086, 3087].map((id) => [id, 'went with the pagoda to the far wall of the wider autumn, 3086 onto the platform by the lake'])),
  // (edition 19: the calmer drill yard, its groups far apart; group 501 is in that edition's `changed`, so all of them stand again for a run that continues)
  ...Object.fromEntries([...Array.from({ length: 5 }, (_, i) => 3400 + i), ...Array.from({ length: 15 }, (_, i) => 3416 + i)].map((id) => [id, 'stands in a new place in the calmer drill yard'])),
  2212: "the old forecourt's red (group 264) stands in the palace's first squad (group 500): both groups are in edition 2's `changed`, so he stands again for a run that continues",
  2010: "the bend's second man (group 203) stands at the brook bridge with the village squad (group 202): both groups are in the summer edition's `changed`, so he stands again for a run that continues",
  3020: "the hall's heavy moved 10.8 m to (-31, 80, 843) to face the new door from the drill yard: named in edition 7's `changed`, so he stands again for a run that continues",
  3033: "forecourt red shifted 12.7 m with the reshaped forecourt north of the four-seasons garden: named in edition 13's `changed`, so he stands again for a run that continues",
  3034: "forecourt red shifted 12.7 m with the reshaped forecourt north of the four-seasons garden: named in edition 13's `changed`, so he stands again for a run that continues",
  3004: "a red stands in a new place in the drill yard's one battle of 36 (group 501; the whites' 502 is gone): both groups are in that edition's `changed`, so he stands again for a run that continues",
  3005: "a red stands in a new place in the drill yard's one battle of 36 (group 501; the whites' 502 is gone): both groups are in that edition's `changed`, so he stands again for a run that continues",
  3006: "a red stands in a new place in the drill yard's one battle of 36 (group 501; the whites' 502 is gone): both groups are in that edition's `changed`, so he stands again for a run that continues",
  3007: "a white assassin stands in a new place in the drill yard's one battle of 36 (group 501; the whites' 502 is gone): both groups are in that edition's `changed`, so he stands again for a run that continues",
  3008: "a white assassin stands in a new place in the drill yard's one battle of 36 (group 501; the whites' 502 is gone): both groups are in that edition's `changed`, so he stands again for a run that continues",
};

export function reusedIds(old: readonly Row[], now: readonly Row[], edition: number, moved: readonly Moved[], swaps: Record<number, string>): string[] {
  const today = new Map(now.map((r) => [r[0], r]));
  const out: string[] = [];
  for (const [id, kind, group, x, y, z] of old) {
    const t = today.get(id);
    if (!t || swaps[id]) continue;
    const off = apart(t.slice(3) as number[], placeToday([x, y, z], edition, moved));
    if (t[1] !== kind) out.push(`enemy ${id} was a ${kind} on edition ${edition}, now a ${t[1]}: give the new one its own id`);
    else if (t[2] !== group) out.push(`enemy ${id} (${kind}) was in group ${group} on edition ${edition}, now in ${t[2]}: give the new one its own id`);
    else if (off > NEAR) out.push(`enemy ${id} (${kind}) is ${off.toFixed(1)} m from its place on edition ${edition}: give the new one its own id, or name the move`);
  }
  return out;
}

/** THE RULE (mapEdition.ts): entry, roster and switch only together. So the newest roster and the map as built have the same enemies. */
export function rosterDrift({ edition, rows }: Roster, now: readonly Row[]): string[] {
  const was = new Map(rows.map((r) => [r[0], r])), today = new Map(now.map((r) => [r[0], r]));
  const out: string[] = [];
  for (const [id, kind, group, ...at] of now) {
    const r = was.get(id);
    if (!r) out.push(`enemy ${id} (${kind}, group ${group}) is on the map but not in edition ${edition}'s roster: enemies were added without an edition`);
    else if (r[1] !== kind || r[2] !== group || apart(r.slice(3) as number[], at) > NEAR) out.push(`enemy ${id} is not the one of edition ${edition}'s roster (${r.slice(1).join(', ')}; now ${[kind, group, ...at].join(', ')}): enemies were changed without an edition`);
  }
  for (const [id, kind, group] of rows)
    if (!today.has(id)) out.push(`enemy ${id} (${kind}, group ${group}) is in edition ${edition}'s roster but not on the map: the entry landed before its map, or an enemy was dropped without an edition`);
  return out;
}

/** An edition names every group that came with it or went with it: the group itself, or each of its enemies in an id range. */
export function unnamedGroups(before: Roster, after: Roster, changed: MapEdition['changed']): string[] {
  const groups = (r: Roster) => new Set(r.rows.map((q) => q[2]));
  const had = groups(before), has = groups(after);
  const named = (r: Roster, g: number) => r.rows.filter((q) => q[2] === g).every((q) => names(changed, q[0], g));
  return [
    ...[...has].filter((g) => !had.has(g) && !named(after, g)).map((g) => `group ${g} came with edition ${after.edition}: name it in its \`changed\``),
    ...[...had].filter((g) => !has.has(g) && !named(before, g)).map((g) => `group ${g} went with edition ${after.edition}: name it in its \`changed\``),
  ];
}

/** A swapped id's new enemy must stand again for every run saved before the swap: the edition that swapped him in, or a later one,
 *  names him as he is today. When he was swapped is read from the rosters: the first with the new class, group or place. */
export function uncoveredSwaps(rosters: readonly Roster[], editions: readonly MapEdition[], swaps: Record<number, string>, moved: readonly Moved[]): string[] {
  const out: string[] = [];
  for (const id of Object.keys(swaps).map(Number)) {
    const today = rosters[rosters.length - 1].rows.find((r) => r[0] === id);
    if (!today) continue; // (nobody has the id today: `carryOver` forgets it)
    const had = rosters.flatMap(({ edition, rows }) => rows.filter((r) => r[0] === id).map((r) => ({ edition, r, at: placeToday([r[3], r[4], r[5]], edition, moved) })));
    const swapped = had.filter((h, i) => i > 0 && (h.r[1] !== had[i - 1].r[1] || h.r[2] !== had[i - 1].r[2] || apart(h.at, had[i - 1].at) > NEAR));
    if (!swapped.length) out.push(`SWAPS names enemy ${id}, but he is the same in every roster: take the line out`);
    for (const { edition } of swapped)
      if (!editions.some((e) => e.edition >= edition && names(e.changed, id, today[2]))) out.push(`enemy ${id} was swapped on edition ${edition}, but neither it nor a later one names him in \`changed\`: a save from before would take the new one away`);
  }
  return out;
}

describe('spawn ids across the map’s editions', () => {
  let now: Row[];
  beforeAll(() => {
    now = buildJourney(1).spawns.enemies.map(rowOf).sort((a, b) => a[0] - b[0]);
    if (RECORDING) writeRows(`edition${MAP_EDITIONS[MAP_EDITIONS.length - 1].edition}`, now);
  }, 120_000);

  it('no enemy of today’s journey has the id of a different one from an earlier edition', () => {
    for (const { edition, rows } of rostersOf(MAP_EDITIONS)) expect(reusedIds(rows, now, edition, MOVED, SWAPS)).toEqual([]);
  });

  it('the newest edition’s roster and the map as built have the same enemies', () => {
    expect(rosterDrift(rostersOf(MAP_EDITIONS.slice(-1))[0], now)).toEqual([]);
  });

  it('every edition names the groups that came and went with it, and every swapped enemy', () => {
    const rosters = rostersOf(MAP_EDITIONS);
    for (let k = 1; k < rosters.length; k++) expect(unnamedGroups(rosters[k - 1], rosters[k], MAP_EDITIONS[k].changed)).toEqual([]);
    expect(uncoveredSwaps(rosters, MAP_EDITIONS, SWAPS, MOVED)).toEqual([]);
  });

  it('finds an id given to another class, group or place; allows a dropped enemy, a small shift, a named move and a named swap', () => {
    const old: Row[] = [[1, 'blade', 10, 0, 0, 0], [2, 'blade', 20, 0, 0, 100], [3, 'heavy', 20, 0, 0, 200], [4, 'blade', 10, 0, 0, 0]];
    const faults = (now: Row[], moved: Moved[] = [], swaps: Record<number, string> = {}) => reusedIds(old, now, 1, moved, swaps);
    expect(faults([[1, 'blade', 10, 2, 0, 2], [2, 'blade', 20, 0, 0, 100], [3, 'heavy', 20, 0, 0, 200]])).toEqual([]);
    expect(faults([[1, 'phantom', 10, 0, 0, 0]])[0]).toContain('enemy 1 was a blade');
    expect(faults([[1, 'blade', 11, 0, 0, 0]])[0]).toContain('was in group 10'); // another enemy on the same spot
    expect(faults([[1, 'blade', 10, 4, 0, 0]])[0]).toContain('is 4.0 m from its place');
    const later: Row[] = [[2, 'blade', 20, 0, 12, 400], [3, 'heavy', 20, 1, 12, 500]];
    expect(faults(later)).toHaveLength(2);
    expect(faults(later, [{ upTo: 1, fromZ: 50, by: [0, 12, 300] }])).toEqual([]);
    expect(faults([[1, 'phantom', 10, 0, 0, 0]], [], { 1: 'the village red became a phantom' })).toEqual([]);
  });

  it('finds an enemy added, dropped or changed without an edition, and an entry before its map; allows a small shift', () => {
    const roster: Roster = { edition: 3, rows: [[1, 'blade', 10, 0, 0, 0], [2, 'heavy', 20, 0, 0, 100]] };
    expect(rosterDrift(roster, [[1, 'blade', 10, 2, 0, 2], [2, 'heavy', 20, 0, 0, 100]])).toEqual([]);
    const added = rosterDrift(roster, [...roster.rows, [5, 'blade', 10, 1, 0, 0]]);
    expect(added).toHaveLength(1);
    expect(added[0]).toMatch(/^enemy 5 .*edition 3's roster: enemies were added without an edition$/);
    const gone = rosterDrift(roster, [roster.rows[0]]);
    expect(gone).toHaveLength(1);
    expect(gone[0]).toMatch(/^enemy 2 .*the entry landed before its map, or an enemy was dropped without an edition$/);
    const others: Row[] = [[1, 'phantom', 10, 0, 0, 0], [1, 'blade', 11, 0, 0, 0], [1, 'blade', 10, 0, 0, 4]]; // class, group, place
    for (const other of others) {
      const faults = rosterDrift(roster, [other, roster.rows[1]]);
      expect(faults).toHaveLength(1);
      expect(faults[0]).toMatch(/^enemy 1 is not the one .*changed without an edition$/);
    }
  });

  it('finds a group that came or went unnamed; a group, or a range over all its enemies, names it', () => {
    const before: Roster = { edition: 2, rows: [[1, 'blade', 10, 0, 0, 0], [2, 'blade', 20, 0, 0, 0]] };
    const after: Roster = { edition: 3, rows: [[1, 'blade', 10, 0, 0, 0], [31, 'blade', 30, 0, 0, 0], [32, 'blade', 30, 0, 0, 0]] };
    const faults = (changed: MapEdition['changed']) => unnamedGroups(before, after, changed);
    expect(faults({})).toEqual(['group 30 came with edition 3: name it in its `changed`', 'group 20 went with edition 3: name it in its `changed`']);
    expect(faults({ groups: [20, 30] })).toEqual([]);
    expect(faults({ groups: [20], ids: [[31, 32]] })).toEqual([]);
    expect(faults({ groups: [20], ids: [[31, 31]] })).toHaveLength(1); // (one of the group is left out)
  });

  it('finds a swapped enemy no edition names, and a swap that never was', () => {
    const swaps = { 1: 'the village red became a phantom' };
    const rosters: Roster[] = [{ edition: 1, rows: [[1, 'blade', 10, 0, 0, 0]] }, { edition: 2, rows: [[1, 'phantom', 20, 0, 0, 0]] }, { edition: 3, rows: [[1, 'phantom', 20, 0, 0, 0]] }];
    const faults = (two: MapEdition['changed'], three: MapEdition['changed'] = {}, one: MapEdition['changed'] = {}) =>
      uncoveredSwaps(rosters, [one, two, three].map((changed, i) => ({ edition: i + 1, news: '', changed })), swaps, []);
    expect(faults({ groups: [20] })).toEqual([]);
    expect(faults({}, { ids: [[1, 1]] })).toEqual([]); // a later one names him: every save from before the swap has not seen it either
    expect(faults({ groups: [10] })[0]).toContain('enemy 1 was swapped on edition 2'); // (only his old group)
    expect(faults({}, {}, { groups: [20] })[0]).toContain('enemy 1 was swapped on edition 2'); // (only an edition those saves have seen)
    expect(uncoveredSwaps(rosters.slice(1), [], swaps, [])[0]).toContain('the same in every roster');
  });
});
