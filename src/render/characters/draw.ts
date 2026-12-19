import * as T from 'three';
import { smoothstep } from '../../core/math';
import type { Contacts } from './contacts';
import type { Rig } from './pose';
import { masterBlade } from './disciplines';
import { masterPointZ } from './dimensions';

const gripScale = masterBlade / masterPointZ;
const forward = new T.Vector3(0, 0, 1);
const atBelt = new T.Vector3(0.327, 0, 0.098);
const trailing = new T.Vector3(0.25, -0.37, -1).normalize();
const resting = new T.Quaternion().setFromUnitVectors(forward, trailing);

// One continuous draw, not a slash. Work in metres: the master's armour
// grows, but the span between the guard and the point is still 92 cm.
export class TempleDraw {
  private axis = new T.Vector3();
  private point = new T.Vector3();
  private pole = new T.Vector3();
  private mouth = new T.Vector3();
  private rotation = new T.Quaternion();
  private roll = new T.Quaternion();
  private stored = new T.Quaternion();
  private belt = new T.Vector3();
  private inHand = false;
  private release = 1;

  // Both arms were already saved by the guard's normal pose pass. Refit
  // after the cylinder clamp so the hilt cannot separate from the fingers.
  pose(rig: Rig, ik: Contacts) {
    const p = rig.guard!.engage;
    const { handL, handR, sword } = rig.parts;
    const raise = smoothstep(0.21, 0.53, p);
    const pull = smoothstep(rig.guard!.pullStart, 0.66, p);
    const clear = smoothstep(0.68, 0.98, p);
    const settle = smoothstep(0.89, 1, p);
    // Tilt the seated sword out of the vertical salute. The hands travel
    // in opposite directions until the point is free. Only then roll the
    // blade out through +Z, square to the doors as they meet at 0.90 s.
    const pitch = -Math.PI / 2 + 1.035 * raise + 1.21 * clear - 0.095 * settle;
    const yaw = Math.PI / 2 - 2.79 * clear;
    const axis = this.axis.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    const x = -0.047 + 0.16 * raise - 0.78 * pull + 0.041 * clear;
    const y = 1.16 + 0.13 * raise + 0.37 * pull + 0.082 * clear - 0.047 * settle;
    const z = 0.305 + 0.11 * raise - 0.032 * pull - 0.112 * clear;
    ik.reachJoint(handR, this.point.set(x, y, z), false, this.pole.set(-1, -0.64, -0.24));
    const grip = this.point.setFromMatrixPosition(handR.matrixWorld).addScaledVector(axis, 0.04);
    grip.lerp(this.pole.set(0, 1.054, 0.337), 1 - smoothstep(0.21, 0.42, p));
    this.rotation.setFromUnitVectors(forward, axis).multiply(this.roll.setFromAxisAngle(forward, 1.57 - 1.19 * clear));
    sword.matrixWorld.compose(grip, this.rotation, this.pole.setScalar(gripScale * rig.scene.scale.y));
    this.mouth.copy(grip).addScaledVector(axis, 0.153 + 0.925 * pull);
    this.atHip(rig);
    this.withdraw(ik, handL, rig);
    this.inHand = true;
    this.release = 0;
    rig.parts.sash.matrixWorld.compose(this.mouth, this.stored, this.pole.setScalar(1));
  }

  private withdraw(ik: Contacts, handL: T.Object3D, rig: Rig) {
    const p = rig.guard!.engage;
    const axis = this.axis;
    // The scabbard pivots behind the left hip instead of following the edge
    // across the face. Keep its mouth below the withdrawing left hand.
    if (p >= 0.67) {
      this.mouth.set(0.3, 1.11, 0.38);
      axis.set(0.86, -0.51, 0).normalize();
    }
    const lower = smoothstep(0.67, 0.93, p);
    this.mouth.lerp(this.belt, lower);
    this.stored.setFromUnitVectors(forward, axis).slerp(resting, lower);
    const catchGrip = smoothstep(0.16, 0.37, p);
    this.point.copy(this.mouth).addScaledVector(axis, 0.054 * (1 - lower));
    this.point.lerp(this.pole.set(0.08, 1.24, 0.334), 1 - catchGrip);
    ik.reachJoint(handL, this.point, false, this.pole.set(1, -0.48, -0.27));
  }

  private atHip(rig: Rig) {
    const { hips } = rig.parts;
    this.belt.copy(atBelt).applyAxisAngle(this.pole.set(0, 1, 0), rig.scene.rotation.y);
    this.belt.add(this.point.setFromMatrixPosition(hips.matrixWorld));
    this.belt.y += 0.124;
  }

  dress(rig: Rig, dt: number) {
    const { salute } = rig.guard!;
    const { sash, sword } = rig.parts;
    this.atHip(rig);
    if (this.inHand) {
      // A hit can cancel the draw on any sample. Return the saya to the
      // belt while the normal guard transfers the last displayed weapon.
      this.release = Math.min(1, this.release + dt / 0.22);
      this.mouth.lerp(this.belt, this.release);
      this.stored.slerp(resting, this.release);
      if (this.release === 1) this.inHand = false;
    } else {
      this.mouth.copy(this.belt);
      this.stored.copy(resting);
      if (salute) {
        this.mouth.lerp(this.point.setFromMatrixPosition(sword.matrixWorld).add(this.pole.set(0, -0.153, 0)), salute);
        this.stored.slerp(this.rotation.setFromUnitVectors(forward, this.axis.set(0, -1, 0)), salute);
      }
    }
    sash.matrixWorld.compose(this.mouth, this.stored, this.pole.setScalar(1));
  }
}
