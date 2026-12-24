import * as T from 'three';
import { FIXED_DT, type CharacterView } from '../../core/contract';
import { angleDiff, clamp, smoothstep } from '../../core/math';
import type { Rig } from './pose';
import type { Contacts } from './contacts';
import { HeavyStep } from './heavyStep';
import { katanaPointY, katanaPointZ } from './dimensions';
import { towerTime, towerPose, towerNod } from './towerEntrance';

// Actor space, +Z forward. Author the sword as a single rigid object, then
// bring both wrists to it. The two grip marks are also used by the mesh.
export const gripR = 0.045,
  gripL = -0.098;
export const nodachi = new T.Vector3(1.03, 1.26, 1.65);
const up = new T.Vector3(0, 1, 0), right = new T.Vector3(1, 0, 0);
// The curved point is below the hilt axis. Rotate about the line from
// grip to point so the bevel can turn without changing the contact arc.
const rollAxis = new T.Vector3(0, katanaPointY, katanaPointZ).multiply(nodachi).normalize();
const tipAngle = Math.atan2(rollAxis.y, rollAxis.z);
type Strike = 'slam' | 'sweep' | 'thrust' | 'slash';
const activeSeconds = { slam: 0.12, sweep: 0.14, thrust: 0.2, shove: 0.1 };
// Hilt from shoulder midpoint, blade heading and elevation, torso turn,
// forward lean, weight transfer (forward and down). Radians and metres.
type Key = [number, number, number, number, number, number, number, number, number];
const carry: Key = [-0.285, -0.27, 0.36, -2.51, 0.78, -0.25, 0.075, 0, 0.023];
const closed: Key = [-0.22, -0.218, 0.465, 1.267, 0.735, -0.117, 0.12, 0, 0.055];
const broken: Key = [-0.234, -0.384, 0.45, -0.69, -0.375, -0.42, 0.42, -0.092, 0.157];
const opening: Key = [-0.249, -0.464, 0.395, -1.101, -0.45, -0.26, 0.3, 0.02, 0.107];
const trailing: Key = [0.295, -0.405, 0.31, 2.22, -0.5, 1.13, 0.395, 0.094, 0.159];
const slice: Key = [0.31, -0.39, 0.32, 1.65, -0.33, 0.95, 0.22, 0.012, 0.16];
const collapse: Key = [-0.68, -0.215, -0.11, -1.04, -1.13, -0.43, -0.87, -0.255, 0.182];
const highSweep: Key = [-0.46, 0.117, 0.195, -2.22, 0.435, -1.37, 0.143, -0.15, 0.067];
const loaded: Record<Strike, Key> = {
  slam: [0, 0.49, 0.38, 0, 2.16, 0.06, -0.24, -0.088, 0.01],
  sweep: [-0.345, -0.31, 0.33, -2.27, -0.06, -1.01, 0.21, -0.095, 0.139],
  thrust: [-0.41, -0.21, 0.34, -1.79, 0.18, -0.88, 0.235, -0.19, 0.214],
  slash: [-0.3, 0.097, 0.34, -2.28, 0.53, -0.53, -0.049, -0.096, 0.071],
};
const finish: Record<Strike, Key> = {
  slam: [0, -0.414, 0.448, 0, -0.68, 0.025, 0.61, 0.187, 0.194],
  sweep: [0.34, -0.32, 0.36, 1.89, -0.15, 1.05, 0.28, 0.104, 0.135],
  thrust: [-0.36, -0.115, 0.355, -1.65, 0.27, -0.8, 0.32, 0.045, 0.134],
  // The tsuka comes first. Steel passes outside the right shoulder.
  slash: [-0.137, 0.005, 0.476, -2.68, -0.226, 0.35, 0.465, 0.379, 0.01],
};

