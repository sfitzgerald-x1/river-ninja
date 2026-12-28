import { describe, expect, it, vi } from 'vitest';
import { createArcher } from '../mechanics/archer';
import { createBandit } from '../mechanics/bandit';
import { createCombatKit } from '../mechanics/combat';
import { createNinja, prepareNav } from '../mechanics/enemies';
import { createHeavy } from '../mechanics/heavy';
import { createPhantom } from '../mechanics/phantom';
import { createPlayer } from '../mechanics/player';
import type { EnemyFactory } from '../mechanics/shared/enemy';
import { AWAY_MAX_S, AWAY_S, BarredGates, PUT_BACK_TRIES, SETTLED_S, STRANDED_S, canWalkToPost, EDGE_M, FALLEN_M, FIGHT_S, LIFT_CLEAR_S, OUT_S, STALL_ALERT_S, STALL_MAX_S, STALL_OPEN_S, barredGateProblems, courtFloor, holdsCourt, memberIds } from './barredGates';
import type { Actor, BarredGate, EnemySpawn, GameEvents, Level } from './contract';
import { FIXED_DT } from './contract';
import { GateController } from './gates';
import { emptyInput } from './input';
import { box3, type Box3, type Vec3 } from './math';
import { PhysicsWorld } from './physics';
import { Sim } from './sim';
import { terrainFromFn } from './terrain';
import { WALK_M } from './walkAreas';

// A small court (x, z -10..10, floor 0) whose north bar stands at z 10..10.5; a boss fort far to the east.
const COURT = box3(-10, -0.5, -10, 10, 3, 10);
const BAR = box3(-2, 0, 10, 2, 4, 10.5);
/** Where a second gate stands: the court's south side. */
const SOUTH = box3(-2, 0, -10.5, 2, 4, -10);
const BAR_SPOT = box3(-0.3, 0.5, 10.1, 0.3, 1.5, 10.4);
const DOOR = box3(60, 0, -5, 61, 4, 5);
const DOOR_SPOT = box3(60.2, 0.5, -0.3, 60.8, 1.5, 0.3);
const spawn = (id: number, groupId: number, extra: Partial<EnemySpawn> = {}): EnemySpawn => ({ id, kind: 'ninja', pos: { x: 0, y: 0, z: 0 }, yaw: 0, groupId, ...extra });

function level(gates: BarredGate[] | undefined = [{ id: 7, bar: [BAR], court: COURT, groups: [40] }]): Level {
  return {
    terrain: terrainFromFn(-100, -100, 2, 101, 101, () => 0),
    solids: [{ id: 1, box: box3(5, 0, 5, 9, 3, 9), material: 'stone' }],
    zones: [],
    rivers: [],
    decor: [],
    checkpoints: [],
    bounds: box3(-100, -20, -100, 100, 60, 100),
    spawns: {
      player: { x: 0, y: 0, z: -5 },
      playerYaw: 0,
      enemies: [spawn(101, 40), spawn(102, 40), spawn(103, 41), spawn(900, 90, { kind: 'shogun', fortId: 1 }), spawn(901, 90)],
    },
    forts: [{ id: 1, name: 'Hall', bounds: box3(50, 0, -20, 90, 10, 20), courtyard: box3(61, 0, -15, 85, 6, 15), entrances: [], bossSpawnId: 900, gate: DOOR }],
    ...(gates ? { barredGates: gates } : {}),
  } as unknown as Level;
}

/** The same court with walls all round it, whose only ways through are its gates. (Without them the ground lies open, and whoever
 *  is outside can walk back in round the bars.) */
function walled(gates?: BarredGate[]): Level {
  const lv = level(gates);
  const walls = [box3(-10.5, 0, 10, -2, 6, 10.5), box3(2, 0, 10, 10.5, 6, 10.5), box3(-10.5, 0, -10, -10, 6, 10), box3(10, 0, -10, 10.5, 6, 10), box3(-10.5, 0, -10.5, -2, 6, -10), box3(2, 0, -10.5, 10.5, 6, -10)];
  if (!gates?.some((g) => g.bar.includes(SOUTH))) walls.push(box3(-2, 0, -10.5, 2, 6, -10));
  walls.forEach((b, i) => lv.solids.push({ id: 200 + i, box: b, material: 'stone' }));
  return lv;
}

/** The same court with a closed-off cell at floor height (interior x -8..-5, z 4..7). */
function cellLevel(): Level {
  const lv = level();
  const walls = [box3(-8.5, 0, 3.5, -8, 5, 7.5), box3(-5, 0, 3.5, -4.5, 5, 7.5), box3(-8.5, 0, 3.5, -4.5, 5, 4), box3(-8.5, 0, 7, -4.5, 5, 7.5)];
  walls.forEach((b, i) => lv.solids.push({ id: 50 + i, box: b, material: 'stone' }));
  return lv;
}
const IN_CELL = { x: -6.5, y: 0, z: 5.5 };

interface Body extends Actor {
  pos: Vec3;
  life: number;
  up: boolean;
  left: boolean;
}
function body(id: number, pos: Vec3, faction: 'player' | 'enemy' = 'enemy'): Body {
  const b = {
    id,
    faction,
    kind: faction === 'player' ? 'player' : 'ninja',
    pos: { ...pos },
    vel: { x: 0, y: 0, z: 0 },
    yaw: 0,
    life: 30,
    up: true,
    left: false,
    bounds: (): Box3 => box3(b.pos.x - 0.35, b.pos.y, b.pos.z - 0.35, b.pos.x + 0.35, b.pos.y + 1.7, b.pos.z + 0.35),
    alive: () => b.up && b.life > 0,
    hp: () => b.life,
    maxHp: () => 30,
    awareness: () => 'unaware',
    gone: () => b.left,
    update: () => undefined,
  };
  return b as unknown as Body;
}

function rig(lv = level(), opened?: number[]) {
  const sim = new Sim(lv);
  const warnings: string[] = [];
  const barred = new BarredGates(sim, { ...(opened ? { opened } : {}), warn: (m) => warnings.push(m) });
  const gates = new GateController(sim, { extraSolids: () => barred.solids() });
  barred.composeWith(() => gates.refresh());
  const player = body(1, { x: 0, y: 0, z: -5 }, 'player');
  const a = body(101, { x: -4, y: 0, z: 0 });
  const b = body(102, { x: 4, y: 0, z: 0 });
  for (const x of [player, a, b]) sim.add(x);
  const events: GameEvents['barredGate'][] = [];
  const solidAtEvent: boolean[] = [];
  sim.events.on('barredGate', (e) => {
    events.push(e);
    solidAtEvent.push(!sim.physics.isFree(BAR_SPOT));
  });
  const run = (seconds: number, each?: (t: number) => void) => {
    for (let i = 0; i < Math.round(seconds / FIXED_DT); i++) {
      each?.(i * FIXED_DT);
      sim.step(emptyInput(), FIXED_DT);
      gates.step();
      barred.step();
    }
  };
  return { sim, barred, gates, player, a, b, events, solidAtEvent, warnings, run, shut: () => !sim.physics.isFree(BAR_SPOT) };
}

