// THE MOURNERS' GRAVEYARD (mourners.ts) AND THE SAVES OF BEFORE: a run saved on the edition before it, carried onto a journey with the clearing and its five, in the
// order of the page (game/main.ts); and the well's heart through the saves after it. After the pattern of campfireSave.test.ts. Seed 1, whose enemies the rosters record.
// NO EDITION IS WRITTEN HERE: it is the one that names group 7701, or, until that is in mapEdition.ts, the next free one; the rosters are read by number.
//  - none of the five has an id or a group that any edition before ever used, and whoever the edition before had is the same one, in his place;
//  - all that was his is as it was, the hearts of the den and the campfire too; the five stand, each once, by the rule of the battle;
//  - the battle not won, its well is shut; won, the five are gone and nobody else is; its well gives one heart, once, also through a save and a load;
//  - a pose among the graves never puts him into a stone, the tree, the well or the ground.
// Every row prints one line, `MOURNERS SAVE …`.
import { beforeAll, describe, expect, it } from 'vitest';
import { ABILITY_ORDER, FIXED_DT, type InputState, type Level } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { Heightfield } from '../../core/terrain';
import { HeartBattles } from '../../game/battles';
import { enterWithHearts, HEARTS_MAX, HeartTracker, pipsForKills } from '../../game/hearts';
import { carryOver, currentEdition, MAP_EDITIONS, unseenEditions, type MapEdition } from '../../game/mapEdition';
import { apart, MOVED, names, NEAR, placeToday, rostersOf, rowOf } from '../../game/mapRosters.testkit';
import { components } from '../../game/registry';
import { previousShrinePos, resolveResumePose, resumeAt, resumePoint, resumePointsOf, routeFacts, searchReturnPose, validReturnPose } from '../../game/resume';
import { applySaveToLevel, fortGroups, levelShape, parseSave, persistableKilled, provenWins, resumePoseOf, serializeSave, type RunSave } from '../../game/runSave';
import { prepareNav } from '../../mechanics/enemies';
import type { Player } from '../../mechanics/player';
import { PLAYER } from '../../mechanics/shared/tuning';
import { buildJourney } from '../ascent/journey';
import { inMourners, MOURNERS } from './mourners';
import { WATCH_CRAGS_ON } from '../watchCrags';
import { WATCH_V2_ON } from './watchV2On';
import { GARDEN_GROUPS_ON } from './palace/gardenGroups';
import { TEMPLE_COURT_ON } from './palace/templeCourt';
import { TEMPLE_COURT_GROUND_ON } from '../palaceGround';

const T = 1_800_000;
// (by hand once more: saves use these numbers)
const FIVE = [7712, 7713, 7714, 7715, 7716], WHITE = 7713, G = 7701, WELL = [95.2, 563.1] as const;
/** the den's battle and the campfire's: won, and their wells drunk, in every save here */
const WON = [271, 345];

const NEXT: MapEdition = MAP_EDITIONS.find((e) => e.changed.groups?.includes(G)) ?? { edition: currentEdition(MAP_EDITIONS) + 1, news: 'the mourners graveyard', changed: { groups: [G] } };
const EDITIONS: readonly MapEdition[] = [...MAP_EDITIONS.filter((e) => e.edition < NEXT.edition), NEXT];
/** the edition the saves are from; `rostersOf` reads every edition's file up to it, and throws where one is missing */
// (group 520 behind the brook door left with edition 14; Watch camp reds 2140-2143 and top sorcerer 2157 left with edition 15)
const BEFORE = NEXT.edition - 1, ROSTERS = rostersOf(EDITIONS.slice(0, -1));
const LAST = ROSTERS[ROSTERS.length - 1].rows.filter((r) => r[2] !== 520 && !(r[0] >= 2140 && r[0] <= 2143) && r[0] !== 2157);

function build(): Level {
  const was = { on: MOURNERS.on, guards: MOURNERS.guards, w: WATCH_V2_ON.on, c: WATCH_CRAGS_ON.on };
  Object.assign(MOURNERS, { on: true, guards: true });
  WATCH_V2_ON.on = false;
  WATCH_CRAGS_ON.on = false;
  const later: { on: boolean }[] = [GARDEN_GROUPS_ON, TEMPLE_COURT_ON, TEMPLE_COURT_GROUND_ON], wasLater = later.map((s) => s.on);
  for (const s of later) s.on = false;
  try { return buildJourney(1); } finally { later.forEach((s, i) => (s.on = wasLater[i])); Object.assign(MOURNERS, { on: was.on, guards: was.guards }); WATCH_V2_ON.on = was.w; WATCH_CRAGS_ON.on = was.c; }
}

