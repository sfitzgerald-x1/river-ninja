import type { CharacterView } from '../../core/contract';
import { clamp, lerp } from '../../core/math';
import { PALETTE as P } from '../../core/palette';
import { shape, grad, dot, ribbon, pigment, type Ctx, type Point } from './brush';

const black = '#100e10',
  ochre = '#663203',
  gleam = '#fff192';
const { sin, cos } = Math;

export function bossPose(v: CharacterView) {
  const t = v.animTime,
    p = clamp(v.animProgress, 0, 1);
  const walk = v.anim === 'walk' ? t * 5 : 0,
    step = sin(walk);
  let x = 0,
    y = -57 + sin(t * 2.7) * 1.25 + Math.abs(step) * 3;
  let tilt = 0,
    angle = 0.28 + step * 0.09,
    hand: Point = [43, 28];
  const strike = Math.min(1, p * 2.1);
  switch (v.anim) {
    case 'windup':
      x = -9 * p;
      y += 7 * p;
      angle -= 1.65 * p;
      hand = [43 + 9 * p, 28 - 48 * p];
      tilt = -0.19 * p;
      break;
    case 'attack':
      x = 11 * strike;
      y += 7 * strike;
      hand = [35 + 20 * strike, 3 + 14 * strike];
      angle = lerp(-1.65, 0.24, strike);
      tilt = 0.11;
      break;
    case 'sweep':
      x = 12 * strike;
      y += 7 * strike;
      hand = [35 + 22 * strike, 20 - 6 * strike];
      angle = lerp(0.4, -0.21, strike);
      tilt = 0.1;
      break;
    case 'slam':
      x = -5 + 18 * strike;
      y += 9 * strike;
      tilt = -0.16 + 0.33 * strike;
      hand = [52 - 10 * strike, -20 + 39 * strike];
      angle = lerp(-1.37, 0.22, strike);
      break;
    case 'thrust':
      x = 18 * strike;
      y += 4;
      hand = [22 + 42 * strike, 6];
      angle = -0.06;
      break;
    case 'recover':
      y += 7 * (1 - p);
      tilt = 0.17 * (1 - p);
      hand = [42, 20 + 4 * p];
      angle = 0.2 + 0.08 * p;
      break;
    case 'stagger':
    case 'hurt':
      x = -8 + cos(t * 32) * 2;
      tilt = -0.17;
      angle = 0.52;
      y += 4;
      break;
    case 'assassinated':
    case 'dead':
      y = -37;
      tilt = 0.72;
      angle = -0.66;
      hand = [35, 7];
      break;
  }
  const neck: Point = [x + 12 * sin(tilt), y - 12 * cos(tilt)];
  return { x, y, step, tilt, angle, hand, neck };
}
type BossPose = ReturnType<typeof bossPose>;