describe('barred gates: the rule', () => {
  it('bars block from load, lift one full second after the last member falls, once, collision first', () => {
    const r = rig();
    expect(r.shut()).toBe(true);
    expect(r.sim.physics.dynamicSolids().every((s) => s.slideTop === true)).toBe(true);
    r.a.life = 0;
    r.run(5);
    expect(r.shut()).toBe(true); // one is left
    r.b.life = 0;
    r.run(LIFT_CLEAR_S - 0.1);
    expect(r.shut()).toBe(true);
    r.run(0.2);
    expect(r.shut()).toBe(false);
    expect(r.events).toEqual([{ gateId: 7, pos: { x: 0, y: 2, z: 10.25 }, liftIn: 1.2 }]);
    expect(r.solidAtEvent).toEqual([false]);
    r.a.life = 30; // even a member back in the court never re-bars it
    r.run(3);
    expect(r.shut()).toBe(false);
    expect(r.events).toHaveLength(1);
    expect(r.warnings).toEqual([]);
  });

  it('counts only authored floor members: no other group, runtime actor, boss or escort; a vanished phantom still counts', () => {
    const lv = level([{ id: 7, bar: [BAR], court: COURT, groups: [40, 90] }]);
    expect([...memberIds(lv, lv.barredGates![0])]).toEqual([101, 102]);
    const r = rig(lv);
    for (const id of [103, 900, 901, 10_004]) r.sim.add(body(id, { x: 0, y: 0, z: 0 }));
    r.a.life = 0;
    r.b.up = false; // vanished: alive() false, hp left
    r.run(3);
    expect(r.shut()).toBe(true);
    r.b.life = 0;
    r.run(LIFT_CLEAR_S + 0.1);
    expect(r.shut()).toBe(false);
  });

  it('`only`: of its groups, just the named ones count; the others may live on', () => {
    const def: BarredGate = { id: 7, bar: [BAR], court: COURT, groups: [40], only: [101] }, lv = level([def]);
    expect([...memberIds(lv, def)]).toEqual([101]);
    expect(barredGateProblems(lv)).toEqual([]);
    const r = rig(lv);
    r.b.life = 0;
    r.run(3);
    expect(r.shut()).toBe(true);
    r.b.life = 30;
    r.a.life = 0;
    r.run(LIFT_CLEAR_S + 0.1);
    expect(r.shut()).toBe(false);
  });

  it('`only`: a wrong id is reported; an empty list is reported and never opens the gate', () => {
    const def: BarredGate = { id: 7, bar: [BAR], court: COURT, groups: [40], only: [101, 103] };
    expect(barredGateProblems(level([def]))).toEqual([expect.stringContaining('#103')]);
    const lv = level([{ ...def, only: [] }]);
    expect(barredGateProblems(lv)).toEqual([expect.stringContaining('waits for nobody')]);
    const r = rig(lv);
    r.a.life = r.b.life = 0;
    r.barred.restore();
    r.run(5);
    expect(r.shut()).toBe(true);
  });

  it('a member with no body (unseen, unhittable, hp full) holds the gate the whole time, and the 90 s alert reaches it', () => {
    const r = rig();
    r.a.life = 0;
    r.b.up = false; // alive() false until it rises
    let noticed = 0;
    (r.b as unknown as { notice: () => void }).notice = () => void noticed++;
    r.run(STALL_ALERT_S + STALL_OPEN_S * 2);
    expect(noticed).toBeGreaterThan(5);
    expect(r.shut()).toBe(true);
  });

  it('holdsCourt: enemy code asks the same test with only a court box, no gate needed; asking twice a step changes nothing', () => {
    const lv = level();
    delete lv.barredGates; // a court without a gate
    const r = rig(lv);
    const ask = () => holdsCourt(r.sim, COURT, r.b);
    r.b.up = false; // no body: it holds
    r.run(OUT_S + 1, () => void ask());
    expect(ask()).toBe(true);
    r.b.pos = { x: 7, y: 3, z: 7 }; // on the block
    r.run(OUT_S - 0.1, () => (ask(), ask()));
    expect(ask()).toBe(true);
    r.run(0.2, () => void ask());
    expect(ask()).toBe(false);
    r.b.pos = { x: 4, y: 0, z: 0 }; // back down: it holds again
    expect(ask()).toBe(true);
    r.b.pos = { x: 7, y: 3, z: 7 };
    ask();
    r.run(OUT_S * 2); // nobody asked for a while: the clock starts afresh
    expect(ask()).toBe(true);
    r.b.pos = { x: 14, y: 0, z: 0 };
    expect(ask()).toBe(false);
  });

  it('two gates of one court lift on the same step', () => {
    const second = box3(-10.5, 0, -2, -10, 4, 2);
    const r = rig(level([{ id: 7, bar: [BAR], court: COURT, groups: [40] }, { id: 8, bar: [second], court: COURT, groups: [40], liftTime: 2 }]));
    r.a.life = r.b.life = 0;
    r.run(LIFT_CLEAR_S + 0.1);
    expect(r.events.map((e) => [e.gateId, e.liftIn])).toEqual([[7, 1.2], [8, 2]]);
    expect(r.sim.physics.dynamicSolids()).toHaveLength(0);
  });

  it('level faults: a gate that waits for nobody, or for a hidden blade or bandit', () => {
    const lv = level([{ id: 7, bar: [BAR], court: COURT, groups: [40] }, { id: 8, bar: [BAR], court: COURT, groups: [90, 555] }]);
    expect(barredGateProblems(lv)).toEqual([expect.stringContaining('[barred gate 8] waits for nobody')]);
    lv.spawns.enemies[0].ambush = { at: { x: 0, y: 0, z: 0 }, radius: 3 };
    expect(barredGateProblems(lv)[0]).toContain('enemy 101');
    lv.spawns.enemies[0].class = 'phantom'; // wakes with its group's cue
    expect(barredGateProblems(lv)).toHaveLength(1);
  });

  it('a level without barred gates gets no solids and no events', () => {
    const lv = level();
    delete lv.barredGates;
    const r = rig(lv);
    r.a.life = r.b.life = 0;
    r.run(3);
    expect(r.sim.physics.dynamicSolids()).toHaveLength(0);
    expect(r.events).toEqual([]);
  });
});

describe('barred gates and boss doors share one solid list', () => {
  it('a boss door that closes and reopens leaves every bar in place', () => {
    const r = rig();
    r.player.pos = { x: 70, y: 0, z: 0 };
    r.sim.events.emit('bossEngaged', { enemyId: 900, fortId: 1, name: 'S' });
    r.run(0.1);
    expect(r.gates.isClosed(1)).toBe(true);
    expect(r.shut()).toBe(true);
    r.sim.events.emit('bossDisengaged', { enemyId: 900, fortId: 1 });
    expect(r.sim.physics.isFree(DOOR_SPOT)).toBe(true);
    expect(r.shut()).toBe(true);
  });

  it('a bar that lifts leaves the closed boss door alone', () => {
    const r = rig();
    r.player.pos = { x: 70, y: 0, z: 0 };
    r.sim.events.emit('bossEngaged', { enemyId: 900, fortId: 1, name: 'S' });
    r.run(0.1);
    r.a.life = r.b.life = 0;
    r.run(LIFT_CLEAR_S + 0.1);
    expect(r.shut()).toBe(false);
    expect(r.gates.isClosed(1)).toBe(true);
    expect(r.sim.physics.isFree(DOOR_SPOT)).toBe(false);
  });
});

describe('barred gates: resume', () => {
  it('saved gates are open from construction and announce one restored snapshot; unknown ids are ignored', () => {
    const r = rig(level(), [7, 99]);
    expect(r.shut()).toBe(false);
    expect(r.events).toEqual([]);
    r.barred.restore();
    expect(r.events).toEqual([{ gateId: 7, pos: { x: 0, y: 2, z: 10.25 }, liftIn: 1.2, restored: true }]);
    r.run(3);
    expect(r.events).toHaveLength(1);
    expect(r.barred.openedIds()).toEqual([7]);
  });

  it('a load with the court already empty (an older save) opens it at once; an occupied court stays shut', () => {
    const full = rig();
    full.barred.restore();
    expect(full.shut()).toBe(true);
    expect(full.events).toEqual([]);
    const r = rig();
    r.sim.actors = r.sim.actors.filter((x) => x === r.player);
    r.barred.restore();
    expect(r.shut()).toBe(false);
    expect(r.events.map((e) => e.restored)).toEqual([true]);
  });
});

