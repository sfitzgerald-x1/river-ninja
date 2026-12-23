import * as T from 'three';
import { FIXED_DT, type CharacterView } from '../../core/contract';
import { clamp, smoothstep } from '../../core/math';
import type { Contacts } from './contacts';
import type { Rig } from './pose';
import { masterPointZ } from './dimensions';
import { detach } from './fracture';

// Metres in actor space. The katana's +Z is the blade and +Y is the
// sharpened bevel (templeBlade's guide / u=0). Sweep in a fixed plane:
// the derivative of the blade direction is the edge, not its flat.
//                  grip x, y, z, angle, plane, waist, lean, turnover
const vertical = Math.PI / 2;
const length = 0.975 * 0.552 * masterPointZ;
const high = [-0.51, 2.045, 0.63, -1.51, -0.75, -0.82, -0.16, 0];
const down = [0.06, 1.47, 1.01, 0.305, -0.75, 0.24, 0.19, 0];
const low = [0.47, 1.02, 0.72, 1.32, -0.75, 0.79, 0.12, 0];
// Wind the wrists at the dead point before reversing the cut. Don't
// bring the mune (spine) back through the opponent on the rising draw.
const reverse = [0.47, 1.02, 0.72, 1.32, -0.64, 0.78, 0.12, Math.PI];
const upCut = [0.025, 1.37, 1.01, 0.28, -0.64, -0.14, 0.08, Math.PI];
const lifted = [-0.49, 1.92, 0.68, -1.44, -0.64, -0.73, -0.11, Math.PI];
// Kesa: a 48° shoulder-to-hip diagonal. Cant the entire cutting plane
// off the forward axis: merely steepening its slope still sends the
// point straight out of his chest every time the angle crosses zero.
const diagonal = -0.84;
const cant = -0.85;
const chamber = [-0.345, 1.905, 0.125, -2.03, diagonal, -1.34, -0.04, 0];
const cross = [0.04, 1.43, 0.88, 0.5, diagonal, 0.32, 0.14, 0];
const across = [0.79, 0.86, 0.28, 1.75, diagonal, 1.41, 0.49, 0];
const step = [0.02, 1.47, 0.75, 0.66, diagonal, 0.32, 0.14, 0];
const jodan = [0, 2.115, 0.51, -1.51, -vertical, -0.24, -0.18, 0];
const shomen = [0, 1.55, 0.92, 0.215, -vertical, 0.12, 0.24, 0];
const finish = [0, 1.06, 0.7, 1.03, -vertical, 0.37, 0.32, 0];
// Ha forward, kissaki outboard. Draw into the shoulder during the
// crouch, not halfway through the bound when he is already advancing.
const brace = [-0.37, 1.42, 0.51, -1.43, -0.5, -0.53, 0.04, 0];
const dash = [-0.38, 1.69, 0.48, -1.47, -0.66, -0.6, 0.04, 0];
const drive = [-0.43, 1.39, 0.45, -1.56, -0.42, -0.36, 0.08, 0];
const pass = [0.58, 0.94, 0.49, 1.56, -0.42, 0.99, 0.26, 0];
// Fan the rising stroke past the jumper's flank. Keep the steel at the
// 2.6 m centre height on the sphere tick, not at the apex of the arc.
const airPlane = Math.PI - 0.91;
const gather = [0.29, 0.98, 0.5, -0.86, airPlane, 0.57, 0.2, 0];
const lift = [-0.49, 2.6 - length * Math.sin(1.02) * Math.sin(airPlane), 0.35, 1.02, airPlane, -0.24, 0.12, 0];
const overhead = [-0.58, 2.03, 0.34, 1.53, airPlane, -0.36, 0.08, 0];
const clasp = [-0.09, 1.19, 0.53, -0.47, -0.72, -0.1, 0, -0.85];
const kneeling = [-0.18, 0.46, 0.69, -1.31, 0.27, 0, 0, -1.84];
const roar = [-0.11, 1.47, 0.64, -1.47, -0.52, 0, 0, -1.05];
const lateral = new T.Vector3(1, 0, 0);
const up = new T.Vector3(0, 1, 0);
const forward = new T.Vector3(0, 0, 1);

