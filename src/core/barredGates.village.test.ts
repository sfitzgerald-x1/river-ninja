// The walled village: a court of several boxes with three fights in it, two gates, and the four options it needs (contract:
// BarredGate.courtParts / anywhere / alarm / quiet). The way in itself is barredGates.shuts.test.ts, the palace barredGates.test.ts.
import { describe, expect, it } from 'vitest';
import { AWAY_S, BarredGates, barredGateProblems, LIFT_CLEAR_S, OUT_S, OUTSIDE_S, QUIET_KILL_S, REALERT_S, SHUT_TIME_S, STALL_ALERT_S, STALL_MAX_S, STALL_OPEN_S } from './barredGates';
import type { Actor, Awareness, BarredGate, EnemySpawn, Level } from './contract';
import { CROUCH_HEIGHT, FIXED_DT } from './contract';
import { GateController } from './gates';
import { emptyInput } from './input';
import { box3, type Box3, type Vec3 } from './math';
import { Sim } from './sim';
import { terrainFromFn } from './terrain';

// An L: the south half, and the west half of the north. The north-east quarter (the notch) lies in the court's box, behind walls,
// and is open to the country outside. The way in at z −20.5..−20 (he walks +z), the way out at the north end of the west half.
const COURT = box3(-20, -0.5, -20, 20, 3, 20);
const SOUTH = box3(-20, -0.5, -20, 20, 3, 0);
const WEST = box3(-20, -0.5, 0, 0, 3, 20);
const PARTS = [SOUTH, WEST];
const IN = box3(-2, 0, -20.5, 2, 4, -20);
const OUT = box3(-12, 0, 20, -8, 4, 20.5);
const WELL_IN = box3(-20, -0.5, -12, 20, 3, 0);
const WALLS = [
  box3(-20.5, 0, -20.5, -2, 6, -20), box3(2, 0, -20.5, 20.5, 6, -20), box3(-20.5, 0, -20, -20, 6, 20), box3(20, 0, -20, 20.5, 6, 0.5),
  box3(-20.5, 0, 20, -12, 6, 20.5), box3(-8, 0, 20, 0.5, 6, 20.5), box3(0, 0, 0.5, 0.5, 6, 20),
];
/** The wall between the south half and the notch, and the same with a doorway in it. */
const CLOSED = [box3(0, 0, 0, 20.5, 6, 0.5)];
const DOORWAY = [box3(0, 0, 0, 9, 6, 0.5), box3(11, 0, 0, 20.5, 6, 0.5)];
/** The archer's stand (2 m) and the house (5.7 m): nobody walks up either. */
const STAND = box3(-16, 0, -6, -14, 2, -4);
const HOUSE = box3(12, 0, -8, 18, 5.7, -2);

const START: Vec3 = { x: 0, y: 0, z: -30 };
const INSIDE: Vec3 = { x: 0, y: 0, z: -10 };
const NOTCH: Vec3 = { x: 10, y: 0, z: 10 };
/** In the notch too, 1.5 m from the south half: behind the wall, or in front of the doorway. */
const BY_THE_WALL: Vec3 = { x: 10, y: 0, z: 1.5 };

// The rice camp (205; 104 on the stand), the village squad (202; 204 on the roof), the berserker (206)
const CAMP = [101, 102, 103, 104];
const SQUAD = [201, 202, 203, 204];
const BERSERKER = 301;
const ALL = [...CAMP, ...SQUAD, BERSERKER];
const groupOf = (id: number) => (id < 200 ? 205 : id < 300 ? 202 : 206);
const POSTS: Record<number, Vec3> = {
  101: { x: -12, y: 0, z: -8 }, 102: { x: -10, y: 0, z: -4 }, 103: { x: -8, y: 0, z: -6 }, 104: { x: -15, y: 2, z: -5 },
  201: { x: 10, y: 0, z: -8 }, 202: { x: 11, y: 0, z: -12 }, 203: { x: 12, y: 0, z: -16 }, 204: { x: 15, y: 5.7, z: -5 },
  301: { x: -10, y: 0, z: 12 },
};