describe('never softlocked: a gate cannot stay shut with nobody reachable holding it', () => {
  const last = () => {
    const r = rig(walled());
    r.a.life = 0;
    return r;
  };

  it('an enemy that stays outside the court with no way back in: let go after 30 s; one that walks home in time still holds it', () => {
    const r = last();
    r.b.pos.x = 10 + EDGE_M + 0.01;
    r.run(AWAY_S - 0.1);
    expect(r.shut()).toBe(true);
    r.run(LIFT_CLEAR_S + 0.3);
    expect(r.shut()).toBe(false);
    expect(r.warnings).toEqual([expect.stringContaining('outside the court')]);
    const home = last();
    for (let i = 0; i < 4; i++) {
      home.b.pos.x = 14;
      home.run(AWAY_S - 1);
      home.b.pos.x = 4;
      home.run(1);
    }
    expect(home.shut()).toBe(true);
  });

  it('outside with no way back in, a hit or an attack keeps him in the fight, but for 90 s at most (an archer behind the wall)', () => {
    const shoots = last();
    shoots.b.pos.x = 14;
    const shot = (t: number) => {
      if (Math.abs(t % 2) < FIXED_DT / 2) shoots.sim.events.emit('enemyTelegraph', { enemyId: 102, pos: { ...shoots.b.pos }, kind: 'throw', duration: 0.5 });
    };
    shoots.run(AWAY_MAX_S - 0.1, shot);
    expect(shoots.shut()).toBe(true);
    shoots.run(LIFT_CLEAR_S + 0.3, shot);
    expect(shoots.shut()).toBe(false);
    const fights = last();
    fights.b.pos.x = 14;
    const hits = (t: number) => {
      if (Math.abs(t % 20) < FIXED_DT / 2) fights.sim.events.emit('hit', { attackerId: 102, targetId: 1, damage: 1, killed: false } as GameEvents['hit']);
    };
    fights.run(AWAY_MAX_S - 0.1, hits);
    expect(fights.shut()).toBe(true);
    fights.run(LIFT_CLEAR_S + 0.3); // 90 s of hitting him from out there, and that is the end of it
    expect(fights.shut()).toBe(false);
  });

  it('he leads the last one out and stays out: no lift behind him; he comes back without it: 30 s from there', () => {
    const r = last();
    r.player.pos = { x: 30, y: 0, z: 0 };
    r.b.pos = { x: 25, y: 0, z: 0 };
    r.run(60);
    expect(r.shut()).toBe(true);
    r.player.pos = { x: 0, y: 6, z: 0 }; // back, up on a walk
    r.run(AWAY_S - 1);
    r.player.pos = { x: 30, y: 0, z: 0 }; // and out again: afresh
    r.run(1);
    r.player.pos = { x: 0, y: 0, z: -5 };
    r.run(AWAY_S - 0.1);
    expect(r.shut()).toBe(true);
    r.run(LIFT_CLEAR_S + 0.3);
    expect(r.shut()).toBe(false);
  });

  it('knocked out by his launcher while he stays inside: not within 10 s of the hit, and then the full 30 s', () => {
    const r = last();
    r.sim.events.emit('hit', { attackerId: 1, targetId: 102, damage: 1, killed: false } as GameEvents['hit']);
    r.b.pos = { x: 16, y: 0, z: 0 };
    r.run(FIGHT_S + AWAY_S - 0.1);
    expect(r.shut()).toBe(true);
    r.run(LIFT_CLEAR_S + 0.3);
    expect(r.shut()).toBe(false);
  });

  it('a pit inside the footprint: standing on its floor, 8 m down, it holds the gate; 3 m beneath that floor it has fallen', () => {
    const lv = level();
    (lv as { terrain: Level['terrain'] }).terrain = terrainFromFn(-100, -100, 2, 101, 101, (x, z) => (x >= -9 && x <= -1 && z >= -4 && z <= 4 ? -8 : 0));
    const r = rig(lv);
    r.a.life = 0;
    r.b.pos = { x: -5, y: -8, z: 0 };
    r.run(60);
    expect(r.shut()).toBe(true);
    r.b.pos.y = -8 - FALLEN_M - 0.1;
    r.run(OUT_S - 0.1);
    expect(r.shut()).toBe(true);
    r.run(LIFT_CLEAR_S + 0.3);
    expect(r.shut()).toBe(false);
  });

  it('an enemy that falls through the world, or whose position breaks (NaN): after OUT_S, even just after a hit', () => {
    const cases: [string, Vec3][] = [['beside the court', { x: 14, y: -FALLEN_M - 0.1, z: 0 }], ['through the world', { x: 4, y: -500, z: 0 }], ['no position', { x: 4, y: NaN, z: 0 }]];
    for (const [what, at] of cases) {
      const r = last();
      r.sim.events.emit('hit', { attackerId: 1, targetId: 102, damage: 1, killed: false } as GameEvents['hit']); // the blow that threw him
      r.b.pos = { ...at };
      r.run(OUT_S - 0.1);
      expect(r.shut(), what).toBe(true);
      r.run(LIFT_CLEAR_S + 0.3);
      expect(r.shut(), what).toBe(false);
    }
  });

  it('an enemy stuck in a wall stops counting after OUT_S, named in the console; brushing a wall never does', () => {
    const r = last();
    r.b.pos = { x: 7, y: 0, z: 7 }; // inside the stone block
    r.run(OUT_S - 0.1);
    expect(r.shut()).toBe(true);
    r.run(LIFT_CLEAR_S + 0.3);
    expect(r.shut()).toBe(false);
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toContain('enemy 102');
    const brush = last();
    brush.b.pos = { x: 4.8, y: 0, z: 7 };
    brush.run(OUT_S + 3);
    expect(brush.shut()).toBe(true);
  });

  it('an enemy on a ledge he cannot reach, inside the floor band', () => {
    const r = last();
    r.b.pos = { x: 7, y: 3, z: 7 }; // on top of the 3 m block
    r.run(OUT_S - 0.1);
    expect(r.shut()).toBe(true);
    r.run(LIFT_CLEAR_S + 0.3);
    expect(r.shut()).toBe(false);
    expect(r.warnings[0]).toContain('off the reachable floor');
  });

  it('an ambush whose members never rise: alerted at 90 s; in the open he can walk up and end it, and in a closed-off cell the gate opens 60 s later', () => {
    const open = rig();
    const noticed: number[] = [];
    for (const x of [open.a, open.b]) (x as unknown as { notice: () => void }).notice = () => void noticed.push(x.id);
    open.run(STALL_ALERT_S - 0.1);
    expect(noticed).toEqual([]);
    open.run(0.2);
    expect(noticed).toEqual([101, 102]);
    open.run(STALL_OPEN_S * 3);
    expect(open.shut()).toBe(true); // both stand on his own floor: never free for waiting
    open.a.life = open.b.life = 0;
    open.run(LIFT_CLEAR_S + 0.1);
    expect(open.shut()).toBe(false);

    const r = rig(cellLevel());
    r.a.life = 0;
    r.b.pos = { ...IN_CELL };
    r.run(STALL_ALERT_S + STALL_OPEN_S - 1);
    expect(r.shut()).toBe(true);
    r.run(1.2);
    expect(r.shut()).toBe(false);
    expect(r.warnings[0]).toContain('FAULT');
    expect(r.warnings[0]).toContain('enemy 102');
  });

  it('an enemy knocked into the air counts all the way; landing outside for good opens it', () => {
    const r = last();
    r.run(0.8, () => (r.b.pos.y = 6)); // above the floor band
    r.b.pos.y = 0;
    r.run(2);
    expect(r.shut()).toBe(true); // he landed back in the court, where he can be fought
    r.b.pos.y = 6;
    r.run(0.5);
    r.b.pos = { x: 14, y: 0, z: 0 };
    r.run(AWAY_S + LIFT_CLEAR_S + 0.1);
    expect(r.shut()).toBe(false);
  });

  it('an enemy removed from the sim (gone, or taken out on a resume)', () => {
    const r = last();
    r.b.left = true;
    r.run(LIFT_CLEAR_S + 0.1);
    expect(r.shut()).toBe(false);
    const s = last();
    s.sim.actors = s.sim.actors.filter((x) => x !== s.b);
    s.run(LIFT_CLEAR_S + 0.1);
    expect(s.shut()).toBe(false);
  });

  it('healing back and forth is not progress: a member he cannot reach still opens it', () => {
    const r = rig(cellLevel());
    r.a.life = 0;
    r.b.pos = { ...IN_CELL };
    r.run(STALL_ALERT_S + STALL_OPEN_S + 2, (t) => (r.b.life = 20 + (Math.floor(t) % 2) * 10));
    expect(r.shut()).toBe(false);
  });
});

describe('counted by identity: stepping up on a wall never opens a gate', () => {
  // (the palace's drill yard, 2026-12-22: the reds dead, the player on the wall-walk, both whites up there swinging at him; the
  // gate counted only the floor band and lifted after 6.35 s)
  const UP = [{ x: 9, y: 3.1, z: -9 }, { x: 0, y: 6, z: 0 }, { x: -9, y: 14, z: 9 }];
  it('members on a walk, a roof or in the air over the court hold it, with the player beside them or on the floor', () => {
    for (const at of UP)
      for (const him of [{ x: at.x, y: at.y, z: at.z + 0.8 }, { x: 0, y: 0, z: -5 }]) {
        const r = rig();
        r.a.life = 0;
        r.b.pos = { ...at };
        r.player.pos = { ...him };
        r.run(60);
        expect(r.shut(), `${JSON.stringify(at)} him ${JSON.stringify(him)}`).toBe(true);
        r.b.life = 0;
        r.run(LIFT_CLEAR_S + 0.1);
        expect(r.shut()).toBe(false);
      }
  });

  it("a deck that overhangs the footprint (the drill yard's W2, 2.8 m) belongs to the court, hits or not", () => {
    for (const at of [{ x: 10 + EDGE_M - 0.2, y: 3.5, z: 0 }, { x: 0, y: 0, z: -10 - EDGE_M + 0.2 }]) {
      const r = rig();
      r.a.life = 0;
      r.b.pos = { ...at };
      r.run(AWAY_MAX_S - 5);
      expect(r.shut()).toBe(true);
    }
  });

  it("on that deck behind a battlement stone he looks over (W2's, 1.2 m): still the court's", () => {
    const lv = level();
    lv.solids.push({ id: 60, box: box3(10, 3.5, -10, 10.5, 4.7, 10), material: 'stone' });
    const r = rig(lv);
    r.a.life = 0;
    r.b.pos = { x: 12, y: 3.5, z: 0 };
    r.run(AWAY_S * 2);
    expect(r.shut()).toBe(true);
  });

  it('behind a wall or behind the bars, one step outside is outside: let go after 30 s', () => {
    for (const at of [{ x: 11, y: 0, z: 0 }, { x: 0, y: 0, z: 11 }]) {
      const r = rig(walled());
      r.a.life = 0;
      r.b.pos = { ...at };
      r.run(AWAY_S - 0.1);
      expect(r.shut()).toBe(true);
      r.run(LIFT_CLEAR_S + 0.3);
      expect(r.shut()).toBe(false);
    }
  });

  it('one left up there where nobody can get to him opens it by the stalled rule alone, never sooner', () => {
    const r = rig();
    r.a.life = 0;
    r.b.pos = { x: 9, y: 6, z: -9 };
    r.run(STALL_ALERT_S + STALL_OPEN_S - 1);
    expect(r.shut()).toBe(true);
    r.run(1.2);
    expect(r.shut()).toBe(false);
    expect(r.warnings[0]).toContain('FAULT');
  });

  it('in the band but off the reachable floor: held for as long as he fights from there, and OUT_S after the last FIGHT_S', () => {
    const r = rig();
    r.a.life = 0;
    r.b.pos = { x: 7, y: 3, z: 7 }; // on top of the 3 m block
    const swing = () => r.sim.events.emit('enemyTelegraph', { enemyId: 102, pos: { ...r.b.pos }, kind: 'throw', duration: 0.5 });
    r.run(60, (t) => {
      if (Math.abs(t % 6) < FIXED_DT / 2) swing();
    });
    expect(r.shut()).toBe(true);
    swing();
    r.run(FIGHT_S + OUT_S - 0.1);
    expect(r.shut()).toBe(true);
    r.run(LIFT_CLEAR_S + 0.3);
    expect(r.shut()).toBe(false);
  });

  it('a hidden group still asks for the floor only: a red on a roof does not keep it from rising', () => {
    const r = rig();
    r.b.pos = { x: 0, y: 6, z: 0 };
    r.run(1);
    expect(holdsCourt(r.sim, COURT, r.b)).toBe(false);
    r.a.life = 0;
    r.run(10);
    expect(r.shut()).toBe(true);
  });
});

