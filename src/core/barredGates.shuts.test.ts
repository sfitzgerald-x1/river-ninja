// A gate that shuts behind him, and a court that may be cleared quietly (contract: BarredGate.shutsBehind / quiet): the walled
// village's two gates. The palace's rule for every other gate is barredGates.test.ts, unchanged.
import { describe, expect, it, vi } from 'vitest';
import { AWAY_MAX_S, AWAY_S, BarredGates, barredGateProblems, LIFT_CLEAR_S, OUTSIDE_S, QUIET_KILL_S, SHUT_TIME_S, STALL_ALERT_S, STALL_MAX_S, STALL_OPEN_S } from './barredGates';
import type { Actor, Awareness, BarredGate, EnemySpawn, GameEvents, Level } from './contract';
import { CROUCH_HEIGHT, FIXED_DT } from './contract';
import { GateController } from './gates';
import { emptyInput } from './input';
import { box3, type Box3, type Vec3 } from './math';
import { Sim } from './sim';
import { terrainFromFn } from './terrain';

// A walled court x, z −20..20 on flat ground; the way in at z −20.5..−20 (he walks +z), the way out at z 20..20.5
const COURT = box3(-20, -0.5, -20, 20, 3, 20);
const IN = box3(-2, 0, -20.5, 2, 4, -20);
const OUT = box3(-2, 0, 20, 2, 4, 20.5);
const WELL_IN = box3(-20, -0.5, -12, 20, 3, 20);
const WALLS = [
  box3(-20.5, 0, -20.5, -2, 6, -20), box3(2, 0, -20.5, 20.5, 6, -20), box3(-20.5, 0, 20, -2, 6, 20.5), box3(2, 0, 20, 20.5, 6, 20.5),
  box3(-20.5, 0, -20, -20, 6, 20), box3(20, 0, -20, 20.5, 6, 20),
  // outside, a pit with no way out (FAR_OUT)
  box3(28, 0, -2, 28.5, 6, 2), box3(31.5, 0, -2, 32, 6, 2), box3(28.5, 0, -2, 31.5, 6, -1.5), box3(28.5, 0, 1.5, 31.5, 6, 2),
];
const gates = (o: Partial<BarredGate> = {}): BarredGate[] => [
  { id: 21, bar: [IN], court: COURT, groups: [40], shutsBehind: WELL_IN, ...o },
  { id: 22, bar: [OUT], court: COURT, groups: [40], ...o, shutsBehind: undefined },
];
const bothOrders = () => [gates(), gates().reverse()];
const spawn = (id: number): EnemySpawn => ({ id, kind: 'ninja', pos: { x: 0, y: 0, z: 0 }, yaw: 0, groupId: 40 });
const level = (g: BarredGate[]): Level => ({
  terrain: terrainFromFn(-60, -60, 2, 61, 61, () => 0), solids: WALLS.map((box, i) => ({ id: i + 1, box, material: 'stone' })), zones: [], rivers: [], decor: [], checkpoints: [], forts: [],
  bounds: box3(-60, -20, -60, 60, 60, 60), spawns: { player: { x: 0, y: 0, z: -30 }, playerYaw: 0, enemies: [spawn(101), spawn(102)] }, barredGates: g,
} as unknown as Level);

interface Body extends Actor { pos: Vec3; life: number; tall: number; aware: Awareness; noticed: number }
function body(id: number, pos: Vec3, faction: 'player' | 'enemy' = 'enemy'): Body {
  const b = {
    id, faction, kind: faction === 'player' ? 'player' : 'ninja', pos: { ...pos }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, life: 30, tall: 1.7, aware: 'unaware' as Awareness, noticed: 0,
    bounds: (): Box3 => box3(b.pos.x - 0.35, b.pos.y, b.pos.z - 0.35, b.pos.x + 0.35, b.pos.y + b.tall, b.pos.z + 0.35),
    alive: () => b.life > 0, hp: () => b.life, maxHp: () => 30, awareness: () => b.aware, notice: () => void b.noticed++, update: () => undefined,
  };
  return b as unknown as Body;
}

const START: Vec3 = { x: 0, y: 0, z: -30 };
const INSIDE: Vec3 = { x: 0, y: 0, z: -10 };
const FAR_OUT: Vec3 = { x: 30, y: 0, z: 0 };
const POSTS: Record<number, Vec3> = { 101: { x: -8, y: 0, z: 5 }, 102: { x: 8, y: 0, z: 5 } };

