// THE FIGHT AT THE CAMPFIRE (campfireFight.ts) AND THE SAVES OF BEFORE: a run saved on edition 7 of the map, carried onto a journey with the clearing, its levelled
// ground and its fight, in the order of the page (game/main.ts); and the well's heart through the saves after it. Until the edition that brings them is in
// mapEdition.ts it stands here, `NEXT`, and names what that entry has to name. Seed 1, whose enemies the rosters record. After the pattern of denSave.test.ts.
//  - none of the three has an id or a group that any edition ever used, and whoever edition 7 had is the same one, in his place;
//  - all that was his is as it was, the den's heart too; the three stand, each once, by the rule of the battle;
//  - the battle won, they are gone and nobody else is; its well gives one heart, once, also through a save and a load.
// Every row prints one line, `CAMPFIRE SAVE …`.
import { beforeAll, describe, expect, it } from 'vitest';
import { ABILITY_ORDER, FIXED_DT, type InputState, type Level } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { Heightfield } from '../../core/terrain';
import { HeartBattles } from '../../game/battles';
import { enterWithHearts, HEARTS_MAX, HeartTracker, pipsForKills } from '../../game/hearts';
import { carryOver, currentEdition, MAP_EDITIONS, unseenEditions, type MapEdition } from '../../game/mapEdition';
import first from '../../game/mapRosters/edition1.json';
import second from '../../game/mapRosters/edition2.json';
import third from '../../game/mapRosters/edition3.json';
import fourth from '../../game/mapRosters/edition4.json';
import fifth from '../../game/mapRosters/edition5.json';
import sixth from '../../game/mapRosters/edition6.json';
import seventh from '../../game/mapRosters/edition7.json';
import { apart, names, NEAR, rowOf, type Row } from '../../game/mapRosters.testkit';
import { components } from '../../game/registry';
import { resumePointsOf, routeFacts } from '../../game/resume';
import { applySaveToLevel, fortGroups, parseSave, provenWins, serializeSave, type RunSave } from '../../game/runSave';
import { prepareNav } from '../../mechanics/enemies';
import type { Player } from '../../mechanics/player';
import { PLAYER } from '../../mechanics/shared/tuning';
import { buildJourney } from '../ascent/journey';
import { CAMPFIRE_GROUND_ON } from '../campfireGround';
import { CAMPFIRE_ON } from './campfire';
import { CAMPFIRE_FIGHT, CAMPFIRE_FIGHT_ON } from './campfireFight';
import { FALLS_HILL_ON } from '../fallsHill';
import { RING_GROUND_ON } from '../ringGround';
import { SUMMER_KEEPERS, SUMMER_WOOD_ON } from './summerFights';
import { SUMMER_SIDE_ON } from './summerSide';
import { SUMMER_TOWN_ON } from './summerTown';
import { SUMMER_WOOD } from './summerWood';
import { GRAVEYARD } from './mournersOn';
import { WATCH_CRAGS_ON } from '../watchCrags';
import { WATCH_V2_ON } from './watchV2On';
import { GARDEN_GROUPS_ON } from './palace/gardenGroups';
import { TEMPLE_COURT_ON } from './palace/templeCourt';
import { TEMPLE_COURT_GROUND_ON } from '../palaceGround';

const T = 1_800_000;
// (by hand once more: saves use these numbers)
const BERSERKER = 2511, WHITES = [2512, 2513], THREE = [BERSERKER, ...WHITES], G = 345;
/** the den's battle: won, and its well drunk, in every save here */
const DEN = 271;
const ROSTERS = [first, second, third, fourth, fifth, sixth, seventh] as unknown as Row[][];
/** the edition the saves are from */
// (the two reds behind the door by the brook, group 520, left for good with edition 14; no switch brings them back)
const BEFORE = 7, SEVENTH = ROSTERS[BEFORE - 1].filter((r) => r[2] !== 520);

const NEXT: MapEdition = MAP_EDITIONS.find((e) => e.changed.groups?.includes(G)) ?? { edition: currentEdition(MAP_EDITIONS) + 1, news: 'the campfire', changed: { groups: [G] } };
const EDITIONS: readonly MapEdition[] = [...MAP_EDITIONS.filter((e) => e.edition < NEXT.edition), NEXT];

