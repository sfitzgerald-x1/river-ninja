// "You have been noticed, somebody is coming": a gate's alarm (`gateAlarm`) has called its guards, and he may not see
// them. For LIFE seconds a small drop of ink points at the place they were called from.
//
// - It is no attack: smaller than the attack marks (offscreen.ts), of another shape, still, and it gives way to them.
// - One at a time: the newest alarm wins.
// - It goes as soon as he really sees one of them: on the screen, with nothing between. A crown counts as something
//   between, though it is only drawn and no solid; so the trees' crowns are asked here, besides the physics.
// - The place may lie in the picture and still be hidden (behind a trunk): the drop then hangs over it, pointing down.
import * as T from 'three';
import type { CharacterView, Decor, GameEvents } from '../../core/contract';
import type { EventBus } from '../../core/events';
import { clamp, type Vec3 } from '../../core/math';
import { PALETTE as P } from '../../core/palette';
import { DECOR_SIZE, TREE } from '../../world/metrics';
import { markReach, markSize, type OffscreenTells } from './offscreen';

/** How long it stands (s), and its fades. */
export const LIFE = 2, FADE_IN = 0.15, FADE_OUT = 0.3;
/** Its size, as a part of an attack mark's. */
const SIZE = 0.8;
const CHEST = 1.2, NEAR = 90;

interface Crown { x: number; y: number; z: number; r: number; half: number }
/** The leafy part of each tree: from the crown's base to its tip, as an ellipsoid. */
export function crownsOf(decor: readonly Decor[] = []): Crown[] {
  const out: Crown[] = [];
  for (const d of decor) {
    if ((d.kind !== 'pine' && d.kind !== 'maple' && d.kind !== 'blossom') || d.tag === 'shrub') continue;
    const h = DECOR_SIZE[d.kind].h * d.scale, half = (1 - TREE.crownBaseRatio) * h / 2;
    out.push({ x: d.pos.x, y: d.pos.y + h - half, z: d.pos.z, r: 0.42 * DECOR_SIZE[d.kind].w * d.scale, half });
  }
  return out;
}
/** Whether the way from `a` to `b` leads through a crown. */
export function throughCrown(crowns: readonly Crown[], a: Vec3, b: Vec3) {
  for (const c of crowns) {
    // (in the crown's own measure, where it is a ball of radius 1)
    const ax = (a.x - c.x) / c.r, ay = (a.y - c.y) / c.half, az = (a.z - c.z) / c.r, dx = (b.x - a.x) / c.r, dy = (b.y - a.y) / c.half, dz = (b.z - a.z) / c.r;
    const u = clamp(-(ax * dx + ay * dy + az * dz) / Math.max(1e-9, dx * dx + dy * dy + dz * dz), 0, 1);
    if ((ax + u * dx) ** 2 + (ay + u * dy) ** 2 + (az + u * dz) ** 2 < 1) return true;
  }
  return false;
}

export class CalledMark {
  /** The group that was called, where it was, and how long ago (s); `ended`: how long it has been fading (-1: not yet). */
  private from = { x: 0, y: 0, z: 0 }; private group = -1; private age = 0; private ended = -1;
  private crowns: Crown[] = []; private near: Crown[] = [];
  private v = new T.Vector3(); private eye = { x: 0, y: 0, z: 0 }; private to = { x: 0, y: 0, z: 0 };
  /** What it painted last (px), for tests; `alpha` 0: nothing. */
  readonly drawn = { x: 0, y: 0, angle: 0, size: 0, alpha: 0 };
  /** Which group an enemy belongs to. */
  groupOf: (id: number) => number | undefined = () => undefined;