function rig(g = gates(), opened?: number[]) {
  const sim = new Sim(level(g));
  const barred = new BarredGates(sim, { ...(opened ? { opened } : {}), warn: () => undefined });
  const doors = new GateController(sim, { extraSolids: () => barred.solids() });
  barred.composeWith(() => doors.refresh());
  const player = body(1, START, 'player');
  const a = body(101, POSTS[101]);
  const b = body(102, POSTS[102]);
  for (const x of [player, a, b]) sim.add(x);
  const solid = (q: Box3) => !sim.physics.isFree(box3(-0.2, 0.5, q.min.z + 0.1, 0.2, 1.5, q.max.z - 0.1));
  const moves: string[] = [];
  const shutEvents: GameEvents['barredGateShut'][] = [];
  /** Was the way in solid when each of its events came? */
  const solidAt: boolean[] = [];
  const lifts: GameEvents['barredGate'][] = [];
  const liftedAt: number[] = [];
  sim.events.on('barredGateShut', (e) => {
    moves.push(`${e.gateId} ${e.state}${e.restored ? ' at once' : ''}`);
    shutEvents.push(e);
    solidAt.push(solid(IN));
  });
  sim.events.on('barredGate', (e) => {
    lifts.push(e);
    liftedAt.push(sim.time);
  });
  const run = (s: number, each?: () => void) => {
    for (let i = 0; i < Math.round(s / FIXED_DT); i++) {
      each?.();
      sim.step(emptyInput(), FIXED_DT);
      doors.step();
      barred.step();
    }
  };
  /** Per gate: lifted for good, solid now. */
  const facts = () => Object.fromEntries(barred.facts().map((f) => [f.def.id, { open: f.open, shut: f.shut }]));
  return { sim, barred, player, a, b, moves, shutEvents, solidAt, lifts, liftedAt, run, facts, wayIn: () => solid(IN), wayOut: () => solid(OUT) };
}
type Rig = ReturnType<typeof rig>;

/** He has walked well in and the way in has shut behind him. */
function shutIn(g = gates()): Rig {
  const r = rig(g);
  r.player.pos = { ...INSIDE };
  r.run(SHUT_TIME_S + 0.2);
  expect([r.moves, r.wayIn(), r.wayOut()]).toEqual([['21 shutting', '21 shut'], true, true]);
  return r;
}

/** A death, in the game's order (src/game/worldReset.ts, main.ts): the enemies leave, `reset`, the save point's enemies come in,
 *  `restore`, he is put at the point, `playerRespawn`; no sim step in between. What each call said and left behind. */
function die(r: Rig, o: { opened?: number[]; back?: number[]; respawn?: boolean } = {}) {
  const seen = () => ({ moves: r.moves.length, lifts: r.lifts.length });
  const before = seen();
  r.player.life = 0;
  r.sim.actors = r.sim.actors.filter((x) => x === r.player);
  const returned = r.barred.reset(o.opened ?? []);
  const afterReset = { ...seen(), solid: [r.wayIn(), r.wayOut()] };
  const men = (o.back ?? [101, 102]).map((id) => body(id, POSTS[id]));
  for (const m of men) r.sim.add(m);
  r.barred.restore();
  r.player.pos = { ...START };
  r.player.life = 30;
  if (o.respawn !== false) r.sim.events.emit('playerRespawn', { pos: { ...START } });
  expect({ moves: afterReset.moves, lifts: afterReset.lifts }).toEqual(before); // (`reset` emits nothing)
  return { returned, solid: afterReset.solid, men, moves: r.moves.slice(before.moves), lifts: r.lifts.slice(before.lifts).map((e) => [e.gateId, !!e.restored]) };
}

