import * as T from 'three';
import type { CharacterView, HudView } from '../../core/contract';
import { smoothstep } from '../../core/math';
import type { Contacts } from './contacts';
import type { Rig } from './pose';

const up = T.Object3D.DEFAULT_UP;
const across = new T.Vector3(1, 0, 0);
// UAL: +Y runs along the fingers. The inside of the left hand is +X.
const raised = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(
  up, new T.Vector3(0.6, 0, 0.8), new T.Vector3(0.8, 0, -0.6),
));

/** A cast layered on the motor pose. PlayerAbilities owns save/restore.
 * Only the HUD knows whether this is a held cast or a short tap in startup;
 * only the fire event distinguishes a release from a refused/cancelled cast. */
export class Breath {
  charge?: HudView['fireCharge'];
  private active = false;
  private thrown = false;
  private exit = Infinity;
  private progress = 0;
  private liftTime = 0;
  private step = 1;
  private recovering = false;
  private pitch = 0;
  private power = 0;
  private wind = 0;
  private planted = false;
  private breakAt = Infinity;
  private rise = 0;
  private finish = 0;
  private recover = 0;
  private front = new T.Vector3();
  private rear = new T.Vector3();
  private heel = new T.Vector3();
  private shoe = new T.Quaternion();
  private leadShoe = new T.Quaternion();
  private direction = new T.Vector3();
  private turn = new T.Quaternion();
  private rotation = new T.Quaternion();
  private goal = new T.Vector3();
  private pole = new T.Vector3();
  private dir = new T.Vector3();
  private wrist = new T.Vector3();
  private wristRotation = new T.Quaternion();
  private elbow = new T.Vector3();
  private joints: { bone: T.Object3D; last: T.Quaternion }[];

  constructor(private bones: Record<string, T.Object3D>) {
    const b = bones;
    this.joints = [b.spine_01, b.neck_01, b.upperarm_l, b.lowerarm_l, b.hand_l, b.upperarm_r, b.lowerarm_r, b.hand_r]
      .map(bone => ({ bone, last: new T.Quaternion() }));
  }

  reset() {
    this.active = false;
    this.exit = Infinity;
  }

  sample(v: CharacterView, now: number, fired: boolean, releaseAt: number, free: boolean) {
    const casting = v.anim === 'cast' && !!v.aim;
    if (casting && this.charge?.holding && (!this.active || Number.isFinite(this.exit))) {
      this.active = true;
      this.thrown = this.recovering = false;
      this.exit = Infinity;
      this.progress = this.wind = this.power = 0;
      this.planted = false;
      this.breakAt = Infinity;
      this.finish = Infinity;
      this.pitch = v.aim!.y;
      for (const j of this.joints) j.last.copy(j.bone.quaternion);
    }
    if (!this.active) return false;
    // A short tap can lose its HUD field several steps before the bolt. Keep
    // lifting until startup actually ends. Never steal an attacking socket.
    if (!casting && !free && v.anim !== 'hurt' && v.anim !== 'dodge' && v.anim !== 'vault') {
      this.reset();
      return false;
    }
    if (casting && this.charge?.holding) {
      this.power = (this.charge.level - 1) / 2;
      // Load the shoulder during the hold. The bolt must leave on the
      // event tick, even if the player releases between two render frames.
      this.wind = 0.04 * smoothstep(0.12, 0.32, v.animTime) + 0.045 * smoothstep(0.65, 1.75, v.animTime);
    }
    const still = v.grounded && v.anim === 'idle' && v.vel.x ** 2 + v.vel.z ** 2 < 0.01;
    if (!casting && !Number.isFinite(this.exit)) {
      this.exit = fired && Number.isFinite(releaseAt) ? releaseAt : now;
      this.thrown = fired && free;
      this.planted = this.thrown && still;
      this.rise = NaN;
      this.finish = this.exit + (this.thrown ? 0.245 + 0.132 * this.power : 0);
      this.recover = this.thrown ? 0.205 : free ? 0.175 : 0.115;
    }
    // Break a plant once, never replant on a later landing or restart
    // recovery if a dodge comes halfway through the return.
    if (this.thrown && !this.recovering && (!free || (this.planted && !still))) {
      this.finish = now;
      this.recover = 0.115;
    }
    if (this.planted && !still) this.breakAt = Math.min(now, this.breakAt);
    const age = now - this.exit;
    const returning = now >= this.finish && !casting;
    if (returning && !this.recovering) this.progress = 0;
    this.recovering = returning;
    // Tap startup (150 ms) can end before the lift. Finish it through
    // the first frames of the throw instead of jumping to a raised hand.
    if (casting) this.liftTime = v.animTime;
    const next = !returning
      ? smoothstep(0, 0.195, this.liftTime + Math.max(0, age))
      : smoothstep(0, this.recover, now - this.finish);
    // Blend from what was actually displayed. With a fixed start quaternion
    // an elbow crossing a half turn on takeoff can reverse the whole arc.
    this.step = this.progress === 1 ? 1 : Math.max(0, (next - this.progress) / (1 - this.progress));
    this.progress = next;
    if (returning && next === 1) this.reset();
    return this.active;
  }

