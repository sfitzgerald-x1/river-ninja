import * as T from 'three';
import type { AnimState, CharacterView } from '../../core/contract';
import { smoothstep } from '../../core/math';
import type { Rig } from './pose';
import type { Contacts } from './contacts';

function procedural(a: AnimState) {
  return a === 'sprintAttack' || a === 'slideAttack' || a === 'berserk';
}

// The mixer crossfades raw clips, before arm IK. Keep a second, short
// envelope for the *displayed* spine subtree only. Never replay a hip or
// leg transform over the world-space toe solver.
export class UpperBlend {
  private joints: { bone: T.Bone; start: T.Quaternion; raw: T.Quaternion }[] = [];
  private last?: AnimState;
  private progress = 1;
  private step = 1;
  private parent = new T.Quaternion();
  private parentInverse = new T.Matrix4();
  private spineFrame = new T.Matrix4();
  private spineOrigin = new T.Vector3();
  private spineRest = new T.Vector3();
  private applied = false;
  private start = new T.Quaternion();
  private startSize = new T.Vector3();
  private startOffset = new T.Vector3();
  private q = new T.Quaternion();
  private offset = new T.Vector3();
  private scale = new T.Vector3();
  private hand = new T.Vector3();
  private left = new T.Vector3();
  private right = new T.Vector3();
  private goalL = new T.Vector3();
  private goalR = new T.Vector3();

  constructor(private spine: T.Object3D) {
    spine.traverse((bone) => {
      if (bone instanceof T.Bone) this.joints.push({ bone, start: new T.Quaternion(), raw: new T.Quaternion() });
    });
  }

  // Snapshot before Contacts.restore, including interrupted blends. Return
  // the destination rotations first so the mixer's rest caches stay clean.
  begin(v: CharacterView, rig: Rig, dt: number) {
    const entering = v.anim !== this.last;
    if (entering) {
      const blend = this.last && (this.applied || procedural(this.last) || procedural(v.anim));
      this.progress = blend ? 0 : 1;
      if (blend) {
        this.spineFrame.copy(this.spine.matrixWorld);
        for (const j of this.joints) {
          if (j.bone === this.spine) {
            this.spineFrame.decompose(this.spineOrigin, j.start, this.scale);
            j.start.normalize();
          } else j.start.copy(j.bone.quaternion);
        }
        this.left.setFromMatrixPosition(rig.parts.handL.matrixWorld);
        this.right.setFromMatrixPosition(rig.parts.handR.matrixWorld);
        this.weapon(rig, this.startOffset, this.start, this.startSize);
      }
      this.last = v.anim;
    }
    if (this.applied) {
      this.spine.position.copy(this.spineRest);
      for (const j of this.joints) j.bone.quaternion.copy(j.raw);
      this.applied = false;
    }
    if (this.progress >= 1) return;
    // dt on entry belongs to the previous pose. At 15 Hz it can consume
    // the entire draw before the first attack sample is even displayed.
    if (entering) {
      this.step = 0;
      return;
    }
    const duration = v.anim === 'slideAttack' ? 0.047 : v.anim === 'sprintAttack' ? 0.063 : 0.09;
    const before = smoothstep(0, 1, this.progress);
    this.progress = Math.min(1, this.progress + dt / duration);
    // Consume the remaining angle incrementally. A rotating elbow can cross
    // 180 degrees from its first sample halfway through a cancelled slash;
    // slerping from that fixed sample would suddenly reverse the entire arc.
    this.step = (smoothstep(0, 1, this.progress) - before) / Math.max(1e-9, 1 - before);
  }

  private weapon(rig: Rig, offset: T.Vector3, rotation: T.Quaternion, scale: T.Vector3) {
    const { sword, handR } = rig.parts;
    if (sword.matrixWorld.elements[0] || sword.matrixWorld.elements[1] || sword.matrixWorld.elements[2]) {
      sword.matrixWorld.decompose(offset, rotation, scale);
      offset.sub(this.hand.setFromMatrixPosition(handR.matrixWorld));
    } else {
      offset.setScalar(0);
      scale.setScalar(0);
    }
  }

  finish(rig: Rig, ik: Contacts) {
    if (this.progress >= 1) {
      // A hidden blade still has a grip. Do not teleport its origin between
      // the hand and the centre of the capsule as the draw begins or ends.
      const m = rig.parts.sword.matrixWorld;
      if (!(m.elements[0] || m.elements[1] || m.elements[2])) m.copyPosition(rig.parts.handR.matrixWorld);
      return;
    }
    const t = smoothstep(0, 1, this.progress);
    this.weapon(rig, this.offset, this.q, this.scale);
    this.goalL.setFromMatrixPosition(rig.parts.handL.matrixWorld).lerp(this.left, 1 - t);
    this.goalR.setFromMatrixPosition(rig.parts.handR.matrixWorld).lerp(this.right, 1 - t);
    // A new leg clip may already have moved the hips beyond arm reach.
    // Carry the shoulder frame with the wrists, never rewind the pelvis.
    const parent = this.spine.parent!;
    parent.getWorldQuaternion(this.parent);
    this.spineRest.copy(this.spine.position);
    this.spine.position
      .copy(this.spineOrigin)
      .applyMatrix4(this.parentInverse.copy(parent.matrixWorld).invert())
      .lerp(this.spineRest, t);
    for (const j of this.joints) {
      const q = j.bone.quaternion;
      j.raw.copy(q);
      if (j.bone === this.spine) q.premultiply(this.parent);
      q.slerp(j.start, 1 - this.step);
      j.start.copy(q);
      if (j.bone === this.spine) q.premultiply(this.parent.invert());
    }
    this.applied = true;
    if (t === 0) {
      // A compressed slide can include shear, lost in decomposition.
      this.spine.matrixWorld.copy(this.spineFrame);
      for (const child of this.spine.children) child.updateMatrixWorld(true);
    } else {
      this.spine.updateMatrixWorld(true);
      ik.reachJoint(rig.parts.handL, this.goalL);
      ik.reachJoint(rig.parts.handR, this.goalR);
    }
    // Interpolate the grip offset, not the tip's world position: even an
    // interrupted draw or sheathe must follow the final blended hand.
    if (!this.scale.x) this.q.copy(this.start);
    else if (this.startSize.x) {
      this.q.slerp(this.start, 1 - this.step);
      this.start.copy(this.q);
    }
    this.offset.lerp(this.startOffset, 1 - t).add(this.hand.setFromMatrixPosition(rig.parts.handR.matrixWorld));
    rig.parts.sword.matrixWorld.compose(this.offset, this.q, this.scale.lerp(this.startSize, 1 - t));
  }
}
