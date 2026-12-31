// A WRAITH FOR EACH OF WINTER'S TWO RONINS (the user, 31 Dec: "I also want two added to the winter garden fight one for each of the ronins after they fall"): on the finished level (seed 1), in the game's own wiring and order of a
// step (`main.ts`). As the first ronin falls, whichever, #3365 rises in the sand 3 s later; as the second falls, #3118 as before; winter isn't won while either stands; and after a death it begins anew.
import { beforeAll, describe, expect, it } from 'vitest';
import { BarredGates } from '../core/barredGates';
import { FIXED_DT, type EnemySpawn, type Level } from '../core/contract';
import { GateController } from '../core/gates';
import { emptyInput } from '../core/input';
import { Sim } from '../core/sim';
import type { BattleStep } from '../mechanics/enemies/battle';
import { prepareNav } from '../mechanics/enemies';
import type { Player } from '../mechanics/player';
import { deliverHit, makeHit } from '../mechanics/shared/damage';
import { buildJourney } from '../world/ascent/journey';
import { COURT_GATE } from '../world/journey/palace/courtKeepers';
import { GARDEN_GATE_HELD, GARDEN_GROUP as G, placeGardenGroups, seasonOfGroups } from '../world/journey/palace/gardenGroups';
import { GARDEN_PLAN as P, type P2 } from '../world/journey/palace/gardenPlan';
import { palaceLift } from '../world/journey/palace/graph';
import { WINTER_IDS as I, WINTER_TIDES } from '../world/journey/palace/winterWaves';
import { HeartBattles } from './battles';
import { createGardenGroupsBattle, KEEPER_HEAL_PIPS, prepareGardenGroupDoors, type GardenGroupsBattle } from './gardenGroups';
import { GARDEN_SEAL_XZ } from './gardenSeasonSave';
import { components } from './registry';

const T = { timeout: 600_000 }, FIRST = I.firstWraith, LAKE = I.wraith;

