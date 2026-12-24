// The battle in the temple's garden in the game's own hands (gardenBattle.ts), acts 1 and 2, on the finished level (seed 1): the real level, player, enemies,
// runner and gates, wired and stepped in main.ts's order. The reds come down the walls, the Berserker comes in over his open gate while time stands still, his
// fall opens the temple's; ten seconds outside or a death shut his gate again and take everybody out who came later, and it can all be fought once more.
import { beforeAll, describe, expect, it } from 'vitest';
import { BarredGates } from '../core/barredGates';
import type { Actor, InputState, Level, SimContext } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { GateController } from '../core/gates';
import { emptyInput } from '../core/input';
import type { Vec3 } from '../core/math';
import { Sim } from '../core/sim';
import { forgetSquads, prepareNav } from '../mechanics/enemies';
import { forgetWhites } from '../mechanics/phantom';
import type { Player } from '../mechanics/player';
import { deliverHit, makeHit } from '../mechanics/shared/damage';
import { buildJourney } from '../world/ascent/journey';
import { COURT_GATE } from '../world/journey/palace/courtKeepers';
import { GARDEN_BATTLE_GROUP as G, GARDEN_BATTLE_ON, GARDEN_PEOPLE as W, gardenStage, placeGardenBattle } from '../world/journey/palace/gardenBattle';
import { GARDEN_PLAN as P } from '../world/journey/palace/gardenPlan';
import { palaceLift } from '../world/journey/palace/graph';
import { HALL_FIRST_ON } from '../world/journey/palace/hallIsFirst';
import { TEMPLE_COURT_ON } from '../world/journey/palace/templeCourt';
import { TEMPLE_COURT_GROUND_ON } from '../world/palaceGround';
import { HeartBattles } from './battles';
import { createGardenBattle, prepareGardenGate, type GardenBattle } from './gardenBattle';
import mainText from './main.ts?raw';
import { components } from './registry';
import { dropInFlightProjectiles, resumePlayer } from './resume';
import { fortGroups } from './runSave';
import { pointOf, resetWorld } from './worldReset';

const T = 600_000;
const LEAF = 'berserker-gate';
const COMPANY: readonly number[] = [...W.bandits, W.lieutenant, ...W.walk];
const LATE: readonly number[] = [...W.wave1, ...COMPANY];
const off = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

