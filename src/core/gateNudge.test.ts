import { describe, expect, it } from 'vitest';
import type { Actor, GameEvents, Level } from './contract';
import { GATE_NUDGE_HOLD_S, GATE_NUDGE_PROGRESS_S, GateController, clearAlong } from './gates';
import { box3 } from './math';
import { Sim } from './sim';
import { makeTestLevel } from './testLevel';

// The door-line rule: a player cannot hold a fort's gate / ward open by standing on its line.
function levelWithGate(wards?: ReturnType<typeof box3>[]): Level {
  const l = makeTestLevel();
  const f = l.forts[0];
  return {
    ...l,
    forts: [{ ...f, gate: box3(-2, 0, 150, 2, 4, 151), courtyard: box3(-10, 0, 150.5, 10, 10, 170), wards, sealInside: undefined }, ...l.forts.slice(1)],
  };
}
type Body = Actor & { box: ReturnType<typeof box3> };
const body = (id: number, faction: string, b: ReturnType<typeof box3>): Body => {
  const a = { id, box: b, alive: () => true, update() {}, faction } as unknown as Body;
  (a as { bounds: () => unknown }).bounds = () => a.box;
  return a;
};
/** A player whose box starts at z (0.6 m deep, 0.6 m wide around x). */
const playerAt = (z: number, x = 0) => body(1, 'player', box3(x - 0.3, 0, z, x + 0.3, 1.8, z + 0.6));

function setup(wards?: ReturnType<typeof box3>[]) {
  const level = levelWithGate(wards);
  const sim = new Sim(level);
  const gates = new GateController(sim, { swing: true });
  const fortId = level.forts[0].id;
  const nudges: GameEvents['gateNudge'][] = [];
  sim.events.on('gateNudge', (e) => nudges.push(e));
  const run = (seconds: number, dt = 1 / 60) => {
    for (let t = 0; t < seconds - 1e-9; t += dt) {
      sim.time += dt;
      gates.step();
    }
  };
  return { level, sim, gates, fortId, nudges, run };
}

