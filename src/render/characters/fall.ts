import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import { angleDiff, clamp, smoothstep } from '../../core/math';
import { costumePoints, panelFloor } from './ground';
import type { Rig } from './pose';

const up = new T.Vector3(0, 1, 0);
const skins = new WeakMap<T.BufferGeometry, number[]>();

// The motor owns the flight of the collision centre. Below it, sample the
// buckling legs and loose limbs in the nearest fall hemisphere, then add
// rotation and overrun from the impulse. All envelopes use simulation time.
export class DeathFall {
  private readonly panels;
  private previous = new T.Vector3();
  private local = new T.Vector3();
  private p = new T.Vector3();
  private q = new T.Quaternion();
  private yaw = 0;
  private twist = 0;
  private impulse = 0;
  private sign = 1;
  private age = -1;
  private sampled = false;
  private grounded = false;
  private entry = -1;
  private start = new T.Vector3();
  private bank = new T.Quaternion();
  private size = new T.Vector3(1, 1, 1);
  capture(rig: Rig, age: number) {
    // A delayed first sample may arrive when the body is already at rest.
    this.entry = age < 0.16 ? age : -1;
    this.start.copy(rig.scene.position);
    this.bank.copy(rig.scene.quaternion);
    this.size.copy(rig.scene.scale);
    this.yaw = rig.yaw;
  }
  get weight() {
    return this.entry < 0 ? 1 : smoothstep(0, 0.135, this.age - this.entry);
  }
  readonly plane = new T.Plane();
  get active() {
    return this.age >= 0;
  }
  get clip() {
    return this.sign > 0 ? 'Death02' : 'Death01';
  }
  get seconds() {
    // Speed up the weightless pause on the knees, leaving time for the
    // trailing boots to kick up, fall back, and stop before the end card.
    const duration = this.sign > 0 ? 1.76 : 1.65;
    return Math.min(duration, this.age * (1.22 + 0.16 * this.impulse));
  }
  private readonly visible: number[];
  constructor(skin: T.BufferGeometry, geometry?: T.BufferGeometry) {
    this.panels = costumePoints('player', geometry);
    // The original mannequin face is trimmed out of the index buffer. It
    // must not prop up the hood during a face-first landing.
    this.visible = skins.get(skin) ?? [...new Set(skin.index!.array)];
    skins.set(skin, this.visible);
  }

  held(v: CharacterView) {
    return v.anim === 'dead' && this.age === v.animTime;
  }

  update(v: CharacterView) {
    if (v.anim !== 'dead') {
      this.previous.copy(v.vel);
      this.age = this.entry = -1;
      return v.yaw;
    }
    if (!this.active || v.animTime < this.age) {
      // Sample once: knockback is rapidly braked, or cancelled by a wall.
      const dir = (v as CharacterView & { deathDir?: CharacterView['vel'] }).deathDir;
      const speed = Math.hypot(v.vel.x, v.vel.z);
      const hit = dir && Math.hypot(dir.x, dir.z) > 0.001 ? dir : speed > 0.001 ? v.vel : this.previous;
      const heading = Math.hypot(hit.x, hit.z) > 0.001 ? Math.atan2(hit.x, hit.z) : v.yaw + Math.PI;
      this.sampled = false;
      if (this.entry < 0) this.yaw = v.yaw;
      this.sign = Math.cos(heading - this.yaw) >= 0 ? 1 : -1;
      this.twist = angleDiff(this.yaw, heading + (this.sign < 0 ? Math.PI : 0));
      this.impulse = clamp(speed / 8, 0, 1);
    }
    this.age = v.animTime;
    return this.yaw + this.twist * smoothstep(0.035, 0.6, this.age) * this.weight;
  }

  // A critically damped impulse: the chest yields immediately, then the
  // head catches up. Rotate about the strike axis, not the clip's local X.
  recoil(bone: T.Object3D, yaw: number, head: boolean) {
    const t = this.age * (head ? 7 : 5);
    const kick = this.weight * t * Math.exp(1 - t) * (1 - smoothstep(0.36, 0.74, this.age));
    const angle = (this.sign > 0 ? 0.24 : 0.46) + this.impulse * 0.29;
    const d = this.yaw + this.twist - yaw;
    const axis = this.p
      .set(Math.cos(d), 0, -Math.sin(d))
      .applyQuaternion(bone.parent!.getWorldQuaternion(this.q).invert());
    bone.quaternion.premultiply(this.q.setFromAxisAngle(axis, this.sign * angle * kick * (head ? -0.57 : 1)));
    bone.updateMatrixWorld(true);
  }

