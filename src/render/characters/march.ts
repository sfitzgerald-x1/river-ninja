import * as T from 'three';
import type { CharacterView, GroundSampler } from '../../core/contract';
import { angleDiff, smoothstep } from '../../core/math';

interface Shoe {
  toe: T.Vector3;
  from: T.Vector3;
  landing: T.Vector3;
  angle: number;
  phase: number;
  returning: boolean;
}

// A walking guard poses over Idle_Loop. Its time is always zero: the
// distance between successive *plants* is the stride clock, not clip time.
export class March {
  private origin = new T.Vector3();
  private heading = new T.Vector3();
  private across = new T.Vector3();
  private stride = 0;
  private rise = 0;
  private length = 0;
  private lead = 0;
  private start = 0;
  private distance = 0;
  private moving = 1;
  private takeoffYaw = 0;
  weight = 0;
  twist = 0;
  lift = 0;
  get climbing() { return this.rise > 0; }

  // Read the actual risers on arrival, even after a cut partway up a flight.
  // The motor follows the incline; neither sole should follow that ramp.
  private stairs(scale: number, ground: GroundSampler) {
    const p = this.origin, d = this.heading;
    const at = (s: number) => ground(p.x + d.x * s, p.z + d.z * s, p.y + 0.5).y;
    const y = at(0), rise = at(0.28) - y || y - at(-0.28);
    if (rise < 0.12 || rise > 0.34) return;
    const edge = (lo: number, hi: number, height: number) => {
      for (let i = 0; i < 14; i++) {
        const mid = (lo + hi) / 2;
        if (at(mid) < height) lo = mid;
        else hi = mid;
      }
      return hi;
    };
    const back = edge(-0.55, 0, y - rise / 2);
    const front = edge(0, 0.55, y + rise / 2);
    const run = front - back;
    if (run < 0.32 || run > 0.54 || Math.abs(at(front + 0.02) - y - rise) > 0.001) return;
    this.stride = run;
    this.rise = rise;
    this.origin.y = y;
    // Put the ball of the foot just short of the next riser. The boot
    // projects 0.094 rig units in front of the ball; the heel can overhang.
    this.lead = front - 0.112 * scale;
    this.start = back;
  }

  begin(v: CharacterView, scale: number, boots: Shoe[], reset: boolean, ground?: GroundSampler) {
    this.heading.set(Math.sin(v.yaw), 0, Math.cos(v.yaw));
    this.across.set(this.heading.z, 0, -this.heading.x);
    this.origin.copy(v.pos);
    this.stride = 0.88 * scale;
    // Aim the midpoint under the loaded pelvis (ankle-to-ball + forward
    // lean). A centred ankle split keeps the rear knee within reach.
    this.lead = this.stride * 0.5 + 0.198 * scale;
    this.distance = this.rise = this.start = 0;
    this.moving = 1;
    if (ground && v.vel.y > 0.1) this.stairs(scale, ground);
    this.length = this.stride;
    for (const [i, b] of boots.entries()) {
      if (reset || this.climbing) {
        b.toe.copy(this.origin).addScaledVector(this.across, (i ? -0.15 : 0.15) * scale)
          .addScaledVector(this.heading, this.lead - i * this.stride);
        b.toe.y -= i * this.rise;
        b.angle = v.yaw;
      } else {
        // Leave the gate guard on its actual supporting boot. A shorter
        // first step gathers the wide stance before the full stride.
        this.length = 0.54 * this.stride;
      }
      b.from.copy(b.toe);
      b.phase = 1;
      b.returning = false;
    }
    this.takeoffYaw = boots[this.moving].angle;
  }

  advance(v: CharacterView, scale: number, boots: Shoe[], travelMetres: number) {
    const d = this.heading;
    // A guard can steer slightly during an ordinary approach. Only steer
    // the empty boot; don't rotate an existing plant around the root.
    if (!this.climbing) {
      d.set(Math.sin(v.yaw), 0, Math.cos(v.yaw));
      this.across.set(d.z, 0, -d.x);
    }
    this.distance += Math.max(0, travelMetres);
    const distance = this.distance;
    // Carry overshoot, including skipped display samples, into the next
    // support. Never integrate time on a repeated frame or a blocked step.
    for (;;) {
      const i = this.moving, b = boots[i];
      const phase = (distance - this.start) / this.length;
      const u = smoothstep(0.04, 0.96, phase);
      // Accelerate off the rear sole without pausing at full extension.
      const t = Math.min(1, Math.max(0, (phase - 0.026) / 0.948));
      const ramp = 0.12;
      const flat = t < ramp ? t * t / (2 * ramp) : t > 1 - ramp
        ? 1 - ramp - (1 - t) ** 2 / (2 * ramp) : t - ramp / 2;
      const travel = this.climbing ? smoothstep(0.24, 0.94, phase) : flat / (1 - ramp);
      if (this.climbing) {
        b.landing.copy(b.from).addScaledVector(d, 2 * this.stride);
        b.landing.y += 2 * this.rise;
      } else {
        b.landing.copy(v.pos).addScaledVector(d, this.start + this.length + this.lead - distance)
          .addScaledVector(this.across, (i ? -0.15 : 0.15) * scale);
      }
      b.toe.lerpVectors(b.from, b.landing, travel);
      b.angle = this.takeoffYaw + angleDiff(this.takeoffYaw, v.yaw) * u;
      const arc = Math.sin(Math.PI * u);
      if (this.climbing) {
        // Lift before advancing past either nosing; the final descent is
        // vertical, not a diagonal through the leading corner of the step.
        b.toe.y = b.from.y + this.rise * (smoothstep(0.03, 0.29, phase) + smoothstep(0.3, 0.6, phase));
      }
      b.toe.y += (this.climbing ? 0.078 : 0.092) * scale * arc;
      b.phase = u;
      if (phase < 1) {
        this.lift = arc;
        this.weight = (i ? 1 : -1) * Math.sin(Math.PI * phase);
        this.twist = this.climbing ? 0 : (i ? -1 : 1) * 0.22 * Math.cos(Math.PI * phase) * smoothstep(0, 0.45, distance);
        return;
      }
      this.start += this.length;
      this.length = this.stride;
      b.from.copy(b.landing);
      this.moving = 1 - i;
      this.takeoffYaw = boots[this.moving].angle;
    }
  }
}
