import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import { angleDiff, clamp, damp, forwardFromYaw, rightFromYaw, yawOf } from '../../core/math';
import { joints, sides, type Joint } from './model';

const { sin, cos, PI } = Math;
const X = new T.Vector3(1, 0, 0),
  Y = new T.Vector3(0, 1, 0),
  Z = new T.Vector3(0, 0, 1);
const V = T.Vector3;
type Node = T.Group;

// Joint palette in model space, evaluated once for both colour and outline.
export class Rig {
  readonly base = new T.Group();
  readonly parts = Object.fromEntries(joints.map((name) => [name, new T.Group()])) as Record<Joint, Node>;
  readonly matrices = joints.map((name) => this.parts[name].matrixWorld);
  private phase = 0;
  private lean = 0;
  private bank = 0;
  private lastSpeed = 0;
  private lastYaw = 0;
  private fresh = true;
  private axis = new V();
  private target = new V();
  private foot = new V();
  private knee = new V();
  private hand = new V();
  private elbow = new V();
  private blade = new V();
  private unlean = new T.Quaternion();
  yaw = 0;
  constructor() {
    const p = this.parts;
    this.base.add(p.hips);
    p.hips.add(p.chest);
    p.chest.add(p.neck, p.sash);
    p.neck.add(p.hood);
    p.handR.add(p.sword);
    for (const s of sides) {
      this.base.add(p[`foot${s}`], p[`shin${s}`], p[`thigh${s}`]);
      p.chest.add(p[`upper${s}`], p[`lower${s}`], p[`hand${s}`]);
    }
  }
  private between(node: Node, start: T.Vector3, end: T.Vector3) {
    node.position.copy(start);
    this.axis.subVectors(end, start);
    const length = Math.max(0.001, this.axis.length());
    node.scale.y = length;
    node.quaternion.setFromUnitVectors(Y, this.axis.multiplyScalar(1 / length));
  }
  // During a roll the ground contact travels from the feet to the hood and back.
  // Fit the palette's vertical row to the actual skin, not an assumed pivot radius.
  groundRoll(g: T.BufferGeometry, height: number) {
    const { position, swatch } = g.attributes;
    let bottom = Infinity,
      top = -Infinity;
    for (let i = 0; i < position.count; i++) {
      const e = this.matrices[swatch.getX(i)].elements;
      const y = position.getX(i) * e[1] + position.getY(i) * e[5] + position.getZ(i) * e[9] + e[13];
      bottom = Math.min(bottom, y);
      top = Math.max(top, y);
    }
    const fit = Math.min(1, height / (top - bottom));
    for (const matrix of this.matrices) {
      const e = matrix.elements;
      e[1] *= fit;
      e[5] *= fit;
      e[9] *= fit;
      e[13] = (e[13] - bottom) * fit;
    }
  }
  pose(v: CharacterView, dt: number) {
    const b = v.kind === 'shogun',
      p = this.parts,
      a = v.anim,
      t = v.animTime,
      u = clamp(v.animProgress, 0, 1);
    const speed = Math.hypot(v.vel.x, v.vel.z),
      n = v.wallNormal;
    const climbing = a === 'climb' || a === 'wallRunUp' || a === 'wallSlide' || a === 'ledgeHang' || a === 'mantle';
    const low = clamp((1.7 - v.height) / 0.65, 0, 1);
    const down = a === 'dead' || a === 'assassinated';
    const rolling = a === 'doubleJump' || a === 'dodge';
    const running =
      a === 'walk' || a === 'sprint' || a === 'run' || a === 'sneak' || a === 'waterSkim' || a === 'wallRun';
    const amount = running ? clamp(speed / 3, 0, 1) : 0;
    const pace = clamp(speed / 10, 0, 1) * amount;
    this.yaw = climbing && n ? yawOf(n) + PI : v.yaw;
    const h = clamp(dt, 0, 0.0667);
    if (this.fresh) {
      this.phase = t * 9;
      this.lastSpeed = speed;
      this.lastYaw = this.yaw;
      this.fresh = false;
    }
    if (h > 0) {
      this.lean = damp(this.lean, clamp(((speed - this.lastSpeed) / h) * 0.007, -0.21, 0.22), 10, h);
      this.bank = damp(this.bank, clamp((angleDiff(this.lastYaw, this.yaw) / h) * 0.089, -0.32, 0.32), 9, h);
      this.phase += h * (b ? 3.25 + speed * 0.57 : 5.3 + Math.min(speed, 13) * 1.15);
      this.lastSpeed = speed;
      this.lastYaw = this.yaw;
    }
    const wave = sin(this.phase) * amount,
      lift = cos(this.phase) * amount;
    const breathe = sin(t * 3.4 + v.id) * 0.012;
    let hip = b ? 0.73 : 0.524,
      pitch = b ? 0.118 : 0.146,
      twist = 0,
      tilt = 0,
      nod = 0,
      turn = 0;
    if (a === 'idle') {
      if (!b) hip = 0.463;
      pitch += breathe * 1.4;
      nod = -breathe;
    }
    let bend = 0,
      roll = 0,
      spin = 0,
      sideTilt = 0,
      baseY = 0;
    const tuck = a === 'crouch' || a === 'sneak' || a === 'slide' || a === 'skid';
    if (running) {
      hip += (b ? -0.035 : 0.067) * Math.abs(wave);
      pitch += (b ? 0.09 : 0.79) * pace + this.lean;
      twist = wave * (b ? 0.09 : 0.29);
      tilt = -this.bank * amount;
    }
    const strike = sin(u * PI);
    let sword = b,
      swing = 0,
      elevation = -0.21;
    switch (a) {
      case 'skid':
      case 'slide':
        pitch = -1.05;
        bend = 0.34;
        break;
      case 'crouch':
      case 'sneak':
        pitch = 1.03;
        bend = 0.28;
        break;
      case 'jump':
      case 'wallJump':
        pitch = 0.39;
        twist = -0.31;
        nod = -0.23;
        break;
      case 'fall':
        pitch = 0.25;
        nod = 0.16;
        break;
      case 'land':
        bend = 0.25 * (1 - u);
        pitch += 0.64 * (1 - u);
        break;
      case 'doubleJump':
      case 'dodge':
        roll = 2 * PI * u;
        bend = 0.254;
        pitch = 1.02;
        break;
      case 'airDash':
        pitch = 1.13;
        bend = 0.08;
        break;
      case 'wallRun': {
        const r = rightFromYaw(v.yaw);
        sideTilt = n ? 0.55 * (n.x * r.x + n.z * r.z) : 0.48;
        pitch = 0.38;
        break;
      }
      case 'wallRunUp':
      case 'climb':
        pitch = 0.11;
        tilt = (v.climbDir?.x ?? 0) * 0.2;
        nod = -0.33;
        break;
      case 'ledgeHang':
        pitch = -0.18;
        nod = -0.3;
        break;
      case 'wallSlide':
        pitch = -0.31;
        bend = 0.08;
        break;
      case 'mantle':
      case 'vault':
        pitch = 0.45 + 0.84 * strike;
        twist = a === 'vault' ? 0.64 : 0;
        bend = 0.19 * strike;
        break;
      case 'waterSkim':
        pitch = 0.93;
        bend = 0.17;
        break;
      case 'swim':
        pitch = 1.33;
        hip = 0.44;
        break;
      case 'swipe':
      case 'airSwipe':
      case 'sweep':
      case 'attack': {
        sword = true;
        const sign = v.comboIndex % 2 ? -1 : 1;
        swing = sign * (2 * u - 1) * 1.16;
        twist = 0.6 * swing;
        pitch += strike * 0.33;
        bend = 0.095;
        elevation = v.comboIndex % 3 === 2 ? 1.38 - 2.18 * u : sign * (0.51 - u) * (a === 'sweep' ? 0.14 : 0.82);
        break;
      }
      case 'chargeWindup':
      case 'windup':
        sword = true;
        bend = 0.18;
        pitch = 0.52;
        twist = -0.84;
        swing = -1.62;
        elevation = a === 'windup' ? 1.25 : 0.42;
        break;
      case 'chargeSpin':
        sword = true;
        spin = PI * 4 * u;
        swing = -1.43;
        pitch = 0.51;
        bend = 0.162;
        elevation = 0.12;
        break;
      case 'slam':
        sword = true;
        elevation = 1.55 - 2.04 * u;
        pitch = 0.08 + u * 0.67;
        bend = u * 0.18;
        break;
      case 'thrust':
      case 'assassinate':
        sword = true;
        pitch = 0.37 + strike * 0.42;
        twist = 0.39;
        elevation = 0.045;
        bend = 0.16;
        break;
      case 'throw':
        if (v.aim && Math.hypot(v.aim.x, v.aim.z) > 0.01) this.yaw = yawOf(v.aim);
        pitch = 0.12 + 0.34 * strike;
        break;
      case 'recover':
        pitch = 0.54 * (1 - u) + 0.18;
        bend = 0.15 * (1 - u);
        break;
      case 'suspicious':
        turn = 0.78 * sin(t * 4);
        nod = -0.087;
        break;
      case 'alerted':
        pitch = 0.39;
        bend = 0.09;
        break;
      case 'hurt':
      case 'stagger':
        pitch = -0.48 * (1 - u);
        tilt = 0.27;
        bend = 0.15;
        nod = 0.39;
        break;
      case 'dead':
      case 'assassinated':
        roll = -1.55;
        pitch = 0.19;
        baseY = b ? 0.56 : 0.296;
        hip = 0.58;
        sword = false;
        break;
    }
    if (low > 0 && !tuck && !down && !rolling) {
      pitch += ((a === 'hurt' || a === 'stagger' ? -1.04 : 1.04) - pitch) * low;
      bend = Math.max(bend, 0.227 * low);
    }
    hip += breathe + 0.021 * Math.abs(lift) - bend;
    const chest = b ? 0.728 : 0.437,
      head = b ? -0.039 : 0.364;
    const compact = down || rolling || b ? 1 : 1 - 0.31 * low;
    const hoodSize = b ? 1 : 1 - 0.125 * low;
    p.sash.rotation.x = down ? 1.46 : -pitch * 0.86;
    p.chest.scale.setScalar(compact);
    p.neck.scale.setScalar(hoodSize / compact);
    // Lower hips instead of scaling the hood flat when the capsule shrinks.
    if (!down && !rolling)
      hip = Math.min(
        hip,
        v.height - (b ? 1.386 : (0.79 + 0.049 * low) * hoodSize) - chest * compact * cos(pitch) * cos(tilt),
      );
    p.hips.position.set(0, hip, 0);
    p.chest.rotation.set(pitch, twist, tilt, 'YZX');
    this.unlean.copy(p.chest.quaternion).invert();
    p.neck.position.set(0, chest, 0);
    p.neck.rotation.set(-pitch * 0.81 + nod, turn, -tilt * 0.48);
    p.hood.position.set(0, head, 0);
    const pivot = rolling ? 0.661 : 0;
    this.base.rotation.set(roll, spin, sideTilt, 'YXZ');
    this.base.position.set(0, -pivot, 0).applyQuaternion(this.base.quaternion);
    this.base.position.y += baseY + pivot;
    const reach = b ? 1.68 : 1;
    const climbRate = a === 'wallRunUp' ? 14 : 7;
    const climb = a === 'climb' ? v.climbDir : null;
    const stroke = sin(t * climbRate) * (a === 'climb' ? (climb?.y ?? 0) : a === 'ledgeHang' ? 0 : 1);
    for (const side of sides) {
      const s = side === 'R' ? -1 : 1,
        lead = s * wave;
      const f = this.foot,
        k = this.knee;
      f.set(
        s * (b ? 0.765 : 0.217),
        Math.max(0, lift * s) * (b ? 0.118 : 0.125 + pace * 0.214),
        (b ? 0.38 : 0.333 + pace * 0.34) * lead - s * 0.105,
      );
      if (tuck || low) {
        f.x *= 1.24;
        f.z += s * 0.146;
      }
      if (a === 'slide' || a === 'skid') f.z = s < 0 ? 0.79 : 0.37;
      if (a === 'jump' || a === 'fall' || a === 'wallJump' || a === 'airSwipe')
        f.set(0.19 * s, s > 0 ? 0.433 : 0.228, s > 0 ? 0.27 : -0.46);
      if (climbing)
        f.set(
          0.209 * s - (climb?.x ?? 0) * (0.101 + 0.136 * s * cos(t * climbRate)),
          0.199 + stroke * s * 0.185,
          0.272,
        );
      if (a === 'vault' || a === 'mantle') f.set(0.21 * s, 0.19 + strike * 0.29, 0.39 * s);
      if (rolling) f.set(0.16 * s, 0.051, -0.143);
      if (a === 'swim' || a === 'airDash') f.set(0.165 * s, 0.35 + s * sin(t * 8) * 0.12, -0.694);
      if (down) f.set(0.29 * s, 0, -0.23);
      p[`foot${side}`].position.copy(f);
      p[`foot${side}`].rotation.set(Math.min(1, f.y * 2.6) * Math.max(0, -f.z) * 1.91, s * (b ? 0.44 : 0.19), 0);
      f.y += b ? 0.126 : 0.068;
      const start = this.target.set(s * (b ? 0.315 : 0.102), hip, 0);
      k.lerpVectors(start, f, 0.5);
      k.z += down ? 0 : (b ? 0.19 : 0.148) + Math.max(0, 0.59 - hip) * 0.55 + Math.max(0, lead) * 0.154;
      k.x += s * (b ? 0.215 : 0.035 + low * 0.087);
      k.y += Math.max(0, lead) * 0.116 + low * 0.085;
      this.between(p[`thigh${side}`], start, k);
      this.between(p[`shin${side}`], k, f);
      const hand = this.hand,
        elbow = this.elbow;
      const shoulder = this.target.set(s * (b ? 0.582 : 0.188), b ? 0.631 : 0.34, 0);
      hand.set(s * (b ? 0.917 : 0.311), b ? 0.166 : -0.091, (b ? 0.564 : 0.217) - lead * 0.38);
      elbow.set(s * (b ? 1.06 : 0.321), b ? 0.356 : 0.117, (b ? 0.131 : -0.047) - lead * 0.214);
      if (a === 'idle' && !b) {
        hand.y += 0.068 + breathe + s * 0.052;
        hand.z += 0.058 + s * 0.113;
      }
      if (running && !b) {
        // World-upright pumping motion even under the deep sprint lean.
        const stretch = Math.max(0, -lead);
        hand
          .set(s * 0.117, -0.322 + 0.368 * stretch, 0.106 - 0.538 * lead)
          .applyQuaternion(this.unlean)
          .add(shoulder);
        elbow
          .set(s * 0.131, -0.241 + 0.096 * stretch, -0.018 - 0.266 * lead)
          .applyQuaternion(this.unlean)
          .add(shoulder);
      }
      if (tuck || low) {
        // Keep the supporting hand clear of the ground on a banked, low recoil.
        const handY = Math.max(
          -0.327,
          (0.087 - hip) / compact - this.axis.copy(shoulder).applyQuaternion(p.chest.quaternion).y,
        );
        hand
          .set(s * 0.156, handY, 0.28 - 0.147 * lead)
          .applyQuaternion(this.unlean)
          .add(shoulder);
        elbow
          .set(s * 0.211, -0.184, -0.041)
          .applyQuaternion(this.unlean)
          .add(shoulder);
      }
      if (a === 'jump' || a === 'wallJump' || a === 'airDash') hand.set(0.32 * s, s > 0 ? 0.438 : 0.041, 0.438 * s);
      if (a === 'fall' || a === 'waterSkim') hand.set(0.645 * s, 0.315, 0.084);
      if (rolling) hand.set(0.232 * s, 0.236, 0.25);
      if (down) hand.set(s * (b ? 1.04 : 0.49), -0.23, -0.19);
      if (a === 'swim')
        hand.set(0.38 * s, 0.35 + 0.52 * sin(t * 6 + (s * PI) / 2), 0.16 + 0.3 * cos(t * 6 + (s * PI) / 2));
      if (climbing || a === 'vault') {
        hand.set(
          0.266 * s - (climb?.x ?? 0) * (0.16 - 0.142 * s * cos(t * climbRate)),
          a === 'ledgeHang' ? 0.91 : 0.553 - s * 0.223 * stroke,
          0.351,
        );
        if (a === 'mantle' || a === 'vault') hand.y = 0.57 - u * 0.72;
        elbow.lerpVectors(shoulder, hand, 0.49);
        elbow.x += s * 0.099;
      }
      if (sword && s < 0) {
        this.blade
          .set(sin(swing) * cos(elevation), sin(elevation), cos(swing) * cos(elevation))
          .applyAxisAngle(X, -pitch);
        if (b && a !== 'sweep' && a !== 'slam' && a !== 'thrust' && a !== 'attack' && a !== 'windup')
          this.blade.set(-0.487, -0.248, 0.838).normalize();
        else {
          hand.copy(shoulder).addScaledVector(this.blade, 0.536 * reach);
          hand.x -= 0.093 * reach;
          hand.y -= 0.063 * reach;
          elbow.lerpVectors(shoulder, hand, 0.49);
          elbow.y -= 0.126 * reach;
          elbow.x -= 0.082 * reach;
        }
        p.sword.quaternion.setFromUnitVectors(Z, this.blade);
      }
      if (a === 'throw' && s < 0) {
        const dir = v.aim ?? forwardFromYaw(this.yaw);
        const arm = this.blade.copy(dir).applyAxisAngle(Y, -this.yaw).applyQuaternion(this.unlean);
        hand.copy(shoulder).addScaledVector(arm, 0.576);
        hand.lerp(this.axis.set(-0.39, 0.55, -0.219), Math.max(0, 1 - u * 3));
        elbow.lerpVectors(shoulder, hand, 0.5);
        elbow.x -= 0.077;
      }
      this.between(p[`upper${side}`], shoulder, elbow);
      this.between(p[`lower${side}`], elbow, hand);
      p[`hand${side}`].position.copy(hand);
    }
    p.sword.scale.setScalar(sword ? 1 : 0.00001);
    this.base.updateMatrixWorld(true);
  }
}
