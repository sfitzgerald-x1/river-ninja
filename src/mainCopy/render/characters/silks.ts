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
  private settling = false;
  private slack = 0;
  private follow = 0;
  private offering = false;
  private spill = 0;
  private landing = 1;
  private weight = 0;
  private stream = 0;
  private tail = 0;
  private side = 0;
  private impact = 0;
  private float = 0;
  private buckle = 0;
  private dash = 0;
  private hop = 0;

  // The kinematic pillar arc can report grounded for the entire jump. Read
  // its own progress, and carry momentum through the one-tick idle on top.
  private travel(v: CharacterView, dt: number, clothDt: number) {
    const a = v.anim;
    if (
      a !== this.previous &&
      v.grounded &&
      (this.previous === 'jump' || this.previous === 'dodge' || this.previous === 'levitate')
    ) {
      this.landing = 0;
      this.weight = this.previous === 'jump' ? 1 : this.previous === 'dodge' ? 0.52 : 0.68;
    } else this.landing += dt;
    this.impact = this.weight * smoothstep(0, 0.108, this.landing) * (1 - smoothstep(0.108, 0.37, this.landing));
    const p = v.animProgress;
    // A body crossing her path can abort either move at full extension.
    const settle = Math.exp(-12 * dt);
    this.dash = a === 'dodge' ? smoothstep(0, 0.34, p) * (1 - smoothstep(0.58, 1, p)) : this.dash * settle;
    this.hop = a === 'jump' ? Math.sin(Math.PI * p) : this.hop * settle;
    // World-space travel resolved in the bearing frame. The sleeve reacts
    // first; the full length of the hair and the train arrive a beat later.
    const lateral = v.vel.x * Math.cos(v.yaw) - v.vel.z * Math.sin(v.yaw);
    const crossing = a === 'dodge' || a === 'jump';
    const lag = 1 - Math.exp(-8 * clothDt);
    const response = 1 - Math.exp(-16 * clothDt);
    this.side += ((crossing ? clamp(lateral / 7, -1, 1) : 0) - this.side) * lag;
    this.spill += ((a === 'fall' ? smoothstep(0, 0.24, v.animTime) : 0) - this.spill) * response;
    this.stream += ((crossing ? 1 : 0) - this.stream) * response;
    this.tail += (this.stream - this.tail) * lag;
  }

  advance(r: Rig, v: CharacterView, contacts: Contacts, dt: number, clothDt: number) {
    const a = v.anim;
    this.travel(v, dt, clothDt);
    this.offering = v.telegraph === 'fire';
    // Both a refused landing and an airborne stun return to 'levitate'.
    // Keep the outgoing pose through the glide, whether or not we saw the
    // stationary first tick. Only a real fire tell can restart the cast.
    this.settling =
      a === 'levitate' && !this.offering && (this.previous === 'fall' || this.previous === 'stagger' || this.settling);
    // The shoulder leads the crumple. Let the arm go slack after the bow,
    // not on top of it, then ease back as she regains control.
    if (a !== 'stagger' || v.animTime >= 0.2)
      this.slack = clamp(this.slack + dt * (a === 'fall' || a === 'stagger' ? 3 : -3), 0, 1);
    // Capture the retracted wrists once per descent, not on every tick.
    const down = a === 'levitate' && v.vel.y < 0 && !this.settling;
    const rebound = this.previous === 'levitate' && this.hoverY !== undefined;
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
      this.sweep = smoothstep(0, 0.81, v.animProgress);
      // The offering hand circles back before a possible chained tell.
      // The other hand and the train can finish their longer sweep.
      this.follow = 1 - smoothstep(0.45, 0.94, v.animProgress);
      // The wrists describe one ellipse: reach early, open out more slowly.
      const reach = v.animProgress;
      this.arc = smoothstep(0, 0.31, reach) * (1 - smoothstep(0.31, 0.84, reach));
    } else if (a === 'levitate' && !this.settling) {
      // Rise progress is normalized even under a low ceiling. Once stopped,
      // record the actual apex, not an assumed excursion above the floor.
      // A blocked touchdown can kick her back UP on tick zero of a
      // recast. With a known apex this is a return to hover, not takeoff.
      if (v.vel.y > 0 && this.hoverY === undefined) {
        if (!v.animProgress) this.baseY = v.pos.y;
        this.lift = smoothstep(0, 1, v.animProgress);
      } else if (!down) {
        // Carry the displayed hands through the rebound even if the
        // first charge tick was skipped. Never rewind to zero lift.
        this.lift = rebound ? 1 - (1 - this.lift) * Math.exp(-13 * dt) : 1;
        this.hoverY = v.pos.y;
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
      const dropping = a === 'fall' || a === 'stagger' || this.settling ? 1 - smoothstep(0, 0.38, v.animTime) : 0;
      this.lift = this.startLift * dropping;
      this.sweep = this.release * dropping;
      this.arc = this.startArc * dropping;
    }
    const travel = this.root.distanceTo(v.pos);
    if (this.yaw !== undefined && travel < 1 && v.grounded) this.steps += travel;
    this.root.copy(v.pos);
    this.clock += dt;
    // Let the hover settle through the release instead of cutting the sway
    // on the first cast tick. A recast picks up the same pendulum phase.
    const hover = a === 'levitate' && this.offering ? Math.sin(3.9 * this.clock) * this.lift : 0;
    this.float += (hover - this.float) * (1 - Math.exp(-10 * dt));
    this.buckle = a === 'stagger' ? smoothstep(0, 0.2, v.animTime) * (1 - smoothstep(0.45, 0.98, v.animProgress)) : 0;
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
    if (!v.grounded || a === 'dead' || a === 'jump') return;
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
  // Offset the IK targets, never the solved sockets. Keep the offering
  // palm still under the VFX dragon, letting the other arm ride the swell.
  gesture(target: T.Vector3, right: boolean) {
    if (right) {
      if (this.offering) return;
      target.y -= 0.245 * this.dash + 0.43 * this.buckle + 0.11 * this.impact;
      target.z += 0.13 * this.dash + 0.146 * this.hop;
      target.x -= 0.12 * this.hop - 0.09 * this.stream;
    } else {
      target.y += 0.087 * this.float + 0.29 * this.hop + 0.14 * this.dash - 0.22 * this.buckle;
      target.z += 0.39 * this.buckle - 0.15 * this.dash;
      target.x += 0.14 * this.hop;
    }
  }

  dress(r: Rig, v: CharacterView) {
    const p = r.parts,
      t = this.clock,
      air = this.lift;
    const fold = this.buckle;
    const sink = 0.19 * fold + 0.112 * this.impact + 0.095 * this.dash;
    const lean = 0.031 * Math.sin(2 * t) - 0.063 * this.sweep + 0.066 * this.float + 0.123 * this.side;
    const base = 0.878 + 0.008 * Math.sin(2.7 * t) + 0.059 * this.float - sink;
    const twist = -0.23 + 0.054 * Math.sin(2.1 * t) + 0.28 * this.sweep + 0.27 * this.arc;
    const pitch = 0.72 * fold + 0.46 * this.dash + 0.17 * this.impact + 0.15 * this.arc + 0.31 * this.spill;
    // Gather the skirt when the knees give. The neck follows the spine in
    // an arc, rather than letting the head translate through the collar.
    p.hips.matrixWorld
      .makeRotationY(twist * 0.45)
      .scale(this.delta.set(1 - 0.31 * this.stream, 0.94 - sink / 0.93, 1))
      .setPosition(0, base, 0);
    p.chest.matrixWorld
      .makeRotationX(pitch)
      .multiply(this.deltaMatrix.makeRotationY(twist))
      .setPosition(lean * 0.4, base + 0.018, 0.01 - 0.1 * fold);
    this.point.set(lean * 0.6, 0.532, 0.012).applyMatrix4(p.chest.matrixWorld);
    p.hood.matrixWorld
      .makeRotationY(-0.135 + 0.23 * this.sweep)
      .multiply(
        this.deltaMatrix.makeRotationX(
          0.99 * fold + 0.22 * this.dash + 0.17 * this.impact + 0.42 * this.spill - 0.086 * air,
        ),
      )
      .scale(this.delta.setScalar(0.46))
      .setPosition(this.point);
    this.point.set(0, 0.084, -0.05).applyMatrix4(p.hood.matrixWorld);
    p.sash.matrixWorld
      .makeRotationY(this.drift - 0.065 + 0.54 * this.side + 0.165 * this.float)
      .multiply(this.deltaMatrix.makeRotationX(0.14 * this.tail - 0.15 * fold + 0.12 * this.impact + 0.29 * this.spill))
      .setPosition(this.point);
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
      const gather = Math.min(1, (this.point.y - 0.024) / (s < 0 ? 1.08 : 0.85));
      cloth.matrixWorld
        .makeRotationY(s * (0.34 * this.stream - 0.185) + 0.53 * this.drift + 0.28 * this.side)
        .multiply(this.deltaMatrix.makeRotationX(0.54 * this.stream + 0.13 * this.impact))
        .scale(this.delta.set(1, gather, 1))
        .setPosition(this.point);
      const foot = s < 0 ? p.footR : p.footL;
      const boot = (s < 0 ? p.bootR : p.bootL).matrixWorld;
      if (!v.grounded || v.anim === 'jump') {
        boot.makeScale(0, 0, 0);
        continue;
      }
      this.point.setFromMatrixPosition(foot.matrixWorld);
      // The concealed knee can hit its IK reach during the landing dip.
      // Keep the sole planted and shear the stocking back to the skirt.
      if (v.anim !== 'walk' && v.anim !== 'run' && v.anim !== 'dead') this.point.y = 0.012;
      boot.makeRotationY(0.15 * s).setPosition(this.point);
      boot.elements[6] = (-0.04 - this.point.z - 0.079 * this.wind) / 0.42;
    }
  }
  private deltaMatrix = new T.Matrix4();
  // Keep the palm poised near the mark even before takeoff. The fire
  // tell starts without a preparatory animation, on the first rising tick.
  get palmDrop() {
    return this.offering ? 0 : 0.07 * (1 - this.lift) + 0.93 * smoothstep(0, 1, this.slack);
  }
  get palmSweep() {
    return this.offering ? 0 : this.sweep * this.follow;
  }
  get wave() {
    return 0.035 * Math.sin(3 * this.clock);
  }
  get wind() {
    return Math.min(1, this.flutter + 0.57 * this.tail + 0.24 * this.spill);
  }
}
