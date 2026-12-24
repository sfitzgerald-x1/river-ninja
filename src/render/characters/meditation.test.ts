import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FIXED_DT, type CharacterView } from '../../core/contract';
import { loadLibrary, type Library } from './library';
import { Rig } from './pose';
import { joints, model } from './model';
import { masterPointZ } from './dimensions';

let lib: Library;
const armour = model('shogun', 'shogun', true);
beforeAll(async () => {
  const fs = await import('node:' + 'fs/promises');
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(async url => {
    const bytes: Uint8Array = await fs.readFile('public' + url);
    return new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '');
  });
  lib = await loadLibrary();
});
afterAll(() => {
  lib.dispose();
  armour.dispose();
  vi.restoreAllMocks();
});

const at = (o: T.Object3D) => new T.Vector3().setFromMatrixPosition(o.matrixWorld);
const forward = (o: T.Object3D) => new T.Vector3().setFromMatrixColumn(o.matrixWorld, 2).normalize();
const seal: CharacterView = {
  kind: 'shogun', boss: 'shogun', height: 2.5, radius: 0.45, id: 9901, pos: { x: 31, y: 80.03, z: 866 }, yaw: Math.PI,
  vel: { x: 0, y: 0, z: 0 }, anim: 'sit', animTime: 0, animProgress: 0, comboIndex: 0, grounded: true,
  charge: 0, wallNormal: null, climbDir: null, hp: 0, maxHp: 0, untargetable: true, invulnerable: false, hitFlash: 0,
  awareness: 'unaware', hidden: false, aim: null, targetId: null,
};

