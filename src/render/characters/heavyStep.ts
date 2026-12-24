import * as T from 'three';
import type { CharacterView, GroundSampler } from '../../core/contract';
import { angleDiff, clamp, damp, smoothstep } from '../../core/math';
import type { Contacts } from './contacts';
import { towerStride } from './towerEntrance';

const up = new T.Vector3(0, 1, 0), right = new T.Vector3(1, 0, 0);

class Boot {
  lifted = false;
  toeY = NaN;
  point = new T.Vector3(); // world XZ, lift above the actor's ground
  from = new T.Vector3();
  goal = new T.Vector3();
  target = new T.Vector3();
  angle = 0;
  start = 0;
  rotation = new T.Quaternion();
  landing = new T.Vector3();
  facing = 0;
  // GroundSampler allocates. Keep a local contact plane for the life of a
  // plant; refresh only on landing, a new patch, or a change of floor.
  private origin = new T.Vector3(Infinity, 0, 0);
  private normal = new T.Vector3();
  private landed = false;
  private sampledAt = 0;
  ground(sample: GroundSampler, x: number, z: number, y: number, local: T.Vector3) {
    const planted = this.point.y < 1e-5;
    const dx = x - this.origin.x, dz = z - this.origin.z;
    if ((planted && !this.landed) || dx * dx + dz * dz > 0.0625 || Math.abs(y - this.sampledAt) > 0.45) {
      const floor = sample(x, z, y);
      this.sampledAt = y;
      this.origin.set(x, floor.y, z);
      this.normal.copy(floor.normal);
    }
    this.landed = planted;
    const n = local.copy(this.normal);
    if (n.y < 0.6) n.copy(up);
    const offset = this.origin.y - y - ((x - this.origin.x) * n.x + (z - this.origin.z) * n.z) / n.y;
    // Don't chase a deep ravine or put a toe on an overhead platform.
    if (!Number.isFinite(offset) || Math.abs(offset) > 0.4) {
      n.copy(up);
      return 0;
    }
    return offset + 0.111 * (1 / n.y - 1);
  }
}

/** One support in arena space, one free foot. Predict only the landing,
 * never the support. A turn costs travel even with a stationary motor. */
export class HeavyStep {
  constructor(private readonly strideGait = true) {}
  private boots = [new Boot(), new Boot()];
  private first = false;
  private apex = 0;
  private interrupt = 0;
  private hipY = NaN;
  private pelvis = new T.Vector3();
  private dt = 0;
  private brace = false;
  get bracing() { return this.brace; }
  private last = new T.Vector3();
  private point = new T.Vector3();
  private pole = new T.Vector3();
  private ankle = new T.Vector3();
  private pitch = new T.Quaternion();
  private yaw?: number;
  private rate = 0;
  private vx = 0;
  private vz = 0;
  private phase = 1;
  private duration = 0;
  private free = -1;
  private cross = 0;
  private flight = 0;
  private marching = false;
  private incline = 0;
  private impact = 1;
  recoil = 0;
  split = 0;
  sink = 0;
  // Side of this frame's touchdown, using the snow-contact convention.
  stomp: -1 | 0 | 1 = 0;
  weight = 0;
  drive = 0;
  turn = 0;

  tower(v: CharacterView, t: number, yaw: number) {
    this.yaw = yaw;
    this.last.copy(v.pos);
    this.marching = false;
    this.phase = this.impact = 1;
    this.free = -1;
    this.hipY = NaN; this.brace = false; this.dt = 0;
    this.flight = this.interrupt = this.rate = this.vx = this.vz = this.stomp = 0;
    this.drive = this.turn = this.weight = this.split = this.recoil = 0;
    this.sink = towerStride(v, t, yaw, this.boots);
  }

