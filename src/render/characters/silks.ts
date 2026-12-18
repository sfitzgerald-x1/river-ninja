import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import { angleDiff, clamp, smoothstep } from '../../core/math';
import type { Rig } from './pose';
import type { Contacts } from './contacts';

const up = new T.Vector3(0, 1, 0),
  forward = new T.Vector3(0, 0, 1);
const roll = new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), 2.106);

// The underdress, sleeves and open hands replace the heavy warrior skin.
// Keep the same joint palette and solve against the actual UAL wrists.
export class Silks {
  lift = 0;
  sweep = 0;
  arc = 0;
  private previous?: CharacterView['anim'];
  private baseY?: number;
  private hoverY?: number;
  private startArc = 0;
  private release = 0;
  private startLift = 0;
  private descending = false;
  private clock = 0;
  private yaw?: number;
  private root = new T.Vector3();
  private steps = 0;
  private point = new T.Vector3();
  private delta = new T.Vector3();
  private pole = new T.Vector3();
  private q = new T.Quaternion();
  private drift = 0;
  private speed = 0;
  private flutter = 0;
  advance(r: Rig, v: CharacterView, contacts: Contacts, dt: number, clothDt: number) {
    const a = v.anim;
    // The charge clock resets both at the apex and on a second cast.
    // Follow the actor's height above takeoff instead (also on high ground).
    // A blocked landing glides at the apex, still in levitate. Capture
    // the retracted wrists once on the velocity edge, not on every tick.
    const down = a === 'levitate' && v.vel.y < 0;
    if (a !== this.previous || (down && !this.descending)) {
      this.release = this.sweep;
      this.startLift = this.lift;
      this.startArc = this.arc;
    }
    this.previous = a;
    this.descending = down;
    if (v.grounded) {
      this.baseY = v.pos.y;
      this.hoverY = undefined;
    }
    this.arc = 0;
    if (a === 'cast') {
      this.hoverY = v.pos.y;
      this.lift = 1;
      this.sweep = smoothstep(0, 0.61, v.animProgress);
      this.arc = Math.sin(Math.PI * this.sweep);
    } else if (a === 'levitate') {
      // Rise progress is normalized even under a low ceiling. Once stopped,
      // record the actual apex, not an assumed excursion above the floor.
      if (v.vel.y > 0) {
        if (!v.animProgress) this.baseY = v.pos.y;
        this.lift = smoothstep(0, 1, v.animProgress);
      } else if (!down) {
        this.hoverY = v.pos.y;
        this.lift = 1;
      } else {
        // An actor first seen in midair has no measured takeoff plane.
        let descent = v.animProgress;
        if (this.baseY !== undefined && this.hoverY !== undefined && this.hoverY > this.baseY)
          descent = Math.sqrt(clamp((this.hoverY - v.pos.y) / (this.hoverY - this.baseY), 0, 1));
        this.lift = 1 - smoothstep(0, 1, descent);
      }
      // Retract directly, without replaying the outgoing arc in reverse.
      this.sweep = this.release * (down ? this.lift : 1 - smoothstep(0, 0.28, v.animTime));
    } else {
      // Under a low ceiling the boots can touch before the release arc
      // has settled. Plant now, let the sleeves finish over the stagger.
      const dropping = a === 'fall' || a === 'stagger' ? 1 - smoothstep(0, 0.38, v.animTime) : 0;
      this.lift = this.startLift * dropping;
      this.sweep = this.release * dropping;
      this.arc = this.startArc * dropping;
    }
    const travel = this.root.distanceTo(v.pos);
    if (this.yaw !== undefined && travel < 1 && v.grounded) this.steps += travel;
    this.root.copy(v.pos);
    this.clock += dt;
    const twist = angleDiff(this.yaw ?? r.yaw, r.yaw);
    this.yaw = r.yaw;
    // Bounded spring response to turning; the ends follow the bun last.
    this.speed = clamp(this.speed - 7 * twist, -5, 5);
    const count = Math.ceil(Math.min(0.15, clothDt) * 60);
    for (let i = 0; i < count; i++) {
      const h = Math.min(clothDt / count, 1 / 60);
      this.speed = (this.speed - 48 * this.drift * h) * Math.exp(-8 * h);
      this.drift = clamp(this.drift + this.speed * h, -0.64, 0.64);
      this.flutter += (this.lift - this.flutter) * (1 - Math.exp(-7 * h));
    }
    if (!v.grounded || a === 'dead') return;
    for (let s = -1; s <= 1; s += 2) {
      const ball = s < 0 ? r.parts.footR : r.parts.footL;
      const phase = (this.steps / 0.76 + (s < 0 ? 0.5 : 0)) % 1;
      const glide = smoothstep(0.5, 1, phase);
      const moving = a === 'walk' || a === 'run';
      const ankle = ball.parent!;
      const scale = this.delta.setFromMatrixColumn(ankle.matrixWorld, 1).length();
      this.q.setFromAxisAngle(up, 0.14 * s).multiply(roll);
      this.point.set(
        s * 0.063,
        0.012 + (moving ? 0.058 * Math.sin(Math.PI * glide) : 0),
        moving ? 0.164 + 0.76 * (glide - phase) : 0.082 - 0.048 * s,
      );
      this.point.sub(this.delta.copy(ball.position).multiplyScalar(scale).applyQuaternion(this.q));
      contacts.solve(ankle, this.point, true, this.pole.set(s * 0.13, 0, 1), this.q);
    }
  }
  dress(r: Rig, v: CharacterView) {
    const p = r.parts,
      t = this.clock,
      air = this.lift;
    const stagger =
      v.anim === 'stagger' ? smoothstep(0, 0.13, v.animTime) * (1 - smoothstep(0.48, 1, v.animProgress)) : 0;
    const lean = 0.031 * Math.sin(2 * t) - 0.063 * this.sweep;
    const base = 0.878 + 0.008 * Math.sin(2.7 * t) - 0.092 * stagger;
    const twist = -0.23 + 0.054 * Math.sin(2.1 * t) + 0.28 * this.sweep;
    p.hips.matrixWorld.makeRotationY(twist * 0.45).setPosition(0, base, 0);
    p.chest.matrixWorld.makeRotationY(twist).setPosition(lean * 0.45, base + 0.018, 0.01 + 0.09 * stagger);
    p.hood.matrixWorld
      .makeRotationY(-0.135 + 0.23 * this.sweep)
      .multiply(this.deltaMatrix.makeRotationX(0.48 * stagger - 0.086 * air))
      .scale(this.delta.setScalar(0.46))
      .setPosition(lean, base + 0.55, 0.022 + 0.16 * stagger);
    p.sash.matrixWorld.makeRotationY(this.drift - 0.065).setPosition(lean, base + 0.59, 0.16 * stagger);
    for (let s = -1; s <= 1; s += 2) {
      const hand = s < 0 ? p.handR : p.handL,
        arm = s < 0 ? p.armR : p.armL,
        cloth = s < 0 ? p.upperR : p.upperL;
      this.point.set(0.124 * s, 0.247, 0.002).applyMatrix4(p.chest.matrixWorld);
      this.delta.setFromMatrixPosition(hand.matrixWorld).sub(this.point);
      const len = this.delta.length();
      this.q.setFromUnitVectors(forward, this.delta.normalize());
      arm.matrixWorld.compose(this.point, this.q, this.delta.set(1, 1, len));
      this.point.set(0, 0, 0.93).applyMatrix4(arm.matrixWorld);
      cloth.matrixWorld.makeRotationY(-0.185 * s + 0.53 * this.drift).setPosition(this.point);
      const foot = s < 0 ? p.footR : p.footL;
      const boot = (s < 0 ? p.bootR : p.bootL).matrixWorld;
      boot.makeRotationY(0.15 * s).setPosition(this.point.setFromMatrixPosition(foot.matrixWorld));
      if (!v.grounded) boot.makeScale(0, 0, 0);
    }
  }
  private deltaMatrix = new T.Matrix4();
  get wave() {
    return 0.035 * Math.sin(3 * this.clock);
  }
  get wind() {
    return this.flutter;
  }
}