  pose(v: CharacterView, rig: Rig, ik: Contacts, aim: T.Vector3, now: number, dt: number) {
    const age = now - this.exit;
    const drive = this.planted ? this.drive(v, rig, ik, now) : 0;
    const { spine_01, neck_01, upperarm_l, upperarm_r, lowerarm_l, hand_l, hand_r } = this.bones;
    if (this.recovering) {
      // Sweep down and out to the current gait. Blending angles alone can
      // carry the arm overhead or jerk it down on the first roll frame.
      const arc = this.progress * (1 - this.progress) * (this.thrown ? 1 : 0.35);
      this.goal.setFromMatrixPosition(hand_l.matrixWorld).lerp(this.wrist, 1 - this.progress);
      this.goal.x += 0.52 * arc;
      this.goal.y -= 0.7 * arc;
      this.pole.setFromMatrixPosition(lowerarm_l.matrixWorld).lerp(this.elbow, 1 - this.progress);
      hand_l.getWorldQuaternion(this.rotation).slerp(this.wristRotation, 1 - this.progress);
    } else {
      const thrust = smoothstep(0, 0.122 + 0.032 * this.power, age);
      const dir = this.direction.copy(aim).applyAxisAngle(up, -rig.yaw);
      // Shoulder line, not pelvis yaw: an airborne bank or a walking swing
      // shouldn't roll the palm. Counterturn the neck to preserve the gaze.
      const span = this.dir.setFromMatrixPosition(upperarm_l.matrixWorld)
        .sub(this.goal.setFromMatrixPosition(upperarm_r.matrixWorld));
      const wind = this.wind * (1 - thrust);
      const yaw = Math.atan2(span.z, span.x) + 0.12 + 1.6 * wind - (0.78 + 0.39 * this.power - 0.55 * dir.x) * thrust;
      // At full power unwind the deep lunge under the extended arm.
      // Retracting hips, chest and hand together folds the trailing silk
      // back over the neck. Let the shoulder lead the follow-through.
      const bend = this.planted && this.power === 1
        ? 0.27 * (1 - smoothstep(0.154, 0.245, age))
        : 0.16 + 0.25 * this.power;
      const lean = thrust * bend * (1 - 0.55 * dir.y);
      this.twist(spine_01, yaw);
      this.twist(spine_01, lean, across);
      this.twist(neck_01, -lean * 0.75, across);
      this.twist(neck_01, -yaw + 0.46 * drive);
      const height = (upperarm_l.matrixWorld.elements[13] + upperarm_r.matrixWorld.elements[13]) * 0.5;
      this.pitch += (aim.y - this.pitch) * (1 - Math.exp(-16 * dt));
      const goal = this.goal.set(0.535, height + 0.008 + 0.075 * this.pitch, 0.066 - wind);
      this.rotation.copy(raised);
      if (thrust) {
        // Reach from the leading shoulder, not the old standing origin:
        // otherwise a deep lunge folds the elbow just as the hand lands.
        goal.lerp(this.pole.setFromMatrixPosition(upperarm_l.matrixWorld).addScaledVector(dir, 0.62), thrust);
        this.rotation.slerp(this.turn.setFromUnitVectors(up, dir), thrust);
      }
      ik.reachJoint(hand_l, goal, false, this.pole.set(0.2, -1, -0.44), this.rotation);
      goal.set(-0.29 - 0.12 * thrust, height - 0.35 + 0.13 * thrust, 0.289 - thrust * (0.69 + 0.19 * this.power));
      ik.reachJoint(hand_r, goal, false, this.pole.set(-0.65, -1, -0.05));
    }
    // Return both arms to the current stride (not the stride at release).
    if (this.step === 1) {
      for (const j of this.joints) j.last.copy(j.bone.quaternion);
    } else {
      for (const j of this.joints) j.bone.quaternion.copy(j.last.slerp(j.bone.quaternion, this.step));
      spine_01.updateMatrixWorld(true);
    }
    if (this.recovering) {
      this.pole.sub(this.dir.setFromMatrixPosition(upperarm_l.matrixWorld));
      ik.reachJoint(hand_l, this.goal, false, this.pole, this.rotation);
    } else {
      hand_l.getWorldQuaternion(this.wristRotation);
      this.wrist.setFromMatrixPosition(hand_l.matrixWorld);
      this.elbow.setFromMatrixPosition(lowerarm_l.matrixWorld);
    }
    rig.parts.offhand.matrixWorld.makeScale(0, 0, 0);
  }

