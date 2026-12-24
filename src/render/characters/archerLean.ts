import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import { smoothstep, type Vec3 } from '../../core/math';
import type { Bow } from './bow';
import type { Contacts } from './contacts';
import type { Rig } from './pose';

export function leanTarget(v: CharacterView & { leanOverBow?: Vec3 }) {
  return v.ninjaClass === 'archer' && (v.anim === 'bowDraw' || v.anim === 'bowRelease') && v.aim
    ? v.leanOverBow : undefined;
}

const up = new T.Vector3(0, 1, 0);
const across = new T.Vector3(1, 0, 0);

/** All targets are in the wall frame. Only the head and equipment follow shot yaw. */
export class ArcherLean {
  private saved;
  private active = false;
  private aim = new T.Vector3();
  private grip = new T.Vector3();
  private nock = new T.Vector3();
  private goal = new T.Vector3();
  private pole = new T.Vector3();
  private delta = new T.Vector3();
  private axis = new T.Vector3();
  private rotation = new T.Quaternion();
  private parent = new T.Quaternion();
  private bowRotation = new T.Quaternion();
  private angles = new T.Euler();

  constructor(private nodes: Record<string, T.Object3D>) {
    // Contacts restores limb rotations. Also undo the hinge, shoulder reach and
    // any extra arm length before the mixer takes its next crossfade snapshot.
    this.saved = [
      nodes.pelvis, nodes.spine_01, nodes.spine_02, nodes.spine_03, nodes.neck_01, nodes.Head,
      nodes.clavicle_l, nodes.clavicle_r, nodes.lowerarm_l, nodes.lowerarm_r, nodes.hand_l, nodes.hand_r,
    ].map(bone => ({ bone, pos: new T.Vector3(), q: new T.Quaternion() }));
  }

  restore() {
    if (!this.active) return;
    for (let i = 0; i < this.saved.length; i++) {
      const { bone, pos, q } = this.saved[i];
      bone.position.copy(pos);
      bone.quaternion.copy(q);
    }
    this.active = false;
  }

  pose(v: CharacterView, muzzle: Vec3, rig: Rig, contacts: Contacts, bow: Bow) {
    for (let i = 0; i < this.saved.length; i++) {
      const { bone, pos, q } = this.saved[i];
      pos.copy(bone.position);
      q.copy(bone.quaternion);
    }
    this.active = true;
    const draw = v.anim === 'bowDraw';
    const p = v.animProgress;
    const t = draw ? Math.min(1, 3 * p) : 1 - p;
    const hinge = smoothstep(0, 1, t);
    const lift = smoothstep(0, 0.48, t);
    const reach = smoothstep(0.32, 1, t);
    const seat = smoothstep(0.05, 0.65, t);
    const aim = this.aim.copy(v.aim!).applyAxisAngle(up, -v.yaw).normalize();
    const yaw = Math.atan2(aim.x, aim.z);
    const pitch = Math.atan2(-aim.y, Math.hypot(aim.x, aim.z));
    const { handL, handR, footL, footR } = rig.parts;

    // Roll behind cover first. Once horizontal the recurves point up and
    // back, even on a cross-wall shot. Reverse the same path after firing.
    const turn = smoothstep(0.32, 0.68, t);
    const cant = -Math.PI / 2 * smoothstep(0, 0.36, t) + 0.18 * reach;
    this.bowRotation.setFromEuler(this.angles.set(turn * pitch, turn * yaw, cant, 'YXZ'));
    const grip = this.grip.set(0, 0.069, 0).applyMatrix4(handL.matrixWorld);
    grip.lerp(this.goal.set(0.13, 1.30, 0.29), lift);
    const tip = this.goal.subVectors(muzzle, v.pos).applyAxisAngle(up, -v.yaw);
    const overhang = 0.12;
    grip.lerp(tip.addScaledVector(aim, -overhang), reach);
    // Shorten the nocked span on a plunging shot rather than pulling
    // the draw hand impossibly far overhead. Keep the tip at the muzzle.
    const span = 0.78 - 0.15 * smoothstep(0.5, 1.5, pitch) - 0.11 * smoothstep(0.45, 0.75, -aim.x);
    const pull = 0.22 + (span - overhang - 0.22) * smoothstep(.68, 1, t);
    const nock = this.nock.set(0, 0.064, 0).applyMatrix4(handR.matrixWorld);
    // On release the draw hand falls back to the collar, not down the arrow shaft.
    if (draw) {
      nock.lerp(this.goal.set(0, 0, -pull).applyQuaternion(this.bowRotation).add(grip), seat);
    } else {
      const rest = this.delta.copy(nock);
      nock.copy(tip).addScaledVector(aim, overhang - span);
      nock.lerp(this.goal.set(-0.30, 1.32, .24), smoothstep(0, .60, p));
      nock.lerp(rest, smoothstep(.40, 1, p));
    }

    const { pelvis, spine_01, spine_02, spine_03, neck_01, Head } = this.nodes;
    // UAL root rotates -90 degrees about X. Pelvis local Z is height.
    // Keep the hips back from the wall and raise the drawing shoulder
    // slightly for plunging shots. Bank away from the shaft at the cheek.
    const steep = smoothstep(0.6, 1.5, pitch);
    const scale = rig.scene.scale.y;
    pelvis.position.lerp(this.goal.set(0.06, -0.03, 0.76).divideScalar(scale), hinge);
    pelvis.quaternion.slerp(this.rotation.setFromAxisAngle(across, Math.PI / 2 + 0.46), hinge);
    // When she fires across her lead shoulder, dip under the crossing string.
    const cross = smoothstep(0, .34, -aim.x) * (1 - steep);
    const bank = -0.30 + 0.25 * aim.x + .76 * cross;
    spine_01.quaternion.slerp(this.rotation.setFromEuler(this.angles.set(0.31 - 0.13 * steep, 0, bank)), hinge);
    spine_02.quaternion.slerp(this.rotation.identity(), hinge);
    spine_03.quaternion.slerp(this.rotation.identity(), hinge);
    neck_01.quaternion.slerp(this.rotation.setFromAxisAngle(across, -0.12), hinge);
    pelvis.updateMatrixWorld(true);
    // The hood socket is pitched back by 0.155 rad relative to Head.
    neck_01.getWorldQuaternion(this.parent).invert();
    // Leave the brim above the sightline to her target, even at a vertical drop.
    const sight = 0.1 + 0.49 * pitch;
    this.rotation.setFromEuler(this.angles.set(sight, yaw * (1 - steep * .73), 0, 'YXZ')).premultiply(this.parent);
    Head.quaternion.slerp(this.rotation, hinge);
    Head.updateMatrixWorld(true);

    this.plant(footL.parent!, 1, hinge, contacts);
    this.plant(footR.parent!, -1, hinge, contacts);
    this.arm(handL, grip, 1, lift, contacts);
    this.arm(handR, nock, -1, lift, contacts);
    // Updating the pelvis and wrists refreshed these hidden sockets too.
    rig.parts.sash.matrixWorld.makeScale(0, 0, 0);
    rig.parts.sword.matrixWorld.makeScale(0, 0, 0);
    // While she seats the shaft, keep the point just beyond the grip. Projecting
    // the full drawn length here would dip the tip through the top rail.
    const shaft = draw && p >= 0.26 ? pull + overhang : 0;
    bow.overCover(rig.parts, this.bowRotation, draw ? seat : 1 - smoothstep(0, 0.19, p), shaft);
  }

