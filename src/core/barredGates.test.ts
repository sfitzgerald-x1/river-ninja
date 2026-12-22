import { describe, expect, it } from 'vitest';
import { EMBEDDED_S, BarredGates, LIFT_CLEAR_S, STALL_S, memberIds } from './barredGates';
import type { Actor, BarredGate, EnemySpawn, GameEvents, Level } from './contract';
import { FIXED_DT } from './contract';
import { GateController } from './gates';
import { emptyInput } from './input';
import { box3, type Box3, type Vec3 } from './math';
import { Sim } from './sim';
import { terrainFromFn } from './terrain';

// A small court (x, z -10..10, floor 0) whose north bar stands at z 10..10.5; a boss fort far to the east.
const COURT = box3(-10, -0.5, -10, 10, 3, 10);
const BAR = box3(-2, 0, 10, 2, 4, 10.5);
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

  it('two gates of one court lift on the same step', () => {
    const second = box3(-10.5, 0, -2, -10, 4, 2);
    const r = rig(level([{ id: 7, bar: [BAR], court: COURT, groups: [40] }, { id: 8, bar: [second], court: COURT, groups: [40], liftTime: 2 }]));
    r.a.life = r.b.life = 0;
    r.run(LIFT_CLEAR_S + 0.1);
    expect(r.events.map((e) => [e.gateId, e.liftIn])).toEqual([[7, 1.2], [8, 2]]);
    expect(r.sim.physics.dynamicSolids()).toHaveLength(0);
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
    const r = rig();
    r.a.life = 0;
    return r;
  };

  it('an enemy that leaves the court', () => {
    const r = last();
    r.b.pos.x = 10.01;
    r.run(LIFT_CLEAR_S + 0.1);
    expect(r.shut()).toBe(false);
  });

  it('an enemy that falls through the world, or whose position breaks (NaN)', () => {
    for (const y of [-0.51, -500, NaN]) {
      const r = last();
      r.b.pos.y = y;
      r.run(LIFT_CLEAR_S + 0.1);
      expect(r.shut(), `y ${y}`).toBe(false);
    }
  });

  it('an enemy stuck in a wall stops counting after EMBEDDED_S; brushing a wall never does', () => {
    const r = last();
    r.b.pos = { x: 7, y: 0, z: 7 }; // inside the stone block
    r.run(EMBEDDED_S - 0.1);
    expect(r.shut()).toBe(true);
    r.run(LIFT_CLEAR_S + 0.3);
    expect(r.shut()).toBe(false);
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toContain('enemy 102');
    const brush = last();
    brush.b.pos = { x: 4.8, y: 0, z: 7 };
    brush.run(EMBEDDED_S + 3);
    expect(brush.shut()).toBe(true);
  });

  it('an enemy on a ledge he cannot reach: the stalled watchdog opens the gate and names it', () => {
    const r = last();
    r.b.pos = { x: 7, y: 3, z: 7 }; // on the block, inside the floor band
    r.run(STALL_S - 1);
    expect(r.shut()).toBe(true);
    r.run(1.2);
    expect(r.shut()).toBe(false);
    expect(r.warnings[0]).toContain('watchdog');
    expect(r.warnings[0]).toContain('enemy 102');
  });

  it('an ambush whose members never rise: the same watchdog', () => {
    const r = rig(); // both lie in wait, untouched, for good
    r.run(STALL_S + 0.2);
    expect(r.shut()).toBe(false);
  });

  it('an enemy knocked into the air: a short flight keeps the gate shut, landing outside opens it', () => {
    const r = last();
    r.run(0.8, () => (r.b.pos.y = 6)); // above the floor band
    r.b.pos.y = 0;
    r.run(2);
    expect(r.shut()).toBe(true); // he landed back in the court, where he can be fought
    r.b.pos.y = 6;
    r.run(0.5);
    r.b.pos = { x: 14, y: 0, z: 0 };
    r.run(LIFT_CLEAR_S);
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

  it('bounded for ANY enemy behaviour: healing or wandering in and out cannot keep it shut', () => {
    const r = last();
    let low = 30;
    r.run(STALL_S * 3, (t) => {
      if (t > 60 && low === 30) r.b.life = low = 20; // one real hit: progress, the clock restarts
      else r.b.life = low + (Math.floor(t) % 2) * 10; // healing back and forth is not progress
      r.b.pos.x = Math.floor(t * 2) % 2 ? 9.9 : 10.2; // over the court's edge every half second
    });
    expect(r.shut()).toBe(false);
  });
});

describe('the stalled watchdog does not open a gate that is being fought for', () => {
  it('hits restart it; it pauses while he is outside or dead; a respawn restarts it', () => {
    const r = rig();
    r.run(STALL_S * 2, (t) => (r.b.life = 30 - Math.floor(t / 10))); // a slow fight
    expect(r.shut()).toBe(true);
    r.player.pos.x = 30;
    r.run(STALL_S * 2);
    expect(r.shut()).toBe(true);
    r.player.pos.x = 0;
    r.player.life = 0;
    r.run(STALL_S * 2);
    expect(r.shut()).toBe(true);
    r.player.life = 5;
    r.run(STALL_S - 20);
    r.sim.events.emit('playerRespawn', { pos: { x: 0, y: 0, z: 0 } });
    r.run(STALL_S - 5);
    expect(r.shut()).toBe(true);
    r.run(6);
    expect(r.shut()).toBe(false);
  });
});
