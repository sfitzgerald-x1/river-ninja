import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import { angleDiff, smoothstep } from '../../core/math';
import type { Contacts } from './contacts';
import type { Rig } from './pose';

const up = new T.Vector3(0, 1, 0),
  roll = new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), 2.106);
class Boot {
  world = new T.Vector3();
  from = new T.Vector3();
  goal = new T.Vector3();
  normal = new T.Vector3(0, 1, 0);
  ankle = new T.Vector3();
  rotation = new T.Quaternion();
  lift = 0;
  height = 0;
  sampleX = Infinity;
  sampleZ = Infinity;
  angle = 0;
  phase = 1;
}

// A 17 m/s ram has an aerial interval. A walk cycle retimed to that
// speed still skates: advance by distance travelled and hold each contact
// in world space, even on the curved part of the charge.
export class KingStep {
  private boots = [new Boot(), new Boot()];
  private origin = new T.Vector3();
  private target = new T.Vector3();
  private pole = new T.Vector3();
  private offset = new T.Vector3();
  private q = new T.Quaternion();
  private tilt = new T.Quaternion();
  readonly normal = new T.Vector3(0, 1, 0);
  private ready = false;
  private index = 0;
  private running = false;
  private launching = false;
  private distance = 0;
  private clock = 0;
  update(v: CharacterView, r: Rig, contacts: Contacts, dt: number) {
    const { anim: a, animProgress: p, pos, yaw } = v;
    this.clock += dt;
    const charge = a === 'rush' ? 1 : v.telegraph === 'rush' ? smoothstep(0, 0.86, p) : 0;
    const stagger = a === 'stagger' ? Math.sin(v.animTime * 18) * Math.exp(-1.7 * v.animTime) : 0;
    const load = a === 'recover' ? 1 - smoothstep(0, 0.52, p) : v.telegraph === 'slam' ? smoothstep(0.14, 0.91, p) : 0;
    const hack = a === 'attack' ? Math.sin(p * Math.PI) * (v.comboIndex === 1 ? 1 : -1) : 0;
    const travel = Math.hypot(pos.x - this.origin.x, pos.z - this.origin.z);
    const reset = !this.ready || travel > 1.5;
    this.ready = v.grounded;
    this.origin.copy(pos);
    const spine = r.parts.chest.parent!;
    spine.rotateX(0.061 + 0.35 * charge + 0.18 * load);
    spine.rotateY(0.46 * hack + 0.24 * stagger);
    r.parts.hood.parent!.rotateY(1.1 * stagger);
    const rush = a === 'rush';
    if (rush && (!this.running || reset)) {
      this.launching = !reset;
      this.distance = 0;
      // Launch from the last two contacts, not from a synthetic stride.
      for (let i = 0; i < 2; i++) this.boots[i].from.copy(this.boots[i].world);
    }
    if (rush && !reset) this.distance += travel;
    const hips = r.parts.hips.matrixWorld.elements;
    if (v.grounded) {
      const bounce = rush
        ? 0.073 * Math.sin((Math.PI * this.distance) / 1.55) ** 2
        : 0.014 * Math.sin(this.clock * 2.73);
      r.scene.position.y += 0.839 + bounce - 0.072 * charge - 0.078 * load - 0.048 * Math.abs(hack) - hips[13];
    } else r.scene.position.y += 0.873 - hips[13];
    r.scene.updateMatrixWorld(true);
    if (!v.grounded) {
      const fold = Math.sin(Math.PI * p);
      for (let i = 0; i < 2; i++) {
        const sign = i ? -1 : 1;
        const ankle = (i ? r.parts.footR : r.parts.footL).parent!;
        contacts.solve(
          ankle,
          this.target.set(
            sign * (0.62 - 0.275 * fold),
            0.148 + fold * (0.284 + 0.121 * sign),
            -0.41 * fold + 0.16 * sign,
          ),
          false,
          this.pole.set(sign * 0.93, 0, 1),
          this.q.setFromAxisAngle(up, 0.34 * sign).multiply(roll),
        );
      }
      this.running = false;
      return;
    }
    let error = 0.16,
      step = -1;
    for (let i = 0; i < 2; i++) {
      const b = this.boots[i],
        s = i ? -1 : 1;
      const width = 0.904 - 0.597 * charge;
      b.goal
        .set(s * width, 0, 0.125 - 0.078 * s + 0.35 * charge * (i ? -1 : 1))
        .applyAxisAngle(up, yaw)
        .add(pos);
      if (reset) {
        b.world.copy(b.goal);
        b.sampleX = Infinity;
        b.phase = 1;
        b.angle = yaw;
      }
      const gap = Math.hypot(b.goal.x - b.world.x, b.goal.z - b.world.z);
      if (b.phase < 1) this.index = i;
      if (gap > error) {
        step = i;
        error = gap;
      }
    }
    if (!rush && step >= 0 && this.boots[this.index].phase === 1) {
      const b = this.boots[step];
      this.index = step;
      b.phase = 0;
      b.from.copy(b.world);
    }
    let downhill = 0;
    for (let i = 0; i < 2; i++) {
      const b = this.boots[i],
        s = i ? -1 : 1;
      let lift = 0;
      if (rush) {
        // One metre of contact per 3.10 m stride, then fold the heel
        // under the seat and swing the knee past the other leg.
        const d = (this.distance + 1.55 * i + 0.46) % 3.1;
        const u = smoothstep(0.97, 3.1, d);
        if (reset || d < travel || d > 0.97) {
          b.world
            .set(s * 0.306, 0, 0.64 - d + 3.1 * u)
            .applyAxisAngle(up, yaw)
            .add(pos);
          b.angle = yaw;
        }
        lift = 0.38 * Math.sin(Math.PI * Math.max(0, (d - 0.97) / 2.13));
        if (this.launching && this.distance < 1.09) {
          if (i) {
            const progress = this.distance / 1.09;
            b.goal
              .set(-0.306, 0, 1.73 - this.distance)
              .applyAxisAngle(up, yaw)
              .add(pos);
            b.world.lerpVectors(b.from, b.goal, smoothstep(0, 1, progress));
            lift = 0.324 * Math.sin(Math.PI * progress);
          } else b.world.lerp(b.from, 1 - smoothstep(0.55, 1.09, this.distance));
        }
        b.phase = 1;
      } else if (b.phase < 1) {
        b.phase = Math.min(1, b.phase + dt / 0.138);
        b.world.lerpVectors(b.from, b.goal, smoothstep(0, 1, b.phase));
        lift = 0.129 * Math.sin(Math.PI * b.phase);
        b.angle += angleDiff(b.angle, yaw) * b.phase;
      }
      b.lift = lift;
      // Cache the plane under each planted ball separately: v.pos.y is
      // the height at the middle of a stance almost two metres across.
      if (r.groundSampler) {
        if (b.world.x !== b.sampleX || b.world.z !== b.sampleZ) {
          b.sampleX = b.world.x;
          b.sampleZ = b.world.z;
          const floor = r.groundSampler(b.sampleX, b.sampleZ, pos.y);
          b.height = floor.y;
          b.normal.copy(floor.normal).normalize();
        }
        downhill = Math.min(downhill, b.height - pos.y);
      }
    }
    this.normal.addVectors(this.boots[0].normal, this.boots[1].normal).normalize().applyAxisAngle(up, -yaw);
    // On a step-in the motor advances 70 cm before the back foot can
    // release. Carry the pelvis over the two boots, not the motor centre.
    if (!rush) {
      this.target.lerpVectors(this.boots[0].world, this.boots[1].world, 0.5).sub(pos).applyAxisAngle(up, -yaw);
      r.scene.position.x += this.target.x * 0.86 + this.normal.x * 0.31;
      r.scene.position.z += (this.target.z - 0.125) * 0.86 + this.normal.z * 0.31;
    }
    if (downhill < 0) r.scene.position.y += Math.max(-0.21, 0.51 * downhill);
    r.scene.updateMatrixWorld(true);
    for (let i = 0; i < 2; i++) {
      const b = this.boots[i],
        s = i ? -1 : 1;
      const ball = i ? r.parts.footR : r.parts.footL,
        foot = ball.parent!;
      const turn = angleDiff(yaw, b.angle) + s * (0.48 - 0.39 * charge);
      this.q.setFromAxisAngle(up, turn).multiply(roll);
      if (r.groundSampler) {
        this.offset.copy(b.normal).applyAxisAngle(up, -yaw);
        this.q.premultiply(this.tilt.setFromUnitVectors(up, this.offset));
      }
      const scale = this.offset.setFromMatrixColumn(foot.matrixWorld, 1).length();
      this.target.copy(b.world).sub(pos).applyAxisAngle(up, -yaw);
      this.target.y = 0.023 + b.lift + (r.groundSampler ? b.height - pos.y : 0);
      b.ankle.copy(this.target).sub(this.offset.copy(ball.position).multiplyScalar(scale).applyQuaternion(this.q));
      b.rotation.copy(this.q);
    }
    // The stride may still be in progress after a flurry ends. Ankle IK
    // alone clamps an unreachable ankle upwards, lifting both feet at once.
    // Project the pelvis into the support leg's reach sphere *before* either
    // solve. Translate by only the excess, keeping the planted ball fixed.
    if (!rush) {
      const support = this.boots[this.index].lift > 0 ? 1 - this.index : this.index;
      const ankle = (support ? r.parts.footR : r.parts.footL).parent!;
      const shin = ankle.parent!,
        hip = shin.parent!;
      this.offset.setFromMatrixPosition(hip.matrixWorld);
      this.pole.setFromMatrixPosition(shin.matrixWorld);
      const reach =
        this.pole.distanceTo(this.offset) +
        this.pole.distanceTo(this.target.setFromMatrixPosition(ankle.matrixWorld)) -
        0.002;
      this.target.subVectors(this.boots[support].ankle, this.offset);
      const length = this.target.length();
      if (length > reach) {
        r.scene.position.addScaledVector(this.target, 1 - reach / length);
        r.scene.updateMatrixWorld(true);
      }
    }
    for (let i = 0; i < 2; i++) {
      const b = this.boots[i],
        foot = (i ? r.parts.footR : r.parts.footL).parent!;
      contacts.solve(foot, b.ankle, true, this.pole.set((i ? -1 : 1) * (3.1 - 2.84 * charge), 0.27, 1), b.rotation);
    }
    this.running = rush;
  }
}