const gates = (o: Partial<BarredGate> = {}): BarredGate[] => [
  { id: 21, bar: [IN], court: COURT, groups: [205, 202, 206], shutsBehind: WELL_IN, ...o },
  { id: 22, bar: [OUT], court: COURT, groups: [205, 202, 206], ...o, shutsBehind: undefined },
];
const UP: Partial<BarredGate> = { anywhere: [104, 204] };
const VILLAGE: Partial<BarredGate> = { courtParts: PARTS, ...UP, alarm: { last: [206] }, quiet: true };

const spawn = (id: number, pos = POSTS[id], groupId = groupOf(id)): EnemySpawn => ({ id, kind: 'ninja', pos: { ...pos }, yaw: 0, groupId });
const level = (g: BarredGate[], between = CLOSED, enemies = ALL.map((id) => spawn(id))): Level => ({
  terrain: terrainFromFn(-100, -100, 2, 101, 101, () => 0), solids: [...WALLS, ...between, STAND, HOUSE].map((box, i) => ({ id: i + 1, box, material: 'stone' })), zones: [], rivers: [], decor: [], checkpoints: [], forts: [],
  bounds: box3(-100, -20, -100, 100, 60, 100), spawns: { player: { ...START }, playerYaw: 0, enemies }, barredGates: g,
} as unknown as Level);

interface Body extends Actor { pos: Vec3; life: number; tall: number; aware: Awareness; /** Where he goes when he is called. */ goes: Vec3 | null }
function body(id: number, pos: Vec3, called: (id: number) => void = () => undefined): Body {
  const b = {
    id, faction: id === 1 ? 'player' : 'enemy', kind: id === 1 ? 'player' : 'ninja', pos: { ...pos }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, life: 30, tall: 1.7, aware: 'unaware' as Awareness, goes: null as Vec3 | null,
    bounds: (): Box3 => box3(b.pos.x - 0.35, b.pos.y, b.pos.z - 0.35, b.pos.x + 0.35, b.pos.y + b.tall, b.pos.z + 0.35),
    alive: () => b.life > 0, hp: () => b.life, maxHp: () => 30, awareness: () => b.aware, update: () => undefined,
    notice: () => {
      b.aware = 'alert';
      if (b.goes) b.pos = { ...b.goes };
      called(id);
    },
  };
  return b as unknown as Body;
}

function rig(g: BarredGate[], o: { who?: number[]; between?: Box3[] } = {}) {
  const sim = new Sim(level(g, o.between));
  /** All that happens, with its time: events, calls, warnings. */
  const log: string[] = [];
  const say = (what: string) => void log.push(`${sim.time.toFixed(2)} ${what}`);
  const barred = new BarredGates(sim, { warn: say });
  const doors = new GateController(sim, { extraSolids: () => barred.solids() });
  barred.composeWith(() => doors.refresh());
  const calls: { t: number; id: number }[] = [];
  const called = (id: number) => {
    calls.push({ t: sim.time, id });
    say(`called ${id}`);
  };
  const player = body(1, START);
  sim.add(player);
  const men = new Map<number, Body>();
  const enter = (who: number[]) => {
    for (const id of who) {
      const m = body(id, POSTS[id], called);
      men.set(id, m);
      sim.add(m);
    }
  };
  enter(o.who ?? ALL);
  const moves: string[] = [];
  const lifts: { id: number; t: number; restored: boolean }[] = [];
  sim.events.onAny((type, e) => say(`${type} ${JSON.stringify(e)}`));
  sim.events.on('barredGateShut', (e) => void moves.push(`${e.gateId} ${e.state}${e.restored ? ' at once' : ''}`));
  sim.events.on('barredGate', (e) => void lifts.push({ id: e.gateId, t: sim.time, restored: !!e.restored }));
  const run = (s: number, each?: (t: number) => void) => {
    for (let i = 0; i < Math.round(s / FIXED_DT); i++) {
      each?.(i * FIXED_DT);
      sim.step(emptyInput(), FIXED_DT);
      doors.step();
      barred.step();
    }
  };
  const solid = (b: Box3) => {
    const x = (b.min.x + b.max.x) / 2;
    return !sim.physics.isFree(box3(x - 0.2, 0.5, b.min.z + 0.1, x + 0.2, 1.5, b.max.z - 0.1));
  };
  const kill = (...ids: number[]) => {
    for (const id of ids) men.get(id)!.life = 0;
  };
  /** Whom each gate waits for, and who of them is outside. */
  const facts = (what: 'holders' | 'outsiders') => barred.facts().map((f) => (what === 'holders' ? (f.holders ?? []).map((a) => a.id) : [...f.outsiders]).sort((a, b) => a - b));
  /** Per step with a call: the groups it went to. */
  const fights = (): string[] => {
    const at = new Map<number, Set<number>>();
    for (const c of calls) at.set(c.t, (at.get(c.t) ?? new Set<number>()).add(groupOf(c.id)));
    return [...at.values()].map((s) => [...s].sort((a, b) => a - b).join('+'));
  };
  return { sim, barred, player, men, man: (id: number) => men.get(id)!, enter, moves, lifts, calls, log, run, kill, facts, fights, bars: () => [solid(IN), solid(OUT)] };
}
type Rig = ReturnType<typeof rig>;

