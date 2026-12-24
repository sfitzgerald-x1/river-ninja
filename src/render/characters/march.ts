import * as T from 'three';
import type { CharacterView, GroundSampler } from '../../core/contract';
import { angleDiff, smoothstep } from '../../core/math';

const toeRoom = 0.112; // ball to next riser, in rig units
const toeOut = (i: number) => i ? -0.16 : 0.16;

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
  private pitch = 0;
  private entryTwist = 0;
  roll(i: number) { return this.moving === i ? this.pitch : 0; }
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
    this.lead = front - toeRoom * scale;
    return back;
  }

  // Probe at takeoff: waiting for positive root velocity misses the first
  // riser by an entire boot length on a continuous approach. Keep the last
  // flat plant and land the next heel as the root reaches the first edge.
  private approach(landing: T.Vector3, scale: number, ground: GroundSampler) {
    const lead = this.lead;
    const reach = this.stride + toeRoom * scale;
    const samples = Math.ceil(reach / 0.28);
    for (let n = 1; n <= samples; n++) {
      const ahead = reach * n / samples;
      this.origin.copy(landing).addScaledVector(this.heading, ahead)
        .addScaledVector(this.across, (this.moving ? -0.15 : 0.15) * scale);
      if (ground(this.origin.x, this.origin.z, landing.y + 0.5).y < landing.y + 0.12) continue;
      const edge = this.stairs(scale, ground);
      if (edge !== undefined) {
        this.length = lead + ahead + edge;
        this.entryTwist = this.twist;
      }
      break;
    }
  }

  begin(v: CharacterView, scale: number, boots: Shoe[], reset: boolean, ground?: GroundSampler) {
    this.heading.set(Math.sin(v.yaw), 0, Math.cos(v.yaw));
    this.across.set(this.heading.z, 0, -this.heading.x);
    this.origin.copy(v.pos);
    this.stride = 0.88 * scale;
    // Aim the midpoint under the loaded pelvis (ankle-to-ball + forward
    // lean). A centred ankle split keeps the rear knee within reach.
    this.lead = this.stride * 0.5 + 0.198 * scale;
    this.distance = this.rise = this.start = this.entryTwist = 0;
    this.moving = 1;
    if (ground && v.vel.y > 0.1) this.start = this.stairs(scale, ground) ?? 0;
    this.length = this.stride;
    for (const [i, b] of boots.entries()) {
      if (reset || this.climbing) {
        b.toe.copy(this.origin).addScaledVector(this.across, (i ? -0.15 : 0.15) * scale)
          .addScaledVector(this.heading, this.lead - i * this.stride);
        b.toe.y -= i * this.rise;
        b.angle = v.yaw + toeOut(i);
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
    if (this.climbing) this.nextTread();
  }

  private nextTread() {
    this.origin.addScaledVector(this.heading, this.stride);
    this.origin.y += this.rise;
  }

  advance(v: CharacterView, scale: number, boots: Shoe[], travelMetres: number, ground?: GroundSampler) {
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
      // The rear heel comes up while the forefoot is still loaded. Delay
      // both travel and clearance until after the roll, not the whole leg.
      const release = 0.15;
      const t = Math.min(1, Math.max(0, (phase - release) / (0.946 - release)));
      const ramp = 0.12;
      const flat = t < ramp ? t * t / (2 * ramp) : t > 1 - ramp
        ? 1 - ramp - (1 - t) ** 2 / (2 * ramp) : t - ramp / 2;
      const travel = this.climbing ? smoothstep(0.24, 0.94, phase) : flat / (1 - ramp);
      if (this.climbing) {
        b.landing.copy(this.origin).addScaledVector(d, this.lead)
          .addScaledVector(this.across, (i ? -0.15 : 0.15) * scale);
      } else {
        b.landing.copy(v.pos).addScaledVector(d, this.start + this.length + this.lead - distance)
          .addScaledVector(this.across, (i ? -0.15 : 0.15) * scale);
      }
      b.toe.lerpVectors(b.from, b.landing, travel);
      b.angle = this.takeoffYaw + angleDiff(this.takeoffYaw, v.yaw + toeOut(i)) * u;
      const arc = Math.sin(Math.PI * u);
      const clearance = arc * smoothstep(release, 0.32, phase);
      if (this.climbing) {
        // Lift before advancing past either nosing; the final descent is
        // vertical, not a diagonal through the leading corner of the step.
        b.toe.y = b.from.y + this.rise * smoothstep(release, 0.33, phase) +
          (b.landing.y - b.from.y - this.rise) * smoothstep(0.3, 0.6, phase);
      }
      // Roll off the toe, then lower the heel before the forefoot. The IK
      // target is the ball, so raise it by the lifted end's lever arm.
      const push = smoothstep(0.035, 0.17, phase) * (1 - smoothstep(0.2, 0.58, phase));
      const land = smoothstep(0.53, 0.8, phase) * (1 - smoothstep(0.88, 0.98, phase));
      this.pitch = (this.climbing ? 0.23 : 0.32) * push - (this.climbing ? 0.12 : 0.22) * land;
      // A stair supports the heel only as far back as the tread edge.
      const heel = this.climbing ? this.stride / scale - toeRoom : 0.211;
      const pivot = (this.pitch > 0 ? 0.094 : -heel) * Math.sin(this.pitch);
      b.toe.y += scale * (pivot + (this.climbing ? 0.078 : 0.092) * clearance);
      b.phase = u;
      if (phase < 1) {
        this.lift = arc;
        this.weight = (i ? 1 : -1) * Math.sin(Math.PI * phase);
        this.twist = this.climbing ? this.entryTwist * (1 - u)
          : (i ? -1 : 1) * 0.22 * Math.cos(Math.PI * phase) * smoothstep(0, 0.45, distance);
        return;
      }
      this.start += this.length;
      this.length = this.stride;
      b.from.copy(b.landing);
      this.moving = 1 - i;
      if (this.climbing) {
        this.entryTwist = 0;
        this.nextTread();
      } else if (ground) this.approach(b.landing, scale, ground);
      this.takeoffYaw = boots[this.moving].angle;
    }
  }
}
