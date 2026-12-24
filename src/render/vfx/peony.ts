import * as T from 'three';
import type { CharacterView, GameEvents, ProjectileView } from '../../core/contract';
import { type Batch, Stamp } from './ink';

// Black lacquer under cool silver: the crimson is framed like her fan, never a plain red warning.
const lacquer = new T.Color('#280e19');
export const crimson = new T.Color('#cf0831'), silver = new T.Color('#e1f4ff');
const rose = new T.Color('#d40065'), pink = new T.Color('#ff429f'), heat = new T.Color('#fff4ec');
const sakura = { lacquer, crimson, silver, rose, pink, heat };
export const maple = {
  lacquer: new T.Color('#2b1815'), crimson: new T.Color('#922416'), silver: new T.Color('#f4b442'),
  rose: new T.Color('#db4211'), pink: new T.Color('#ff8a13'), heat: new T.Color('#fffad6'),
};
const tau = 2 * Math.PI;
// Matches the trial's 3 throws 0.6 s apart and 0.35 s follow-through. No wall clock during hit stop.
const gap = .6, release = 2 * gap + .35, hang = .6, down = 3, reach = 4.5;
type Socket = { centre: T.Vector3; radius: number; lights: readonly T.Vector3[]; mirror: T.Vector3 };

/** All marks share the existing ink atlas and depth test. Never draw the ward on the ground. */
export class PeonySpells {
  private readonly m = new T.Matrix4();
  private readonly q = new T.Quaternion();
  private readonly z = new T.Vector3(0, 0, 1);
  private readonly scale = new T.Vector3();
  private readonly at = new T.Vector3();
  private readonly centre = new T.Vector3();
  private readonly petal = new T.Vector3();
  private readonly axis = new T.Vector3();
  private readonly inverse = new T.Quaternion();
  private readonly draws = new Map<number, { at: T.Vector3; fired?: number }>();
  private stamps?: Batch;
  private readonly facing = new T.Quaternion();
  private readonly cameraPos = new T.Vector3();
  private ink = sakura;
  private readonly slips = new Map<number, { autumn: boolean; from: T.Vector3; to: T.Vector3; born: number; life: number }>();
  clear() { this.draws.clear(); this.slips.clear(); }
  cancelSlip(id: number) { this.slips.delete(id); }
  slip(e: GameEvents['teleport'], born: number, autumn = false) {
    this.cancelSlip(e.actorId);
    if (e.duration > 0) this.slips.set(e.actorId, {
      autumn, from: new T.Vector3().copy(e.from), to: new T.Vector3().copy(e.to), born, life: Math.min(.44, 2 * e.duration),
    });
  }

  // Blossoms scatter from her sleeves. Loose petals gather around an empty centre
  // at the destination before she changes places halfway through the slip.
  private slipFlowers(time: number) {
    for (const [id, s] of this.slips) {
      const { lacquer, silver, crimson } = s.autumn ? maple : sakura;
      const t = Math.max(0, (time - s.born) / s.life);
      if (t >= 1) { this.cancelSlip(id); continue; }
      if (t < .7) for (let i = 0; i < 6; i++) {
        const a = i * tau / 6 + t, r = .25 + t * (2.3 + .65 * Math.cos(i * 4));
        this.at.set(r * Math.cos(a), r * Math.sin(a), 0).applyQuaternion(this.facing).add(s.from);
        this.at.y += .9 + t;
        // Open, windblown flowers, without the bright star of a live projectile.
        const size = (.61 + .16 * Math.cos(i * 3)) * Math.min(1, (.7 - t) * 3);
        for (let j = 0; j < 5; j++) {
          const angle = a + j * tau / 5 + t * 3;
          this.petal.set(Math.sin(angle), -Math.cos(angle), 0).multiplyScalar(size * (.23 + t * .36)).applyQuaternion(this.facing).add(this.at);
          this.dab(this.petal, Stamp.Rise, size * .54, size * .81, angle, lacquer);
          this.dab(this.petal, Stamp.Rise, size * .48, size * .75, angle, silver);
          this.dab(this.petal, Stamp.Rise, size * .38, size * .63, angle, crimson);
        }
      }
      const fade = Math.min(1, .25 + 5 * t, (1 - t) * 5), radius = 1.72 - 1.36 * t;
      for (let i = 0; i < 16; i++) {
        const a = i * tau / 16 + t * 2;
        this.at.set(Math.cos(a), Math.sin(a), 0).multiplyScalar(radius).applyQuaternion(this.facing).add(s.to);
        this.at.y += .95;
        this.dab(this.at, Stamp.Mist, .92, .92, a, crimson, fade);
        this.dab(this.at, Stamp.Rise, .42, .72, a + .5, lacquer, fade);
        this.dab(this.at, Stamp.Rise, .36, .65, a + .5, silver, fade);
        this.dab(this.at, Stamp.Rise, .26, .54, a + .5, crimson, fade);
      }
    }
  }

