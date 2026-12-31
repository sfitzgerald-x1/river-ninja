import * as T from 'three';
import { describe, expect, it } from 'vitest';
import type { CharacterView } from '../../core/contract';
import { emptyCowl } from './emptyCowl';
import { joints, model, type Joint } from './model';
import { wispPoint } from './paperVow';
import type { Rig } from './pose';
import { Wisp } from './wisp';

// Conservative envelopes of katana() in its own frame, including the curved
// point, both bevels, guard and pommel. Only the grasping hands may overlap.
const metal = [
  new T.Box3(new T.Vector3(-0.036, -0.036, -0.216), new T.Vector3(0.036, 0.036, 0.14)),
  new T.Box3(new T.Vector3(-0.079, -0.079, 0.139), new T.Vector3(0.079, 0.079, 0.166)),
  new T.Box3(new T.Vector3(-0.046, -0.065, 0.164), new T.Vector3(0.046, 0.06, 1.066)),
];

function clothCheck(mesh: T.BufferGeometry, parts: Rig['parts']) {
  const { position, swatch } = mesh.attributes, ix = mesh.index!;
  const cloth = new Map<Joint, T.Triangle[]>();
  const vertex = (i: number) => new T.Vector3().fromBufferAttribute(position, ix.getX(i));
  for (let i = 0; i < ix.count; i += 3) {
    const joint = joints[swatch.getX(ix.getX(i))];
    if (['sword', 'offhand', 'sash', 'arrow'].includes(joint)) continue;
    if (!cloth.has(joint)) cloth.set(joint, []);
    cloth.get(joint)!.push(new T.Triangle(vertex(i), vertex(i + 1), vertex(i + 2)));
  }
  mesh.dispose();
  const inverse = new T.Matrix4(), transform = new T.Matrix4(), face = new T.Triangle();
  return () => {
    const sword = parts.sword.matrixWorld;
    if (!sword.determinant()) return;
    inverse.copy(sword).invert();
    for (const [joint, faces] of cloth) {
      transform.multiplyMatrices(inverse, parts[joint].matrixWorld);
      for (const f of faces) {
        face.a.copy(f.a).applyMatrix4(transform);
        face.b.copy(f.b).applyMatrix4(transform);
        face.c.copy(f.c).applyMatrix4(transform);
        if (Math.min(face.a.x, face.b.x, face.c.x) > 0.08 || Math.max(face.a.x, face.b.x, face.c.x) < -0.08) continue;
        for (let i = 0; i < metal.length; i++) {
          if (metal[i].intersectsTriangle(face)) return `${joint} intersects ${['grip', 'guard', 'blade'][i]}`;
        }
      }
    }
  };
}

describe('overhead spirit cut', () => {
  it.each([[3, 3], [3, 2], [3, 1], [1, 1]])('clears the costume and cancelled hold (maxHp %i, hp %i)', (maxHp, hp) => {
    const parts = Object.fromEntries([...joints, 'handL', 'handR'].map(k => [k, new T.Object3D()])) as Rig['parts'];
    const pose = new Wisp(), check = clothCheck(maxHp === 3 ? emptyCowl(false) : model('ninja', 'wisp'), parts);
    const tip = new T.Vector3(), edge = new T.Vector3();
    let t = hp, last = Infinity;
    const sample = (anim: CharacterView['anim'], i: number, ticks: number) => {
      const view = { id: 7716, maxHp, hp, anim, animProgress: i / ticks } as CharacterView;
      pose.presence(view);
      pose.pose(view, parts, t += 1 / 60);
      expect(check(), `${anim} ${i}`).toBeUndefined();
      const m = parts.sword.matrixWorld;
      tip.set(...wispPoint).applyMatrix4(m);
      if (anim === 'rush' || (anim === 'windup' && i >= 18)) {
        expect(tip.z).toBeLessThan(-0.35);
        expect(tip.y).toBeGreaterThan(2.5);
        expect(tip.x).toBeLessThan(-0.35);
        expect(m.elements[13]).toBeGreaterThan(1.95);
        expect(parts.armR.matrixWorld.elements[12]).toBeLessThan(-0.3);
        expect(parts.armL.matrixWorld.elements[12]).toBeGreaterThan(0.3);
      }
      if (anim === 'recover' && maxHp === 1) expect(tip.y).toBeGreaterThan(0.09);
      if (anim !== 'attack' || i < 4) return;
      expect(tip.y).toBeLessThanOrEqual(last);
      last = tip.y;
      expect(Math.abs(Math.atan2(tip.x, tip.z))).toBeLessThan(Math.PI / 9);
      expect(Math.hypot(tip.x, tip.z)).toBeLessThan(1.5);
      expect(tip.y).toBeGreaterThan(0.09);
      if (i === 5) {
        edge.set(0, 0.034, 0.72).applyMatrix4(m);
        expect(edge.distanceTo(new T.Vector3(0, 1.1, 1.2))).toBeLessThan(0.07);
      }
    };
    for (const [anim, ticks] of [['rise', 72], ['idle', 1], ['windup', 30], ['rush', 27], ['attack', 16], ['recover', 72]] as const) {
      for (let i = 0; i <= ticks; i += anim === 'attack' ? 0.25 : 1) sample(anim, i, ticks);
    }
    last = Infinity;
    sample('attack', 4, 16);
    const held = tip.clone();
    sample('recover', 0, 72);
    expect(tip.distanceTo(held)).toBeLessThan(1e-6);
    for (let i = 1; i <= 72; i++) {
      sample('recover', i, 72);
      expect(tip.x).toBeLessThan(0);
    }
  });
});
