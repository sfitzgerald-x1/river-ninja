import * as T from 'three';
import type { CharacterView, GameEvents } from '../../core/contract';
import { smoothstep } from '../../core/math';
import type { Contacts } from './contacts';
import { Cleaver } from './cleaver';
import type { Rig } from './pose';
import { masterPointZ, masterScale } from './dimensions';
import { templeTipSlope } from './shogun';
import { stroke, sweepBearing, swing } from './strikes';

const axis = new T.Vector3(0, 0, 1);
const sides = [-1, 1];
const inkDuration = 0.3;
const brake = 0.08;
const pullTime = inkDuration - brake / 2;
// The master grows around the same katana. Its local +Z runs from the
// grip to the point; leave the cross-section fitted to his gauntlets.
const masterGripScale = 0.552;
const gripOffset = 0.059;
// Attack heights are absolute metres above his feet, not body proportions.
const liftHeight = 2.6;
const bladeChest = 1.24;
const rushFront = 0.7 + 1; // lead + capsule radius
export const masterBlade = masterPointZ * masterGripScale;

// Shared vocabulary: the player's three learned techniques inherit the
// bosses' pose language. Only move bones and props here: never the motor,
// actor root, portal position or levitation height.
export class Disciplines {
  private cleaver?: Cleaver;
  // Last displayed draw coordinates, frozen at recovery entry. A wall
  // can end a dash anywhere along its arc, including before contact.
  private stowed = 0;
  private extended = 0;
  private line = 0;
  private follow = 0;
  private point = new T.Vector3();
  private pole = new T.Vector3();
  private dir = new T.Vector3();
  private rotation = new T.Quaternion();
  private twist = new T.Quaternion();
  private descending = false;
  private fireRecovery = false;
  private slashProgress = -1;
  private slashTime = 0;
  rising = false;
  private horizontal = false;
  extension = 0;
  rushArm = 0;
  private turnBack = 0;
  private lastCut = -1;
  private inkAge = Infinity;
  private inkLength = 0;
  private inkCentre = new T.Vector3();
  private inkRadius = 0;

  // All three tells use 'slash'. Measure the duration from two samples:
  // the master's vertical cut takes 0.40 s, counter 0.35 s, chain 0.50 s.
  // The first displayed animTime is zero even when progress is already
  // nonzero. Differences also work with skipped ticks and repeated poses.
  readSlash(v: CharacterView, dt: number, agile: boolean, swipe?: GameEvents['swipe']) {
    // The emitted wedge also covers the shadow-step cut (no slash tell)
    // and a strike interrupted before presentation. Never extend the
    // vertical anti-air stroke out to a horizontal radius.
    const wedge = swipe && Math.abs(swipe.planeNormal.y) > 0.5;
    if (v.anim === 'windup' && v.telegraph === 'slash') {
      const advance = v.animProgress - this.slashProgress;
      if (this.slashProgress < 0 || advance < 0) this.rising = false;
      else if (advance > 0) this.rising = Math.abs((v.animTime - this.slashTime) / advance - 0.4) < 0.02;
      this.slashProgress = v.animProgress;
      this.slashTime = v.animTime;
      this.horizontal = !this.rising;
    } else {
      this.slashProgress = -1;
      if (v.anim !== 'attack' || v.telegraph) this.rising = false;
      if (v.anim !== 'attack') this.horizontal = false;
    }
    // Attack entry and each increasing combo index are swipe contacts.
    // The final follow-through resets the index to zero without a swipe.
    // Start at full reach even if the first displayed sample is a tick late,
    // then let the ink dry on the render clock across repeated views.
    const cut = this.horizontal && v.anim === 'attack' ? v.comboIndex : -1;
    if (wedge || (!swipe && cut > this.lastCut)) {
      this.inkAge = 0;
      // The wedge fires BEFORE the step moves him. For view-only studies
      // without the bus, use the last planted root before the swipe.
      if (swipe) this.inkCentre.copy(swipe.pos);
      this.inkRadius = swipe?.radius ?? 2.6;
    } else if (v.anim === 'stagger') {
      // On a scaled cut the body can close the remaining ink span in
      // 100 ms. Dry it in that time, limiting the pull to 6.5 m/s.
      const pull =
        v.height > 2 && this.inkLength > 0 ? Math.min(3, (6.5 * pullTime) / this.inkLength) : agile ? 1.5 : 1.4;
      this.inkAge += pull * dt;
    } else if (v.anim === 'attack' || v.anim === 'sweep' || v.anim === 'recover') this.inkAge += dt;
    else this.inkAge = Infinity;
    // Halfway to the next strike the blade is winding back, not dragging
    // the previous swipe with it. Leave time to unwind before contact.
    if (this.turnBack && this.inkAge > 0 && v.telegraph === 'slash' && v.animProgress > 0.5 + 1e-6)
      this.inkAge = Infinity;
    if (this.inkAge >= inkDuration) this.inkCentre.copy(v.pos);
    this.lastCut = cut;

    // Let the thrust out of the body cylinder before the dash starts.
    // Release the elbow with the outgoing grip on recovery.
    if (v.height > 2) {
      this.rushArm =
        v.anim === 'rush'
          ? 1
          : v.anim === 'windup' && v.telegraph === 'rush'
            ? smoothstep(0.36, 0.94, v.animProgress)
            : v.anim === 'recover'
              ? Math.max(0, this.rushArm - 4 * dt)
              : 0;
      if (this.inkAge === 0 || v.anim !== 'attack') this.turnBack = 0;
      else this.turnBack -= Math.sign(this.turnBack) * Math.min(Math.abs(this.turnBack), 13 * dt);
    }

    // Both masters paint the swipe; only the footwork rig extends the arm.
    if (!agile) return;

    // Chain progress restarts on contact. The counter instead reports
    // progress through recovery, with 125 ms of visible follow-through.
    if (!this.horizontal) {
      // The last swipe can be shorter than a full arm return.
      this.extension = v.anim === 'recover' ? Math.max(0, this.extension - dt * 4.5) : 0;
      return;
    }
    const p = v.animProgress;
    const tail = v.anim === 'attack' && !v.telegraph;
    const travel = tail
      ? v.comboIndex === 2
        ? p
        : v.animTime / 0.125
      : v.anim === 'windup'
        ? 1 - p
        : Math.min(p, 1 - p);
    this.extension = 1 - smoothstep(0, tail ? 1.9 : v.anim === 'windup' ? 0.72 : 0.5, travel);
    // Retract the lunge as the feet catch up with the emitted cut. This
    // keeps the grip inside the arc and avoids a sudden turn at its edge.
    if (v.height > 2 && this.inkAge < inkDuration) {
      const advance = Math.hypot(v.pos.x - this.inkCentre.x, v.pos.z - this.inkCentre.z);
      this.extension *= 1 - smoothstep(0.1, 1.05, advance);
    }
  }

