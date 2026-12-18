import * as T from 'three';
import type { Vec3 } from '../../core/math';
import type { FireZoneView, GroundSampler } from '../../core/contract';
import { Batch, Stamp } from './ink';

const tau = 2 * Math.PI;
const ink = new T.Color('#1b1315'), smoke = new T.Color('#391b22'), bone = new T.Color('#fff8df');
const scarlet = new T.Color('#d21e0a'), orange = new T.Color('#ff6721'), ember = new T.Color('#ffce59');
const blue = new T.Color('#285cbc'), ice = new T.Color('#62e4ff'), steel = new T.Color('#19304c');
const bronze = new T.Color('#e48b40');
const x = new T.Vector3(1, 0, 0), y = new T.Vector3(0, 1, 0), z = new T.Vector3(0, 0, 1);
const unit = (v: number) => Math.max(0, Math.min(1, v));

/** Reuse the four VFX streams. A tell never competes with fading cosmetic particles
 * for a stroke slot. Embers and curls are deterministic at a given simulation time. */
export class Encounters {
  private eye = new T.Vector3(); private right = new T.Vector3(); private up = new T.Vector3();
  private axis = new T.Vector3(); private side = new T.Vector3(); private cross = new T.Vector3();
  private p = new T.Vector3(); private center = new T.Vector3(); private w = new T.Vector3();
  private scale = new T.Vector3(); private m = new T.Matrix4(); private t = 0;
  private q = new T.Quaternion(); private rot = new T.Quaternion();
  private zones = Array.from({ length: 24 }, () => ({ id: 0, pos: new T.Vector3(), normal: new T.Vector3(),
    radius: 0, remaining: 0, friendly: false, fresh: false }));
  constructor(private camera: T.PerspectiveCamera, private stamps: Batch, private ribbons: Batch, private decals: Batch) {}

  begin(time: number) {
    this.t = time;
    this.eye.copy(z).applyQuaternion(this.camera.quaternion);
    this.right.copy(x).applyQuaternion(this.camera.quaternion);
    this.up.copy(y).applyQuaternion(this.camera.quaternion);
  }
  clear() { for (const zone of this.zones) zone.remaining = 0; }
  extinguish(id: number) {
    for (const zone of this.zones) if (zone.id === id) zone.remaining = 0;
  }
  ignite(id: number, pos: Vec3, radius: number, duration: number, friendly: boolean, sample?: GroundSampler) {
    let slot = this.zones[0];
    for (const z of this.zones) {
      if (z.id === id && z.remaining > 0) { slot = z; break; }
      if (z.remaining < slot.remaining) slot = z;
    }
    const ground = sample?.(pos.x, pos.z, pos.y);
    slot.id = id; slot.remaining = duration; slot.radius = radius; slot.friendly = friendly;
    slot.pos.copy(pos); slot.normal.copy(ground?.normal ?? y); slot.fresh = true;
  }
  hazards(dt: number, snapshots?: readonly FireZoneView[], sample?: GroundSampler) {
    // A complete snapshot wins over elapsed-time estimates and missing events.
    // Keep sampled normals for stationary patches rather than raycasting per frame.
    if (snapshots) {
      for (const zone of this.zones) zone.fresh = false;
      for (const patch of snapshots) {
        let cached = false;
        for (const zone of this.zones) {
          if (zone.remaining <= 0 || zone.id !== patch.id || zone.pos.distanceToSquared(patch.pos) > 1e-6) continue;
          zone.radius = patch.radius; zone.remaining = patch.duration - patch.age;
          zone.friendly = patch.faction === 'player'; zone.fresh = true; cached = true; break;
        }
        if (!cached) this.ignite(patch.id, patch.pos, patch.radius, patch.duration - patch.age, patch.faction === 'player', sample);
      }
      for (const zone of this.zones) if (!zone.fresh) zone.remaining = 0;
    }
    let active = 0;
    for (const zone of this.zones) if (zone.remaining > 0) active++;
    for (const zone of this.zones) {
      if (zone.remaining <= 0) continue;
      if (!zone.fresh) zone.remaining -= dt;
      zone.fresh = false;
      this.fire(zone.pos, zone.radius, zone.normal, zone.remaining, zone.friendly, active > 4);
    }
  }
  private depth(p: T.Vector3) { return this.eye.dot(this.camera.position) - this.eye.dot(p); }
  private brush(p: T.Vector3, tile: Stamp, width: number, h: number, angle: number, color: T.Color, opacity = 1) {
    const d = this.depth(p);
    if (d < 0.36 || opacity <= 0) return;
    const zoom = Math.max(this.camera.projectionMatrix.elements[0], this.camera.projectionMatrix.elements[5]);
    const limit = unit(0.84 * d / (Math.max(width, h) * zoom));
    this.q.copy(this.camera.quaternion).multiply(this.rot.setFromAxisAngle(z, angle));
    this.m.compose(p, this.q, this.scale.set(width * limit, h * limit, 1));
    this.stamps.add(this.m, color, opacity * unit((d - 0.36) / 1.1), tile);
  }
  private ring(p: T.Vector3, r: number, normal: T.Vector3, axis: T.Vector3, angle: number, arc: number, width: number, color: T.Color, alpha = 1, lift = 0.04) {
    this.cross.crossVectors(normal, axis).normalize();
    this.m.makeBasis(axis, this.cross, normal).scale(this.scale.set(r, r, lift)).setPosition(p);
    this.ribbons.add(this.m, color, alpha, angle, arc, width);
  }
  private flame(p: T.Vector3, h: number, twist: number, alpha: number) {
    this.brush(p, Stamp.Rise, h * 0.86, h, twist, scarlet, alpha);
    this.w.copy(p).addScaledVector(this.right, -0.07 * h); this.w.y -= h * 0.079;
    this.brush(this.w, Stamp.Rise, h * 0.51, h * 0.78, twist - 0.13, orange, alpha);
    this.brush(this.w, Stamp.Rise, h * 0.31, h * 0.45, twist + 0.1, ember, alpha);
  }

