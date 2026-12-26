// EDITION 2, THE PALACE, for a run saved on edition 1 (the captain's row for #508): whichever of the old map's shrines he had last reached,
// "Continue" puts him at a shrine he can stand at, with every gate of the palace shut, its whole garrison alive, and the dead of the
// unchanged parts still dead. What has changed for him is what ALL the editions he has not seen name, so later ones may change other parts.
// (That each edition names every group that came or went with it: mapRoster.test.ts.)
import { describe, expect, it } from 'vitest';
import type { Level } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { BarredGates } from '../core/barredGates';
import { emptyInput } from '../core/input';
import { Sim } from '../core/sim';
import { buildJourney } from '../world';
import { components } from './registry';
import { HeartBattles } from './battles';
import { HeartTracker, enterWithHearts } from './hearts';
import { PLAYER } from '../mechanics/shared/tuning';
import { MAP_EDITIONS, carryOver, unseenEditions } from './mapEdition';
import old from './mapRosters/edition1.json';
import second from './mapRosters/edition2.json';
import third from './mapRosters/edition3.json';
import fourth from './mapRosters/edition4.json';
import fifth from './mapRosters/edition5.json';
import sixth from './mapRosters/edition6.json';
import seventh from './mapRosters/edition7.json';
import { names, type Row } from './mapRosters.testkit';
import { pastUnbeatenBoss, previousShrinePos, resolveResumePose, resumePoint, searchReturnPose, shrinesOf } from './resume';
import { applySaveToLevel, fortGroups, type RunSave } from './runSave';

const T = { timeout: 600_000 };
const BUILT: Level = buildJourney(1);
/** the shrines edition 1 had, in the order he reached them */
const OLD_SHRINES = [1, 3, 8, 10, 13, 15, 18, 21];
const was = old as unknown as Row[];
const inGarrison = (group: number): boolean => group >= 500 && group <= 522;
/** the gates its courts hold (a later edition's gates elsewhere are not this file's business) */
const PALACE_GATES = (BUILT.barredGates ?? []).filter((g) => g.groups.some(inGarrison)).map((g) => g.id);
const bosses = [{ fortId: 1, boss: 'banditKing' }, { fortId: 2, boss: 'dragonEmpress' }, { fortId: 3, boss: 'hollowRonin' }] as RunSave['beaten'];
/** a run of edition 1 past the Hollow Ronin, everybody on the way killed */
const save = (shrine: number): RunSave =>
  ({ v: 1, level: 'journey', seed: 1, shrine, shrines: OLD_SHRINES.slice(0, OLD_SHRINES.indexOf(shrine) + 1), pose: null, time: 900, kills: 40, deaths: 3, bosses: 3, beaten: bosses, rung: [], abilities: ['berserk', 'fire', 'phase'], killed: was.map((r) => r[0]).filter((id) => id !== 903), counted: [], spent: [], savedAt: 0 }) as RunSave;