  update(v: CharacterView, dt: number, yaw: number, launch: number) {
    this.stomp = 0;
    const dx = v.pos.x - this.last.x, dz = v.pos.z - this.last.z;
    const rise = v.pos.y - this.last.y;
    const reset = this.yaw === undefined || dx * dx + dz * dz > 2.25 || Math.abs(rise) > .6;
    if (reset) {
      for (const b of this.boots) b.toeY = NaN;
      this.hipY = NaN;
      this.interrupt = 0;
      this.marching = false;
    }
    this.dt = dt;
    const delta = reset ? 0 : angleDiff(this.yaw!, yaw);
    this.yaw = yaw;
    const grade = reset ? 0 : Math.abs(v.pos.y - this.last.y) / Math.max(0.001, Math.hypot(dx, dz));
    this.incline = Math.max(smoothstep(0.07, 0.27, grade), this.incline - 2 * dt);
    // Previous IK samples are actor-local. Rebase them before bounding
    // vertical travel so the step-up of the root isn't added a second time.
    if (!reset && rise && v.grounded && this.strideGait) {
      this.pelvis.y -= rise;
      for (const b of this.boots) b.toeY -= rise;
    }
    this.last.copy(v.pos);
    if (reset) {
      this.phase = 1;
      this.impact = 1;
      this.split = this.sink = this.recoil = 0;
      this.free = -1;
      this.flight = this.rate = this.vx = this.vz = this.weight = this.drive = 0;
    } else if (dt === 0) return;
    // The charge moves up to 4.1 metres in a single bound. Don't feed
    // that velocity back into the landing predictor after a wall stop.
    const flying = launch > 0 || this.flight > 0;
    const inv = reset || flying ? 0 : 1 / dt;
    this.vx = damp(this.vx, dx * inv, 29, dt);
    this.vz = damp(this.vz, dz * inv, 29, dt);
    this.rate = damp(this.rate, clamp(delta * inv, -8, 8), 23, dt);
    this.turn = this.rate * 0.053;
    const speed = Math.hypot(this.vx, this.vz);
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    const sideSpeed = this.vx * cos - this.vz * sin;
    const pace = clamp(speed / 3.2, 0, 1);
    this.drive = damp(this.drive, clamp((this.vx * sin + this.vz * cos) / 3.2, -1, 1), 15, dt);
    const turning = Math.abs(this.rate);
    const lateral = smoothstep(0.35, 1.6, Math.abs(sideSpeed));
    const walking = v.anim === 'walk' || v.anim === 'run' || v.anim === 'idle';
    this.brace = !reset && (this.marching || this.brace) &&
      (v.anim === 'windup' || v.anim === 'stagger' || v.anim === 'hurt');
    const march = this.strideGait && walking && !flying && (speed > 0.22 || turning > 0.32);
    // An interrupted stride descends from the pose on screen, not from
    // the same phase of the much shorter combat shuffle.
    if (this.marching && this.phase < 1 && !flying && (this.interrupt > 0 || !walking ||
        Math.hypot(dx, dz) * inv < 0.12 && speed > 0.55 && turning < 0.6)) {
      const b = this.boots[this.free];
      if (!this.interrupt) {
        b.from.copy(b.point);
        b.start = b.angle;
        const side = this.free ? 1 : -1;
        const depth = v.anim === 'stagger' || v.anim === 'hurt' ? -0.42 : 0.16;
        b.landing.set(v.pos.x + side * 0.2 * cos + depth * sin, 0, v.pos.z - side * 0.2 * sin + depth * cos);
        b.facing = yaw + side * 0.035;
      }
      this.interrupt = Math.min(1, this.interrupt + dt / (8 / 60));
      const u = smoothstep(0, 1, this.interrupt);
      b.point.lerpVectors(b.from, b.landing, u);
      // A barely lifted boot still needs clearance to change its landing.
      b.point.y = Math.max(b.point.y, 0.055 * Math.sin(Math.PI * this.interrupt));
      b.angle = b.start + u * angleDiff(b.start, b.facing);
      this.weight = damp(this.weight, 0, 18, dt);
      this.split = damp(this.split, 0, 18, dt);
      this.sink = damp(this.sink, 0, 18, dt);
      this.recoil = 0;
      if (this.interrupt === 1) {
        this.interrupt = 0;
        this.marching = false;
        this.phase = 1;
      }
      return;
    }
    if (!march) {
      this.recoil = 0;
      this.split = damp(this.split, 0, 18, dt);
      this.sink = damp(this.sink, 0, 18, dt);
    }
    this.impact = march ? this.impact + dt : 1;
    const length = 1.33 - 0.42 * this.incline;
    const turnout = march ? 0.035 : 0.19;
    const radius = march ? 0.14 : 0.235 - 0.073 * pace - 0.05 * lateral;
    const stride = 0.251 * (1 - pace) + 0.16 * lateral;
    const stance = 0.034 - 0.105 * pace;
    let lag = 0, worst = 0;
    for (let i = 0; i < 2; ++i) {
      const b = this.boots[i], s = i ? 1 : -1;
      const x = s * radius, z = s * stride + stance;
      b.goal.set(v.pos.x + x * cos + z * sin, 0, v.pos.z + z * cos - x * sin);
      if (reset) {
        b.lifted = false;
        b.toeY = NaN;
        b.point.copy(b.goal);
        b.angle = yaw + s * turnout;
      }
      const error = b.point.distanceTo(b.goal) + 0.17 * Math.abs(angleDiff(b.angle, yaw + s * turnout));
      const priority = error * (i === this.free && turning > 0.5 ? 0.45 : 1);
      if (priority > worst) {
        worst = priority;
        lag = i;
      }
    }
    if (flying) {
      // In the last part of the tell the rear leg pushes off. Tuck the
      // trailing boot and put the lead heel out to catch the landing.
      if (!this.flight) {
        for (const b of this.boots) {
          b.from.copy(b.point).sub(this.point.set(v.pos.x, 0, v.pos.z)).applyAxisAngle(up, -yaw);
          b.start = b.angle;
        }
      }
      // The landing cut has its own clock. Set the front heel by
      // contact, independent of the display rate or hit-stop.
      const cutting = v.anim === 'attack';
      this.flight = launch ? 1 : cutting ? 1 - smoothstep(0, 0.5, v.animProgress)
        : v.anim === 'recover' ? 1 - smoothstep(0, 0.14, v.animProgress)
        : Math.max(0, this.flight - dt / 0.14);
      for (let i = 0; i < 2; ++i) {
        const b = this.boots[i], s = i ? 1 : -1;
        if (launch) {
          // The heel unfolds ahead of the knee; the rear toe leaves last.
          const p = v.anim === 'thrust' ? smoothstep(0, 1, v.animProgress) : 0;
          const reach = this.point.set(s * 0.168, i ? 0.253 - 0.18 * p : 0.127 + 0.158 * p,
            i ? 0.35 + 0.37 * p : -0.515 - 0.112 * p);
          b.landing.copy(b.point.lerpVectors(b.from, reach, launch));
        } else {
          const lift = cutting && i ? 1 - smoothstep(0, 1 / 3, v.animProgress) : this.flight;
          b.point.set(s * 0.235, 0, s * 0.251 + 0.034).lerp(b.landing, lift);
        }
        b.point.applyAxisAngle(up, yaw);
        b.point.x += v.pos.x;
        b.point.z += v.pos.z;
        b.angle = yaw + s * 0.19 + (launch ? angleDiff(yaw + s * 0.19, b.start) * (1 - launch) : 0);
      }
      this.phase = 1;
      this.weight = damp(this.weight, 0, 20, dt);
      return;
    }
    const travel = Math.max(speed, Math.hypot(dx, dz) * inv) + 0.28 * (march ? Math.max(0, turning - 0.6) : turning);
    if (this.phase === 1 && dt > 0 && worst > (travel > 0.2 ? 0.068 : 0.115)) {
      // Alternate on a steady march: the new heel is ahead of the hip
      // by as much as the old one trails it. Distance alone can pick it twice.
      if (this.marching && (v.anim === 'stagger' || v.anim === 'hurt')) {
        const spacing = this.point.subVectors(this.boots[1].point, this.boots[0].point);
        lag = spacing.x * sin + spacing.z * cos > 0 ? 1 : 0;
      } else if (march && this.marching && this.free >= 0 && turning < 2) lag = 1 - this.free;
      else if (march && speed > 0.5 && !this.marching) {
        const spacing = this.point.subVectors(this.boots[1].point, this.boots[0].point);
        lag = spacing.x * this.vx + spacing.z * this.vz > 0 ? 0 : 1;
      }
      this.first = march && !this.marching;
      this.marching = march;
      this.apex = this.first ? 0.155 : 0.225 + 0.04 * pace - 0.08 * smoothstep(2, 5, turning);
      this.free = lag;
      const b = this.boots[lag];
      b.from.copy(b.point);
      b.start = b.angle;
      this.phase = 0;
      this.cross = smoothstep(1.2, 3.4, turning);
      // A dead start has less support travel than a rolling stride.
      const support = this.boots[1 - lag].point;
      const lead = ((support.x - v.pos.x) * this.vx + (support.z - v.pos.z) * this.vz) / (speed + 0.01);
      const supportOffset = (1 - 2 * lag) * radius * sideSpeed / (speed + 0.01);
      const strideLength = Math.min(0.69 - 0.13 * lateral, 0.44 + lead + speed * dt);
      const duration = march
        ? clamp(Math.min(length, (this.first ? 0.58 : 0.84) + lead - supportOffset + speed * dt) / (travel + 0.01), 0.14,
          2 / 3 - 0.24 * this.cross)
        : clamp(strideLength / (travel + 0.01), 0.085, travel < 0.35 ? 0.17 : 0.285 - 0.105 * this.cross);
      this.duration = Math.max(1, Math.round(duration / dt)) * dt;
    }
    if (this.phase === 1) {
      this.weight = damp(this.weight, 0, 16, dt);
      return;
    }
    const b = this.boots[this.free], s = this.free ? 1 : -1;
    // Speeding up must shorten the free arc before the support runs out of leg.
    const longer = this.marching && march;
    // Budget the remaining arc against current support travel. Never skip
    // the descent to rescue a prediction made before acceleration.
    let rate = Math.max(1 / this.duration, travel / (longer ? 1.42 : 0.7));
    if (longer && speed > 0.5) {
      const support = this.boots[1 - this.free].point;
      const behind = ((v.pos.x - support.x) * this.vx + (v.pos.z - support.z) * this.vz) / speed;
      const room = (this.first ? 0.58 : 0.84) - 0.24 * smoothstep(1.5, 4.5, turning) - behind + s * radius * sideSpeed / speed;
      rate = Math.max(rate, (1 - this.phase) * speed / Math.max(dt * speed, room + dt * speed));
    }
    // Accelerating a turn must not erase the downswing in one frame.
    if (longer && this.phase > 0.42) rate = Math.min(rate, Math.max(1 / this.duration, this.first ? 4.4 : 3.27));
    this.phase = Math.min(1, this.phase + dt * rate);
    if (this.phase > 1 - 1e-8) this.phase = 1;
    const h = this.phase, lift = Math.sin(Math.PI * h);
    // A constant-speed passing phase between short ease-in/out ramps.
    const ramp = 0.16, scale = 2 * ramp * (1 - ramp);
    const t = h < ramp ? h * h / scale : h > 1 - ramp ? 1 - (1 - h) ** 2 / scale : (h - ramp / 2) / (1 - ramp);
    // At touchdown place the ankle half a step ahead of the pelvis.
    // It then stays in world space until the opposite heel lands.
    const ahead = longer ? Math.min((1 - h) / rate, 0.32) + Math.min(1 / 3, (length / 2 - 0.23 * smoothstep(1.5, 4.5, turning)) / (speed + 0.01))
      : Math.min((1 - h) * this.duration + Math.min(0.122, 0.34 / (speed + 0.01)), 1 / (speed + 0.01));
    const angle = yaw + this.rate * Math.min(ahead, longer ? 0.5 * this.duration + (1 - h) * this.duration : ahead);
    // Cross the centreline with the raised boot, passing in the opposite
    // depth lane from its partner. Land facing into the next rotation.
    const across = s * radius;
    const depth = longer ? -0.015 - 0.082 * smoothstep(1.5, 3.2, this.drive * 3.2) + s * (0.16 * lateral + 0.18 * (1 - smoothstep(0, 1, speed))) : s * stride + stance;
    b.goal.set(v.pos.x + this.vx * ahead + across * Math.cos(angle) + depth * Math.sin(angle), 0,
      v.pos.z + this.vz * ahead + depth * Math.cos(angle) - across * Math.sin(angle));
    // Finish the heel roll over a fixed point. Re-predicting the last
    // few centimetres from a braking motor looks like skating.
    if (h < (longer ? 0.94 : 0.86) || h <= dt / this.duration) {
      b.landing.copy(b.goal);
      b.facing = angle + s * turnout;
    }
    b.point.lerpVectors(b.from, b.landing, t);
    const cross = s * lift * lift * this.cross;
    b.point.x += cross * (-0.18 * cos + 0.12 * sin);
    b.point.z += cross * (0.18 * sin + 0.12 * cos);
    if (longer) {
      const spread = this.boots[1].point.z - this.boots[0].point.z;
      const across = this.boots[1].point.x - this.boots[0].point.x;
      const reach = clamp((spread * cos + across * sin) / 1.32, -1, 1);
      this.split = -0.18 * reach;
      if (h === 1 && v.grounded) this.impact = 0;
      // Catch the weight first, then let the cuirass follow the pelvis.
      const beat = this.impact;
      // Gather before the planted hip swings over the outside leg on a
      // tight pivot. Doing this at full extension lifts the support toe.
      const gather = 0.043 * smoothstep(2, 5, turning) * pace * smoothstep(0.52, 0.85, h);
      this.sink = 0.11 * reach * reach + gather + 0.047 * smoothstep(0, 0.04, beat) * (1 - smoothstep(0.04, 0.18, beat));
      this.recoil = 0.054 * smoothstep(0.02, 0.08, beat) * (1 - smoothstep(0.08, 0.22, beat));
    }
    b.point.y = longer ? this.apex * smoothstep(0, 0.42, h) * (1 - smoothstep(0.6, 1, h))
      : (0.102 + 0.047 * pace + 0.078 * this.cross) * lift;
    b.angle = b.start + t * angleDiff(b.start, b.facing);
    this.weight = damp(this.weight, -s * lift * (longer ? 0.19 : 1), 22, dt);
  }