// Brief acceleration, steady travel, brief brake. A cubic across the
// entire arc would peak at 1.5x and snap through the fastest samples.
function travel(t: number) {
  const u = Math.min(1, Math.max(0, t));
  if (u < 0.15) return (u * u) / 0.255;
  if (u > 0.85) return 1 - (1 - u) ** 2 / 0.255;
  return (u - 0.075) / 0.85;
}

export class TempleCuts {
  active = false;
  private key = down.slice();
  private cant = 0;
  private hold = 0;
  private portal = false;
  private tail = false;
  private dashing = false;
  private landing = false;
  private clasping = false;
  private breaking = false;
  private heldGrip = false;
  private returning = false;
  private transferTime = 0;
  private counter = false;
  private guardLift = 0;
  private slashT = -1;
  private slashP = -1;
  private prior?: CharacterView['anim'];
  private priorCombo = -1;
  private priorTime = -1;
  private offset = 0;
  private scaledTick = 0;
  private twist = new T.Quaternion();
  private qBearing = new T.Quaternion();
  private caught?: {
    root: T.Vector3;
    waist: T.Quaternion;
    spine: T.Quaternion;
    head: T.Quaternion;
    left: T.Vector3;
    right: T.Vector3;
    wristL: T.Quaternion;
    wristR: T.Quaternion;
  };

  // Sample the compressing torso and both bend planes before the old cut
  // is restored. A wrist alone cannot reconstruct the outgoing elbow.
  catchTransfer(v: CharacterView, rig: Rig, spine: T.Object3D, head: T.Object3D) {
    if (v.height <= 2) return;
    const kneel = v.armourCracked && v.anim === 'stagger' && !this.breaking && rig.guard!.kneelProgress < 1;
    const drawing = this.clasping && (v.anim === 'windup' || v.footwork === 'dashTell' || v.anim === 'shadowStep');
    const returning = this.active && !this.clasping && (v.anim === 'recover' ||
      (this.dashing && !v.footwork && (v.anim === 'idle' || v.anim === 'walk')));
    const reset = this.tail && this.priorCombo === 2 && v.anim === 'attack' && v.comboIndex === 0;
    if (!kneel && !drawing && !returning && !reset) return;
    this.inverse.copy(rig.scene.matrixWorld).invert();
    this.caught = {
      wristL: new T.Quaternion()
        .setFromRotationMatrix(this.blade.multiplyMatrices(this.inverse, rig.parts.handL.matrixWorld))
        .normalize(),
      wristR: new T.Quaternion()
        .setFromRotationMatrix(this.blade.multiplyMatrices(this.inverse, rig.parts.handR.matrixWorld))
        .normalize(),
      root: rig.scene.position.clone(),
      waist: rig.scene.quaternion.clone(),
      spine: spine.quaternion.clone(),
      head: head.quaternion.clone(),
      left: new T.Vector3().setFromMatrixPosition(rig.parts.handL.parent!.matrixWorld),
      right: new T.Vector3().setFromMatrixPosition(rig.parts.handR.parent!.matrixWorld),
    };
    // Shadow step lacks the chain's non-damaging tail. Hold through
    // the first three recovery ticks before returning to guard.
    this.hold = returning && this.portal ? 3 * FIXED_DT : 0;
    if (!reset) this.tail = this.portal = false;
  }
  private fromTurn = 0;
  private fromLean = 0;
  private blend = 1;
  private from = new T.Vector3();
  private fromR = new T.Vector3();
  private fromL = new T.Vector3();
  private fromQ = new T.Quaternion();
  private point = new T.Vector3();
  private pole = new T.Vector3();
  private direction = new T.Vector3();
  private q = new T.Quaternion();
  private inverse = new T.Matrix4();
  private blade = new T.Matrix4();
  private wrist = new T.Vector3();
  private palm = new T.Vector3();
  private savedPole = new T.Vector3();

  private mix(a: number[], b: number[], t: number) {
    for (let i = 0; i < a.length; i++) this.key[i] = a[i] + t * (b[i] - a[i]);
  }

