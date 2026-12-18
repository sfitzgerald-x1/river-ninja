import { Rng } from '../../core/math';
import { PALETTE as P } from '../../core/palette';

type Ctx = CanvasRenderingContext2D;
const rng = new Rng(1803);
// Stable across frames: the brush stretches and twists without sparkling.
const grain = Float32Array.from({ length: 1024 }, () => rng.next());
const n = (i: number) => grain[i & 1023];

/** A curved brush pull. Pressure peaks before the tip, loose hairs skip over the paper. */
export function crescent(c: Ctx, r: number, start: number, sweep: number, width: number, color: string, seed: number) {
  const alpha = c.globalAlpha;
  const steps = Math.max(12, Math.ceil(Math.abs(sweep) * 22));
  for (let k = 0; k < 18; k++) {
    const j = seed + k * 29;
    const core = k < 2;
    const inset = k === 0 ? 0.48 : k === 1 ? 0.52 : 1.53 * n(j) - 0.24;
    const weight = k === 0 ? 0.51 : k === 1 ? 0.76 : 0.017 + n(j + 1) * 0.069;
    const from = core ? 0 : n(j + 2) * 0.78;
    const len = core ? 1 : Math.min(1 - from, 0.06 + n(j + 3) * 0.55);
    const count = Math.ceil(steps * len);
    c.fillStyle = k === 2 || k === 7 ? P.eyeWhite : color;
    c.globalAlpha = alpha * (k === 0 ? 1 : k === 1 ? 0.25 : 0.35 + n(j + 4) * 0.6);
    c.beginPath();
    for (let side = -1; side <= 1; side += 2) {
      for (let i = 0; i <= count; i++) {
        const s = (side < 0 ? i : count - i) / count;
        const t = from + s * len;
        const pressure = (1.8 + 4.2 * t) * t * (1 - t);
        const hair = weight * (core ? 1 : 4 * s * (1 - s));
        const tooth = (n(j + i + 78 * side) - 0.5) * (core ? 0.13 : 0.055);
        const d = r - width * (pressure * (inset + side * hair + tooth) + (1 - t) ** 3 * 0.72);
        const a = start + sweep * t;
        c.lineTo(Math.cos(a) * d, Math.sin(a) * d);
      }
    }
    c.fill();
  }
  c.globalAlpha = alpha;
}

/** A long, slightly bowed stroke in local x, with a frayed tail and sharp tip. */
export function streak(c: Ctx, length: number, width: number, color: string, seed = 0) {
  const alpha = c.globalAlpha;
  c.fillStyle = color;
  for (let k = 0; k < 12; k++) {
    const j = seed + k * 19;
    const a = k ? n(j) * 0.44 : 0.13;
    const b = k ? 0.52 + n(j + 1) * 0.51 : 1;
    const h = k ? n(j + 2) * 1.6 - 0.8 : 0;
    const w = k ? 0.02 + n(j + 3) * 0.09 : 0.46;
    c.globalAlpha = alpha * (k ? 0.28 + n(j + 4) * 0.66 : 1);
    c.beginPath();
    for (let side = -1; side <= 1; side += 2) {
      for (let i = 0; i <= 22; i++) {
        const t = a + (b - a) * (side < 0 ? i : 22 - i) / 22;
        c.lineTo(t * length, width * (1 - t) * (h + (side * w + 0.11 * n(j + i)) * 6 * t - 0.5));
      }
    }
    c.fill();
  }
  c.globalAlpha = alpha;
}

export function glint(c: Ctx, x: number, y: number, size: number, color: string) {
  c.save();
  c.translate(x, y);
  c.rotate(-0.21);
  c.scale(size, size);
  c.fillStyle = color;
  const a = c.globalAlpha;
  c.globalAlpha *= 0.27;
  c.beginPath(); c.arc(0, 0, 0.46, 0, 2 * Math.PI); c.fill();
  c.globalAlpha = a;
  for (let i = 0; i < 2; i++) {
    c.beginPath();
    for (let j = 0; j < 4; j++) {
      c.lineTo(j % 2 ? 0.64 : 1.12, 0);
      c.quadraticCurveTo(0.09, 0.03, 0.085, 0.085);
      c.rotate(Math.PI / 2);
    }
    c.fill();
    c.scale(0.72, 0.72);
    c.fillStyle = '#fff9de';
  }
  c.restore();
}

/** Brush punctuation, deliberately independent of installed fonts. */
export function mark(c: Ctx, alert: boolean) {
  c.rotate(0.12);
  c.beginPath();
  if (alert) {
    c.moveTo(-2.6, -12); c.lineTo(1, -13); c.lineTo(3.7, -11);
    c.lineTo(0.5, 2.8); c.lineTo(-1, 3.5); c.lineTo(-2, -7); c.lineTo(-2.6, -5);
  } else {
    c.moveTo(-6.1, -6.5);
    c.bezierCurveTo(-5.3, -16, 8.4, -14, 5.5, -6.4);
    c.bezierCurveTo(4.3, -2.8, 0, -1.9, -0.3, 2.8);
    c.lineTo(-1.9, 3.3);
    c.bezierCurveTo(-3, -3.6, 2, -4.4, 1.6, -8.1);
    c.bezierCurveTo(1.4, -11.6, -3, -10.4, -4.6, -5.6);
  }
  c.closePath();
  c.moveTo(1.4, 7.2); c.ellipse(-0.8, 7.2, 2.2, 2, -0.6, 0, 2 * Math.PI);
  c.strokeStyle = P.paper; c.lineWidth = 2.4; c.lineJoin = 'round'; c.stroke();
  c.fillStyle = alert ? P.enemyRed : P.ink; c.fill();
}