function build(): Level {
  const on = [CAMPFIRE_ON, CAMPFIRE_GROUND_ON, CAMPFIRE_FIGHT_ON];
  const off: { on: boolean }[] = [FALLS_HILL_ON, RING_GROUND_ON, SUMMER_TOWN_ON, SUMMER_SIDE_ON, SUMMER_WOOD_ON, SUMMER_KEEPERS as { on: boolean }, SUMMER_WOOD.quiet as { on: boolean }, GRAVEYARD, WATCH_V2_ON, WATCH_CRAGS_ON, GARDEN_GROUPS_ON, TEMPLE_COURT_ON, TEMPLE_COURT_GROUND_ON];
  const wasOn = on.map((s) => s.on), wasOff = off.map((s) => s.on);
  for (const s of on) s.on = true;
  for (const s of off) s.on = false;
  try { return buildJourney(1); } finally {
    on.forEach((s, i) => (s.on = wasOn[i]));
    off.forEach((s, i) => (s.on = wasOff[i]));
  }
}

const BOSSES = [{ fortId: 1, boss: 'banditKing' }, { fortId: 2, boss: 'dragonEmpress' }, { fortId: 3, boss: 'hollowRonin' }] as RunSave['beaten'];
/** Where a run was saved: its last resume point, the bosses beaten by then, and how many he had killed at the least. */
interface From { shrine: number; beaten: RunSave['beaten']; many: number }
/** the shrine before the valley and the palace, as in denSave.test.ts */
const VILLAGE: From = { shrine: 18, beaten: BOSSES, many: 40 };
/** he has only just beaten the King: the point his fall gives (bossExits.ts), beside the clearing */
const KING: From = { shrine: 91, beaten: BOSSES.slice(0, 1), many: 15 };

/** 2.2 m from the well's middle, on the level ring (campfireLive.test.ts, row 8) */
const BY_WELL = [-45.9, -129.9] as const;

const ascending = (ids: Iterable<number>) => [...ids].sort((a, b) => a - b);
const times = (ids: readonly number[], id: number) => ids.filter((q) => q === id).length;

