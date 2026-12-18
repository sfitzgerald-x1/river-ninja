import * as T from 'three';
import { BODY_SIZE, type CharacterKind, type CharacterView, type AnimState } from '../../core/contract';
import { clamp, yawOf } from '../../core/math';
import { joints, type Joint } from './model';
import type { Library } from './library';

const actions: Partial<Record<AnimState, string>> = {
  walk: 'Walk_Loop',
  run: 'Jog_Fwd_Loop',
  sprint: 'Sprint_Loop',
  skid: 'Sprint_Exit',
  jump: 'NinjaJump_Start',
  doubleJump: 'NinjaJump_Double',
  fall: 'NinjaJump_Idle_Loop',
  land: 'NinjaJump_Land',
  crouch: 'Crouch_Idle_Loop',
  sneak: 'Crouch_Fwd_Loop',
  slide: 'Slide_Loop',
  wallRunUp: 'Climb_Up_Loop',
  wallSlide: 'Climb_Down_Loop',
  ledgeHang: 'Climb_Idle_Loop',
  mantle: 'ClimbLedge',
  vault: 'SafetyVault',
  waterSkim: 'Sprint_Loop',
  swim: 'Swim_Fwd_Loop',
  dodge: 'Roll',
  airDash: 'Dodge_Right',
  airSwipe: 'Sword_Aerial_A',
  chargeWindup: 'Sword_Heavy_A',
  chargeSpin: 'Sword_Heavy_A',
  throw: 'OverhandThrow',
  assassinate: 'Sword_Regular_C',
  sweep: 'Sword_Heavy_D',
  slam: 'Sword_GroundPound',
  thrust: 'Sword_Dash',
  suspicious: 'Idle_LookAround_Loop',
  alerted: 'Sword_Idle',
  hurt: 'Hit_Chest',
  stagger: 'Hit_Knockback',
  dead: 'Death01',
  assassinated: 'Death02',
};
const light = ['Sword_Light_A', 'Sword_Light_B', 'Sword_Light_C'];
const timed = new Set<AnimState>([
  'swipe',
  'airSwipe',
  'chargeSpin',
  'throw',
  'assassinate',
  'dodge',
  'airDash',
  'mantle',
  'vault',
  'land',
  'hurt',
  'stagger',
  'windup',
  'attack',
  'sweep',
  'slam',
  'thrust',
  'recover',
]);
const armed = new Set<AnimState>([
  'swipe',
  'airSwipe',
  'chargeWindup',
  'chargeSpin',
  'assassinate',
  'windup',
  'attack',
  'sweep',
  'slam',
  'thrust',
  'recover',
  'alerted',
]);
// Metres/second at native clip speed, sampled at the planted ball of the foot.
const gait: Record<string, number> = {
  Walk_Loop: 0.99,
  Jog_Fwd_Loop: 5.87,
  Sprint_Loop: 8.85,
  Crouch_Fwd_Loop: 0.72,
  WallRun_L_Loop: 9.24,
  WallRun_R_Loop: 9.24,
};
const up = new T.Vector3(0, 1, 0);

/** One independent mixer per cloned UAL skeleton. Bones live in actor space;
 * the root scene transform is applied only once, by the renderer. */
