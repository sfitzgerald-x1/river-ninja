import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import { smoothstep } from '../../core/math';
import type { Contacts } from './contacts';
import type { Rig } from './pose';
import { masterPointZ } from './dimensions';
import { detach } from './fracture';

// Metres in the actor frame. The two arms share ONE rigid handle; swing
// bearing and pitch, not a linear path through the middle of the kabuto.
//                         x, y, z, bearing, pitch, waist turn, lean
const high = [-0.29, 1.89, 0.57, -1.76, 0.99, -0.52, -0.1];
const low = [0.305, 1.13, 0.52, 1.24, -0.58, 0.64, 0.13];
const lifted = [-0.32, 1.78, 0.58, -1.24, 0.71, -0.54, -0.06];
const sweep = [-0.39, 1.4, 0.47, -1.66, 0.04, -0.73, 0];
const across = [0.36, 1.34, 0.56, 1.29, -0.1, 0.74, 0.12];
const length = 0.975 * 0.552 * masterPointZ;
// These are crossings, not holds. The blade enters the wedge on a
// different bearing and plane on each beat of the chain.
const down = [-0.032, 1.335, 0.985, -0.12, -0.21, 0.01, 0.375];
const upCut = [0.04, 1.415, 0.97, 0.14, 0.053, 0.09, 0.02];
const flat = [0.02, 1.36, 0.964, 0.115, -0.04, 0.08, 0.06];
const step = [-0.03, 1.41, 0.63, -0.11, -0.135, 0.14, 0.19];
const dash = [-0.29, 1.39, 0.49, -1.24, 0.36, -0.34, 0];
const brace = [-0.23, 1.22, 0.415, -0.45, 0.22, -0.38, 0.07];
// The moving capsule only has 70 cm lead plus its 1 m end cap.
const drive = [0, 1.24, 1.7 - length, 0, 0, 0.32, 0.38];
const gather = [-0.211, 1.3, 0.43, -1.09, -0.63, -0.48, 0.14];
const lift = [0, 2.6 - length * Math.sin(1.09), 0.55, 0, 1.09, 0.2, -0.11];
const overhead = [0.12, 1.84, 0.56, 0.94, 1.47, 0.43, -0.18];
const clasp = [-0.14, 1.16, 0.56, -0.75, -0.15, 0, 0];
const kneeling = [-0.18, 0.46, 0.69, -1.31, -0.27, 0, 0];
const roar = [-0.11, 1.47, 0.64, -1.47, 0.52, 0, 0];
const up = new T.Vector3(0, 1, 0);
const forward = new T.Vector3(0, 0, 1);

// Brief acceleration, steady travel, brief brake. A cubic across the
// entire arc would peak at 1.5x and snap through the fastest samples.
function travel(t: number) {
  const u = Math.min(1, Math.max(0, t));
  if (u < 0.15) return (u * u) / 0.255;
  if (u > 0.85) return 1 - (1 - u) ** 2 / 0.255;
  return (u - 0.075) / 0.85;
}

export class TempleCuts {
  active = false;
  private key = down.slice();
  private portal = false;
  private tail = false;
  private dashing = false;
  private landing = false;
  private clasping = false;
  private breaking = false;
  private heldGrip = false;
  private caught?: {
    root: T.Vector3;
    waist: T.Quaternion;
    spine: T.Quaternion;
    head: T.Quaternion;
    left: T.Vector3;
    right: T.Vector3;
    wristL: T.Quaternion;
    wristR: T.Quaternion;
  };

