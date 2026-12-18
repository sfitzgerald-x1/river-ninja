import type { CharacterView } from '../../core/contract';
import { clamp, lerp } from '../../core/math';
import type { Point } from './brush';

// All authored joints are feet-relative, facing right. Limb = joint, tip, optional toe angle.
export type Limb = [number, number, number, number, number?];
export interface Pose {
  neck: Point;
  hip: Point;
  tilt: number;
  nearArm: Limb;
  farArm: Limb;
  nearLeg: Limb;
  farLeg: Limb;
  blade?: number;
  rotation: number;
  pivot: number;
  rollScaleY: number;
}
const tau = Math.PI * 2;
const { sin, cos } = Math;
const sat = (x: number) => clamp(x, 0, 1);

// Keyed passing, contact and airborne poses; no knee flips at full extension.
const stride: Limb[] = [
  [14, -19, 10, -7, -0.36],
  [14, -14, 13, -2, 0],
  [9, -11, 3, -1, 0],
  [1, -10, -9, -2, 0.15],
  [-10, -10, -22, -5, 2.58],
  [-9, -9, -20, -14, 2.4],
  [1, -11, -11, -12, 1.76],
  [10, -16, 1, -9, 0.3],
];
const pump: Limb[] = [
  [-4, -30, -14, -25],
  [-4, -28, -12, -22],
  [-3, -25, -8, -17],
  [4, -19, 10, -14],
  [15, -23, 21, -27],
  [15, -21, 22, -26],
  [13, -18, 20, -21],
  [5, -19, 11, -14],
];
function cycle(keys: Limb[], phase: number): Limb {
  const n = (phase % 1) * keys.length,
    i = Math.floor(n);
  const a = keys[i],
    b = keys[(i + 1) % keys.length],
    t = n - i;
  return [
    lerp(a[0], b[0], t),
    lerp(a[1], b[1], t),
    lerp(a[2], b[2], t),
    lerp(a[3], b[3], t),
    lerp(a[4] ?? 0, b[4] ?? 0, t),
  ];
}

