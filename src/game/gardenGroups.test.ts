// The garden's battle in four seasons in the game's own hands (gardenGroups.ts), on the finished level (seed 1): the real level, player, enemies, runner and gates, wired and stepped in main.ts's
// order. Spring from its door to the save, with its crowd's one return; a load after it, at the seal before summer; a death in summer, which leaves spring won.
import { beforeAll, describe, expect, it } from 'vitest';
import { BarredGates } from '../core/barredGates';
import type { Actor, EnemySpawn, InputState, Level, SimContext } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { GateController } from '../core/gates';
import { emptyInput } from '../core/input';
import { boxCenter, forwardFromYaw, yawOf, type Vec3 } from '../core/math';
import { Sim } from '../core/sim';
import { forgetSquads, prepareNav } from '../mechanics/enemies';
import { GARDEN } from '../mechanics/enemies/battle';
import { forgetWhites } from '../mechanics/phantom';
import type { Player } from '../mechanics/player';
import { deliverHit, makeHit } from '../mechanics/shared/damage';
import { buildJourney } from '../world/ascent/journey';
import { COURT_GATE } from '../world/journey/palace/courtKeepers';
import { doorPlaces } from '../world/journey/palace/gardenDoors';
import { GARDEN_COMPANY as C, GARDEN_GROUP as G, GARDEN_GROUPS_ON, placeGardenGroups } from '../world/journey/palace/gardenGroups';
import { GARDEN_PLAN as P } from '../world/journey/palace/gardenPlan';
import { palaceLift } from '../world/journey/palace/graph';
import { HALL_FIRST_ON } from '../world/journey/palace/hallIsFirst';
import { TEMPLE_COURT_ON } from '../world/journey/palace/templeCourt';
import { TEMPLE_COURT_GROUND_ON } from '../world/palaceGround';
import { HeartBattles } from './battles';
import { KEEPER_HEAL_PIPS } from './gardenBattle';
import { createGardenGroupsBattle, prepareGardenGroupDoors, type DoorState, type GardenGroupsBattle, type Season } from './gardenGroups';
import { openingFromPlan } from './gardenOpening';
import { GARDEN_SEAL_XZ, gardenResumePose, type GardenSeason } from './gardenSeasonSave';
import mainText from './main.ts?raw';
import { components } from './registry';
import { dropInFlightProjectiles, resolveResumePose, resumePlayer } from './resume';
import { SAVE_VERSION, applySaveToLevel, fortGroups, parseSave, serializeSave, type RunSave } from './runSave';
import { pointOf, resetWorld } from './worldReset';

const T = 600_000;
const KEY = { level: 'journey', seed: 1 };
const BERSERKER = C[1].keepers[0], LIEUTENANT = 3098, SAMURAI = C[2].keepers[0];
const SPRING: readonly number[] = [...C[1].keepers, ...C[1].door, ...C[1].posted];
const ARMS: readonly number[] = [3120, 3121];
const off = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const emptySave = (more: Partial<RunSave> = {}): RunSave => ({
  v: SAVE_VERSION, ...KEY, shrine: 23, shrines: [23], pose: null, time: 900, kills: 30, deaths: 0, bosses: 0, beaten: [], rung: [], abilities: [], killed: [], counted: [], spent: [], savedAt: 0, ...more,
});

it('ships switched off', () => {
  expect(GARDEN_GROUPS_ON.on).toBe(false);
});
it('main.ts: the battle is placed and its doors are out before the Sim takes the solids in, and the battle itself is made after the save', () => {
  const at = (what: string): number => { expect(mainText.split(what).length, what).toBe(2); return mainText.indexOf(what); };
  const order = [at('placeGardenGroups(level)'), at('prepareGardenGroupDoors(level)'), at('new Sim(level'), at('new HeartBattles('), at('applySaveToLevel(level, saved)'), at('createGardenGroupsBattle({')];
  expect([...order].sort((a, b) => a - b)).toEqual(order);
});

