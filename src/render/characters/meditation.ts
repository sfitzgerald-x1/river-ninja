import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import { smoothstep } from '../../core/math';
import type { Contacts } from './contacts';
import type { Rig } from './pose';
import { masterPointZ } from './dimensions';
import { masterBlade } from './disciplines';

const point = new T.Vector3();
const pole = new T.Vector3();
const rotation = new T.Quaternion();
const angles = new T.Euler(0, 0, 0, 'YXZ');
const up = new T.Vector3(0, 1, 0);
const across = new T.Quaternion().setFromAxisAngle(up, Math.PI / 2);

// The camp clip leans onto one hip. Square the cuirass and the mask in
// actor space, independently of that lean and of each other's motion.
function pitch(bone: T.Object3D, angle: number) {
  bone.quaternion.copy(bone.parent!.getWorldQuaternion(rotation).invert());
  bone.rotateX(angle);
  bone.updateMatrixWorld(true);
}

// The garden double sits on the stone until he vanishes. There is no rise
// clip: the gate sees a fresh standing guard. All distances here are metres
// on the 2.5 m armoured master, before the root's turn towards the steps.
export function meditate(v: CharacterView, rig: Rig, nodes: Record<string, T.Object3D>, ik: Contacts) {
  const { scene, parts } = rig;
  const breath = Math.sin(v.animTime * Math.PI / 2.6);
  const lift = smoothstep(0, 1, v.animProgress);
  scene.position.set(0, 0, 0);
  scene.updateMatrixWorld(true);
  scene.position.set(0, 0.321, -0.2).sub(point.setFromMatrixPosition(nodes.pelvis.matrixWorld));
  scene.updateMatrixWorld(true);
  pitch(nodes.spine_01, -0.05 + 0.012 * breath);
  // Account for the fixed backward rake of the helmet socket. Hold the
  // gaze at the end of the two-second lift, even during the dissolve.
  pitch(nodes.Head, 0.155 + 0.68 * (1 - lift));

  for (let s = -1; s <= 1; s += 2) {
    const left = s > 0;
    const ankle = left ? parts.bootL.parent! : parts.bootR.parent!;
    const toe = rotation.setFromEuler(angles.set(2.106, -s * 1.48, 0, 'YXZ'));
    ik.solve(ankle, point.set(-s * 0.035, 0.129, left ? 0.29 : 0.55), false, pole.set(s, 0.27, 0.5), toe);
    // Low elbows, palms settled on the knees. Do not let the breathing
    // shoulders drag the hands up and down with the cuirass.
    const hand = left ? parts.handL : parts.handR;
    ik.solve(hand, point.set(s * 0.46, 0.52, 0.2), false, pole.set(s, -0.48, -0.2));
  }
  // The skirt telescopes onto the stone rather than hanging through it.
  parts.hips.matrixWorld.compose(point.set(0, 0.345, -0.2), rotation.identity(), pole.set(0.422, 0.32, 0.38));
  // Lay the sheathed katana across the seal beyond the toes, hilt right.
  const scale = masterBlade * 0.975 / masterPointZ;
  parts.sword.matrixWorld.compose(point.set(-0.51, 0.074, 0.84), across, pole.setScalar(scale));
  point.x += 0.153;
  parts.sash.matrixWorld.compose(point, across, pole.setScalar(1));
  parts.offhand.matrixWorld.makeScale(0, 0, 0);
}
