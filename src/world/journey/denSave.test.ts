// THE FIGHT IN THE DEN (denFight.ts) AND THE SAVES OF BEFORE: a run saved on edition 4 of the map, carried onto a journey with the den, its levelled ground
// and its fight, in the order of the page (game/main.ts). The edition that will bring them is not in mapEdition.ts yet (the entry, its roster and the
// switches reach main in ONE change): it stands here, `NEXT`, and names what that entry has to name. Seed 1, whose enemies the rosters record.
//  - none of the five has an id or a group that any edition ever used, and whoever edition 4 had is the same one, in his place;
//  - his dead, shrines, beaten bosses, spent and opened things, clock and score are as they were; the five stand, each once;
//  - the battle is held by its own rule: its three are never dead in a save until it is won, and then they are gone and nobody else is.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { Sim } from '../../core/sim';
import { HeartBattles } from '../../game/battles';
import { carryOver, MAP_EDITIONS, unseenEditions, type MapEdition } from '../../game/mapEdition';
import first from '../../game/mapRosters/edition1.json';
import second from '../../game/mapRosters/edition2.json';
import third from '../../game/mapRosters/edition3.json';
import fourth from '../../game/mapRosters/edition4.json';
import fifth from '../../game/mapRosters/edition5.json';
import { apart, names, NEAR, rowOf, type Row } from '../../game/mapRosters.testkit';
import { components } from '../../game/registry';
import { resumePointsOf, routeFacts } from '../../game/resume';
import { applySaveToLevel, fortGroups, parseSave, provenWins, serializeSave, type RunSave } from '../../game/runSave';
import { buildJourney } from '../ascent/journey';
import { EMPRESS_DEN_ON } from '../empressDen';
import { CAMPFIRE_GROUND_ON } from '../campfireGround';
import { CAMPFIRE_ON } from './campfire';
import { DEN_ON } from './den';
import { DEN_FIGHT, DEN_FIGHT_ON } from './denFight';
import { FALLS_HILL_ON } from '../fallsHill';
import { GRAVEYARD } from './mournersOn';
import { WATCH_CRAGS_ON } from '../watchCrags';
import { WATCH_V2_ON } from './watchV2On';
import { GARDEN_GROUPS_ON } from './palace/gardenGroups';
import { HALL_FIRST_ON } from './palace/hallIsFirst';
import { TEMPLE_COURT_ON } from './palace/templeCourt';
import { TEMPLE_COURT_GROUND_ON } from '../palaceGround';
import { RING_GROUND_ON } from '../ringGround';
import { SUMMER_KEEPERS, SUMMER_WOOD_ON } from './summerFights';
import { SUMMER_SIDE_ON } from './summerSide';
import { SUMMER_TOWN_ON } from './summerTown';
import { SUMMER_WOOD } from './summerWood';

const T = 1_800_000;
// (by hand once more: saves use these numbers)
const THREE = [2254, 2255, 2256], REDS = [2257, 2258], FIVE = [...THREE, ...REDS], GROUPS = [271, 272, 273];
const ROSTERS = [first, second, third, fourth, fifth] as unknown as Row[][];
// (the two reds behind the door by the brook, group 520, left for good with edition 14; no switch brings them back)
const FIFTH = ROSTERS[4].filter((r) => r[2] !== 520);

const EDITIONS = MAP_EDITIONS.filter((e) => e.edition <= 6);
const NEXT: MapEdition = EDITIONS[EDITIONS.length - 1];

function build(): Level {
  const on = [DEN_ON, EMPRESS_DEN_ON, DEN_FIGHT_ON];
  const off: { on: boolean }[] = [HALL_FIRST_ON, CAMPFIRE_ON, CAMPFIRE_GROUND_ON, FALLS_HILL_ON, RING_GROUND_ON, SUMMER_TOWN_ON, SUMMER_SIDE_ON, SUMMER_WOOD_ON, SUMMER_KEEPERS as { on: boolean }, SUMMER_WOOD.quiet as { on: boolean }, GRAVEYARD, WATCH_V2_ON, WATCH_CRAGS_ON, GARDEN_GROUPS_ON, TEMPLE_COURT_ON, TEMPLE_COURT_GROUND_ON];
  const wasOn = on.map((s) => s.on), wasOff = off.map((s) => s.on);
  for (const s of on) s.on = true;
  for (const s of off) s.on = false;
  try { return buildJourney(1); } finally {
    on.forEach((s, i) => (s.on = wasOn[i]));
    off.forEach((s, i) => (s.on = wasOff[i]));
  }
}