/** He stands well inside and the way in has shut behind him. */
function shutIn(g: BarredGate[], o: Parameters<typeof rig>[1] = {}): Rig {
  const r = rig(g, o);
  r.player.pos = { ...INSIDE };
  r.run(SHUT_TIME_S + 0.2);
  expect([r.moves, r.bars()]).toEqual([['21 shutting', '21 shut'], [true, true]]);
  return r;
}
/** Both have lifted, for good, on one step. */
function bothLifted(r: Rig): void {
  expect(r.lifts.map((e) => e.id).sort()).toEqual([21, 22]);
  expect(r.lifts[0].t).toBe(r.lifts[1].t);
  expect(r.bars()).toEqual([false, false]);
}
const tell = (r: Rig, id: number) => r.sim.events.emit('enemyTelegraph', { enemyId: id, pos: { ...r.man(id).pos }, kind: 'throw', duration: 0.5 });
const every = (t: number, s: number) => (t + FIXED_DT / 2) % s < FIXED_DT;

describe('without the options nothing changes', () => {
  /** One fight with everything in it: a call to all, one let go on his stand, deaths, and one on a roof whom the watchdog gives up. */
  const story = (g: BarredGate[]) => {
    const r = shutIn(g);
    r.run(STALL_ALERT_S + 5);
    for (const id of [101, 201, 102, 202, 103, 203]) {
      r.kill(id);
      r.run(2);
    }
    r.player.pos = { x: 0, y: 0, z: -25 }; // out, and in again
    r.run(OUTSIDE_S + 0.5);
    r.player.pos = { ...INSIDE };
    r.kill(BERSERKER);
    r.run(STALL_ALERT_S + STALL_OPEN_S + LIFT_CLEAR_S + 2);
    return r;
  };

  it('the same events, calls and lifts, step for step, with each option absent or saying nothing', { timeout: 120_000 }, () => {
    const plain = story(gates());
    // (that the story tells what it should)
    expect(plain.moves).toEqual(['21 shutting', '21 shut', '21 open', '21 shutting', '21 shut']);
    expect(plain.calls[0].t).toBeGreaterThan(STALL_ALERT_S - 0.1);
    expect(plain.calls[0].t).toBeLessThan(STALL_ALERT_S + 0.1);
    expect(new Set(plain.calls.filter((c) => c.t === plain.calls[0].t).map((c) => c.id))).toEqual(new Set(ALL.filter((id) => id !== 104)));
    expect(plain.log.some((l) => l.includes('no longer waits for enemy 104'))).toBe(true);
    expect(plain.log.some((l) => l.includes('opened by the watchdog'))).toBe(true);
    bothLifted(plain);
    const nothing: Partial<BarredGate>[] = [{ courtParts: undefined, anywhere: undefined, alarm: undefined, quiet: undefined }, { courtParts: [COURT] }, { anywhere: [] }, { quiet: false }];
    for (const o of nothing) expect(story(gates(o)).log, JSON.stringify(o)).toEqual(plain.log);
  });

  it('`alarm` in a court of one group calls whom it always called', { timeout: 60_000 }, () => {
    const one = story(gates({ groups: [202] }));
    expect(one.calls.length).toBeGreaterThan(0);
    expect(story(gates({ groups: [202], alarm: {} })).log).toEqual(one.log);
  });
});