  // The fall clip starts with both feet flat. Hand the last airborne
  // ankle and pelvis to it over the same interval as a hard brake.
  fall(v: CharacterView, scene: T.Object3D, n: Record<string, T.Object3D>, ik: Contacts) {
    if (!Number.isFinite(this.hipY) || v.animTime >= 0.15 || !this.marching) return;
    this.stomp = 0;
    const mix = smoothstep(0, 0.15, v.animTime);
    scene.position.y += (this.hipY - scene.position.y) * (1 - mix);
    scene.updateMatrixWorld(true);
    for (let i = 0; i < 2; i++) {
      const b = this.boots[i], foot = i ? n.foot_l : n.foot_r;
      const anchor = this.ankle.subVectors(this.last, v.pos).applyAxisAngle(up, -this.yaw!).add(b.target);
      const goal = this.point.setFromMatrixPosition(foot.matrixWorld).lerp(anchor, 1 - mix);
      b.point.copy(goal).applyAxisAngle(up, this.yaw!).add(v.pos);
      foot.matrixWorld.decompose(this.ankle, this.pitch, this.pole);
      this.pitch.slerp(b.rotation, 1 - mix);
      ik.solve(foot, goal, true, this.pole.set(i ? 0.45 : -0.45, 0, 1), this.pitch);
    }
  }

