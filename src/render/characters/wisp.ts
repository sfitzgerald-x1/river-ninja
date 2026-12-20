import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import { clamp, smoothstep } from '../../core/math';
import { wispGrip } from './paperVow';
import type { Rig } from './pose';

// The lane is harmless. The 16-tick planted stroke crosses the centre
// of the wedge on tick 5; a spacing hold can freeze the view on tick 4.
export const wispContact = 5 / 16;
const through = 2.88;
const centre = Math.PI / 2 + 0.033;
const sides = ['R', 'L'] as const;
const right = new T.Vector3(1, 0, 0);
const up = new T.Vector3(0, 1, 0);
const mantleSize = new T.Vector3(0.74, 0.785, 0.77);
const hoodSize = new T.Vector3(0.636, 0.68, 0.65);

// The shroud has no human legs or mannequin skin. Pose the same costume
// sockets used by the other actors, in metres relative to the ground mark.
export class Wisp {
  private readonly blade = new T.Vector3();
  private readonly edge = new T.Vector3();
  private readonly flat = new T.Vector3();
  private readonly grip = new T.Vector3();
  private readonly hand = new T.Vector3();
  private readonly elbow = new T.Vector3();
  private readonly shoulder = new T.Vector3();
  private readonly along = new T.Vector3();
  private readonly scale = new T.Vector3();
  private readonly rotation = new T.Quaternion();
  private readonly offset = new T.Vector3();
  private previous?: CharacterView['anim'];
  private lastCut = through;
  private recoverFrom = through;
  charge = 0;
  slip = 0;
  elevation = 0;
  private emerged = 1;

  // A spirit becomes hittable halfway out of the ground. On interruption
  // never teleport the buried half into view or refill the missing ink.
  presence(v: CharacterView) {
    if (v.anim === 'dissolve') {
      const p = clamp(v.animProgress, 0, 1);
      this.elevation = -1.38 * (1 - this.emerged) + 0.42 * p;
      return Math.min(clamp(v.presence ?? 1, 0, 1), this.emerged * (1 - p));
    }
    const rising = v.anim === 'rise';
    const amount = clamp(v.presence ?? (rising ? v.animProgress : 1), 0, 1);
    this.emerged = rising ? amount : 1;
    this.elevation = -1.38 * (1 - this.emerged);
    return v.anim === 'dead' ? 0 : amount;
  }

  private sleeve(m: T.Matrix4, from: T.Vector3, to: T.Vector3) {
    const v = this.along.subVectors(to, from);
    this.scale.set(1, v.length(), 1);
    m.compose(from, this.rotation.setFromUnitVectors(up, v.normalize()), this.scale);
  }

