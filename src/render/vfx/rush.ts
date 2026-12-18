import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import { clamp, Rng } from '../../core/math';
import { PALETTE as P } from '../../core/palette';
import { streak } from './brush';

// Visual thresholds in m/s. A run reads cleanly; a sprint opens the whole fan.
export const rush = (speed: number) => clamp((speed - 8.5) / 4, 0, 1);

/** Camera-relative optical flow. Bake the broken nib once, not hundreds of paths per frame. */
export class SpeedLines {
  private sheet?: HTMLCanvasElement;
  private phase = 0;
  private strength = 0;
  private flow = new T.Vector3();
  private local = new T.Vector3();
  private inverse = new T.Quaternion();
  private player?: CharacterView;
  private readonly lanes = new Rng(319);
  private readonly seed = Float32Array.from({ length: 128 }, () => this.lanes.next());

  init() {
    const sheet = this.sheet = document.createElement('canvas');
    sheet.width = 384; sheet.height = 96;
    const c = sheet.getContext('2d')!;
    for (let i = 0; i < 3; i++) {
      c.save(); c.translate(3, 18 + i * 32);
      streak(c, 365, 10, P.ink, i * 103);
      c.translate(35, 7); streak(c, 267, 2, P.eyeWhite, i * 57);
      c.restore();
    }
  }
  clear() {
    this.phase = this.strength = 0;
    this.flow.setScalar(0); this.player = undefined;
  }
  dispose() {
    this.clear(); this.sheet = undefined;
  }
  update(player: CharacterView, speed: number, dt: number, camera: T.PerspectiveCamera) {
    this.player = player;
    const goal = rush(speed);
    this.strength += (goal - this.strength) * (1 - Math.exp(-dt * (goal > this.strength ? 10 : 8)));
    if (this.strength < 0.01) return;
    this.phase += dt * (1.4 + 1.25 * this.strength);
    if (speed > 8.5) {
      this.local.set(player.vel.x, 0, player.vel.z).normalize().applyQuaternion(this.inverse.copy(camera.quaternion).invert());
      // Keep the previous drift while coasting to a stop. Ease through reversals.
      this.flow.lerp(this.local, this.flow.lengthSq() === 0 ? 1 : 1 - Math.exp(-dt * 14));
    }
  }
  draw(c: CanvasRenderingContext2D, w: number, h: number, camera: T.PerspectiveCamera) {
    if (!this.player || !this.sheet || this.strength < 0.01) return;
    // The 3.04 m scarf can trail in any direction during a turn. Enclose it,
    // its attachment offset and the body in a shoulder-centred sphere. The two
    // tangents in each view plane bound its perspective projection, even off-axis.
    const p = this.local.copy(this.player.pos); p.y += this.player.height * 0.78;
    p.applyMatrix4(camera.matrixWorldInverse);
    const depth = -p.z, radius = 3.55;
    if (depth < radius + 0.6) return;
    const proj = camera.projectionMatrix.elements, d = depth * depth - radius * radius;
    const sx = 0.5 * w * proj[0] / d, sy = 0.5 * h * proj[5] / d;
    const cx = w / 2 + sx * p.x * depth, cy = h / 2 - sy * p.y * depth;
    const rx = sx * radius * Math.sqrt(d + p.x * p.x) + 2;
    const ry = sy * radius * Math.sqrt(d + p.y * p.y) + 2;
    const noise = this.seed, forward = -this.flow.z;
    for (let i = 0; i < 16; i++) {
      const side = i % 2 ? 1 : -1;
      const cycle = this.phase * (0.8 + 0.38 * noise[i]) + noise[i + 16];
      const pass = Math.floor(cycle), t = cycle - pass;
      const k = (pass * 31 + i * 7) & 63;
      const y = (0.5 + (i >> 1) + (noise[k] - 0.5) * 0.8) / 8;
      const dx = side * forward * 0.84 - this.flow.x;
      const dy = (y - 0.5) * forward * 1.7 * h / w + this.flow.y;
      const drift = (t - 0.5) * 0.21 * w / Math.max(1, Math.hypot(dx, dy));
      const length = w * (0.09 + 0.125 * noise[k + 21]) * this.strength;
      const breadth = Math.min(w, h) * (0.009 + 0.014 * noise[k + 42]);
      const x0 = (0.5 + side * 0.445) * w + dx * drift, y0 = y * h + dy * drift;
      const angle = Math.atan2(dy, dx), cos = Math.abs(Math.cos(angle)), sin = Math.abs(Math.sin(angle));
      const halfW = (length * cos + breadth * sin) / 2, halfH = (length * sin + breadth * cos) / 2;
      if (Math.abs(x0 - w / 2) - halfW < 0.23 * w) continue;
      if (Math.abs(x0 - cx) <= rx + halfW && Math.abs(y0 - cy) <= ry + halfH) continue;
      c.save(); c.translate(x0, y0);
      c.rotate(angle);
      c.globalAlpha = this.strength * Math.sin(Math.PI * t) * (0.26 + 0.28 * noise[k + 59]);
      c.drawImage(this.sheet, 0, i % 3 * 32, 384, 32, -length / 2, -breadth / 2, length, breadth);
      c.restore();
    }
  }
}
