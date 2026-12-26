import * as T from 'three';
import type { NinjaClass } from '../../core/contract';
import { smoothstep } from '../../core/math';
import { Bow } from './bow';
import type { Contacts } from './contacts';
import { gripL, gripR, nodachi } from './heavy';
import type { Library } from './library';
import type { Rig } from './pose';

// No attack views, tells or travelling root clips. The eight men in a rank
// share one sample of the held UAL stance, including its skinned bones.
export const drillSeconds = {
  blade: 2, phantom: 2, heavy: 2, wanderer: 2, berserker: 2, bandit: 2, lieutenant: 2, archer: 4,
} as const satisfies Partial<Record<NinjaClass, number>>;
type School = keyof typeof drillSeconds;
export function practises(kind: NinjaClass): kind is School { return kind in drillSeconds; }

const up = new T.Vector3(0, 1, 0);
const ankle = new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), 2.106);
const cleaver = new T.Vector3(0.98, 0.86, 1.53);
const small = new T.Vector3().setScalar(0.72);
const twin = new T.Vector3().setScalar(0.803);
const short = new T.Vector3().setScalar(0.645);
const ronin = new T.Vector3().setScalar(0.94);
const { sin, cos, PI } = Math;

// Only the current instant is retained. Never borrow the first man's live
// matrices: his skirt and mantle get fitted independently after Rig.pose.
class Beat {
  at?: number | 'raise';
  pose: T.Matrix4[];
  constructor(source: T.Matrix4[]) { this.pose = source.map(m => m.clone()); }
}
const ranks = new WeakMap<Library, Map<School, Beat>>();
const from = new T.Vector3(), to = new T.Vector3(), a = new T.Quaternion(), b = new T.Quaternion();
const size = new T.Vector3(), target = new T.Vector3();

// Some costume sockets disappear (notably the arrow and sheathed blade).
// A hidden matrix has no rotation; don't decompose it or fly it to the origin.
function blend(m: T.Matrix4, base: T.Matrix4, t: number) {
  if (!t) { m.copy(base); return; }
  if (!base.elements[0] && !base.elements[1] && !base.elements[2]) {
    m.scale(size.setScalar(t));
  } else if (!m.elements[0] && !m.elements[1] && !m.elements[2]) {
    m.copy(base).scale(size.setScalar(1 - t));
  } else {
    base.decompose(from, a, size);
    m.decompose(to, b, target);
    m.compose(from.lerp(to, t), a.slerp(b, t), size.lerp(target, t));
  }
}

export class Drill {
  private readonly live: T.Matrix4[];
  private readonly beat: Beat;
  private readonly last: T.Matrix4[];
  private age = -1;
  private bearing = 0;
  private mode: 'drill' | 'raise' | 'leave' = 'drill';
  constructor(lib: Library, r: Rig, readonly kind: School) {
    this.live = r.matrices.concat(r.body.skeleton.bones.map(bone => bone.matrixWorld));
    // Reserve the outgoing sample here, not on the alarm tick for all 36.
    this.last = this.live.map(() => new T.Matrix4());
    let yard = ranks.get(lib);
    if (!yard) ranks.set(lib, yard = new Map());
    let beat = yard.get(kind);
    if (!beat) yard.set(kind, beat = new Beat(this.live));
    this.beat = beat;
  }