  pose(v: CharacterView, parts: Rig['parts'], time: number) {
    const a = v.anim,
      p = clamp(v.animProgress, 0, 1);
    // Preserve the interrupted silhouette. A cancelled hold must not play
    // a cut in recovery; a spirit killed mid-charge keeps its blade there.
    if (a === 'dissolve' && this.previous !== undefined) return;
    if (a === 'recover' && this.previous !== a)
      this.recoverFrom = this.previous === 'attack' && this.lastCut < centre ? this.lastCut : through;
    const gathering = a === 'windup' ? smoothstep(0, 0.84, p) : a === 'rush' ? 1 : 0;
    const lunge = a === 'rush' ? smoothstep(0, 0.22, p) : a === 'attack' ? 1 - smoothstep(0.04, 0.66, p) : 0;
    this.slip = lunge;
    this.charge = gathering || (a === 'attack' ? 1 - smoothstep(wispContact, 0.72, p) : 0);
    const rest = a === 'recover' ? smoothstep(0.16, 0.92, p) : 0;
    const cutting = a === 'attack' || a === 'recover';
    const active = cutting ? 1 - rest : gathering;
    const t = time * 2.75 + v.id * 1.23;
    const lift = 0.308 + (1 - active) * 0.046 * Math.sin(t) - 0.064 * gathering * (1 - lunge);
    const chamber = gathering * (1 - lunge);
    const lean = 0.43 * lunge - 0.135 * chamber + 0.095 * (1 - rest) * (1 - lunge) * Number(cutting);
    const { hips, chest, hood, neck, sword, offhand } = parts;
    // Bend about the sash so the hem never detaches from the robe.
    hips.matrixWorld.makeScale(mantleSize.x, mantleSize.y, mantleSize.z).setPosition(0, lift, 0);
    const pivot = 0.8 * mantleSize.y;
    chest.matrixWorld.compose(
      this.offset.set(0, lift + pivot * (1 - Math.cos(lean)), -pivot * Math.sin(lean)),
      this.rotation.setFromAxisAngle(right, lean),
      mantleSize,
    );
    const head = this.offset.set(0, 1.481, 0.046).applyMatrix4(chest.matrixWorld);
    hood.matrixWorld.compose(
      head,
      this.rotation.setFromAxisAngle(right, 0.096 + 0.056 * Math.cos(t) + 0.17 * gathering),
      hoodSize,
    );
    const flame = 0.068 + 0.026 * this.charge + 0.007 * Math.cos(2.3 * t);
    neck.matrixWorld
      .makeScale(flame, flame, flame)
      .setPosition(0.343, head.y + 0.058 + 0.039 * Math.sin(t * 1.41), head.z - 0.071);

    // Sweep the hilt and blade on concentric arcs in a tilted plane. +Z
    // follows the steel, +Y the sharpened side (the angular derivative).
    // At the plant the blade is transverse to the lane, its edge faces
    // forward; only a *stationary*, already cutting Wisp swings through +Z.
    let angle = 0;
    if (a === 'attack') {
      const q = p / wispContact;
      angle =
        q < 1 ? centre * q * q : centre + (through - centre) * (1 - (1 - clamp((p - wispContact) / 0.375, 0, 1)) ** 3);
      this.lastCut = angle;
    } else if (a === 'recover') {
      // Fold below the guard rather than swinging back through the victim.
      angle = this.recoverFrom * (1 - rest);
    }
    this.previous = a;
    const beta = -0.54 + active * 0.91 + 0.244 * chamber;
    const fold = a === 'recover' ? Math.sin(Math.PI * rest) : 0;
    const c = Math.cos(angle),
      s = Math.sin(angle),
      x = -Math.cos(beta),
      y = Math.sin(beta);
    this.blade.set(x * c, y * c, s);
    this.edge.set(-x * s, -y * s, c);
    if (fold > 0) {
      this.rotation.setFromAxisAngle(right, 0.91 * fold);
      this.blade.applyQuaternion(this.rotation);
      this.edge.applyQuaternion(this.rotation);
    }
    // Show the bevel at rest; square the cutting edge to the lane before launch.
    if (active < 1) this.edge.applyAxisAngle(this.blade, -1.04 * (1 - active));
    this.flat.crossVectors(this.edge, this.blade);
    const sweep = a === 'attack' ? 1 : a === 'recover' ? 1 - smoothstep(0, 0.15, p) : 0;
    this.grip.set(
      x * (0.09 + 0.133 * active) * c,
      lift + 0.574 + 0.127 * active + y * 0.24 * c + 0.083 * chamber + 0.084 * fold,
      0.337 + 0.073 * active + 0.325 * s * sweep - 0.105 * chamber,
    );
    sword.matrixWorld.makeBasis(this.flat, this.edge, this.blade).setPosition(this.grip);
    for (const side of sides) {
      const r = side === 'R',
        sign = r ? -1 : 1;
      const hand = this.hand.copy(this.grip).addScaledVector(this.blade, wispGrip[side]);
      const palm = r ? parts.handR : parts.handL;
      palm.matrixWorld.copy(sword.matrixWorld).setPosition(hand);
      if (!r) offhand.matrixWorld.copy(palm.matrixWorld);
      const shoulder = this.shoulder.set(0.284 * sign, 1.156, 0.022).applyMatrix4(chest.matrixWorld);
      const elbow = this.elbow.lerpVectors(shoulder, hand, 0.48);
      const bend = 1 - smoothstep(0.28, 0.75, hand.distanceTo(shoulder));
      elbow.x += sign * (0.038 + 0.129 * bend);
      elbow.y -= 0.046 + 0.108 * bend;
      elbow.z -= 0.066 * bend;
      this.sleeve((r ? parts.upperR : parts.upperL).matrixWorld, shoulder, elbow);
      this.sleeve((r ? parts.armR : parts.armL).matrixWorld, elbow, hand);
    }
  }
}
