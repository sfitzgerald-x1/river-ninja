// Off-screen attack warnings. An enemy's wind-up is drawn in the world (VFX's tell stroke), so one that starts behind
// the camera or past the screen's edge is invisible: the Shogun's echoes and his shadow-step cut, the Ronin's teleport
// cut and phantoms, an archer behind you. For every `enemyTelegraph` whose source is off screen, a small brush chevron
// sits on an ellipse inside the screen's edge, pointing toward it, in the attack's colour, for the tell's duration, and
// fades as the tell ends. Nothing is drawn while the source is on screen. Marks from about the same direction merge
// (a doubled chevron), and at most four show at once (the most urgent). The ellipse keeps them clear of the HUD's
// corners (health, dials) and the boss bar; on touch it shrinks away from the button cluster.
// No audio system exists yet, so there is no positional sound.
import type { GameEvents, HudView, ScreenProjector } from '../core/contract';
import type { EventBus } from '../core/events';
import { clamp } from '../core/math';
import { PALETTE as P } from '../core/palette';

type Ctx = CanvasRenderingContext2D;
type Kind = GameEvents['enemyTelegraph']['kind'];

/** Tells tracked at once (more are rare; the oldest is replaced). */
const TELLS = 8;
/** Marks shown at once, and the angle (rad) within which two merge. */
export const MAX_MARKS = 4;
export const MERGE_ANGLE = 0.42;
const FADE_IN = 0.08;
export const FADE_OUT = 0.3;
/** Height above the feet the mark points at (his chest). */
const CHEST = 1.2;

interface Tell { live: boolean; id: number; x: number; y: number; z: number; kind: Kind; age: number; duration: number }

/** The ellipse the marks sit on: inside the screen's edge, clear of the HUD's corners and the boss bar; on touch, clear
 *  of the right-hand button cluster and the stick. */
export function markEllipse(w: number, h: number, touch: boolean) {
  const vmin = Math.min(w, h);
  const left = Math.max(34, w * 0.05), top = Math.max(96, h * 0.16);
  const right = touch ? Math.max(34, w * 0.05) + (w > h ? vmin * 0.34 : 0) : left;
  // Portrait touch: the buttons fill the lower third, so the ellipse ends just above them (not over the player).
  const bottom = touch ? Math.max(110, h * 0.2) + (w > h ? 0 : vmin * 0.32) : Math.max(88, h * 0.17);
  const cx = (left + (w - right)) / 2, cy = (top + (h - bottom)) / 2;
  return { cx, cy, rx: Math.max(40, (w - right - left) / 2), ry: Math.max(40, (h - bottom - top) / 2) };
}

const colour = (k: Kind) => (k === 'sweep' || k === 'slam' || k === 'thrust' ? P.gold : k === 'fire' ? '#e8481c' : P.enemyRed);

export class OffscreenTells {
  private tells: Tell[] = Array.from({ length: TELLS }, () => ({ live: false, id: -1, x: 0, y: 0, z: 0, kind: 'slash' as Kind, age: 0, duration: 0 }));
  /** This frame's marks (screen position, angle, alpha, urgency, how many merged, colour); read by tests. */
  readonly marks = Array.from({ length: MAX_MARKS }, () => ({ x: 0, y: 0, angle: 0, alpha: 0, urgency: 0, count: 0, color: P.enemyRed as string }));
  shown = 0;
  private at = { x: 0, y: 0, z: 0 };

  attach(bus: EventBus<GameEvents>) {
    const drop = (id: number) => { for (const t of this.tells) if (t.live && t.id === id) t.live = false; };
    return [
      bus.on('enemyTelegraph', e => {
        let slot = this.tells.find(t => t.live && t.id === e.enemyId);
        if (!slot) slot = this.tells.find(t => !t.live);
        if (!slot) { slot = this.tells[0]; for (const t of this.tells) if (t.age > slot.age) slot = t; }
        slot.live = true; slot.id = e.enemyId; slot.kind = e.kind; slot.age = 0; slot.duration = Math.max(0.05, e.duration);
        slot.x = e.pos.x; slot.y = e.pos.y; slot.z = e.pos.z;
      }),
      // A teleport mid-tell (the Shogun's shadow step, the Ronin's cut): the mark follows him to where he appears.
      bus.on('teleport', e => {
        if (e.phase !== 'appear') return;
        for (const t of this.tells) if (t.live && t.id === e.actorId) { t.x = e.to.x; t.y = e.to.y; t.z = e.to.z; }
      }),
      bus.on('hit', e => { if (e.killed) drop(e.targetId); }),
      bus.on('assassinate', e => drop(e.targetId)),
      bus.on('playerDied', () => this.clear()),
      bus.on('playerRespawn', () => this.clear()),
      bus.on('runStart', () => this.clear()),
      bus.on('runEnd', () => this.clear()),
    ];
  }

  clear() { for (const t of this.tells) t.live = false; this.shown = 0; }

  update(dt: number, v: HudView) {
    if (v.paused || dt <= 0) return;
    for (const t of this.tells) if (t.live && (t.age += dt) > t.duration + FADE_OUT) t.live = false;
  }

