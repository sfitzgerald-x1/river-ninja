import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import { angleDiff, clamp, damp, smoothstep } from '../../core/math';
import type { Contacts } from './contacts';

const up = new T.Vector3(0, 1, 0),
  right = new T.Vector3(1, 0, 0);
class Plant {
  toe = new T.Vector3();
  from = new T.Vector3();
  goal = new T.Vector3();
  phase = 1;
  angle = 0;
  start = 0;
  duration = 0;
  landing = new T.Vector3();
}

// One stance, not eight looping walks. Blend the stride vector continuously in
// the arena frame. A planted toe never inherits a yaw change or a new heading.
export class Guard {
  private boots = [new Plant(), new Plant()];
  private last = new T.Vector3();
  private ankle = new T.Vector3();
  private temp = new T.Vector3();
  private pole = new T.Vector3();
  private rotation = new T.Quaternion();
  private pitch = new T.Quaternion();
  private prevYaw = 0;
  private time = 0;
  private vx = 0;
  private vz = 0;
  private driftX = 0;
  private driftZ = 0;
  private rate = 0;
  private step = 0;
  private prior?: CharacterView['anim'];
  private transfer = 1;
  private grip = new T.Vector3();
  private offset = new T.Vector3();
  private edge = new T.Quaternion();
  private size = new T.Vector3();
  weight = 0;
  private swing = 0;
  private next = 0;
  private lean = 0;
  private load = 0;
  active = false;
  breath = 0;
  turn = 0;
  lateral = 0;
  forward = 0;
  cloth = 0;

