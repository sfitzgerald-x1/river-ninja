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
  const loaded = width >= 7 && alpha > 0.28;
  const steps = Math.max(12, Math.ceil(Math.abs(sweep) * (loaded ? 42 : 16)));
  for (let k = 0; k < (loaded ? 42 : 9); k++) {
    const j = seed + k * 29;
    const core = k < 2;
    const dry = k >= 2 && k % 4 === 2;
    const inset = k === 0 ? 0.43 : k === 1 ? 0.55 : 1.85 * n(j) - 0.34;
    const weight = k === 0 ? 0.44 : k === 1 ? 0.64 : 0.006 + n(j + 1) * (dry ? 0.025 : 0.045);
    const from = core ? 0 : n(j + 2) * 0.85 - 0.06;
    const len = core ? 1 : Math.min(1 - from, 0.06 + n(j + 3) * 0.51);
    const count = Math.ceil(steps * len);
    c.fillStyle = dry ? P.eyeWhite : color;
    c.globalAlpha = alpha * (k === 0 ? 1 : k === 1 ? 0.22 : dry ? n(j + 4) * 0.59 : 0.36 + n(j + 4) * 0.6);
    c.beginPath();
    for (let side = -1; side <= 1; side += 2) {
      for (let i = 0; i <= count; i++) {
        const s = (side < 0 ? i : count - i) / count;
        const t = from + s * len;
        const pressure = (2.8 + 2.6 * t) * t * (1 - t);
        const hair = weight * (core ? 1 : 4 * s * (1 - s));
        const tooth = (n(j + i + 78 * side) - 0.5) * (core ? 0.093 : 0.025);
        const rake = core ? 0 : (1 - s) * (0.47 - n(j + 5)) * 0.58;
        const d = r - width * (pressure * (inset + side * hair + tooth) + (1 - t) ** 3 * 0.72 + rake);
        const a = start + sweep * t;
        c.lineTo(Math.cos(a) * d, Math.sin(a) * d);
      }
    }
    c.fill();
  }
  if (loaded) {
    // Separate beads of ink cling to the outer and trailing edges of a wet pull.
    c.fillStyle = color;
    c.globalAlpha = alpha * 0.86;
    c.beginPath();
    for (let k = 0; k < 80; k++) {
      const j = seed + k * 11, t = n(j) * 0.93, a = start + sweep * t;
      const d = r + width * ((k % 3 === 0 ? -1.14 : 0.14) * Math.sin(t * Math.PI) + (n(j + 1) - 0.56) * 0.66);
      const x = Math.cos(a) * d, y = Math.sin(a) * d, size = (0.01 + n(j + 2) ** 4 * 0.065) * width;
      c.moveTo(x + size, y); c.arc(x, y, size, 0, 2 * Math.PI);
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

/** Long flyaway bristles and spatters at the scale of a whole screen. */
export function finisher(c: Ctx, length: number, width: number) {
  const alpha = c.globalAlpha;
  streak(c, length, width * 0.69, P.ink, 401);
  c.save(); c.translate(0, width * 0.38);
  streak(c, length * 0.92, width * 0.41, P.scarfRed, 835); c.restore();
  for (let i = 0; i < 85; i++) {
    const j = i * 11;
    const t = n(j) * 0.68;
    const sign = i % 3 === 0 ? 1 : -1;
    const offset = sign * (0.5 + n(j + 2) * 0.49) - 0.07;
    c.globalAlpha = alpha * (0.23 + n(j + 3) * 0.77);
    c.fillStyle = i % 13 === 0 ? P.paper : sign < 0 ? P.ink : P.scarfRed;
    const d = Math.min(1 - t, 0.05 + n(j + 1) * 0.47);
    const weight = 0.006 + n(j + 4) ** 3 * 0.08;
    c.beginPath();
    for (let side = -1; side <= 1; side += 2) {
      for (let k = 0; k <= 26; k++) {
        const s = (side === 1 ? k : 26 - k) / 26, x = t + d * s;
        const y = (1.2 - x) * (offset + (n(j + 5) - 0.5) * s + (n(j + k + 6) - 0.5) * 0.029);
        c.lineTo(x * length, (y + side * weight * Math.sin(Math.PI * s)) * width);
      }
    }
    c.fill();
    const y = (1.29 - t) * offset * width;
    c.beginPath();
    for (let k = 0; k < 4; k++) {
      const a = t * length + n(j + 5 + k) * 34, b = y + width * (n(j + 8 + k) - 0.5) * 1.52;
      const r = width * (0.008 + n(j + k) ** 4 * 0.058);
      c.moveTo(a + r, b); c.arc(a, b, r, 0, 2 * Math.PI);
    }
    c.fill();
  }
  c.globalAlpha = alpha;
  c.translate(0, width * 0.21); c.rotate(-0.019);
  streak(c, length * 0.98, width * 0.043, P.paper, 72);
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

/** Two converging slashes, with a paper key line so the warning survives a dark forest. */
export function portalFlick(c: Ctx, x: number, y: number, angle: number, progress: number, scale: number, spectral = false) {
  c.save(); c.translate(x, y); c.rotate(angle);
  const pulse = scale * (0.87 + 0.2 * progress + 0.07 * Math.sin(progress * 13));
  c.scale(pulse, pulse);
  for (let side = -1; side <= 1; side += 2) {
    c.save(); c.rotate(side * 0.52); c.translate(-57, 0);
    streak(c, 62, 17, P.paper, 57); streak(c, 59, 13, P.ink, 79);
    c.translate(9, 0); streak(c, 49, 5.5, spectral ? '#69dafa' : P.scarfRed, 16); c.restore();
  }
  glint(c, -9, 0, 10, spectral ? '#69dafa' : P.enemyRed);
  c.restore();
}

/** A cut out of frame that he could still run into: its own wedge, pointing to where it lies — a solid fan, not the
 *  hunter's chevron. Amber while its aim can move, red once committed (the outline's own colours). */
export function cutFlick(c: Ctx, x: number, y: number, angle: number, scale: number, committed: boolean) {
  c.save(); c.translate(x, y); c.rotate(angle); c.scale(scale, scale);
  c.beginPath(); c.moveTo(-22, 0); c.arc(-22, 0, 44, -Math.PI / 3, Math.PI / 3); c.closePath();
  c.lineJoin = 'round';
  c.globalAlpha = 1; c.strokeStyle = P.paper; c.lineWidth = 11; c.stroke();
  c.strokeStyle = P.ink; c.lineWidth = 7; c.stroke();
  c.fillStyle = committed ? P.scarfRed : P.gold; c.fill();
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