export class Rig {
  readonly scene: T.Object3D;
  readonly body: T.SkinnedMesh;
  readonly mixer: T.AnimationMixer;
  private active?: T.AnimationAction;
  private previous?: T.AnimationAction;
  private fade = 0;
  private clock = 0;
  private boss: boolean;
  private scale: number;
  private strike = 'Sword_Heavy_A';
  private nodes: Record<string, T.Object3D> = {};
  private point = new T.Vector3();
  private diff = new T.Vector3();
  private toLocal = new T.Matrix4();
  private rot = new T.Quaternion();
  private restore = new Map<T.Object3D, T.Vector3>();
  private shoulder = new T.Quaternion();
  private restoreArm = false;
  private chestRest = new T.Quaternion();
  private headRest = new T.Quaternion();
  private restoreRoar = false;
  // A preparatory dip, a sharp expansion and a long release over phase change.
  private roar(p: number) {
    const { spine_01, Head } = this.nodes;
    this.chestRest.copy(spine_01.quaternion);
    this.headRest.copy(Head.quaternion);
    this.restoreRoar = true;
    const open = Math.sin(Math.PI * clamp((p - 0.16) / 0.84, 0, 1)) ** 0.63;
    const dip = Math.sin(Math.PI * clamp(p / 0.24, 0, 1));
    spine_01.rotateX(0.16 * dip - 0.33 * open);
    Head.rotateX(0.13 * dip - open * (0.28 + 0.035 * Math.sin(p * 41)));
  }
  private groundedAim(v: CharacterView) {
    const arm = this.nodes.upperarm_r;
    this.restoreArm = true;
    this.shoulder.copy(arm.quaternion);
    const shoulder = this.point.setFromMatrixPosition(arm.matrixWorld);
    const start = this.diff.setFromMatrixPosition(this.nodes.hand_r.matrixWorld).sub(shoulder).normalize();
    const dir = this.wallAxis.copy(v.aim!).applyAxisAngle(up, -this.yaw);
    const parent = arm.parent!.getWorldQuaternion(this.rot).invert();
    this.rotation.setFromUnitVectors(start.applyQuaternion(parent), dir.applyQuaternion(parent));
    arm.quaternion.premultiply(this.rotation);
    arm.updateMatrixWorld(true);
  }
  private rotation = new T.Quaternion();
  readonly parts = {} as Record<Joint | 'handR' | 'handL' | 'footR' | 'footL', T.Object3D>;
  readonly matrices: T.Matrix4[];
  yaw = 0;
  drawn = false;
  constructor(
    private lib: Library,
    kind: CharacterKind,
  ) {
    const { body, scene } = lib.instance();
    this.scene = scene;
    this.body = body;
    this.mixer = new T.AnimationMixer(scene);
    this.boss = kind === 'shogun';
    this.scale = this.boss ? 1.325 : 0.901;
    for (const bone of body.skeleton.bones) this.nodes[bone.name] = bone;
    const socket = (name: Joint, parent: string, k = 1, y = 0, z = 0) => {
      const o = new T.Object3D();
      o.name = 'ink_' + name;
      this.nodes[parent].add(o);
      o.position.set(0, y, z);
      o.scale.setScalar(k);
      this.parts[name] = o;
      return o;
    };
    const b = this.boss;
    socket('hood', 'Head', b ? 0.396 : 0.437, b ? -0.022 : 0.097, 0.015).rotation.x = -0.155;
    socket('neck', 'neck_01', b ? 0.42 : 0.635, 0.036);
    socket('hips', 'pelvis', b ? 0.425 : 1, b ? 0.001 : 0.019).rotation.x = -0.2;
    socket('chest', 'spine_01', b ? 0.445 : 1, 0, 0.004);
    if (b) this.parts.chest.scale.set(0.575, 0.507, 0.529);
    socket('sash', 'pelvis').rotation.x = -0.26;
    socket('sword', 'hand_r', b ? 0.52 : 0.716, 0.094, 0.01);
    for (const side of ['R', 'L'] as const) {
      const s = side.toLowerCase();
      socket(`upper${side}`, `upperarm_${s}`, b ? 1.12 : 1);
      socket(`boot${side}`, `foot_${s}`);
      socket(`arm${side}`, `lowerarm_${s}`, b ? 1 : 0.84);
      socket(`thigh${side}`, `thigh_${s}`);
      socket(`shin${side}`, `calf_${s}`);
      this.parts[`foot${side}`] = this.nodes['ball_' + s];
      this.parts[`hand${side}`] = this.nodes['hand_' + s];
      if (b) {
        this.nodes['upperarm_' + s].scale.set(1.1, 0.96, 1.09);
        this.nodes['thigh_' + s].scale.set(1.16, 0.871, 1.17);
      }
    }
    if (b) this.nodes.spine_01.scale.set(1.14, 1, 1.17);
    this.matrices = joints.map((j) => this.parts[j].matrixWorld);
  }
  private choose(v: CharacterView, right: boolean) {
    const a = v.anim;
    if (a === 'swipe') return light[v.comboIndex % 3];
    if (a === 'wallRun' || a === 'wallJump')
      return a === 'wallRun' ? `WallRun_${right ? 'R' : 'L'}_Loop` : `WallRun_Jump_${right ? 'R' : 'L'}`;
    if (a === 'climb') {
      const d = v.climbDir;
      if (!d || Math.hypot(d.x, d.y) < 0.1) return 'Climb_Idle_Loop';
      if (Math.abs(d.x) > Math.abs(d.y)) return d.x > 0 ? 'Climb_Right_Loop' : 'Climb_Left_Loop';
      return d.y > 0 ? 'Climb_Up_Loop' : 'Climb_Down_Loop';
    }
    if (a === 'windup') this.strike = this.boss ? 'Sword_Heavy_D' : 'Sword_Heavy_A';
    if (a === 'attack') this.strike = this.boss ? 'Sword_UpperCut' : 'Sword_Heavy_A';
    if (a === 'sweep' || a === 'slam' || a === 'thrust') this.strike = actions[a]!;
    if (a === 'windup' || a === 'attack' || a === 'recover') return this.strike;
    if (a === 'idle' && v.height < 1.3) return 'Crouch_Idle_Loop';
    return actions[a] ?? (this.boss ? 'Sword_Idle' : 'Idle_Loop');
  }
  private animate(v: CharacterView, dt: number, right: boolean) {
    const a = v.anim,
      name = this.choose(v, right),
      clip = this.lib.clips.get(name)!;
    const p = clamp(v.animProgress, 0, 1),
      speed = Math.hypot(v.vel.x, v.vel.z);
    let seconds = v.animTime * (this.boss ? 0.77 : 1);
    if (timed.has(a) || (a === 'alerted' && this.boss)) {
      let t = p;
      if (a === 'windup') t = p * 0.41;
      if (a === 'attack' || a === 'sweep' || a === 'slam' || a === 'thrust') t = 0.41 + p * 0.315;
      if (a === 'recover') t = 0.725 + p * 0.275;
      if (a === 'dodge') t *= 0.74;
      if (a === 'chargeSpin') t = 0.35 + p * 0.65;
      if (a === 'throw') t = p < 0.22 ? p * 2.09 : 0.46 + (p - 0.22) * 0.692;
      seconds = t * clip.duration;
    } else if (a === 'chargeWindup') seconds = clip.duration * (0.17 + 0.21 * v.charge);
    const changed = this.active?.getClip() !== clip;
    if (changed) {
      this.previous?.stop();
      this.previous = this.active;
      this.active = this.mixer.clipAction(clip).reset().play();
      this.active.paused = true;
      this.fade = this.previous && dt > 0 && !name.startsWith('WallRun') && v.height >= 1.3 ? 0 : 1;
    }
    const rate = gait[name];
    if (rate) {
      const pace = speed > 0.02 ? clamp(speed / (rate * this.scale), 0.18, 2.65) : 1;
      this.clock = changed ? v.animTime * pace : this.clock + dt * pace;
      seconds = this.clock;
    }
    this.fade = Math.min(1, this.fade + dt / (timed.has(a) ? 0.058 : 0.115));
    if (this.previous) {
      this.previous.setEffectiveWeight(1 - this.fade);
      if (this.fade === 1) {
        this.previous.stop();
        this.previous = undefined;
      }
    }
    const act = this.active!;
    act.setEffectiveWeight(this.fade);
    act.time =
      name.endsWith('_Loop') || (name === 'Sword_Idle' && a !== 'alerted')
        ? seconds % clip.duration
        : Math.min(seconds, clip.duration - 1e-5);
    this.mixer.update(0);
  }
  // Compute the contact support point on the actual skinned digits/soles,
  // not at a wrist or ankle. Temporarily translate in parent space and restore
  // before mixer sampling (constant keyframe tracks may skip a redundant write).
  private support(indices: number[], normal: T.Vector3) {
    let furthest = -Infinity;
    const pos = this.lib.skin.attributes.position;
    for (const i of indices) {
      this.point.fromBufferAttribute(pos, i);
      this.body.applyBoneTransform(i, this.point);
      furthest = Math.max(furthest, this.point.dot(normal));
    }
    return furthest;
  }
  private moveBone(bone: T.Object3D, axis: T.Vector3, dist: number) {
    const saved = this.restore.get(bone) ?? new T.Vector3();
    this.restore.set(bone, saved.copy(bone.position));
    this.toLocal.copy(bone.parent!.matrixWorld).invert();
    const delta = this.diff.copy(axis).multiplyScalar(dist).applyMatrix4(this.toLocal);
    bone.position.add(delta.sub(this.point.setFromMatrixPosition(this.toLocal)));
    bone.updateMatrixWorld(true);
  }
  private wallAxis = new T.Vector3();
  private fitWall(v: CharacterView, right: boolean) {
    const run = v.anim === 'wallRun',
      r = BODY_SIZE[v.kind].radius - 0.004;
    const axis = this.wallAxis.set(run ? (right ? -1 : 1) : 0, 0, run ? 0 : 1);
    const c = this.lib.contacts;
    if (run) {
      const foot = Math.max(this.support(c.foot_l, axis), this.support(c.foot_r, axis));
      const palm = this.support(right ? c.hand_r : c.hand_l, axis);
      this.scene.position.addScaledVector(axis, r - foot);
      this.scene.updateMatrixWorld(true);
      this.moveBone(this.nodes[right ? 'lowerarm_r' : 'lowerarm_l'], axis, foot - palm);
    } else {
      for (const key in c) {
        const bone = this.nodes[(key.startsWith('hand') ? 'lowerarm_' : 'calf_') + key.at(-1)];
        this.moveBone(bone, axis, r - this.support(c[key], axis));
      }
    }
  }
  private blade() {
    const sword = this.parts.sword;
    sword.rotation.set(0, 0, 0);
    sword.updateMatrixWorld(true);
    const base = sword.matrixWorld.elements[13];
    // The heavy impact brings the wrist right to the ground. Keep the guard
    // and pommel clear too, not just the sharpened end of the blade.
    if (base < 0.32) this.moveBone(this.nodes.lowerarm_r, up, 0.32 - base);
    const grip = this.point.setFromMatrixPosition(sword.matrixWorld);
    const tip = this.diff
      .set(0, 0.122, 1.059)
      .multiplyScalar(this.boss ? 1.85 : 1)
      .applyMatrix4(sword.matrixWorld);
    if (tip.y < 0.135) {
      const dy = 0.135 - grip.y;
      tip.sub(grip);
      const length = tip.length();
      const current = this.wallAxis.copy(tip).normalize();
      tip.y = 0;
      tip.setLength(Math.sqrt(Math.max(0.001, length * length - dy * dy)));
      tip.y = dy;
      const parent = sword.parent!.getWorldQuaternion(this.rot).invert();
      sword.quaternion.setFromUnitVectors(current.applyQuaternion(parent), tip.normalize().applyQuaternion(parent));
      sword.updateMatrixWorld(true);
    }
  }
  pose(v: CharacterView, dt: number) {
    for (const [bone, pos] of this.restore) bone.position.copy(pos);
    if (this.restoreRoar) {
      this.nodes.spine_01.quaternion.copy(this.chestRest);
      this.nodes.Head.quaternion.copy(this.headRest);
      this.restoreRoar = false;
    }
    if (this.restoreArm) {
      this.nodes.upperarm_r.quaternion.copy(this.shoulder);
      this.restoreArm = false;
    }
    const n = v.wallNormal,
      a = v.anim;
    const run = a === 'wallRun',
      climb = a === 'climb' || a === 'wallRunUp' || a === 'wallSlide' || a === 'ledgeHang';
    const right = !!n && n.x * Math.cos(v.yaw) - n.z * Math.sin(v.yaw) > 0;
    this.yaw = v.yaw;
    if (n && (run || climb)) this.yaw = yawOf(n) + (run ? ((right ? -1 : 1) * Math.PI) / 2 : Math.PI);
    if (a === 'throw' && v.aim) this.yaw = yawOf(v.aim);
    this.animate(v, dt, right);
    this.drawn = (armed.has(a) || this.boss) && a !== 'dead' && a !== 'assassinated';
    if (this.boss && a === 'alerted') this.roar(v.animProgress);
    this.scene.position.set(0, this.boss ? 0.035 : 0, 0);
    this.scene.scale.setScalar(this.scale);
    if (this.boss) {
      this.scene.scale.x *= 0.853;
      this.scene.scale.z *= 0.926;
    }
    this.parts.sash.rotation.x = v.height < 1.35 ? 0.62 : -0.26;
    this.scene.updateMatrixWorld(true);
    if (v.height < 1.35) {
      const high = this.parts.hood.matrixWorld.elements[13] + 0.186;
      if (high > v.height) this.scene.scale.y *= v.height / high;
      this.scene.updateMatrixWorld(true);
      const foot = this.support(this.lib.sole, this.wallAxis.copy(up).negate());
      this.scene.position.y = foot;
      this.scene.updateMatrixWorld(true);
    }
    if (n && (climb || run)) this.fitWall(v, right);
    else if (a === 'vault' || a === 'mantle' || a === 'slam') {
      const foot = this.support(this.lib.sole, this.wallAxis.copy(up).negate());
      this.scene.position.y = Math.min(0, foot + 0.065);
      this.scene.updateMatrixWorld(true);
    }
    if (a === 'throw' && v.aim && v.animProgress >= 0.18 && v.animProgress < 0.6) this.groundedAim(v);
    if (v.height < 1.35) this.parts.sash.matrixWorld.makeScale(0, 0, 0);
    if (a === 'slide')
      for (const j of ['hips', 'thighR', 'thighL', 'armR', 'armL'] as const)
        this.parts[j].matrixWorld.makeScale(0, 0, 0);
    if (this.drawn) this.blade();
    else this.parts.sword.matrixWorld.makeScale(0, 0, 0);
  }
  dispose() {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.scene);
    this.body.skeleton.dispose();
  }
}