describe('a gate that shuts behind him', () => {
  it('starts open; the way out starts shut; it shuts once he is well inside, with a swing that is not solid', () => {
    const r = rig();
    expect([r.wayIn(), r.wayOut()]).toEqual([false, true]);
    expect(r.barred.stateOf(21)).toEqual({ state: 'open' });
    expect(r.barred.stateOf(22)).toEqual({ state: 'barred' });
    expect(r.barred.stateOf(99)).toBeNull();
    r.player.pos = { x: 0, y: 0, z: -13 }; // through the gateway, not yet well in
    r.run(5);
    expect(r.moves).toEqual([]);
    r.player.pos = { ...INSIDE };
    r.run(SHUT_TIME_S - 0.1, () => expect(r.wayIn()).toBe(false));
    expect(r.moves).toEqual(['21 shutting']);
    expect(r.wayIn()).toBe(false);
    expect(r.barred.stateOf(21)?.state).toBe('shutting');
    expect(r.barred.stateOf(21)?.left).toBeLessThan(0.2);
    r.run(0.2);
    expect(r.shutEvents).toEqual([{ gateId: 21, pos: { x: 0, y: 2, z: -20.25 }, state: 'shutting', shutIn: SHUT_TIME_S }, { gateId: 21, pos: { x: 0, y: 2, z: -20.25 }, state: 'shut' }]);
    expect(r.solidAt).toEqual([false, true]); // (solid first, then the event)
    expect(r.wayIn()).toBe(true);
    expect(r.barred.stateOf(21)).toEqual({ state: 'shut' });
    expect([r.a.noticed, r.b.noticed]).toEqual([0, 0]); // (quietly: it alerts nobody)
  });

  it('`shutTime` sets the swing', () => {
    const r = rig(gates({ shutTime: 2 }));
    r.player.pos = { ...INSIDE };
    r.run(1.9);
    expect([r.shutEvents[0].shutIn, r.wayIn()]).toEqual([2, false]);
    r.run(0.2);
    expect(r.wayIn()).toBe(true);
  });

  // (the strangers here are nobody the gate counts: it is their bodies alone that hold it)
  it('never on a body in the gateway: it waits; one that steps in while it swings makes it swing back; it shuts when clear', () => {
    const r = rig();
    const stranger = body(10_004, { x: 0, y: 0, z: -20.2 });
    r.sim.add(stranger);
    r.player.pos = { ...INSIDE };
    r.run(10);
    expect(r.moves).toEqual([]);
    stranger.pos = { x: 5, y: 0, z: 0 };
    r.run(0.3);
    stranger.pos = { x: 1, y: 0, z: -20.2 };
    r.run(2, () => expect(r.wayIn()).toBe(false));
    expect(r.moves).toEqual(['21 shutting', '21 open']);
    stranger.life = 0; // a body on the ground there is no living one
    r.run(1.5);
    expect(r.moves.slice(2)).toEqual(['21 shutting', '21 shut']);
  });

  it('nor through a dead one that still lies there: it waits until that is gone (each class says so in its own way)', () => {
    for (const says of ['corpseExpired', 'gone']) {
      const r = rig();
      let over = false;
      r.sim.add(Object.assign(body(10_004, { x: 0, y: 0, z: -20.2 }), { life: 0, [says]: () => over }));
      r.player.pos = { ...INSIDE };
      r.run(3);
      expect(r.moves, says).toEqual([]);
      over = true;
      r.run(SHUT_TIME_S + 0.2);
      expect(r.moves, says).toEqual(['21 shutting', '21 shut']);
    }
  });

  it('never on his own body, at the start of the swing or at its end', () => {
    const inGateway = { x: 0, y: 0, z: -19.8 }; // his feet in the court, his back in the gateway
    const r = rig(gates({ shutsBehind: COURT }));
    r.player.pos = { ...inGateway };
    r.run(5);
    expect(r.moves).toEqual([]);
    r.player.pos = { ...INSIDE };
    r.run(0.3);
    r.player.pos = { ...inGateway };
    r.run(3);
    expect([r.moves, r.wayIn()]).toEqual([['21 shutting', '21 open'], false]);
  });

  it('never on a vanished assassin: a body that is there but not alive() and has health left holds the gateway', () => {
    const r = rig();
    r.sim.add(Object.assign(body(10_004, { x: 0, y: 0, z: -20.2 }), { alive: () => false }));
    r.player.pos = { ...INSIDE };
    r.run(5);
    expect(r.moves).toEqual([]);
  });

  it('it does not start while he is in the air or dead; a jump at the end of the swing does not stop it', () => {
    const r = rig();
    r.player.pos = { ...INSIDE, y: 2 };
    r.run(3);
    r.player.pos.y = 0;
    r.player.life = 0;
    r.run(3);
    expect(r.moves).toEqual([]);
    r.player.life = 30;
    r.run(0.2);
    r.player.pos.y = 4;
    r.run(1);
    expect(r.moves).toEqual(['21 shutting', '21 shut']);
  });

  it('never with him outside, or dead: running back out as it swings opens it, and so does dying', () => {
    const r = rig();
    r.player.pos = { ...INSIDE };
    r.run(0.2);
    r.player.pos = { x: 0, y: 0, z: -25 };
    r.run(5, () => expect(r.wayIn()).toBe(false));
    expect(r.moves).toEqual(['21 shutting', '21 open']);
    const d = rig();
    d.player.pos = { ...INSIDE };
    d.run(0.2);
    d.player.life = 0;
    d.run(5);
    expect([d.moves, d.wayIn()]).toEqual([['21 shutting', '21 open'], false]);
  });

  it('nobody left to fight while it swings: open again at once, not at the end of the swing', () => {
    const r = rig();
    r.player.pos = { ...INSIDE };
    r.run(0.3);
    r.a.life = r.b.life = 0;
    r.run(0.05);
    expect(r.moves).toEqual(['21 shutting', '21 open']);
    r.run(LIFT_CLEAR_S + 0.1);
    expect(r.lifts.map((e) => [e.gateId, !!e.restored])).toEqual([[21, true], [22, false]]);
    r.run(3);
    expect(r.moves).toHaveLength(2);
  });
});

