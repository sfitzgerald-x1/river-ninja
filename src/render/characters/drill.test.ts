import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { CharacterView } from '../../core/contract';
import { type Library, loadLibrary } from './library';
import { Rig } from './pose';
import { drillSeconds } from './drill';
import { InkCharacterRenderer } from './index';

let lib: Library;
beforeAll(async () => {
  const fs = await import('node:' + 'fs/promises');
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(async url => {
    const bytes: Uint8Array = await fs.readFile('public' + url);
    return new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '');
  });
  lib = await loadLibrary();
});
afterAll(() => { lib?.dispose(); vi.restoreAllMocks(); });

const schools = ['blade', 'phantom', 'bandit', 'lieutenant', 'heavy', 'berserker', 'wanderer', 'archer'] as const;
function view(kind: typeof schools[number]): CharacterView {
  return {
    kind: 'ninja', ninjaClass: kind, id: 5, anim: 'drill', animTime: 0, animProgress: 0,
    pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, height: 1.8,
    comboIndex: 0, charge: 0, grounded: true, wallNormal: null, climbDir: null, hp: 5, maxHp: 5,
    invulnerable: false, hitFlash: 0, awareness: 'unaware', hidden: false, aim: null, targetId: null,
  };
}
const point = (part: T.Object3D) => new T.Vector3().setFromMatrixPosition(part.matrixWorld);

it.each(schools)('%s: one exact drill cycle on the shared clock, with planted feet', kind => {
  const cycle = kind === 'archer' ? 4 : 2;
  expect(drillSeconds[kind]).toBe(cycle);
  const r = new Rig(lib, 'ninja', kind), other = new Rig(lib, 'ninja', kind);
  const v = view(kind), neighbor = { ...v, id: 42, animTime: 0.731 };
  const feet = [r.parts.footL, r.parts.footR, r.parts.bootL, r.parts.bootR];
  const count = 30 * cycle;
  const samples: number[][] = [];
  let start: T.Vector3[] = [], slip = 0, mismatch = 0, repeat = 0;
  const reach = new T.Box3();
  for (let i = 0; i < 2 * count; i++) {
    const t = 16 + i / 30;
    r.pose(v, 1 / 30, 1 / 30, t);
    if (!i) start = feet.map(point);
    feet.forEach((f, j) => slip = Math.max(slip, point(f).distanceTo(start[j])));
    const hand = point(r.parts.handR);
    reach.expandByPoint(hand);
    if (i % 3 === 0) {
      other.pose(neighbor, 0.1, 0.067, t);
      mismatch = Math.max(mismatch, hand.distanceTo(point(other.parts.handR)));
    }
    const sample = r.matrices.flatMap(m => m.elements);
    if (i < count) samples.push(sample);
    else sample.forEach((n, j) => repeat = Math.max(repeat, Math.abs(n - samples[i - count][j])));
  }
  expect(mismatch).toBeLessThan(1e-6);
  expect(repeat).toBeLessThan(1e-6);
  expect(slip).toBeLessThan(0.001);
  expect(reach.getSize(new T.Vector3()).length()).toBeGreaterThan(0.16);
  // No shorter period or duplicate half-cycle hidden inside the loop.
  for (let shift = 1; shift <= count / 2; shift++) {
    if (count % shift === 0)
      expect(samples.some((frame, i) => frame.some((n, j) => Math.abs(n - samples[(i + shift) % count][j]) > 0.01))).toBe(true);
  }
  r.dispose(); other.dispose();
});

it.each(schools)('%s: the alarm blends from the displayed drill, including a shared pose', kind => {
  const v = view(kind);
  const guard: CharacterView = { ...v, awareness: 'alert', anim: 'idle', yaw: 2.7 };
  const source = new Rig(lib, 'ninja', kind);
  for (const time of [0, 0.49, 0.74, 0.97, 1.25, 1.5, 1.91]) {
    const r = new Rig(lib, 'ninja', kind);
    source.pose(v, 1 / 60, 1 / 60, time);
    r.pose(v, 1 / 60, 1 / 60, time);
    const before = point(r.parts.handR);
    r.pose({ ...guard, anim: 'drill' }, 1 / 60, 1 / 60, time + 1 / 60);
    expect(before.distanceTo(point(r.parts.handR))).toBeLessThan(0.025);
    expect(Math.abs(r.yaw)).toBeLessThan(0.05);
    r.pose({ ...guard, anim: 'alerted' }, 0.12, 0.067, time + 0.137);
    expect(r.yaw).toBeGreaterThan(0.8);
    r.pose(guard, 0.19, 0.067, time + 0.327);
    expect(r.yaw).toBe(guard.yaw);
    expect(r.matrices.every(m => m.elements.every(Number.isFinite))).toBe(true);
    r.dispose();
  }
  source.dispose();
});

it('shares eight pose solves across 36 fighters without opening any visual warning', async () => {
  const renderer = new InkCharacterRenderer();
  renderer.init(new T.Scene());
  await renderer.ready;
  const ranks = schools.flatMap(kind => Array.from({ length:
    kind === 'bandit' || kind === 'blade' || kind === 'phantom' || kind === 'archer' ? 8 : 1,
  }, () => view(kind)));
  ranks.forEach((v, i) => { v.id = 100 + i; v.pos.x = i * 2; });
  const solve = vi.spyOn(T.AnimationMixer.prototype, 'update');
  try {
    for (const t of [0.6, 0.88, 1.33]) {
      solve.mockClear();
      renderer.sync(ranks, 1 / 60, t);
      expect(solve).toHaveBeenCalledTimes(8);
      expect(renderer['actors'].size).toBe(36);
      for (const a of renderer['actors'].values()) {
        expect(a['traces']?.mesh.visible || a['edge']?.mesh.visible ||
          a['wash'].tension.value || a['wash'].charge.value).toBeFalsy();
      }
    }
  } finally {
    solve.mockRestore();
    renderer.dispose();
  }
});
