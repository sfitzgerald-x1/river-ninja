// The garden's battle in four seasons in the game's own hands (gardenGroups.ts), on the finished level (seed 1): the real level, player, enemies, runner and gates, wired and stepped in main.ts's
// order. Spring from its opening over the Butcher's leap to the save; a load after it, at the seal before summer; a death in summer, which leaves spring won, and one in spring, which takes it all back.
import { beforeAll, describe, expect, it } from 'vitest';
import { BarredGates } from '../core/barredGates';
import type { Actor, EnemySpawn, InputState, Level, ProjectileLike, ProjectileView, SimContext } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { GateController } from '../core/gates';
import { emptyInput } from '../core/input';
import { boxCenter, forwardFromYaw, yawOf, type Box3, type Vec3 } from '../core/math';
import { Sim } from '../core/sim';
import { forgetSquads, prepareNav } from '../mechanics/enemies';
import { navFor, supportAt } from '../mechanics/enemies/nav';
import { GARDEN } from '../mechanics/enemies/battle';
import { forgetWhites } from '../mechanics/phantom';
import type { Player } from '../mechanics/player';
import { deliverHit, makeHit } from '../mechanics/shared/damage';
import { buildJourney } from '../world/ascent/journey';
import { COURT_GATE } from '../world/journey/palace/courtKeepers';
import { doorPlaces } from '../world/journey/palace/gardenDoors';
import { GARDEN_COMPANY as C, GARDEN_GROUP as G, GARDEN_GROUPS_ON, placeGardenGroups } from '../world/journey/palace/gardenGroups';
import { GARDEN_PLAN as P } from '../world/journey/palace/gardenPlan';
import { SPRING_REDS } from '../world/journey/palace/gardenWaves';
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
const OPENING = 'garden-spring-opening', LEAP = 'garden-berserker';
/** three of the bandits stand on the walk from the start, four storm out of the gate */
const WALK: readonly number[] = [3120, 3121, 3122], STORM: readonly number[] = [3094, 3095, 3096, 3097];
/** so many of the eighteen, and he is called */
const TWELVE: readonly number[] = [...C[1].posted, ...WALK];
const GATE_REDS: number[] = [...SPRING_REDS.gate], WALL_REDS: number[] = [...SPRING_REDS.wall], HALF_REDS: number[] = [...SPRING_REDS.half], FALL_REDS: number[] = SPRING_REDS.fall.flat();
const LATER: readonly number[] = [LIEUTENANT, ...GATE_REDS, ...WALL_REDS, ...HALF_REDS, ...FALL_REDS];
/** ... and who comes back for the first crowd: 3132 to 3149 */
const EVERYBODY: readonly number[] = [...SPRING, ...LATER, ...Array.from({ length: 18 }, (_, i) => 3132 + i)];
const hits = (a: Box3, b: Box3): boolean => a.min.x < b.max.x && a.max.x > b.min.x && a.min.y < b.max.y && a.max.y > b.min.y && a.min.z < b.max.z && a.max.z > b.min.z;
/** Something in the air, or stuck somewhere, that does nothing by itself. */
interface Shot extends ProjectileLike { cut(): void }
let shots = 0;
function shot(owner: 'player' | 'enemy', stuck: boolean): Shot {
  const id = 990_000 + shots++, pos: Vec3 = { x: 31, y: 95, z: 870 };
  let live = true;
  return { id, alive: () => live, update: () => undefined, cut: () => void (live = false), view: () => ({ id, kind: 'shuriken', owner, stuck, pos, vel: { x: 0, y: 0, z: 0 }, spin: 0 }) as unknown as ProjectileView };
}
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
it('main.ts on a touch screen: the Menu button skips no entrance, and the buttons hide in the Shogun\'s scene too, whose cue the HUD does not draw twice', () => {
  expect(mainText).toMatch(/closest\?\.\('\.rn-touch-pause'\)\) return;[^\n]*\n\s*if \(e\.pointerType !== 'mouse'/);
  expect(mainText).toMatch(/hv\.bossEntrance = openingSkip;[^\n]*\n\s*if \(!runEnded\) touch\.update\(hv, views\);\n\s*if \(openingCinematic\) hv\.bossEntrance = null;/);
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
    /** From wherever he is: spring opens if it has not, twelve of its crowd fall, and the Butcher's leap has just begun. */
    const callButcher = (): void => {
      if (!living(C[1].posted).length) {
        go(foot);
        until(() => garden.entrance.active, 1, 'spring opens');
      }
      until(() => !garden.entrance.active, 5, 'its opening is over');
      for (let n = 0; n < 100; n++) step();
      fell(TWELVE);
      until(() => garden.entrance.current?.id === LEAP, 1, 'the Butcher is called');
    };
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
    return { level, sim, stage, setup, barred, battles, garden, player, came, told, seasons, hpAtSave, heals, warned, foot, outside, watch, step, until, enemy, living, strike, fell, go, callButcher, leaves, inDoor, enemyInDoor, leavesAsSeen, state, die };
  }

  it('spring from its opening to the save: the gate bursts, the Butcher watches, leaps in amid the fight, the reds and the lieutenant come, and nobody of it is left after a load', () => {
    const p = page(), { sim, garden, player, stage } = p, butcher = stage.entrances[1][0], floor = P.floor + palaceLift(p.level);
    // ON EVERY STEP: its leaves are solid exactly while they are drawn shut, and it never stands open for more than 3 s with nobody in it and nobody on the way through
    const drawn = new Set<DoorState>();
    let empty = 0, longest = 0;
    p.watch.push(() => {
      p.leavesAsSeen(1);
      drawn.add(garden.doorState(1));
      const homeward = garden.wonSeasons >= 1 && p.living(EVERYBODY).length > 0;
      empty = garden.doorState(1) === true && !p.enemyInDoor(1) && !p.inDoor(1, player, 1.5) && !homeward ? empty + FIXED_DT : 0;
      longest = Math.max(longest, empty);
    });
    expect(p.level.solids.some((s) => Object.values(stage.doors).some((d) => d.tag === s.tag)), 'no leaf is static ground').toBe(false);
    for (let n = 0; n < 30; n++) p.step();
    expect([p.state(), p.told, garden.wonSeasons], 'outside nothing begins').toEqual(['waiting', [], 0]);
    for (const g of [1, 2, 3, 4] as const) expect(p.leaves(g), `door ${g} is shut`).toBe(p.setup.doorSolids[g].length);
    expect(off(p.enemy(BERSERKER)!.pos, butcher.from), 'the Butcher stands in his niche from the load on').toBeLessThan(0.1);
    for (const id of LATER) expect([garden.latecomers.has(id), stage.classOf(id)], `${id} comes later`).toEqual([true, id === LIEUTENANT ? 'lieutenant' : 'blade']);

    // THE FOOT OF THE STEPS: spring opens at once, in two shots, and nobody leaps
    p.go(p.foot);
    p.until(() => garden.entrance.active, 0.5, 'the opening begins');
    expect([p.told, p.leaves(1), garden.gateOpen]).toEqual([[[1, true]], 0, true]);
    for (const g of [2, 3, 4] as const) expect(p.leaves(g), `door ${g} stays shut`).toBe(p.setup.doorSolids[g].length);
    expect(garden.entrance.current).toMatchObject({ id: OPENING, keeperId: BERSERKER, duration: 3 });
    expect(garden.entrance.current!.shots!.map((s) => s.until)).toEqual([1.5, 3]);
    expect(p.living(C[1].posted), 'nine archers').toEqual([...C[1].posted]);
    for (const c of stage.arrivals[1].filter((a) => C[1].posted.some((id) => id === a.id) || WALK.includes(a.id))) expect(off(p.enemy(c.id)!.pos, c.to), `${c.id} at the post`).toBeLessThan(0.05);
    expect(p.living(STORM), 'four behind the gate').toEqual([...STORM]);
    expect(p.living(LATER), 'nobody of the later ones').toEqual([]);
    expect(p.came.every((s) => s.fodder === true), 'the crowd is fodder').toBe(true);

    // TIME STANDS STILL, he watches, and his shutter stays open
    const time = sim.time, hp = player.hp();
    p.warned.length = 0;
    p.until(() => {
      if (garden.shutterDown || off(p.enemy(BERSERKER)!.pos, butcher.from) > 0.1) expect([garden.shutterDown, p.enemy(BERSERKER)!.pos], 'he only watches').toEqual([false, butcher.from]);
      return !garden.entrance.active;
    }, 5, 'the opening ends');
    expect([sim.time, player.hp(), p.warned]).toEqual([time, hp, []]);
    for (const c of stage.arrivals[1].filter((a) => STORM.includes(a.id))) expect(off(p.enemy(c.id)!.pos, c.to), `${c.id} has stormed out`).toBeLessThan(0.1);
    while (sim.time < time + GARDEN.graceSec - 2 * FIXED_DT) p.step();
    expect(p.warned, 'nobody warns in the grace').toEqual([]);
    expect([garden.shutterDown, garden.entrance.seenIds()], 'his own leap is not seen yet').toEqual([false, [OPENING]]);

    // TWELVE HAVE FALLEN: he is called, and what is in the air is gone, the player's too
    p.fell(TWELVE);
    const flying = [shot('player', false), shot('enemy', false)], stuck = shot('player', true);
    sim.projectiles.push(...flying, stuck);
    p.until(() => garden.entrance.active, 1, 'the Butcher is called');
    expect(garden.entrance.current).toMatchObject({ id: LEAP, keeperId: BERSERKER });
    expect(garden.entrance.current!.duration).toBeLessThanOrEqual(3.8);
    expect(garden.entrance.skippable, 'the first time it is watched').toBe(false);
    expect([flying.map((s) => s.alive()), sim.projectiles.some((s) => flying.includes(s as Shot)), sim.projectiles.includes(stuck)]).toEqual([[false, false], false, true]);
    // three reds stand in the open gate, side by side, and two on the wall, which has two places
    expect([garden.doorState(1), p.living(GATE_REDS)]).toEqual([true, GATE_REDS]);
    for (const id of GATE_REDS) expect(p.inDoor(1, p.enemy(id)!, 0), `${id} in the gate`).toBe(true);
    for (const [a, b] of [[0, 1], [1, 2]]) expect(off(p.enemy(GATE_REDS[a])!.pos, p.enemy(GATE_REDS[b])!.pos)).toBeGreaterThan(1);
    const onWall = p.living(WALL_REDS);
    expect(onWall.length).toBe(2);
    for (const id of onWall) expect(p.enemy(id)!.pos.y, `${id} on the wall`).toBeGreaterThan(floor + 3);

    // HIS LEAP: nobody else moves, and the shutter falls behind him, never on him
    const leapt = sim.time, stood = new Map(sim.actors.filter((a) => a.id !== BERSERKER).map((a) => [a, { ...a.pos }]));
    const shutter = stage.doors[1].shutter!;
    let fellAmid = false;
    p.warned.length = 0;
    p.until(() => {
      if (garden.shutterDown) {
        fellAmid ||= garden.entrance.active;
        expect([shutter.room, ...shutter.leaves].some((b) => hits(p.enemy(BERSERKER)!.bounds(), b)), 'the shutter touches him').toBe(false);
      }
      return !garden.entrance.active;
    }, 4, 'he has landed');
    expect([sim.time, fellAmid, garden.shutterDown]).toEqual([leapt, true, true]);
    for (const [a, at] of stood) expect(off(a.pos, at), `${a.id} stood still`).toBeLessThan(1e-6);
    expect(off(p.enemy(BERSERKER)!.pos, butcher.to), 'before his gate').toBeLessThan(2);
    while (sim.time < leapt + GARDEN.graceSec - 2 * FIXED_DT) p.step();
    expect(p.warned, 'nobody warns in the grace').toEqual([]);
    p.until(() => GATE_REDS.every((id) => !p.inDoor(1, p.enemy(id)!, 0.6)), 3, 'the gate reds run out');
    const down = new Set<number>();
    p.until(() => {
      for (const id of WALL_REDS) if ((p.enemy(id)?.pos.y ?? Infinity) < floor + 1) down.add(id);
      return down.size === WALL_REDS.length;
    }, 30, 'all three are down from the wall');

    // HALF HIS HEALTH: four more over the wall
    p.fell([...GATE_REDS, ...WALL_REDS]);
    p.until(() => {
      const him = p.enemy(BERSERKER)!;
      if (him.hp() > him.maxHp() * 0.5) p.strike(BERSERKER, him.maxHp() * 0.1);
      return HALF_REDS.every((id) => p.came.some((s) => s.id === id));
    }, 60, 'four more come');
    expect(p.living([LIEUTENANT]), 'the lieutenant waits for his fall').toEqual([]);
    p.fell(HALF_REDS);

    // THE BUTCHER FALLS: two hearts, the lieutenant, six reds out of the gate, and the crowd's fallen once more
    player.health.hp = 1;
    p.heals.length = 0;
    p.fell([BERSERKER]);
    p.step();
    expect([p.heals, player.hp()]).toEqual([[KEEPER_HEAL_PIPS], 1 + KEEPER_HEAL_PIPS]);
    p.until(() => p.living([LIEUTENANT]).length === 1, 5, 'the lieutenant comes');
    p.until(() => FALL_REDS.every((id) => p.came.some((s) => s.id === id)), 40, 'six more reds come');
    p.fell(FALL_REDS);
    const back = stage.returns[1]!.map((c) => c.id);
    p.until(() => back.some((id) => p.came.some((s) => s.id === id)), 30, 'and some of the crowd');
    for (const id of [...LATER, ...back]) expect(p.came.filter((s) => s.id === id).length, `${id} never twice`).toBeLessThanOrEqual(1);
    expect(p.came.filter((s) => s.id !== LIEUTENANT).every((s) => s.fodder === true), 'reds and crowd are fodder').toBe(true);
    expect([p.seasons, p.state()], 'not won yet').toEqual([[], 'fighting']);

    // THE LIEUTENANT: the season is won, he is whole, and only then it is saved
    p.fell([LIEUTENANT]);
    p.step();
    expect([p.seasons, garden.wonSeasons]).toEqual([[1], 1]);
    expect([player.hp(), p.hpAtSave]).toEqual([player.maxHp(), [player.maxHp()]]);
    expect(p.heals.length, 'one heal each').toBe(2);
    p.until(() => !p.living(EVERYBODY).length, 12, 'the rest have gone');
    p.until(() => garden.doorState(1) === false, 5, 'and the door shuts behind them');
    expect(p.leaves(1)).toBe(p.setup.doorSolids[1].length);
    for (const s of ['closing', false, true] as const) expect(drawn.has(s), `the door was '${s}'`).toBe(true);
    console.log(`DOOR 1 open with nobody in it: ${longest.toFixed(2)} s at the longest`);
    expect(longest, 's open with nobody in it').toBeLessThanOrEqual(3);
    expect(p.barred.isOpen(COURT_GATE.id), "the temple's gate stays shut").toBe(false);

    // A LOAD: the seal, all four doors shut, nobody of spring there, summer next
    const text = serializeSave(emptySave({ gardenSeasons: garden.wonSeasons as GardenSeason, seenEntrances: garden.entrance.seenIds() })), loaded = parseSave(text, KEY);
    expect(loaded?.gardenSeasons).toBe(1);
    const q = page(loaded);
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
    // Summer's door stays shut through Shots 1–3 and bursts open in Shot 4 (3.15 s) as the reds charge out.
    expect([q.told, q.leaves(2)]).toEqual([[], q.setup.doorSolids[2].length]);
    expect(q.living(EVERYBODY), 'nobody of spring').toEqual([]);
    q.until(() => !q.garden.entrance.active, 12, 'his entrance ends');
    expect(q.told, 'summer door opened during Shot 4').toContainEqual([2, true]);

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

  it("the lawn before spring's gate is no place of rest: warning or 8 m route approach within 4 s, then never 4 s without a warning", () => {
    // Mechanics Lead (f1fa9272, Garrison 96178718): within the first 4 s a warning that can land OR someone whose nav route to the player shortens by >= 8 m;
    // from the first warning on, never 4 s without one; print both figures by class.
    const routeLen = (ph: Sim['physics'], nav: ReturnType<typeof navFor>, a: Vec3, b: Vec3): number => {
      const sA = supportAt(ph, a.x, a.z, a.y + 0.5), sB = supportAt(ph, b.x, b.z, b.y + 0.5);
      const links = sA.id !== null && sB.id !== null ? nav?.route(a, sA.id, b, sB.id) : null;
      if (!links) return off(a, b);
      let s = 0, cur = a;
      for (const l of links) { s += off(cur, l.start) + off(l.start, l.end); cur = l.end; }
      return s + off(cur, b);
    };
    const probe = (down: boolean) => {
      const p = page(), up = palaceLift(p.level), nav = navFor(p.sim.physics);
      p.go(p.foot);
      p.until(() => p.garden.entrance.active, 0.5, 'the entrance begins');
      p.until(() => !p.garden.entrance.active, 8, 'and ends');
      if (down) p.fell(C[1].posted);
      const t0 = p.sim.time;
      p.go({ x: 106, y: P.floor + up, z: 880 }, -Math.PI / 2);
      p.warned.length = 0;
      const startDist = new Map<number, number>();
      for (const a of p.sim.actors) if (a.faction === 'enemy' && a.hp() > 0) startDist.set(a.id, routeLen(p.sim.physics, nav, a.pos, p.player.pos));
      let firstWarnAt: number | null = null;
      let firstWarnClass = 'none';
      let bestApproach = 0;
      let bestApproachClass = 'none';
      let maxGap = 0;
      let lastWarnAt: number | null = null;
      let prevWarns = 0;
      for (let n = 0; n < 10 / FIXED_DT; n++) {
        p.step();
        const elapsed = p.sim.time - t0;
        if (elapsed <= 4.0 + 1e-6) {
          for (const a of p.sim.actors) {
            if (a.faction !== 'enemy' || !(a.hp() > 0)) continue;
            const d0 = startDist.get(a.id);
            if (d0 === undefined) continue;
            const gain = d0 - routeLen(p.sim.physics, nav, a.pos, p.player.pos);
            if (gain > bestApproach) { bestApproach = gain; bestApproachClass = p.stage.classOf(a.id) ?? 'unknown'; }
          }
        }
        if (p.warned.length > prevWarns) {
          for (let k = prevWarns; k < p.warned.length; k++) {
            const id = p.warned[k], e = p.enemy(id);
            if (!e) continue;
            const canLand = C[1].posted.some((q) => q === id) || off(e.pos, p.player.pos) < 8;
            if (!canLand) continue;
            if (firstWarnAt === null) { firstWarnAt = elapsed; firstWarnClass = p.stage.classOf(id) ?? 'unknown'; }
            if (lastWarnAt !== null) maxGap = Math.max(maxGap, elapsed - lastWarnAt);
            lastWarnAt = elapsed;
          }
          prevWarns = p.warned.length;
        }
        if (lastWarnAt !== null) maxGap = Math.max(maxGap, elapsed - lastWarnAt);
      }
      console.log(`LAWN (${down ? 'no archers' : 'archers up'}): first warning ${firstWarnAt?.toFixed(2) ?? 'none'} s (${firstWarnClass}), best 4 s route approach ${bestApproach.toFixed(1)} m (${bestApproachClass}), max gap ${maxGap.toFixed(2)} s`);
      if (!down) {
        expect((firstWarnAt !== null && firstWarnAt <= 4) || bestApproach >= 8, 'first 4 s pressure (archers up)').toBe(true);
        expect(firstWarnAt, 'a warning eventually lands').not.toBeNull();
        expect(maxGap, 'never 4 s without a warning after first (archers up)').toBeLessThanOrEqual(4);
      }
    };
    probe(false);
    probe(true);
  }, T);

  it('Butcher mid-fight shot: shifts landing 3.5 m beside player if standing on spot, picks clear west-side camera, faces camera, holds +0.5 s longer (2.9 s), hard cut back', () => {
    const p = page(), { garden, stage } = p, butcher = stage.entrances[1][0];
    p.go(p.foot);
    p.until(() => garden.entrance.active, 0.5, 'spring opens');
    expect(garden.entrance.hudView()?.title, 'no title card on Spring opening').toBeUndefined();
    p.until(() => !garden.entrance.active, 5, 'opening ends');
    for (let n = 0; n < 100; n++) p.step();
    p.go(butcher.to);
    p.fell(TWELVE);
    p.until(() => garden.entrance.current?.id === LEAP, 1, 'Butcher called');
    const spec = garden.entrance.current!;
    expect(garden.entrance.hudView()?.title?.name).toBe('THE BLOSSOM BUTCHER');
    expect(garden.entrance.hudView()?.title?.from).toBeCloseTo(1.85 / 3.6, 3);
    expect(spec.duration, '3.60 s re-staged leap').toBeCloseTo(3.6, 3);
    expect(spec.shots?.length).toBe(2);
    expect(spec.shots![0].until, 'Shot A niche crouch').toBeCloseTo(0.55, 3);
    expect(spec.shots![1].until, 'Shot B uncut flight + landing + hard cut back').toBeCloseTo(3.6, 3);
    expect(spec.shots![1].camPos[30].x, 'Shot B landing camera stays on west/player side so gate & blossoms are behind him').toBeLessThan(butcher.to.x);
    const bv = p.enemy(BERSERKER)!.view();
    garden.pose(bv);
    const toCamYaw = Math.atan2(spec.camPos.x - bv.pos.x, spec.camPos.z - bv.pos.z);
    expect(Math.abs(Math.atan2(Math.sin(bv.yaw - toCamYaw), Math.cos(bv.yaw - toCamYaw))), 'Butcher faces camera, not his back').toBeLessThan(0.5);
    p.until(() => !garden.entrance.active, 5, 'leap ends');
    const landed = p.enemy(BERSERKER)!.pos;
    expect(Math.hypot(landed.x - p.player.pos.x, landed.z - p.player.pos.z), 'landed 3..4 m beside player').toBeGreaterThanOrEqual(2.9);
  }, T);

  it('bossEntranceCue: silent on load/reset, fires leap/land/scrape once each on Butcher leap, and only skipped on skip', () => {
    const p = page(), { garden } = p;
    const cues: { id: string; cue: string; seconds?: number }[] = [];
    p.sim.events.on('bossEntranceCue', (e) => cues.push({ id: e.id, cue: e.cue, ...(e.seconds !== undefined ? { seconds: e.seconds } : {}) }));
    // Silent on load & Spring opening (where Butcher only watches)
    expect(cues).toEqual([]);
    p.callButcher();
    // Run full Butcher leap to end -> leap, land, scrape fired exactly once each
    p.until(() => !garden.entrance.active, 5, 'Butcher leap ends');
    expect(cues).toEqual([
      { id: LEAP, cue: 'leap', seconds: 1.3 },
      { id: LEAP, cue: 'land' },
      { id: LEAP, cue: 'roar', seconds: 0.75 },
      { id: LEAP, cue: 'scrape', seconds: 0.9 },
    ]);
    // Reset/rewind is completely silent
    cues.length = 0;
    p.go({ x: 31, y: p.foot.y, z: 830 });
    p.battles.rewind();
    p.step();
    expect(cues).toEqual([]);
    // Second time: mid-fight Butcher leap cannot be skipped (even with jump pressed, held, or tapped), so it plays in full with all three cues again!
    p.callButcher();
    const jumpPress = emptyInput();
    jumpPress.down.jump = true;
    jumpPress.pressed.jump = true;
    expect(garden.stepEntrance(jumpPress, FIXED_DT, true).still, 'jump + tap on call frame does not skip').toBe(true);
    expect(garden.entrance.skippable).toBe(false);
    expect(garden.entrance.requestSkip()).toBe(false);
    p.until(() => !garden.entrance.active, 5, 'second Butcher leap plays to end');
    expect(cues).toEqual([
      { id: LEAP, cue: 'leap', seconds: 1.3 },
      { id: LEAP, cue: 'land' },
      { id: LEAP, cue: 'roar', seconds: 0.75 },
      { id: LEAP, cue: 'scrape', seconds: 0.9 },
    ]);
  }, T);

  it('niche shutter: stays open while the player is in the niche as the Butcher lands, and shuts once he steps out; on a load with spring won it is shut', () => {
    const p = page(), { garden, stage } = p, shutter = stage.doors[1].shutter!;
    const seated = (q: ReturnType<typeof page>): boolean => q.sim.physics.dynamicSolids().some((s) => s.tag === shutter.tag);
    expect(garden.shutterDown).toBe(false);
    p.callButcher();
    expect(garden.shutterDown, 'open as he is called').toBe(false);
    p.go({ x: (shutter.room.min.x + shutter.room.max.x) / 2, y: shutter.room.min.y + 0.1, z: (shutter.room.min.z + shutter.room.max.z) / 2 });
    p.until(() => !garden.entrance.active, 4, 'he has landed');
    for (let n = 0; n < 120; n++) p.step();
    expect([garden.shutterDown, seated(p)], 'open while the player stands in the niche').toEqual([false, false]);
    p.go(p.foot);
    p.step();
    expect(garden.shutterDown, 'it drops for 0.5 s').toBe(false);
    for (let n = 0; n < 35; n++) p.step();
    expect([garden.shutterDown, seated(p)], 'and is shut').toEqual([true, true]);
    const won = page(emptySave({ gardenSeasons: 1 }));
    expect([won.garden.shutterDown, seated(won)], 'shut on a load with spring won').toEqual([true, true]);
  }, T);

  it('a death after the Butcher has come: he is back in his niche behind an open shutter, the gate is shut, no red and no lieutenant is left; opening skips after 0.8 s, mid-fight leap plays in full even with jump/tap', () => {
    const p = page(), { garden, stage } = p, butcher = stage.entrances[1][0];
    p.callButcher();
    p.until(() => !garden.entrance.active, 4, 'he has landed');
    p.until(() => WALL_REDS.every((id) => p.came.some((s) => s.id === id)), 30, 'all six reds have come');
    p.fell([BERSERKER]);
    p.until(() => p.living([LIEUTENANT]).length === 1, 5, 'the lieutenant is there');
    p.die(p.outside);
    const asBefore = (): void => {
      expect(p.sim.actors.filter((a) => EVERYBODY.includes(a.id) && a.id !== BERSERKER).map((a) => a.id), 'nobody who came later').toEqual([]);
      expect(p.living([BERSERKER])).toEqual([BERSERKER]);
      expect(off(p.enemy(BERSERKER)!.pos, butcher.from), 'in his niche').toBeLessThan(0.1);
      expect([garden.shutterDown, garden.doorState(1), p.leaves(1)]).toEqual([false, false, p.setup.doorSolids[1].length]);
    };
    asBefore();
    for (let n = 0; n < 60; n++) p.step();
    asBefore();

    // ONCE MORE: the opening is skippable after 0.8 s lockout; the mid-fight Butcher leap is NEVER skippable (Captain 09826063)
    p.go(p.foot);
    p.until(() => garden.entrance.active, 1, 'spring opens again');
    expect([garden.entrance.current?.id, garden.entrance.skippable], 'opening locked during first 0.8 s').toEqual([OPENING, false]);
    for (let n = 0; n < 52; n++) p.step(); // > 0.8 s
    expect(garden.entrance.skippable, 'opening skippable after 0.8 s').toBe(true);
    expect(garden.entrance.requestSkip()).toBe(true);
    expect([garden.entrance.active, garden.shutterDown], 'the shutter stays open').toEqual([false, false]);
    for (const c of stage.arrivals[1].filter((a) => STORM.includes(a.id))) expect(off(p.enemy(c.id)!.pos, c.to), `${c.id} is out`).toBeLessThan(0.1);
    expect(off(p.enemy(BERSERKER)!.pos, butcher.from), 'he has not leapt').toBeLessThan(0.1);
    p.callButcher();
    expect([garden.entrance.current?.id, garden.entrance.skippable], 'mid-fight leap never skippable').toEqual([LEAP, false]);
    expect(garden.entrance.requestSkip()).toBe(false);
    // Jumping / holding jump / tapping during the leap never cuts it short
    const jump = emptyInput();
    jump.down.jump = true;
    jump.pressed.jump = true;
    for (let n = 0; n < 60; n++) {
      expect(garden.stepEntrance(jump, FIXED_DT, true).still, `step ${n}: leap continues despite jump/tap`).toBe(true);
      jump.pressed.jump = false;
    }
    p.until(() => !garden.entrance.active, 4, 'second leap plays to end');
    expect(garden.shutterDown, 'shutter shut after full leap').toBe(true);
    expect(off(p.enemy(BERSERKER)!.pos, butcher.to), 'he has landed').toBeLessThan(4.5);
    const time = p.sim.time;
    p.step();
    expect(p.sim.time, 'the fight goes on').toBeGreaterThan(time);
    p.until(() => GATE_REDS.every((id) => !p.inDoor(1, p.enemy(id)!, 0.6)), 4, 'the gate reds run out');
  }, T);

  it('a battle that starts over without a death puts him back too', () => {
    const p = page(), { garden, stage } = p;
    p.callButcher();
    p.until(() => !garden.entrance.active, 4, 'he has landed');
    p.go(p.outside);
    p.battles.rewind();
    expect(off(p.enemy(BERSERKER)!.pos, stage.entrances[1][0].from)).toBeLessThan(0.1);
    expect([p.living(LATER), garden.shutterDown, garden.doorState(1)]).toEqual([[], false, false]);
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
    // Wait until Spring's door begins closing (it may, while the opening still shows the niche)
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

  it('refill archer without hideId in stage.returns drops down the wall in DROP_S (1.8 s), then runs to her post without shooting on the way (Garrison ff1c3ed8)', () => {
    const p = page(), { garden, stage, sim } = p;
    p.go(p.foot); p.until(() => garden.entrance.active, 0.5, 'spring opens'); p.until(() => !garden.entrance.active, 12, 'opening ends');
    const archer = stage.returns[1]!.find((r) => r.class === 'archer')!;
    const d = stage.descents[1][0];
    // Give her a wall drop (from on top of wall -> by[0] at landing foot -> post)
    archer.from = { ...d.top };
    archer.by = [{ ...d.foot }];
    archer.after = 0;
    const warnedBefore = p.warned.length;
    garden.onStep({ arrivals: [{ groupId: G, act: 1, ids: [archer.id] }], entrance: [], waves: [], reset: [], won: [] }, sim.context(emptyInput(), FIXED_DT));
    const man = p.enemy(archer.id)!;
    expect(man, 'archer spawned from stage.returns without hideId').toBeDefined();
    expect(off(man.pos, d.top), 'starts on top of wall, never on post').toBeLessThan(0.2);
    // Mid-drop (~1.15 s): airborne in jump pose, accelerating down the wall (~30% of drop)
    for (let n = 0; n < Math.round(1.15 / FIXED_DT); n++) p.step();
    const vMid = man.view();
    garden.pose(vMid);
    expect([vMid.anim, vMid.grounded], 'airborne drop pose mid-wall').toEqual(['jump', false]);
    expect(man.pos.y, 'descending between top and foot').toBeLessThan(d.top.y - 0.5);
    expect(man.pos.y, 'not yet on ground at 1.15 s').toBeGreaterThan(d.foot.y + 0.5);
    // At 1.85 s (just past DROP_S = 1.8 s): reached landing foot, now running to post
    for (let n = 0; n < Math.round(0.7 / FIXED_DT); n++) p.step();
    expect(Math.abs(man.pos.y - d.foot.y), 'landed at foot by ~1.85 s').toBeLessThan(1.5);
    // Still zero warnings while en route; reaches post cleanly
    expect(p.warned.slice(warnedBefore).filter((id) => id === archer.id), 'does not shoot before reaching post').toEqual([]);
    p.until(() => off(man.pos, archer.to) < 0.25, 8, 'reaches her post');
  }, T);

  it('winter second ronin (3115) receives gardenLeader winterAsh and hpMul 1.5 from GardenCome (Garrison c5af6431)', () => {
    const p = page({ v: 1, level: 'journey', seed: 1, shrine: null, shrines: [], pose: null, time: 10, kills: 0, deaths: 0, bosses: 0, beaten: [], rung: [], abilities: [], killed: [], counted: [], spent: [], savedAt: 0, gardenSeasons: 3 });
    p.go(p.foot);
    p.until(() => !!p.enemy(3115), 2, 'second ronin 3115 arrives in winter');
    const r2 = p.enemy(3115)!;
    expect(r2.view().gardenLeader).toBe('winterAsh');
    expect(r2.maxHp()).toBeGreaterThanOrEqual(Math.round(p.enemy(3080)!.maxHp() * 0.9));
  }, T);

  it('the summer tower is no resting place during spring: battles.away() within 1.5 s, fight resets by 10.5 s, no heal (Lead)', () => {
    const [tx, tz] = P.tower.platforms[2].at, BANDITS = C[1].door.filter((id) => id !== LIEUTENANT), p = page(), { sim, player, garden, battles } = p;
    p.go(p.foot); p.until(() => garden.entrance.active, 0.5, 'begins'); p.until(() => !garden.entrance.active, 12, 'ends');
    p.go({ x: 31, y: sim.physics.groundHeight(31, 870, 82).y, z: 870 }); for (let n = 0; n < 3 / FIXED_DT; n++) p.step();
    const fallen = BANDITS.slice(0, 3); p.until(() => { for (const id of p.living(fallen)) p.strike(id); return !p.living(fallen).length; }, 30, 'they fall');
    player.health.hp = Math.floor(player.maxHp() / 2); const before = player.hp();
    p.go({ x: tx, y: sim.physics.groundHeight(tx, tz, 95).y + 0.02, z: tz }); const t0 = sim.time; let sign = -1, over = -1;
    while (sim.time < t0 + 12) { p.step(); const t = sim.time - t0; if (sign < 0 && battles.away()) sign = t; if (over < 0 && p.state() !== 'fighting') over = t; }
    p.go({ x: 31, y: sim.physics.groundHeight(31, 857, 82).y, z: 857 }); for (let n = 0; n < 6 / FIXED_DT; n++) p.step();
    expect(sign, 'away sign within 1.5 s').toBeGreaterThanOrEqual(0);
    expect(sign, 'away sign within 1.5 s').toBeLessThan(1.5);
    expect(over, 'fight resets by 10.5 s').toBeGreaterThanOrEqual(0);
    expect(over, 'fight resets by 10.5 s').toBeLessThan(10.5);
    expect(player.hp(), 'not healed by leaving').toBeLessThanOrEqual(before);
  }, T);

  it('spring won with archers alive: none warns after victory and none is left 15 s later (Lead)', () => {
    const p = page(), { garden } = p;
    const ARCHERS: readonly number[] = C[1].posted;
    p.go(p.foot); p.until(() => garden.entrance.active, 0.5, 'begins'); p.until(() => !garden.entrance.active, 12, 'ends');
    // Call Butcher with a star hit (1 dmg) so all posted archers stay alive, then fell Butcher + Lieutenant to win Spring
    for (let n = 0; n < 2 / FIXED_DT; n++) p.step();
    p.strike(BERSERKER, 1);
    p.until(() => garden.entrance.active, 2, 'Butcher called by hit');
    p.until(() => !garden.entrance.active, 6, 'Butcher leap ends');
    p.fell([BERSERKER]);
    p.until(() => !!p.enemy(LIEUTENANT), 8, 'Lieutenant arrives');
    p.fell([LIEUTENANT]);
    p.until(() => garden.wonSeasons >= 1, 3, 'Spring won');
    expect(p.living(ARCHERS).length, 'archers still alive at victory').toBeGreaterThan(0);
    const warnedAtWin = p.warned.length;
    for (let n = 0; n < 15 / FIXED_DT; n++) p.step();
    const archerWarns = p.warned.slice(warnedAtWin).filter((w) => ARCHERS.includes(w));
    expect(archerWarns, 'no archer warns after Spring is won').toEqual([]);
    expect(p.living(ARCHERS), 'no archer left 15 s after victory').toEqual([]);
  }, T);

  it('autumn pagoda: shut in spring/summer/winter, opens in autumn, solids match picture every step, and after autumn win waits while player is inside then closes in 1.2 s (Garrison 45caba5c)', () => {
    const p0 = page();
    expect(p0.garden.pagodaOpen, 'shut in spring').toBe(false);
    const pSolids = (q: ReturnType<typeof page>): number => {
      const tags = new Set([q.stage.pagoda.tag, q.stage.pagoda.shutters.tag]);
      return q.sim.physics.dynamicSolids().filter((s) => s.tag && tags.has(s.tag)).length;
    };
    const total = p0.setup.pagodaSolids.length;
    expect(total, 'door leaves + balcony shutters lifted').toBeGreaterThan(2);
    expect(pSolids(p0), 'all pagoda solids present when shut').toBe(total);
    // Load at Autumn (wonSeasons === 2): open immediately in picture and world
    const p = page(emptySave({ gardenSeasons: 2 })), { garden, stage, sim } = p;
    expect([garden.pagodaOpen, pSolids(p)], 'open on autumn load').toEqual([true, 0]);
    const check = (): void => {
      expect(pSolids(p), `solids match picture (${String(garden.pagodaOpen)})`).toBe(garden.pagodaOpen === false ? total : 0);
    };
    p.watch.push(check);
    // Start Autumn, move player inside the pagoda, then win Autumn -> stays open while he is inside!
    p.go(p.foot);
    p.until(() => garden.entrance.active, 0.5, 'autumn opens');
    p.until(() => !garden.entrance.active, 12, 'autumn entrance ends');
    const insidePos = boxCenter(stage.pagoda.places[0]);
    p.go({ x: insidePos.x, y: stage.pagoda.places[0].min.y + 0.1, z: insidePos.z });
    garden.onStep({ actWon: [{ groupId: G, act: 3 }], arrivals: [], entrance: [], waves: [], reset: [], won: [] }, sim.context(emptyInput(), FIXED_DT));
    for (let n = 0; n < Math.round(2 / FIXED_DT); n++) p.step();
    expect([garden.pagodaOpen, pSolids(p)], 'stays open while player is inside after win').toEqual([true, 0]);
    // Step outside -> begins closing (still 0 solids during 1.2 s closing!)
    p.go(p.foot);
    p.step();
    expect([garden.pagodaOpen, pSolids(p)], 'closing with 0 solids').toEqual(['closing', 0]);
    // Step back inside mid-close -> re-opens immediately!
    for (let n = 0; n < Math.round(0.5 / FIXED_DT); n++) p.step();
    p.go({ x: insidePos.x, y: stage.pagoda.places[0].min.y + 0.1, z: insidePos.z });
    p.step();
    expect([garden.pagodaOpen, pSolids(p)], 're-opens when player steps back in').toEqual([true, 0]);
    // Step out again and wait 1.3 s -> seated shut with all door + shutter solids restored
    p.go(p.foot);
    p.until(() => garden.pagodaOpen === false, 2, 'seats shut in 1.2 s once player is out');
    expect(pSolids(p), 'all pagoda solids restored when shut').toBe(total);
  }, T);
});