  get raising() { return this.mode === 'raise'; }
  sample(time: number) {
    if (this.beat.at !== (this.raising ? 'raise' : time)) return false;
    for (let i = 0; i < this.live.length; i++) this.live[i].copy(this.beat.pose[i]);
    return true;
  }
  publish(time: number) {
    for (let i = 0; i < this.live.length; i++) this.beat.pose[i].copy(this.live[i]);
    this.beat.at = this.raising ? 'raise' : time;
  }
  // Capture exactly what was on screen, even on a skipped distant frame.
  // The incoming controllers can start their own clips and IK immediately.
  transition(r: Rig, mode: 'drill' | 'raise' | 'leave') {
    if (this.mode === mode) return;
    this.mode = mode;
    if (mode === 'drill') { this.age = -1; return; }
    for (let i = 0; i < this.live.length; i++) this.last[i].copy(this.live[i]);
    this.bearing = r.yaw;
    this.age = 0;
  }
  fade(r: Rig, dt: number, urgent: boolean) {
    this.age += dt / (urgent ? 0.1 : 0.32);
    if (this.age >= 1) return true;
    const t = smoothstep(0, 1, this.age);
    for (let i = 0; i < this.live.length; i++) blend(this.live[i], this.last[i], t);
    const turn = r.yaw - this.bearing;
    r.yaw = this.bearing + t * Math.atan2(sin(turn), cos(turn));
    return false;
  }
}

// Actor space: right is -X, +Z points down the yard. Shared scratch only;
// the posing pass is synchronous and never retains any of these vectors.
const point = new T.Vector3(), pole = new T.Vector3(), grip = new T.Vector3();
const q = new T.Quaternion(), palm = new T.Quaternion(), euler = new T.Euler();
const transform = new T.Matrix4(), bow = new Bow();
function fist(ik: Contacts, hand: T.Object3D, side: number, p: T.Vector3) {
  pole.setFromMatrixPosition(hand.parent!.parent!.matrixWorld);
  palm.setFromUnitVectors(up, pole.sub(p).normalize().negate());
  const scale = pole.setFromMatrixColumn(hand.matrixWorld, 1).length();
  p.sub(pole.set(0, 0.074, 0).applyQuaternion(palm).multiplyScalar(scale));
  ik.solve(hand, p, false, pole.set(side, -0.72, -0.56), palm);
  return p.set(0, 0.074, 0).applyMatrix4(hand.matrixWorld);
}

// One blade, two marks on the hilt. Keep both on the same steel even at
// the top of the big knight's arc. The lieutenant's grip is longer too.
function carry(r: Rig, ik: Contacts, k: T.Vector3, yaw: number, pitch: number, roll = 0) {
  const { handL, handR, sword, offhand } = r.parts;
  q.setFromEuler(euler.set(-pitch, yaw, roll, 'YXZ'));
  const two = k === nodachi || k === cleaver;
  if (two) {
    const tail = k === nodachi ? gripL * k.z : -0.214;
    const lead = k === nodachi ? gripR * k.z : 0;
    const axis = target.set(0, 0, 1).applyQuaternion(q);
    for (let pass = 0; pass < 3; pass++) {
      for (let side = -1; side <= 1; side += 2) {
        const shoulder = side < 0 ? r.parts.upperR : r.parts.upperL;
        point.copy(grip).addScaledVector(axis, side < 0 ? lead : tail);
        pole.setFromMatrixPosition(shoulder.matrixWorld).sub(point);
        const d = pole.length(), reach = 0.60 * r.scene.scale.x * shoulder.parent!.scale.x;
        if (d > reach) grip.addScaledVector(pole, 1 - reach / d);
      }
    }
    fist(ik, handR, -1, point.copy(grip).addScaledVector(axis, lead));
    fist(ik, handL, 1, point.copy(grip).addScaledVector(axis, tail));
    if (k === nodachi) offhand.matrixWorld.compose(point, q, k);
  } else fist(ik, handR, -1, grip);
  sword.matrixWorld.compose(grip, q, k);
}