describe('members who count wherever they stand', () => {
  it('on the stand and on the roof they hold both gates for ten minutes, as holders like everyone else; killed, the gates lift', { timeout: 120_000 }, () => {
    const r = shutIn(gates(UP), { who: [104, 204] });
    r.run(600);
    expect([r.lifts, r.bars(), r.facts('holders'), r.facts('outsiders')]).toEqual([[], [true, true], [[104, 204], [104, 204]], [[], []]]);
    r.kill(104);
    r.run(200);
    expect([r.lifts, r.facts('holders')]).toEqual([[], [[204], [204]]]);
    r.kill(204);
    r.run(LIFT_CLEAR_S - 0.1);
    expect(r.lifts).toEqual([]);
    r.run(0.2);
    bothLifted(r);
  });

  it('the one on the stand alone, and one who hovers low, hold them too', { timeout: 60_000 }, () => {
    for (const at of [POSTS[104], { x: -4, y: 1.5, z: -10 }]) {
      const r = shutIn(gates(UP), { who: [104] });
      r.man(104).pos = { ...at };
      r.run(STALL_ALERT_S + STALL_MAX_S + 60);
      expect([r.lifts, r.bars()]).toEqual([[], [true, true]]);
    }
  });

  it('without the list each of them is let go', { timeout: 60_000 }, () => {
    for (const [id, s] of [[104, OUT_S], [204, STALL_ALERT_S + STALL_OPEN_S]]) {
      const r = shutIn(gates(), { who: [id] });
      r.run(s + LIFT_CLEAR_S + 0.3);
      bothLifted(r);
    }
  });

  it('fallen out of the world, or stuck inside a wall: let go after 5 s', () => {
    for (const at of [{ x: 15, y: -10, z: -5 }, { x: 15, y: 1, z: -5 }]) {
      const r = shutIn(gates(UP), { who: [204] });
      r.man(204).pos = { ...at };
      r.run(OUT_S - 0.1);
      expect(r.lifts).toEqual([]);
      r.run(LIFT_CLEAR_S + 0.3);
      bothLifted(r);
    }
  });

  it('stuck and shooting for ever from inside the wall: the watchdog lets him go, as any other; a second in a wall gives nothing away', { timeout: 60_000 }, () => {
    const r = shutIn(gates(UP), { who: [204] });
    r.man(204).pos = { x: 15, y: 1, z: -5 };
    r.run(STALL_ALERT_S + STALL_OPEN_S + 2, (t) => void (every(t, 5) && tell(r, 204)));
    bothLifted(r);
    expect(r.log.some((l) => l.includes('opened by the watchdog'))).toBe(true);
    const brief = shutIn(gates(UP), { who: [204] });
    brief.run(STALL_ALERT_S + STALL_MAX_S + 5);
    brief.man(204).pos = { x: 15, y: 1, z: -5 };
    brief.run(1);
    brief.man(204).pos = { ...POSTS[204] };
    brief.run(5);
    expect(brief.lifts).toEqual([]);
  });

  it('knocked outside with no way back in: let go after 30 s, as today', () => {
    // (with its parts: the box around them all takes in the notch, and from there he could walk back)
    const r = shutIn(gates({ courtParts: PARTS, ...UP }), { who: [204] });
    r.man(204).pos = { x: 30, y: 0, z: -10 };
    r.run(AWAY_S - 0.1);
    expect([r.lifts, r.facts('outsiders')]).toEqual([[], [[204], [204]]]);
    r.run(LIFT_CLEAR_S + 0.3);
    bothLifted(r);
  });

  it('beyond the searched ground, where nobody knows a way: he holds them against the watchdog too, but only by the list', { timeout: 60_000 }, () => {
    for (const listed of [true, false]) {
      const r = shutIn(gates(listed ? UP : {}), { who: [204] });
      r.man(204).pos = { x: 85, y: 0, z: -10 };
      r.run(STALL_ALERT_S + STALL_MAX_S + 60);
      expect(r.lifts, `listed ${listed}`).toHaveLength(listed ? 0 : 2);
    }
  });
});