  /** A fine continuous hot rim is the exact damage radius. The heavier loaded
   * stroke and windblown vermilion tongues sit inside it, not outside. */
  fire(pos: Vec3, r: number, normal: Vec3, remaining: number, friendly = false, sparse = false) {
    if (remaining <= 0 || r <= 0) return;
    const n = this.axis.copy(normal).normalize();
    const a = this.side.copy(x).projectOnPlane(n).normalize();
    const center = this.center.copy(pos).addScaledVector(n, 0.067);
    const t = this.t, heat = 0.45 + 0.55 * unit(remaining * 3);
    this.ring(center, r, n, a, 0, tau, 0.11, ink);
    this.ring(center, r * 0.972, n, a, t, tau, 0.23, friendly ? steel : scarlet, 1, 0.09);
    this.ring(center, r * 0.993, n, a, 1.3 - t * 1.6, tau, 0.072, friendly ? ice : ember, 1, 0.085);
    this.ring(center, r * 0.74, n, a, t * 1.7, 5.6, 0.56, scarlet, 0.72, 0.06);
    const b = this.cross.crossVectors(n, a);
    this.m.makeBasis(a, b, n).scale(this.scale.set(2.12 * r, 2.12 * r, 1)).setPosition(center);
    this.decals.add(this.m, scarlet, 0.72, Stamp.Mist);
    this.decals.add(this.m, smoke, 0.7, Stamp.Spill);
    const count = Math.min(sparse ? 8 : 22, Math.ceil(8 * r + 6));
    for (let i = 0; i < count; i++) {
      const th = i * 2.39996 + 0.09 * Math.sin(i + t * 2);
      const phase = (0.88 * t + i * 0.607) % 1;
      const dist = r * (i % 3 ? 0.78 + 0.08 * Math.sin(i * 7) : 0.6 * (i % 7) / 7);
      const h = (0.4 + (0.42 + 0.22 * Math.sin(i)) * Math.sin(Math.PI * phase)) * heat;
      const p = this.p.copy(center).addScaledVector(a, dist * Math.cos(th)).addScaledVector(b, dist * Math.sin(th));
      p.y += h * 0.41;
      this.flame(p, friendly ? h * 0.74 : h, 0.34 * Math.sin(th + t * 3) - 0.16, friendly ? 0.71 : 0.98);
      p.y += 1.5 * phase; p.x += phase * phase * 0.55;
      if (sparse) continue;
      if (i % 2) this.brush(p, Stamp.Mist, 1.2, 1.6, th, ink, 0.46 * (1 - phase));
      this.brush(p, Stamp.Brush, 0.048 + phase * 0.15, 0.052, 1.2 + 0.28 * Math.sin(i), i % 2 ? ember : ink, 1 - phase);
    }
  }
  levitate(pos: Vec3, height: number, power: number) {
    const t = this.t * 4, p = this.center.copy(pos).addScaledVector(this.eye, -0.38);
    p.y += height * 0.57;
    const r = 0.7 + power * 0.88;
    this.brush(p, Stamp.Mist, r * 3.5, r * 3.2, t * 0.2, orange, 0.88);
    this.ring(p, r, this.eye, this.right, t, 5.7, 0.25, scarlet);
    this.ring(p, r * 0.92, this.eye, this.right, 2 - t, 5.2, 0.1, ember);
    for (let i = 0; i < 10; i++) {
      const a = i * tau / 10 + t * 0.34;
      this.p.copy(p).addScaledVector(this.right, Math.cos(a) * r).addScaledVector(this.up, Math.sin(a) * r);
      this.flame(this.p, 0.46 + 0.5 * power, a - 0.64, 0.87);
    }
  }
  fireball(pos: Vec3, vel: Vec3) {
    const dir = this.axis.copy(vel).normalize();
    const angle = Math.atan2(dir.dot(this.up), dir.dot(this.right)) - Math.PI / 2;
    for (let i = 7; i >= 0; i--) {
      const p = this.p.copy(pos).addScaledVector(dir, -i * 0.17);
      const s = Math.sin(14 * this.t + i * 1.15); p.y += s * i * 0.017;
      this.brush(p, Stamp.Mist, 0.75, 0.74, i, i > 2 ? ink : orange, 0.97 - i * 0.09);
      this.brush(p, Stamp.Rise, (0.74 - i * 0.09), 1 - i * 0.086, angle + Math.PI + 0.32 * s, i > 4 ? smoke : scarlet, 1 - i * 0.068);
    }
    this.brush(this.p, Stamp.Spill, 0.69, 0.69, this.t * 5, orange);
    this.brush(this.p, Stamp.Star, 0.91, 0.71, angle, bone);
  }
  exposed(pos: Vec3, height: number, fraction: number) {
    const p = this.p.copy(pos); p.y += height + 0.35;
    const remaining = unit(fraction);
    this.brush(p, Stamp.Mist, 1.42, 1.1, 0, steel, 0.84);
    this.brush(p, Stamp.Seal, 0.85, 0.85, -this.t * 2, steel);
    this.brush(p, Stamp.Seal, 0.72, 0.72, this.t, ice);
    for (let i = -1; i <= 1; i += 2) {
      this.brush(p, Stamp.Brush, 0.54, 0.11, i * 0.79, bone);
    }
    this.ring(p, 0.38, this.eye, this.right, 1.57, -tau * remaining, 0.088, bone);
  }
  /** A disappearing boss pulls cold trailing curls inwards. Arrival reverses them. */
  spectral(pos: Vec3, strength: number, arriving: boolean) {
    const t = this.t * 5 * (arriving ? -1 : 1), p = this.center.copy(pos); p.y += 1.18;
    this.brush(p, Stamp.Mist, 2.78, 3.87, 0, steel, strength);
    this.brush(p, Stamp.Rift, 1.64, 3.54, 0.27, ice, strength);
    this.brush(p, Stamp.Brush, 3.3, 0.17, 1.84, bone, strength);
    for (let i = 0; i < 16; i++) {
      const angle = i * 2.4 + t, radius = strength * (0.63 + 0.19 * Math.cos(i));
      this.p.copy(pos); this.p.x += Math.sin(angle) * radius; this.p.z += Math.cos(angle) * radius;
      this.p.y += 0.42 + i * 0.114;
      this.brush(this.p, Stamp.Rise, 0.5, 1.26, -0.18 + 0.44 * Math.sin(angle), i % 3 ? blue : ice, 0.83 * strength);
    }
  }
  flyingCleaver(pos: Vec3, vel: Vec3) {
    const p = this.p.copy(pos);
    if (this.depth(p) < 0.63) return;
    const angle = Math.atan2(vel.y, vel.x) + this.t * 17;
    this.ring(p, 0.41, this.eye, this.right, angle, 4.3, -0.35, ink);
    this.ring(p, 0.43, this.eye, this.right, angle, 3.92, 0.21, bronze);
    this.brush(p, Stamp.Star, 0.48, 0.54, angle, bone);
    this.axis.copy(vel).normalize(); p.addScaledVector(this.axis, -0.54);
    this.side.crossVectors(this.eye, this.axis).normalize();
    this.m.makeBasis(this.axis, this.side, this.eye).scale(this.scale.set(1.27, 0.28, 1)).setPosition(p);
    this.stamps.add(this.m, ink, 0.8, Stamp.Brush);
  }
  rush(from: Vec3, to: Vec3, alpha: number, enemy: boolean) {
    const axis = this.axis.subVectors(to, from), length = axis.length();
    if (length < 0.1) return;
    axis.normalize(); this.side.crossVectors(this.eye, axis);
    if (this.side.lengthSq() < 0.001) this.side.copy(this.right);
    else this.side.normalize();
    const p = this.center.copy(from).lerp(to, 0.5); p.y += enemy ? 0.62 : 0.81;
    for (let i = -2; i <= 2; i++) {
      this.p.copy(p).addScaledVector(this.side, 0.21 * i);
      this.m.makeBasis(axis, this.side, this.eye).scale(this.scale.set(length, i ? 0.11 : 0.82, 1)).setPosition(this.p);
      this.stamps.add(this.m, i < 1 ? ink : enemy ? bronze : scarlet, alpha, Stamp.Brush);
    }
  }
  /** A forward-raking plume, not the burning ground signal used by enemies. */
  burst(pos: Vec3, dir: Vec3, r: number, t: number) {
    const spread = 1 - (1 - t) ** 3, alpha = unit(1.6 * (1 - t));
    const yaw = Math.atan2(dir.x, dir.z);
    for (let i = -6; i <= 6; i++) {
      const angle = yaw + 0.107 * i;
      const d = r * spread * (0.86 + Math.cos(i * 11) * 0.13);
      const h = (1 - t) * (1.18 + Math.cos(6 + i * 7) * 0.42) + 0.52;
      this.p.copy(pos); this.p.x += d * Math.sin(angle); this.p.z += d * Math.cos(angle); this.p.y += 0.45 * h;
      this.brush(this.p, Stamp.Mist, h, h, angle, smoke, alpha);
      this.flame(this.p, h, i * 0.07, alpha);
    }
    const p = this.center.copy(pos); p.y += 0.19;
    const axis = this.axis.set(Math.sin(yaw), 0, Math.cos(yaw));
    this.ring(p, r * spread, y, axis, -0.8, 1.6, -0.45, ink, alpha, 0.4);
    this.ring(p, r * spread, y, axis, -0.7, 1.4, 0.13, orange, alpha, 0.55);
  }
  step(pos: Vec3, t: number, arrival: boolean) {
    const a = Math.sin(Math.PI * Math.sqrt(t)), h = 3.02 * unit(t * 6);
    const p = this.center.copy(pos).addScaledVector(this.eye, arrival ? -0.4 : 0);
    p.y += h * 0.44;
    this.brush(p, Stamp.Mist, 2.9 * a, h, 0, steel, a * 0.51);
    this.brush(p, Stamp.Rift, 1.47 * a, h, -0.41, ink, a);
    this.brush(p, Stamp.Brush, h * 1.06, 0.45 * a, 1.15, ink, a);
    this.brush(p, Stamp.Brush, h * 0.8, 0.12 * a, 1.14, scarlet, a);
    this.p.copy(pos); this.p.y += 0.08;
    this.ring(this.p, 1.16 * (arrival ? 0.3 + t : 1 - t), y, x, t * 5, 5.6, 0.36, ink, a);
  }
  cleavers(pos: Vec3, yaw: number, height: number, t: number) {
    const a = this.axis.set(Math.sin(yaw), 0, Math.cos(yaw));
    const p = this.center.copy(pos); p.y += height * 0.55;
    const fade = unit(2 - 2 * t);
    for (let side = -1; side <= 1; side += 2) {
      const n = this.side.copy(y).applyAxisAngle(a, side * 0.51);
      const reach = (1 - (1 - t) ** 4) * side * 3.5;
      const r = 1.83 + 0.34 * t;
      this.ring(p, r, n, a, -1.81 * side, reach, -0.35, ink, fade);
      this.ring(p, r + 0.08, n, a, -1.76 * side, reach, 0.143, bronze, fade);
      this.ring(p, r + 0.12, n, a, -1.61 * side, reach, 0.05, bone, fade);
    }
  }
}
