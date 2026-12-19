import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import { smoothstep } from '../../core/math';
import type { Contacts } from './contacts';
import type { Rig } from './pose';
import { masterPointZ } from './dimensions';

// Metres in the actor frame. The two arms share ONE rigid handle; swing
// bearing and pitch, not a linear path through the middle of the kabuto.
//                         x, y, z, bearing, pitch, waist turn, lean
const high = [-0.32, 1.96, 0.625, -1.81, 0.99, -0.52, -0.13];
const low = [0.34, 1.13, 0.52, 1.32, -0.58, 0.64, 0.13];
const lifted = [-0.32, 1.78, 0.58, -1.24, 0.71, -0.54, -0.06];
const sweep = [-0.39, 1.4, 0.47, -1.66, 0.04, -0.73, 0];
const across = [0.4, 1.34, 0.56, 1.42, -0.1, 0.74, 0.12];
const length = 0.975 * 0.552 * masterPointZ;
const meeting = [0, 1.4, 0.968, 0, -Math.asin(0.16 / length), 0.1, 0];
const step = [0, 1.41, 0.78, 0, -Math.asin(0.17 / length), 0.14, 0.19];
const dash = [-0.29, 1.39, 0.49, -1.24, 0.36, -0.34, 0];
const brace = [-0.23, 1.22, 0.415, -0.45, 0.22, -0.38, 0.07];
// The moving capsule only has 70 cm lead plus its 1 m end cap.
const drive = [0, 1.24, 1.7 - length, 0, 0, 0.32, 0.38];
const gather = [-0.211, 1.3, 0.43, -1.09, -0.63, -0.48, 0.14];
const lift = [0, 2.6 - length * Math.sin(1.09), 0.55, 0, 1.09, 0.2, -0.11];
const overhead = [0.12, 1.84, 0.56, 0.94, 1.47, 0.43, -0.18];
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
  private key = meeting.slice();
  private portal = false;
  private tail = false;
  private dashing = false;
  private landing = false;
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
  private orient = new T.Quaternion();
  private blade = new T.Matrix4();
  private ink = new T.Matrix4();

  private mix(a: number[], b: number[], t: number) {
    for (let i = 0; i < a.length; i++) this.key[i] = a[i] + t * (b[i] - a[i]);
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
    else if (this.portal && a !== 'attack') this.mix(sweep, step, v.telegraph === 'leap' ? smoothstep(0.54, 1, p) : 0);
    else if (a === 'rush' || (a === 'windup' && v.telegraph === 'rush'))
      this.mix(brace, drive, a === 'rush' ? 1 : smoothstep(0.55, 0.96, p));
    else if (a === 'windup' && v.telegraph === 'slash') {
      if (rising) this.mix(gather, lift, travel((p - 0.4) / 0.6));
      else this.mix(high, meeting, travel((p - 0.57) / 0.43));
    } else if (a === 'attack') {
      if (this.landing) this.mix(meeting, low, 1);
      else if (rising) this.mix(lift, overhead, smoothstep(0, 0.12, v.animTime));
      else if (v.comboIndex === 2) {
        this.tail = true;
        this.mix(meeting, across, smoothstep(0, 1, p));
      } else if (v.comboIndex === 1) {
        if (p < 0.34) this.mix(meeting, lifted, travel(p / 0.286));
        else if (p < 0.71) this.mix(lifted, sweep, smoothstep(0.34, 0.56, p));
        else this.mix(sweep, meeting, smoothstep(0.71, 1, p));
      } else if (v.telegraph === 'slash') {
        this.mix(meeting, low, p < 0.5 ? smoothstep(0, 0.43, p) : 1 - smoothstep(0.56, 1, p));
      } else if (this.tail) this.mix(across, across, 1);
      else this.mix(this.portal ? step : meeting, this.portal ? across : low, travel(v.animTime / 0.15));
    } else return false;
    return true;
  }

  body(v: CharacterView, rig: Rig, spine: T.Object3D, head: T.Object3D, rising: boolean, contact: boolean) {
    // A truncated dash can publish a non-damaging attack tail without
    // the usual intervening slash tell. Preserve its last airborne sample.
    if (v.anim !== 'attack' || contact) this.landing = false;
    else if (this.dashing) this.landing = true;
    const was = this.active && !(this.dashing && (v.anim === 'windup' || this.landing));
    if (!was) {
      this.fromTurn = this.active ? this.key[5] : 0;
      this.fromLean = this.active ? this.key[6] : 0;
    }
    this.dashing = v.footwork === 'dashTell' || v.footwork === 'dashIn';
    if (v.height <= 2) {
      this.active = false;
      return;
    }
    this.active = this.sample(v, rising);
    if (!this.active) {
      if (v.anim !== 'recover') this.key[5] = this.key[6] = 0;
      else this.turn(rig, spine, head, this.key[5], this.key[6], 1 - smoothstep(0, 0.22, v.animTime));
      return;
    }
    if (!was) this.blend = rig.guard!.startCut(this.from, this.fromQ, this.fromR, this.fromL) ? 0 : 1;
    if (this.blend < 1) {
      const t = v.footwork === 'dashTell' ? (v.footworkT ?? 0) : v.animProgress;
      this.blend = this.landing
        ? travel(v.animTime / 0.21)
        : v.anim === 'attack' || v.anim === 'rush' || v.footwork === 'dashIn'
          ? 1
          : Math.max(
              this.blend,
              travel(t / (this.dashing || this.portal ? 0.89 : rising || v.telegraph === 'rush' ? 0.43 : 0.51)),
            );
    }
    const turn = this.key[5] * this.blend + this.fromTurn * (1 - this.blend),
      lean = this.key[6] * this.blend + this.fromLean * (1 - this.blend);
    this.turn(rig, spine, head, turn, lean, 1);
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

  // fitCut may rotate a late swipe around the grip. Solve BOTH palms on
  // that final axis, then restore their child props after IK refreshes them.
  bind(rig: Rig, ik: Contacts) {
    const { sword, offhand, handL, handR } = rig.parts;
    this.blade.copy(sword.matrixWorld);
    this.ink.copy(offhand.matrixWorld);
    const d = this.direction.setFromMatrixColumn(this.blade, 2).normalize();
    for (let side = -1; side <= 1; side += 2) {
      const hand = side < 0 ? handR : handL;
      const wrist = this.point.setFromMatrixPosition(this.blade);
      if (this.blend < 1) {
        const [x, y, z, yaw, pitch] = this.key;
        wrist.set(x, y, z);
        d.set(Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch), Math.cos(pitch) * Math.cos(yaw));
      }
      wrist.addScaledVector(d, side < 0 ? 0.05 : -0.104);
      const palm = this.pole.set(-side, 0, 0.31).normalize();
      this.orient.setFromUnitVectors(up, palm);
      wrist.addScaledVector(palm, -0.09);
      if (this.blend < 1) wrist.lerp(side < 0 ? this.fromR : this.fromL, 1 - this.blend);
      ik.solve(hand, wrist, false, this.pole.set(side, -0.43, -0.34), this.orient);
      // The broad armour's non-uniform scale shears the wrist after IK.
      // Correct the palm offset along its displayed (not ideal) axis.
      wrist.addScaledVector(this.pole.set(-side, 0, 0.31).normalize(), 0.09 * this.blend);
      wrist.addScaledVector(this.pole.setFromMatrixColumn(hand.matrixWorld, 1).normalize(), -0.09 * this.blend);
      hand.matrixWorld.setPosition(wrist);
    }
    sword.matrixWorld.copy(this.blade);
    offhand.matrixWorld.copy(this.ink);
  }
}