  // Signed time from the hit: accelerate into the contact, brake only
  // after it. Only depth eases to rest at maximum arm extension.
  private cut(hit: number[], end: number[], time: number) {
    const t = Math.min(1, Math.abs(time));
    const arc = Math.sin(t * vertical);
    this.mix(hit, end, arc);
    // The hips start before the hands; the hands tow the blade through
    // centre. Don't piston both fists out on the instant of contact.
    this.key[5] += (end[5] - hit[5]) * Math.sign(time) * 0.62 * arc * (1 - arc);
    this.key[2] = hit[2] + (end[2] - hit[2]) * smoothstep(0, 1, t);
  }

  private kesa(hit: number[], phase: number) {
    this.cut(hit, phase < 0 ? chamber : across, phase);
    // Complete the wrist roll as the blade clears the shoulder. Flatten
    // the last few degrees so the point sweeps out, not into the ground.
    const exit = smoothstep(0.36, 0.96, phase);
    this.cant = cant * smoothstep(-1, -0.42, phase) * (1 - 0.75 * exit);
    this.key[4] += 0.14 * exit;
    // Keep the hands high until the blade clears the kabuto.
    this.key[1] += 0.33 * smoothstep(-0.9, -0.44, phase) * (1 - smoothstep(-0.35, 0, phase));
    // Portal entry already draws edge-forward. Only the chain has to
    // finish turning over from the rising return's reversed grip.
    if (hit === cross) this.key[7] = -0.64 * Math.PI * (1 - smoothstep(-1, -0.45, phase));
  }

