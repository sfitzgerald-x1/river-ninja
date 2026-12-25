import * as T from 'three';
import type { CharacterView, HudView } from '../../core/contract';
import { smoothstep } from '../../core/math';
import type { Contacts } from './contacts';
import type { Rig } from './pose';

const up = T.Object3D.DEFAULT_UP;
// UAL: +Y runs along the fingers. The inside of the left hand is +X.
const raised = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(
  up, new T.Vector3(0.6, 0, 0.8), new T.Vector3(0.8, 0, -0.6),
));

/** An upper-body layer on the motor pose. PlayerAbilities owns save/restore.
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
      this.progress = 0;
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
    if (!casting && !Number.isFinite(this.exit)) {
      this.exit = fired && Number.isFinite(releaseAt) ? releaseAt : now;
      this.thrown = fired && free;
    }
    // An interruption can shorten the thrust, but must never restart the
    // downswing from its original raised wrist once recovery has begun.
    if (this.thrown && !free && !casting && !this.recovering) {
      this.thrown = false;
      this.exit = now;
    }
    const age = now - this.exit;
    const returning = !casting && (!this.thrown || age > 0.125);
    if (returning && !this.recovering) this.progress = 0;
    this.recovering = returning;
    // Tap startup (150 ms) can end before the lift. Finish it through
    // the first frames of the throw instead of jumping to a raised hand.
    if (casting) this.liftTime = v.animTime;
    const next = !returning
      ? smoothstep(0, 0.195, this.liftTime + Math.max(0, age))
      : this.thrown ? smoothstep(0.125, 0.315, age) : smoothstep(0, free ? 0.175 : 0.115, age);
    // Blend from what was actually displayed. With a fixed start quaternion
    // an elbow crossing a half turn on takeoff can reverse the whole arc.
    this.step = this.progress === 1 ? 1 : Math.max(0, (next - this.progress) / (1 - this.progress));
    this.progress = next;
    if (returning && next === 1) this.reset();
    return this.active;
  }

  pose(rig: Rig, ik: Contacts, aim: T.Vector3, now: number, dt: number) {
    const age = now - this.exit;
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
      const thrust = smoothstep(0, 0.12, age);
      // Shoulder line, not pelvis yaw: an airborne bank or a walking swing
      // shouldn't roll the palm. Counterturn the neck to preserve the gaze.
      const span = this.dir.setFromMatrixPosition(upperarm_l.matrixWorld)
        .sub(this.goal.setFromMatrixPosition(upperarm_r.matrixWorld));
      const yaw = 0.12 + Math.atan2(span.z, span.x) - 0.66 * thrust;
      this.twist(spine_01, yaw);
      this.twist(neck_01, -yaw);
      const height = (upperarm_l.matrixWorld.elements[13] + upperarm_r.matrixWorld.elements[13]) * 0.5;
      this.pitch += (aim.y - this.pitch) * (1 - Math.exp(-16 * dt));
      const goal = this.goal.set(0.535, height + 0.008 + 0.075 * this.pitch, 0.066);
      this.rotation.copy(raised);
      if (thrust) {
        const dir = this.dir.copy(aim).applyAxisAngle(up, -rig.yaw);
        goal.lerp(this.pole.set(0.135, height - 0.045, 0).addScaledVector(dir, 0.65), thrust);
        this.rotation.slerp(this.turn.setFromUnitVectors(up, dir), thrust);
      }
      ik.reachJoint(hand_l, goal, false, this.pole.set(0.2, -1, -0.44), this.rotation);
      goal.set(-0.29, height - 0.35, 0.289 - thrust * 0.52);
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

  private twist(bone: T.Object3D, radians: number) {
    this.dir.copy(up).applyQuaternion(bone.parent!.getWorldQuaternion(this.turn).invert());
    bone.quaternion.premultiply(this.turn.setFromAxisAngle(this.dir, radians));
    bone.updateMatrixWorld(true);
  }
}
