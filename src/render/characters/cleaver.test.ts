import { Matrix4, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { CharacterView } from '../../core/contract';
import { alignCleaver } from './cleaver';
import { loadLibrary, type Library } from './library';
import { joints, model } from './model';
import { Rig } from './pose';

let lib: Library;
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
  vi.restoreAllMocks();
});

it('carries the bandit cleaver edge down and cuts edge first on the original trail', () => {
  const kit = model('ninja', 'bandit'), rig = new Rig(lib, 'ninja', 'bandit', kit);
  const v: CharacterView = {
    id: 11, kind: 'ninja', ninjaClass: 'bandit', height: 1.7, pos: new Vector3(), vel: new Vector3(), yaw: 0,
    anim: 'idle', animTime: 0, animProgress: 0, grounded: true, comboIndex: 0,
    charge: 0, wallNormal: null, climbDir: null, hp: 5, maxHp: 5, invulnerable: false,
    hitFlash: 0, awareness: 'alert', hidden: false, aim: null, targetId: 1,
  };
  const { sword, handR, thighL, thighR, shinL, shinR } = rig.parts;
  const tip = new Vector3(0, 0.292, 1.106);
  const { position, swatch } = kit.attributes;
  const steel: Vector3[] = [];
  for (let i = 0; i < position.count; i++) {
    if (swatch.getX(i) === joints.indexOf('sword') && position.getZ(i) > 0.16)
      steel.push(new Vector3().fromBufferAttribute(position, i));
  }
  expect(steel.length).toBeGreaterThan(100);
  const last = new Vector3(), point = new Vector3(), q = new Vector3();
  const original = new Matrix4();
  const direction = new Vector3(-0.717, -0.418, 0.64).normalize();
  const sample = (anim: CharacterView['anim'], ticks: number, speed = 0) => {
    v.anim = anim;
    v.telegraph = anim === 'windup' ? 'slash' : undefined;
    v.vel.z = speed;
    let minY = Infinity, minLeg = Infinity;
    for (let i = 0; i < ticks; i++) {
      v.animProgress = i / ticks;
      v.animTime = i / 60;
      v.pos.z += speed / 60;
      rig.pose(v, 1 / 60);
      const m = sword.matrixWorld;
      const corner = tip.clone().applyMatrix4(m);
      const edge = new Vector3().setFromMatrixColumn(m, 1).normalize();
      if (anim === 'idle' || anim === 'walk' || anim === 'run') expect(edge.y, `${anim} ${i}`).toBeLessThan(0);
      if (anim === 'attack') {
        const travel = corner.clone().sub(last).normalize();
        expect(edge.dot(travel), `cut frame ${i}`).toBeGreaterThan(0.85);
      }
      last.copy(corner);
      // Before the roll, this is the held guard or the native UAL socket.
      if (anim === 'idle' || anim === 'walk') {
        const grip = point.setFromMatrixPosition(handR.matrixWorld).addScaledVector(direction, 0.059 * 0.72);
        original.setPosition(grip);
        // Preserve the relaxed downward angle and full length of the shaft.
        expect(corner.distanceTo(grip)).toBeCloseTo(tip.length() * 0.72, 6);
        expect(point.setFromMatrixColumn(m, 2).normalize().distanceTo(direction)).toBeLessThan(1e-7);
      } else {
        original.multiplyMatrices(sword.parent!.matrixWorld, sword.matrix);
        expect(point.copy(tip).applyMatrix4(original).distanceTo(corner), `${anim} tip ${i}`).toBeLessThan(1e-7);
      }
      expect(point.setFromMatrixPosition(original).distanceTo(q.setFromMatrixPosition(m))).toBeLessThan(1e-7);
      const legs = [thighL, thighR, shinL, shinR].map(o => o.matrixWorld.clone().invert());
      for (const vertex of steel) {
        point.copy(vertex).applyMatrix4(m);
        minY = Math.min(minY, point.y);
        for (const [index, local] of legs.entries()) {
          q.copy(point).applyMatrix4(local);
          // Enclose the trousers and shin guards in their own joint frames.
          const gap = index < 2
            ? Math.hypot(q.x / (0.157 * 0.74), (q.y - 0.161) / 0.25, q.z / (0.161 * 0.74))
            : Math.hypot(q.x / 0.09, (q.y - 0.17) / 0.2, q.z / 0.09);
          minLeg = Math.min(minLeg, gap);
        }
      }
    }
    expect(minY, anim).toBeGreaterThan(0);
    expect(minLeg, anim).toBeGreaterThan(1);
  };
  // The wrist can come through level as alert gives way to pursuit,
  // even though the steady run keeps the cutting edge down.
  v.anim = 'run';
  for (const angle of [1.37, -1.37]) {
    const wrist = new Matrix4().makeRotationZ(angle).scale(q.setScalar(0.72));
    const corner = tip.clone().applyMatrix4(wrist);
    alignCleaver(v, wrist);
    expect(wrist.elements[5]).toBeLessThan(0);
    expect(point.copy(tip).applyMatrix4(wrist).distanceTo(corner)).toBeLessThan(1e-7);
  }
  sample('idle', 40);
  sample('walk', 65, 2);
  sample('run', 60, 5.4);
  sample('idle', 40);
  sample('windup', 33);
  sample('attack', 7.2);
  sample('recover', 42);
  rig.dispose();
  kit.dispose();
});
