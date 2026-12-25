import * as T from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import type { CharacterView, GameEvents } from '../core/contract';
import { EventBus } from '../core/events';
import { v3 } from '../core/math';
import { terrainFromFn } from '../core/terrain';
import { makeTestLevel } from '../core/testLevel';
import { InkVfx } from '../render/vfx/index';
import { SnowTracks } from '../render/world/snowTracks';

// Ten minutes of simulated play must cost no more memory than the first one: no new geometry, texture or buffer, and
// every pool within its fixed size. Counts on the CPU side of three only; no GPU is involved.
const MINUTES = 10;
afterEach(() => vi.unstubAllGlobals());

/** Every geometry and texture seen in a scene so far, and the buffer elements it holds now. */
function ledger(scene: T.Object3D) {
  const geometries = new Set<T.BufferGeometry>(), textures = new Set<T.Texture>(), buffers = new Set<T.TypedArray>();
  return () => {
    let elements = 0;
    scene.traverse((o) => {
      const { geometry, material } = o as T.Mesh;
      if (!geometry || !material) return;
      geometries.add(geometry);
      const held = Object.values(geometry.attributes).map((a) => a.array);
      if (o instanceof T.InstancedMesh) held.push(o.instanceMatrix.array, ...(o.instanceColor ? [o.instanceColor.array] : []));
      for (const a of held) { buffers.add(a); elements += a.length; }
      for (const m of Array.isArray(material) ? material : [material]) {
        const uniforms = (m as T.ShaderMaterial).uniforms ?? {};
        for (const value of [(m as T.MeshBasicMaterial).map, ...Object.values(uniforms).map((u) => u.value as unknown)])
          if (value instanceof T.Texture) textures.add(value);
      }
    });
    return { geometries: geometries.size, textures: textures.size, buffers: buffers.size, elements };
  };
}

it('snow tracks: ten minutes of walking, resting and ambushes draw no spent print and grow nothing', { timeout: 60_000 }, () => {
  const level = makeTestLevel();
  level.solids = []; level.rivers = []; level.drawn = [];
  level.terrain = terrainFromFn(-5, -5, 1, 11, 11, () => 66);
  level.backdrop.snow = { line: 48, full: 62 };
  const scene = new T.Scene(), tracks = new SnowTracks(level, scene), { geometry: g, material } = tracks.mesh;
  scene.add(tracks.mesh);
  const origin = g.attributes.origin, hiddenAt = g.attributes.hiddenAt, count = ledger(scene);
  const pools = tracks as unknown as Record<'whites' | 'drag' | 'visible', { size: number }>;
  // He, a foe and a white ambusher (who comes and goes) walk a small circle for 40 s, then stand still for 60 s.
  const views = [7, 8, 9].map((id) => ({ id, kind: id === 7 ? 'player' : 'ninja', yaw: 0, pos: v3(0, 66, 0), grounded: true, hp: 1,
    anim: 'walk', animProgress: 0.5 }) as CharacterView);
  const eye = v3(0, 68, -4), contacts = new Map<number, { x: number; z: number; yaw: number; side: number }[]>();
  scene.userData.snowContacts = contacts;

  const start = count();
  let peak = 0, spent = 0, ranges = 0, made = 0, whites = 0, drags = 0, seen = 0;
  const fading: number[] = [], rested: number[] = [];
  for (let frame = 1; frame <= MINUTES * 60 * 60; frame++) {
    const time = frame / 60, cycle = frame % 6000, walking = cycle < 2400;
    contacts.clear();
    views.forEach((v, k) => {
      const a = (walking ? time : 0) * 0.8 + k * 2;
      v.pos.x = 2.5 * Math.sin(a); v.pos.z = 2.5 * Math.cos(a);
      // Now and then he rolls: a smear, not footfalls.
      v.anim = walking && k === 0 && frame % 600 < 30 ? 'dodge' : 'walk';
      if (k === 2) { v.snowAssassin = true; v.awareness = 'alert'; v.presence = frame % 720 < 360 ? 1 : 0; }
      if (walking && frame % 15 === 0) {
        contacts.set(v.id, [{ x: v.pos.x, z: v.pos.z, yaw: a, side: frame % 30 ? 1 : -1 }]); made++;
      }
    });
    tracks.update(eye, time, 1 / 60, views);

    const n = g.instanceCount, clock = Math.fround(time), elapsed = Math.fround(material.uniforms.elapsed.value as number);
    peak = Math.max(peak, n);
    for (let i = 0; i < n; i++) if (clock - origin.getW(i) >= 46 || elapsed - hiddenAt.getX(i) >= 0.5) spent++;
    // Nothing is ever uploaded here, as in a hidden tab: the records must not pile up either.
    for (const a of Object.values(g.attributes)) if (a instanceof T.BufferAttribute) ranges = Math.max(ranges, a.updateRanges.length);
    whites = Math.max(whites, pools.whites.size); drags = Math.max(drags, pools.drag.size); seen = Math.max(seen, pools.visible.size);
    if (cycle === 4800) fading.push(n);  // 40 s after the last step: only the last few seconds' prints are left
    if (cycle === 5400) rested.push(n);  // 50 s after it: none
  }
  expect(made).toBeGreaterThan(256 * 4); // the ring went round several times
  expect(peak).toBeGreaterThan(0); expect(peak).toBeLessThanOrEqual(256);
  expect(spent, 'spent prints still drawn').toBe(0);
  expect(fading).toHaveLength(6); for (const n of fading) { expect(n).toBeGreaterThan(0); expect(n).toBeLessThan(128); }
  expect(rested).toEqual([0, 0, 0, 0, 0, 0]);
  expect(ranges).toBeLessThanOrEqual(1);
  expect(whites).toBeLessThanOrEqual(256); expect(drags).toBeLessThanOrEqual(views.length); expect(seen).toBeLessThanOrEqual(views.length);
  expect(count()).toEqual(start);
  expect(start.geometries).toBe(1);
});

