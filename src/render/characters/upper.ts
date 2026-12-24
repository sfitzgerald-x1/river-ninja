import * as T from 'three';
import type { AnimState, CharacterView } from '../../core/contract';
import { smoothstep } from '../../core/math';
import type { Rig } from './pose';
import type { Contacts } from './contacts';
import { stroke } from './strikes';
import { katanaPitch } from './dimensions';

const gripPitch = new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), katanaPitch);

// Display-sample limits, not speeds. A one-metre blade travels about half
// a metre through a 29-degree turn, in addition to the wrist's travel.
const gripStep = 0.22;
const bladeTurn = 0.51;

function procedural(a: AnimState) {
  return stroke(a) || a === 'sprintAttack' || a === 'slideAttack' || a === 'berserk' || a === 'recoil';
}

// The mixer crossfades raw clips, before arm IK. Keep a second, short
// envelope for the *displayed* spine subtree only. Never replay a hip or
// leg transform over the world-space toe solver.
export class UpperBlend {
  private joints: { bone: T.Bone; start: T.Quaternion; raw: T.Quaternion }[] = [];
  private last?: AnimState;
  private combo = -1;
  linkedSwipe = false;
  private reach = 0;
  private turn = new T.Vector3();
  private progress = 1;
  private step = 1;
  private parent = new T.Quaternion();
  private previousL = new T.Vector3();
  private previousR = new T.Vector3();
  private previousBlade = new T.Quaternion();
  private bladeSize = new T.Vector3();
  private tracking = false;
  private contact = false;
  private sample = -1;
  private applied = false;
  private start = new T.Quaternion();
  private startSize = new T.Vector3();
  private startOffset = new T.Vector3();
  private q = new T.Quaternion();
  private offset = new T.Vector3();
  private scale = new T.Vector3();
  private hand = new T.Vector3();
  private left = new T.Vector3();
  private right = new T.Vector3();
  private goalL = new T.Vector3();
  private goalR = new T.Vector3();

  constructor(private spine: T.Object3D) {
    spine.traverse((bone) => {
      if (bone instanceof T.Bone) this.joints.push({ bone, start: new T.Quaternion(), raw: new T.Quaternion() });
    });
  }

  // Snapshot before Contacts.restore, including interrupted blends. Return
  // the destination rotations first so the mixer's rest caches stay clean.
  begin(v: CharacterView, rig: Rig, dt: number) {
    // Only the accelerated Berserk stance needs a different return path.
    // A clock multiplier alone must still sample the ordinary swipe.
    const link =
      !!v.berserk && v.attackRate === 2 && v.anim === 'swipe' && this.last === 'swipe' && v.comboIndex !== this.combo;
    // Retain the actual displayed sockets for this cut, not the ones from
    // before Berserk's shoulder correction. Restore local bones as usual.
    rig.abilities?.restore(rig, link || (this.linkedSwipe && v.anim === 'swipe'));
    this.combo = v.comboIndex;
    const entering = v.anim !== this.last || link;
    if (entering) this.linkedSwipe = link;
    this.reach = this.linkedSwipe ? 1 - smoothstep(0.49, 0.75, v.animProgress) : 0;
    // Carry both wrists into the draw and back out of the held flourish.
    const finishing = v.anim === 'finisher' || this.last === 'finisher';
    if (entering)
      this.tracking =
        !!this.last &&
        (link ||
          finishing ||
          procedural(v.anim) ||
          (v.anim === 'hurt' && procedural(this.last)) ||
          (v.anim === 'idle' && stroke(this.last)));
    // Stop limiting the rest loop after a heavy sheathe completes.
    if (!entering && v.anim === 'idle' && this.progress === 1 && !this.applied) this.tracking = false;
    this.sample = v.animProgress;
    if (this.tracking) {
      this.previousL.setFromMatrixPosition(rig.parts.handL.matrixWorld);
      this.previousR.setFromMatrixPosition(rig.parts.handR.matrixWorld);
      this.weapon(rig, this.offset, this.previousBlade, this.bladeSize);
    }
    if (entering) {
      const blend = this.last && (link || finishing || this.applied || procedural(this.last) || procedural(v.anim));
      this.progress = blend ? 0 : 1;
      if (blend) {
        for (const j of this.joints) {
          if (j.bone === this.spine) j.bone.getWorldQuaternion(j.start).normalize();
          else j.start.copy(j.bone.quaternion);
        }
        this.left.setFromMatrixPosition(rig.parts.handL.matrixWorld);
        this.right.setFromMatrixPosition(rig.parts.handR.matrixWorld);
        this.weapon(rig, this.startOffset, this.start, this.startSize);
      }
      this.last = v.anim;
    }
    if (this.applied) {
      for (const j of this.joints) j.bone.quaternion.copy(j.raw);
      this.applied = false;
    }
    // A skipped or accelerated draw can run out of startup before the
    // crossfade is over. Never blend a hidden grip over a damaging stroke.
    const crossing = v.anim === 'finisher' && v.animProgress >= 0.2;
    this.contact = (v.attackPhase === 'active' || crossing) && (this.progress < 1 || this.contact);
    if (this.contact) this.progress = 1;
    if (this.progress >= 1) return;
    // dt on entry belongs to the previous pose. At 15 Hz it can consume
    // the entire draw before the first attack sample is even displayed.
    if (entering) {
      this.step = 0;
      return;
    }
    const duration = v.anim === 'slideAttack' ? 0.047 : v.anim === 'sprintAttack' ? 0.063 : 0.09;
    const before = smoothstep(0, 1, this.progress);
    const clock = v.attackPhase ? dt * (v.attackRate ?? 1) : dt;
    // A linked cut already limits both sockets below. Use its actual clock
    // so a missed render doesn't defer the whole wind-up until contact.
    const advance = clock / duration;
    this.progress = Math.min(1, this.progress + (this.linkedSwipe ? advance : Math.min(1 / 3, advance)));
    // Consume the remaining angle incrementally. A rotating elbow can cross
    // 180 degrees from its first sample halfway through a cancelled slash;
    // slerping from that fixed sample would suddenly reverse the entire arc.
    this.step = (smoothstep(0, 1, this.progress) - before) / Math.max(1e-9, 1 - before);
  }