describe('members outside the court', () => {
  it('it does not shut while one it counts is out there, starts when he comes back in, and swings back if one leaves meanwhile', () => {
    const r = rig();
    r.player.pos = { ...INSIDE };
    r.a.pos = { ...FAR_OUT };
    r.run(10);
    expect(r.moves).toEqual([]);
    r.a.pos = { ...POSTS[101] };
    r.run(0.3);
    expect(r.moves).toEqual(['21 shutting']);
    r.b.pos = { ...FAR_OUT };
    r.run(5);
    expect([r.moves, r.wayIn()]).toEqual([['21 shutting', '21 open'], false]);
    r.b.pos = { ...POSTS[102] };
    r.run(1.5);
    expect([r.moves.slice(2), r.wayIn()]).toEqual([['21 shutting', '21 shut'], true]);
  });

  it('one let go after his 30 s out there no longer keeps it waiting: it shuts on the other, and nothing has lifted', () => {
    const r = rig();
    r.player.pos = { ...INSIDE };
    r.a.pos = { ...FAR_OUT };
    r.run(AWAY_S - 0.1);
    expect(r.moves).toEqual([]);
    r.run(SHUT_TIME_S + 0.4);
    expect([r.moves, r.lifts, r.wayOut()]).toEqual([['21 shutting', '21 shut'], [], true]);
  });

  it('they come out to meet him: alive outside they hold both gates; dead there, both lift after a second', () => {
    for (const order of bothOrders()) {
      const r = rig(order);
      r.a.pos = { x: -3, y: 0, z: -26 };
      r.b.pos = { x: 3, y: 0, z: -26 };
      r.run(AWAY_S + 5); // (no 30 s for them while he is outside too)
      expect(r.lifts).toEqual([]);
      expect(r.wayOut()).toBe(true);
      r.a.life = 0;
      r.run(5);
      expect(r.lifts).toEqual([]); // (one is enough)
      r.b.life = 0;
      r.run(LIFT_CLEAR_S - 0.1);
      expect(r.lifts).toEqual([]);
      r.run(0.2);
      expect(r.lifts.map((e) => e.gateId).sort()).toEqual([21, 22]);
      expect(r.liftedAt[0]).toBe(r.liftedAt[1]);
    }
  });

  it('luring all of them out and slipping in past them wins nothing, however long he waits: neither gate lifts, nor does the way in shut on an empty court', { timeout: 60_000 }, () => {
    const r = rig();
    r.a.pos = { x: -3, y: 0, z: -26 };
    r.b.pos = { x: 3, y: 0, z: -26 };
    r.run(5);
    r.player.pos = { ...INSIDE };
    r.run(AWAY_MAX_S + 5);
    expect([r.lifts, r.moves, r.wayIn(), r.wayOut()]).toEqual([[], [], false, true]);
    r.run(STALL_ALERT_S + STALL_MAX_S); // (nor does the watchdog open on them: he can walk out to them)
    expect([r.lifts, r.moves, r.wayIn(), r.wayOut()]).toEqual([[], [], false, true]);
    r.a.pos = { ...POSTS[101] };
    r.b.pos = { ...POSTS[102] };
    r.run(SHUT_TIME_S + 0.2);
    expect(r.moves).toEqual(['21 shutting', '21 shut']);
  });

  it('one in the air holds it just the same; so does one far out, whether he moves or stands still', { timeout: 60_000 }, () => {
    const up = rig();
    up.a.life = 0;
    up.b.pos = { x: -3, y: 4, z: -26 };
    up.player.pos = { ...INSIDE };
    up.run(AWAY_MAX_S + 5);
    expect([up.lifts, up.moves]).toEqual([[], []]);
    const far = rig();
    far.a.life = 0;
    far.b.pos = { x: 0, y: 0, z: 45 };
    far.player.pos = { ...INSIDE };
    for (let k = 0; k < 8; k++) {
      far.run(15);
      far.b.pos.x = k % 2 ? 0 : 3;
    }
    expect([far.lifts, far.moves]).toEqual([[], []]);
    far.run(2 * AWAY_S + LIFT_CLEAR_S + 0.3); // (standing still)
    expect([far.lifts, far.moves]).toEqual([[], []]);
  });

  it('the ways on foot are worked out at the load only, never in play nor after a death', () => {
    const r = rig();
    const asked = vi.spyOn(r.sim.physics, 'querySolids');
    r.a.pos = { x: -3, y: 0, z: -26 };
    r.b.pos = { ...FAR_OUT };
    r.player.pos = { ...INSIDE };
    r.run(AWAY_S + 3);
    die(r);
    expect(asked).not.toHaveBeenCalled();
  });

  it('nor is the floor inside, for one who hangs off it: `prepareWays` has searched it for the way in open and shut', () => {
    const searches = (prepared: boolean) => {
      const r = rig();
      if (prepared) for (const _ of r.barred.prepareWays());
      const asked = vi.spyOn(r.sim.physics, 'querySolids');
      const each = [asked.mock.calls.length];
      const count = () => void each.push(asked.mock.calls.length);
      r.a.pos = { x: -3, y: 2.6, z: 5 };
      r.run(0.5); // the way in open
      count();
      r.player.pos = { ...INSIDE };
      r.run(SHUT_TIME_S + 0.5); // shut behind him
      expect(r.wayIn()).toBe(true);
      count();
      die(r).men[0].pos = { x: -3, y: 2.6, z: 5 }; // and open again
      r.run(0.5);
      count();
      return each.map((n, i) => (i ? n - each[i - 1] : n)).slice(1);
    };
    const [open, shut] = searches(false);
    expect(Math.min(open, shut), 'the control: both are searched for').toBeGreaterThan(1000);
    expect(searches(true)).toEqual([0, 0, 0]);
  });

  it('one stuck in the wall outside is no trap either', () => {
    const r = rig();
    r.a.life = 0;
    r.b.pos = { x: 10, y: 0, z: -20.35 };
    r.player.pos = { ...INSIDE };
    r.run(AWAY_S + LIFT_CLEAR_S + 0.3);
    expect(r.lifts).toHaveLength(2);
  });

  it('it counts anew in the very step it closes: one let go who is suddenly back before the doorway is not shut out', () => {
    const r = rig();
    r.player.pos = { ...INSIDE };
    r.a.pos = { ...FAR_OUT };
    r.run(AWAY_S + 0.3); // (let go: the gate swings on the other)
    expect(r.barred.stateOf(21)?.state).toBe('shutting');
    r.run(5, () => {
      if ((r.barred.stateOf(21)?.left ?? 9) <= FIXED_DT * 1.5) r.a.pos = { x: 0, y: 0, z: -22.9 };
    });
    expect([r.moves, r.wayIn(), r.lifts]).toEqual([['21 shutting', '21 open'], false, []]);
  });

  it('one stuck outside for good is no trap: he walks in, and after the 30 s both lift, on the same step', () => {
    for (const order of bothOrders()) {
      const r = rig(order);
      r.a.life = 0;
      r.b.pos = { ...FAR_OUT };
      r.run(5);
      r.player.pos = { ...INSIDE };
      r.run(AWAY_S - 0.1);
      expect([r.lifts, r.wayOut()]).toEqual([[], true]);
      r.run(LIFT_CLEAR_S + 0.3);
      expect(r.lifts).toHaveLength(2);
      expect(r.liftedAt[0]).toBe(r.liftedAt[1]);
      expect([r.wayIn(), r.wayOut()]).toEqual([false, false]);
    }
  });

  it('put back outside with the last ones outside too: the way in opens to him, and nothing lifts while one lives', () => {
    const r = shutIn();
    r.a.pos = { x: 25, y: 0, z: 4 };
    r.player.pos = { x: 25, y: 0, z: 0 };
    r.run(OUTSIDE_S + 0.1);
    expect(r.wayIn()).toBe(false);
    r.b.pos = { x: 25, y: 0, z: -4 };
    r.run(5);
    expect(r.lifts).toEqual([]);
    r.a.life = r.b.life = 0;
    r.run(LIFT_CLEAR_S + 0.1);
    expect(r.lifts).toHaveLength(2);
  });

  it('one waiting before the gateway, which has opened again, can be walked to: a long stall while it was shut gives nothing away', { timeout: 60_000 }, () => {
    const r = shutIn();
    r.a.life = 0;
    r.run(STALL_ALERT_S + STALL_OPEN_S + 2); // (the ways on foot are worked out here, with the bars solid)
    expect(r.lifts).toEqual([]);
    r.player.pos = { ...START };
    r.run(OUTSIDE_S + 0.1);
    expect(r.wayIn()).toBe(false);
    r.b.pos = { x: 0, y: 0, z: -21.5 };
    r.player.pos = { ...INSIDE };
    r.run(5);
    expect(r.lifts).toEqual([]);
  });
});

