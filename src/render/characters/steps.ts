import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import { angleDiff, clamp, smoothstep } from '../../core/math';
import type { Contacts } from './contacts';

class Shoe {
  point = new T.Vector3();
  from = new T.Vector3();
  goal = new T.Vector3();
  landing = new T.Vector3();
  yaw = 0;
  startYaw = 0;
  angle = 0;
  phase = 1;
  elapsed = 0;
  duration = 0;
  lift = 0;
}

/** Attack clips have no reliable root track. Keep their original hips and
 * blade timing; advance a separate pair of world-space toe contacts by the
 * actual interpolated travel (including assist, hit-stop and collisions). */
export class CombatSteps {
  private shoes = [new Shoe(), new Shoe()];
  private ready = false;
  private active = false;
  private holding = false;
  private next = 0;
  private distance = 0;
  private ankle = new T.Vector3();
  private hip = new T.Vector3();
  private knee = new T.Vector3();
  private rotation = new T.Quaternion();
  private pitch = new T.Quaternion();

  // Remember the last rendered stance, not frame zero of the next clip.
  remember(v: CharacterView, nodes: Record<string, T.Object3D>, yaw: number) {
    this.active = false;
    this.ready = v.grounded && (v.height >= 1.35 || v.anim === 'crouch' || v.anim === 'sneak');
    if (!this.ready) return;
    for (let i = 0; i < 2; i++) {
      const s = this.shoes[i];
      const p = s.point.setFromMatrixPosition((i ? nodes.ball_r : nodes.ball_l).matrixWorld);
      this.ankle.setFromMatrixPosition((i ? nodes.foot_r : nodes.foot_l).matrixWorld);
      s.yaw = yaw + Math.atan2(p.x - this.ankle.x, p.z - this.ankle.z);
      p.applyAxisAngle(T.Object3D.DEFAULT_UP, yaw);
      p.x += v.pos.x;
      p.z += v.pos.z;
    }
  }

