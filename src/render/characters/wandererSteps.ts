import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import { angleDiff, clamp, smoothstep } from '../../core/math';

// Each landing is a world-space anchor. The stance turns under the torso,
// but the new bearing reaches a sandal only while it is off the ground.
export class WandererSteps {
  private readonly feet = [new T.Vector3(), new T.Vector3()]; // X, heading, Z
  private readonly rest = [new T.Vector3(), new T.Vector3()];
  private readonly from = new T.Vector3();
  private readonly last = new T.Vector3();
  private swing = -1;
  private elapsed = 0;
  private duration = 0;
  private reach = 0;
  private valid = false;
  private wide = false;
  private takeoff = 0;
  private readonly lead = new T.Vector3();
  private readonly restLead = new T.Vector3();
  private rate = 0;
  private previous = -1;
  heading = 0;
  moving = 0;
  lift = 0;
  sway = 0;
  flight = 0;

  reset() {
    this.valid = false;
    this.previous = this.swing = -1;
    this.heading = this.rate = this.moving = this.flight = this.sway = this.lift = 0;
  }

  private drift(i: number) {
    return Math.hypot(this.feet[i].x - this.rest[i].x, this.feet[i].z - this.rest[i].z);
  }

  update(v: CharacterView, dt: number, wide: boolean, sprint: number) {
    const { pos, yaw, vel } = v;
    const dx = pos.x - this.last.x, dz = pos.z - this.last.z;
    const speed = this.valid && dt ? Math.hypot(dx, dz) / dt : Math.hypot(vel.x, vel.z);
    if (wide !== this.wide && speed < .1 && !this.moving) this.reset();
    this.wide = wide;
    const vx = Math.cos(yaw)*vel.x - Math.sin(yaw)*vel.z;
    const vz = Math.sin(yaw)*vel.x + Math.cos(yaw)*vel.z;
    // Back away rather than turn our back on the player. Carry weight
    // through a pivot instead of mirroring the hips on a direction change.
    const moving = smoothstep(0.1, 1.35, speed);
    const direction = moving * clamp(Math.atan2(vx, Math.abs(vz)), -1.32, 1.32);
    if (!this.valid) {
      this.heading = direction;
      this.moving = moving;
    } else if (dt) {
      this.moving += (moving - this.moving) * (1 - Math.exp(-14*dt));
      const delta = direction - this.heading;
      const target = clamp(15 * delta, -9, 9);
      this.rate += (target - this.rate) * (1 - Math.exp(-22*dt));
      this.heading += clamp(this.rate * dt, Math.min(0, delta), Math.max(0, delta));
    }
    const bearing = yaw + this.heading, c = Math.cos(bearing), s = Math.sin(bearing);
    this.last.copy(pos);
    for (let i = 0; i < 2; i++) {
      const sign = i ? 1 : -1;
      const x = sign * (.105 + (wide ? .361 : .206)*(1-this.moving));
      const z = -sign * (wide ? .19 : .1)*(1-this.moving);
      this.rest[i].set(pos.x + c*x + s*z, bearing + sign*(0.4-0.33*this.moving), pos.z + c*z - s*x);
      if (!this.valid) this.feet[i].copy(this.rest[i]);
    }
    if (!this.valid || !dt) {
      this.valid = true;
      return;
    }
    if (this.swing < 0) {
      const a = this.drift(0), b = this.drift(1);
      if (Math.max(a, b) < (speed > 0.1 ? 0.01 : 0.055)) {
        this.previous = -1;
        return;
      }
      // Finish the transfer before crossing back. Alternate even when both
      // shoes are equally far from their new marks on the inside of a turn.
      this.swing = this.previous >= 0 && speed > 0.2 ? 1-this.previous :
        Math.abs(a-b) < 0.005 ? +(c*dx-s*dz > 0) : +(a < b);
      this.from.copy(this.feet[this.swing]);
      this.takeoff = this.flight;
      this.elapsed = 0;
      // Two gliding steps in half a second at 3.4 m/s. Use a shorter
      // pickup from rest, then use the full reach on each transfer.
      const glide = (1 - sprint) * (1 - smoothstep(4, 5.5, speed));
      this.reach = 0.65 + glide * (wide ? 0.15 : 0.21);
      const pickup = this.previous < 0 ? Math.min(this.reach, 0.49) : this.reach;
      this.duration = Math.max(0.155 * sprint, clamp(pickup / Math.max(speed, 0.1), 0.084, 0.32));
    }
    this.elapsed += dt;
    // A sharp reversal can leave the old support on the wrong side of
    // the body. Land early, before the trailing leg runs out of reach.
    const lag = this.drift(1-this.swing);
    const t = !sprint && lag > .56 ? 1 : Math.min(1, this.elapsed / this.duration);
    const mix = smoothstep(0, 1, t);
    const foot = this.feet[this.swing], target = this.rest[this.swing];
    const ahead = Math.min(this.reach * 0.5, speed * 0.16) / (Math.max(0.001, speed) * dt);
    // Limit the change to the projected landing when velocity reverses
    // partway through a step. The support point never follows this lead.
    this.lead.lerp(this.restLead.set(dx*ahead, 0, dz*ahead), this.elapsed === dt ? 1 : 1 - Math.exp(-15*dt));
    // After toe-off the heel travels with the runner rather than being
    // stretched back all the way to the previous 12 m/s takeoff point.
    this.from.x += sprint * dx;
    this.from.z += sprint * dz;
    // Aim for the future landing, not a point moving under the hips.
    // The rear leg can push through and decelerate into a still plant.
    const remaining = (1 - sprint) * (1 - t) * this.duration / dt;
    foot.x = this.from.x + mix * (target.x + remaining*dx + this.lead.x - this.from.x);
    foot.z = this.from.z + mix * (target.z + remaining*dz + this.lead.z - this.from.z);
    foot.y = this.from.y + mix * angleDiff(this.from.y, target.y);
    const arc = Math.sin(Math.PI*t);
    this.lift = arc * (.074 + .012*Math.min(4,speed) + .17*sprint) + this.takeoff*.26*(1-mix);
    this.sway = arc * (this.swing ? -.12 : .12);
    // A sprint covers more ground than an anchored leg can reach. Push
    // off, then fold the trailing knee during flight; never drag the foot.
    this.flight = 0;
    const support = this.feet[1-this.swing];
    if (sprint > 0 && lag > .37) {
      const home = this.rest[1-this.swing];
      this.flight = sprint*smoothstep(.37,.54,lag);
      const k = Math.min(1,.54/lag);
      support.x = home.x + k*(support.x-home.x);
      support.z = home.z + k*(support.z-home.z);
    }
    if (t === 1) {
      this.previous = this.swing;
      this.swing = -1;
    }
  }

  // Let the belt follow the leading thigh. Measuring the actual separation
  // keeps this continuous through changes of lead and direction.
  hipLead(v: CharacterView) {
    const angle = v.yaw + this.heading;
    const dx = this.feet[0].x - this.feet[1].x, dz = this.feet[0].z - this.feet[1].z;
    return 0.13 * this.moving * clamp(dx*Math.sin(angle) + dz*Math.cos(angle), -1, 1);
  }

  ankle(i: number, v: CharacterView, goal: T.Vector3) {
    const foot = this.feet[i], c = Math.cos(v.yaw), s = Math.sin(v.yaw);
    const dx = foot.x - v.pos.x, dz = foot.z - v.pos.z;
    const trailing = i !== (this.swing < 0 ? this.previous : this.swing);
    goal.set(c*dx - s*dz, .105 + (trailing ? .26*this.flight : this.lift), s*dx + c*dz);
    return angleDiff(v.yaw, foot.y);
  }
}
