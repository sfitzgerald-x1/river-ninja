import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import { angleDiff, clamp, smoothstep } from '../../core/math';
import type { Contacts } from './contacts';
import type { Rig } from './pose';
import { KingStep } from './kingStep';

const up = new T.Vector3(0, 1, 0);
const steel = new T.Vector3(0.98, 0.86, 1.53);
const length = Math.hypot(1.106 * steel.z, 0.292 * steel.y);
const lead = Math.atan2(0.292 * steel.y, 1.106 * steel.z);
const { sin, cos, PI } = Math;

// A single cutting frame owns both grips. Roll with the edge, not with the
// wrist of the idle clip. Forward is +Z; the right hand starts on -X.
class Key {
  grip = new T.Vector3();
  loose = new T.Vector3();
  rotation = new T.Quaternion();
  lean = 0;
  turn = 0;
  tall = 0;
  two = 0;
  private matrix = new T.Matrix4();
  private axis = new T.Vector3();
  private edge = new T.Vector3();
  private flat = new T.Vector3();

  set(x: number, y: number, z: number, dx: number, dy: number, dz: number, ex: number, ey: number, ez: number) {
    this.grip.set(x, y, z);
    this.axis.set(dx, dy, dz).normalize();
    this.flat.crossVectors(this.edge.set(ex, ey, ez), this.axis).normalize();
    this.edge.crossVectors(this.axis, this.flat);
    this.rotation.setFromRotationMatrix(this.matrix.makeBasis(this.flat, this.edge, this.axis));
  }

  mix(k: Key, t: number) {
    this.grip.lerp(k.grip, t);
    this.loose.lerp(k.loose, t);
    this.rotation.slerp(k.rotation, t);
    this.lean += (k.lean - this.lean) * t;
    this.turn += (k.turn - this.turn) * t;
    this.tall += (k.tall - this.tall) * t;
    this.two += (k.two - this.two) * t;
  }
}

export class LieutenantPose {
  private readonly steps = new KingStep(true);
  private readonly key = new Key();
  private readonly from = new Key();
  private readonly ready = new Key();
  private readonly point = new T.Vector3();
  private readonly pole = new T.Vector3();
  private readonly axis = new T.Vector3();
  private readonly palm = new T.Quaternion();
  private readonly turn = new T.Matrix4();
  private previous?: CharacterView['anim'];
  private guarding = false;
  private blend = 1;
  private clock = 0;
  private heading?: number;
  private lag = 0;

  fighting(a: CharacterView['anim']) {
    return a !== 'dead' && a !== 'finished' && a !== 'assassinated' && a !== 'launched' && a !== 'knockdown' && a !== 'getUp';
  }

  releaseFootLocks() {
    this.steps.releaseFootLocks();
    this.heading = undefined;
  }

  private dress(r: Rig, dt: number) {
    const { chest, bow } = r.parts;
    const yaw = r.yaw + this.key.turn;
    if (this.heading === undefined) this.lag = 0;
    else if (dt > 0) this.lag = clamp(this.lag - 0.52 * angleDiff(this.heading, yaw), -0.29, 0.29) * Math.exp(-9 * dt);
    this.heading = yaw;
    bow.matrixWorld.multiplyMatrices(chest.matrixWorld, this.turn.makeRotationY(this.lag));
  }

  private cut(wide: boolean, phase: number) {
    const k = this.key;
    // The measured corner is offset towards the edge. Aim THAT corner at
    // the outer limit of the arc, not the centreline of the cleaver.
    const a = (2 * phase - 1) * (wide ? 110 : 75) * PI / 180;
    const h = a - lead;
    const radius = 2.4 - length;
    const slope = wide ? 0 : -25 * PI / 180;
    const c = cos(slope), s = sin(slope);
    k.set(radius * sin(a) * c, (wide ? 1.025 : 1.13) + radius * sin(a) * s, radius * cos(a),
      sin(h) * c, sin(h) * s, cos(h), cos(h) * c, cos(h) * s, -sin(h));
    k.lean = 0.42 + 0.13 * cos(a);
    k.turn = 1.56 * sin(a * 0.78) + 0.23;
    k.two = 1;
    k.tall = 0;
  }

  private arm(hand: T.Object3D, sign: number, ik: Contacts) {
    const shoulder = hand.parent!.parent!;
    this.pole.setFromMatrixPosition(shoulder.matrixWorld);
    this.palm.setFromUnitVectors(up, this.pole.sub(this.point).normalize().negate());
    const scale = this.pole.setFromMatrixColumn(shoulder.matrixWorld, 1).length();
    this.point.sub(this.pole.set(0, 0.078, 0.009).applyQuaternion(this.palm).multiplyScalar(scale));
    ik.solve(hand, this.point, false, this.pole.set(sign, -0.84, -0.63), this.palm);
  }

