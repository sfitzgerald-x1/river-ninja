import * as T from 'three';
import type { CharacterView, GroundSampler } from '../../core/contract';
import { bodyRadius } from './dimensions';
import { clamp, smoothstep } from '../../core/math';
import { align } from './align';
import { CombatSteps } from './steps';

// UAL at ninja scale: 53 cm between alternating vertical grips, 36 cm sideways.
// The motor owns continuous travel. Sample the performance by *actual* travel,
// then compensate it during stance and catch up during the free reach.
const vertical = 1.06,
  lateral = 0.72;
const tau = 2 * Math.PI;
export const lowStride = 2.4; // metres between successive strikes of the same foot
const pitchAxis = new T.Vector3(1, 0, 0);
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
  // Four three-joint limbs plus the two toe curls carried out of combat.
  private saved = Array.from({ length: 14 }, () => new T.Quaternion());
  private applied = new Array<T.Object3D>(14);
  private count = 0;
  restore() {
    for (let i = 0; i < this.count; i++) this.applied[i].quaternion.copy(this.saved[i]);
    this.count = 0;
  }
  private save(bone: T.Object3D) {
    this.applied[this.count] = bone;
    this.saved[this.count++].copy(bone.quaternion);
  }
  blendToe(toe: T.Object3D, curl: T.Quaternion, hold: number) {
    this.save(toe);
    toe.quaternion.slerp(curl, hold);
  }
  private readonly stance = Array.from({ length: 2 }, () => ({
    lock: false,
    point: new T.Vector3(),
    rotation: new T.Quaternion(),
    curl: new T.Quaternion(),
    step: 0,
    braking: false,
    outgoing: false,
  }));
  private readonly origin = new T.Vector3();
  private readonly ankle = new T.Vector3();
  private moving = false;
  private steps?: CombatSteps;
  get sink() {
    return this.steps?.sink ?? 0;
  }
  releaseFootLocks() {
    for (const foot of this.stance) {
      foot.lock = foot.braking = foot.outgoing = false;
      foot.step = 0;
    }
  }
  // Plant in world XZ, never in the actor's turning frame. Keep the authored
  // vertical roll of the shoe; release on lift, teleport or an unreachable step.
  plant(
    v: CharacterView,
    nodes: Record<string, T.Object3D>,
    yaw: number,
    active: boolean,
    fade: number,
    dt: number,
    lowRun = 0,
    phase = 0,
    ground?: GroundSampler,
  ) {
    const steps = v.kind === 'player' ? (this.steps ??= new CombatSteps()) : undefined;
    const stepping = steps?.update(v, nodes, yaw, dt, v.pos.x - this.origin.x, v.pos.z - this.origin.z, this);
    const travel = this.origin.distanceToSquared(v.pos);
    this.origin.copy(v.pos);
    if (stepping) {
      // Seed the gait solver so running straight out of an attack doesn't
      // drop a plant on the first frame of the outgoing crossfade.
      this.moving = true;
      for (let i = 0; i < 2; i++) {
        const state = this.stance[i];
        state.step = 0;
        state.braking = false;
        const toe = i ? nodes.ball_r : nodes.ball_l;
        state.point.setFromMatrixPosition(toe.matrixWorld);
        toe.parent!.getWorldQuaternion(state.rotation).premultiply(this.q.setFromAxisAngle(T.Object3D.DEFAULT_UP, yaw));
        state.curl.copy(toe.quaternion);
        // Keep *both* rendered shoes. The rear toe can already be lifting
        // off an extended support when the lead toe finishes its arc.
        state.lock = state.point.y < 0.03;
        state.outgoing = true;
        state.point.applyAxisAngle(T.Object3D.DEFAULT_UP, yaw);
        state.point.x += v.pos.x;
        state.point.z += v.pos.z;
      }
    } else {
      if (lowRun) this.lowGait(v, nodes, yaw, phase, lowRun, ground);
      else this.gait(v, nodes, yaw, active, fade, dt, travel);
      steps?.remember(v, nodes, yaw);
    }
  }
  // Carry for 40% of the cycle, floating briefly between supports. In
  // stance the shoe travels backwards by exactly the motor's advance;
  // recover the entire stride while the free leg is folded clear.
  private lowGait(
    v: CharacterView, nodes: Record<string, T.Object3D>, yaw: number, phase: number, weight: number, ground?: GroundSampler,
  ) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    this.moving = true;
    for (let i = 0; i < 2; i++) {
      const side = i ? -1 : 1, ankle = i ? nodes.foot_r : nodes.foot_l, toe = i ? nodes.ball_r : nodes.ball_l;
      const t = (phase + i * 0.5) % 1, u = clamp((t - 0.4) / 0.6, 0, 1);
      const arc = Math.sin(Math.PI * u);
      const fore = 0.39 + lowStride * (smoothstep(0.06, 0.94, u) - t);
      const roll = 0.82 * smoothstep(0.06, 0.49, -fore);
      // Swing through the same narrow lane as the landing, not around the hip.
      const goal = this.target.set(side * 0.065, 0.015 + 0.17 * arc, fore);
      // Blend the free shoe, not a support already carrying weight.
      if (weight < 1) goal.lerp(this.grip.setFromMatrixPosition(toe.matrixWorld), 1 - weight);
      const lock = this.stance[i];
      lock.step = 0;
      lock.outgoing = lock.braking = false;
      let x = v.pos.x + c * goal.x + s * goal.z, z = v.pos.z - s * goal.x + c * goal.z;
      if (goal.y < 0.04) {
        if (!lock.lock || Math.hypot(x - lock.point.x, z - lock.point.z) > 0.38) {
          lock.point.set(x, 0, z);
          lock.lock = true;
        }
        x = lock.point.x;
        z = lock.point.z;
        const dx = x - v.pos.x, dz = z - v.pos.z;
        goal.x = c * dx - s * dz;
        goal.z = s * dx + c * dz;
      } else lock.lock = false;
      // Read the tread under this shoe. A raised support on a descent
      // must bend its own knee, never raise the whole body off the path.
      const tread = ground?.(x, z, v.pos.y);
      let slope = 0;
      if (tread) {
        goal.y += weight * clamp(tread.y - v.pos.y, -0.2, 0.2);
        const n = tread.normal;
        slope = clamp(Math.atan2(n.x * s + n.z * c, n.y), -0.42, 0.42) * (1 - arc);
      }
      const rotation = this.q.setFromAxisAngle(T.Object3D.DEFAULT_UP, side * 0.04)
        .multiply(this.parent.setFromAxisAngle(pitchAxis, 2.106 + roll + slope));
      if (weight < 1) rotation.slerp(ankle.getWorldQuaternion(this.parent), 1 - weight);
      const scale = this.ankle.setFromMatrixColumn(ankle.matrixWorld, 1).length();
      goal.sub(this.ankle.copy(toe.position).multiplyScalar(scale).applyQuaternion(rotation));
      const curl = (0.536 + roll * (1 - arc)) / 2;
      this.blendToe(toe, this.parent.set(0, -Math.cos(curl), Math.sin(curl), 0), weight);
      // Bend forward in the YZ plane. A fixed +Z pole can flip sideways
      // when the heel rises level with the hip on a downhill recovery.
      const hip = this.grip.setFromMatrixPosition(ankle.parent!.parent!.matrixWorld);
      const bend = this.ankle.set(0, goal.z - hip.z, hip.y - goal.y);
      this.solve(ankle, goal, true, bend, rotation);
    }
  }
  private gait(
    v: CharacterView,
    nodes: Record<string, T.Object3D>,
    yaw: number,
    active: boolean,
    fade: number,
    dt: number,
    travel: number,
  ) {
    this.moving = active && travel <= 1 && (travel > 1e-10 || this.moving);
    if (!this.moving) return this.releaseFootLocks();
    const cos = Math.cos(yaw),
      sin = Math.sin(yaw);
    // A walk has no flight phase. Transfer the trailing shoe into the clip
    // first; hold the lead toe in the arena until its partner lands. Decide
    // before solving either side so the transfer is independent of loop order.
    const [left, right] = this.stance;
    let support = -1;
    if (v.anim === 'walk' && left.outgoing && right.outgoing) {
      const lead = (left.point.x - right.point.x) * sin + (left.point.z - right.point.z) * cos;
      if (left.step || !left.lock) support = 1;
      else if (right.step || !right.lock) support = 0;
      else support = lead > 0 ? 0 : 1;
    }
    for (let i = 0; i < 2; i++) {
      const state = this.stance[i],
        toe = i ? nodes.ball_r : nodes.ball_l,
        ankle = i ? nodes.foot_r : nodes.foot_l;
      const foot = this.grip.setFromMatrixPosition(toe.matrixWorld);
      if (v.anim !== 'run' && v.anim !== 'walk' && v.anim !== 'sprint') state.outgoing = false;
      if (state.outgoing) state.lock = true;
      // The sprint-exit clip starts with the feet reversed on some strides.
      // Step over to the braking stance instead of dragging the toes across it.
      if (v.anim === 'skid' && fade < 1) {
        const step = Math.sin(Math.PI * fade);
        const lead = i === 0 ? fade : 1 - fade;
        const lift = (0.05 + 0.024 * lead) * step - foot.y;
        if (lift > 0) {
          state.lock = false;
          state.step = 0;
          this.target.setFromMatrixPosition(ankle.matrixWorld);
          this.target.y += lift;
          this.solve(ankle, this.target);
          continue;
        }
      }
      // The unguided run clip can be half a stride out of phase here.
      // Push off from the last combat plant, even when the clip is midair.
      if (foot.y > 0.085 && state.step === 0 && !state.outgoing) {
        state.lock = false;
        continue;
      }
      const x = v.pos.x + foot.x * cos + foot.z * sin,
        z = v.pos.z - foot.x * sin + foot.z * cos;
      if (!state.lock) {
        // Carry a braking plant into idle, but don't start new idle locks.
        if (v.anim === 'idle') continue;
        // The leading shoe rolls onto its outside edge as the skid settles.
        const braking = v.anim === 'skid';
        const slowBrake = braking && v.vel.x * v.vel.x + v.vel.z * v.vel.z < 5 * 5;
        // The jog touches at 22–28 mm. Catch the crouched toe just before
        // vertical compression rolls the shoe flat, not a frame afterwards.
        if (foot.y < (slowBrake ? 0.032 : v.anim === 'run' || v.anim === 'sneak' ? 0.03 : 0.017)) {
          state.lock = true;
          state.braking = braking;
          state.point.x = x;
          state.point.z = z;
        }
        continue;
      }
      const dx = state.point.x - x,
        dz = state.point.z - z,
        d2 = dx * dx + dz * dz;
      // A pivot may turn through several gait clips while the toe is down.
      // If it runs out of reach, lift before releasing its world-space anchor.
      // Keep the same step clock across skid → walk → run → sprint.
      let w = 1 - smoothstep(0.032, 0.085, foot.y),
        dy = 0;
      // Sprint_Exit leaves the left toe behind the hips. Let the leading
      // shoe push off first while this foot supports the initial turn.
      const pivot = state.braking && i === 0 && this.stance[1].lock && this.stance[1].step < 0.19;
      // At full sneak the left toe crosses 24 cm mid-stance and reaches
      // 28 cm just before push-off. Don't take a recovery step while the
      // other foot is still in the air. Keep the anchor until toe-off.
      const reach = pivot ? 0.64 : v.anim === 'sneak' ? 0.32 : 0.24;
      if (i === support) {
        w = 1;
        dy = state.point.y - foot.y;
      } else if (state.outgoing || state.step > 0 || (d2 > reach * reach && foot.y < 0.032)) {
        const t = (state.step = Math.min(1, state.step + dt / 0.14));
        const lift = Math.sin(Math.PI * t);
        if (state.outgoing) {
          // Start the quadratic at full weight after the planted toe lifts.
          const hold = state.point.y < 0.03 ? 0.12 : 0;
          const remaining = Math.min(1, (1 - t) / (1 - hold));
          w = remaining * remaining;
        } else w = 1 - smoothstep(0.11, 1, t);
        const arc = 0.014 + 0.135 * lift;
        dy = Math.max(0, arc - foot.y);
        if (state.outgoing) dy = Math.max(arc, foot.y + (state.point.y - foot.y) * w) - foot.y;
        if (t === 1) {
          state.outgoing = false;
          state.step = 0;
          state.braking = false;
          state.lock = foot.y < (v.anim === 'run' ? 0.03 : 0.017);
          if (state.lock) {
            state.point.x = x;
            state.point.z = z;
          }
        }
      } else if (foot.y < 0.016) dy = 0.016 - foot.y;
      this.target.set((dx * cos - dz * sin) * w, dy, (dx * sin + dz * cos) * w);
      if (state.outgoing && v.anim === 'walk') {
        // Keep the whole shoe, not just its marker. A mid-swing clip can
        // otherwise pitch the heel through the ground around the pinned toe.
        const hold = 1 - smoothstep(0, 1, state.step);
        const plant = this.parent.setFromAxisAngle(T.Object3D.DEFAULT_UP, -yaw).multiply(state.rotation);
        const rotation = ankle.getWorldQuaternion(this.q).slerp(plant, hold);
        this.blendToe(toe, state.curl, hold);
        const scale = this.ankle.setFromMatrixColumn(ankle.matrixWorld, 1).length();
        this.target.add(foot).sub(this.ankle.copy(toe.position).multiplyScalar(scale).applyQuaternion(rotation));
        this.solve(ankle, this.target, i === support, undefined, rotation);
      } else {
        this.solve(
          ankle,
          this.target.add(this.ankle.setFromMatrixPosition(ankle.matrixWorld)),
          (state.braking || v.anim === 'throw' || v.anim === 'cast') && w === 1,
        );
      }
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
    align(this.q, from.applyQuaternion(this.parent), to.applyQuaternion(this.parent));
    bone.quaternion.premultiply(this.q);
    bone.updateMatrixWorld(true);
  }
  // Law of cosines: write the upper link and reachable endpoint to scratch.
  // Keeping the triangle math separate from the matrix updates lets the JIT
  // inline the scalar vector operations without boxing intermediate results.
  private triangle(goal: T.Vector3, braking: boolean, pole?: T.Vector3) {
    const a = this.start,
      b = this.mid;
    const bend = this.pole.subVectors(b, a);
    const second = this.delta.subVectors(this.end, b);
    const l1sq = bend.lengthSq(),
      l2sq = second.lengthSq();
    const l1 = Math.sqrt(l1sq),
      l2 = Math.sqrt(l2sq);
    const axis = this.axis.subVectors(goal, a);
    // Interpolation can move the hip beyond a planted ankle's reach before
    // the pivot step starts. Lift vertically first, preserving the world XZ.
    if (braking && axis.y < 0) {
      const reach = l1 + l2 - 0.001;
      const drop = Math.sqrt(Math.max(0, reach * reach - axis.x * axis.x - axis.z * axis.z));
      axis.y = Math.max(axis.y, -drop);
    }
    const distance = Math.sqrt(axis.lengthSq());
    const d = clamp(distance, Math.abs(l1 - l2) + 0.001, l1 + l2 - 0.001);
    axis.multiplyScalar(1 / (distance || 1));
    const along = (l1sq - l2sq + d * d) / (2 * d);
    if (pole) bend.copy(pole);
    bend.addScaledVector(axis, -bend.dot(axis));
    const k = Math.sqrt(Math.max(0, l1sq - along * along) / (bend.lengthSq() || 1));
    bend.multiplyScalar(k).addScaledVector(axis, along);
    axis.multiplyScalar(d).add(a);
  }
  solveLocal(wrist: T.Object3D, goal: T.Vector3, elbow: T.Vector3) {
    this.save(wrist.parent!.parent!);
    this.save(wrist.parent!);
    this.save(wrist);
    this.reachLocal(wrist, goal, elbow);
  }
  solve(wrist: T.Object3D, goal: T.Vector3, braking = false, pole?: T.Vector3, orientation?: T.Quaternion) {
    const lower = wrist.parent!,
      upper = lower.parent!;
    this.save(upper);
    this.save(lower);
    this.save(wrist);
    this.reachJoint(wrist, goal, braking, pole, orientation);
  }
  // A wrist returning from the high guard has an exact shoulder-space
  // solution. Solve there: the Shogun is compressed differently on X and Z,
  // so repeating a world-space triangle can miss his own hand by 27 mm.
  reachLocal(wrist: T.Object3D, goal: T.Vector3, elbow: T.Vector3) {
    const lower = wrist.parent!,
      upper = lower.parent!;
    const a = this.start.copy(upper.position);
    const b = this.mid.copy(lower.position).applyMatrix4(upper.matrix);
    this.end.copy(wrist.position).applyMatrix4(lower.matrix).applyMatrix4(upper.matrix);
    this.tip.multiplyQuaternions(upper.quaternion, lower.quaternion).multiply(wrist.quaternion);
    this.triangle(goal, false, elbow.sub(a));
    upper.quaternion.premultiply(align(this.q, b.sub(a), this.pole));
    const direction = this.axis.sub(a).sub(this.pole).applyQuaternion(this.parent.copy(upper.quaternion).invert());
    lower.quaternion.premultiply(
      align(this.q, this.delta.copy(wrist.position).applyQuaternion(lower.quaternion), direction),
    );
    wrist.quaternion
      .copy(this.parent.multiplyQuaternions(upper.quaternion, lower.quaternion).invert())
      .multiply(this.tip);
    upper.updateMatrixWorld(true);
  }
  // UpperBlend already saved the entire subtree. Do not push a second
  // copy onto the four-limb restore stack when fitting its blended wrists.
  reachJoint(wrist: T.Object3D, goal: T.Vector3, braking = false, pole?: T.Vector3, orientation?: T.Quaternion) {
    const lower = wrist.parent!,
      upper = lower.parent!;
    if (orientation) this.tip.copy(orientation);
    else wrist.getWorldQuaternion(this.tip);
    const a = this.start.setFromMatrixPosition(upper.matrixWorld),
      b = this.mid.setFromMatrixPosition(lower.matrixWorld),
      c = this.end.setFromMatrixPosition(wrist.matrixWorld);
    this.triangle(goal, braking, pole);
    this.rotate(upper, this.delta.subVectors(b, a), this.pole);
    b.setFromMatrixPosition(lower.matrixWorld);
    c.setFromMatrixPosition(wrist.matrixWorld);
    this.rotate(lower, c.sub(b), this.axis.sub(b));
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
          target.set(sign * 0.28, this.lip - v.pos.y - 0.065, bodyRadius(v) - 0.055);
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
