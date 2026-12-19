import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import { clamp, smoothstep } from '../../core/math';
import type { Rig } from './pose';
import type { Contacts } from './contacts';

// Actor space, +Z forward. Author the sword as a single rigid object, then
// bring both wrists to it. The two grip marks are also used by the mesh.
export const gripR = 0.045,
  gripL = -0.098;
export const nodachi = new T.Vector3(1.03, 1.26, 1.65);
const up = new T.Vector3(0, 1, 0),
  right = new T.Vector3(1, 0, 0);
type Strike = 'slam' | 'sweep' | 'thrust' | 'slash';
// Hilt from shoulder midpoint, blade heading and elevation, torso turn,
// forward lean, weight transfer (forward and down). Radians and metres.
type Key = [number, number, number, number, number, number, number, number, number];
const guard: Key = [-0.034, -0.336, 0.483, 0.31, 0.455, 0.16, 0.04, 0, 0];
const ready: Key = [-0.15, -0.17, 0.45, -0.34, 0.96, -0.26, 0.103, -0.046, 0.061];
const broken: Key = [-0.234, -0.384, 0.45, -0.69, -0.375, -0.42, 0.42, -0.092, 0.157];
// Guard-capable sentries close the centre line. For the riposte the blade
// passes outside his right shoulder: the *butt*, not the edge, comes first.
const closed: Key = [-0.106, -0.115, 0.493, 0.45, 0.275, 0.084, 0.107, 0, 0.036];
const opening: Key = [-0.249, -0.424, 0.395, -1.101, -0.45, -0.26, 0.3, 0.02, 0.107];
const collapse: Key = [-0.68, -0.215, -0.11, -1.04, -1.13, -0.43, -0.87, -0.255, 0.182];
const chamber: Key = [-0.3, 0.097, 0.34, -2.28, 0.53, -0.53, -0.049, -0.096, 0.071];
const pommel: Key = [-0.137, -0.021, 0.476, -2.68, -0.226, 0.35, 0.465, 0.405, 0.01];
const loaded: Record<Strike, Key> = {
  slam: [0, 0.491, 0.39, 0, 2.12, 0.12, -0.19, -0.066, 0.01],
  sweep: [-0.238, -0.29, 0.411, -1.97, -0.115, -0.84, 0.19, -0.082, 0.112],
  thrust: [-0.33, -0.132, 0.45, 0.08, -0.048, -0.49, 0.025, -0.119, 0.105],
  slash: [0, -0.131, 0.35, -1.24, 0.66, 0.27, 0.02, -0.045, 0.055],
};
const impact: Record<Strike, Key> = {
  slam: [0, -0.401, 0.448, 0, -0.63, -0.12, 0.535, 0.171, 0.172],
  sweep: [0.215, -0.346, 0.385, 1.79, 0.03, 0.86, 0.26, 0.111, 0.123],
  thrust: [0, -0.153, 0.543, 0, -0.045, 0.23, 0.38, 0.125, 0.106],
  slash: [0.102, -0.152, 0.511, -1.5, 0.77, 0.74, 0.323, 0.158, 0.086],
};

/** The idle/walk performance supplies foot roll and breathing. During a tell
 * both feet brace; the mass shift and blade arc follow mechanics progress,
 * not the mixer clock. This also keeps the apex still during hit stop. */