  // Only a standing release may borrow the feet. Lift the lead shoe both
  // ways; pivot the heel of the pushing leg about its original toe.
  private drive(v: CharacterView, rig: Rig, ik: Contacts, now: number) {
    const { pelvis, foot_l, foot_r, ball_l, ball_r } = this.bones;
    // On movement freeze the outgoing impulse and fade just its offsets
    // over the live motor. Never finish a step after the roll has started.
    const t = Math.min(now, this.breakAt);
    const age = t - this.exit;
    // Finish the step independently of the palm hold. An interruption
    // still freezes the actual weight transfer at the break frame.
    const back = this.power === 1 ? age - 0.16 : t - this.finish;
    const carry = 1 - smoothstep(0, 0.09, now - this.breakAt);
    const load = smoothstep(0, 0.15, age) * (1 - smoothstep(0, 0.19, back)) * carry;
    if (!load) return 0;
    const stride = 0.145 + 0.185 * this.power;
    if (Number.isNaN(this.rise)) {
      const p = this.goal.setFromMatrixPosition(ball_l.matrixWorld);
      p.z += stride;
      p.applyAxisAngle(up, rig.yaw).add(v.pos);
      this.rise = (rig.groundSampler?.(p.x, p.z, v.pos.y)?.y ?? v.pos.y) - v.pos.y;
      // At a drop or high riser keep the feet on their current support.
      if (Math.abs(this.rise) > 0.13) {
        this.planted = false;
        return 0;
      }
    }
    const force = load * (0.47 + 0.53 * this.power);
    const step = smoothstep(0.012, 0.14, age) * (1 - smoothstep(0.025, 0.18, back)) * carry;
    foot_l.getWorldQuaternion(this.leadShoe);
    this.front.setFromMatrixPosition(foot_l.matrixWorld);
    this.front.z += stride * step;
    this.front.y += 0.075 * Math.sin(Math.PI * step) + this.rise * step;
    this.rear.setFromMatrixPosition(ball_r.matrixWorld);
    this.heel.setFromMatrixPosition(foot_r.matrixWorld).sub(this.rear);
    this.turn.setFromAxisAngle(across, 0.52 * force);
    this.rear.add(this.heel.applyQuaternion(this.turn));
    foot_r.getWorldQuaternion(this.shoe).premultiply(this.turn);
    // Counterbalance the full shoulder turn over the pushing leg.
    const shift = this.power === 1 ? -0.045 : 0.04;
    rig.scene.position.add(this.goal.set(shift, -0.118, 0.215).multiplyScalar(force));
    rig.scene.updateMatrixWorld(true);
    this.twist(pelvis, -0.46 * force);
    ik.reachJoint(foot_l, this.front, true, this.knee(foot_l, 0.28, load), this.leadShoe);
    ik.reachJoint(foot_r, this.rear, true, this.knee(foot_r, -0.34, load), this.shoe);
    return force;
  }

  private knee(foot: T.Object3D, side: number, weight: number) {
    const calf = foot.parent!;
    return this.pole.setFromMatrixPosition(calf.matrixWorld)
      .sub(this.goal.setFromMatrixPosition(calf.parent!.matrixWorld))
      .lerp(this.goal.set(side, 0, 1), weight);
  }

  private twist(bone: T.Object3D, radians: number, axis = up) {
    this.dir.copy(axis).applyQuaternion(bone.parent!.getWorldQuaternion(this.turn).invert());
    bone.quaternion.premultiply(this.turn.setFromAxisAngle(this.dir, radians));
    bone.updateMatrixWorld(true);
  }
}
