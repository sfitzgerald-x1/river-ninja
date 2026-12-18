import * as T from 'three';
import { BODY_SIZE, type CharacterView } from '../../core/contract';
import { clamp, smoothstep } from '../../core/math';

// UAL at ninja scale: 53 cm between alternating vertical grips, 36 cm sideways.
// The motor owns continuous travel. Sample the performance by *actual* travel,
// then compensate it during stance and catch up during the free reach.
const vertical = 1.06,
  lateral = 0.72;
const tau = 2 * Math.PI;
export class Contacts {
  private last = new T.Vector3();
  private dir = new T.Vector3();
  private onWall = false;
  private phase = 0;
  private leap = -1;
  private hanging = false;
  private lip = 0;
  private side = false;
  private stride = vertical;
  clip = '';
  sample = 0;
  offset = new T.Vector3();
  private weight = 0;
  private reach = 0;
  private push = 0;
  private target = new T.Vector3();
  private grip = new T.Vector3();
  private saved = Array.from({ length: 12 }, () => new T.Quaternion());
  private applied = new Array<T.Object3D>(12);
  private count = 0;
  restore() {
    for (let i = 0; i < this.count; i++) this.applied[i].quaternion.copy(this.saved[i]);
    this.count = 0;
  }
  private save(bone: T.Object3D) {
    this.applied[this.count] = bone;
    this.saved[this.count++].copy(bone.quaternion);
  }
  private readonly stance = [
    { lock: false, point: new T.Vector3() },
    { lock: false, point: new T.Vector3() },
  ];
  private readonly origin = new T.Vector3();
  private readonly ankle = new T.Vector3();
  private moving = false;
  // Plant in world XZ, never in the actor's turning frame. Keep the authored
  // vertical roll of the shoe; release on lift, teleport or an unreachable step.
  plant(v: CharacterView, nodes: Record<string, T.Object3D>, yaw: number, active: boolean, fade: number) {
    const travel = this.origin.distanceToSquared(v.pos);
    this.origin.copy(v.pos);
    this.moving = active && travel <= 1 && (travel > 1e-10 || this.moving);
    if (!this.moving) {
      this.stance[0].lock = this.stance[1].lock = false;
      return;
    }
    const cos = Math.cos(yaw),
      sin = Math.sin(yaw);
    for (let i = 0; i < 2; i++) {
      const state = this.stance[i],
        toe = i ? nodes.ball_r : nodes.ball_l,
        ankle = i ? nodes.foot_r : nodes.foot_l;
      const foot = this.grip.setFromMatrixPosition(toe.matrixWorld);
      // The sprint-exit clip starts with the feet reversed on some strides.
      // Step over to the braking stance instead of dragging the toes across it.
      if (v.anim === 'skid' && fade < 1) {
        const step = Math.sin(Math.PI * fade);
        const lead = i === 0 ? fade : 1 - fade;
        const lift = (0.05 + 0.024 * lead) * step - foot.y;
        if (lift > 0) {
          state.lock = false;
          this.target.setFromMatrixPosition(ankle.matrixWorld);
          this.target.y += lift;
          this.solve(ankle, this.target);
          continue;
        }
      }
      if (foot.y > 0.085) {
        state.lock = false;
        continue;
      }
      const x = v.pos.x + foot.x * cos + foot.z * sin,
        z = v.pos.z - foot.x * sin + foot.z * cos;
      if (!state.lock) {
        if (foot.y < 0.017) {
          state.lock = true;
          state.point.set(x, 0, z);
        }
        continue;
      }
      const dx = state.point.x - x,
        dz = state.point.z - z,
        d2 = dx * dx + dz * dz;
      const w = (1 - smoothstep(0.022, 0.085, foot.y)) * Math.min(1, 0.214 / Math.sqrt(Math.max(d2, 1e-10)));
      // Under extreme braking, yield the anchor instead of snapping back to
      // the uncorrected clip or overextending the knee.
      if (d2 > 0.214 * 0.214) state.point.set(x + w * dx, 0, z + w * dz);
      this.target.set((dx * cos - dz * sin) * w, 0, (dx * sin + dz * cos) * w);
      this.solve(ankle, this.target.add(this.ankle.setFromMatrixPosition(ankle.matrixWorld)));
    }
  }
  update(v: CharacterView, yaw: number) {
    this.offset.setScalar(0);
    this.clip = '';
    this.weight = this.reach = this.push = 0;
    const shimmy = v.anim === 'shimmy';
    const hang = v.anim === 'ledgeHang' || shimmy;
    if (hang) this.lip = v.pos.y + v.height + 0.1;
    this.hanging = hang || (this.hanging && v.anim === 'mantle');
    if (v.anim !== 'climb' && !shimmy) {
      this.onWall = false;
      this.leap = -1;
      if (this.hanging && !hang) {
        this.clip = 'ClimbLedge';
        this.sample = 0.19 + v.animProgress * 0.81;
        // Counter the authored dip until the motor has raised the shoulders
        // enough for both palms to stay on the lip without stretching.
        this.offset.y = 0.116 * (1 - smoothstep(0.14, 0.31, v.animProgress));
      } else if (hang) {
        this.clip = 'ClimbLedge';
        this.sample = 0.19;
        this.offset.y = 0.116 - 0.021 * Math.sin(Math.PI * clamp(v.animTime / 0.16, 0, 1));
      }
      return;
    }
    const cos = Math.cos(yaw),
      sin = Math.sin(yaw);
    const x = v.vel.x * cos - v.vel.z * sin,
      y = v.vel.y;
    const speed = Math.hypot(x, y);
    const dx = (v.pos.x - this.last.x) * cos - (v.pos.z - this.last.z) * sin,
      dy = v.pos.y - this.last.y;
    let travel = Math.hypot(dx, dy);
    this.last.copy(v.pos);
    if (!this.onWall || travel > 1.5) {
      this.phase = 0;
      travel = 0;
      this.leap = -1;
    }
    this.onWall = true;
    if (speed < 0.01) {
      this.clip = shimmy ? 'ClimbLedge' : 'Climb_Idle_Loop';
      this.sample = shimmy ? 0.19 : 0;
      if (shimmy) this.offset.y = 0.116;
      this.leap = -1;
      return;
    }
    this.side = Math.abs(x) > Math.abs(y);
    this.clip = this.side
      ? x > 0
        ? 'Climb_Left_Loop'
        : 'Climb_Right_Loop'
      : y > 0
        ? 'Climb_Up_Loop'
        : 'Climb_Down_Loop';
    this.stride = this.side ? lateral : vertical;
    this.dir.set(x / speed, y / speed, 0);
    // Above ordinary climb speeds the motor is in its short decaying leap.
    // Play one loaded push, extension and catch, not three frantic cycles.
    if (speed > 6 && this.leap < 0) this.leap = 0;
    if (this.leap >= 0) {
      this.leap += travel;
      const t = clamp(this.leap / 1.46, 0, 1);
      this.push = Math.sin(t * Math.PI);
      this.reach = smoothstep(0.05, 0.42, t) * (1 - smoothstep(0.71, 1, t));
      this.offset.copy(this.dir).multiplyScalar(0.16 * this.reach - 0.11 * Math.sin(Math.PI * clamp(t / 0.27, 0, 1)));
      this.offset.z = -0.12 * this.push;
      this.phase = 0.5 * smoothstep(0, 0.92, t);
      if (t === 1) this.leap = -1;
    } else {
      this.phase = (this.phase + travel / this.stride) % 1;
      // Delay the centre while reaching; accelerate through the pull.
      this.offset.copy(this.dir).multiplyScalar(-0.069 * this.stride * Math.sin(2 * tau * this.phase));
    }
    if (shimmy) this.offset.y += 0.183;
    this.sample = this.phase - 0.044 * Math.sin(2 * tau * this.phase);
    this.weight = 1 - this.push;
  }
  // Preserve UAL's elbow/knee bend plane and wrist/ankle orientation. Solve
  // the two links in actor space; the skin support pass then seats the digits.
  private start = new T.Vector3();
  private mid = new T.Vector3();
  private end = new T.Vector3();
  private axis = new T.Vector3();
  private pole = new T.Vector3();
  private delta = new T.Vector3();
  private q = new T.Quaternion();
  private parent = new T.Quaternion();
  private tip = new T.Quaternion();
  private rotate(bone: T.Object3D, from: T.Vector3, to: T.Vector3) {
    bone.parent!.getWorldQuaternion(this.parent).invert();
    this.q.setFromUnitVectors(
      from.normalize().applyQuaternion(this.parent),
      to.normalize().applyQuaternion(this.parent),
    );
    bone.quaternion.premultiply(this.q);
    bone.updateMatrixWorld(true);
  }
  private solve(wrist: T.Object3D, goal: T.Vector3) {
    const lower = wrist.parent!,
      upper = lower.parent!;
    this.save(upper);
    this.save(lower);
    this.save(wrist);
    wrist.getWorldQuaternion(this.tip);
    const a = this.start.setFromMatrixPosition(upper.matrixWorld),
      b = this.mid.setFromMatrixPosition(lower.matrixWorld),
      c = this.end.setFromMatrixPosition(wrist.matrixWorld);
    const l1 = a.distanceTo(b),
      l2 = b.distanceTo(c);
    const axis = this.axis.subVectors(goal, a);
    const d = clamp(axis.length(), Math.abs(l1 - l2) + 0.001, l1 + l2 - 0.001);
    axis.normalize();
    const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
    const bend = this.pole.subVectors(b, a);
    bend
      .addScaledVector(axis, -bend.dot(axis))
      .setLength(Math.sqrt(Math.max(0, l1 * l1 - along * along)))
      .addScaledVector(axis, along);
    this.rotate(upper, this.delta.subVectors(b, a), bend);
    b.setFromMatrixPosition(lower.matrixWorld);
    c.setFromMatrixPosition(wrist.matrixWorld);
    this.rotate(lower, c.sub(b), this.delta.copy(a).addScaledVector(axis, d).sub(b));
    wrist.quaternion.copy(lower.getWorldQuaternion(this.parent).invert()).multiply(this.tip);
    wrist.updateMatrixWorld(true);
  }
  fit(v: CharacterView, nodes: Record<string, T.Object3D>, fade: number) {
    const mantle = v.anim === 'mantle';
    const ledge = v.anim === 'ledgeHang' || (mantle && this.hanging) || (v.anim === 'shimmy' && !this.weight);
    if (!ledge && !this.weight && !this.push) return;
    for (const s of ['l', 'r'])
      for (const hand of [true, false]) {
        if (ledge && !hand) continue;
        const sign = s === 'l' ? 1 : -1;
        const joint = nodes[(hand ? 'hand_' : 'foot_') + s];
        const contact = hand ? joint : nodes['ball_' + s];
        const grip = this.grip.setFromMatrixPosition(contact.matrixWorld);
        const target = this.target;
        if (ledge) {
          target.set(sign * 0.28, this.lip - v.pos.y - 0.065, BODY_SIZE[v.kind].radius - 0.055);
          target.lerp(grip, mantle ? smoothstep(0.38, 0.55, v.animProgress) : 0);
        } else {
          const leftStance = this.side ? this.dir.x > 0 : this.dir.y < 0;
          const stance = (s === 'l') === (hand ? leftStance : !leftStance);
          const t = (this.phase + (stance ? 0 : 0.5)) % 1;
          const step = (0.25 - t + smoothstep(0.51, 0.99, t)) * this.stride;
          const free = Math.sin(Math.PI * clamp((t - 0.5) * 2, 0, 1));
          target.set(sign * (this.side ? 0.36 : 0.245), hand ? 1.415 : 0.29, grip.z);
          target.addScaledVector(this.dir, step);
          // Arc the free limb around the planted one; leave it off the wall.
          if (v.anim === 'shimmy' && hand) {
            target.y = this.lip - v.pos.y - 0.065 + 0.045 * free;
            target.x = sign * 0.255 + this.dir.x * step;
          } else if (this.side) target.y += 0.1 * free;
          else target.x += sign * (hand ? 0.14 : 0.065) * free;
          target.lerp(grip, 1 - this.weight);
          target.addScaledVector(this.dir, hand ? 0.24 * this.reach : -0.16 * this.push);
        }
        target
          .lerp(grip, 1 - fade)
          .sub(grip)
          .add(this.end.setFromMatrixPosition(joint.matrixWorld));
        this.solve(joint, target);
      }
  }
  clearance(key: string) {
    if (!this.weight && !this.push) return 0;
    const hand = key.startsWith('hand');
    const leftStance = this.side ? this.dir.x > 0 : this.dir.y < 0;
    const stance = key.endsWith('l') === (hand ? leftStance : !leftStance);
    const t = (this.phase + (stance ? 0 : 0.5)) % 1;
    return (
      this.weight * (hand ? 0.082 : 0.115) * Math.sin(Math.PI * clamp((t - 0.5) * 2, 0, 1)) +
      this.push * (hand ? 0.06 : 0.13)
    );
  }
}
