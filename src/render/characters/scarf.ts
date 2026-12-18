import type { CharacterView } from '../../core/contract';
import { clamp, lerp } from '../../core/math';
import { PALETTE } from '../../core/palette';
import { dot, grad, pigment, ribbon, type Ctx, type Point } from './brush';

const count = 19;
const nodes = (): Point[] => Array.from({ length: count }, () => [0, 0]);

function profile(thick: number) {
  const tail = [1.25, 1.12, 0.92, 0.63, 0];
  const w = Array.from({ length: count }, (_, i) =>
    thick * (i < 14 ? 0.79 + i * 0.027 + 0.13 * Math.cos(i * 0.85) : tail[i - 14]),
  );
  return {
    thick, w,
    fold: w.map((r, i) => r * (0.14 + 0.13 * Math.cos(i * 0.64))),
    sheen: w.map((r, i) => r * (0.08 + 0.08 * Math.sin(i * 0.6))),
    rim: w.map((r, i) => r * (0.033 + 0.036 * Math.cos(i * 1.73))),
  };
}
const ninjaCloth = profile(2.92), bossCloth = profile(8.5);

/** Verlet particles in world space. A travelling gust steers the cloth, then the
 * distance constraints keep it together during jumps, reversals and hit-stop. */
export class Scarf {
  readonly points = nodes();
  private prev = nodes();
  private initialized = false;
  private phase = 0;
  private speed = 0;
  private length = 0;

  advance(v: CharacterView, neck: Point, dt: number) {
    const boss = v.kind === 'shogun',
      dead = v.anim === 'dead' || v.anim === 'assassinated';
    const x = v.pos.x + neck[0],
      y = v.pos.y + neck[1];
    const root = this.points[0],
      dx = x - root[0],
      dy = y - root[1];
    const reset = !this.initialized || dx * dx + dy * dy > 120 * 120;
    const speed = clamp(Math.abs(v.vel.x) / 315, 0, 1);
    const length = boss ? 105 : 44 + 34 * speed;
    if (reset) {
      this.speed = speed;
      this.length = length;
      this.phase = v.id * 2.4;
      this.initialized = true;
    }
    if (dt <= 0 && !reset && !dx && !dy) return;
    dt = clamp(dt, 0, 1 / 15);
    const steps = Math.max(1, Math.ceil(dt * 100)),
      h = dt / steps;
    for (let s = 0; s < steps; s++) {
      this.speed = lerp(this.speed, speed, 1 - Math.exp(-9 * h));
      this.length = lerp(this.length, length, 1 - Math.exp(-7 * h));
      this.phase += h * (2.8 + this.speed * 7);
      const ax = x - (dx * (steps - 1 - s)) / steps,
        ay = y - (dy * (steps - 1 - s)) / steps;
      root[0] = ax;
      root[1] = ay;
      const dir = this.speed > 0.4 && v.vel.x !== 0 ? -Math.sign(v.vel.x) : -v.facing;
      const gravity = dead ? 1100 : (1 - this.speed) * 500;
      const drag = Math.exp(-17 * h);
      for (let i = 1; i < count; i++) {
        const t = i / (count - 1),
          r = this.points[i],
          last = this.prev[i];
        const wave = Math.sin(t * 9.8 - this.phase) * (0.42 + 0.52 * t) + 0.24 * Math.sin(6 * t - this.phase * 0.7);
        const float = boss ? -18 * t : lerp(10 * t * t, -6 * t, this.speed);
        const u = ax + dir * this.length * t * 0.92;
        const w =
          ay +
          (dead
            ? 0
            : float +
              (boss ? 13 : 4 + this.speed * 2.3) * wave -
              (boss ? 9 : 4) * Math.sin(t * Math.PI) -
              clamp(v.vel.y * 0.044, -22, 25) * t);
        if (reset) {
          r[0] = last[0] = u;
          r[1] = last[1] = w;
          continue;
        }
        const nx = r[0] + (r[0] - last[0]) * drag + (u - r[0]) * h * h * 290;
        const ny = r[1] + (r[1] - last[1]) * drag + ((w - r[1]) * 370 + gravity) * h * h;
        last[0] = r[0];
        last[1] = r[1];
        r[0] = nx;
        r[1] = ny;
      }
      // Solve outwards from the pinned knot. Floor contact only when a ground plane is known.
      for (let k = 0; k < 5; k++) {
        for (let i = 1; i < count; i++) {
          const a = this.points[i - 1],
            b = this.points[i],
            vx = b[0] - a[0],
            vy = b[1] - a[1];
          const d = Math.sqrt(vx * vx + vy * vy) || 1;
          const f = (1 - this.length / (count - 1) / d) * (i === 1 ? 1 : 0.5);
          if (i !== 1) {
            a[0] += vx * f;
            a[1] += vy * f;
          }
          b[0] -= vx * f;
          b[1] -= vy * f;
          if (v.grounded) b[1] = Math.min(v.pos.y - 1.6, b[1]);
          if (v.height < 40) b[1] = Math.max(v.pos.y - v.height + 6, b[1]);
        }
      }
    }
  }

  draw(c: Ctx, v: CharacterView, neck: Point) {
    const red = v.kind === 'player';
    const { thick, w, fold, sheen, rim } = v.kind === 'shogun' ? bossCloth : ninjaCloth;
    c.save();
    // Follow the current neck even when drawing a snapshot between simulation steps.
    c.translate(neck[0] - this.points[0][0], neck[1] - this.points[0][1]);
    const pts = this.points,
      a = pts[0],
      b = pts[count - 1];
    const dark = red ? '#810d0a' : '#080809',
      light = red ? '#fa3b21' : '#403f42';
    ribbon(c, pts, w, grad(c, ...a, ...b, dark, red ? PALETTE.scarfRed : '#1a1819', red ? '#eb2914' : '#262424'));
    ribbon(c, pts, fold, dark, -thick * 0.41);
    ribbon(c, pts, sheen, light, thick * 0.52);
    ribbon(c, pts, w, pigment(c));
    // A broken outer thread catches the light over dark roofs.
    ribbon(c, pts, rim, '#fff0cf85', thick * 0.94);
    const angle = Math.atan2(b[1] - pts[count - 3][1], b[0] - pts[count - 3][0]);
    c.translate(...b);
    c.rotate(angle);
    c.scale(thick / 3, thick / 3);
    for (let i = 0; i < 7; i++) {
      const y = (i - 3) * 0.74;
      ribbon(
        c,
        [
          [-9, y * 0.75],
          [-4, y - 0.67],
          [-0.5, y * 0.87],
          [2.7 * Math.sin(i * 8) + 1.4, y * 1.13 + 0.6],
        ],
        [0, 0.48, 0.42 + (i % 2) * 0.37, 0],
        i % 3 ? (red ? PALETTE.scarfRed : '#191719') : light,
      );
    }
    dot(c, -5, 3.6, 1.4, light, 0.42, 0.25);
    dot(c, -1, 4.6, 0.57, dark, 0.27);
    dot(c, 4, -2, 0.85, dark, 0.24, -0.28);
    c.restore();
  }
}