describe('never free for waiting', () => {
  it('withdrawn for want of a place: resting where they cannot reach him never opens the gate, and the cell opens it again once nobody is', () => {
    const r = rig(cellLevel());
    r.a.life = 0;
    r.b.pos = { ...IN_CELL }; // no way on foot between the two, so only the last clock keeps the gate
    let away = true;
    (r.b as unknown as { withdrawn: () => boolean }).withdrawn = () => away;
    r.run(200);
    expect(r.shut()).toBe(true);
    r.run(STALL_OPEN_S * 5);
    expect(r.shut()).toBe(true);
    away = false; // back in the fight, still cut off from him: the rule that lets him out runs as before
    r.run(STALL_OPEN_S - 1);
    expect(r.shut()).toBe(true);
    r.run(1.2);
    expect(r.shut()).toBe(false);
    // and one that dies withdrawn holds nothing
    const s = rig(cellLevel());
    s.a.life = 0;
    s.b.pos = { ...IN_CELL };
    (s.b as unknown as { withdrawn: () => boolean }).withdrawn = () => true;
    s.run(200);
    s.b.life = 0;
    s.run(LIFT_CLEAR_S + 0.1);
    expect(s.shut()).toBe(false);
  });

  it('the clocks pause while he is outside, above or dead, restart on a respawn, and an attack restarts the last one', () => {
    const r = rig(cellLevel());
    r.a.life = 0;
    r.b.pos = { ...IN_CELL };
    const total = STALL_ALERT_S + STALL_OPEN_S;
    r.player.pos.x = 30;
    r.run(total * 2);
    r.player.pos = { x: 0, y: 8, z: 0 }; // perched above the court
    r.run(total * 2);
    r.player.pos.y = 0;
    r.player.life = 0;
    r.run(total * 2);
    expect(r.shut()).toBe(true);
    r.player.life = 5;
    r.run(STALL_ALERT_S + 10);
    r.sim.events.emit('playerRespawn', { pos: { x: 0, y: 0, z: 0 } });
    r.run(total - 1);
    expect(r.shut()).toBe(true);
    r.sim.events.emit('hit', { attackerId: 102, targetId: 1, damage: 1, killed: false } as GameEvents['hit']);
    r.run(STALL_OPEN_S - 1);
    expect(r.shut()).toBe(true);
    r.run(1.2);
    expect(r.shut()).toBe(false);
  });

  // (the reviewer's staged case, 2026-12-22: a member up over the court with no way to it, a tell every 5 s that hits nobody,
  // held the gate for 240 s and would have for ever; archers on roofs behind gates are coming)
  const roof = (each: (r: ReturnType<typeof rig>) => void, every: number) => {
    const r = rig();
    r.a.life = 0;
    r.b.pos = { x: 9, y: 6, z: -9 };
    return { r, beat: (t: number) => void (Math.abs(t % every) < FIXED_DT / 2 && each(r)) };
  };
  const tell = (r: ReturnType<typeof rig>) => r.sim.events.emit('enemyTelegraph', { enemyId: 102, pos: { ...r.b.pos }, kind: 'throw', duration: 0.5 });
  it('one he cannot walk to that shoots and misses for ever does not hold it: the usual 90 + 60 s', () => {
    const { r, beat } = roof(tell, 5);
    r.run(STALL_ALERT_S + STALL_OPEN_S - 1, beat);
    expect(r.shut()).toBe(true);
    r.run(1.2, beat);
    expect(r.shut()).toBe(false);
  });

  it('one he cannot walk to that keeps hitting him holds it 150 s from the first call, and no longer', () => {
    const { r, beat } = roof((q) => q.sim.events.emit('hit', { attackerId: 102, targetId: 1, damage: 1, killed: false } as GameEvents['hit']), 20);
    r.run(STALL_ALERT_S + STALL_MAX_S - 1, beat);
    expect(r.shut()).toBe(true);
    r.run(1.2, beat);
    expect(r.shut()).toBe(false);
  });

  // (the palace's garden: whites searching the dry moat, 3 m down and outside the floor band, for as long as he rests above)
  it('down in a moat or up on a walk: with a way on foot it holds the gate however long he rests, without one 90 + 60 s', () => {
    const moat = (way: boolean) => {
      const lv = level();
      // a trench x -9..-3, z -8..8: a ramp down from its south end, or sheer all round
      (lv as { terrain: Level['terrain'] }).terrain = terrainFromFn(-100, -100, 1, 201, 201, (x, z) => (x < -8 || x > -4 || z < -8 || z > 8 ? 0 : way ? -3 * Math.min(1, (z + 8) / 8) : -3));
      return { lv, at: { x: -6, y: -3, z: 5 } };
    };
    const walk = (way: boolean) => {
      const lv = level();
      lv.solids.push({ id: 70, box: box3(-9, 0, -4, -7, 4.5, 8), material: 'stone' });
      if (way) for (let i = 0; i < 15; i++) lv.solids.push({ id: 71 + i, box: box3(-9, 0, -10 + i * 0.4, -7, 0.3 * (i + 1), -9.6 + i * 0.4), material: 'stone' });
      return { lv, at: { x: -8, y: 4.5, z: 5 } };
    };
    for (const [name, make] of [['moat', moat], ['walk', walk]] as const)
      for (const way of [true, false]) {
        const { lv, at } = make(way);
        const r = rig(lv);
        r.a.life = 0;
        r.b.pos = { ...at };
        r.player.pos = { x: 4, y: 0, z: -5 };
        r.run(STALL_ALERT_S + STALL_OPEN_S - 1);
        expect(r.shut(), `${name} ${way}`).toBe(true);
        r.run(way ? STALL_MAX_S * 2 : 1.2);
        expect(r.shut(), `${name} ${way}`).toBe(way);
      }
  });

  it('up where one plain jump leads (a 1.5 m rack, a roof 1.3 m above a walk) it holds the gate; up on 1.8 m it does not', () => {
    const on = (y: number, from = 0) => {
      const lv = level();
      if (from) lv.solids.push({ id: 80, box: box3(-9, 0, 0, -3, from, 8), material: 'stone' });
      for (let i = 0; from && i < 15; i++) lv.solids.push({ id: 81 + i, box: box3(-9, 0, -6 + i * 0.4, -7, 0.3 * (i + 1), -5.6 + i * 0.4), material: 'stone' });
      lv.solids.push({ id: 79, box: box3(-6, 0, 3, -4, y, 6), material: 'wood' });
      const r = rig(lv);
      r.a.life = 0;
      r.b.pos = { x: -5, y, z: 4.5 };
      r.player.pos = { x: 4, y: 0, z: -5 };
      r.run(STALL_ALERT_S + STALL_MAX_S + 60);
      return r.shut();
    };
    expect(on(1.5)).toBe(true);
    expect(on(5.8, 4.5)).toBe(true);
    expect(on(1.8)).toBe(false);
  });

  it('one on his own floor holds it however long: its attacks are a fight, and he can walk up to it', () => {
    const r = rig();
    r.a.life = 0;
    r.run((STALL_ALERT_S + STALL_MAX_S) * 2, (t) => void (Math.abs(t % 30) < FIXED_DT / 2 && tell(r)));
    expect(r.shut()).toBe(true);
  });
});

