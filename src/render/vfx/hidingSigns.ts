import * as T from 'three';
import type { GameEvents } from '../../core/contract';
import { Stamp, type Batch } from './ink';

type Sign = GameEvents['hidingSign'];
interface Gathering {
  sign: Sign;
  start: number;
  end: number;
  strength: number;
}
const ink = new T.Color('#1c232b'),
  reed = new T.Color('#617437'),
  leaf = new T.Color('#d6c967');
const dust = new T.Color('#e4cfaa'),
  earth = new T.Color('#826952'),
  snow = new T.Color('#efffff'),
  blue = new T.Color('#386077');
const unit = (x: number) => Math.min(1, Math.max(0, x));
const tail = 0.48;
const { sin, cos } = Math;

/** A disturbance in the scenery, not a damage zone. All marks borrow existing ink batches,
 * after combat has had first pick. The sim clock drives both movement and the final footfall. */
export class HidingSigns {
  private live = new Map<string, Gathering>();
  private m = new T.Matrix4();
  private p = new T.Vector3();
  private view = new T.Matrix4();
  private stamps?: Batch;
  get active() {
    return this.live.size !== 0;
  }
  clear() {
    this.live.clear();
  }

  push(sign: Sign, now: number) {
    if (sign.seconds <= 0) return;
    const old = this.live.get(sign.hideId);
    if (old && now < old.end + tail) {
      old.sign = sign;
      old.end = Math.max(old.end, now + sign.seconds);
    } else this.live.set(sign.hideId, { sign, start: now, end: now + sign.seconds, strength: 0 });
  }

  draw(now: number, camera: T.PerspectiveCamera, stamps: Batch, decals: Batch) {
    this.stamps = stamps;
    this.view.makeRotationFromQuaternion(camera.quaternion);
    for (const [key, g] of this.live) {
      if (now >= g.end + tail) {
        this.live.delete(key);
        continue;
      }
      const age = now - g.start,
        left = g.end - now;
      // A delayed wave keeps its movement and never winds backwards.
      g.strength = Math.max(g.strength, unit(age / (g.end - g.start)));
      const fade = unit(age * 5) * unit(1 + left / tail);
      const s = g.sign,
        power = fade * (0.46 + 0.54 * g.strength);
      if (s.sign === 'wood' || s.sign === 'bamboo') this.grove(s, age, power);
      else if (s.sign === 'sand') this.sand(s, age, power);
      else this.ice(s, age, power, decals);
      // A single low swish through the last metre ties all four signs to the exit.
      const step = unit((0.62 - left) / (0.62 + tail));
      if (step > 0) {
        const c = s.sign === 'ice' ? snow : s.sign === 'sand' ? dust : leaf;
        for (let i = 0; i < 12; i++) {
          const u = unit(step * 1.4 - i * 0.035),
            a = i * 2.4;
          this.stroke(
            s.exit.x + (1 - u) * (s.at.x - s.exit.x) + sin(a) * u,
            s.exit.y + (s.at.y - s.exit.y) * (1 - u) + 0.12 + sin(Math.PI * u) * (0.35 + i * 0.065),
            s.exit.z + (1 - u) * (s.at.z - s.exit.z) + cos(a) * u,
            0.39,
            0.21,
            a + 5 * u,
            i % 3 ? c : ink,
            power * sin(Math.PI * u),
          );
        }
      }
    }
    this.stamps = undefined;
  }

  private stroke(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    angle: number,
    tint: T.Color,
    alpha: number,
    tile = Stamp.Brush,
  ) {
    if (alpha <= 0) return;
    this.m
      .makeRotationZ(angle)
      .premultiply(this.view)
      .scale(this.p.set(w, h, 1))
      .setPosition(x, y, z);
    this.stamps!.add(this.m, tint, alpha, tile);
  }

