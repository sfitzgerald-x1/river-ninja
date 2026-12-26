import * as T from 'three';
import { Sorcerer } from './sorcerer';
import { Peony } from './peonyPose';
import { Guard } from './guard';
import { TempleDraw } from './draw';
import { meditate } from './meditation';
import { PlayerAbilities } from './abilities';
import { CampSeat } from './camp';
import { Drill, practise, practises } from './drill';
import { BerserkerPose } from './berserkerPose';
import { LieutenantPose } from './lieutenantPose';
import { GroundFit } from './ground';
import { DeathFall } from './fall';
import { UpperBlend } from './upper';
import {
  FIXED_DT,
  type CharacterKind,
  type CharacterView,
  type GameEvents,
  type AnimState,
  type GroundSampler,
} from '../../core/contract';
import { angleDiff, clamp, smoothstep, yawOf } from '../../core/math';
import { joints, type Costume, type Joint } from './model';
import { fitShinWrap } from './playerInk';
import { Disciplines, masterBlade } from './disciplines';
import { TempleCuts } from './templeCuts';
import { katanaPointY, bodyRadius, katanaPitch, katanaPointZ, masterPointZ, masterScale } from './dimensions';
import { Silks } from './silks';
import { Wanderer } from './wandererPose';
import { Ronin } from './ronin';
import { Wisp } from './wisp';
import { KingStep } from './kingStep';
import type { Library } from './library';
import { enemyTime, hop, stroke, swing, swipeTime } from './strikes';
import { Motion } from './motion';
import { Heavy } from './heavy';
import { towerTime, drawTowerGuard } from './towerEntrance';
import { Contacts, lowStride } from './contacts';
import { strafing } from './steps';
import { Bow, drawingBow } from './bow';
import { ArcherStep } from './archerStep';
import { ArcherLean, leanTarget } from './archerLean';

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
  sprintAttack: 'Sword_Dash',
  recoil: 'Sword_Idle',
  slideAttack: 'Slide_Exit',
  knockdown: 'Hit_Knockback',
  launched: 'Hit_Knockback',
  getUp: 'KipUp',
  berserk: 'Idle_Loop',
  wallRunUp: 'Climb_Up_Loop',
  wallSlide: 'Climb_Down_Loop',
  ledgeHang: 'Climb_Idle_Loop',
  wallCling: 'Climb_Idle_Loop',
  dropAttack: 'NinjaJump_Land',
  dropLand: 'NinjaJump_Land',
  portal: 'Crouch_Idle_Loop',
  leapStrike: 'Sword_Dash',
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
  finisher: 'Sword_Idle',
  finished: 'Death01',
  sweep: 'Sword_Heavy_A',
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
const slideTrim = ['hips', 'thighR', 'thighL', 'armR', 'armL'] as const;
// The cast replaces only the upper body, even in flight. Keep the motor gait.
function throwing(v: CharacterView) {
  return v.anim === 'throw' || (v.kind === 'player' && v.anim === 'cast' && !!v.aim);
}
const timed = new Set<AnimState>([
  'sprintAttack',
  'slideAttack',
  'knockdown',
  'launched',
  'getUp',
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
  'wallCling',
  'dropAttack',
  'dropLand',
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
  'recoil',
  'sprintAttack',
  'slideAttack',
  'swipe',
  'airSwipe',
  'chargeWindup',
  'chargeSpin',
  'assassinate',
  'finisher',
  'dropAttack',
  'dropLand',
  'windup',
  'attack',
  'leapStrike',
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
const stepKeys = [
  'anim',
  'animTime',
  'animProgress',
  'yaw',
  'telegraph',
  'attackPhase',
  'comboIndex',
  'footwork',
  'footworkT',
  'armourCracked',
  'stance',
  'lookYaw',
  'grounded',
  'castT',
] as const;

/** One independent mixer per cloned UAL skeleton. Bones live in actor space;
 * the root scene transform is applied only once, by the renderer. */
export class Rig {
  readonly scene: T.Object3D;
  readonly body: T.SkinnedMesh;
  readonly mixer: T.AnimationMixer;
  private active?: T.AnimationAction;
  private secondary?: T.AnimationAction;
  private bow?: Bow;
  private archerStep?: ArcherStep;
  private archerLean?: ArcherLean;
  private seat?: CampSeat;
  private blendFromSeat = false;
  ambushRise = false;
  readonly heavy?: Heavy;
  readonly king?: KingStep;
  private contacts = new Contacts();
  groundSampler?: GroundSampler;
  private ground?: GroundFit;
  private upper?: UpperBlend;
  private sliding = false;
  private trim = 1;
  private executed = false;
  private opener = -1;
  private prone = false;
  private openingPosition = new T.Vector3();
  private openingBank = new T.Quaternion();
  private openingYaw = 0;
  lowCut = false;
  // A sweep may still be in the standing part of its tumble. Judge by
  // the displayed height, not the restored capsule or the opener's name.
  get downed() {
    return this.executed ? this.prone : !!this.active && this.parts.hood.matrixWorld.elements[13] < 0.82;
  }
  get linkedSwipe() {
    return this.upper?.linkedSwipe;
  }
  private trimFrom = 1;
  private trimFade = 1;
  // Blend from the last displayed local pose, including any unfinished fade.
  // Dropping the oldest mixer action on walk → run → sprint caused a one-frame snap.
  private blend: { bone: T.Bone; from: T.Quaternion; pos: T.Vector3; raw: T.Quaternion; rawPos: T.Vector3 }[];
  private blended = false;
  private overlay?: { bone: T.Object3D; sample: T.Interpolant; rest: T.Quaternion }[];
  private layered = false;
  private fade = 0;
  private clock = 0;
  private lowRun = 0;
  private boss: boolean;
  private master: boolean;
  readonly guard?: Guard;
  private readonly templeDraw?: TempleDraw;
  readonly fall?: DeathFall;
  private disciplines?: Disciplines;
  private templeCuts?: TempleCuts;
  private swipeCue?: GameEvents['swipe'];
  readonly wanderer?: Wanderer;
  readonly ronin?: Ronin;
  readonly silks?: Silks;
  readonly motion?: Motion;
  readonly abilities?: PlayerAbilities;
  private reach: { joint: T.Object3D; margin: number }[] = [];
  private scale: number;
  private strike = 'Sword_Heavy_A';
  private clingYaw?: number;
  private launchYaw = 0;
  private nodes: Record<string, T.Object3D> = {};
  private point = new T.Vector3();
  private diff = new T.Vector3();
  private toLocal = new T.Matrix4();
  private rot = new T.Quaternion();
  private restore = new Map<T.Object3D, T.Vector3>();
  private shoulder = new T.Quaternion();
  private restoreArm = false;
  private throwLayer(p: number) {
    // UAL bones use fixed offsets below the pelvis. Sample absolute local
    // rotations only on the spine subtree; never pause or restart the gait.
    const clip = this.lib.clips.get('OverhandThrow')!;
    if (!this.overlay) {
      const upper = new Set<string>();
      this.nodes.spine_01.traverse((o) => upper.add(o.name));
      this.overlay = [];
      for (const track of clip.tracks) {
        const [name, channel] = track.name.split('.');
        if (channel === 'quaternion' && upper.has(name))
          this.overlay.push({
            bone: this.nodes[name],
            sample: track.InterpolantFactoryMethodLinear(),
            rest: new T.Quaternion(),
          });
      }
    }
    const weight = Math.min(1, p / 0.16, (1 - p) / 0.27);
    for (const { bone, sample, rest } of this.overlay) {
      rest.copy(bone.quaternion);
      bone.quaternion.slerp(this.rot.fromArray(sample.evaluate(p * clip.duration)), weight);
    }
    this.layered = true;
  }
  private chestRest = new T.Quaternion();
  private headRest = new T.Quaternion();
  private restoreTorso = false;
  private tilt(chest: number, head: number) {
    const { spine_01, Head } = this.nodes;
    this.chestRest.copy(spine_01.quaternion);
    this.headRest.copy(Head.quaternion);
    this.restoreTorso = true;
    spine_01.rotateX(chest);
    Head.rotateX(head);
  }
  // A preparatory dip, a sharp expansion and a long release over phase change.
  private roar(p: number) {
    const open = Math.sin(Math.PI * clamp((p - 0.16) / 0.84, 0, 1)) ** 0.63;
    const dip = Math.sin(Math.PI * clamp(p / 0.24, 0, 1));
    this.tilt(0.16 * dip - 0.33 * open, 0.13 * dip - open * (0.28 + 0.035 * Math.sin(p * 41)));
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
    const startAim = v.kind === 'player' ? (v.animProgress - 0.12) / 0.1 : 1;
    const weight = clamp(Math.min(startAim, (0.76 - v.animProgress) / 0.2), 0, 1);
    arm.quaternion.premultiply(this.rotation).slerp(this.shoulder, 1 - weight);
    arm.updateMatrixWorld(true);
  }
  private rotation = new T.Quaternion();
  readonly parts = {} as Record<Joint | 'handR' | 'handL' | 'footR' | 'footL', T.Object3D>;
  readonly matrices: T.Matrix4[];
  readonly sorcerer?: Sorcerer;
  readonly peony?: Peony;
  readonly wisp?: Wisp;
  private berserker?: BerserkerPose;
  private lieutenant?: LieutenantPose;
  yaw = 0;
  drawn = false;
  starCatch?: number;
  private chasing = false;
  private braceFoot?: T.Object3D;
  private brakeProgress = 0;
  private lastProgress = 0;
  private readonly bracePoint = new T.Vector3();
  private braceFloor = 0;
  private rollHeading?: number;
  private rollProgress = 0;
  private rollEnd?: T.Vector3;
  constructor(
    private lib: Library,
    kind: CharacterKind,
    private variant?: Costume,
    geometry?: T.BufferGeometry,
    reuse?: Rig,
  ) {
    if (variant === 'wisp') this.wisp = new Wisp();
    else if (kind === 'ninja' && variant !== 'heavy') this.ground = new GroundFit(variant ?? 'blade', geometry);
    // Reuse the expensive clone, bone texture and clip bindings, NOT the
    // pose controllers, plant locks, blends or attack/ability histories.
    if (reuse) {
      reuse.mixer.stopAllAction();
      reuse.mixer.time = 0;
      for (const part of Object.values(reuse.parts)) {
        if (part.name.startsWith('ink_')) part.removeFromParent();
      }
      lib.rewind(reuse.scene, reuse.body);
    }
    const { body, scene } = reuse ?? lib.instance();
    this.scene = scene;
    this.body = body;
    this.mixer = reuse?.mixer ?? new T.AnimationMixer(scene);
    this.boss = kind === 'shogun';
    this.master = this.boss && (!variant || variant === 'shogun');
    if (this.master) this.guard = new Guard();
    if (variant === 'shogun') this.templeDraw = new TempleDraw();
    const legacy = this.master && !variant;
    this.scale = legacy
      ? 1.325
      : this.master
        ? 0.975
        : variant === 'banditKing'
          ? 1.268
          : variant === 'dragonEmpress'
            ? 0.871
            : variant === 'hollowRonin'
              ? 0.934
              : 0.901;
    for (const bone of body.skeleton.bones) this.nodes[bone.name] = bone;
    if (kind === 'player') {
      this.upper = new UpperBlend(this.nodes.spine_01);
      this.abilities = new PlayerAbilities(this.nodes);
      this.fall = new DeathFall(body.geometry, geometry);
    }
    if (variant === 'sorceress') {
      this.scale = 1;
      this.peony = new Peony();
    }
    if (variant === 'wanderer') {
      this.scale = 0.98;
      this.wanderer = new Wanderer();
    }
    if (variant === 'lieutenant' || variant === 'berserker') {
      if (variant === 'lieutenant') this.lieutenant = new LieutenantPose();
      else this.berserker = new BerserkerPose();
      this.scale = 1.012;
      this.nodes.upperarm_l.scale.setScalar(1.075);
      this.nodes.upperarm_r.scale.setScalar(1.075);
    }
    if (variant === 'bandit' || this.berserker) this.seat = new CampSeat();
    if (variant === 'banditKing') this.king = new KingStep();
    if (variant === 'heavy') {
      this.scale = 1.099;
      this.heavy = new Heavy(this.nodes);
      this.nodes.upperarm_l.scale.setScalar(1.1);
      this.nodes.upperarm_r.scale.setScalar(1.1);
    } else if (!this.boss && !this.wisp && !this.berserker && !this.lieutenant) {
      this.motion = new Motion(this.nodes, kind === 'player');
    }
    this.blend = body.skeleton.bones.map((bone) => ({
      bone,
      from: new T.Quaternion(),
      pos: new T.Vector3(),
      raw: new T.Quaternion(),
      rawPos: new T.Vector3(),
    }));
    const socket = (name: Joint, parent: string, k = 1, y = 0, z = 0) => {
      const o = new T.Object3D();
      o.name = 'ink_' + name;
      this.nodes[parent].add(o);
      o.position.set(0, y, z);
      o.scale.setScalar(k);
      this.parts[name] = o;
      return o;
    };
    if (variant === 'sorcerer') this.sorcerer = new Sorcerer();
    if (variant === 'dragonEmpress') this.silks = new Silks();
    if (variant === 'hollowRonin') this.ronin = new Ronin();
    const b = this.master;
    socket(
      'hood',
      'Head',
      b ? 0.396 : this.sorcerer || this.peony ? 1 : variant === 'hollowRonin' ? 0.656 : 0.437,
      b ? -0.022 : 0.097,
      0.015,
    ).rotation.x = -0.155;
    socket('neck', 'neck_01', b ? 0.42 : 0.635, 0.036);
    socket('hips', 'pelvis', b ? 0.425 : 1, b ? 0.001 : 0.019).rotation.x = -0.2;
    socket('chest', 'spine_01', b ? 0.445 : 1, 0, 0.004);
    if (b) this.parts.chest.scale.set(legacy ? 0.358 : 0.397, 0.507, legacy ? 0.419 : 0.385);
    socket('sash', 'pelvis').rotation.x = -0.26;
    socket('sword', 'hand_r', b ? 0.52 : 0.716, 0.094, 0.01);
    socket('offhand', 'hand_l', 0.716, 0.094, 0.01);
    for (const side of ['R', 'L'] as const) {
      const s = side.toLowerCase();
      socket(`upper${side}`, `upperarm_${s}`, b ? 1.12 : 1);
      socket(`boot${side}`, `foot_${s}`);
      socket(`arm${side}`, `lowerarm_${s}`, b ? 1 : 0.84);
      socket(`thigh${side}`, `thigh_${s}`);
      socket(`shin${side}`, `calf_${s}`);
      this.parts[`foot${side}`] = this.nodes['ball_' + s];
      this.parts[`hand${side}`] = this.nodes['hand_' + s];
      if (this.king) {
        this.nodes['upperarm_' + s].scale.setScalar(1.16);
        this.parts.hood.scale.setScalar(0.49);
        this.nodes['thigh_' + s].scale.setScalar(1.095);
        this.parts[`boot${side}`].rotation.x = -0.535;
      }
      if (b) this.parts[`upper${side}`].scale.set(0.86, 1, 0.86);
    }
    if (b) {
      this.parts.hood.scale.setScalar(0.338);
      this.parts.neck.scale.setScalar(legacy ? 0.42 : 0.313);
      this.parts.hips.scale.set(legacy ? 0.275 : 0.342, 0.342, 0.342);
      // Reserve space for the plate or limb beyond each pivot. The horns
      // have the longest lever, so keep the kabuto close to the centre.
      const reserve = (joint: T.Object3D, margin: number) =>
        this.reach.push({ joint, margin: margin * (legacy ? 1.85 : 1) });
      for (const bone of body.skeleton.bones) {
        if (bone.name.startsWith('upperarm_')) reserve(bone, 0.168);
        else if (bone.name.startsWith('lowerarm_')) reserve(bone, 0.134);
        else if (bone.name.startsWith('hand_')) reserve(bone, 0.094);
        else reserve(bone, 0.064);
      }
      for (const joint of joints) {
        if (joint === 'sword' || !this.parts[joint]) continue;
        if (joint === 'hood' || joint === 'chest') reserve(this.parts[joint], 0.36);
        else if (joint === 'neck' || joint === 'hips') reserve(this.parts[joint], 0.28);
        else if (joint.startsWith('upper')) reserve(this.parts[joint], 0.168);
        else if (joint.startsWith('arm')) reserve(this.parts[joint], legacy ? 0.209 : 0.134);
        else reserve(this.parts[joint], 0.115);
      }
    }
    for (const key of ['bow', 'topString', 'bottomString', 'arrow'] as const) this.parts[key] = new T.Object3D();
    this.matrices = joints.map((j) => this.parts[j].matrixWorld);
  }
  // Create the common arrival bindings without playing anything. No pose,
  // sim clock or world position exists until the first real view arrives.
  prepare() {
    for (const name of ['Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop']) {
      const clip = this.lib.clips.get(name);
      if (clip) this.mixer.clipAction(clip);
    }
  }
  private choose(v: CharacterView, right: boolean) {
    const a = v.anim;
    // Even the Heavy must bypass his usual idle base on the kill tick.
    if (a === 'finished') return actions.finished!;
    if (this.peony?.floats(v)) return 'Idle_Loop';
    if (this.wanderer) return this.wanderer.clip(v) ?? actions[a] ?? 'Idle_Loop';
    if (this.fall?.active) return this.fall.clip;
    if (this.guard?.active || (this.guard?.planting && a === 'windup' && v.telegraph === 'slam')) return 'Idle_Loop';
    if (
      this.variant === 'shogun' &&
      (a === 'windup' || a === 'attack' || a === 'recover' || a === 'shadowStep' || a === 'rush' ||
        (a === 'sweep' && v.height > 2))
    )
      return 'Idle_Loop';
    // Airborne impacts and falls turn about the belt. Keep both boots
    // hanging until the landing instead of playing a grounded knockback.
    if (this.sorcerer && (a === 'idle' || (!v.grounded && (a === 'hurt' || a === 'stagger' || a === 'dead'))))
      return 'Idle_Loop';
    if (strafing(v)) return 'Sword_Idle';
    if (this.silks && a !== 'dead') return 'Idle_Loop';
    if (this.heavy && a !== 'dead' && a !== 'assassinated') return 'Idle_Loop';
    // The travelling clips turn through the victim and bury the kasa.
    // Keep the shoulders facing the target for the hand-led iai instead.
    if (
      this.variant === 'hollowRonin' &&
      (a === 'portal' || a === 'walk' || a === 'windup' || a === 'attack' || a === 'thrust' || a === 'recover')
    )
      return 'Idle_Loop';
    if (this.king && a !== 'dead') return 'Idle_Loop';
    if (this.berserker?.fighting(a) || this.lieutenant?.fighting(a)) return 'Idle_Loop';
    if (a === 'rush' || (a === 'windup' && v.telegraph === 'rush')) return 'Sword_Dash';
    if (a === 'levitate' || (a === 'cast' && !throwing(v))) return 'Idle_Loop';
    if (a === 'shadowStep') return 'Sword_Aerial_B';
    if (a === 'idle' && (this.variant === 'bandit' || this.boss)) return 'Idle_Loop';
    if (a === 'slideAttack' && v.animProgress >= 0.72) return 'Idle_Loop';
    if (a === 'sit') return 'GroundSit_Idle_Loop';
    if (a === 'standUp') return this.ambushRise ? 'Idle_Loop' : 'GroundSit_Exit';
    if (this.motion?.rolling) return 'Roll';
    if (stroke(a)) return 'Sword_Idle';
    if (a === 'swipe') return light[v.comboIndex % 3];
    if (a === 'wallJump' && this.clingYaw !== undefined) return 'NinjaJump_Idle_Loop';
    if (a === 'wallRun' || a === 'wallJump')
      return a === 'wallRun' ? `WallRun_${right ? 'R' : 'L'}_Loop` : `WallRun_Jump_${right ? 'R' : 'L'}`;
    if (this.contacts.clip) return this.contacts.clip;
    if (v.ninjaClass === 'archer') {
      if (drawingBow(v) || a === 'bowRelease') {
        this.strike = 'Idle_Loop'; // recover with the bow lowered
        if (leanTarget(v)) return this.strike;
        if (a === 'bowRelease') return v.comboIndex > 0 ? 'Bow_RapidShoot_Loop' : 'Bow_Shoot';
        return v.animProgress < 0.48 ? 'Bow_Notch' : 'Bow_Aim_Neutral';
      }
      if (a === 'throw') return (this.strike = 'OverhandThrow');
    }
    if (
      v.ninjaClass === 'phantom' &&
      ((a === 'windup' && v.telegraph !== 'throw') || a === 'attack' || a === 'leapStrike')
    )
      return (this.strike = 'Sword_Dash');
    if (this.castBase) return actions[this.castBase] ?? 'Idle_Loop';
    if (throwing(v) && v.kind === 'player') return actions[this.locomotion(v)] ?? 'Idle_Loop';
    if (a === 'windup') {
      const hint = v.telegraph;
      if (!hint) this.strike = 'Sword_Heavy_A';
      else if (hint === 'slash') this.strike = this.boss ? 'Sword_UpperCut' : 'Sword_Heavy_A';
      else this.strike = actions[hint as AnimState] ?? 'Sword_Heavy_A';
    }
    if (a === 'attack') this.strike = this.boss ? 'Sword_UpperCut' : 'Sword_Heavy_A';
    if (a === 'sweep' || a === 'slam' || a === 'thrust') this.strike = actions[a]!;
    if (a === 'windup' || a === 'attack' || a === 'recover') return this.strike;
    if (a === 'idle' && v.height < 1.3) return 'Crouch_Idle_Loop';
    return actions[a] ?? (this.boss ? 'Sword_Idle' : 'Idle_Loop');
  }
  private locomotion(v: CharacterView): AnimState {
    if (!v.grounded) return v.vel.y > 0 ? 'jump' : 'fall';
    const speed = Math.hypot(v.vel.x, v.vel.z);
    if (v.height < 1.3) return speed > 0.3 ? 'sneak' : 'crouch';
    if (speed < 0.3) return 'idle';
    if (speed <= 4) return 'walk';
    return speed > 9.5 || (speed > 8 && this.active?.getClip().name === actions.sprint) ? 'sprint' : 'run';
  }
  // Legacy POC views can omit the motor sample. Only those casts need
  // an estimated locomotion clock; live casts arrive here as their gait.
  private castBase?: AnimState;
  private baseTime = 0;
  private baseAnim?: AnimState;
  private sampledAt = 0;
  private previousY = 0;
  private previousVy = 0;
  private sampleBase(v: CharacterView, time: number) {
    const elapsed = Math.max(0, time - this.sampledAt);
    this.sampledAt = time;
    let base: AnimState | undefined;
    if (v.anim === 'cast' && v.aim) {
      base = this.locomotion(v);
      if (base === 'jump' && this.baseAnim === 'doubleJump') base = 'doubleJump';
    }
    this.castBase = base;
    if (!base) this.baseTime = v.animTime;
    else if (base === this.baseAnim) this.baseTime += elapsed;
    else {
      this.baseTime = 0;
      // A 30 Hz sample can lose the very first planted tick. If the
      // previous fall would already have crossed this floor on that tick,
      // keep the extra stride time rather than lagging until the next stop.
      if (
        v.grounded &&
        this.baseAnim === 'fall' &&
        elapsed > 1.5 * FIXED_DT &&
        this.previousY + this.previousVy * FIXED_DT <= v.pos.y
      )
        this.baseTime = elapsed - FIXED_DT;
    }
    this.previousY = v.pos.y;
    this.previousVy = v.vel.y;
    this.baseAnim = base ?? v.anim;
  }
  private strokeY = 0;
  private strokeZ = 0;
  private flight = 0;
  private landing = 0;
  private closing = 0;
  private animate(v: CharacterView, dt: number, right: boolean) {
    const a = v.anim,
      name = this.choose(v, right),
      clip = this.lib.clips.get(name)!;
    const p = clamp(v.animProgress, 0, 1),
      speed = Math.hypot(v.vel.x, v.vel.z);
    let seconds = this.castBase ? this.baseTime : v.animTime * (this.boss ? 0.77 : 1);
    const layer = throwing(v) && v.kind === 'player';
    const striking =
      a === 'attack' ||
      a === 'sweep' ||
      a === 'slam' ||
      a === 'thrust' ||
      a === 'bowRelease' ||
      (a === 'throw' && !layer);
    // A juggle changes vertical speed, not the launch clock. Recoil into a
    // tighter tuck with each impulse, then open out into KipUp's first pose.
    if (a === 'launched') {
      const tuck = 0.17 + 0.11 * smoothstep(0, 0.21, v.animTime) - 0.09 * smoothstep(0, 6, v.vel.y);
      this.flight += clamp(tuck - this.flight, -dt * 0.78, Math.min(0.055, dt * 1.33));
      // Do not replay the knockback clip's ground bounce in mid-air. Blend
      // into the first frame of the actual rise as the fall accelerates.
      const limit = Math.min(0.38, dt * 7.5);
      this.closing = this.ground?.approach(v, this.groundSampler) ?? -v.vel.y;
      this.landing += clamp(smoothstep(3, 8, this.closing) - this.landing, -limit, limit);
    } else this.flight = this.landing = 0;
    const fallenMage = (this.sorcerer ?? this.peony)?.fell && a === 'dead' && v.grounded;
    if (fallenMage) seconds = Math.max(1.23, v.animTime);
    // One breath across every spell: a new action must not restart the loop.
    // prepare() advances the clock after the clip; sample the same instant
    // here so a zero-dt hit stop cannot advance the fan by one idle frame.
    else if (this.peony && name === 'Idle_Loop') seconds = this.peony.clock + dt;
    else if (this.fall?.active) seconds = this.fall.seconds;
    else if (this.guard?.active) seconds = 0;
    else if (stroke(a) || a === 'finisher') seconds = 0.15;
    else if (this.executed) {
      // Death01 spends its first 700 ms standing. Reach the floor on
      // the cut, not after the hold; a swept target never visits that pose.
      const t = v.animTime;
      if (a === 'dead') seconds = 1.23 + t;
      else if (this.prone) seconds = 1.1 + 0.13 * smoothstep(0.23, 0.6, t);
      else seconds = 0.52 + 0.25 * smoothstep(0.18, 0.34, t) + 0.46 * smoothstep(0.27, 0.6, t);
    } else if (this.heavy && name === 'Idle_Loop') seconds = 0; // Heavy owns the stride and breath across actions.
    // The silks supply the breathing motion. Stay on the held shoulder
    // frame across charge resets so the VFX palm does not drift with IK.
    else if (this.silks && name === 'Idle_Loop' && !v.grounded) seconds = 1.35 * 0.77;
    else if (a === 'wallCling') seconds = 0;
    // Strike with the hips still low. Slide_Exit ends in a running stride;
    // leave it early and rise onto the same two world-space plants instead.
    else if (a === 'slideAttack') seconds = 0.698 * smoothstep(0.17, 0.73, p) * clip.duration;
    else if (a === 'sprintAttack') {
      const dash = 0.11 + 0.1 * smoothstep(0.035, 0.25, p);
      seconds = (dash + 0.79 * smoothstep(0.26, 1, p)) * clip.duration;
    } else if (a === 'launched') seconds = this.flight * clip.duration;
    else if (a === 'knockdown') {
      // The opening tumble has both boots above the hips. Cut the secondary
      // bounce short and hold the final supine pose until mechanics says rise.
      seconds = (0.045 + 0.38 * smoothstep(0, 0.48, p) + 0.575 * smoothstep(0.48, 0.75, p)) * clip.duration;
    } else if (a === 'getUp') seconds = (0.72 * p + 0.28 * smoothstep(0.74, 1, p)) * clip.duration;
    else if (a === 'shadowStep') seconds = (0.07 + 0.38 * p) * clip.duration;
    else if (a === 'rush' && name === 'Sword_Dash') {
      const plant = v.plantAt ?? 0;
      const travel = Math.max(0, p - plant) / Math.max(0.001, 1 - plant);
      seconds = (0.121 * (plant > 0 ? smoothstep(0, plant, p) : 1) + 0.143 * travel) * clip.duration;
    } else if (a === 'windup' && v.telegraph === 'rush') seconds = 0.121 * smoothstep(0, 0.65, p) * clip.duration;
    // The first tenth of NinjaJump_Land unfolds the knees from a tuck.
    // Use it during the dive; leave the compression and rise for impact.
    else if (a === 'dropAttack') seconds = 0.096 * smoothstep(0.55, 1, p) * clip.duration;
    else if (a === 'dropLand') seconds = (0.096 + 0.81 * smoothstep(0.055, 1, p)) * clip.duration;
    else if (a === 'standUp') seconds = this.ambushRise ? v.animTime : p * clip.duration;
    else if (a === 'leapStrike') seconds = clip.duration * (0.065 + 0.16 * p);
    else if (this.contacts.clip) seconds = this.contacts.sample * clip.duration;
    else if (name.startsWith('Bow_')) {
      if (name === 'Bow_Notch') seconds = p * clip.duration;
      else if (a === 'windup' || a === 'bowDraw') seconds = 0;
      else if (name === 'Bow_RapidShoot_Loop') seconds = p * clip.duration;
      else seconds = 0.55 * p * clip.duration;
    } else if ((!layer && timed.has(a) && name !== 'Idle_Loop') || (a === 'alerted' && this.boss)) {
      let t = p;
      if (a === 'swipe' || a === 'airSwipe') t = swipeTime(p, v.comboIndex, a === 'airSwipe');
      if (a === 'windup' || striking || a === 'recover') t = enemyTime(name, a, p);
      if (a === 'dodge') t = this.motion?.dodgePhase(p) ?? t * 0.74;
      if (a === 'chargeSpin') {
        const draw = 0.17 + 0.21 * clamp(v.charge, 0, 1);
        t = 0.35 + p * 0.65 + (draw - 0.35) * (1 - smoothstep(0, 0.18, p));
      }
      seconds = t * clip.duration;
    } else if (a === 'chargeWindup') {
      // Freeze at the exact draw frame that begins the spin. The lower body
      // is driven separately by displacement; no looping run under the draw.
      seconds = clip.duration * (0.17 + 0.21 * clamp(v.charge, 0, 1));
    }
    if (this.motion?.rolling) seconds = this.motion.rollPhase * clip.duration;
    if (this.starCatch !== undefined) seconds = 0; // stationary stance under the wrist flick
    const leaning = leanTarget(v);
    if (leaning) seconds = 0;
    const changed = this.active?.getClip() !== clip;
    const seal = this.variant === 'shogun' && v.height > 2 && a === 'sit';
    if (seal) seconds = 0;
    if (changed || this.blended) {
      for (const { bone, from, pos, raw, rawPos } of this.blend) {
        if (changed && !this.fall?.active && !this.executed && !this.lowRun) {
          from.copy(bone.quaternion);
          pos.copy(bone.position);
        }
        if (this.blended) {
          bone.quaternion.copy(raw);
          bone.position.copy(rawPos);
        }
      }
    }
    if (changed) {
      // Switching between opposite walls in a single sample is a teleport,
      // not a transition: never blend a right-hand plant into a left one.
      const swapped = a === 'wallRun' && this.active?.getClip().name.startsWith('WallRun_');
      this.fade = this.active && dt > 0 && !striking && !swapped && a !== 'wallCling' && a !== 'dropLand' ? 0 : 1;
      this.secondary?.stop();
      this.secondary = undefined;
      this.active?.stop();
      this.active = this.mixer.clipAction(clip).reset().play();
      this.active.paused = true;
      this.active.weight = 1;
    }
    const rate = gait[name];
    if (v.kind === 'player' && a === 'sneak' && v.grounded && v.height < 1.35) {
      // Leave a margin for diagonal travel: hypot can round just above 2.2.
      const target = smoothstep(2.21, 4.2, speed);
      const step = dt / 0.1;
      this.lowRun = changed ? target : this.lowRun + clamp(target - this.lowRun, -step, step);
    } else this.lowRun = 0;
    if (rate) {
      let pace = speed > 0.02 ? clamp(speed / (rate * this.scale), 0.18, 2.65) : 1;
      if (this.lowRun) pace += this.lowRun * (clip.duration * speed / lowStride - pace);
      this.clock = changed ? (this.castBase ? this.baseTime : v.animTime) * pace : this.clock + dt * pace;
      seconds = this.clock;
    }
    // Don't stand the hips up under a seated chest on the first frame of
    // an interrupted slide. The plant schedule still follows attack time.
    const leavingSlide = this.sliding && a !== 'slide' && a !== 'slideAttack';
    if (!leavingSlide && (!this.motion?.continuing || this.motion.dodgeFraction(p) > 0)) {
      // Road standUp holds progress at zero: rise from the actual crouch over the tell.
      // Combat already accelerates animTime and progress. Only the mixer's
      // real-time draw needs the rate; never multiply the sampled arc again.
      const swingDt = v.attackPhase || a === 'swipe' || a === 'airSwipe' ? dt * (v.attackRate ?? 1) : dt;
      const advance = swingDt / (this.ambushRise ? 0.46 : this.motion?.rolling ? 0.037 : timed.has(a) ? 0.058 : 0.115);
      this.fade = Math.min(1, this.fade + (this.upper?.clipStep(advance) ?? advance));
    }
    // A delayed render may sample the action for the first time at impact.
    if (a === 'swipe' || a === 'airSwipe' || a === 'dropAttack') this.fade = Math.max(this.fade, Math.min(1, p / 0.16));
    if (fallenMage) this.fade = 1; // never stand up into the opening of Death01 on impact
    // He teleports between poses; never crossfade a seated pelvis into the gate guard.
    if (seal || (this.variant === 'shogun' && v.height > 2 && changed && this.blendFromSeat)) this.fade = 1;
    this.blendFromSeat = seal;
    if (a === 'drill' && this.drill) {
      this.fade = 1;
      seconds = 0; // Absolute yard clock, not a second idle loop under the plants.
    }
    if (leaning) this.fade = 1; // the lean supplies its own transition from the planted idle
    if (this.fall?.active) this.fade = this.fall.weight;
    if (this.executed) {
      this.fade =
        a === 'dead' || this.opener < 0
          ? 1
          : smoothstep(Math.max(this.opener, this.prone ? 0.2 : 0.04), this.prone ? 0.53 : 0.34, v.animTime);
    }
    const act = this.active!;
    act.time =
      name.endsWith('_Loop') || (name === 'Sword_Idle' && a !== 'alerted')
        ? seconds % clip.duration
        : Math.min(seconds, clip.duration - 1e-5);
    if (a === 'launched' || name === 'Bow_Aim_Neutral' || (name.startsWith('Bow_') && a === 'bowRelease')) {
      const pitch = v.aim?.y ?? 0;
      const target = this.lib.clips.get(a === 'launched' ? 'KipUp' : pitch > 0 ? 'Bow_Aim_Up' : 'Bow_Aim_Down')!;
      if (this.secondary?.getClip() !== target) {
        this.secondary?.stop();
        this.secondary = this.mixer.clipAction(target).reset().play();
        this.secondary.paused = true;
      }
      const w =
        a === 'launched' ? this.landing : clamp(Math.abs(pitch) / 0.55, 0, 1) * (a === 'bowRelease' ? 1 - p : 1);
      act.weight = 1 - w;
      this.secondary.weight = w;
    } else if (this.secondary) {
      this.secondary.stop();
      this.secondary = undefined;
      act.weight = 1;
    }
    this.mixer.update(0);
    this.blended = this.fade < 1;
    if (this.blended) {
      const weight =
        a === 'skid' || a === 'sprintAttack' || a === 'slideAttack' ? smoothstep(0, 1, this.fade) : this.fade;
      for (const { bone, from, pos, raw, rawPos } of this.blend) {
        raw.copy(bone.quaternion);
        rawPos.copy(bone.position);
        bone.quaternion.slerp(from, 1 - weight);
        bone.position.lerp(pos, 1 - weight);
      }
    }
    if (layer && a === 'throw') this.throwLayer(p);
    this.motion?.apply(v, act.time / clip.duration, right, this.fade, name === actions.run);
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
  skinFloor(normal: T.Vector3) {
    const axis = this.wallAxis.copy(normal).negate(),
      c = this.lib.contacts;
    return -Math.max(
      this.support(c.foot_l, axis),
      this.support(c.foot_r, axis),
      this.support(c.hand_l, axis),
      this.support(c.hand_r, axis),
    );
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
      r = bodyRadius(v) - 0.004;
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
        if (v.anim === 'wallCling' && key === 'hand_l') continue;
        this.moveBone(bone, axis, r - this.contacts.clearance(key) - this.support(c[key], axis));
      }
      if (v.kind === 'player' && v.anim === 'wallRunUp') {
        fitShinWrap(this.parts.shinL.matrixWorld, r);
        fitShinWrap(this.parts.shinR.matrixWorld, r);
      }
    }
  }
  // The attack clips contain their own step and deep lunge. Mechanics already
  // move the collision centre. Keep the weight over the hips and brace the
  // upper body, rather than shrinking the entire costume during the strike.
  private brace(grounded: boolean) {
    // The shortened leg bones change sole height differently in each clip.
    // Allow for the two-centimetre sole of the armoured boot.
    if (grounded) this.scene.position.y += this.support(this.lib.sole, this.wallAxis.copy(up).negate()) + 0.02;
    const base = this.point.setFromMatrixPosition(this.parts.hips.matrixWorld);
    const lean = this.diff.setFromMatrixPosition(this.parts.hood.matrixWorld).sub(base);
    this.scene.position.x = -base.x * 0.69;
    this.scene.position.z = -base.z * 0.69;
    const spine = this.nodes.spine_01;
    const parent = spine.parent!.getWorldQuaternion(this.rot).invert();
    this.chestRest.copy(spine.quaternion);
    this.headRest.copy(this.nodes.Head.quaternion);
    this.restoreTorso = true;
    const alpha = clamp((Math.hypot(lean.x, lean.z) - 0.14) * 1.4, 0, 0.24);
    this.rotation.setFromUnitVectors(
      lean.normalize().applyQuaternion(parent),
      this.wallAxis.copy(up).applyQuaternion(parent),
    );
    spine.quaternion.premultiply(this.rotation).slerp(this.chestRest, 1 - alpha);
    this.scene.updateMatrixWorld(true);
  }
  // Retarget reach in actor space, after the last world matrix update. Ease
  // extremities in towards the body without scaling the katana or the plates.
  private fitReach(v: CharacterView) {
    const { handR, sword } = this.parts;
    const grip = this.point.setFromMatrixPosition(handR.matrixWorld);
    const size = masterScale(v);
    const body = bodyRadius(v);
    const extension = this.disciplines
      ? Math.max(this.disciplines.extension, this.disciplines.rushArm, this.guard?.drawFreedom ?? 0)
      : 0;
    for (const { joint, margin } of this.reach) {
      // The long stride already plants the ankle outside the combat radius.
      // Pulling only the knee back detaches the greave and inverts the bend.
      if (
        this.guard?.onMarch &&
        (joint === this.parts.shinL || joint === this.parts.shinR || joint === this.nodes.calf_l || joint === this.nodes.calf_r)
      ) continue;
      const limit = Math.max(0.059 * size, body - margin * size);
      const e = joint.matrixWorld.elements;
      const radius = Math.hypot(e[12], e[14]);
      const edge = limit * 0.78;
      if (radius <= edge) continue;
      let k = (edge + (limit - edge) * Math.tanh((radius - edge) / (limit - edge))) / radius;
      // Allow the attacking arm to extend beyond the hurt cylinder, not
      // just the hilt. Keep the feet, mantle and helmet fitted as usual.
      if (
        this.variant === 'shogun' &&
        extension &&
        (joint === handR ||
          joint === handR.parent ||
          joint === handR.parent!.parent ||
          joint === this.parts.armR ||
          joint === this.parts.upperR)
      )
        k = 1 - (1 - k) * (1 - extension) ** 2;
      // The guard solves in world space. Ease the radius constraint back
      // in with the support release rather than snapping both shoes inward.
      if (
        joint === this.parts.footR ||
        joint === this.parts.footL ||
        joint === this.nodes.foot_r ||
        joint === this.nodes.foot_l ||
        joint === this.parts.bootR ||
        joint === this.parts.bootL
      )
        k = 1 + (k - 1) * this.guard!.footFit;
      e[12] *= k;
      e[14] *= k;
    }
    // Translate the hilt with the wrist; the blade must still reach the player.
    const offset = this.diff.setFromMatrixPosition(sword.matrixWorld).sub(grip);
    sword.matrixWorld.setPosition(grip.setFromMatrixPosition(handR.matrixWorld).add(offset));
  }
  // Fold the ankles across one another for agura, then open the knees
  // back into the UAL foot plants before the hips leave the ground.
  private seated(v: CharacterView) {
    const fold = v.anim === 'sit' ? 1 : 1 - smoothstep(0.02, 0.33, v.animProgress);
    if (!fold && (!this.seat || v.animProgress >= 0.51)) return;
    for (let s = -1; s <= 1; s += 2) {
      const hand = s < 0 ? this.nodes.hand_r : this.nodes.hand_l;
      const wrist = this.point.setFromMatrixPosition(hand.matrixWorld);
      const goal = this.diff.set(0.245 * s, 0.285, this.scene.position.z - 0.117);
      const pole = this.wallAxis.set(s, -0.65, 0);
      const reach = this.seat
        ? this.seat.hand(goal, s, pole)
        : v.anim === 'sit'
          ? 1
          : 1 - smoothstep(0, 0.16, v.animProgress);
      if (reach) this.contacts.solve(hand, wrist.lerp(goal, reach), false, pole);
      if (!fold) continue;
      const foot = s < 0 ? this.nodes.foot_r : this.nodes.foot_l;
      const ankle = this.point.setFromMatrixPosition(foot.matrixWorld);
      ankle.lerp(
        this.diff.set(-s * 0.042, s < 0 ? 0.102 : 0.166, this.scene.position.z + (s < 0 ? 0.081 : 0.045)),
        fold,
      );
      this.contacts.solve(foot, ankle, false, this.wallAxis.set(s, 0.36, 0.48));
      foot.parent!.getWorldQuaternion(this.rot);
      this.rotation.setFromAxisAngle(this.wallAxis.copy(up).applyQuaternion(this.rot.invert()), -s * fold * 1.54);
      foot.quaternion.premultiply(this.rotation);
      foot.updateMatrixWorld(true);
    }
  }
  // GroundSit_Exit plants the right palm behind the hip before pushing up.
  // Lay the katana there, edge out, then follow the socket as the palm lifts.
  private readonly seatRoll = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 0, 1), Math.PI / 2);
  private restingBlade(v: CharacterView) {
    const p = v.anim === 'sit' ? 0 : v.animProgress;
    const blade = this.parts.sword.matrixWorld;
    blade.decompose(this.point, this.rot, this.diff);
    const take = clamp((p - 0.16) / 0.086, 0, 1);
    this.point.lerp(this.wallAxis.set(-0.306, 0.072, this.scene.position.z - 0.444), 1 - take);
    this.point.y = Math.max(0.072, this.point.y);
    const draw = clamp((p - 0.382) / 0.35, 0, 1);
    // Rest the curved blade on its flat, with the tip clear of the floor.
    this.rotation.setFromAxisAngle(up, -0.77);
    this.rotation.multiply(this.seatRoll);
    this.rot.slerp(this.rotation, 1 - draw * draw * (3 - 2 * draw));
    blade.compose(this.point, this.rot, this.diff);
    this.parts.sash.matrixWorld.makeScale(0, 0, 0);
    // The split tails would otherwise hang through the ground under the seat.
    if (p < 0.54) this.parts.hips.matrixWorld.makeScale(0, 0, 0);
    this.seat?.props(this, p);
  }
  // A short three-point catch. Load the low leg under the pelvis, keep the
  // high palm on the wall and throw the free arm back for the turn.
  private kick(v: CharacterView) {
    const holding = v.anim === 'wallCling';
    const load = holding ? smoothstep(0, 0.11, v.animTime) : 1 - smoothstep(0, 0.084, v.animTime);
    const release = holding ? 0 : smoothstep(0, 0.12, v.animTime);
    const { handL, handR } = this.parts;
    this.scene.position.y -= 0.103 * load;
    this.scene.position.z -= 0.056 * (1 - release);
    this.scene.updateMatrixWorld(true);
    if (release === 1) return;
    this.contacts.solve(
      handL,
      this.point.set(0.46, 1.06 - 0.21 * load, -0.37).lerp(this.diff.setFromMatrixPosition(handL.matrixWorld), release),
      false,
      this.wallAxis.set(1, 0, -1),
    );
    const free = holding ? 0 : smoothstep(0, 0.073, v.animTime);
    if (free < 1) {
      this.contacts.solve(
        handR,
        this.point.set(-0.27, 1.54, 0.27).lerp(this.diff.setFromMatrixPosition(handR.matrixWorld), free),
      );
      const highFoot = this.nodes.foot_l;
      this.contacts.solve(
        highFoot,
        this.point.set(0.36, 0.59, 0.19).lerp(this.diff.setFromMatrixPosition(highFoot.matrixWorld), free),
      );
    }
    const foot = this.nodes.foot_r;
    const drive = holding ? 0 : Math.sin(Math.PI * release);
    this.contacts.solve(
      foot,
      this.point
        .set(-0.21, 0.22, 0.19)
        .lerp(this.diff.setFromMatrixPosition(foot.matrixWorld), release)
        .addScaledVector(this.wallAxis.set(0, -0.06, 0.43), drive),
    );
  }
  // Combat faces both roots. The lunge is already in the published position;
  // load over the back foot, cut through centre and recoil over the front knee.
  private execution(v: CharacterView) {
    if (v.anim === 'finisher') {
      const p = v.animProgress;
      const load = smoothstep(0, 0.19, p);
      const pass = smoothstep(0.2, 0.58, p);
      const drive = load * (1 - smoothstep(0.59, 1, p));
      const through = Math.sin(Math.PI * pass);
      this.tilt(drive * 0.19 + through * (this.lowCut ? 0.71 : 0.33), -drive * 0.18);
      this.nodes.spine_01.rotateY((pass - 0.5) * 1.45 * drive);
      this.scene.position.y -= 0.16 * drive - 0.05 * pass * drive;
      this.scene.position.z += 0.27 * through;
    } else {
      // The dead receiver's progress covers its *whole* corpse lifetime.
      // Its own animTime starts at the same hit as the player's 600 ms cut.
      const t = v.animTime;
      if (this.fade < 1) {
        this.scene.position.lerp(this.openingPosition, 1 - this.fade);
        this.scene.quaternion.slerp(this.openingBank, 1 - this.fade);
        this.yaw += angleDiff(this.yaw, this.openingYaw) * (1 - this.fade);
      }
      const impact = smoothstep(0.235, 0.31, t) * (1 - smoothstep(0.31, 0.44, t));
      if (this.prone) {
        this.scene.position.y += 0.07 * impact;
        this.nodes.spine_01.rotateZ(0.21 * impact);
        return;
      }
      const flinch = 0.45 * impact;
      const ready = smoothstep(0.04, 0.17, t) * (1 - smoothstep(0.23, 0.38, t));
      this.tilt(0.31 * ready - 0.95 * flinch, -0.28 * flinch);
      this.nodes.spine_01.rotateZ((this.variant === 'bandit' ? -1 : 1) * 0.43 * flinch);
      this.scene.position.y -= (this.variant === 'heavy' ? 0.12 : 0.065) * ready;
      this.scene.position.z += 0.11 * ready;
    }
  }

  private fold(v: CharacterView) {
    const t = v.animTime;
    const open = smoothstep(0.16, 0.3, t);
    const drop = smoothstep(0.31, 0.45, t);
    const heavy = this.variant === 'heavy';
    const bandit = this.variant === 'bandit';
    const bow = this.variant === 'archer';
    if (this.prone) return;
    const enter = smoothstep(0.04, 0.18, t) * (1 - smoothstep(0.33, 0.45, t));
    for (let i = 0; enter && i < 2; i++) {
      const side = i ? 1 : -1;
      const ankle = i ? this.nodes.foot_l : this.nodes.foot_r;
      this.point.setFromMatrixPosition(ankle.matrixWorld);
      if (v.grounded) {
        this.point.lerp(this.diff.set(side * (heavy ? 0.25 : 0.18), heavy ? 0.11 : 0.09, side * 0.15 - 0.1), enter);
        this.contacts.solve(ankle, this.point, false, this.wallAxis.set(side * 0.48, 0, 1));
      }
      const hand = i ? this.parts.handL : this.parts.handR;
      const flare = open * (1 - drop);
      const lift = bow && i ? 0.23 : bandit && !i ? 0.34 : 0;
      this.point
        .setFromMatrixPosition(hand.matrixWorld)
        .lerp(
          this.diff.set(
            side * (0.22 + (heavy ? 0.72 : 0.5) * flare + (bow && i ? 0.23 : 0)),
            (heavy ? 1.11 : 0.99) + (0.27 + lift) * flare - 0.54 * drop,
            0.32 - 0.59 * flare + 0.12 * drop,
          ),
          enter,
        );
      this.contacts.solve(hand, this.point, false, this.wallAxis.set(side, -0.43, -0.48));
    }
    if (heavy || bandit) {
      const hand = this.point.setFromMatrixPosition(this.parts.handR.matrixWorld);
      // The guard is spent: swing steel out of the gap between the actors
      // instead of pointing it at the player's head during the approach.
      const dir = this.diff.set(-0.62, -0.51 + 0.58 * open - 0.46 * drop, -0.75).normalize();
      const k = (heavy ? 1.05 : 0.72) * (1 - smoothstep(0.45, 0.58, t));
      this.parts.sword.matrixWorld.compose(
        hand.addScaledVector(dir, 0.059 * k),
        this.rotation.setFromUnitVectors(this.wallAxis.set(0, 0, 1), dir),
        this.diff.setScalar(k),
      );
    }
  }
  // Reverse grip: drive the tip first and unfold into a low three-quarter
  // guard on the way back up. The same final dive pose starts both recoveries.
  private plunge(v: CharacterView) {
    const landing = v.anim === 'dropLand';
    const p = v.animProgress;
    const draw = landing ? smoothstep(0.22, 0.96, p) : 0;
    const tuck = landing ? 0 : 1 - smoothstep(0.5, 1, p);
    const { handR, sword } = this.parts;
    const wrist = this.point.set(-0.32, 0.704 - 0.084 * tuck + 0.156 * draw, 0.48 - 0.29 * draw);
    this.contacts.solve(handR, wrist, false, this.diff.set(-1, 0.2, -0.25));
    handR.quaternion
      .copy(handR.parent!.getWorldQuaternion(this.rot).invert())
      .multiply(this.rotation.setFromUnitVectors(up, this.diff.set(0.7, -0.27, 0.65).normalize()));
    handR.updateMatrixWorld(true);
    const grip = this.point.setFromMatrixPosition(handR.matrixWorld);
    grip.x += 0.056;
    grip.z += 0.059;
    const pitch = 1.56 - 1.39 * draw;
    this.rot.setFromAxisAngle(this.diff.set(1, 0, 0), pitch);
    sword.matrixWorld.compose(grip, this.rot, this.diff.setScalar(this.scale * sword.scale.x));
  }
  // Only combat knows that *all* targets deflected the swing. Never start
  // this from a deflect event (arrows and mixed cleaves also emit one).
  private bounce(kick: number) {
    const { handR } = this.parts;
    this.contacts.solve(
      handR,
      this.point.set(-0.32 - 0.18 * kick, 0.99 + 0.49 * kick, 0.42 - 0.35 * kick),
      false,
      this.diff.set(-1, -0.62, -0.43),
    );
    this.gripBlade(this.wallAxis.set(-0.43 - 0.29 * kick, 0.28 + 0.63 * kick, 0.87 - 1.33 * kick).normalize());
  }

  // A chase can end on either shoe. Remember the last drawn contact before
  // undoing its IK; don't use the parry velocity (already zero) or star count.
  private catchStride(v: CharacterView) {
    const cue = v.anim === 'recoil' && v.starEvade?.kind === 'parry' ? v.starEvade : undefined;
    // The blade answers every new cue. The legs only follow forward
    // progress, even if another throw resets both clocks mid-step.
    const progress = Math.max(v.animProgress, cue?.t ?? 0);
    const p = this.bracePoint;
    if (!cue || !v.grounded) this.braceFoot = undefined;
    else if (this.braceFoot) {
      this.brakeProgress += Math.max(0, progress - this.lastProgress);
      if (this.brakeProgress >= 0.83) this.braceFoot = undefined;
    } else if (this.chasing && progress < 0.2 && p.distanceToSquared(v.pos) < 0.36) {
      const { footL, footR } = this.parts;
      const l = this.point.setFromMatrixPosition(footL.matrixWorld);
      const r = this.diff.setFromMatrixPosition(footR.matrixWorld);
      const left = Math.min(l.y, r.y) < 0.06 ? l.y < r.y : l.z > r.z;
      this.braceFoot = left ? footL : footR;
      this.brakeProgress = progress;
      // Turn the stored run origin into a world-space shoe offset. Only
      // shorten the reach in flight; never pull a plant back into stance.
      p.sub(v.pos).add((left ? l : r).applyAxisAngle(up, this.yaw));
      // The body can already be on the lower tread while the trailing
      // shoe is still planted above it. Measure flight at the shoe.
      const floor = () => {
        const { x, y, z } = v.pos;
        const h = this.groundSampler?.(x + p.x, z + p.z, y)?.y ?? y;
        return clamp(h - y, 0, 0.4);
      };
      this.braceFloor = floor();
      const height = p.y;
      if (height - this.braceFloor > 0.06 && p.x * p.x + p.z * p.z > 0.33 ** 2) {
        p.setY(0).setLength(0.33);
        this.braceFloor = floor();
      }
      p.y = this.braceFloor + clamp(height - this.braceFloor, 0.015, 0.28);
    }
    this.lastProgress = progress;
    this.chasing = v.anim === 'run' && v.grounded && v.vel.x ** 2 + v.vel.z ** 2 > 9;
    if (this.chasing) p.copy(v.pos);
  }

  // Bring the free foot down first. Only then can the support step out
  // into the ordinary guard. Both corrections are gone before the cut.
  private brakeFeet(t: number) {
    const toe = this.braceFoot!, ankle = toe.parent!, shin = ankle.parent!;
    const foot = this.diff.setFromMatrixPosition(toe.matrixWorld);
    const goal = this.point.setFromMatrixPosition(ankle.matrixWorld).sub(foot);
    const target = this.wallAxis.copy(this.bracePoint).applyAxisAngle(up, -this.yaw);
    target.y += (this.braceFloor + 0.015 - target.y) * smoothstep(0, 0.19, t);
    target.lerp(foot, smoothstep(0.41, 0.79, t));
    // Lift before moving back, set down only after all travel ends.
    target.y += 0.09 * Math.sin(Math.PI * clamp((t - 0.36) / 0.47, 0, 1));

    // A sharp turn can swing the heel beyond knee reach. Pivot the heel
    // about the planted ball just enough to bring the ankle within reach.
    const shoe = goal.length(), scale = shoe / toe.position.length();
    const reach = (shin.position.length() + ankle.position.length()) * scale - 0.001;
    const hip = foot.setFromMatrixPosition(shin.parent!.matrixWorld).sub(target);
    let orientation: T.Quaternion | undefined;
    let shift: T.Vector3 | undefined;
    if (goal.distanceToSquared(hip) > reach * reach) {
      const span = hip.length();
      const limit = clamp((span * span + shoe * shoe - reach * reach) / (2 * span * shoe), -1, 1);
      const turn = this.rot.setFromUnitVectors(goal.normalize(), hip.normalize());
      const angle = turn.angleTo(this.rotation.identity());
      turn.rotateTowards(this.rotation, Math.max(Math.acos(limit), angle - 0.9));
      goal.applyQuaternion(turn).multiplyScalar(shoe);
      orientation = ankle.getWorldQuaternion(this.rotation).premultiply(turn);
      // At 30 Hz the last quarter metre of travel can outrun even the
      // extended boot. Let the hips absorb only the remaining distance.
      const length = hip.multiplyScalar(span).sub(goal).length();
      if (length > reach + 0.0001) {
        shift = hip.setLength(-Math.min(0.1, length - reach));
        this.scene.position.add(shift);
        this.scene.updateMatrixWorld(true);
      }
    }
    this.contacts.solve(ankle, goal.add(target), true, undefined, orientation);

    if (t >= 0.36 && !shift) return;
    const free = toe === this.parts.footL ? this.parts.footR : this.parts.footL;
    goal.setFromMatrixPosition(free.parent!.matrixWorld);
    if (shift) goal.sub(shift);
    const height = free.matrixWorld.elements[13] - (shift?.y ?? 0);
    if (t < 0.36) goal.y += Math.max(0, 0.014 + 0.105 * Math.sin(Math.PI * t / 0.36) - height);
    this.contacts.solve(free.parent!, goal, true);
  }

  // The star is already here on the first sample. Catch it across the
  // centreline, sweep it out level (never an overhead tell), then settle.
  private catchStar(t: number) {
    const flick = smoothstep(0, 0.32, t), back = smoothstep(0.42, 1, t);
    this.contacts.solve(
      this.parts.handR,
      this.point.set(-0.41 - 0.2 * flick + 0.29 * back, 0.97 + 0.12 * flick - 0.1 * back, 0.51 - 0.19 * flick + 0.1 * back),
      false,
      this.diff.set(-1, -0.8, -0.24),
    );
    this.gripBlade(this.wallAxis.set(0.95 - 0.32 * flick - 1.06 * back, 0.25 - 0.24 * flick + 0.27 * back, 0.07 + 0.71 * flick + 0.09 * back).normalize());
  }

  // Turn in the air. Keep the toes off the floor during the pivot and
  // land each shoe at the end of the motor's half-cosine travel, not on
  // a rotating circle round the pelvis. A wall can end travel early.
  private rollFeet(v: CharacterView, t: number) {
    if (t > 0.18 && t < 0.63) return;
    if (t >= 0.63 && !this.rollEnd) {
      const remaining = 0.42 / Math.PI * Math.tan((1 - t) * Math.PI / 2);
      this.rollEnd = new T.Vector3().copy(v.pos).addScaledVector(v.vel, remaining);
    } else if (this.rollEnd && t < 0.82 && !v.vel.x && !v.vel.z) {
      this.rollEnd.copy(v.pos);
    }
    for (let s = -1; s <= 1; s += 2) {
      const toe = s < 0 ? this.parts.footR : this.parts.footL;
      const ankle = toe.parent!;
      const foot = this.diff.setFromMatrixPosition(toe.matrixWorld);
      const goal = this.point.setFromMatrixPosition(ankle.matrixWorld);
      if (t < 0.63) {
        goal.y += Math.max(0, 0.014 + 0.12 * smoothstep(0, 0.075, t) - foot.y);
      } else {
        const target = this.wallAxis.subVectors(this.rollEnd!, v.pos).applyAxisAngle(up, -v.yaw);
        target.x += s > 0 ? 0.18 : -0.24;
        target.z += s > 0 ? 0.24 : -0.145;
        const land = s > 0 ? 0.82 : 0.88;
        target.y = 0.012 + 0.22 * (1 - smoothstep(0.68, land, t));
        target.applyAxisAngle(up, v.yaw - this.yaw);
        goal.addScaledVector(target.sub(foot), smoothstep(0.63, land, t));
      }
      this.contacts.solve(ankle, goal, true);
    }
  }

  private gripBlade(edge: T.Vector3) {
    const { handR, sword } = this.parts;
    handR.quaternion
      .copy(handR.parent!.getWorldQuaternion(this.rot).invert())
      .multiply(this.rotation.setFromUnitVectors(up, edge));
    handR.updateMatrixWorld(true);
    const grip = this.point.setFromMatrixPosition(handR.matrixWorld).addScaledVector(edge, 0.073);
    this.rot.setFromUnitVectors(this.diff.set(0, 0, 1), edge);
    sword.matrixWorld.compose(grip, this.rot, this.diff.setScalar(this.scale * sword.scale.x));
  }
  private blade(v: CharacterView) {
    const sword = this.parts.sword;
    sword.rotation.set(0, 0, 0);
    sword.updateMatrixWorld(true);
    // The phantom dash winds the blade behind the back. Lift an echo's
    // point above that silhouette, then rejoin the unmodified strike at
    // contact. Rotate about the existing grip, never scale the blade.
    if (v.ninjaClass === 'phantom' && v.summonedBy !== undefined && v.anim === 'windup') {
      const lift = 1 - smoothstep(0.77, 1, v.animProgress);
      const current = this.diff.setFromMatrixColumn(sword.matrixWorld, 2).normalize();
      const parent = sword.parent!.getWorldQuaternion(this.rot).invert();
      const high = this.wallAxis.set(-0.55, 0.89, 0.15).normalize();
      this.rotation.setFromUnitVectors(current.applyQuaternion(parent), high.applyQuaternion(parent));
      sword.quaternion.slerp(this.rotation, lift);
      sword.updateMatrixWorld(true);
    }
    const base = sword.matrixWorld.elements[13];
    // The heavy impact brings the wrist right to the ground. Keep the guard
    // and pommel clear too, not just the sharpened end of the blade.
    if (base < 0.32) this.moveBone(this.nodes.lowerarm_r, up, 0.32 - base);
    const grip = this.point.setFromMatrixPosition(sword.matrixWorld);
    // This clearance check runs before the final blade-length correction.
    const size = masterScale(v);
    const tip =
      this.master || size !== 1
        ? this.diff.set(0, 0, masterPointZ / size)
        : this.diff.set(0, v.kind === 'player' ? -katanaPointY : katanaPointY, katanaPointZ);
    tip.applyMatrix4(sword.matrixWorld);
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
  swipe(e: GameEvents['swipe']) {
    if (this.variant === 'shogun') this.swipeCue = e;
  }
  // The game rebuilds views even while paused. Keep the last fitted pose
  // intact: restoring the mixer alone would discard the landing, pivot and
  // grip constraints. Compare values (POCs can also mutate a view in place).
  private stepSample?: CharacterView[(typeof stepKeys)[number]][];
  private heldStep(v: CharacterView, dt: number) {
    const sample = (this.stepSample ??= []);
    let held = dt === 0 && !this.swipeCue;
    for (let i = 0; i < stepKeys.length; i++) {
      const value = v[stepKeys[i]];
      if (held && sample[i] !== value) held = false;
      sample[i] = value;
    }
    return held;
  }
  releaseFootLocks() {
    this.chasing = false;
    this.braceFoot = undefined;
    this.contacts.releaseFootLocks();
    this.archerStep?.reset();
    this.wanderer?.steps.reset();
    this.king?.releaseFootLocks();
    this.berserker?.releaseFootLocks();
    this.lieutenant?.releaseFootLocks();
  }
  private drill?: Drill;
  pose(view: CharacterView, dt: number, clothDt = dt, time?: number) {
    const kind = view.ninjaClass ?? 'blade';
    // Only a former trainee can be holding for the yard alarm. The struck
    // block may instead go directly into hurt, a chase or an actual tell.
    // Some classes still send 'drill' on the first alert tick, then
    // 'alerted' and/or 'idle'. Treat that sequence as a single raise.
    const ready = !!this.drill && view.awareness === 'alert' &&
      (view.anim === 'alerted' || view.anim === 'idle' || view.anim === 'drill') &&
      !view.telegraph && !view.footwork && !view.starEvade && view.vel.x === 0 && view.vel.z === 0;
    if ((view.anim === 'drill' || ready) && view.kind === 'ninja' && practises(kind)) {
      const drill = this.drill ??= new Drill(this.lib, this, kind);
      drill.transition(this, ready ? 'raise' : 'drill');
      const clock = time ?? view.animTime;
      this.starCatch = undefined;
      this.yaw = view.yaw;
      this.drawn = kind !== 'archer' && (kind !== 'wanderer' || ready);
      if (!drill.sample(clock)) {
        this.poseOne(ready ? { ...view, anim: 'drill' } : view, dt, clothDt, clock);
        drill.publish(clock);
      }
      if (ready) drill.fade(this, dt, false);
      return;
    }
    this.drill?.transition(this, 'leave');
    this.poseOne(view, dt, clothDt, time);
    if (this.drill?.fade(this, dt, view.anim !== 'suspicious' && view.anim !== 'idle'))
      this.drill = undefined;
  }
  private poseOne(view: CharacterView, dt: number, clothDt: number, time?: number) {
    if (this.wisp) {
      this.yaw = view.yaw;
      this.drawn = true;
      this.wisp.pose(view, this.parts, time ?? view.animTime);
      return;
    }
    // Do not play a forward run under a lateral bound. The archer's feet
    // track the displacement even if another star restarts the gesture.
    const stride = view.ninjaClass === 'archer' ? (this.archerStep ??= new ArcherStep()) : undefined;
    const step = stride && view.grounded &&
      (view.anim === 'idle' || view.anim === 'run' || view.anim === 'walk' || view.anim === 'alerted') &&
      (view.starEvade?.kind === 'step' || view.starEvade?.kind === 'duck') ? stride : undefined;
    if (step) step.sample(view, dt, this);
    else stride?.reset(view);
    const v: CharacterView = step ? { ...view, anim: 'idle', animTime: 0, vel: { x: 0, y: 0, z: 0 } } : this.abilities?.base(view) ?? view;
    if (v.anim !== 'drill' && (this.variant === 'shogun' || this.king || this.berserker || this.lieutenant) && this.heldStep(v, dt)) return;
    // A repeated hit-stop sample must not spend another frame of catch-up.
    if (dt === 0 && (this.upper?.held(v) || this.fall?.held(v))) return;
    // Snapshot *before* undoing the previous frame's IK, parkour bank,
    // weapon overlay and contact offsets. Reuse the mixer's fade buffers.
    if (v.kind === 'ninja' && (!v.ninjaClass || v.ninjaClass === 'blade')) this.catchStride(v);
    this.templeCuts?.catchTransfer(v, this, this.nodes.spine_01, this.nodes.Head);
    const opening = v.anim === 'finished' && !this.executed;
    if (opening) {
      this.opener = this.active && v.animTime < 0.18 ? v.animTime : -1;
      this.prone = this.opener >= 0 && this.downed;
      this.openingPosition.copy(this.scene.position);
      this.openingBank.copy(this.scene.quaternion);
      this.openingYaw = this.yaw;
    }
    // Leaving the low run, blend from the planted legs, not the much
    // shorter stride that contacts.restore() is about to recover.
    if (this.lowRun && v.anim !== 'sneak') {
      for (const { bone, from, pos } of this.blend) {
        from.copy(bone.quaternion);
        pos.copy(bone.position);
      }
    }
    if (opening || (this.fall && v.anim === 'dead' && !this.fall.active && this.active)) {
      this.fall?.capture(this, v.animTime);
      for (const { bone, from, pos } of this.blend) {
        from.copy(bone.quaternion);
        pos.copy(bone.position);
      }
    }
    this.king?.beforePose(v, this, dt, time);
    this.upper?.begin(v, this, dt);
    this.contacts.restore();
    this.archerLean?.restore();
    this.heavy?.restore();
    if (this.abilities) this.sampleBase(v, time ?? this.sampledAt + dt);
    this.motion?.restore(this.castBase ?? v.anim, dt);
    this.abilities?.sample(view, dt, time);
    this.motion?.update(v, dt, this.abilities?.stance);
    for (const [bone, pos] of this.restore) bone.position.copy(pos);
    if (this.restoreTorso) {
      this.nodes.spine_01.quaternion.copy(this.chestRest);
      this.nodes.Head.quaternion.copy(this.headRest);
      this.restoreTorso = false;
    }
    if (this.restoreArm) {
      this.nodes.upperarm_r.quaternion.copy(this.shoulder);
      this.restoreArm = false;
    }
    if (this.layered) {
      for (const { bone, rest } of this.overlay!) bone.quaternion.copy(rest);
      this.layered = false;
    }
    const n = v.wallNormal,
      a = v.anim;
    const cling = a === 'wallCling',
      dive = a === 'dropAttack' || a === 'dropLand';
    const run = a === 'wallRun',
      climb = cling || a === 'climb' || a === 'wallRunUp' || a === 'wallSlide' || a === 'ledgeHang' || a === 'shimmy';
    const right = !!n && n.x * Math.cos(v.yaw) - n.z * Math.sin(v.yaw) > 0;
    if (this.fall?.active) {
      this.scene.quaternion.identity();
      this.parts.hips.rotation.y = 0;
    }
    this.yaw = this.fall?.update(v) ?? v.yaw;
    if (n && (run || climb)) this.yaw = yawOf(n) + (run ? ((right ? -1 : 1) * Math.PI) / 2 : Math.PI);
    if (cling) this.launchYaw = this.clingYaw = this.yaw;
    else if (a !== 'wallJump') this.clingYaw = undefined;
    else if (this.clingYaw !== undefined) {
      // The motor releases wallNormal on take-off. Keep facing the plant
      // for the first push, then unwind into the airborne facing direction.
      // Unwrap consecutive targets, not the whole half-turn: steering a
      // fraction past 180 degrees must not reverse the spin mid-kick.
      this.launchYaw += angleDiff(this.launchYaw, v.yaw);
      this.yaw = this.clingYaw + (this.launchYaw - this.clingYaw) * smoothstep(0.035, 0.215, v.animTime);
    }
    // The motor supplies the base clip, not the stationary cast's facing.
    if (throwing(view) && view.aim && (view.kind !== 'player' || Math.hypot(view.vel.x, view.vel.z) < 0.3))
      this.yaw = yawOf(view.aim);
    const muzzle = leanTarget(v);
    if (v.ninjaClass === 'archer' && (drawingBow(v) || a === 'bowRelease') && v.aim && !muzzle) this.yaw = yawOf(v.aim);
    const evade = v.kind === 'ninja' && (!v.ninjaClass || v.ninjaClass === 'blade') ? v.starEvade : undefined;
    this.starCatch = a === 'recoil' && evade?.kind === 'parry' ? evade.t : undefined;
    if (this.starCatch !== undefined) this.yaw = evade!.fromYaw;
    // The first sample may still carry the old walk. Take the heading
    // from the motor, not the thrower, and retain it if a wall stops him.
    // Another star mid-roll changes n, not the phase of the somersault.
    if (a === 'dodge' && evade?.kind === 'roll') {
      const t = evade.t;
      if (t < this.rollProgress) this.rollHeading = this.rollEnd = undefined;
      this.rollProgress = t;
      if (t > 0.02 && v.vel.x * v.vel.x + v.vel.z * v.vel.z > 0.001) this.rollHeading = yawOf(v.vel);
      if (this.rollHeading !== undefined)
        this.yaw += angleDiff(this.yaw, this.rollHeading) * smoothstep(0.02, 0.17, t) * (1 - smoothstep(0.72, 0.93, t));
    } else this.rollHeading = this.rollEnd = undefined;
    this.seat?.update(v, this);
    this.ambushRise = a === 'standUp' && !!this.seat && !this.seat.active;
    const seated = a === 'sit' || (a === 'standUp' && !this.ambushRise);
    this.contacts.update(v, this.yaw);
    if (this.ground || this.guard) this.scene.quaternion.identity();
    // Scale armour, IK and hurt envelope, not the length of the sword.
    if (this.variant === 'shogun') this.scale = 0.975 * masterScale(v);
    this.guard?.update(v, dt, this.scale, time, this.groundSampler);
    this.scene.scale.setScalar(this.scale);
    if (a !== 'dead') this.executed = a === 'finished';
    this.animate(v, dt, right);
    if (a === 'drill' && this.drill) {
      this.tilt(0, 0); // save the mixer spine and head before posing
      practise(this, this.contacts, this.drill.kind, time ?? v.animTime, this.drill.raising);
      this.berserker?.ties(this, false);
      if (this.variant === 'bandit' || this.lieutenant) this.fitCord();
      return;
    }
    if (this.blendFromSeat) {
      this.drawn = false;
      this.tilt(0, 0); // save the mixer spine and head before posing
      meditate(v, this, this.nodes, this.contacts);
      return;
    }
    const swept = a === 'knockdown' || a === 'getUp' || a === 'launched';
    const technique = stroke(a);
    this.drawn =
      v.ninjaClass !== 'archer' &&
      (technique ||
        armed.has(a) ||
        this.boss ||
        !!this.heavy ||
        ((this.variant === 'bandit' || this.berserker !== undefined || this.lieutenant !== undefined) && !swept) ||
        a === 'sit' ||
        a === 'standUp' ||
        a === 'rush' ||
        a === 'shadowStep') &&
      a !== 'dead' &&
      a !== 'finished' &&
      a !== 'assassinated' &&
      !(a === 'windup' && v.telegraph === 'throw' && !this.king);
    if (!this.drawn || a === 'berserk') this.disciplines?.resetCleaver();
    const momentumCut = technique || a === 'sprintAttack' || a === 'slideAttack' || a === 'finisher';
    // The cracked master's roar stays over its planted, two-handed guard.
    if ((this.boss && a === 'alerted' && !v.armourCracked) || a === 'berserk') this.roar(v.animProgress);
    // The displayed swing carries through the first recoil sample via
    // UpperBlend. Catch the blade over the shoulder, then lower it again.
    const kick = a === 'recoil' && this.starCatch === undefined ? 1 - smoothstep(0.4, 1, v.animProgress) : 0;
    if (this.starCatch !== undefined) {
      const brace = 1 - smoothstep(0.35, 1, this.starCatch);
      // Let the shoulders follow the run while the legs take his weight.
      const t = this.brakeProgress;
      const lean = this.braceFoot ? 0.32 * Math.min(1, t / 0.29) * (1 - smoothstep(0.29, 0.83, t)) : 0;
      this.tilt(0.25 * brace + lean, -0.22 * brace - lean * 0.36);
    }
    if (kick && !this.wanderer) this.tilt(-0.34 * kick, 0.15 * kick);
    if (dive) {
      const lean = a === 'dropAttack' ? 1 - smoothstep(0.5, 1, v.animProgress) : 0;
      this.tilt(0.48 * lean, 0.24 * lean);
    }
    // Raise the leading shoulder without lifting the kicking feet clear of the water.
    if (a === 'swim') this.tilt(-0.13 * this.fade, 0.06 * this.fade);
    this.scene.position.set(0, this.boss ? 0.035 : 0, 0).add(this.contacts.offset);
    if (v.grounded) this.scene.position.y -= this.contacts.sink;
    if (a === 'finisher' || a === 'finished') this.execution(v);
    else if (v.wounded && a === 'idle' && v.kind === 'ninja') {
      const sag = 0.16 * this.fade;
      this.tilt(sag, -0.4 * sag);
      this.nodes.spine_01.rotateZ(0.4 * sag);
    }
    if (step) {
      this.scene.position.y -= step.drop;
      if (!this.restoreTorso) this.tilt(0, 0);
      this.nodes.spine_01.rotateX(step.lean).rotateZ(step.bank);
      this.nodes.Head.rotateX(-step.lean * 0.92).rotateZ(-step.bank * 0.8);
    }
    if (technique) {
      const p = v.animProgress,
        s = swing(v);
      const weight = this.fade * (1 - smoothstep(0.59, 1, p));
      const dip = a === 'heavyAttack' ? 0.19 * s : a === 'launcher' ? 0.18 * (1 - s) : a === 'lunge' ? 0.15 * s : 0.07;
      const lift = a === 'backSlash' ? 0.17 * Math.sin(Math.PI * hop(v)) : 0;
      this.strokeY = lift - weight * dip;
      this.strokeZ = weight * (a === 'lunge' ? 0.22 * s : a === 'heavyAttack' ? 0.115 * s : 0);
      this.tilt(weight * (dip * 2.1 - 0.06), -weight * dip);
      if (a === 'wideSlash' || a === 'backSlash') this.nodes.spine_01.rotateY((s - 0.5) * weight * 1.65);
    } else if (this.fade === 1) this.strokeY = this.strokeZ = 0;
    // Carry the last procedural pelvis through the clip crossfade. The
    // raw mixer knows nothing about an interrupted bound or impact dip.
    const retain = technique ? 1 : 1 - this.fade;
    this.scene.position.y += retain * this.strokeY;
    this.scene.position.z += retain * this.strokeZ;
    if (seated) {
      this.scene.position.z += 0.197 * (a === 'sit' ? 1 : 1 - smoothstep(0.31, 0.61, v.animProgress));
      if (this.seat) {
        this.tilt(this.seat.chest, this.seat.head);
        this.nodes.Head.rotateY(this.seat.glance);
      }
    }
    if (this.master) {
      this.scene.scale.x *= this.variant ? 0.9 : 0.79;
      this.scene.scale.z *= this.variant ? 0.92 : 0.82;
    }
    if (this.peony) {
      this.peony.prepare(v, dt, this.parts);
      // A finisher has already bent and saved the spine for itself.
      if (!this.restoreTorso) {
        this.tilt(0, 0);
        this.peony.torso(this.nodes.spine_01, this.nodes.Head);
      }
    }
    // Stow the sheath along the thigh rather than sticking out of the river.
    this.parts.sash.rotation.x = a === 'swim' ? -1.52 : -0.26;
    this.scene.updateMatrixWorld(true);
    const raider = this.berserker ?? this.lieutenant;
    if (raider?.fighting(a)) {
      // A wounded idle already saved the unmodified spine before its sag.
      if (!this.restoreTorso) {
        this.chestRest.copy(this.nodes.spine_01.quaternion);
        this.headRest.copy(this.nodes.Head.quaternion);
        this.restoreTorso = true;
      }
      raider.pose(v, this, this.contacts, dt);
      this.berserker?.ties(this, false);
      if (this.lieutenant) this.fitCord();
      this.ground?.reset();
      return;
    }
    if (this.heavy && this.drawn) {
      this.heavy.pose(v, this, this.contacts, dt);
      return;
    }
    if (this.boss && this.drawn && !this.restoreTorso) this.brace(v.grounded && !this.king);
    if (this.ronin && this.drawn && a !== 'dead') {
      this.ronin.stance(v, this.scene, this.nodes.spine_01, dt, clothDt);
      this.scene.updateMatrixWorld(true);
      if (v.grounded) {
        for (let i = 0; i < 2; i++) {
          const s = i ? 1 : -1,
            ball = i ? this.parts.footL : this.parts.footR;
          const ankle = ball.parent!;
          this.rot
            .setFromAxisAngle(up, 0.36 * s)
            .multiply(this.rotation.setFromAxisAngle(this.wallAxis.set(1, 0, 0), 2.106));
          this.ronin.foot(v, s, this.point);
          this.point.sub(
            this.diff
              .copy(ball.position)
              .multiplyScalar(this.wallAxis.setFromMatrixColumn(ankle.matrixWorld, 1).length())
              .applyQuaternion(this.rot),
          );
          this.contacts.solve(ankle, this.point, true, this.wallAxis.set(s * 1.48, 0.12, 1), this.rot);
        }
      }
    }
    this.silks?.advance(this, v, this.contacts, dt, clothDt);
    if (this.king && a !== 'dead') this.king.update(v, this, this.contacts, dt);
    else this.king?.softenExit(this);
    if (this.variant === 'shogun' && a === 'rush') {
      // Stay above the hilt. The stock dash folds the kabuto down to
      // waist height, hiding the line of the cut behind the near horn.
      const drive = Math.sin(Math.PI * v.animProgress);
      this.nodes.spine_01.rotateX(0.32 * drive);
      this.nodes.Head.rotateX(-0.21 * drive);
      this.scene.position.y -= 0.115 * drive;
      this.scene.updateMatrixWorld(true);
    }
    if (this.guard?.active) this.guard.body(this.scene, this.nodes, this.scale);
    if (this.variant === 'shogun') {
      const cut = (this.disciplines ??= new Disciplines());
      cut.readSlash(v, dt, this.guard!.agile, this.swipeCue);
      (this.templeCuts ??= new TempleCuts()).body(
        v,
        this,
        this.nodes.spine_01,
        this.nodes.Head,
        cut.rising,
        !!this.swipeCue,
      );
      this.swipeCue = undefined;
      const lunge = Math.max(cut.extension, 0.5 * cut.rushArm);
      if (lunge) {
        this.scene.position.z += 0.17 * this.scale * lunge;
        this.scene.position.y -= 0.042 * this.scale * lunge;
        this.nodes.spine_01.rotateX(0.32 * lunge);
        this.nodes.Head.rotateX(-0.27 * lunge);
        this.scene.updateMatrixWorld(true);
      }
      this.templeCuts.transferShoulders(this, this.nodes.spine_01, this.nodes.Head);
    }
    if (this.templeCuts && !this.templeCuts.active) this.guard!.releaseShoulders(this.scene, this.nodes);
    if (this.guard?.planting) this.guard.plant(v, this.scene, this.nodes, this.scale, this.contacts);
    if (cling || (a === 'wallJump' && this.clingYaw !== undefined)) this.kick(v);
    const roll = this.motion?.rolling || a === 'dodge';
    if (roll) {
      const lower = Math.min(
        this.parts.hood.matrixWorld.elements[13] - 0.2,
        this.parts.hips.matrixWorld.elements[13] - 0.115,
      );
      if (lower < 0) {
        this.scene.position.y -= lower;
        this.scene.updateMatrixWorld(true);
      }
    }
    // Crouched throws and silent kills can start under a low ceiling.
    // Solve the legs before applying non-uniform vertical compression.
    const lowPlayer = v.kind === 'player' && v.height < 1.35 && !this.fall?.active;
    const lowRun = lowPlayer ? this.lowRun * this.fade : 0;
    if (lowRun) {
      // Let the knees take the quicker step instead of driving the hood
      // through the walk's deep weight transfer at running cadence.
      const hood = this.parts.hood.matrixWorld.elements;
      this.scene.position.y += (0.841 - hood[13]) * 0.74 * lowRun;
      this.scene.position.x -= hood[12] * 0.55 * lowRun;
      this.scene.updateMatrixWorld(true);
    }
    if (lowPlayer) {
      const phase = lowRun ? this.active!.time / this.active!.getClip().duration : 0;
      this.contacts.plant(v, this.nodes, this.yaw, v.grounded && a === 'sneak', this.fade, dt, lowRun, phase, this.groundSampler);
    }
    if (v.height < 1.35 && !swept && !this.fall?.active) {
      // A rolling ninja can be supported by the shoulder or hood. Never pull
      // those below the floor just because the soles are above the head.
      // In the low run each foot already fits its own tread. Don't drag
      // the pelvis down to level a raised shoe or erase the flight phase.
      const sole = lowRun === 1 ? 0 : this.support(this.lib.sole, this.wallAxis.copy(up).negate());
      const foot = roll ? Math.max(0, sole) : sole * (1 - lowRun);
      // During a slide blend a bent knee can dip below the floor. Measure
      // crown height relative to the planted sole before applying compression.
      const high = this.parts.hood.matrixWorld.elements[13] + 0.19 + foot;
      const squeeze = high > v.height ? v.height / high : 1;
      const blend = this.motion?.continuing ? Math.min(1, this.motion.dodgeFraction(v.animProgress) * 4) : 1;
      this.scene.scale.y *= 1 + blend * (squeeze - 1);
      this.scene.position.y += blend * ((this.scene.position.y + foot) * squeeze - this.scene.position.y);
      this.scene.updateMatrixWorld(true);
    }
    this.contacts.fit(v, this.nodes, this.fade);
    if (step) {
      this.contacts.releaseFootLocks();
      step.plant(this, this.contacts);
    } else if (!this.boss && !lowPlayer)
      this.contacts.plant(
        v,
        this.nodes,
        this.yaw,
        v.grounded &&
          v.height >= 1.35 &&
          !this.motion?.rolling &&
          !this.wanderer?.planted(v) &&
          (a === 'run' ||
            a === 'sprint' ||
            a === 'skid' ||
            a === 'walk' ||
            a === 'idle' ||
            (throwing(v) && v.kind === 'player')),
        this.fade,
        dt,
      );
    if ((n && (climb || run)) || a === 'climb') this.fitWall(v, right);
    else if (a === 'vault' || (a === 'mantle' && !this.contacts.clip) || (a === 'slam' && !this.boss)) {
      const foot = this.support(this.lib.sole, this.wallAxis.copy(up).negate());
      this.scene.position.y = Math.min(0, foot + 0.065);
      this.scene.updateMatrixWorld(true);
    }
    if (a === 'dead') this.heavy?.fall(v, this, this.contacts);
    if (a === 'throw' && v.aim) this.groundedAim(v);
    const starRoll = a === 'dodge' && evade?.kind === 'roll';
    if (starRoll) this.rollFeet(v, evade.t);
    if (this.braceFoot && this.starCatch !== undefined) this.brakeFeet(this.brakeProgress);
    if (v.height < 1.35 || swept || a === 'slideAttack' || starRoll) this.parts.sash.matrixWorld.makeScale(0, 0, 0);
    if (seated) this.seated(v);
    if (dive) this.plunge(v);
    else if (this.starCatch !== undefined) this.catchStar(this.starCatch);
    else if (a === 'recoil' && !this.wanderer) this.bounce(kick);
    else if (this.drawn && seated) this.restingBlade(v);
    else if (this.drawn && !momentumCut && !this.wanderer) this.blade(v);
    else this.parts.sword.matrixWorld.makeScale(0, 0, 0);
    if (this.heavy && v.guard !== undefined && !this.drawn) this.parts.offhand.matrixWorld.makeScale(0, 0, 0);
    if (this.drawn && (a === 'chargeWindup' || a === 'chargeSpin')) {
      // Cock the wrist so the blade clears the trailing leg in silhouette.
      // Unwind into the authored arc before the first active cut.
      const wind = smoothstep(0.48, 1, v.charge) * (a === 'chargeWindup' ? 1 : 1 - smoothstep(0, 0.21, v.animProgress));
      const sword = this.parts.sword.matrixWorld;
      const wrist = this.point.setFromMatrixPosition(this.parts.handR.matrixWorld);
      const pivot = this.toLocal.makeRotationY(0.81 * wind);
      pivot.setPosition(this.diff.copy(wrist).applyMatrix4(pivot).negate().add(wrist));
      sword.premultiply(pivot);
    }
    // The loose weapon follows the falling wrist, never the guard solver.
    if (a === 'finished') this.fold(v);
    // A finisher refreshes the wrist subtree, including the steel socket.
    this.wanderer?.pose(v, this, this.contacts, dt, time);
    const fitting = swept && (a !== 'launched' || this.closing >= 0);
    if (v.ninjaClass === 'archer') {
      this.parts.sash.matrixWorld.makeScale(0, 0, 0);
      this.bow ??= new Bow();
      if (muzzle) (this.archerLean ??= new ArcherLean(this.nodes)).pose(v, muzzle, this, this.contacts, this.bow);
      else if (!fitting || !this.ground) this.bow.pose(v, this.parts, step ? up : undefined);
    }
    if (raider) {
      if (!fitting) raider.rest(v, this, dt);
    } else if (this.peony) {
      // Her spells, slips and rushes are posed below, not by a swordsman.
    } else if (a === 'finisher') (this.disciplines ??= new Disciplines()).finishCut(v, this, this.contacts);
    else if (
      (this.boss && (this.variant || this.guard)) ||
      (this.variant === 'bandit' && a !== 'finished') ||
      momentumCut ||
      a === 'berserk' ||
      (a === 'rush' && !this.wanderer) ||
      (!this.sorcerer && (a === 'levitate' || (a === 'cast' && !throwing(v)))) ||
      a === 'shadowStep'
    )
      (this.disciplines ??= new Disciplines()).pose(v, this, this.contacts, this.scale, this.templeCuts?.active, dt, time);
    // The Ronin draws hilt and blade separately. Aim both before splitting
    // their sockets. The ordinary swordsmen's clips also aim the old point.
    if (this.ronin || (v.kind === 'ninja' && ((v.ninjaClass ?? 'blade') === 'blade' || v.ninjaClass === 'phantom'))) {
      // The Ronin's grip seats in the saya mouth before the draw. Only
      // turn through the exposed fraction; full pitch at the actual hit.
      const pitch = katanaPitch * (1 - (this.ronin?.sheathed ?? 0));
      this.parts.sword.matrixWorld.multiply(this.toLocal.makeRotationX(pitch));
    }
    this.ronin?.dress(this);
    if (this.king) this.parts.sash.matrixWorld.identity();
    if (this.guard?.active) {
      const salute = this.guard.salute;
      const skirt = this.parts.hips.matrixWorld;
      skirt.multiply(this.toLocal.makeRotationY(this.guard.cloth + 0.228 * salute));
      // Fan the hanging lames up over bent knees; don't hide the passing
      // boot inside a rigid tube of armour during the low glide.
      const fold = this.guard.ready;
      if (fold) skirt.scale(this.diff.set(1 + 0.034 * fold, 1 - 0.195 * fold, 1 + 0.075 * fold));
      if (salute) this.parts.chest.matrixWorld.multiply(this.toLocal.makeRotationY(0.21 * salute));
    }
    if (this.variant === 'shogun' && !this.templeCuts?.active)
      this.guard?.fireHands(this.parts.handR, this.parts.handL, this.parts.sword, this.contacts);
    const drawing = this.guard && this.guard.engage >= 0 && this.templeDraw;
    if (drawing) {
      this.fitReach(v);
      drawing.pose(this, this.contacts);
      this.guard!.rememberSword(this.parts.handR, this.parts.sword);
    } else if (this.guard && this.drawn && a !== 'levitate' && a !== 'cast' && a !== 'berserk') {
      this.guard.carry(
        this.parts.handR,
        this.parts.sword,
        this.contacts,
        this.guard.active || this.variant === 'shogun' || (a === 'windup' && v.telegraph === 'slam'),
        v.height > 2 && !!this.disciplines?.rising,
        this.templeCuts?.active,
      );
      this.fitReach(v);
      // The intro is a planted sword, not a low cut. Keep the actual point
      // fixed while the shoulders breathe and the wrists settle on its cap.
      if (this.guard.plantedSword) {
        const blade = this.parts.sword.matrixWorld;
        this.point.setFromMatrixPosition(blade);
        this.diff.set(0, masterBlade, 0.346).multiplyScalar(this.variant === 'shogun' ? 0.975 : this.scale);
        blade.setPosition(this.point.lerp(this.diff, this.guard.bladeSalute));
      }
      if (this.templeCuts?.active) this.templeCuts.weapon(this.parts.sword.matrixWorld, this.scale);
      else {
        this.guard.releaseHands(this.scene, this.parts.handR, this.parts.handL, this.parts.sword, this.contacts);
        this.guard.rememberSword(this.parts.handR, this.parts.sword);
      }
    } else this.guard?.sheathe();
    if (this.variant === 'shogun') {
      // Keep the transfer cache in body units. Shorten along the blade
      // exactly once, after every carry/interrupt and before joining ink.
      const steel = this.parts.sword.matrixWorld;
      const size = masterScale(v);
      if (size > 1 && !drawing) this.templeDraw!.dress(this, dt);
      if (size !== 1) steel.scale(this.diff.set(1, 1, 1 / size));
      this.disciplines!.fitCut(steel, v, this.yaw);
      if (this.templeCuts?.active) this.templeCuts.bind(this, this.contacts);
      this.disciplines!.inkEdge(steel, this.parts.offhand.matrixWorld, v, this.yaw);
      if (this.templeCuts?.active) {
        this.guard!.endCutFrame(this.parts.handR, this.toLocal.copy(steel).scale(this.diff.set(1, 1, size)));
      }
    }
    if (v.kind === 'player' && a !== 'wideSlash') {
      // Turn the whole hilt in the hand. The mirrored point is below +Z,
      // so a pitch of twice the old offset preserves authored reach.
      const steel = this.parts.sword.matrixWorld;
      steel.multiply(this.toLocal.makeRotationX(katanaPitch));
      const p = v.animProgress;
      let roll = 0;
      if (a === 'heavyAttack') roll = Math.PI * smoothstep(0, 0.16, p) * (1 - smoothstep(0.54, 0.94, p));
      else if (a === 'rush') roll = -2.08 * smoothstep(0, 0.24, p) * (1 - smoothstep(0.5, 1, p));
      else if (a === 'chargeSpin') roll = -0.85 * (1 - smoothstep(0, 0.4, v.charge)) * (1 - smoothstep(0.06, 0.25, p));
      if (roll) steel.multiply(this.toLocal.makeRotationAxis(this.diff.set(0, katanaPointY, katanaPointZ).normalize(), roll));
    }
    if (!this.fall?.active) this.upper?.finish(this, this.contacts);
    // Berserk links turn the displayed wrist after the clip. Correct the
    // remaining roll here, not on the unblended hand of the next swing.
    if (view.anim === 'swipe' && this.linkedSwipe) {
      const roll = (view.comboIndex === 1 ? 0.92 : -0.55) * smoothstep(0, 0.38, view.animProgress) * (1 - smoothstep(0.42, 0.76, view.animProgress));
      this.parts.sword.matrixWorld.multiply(this.toLocal.makeRotationAxis(this.diff.set(0, katanaPointY, katanaPointZ).normalize(), roll));
    }
    this.abilities?.apply(view, this, this.contacts, dt);
    if (this.fall?.active) {
      this.chestRest.copy(this.nodes.spine_01.quaternion);
      this.headRest.copy(this.nodes.Head.quaternion);
      this.restoreTorso = true;
      this.fall.recoil(this.nodes.spine_01, this.yaw, false);
      this.fall.recoil(this.nodes.Head, this.yaw, true);
      this.fall.settle(v, this);
    }
    // Arm IK refreshes the forearm children. Ease out of the last displayed
    // reveal, even when a hit interrupts the slide before stand-up starts.
    const sliding = a === 'slide' || a === 'slideAttack';
    if (this.sliding && !sliding) {
      this.trimFrom = this.trim;
      this.trimFade = 0;
    } else this.trimFade = sliding ? 1 : Math.min(1, this.trimFade + dt / 0.14);
    this.sliding = sliding;
    if (sliding) this.trim = a === 'slide' ? 0 : smoothstep(0.29, 0.68, v.animProgress);
    else if (this.trimFade < 1) {
      const reveal = smoothstep(0, 1, this.trimFade);
      this.trim = this.trimFrom + (1 - this.trimFrom) * reveal;
      // The scabbard was fully hidden, even during a partial panel reveal.
      this.parts.sash.matrixWorld.scale(this.point.setScalar(reveal));
    } else this.trim = 1;
    if (this.trim < 1) {
      this.point.setScalar(this.trim);
      for (const j of slideTrim) this.parts[j].matrixWorld.scale(this.point);
    }
    if (this.variant === 'bandit' && !this.fall?.active) this.fitCord();
    if (fitting) this.ground?.fit(v, this, this.groundSampler, this.bow, this.landing);
    else if (a !== 'launched') this.ground?.reset();
    // GroundFit can refresh the skeleton and hide the old sword socket.
    // Attach the open palm and the hem to the final, fitted pose.
    this.sorcerer?.advance(this, v, this.contacts, dt);
    this.peony?.advance(this, v, this.contacts, dt);
    if (raider && fitting) raider.rest(v, this, dt);
    const tower = towerTime(v);
    if (tower !== undefined && this.variant === 'blade') drawTowerGuard(this, this.contacts, tower);
    this.guard?.remember(v, this.scene, this.nodes, this.yaw);
  }

  // The front braid rides up with the higher knee. Shear in pelvis space so
  // the rear knot stays low and the strands don't rotate through the armour.
  private fitCord() {
    const { hips, thighL, thighR, sash } = this.parts;
    const up = this.point.setFromMatrixColumn(hips.matrixWorld, 1).normalize();
    const left = this.diff.setFromMatrixColumn(thighL.matrixWorld, 1).normalize().dot(up);
    const right = this.diff.setFromMatrixColumn(thighR.matrixWorld, 1).normalize().dot(up);
    const lift = smoothstep(-0.85, 0.1, Math.max(left, right));
    this.toLocal.makeShear(0.15 * lift, 0, 0, 0, 0, 0.42 * lift).setPosition(0, 0.12 * lift, 0);
    sash.matrixWorld.multiplyMatrices(hips.matrixWorld, this.toLocal);
  }

  dispose() {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.scene);
    this.body.skeleton.dispose();
  }
}
