import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import { clamp, damp, smoothstep } from '../../core/math';

const xAxis = new T.Vector3(1, 0, 0);
const zAxis = new T.Vector3(0, 0, 1);
const rollDuration = 0.42;
const sides = ['l', 'r'] as const;

// All offsets are in the actor's frame (+Z forward). UAL's left and right
// limbs have different bind axes, so a shared local Euler is not sufficient.
export class Motion {
  private cache = new Map<T.Object3D, T.Quaternion>();
  private changed: T.Object3D[] = [];
  private axis = new T.Vector3();
  private dir = new T.Vector3();
  private rot = new T.Quaternion();
  private inv = new T.Quaternion();
  private vx = NaN;
  private vz = 0;
  private vy = 0;
  private lastGround = false;
  private bank = 0;
  private drive = 0;
  private brake = 0;
  private absorb = 0;
  private roll = Infinity;
  private inherited = -1;
  private begin = 0;
  get continuing() {
    return this.inherited >= 0;
  }
  dodgeFraction(p: number) {
    return clamp((p - this.begin) / Math.max(0.001, 1 - this.begin), 0, 1);
  }
  dodgePhase(p: number) {
    return this.continuing ? this.inherited + (0.74 - this.inherited) * this.dodgeFraction(p) : 0.74 * p;
  }
  intensity = 0;
  get rolling() {
    return this.roll < rollDuration;
  }
  get rollPhase() {
    return (0.68 * Math.max(0, this.roll - 0.04)) / (rollDuration - 0.04);
  }
  constructor(private nodes: Record<string, T.Object3D>) {}

