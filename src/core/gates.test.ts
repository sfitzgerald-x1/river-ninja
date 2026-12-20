import { describe, expect, it } from 'vitest';
import type { Actor, Level } from './contract';
import { GATE_HOLD_S, GATE_SWING_S, GateController } from './gates';
import { box3 } from './math';
import { Sim } from './sim';
import { makeTestLevel } from './testLevel';

function levelWithGate(): Level {
  const l = makeTestLevel();
  const f = l.forts[0];
  // the courtyard starts at the doors' line (like the A4 temple), so the engage and the doorway coincide
  return { ...l, forts: [{ ...f, gate: box3(-2, 0, 150, 2, 4, 151), courtyard: box3(-10, 0, 150.5, 10, 10, 170) }, ...l.forts.slice(1)] };
}
const blocker = (box: ReturnType<typeof box3>): Actor =>
  ({ id: 5, alive: () => true, bounds: () => box, update() {}, faction: 'enemy' }) as unknown as Actor;
const playerAt = (z: number): Actor & { box: ReturnType<typeof box3> } => {
  const p = { id: 1, box: box3(-0.3, 0, z, 0.3, 1.8, z + 0.6), alive: () => true, update() {}, faction: 'player' } as unknown as Actor & {
    box: ReturnType<typeof box3>;
  };
  (p as { bounds: () => unknown }).bounds = () => p.box;
  return p;
};
/** A camera rig segment: look-at point at the player's shoulder → eye `eyeZ` (m) along the gate axis. */
const camSeg = (fromZ: number, eyeZ: number) => ({ from: { x: 0, y: 1.5, z: fromZ }, to: { x: 0, y: 2.5, z: eyeZ } });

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
    expect(events).toEqual([{ closed: false, closeIn: GATE_SWING_S }]); // `closed` stays false: still passable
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
    expect(events.at(-1)).toEqual({ closed: false, closeIn: GATE_SWING_S });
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
    expect(events).toEqual([false]); // swing starts (closeIn): the leaves shut behind him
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

  it('never starts the swing across the camera rig segment (until GATE_HOLD_S)', () => {
    const level = levelWithGate();
    const sim = new Sim(level);
    let seg = camSeg(154.3, 147.8); // eye outside, 6.5 m behind the player
    const gates = new GateController(sim, { swing: true, camera: () => seg });
    const fortId = level.forts[0].id;
    const events: { closed: boolean; closeIn?: number }[] = [];
    sim.events.on('gate', (e) => events.push({ closed: e.closed, closeIn: e.closeIn }));
    sim.add(playerAt(154.0));
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Shogun' });
    gates.step();
    expect(events).toEqual([]); // the rig's segment crosses the doorway
    seg = camSeg(154.3, 156); // the camera turned to face back out: eye inside the hall
    gates.step();
    expect(events).toEqual([{ closed: false, closeIn: GATE_SWING_S }]);
  });

  it('re-checks at the end of the swing: the camera swinging outside, or the player backing out, aborts it (never solid)', () => {
    const level = levelWithGate();
    const sim = new Sim(level);
    let seg = camSeg(154.3, 158);
    const gates = new GateController(sim, { swing: true, camera: () => seg });
    const fortId = level.forts[0].id;
    const probe = box3(-0.3, 0.1, 150.2, 0.3, 1.8, 150.8);
    const events: { closed: boolean; closeIn?: number }[] = [];
    sim.events.on('gate', (e) => events.push({ closed: e.closed, closeIn: e.closeIn }));
    const pl = playerAt(154.0);
    sim.add(pl);
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Shogun' });
    gates.step();
    expect(events).toEqual([{ closed: false, closeIn: GATE_SWING_S }]);
    // reviewer repro: he backs to 0.7 m inside the doorway, the rig's eye ends up outside
    pl.box = box3(-0.3, 0, 151.2, 0.3, 1.8, 151.8);
    seg = camSeg(151.5, 145);
    sim.time += GATE_SWING_S;
    gates.step();
    expect(events.at(-1)).toEqual({ closed: false, closeIn: undefined }); // swing aborted: back open
    expect(gates.isClosed(fortId)).toBe(false);
    expect(sim.physics.isFree(probe)).toBe(true);
    // he walks back in and turns: the swing starts again and this time goes solid
    pl.box = box3(-0.3, 0, 154.0, 0.3, 1.8, 154.6);
    seg = camSeg(154.3, 158);
    gates.step();
    expect(events.at(-1)).toEqual({ closed: false, closeIn: GATE_SWING_S });
    sim.time += GATE_SWING_S;
    gates.step();
    expect(events.at(-1)).toEqual({ closed: true, closeIn: undefined });
    expect(sim.physics.isFree(probe)).toBe(false);
    // player backing OUT of the courtyard during the swing: aborted even after GATE_HOLD_S
    sim.events.emit('bossDisengaged', { enemyId: 950, fortId });
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Shogun' });
    gates.step();
    expect(events.at(-1)).toEqual({ closed: false, closeIn: GATE_SWING_S });
    pl.box = box3(-0.3, 0, 146.0, 0.3, 1.8, 146.6);
    seg = camSeg(146.3, 140);
    sim.time += GATE_HOLD_S + 1;
    gates.step();
    expect(events.at(-1)).toEqual({ closed: false, closeIn: undefined });
    expect(gates.isClosed(fortId)).toBe(false);
    sim.time += 10;
    gates.step();
    expect(gates.isClosed(fortId)).toBe(false); // never shuts him out; the boss's leash disengages
  });

  it('`closed` is true only while solid: bosses and phantoms that read just `closed` never see a passable gate as shut', () => {
    const level = levelWithGate();
    const sim = new Sim(level);
    const gates = new GateController(sim, { swing: true });
    const fortId = level.forts[0].id;
    let latched = false;
    sim.events.on('gate', (e) => (latched = e.closed)); // what master.ts / ronin.ts / phantom.ts do
    sim.add(playerAt(154.0));
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Shogun' });
    gates.step();
    expect(gates.isClosing(fortId)).toBe(true);
    expect(latched).toBe(false);
    sim.time += GATE_SWING_S;
    gates.step();
    expect(latched).toBe(true);
    expect(gates.isClosed(fortId)).toBe(true);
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

  it('wards: solid exactly while the gate is solid (not during the swing), down on disengage and on defeat', () => {
    const base = levelWithGate();
    const ward = box3(-10, 4, 169.5, 10, 20, 170.5); // along the far wall, above it
    const level: Level = { ...base, forts: [{ ...base.forts[0], wards: [ward] }, ...base.forts.slice(1)] };
    const sim = new Sim(level);
    const gates = new GateController(sim, { swing: true });
    const fortId = level.forts[0].id;
    const probe = box3(-0.3, 10, 169.7, 0.3, 11.8, 170.3);
    expect(sim.physics.isFree(probe)).toBe(true); // no fight: the courts look and play as today
    sim.add(playerAt(154.0));
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Empress' });
    gates.step();
    expect(gates.isClosing(fortId)).toBe(true);
    expect(gates.isWarded(fortId)).toBe(false);
    expect(sim.physics.isFree(probe)).toBe(true); // swinging: neither the leaves nor the ward block yet
    sim.time += GATE_SWING_S;
    gates.step();
    expect(gates.isClosed(fortId)).toBe(true);
    expect(gates.isWarded(fortId)).toBe(true);
    expect(sim.physics.isFree(probe)).toBe(false);
    sim.events.emit('bossDisengaged', { enemyId: 950, fortId }); // e.g. the player died and the run resumes
    expect(gates.isWarded(fortId)).toBe(false);
    expect(sim.physics.isFree(probe)).toBe(true);
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Empress' });
    gates.step();
    sim.time += GATE_SWING_S;
    gates.step();
    expect(sim.physics.isFree(probe)).toBe(false);
    const v = sim.physics.dynamicVersion();
    expect(sim.physics.dynamicSolids().filter((d) => d.tag === 'ward')).toHaveLength(1);
    sim.events.emit('bossDefeated', { enemyId: 950, fortId });
    expect(gates.isWarded(fortId)).toBe(false);
    expect(sim.physics.isFree(probe)).toBe(true);
    expect(sim.physics.dynamicVersion()).toBeGreaterThan(v); // route planners see the change
    expect(sim.physics.dynamicSolids()).toHaveLength(0);
  });

  it('wards never turn solid on a body: the swing waits while anyone is on the ward line (also mid-air), and the end of the swing re-checks', () => {
    const base = levelWithGate();
    const ward = box3(-10, 4, 169.5, 10, 20, 170.5);
    const level: Level = { ...base, forts: [{ ...base.forts[0], wards: [ward] }, ...base.forts.slice(1)] };
    const sim = new Sim(level);
    const gates = new GateController(sim, { swing: true });
    const fortId = level.forts[0].id;
    const events: { closed: boolean; closeIn?: number }[] = [];
    sim.events.on('gate', (e) => events.push({ closed: e.closed, closeIn: e.closeIn }));
    sim.add(playerAt(154.0));
    const onWall = blocker(box3(-0.3, 5, 169.7, 0.3, 6.8, 170.3)); // an escort (or the player mid-jump) over the wall line
    sim.add(onWall);
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Empress' });
    gates.step();
    expect(events).toEqual([]); // no swing while someone is inside the ward box
    sim.time += GATE_HOLD_S + 5;
    gates.step();
    expect(events).toEqual([]); // not relaxed by the hold time
    expect(gates.isWarded(fortId)).toBe(false);
    sim.actors = sim.actors.filter((a) => a !== onWall);
    gates.step();
    expect(events).toEqual([{ closed: false, closeIn: GATE_SWING_S }]); // off the line: the swing starts
    sim.add(onWall); // back onto the line during the swing
    sim.time += GATE_SWING_S;
    gates.step();
    expect(gates.isClosed(fortId)).toBe(false); // aborted at the end of the swing, never solid on him
    expect(events.at(-1)).toEqual({ closed: false, closeIn: undefined });
    sim.actors = sim.actors.filter((a) => a !== onWall);
    gates.step();
    sim.time += GATE_SWING_S;
    gates.step();
    expect(gates.isWarded(fortId)).toBe(true);
  });

  it('legacy close never raises wards with the player outside the courtyard', () => {
    const base = levelWithGate();
    const ward = box3(-10, 4, 169.5, 10, 20, 170.5);
    const level: Level = { ...base, forts: [{ ...base.forts[0], wards: [ward] }, ...base.forts.slice(1)] };
    const sim = new Sim(level);
    const gates = new GateController(sim);
    const fortId = level.forts[0].id;
    const p = playerAt(171.5); // just past the far wall, outside the courtyard
    sim.add(p);
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Empress' });
    gates.step();
    expect(gates.isWarded(fortId)).toBe(false);
    p.box = box3(-0.3, 0, 160, 0.3, 1.8, 160.6); // back inside
    gates.step();
    expect(gates.isWarded(fortId)).toBe(true);
  });

  it('sealInside widens where the player counts as inside; without it the courtyard rules, as before', () => {
    const base = levelWithGate();
    const ward = box3(-10, 4, 169.5, 10, 20, 170.5);
    // a band between the arena (courtyard, z ≤ 170) and the walls: the player stands at z 171.5 (centre 171.8)
    const run = (sealInside?: ReturnType<typeof box3>) => {
      const level: Level = { ...base, forts: [{ ...base.forts[0], wards: [ward], ...(sealInside ? { sealInside } : {}) }, ...base.forts.slice(1)] };
      const sim = new Sim(level);
      const gates = new GateController(sim);
      const fortId = level.forts[0].id;
      sim.add(playerAt(171.5));
      sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Ronin' });
      gates.step();
      return gates.isWarded(fortId);
    };
    expect(run()).toBe(false); // no field: the courtyard decides, exactly as on main
    expect(run(box3(-10, 0, 150.5, 10, 10, 173))).toBe(true); // the wider box: sealed in from the band
    expect(run(box3(-10, 0, 150.5, 10, 10, 171))).toBe(false); // a box that stops short of him: still outside
  });

  it('wards come up in the legacy close too, and a fort without wards reports none', () => {
    const base = levelWithGate();
    const ward = box3(-10, 4, 169.5, 10, 20, 170.5);
    const level: Level = { ...base, forts: [{ ...base.forts[0], wards: [ward] }, ...base.forts.slice(1)] };
    const sim = new Sim(level);
    const gates = new GateController(sim);
    const fortId = level.forts[0].id;
    sim.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Empress' });
    gates.step();
    expect(gates.isWarded(fortId)).toBe(true);
    expect(sim.physics.isFree(box3(-0.3, 10, 169.7, 0.3, 11.8, 170.3))).toBe(false);
    const plain = new Sim(levelWithGate());
    const g2 = new GateController(plain);
    plain.events.emit('bossEngaged', { enemyId: 950, fortId, name: 'Shogun' });
    g2.step();
    expect(g2.isClosed(fortId)).toBe(true);
    expect(g2.isWarded(fortId)).toBe(false);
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
