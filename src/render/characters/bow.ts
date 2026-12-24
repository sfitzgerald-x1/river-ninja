import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CharacterView } from '../../core/contract';
import { clamp, smoothstep } from '../../core/math';
import type { Rig } from './pose';

const forward = new T.Vector3(0, 0, 1);
export function arrowGeometry() {
  // +Z along velocity. 0.93 m overall: 0.80 m wooden shaft plus 0.13 m exposed head;
  // the arrow tip, not the middle of the shaft, is the impact point.
  const shapes = [
    new T.CylinderGeometry(0.012, 0.012, 0.8, 6).rotateX(Math.PI / 2).translate(0, 0, -0.53),
    new T.ConeGeometry(0.043, 0.145, 4).rotateX(Math.PI / 2).translate(0, 0, -0.072),
    ...[0, Math.PI / 2].map((a) => new T.BoxGeometry(0.011, 0.074, 0.142).rotateZ(a).translate(0, 0, -0.83)),
  ];
  const g = mergeGeometries(shapes)!;
  shapes.forEach((shape) => shape.dispose());
  return g;
}

export function drawingBow(v: CharacterView) {
  // Older contracts don't include the incoming 'shoot' telegraph yet.
  const hint: string | undefined = v.telegraph;
  return v.anim === 'bowDraw' || (v.anim === 'windup' && hint === 'shoot');
}

// Bow and string share the costume's socket palette. Point each half-string
// from the nock to its limb tip so it stays taut right through release.
export class Bow {
  private grip = new T.Vector3();
  private nock = new T.Vector3();
  private end = new T.Vector3();
  private q = new T.Quaternion();
  private orientation = new T.Euler();
  private unit = new T.Vector3(1, 1, 1);
  pose(v: CharacterView, parts: Rig['parts'], plane?: T.Vector3, distance = 0) {
    const { bow, handL, handR, arrow } = parts;
    const p = clamp(v.animProgress, 0, 1);
    const loading = drawingBow(v);
    const firing = v.anim === 'bowRelease';
    const lift = loading ? smoothstep(0.1, 0.47, p) : firing ? 1 - p : 0;
    const pitch = Math.asin(clamp(v.aim?.y ?? 0, -0.59, 0.59)) * lift;
    const grip = this.grip.set(0, 0.069, 0).applyMatrix4(handL.matrixWorld);
    // Cant the bow about the grip and turn the recurved tips just enough to
    // separate the string from the limbs when viewed along the shot axis.
    const swept = v.anim === 'launched' || v.anim === 'knockdown' || v.anim === 'getUp' || v.anim === 'finished';
    // Carry the bow parallel to the floor while the archer is on his back.
    // Leave room for the recurved limb and upslope tip as the torso
    // unwinds to vertical during the last part of get-up.
    const clearance = 0.04 + (v.anim === 'getUp' ? 0.075 * smoothstep(0.48, 0.76, p) : 0);
    let roll = swept ? Math.acos(clamp((grip.y - clearance) / 0.71, 0, 1)) : -0.27 * lift;
    if (plane) {
      // Keep the grip fixed and limit the normal projection of both limbs.
      // Include the 0.76 m tips, 0.22 m recurve and grip thickness.
      // Build both strings from the corrected tips below.
      const available = grip.dot(plane) + distance - 0.034 - 0.22 * Math.abs(plane.z);
      const tilt = Math.atan2(plane.x, plane.y);
      const limit = Math.acos(clamp(available / (0.765 * Math.hypot(plane.x, plane.y)), 0, 1));
      roll = clamp(roll + tilt, limit, Math.PI - limit) - tilt;
    }
    bow.matrixWorld.makeRotationFromEuler(this.orientation.set(-pitch, 0.32 * lift, roll, 'XZY')).setPosition(grip);
    const drawn = loading ? smoothstep(0.19, 0.35, p) : firing ? 1 - smoothstep(0, 0.19, p) : 0;
    const nock = this.nock.set(0, 0.029, -0.195).applyMatrix4(bow.matrixWorld);
    this.end.set(0, 0.064, 0).applyMatrix4(handR.matrixWorld);
    nock.lerp(this.end, drawn);
    this.strings(parts, nock);
    if (loading && p > 0.19) {
      const delta = this.end.set(0, 0.043, 0).applyMatrix4(bow.matrixWorld).sub(nock);
      this.unit.z = 0.97;
      arrow.matrixWorld.compose(nock, this.q.setFromUnitVectors(forward, delta.normalize()), this.unit);
    } else arrow.matrixWorld.makeScale(0, 0, 0);
  }

  overCover(parts: Rig['parts'], rotation: T.Quaternion, tension: number, span: number) {
    const grip = this.grip.set(0, 0.069, 0).applyMatrix4(parts.handL.matrixWorld);
    const bow = parts.bow.matrixWorld.makeRotationFromQuaternion(rotation).setPosition(grip);
    const nock = this.nock.set(0, 0, -0.195).applyMatrix4(bow);
    this.end.set(0, 0.064, 0).applyMatrix4(parts.handR.matrixWorld);
    nock.lerp(this.end, tension);
    this.strings(parts, nock);
    // The costume arrow runs from 0 to 1 along local Z, with its origin at the string.
    if (span) parts.arrow.matrixWorld.copy(bow).setPosition(nock).scale(this.unit.set(1, 1, span));
    else parts.arrow.matrixWorld.makeScale(0, 0, 0);
  }

  private strings(parts: Rig['parts'], nock: T.Vector3) {
    for (let sign = -1; sign <= 1; sign += 2) {
      const delta = this.end
        .set(0, sign * 0.685, -0.194)
        .applyMatrix4(parts.bow.matrixWorld)
        .sub(nock);
      this.unit.z = delta.length();
      const socket = sign > 0 ? parts.topString : parts.bottomString;
      socket.matrixWorld.compose(nock, this.q.setFromUnitVectors(forward, delta.normalize()), this.unit);
    }
  }
}
