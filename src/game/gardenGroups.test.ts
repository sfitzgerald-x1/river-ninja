// The garden's battle in four seasons in the game's own hands (gardenGroups.ts), on the finished level (seed 1): the real level, player, enemies, runner and gates, wired and stepped in main.ts's
// order. Spring from its opening over the Butcher's leap to the save; a load after it, at the seal before summer; a death in summer, which leaves spring won, and one in spring, which takes it all back.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { BarredGates, LIFT_CLEAR_S } from '../core/barredGates';
import { GateKeepers } from './gateKeepers';
import type { Actor, EnemySpawn, InputState, Level, ProjectileView, SimContext } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { GateController } from '../core/gates';
import { emptyInput } from '../core/input';
import { boxCenter, forwardFromYaw, Rng, yawOf, type Box3, type Vec3 } from '../core/math';
import { Sim } from '../core/sim';
import { forgetSquads, prepareNav, squadFor, isNinja, NinjaActor } from '../mechanics/enemies';
import { isArcher } from '../mechanics/archer';
import { ARCHER, COMBAT } from '../mechanics/shared/tuning';
import { createShuriken } from '../mechanics/combat/shuriken';
import { isUnawareForAssassination } from '../mechanics/shared/perception';
import { navFor, supportAt } from '../mechanics/enemies/nav';
import { GARDEN } from '../mechanics/enemies/battle';
import { tideFan } from '../mechanics/enemies/tideFan';
import { edgeBetween, feetOfThrow, arrivedInAct, onBridgeTogether, THROW_CHEST_Y, hitCrossesEdge } from '../mechanics/shared/battle';
import { forgetWhites } from '../mechanics/phantom';
import { isWisp } from '../mechanics/wisp';
import type { Player } from '../mechanics/player';
import { wholeOnScreen } from '../mechanics/sorcerer/spells';
import { standsBy } from '../mechanics/shared/battle';
import { deliverHit, makeHit } from '../mechanics/shared/damage';
import { buildJourney } from '../world/ascent/journey';
import { COURT_GATE } from '../world/journey/palace/courtKeepers';
import { doorPlaces } from '../world/journey/palace/gardenDoors';
import { GARDEN_COMPANY as C, GARDEN_GATE_HELD, GARDEN_GROUP as G, GARDEN_GROUPS_ON, placeGardenGroups, seasonOfGroups } from '../world/journey/palace/gardenGroups';
import { GARDEN_PLAN as P } from '../world/journey/palace/gardenPlan';
import { AUTUMN_IDS, SPRING_IDS, SPRING_TIDES } from '../world/journey/palace/gardenWaves';
import { palaceLift } from '../world/journey/palace/graph';
import { HALL_FIRST_ON } from '../world/journey/palace/hallIsFirst';
import { TEMPLE_COURT_ON } from '../world/journey/palace/templeCourt';
import { TEMPLE_COURT_GROUND_ON } from '../world/palaceGround';
import { HeartBattles } from './battles';
import { KEEPER_HEAL_PIPS } from './gardenGroups';
import { createGardenGroupsBattle, prepareGardenGroupDoors, type DoorState, type GardenGroupsBattle, type Season } from './gardenGroups';
import { openingFromPlan } from './gardenOpening';
import { GARDEN_SEAL_XZ, gardenResumePose, type GardenSeason } from './gardenSeasonSave';
import mainText from './main.ts?raw';
import { components } from './registry';
import { driveRoute } from '../poc/world/routeDriver';
import { dropInFlightProjectiles, previousShrinePos, resolveResumePose, resumePlayer, resumePoint } from './resume';
import { SAVE_VERSION, applySaveToLevel, fortGroups, parseSave, serializeSave, type RunSave } from './runSave';
import { pointOf, resetWorld } from './worldReset';

const T = 600_000;
const KEY = { level: 'journey', seed: 1 };
const BERSERKER = C[1].keepers[0], LIEUTENANT = 3098, SAMURAI = C[2].keepers[0];
const SPRING: readonly number[] = [...C[1].keepers, ...C[1].door, ...C[1].posted];
const ARMS: readonly number[] = [3120, 3121];
const LEAP = 'garden-berserker';
/** three of the bandits stand on the walk from the start; three bandits + three reds storm out of the gate; three archers nearest the gate come later over the wall */
const WALK: readonly number[] = [3120, 3121, 3122], STORM: readonly number[] = [3094, 3095, 3096], STORM_REDS: readonly number[] = [...SPRING_IDS.storm];
const LATE_BOWS: readonly number[] = [3129], OPEN_BOWS: readonly number[] = C[1].posted.filter((id) => !LATE_BOWS.includes(id));
/** so many of the eighteen, and he is called */
const TWELVE: readonly number[] = [...OPEN_BOWS, ...WALK, ...STORM_REDS];
const TIDES: readonly (readonly number[])[] = SPRING_TIDES.map((t) => [...t.reds, t.fourth]), STORM_WHITE = SPRING_TIDES[0].fourth;
/** of the first crowd, who only follows as there is room: three bandits, then the three archers over the wall */
const FOLLOW: readonly number[] = [3097, 3123, 3124, ...LATE_BOWS];
const LATER: readonly number[] = [LIEUTENANT, STORM_WHITE, ...TIDES.slice(1).flat()];
/** ... and who comes back for the first crowd: 3132 to 3149 */
const EVERYBODY: readonly number[] = [...SPRING, ...STORM_REDS, ...LATER, ...Array.from({ length: 18 }, (_, i) => 3132 + i).filter((id) => ![3135, 3136, 3138, 3139].includes(id))]; // (nobody comes back for the four who are left out, OFF_THE_WALK)
const hits = (a: Box3, b: Box3): boolean => a.min.x < b.max.x && a.max.x > b.min.x && a.min.y < b.max.y && a.max.y > b.min.y && a.min.z < b.max.z && a.max.z > b.min.z;
const off = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const emptySave = (more: Partial<RunSave> = {}): RunSave => ({
  v: SAVE_VERSION, ...KEY, shrine: 23, shrines: [23], pose: null, time: 900, kills: 30, deaths: 0, bosses: 0, beaten: [], rung: [], abilities: [], killed: [], counted: [], spent: [], savedAt: 0, ...more,
});