function gold(c: Ctx, span: number) {
  return grad(c, -span, 2, span, -3, ochre, P.gold, '#fff082', '#c58009', '#fcd54a', '#985909');
}
function plate(c: Ctx, path: string, span: number) {
  shape(c, path, gold(c, span), black, 1.4);
  shape(c, path, pigment(c));
}
function lacing(c: Ctx, x: number, y: number, span: number) {
  ribbon(
    c,
    [
      [x - span, y + 2],
      [x, y - 2],
      [x + span, y + 2],
    ],
    [0.7, 0.85, 0.7],
    black,
  );
  for (let i = -1; i <= 1; i++) {
    const u = x + i * span * 0.68,
      w = y - 0.6 + i * i * 1.5;
    dot(c, u, w, 1.44, black, 2.06, -0.32);
    dot(c, u - 0.38, w - 0.36, 0.34, '#655334', 1, -0.31);
  }
}
function foot(c: Ctx, x: number, lift: number, hip: Point) {
  ribbon(c, [hip, [x, -19 + lift], [x, -6 + lift]], [13, 15, 8], black);
  c.translate(x, lift);
  shape(c, 'M-15 -23 Q0 -39 13 -19 L10 -14 Q-.5 -31 -15 -18Z', '#2f2a2a');
  plate(c, 'M-9 -16 Q0 -22 8 -15 L6 -5 L-5 -5Z', 9);
  plate(c, 'M-7 -1 Q-10 -10 -1 -10 Q11 -10 15 -1Z', 12);
  shape(c, 'M1 -10 Q7 -9 8 -1 L6 -1 Q6 -8 1 -10 M-10 -2 H16 V0 H-10Z', black);
}
function shoulder(c: Ctx) {
  c.rotate(0.43);
  plate(c, 'M-17 -9 Q4 -24 18 -10 L20 6 Q5 -1 -13 8Z', 17);
  shape(c, 'M-13 7 Q1 -3 20 5 Q3 1 -13 8Z', gleam);
  plate(c, 'M-22 -11 Q-4 -33 15 -19 L20 -2 Q5 -9 -16 2Z', 20);
  lacing(c, -1, -11, 15);
  shape(c, 'M-16 1 Q1 -11 20 -3 Q4 -8 -16 2Z', gleam);
}
function gauntlet(c: Ctx, fist: Point) {
  c.translate(...fist);
  plate(c, 'M-15 -3 Q-15 -15 -3 -13 Q9 -12 9 -3 L8 7 Q-9 15 -15 -3Z', 14);
  shape(c, 'M-9 -7 Q2 -12 8 4 Q3 -9 -9 -7', black);
  c.rotate(0.49);
  for (let i = 0; i < 3; i++) {
    c.translate(0, i ? 5 : -5);
    plate(c, 'M-3 -3 H8 L9 2 H-3Z', 9);
  }
}
function katana(c: Ctx, angle: number, hand: Point) {
  c.save();
  c.translate(...hand);
  c.rotate(angle);
  shape(c, 'M-16 -2 H9 V2 H-16Z', black, ochre);
  for (let i = -14; i < 7; i += 4) dot(c, i, 0, 1.1, P.goldDark, 2, 0.52);
  shape(c, 'M7 -2 Q42 -2 65 -5 Q59 4 8 3Z', grad(c, 8, -2, 8, 3, ochre, '#ecac19', gleam), black, 1.1);
  shape(c, 'M10 2 Q45 1 64 -4 Q57 3 10 3Z', gleam);
  dot(c, 7, 0, 3.5, black, 8);
  dot(c, 8, 0, 2.3, P.gold, 7);
  dot(c, 9, 0, 1, ochre, 5.5);
  c.restore();
}
function helmet(c: Ctx, dead: boolean) {
  c.translate(6, -15);
  shape(c, 'M-22 -2 Q-17 -22 7 -14 Q24 -14 16 6 Q9 14 -12 12Z', black);
  if (!dead) shape(c, 'M5 -3 L15 2 Q9 3 5 -3', P.eyeWhite);
  plate(c, 'M-25 -2 C-24 -30 15 -30 19 -7 L9 -3 L-1 -6 L-4 3Z', 22);
  shape(
    c,
    'M-19 -4 Q-15 -21 0 -22 Q-11 -19 -16 -4 M-9 -7 Q-7 -22 0 -22 L-6 -7 M12 -6 Q10 -20 0 -22 Q13 -19 15 -7',
    black,
  );
  plate(c, 'M-24 -14 Q-13 -14 -1 -6 L-3 3 Q-15 -4 -27 -3Z', 24);
  c.save();
  c.translate(-14, -8);
  c.rotate(0.35);
  lacing(c, 0, 0, 10);
  c.restore();
  // One broad hammered crescent, asymmetric raised tips and a central boss.
  plate(c, 'M-13 -40 C-43 -46 -38 -20 6 -14 C28 -13 36 -29 15 -38 C56 -22 40 -4 6 -8 C-41 -10 -59 -53 -13 -40Z', 37);
  shape(c, 'M-33 -36 C-41 -16 25 5 34 -20 C26 2 -35 -18 -33 -36 M-34 -38 Q-29 -44 -17 -41 Q-29 -43 -34 -38', gleam);
  plate(c, 'M3 -14 L10 -13 L10 -7 L6 -5 L3 -7Z', 9);
}

