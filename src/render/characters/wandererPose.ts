import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import { smoothstep } from '../../core/math';
import type { Contacts } from './contacts';
import type { Rig } from './pose';
import { WandererSteps } from './wandererSteps';
import { katanaPitch, katanaPointY, katanaPointZ } from './dimensions';
import { WandererSlide } from './wandererSlide';

const up = new T.Vector3(0, 1, 0),
  xAxis = new T.Vector3(1, 0, 0);
const reach = 0.94;
const pointAxis = new T.Vector3(0, katanaPointY, katanaPointZ).normalize();

// Mechanics also carries 'planted' through open cuts and the draw slash.
// It changes the guard, never the attack itself.
const braced = (v: CharacterView) => v.stance === 'planted' && v.guard === 'deflect';

// The travelling strike is actor motion, not the root motion of Sword_Dash.
// Keep both sandals on the slide plane and solve to the hilt, not vice versa.
export class Wanderer {
  private goal = new T.Vector3();
  private pole = new T.Vector3();
  private left = new T.Vector3();
  private right = new T.Vector3();
  private axis = new T.Vector3();
  private rot = new T.Quaternion();
  private pitch = new T.Quaternion();
  private turn = new T.Matrix4();

  readonly parry = new T.Vector3();
  private readonly catchFrom = new T.Vector3();
  private seq = -1;
  private age = 0;
  private yieldWeight = 1;
  private chase = false;
  private brakeHold = 0;
  private readonly pelvisRest = new T.Quaternion();
  private readonly spineRest = new T.Quaternion();
  private readonly hipsTurn = new T.Quaternion();

  // A second blow can interrupt the return or even the first catch. Start
  // from that deflection rather than restarting the guard clip at zero.
  private deflect(v: CharacterView & { parry?: { side: 'left' | 'right' | 'high'; seq: number } }, dt: number) {
    const hit = v.parry;
    if (!hit || v.guardBroken || v.anim === 'stagger') {
      this.seq = -1;
      this.parry.setScalar(0);
      return;
    }
    if (hit.seq !== this.seq) {
      this.catchFrom.copy(this.parry);
      this.seq = hit.seq;
      this.age = 0;
    } else this.age += dt;
    const t = smoothstep(0, 0.081, this.age);
    const side = hit.side === 'left' ? 1 : hit.side === 'right' ? -1 : 0;
    this.parry.set(side, side ? 0 : 1, 1).lerp(this.catchFrom, 1 - t)
      .multiplyScalar(1 - smoothstep(0.093, 0.24, this.age));
  }

  private slide?: WandererSlide;
  private strideBlend = 1;
  readonly steps = new WandererSteps();
  private readonly lastPos = new T.Vector3();
  private lastTime?: number;
  discontinuous = false;

  private striding(v: CharacterView) {
    if (v.anim === 'sprint' || v.anim === 'skid') return true;
    return (v.awareness === 'alert' || v.guard === 'deflect') &&
      (v.anim === 'idle' || v.anim === 'walk' || v.anim === 'run' || v.anim === 'recoil');
  }

  planted(v: CharacterView) {
    return this.striding(v) || v.footwork === 'backstep' || v.footwork === 'hop' || braced(v);
  }

  clip(v: CharacterView) {
    const a = v.anim;
    if (a === 'windup' && v.telegraph === 'throw') return 'OverhandThrow';
    if (this.striding(v)) return 'Idle_Loop';
    if (a === 'windup' || a === 'rush' || a === 'recover' || a === 'attack' || a === 'recoil' || a === 'alerted')
      return 'Idle_Loop';
    if (a === 'stagger') return 'Hit_Chest';
  }