  private grove(s: Sign, t: number, k: number) {
    const bamboo = s.sign === 'bamboo';
    // Let the shaken fringe spill out of dense bamboo so it reads from the clearing.
    const fringe = bamboo ? 0.62 : 0;
    const x = s.at.x + (s.exit.x - s.at.x) * fringe,
      y = s.at.y,
      z = s.at.z + (s.exit.z - s.at.z) * fringe;
    for (let i = 0; i < 7; i++) {
      const a = i * 2.4,
        sway = k * (0.2 * sin(13 * t + a) + 0.1 * sin(21 * t + a)),
        h = 2.3 + 0.35 * i;
      const px = x + sin(a) * 1.65,
        pz = z + cos(a) * 1.15;
      this.stroke(px + sway * 0.5, y + h * 0.5, pz, h, bamboo ? 0.21 : 0.11, 1.57 - sway / h, bamboo ? reed : ink, k);
      for (let j = 0; j < 4; j++)
        this.stroke(
          px + sway + 0.26 * (j - 1.5),
          y + h + 0.14 * sin(a + j + t * 12),
          pz,
          0.96,
          0.41,
          (j - 1.5) * 0.58 + sway,
          j % 3 ? reed : leaf,
          k,
        );
      // Each leaf follows a continuous arc, fading at both ends before recycling.
      for (let j = 0; j < 3; j++) {
        const u = (t * 0.58 + 0.31 * j + 0.137 * i) % 1;
        this.stroke(px + 0.51 * sin(8 * u + a), y + h * (1 - u), pz + u, 0.52, 0.29, 7 * u + a, j ? leaf : ink, k * sin(Math.PI * u));
      }
    }
    for (let i = 0; i < s.count; i++) {
      const u = (t * 0.72 + i * 0.31) % 1,
        opacity = sin(Math.PI * u) * k * 0.86;
      const px = x + cos(i * 2.4) * (u - 0.5) * 4,
        pz = z + sin(i * 2.4) * (u - 0.5) * 4;
      this.stroke(px, y + 0.85, pz, 1.75, 1.05, 1.23, ink, opacity);
      this.stroke(px + 0.12, y + 1.42, pz, 0.38, 0.38, 0, ink, opacity, Stamp.Orb);
    }
    for (let i = 0; i < 6; i++) {
      const u = unit((t - i * 0.28 - 0.09) / 1.94),
        a = i * 2.4,
        flap = 0.28 + 0.66 * sin(t * 19 + a);
      // Escape through the clearing rather than disappearing into the canopy.
      const px = x + (s.exit.x - x) * 1.55 * u + sin(a) * (1 + 2 * u),
        py = y + 1.8 + u * (4.5 + i * 0.3),
        pz = z + (s.exit.z - z) * 1.55 * u + cos(a) * (1 + 2 * u);
      const opacity = unit(u * 6) * unit((1 - u) * 5) * unit(k * 1.5);
      if (!opacity) continue;
      this.stroke(px, py, pz, 0.28, 0.19, -0.3, ink, opacity, Stamp.Orb);
      for (let side = -1; side <= 1; side += 2) {
        const dx = side * 0.31 * cos(flap),
          dy = 0.31 * sin(flap);
        const b = this.view.elements;
        this.stroke(
          px + b[0] * dx + b[4] * dy,
          py + b[1] * dx + b[5] * dy - 0.05,
          pz + b[2] * dx + b[6] * dy,
          0.83,
          0.32,
          side * flap,
          dust,
          opacity * 0.8,
        );
        this.stroke(
          px + b[0] * dx + b[4] * dy,
          py + b[1] * dx + b[5] * dy,
          pz + b[2] * dx + b[6] * dy,
          0.8,
          0.34,
          side * flap,
          ink,
          opacity,
        );
      }
    }
  }

  private sand(s: Sign, t: number, k: number) {
    const { x, y, z } = s.at;
    for (let i = 0; i < s.count; i++) {
      const a = (i * 6.28) / s.count + 0.37,
        r = s.count === 1 ? 0 : 1.52;
      const px = x + r * sin(a),
        pz = z + r * cos(a),
        lift = k * (0.57 + 0.09 * sin(t * 12 + a));
      this.stroke(px, y + lift * 0.27, pz, 1.9, 1.44 * lift, 0, earth, k, Stamp.Orb);
      this.stroke(px, y + lift * 0.55, pz, 1.56, lift, 0, dust, k, Stamp.Orb);
      for (let j = 0; j < 9; j++) {
        const u = (t * 1.38 + j * 0.113) % 1,
          b = j * 2.4;
        this.stroke(
          px + sin(b) * u,
          y + lift * (1 - u * u) + 0.16 * sin(u * 3),
          pz + cos(b) * u,
          0.19,
          0.14,
          -u * 1.7,
          j % 2 ? dust : earth,
          k * sin(Math.PI * u),
        );
      }
    }
    this.plume(s, t, k, dust);
  }

