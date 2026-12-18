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
  private ready = false;
  private index = 0;
  private running = false;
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
    if (rush && !this.running) this.distance = 0;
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
        b.phase = 1;
        b.angle = yaw;
      }
      const gap = b.goal.distanceTo(b.world);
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
    for (let i = 0; i < 2; i++) {
      const b = this.boots[i],
        s = i ? -1 : 1;
      let lift = 0;
      if (rush) {
        // One metre of contact per 3.10 m stride, then fold the heel
        // under the seat and swing the knee past the other leg.
        const d = (this.distance + 1.55 * i + 0.46) % 3.1;
        const u = smoothstep(0.97, 3.1, d);
        if (!this.running || reset || d < travel || d > 0.97) {
          b.world
            .set(s * 0.306, 0, 0.64 - d + 3.1 * u)
            .applyAxisAngle(up, yaw)
            .add(pos);
          b.angle = yaw;
        }
        lift = 0.38 * Math.sin(Math.PI * Math.max(0, (d - 0.97) / 2.13));
        b.phase = 1;
      } else if (b.phase < 1) {
        b.phase = Math.min(1, b.phase + dt / 0.138);
        b.world.lerpVectors(b.from, b.goal, smoothstep(0, 1, b.phase));
        lift = 0.129 * Math.sin(Math.PI * b.phase);
        b.angle += angleDiff(b.angle, yaw) * b.phase;
      }
      const ball = i ? r.parts.footR : r.parts.footL,
        foot = ball.parent!;
      const turn = angleDiff(yaw, b.angle) + s * (0.48 - 0.39 * charge);
      this.q.setFromAxisAngle(up, turn).multiply(roll);
      const scale = this.offset.setFromMatrixColumn(foot.matrixWorld, 1).length();
      this.target.copy(b.world).sub(pos).applyAxisAngle(up, -yaw);
      this.target.y = 0.023 + lift;
      this.target.sub(this.offset.copy(ball.position).multiplyScalar(scale).applyQuaternion(this.q));
      contacts.solve(foot, this.target, true, this.pole.set(s * (3.1 - 2.84 * charge), 0.27, 1), this.q);
    }
    this.running = rush;
  }
}
