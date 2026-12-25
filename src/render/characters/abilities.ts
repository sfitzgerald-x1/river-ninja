import * as T from 'three';
import type { CharacterView, GameEvents } from '../../core/contract';
import { smoothstep } from '../../core/math';
import type { Contacts } from './contacts';
import type { Rig } from './pose';
import { stroke } from './strikes';
import { Breath } from './breath';

const up = T.Object3D.DEFAULT_UP;

// This is the last pose layer, in actor space. Save its input separately:
// neither the gait mixer nor a new attack should inherit a spent ability.
export class PlayerAbilities {
  readonly breath: Breath;
  private joints: T.Object3D[];
  private saved: T.Quaternion[];
  private applied = false;
  private left = new T.Vector3();
  private right = new T.Vector3();
  private dir = new T.Vector3();
  private goal = new T.Vector3();
  private pole = new T.Vector3();
  private pivot = new T.Vector3();
  private q = new T.Quaternion();
  private turn = new T.Quaternion();
  private before = new T.Vector3();
  private weapon = new T.Matrix4();
  private gripL = new T.Matrix4();
  private gripR = new T.Matrix4();
  private delta = new T.Matrix4();
  private muzzle = new T.Vector3();
  private fireChest = new T.Quaternion();
  private chestTime = -Infinity;
  private aim = new T.Vector3();
  private now = 0;
  private releaseAt = -Infinity;
  private release = Infinity;
  private berserkEnd = NaN;
  private roarAt = -Infinity;
  private roaring = false;
  private braceDepth = 0;
  private airBrace = 0;
  private torso: { bone: T.Object3D; displayed: T.Quaternion; target: T.Quaternion }[];
  private collar = new T.Vector3();
  private sleeve = new T.Vector3();
  private wrist = new T.Vector3();
  private extended = false;
  private roarLeft = new T.Vector3();
  private roarRight = new T.Vector3();
  private roarBlade = new T.Quaternion();
  private roarSize = 0;
  private drawAt = -Infinity;
  private drawStart = 0;
  roarAge = Infinity;
  stance = 0;
  private stepAt = NaN;
  private readonly motor = {} as CharacterView;
  private casting = false;
  private fired = false;
  private landing = Infinity;
  private departed = false;
  private start = NaN;
  private duration = 0;
  private bearing = 0;
  private stanceTime = 0;
  readonly from = new T.Vector3();
  launching = false;

