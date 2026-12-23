import { Vector3, type Object3D } from 'three';
import type { CharacterView } from '../../core/contract';
import type { Rig } from './pose';

/** Borrowed for the current sync only. The snow renderer decides surface,
 * footprint size, skids, and how long a mark survives. */
export interface SnowContact {
  x: number;
  z: number;
  yaw: number;
  side: -1 | 1;
  landing: boolean;
}

const toe = new Vector3();
const ankle = new Vector3();

/** One tracker per drawn walker. Read the final IK pose, not a second gait
 * clock. A shared pair of scratch vectors is enough even on the King's rig. */
export class FootPlants {
  private last = 0;
  private at = -Infinity;
  private airborne = false;
  private readonly left: SnowContact = { x: 0, z: 0, yaw: 0, side: -1, landing: false };
  private readonly right: SnowContact = { x: 0, z: 0, yaw: 0, side: 1, landing: false };
  private readonly contacts: SnowContact[] = [];

  reset() {
    this.last = 0;
    this.at = -Infinity;
    this.airborne = false;
  }

  private plant(ball: Object3D, root: Object3D, out: SnowContact, landing: boolean) {
    toe.setFromMatrixPosition(ball.matrixWorld).applyQuaternion(root.quaternion);
    ankle.setFromMatrixPosition(ball.parent!.matrixWorld).applyQuaternion(root.quaternion);
    out.yaw = Math.atan2(toe.x - ankle.x, toe.z - ankle.z);
    toe.lerp(ankle, 0.39).add(root.position);
    out.x = toe.x;
    out.z = toe.z;
    out.landing = landing;
    this.contacts.push(out);
  }

  sample(v: CharacterView, time: number, root: Object3D, rig: Rig, frame: Map<number, readonly SnowContact[]>) {
    if (v.hp <= 0 || v.shadow || (v.presence ?? 1) < 1 || v.untargetable || v.phased) {
      this.reset();
      return;
    }
    if (!v.grounded) {
      this.airborne = true;
      this.last = 0;
      return;
    }
    const a = v.motorAnim ?? v.anim;
    const moving = a === 'walk' || a === 'run' || a === 'sprint' || a === 'sneak' || a === 'rush';
    // Keep the last support across a stop. Starting again with that same
    // foot still on the ground isn't another strike.
    if (!moving && !this.airborne) return;
    const { footL, footR } = rig.parts;
    const l = footL.matrixWorld.elements[13];
    const r = footR.matrixWorld.elements[13];
    const side = l < r ? -1 : 1;
    if (Math.min(l, r) > 0.18) return;
    this.contacts.length = 0;
    if (this.airborne) {
      // A two-foot landing is one event, not the beginning of a walk.
      if (l <= 0.18) this.plant(footL, root, this.left, true);
      if (r <= 0.18) this.plant(footR, root, this.right, true);
      this.airborne = false;
    } else {
      if (this.last === side || Math.abs(l - r) < 0.012 || time - this.at < 0.094) return;
      this.plant(side < 0 ? footL : footR, root, side < 0 ? this.left : this.right, false);
    }
    this.last = side;
    this.at = time;
    frame.set(v.id, this.contacts);
  }
}