  /** Decide this frame's marks (no drawing); `draw` paints them. Split for tests. */
  layout(w: number, h: number, project: ScreenProjector, v: HudView) {
    this.shown = 0;
    const me = v.player;
    if (!me || v.dead) return;
    const at = this.at;
    let mapped = false, ax = 0, ay = 0, xx = 0, xy = 0, zx = 0, zy = 0;
    const touch = v.mouseLocked === undefined;
    const { cx, cy, rx, ry } = markEllipse(w, h, touch);
    for (const t of this.tells) {
      if (!t.live) continue;
      at.x = t.x; at.y = t.y + CHEST; at.z = t.z;
      const p = project(at);
      if (p.visible && p.x >= 0 && p.x <= w && p.y >= 0 && p.y <= h) continue; // on screen: its own tell shows it
      if (!mapped) {
        // Screen direction of world +X and +Z at the player: maps a ground offset to a screen bearing, behind the
        // camera included (forward is up the screen, so behind comes out down).
        mapped = true;
        at.x = me.pos.x; at.y = me.pos.y + CHEST; at.z = me.pos.z;
        const a = project(at); ax = a.x; ay = a.y;
        at.x += 1; const b = project(at); xx = b.x - ax; xy = b.y - ay; at.x -= 1;
        at.z += 1; const c = project(at); zx = c.x - ax; zy = c.y - ay;
      }
      const dx = t.x - me.pos.x, dz = t.z - me.pos.z;
      let sx = xx * dx + zx * dz, sy = xy * dx + zy * dz;
      if (sx * sx + sy * sy < 1e-6) { sx = 0; sy = 1; }
      const angle = Math.atan2(sy, sx);
      const fadeIn = clamp(t.age / FADE_IN, 0, 1), fadeOut = 1 - clamp((t.age - t.duration) / FADE_OUT, 0, 1);
      const alpha = fadeIn * fadeOut, urgency = clamp(t.age / t.duration, 0, 1);
      if (alpha <= 0) continue;
      // Merge with a mark from about the same direction, else take a free one, else replace the least urgent.
      let m = -1;
      for (let i = 0; i < this.shown; i++) {
        let d = Math.abs(this.marks[i].angle - angle); if (d > Math.PI) d = 2 * Math.PI - d;
        if (d < MERGE_ANGLE) { m = i; break; }
      }
      if (m >= 0) {
        const k = this.marks[m];
        k.count++;
        if (urgency > k.urgency) { k.urgency = urgency; k.color = colour(t.kind); }
        k.alpha = Math.max(k.alpha, alpha);
        continue;
      }
      if (this.shown < MAX_MARKS) m = this.shown++;
      else {
        m = 0;
        for (let i = 1; i < MAX_MARKS; i++) if (this.marks[i].urgency < this.marks[m].urgency) m = i;
        if (this.marks[m].urgency >= urgency) continue;
      }
      const k = this.marks[m];
      k.angle = angle; k.alpha = alpha; k.urgency = urgency; k.count = 1; k.color = colour(t.kind);
      k.x = cx + Math.cos(angle) * rx; k.y = cy + Math.sin(angle) * ry;
    }
  }

  draw(c: Ctx, w: number, h: number, time: number, project: ScreenProjector, v: HudView) {
    this.layout(w, h, project, v);
    if (!this.shown) return;
    const s = clamp(Math.min(w, h) * 0.036, 13, 22);
    c.save(); c.lineCap = 'round'; c.lineJoin = 'round';
    for (let i = 0; i < this.shown; i++) {
      const k = this.marks[i];
      // A beat that quickens as the blow nears.
      const pulse = 0.78 + 0.22 * Math.sin(time * (7 + 11 * k.urgency));
      c.save(); c.translate(k.x, k.y); c.rotate(k.angle); c.globalAlpha = k.alpha * pulse;
      const n = Math.min(k.count, 2);
      for (let j = 0; j < n; j++) {
        const o = -j * s * 0.62, g = 1 + k.urgency * 0.25;
        c.beginPath(); c.moveTo(o - s * 0.62 * g, -s * 0.72 * g); c.lineTo(o + s * 0.42 * g, 0); c.lineTo(o - s * 0.62 * g, s * 0.72 * g);
        // A pale halo first, so the mark reads on any ground, then the ink, then the attack's colour.
        c.strokeStyle = P.paper; c.globalAlpha = k.alpha * pulse * 0.75; c.lineWidth = s * 0.86; c.stroke();
        c.globalAlpha = k.alpha * pulse; c.strokeStyle = P.ink; c.lineWidth = s * 0.5; c.stroke();
        c.strokeStyle = k.color; c.lineWidth = s * 0.24; c.stroke();
      }
      // The ink drop behind the chevron, swelling as the blow nears.
      c.beginPath(); c.arc(-s * (0.95 + 0.62 * (n - 1)), 0, s * (0.16 + 0.14 * k.urgency), 0, Math.PI * 2);
      c.fillStyle = P.ink; c.fill();
      c.restore();
    }
    c.restore();
  }
}
