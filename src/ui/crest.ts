import { PALETTE as P } from '../core/palette';
import { crescent, streak } from '../render/vfx/brush';

type Ctx = CanvasRenderingContext2D;
export const dye = ['#efac65', '#ff6336', '#83dcff', '#f6ce6f'];

// Four family marks, repeated on the powers taken from the first three bosses.
// Pure silhouettes keep the same cuts legible on a small cooldown dial.
export function crest(c: Ctx, i: number, x: number, y: number, r: number, color: string) {
  c.save(); c.translate(x, y); c.scale(r / 20, r / 20); c.fillStyle = color;
  if (i === 0) {
    for (let j = 0; j < 3; j++) {
      c.beginPath(); c.moveTo(-22 + j * 3, 0); c.lineTo(15 - j * j, -16 + j * 11);
      c.lineTo(19 - j * j, -11 + j * 11); c.quadraticCurveTo(8, j * 6 - 5, -22 + j * 3, 0); c.fill();
    }
  } else if (i === 1) {
    c.beginPath(); c.moveTo(-6, 17); c.bezierCurveTo(-23, 11, -10, 1, -15, -9);
    c.quadraticCurveTo(-9, -8, -8, -1); c.bezierCurveTo(-8, -10, 4, -11, 2, -22);
    c.quadraticCurveTo(12, -13, 8, -3); c.lineTo(15, -10); c.quadraticCurveTo(18, 12, 3, 18);
    c.bezierCurveTo(7, 12, 2, 7, 4, 1); c.quadraticCurveTo(-6, 6, -6, 17); c.fill();
  } else if (i === 2) {
    c.beginPath(); c.arc(-1, 0, 17, 1.05, 5.01); c.bezierCurveTo(-8, -7, -7, 10, 8, 15); c.fill();
    c.beginPath(); c.moveTo(20, -17); c.lineTo(10, 4); c.lineTo(-10, 24); c.lineTo(2, 2); c.fill();
  } else {
    c.beginPath(); c.arc(0, 0, 5, 0, 7); c.fill();
    for (let j = 0; j < 8; j++) {
      c.rotate(Math.PI / 4); c.beginPath(); c.moveTo(-2, 7); c.quadraticCurveTo(-9, 17, 0, 20);
      c.quadraticCurveTo(9, 17, 2, 7); c.fill();
    }
  }
  c.restore();
}

/** Wet ink eddies on either side of a rice-paper cutout, no panel edges. */
export function seal(c: Ctx, i: number, x: number, y: number, scale: number, ready = 1, usable = false) {
  c.save(); c.translate(x, y); c.scale(scale, scale);
  c.fillStyle = P.ink; c.beginPath(); c.arc(0, 0, 19, 0, Math.PI * 2); c.fill();
  crescent(c, 22, -1.12, 6.1, 4.6, P.ink, 54 + i);
  if (ready > 0) crescent(c, 19.7, -1.57, 6.22 * ready, 2.6, dye[i], 30 + i);
  if (ready < 1 && !usable) c.globalAlpha *= 0.36;
  crest(c, i, 0, 0, 13.5, dye[i]); c.restore();
}

// A single enso sunrise and the last torii of the climb, printed behind the result.
export function summit(c: Ctx, x: number, y: number, scale: number, won: boolean) {
  c.save(); c.translate(x, y); c.scale(scale, scale);
  const sun = won ? P.scarfRed : P.washDeep;
  c.globalAlpha = 0.87; c.fillStyle = sun;
  c.beginPath(); c.arc(0, -8, 61, 0, 7); c.fill();
  crescent(c, 77, -2.8, 5.72, 12, sun, 302);
  for (let i = 0; i < 4; i++) {
    c.save(); c.globalAlpha = 0.85; c.translate(-165 + 23 * i, 2 + i * 12);
    streak(c, 218 + (i % 2) * 90, 6 + i, P.paper, 26 + i); c.restore();
  }
  for (let side = -1; side <= 1; side += 2) {
    c.save(); c.scale(side, 1); c.globalAlpha = 0.83; c.fillStyle = P.ink;
    c.beginPath(); c.moveTo(0, 29); c.lineTo(39, 32); c.lineTo(80, 51); c.lineTo(132, 67); c.lineTo(-1, 66); c.fill();
    for (let i = 0; i < 4; i++) { c.translate(-2, 6); streak(c, 127 + i * 17, 11, P.ink, 535 + i); }
    c.restore();
  }
  c.globalAlpha = 1; c.fillStyle = P.ink;
  for (let side = -1; side <= 1; side += 2) {
    c.save(); c.scale(side, 1); c.beginPath(); c.moveTo(21, -17); c.lineTo(26, -17); c.lineTo(30, 37); c.lineTo(23, 37); c.fill(); c.restore();
  }
  c.fillRect(-34, -9, 68, 3); c.fillRect(-2, -19, 4, 12);
  c.beginPath(); c.moveTo(-44, -25); c.quadraticCurveTo(0, -16, 44, -25); c.lineTo(37, -17);
  c.quadraticCurveTo(0, -11, -38, -17); c.fill(); c.restore();
}