export function practise(r: Rig, ik: Contacts, kind: School, time: number, ready: boolean) {
  const t = ready ? 0 : time % drillSeconds[kind];
  const p = r.parts;
  const bandit = kind === 'bandit' || kind === 'lieutenant';
  const white = kind === 'phantom';
  const high = smoothstep(0, white ? 0.5 : 0.4, t);
  const cut = smoothstep(white ? 0.5 : 0.4, white ? 0.77 : 0.7, t);
  const back = smoothstep(white ? 0.85 : 0.95, white ? 1.15 : 1.3, t);
  const low = cut - back, shoulder = high - low - smoothstep(1.43, 1.94, t);
  const wide = kind === 'berserker';
  const heavy = kind === 'heavy';
  const rise = smoothstep(0.04, heavy ? 0.75 : 0.6, t);
  const strike = smoothstep(heavy ? 0.75 : 0.6, heavy ? 1.15 : 1, t);
  const chop = strike - smoothstep(1.22, 1.84, t), lift = rise - strike;
  const sink = white ? high - smoothstep(1.2, 1.88, t) : 0;
  const draw = smoothstep(0.04, 0.8, t) - smoothstep(1.17, 1.4, t);
  const load = ready ? 0.82 : smoothstep(0.44, 1.34, t) - smoothstep(1.66, 2.68, t);
  const archer = kind === 'archer';
  const watch = kind === 'wanderer';
  const turn = bandit ? -0.58 * lift + 0.58 * chop : archer ? -0.86 * load : watch ? -0.28 * draw :
    wide || heavy ? 0 : 0.51 * low - 0.51 * shoulder;
  const lean = wide || heavy || bandit ? 0.09 + 0.27 * chop - 0.14 * lift :
    watch || archer ? 0.035 : 0.11 + 0.24 * low + 0.19 * sink;
  const s = r.scene.scale.x;
  r.scene.position.set(0, -s * (0.083 + 0.157 * sink + (wide || heavy || bandit ? 0.054 * chop : 0)), 0);
  p.chest.parent!.rotateY(turn).rotateX(lean);
  p.hood.parent!.rotateX(-0.75 * lean).rotateY(-0.82 * turn + (watch ? 0.44 * cos(PI * t) : 0));
  r.scene.updateMatrixWorld(true);
  for (let side = -1; side <= 1; side += 2) {
    const foot = (side > 0 ? p.footL : p.footR).parent!;
    point.set(side * (wide || heavy ? 0.265 : 0.211), 0.105, side * (archer ? 0.206 : -0.128)).multiplyScalar(s);
    q.setFromAxisAngle(up, 0.32 * side).multiply(ankle);
    ik.solve(foot, point, true, pole.set(side * 0.63, 0, 1), q);
  }
  if (ready && !watch && !archer) {
    grip.set(-0.12, 1.33, 0.47).multiplyScalar(s);
    carry(r, ik, heavy ? nodachi : wide ? twin : kind === 'lieutenant' ? cleaver : bandit ? small : short,
      wide ? -0.45 : 0.46, 0.81, 0.2);
    if (wide) {
      fist(ik, p.handL, 1, point.set(0.37, 1.29, 0.44));
      p.offhand.matrixWorld.compose(point, q, twin);
      p.topString.matrixWorld.makeScale(0, 0, 0);
    } else if (kind === 'lieutenant') p.bow.matrixWorld.copy(p.chest.matrixWorld);
    else if (!heavy) fist(ik, p.handL, 1, point.set(0.19, 1.09, 0.34));
  } else if (wide) {
    for (let side = -1; side <= 1; side += 2) {
      grip.set(side * (0.44 + 0.26 * lift - 0.17 * chop), 1.04 + 0.61 * lift, 0.23 + 0.36 * chop + 0.23 * sin(PI * strike));
      fist(ik, side < 0 ? p.handR : p.handL, side, grip);
      q.setFromEuler(euler.set(0.54 - 1.85 * lift - 0.43 * chop, side * (0.62 - 0.48 * chop), side * 0.25, 'YXZ'));
      (side < 0 ? p.sword : p.offhand).matrixWorld.compose(grip, q, twin);
    }
    p.topString.matrixWorld.makeScale(0, 0, 0);
  } else if (heavy) {
    grip.set(0, 1.27 + 0.84 * lift - 0.16 * chop, 0.46 - 0.29 * lift + 0.23 * chop + 0.21 * sin(PI * strike));
    carry(r, ik, nodachi, 0, 0.43 + 1.61 * lift - 0.62 * chop);
  } else if (watch) {
    // Same split saya, hilt and steel as the live draw. Retract the left
    // hand along the blade as the right advances, keeping the hilt in reach.
    q.setFromEuler(euler.set(0.20, 2.38, 0, 'YXZ'));
    const axis = target.set(0, 0, 1).applyQuaternion(q);
    grip.set(0.15, 1.08, 0.28).addScaledVector(axis, 0.17 * draw);
    p.bow.matrixWorld.compose(grip, q, ronin);
    fist(ik, p.handL, 1, point.copy(grip).addScaledVector(axis, 0.21));
    grip.addScaledVector(axis, -0.94 * 0.452 * draw);
    if (ready) {
      q.setFromEuler(euler.set(-0.89, 0.39, 0, 'YXZ'));
      grip.set(-0.15, 1.26, 0.43);
    }
    fist(ik, p.handR, -1, point.copy(grip));
    p.arrow.matrixWorld.compose(grip, q, ronin);
    const exposed = ready ? 1 : 0.5 * draw;
    p.sword.matrixWorld.copy(p.arrow.matrixWorld).multiply(transform.makeTranslation(0, 0, 0.155 * (1 - exposed)))
      .scale(point.set(exposed ? 1 : 0, exposed ? 1 : 0, exposed));
  } else if (archer) {
    const nock = smoothstep(0, 0.44, t), loose = smoothstep(1.34, 1.54, t);
    const tension = nock - loose;
    grip.set(0.33 - 0.25 * load, 0.93 + 0.48 * load, 0.32 + 0.30 * load);
    fist(ik, p.handL, 1, grip);
    point.set(-0.34, 1.02, 0.16).lerp(pole.set(0.33 - 0.45 * load, 0.93 + 0.48 * load, 0.125 - 0.27 * load), tension);
    point.z -= 0.15 * loose * load;
    fist(ik, p.handR, -1, point);
    q.setFromEuler(euler.set(0, 0.08 * load, -0.21 * load));
    // Seat the existing costume arrow at the nock; on release it vanishes
    // with the tension. No projectile, aim light or shooting view.
    bow.overCover(p, q, tension, t >= 0.44 && t < 1.34 ? 0.95 : 0);
    p.sword.matrixWorld.makeScale(0, 0, 0);
    p.sash.matrixWorld.makeScale(0, 0, 0);
  } else if (bandit) {
    // Sword_Light_C's high outside chamber, long cross-body follow-through
    // and checked recovery, without the travelling step of the attack clip.
    const big = kind === 'lieutenant';
    grip.set(-0.22 - 0.16 * lift + 0.45 * chop, 1.17 + 0.56 * lift - 0.17 * chop, 0.36 - 0.14 * lift + 0.19 * chop + 0.26 * sin(PI * strike)).multiplyScalar(s);
    carry(r, ik, big ? cleaver : small, -0.27 - 0.56 * lift + 1.17 * chop, 0.13 + 1.35 * lift - 0.60 * chop, 0.61);
    if (!big) fist(ik, p.handL, 1, point.set(0.32 + 0.12 * lift, 1.02 + 0.19 * lift, 0.22 - 0.32 * chop));
    else p.bow.matrixWorld.copy(p.chest.matrixWorld);
  } else {
    const reach = white ? 0.71 : 1;
    grip.set(-0.29 - 0.09 * shoulder + 0.50 * low, 0.94 + 0.51 * shoulder * reach - 0.12 * low - 0.11 * sink,
      0.28 + 0.14 * low + 0.33 * (sin(PI * cut) + sin(PI * back)));
    carry(r, ik, short, -0.23 + reach * (1.31 * low - 0.56 * shoulder), -0.47 + 1.77 * shoulder * reach, 0.69);
    fist(ik, p.handL, 1, point.set(0.35 + 0.13 * shoulder, 1.04 + 0.08 * shoulder - 0.21 * sink, 0.23 - 0.50 * low));
  }
}