describe("the court's reachable floor", () => {
  it('a hop connects wherever the block lies on the grid, from any one side; a wall of any thickness never does', () => {
    const at = (solids: Box3[], p: Vec3) => {
      const lv = level();
      lv.solids = solids.map((b, i) => ({ id: 60 + i, box: b, material: 'stone' as const }));
      const f = courtFloor(new PhysicsWorld(lv), COURT);
      return { top: [...f(p)], ground: [...f({ x: -9, y: 0, z: -9 })] };
    };
    for (let k = 0; k < 12; k++) {
      const s = k * 0.05;
      const block = box3(-2 + s, 0, -2 + s, 2 + s, 1, 2 + s);
      expect(at([block], { x: s, y: 1, z: s }), `shift ${s}`).toEqual({ top: [1], ground: [1] });
      // walled off on every side but one: still up through that one
      for (let open = 0; open < 4; open++) {
        const tall = [box3(-2.1 + s, 0, -2 + s, -2 + s, 6, 2 + s), box3(2 + s, 0, -2 + s, 2.1 + s, 6, 2 + s), box3(-2 + s, 0, -2.1 + s, 2 + s, 6, -2 + s), box3(-2 + s, 0, 2 + s, 2 + s, 6, 2.1 + s)];
        expect(at([block, ...tall.filter((_, i) => i !== open)], { x: s, y: 1, z: s }).top, `shift ${s}, side ${open} open`).toEqual([1]);
        // … and with all four up, never
        if (open === 0) expect(at([block, ...tall], { x: s, y: 1, z: s }).top, `shift ${s}, closed`).toEqual([]);
      }
      // a 5 cm wall across the whole court keeps its two sides apart
      const split = at([box3(-10, 0, s, 10, 6, 0.05 + s)], { x: 0, y: 0, z: 5 });
      expect(split.top, `wall at ${s}`).not.toEqual(split.ground);
    }
  });

  it('follows stairs, low steps and one hop (a crate, a dais); not a ledge or a slide-off cap', () => {
    const lv = level();
    for (let i = 0; i < 6; i++) lv.solids.push({ id: 10 + i, box: box3(-9, 0, -9 + i * 0.4, -7, 0.3 * (i + 1), -8.6 + i * 0.4), material: 'stone' });
    lv.solids.push({ id: 20, box: box3(-9, 0, -6.6, -7, 1.8, -4), material: 'stone' }); // the landing at the stair's top
    lv.solids.push({ id: 21, box: box3(0, 0, -9, 2, 1.2, -7), material: 'wood' });
    lv.solids.push({ id: 22, box: box3(-1, 0, 5, 0.4, 0.3, 6.4), material: 'stone', slideTop: true });
    const on = courtFloor(new PhysicsWorld(lv), COURT);
    expect(on({ x: 0, y: 0, z: 0 }).size).toBe(1);
    expect(on({ x: -8, y: 1.8, z: -5 })).toEqual(on({ x: 0, y: 0, z: 0 })); // up the stairs, the same area
    expect(on({ x: 1, y: 1.2, z: -8 })).toEqual(on({ x: 0, y: 0, z: 0 })); // on the crate: he can hop up to it
    expect(on({ x: 7, y: 3, z: 7 }).size).toBe(0);
    expect(on({ x: -0.3, y: 1.4, z: 5.7 }).size).toBe(0);
    const cell = courtFloor(new PhysicsWorld(cellLevel()), COURT);
    expect(cell(IN_CELL).size).toBe(1);
    expect(cell(IN_CELL)).not.toEqual(cell({ x: 0, y: 0, z: 0 })); // a closed-off cell is its own area
  });
});