  tripping = false;
  trip(v: CharacterView, rig: Rig) {
    this.tripping = true;
    const { scene, parts } = rig;
    const { x, y, z } = v.pos;
    const ground = rig.groundSampler?.(x, z, y);
    const n = this.plane.normal.copy(ground?.normal ?? up).normalize();
    this.plane.constant = -this.p.set(x, ground?.y ?? y, z).dot(n);
    const local = this.local.copy(n).applyAxisAngle(up, -rig.yaw);
    // Knockback lands supine. Pitch its shoulders over the caught feet
    // instead, pivoting at the belt and carrying the chest along +Z.
    const p = v.animProgress;
    const w = 1 - smoothstep(0.61, 0.87, p);
    const hip = this.p.setFromMatrixPosition(parts.hips.matrixWorld);
    const spine = this.start.setFromMatrixPosition(parts.hood.matrixWorld).sub(hip);
    // Roll past horizontal as the toes touch so they don't prop the
    // chest in midair. Release the shoulders first on the way back up.
    const pitch = 1.62 * smoothstep(0, 0.26, p) - Math.atan2(spine.z, spine.y);
    scene.quaternion.setFromUnitVectors(up, local).slerp(this.q.identity(), 1 - w);
    scene.rotateX(pitch * w * smoothstep(0, 0.12, p));
    scene.position.sub(hip).applyQuaternion(scene.quaternion).add(hip);
    scene.position.z += 0.53 * smoothstep(0, 0.26, p) * w;
    scene.updateMatrixWorld(true);
    this.project(v, rig, local, 1, 0.57 * w);
  }

  settle(v: CharacterView, rig: Rig) {
    const { scene, parts } = rig;
    const { x, y, z } = v.pos;
    // A ledge ceases to support us the instant the motor loses contact.
    // Project the airborne silhouette against the moving feet, not the
    // last roof tangent. The landing sample supplies the new normal.
    const n = v.grounded ? this.plane.normal : up;
    // Tangent per contact, not per metre of knockback. The host may reuse
    // its result, so copy into our plane before any more sampling occurs.
    if (!this.sampled || (v.grounded && !this.grounded)) {
      this.sampled = true;
      const ground = rig.groundSampler?.(x, z, y);
      this.plane.normal.copy(ground?.normal ?? up).normalize();
      this.plane.constant = -this.p.set(x, ground?.y ?? y, z).dot(this.plane.normal);
    }
    this.grounded = v.grounded;
    const w = this.weight;
    const local = this.local.copy(n).applyAxisAngle(up, -rig.yaw);
    scene.quaternion.setFromUnitVectors(up, local).slerp(this.q.identity(), 1 - smoothstep(0, 0.45, this.age));
    // The chest carries on after the motor brakes. Let the belt swing past
    // the hips, then damp to zero before the last boot hits the ground.
    const overrun = (0.065 + 0.14 * this.impulse) * (1 - Math.exp(-4.5 * Math.min(1.23, this.age)));
    const d = this.yaw + this.twist - rig.yaw;
    scene.position
      .set(Math.sin(d), 0, Math.cos(d))
      .multiplyScalar(this.sign * overrun)
      .applyQuaternion(scene.quaternion);
    scene.quaternion.slerp(this.bank, 1 - w);
    scene.position.lerp(this.start, 1 - w);
    scene.scale.lerp(this.size, 1 - w);
    parts.hips.rotation.y = w * 0.27 * Math.sin(this.age * 12) * (1 - smoothstep(0.36, 1.24, this.age));
    scene.updateMatrixWorld(true);

    this.project(v, rig, local, w, 0.57 * smoothstep(0.84, 1.26, this.age));
  }

  private project(v: CharacterView, rig: Rig, local: T.Vector3, w: number, drapeWeight: number) {
    const { scene, body, parts } = rig;
    const gap = v.grounded ? this.plane.distanceToPoint(this.p.copy(v.pos)) : 0;
    // The first support changes from sole to knee, then to hip/shoulder or
    // palm. Project the actual skin, not the upright capsule or just a toe.
    const positions = body.geometry.attributes.position;
    let floor = Infinity;
    for (const i of this.visible) {
      this.p.fromBufferAttribute(positions, i);
      floor = Math.min(floor, body.applyBoneTransform(i, this.p).dot(local));
    }
    // A standing downhill foot may already be below the tangent. Inherit
    // that correction too; do not pop the whole actor up on the fatal tick.
    const lift = (w * (0.005 - floor - gap)) / Math.max(0.1, local.y);
    scene.position.y += lift;
    scene.updateMatrixWorld(true);
    parts.sword.matrixWorld.makeScale(0, 0, 0);
    if (v.ninjaClass === 'bandit') parts.sash.matrixWorld.copy(parts.hips.matrixWorld);
    else parts.sash.matrixWorld.makeScale(0, 0, 0);
    // Fold soft panels against the support plane. A rigid skirt otherwise
    // holds the entire back hundreds of millimetres above the ground.
    floor += lift * local.y;
    for (let i = 0; i < this.panels.length; i++) {
      const m = rig.matrices[i];
      const low = panelFloor(m, this.panels[i], local);
      // The free tails also settle under gravity when the player lands
      // face down, rather than sticking straight up above the belt.
      const drape = m === parts.hips.matrixWorld ? drapeWeight : 0;
      if (low >= floor && !drape) continue;
      const pivot = this.p.setFromMatrixPosition(m).dot(local);
      const fold = w * clamp((floor - low) / Math.max(0.001, pivot - low), drape, 0.78);
      const e = m.elements;
      for (let j = 0; j < 3; j++) {
        this.p.setFromMatrixColumn(m, j);
        this.p.addScaledVector(local, -fold * this.p.dot(local)).toArray(e, 4 * j);
      }
      m.setPosition(
        this.p.setFromMatrixPosition(m).addScaledVector(local, w * Math.max(0, floor - low - fold * (pivot - low))),
      );
    }
  }
}
