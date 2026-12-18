import { Rng, clamp } from '../../core/math';
import { PALETTE as P } from '../../core/palette';
import type { CharacterView } from '../../core/contract';
import { streak } from '../../render/vfx/brush';

type Ctx = CanvasRenderingContext2D;
const tau = Math.PI * 2;

/** A stationary rehearsal stage, painted once on resize. Not the game world renderer. */
export function paintStudy(w: number, h: number, floorY: number) {
  const sheet = document.createElement('canvas');
  sheet.width = w; sheet.height = h;
  const c = sheet.getContext('2d')!;
  const rand = new Rng(72);
  const noise = Float32Array.from({ length: 256 * 256 }, () => rand.range(-1, 1));
  function cloud(x: number, y: number) {
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const i = (x0 + y0 * 256) & 65535;
    const u = x - x0, v = y - y0;
    return (noise[i] * (1 - u) + noise[(i + 1) & 65535] * u) * (1 - v)
      + (noise[(i + 256) & 65535] * (1 - u) + noise[(i + 257) & 65535] * u) * v;
  }
  const img = c.createImageData(w, h);
  const horizon = floorY / h - 0.09;
  for (let i = 0; i < w; i++) {
    const x = i / w;
    const hill = 0.044 * cloud(x * 11, 5) + 0.019 * cloud(x * 31, 13) + 0.006 * cloud(x * 79, 18);
    const back = horizon - 0.16 - 0.53 * Math.abs(0.5 - x) + hill;
    const middle = horizon - 0.011 - 0.73 * Math.abs(0.55 - x) - hill * 1.58;
    const front = horizon + 0.25 - 1.18 * Math.abs(0.48 - x) + hill * 2;
    for (let j = 0; j < h; j++) {
      const y = j / h;
      const f = rand.next() - 0.5;
      const m = cloud(i * 0.03, j * 0.03) + cloud(i * 0.115, j * 0.115) * 0.63 + cloud(i * 0.43, j * 0.43) * 0.36;
      const edge = y + (m * 0.48 + f * 0.3) * 0.012;
      let opacity = edge > front ? 0.71 : edge > middle ? 0.43 : edge > back ? 0.18 : 0;
      const d = edge - (edge > front ? front : edge > middle ? middle : back);
      const wash = 0.78 + 0.24 * m + 0.27 * cloud(i / 95, j / 95) + (d < 0.004 ? 0.27 : 0);
      opacity *= wash * clamp((horizon - edge) * 5 + m * 0.12, 0, 1) * (0.82 - 0.16 * Math.sin(7 * d));
      if (y > horizon) opacity += (0.26 + 0.15 * cloud(i * 0.007, j * 0.36) + m * 0.05) * Math.min(1, (y - horizon) * 13);
      const grain = m * 2.55 + f * 11;
      const sun = Math.hypot((i - 0.354 * w) / h, y - 0.236) + (m + f) * 0.0019;
      const red = sun < 0.061 ? clamp(0.8 + m * 0.08 - (y - 0.2) * 5, 0, 1) : 0;
      const k = (j * w + i) * 4;
      img.data[k] = 250 + grain - opacity * 194;
      img.data[k + 1] = 246 + grain - opacity * 152 - red * 139;
      img.data[k + 2] = 237 + grain - opacity * 97 - red * 203;
      img.data[k + 3] = 255;
    }
  }
  c.putImageData(img, 0, 0);
  c.fillStyle = P.washDeep;
  for (let i = 0; i < 8; i++) {
    const x = w * (0.13 + i * 0.022), y = h * (0.33 - i * 0.008 + rand.range(-0.045, 0.045));
    const d = rand.range(3, 10) * h / 720;
    c.beginPath(); c.moveTo(x - d, y - d * 0.54); c.quadraticCurveTo(x, y - d * 0.24, x, y);
    c.quadraticCurveTo(x + d * 0.3, y - d * 0.6, x + d, y - d * 0.69);
    c.lineTo(x, y + d * 0.22); c.fill();
  }
  c.translate(0, floorY); c.scale(w / 1280, h / 720);
  for (let i = 0; i < 390; i++) {
    c.globalAlpha = rand.range(0.16, 0.81);
    c.fillStyle = i % 6 ? P.eyeWhite : P.wash;
    c.beginPath(); c.ellipse(rand.range(0, 1280), rand.range(-55, 290), rand.range(8, 122), rand.range(0.36, 1.6), 0, 0, tau); c.fill();
  }
  // A broken bank of ink and reeds, with watery negative space for the boss bar.
  for (let i = 0; i < 60; i++) {
    c.save(); c.translate(rand.range(-600, 950), rand.range(5, 35));
    c.globalAlpha = rand.range(0.09, 0.44);
    streak(c, rand.range(270, 1060), rand.range(2, 17), i % 3 ? P.washDeep : P.ink, i * 13); c.restore();
  }
  for (let i = 0; i < 1280; i++) {
    const x = rand.range(0, 1280), edge = Math.abs(x - 640) / 640;
    const height = edge ** 8 * 37;
    c.globalAlpha = rand.range(0.2, 0.93); c.fillStyle = P.ink;
    c.beginPath(); c.ellipse(x, 6 + rand.range(-3, 3), rand.range(2, 18), rand.range(1, 6 + height), rand.range(-0.06, 0.06), 0, tau); c.fill();
    if (edge < 0.71) continue;
    const y = rand.range(2, 18), dx = rand.range(-63, 63), dy = rand.range(2, 22 + height * 3);
    c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + dx * 0.11, y - dy * 0.83, x + dx, y - dy);
    c.quadraticCurveTo(x + dx * 0.21 + 4, y - dy * 0.79, x + 3, y); c.fill();
  }
  return sheet;
}