// The same rig with the real player, combat and enemy classes, in a walled court whose only way north is the bar.
describe('a gate with keepers who stand far apart', () => {
  // one wide court over three terraces with sheer sides: the gate's own (0 m), one 2 m up (x > 20), one 8 m up (x < -20)
  const WIDE = box3(-50, -0.5, -50, 50, 3, 50);
  const POSTS: Vec3[] = [{ x: 0, y: 0, z: 0 }, { x: 45, y: 2, z: -45 }, { x: -45, y: 8, z: -45 }];
  const GATE: BarredGate = { id: 7, bar: [BAR], court: WIDE, groups: [40, 41, 42], keepers: true };
  /** `room`: is there room at a keeper's post when he is put back? */
  function wide(gate: BarredGate = GATE, opened?: number[], alive = [101, 102, 103], room = () => true) {
    const lv = level([gate]);
    lv.terrain = terrainFromFn(-100, -100, 1, 201, 201, (x) => (x > 20 ? 2 : x < -20 ? 8 : 0));
    lv.solids = [{ id: 1, box: box3(8, 0, 20, 11, 6, 23), material: 'stone' }];
    lv.forts = [];
    lv.spawns.enemies = POSTS.map((pos, i) => spawn(101 + i, 40 + i, { pos }));
    const sim = new Sim(lv);
    const warnings: string[] = [];
    const backs: number[] = [];
    const woken: boolean[] = [];
    const putBack = (id: number, woke: boolean) => {
      backs.push(id);
      woken.push(woke);
      if (!room()) return false;
      sim.actors = sim.actors.filter((x) => x.id !== id);
      sim.add(body(id, POSTS[id - 101]));
      return true;
    };
    const barred = new BarredGates(sim, { ...(opened ? { opened } : {}), putBack, warn: (m) => warnings.push(m) });
    const player = body(1, { x: 0, y: 0, z: 7 }, 'player');
    sim.add(player);
    const calls: number[] = [];
    const men = POSTS.map((pos, i) => Object.assign(body(101 + i, pos), { notice: () => void calls.push(101 + i) }));
    for (const m of men) if (alive.includes(m.id)) sim.add(m);
    let lifts = 0;
    const released: number[] = [];
    sim.events.on('barredGate', (e) => { lifts++; released.push(...(e.released ?? [])); });
    const man = (id: number) => sim.actors.find((x) => x.id === id) as Body;
    const run = (seconds: number) => {
      for (let i = 0; i < Math.round(seconds / FIXED_DT); i++) {
        sim.step(emptyInput(), FIXED_DT);
        barred.step();
      }
    };
    return { sim, barred, player, men, man, calls, warnings, backs, woken, released, run, lifts: () => lifts, shut: () => !sim.physics.isFree(BAR_SPOT) };
  }

  it('never lifts for time or distance: ten minutes at the gate, then beside each camp; nobody is woken', { timeout: 60_000 }, () => {
    const r = wide();
    r.run(600);
    for (const m of r.men) {
      Object.assign(r.player.pos, { x: m.pos.x + 3, y: m.pos.y, z: m.pos.z + 3 });
      r.run(200);
    }
    expect([r.shut(), r.lifts(), r.calls, r.warnings]).toEqual([true, 0, [], []]);
    // (the same court without `keepers` would have woken them all, and let the far ones go)
    const plain = wide({ ...GATE, keepers: undefined });
    plain.run(200);
    expect(plain.calls.length + plain.warnings.length).toBeGreaterThan(0);
  });

  it('lifts one second after the last has fallen, in any order and however they died', () => {
    const r = wide();
    r.men[2].life = 0;
    r.run(5);
    r.men[0].left = true;
    r.run(5);
    expect(r.shut()).toBe(true);
    r.men[1].life = 0;
    r.run(LIFT_CLEAR_S - 0.1);
    expect(r.shut()).toBe(true);
    r.run(0.2);
    expect([r.shut(), r.lifts()]).toEqual([false, 1]);
  });

  it('stranded he comes back to his post and holds the gate again; with a way home he is left alone, wherever the player waits', { timeout: 60_000 }, () => {
    const r = wide();
    r.men[1].life = r.men[2].life = 0;
    Object.assign(r.men[0].pos, { x: 14, y: 0, z: 14 }); // on his own ground
    Object.assign(r.player.pos, { x: 9.5, y: 6, z: 21.5 }); // the player up on a 6 m block beside him
    r.run(STRANDED_S * 3);
    expect([r.shut(), r.backs]).toEqual([true, []]);
    Object.assign(r.player.pos, { x: 0, y: 0, z: 7 });
    Object.assign(r.men[0].pos, { x: 9.5, y: 6, z: 21.5 }); // now the keeper is up there
    r.run(STRANDED_S - 1);
    r.sim.events.emit('hit', { targetId: 101, attackerId: 1 } as unknown as GameEvents['hit']);
    r.run(STRANDED_S - 1);
    expect(r.backs).toEqual([]); // a hit starts the clock afresh
    r.run(2);
    expect([r.backs, r.woken, r.man(101).pos, r.shut()]).toEqual([[101], [true], POSTS[0], true]); // (he had been hit: he comes back alert)
    r.run(STRANDED_S * 2);
    expect([r.shut(), r.backs.length, r.lifts()]).toEqual([true, 1, 0]);
    r.man(101).life = 0;
    r.run(LIFT_CLEAR_S + 0.1);
    expect([r.shut(), r.released]).toEqual([false, []]);
  });

  it('one who waits away from his post on purpose has no clock; it begins when he is due there', { timeout: 60_000 }, () => {
    const r = wide();
    let away = true;
    Object.assign(r.barred, { waits: (id: number) => away && id === 101 });
    r.men[1].life = r.men[2].life = 0;
    Object.assign(r.men[0].pos, { x: 9.5, y: 6, z: 21.5 }); // up on the block, with no way back
    r.run(STRANDED_S * 3);
    expect([r.shut(), r.backs, r.warnings]).toEqual([true, [], []]);
    away = false;
    r.run(STRANDED_S - 1);
    expect(r.backs).toEqual([]);
    r.run(2);
    expect(r.backs).toEqual([101]);
  });

  it('one who flies is never stranded: hovering far from his post, over the ground, a pond or a sheer drop, he holds the gate', { timeout: 60_000 }, () => {
    const r = wide();
    r.men[1].life = r.men[2].life = 0;
    for (const at of [{ x: 15, y: 6, z: -15 }, { x: 19.5, y: 5, z: 30 }, { x: 9.5, y: 9, z: 21.5 }]) {
      Object.assign(r.men[0].pos, at);
      r.run(STRANDED_S * 2);
    }
    expect([r.shut(), r.backs, r.warnings]).toEqual([true, [], []]);
    // (his body half over the edge of a block, he stands on it and does not fly)
    Object.assign(r.men[0].pos, { x: 11.3, y: 6, z: 21.5 });
    r.run(STRANDED_S + 1);
    expect(r.backs).toEqual([101]);
  });

  it('fallen through the world, or stuck in a wall: back on his post after OUT_S, as often as it happens', () => {
    for (const at of [{ x: 0, y: -20, z: 0 }, { x: 9.5, y: 2, z: 21.5 }]) {
      const r = wide();
      r.men[1].life = r.men[2].life = 0;
      for (let k = 1; k <= PUT_BACK_TRIES + 2; k++) {
        Object.assign(r.man(101).pos, at);
        r.run(OUT_S + 0.2);
        expect([r.backs.length, r.man(101).pos, r.shut()]).toEqual([k, POSTS[0], true]);
        r.run(SETTLED_S + 0.2);
      }
      expect([r.lifts(), r.woken.includes(true)]).toEqual([0, false]); // (never woken: asleep)
    }
  });

  it('let go only after two failed tries running, and the event names him: nobody is ever locked in', () => {
    const none = wide(GATE, undefined, [101], () => false); // no room at his post
    Object.assign(none.men[0].pos, { x: 0, y: -20, z: 0 });
    none.run(OUT_S + 1);
    expect([none.backs.length, none.shut()]).toEqual([1, true]);
    none.run(OUT_S + LIFT_CLEAR_S + 0.5);
    expect([none.backs.length, none.shut(), none.released]).toEqual([PUT_BACK_TRIES, false, [101]]);
    expect([...none.barred.facts()[0].released]).toEqual([101]);
    const again = wide(GATE, undefined, [101]); // lost again at once, each time
    for (let k = 0; k < PUT_BACK_TRIES + 1; k++) {
      expect(again.shut()).toBe(true);
      Object.assign(again.man(101).pos, { x: 0, y: -20, z: 0 });
      again.run(OUT_S + 0.2);
    }
    again.run(LIFT_CLEAR_S + 0.2);
    expect([again.backs.length, again.shut(), again.released]).toEqual([PUT_BACK_TRIES, false, [101]]);
  });

  it('stranded alive on a block, with no room at his post: the first failed try still counts at the second, and he is let go (Sol)', () => {
    const UP = { x: 9.5, y: 6, z: 21.5 };
    const r = wide(GATE, undefined, [101], () => false);
    Object.assign(r.man(101).pos, UP);
    r.run(STRANDED_S + 0.5);
    expect([r.backs.length, r.shut()]).toEqual([1, true]);
    r.run(STRANDED_S - 1); // (far longer than SETTLED_S)
    expect([r.backs.length, r.shut()]).toEqual([1, true]);
    r.run(LIFT_CLEAR_S + 1.5);
    expect([r.backs.length, r.shut(), r.released]).toEqual([PUT_BACK_TRIES, false, [101]]);
  });

  it('home again after a failed try, or with a way home: that try no longer counts', () => {
    const UP = { x: 9.5, y: 6, z: 21.5 };
    for (const [free, seconds] of [[POSTS[0], 1], [{ x: 14, y: 0, z: -30 }, STRANDED_S + 1]] as const) {
      const r = wide(GATE, undefined, [101], () => false);
      Object.assign(r.man(101).pos, UP);
      r.run(STRANDED_S + 0.5);
      expect(r.backs.length).toBe(1);
      Object.assign(r.man(101).pos, free);
      r.run(seconds);
      Object.assign(r.man(101).pos, UP);
      r.run(STRANDED_S + LIFT_CLEAR_S + 1);
      expect([r.backs.length, r.shut()]).toEqual([2, true]); // (the first of two again)
      r.run(STRANDED_S + LIFT_CLEAR_S + 1);
      expect([r.backs.length, r.shut(), r.released]).toEqual([3, false, [101]]);
    }
  });

  it('free again by himself after a failed try, and never still nor home: that try no longer counts; shifting about up there it does', { timeout: 60_000 }, () => {
    const UP = { x: 9.5, y: 6, z: 21.5 };
    const ground = [{ x: 14, y: 0, z: -30 }, { x: 14, y: 0, z: -20 }]; // (his post's own)
    const top = [{ x: 8.6, y: 6, z: 20.6 }, { x: 10.4, y: 6, z: 22.4 }];
    for (const [free, spots] of [[true, ground], [false, top]] as const) {
      const r = wide(GATE, undefined, [101], () => false);
      Object.assign(r.man(101).pos, UP);
      r.run(STRANDED_S + 0.5);
      expect([r.backs.length, r.shut()]).toEqual([1, true]);
      for (let k = 0; k < 12; k++) {
        Object.assign(r.man(101).pos, spots[k % 2]);
        r.run(10);
      }
      expect([r.backs.length, r.shut()]).toEqual([1, true]);
      Object.assign(r.man(101).pos, UP);
      r.run(STRANDED_S + LIFT_CLEAR_S + 1);
      expect([r.backs.length, r.shut(), r.released], `free ${free}`).toEqual([2, free, free ? [] : [101]]);
      if (!free) continue;
      r.run(STRANDED_S + LIFT_CLEAR_S + 1);
      expect([r.backs.length, r.shut(), r.released]).toEqual([3, false, [101]]);
    }
  });

  it('free again beyond the searched ground: nobody knows a way, so the failed try still counts', { timeout: 60_000 }, () => {
    const r = wide(GATE, undefined, [101], () => false);
    Object.assign(r.man(101).pos, { x: 9.5, y: 6, z: 21.5 });
    r.run(STRANDED_S + 0.5);
    Object.assign(r.man(101).pos, { x: 0, y: 0, z: WALK_M + 20 });
    r.run(10);
    Object.assign(r.man(101).pos, { x: 9.5, y: 6, z: 21.5 });
    r.run(STRANDED_S + LIFT_CLEAR_S + 1);
    expect([r.backs.length, r.shut(), r.released]).toEqual([PUT_BACK_TRIES, false, [101]]);
  });

  it('the way home: over a step, a slope and one jump; not down from a block, nor up a sheer terrace', () => {
    const ph = wide().sim.physics;
    expect(canWalkToPost(ph, { x: 14, y: 0, z: -30 }, POSTS[0])).toBe(true);
    expect(canWalkToPost(ph, { x: 9.5, y: 6, z: 21.5 }, POSTS[0])).toBe(false);
    expect(canWalkToPost(ph, { x: -30, y: 8, z: 0 }, POSTS[0])).toBe(false);
    expect(canWalkToPost(ph, { x: -30, y: 8, z: 0 }, POSTS[2])).toBe(true);
  });

  it('at a load it is open exactly when no keeper lives, whatever the save says of the gate', () => {
    const lives = wide(GATE, [7], [102]);
    lives.barred.restore();
    lives.run(3);
    expect([lives.shut(), lives.lifts()]).toEqual([true, 0]);
    const dead = wide(GATE, [], []);
    dead.barred.restore();
    expect([dead.shut(), dead.lifts()]).toEqual([false, 1]);
    expect(dead.barred.facts().map((g) => [g.def.id, g.ids.size, g.open])).toEqual([[7, 3, true]]);
  });

  it('level faults: a hidden keeper, a white assassin, one posted outside the court', () => {
    const lv = level([GATE]);
    lv.spawns.enemies = [spawn(101, 40, { ambush: { at: { x: 0, y: 0, z: 0 }, radius: 3 }, class: 'heavy' }), spawn(102, 41, { class: 'phantom' }), spawn(103, 42, { pos: { x: 60, y: 0, z: 0 } })];
    expect(barredGateProblems(lv).map((p) => p.match(/enemy \d+/)?.[0])).toEqual(['enemy 101', 'enemy 102', 'enemy 103']);
    lv.spawns.enemies = POSTS.map((pos, i) => spawn(101 + i, 40 + i, { pos }));
    expect(barredGateProblems(lv)).toEqual([]);
  });

  for (const [name, make] of [['blade', createNinja], ['bandit', createBandit], ['heavy', createHeavy]] as [string, EnemyFactory][])
    it(`${name}, 80 m away: asleep in his camp, or woken and back at his post, and with the player on a perch beside him, he keeps the gate`, { timeout: 240_000 }, () => {
      const lv = level([GATE]);
      lv.solids = [{ id: 1, box: box3(43, 0, -25, 47, 7, -21), material: 'stone' }];
      lv.forts = [];
      const s = spawn(101, 40, { pos: { x: 45, y: 0, z: -35 } });
      lv.spawns.enemies = [s];
      lv.spawns.player = { x: -20, y: 0, z: 9 };
      const sim = new Sim(lv);
      const warnings: string[] = [];
      const backs: number[] = [];
      const barred = new BarredGates(sim, { warn: (m) => warnings.push(m), putBack: (id) => { backs.push(id); return false; } });
      const kit = createCombatKit();
      const player = createPlayer({ spawn: lv.spawns.player, yaw: 0, combat: kit.combat, autoRespawn: false });
      sim.add(player);
      const enemy = make(s, lv, { shuriken: kit.shuriken });
      sim.add(enemy);
      prepareNav(sim.physics);
      const run = (seconds: number) => {
        for (let i = 0; i < Math.round(seconds / FIXED_DT); i++) {
          player.restore?.(sim.step(emptyInput(), FIXED_DT));
          barred.step();
        }
      };
      run(170);
      expect([enemy.awareness(), !sim.physics.isFree(BAR_SPOT)]).toEqual(['unaware', true]);
      const go = (p: Vec3) => player.teleport?.(p, sim.context(emptyInput(), FIXED_DT));
      go({ x: 45, y: 0, z: -20 });
      enemy.notice(sim.context(emptyInput(), FIXED_DT), { ...player.pos }, 'group');
      run(3);
      expect(enemy.awareness()).not.toBe('unaware');
      go({ x: -20, y: 0, z: 9 });
      run(170);
      expect([!sim.physics.isFree(BAR_SPOT), warnings]).toEqual([true, []]);
      // the player up on a perch he cannot reach, 12 m from his post, for five minutes: once from asleep, once woken
      for (const wake of [false, true]) {
        go({ x: 45, y: 7, z: -23 });
        if (wake) enemy.notice(sim.context(emptyInput(), FIXED_DT), { ...player.pos }, 'group');
        run(300);
        expect(player.pos.y).toBeGreaterThan(5);
        expect([!sim.physics.isFree(BAR_SPOT), warnings, backs]).toEqual([true, [], []]);
      }
    });
});

