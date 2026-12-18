import type { CharacterView } from '../../core/contract';
import { clamp } from '../../core/math';
import { PALETTE as P } from '../../core/palette';
import { dot, grad, pigment, ribbon, shape, type Ctx, type Point } from './brush';
import type { Limb, Pose } from './pose';

const lampblack = {
  shade: '#060607',
  mid: '#101012',
  light: '#262629',
  dry: '#464649',
  cloth: P.scarfRed,
  fold: '#7a0a07',
  sheen: '#ff4226',
};
const vermilion = {
  shade: '#530406',
  mid: '#9d0a0b',
  light: P.enemyRed,
  dry: '#ff3626',
  cloth: '#161517',
  fold: '#050506',
  sheen: '#454447',
};
type Inks = typeof lampblack | typeof vermilion;

const hood =
  'M-8 -2 C-13 -5 -11 -10 -6.3 -15.1 Q-9.5 -15.6 -13 -13 C-6 -19 5 -21 11 -10 Q11.8 -8 10 -6 L5 -1 Q-1 1 -8 -2Z';
const face = 'M-1.8 -2.2 C-.3 -6 9.9 -11.4 11.15 -9 C11.3 -6.9 8.8 -2.9 6 -.95 Q2 .8 -1.8 -2.2';
const eye = 'M3.1 -5.8 Q5 -4.8 7.5 -3.65 Q5.15 -2.87 3.1 -5.8';
function drawHood(c: Ctx, ink: Inks, dead: boolean) {
  const red = ink === vermilion;
  shape(c, hood, grad(c, -7, -3, 5, -16, ink.shade, ink.mid, ink.light));
  // Broken highlights following the loaded brush round the dome.
  shape(
    c,
    'M-12.8 -13 Q-5 -19.6 2 -17.2 Q-6 -17.2 -12.8 -13 M-10 -6 Q-8 -14 4 -16.4 Q-5 -13 -8 -8 L-6 -11Z',
    ink.light,
  );
  shape(c, 'M-10 -14 Q-6 -16 -2 -16 L-8 -13 Q-6 -15 -10 -14', ink.mid);
  shape(
    c,
    'M-7 -12 Q5 -24 11 -9 L8 -8 L7 -9 L6 -8.5 L7 -10 Q3 -9 0 -6 L3 -10 L2 -9.8 L3.5 -11.3 L1 -11 L2 -12 Q-.1 -11 -.9 -11.2 L0 -12 Q-3 -12 -7 -9 L-4 -12Z',
    grad(c, -5, -11, 10, -12, ink.mid, ink.light, ink.dry),
  );
  shape(c, 'M-6 -14 C-1 -20 8 -17 10.9 -10 Q4 -19 -6 -14 M-10 -5 L-9 -9 L-9.4 -6Z', '#ffefd544');
  shape(c, 'M-13.6 -13 Q-10 -16 -5 -17.3 Q-10 -15 -13.6 -13 M-10.5 -10 Q-9 -12 -7 -13 Q-9 -10 -10.5 -8Z', ink.mid);
  shape(c, hood, pigment(c));
  shape(c, 'M-11.8 -13.5 Q-.8 -22 7 -14.8 Q1 -20.5 -11.8 -13.5 M-11 -6 Q-10 -10 -7 -12 Q-9.8 -9 -11 -6Z', '#ffecd970');
  shape(c, face, grad(c, 7, -9, 5, 0, '#080607', red ? '#490405' : '#060607', red ? '#aa0908' : '#101010'));
  shape(c, 'M-2.6 -2.3 Q.3 -7.9 9.8 -9.8 Q1 -7 -1.7 -1.7 L-.9 -4Z', ink.dry);
  if (!dead) {
    if (red) {
      c.shadowBlur = 5;
      c.shadowColor = '#ff5129';
    }
    shape(c, eye, P.eyeWhite);
    if (red) c.shadowBlur = 0;
  }
}

function limb(c: Ctx, start: Point, [x, y, ex, ey, toe]: Limb, ink: Inks, leg: boolean, near: boolean) {
  const a = Math.atan2(ey - y, ex - x),
    b = Math.atan2(y - start[1], x - start[0]);
  const r = leg ? 3.1 : 1.85;
  const pts: Point[] = [
    start,
    [(x + start[0]) * 0.5, (y + start[1]) * 0.5],
    [x - Math.cos(b) * 1.5, y - Math.sin(b) * 1.5],
    [x, y],
    [x + Math.cos(a) * 1.5, y + Math.sin(a) * 1.5],
    [(x + ex) * 0.5, (y + ey) * 0.5],
    [ex, ey],
  ];
  const w = [r, r * 1.08, r * 0.83, r * 0.9, r * 0.78, r * 0.64, r * 0.52];
  ribbon(c, pts, w, grad(c, ...start, ex, ey, ink.shade, near ? ink.mid : ink.shade, ink.mid));
  ribbon(c, pts, [0, r * 0.4, r * 0.24, r * 0.28, r * 0.19, r * 0.23, 0], near ? ink.light : ink.mid, -r * 0.4);
  dot(c, x, y, r * 0.79, near ? ink.mid : ink.shade);
  ribbon(c, pts, [0, r * 0.09, 0, r * 0.1, 0.03, r * 0.07, 0], near ? ink.dry : ink.light, -r * 0.72);
  ribbon(c, pts, w, pigment(c));
  if (leg) {
    // A split nib curls out from the calf instead of a straight, cut-out edge.
    const dx = Math.cos(a),
      dy = Math.sin(a);
    ribbon(
      c,
      [
        [x, y],
        [x + 3 * dx + 3 * dy, y + 3 * dy - 3 * dx],
        [ex + 2.8 * dy, ey - 2.8 * dx],
      ],
      [1.35, 0.72, 0],
      ink.mid,
    );
    ribbon(c, [start, pts[1], pts[2]], [0.04, 0.27, 0], '#fdf2cf65', -r * 0.96);
  }
  c.save();
  c.translate(ex, ey);
  if (leg) {
    c.rotate(toe ?? 0);
    shape(c, 'M-1.35 -1 Q-2 1.9 .8 1 Q4 -.1 8 -.2 C5.6 -1.1 4 -2 1 -1.6 L0 -2.5Z', ink.mid);
    shape(c, 'M0 .7 Q2 -.55 7 -.48 Q2.5 -1.5 0 .7', ink.light);
  } else {
    dot(c, 0, 0, 1.92, grad(c, -1, -2, 1, 2, near ? ink.light : ink.mid, ink.shade));
    dot(c, -0.55, -1.2, 0.82, ink.dry, 0.21, -0.42);
  }
  c.restore();
}

