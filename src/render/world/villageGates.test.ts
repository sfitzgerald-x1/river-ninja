import * as T from 'three';
import { afterEach, expect, it } from 'vitest';
import type { BarredGate, GameEvents } from '../../core/contract';
import { EventBus } from '../../core/events';
import { partitionGates, VillageGates } from './villageGates';

const court = { min: { x: -38, y: 23, z: 132 }, max: { x: -9, y: 27, z: 154 } };
const leaf = (z: number) => ({ min: { x: -38.65, y: 23.9, z }, max: { x: -38.15, y: 28.5, z: z + 2 } });
const entry: BarredGate = { id: 201, groups: [72], court, bar: [leaf(135.5), leaf(137.5)] };
const exit: BarredGate = { id: 202, groups: [72], court, bar: [
  { min: { x: -22.25, y: 24.4, z: 147.6 }, max: { x: -21.75, y: 29, z: 151.6 } },
] };
const lift = (gateId: number, restored = false) => ({ gateId, liftIn: 1.2, pos: court.min, restored });
let gates: VillageGates;
function fixture(eventTime?: () => number) {
  const bus = new EventBus<GameEvents>();
  gates = new VillageGates(entry, exit, new T.Texture(), eventTime, bus);
  const { geometry, material: { uniforms } } = gates.mesh;
  return { bus, geometry, doors: uniforms.entry.value as T.Vector3, grille: uniforms.exitGate.value as T.Vector3 };
}
afterEach(() => {
  if (!gates) return;
  gates.dispose();
  gates.mesh.material.uniforms.field.value.dispose();
  gates.mesh.material.dispose(); gates.mesh.geometry.dispose();
});

it('keeps palace gates separate even with shared looks, copied boxes and unrelated courts', () => {
  const bridge = { ...entry, court: structuredClone(court), shutsBehind: court };
  const palace = [{ ...exit, id: 1, groups: [73] }, { ...entry, id: 2, court: { ...court, min: leaf(0).min } }];
  const result = partitionGates([...palace, exit, bridge]);
  expect(result.village).toEqual({ entry: bridge, exit });
  expect(result.palace).toEqual(palace);
  expect(partitionGates(palace).palace).toBe(palace);
  expect(partitionGates([bridge])).toEqual({ palace: [bridge] });
});

it('uses one opaque batch for both sides, fitting split leaves and all of the lift to the authored bars', () => {
  const before = JSON.stringify([entry, exit]);
  const { geometry: g, doors, grille } = fixture();
  expect(JSON.stringify([entry, exit])).toBe(before);
  expect(gates.mesh.material.transparent).toBe(false);
  expect(gates.mesh.castShadow).toBe(false);
  expect(gates.mesh.children).toHaveLength(0);
  expect(g.groups).toHaveLength(0);
  const { hinge, part, size } = g.attributes;
  expect(g.instanceCount).toBe(hinge.count);
  const seals: number[] = [];
  for (let i = 0; i < hinge.count; ++i) {
    const isDoor = hinge.getW(i) > 0;
    expect(hinge.getW(i)).toBeCloseTo(isDoor ? 2 : -4.6);
    expect(hinge.getZ(i)).toBeCloseTo(isDoor ? 137.5 : 149.6);
    if (part.getW(i) === 2) seals.push((isDoor ? 1 : 2) * Math.sign(part.getZ(i)));
    else if (isDoor) expect(Math.abs(part.getX(i))).toBeGreaterThan(0);
    expect(size.getX(i)).toBeGreaterThan(0);
  }
  expect(seals.sort((a, b) => a - b)).toEqual([-2, -1, 1, 2]);
  expect(doors.toArray()).toEqual([1, 0, 0]);
  expect(grille.toArray()).toEqual([0, 0, 1]);
});

it('restores mid-swing or cleared without a live event and stops listening on disposal', () => {
  const bus = new EventBus<GameEvents>();
  gates = new VillageGates({ ...entry, shutTime: 1.2 }, exit, new T.Texture(), undefined, bus);
  const { entry: doors, exitGate: grille } = gates.mesh.material.uniforms;
  gates.restore(id => id === entry.id ? { state: 'shutting', left: .6 } : { state: 'barred' }, 10);
  expect(doors.value.x).toBeCloseTo(.5);
  gates.update(11);
  expect(doors.value.toArray()).toEqual([0, 0, 1]);
  gates.shut(entry.id, 'open', .9, true);
  expect(doors.value.toArray()).toEqual([1, 0, 0]);
  gates.restore(() => ({ state: 'lifted' }), 20);
  expect(doors.value.toArray()).toEqual([1, 0, 0]);
  expect(grille.value.toArray()).toEqual([1, 0, 0]);
  gates.restore(() => null, 0);
  gates.dispose();
  bus.emit('barredGate', lift(entry.id));
  bus.emit('barredGate', lift(exit.id));
  gates.update(2);
  expect(doors.value.toArray()).toEqual([1, 0, 0]);
  expect(grille.value.toArray()).toEqual([0, 0, 1]);
});