describe("the garden's four seasons in the game (seed 1)", () => {
  let built: Level;
  beforeAll(() => {
    const shipped = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on];
    TEMPLE_COURT_ON.on = TEMPLE_COURT_GROUND_ON.on = HALL_FIRST_ON.on = true;
    try { built = buildJourney(1); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = shipped; }
  }, T);

  /** One page of the game, from `save` or fresh. (The registry has one combat kit: use a page only until the next is made.) */
  function page(save: RunSave | null = null) {
    const level: Level = { ...built, spawns: { ...built.spawns, enemies: structuredClone(built.spawns.enemies) } };
    placeGardenGroups(level);
    // (the garden alone: its people, its battle, its gate)
    level.spawns.enemies = level.spawns.enemies.filter((e) => e.groupId === G);
    level.battles = level.battles!.filter((b) => b.groupId === G);
    level.barredGates = level.barredGates!.filter((g) => g.id === COURT_GATE.id);
    const foot = boxCenter(openingFromPlan(level).trigger);
    /** on the way in, over the steps: outside the battle */
    const outside: Vec3 = { x: P.terrace.view[0], y: P.terrace.top + palaceLift(level), z: P.terrace.view[1] };
    level.spawns.player = outside;
    const setup = prepareGardenGroupDoors(level)!, { stage } = setup;
    const sim = new Sim(level, { activation: true });
    const barred = new BarredGates(sim, save ? { opened: save.opened ?? [] } : {});
    const made: { garden: GardenGroupsBattle | null } = { garden: null };
    const came: EnemySpawn[] = [];
    const spawn = (s: EnemySpawn[]): void => { came.push(...s); components.spawnSome(sim, level, s); };
    const battles = new HeartBattles(level, save, {
      sim, spawn,
      onStep: (out, c) => made.garden?.onStep(out, c),
      onReset: (id) => made.garden?.onReset(id),
      onRewind: () => made.garden?.rewind(),
    });
    if (save) applySaveToLevel(level, save);
    const gates = new GateController(sim, { swing: true, extraSolids: () => [...barred.solids(), ...(made.garden?.solids() ?? Object.values(setup.doorSolids).flat())] });
    barred.composeWith(() => gates.refresh());
    const player = components.createPlayer(sim, level) as Player;
    components.spawnEnemies(sim, level);
    const spawns = level.spawns.enemies.map((e) => ({ ...e, pos: { ...e.pos } }));
    prepareNav(sim.physics);
    /** what the renderer is told of the doors, and the save of the seasons */
    const told: [Season, DoorState][] = [], seasons: number[] = [];
    /** his health in the moment the save is told */
    const hpAtSave: number[] = [];
    const garden = (made.garden = createGardenGroupsBattle({
      sim, setup, battles, spawn, wonSeasons: save?.gardenSeasons ?? 0,
      onDoorChange: (g, state) => void told.push([g, state]),
      onSeasonWon: (n) => { seasons.push(n); hpAtSave.push(player.hp()); },
    }));
    if (save) barred.restore();
    const heals: number[] = [], warned: number[] = [];
    sim.events.on('heal', ({ amount, source }) => void (source === 'boss' && heals.push(amount)));
    sim.events.on('enemyTelegraph', ({ enemyId }) => void warned.push(enemyId));

    const ctx = (): SimContext => sim.context(emptyInput(), FIXED_DT);
    let yaw = 0;
    const looking = (): InputState => {
      const i = emptyInput(), p = player.pos, pitch = 0.1, f = forwardFromYaw(yaw);
      i.cameraYaw = yaw;
      i.cameraPitch = pitch;
      i.cameraPos = { x: p.x - f.x * 4, y: p.y + 2.2, z: p.z - f.z * 4 };
      i.aimDir = { x: f.x * Math.cos(pitch), y: Math.sin(pitch), z: f.z * Math.cos(pitch) };
      i.fovY = Math.PI / 3;
      i.aspect = 16 / 9;
      return i;
    };
    /** looked at after every step, also while an entrance plays */
    const watch: (() => void)[] = [];
    /** One fixed step, as main.ts has it. While he lives nothing hurts him: his own skill is not the matter here. */
    const step = (): void => {
      oneStep();
      for (const look of watch) look();
    };
    const oneStep = (): void => {
      const raw = looking();
      if (garden.stepEntrance(raw, FIXED_DT).still) return;
      if (player.alive()) player.health.invuln = 1;
      const si = garden.entrance.filterInput(raw);
      sim.step(si, FIXED_DT);
      battles.step(sim.context(si, FIXED_DT));
      gates.step();
      barred.step();
    };
    const until = (ok: () => boolean, secs: number, why: string): void => {
      for (let n = 0; !ok() && n < secs / FIXED_DT; n++) step();
      expect(ok(), why).toBe(true);
    };
    const enemy = (id: number): Actor | undefined => sim.actors.find((a) => a.id === id && a.faction === 'enemy');
    const living = (ids: readonly number[]): number[] => ids.filter((id) => (enemy(id)?.hp() ?? 0) > 0);
    const strike = (id: number, damage = 9999): void => void deliverHit(ctx(), enemy(id)!, makeHit(player, enemy(id)!, { kind: 'swipe', damage, knockback: 0, heavy: true }));
    /** All of these fall, by his blade; not a step more. */
    const fell = (ids: readonly number[]): void => until(() => {
      for (const id of living(ids)) strike(id);
      return !living(ids).length;
    }, 15, `${ids.join(', ')} fall`);
    const go = (p: Vec3, to = 0): void => { yaw = to; player.teleport(p, ctx(), to); };
    /** the leaves of this door that stand in the world */
    const leaves = (g: Season): number => sim.physics.dynamicSolids().filter((s) => s.tag === stage.doors[g].tag).length;
    /** Is this body in door `g`, or in the room behind it? (`m`: m round them) */
    const inDoor = (g: Season, a: Actor, m: number): boolean => {
      const { leaves: L } = stage.doors[g], R = doorPlaces().find((d) => d.group === g)!.inside, { x, y, z } = a.pos;
      return y < Math.max(...L.map((b) => b.max.y)) && x > Math.min(R.x0, ...L.map((b) => b.min.x)) - m && x < Math.max(R.x1, ...L.map((b) => b.max.x)) + m && z > Math.min(R.z0, ...L.map((b) => b.min.z)) - m && z < Math.max(R.z1, ...L.map((b) => b.max.z)) + m;
    };
    const enemyInDoor = (g: Season): boolean => sim.actors.some((a) => a.faction === 'enemy' && a.hp() > 0 && inDoor(g, a, 0.6));
    /** WHAT STOPS HIM HE SEES: all of its leaves stand in the world while it is drawn shut, and none while it is open or still closing. */
    const leavesAsSeen = (g: Season): void => {
      const seen = garden.doorState(g), want = seen === true || seen === 'closing' ? 0 : setup.doorSolids[g].length;
      if (leaves(g) !== want) expect(leaves(g), `door ${g} is drawn '${seen}'`).toBe(want);
    };
    const state = () => battles.list().find((b) => b.groupId === G)!.state;
    /** He dies, and the world goes back as worldReset.ts and main.ts take it. */
    const die = (at: Vec3): void => {
      player.health.invuln = 0;
      player.receiveHit({ attackerId: 0, kind: 'hazard', damage: 999, knockback: { x: 0, y: 0, z: 0 }, pos: { ...player.pos }, heavy: false }, ctx());
      expect(player.alive()).toBe(false);
      for (let n = 0; n < 2.2 / FIXED_DT; n++) step();
      resetWorld<SimContext, Actor>(sim, pointOf(save, battles.held), spawns, fortGroups(level), new Set(), [], ctx(), {
        forget: () => { forgetSquads(sim.physics); forgetWhites(sim.physics); dropInFlightProjectiles(sim); battles.rewind(); },
        shut: (opened) => barred.reset(opened), refill: () => [], spawn,
        settle: () => { garden.settle(); barred.restore(); },
      }, battles.held);
      resumePlayer(player, at, ctx());
      expect(player.alive()).toBe(true);
    };
    return { level, sim, stage, setup, barred, battles, garden, player, came, told, seasons, hpAtSave, heals, warned, foot, watch, step, until, enemy, living, strike, fell, go, leaves, inDoor, enemyInDoor, leavesAsSeen, state, die };
  }

  it('spring: its door, the entrance, the crowd that comes back once, the hearts, and the save between two seasons', () => {
    const p = page(), { sim, garden, player, stage } = p;
    // ON EVERY STEP: its leaves are solid exactly while they are drawn shut, and it never stands open for more than 3 s with nobody in it and nobody on the way through
    const drawn = new Set<DoorState>();
    let empty = 0, longest = 0;
    p.watch.push(() => {
      p.leavesAsSeen(1);
      drawn.add(garden.doorState(1));
      const homeward = garden.wonSeasons >= 1 && p.living([...SPRING, ...stage.returns[1]!.map((c) => c.id)]).length > 0;
      empty = garden.doorState(1) === true && !p.enemyInDoor(1) && !p.inDoor(1, player, 1.5) && !homeward ? empty + FIXED_DT : 0;
      longest = Math.max(longest, empty);
    });
    expect(p.level.solids.some((s) => Object.values(stage.doors).some((d) => d.tag === s.tag)), 'no leaf is static ground').toBe(false);
    for (let n = 0; n < 30; n++) p.step();
    expect([p.state(), p.told, garden.wonSeasons], 'outside nothing begins').toEqual(['waiting', [], 0]);
    for (const g of [1, 2, 3, 4] as const) expect(p.leaves(g), `door ${g} is shut`).toBe(p.setup.doorSolids[g].length);

    // THE FOOT OF THE STEPS: spring opens at once
    p.go(p.foot);
    p.until(() => garden.entrance.active, 0.5, 'the entrance begins');
    expect([p.told, p.leaves(1), garden.gateOpen]).toEqual([[[1, true]], 0, true]);
    for (const g of [2, 3, 4] as const) expect(p.leaves(g), `door ${g} stays shut`).toBe(p.setup.doorSolids[g].length);
    expect(garden.entrance.current).toMatchObject({ id: 'garden-berserker', keeperId: BERSERKER });
    expect(p.living(C[1].posted), 'nine archers').toEqual([...C[1].posted]);
    expect(p.living(ARMS), 'the two bandits on the arms').toEqual([...ARMS]);
    for (const c of stage.arrivals[1].filter((a) => C[1].posted.some((id) => id === a.id) || ARMS.includes(a.id))) expect(off(p.enemy(c.id)!.pos, c.to), `${c.id} at the post`).toBeLessThan(0.05);
    expect(p.living([LIEUTENANT]), 'the lieutenant comes later').toEqual([]);
    const crowd = p.came.filter((s) => SPRING.includes(s.id));
    expect(crowd.length).toBeGreaterThanOrEqual(11);
    expect(crowd.every((s) => s.fodder === true), 'the crowd is fodder').toBe(true);

    // TIME STANDS STILL while he comes in
    const time = sim.time, hp = player.hp();
    p.warned.length = 0;
    p.until(() => !garden.entrance.active, 8, 'the entrance ends');
    expect([sim.time, player.hp(), p.warned]).toEqual([time, hp, []]);
    expect(off(p.enemy(BERSERKER)!.pos, stage.entrances[1][0].to), 'he has landed before his door').toBeLessThan(0.6);
    for (const c of stage.arrivals[1].filter((a) => [3094, 3095].includes(a.id))) expect(off(p.enemy(c.id)!.pos, c.from), `${c.id} runs out`).toBeGreaterThan(0.5);
    while (sim.time < time + GARDEN.graceSec - 2 * FIXED_DT) p.step();
    expect(p.warned, 'nobody warns in the grace').toEqual([]);

    // THE FIRST MAIN FALLS while the second lives: two hearts, and the crowd's fallen come back once
    p.until(() => {
      const him = p.enemy(BERSERKER)!;
      if (him.hp() > him.maxHp() * 0.6) p.strike(BERSERKER, him.maxHp() * 0.1);
      return p.living([LIEUTENANT]).length === 1;
    }, 20, 'the lieutenant comes with the second step');
    p.fell([3088, ...ARMS]);
    p.step();
    expect(p.living([LIEUTENANT, BERSERKER]), 'both mains stand').toEqual([LIEUTENANT, BERSERKER]);
    player.health.hp = 1;
    p.heals.length = 0;
    p.fell([BERSERKER]);
    p.step();
    expect([p.heals, player.hp()]).toEqual([[KEEPER_HEAL_PIPS], 1 + KEEPER_HEAL_PIPS]);
    const RETURNS = [3132, 3141, 3142];
    // (never more than 16 up, and nine of the swell, the lieutenant and whoever of the first crowd had not come yet among them: they fill the floor first. Who comes back waits behind the door until there is room for him)
    const BANDITS = [3094, 3095, 3096, 3097, 3122, 3123, 3124], BOWS = [3089, 3125, 3126, 3127, 3128, 3129, 3130, 3131], EVERY = [LIEUTENANT, ...BANDITS, ...BOWS, 3088, ...ARMS, ...stage.returns[1]!.map((c) => c.id)];
    let most = 0, swell = 0;
    const count = () => { most = Math.max(most, p.living(EVERY).length); swell = Math.max(swell, p.living([LIEUTENANT, ...BANDITS, ...ARMS, 3141, 3142]).length); };
    p.until(() => { count(); return p.living(BANDITS).length === BANDITS.length; }, 30, 'the first crowd is out');
    console.log(`REFILL first out: ${p.living(EVERY).length} up, back so far ${p.came.filter((s) => s.id >= 3132 && s.id <= 3149).map((s) => s.id)}`);
    p.until(() => { count(); return garden.doorState(1) === false; }, 10, 'the door shuts behind them');
    p.fell([3094, 3095, 3096, 3125, 3126]);
    p.until(() => { count(); return RETURNS.every((id) => p.came.some((s) => s.id === id)); }, 20, 'whoever fell comes back once there is room');
    console.log(`REFILL most up ${most}, of the swell ${swell}; back ${p.came.filter((s) => s.id >= 3132 && s.id <= 3149).map((s) => s.id)}`);
    expect([most <= 16, swell <= 9]).toEqual([true, true]);
    expect(p.came.filter((s) => s.id >= 3132 && s.id <= 3149).every((s) => s.fodder === true)).toBe(true);
    for (const id of RETURNS) expect(p.came.filter((s) => s.id === id).length, `${id} once`).toBe(1);
    expect(p.told, 'the door gives its sign').toContainEqual([1, 'waiting']);
    expect(garden.doorState(1), 'and is open for them').toBe(true);
    expect([p.seasons, p.state()], 'not won yet').toEqual([[], 'fighting']);

    // THE SECOND: the season is won, he is whole, and only then it is saved
    p.fell([LIEUTENANT]);
    p.step();
    expect([p.seasons, garden.wonSeasons]).toEqual([[1], 1]);
    expect([player.hp(), p.hpAtSave]).toEqual([player.maxHp(), [player.maxHp()]]);
    expect(p.heals.length, 'one heal each').toBe(2);
    p.until(() => !p.living([...SPRING, ...stage.returns[1]!.map((c) => c.id)]).length, 5, 'the rest have gone');
    p.until(() => garden.doorState(1) === false, 3, 'and the door shuts behind them');
    expect(p.leaves(1)).toBe(p.setup.doorSolids[1].length);
    expect([...drawn].map(String).sort(), 'every state of a door was looked at').toEqual(['closing', 'false', 'true', 'waiting']);
    console.log(`DOOR 1 open with nobody in it: ${longest.toFixed(2)} s at the longest`);
    expect(longest, 's open with nobody in it').toBeLessThanOrEqual(3);
    expect(p.barred.isOpen(COURT_GATE.id), "the temple's gate stays shut").toBe(false);

    // A LOAD: the seal, all four doors shut, nobody of spring there, summer next
    const text = serializeSave(emptySave({ gardenSeasons: garden.wonSeasons as GardenSeason, seenEntrances: garden.entrance.seenIds() })), back = parseSave(text, KEY);
    expect(back?.gardenSeasons).toBe(1);
    const q = page(back);
    expect(q.told, 'no door opens at a load').toEqual([]);
    for (const g of [1, 2, 3, 4] as const) expect([q.garden.doorState(g), q.leaves(g)], `door ${g} is shut`).toEqual([false, q.setup.doorSolids[g].length]);
    expect([q.living([BERSERKER]), q.living([SAMURAI])]).toEqual([[], [SAMURAI]]);
    const { x, z } = GARDEN_SEAL_XZ, seal = gardenResumePose(1, q.sim.physics.groundHeight(x, z, openingFromPlan(q.level).seal.y + 1).y);
    const { pos } = resolveResumePose(q.sim.physics, { ...seal, shrineId: 23 }, null, q.level.spawns.player);
    expect(Math.hypot(pos.x - x, pos.z - z), 'on the seal').toBeLessThan(0.5);
    expect(seal.yaw, "looking at summer's door").toBeCloseTo(yawOf({ x: 54 - x, y: 0, z: 833 - z }), 6);
    expect(q.player.hp()).toBe(q.player.maxHp());
    q.go(pos, seal.yaw);
    q.until(() => q.garden.entrance.active, 0.5, 'summer opens');
    expect(q.garden.entrance.current?.keeperId).toBe(SAMURAI);
    expect([q.told, q.leaves(2)]).toEqual([[[2, true]], 0]);
    expect(q.living(SPRING), 'nobody of spring').toEqual([]);
    q.until(() => !q.garden.entrance.active, 12, 'his entrance ends');

    // A DEATH in summer: all doors are shut, spring stays won, and summer opens once more
    for (let n = 0; n < 60; n++) q.step();
    q.die(pos);
    expect(q.garden.wonSeasons).toBe(1);
    for (const g of [1, 2, 3, 4] as const) expect([q.garden.doorState(g), q.leaves(g)], `door ${g} is shut after a death`).toEqual([false, q.setup.doorSolids[g].length]);
    expect(q.living([...SPRING, SAMURAI])).toEqual([SAMURAI]);
    q.until(() => q.garden.entrance.active, 1, 'summer opens again');
    expect(q.garden.entrance.current?.keeperId).toBe(SAMURAI);
  }, T);

  it("spring's door never shuts on the player: it waits for him in its room, and shuts once he is out, solid only when it is seated", () => {
    const p = page(), { garden, stage } = p, { inside, opens } = stage.doors[1];
    p.watch.push(() => p.leavesAsSeen(1));
    p.go(p.foot);
    p.until(() => garden.entrance.active, 0.5, 'the entrance begins');
    expect(p.enemyInDoor(1), 'the first of the crowd are behind the door').toBe(true);
    p.until(() => !p.enemyInDoor(1), 8, 'they are out');
    expect(garden.doorState(1), 'and it has not shut yet').toBe(true);

    // HE STANDS IN THE ROOM for 4 s, far longer than it would stay open
    p.go(inside);
    for (let n = 0; n < 4 / FIXED_DT; n++) {
      p.step();
      if (garden.doorState(1) !== true || p.leaves(1)) expect([garden.doorState(1), p.leaves(1)], `${(n * FIXED_DT).toFixed(2)} s in the room`).toEqual([true, 0]);
    }
    expect(p.inDoor(1, p.player, 1.5), 'he is still in there').toBe(true);

    // HE IS OUT: it shuts, in as long as it takes to open. (Whoever ran in after him comes out first, and one who crosses it as it shuts opens it again.)
    p.go(p.foot);
    let closing = 0;
    p.until(() => {
      const seen = garden.doorState(1);
      if (seen !== false) closing = seen === 'closing' ? closing + FIXED_DT : 0;
      return seen === false;
    }, 20, 'it shuts');
    expect(Math.abs(closing - opens), `it took ${closing.toFixed(2)} s to shut`).toBeLessThan(0.05);
    expect(p.leaves(1), 'and all of its leaves are back').toBe(p.setup.doorSolids[1].length);
  }, T);

  // (the spawns say so, see above; whether a bandit and an archer read it is their classes' own: src/mechanics/bandit/bandit.ts, src/mechanics/archer/archer.ts)
  it("spring's crowd has 20 health each", () => {
    const p = page();
    p.go(p.foot);
    p.until(() => p.garden.entrance.active, 0.5, 'the entrance begins');
    for (const id of [...C[1].posted, ...ARMS]) expect(p.enemy(id)!.maxHp(), `${id}`).toBe(20);
  }, T);

  it("the lawn before spring's gate is no place of rest: somebody begins at him within 4 s, with the nine archers up and with all of them down", () => {
    // (the Mechanics Lead, before spring is counted. The four places beside the gate where nobody did are gone: gardenDoors.test.ts)
    const first = (down: boolean): number => {
      const p = page(), up = palaceLift(p.level);
      p.go(p.foot);
      p.until(() => p.garden.entrance.active, 0.5, 'the entrance begins');
      p.until(() => !p.garden.entrance.active, 8, 'and ends');
      if (down) p.fell(C[1].posted);
      const from = p.sim.time;
      p.go({ x: 106, y: P.floor + up, z: 880 }, -Math.PI / 2);
      p.warned.length = 0;
      p.until(() => p.warned.some((id) => { const e = p.enemy(id); return !!e && (C[1].posted.some((q) => q === id) || off(e.pos, p.player.pos) < 8); }), 4, `somebody begins at him${down ? ', no archer left' : ''}`);
      return p.sim.time - from;
    };
    const secs = [first(false), first(true)];
    console.log(`LAWN before spring's gate: first warning after ${secs.map((t) => t.toFixed(1)).join(' s, without archers ')} s`);
  }, T);

  it('niche shutter: stays open while player is in the niche as Berserker lands, shuts once he steps out, opens after death, and is shut on load with spring won', () => {
    const p = page(), { garden, stage } = p, shutter = stage.doors[1].shutter!;
    // Open before spring
    expect(garden.shutterDown).toBe(false);
    // Start spring's entrance
    p.go(p.foot);
    p.until(() => garden.entrance.active, 0.5, 'entrance begins');
    expect(garden.shutterDown, 'open during entrance').toBe(false);
    // Place the player inside the niche as the Berserker finishes landing
    const nicheCenter = {
      x: (shutter.room.min.x + shutter.room.max.x) / 2,
      y: shutter.room.min.y + 0.1,
      z: (shutter.room.min.z + shutter.room.max.z) / 2,
    };
    p.go(nicheCenter);
    p.until(() => !garden.entrance.active, 4, 'entrance ends');
    // 2 s later: still NOT shut inside a closed niche!
    for (let n = 0; n < 120; n++) p.step();
    expect(garden.shutterDown, 'holds open while player stands in niche').toBe(false);
    expect(p.sim.physics.dynamicSolids().some((s) => s.tag === shutter.tag)).toBe(false);
    // Once he steps out of the niche, the shutter starts its 0.5 s drop ('closing') and seats solid 0.5 s later
    p.go(p.foot);
    p.step();
    expect(garden.shutterDown, 'still dropping for 0.5 s').toBe(false);
    for (let n = 0; n < 35; n++) p.step();
    expect(garden.shutterDown, 'seated solid 0.5 s after player leaves niche').toBe(true);
    expect(p.sim.physics.dynamicSolids().some((s) => s.tag === shutter.tag)).toBe(true);
    // After a death with wonSeasons === 0: open again for the next entrance
    p.battles.rewind();
    p.step();
    expect(garden.shutterDown, 'open again after death with wonSeasons === 0').toBe(false);
    // After a load with spring won (gardenSeasons >= 1): shut from the start
    const afterWin = page({ v: 1, level: 'journey', seed: 1, shrine: null, shrines: [], pose: null, time: 10, kills: 0, deaths: 0, bosses: 0, beaten: [], rung: [], abilities: [], killed: [], counted: [], spent: [], savedAt: 0, gardenSeasons: 1 });
    expect(afterWin.garden.shutterDown, 'shut on load with spring won').toBe(true);
    expect(afterWin.sim.physics.dynamicSolids().some((s) => s.tag === shutter.tag)).toBe(true);
  }, T);

  it('summer siege: three abreast 1.2 m apart out of a hiding place, and later whites (3236, 3237) rise in view without a hiding place', () => {
    const p = page({ v: 1, level: 'journey', seed: 1, shrine: null, shrines: [], pose: null, time: 10, kills: 0, deaths: 0, bosses: 0, beaten: [], rung: [], abilities: [], killed: [], counted: [], spent: [], savedAt: 0, gardenSeasons: 1 });
    const { garden, stage } = p;
    const hide = stage.hides.find((h) => h.id !== 'spring-door') ?? stage.hides[0];
    const trio = [3224, 3225, 3226];
    const ctx = p.sim.context(emptyInput(), 1 / 60);
    // 1. Three come out of the same hiding place side by side, 1.2 m apart
    garden.onStep({ reset: [], won: [], arrivals: [{ groupId: stage.groupId, act: 2, ids: trio, hideId: hide.id }] }, ctx);
    const pos = trio.map((id) => p.enemy(id)!.pos);
    const d01 = Math.hypot(pos[1].x - pos[0].x, pos[1].z - pos[0].z);
    const d12 = Math.hypot(pos[2].x - pos[1].x, pos[2].z - pos[1].z);
    expect(d01, 'first two 1.2 m abreast').toBeCloseTo(1.2, 2);
    expect(d12, 'second and third 1.2 m abreast').toBeCloseTo(1.2, 2);
    // 2. Summer's two whites (3236, 3237) arrive without a hiding place and rise in view instead of throwing
    const d0 = stage.descents[2][0];
    p.go({ x: d0.foot.x, y: d0.foot.y, z: d0.foot.z - 12 });
    expect(() => garden.onStep({ reset: [], won: [], arrivals: [{ groupId: stage.groupId, act: 2, ids: [3236, 3237] }] }, ctx)).not.toThrow();
    p.until(() => !!p.enemy(3236) && !!p.enemy(3237), 5, 'both whites rise in view');
  }, T);

  it('summer entrance: two lifted shots (door 0.8 s, climb 2.5 s, back to 3.0 s), knight steps out of the opening throughout shot 1, cuts to tower foot at shot 2, gate closes behind him', () => {
    const p = page({ v: 1, level: 'journey', seed: 1, shrine: null, shrines: [], pose: null, time: 10, kills: 0, deaths: 0, bosses: 0, beaten: [], rung: [], abilities: [], killed: [], counted: [], spent: [], savedAt: 0, gardenSeasons: 1 });
    const { garden, stage } = p;
    const knightId = stage.entrances[2][0].id;
    const foot = stage.entrances[2][0].from;
    const ctx = p.sim.context(emptyInput(), 1 / 60);
    // Trigger Summer's entrance
    garden.onStep({ reset: [], won: [], entrance: [{ groupId: stage.groupId, act: 2, keeper: knightId }], arrivals: [] }, ctx);
    const spec = garden.entrance.current!;
    expect(spec.duration).toBe(3);
    expect(spec.shots?.length).toBe(2);
    expect(spec.shots![0].until).toBe(0.8);
    expect(spec.shots![1].until).toBe(2.5);
    expect(spec.shots![0].camPos[0].y).toBeGreaterThan(80); // lifted by palaceLift (+12 m)
    const cam = { position: { x: 31, y: 82.5, z: 866 }, target: { x: 31, y: 81.5, z: 861 }, yaw: Math.PI, fov: 60 };
    // During Shot 1 (0..0.78 s): Summer's gate is open and in EVERY step the knight is in the opening or stepping out in front of it
    let prevZ = 828.0;
    for (let n = 0; n < 47; n++) {
      garden.stepEntrance(emptyInput(), 1 / 60);
      garden.entrance.applyCamera(cam, p.sim.physics, p.level.bounds);
      expect(garden.doorState(2), `step ${n}: summer gate open in shot 1`).toBe(true);
      const pos = p.enemy(knightId)!.pos;
      expect(Math.abs(pos.x - 54), `step ${n}: centered in opening`).toBeLessThan(0.2);
      expect(pos.z, `step ${n}: in opening or stepping out`).toBeGreaterThanOrEqual(828.1 - 1e-6);
      expect(pos.z, `step ${n}: advances toward camera`).toBeGreaterThanOrEqual(prevZ - 1e-6);
      prevZ = pos.z;
    }
    expect(prevZ, 'stepped out past leaves (z = 828.9)').toBeGreaterThan(829.8);
    // Cut to Shot 2 (0.8 s): knight is at the tower's foot and begins climbing
    garden.stepEntrance(emptyInput(), 1 / 60);
    garden.stepEntrance(emptyInput(), 1 / 60);
    const kCut = p.enemy(knightId)!.pos;
    expect(Math.hypot(kCut.x - foot.x, kCut.z - foot.z), 'knight cuts to tower foot at shot 2').toBeLessThan(1.0);
    // Finish Shot 2 + return (2.5..3.0 s): camera ends facing tower, and Summer's gate closes behind him
    for (let n = 0; n < 150 && garden.entrance.active; n++) {
      garden.stepEntrance(emptyInput(), 1 / 60);
      garden.entrance.applyCamera(cam, p.sim.physics, p.level.bounds);
    }
    expect(garden.entrance.active).toBe(false);
    garden.entrance.applyCamera(cam, p.sim.physics, p.level.bounds);
    const lastLook = spec.shots![1].lookAt[spec.shots![1].lookAt.length - 1];
    const wantYaw = Math.atan2(lastLook.x - 31, lastLook.z - 861);
    expect(cam.yaw, 'camera faces tower at end').toBeCloseTo(wantYaw, 4);
    p.until(() => garden.doorState(2) === false, 4, 'summer gate closes behind him');
  }, T);

  it('niche shutter in entrance: falls during the leap (~0.60 s once clear), is shut before control returns, never touches the Berserker, and shuts at once on skip', () => {
    const p = page(), { garden, stage } = p, shutter = stage.doors[1].shutter!;
    const hit = (a: { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } }, b: { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } }) =>
      a.min.x < b.max.x && a.max.x > b.min.x && a.min.y < b.max.y && a.max.y > b.min.y && a.min.z < b.max.z && a.max.z > b.min.z;
    p.go(p.foot);
    p.until(() => garden.entrance.active, 0.5, 'entrance begins');
    let shutDuringEntrance = false;
    let touchedBerserker = false;
    for (let n = 0; n < 300 && garden.entrance.active; n++) {
      p.step();
      if (garden.shutterDown) {
        if (garden.entrance.active) shutDuringEntrance = true;
        const b = p.enemy(BERSERKER);
        if (b && (hit(b.bounds(), shutter.leaves[0]) || hit(b.bounds(), shutter.room))) touchedBerserker = true;
      }
    }
    expect(garden.entrance.active).toBe(false);
    expect(shutDuringEntrance, 'shutter is shut before player gets control back').toBe(true);
    expect(touchedBerserker, 'shutter never touches Berserker body').toBe(false);
    // After death + re-trigger, skipping a seen entrance shuts it at once (when nobody is in the niche)
    p.battles.rewind();
    p.step();
    expect(garden.shutterDown, 'open again after death').toBe(false);
    p.go(p.foot);
    p.until(() => garden.entrance.active, 0.5, 'second entrance begins');
    garden.entrance.requestSkip();
    p.step();
    expect(garden.entrance.active).toBe(false);
    expect(garden.shutterDown, 'shuts at once on skip when niche is clear').toBe(true);
  }, T);

  it('gardenDoor sound event: silent on load/won/reset, emits open/closing/shut with leaf midpoint & seconds, and open during closing cancels shut', () => {
    const p = page(), { garden, stage } = p;
    const seen: { group: number; state: string; pos: { x: number; y: number; z: number }; seconds?: number }[] = [];
    p.sim.events.on('gardenDoor', (e) => seen.push(e));
    // Silent on initial load, won-season load, and reset
    expect(seen).toEqual([]);
    const won = page({ v: 1, level: 'journey', seed: 1, shrine: null, shrines: [], pose: null, time: 10, kills: 0, deaths: 0, bosses: 0, beaten: [], rung: [], abilities: [], killed: [], counted: [], spent: [], savedAt: 0, gardenSeasons: 1 });
    const wonSeen: unknown[] = [];
    won.sim.events.on('gardenDoor', (e) => wonSeen.push(e));
    won.battles.rewind();
    won.step();
    expect(wonSeen).toEqual([]);
    // Live Spring open -> closing -> player steps in mid-close -> re-opens (no 'shut') -> player leaves -> closing -> shut
    p.go(p.foot);
    p.until(() => garden.entrance.active, 0.5, 'entrance begins');
    expect(seen.map((e) => e.state)).toEqual(['open']);
    expect(seen[0].group).toBe(1);
    expect(seen[0].seconds).toBeCloseTo(stage.doors[1].opens, 4);
    expect(seen[0].pos.x).toBeCloseTo((stage.doors[1].leaves[0].min.x + stage.doors[1].leaves[0].max.x) / 2, 1);
    p.until(() => !garden.entrance.active, 4, 'entrance ends');
    // Wait until Spring's door begins closing
    p.until(() => garden.doorState(1) === 'closing', 6, 'door starts closing');
    expect(seen.map((e) => e.state)).toEqual(['open', 'closing']);
    expect(seen[1].seconds).toBeCloseTo(stage.doors[1].opens, 4);
    // Player steps into doorway mid-close -> immediately emits 'open' (cancelling shut sound) with no 'shut'
    p.go(stage.doors[1].inside);
    p.step();
    expect(garden.doorState(1)).toBe(true);
    expect(seen.map((e) => e.state)).toEqual(['open', 'closing', 'open']);
    // Player steps back out -> closes and seats -> 'closing', 'shut'
    p.go(p.foot);
    p.until(() => garden.doorState(1) === false, 4, 'door seats shut');
    expect(seen.map((e) => e.state)).toEqual(['open', 'closing', 'open', 'closing', 'shut']);
    // Reset/death snaps silently: no new gardenDoor event
    const countBeforeReset = seen.length;
    p.go({ x: 31, y: p.foot.y, z: 830 }); // back at the entrance shrine outside the battle trigger
    p.battles.rewind();
    expect(seen.length).toBe(countBeforeReset);
    p.step();
    expect(seen.length).toBe(countBeforeReset);
  }, T);
});
