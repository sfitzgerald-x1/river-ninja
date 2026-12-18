import { beforeEach, expect, it } from 'vitest';
import * as T from 'three';
import { Encounters } from './encounters';
import { type Batch, Stamp } from './ink';

// Read the instance stream without allocating WebGL resources or painting a DOM canvas.
function stream() {
  const list: { transform: T.Matrix4; alpha: number; kind: number; arc: number }[] = [];
  const batch = { add(m: T.Matrix4, _color: T.Color, alpha: number, kind: number, arc: number) {
    list.push({ transform: m.clone(), alpha, kind, arc });
  } } as Batch;
  return { batch, list };
}
const camera = new T.PerspectiveCamera(55, 16 / 9, 0.05, 300);
const center = new T.Vector3(), up = new T.Vector3(0, 1, 0);
const stamps = stream(), ribbons = stream(), decals = stream();
const fx = new Encounters(camera, stamps.batch, ribbons.batch, decals.batch);
beforeEach(() => {
  fx.clear(); camera.position.set(0, 2, 6.5); camera.lookAt(center); fx.begin(1.2);
  stamps.list.length = ribbons.list.length = decals.list.length = 0;
});

it('keeps a full radius fire boundary to the last tick and removes it at expiry', () => {
  const normal = new T.Vector3(0, 1, 0.23).normalize();
  fx.fire(center, 2.4, normal, 0);
  expect(ribbons.list).toHaveLength(0); expect(stamps.list).toHaveLength(0);
  fx.fire(center, 2.4, normal, 0.001);
  const ring = ribbons.list[0], axis = new T.Vector3();
  expect(ring.arc).toBeCloseTo(2 * Math.PI); expect(ring.alpha).toBe(1);
  for (const i of [0, 1]) {
    axis.setFromMatrixColumn(ring.transform, i);
    expect(axis.length()).toBeCloseTo(2.4); expect(axis.dot(normal)).toBeCloseTo(0);
  }
  expect(stamps.list.some(s => s.kind === Stamp.Mist)).toBe(true);
  expect(stamps.list.length).toBeLessThanOrEqual(115);
});

it('preserves zone duration through hit stop, updates in place and clears quenched paint immediately', () => {
  fx.ignite(1, center, 1, 2, false); fx.ignite(1, center, 1, 2, false);
  fx.ignite(2, center, 2, 0.8, false); fx.hazards(0);
  expect(ribbons.list).toHaveLength(8); ribbons.list.length = 0;
  fx.hazards(0); expect(ribbons.list).toHaveLength(8); ribbons.list.length = 0;
  fx.hazards(0.81); expect(ribbons.list).toHaveLength(4); ribbons.list.length = 0;
  fx.extinguish(1); fx.hazards(0); expect(ribbons.list).toHaveLength(0);
});

it('uses a contracting blue window independent of boss orientation', () => {
  fx.exposed(center, 2.2, 0.75); fx.exposed(center, 2.2, 0.25);
  expect(ribbons.list[0].arc).toBeCloseTo(3 * ribbons.list[1].arc);
  expect(ribbons.list[0].transform.elements[13]).toBeGreaterThan(2.2);
});

it('renders both cleavers with opposite inclinations and suppresses near-camera fire and spectral paint', () => {
  fx.cleavers(center, 0.6, 2.2, 0.35);
  expect(ribbons.list).toHaveLength(6);
  expect(ribbons.list[0].arc).toBeCloseTo(-ribbons.list[3].arc);
  fx.fireball(camera.position, up); fx.spectral(camera.position, 0, true);
  expect(stamps.list).toHaveLength(0);
});

it.each([-1, 1])('leans both Phase swipes along direction %i and trails behind the arrival', sign => {
  const dir = new T.Vector3(sign * 4, 0, 0);
  fx.step(center, dir, 0.25, false); fx.step(dir, dir, 0.25, true);
  const [depart, arrive] = stamps.list.filter(s => s.kind === Stamp.Rift);
  expect(Math.sign(depart.transform.elements[4])).toBe(sign);
  expect(Math.sign(arrive.transform.elements[4])).toBe(sign);
  const streaks = stamps.list.filter(s => Math.abs(s.transform.elements[0]) > 2 && s.kind === Stamp.Brush);
  expect(streaks).toHaveLength(6);
  for (const s of streaks) expect(s.transform.elements[12] * sign).toBeGreaterThan(0);
  for (const s of streaks) expect(s.transform.elements[12] * sign).toBeLessThan(4);
});

it('keeps all study transforms finite even along the view axis', () => {
  fx.levitate(center, 2.1, 0.86); fx.rush(center, camera.position, 0.95, false);
  fx.burst(center, 1.4, 0.56); fx.step(center, center, 0.12, true);
  fx.fireball(center, up); fx.spectral(center, 1, false);
  for (const list of [stamps.list, ribbons.list]) {
    expect(list.length).toBeGreaterThan(0);
    for (const { transform } of list) expect(transform.elements.every(Number.isFinite)).toBe(true);
  }
});