// Ink cutouts for scale and contrast. The integrated game uses the character renderer.
const legs = new Path2D('M-7 -20Q-12 -11 -21 -3L-29 1L-16 0L-4 -7L1 -13L9 -10L8 -2L6 0L20 0L14 -3L17 -14L6 -21Z');
const jacket = new Path2D('M-13 -14Q-10 -17 -9 -24L-21 -19Q-28 -17 -24 -22L-10 -32Q-1 -38 8 -30L13 -24L22 -28Q26 -33 27 -27L15 -18L6 -22L8 -14Q-4 -18 -13 -14Z');
const hood = new Path2D('M-9 -36Q-16 -46 -3 -47C11 -57 22 -44 16 -36Q12 -28 4 -30Q-4 -31 -5 -39Z');
const visor = new Path2D('M-1 -32Q1 -40 17 -42Q18 -35 11 -31L4 -30Z');
const eye = new Path2D('M6 -39Q10 -36 15 -36Q9 -32 6 -39Z');

export function dummy(c: Ctx, v: CharacterView, time: number) {
  const player = v.kind === 'player', gold = v.kind === 'shogun';
  const ink = player ? '#101012' : gold ? P.goldDark : P.enemyRed;
  c.save(); c.translate(v.pos.x, v.pos.y);
  c.scale(v.facing, 1);
  if (gold) c.scale(1.7, 1.7);
  if (v.hidden) c.globalAlpha = 0.55;
  if (v.anim === 'dodge') c.transform(1, 0, -0.4, 0.62, 0, 0);
  if (v.anim === 'swipe' || v.anim === 'chargeSpin') c.transform(1, 0, -0.24, 0.88, 0, 0);
  c.fillStyle = player || gold ? P.ink : P.enemyRedDark; c.fill(legs);
  c.translate(0, Math.sin(time * 3 + v.id) * 0.84);
  c.fillStyle = ink; c.fill(jacket); c.fill(hood);
  c.fillStyle = player || gold ? '#060607' : P.enemyRedDark; c.fill(visor);
  c.fillStyle = P.eyeWhite; c.fill(eye);
  const wind = Math.sin(time * 4 + v.id) * 4;
  c.fillStyle = player ? P.scarfRed : P.ink;
  c.beginPath(); c.moveTo(10, -31);
  c.bezierCurveTo(-14, -26, -9, -45 + wind, -33, -39);
  c.bezierCurveTo(-49, -35, -51, -49 - wind, -73, -39 - wind);
  c.bezierCurveTo(-56, -54 - wind, -47, -44, -34, -44);
  c.bezierCurveTo(-9, -52 + wind, -10, -32, 10, -31); c.fill();
  c.save(); c.translate(-78, -38 - wind); c.rotate(-0.13); streak(c, 34, 2.9, c.fillStyle, 109); c.restore();
  if (gold) {
    c.fillStyle = P.gold; c.beginPath(); c.moveTo(-12, -60); c.quadraticCurveTo(4, -32, 25, -60);
    c.bezierCurveTo(17, -35, -7, -35, -12, -60); c.fill();
    c.fillRect(-9, -22, 18, 3);
  }
  if (v.hitFlash) { c.globalAlpha = v.hitFlash; c.fillStyle = P.eyeWhite; c.fill(jacket); c.fill(hood); }
  c.restore();
}