describe("the garden's battle in the game (acts 1 and 2, seed 1)", () => {
  let built: Level, up: number;
  beforeAll(() => {
    const shipped = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on];
    TEMPLE_COURT_ON.on = TEMPLE_COURT_GROUND_ON.on = HALL_FIRST_ON.on = true;
    try { built = buildJourney(1); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = shipped; }
    up = palaceLift(built);
  }, T);

  /** On the terrace he comes in over: outside the battle's ground. */
  const outside = (): Vec3 => ({ x: P.terrace.view[0], y: P.terrace.top + up, z: P.terrace.view[1] });
  /** In the middle of the open ground. */
  const middle = (): Vec3 => ({ x: (P.open.x0 + P.open.x1) / 2, y: P.floor + up, z: (P.open.z0 + P.open.z1) / 2 });

  /** One page of the game, he on the terrace. `won`: from a save that has won the battle. (The registry has one combat kit: use a page only until the next is made.) */
  function page(won = false) {
    const level: Level = { ...built, spawns: { ...built.spawns, player: outside(), playerYaw: 0, enemies: [...built.spawns.enemies] } };
    placeGardenBattle(level, 2);
    // (the garden alone: its people, its battle, its gate)
    level.spawns.enemies = level.spawns.enemies.filter((e) => e.groupId === G);
    level.battles = level.battles!.filter((b) => b.groupId === G);
    level.barredGates = level.barredGates!.filter((g) => g.id === COURT_GATE.id);
    const setup = prepareGardenGate(level)!, { stage } = setup;
    const sim = new Sim(level, { activation: true });
    const barred = new BarredGates(sim, won ? { opened: [] } : {});
    const made: { garden: GardenBattle | null } = { garden: null };
    const spawn = (s: Parameters<typeof components.spawnSome>[2]) => components.spawnSome(sim, level, s);
    const battles = new HeartBattles(level, won ? { battles: [G] } : null, {
      sim, spawn,
      onStep: (out, c) => made.garden?.onStep(out, c),
      onReset: (id) => made.garden?.onReset(id),
      onRewind: () => made.garden?.rewind(),
    });
    if (won) level.spawns.enemies = [];
    const gates = new GateController(sim, { swing: true, extraSolids: () => [...barred.solids(), ...(made.garden?.solids() ?? setup.gateSolids)] });
    barred.composeWith(() => gates.refresh());
    const player = components.createPlayer(sim, level) as Player;
    components.spawnEnemies(sim, level);
    const spawns = level.spawns.enemies.map((e) => ({ ...e, pos: { ...e.pos } }));
    prepareNav(sim.physics);
    /** what the renderer is told of the Berserker's gate */
    const told: boolean[] = [];
    const garden = (made.garden = createGardenBattle({ sim, setup, battles, spawn, onGateChange: (open) => void told.push(open) }));
    if (won) barred.restore();
    const count = { resets: 0, wins: 0, entrances: 0 };
    sim.events.on('battleReset', () => count.resets++);
    sim.events.on('bossEntrance', () => count.entrances++);

    const ctx = (): SimContext => sim.context(emptyInput(), FIXED_DT);
    /** He looks north, the camera behind and above him. */
    const looking = (): InputState => {
      const i = emptyInput(), p = player.pos, pitch = 0.1;
      i.cameraYaw = 0;
      i.cameraPitch = pitch;
      i.cameraPos = { x: p.x, y: p.y + 2.2, z: p.z - 4 };
      i.aimDir = { x: 0, y: Math.sin(pitch), z: Math.cos(pitch) };
      i.fovY = Math.PI / 3;
      i.aspect = 16 / 9;
      return i;
    };
    /** One fixed step, as main.ts has it. While he lives nothing hurts him: his own skill is not the matter here. */
    const step = (jump = false): void => {
      const raw = looking();
      if (jump) raw.pressed.jump = true;
      if (garden.stepEntrance(raw, FIXED_DT).still) return;
      if (player.alive()) player.health.invuln = 1;
      const si = garden.entrance.filterInput(raw);
      sim.step(si, FIXED_DT);
      if (battles.step(sim.context(si, FIXED_DT))) count.wins++;
      gates.step();
      barred.step();
    };
    /** Steps until `ok`, `secs` at the most; how many s it took. */
    const until = (ok: () => boolean, secs: number, why: string): number => {
      let n = 0;
      while (!ok() && n < secs / FIXED_DT) {
        step();
        n++;
      }
      expect(ok(), why).toBe(true);
      return n * FIXED_DT;
    };
    const enemy = (id: number): Actor | undefined => sim.actors.find((a) => a.id === id && a.faction === 'enemy');
    const lives = (id: number): boolean => (enemy(id)?.hp() ?? 0) > 0;
    /** Of these, who lives in the sim. */
    const living = (ids: readonly number[]): number[] => ids.filter(lives);
    /** His blade, on each of these who lives. */
    const strike = (ids: readonly number[]): void => {
      for (const id of living(ids)) deliverHit(ctx(), enemy(id)!, makeHit(player, enemy(id)!, { kind: 'swipe', damage: 9999, knockback: 0 }));
    };
    /** Act 1's reds fall, until the step in which the Berserker's entrance begins (it does so with one of them left). */
    const endAct1 = (): void => {
      until(() => {
        if (!garden.entrance.active) strike(W.wave1);
        return garden.entrance.active;
      }, 10, 'act 2 opens with his entrance');
    };
    /** The Berserker's leaves that stand in the world. */
    const leaves = (): number => sim.physics.dynamicSolids().filter((s) => s.tag === LEAF).length;
    const go = (p: Vec3): void => player.teleport(p, ctx(), 0);
    const state = () => battles.list().find((b) => b.groupId === G)!.state;
    /** He steps in, all four reds come down, and all of act 1 falls: the step in which the Berserker's entrance begins. */
    const toEntrance = (): void => {
      go(middle());
      until(() => living(W.wave1).length === W.wave1.length, 30, 'all four reds have come');
      endAct1();
    };
    /** Into act 2, its entrance watched to the end. */
    const toAct2 = (): void => {
      toEntrance();
      until(() => !garden.entrance.active, 4, 'the entrance ends');
    };
    /** The Berserker falls, and the temple's gate opens. */
    const winIt = (): void => {
      const before = count.wins;
      until(() => {
        strike([W.berserker]);
        return !lives(W.berserker);
      }, 15, 'he falls');
      until(() => count.wins > before, 1, 'his fall wins the battle');
      expect(state()).toBe('won');
      until(() => barred.isOpen(COURT_GATE.id), 4, "the temple's gate opens");
    };
    /** He dies, the world goes back as worldReset.ts takes it, and he stands on the terrace again. */
    const die = (): void => {
      player.health.invuln = 0;
      player.receiveHit({ attackerId: 0, kind: 'hazard', damage: 999, knockback: { x: 0, y: 0, z: 0 }, pos: { ...player.pos }, heavy: false }, ctx());
      expect(player.alive()).toBe(false);
      for (let n = 0; n < 2.2 / FIXED_DT; n++) step();
      resetWorld<SimContext, Actor>(sim, pointOf(null, battles.held), spawns, fortGroups(level), new Set(), [], ctx(), {
        forget: () => { forgetSquads(sim.physics); forgetWhites(sim.physics); dropInFlightProjectiles(sim); battles.rewind(); },
        shut: (opened) => barred.reset(opened), refill: () => [], settle: () => barred.restore(),
        spawn,
      }, battles.held);
      resumePlayer(player, outside(), ctx());
      expect(player.alive()).toBe(true);
    };
    return { level, sim, stage, barred, battles, garden, player, told, count, step, until, enemy, living, endAct1, leaves, go, state, toEntrance, toAct2, winIt, die };
  }
  type Page = ReturnType<typeof page>;
  /** As at the start: his gate shut for the world and for the picture, nobody there who comes later, the Berserker whole behind it. */
  function asBefore(p: Page, why: string): void {
    expect([p.garden.gateOpen, p.leaves(), p.told.at(-1) ?? false], `${why}: his gate is shut`).toEqual([false, 2, false]);
    expect(p.sim.actors.filter((a) => LATE.includes(a.id)).map((a) => a.id), `${why}: nobody of the acts is there, not even a body`).toEqual([]);
    expect(p.living([W.berserker, ...W.tower]), `${why}: he and the archers stand`).toEqual([W.berserker, ...W.tower]);
    const him = p.enemy(W.berserker)!, post = p.level.spawns.enemies.find((e) => e.id === W.berserker)!.pos;
    expect(him.hp(), why).toBe(him.maxHp());
    expect(off(him.pos, post), `${why}: at his post`).toBeLessThan(0.5);
    expect(p.barred.isOpen(COURT_GATE.id), `${why}: the temple's gate`).toBe(false);
  }

  it('ships switched off: a level without it has no stage, and is left as it is', () => {
    expect(GARDEN_BATTLE_ON.acts).toBe(0);
    expect(gardenStage(built)).toBeNull();
    const { solids } = built;
    expect(prepareGardenGate(built)).toBeNull();
    expect(built.solids).toBe(solids);
    expect(solids.filter((s) => s.tag === LEAF).length).toBe(2);
  });
  it('main.ts: the battle is placed and its leaves are out before the Sim takes the solids in', () => {
    const at = (what: string) => { expect(mainText.split(what).length, what).toBe(2); return mainText.indexOf(what); };
    const order = [at('placeGardenBattle(level'), at('prepareGardenGate(level)'), at('new Sim(level'), at('new HeartBattles('), at('applySaveToLevel(level, saved)'), at('createGardenBattle({')];
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(at('garden.stepEntrance(')).toBeLessThan(at('sim.step(si, stepDt)'));
  });

  it('act 1, the Berserker\'s entrance while time stands still, and his fall opens the temple\'s gate', () => {
    const p = page(), { sim, garden, player, stage } = p;
    expect(p.level.solids.some((s) => s.tag === LEAF), 'the leaves are no static ground').toBe(false);
    for (let n = 0; n < 60; n++) p.step();
    expect(p.state(), 'on the terrace nothing begins').toBe('waiting');
    asBefore(p, 'before he steps in');
    expect(p.barred.solids().every((s) => sim.physics.dynamicSolids().includes(s)), "the temple's bars stand beside the leaves").toBe(true);

    // ACT 1: two reds, then two more, beside the balcony's archers
    p.go(middle());
    p.until(() => p.living(W.wave1).length > 0, 10, 'the first reds stand on a wall');
    expect(p.state()).toBe('fighting');
    const first = p.living(W.wave1);
    expect(first.length).toBe(2);
    for (const id of first) expect(p.enemy(id)!.pos.y, `${id} stands high`).toBeGreaterThan(P.floor + up + 4);
    p.until(() => p.living(W.wave1).length === 4, 20, 'the second pair');
    p.until(() => W.wave1.every((id) => p.enemy(id)!.pos.y < P.floor + up + 2), 10, 'all four are down');
    expect(p.living(W.tower)).toEqual([...W.tower]);
    expect([p.leaves(), garden.gateOpen, p.living(COMPANY)], 'act 2 has not begun').toEqual([2, false, []]);

    // ACT 2: his gate opens and he comes in, nothing else moves
    p.endAct1();
    expect([p.leaves(), garden.gateOpen, p.told]).toEqual([0, true, [true]]);
    expect(p.barred.solids().every((s) => sim.physics.dynamicSolids().includes(s)), "the temple's gate stays shut").toBe(true);
    expect(p.living(COMPANY)).toEqual([...COMPANY]);
    expect(garden.entrance.current).toMatchObject({ id: 'garden-berserker', keeperId: W.berserker });
    expect(garden.entrance.current!.duration).toBeGreaterThanOrEqual(2.3);
    expect(garden.entrance.skippable, 'the first one plays to its end').toBe(false);
    for (const id of [W.berserker, ...COMPANY]) expect(garden.entranceActors.has(id)).toBe(true);
    const him = p.enemy(W.berserker)!, entry = stage.entrances[2]!, ways = stage.arrivals[2]!;
    expect(him.pos.y, 'he stands on the walk over his gate').toBeGreaterThan(entry.to.y + 3);
    const others = () => sim.actors.filter((a) => a !== him && !COMPANY.includes(a.id)).map((a) => [a.id, { ...a.pos }, a.hp(), a.yaw]);
    const still = { time: sim.time, all: others(), hp: player.hp() };
    p.until(() => garden.entrance.progress >= 0.45, 3, 'half of it');
    for (const w of ways.filter((a) => a.class !== 'archer')) {
      expect(p.enemy(w.id)!.pos.x, `${w.id} is on his way`).toBeLessThan(w.from.x - 0.5);
      expect(p.enemy(w.id)!.pos.x, `${w.id} is on his way`).toBeGreaterThan(w.to.x + 0.5);
    }
    p.until(() => !garden.entrance.active, 3, 'it ends');
    expect({ time: sim.time, all: others(), hp: player.hp() }, 'time stood still').toEqual(still);
    expect(off(him.pos, entry.to), 'he has landed before his gate').toBeLessThan(0.6);
    for (const w of ways) expect(off(p.enemy(w.id)!.pos, w.to), `${w.id} stands at his place`).toBeLessThan(0.05);
    expect(garden.entrance.seenIds()).toEqual(['garden-berserker']);
    p.step();
    expect(sim.time, 'and it runs again').toBeGreaterThan(still.time);
    expect(p.state()).toBe('fighting');

    // HIS FALL
    p.winIt();
    expect(p.battles.saved().battles).toEqual([G]);
    p.until(() => !p.living([...LATE, ...W.tower]).length, 4, 'whoever is left has gone');
    expect([p.leaves(), garden.gateOpen, p.told]).toEqual([0, true, [true]]);
    garden.rewind();
    expect([p.leaves(), garden.gateOpen], 'won, his gate stays open whatever a death takes back').toEqual([0, true]);
  }, T);

  it('ten seconds outside in act 2: it is all as before, and begins again', () => {
    const p = page();
    p.toAct2();
    p.go(outside());
    const secs = p.until(() => p.count.resets > 0, 11, 'it starts over');
    expect(secs).toBeGreaterThan(9.5);
    expect(p.told).toEqual([true, false]);
    asBefore(p, 'after ten seconds outside');
    p.go(middle());
    p.until(() => p.living(W.wave1).length === 2, 10, 'act 1 again');
    expect([p.state(), p.leaves(), p.living(COMPANY)]).toEqual(['fighting', 2, []]);
  }, T);

  it('a death in act 2: his gate is shut again, and the whole battle can be fought and won once more', () => {
    const p = page();
    p.toAct2();
    for (let n = 0; n < 60; n++) p.step();
    p.die();
    asBefore(p, 'after a death');
    expect(p.state()).toBe('waiting');
    p.toEntrance();
    expect([p.leaves(), p.told]).toEqual([0, [true, false, true]]);
    // (he has seen it: Space cuts it short, and everybody stands where it would have left him)
    expect(p.garden.entrance.skippable).toBe(true);
    p.step(true);
    expect(p.garden.entrance.active).toBe(false);
    expect(off(p.enemy(W.berserker)!.pos, p.stage.entrances[2]!.to)).toBeLessThan(0.6);
    for (const w of p.stage.arrivals[2]!) expect(off(p.enemy(w.id)!.pos, w.to), `${w.id} stands at his place`).toBeLessThan(0.05);
    p.winIt();
    expect(p.count).toEqual({ resets: 0, wins: 1, entrances: 2 });
  }, T);

  it('taken back in the middle of the entrance: it is broken off, and does not count as seen', () => {
    const p = page();
    p.toEntrance();
    for (let n = 0; n < 30; n++) p.step();
    p.battles.rewind();
    expect([p.garden.entrance.active, p.garden.entrance.seenIds(), p.leaves(), p.living(LATE)]).toEqual([false, [], 2, []]);
  }, T);

  it('a run that has won it finds his gate open from the start, in the world and in the picture', () => {
    const p = page(true);
    expect([p.state(), p.leaves(), p.garden.gateOpen, p.told]).toEqual(['won', 0, true, [true]]);
    p.go(middle());
    for (let n = 0; n < 120; n++) p.step();
    expect([p.leaves(), p.living([W.berserker, ...W.tower, ...LATE]), p.count]).toEqual([0, [], { resets: 0, wins: 0, entrances: 0 }]);
  }, T);
});