it.each([.6, 3])('rebars the exit at death %s s into a clear and allows another lift', elapsed => {
  const { bus, grille } = fixture();
  bus.emit('barredGate', lift(exit.id));
  gates.update(elapsed);
  expect(grille.x).toBeCloseTo(elapsed === .6 ? .5 : 1);
  bus.emit('worldReset', { shut: [5, exit.id], refilled: [] });
  expect(grille.toArray()).toEqual([0, 0, 1]);
  gates.update(10);
  expect(grille.toArray()).toEqual([0, 0, 1]);
  bus.emit('barredGate', lift(exit.id));
  gates.update(10.6);
  expect(grille.x).toBeCloseTo(.5);
  expect(grille.z).toBe(-1);
});

it('restores an unlatched entrance after a clear, then shuts and clears again', () => {
  const { bus, doors } = fixture();
  const front = { gateId: entry.id, pos: court.min };
  bus.emit('barredGateShut', { ...front, state: 'shut' });
  bus.emit('barredGate', lift(entry.id));
  gates.update(.6);
  expect(doors.x).toBeCloseTo(.5);
  bus.emit('worldReset', { shut: [exit.id], refilled: [] });
  bus.emit('barredGateShut', { ...front, state: 'open', restored: true });
  expect(doors.toArray()).toEqual([1, 0, 0]);
  bus.emit('barredGateShut', { ...front, state: 'shutting', shutIn: 1 });
  gates.update(1.6);
  expect(doors.toArray()).toEqual([0, 0, 1]);
  bus.emit('barredGate', lift(entry.id));
  expect(doors.z).toBe(-1);
});

it('keeps saved clears latched across unrelated resets, without replaying a seal', () => {
  const { bus, doors, grille } = fixture();
  bus.emit('worldReset', { shut: [5], refilled: [] });
  for (const gate of [entry, exit]) bus.emit('barredGate', lift(gate.id, true));
  bus.emit('worldReset', { shut: [], refilled: [] });
  bus.emit('barredGateShut', { gateId: entry.id, pos: court.min, state: 'shut' });
  bus.emit('barredGate', lift(exit.id));
  expect(doors.toArray()).toEqual([1, 0, 0]);
  expect(grille.toArray()).toEqual([1, 0, 0]);
});

it('uses the event clock, not wall time, for a quiet swing; opening without a clear shows no check', () => {
  let now = 12;
  const { doors, grille } = fixture(() => now);
  gates.update(10);
  gates.shut(exit.id, 'shutting', .8);
  gates.lift(lift(5));
  gates.update(12);
  expect(doors.x).toBe(1);
  gates.shut(entry.id, 'shutting', .8);
  gates.update(12.4); gates.update(12.4);
  expect(doors.x).toBeCloseTo(.5);
  expect(doors.z).toBe(0);
  now = 12.4;
  gates.shut(entry.id, 'open', .8);
  expect(doors.x).toBeCloseTo(.5);
  gates.update(12.6);
  expect(doors.x).toBeCloseTo(.75);
  expect(doors.z).toBe(0);
  now = 12.6;
  gates.shut(entry.id, 'open', .8, true);
  expect(doors.toArray()).toEqual([1, 0, 0]);
  expect(grille.toArray()).toEqual([0, 0, 1]);
});

it('turns both locks green on clear, fades after the lift, and never relatches on a late event', () => {
  const { doors, grille } = fixture();
  gates.shut(entry.id, 'shutting');
  gates.update(.9);
  gates.shut(entry.id, 'shut');
  expect(doors.toArray()).toEqual([0, 0, 1]);
  gates.lift(lift(entry.id)); gates.lift(lift(exit.id));
  gates.update(1.5);
  gates.shut(entry.id, 'shut'); gates.lift(lift(exit.id));
  for (const pose of [doors, grille]) {
    expect(pose.x).toBeCloseTo(.5);
    expect(pose.z).toBe(-1);
  }
  gates.update(2.35);
  expect(doors.z).toBeCloseTo(-.5);
  expect(grille.z).toBeCloseTo(-.5);
  gates.update(3);
  expect(doors.toArray()).toEqual([1, 1, 0]);
  expect(grille.toArray()).toEqual([1, 1, 0]);
});

it('samples a swing at the interrupting clear and snaps restored lifts without replaying the seals', () => {
  let now = 5;
  const { doors, grille } = fixture(() => now);
  gates.shut(entry.id, 'shutting', 1);
  now = 5.5;
  gates.lift(lift(entry.id));
  expect(doors.x).toBeCloseTo(.5);
  gates.lift(lift(entry.id, true)); gates.lift(lift(exit.id, true));
  expect(doors.toArray()).toEqual([1, 0, 0]);
  expect(grille.toArray()).toEqual([1, 0, 0]);
});