  // The emitter resets progress on each hit and resets the index again
  // during the last follow-through. Don't fire a phantom fourth cut.
  private sample(v: CharacterView, rising: boolean, dt: number) {
    const a = v.anim;
    this.cant = 0;
    // The counter and the first chain tell have the same tag. Their
    // clocks run for 350 and 500 ms respectively, even after a dash.
    if (a === 'windup' && v.telegraph === 'slash') {
      if (this.slashP < 0 || this.slashP > v.animProgress) this.counter = this.prior === 'dodge';
      else if (v.animProgress > this.slashP)
        this.counter = Math.abs((v.animTime - this.slashT) / (v.animProgress - this.slashP) - 0.35) < 0.015;
      this.slashP = v.animProgress;
      this.slashT = v.animTime;
    } else {
      this.slashP = -1;
      if (a !== 'attack') this.counter = false;
    }
    // animTime advances by the *scaled* step. Don't predict beyond a
    // contact until the first post-hit tick tells us its duration. Spend
    // at most that much on repeated draws; carry any excess forward if
    // slow motion starts partway through an existing animation.
    const advance = v.animTime - this.priorTime;
    if (this.prior !== a || this.priorCombo !== v.comboIndex || advance < 0) {
      this.scaledTick = this.offset = 0;
    } else if (advance > 0 && Math.abs(advance - dt) < 1e-7) {
      // A continuous feed already supplies the render-time sample.
      // Don't add a half-tick of lag that snaps back at attack entry.
      this.scaledTick = Math.min(FIXED_DT, advance);
      this.offset = 0;
    } else if (advance > 0) {
      this.scaledTick = Math.min(FIXED_DT, advance);
      // Spread the first step out of hit-stop over high-refresh frames;
      // never fall more than half a tick behind the authoritative pose.
      const residual = this.offset - advance;
      this.offset = Math.max(residual, clamp(residual + dt * this.scaledTick / FIXED_DT, -0.5 * this.scaledTick, 0));
    } else if (this.offset < this.scaledTick) {
      this.offset = Math.min(this.scaledTick, this.offset + dt * this.scaledTick / FIXED_DT);
    }
    this.prior = a;
    this.priorTime = v.animTime;
    this.priorCombo = v.comboIndex;
    const duration = a === 'attack'
      ? (v.comboIndex === 1 ? 0.6 : v.comboIndex === 2 ? 0.12 : 0.35)
      : this.portal ? 0.45 : rising ? 0.4 : this.counter ? 0.35 : 0.5;
    const p = Math.min(1, v.animProgress + this.offset / duration);
    const time = v.animTime + this.offset;
    if (a !== 'attack') {
      this.portal = a === 'shadowStep' || a === 'portal';
      this.tail = false;
    }
    if (v.footwork === 'dashTell' || v.footwork === 'dashIn')
      this.mix(brace, dash, v.footwork === 'dashIn' ? smoothstep(0, 1, v.footworkT ?? 0) : 0);
    else if (a === 'sweep') {
      // The landing starts a new clock, even at an early wall stop.
      // Accelerate for five ticks, cross at peak speed, and hold the
      // far hip for the last two ticks before releasing into recovery.
      const seconds = v.animProgress * 0.2 + this.offset;
      const t = smoothstep(0, 10 * FIXED_DT, v.animProgress <= 5 / 12 ? Math.min(5 * FIXED_DT, seconds) : seconds);
      this.mix(drive, pass, t);
      const through = Math.sin(Math.PI * t);
      this.key[2] += 0.37 * through;
      this.key[5] += 0.17 * through;
    } else if (this.portal && a !== 'attack') this.kesa(step, v.telegraph === 'leap' ? (p - 1) / 0.46 : -1);
    else if (a === 'rush' || (a === 'windup' && v.telegraph === 'rush'))
      this.mix(brace, drive, a === 'rush' ? 1 : smoothstep(0.45, 0.93, p));
    else if (a === 'windup' && v.telegraph === 'slash') {
      if (rising) this.cut(lift, gather, (p - 1) / 0.59);
      else if (this.counter) this.cut(shomen, jodan, (p - 1) / 0.54);
      else this.cut(down, high, (p - 1) / 0.45);
    } else if (a === 'attack') {
      if (this.landing) this.mix(down, low, 1);
      else if (rising) this.cut(lift, overhead, time / 0.095);
      else if (this.counter) this.cut(shomen, finish, time / 0.12);
      else if (v.comboIndex === 2) {
        this.tail = true;
        this.kesa(cross, p / 0.84);
      } else if (v.comboIndex === 1) {
        if (p < 0.25) {
          this.cut(upCut, lifted, p / 0.25);
          // Fold the arms as the advancing root catches up with the
          // fixed hit disk. Otherwise the radius fit yanks the point
          // sideways on the third tick of the rising follow-through.
          this.key[2] -= 0.12 * smoothstep(0, 0.09, p) * (1 - smoothstep(0.09, 0.25, p));
        } else if (p < 0.66) {
          // Roll *through* edge-down at the apex, then lower into the
          // load. The other half-turn drops the spine onto the target.
          const load = smoothstep(0.35, 0.61, p);
          this.mix(lifted, chamber, load);
          this.key[7] = Math.PI * (1 + 0.36 * smoothstep(0.25, 0.39, p));
        } else this.kesa(cross, (p - 1) / 0.34);
      } else if (v.telegraph === 'slash') {
        if (p < 0.3) this.cut(down, low, p / 0.3);
        else if (p < 0.57) this.mix(low, reverse, travel((p - 0.3) / 0.27));
        else this.cut(upCut, reverse, (p - 1) / 0.43);
      } else if (this.tail) this.kesa(cross, 1);
      else if (this.portal) this.kesa(step, time / 0.1);
      else this.cut(down, low, time / 0.14);
    } else return false;
    return true;
  }

