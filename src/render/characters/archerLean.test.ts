import { afterAll, beforeAll, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FIXED_DT, type CharacterView } from '../../core/contract';
import { Library } from './library';
import { joints, model } from './model';
import { Rig } from './pose';

let library: Library;
beforeAll(async () => {
  const fs = await import('node:' + 'fs/promises');
  const load = async (name: string) => {
    const bytes: Uint8Array = await fs.readFile(`public/models/ual-${name}.glb`);
    return new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '');
  };
  library = new Library(await load('body'), await load('moves'));
});
afterAll(() => library.dispose());

const up = new Vector3(0, 1, 0);
function archer(pitch: number, turn: number, setback: number) {
  const yaw = -1.23, pos = new Vector3(-17, 81, 903);
  const muzzle = new Vector3(0, 1.05, setback + .45);
  const shot = new Vector3(0, -Math.sin(pitch), Math.cos(pitch)).applyAxisAngle(up, turn);
  const view: CharacterView & { leanOverBow?: Vector3 } = {
    id: 2144, kind: 'ninja', ninjaClass: 'archer', pos, yaw, vel: new Vector3(),
    anim: 'bowDraw', animTime: 0, animProgress: 0, charge: 0, comboIndex: 0,
    grounded: true, wallNormal: null, climbDir: null, height: 1.7, hp: 5, maxHp: 5,
    invulnerable: false, hitFlash: 0, awareness: 'alert', hidden: false, targetId: 1,
    aim: shot.clone().applyAxisAngle(up, yaw), telegraph: 'shoot',
    leanOverBow: muzzle.clone().applyAxisAngle(up, yaw).add(pos),
  };
  return { view, muzzle, shot };
}

it('plants both shoes and keeps the Watch rail clear from windup through release, including oblique shots', () => {
  const rig = new Rig(library, 'ninja', 'archer'), mesh = model('ninja', 'archer');
  const { position, swatch } = mesh.attributes;
  const soles = [library.contacts.foot_l, library.contacts.foot_r].map(indices => library.sole.filter(i => indices.includes(i)));
  const point = new Vector3();
  try {
    for (const [pitch, turn, setback] of [[30, -60, .35], [60, 60, .4], [89, 0, .45], [89, 0, .35]]) {
      const { view, muzzle, shot } = archer(pitch * Math.PI / 180, turn * Math.PI / 180, setback);
      for (const t of [0, .10, .20, 19 / 60, .33, .40, .73, 1.19, 1.20, 1.26, 1.36, 1.40]) {
        const firing = t >= 1.2;
        view.anim = firing ? 'bowRelease' : 'bowDraw';
        view.animTime = firing ? t - 1.2 : t;
        view.animProgress = view.animTime / (firing ? .2 : 1.2);
        rig.pose(view, FIXED_DT);
        expect(rig.yaw).toBeCloseTo(view.yaw);
        for (const sole of soles) {
          let y = Infinity;
          for (const i of sole) y = Math.min(y, rig.body.getVertexPosition(i, point).y);
          expect(Math.abs(y), `shoe at ${pitch}°, ${t}s`).toBeLessThan(.025);
        }
        for (let i = 0; i < position.count; i++) {
          const joint = joints[swatch.getX(i)];
          point.fromBufferAttribute(position, i).applyMatrix4(rig.parts[joint].matrixWorld);
          if (point.z > setback && point.z < setback + .30 && point.y < .90)
            throw new Error(`${joint} inside rail at ${pitch}°, ${t}s: ${point.toArray()}`);
        }
        const arrow = rig.parts.arrow.matrixWorld;
        if (firing) expect(arrow.determinant()).toBe(0);
        else if (t >= .4) {
          expect(point.set(0, 0, 1).applyMatrix4(arrow).distanceTo(muzzle)).toBeLessThan(.02);
          expect(point.set(0, 0, 1).transformDirection(arrow).dot(shot)).toBeGreaterThan(.999);
          expect(rig.parts.bow.matrixWorld.elements[14]).toBeGreaterThan(setback + .30);
        }
      }
    }
  } finally { rig.dispose(); mesh.dispose(); }
});

it('releases the lean on interruption and leaves the ordinary draw facing the aim', () => {
  const rig = new Rig(library, 'ninja', 'archer');
  const { view } = archer(.9, .6, .4);
  view.animTime = 1; view.animProgress = 1 / 1.2;
  try {
    rig.pose(view, FIXED_DT);
    rig.pose({ ...view, anim: 'stagger', animTime: 0, animProgress: 0, aim: null, telegraph: undefined }, FIXED_DT);
    expect(rig.parts.arrow.matrixWorld.determinant()).toBe(0);
    delete view.leanOverBow;
    rig.pose(view, FIXED_DT);
    expect(rig.yaw).toBeCloseTo(view.yaw + .6);
  } finally { rig.dispose(); }
});