describe('a court of several boxes', () => {
  const parts = (o: Partial<BarredGate> = {}) => gates({ courtParts: PARTS, ...o });

  it('the player in the notch is outside: the way in swings back, and shut it opens to him after a second', () => {
    const swings = (g: BarredGate[]) => {
      const r = rig(g);
      r.player.pos = { ...INSIDE };
      r.run(0.3);
      r.player.pos = { ...NOTCH };
      r.run(SHUT_TIME_S);
      return r.moves;
    };
    expect(swings(parts())).toEqual(['21 shutting', '21 open']);
    expect(swings(gates())).toEqual(['21 shutting', '21 shut']); // (the whole box: he counts as inside there)
    const r = shutIn(parts());
    r.player.pos = { ...NOTCH };
    r.run(OUTSIDE_S - 0.1);
    expect(r.bars()).toEqual([true, true]);
    r.run(0.2);
    expect(r.bars()).toEqual([false, true]);
    r.player.pos = { x: -10, y: 0, z: 10 }; // the other part is inside, though not where it shuts
    r.run(3);
    expect(r.bars()).toEqual([false, true]);
    r.player.pos = { ...INSIDE };
    r.run(SHUT_TIME_S + 0.2);
    expect(r.bars()).toEqual([true, true]);
    r.player.pos = { x: -10, y: 0, z: 10 };
    r.run(3);
    expect(r.bars()).toEqual([true, true]);
  });

  it('nor does the stall clock run while he is there', { timeout: 60_000 }, () => {
    const r = shutIn(parts());
    r.run(STALL_ALERT_S - 10);
    r.player.pos = { ...NOTCH };
    r.run(60);
    r.player.pos = { ...INSIDE };
    r.run(8);
    expect(r.calls).toEqual([]);
    r.run(1.5);
    expect(r.calls.length).toBeGreaterThan(0);
  });

  it('a member in the notch is outside, close behind the wall too: let go after 30 s', () => {
    for (const at of [NOTCH, BY_THE_WALL]) {
      const r = shutIn(parts(), { who: [101] });
      r.man(101).pos = { ...at };
      r.run(AWAY_S - 0.1);
      expect([r.lifts, r.facts('outsiders')]).toEqual([[], [[101], [101]]]);
      r.run(LIFT_CLEAR_S + 0.3);
      bothLifted(r);
    }
  });

  it('with a doorway he can walk back through he holds both gates, however long; right before it he still belongs to the court', { timeout: 60_000 }, () => {
    for (const [at, outside] of [[NOTCH, [101]], [BY_THE_WALL, []]] as [Vec3, number[]][]) {
      const r = shutIn(parts(), { who: [101], between: DOORWAY });
      r.man(101).pos = { ...at };
      r.run(STALL_ALERT_S + STALL_MAX_S + 60);
      expect([r.lifts, r.facts('holders'), r.facts('outsiders')]).toEqual([[], [[101], [101]], [outside, outside]]);
    }
  });

  it('and while he is there the way in does not shut', () => {
    for (const [g, moves] of [[parts(), []], [gates(), ['21 shutting', '21 shut']]] as [BarredGate[], string[]][]) {
      const r = rig(g, { who: [101, 102], between: DOORWAY });
      r.man(101).pos = { ...NOTCH };
      r.player.pos = { ...INSIDE };
      r.run(3);
      expect(r.moves).toEqual(moves);
    }
  });
});

