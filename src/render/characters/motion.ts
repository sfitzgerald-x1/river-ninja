import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import { clamp, damp, smoothstep } from '../../core/math';
import { align } from './align';
import { wearsJacket } from './rivals';

const xAxis = new T.Vector3(1, 0, 0);
const zAxis = new T.Vector3(0, 0, 1);
const rollDuration = 0.42;
const transitions = new Set(['run', 'sprint', 'skid', 'idle', 'walk', 'jump', 'fall', 'land', 'waterSkim', 'wallRun']);
class Offset {
  readonly rest = new T.Quaternion();
  readonly previous = new T.Quaternion();
  active = false;
  constructor(readonly bone: T.Object3D) {}
}

// All offsets are in the actor's frame (+Z forward). UAL's left and right
// limbs have different bind axes, so a shared local Euler is not sufficient.
export class Motion {
  private readonly pelvis: Offset;
  private readonly spine: Offset;
  private readonly head: Offset;
  private readonly limbs;
  private readonly sleeves?: { shoulder: Offset; palm: Offset }[];
  private readonly changed: Offset[];
  private count = 0;
  private readonly offsets: Offset[];
  private readonly arms: Offset[] = [];
  private readonly chest?: Offset;
  private readonly collar?: Offset;
  private armFade = 1;
  private carryDraw = false;
  private drawPace = -1;
  private slideCarry = 0;
  private sprintCycle = 0;
  private blend = 1;
  private lastState: CharacterView['anim'] | undefined;
  private speed = 0;
  private axis = new T.Vector3();
  private dir = new T.Vector3();
  private rot = new T.Quaternion();
  private inv = new T.Quaternion();
  private vx = NaN;
  private vz = 0;
  private vy = 0;
  private lastGround = false;
  private bank = 0;
  private drive = 0;
  private rage = 0;
  private brake = 0;
  private absorb = 0;
  private roll = Infinity;
  private inherited = -1;
  private begin = 0;
  get continuing() {
    return this.inherited >= 0;
  }
  dodgeFraction(p: number) {
    return clamp((p - this.begin) / Math.max(0.001, 1 - this.begin), 0, 1);
  }
  dodgePhase(p: number) {
    return this.continuing ? this.inherited + (0.74 - this.inherited) * this.dodgeFraction(p) : 0.74 * p;
  }
  intensity = 0;
  get rolling() {
    return this.roll < rollDuration;
  }
  get rollPhase() {
    return (0.68 * Math.max(0, this.roll - 0.04)) / (rollDuration - 0.04);
  }
  constructor(n: Record<string, T.Object3D>, player: boolean) {
    this.pelvis = new Offset(n.pelvis);
    this.spine = new Offset(n.spine_01);
    this.head = new Offset(n.Head);
    this.limbs = [
      {
        thigh: new Offset(n.thigh_l),
        calf: new Offset(n.calf_l),
        upper: new Offset(n.upperarm_l),
        lower: new Offset(n.lowerarm_l),
        hand: n.hand_l,
      },
      {
        thigh: new Offset(n.thigh_r),
        calf: new Offset(n.calf_r),
        upper: new Offset(n.upperarm_r),
        lower: new Offset(n.lowerarm_r),
        hand: n.hand_r,
      },
    ];
    this.offsets = [this.pelvis, this.spine, this.head];
    if (player) {
      this.chest = new Offset(n.spine_03);
      this.collar = new Offset(n.neck_01);
      this.sleeves = [
        { shoulder: new Offset(n.clavicle_l), palm: new Offset(n.hand_l) },
        { shoulder: new Offset(n.clavicle_r), palm: new Offset(n.hand_r) },
      ];
    }
    for (const [i, arm] of this.limbs.entries()) {
      this.offsets.push(arm.thigh, arm.calf, arm.upper, arm.lower);
      if (this.sleeves) {
        const { palm, shoulder } = this.sleeves[i];
        this.offsets.push(palm, shoulder);
        this.arms.push(shoulder, arm.upper, arm.lower, palm);
      }
    }
    // Chest and collar turn together, outside the independent offset fades.
    this.changed = new Array<Offset>(this.offsets.length + (player ? 2 : 0));
  }

