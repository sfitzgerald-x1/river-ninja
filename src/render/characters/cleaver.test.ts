import { Matrix4, Quaternion, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { CharacterView } from '../../core/contract';
import { Cleaver } from './cleaver';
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

function bandit() {
  const kit = model('ninja', 'bandit'), rig = new Rig(lib, 'ninja', 'bandit', kit);
  const v: CharacterView = {
    id: 11, kind: 'ninja', ninjaClass: 'bandit', height: 1.7, pos: new Vector3(), vel: new Vector3(), yaw: 0,
    anim: 'idle', animTime: 0, animProgress: 0, grounded: true, comboIndex: 0,
    charge: 0, wallNormal: null, climbDir: null, hp: 5, maxHp: 5, invulnerable: false,
    hitFlash: 0, awareness: 'alert', hidden: false, aim: null, targetId: 1,
  };
  return { kit, rig, v };
}

it.each(['idle', 'walk'] as const)('eases cleaver roll in and out of %s without delaying contact', rest => {
  const { kit, rig, v } = bandit();
  const { sword } = rig.parts;
  v.anim = rest;
  const axis = new Vector3(), edge = new Vector3(), swing = new Quaternion();
  const sample = (anim: CharacterView['anim'], ticks: number, duration = ticks) => {
    const from = v.anim;
    v.anim = anim;
    v.telegraph = anim === 'windup' ? 'slash' : undefined;
    v.vel.z = anim === 'walk' ? 2 : anim === 'run' ? 5.4 : 0;
    for (let i = 0; i < ticks; i++) {
      v.animTime = i / 60;
      v.animProgress = i / duration;
      v.pos.z += v.vel.z / 60;
      rig.pose(v, 1 / 60);
      const m = sword.matrixWorld;
      const nextAxis = new Vector3().setFromMatrixColumn(m, 2).normalize();
      const nextEdge = new Vector3().setFromMatrixColumn(m, 1).normalize();
      if (from !== anim && (from === rest || anim === rest) && i < 8) {
        // Transport the previous edge with the shaft, so an arm swing
        // does not count as a twist of the cutting edge about the handle.
        edge.applyQuaternion(swing.setFromUnitVectors(axis, nextAxis));
        expect(edge.angleTo(nextEdge) * 180 / Math.PI, `${from} → ${anim} ${i}`).toBeLessThan(10);
      }
      if (anim === 'attack' || anim === 'recover' || (anim === 'windup' && i >= 7)) {
        const native = new Matrix4().multiplyMatrices(sword.parent!.matrixWorld, sword.matrix);
        expect(m.elements, `${anim} ${i}`).toEqual(native.elements);
      }
      axis.copy(nextAxis);
      edge.copy(nextEdge);
    }
  };
  sample(rest, 40);
  sample('windup', 33);
  sample('attack', 7.2);
  sample('recover', 42);
  sample(rest, 40);
  sample('hurt', 12);
  sample(rest, 40);
  sample('windup', 13, 33);
  sample(rest, 40);
  sample('run', 60);
  sample(rest, 40);
  // A short rest and truncated tell must not leak into the damage window.
  sample('hurt', 12);
  sample(rest, 2);
  sample('windup', 1, 33);
  sample('attack', 7.2);
  sample('recover', 42);
  sample(rest, 2);
  sample('windup', 33);
  rig.dispose();
  kit.dispose();
});

// Use the same grip frame as the gameplay renderer. Measure rotation about
// the handle, not the much larger swing of the whole weapon with the arm.
function replay() {
  const { kit, rig, v } = bandit();
  const m = rig.parts.sword.matrixWorld;
  let time = 0, shaftTurn = 0;
  function frame(anim: CharacterView['anim'], tick: number, duration: number, elapsed = 1 / 60) {
    const axis = new Vector3().setFromMatrixColumn(m, 2).normalize();
    const edge = new Vector3().setFromMatrixColumn(m, 1).normalize();
    v.anim = anim;
    v.animTime = tick / 60;
    v.animProgress = tick / duration;
    v.telegraph = anim === 'windup' ? 'slash' : undefined;
    // A full display frame can elapse even during hit stop.
    rig.pose(v, 1 / 60, 1 / 60, time += elapsed);
    const next = new Vector3().setFromMatrixColumn(m, 2).normalize();
    shaftTurn = axis.angleTo(next) * 180 / Math.PI;
    edge.applyQuaternion(new Quaternion().setFromUnitVectors(axis, next));
    return edge.angleTo(new Vector3().setFromMatrixColumn(m, 1)) * 180 / Math.PI;
  }
  function play(anim: CharacterView['anim'], ticks: number, duration = ticks) {
    let peak = 0;
    for (let i = 0; i < ticks; i++) peak = Math.max(peak, frame(anim, i, duration));
    return peak;
  }
  play('idle', 40);
  const guard = new Matrix4().extractRotation(m);
  const guardError = () => new Quaternion().setFromRotationMatrix(guard)
    .angleTo(new Quaternion().setFromRotationMatrix(new Matrix4().extractRotation(m)));
  return { frame, play, guardError, shaftTurn: () => shaftTurn, dispose() { rig.dispose(); kit.dispose(); } };
}

it('keeps the visible edge continuous through stagger and back into guard', () => {
  const r = replay();
  expect(r.play('stagger', 36)).toBeLessThan(10);
  for (let i = 0; i < 15; i++) {
    expect(r.frame('idle', i, 15)).toBeLessThan(10);
    expect(r.shaftTurn()).toBeLessThan(10);
  }
  expect(r.guardError()).toBeLessThan(1e-6);
  r.dispose();
});

it('keeps easing when a light hit interrupts the opening wind-up', () => {
  const r = replay();
  r.play('windup', 1, 33);
  expect(r.play('hurt', 12)).toBeLessThan(10);
  r.dispose();
});

it('forgets the last visible wrist when knockdown and get-up hide the cleaver', () => {
  const r = replay();
  r.play('windup', 12, 33);
  r.play('knockdown', 20);
  r.play('getUp', 12);
  r.play('idle', 1);
  expect(r.guardError()).toBeLessThan(1e-6);
  // Finished bypasses the ordinary weapon pass entirely.
  r.play('stagger', 8, 36);
  r.play('finished', 40);
  r.play('idle', 1);
  expect(r.guardError()).toBeLessThan(1e-6);
  r.dispose();
});

it('starts fresh when a reused spawn resets the clock in the same animation', () => {
  const r = replay();
  r.play('recover', 42);
  r.play('idle', 2);
  expect(r.guardError()).toBeGreaterThan(0.01);
  r.play('idle', 1);
  expect(r.guardError()).toBeLessThan(1e-6);
  r.dispose();
});

it('spends only scaled simulation time on the first frame of a transition', () => {
  const r = replay();
  r.play('recover', 42);
  expect(r.frame('idle', 0, 60, 1 / 600)).toBeLessThan(1);
  expect(r.frame('idle', 0, 60, 0)).toBeLessThan(1e-5);
  r.dispose();
});

it('carries the bandit cleaver edge down and cuts edge first on the original trail', () => {
  const { kit, rig, v } = bandit();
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
    new Cleaver().pose(v, wrist);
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
  sample('idle', 10);
  rig.dispose();
  kit.dispose();
});
