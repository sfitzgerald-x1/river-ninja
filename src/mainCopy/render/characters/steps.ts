import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import { angleDiff, clamp, smoothstep } from '../../core/math';
import type { Contacts } from './contacts';
import { hop, stroke } from './strikes';

// A target can remain selected during a free run. Use the lateral stance
// only outside the forward cone, never just because the HUD has a lock.
export function strafing(v: CharacterView) {
  if (v.kind !== 'player' || v.targetId == null || (v.anim !== 'walk' && v.anim !== 'run')) return false;
  const { x, z } = v.vel;
  const forward = x * Math.sin(v.yaw) + z * Math.cos(v.yaw);
  return forward <= 0.5 * Math.hypot(x, z);
}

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
  releaseAt = -1;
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
  private sinceStep = 0;
  private strike = -1;
  private stepped = 0;
  private travelling = false;
  private gathering = false;
  sink = 0;
  private ankle = new T.Vector3();
  private hip = new T.Vector3();
  private knee = new T.Vector3();
  private rotation = new T.Quaternion();
  private pitch = new T.Quaternion();
  private authored = new T.Quaternion();
  private momentum: CharacterView['anim'] | '' = '';
  private stagger = false;
  private settling = false;

  // Remember the last rendered stance, not frame zero of the next clip.
  remember(v: CharacterView, nodes: Record<string, T.Object3D>, yaw: number) {
    this.active = false;
    this.momentum = '';
    this.sink = 0;
    this.strike = -1;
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
    if (a !== 'hurt') this.stagger = false;
    if (!v.grounded || stroke(a) || a === 'sprintAttack' || a === 'slideAttack') this.settling = false;
    if (v.grounded && stroke(a)) {
      this.strokeStep(v, nodes, yaw, dx, dz, contacts);
      return true;
    }
    if (v.grounded && (a === 'sprintAttack' || a === 'slideAttack')) {
      this.advanceCut(v, nodes, yaw, contacts);
      return true;
    }
    if (this.momentum) {
      // A slow render can cross both the plant deadline and the end of the
      // attack. Finish airborne shoes on display time, including into gait.
      const settle = v.grounded && stroke(this.momentum);
      this.stagger = a === 'hurt' && settle;
      for (let i = 0; i < 2; i++) {
        const shoe = this.shoes[i];
        if (settle && shoe.phase < 1) {
          this.settling = true;
          shoe.from.copy(shoe.point);
          shoe.landing.copy(shoe.goal);
          shoe.startYaw = shoe.yaw;
          shoe.elapsed = shoe.phase = 0;
          shoe.duration = 0.12;
          shoe.lift = this.stagger ? 0.055 : 0;
        } else shoe.phase = 1;
      }
      this.momentum = '';
    }
    // Keep the normal leg cycle on a sprint throw: the arm overlay does
    // not interrupt its plant clock.
    const attack =
      a === 'swipe' ||
      a === 'airSwipe' ||
      a === 'chargeWindup' ||
      a === 'chargeSpin' ||
      a === 'assassinate' ||
      a === 'finisher' ||
      a === 'dropLand' ||
      (a === 'throw' && speedXZ <= 9.5);
    const locked = strafing(v);
    const recovering = this.active && (a === 'idle' || this.stagger || this.settling);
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
    const stalking = a === 'chargeWindup' && speed > 0.15 && speed <= 1.8 && speedXZ < 3.5;
    const driving = a === 'chargeSpin' || (a === 'chargeWindup' && !stalking && speed > 1.8);
    let stride = 0.68 + 0.24 * fast;
    if (stalking) stride = clamp(0.64 * speed, 0.46, 0.76);
    else if (locked) stride = 0.73 + 0.43 * pace;
    else if (driving) stride = 0.34 + 0.17 * moving + 0.07 * fast;
    // Centre the next support window on the hips. Each shoe supports one
    // *pair* of strides minus its swing. Trailing far behind that midpoint
    // would force a second, tiny correction before the next weight shift.
    const cadence = stalking || locked;
    const duration = stalking
      ? clamp((0.8 * stride) / speed, 0.28, 0.54)
      : locked
        ? clamp((2 * stride - 0.58) / Math.max(0.1, speed), 0.177, 0.45)
        : 0;
    const ahead = cadence ? clamp(stride - duration * speed * 0.5, 0, 0.46) : moving * (0.19 + 0.035 * fast);
    const anticipation = travel > 0 ? ahead / travel : 0;
    const entering = !this.active || !this.ready;
    const swipe = a === 'swipe' || a === 'airSwipe';
    // One planned step per shoe per cut. Repeated render samples and hit
    // stops must not replenish that budget. An unsafe plant still releases.
    const strike = swipe ? v.comboIndex : -1;
    if (strike !== this.strike || entering) this.stepped = 0;
    this.strike = strike;
    this.sinceStep += dt;
    if (entering) {
      this.sinceStep = 1;
      this.distance = 0;
      this.next = dx * cos - dz * sin < -Math.abs(dx * sin + dz * cos) ? 1 : 0;
    } else this.distance += travel;
    // Absorb taps with the knees. Once committed, the first step is
    // shorter because the rear foot isn't a full stride behind yet.
    if (entering || !this.travelling) {
      this.gathering = cadence;
      if (cadence) this.distance = travel;
    }
    this.travelling = cadence;
    const starting = cadence && this.gathering && this.distance >= 0.085;
    if (starting) {
      const [left, right] = this.shoes;
      this.next = dx * (left.point.x - right.point.x) + dz * (left.point.z - right.point.z) > 0 ? 1 : 0;
      this.distance = stride;
      this.sinceStep = 1;
    }
    // The lead foot reaches into the cut. Keep the rear knee open across
    // the charge; exchange the lead as the hips turn over in the finisher.
    const reverse = a === 'chargeSpin' ? smoothstep(0.34, 0.58, v.animProgress) : 0;
    const lateral = travel > 0 ? Math.abs(dx * cos - dz * sin) / travel : 0;
    for (let i = 0; i < 2; i++) {
      const s = this.shoes[i],
        side = i ? -1 : 1;
      const width = side * (cadence ? 0.138 : 0.205 - (0.059 + 0.068 * lateral) * moving);
      // Pass the shoes in separate fore/aft lanes on a lateral crossover.
      const length = cadence
        ? 0.135 + side * (0.036 + 0.094 * lateral)
        : 0.105 + side * (1 - 2 * reverse) * (0.207 - (0.122 + 0.048 * fast) * moving);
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
    // The finishing bound is over by 120 ms. Gather the rear boot before
    // the blade crosses, even if root interpolation delayed take-off.
    const deadline = this.stagger || this.settling ? undefined : a === 'finisher' ? 0.28 : v.plantAt;
    const planted = deadline !== undefined && v.animProgress >= deadline;
    const progress = deadline === undefined ? 0 : planted ? 1 : v.animProgress / deadline;
    const liftFront = this.endangered(v, nodes, yaw, this.next);
    const liftBack = this.endangered(v, nodes, yaw, 1 - this.next);
    // Never drag the last support out of reach waiting for its partner.
    // Gait can finish the arc from the last rendered height instead.
    if (leaving && (liftFront || liftBack)) return false;
    let swing = -1;
    const ready = this.sinceStep >= (stalking ? 0.5 : locked ? 0.154 : 0.132);
    const firstLunge = swipe && !this.stepped && speed > 2.2;
    const step = driving
      ? back.phase >= 1 - fast * 0.57 && (this.distance >= stride || gap > 0.49)
      : ready && ((this.distance >= stride && moving > 0) || (cadence ? gap > 1.36 : gap > 0.61));
    if (front.phase === 1 && (front.point.y > 0.06 || firstLunge || step)) swing = this.next;
    else if (
      !cadence &&
      (driving || ready) &&
      front.phase === 1 &&
      back.phase === 1 &&
      otherGap > (driving ? 0.59 : 0.64)
    )
      swing = 1 - this.next;
    for (let i = 0; i < 2; i++) {
      const s = this.shoes[i];
      const urgent = s === front ? liftFront : liftBack;
      const launch = deadline !== undefined && travel > 0.18 && s.phase === 1;
      // A hitch may skip the entire approach. The deadline forbids a new
      // planned stride, never an emergency release of an unreachable support.
      const spent = swipe && !!(this.stepped & (1 << i));
      if (!leaving && (urgent || (!spent && !planted && (launch || (i === swing && !liftBack))))) {
        s.from.copy(s.point);
        s.startYaw = s.yaw;
        const normal = 0.151 - 0.029 * moving - 0.055 * pace;
        s.duration = cadence ? (starting ? duration * 0.52 : duration) : swipe ? 0.151 / (v.attackRate ?? 1) : normal;
        s.lift = cadence ? 0.08 + 0.058 * pace : 0.072 + 0.04 * moving + 0.048 * fast;
        this.gathering = false;
        if (swipe) this.stepped |= 1 << i;
        this.sinceStep = 0;
        s.elapsed = s.phase = 0;
        this.next = 1 - i;
        // The opposite foot already carried the start-up weight shift.
        this.distance = starting && stalking ? 0.09 : 0;
      }
      if (s.phase < 1) {
        const first = s.phase === 0;
        // At 2× a 30 Hz sample can cross the entire approach. Land an
        // overdue shoe with the hit rather than adding a mid-cut step.
        s.elapsed += dt;
        const clock = s.elapsed / s.duration;
        // A supplied attack deadline owns touchdown. Do not finish early
        // and launch a second stride just before the body brakes.
        const phase = deadline === undefined ? clock : Math.max(s.phase, progress, Math.min(0.6, clock));
        const overdue = planted && (a === 'finisher' || (swipe && v.attackRate === 2));
        s.phase = Math.min(first && !overdue ? 0.75 : 1, phase);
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
          const lead = travel > 0 ? Math.min(cadence ? 0.87 : 0.39, speed * s.duration * (1 - s.phase)) / travel : 0;
          s.landing.set(s.goal.x + lead * dx, s.goal.y, s.goal.z + lead * dz);
        }
        const edge = v.height < 1.35 ? 0.15 : s.duration > 0.25 ? 0.105 : 0.08;
        const w = smoothstep(edge, 1 - edge, s.phase);
        s.point.lerpVectors(s.from, s.landing, w);
        s.point.y += s.lift * Math.sin(Math.PI * s.phase);
        if ((this.settling || this.stagger) && s.phase < 1) s.point.y = Math.max(0.035, s.point.y);
        s.yaw = s.startYaw + w * angleDiff(s.startYaw, s.angle);
      }
    }
    this.apply(v, nodes, yaw, contacts);
    const grounded = Math.min(this.shoes[0].phase, this.shoes[1].phase);
    if (grounded === 1) this.settling = false;
    // A low guard provides lateral reach. Dip on loading, rise in transit;
    // the next pose consumes this before solving the planted ankles.
    const lift = Math.sin(Math.PI * grounded);
    const walkLanding = this.settling && a === 'walk';
    const sink = walkLanding ? 0.038 : stalking ? 0.038 * (1 - lift) : locked ? 0.17 - 0.03 * lift : 0;
    this.sink += (sink - this.sink) * Math.min(1, dt * 18);
    this.ready = this.active = true;
    return true;
  }

  // One push, one transfer. The rear foot stays anchored until toe-off,
  // then trails the lead foot through the bound. For a late sample (or a
  // wall cancelling plantAt), show at least one airborne pose before landing.
  private strokeStep(
    v: CharacterView,
    nodes: Record<string, T.Object3D>,
    yaw: number,
    dx: number,
    dz: number,
    contacts: Contacts,
  ) {
    const a = v.anim,
      p = v.animProgress;
    const enter = this.momentum !== a;
    const back = a === 'backSlash',
      sideStep = a === 'wideSlash';
    const end =
      v.plantAt ??
      (a === 'heavyAttack'
        ? 0.23 / 0.8
        : a === 'launcher'
          ? 0.15 / 0.62
          : a === 'wideSlash'
            ? 0.16 / 0.46
            : 0.13 / 0.38);
    const phase = back ? hop(v) : end > 0 ? clamp(p / end, 0, 1) : 1;
    const travel = Math.hypot(dx, dz);
    if (enter) this.next = back ? 0 : 1;
    if (sideStep && travel > 0.001 && this.shoes[0].phase === 1 && this.shoes[1].phase === 1)
      this.next = dx * Math.cos(yaw) - dz * Math.sin(yaw) > 0 ? 0 : 1;
    for (let i = 0; i < 2; i++) {
      const shoe = this.shoes[i],
        side = i ? -1 : 1,
        lead = i === this.next;
      const reach = a === 'lunge' ? 0.35 : sideStep ? 0.13 : 0.245;
      const forward = 0.11 - side * reach;
      const width = side * (sideStep ? 0.27 : 0.17);
      shoe.goal.set(width, 0.013, forward).applyAxisAngle(T.Object3D.DEFAULT_UP, yaw);
      shoe.goal.x += v.pos.x;
      shoe.goal.z += v.pos.z;
      if (enter) {
        if (!this.ready) {
          shoe.point.copy(shoe.goal);
          shoe.yaw = yaw;
        }
        shoe.phase = 1;
        shoe.releaseAt = -1;
      }
      const moving = travel > 0.00001;
      const push = lead ? 0 : back || a === 'lunge' ? 0.08 : 0.16;
      if (shoe.phase === 1) {
        const unsafe = this.beyondReach(v, nodes, yaw, i, 0.018);
        const transfer = moving && phase >= push && shoe.point.distanceToSquared(shoe.goal) > 0.01;
        // Even a point-blank strike has to land an incoming running shoe.
        if (!unsafe && !transfer && !(enter && shoe.point.y > 0.03)) continue;
        // Release into the moving frame, not the old world-space anchor.
        shoe.from.copy(shoe.point);
        shoe.from.x -= v.pos.x - dx;
        shoe.from.z -= v.pos.z - dz;
        shoe.startYaw = shoe.yaw;
        shoe.phase = 0;
        shoe.releaseAt = phase >= 0.95 ? p : -1;
      }
      const planned = (phase - push) / (1 - push);
      const t = clamp(shoe.releaseAt < 0 ? planned : (p - shoe.releaseAt) / 0.14, 0, 1);
      const u = shoe.phase === 0 ? Math.min(t, 0.76) : t;
      // Converge in the bearing frame during long leaps. A trailing shoe
      // carried in world space would leave the knee metres behind the hip.
      const f = smoothstep(0, 0.57, u);
      const flight = Math.sin(Math.PI * u);
      const tuck = (lead ? 0.06 : 0.26) * flight * (back ? 1 : -1);
      shoe.goal.x += Math.sin(yaw) * tuck;
      shoe.goal.z += Math.cos(yaw) * tuck;
      shoe.point.copy(shoe.from);
      shoe.point.x += v.pos.x;
      shoe.point.z += v.pos.z;
      shoe.point.lerp(shoe.goal, f);
      const height = back ? 0.32 : lead ? 0.135 : 0.19;
      shoe.point.y = u === 1 ? 0.013 : Math.max(0.035, 0.013 + flight * height, (1 - f) * shoe.from.y);
      shoe.yaw = shoe.startYaw + angleDiff(shoe.startYaw, yaw + side * (i ? 0.1 : 0.49)) * f;
      shoe.phase = Math.max(0.0001, u);
    }
    this.apply(v, nodes, yaw, contacts);
    this.momentum = a;
    this.strike = -1;
    this.sink = this.distance = this.sinceStep = 0;
    this.ready = this.active = true;
  }

  // A sprint cut is one bound, not a pair of running steps. The slide
  // rides on the hips instead: retain both upturned boots through the cut,
  // then fold the bent leg underneath before gathering the extended one.
  private advanceCut(v: CharacterView, nodes: Record<string, T.Object3D>, yaw: number, contacts: Contacts) {
    const low = v.anim === 'slideAttack';
    const enter = this.momentum !== v.anim;
    const deadline = v.plantAt ?? (low ? 0.072 / 0.63 : 0.16 / 0.62);
    const p = v.animProgress;
    for (let i = 0; i < 2; i++) {
      const shoe = this.shoes[i];
      const side = i ? -1 : 1;
      const end = low ? Math.max(deadline, i ? 0.59 : 0.46) : deadline;
      const phase = end > 0 ? clamp(p / end, 0, 1) : 1;
      const gather = low ? smoothstep(i ? 0.28 : 0.21, end, p) : 1;
      if (enter) shoe.releaseAt = -1;
      if (enter && !low) {
        // Never discard an anchor by distance from the capsule. At 15 Hz the
        // sprint's last rendered toe can be over a metre behind this frame.
        shoe.from.copy(shoe.point);
        shoe.from.x -= v.pos.x;
        shoe.from.z -= v.pos.z;
        shoe.from.applyAxisAngle(T.Object3D.DEFAULT_UP, -yaw);
        if (!this.ready) shoe.from.set(side * 0.15, 0.05, 0.1 - side * 0.195);
      }
      // On touchdown stop following the capsule entirely, including during
      // hit-stop, recoil, and the outgoing blend into idle or locomotion.
      if (enter || (shoe.phase < 1 && shoe.releaseAt < 0)) {
        const reach = Math.sin(Math.PI * phase);
        const length = 0.1 - side * 0.195 - (low ? 0 : (i ? 0.07 : 0.52) * reach);
        shoe.point.set(
          side * 0.15,
          0.013 + (low ? 0.15 * Math.sin(Math.PI * gather) : (i ? 0.13 : 0.21) * reach),
          length,
        );
        if (low) {
          const toe = this.ankle.setFromMatrixPosition((i ? nodes.ball_r : nodes.ball_l).matrixWorld);
          // Finish horizontal travel before rolling the sole flat.
          shoe.point.lerp(toe, 1 - Math.min(1, gather / 0.9));
        } else if (phase < 1) {
          shoe.point.lerp(shoe.from, 1 - smoothstep(0, 0.43, phase));
          shoe.point.y = Math.max(0.045, shoe.point.y);
        } else if (enter && shoe.from.y < 0.03) shoe.point.set(shoe.from.x, 0.013, shoe.from.z);
        shoe.point.applyAxisAngle(T.Object3D.DEFAULT_UP, yaw);
        shoe.point.x += v.pos.x;
        shoe.point.z += v.pos.z;
        shoe.yaw = yaw + side * (i ? 0.13 : 0.42);
        shoe.phase = phase;
      }
      if (gather === 0) continue;
      // A zero-distance cut cannot wait for a future plant deadline. Keep
      // a reachable anchor; otherwise lift *before* transferring weight.
      if (!low && phase === 1 && shoe.releaseAt < 0 && this.beyondReach(v, nodes, yaw, i, enter ? -0.001 : 0.032)) {
        shoe.releaseAt = p;
        shoe.from.copy(shoe.point);
        shoe.landing.set(side * 0.15, 0.013, 0.1 - side * 0.195).applyAxisAngle(T.Object3D.DEFAULT_UP, yaw);
        shoe.landing.x += v.pos.x;
        shoe.landing.z += v.pos.z;
      }
      if (shoe.releaseAt >= 0) {
        const t = clamp((p - shoe.releaseAt) / 0.195, 0, 1);
        shoe.point.lerpVectors(shoe.from, shoe.landing, smoothstep(0, 0.85, t));
        shoe.point.y = 0.013 + 0.13 * Math.sin(Math.PI * (0.18 + 0.82 * t));
        shoe.phase = t;
        if (t === 1) shoe.releaseAt = -1;
      }
      const ankle = this.target(v, nodes, yaw, i, gather);
      contacts.solve(ankle, this.ankle, shoe.phase === 1, this.knee.set(side * 0.42, 0, 1), this.rotation);
    }
    this.momentum = v.anim;
    this.strike = -1;
    this.sink = this.distance = this.sinceStep = 0;
    this.ready = this.active = true;
  }

  private endangered(v: CharacterView, nodes: Record<string, T.Object3D>, yaw: number, i: number) {
    const shoe = this.shoes[i];
    if (shoe.phase < 1 || shoe.point.distanceToSquared(shoe.goal) < 0.01) return false;
    return this.beyondReach(v, nodes, yaw, i, 0.032);
  }

  private beyondReach(v: CharacterView, nodes: Record<string, T.Object3D>, yaw: number, i: number, margin: number) {
    const ankle = this.target(v, nodes, yaw, i);
    const calf = ankle.parent!;
    this.hip.setFromMatrixPosition(calf.parent!.matrixWorld);
    const scale = this.knee.setFromMatrixColumn(ankle.matrixWorld, 1).length();
    const reach = (calf.position.length() + ankle.position.length()) * scale;
    return this.hip.distanceTo(this.ankle) > reach + margin;
  }

  private target(v: CharacterView, nodes: Record<string, T.Object3D>, yaw: number, i: number, gather = 1) {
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
    // A skipped landing settles both soles flat before the next toe-off.
    const roll = this.settling && v.anim === 'walk' ? 0 : smoothstep(0.15, 0.54, -this.ankle.z) * 0.91;
    this.rotation
      .setFromAxisAngle(T.Object3D.DEFAULT_UP, facing)
      .multiply(this.pitch.setFromAxisAngle(right, 2.106 + roll));
    if (gather < 1) this.rotation.slerp(ankle.getWorldQuaternion(this.authored), 1 - gather);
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