  private dab(p: T.Vector3, tile: Stamp, width: number, height: number, a: number, color: T.Color, opacity = 1) {
    this.q.setFromAxisAngle(this.z, a).premultiply(this.facing);
    this.m.compose(p, this.q, this.scale.set(width, height, 1));
    this.stamps!.add(this.m, color, opacity, tile);
  }

  private fire(p: T.Vector3, size: number, leading: boolean, time: number, shot?: ProjectileView) {
    const { lacquer, rose, pink, heat } = this.ink;
    const left = shot?.hangLeft, phase = time * 15 + (shot?.id ?? p.x) * 2.4;
    // The outer flame runs down on the spell's clock. Leave a live coal right up to recall.
    if (left !== undefined) size *= .62 + .94 * T.MathUtils.clamp(left / hang, 0, 1);
    this.dab(p, Stamp.Mist, size * 2.3, size * 2.3, 0, pink, .9);
    if (shot && left === undefined) {
      // Trail behind the actual velocity, including when the light reverses towards her fan.
      const back = this.axis.copy(shot.vel).normalize().negate();
      this.petal.copy(back).applyQuaternion(this.inverse);
      const angle = Math.atan2(-this.petal.x, this.petal.y);
      for (let i = 5; i > 0; i--) {
        const curl = Math.sin(phase + i * 1.2), k = size * (1 - .13 * i);
        this.petal.set(.025 * i * curl, .032 * i, 0).multiplyScalar(size).applyQuaternion(this.facing).add(p).addScaledVector(back, size * .32 * i);
        this.dab(this.petal, Stamp.Rise, k * 1.13, k * 1.65, angle + .3 * curl, rose, 1 - .09 * i);
        this.dab(this.petal, Stamp.Rise, k * .83, k * 1.48, angle + .2 * curl, pink, 1 - .07 * i);
      }
    }
    // A crown of separate flickering tips also reads head-on, when the tail is foreshortened.
    for (let i = -1; i <= 1; i++) {
      const wave = Math.sin(phase + i * 2), tilt = -.48 * i + .24 * wave;
      const h = size * (i === 0 ? 1.43 : .94) * (1 + .13 * wave);
      this.petal.set(size * (.29 * i - .06 * wave), h * .41, 0).applyQuaternion(this.facing).add(p);
      this.dab(this.petal, Stamp.Rise, size * .79, h, tilt, rose);
      this.dab(this.petal, Stamp.Rise, size * .57, h * .91, tilt, pink);
    }
    const rim = this.ink === maple ? 1.17 : 1;
    this.dab(p, Stamp.Bead, size * 1.25 * rim, size * 1.12 * rim, 0, lacquer);
    this.dab(p, Stamp.Bead, size * 1.16, size * 1.03, 0, rose);
    this.dab(p, Stamp.Bead, size * .96, size * .94, 0, pink);
    this.dab(p, Stamp.Bead, size * .59, size * .69, 0, heat);
    this.dab(p, Stamp.Star, size * .58, size * .58, 0, heat);
    // Paired sparks still identify the light aimed ahead of the runner.
    if (leading) for (const sign of [-1, 1]) {
      this.petal.set(sign * .52 * size, 0, 0).applyQuaternion(this.facing).add(p);
      this.dab(this.petal, Stamp.Rise, .60 * size, .82 * size, sign * 1.37, rose);
      this.dab(this.petal, Stamp.Rise, .31 * size, .68 * size, sign * 1.37, heat);
    }
  }

  private ring(p: T.Vector3, radius: number, time: number, broken: number, burst = 0, fade = 1) {
    const { lacquer, crimson, silver } = this.ink;
    // Short overlapping strokes follow a tilted orbit. A break leaves eight separate, displaced pieces;
    // they rise back into place in order, but the last gap stays open until mechanics restores the ward.
    const step = tau / 48, width = Math.max(.086, radius * .055, Math.min(.14, p.distanceTo(this.cameraPos) * .007));
    for (let i = 0; i < 48; i++) {
      const shard = Math.floor(i / 6), loose = broken > 0 && shard >= Math.floor(8 * (1 - broken));
      if (loose && i % 6 >= 4) continue;
      const a = step * i + time * .49, c = Math.cos(a), s = Math.sin(a);
      const r = radius * (loose ? .87 + .12 * Math.sin(shard * 7) : 1);
      const lift = loose ? -.55 + .16 * Math.cos(shard * 3) + .08 * (i % 6) : 0;
      this.at.set(r * c, .24 * r * Math.sin(a + time) + lift, r * s).add(p);
      this.axis.set(-s, .24 * Math.cos(a + time) + (loose ? .08 / (step * r) : 0), c).applyQuaternion(this.inverse);
      const angle = Math.atan2(this.axis.y, this.axis.x), len = step * r * Math.hypot(this.axis.x, this.axis.y);
      const w = width * (.85 + .15 * Math.sin(3 * a));
      this.dab(this.at, Stamp.Stroke, len * 1.65, w * 1.55, angle, lacquer, fade);
      this.dab(this.at, Stamp.Stroke, len * 1.55, w * 1.23, angle, silver, fade);
      this.dab(this.at, Stamp.Stroke, len * 1.45, w * .83, angle, crimson, fade);
      if (i % 3 === 0) {
        const tilt = angle + 1.1 + .4 * Math.sin(i + time * 3);
        this.dab(this.at, Stamp.Rise, w * 4, w * 3.3, tilt, lacquer, fade);
        this.dab(this.at, Stamp.Rise, w * 3.6, w * 3, tilt, silver, fade);
        this.dab(this.at, Stamp.Rise, w * 2.8, w * 2.4, tilt, crimson, fade);
        if (burst) {
          this.at.y += r * .75 * Math.cos(5 * a);
          this.dab(this.at, Stamp.Rise, .55, .85, tilt, silver, fade);
          this.dab(this.at, Stamp.Rise, .42, .72, tilt, crimson, fade);
        }
      }
    }
  }

