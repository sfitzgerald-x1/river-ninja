import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import { smoothstep } from '../../core/math';
import type { Contacts } from './contacts';
import type { Rig } from './pose';

const up = new T.Vector3(0, 1, 0),
  xAxis = new T.Vector3(1, 0, 0);
const reach = 0.94;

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

  planted(v: CharacterView) {
    return v.footwork === 'backstep' || (v.anim === 'idle' && v.awareness === 'alert') || braced(v);
  }

  clip(v: CharacterView) {
    const a = v.anim;
    if (a === 'windup' && v.telegraph === 'throw') return 'OverhandThrow';
    if (a === 'windup' || a === 'rush' || a === 'recover' || a === 'attack' || a === 'recoil' || a === 'alerted')
      return 'Idle_Loop';
    if (a === 'stagger') return 'Hit_Chest';
  }

  pose(v: CharacterView, r: Rig, contacts: Contacts) {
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
    const settle = a === 'windup' && v.telegraph === 'rush';
    const close = a === 'windup' && v.telegraph === 'slash';
    const throwing = a === 'throw' || (a === 'windup' && v.telegraph === 'throw');
    const brace = braced(v);
    const step = v.footworkT ?? 0;
    const hop = a === 'jump' && v.footwork === 'hop';
    // The 0.25 s skid catches the blow early, then digs in. Position and
    // the separate retreat leap's height are entirely actor motion.
    const back = v.footwork !== 'backstep' ? 0 : brace
      ? smoothstep(0, 0.24, step) * (1 - smoothstep(0.24, 1, step))
      : Math.sin(Math.PI * step);
    const recoil = a === 'recoil' ? 1 - smoothstep(0.05, 1, p) : 0;
    const guard = v.guard === 'deflect' || a === 'recoil';
    const stagger = a === 'stagger' ? 1 - smoothstep(0.5, 1, p) : 0;
    const open = a === 'recover' ? 1 - smoothstep(0.48, 1, p) : 0;
    const load = settle ? smoothstep(0, 0.63, p) : 0;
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
    const lean = 0.22 * low + 0.16 * open + 0.085 * slash - 0.14 * stagger + press * (0.29 - 0.17 * back);
    const ready = this.planted(v) || a === 'recoil' || settle || close || a === 'attack' || a === 'recover';
    if (hop || (v.grounded && (ready || low || slash || stagger))) {
      const spread = ready ? (1 - low) * (1 - slash) : 0;
      const walk = brace && a === 'walk' && !v.footwork;
      if (walk) {
        // Preserve the gait's lift and stride while widening his track.
        this.left.setFromMatrixPosition(r.parts.footL.parent!.matrixWorld);
        this.right.setFromMatrixPosition(r.parts.footR.parent!.matrixWorld);
      }
      const tuck = hop ? Math.sin(Math.PI * step) : 0;
      r.scene.position.y -= 0.205 * low + 0.101 * slash + 0.08 * stagger + 0.089 * back + 0.074 * spread + 0.166 * press;
      r.scene.position.z += 0.11 * drive + 0.084 * pass * draw - 0.07 * back - 0.94 * lean;
      r.scene.rotateX(lean);
      r.scene.rotateY(0.37 * wind - 0.43 * pass * draw + 0.29 * slash * (1 - 2 * cut));
      r.scene.updateMatrixWorld(true);
      for (let i = 0; i < 2; i++) {
        const s = i ? 1 : -1,
          ankle = (i ? r.parts.footL : r.parts.footR).parent!;
        this.rot.setFromAxisAngle(up, 0.4 * s).multiply(this.pitch.setFromAxisAngle(xAxis, 2.106));
        this.goal.set(
          s * (0.19 + 0.121 * low + 0.066 * slash + 0.121 * spread + 0.155 * press - 0.11 * tuck),
          0.105 + (i ? 0.19 : 0.38) * tuck,
          -s * (0.1 + 0.214 * low + 0.1 * slash + 0.088 * back + 0.135 * press) - 0.25 * tuck,
        );
        if (walk) {
          const foot = i ? this.left : this.right;
          this.goal.set(s * 0.34, Math.max(0.105, foot.y), foot.z);
        }
        contacts.solve(ankle, this.goal, true, this.pole.set(s * 1.11, 0.1, 1), this.rot);
      }
    }
    const hat = hood.matrixWorld;
    if (!throwing && a !== 'hurt') {
      this.goal.setFromMatrixPosition(hat);
      hat
        .makeRotationZ(0.139 + 0.072 * wind - 0.211 * stagger)
        .multiply(this.turn.makeRotationX(0.111 + 0.123 * wind + 0.153 * open - 0.25 * stagger))
        .scale(this.axis.setScalar(0.442))
        .setPosition(this.goal);
    }
    const waist = hips.matrixWorld.elements[13];
    // Left fist on the mouth of the saya. Measure the final fist after IK,
    // including any reach clamp on the underlying throw or walk clip.
    this.goal.set(0.304 + 0.083 * pass * draw, waist + 0.088 + 0.049 * low, 0.119 + 0.155 * wind - 0.124 * pass * draw);
    if (brace) this.left.copy(this.goal); // The belt holds the saya while both hands are on the sword.
    else {
      contacts.solve(handL, this.goal, false, this.pole.set(0.91, -0.38, -1));
      this.left.set(0, 0.359, 0).applyMatrix4(armL.matrixWorld);
    }
    saya
      .makeRotationY(2.61 - 0.36 * low - 0.23 * pass * draw)
      .multiply(this.turn.makeRotationX(0.234 + 0.122 * pass * draw));
    this.axis.setFromMatrixColumn(saya, 2);
    this.left.addScaledVector(this.axis, -0.234 * reach);
    saya.scale(this.goal.setScalar(reach)).setPosition(this.left);
    const quiet = v.awareness === 'unaware' && !guard && (a === 'idle' || a === 'walk' || a === 'suspicious');
    const sheath = throwing || quiet ? 1 : settle ? smoothstep(0, 0.43, p) : pass * (1 - draw);
    if (!quiet && !throwing && a !== 'hurt') {
      this.goal.set(-0.393 - 0.133 * stagger, waist + 0.09 + 0.35 * stagger, 0.272 - 0.54 * stagger);
      if (guard) {
        if (brace) this.goal.set(-0.061, waist + 0.236 + 0.09 * back, 0.499 - 0.122 * back - 0.08 * recoil);
        else this.goal.set(-0.21, waist + 0.19 + 0.062 * recoil, 0.386 - 0.127 * recoil);
        if (loadGuard) this.goal.lerp(this.right.set(0.136, waist + 0.31, 0.362), loadGuard);
      } else if (slash)
        this.goal.lerp(
          this.right.set(0.176 - 0.667 * cut, waist + 0.25 + 0.049 * (1 - cut), 0.299 + 0.307 * drive),
          slash,
        );
      else if (pass) this.goal.lerp(this.right.set(-0.527, waist + 0.193 - 0.109 * open, 0.248 - 0.09 * open), pass);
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
    } else if (slash) {
      bearing += (2.08 - 2.69 * cut) * slash;
      pitch -= slash * (0.48 - 0.32 * cut);
    } else if (pass) {
      bearing += pass * (1.82 - 2.38 * smoothstep(0.08, 0.53, travel));
      pitch -= pass * (0.54 - 0.22 * open);
    }
    handle
      .makeRotationY(bearing)
      .multiply(this.turn.makeRotationX(pitch))
      .scale(this.goal.setScalar(reach))
      .setPosition(this.right);
    if (brace) {
      // Back fist goes just inside the pommel, after the lead arm's reach clamp.
      this.goal.set(0, 0, -0.157).applyMatrix4(handle);
      contacts.solve(handL, this.goal, false, this.pole.set(1, -0.38, -0.6));
    }
    if (sheath === 1) handle.copy(saya);
    else if (sheath > 0) {
      this.rot.setFromRotationMatrix(this.turn.extractRotation(handle));
      this.rot.slerp(this.pitch.setFromRotationMatrix(this.turn.extractRotation(saya)), sheath);
      handle.compose(this.right.lerp(this.left, sheath), this.rot, this.goal.setScalar(reach));
    }
    r.drawn = sheath < 1;
    steel.copy(handle);
    if (sheath > 0)
      steel.multiply(this.turn.makeTranslation(0, 0, 0.155 * sheath)).scale(this.axis.setScalar(1 - sheath));
  }
}