  body(v: CharacterView, rig: Rig, spine: T.Object3D, head: T.Object3D, rising: boolean, contact: boolean) {
    // A truncated dash can publish a non-damaging attack tail without
    // the usual intervening slash tell. Preserve its last airborne sample.
    if (v.anim !== 'attack' || contact) this.landing = false;
    else if (this.dashing) this.landing = true;
    const progress = rig.guard!.kneelProgress;
    const kneel = v.anim === 'stagger' && progress >= 0 && progress < 1;
    const breaking = kneel && !this.breaking;
    this.breaking = kneel;
    const roaring = v.anim === 'alerted' && !!v.armourCracked;
    const guard = rig.guard!;
    const returning = v.anim === 'recover' && this.active;
    const ready = guard.guarding && guard.engage < 0 && !guard.plantedSword &&
      v.footwork !== 'dashTell' && v.footwork !== 'dashIn' && v.anim !== 'stagger';
    const clasping = kneel || roaring || ready || returning;
    // The chain resets its index for a final nondamaging 125 ms tail.
    // Preserve the finishing posture as the attack clip releases its lean.
    const finishing = this.tail && v.anim === 'attack' && v.comboIndex === 0;
    const was = this.active && !breaking && clasping === this.clasping &&
      !(finishing && this.priorCombo === 2) && !(this.dashing && (v.anim === 'windup' || this.landing));
    this.returning = returning;
    this.clasping = clasping;
    if (!was) {
      // Already in a two-handed cut? Rotate its rigid grip with the hilt;
      // interpolating wrist offsets separately would slip off the handle.
      this.heldGrip = this.active && (this.heldGrip || this.blend === 1);
      this.transferTime = 0;
      this.fromTurn = this.active ? this.key[5] : 0;
      this.fromLean = this.active ? this.key[6] : 0;
    }
    this.dashing = v.footwork === 'dashTell' || v.footwork === 'dashIn';
    if (v.height <= 2) {
      this.active = false;
      return;
    }
    this.active = this.sample(v, rising, guard.frameDt) || clasping;
    if (kneel) this.mix(clasp, kneeling, smoothstep(0.018, 0.28, progress) * (1 - smoothstep(0.72, 1, progress)));
    else if (roaring) {
      const lift = smoothstep(0.09, 0.47, v.animProgress) * (1 - smoothstep(0.64, 1, v.animProgress));
      this.mix(clasp, roar, lift);
      spine.rotateX(-0.32 * lift);
      head.rotateX(-0.27 * lift);
      rig.scene.updateMatrixWorld(true);
    } else if (clasping) {
      // The advancing counter uses the same sidestep as a dodge. Raise
      // the guard on that step so the overhead tell continues the draw.
      // An ordinary sidestep may return directly to idle instead. Unwind
      // at the same rate rather than snapping the two hands back to guard.
      this.guardLift = v.anim === 'dodge' && !v.footwork
        ? v.animProgress : Math.max(0, this.guardLift - 4 * guard.frameDt);
      this.mix(clasp, dash, smoothstep(0, 0.85, this.guardLift));
      this.mix(this.key, kneeling, rig.guard!.broken);
      this.key[1] += 0.009 * guard.breath;
    }
    if (!ready) this.guardLift = 0;
    if (!this.active) {
      this.caught = undefined;
      if (v.anim !== 'recover') this.key[5] = this.key[6] = 0;
      else this.turn(rig, spine, head, this.key[5], this.key[6], 1 - smoothstep(0, 0.22, v.animTime));
      return;
    }
    if (!was) this.blend = rig.guard!.startCut(this.from, this.fromQ, this.fromR, this.fromL) ? 0 : 1;
    if (this.blend < 1) {
      if (was) this.transferTime += guard.frameDt;
      const t = v.footwork === 'dashTell' ? (v.footworkT ?? 0) : v.animProgress + this.offset * 2;
      // Close the free hand by the shatter cue. A cut is already held
      // and can take slightly longer to carry its momentum into the bow.
      const close = this.heldGrip ? 0.24 : detach;
      this.blend = finishing
        ? travel(this.transferTime / 0.12)
        : clasping
        ? Math.max(this.blend, travel(kneel ? rig.guard!.fractureTime / close : (this.transferTime - this.hold) / (this.returning ? 0.26 : 0.24)))
        : this.landing
          ? travel(v.animTime / 0.21)
          : v.anim === 'attack' || v.anim === 'rush' || v.footwork === 'dashIn'
            ? 1
            : Math.max(
                this.blend,
                travel(t / (this.dashing || this.portal ? 0.89 : rising || this.counter || v.telegraph === 'rush' ? 0.41 : 0.51)),
              );
    }
    if (this.blend === 1) this.caught = undefined;
    const turn = this.key[5] * this.blend + this.fromTurn * (1 - this.blend),
      lean = this.key[6] * this.blend + this.fromLean * (1 - this.blend);
    this.turn(rig, spine, head, turn, lean, 1);
  }
  // The authored lunge has to be included in the incoming pose, or
  // recovery from a short rush drops the shoulders on the first frame.
  transferShoulders(rig: Rig, spine: T.Object3D, head: T.Object3D) {
    if (this.caught && this.blend < 1) {
      const hold = 1 - this.blend;
      rig.scene.position.lerp(this.caught.root, hold);
      rig.scene.quaternion.slerp(this.caught.waist, hold);
      spine.quaternion.slerp(this.caught.spine, hold);
      head.quaternion.slerp(this.caught.head, hold);
      rig.scene.updateMatrixWorld(true);
    }
  }
  private turn(rig: Rig, spine: T.Object3D, head: T.Object3D, turn: number, lean: number, amount: number) {
    turn *= amount;
    lean *= amount;
    if (!turn && !lean) return;
    // Wind the waist against the support and drive the shoulders through.
    // Counter-turn at the neck to keep his eyes on the player.
    const hip = 0.32 + 0.13 * smoothstep(0.9, 1.3, Math.abs(turn));
    rig.scene.rotation.y += hip * turn;
    spine.rotateY((1 - hip) * turn);
    spine.rotateX(lean);
    head.rotateX(-0.8 * lean);
    head.rotateY(-0.84 * turn);
    rig.scene.updateMatrixWorld(true);
  }