describe('never shut out', () => {
  it('on the ground outside for a second it opens to him, and walking in shuts it again; a hop over the edge does not open it', () => {
    const r = shutIn();
    r.player.pos = { x: 25, y: 3, z: 0 }; // in the air over the wall
    r.run(3);
    r.player.pos = { x: 25, y: 0, z: 0 };
    r.run(0.5);
    r.player.pos = { ...INSIDE };
    r.run(1);
    expect(r.wayIn()).toBe(true);
    // a second in all, but with a break: in the air, then dead
    for (const gap of [() => (r.player.pos.y = 1), () => (r.player.life = 0)]) {
      r.player.pos = { x: 25, y: 0, z: 0 };
      r.run(OUTSIDE_S - 0.3);
      gap();
      r.run(0.1);
      r.player.pos.y = 0;
      r.player.life = 30;
      r.run(OUTSIDE_S - 0.3);
      expect(r.wayIn()).toBe(true);
      r.player.pos = { ...INSIDE };
      r.run(0.1);
    }
    r.player.pos = { x: 25, y: 0, z: 0 };
    r.run(OUTSIDE_S - 0.1);
    expect(r.wayIn()).toBe(true);
    r.run(0.2);
    expect([r.wayIn(), r.wayOut()]).toEqual([false, true]);
    r.player.pos = { ...INSIDE };
    r.run(2);
    expect(r.moves).toEqual(['21 shutting', '21 shut', '21 open', '21 shutting', '21 shut']);
    expect(r.solidAt).toEqual([false, true, false, false, true]);
  });
});