  // Restore even constant tracks, which the mixer need not rewrite each frame.
  restore() {
    for (const bone of this.changed) bone.quaternion.copy(this.cache.get(bone)!);
    this.changed.length = 0;
  }
  private save(bone: T.Object3D) {
    if (this.changed.includes(bone)) return;
    if (!this.cache.has(bone)) this.cache.set(bone, new T.Quaternion());
    this.cache.get(bone)!.copy(bone.quaternion);
    this.changed.push(bone);
  }
  private rotate(bone: T.Object3D, axis: T.Vector3, angle: number) {
    if (!angle) return;
    this.save(bone);
    const local = this.axis.copy(axis).applyQuaternion(bone.parent!.getWorldQuaternion(this.inv).invert());
    bone.quaternion.premultiply(this.rot.setFromAxisAngle(local, angle));
  }
  private aim(bone: T.Object3D, end: T.Object3D, x: number, y: number, z: number, weight: number) {
    this.save(bone);
    const local = bone.parent!.getWorldQuaternion(this.inv).invert();
    const direction = this.dir.set(x, y, z).normalize().applyQuaternion(local);
    const from = this.axis.copy(end.position).normalize().applyQuaternion(bone.quaternion);
    this.rot.setFromUnitVectors(from, direction).multiply(bone.quaternion);
    bone.quaternion.slerp(this.rot, weight);
  }
  update(v: CharacterView, dt: number) {
    const { x, y, z } = v.vel,
      speed = Math.hypot(x, z);
    const known = Number.isFinite(this.vx) && dt < 0.15;
    const a = v.anim;
    // A dodge owns the motor immediately, but continues the already visible
    // roll from its last displayed phase, even if this tick skipped ahead.
    if (a !== 'dodge' || !known) this.inherited = -1;
    else if (this.rolling) {
      this.inherited = this.rollPhase;
      this.begin = v.animProgress;
    }
    const red = v.kind === 'ninja';
    const strength = red ? 0.74 : 1;
    // Differentiate velocity, not facing: locking on or moving the camera
    // while standing still must not tip the character. Filter over ~70 ms.
    if (dt > 0 && known) {
      const lateral = ((x - this.vx) * Math.cos(v.yaw) - (z - this.vz) * Math.sin(v.yaw)) / dt;
      const forward = (speed - Math.hypot(this.vx, this.vz)) / dt;
      this.bank = damp(this.bank, clamp(lateral / 42, -1, 1) * smoothstep(3, red ? 7 : 11, speed), 14, dt);
      this.drive = damp(this.drive, clamp(forward / 55, -1, 1), 15, dt);
      // Even an instantaneous velocity cutoff needs a readable catch.
      this.brake = Math.max(0, this.brake - dt);
      if (forward < -35 && Math.hypot(this.vx, this.vz) > 6) this.brake = 0.21;
      this.absorb = Math.max(0, this.absorb - dt);
      this.roll += dt;
      if (v.grounded && !this.lastGround && this.vy < -6 && speed > 4) {
        this.absorb = 0.19;
        if (!red && a === 'land' && this.vy < -16 && speed > 8) this.roll = 0;
      }
    } else if (!known) {
      this.drive = this.bank = this.absorb = this.brake = 0;
      this.roll = Infinity;
    }
    // The recovery is visual only. Never hold an attack, new jump or dodge.
    if (!v.grounded || (a !== 'land' && a !== 'sprint' && a !== 'run')) this.roll = Infinity;
    this.lastGround = v.grounded;
    this.vx = x;
    this.vz = z;
    this.vy = y;
    this.intensity =
      !this.rolling && (a === 'sprint' || a === 'waterSkim' || a === 'run' || (!red && a === 'throw' && v.grounded))
        ? smoothstep(red ? 4.5 : 7.6, red ? 7.5 : 12.5, speed) * strength
        : 0;
  }
  apply(v: CharacterView, phase: number, right: boolean, fade: number) {
    if (this.rolling || v.height < 1.35) return;
    const a = v.anim,
      n = this.nodes,
      speed = Math.hypot(v.vel.x, v.vel.z);
    const fast = this.intensity;
    const red = v.kind === 'ninja';
    const strength = red ? 0.74 : 1;
    const cycle = phase * 2 * Math.PI;
    const wall = a === 'wallRun';
    const air = a === 'jump' || a === 'fall';
    const gait =
      a === 'sprint' || a === 'run' || a === 'waterSkim' || (!red && a === 'throw' && v.grounded && speed > 4);
    const stopping = a === 'skid' || a === 'idle' || a === 'walk';
    if (!(gait || air || wall || stopping)) return;
    const airborne = smoothstep(3, 11, speed) * strength;
    const sink = this.absorb > 0 && gait ? Math.sin((Math.PI * this.absorb) / 0.19) : 0;
    const wallSide = right ? -1 : 1;
    const pitch = gait
      ? 0.067 * strength + 0.29 * fast + this.drive * 0.13 + 0.2 * sink
      : air
        ? 0.42 * airborne
        : wall
          ? 0.085
          : Math.min(0, this.drive) * 0.23 - 0.19 * Math.sin((Math.PI * this.brake) / 0.21);
    const bank = wall ? wallSide * 0.75 * fade : gait || air ? this.bank * 0.31 * strength : 0;
    if (!pitch && !bank && !wall && !air) return;
    // Pitch the pelvis too, but counter-rotate both thighs. The planted feet
    // remain on their measured UAL trajectories, independent of torso lean.
    const hips = pitch * 0.39;
    this.rotate(n.pelvis, xAxis, hips);
    for (const side of sides) {
      const thigh = n['thigh_' + side];
      this.rotate(thigh, xAxis, -hips);
      // Extend in flight only. Either toe keeps its native velocity through
      // the plant (left at .04–.20, right at .54–.70 of the cycle).
      if (fast && !red) {
        const split = Math.cos(cycle - 0.91 * 2 * Math.PI);
        const reach = fast * 0.21 * split * smoothstep(0.57, 1, Math.abs(split));
        this.rotate(thigh, xAxis, side === 'l' ? -reach : reach);
      }
      if (air) {
        const tuck = airborne * smoothstep(-14, -3, v.vel.y);
        this.rotate(thigh, xAxis, -tuck * (side === 'l' ? 0.67 : 0.17));
        this.rotate(n['calf_' + side], xAxis, tuck * 0.48);
      }
    }
    const skim = a === 'waterSkim' ? 0.11 * clamp(v.animTime / 0.1, 0, 1) : 0;
    this.rotate(n.spine_01, xAxis, pitch - hips + skim);
    this.rotate(n.spine_01, zAxis, -bank);
    this.rotate(n.Head, xAxis, -(pitch + skim) * 0.75);
    this.rotate(n.Head, zAxis, bank * 0.28);
    if (wall) {
      // Trail a palm along the wall; the contact solver plants the fingers.
      const s = right ? 'r' : 'l';
      this.aim(n['upperarm_' + s], n['lowerarm_' + s], wallSide * 0.6, 0.32, -0.68, 0.86 * fade);
      this.aim(n['lowerarm_' + s], n['hand_' + s], wallSide * 0.7, 0.2, -0.58, 0.84 * fade);
    } else if ((fast || air) && a !== 'throw') {
      for (const side of sides) {
        const sign = side === 'l' ? 1 : -1;
        const pump = Math.sin(cycle) * sign;
        const weight = air ? airborne * 0.78 : fast * 0.98;
        this.aim(
          n['upperarm_' + side],
          n['lowerarm_' + side],
          sign * (air ? 0.86 : 0.42),
          -0.14 + 0.45 * pump,
          -1,
          weight,
        );
        this.aim(n['lowerarm_' + side], n['hand_' + side], sign * 0.32, -0.09 + 0.37 * pump, -1, weight);
      }
    }
  }
}
