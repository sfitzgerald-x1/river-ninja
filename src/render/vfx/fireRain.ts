import * as T from 'three';
import type { CharacterView, GroundSampler, ProjectileView } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { Stamp, type Batch } from './ink';
import type { Flame } from './sorcerer';

const forward = new T.Vector3(0, 0, 1);
const clamp = (x: number) => Math.max(0, Math.min(1, x));
const shadow = new T.Color('#201132');
class Arc {
  id = -1; seen = false; splash = false; age = 0;
  readonly path = Array.from({ length: 16 }, () => new T.Vector3());
  readonly times = new Float64Array(this.path.length);
  count = 0; head = 0;
  push(p: Vec3, t: number) {
    this.head = (this.head + 1) % this.path.length;
    this.path[this.head].copy(p); this.times[this.head] = t;
    this.count = Math.min(this.path.length, this.count + 1);
  }
}

/** Only rising throws enter this pool. Trace actual positions: neither the staff nor
 * a warped caster can tug the fountain around once a flame has left the crook. */
export class FireRain {
  private arcs: Arc[] = [];
  private light = new T.Vector3(); private power = 0;
  private axis = new T.Vector3(); private cross = new T.Vector3(); private eye = new T.Vector3();
  private p = new T.Vector3(); private size = new T.Vector3(); private m = new T.Matrix4();
  private rotation = new T.Quaternion(); private time = 0;
  constructor(private camera: T.PerspectiveCamera, private stamps: Batch, private ground: Batch) {}
  clear() { for (const a of this.arcs) a.id = -1; this.power = 0; }
  launch(id: number, from: Vec3, time: number) {
    let a = this.arcs.find(q => q.id === id) ?? this.arcs.find(q => q.id < 0);
    if (!a) { a = new Arc(); this.arcs.push(a); }
    a.id = id; a.splash = false; a.age = a.count = 0; a.push(from, time);
  }
  hit(id: number, pos: Vec3, floor: boolean) {
    const a = this.arcs.find(q => q.id === id);
    if (!a) return;
    if (!floor) { a.id = -1; return; }
    a.splash = true; a.age = 0; a.path[0].copy(pos);
  }
  begin(time: number) {
    this.time = time; this.power = 0; this.light.setScalar(0);
    for (const a of this.arcs) a.seen = false;
  }
  /** The same two batches as the ordinary bolt. No scene lights, shadow maps or per-ball draws. */
  trace(shot: ProjectileView, f: Flame, floor: number) {
    const a = this.arcs.find(q => q.id === shot.id && !q.splash);
    if (!a) return false;
    a.seen = true;
    const p = shot.pos, t = this.time;
    const h = clamp((p.y - floor - 2) / 5) * (.75 + .25 * Math.sin(t * 6 + p.x * .4 + p.z * .26));
    this.light.addScaledVector(p, h); this.power += h;
    this.eye.subVectors(this.camera.position, p).normalize();
    let end: Vec3 = p;
    for (let k = 0; k < a.count; k++) {
      const i = (a.head - k + a.path.length) % a.path.length, old = a.path[i];
      const fade = 1 - clamp((t - a.times[i]) / .32);
      if (!fade) break;
      this.axis.subVectors(end, old);
      const length = this.axis.length();
      if (length < .035) continue;
      if (length > 4) break; // Never bridge a seek or a discontinuity.
      this.axis.multiplyScalar(1 / length);
      this.cross.crossVectors(this.axis, this.eye).normalize();
      this.p.copy(old).lerp(end, .5);
      this.m.makeBasis(this.cross, this.axis, this.eye).scale(this.size.set(.44 * fade, length * 1.85 + .17, 1)).setPosition(this.p);
      this.stamps.add(this.m, f.edge, .85 * fade, Stamp.Bead);
      this.m.scale(this.size.set(.36, .96, 1)); this.stamps.add(this.m, f.small, .78 * fade, Stamp.Bead);
      end = old;
    }
    if (t - a.times[a.head] >= .022) a.push(p, t);
    this.m.compose(this.p.copy(p), this.camera.quaternion, this.size.setScalar(1.9 + .27 * Math.sin(shot.id + t * 10)));
    this.stamps.add(this.m, f.spark, .68 * h, Stamp.Mist);
    return true;
  }
  finish(dt: number, views: readonly CharacterView[], f: Flame, sample?: GroundSampler) {
    for (const a of this.arcs) {
      if (a.id < 0) continue;
      if (!a.splash) { if (!a.seen) a.id = -1; continue; }
      const u = a.age / .32; a.age += dt;
      if (u >= 1) { a.id = -1; continue; }
      for (let i = 0; i < 9; i++) {
        const angle = i * 2.4 + a.id, r = (.65 + .18 * Math.sin(i * 5)) * u;
        this.p.copy(a.path[0]); this.p.x += r * Math.cos(angle); this.p.z += r * Math.sin(angle);
        this.p.y += .05 + (1.1 + .4 * Math.cos(i)) * u * (1 - u);
        this.m.compose(this.p, this.camera.quaternion, this.size.set(.13, .23, 1));
        this.stamps.add(this.m, i % 3 ? f.spark : f.heart, 1 - u, Stamp.Orb);
      }
    }
    if (!this.power || !sample) return;
    this.light.multiplyScalar(1 / this.power);
    const strength = Math.min(1, this.power / 12), t = this.time;
    // Broad overlapping pools of light, not destinations. Their centre sweeps
    // across the field as the leading side of the shower falls out of the sky.
    for (let i = 0; i < 7; i++) {
      const angle = i * Math.PI / 3 + .52 * t, r = i ? 4 : 0;
      const x = this.light.x + r * Math.cos(angle), z = this.light.z + r * Math.sin(angle);
      const g = sample(x, z, this.light.y);
      if (!Number.isFinite(g.y) || g.y >= this.light.y) continue;
      this.rotation.setFromUnitVectors(forward, this.eye.copy(g.normal));
      this.m.compose(this.p.set(x, g.y + .06, z), this.rotation, this.size.set(14, 12, 1));
      this.ground.add(this.m, f.spark, strength * (.34 + .06 * Math.sin(t * 8 + i)), Stamp.Mist);
    }
    for (const v of views) {
      if (v.hp <= 0 || !v.grounded || v.presence === 0) continue;
      this.axis.subVectors(v.pos, this.light); this.axis.y = 0;
      const d = this.axis.length(); if (d > 14 || d < .01) continue;
      const g = sample(v.pos.x, v.pos.z, v.pos.y);
      if (Math.abs(g.y - v.pos.y) > .3) continue;
      const len = Math.min(3.4, .55 + d * v.height / Math.max(2, this.light.y - v.pos.y));
      this.eye.copy(g.normal); this.axis.projectOnPlane(this.eye).normalize();
      this.cross.crossVectors(this.axis, this.eye);
      this.p.copy(v.pos).addScaledVector(this.axis, len * .45).addScaledVector(this.eye, .075);
      this.m.makeBasis(this.cross, this.axis, this.eye).scale(this.size.set(.9, len * 1.45, 1)).setPosition(this.p);
      this.ground.add(this.m, shadow, strength * .76, Stamp.Bead);
    }
  }
}