describe('the alarm wakes one fight', () => {
  const alarm = (last?: number[]) => gates({ ...UP, courtParts: PARTS, alarm: last ? { last } : {} });

  it('standing still after waking one: that fight is called, all of it and nobody else, at every repeat; then the nearest other; the last one alone', { timeout: 60_000 }, () => {
    for (const g of [alarm([206]), alarm([206]).reverse()]) {
      const r = shutIn(g);
      r.man(201).aware = 'alert'; // (the camp is nearer)
      r.kill(203);
      r.run(STALL_ALERT_S + 3 * REALERT_S + 2);
      expect(r.fights()).toEqual(['202', '202', '202', '202']);
      expect(new Set(r.calls.map((c) => c.id))).toEqual(new Set([201, 202, 204]));
      r.calls.length = 0;
      r.kill(201, 202, 204);
      r.run(STALL_ALERT_S - 1);
      expect(r.calls).toEqual([]);
      r.run(2);
      expect(r.fights()).toEqual(['205']);
      expect(new Set(r.calls.map((c) => c.id))).toEqual(new Set(CAMP));
      r.calls.length = 0;
      r.kill(...CAMP);
      r.run(STALL_ALERT_S + 1);
      expect(r.fights()).toEqual(['206']);
      expect(r.lifts).toEqual([]);
    }
  });

  it('nobody knows of him: the fight nearest to where he stands, but never the last one before the others are dead, awake or not', { timeout: 60_000 }, () => {
    const by = (g: BarredGate[], at: Vec3, awake: number[] = []) => {
      const r = shutIn(g);
      r.player.pos = { ...at };
      for (const id of awake) r.man(id).aware = 'alert';
      r.run(STALL_ALERT_S + 1);
      return r.fights();
    };
    const besideHim = { x: -10, y: 0, z: 8 };
    expect(by(alarm(), INSIDE)).toEqual(['205']);
    expect(by(alarm(), { x: 8, y: 0, z: -12 })).toEqual(['202']);
    expect(by(alarm(), besideHim)).toEqual(['206']);
    expect(by(alarm([206]), besideHim)).toEqual(['205']);
    expect(by(alarm([206]), besideHim, [BERSERKER])).toEqual(['205']);
  });

  it('judged anew at every call, and never two groups on one step, even if the first gate\u2019s call has turned the order round', { timeout: 60_000 }, () => {
    for (const g of [alarm([206]), alarm([206]).reverse()]) {
      const r = shutIn(g);
      r.man(101).aware = r.man(201).aware = 'alert';
      for (const id of CAMP) r.man(id).goes = { x: -15, y: 0, z: 18 }; // (nearest until they are called, farthest from then on)
      r.run(STALL_ALERT_S + REALERT_S + 1);
      expect(r.fights()).toEqual(['205', '202']);
    }
  });

  it('without the option everyone is called', { timeout: 60_000 }, () => {
    const r = shutIn(gates({ ...UP, courtParts: PARTS }));
    r.man(201).aware = 'alert';
    r.run(STALL_ALERT_S + 1);
    expect(r.fights()).toEqual(['202+205+206']);
  });
});