  // Sample the compressing torso and both bend planes before the old cut
  // is restored. A wrist alone cannot reconstruct the outgoing elbow.
  catchTransfer(v: CharacterView, rig: Rig, spine: T.Object3D, head: T.Object3D) {
    const kneel = v.anim === 'stagger' && !this.breaking && rig.guard!.kneelProgress < 1;
    const drawing = this.clasping && (v.anim === 'windup' || v.footwork === 'dashTell' || v.anim === 'shadowStep');
    if (!kneel && !drawing) return;
    this.inverse.copy(rig.scene.matrixWorld).invert();
    this.caught = {
      wristL: new T.Quaternion()
        .setFromRotationMatrix(this.blade.multiplyMatrices(this.inverse, rig.parts.handL.matrixWorld))
        .normalize(),
      wristR: new T.Quaternion()
        .setFromRotationMatrix(this.blade.multiplyMatrices(this.inverse, rig.parts.handR.matrixWorld))
        .normalize(),
      root: rig.scene.position.clone(),
      waist: rig.scene.quaternion.clone(),
      spine: spine.quaternion.clone(),
      head: head.quaternion.clone(),
      left: new T.Vector3().setFromMatrixPosition(rig.parts.handL.parent!.matrixWorld),
      right: new T.Vector3().setFromMatrixPosition(rig.parts.handR.parent!.matrixWorld),
    };
    this.tail = this.portal = false;
  }
  private fromTurn = 0;
  private fromLean = 0;
  private blend = 1;
  private from = new T.Vector3();
  private fromR = new T.Vector3();
  private fromL = new T.Vector3();
  private fromQ = new T.Quaternion();
  private point = new T.Vector3();
  private pole = new T.Vector3();
  private direction = new T.Vector3();
  private q = new T.Quaternion();
  private inverse = new T.Matrix4();
  private blade = new T.Matrix4();
  private wrist = new T.Vector3();
  private palm = new T.Vector3();
  private savedPole = new T.Vector3();

  private mix(a: number[], b: number[], t: number) {
    for (let i = 0; i < a.length; i++) this.key[i] = a[i] + t * (b[i] - a[i]);
  }

  // Signed time from the hit: accelerate into the contact, brake only
  // after it. Only depth eases to rest at maximum arm extension.
  private cut(hit: number[], end: number[], time: number) {
    const t = Math.min(1, Math.abs(time));
    this.mix(hit, end, t * (2 - t));
    this.key[2] = hit[2] + (end[2] - hit[2]) * smoothstep(0, 1, t);
  }

  // The emitter resets progress on each hit and resets the index again
  // during the last follow-through. Don't fire a phantom fourth cut.
  private sample(v: CharacterView, rising: boolean) {
    const a = v.anim,
      p = v.animProgress;
    if (a !== 'attack') {
      this.portal = a === 'shadowStep' || a === 'portal';
      this.tail = false;
    }
    if (v.footwork === 'dashTell' || v.footwork === 'dashIn')
      this.mix(brace, dash, v.footwork === 'dashIn' ? smoothstep(0, 1, v.footworkT ?? 0) : 0);
    else if (this.portal && a !== 'attack') this.cut(step, sweep, v.telegraph === 'leap' ? (p - 1) / 0.4 : -1);
    else if (a === 'rush' || (a === 'windup' && v.telegraph === 'rush'))
      this.mix(brace, drive, a === 'rush' ? 1 : smoothstep(0.55, 0.96, p));
    else if (a === 'windup' && v.telegraph === 'slash') {
      if (rising) this.mix(gather, lift, travel((p - 0.4) / 0.6));
      else this.cut(down, high, (p - 1) / 0.51);
    } else if (a === 'attack') {
      if (this.landing) this.mix(down, low, 1);
      else if (rising) this.mix(lift, overhead, smoothstep(0, 0.12, v.animTime));
      else if (v.comboIndex === 2) {
        this.tail = true;
        this.cut(flat, across, p);
      } else if (v.comboIndex === 1) {
        if (p < 0.34) this.cut(upCut, lifted, p / 0.334);
        else if (p < 0.71) this.mix(lifted, sweep, smoothstep(0.34, 0.61, p));
        else this.cut(flat, sweep, (p - 1) / 0.28);
      } else if (v.telegraph === 'slash') {
        if (p < 0.5) this.cut(down, low, p / 0.5);
        else this.cut(upCut, low, (p - 1) / 0.45);
      } else if (this.tail) this.mix(across, across, 1);
      else this.cut(this.portal ? step : down, this.portal ? across : low, v.animTime / 0.18);
    } else return false;
    return true;
  }