  weapon(steel: T.Matrix4, scale: number) {
    const [x, y, z, angle, plane, , , roll] = this.key;
    this.q.setFromAxisAngle(forward, plane);
    if (this.cant) this.q.multiply(this.twist.setFromAxisAngle(lateral, this.cant));
    this.q.multiply(this.twist.setFromAxisAngle(up, angle))
      .multiply(this.twist.setFromAxisAngle(forward, roll - vertical));
    this.point.set(x, y, z);
    if (this.blend < 1) {
      // Interpolate bearing separately from twist. A single quaternion
      // slerp out of the high rising cut can take the point behind him.
      this.direction.copy(forward).applyQuaternion(this.fromQ);
      this.pole.copy(forward).applyQuaternion(this.q);
      // Normalized vector lerp whips through the midpoint on a long
      // transfer (notably a dash truncated directly into its landing).
      // Distribute the bearing change over the arc, not the chord.
      this.twist.setFromUnitVectors(this.direction, this.pole);
      this.direction.applyQuaternion(this.qBearing.identity().slerp(this.twist, this.blend));
      this.twist.multiply(this.fromQ).slerp(this.q, this.blend);
      this.q.setFromUnitVectors(this.pole, this.direction).multiply(this.twist);
      this.point.lerp(this.from, 1 - this.blend);
    }
    steel.compose(this.point, this.q, this.pole.setScalar(scale * 0.552));
  }

