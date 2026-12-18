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
      if (y > horizon) {
        const reflection = 0.24 + 0.13 * cloud(i * 0.007, j * 0.36) + m * 0.04;
        opacity += reflection * Math.min(1, (y - horizon) * 13) * (1 - (y - horizon) * 1.22);
      }
      const grain = m * 2.55 + f * 11;
      const sun = Math.hypot((i - 0.301 * w) / h, y - 0.219) + (m + f) * 0.0019;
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
    const x = w * (0.13 + i * 0.018), y = h * (0.26 - i * 0.005 + rand.range(-0.041, 0.041));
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

/** The water breaks a reflection into trembling horizontal slivers. */
export function reflection(c: Ctx, v: CharacterView, time: number) {
  c.save(); c.translate(v.pos.x, 15 - v.pos.y * 0.47);
  c.fillStyle = v.kind === 'player' ? P.ink : v.kind === 'ninja' ? P.enemyRedDark : P.goldDark;
  const scale = v.kind === 'shogun' ? 1.56 : 1;
  for (let i = 0; i < 30; i++) {
    const y = i * scale, d = Math.sin(i * 31.12), x = Math.sin(i * 5.1 + time * 2.1) * 8;
    c.globalAlpha = (0.14 + d * 0.066) * (1 - i / 31);
    c.beginPath(); c.ellipse(x, y, (15 + 10 * d) * scale, 0.92, 0, 0, tau); c.fill();
  }
  c.restore();
}

// Ink cutouts for scale and contrast. The integrated game uses the character renderer.
const legs = new Path2D('M-7 -20Q-13 -11 -22 -4Q-22 -6 -30 2L-20 0Q-13 -3 -8 -6Q-11 -3 -14 -2Q-6 -4 1 -13L11 -11Q6 -7 8 1L20 0Q17 -3 13 -3Q15 -7 18 -11Q20 -16 6 -21Z');
const jacket = new Path2D('M-14 -13Q-10 -17 -9 -24Q-16 -23 -20 -19C-28 -14 -29 -23 -23 -22L-14 -30Q-8 -35 8 -30L14 -23L20 -26C21 -33 30 -28 25 -24Q18 -19 12 -18L6 -23Q4 -19 8 -15Q-5 -17 -14 -13Z');
const hood = new Path2D('M-10 -37Q-8 -42 -4 -43L-14 -42Q-9 -51 0 -50C10 -54 19 -48 17 -39Q14 -29 5 -30Q-4 -29 -8 -40Z');
const fold = new Path2D('M-11 -43Q4 -55 15 -46Q10 -48 1 -45L8 -48Q-3 -45 -6 -42ZM-10 -19L0 -28L-6 -20L-3 -21L-9 -17ZM-6 -31Q-13 -30 -18 -25L-5 -30Z');
const visor = new Path2D('M-1 -32Q1 -40 17 -42Q18 -35 11 -31L4 -30Z');
const eye = new Path2D('M6 -39Q10 -36 15 -36Q9 -32 6 -39Z');

export function dummy(c: Ctx, v: CharacterView, time: number) {
  const player = v.kind === 'player', gold = v.kind === 'shogun';
  const ink = player ? '#101012' : gold ? P.goldDark : P.enemyRed;
  c.save(); c.translate(v.pos.x, v.pos.y);
  c.scale(v.facing, 1);
  if (gold) c.scale(1.53, 1.53);
  if (v.hidden) c.globalAlpha = 0.55;
  if (v.anim === 'dodge') c.transform(1, 0, -0.4, 0.62, 0, 0);
  if (v.anim === 'swipe' || v.anim === 'chargeSpin') c.transform(1, 0, -0.24, 0.88, 0, 0);
  c.fillStyle = player || gold ? P.ink : P.enemyRedDark; c.fill(legs);
  c.translate(0, Math.sin(time * 3 + v.id) * 0.84);
  c.fillStyle = ink; c.fill(jacket); c.fill(hood);
  c.fillStyle = player ? '#303036' : gold ? '#f4cb51' : '#ee3825'; c.fill(fold);
  c.save(); c.translate(-22, -42); c.rotate(-0.37); streak(c, 23, 1.9, ink, 32); c.restore();
  c.fillStyle = ink;
  for (let i = 0; i < 14; i++) {
    c.beginPath(); c.arc(-11 - i * 1.5, -26 - 7 * Math.sin(4.9 * i), 0.12 + (i % 5) * 0.11, 0, tau); c.fill();
  }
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
  c.fillStyle = player ? P.enemyRedDark : '#030307';
  c.beginPath(); c.moveTo(9, -31); c.bezierCurveTo(-14, -25, -9, -45 + wind, -33, -39);
  c.bezierCurveTo(-12, -50 + wind, -13, -26, 9, -31); c.fill();
  if (gold) {
    c.fillStyle = P.gold; c.beginPath(); c.moveTo(-12, -60); c.quadraticCurveTo(4, -32, 25, -60);
    c.bezierCurveTo(17, -35, -7, -35, -12, -60); c.fill();
    c.fillRect(-9, -22, 18, 3);
  }
  if (v.hitFlash) { c.globalAlpha = v.hitFlash; c.fillStyle = P.eyeWhite; c.fill(jacket); c.fill(hood); }
  c.restore();
}
