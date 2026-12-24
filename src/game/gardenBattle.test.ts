// The battle in the temple's garden in the game's own hands (gardenBattle.ts), on the finished level (seed 1): the real level, player, enemies, runner and gates,
// wired and stepped in main.ts's order. In two acts: the reds come down the walls, the Berserker comes in over his open gate while time stands still, his fall
// opens the temple's; ten seconds outside or a death shut his gate again and take everybody out who came later, and it can all be fought once more. In three: the
// Ronin draws on the ice, his reds and whites come down the walls, his sorcerer warps in. In all four: the Sorceress,
// whom nothing hurts before her act, floats down from the balcony, wisps rise at the lake's edge, and her fall wins it. Each keeper's fall gives hearts, the archers'
// puts the pagoda's lamps out.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { BarredGates } from '../core/barredGates';
import type { Actor, Faction, GameEvents, InputState, Level, ProjectileView, SimContext } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { GateController } from '../core/gates';
import { emptyInput } from '../core/input';
import { forwardFromYaw, type Vec3 } from '../core/math';
import { Sim } from '../core/sim';
import { forgetSquads, prepareNav } from '../mechanics/enemies';
import { forgetWhites } from '../mechanics/phantom';
import type { Player } from '../mechanics/player';
import { battleOf, onGround } from '../mechanics/shared/battle';
import { deliverHit, makeHit } from '../mechanics/shared/damage';
import { SORCERER } from '../mechanics/sorcerer';
import { isWisp } from '../mechanics/wisp';
import { buildJourney } from '../world/ascent/journey';
import { COURT_GATE } from '../world/journey/palace/courtKeepers';
import { GARDEN_BATTLE_GROUP as G, GARDEN_BATTLE_ON, GARDEN_PEOPLE as W, gardenStage, placeGardenBattle } from '../world/journey/palace/gardenBattle';
import { GARDEN_PLAN as P } from '../world/journey/palace/gardenPlan';
import { palaceLift } from '../world/journey/palace/graph';
import { HALL_FIRST_ON } from '../world/journey/palace/hallIsFirst';
import { TEMPLE_COURT_ON } from '../world/journey/palace/templeCourt';
import { TEMPLE_COURT_GROUND_ON } from '../world/palaceGround';
import { HeartBattles } from './battles';
import { DROP_S, KEEPER_HEAL_PIPS, createGardenBattle, prepareGardenGate, type GardenBattle } from './gardenBattle';
import mainText from './main.ts?raw';
import { components } from './registry';
import { dropInFlightProjectiles, resumePlayer } from './resume';
import { fortGroups } from './runSave';
import { pointOf, resetWorld } from './worldReset';

const T = 600_000;
const LEAF = 'berserker-gate';
const COMPANY: readonly number[] = [...W.bandits, W.lieutenant, ...W.walk];
const ACT3: readonly number[] = [...W.wave3.reds, ...W.wave3.whites, W.sorcerer];
const ACT4: readonly number[] = [...W.wave4.whites, ...W.wave4.reds];
const LATE: readonly number[] = [...W.wave1, ...COMPANY, ...ACT3, ...ACT4];
const off = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