  private ice(s: Sign, t: number, k: number, decals: Batch) {
    const { x, y, z } = s.at;
    for (let i = 0; i < 6; i++) {
      let px = x,
        pz = z;
      for (let j = 0; j < 5; j++) {
        const a = i * 2.4 + 0.52 * sin(j * 4 + i),
          len = (0.7 + 0.27 * sin(i + j)) * unit(k * 6 - j);
        if (len <= 0) break;
        const dx = cos(a) * len,
          dz = sin(a) * len;
        this.m
          .makeRotationY(-a)
          .multiply(this.viewFlat)
          .scale(this.p.set(len * 1.25, 0.19, 1))
          .setPosition(px + dx / 2, y + 0.047, pz + dz / 2);
        decals.add(this.m, blue, k, Stamp.Brush);
        this.m.elements[14] += 0.047;
        decals.add(this.m, snow, k, Stamp.Brush);
        px += dx;
        pz += dz;
      }
    }
    this.plume(s, t, k, snow);
  }
  private viewFlat = new T.Matrix4().makeRotationX(-Math.PI / 2);
  private plume(s: Sign, t: number, k: number, c: T.Color) {
    for (let i = 0; i < 14; i++) {
      const u = (i * 0.174 + t * 0.82) % 1,
        a = i * 2.4;
      this.stroke(
        s.at.x + sin(a) * (1.4 + u),
        s.at.y + 0.22 + u * k * 2.2,
        s.at.z + cos(a) * 1.4,
        1.8 + u,
        1.9 + u,
        a + u,
        c,
        k * sin(u * Math.PI) * 0.76,
        Stamp.Mist,
      );
    }
  }

  /** Three paired brush tips like a little flight of birds, never an attack arrow. */
  edge(c: CanvasRenderingContext2D, w: number, h: number, camera: T.PerspectiveCamera, now: number) {
    for (const { sign: s, start, end } of this.live.values()) {
      if (now >= end || now <= start) continue;
      const p = this.p.set(s.at.x, s.at.y, s.at.z).applyMatrix4(camera.matrixWorldInverse);
      const x = p.x * camera.projectionMatrix.elements[0],
        y = -p.y * camera.projectionMatrix.elements[5];
      if (p.z < 0 && Math.abs(x) < -p.z && Math.abs(y) < -p.z) continue;
      const dx = x,
        dy = p.z >= 0 ? Math.max(0.001, Math.abs(y) + p.z) : y;
      // Keep the right-hand flock inside the touch buttons on short landscape screens.
      const side = dx > 0 && h < 500 ? 0.24 : 0.42;
      const fit = Math.min((w * side) / Math.max(0.001, Math.abs(dx)), (h * 0.36) / Math.max(0.001, Math.abs(dy)));
      c.save();
      c.translate(w / 2 + dx * fit, h / 2 + dy * fit);
      c.scale(Math.min(1, h / 520), Math.min(1, h / 520));
      c.globalAlpha = 0.8 * unit((now - start) * 4) * unit((end - now) * 5);
      for (let j = -1; j <= 1; j++) {
        const a = j * 13,
          b = 6 * Math.abs(j) + 2 * sin(now * 8 + j);
        c.beginPath();
        c.moveTo(a - 7, b - 3);
        c.lineTo(a, b + 1);
        c.lineTo(a + 7, b - 3);
        c.lineWidth = 5;
        c.strokeStyle = '#fff3d5';
        c.stroke();
        c.lineWidth = 2.5;
        c.strokeStyle = '#263832';
        c.stroke();
      }
      c.restore();
    }
  }
}