  held(v: CharacterView) {
    return this.tracking && this.last === v.anim && this.sample === v.animProgress && this.combo === v.comboIndex;
  }

  // The base clip owns pelvis translation. Allow four samples for the deep
  // sprint lunge and the rise into hurt. Leg IK still plants after the mix.
  clipStep(advance: number) {
    if (this.progress === 0) return 0;
    return this.tracking
      ? Math.min(this.last === 'hurt' || this.last === 'sprintAttack' ? 0.25 : 1 / 3, advance)
      : advance;
  }

  private weapon(rig: Rig, offset: T.Vector3, rotation: T.Quaternion, scale: T.Vector3) {
    const { sword, handR } = rig.parts;
    if (sword.matrixWorld.elements[0] || sword.matrixWorld.elements[1] || sword.matrixWorld.elements[2]) {
      sword.matrixWorld.decompose(offset, rotation, scale);
      offset.sub(this.hand.setFromMatrixPosition(handR.matrixWorld));
    } else {
      offset.setScalar(0);
      scale.setScalar(0);
    }
  }

  // A moving target can cross the entire arc during a single slow render,
  // even after the clip blend. Limit against the last *displayed* grip.
  private limit(goal: T.Vector3, previous: T.Vector3) {
    const travel = goal.distanceTo(previous);
    if (travel <= gripStep) return false;
    goal.lerp(previous, 1 - gripStep / travel);
    return true;
  }