function blade(c: Ctx, q: Pose, charge: number, v: CharacterView) {
  if (q.blade === undefined) return;
  c.save();
  c.translate(q.nearArm[2], q.nearArm[3]);
  c.rotate(q.blade);
  // Foreshorten the tip as it swings down towards the near plane.
  const dy = 23 * Math.sin(q.blade);
  if (v.grounded && dy > 0) c.scale(Math.min(1, -q.nearArm[3] / dy), 1);
  if (v.height < 40 && dy < 0) c.scale(clamp((v.height + q.nearArm[3] - 3.5) / -dy, 0, 1), 1);
  if (charge > 0) {
    const glow = c.createRadialGradient(12, 0, 0, 12, 0, 15);
    glow.addColorStop(0, `rgba(255,135,44,${charge})`);
    glow.addColorStop(1, '#ff371900');
    dot(c, 12, 0, 15, glow);
    c.shadowBlur = 15 * charge;
    c.shadowColor = '#f52f11';
  }
  shape(c, 'M-5 -1 H2 V-3 H3.5 V3 H2 V1 H-5Z', '#141215');
  shape(c, 'M3 -1.3 Q15 -1 23 -3 Q21 .7 3 1.3Z', charge > 0.68 ? '#ffbc35' : '#43505b', '#121213', 0.42);
  shape(c, 'M3 .2 Q17 -.25 23 -3 Q19 .8 3 1.2Z', '#fff8db');
  c.restore();
}

export function drawNinja(c: Ctx, v: CharacterView, q: Pose) {
  const ink = v.kind === 'player' ? lampblack : vermilion;
  const neck = q.neck,
    hip = q.hip;
  limb(c, neck, q.farArm, ink, false, false);
  limb(c, hip, q.farLeg, ink, true, false);
  const spine: Point[] = [neck, [(neck[0] + hip[0]) * 0.5, (neck[1] + hip[1]) * 0.5], hip];
  ribbon(c, spine, [5, 3.7, 4.6], grad(c, ...neck, ...hip, ink.shade, ink.mid));
  ribbon(c, spine, [1, 1.7, 0], ink.light, 2.1);
  ribbon(c, [spine[1], [hip[0] - 3, hip[1] - 4], [hip[0] - 10, hip[1] + 0.6]], [3.2, 1.7, 0], ink.mid);
  ribbon(c, [spine[1], [hip[0] - 4, hip[1] - 4.5], [hip[0] - 9, hip[1] - 1]], [1, 0.4, 0], ink.light);
  ribbon(c, spine, [5, 3.7, 4.6], pigment(c));
  dot(c, ...hip, 4.2, ink.mid, 3.65);
  limb(c, hip, q.nearLeg, ink, true, true);
  blade(c, q, v.anim === 'chargeWindup' ? v.charge : 0, v);
  limb(c, neck, q.nearArm, ink, false, true);
  if (Math.abs(v.vel.x) > 145) {
    const foot = q.nearLeg[2] < q.farLeg[2] ? q.nearLeg : q.farLeg;
    dot(c, foot[2] - 3, foot[3] - 3, 1.1, ink.mid, 0.33, -0.49);
    dot(c, foot[2] - 5, foot[3] - 2, 0.5, ink.light, 0.23, -0.6);
    dot(c, -14, neck[1] - 0.2, 1, ink.mid, 0.3, -0.41);
    dot(c, -17, neck[1] + 2, 0.5, ink.mid, 0.26, -0.61);
  }
  c.translate(...neck);
  const collar = 'M-9 -5 Q-4 -3 4 -.8 Q3.6 2 .1 3.2 Q-3 4 -6 -1 L-11 -4Z';
  shape(c, collar, ink.cloth);
  shape(c, 'M-8 -4 Q-3 -1 3 -.3 Q0 2 -8 -4', ink.sheen);
  shape(c, 'M-9 -4 Q-2 2 3 .4 Q.6 4 -2 2 Q-6 -1 -9 -4 M-8 -3 L-3 1 L-7 -.5Z', ink.fold);
  shape(c, 'M-7 -1 Q-.8 4 3 1 Q.3 5 -7 -1', ink.sheen);
  shape(c, collar, pigment(c));
  c.rotate(q.tilt);
  drawHood(c, ink, v.anim === 'dead' || v.anim === 'assassinated');
}