  // Contact fitting may have turned the blade. Project the shared hilt
  // into both arms' reach BEFORE solving either arm or emitting the ink.
  // Use clavicle space: under the armour scale a reach sphere in actor
  // space would still leave the wrist short on diagonals.
  bind(rig: Rig, ik: Contacts) {
    const { sword, handL, handR } = rig.parts;
    this.blade.copy(sword.matrixWorld);
    this.direction.setFromMatrixColumn(this.blade, 2).normalize();
    this.point.setFromMatrixPosition(this.blade);
    for (let pass = 0; pass < 3; pass++) {
      let changed = false;
      for (let side = -1; side <= 1; side += 2) {
        const hand = side < 0 ? handR : handL;
        const lower = hand.parent!,
          upper = lower.parent!;
        this.target(hand, side);
        const reach = lower.position.length() + hand.position.length() - 0.002;
        const delta = this.wrist.sub(upper.position);
        if (delta.lengthSq() <= reach * reach) continue;
        const excess = delta.multiplyScalar(reach / delta.length() - 1);
        this.pole
          .copy(excess)
          .applyMatrix4(upper.parent!.matrixWorld)
          .sub(this.palm.setFromMatrixPosition(upper.parent!.matrixWorld));
        this.point.add(this.pole);
        changed = true;
      }
      if (!changed) break;
    }
    for (let side = -1; side <= 1; side += 2) {
      const hand = side < 0 ? handR : handL;
      const lower = hand.parent!,
        upper = lower.parent!;
      this.target(hand, side);
      // The high diagonal brings the left forearm straight through the
      // usual down/back pole. Bring its elbow around the breastplate
      // first so the bend plane cannot flip as the hands pass the ear.
      const lead = side > 0 ? smoothstep(0, 0.5, -this.cant) * smoothstep(1.45, 1.85, this.key[1]) : 0;
      this.pole.set(side * 0.65 + 1.1 * lead, -1, -0.31).transformDirection(this.inverse).add(upper.position);
      if (this.caught && this.blend < 1) {
        this.savedPole.copy(side < 0 ? this.caught.right : this.caught.left);
        this.pole.lerp(this.savedPole.applyMatrix4(this.inverse), 1 - this.blend);
      }
      ik.solveLocal(hand, this.wrist, this.pole);
      // Aim the palm in the actual forearm frame. Never translate a hand
      // independently of the wrist socket, even at full extension.
      this.palm.transformDirection(this.inverse.copy(lower.matrixWorld).invert());
      // A shortest rotation from +Y flips at the antipode as the elbow
      // folds. Keep a second palm axis in actor space to pin wrist twist.
      this.pole.copy(up).transformDirection(this.inverse).cross(this.palm).normalize();
      this.wrist.crossVectors(this.pole, this.palm);
      hand.quaternion.setFromRotationMatrix(this.inverse.makeBasis(this.pole, this.palm, this.wrist));
      if (this.caught && !this.heldGrip && this.blend < 1) {
        // Bring the open hand round in avatar space. Keep the wrist on
        // its socket while the elbow changes its bend plane.
        this.inverse.copy(rig.scene.matrixWorld).invert().multiply(lower.matrixWorld);
        this.q
          .setFromRotationMatrix(this.inverse)
          .normalize()
          .invert()
          .multiply(side < 0 ? this.caught.wristR : this.caught.wristL);
        hand.quaternion.slerp(this.q, 1 - this.blend);
      }
      hand.updateMatrixWorld(true);
      // The old guard compressed the elbow and fist independently to
      // the body cylinder. Ease that compression out, keeping the wrist
      // fixed: the elbow offset falls linearly to zero along the forearm.
      if (this.caught && this.blend < 0.5) {
        const offset = this.savedPole
          .setFromMatrixPosition(lower.matrixWorld)
          .sub(side < 0 ? this.caught.right : this.caught.left)
          .multiplyScalar(1 - smoothstep(0, 0.5, this.blend));
        const axis = this.pole.copy(hand.position).divideScalar(hand.position.lengthSq());
        const m = lower.matrixWorld.elements;
        for (let i = 0; i < 3; i++) {
          const d = offset.getComponent(i);
          m[12 + i] -= d;
          m[i] += d * axis.x;
          m[4 + i] += d * axis.y;
          m[8 + i] += d * axis.z;
        }
      }
    }
    sword.matrixWorld.copy(this.blade).setPosition(this.point);
  }

  private target(hand: T.Object3D, side: number) {
    this.inverse.copy(hand.parent!.parent!.parent!.matrixWorld).invert();
    // Follow the grip instead of fixing the wrists to the torso. Keep
    // the two thumbs opposed while the edge turns over for kiri-age.
    this.palm
      .set(-side, 0, 1.45)
      .normalize()
      .addScaledVector(this.direction, -0.21)
      .addScaledVector(this.pole.setFromMatrixColumn(this.blade, 1).normalize(), 0.28)
      .normalize();
    this.wrist
      .copy(this.point)
      .addScaledVector(this.direction, side < 0 ? 0.05 : -0.104)
      .addScaledVector(this.palm, -0.09);
    if (!this.heldGrip && this.blend < 1) {
      // The hilt itself is already travelling from `from`. Blend only
      // the offset so the wrist does not lag then slingshot into place.
      this.wrist.sub(this.point).multiplyScalar(this.blend).add(this.point);
      this.wrist.addScaledVector(this.pole.copy(side < 0 ? this.fromR : this.fromL).sub(this.from), 1 - this.blend);
    }
    this.wrist.applyMatrix4(this.inverse);
  }
}
