import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CharacterView } from '../../core/contract';
import { clamp, smoothstep } from '../../core/math';
import type { Rig } from './pose';

const forward = new T.Vector3(0, 0, 1);
export function arrowGeometry() {
  // +Z along velocity. The tip, not the middle of the shaft, is the hit point.
  const shapes = [
    new T.CylinderGeometry(0.012, 0.012, 0.84, 6).rotateX(Math.PI / 2).translate(0, 0, -0.51),
    new T.ConeGeometry(0.043, 0.145, 4).rotateX(Math.PI / 2).translate(0, 0, -0.072),
    ...[0, Math.PI / 2].map((a) => new T.BoxGeometry(0.011, 0.074, 0.142).rotateZ(a).translate(0, 0, -0.83)),
  ];
  const g = mergeGeometries(shapes)!;
  shapes.forEach((shape) => shape.dispose());
  return g;
}

// Bow and string share the costume's socket palette. Point each half-string
// from the nock to its limb tip so it stays taut right through release.
export class Bow {
  private grip = new T.Vector3();
  private nock = new T.Vector3();
  private end = new T.Vector3();
  private q = new T.Quaternion();
  private unit = new T.Vector3(1, 1, 1);
  pose(v: CharacterView, parts: Rig['parts']) {
    const { bow, handL, handR, arrow } = parts;
    const p = clamp(v.animProgress, 0, 1);
    const loading = v.anim === 'bowDraw' || (v.anim === 'windup' && v.telegraph !== 'slash');
    const firing = v.anim === 'throw' || v.anim === 'bowRelease';
    const lift = loading ? smoothstep(0.1, 0.47, p) : firing ? 1 - p : 0;
    const pitch = Math.asin(clamp(v.aim?.y ?? 0, -0.59, 0.59)) * lift;
    const grip = this.grip.set(0, 0.069, 0).applyMatrix4(handL.matrixWorld);
    bow.matrixWorld.makeRotationX(-pitch).setPosition(grip);
    const drawn = loading ? smoothstep(0.19, 0.35, p) : firing ? 1 - smoothstep(0, 0.19, p) : 0;
    const nock = this.nock.set(0, 0.029, -0.195).applyMatrix4(bow.matrixWorld);
    this.end.set(0, 0.064, 0).applyMatrix4(handR.matrixWorld);
    nock.lerp(this.end, drawn);
    for (const sign of [-1, 1]) {
      const delta = this.end
        .set(0, sign * 0.685, -0.194)
        .applyMatrix4(bow.matrixWorld)
        .sub(nock);
      this.unit.z = delta.length();
      const socket = sign > 0 ? parts.topString : parts.bottomString;
      socket.matrixWorld.compose(nock, this.q.setFromUnitVectors(forward, delta.normalize()), this.unit);
    }
    if (loading && p > 0.19) {
      const delta = this.end.set(0, 0.043, 0).applyMatrix4(bow.matrixWorld).sub(nock);
      this.unit.z = 0.97;
      arrow.matrixWorld.compose(nock, this.q.setFromUnitVectors(forward, delta.normalize()), this.unit);
    } else arrow.matrixWorld.makeScale(0, 0, 0);
  }
}