describe('patience is never punished', () => {
  const sneaking = (o: Partial<BarredGate> = VILLAGE, who = ALL) => {
    const r = shutIn(gates(o), { who });
    r.player.tall = CROUCH_HEIGHT;
    return r;
  };

  it('five minutes of sneaking unseen: nobody is called and no gate opens; standing up starts the 90 s', { timeout: 60_000 }, () => {
    const r = shutIn(gates(VILLAGE));
    const stood = SHUT_TIME_S + 0.2; // (while it shut behind him)
    r.player.tall = CROUCH_HEIGHT;
    r.run(300);
    expect([r.calls, r.lifts, r.bars()]).toEqual([[], [], [true, true]]);
    r.player.tall = 1.7;
    r.run(STALL_ALERT_S - stood - 0.5);
    expect(r.calls).toEqual([]);
    r.run(1);
    expect(r.fights()).toEqual(['205']);
  });

  it('being noticed starts them, however low he keeps', { timeout: 60_000 }, () => {
    const r = sneaking();
    r.run(300);
    r.man(202).aware = 'suspicious';
    r.run(STALL_ALERT_S - 2);
    expect(r.calls).toEqual([]);
    r.run(2);
    expect(r.fights()).toEqual(['202']);
  });

  it('nor does the watchdog open while he sneaks unseen, before a call or after it', { timeout: 60_000 }, () => {
    const r = sneaking({ quiet: true }, [204]); // (up on the roof, and not listed)
    r.run(300);
    expect(r.lifts).toEqual([]);
    r.player.tall = 1.7;
    r.run(STALL_ALERT_S + 1);
    const called = r.calls.length;
    expect(called).toBeGreaterThan(0);
    r.player.tall = CROUCH_HEIGHT;
    r.man(204).aware = 'unaware'; // (he has lost him again)
    r.run(300);
    expect([r.calls.length, r.lifts]).toEqual([called, []]);
    r.player.tall = 1.7;
    r.run(STALL_OPEN_S + LIFT_CLEAR_S + 1);
    bothLifted(r);
  });

  it('240 s without a kill count only what the 90 s count, and no wound sets them back', { timeout: 60_000 }, () => {
    const r = sneaking();
    r.run(300);
    r.player.tall = 1.7;
    for (let i = 0; i < 3; i++) {
      r.run(60);
      r.man(101).life -= 1;
    }
    r.run(QUIET_KILL_S - 180 - 5);
    expect(r.calls).toEqual([]);
    r.run(6);
    expect(r.calls.length).toBeGreaterThan(0);
  });
});

describe('the village in small', () => {
  /** On foot from outside through the way in, until it has shut. */
  const walkIn = (r: Rig) => {
    r.player.pos = { ...START };
    r.run(6, () => {
      r.player.pos.z = Math.min(INSIDE.z, r.player.pos.z + 6 * FIXED_DT);
      if (r.player.pos.z < WELL_IN.min.z) expect(r.moves.at(-1)).not.toBe('21 shutting');
    });
    expect([r.moves.slice(-2), r.bars()]).toEqual([['21 shutting', '21 shut'], [true, true]]);
  };
  const lastOnesFall = (r: Rig, order: number[]) => {
    for (const id of order) {
      expect(r.lifts).toEqual([]);
      r.kill(id);
      r.run(id === order.at(-1) ? LIFT_CLEAR_S + 0.1 : 3);
    }
    bothLifted(r);
    expect(r.lifts.some((e) => e.restored)).toBe(false);
    expect(r.barred.openedIds()).toEqual([21, 22]);
  };

  it('in through the main gate, it shuts; they die in any order, and both gates lift on the same step', { timeout: 60_000 }, () => {
    for (const order of [ALL, [...ALL].reverse(), [204, 301, 101, 203, 104, 102, 201, 103, 202]])
      for (const g of [gates(VILLAGE), gates(VILLAGE).reverse()]) {
        const r = rig(g);
        expect(r.bars()).toEqual([false, true]);
        walkIn(r);
        expect(r.facts('holders')).toEqual([ALL, ALL]);
        lastOnesFall(r, order);
      }
  });

  it('a death in between: `reset` and `restore` put it all back, and it is cleared anew', { timeout: 60_000 }, () => {
    const r = rig(gates(VILLAGE));
    walkIn(r);
    r.kill(101, 102, 204, BERSERKER);
    r.run(STALL_ALERT_S + 1); // (and a fight has been called)
    expect(r.fights()).toEqual(['205']);
    r.calls.length = r.moves.length = 0;
    // in the game's order: the enemies leave, `reset`, the save point's enemies come in, `restore`, he is put at the point
    r.player.life = 0;
    r.sim.actors = r.sim.actors.filter((a) => a === r.player);
    expect(r.barred.reset([])).toEqual([]);
    expect(r.bars()).toEqual([false, true]);
    r.enter(ALL);
    r.barred.restore();
    r.player.pos = { ...START };
    r.player.life = 30;
    r.sim.events.emit('playerRespawn', { pos: { ...START } });
    expect([r.moves, r.lifts]).toEqual([['21 open at once'], []]);
    r.run(3);
    expect(r.facts('holders')).toEqual([ALL, ALL]);
    walkIn(r);
    r.run(STALL_ALERT_S - 10);
    expect(r.calls).toEqual([]); // (the clocks began at zero)
    lastOnesFall(r, [...ALL].reverse());
  });
});