  // Keep the original short-step clock running under the march. Rejoin it
  // during the tell so that all live attacks use their authored support,
  // weight and hand placement, regardless of how the walk was interrupted.
  join(guard: HeavyStep, amount: number) {
    // At high refresh rates the first blend sample can coincide with
    // touchdown. Let plant() read that sole before starting the shuffle.
    if (amount <= 0 || (amount < 1 && (this.interrupt || this.boots[0].lifted || this.boots[1].lifted))) return;
    this.weight += (guard.weight - this.weight) * amount;
    this.sink *= 1 - amount;
    this.recoil *= 1 - amount;
    this.split *= 1 - amount;
    for (let i = 0; i < 2; i++) {
      const b = this.boots[i], target = guard.boots[i];
      const distance = this.bracing ? b.point.distanceTo(target.point) : 0;
      b.point.lerp(target.point, amount);
      // Changing stance requires a step even when both clocks happen
      // to have the same side down.
      if (amount < 1) b.point.y = Math.max(b.point.y, Math.min(0.09, distance) * Math.sin(Math.PI * amount));
      b.angle += angleDiff(b.angle, target.angle) * amount;
      if (amount === 1) b.lifted = false;
    }
    if (amount === 1) {
      this.marching = false;
      this.phase = guard.phase;
      this.duration = guard.duration;
      this.free = guard.free;
      this.cross = guard.cross;
      this.interrupt = 0;
      for (let i = 0; i < 2; i++) {
        const b = this.boots[i], other = guard.boots[i];
        b.from.copy(other.from);
        b.landing.copy(other.landing);
        b.facing = other.facing;
        b.start = other.start;
      }
    }
  }