  body(v: CharacterView, rig: Rig, spine: T.Object3D, head: T.Object3D, rising: boolean, contact: boolean) {
    // A truncated dash can publish a non-damaging attack tail without
    // the usual intervening slash tell. Preserve its last airborne sample.
    if (v.anim !== 'attack' || contact) this.landing = false;
    else if (this.dashing) this.landing = true;
    const progress = rig.guard!.kneelProgress;
    const kneel = v.anim === 'stagger' && progress >= 0 && progress < 1;
    this.breaking = kneel;
    const roaring = v.anim === 'alerted' && !!v.armourCracked;
    const clasping = kneel || roaring || (!!v.armourCracked && rig.guard!.guarding && !v.footwork);
    const was = this.active && clasping === this.clasping && !(this.dashing && (v.anim === 'windup' || this.landing));
    this.clasping = clasping;
    if (!was) {
      // Already in a two-handed cut? Rotate its rigid grip with the hilt;
      // interpolating wrist offsets separately would slip off the handle.
      this.heldGrip = !!v.armourCracked && this.active && this.blend === 1;
      this.fromTurn = this.active ? this.key[5] : 0;
      this.fromLean = this.active ? this.key[6] : 0;
    }
    this.dashing = v.footwork === 'dashTell' || v.footwork === 'dashIn';
    if (v.height <= 2) {
      this.active = false;
      return;
    }
    this.active = clasping || this.sample(v, rising);
    if (kneel) this.mix(clasp, kneeling, smoothstep(0.018, 0.28, progress) * (1 - smoothstep(0.72, 1, progress)));
    else if (roaring) {
      const lift = smoothstep(0.09, 0.47, v.animProgress) * (1 - smoothstep(0.64, 1, v.animProgress));
      this.mix(clasp, roar, lift);
      spine.rotateX(-0.32 * lift);
      head.rotateX(-0.27 * lift);
      rig.scene.updateMatrixWorld(true);
    } else if (clasping) this.mix(clasp, kneeling, rig.guard!.broken);
    if (!this.active) {
      this.caught = undefined;
      if (v.anim !== 'recover') this.key[5] = this.key[6] = 0;
      else this.turn(rig, spine, head, this.key[5], this.key[6], 1 - smoothstep(0, 0.22, v.animTime));
      return;
    }
    if (!was) this.blend = rig.guard!.startCut(this.from, this.fromQ, this.fromR, this.fromL) ? 0 : 1;
    if (this.blend < 1) {
      const t = v.footwork === 'dashTell' ? (v.footworkT ?? 0) : v.animProgress;
      // Close the free hand by the shatter cue. A cut is already held
      // and can take slightly longer to carry its momentum into the bow.
      const close = this.heldGrip ? 0.24 : detach;
      this.blend = clasping
        ? Math.max(this.blend, travel(kneel ? rig.guard!.fractureTime / close : v.animTime / 0.26))
        : this.landing
          ? travel(v.animTime / 0.21)
          : v.anim === 'attack' || v.anim === 'rush' || v.footwork === 'dashIn'
            ? 1
            : Math.max(
                this.blend,
                travel(t / (this.dashing || this.portal ? 0.89 : rising || v.telegraph === 'rush' ? 0.43 : 0.51)),
              );
    }
    if (this.blend === 1) this.caught = undefined;
    const turn = this.key[5] * this.blend + this.fromTurn * (1 - this.blend),
      lean = this.key[6] * this.blend + this.fromLean * (1 - this.blend);
    this.turn(rig, spine, head, turn, lean, 1);
    if (this.caught && this.blend < 1) {
      const hold = 1 - this.blend;
      rig.scene.position.lerp(this.caught.root, hold);
      rig.scene.quaternion.slerp(this.caught.waist, hold);
      spine.quaternion.slerp(this.caught.spine, hold);
      head.quaternion.slerp(this.caught.head, hold);
      rig.scene.updateMatrixWorld(true);
    }
  }
  private turn(rig: Rig, spine: T.Object3D, head: T.Object3D, turn: number, lean: number, amount: number) {
    turn *= amount;
    lean *= amount;
    if (!turn && !lean) return;
    // Wind the waist against the support and drive the shoulders through.
    // Counter-turn at the neck to keep his eyes on the player.
    rig.scene.rotation.y += 0.32 * turn;
    spine.rotateY(0.68 * turn);
    spine.rotateX(lean);
    head.rotateX(-0.8 * lean);
    head.rotateY(-0.84 * turn);
    rig.scene.updateMatrixWorld(true);
  }

  weapon(steel: T.Matrix4, scale: number) {
    const [x, y, z, yaw, pitch] = this.key;
    const h = Math.cos(pitch);
    this.q.setFromUnitVectors(forward, this.direction.set(h * Math.sin(yaw), Math.sin(pitch), h * Math.cos(yaw)));
    this.point.set(x, y, z);
    if (this.blend < 1) {
      this.q.slerp(this.fromQ, 1 - this.blend);
      this.point.lerp(this.from, 1 - this.blend);
    }
    steel.compose(this.point, this.q, this.pole.setScalar(scale * 0.552));
  }

