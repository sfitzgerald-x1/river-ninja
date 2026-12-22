import { Matrix4 } from 'three';
import type { CharacterView } from '../../core/contract';
import { smoothstep } from '../../core/math';

// Only the procedural guard was inverted. Roll around the handle so the
// blade keeps hanging at the original angle. The native UAL run and cut
// already lead with the bevel; leave their sockets and trail untouched.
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
  }
}
