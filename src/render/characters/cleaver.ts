import { Matrix4, Quaternion, Vector3 } from 'three';
import { FIXED_DT, type AnimState, type CharacterView } from '../../core/contract';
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
const resting = (a?: AnimState) => a === 'idle' || a === 'walk';
const leaving = (a?: AnimState) => a === 'windup' || a === 'hurt' || a === 'run';

// q and -q describe the same orientation. Take the shorter arc and
// treat an exact reversal of the handle (z = w = 0) as pure swing.
function twistAngle(z: number, w: number) {
  return 2 * Math.atan2(w < 0 ? -z : z, Math.abs(w));
}

export class Cleaver {
  private last = new Quaternion();
  private anim?: AnimState;
  private time = 0;
  private blending = false;

  pose(v: CharacterView, blade: Matrix4) {
    alignCleaver(v, blade);
    const { anim, animTime } = v;
    if ((!resting(anim) && !leaving(anim) && anim !== 'recover') || blade.getMaxScaleOnAxis() === 0) {
      this.anim = undefined;
      return;
    }
    // Bandit publishes zero on a clip change. Spend the first tick once,
    // then follow the simulation clock, including repeated hit-stop samples.
    const changed = anim !== this.anim;
    const dt = changed ? animTime + FIXED_DT : Math.max(0, animTime - this.time);
    if (changed) {
      // Only cross the guard boundary. In particular an attack cancels
      // any unfinished blend on its very first active sample.
      this.blending = this.anim !== undefined && (resting(anim) || (resting(this.anim) && leaving(anim)));
    }
    if (this.blending) {
      // In the new socket frame, the (z,w) pair measures just the twist
      // around the handle. Never slow the swing of the arm to damp the roll.
      delta.setFromRotationMatrix(roll.extractRotation(blade)).invert().multiply(this.last);
      const twist = twistAngle(delta.z, delta.w);
      const duration = resting(anim) || anim === 'run' ? 0.115 : 0.058;
      const limit = 10 * dt; // radians/s, 9.55 degrees per tick at 60 Hz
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
    this.time = animTime;
  }
}