  setTrees(decor?: readonly Decor[]) { this.crowns = crownsOf(decor); this.clear(); }
  attach(bus: EventBus<GameEvents>) {
    const off = () => this.clear();
    return [
      bus.on('gateAlarm', e => {
        this.from.x = e.from.x; this.from.y = e.from.y; this.from.z = e.from.z; this.group = e.groupId; this.age = 0; this.ended = -1;
        this.near = this.crowns.filter(c => Math.hypot(c.x - e.from.x, c.z - e.from.z) < NEAR);
      }),
      bus.on('playerDied', off), bus.on('playerRespawn', off), bus.on('playerReturned', off), bus.on('runStart', off), bus.on('runEnd', off),
    ];
  }
  clear() { this.group = -1; this.drawn.alpha = 0; }
  get live() { return this.group >= 0; }

  /** `clearSight`: whether nothing solid stands between two places. */
  update(simDt: number, views: readonly CharacterView[], camera: T.Camera | undefined, clearSight: (a: Vec3, b: Vec3) => boolean) {
    if (!this.live) return;
    this.age += simDt;
    if (this.ended >= 0) { if ((this.ended += simDt) >= FADE_OUT) this.clear(); return; }
    if (this.age >= LIFE - FADE_OUT || (camera && this.sees(views, camera, clearSight))) this.ended = 0;
  }
  private sees(views: readonly CharacterView[], camera: T.Camera, clearSight: (a: Vec3, b: Vec3) => boolean) {
    camera.getWorldPosition(this.v); this.eye.x = this.v.x; this.eye.y = this.v.y; this.eye.z = this.v.z;
    for (const a of views) {
      if (a.kind === 'player' || a.hp <= 0 || a.presence === 0 || this.groupOf(a.id) !== this.group) continue;
      for (let k = 0; k < 2; k++) {
        const up = k ? 0.9 * (a.height ?? 1.75) : CHEST;
        this.to.x = a.pos.x; this.to.y = a.pos.y + up; this.to.z = a.pos.z;
        this.v.set(this.to.x, this.to.y, this.to.z).project(camera);
        if (this.v.z >= 1 || Math.abs(this.v.x) > 0.97 || Math.abs(this.v.y) > 0.97) continue;
        if (!throughCrown(this.near, this.eye, this.to) && clearSight(this.eye, this.to)) return true;
      }
    }
    return false;
  }

  /** Painted after the attack marks, which keep their places. */
  draw(c: CanvasRenderingContext2D, w: number, h: number, camera: T.Camera, player: CharacterView | undefined, tells: OffscreenTells) {
    const d = this.drawn; d.alpha = 0;
    if (!this.live || !player || player.hp <= 0) return;
    const s = d.size = markSize(w, h) * SIZE, spot = tells.spot(this.from, markReach(s, 1), w, h, camera, player);
    d.x = spot.x; d.y = spot.y; d.angle = spot.angle; d.alpha = clamp(this.age / FADE_IN, 0, 1) * (this.ended < 0 ? 1 : 1 - clamp(this.ended / FADE_OUT, 0, 1));
    if (d.alpha <= 0) return;
    c.save(); c.translate(d.x, d.y); c.rotate(d.angle); c.lineJoin = 'round';
    c.beginPath(); c.moveTo(1.05 * s, 0); c.bezierCurveTo(0.45 * s, 0.12 * s, 0.3 * s, 0.56 * s, -0.22 * s, 0.56 * s); c.bezierCurveTo(-0.96 * s, 0.56 * s, -0.96 * s, -0.56 * s, -0.22 * s, -0.56 * s); c.bezierCurveTo(0.3 * s, -0.56 * s, 0.45 * s, -0.12 * s, 1.05 * s, 0); c.closePath();
    c.globalAlpha = 0.8 * d.alpha; c.strokeStyle = P.paper; c.lineWidth = 0.42 * s; c.stroke();
    c.globalAlpha = 0.95 * d.alpha; c.fillStyle = P.ink; c.fill();
    c.beginPath(); c.arc(-0.22 * s, 0, 0.24 * s, 0, Math.PI * 2); c.fillStyle = P.enemyRed; c.fill();
    c.restore();
  }
}
