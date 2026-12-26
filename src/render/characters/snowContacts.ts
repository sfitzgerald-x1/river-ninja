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
  /** Metres from the last airborne peak to touchdown. Zero for placement and ordinary steps. */
  drop: number;
}

// A crouched toe rests at 13 mm and can bob 8 mm in stance. Arm only
// on a real swing (75–90 mm of lift), then count the return to rest.
const LIFTED = 0.043;
const RESTS = 0.023;

const toe = new Vector3();
const ankle = new Vector3();

/** One tracker per drawn walker. Read the final IK pose, not a second gait
 * clock. A shared pair of scratch vectors is enough even on the King's rig. */
export class FootPlants {
  private last = 0;
  private at = -Infinity;
  private airborne = false;
  private peakY?: number;
  private pendingDrop?: number;
  /** While he sneaks: this foot has been off the ground since it last came down. */
  private upL = false;
  private upR = false;
  private readonly left: SnowContact = { x: 0, z: 0, yaw: 0, side: -1, landing: false, drop: 0 };
  private readonly right: SnowContact = { x: 0, z: 0, yaw: 0, side: 1, landing: false, drop: 0 };
  private readonly contacts: SnowContact[] = [];

  reset() {
    this.last = 0;
    this.at = -Infinity;
    this.airborne = false;
    this.peakY = this.pendingDrop = undefined;
    this.upL = this.upR = false;
  }

  private plant(ball: Object3D, root: Object3D, out: SnowContact, sample?: Rig['groundSampler']) {
    toe.setFromMatrixPosition(ball.matrixWorld).applyQuaternion(root.quaternion);
    ankle.setFromMatrixPosition(ball.parent!.matrixWorld).applyQuaternion(root.quaternion);
    out.yaw = Math.atan2(toe.x - ankle.x, toe.z - ankle.z);
    // The knight has already tested the ball for support. Even a small
    // offset toward the heel can put the print on the far side of a lip.
    if (sample) {
      toe.add(root.position);
      ankle.add(root.position).lerp(toe, 0.61);
      if (Math.abs(sample(ankle.x, ankle.z, root.position.y).y - toe.y) < 0.034) toe.copy(ankle);
    } else toe.lerp(ankle, 0.39).add(root.position);
    out.x = toe.x;
    out.z = toe.z;
    out.landing = this.pendingDrop !== undefined;
    out.drop = this.pendingDrop ?? 0;
    this.contacts.push(out);
  }

  sample(v: CharacterView, time: number, root: Object3D, rig: Rig, frame: Map<number, readonly SnowContact[]>) {
    if (v.hp <= 0 || v.shadow || (v.presence ?? 1) < 1 || v.untargetable || v.phased) {
      this.reset();
      return;
    }
    if (!v.grounded) {
      // A newly placed figure can start ungrounded. Only measure a fall
      // after seeing him stand, including the lip he stepped off.
      if (this.peakY !== undefined) this.peakY = Math.max(this.peakY, v.pos.y);
      this.airborne = true;
      this.last = 0;
      return;
    }
    // The toes can still be raised on the first grounded frame.
    if (this.airborne) {
      this.pendingDrop = Math.max(0, (this.peakY ?? v.pos.y) - v.pos.y);
      this.airborne = false;
    }
    this.peakY = v.pos.y;
    const landing = this.pendingDrop !== undefined;
    // The last stride can touch down during braking, a tell or recoil.
    if (rig.heavy && !landing) {
      const side = rig.heavy.stomp;
      if (side && time !== this.at) {
        this.contacts.length = 0;
        this.plant(side < 0 ? rig.parts.footL : rig.parts.footR, root, side < 0 ? this.left : this.right, rig.groundSampler);
        this.at = time;
        this.last = side;
        frame.set(v.id, this.contacts);
      }
      return;
    }
    const a = v.motorAnim ?? v.anim;
    const moving = a === 'walk' || a === 'run' || a === 'sprint' || a === 'sneak' || a === 'rush';
    // Keep the last support across a stop. Starting again with that same
    // foot still on the ground isn't another strike.
    if (!moving && !landing) {
      this.upL = this.upR = false; // he stands: a foot that was in the air is set down without a step
      return;
    }
    const { footL, footR } = rig.parts;
    const l = footL.matrixWorld.elements[13];
    const r = footR.matrixWorld.elements[13];
    let side: -1 | 1 = l < r ? -1 : 1;
    // Both toes stay down together in a sneak. Waiting for the other toe
    // to lift reports alternating 250/500 ms gaps. Prefer the returning toe;
    // keep the lower-foot fallback for slopes and the first step.
    let down = false;
    if (a === 'sneak' && !landing) {
      if (l > LIFTED) this.upL = true;
      if (r > LIFTED) this.upR = true;
      if (this.upL && l < RESTS && this.last !== -1) { side = -1; down = true; }
      else if (this.upR && r < RESTS && this.last !== 1) { side = 1; down = true; }
    } else this.upL = this.upR = false;
    if (Math.min(l, r) > 0.18) return;
    this.contacts.length = 0;
    if (landing) {
      // A two-foot landing is one event, not the beginning of a walk.
      if (l <= 0.18) this.plant(footL, root, this.left);
      if (r <= 0.18) this.plant(footR, root, this.right);
      this.pendingDrop = undefined;
    } else {
      if (this.last === side || (!down && Math.abs(l - r) < 0.012) || time - this.at < 0.094) return;
      this.plant(side < 0 ? footL : footR, root, side < 0 ? this.left : this.right);
    }
    this.last = side;
    this.at = time;
    if (side < 0) this.upL = false;
    else this.upR = false;
    frame.set(v.id, this.contacts);
  }
}