  // The step can carry even the bare steel past the stationary wedge.
  // Pivot about the grip: intersect the point's horizontal swing circle
  // with the swipe disk, leaving a narrow ink nib for first presentation.
  // Keep the steel's length, height and roll; unwind after the ink dries.
  fitCut(steel: T.Matrix4, v: CharacterView, yaw: number) {
    if (v.height <= 2 || v.anim !== 'attack' || (this.inkAge >= inkDuration && !this.turnBack)) return;
    const grip = this.point.setFromMatrixPosition(steel);
    const blade = this.dir.setFromMatrixColumn(steel, 2).multiplyScalar(masterPointZ);
    const h = this.pole.subVectors(v.pos, this.inkCentre).applyAxisAngle(T.Object3D.DEFAULT_UP, -yaw).add(grip);
    const radius = this.inkRadius - 0.025;
    if (this.inkAge < inkDuration && Math.hypot(h.x + blade.x, h.z + blade.z) > radius) {
      const a = Math.hypot(h.x, h.z);
      const b = Math.hypot(blade.x, blade.z);
      if (a * b > 1e-8) {
        const angle = Math.atan2(h.z * blade.x - h.x * blade.z, h.x * blade.x + h.z * blade.z);
        const limit = Math.acos(Math.max(-1, Math.min(1, (radius * radius - a * a - b * b) / (2 * a * b))));
        this.turnBack = (angle < 0 ? -limit : limit) - angle;
      }
    }
    if (this.turnBack) steel.premultiply(this.twistMatrix.makeRotationY(this.turnBack)).setPosition(grip);
  }

  // A single taper from the actual tip to the leading edge of the cut.
  // Use the free offhand slot in the same costume batch; neither the
  // steel nor the arm length changes to fake the final span of the arc.
  inkEdge(steel: T.Matrix4, edge: T.Matrix4, v: CharacterView, yaw: number) {
    const remaining = inkDuration - this.inkAge;
    if (remaining <= 0) return edge.makeScale(0, 0, 0);
    const tip = this.point.set(0, 0, masterPointZ).applyMatrix4(steel);
    // Express the steel tip relative to the fixed swipe centre in the
    // actor's current frame. Intersect its ray with the horizontal hit disk.
    const p = this.pole.subVectors(v.pos, this.inkCentre).applyAxisAngle(T.Object3D.DEFAULT_UP, -yaw).add(tip);
    // Use the same world-space tangent to clip and draw. In particular the
    // master stretches in Y without lengthening his physical blade in Z.
    const d = this.dir.set(0, v.height > 2 ? templeTipSlope : 0, 1).transformDirection(steel);
    const a = d.x * d.x + d.z * d.z;
    const b = p.x * d.x + p.z * d.z;
    const c = p.x * p.x + p.z * p.z - this.inkRadius * this.inkRadius;
    if (c >= 0) {
      this.inkAge = Infinity;
      return edge.makeScale(0, 0, 0);
    }
    const limit = a > 1e-8 ? (-b + Math.sqrt(b * b - a * c)) / a : this.inkLength;
    // Constant pull, easing to a stop over the last 80 ms. The average
    // speed in that interval is half the initial speed.
    const travel = remaining < brake ? remaining ** 2 / (2 * brake) : remaining - brake / 2;
    const fraction = travel / pullTime;
    // Shorten the rest of the fade too: no pause or regrowth when the
    // wrist returns after a forward step clipped the ink.
    if (this.inkAge === 0) this.inkLength = limit;
    else this.inkLength = Math.min(this.inkLength, limit / fraction);
    // The original stagger clip shears the blade under the armour's XZ
    // scale. A quaternion round trip would change the ray we just clipped.
    // Temple steel and ink have the same section, even when the stroke
    // is retracting. The legacy master's loose brush still fades in width.
    if (v.height > 2) edge.copy(steel);
    else {
      const width = fraction * masterScale(v);
      edge.extractRotation(steel).scale(this.pole.set(width, width, 1));
    }
    edge.setPosition(tip);
    d.multiplyScalar(fraction * this.inkLength);
    edge.elements[8] = d.x;
    edge.elements[9] = d.y;
    edge.elements[10] = d.z;
  }

  // Place at the grip *after* elbow IK, using the actual reachable wrist.
  private hold(
    hand: T.Object3D,
    prop: T.Object3D,
    scale: number,
    x: number,
    y: number,
    z: number,
    roll = 0,
    weight = 1,
  ) {
    this.dir.set(x, y, z);
    this.holdDirection(hand, prop, scale, roll, weight);
  }

  private holdDirection(hand: T.Object3D, prop: T.Object3D, scale: number, roll: number, weight: number) {
    const direction = this.dir.normalize();
    this.point.setFromMatrixPosition(hand.matrixWorld).addScaledVector(direction, gripOffset * scale);
    this.rotation.setFromUnitVectors(axis, direction).multiply(this.twist.setFromAxisAngle(axis, roll));
    if (weight < 1) {
      // Blend from this sample's live socket, not a cached frame that a slow
      // renderer can skip. Include the grip offset as well as the blade angle.
      prop.matrixWorld.decompose(this.dir, this.twist, this.pole);
      this.point.lerp(this.dir, 1 - weight);
      this.rotation.slerp(this.twist, 1 - weight);
      scale = this.pole.x + weight * (scale - this.pole.x);
    }
    prop.matrixWorld.compose(this.point, this.rotation, this.pole.setScalar(scale));
  }

