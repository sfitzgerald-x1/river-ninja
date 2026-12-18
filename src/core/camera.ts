// 2D camera. Owned by the captain.
import { VIEW_HEIGHT } from './contract';
import type { AABB, Vec2 } from './math';
import { clamp, damp } from './math';

export class Camera {
  /** World point at the centre of the screen. */
  pos: Vec2 = { x: 0, y: 0 };
  /** Extra zoom multiplier on top of the fit-to-VIEW_HEIGHT zoom (1 = default). */
  zoomMul = 1;
  /** Screen size in CSS pixels. */
  width = 1280;
  height = 720;
  /** Additive shake offset (world px), set by the game from VfxSystem.shakeOffset(). */
  shake: Vec2 = { x: 0, y: 0 };
  /** Optional clamp rectangle (level bounds). */
  bounds: AABB | null = null;

  get zoom(): number {
    return (this.height / VIEW_HEIGHT) * this.zoomMul;
  }

  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
  }

  /** Visible world rectangle. */
  view(): AABB {
    const w = this.width / this.zoom;
    const h = this.height / this.zoom;
    return { x: this.pos.x + this.shake.x - w / 2, y: this.pos.y + this.shake.y - h / 2, w, h };
  }

  worldToScreen(p: Vec2): Vec2 {
    const z = this.zoom;
    return {
      x: (p.x - this.pos.x - this.shake.x) * z + this.width / 2,
      y: (p.y - this.pos.y - this.shake.y) * z + this.height / 2,
    };
  }

  screenToWorld(p: Vec2): Vec2 {
    const z = this.zoom;
    return {
      x: (p.x - this.width / 2) / z + this.pos.x + this.shake.x,
      y: (p.y - this.height / 2) / z + this.pos.y + this.shake.y,
    };
  }

  /**
   * Apply the world transform. `dpr` is devicePixelRatio (the canvas backing store is CSS size * dpr).
   * `parallax` < 1 moves slower than the world (1 = gameplay plane).
   */
  apply(ctx: CanvasRenderingContext2D, dpr: number, parallax = 1): void {
    const z = this.zoom;
    const cx = (this.pos.x + this.shake.x) * parallax;
    const cy = (this.pos.y + this.shake.y) * parallax;
    ctx.setTransform(z * dpr, 0, 0, z * dpr, (this.width / 2 - cx * z) * dpr, (this.height / 2 - cy * z) * dpr);
  }

  /** Smoothly follow a target with velocity look-ahead. */
  follow(target: Vec2, vel: Vec2, dt: number, opts: { lookAhead?: number; yOffset?: number; k?: number } = {}): void {
    const look = opts.lookAhead ?? 0.25;
    const tx = target.x + clamp(vel.x * look, -260, 260);
    const ty = target.y + (opts.yOffset ?? -90) + clamp(vel.y * 0.1, -80, 120);
    const k = opts.k ?? 6;
    this.pos.x = damp(this.pos.x, tx, k, dt);
    this.pos.y = damp(this.pos.y, ty, k * 0.8, dt);
    this.clampToBounds();
  }

  snapTo(p: Vec2): void {
    this.pos = { x: p.x, y: p.y - 90 };
    this.clampToBounds();
  }

  clampToBounds(): void {
    if (!this.bounds) return;
    const w = this.width / this.zoom;
    const h = this.height / this.zoom;
    const b = this.bounds;
    this.pos.x = b.w <= w ? b.x + b.w / 2 : clamp(this.pos.x, b.x + w / 2, b.x + b.w - w / 2);
    this.pos.y = b.h <= h ? b.y + b.h / 2 : clamp(this.pos.y, b.y + h / 2, b.y + b.h - h / 2);
  }
}