const BOSSES = [{ fortId: 1, boss: 'banditKing' }, { fortId: 2, boss: 'dragonEmpress' }, { fortId: 3, boss: 'hollowRonin' }] as RunSave['beaten'];
/** his last shrine: the one before the valley and the palace */
const LAST = 18;

describe('a run saved on edition 4 goes on with the den and its fight', () => {
  let BUILT: Level;
  /** every resume point he had passed by then, the three bosses' exits among them */
  let SHRINES: number[];
  beforeAll(() => {
    BUILT = build();
    const points = resumePointsOf(BUILT), z = points.find((c) => c.id === LAST)!.pos.z;
    SHRINES = points.filter((c) => (c.bossExit === undefined ? c.pos.z <= z : BOSSES.some((b) => b.fortId === c.bossExit))).map((c) => c.id);
  }, T);

  /** Everybody south of the last shrine he reached is dead, but for the bosses' own people, who are never saved as dead by name. */
  const saved = (extra: Partial<RunSave> = {}): RunSave => {
    const z = BUILT.checkpoints.find((c) => c.id === LAST)!.pos.z;
    const held = new Set(fortGroups(BUILT).flatMap((f) => [...f.ids]));
    const killed = FIFTH.filter((r) => r[5] < z && !held.has(r[0])).map((r) => r[0]);
    const s: RunSave = {
      v: 1, level: 'journey', seed: 1, edition: 5, shrine: LAST, shrines: SHRINES, pose: null, time: 1500, kills: killed.length, deaths: 3, bosses: 3, beaten: BOSSES, rung: [],
      abilities: ['berserk', 'fire', 'phase'], killed, counted: killed, spent: (BUILT.pickups ?? []).slice(0, 2).map((p) => p.id), opened: [20], reached: [20], savedAt: 0, ...extra,
    };
    // (through the text, as it is stored)
    return parseSave(serializeSave(s), { level: 'journey', seed: 1 })!;
  };

  /** "Continue", in the page's order: the save proven and carried over, the battles before the dead are taken out, then everybody in. */
  const goesOn = (from: RunSave, editions: readonly MapEdition[] = EDITIONS) => {
    const L = structuredClone(BUILT), sim = new Sim(L, { activation: true });
    const own = provenWins(from, L), s = carryOver(own, unseenEditions(own, editions), L, routeFacts(L, sim.physics));
    const battles = new HeartBattles(L, s, { sim, spawn: (q) => components.spawnSome(sim, L, q) });
    const removed = applySaveToLevel(L, s);
    components.createPlayer(sim, L);
    components.spawnEnemies(sim, L);
    const alive = sim.actors.filter((a) => a.faction === 'enemy' && a.hp() > 0).map((a) => a.id);
    return { L, s, own, battles, removed, alive };
  };
  const times = (ids: readonly number[], id: number) => ids.filter((q) => q === id).length;

  it('no id and no group of the five was ever used by an edition, nor is one used twice now', () => {
    for (const [i, rows] of ROSTERS.entries()) expect(rows.filter((r) => FIVE.includes(r[0]) || GROUPS.includes(r[2])), `edition ${i + 1}`).toEqual([]);
    const ids = BUILT.spawns.enemies.map((e) => e.id);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i), 'ids used twice').toEqual([]);
    expect([DEN_FIGHT.ronin.id, DEN_FIGHT.sorcerer.id, DEN_FIGHT.berserker.id, ...DEN_FIGHT.trail.map((q) => q.post.id)]).toEqual(FIVE);
  });

  it("the map is edition 5's, everybody the same one in his place, and these five more; the next edition names them and nobody else", () => {
    const now = new Map(BUILT.spawns.enemies.map((e) => [e.id, rowOf(e)])), bad: string[] = [];
    for (const r of FIFTH) {
      const t = now.get(r[0]);
      if (!t) bad.push(`${r[0]} (${r[1]}) is gone`);
      else if (t[1] !== r[1] || t[2] !== r[2] || apart(t.slice(3) as number[], r.slice(3) as number[]) > NEAR) bad.push(`${r.join(', ')} is now ${t.join(', ')}`);
    }
    expect(bad).toEqual([]);
    const had = new Set(FIFTH.map((r) => r[0]));
    expect([...now.keys()].filter((id) => !had.has(id)).sort((a, b) => a - b), 'new on the map').toEqual(FIVE);
    expect([...now.values()].filter((r) => names(NEXT.changed, r[0], r[2])).map((r) => r[0]).sort((a, b) => a - b), 'named by the next edition').toEqual(FIVE);
  });

  it('everything of his is kept, his dead stay dead, and the five stand, each once', () => {
    const from = saved(), { L, s, own, battles, removed, alive } = goesOn(from);
    expect(from.killed.length, 'he had killed many').toBeGreaterThan(40);
    expect(from.spent.length, 'and spent something').toBeGreaterThan(0);
    expect(own.beaten, 'the three bosses are proven').toEqual(BOSSES);
    // (the whole save, but for the edition it is on now)
    expect(s).toEqual({ ...own, edition: NEXT.edition });
    expect({ killed: s.killed, counted: s.counted, shrine: s.shrine, shrines: s.shrines, opened: s.opened, spent: s.spent }).toEqual({ killed: from.killed, counted: from.counted, shrine: LAST, shrines: SHRINES, opened: [20], spent: from.spent });
    expect(s.killed.filter((id) => alive.includes(id)), 'dead who stand again').toEqual([]);
    const bossPeople = fortGroups(BUILT).filter((f) => BOSSES.some((b) => b.fortId === f.fortId)).flatMap((f) => [...f.ids]);
    expect(bossPeople.filter((id) => alive.includes(id)), "a beaten boss's people").toEqual([]);
    expect(removed.filter((id) => FIVE.includes(id)), 'of the five, taken out').toEqual([]);
    expect(FIVE.map((id) => times(alive, id)), 'the five in the game').toEqual([1, 1, 1, 1, 1]);
    // (whoever lived before lives, and nobody but the five is new)
    const dead = new Set([...from.killed, ...bossPeople]);
    expect([...alive].sort((a, b) => a - b)).toEqual([...FIFTH.map((r) => r[0]).filter((id) => !dead.has(id)), ...FIVE].sort((a, b) => a - b));
    expect(L.battles?.map((b) => b.groupId)).toEqual([271]);
    expect(battles.list().map((b) => ({ groupId: b.groupId, state: b.state }))).toEqual([{ groupId: 271, state: 'waiting' }]);
  }, T);

  it('the numbers of the five among his dead (no edition 4 could write them): forgotten all the same, and all five stand', () => {
    const from = saved();
    const { s, alive } = goesOn({ ...from, killed: [...from.killed, ...FIVE] });
    expect(s.killed).toEqual(from.killed);
    expect(FIVE.map((id) => times(alive, id))).toEqual([1, 1, 1, 1, 1]);
  }, T);

  it('the control: without the entry that names them the two reds would lie dead for such a save. The three stand by the rule of the battle alone', () => {
    const from = saved();
    const { alive } = goesOn({ ...from, killed: [...from.killed, ...FIVE] }, EDITIONS.slice(0, -1));
    expect(REDS.filter((id) => alive.includes(id))).toEqual([]);
    expect(THREE.filter((id) => alive.includes(id))).toEqual(THREE);
  }, T);

  it('on the new map: a red he killed stays dead and the question is not asked again; the battle won, its three are gone and nobody else is', () => {
    const from = saved({ edition: NEXT.edition });
    const mid = goesOn({ ...from, killed: [...from.killed, REDS[0], THREE[0]] });
    expect(unseenEditions(from, EDITIONS)).toEqual([]);
    expect(FIVE.map((id) => times(mid.alive, id)), 'one red dead; a battle not won keeps nobody dead').toEqual([1, 1, 1, 0, 1]);
    const won = goesOn({ ...from, battles: [271] });
    expect(FIVE.map((id) => times(won.alive, id)), 'the battle won').toEqual([0, 0, 0, 1, 1]);
    expect(won.battles.list().map((b) => b.state)).toEqual(['won']);
    expect(won.removed.filter((id) => !from.killed.includes(id) && !fortGroups(BUILT).some((f) => [...f.ids].includes(id))).sort((a, b) => a - b), 'taken out besides').toEqual(THREE);
  }, T);
});