  // Rotate around the IK wrist until the lower cutting edge clears
  // the local ground plane. The profile encloses the chipped edge and
  // both faces, including the small socket-to-grip offset in hold().
  private clearEdge(tool: T.Object3D, hand: T.Object3D, normal: T.Vector3, scale: number) {
    const height = this.point.setFromMatrixPosition(hand.matrixWorld).dot(normal);
    if (height > 1.19 * scale) return;
    const axisHeight = this.dir.copy(axis).applyQuaternion(this.rotation).dot(normal);
    const available = (height - 0.012) / scale;
    // Support discs enclose the belly at 0.63 and the corner at 1.04.
    const required = Math.max((0.369 - available) / 0.689, (0.291 - available) / 1.097);
    if (axisHeight >= required) return;
    this.pole.crossVectors(this.dir, normal).normalize();
    const angle = Math.asin(Math.min(1, required)) - Math.asin(Math.max(-1, axisHeight));
    this.rotation.premultiply(this.twist.setFromAxisAngle(this.pole, angle));
    this.point.addScaledVector(this.dir.copy(axis).applyQuaternion(this.rotation), 0.059 * scale);
    tool.matrixWorld.compose(this.point, this.rotation, this.pole.setScalar(scale));
  }
  // The wrist leads the tip through a single unbroken arc. The slide
  // crosses at shin height; the sprint travels from high guard to low left.
  private cut(v: CharacterView, rig: Rig, contacts: Contacts, k: number) {
    const { handR, handL, sword } = rig.parts;
    const low = v.anim === 'slideAttack';
    const p = v.animProgress;
    const through = low ? smoothstep(0.045, 0.31, p) : smoothstep(0.066, 0.293, p);
    const settle = smoothstep(0.42, 0.96, p);
    const angle = (through - 0.5) * (low ? 3.62 : 2.96) - 2.35 * settle;
    const x = Math.sin(angle),
      z = Math.cos(angle);
    const height = low ? 0.28 + 0.56 * settle : 1.24 - 0.61 * through + 0.24 * settle;
    this.point.set(-0.105 + 0.44 * x, height, (low ? 0.04 : 0.28) + 0.47 * z - 0.38 * settle);
    contacts.solve(handR, this.point, false, this.pole.set(-1, low ? 0.2 : -0.5, -0.57));
    const pitch = low ? -0.085 : 0.38 - 0.64 * through;
    this.hold(handR, sword, k, x, pitch, z, -1.38 + 0.61 * settle);
    // Let the other arm counterbalance the trunk, then return to the clip.
    this.point.set(0.48, low ? 0.18 : 1.07, -0.38 - 0.25 * through);
    this.point.lerp(this.dir.setFromMatrixPosition(handL.matrixWorld), settle);
    contacts.solve(handL, this.point, false, this.pole.set(1, -0.36, -0.24));
  }

  // Strike in the actor's bearing frame (+Z). Keep the blade on the wrist,
  // not a second path that could outrun the elbow at the end of the thrust.
  private technique(v: CharacterView, rig: Rig, contacts: Contacts) {
    const { handR, handL, sword } = rig.parts;
    const a = v.anim,
      p = v.animProgress,
      s = swing(v);
    const ease = smoothstep(0.59, 1, p);
    const heavy = a === 'heavyAttack';
    let roll = 0;
    if (heavy || a === 'launcher') {
      const raise = heavy ? 1 - s : s;
      const pitch = -0.58 + raise * 2.49 - (heavy ? 0.18 : 1.2) * ease;
      const high = 1.71 - 0.89 * ease;
      this.point.set(
        -0.075 - 0.12 * raise,
        0.69 + (high - 0.69) * raise + 0.23 * ease,
        0.49 - 0.26 * raise + 0.11 * Math.sin(Math.PI * s),
      );
      this.dir.set(-0.14 * raise + 0.09, Math.sin(pitch) + 0.62 * ease, Math.cos(pitch));
      if (heavy) {
        const gather = smoothstep(0, 0.19, p);
        this.point.lerp(this.pole.set(-0.35, 1.12, 0.34), 1 - gather);
        this.dir.lerp(this.pole.set(-0.78, 0.52, 0.33), 1 - gather);
      }
    } else if (a === 'lunge') {
      this.point.set(-0.32 + 0.22 * s, 1.08 + 0.06 * s, 0.13 + 0.93 * s - 0.77 * ease);
      this.dir.set(0.08, -0.06 - 0.27 * ease, 1);
      roll = 1.3;
    } else {
      // Sweep through the forward axis, never take the short quaternion
      // path behind the head. Backward slash clears before take-off.
      const theta = a === 'wideSlash' ? sweepBearing(p) : (s - 0.5) * ((160 * Math.PI) / 180) - ease * 0.89;
      const x = Math.sin(theta),
        z = Math.cos(theta);
      this.point.set(-0.1 + 0.54 * x, 1.18 - 0.29 * s, 0.21 + 0.5 * z);
      this.dir.set(x, 0.13 - 0.27 * s, z);
      roll = -1.52;
    }
    contacts.solve(handR, this.point, false, this.pole.set(-1, -0.42, -0.58));
    this.hold(handR, sword, 1, this.dir.x, this.dir.y, this.dir.z, roll);
    if (heavy) this.point.set(0, 0, -0.197).applyMatrix4(sword.matrixWorld);
    else
      this.point
        .set(0.47, 0.92 + 0.18 * (1 - s), 0.18 - 0.69 * s)
        .lerp(this.dir.setFromMatrixPosition(handL.matrixWorld), ease);
    contacts.solve(handL, this.point, false, this.pole.set(1, -0.48, -0.55));
  }