describe('the lift', () => {
  it('both gates lift on the same step, a second after the last member falls, in either order, and stay open', () => {
    for (const order of bothOrders()) {
      const r = shutIn(order);
      r.a.life = r.b.life = 0;
      r.run(LIFT_CLEAR_S - 0.1);
      expect([r.wayIn(), r.wayOut()]).toEqual([true, true]);
      r.run(0.2);
      expect([r.wayIn(), r.wayOut()]).toEqual([false, false]);
      expect(r.lifts.map((e) => [e.gateId, 'restored' in e])).toEqual(order.map((g) => [g.id, false]));
      expect(r.liftedAt[0]).toBe(r.liftedAt[1]);
      r.a.life = 30; // (even with one back in the court)
      r.player.pos = { ...START };
      r.run(2);
      r.player.pos = { ...INSIDE };
      r.run(5);
      expect([r.wayIn(), r.wayOut(), r.moves.length, r.lifts.length]).toEqual([false, false, 2, 2]);
      expect(r.barred.openedIds()).toEqual([21, 22]);
      expect(r.barred.stateOf(21)).toEqual({ state: 'lifted' });
    }
  });

  // (the first gate's bars gone, he would stand open to the court again, count, and keep the second one shut)
  it('also when the last one was let go right behind the bars of either gate', () => {
    for (const order of bothOrders())
      for (const z of [-21.5, 21.5]) {
        const r = shutIn(order);
        r.a.life = 0;
        r.b.pos = { x: 0, y: 0, z };
        r.run(AWAY_S - 0.1);
        expect(r.lifts).toEqual([]);
        r.run(LIFT_CLEAR_S + 0.3);
        expect(r.lifts.map((e) => e.gateId), `${order[0].id} first, z ${z}`).toEqual(order.map((g) => g.id));
        expect(r.liftedAt[0]).toBe(r.liftedAt[1]);
      }
  });

  it('a court cleared from outside: the way in never shuts, and has nothing to draw', () => {
    const r = rig();
    r.a.life = r.b.life = 0;
    r.run(2);
    expect(r.lifts.map((e) => [e.gateId, !!e.restored])).toEqual([[21, true], [22, false]]);
    r.player.pos = { ...INSIDE };
    r.run(5);
    expect(r.moves).toEqual([]);
  });
});

describe('a death', () => {
  it('inside, back to a point from before: the way in stands open, the way out is solid, one event, and walking in shuts it again', () => {
    const r = shutIn();
    const d = die(r);
    expect(d.returned).toEqual([]);
    expect(d.solid).toEqual([false, true]); // (from `reset` on: his place is validated against these)
    expect(d.moves).toEqual(['21 open at once']);
    expect(r.shutEvents.at(-1)).toEqual({ gateId: 21, pos: { x: 0, y: 2, z: -20.25 }, state: 'open', restored: true });
    expect(d.lifts).toEqual([]);
    r.run(5);
    expect([r.wayIn(), r.wayOut(), r.moves.length]).toEqual([false, true, 3]);
    r.player.pos = { ...INSIDE };
    r.run(2);
    expect(r.moves.slice(3)).toEqual(['21 shutting', '21 shut']);
    for (const m of d.men) m.life = 0;
    r.run(LIFT_CLEAR_S + 0.1);
    expect(r.lifts.map((e) => [e.gateId, !!e.restored])).toEqual([[21, false], [22, false]]);
  });

  it('while it swings: one event, and the old swing never ends', () => {
    const r = rig();
    r.player.pos = { ...INSIDE };
    r.run(0.3);
    expect(die(r).moves).toEqual(['21 open at once']);
    expect(r.barred.stateOf(21)).toEqual({ state: 'open' });
    r.run(3);
    expect(r.moves).toEqual(['21 shutting', '21 open at once']);
  });

  it('while it stands open: the one event all the same (the drawing need not know how it stood)', () => {
    const r = rig();
    r.run(1);
    expect(die(r)).toMatchObject({ returned: [], solid: [false, true], moves: ['21 open at once'], lifts: [] });
  });

  it('after both have lifted, back to a point from before: only the way out is named as shut again; the way in stands open', () => {
    const r = shutIn();
    r.a.life = r.b.life = 0;
    r.run(LIFT_CLEAR_S + 0.1);
    expect(r.barred.openedIds()).toEqual([21, 22]);
    expect(die(r)).toMatchObject({ returned: [22], solid: [false, true], moves: ['21 open at once'], lifts: [] });
    expect([r.barred.openedIds(), r.barred.isOpen(21), r.barred.stateOf(21)]).toEqual([[], false, { state: 'open' }]);
    r.run(3);
    expect([r.wayIn(), r.wayOut()]).toEqual([false, true]);
    r.player.pos = { ...INSIDE };
    r.run(2);
    expect([r.wayIn(), r.wayOut()]).toEqual([true, true]);
  });

  it('after both have lifted, back to a point where they had: both stay lifted', () => {
    const r = shutIn();
    r.a.life = r.b.life = 0;
    r.run(LIFT_CLEAR_S + 0.1);
    expect(die(r, { opened: [21, 22], back: [] })).toMatchObject({ returned: [], solid: [false, false], moves: [], lifts: [[21, true], [22, true]] });
  });

  it('back to a point where the court is empty: the way in that was shut lifts, and its lift is all there is to tell', () => {
    const d = die(shutIn(), { back: [] });
    expect([d.moves, d.lifts]).toEqual([[], [[21, true], [22, true]]]);
  });

  it('a respawn without a reset (whoever he killed stays dead) opens it too, shut or swinging, at once and once', () => {
    const r = shutIn();
    r.a.life = 0;
    r.player.life = 0;
    r.run(3);
    expect(r.wayIn()).toBe(true);
    r.player.pos = { ...START };
    r.player.life = 30;
    r.sim.events.emit('playerRespawn', { pos: { ...START } });
    r.sim.events.emit('playerRespawn', { pos: { ...START } });
    expect([r.wayIn(), r.wayOut()]).toEqual([false, true]);
    r.run(5);
    r.player.pos = { ...INSIDE };
    r.run(0.3);
    r.player.pos = { ...START };
    r.sim.events.emit('playerRespawn', { pos: { ...START } });
    r.run(3);
    expect(r.moves.slice(2)).toEqual(['21 open at once', '21 shutting', '21 open at once']);
    r.b.life = 0;
    r.run(LIFT_CLEAR_S + 0.1);
    expect(r.lifts).toHaveLength(2);
  });
});