  constructor(private bones: Record<string, T.Object3D>) {
    this.breath = new Breath(bones);
    const torso = [
      bones.spine_01,
      bones.spine_02,
      bones.spine_03,
      bones.neck_01,
      bones.Head,
      bones.clavicle_l,
      bones.clavicle_r,
    ];
    this.torso = torso.map((bone) => ({ bone, displayed: new T.Quaternion(), target: new T.Quaternion() }));
    this.joints = [
      ...torso,
      bones.pelvis,
      bones.thigh_l,
      bones.calf_l,
      bones.foot_l,
      bones.thigh_r,
      bones.calf_r,
      bones.foot_r,
      bones.upperarm_l,
      bones.lowerarm_l,
      bones.hand_l,
      bones.upperarm_r,
      bones.lowerarm_r,
      bones.hand_r,
    ];
    this.saved = this.joints.map(() => new T.Quaternion());
  }
  // Fire layers over the motor. Keep the original view intact for that layer and
  // VFX, but feed the mixer, transitions and foot IK the same locomotion
  // sample they would have received without the cast. A second impulse or
  // touchdown can change all three motor fields between display samples.
  base(v: CharacterView) {
    if (v.anim !== 'cast' || !v.aim || !v.motorAnim || v.motorAnimTime === undefined) return v;
    const base = this.motor;
    base.id = v.id;
    base.kind = v.kind;
    base.pos = v.pos;
    base.vel = v.vel;
    base.yaw = v.yaw;
    base.anim = v.motorAnim;
    base.animTime = v.motorAnimTime;
    base.animProgress = v.motorAnimProgress ?? 0;
    base.grounded = v.grounded;
    base.wallNormal = v.wallNormal;
    base.climbDir = v.climbDir;
    base.height = v.height;
    base.hp = v.hp;
    base.maxHp = v.maxHp;
    base.invulnerable = v.invulnerable;
    base.hitFlash = v.hitFlash;
    base.awareness = v.awareness;
    base.hidden = v.hidden;
    base.berserk = v.berserk;
    base.targetId = v.targetId;
    base.aim = null;
    base.charge = base.comboIndex = 0;
    return base;
  }
  restore(rig: Rig, keepGrip: boolean) {
    if (!this.applied) return;
    if (!keepGrip) {
      rig.parts.handL.matrixWorld.copy(this.gripL);
      rig.parts.handR.matrixWorld.copy(this.gripR);
      rig.parts.sword.matrixWorld.copy(this.weapon);
    }
    if (this.extended) {
      this.bones.clavicle_r.position.copy(this.collar);
      this.bones.lowerarm_r.position.copy(this.sleeve);
      this.bones.hand_r.position.copy(this.wrist);
      this.extended = false;
    }
    for (let i = 0; i < this.joints.length; i++) this.joints[i].quaternion.copy(this.saved[i]);
    this.applied = false;
  }
  use(e: GameEvents['abilityUsed'], time = NaN) {
    if (e.id === 'phase') {
      // Only a committed directional step publishes `to`. A teleport on
      // its own can be a hazard return or respawn, not an ability.
      this.stepAt = e.to ? time : NaN;
      return;
    }
    if (e.id === 'berserk') {
      this.berserkEnd = time + 5;
      this.roarAt = time;
      this.roaring = false;
      this.drawAt = -Infinity;
      return;
    }
    this.releaseAt = time;
    // Same point as the VFX release flick and the first 60 Hz bolt. The
    // motor has already moved by the time the first non-cast view arrives.
    this.aim.copy(e.dir);
    this.muzzle.copy(e.pos).addScaledVector(e.dir, 0.4);
    this.fired = true;
  }
  vanish(e: GameEvents['teleport']) {
    this.breath.reset();
    this.departed = Number.isFinite(this.stepAt);
    this.start = this.stepAt;
    this.stepAt = NaN;
    this.from.copy(e.from);
    this.bearing = Math.atan2(e.to.x - e.from.x, e.to.z - e.from.z);
    this.duration = e.duration;
    this.landing = Infinity;
    this.releaseAt = -Infinity;
    this.casting = this.fired = false;
    this.release = Infinity;
  }
  // Both teleport events fire on the same tick. Show the departing crouch
  // only at the old portal, then leave clear paper. At materialisation the
  // player may already have run a metre past `to`; use the live root there.
  blink(v: CharacterView, time: number) {
    this.launching = false;
    this.stepAt = NaN;
    if (!this.departed) return 0;
    if (v.presence !== 0 || v.anim === 'dead') {
      this.departed = false;
      if (v.presence === undefined || v.presence === 1) this.landing = Math.max(0, time - this.start - this.duration);
      return 0;
    }
    const t = (time - this.start) / this.duration;
    // Reserve the latter half of the vanish for completely empty paper.
    this.launching = t < 0.5 - 1e-6;
    return this.launching ? 0.97 * (1 - smoothstep(0.06, 0.5, t)) : 0;
  }
  sample(v: CharacterView, dt: number, time?: number) {
    this.now = time ?? this.now + dt;
    if (!v.berserk) {
      this.berserkEnd = NaN;
      this.roarAt = -Infinity;
    } else if (Number.isNaN(this.berserkEnd)) this.berserkEnd = this.now + 5;
    if (Number.isNaN(this.roarAt)) this.roarAt = this.now;
    this.roarAge = this.now - this.roarAt;
    // Neutral for the last 30 Hz frame, including the spine and arms.
    this.stance = v.berserk ? smoothstep(0.035, 0.27, this.berserkEnd - this.now) : 0;
  }
  private rotate(spine: T.Object3D, pitch: number, yaw: number) {
    this.q.copy(spine.parent!.getWorldQuaternion(this.turn)).invert();
    this.dir.set(1, 0, 0).applyQuaternion(this.q);
    spine.quaternion.premultiply(this.turn.setFromAxisAngle(this.dir, pitch));
    this.dir.copy(up).applyQuaternion(this.q);
    spine.quaternion.premultiply(this.turn.setFromAxisAngle(this.dir, yaw));
    spine.updateMatrixWorld(true);
  }
  // Carry the sword with the entire shoulder turn, including a two-handed
  // grip. Never retime the active arc or move the feet during recovery.
  private follow(v: CharacterView, rig: Rig) {
    const a = v.anim;
    const p = v.animProgress;
    const over = smoothstep(0.4, 0.59, p) * (1 - smoothstep(0.61, 0.94, p));
    const sign = (a === 'swipe' && v.comboIndex % 3 === 1) || a === 'launcher' ? -1 : 1;
    const spine = this.bones.spine_01;
    const blade = rig.parts.sword.matrixWorld;
    this.pivot.setFromMatrixPosition(spine.matrixWorld);
    const angle = sign * over * this.stance * (a === 'heavyAttack' ? 0.36 : 0.53);
    this.rotate(spine, 0, angle);
    this.delta.makeRotationY(angle);
    this.delta.setPosition(this.goal.copy(this.pivot).applyMatrix4(this.delta).negate().add(this.pivot));
    blade.multiplyMatrices(this.delta, this.weapon);
  }
  private sink(rig: Rig, ik: Contacts, depth: number) {
    const { foot_l, foot_r } = this.bones;
    this.left.setFromMatrixPosition(foot_l.matrixWorld);
    this.right.setFromMatrixPosition(foot_r.matrixWorld);
    rig.scene.position.y -= depth;
    rig.scene.updateMatrixWorld(true);
    ik.reachJoint(foot_l, this.left, false, this.pole.set(0.46, 0, 1));
    ik.reachJoint(foot_r, this.right, false, this.pole.set(-0.46, 0, 1));
  }
  private arm(ik: Contacts, hand: T.Object3D, weight: number, side: number) {
    this.goal.lerp(this.pivot.setFromMatrixPosition(hand.matrixWorld), 1 - weight);
    ik.reachJoint(hand, this.goal, false, this.pole.set(side, -0.55, -0.46));
  }
  // A curl or brace can put a launch point or sword grip beyond the arm.
  // Turn just far enough to reach, without stretching the bones.
  private leanToReach(hand: T.Object3D, joint: T.Object3D, scale: number, weight = 1, palm = 0) {
    const forearm = hand.parent!;
    const reach = (hand.position.length() + forearm.position.length() + palm) * scale - 0.006;
    const shoulder = this.left.setFromMatrixPosition(forearm.parent!.matrixWorld);
    if (shoulder.distanceToSquared(this.goal) <= reach * reach) return;
    this.pivot.setFromMatrixPosition(joint.matrixWorld);
    shoulder.sub(this.pivot);
    const target = this.right.subVectors(this.goal, this.pivot);
    // Law of cosines at the pivot for the limiting shoulder angle.
    const cosine =
      (shoulder.lengthSq() + target.lengthSq() - reach * reach) / (2 * shoulder.length() * target.length());
    const angle = shoulder.angleTo(target) - Math.acos(Math.min(1, Math.max(-1, cosine)));
    this.dir.crossVectors(shoulder, target);
    if (this.dir.lengthSq() < 1e-10) return;
    this.dir.normalize().applyQuaternion(joint.parent!.getWorldQuaternion(this.turn).invert());
    joint.quaternion.premultiply(this.q.setFromAxisAngle(this.dir, weight * Math.min(0.7, angle)));
    joint.updateMatrixWorld(true);
  }
  // Follow the moving motor pose in rig space. A constant local lean can
  // still snap when the parent changes from double-jump curl to fall. Use
  // sim seconds so repeated renders of a tick don't spend the budget twice.
  private recoverChest(spine: T.Object3D, armsDone: boolean) {
    const elapsed = Math.max(0, this.now - this.chestTime);
    const limit = 2 * Math.PI * elapsed;
    spine.getWorldQuaternion(this.q);
    if (armsDone && this.fireChest.angleTo(this.q) <= limit) {
      this.chestTime = -Infinity;
      return;
    }
    this.fireChest.rotateTowards(this.q, limit);
    this.chestTime = this.now;
    spine.quaternion.copy(spine.parent!.getWorldQuaternion(this.turn).invert()).multiply(this.fireChest);
    spine.updateMatrixWorld(true);
  }
  private fire(v: CharacterView, rig: Rig, ik: Contacts) {
    const { handR, handL } = rig.parts;
    const p = this.casting ? v.animProgress : 1;
    const weight = smoothstep(0, 0.4, p) * (1 - smoothstep(0.035, 0.205, this.casting ? 0 : this.release));
    const thrust = smoothstep(0.25, 0.78, p);
    const running = smoothstep(5, 12, Math.hypot(v.vel.x, v.vel.z));
    // Counter-rotate above the hips during a lateral cast: the right
    // shoulder has to come around without steering the planted foot.
    const side = this.dir.copy(this.aim).applyAxisAngle(up, -rig.yaw).x * thrust;
    const launching = this.casting || this.release === 0;
    const recovering = !launching && Number.isFinite(this.chestTime);
    const spine = this.bones.spine_01;
    if (recovering) {
      this.recoverChest(spine, weight === 0);
      if (!weight) return;
    } else {
      this.rotate(
        spine,
        weight * (0.32 - 0.78 * running - 0.42 * Math.abs(side)),
        weight * (-0.45 + 0.95 * thrust + 0.92 * side),
      );
    }
    if (this.casting) {
      this.goal.set(0, v.height * 0.6, 0).addScaledVector(this.dir.copy(this.aim).applyAxisAngle(up, -rig.yaw), 0.4);
    } else {
      this.goal.copy(this.muzzle);
      // Push through, then let the running arm swing take over again.
      this.goal.lerp(
        this.dir
          .copy(this.aim)
          .applyAxisAngle(up, -rig.yaw)
          .multiplyScalar(0.69)
          .add(this.pivot.set(0, v.height * 0.63, 0)),
        smoothstep(0, 0.08, this.release),
      );
    }
    this.goal.lerp(this.pivot.set(-0.44, v.height * 0.72, 0.45), 1 - thrust);
    // Keep the launch exact. Seed the follow on every airborne windup
    // frame too, in case the entire release tick falls between renders.
    if (launching) {
      if (!v.grounded) {
        this.leanToReach(handR, spine, rig.scene.scale.x, weight * thrust, 0.085);
        spine.getWorldQuaternion(this.fireChest);
        this.chestTime = this.now;
      } else this.chestTime = -Infinity;
    }
    // The palm is 8.5 cm along the hand bone, not at its wrist pivot.
    this.dir.subVectors(this.goal, this.pivot.setFromMatrixPosition(handR.parent!.parent!.matrixWorld)).normalize();
    this.turn.setFromUnitVectors(up, this.dir);
    this.goal
      .addScaledVector(this.dir, -0.085 * rig.scene.scale.x)
      .lerp(this.pivot.setFromMatrixPosition(handR.matrixWorld), 1 - weight);
    this.turn.slerp(handR.getWorldQuaternion(this.q), 1 - weight);
    ik.reachJoint(handR, this.goal, false, this.pole.set(-1, -0.35, -0.6), this.turn);
    this.goal.set(0.51, 1.06, -0.23).multiplyScalar(v.height / 1.7);
    this.arm(ik, handL, weight, 1);
  }
  // Gather low, throw the shoulders open on the eruption at +150 ms,
  // then fold into the five-second guard. Only a stationary brace takes
  // weight off the pelvis; moving legs stay on the motor's actual clip.
  private roar(v: CharacterView, rig: Rig, ik: Contacts) {
    const t = this.roarAge;
    const plant = v.grounded ? 1 - smoothstep(0, 1.8, Math.hypot(v.vel.x, v.vel.z)) : 0;
    const gather = smoothstep(0, 0.058, t) * (1 - smoothstep(0.058, 0.15, t));
    const release = 1 - smoothstep(0.214, 0.43, t);
    const flare = smoothstep(0.023, 0.15, t) * release;
    const brace = smoothstep(0, 0.106, t) * (1 - smoothstep(0.176, 0.43, t));
    // Ease back to air arms if still in flight. On touchdown, take the
    // stance from its own landing ramp, not from the older event clock.
    const stance = smoothstep(0, 0.12, this.stanceTime);
    const guard = smoothstep(0, 0.12, t) * (1 - (1 - stance) * smoothstep(0.24, 0.43, t));
    const settle = smoothstep(0.43, 0.53, t);
    this.braceDepth = plant * (0.105 * guard + 0.14 * brace) * (1 - settle) + 0.105 * stance * settle;
    if (this.braceDepth > 0) this.sink(rig, ik, this.braceDepth);
    // Coil forward in flight: the first overhead strike lands in front
    // of the knees, out of reach from the planted, backward arch.
    const pitch = T.MathUtils.lerp(-0.79 + 0.11 * plant, 0.46, this.airBrace);
    this.rotate(
      this.bones.spine_01,
      0.15 * gather + pitch * flare,
      0.16 * gather + (0.12 + 0.54 * this.airBrace + 0.2 * plant) * flare,
    );
    // Wind the planted sword shoulder into the cross-body cut before the
    // eruption. A fast swing can have just two visible active samples.
    const lead = Math.min(1, t / 0.135) * release;
    this.rotate(this.bones.clavicle_r, -0.35 * plant * flare, T.MathUtils.lerp(0.85 * flare, 2.08 * lead, plant));
    this.rotate(this.bones.Head, 0.12 * gather - 0.16 * flare, 0);
    const { handR, handL, sword } = rig.parts;
    const y = 0.13 * (1 - plant);
    this.goal.set(
      -0.49 + 0.23 * gather - 0.27 * flare,
      0.65 + y * flare + 0.21 * gather + 0.09 * flare,
      -0.36 + 0.56 * gather + 0.05 * flare,
    );
    this.arm(ik, handR, 0.79 * guard + 0.21 * flare, -1);
    this.goal.set(
      0.43 - 0.21 * gather + 0.33 * flare,
      0.8 + y * flare + 0.12 * gather + 0.23 * flare,
      0.48 - 0.12 * gather - 0.52 * flare,
    );
    this.arm(ik, handL, 0.73 * guard + 0.27 * flare, 1);
    // The ordinary idle socket has zero scale. Reveal the steel from the
    // grip, not the actor origin, and keep its edge below the off-hand.
    const steel = smoothstep(0.018, 0.15, t) * (1 - smoothstep(0.235, 0.425, t));
    this.roarSize = rig.scene.scale.x * sword.scale.x * steel;
    this.dir.set(-0.69 - 0.22 * flare, -0.48 + 0.18 * flare, -0.46).normalize();
    this.roarBlade.setFromUnitVectors(this.right.set(0, 0, 1), this.dir);
    this.roarLeft.setFromMatrixPosition(handL.matrixWorld);
    this.roarRight.setFromMatrixPosition(handR.matrixWorld);
    for (const j of this.torso) j.bone.getWorldQuaternion(j.displayed).normalize();
    this.goal.copy(this.roarRight).addScaledVector(this.dir, 0.076 * this.roarSize);
    sword.matrixWorld.compose(this.goal, this.roarBlade, this.left.setScalar(this.roarSize));
  }
  // Measure in rig space before changing any parent. Keep the same angle
  // budget on every joint even when the shoulder leads the torso.
  private carryTorso(dt: number, entering: boolean, sweep = false) {
    let angle = 0;
    for (const j of this.torso) {
      j.bone.getWorldQuaternion(j.target).normalize();
      angle = Math.max(angle, j.displayed.angleTo(j.target));
    }
    // Entry dt may cover the entire missing draw. Spend at most 4.3°
    // there, then 13.8° per frame (or less on high-refresh displays).
    const limit = entering ? 0.075 : 0.24 * Math.min(1, 60 * dt);
    if (angle <= limit) {
      for (const j of this.torso) j.displayed.copy(j.target);
      return false;
    }
    const step = limit / angle;
    for (const { bone, displayed, target } of this.torso) {
      if (bone === this.bones.clavicle_r) {
        // Aim into the outgoing arc rather than chasing the incoming grip.
        // For other strikes lead only if the wrist would be out of reach.
        const shoulder = this.dir.copy(this.bones.upperarm_r.position).applyQuaternion(displayed);
        const aim = this.goal.setFromMatrixPosition(this.gripR).sub(this.pivot.setFromMatrixPosition(bone.matrixWorld));
        if (sweep) aim.set(0.6, -0.26, 0.44);
        if (sweep || aim.distanceToSquared(shoulder) > 0.48 * 0.48) {
          this.q.setFromUnitVectors(shoulder.normalize(), aim.normalize());
          target.copy(displayed).premultiply(this.q);
        }
        displayed.rotateTowards(target, limit);
      } else if (sweep) displayed.rotateTowards(target, limit);
      else displayed.slerp(target, step);
      bone.quaternion.copy(bone.parent!.getWorldQuaternion(this.turn).invert()).multiply(displayed);
    }
    this.bones.spine_01.updateMatrixWorld(true);
    return true;
  }
  // A little scapular glide lets the shoulder come across the ribs without
  // pulling on the neck. Never ask the two arm links for more than 14%.
  private grip(rig: Rig, ik: Contacts) {
    const { clavicle_r: collar, upperarm_r: shoulder, lowerarm_r: elbow, hand_r: hand } = this.bones;
    const goal = this.goal.setFromMatrixPosition(this.gripR);
    const distance = this.pivot.setFromMatrixPosition(shoulder.matrixWorld).distanceTo(goal);
    const scale = rig.scene.scale.x;
    const reach = (elbow.position.length() + hand.position.length()) * scale;
    const length = Math.min(1.14, (distance + 0.001) / reach);
    if (length > 1) {
      this.extended = true;
      this.collar.copy(collar.position);
      const glide = Math.min(0.07 * scale, distance + 0.001 - reach * length);
      if (glide > 0) {
        const slide = this.dir
          .subVectors(goal, this.pivot)
          .applyQuaternion(collar.parent!.getWorldQuaternion(this.turn).invert());
        collar.position.addScaledVector(slide, glide / (distance * scale));
        collar.updateMatrixWorld(true);
      }
      this.sleeve.copy(elbow.position);
      this.wrist.copy(hand.position);
      elbow.position.multiplyScalar(length);
      hand.position.multiplyScalar(length);
      elbow.updateMatrixWorld(true);
    }
    this.gripR.decompose(this.before, this.q, this.left);
    ik.reachJoint(hand, goal, false, undefined, this.q);
    if (this.extended) {
      this.dir.set(1, length, 1);
      rig.parts.upperR.matrixWorld.scale(this.dir);
      rig.parts.armR.matrixWorld.scale(this.dir);
    }
  }
  private drawFromRoar(rig: Rig, ik: Contacts, weight: number, contact: boolean) {
    const { handR, handL, sword } = rig.parts;
    const depth = contact ? Math.min(0.105, this.braceDepth) : this.braceDepth;
    if (depth && weight) this.sink(rig, ik, weight * depth);
    if (contact) {
      this.grip(rig, ik);
      ik.reachJoint(handL, this.goal.setFromMatrixPosition(this.gripL));
      sword.matrixWorld.copy(this.weapon);
      // When even the capped reach is short, carry the steel with the palm
      // for this sample. Re-evaluate the live attack on the next one.
      this.dir.setFromMatrixPosition(handR.matrixWorld).sub(this.before.setFromMatrixPosition(this.gripR));
      if (this.dir.lengthSq() > 1e-8)
        sword.matrixWorld.setPosition(this.pivot.setFromMatrixPosition(this.weapon).add(this.dir));
      return;
    }
    ik.reachJoint(handL, this.goal.setFromMatrixPosition(this.gripL).lerp(this.roarLeft, weight));
    ik.reachJoint(handR, this.goal.setFromMatrixPosition(this.gripR).lerp(this.roarRight, weight));
    if (this.weapon.elements[0] || this.weapon.elements[1] || this.weapon.elements[2]) {
      this.weapon.decompose(this.pivot, this.q, this.left);
      this.q.slerp(this.roarBlade, weight);
      this.pivot.sub(this.before.setFromMatrixPosition(this.gripR));
    } else {
      this.pivot.setScalar(0);
      this.left.setScalar(0);
      this.q.copy(this.roarBlade);
    }
    this.dir.set(0, 0, 0.076 * this.roarSize).applyQuaternion(this.roarBlade);
    this.pivot.lerp(this.dir, weight).add(this.before.setFromMatrixPosition(handR.matrixWorld));
    sword.matrixWorld.compose(this.pivot, this.q, this.left.lerp(this.right.setScalar(this.roarSize), weight));
  }
  apply(v: CharacterView, rig: Rig, ik: Contacts, dt: number) {
    const a = v.anim;
    const moving = a === 'walk' || a === 'run' || a === 'sprint' || a === 'idle' || a === 'skid';
    const free =
      moving || a === 'jump' || a === 'fall' || a === 'land' || a === 'sneak' || a === 'crouch' || a === 'doubleJump';
    const raised = this.breath.sample(v, this.now, this.fired, this.releaseAt, free);
    if (raised) {
      // The stationary legacy cast faces its target. Keep the planted
      // heading instead, and use the fire event's actual aim on release.
      if (a === 'cast' && v.aim) {
        rig.yaw = v.yaw;
        this.aim.copy(v.aim);
      }
      this.casting = this.fired = false;
      this.releaseAt = this.chestTime = -Infinity;
      this.release = Infinity;
    } else if (a === 'cast' && v.aim) {
      this.aim.copy(v.aim);
      this.casting = true;
      this.release = Infinity;
    } else {
      if (this.casting || this.fired) {
        // Convert exactly once, even across a pause. Do not leave the hand
        // behind as the runner advances past the world-space launch point.
        if (!this.fired || !Number.isFinite(this.releaseAt)) this.releaseAt = this.now;
        const age = Math.max(0, this.now - this.releaseAt);
        if (this.fired) this.muzzle.sub(v.pos).addScaledVector(v.vel, age);
        else
          this.muzzle
            .copy(this.aim)
            .multiplyScalar(0.4)
            .addScaledVector(up, 0.6 * v.height);
        this.muzzle.applyAxisAngle(up, -rig.yaw);
      }
      if (!free) this.releaseAt = -Infinity;
      this.release = Math.max(0, this.now - this.releaseAt);
      this.casting = this.fired = false;
    }
    // Let the chest meet the gait before removing the layer, rather than
    // cutting it off on the last arm frame. Interrupts still take priority.
    const fire =
      raised || this.casting || this.release < 0.205 || (Number.isFinite(this.release) && Number.isFinite(this.chestTime));
    if (!fire) this.chestTime = -Infinity;
    // A midair Step carries the jump through both portals. Don't switch to
    // the ground crouch for one visible sample or defer it until touchdown.
    const airStep = !v.grounded && v.airPhaseLeft !== undefined;
    if (airStep) this.landing = Infinity;
    const blink = !airStep && (this.launching || (this.landing < 0.21 && free));
    if (!free) this.landing = Infinity;
    const ready = !fire && !blink && !rig.motion?.rolling && v.height > 1.35;
    const cut = stroke(a) || a === 'swipe' || a === 'airSwipe' || a === 'sprintAttack' || a === 'slideAttack';
    // All timed cuts publish attackPhase. Untimed attacks can already be
    // dealing damage when first seen, so leave their weapon path intact.
    const contact =
      v.attackPhase === 'active' ||
      a === 'chargeSpin' ||
      a === 'assassinate' ||
      a === 'finisher' ||
      a === 'dropAttack' ||
      a === 'dropLand' ||
      a === 'throw';
    const attacking = contact || !!v.attackPhase || a === 'chargeWindup' || cut;
    const entering = this.roaring && !!v.berserk && attacking;
    if (entering) {
      this.drawAt = this.now;
      this.drawStart = v.animTime;
    } else if (!v.berserk || (!attacking && !(free && ready))) this.drawAt = -Infinity;
    const carrying = Number.isFinite(this.drawAt);
    if (!free || !ready) this.roarAt = -Infinity;
    const air = v.grounded ? 0 : 1;
    this.airBrace = this.roaring ? T.MathUtils.clamp(air, this.airBrace - dt * 6, this.airBrace + dt * 6) : air;
    this.roaring = free && ready && this.roarAge >= 0 && this.roarAge < 0.53;
    const rage = this.stance > 0 && (moving || this.roaring) && !rig.motion?.rolling && v.height > 1.35;
    // On a return from an attack, let the outgoing arm blend carry the
    // first frame. The five-second flag still cuts the stance immediately.
    this.stanceTime = moving && rage && !blink && !fire ? this.stanceTime + dt : 0;
    // A chained double-speed cut already returns through the displayed
    // grip. A second torso follow-through would snap it at recovery.
    const follow =
      !rig.linkedSwipe &&
      v.berserk &&
      v.attackPhase === 'recovery' &&
      cut &&
      v.animProgress > 0.4 &&
      v.animProgress < 0.94;
    if (!blink && !fire && !rage && !follow && !carrying) return;
    for (let i = 0; i < this.joints.length; i++) this.saved[i].copy(this.joints[i].quaternion);
    this.applied = true;
    const { sword, handR, handL } = rig.parts;
    this.weapon.copy(sword.matrixWorld);
    this.gripL.copy(handL.matrixWorld);
    this.gripR.copy(handR.matrixWorld);
    if (this.roaring) return this.roar(v, rig, ik);
    if (carrying && attacking && !follow) {
      // Weapon reveal tracks the combat clock. The spine has its own
      // display budget even when startup was skipped or ran at 2×.
      const elapsed = Math.max(this.now - this.drawAt, v.animTime - this.drawStart);
      const duration = a === 'sprintAttack' || a === 'heavyAttack' ? 0.09 : 0.058;
      const draw = v.attackPhase === 'recovery' ? 0 : 1 - smoothstep(-0.012, duration, elapsed);
      const sweep = a === 'swipe' && v.comboIndex % 3 === 0 && v.attackPhase !== 'recovery';
      if (this.carryTorso(dt, entering, sweep) || draw) this.drawFromRoar(rig, ik, draw, contact || !!rig.linkedSwipe);
      return;
    }
    if (follow) this.follow(v, rig);
    if (carrying) {
      // Finish easing against the actual follow-through or outgoing gait,
      // rather than releasing any remaining angle at the end of contact.
      this.delta.copy(sword.matrixWorld);
      this.before.setFromMatrixPosition(handR.matrixWorld);
      if (!this.carryTorso(dt, entering) && !attacking) this.drawAt = -Infinity;
      if (!rage) {
        this.goal.setFromMatrixPosition(handR.matrixWorld).sub(this.before);
        sword.matrixWorld.copy(this.delta).setPosition(this.goal.add(this.pivot.setFromMatrixPosition(this.delta)));
        return;
      }
    }
    if (follow) return;
    // Wrist IK refreshes child world matrices. Preserve the actual sheathe
    // scale and grip offset, including partial blends out of a weapon clip.
    this.before.setFromMatrixPosition(this.gripR);
    if (raised) this.breath.pose(v, rig, ik, this.aim, this.now, dt);
    else if (fire) this.fire(v, rig, ik);
    else if (blink) {
      const launch = this.launching;
      const weight = launch ? 1 : 1 - smoothstep(0.035, 0.21, this.landing);
      if (launch) rig.yaw = this.bearing;
      else this.landing += dt;
      this.sink(rig, ik, weight * (launch ? 0.24 : 0.28));
      this.rotate(this.bones.spine_01, weight * 0.49, weight * (launch ? -0.5 : 0.48));
      this.goal.set(-0.38, launch ? 0.61 : 0.19, launch ? -0.27 : 0.53);
      this.arm(ik, rig.parts.handR, weight, -1);
      this.goal.set(0.47, launch ? 0.52 : 0.96, launch ? 0.46 : -0.43);
      this.arm(ik, rig.parts.handL, weight, 1);
    } else {
      const rage = this.stance * smoothstep(0, 0.12, this.stanceTime);
      this.sink(rig, ik, rage * 0.105);
      this.goal.set(-0.49, 0.65, -0.36);
      this.arm(ik, rig.parts.handR, 0.79 * rage, -1);
      this.goal.set(0.43, 0.8, 0.48);
      this.arm(ik, rig.parts.handL, 0.73 * rage, 1);
    }
    this.goal.setFromMatrixPosition(handR.matrixWorld).sub(this.before);
    sword.matrixWorld.copy(this.weapon).setPosition(this.goal.add(this.pivot.setFromMatrixPosition(this.weapon)));
  }
}