  private twistMatrix = new T.Matrix4();
  private bank = new T.Matrix4();
  private angry = false;
  private roarAt = 0;
  private clock = 0;
  private last?: CharacterView['anim'];
  private released = false;
  private landed = false;
  private previousTime = 0;
  finishCut(v: CharacterView, rig: Rig, contacts: Contacts) {
    // Low draw, one long rising brushstroke, then a short held return.
    // The centre crossing at 234 ms is after even the longest 120 ms lunge.
    const p = v.animProgress;
    const s = smoothstep(0.2, 0.58, p);
    const relax = smoothstep(0.62, 1, p);
    const theta = (s - 0.5) * 3.72 - relax * 0.69;
    const x = Math.sin(theta),
      z = Math.cos(theta);
    const { handR, handL, sword } = rig.parts;
    const low = rig.lowCut ? Math.sin(Math.PI * s) : 0;
    this.point.set(-0.04 + 0.5 * x, 0.71 + 0.75 * s - relax * 0.61 - low * 0.49, 0.29 + 0.72 * z);
    contacts.solve(handR, this.point, false, this.pole.set(-1, -0.42, -0.5));
    this.dir.set(x, 0.81 * s - 0.38 - 0.72 * relax - low * 0.61, z);
    this.holdDirection(handR, sword, 1, -1.35, 1);
    this.point.set(0.25 + 0.46 * Math.sin(Math.PI * s), 1.18 - 0.34 * s, 0.28 - 0.59 * s + relax * 0.54);
    contacts.solve(handL, this.point, false, this.pole.set(1, -0.45, -0.4));
  }
  resetCleaver() {
    this.cleaver?.reset();
  }
  pose(v: CharacterView, rig: Rig, contacts: Contacts, k: number, twoHanded = false, dt = 0, time?: number) {
    if (stroke(v.anim)) return this.technique(v, rig, contacts);
    const { handR, handL, sword, offhand, footL, footR } = rig.parts;
    const a = v.anim,
      p = v.animProgress;
    const king = v.boss === 'banditKing',
      empress = v.boss === 'dragonEmpress';
    const preparing = a === 'windup' && v.telegraph === 'rush';
    if (a === 'fall' || a === 'stagger' || twoHanded) this.fireRecovery = this.descending = false;
    if (twoHanded && a !== 'rush') return;
    // Lost blade span in IK units: lower the planted grip by this amount.
    const size = masterScale(v);
    const shorter = masterBlade * (1 - 1 / size);
    if (a === 'sprintAttack' || a === 'slideAttack') return this.cut(v, rig, contacts, k);
    if (a === 'berserk') {
      const gather = smoothstep(0, 0.23, p),
        burst = smoothstep(0.23, 0.49, p);
      const release = smoothstep(0.59, 1, p);
      for (const side of sides) {
        const hand = side < 0 ? handR : handL;
        this.point.set(
          side * (0.18 - 0.32 * gather + 0.89 * burst),
          0.75 + 0.6 * gather - 0.1 * burst,
          0.37 - 0.58 * burst,
        );
        this.point.lerp(this.dir.setFromMatrixPosition(hand.matrixWorld), release);
        contacts.solve(hand, this.point, false, this.pole.set(side, -0.68, -0.48));
      }
      // Solving the arms refreshed both child prop matrices.
      sword.matrixWorld.makeScale(0, 0, 0);
      offhand.matrixWorld.makeScale(0, 0, 0);
      return;
    }
    if (empress) {
      const air = !v.grounded;
      const { lift, sweep, arc, palmDrop, palmSweep } = rig.silks!;
      const cut = a === 'attack' ? Math.sin(10 * v.animTime) * (1 - smoothstep(0.6, 1, p)) : 0;
      const wave = rig.silks!.wave;
      for (const s of sides) {
        const right = s < 0,
          hand = right ? handR : handL,
          drop = right ? palmDrop : 1 - lift,
          reach = right ? palmSweep : sweep;
        if (a !== 'dead') {
          this.point.set(
            s * (0.352 + (right ? 0.03 : 0.085) * drop - 0.18 * arc + 0.25 * cut),
            (right ? 1.55 : 1.32) - (right ? 0.371 : 0.431) * drop - 0.23 * reach + drop * s * wave,
            (right ? 0.35 : 0.226) -
              (right ? 0.035 : 0.427) * drop +
              (right ? 0.38 : 0.226) * arc +
              0.18 * reach +
              0.34 * s * cut,
          );
          rig.silks!.gesture(this.point, right);
          contacts.solve(hand, this.point, false, this.pole.set(s, -1, -0.4));
        }
        if (air) {
          const ankle = (right ? footR : footL).parent!;
          this.point.set(s * 0.099, 0.11 + (right ? 0.132 : 0.357) * lift, (right ? -0.34 : 0.04) * lift);
          contacts.solve(
            ankle,
            this.point,
            false,
            this.pole.set(0.21 * s, 0, 1),
            this.rotation.setFromAxisAngle(this.dir.set(1, 0, 0), 2.04 + 0.76 * lift),
          );
        }
        this.hold(
          hand,
          right ? sword : offhand,
          k,
          s * (0.78 - 0.48 * arc),
          right ? 0.035 + 0.17 * drop : -0.19 - 0.26 * drop,
          0.66 + 0.31 * arc - (right ? 0 : 1.04 * (1 - lift)),
        );
      }
      rig.silks!.dress(rig, v);
      return;
    }
    if (!rig.drawn && a !== 'levitate' && a !== 'cast') {
      offhand.matrixWorld.makeScale(0, 0, 0);
      return;
    }
    if (king) {
      const enraged = v.hp < 0.33 * v.maxHp;
      this.clock += Math.max(0, v.animTime - (this.last === a ? this.previousTime : 0));
      if (enraged && !this.angry) this.roarAt = this.clock;
      this.angry = enraged;
      const roar = enraged ? Math.sin(Math.PI * smoothstep(0, 0.74, this.clock - this.roarAt)) : 0;
      if (this.last !== a && a === 'recover') {
        this.released = this.last === 'throw';
        this.landed = this.last === 'slam';
      }
      this.last = a;
      this.previousTime = v.animTime;
      const wind = a === 'windup' ? smoothstep(0, 0.83, p) : 0;
      const rush = a === 'rush' ? 1 : preparing ? wind : 0;
      // His whole tell is committed, but the heading still tracks until rush.
      // Trail both blades low behind his forward lean until the late lift.
      // Ring the irons overhead, then drag them back behind him. The run
      // has no fixed duration, so release by clip seconds, not progress.
      const exit = rig.king!.exitWeight;
      const winding = preparing || exit > 0;
      const windP = exit ? rig.king!.lastWind : p;
      const crown = winding ? smoothstep(0, 0.24, windP) * (exit || 1) : a === 'rush' ? 1 - smoothstep(0.055, 0.21, v.animTime) : 0;
      const rise = winding ? smoothstep(0.48, 0.87, windP) : 1;
      // Open outward first, before the backswing can cross his face.
      const ring = winding ? smoothstep(0.67, 1, windP) ** 3 : 1 - smoothstep(0.055, 0.13, v.animTime);
      // Only blend the blade back once the edges are wide. Earlier, the
      // two possible arcs to the trailing guard swap shortest paths mid-turn.
      const lift = winding ? crown : 1 - smoothstep(0.13, 0.21, v.animTime);
      const landing = a === 'recover' && this.landed ? 1 - smoothstep(0.14, 0.62, p) : 0;
      const crush = a === 'slam' ? smoothstep(0.58, 0.96, p) : landing;
      const overhead = a === 'slam' || a === 'jump' ? 1 : v.telegraph === 'slam' ? wind : landing;
      const dizzy = a === 'stagger' ? 1 - smoothstep(0.64, 1, p) : 0;
      for (const side of sides) {
        const right = side < 0,
          hand = right ? handR : handL,
          tool = right ? sword : offhand;
        const active = right === (v.comboIndex % 2 === 0);
        const slash = active && (a === 'attack' || v.telegraph === 'slash');
        // The wedge hits on entry. Cross the target then, not halfway
        // through the six active ticks. Reserve those for follow-through.
        const cut = !slash ? 0 : a === 'attack' ? 0.52 + 0.48 * smoothstep(0, 1, p) : 0.52 * smoothstep(0.62, 1, p);
        const arc = Math.sin(Math.PI * cut);
        const cast = right ? (v.telegraph === 'throw' ? wind : a === 'throw' ? 1 : 0) : 0;
        // The simulation spawns the projectile at release entry, not
        // halfway through the follow-through. Finish the sidearm arc early.
        const hurl = right ? (a === 'throw' ? 1 : v.telegraph === 'throw' ? smoothstep(0.65, 0.945, p) : 0) : 0;
        // The warning wedge is live on the very first sample. Turn the
        // attacking edge up now, then keep loading the shoulder through it.
        const high = Math.max(overhead, slash ? (a === 'attack' ? 1 : 0.43 + 0.57 * wind) : 0);
        const load = high * (1 - Math.max(crush, smoothstep(0, 0.56, cut)));
        // A raised edge is a tell, never the travelling guard. Pump the
        // opposite arm to the lead knee; let the heavy blade trail the fist.
        const carry = 1 - Math.max(high, cast, dizzy, roar, rush);
        const swing = -side * rig.king!.swing * (carry + 0.48 * rush);
        const drive = rig.king!.drive * carry;
        this.point.set(
          side *
            (1.075 -
              0.51 * high -
              0.26 * overhead -
              0.35 * arc +
              0.09 * cast -
              0.83 * hurl +
              0.28 * roar -
              0.135 * carry),
          0.81 +
            0.22 * swing ** 2 +
            0.1 * drive +
            1.34 * load -
            0.45 * crush +
            0.51 * cast +
            0.73 * roar -
            0.19 * dizzy +
            0.364 * hurl,
          0.46 -
            0.26 * carry +
            0.73 * swing -
            0.21 * load +
            0.69 * arc +
            0.38 * crush -
            1.04 * rush -
            0.82 * cast +
            0.886 * hurl -
            0.44 * dizzy,
        );
        if (crown) this.point.lerp(this.dir.set(
          side * (0.94 + 0.05 * rise - 0.44 * ring), 0.68 + 1.03 * rise + 0.13 * ring, -0.42 + 0.92 * rise + 0.15 * ring,
        ), crown);
        contacts.solve(hand, this.point, false, this.pole.set(side, -0.41, -0.46));
        this.hold(
          hand,
          tool,
          k * 0.806,
          side * (0.9 - 0.76 * high - 0.87 * cut - 0.35 * rush - 0.83 * hurl + 0.31 * arc - 0.51 * carry),
          -0.26 -
            0.4 * carry +
            1.59 * load +
            (slash && a === 'windup' ? 0.32 * (1 - wind) : 0) -
            0.45 * crush +
            0.56 * rush +
            0.47 * roar -
            0.67 * dizzy +
            0.38 * cast +
            0.25 * arc,
          0.27 -
            0.27 * load +
            0.87 * arc +
            0.73 * crush +
            0.37 * cut -
            1.47 * rush -
            0.93 * cast +
            1.6 * hurl -
            0.71 * carry +
            0.68 * swing,
          side * (0.12 + 0.25 * load + 0.46 * arc) + Math.PI,
        );
        if (crown) {
          // Rotate the chipped corner, not the centre of the spine, to x=0
          // after IK. Keep the cutting faces towards one another throughout.
          const scale = k * 0.806;
          this.point.setFromMatrixPosition(hand.matrixWorld);
          const span = scale * Math.hypot(1.035 + gripOffset, 0.259);
          const close = Math.asin(Math.min(1, Math.abs(this.point.x) / span)) - Math.atan2(0.259, 1.035 + gripOffset);
          const angle = ring * close - (1 - ring) * (1.7 - 0.86 * rise);
          const c = Math.cos(angle), h = Math.sin(angle);
          // The two blades lean forward together in the YZ plane.
          this.twistMatrix.set(
            0, -side * c, -side * h, 0,
            side * 0.28, -0.96 * h, 0.96 * c, 0,
            -side * 0.96, -0.28 * h, 0.28 * c, 0,
            0, 0, 0, 1,
          );
          if (rise < 1) this.twistMatrix.premultiply(this.bank.makeRotationY(side * 0.84 * (1 - rise)));
          this.rotation.slerp(this.twist.setFromRotationMatrix(this.twistMatrix), lift);
          this.point.addScaledVector(this.dir.copy(axis).applyQuaternion(this.rotation), gripOffset * scale);
          tool.matrixWorld.compose(this.point, this.rotation, this.pole.setScalar(scale));
        }
        // Aim the centre of the cutting face, not the grip, at the
        // projectile's launch point. Both props use the same local pivot.
        if (right && hurl > 0) {
          const target = this.dir.set(0, 2, 0.9).sub(this.point.setFromMatrixPosition(hand.matrixWorld));
          this.pole.set(0, 0.068, 0.599).applyQuaternion(this.rotation).normalize();
          this.twist.setFromUnitVectors(this.pole, target.normalize()).multiply(this.rotation);
          this.rotation.slerp(this.twist, hurl);
          this.point.add(
            this.dir
              .copy(axis)
              .applyQuaternion(this.rotation)
              .multiplyScalar(0.059 * k * 0.806),
          );
          tool.matrixWorld.compose(this.point, this.rotation, this.pole.setScalar(k * 0.806));
        }
        if (v.grounded && rig.king) this.clearEdge(tool, hand, rig.king.normal, k * 0.806);
        if (right && (a === 'throw' || (a === 'recover' && this.released && p < 0.71)))
          tool.matrixWorld.makeScale(0, 0, 0);
      }
      if (roar) rig.parts.hood.matrixWorld.multiply(this.twistMatrix.makeRotationX(-0.48 * roar));
    } else if (v.ninjaClass === 'bandit') {
      if (a === 'idle' || a === 'walk' || rig.ambushRise) {
        const grip = rig.ambushRise ? smoothstep(0, 0.46, v.animTime) : 1;
        this.hold(handR, sword, 0.72, -0.717, -0.418, 0.64, 0.56, grip);
      } else if (a === 'standUp' && p > 0.29) {
        // Take the flat before the seated pose lets go, then roll into guard.
        const grip = smoothstep(0.29, 0.38, p);
        const take = smoothstep(0.39, 0.93, p);
        this.hold(handR, sword, 0.645 + 0.075 * take, -0.717, -0.418 * take, 0.74 - 0.1 * take, 0.56 * take, grip);
      }
      (this.cleaver ??= new Cleaver()).pose(v, sword.matrixWorld, dt, time);
    } else if (a === 'levitate' || a === 'cast') {
      // New casts publish a phase clock, independent of velocity, bolt
      // count and even whether a slow display saw the start of the move.
      const phase = v.boss === 'shogun' ? v.castPhase : undefined;
      const t = v.castT ?? 0;
      if (rig.guard) {
        this.descending = phase ? phase === 'land' : a === 'cast' || (this.descending && v.telegraph !== 'fire');
        this.fireRecovery = this.descending;
      }
      const lowering = phase ? phase === 'land' : this.descending && a === 'levitate';
      let lift = 1;
      if (lowering) lift -= smoothstep(0, 1, phase ? t : p);
      else if (phase === 'rise') lift = smoothstep(0, 1, t);
      else if (!phase && a === 'levitate') lift = smoothstep(0, 0.68, p);
      const cast = phase ? t : rig.guard ? v.animTime / 0.39 : p;
      const releasing = phase ? phase === 'release' : a === 'cast';
      const release = lowering ? lift : releasing ? smoothstep(0, 0.41, cast) : 0;
      const recoil = lowering ? lift : releasing ? smoothstep(0.52, 1, cast) : 0;
      // Gather open palms for bolts. For a line, draw the blade down
      // the centre plane and hold it there through the floor warning.
      // For the fan, cross centre on the very first release tick.
      const fan = v.castPattern === 'fan';
      const armed = phase && (fan || v.castPattern === 'line');
      const draw = !armed || phase === 'rise' ? 0 : phase === 'charge' ? smoothstep(0, 0.58, t) : lowering ? lift : 1;
      const sweep =
        phase === 'charge' ? 0.5 * smoothstep(0.82, 1, t) : releasing ? 0.5 + 0.5 * smoothstep(0, 0.77, t) : 1;
      const cut = phase === 'charge' ? smoothstep(0.83, 1, t) : 1;
      const flare = lowering ? 0 : Math.sin(Math.PI * lift);
      // The back leg falls away from the leading knee. Sleeves describe a
      // wide circle, gather at eye level, then strike through the centre.
      for (const s of sides) {
        const hand = s < 0 ? handR : handL;
        this.point
          .set(
            s * (0.35 + 0.347 * flare - 0.169 * lift + 0.18 * recoil),
            1.04 + 0.516 * lift - 0.272 * release - 0.14 * recoil,
            0.23 + 0.223 * lift + 0.401 * release - (rig.guard ? 0.121 : 0.193) * recoil,
          )
          .multiplyScalar(k);
        if (draw) {
          if (fan) {
            if (s < 0) this.dir.set(-0.7 + 1.02 * sweep, 1.25, 0.39 + 0.31 * Math.sin(Math.PI * sweep));
            else this.dir.set(0.57, 1.17 + 0.31 * sweep, 0.41 - 0.69 * sweep);
          } else {
            this.dir.set(s * 0.065, 1.87 - 0.94 * cut, 0.41 + 0.22 * cut);
            if (s > 0) this.dir.y -= 0.094;
          }
          this.point.lerp(this.dir.multiplyScalar(k), draw);
        }
        contacts.solve(hand, this.point, false, this.pole.set(s, -1, -0.43));
        const ankle = (s < 0 ? footR : footL).parent!;
        this.point
          .set(s * 0.159, (s > 0 ? 0.46 : 0.184) * lift + 0.127, (s > 0 ? 0.068 : -0.32) * lift)
          .multiplyScalar(k);
        contacts.solve(
          ankle,
          this.point,
          false,
          this.pole.set(s * 0.33, 0, 1),
          this.rotation.setFromAxisAngle(this.dir.set(1, 0, 0), 2.04 + 0.76 * lift),
        );
      }
      if (draw) {
        const angle = fan ? (sweep - 0.5) * 2.61 : 1.27 - 2.12 * cut;
        const side = Math.sin(angle);
        this.hold(
          handR,
          sword,
          k * masterGripScale * draw,
          fan ? side : 0,
          fan ? 0.006 : side,
          Math.cos(angle),
          fan ? 1.57 : 0,
        );
      } else sword.matrixWorld.makeScale(0, 0, 0);
    } else if (v.boss === 'hollowRonin' && a !== 'dead' && a !== 'stagger') {
      // Portal *tell* (not vanish) winds the blade towards the target.
      // The swipe fires on attack tick zero, already in recovery time.
      // Sweep a bearing instead of lerping opposite direction vectors:
      // keep the blade outside the right sleeve, then in front of the haori.
      const portal = a === 'portal' && v.telegraph === 'leap';
      const load = preparing ? smoothstep(0, v.exposed ? 0.5 : 0.36, p) : portal ? smoothstep(0, 0.34, p) : 0;
      // Damage sweeps from the very first travel tick. Draw on the last
      // beat of the tell, not a fixed fraction of the distance travelled.
      const draw = portal ? smoothstep(0.53, 1, p) : preparing ? smoothstep(0.8, 1, p) : a === 'thrust' ? 1 : 0;
      if (a !== 'recover') {
        // A shuriken can interrupt either the hold or the draw. Preserve
        // the displayed coordinates as he dissolves, including the bearing.
        if (a === 'portal' && !portal) {
          const fade = 1 - smoothstep(0, 0.43, p);
          this.extended = Math.min(this.extended, fade);
          this.stowed = Math.min(this.stowed, fade);
          this.line = Math.min(this.line, fade);
        } else {
          this.extended = a === 'attack' ? 1 : draw;
          this.stowed = load * (1 - draw);
          this.line = portal ? 0 : draw;
        }
        this.follow = a === 'attack' ? smoothstep(0, 0.13, v.animTime) : 0;
      }
      const ronin = rig.ronin!;
      // Even the final fractional tick can hit. Fan out only once travel
      // has stopped; a dash cut short by a wall has less momentum to spend.
      const sweep = a === 'recover' ? smoothstep(0.25, 0.75, ronin.travel) * smoothstep(0, 0.16, p) : 0;
      const keep = a === 'recover' ? 1 - smoothstep(0.24, 0.83, p) : 1;
      const reach = this.extended * keep,
        through = (this.follow + sweep) * keep,
        stow = this.stowed * keep;
      const spent = ronin.spent * through;
      const open = ronin.open;
      const seat = smoothstep(0.32, 1, stow);
      ronin.sheathed = stow;
      const line = this.line * (1 - sweep) * keep;
      const angle = -0.93 + 2.71 * stow + 1.18 * reach + 0.91 * through - 0.65 * open - 0.171 * line;
      const lift = -0.435 - 0.19 * stow + 0.456 * reach - 0.17 * through - 0.235 * spent + 0.17 * open;
      this.point.set(
        -0.435 + 0.33 * stow + 0.245 * reach + 0.28 * through - 0.21 * open,
        0.536 + 0.065 * stow + 0.34 * reach - 0.095 * through - 0.127 * spent + 0.165 * open,
        0.449 + 0.2 * stow + 0.234 * reach - 0.102 * through - 0.32 * open,
      );
      // Bend the elbow, not the blade. At this bearing the full katana
      // projects 1.012 m from the wrist; seat its tip at chest height just
      // inside the iai capsule's 0.60 m lead + 0.90 m radius.
      this.point.lerp(this.dir.set(-0.19, 1.105, 0.487), line);
      if (seat > 0) {
        // Place the guard just in front of the last wrap, allowing the
        // thickness of the tsuba and the grip-to-wrist offset in hold().
        this.pole.set(0.224, 0.015, 0.398).applyMatrix4(rig.parts.hips.matrixWorld);
        this.pole.addScaledVector(this.dir.set(Math.sin(1.78), -0.625, Math.cos(1.78)).normalize(), -0.225 * k * 0.981);
        this.point.lerp(this.pole, seat);
      }
      contacts.solve(handR, this.point, false, this.pole.set(-1, -0.54, -0.46));
      this.hold(handR, sword, k * 0.981, Math.sin(angle), lift, Math.cos(angle), 0.32 - 1.71 * reach);
      // Seat the left wrist at the saya's last wrap until the draw;
      // the elbow sweeps behind as the right wrist crosses centre.
      this.point.set(0.224, 0.015, 0.398).applyMatrix4(rig.parts.hips.matrixWorld);
      this.point.lerp(this.dir.set(0.252, 0.65, 0.179), 1 - stow);
      this.point.x += 0.18 * reach + 0.66 * open + 0.39 * spent;
      this.point.y += 0.19 * reach - 0.19 * spent + 0.42 * open;
      this.point.z -= 0.45 * reach + 0.19 * open;
      contacts.solve(handL, this.point, false, this.pole.set(1, -0.13, -0.86));
    } else if (
      v.boss === 'shogun' &&
      !rig.guard?.guarding &&
      (a === 'rush' ||
        a === 'windup' ||
        a === 'attack' ||
        a === 'shadowStep' ||
        a === 'portal' ||
        a === 'recover' ||
        a === 'dodge')
    ) {
      // The swipe is tick zero. Turn the blade out to parry between cuts,
      // returning through the centre line for each contact.
      let arc = 0,
        raise = 0,
        reach = 0;
      // Only the palm-to-grip offset scales with his hand, not the steel.
      const span = k * (masterBlade / size + gripOffset * masterGripScale);
      let lift = 0,
        wristHeight = 0;
      if (this.rising) {
        // Cut up from the low outside guard, meeting the airborne swipe
        // above the kabuto. Carry the point through the short attack tail.
        // Lead the edge with the wrist through the full tell, rather than
        // punching the arm upwards in the last few ticks of blade rotation.
        const rise = a === 'windup' ? p : 1;
        lift = smoothstep(0.43, 1, rise);
        const follow = a === 'attack' ? smoothstep(0, 0.12, v.animTime) : 0;
        const pitch = -0.31 + 1.42 * lift + 0.22 * follow;
        if (size > 1) {
          // Bring the wrist to the unscaled strike, then lower it on exit.
          const contact = (liftHeight - span * Math.sin(1.11 + 0.22 * follow)) / k;
          wristHeight = 1.07 + (contact - 1.07) * rise - 0.035 * smoothstep(0.5, 1, follow);
        } else wristHeight = 1.07 + 0.631 * rise;
        arc = -1.08 + 1.27 * lift + 0.38 * follow;
        raise = Math.tan(pitch);
        reach = lift;
      } else if (preparing) {
        // Travel and damage start on the same tick. Present the point
        // before launch, not partway through the dash.
        const draw = smoothstep(0.48, 0.94, p);
        arc = -1.51 + 1.66 * draw;
        reach = 1.6 * draw - 0.6;
        raise = -0.34 + 0.27 * draw;
      } else if (a === 'windup') {
        reach = smoothstep(0.61, 1, p);
        arc = -1.08 * (1 - reach);
        raise = -0.14 + 0.83 * Math.sin(Math.PI * p);
      } else if (a === 'rush') {
        // A single long passing stride through the burst: the lead leg
        // tucks as the trailing boot kicks back, then opens for landing.
        const stride = Math.sin(Math.PI * p);
        for (const s of sides) {
          const ankle = (s < 0 ? footR : footL).parent!;
          this.point
            .set(
              s * 0.166,
              // A body can halt him mid-stride. Keep the leading heel
              // low enough to catch his weight by the fifth planted tick.
              0.127 + stride * (s < 0 ? (twoHanded ? 0.06 : 0.148) : 0.253),
              s < 0 ? (twoHanded ? 0.1 + 0.14 * stride : 0.045 + 0.246 * stride) : -0.07 - 0.331 * stride,
            )
            .multiplyScalar(k);
          this.rotation.setFromAxisAngle(this.dir.set(1, 0, 0), 2.106 + (s < 0 ? -0.32 : 0.7) * stride);
          if (twoHanded) rig.guard?.takeoff(s, this.point, this.rotation);
          contacts.solve(ankle, this.point, false, this.pole.set(s * 0.2, 0, 1), this.rotation);
        }
        if (twoHanded) return;
        arc = 0.15;
        reach = 1;
        raise = -0.07 + 0.045 * stride;
      } else if (a === 'attack') {
        const side = v.comboIndex === 1 ? -1 : 1;
        // The chain keeps one animTime across all cuts, but progress
        // restarts on each swipe (and again partway into the follow-through).
        const through =
          v.telegraph === 'slash'
            ? Math.sin(Math.PI * p)
            : v.comboIndex === 2
              ? smoothstep(0, 0.92, p)
              : smoothstep(0, 0.125, v.animTime);
        arc = side * 0.98 * through;
        raise = -0.14 + side * 0.33 * through;
        reach = 1 - 0.57 * through;
      } else if (a === 'shadowStep' || a === 'portal') {
        const opening = v.telegraph === 'leap' ? smoothstep(0.49, 1, p) : 0;
        arc = -1.14 * (1 - opening);
        raise = 0.47 - 0.61 * opening;
        reach = opening;
      } else {
        arc = a === 'dodge' ? -0.92 : -0.11;
        raise = -0.18 + 0.34 * smoothstep(0, 0.93, p);
      }
      const thrust = a === 'rush' || preparing ? this.rushArm : 0;
      const wrist = this.point
        .set(
          -0.21 + 0.083 * arc + 0.18 * this.extension,
          this.rising ? wristHeight : 1.03 + 0.141 * reach + 0.15 * raise,
          0.252 + 0.21 * reach - 0.14 * lift + 0.43 * this.extension,
        )
        .multiplyScalar(k);
      if (thrust) {
        // Work backwards from the foremost point of the rush capsule.
        const forward = Math.sqrt(span * span - 0.16 ** 2 - 0.18 ** 2);
        wrist.z += (rushFront - forward - wrist.z) * thrust;
        wrist.x += (-0.16 - wrist.x) * thrust;
        wrist.y += (bladeChest + 0.18 - wrist.y) * thrust;
        arc += (Math.atan2(0.16, forward) - 0.15) * thrust;
      }
      contacts.solve(handR, wrist, false, this.pole.set(-1, -0.49, -0.25));
      if (thrust) {
        const palm = this.dir.setFromMatrixPosition(handR.matrixWorld);
        handR.matrixWorld.setPosition(palm.lerp(wrist, thrust));
      }
      contacts.solve(
        handL,
        this.point.set(0.25 + 0.084 * reach, 0.94 + 0.09 * reach, 0.12 - 0.27 * reach).multiplyScalar(k),
        false,
        this.pole.set(1, -0.38, -0.33),
      );
      if (a !== 'recover') this.fireRecovery = false;
      const steel = this.fireRecovery ? smoothstep(0, 0.24, p) : 1;
      raise += 0.13 * this.extension;
      if (size > 1 && (this.rising ? a === 'attack' : reach > 0)) {
        // Aim from the actual IK wrist. Meet the rush and cut plane before
        // impact, but let the upward stroke fall away on its own recovery.
        const dy = (this.rising ? liftHeight : bladeChest) - handR.matrixWorld.elements[13];
        if (Math.abs(dy) < span) {
          const slope = dy / Math.sqrt(span * span - dy * dy);
          if (this.rising) raise = Math.min(raise, slope);
          else raise += (slope - raise) * smoothstep(0, 0.75, reach);
        }
      }
      this.hold(handR, sword, k * masterGripScale * steel, Math.sin(arc), raise, Math.cos(arc), 0.22 + 0.43 * arc);
    } else if (a === 'rush' || preparing || a === 'shadowStep' || a === 'portal') {
      const shadow = a === 'shadowStep' || a === 'portal';
      const plant = a === 'rush' ? (v.plantAt ?? 0) : 0;
      const draw = preparing || a === 'portal' ? 0 : smoothstep(0.04, 0.55, (p - plant) / Math.max(0.001, 1 - plant));
      const side = 1 - 2 * draw;
      contacts.solve(
        handR,
        this.point
          .set(0.163 * side - 0.141, 0.849 + 0.243 * draw, 0.263 + 0.33 * Math.sin(draw * Math.PI))
          .multiplyScalar(k),
        false,
        this.pole.set(-0.87, -0.23, -0.3),
      );
      contacts.solve(
        handL,
        this.point.set(0.254 + 0.144 * draw, 0.976 + 0.291 * draw, 0.1 - 0.565 * draw).multiplyScalar(k),
        false,
        this.pole.set(1, -0.18, -0.4),
      );
      this.hold(
        handR,
        sword,
        k * (rig.guard ? 0.533 : 0.952),
        -0.25 - 0.76 * Math.sin(Math.PI * draw),
        shadow ? 0.63 : -0.19 + 0.3 * draw,
        -0.86 + 1.99 * draw,
        0.83,
      );
    } else if (rig.guard && a === 'windup' && v.telegraph === 'slam') {
      // Two-handed overhead kamae. Hold the edge still above the crown
      // through the last quarter of the tell instead of jumping early.
      const lift = smoothstep(0.03, 0.72, p);
      contacts.solve(
        handR,
        this.point.set(-0.165 + 0.11 * lift, 1.075 + 0.54 * lift, 0.267 - 0.04 * lift).multiplyScalar(k),
        false,
        this.pole.set(-1, -0.23, -0.24),
      );
      contacts.solve(
        handL,
        this.point.set(0.165 - 0.11 * lift, 1.04 + 0.49 * lift, 0.255 - 0.04 * lift).multiplyScalar(k),
        false,
        this.pole.set(1, -0.23, -0.24),
      );
      this.hold(handR, sword, 0.55 * k, -0.12 + 0.12 * lift, 0.25 + 0.73 * lift, 0.95 - 1.18 * lift);
    } else if (rig.guard?.guarding) {
      const { turn, breath, lateral, forward, cloth, weight, salute, ready, drawBack, intent, launch, broken } =
        rig.guard;
      // Guard the line with the point, not a pendulum tied to footfall.
      // Turn the free palm out for balance and trail the grip into a cut.
      const carry = ready * (1 - salute);
      const lift = Math.sin(Math.PI * salute);
      const h = 1.133 + 0.004 * breath - 0.88 * shorter;
      contacts.solve(
        handL,
        this.point
          .set(
            0.265 - 0.222 * salute + 0.057 * carry,
            0.928 + salute * (h - 0.862) + 0.115 * lift + carry * (0.094 - 0.059 * drawBack),
            0.114 + (0.258 - 0.43 * shorter) * salute - carry * (0.154 + 0.126 * forward + 0.082 * weight),
          )
          .multiplyScalar(k),
        false,
        this.pole.set(1, -0.32, -0.34),
      );
      contacts.solve(
        handR,
        this.point
          .set(
            -0.22 + 0.045 * turn - 0.024 * weight + 0.197 * salute - carry * (0.048 - 0.056 * drawBack),
            1.033 +
              0.018 * breath -
              0.031 * forward +
              (0.1 - 0.014 * breath - shorter) * salute +
              0.14 * lift -
              carry * (0.119 - 0.067 * intent) -
              0.28 * broken,
            0.248 +
              0.021 * forward +
              0.025 * weight +
              (0.114 - 0.43 * shorter) * salute +
              carry * (0.083 - 0.108 * drawBack + 0.112 * intent),
          )
          .multiplyScalar(k),
        false,
        this.pole.set(-0.93, -0.72, -0.3),
      );
      this.hold(
        handR,
        sword,
        k * 0.552,
        (-0.091 + turn * 0.66 - 0.042 * lateral - 0.039 * weight) * (1 - salute) +
          carry * (-0.42 + 0.53 * drawBack + 0.31 * intent),
        (0.162 + 0.057 * breath - 0.072 * forward + 0.098 * cloth + 0.023 * weight) * (1 - salute) -
          salute -
          carry * (0.313 + 0.11 * drawBack - 0.22 * intent) -
          0.34 * broken,
        1 - salute - carry * (0.32 + 0.71 * launch),
        0.22 * (1 - salute) + Math.PI * 0.5 * salute,
      );
    } else if (a === 'idle') {
      // A narrow, low guard, with a hand at the hip instead of a roar.
      const ronin = v.boss === 'hollowRonin';
      contacts.solve(
        handR,
        this.point.set(-0.319, 1.01, 0.207).multiplyScalar(k),
        false,
        this.pole.set(-1, -0.5, -0.4),
      );
      this.hold(handR, sword, k * (ronin ? 0.93 : 0.552), ronin ? -0.88 : -0.45, ronin ? -0.64 : -0.48, 0.88, 0.38);
    }
  }
}
