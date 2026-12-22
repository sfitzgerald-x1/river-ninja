import { Matrix4, Vector3 } from 'three';
import type { CharacterView } from '../../core/contract';
import { smoothstep } from '../../core/math';

// Roll the inverted guard around the handle to preserve the hanging angle.
// The native UAL cut already leads with the bevel; leave it untouched.
const corner = new Vector3(0, 0.292, 1.106).normalize();
const roll = new Matrix4();
const guard = new Matrix4().makeRotationZ(Math.PI);

export function alignCleaver(v: CharacterView, blade: Matrix4) {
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