export class Heavy {
  private strike: Strike = 'slam';
  private frame: Key = [...guard];
  private interrupted: Key = [...closed];
  private transition?: Key;
  private release = 0;
  private spineRest = new T.Quaternion();
  private headRest = new T.Quaternion();
  private braced = false;
  private center = new T.Vector3();
  private point = new T.Vector3();
  private pole = new T.Vector3();
  private wrist = new T.Vector3();
  private grip = new T.Vector3();
  private direction = new T.Vector3();
  private q = new T.Quaternion();
  private rotation = new T.Euler();
  constructor(private bones: Record<string, T.Object3D>) {}
  restore() {
    if (!this.braced) return;
    this.bones.spine_01.quaternion.copy(this.spineRest);
    this.bones.Head.quaternion.copy(this.headRest);
    this.braced = false;
  }
  private mix(from: Key, to: Key, t: number) {
    for (let i = 0; i < this.frame.length; i++) this.frame[i] = from[i] + (to[i] - from[i]) * t;
  }
  // Ease in and out around a still middle. Keep the weight local to the
  // key interpolation (the support hand and knees need the same clock).
  private hold(v: CharacterView, from: Key, to: Key) {
    const p = v.animProgress;
    const enter = to === broken ? (v.guard === undefined ? 0.14 : 0.31) : to === collapse ? 0.17 : 0.36;
    const leave = to === broken ? (v.anim === 'stagger' ? 0.43 : 0.73) : to === collapse ? 0.63 : 0.76;
    const u = p < enter ? Math.max(0, p / enter) : Math.min(1, Math.max(0, (p - leave) / (1 - leave)));
    const eased = u * u * (3 - 2 * u);
    const t = p < enter ? eased : 1 - eased;
    this.mix(from, to, t);
    if (to === collapse) this.release = t;
    if (to === broken && v.anim === 'stagger') this.frame[8] += 0.19 * t;
  }
  private sample(v: CharacterView) {
    const breaking = v.anim === 'stagger' && v.guardBroken === true && v.guard !== undefined;
    // A sweep can interrupt an opening, and a wall can cut a thrust short.
    // Save the displayed key once, before sampling the new action. Both hands
    // and the body follow that one key even if the first sim tick was skipped.
    const next = breaking
      ? collapse
      : v.guard === 'light'
        ? opening
        : v.guard !== undefined && (v.anim === 'stagger' || v.anim === 'hurt')
          ? broken
          : undefined;
    if (next && next !== this.transition) {
      for (let i = 0; i < this.frame.length; ++i) this.interrupted[i] = this.frame[i];
    }
    this.transition = next;
    this.release = 0;
    if (v.guard === 'deflect') {
      // Includes walking, circling and turning. Feet still use the live gait.
      for (let i = 0; i < closed.length; ++i) this.frame[i] = closed[i];
    } else if (next) {
      // Switch the return target only while fully in the held middle pose.
      this.hold(v, v.animProgress >= (next === broken ? 0.37 : 0.5) ? closed : this.interrupted, next);
    } else if (v.anim === 'stagger' || v.anim === 'hurt') {
      this.hold(v, guard, broken);
    } else this.attackPose(v);
  }
  private attackPose(v: CharacterView) {
    const a = v.anim,
      p = clamp(v.animProgress, 0, 1);
    if (a === 'windup') {
      const k = v.telegraph;
      this.strike = k === 'sweep' || k === 'thrust' || k === 'slash' ? k : 'slam';
    } else if (a === 'shove' || a === 'attack') this.strike = 'slash';
    else if (a === 'slam' || a === 'sweep' || a === 'thrust') this.strike = a;
    const k = this.strike;
    const active = a === 'shove' || a === 'attack' || a === 'slam' || a === 'sweep' || a === 'thrust';
    const armoured = v.guard !== undefined;
    const stance = armoured ? closed : guard;
    const riposte = armoured && k === 'slash';
    const start = riposte ? chamber : loaded[k];
    const finish = riposte ? pommel : impact[k];
    let from = stance,
      to = stance,
      t = 0;
    // The short riposte needs more of its tell to drive the hilt forward;
    // all four weapons arrive on the first damaging tick.
    const launch = riposte ? 0.7 : 0.87;
    const cutting = active || (a === 'windup' && p > launch);
    if (cutting) {
      from = start;
      to = finish;
      const contact = riposte ? 1 : k === 'slam' ? 0.72 : k === 'thrust' ? 0.61 : 0.5;
      const u = active
        ? contact + (1 - contact) * Math.min(1, p / 0.8)
        : (contact * (p - launch)) / (riposte ? 0.3 : 0.13);
      t = smoothstep(0, 1, u);
    } else if (a === 'windup') {
      to = start;
      t = smoothstep(0.015, 0.52, p);
    } else if (a === 'recover') {
      from = finish;
      t = smoothstep(k === 'slam' ? 0.39 : 0.19, 0.97, p);
    } else if (v.guard === 'open') {
      from = to = opening;
    } else if (a === 'alerted' && !armoured) {
      to = ready;
      t = smoothstep(0, 0.4, p) * (1 - smoothstep(0.54, 1, p));
    }
    this.mix(from, to, t);
    // Carry the hands forward past the brow, not through the face.
    if (k === 'slam' && (active || a === 'windup')) this.frame[2] += 0.204 * Math.sin(t * Math.PI);
    if (k === 'sweep' && cutting) this.frame[2] += 0.148 * Math.sin(t * Math.PI);
  }
  private plant(rig: Rig, march: number) {
    const n = this.bones,
      scene = rig.scene,
      key = this.frame;
    const turn = key[5],
      lean = key[6],
      advance = key[7],
      sink = key[8];
    this.spineRest.copy(n.spine_01.quaternion);
    this.headRest.copy(n.Head.quaternion);
    this.braced = true;
    // Compose in the same local order as the legacy rig, reusing the
    // rotation scratch rather than calling through each bone's axis helpers.
    n.spine_01.quaternion.multiply(this.q.setFromAxisAngle(up, turn)).multiply(this.q.setFromAxisAngle(right, lean));
    n.Head.quaternion
      .multiply(this.q.setFromAxisAngle(right, -lean * 0.58))
      .multiply(this.q.setFromAxisAngle(up, -turn * 0.73));
    scene.position.set(0, -0.067 - sink + march * (0.013 + sink), advance * (1 - march));
    scene.updateMatrixWorld(true);
  }
  private feet(ik: Contacts, march: number) {
    const n = this.bones;
    for (let side = -1; side <= 1; side += 2) {
      const foot = side < 0 ? n.foot_r : n.foot_l;
      // Lengthen and widen the step rather than racing the walk cycle.
      const step = this.point.setFromMatrixPosition(foot.matrixWorld);
      step.x += side * 0.045;
      step.y += 0.054 * march;
      step.z += 0.26 * (step.z + 0.12);
      if (march !== 1) step.lerp(this.wrist.set(side * 0.235, 0.111, side * 0.161 - 0.071), 1 - march);
      if (side < 0 && this.release) {
        // Catch the fall on the rear foot. The lead foot stays planted while
        // the heel lifts, lands behind him and holds through the opening.
        step.z -= 0.38 * this.release;
        step.x -= 0.12 * this.release;
        step.y += 0.15 * Math.sin(Math.PI * this.release);
      }
      ik.solve(foot, step, false, this.pole.set(0.56 * side, 0, 1));
    }
  }
  private alignHilt(rig: Rig) {
    const n = this.bones,
      key = this.frame,
      heading = key[3],
      elevation = key[4];
    const center = this.center
      .setFromMatrixPosition(n.upperarm_l.matrixWorld)
      .lerp(this.point.setFromMatrixPosition(n.upperarm_r.matrixWorld), 0.5);
    const grip = this.grip.set(key[0], key[1], key[2]).add(center);
    // Keep the cutting edge just above the ground at the bottom of a cleave.
    const pitch = Math.max(elevation, Math.asin(clamp((0.057 - grip.y) / 1.76, -1, 1)) - 0.082);
    this.q.setFromEuler(this.rotation.set(-pitch, heading, 0, 'YXZ'));
    this.direction.set(0, 0, nodachi.z).applyQuaternion(this.q);
    // Project the *shared* hilt into both reach spheres. Independent wrist
    // clamping would visibly let the trailing fist go during a wide cut.
    const reach = 0.544 * rig.scene.scale.x * n.upperarm_r.scale.x;
    for (let pass = 0; pass < 3; pass++)
      for (let side = -1; side <= 1; side += 2) {
        const shoulder = side < 0 ? n.upperarm_r : n.upperarm_l;
        const delta = this.point.setFromMatrixPosition(shoulder.matrixWorld).sub(this.target(side));
        const d = delta.length();
        if (d > reach) grip.addScaledVector(delta, (1 - reach / d) * (side > 0 ? 1 - this.release : 1));
      }
    this.blade.copy(this.q);
  }
  pose(v: CharacterView, rig: Rig, ik: Contacts, march: number) {
    this.sample(v);
    this.plant(rig, march);
    this.feet(ik, march);
    this.alignHilt(rig);
    const { sword, handL, handR } = rig.parts;
    for (let side = -1; side <= 1; side += 2) {
      const hand = side < 0 ? handR : handL;
      const target = this.target(side);
      if (side > 0 && this.release) target.lerp(this.point.set(0.84, 1.94, -0.73), this.release);
      ik.solve(hand, target, false, this.pole.set(side, -0.74, -0.36));
      hand.quaternion.copy(hand.parent!.getWorldQuaternion(this.q).invert()).multiply(this.qHand(side));
      hand.updateMatrixWorld(true);
    }
    // The sword socket is a child of hand_r. Write the shared frame last.
    sword.matrixWorld.compose(this.grip, this.blade, nodachi);
    if (v.guard !== undefined) {
      // The left gauntlet rides its own socket, including during release.
      const palm = this.point.set(0, 0.074, 0).applyMatrix4(handL.matrixWorld);
      rig.parts.offhand.matrixWorld.compose(palm, this.blade, nodachi);
    }
  }
  private blade = new T.Quaternion();
  private target(side: number) {
    const p = this.wrist.copy(this.grip).addScaledVector(this.direction, side < 0 ? gripR : gripL);
    p.x += side * 0.086;
    p.z -= 0.026;
    return p;
  }
  private palm = new T.Quaternion();
  private qHand(side: number) {
    return this.palm.setFromUnitVectors(up, this.point.set(-side, 0, 0.3).normalize());
  }
}
