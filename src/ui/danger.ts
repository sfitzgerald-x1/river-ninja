import { approach, clamp, damp, lerp, Rng, smoothstep } from '../core/math';
import type { HudView } from '../core/contract';

// Pigment gathers in the fibres at the edges. Bake once, then pulse opacity
// rather than reseeding paper noise or blurring the fighting space every frame.
function edgeWash() {
  const canvas = document.createElement('canvas');
  const w = canvas.width = 384, h = canvas.height = 216;
  const c = canvas.getContext('2d')!, pixels = c.createImageData(w, h);
  const rng = new Rng(5181), grain = Float32Array.from({ length: 2048 }, () => rng.next() - 0.5);
  const n = (i: number) => grain[i & 2047];
  function fibres(x: number, y: number) {
    const i = Math.floor(x), j = Math.floor(y), k = i + j * 73;
    return lerp(lerp(n(k), n(k + 1), x - i), lerp(n(k + 73), n(k + 74), x - i), y - j);
  }
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
    const u = Math.abs(2 * (x + 0.5) / w - 1), v = Math.abs(2 * (y + 0.5) / h - 1);
    const rim = Math.max(u, v) + 0.14 * Math.min(u, v) ** 2;
    if (rim < 0.54) continue;
    const pool = fibres(x / 29, y / 19) + 0.58 * fibres(x / 8, y / 6) + 0.32 * fibres(x / 3, y / 2);
    const tooth = rng.next(), depth = rim + 0.15 * pool + 0.03 * tooth;
    const stain = smoothstep(0.57, 1.13, depth);
    pixels.data[i] = 212 - 63 * stain + 18 * tooth;
    pixels.data[i + 1] = 19 + 8 * tooth; pixels.data[i + 2] = 10;
    pixels.data[i + 3] = 255 * stain * (0.88 + 0.12 * tooth);
  }
  c.putImageData(pixels, 0, 0);
  return canvas;
}

export class Danger {
  private stamp?: HTMLCanvasElement;
  private level = 0;
  private hit = 0;
  private phase = 0;
  private quiet = 0;
  damaged() { this.hit = 1; }
  clear() { this.hit = this.level = this.phase = this.quiet = 0; }
  update(dt: number, v: HudView) {
    if (v.dead || v.paused) return;
    this.level = approach(this.level, Number(v.hp > 0 && v.hp <= 1), dt * 2.2);
    this.quiet = damp(this.quiet, Number(v.hidden || v.player?.anim === 'sneak' || v.player?.anim === 'crouch'), 9, dt);
    // Match InkVfx's damage flash, including two-heart hits with no HUD flash.
    this.hit = clamp(this.hit - dt * 3.5, 0, 1);
    this.phase = this.level ? (this.phase + dt / 1.55) % 1 : 0;
  }
  get alpha() {
    const beat = (t: number) => Math.exp(-(((this.phase - t) / 0.076) ** 2));
    const pulse = 0.49 + 0.19 * beat(0.34) + 0.1 * beat(0.53);
    return this.level * pulse * (1 - this.hit) * (1 - this.quiet * 0.46);
  }
  draw(c: CanvasRenderingContext2D, w: number, h: number) {
    if (!this.level) return;
    this.stamp ??= edgeWash();
    c.save(); c.globalAlpha = this.alpha; c.drawImage(this.stamp, 0, 0, w, h); c.restore();
  }
}