export function ninjaPose(v: CharacterView): Pose {
  const t = v.animTime,
    p = sat(v.animProgress),
    step = sin(t * 10),
    breath = sin(t * 3.5 + v.id) * 0.7;
  const hit = sat((p - 0.08) * 2.5),
    reach = sin(Math.PI * hit);
  const q: Pose = {
    neck: [2, -28 + breath],
    hip: [-1, -15 + breath * 0.4],
    tilt: -0.16,
    nearLeg: [-5, -9, -10, -1],
    farLeg: [9, -10, 7, -1],
    nearArm: [-6, -21, -6, -15 + breath],
    farArm: [8, -21, 12, -23 + breath],
    rotation: 0,
    pivot: -16,
    rollScaleY: 1,
  };
  switch (v.anim) {
    case 'walk':
    case 'sneak': {
      const low = v.anim === 'sneak';
      const lift = (d: number) => Math.max(0, cos(t * 10) * d) * 4;
      const foot = (d: number): Limb => [3 + d * step * 5, (low ? -7 : -10) - lift(d), d * step * 9, -1 - lift(d)];
      q.nearLeg = foot(1);
      q.farLeg = foot(-1);
      q.hip = [-2, (low ? -8 : -15) - Math.abs(step)];
      q.neck = [low ? 7 : 4, (low ? -14 : -26) - Math.abs(step) * 2];
      q.nearArm = [-2 - step * 6, q.neck[1] + 5, -step * 10, q.neck[1] + 10];
      q.farArm = [6 + step * 4, q.neck[1] + 6, 9 + step * 8, q.neck[1] + 3];
      break;
    }
    case 'run':
    case 'sprint':
    case 'waterSkip': {
      const fast = v.anim !== 'run';
      const phase = t * (fast ? 3.05 : 2.5),
        dip = Math.abs(sin(phase * tau));
      q.neck = [fast ? 10 : 7, -28 + dip * 3];
      q.hip = [-1, -19 + dip * 4];
      q.tilt = fast ? 0.06 : 0;
      q.nearArm = cycle(pump, phase);
      q.farArm = cycle(pump, phase + 0.5);
      q.nearLeg = cycle(stride, phase);
      q.farLeg = cycle(stride, phase + 0.5);
      break;
    }
    case 'jump':
    case 'wallJump':
    case 'doubleJump':
    case 'vault':
    case 'fall': {
      const down = v.anim === 'fall';
      q.neck = [down ? 3 : 8, -27];
      q.tilt = down ? 0.22 : -0.26;
      q.nearLeg = [-6, -12, -15, -5, 2.4];
      q.farLeg = [10, -20, 6, -10, -0.4];
      q.nearArm = [-5, -25, -14, down ? -35 : -20];
      q.farArm = [16, -25, down ? 18 : 22, down ? -34 : -35];
      if (down) {
        q.farLeg = [8, -12, 7, -3, 0.5];
        q.nearLeg = [-4, -10, -12, -13, 1.8];
      }
      if (v.anim === 'wallJump') q.nearLeg = [-10, -10, -19, -14, 2.9];
      if (v.anim === 'vault') {
        q.nearArm = [-3, -18, -8, -10];
        q.nearLeg = [8, -15, 17, -10];
      }
      if (v.anim === 'doubleJump') {
        q.pivot = -22;
        q.rotation = tau * sat(p || t * 2.6);
      }
      break;
    }
    case 'wallSlide':
    case 'climb':
    case 'wallRun':
    case 'ledgeHang':
    case 'mantle': {
      const wall = v.wallSide * v.facing || 1,
        hang = v.anim === 'ledgeHang';
      const climb = v.anim === 'climb' || v.anim === 'wallRun',
        up = v.anim === 'mantle' ? p : 0;
      const swing = climb ? sin(t * (v.anim === 'wallRun' ? 18 : 9)) : 0;
      q.neck = [-2 * wall, -27 + up * 10];
      q.hip = [-4 * wall, -14 + up * 5];
      q.tilt = climb || hang ? -0.35 : 0.14;
      q.nearArm = [3 * wall, -32 + 6 * swing + up * 15, 10 * wall, (hang ? -44 : -34) + swing * 10 + up * 26];
      q.farArm = [
        6 * wall,
        -27 - 7 * swing + up * 10,
        10 * wall,
        (hang ? -43 : climb ? -35 : -23) - swing * 10 + up * 18,
      ];
      q.nearLeg = [5 * wall, -17 - swing * 6, 9 * wall, -9 - swing * 7, 1.5 * wall];
      q.farLeg = [1 * wall, -10 + swing * 6, hang ? -7 : 9 * wall, -8 + swing * 7, 1.5 * wall];
      break;
    }
    case 'slide':
    case 'skid':
    case 'airDash': {
      const dash = v.anim === 'airDash';
      q.neck = dash ? [12, -22] : [-3, -13];
      q.hip = [-1, dash ? -18 : -5];
      q.tilt = -0.12;
      q.nearLeg = dash ? [-11, -15, -22, -19, 2.9] : [-5, -7, -14, -1];
      q.farLeg = dash ? [6, -14, -1, -9] : [10, -6, 21, -1, -0.4];
      q.nearArm = [-9, q.hip[1] - 3, -16, q.hip[1] + 3];
      q.farArm = dash ? [18, -17, 24, -19] : [6, -10, 10, -12];
      break;
    }
    case 'dodge':
      q.rotation = tau * p;
      q.pivot = -17;
      q.neck = [0, -14];
      q.hip = [-6, -10];
      q.tilt = 0.5;
      q.nearLeg = [6, -9, 2, -3];
      q.farLeg = [2, -10, -5, -2];
      q.nearArm = [-5, -14, 4, -9];
      q.farArm = [10, -14, 9, -9];
      break;
    case 'crouch':
    case 'land':
    case 'chargeWindup':
    case 'recover': {
      const rise = v.anim === 'recover' || v.anim === 'land' ? p : 0;
      q.hip = [-4, -7 - rise * 8];
      q.neck = [5, -14 - rise * 14 + breath * 0.4];
      q.tilt = 0.1;
      q.nearLeg = [-9, -6, -15, -1];
      q.farLeg = [9, -10, 7, -1];
      q.nearArm = [-6, -10 - rise * 9, -9, -2 - rise * 13];
      q.farArm = [10, -9 - rise * 11, 14, -3 - rise * 13];
      if (v.anim === 'chargeWindup') {
        q.nearArm = [-7, -15, -4, -10];
        q.blade = -2.75 - v.charge * 0.22;
      }
      break;
    }
    case 'swipe':
    case 'airSwipe':
    case 'attack':
    case 'sweep':
    case 'slam':
    case 'thrust':
    case 'assassinate':
    case 'chargeSpin': {
      const spin = v.anim === 'chargeSpin',
        stab = v.anim === 'assassinate' || v.anim === 'thrust';
      const arc = v.comboIndex % 3;
      const angle = spin
        ? -Math.PI + tau * p
        : stab
          ? -0.1
          : arc === 1
            ? 1.3 - 2.8 * hit
            : arc === 2
              ? -2.4 + 3.35 * hit
              : -1.85 + 2.65 * hit;
      q.neck = [4 + 6 * reach, -22 + reach * 3];
      q.hip = [-1, -11];
      q.tilt = 0.1;
      q.nearLeg = [-8, -6, -17, -1];
      q.farLeg = [12, -12, 10, -1];
      if (v.anim === 'airSwipe') {
        q.farLeg = [10, -16, 6, -9];
        q.nearLeg = [-8, -9, -15, -12, 2.7];
      }
      q.farArm = [-3, -22, -10, -17];
      q.nearArm = [
        q.neck[0] + cos(angle) * 6,
        -17 + sin(angle) * 6,
        q.neck[0] + cos(angle) * 13 + (stab ? hit * 7 - 5 : 0),
        -20 + sin(angle) * 10,
      ];
      q.blade = angle;
      if (spin) {
        q.neck = [cos(angle) * 4, -24];
        q.hip = [0, -13];
        q.tilt = sin(angle) * 0.24;
        q.nearArm = [cos(angle) * 10, -20 + sin(angle) * 4, cos(angle) * 18, -22 + sin(angle) * 7];
        q.farArm = [-cos(angle) * 10, -21, -cos(angle) * 17, -22 - sin(angle) * 6];
      }
      break;
    }
    case 'throw': {
      const a = (v.aim?.x ?? v.facing) * v.facing,
        b = v.aim?.y ?? 0;
      q.neck = [3 + hit * 5, -25];
      q.tilt = b * 0.4;
      q.nearArm = [
        lerp(-6, 7 + a * 7, hit),
        lerp(-27, -23 + b * 7, hit),
        lerp(-9, 7 + a * 20, hit),
        lerp(-34, -25 + b * 20, hit),
      ];
      q.farArm = [-4, -20, -9, -16];
      break;
    }
    case 'windup':
      q.neck = [-2, -23 + 3 * p];
      q.nearArm = [-10, -23, -12, -31];
      q.blade = -2.1 - p * 0.7;
      break;
    case 'alerted':
      q.neck = [6, -23];
      q.nearArm = [-4, -17, 1, -14];
      q.blade = -0.4;
      break;
    case 'suspicious':
      q.neck = [5, -29];
      q.tilt = -0.32 + sin(t * 4) * 0.12;
      q.farArm = [11, -21, 10, -28];
      break;
    case 'hurt':
    case 'stagger':
      q.neck = [-7 + step, -23 + 3 * reach];
      q.tilt = -0.55;
      q.nearArm = [-13, -20, -15, -13];
      q.farArm = [5, -23, 9, -29];
      break;
    case 'assassinated':
    case 'dead':
      q.neck = [-10, -10];
      q.hip = [2, -4];
      q.tilt = -1.22;
      q.nearArm = [-7, -3, 2, -1];
      q.farArm = [-17, -2, -23, -1];
      q.nearLeg = [10, -7, 17, -1];
      q.farLeg = [12, -3, 21, -1];
      break;
  }
  if (v.height < 40) lowerPose(q, v);
  return q;
}