describe('with the real enemies', () => {
  const CLASSES: [string, EnemyFactory][] = [['blade', createNinja], ['bandit', createBandit], ['heavy', createHeavy], ['archer', createArcher], ['phantom', createPhantom]];
  const WALLS = [box3(-10.5, 0, 10, -2, 12, 10.5), box3(2, 0, 10, 10.5, 12, 10.5), box3(-10.5, 0, -10.5, -10, 12, 10.5), box3(10, 0, -10.5, 10.5, 12, 10.5), box3(-10.5, 0, -10.5, 10.5, 12, -10)];
  function real(make: EnemyFactory, extra: Partial<EnemySpawn> = {}, at: Vec3 = { x: 0, y: 0, z: 6 }) {
    const lv = level();
    lv.solids = WALLS.map((b, i) => ({ id: 30 + i, box: b, material: 'stone' as const }));
    lv.forts = [];
    lv.zones = [{ id: 70, kind: 'killVolume', box: box3(55, -10, -65, 65, 2, -55) }];
    const s = spawn(101, 40, { pos: at, ...extra });
    lv.spawns.enemies = [s];
    lv.spawns.player = { x: -8, y: 0, z: -8 };
    const sim = new Sim(lv);
    const warnings: string[] = [];
    const errors: string[] = [];
    const barred = new BarredGates(sim, { warn: (m) => warnings.push(m), error: (m) => errors.push(m) });
    const kit = createCombatKit();
    const player = createPlayer({ spawn: lv.spawns.player, yaw: 0, combat: kit.combat, autoRespawn: false });
    sim.add(player);
    const enemy = make(s, lv, { shuriken: kit.shuriken });
    sim.add(enemy);
    prepareNav(sim.physics);
    let attacks = 0;
    sim.events.on('enemyTelegraph', () => attacks++);
    const run = (seconds: number, until: () => boolean = () => false) => {
      for (let i = 0; i < Math.round(seconds / FIXED_DT) && !until(); i++) {
        const ctx = sim.step(emptyInput(), FIXED_DT);
        player.restore?.(ctx); // he survives: this is about the gate
        barred.step();
      }
    };
    return { sim, barred, player, enemy, warnings, errors, run, attacks: () => attacks, shut: () => !sim.physics.isFree(BAR_SPOT) };
  }

  for (const [name, make] of CLASSES) {
    it(`${name}: a player hiding in the corner for three minutes gets no gate`, { timeout: 60_000 }, () => {
      const r = real(make);
      r.run(180);
      // (an alerted heavy comes 8 m, then goes back to his post: he can be walked up to, so he keeps the gate)
      if (name !== 'heavy') expect(r.attacks()).toBeGreaterThan(0);
      expect(r.enemy.awareness()).not.toBe('unaware');
      expect(r.warnings).toEqual([]);
      expect(r.shut()).toBe(true);
    });

    it(`${name}: knocked over the wall, or into a kill volume, it does not hold the gate`, () => {
      const over = real(make);
      over.run(0.5);
      Object.assign(over.enemy.pos, { x: 16, y: 3, z: 0 });
      over.run(AWAY_S + LIFT_CLEAR_S + 0.5);
      expect(over.shut()).toBe(false);
      const pit = real(make);
      pit.run(0.5);
      Object.assign(pit.enemy.pos, { x: 60, y: 0, z: -60 });
      pit.run(LIFT_CLEAR_S + 0.5);
      expect(pit.shut()).toBe(false);
    });
  }

  const hide = { ambush: { at: { x: 60, y: 0, z: 60 }, radius: 1 } }; // a trigger he never crosses
  it('a hidden phantom is woken by the alert and does not hand him the gate', { timeout: 60_000 }, () => {
    const r = real(createPhantom, { ...hide, class: 'phantom' });
    expect(r.errors).toEqual([]);
    r.run(STALL_ALERT_S - 1);
    expect(r.enemy.awareness()).toBe('unaware');
    r.run(2);
    expect(r.enemy.awareness()).toBe('alert');
    r.run(90);
    expect(r.shut()).toBe(true);
  });
  for (const [name, make] of CLASSES.slice(0, 2))
    it(`a hidden ${name} that never rises holds the gate until he finds and kills it`, { timeout: 60_000 }, () => {
      const r = real(make, hide);
      expect(r.errors).toHaveLength(1); // a level fault, named at load
      expect(r.errors[0]).toContain('enemy 101');
      r.run(180);
      expect(r.shut()).toBe(true);
      r.enemy.receiveHit({ attackerId: 1, kind: 'assassination', damage: 999, knockback: { x: 0, y: 0, z: 0 }, pos: { ...r.enemy.pos }, heavy: true }, r.sim.context(emptyInput(), FIXED_DT));
      r.run(LIFT_CLEAR_S + 0.1);
      expect(r.shut()).toBe(false);
    });

  for (const [name, make] of CLASSES.slice(0, 3))
    it(`${name}: walks out through a lifted gate after the player`, { timeout: 60_000 }, () => {
      const r = real(make, {}, { x: 5, y: 0, z: 0 });
      r.sim.physics.setDynamicSolids([]); // lifted by hand: the rule keeps it shut while this one lives
      r.player.teleport?.({ x: 0, y: 0, z: 18 }, r.sim.context(emptyInput(), FIXED_DT));
      for (let k = 0; k < 6 && r.enemy.pos.z < 11; k++) {
        r.enemy.notice(r.sim.context(emptyInput(), FIXED_DT), { ...r.player.pos }, 'group');
        r.run(5, () => r.enemy.pos.z > 11);
      }
      expect(r.enemy.pos.z).toBeGreaterThan(11);
    });
});

describe('barred gates: two gates of one court', () => {
  /** Gate 7 waits for group 40, gate 8 for 40 and `more`; 101 is dead, 102 stands right behind gate 7's bars, on ground that a wall
   *  from end to end of the world cuts off. */
  const two = (more: number[] = []) => {
    const lv = level([{ id: 7, bar: [BAR], court: COURT, groups: [40] }, { id: 8, bar: [SOUTH], court: COURT, groups: [40, ...more] }]);
    [box3(-100, 0, 10, -2, 6, 10.5), box3(2, 0, 10, 100, 6, 10.5)].forEach((b, i) => lv.solids.push({ id: 200 + i, box: b, material: 'stone' }));
    const r = rig(lv);
    const c = body(103, { x: -6, y: 0, z: 0 });
    r.sim.add(c);
    r.a.life = 0;
    r.b.pos = { x: 0, y: 0, z: 11.2 };
    return { ...r, c, open: () => [7, 8].filter((id) => r.barred.isOpen(id)) };
  };

  it('the last one given up behind the bars of the first: both lift, the second does not take him back once those bars are gone', () => {
    const r = two();
    r.run(AWAY_S - 0.1);
    expect(r.open()).toEqual([]);
    r.run(LIFT_CLEAR_S + 0.3);
    expect(r.open()).toEqual([7, 8]);
  });

  it('gates with different groups do not lift together: the first lets him walk in again, so the second waits until he is dead', () => {
    const r = two([41]);
    r.run(AWAY_S + 0.5);
    r.c.life = 0;
    r.run(LIFT_CLEAR_S - 0.2);
    expect(r.open()).toEqual([7]);
    r.run(60);
    expect(r.open()).toEqual([7]);
    r.b.life = 0;
    r.run(LIFT_CLEAR_S + 0.1);
    expect(r.open()).toEqual([7, 8]);
  });

  it('given up, then back: in the court, struck, or beside it with nothing between (a walk along its edge): he counts again', () => {
    for (const back of ['in the court', 'struck', 'beside it'] as const) {
      const r = two([41]);
      r.run(AWAY_S + LIFT_CLEAR_S + 0.3);
      expect(r.open(), back).toEqual([7]);
      if (back === 'in the court') r.b.pos = { x: 0, y: 0, z: 8 };
      else if (back === 'beside it') r.b.pos = { x: 10 + EDGE_M - 0.2, y: 0, z: 0 };
      else r.sim.events.emit('hit', { attackerId: 1, targetId: 102, damage: 1, killed: false } as GameEvents['hit']);
      r.run(0.5);
      r.c.life = 0;
      r.run(20);
      expect(r.open(), back).toEqual([7]);
      r.b.life = 0;
      r.run(LIFT_CLEAR_S + 0.3);
      expect(r.open(), back).toEqual([7, 8]);
    }
  });
});

