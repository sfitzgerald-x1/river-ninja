import * as T from 'three';
import { markSize, type OffscreenTells } from './offscreen';
import type { CharacterView, GameEvents } from '../../core/contract';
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
const plank = new T.Color('#9b5024');
const dust = new T.Color('#c9bfaf'),
  earth = new T.Color('#826952'),
  snow = new T.Color('#efffff'),
  blue = new T.Color('#386077');
const unit = (x: number) => Math.min(1, Math.max(0, x));
function slits(c: CanvasRenderingContext2D, age: number, i = 0) {
  const blink = unit(Math.abs(((age + i * 0.53) % 1.92) - 1.22) * 14);
  c.fillStyle = '#fffce3';
  for (let side = -1; side <= 1; side += 2) {
    c.beginPath();
    c.moveTo(side * 1.7, 0);
    c.lineTo(side * 13, -3.4 * blink);
    c.quadraticCurveTo(side * 10, 4.5 * blink, side * 2, 1.8 * blink);
    c.fill();
  }
}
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
      if (s.sign === 'wood' || s.sign === 'bamboo') this.grove(s, age, power, left);
      else if (s.sign === 'sand') this.sand(s, age, power);
      else if (s.sign === 'ice') this.ice(s, age, power, decals);
      else {
        if (s.sign === 'bridge') this.bridge(s, age, power);
        else if (s.sign === 'wall') this.wall(s, age, power, left);
        continue; // Open approaches have no emergence swish. Unknown signs get only the edge cue.
      }
      // A single low swish through the last metre ties the hidden fighters to the exit.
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

  private grove(s: Sign, t: number, k: number, left: number) {
    const bamboo = s.sign === 'bamboo';
    // Let the shaken fringe spill out of dense bamboo so it reads from the clearing.
    const fringe = 0.48;
    const burst = k * (0.24 + 0.78 * Math.max(0, cos(8 * t)) + unit(1 - Math.abs(left - 0.38) * 3));
    const x = s.at.x + (s.exit.x - s.at.x) * fringe,
      y = s.at.y,
      z = s.at.z + (s.exit.z - s.at.z) * fringe;
    for (let i = 0; i < 7; i++) {
      const a = i * 2.4,
        sway = burst * (0.72 * sin(24 * t + sin(a)) + 0.18 * sin(33 * t + a)),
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
    if (left < 0.68)
      for (let i = 0; i < 38; i++) {
        const u = unit((0.68 - left - i * 0.006) / 0.89),
          a = i * 2.4;
        this.stroke(
          x + (2 + u) * sin(a + u),
          y + (3.4 + cos(a)) * (1 - u * u),
          z + 2 * cos(a),
          0.62,
          0.35,
          a + u * 9,
          i % 4 ? leaf : reed,
          k * sin(Math.PI * u),
        );
      }
  }

  // Project the flock in front of the canopy, not behind the outermost leaves.
  private flock(
    c: CanvasRenderingContext2D,
    w: number,
    h: number,
    camera: T.PerspectiveCamera,
    s: Sign,
    t: number,
    left: number,
    ppm: number,
  ) {
    for (let i = 0; i < 10; i++) {
      const u = unit((t - i * 0.047 - 0.23) / 2.32),
        a = i * 2.4;
      const opacity = unit(u * 7) * unit((1 - u) * 6) * unit(left * 4);
      if (!opacity) continue;
      const p = this.p
        .set(s.at.x + sin(a) * (1 + 5 * u), s.at.y + 3.2 + u * (5.6 + 0.35 * i), s.at.z + cos(a) * (1 + 5 * u))
        .project(camera);
      if (p.z > 1 || Math.abs(p.x) > 1.1 || Math.abs(p.y) > 1.1) continue;
      const size = Math.min(32, ppm * (0.55 + 0.08 * cos(a))),
        flap = sin(t * 17 + a);
      c.save();
      c.translate(((1 + p.x) * w) / 2, ((1 - p.y) * h) / 2);
      c.scale(size, size);
      c.globalAlpha = opacity;
      c.fillStyle = '#11171d';
      c.strokeStyle = 'rgba(255,240,198,0.55)';
      c.lineWidth = 0.07;
      c.beginPath();
      c.moveTo(0, 0.24);
      for (let side = -1; side <= 1; side += 2) {
        const tip = -0.22 - 0.63 * flap;
        c.quadraticCurveTo(side * 0.48, tip * 0.72, side, tip);
        c.quadraticCurveTo(side * 0.53, tip * 0.8 - 0.38, 0, side < 0 ? -0.08 : 0.24);
      }
      c.stroke();
      c.fill();
      c.restore();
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

  // The red bridge runs along Z, with rails 1.9 m either side and 70 cm above the planks.
  private bridge(s: Sign, t: number, k: number) {
    const { x, y, z } = s.at;
    // Alternate feet every quarter second. Each impact kicks the boards and both rails together.
    for (let i = 0; i < 36; i++) {
      const rail = i % 3 !== 0,
        side = i % 2 ? 1 : -1;
      const phase = i * 2.4,
        lag = (i % 12 < 6 ? 0 : 0.25) + 0.04 * (1 + cos(phase));
      if (t < lag) continue;
      const u = ((t - lag) * 2) % 1,
        arc = sin(Math.PI * u);
      const px = x + side * (rail ? 1.9 + u * (0.58 + 0.36 * cos(phase)) : 0.9 * sin(phase));
      const py = y + (rail ? 0.72 - 0.6 * u * u : 0.1) + k * arc * (2.2 + 0.82 * sin(phase));
      const pz = z + 1.85 * cos(phase) - 0.65 * u;
      const tone = rail ? blue : plank;
      this.stroke(px, py, pz, 0.65, 0.39, phase + u * 4, rail && i % 4 >= 2 ? snow : tone, k * arc);
      if (i % 4 < 2) {
        this.stroke(px, py + 0.25 * u, pz, 1.65 + u, 1.25 + u, phase + u, tone, k * arc, Stamp.Mist);
      }
    }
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
  private wall(s: Sign, age: number, power: number, left: number) {
    const { at, exit } = s;
    const { x, z } = this.alongWall(s);
    for (let i = 0; i < s.count; i++) {
      const offset = (i - (s.count - 1) / 2) * 1.5;
      for (let j = 0; j < 6; j++) {
        const a = 2.4 * j + i * 4.7,
          u = (age * 0.85 + j / 6 + i * 0.13) % 1,
          side = offset + sin(a) * (0.2 + u * 0.5),
          out = 0.24 + u * (0.9 + 0.4 * cos(a)),
          px = at.x + side * x + out * z,
          py = at.y + 0.12 - 6.7 * u * u,
          pz = at.z + side * z - out * x,
          k = power * sin(Math.PI * u);
        this.stroke(px, py, pz, 0.31, 0.45, a + u * 7, j % 2 ? ink : earth, k);
        if (j % 2 === 0) this.stroke(px, py + u, pz, 1.1 + u, 1.3 + u, a, dust, k * 0.8, Stamp.Mist);
      }
    }
    // The event ends at the landing; keep the puff local to the foot of the drop.
    if (left > 0) return;
    const u = Math.sqrt(-left / tail);
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4;
      this.stroke(exit.x + 1.3 * u * sin(a), exit.y + 0.15 + 0.48 * u, exit.z + u * cos(a), 1 + u, 0.9 + u, a, dust, power, Stamp.Mist);
    }
  }

  private tangent = new T.Vector3();
  private wallCentre = new T.Vector3();
  private alongWall({ at, exit }: Sign) {
    this.tangent.set(at.z - exit.z, 0, exit.x - at.x);
    return this.tangent.lengthSq() ? this.tangent.normalize() : this.tangent.set(1, 0, 0);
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

  // Project the slits after grading so dark leaves cannot erase them. Stone still blocks the gaze.
  eyes(
    c: CanvasRenderingContext2D,
    w: number,
    h: number,
    camera: T.PerspectiveCamera,
    now: number,
    visible: (from: T.Vector3, to: T.Vector3) => boolean,
  ) {
    const right = camera.matrixWorld.elements;
    for (const { sign: s, start, end } of this.live.values()) {
      const wall = s.sign === 'wall';
      if (!wall && s.sign !== 'wood' && s.sign !== 'bamboo') continue;
      const age = now - start,
        left = end - now;
      if (left <= 0 || age <= 0) continue;
      const x = wall ? s.at.x : s.at.x + (s.exit.x - s.at.x) * 0.48,
        z = wall ? s.at.z : s.at.z + (s.exit.z - s.at.z) * 0.48;
      const along = wall ? this.alongWall(s) : null;
      const depth = -this.p.set(x, s.at.y + 1.6, z).applyMatrix4(camera.matrixWorldInverse).z;
      if (depth < 0.8) continue;
      const ppm = (h * camera.projectionMatrix.elements[5]) / (2 * depth);
      if (!wall && age < 3 && visible(camera.position, this.p.set(x, s.at.y + 3.2, z))) this.flock(c, w, h, camera, s, age, left, ppm);
      const scale = Math.min(2.4, Math.max(h / 720, ppm / 32));
      // Viewed down the wall, adjacent faces can overlap. Keep the real sight tests,
      // but spread the marks along the projected coping just enough to count them.
      let spreadX = 0,
        spreadY = 0;
      if (along) {
        const centre = this.wallCentre.set(x, s.at.y + 1, z).project(camera);
        const next = this.p.set(x + along.x * 1.5, s.at.y + 1, z + along.z * 1.5).project(camera);
        const dx = (next.x - centre.x) * w * 0.5,
          dy = (centre.y - next.y) * h * 0.5;
        const distance = Math.hypot(dx, dy);
        const extra = Math.max(0, 39 * scale - distance);
        spreadX = distance ? (extra * dx) / distance : extra;
        spreadY = distance ? (extra * dy) / distance : 0;
      }
      for (let i = 0; i < s.count; i++) {
        const show = unit((age - i * Math.min(0.19, (s.seconds * 0.45) / s.count)) * 7);
        if (!show) continue;
        const duck = unit(1 - left * 4),
          a = i * 2.4;
        const offset = (i - (s.count - 1) / 2) * (wall ? 1.5 : Math.max(1.35, (39 * scale) / ppm));
        const p = this.p.set(
          x + offset * (along?.x ?? right[0]),
          s.at.y + (wall ? 1 : 1.6 + 0.32 * cos(a)) + 0.06 * sin(6 * age + a) - duck * 0.82,
          z + offset * (along?.z ?? right[2]),
        );
        if (!visible(camera.position, p)) continue;
        p.project(camera);
        if (Math.abs(p.x) > 1.1 || Math.abs(p.y) > 1.1) continue;
        c.save();
        const slot = i - (s.count - 1) / 2;
        c.translate((w * (1 + p.x)) / 2 + spreadX * slot, (h * (1 - p.y)) / 2 + spreadY * slot);
        c.scale(scale, scale);
        c.globalAlpha = show * (1 - duck * duck);
        const shade = c.createRadialGradient(0, 0, 8, 0, 0, 24);
        shade.addColorStop(0, 'rgba(6,12,16,.98)');
        shade.addColorStop(1, 'rgba(6,12,16,0)');
        c.fillStyle = shade;
        c.fillRect(-24, -24, 48, 48);
        slits(c, age, i);
        c.restore();
      }
    }
  }

  /** The first pair follows the same clock even as the camera turns away. */
  edge(
    c: CanvasRenderingContext2D,
    w: number,
    h: number,
    camera: T.PerspectiveCamera,
    now: number,
    tells: OffscreenTells,
    player: CharacterView,
  ) {
    for (const { sign: s, start, end } of this.live.values()) {
      if (now >= end || now <= start) continue;
      const p = this.p.set(s.at.x, s.at.y, s.at.z).applyMatrix4(camera.matrixWorldInverse);
      const x = p.x * camera.projectionMatrix.elements[0],
        y = -p.y * camera.projectionMatrix.elements[5];
      if (p.z < 0 && Math.abs(x) < -p.z && Math.abs(y) < -p.z) continue;
      const scale = markSize(w, h) / 16;
      const spot = tells.edgeSpot(s.at, 21 * scale, w, h, camera, player);
      if (!spot) continue;
      const age = now - start,
        duck = unit(1 - (end - now) * 4);
      c.save();
      c.translate(spot.x, spot.y);
      c.scale(scale, scale);
      c.globalAlpha = unit(age * 7) * (1 - duck * duck);
      c.fillStyle = '#091217';
      c.beginPath();
      c.moveTo(-19, -3);
      c.quadraticCurveTo(-12, -10, 3, -7);
      c.quadraticCurveTo(10, -9, 19, -4);
      c.quadraticCurveTo(15, 6, 7, 6);
      c.quadraticCurveTo(-12, 11, -19, -3);
      c.fill();
      slits(c, age);
      c.restore();
    }
  }
}