describe('Shogun on the garden seal', () => {
  it('breathes in place for an indefinite hold, lifting only on the two-second cue', () => {
    const rig = new Rig(lib, 'shogun', 'shogun', armour);
    const { hood, chest, bootL, bootR, handL, handR, shinL, shinR } = rig.parts;
    rig.pose(seal, FIXED_DT);
    const bowed = forward(hood);
    const left = at(handL), right = at(handR);
    expect(bowed.y).toBeLessThan(-0.55);
    expect(at(shinL).x).toBeGreaterThan(0.32);
    expect(at(shinR).x).toBeLessThan(-0.32);
    expect(at(bootL).x).toBeLessThan(at(bootR).x);
    const inhale = forward(chest);
    rig.pose({ ...seal, animTime: 1.3 }, FIXED_DT);
    expect(forward(chest).distanceTo(inhale)).toBeGreaterThan(0.006);
    rig.pose({ ...seal, animTime: 3600 }, FIXED_DT);
    expect(forward(hood).distanceTo(bowed)).toBeLessThan(1e-6);
    const feet = [at(bootL), at(bootR)];
    let y = bowed.y;
    for (let i = 1; i <= 120; i++) {
      const v = { ...seal, animTime: 3600 + i * FIXED_DT, animProgress: i / 120 };
      rig.pose(v, FIXED_DT);
      const gaze = forward(hood);
      expect(gaze.y).toBeGreaterThan(y);
      expect(gaze.y - y).toBeLessThan(0.012);
      y = gaze.y;
      expect(Math.abs(gaze.x)).toBeLessThan(1e-5);
      expect(at(handL).distanceTo(left)).toBeLessThan(0.015);
      expect(at(handR).distanceTo(right)).toBeLessThan(0.015);
      expect(at(bootL).distanceTo(feet[0])).toBeLessThan(1e-6);
      expect(at(bootR).distanceTo(feet[1])).toBeLessThan(1e-6);
    }
    expect(y).toBeCloseTo(0, 5);
    const eye = new T.Vector3(0, 0.235, 0.598).applyMatrix4(hood.matrixWorld);
    expect(eye.y).toBeCloseTo(1.15, 2);
    const direct = new Rig(lib, 'shogun', 'shogun', armour);
    direct.pose({ ...seal, animTime: 3602, animProgress: 1 }, 0);
    expect(at(direct.parts.hood).distanceTo(at(hood))).toBeLessThan(1e-6);
    direct.dispose();
    rig.dispose();
  });

  it('rests the skirt, boots and sheathed katana on the stone, clear of the folded legs', () => {
    const rig = new Rig(lib, 'shogun', 'shogun', armour);
    rig.pose(seal, FIXED_DT);
    const { position, swatch } = armour.attributes;
    const bounds = joints.map(() => new T.Box3());
    const p = new T.Vector3();
    for (let i = 0; i < position.count; i++) {
      const joint = swatch.getX(i);
      bounds[joint].expandByPoint(p.fromBufferAttribute(position, i).applyMatrix4(rig.matrices[joint]));
    }
    for (const name of ['hips', 'bootL', 'bootR', 'sash'] as const) {
      const box = bounds[joints.indexOf(name)];
      expect(box.min.y, name).toBeGreaterThan(-0.005);
      expect(box.min.y, name).toBeLessThan(0.02);
    }
    const sheath = bounds[joints.indexOf('sash')];
    for (const name of ['bootL', 'bootR', 'shinL', 'shinR'] as const)
      expect(bounds[joints.indexOf(name)].max.z).toBeLessThan(sheath.min.z);
    const tip = new T.Vector3(0, 0, masterPointZ).applyMatrix4(rig.parts.sword.matrixWorld);
    expect(sheath.containsPoint(tip)).toBe(true);
    rig.dispose();
  });

  it('dissolves seated, then arrives standing on the first visible frame, even if zero presence was skipped', () => {
    const rig = new Rig(lib, 'shogun', 'shogun', armour);
    const { hood, hips, sword, bootL, bootR } = rig.parts;
    for (const presence of [1, 0.6, 0.01]) {
      rig.pose({ ...seal, animTime: 3.6 - presence * 0.6, animProgress: 1, presence }, FIXED_DT);
      expect(forward(hood).z).toBeCloseTo(1, 5);
      expect(at(hips).y).toBeLessThan(0.4);
      expect(at(sword).y).toBeLessThan(0.1);
    }
    const gate: CharacterView = {
      ...seal, anim: 'idle', stance: 'guard', pos: { x: 0, y: 80, z: 891 }, yaw: 0, presence: 0.04,
    };
    rig.pose(gate, FIXED_DT);
    expect(rig.drawn).toBe(true);
    expect(at(hips).y).toBeGreaterThan(0.9);
    // A camera cut can miss the entire seat. The boots and weapon must
    // land in the same guard as a brand-new actor at the gate.
    const fresh = new Rig(lib, 'shogun', 'shogun', armour);
    fresh.pose(gate, FIXED_DT);
    for (const name of ['hood', 'hips', 'sword', 'sash', 'bootL', 'bootR'] as const)
      expect(at(rig.parts[name]).distanceTo(at(fresh.parts[name])), name).toBeLessThan(0.01);
    expect(at(sword).y).toBeGreaterThan(0.8);
    for (const foot of [bootL, bootR]) {
      expect(Math.abs(at(foot).x)).toBeGreaterThan(0.08);
      expect(Math.abs(at(foot).z)).toBeLessThan(0.5);
    }
    const start = at(bootL);
    let stride = 0;
    for (let i = 1; i <= 60; i++) {
      const step: CharacterView = {
        ...gate, anim: 'walk', animTime: i / 60, pos: { ...gate.pos, z: gate.pos.z + i / 30 },
        vel: { x: 0, y: 0, z: 2 }, presence: 1,
      };
      rig.pose(step, FIXED_DT);
      fresh.pose(step, FIXED_DT);
      stride = Math.max(stride, start.distanceTo(at(bootL)));
      // The cuirass dips with each stride. Compare with the normal walk,
      // not a fixed standing height, to catch any residual seated blend.
      for (const name of ['hips', 'bootL', 'bootR', 'sword'] as const)
        expect(at(rig.parts[name]).distanceTo(at(fresh.parts[name])), name).toBeLessThan(0.01);
    }
    fresh.dispose();
    expect(stride).toBeGreaterThan(0.16);
    rig.dispose();
  });
});
