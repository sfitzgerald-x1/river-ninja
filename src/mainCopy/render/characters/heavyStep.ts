import * as T from 'three';
import type { CharacterView, GroundSampler } from '../../core/contract';
import { angleDiff, clamp, damp, smoothstep } from '../../core/math';
import type { Contacts } from './contacts';

const up = new T.Vector3(0, 1, 0), right = new T.Vector3(1, 0, 0);

class Boot {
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
  private boots = [new Boot(), new Boot()];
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
  weight = 0;
  drive = 0;
  turn = 0;

  update(v: CharacterView, dt: number, yaw: number, launch: number) {
    const dx = v.pos.x - this.last.x, dz = v.pos.z - this.last.z;
    const reset = this.yaw === undefined || dx * dx + dz * dz > 2.25;
    const delta = reset ? 0 : angleDiff(this.yaw!, yaw);
    this.yaw = yaw;
    this.last.copy(v.pos);
    if (reset) {
      this.phase = 1;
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
    const radius = 0.235 - 0.073 * pace - 0.05 * lateral;
    const stride = 0.251 * (1 - pace) + 0.16 * lateral;
    const stance = 0.034 - 0.105 * pace;
    let lag = 0, worst = 0;
    for (let i = 0; i < 2; ++i) {
      const b = this.boots[i], s = i ? 1 : -1;
      const x = s * radius, z = s * stride + stance;
      b.goal.set(v.pos.x + x * cos + z * sin, 0, v.pos.z + z * cos - x * sin);
      if (reset) {
        b.point.copy(b.goal);
        b.angle = yaw + s * 0.19;
      }
      const error = b.point.distanceTo(b.goal) + 0.17 * Math.abs(angleDiff(b.angle, yaw + s * 0.19));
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
    const travel = Math.max(speed, Math.hypot(dx, dz) * inv) + 0.28 * turning;
    if (this.phase === 1 && dt > 0 && worst > (travel > 0.2 ? 0.068 : 0.115)) {
      this.free = lag;
      const b = this.boots[lag];
      b.from.copy(b.point);
      b.start = b.angle;
      this.phase = 0;
      this.cross = smoothstep(1.2, 3.4, turning);
      // A dead start has less support travel than a rolling stride.
      const support = this.boots[1 - lag].point;
      const lead = ((support.x - v.pos.x) * this.vx + (support.z - v.pos.z) * this.vz) / (speed + 0.01);
      const strideLength = Math.min(0.69 - 0.13 * lateral, 0.44 + lead + speed * dt);
      const duration = clamp(strideLength / (travel + 0.01), 0.085,
        travel < 0.35 ? 0.17 : 0.285 - 0.105 * this.cross);
      this.duration = Math.max(1, Math.round(duration / dt)) * dt;
    }
    if (this.phase === 1) {
      this.weight = damp(this.weight, 0, 16, dt);
      return;
    }
    const b = this.boots[this.free], s = this.free ? 1 : -1;
    // Speeding up must shorten the free arc before the support runs out of leg.
    this.phase = Math.min(1, this.phase + dt * Math.max(1 / this.duration, travel / 0.7));
    if (this.phase > 1 - 1e-8) this.phase = 1;
    const h = this.phase, lift = Math.sin(Math.PI * h);
    // A constant-speed passing phase between short ease-in/out ramps.
    const ramp = 0.16, scale = 2 * ramp * (1 - ramp);
    const t = h < ramp ? h * h / scale : h > 1 - ramp ? 1 - (1 - h) ** 2 / scale : (h - ramp / 2) / (1 - ramp);
    const ahead = Math.min((1 - h) * this.duration + Math.min(0.122, 0.34 / (speed + 0.01)), 1 / (speed + 0.01));
    const angle = yaw + this.rate * ahead;
    // Cross the centreline with the raised boot, passing in the opposite
    // depth lane from its partner. Land facing into the next rotation.
    const across = s * radius;
    const depth = s * stride + stance;
    b.goal.set(v.pos.x + this.vx * ahead + across * Math.cos(angle) + depth * Math.sin(angle), 0,
      v.pos.z + this.vz * ahead + depth * Math.cos(angle) - across * Math.sin(angle));
    // Finish the heel roll over a fixed point. Re-predicting the last
    // few centimetres from a braking motor looks like skating.
    if (h < 0.86 || h <= dt / this.duration) {
      b.landing.copy(b.goal);
      b.facing = angle + s * 0.19;
    }
    b.point.lerpVectors(b.from, b.landing, t);
    const cross = s * lift * lift * this.cross;
    b.point.x += cross * (-0.18 * cos + 0.12 * sin);
    b.point.z += cross * (0.18 * sin + 0.12 * cos);
    b.point.y = (0.102 + 0.047 * pace + 0.078 * this.cross) * lift;
    b.angle = b.start + t * angleDiff(b.start, b.facing);
    this.weight = damp(this.weight, -s * lift, 22, dt);
  }

  plant(
    v: CharacterView, scene: T.Object3D, n: Record<string, T.Object3D>, ik: Contacts, release: number,
    sample?: GroundSampler,
  ) {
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
      const roll = (i ? -0.65 : 1.3) * b.point.y;
      b.rotation.setFromAxisAngle(up, bend).multiply(this.pitch.setFromAxisAngle(right, 2.106 + roll));
      if (sample && v.grounded) {
        const world = this.point.copy(target).applyAxisAngle(up, this.yaw!).add(v.pos);
        target.y += b.ground(sample, world.x, world.z, v.pos.y, this.pole);
        this.pole.applyAxisAngle(up, -this.yaw!);
        b.rotation.premultiply(this.pitch.setFromUnitVectors(up, this.pole));
      }
      const calf = foot.parent!;
      const hip = this.point.setFromMatrixPosition(calf.parent!.matrixWorld);
      const knee = this.pole.setFromMatrixPosition(calf.matrixWorld);
      const reach = hip.distanceTo(knee) + knee.distanceTo(this.ankle.setFromMatrixPosition(foot.matrixWorld)) - 0.006;
      hip.sub(target);
      lower = Math.max(lower, hip.y - Math.sqrt(Math.max(0, reach * reach - hip.x * hip.x - hip.z * hip.z)));
    }
    if (lower > 0) {
      scene.position.y -= Math.min(0.32, lower);
      scene.updateMatrixWorld(true);
    }
    for (let i = 0; i < 2; ++i) {
      const b = this.boots[i];
      const bend = clamp(angleDiff(this.yaw!, b.angle), -1.2, 1.2);
      ik.solve(i ? n.foot_l : n.foot_r, b.target, true, this.pole.set((i ? 0.45 : -0.45) + 0.47 * bend, 0, 1), b.rotation);
    }
  }
}