describe('whoever is alive and can walk back into the court holds its gate', () => {
  const MAIN: BarredGate = { id: 7, bar: [BAR], court: COURT, groups: [40] };
  // the next court, south of this one, and the gate between the two
  const NEXT: BarredGate = { id: 9, bar: [SOUTH], court: box3(-10, -0.5, -30, 10, 3, -10.5), groups: [41] };
  /** Both members of gate 7 stand in the next court; the player is back in his own. */
  const lured = (lifted: boolean) => {
    const r = rig(walled([MAIN, NEXT]));
    const c = body(103, { x: 0, y: 0, z: -20 });
    if (lifted) c.life = 0;
    r.sim.add(c);
    r.run(LIFT_CLEAR_S + 0.1);
    expect([r.barred.isOpen(7), r.barred.isOpen(9)]).toEqual([false, lifted]);
    r.a.pos = { x: -3, y: 0, z: -14 };
    r.b.pos = { x: 3, y: 0, z: -14 };
    return r;
  };
  /** One is left, and he stands there without moving. */
  const alone = (lv: Level, at: Vec3) => {
    const r = rig(lv);
    r.a.life = 0;
    r.b.pos = { ...at };
    return r;
  };

  it("all lured out through another court's gate that has lifted, the player back inside: nothing opens until they are dead", () => {
    const r = lured(true);
    r.run(60);
    expect([r.shut(), r.warnings]).toEqual([true, []]);
    r.a.life = r.b.life = 0;
    r.run(LIFT_CLEAR_S - 0.1);
    expect(r.shut()).toBe(true);
    r.run(0.2);
    expect(r.shut()).toBe(false);
  });

  it('with that gate still barred they cannot come back: let go after 30 s', () => {
    const r = lured(false);
    r.run(AWAY_S - 0.1);
    expect(r.shut()).toBe(true);
    r.run(LIFT_CLEAR_S + 0.3);
    expect([r.shut(), r.barred.isOpen(9)]).toEqual([false, false]);
  });

  it('standing still at his post 60 m away: with a way in he holds it for good, against the watchdog too; walled off he does not', () => {
    const post = { x: -43, y: 0, z: -43 }; // (on searched ground)
    const r = alone(level(), post);
    r.run(200);
    expect([r.shut(), r.warnings]).toEqual([true, []]);
    const off = alone(walled(), post);
    off.run(AWAY_S + LIFT_CLEAR_S + 0.3);
    expect(off.shut()).toBe(false);
  });

  it('on a ledge 3 m down: let go with no way up, but not with a face to climb beside it', () => {
    for (const face of [false, true]) {
      const lv = level();
      lv.terrain = terrainFromFn(-100, -100, 1, 201, 201, (x) => (x > 14 ? -3 : 0));
      if (face) lv.solids.push({ id: 90, box: box3(13.5, -3, -2, 15.5, 0.1, 2), material: 'rock', climbable: true });
      const r = alone(lv, { x: 20, y: -3, z: 0 });
      r.run(AWAY_S - 0.1);
      expect(r.shut(), `face ${face}`).toBe(true);
      r.run(face ? AWAY_MAX_S : LIFT_CLEAR_S + 0.3);
      expect(r.shut(), `face ${face}`).toBe(face);
    }
  });

  /** One of whom nobody knows a way back holds the gate until the watchdog has called him and he has not come. */
  const untilTheWatchdog = (r: ReturnType<typeof alone>, each?: (t: number) => void) => {
    r.run(STALL_ALERT_S + STALL_OPEN_S - 0.5, each);
    expect([r.shut(), r.warnings]).toEqual([true, []]);
    r.run(LIFT_CLEAR_S + 1, each);
    expect(r.shut()).toBe(false);
  };

  it('beyond the searched ground, standing still with walls between: he does not hold it for ever', () => {
    untilTheWatchdog(alone(walled(), { x: 10 + WALK_M + 20, y: 0, z: 0 }));
  });

  it('the same with a hit every 5 s, dealt or taken: they give him no more time', () => {
    const r = alone(walled(), { x: 10 + WALK_M + 20, y: 0, z: 0 });
    let n = 0;
    untilTheWatchdog(r, (t) => {
      if (t % 5 < FIXED_DT) r.sim.events.emit('hit', { ...(n++ % 2 ? { attackerId: 1, targetId: 102 } : { attackerId: 102, targetId: 1 }), damage: 0, killed: false } as GameEvents['hit']);
    });
    expect(n).toBeGreaterThan(25);
  });

  it('beyond it, and back on known ground when he is called: he holds it for good', () => {
    const r = alone(level(), { x: 10 + WALK_M + 20, y: 0, z: 0 });
    r.run(STALL_ALERT_S + 10);
    r.b.pos = { x: 20, y: 0, z: 0 };
    r.run(200);
    expect([r.shut(), r.warnings]).toEqual([true, []]);
  });

  it('cut off, then with a way back, then cut off again: his 30 s begin at zero', () => {
    const lv = level();
    lv.terrain = terrainFromFn(-100, -100, 1, 201, 201, (x) => (x > 14 ? -3 : 0));
    const ledge = { x: 20, y: -3, z: 0 }; // (3 m down, no way up)
    const r = alone(lv, ledge);
    r.run(10);
    r.b.pos = { x: -43, y: 0, z: -43 };
    r.run(15);
    r.b.pos = { ...ledge };
    r.run(AWAY_S - 0.1);
    expect([r.shut(), r.warnings]).toEqual([true, []]);
    r.run(LIFT_CLEAR_S + 0.3);
    expect(r.shut()).toBe(false);
  });

  it('the same beside a far keeper\u2019s post: the ground searched for the keeper tells nothing of a way into this court', () => {
    const lv = walled([MAIN, { id: 9, bar: [box3(74, 0, 10, 76, 4, 10.5)], court: box3(65, -0.5, -10, 85, 3, 10), groups: [41], keepers: true }]);
    lv.spawns.enemies.find((e) => e.id === 103)!.pos = { x: 75, y: 0, z: 0 };
    untilTheWatchdog(alone(lv, { x: 10 + WALK_M + 20, y: 0, z: 0 }));
  });

  it('in and out of the doorway of a gate that has lifted, only announcing attacks: no other gate that counts him lifts while he lives', () => {
    const r = rig(walled([{ ...MAIN, groups: [41] }, { id: 8, bar: [SOUTH], court: COURT, groups: [40, 41] }]));
    r.a.life = 0; // (nobody of group 41 is there: gate 7 lifts at once)
    r.run(LIFT_CLEAR_S + 0.1);
    const open = () => [7, 8].filter((id) => r.barred.isOpen(id));
    expect(open()).toEqual([7]);
    r.run(200, (t) => {
      r.b.pos = { x: 0, y: 0, z: t % 45 < 40 ? 14 : 8 }; // 40 s out, 5 s in
      if (Math.abs(t % 3) < FIXED_DT / 2) r.sim.events.emit('enemyTelegraph', { enemyId: 102, pos: { ...r.b.pos }, kind: 'slash', duration: 0.5 });
    });
    expect([open(), r.warnings]).toEqual([[7], []]);
    r.b.life = 0;
    r.run(LIFT_CLEAR_S + 0.1);
    expect(open()).toEqual([7, 8]);
  });

  it('the ground is searched once, at the load: never in play, nor in a reset', () => {
    const asked = vi.spyOn(PhysicsWorld.prototype, 'querySolids');
    try {
      const r = alone(level(), { x: 14, y: 0, z: 0 });
      expect(asked.mock.calls.filter(([b]) => b.max.x - b.min.x > 2 * WALK_M)).toHaveLength(1);
      asked.mockClear();
      r.run(60);
      expect(r.shut()).toBe(true);
      r.barred.reset([]);
      expect(asked).not.toHaveBeenCalled();
    } finally {
      asked.mockRestore();
    }
  });
});
