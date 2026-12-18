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
const up = new T.Vector3(0, 1, 0);
const sides = [-1, 1];
type Strike = 'slam' | 'sweep' | 'thrust' | 'slash';
// Hilt from shoulder midpoint, blade heading and elevation, torso turn,
// forward lean, weight transfer (forward and down). Radians and metres.
type Key = [number, number, number, number, number, number, number, number, number];
const guard: Key = [-0.034, -0.336, 0.483, 0.31, 0.455, 0.16, 0.04, 0, 0];
const ready: Key = [-0.15, -0.17, 0.45, -0.34, 0.96, -0.26, 0.103, -0.046, 0.061];
const broken: Key = [-0.234, -0.384, 0.45, -0.69, -0.375, -0.42, 0.42, -0.092, 0.157];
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
  private sample(v: CharacterView) {
    const a = v.anim,
      p = clamp(v.animProgress, 0, 1);
    if (a === 'windup') {
      const k = v.telegraph;
      this.strike = k === 'sweep' || k === 'thrust' || k === 'slash' ? k : 'slam';
    } else if (a === 'shove' || a === 'attack') this.strike = 'slash';
    else if (a === 'slam' || a === 'sweep' || a === 'thrust') this.strike = a;
    const k = this.strike;
    const active = a === 'shove' || a === 'attack' || a === 'slam' || a === 'sweep' || a === 'thrust';
    let from = guard,
      to = guard,
      t = 0;
    // Damage begins on the first active tick. Hold the tell between 52 and
    // 87 percent, then accelerate through the centre line at that boundary.
    const cutting = active || (a === 'windup' && p > 0.87);
    if (cutting) {
      from = loaded[k];
      to = impact[k];
      const contact = k === 'slam' ? 0.72 : k === 'thrust' ? 0.61 : 0.5;
      const u = active ? contact + (1 - contact) * Math.min(1, p / 0.8) : (contact * (p - 0.87)) / 0.13;
      t = smoothstep(0, 1, u);
    } else if (a === 'windup') {
      to = loaded[k];
      t = smoothstep(0.015, 0.52, p);
    } else if (a === 'recover') {
      from = impact[k];
      t = smoothstep(k === 'slam' ? 0.39 : 0.19, 0.97, p);
    } else if (a === 'stagger' || a === 'hurt') {
      to = broken;
      t = smoothstep(0, 0.14, p) * (1 - smoothstep(a === 'stagger' ? 0.43 : 0.73, 1, p));
    } else if (a === 'alerted') {
      to = ready;
      t = smoothstep(0, 0.4, p) * (1 - smoothstep(0.54, 1, p));
    }
    for (let i = 0; i < this.frame.length; i++) this.frame[i] = from[i] + (to[i] - from[i]) * t;
    // Absorb the leg cut on bent knees without losing the two-handed grip.
    if (a === 'stagger') this.frame[8] += 0.19 * t;
    // Carry the hands forward past the brow, not through the face.
    if (k === 'slam' && (active || a === 'windup')) this.frame[2] += 0.204 * Math.sin(t * Math.PI);
    if (k === 'sweep' && cutting) this.frame[2] += 0.148 * Math.sin(t * Math.PI);
    return this.frame;
  }
  pose(v: CharacterView, rig: Rig, ik: Contacts, fade: number) {
    const n = this.bones,
      scene = rig.scene,
      { sword, handL, handR } = rig.parts;
    const [x, y, z, heading, elevation, turn, lean, advance, sink] = this.sample(v);
    this.spineRest.copy(n.spine_01.quaternion);
    this.headRest.copy(n.Head.quaternion);
    this.braced = true;
    n.spine_01.rotateY(turn).rotateX(lean);
    n.Head.rotateX(-lean * 0.58).rotateY(-turn * 0.73);
    const march = v.anim === 'walk' || v.anim === 'run' ? fade : 1 - fade;
    scene.position.set(0, -0.067 - sink + march * (0.013 + sink), advance * (1 - march));
    scene.updateMatrixWorld(true);
    for (const side of sides) {
      const foot = side < 0 ? n.foot_r : n.foot_l;
      // Lengthen and widen the step rather than racing the walk cycle.
      const step = this.point.setFromMatrixPosition(foot.matrixWorld);
      step.x += side * 0.045;
      step.y += 0.054 * march;
      step.z += 0.26 * (step.z + 0.12);
      step.lerp(this.wrist.set(side * 0.235, 0.111, side * 0.161 - 0.071), 1 - march);
      ik.solve(foot, step, false, this.pole.set(0.56 * side, 0, 1));
    }
    const center = this.center
      .setFromMatrixPosition(n.upperarm_l.matrixWorld)
      .lerp(this.point.setFromMatrixPosition(n.upperarm_r.matrixWorld), 0.5);
    const grip = this.grip.set(x, y, z).add(center);
    // Keep the cutting edge just above the ground at the bottom of a cleave.
    const pitch = Math.max(elevation, Math.asin(clamp((0.057 - grip.y) / 1.76, -1, 1)) - 0.082);
    this.q.setFromEuler(this.rotation.set(-pitch, heading, 0, 'YXZ'));
    this.direction.set(0, 0, nodachi.z).applyQuaternion(this.q);
    // Project the *shared* hilt into both reach spheres. Independent wrist
    // clamping would visibly let the trailing fist go during a wide cut.
    const reach = 0.544 * scene.scale.x * n.upperarm_r.scale.x;
    for (let pass = 0; pass < 3; pass++)
      for (const side of sides) {
        const shoulder = side < 0 ? n.upperarm_r : n.upperarm_l;
        const delta = this.point.setFromMatrixPosition(shoulder.matrixWorld).sub(this.target(side));
        const d = delta.length();
        if (d > reach) grip.addScaledVector(delta, 1 - reach / d);
      }
    this.blade.copy(this.q);
    for (const side of sides) {
      const hand = side < 0 ? handR : handL;
      ik.solve(hand, this.target(side), false, this.pole.set(side, -0.74, -0.36));
      hand.quaternion.copy(hand.parent!.getWorldQuaternion(this.q).invert()).multiply(this.qHand(side));
      hand.updateMatrixWorld(true);
    }
    // The sword socket is a child of hand_r. Write the shared frame last.
    sword.matrixWorld.compose(grip, this.blade, nodachi);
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
