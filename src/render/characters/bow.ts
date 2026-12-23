import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CharacterView } from '../../core/contract';
import { clamp, smoothstep } from '../../core/math';
import type { Rig } from './pose';
import type { Contacts } from './contacts';

const forward = new T.Vector3(0, 0, 1);
const side = new T.Vector3(1, 0, 0);
const rest = 0.043; // arrow shelf above the grip
export const downClip = 0.55; // vertical component at full Bow_Aim_Down
const steepLimit = Math.sin(Math.PI / 3);
const highAnchor = 0.57; // switch from cheek to temple over 33–35 degrees
const gripOffset = 0.069;
const nockOffset = 0.064;

function braceWeight(p: number, firing: boolean) {
  return firing ? 1 - smoothstep(0.05, 0.9, p) : smoothstep(0.22, 0.58, p);
}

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
  private parent = new T.Quaternion();

  // Bow_Aim_Down runs out at 33°. Shift weight over the front foot,
  // preserving the authored ankle positions, and bend from the waist.
  highDraw(v: CharacterView, rig: Rig, spine: T.Object3D, ik: Contacts) {
    const { parts, scene } = rig;
    const down = Math.min(steepLimit, -v.aim!.y);
    const pitch = Math.asin(down);
    const p = clamp(v.animProgress, 0, 1);
    const firing = v.anim === 'bowRelease';
    const lift = firing ? 1 - p : smoothstep(0.1, 0.47, p);
    const weight = smoothstep(downClip, highAnchor, down) * braceWeight(p, firing);
    if (weight) {
      // The next pose resets scene.position before fitting contacts. Lower
      // the pelvis as it advances so the trailing heel stays in reach.
      const shift = this.end.set(-0.052, -0.062, 0.19).multiplyScalar(weight);
      scene.position.add(shift);
      scene.updateMatrixWorld(true);
      for (let i = 0; i < 2; i++) {
        const ankle = (i ? parts.footR : parts.footL).parent!;
        ik.solve(ankle, this.grip.setFromMatrixPosition(ankle.matrixWorld).sub(shift));
      }
    }
    spine.parent!.getWorldQuaternion(this.parent).invert();
    this.q.setFromAxisAngle(side, (pitch - Math.asin(downClip)) * lift + 0.105 * weight);
    this.q.premultiply(this.parent).multiply(this.parent.invert());
    spine.quaternion.premultiply(this.q);
    spine.updateMatrixWorld(true);
    if (!weight) return;

    // The arrow rests just above the grip on a canted limb. Put that shelf
    // on the shot line, then solve both wrists back from the palm sockets.
    const extra = down - highAnchor;
    this.nock.set(-0.244, 1.49 + 0.18 * extra, 0.287 + 0.24 * extra);
    this.orientation.set(pitch * lift, 0.32 * lift, -0.27 * lift, 'XZY');
    this.grip.set(0, -rest, 0).applyEuler(this.orientation).add(this.nock);
    this.grip.addScaledVector(this.end.set(0, -down, Math.cos(pitch)), 0.556);
    for (let i = 0; i < 2; i++) {
      const hand = i ? parts.handR : parts.handL;
      const palm = this.end.set(0, i ? nockOffset : gripOffset, 0).applyMatrix4(hand.matrixWorld);
      const wrist = (i ? this.nock : this.grip).sub(palm).multiplyScalar(weight);
      wrist.add(this.end.setFromMatrixPosition(hand.matrixWorld));
      ik.solve(hand, wrist);
    }
  }
  pose(v: CharacterView, parts: Rig['parts'], plane?: T.Vector3, distance = 0) {
    const { bow, handL, handR, arrow } = parts;
    const p = clamp(v.animProgress, 0, 1);
    const loading = drawingBow(v);
    const firing = v.anim === 'bowRelease';
    const lift = loading ? smoothstep(0.1, 0.47, p) : firing ? 1 - p : 0;
    const pitch = Math.asin(clamp(v.aim?.y ?? 0, -steepLimit, 0.59)) * lift;
    const grip = this.grip.set(0, gripOffset, 0).applyMatrix4(handL.matrixWorld);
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
    let tilt = -pitch;
    if ((loading || firing) && v.aim && -v.aim.y > downClip) {
      // Carry the lower limb outside the knee while nocking and lowering.
      // Its tangent must pass inside the .35 m setback or over the .70 m
      // sill. Allow 5 cm for the recurve, serving and ink hull.
      const brace = smoothstep(downClip, highAnchor, -v.aim.y);
      const corner = Math.atan2(grip.z - 0.3, grip.y - 0.75);
      // Once the wrists lift clear, follow only the launch direction.
      tilt += brace * (1 - smoothstep(0.8, 1, braceWeight(p, firing))) * Math.max(0, corner - tilt);
      // On a cold Bow_Notch the grip starts beside the hip, not out in
      // front as it does on a blended redraw. Carry the bow nearly flat
      // until the wrist passes the knees, then uncant before the sill.
      const hip = 1 - smoothstep(0.12, 0.33, grip.z);
      roll -= (0.85 + 0.5 * hip) * (1 - lift) * brace;
    }
    this.orientation.set(tilt, 0.32 * lift, roll, 'XZY');
    bow.matrixWorld.makeRotationFromEuler(this.orientation).setPosition(grip);
    const drawn = loading ? smoothstep(0.19, 0.35, p) : firing ? 1 - smoothstep(0, 0.19, p) : 0;
    const nock = this.nock.set(0, 0.029, -0.195).applyMatrix4(bow.matrixWorld);
    this.end.set(0, nockOffset, 0).applyMatrix4(handR.matrixWorld);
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
      const delta = this.end.set(0, rest, 0).applyMatrix4(bow.matrixWorld).sub(nock);
      this.unit.z = 0.97;
      arrow.matrixWorld.compose(nock, this.q.setFromUnitVectors(forward, delta.normalize()), this.unit);
    } else arrow.matrixWorld.makeScale(0, 0, 0);
  }
}