  private plant(ankle: T.Object3D, side: number, weight: number, contacts: Contacts) {
    // Pitched ankle +Y points along the shoe. Splay the rear toes and
    // fold the front knee out to the side, clear of the near wall face.
    // Keep the ankle anchors of Idle_Loop at time zero throughout the shot.
    const front = side > 0;
    this.rotation.setFromEuler(this.angles.set(2.106, front ? -0.1 : -0.76, 0, 'YXZ'));
    this.goal.set(front ? 0.176 : -0.146, 0.093, front ? 0.114 : -0.241);
    this.pole.set(front ? 1.5 * weight : -1.5, 0, 1 - 0.35 * weight);
    contacts.solve(ankle, this.goal, false, this.pole, this.rotation);
  }

  private arm(hand: T.Object3D, target: T.Vector3, side: number, weight: number, contacts: Contacts) {
    const lower = hand.parent!, upper = lower.parent!, clavicle = upper.parent!;
    // Protract the collarbone towards the contact, retaining shoulder width.
    const delta = this.delta.copy(target).sub(this.goal.setFromMatrixPosition(clavicle.matrixWorld));
    const extension = smoothstep(0.35, 0.77, delta.length());
    delta.normalize().multiplyScalar(extension);
    delta.x += side * (1 - 0.58 * extension);
    delta.z -= 0.55 * (1 - extension);
    delta.applyQuaternion(clavicle.parent!.getWorldQuaternion(this.parent).invert()).normalize();
    this.axis.copy(upper.position).applyQuaternion(clavicle.quaternion).normalize();
    this.rotation.setFromUnitVectors(this.axis, delta).multiply(clavicle.quaternion);
    clavicle.quaternion.slerp(this.rotation, weight);
    clavicle.updateMatrixWorld(true);

    const shoulder = this.goal.setFromMatrixPosition(upper.matrixWorld);
    delta.subVectors(target, shoulder).normalize();
    const q = hand.getWorldQuaternion(this.parent);
    this.axis.copy(up).applyQuaternion(q);
    this.rotation.setFromUnitVectors(this.axis, delta).multiply(q);
    q.slerp(this.rotation, weight);
    const palm = side > 0 ? 0.069 : 0.064;
    const scale = this.axis.setFromMatrixColumn(hand.matrixWorld, 1).length();
    const wrist = this.pole.copy(target).addScaledVector(this.axis.copy(up).applyQuaternion(q), -palm * scale);
    // The fixed projectile origin can exceed anatomical reach, especially
    // shooting vertically. Share only the excess over both links, leaving
    // the palm, string and arrow at their true dimensions.
    const length = scale * (lower.position.length() + hand.position.length());
    const stretch = (wrist.distanceTo(shoulder) + 0.002) / length;
    if (stretch > 1) {
      lower.position.multiplyScalar(stretch);
      hand.position.multiplyScalar(stretch);
      lower.updateMatrixWorld(true);
    }
    const elbow = this.axis.set(side, side > 0 ? 0.18 : 0.42, -0.55);
    if (weight < 1) {
      this.delta.setFromMatrixPosition(lower.matrixWorld).sub(shoulder).normalize();
      elbow.lerp(this.delta, 1 - weight);
    }
    contacts.solve(hand, wrist, false, elbow, q);
  }
}