describe('a run of edition 1 continues in the palace', () => {
  it.each([18, 21])('last shrine %i: he stands at it, no gate is open, the garrison lives', T, (id) => {
    const L = structuredClone(BUILT), sim = new Sim(L, { activation: true }), s0 = save(id);
    const barred = new BarredGates(sim, { opened: s0.opened ?? [], warn: () => {}, error: () => {} }); // (as the page: the bars are solid before he is placed)
    const start = { pos: { ...L.spawns.player }, yaw: 0 };
    const unseen = unseenEditions(s0, MAP_EDITIONS);
    const s = carryOver(s0, unseen, L, {
      standable: (q) => searchReturnPose(sim.physics, resumePoint(L, q, start).pos) !== null,
      pastBoss: (q, b) => pastUnbeatenBoss(L, resumePoint(L, q, start).pos, b),
    });
    const expectShrine = id === 21 ? 25 : id;
    expect(s.shrine, 'his shrine').toBe(expectShrine);
    applySaveToLevel(L, s);
    const pt = resumePoint(L, s.shrine, start), pose = resolveResumePose(sim.physics, pt, null, start.pos, previousShrinePos(L, pt.shrineId));
    const at = shrinesOf(L).find((c) => c.id === expectShrine)!.pos;
    expect(Math.hypot(pose.pos.x - at.x, pose.pos.z - at.z), 'beside his shrine').toBeLessThan(4);
    expect(sim.physics.isFree({ min: { x: pose.pos.x - 0.35, y: pose.pos.y + 0.1, z: pose.pos.z - 0.35 }, max: { x: pose.pos.x + 0.35, y: pose.pos.y + 1.7, z: pose.pos.z + 0.35 } }), 'room to stand').toBe(true);
    L.spawns.player = { ...pose.pos };
    const player = components.createPlayer(sim, L);
    components.spawnEnemies(sim, L);
    barred.restore();
    const open = () => barred.openedIds().filter((g) => PALACE_GATES.includes(g));
    expect(PALACE_GATES.length).toBeGreaterThan(0);
    expect(open(), 'gates open at load').toEqual([]);
    for (let k = 0; k < 5 / FIXED_DT; k++) {
      player.restore?.(sim.step(emptyInput(), FIXED_DT));
      barred.step();
    }
    expect(open(), 'gates open after 5 s').toEqual([]);
    const alive = new Set(sim.actors.filter((a) => a.hp() > 0).map((a) => a.id));
    const garrison = BUILT.spawns.enemies.filter((e) => inGarrison(e.groupId));
    expect(garrison.length).toBe(25);
    expect(garrison.filter((e) => !alive.has(e.id)).map((e) => e.id), 'dead who should be alive').toEqual([]);
    // (of those he killed, whoever an unseen edition names stands again, but for a beaten boss's people; nobody else does)
    const killed = BUILT.spawns.enemies.filter((e) => s0.killed.includes(e.id));
    const again = (e: (typeof killed)[number]) => unseen.some(({ changed }) => names(changed, e.id, e.groupId));
    const beaten = new Set(fortGroups(BUILT).filter((f) => bosses.some((b) => b.fortId === f.fortId)).flatMap((f) => [...f.ids]));
    expect(killed.filter((e) => again(e) && !beaten.has(e.id) && !alive.has(e.id)).map((e) => e.id), 'dead who should stand again').toEqual([]);
    expect(killed.filter((e) => !again(e) && alive.has(e.id)).map((e) => e.id), 'alive who should be dead').toEqual([]);
  });
});