  // Contact fitting may have turned the blade. Project the shared hilt
  // into both arms' reach BEFORE solving either arm or emitting the ink.
  // Use clavicle space: under the armour scale a reach sphere in actor
  // space would still leave the wrist short on diagonals.
  bind(rig: Rig, ik: Contacts) {
    const { sword, handL, handR } = rig.parts;
    this.blade.copy(sword.matrixWorld);
    this.direction.setFromMatrixColumn(this.blade, 2).normalize();
    this.point.setFromMatrixPosition(this.blade);
    for (let pass = 0; pass < 3; pass++) {
      let changed = false;
      for (let side = -1; side <= 1; side += 2) {
        const hand = side < 0 ? handR : handL;
        const lower = hand.parent!,
          upper = lower.parent!;
        this.target(hand, side);
        const reach = lower.position.length() + hand.position.length() - 0.002;
        const delta = this.wrist.sub(upper.position);
        if (delta.lengthSq() <= reach * reach) continue;
        const excess = delta.multiplyScalar(reach / delta.length() - 1);
        this.pole
          .copy(excess)
          .applyMatrix4(upper.parent!.matrixWorld)
          .sub(this.palm.setFromMatrixPosition(upper.parent!.matrixWorld));
        this.point.add(this.pole);
        changed = true;
      }
      if (!changed) break;
    }
    for (let side = -1; side <= 1; side += 2) {
      const hand = side < 0 ? handR : handL;
      const lower = hand.parent!,
        upper = lower.parent!;
      this.target(hand, side);
      this.pole.set(side, -0.43, -0.34).transformDirection(this.inverse).add(upper.position);
      if (this.caught && this.blend < 1) {
        this.savedPole.copy(side < 0 ? this.caught.right : this.caught.left);
        this.pole.lerp(this.savedPole.applyMatrix4(this.inverse), 1 - this.blend);
      }
      ik.solveLocal(hand, this.wrist, this.pole);
      // Aim the palm in the actual forearm frame. Never translate a hand
      // independently of the wrist socket, even at full extension.
      this.palm.transformDirection(this.inverse.copy(lower.matrixWorld).invert());
      hand.quaternion.setFromUnitVectors(up, this.palm);
      if (this.caught && !this.heldGrip && this.blend < 1) {
        // Bring the open hand round in avatar space. Keep the wrist on
        // its socket while the elbow changes its bend plane.
        this.inverse.copy(rig.scene.matrixWorld).invert().multiply(lower.matrixWorld);
        this.q
          .setFromRotationMatrix(this.inverse)
          .normalize()
          .invert()
          .multiply(side < 0 ? this.caught.wristR : this.caught.wristL);
        hand.quaternion.slerp(this.q, 1 - this.blend);
      }
      hand.updateMatrixWorld(true);
      // The old guard compressed the elbow and fist independently to
      // the body cylinder. Ease that compression out, keeping the wrist
      // fixed: the elbow offset falls linearly to zero along the forearm.
      if (this.caught && this.blend < 0.5) {
        const offset = this.savedPole
          .setFromMatrixPosition(lower.matrixWorld)
          .sub(side < 0 ? this.caught.right : this.caught.left)
          .multiplyScalar(1 - smoothstep(0, 0.5, this.blend));
        const axis = this.pole.copy(hand.position).divideScalar(hand.position.lengthSq());
        const m = lower.matrixWorld.elements;
        for (let i = 0; i < 3; i++) {
          const d = offset.getComponent(i);
          m[12 + i] -= d;
          m[i] += d * axis.x;
          m[4 + i] += d * axis.y;
          m[8 + i] += d * axis.z;
        }
      }
    }
    sword.matrixWorld.copy(this.blade).setPosition(this.point);
  }

  private target(hand: T.Object3D, side: number) {
    this.inverse.copy(hand.parent!.parent!.parent!.matrixWorld).invert();
    this.palm.set(-side, 0, 1.45).normalize();
    this.wrist
      .copy(this.point)
      .addScaledVector(this.direction, side < 0 ? 0.05 : -0.104)
      .addScaledVector(this.palm, -0.09);
    if (!this.heldGrip && this.blend < 1) {
      // The hilt itself is already travelling from `from`. Blend only
      // the offset so the wrist does not lag then slingshot into place.
      this.wrist.sub(this.point).multiplyScalar(this.blend).add(this.point);
      this.wrist.addScaledVector(this.pole.copy(side < 0 ? this.fromR : this.fromL).sub(this.from), 1 - this.blend);
    }
    this.wrist.applyMatrix4(this.inverse);
  }
}