// An action can replace the locomotion label while the motor still uses its low body.
// Bend the knees and carry the arm gesture down with the collar; keep the hood round.
function lowerPose(q: Pose, v: CharacterView) {
  if (v.anim === 'dodge' || v.anim === 'doubleJump') {
    // Rotate first, then compress the entire swept silhouette about the feet.
    q.rollScaleY = Math.min(1, v.height / (v.anim === 'dodge' ? 36 : 54));
    return;
  }
  const room = v.height - 19; // painted crown above the neck, including the dry outer edge
  const oldNeck = q.neck[1];
  q.neck[1] = Math.max(oldNeck, -room + 0.4 + 0.35 * sin(v.animTime * 3.5 + v.id));
  const drop = q.neck[1] - oldNeck;
  if (drop <= 0) return;
  for (const arm of [q.nearArm, q.farArm]) {
    arm[1] = clamp(arm[1] + drop, 4 - v.height, -3);
    arm[3] = clamp(arm[3] + drop, 3 - v.height, -2);
  }
  q.hip[1] = Math.max(q.hip[1], q.neck[1] + 4);
  if (v.anim !== 'slide' && v.anim !== 'skid' && v.anim !== 'sneak') {
    q.nearLeg = [-9, -6, -15, -1];
    q.farLeg = [9, -10, 7, -1];
  }
}

export function neckOffset(q: Pose, facing: number): Point {
  const x = q.neck[0],
    y = q.neck[1] - q.pivot;
  return [facing * (x * cos(q.rotation) - y * sin(q.rotation)), (q.pivot + x * sin(q.rotation) + y * cos(q.rotation)) * q.rollScaleY];
}
