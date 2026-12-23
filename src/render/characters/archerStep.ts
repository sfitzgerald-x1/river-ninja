import * as T from 'three';
import { smoothstep } from '../../core/math';
import type { CharacterView } from '../../core/contract';
import type { Rig } from './pose';
import type { Contacts } from './contacts';

// The rail can stop a bound early, and a second star can reset the cue
// without restarting the step. Plant from actual travel, not elapsed time.
export class ArcherStep {
  private last = new T.Vector3();
  private delta = new T.Vector3();
  private target = new T.Vector3();
  private pole = new T.Vector3();
  private direction = new T.Vector3();
  private distance = 0;
  private still = 0;
  private weight = 0;
  private support = 0;
  private active = false;
  private fromRun = false;
  private swingLimit = 0;
  private readonly shoes = [new T.Vector3(), new T.Vector3()];
  lean = 0;
  drop = 0;
  bank = 0;

  reset(v?: CharacterView) {
    this.fromRun = !!v?.grounded && v.anim === 'run';
    if (v && this.fromRun) this.last.copy(v.pos);
    this.active = false;
    this.still = this.distance = this.weight = 0;
  }

  sample(v: CharacterView, dt: number, rig: Rig) {
    const { kind, t } = v.starEvade!;
    const stepping = kind === 'step';
    const moving = stepping && Math.hypot(v.vel.x, v.vel.z) > 0.05;
    const d = this.delta.subVectors(v.pos, this.last).setY(0);
    if (!stepping || d.lengthSq() > 1) this.fromRun = false;
    // Before the mixer restores the legs, take each rendered toe into
    // the next origin's frame, including the last tick of forward travel.
    if (this.fromRun) {
      // The ordinary bound swings up to 30 cm per 60 Hz frame. Avoid
      // snapping across an entire stride on the first frame off the floor.
      this.swingLimit = dt * 18;
      for (let i = 0; i < 2; i++) {
        const foot = i ? rig.parts.footL : rig.parts.footR;
        this.shoes[i].setFromMatrixPosition(foot.matrixWorld).applyAxisAngle(T.Object3D.DEFAULT_UP, rig.yaw).sub(d);
      }
    }
    if (!this.active || d.lengthSq() > 1 || !stepping) {
      this.distance = 0;
      this.direction.setScalar(0);
    } else if (d.lengthSq() > 1e-8) {
      if (this.direction.dot(d) < 0) this.distance = 0;
      this.distance += d.length();
      this.direction.copy(d).normalize();
    }
    if (moving && !this.direction.lengthSq()) this.direction.copy(v.vel).setY(0).normalize();
    // On a truncated step, bring the raised shoe down while the body
    // remains low. A repeated hit-stop sample must not advance it.
    this.still = !moving && stepping && this.distance > 0 ? this.still + dt : 0;
    this.last.copy(v.pos);
    const settle = 1 - smoothstep(0.71, 1, t);
    const attack = smoothstep(0, 0.25, t);
    // A second star should not stand her up between ducks.
    this.weight = Math.max(attack * settle, this.active && t < 0.25 ? this.weight : 0);
    // Hold the support shoe through the torso rise; release only for
    // the last part of an incomplete stride, not at the first lean.
    this.support = Math.min(1, 5 * settle) * (1 - smoothstep(0, 0.09, this.still));
    this.active = true;
    this.drop = (stepping ? 0.215 : 0.415) * this.weight;
    this.lean = (stepping ? 0.35 : 0.84) * this.weight;
    this.bank = -0.31 * this.weight * (this.direction.x * Math.cos(v.yaw) - this.direction.z * Math.sin(v.yaw));
  }

  plant(rig: Rig, contacts: Contacts) {
    const dir = this.delta.copy(this.direction).applyAxisAngle(T.Object3D.DEFAULT_UP, -rig.yaw);
    // Lead with the rear foot when retreating directly away.
    const side = Math.abs(dir.x) < 0.18 ? Math.sign(dir.z) : Math.sign(dir.x);
    const phase = (this.distance / 1.05) % 1;
    const w = this.weight * (1 - smoothstep(0, 0.09, this.still));
    for (let s = -1; s <= 1; s += 2) {
      const foot = s < 0 ? rig.parts.footR : rig.parts.footL;
      const ankle = foot.parent!;
      const lead = s === side;
      const swing = lead ? smoothstep(0, 0.51, phase) : smoothstep(0.49, 1, phase);
      const stride = 1.05 * (swing - phase);
      const lift = 0.18 * Math.sin(Math.PI * swing) * dir.lengthSq();
      const goal = this.target.copy(dir).multiplyScalar(stride * this.support);
      goal.y = this.drop + lift * w;
      if (this.fromRun) {
        const toe = this.pole.setFromMatrixPosition(foot.matrixWorld);
        const last = this.shoes[s < 0 ? 0 : 1].applyAxisAngle(T.Object3D.DEFAULT_UP, -rig.yaw);
        // The fading run clip still travels fore and aft. Hold the toe
        // through contact, then let it join the lateral swing in the air.
        // Clear the floor even when the fading run still points the toes down.
        const clearance = Math.min(0.09, 1.6 * lift) * this.support;
        goal.y = Math.max(goal.y, 0.015 + clearance - toe.y);
        const dx = last.x - toe.x - goal.x, dz = last.z - toe.z - goal.z;
        const travel = Math.hypot(dx, dz);
        const release = smoothstep(0.06, 0.105, Math.max(last.y, toe.y + goal.y));
        const hold = 1 - Math.min(release, travel > this.swingLimit ? this.swingLimit / travel : 1);
        goal.x += dx * hold;
        goal.z += dz * hold;
      }
      goal.add(this.pole.setFromMatrixPosition(ankle.matrixWorld));
      contacts.solve(ankle, goal, true, this.pole.set(s * 0.46, 0, 1));
    }
  }
}