  plant(
    v: CharacterView, scene: T.Object3D, n: Record<string, T.Object3D>, ik: Contacts, release: number,
    sample?: GroundSampler,
  ) {
    const dt = this.dt;
    const continuous = v.anim === 'idle' || v.anim === 'walk' || v.anim === 'run' || this.bracing;
    let lower = 0;
    for (let i = 0; i < 2; ++i) {
      const b = this.boots[i], foot = i ? n.foot_l : n.foot_r;
      const target = b.target.copy(b.point);
      target.x -= v.pos.x;
      target.z -= v.pos.z;
      target.applyAxisAngle(up, -this.yaw!);
      target.y += 0.111;
      if (!i && release) {
        target.z -= 0.38 * release;
        target.x -= 0.12 * release;
        target.y += 0.15 * Math.sin(Math.PI * release);
      }
      const bend = angleDiff(this.yaw!, b.angle);
      const roll = (this.marching && !this.flight ? -0.33 : i ? -0.65 : 1.3) * b.point.y;
      b.rotation.setFromAxisAngle(up, bend).multiply(this.pitch.setFromAxisAngle(right, 2.106 + roll));
      if (sample && v.grounded) {
        const world = this.point.copy(target).applyAxisAngle(up, this.yaw!).add(v.pos);
        target.y += b.ground(sample, world.x, world.z, v.pos.y, this.pole);
        this.pole.applyAxisAngle(up, -this.yaw!);
        b.rotation.premultiply(this.pitch.setFromUnitVectors(up, this.pole));
      }
      // At long extension pivot over the existing ball, never the ankle.
      // This buys the trailing knee room without dragging the sole forward.
      if (continuous && !this.flight && target.z < -0.27 && !release) {
        const angle = 0.54 * smoothstep(0.27, 0.67, -target.z) * (1 - smoothstep(0, 0.19, b.point.y));
        const ball = i ? n.ball_l : n.ball_r;
        this.pole.copy(ball.position).multiply(this.point.setFromMatrixScale(foot.matrixWorld));
        target.add(this.ankle.copy(this.pole).applyQuaternion(b.rotation));
        b.rotation.multiply(this.pitch.setFromAxisAngle(right, angle));
        target.sub(this.pole.applyQuaternion(b.rotation));
      }
      // Bound the ball, including both the ground-plane change and the
      // rotation of the sole. An ankle-only limit misses both effects.
      if (dt && continuous && !this.flight && Number.isFinite(b.toeY)) {
        const ball = i ? n.ball_l : n.ball_r;
        const y = target.y + this.pole.copy(ball.position).multiply(this.point.setFromMatrixScale(foot.matrixWorld))
          .applyQuaternion(b.rotation).y;
        target.y += clamp(y, b.toeY - 3.54 * dt, b.toeY + 3.54 * dt) - y;
      }
      const calf = foot.parent!;
      const hip = this.point.setFromMatrixPosition(calf.parent!.matrixWorld);
      const knee = this.pole.setFromMatrixPosition(calf.matrixWorld);
      const reach = hip.distanceTo(knee) + knee.distanceTo(this.ankle.setFromMatrixPosition(foot.matrixWorld)) - 0.006;
      hip.sub(target);
      lower = Math.max(lower, hip.y - Math.sqrt(Math.max(0, reach * reach - hip.x * hip.x - hip.z * hip.z)));
    }
    const hips = this.point.setFromMatrixPosition(n.pelvis.matrixWorld);
    const delta = this.pole.copy(hips);
    delta.y -= Math.min(0.32, lower);
    delta.applyAxisAngle(up, this.yaw!);
    if (continuous && Number.isFinite(this.hipY) && !this.flight) {
      // Preserve the march's vertical travel. During a brace the forward
      // shift and lateral weight transfer share the same movement budget.
      if (!this.bracing) delta.y = clamp(delta.y, this.pelvis.y - 2.16 * dt, this.pelvis.y + 2.16 * dt);
      delta.sub(this.pelvis).clampLength(0, 2.37 * dt).add(this.pelvis);
    }
    this.pelvis.copy(delta);
    scene.position.add(delta.applyAxisAngle(up, -this.yaw!).sub(hips));
    this.hipY = scene.position.y;
    scene.updateMatrixWorld(true);
    for (let i = 0; i < 2; ++i) {
      const b = this.boots[i];
      const bend = clamp(angleDiff(this.yaw!, b.angle), -1.2, 1.2);
      const foot = i ? n.foot_l : n.foot_r;
      if (this.bracing && b.toeY > .04 && (v.anim === 'stagger' || v.anim === 'hurt')) {
        // A backward hit immediately after a long step can pull the hip
        // past the leading boot. Once airborne let it fold back just
        // enough to keep the next toe height within the same budget.
        const calf = foot.parent!;
        const hip = this.point.setFromMatrixPosition(calf.parent!.matrixWorld);
        const knee = this.pole.setFromMatrixPosition(calf.matrixWorld);
        const reach = hip.distanceTo(knee) + knee.distanceTo(this.ankle.setFromMatrixPosition(foot.matrixWorld)) - .002;
        const ball = i ? n.ball_l : n.ball_r;
        const dy = hip.y - b.toeY - 3.54 * dt + this.pole.copy(ball.position)
          .multiply(this.ankle.setFromMatrixScale(foot.matrixWorld)).applyQuaternion(b.rotation).y;
        const dz = Math.sqrt(Math.max(0, reach * reach - dy * dy - (b.target.x - hip.x) ** 2));
        b.target.z = Math.min(b.target.z, hip.z + dz);
      }
      ik.solve(foot, b.target, true, this.pole.set((i ? 0.45 : -0.45) + 0.47 * bend, 0, 1), b.rotation);
      const toe = this.point.setFromMatrixPosition((i ? n.ball_l : n.ball_r).matrixWorld);
      b.toeY = toe.y;
      if (!this.strideGait || !v.grounded || this.flight) continue;
      if (b.point.y > 1e-5 && this.marching) b.lifted = true;
      if (!b.lifted || b.point.y > 1e-5) continue;
      toe.applyAxisAngle(up, this.yaw!).add(v.pos);
      const floor = sample ? sample(toe.x, toe.z, v.pos.y).y : v.pos.y;
      // On stairs the swing clock can finish before the sole has caught
      // up with the tread. Consume the contact only on actual support.
      if (Math.abs(toe.y - floor) < 0.034) {
        b.lifted = false;
        this.stomp = i ? -1 : 1;
      }
    }
  }
}