describe('a load', () => {
  it('with the court not cleared: the way in open, the way out shut, wherever he is, and no event; a cleared one, both open', () => {
    for (const him of [START, INSIDE]) {
      const r = rig(gates(), []);
      r.player.pos = { ...him };
      r.barred.restore();
      expect([r.wayIn(), r.wayOut(), r.lifts, r.moves]).toEqual([false, true, [], []]);
      expect(r.barred.stateOf(21)).toEqual({ state: 'open' });
    }
    const done = rig(gates(), [21, 22]);
    expect(done.facts()).toEqual({ 21: { open: true, shut: false }, 22: { open: true, shut: false } });
    done.barred.restore();
    expect([done.wayIn(), done.wayOut()]).toEqual([false, false]);
    expect(done.lifts.map((e) => [e.gateId, !!e.restored])).toEqual([[21, true], [22, true]]);
    done.player.pos = { ...INSIDE };
    done.run(5);
    expect(done.moves).toEqual([]);
  });
});

describe('what the gates say of themselves', () => {
  it('`open` is lifted for good, `shut` is solid now: for both kinds, in every state', () => {
    const r = rig();
    const barred = { open: false, shut: true };
    const free = { open: false, shut: false };
    const lifted = { open: true, shut: false };
    expect(r.facts()).toEqual({ 21: free, 22: barred });
    r.player.pos = { ...INSIDE };
    r.run(0.3); // swinging
    expect(r.facts()).toEqual({ 21: free, 22: barred });
    r.run(1);
    expect(r.facts()).toEqual({ 21: barred, 22: barred });
    expect([r.barred.isOpen(21), r.barred.openedIds()]).toEqual([false, []]);
    r.player.pos = { ...START };
    r.run(OUTSIDE_S + 0.1); // shut out: it stands open, and is not lifted
    expect(r.facts()).toEqual({ 21: free, 22: barred });
    expect([r.barred.isOpen(21), r.barred.openedIds()]).toEqual([false, []]);
    r.a.life = r.b.life = 0;
    r.run(LIFT_CLEAR_S + 0.1);
    expect(r.facts()).toEqual({ 21: lifted, 22: lifted });
    expect([r.barred.isOpen(21), r.barred.openedIds()]).toEqual([true, [21, 22]]);
    die(r);
    expect(r.facts()).toEqual({ 21: free, 22: barred });
  });

  it('a gate without the new fields: `shut` is `!open` at every step, before and after its lift and after a reset, and it never moves otherwise', () => {
    const r = rig([{ id: 22, bar: [OUT], court: COURT, groups: [40] }]);
    const check = (open: boolean) => {
      expect(r.facts()).toEqual({ 22: { open, shut: !open } });
      expect([r.wayOut(), r.barred.stateOf(22)]).toEqual([!open, { state: open ? 'lifted' : 'barred' }]);
    };
    check(false);
    r.player.pos = { ...INSIDE };
    r.run(3, () => check(false));
    r.player.pos = { ...START };
    r.run(3, () => check(false));
    r.a.life = r.b.life = 0;
    r.run(LIFT_CLEAR_S + 0.1);
    check(true);
    expect(die(r).returned).toEqual([22]);
    check(false);
    r.run(3, () => check(false));
    expect([r.moves, r.lifts.length]).toEqual([[], 1]);
  });
});