describe("winter's two wraiths", () => {
  let built: Level;
  beforeAll(() => { built = buildJourney(1); }, T.timeout);

  /** Winter, open, its scene skipped; he stands in the sand and nothing hurts him. `shared`: no wraith has places of its own. */
  function winter(shared = false) {
    const level: Level = { ...built, spawns: { ...built.spawns, enemies: structuredClone(built.spawns.enemies) } };
    placeGardenGroups(level);
    level.spawns.enemies = level.spawns.enemies.filter((e) => e.groupId === G);
    level.battles = level.battles!.filter((b) => b.groupId === G);
    level.barredGates = level.barredGates!.filter((b) => b.id === COURT_GATE.id);
    level.spawns.player = { x: GARDEN_SEAL_XZ.x, y: P.floor + palaceLift(level) + 0.05, z: GARDEN_SEAL_XZ.z };
    const setup = prepareGardenGroupDoors(level)!, sim = new Sim(level, { activation: true }), barred = new BarredGates(sim, { opened: [] }), came = new Map<number, number>(), spawned = new Map<number, EnemySpawn>();
    if (shared) (setup.stage.gravesOf as Map<number, unknown>).clear();
    const made: { garden: GardenGroupsBattle | null } = { garden: null };
    const spawn = (s: EnemySpawn[]): void => { for (const q of s) spawned.set(q.id, q); components.spawnSome(sim, level, s); };
    const onStep = (out: BattleStep, c: Parameters<GardenGroupsBattle['onStep']>[1]): void => {
      for (const a of out.arrivals ?? []) for (const id of a.ids) came.set(id, sim.time);
      made.garden?.onStep(out, c);
    };
    const battles = new HeartBattles(level, { battles: [], wells: [] }, { sim, spawn, onStep, onReset: (id) => made.garden?.onReset(id), onRewind: () => made.garden?.rewind() });
    const gates = new GateController(sim, { swing: true, extraSolids: () => [...barred.solids(), ...(made.garden?.solids() ?? Object.values(setup.doorSolids).flat())] });
    barred.composeWith(() => gates.refresh());
    const player = components.createPlayer(sim, level) as Player;
    components.spawnEnemies(sim, level);
    prepareNav(sim.physics);
    const garden = (made.garden = createGardenGroupsBattle({ sim, setup, battles, spawn, wonSeasons: 3 }));
    barred.restore();
    let fighting = false;
    const stand = { x: -40, y: level.spawns.player.y, z: 873 };
    const step = (skip = false): void => {
      const i = emptyInput(), p = player.pos;
      i.cameraPos = { x: p.x, y: p.y + 2.2, z: p.z - 4 };
      i.aimDir = { x: 0, y: 0, z: 1 };
      i.fovY = Math.PI / 3;
      i.aspect = 16 / 9;
      i.pressed.jump = i.down.jump = skip;
      if (garden.stepEntrance(i, FIXED_DT).still) return;
      player.health.invuln = 1;
      if (fighting) { Object.assign(player.pos, stand); Object.assign(player.vel, { x: 0, y: 0, z: 0 }); }
      const si = garden.entrance.filterInput(i);
      sim.step(si, FIXED_DT);
      battles.step(sim.context(si, FIXED_DT));
      gates.step();
      barred.step();
    };
    const man = (id: number) => sim.actors.find((a) => a.id === id && a.hp() > 0), run = (sec: number): void => { for (let n = 0; n < sec / FIXED_DT; n++) step(); };
    /** the season opens, and its scene is skipped */
    const open = (): void => {
      fighting = false;
      for (let n = 0; !garden.entrance.active && n < 20 / FIXED_DT; n++) step();
      garden.entrance.seen.add(garden.entrance.current!.id);
      for (let n = 0; garden.entrance.active && n < 20 / FIXED_DT; n++) step(n % 2 === 0);
      fighting = true;
      run(0.5);
    };
    /** one life of his after the other, as often as he can be hit; s of the fight as he is down */
    const fell = (id: number): number => {
      for (let n = 0; man(id) && n < 60 / FIXED_DT; n++) {
        const a = man(id)!;
        deliverHit(sim.context(emptyInput(), FIXED_DT), a, makeHit(player, a, { kind: 'fire', damage: 9999, knockback: 0 }));
        step();
      }
      expect(man(id), `${id} is down`).toBeUndefined();
      return sim.time;
    };
    return { level, sim, player, garden, battles, step, run, open, fell, man, came, spawned };
  }
  const flat = (at: readonly { x: number; z: number }[] | undefined): P2[] => (at ?? []).map((q) => [q.x, q.z] as const);

  it('is in winter’s data: the lake’s is the big one of the two, neither the halves nor the ghosts go by the first, and the gate waits for both', T, () => {
    const level: Level = { ...built, spawns: { ...built.spawns, enemies: structuredClone(built.spawns.enemies) } };
    placeGardenGroups(level);
    const battle = level.battles!.find((b) => b.groupId === G)!, act = battle.acts![3];
    expect(act.mains).toEqual([...I.blades, LAKE, FIRST]);
    expect(act.later!.filter((l) => l.ids.includes(FIRST))).toEqual([{ ids: [FIRST], after: 3, when: { kind: 'fallenCount', ids: [...I.blades], count: 1 } }]);
    expect(act.tides!.half!.allFallen).toEqual([...I.blades]);
    expect(act.swell!.of).toBe(LAKE);
    expect(battle.lanes!.far).toEqual(expect.arrayContaining([FIRST, LAKE]));
    expect(GARDEN_GATE_HELD).toEqual([I.blades[1], FIRST, LAKE]);
    expect([FIRST, LAKE].map(seasonOfGroups)).toEqual(['winter', 'winter']);
  });

  for (const [a, b, last] of [[I.blades[0], I.blades[1], FIRST], [I.blades[1], I.blades[0], LAKE]] as const) it(`${a} falls first, then ${b}: a wraith 3 s after each, and winter is won only with the last of them (${last})`, T, () => {
    const w = winter();
    w.open();
    const t1 = w.fell(a);
    w.run(8);
    expect(w.came.get(FIRST)! - t1, 's from the first fall').toBeCloseTo(3, 0);
    expect([FIRST, LAKE].map((id) => !!w.man(id))).toEqual([true, false]);
    const t2 = w.fell(b);
    w.run(8);
    expect(w.came.get(LAKE)! - t2, 's from the second fall').toBeCloseTo(3, 0);
    expect([FIRST, LAKE].map((id) => !!w.man(id))).toEqual([true, true]);
    w.fell(last === FIRST ? LAKE : FIRST);
    // (all six tides and the ghosts have to fall as well: whoever comes, falls, until nobody but him is left)
    let others = 0;
    for (let n = 0; n < 60 / FIXED_DT; n++) {
      w.step();
      if (n % 30) continue;
      others = 0;
      for (const q of [...w.sim.actors]) if (q.faction === 'enemy' && q.hp() > 0 && q.id !== last) {
        others++;
        deliverHit(w.sim.context(emptyInput(), FIXED_DT), q, makeHit(w.player, q, { kind: 'fire', damage: 9999, knockback: 0 }));
      }
    }
    const due = [...WINTER_TIDES.flatMap((q) => [...q.reds, q.fourth]), ...I.wisps].filter((id) => !w.came.has(id));
    expect([due, others], 'everybody has come, and nobody else is left').toEqual([[], 0]);
    expect([!!w.man(last), w.garden.wonSeasons], 'one wraith stands, and winter is not won').toEqual([true, 3]);
    w.fell(last);
    w.run(2);
    expect(w.garden.wonSeasons).toBe(4);
  });

  it('hearts for a ronin’s fall and none for a wraith’s, in whichever order they go: two gifts a winter', T, () => {
    const gifts = (order: readonly number[]): number[] => {
      const w = winter(), got: number[] = [];
      let sum = 0;
      w.sim.events.on('heal', (e) => { if (e.source === 'boss') sum += e.amount; });
      w.open();
      for (const id of order) {
        w.run(5); // (a wraith needs 3 s to come)
        w.player.health.hp = 1;
        sum = 0;
        w.fell(id);
        w.run(0.5);
        got.push(sum);
      }
      return got;
    };
    const [a, b] = I.blades;
    expect(gifts([a, FIRST, b, LAKE])).toEqual([KEEPER_HEAL_PIPS, 0, KEEPER_HEAL_PIPS, 0]);
    expect(gifts([b, a, LAKE, FIRST])).toEqual([KEEPER_HEAL_PIPS, KEEPER_HEAL_PIPS, 0, 0]);
  });

  it('each rises out of places of its own; whoever has none, the lake’s ghosts too, out of the ones that all share', T, () => {
    const places = (shared: boolean): Record<number, [P2, P2[]]> => {
      const w = winter(shared);
      w.open();
      w.fell(I.blades[0]);
      w.run(4);
      w.fell(I.blades[1]);
      w.run(8);
      return Object.fromEntries([FIRST, LAKE, I.wisps[0]].map((id) => [id, [flat([w.spawned.get(id)!.pos])[0], flat(w.spawned.get(id)!.patrol)]]));
    };
    const all = (at: readonly P2[]): [P2, P2[]] => [at[0], [...at]];
    expect(places(false)).toEqual({ [FIRST]: all(P.wraithGraves.sand), [LAKE]: all(P.wraithGraves.lake), [I.wisps[0]]: all(P.graves) });
    expect(places(true)).toEqual({ [FIRST]: all(P.graves), [LAKE]: all(P.graves), [I.wisps[0]]: all(P.graves) });
  });

  it('the lake’s three ghosts rise one after the other, never two in the same second and none within 3 m of another that is up', T, () => {
    const w = winter(), rises: { id: number; at: number; near: number }[] = [], was = new Map<number, string>();
    const seqOf = (a: unknown): string => (a as { seq: string }).seq, ALL = [FIRST, LAKE, ...I.wisps];
    w.open();
    w.fell(I.blades[0]);
    w.fell(I.blades[1]);
    for (let n = 0; n < 20 / FIXED_DT; n++) {
      w.step();
      for (const id of ALL) {
        const a = w.man(id);
        if (!a) continue;
        if (seqOf(a) === 'rise' && was.get(id) !== 'rise') {
          const up = ALL.map((q) => w.man(q)).filter((q) => !!q && q !== a && seqOf(q) !== 'buried');
          rises.push({ id, at: w.sim.time, near: Math.min(99, ...up.map((q) => Math.hypot(q!.pos.x - a.pos.x, q!.pos.z - a.pos.z))) });
        }
        was.set(id, seqOf(a));
      }
    }
    expect(rises.map((r) => r.id).sort(), 'all of them rise, once each').toEqual([...ALL].sort());
    expect(rises.filter((r) => r.near < 3), 'on top of another').toEqual([]);
    const ghosts = rises.filter((r) => r.id !== FIRST && r.id !== LAKE);
    expect(ghosts.slice(1).filter((r, i) => r.at - ghosts[i].at < 1 - 2 * FIXED_DT), 'two in the same second').toEqual([]);
  });

  it('a death in the middle of it: winter begins anew, both ronins up and both wraiths buried, and the first comes again', T, () => {
    const w = winter();
    w.open();
    w.fell(I.blades[0]);
    w.run(8);
    w.fell(I.blades[1]);
    w.run(8);
    expect([FIRST, LAKE].map((id) => !!w.man(id))).toEqual([true, true]);
    w.battles.rewind();
    w.player.teleport({ ...w.level.spawns.player }, w.sim.context(emptyInput(), FIXED_DT), 0);
    components.spawnSome(w.sim, w.level, w.level.spawns.enemies.filter((e) => !w.sim.actors.some((a) => a.id === e.id)));
    w.garden.settle();
    w.came.clear();
    w.open();
    w.run(5);
    expect([...I.blades, FIRST, LAKE].map((id) => !!w.man(id))).toEqual([true, true, false, false]);
    const t = w.fell(I.blades[1]);
    w.run(5);
    expect(w.came.get(FIRST)! - t).toBeCloseTo(3, 0);
    expect([FIRST, LAKE].map((id) => !!w.man(id))).toEqual([true, false]);
  });
});