  private carry(r: Rig, ik: Contacts) {
    const { handR, handL, sword } = r.parts;
    const k = this.key;
    this.axis.set(0, 0, 1).applyQuaternion(k.rotation);
    this.point.copy(k.grip);
    this.arm(handR, -1, ik);
    this.point.set(0, 0.078, 0.009).applyMatrix4(handR.matrixWorld);
    sword.matrixWorld.makeRotationFromQuaternion(k.rotation).scale(steel).setPosition(this.point);
    this.point.addScaledVector(this.axis, -0.214).lerp(k.loose, 1 - k.two);
    this.arm(handL, 1, ik);
  }

  pose(v: CharacterView, r: Rig, ik: Contacts, dt: number) {
    const { anim: a, animProgress: p } = v;
    const guarding = v.guard === 'deflect';
    const wide = v.comboIndex === 1;
    const k = this.key;
    if (this.previous !== a || guarding !== this.guarding) {
      this.from.mix(k, 1);
      this.blend = this.previous === undefined || a === 'attack' ? 1 : 0;
      this.previous = a;
      this.guarding = guarding;
    }
    this.clock += dt;
    this.blend = Math.min(1, this.blend + dt / (a === 'recover' ? 0.21 : 0.16));
    const breath = 0.016 * sin(this.clock * 3.6);
    const base = this.ready;
    base.set(-0.47, 0.97 + breath, 0.28, -0.8, -0.31, 0.54, 0, -1, 0);
    base.loose.set(0.43, 0.85 + breath, 0.12 - 0.25 * this.steps.swing);
    base.lean = 0.14 + breath;
    base.turn = -0.14;
    base.tall = 0.58;
    k.mix(base, 1);
    if (a === 'attack') {
      this.cut(wide, Math.min(1, p * (wide ? 9 / 8 : 7.2 / 7)));
    } else if (a === 'windup') {
      const coil = smoothstep(0, 0.59, p);
      this.cut(wide, 0);
      if (wide) {
        const low = 1 - smoothstep(0.79, 1, p);
        k.grip.y -= 0.18 * low;
        k.grip.z += 0.26 * low;
        k.lean += 0.23 * low;
      }
      k.mix(base, 1 - coil);
    } else if (a === 'recover') {
      // Let the right arm run out and the left hand slip off the pommel.
      k.set(0.56, 0.71 + breath, 0.37, 0.91, -0.184, 0.41, 0, -1, 0);
      k.loose.set(0.38, 0.62 + breath, 0.13);
      k.lean = (wide ? 0.95 : 0.55) + breath * 3;
      k.turn = 0.83;
      k.tall = 0;
      k.mix(base, smoothstep(wide ? 0.68 : 0.36, 1, p));
    } else if (a === 'stagger' || a === 'hurt') {
      const exposed = v.guardBroken ? 1 : 0.54;
      k.set(-0.62, 1.05 + breath, 0.2, -1, -0.34, 0.18, 0, -1, 0);
      k.loose.set(0.68, 1.23 + exposed * 0.31, -0.17);
      k.lean = -exposed * (0.36 + 0.31 * Math.exp(-v.animTime * 6));
      k.turn = 0.43 * exposed;
      k.tall = 0;
      k.mix(base, smoothstep(0.62, 1, p));
    } else if (guarding) {
      k.set(-0.32, 1.14 + breath, 0.47, 0.13, 1, 0.04, -1, 0, 0.32);
      k.lean = breath;
      k.tall = 1;
      k.turn = 0.18;
    }
    k.mix(this.from, 1 - smoothstep(0, 1, this.blend));
    // Roll the shoulders *into* the cutting plane. Leaning in fixed world
    // space instead costs the far hand a quarter metre at the end of the arc.
    r.parts.chest.parent!.rotateY(k.turn).rotateX(k.lean);
    r.parts.hood.parent!.rotateX(-0.69 * k.lean).rotateY(-0.82 * k.turn);
    this.steps.update(v, r, ik, dt, k.tall);
    this.carry(r, ik);
    this.dress(r, dt);
  }

  rest(v: CharacterView, r: Rig, dt: number) {
    const { handR, sword, sash, hips } = r.parts;
    this.previous = v.anim;
    const k = this.key;
    k.grip.set(0, 0.078, 0.009).applyMatrix4(handR.matrixWorld);
    k.loose.setFromMatrixPosition(r.parts.handL.matrixWorld);
    k.two = k.lean = k.turn = 0;
    this.ready.set(0, 0, 0, -1, 0, 0.22, 0.22, 0, 1);
    k.rotation.rotateTowards(this.ready.rotation, dt * 16);
    sword.matrixWorld.makeRotationFromQuaternion(k.rotation).scale(steel);
    const e = sword.matrixWorld.elements;
    this.point.copy(k.grip);
    this.point.y = Math.max(this.point.y, 0.05 + Math.max(-1.106 * e[9], 0.27 * e[9]) + Math.max(0.12 * e[5], -0.32 * e[5]));
    sword.matrixWorld.setPosition(this.point);
    sash.matrixWorld.copy(hips.matrixWorld);
    this.dress(r, dt);
  }
}