  pose(v: CharacterView, r: Rig, contacts: Contacts, dt: number, time?: number) {
    this.discontinuous = dt > 0.15 || this.lastPos.distanceToSquared(v.pos) > 0.62 ** 2 ||
      (time !== undefined && this.lastTime !== undefined && (time < this.lastTime || time - this.lastTime > 0.15));
    this.lastPos.copy(v.pos);
    this.lastTime = time;
    if (this.discontinuous) {
      this.seq = -1;
      this.parry.setScalar(0);
      this.steps.reset();
    }
    this.deflect(v, dt);
    const settle = v.anim === 'windup' && v.telegraph === 'rush';
    const chasing = v.anim === 'sprint' || v.anim === 'skid';
    // The decision after braking can leave one neutral tick before drawTell.
    // Hold the planted pose there, not a drawn guard and a new walking step.
    const holdPlant = v.anim === 'idle' && v.grounded && !v.footwork && !braced(v) &&
      !this.discontinuous && this.brakeHold > 0;
    this.brakeHold = v.anim === 'skid' ? 0.04 : holdPlant ? this.brakeHold - dt : 0;
    this.chase = chasing || holdPlant || (settle && !this.discontinuous && this.chase);
    const brake = v.anim === 'skid' ? smoothstep(0, 1, v.animProgress) : 0;
    const sprint = chasing ? 1 - brake : 0;
    const s = (v as { winterEntranceS?: number }).winterEntranceS;
    const slide = s !== undefined && s >= 0 && s < 1.15 && v.anim === 'idle' && v.grounded &&
      (v.gardenLeader === 'winter' || v.gardenLeader === 'winterAsh')
      ? (this.slide ??= new WandererSlide()).sample(s, v.gardenLeader === 'winterAsh') : undefined;
    const walk = !slide && !holdPlant && this.striding(v) && v.grounded && v.footwork !== 'hop' && !(braced(v) && v.footwork === 'backstep');
    if (walk) this.steps.update(v, dt, braced(v), sprint);
    else this.steps.reset();
    // Let the stride find its world-space anchors while the wide slide stance
    // gives way. The entrance clock can stay pinned at 1.15 or disappear.
    if (slide) this.strideBlend = 0;
    else if (this.strideBlend < 1)
      this.strideBlend = walk && !chasing && !this.discontinuous ? Math.min(1, this.strideBlend + dt / 0.25) : 1;
    const stride = smoothstep(0, 1, this.strideBlend);
    // A stationary catch gives ground on one foot. In retreat the stride
    // already does that: adding a second step drags the support sandal.
    const yieldTarget = walk && (this.steps.lift > 0.001 || v.vel.x*v.vel.x + v.vel.z*v.vel.z > 0.01) ? 0 : 1;
    if (!this.parry.z) this.yieldWeight = yieldTarget;
    else this.yieldWeight += (yieldTarget - this.yieldWeight) * Math.min(1, dt * 20);
    const { x: side, y: high, z: catchWeight } = this.parry;
    const moving = this.steps.moving * (1 - brake) * stride;
    const sway = this.steps.sway * (1 - brake) * stride;
    const a = v.anim,
      p = v.animProgress;
    const { hood, arrow, bow, sword, armL, armR, handL, handR, hips } = r.parts;
    const steel = sword.matrixWorld,
      handle = arrow.matrixWorld,
      saya = bow.matrixWorld;
    r.drawn = false;
    if (
      a === 'finished' ||
      a === 'assassinated' ||
      a === 'dead' ||
      a === 'getUp' ||
      a === 'knockdown' ||
      a === 'launched'
    ) {
      handle.makeScale(0, 0, 0);
      saya.makeScale(0, 0, 0);
      steel.makeScale(0, 0, 0);
      return;
    }
    const close = a === 'windup' && v.telegraph === 'slash';
    const throwing = a === 'throw' || (a === 'windup' && v.telegraph === 'throw');
    const brace = braced(v);
    const step = v.footworkT ?? 0;
    const hop = v.footwork === 'hop';
    // The 0.25 s skid catches the blow early, then digs in. Position and
    // the separate retreat leap's height are entirely actor motion.
    const back = v.footwork !== 'backstep' ? 0 : brace
      ? smoothstep(0, 0.24, step) * (1 - smoothstep(0.24, 1, step))
      : Math.sin(Math.PI * step);
    const recoil = a === 'recoil' && this.seq < 0 ? 1 - smoothstep(0.05, 1, p) : 0;
    const guard = v.guard === 'deflect' || a === 'recoil' || this.seq >= 0;
    const stagger = a === 'stagger' ? 1 - smoothstep(0.5, 1, p) : 0;
    const open = a === 'recover' ? 1 - smoothstep(0.48, 1, p) : 0;
    const lock = (v as CharacterView & { commitAt?: number }).commitAt ?? 0.61;
    const load = settle ? (v.telegraphCommitted ? 1 : smoothstep(0.09, Math.max(0.1, lock), p)) : 0;
    // Reconstruct the draw entirely from the view, including the first frame
    // after a character enters the camera mid-recovery.
    const travel = a === 'rush' ? p : a === 'recover' ? 1 : 0;
    const pass = a === 'rush' ? 1 : open;
    const draw = smoothstep(0, 0.25, travel);
    const wind = load + pass * (1 - draw);
    const low = pass + load;
    const cut = a === 'attack' ? (v.attackPhase === 'recovery' ? 1 : smoothstep(0, 0.67, p)) : 0;
    const hold = a === 'attack' && v.attackPhase === 'recovery' ? 1 - smoothstep(0.23, 1, p) : 1;
    const slash = close ? smoothstep(0, 0.6, p) : a === 'attack' ? hold : 0;
    const drive = Math.sin(Math.PI * cut) * slash;
    const loadGuard = guard && close ? slash : 0;
    const press = brace ? 1 - 0.52 * loadGuard : 0;
    const lean = 0.51 * sprint - 0.12 * Math.sin(Math.PI * brake) + 0.22 * low + 0.26 * wind +
      0.16 * open + 0.085 * slash - 0.14 * stagger + press * (0.29 - 0.17 * back);
    const ready = this.planted(v) || a === 'recoil' || settle || close || a === 'attack' || a === 'recover';
    if (hop || (v.grounded && (ready || low || slash || stagger))) {
      const spread = ready ? (1 - low) * (1 - slash) : 0;
      const tuck = hop ? Math.sin(Math.PI * step) * (a === 'jump' ? 1 : 0.43) : 0;
      r.scene.position.x += 0.16 * sway;
      // Only the airborne chase rises and falls. In guard the knees absorb
      // the stride and the hat travels at a steady height.
      r.scene.position.y += (0.23 * Math.abs(sway) - 0.026) * sprint - 0.064 * moving;
      r.scene.position.y += 0.067 * high - 0.128 * wind;
      r.scene.position.x += 0.102 * side;
      r.scene.position.y -= 0.205 * low + 0.101 * slash + 0.08 * stagger + 0.089 * back + 0.074 * spread + 0.166 * press;
      r.scene.position.z += 0.11 * drive + 0.084 * pass * draw - 0.07 * back - 0.94 * lean + 0.18 * wind;
      r.scene.rotateX(lean);
      r.scene.rotateY(0.67 * side - 0.36 * high - 0.43 * pass * draw + 0.29 * slash * (1 - 2 * cut));
      r.scene.updateMatrixWorld(true);
      slide?.sink(r);
      // Remove the idle clip's diagonal even mid-breath. The chest normal
      // and leading sandal now point down the exact line supplied by yaw.
      if (wind) {
        this.axis.setFromMatrixPosition(r.parts.upperL.matrixWorld)
          .sub(this.goal.setFromMatrixPosition(r.parts.upperR.matrixWorld));
        r.scene.rotateOnWorldAxis(up, wind * Math.atan2(this.axis.z, this.axis.x));
        r.scene.updateMatrixWorld(true);
      }
      // Turn the UAL pelvis under a counter-rotated spine. Restore both
      // local rotations after posing: the next animation sample is absolute.
      const bearing = stride * (this.steps.heading * (1 - brake) + (walk && !chasing ? this.steps.hipLead(v) : 0));
      const pelvis = hips.parent!, spine = r.parts.chest.parent!;
      if (bearing) {
        this.pelvisRest.copy(pelvis.quaternion);
        this.spineRest.copy(spine.quaternion);
        pelvis.getWorldQuaternion(this.rot).invert();
        this.hipsTurn.setFromAxisAngle(this.axis.copy(up).applyQuaternion(this.rot), bearing);
        pelvis.quaternion.multiply(this.hipsTurn);
        spine.quaternion.premultiply(this.hipsTurn.invert());
        pelvis.updateMatrixWorld(true);
      }
      for (let i = 0; i < 2; i++) {
        const s = i ? 1 : -1,
          ankle = (i ? r.parts.footL : r.parts.footR).parent!;
        this.goal.set(
          s * (0.19 + 0.121 * low + 0.066 * slash + 0.121 * spread + 0.155 * press - 0.11 * tuck),
          0.105 + (i ? 0.19 : 0.38) * tuck,
          -s * (0.1 + 0.214 * low + 0.1 * slash + 0.088 * back + 0.135 * press) - 0.25 * tuck + (i ? -0.115 : 0.298) * wind,
        );
        let yaw = 0.4 * s * (i ? 1 : 1 - wind);
        if (walk) {
          this.axis.copy(this.goal);
          const stepYaw = this.steps.ankle(i, v, this.goal);
          // Catch the weight on the forward foot, then bring the back foot
          // into exactly the starting stance of the sheathed draw.
          const plant = stride < 1 ? 1 - stride : smoothstep(i ? 0.42 : 0.18, i ? 1 : 0.79, brake);
          this.goal.lerp(this.axis, plant);
          yaw = stepYaw + plant * (yaw - stepYaw);
        }
        const yieldFoot = this.yieldWeight * (Math.max(0, s * side) + (i ? high : 0));
        this.goal.z -= 0.187 * yieldFoot;
        this.goal.y += 0.063 * Math.sin(yieldFoot * Math.PI);
        this.pole.set(s * (1.11 - 0.91 * moving), 0.1, 1).applyAxisAngle(up, bearing);
        if (slide) yaw = slide.legs(i, this.goal, this.pole, yaw);
        this.rot.setFromAxisAngle(up, yaw + 0.28 * s * yieldFoot).multiply(this.pitch.setFromAxisAngle(xAxis, 2.106));
        contacts.solve(ankle, this.goal, true, this.pole, this.rot);
      }
      if (bearing) {
        pelvis.quaternion.copy(this.pelvisRest);
        spine.quaternion.copy(this.spineRest);
      }
      // The belt stays put while the loose lower panel streams aft.
      if (sprint) hips.matrixWorld.multiply(this.turn.makeShear(0, 0, 0, 0.79 * sprint, 0, 0));
    }
    const hat = hood.matrixWorld;
    if (!throwing && a !== 'hurt') {
      this.goal.setFromMatrixPosition(hat);
      hat
        .makeRotationZ(0.139 + 0.072 * wind - 0.211 * stagger - 0.17 * sway)
        .multiply(this.turn.makeRotationX(0.111 + 0.37 * sprint + 0.34 * wind + 0.153 * open - 0.25 * stagger))
        .scale(this.axis.setScalar(0.442))
        .setPosition(this.goal);
    }
    slide?.dress(r);
    const waist = hips.matrixWorld.elements[13];
    // Left fist on the mouth of the saya. Measure the final fist after IK,
    // including any reach clamp on the underlying throw or walk clip.
    // Bring the mouth of the sheath across the belt as he runs. Otherwise
    // the right wrist hits its reach limit when he rocks back to brake.
    const carry = this.chase ? 1 - wind : 0;
    this.goal.set(
      0.304 + 0.083 * pass * draw + 0.223 * wind - 0.102 * carry,
      waist + 0.088 + 0.049 * low + 0.054 * carry,
      0.119 - 0.012 * wind - 0.124 * pass * draw - 0.025 * carry,
    );
    if (brace) this.left.copy(this.goal); // The belt holds the saya while both hands are on the sword.
    else {
      slide?.skim(this.goal);
      contacts.solve(handL, this.goal, false, this.pole.set(0.91, -0.38, -1));
      this.left.set(0, 0.359, 0).applyMatrix4(armL.matrixWorld);
    }
    slide?.belt(this.left, waist);
    saya
      .makeRotationY(2.61 - 0.36 * low + 0.17 * wind - 0.23 * pass * draw)
      .multiply(this.turn.makeRotationX(0.234 - 0.60 * wind + 0.122 * pass * draw));
    this.axis.setFromMatrixColumn(saya, 2);
    this.left.addScaledVector(this.axis, -0.234 * reach);
    saya.scale(this.goal.setScalar(reach)).setPosition(this.left);
    const quiet = v.awareness === 'unaware' && !guard && (a === 'idle' || a === 'walk' || a === 'suspicious');
    const sheath = throwing || quiet || this.chase ? 1 : settle ? smoothstep(0, 0.18, p) : pass * (1 - draw);
    // Draw a hand's breadth of steel. Only the exposed part is rendered;
    // keep its width and the guard's position as the edge leaves the throat.
    const reveal = 0.28 * wind * sheath;
    this.left.addScaledVector(this.axis, -reveal * reach);
    if (!quiet && !throwing && a !== 'hurt') {
      this.goal.set(-0.393 - 0.133 * stagger, waist + 0.09 + 0.35 * stagger, 0.272 - 0.54 * stagger);
      if (guard) {
        if (brace) this.goal.set(-0.061, waist + 0.236 + 0.09 * back, 0.499 - 0.122 * back - 0.08 * recoil);
        else this.goal.set(-0.21, waist + 0.19 + 0.062 * recoil, 0.386 - 0.127 * recoil);
        if (loadGuard) this.goal.lerp(this.right.set(0.136, waist + 0.31, 0.362), loadGuard);
        this.goal.x += 0.51 * side - 0.106 * high;
        this.goal.y += 0.062 * catchWeight + 0.792 * high;
        this.goal.z += 0.07 * catchWeight - 0.128 * high;
      } else if (slash)
        this.goal.lerp(
          this.right.set(0.176 - 0.667 * cut, waist + 0.25 + 0.049 * (1 - cut), 0.299 + 0.307 * drive),
          slash,
        );
      else if (pass) this.goal.lerp(this.right.set(-0.527, waist + 0.193 - 0.109 * open, 0.248 - 0.09 * open), pass);
      slide?.grip(this.goal);
      this.goal.lerp(this.left, sheath);
      contacts.solve(handR, this.goal, false, this.pole.set(-1, -0.51, -0.51));
    }
    this.right.set(0, 0.359, 0).applyMatrix4(armR.matrixWorld);
    let bearing = -0.91 - 0.37 * stagger,
      pitch = 0.46 - 0.25 * stagger;
    if (guard) {
      bearing = brace ? -1.038 + 0.21 * back : 0.888 + 0.2 * recoil;
      pitch = brace ? -0.183 - 0.22 * back - 0.31 * recoil : -0.88 - 0.19 * recoil;
      // Chamber the counter in front instead of exposing the flank.
      bearing += (1.12 - bearing) * loadGuard;
      pitch += (-0.3 - pitch) * loadGuard;
      bearing += 1.41 * side + 1.42 * high - bearing * catchWeight;
      pitch += -0.21 * catchWeight - 0.025 * high - pitch * catchWeight;
    } else if (slash) {
      bearing += (2.08 - 2.69 * cut) * slash;
      pitch -= slash * (0.48 - 0.32 * cut);
    } else if (pass) {
      bearing += pass * (1.82 - 2.38 * smoothstep(0.08, 0.53, travel));
      pitch -= pass * (0.54 - 0.22 * open);
    }
    if (slide) slide.sweep(handle, bearing, pitch);
    else handle.makeRotationY(bearing).multiply(this.turn.makeRotationX(pitch));
    handle.scale(this.goal.setScalar(reach)).setPosition(this.right);
    if (brace) {
      // Back fist goes just inside the pommel, after the lead arm's reach clamp.
      this.goal.set(0, 0, -0.157).applyMatrix4(handle);
      contacts.solve(handL, this.goal, false, this.pole.set(1, -0.38, -0.6));
    }
    if (sheath === 1) handle.copy(saya).setPosition(this.left);
    else if (sheath > 0) {
      this.rot.setFromRotationMatrix(this.turn.extractRotation(handle));
      this.rot.slerp(this.pitch.setFromRotationMatrix(this.turn.extractRotation(saya)), sheath);
      handle.compose(this.right.lerp(this.left, sheath), this.rot, this.goal.setScalar(reach));
    }
    // Both cuts travel to the swordsman's left. Turn the flat out of
    // the way while drawing, pivoting about the grip-to-point line so
    // the tip keeps its authored reach and the saya still fits at rest.
    // A guarded counter chambers during the tell too. Finish the turn
    // before guard drops; the first active sample must not add 90°.
    const roll = (slide ? slide.low : guard ? loadGuard : slash || pass) * (1 - sheath);
    if (roll) {
      handle.multiply(this.turn.makeRotationX(katanaPitch * roll));
      handle.multiply(this.turn.makeRotationAxis(pointAxis, roll * Math.PI / 2));
    }
    r.drawn = sheath < 1;
    steel.copy(handle);
    if (sheath > 0) {
      const length = 1 - sheath + reveal;
      steel.multiply(this.turn.makeTranslation(0, 0, 0.155 * (1 - length)))
        .scale(this.axis.set(length ? 1 : 0, length ? 1 : 0, length));
    }
  }
}