export function drawShogun(c: Ctx, v: CharacterView, q: BossPose) {
  const { x, y, step, tilt, hand, angle } = q;
  for (const side of [-1, 1]) {
    c.save();
    c.scale(side, 1);
    foot(c, 34 + step * 9, v.anim === 'walk' ? Math.min(0, side * cos(v.animTime * 5) * 6) : 0, [side * x + 7, y + 22]);
    c.restore();
  }
  c.translate(x, y);
  c.rotate(tilt);
  if (v.anim === 'dead' || v.anim === 'assassinated') c.scale(1, 0.65);
  ribbon(c, [[21, -4], [35, 6], hand], [15, 12, 8], black);
  ribbon(c, [[31, 5], [(35 + hand[0]) / 2, (6 + hand[1]) / 2], hand], [6, 8, 6], gold(c, 52));
  c.save();
  c.translate(28, -2);
  shoulder(c);
  c.restore();
  katana(c, angle, hand);
  c.save();
  c.translate(...hand);
  c.scale(0.78, 0.78);
  gauntlet(c, [0, 0]);
  c.restore();
  shape(c, 'M-27 -13 Q0 -23 26 -9 L18 24 H-18Z', black);
  shape(c, 'M12 -8 Q22 6 27 -4 Q21 11 12 -8 M17 12 Q24 6 27 8 Q22 8 17 17Z', '#393538');
  plate(c, 'M-20 -7 Q0 -11 21 -3 L16 21 Q0 25 -16 20Z', 23);
  shape(c, 'M-14 7 Q-4 2 16 6 Q-4 4 -14 7 M-9 14 L10 13 Q4 15 -9 14', gleam);
  for (const i of [5, 13])
    ribbon(
      c,
      [
        [-18, i],
        [0, i - 4],
        [18, i + 1],
      ],
      [1, 0.66, 1],
      ochre,
    );
  for (const side of [-1, 1]) {
    c.save();
    c.scale(side, 1);
    dot(c, 14, -2, 4.5, gold(c, 18), 4);
    dot(c, 14, -2, 2, black);
    shape(c, 'M13 -2 L15 -2 L15 6 Q19 10 18 14 H10 Q9 10 13 6Z', black);
    c.translate(22, 27);
    c.rotate(-0.39);
    plate(c, 'M-12 -5 Q0 -13 13 -5 L17 7 Q1 1 -13 11Z', 14);
    lacing(c, 0, -2, 12);
    c.restore();
  }
  plate(c, 'M-9 20 L10 20 L15 45 Q-1 42 -13 45Z', 14);
  lacing(c, 0, 27, 11);
  lacing(c, 0, 35, 12);
  shape(c, 'M-15 19 Q1 22 17 18 L15 23 Q-6 27 -15 22Z', black);
  ribbon(
    c,
    [
      [-23, -4],
      [-37, 7],
      [-31, 19],
    ],
    [14, 15, 10],
    black,
  );
  c.save();
  c.translate(-31, -1);
  c.scale(-1, 1);
  shoulder(c);
  c.restore();
  c.save();
  c.translate(-31, 19);
  c.scale(1.2, 1.2);
  gauntlet(c, [0, 0]);
  c.restore();
  c.save();
  helmet(c, v.hp <= 0 || v.anim === 'assassinated' || v.anim === 'dead');
  c.restore();
  shape(c, 'M-22 -17 Q1 -6 20 -10 Q18 -4 8 -1 Q1 1 -22 -12Z', black);
  shape(c, 'M-23 -17 Q3 -5 17 -9 Q8 -2 -23 -17 M-12 -8 Q4 -2 18 -9 Q11 1 -12 -8', '#393538');
}
