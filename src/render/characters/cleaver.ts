import { Matrix4, Vector3 } from 'three';
import type { CharacterView } from '../../core/contract';
import { smoothstep } from '../../core/math';

// Roll about the grip-to-corner line sampled by WeaponTip, not the shaft:
// the bevel is offset from the shaft by 29 cm in the model. Both endpoints
// of the existing trail (and therefore the measured reach) stay fixed.
const axis = new Vector3(0, 0.292, 1.106).normalize();
const roll = new Matrix4();
const guard = new Matrix4().makeRotationAxis(axis, Math.PI);

export function alignCleaver(v: CharacterView, blade: Matrix4) {
  const { anim, animProgress: p } = v;
  if (anim === 'idle' || anim === 'walk') {
    blade.multiply(guard);
  } else if (anim === 'standUp') {
    // Leave the whetstone against the bevel until the hand takes the flat.
    const take = p === 0 ? smoothstep(0, 0.46, v.animTime) : smoothstep(0.39, 0.93, p);
    blade.multiply(roll.makeRotationAxis(axis, Math.PI * take));
  } else if (anim === 'run') {
    // The running clip pumps the wrist. Project down into the plane
    // perpendicular to the trail, expressed in the blade's local frame.
    const m = blade.elements;
    const angle = Math.atan2(m[1], axis.y * m[9] - axis.z * m[5]);
    blade.multiply(roll.makeRotationAxis(axis, angle));
  }
}