  update(v: CharacterView, dt: number, scale: number) {
    // A sprint in the motion viewer is a full run, not a fighting stance.
    const active =
      v.grounded && (v.anim === 'idle' || v.anim === 'walk' || (v.anim === 'run' && Math.hypot(v.vel.x, v.vel.z) < 5));
    const windup = v.anim === 'windup' && v.telegraph !== 'rush' && v.telegraph !== 'throw';
    if ((active && this.prior === 'recover') || (windup && this.active)) this.transfer = 0;
    else if (active || windup)
      this.transfer = Math.min(1, this.transfer + Math.min(0.25, dt / (active ? 0.21 : 0.115)));
    else this.transfer = 1;
    this.prior = v.anim;
    const reset = !this.active || this.last.distanceToSquared(v.pos) > 2.25;
    this.active = active;
    if (!active) return;
    if (reset) {
      this.vx = this.vz = this.driftX = this.driftZ = this.rate = this.step = this.turn = this.weight = this.cloth = 0;
      this.next = 0;
    }
    const yaw = v.yaw,
      sin = Math.sin(yaw),
      cos = Math.cos(yaw);
    const dx = reset ? 0 : v.pos.x - this.last.x,
      dz = reset ? 0 : v.pos.z - this.last.z;
    const delta = reset ? 0 : angleDiff(this.prevYaw, yaw);
    this.last.copy(v.pos);
    this.prevYaw = yaw;
    this.time += dt;
    this.breath = Math.sin(2.16 * this.time + 0.27 * Math.sin(1.14 * this.time));
    // The motor reports intent immediately; interpolated displacement measures
    // the actual support travel even when pushing into a wall or stopping.
    const t = dt > 0 ? 1 / dt : 0;
    this.vx = damp(this.vx, dx * t * 0.7 + v.vel.x * 0.3, 19, dt);
    this.vz = damp(this.vz, dz * t * 0.7 + v.vel.z * 0.3, 19, dt);
    this.rate = damp(this.rate, clamp(delta * t, -6, 6), 18, dt);
    this.driftX = damp(this.driftX, this.vx, 5.5, dt);
    this.driftZ = damp(this.driftZ, this.vz, 5.5, dt);
    this.turn = clamp(this.rate * 0.065, -0.32, 0.32);
    const speed = Math.hypot(this.vx, this.vz);
    this.lateral = clamp((this.vx * cos - this.vz * sin) / 3, -1, 1);
    this.forward = clamp((this.vz * cos + this.vx * sin) / 3, -1, 1);
    const ax = this.vx - this.driftX,
      az = this.vz - this.driftZ;
    this.lean = clamp((ax * sin + az * cos) * 0.045, -0.105, 0.105);
    this.load = clamp(Math.hypot(ax, az) * 0.019, 0, 0.05);
    this.cloth = damp(this.cloth, -this.turn * 0.86 + (ax * cos - az * sin) * 0.077, 8, dt);
    this.step += Math.hypot(dx, dz) / scale + Math.abs(delta) * 0.22;
    const stride = clamp((speed / scale) * 0.216, 0.265, 0.465);
    const moving = speed > 0.14 || Math.abs(this.rate) > 0.22;
    // Anticipate a hard start even while the torso eases into the new
    // heading. Shorten a turn step already in progress if travel resumes.
    const travel = Math.max(speed, Math.hypot(dx, dz) * t);
    // Touchdown rounds up to a display sample. Budget half a frame for
    // that quantisation so the supporting knee stays in reach at 15 Hz.
    const duration = clamp(
      (0.94 * stride) / (travel / scale + 0.22 * Math.abs(this.rate) + 0.001) - dt * 0.5,
      0.094,
      0.305,
    );
    const pivot = this.boots[this.next];
    const support = this.boots[1 - this.next];
    // A short step at a dead stop brings the trailing foot under the weight.
    for (let i = 0; i < 2; i++) {
      const b = this.boots[i],
        side = i ? -1 : 1;
      const lateral = side * (0.151 - 0.035 * Math.abs(this.lateral));
      const depth = 0.116 + side * (0.101 - 0.068 * Math.min(1, speed / 1.55));
      b.goal.set(v.pos.x + scale * (cos * lateral + sin * depth), 0, v.pos.z + scale * (cos * depth - sin * lateral));
      if (reset) {
        b.toe.copy(b.goal);
        b.angle = yaw + side * 0.12;
        b.phase = 1;
      }
    }
    if (!reset && dt > 0 && pivot.phase === 1 && support.phase === 1) {
      const a = pivot.toe.distanceTo(pivot.goal) / scale,
        b = support.toe.distanceTo(support.goal) / scale;
      if (
        this.step > stride ||
        Math.max(a, b) > (moving ? 0.222 : 0.135) ||
        Math.abs(angleDiff(pivot.angle, yaw)) > 0.6 ||
        (moving && this.step > 0.047 && this.load > 0.01)
      ) {
        const lag = (pivot.toe.x - support.toe.x) * this.vx + (pivot.toe.z - support.toe.z) * this.vz;
        if (speed > 0.16 ? lag > 0.15 * speed * scale : b > a + 0.105) this.next = 1 - this.next;
        const boot = this.boots[this.next];
        boot.from.copy(boot.toe);
        boot.start = boot.angle;
        boot.phase = 0;
        boot.duration = duration;
        this.step = 0;
      }
    }
    this.swing = 0;
    for (let i = 0; i < 2; i++) {
      const b = this.boots[i];
      if (b.phase === 1) continue;
      b.duration = Math.min(b.duration, duration);
      b.phase = Math.min(1, b.phase + Math.min(0.65, dt / b.duration));
      const h = b.phase,
        s = smoothstep(0.155, 0.845, h);
      const ahead = (1 - h) * b.duration + Math.min(0.48 * b.duration, 0.115);
      b.goal.x += this.vx * ahead;
      b.goal.z += this.vz * ahead;
      if (h < 0.845 || b.toe.y > 0.046) b.landing.copy(b.goal);
      b.toe.lerpVectors(b.from, b.landing, s);
      b.angle = b.start + s * angleDiff(b.start, yaw + (i ? -0.12 : 0.12) + this.rate * 0.045);
      const lift = Math.sin(Math.PI * h);
      b.toe.y = scale * (0.081 + 0.028 * Math.min(1, speed / 3)) * lift;
      this.swing = (i ? 1 : -1) * lift;
      if (h === 1) this.next = 1 - i;
    }
    this.weight = damp(this.weight, this.swing, 17, dt);
  }

  // The clip mixer cannot see a procedurally aimed weapon. Transfer the
  // last displayed grip and its blade offset together, never the tip alone.
  carry(hand: T.Object3D, sword: T.Object3D, contacts: Contacts) {
    const blade = sword.matrixWorld;
    if (this.transfer < 1 && this.size.x) {
      const t = smoothstep(0, 1, this.transfer);
      const wrist = this.ankle.setFromMatrixPosition(hand.matrixWorld);
      blade.decompose(this.temp, this.rotation, this.pole);
      this.temp.sub(wrist).lerp(this.offset, 1 - t);
      this.rotation.normalize().slerp(this.edge, 1 - t);
      this.pole.lerp(this.size, 1 - t);
      wrist.lerp(this.grip, 1 - t);
      // Guard has already saved the arm on the contact restore stack.
      if (this.active) contacts.reachJoint(hand, wrist);
      else contacts.solve(hand, wrist);
      this.temp.add(wrist.setFromMatrixPosition(hand.matrixWorld));
      blade.compose(this.temp, this.rotation, this.pole);
    }
    if (this.transfer === 1) {
      this.grip.setFromMatrixPosition(hand.matrixWorld);
      blade.decompose(this.offset, this.edge, this.size);
      this.edge.normalize();
      this.offset.sub(this.grip);
    }
  }