  draw(stamps: Batch, camera: T.PerspectiveCamera, scene: T.Scene | undefined, views: readonly CharacterView[], shots: readonly ProjectileView[] | undefined, time: number) {
    this.stamps = stamps; this.cameraPos.copy(camera.position); this.facing.copy(camera.quaternion); this.inverse.copy(camera.quaternion).invert();
    if (this.slips.size) this.slipFlowers(time);
    for (const id of this.draws.keys()) if (!views.some(v => v.id === id && v.ward && v.hp > 0 && !v.invulnerable)) this.draws.delete(id);
    for (const v of views) {
      if (v.ninjaClass !== 'sorceress' || !v.ward || v.hp <= 0 || v.invulnerable || v.hidden || (v.presence ?? 1) <= .25) continue;
      this.ink = v.sorceressSeason === 'autumn' ? maple : sakura;
      const socket: Socket | undefined = scene?.userData.sorceressWards?.get(v.id);
      const p = this.centre.copy(v.pos); p.y += 1.1;
      if (socket) p.copy(socket.centre);
      const t = v.castT ?? 0;
      let draw = this.draws.get(v.id);
      if (v.castPattern === 'burst') {
        if (!draw) this.draws.set(v.id, draw = { at: new T.Vector3() });
        draw.at.copy(v.pos); draw.at.y += v.height / 2; draw.fired = undefined;
        this.ring(p, T.MathUtils.lerp(reach, .32, t), time, 0);
        continue;
      }
      if (draw) {
        // A broken cast also drops the ward. Only a completed spell grants the post-cast opening.
        if (draw.fired === undefined && v.ward === 'down' && v.openLeft) draw.fired = time;
        const age = draw.fired === undefined ? Infinity : time - draw.fired;
        if (age >= 0 && age < .33) this.ring(draw.at, reach * Math.min(1, .3 + 7 * age), time, 0, 1, 1 - age / .33);
        else this.draws.delete(v.id);
      }
      if (v.ward === 'drawn') {
        this.dab(socket?.mirror ?? p, Stamp.Mist, 1.2, 1.2, 0, this.ink.crimson);
      } else this.ring(p, socket?.radius ?? 1.25, time, v.ward === 'down' ? Math.max(.001, (v.wardLeft ?? down) / down) : 0);
      if (v.castPattern !== 'lights') continue;
      const releasing = v.castPhase === 'release';
      if ('lightCount' in v && v.lightCount === 6) {
        // Two interleaved threes. The second triangle stays on the open fan
        // until its own snap; released lights use only the projectile views.
        const first = !releasing ? 0 : t * (gap + .35) + 1e-6 < gap ? 3 : 6;
        const open = releasing ? 1 : T.MathUtils.smoothstep(t, 0, .72);
        const radius = .52 + .44 * open;
        for (let i = first; i < 6; i++) {
          const a = (i % 3) * tau / 3 + (i >= 3 ? tau / 6 : 0) + .38 * (1 - open);
          this.at.set(Math.sin(a) * radius, Math.cos(a) * radius, 0).applyQuaternion(this.facing).add(socket?.mirror ?? p);
          this.fire(this.at, .29 + .19 * open, i % 3 === 1, time);
        }
        continue;
      }
      const first = releasing ? 1 + Math.floor((t * release + 1e-6) / gap) : 0;
      const end = releasing ? 3 : Math.min(3, 1 + Math.floor(t * 3));
      for (let i = first; i < end; i++) {
        this.at.copy(p); this.at.y += 1; this.at.x += (i - 1) * .56;
        this.fire(socket?.lights[i] ?? this.at, .46, i === 1, time);
      }
    }
    if (shots) for (const q of shots) if (q.kind === 'light' && !q.stuck) {
      this.ink = q.sorceressSeason === 'autumn' ? maple : sakura;
      this.at.copy(q.pos);
      const size = T.MathUtils.clamp(camera.position.distanceTo(this.at) * .039, .62, 1.18);
      this.fire(this.at, size, q.nth === 2, time, q);
    }
    this.stamps = undefined;
  }
}
