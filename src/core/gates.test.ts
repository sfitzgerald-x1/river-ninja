import { describe, expect, it } from 'vitest';
import type { Actor, Level } from './contract';
import { GateController } from './gates';
import { box3 } from './math';
import { Sim } from './sim';
import { makeTestLevel } from './testLevel';

function levelWithGate(): Level {
  const l = makeTestLevel();
  const f = l.forts[0];
  return { ...l, forts: [{ ...f, gate: box3(-2, 0, 150, 2, 4, 151) }, ...l.forts.slice(1)] };
}
const blocker = (box: ReturnType<typeof box3>): Actor =>
  ({ id: 5, alive: () => true, bounds: () => box, update() {}, faction: 'enemy' }) as unknown as Actor;

describe('GateController', () => {
  it('closes the gate on bossEngaged once nothing overlaps it, and opens it on defeat / disengage', () => {
    const level = levelWithGate();
    const sim = new Sim(level);
    const gates = new GateController(sim);
    const fortId = level.forts[0].id;
    const events: boolean[] = [];
    sim.events.on('gate', (e) => events.push(e.closed));
    const inGate = blocker(box3(-0.3, 0, 150.2, 0.3, 1.8, 150.8));
    sim.add(inGate);
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Shogun' });
    gates.step();
    expect(gates.isClosed(fortId)).toBe(false); // someone is standing in the doorway: wait
    sim.actors = [];
    gates.step();
    expect(gates.isClosed(fortId)).toBe(true);
    expect(sim.physics.isFree(box3(-0.3, 0.1, 150.2, 0.3, 1.8, 150.8))).toBe(false);
    sim.events.emit('bossDisengaged', { enemyId: 950, fortId });
    expect(gates.isClosed(fortId)).toBe(false);
    expect(sim.physics.isFree(box3(-0.3, 0.1, 150.2, 0.3, 1.8, 150.8))).toBe(true);
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Shogun' });
    gates.step();
    sim.events.emit('bossDefeated', { enemyId: 950, fortId });
    expect(events).toEqual([true, false, true, false]);
  });

  it('ignores forts without a gate box', () => {
    const sim = new Sim(makeTestLevel());
    const gates = new GateController(sim);
    sim.events.emit('bossEngaged', { enemyId: 950, fortId: sim.level.forts[0].id, name: 'S' });
    gates.step();
    expect(gates.isClosed(sim.level.forts[0].id)).toBe(false);
  });
});