  // Cache the displayed delta, not the whole pose: the UAL mixer already
  // fades the underlying clip, and throw layers own their own envelope.
  restore(anim: CharacterView['anim'], dt: number) {
    const changed = this.lastState !== anim;
    if (changed) {
      this.slideCarry = anim === 'slide' && this.lastState === 'sprint' && dt > 0 ? 0.14 : 0;
      // A cut can brake to zero in one tick. Start its draw at the last
      // displayed arm angle, not the unmodified gait underneath it.
      this.drawPace =
        this.sleeves && anim === 'swipe' && dt > 0 && dt < 0.15 && this.lastState === 'sprint'
          ? smoothstep(8.5, 12.5, this.speed)
          : -1;
      this.blend =
        dt > 0 && dt < 0.15 && this.lastState && transitions.has(this.lastState) && transitions.has(anim) ? 0 : 1;
      if (this.blend === 0) for (let i = 0; i < this.offsets.length; i++) this.offsets[i].previous.identity();
      // The jog can end at either extreme. Carry the actual sleeve pose,
      // not a generic sprint angle or a delta on top of a different clip.
      this.carryDraw = this.lastState === 'run' && (anim === 'swipe' || anim === 'chargeWindup');
      const leaving = this.carryDraw || (this.lastState === 'run' && (anim === 'sprint' || anim === 'dodge'));
      const returning = anim === 'run' && this.lastState === 'sprint';
      this.armFade = this.sleeves && dt > 0 && dt < 0.15 && (leaving || returning) ? 0 : 1;
      this.lastState = anim;
    }
    if (this.armFade < 1) {
      if (changed) {
        for (const arm of this.arms) arm.previous.copy(arm.bone.quaternion);
        // A draw twists the torso immediately. Retain the shoulder in
        // actor space so that twist doesn't jerk the outstretched hand.
        if (this.carryDraw) for (const { shoulder } of this.sleeves!) shoulder.bone.getWorldQuaternion(shoulder.previous);
      }
      const duration = anim === 'run' || anim === 'sprint' ? 0.2 : 0.09;
      this.armFade = Math.min(1, this.armFade + dt / duration);
    }
    for (let i = 0; i < this.count; i++) {
      const item = this.changed[i];
      if (changed && this.blend === 0 && !(this.armFade < 1 && this.arms.includes(item))) {
        item.previous.copy(item.rest).invert().multiply(item.bone.quaternion);
      }
      item.bone.quaternion.copy(item.rest);
      item.active = false;
    }
    this.count = 0;
    this.slideCarry = Math.max(0, this.slideCarry - dt);
    this.blend = Math.min(1, this.blend + dt / 0.085);
  }
  private save(item: Offset) {
    if (item.active) return;
    item.rest.copy(item.bone.quaternion);
    item.active = true;
    this.changed[this.count++] = item;
  }
  // Keep floating-point arguments on the rig: V8 otherwise boxes each angle,
  // direction component and blend weight at non-inlined helper calls.
  private readonly arc = new Float64Array(4);
  private angle = 0;
  private weight = 0;
  private rotate(item: Offset, axis: T.Vector3) {
    if (!this.angle) return;
    this.save(item);
    const bone = item.bone;
    const local = this.axis.copy(axis).applyQuaternion(bone.parent!.getWorldQuaternion(this.inv).invert());
    bone.quaternion.premultiply(this.rot.setFromAxisAngle(local, this.angle));
  }
  private aim(item: Offset, end: T.Object3D) {
    this.save(item);
    const bone = item.bone;
    const local = bone.parent!.getWorldQuaternion(this.inv).invert();
    const direction = this.dir.applyQuaternion(local);
    const from = this.axis.copy(end.position).applyQuaternion(bone.quaternion);
    align(this.rot, from, direction);
    this.swing(bone);
  }
  private swing(bone: T.Object3D) {
    // The delta starts at identity, so its w already gives cos(half angle).
    // Scale the arc directly instead of materializing the target pose and
    // taking another dot product to interpolate back from it.
    const q = this.rot;
    if (q.w < 1) {
      const half = Math.acos(q.w),
        weighted = half * this.weight;
      const k = Math.sin(weighted) / Math.sin(half);
      this.arc[0] = q.x * k;
      this.arc[1] = q.y * k;
      this.arc[2] = q.z * k;
      this.arc[3] = Math.cos(weighted);
      bone.quaternion.premultiply(q.fromArray(this.arc));
    }
  }
  update(v: CharacterView, dt: number, stance = 1) {
    const { x, y, z } = v.vel,
      speed = Math.sqrt(x * x + z * z);
    this.speed = speed;
    const known = Number.isFinite(this.vx) && dt < 0.15;
    const a = v.anim;
    // A dodge owns the motor immediately, but continues the already visible
    // roll from its last displayed phase, even if this tick skipped ahead.
    if (a !== 'dodge' || !known) this.inherited = -1;
    else if (this.rolling) {
      this.inherited = this.rollPhase;
      this.begin = v.animProgress;
    }
    const red = v.kind === 'ninja';
    const strength = red ? 0.74 : 1;
    if (v.kind === 'player' && v.berserk && stance > 0) this.rage = Math.min(stance, damp(this.rage, 1, 19, dt));
    else if (this.rage > 0) {
      this.rage = 0;
      // restore() may have just captured the hunch for a gait transition.
      this.spine.previous.identity();
      this.head.previous.identity();
    }
    // Differentiate velocity, not facing: locking on or moving the camera
    // while standing still must not tip the character. Filter over ~70 ms.
    if (dt > 0 && known) {
      const lateral = ((x - this.vx) * Math.cos(v.yaw) - (z - this.vz) * Math.sin(v.yaw)) / dt;
      const previousSpeed = Math.sqrt(this.vx * this.vx + this.vz * this.vz);
      const forward = (speed - previousSpeed) / dt;
      this.bank = damp(this.bank, clamp(lateral / 42, -1, 1) * smoothstep(3, red ? 7 : 11, speed), 14, dt);
      this.drive = damp(this.drive, clamp(forward / 55, -1, 1), 15, dt);
      // Even an instantaneous velocity cutoff needs a readable catch.
      this.brake = Math.max(0, this.brake - dt);
      if (forward < -35 && previousSpeed > 6) this.brake = 0.21;
      this.absorb = Math.max(0, this.absorb - dt);
      this.roll += dt;
      if (v.grounded && !this.lastGround && this.vy < -6 && speed > 4) {
        this.absorb = 0.19;
        if (!red && a === 'land' && this.vy < -16 && speed > 8) this.roll = 0;
      }
    } else if (!known) {
      this.drive = this.bank = this.absorb = this.brake = 0;
      this.roll = Infinity;
    }
    // The recovery is visual only. Never hold an attack, new jump or dodge.
    if (!v.grounded || (a !== 'land' && a !== 'sprint' && a !== 'run')) this.roll = Infinity;
    this.lastGround = v.grounded;
    this.vx = x;
    this.vz = z;
    this.vy = y;
    this.intensity =
      !this.rolling &&
      (a === 'sprint' || a === 'waterSkim' || a === 'run' || (!red && (a === 'throw' || a === 'cast') && v.grounded))
        ? smoothstep(red ? 4.5 : 7.6, red ? 7.5 : 12.5, speed) * strength
        : 0;
  }
  apply(v: CharacterView, phase: number, right: boolean, fade: number, jog: boolean) {
    if (this.rolling || this.continuing) return;
    // The slide takes the low pose immediately. Carry only the last arm
    // directions, not the lean or leg extension, into its first frames.
    if (this.slideCarry > 0 && v.kind === 'player') {
      this.sprintArms(smoothstep(0, 0.14, this.slideCarry));
      return;
    }
    // The motor shrinks a dodge to crouch height on its first tick.
    if (v.height < 1.35 && !(v.anim === 'dodge' && this.armFade < 1)) return;
    if (this.drawPace >= 0 && v.animProgress < 0.16 && v.attackPhase !== 'active') {
      this.sprintArms(1 - smoothstep(0, 0.16, v.animProgress), this.drawPace);
      return;
    }
    this.style(v, phase, right, fade, jog);
    if (this.blend < 1) {
      const weight = 1 - smoothstep(0, 1, this.blend);
      for (let i = 0; i < this.offsets.length; i++) {
        const item = this.offsets[i];
        if (this.armFade < 1 && this.arms.includes(item)) continue;
        this.save(item);
        this.rot.copy(item.rest).multiply(item.previous);
        item.bone.quaternion.slerp(this.rot, weight);
      }
    }
    if (this.armFade < 1) {
      if (v.attackPhase === 'active') this.armFade = 1;
      if (v.anim === 'swipe') this.armFade = Math.max(this.armFade, Math.min(1, v.animProgress / 0.16));
      const weight = 1 - smoothstep(0, 1, this.armFade);
      for (const arm of this.arms) {
        this.save(arm);
        if (this.carryDraw && (arm === this.sleeves![0].shoulder || arm === this.sleeves![1].shoulder)) {
          const local = arm.bone.parent!.getWorldQuaternion(this.inv).invert().multiply(arm.previous);
          arm.bone.quaternion.slerp(local, weight);
        } else arm.bone.quaternion.slerp(arm.previous, weight);
      }
    }
  }
  // Jog_Fwd_Loop reaches forward with the left leg near .91. Lead with
  // the opposite shoulder, then the elbow, then the hand. All phases come
  // from the displayed stride, including when speed changes mid-step.
  private runArms(cycle: number, time: number, weight: number) {
    if (!this.sleeves || !this.chest || !this.collar) return;
    const beat = cycle - 0.41 * 2 * Math.PI;
    const turn = Math.cos(beat + 0.22) * weight;
    // The clavicles branch off spine_03. Twist about the line to its
    // neck child, cancelling there to leave scarf socket and gaze intact.
    this.save(this.chest);
    this.save(this.collar);
    this.rot.setFromAxisAngle(this.axis.copy(this.collar.bone.position).normalize(), -0.055 * turn * this.blend);
    this.chest.bone.quaternion.multiply(this.rot);
    this.collar.bone.quaternion.premultiply(this.rot.invert());
    this.weight = weight;
    for (let i = 0; i < 2; i++) {
      const arm = this.limbs[i], sign = i ? -1 : 1;
      const { shoulder, palm } = this.sleeves[i];
      const breath = 1 + 0.035 * Math.sin(time * 3.7 + i * 2.1);
      const drive = sign * Math.cos(beat + sign * 0.035) * breath;
      const follow = sign * Math.cos(beat - 0.24 + sign * 0.035) * breath;
      this.angle = -0.095 * turn;
      this.rotate(shoulder, T.Object3D.DEFAULT_UP);
      const upper = -0.85 + 0.39 * drive;
      const lower = 0.45 + 0.75 * follow;
      this.dir.set(sign * (0.37 - 0.08 * drive), -Math.cos(upper), Math.sin(upper));
      this.aim(arm.upper, arm.lower.bone);
      // Keep the returning glove outside the saya, then fold inward.
      this.dir.set(sign * (0.23 - 0.29 * follow), -Math.cos(lower), Math.sin(lower));
      this.aim(arm.lower, arm.hand);
      this.save(palm);
      this.rot.copy(arm.lower.bone.getWorldQuaternion(this.inv)).invert();
      this.rot.multiply(this.inv.setFromAxisAngle(zAxis, Math.PI));
      this.rot.multiply(this.inv.setFromAxisAngle(xAxis, lower - 0.1 * sign * Math.sin(beat)));
      arm.hand.quaternion.slerp(this.rot, weight);
    }
  }
  // Pull back at the clavicles, not the spine: the sprint already has
  // its lean, and the scarf socket and planted leg must keep their paths.
  private sprintArms(weight: number, pace = smoothstep(8.5, 12.5, this.speed)) {
    if (!this.sleeves) return;
    const rake = 1.46 - 0.12 * (1 - pace);
    // Counter the clip's shoulder seesaw so the wrists trail together.
    const roll = Math.cos(this.sprintCycle + 0.55);
    // Cancel the sideways bob, leaving a lane on his right for the red
    // tail. Both arms lag the same way as he banks into a turn.
    const lag = this.bank * 0.09 - 0.045 * (1 + roll);
    this.weight = weight;
    for (let i = 0; i < 2; i++) {
      const arm = this.limbs[i], sign = i ? -1 : 1;
      const { shoulder, palm } = this.sleeves[i];
      this.angle = sign * weight * -0.22;
      this.rotate(shoulder, T.Object3D.DEFAULT_UP);
      // Unwind the torso bank at the clavicles so a tight turn doesn't
      // lift one hand clear of the other. Keep the lateral lag below.
      this.angle = (0.31 * this.bank - 0.46 * roll) * weight;
      this.rotate(shoulder, zAxis);
      // One small rebound per footfall, one hand a fraction of a step late.
      const spring = 0.032 * Math.sin(2 * this.sprintCycle - 1.8 - sign * 0.4);
      const trail = rake - 0.054 * roll * sign + spring;
      const upper = trail + 0.027, lower = trail - 0.027;
      this.dir.set(sign * 0.17 + lag, -Math.cos(upper), -Math.sin(upper));
      this.aim(arm.upper, arm.lower.bone);
      this.dir.set(sign * 0.13 + lag, -Math.cos(lower), -Math.sin(lower));
      this.aim(arm.lower, arm.hand);
      // UAL points the fingers along local +Y, thumb along +Z.
      this.save(palm);
      this.rot.copy(arm.lower.bone.getWorldQuaternion(this.inv)).invert();
      this.rot.multiply(this.inv.setFromAxisAngle(zAxis, Math.PI));
      this.rot.multiply(this.inv.setFromAxisAngle(xAxis, -lower));
      arm.hand.quaternion.slerp(this.rot, weight);
    }
  }
  // Enemy pursuit keeps its bent elbows and small counter-swing.
  private pursuitArms(weight: number, swing: number) {
    this.weight = 0.995 * weight;
    for (let side = 0; side < 2; side++) {
      const arm = this.limbs[side];
      const sign = side === 0 ? 1 : -1;
      const beat = sign * swing;
      this.dir.set(sign * 0.22, -0.46 + beat, -1);
      this.aim(arm.upper, arm.lower.bone);
      this.dir.set(sign * 0.24, -1, 0.22 - beat);
      this.aim(arm.lower, arm.hand);
    }
  }
  private style(v: CharacterView, phase: number, right: boolean, fade: number, jog: boolean) {
    const a = this.lastState,
      speed = this.speed;
    const fast = this.intensity;
    const red = v.kind === 'ninja';
    const strength = red ? 0.74 : 1;
    const cycle = phase * 2 * Math.PI;
    const wall = a === 'wallRun';
    const air = a === 'jump' || a === 'fall';
    const gait =
      a === 'sprint' ||
      a === 'run' ||
      a === 'waterSkim' ||
      (!red && (a === 'throw' || a === 'cast') && v.grounded && speed > 4);
    const stopping = a === 'skid' || a === 'idle' || a === 'walk';
    if (!(gait || air || wall || stopping)) return;
    const airborne = smoothstep(3, 11, speed) * strength;
    const sink = this.absorb > 0 && gait ? Math.sin((Math.PI * this.absorb) / 0.19) : 0;
    const wallSide = right ? -1 : 1;
    const pitch = gait
      ? 0.067 * strength + 0.29 * fast + this.drive * 0.13 + 0.2 * sink
      : air
        ? 0.42 * airborne
        : wall
          ? 0.085
          : Math.min(0, this.drive) * 0.23 - 0.19 * Math.sin((Math.PI * this.brake) / 0.21);
    // Pitch from the spine so the broad stance and both hip sockets stay
    // on the authored gait. Full sprint has less room to hunch than idle.
    const hunch =
      this.rage > 0.001 && (a === 'idle' || a === 'walk' || a === 'run' || a === 'sprint')
        ? this.rage * (0.36 - 0.14 * fast)
        : 0;
    const bank = wall ? wallSide * 0.75 * fade : gait || air ? this.bank * 0.31 * strength : 0;
    if (!pitch && !bank && !wall && !air && !hunch) return;
    // Pitch the pelvis too, but counter-rotate both thighs. The planted feet
    // remain on their measured UAL trajectories, independent of torso lean.
    const hips = pitch * 0.39;
    this.angle = hips;
    this.rotate(this.pelvis, xAxis);
    // Extend in flight only. Either toe keeps its native velocity through
    // the plant (left at .04–.20, right at .54–.70 of the cycle).
    const split = fast && !red ? Math.cos(cycle - 0.91 * 2 * Math.PI) : 0;
    const reach = split && fast * 0.21 * split * smoothstep(0.57, 1, Math.abs(split));
    const tuck = air ? airborne * smoothstep(-14, -3, v.vel.y) : 0;
    for (let side = 0; side < 2; side++) {
      this.angle = -hips + (side === 0 ? -reach - 0.67 * tuck : reach - 0.17 * tuck);
      this.rotate(this.limbs[side].thigh, xAxis);
      if (tuck) {
        this.angle = tuck * 0.48;
        this.rotate(this.limbs[side].calf, xAxis);
      }
    }
    const skim = a === 'waterSkim' ? 0.11 * clamp(v.animTime / 0.1, 0, 1) : 0;
    this.angle = pitch - hips + skim + hunch;
    this.rotate(this.spine, xAxis);
    this.angle = -bank;
    this.rotate(this.spine, zAxis);
    this.angle = -(pitch + skim) * 0.75 - hunch * 0.57;
    this.rotate(this.head, xAxis);
    this.angle = bank * 0.28;
    this.rotate(this.head, zAxis);
    if (wall) {
      // Trail a palm along the wall; the contact solver plants the fingers.
      const arm = this.limbs[right ? 1 : 0];
      this.weight = 0.86 * fade;
      this.dir.set(wallSide * 0.6, 0.32, -0.68);
      this.aim(arm.upper, arm.lower.bone);
      this.weight = 0.84 * fade;
      this.dir.set(wallSide * 0.7, 0.2, -0.58);
      this.aim(arm.lower, arm.hand);
    } else if (this.sleeves && (a === 'run' || a === 'sprint' || (a === 'throw' && v.grounded && speed > 4))) {
      const p = v.animProgress;
      const carry = a === 'throw' ? 1 - smoothstep(0, 0.16, p) + smoothstep(0.73, 1, p) : 1;
      if (!carry) return;
      const weight = smoothstep(2.5, 6, speed) * carry;
      if (jog && (v.anim === 'run' || a === 'throw')) this.runArms(cycle, v.animTime, weight);
      else {
        // Preserve the last displayed phase through a slide or draw.
        this.sprintCycle = cycle;
        this.sprintArms(weight);
      }
    } else if (fast || air) {
      const p = v.animProgress;
      const sweep = a === 'throw' || a === 'cast' ? 1 - smoothstep(0, 0.16, p) + smoothstep(0.73, 1, p) : 1;
      if (!sweep) return;
      // A moving throw/cast borrows the gait at either end of its envelope.
      if (red && wearsJacket(v.ninjaClass ?? 'blade') && (a === 'run' || a === 'sprint')) {
        this.pursuitArms(smoothstep(0, 0.08, fast) * sweep, 0.06 * Math.sin(cycle));
        return;
      }
      if (this.sleeves && a === 'cast' && speed > 8.5) {
        this.sprintArms(smoothstep(0, 0.08, fast) * sweep);
        return;
      }
      const tense = !red && (a === 'run' || a === 'sprint' || a === 'waterSkim');
      const trail = tense ? fast + 0.15 * (1 - fast) * smoothstep(0, 0.08, fast) : fast;
      this.weight = air ? airborne * 0.78 : trail * 0.98 * sweep;
      const swing = Math.sin(cycle) * (tense ? 0.75 * fast : 1);
      const low = 1.35 * (1 - fast);
      for (let side = 0; side < 2; side++) {
        const arm = this.limbs[side];
        const sign = side === 0 ? 1 : -1;
        const pump = swing * sign;
        this.dir.set(sign * (air ? 0.86 : tense ? 0.37 : 0.42), (tense ? -0.2 - low : -0.14) + 0.45 * pump, -1);
        this.aim(arm.upper, arm.lower.bone);
        this.dir.set(sign * (tense ? 0.27 : 0.32), (tense ? -0.16 - low : -0.09) + 0.37 * pump, -1);
        this.aim(arm.lower, arm.hand);
      }
    }
  }
}