describe('level faults of a way in', () => {
  const faults = (g: BarredGate[]) => barredGateProblems(level(g));
  it('none for a sound pair, in either order', () => {
    for (const order of bothOrders()) expect(faults(order)).toEqual([]);
  });
  it('a box that reaches out of the court, a bar that stands in it, keepers, no way out, `quiet` on one gate only', () => {
    const [inQuiet, outLoud] = [gates({ quiet: true })[0], gates()[1]];
    expect(faults([inQuiet, outLoud])).toEqual([expect.stringMatching(/gate 21\].*quiet/)]);
    expect(faults(gates({ quiet: true }))).toEqual([]);
    expect(faults(gates({ shutsBehind: box3(-20, -0.5, -25, 20, 3, 20) }))).toEqual([expect.stringMatching(/gate 21\].*reaches past/)]);
    expect(faults(gates({ court: box3(-20, -0.5, -20.2, 20, 3, 20) }))).toEqual([expect.stringMatching(/gate 21\].*bar stands inside/)]);
    // (a bar over the court's band, but over its ground)
    expect(faults(gates({ bar: [box3(-2, 5, -20.5, 2, 8, -19)] }))).toEqual([expect.stringMatching(/gate 21\].*bar stands inside/)]);
    expect(faults(gates({ keepers: true }))).toEqual([expect.stringMatching(/gate 21\].*keepers/)]);
    const [wayIn, wayOut] = gates();
    const noWayOut = [expect.stringMatching(/gate 21\].*no way out/)];
    expect(faults([wayIn])).toEqual(noWayOut);
    expect(faults([wayIn, { ...wayOut, court: box3(-20, -0.5, -20, 20, 3, 19) }])).toEqual(noWayOut);
    expect(faults([wayIn, { ...wayOut, groups: [40, 41] }])).toEqual(noWayOut);
  });
});

describe('a court that may be cleared quietly', () => {
  const quiet = () => {
    const r = rig(gates({ quiet: true }));
    r.player.pos = { ...INSIDE };
    return r;
  };

  it('unseen and sneaking, 90 s do not alert it; 240 s without a kill do; a kill starts the 240 s again', { timeout: 60_000 }, () => {
    const r = quiet();
    r.player.tall = CROUCH_HEIGHT;
    r.run(QUIET_KILL_S - 5);
    expect(r.a.noticed + r.b.noticed).toBe(0);
    r.a.life = 0;
    r.run(QUIET_KILL_S - 5);
    expect(r.b.noticed).toBe(0);
    r.run(6);
    expect(r.b.noticed).toBeGreaterThan(0);
  });

  it('a wound is no kill: the 240 s run on', { timeout: 60_000 }, () => {
    const r = quiet();
    r.player.tall = CROUCH_HEIGHT;
    r.run(QUIET_KILL_S - 5);
    r.a.life = 20;
    r.run(6);
    expect(r.b.noticed).toBeGreaterThan(0);
  });

  it('standing up, or once anyone knows of him, the 90 s run as in the palace', { timeout: 60_000 }, () => {
    const up = quiet();
    up.run(STALL_ALERT_S - 1);
    expect(up.a.noticed).toBe(0);
    up.run(2);
    expect(up.a.noticed).toBeGreaterThan(0);
    const seen = quiet();
    seen.player.tall = CROUCH_HEIGHT;
    seen.b.aware = 'suspicious';
    seen.run(STALL_ALERT_S + 1);
    expect(seen.a.noticed).toBeGreaterThan(0);
  });

  it('a reset starts the 240 s again', { timeout: 60_000 }, () => {
    const r = quiet();
    r.player.tall = CROUCH_HEIGHT;
    r.run(QUIET_KILL_S - 5);
    const { men } = die(r, { respawn: false }); // (the respawn clears them too)
    r.player.pos = { ...INSIDE };
    r.run(QUIET_KILL_S - 5);
    expect(men.map((m) => m.noticed)).toEqual([0, 0]);
    r.run(6);
    expect(men[0].noticed).toBeGreaterThan(0);
  });

  it('without the option a sneaking player is alerted at 90 s, as before', { timeout: 60_000 }, () => {
    const r = rig();
    r.player.pos = { ...INSIDE };
    r.player.tall = CROUCH_HEIGHT;
    r.run(STALL_ALERT_S - 1);
    expect(r.a.noticed).toBe(0);
    r.run(2);
    expect(r.a.noticed).toBeGreaterThan(0);
  });
});
