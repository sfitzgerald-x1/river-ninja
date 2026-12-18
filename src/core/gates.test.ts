import { describe, expect, it } from 'vitest';
import type { Actor, Level } from './contract';
import { GATE_HOLD_S, GATE_SWING_S, GateController } from './gates';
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
  it('closes BEHIND the player: waits for the doorway to clear, swings (not solid), then goes solid; opens on defeat / disengage', () => {
    const level = levelWithGate();
    const sim = new Sim(level);
    const gates = new GateController(sim, { swing: true });
    const fortId = level.forts[0].id;
    const events: { closed: boolean; closeIn?: number }[] = [];
    sim.events.on('gate', (e) => events.push({ closed: e.closed, closeIn: e.closeIn }));
    const probe = box3(-0.3, 0.1, 150.2, 0.3, 1.8, 150.8);
    sim.add(blocker(box3(-0.3, 0, 150.2, 0.3, 1.8, 150.8)));
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Shogun' });
    gates.step();
    expect(gates.isClosing(fortId)).toBe(true);
    expect(events).toEqual([]); // someone is standing in the doorway: wait, nothing swings
    sim.actors = [sim.actors[0]].filter(() => false);
    sim.add(blocker(box3(-0.3, 0, 152.6, 0.3, 1.8, 153.2))); // 1.6 m inside: still too close
    gates.step();
    expect(events).toEqual([]);
    sim.actors = [];
    sim.add(blocker(box3(-0.3, 0, 154.0, 0.3, 1.8, 154.6))); // 3 m past the leaves: the swing starts
    gates.step();
    expect(events).toEqual([{ closed: true, closeIn: GATE_SWING_S }]);
    expect(gates.isClosed(fortId)).toBe(false);
    expect(sim.physics.isFree(probe)).toBe(true); // swinging leaves are not solid
    sim.time += GATE_SWING_S - 0.1;
    gates.step();
    expect(gates.isClosed(fortId)).toBe(false);
    sim.time += 0.1;
    gates.step();
    expect(gates.isClosed(fortId)).toBe(true);
    expect(sim.physics.isFree(probe)).toBe(false);
    expect(events.at(-1)).toEqual({ closed: true, closeIn: undefined });
    sim.events.emit('bossDisengaged', { enemyId: 950, fortId });
    expect(gates.isClosed(fortId)).toBe(false);
    expect(sim.physics.isFree(probe)).toBe(true);
    expect(events.at(-1)).toEqual({ closed: false, closeIn: undefined });
    // defeated mid-swing: the leaves swing open again, nothing ever became solid
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Shogun' });
    gates.step();
    expect(events.at(-1)).toEqual({ closed: true, closeIn: GATE_SWING_S });
    sim.events.emit('bossDefeated', { enemyId: 950, fortId });
    expect(events.at(-1)).toEqual({ closed: false, closeIn: undefined });
    sim.time += 5;
    gates.step();
    expect(gates.isClosed(fortId)).toBe(false);
    expect(gates.isClosing(fortId)).toBe(false);
  });

  it('a body lingering near the doorway holds the swing only until GATE_HOLD_S; one IN the doorway always holds it', () => {
    const level = levelWithGate();
    const sim = new Sim(level);
    const gates = new GateController(sim, { swing: true });
    const fortId = level.forts[0].id;
    const events: boolean[] = [];
    sim.events.on('gate', (e) => events.push(e.closed));
    sim.add(blocker(box3(-0.3, 0, 152.0, 0.3, 1.8, 152.6))); // 1 m past the leaves, standing still
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Shogun' });
    sim.time += GATE_HOLD_S - 0.05;
    gates.step();
    expect(events).toEqual([]);
    sim.time += 0.05;
    gates.step();
    expect(events).toEqual([true]); // swing starts: the leaves shut behind him
    const level2 = levelWithGate();
    const sim2 = new Sim(level2);
    const gates2 = new GateController(sim2, { swing: true });
    const ev2: boolean[] = [];
    sim2.events.on('gate', (e) => ev2.push(e.closed));
    sim2.add(blocker(box3(-0.3, 0, 150.2, 0.3, 1.8, 150.8))); // in the doorway
    sim2.events.emit('bossEngaged', { enemyId: 950, fortId: level2.forts[0].id, name: 'Shogun' });
    sim2.time += 10;
    gates2.step();
    expect(ev2).toEqual([]);
  });

  it('never shuts between the camera and the player (until GATE_HOLD_S)', () => {
    const level = levelWithGate();
    const sim = new Sim(level);
    let camera = { x: 0, y: 2, z: 146 }; // outside, behind the player
    const gates = new GateController(sim, { swing: true, camera: () => camera });
    const fortId = level.forts[0].id;
    const events: boolean[] = [];
    sim.events.on('gate', (e) => events.push(e.closed));
    const player = { ...blocker(box3(-0.3, 0, 154.0, 0.3, 1.8, 154.6)), faction: 'player' } as Actor;
    sim.add(player);
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Shogun' });
    gates.step();
    expect(events).toEqual([]); // the camera's line to him crosses the doorway
    camera = { x: 0, y: 2, z: 152 }; // the camera followed him in
    gates.step();
    expect(events).toEqual([true]);
  });

  it('legacy close (no swing option: tests and POCs): solid as soon as nobody overlaps the gate box', () => {
    const level = levelWithGate();
    const sim = new Sim(level);
    const gates = new GateController(sim);
    const fortId = level.forts[0].id;
    const events: { closed: boolean; closeIn?: number }[] = [];
    sim.events.on('gate', (e) => events.push({ closed: e.closed, closeIn: e.closeIn }));
    sim.add(blocker(box3(-0.3, 0, 150.2, 0.3, 1.8, 150.8)));
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Shogun' });
    gates.step();
    expect(gates.isClosed(fortId)).toBe(false);
    sim.actors = [];
    gates.step();
    expect(gates.isClosed(fortId)).toBe(true);
    expect(events).toEqual([{ closed: true, closeIn: undefined }]);
  });

  it('ignores forts without a gate box', () => {
    const sim = new Sim(makeTestLevel());
    const gates = new GateController(sim);
    sim.events.emit('bossEngaged', { enemyId: 950, fortId: sim.level.forts[0].id, name: 'S' });
    gates.step();
    expect(gates.isClosed(sim.level.forts[0].id)).toBe(false);
  });

  it('run arenas: the exit seal is solid from load and opens for good on that fort\'s bossDefeated only', () => {
    const l = makeTestLevel();
    const f = l.forts[0];
    const seal = box3(10, 0, 160, 14, 5, 161);
    const level: Level = { ...l, forts: [{ ...f, seal: [seal] }, ...l.forts.slice(1)] };
    const sim = new Sim(level);
    const gates = new GateController(sim);
    const probe = box3(11, 0.1, 160.2, 12, 1.8, 160.8);
    const events: { closed: boolean; seal?: boolean }[] = [];
    sim.events.on('gate', (e) => events.push({ closed: e.closed, seal: e.seal }));
    expect(gates.isSealed(f.id)).toBe(true);
    expect(sim.physics.isFree(probe)).toBe(false);
    sim.events.emit('bossEngaged', { enemyId: 950, fortId: f.id, name: 'S' });
    gates.step();
    sim.events.emit('bossDisengaged', { enemyId: 950, fortId: f.id });
    expect(sim.physics.isFree(probe)).toBe(false); // leaving the fight does not open the way onward
    sim.events.emit('bossDefeated', { enemyId: 951, fortId: f.id + 999 }); // another fort's boss
    expect(gates.isSealed(f.id)).toBe(true);
    sim.events.emit('bossDefeated', { enemyId: 950, fortId: f.id });
    expect(gates.isSealed(f.id)).toBe(false);
    expect(sim.physics.isFree(probe)).toBe(true);
    expect(events).toEqual([{ closed: false, seal: true }]);
    sim.events.emit('bossEngaged', { enemyId: 950, fortId: f.id, name: 'S' });
    gates.step();
    expect(sim.physics.isFree(probe)).toBe(true); // stays open for good
  });
});
