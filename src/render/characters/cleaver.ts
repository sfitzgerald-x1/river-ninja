import { Matrix4, Quaternion, Vector3 } from 'three';
import type { AnimState, CharacterView } from '../../core/contract';
import { clamp, smoothstep } from '../../core/math';

// Roll the inverted guard around the handle to preserve the hanging angle.
// The native UAL cut already leads with the bevel; leave it untouched.
const corner = new Vector3(0, 0.292, 1.106).normalize();
const roll = new Matrix4();
const guard = new Matrix4().makeRotationZ(Math.PI);

function alignCleaver(v: CharacterView, blade: Matrix4) {
  const { anim, animProgress: p } = v;
  if (anim === 'idle' || anim === 'walk') {
    blade.multiply(guard);
  } else if (anim === 'standUp') {
    // Leave the whetstone against the bevel until the hand takes the flat.
    const take = p === 0 ? smoothstep(0, 0.46, v.animTime) : smoothstep(0.39, 0.93, p);
    blade.multiply(roll.makeRotationZ(Math.PI * take));
  } else if (anim === 'run') {
    // Changing pace during pursuit can tip the bevel above level.
    // Ease it toward down around the fixed grip-to-trail axis, without
    // rolling the settled run or changing the position of either endpoint.
    const m = blade.elements;
    const weight = smoothstep(-0.2, 0.15, m[5]);
    if (weight) {
      const down = Math.atan2(m[1], corner.y * m[9] - corner.z * m[5]);
      blade.multiply(roll.makeRotationAxis(corner, weight * down));
    }
  }
}

const shaft = new Vector3(0, 0, 1);
const delta = new Quaternion();
const turn = new Quaternion();
const neutral = new Quaternion();
const direction = new Vector3();
const resting = (a?: AnimState) => a === 'idle' || a === 'walk';
const flinching = (a: AnimState) => a === 'hurt' || a === 'stagger';

// q and -q describe the same orientation. Take the shorter arc and
// treat an exact reversal of the handle (z = w = 0) as pure swing.
function twistAngle(z: number, w: number) {
  return 2 * Math.atan2(w < 0 ? -z : z, Math.abs(w));
}

export class Cleaver {
  private last = new Quaternion();
  private anim?: AnimState;
  private clipTime = 0;
  private simTime?: number;
  private blending = false;
  private rising = false;

  reset() {
    this.anim = undefined;
    this.simTime = undefined;
    this.blending = this.rising = false;
  }

  pose(v: CharacterView, blade: Matrix4, elapsed = 0, time?: number) {
    alignCleaver(v, blade);
    const { anim, animTime } = v;
    // Contact owns the socket outright. Keep recovery as a starting pose
    // for the next transition, never as a destination to smooth.
    if (
      blade.getMaxScaleOnAxis() === 0 ||
      !(resting(anim) || flinching(anim) || anim === 'windup' || anim === 'run' || anim === 'recover')
    ) {
      this.reset();
      return;
    }
    // Game time includes hit stop and slow motion even on a clip change.
    // Standalone rigs supply elapsed directly. A reused rig may start the
    // same clip again under the same spawn id.
    const dt = time !== undefined && this.simTime !== undefined ? time - this.simTime : elapsed;
    if (dt < 0 || (anim === this.anim && animTime < this.clipTime)) this.reset();
    if (anim === 'recover') this.blending = false;
    else if (this.anim && anim !== this.anim) {
      // An interrupted tell hands its displayed roll to the flinch.
      this.blending ||= resting(anim) || resting(this.anim);
    }
    const limit = 10 * dt; // radians/s, 9.55 degrees per tick at 60 Hz
    // The knockback clip ends supine with the shaft pointing up. Lower it
    // around the moving grip as he rises, not through the floor on frame one.
    this.rising = resting(anim) && (this.anim === 'stagger' || this.rising);
    if (this.rising) {
      delta.setFromRotationMatrix(roll.extractRotation(blade)).invert().multiply(this.last);
      turn.setFromUnitVectors(shaft, direction.copy(shaft).applyQuaternion(delta));
      this.rising = turn.angleTo(neutral) > limit;
      if (this.rising) blade.multiply(roll.makeRotationFromQuaternion(turn.rotateTowards(neutral, limit)));
    }
    // A flinch can keep moving the wrist after the opening blend ends.
    if (this.blending || (this.anim && flinching(anim))) {
      // In the new socket frame, the (z,w) pair measures just the twist
      // around the handle. Never slow the swing of the arm to damp the roll.
      delta.setFromRotationMatrix(roll.extractRotation(blade)).invert().multiply(this.last);
      const twist = twistAngle(delta.z, delta.w);
      const duration = resting(anim) || anim === 'run' ? 0.115 : 0.058;
      const remaining = duration - animTime;
      // Start clearing the thigh as soon as the hand returns across the
      // body, then ease to a stop as the resting pose takes over.
      const fraction = remaining > dt ? dt / remaining : 1;
      const take = resting(anim) ? 1 - (1 - fraction) ** 1.5 : fraction;
      const step = clamp(twist * take, -limit, limit);
      this.blending = Math.abs(twist - step) > 1e-7;
      if (this.blending) {
        // Remove the allowed step. At rest keep the shaft slope; on the
        // way out rotate around the grip-to-tip line to preserve the trail.
        const axis = resting(anim) ? shaft : corner;
        delta.multiply(turn.setFromAxisAngle(shaft, -step));
        // Solve (inverse(turn) * delta).z = 0 about that axis.
        const angle = twistAngle(delta.z, axis.z * delta.w - axis.y * delta.x);
        blade.multiply(roll.makeRotationAxis(axis, angle));
      }
    }
    this.last.setFromRotationMatrix(roll.extractRotation(blade)).normalize();
    this.anim = anim;
    this.clipTime = animTime;
    this.simTime = time;
  }
}