// (Sol on #513: with two editions checked together, a group named by the wrong one went unseen)
describe('a run of edition 2, some of the palace behind it, continues with the autumn woods', () => {
  type Rows = [number, string, number, number, number, number][];
  const rosters = [old, second, third, fourth, fifth, sixth, seventh] as unknown as Rows[];
  const named = (edition: number) => MAP_EDITIONS.find((e) => e.edition === edition)!.changed.groups!;

  it.each([2, 3, 4, 5])('edition %i names exactly the groups that came or went with it', (edition) => {
    const [before, now] = [rosters[edition - 2], rosters[edition - 1]].map((r) => new Set(r.map((q) => q[2])));
    const moved = [...now].filter((g) => !before.has(g)).concat([...before].filter((g) => !now.has(g)));
    expect(moved.sort((a, b) => a - b)).toEqual([...named(edition)].sort((a, b) => a - b));
  });

  it('a dead palace guard stays dead, an open gate stays open; every ninja of the autumn woods stands', T, () => {
    const L = structuredClone(BUILT);
    const guard = BUILT.spawns.enemies.find((e) => e.groupId === 500)!;
    const gate = PALACE_GATES[0]; // (the palace's: another edition's gate may come first in the level)
    const woods = BUILT.spawns.enemies.filter((e) => named(3).includes(e.groupId)).map((e) => e.id);
    expect(woods.length).toBe(7);
    // (an id of the woods among his dead: not possible on edition 2, and forgotten all the same)
    const s0: RunSave = { ...save(21), edition: 2, killed: [...save(21).killed.filter((id) => !woods.includes(id)), guard.id, woods[0]], opened: [gate] };
    // (as on the page of edition 3: a later one names its own people)
    const s = carryOver(s0, unseenEditions(s0, MAP_EDITIONS.filter((e) => e.edition <= 3)), L, { standable: () => true, pastBoss: () => false });
    expect(s.edition).toBe(3);
    expect(s.killed, 'the dead guard').toContain(guard.id);
    expect(s.killed.filter((id) => woods.includes(id)), 'dead of the autumn woods').toEqual([]);
    expect(s.opened, 'the open gate').toEqual([gate]);
    applySaveToLevel(L, s);
    const sim = new Sim(L, { activation: true });
    const barred = new BarredGates(sim, { opened: s.opened ?? [], warn: () => {}, error: () => {} });
    components.createPlayer(sim, L);
    components.spawnEnemies(sim, L);
    barred.restore();
    const alive = new Set(sim.actors.filter((a) => a.hp() > 0).map((a) => a.id));
    expect(alive.has(guard.id), 'the guard stands again').toBe(false);
    expect(woods.filter((id) => !alive.has(id)), 'missing in the autumn woods').toEqual([]);
    expect(barred.openedIds()).toContain(gate);
  });

  it('edition 6 -> 7 (audience hall): named shrines 18 (before palace) and 21 (inside palace) stay his resume point outside walls, well hearts load into maxHp/hp, and moved gate 5 stays open', T, () => {
    expect(PALACE_GATES, 'moved gate 5 is a palace gate').toContain(5);
    const gate = 5;
    for (const atShrine of [18, 21] as const) {
      const L = structuredClone(BUILT);
      const s0: RunSave = {
        ...save(21), edition: 6, shrine: atShrine, shrines: [18, 21],
        abilities: ['berserk', 'fire', 'phase'], opened: [gate], battles: [271], wells: [271],
        killed: [3020],
      };
      const start = { pos: { ...L.spawns.player }, yaw: 0 };
      const sim = new Sim(L, { activation: true });
      const barred = new BarredGates(sim, { opened: s0.opened ?? [], warn: () => {}, error: () => {} });
      const s = carryOver(s0, unseenEditions(s0, MAP_EDITIONS.filter((e) => e.edition <= 7)), L, {
        standable: (q) => searchReturnPose(sim.physics, resumePoint(L, q, start).pos) !== null,
        pastBoss: (q, b) => pastUnbeatenBoss(L, resumePoint(L, q, start).pos, b),
      });
      const expectShrine = atShrine === 21 ? 25 : atShrine;
      expect(s.edition, "on edition 7's map").toBe(7);
      expect(s.shrine, `named shrine ${atShrine} stays his resume point (21 retired to 25)`).toBe(expectShrine);
      expect(s.abilities).toEqual(['berserk', 'fire', 'phase']);
      expect(s.opened).toEqual([gate]);
      expect(s.wells).toEqual([271]);
      expect(s.battles).toEqual([271]);
      expect(s.killed, 'moved heavy 3020 stands again').toEqual([]);
      const battles = new HeartBattles(L, s, { sim, spawn: (q) => components.spawnSome(sim, L, q) });
      expect(battles.hearts, 'drunk well gives +1 heart').toBe(1);
      applySaveToLevel(L, s);
      const pt = resumePoint(L, s.shrine, start);
      const pose = resolveResumePose(sim.physics, pt, null, start.pos, previousShrinePos(L, pt.shrineId));
      const shrinePos = shrinesOf(L).find((c) => c.id === expectShrine)!.pos;
      expect(Math.hypot(pose.pos.x - shrinePos.x, pose.pos.z - shrinePos.z), `beside shrine ${atShrine}`).toBeLessThan(4);
      expect(sim.physics.isFree({ min: { x: pose.pos.x - 0.35, y: pose.pos.y + 0.1, z: pose.pos.z - 0.35 }, max: { x: pose.pos.x + 0.35, y: pose.pos.y + 1.7, z: pose.pos.z + 0.35 } }), `shrine ${atShrine}: nobody inside a wall`).toBe(true);
      L.spawns.player = { ...pose.pos };
      const player = components.createPlayer(sim, L);
      const baseHearts = HeartTracker.of(PLAYER.hearts, s, () => s.abilities.length, { wells: () => 0 }).maxHp;
      const hearts = HeartTracker.of(PLAYER.hearts, s, () => s.abilities.length, { wells: () => battles.hearts });
      expect(hearts.maxHp, 'well increases maxHp by 1').toBe(baseHearts + 1);
      enterWithHearts(hearts, s.counted.length, 'start', player, sim.events);
      expect(player.maxHp(), `shrine ${atShrine}: loaded maxHp includes well heart`).toBe(baseHearts + 1);
      expect(player.hp(), `shrine ${atShrine}: loaded current hp includes well heart`).toBe(baseHearts + 1);
      barred.restore();
      expect(barred.openedIds(), 'moved gate 5 stays open').toContain(gate);
    }
  });
});