describe('level faults of the four options', () => {
  const faults = (g: BarredGate[], enemies?: EnemySpawn[]) => barredGateProblems(level(g, CLOSED, enemies));
  const says = (id: number, what: string) => expect.stringMatching(new RegExp(`gate ${id}\\].*${what}`));
  const both = (what: string) => [says(21, what), says(22, what)];

  it('a sound village has none, in either order; nor has an id that has no spawn at all', () => {
    expect(faults(gates(VILLAGE))).toEqual([]);
    expect(faults(gates(VILLAGE).reverse())).toEqual([]);
    expect(faults(gates({ ...VILLAGE, anywhere: [104, 204, 999] }))).toEqual([]);
  });

  it('`anywhere` and `alarm.last` name only whom the gate counts', () => {
    const stranger = [...ALL.map((id) => spawn(id)), spawn(401, INSIDE, 400)];
    expect(faults(gates({ ...VILLAGE, anywhere: [104, 401] }), stranger)).toEqual(both('anywhere.*#401'));
    expect(faults(gates({ ...VILLAGE, alarm: { last: [206, 400] } }), stranger)).toEqual(both('alarm.last.*group 400'));
  });

  it('a part that reaches out of the court, and a member posted over none', () => {
    expect(faults(gates({ ...VILLAGE, courtParts: [SOUTH, box3(-20, -0.5, 0, 0, 3, 21)] }))).toEqual(both('part of its court reaches out'));
    expect(faults(gates(VILLAGE), ALL.map((id) => spawn(id, id === 101 ? NOTCH : POSTS[id])))).toEqual(both('posted over no part.*enemy 101'));
  });

  it('`shutsBehind` inside the court but in no single part; the bar of the way in standing in a part, not merely in the box', () => {
    const [wayIn, wayOut] = gates(VILLAGE);
    expect(faults([{ ...wayIn, shutsBehind: box3(-20, -0.5, -12, 0, 3, 5) }, wayOut])).toEqual([says(21, 'not inside one of its parts')]);
    expect(faults([{ ...wayIn, bar: [box3(-2, 0, -19.5, 2, 4, -19)] }, wayOut])).toEqual([says(21, 'bar stands inside')]);
    expect(faults([{ ...wayIn, bar: [box3(8, 0, 10, 12, 4, 10.5)] }, wayOut])).toEqual([]);
  });

  it('each option must be the same on every gate of the court; said once', () => {
    const other: [string, Partial<BarredGate>][] = [
      ['courtParts', { courtParts: undefined }], ['anywhere', { anywhere: [104] }], ['anywhere', { anywhere: undefined }],
      ['alarm', { alarm: undefined }], ['alarm', { alarm: {} }], ['quiet', { quiet: undefined }],
    ];
    for (const [what, o] of other) {
      const pair = [gates(VILLAGE)[0], gates({ ...VILLAGE, ...o })[1]];
      expect(faults(pair), what).toEqual([says(21, `\`${what}\` is not the same`)]);
      expect(faults([...pair].reverse()), what).toEqual([says(21, `\`${what}\` is not the same`)]);
      // two ordinary gates: of the first
      expect(faults([{ ...pair[0], shutsBehind: undefined }, pair[1]]), what).toEqual([says(21, `\`${what}\` is not the same`)]);
    }
  });
});