  finish(rig: Rig, ik: Contacts) {
    if (this.contact && !this.linkedSwipe) return;
    if (this.progress >= 1 && !this.tracking) {
      // A hidden blade still has a grip. Do not teleport its origin between
      // the hand and the centre of the capsule as the draw begins or ends.
      const m = rig.parts.sword.matrixWorld;
      if (!(m.elements[0] || m.elements[1] || m.elements[2])) m.copyPosition(rig.parts.handR.matrixWorld);
      return;
    }
    const t = smoothstep(0, 1, this.progress);
    this.weapon(rig, this.offset, this.q, this.scale);
    this.goalL.setFromMatrixPosition(rig.parts.handL.matrixWorld).lerp(this.left, 1 - t);
    this.goalR.setFromMatrixPosition(rig.parts.handR.matrixWorld);
    // The three source clips wind up behind opposite shoulders. At double
    // rate that would send the blade through its entire return arc in a
    // single tick. Carry the displayed hilt directly into the next cut.
    if (this.reach) {
      const back = this.combo % 3 === 1;
      const rising = this.combo % 3 === 2;
      const contact = back ? 0.42 : rising ? 0.36 : 0.23;
      const pass = smoothstep(contact - 0.2, contact + 0.21, this.sample);
      // Load at the hip, within reach even as the incoming clip rolls
      // the shoulder back. Uncoil into the full arc by contact.
      const load = back || rising ? 1 - smoothstep(0, 0.5, pass) : 0;
      const bearing = (back ? -1 : 1) * (pass - 0.5) * (2.7 - (rising ? 1.9 : 1.6) * load);
      const x = Math.sin(bearing),
        z = Math.cos(bearing);
      const lift = rising ? 0.55 * pass : 0;
      this.turn.set(0.48 * x - 0.08, 0.98 + lift, 0.14 + 0.55 * z);
      if (load) this.turn.lerp(back ? this.hand.set(0.26, 1, 0.3) : this.hand.set(-0.19, 0.98, 0.3), load);
      this.goalR.lerp(this.turn, this.reach);
      this.turn.set(x, lift - 0.14, z).normalize();
      // Match the grip convention of the incoming and outgoing clips.
      this.parent.setFromUnitVectors(this.hand.set(0, 0, 1), this.turn).multiply(gripPitch);
      this.q.slerp(this.parent, this.reach);
      this.offset.lerp(this.turn.multiplyScalar(0.072), this.reach);
    }
    this.goalR.lerp(this.right, 1 - t);
    // Keep every bone translation intact; carry the shoulders on the
    // animated pelvis. Only rotations blend across the spine boundary.
    const left = this.tracking && this.limit(this.goalL, this.previousL);
    const right = this.tracking && this.limit(this.goalR, this.previousR);
    if (t < 1) this.spine.parent!.getWorldQuaternion(this.parent);
    if (t < 1 || left || right || this.reach) {
      for (const j of this.joints) {
        const q = j.bone.quaternion;
        j.raw.copy(q);
        if (t === 1) continue;
        if (j.bone === this.spine) q.premultiply(this.parent);
        q.slerp(j.start, 1 - this.step);
        j.start.copy(q);
        if (j.bone === this.spine) q.premultiply(this.parent.invert());
      }
      this.applied = true;
      if (t < 1) this.spine.updateMatrixWorld(true);
      if (t < 1 || left) ik.reachJoint(rig.parts.handL, this.goalL);
      if (t < 1 || right || this.reach) ik.reachJoint(rig.parts.handR, this.goalR);
    }
    // Interpolate the grip offset, not the tip's world position: even an
    // interrupted draw or sheathe must follow the final blended hand.
    // The wide cut deliberately takes the long signed path. A shortest-arc
    // catch-up or per-render angular cap erases its far side at 15 Hz.
    const sweeping = this.last === 'wideSlash' && this.sample > 0 && this.sample <= 0.75;
    if (!this.scale.x) this.q.copy(this.start);
    else if (!sweeping && this.startSize.x && t < 1) {
      this.q.slerp(this.start, 1 - this.step);
      this.start.copy(this.q);
    }
    if (!sweeping && this.tracking && this.bladeSize.x && this.scale.x) {
      const turn = this.previousBlade.angleTo(this.q);
      const limit = this.last && stroke(this.last) ? 0.44 : bladeTurn;
      if (turn > limit) this.q.slerp(this.previousBlade, 1 - limit / turn);
    }
    this.offset.lerp(this.startOffset, 1 - t).add(this.hand.setFromMatrixPosition(rig.parts.handR.matrixWorld));
    const reveal = sweeping ? Math.max(t, smoothstep(0, 0.18, this.sample)) : t;
    rig.parts.sword.matrixWorld.compose(this.offset, this.q, this.scale.lerp(this.startSize, 1 - reveal));
    // The second grip follows the displayed weapon, including when a slow
    // frame banked part of the overhead cut for the next render.
    if (this.last === 'heavyAttack' && t === 1) {
      const sword = rig.parts.sword.matrixWorld;
      this.goalL.set(0, 0, -0.197).applyMatrix4(sword);
      // A fast turn can carry the pommel farther than the leading grip.
      // Back off the whole stroke instead of letting the second hand slip.
      this.left.copy(this.goalL);
      if (this.tracking && this.limit(this.goalL, this.previousL)) {
        this.goalR.add(this.goalL.sub(this.left));
        ik.reachJoint(rig.parts.handR, this.goalR, false, this.right.set(-1, -0.42, -0.58));
        this.offset.sub(this.hand).add(this.hand.setFromMatrixPosition(rig.parts.handR.matrixWorld));
        sword.compose(this.offset, this.q, this.scale);
        this.goalL.set(0, 0, -0.197).applyMatrix4(sword);
      }
      ik.reachJoint(rig.parts.handL, this.goalL, false, this.left.set(1, -0.48, -0.55));
    }
  }
}