  update(
    v: CharacterView,
    nodes: Record<string, T.Object3D>,
    yaw: number,
    dt: number,
    dx: number,
    dz: number,
    contacts: Contacts,
  ) {
    const a = v.anim;
    const gait = a === 'walk' || a === 'run';
    const speedXZ = Math.hypot(v.vel.x, v.vel.z);
    // Don't abruptly retarget a walking foot if the release frame has no travel.
    const release = this.holding && a === 'chargeSpin';
    this.holding = a === 'chargeWindup';
    // Keep the normal leg cycle on a sprint throw: the arm overlay does
    // not interrupt its plant clock.
    const attack =
      a === 'swipe' ||
      a === 'airSwipe' ||
      a === 'chargeWindup' ||
      a === 'chargeSpin' ||
      a === 'assassinate' ||
      a === 'dropLand' ||
      (a === 'throw' && speedXZ <= 9.5);
    const locked = v.targetId != null && gait;
    const recovering = this.active && a === 'idle';
    // Let the last airborne stride land before handing its world anchor to
    // the gait solver. No fresh strides during this short outgoing blend.
    const leaving = this.active && !locked && (gait || a === 'sprint') && Math.hypot(dx, dz) <= 1;
    const finishing = leaving && (this.shoes[0].phase < 1 || this.shoes[1].phase < 1);
    if (!v.grounded || !(attack || locked || recovering || finishing)) return false;
    if (this.active && dt === 0 && dx === 0 && dz === 0) {
      this.apply(v, nodes, yaw, contacts);
      return true;
    }
    const travel = this.ready ? Math.hypot(dx, dz) : 0;
    if (travel > 1) this.ready = false;
    const speed = this.ready && dt > 0 ? Math.min(12, travel / dt) : 0;
    const moving = smoothstep(0.15, 2.6, speed);
    const fast = smoothstep(3.5, 8, speed);
    const pace = smoothstep(3.5, 8, Math.max(speed, speedXZ));
    const cos = Math.cos(yaw),
      sin = Math.sin(yaw);
    // Longer, lower transfers while winding up. Blend by actual travel so
    // a burst of momentum from a dash can still use the emergency push-off.
    const measured = a === 'chargeWindup' && speed > 0.15 ? 1 - smoothstep(1.6, 3.5, Math.max(speed, speedXZ)) : 0;
    const stride = 0.34 + 0.17 * moving + 0.07 * fast;
    const anticipation = travel > 0 ? (moving * (0.19 + 0.035 * fast)) / travel : 0;
    const entering = !this.active || !this.ready;
    if (entering) {
      this.distance = stride;
      this.next = dx * cos - dz * sin < -Math.abs(dx * sin + dz * cos) ? 1 : 0;
    } else this.distance += travel;
    // The lead foot reaches into the cut. Keep the rear knee open across
    // the charge; exchange the lead as the hips turn over in the finisher.
    const reverse = a === 'chargeSpin' ? smoothstep(0.34, 0.58, v.animProgress) : 0;
    const lateral = travel > 0 ? Math.abs(dx * cos - dz * sin) / travel : 0;
    for (let i = 0; i < 2; i++) {
      const s = this.shoes[i],
        side = i ? -1 : 1;
      const width = side * (0.205 - (0.059 + 0.068 * lateral) * moving);
      const length =
        0.105 + side * (1 - 2 * reverse) * (0.207 - (0.122 + 0.048 * fast) * moving) * (1 - measured * moving * 0.67);
      s.goal.set(
        v.pos.x + width * cos + length * sin + dx * anticipation,
        0.013,
        v.pos.z - width * sin + length * cos + dz * anticipation,
      );
      s.angle = yaw + side * (i ? 0.63 : 0.1) * (1 - 0.7 * moving);
      if (entering) {
        if (!this.ready) {
          s.point.copy(s.goal);
          s.yaw = s.angle;
        } else if (s.point.y > 0.06) {
          this.next = i;
        } else s.point.y = s.goal.y;
        s.phase = 1;
      }
    }
    // Feet take turns. At lunge speed allow a short flight phase; waiting
    // for double support here would leave the pushing leg a metre behind.
    const front = this.shoes[this.next],
      back = this.shoes[1 - this.next];
    const gap = front.point.distanceTo(front.goal);
    const otherGap = back.point.distanceTo(back.goal);
    // A support leg can run out of reach before the opposite foot lands.
    // Test the actual ankle (including heel roll), not the toe-to-goal gap.
    // At low frame rates both feet may already need to leave the ground.
    const deadline = v.plantAt;
    const planted = deadline !== undefined && v.animProgress >= deadline;
    const progress = deadline === undefined ? 0 : planted ? 1 : v.animProgress / deadline;
    const liftFront = this.endangered(v, nodes, yaw, this.next);
    const liftBack = this.endangered(v, nodes, yaw, 1 - this.next);
    let swing = -1;
    if (
      front.phase === 1 &&
      back.phase >= 1 - fast * 0.57 &&
      ((this.distance >= stride && speed > 0.15) || gap > 0.49 || (!moving && gap > 0.145) || front.point.y > 0.06)
    )
      swing = this.next;
    else if (front.phase === 1 && back.phase === 1 && otherGap > (moving ? 0.59 : 0.145)) swing = 1 - this.next;
    for (let i = 0; i < 2; i++) {
      const s = this.shoes[i];
      const urgent = s === front ? liftFront : liftBack;
      const launch = deadline !== undefined && travel > 0.18 && s.phase === 1;
      // A hitch may skip the entire approach. The deadline forbids a new
      // planned stride, never an emergency release of an unreachable support.
      if (!leaving && (urgent || (!planted && (launch || (i === swing && !liftBack))))) {
        s.from.copy(s.point);
        s.startYaw = s.yaw;
        const normal = 0.151 - 0.029 * moving - 0.055 * pace;
        const walk = clamp(0.305 / Math.max(speed, 0.1), 0.14, 0.31);
        s.duration = normal + measured * (walk - normal);
        s.lift = 0.072 + 0.04 * moving * (1 - measured) + 0.048 * fast;
        s.elapsed = s.phase = 0;
        this.next = 1 - i;
        this.distance = 0;
      }
      if (s.phase < 1) {
        const first = s.phase === 0;
        // Never skip the airborne sample, even if a hitch lasts longer
        // than this swing. The elapsed clock retains the overshoot.
        s.elapsed += dt;
        const clock = s.elapsed / s.duration;
        // A supplied attack deadline owns touchdown. Do not finish early
        // and launch a second stride just before the body brakes.
        const phase = deadline === undefined ? clock : Math.max(s.phase, progress, Math.min(0.6, clock));
        s.phase = Math.min(first ? 0.75 : 1, phase);
        // Aim ahead during swing, then commit to a landing point before
        // the shoe comes down. A sudden hit-stop mustn't drag it back.
        if (deadline !== undefined && (s.point.y > 0.03 || first) && (planted || progress > 0.65)) {
          // Land in a split stance, not a running stride beyond the end of
          // the committed step. Never move a foot already in contact.
          const side = i ? -1 : 1;
          // The heavy strike carries the right hip forward over the toes.
          const spin = a === 'chargeSpin';
          const length = spin ? 0.18 + side * 0.08 : 0.105 + side * 0.207;
          const width = side * (spin ? 0.14 : 0.205);
          s.landing.set(v.pos.x + width * cos + length * sin, 0.013, v.pos.z - width * sin + length * cos);
        } else if (!leaving && (first || (s.phase < 0.84 && !(release && !travel)))) {
          const lead = travel > 0 ? Math.min(0.39, speed * s.duration * (1 - s.phase)) / travel : 0;
          s.landing.set(s.goal.x + lead * dx, s.goal.y, s.goal.z + lead * dz);
        }
        const w = smoothstep(v.height < 1.35 ? 0.15 : 0.08 + measured * 0.05, 0.92 - measured * 0.05, s.phase);
        s.point.lerpVectors(s.from, s.landing, w);
        s.point.y += s.lift * Math.sin(Math.PI * s.phase);
        s.yaw = s.startYaw + w * angleDiff(s.startYaw, s.angle);
      }
    }
    this.apply(v, nodes, yaw, contacts);
    this.ready = this.active = true;
    return true;
  }