describe("the garden's battle in the game (seed 1)", () => {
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
  /** On the open ground's lake side, nothing between him and the places where the wisps rise, to the west. */
  const lakeside = (): Vec3 => ({ x: 30, y: P.floor + up, z: 866 });
  const WEST = -Math.PI / 2;

  /** One page of the game, he on the terrace. `won`: from a save that has won the battle. `noWave`, `opensAt`: a practice start's. (The registry has one combat kit: use a page only until the next is made.) */
  function page({ won = false, acts = 2, noWave = false, opensAt }: { won?: boolean; acts?: 2 | 3 | 4; noWave?: boolean; opensAt?: number } = {}) {
    const level: Level = { ...built, spawns: { ...built.spawns, player: outside(), playerYaw: 0, enemies: [...built.spawns.enemies] } };
    placeGardenBattle(level, acts, noWave);
    const keepers: readonly number[] = [W.berserker, W.ronin, W.sorceress].slice(0, acts - 1);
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
    /** what it is told of the pagoda's lamps */
    const lamps: boolean[] = [];
    const garden = (made.garden = createGardenBattle({ sim, setup, battles, spawn, opensAt, onGateChange: (open) => void told.push(open), onPagodaLit: (lit) => void lamps.push(lit) }));
    if (won) barred.restore();
    const count = { resets: 0, wins: 0, entrances: 0 };
    sim.events.on('battleReset', () => count.resets++);
    sim.events.on('bossEntrance', () => count.entrances++);
    /** hearts given for a boss or a keeper, who has landed, who has warped, and who has warned of something, in their order */
    const heals: number[] = [], lands: { id: number; pos: Vec3 }[] = [], warps: GameEvents['teleport'][] = [], warned: number[] = [];
    sim.events.on('heal', ({ amount, source }) => void (source === 'boss' && heals.push(amount)));
    sim.events.on('land', ({ id, pos }) => void lands.push({ id, pos: { ...pos } }));
    sim.events.on('teleport', (e) => void (e.actorId === W.sorcerer && warps.push(e)));
    sim.events.on('enemyTelegraph', ({ enemyId }) => void warned.push(enemyId));
    /** where each wisp rose, and how far from him */
    const rises: { pos: Vec3; far: number }[] = [];
    sim.events.on('groundTell', ({ kind, a }) => void (kind === 'wispRise' && rises.push({ pos: { ...a }, far: off(a, player.pos) })));
    /** the wisps in the sim, the fading ones too */
    const wisps = (): Actor[] => sim.actors.filter((a) => isWisp(a));

    const ctx = (): SimContext => sim.context(emptyInput(), FIXED_DT);
    /** where he looks: north, unless a test turns him */
    let yaw = 0;
    const face = (to: number): void => void (yaw = to);
    /** The camera behind and above him. */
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
    /** His blade, on each of these who lives. (The Ronin's guard stops a light one.) */
    const strike = (ids: readonly number[]): void => {
      for (const id of living(ids)) deliverHit(ctx(), enemy(id)!, makeHit(player, enemy(id)!, { kind: 'swipe', damage: 9999, knockback: 0, heavy: id === W.ronin }));
    };
    /** All of these fall, and the step after is done: what their fall brings has happened. */
    const fell = (ids: readonly number[]): void => {
      until(() => {
        strike(ids);
        return !living(ids).length;
      }, 15, `${ids.join(', ')} fall`);
      step();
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
    /** The last keeper falls, and the temple's gate opens. */
    const winIt = (): void => {
      const before = count.wins, last = keepers[keepers.length - 1];
      until(() => {
        strike([last]);
        return !lives(last);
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
    return { level, sim, stage, barred, battles, garden, player, keepers, told, lamps, heals, lands, warps, warned, rises, wisps, count, ctx, face, step, until, enemy, living, fell, endAct1, leaves, go, state, toEntrance, toAct2, winIt, die };
  }
  type Page = ReturnType<typeof page>;
  /** As at the start: his gate shut for the world and for the picture, nobody there who comes later, every keeper whole at his post, the pagoda lit. */
  function asBefore(p: Page, why: string): void {
    expect([p.garden.gateOpen, p.leaves(), p.told.at(-1) ?? false], `${why}: his gate is shut`).toEqual([false, 2, false]);
    expect(p.sim.actors.filter((a) => LATE.includes(a.id)).map((a) => a.id), `${why}: nobody of the acts is there, not even a body`).toEqual([]);
    expect(p.wisps().length, `${why}: no wisp lingers`).toBe(0);
    expect(p.living([...p.keepers, ...W.tower]), `${why}: the keepers and the archers stand`).toEqual([...p.keepers, ...W.tower]);
    for (const id of p.keepers) {
      const him = p.enemy(id)!, post = p.level.spawns.enemies.find((e) => e.id === id)!.pos;
      expect(him.hp(), `${why}: ${id}`).toBe(him.maxHp());
      expect(off(him.pos, post), `${why}: ${id} at his post`).toBeLessThan(0.5);
    }
    expect([p.garden.pagodaLit, p.lamps.at(-1) ?? true], `${why}: the pagoda's lamps`).toEqual([true, true]);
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
  it('main.ts: a preview of a later act takes the wave out, and kills nobody', () => {
    expect(mainText).toContain('placeGardenBattle(level, GARDEN_BATTLE_ON.acts, noWave)');
    expect(mainText).toContain("const noWave = gardenAct === '2' || gardenAct === '3' || gardenAct === '4';");
    expect(mainText).toContain('opensAt: noWave ? Number(gardenAct) : undefined');
    expect(mainText).not.toContain('GARDEN_PEOPLE');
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
    const p = page({ won: true });
    expect([p.state(), p.leaves(), p.garden.gateOpen, p.told]).toEqual(['won', 0, true, [true]]);
    p.go(middle());
    for (let n = 0; n < 120; n++) p.step();
    expect([p.leaves(), p.living([W.berserker, ...W.tower, ...LATE]), p.count]).toEqual([0, [], { resets: 0, wins: 0, entrances: 0 }]);
  }, T);

  it('three acts, a death before the last keeper falls, and all three again: hearts for each keeper, the whites and the sorcerer, the gates and the lamps', () => {
    const p = page({ acts: 3 }), { sim, garden, player, stage } = p, ronin = stage.entrances[3]!, floor = P.floor + up;
    for (const last of [false, true]) {
      const round = last ? 'after the death' : 'the first time';
      p.heals.length = p.lands.length = p.warps.length = p.warned.length = 0;

      // ACTS 1 AND 2: nobody but a keeper is worth a heart
      p.toAct2();
      p.fell(W.tower);
      expect([garden.pagodaLit, p.lamps.at(-1), p.heals], `${round}: the archers' lamps`).toEqual([false, false, []]);
      player.health.hp = 1;
      p.fell([W.berserker]);
      expect([p.heals, player.hp()], `${round}: the Berserker's hearts`).toEqual([[KEEPER_HEAL_PIPS], 1 + KEEPER_HEAL_PIPS]);
      expect([p.state(), p.barred.isOpen(COURT_GATE.id)], `${round}: the battle goes on`).toEqual(['fighting', false]);

      // THE RONIN: quiet and low, and nobody of his is there before he has drawn
      p.until(() => garden.entrance.active, 3, `${round}: act 3 opens with his entrance`);
      const spec = garden.entrance.current!;
      expect(spec).toMatchObject({ id: 'garden-ronin', keeperId: W.ronin });
      expect(spec.duration).toBeGreaterThanOrEqual(2.3);
      expect(off(spec.camPos, { x: ronin.to.x + Math.sin(ronin.yaw) * 3, y: ronin.to.y + 1.6, z: ronin.to.z + Math.cos(ronin.yaw) * 3 })).toBeLessThan(1e-6);
      expect(off(spec.lookAt, { ...ronin.to, y: ronin.to.y + 1.15 })).toBeLessThan(1e-6);
      expect(garden.entranceActors.has(W.ronin)).toBe(true);
      const at = sim.time;
      p.until(() => !garden.entrance.active, 4, `${round}: it ends`);
      expect([sim.time, p.living(ACT3), garden.gateOpen], `${round}: time stood still`).toEqual([at, [], true]);
      expect(off(p.enemy(W.ronin)!.pos, ronin.to), `${round}: he stands on the ice`).toBeLessThan(0.6);

      // HIS SORCERER: in smoke from above, at one of his posts, and quiet at first
      p.step();
      expect(p.living([W.sorcerer]), `${round}: the sorcerer has come`).toEqual([W.sorcerer]);
      expect(p.warps.length).toBe(1);
      expect(p.warps[0].phase).toBe('vanish');
      expect(p.warps[0].from.y).toBeGreaterThan(p.warps[0].to.y + 1);
      expect(stage.warps.some((w) => off(w, p.warps[0].to) < 1e-6), 'at a post of the plan').toBe(true);
      for (let n = 0; n < 1.4 / FIXED_DT; n++) p.step();
      expect(p.warned.includes(W.sorcerer), `${round}: he warns of nothing for 1.5 s`).toBe(false);

      // HIS WAVE: four reds two at a time, then two whites from the walls' tops in sight
      p.until(() => p.living(W.wave3.reds).length === 4, 40, `${round}: four reds`);
      p.until(() => p.living(W.wave3.whites).length > 0, 20, `${round}: a white`);
      const [white] = p.living(W.wave3.whites), man = p.enemy(white)!;
      expect(man.pos.y, `${round}: ${white} starts from the wall's top`).toBeGreaterThan(floor + 4);
      const down = () => p.lands.find((l) => l.id === white);
      expect(p.until(() => !!down(), 3, `${round}: ${white} lands`)).toBeCloseTo(DROP_S, 1);
      expect(Math.min(...stage.descents.map((d) => off(d.foot, down()!.pos))), 'at the foot of a descent').toBeLessThan(0.05);
      p.until(() => W.wave3.whites.every((id) => p.lands.some((l) => l.id === id)), 20, `${round}: both whites`);
      expect(p.lands.filter((l) => l.id === white).length, 'one puff each').toBe(1);
      expect([p.heals.length, p.living([W.ronin, W.sorcerer])], `${round}: still one keeper's hearts`).toEqual([1, [W.ronin, W.sorcerer]]);

      if (last) break;
      p.die();
      asBefore(p, 'after a death in act 3');
      expect([p.state(), p.lamps, p.told]).toEqual(['waiting', [false, true], [true, false]]);
    }
    // HE FALLS: with one heart missing he gives one
    player.health.hp = player.maxHp() - 1;
    p.winIt();
    expect([p.heals, player.hp()], 'never above the most he can have').toEqual([[KEEPER_HEAL_PIPS, 1], player.maxHp()]);
    expect(p.battles.saved().battles).toEqual([G]);
    p.until(() => !p.living(LATE).length, 4, 'whoever is left has gone');
    // (won: a death takes nothing back, and those who lie there pay nobody again)
    player.health.hp = 1;
    p.battles.rewind();
    for (let n = 0; n < 30; n++) p.step();
    expect([p.heals.length, garden.gateOpen, p.count]).toEqual([2, true, { resets: 0, wins: 1, entrances: 4 }]);
  }, T);

  it('all four acts, a death in the last, and all four again to her fall: the Sorceress, her wisps and her wave', () => {
    const p = page({ acts: 4 }), { sim, garden, player, stage } = p, entry = stage.entrances[4]!, floor = P.floor + up;
    const ground = battleOf(p.level, G)!.ground!, over: Vec3 = { ...entry.to, y: entry.to.y + SORCERER.height };
    /** Something in the air that only `cut` ends. */
    const shot = (owner: Faction, stuck = false) => {
      const id = sim.nextId(), pos = { ...player.pos, y: player.pos.y + 5 };
      let flies = true;
      return { id, alive: () => flies, cut: () => void (flies = false), update: () => undefined, view: (): ProjectileView => ({ id, kind: 'arrow', owner, pos, vel: { x: 0, y: 0, z: 0 }, spin: 0, stuck }) };
    };
    /** She stands by on the balcony, and neither his blade nor anything else costs her health. */
    const unhurt = (why: string): void => {
      const she = p.enemy(W.sorceress)!;
      expect(p.state(), why).toBe('fighting');
      for (const kind of ['swipe', 'shuriken', 'hazard'] as const) {
        const hit = makeHit(player, she, { kind, damage: 9999, knockback: 0, heavy: true });
        expect(she.receiveHit(kind === 'hazard' ? { ...hit, attackerId: 0 } : hit, p.ctx()).applied, `${why}: ${kind}`).toBe(false);
      }
      expect(she.hp(), `${why}: she is whole`).toBe(she.maxHp());
      expect(she.pos.y, `${why}: she is on the balcony`).toBeGreaterThan(floor + 3.5);
    };
    for (const last of [false, true]) {
      const round = last ? 'after the death' : 'the first time';
      p.heals.length = p.lands.length = p.rises.length = 0;
      p.face(0);

      // ACTS 1 TO 3, and she looks on
      p.go(middle());
      p.until(() => p.state() === 'fighting', 1, `${round}: it begins`);
      unhurt(`${round}, act 1`);
      p.toAct2();
      p.step();
      unhurt(`${round}, act 2`);
      p.fell(W.tower);
      expect([garden.pagodaLit, p.lamps.at(-1)], `${round}: the lamps are out`).toEqual([false, false]);
      player.health.hp = 1;
      p.fell([W.berserker]);
      p.until(() => garden.entrance.active, 3, `${round}: act 3 opens with his entrance`);
      expect(garden.entrance.current!.keeperId).toBe(W.ronin);
      p.until(() => !garden.entrance.active, 4, `${round}: the Ronin has drawn`);
      p.step();
      unhurt(`${round}, act 3`);
      player.health.hp = 1;
      p.fell([W.ronin]);
      expect([p.heals, p.state(), p.barred.isOpen(COURT_GATE.id)], `${round}: two keepers' hearts, and it goes on`).toEqual([[KEEPER_HEAL_PIPS, KEEPER_HEAL_PIPS], 'fighting', false]);

      // HER ENTRANCE: whatever an enemy has in the air is gone as it begins, and she floats down while time stands still
      const theirs = shot('enemy'), stuck = shot('enemy', true), his = shot('player');
      sim.projectiles.push(theirs, stuck, his);
      p.until(() => garden.entrance.active, 3, `${round}: act 4 opens with her entrance`);
      expect(sim.projectiles.filter((q) => q.view().owner === 'enemy' && !q.view().stuck), `${round}: nothing of theirs flies`).toEqual([]);
      expect([theirs.alive(), stuck.alive(), his.alive()], `${round}: cut; what is stuck and what is his stay`).toEqual([false, true, true]);
      expect([sim.projectiles.includes(stuck), sim.projectiles.includes(his)]).toEqual([true, true]);
      for (const q of [stuck, his]) q.cut();
      const spec = garden.entrance.current!, she = p.enemy(W.sorceress)!, at = sim.time, high = she.pos.y;
      expect(spec).toMatchObject({ id: 'garden-sorceress', keeperId: W.sorceress });
      expect(spec.duration).toBeGreaterThanOrEqual(2.3);
      expect(off(spec.camPos, { x: entry.to.x + 4.5, y: entry.to.y + 0.75, z: entry.to.z }), 'from the east, low').toBeLessThan(1e-6);
      expect(off(spec.lookAt, { ...entry.to, y: entry.to.y + 2.8 })).toBeLessThan(1e-6);
      expect(garden.entranceActors.has(W.sorceress)).toBe(true);
      expect(high, `${round}: she starts over the balcony`).toBeGreaterThan(over.y + 1);
      p.until(() => garden.entrance.progress >= 0.45, 3, `${round}: half of it`);
      expect(she.pos.y).toBeLessThan(high - 0.5);
      expect(she.pos.y).toBeGreaterThan(over.y + 0.1);
      p.until(() => !garden.entrance.active, 3, `${round}: it ends`);
      expect([sim.time, p.living(ACT4), p.rises, p.wisps().length], `${round}: time stood still, and nobody of hers is there yet`).toEqual([at, [], [], 0]);
      expect(off(she.pos, over), `${round}: she hangs over the duel's ground`).toBeLessThan(0.6);

      // HER WISPS: three, at the lake's edge
      p.go(lakeside());
      p.face(WEST);
      p.until(() => p.rises.length === 3, 3, `${round}: three wisps rise`);
      for (const { pos, far } of p.rises) {
        expect(far, `${round}: not beside him`).toBeGreaterThanOrEqual(5 - 1e-6);
        expect(onGround(ground, pos.x, pos.z), `${round}: on the battle's ground`).toBe(true);
        // (a low stone may hide the place itself from him: then it is the next one beside it)
        expect(Math.min(...stage.wisps.map((w) => off(w, pos))), `${round}: at the lake's edge`).toBeLessThan(4);
      }
      p.step();
      expect(p.wisps().length, `${round}: they are in the game`).toBe(3);

      // HER WAVE: two whites and two reds down the walls, and a wisp for one who falls
      p.go(middle());
      p.face(0);
      p.until(() => W.wave4.whites.every((id) => p.lands.some((l) => l.id === id)), 20, `${round}: both whites land`);
      p.until(() => p.living(W.wave4.reds).length === 2, 20, `${round}: both reds`);
      p.until(() => W.wave4.reds.every((id) => p.enemy(id)!.pos.y < floor + 2), 10, `${round}: they are down`);
      expect(p.rises.length, `${round}: nobody has fallen, no wisp more`).toBe(3);
      p.fell([W.wave4.whites[0]]);
      p.until(() => p.rises.length === 4, 5, `${round}: one more for the white`);
      expect([p.state(), p.living([W.sorceress]), p.heals.length], `${round}: only keepers give hearts`).toEqual(['fighting', [W.sorceress], 2]);

      if (last) break;
      p.die();
      asBefore(p, 'after a death in act 4');
      expect([p.state(), p.lamps, p.told]).toEqual(['waiting', [false, true], [true, false]]);
    }
    // SHE FALLS
    player.health.hp = 1;
    p.winIt();
    expect([p.heals, player.hp()]).toEqual([[KEEPER_HEAL_PIPS, KEEPER_HEAL_PIPS, KEEPER_HEAL_PIPS], 1 + KEEPER_HEAL_PIPS]);
    expect(p.battles.saved().battles).toEqual([G]);
    p.until(() => !p.living(LATE).length && !p.wisps().length, 4, 'whoever is left has gone, the wisps too');
    for (let n = 0; n < 3 / FIXED_DT; n++) p.step();
    expect([p.rises.length, p.wisps().length], 'and none rises any more').toEqual([4, 0]);
    expect([garden.gateOpen, p.count]).toEqual([true, { resets: 0, wins: 1, entrances: 6 }]);
  }, T);

  it('ten seconds outside in act 4: her wisps are gone too, and rise anew the next time', () => {
    const p = page({ acts: 4, noWave: true, opensAt: 4 });
    /** Into act 4, until three more wisps have risen. */
    const toWisps = (): void => {
      const before = p.rises.length;
      p.face(0);
      p.go(middle());
      p.until(() => p.garden.entrance.active, 4, 'act 4 opens');
      p.until(() => !p.garden.entrance.active, 4, 'her entrance ends');
      p.go(lakeside());
      p.face(WEST);
      p.until(() => p.rises.length === before + 3, 3, 'three wisps rise');
      p.step();
      expect(p.wisps().length).toBe(3);
    };
    toWisps();
    p.go(outside());
    p.until(() => p.count.resets > 0, 11, 'it starts over');
    asBefore(p, 'after ten seconds outside');
    toWisps();
  }, T);

  it("the pagoda's lamps: lit until the last of the three archers falls, and lit again as the battle starts over", () => {
    const p = page();
    expect([p.garden.pagodaLit, p.lamps]).toEqual([true, []]);
    p.go(middle());
    p.until(() => p.state() === 'fighting', 1, 'it begins');
    p.fell(W.tower.slice(0, 2));
    expect([p.garden.pagodaLit, p.lamps], 'one archer is left').toEqual([true, []]);
    p.fell(W.tower);
    expect([p.garden.pagodaLit, p.lamps]).toEqual([false, [false]]);
    p.go(outside());
    p.until(() => p.count.resets > 0, 11, 'it starts over');
    expect(p.lamps).toEqual([false, true]);
    asBefore(p, 'after ten seconds outside');
    p.step();
    expect(p.lamps, 'and they stay lit').toEqual([false, true]);
  }, T);

  it('the previews &act=2, &act=3 and &act=4: that act opens as he steps in, the archers alive, nobody missing, also after a death', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      for (const act of [2, 3, 4] as const) {
        const p = page({ acts: act, noWave: true, opensAt: act }), before = p.keepers.slice(0, -1);
        for (const again of [false, true]) {
          const why = `&act=${act}${again ? ', after a death' : ''}`;
          asBefore(p, why);
          p.player.health.hp = 1;
          p.go(middle());
          p.until(() => p.garden.entrance.active, act > 3 ? 4 : 2, `${why}: it opens`); // (a second for each act passed over)
          expect(p.garden.entrance.current!.keeperId, why).toBe(p.keepers.at(-1));
          expect([p.garden.gateOpen, p.living(W.tower), p.living(W.wave1)], why).toEqual([true, [...W.tower], []]);
          expect([p.living(COMPANY), p.living(before)], `${why}: of the act before nobody`).toEqual([act > 2 ? [] : [...COMPANY], []]);
          expect(p.living(ACT3), `${why}: nobody of act 3 yet, or at all`).toEqual([]);
          p.until(() => !p.garden.entrance.active, 4, `${why}: the entrance ends`);
          // (longer than a member may be missing)
          for (let n = 0; n < 4 / FIXED_DT; n++) p.step();
          expect([p.state(), p.count.resets, p.heals, p.garden.pagodaLit], why).toEqual(['fighting', 0, [], true]);
          if (act > 3) expect(p.sim.actors.filter((a) => ACT3.includes(a.id)).length, `${why}: the wave passed over never comes`).toBe(0);
          if (!again) p.die();
        }
        p.player.health.hp = 1;
        p.winIt();
        expect(p.heals, 'only the keeper he fought').toEqual([KEEPER_HEAL_PIPS]);
      }
      expect(errors.mock.calls.filter(([m]) => String(m).startsWith('[battle'))).toEqual([]);
    } finally {
      errors.mockRestore();
    }
  }, T);
});