it('ships switched on', () => {
  expect(GARDEN_GROUPS_ON.on).toBe(true);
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
  function page(save: RunSave | null = null, seen?: string[]) {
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
    const barred = new BarredGates(sim, { ...(save ? { opened: save.opened ?? [] } : {}), held: () => (battles.held.won.has(G) ? [] : GARDEN_GATE_HELD), staysOpen: [COURT_GATE.id] });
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
      sim, setup, battles, spawn, seen, wonSeasons: save?.gardenSeasons ?? 0,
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
    const step = (eye?: Vec3, jump = false, forward = false): void => {
      oneStep(eye, jump, forward);
      for (const look of watch) look();
    };
    const oneStep = (eye?: Vec3, jump = false, forward = false): void => {
      const raw = looking();
      if (forward) {
        raw.move.y = 1;
        if (!player.motor.grounded) raw.down.jump = true;
      }
      if (jump) raw.pressed.jump = raw.down.jump = true;
      if (eye) raw.cameraPos = eye;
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
    return { picture: (): SimContext => sim.context(looking(), FIXED_DT), level, sim, stage, setup, barred, battles, garden, player, came, told, seasons, hpAtSave, heals, warned, foot, outside, watch, step, until, enemy, living, strike, fell, go, callButcher, leaves, inDoor, enemyInDoor, leavesAsSeen, state, die };
  }

  it('tide entrance: the filmed sixteen, fan on hand-back, white before the six followers', () => {
    const p = page(), a = p.level.battles![0].acts![0], reds = [3283, 3284, 3285];
    p.go(p.foot);
    p.until(() => p.garden.entrance.active, 1, 'spring opens');
    const all = [3081, ...a.company!, ...reds, 3352];
    expect(p.living(all)).toEqual([3081, ...a.company!.slice(0, 12), ...reds]);
    for (const id of reds) expect(tideFan(p.enemy(id)!)).toBeUndefined();
    p.until(() => !p.garden.entrance.active, 8, 'spring returns control');
    p.step();
    for (const id of reds) expect(tideFan(p.enemy(id)!)?.until).toBeCloseTo(p.sim.time + 1.5, 1);
    p.fell([reds[0]]);
    p.until(() => !!p.enemy(3352), 1, 'opening fourth');
    expect(p.living(a.company!.slice(12))).toEqual([]);
    expect(p.living(all)).toHaveLength(16);
    const white = p.enemy(3352)!;
    expect(tideFan(white)).toBeUndefined();
    p.until(() => !!tideFan(white), 5, 'white starts fanning');
    expect(p.inDoor(1, white, 0)).toBe(false);
    expect(tideFan(white)!.until).toBeCloseTo(p.sim.time + 1.5, 1);
  }, T);

  it.each(['won', 'reset', 'rewind'])('wall tide: %s while crouching releases all four', how => {
    const p = page(), ids = [3160, 3161, 3162, 3356], handed: number[] = [], landed: number[] = [];
    const ctx = () => p.sim.context(emptyInput(), FIXED_DT), out = { reset: [], won: [] };
    p.sim.events.on('land', e => { if (ids.includes(e.id)) landed.push(e.id); });
    p.garden.onStep({ ...out, arrivals: [{ groupId: G, act: 1, ids, hideId: 'spring-wall-2', tide: { opening: false, handBack: id => handed.push(id) } }] }, ctx());
    for (let i = 0; i < 60; i++) p.garden.onStep(out, ctx());
    expect(p.living(ids)).toEqual(ids);
    if (how === 'won') {
      p.garden.onStep({ ...out, actWon: [{ groupId: G, act: 1 }], breakOff: [{ groupId: G, ids }] }, ctx());
      for (let i = 0; i < 900; i++) p.garden.onStep(out, ctx());
      expect(landed.sort()).toEqual(ids);
    } else if (how === 'reset') p.garden.onReset(G);
    else p.garden.rewind();
    expect(handed.sort()).toEqual(ids);
    expect(p.living(ids)).toEqual([]);
    expect(p.warned.filter(id => ids.includes(id))).toEqual([]);
  }, T);

  const atWallSign = (atFoot = false) => {
    const p = page(), group = [3160, 3161, 3162, 3356], lands: number[] = [];
    let sign = '', start = -1;
    p.sim.events.on('land', e => { if (group.includes(e.id)) lands.push(e.id); });
    p.sim.events.on('hidingSign', e => { if (e.sign === 'wall') { sign = e.hideId; start = p.sim.time; } });
    p.go(p.foot);
    p.until(() => p.garden.entrance.active, 1, 'spring opens');
    p.until(() => !p.garden.entrance.active, 8, 'spring returns control');
    p.fell([3283, 3284, 3285]);
    p.until(() => !!p.enemy(3352), 1, 'the white follows');
    if (atFoot) p.go(p.stage.hides.find(h => h.id === 'spring-wall-2')!.by![0]);
    p.fell([3094, 3095, 3096, 3122]);
    p.until(() => !!sign, 2, 'the wall signs');
    const h = p.stage.hides.find(h => h.id === sign)!;
    expect(p.living(group)).toEqual(group);
    return { p, group, lands, h, start };
  };

  it('wall tide: the other coping when he stands at the foot of wall two', () => {
    expect(atWallSign(true).h.id).toBe('spring-wall-1');
  }, T);

  it.each(['real', 'clear'])('wall tide: alert bow 3356 cannot draw on the coping or in the drop (%s line)', line => {
    const { p, lands } = atWallSign(), { sim, player } = p;
    const bow = p.enemy(3356)!;
    if (!isArcher(bow)) throw new Error('missing wall archer');
    const x = 86, z = 871;
    p.go({ x, y: sim.physics.groundHeight(x, z, p.foot.y + 2).y, z });
    // During the rise the lip itself can hide him. Also grant her an unobstructed line
    // for the entire sign, without changing the ground, combat, or anybody else's eyes.
    const sight = sim.physics.lineOfSight.bind(sim.physics);
    if (line === 'clear') vi.spyOn(sim.physics, 'lineOfSight').mockImplementation((a, b, skip) =>
      Math.hypot(a.x - bow.pos.x, a.z - bow.pos.z) < 1 && Math.abs(a.y - bow.pos.y) < 2
        ? true : sight(a, b, skip));
    bow.notice(sim.context(emptyInput(), FIXED_DT), player.pos, 'group');
    const shots: number[] = [];
    sim.events.on('throw', e => { if (e.ownerId === bow.id) shots.push(e.ownerId); });
    let steps = 0, alert = 0, clear = 0, draws = 0, far = 0;
    while (!tideFan(bow) && steps < 420) {
      const from = { ...bow.pos, y: bow.pos.y + 1.5 }, to = { ...player.pos, y: player.pos.y + 1 };
      far = Math.max(far, Math.hypot(from.x - to.x, from.y - to.y, from.z - to.z));
      if (steps < 180 && sim.physics.lineOfSight(from, to)) clear++;
      if (bow.awareness() === 'alert') alert++;
      if (bow.drawStartedAt() !== null || bow.debug().shot !== 'none') draws++;
      p.step();
      steps++;
    }
    console.log('coping 3356', line, { steps, alert, clear, draws, far, shots });
    if (line === 'clear') expect(clear).toBe(180);
    else expect(clear).toBeGreaterThanOrEqual(146); // at least the whole crouch after her rise
    expect(steps).toBeGreaterThan(180);
    expect(tideFan(bow)).toBeDefined();
    expect(lands).toContain(bow.id);
    expect(far).toBeLessThan(ARCHER.maxRange);
    expect(alert).toBe(steps);
    expect(draws).toBe(0);
    expect(p.warned).not.toContain(bow.id);
    expect(shots).toEqual([]);
  }, T);

  it('wall tide: bodies during the sign, star on the coping, simultaneous drop, one land each and no warning', ({ onTestFinished }) => {
    const follow = vi.spyOn(NinjaActor.prototype, 'followCall');
    onTestFinished(() => { follow.mockRestore(); });
    const { p, group, lands, h, start } = atWallSign();
    p.until(() => p.sim.time - start > 1, 2, 'climbed over');
    for (const id of group) expect(p.enemy(id)!.pos.y).toBeCloseTo(h.at.y, 2);
    p.until(() => p.sim.time - start >= 2.98, 3, 'three second sign');
    expect(follow).not.toHaveBeenCalled();
    expect(group.map(id => p.enemy(id)!.awareness())).toEqual(['unaware', 'unaware', 'unaware', 'alert']);
    const victim = p.enemy(group[0])!;
    deliverHit(p.sim.context(emptyInput(), FIXED_DT), victim, makeHit(p.player, victim, { kind: 'shuriken', damage: 999, knockback: 0, heavy: true }));
    expect(victim.alive()).toBe(false);
    for (const id of group.slice(1)) expect(p.enemy(id)!.pos.y).toBeCloseTo(h.at.y, 2);
    p.until(() => p.sim.time - start > 4, 2, 'simultaneous drop');
    for (const id of group.slice(1)) expect(p.enemy(id)!.pos.y).toBeLessThan(h.at.y - 1);
    p.until(() => lands.length >= 3, 2, 'feet touch');
    expect(p.warned.filter(id => group.includes(id))).toEqual([]);
    p.until(() => group.slice(1).every(id => tideFan(p.enemy(id)!)), 2, 'all handed back');
    expect(lands.sort()).toEqual(group.slice(1));
    const red = p.enemy(group[1])!;
    expect((red as Actor & { ledDrop: boolean }).ledDrop).toBe(false);
    red.pos.y += 2;
    red.vel.y = -2;
    p.until(() => lands.filter(id => id === red.id).length === 2, 2, 'ordinary land restored');
    p.fell(p.level.battles![0].acts![0].company!);
    p.fell(group.slice(1));
    p.until(() => !!p.enemy(3163), 5, 'the one killed above also counted');
  }, T);

  it.each(['door', 'bridge'])('autumn tide: the same four alert cues via %s; no offence or turn on the way', way => {
    const p = page(emptySave({ gardenSeasons: 2 })), { sim, garden } = p;
    const [gate, shore, ids] = p.level.battles![0].acts![2].tides!.of;
    p.go(p.foot);
    p.until(() => garden.entrance.active, 3, 'opens');
    p.until(() => !garden.entrance.active, 10, 'cut');
    p.go({ x: 18, y: p.foot.y, z: 848 });
    p.step({ x: 18, y: p.foot.y + 2.5, z: 842 });
    const cues: string[] = [], offence: number[] = [];
    sim.events.on('awareness', e => { if (ids.includes(e.enemyId)) cues.push(`${e.enemyId}:${e.level}:${e.reason}`); });
    sim.events.on('swipe', e => offence.push(e.ownerId));
    sim.events.on('hit', e => offence.push(e.attackerId));
    sim.events.on('throw', e => offence.push(e.ownerId));
    const follow = vi.spyOn(NinjaActor.prototype, 'followCall');
    const turn = squadFor(sim.physics, G).turn!;
    const ask = vi.spyOn(turn, 'ask'), begin = vi.spyOn(turn, 'begin');
    p.fell([...gate, ...shore]);
    if (way === 'door') {
      // Stand by the pines at the sign, then return to the same lawn position.
      p.go(p.stage.hides.find(h => h.id === 'autumn-bridge')!.at);
      p.step();
      p.go({ x: 18, y: p.foot.y, z: 848 });
    }
    p.until(() => !!p.enemy(ids[0]), 5, 'third tide');
    expect(p.enemy(ids[0])!.pos.z > 885).toBe(way === 'bridge');
    expect(follow.mock.calls.length).toBe(way === 'bridge' ? 3 : 0);
    if (way === 'bridge') {
      const reds = ids.map(id => p.enemy(id)!).filter(isNinja);
      const observed = new Map<number, number>(), closed = new Set<number>();
      const start = new Map<number, number>();
      const track = () => {
        for (const a of reds) {
          const fan = tideFan(a);
          if (!fan || sim.time > fan.until) continue;
          const d = Math.hypot(a.pos.x - p.player.pos.x, a.pos.z - p.player.pos.z);
          const debug = a.debug();
          if (!observed.has(a.id) && debug.seen) observed.set(a.id, 1.5 + sim.time - fan.until);
          if (debug.role === 'chase' && d < start.get(a.id)! - 1) closed.add(a.id);
        }
      };
      p.watch.push(track);
      const counts = ids.map(id => ({ id, steps: 0, alert: 0, unawareForKill: 0, canAssassinate: 0 }));
      for (let n = 0; n < 420 && ids.some(id => !tideFan(p.enemy(id)!)); n++) {
        for (const row of counts) {
          const a = p.enemy(row.id)!;
          if (tideFan(a)) continue;
          start.set(a.id, Math.hypot(a.pos.x - p.player.pos.x, a.pos.z - p.player.pos.z));
          row.steps++;
          if (a.awareness() === 'alert') row.alert++;
          if (isUnawareForAssassination(a.awareness())) row.unawareForKill++;
          if (a.canBeAssassinatedBy?.(p.player)) row.canAssassinate++;
        }
        p.step();
      }
      console.log('bridge approach', JSON.stringify(counts), 'cues', cues.join(','));
      for (const row of counts) {
        expect(tideFan(p.enemy(row.id)!)).toBeDefined();
        expect(row.steps).toBeGreaterThan(200);
        expect(row.alert).toBe(row.steps);
        expect(row.unawareForKill + row.canAssassinate).toBe(0);
      }
      expect([...offence, ...p.warned, ...ask.mock.calls.map(([id]) => id), ...begin.mock.calls.map(([id]) => id)].filter(id => ids.includes(id))).toEqual([]);
      for (let i = 0; i < 90; i++) p.step();
      console.log('after crossing: seen within fan', [...observed], 'closed by 1m', [...closed]);
      expect(observed.size).toBe(3);
      expect(closed.size).toBe(3);
    } else {
      p.until(() => ids.every(id => p.enemy(id)!.awareness() === 'alert'), 5, 'ordinary four alert');
      expect(follow).not.toHaveBeenCalled();
      console.log('ordinary approach cues', cues.join(','));
    }
    ask.mockRestore();
    begin.mockRestore();
    follow.mockRestore();
    expect(cues.sort()).toEqual(ids.map(id => `${id}:alert:group`).sort());
  }, T);

  it.each(['wait', 'foot', 'meet', 'die', 'bank', 'bank-low', 'ice', 'jump', 'idle', 'again', 'hops', 'exit', 'blocked', 'side', 'white', 'star', 'run', 'answer', 'crowded', 'occupied', 'strip', 'off', 'far', 'faded'] as const)('autumn tide: camera spots at cut, silent bridge crossing, %s', which => {
    const p = page(emptySave({ gardenSeasons: 2 }), which === 'foot' ? ['garden-sorceress'] : []), { sim, garden } = p;
    const [gate, shore, bridge] = p.level.battles![0].acts![2].tides!.of;
    const camera = { x: 22, y: p.foot.y + 2, z: 845 };
    p.go(p.foot);
    p.until(() => garden.entrance.active, 3, 'autumn opens');
    const lens = { position: camera, target: { ...p.player.pos, y: p.foot.y + 1.5 }, yaw: 0 };
    garden.entrance.applyCamera(lens, sim.physics, p.level.bounds);
    for (let i = 0; i < 170; i++) p.step();
    expect(p.living(shore)).toEqual([]);
    if (which === 'foot') expect(garden.entrance.requestSkip()).toBe(true);
    else p.until(() => !garden.entrance.active, 6, 'cut');
    const cut = garden.entrance.returnEye!;
    garden.entrance.applyCamera(lens, sim.physics, p.level.bounds);
    expect(lens.position).toEqual(cut);
    expect(p.living([...gate, ...shore])).toHaveLength(8);
    const trunk = p.stage.hides.find(h => h.id === 'autumn-shore')!.cover!.trunks[0];
    // Keep the caster silent; the autonomous wisps still press in the crowded case.
    if (which === 'answer' || which === 'crowded' || which === 'exit') squadFor(sim.physics, G).turn!.hold(3084, Infinity);
    const dx = trunk.x - cut.x, dz = trunk.z - cut.z;
    expect(p.enemy(shore[0])!.pos.x).toBeCloseTo(trunk.x + 0.8 * dx / Math.hypot(dx, dz), 5);
    p.step(lens.position);
    console.log('cut and first step', which, cut, p.player.camera()?.pos);
    expect(p.player.camera()?.pos).toEqual(cut);
    const exit = p.stage.hides.find(h => h.id === 'autumn-bridge')!.exit;
    // (by the gate: the third tide is the gate's own, and takes the bridge only while he is near it)
    p.go({ x: 18, y: p.foot.y, z: 848 });
    p.step({ x: 18, y: p.foot.y + 2.5, z: 842 });
    expect(tideFan(p.enemy(shore[0])!)).toBeDefined();
    p.fell([...gate, ...shore]);
    p.until(() => !!p.enemy(bridge[0]), 5, 'bridge appears');
    const leader = p.enemy(bridge[0])!;
    expect(leader.pos.z).toBeGreaterThan(885);
    if (which === 'exit' || which === 'blocked') p.go(exit);
    const released = new Set<number>();
    p.watch.push(() => {
      for (const id of bridge) {
        const member = p.enemy(id);
        if (!member || member.hp() <= 0 || released.has(id) || !(arrivedInAct(sim.physics, member) || tideFan(member))) continue;
        released.add(id);
        const { x, z } = member.pos;
        const margin = tideFan(member) ? 0 : p.level.battles![0].strip!;
        expect(p.stage.grounds[3].some(b => x >= b.min.x - margin && x <= b.max.x + margin && z >= b.min.z - margin && z <= b.max.z + margin),
          `handed back ${id} at ${x}, ${z}`).toBe(true);
      }
    });
    const start = sim.time;
    let gap = 0, samples = 0;
    const feet = (): void => {
      for (const id of bridge) {
        const a = p.enemy(id);
        if (!a?.alive() || a.pos.z > 884.5 || a.pos.z < 862) continue;
        const { x, y, z } = a.pos;
        gap = Math.max(gap, Math.abs(y - sim.physics.groundHeight(x, z, p.foot.y + 2).y));
        samples++;
      }
    };
    p.until(() => { feet(); return leader.pos.z < 878; }, 6, 'on the bridge');
    expect(tideFan(leader)).toBeUndefined();
    expect(p.warned.filter(id => bridge.includes(id))).toEqual([]);
    const deck = { x: 5, z: 875, y: sim.physics.groundHeight(5, 875, p.foot.y + 4).y };
    // The new abutment fills the old wedge at z 868. The ice remains open under the arch at z 869.5..877.
    const ice = { x: 6, z: 872, y: sim.physics.groundHeight(6, 872, p.foot.y - 0.1).y };
    const marked = () => bridge.some(id => onBridgeTogether(sim.physics, { id, pos: deck }, deck));
    if (which === 'star') {
      // Launch along the deck from the lawn at the approaching red. No auto-aim.
      p.go({ x: leader.pos.x, z: 859, y: p.foot.y });
      const ctx = sim.context(emptyInput(), FIXED_DT), hp = leader.hp();
      const pos = { ...p.player.pos, y: p.player.pos.y + THROW_CHEST_Y };
      const vy = 3.2;
      const turned = hitCrossesEdge(ctx, leader, p.player.id, pos);
      const launched = sim.time;
      sim.events.on('hit', h => {
        if (h.attackerId !== p.player.id || h.kind !== 'shuriken') return;
        const hitCtx = sim.context(emptyInput(), FIXED_DT);
        console.log('FLIGHT', JSON.stringify({ launched, time: sim.time, pos, feet: feetOfThrow(pos), red: leader.pos, hit: h,
          edge: edgeBetween(hitCtx, leader, { id: p.player.id, pos: feetOfThrow(pos) }),
          turned: hitCrossesEdge(hitCtx, leader, p.player.id, pos), marked: marked(), player: p.player.pos }));
      });
      const spec = {
        ownerId: p.player.id, faction: 'player', pos, hitKind: 'shuriken',
        vel: { x: 0, y: vy, z: Math.sqrt(COMBAT.shurikenSpeed ** 2 - vy ** 2) },
        damage: COMBAT.shurikenDamage, poiseDamage: COMBAT.shurikenPoise, life: COMBAT.throwLife, drops: true,
      } as const;
      ctx.spawnProjectile(createShuriken(ctx, spec));
      for (let i = 0; i < 40 && hp === leader.hp(); i++) p.step();
      console.log('live star from lawn', pos, 'to', leader.id, leader.pos, 'turned', turned, 'damage', hp - leader.hp());
      expect(leader.pos.z).toBeGreaterThan(867);
      expect(turned).toBe(false);
      expect(leader.hp()).toBeLessThan(hp);
      return;
    }
    if (which === 'white') {
      const white = p.enemy(bridge[3])!;
      p.go(deck);
      p.until(marked, 1, 'met with the white');
      let faded = 0;
      for (let i = 0; i < 120; i++) {
        p.step();
        expect(white.hp()).toBeGreaterThan(0);
        if (!white.alive()) faded++;
        expect(arrivedInAct(sim.physics, white)).toBe(false);
        expect(onBridgeTogether(sim.physics, { id: white.id, pos: deck }, deck)).toBe(true);
      }
      expect(faded).toBeGreaterThan(0);
      p.go({ x: 18, y: p.foot.y, z: 848 });
      p.until(() => released.size === 4, 7, 'white and reds all finish on the lawn');
      console.log('live white faded ticks', faded, 'four handed back on lawn', [...released]);
      return;
    }
    if (which === 'faded') {
      const white = p.enemy(bridge[3])!;
      p.go(deck);
      p.until(marked, 1, 'meet on bridge');
      p.until(() => !white.alive() && white.hp() > 0, 2, 'white vanished');
      // The last metres coincide with the real vanish. No body to hand back yet.
      const spot = { x: 6, z: 866, y: sim.physics.groundHeight(6, 866, deck.y + 1).y };
      // Feed the shell this frame of the vanish, before the portal can move him.
      Object.assign(white.pos, spot);
      p.go({ ...spot, x: 4 });
      const update = vi.spyOn(white, 'update').mockImplementationOnce(() => {});
      p.step();
      update.mockRestore();
      expect(white.alive()).toBe(false);
      expect(arrivedInAct(sim.physics, white)).toBe(false);
      expect(tideFan(white)).toBeUndefined();
      p.go({ x: 18, y: p.foot.y, z: 848 });
      p.until(() => released.has(white.id), 7, 'the white finishes after returning');
      expect(white.alive()).toBe(true);
      return;
    }
    if (which === 'far') {
      p.go({ x: exit.x + 12, y: exit.y, z: exit.z - 16 }); // 20 m away on the lawn
      const lawn = new Map<number, number>();
      p.watch.push(() => {
        for (const id of bridge) if (p.enemy(id)!.pos.z <= 863 && !released.has(id))
          lawn.set(id, (lawn.get(id) ?? 0) + 1);
      });
      p.until(() => released.size === 4, 6, 'all four fan as before');
      console.log('20 m away: ticks led on lawn', [...lawn]);
      for (const id of bridge) {
        expect(tideFan(p.enemy(id)!)).toBeDefined();
        expect(lawn.get(id)).toBeGreaterThanOrEqual(16);
        expect(lawn.get(id)).toBeLessThanOrEqual(18);
      }
      return;
    }
    if (which === 'off') {
      p.go({ ...deck, x: 6.2 }, Math.PI / 2);
      p.until(marked, 1, 'met before jumping sideways');
      p.step(undefined, true, true);
      expect(p.player.motor.grounded).toBe(false);
      const start = sim.time;
      for (let n = 0; n < 80 && p.player.pos.y >= deck.y - 0.1; n++) p.step(undefined, false, true);
      expect(p.player.pos.x).toBeGreaterThan(7);
      expect(p.player.pos.y).toBeLessThan(deck.y);
      expect(marked()).toBe(false);
      expect(sim.time - start).toBeLessThan(1.5);
      p.until(() => p.player.motor.grounded, 1, 'land on ice');
      expect(p.player.pos.y).toBeLessThan(p.foot.y);
      expect(marked()).toBe(false);
      return;
    }
    if (which === 'run') {
      p.go({ ...exit, z: 862 });
      let rises = 0, met = false;
      for (let i = 0; i < 100 && p.player.pos.z < 871; i++) {
        p.step(undefined, false, true);
        if (met) expect(marked(), `still met at ${p.player.pos.z}`).toBe(true);
        met ||= marked();
        const { x, y, z } = p.player.pos;
        if (met && p.player.view().grounded && y - sim.physics.groundHeight(x, z, y + 0.1).y > 0.1) rises++;
      }
      expect(rises).toBeGreaterThan(0);
      return;
    }
    if (which === 'answer' || which === 'strip' || which === 'crowded' || which === 'occupied') {
      // Free lane: the ghosts sit out; the white fell to a star. Three reds for three places.
      if (which === 'answer') {
        for (const a of sim.actors) if (a.view().summonedBy === 3084) squadFor(sim.physics, G).turn!.hold(a.id, Infinity);
        const white = p.enemy(bridge[3])!;
        const star = makeHit(p.player, white, { kind: 'shuriken', damage: 999, knockback: 0, heavy: true });
        star.thrownFrom = { ...p.player.pos, y: p.player.pos.y + THROW_CHEST_Y };
        deliverHit(sim.context(emptyInput(), FIXED_DT), white, star);
        expect(white.hp()).toBeLessThanOrEqual(0);
      }
      const edge = 866.8;
      p.until(() => Math.min(...bridge.slice(0, 3).map(id => p.enemy(id)!.pos.z)) <= edge, 5, 'a red reaches the strip');
      const red = bridge.slice(0, 3).map(id => p.enemy(id)!).sort((a, b) => a.pos.z - b.pos.z)[0];
      expect(arrivedInAct(sim.physics, red)).toBe(false);
      const { x, z } = red.pos;
      const at = z - 1.8;
      p.go({ x, z: at, y: sim.physics.groundHeight(x, at, p.foot.y + 2).y });
      const hitAt = sim.time, hp = red.hp();
      const warnings: { id: number; at: number; duration: number }[] = [];
      sim.events.on('enemyTelegraph', e => {
        if (e.duration > 0 && bridge.includes(e.enemyId)) warnings.push({ id: e.enemyId, at: sim.time, duration: e.duration });
      });
      const receive = vi.spyOn(p.player, 'receiveHit');
      if (which !== 'strip') {
        p.strike(red.id, 1);
        expect(red.hp()).toBeLessThan(hp);
      }
      p.step();
      expect(arrivedInAct(sim.physics, red)).toBe(true);
      expect(tideFan(red)).toBeUndefined();
      const tr = squadFor(sim.physics, G).turn!;
      expect(tr.heldBack(red.id, sim.time)).toBe(false);
      if (which === 'occupied' || which === 'crowded') {
        const firstSlot = new Map<number, number>();
        for (let n = 1; n < (which === 'occupied' ? 720 : 120); n++) {
          for (const id of bridge) if (tr.ring(id) === null && !firstSlot.has(id)) firstSlot.set(id, n);
          if (warnings.some(w => which === 'crowded' || w.id === red.id)) break;
          p.step();
        }
        console.log('pressure', which, red.id, [...firstSlot], warnings.map(w => [w.id, w.at - hitAt]));
        if (which === 'crowded') {
          expect(warnings.length).toBeGreaterThan(0);
          expect(tr.ring(warnings[0].id)).toBeNull();
          expect(warnings[0].at - hitAt).toBeLessThanOrEqual(2);
        }
        return;
      }
      if (which === 'answer') {
        const end = vi.spyOn(tr, 'end');
        for (let n = 0; n < 119 && !warnings.some(w => w.id === red.id); n++) p.step();
        console.log('press at two', red.id, tr.current(), tr.heldBack(red.id, sim.time), tr.ring(red.id), warnings, sim.actors.filter(a => a.id >= 10000).map(a => [a.id, a.view().summonedBy]));
        expect(warnings.some(w => w.id === red.id), 'the struck red warns himself').toBe(true);
        const answer = warnings.find(w => w.id === red.id)!;
        p.until(() => warnings.some(w => w.id !== red.id) && receive.mock.calls.some(([hit]) => hit.attackerId === red.id), 8, 'slash reaches him and a second fighter warns');
        const contact = receive.mock.calls.find(([hit]) => hit.attackerId === red.id)![1].time;
        console.log('strip answer', red.id, answer.at - hitAt, 'contact', contact - answer.at, warnings);
        expect(contact - answer.at + 1e-9).toBeGreaterThanOrEqual(answer.duration);
        const over = end.mock.calls.find(([id, t]) => id === red.id && t >= contact)![1];
        const second = warnings.find(w => w.id !== red.id && w.at > answer.at)!;
        console.log('pause after', second.at - over, 'required', p.level.battles![0].gap);
        expect(second.at - over + 1e-9).toBeGreaterThanOrEqual(p.level.battles![0].gap);
        for (const [i, w] of warnings.entries()) if (i && w.id !== warnings[i-1].id)
          expect(w.at - warnings[i-1].at + 1e-9).toBeGreaterThanOrEqual(p.level.battles![0].gap);
      }
      return;
    }
    if (which === 'bank' || which === 'bank-low') {
      const x = 7.4, z = which === 'bank' ? 866 : 866.5, y = sim.physics.groundHeight(x, z).y;
      p.go({ x, y, z });
      p.step();
      expect(p.player.view().grounded).toBe(true);
      expect(p.player.pos.y).toBeLessThan(which === 'bank' ? exit.y : exit.y - 0.1);
      const seen = new Set<number>();
      p.until(() => {
        for (const id of bridge) {
          const a = p.enemy(id)!;
          if (seen.has(id) || a.pos.z > 867) continue;
          const gap = Math.hypot(a.pos.x - p.player.pos.x, a.pos.z - p.player.pos.z);
          if (gap > 6) continue;
          expect(arrivedInAct(sim.physics, a), `${id} still led on strip at ${gap}`).toBe(true);
          expect(tideFan(a)).toBeUndefined();
          seen.add(id);
        }
        return seen.size === 4;
      }, 6, 'each answers on his first close strip step');
      return;
    }
    if (which === 'exit' || which === 'side' || which === 'blocked') {
      if (which === 'side') p.go({ ...exit, x: 11.5 });
      const free = sim.physics.isFree.bind(sim.physics);
      if (which === 'blocked') vi.spyOn(sim.physics, 'isFree').mockImplementation(box =>
        box.max.x > 7.5 && box.min.x < 10 && box.max.z > 858 && box.min.z < 861 ? false : free(box));
      const gaps = new Map<number, number>();
      p.until(() => {
        for (const id of bridge) {
          const a = p.enemy(id)!;
          if (gaps.has(id)) continue;
          const gap = Math.hypot(a.pos.x - p.player.pos.x, a.pos.z - p.player.pos.z);
          if (gap <= 6 && a.pos.z <= 867) expect(arrivedInAct(sim.physics, a), `${id} led at ${gap}`).toBe(true);
          if (arrivedInAct(sim.physics, a)) {
            gaps.set(id, gap);
            if (which === 'blocked') expect(a.pos.z).toBeGreaterThan(863); // before either sideways leg
          }
        }
        return gaps.size === 4;
      }, 7, 'four handed back individually');
      console.log('bridge exit, distance at release', [...gaps]);
      expect(Math.min(...gaps.values())).toBeGreaterThanOrEqual(4);
      const fanned = bridge.filter(id => tideFan(p.enemy(id)!));
      expect(fanned.length).toBe(which === 'side' ? 3 : 0);
      if (which === 'exit') {
        const turn = squadFor(sim.physics, G).turn!;
        const called = new Set<number>();
        sim.events.on('enemyTelegraph', e => {
          if (!bridge.includes(e.enemyId) || e.duration <= 0) return;
          called.add(e.enemyId);
          if (e.kind === 'slash') expect(turn.ring(e.enemyId)).toBeNull();
        });
        // Give them room to fight after the last release.
        p.go({ x: 5, z: 852, y: exit.y });
        for (let i = 0; i < 1500 && called.size < 4; i++) p.step();
        console.log('close four warnings', [...called], 'positions',bridge.map(id=>[id,p.enemy(id)!.pos]));
        expect(called.size).toBe(4);
      }
      return;
    }
    if (which === 'hops') {
      p.go(deck);
      p.until(marked, 1, 'met before jumping');
      p.watch.push(() => expect(marked()).toBe(true));
      for (let n = 0; n < 3; n++) {
        p.step(undefined, true);
        expect(p.player.motor.grounded).toBe(false);
        const target = p.enemy(bridge[n])!, hp = target.hp();
        p.strike(target.id, 1);
        expect(target.hp()).toBeLessThan(hp);
        p.until(() => p.player.motor.grounded, 2, 'lands on the deck');
      }
      return;
    }
    if (which === 'ice' || which === 'jump' || which === 'idle' || which === 'again') {
      if (which !== 'ice') {
        // Let the quiet expire at midspan: inside the strip he would already be free.
        p.go(deck);
        p.until(marked, 2, 'met on deck');
        expect(p.player.view().grounded).toBe(true);
        expect(onBridgeTogether(sim.physics, leader, ice)).toBe(false);
        if (which === 'idle' || which === 'again') {
          // Even with no way to warn or land a hit, the shell cannot keep them here.
          const turn = squadFor(sim.physics, G).turn!;
          for (const id of bridge) turn.hold(id, sim.time + 3);
          for (let i = 0; i < 179; i++) p.step();
          expect(marked()).toBe(true);
          p.step();
          expect(marked()).toBe(false);
          if (which === 'again') {
            p.step();
            expect(marked()).toBe(false);
            const passing = p.enemy(bridge[1])!;
            // He can reach over the boundary from inside the strip while the red
            // is still beyond it. A blow farther up the bridge would be turned.
            p.until(() => passing.pos.z <= 868.6, 3, 'passing the boundary');
            const { x, z } = passing.pos;
            expect(z).toBeGreaterThan(867);
            p.go({ x, z: 866.8, y: sim.physics.groundHeight(x, 866.8, p.foot.y + 2).y });
            p.step();
            expect(marked()).toBe(false);
            expect(Math.hypot(passing.pos.x - p.player.pos.x, passing.pos.z - p.player.pos.z)).toBeLessThan(2);
            const hp = passing.hp();
            p.strike(passing.id, 1);
            expect(passing.hp()).toBeLessThan(hp);
            p.until(marked, 0.2, 'meeting reopened after damage');
            const reopened = sim.time;
            p.until(() => p.warned.some(id => bridge.includes(id)), 3, 'they answer the blow');
            console.log('answer after reopening', p.warned.find(id => bridge.includes(id)), sim.time - reopened);
            expect(marked()).toBe(true);
            return;
          }
        }
      }
      if (which !== 'idle') p.go(ice);
      let near = false;
      p.step();
      p.until(() => {
        expect(marked()).toBe(false);
        if (which === 'ice') {
          expect(p.player.pos.y).toBeLessThan(p.foot.y);
          if (p.player.view().grounded && leader.pos.z <= 867 && Math.hypot(leader.pos.x - p.player.pos.x, leader.pos.z - p.player.pos.z) <= 6) {
            near = true;
            expect(arrivedInAct(sim.physics, leader)).toBe(false); // on the strip, but he is underneath it
          }
        }
        return bridge.every(id => !!tideFan(p.enemy(id)!));
      }, 6, 'all four fan after crossing');
      if (which === 'ice') expect(near).toBe(true);
      expect(p.warned.filter(id => bridge.includes(id))).toEqual([]);
      return;
    }
    const last = p.enemy(bridge[3])!;
    const star = makeHit(p.player, last, { kind: 'shuriken', damage: 999, knockback: 0, heavy: true });
    star.thrownFrom = { ...p.player.pos, y: p.player.pos.y + THROW_CHEST_Y };
    const shot = sim.context(emptyInput(), FIXED_DT);
    const turned = hitCrossesEdge(shot, last, p.player.id, star.thrownFrom);
    const result = deliverHit(shot, last, star);
    if (which === 'wait') console.log('lawn star at midspan', p.player.pos, last.pos, 'turned by edge', turned, 'damage', result.damage);
    expect(last.alive()).toBe(false);
    if (which === 'meet' || which === 'die') {
      p.go({ x: 5, z: 875, y: sim.physics.groundHeight(5, 875, p.foot.y + 4).y });
      p.until(() => p.warned.some(id => bridge.includes(id)), 3, 'engage on bridge');
      expect(leader.pos.z).toBeGreaterThan(863);
      expect(tideFan(leader)).toBeUndefined();
      expect(arrivedInAct(sim.physics, leader)).toBe(false);
      const here = { ...p.player.pos };
      expect(onBridgeTogether(sim.physics, leader, here)).toBe(true);
      if (which === 'die') {
        p.die(p.outside);
        expect(p.living(bridge)).toEqual([]);
        for (const id of bridge) expect(onBridgeTogether(sim.physics, { id, pos: here }, here)).toBe(false);
        return;
      }
      for (let i = 0; i < 120; i++) { p.step(); expect(leader.pos.z).toBeLessThanOrEqual(884.5); }
      p.go({ x: 18, y: p.foot.y, z: 848 });
      p.until(() => bridge.slice(0, 3).every(id => p.enemy(id)!.pos.z <= 863), 7, 'survivors finish crossing');
      expect(onBridgeTogether(sim.physics, { id: leader.id, pos: here }, here)).toBe(false);
    } else {
      if (which === 'foot') {
        p.go({ x: 5, z: 862, y: sim.physics.groundHeight(5, 862, p.foot.y + 4).y });
        p.until(() => leader.pos.z < 866, 4, 'close but still on the lawn');
        expect(tideFan(leader)).toBeUndefined();
        expect(arrivedInAct(sim.physics, leader)).toBe(true);
        expect(marked()).toBe(false);
        return;
      }
      p.until(() => { feet(); return !!tideFan(leader); }, 6, 'fan on the lawn');
      if (which === 'wait') {
        console.log('deck samples, maximum feet gap (m), crossing to fan (s)', samples, gap, sim.time - start);
        expect(samples).toBeGreaterThan(400);
        expect(gap).toBeLessThan(0.001);
        expect(sim.time - start).toBeLessThan(5.5);
      }
      expect(leader.pos.z).toBeLessThanOrEqual(863);
      expect(tideFan(leader)!.until).toBeCloseTo(sim.time + 1.5, 1);
      expect(p.warned.filter(id => bridge.includes(id))).toEqual([]);
      p.fell(bridge.slice(0, 3));
      p.until(() => !!p.enemy(p.level.battles![0].acts![2].tides!.of[3][0]), 5, 'death on the way counted');
    }
  }, T);

  it('spring from its opening to the save: the gate bursts, the Butcher watches and leaps in amid the fight, seven tides come one after the other, the lieutenant and the crowd at his fall, and nobody of it is left after a load', () => {
    const p = page(), { sim, garden, player, stage } = p, butcher = stage.entrances[1][0];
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
    for (const id of LATER) expect([garden.latecomers.has(id), stage.classOf(id)], `${id} comes later`).toEqual([true, id === LIEUTENANT ? 'lieutenant' : SPRING_IDS.whites.includes(id) ? 'phantom' : SPRING_IDS.bows.includes(id) ? 'archer' : 'blade']);

    // THE FOOT OF THE STEPS: spring opens at once in one unbroken 6.10 s sequence (gate bursts, cherry walk + crouch, Butcher leaps & lands with title card; Captain 7b5b3975)
    p.go(p.foot);
    p.until(() => garden.entrance.active, 0.5, 'the opening begins');
    expect([p.told, p.leaves(1), garden.gateOpen]).toEqual([[[1, true]], 0, true]);
    for (const g of [2, 3, 4] as const) expect(p.leaves(g), `door ${g} stays shut`).toBe(p.setup.doorSolids[g].length);
    expect(garden.entrance.current).toMatchObject({ id: LEAP, keeperId: BERSERKER });
    expect(garden.entrance.current!.duration).toBeCloseTo(6.95, 3);
    expect(garden.entrance.current!.shots!.map((s) => Math.round(s.until * 100) / 100)).toEqual([2.35, 3.9, 6.95]);
    expect(garden.entrance.skippable, 'the first time it is watched').toBe(false);
    expect(p.living(OPEN_BOWS), 'the archers who are there at the start (the one nearest the gate comes later, over the wall)').toEqual([...OPEN_BOWS]);
    for (const c of stage.arrivals[1].filter((a) => OPEN_BOWS.includes(a.id) || WALK.includes(a.id))) expect(off(p.enemy(c.id)!.pos, c.to), `${c.id} at the post`).toBeLessThan(0.05);
    expect(p.living([...STORM, ...STORM_REDS]), 'three bandits + three reds behind the gate').toEqual([...STORM, ...STORM_REDS]);
    expect(p.living(LATER), 'nobody of the later ones').toEqual([]);
    expect(p.came.every((s) => s.fodder === true), 'the crowd is fodder').toBe(true);

    // TIME STANDS STILL, bandits storm out, and the Butcher leaps with the shutter falling behind him, never on him
    const time = sim.time, hp = player.hp();
    const shutter = stage.doors[1].shutter!;
    let fellAmid = false;
    p.warned.length = 0;
    p.until(() => {
      if (garden.shutterDown) {
        fellAmid ||= garden.entrance.active;
        expect([shutter.room, ...shutter.leaves].some((b) => hits(p.enemy(BERSERKER)!.bounds(), b)), 'the shutter touches him').toBe(false);
      }
      return !garden.entrance.active;
    }, 8, 'the opening & leap end');
    expect([sim.time, player.hp(), p.warned, fellAmid, garden.shutterDown]).toEqual([time, hp, [], true, true]);
    for (const c of stage.arrivals[1].filter((a) => STORM.includes(a.id))) expect(off(p.enemy(c.id)!.pos, c.to), `${c.id} has stormed out`).toBeLessThan(0.1);
    expect(off(p.enemy(BERSERKER)!.pos, butcher.to), 'Butcher landed before his gate').toBeLessThan(2);
    while (sim.time < time + GARDEN.graceSec - 2 * FIXED_DT) p.step();
    expect(p.warned, 'nobody warns in the grace').toEqual([]);
    expect(garden.entrance.seenIds(), 'unified spring entrance is seen').toEqual([LEAP]);

    // SIXTEEN ARE UP as the film shows them: the Butcher, the storm's three, the first ten of the crowd, and, since every second archer of the walk is left out (OFF_THE_WALK) and leaves room for two, the first two who follow. The next free place is the storm's white's, and only then the crowd's last two
    const OTHER_KEEPERS = new Set([3110, 3084, 3080]), born = new Map<number, number>();
    const springUp = (): number => sim.actors.filter((a) => a.faction === 'enemy' && a.hp() > 0 && !OTHER_KEEPERS.has(a.id)).length;
    let most = 0;
    p.watch.push(() => { for (const c of p.came) if (!born.has(c.id)) born.set(c.id, sim.time); most = Math.max(most, springUp()); });
    p.step();
    expect([springUp(), p.living([STORM_WHITE, ...FOLLOW])], 'sixteen, the first two who follow among them').toEqual([16, FOLLOW.slice(0, 2)]);
    p.fell([STORM[0]]);
    p.until(() => born.has(STORM_WHITE), 10, "the storm's white comes as there is room");
    expect(FOLLOW.slice(2).filter((id) => born.has(id) && born.get(id)! < born.get(STORM_WHITE)!), 'nobody else of the crowd before him').toEqual([]);
    // THE CHAIN: each tide once no more than one is left of the one before, all four in one step; the Butcher alive, only the first four
    const crowd = [...SPRING, ...STORM_REDS, STORM_WHITE].filter((id) => id !== BERSERKER && id !== LIEUTENANT);
    for (const k of [1, 2, 3]) {
      expect(TIDES[k].filter((id) => born.has(id)), `nobody of tide ${k + 1} yet`).toEqual([]);
      p.until(() => { for (const id of p.living([...crowd, ...TIDES[k - 1]])) p.strike(id); return TIDES[k].every((id) => born.has(id)); }, 30, `tide ${k + 1} comes`);
      expect(new Set(TIDES[k].map((id) => born.get(id))).size, `tide ${k + 1} whole, in one step`).toBe(1);
    }
    p.fell(TIDES[3]);
    for (let n = 0; n < 6 / FIXED_DT; n++) p.step();
    expect([LIEUTENANT, ...TIDES.slice(4).flat()].filter((id) => born.has(id)), 'the second half waits for his fall').toEqual([]);

    // THE BUTCHER FALLS: two hearts; the lieutenant after the gate's 3 s sign, before any tide; then the last three tides, and the crowd's fallen once more
    player.health.hp = 1;
    p.heals.length = 0;
    p.fell([BERSERKER]);
    const fellAt = sim.time;
    p.step();
    expect([p.heals, player.hp()]).toEqual([[KEEPER_HEAL_PIPS], 1 + KEEPER_HEAL_PIPS]);
    p.until(() => born.has(LIEUTENANT), 15, 'the lieutenant comes after the 3 s gate sign');
    expect([born.get(LIEUTENANT)! - fellAt < 4.5, TIDES[4].some((id) => (born.get(id) ?? Infinity) < born.get(LIEUTENANT)!)], 'within the breath, and no tide before him').toEqual([true, false]);
    for (const k of [4, 5, 6]) {
      p.until(() => { for (const id of p.living(EVERYBODY)) if (id !== LIEUTENANT && !TIDES[k].includes(id)) p.strike(id); return TIDES[k].every((id) => born.has(id)); }, 40, `tide ${k + 1} comes`);
      expect(new Set(TIDES[k].map((id) => born.get(id))).size, `tide ${k + 1} whole, in one step`).toBe(1);
    }
    expect(most, 'never more than sixteen').toBeLessThanOrEqual(16);
    const back = stage.returns[1]!.map((c) => c.id);
    p.until(() => back.some((id) => p.came.some((s) => s.id === id)), 30, 'and some of the crowd');
    for (const id of [...LATER, ...back]) expect(p.came.filter((s) => s.id === id).length, `${id} never twice`).toBeLessThanOrEqual(1);
    expect(p.came.filter((s) => s.id !== LIEUTENANT).every((s) => s.fodder === true), 'reds and crowd are fodder').toBe(true);
    expect([p.seasons, p.state()], 'not won yet').toEqual([[], 'fighting']);

    // SECOND HALF CLEARED: once the lieutenant and remaining second-half fighters fall (leaving at most 2 stragglers), spring is won, healed, and saved
    p.until(() => {
      for (const id of p.living(EVERYBODY)) p.strike(id);
      return garden.wonSeasons >= 1;
    }, 60, 'spring is won once the second half is cleared');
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
    for (const id of [...OPEN_BOWS, ...ARMS, ...STORM_REDS]) expect(p.enemy(id)!.maxHp(), `${id}`).toBe(20);
  }, T);

  it('nobody of a season that has not begun is seen, moves or strikes: only its keeper is there, behind his shut gate or her shutters (the captain, 25 Dec)', () => {
    const NAMES = ['spring', 'summer', 'autumn', 'winter'] as const, KEEPERS = new Set<number>([1, 2, 3, 4].map((g) => C[g as 1 | 2 | 3 | 4].keepers[0]));
    for (const [k, now] of NAMES.entries()) {
      const p = page(emptySave({ gardenSeasons: k as GardenSeason })), told: string[] = [], bad = new Set<string>();
      p.sim.events.on('enemyTelegraph', (e) => { const s = seasonOfGroups(e.enemyId); if (s && s !== now) told.push(`${e.enemyId} of ${s}`); });
      p.go(p.foot);
      const first = new Map<number, { pos: Vec3; hp: number }>();
      const look = (): void => {
        for (const a of p.sim.actors) {
          if (a.faction !== 'enemy' || !(a.hp() > 0)) continue;
          const s = seasonOfGroups(a.id), by = a.view().summonedBy;
          if (s === now || (s === undefined && by !== undefined && seasonOfGroups(by) === now) || off(a.pos, p.player.pos) > 90) continue; // (his own season's, or a ghost of its keeper's)
          const at = first.get(a.id) ?? { pos: { ...a.pos }, hp: a.hp() };
          first.set(a.id, at);
          if (!KEEPERS.has(a.id)) bad.add(`${a.id} of ${String(s)} is there`);
          if (off(a.pos, at.pos) > 0.5) bad.add(`${a.id} has moved`);
          if (a.hp() !== at.hp) bad.add(`${a.id} was hurt`);
          const eye = { x: p.player.pos.x, y: p.player.pos.y + 1.6, z: p.player.pos.z };
          for (const up of [0.3, 1.2, 1.8]) if (p.sim.physics.lineOfSight(eye, { x: a.pos.x, y: a.pos.y + up, z: a.pos.z })) bad.add(`${a.id} is seen from the seal`);
        }
      };
      p.until(() => p.garden.entrance.active, 30, `${now} opens`);
      p.until(() => { look(); return !p.garden.entrance.active; }, 30, 'and its scene ends');
      for (let n = 0; n < 10 / FIXED_DT; n++) { p.step(); if (n % 6 === 0) look(); }
      expect([now, [...bad], told]).toEqual([now, [], []]);
    }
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
    const probe = (down: boolean, dx = 0, dz = 0) => {
      const p = page(), up = palaceLift(p.level), nav = navFor(p.sim.physics);
      p.go(p.foot);
      p.until(() => p.garden.entrance.active, 0.5, 'the entrance begins');
      p.until(() => !p.garden.entrance.active, 8, 'and ends');
      if (down) p.fell(C[1].posted);
      const t0 = p.sim.time;
      p.go({ x: 106 + dx, y: P.floor + up, z: 880 + dz }, -Math.PI / 2);
      const tells: { id: number; far: boolean }[] = []; // (`far`: a throw or a shot, which lands from any distance)
      p.sim.events.on('enemyTelegraph', (e) => void tells.push({ id: e.enemyId, far: e.kind === 'throw' || e.kind === 'shoot' }));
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
        if (tells.length > prevWarns) {
          for (let k = prevWarns; k < tells.length; k++) {
            const { id, far } = tells[k], e = p.enemy(id);
            if (!e) continue;
            const canLand = far || off(e.pos, p.player.pos) < 8;
            if (!canLand) continue;
            if (firstWarnAt === null) { firstWarnAt = elapsed; firstWarnClass = p.stage.classOf(id) ?? 'unknown'; }
            if (lastWarnAt !== null) maxGap = Math.max(maxGap, elapsed - lastWarnAt);
            lastWarnAt = elapsed;
          }
          prevWarns = tells.length;
        }
        if (lastWarnAt !== null) maxGap = Math.max(maxGap, elapsed - lastWarnAt);
      }
      console.log(`LAWN (${down ? 'no archers' : 'archers up'}, x ${106 + dx}, z ${880 + dz}): first warning ${firstWarnAt?.toFixed(2) ?? 'none'} s (${firstWarnClass}), best 4 s route approach ${bestApproach.toFixed(1)} m (${bestApproachClass}), max gap ${maxGap.toFixed(2)} s`);
      if (!down) {
        expect((firstWarnAt !== null && firstWarnAt <= 4) || bestApproach >= 8, 'first 4 s pressure (archers up)').toBe(true);
        expect(firstWarnAt, 'a warning eventually lands').not.toBeNull();
        expect(maxGap, 'never 4 s without a warning after first (archers up)').toBeLessThanOrEqual(4);
      }
    };
    // (right before the gate, beside that, and up to 3 m farther out)
    for (const [dx, dz] of [[0, 0], [0, 1.5], [0, -1.5], [-1, 0], [-2, 0], [-3, 1]]) probe(false, dx, dz);
    probe(true);
  }, T);

  it('Butcher unified opening shot: 3 shots (6.10 s), title card at landing, clear west-side landing camera, faces camera, hard cut back', () => {
    const p = page(), { garden, stage } = p, butcher = stage.entrances[1][0];
    p.go(p.foot);
    p.until(() => garden.entrance.active, 0.5, 'spring opens');
    const spec = garden.entrance.current!;
    expect(spec.id).toBe(LEAP);
    expect(garden.entrance.hudView()?.title?.name).toBe('THE BLOSSOM BUTCHER');
    expect(garden.entrance.hudView()?.title?.from).toBeCloseTo(5.2 / 6.95, 3);
    expect(spec.duration, '6.95 s unified opening + leap').toBeCloseTo(6.95, 3);
    expect(spec.shots?.length).toBe(3);
    expect(spec.shots![0].until, 'Shot 1 gate, 3 bandits + 3 reds').toBeCloseTo(2.35, 3);
    expect(spec.shots![1].until, 'Shot 2 merged cherry walk + niche crouch').toBeCloseTo(3.9, 3);
    expect(spec.shots![2].until, 'Shot 3 uncut flight + landing + hard cut back').toBeCloseTo(6.95, 3);
    const landCam = spec.shots![2].camPos[30];
    expect(landCam.x, 'Shot 3 landing camera stays on west/player side so gate & blossoms are behind him').toBeLessThan(butcher.to.x);
    // Advance into the landing hold (~5.45 s) and verify he faces the landing camera
    for (let n = 0; n < Math.round(5.45 / FIXED_DT); n++) p.step();
    const bv = p.enemy(BERSERKER)!.view();
    garden.pose(bv);
    const toCamYaw = Math.atan2(landCam.x - bv.pos.x, landCam.z - bv.pos.z);
    expect(Math.abs(Math.atan2(Math.sin(bv.yaw - toCamYaw), Math.cos(bv.yaw - toCamYaw))), 'Butcher faces camera, not his back').toBeLessThan(0.5);
    p.until(() => !garden.entrance.active, 4, 'opening + leap ends');
    expect(off(p.enemy(BERSERKER)!.pos, butcher.to), 'landed before his gate').toBeLessThan(2);
  }, T);

  it('bossEntranceCue: silent on load/reset, fires leap/land/roar/scrape once each on unified Spring opening, and only skipped on repeat skip after 0.8 s', () => {
    const p = page(), { garden } = p;
    const cues: { id: string; cue: string; seconds?: number }[] = [];
    p.sim.events.on('bossEntranceCue', (e) => cues.push({ id: e.id, cue: e.cue, ...(e.seconds !== undefined ? { seconds: e.seconds } : {}) }));
    expect(cues).toEqual([]);
    p.go(p.foot);
    p.until(() => garden.entrance.active, 0.5, 'spring opens');
    p.until(() => !garden.entrance.active, 8, 'unified Spring opening ends');
    expect(cues).toEqual([
      { id: LEAP, cue: 'leap', seconds: 1.3 },
      { id: LEAP, cue: 'land' },
      { id: LEAP, cue: 'roar', seconds: 0.75 },
      { id: LEAP, cue: 'scrape', seconds: 0.9 },
    ]);
    // Reset/rewind is completely silent
    cues.length = 0;
    p.go(p.outside);
    p.battles.rewind();
    p.step();
    expect(cues).toEqual([]);
    // Second viewing: locked during first 0.8 s, skippable after 0.8 s -> emits only 'skipped' and nothing after
    p.go(p.foot);
    p.until(() => garden.entrance.active, 0.5, 'spring opens again');
    expect(garden.entrance.skippable, 'locked during first 0.8 s').toBe(false);
    for (let n = 0; n < 52; n++) p.step(); // > 0.8 s
    expect(garden.entrance.skippable, 'skippable after 0.8 s on repeat').toBe(true);
    expect(garden.entrance.requestSkip()).toBe(true);
    p.step();
    expect(garden.entrance.active).toBe(false);
    expect(cues.map((c) => c.cue)).toEqual(['skipped']);
    for (let n = 0; n < 30; n++) p.step();
    expect(cues.map((c) => c.cue)).toEqual(['skipped']);
  }, T);

  it('niche shutter: stays open while the player is in the niche as the Butcher lands, and shuts once he steps out; on a load with spring won it is shut', () => {
    const p = page(), { garden, stage } = p, shutter = stage.doors[1].shutter!;
    const seated = (q: ReturnType<typeof page>): boolean => q.sim.physics.dynamicSolids().some((s) => s.tag === shutter.tag);
    expect(garden.shutterDown).toBe(false);
    p.go(p.foot);
    p.until(() => garden.entrance.active, 0.5, 'spring opens');
    expect(garden.shutterDown, 'open at start of opening').toBe(false);
    p.go({ x: (shutter.room.min.x + shutter.room.max.x) / 2, y: shutter.room.min.y + 0.1, z: (shutter.room.min.z + shutter.room.max.z) / 2 });
    p.until(() => !garden.entrance.active, 8, 'he has landed');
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

  it('a death after the Butcher has come: he is back in his niche behind an open shutter, the gate is shut, no red and no lieutenant is left; after a death only the short gate+leap plays and skips after 0.8 s', () => {
    const p = page(), { garden, stage } = p, butcher = stage.entrances[1][0];
    p.go(p.foot);
    p.until(() => garden.entrance.active, 0.5, 'spring opens');
    p.until(() => !garden.entrance.active, 8, 'he has landed');
    expect(garden.shutterDown, 'shutter closed behind him').toBe(true);
    // Free 4 places under maxAlive 16 so the Lieutenant + 3 escorts can come after the 3 s gate sign
    p.fell([...WALK, ...STORM]);
    p.fell([BERSERKER]);
    p.until(() => p.living([LIEUTENANT]).length === 1, 15, 'the lieutenant is there');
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

    // AFTER A DEATH: only the short gate + Butcher leap plays, locked for 0.8 s then skippable (Captain 7b5b3975)
    p.go(p.foot);
    p.until(() => garden.entrance.active, 1, 'spring opens again');
    expect([garden.entrance.current?.id, garden.entrance.skippable], 'locked during first 0.8 s').toEqual([LEAP, false]);
    for (let n = 0; n < 52; n++) p.step(); // > 0.8 s
    expect(garden.entrance.skippable, 'skippable after 0.8 s').toBe(true);
    expect(garden.entrance.requestSkip()).toBe(true);
    expect([garden.entrance.active, garden.shutterDown], 'shutter shuts on skip').toEqual([false, true]);
    for (const c of stage.arrivals[1].filter((a) => STORM.includes(a.id))) expect(off(p.enemy(c.id)!.pos, c.to), `${c.id} is out`).toBeLessThan(0.1);
    expect(off(p.enemy(BERSERKER)!.pos, butcher.to), 'he has landed').toBeLessThan(4.5);
    const time = p.sim.time;
    p.step();
    expect(p.sim.time, 'the fight goes on').toBeGreaterThan(time);
  }, T);

  // SHRINE 23 IS A REST AFTER A DEATH IN THE FIRST SEASON TOO (with a season won he wakes on the seal instead: `gardenResumePose`). Before the garden has begun: `templeCourtRest.test.ts`
  it('a rest at shrine 23 after a death in the middle of spring: he stands 10 s and strolls 10 s within 3 m of it, 20 of 20 nobody notices, and spring begins anew when he steps on the mark', () => {
    const p = page(), c = p.level.checkpoints.find((q) => q.id === 23)!, bad: string[] = [], rng = new Rng(0x5e17);
    const at = resolveResumePose(p.sim.physics, resumePoint(p.level, 23, { pos: c.pos, yaw: 0 }), null, c.pos, previousShrinePos(p.level, 23));
    expect([at.source, Math.hypot(at.pos.x - c.pos.x, at.pos.z - c.pos.z) < 0.6]).toEqual(['point', true]);
    let far = 0, awake = 0, warnings = 0;
    p.sim.events.on('enemyTelegraph', () => void warnings++);
    const foes = () => p.sim.actors.filter((a) => a.faction === 'enemy' && a.hp() > 0);
    /** the whole game's step, for the driver */
    const world = Object.assign(Object.create(p.sim) as typeof p.sim, { step: (given: InputState | undefined, dt: number): SimContext => {
      const i = given ?? emptyInput();
      p.garden.stepEntrance(i, dt);
      const out = p.sim.step(i, dt);
      p.battles.step(p.sim.context(i, dt));
      p.barred.step();
      return out as unknown as SimContext;
    } });
    for (let n = 0; n < 20; n++) {
      p.go(p.foot);
      p.until(() => p.garden.entrance.active, 1, `run ${n}: spring opens`);
      p.until(() => { p.garden.entrance.requestSkip(); return !p.garden.entrance.active; }, 8, `run ${n}: its opening is over`);
      p.fell([...WALK, ...STORM]);
      for (let k = Math.round((2 + (n % 5) * 2) / FIXED_DT); k > 0; k--) p.step();
      awake = Math.max(awake, foes().filter((a) => a.awareness() !== 'unaware').length);
      p.die(at.pos);
      const t0 = p.sim.time, w0 = warnings, hp = p.player.hp();
      const look = (doing: string): boolean => {
        const who = foes().filter((a) => a.awareness() !== 'unaware').map((a) => `${a.id} ${a.awareness()}`), what = [who.join(', '), warnings > w0 && 'a warning', p.player.hp() < hp && 'hurt', p.garden.entrance.active && 'spring has opened'].filter(Boolean);
        if (what.length) bad.push(`run ${n}, ${doing} ${(p.sim.time - t0).toFixed(1)} s in at (${p.player.pos.x.toFixed(1)}, ${p.player.pos.z.toFixed(1)}): ${what.join('; ')}`);
        return what.length > 0;
      };
      let seen = false;
      while (!seen && p.sim.time - t0 < 10) { p.step(); seen = look('standing'); }
      while (!seen && p.sim.time - t0 < 20) {
        const a = rng.next() * 2 * Math.PI, r = 3 * Math.sqrt(rng.next()), q = { x: c.pos.x + r * Math.sin(a), z: c.pos.z + r * Math.cos(a) };
        // (only ground of the shrine's own height that he can walk straight to)
        if (q.z < P.terrace.floor.z0 + 0.5 || Math.abs(p.sim.physics.groundHeight(q.x, q.z, c.pos.y + 0.6).y - c.pos.y) > 0.3 || p.sim.physics.raycast({ ...c.pos, y: c.pos.y + 0.6 }, { x: q.x, y: c.pos.y + 0.6, z: q.z })) { p.step(); seen = look('waiting'); continue; }
        driveRoute(world, p.player, [{ x: p.player.pos.x, z: p.player.pos.z }, q], { legTimeout: 1.5, arrive: 0.4, onStep: () => { far = Math.max(far, Math.hypot(p.player.pos.x - c.pos.x, p.player.pos.z - c.pos.z)); return look('strolling') ? 'noticed' : null; } });
        seen = bad.some((b) => b.startsWith(`run ${n},`));
      }
    }
    console.log(`SHRINE 23 after a death in spring: ${20 - bad.length} of 20 quiet; up to ${awake} awake before he died; he strolled up to ${far.toFixed(1)} m${bad.length ? ` | ${bad.slice(0, 4).join(' | ')}` : ''}`);
    expect(bad).toEqual([]);
    expect(awake, 'somebody was fighting him when he died').toBeGreaterThan(3);
    expect(far, 'm he strolled from the shrine').toBeGreaterThan(2);
    p.go(p.foot);
    p.until(() => p.garden.entrance.active, 1, 'spring begins anew');
  }, T);

  it('a battle that starts over without a death puts him back too', () => {
    const p = page(), { garden, stage } = p;
    p.go(p.foot);
    p.until(() => garden.entrance.active, 0.5, 'spring opens');
    p.until(() => !garden.entrance.active, 8, 'he has landed');
    p.go(p.outside);
    p.battles.rewind();
    expect(off(p.enemy(BERSERKER)!.pos, stage.entrances[1][0].from)).toBeLessThan(0.1);
    expect([p.living(LATER), garden.shutterDown, garden.doorState(1)]).toEqual([[], false, false]);
  }, T);

  it('hidingSign: whoever gathers in the wood is announced with his place and his seconds; a door has its own event, another battle is not ours', () => {
    const p = page(), { garden, sim } = p, seen: unknown[] = [];
    sim.events.on('hidingSign', (e) => seen.push(e));
    const at = { x: 1, y: 2, z: 3 }, exit = { x: 4, y: 2, z: 5 };
    const say = (groupId: number, hideId: string, sign: 'wood' | 'ice' | 'door') => garden.onStep({ hideSigns: [{ groupId, hideId, sign, at, exit, ids: [901, 902, 903, 904], forSec: 3 }], arrivals: [], entrance: [], waves: [], reset: [], won: [] }, sim.context(emptyInput(), FIXED_DT));
    say(G, 'wood-1', 'wood');
    say(G, 'ice-2', 'ice');
    say(G + 1, 'wood-1', 'wood');
    expect(seen).toEqual([{ hideId: 'wood-1', sign: 'wood', at, exit, seconds: 3, count: 4 }, { hideId: 'ice-2', sign: 'ice', at, exit, seconds: 3, count: 4 }]);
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

  it('upcoming(): the drawing has been told of every kind of figure before as many of it come in; far away and at the end there is nobody', () => {
    for (const won of [0, 1, 2, 3]) {
      const p = page(won ? emptySave({ gardenSeasons: won }) : null), { garden } = p, short: string[] = [];
      expect(garden.upcoming(), 'the same list until something changes').toBe(garden.upcoming());
      const count = (keys: readonly string[]): Map<string, number> => keys.reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map<string, number>());
      const told = (): Map<string, number> => count(garden.upcoming().map((q) => `${q.variant} ${q.armoured} ${q.guardian}`));
      p.go(p.outside);
      for (let k = 0; k < 10; k++) p.step();
      let seen = p.came.length, before = told(), mostBlades = 0;
      p.watch.push(() => {
        // (as render/characters tells them apart)
        const now = count(p.came.slice(seen).map(({ id }) => { const v = p.enemy(id)!.view(), c = v.ninjaClass ?? 'blade'; return `${c} ${c === 'heavy' && v.guard !== undefined} ${c === 'wisp' && v.maxHp === 3}`; }));
        mostBlades = Math.max(mostBlades, now.get('blade false false') ?? 0);
        for (const [k, n] of now) if (n > (before.get(k) ?? 0)) short.push(`${n} of ${k}, told of ${before.get(k) ?? 0}, after ${seen}`);
        seen = p.came.length; before = told();
      });
      p.go(p.foot);
      // (once it is open: on its own lawn before its gate, or the battle starts over)
      const [x, z] = [[100, 880], [54, 844], [15.5, 851], [-44, 873]][won], lawn: Vec3 = { x, y: p.sim.physics.groundHeight(x, z, P.floor + palaceLift(p.level) + 1).y, z };
      p.until(() => garden.entrance.active, 2, `season ${won + 1} opens`);
      p.until(() => !garden.entrance.active, 20, 'its opening is over');
      p.go(lawn);
      for (let k = 0; k < 120 * 60 && garden.wonSeasons === won; k++) {
        p.step();
        if (garden.entrance.active || k % 10 !== 9) continue;
        const others = new Set(([1, 2, 3, 4] as Season[]).filter((g) => g !== won + 1).flatMap((g) => p.stage.entrances[g].map((e) => e.id))), up = p.living(p.sim.actors.filter((q) => q.faction === 'enemy' && !others.has(q.id)).map((q) => q.id));
        // The sorcerer evades blades but can be hit by a shuriken mid-cast.
        if (up.length === 1 || k % 90 === 89) for (const id of up.slice(0, 3)) if (p.stage.classOf(id) !== 'sorcerer') p.strike(id); else deliverHit(p.sim.context(emptyInput(), FIXED_DT), p.enemy(id)!, makeHit(p.player, p.enemy(id)!, { kind: 'shuriken', damage: 999, knockback: 0 }));
      }
      expect([short, garden.wonSeasons, seen > 4], `season ${won + 1}, ${p.state()}, left ${p.living(p.came.map((q) => q.id)).map((id) => `${id} ${p.enemy(id)!.hp()} (${p.enemy(id)!.pos.x.toFixed(0)}, ${p.enemy(id)!.pos.z.toFixed(0)})`).join('; ')}; he (${p.player.pos.x.toFixed(0)}, ${p.player.pos.z.toFixed(0)}); keeper ${p.stage.entrances[(won + 1) as Season].map((e) => `${e.id} ${p.enemy(e.id)?.hp()}`)}; came ${p.came.length}`).toEqual([[], won + 1, true]);
      if (won === 3) {
        expect(mostBlades, 'winter: the gate opens as the lake wall sign starts').toBe(6);
        expect(garden.upcoming(), 'all four won').toEqual([]);
      }
    }
    const far = page();
    far.go({ ...far.outside, z: far.outside.z + 200 });
    expect(far.garden.upcoming(), 'far away').toEqual([]);
    expect(far.garden.openers().map((q) => q.variant).sort().join(' '), 'but who will open it is known').toBe(page().garden.openers().map((q) => q.variant).sort().join(' '));
    expect(far.garden.openers().length).toBeGreaterThan(4);
  }, T);

  it('going back in the middle of an opening ends the scene, in every season: it does not count as seen, and nobody of it is left', () => {
    for (const won of [0, 1, 2, 3]) {
      const p = page(won ? emptySave({ gardenSeasons: won }) : null), { garden } = p;
      p.go(p.foot);
      p.until(() => garden.entrance.active, 2, `season ${won + 1} opens`);
      const { id } = garden.entrance.current!;
      for (let n = 0; n < 30; n++) p.step();
      p.battles.rewind();
      expect([garden.entrance.active, garden.entrance.current, garden.entrance.seenIds().includes(id), p.state(), p.living(p.came.map((q) => q.id))], `season ${won + 1}`).toEqual([false, null, false, 'waiting', []]);
    }
  }, T);

  it('as an opening begins nothing flies any more, his own neither; what is stuck stays', () => {
    const p = page(emptySave({ gardenSeasons: 1 })), { sim, garden, player } = p;
    const shot = (owner: 'enemy' | 'player', stuck = false) => {
      const id = sim.nextId(), pos = { ...player.pos, y: player.pos.y + 5 };
      let flies = true;
      return { id, alive: () => flies, cut: () => void (flies = false), update: () => undefined, view: (): ProjectileView => ({ id, kind: 'arrow', owner, pos, vel: { x: 0, y: 0, z: 0 }, spin: 0, stuck }) };
    };
    const theirs = shot('enemy'), stuck = shot('enemy', true), his = shot('player');
    sim.projectiles.push(theirs, stuck, his);
    p.go(p.foot);
    p.until(() => garden.entrance.active, 2, 'summer opens');
    expect([theirs, stuck, his].map((q) => sim.projectiles.includes(q) && q.alive())).toEqual([false, true, false]);
    expect([theirs.alive(), stuck.alive(), his.alive()], 'cut, for whoever still holds it').toEqual([false, true, false]);
  }, T);

  it('nobody of the garden can be struck before it has begun: not in the one step between his foot on the seal’s ground and the beginning, and not after a season is lost', () => {
    const stage = (a: Actor): string => (a as unknown as { debug(): { stage: string } }).debug().stage, lady = C[3].keepers[0];
    for (const won of [0, 2]) {
      const p = page(won ? emptySave({ gardenSeasons: won }) : null), corner: Vec3 = { x: 22, y: p.sim.physics.groundHeight(22, 856, P.floor + palaceLift(p.level) + 1).y, z: 856 };
      const strikeAll = (when: string): void => {
        const there = [1, 2, 3, 4].map((g) => C[g as Season].keepers[0]).filter((id) => p.living([id]).length);
        expect(there, when).toContain(lady);
        for (const id of there) {
          const a = p.enemy(id)!, r = deliverHit(p.picture(), a, makeHit(p.player, a, { kind: 'swipe', damage: 5, knockback: 0, heavy: true })) as { applied: boolean };
          expect([id, r.applied, a.hp() === a.maxHp()], `${when}: turned`).toEqual([id, false, true]);
        }
        expect(stage(p.enemy(lady)!), when).toBe('perch');
      };
      p.go(corner);
      expect(p.state()).toBe('waiting');
      strikeAll(`${won} won, before the first step`);
      p.go(p.outside);
      p.step();
      p.go(corner);
      expect(p.state()).toBe('waiting');
      strikeAll(`${won} won, before it begins`);
      p.step();
      expect(p.state()).toBe('fighting');
      p.until(() => !p.garden.entrance.active, 20, 'its opening is over');
      p.go(p.outside);
      p.until(() => p.state() === 'waiting', 16, 'it is lost');
      p.go(corner);
      strikeAll(`${won} won, lost once`);
      p.step();
      p.until(() => p.garden.entrance.active, 3, 'it begins again');
      // (and once it has begun, blows count as ever)
      p.until(() => !p.garden.entrance.active, 20, 'its opening is over again');
      const red = p.living(p.sim.actors.filter((a) => a.faction === 'enemy').map((a) => a.id)).find((id) => !standsBy(p.sim.physics, { id }))!;
      p.go(p.foot);
      p.strike(red);
      expect(p.living([red]), 'begun: he falls').toEqual([]);
    }
  }, T);

  it('autumn starts over: her ghosts are gone and rise anew, and the pagoda’s lamps, out with its archers, are lit again', () => {
    const p = page(emptySave({ gardenSeasons: 2 })), { sim, garden } = p, ghosts = (): number => sim.actors.filter((a) => isWisp(a) && a.hp() > 0).length;
    const lawn: Vec3 = { x: 15.5, y: sim.physics.groundHeight(15.5, 851, P.floor + palaceLift(p.level) + 1).y, z: 851 };
    const reds = AUTUMN_IDS.reds, waits = (): boolean => standsBy(sim.physics, { id: C[3].keepers[0] });
    for (const round of ['the first time', 'and again']) {
      p.go(p.foot);
      p.until(() => garden.entrance.active, 3, `${round}: autumn opens`);
      p.until(() => !garden.entrance.active, 20, `${round}: its opening is over`);
      p.go(lawn);
      expect(garden.pagodaLit, `${round}: lit`).toBe(true);
      // (her ghosts rise only once she is free, at the ninth red's fall; after the restart she stands by anew)
      expect([waits(), ghosts()], `${round}: she stands by, and no ghost is up`).toEqual([true, 0]);
      for (let n = 0; waits() && n < AUTUMN_IDS.ladyAt; n++) {
        // (a tide's fourth falls with its last red, so that the next one comes)
        if (!p.living(reds).length) p.fell(p.living([...AUTUMN_IDS.whites, ...AUTUMN_IDS.bows]));
        p.until(() => p.living(reds).length > 0, 20, `${round}: a red comes`);
        p.fell(p.living(reds).slice(0, 1));
        p.step();
      }
      expect(waits(), `${round}: she is free after the ninth`).toBe(false);
      p.until(() => ghosts() > 0, 30, `${round}: ghosts rise`);
      p.until(() => p.living(C[3].posted).length === C[3].posted.length, 20, `${round}: her archers are at their posts`);
      p.fell(C[3].posted);
      p.step();
      expect(garden.pagodaLit, `${round}: the lamps are out`).toBe(false);
      p.go(p.outside);
      p.until(() => p.state() === 'waiting', 16, `${round}: it starts over`);
      p.step();
      expect([ghosts(), garden.pagodaLit], `${round}: no ghost is left, and the lamps are lit`).toEqual([0, true]);
    }
  }, T);

  it('winter second ronin (3115) receives gardenLeader winterAsh and hpMul 1.5 from GardenCome (Garrison c5af6431)', () => {
    const p = page({ v: 1, level: 'journey', seed: 1, shrine: null, shrines: [], pose: null, time: 10, kills: 0, deaths: 0, bosses: 0, beaten: [], rung: [], abilities: [], killed: [], counted: [], spent: [], savedAt: 0, gardenSeasons: 3 });
    p.go(p.foot);
    p.until(() => !!p.enemy(3115), 2, 'second ronin 3115 arrives in winter');
    const r2 = p.enemy(3115)!;
    expect(r2.view().gardenLeader).toBe('winterAsh');
    expect(r2.maxHp()).toBeGreaterThanOrEqual(Math.round(p.enemy(3080)!.maxHp() * 0.9));
  }, T);

  it("the temple's gate waits for the whole garden: the ronins down and the wraith up it is shut and says 3 of 4; it lifts 1 s after the last of winter has fallen (the Captain, 25 Dec)", () => {
    const p = page(emptySave({ gardenSeasons: 3 })), { sim, barred, garden, battles, player } = p, id = COURT_GATE.id;
    const line = new GateKeepers(barred.facts(), () => sim.actors, sim.physics, [id]), lifts: number[] = [], marks = new Set<string>();
    sim.events.on('barredGate', ({ gateId }) => void (gateId === id && lifts.push(sim.time)));
    let won = -1, lastUp = -1;
    p.watch.push(() => {
      line.step({ pos: player.pos, alive: player.alive() }, FIXED_DT);
      if (sim.actors.some((a) => a.faction === 'enemy' && a.hp() > 0)) lastUp = sim.time;
      if (won < 0 && battles.held.won.has(G)) won = sim.time;
      const v = line.view([]);
      if (won < 0 && !p.living([3080, 3115]).length && garden.entrance.current === null && v) marks.add(`${v.fallen}/${v.total}${v.open ? ' open' : ''} [${v.living.map((l) => l.id)}]`);
    });
    p.go(p.foot);
    p.until(() => p.living([3080, 3115]).length === 2 && !garden.entrance.active, 12, 'both ronins are there');
    p.fell([3080]);
    for (let n = 0; n < 2 / FIXED_DT; n++) p.step();
    expect([barred.isOpen(id), line.view([])?.fallen, line.view([])?.living.map((l) => l.id)], 'one ronin left').toEqual([false, 3, [3115]]);
    p.fell([3115]);
    p.until(() => p.living([3118]).length === 1, 12, 'the wraith rises');
    for (let n = 0; n < 2 / FIXED_DT; n++) p.step();
    expect([barred.isOpen(id), lifts, line.view([])?.living.map((l) => l.id)], 'the wraith is up').toEqual([false, [], [3118]]);
    p.until(() => { for (const a of sim.actors) if (a.faction === 'enemy' && a.hp() > 0) p.strike(a.id); return won >= 0; }, 90, 'the garden is won');
    p.until(() => barred.isOpen(id), 2, 'it lifts');
    console.log(`GATE4 last enemy up ${lastUp.toFixed(2)}, won ${won.toFixed(2)}, lifted ${lifts.map((t) => t.toFixed(2))}, said until then ${[...marks].join(' | ')}`);
    expect(lifts.length).toBe(1);
    expect(lifts[0] - won).toBeGreaterThanOrEqual(LIFT_CLEAR_S - 2 * FIXED_DT);
    expect(lifts[0] - won).toBeLessThanOrEqual(LIFT_CLEAR_S + 3 * FIXED_DT);
    expect([...marks].every((m) => m.startsWith('3/4 ['))).toBe(true);
  }, T);

  it("the temple's gate and a run: he dies in winter's second half and it is still shut; a run that has it open keeps it open, also after a death", () => {
    const p = page(emptySave({ gardenSeasons: 3 })), id = COURT_GATE.id;
    p.go(p.foot);
    p.until(() => p.living([3080, 3115]).length === 2 && !p.garden.entrance.active, 12, 'both ronins are there');
    p.fell([3080, 3115]);
    p.until(() => p.living([3118]).length === 1, 12, 'the wraith rises');
    p.die(p.outside);
    for (let n = 0; n < 3 / FIXED_DT; n++) p.step();
    expect(p.barred.isOpen(id), 'after the death').toBe(false);
    const old = page(emptySave({ opened: [id] }));
    for (let n = 0; n < 3 / FIXED_DT; n++) old.step();
    expect([old.barred.isOpen(id), old.living([3081]).length], 'an old run: open, and the garden is still to be fought').toEqual([true, 1]);
    old.die(old.outside);
    for (let n = 0; n < 3 / FIXED_DT; n++) old.step();
    expect(old.barred.isOpen(id), 'after a death').toBe(true);
  }, T);

  it("winter's round gate stays open through the entire entrance: never 'closing' from step 0 to cut back (Garrison ba4598b6)", () => {
    const p = page(emptySave({ gardenSeasons: 3 })), { garden } = p;
    const states: DoorState[] = [];
    p.watch.push(() => states.push(garden.doorState(4)));
    p.go(p.foot);
    p.until(() => garden.entrance.active, 0.5, 'winter opens');
    p.until(() => !garden.entrance.active, 6, 'winter entrance ends');
    expect(states, 'never closing during Winter entrance').not.toContain('closing');
    expect(garden.doorState(4), 'still open at cut back for the first ninjas').toBe(true);
  }, T);

  it('the summer tower is no resting place during spring: battles.away() within 5.5 s (up to 4 s after last warning on new clock), fight resets by 14.5 s, no heal (Lead)', () => {
    const [tx, tz] = P.tower.platforms[2].at, BANDITS = C[1].door.filter((id) => id !== LIEUTENANT), p = page(), { sim, player, garden, battles } = p;
    p.go(p.foot); p.until(() => garden.entrance.active, 0.5, 'begins'); p.until(() => !garden.entrance.active, 12, 'ends');
    p.go({ x: 31, y: sim.physics.groundHeight(31, 870, 82).y, z: 870 }); for (let n = 0; n < 3 / FIXED_DT; n++) p.step();
    const fallen = BANDITS.slice(0, 3); p.until(() => { for (const id of p.living(fallen)) p.strike(id); return !p.living(fallen).length; }, 30, 'they fall');
    player.health.hp = Math.floor(player.maxHp() / 2); const before = player.hp();
    p.go({ x: tx, y: sim.physics.groundHeight(tx, tz, 95).y + 0.02, z: tz }); const t0 = sim.time; let sign = -1, over = -1;
    // Run for 16 s: main's new clock allows up to 4 s after the last warning before the away sign starts (Garrison 4b70f322).
    while (sim.time < t0 + 16) { p.step(); const t = sim.time - t0; if (sign < 0 && battles.away()) sign = t; if (over < 0 && p.state() !== 'fighting') over = t; }
    p.go({ x: 31, y: sim.physics.groundHeight(31, 857, 82).y, z: 857 }); for (let n = 0; n < 6 / FIXED_DT; n++) p.step();
    expect(sign, 'away sign within 5.5 s (up to 4 s after last warning)').toBeGreaterThanOrEqual(0);
    expect(sign, 'away sign within 5.5 s (up to 4 s after last warning)').toBeLessThan(5.5);
    expect(over, 'fight resets by 14.5 s').toBeGreaterThanOrEqual(0);
    expect(over, 'fight resets by 14.5 s').toBeLessThan(14.5);
    expect(player.hp(), 'not healed by leaving').toBeLessThanOrEqual(before);
  }, T);

  it('spring won with archers alive: none warns after victory and none is left 15 s later (Lead)', () => {
    const p = page(), { garden } = p;
    const ARCHERS: readonly number[] = C[1].posted;
    const KEEP = new Set(ARCHERS.slice(0, 2)); // keep 2 straggler archers alive when Spring is won
    p.go(p.foot); p.until(() => garden.entrance.active, 0.5, 'begins'); p.until(() => !garden.entrance.active, 12, 'ends');
    // Fell every Spring enemy except the 2 kept archers until Spring is won
    p.until(() => {
      for (const id of p.living(EVERYBODY)) if (!KEEP.has(id)) p.strike(id);
      return garden.wonSeasons >= 1;
    }, 90, 'Spring won with 2 archers still alive');
    expect(p.living(ARCHERS).length, 'archers still alive at victory').toBeGreaterThan(0);
    const warnedAtWin = p.warned.length;
    for (let n = 0; n < 15 / FIXED_DT; n++) p.step();
    const archerWarns = p.warned.slice(warnedAtWin).filter((w) => ARCHERS.includes(w));
    expect(archerWarns, 'no archer warns after Spring is won').toEqual([]);
    expect(p.living(ARCHERS), 'no archer left 15 s after victory').toEqual([]);
  }, T);

  it('AUTUMN: the Lady stands by until nine reds are down, parries whatever reaches her and raises no wisp; free in that step she can be struck; all seven tides come, each after the one before, never more than sixteen', () => {
    // GUARDS enemies/battle.ts Garden.holdLeader, wisp/battleWisp.ts `keeperWaits`, palace/gardenWaves.ts AUTUMN_IDS on the finished level, in the game's own order of steps
    const p = page(emptySave({ gardenSeasons: 2 })), { sim, garden, player } = p, LADY = C[3].keepers[0], I = AUTUMN_IDS;
    const reds: readonly number[] = I.reds, fourths: readonly number[] = [...I.whites, ...I.bows], tides = p.level.battles!.find((b) => b.groupId === G)!.acts![2].tides!.of, others = new Set<number>([1, 2, 4].flatMap((g) => [...C[g as Season].keepers]));
    const shown: boolean[][] = [], shownAt: number[] = [], extraAt: number[] = [];
    sim.events.on('teleport', (e) => void (e.actorId === C[3].keepers[0] && e.phase === 'appear' && down() >= I.ladyAt && shownAt.push(sim.time) && shown.push([wholeOnScreen(p.picture(), e.to), p.warned.includes(LADY)])));
    const rises: number[] = [], firstSeen = new Map<number, number>(), down = (): number => reds.filter((id) => firstSeen.has(id) && !((p.enemy(id)?.hp() ?? 0) > 0)).length;
    sim.events.on('groundTell', (e) => void (e.kind === 'wispRise' && rises.push(sim.time)));
    let most = 0;
    p.watch.push(() => {
      const up = sim.actors.filter((a) => a.faction === 'enemy' && a.hp() > 0 && !others.has(a.id));
      most = Math.max(most, up.length);
      for (const a of up) if (!firstSeen.has(a.id)) { firstSeen.set(a.id, down()); if (a.id === I.extra.id) extraAt.push(sim.time); }
    });
    p.go(p.foot);
    p.until(() => garden.entrance.active, 0.5, 'autumn opens');
    p.until(() => !garden.entrance.active, 12, 'its entrance ends');
    p.go({ x: 22, y: P.floor + palaceLift(p.level) + 0.05, z: 847 }, -Math.PI / 2); // (on the lawn, looking along it to the pagoda; nothing behind him for the camera to stand in)
    const waits = (): boolean => standsBy(sim.physics, { id: LADY }), lady = () => p.enemy(LADY)!, whole = lady().hp(), blow = () => deliverHit(sim.context(emptyInput(), FIXED_DT), lady(), makeHit(player, lady(), { kind: 'swipe', damage: 10, knockback: 0, heavy: true }));
    /** the next red falls, and with the last of a tide its fourth, so that the chain goes on; then a second and a half of the fight */
    const next = (secs = 1.5): void => {
      p.until(() => p.living(reds).length > 0, 20, `a red comes after ${down()}`);
      p.fell(p.living(reds).slice(0, 1));
      if (!p.living(reds).length) p.fell(p.living(fourths));
      for (let n = 0; n < secs / FIXED_DT; n++) p.step();
    };
    for (let k = 0; k < I.ladyAt - 1; k++) {
      next();
      expect([waits(), blow().deflected, lady().hp()], `${k + 1} down: she parries`).toEqual([true, true, whole]);
    }
    expect([p.warned.filter((id) => id === LADY), rises], 'no spell and no wisp yet').toEqual([[], []]);
    // (the fourth tide is out before the ninth red falls: were it due in that step, its sign alone would keep the extra white back, and nothing here would show that he waits for the Lady)
    p.fell(p.living(fourths));
    p.until(() => tides[3].every((id) => firstSeen.has(id)), 30, 'the fourth tide is out, one red of the third still up');
    p.fell(p.living(reds).filter((id) => tides[2].includes(id)));
    p.step();
    expect([down(), waits()], 'the ninth: free in that step').toEqual([I.ladyAt, false]);
    // (and he learns of it: she shows herself by the warp whose sound he knows, before her first spell)
    p.until(() => shown.length > 0, 2, 'she shows herself within two seconds');
    expect(shown[0], 'whole in his picture, and no warning of hers before it').toEqual([true, false]);
    p.until(() => (blow(), lady().hp() < whole), 5, 'and she can be hurt');
    p.until(() => rises.length >= 3, 10, 'her wisps rise');
    p.until(() => p.warned.includes(LADY), 20, 'she casts');
    while (down() < reds.length) next();
    expect(tides.flat().filter((id) => !firstSeen.has(id)), 'all seven tides have come').toEqual([]);
    // (the white of no tide: his sign at the gate, three seconds, begins only once she has shown herself)
    expect(extraAt, 'he comes once').toHaveLength(1);
    expect(extraAt[0] - 3, 'the Lady first, then his sign').toBeGreaterThan(shownAt[0]);
    // (nobody before his time: from the third on, a tide comes out once at most one of the one before is left)
    tides.forEach((ids, k) => k > 1 && ids.forEach((id) => expect(firstSeen.get(id), `tide ${k + 1}: ${id}`).toBeGreaterThanOrEqual(3 * k - 1)));
    expect(most).toBeLessThanOrEqual(16);
  }, T);

  it('AUTUMN: the pagoda’s archers keep their places while the entrance runs, are each in her own piece of the balcony before her first warning, and never leave it', () => {
    // GUARDS palace/gardenGroups.ts `pieces`, the shell's comeIn passing `guardBox` on, archer/archer.ts comeIn
    const p = page(emptySave({ gardenSeasons: 2 })), { garden } = p, bows: readonly number[] = C[3].posted, four = p.stage.arrivals[3].filter((c) => bows.includes(c.id));
    const at = (id: number) => p.enemy(id)!.pos, inside = (c: (typeof four)[number]): boolean => { const b = c.guardBox!, q = at(c.id); return q.x > b.min.x - 0.02 && q.x < b.max.x + 0.02 && q.z > b.min.z - 0.02 && q.z < b.max.z + 0.02; };
    p.go(p.foot);
    p.until(() => garden.entrance.active, 0.5, 'autumn opens');
    let seen = 0;
    p.until(() => {
      if (garden.entrance.active) for (const c of four) if (p.enemy(c.id)) { seen++; expect(Math.hypot(at(c.id).x - c.to.x, at(c.id).z - c.to.z), `${c.id} in the picture`).toBeLessThan(0.01); }
      return !garden.entrance.active;
    }, 12, 'its entrance ends');
    expect(seen, 'and they were looked at').toBeGreaterThan(100);
    p.go({ x: 16, y: P.floor + palaceLift(p.level) + 0.05, z: 846 }, -Math.PI / 2);
    p.until(() => four.every(inside), 2, 'each in her piece');
    expect(p.warned.filter((id) => bows.includes(id)), 'no warning before that').toEqual([]);
    for (let n = 0; n < 20 / FIXED_DT; n++) {
      p.step();
      for (const c of four) if ((p.enemy(c.id)?.hp() ?? 0) > 0 && !inside(c)) throw new Error(`${c.id} left her piece after ${(n * FIXED_DT).toFixed(2)} s`);
    }
    expect(new Set(p.warned.filter((id) => bows.includes(id))).size, 'and they shoot from there').toBeGreaterThan(1);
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

  it('returnToSeal (HudView.battleReturn) for all four seasons: set on live restart until stepping back on mark; empty on load, during entrance, after death, or all four won (Garrison deb03081)', () => {
    for (const won of [0, 1, 2, 3] as const) {
      const p = page(won ? emptySave({ gardenSeasons: won }) : null), { garden } = p;
      expect(garden.returnToSeal, `season ${won + 1}: empty on load`).toBeNull();
      p.go(p.foot);
      p.until(() => garden.entrance.active, 0.5, `season ${won + 1} opens`);
      expect(garden.returnToSeal, `season ${won + 1}: empty during entrance`).toBeNull();
      p.until(() => !garden.entrance.active, 10, `season ${won + 1} entrance ends`);
      expect(garden.returnToSeal, `season ${won + 1}: empty while fighting`).toBeNull();
      // Leave battle ground while alive until it restarts -> returnToSeal points to the seal!
      p.go(p.outside);
      p.until(() => p.state() === 'waiting', 16, `season ${won + 1} resets while alive`);
      expect(garden.returnToSeal, `season ${won + 1}: set after live restart`).not.toBeNull();
      expect(Math.hypot(garden.returnToSeal!.pos.x - GARDEN_SEAL_XZ.x, garden.returnToSeal!.pos.z - GARDEN_SEAL_XZ.z), 'seal XZ').toBeLessThan(0.1);
      // Step back onto the mark -> entrance begins and returnToSeal clears immediately!
      p.go(p.foot);
      p.until(() => garden.entrance.active, 0.5, `season ${won + 1} restarts on mark`);
      expect(garden.returnToSeal, `season ${won + 1}: cleared on mark & during entrance`).toBeNull();
      p.until(() => !garden.entrance.active, 10, `season ${won + 1} second entrance ends`);
      expect(garden.returnToSeal, `season ${won + 1}: stays null in fight`).toBeNull();
      // Death -> never sets returnToSeal!
      p.die(p.outside);
      expect(garden.returnToSeal, `season ${won + 1}: empty after death`).toBeNull();
    }
    // All four seasons won -> always empty
    const done = page(emptySave({ gardenSeasons: 4 }));
    done.garden.onReset?.(G);
    expect(done.garden.returnToSeal, 'empty once all four seasons are won').toBeNull();

    // Solid occlusion (`hidden`, 4 Hz lineOfSight from camera ~2 m over feet to 0.3 m over seal; Garrison b3bc5310):
    // From winter's sand garden (-40, 80, 871) looking toward the seal -> hidden: true; from (12, 79.7, 875) -> hidden: false.
    const occ = page();
    occ.garden.onReset?.(G);
    const fromWinter = occ.garden.returnToSealFor({ x: -40, y: 82, z: 871 }, 1.0);
    expect(fromWinter?.hidden, 'covered from winter sand garden (-40, 80, 871)').toBe(true);
    // Within 0.25 s window keeps cached answer
    expect(occ.garden.returnToSealFor({ x: 12, y: 81.7, z: 875 }, 1.1)?.hidden, '4 Hz cache holds within 0.25 s').toBe(true);
    // Past 0.25 s refreshes -> clear line of sight from (12, 79.7, 875)
    expect(occ.garden.returnToSealFor({ x: 12, y: 81.7, z: 875 }, 1.3)?.hidden, 'clear from (12, 79.7, 875)').toBe(false);
  }, T);

  it('stepLeaving never interrupts an active nav.pendingAsker search, and still clears the withdrawing survivor cleanly (Captain 25edbd2f)', () => {
    const p = page(), { garden, sim } = p;
    p.go(p.foot);
    p.until(() => garden.entrance.active, 0.5, 'spring opens');
    p.until(() => !garden.entrance.active, 10, 'opening ends');
    const nav = navFor(sim.physics)!;
    const archerId = OPEN_BOWS[0];
    const holder = nav as unknown as { pending: { askerId: number; at: number } | null };
    holder.pending = { askerId: 9999, at: sim.time };
    expect(nav.pendingAsker(sim.time)).toBe(9999);
    garden.onStep({ breakOff: [{ groupId: G, ids: [archerId] }], arrivals: [], entrance: [], waves: [], reset: [], won: [] }, sim.context(emptyInput(), FIXED_DT));
    for (let n = 0; n < 3; n++) {
      holder.pending = { askerId: 9999, at: sim.time };
      garden.onStep({ arrivals: [], entrance: [], waves: [], reset: [], won: [] }, sim.context(emptyInput(), FIXED_DT));
      expect(nav.pendingAsker(sim.time), `step ${n}: pending search survived stepLeaving`).toBe(9999);
    }
    holder.pending = null;
    p.until(() => !p.enemy(archerId), 4, 'withdrawing archer clears cleanly once pending search ends');
  }, T);
});