it('ink effects: ten minutes of blows, dodges and landings stay in the pools of the first minute', { timeout: 60_000 }, () => {
  // The painted atlases need a canvas; every other part is real three.
  const ctx = new Proxy({ canvas: {}, globalAlpha: 1, createRadialGradient: () => ({ addColorStop() {} }) } as Record<string, unknown>,
    { get: (t, k) => Reflect.get(t, k) ?? (() => {}) });
  vi.stubGlobal('Path2D', class {}); vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
  const bus = new EventBus<GameEvents>(), vfx = new InkVfx(), scene = new T.Scene();
  const camera = new T.PerspectiveCamera(60, 16 / 9, 0.1, 400);
  camera.position.set(0, 3, -6); camera.lookAt(0, 0, 6); camera.updateMatrixWorld(true);
  vfx.attach(bus); vfx.init(scene, camera);
  const pools = vfx as unknown as Record<'strokes' | 'flecks', unknown[]>;
  const names = ['Ink stamps', 'Ink ribbons', 'Ink decals', 'Ink cut marks', 'Ink drops'];
  const batches = names.map((name) => scene.getObjectByName(name) as T.InstancedMesh);
  const capacity = batches.map((b) => b.instanceMatrix.count), sizes = [pools.strokes.length, pools.flecks.length];
  const body = (id: number, kind: string, x: number) => ({ id, kind, pos: v3(x, 0, 2), vel: v3(), yaw: 0, height: 1.8, hp: 4, maxHp: 4,
    anim: 'idle', animProgress: 0 }) as unknown as CharacterView;
  const views = [body(1, 'player', 0), body(2, 'ninja', 1), body(3, 'ninja', -1)], nobody: CharacterView[] = [], dir = v3(1, 0, 0);

  const count = ledger(scene), HZ = 20, totals: ReturnType<typeof count>[] = [];
  const peaks = batches.map(() => 0);
  let over = 0, ranges = 0;
  for (let frame = 1; frame <= MINUTES * 60 * HZ; frame++) {
    // Forty seconds of fighting, then twenty of quiet, every minute alike.
    if (frame % (60 * HZ) < 40 * HZ) {
      const foe = views[1 + frame % 2], pos = v3(foe.pos.x, 1, 2);
      if (frame % 5 === 0) bus.emit('hit', { attackerId: 1, targetId: foe.id, pos, damage: 1, kind: 'swipe', dir, killed: false, heavy: frame % 3 === 0 });
      if (frame % 20 === 0) bus.emit('dodge', { id: 1, pos: v3(0, 0, 2), dir, air: false });
      if (frame % 20 === 10) bus.emit('land', { id: 1, pos: v3(0, 0, 2), impact: 9 });
    }
    // For the last five seconds nobody is near, so nothing may still be drawn for a body.
    vfx.update(1 / HZ, frame % (60 * HZ) < 55 * HZ && frame % (60 * HZ) > 0 ? views : nobody, frame / HZ);
    batches.forEach((b, i) => {
      peaks[i] = Math.max(peaks[i], b.count);
      if (b.count > capacity[i]) over++;
      ranges = Math.max(ranges, b.instanceMatrix.updateRanges.length);
    });
    if (frame % (60 * HZ) === 0) {
      totals.push(count());
      for (let i = 0; i < batches.length; i++) { const n = batches[i].visible ? batches[i].count : 0; if (batches[i].name === 'Ink drops' || batches[i].name === 'Ink stamps') expect(n, `minute ${totals.length}: ${batches[i].name} bounded`).toBeLessThanOrEqual(capacity[i]); else expect(n, `minute ${totals.length}: ${batches[i].name} faded`).toBe(0); }
    }
  }
  expect(Math.max(...peaks), 'the fight drew something').toBeGreaterThan(0);
  expect(over).toBe(0); expect(ranges).toBeLessThanOrEqual(1);
  expect(batches.map((b) => b.instanceMatrix.count)).toEqual(capacity);
  expect([pools.strokes.length, pools.flecks.length]).toEqual(sizes);
  expect(totals).toHaveLength(MINUTES);
  for (const total of totals) expect(total).toEqual(totals[0]);
  vfx.dispose();
});