describe('a run saved on edition 7 goes on with the campfire and its fight', () => {
  let BUILT: Level;
  beforeAll(() => { BUILT = build(); }, T);

  /** Through the text, as it is stored. */
  const stored = (s: RunSave): RunSave => parseSave(serializeSave(s), { level: 'journey', seed: 1 })!;

  /** Everybody south of his last resume point is dead, but for the bosses' own people, who are never saved as dead by name. */
  const saved = ({ shrine, beaten }: From, extra: Partial<RunSave> = {}): RunSave => {
    const points = resumePointsOf(BUILT), z = points.find((c) => c.id === shrine)!.pos.z;
    const held = new Set(fortGroups(BUILT).flatMap((f) => [...f.ids]));
    const killed = SEVENTH.filter((r) => r[5] < z && !held.has(r[0])).map((r) => r[0]), counted = extra.counted ?? killed;
    return stored({
      v: 1, level: 'journey', seed: 1, edition: BEFORE, shrine, pose: null, time: 1500, kills: counted.length, deaths: 3,
      shrines: points.filter((c) => (c.bossExit === undefined ? c.pos.z <= z : beaten.some((b) => b.fortId === c.bossExit))).map((c) => c.id),
      bosses: beaten.length, beaten, rung: [], abilities: ABILITY_ORDER.slice(0, beaten.length), killed, counted,
      spent: (BUILT.pickups ?? []).filter((p) => p.pos.z < z).map((p) => p.id), opened: [21], reached: [21],
      battles: [DEN], wells: [DEN], hearts: pipsForKills(PLAYER.hearts, counted.length), savedAt: 0, ...extra,
    });
  };

  /** "Continue", in the page's order: the save proven and carried over, the battles before the dead are taken out, then everybody in. */
  const goesOn = (from: RunSave, editions: readonly MapEdition[] = EDITIONS) => {
    const L = structuredClone(BUILT), sim = new Sim(L, { activation: true });
    const own = provenWins(from, L), s = carryOver(own, unseenEditions(own, editions), L, routeFacts(L, sim.physics));
    const battles = new HeartBattles(L, s, { sim, spawn: (q) => components.spawnSome(sim, L, q) });
    const removed = applySaveToLevel(L, s);
    const player = components.createPlayer(sim, L) as unknown as Player;
    components.spawnEnemies(sim, L);
    const hearts = HeartTracker.of(PLAYER.hearts, s, () => 0, { wells: () => battles.hearts });
    const alive = sim.actors.filter((a) => a.faction === 'enemy' && a.hp() > 0).map((a) => a.id);
    const states = () => battles.list().map((b) => ({ groupId: b.groupId, state: b.state, drunk: !!b.drunk })).sort((a, b) => a.groupId - b.groupId);
    return { L, sim, s, own, battles, removed, player, hearts, alive, states };
  };

  /** The same, played: he steps in with his hearts and stands by the well. (The registry has one combat kit: of use only until the next is made.) */
  const atTheWell = (from: RunSave) => {
    const p = goesOn(from), { sim, battles, player, hearts, s } = p, kills = new Set(s.counted).size;
    prepareNav(sim.physics);
    enterWithHearts(hearts, kills, 'start', player, sim.events);
    const [x, z] = BY_WELL, at: Vec3 = { x, y: new Heightfield(BUILT.terrain).height(x, z) + 0.02, z };
    player.teleport(at, sim.context(emptyInput(), FIXED_DT), 0);
    const step = (input: InputState): boolean => {
      sim.step(input, FIXED_DT);
      battles.step(sim.context(input, FIXED_DT));
      return battles.drink(player, input, FIXED_DT, true, () => hearts.grown(kills, 'well') ?? hearts.sync(kills));
    };
    /** He lets go of the key, then holds it for 3 s: how many times the well was emptied. */
    const drinks = (): number => {
      let n = 0;
      for (let i = 0; i < 20; i++) step(emptyInput());
      for (let i = 0; i < Math.round(3 / FIXED_DT); i++) if (step(scriptedInput(['drink']))) n++;
      return n;
    };
    const hp = () => [player.hp(), player.maxHp()];
    /** What the page would write now. */
    const save = () => stored({ ...s, ...hearts.saved(), ...battles.saved() });
    return { ...p, drinks, hp, save, says: () => battles.line(player, null)?.says?.kind ?? null };
  };

  /** The battle won on the new map, its well not yet drunk from. By the King's fall: a run at the Village shrine may have eight hearts already, and then a well adds none. */
  const wonSave = (): RunSave => {
    const from = saved(KING);
    return saved(KING, { edition: NEXT.edition, counted: [...from.counted, ...THREE], battles: [DEN, G] });
  };

  it('1. no id and no group of the three was ever used by an edition, nor is an id used twice now', () => {
    for (const [i, rows] of ROSTERS.entries()) {
      expect(rows.length, `edition ${i + 1} has its enemies`).toBeGreaterThan(50);
      expect(rows.filter((r) => THREE.includes(r[0]) || r[2] === G), `edition ${i + 1}`).toEqual([]);
    }
    const ids = BUILT.spawns.enemies.map((e) => e.id);
    console.log(`CAMPFIRE SAVE 1 ${THREE.join(', ')} and group ${G} against ${ROSTERS.length} rosters of ${ROSTERS.map((r) => r.length).join(', ')}; ${ids.length} enemies now`);
    expect(ids.length).toBeGreaterThan(50);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i), 'ids used twice').toEqual([]);
    expect([CAMPFIRE_FIGHT.berserker.id, ...CAMPFIRE_FIGHT.whites.map((w) => w.id), CAMPFIRE_FIGHT.group]).toEqual([...THREE, G]);
  });

  it("2. the map is edition 7's, everybody the same one in his place, and these three more; the next edition names them and nobody else", () => {
    const now = new Map(BUILT.spawns.enemies.map((e) => [e.id, rowOf(e)])), bad: string[] = [];
    for (const r of SEVENTH) {
      const t = now.get(r[0]);
      if (!t) bad.push(`${r[0]} (${r[1]}) is gone`);
      else if (t[1] !== r[1] || t[2] !== r[2] || apart(t.slice(3) as number[], r.slice(3) as number[]) > NEAR) bad.push(`${r.join(', ')} is now ${t.join(', ')}`);
    }
    const had = new Set(SEVENTH.map((r) => r[0])), added = ascending([...now.keys()].filter((id) => !had.has(id)));
    const named = ascending([...now.values()].filter((r) => names(NEXT.changed, r[0], r[2])).map((r) => r[0]));
    console.log(`CAMPFIRE SAVE 2 ${SEVENTH.length} enemies of edition ${BEFORE} against ${now.size} now: ${bad.length} changed, new ${added.join(', ')}; edition ${NEXT.edition} names ${named.join(', ')}`);
    expect(SEVENTH.length).toBeGreaterThan(50);
    expect(bad).toEqual([]);
    expect(added, 'new on the map').toEqual(THREE);
    expect(THREE.map((id) => now.get(id)!.slice(1, 3))).toEqual([['berserker', G], ['phantom', G], ['phantom', G]]);
    expect(named, 'named by the next edition').toEqual(THREE);
  });

  it.each([['at the Village shrine', VILLAGE], ["at the King's fall, only he beaten", KING]] as const)(
    '3. saved %s: everything of his is kept, his dead stay dead, the three stand, each once, and the den stays won and drunk', (where, place) => {
      const from = saved(place), { L, s, own, removed, alive, states, hearts } = goesOn(from);
      const bossPeople = fortGroups(BUILT).filter((f) => place.beaten.some((b) => b.fortId === f.fortId)).flatMap((f) => [...f.ids]);
      const denPeople = SEVENTH.filter((r) => r[2] === DEN).map((r) => r[0]);
      console.log(`CAMPFIRE SAVE 3 ${where}: ${from.killed.length} dead, ${from.counted.length} counted, ${from.shrines.length} resume points, ${from.beaten.length} beaten, ${from.spent.length} spent, `
        + `${from.hearts} hearts from kills and ${from.wells?.length} from wells; ${removed.length} taken out, ${alive.length} alive, of the three ${THREE.filter((id) => alive.includes(id)).length}`);
      expect(from.killed.length, 'he had killed many').toBeGreaterThan(place.many);
      expect(from.spent.length, 'and spent something').toBeGreaterThan(0);
      expect(from.shrines, 'and reached it').toContain(place.shrine);
      expect(from.hearts, 'and had hearts above the start').toBeGreaterThan(PLAYER.hearts.start);
      expect(own.beaten, 'his bosses are proven').toEqual(place.beaten);
      // (the whole save, but for the edition it is on now)
      expect(s).toEqual({ ...own, edition: NEXT.edition });
      const kept = ({ killed, counted, shrine, shrines, beaten, abilities, spent, opened, time, kills, hearts: h, battles, wells }: RunSave) =>
        ({ killed, counted, shrine, shrines, beaten, abilities, spent, opened, time, kills, hearts: h, battles, wells });
      expect(kept(s)).toEqual(kept(from));
      expect([s.shrine, s.time, s.battles, s.wells]).toEqual([place.shrine, 1500, [DEN], [DEN]]);
      expect(hearts.maxHp, "the den's heart is still his").toBe(Math.min(HEARTS_MAX, from.hearts! + 1));

      expect(s.killed.filter((id) => alive.includes(id)), 'dead who stand again').toEqual([]);
      expect(bossPeople.length).toBeGreaterThan(0);
      expect(bossPeople.filter((id) => alive.includes(id)), "a beaten boss's people").toEqual([]);
      expect(removed.filter((id) => THREE.includes(id)), 'of the three, taken out').toEqual([]);
      expect(THREE.map((id) => times(alive, id)), 'the three in the game').toEqual([1, 1, 1]);
      // (whoever lived before lives, and nobody but the three is new)
      expect(denPeople.length).toBe(3);
      const dead = new Set([...from.killed, ...bossPeople, ...denPeople]), lived = SEVENTH.map((r) => r[0]).filter((id) => !dead.has(id));
      expect(lived.length, 'some lived').toBeGreaterThan(0);
      expect(ascending(alive)).toEqual(ascending([...lived, ...THREE]));

      expect(ascending(L.battles!.map((b) => b.groupId))).toEqual([DEN, G]);
      expect(states()).toEqual([{ groupId: DEN, state: 'won', drunk: true }, { groupId: G, state: 'waiting', drunk: false }]);
    }, T);

  it('4. the numbers of the three among his dead (no edition 7 could write them): forgotten by the edition, and all three stand', () => {
    const from = saved(VILLAGE), { s, alive } = goesOn({ ...from, killed: [...from.killed, ...THREE] });
    console.log(`CAMPFIRE SAVE 4 ${from.killed.length + THREE.length} dead in the save, ${s.killed.length} carried over; of the three ${THREE.filter((id) => alive.includes(id)).length} stand`);
    expect(from.killed.length).toBeGreaterThan(VILLAGE.many);
    expect(s.killed).toEqual(from.killed);
    expect(THREE.map((id) => times(alive, id))).toEqual([1, 1, 1]);
  }, T);

  it('4. the control: without the entry that names them their numbers stay among his dead, and they stand all the same, by the rule of the battle alone (it is not the edition that holds them)', () => {
    const from = saved(VILLAGE), { s, alive } = goesOn({ ...from, killed: [...from.killed, ...THREE] }, EDITIONS.slice(0, -1));
    console.log(`CAMPFIRE SAVE 4 without the entry: ${s.killed.length} dead carried over, the three among them; of the three ${THREE.filter((id) => alive.includes(id)).length} stand`);
    expect(s.killed.filter((id) => THREE.includes(id)), 'not forgotten').toEqual(THREE);
    expect(THREE.map((id) => times(alive, id))).toEqual([1, 1, 1]);
  }, T);

  it('5. won and not yet drunk, saved and loaded: the three are gone and nobody else is; he drinks: one heart more, full health; never again, also after another load', () => {
    const from = wonSave(), waiting = goesOn({ ...from, battles: [DEN] }).alive;
    const p = atTheWell(from);
    expect(unseenEditions(from, EDITIONS), 'nothing to ask on the new map').toEqual([]);
    expect(THREE.filter((id) => waiting.includes(id)), 'before the win they stood').toEqual(THREE);
    expect(THREE.filter((id) => p.alive.includes(id)), 'the three').toEqual([]);
    expect(ascending(p.alive), 'everybody else').toEqual(ascending(waiting.filter((id) => !THREE.includes(id))));
    expect(p.states()).toEqual([{ groupId: DEN, state: 'won', drunk: true }, { groupId: G, state: 'won', drunk: false }]);

    const [hp, max] = p.hp();
    expect([hp, max], 'he comes in whole, with the hearts he had').toEqual([from.hearts! + 1, from.hearts! + 1]);
    expect(max, 'there is room for one more').toBeLessThan(HEARTS_MAX);
    // (hurt, so that full health is something he is given)
    p.player.health.hp = 2;
    const firstTry = p.drinks(), after = p.hp(), secondTry = p.drinks(), again = p.hp(), kept = p.save();
    const q = atTheWell(kept), loaded = q.hp(), states = q.states(), thirdTry = q.drinks();
    console.log(`CAMPFIRE SAVE 5 ${waiting.length} alive before the win, ${p.alive.length} after; hearts 2 of ${max}, ${firstTry} drink, ${after.join(' of ')}; at once again ${secondTry}, ${again.join(' of ')}; `
      + `loaded ${loaded.join(' of ')}, a third try ${thirdTry}, ${q.hp().join(' of ')}`);
    expect(firstTry, 'he really drank, once').toBe(1);
    expect(after).toEqual([max + 1, max + 1]);
    expect([secondTry, again], 'at once again').toEqual([0, [max + 1, max + 1]]);
    expect([kept.battles, kept.wells, kept.hearts]).toEqual([[DEN, G], [DEN, G], from.hearts]);
    expect(loaded, 'after the load').toEqual([max + 1, max + 1]);
    expect(states).toEqual([{ groupId: DEN, state: 'won', drunk: true }, { groupId: G, state: 'won', drunk: true }]);
    expect(THREE.filter((id) => q.alive.includes(id)), 'the three after the load').toEqual([]);
    expect([thirdTry, q.says(), q.hp()], 'a third try').toEqual([0, null, [max + 1, max + 1]]);
  }, T);

  it('6. the control for row 5: the same save with 345 taken out of `wells`, and the well gives a heart', () => {
    const p = atTheWell(wonSave());
    expect(p.drinks(), 'he drank before the save').toBe(1);
    const kept = p.save();
    expect(kept.wells).toEqual([DEN, G]);
    const q = atTheWell({ ...kept, wells: [DEN] }), [, max] = q.hp(), says = q.says(), n = q.drinks();
    console.log(`CAMPFIRE SAVE 6 wells ${kept.wells?.join(', ')} cut to ${DEN}: the line says ${says}, ${n} drink, hearts ${max} -> ${q.hp().join(' of ')}`);
    expect(says).toBe('wellOpen');
    expect(n).toBe(1);
    expect(q.hp()).toEqual([max + 1, max + 1]);
  }, T);
});
