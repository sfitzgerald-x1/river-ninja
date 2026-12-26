import { afterEach, describe, expect, it, vi } from 'vitest';
import * as T from 'three';
import { PeonyWard } from './peonyWard';
import { InkVfx } from './index';
import { box3 } from '../../core/math';
import { EventBus } from '../../core/events';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import type { BarredGate, GameEvents, Level } from '../../core/contract';
import { gateLayout } from '../world/sakuraGates';

const centre = { x: 108, y: 50.6, z: 514 };
const eye = { x: 109, y: 52, z: 486 };

const gate: BarredGate = {
  id: 25,
  look: 'peonyWard',
  groups: [246],
  only: [2158],
  keepers: true,
  court: box3(88, 49, 424, 124, 64, 498),
  bar: [
    box3(102, 49.9, 499.2, 114, 64, 500),
    box3(102, 49.9, 528, 114, 64, 528.8),
    box3(93.2, 49.9, 508, 94, 64, 520),
    box3(122, 49.9, 508, 122.8, 64, 520),
    box3(118, 49.9, 503, 119, 64, 504),
  ],
};
afterEach(() => vi.unstubAllGlobals());
describe('the sorceress’s peony curtain', () => {
  it('is not claimed by a wooden gate batch', () => {
    const terrain = new Heightfield(terrainFromFn(0, 0, 1, 4, 4, () => 0));
    expect(gateLayout({ solids: [], barredGates: [gate] }, terrain).unclaimed).toEqual([gate]);
  });
  it('restores silently, stays lifted through an unrelated death and returns only when re-barred', () => {
    const scene = new T.Scene(),
      camera = new T.PerspectiveCamera(),
      bus = new EventBus<GameEvents>(),
      vfx = new InkVfx();
    // The unrelated speed-line and stamp atlases paint into a scratch canvas at init.
    const ctx = new Proxy({ canvas: {}, globalAlpha: 1, createRadialGradient: () => ({ addColorStop() {} }) }, {
      get: (target, key) => Reflect.get(target, key) ?? (() => {}),
    });
    vi.stubGlobal('Path2D', class {});
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
    camera.position.copy(eye);
    vfx.attach(bus);
    vfx.init(scene, camera);
    vfx.setLevel({ backdrop: {} as Level['backdrop'], barredGates: [gate] });
    const root = scene.getObjectByName('Peony ward')!;
    const frame = () => {
      vfx.update(0.016, [], 1);
      return root.visible;
    };
    expect(root.position.distanceTo(centre)).toBeLessThan(0.001);
    expect(frame()).toBe(true);
    bus.emit('barredGate', { gateId: 25, pos: centre, restored: true, liftIn: 1 });
    expect(frame()).toBe(false);
    bus.emit('worldReset', { shut: [], refilled: [] });
    expect(frame()).toBe(false);
    bus.emit('worldReset', { shut: [25], refilled: [] });
    expect(frame()).toBe(true);
    bus.emit('barredGate', { gateId: 25, pos: centre, liftIn: 1 });
    expect(frame()).toBe(false);
    vfx.dispose();
    expect(root.parent).toBeNull();
  });
  it.each([68.5, 72])('carries strands and contact flashes to the authored ceiling at %s', (top) => {
    const bar = gate.bar.map(({ min, max }) => ({ min, max: { ...max, y: top } }));
    const ward = PeonyWard.fromGate(new T.Scene(), { ...gate, bar }, false);
    const { uniforms } = (ward.root.children[0] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>).material;
    const p = { x: 108, y: top, z: bar[0].min.z };
    expect(uniforms.top.value).toBeCloseTo(top - centre.y);
    ward.contact(p, 0);
    expect(uniforms.impact.value.y).toBeCloseTo(top - centre.y);
    ward.projectile({ ...p, x: 110 }, 1);
    expect(uniforms.impact.value.x).toBe(2);
    ward.projectile({ ...p, y: top + 0.1 }, 2);
    expect(uniforms.impact.value.x).toBe(2);
    ward.dispose();
  });
  it('lights the nearest face once per approach and only flares for nearby throws', () => {
    const w = PeonyWard.fromGate(new T.Scene(), gate, false);
    const flare = vi.spyOn(w, 'strike');
    w.contact(eye, 0);
    w.projectile(eye, 0.1);
    expect(flare).not.toHaveBeenCalled();
    w.contact({ ...eye, z: 498.7 }, 1);
    w.contact({ ...eye, z: 498.8 }, 1.1);
    expect(flare).toHaveBeenCalledTimes(1);
    w.contact(eye, 2);
    w.contact({ ...eye, z: 498.7 }, 3);
    w.projectile({ x: 118.5, y: 54, z: 503.5 }, 4);
    expect(flare).toHaveBeenCalledTimes(3);
    w.dispose();
  });
  it.each([false, true])('no distant draws; tether follows the keeper, then the petals leave (phone=%s)', (small) => {
    const ward = PeonyWard.fromGate(new T.Scene(), gate, small);
    const [paper, petals, thread] = ward.root.children;
    ward.update(0, { ...eye, z: 400 });
    expect(ward.root.visible).toBe(false);
    ward.update(2, eye);
    expect(ward.root.visible).toBe(true);
    expect(thread.visible).toBe(false);
    ward.update(3, eye, eye);
    expect(thread.visible).toBe(true);
    expect(paper.visible && petals.visible).toBe(true);
    ward.breakAt(3);
    ward.update(3.5, eye, eye);
    expect(thread.visible).toBe(false);
    expect(ward.root.visible).toBe(true);
    ward.update(4, eye, eye);
    expect(ward.root.visible).toBe(true); // the glow holds until physics releases the bar
    ward.lift();
    ward.update(4.1, eye, eye);
    expect(ward.root.visible).toBe(false);
    ward.dispose();
  });
});