const BOSSES = [{ fortId: 1, boss: 'banditKing' }, { fortId: 2, boss: 'dragonEmpress' }, { fortId: 3, boss: 'hollowRonin' }] as RunSave['beaten'];
/** resume points: the Village shrine, past the valley; and the one the Ronin's fall gives, before it */
const VILLAGE = 18, RONIN = 93;
/** 2.2 m from the well's middle */
const BY_WELL = [95.2, 565.3] as const;

const ascending = (ids: Iterable<number>) => [...ids].sort((a, b) => a - b);
const ofFive = (ids: readonly number[]) => FIVE.map((id) => ids.filter((q) => q === id).length);

describe("a run saved on the edition before goes on with the Mourners' graveyard", () => {
  let BUILT: Level, land: Heightfield;
  beforeAll(() => { BUILT = build(); land = new Heightfield(BUILT.terrain); }, T);
  const feet = (x: number, z: number, up = 0.02): Vec3 => ({ x, y: land.height(x, z) + up, z });

  /** Through the text, as it is stored. */
  const stored = (s: RunSave): RunSave => parseSave(serializeSave(s), { level: 'journey', seed: 1 })!;

  /** Everybody south of his last resume point is dead, but for whoever is never saved as dead by name: the bosses' people, and those of a battle not won. */
  const saved = (shrine: number, extra: Partial<RunSave> = {}): RunSave => {
    const points = resumePointsOf(BUILT), z = points.find((c) => c.id === shrine)!.pos.z;
    const open = new Set(BUILT.battles!.map((b) => b.groupId).filter((g) => !WON.includes(g)));
    const held = new Set(fortGroups(BUILT).flatMap((f) => [...f.ids]));
    const killed = extra.killed ?? LAST.filter((r) => r[5] < z && !held.has(r[0]) && !open.has(r[2])).map((r) => r[0]), counted = extra.counted ?? killed;
    return stored({
      v: 1, level: 'journey', seed: 1, edition: BEFORE, shrine, pose: null, time: 2400, kills: counted.length, deaths: 3,
      shrines: points.filter((c) => (c.bossExit === undefined ? c.pos.z <= z : BOSSES.some((b) => b.fortId === c.bossExit))).map((c) => c.id),
      bosses: BOSSES.length, beaten: BOSSES, rung: [], abilities: ABILITY_ORDER.slice(0, BOSSES.length), killed, counted,
      spent: (BUILT.pickups ?? []).filter((p) => p.pos.z < z).map((p) => p.id), opened: [21], reached: [21],
      battles: WON, wells: WON, hearts: pipsForKills(PLAYER.hearts, counted.length), savedAt: 0, ...extra,
    });
  };
  /** The battle won on the new map, its well not yet drunk from. `few`: he ran past nearly everybody, so there is room for more than one heart. */
  const wonSave = (few: boolean): RunSave => {
    const all = saved(RONIN).killed, killed = few ? all.slice(0, 4) : all;
    return saved(RONIN, { edition: NEXT.edition, killed, counted: [...killed, ...FIVE], battles: [...WON, G] });
  };

  /** "Continue", in the page's order: the save proven and carried over, the battles before the dead are taken out, then everybody in. */
  const goesOn = (from: RunSave) => {
    const L = structuredClone(BUILT), sim = new Sim(L, { activation: true });
    const own = provenWins(from, L), s = carryOver(own, unseenEditions(own, EDITIONS), L, routeFacts(L, sim.physics));
    const battles = new HeartBattles(L, s, { sim, spawn: (q) => components.spawnSome(sim, L, q) });
    const removed = applySaveToLevel(L, s);
    const player = components.createPlayer(sim, L) as unknown as Player;
    components.spawnEnemies(sim, L);
    const hearts = HeartTracker.of(PLAYER.hearts, s, () => 0, { wells: () => battles.hearts });
    const alive = sim.actors.filter((a) => a.faction === 'enemy' && a.hp() > 0).map((a) => a.id);
    /** (the graveyard's, and the two won before) */
    const states = () => [...WON, G].map((g) => { const b = battles.list().find((q) => q.groupId === g); return [g, b?.state, !!b?.drunk]; });
    return { L, sim, s, own, battles, removed, player, hearts, alive, states };
  };

  /** The same, played: he steps in with his hearts and stands by the well. (The registry has one combat kit: of use only until the next is made.) */
  const atTheWell = (from: RunSave) => {
    const p = goesOn(from), { sim, battles, player, hearts, s } = p, kills = new Set(s.counted).size;
    prepareNav(sim.physics);
    enterWithHearts(hearts, kills, 'start', player, sim.events);
    player.teleport(feet(...BY_WELL), sim.context(emptyInput(), FIXED_DT), 0);
    const step = (input: InputState, frozen = false): boolean => {
      if (!frozen) {
        sim.step(input, FIXED_DT);
        battles.step(sim.context(input, FIXED_DT));
      }
      return battles.drink(player, input, FIXED_DT, true, () => hearts.grown(kills, 'well') ?? hearts.sync(kills));
    };
    /** He lets go of the key, then holds it for 3 s: how many times the well was emptied. `frozen`: the world stands still meanwhile, so that no enemy breaks it off. */
    const drinks = (frozen = false): number => {
      let n = 0;
      for (let i = 0; i < 20; i++) step(emptyInput());
      for (let i = 0; i < Math.round(3 / FIXED_DT); i++) if (step(scriptedInput(['drink']), frozen)) n++;
      return n;
    };
    /** What the page would write now. */
    const save = () => stored({ ...s, ...hearts.saved(), ...battles.saved() });
    return { ...p, drinks, save, hp: () => [player.hp(), player.maxHp()], says: () => battles.line(player, null)?.says ?? null };
  };

  it('1. no id and no group of the five was ever used by an edition before; the map is the edition before, everybody in his place, and these five more', () => {
    for (const { edition, rows } of ROSTERS) {
      expect(rows.length, `edition ${edition} has its enemies`).toBeGreaterThan(50);
      expect(rows.filter((r) => FIVE.includes(r[0]) || r[2] === G), `edition ${edition}`).toEqual([]);
    }
    const ids = BUILT.spawns.enemies.map((e) => e.id), now = new Map(BUILT.spawns.enemies.map((e) => [e.id, rowOf(e)])), bad: string[] = [];
    for (const r of LAST) {
      const t = now.get(r[0]);
      if (!t) bad.push(`${r[0]} (${r[1]}) is gone`);
      else if (t[1] !== r[1] || t[2] !== r[2] || apart([t[3], t[4], t[5]], placeToday([r[3], r[4], r[5]], BEFORE, MOVED)) > NEAR) bad.push(`${r.join(', ')} is now ${t.join(', ')}`);
    }
    const had = new Set(LAST.map((r) => r[0])), added = ascending(ids.filter((id) => !had.has(id)));
    const named = ascending([...now.values()].filter((r) => names(NEXT.changed, r[0], r[2])).map((r) => r[0]));
    console.log(`MOURNERS SAVE 1 ${ROSTERS.length} rosters of ${ROSTERS.map((r) => r.rows.length).join(', ')}; ${ids.length} enemies now, ${bad.length} changed, new ${added.join(', ')}; edition ${NEXT.edition} names ${named.join(', ')}`);
    expect(ROSTERS.map((r) => r.edition)).toEqual(Array.from({ length: BEFORE }, (_, i) => i + 1));
    expect(new Set(ids).size, 'no id twice').toBe(ids.length);
    expect(bad).toEqual([]);
    expect(added, 'new on the map').toEqual(FIVE);
    expect(named, 'named by the edition').toEqual(FIVE);
    expect(FIVE.map((id) => now.get(id)!.slice(1, 3))).toEqual(['heavy', 'phantom', 'wanderer', 'sorcerer', 'wisp'].map((c) => [c, G]));
    const well = BUILT.battles!.find((b) => b.groupId === G)!.well!;
    expect([well.x, well.z]).toEqual(WELL);
  });

  it.each([['at the Village shrine', VILLAGE], ["at the Ronin's fall, before the valley", RONIN]] as const)(
    '2. saved %s: everything of his is kept, his dead stay dead, the five stand, each once, the other two battles stay won and drunk', (where, shrine) => {
      const from = saved(shrine), { L, s, own, removed, alive, states, hearts } = goesOn(from);
      const bossPeople = fortGroups(BUILT).filter((f) => BOSSES.some((b) => b.fortId === f.fortId)).flatMap((f) => [...f.ids]);
      const wonPeople = LAST.filter((r) => WON.includes(r[2])).map((r) => r[0]);
      console.log(`MOURNERS SAVE 2 ${where}: ${from.killed.length} dead, ${from.shrines.length} resume points, ${from.beaten.length} beaten, ${from.spent.length} spent, ${from.hearts} hearts from kills and `
        + `${from.wells?.length} from wells; ${removed.length} taken out, ${alive.length} alive, of the five ${FIVE.filter((id) => alive.includes(id)).length}`);
      expect(from.killed.length, 'he had killed many').toBeGreaterThan(40);
      expect(from.spent.length, 'and spent something').toBeGreaterThan(0);
      expect(from.shrines, 'and reached it').toContain(shrine);
      expect(own.beaten, 'his bosses are proven').toEqual(BOSSES);
      // (the whole save, but for the edition it is on now: hearts, dead, shrines, bosses, spent, clock and score)
      expect(s).toEqual({ ...own, edition: NEXT.edition });
      expect(own).toEqual(from);
      expect(hearts.maxHp, 'both wells are still his').toBe(Math.min(HEARTS_MAX, from.hearts! + 2));

      expect(removed.filter((id) => FIVE.includes(id)), 'of the five, taken out').toEqual([]);
      expect(ofFive(alive), 'the five in the game').toEqual([1, 1, 1, 1, 1]);
      expect(L.spawns.enemies.filter((e) => e.snowAssassin && FIVE.includes(e.id)).map((e) => e.id), 'the white one').toEqual([WHITE]);
      // (whoever lived before lives, and nobody but the five is new)
      expect(bossPeople.length).toBeGreaterThan(0);
      expect(wonPeople.length).toBe(6);
      const dead = new Set([...from.killed, ...bossPeople, ...wonPeople]), lived = LAST.map((r) => r[0]).filter((id) => !dead.has(id));
      expect(lived.length, 'some lived').toBeGreaterThan(0);
      expect(ascending(alive)).toEqual(ascending([...lived, ...FIVE]));
      expect(states()).toEqual([[271, 'won', true], [345, 'won', true], [G, 'waiting', false]]);
    }, T);

  it('3. not won: the five are never saved as dead, and stand even if a save on this very edition says they are; the well is shut. The control: won, the same key empties it', () => {
    const from = saved(RONIN, { edition: NEXT.edition }), p = atTheWell({ ...from, killed: [...from.killed, ...FIVE] });
    const dead = (held = p.battles.held) => persistableKilled([...from.killed, ...FIVE], fortGroups(BUILT), new Set(BOSSES.map((b) => b.fortId)), held);
    const kept = dead(), ifWon = dead({ ...p.battles.held, won: new Set([...WON, G]) }), before = p.hp(), n = p.drinks(true), says = p.says();
    const q = atTheWell(wonSave(true)), control = q.drinks(true);
    console.log(`MOURNERS SAVE 3 ${kept.length} dead to save, ${ifWon.length} if it were won; the line says ${says?.kind}, ${n} drink; won, ${control}`);
    expect(kept).toEqual(ascending(from.killed));
    expect(ifWon).toEqual(ascending([...from.killed, ...FIVE]));
    expect(ofFive(p.alive)).toEqual([1, 1, 1, 1, 1]);
    expect(says).toEqual({ kind: 'well', left: 5 });
    expect([n, p.player.maxHp(), p.save().wells]).toEqual([0, before[1], WON]);
    expect(control).toBe(1);
  }, T);

  it('4. won and not yet drunk, saved and loaded: the five are gone and nobody else is; he drinks: one heart more, full health; never again, also after another load', () => {
    const from = wonSave(true), waiting = goesOn({ ...from, battles: WON }).alive, p = atTheWell(from), [hp, max] = p.hp();
    expect(ofFive(waiting), 'before the win they stood').toEqual([1, 1, 1, 1, 1]);
    expect(ascending(p.alive), 'the five are gone, nobody else').toEqual(ascending(waiting.filter((id) => !FIVE.includes(id))));
    expect([p.says()?.kind, p.states()[2]]).toEqual(['wellOpen', [G, 'won', false]]);
    expect([hp, max], 'he comes in whole, with the hearts he had').toEqual([from.hearts! + 2, from.hearts! + 2]);
    expect(max + 1, 'there would be room for a second one').toBeLessThan(HEARTS_MAX);
    // (hurt, so that full health is something he is given)
    p.player.health.hp = 2;
    const first = p.drinks(), after = p.hp(), second = p.drinks(), kept = p.save();
    const q = atTheWell(kept), loaded = q.hp(), states = q.states(), third = q.drinks();
    // (the control: the same save with 7701 taken out of `wells`, and the well gives a heart)
    const c = atTheWell({ ...kept, wells: WON }), control = c.drinks();
    console.log(`MOURNERS SAVE 4 hearts 2 of ${max}, ${first} drink, ${after.join(' of ')}; at once again ${second}; loaded ${loaded.join(' of ')}, a third try ${third}, ${q.hp().join(' of ')}; the control ${control}, ${c.hp().join(' of ')}`);
    expect([first, after], 'he really drank, once').toEqual([1, [max + 1, max + 1]]);
    expect([second, p.hp()], 'at once again').toEqual([0, [max + 1, max + 1]]);
    expect([kept.battles, kept.wells, kept.hearts]).toEqual([[...WON, G], [...WON, G], from.hearts]);
    expect([loaded, states[2], ofFive(q.alive)], 'after the load').toEqual([[max + 1, max + 1], [G, 'won', true], [0, 0, 0, 0, 0]]);
    expect([third, q.says(), q.hp()], 'a third try').toEqual([0, null, [max + 1, max + 1]]);
    expect([control, c.hp()], 'the control').toEqual([1, [max + 1, max + 1]]);
  }, T);

  it(`5. with all his kills he has ${HEARTS_MAX} hearts already: the well fills them, adds none, and counts as drunk`, () => {
    const p = atTheWell(wonSave(false)), [, max] = p.hp();
    p.player.health.hp = 2;
    const n = p.drinks(), kept = p.save();
    console.log(`MOURNERS SAVE 5 hearts 2 of ${max}, ${n} drink, ${p.hp().join(' of ')}; wells ${kept.wells?.join(', ')}`);
    expect([max, n, p.hp(), kept.wells]).toEqual([HEARTS_MAX, 1, [HEARTS_MAX, HEARTS_MAX], [...WON, G]]);
  }, T);

  it('6. a save whose pose lies in the graveyard goes on at his shrine, on safe ground, with all that was his; and from each such place safe ground is within 3 m', () => {
    const M = MOURNERS, s0 = M.graves.stones[0];
    const places: [what: string, at: Vec3, good: boolean][] = [
      ['the way in', feet(105.5, 578), true], ['the clearing', feet(98, 565), true],
      ['the well', feet(...WELL), false], ['the tree', feet(M.tree.x, M.tree.z), false], ['a stone', feet(s0.x, s0.z), false],
    ];
    expect(inMourners(98, 565), 'in the clearing (the way in ends just outside its outline)').toBe(true);
    const from = saved(RONIN), below = feet(98, 565, -5);
    for (const [what, at] of [...places, ['under the ground', below] as const]) {
      const pose = { ...at, yaw: 0 }, { L, sim, s } = goesOn(saved(RONIN, { pose, shape: levelShape(BUILT) })), ph = sim.physics;
      // (as main.ts does: his point, and his pose only while it belongs to that point. The page itself only ever saves a pose at a resume point)
      const spawn = { pos: { ...L.spawns.player }, yaw: L.spawns.playerYaw }, last = resumeAt(L, s, routeFacts(L, ph)), pt = resumePoint(L, last, spawn);
      const kept = last === s.shrine ? resumePoseOf(s, L) : null, to = resolveResumePose(ph, pt, kept, spawn.pos, previousShrinePos(L, pt.shrineId));
      console.log(`MOURNERS SAVE 6 ${what}: resumes by '${to.source}' at (${to.pos.x.toFixed(1)}, ${to.pos.y.toFixed(1)}, ${to.pos.z.toFixed(1)})`);
      expect(kept, `${what}: the pose came through the save`).toEqual(pose);
      expect([last, to.source], what).toEqual([RONIN, 'point']);
      expect(validReturnPose(ph, to.pos), `${what}: he can stand there`).not.toBeNull();
      expect(Math.hypot(to.pos.x - pt.pos.x, to.pos.z - pt.pos.z), what).toBeLessThanOrEqual(3 + 1e-6);
      expect(to.pos.y, `${what}: not under the ground`).toBeGreaterThanOrEqual(land.height(to.pos.x, to.pos.z) - 0.01);
      expect({ ...s, pose: null, shape: undefined }, `${what}: all that was his`).toEqual({ ...from, edition: NEXT.edition });
    }
    const { physics: ph } = new Sim(structuredClone(BUILT));
    for (const [what, at, good] of places) {
      if (!good) expect(validReturnPose(ph, at), `${what}: nobody is put into it`).toBeNull();
      expect(searchReturnPose(ph, at), `${what}: safe ground near it`).not.toBeNull();
    }
  }, T);
});