export class Heavy {
  private strike: Strike = 'slam';
  private frame: Key = [...carry];
  private source: Key = [...carry];
  private prior?: CharacterView['anim'];
  private roll = 0;
  private priorRoll = 0;
  private rawTime = 0;
  private rawProgress = 0;
  private tickProgress = 0;
  private tickSeconds = FIXED_DT;
  private fraction = 0;
  private near = false;
  private raised = 0;
  private yaw?: number;
  private breath = 0;
  private release = 0;
  private launch = 0;
  private steps = new HeavyStep();
  private combat = new HeavyStep(false);
  get stomp() { return this.steps.stomp; }
  fall(v: CharacterView, rig: Rig, ik: Contacts) {
    this.steps.fall(v, rig.scene, this.bones, ik);
  }
  private hipRest = new T.Quaternion();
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
  private blade = new T.Quaternion();
  private palm = new T.Quaternion();
  private axis = new T.Vector3();
  constructor(private bones: Record<string, T.Object3D>) {}

  watch(v: CharacterView, player?: CharacterView) {
    this.near = false;
    if (!player || player.hp <= 0 || v.guard !== 'deflect') return;
    const x = player.pos.x - v.pos.x, z = player.pos.z - v.pos.z;
    const distance = Math.hypot(x, z);
    this.near = distance > 0 && distance <= 3.5 &&
      x * Math.sin(v.yaw) + z * Math.cos(v.yaw) >= distance * Math.cos((v.guardArcDeg ?? 55) * Math.PI / 180);
  }
  restore() {
    if (!this.braced) return;
    this.bones.pelvis.quaternion.copy(this.hipRest);
    this.bones.spine_01.quaternion.copy(this.spineRest);
    this.bones.Head.quaternion.copy(this.headRest);
    this.braced = false;
  }
  private mix(from: Key, to: Key, t: number) {
    for (let i = 0; i < this.frame.length; i++) this.frame[i] = from[i] + (to[i] - from[i]) * t;
  }
  // The game interpolates positions but publishes action clocks at 60 Hz.
  // Spend the fractional tick once, including across tell → active. Never
  // predict past the next tick or advance a paused pose.
  private progress(v: CharacterView, dt: number) {
    const { anim, animTime, animProgress } = v;
    const entering = anim !== this.prior;
    const elapsed = animTime - this.rawTime;
    const newTick = entering || elapsed > 0 || animProgress !== this.rawProgress;
    if (entering) {
      this.tickProgress = anim === 'attack' ? this.tickSeconds / 0.25
        : anim === 'sweep' || anim === 'slam' || anim === 'thrust' || anim === 'shove'
        ? this.tickSeconds / activeSeconds[anim] : 0;
    } else if (newTick) {
      // Slow motion scales the simulation step, not the display cadence.
      if (elapsed > 0) this.tickSeconds = Math.min(FIXED_DT, elapsed);
      this.tickProgress = Math.max(0, animProgress - this.rawProgress);
    }
    if (dt >= FIXED_DT || this.prior === undefined || (!entering && elapsed < 0)) this.fraction = 0;
    else if (dt > 0) {
      this.fraction = clamp(this.fraction + dt / FIXED_DT - (newTick ? 1 : 0), 0, 1);
    }
    this.rawTime = animTime;
    this.rawProgress = animProgress;
    return clamp(animProgress + this.fraction * this.tickProgress, 0, 1);
  }
  private sample(v: CharacterView, dt: number) {
    const a = v.anim, p = this.progress(v, dt);
    const entering = this.prior !== a;
    if (entering) {
      // Capture once, including interrupted lunges and guard breaks. The same
      // key drives both elbow poles, both palm axes and the shoulder frame.
      this.priorRoll = this.roll;
      const key = a === 'attack' && this.prior === undefined ? finish.thrust : this.frame;
      for (let i = 0; i < this.frame.length; i++) this.source[i] = key[i];
    }
    this.launch = this.release = 0;
    const neutral = a === 'idle' || a === 'walk' || a === 'run';
    const raise = neutral && this.near && v.guard === 'deflect' ? 1 : 0;
    const previous = this.prior;
    this.prior = a;
    if (a === 'recover' || a === 'stagger' || a === 'hurt') {
      this.raised = 0;
      const recoil = a !== 'recover';
      this.roll = this.priorRoll * (1 - smoothstep(0, recoil ? 0.35 : 0.55, p));
      const pose = recoil ? (v.guardBroken ? collapse : broken) : opening;
      const enter = pose === collapse ? 0.17 : pose === broken ? 0.31 : 0.36;
      const leave = pose === collapse ? 0.63 : pose === broken ? 0.43 : 0.65;
      const t = smoothstep(0, enter, p) * (1 - smoothstep(leave, 1, p));
      if (!recoil && this.strike === 'sweep' && p < 0.55) {
        // Let the shoulders finish past the far hip, then lower the
        // point before gathering it back. No second chest-high swipe.
        this.mix(this.source, trailing, smoothstep(0, 0.16, p));
        this.mix(this.frame, opening, smoothstep(0.16, 0.55, p));
        this.frame[4] -= 0.28 * Math.sin(Math.PI * smoothstep(0.16, 0.55, p));
      } else this.mix(p < leave ? this.source : carry, pose, t);
      if (pose === collapse) this.release = t;
      if (pose === broken && a === 'stagger') this.frame[8] += 0.19 * t;
      return;
    }
    if (a === 'attack') {
      // Planted follow-through after a charge. Sweep past the target
      // five ticks after landing, then let the trailing foot gather.
      // Contact starts hit-stop. Never extrapolate the next full-speed
      // tick until the scaled clock has advanced past the impact.
      const seconds = v.animProgress <= 1 / 3 ? Math.min(5 * FIXED_DT, p * 0.25) : p * 0.25;
      const t = smoothstep(0, 10 * FIXED_DT, seconds);
      this.strike = 'sweep';
      this.roll = -Math.PI / 2;
      const through = Math.sin(t * Math.PI);
      // A block can truncate the travelling pose. Turn from the hilt
      // actually on screen. The hips lead, the fists cross the chest,
      // and the arc reaches the edge of the 2.65 m wedge at its apex.
      this.mix(this.source, slice, t);
      this.frame[1] += 0.124 * through;
      this.frame[2] += 0.231 * through;
      this.frame[5] += 0.175 * through;
      this.frame[6] += 0.24 * through;
      this.frame[7] += 0.167 * through;
      this.frame[8] -= 0.03 * through;
      return;
    }
    if (a === 'windup') {
      const k = v.telegraph;
      this.strike = k === 'sweep' || k === 'thrust' || k === 'slash' ? k : 'slam';
    } else if (a === 'shove') this.strike = 'slash';
    else if (a === 'slam' || a === 'sweep' || a === 'thrust') this.strike = a;
    else {
      this.roll = 0;
      this.raised = previous === undefined ? raise : clamp(this.raised + (raise ? 1 : -1) * dt / 0.24, 0, 1);
      const t = smoothstep(0, 1, this.raised);
      this.mix(carry, closed, t);
      // Roll up through vertical instead of swinging the point through
      // the player's lane as he closes the guard across his chest.
      this.frame[4] += 0.66 * Math.sin(Math.PI * t);
      this.breath += dt * 2.65;
      this.frame[1] += 0.009 * Math.sin(this.breath);
      this.frame[6] += 0.014 * Math.sin(this.breath);
      return;
    }
    this.raised = 0;
    const k = this.strike;
    const tell = a === 'windup';
    // The ivory cutting edge is local +Y. Turn it right for the sweep
    // and down for the cleave, setting the edge during the load.
    const edge = k === 'sweep' || k === 'thrust' ? -Math.PI / 2 : k === 'slam' ? -Math.PI : 0;
    this.roll = tell ? this.priorRoll + (edge - this.priorRoll) * smoothstep(0, 0.52, p) : edge;
    const start = k === 'sweep' ? 0.92 : k === 'slash' ? 0.7 : k === 'thrust' ? 0.762 : 0.815;
    if (tell && p <= start) {
      // Hoist clear of the helmet when drawing back from closed guard.
      // Level out before the sweep so that only its horizontal arc hits.
      const t = smoothstep(0, 0.52, p);
      this.mix(this.source, k === 'sweep' ? highSweep : loaded[k], t);
      if (this.source[3] > 0 && (k === 'slash' || k === 'sweep' || k === 'thrust'))
        this.frame[4] += 0.94 * Math.sin(Math.PI * t);
      if (k === 'sweep') this.mix(this.frame, loaded[k], smoothstep(0.73, start, p));
      return;
    }
    // One continuous stroke across the damaging boundary. On a sweep
    // the middle of the *active* phase owns the centre line. A cleave
    // has already accelerated past the brow when damage switches on.
    const contact = k === 'slam' ? 0.64 : k === 'sweep' ? 0.245 : k === 'slash' ? 0.76 : 0.57;
    const u = tell ? contact * (p - start) / (1 - start)
      : contact + (1 - contact) * p / (k === 'sweep' ? 1.23 : k === 'thrust' ? 0.6 : 0.84);
    const t = smoothstep(0, 1, !tell && k === 'sweep' ? u - 0.02 * Math.sin(Math.PI * p) : u);
    this.mix(loaded[k], finish[k], t);
    const extend = Math.sin(t * Math.PI);
    if (k === 'slam') {
      this.frame[2] += 0.235 * extend;
      this.frame[7] += 0.12 * extend;
    }
    if (k === 'sweep') {
      this.frame[2] += 0.235 * extend;
      this.frame[7] += 0.246 * extend;
    }
    if (k === 'thrust') this.launch = tell ? smoothstep(0.83, 1, p) : 1;
  }
  private plant(rig: Rig, v: CharacterView, tower?: number) {
    const n = this.bones, scene = rig.scene, key = this.frame;
    const { weight, drive, turn } = this.steps;
    const twist = key[5] + 0.11 * weight + turn;
    const lean = key[6] + this.steps.recoil + drive * 0.095;
    this.hipRest.copy(n.pelvis.quaternion);
    this.spineRest.copy(n.spine_01.quaternion);
    this.headRest.copy(n.Head.quaternion);
    this.braced = true;
    // Drive through the hips before solving the ankles. Large rotations
    // such as the high sweep load should not all come from the lumbar spine.
    const hips = 0.42 * twist * smoothstep(0.32, 1.05, Math.abs(twist)) + this.steps.split;
    n.pelvis.quaternion.multiply(this.q.setFromAxisAngle(up, hips));
    n.spine_01.quaternion.multiply(this.q.setFromAxisAngle(up, twist - hips))
      .multiply(this.q.setFromAxisAngle(right, lean));
    n.Head.quaternion.multiply(this.q.setFromAxisAngle(right, -lean * 0.58))
      .multiply(this.q.setFromAxisAngle(up, -twist * 0.73 + turn));
    if (tower !== undefined) n.Head.quaternion.multiply(this.q.setFromAxisAngle(right, towerNod(tower)));
    scene.position.set(0.063 * weight, -0.067 - key[8] + 0.044 * Math.abs(weight) - this.steps.sink, key[7]);
    // Coming out of a stride, spread the weight transfer over the end
    // of the tell. Waiting for the blade to accelerate leaves too little
    // time to reach the authored hips on the first live frame.
    if (this.steps.bracing && v.anim === 'windup' && this.strike !== 'thrust') {
      const k = this.strike;
      const start = k === 'slash' ? 0.55 : k === 'slam' ? 0.68 : 0.82;
      if (v.animProgress > start) {
        const t = smoothstep(0, 1, k === 'slash' ? 0.76 : k === 'slam' ? 0.64 : 0.245);
        const z = loaded[k][7] + (finish[k][7] - loaded[k][7]) * t +
          (k === 'slam' ? 0.12 : k === 'sweep' ? 0.246 : 0) * Math.sin(Math.PI * t);
        scene.position.z = loaded[k][7] + (z - loaded[k][7]) * smoothstep(start, 1, v.animProgress);
      }
    }
    scene.updateMatrixWorld(true);
  }
  private alignHilt(rig: Rig) {
    const n = this.bones, key = this.frame;
    const center = this.center.setFromMatrixPosition(n.upperarm_l.matrixWorld)
      .lerp(this.point.setFromMatrixPosition(n.upperarm_r.matrixWorld), 0.5);
    const grip = this.grip.set(key[0], key[1], key[2]).add(center);
    // The keys aim the point, not the grip. Raise the whole two-handed
    // grip by the change in chord angle rather than bending steel at the guard.
    const pitch = Math.max(key[4] - 2 * tipAngle, Math.asin(clamp((0.057 - grip.y) / 1.76, -1, 1)) - tipAngle);
    this.blade.setFromEuler(this.rotation.set(-pitch, key[3], 0, 'YXZ'));
    if (this.roll) this.blade.multiply(this.q.setFromAxisAngle(rollAxis, this.roll));
    this.direction.set(0, 0, nodachi.z).applyQuaternion(this.blade);
    // Project the shared hilt into both reach spheres. Independent wrist
    // clamping would visibly let the trailing fist go during a wide cut.
    const reach = 0.54 * rig.scene.scale.x * n.upperarm_r.scale.x;
    for (let pass = 0; pass < 3; pass++)
      for (let side = -1; side <= 1; side += 2) {
        const shoulder = side < 0 ? n.upperarm_r : n.upperarm_l;
        const delta = this.point.setFromMatrixPosition(shoulder.matrixWorld).sub(this.target(side));
        const d = delta.length();
        if (d > reach) grip.addScaledVector(delta, (1 - reach / d) * (side > 0 ? 1 - this.release : 1));
      }
  }
  private target(side: number) {
    const p = this.wrist.copy(this.grip).addScaledVector(this.direction, side < 0 ? gripR : gripL);
    const lift = this.frame[1], twist = this.frame[5];
    const axis = this.axis.set(-side, 0.34 * lift, 0.38 + side * 0.2 * twist).normalize();
    this.palm.setFromUnitVectors(up, axis);
    return p.addScaledVector(axis, -0.074 * 1.099 * 1.1);
  }
  pose(v: CharacterView, rig: Rig, ik: Contacts, dt: number) {
    // A target switch can change facing faster than either boot can
    // turn. Pay down that difference during approach, before commitment.
    if (this.yaw !== undefined && (v.anim === 'idle' || v.anim === 'walk' || v.anim === 'run' || v.anim === 'windup'))
      rig.yaw = this.yaw + clamp(angleDiff(this.yaw, v.yaw), -8 * dt, 8 * dt);
    this.yaw = rig.yaw;
    this.sample(v, dt);
    this.combat.update(v, dt, rig.yaw, this.launch);
    const tower = towerTime(v);
    if (tower === undefined) this.steps.update(v, dt, rig.yaw, this.launch);
    else {
      this.roll = towerPose(this.frame, tower);
      this.steps.tower(v, tower, rig.yaw);
    }
    if (v.anim === 'windup') this.steps.join(this.combat, smoothstep(0.13, 0.34, Math.max(v.animTime, 0.6 * v.animProgress)));
    else if (v.anim === 'slam' || v.anim === 'thrust' || v.anim === 'shove' || v.anim === 'sweep' || v.anim === 'attack' || v.anim === 'recover')
      this.steps.join(this.combat, 1);
    this.plant(rig, v, tower);
    this.steps.plant(v, rig.scene, this.bones, ik, this.release, rig.groundSampler);
    this.alignHilt(rig);
    const { sword, handL, handR } = rig.parts;
    for (let side = -1; side <= 1; side += 2) {
      const hand = side < 0 ? handR : handL;
      const target = this.target(side);
      if (side > 0 && this.release) target.lerp(this.point.set(0.84, 1.94, -0.73), this.release);
      const pole = this.pole.set(side, -0.74 + 0.5 * this.frame[1], -0.36 - side * 0.25 * this.frame[5]);
      ik.solve(hand, target, false, pole, this.palm);
    }
    sword.matrixWorld.compose(this.grip, this.blade, nodachi);
    if (v.guard !== undefined) {
      const palm = this.point.set(0, 0.074, 0).applyMatrix4(handL.matrixWorld);
      rig.parts.offhand.matrixWorld.compose(palm, this.blade, nodachi);
    }
  }
}
