import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import { angleDiff, clamp, smoothstep } from '../../core/math';

// A shuffle, not a forward walk turned sideways. Keep the support sandal
// fixed in world space while the other steps ahead of the moving hips.
export class WandererSteps {
  private readonly feet = [new T.Vector3(), new T.Vector3()]; // X, heading, Z
  private readonly rest = [new T.Vector3(), new T.Vector3()];
  private readonly from = new T.Vector3();
  private readonly last = new T.Vector3();
  private swing = -1;
  private elapsed = 0;
  private duration = 0;
  private valid = false;
  private wide = false;
  lift = 0;
  sway = 0;

  reset() {
    this.valid = false;
    this.swing = -1;
    this.sway = this.lift = 0;
  }

  private drift(i: number) {
    return Math.hypot(this.feet[i].x - this.rest[i].x, this.feet[i].z - this.rest[i].z);
  }

  update(v: CharacterView, dt: number, wide: boolean) {
    const { pos, yaw } = v;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const dx = pos.x - this.last.x, dz = pos.z - this.last.z;
    const distance = Math.hypot(dx, dz);
    if (wide !== this.wide) this.reset();
    this.wide = wide;
    this.last.copy(pos);
    for (let i = 0; i < 2; i++) {
      const x = (i ? 1 : -1) * (wide ? 0.466 : 0.311), z = (i ? -1 : 1) * (wide ? 0.19 : 0.1);
      this.rest[i].set(pos.x + c*x + s*z, yaw + (i ? 0.4 : -0.4), pos.z + c*z - s*x);
      if (!this.valid) this.feet[i].copy(this.rest[i]);
    }
    if (!this.valid || !dt) {
      this.valid = true;
      return;
    }
    const speed = distance / dt;
    if (this.swing < 0) {
      const a = this.drift(0), b = this.drift(1);
      if (Math.max(a, b) < (speed > 0.1 ? 0.01 : 0.055)) return;
      // Lead with the near foot when changing from rest to a strafe.
      this.swing = Math.abs(a - b) < 0.005 ? +(c*dx - s*dz > 0) : +(a < b);
      this.from.copy(this.feet[this.swing]);
      this.elapsed = 0;
      this.duration = clamp(0.36 / Math.max(speed, 0.1), 0.085, 0.16);
    }
    this.elapsed += dt;
    const t = Math.min(1, this.elapsed / this.duration), mix = smoothstep(0, 1, t);
    const foot = this.feet[this.swing], target = this.rest[this.swing];
    const ahead = Math.min(0.17 / Math.max(0.001, distance), 0.48 * this.duration / dt);
    foot.x = this.from.x + mix * (target.x + ahead*dx - this.from.x);
    foot.z = this.from.z + mix * (target.z + ahead*dz - this.from.z);
    foot.y = this.from.y + mix * angleDiff(this.from.y, target.y);
    this.lift = Math.sin(Math.PI*t) * (0.074 + 0.014 * Math.min(4, speed));
    this.sway = this.lift * (this.swing ? -1 : 1);
    if (t === 1) this.swing = -1;
  }

  ankle(i: number, v: CharacterView, goal: T.Vector3) {
    const foot = this.feet[i], c = Math.cos(v.yaw), s = Math.sin(v.yaw);
    const dx = foot.x - v.pos.x, dz = foot.z - v.pos.z;
    goal.set(c*dx - s*dz, 0.105 + (i === this.swing ? this.lift : 0), s*dx + c*dz);
    return foot.y - v.yaw;
  }
}
