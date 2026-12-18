import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import { angleDiff, smoothstep } from '../../core/math';
import type { Rig } from './pose';

// Four consecutive seats: reach into the heat, drink, hone an edge, rub palms.
// Actor-local animation time stops with the sim and survives decimated posing.
export class CampSeat {
  private role = 0;
  private sip = 0;
  private stroke = 0;
  private breath = 0;
  private clock = 0;
  private facing?: number;
  private turn = 0;
  private lift = 0;
  private withdraw = 0;
  private weight = 0;
  private at = new T.Vector3();
  private size = new T.Vector3();
  private rotation = new T.Quaternion();
  private axis = new T.Vector3(0, 1, 0);
  chest = 0;
  head = 0;
  glance = 0;

  get active() {
    return this.facing !== undefined;
  }

  update(v: CharacterView, rig: Rig) {
    // Unused archery sockets carry the two small props in the existing wash.
    rig.parts.bow.matrixWorld.makeScale(0, 0, 0);
    rig.parts.arrow.matrixWorld.makeScale(0, 0, 0);
    // Road ambushers also emit standUp. Only a displayed sit can arm this exit.
    if (v.anim === 'sit') {
      this.role = v.id & 3;
      this.facing = this.turn = v.yaw;
      this.clock = v.animTime;
    } else if (v.anim !== 'standUp' || this.facing === undefined) {
      this.facing = undefined;
      return;
    }
    const p = v.anim === 'sit' ? 0 : v.animProgress;
    // Notice first, turn on the feet, not on the seat. Unwrap at +/- pi.
    this.turn += angleDiff(this.turn, v.yaw);
    const arc = this.turn - this.facing;
    const pivot = smoothstep(0.32, 0.96, p);
    rig.yaw = this.facing + pivot * arc;
    const t = this.clock * (0.94 + 0.037 * this.role);
    const breath = (this.breath = Math.sin(t * 1.97 + v.id * 2.4));
    const sip = t % 6.7;
    this.sip = smoothstep(0.56, 1.53, sip) * (1 - smoothstep(2.38, 3.33, sip));
    // Two passes along the edge, then pause to inspect it.
    const pass = (t + 0.4) % 4.6;
    this.stroke = pass < 2.8 ? 0.5 - 0.5 * Math.cos((pass * Math.PI) / 0.7) : 0;
    this.lift = smoothstep(0, 0.31, p);
    this.withdraw = smoothstep(0.025, 0.51, p);
    this.weight = 1 - smoothstep(0.04, 0.36, p);
    const drink = this.role === 2 ? this.sip : 0;
    const hone = this.role === 3 ? this.stroke : 0;
    this.chest = (0.19 + 0.047 * breath + 0.09 * hone - 0.21 * drink) * this.weight;
    this.head = ((this.role === 3 ? 0.3 : 0.11) - 0.36 * drink - 0.06 * breath) * this.weight;
    this.glance =
      (0.22 * Math.sin(1.14 * t + v.id) * (1 - drink) + 0.28 * hone) * this.weight +
      Math.tanh(arc) * 0.58 * smoothstep(0, 0.16, p) * (1 - pivot);
  }

  hand(target: T.Vector3, side: number, pole: T.Vector3) {
    const b = this.breath;
    if (this.role === 1) target.set(side * (0.123 + b * 0.044), 0.406 + side * 0.041 + b * 0.05, 0.314 - b * 0.049);
    else if (this.role === 0) {
      const rub = Math.sin(this.clock * 8.5) * (0.5 + 0.5 * b);
      target.set(side * 0.068 - 0.04, 0.412 + 0.055 * b + side * 0.042 * rub, 0.26 - side * 0.04 * rub);
    } else if (this.role === 2) {
      if (side < 0) {
        // Clear the elbow from the lap in silhouette without moving the rim off the mouth.
        const raise = this.sip * this.weight;
        pole.set(-1, -0.65 + 1.35 * raise, 0.34 * raise);
        target.set(-0.155 + 0.044 * this.sip, 0.365 + 0.255 * this.sip, 0.249 - 0.133 * this.sip);
      } else target.set(0.242, 0.293 + 0.017 * b, 0.097);
    } else if (side < 0) target.set(-0.26, 0.326 + 0.014 * b, 0.264);
    else target.set(-0.055 + this.stroke * 0.304, 0.536 + 0.028 * this.stroke + 0.014 * b, 0.283 + 0.03 * this.stroke);
    // The honing hand remains in front until the edge clears both knees.
    if (this.role === 3 && side < 0) {
      target.x -= 0.25 * this.lift;
      target.y += 0.13 * this.lift;
      target.z -= 0.09 * this.lift;
      return 1 - smoothstep(0.28, 1, this.withdraw);
    }
    return 1 - this.lift;
  }

  props(rig: Rig, p: number) {
    const { bow, arrow, sword, handR } = rig.parts;
    const show = 1 - smoothstep(0.01, 0.14, p);
    if (this.role === 2 && show) {
      this.at.setFromMatrixPosition(handR.matrixWorld);
      this.at.x += 0.067;
      this.at.y += 0.035;
      bow.matrixWorld
        .makeRotationX(-0.93 * this.sip)
        .scale(this.size.setScalar(show))
        .setPosition(this.at);
    }
    if (this.role !== 3 || p >= 0.39) return;
    // Lift the cleaver with the gripping hand rather than teleporting it to the ground.
    const blade = sword.matrixWorld;
    this.size.setFromMatrixScale(blade);
    this.rotation.setFromAxisAngle(this.axis, 1.48 - 2.25 * smoothstep(0, 0.38, p));
    this.at.setFromMatrixPosition(handR.matrixWorld);
    blade.compose(this.at, this.rotation, this.size);
    if (show) {
      // Track the bevel itself even when the off-hand is at full extension.
      this.at.set(0, 0.258 + 0.044 * this.stroke, 0.32 + 0.47 * this.stroke).applyMatrix4(blade);
      arrow.matrixWorld.makeRotationY(-0.31).scale(this.size.setScalar(show)).setPosition(this.at);
    }
  }
}