  // Work before the leg solve, so weight and breathing cannot move a plant.
  body(scene: T.Object3D, nodes: Record<string, T.Object3D>, scale: number) {
    const sway = Math.sin(1.52 * this.time + 0.42);
    scene.position.x += scale * (0.036 * this.weight + 0.011 * sway - 0.024 * this.lateral);
    scene.position.z += scale * (0.033 * this.forward + 0.025 * this.breath);
    scene.position.y +=
      scale *
      (-0.024 +
        0.012 * this.breath -
        0.036 * Math.abs(this.lateral) -
        0.072 * Math.abs(this.forward) -
        // Load the supporting knee on a planted pivot, even at zero speed.
        0.132 * Math.abs(this.turn) +
        0.017 * Math.abs(this.swing) -
        this.load);
    scene.rotation.y = -this.turn * 0.81 + 0.057 * this.weight;
    scene.updateMatrixWorld(true);
    this.lead(nodes.spine_01, this.turn * 0.98 - 0.093 * this.weight + 0.021 * sway);
    nodes.spine_01.rotateX(0.05 * this.forward + this.lean + 0.019 * this.breath);
    nodes.spine_01.rotateZ(0.043 * this.lateral - 0.019 * this.weight);
    nodes.spine_01.updateMatrixWorld(true);
    this.lead(nodes.Head, this.turn * 0.6 + 0.038 * this.weight - 0.014 * sway);
    nodes.Head.updateMatrixWorld(true);
  }
  private lead(joint: T.Object3D, angle: number) {
    const axis = this.temp.copy(up).applyQuaternion(joint.parent!.getWorldQuaternion(this.rotation).invert());
    joint.quaternion.premultiply(this.pitch.setFromAxisAngle(axis, angle));
  }

  plant(v: CharacterView, scene: T.Object3D, nodes: Record<string, T.Object3D>, scale: number, contacts: Contacts) {
    // The Shogun is slimmed in XZ. Solve in the unscaled skeleton and undo
    // that compression on the goal, not by stretching a bone after the solve.
    const sx = scene.scale.x / scale,
      sz = scene.scale.z / scale,
      twist = scene.rotation.y;
    scene.scale.setScalar(scale);
    scene.updateMatrixWorld(true);
    for (let i = 0; i < 2; i++) {
      const b = this.boots[i],
        foot = i ? nodes.foot_r : nodes.foot_l,
        ball = i ? nodes.ball_r : nodes.ball_l;
      const target = this.ankle
        .set(b.toe.x - v.pos.x, b.toe.y + scale * 0.0176, b.toe.z - v.pos.z)
        .applyAxisAngle(up, -v.yaw);
      target.sub(scene.position).applyAxisAngle(up, -twist);
      target.x /= sx;
      target.z /= sz;
      target.applyAxisAngle(up, twist).add(scene.position);
      const bend = clamp(angleDiff(v.yaw, b.angle), -1.28, 1.28);
      // Keep the heel roll shallow: a steep pitch drives the skinned
      // forefoot through the floor even with a stationary ball joint.
      const roll = 0.26 * smoothstep(0.15, 0.48, -target.z / scale);
      this.rotation.setFromAxisAngle(up, bend).multiply(this.pitch.setFromAxisAngle(right, 2.106 + roll));
      const k = this.temp.setFromMatrixColumn(foot.matrixWorld, 1).length();
      target.sub(this.temp.copy(ball.position).multiplyScalar(k).applyQuaternion(this.rotation));
      this.pole.set((i ? -0.34 : 0.34) + 0.5 * bend, 0, 1);
      contacts.solve(foot, target, true, this.pole, this.rotation);
    }
    scene.scale.set(scale * sx, scale, scale * sz);
    scene.updateMatrixWorld(true);
  }
}