  private endangered(v: CharacterView, nodes: Record<string, T.Object3D>, yaw: number, i: number) {
    const shoe = this.shoes[i];
    if (shoe.phase < 1 || shoe.point.distanceToSquared(shoe.goal) < 0.01) return false;
    const ankle = this.target(v, nodes, yaw, i);
    const calf = ankle.parent!;
    this.hip.setFromMatrixPosition(calf.parent!.matrixWorld);
    const scale = this.knee.setFromMatrixColumn(ankle.matrixWorld, 1).length();
    const reach = (calf.position.length() + ankle.position.length()) * scale;
    return this.hip.distanceTo(this.ankle) > reach + 0.032;
  }

  private target(v: CharacterView, nodes: Record<string, T.Object3D>, yaw: number, i: number) {
    const ankle = i ? nodes.foot_r : nodes.foot_l;
    const ball = i ? nodes.ball_r : nodes.ball_l;
    const shoe = this.shoes[i];
    const toe = shoe.point;
    this.ankle
      .set(toe.x - v.pos.x, Math.max(0.013, toe.y), toe.z - v.pos.z)
      .applyAxisAngle(T.Object3D.DEFAULT_UP, -yaw);
    const facing = angleDiff(yaw, shoe.yaw);
    // UAL's ankle → ball axis is +Y. Roll the heel up on push-off, rather
    // than stretching the planted leg or letting the toe slip backwards.
    const roll = smoothstep(0.15, 0.54, -this.ankle.z) * 0.91;
    this.rotation
      .setFromAxisAngle(T.Object3D.DEFAULT_UP, facing)
      .multiply(this.pitch.setFromAxisAngle(right, 2.106 + roll));
    const scale = this.knee.setFromMatrixColumn(ankle.matrixWorld, 1).length();
    this.ankle.sub(this.knee.copy(ball.position).multiplyScalar(scale).applyQuaternion(this.rotation));
    return ankle;
  }

  private apply(v: CharacterView, nodes: Record<string, T.Object3D>, yaw: number, contacts: Contacts) {
    for (let i = 0; i < 2; i++) {
      const ankle = this.target(v, nodes, yaw, i);
      const bend = clamp(angleDiff(yaw, this.shoes[i].yaw), -1, 1) * 0.6 + (i ? -0.36 : 0.36);
      this.knee.set(Math.sin(bend), 0, Math.cos(bend));
      contacts.solve(ankle, this.ankle, v.height < 1.35 || this.shoes[i].point.y < 0.03, this.knee, this.rotation);
    }
  }
}
const right = new T.Vector3(1, 0, 0);
