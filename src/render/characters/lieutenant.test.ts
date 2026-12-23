import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { CharacterView } from '../../core/contract';
import { loadLibrary, type Library } from './library';
import { model } from './model';
import { Rig } from './pose';
import { WeaponTip } from './weaponTip';

let lib: Library;
const shape = model('ninja', 'lieutenant');
beforeAll(async () => {
  const fs = await import('node:' + 'fs/promises');
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(async url => {
    const bytes: Uint8Array = await fs.readFile('public' + url);
    return new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '');
  });
  lib = await loadLibrary();
});
afterAll(() => {
  shape.dispose();
  lib.dispose();
  vi.restoreAllMocks();
});

const pt = (o: T.Object3D, y = 0, z = 0) => new T.Vector3(0, y, z).applyMatrix4(o.matrixWorld);
const palm = (o: T.Object3D) => pt(o, 0.078, 0.009);
const tip = (o: T.Object3D) => pt(o, 0.292, 1.106);
function fighter() {
  const rig = new Rig(lib, 'ninja', 'lieutenant', shape);
  const v: CharacterView = {
    id: 4, kind: 'ninja', ninjaClass: 'lieutenant', height: 1.9, pos: {x: 0, y: 0, z: 0}, vel: {x: 0, y: 0, z: 0},
    anim: 'idle', animTime: 0, animProgress: 0, comboIndex: 0, grounded: true, yaw: 0, charge: 0, wallNormal: null,
    climbDir: null, hp: 90, maxHp: 90, invulnerable: false, hitFlash: 0, awareness: 'unaware', hidden: false, aim: null,
    targetId: null, guard: 'deflect',
  };
  function play(a: CharacterView['anim'], ticks: number, sample?: (i: number) => void) {
    v.anim = a;
    for (let i = 0; i < ticks; i++) {
      v.animTime = i / 60;
      v.animProgress = i / ticks;
      v.pos.z += v.vel.z / 60;
      rig.pose(v, 1 / 60);
      sample?.(i);
    }
  }
  play('idle', 24);
  return { rig, v, play };
}

describe('Lieutenant', () => {
  it('has no duplicate faces on a socket, even across differently dyed layers', () => {
    const { position, swatch } = shape.attributes;
    const faces = new Set<string>();
    const vertex = (i: number) => `${swatch.getX(i)}:${position.getX(i)},${position.getY(i)},${position.getZ(i)}`;
    const indices = shape.index!.array;
    for (let i = 0; i < indices.length; i += 3) {
      faces.add([vertex(indices[i]), vertex(indices[i + 1]), vertex(indices[i + 2])].sort().join('|'));
    }
    expect(faces.size).toBe(indices.length / 3);
  });

  it('teaches the upright, one-hand guard even on approach, then reels open', () => {
    const { rig, v, play } = fighter();
    const { sword, handL, handR, hood } = rig.parts;
    const height = pt(hood).y;
    v.vel.z = 1.8;
    play('walk', 90, () => {
      expect(new T.Vector3().setFromMatrixColumn(sword.matrixWorld, 2).normalize().y).toBeGreaterThan(0.97);
      expect(palm(handL).distanceTo(pt(sword))).toBeGreaterThan(0.38);
      expect(palm(handR).distanceTo(pt(sword))).toBeLessThan(1e-5);
    });
    v.guard = 'open';
    v.guardBroken = true;
    v.vel.z = 0;
    play('stagger', 84, i => {
      if (i >= 18 && i < 50) {
        expect(pt(handL).x - pt(handR).x).toBeGreaterThan(0.86);
        expect(tip(sword).y).toBeLessThan(height);
      }
    });
    rig.dispose();
  });

  it('keeps a toe planted while tracking, then replants at the new position without rewinding the gait', () => {
    const { rig, v, play } = fighter();
    const up = new T.Vector3(0, 1, 0);
    const feet = () => [rig.parts.footL, rig.parts.footR].map(f => pt(f).applyAxisAngle(up, rig.yaw));
    let before = feet();
    for (let i = 0; i < 60; i++) {
      v.yaw += 0.023;
      v.animTime += 1 / 60;
      rig.pose(v, 1 / 60);
      const after = feet();
      expect(Math.min(...after.map((p, j) => p.distanceTo(before[j])))).toBeLessThan(0.003);
      before = after;
    }
    v.vel.z = 1.8;
    play('walk', 20);
    const steps = rig['lieutenant']!['steps'];
    const beat = steps['beat'];
    rig.releaseFootLocks();
    expect(steps['beat']).toBe(beat);
    v.pos.x += 1.2;
    play('walk', 1);
    expect(Math.max(...feet().map(p => Math.abs(p.x)))).toBeLessThan(0.4);
    rig.dispose();
  });

  it('keeps the regular bandit cut diagonal, with its longest reach through centre', () => {
    const { rig, v, play } = fighter();
    const { sword } = rig.parts;
    v.guard = 'open';
    v.telegraph = 'slash';
    play('windup', 33);
    v.telegraph = undefined;
    let reach = 0;
    play('attack', 8, i => {
      const corner = tip(sword);
      reach = Math.max(reach, Math.hypot(corner.x, corner.z));
      if (i === 0) expect(corner.y).toBeGreaterThan(1.55);
      if (i === 7) expect(corner.y).toBeLessThan(0.5);
      expect(corner.y).toBeGreaterThan(0);
    });
    expect(reach).toBeCloseTo(2.4, 1);
    rig.dispose();
  });

  it('coils low on the right, cuts through 220 degrees and leaves the flank bare', () => {
    const { rig, v, play } = fighter();
    const { sword, handR, handL, hood } = rig.parts;
    const socket = new WeaponTip(), root = new T.Group();
    const height = pt(hood).y;
    v.guard = 'open';
    v.comboIndex = 1;
    v.telegraph = 'sweep';
    play('windup', 48, i => {
      if (i === 34) {
        expect(tip(sword).z).toBeLessThan(-0.2);
        expect(tip(sword).x).toBeLessThan(-1);
        expect(pt(sword).y).toBeLessThan(1);
      }
    });
    v.telegraph = undefined;
    let prev = tip(sword);
    play('attack', 9, i => {
      const corner = tip(sword);
      expect(socket.sample(v, rig, root, i / 60)).toBe(true);
      expect(socket.tip.distanceTo(corner)).toBeLessThan(1e-6);
      expect(palm(handR).distanceTo(pt(sword))).toBeLessThan(1e-5);
      expect(palm(handL).distanceTo(pt(sword, 0, -0.214 / 1.53))).toBeLessThan(0.025);
      expect(corner.y).toBeCloseTo(1.025, 1);
      expect(Math.abs(Math.hypot(corner.x, corner.z) - 2.4)).toBeLessThan(0.06);
      expect(Math.abs(Math.atan2(corner.x, corner.z) * 180 / Math.PI - (i - 4) * 27.5)).toBeLessThan(3);
      if (i) {
        const edge = new T.Vector3().setFromMatrixColumn(sword.matrixWorld, 1).normalize();
        expect(edge.dot(corner.clone().sub(prev).normalize())).toBeGreaterThan(0.94);
      }
      prev = corner;
    });
    play('recover', 78, i => {
      if (i >= 18 && i <= 48) {
        expect(pt(hood).y).toBeLessThan(height - 0.18);
        expect(tip(sword).x).toBeGreaterThan(1.7);
        expect(tip(sword).y).toBeLessThan(0.6);
        expect(tip(sword).y).toBeGreaterThan(0);
      }
    });
    rig.dispose();
  });
});
