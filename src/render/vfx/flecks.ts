import { Rng } from '../../core/math';
import { PALETTE as P } from '../../core/palette';

const TAU = Math.PI * 2;
type Style = 'drop' | 'mist' | 'spark' | 'water';
class Fleck {
  x = 0; y = 0; vx = 0; vy = 0; gravity = 0;
  size = 0; life = 0; age = 0; color = ''; style: Style = 'drop';
}

/** Bounded ring; high-frequency dust and splatter never grow the heap. */
export class Flecks {
  private readonly pool = Array.from({ length: 448 }, () => new Fleck());
  private next = 0;
  private rand = new Rng(534);

  clear() {
    for (const f of this.pool) f.life = 0;
  }

  scatter(x: number, y: number, direction: number, spread: number, speed: number,
    size: number, count: number, color: string, style: Style = 'drop', offset = 0) {
    const rand = this.rand;
    for (let i = 0; i < count; i++) {
      const f = this.pool[this.next];
      this.next = (this.next + 1) % this.pool.length;
      const a = direction + rand.range(-spread, spread);
      const v = speed * rand.range(0.22, 1.14);
      const r = offset * rand.range(0.6, 1);
      f.x = x + Math.cos(a) * r; f.y = y + Math.sin(a) * r;
      f.vx = Math.cos(a) * v; f.vy = Math.sin(a) * v;
      f.life = rand.range(0.23, 0.52);
      f.style = style; f.color = color;
      f.gravity = style === 'water' ? 560 : style === 'mist' ? -18 : 330;
      f.age = 0;
      f.size = size * (0.16 + 0.84 * rand.next() ** 2);
      if (style === 'mist') f.size += size * 0.3;
      if (style === 'spark') f.life *= 0.65;
    }
  }

  update(dt: number) {
    const drag = Math.exp(-2.2 * dt);
    for (let i = 0; i < this.pool.length; i++) {
      const f = this.pool[i];
      if (f.age >= f.life) continue;
      f.age += dt;
      f.x += f.vx * dt; f.y += f.vy * dt;
      f.vx *= drag; f.vy = f.vy * drag + dt * f.gravity;
    }
  }

  draw(c: CanvasRenderingContext2D, under: boolean) {
    for (let i = 0; i < this.pool.length; i++) {
      const f = this.pool[i];
      if (f.age >= f.life || (f.style === 'mist') !== under) continue;
      const t = f.age / f.life;
      const s = f.size * (1 - t * 0.4);
      c.fillStyle = f.color;
      c.beginPath();
      if (under) {
        c.globalAlpha = 0.19 * (1 - t) ** 2;
        c.ellipse(f.x, f.y, s * (1 + 2.8 * t), s * (0.4 + 2.2 * t), i % 3 - 1, 0, TAU);
      } else {
        const spark = f.style === 'spark';
        c.globalAlpha = Math.min(1, (1 - t) * 2.4);
        const factor = spark ? 0.044 : 0.0018 + (i % 5) ** 2 * 0.00084;
        const dx = f.vx * factor, dy = f.vy * factor;
        c.moveTo(f.x - dx * 1.9, f.y - dy * 1.9);
        if (spark) {
          c.lineTo(f.x + dy * 0.12, f.y - dx * 0.12);
          c.lineTo(f.x + dx * 0.5, f.y + dy * 0.5);
          c.lineTo(f.x - dy * 0.12, f.y + dx * 0.12);
          if (i % 3 === 1) c.fillStyle = '#fff6b2';
        } else {
          const a = Math.atan2(dy, dx);
          c.arc(f.x, f.y, s, a - 1.93, a + 1.93);
          c.closePath();
          if (i % 2) {
            for (let k = 1; k < 4; k++) {
              const x = f.x + Math.sin(i * k) * k * s * 1.5, y = f.y + Math.cos(i + k) * k * s * 1.75;
              c.moveTo(x + s * 0.28, y); c.arc(x, y, s * 0.28, 0, TAU);
            }
          }
          if (f.style === 'water' && i % 3 === 0) c.fillStyle = P.eyeWhite;
        }
      }
      c.fill();
    }
    c.globalAlpha = 1;
  }
}