describe('door-line nudge (GateController, swing)', () => {
  it('a player on the gate line with his centre inside is nudged inward only after GATE_NUDGE_HOLD_S', () => {
    const { sim, fortId, nudges, run } = setup();
    const pl = playerAt(150.4); // body over the gate (z 150–151), centre at 150.7: inside the courtyard (≥ 150.5)
    sim.add(pl);
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Shogun' });
    run(GATE_NUDGE_HOLD_S - 0.05);
    expect(nudges).toEqual([]);
    run(0.1);
    expect(nudges.length).toBeGreaterThan(0);
    const n = nudges.at(-1)!;
    expect(n.fortId).toBe(fortId);
    expect(n.actorId).toBe(1);
    expect(n.dir).toEqual({ x: 0, y: 0, z: 1 }); // inward (the shortest way off that keeps him inside)
    expect(n.minClear).toBeCloseTo(151 - 150.4 + 0.05, 6);
  });

  it('the swing runs behind him once he is off the line: no nudge after, and the gate goes solid', () => {
    const { sim, gates, fortId, nudges, run } = setup();
    const pl = playerAt(150.4);
    sim.add(pl);
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Shogun' });
    run(GATE_NUDGE_HOLD_S + 0.1);
    expect(nudges.length).toBeGreaterThan(0);
    pl.box = box3(-0.3, 0, 151.1, 0.3, 1.8, 151.7); // the motor walked him off the line
    const count = nudges.length;
    run(3.5); // GATE_HOLD_S has passed: the swing starts and completes
    expect(nudges.length).toBe(count);
    expect(gates.isClosed(fortId)).toBe(true);
  });

  it('an enemy on the line still holds it: no nudge', () => {
    const { sim, fortId, nudges, run } = setup();
    sim.add(playerAt(150.4, 1));
    sim.add(body(7, 'enemy', box3(-1.3, 0, 150.2, -0.7, 1.8, 150.8)));
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Shogun' });
    run(5);
    expect(nudges).toEqual([]);
  });

  it('no nudge while his centre is outside the fort (his leash covers that)', () => {
    const { sim, fortId, nudges, run } = setup();
    sim.add(playerAt(149.8)); // over the gate, centre at 150.1: outside the courtyard
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Shogun' });
    run(5);
    expect(nudges).toEqual([]);
  });

  it('the hold counts the condition, not time since engage: a late re-entry waits the full hold again', () => {
    const { sim, fortId, nudges, run } = setup();
    const pl = playerAt(155); // well inside, off the line
    sim.add(pl);
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Shogun' });
    // keep the gate from closing: an enemy lingers in the doorway first, then leaves
    const guard = body(7, 'enemy', box3(-1.9, 0, 150.2, -1.3, 1.8, 150.8));
    sim.add(guard);
    run(5);
    sim.actors = sim.actors.filter((a) => a !== guard);
    pl.box = box3(-0.3, 0, 150.4, 0.3, 1.8, 151.0); // he steps back onto the line
    run(GATE_NUDGE_HOLD_S - 0.05);
    expect(nudges).toEqual([]);
    run(0.1);
    expect(nudges.length).toBeGreaterThan(0);
    // he steps off and back on: the clock restarts
    pl.box = box3(-0.3, 0, 152, 0.3, 1.8, 152.6);
    sim.add(guard); // hold the gate again so the test can re-enter
    run(0.2);
    sim.actors = sim.actors.filter((a) => a !== guard);
    pl.box = box3(-0.3, 0, 150.4, 0.3, 1.8, 151.0);
    const count = nudges.length;
    run(GATE_NUDGE_HOLD_S - 0.05);
    expect(nudges.length).toBe(count);
  });

  it('a ward strip counts as the line too; its nudge carries him off the strip to the inside', () => {
    const ward = box3(-10, 0, 150.5, -9, 6, 170); // the west strip, inside the courtyard's west edge
    const { sim, fortId, nudges, run } = setup([ward]);
    const pl = body(1, 'player', box3(-9.7, 0, 160, -9.1, 1.8, 160.6)); // on the strip, centre inside
    sim.add(pl);
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Shogun' });
    run(GATE_NUDGE_HOLD_S + 0.1);
    const n = nudges.at(-1)!;
    expect(n.dir).toEqual({ x: 1, y: 0, z: 0 });
    expect(n.minClear).toBeCloseTo(-9 - -9.7 + 0.05, 6);
  });

  it('an axis that makes no progress in GATE_NUDGE_PROGRESS_S is abandoned for the next clear inward one; none left = no nudge', () => {
    const { sim, fortId, nudges, run } = setup();
    const pl = playerAt(150.4);
    sim.add(pl);
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Shogun' });
    run(GATE_NUDGE_HOLD_S + 0.05);
    expect(nudges.at(-1)!.dir).toEqual({ x: 0, y: 0, z: 1 });
    run(GATE_NUDGE_PROGRESS_S + 0.05); // he does not move (blocked)
    const second = nudges.at(-1)!.dir;
    expect(second).not.toEqual({ x: 0, y: 0, z: 1 });
    expect(second.z).toBe(0); // a sideways axis whose end point keeps him inside
    run(2 * GATE_NUDGE_PROGRESS_S + 0.1); // both sideways axes fail too; -z would put his centre outside
    const count = nudges.length;
    run(1);
    expect(nudges.length).toBe(count);
  });

  it('never nudges without `swing` (tests and preview pages keep the legacy close)', () => {
    const level = levelWithGate();
    const sim = new Sim(level);
    const gates = new GateController(sim);
    const nudges: unknown[] = [];
    sim.events.on('gateNudge', (e) => nudges.push(e));
    sim.add(playerAt(150.4));
    sim.events.emit('bossEngaged', { enemyId: 950, fortId: level.forts[0].id, name: 'Shogun' });
    for (let i = 0; i < 300; i++) {
      sim.time += 1 / 60;
      gates.step();
    }
    expect(nudges).toEqual([]);
  });

  it('clearAlong: the distance off every overlapped box along an axis, plus 5 cm', () => {
    const b = box3(-0.3, 0, 150.4, 0.3, 1.8, 151);
    const gate = box3(-2, 0, 150, 2, 4, 151);
    expect(clearAlong(b, [gate], 0, 1)).toBeCloseTo(0.65, 6);
    expect(clearAlong(b, [gate], 1, 0)).toBeCloseTo(2.35, 6);
    expect(clearAlong(b, [box3(5, 0, 0, 6, 1, 1)], 1, 0)).toBe(0);
  });
});
