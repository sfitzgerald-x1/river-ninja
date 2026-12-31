import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import { clamp, smoothstep } from '../../core/math';
import { wispGrip } from './paperVow';
import type { Rig } from './pose';

// The lane is harmless. The 16-tick planted stroke crosses the centre
// of the wedge on tick 5; a spacing hold can freeze the view on tick 4.
export const wispContact = 5 / 16;
// Small wisps only. Local-space keys at 60 Hz: hilt centre, steel axis, sharpened side.
// Bring the wrists down from high guard, then turn the edge through the
// target. The *middle* of the sword passes through the lane on tick 5;
// the point stays off-axis. Roll out low on the opposite side.
const cut = [
  [-0.1633, 1.9211, 0.4453, -0.4542, -0.7395, -0.4969, -0.1117, -0.5061, 0.8552],
  [-0.0293, 1.7857, 0.5308, -0.6391, -0.7101, -0.2955, -0.2255, -0.1944, 0.9547],
  [0.0859, 1.6485, 0.6579, -0.7722, -0.6244, -0.1177, -0.0142, -0.1683, 0.9856],
  [0.1787, 1.5391, 0.8195, -0.8446, -0.5354, 0.008, 0.0087, 0.0013, 1],
  [0.2647, 1.4548, 0.9752, -0.8681, -0.4856, 0.1028, 0.2532, -0.255, 0.9332],
  [0.3527, 1.3752, 1.0606, -0.8079, -0.5768, 0.1207, 0.5891, -0.796, 0.139],
  [0.4282, 1.2983, 0.9978, -0.5955, -0.7985, 0.0879, 0.7188, -0.5785, -0.3856],
  [0.4861, 1.2633, 0.8689, -0.1684, -0.9857, 0.0088, 0.9244, -0.161, -0.3459],
  [0.5013, 1.2653, 0.7422, 0.1925, -0.976, -0.1018, 0.7744, 0.2148, -0.5951],
  [0.4929, 1.2775, 0.642, 0.4367, -0.873, -0.2171, 0.6311, 0.4693, -0.6177],
  [0.4801, 1.285, 0.5894, 0.5328, -0.7925, -0.2967, 0.4039, 0.5463, -0.7338],
  [0.4709, 1.2874, 0.5662, 0.5642, -0.7517, -0.3416, 0.2709, 0.5593, -0.7834],
] as const;
// Empty Cowl only. Left wrist, bearing and lift from hanging fingers, in
// actor space. At ticks 3–7 the middle claw traces the actual ±20° sector
// on its 15° incline; the broader preparation and follow-through are dry.
const rake = [
  [0.82, 1.59, 0.13, 0.63, 1.72],
  [0.75, 1.48, 0.41, 0.65, 1.69],
  [0.57, 1.31, 0.66, 0.57, 1.62],
  [0.33, 1.23, 0.85, 0.32, 1.57],
  [0.20, 1.18, 0.96, 0.18, 1.57],
  [0.046, 1.118, 1.025, 0, Math.PI / 2],
  [-0.12, 1.06, 0.96, -0.18, 1.57],
  [-0.25, 1.01, 0.85, -0.32, 1.57],
  [-0.41, 0.91, 0.76, -0.60, 1.33],
  [-0.53, 0.83, 0.68, -0.86, 0.94],
  [-0.60, 0.74, 0.59, -1.06, 0.53],
  [-0.63, 0.68, 0.55, -1.16, 0.22],
] as const;
// Both performances settle on the same tick.
const through = cut.length - 1;
const centre = wispContact * 16;
const sides = ['R', 'L'] as const;
const right = new T.Vector3(1, 0, 0);
const up = new T.Vector3(0, 1, 0);
const mantleSize = new T.Vector3(0.74, 0.785, 0.77);
const hoodSize = new T.Vector3(0.636, 0.68, 0.65);
const cowlSize = new T.Vector3(0.566, 0.675, 0.588);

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
  private tick = through;
  charge = 0;
  slip = 0;
  elevation = 0;
  private emerged = 1;
  private buried = 0;
  // Lost lives, earth light, height of the ground in local space, remaining dye.
  readonly cowl = new T.Vector4(0, 0, 0, 1);

  // A spirit becomes hittable halfway out of the ground. On interruption
  // never teleport the buried half into view or refill the missing ink.
  presence(v: CharacterView) {
    if (v.anim === 'dissolve') {
      const p = clamp(v.animProgress, 0, 1);
      this.elevation = -this.buried + 0.42 * p;
      this.cowl.y = 0;
      this.cowl.w = 1 - p;
      return Math.min(clamp(v.presence ?? 1, 0, 1), this.emerged * (1 - p));
    }
    const rising = v.anim === 'rise';
    const amount = clamp(v.presence ?? (rising ? v.animProgress : 1), 0, 1);
    this.emerged = rising ? amount : 1;
    // Begin entirely buried; the glow leads the hood. Lift the eyes and
    // breast clear before the halfway hit gate, then draw out the hands.
    const p = this.emerged;
    this.buried = v.maxHp === 3 ? 1.88 * (1 - smoothstep(0.09, 0.9, p)) : 1.38 * (1 - p);
    this.elevation = -this.buried;
    this.cowl.set(clamp(3 - v.hp, 0, 2), smoothstep(0, 0.1, p) * (1 - smoothstep(0.57, 1, p)), this.buried, 1);
    return v.anim === 'dead' ? 0 : amount;
  }

  private sleeve(m: T.Matrix4, from: T.Vector3, to: T.Vector3) {
    const v = this.along.subVectors(to, from);
    this.scale.set(1, v.length(), 1);
    m.compose(from, this.rotation.setFromUnitVectors(up, v.normalize()), this.scale);
  }

  private rake(parts: Rig['parts'], t: number, lift: number, active: number, lunge: number) {
    const k = Math.floor(this.tick), f = this.tick - k;
    const a = rake[k], b = rake[Math.min(k + 1, through)];
    const rise = 1 - smoothstep(0.52, 1, this.emerged);
    const across = smoothstep(2, 7, this.tick) * active;
    const cock = 1 - smoothstep(0, 3, this.tick);
    const sink = smoothstep(7, through, this.tick);
    for (const side of sides) {
      const striking = side === 'L', sign = striking ? 1 : -1;
      const hand = this.hand.set(
        sign * (0.362 + 0.03 * rise + 0.01 * Math.cos(t + sign)),
        lift + 0.474 + 0.286 * rise + 0.037 * Math.sin(t + sign),
        0.105 + 0.222 * rise,
      );
      let yaw = -0.37, pitch = -0.78;
      if (striking) {
        this.grip.fromArray(a).lerp(this.offset.fromArray(b), f);
        hand.lerp(this.grip, active);
        // Draw back against the rush. Return under the breast, not through it.
        hand.z += 0.92 * across * (1 - active);
        yaw = a[3] + (b[3] - a[3]) * f;
        pitch = a[4] + (b[4] - a[4]) * f;
      } else {
        hand.lerp(this.offset.set(-0.50, 0.79, -0.21 - 0.35 * lunge), active);
      }
      const palm = (striking ? parts.arrow : parts.sash).matrixWorld;
      // Compose with the matching hand socket as scratch, then publish the same pose there.
      const turn = (striking ? parts.handL : parts.handR).matrixWorld;
      const hang = 0.07 + rise * 0.88 - 0.095 * Math.sin(t + sign);
      // Cock back on the tell; keep the original socket through the five
      // contact samples. Roll down into the cuff as the arm comes home.
      const arch = striking ? cock * active : 0;
      const roll = striking ? 1.2 - 1.56 * cock - 0.94 * sink : -0.38;
      const tuck = 1 - (striking ? 1 - sink * 0.4 : 0.59) * active;
      palm.makeRotationY(yaw * active)
        .multiply(turn.makeRotationX(-hang - (pitch - hang) * active))
        .multiply(turn.makeRotationY(roll * active))
        .scale(this.scale.set(1.95 - 1.28 * tuck, 1.45 - 0.81 * tuck + 0.34 * arch, 1.36 - 0.73 * tuck + 0.62 * arch))
        .setPosition(hand);
      turn.copy(palm);
      const shoulder = this.shoulder.set(0.366 * sign, 1.156, 0.022).applyMatrix4(parts.chest.matrixWorld);
      const elbow = this.elbow.lerpVectors(shoulder, hand, 0.48);
      elbow.x += sign * (0.067 + (striking ? 0.29 * across : 0));
      elbow.y -= 0.09 + 0.04 * active;
      if (striking) elbow.z += 0.28 * across;
      this.sleeve((striking ? parts.upperL : parts.upperR).matrixWorld, shoulder, elbow);
      this.sleeve((striking ? parts.armL : parts.armR).matrixWorld, elbow, hand);
    }
  }

  pose(v: CharacterView, parts: Rig['parts'], time: number) {
    const a = v.anim,
      p = clamp(v.animProgress, 0, 1);
    // Preserve the interrupted silhouette. A cancelled hold must not play
    // a cut in recovery; a spirit killed mid-charge keeps that arm pose.
    if (this.previous !== undefined && (a === 'dissolve' || (v.hp <= 0 && a !== 'rise'))) {
      // Retain the last grip, not the telegraph glow or the dash wake.
      this.charge = this.slip = 0;
      return;
    }
    if (a === 'attack') this.tick = Math.min(through, p * 16);
    else if (a !== 'recover') this.tick = 0;
    else if (this.previous !== 'recover' && (this.previous !== 'attack' || this.tick >= centre)) this.tick = through;
    this.previous = a;
    // 30-tick tell: lift for 18 ticks, hold high for 12 before advancing.
    const gathering = a === 'windup' ? smoothstep(0, 0.6, p) : a === 'rush' ? 1 : 0;
    const rest = a === 'recover' ? smoothstep(0.16, 0.92, p) : 0;
    const cutting = a === 'attack' || a === 'recover';
    const lunge =
      a === 'rush' ? smoothstep(0, 0.22, p) : cutting ? (1 - smoothstep(0.04, 0.66, this.tick / 16)) * (1 - rest) : 0;
    this.slip = lunge;
    this.charge = gathering || (a === 'attack' ? 1 - smoothstep(wispContact, 0.72, p) : 0);
    const active = cutting ? 1 - rest : gathering;
    const t = time * 2.75 + v.id * 1.23;
    const cowl = v.maxHp === 3;
    // The taller crown needs a quieter hover to stay inside the hit silhouette.
    const lift = 0.308 + (1 - active) * (cowl ? 0.018 : 0.046) * Math.sin(t) - 0.064 * gathering * (1 - lunge);
    const chamber = gathering * (1 - lunge);
    const lean = 0.43 * lunge - 0.135 * chamber + 0.095 * (1 - rest) * (1 - lunge) * Number(cutting);
    const { hips, chest, hood, neck, sword, offhand } = parts;
    // Settle the floating body into the cut without extending the arms
    // down the lane. Bend both halves around the same point on the sash.
    const drive = 0.235 * active * smoothstep(0, centre, this.tick) * (1 - smoothstep(centre, through, this.tick));
    hips.matrixWorld.makeScale(mantleSize.x, mantleSize.y, mantleSize.z).setPosition(0, lift, drive);
    const pivot = 0.8 * mantleSize.y;
    chest.matrixWorld.compose(
      this.offset.set(0, lift + pivot * (1 - Math.cos(lean)), drive - pivot * Math.sin(lean)),
      this.rotation.setFromAxisAngle(right, lean),
      mantleSize,
    );
    const head = this.offset.set(0, cowl ? 1.526 : 1.481, 0.046).applyMatrix4(chest.matrixWorld);
    hood.matrixWorld.compose(
      head,
      this.rotation.setFromAxisAngle(right, 0.096 + 0.056 * Math.cos(t) + 0.17 * gathering),
      cowl ? cowlSize : hoodSize,
    );
    if (cowl) {
      const scale = (1 - this.cowl.x * 0.21) * (1 + 0.34 * this.charge);
      const wick = this.offset.set(0, 1.022, 0.319).applyMatrix4(chest.matrixWorld);
      neck.matrixWorld.makeScale(scale, scale * (1 + 0.075 * Math.sin(t * 3)), scale).setPosition(wick);
      this.rake(parts, t, lift, active, lunge);
      return;
    } else {
      const flame = 0.068 + 0.026 * this.charge + 0.007 * Math.cos(2.3 * t);
      neck.matrixWorld
        .makeScale(flame, flame, flame)
        .setPosition(0.343, head.y + 0.058 + 0.039 * Math.sin(t * 1.41), head.z - 0.071);
    }

    // Interpolate between planted keys, never advance during a spacing
    // hold. Draw a cancelled guard directly to rest, not through tick 5.
    const k = Math.floor(this.tick),
      first = cut[k],
      next = cut[Math.min(k + 1, through)];
    const f = this.tick - k;
    this.grip.fromArray(first).lerp(this.offset.fromArray(next), f);
    this.blade.fromArray(first, 3).lerp(this.offset.fromArray(next, 3), f);
    this.edge.fromArray(first, 6).lerp(this.offset.fromArray(next, 6), f);
    // Brace at the shoulder during the glide. Only lift the wrists on
    // approach to the plant; the point remains behind both hands.
    const brace = a === 'rush' ? 1 - smoothstep(0.75, 1, p) : gathering;
    this.grip.x -= 0.24 * brace;
    this.grip.y -= 0.39 * brace;
    this.grip.z -= 0.16 * brace + 0.22 * chamber;
    this.grip.lerp(this.offset.set(-0.077, lift + 0.45, 0.337), 1 - active);
    // Lift the guard slightly as the point passes under the wrists.
    this.grip.y += 0.14 * Math.sin(Math.PI * rest);
    this.blade.lerp(this.offset.set(-0.858, -0.514, 0), 1 - active).normalize();
    this.edge.lerp(this.offset.set(0.443, -0.74, 0.506), 1 - active);
    this.flat.crossVectors(this.edge, this.blade).normalize();
    this.edge.crossVectors(this.blade, this.flat);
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
