import type { AnimState, CharacterView } from '../../core/contract';
import { smoothstep } from '../../core/math';

// Single-actor studies, no game state or auto-aim. These are the same views
// the motor sends in game, with a little extra time for the eye to follow.
type Beat = [AnimState, number, CharacterView['telegraph']?, number?, CharacterView['castPattern']?];
function fire(pattern: NonNullable<CharacterView['castPattern']>, release: number): Beat[] {
  return [
    ['levitate', 1, 'fire', 0, pattern],
    ['cast', release, undefined, 0, pattern],
    ['levitate', 0.3, undefined, 0, pattern],
    ['recover', 1],
  ];
}
const rush: Beat[] = [
  ['windup', 0.72, 'rush'],
  ['rush', 0.53],
  ['recover', 0.47],
];
const blink: Beat[] = [
  ['shadowStep', 0.45],
  ['portal', 0.62, 'leap'],
  ['attack', 0.45],
  ['recover', 0.58],
];
const cut: Beat[] = [
  ['windup', 0.55, 'slash'],
  ['attack', 0.45],
  ['recover', 0.64],
];
const roles = ['banditKing', 'dragonEmpress', 'hollowRonin', 'shogun', 'bandit', 'player'] as const;
const sequences: Beat[][] = [
  [
    ['windup', 0.7, 'rush'],
    ['rush', 0.52],
    ['stagger', 1.6],
    ['windup', 0.5, 'slash'],
    ['attack', 0.24],
    ['windup', 0.32, 'slash', 1],
    ['attack', 0.24, undefined, 1],
    ['windup', 0.32, 'slash', 2],
    ['attack', 0.24, undefined, 2],
    ['recover', 0.9],
    ['windup', 0.64, 'slam'],
    ['slam', 0.86],
    ['recover', 0.86],
    ['windup', 0.7, 'throw'],
    ['throw', 0.4],
    ['recover', 0.5],
    ['idle', 1.2],
  ],
  [
    ['levitate', 1.6, 'fire'],
    ['cast', 0.35],
    ['levitate', 0.4, 'fire'],
    ['cast', 0.35],
    ['levitate', 0.3],
    ['recover', 1.2],
    ...cut,
    ['levitate', 1, 'fire'],
    ['fall', 0.45],
    ['stagger', 1.5],
  ],
  [...blink, ['windup', 0.6, 'rush'], ['thrust', 0.35], ['recover', 1.1]],
  [
    ['walk', 0.66],
    ...rush,
    ...fire('bolts', 0.36),
    ...fire('line', 0.5),
    ...fire('fan', 0.2),
    ['shadowStep', 0.3],
    ['shadowStep', 0.45, 'leap'],
    ['attack', 0.12],
    ['recover', 0.58],
    ['windup', 0.5, 'slash'],
    ['attack', 0.35, 'slash'],
    ['attack', 0.6, 'slash', 1],
    ['attack', 0.13, undefined, 2],
    ['recover', 0.9],
  ],
  [...cut, ['hurt', 0.38], ['knockdown', 1], ['getUp', 0.85], ['run', 1.35]],
];

// Demonstrate the sustained effects separately from the two-way blink.
// No simulated aura, projectile or wisps here: those belong to VFX.
function techniques(v: CharacterView, t: number) {
  const elapsed = t % 11;
  v.berserk = v.invulnerable = elapsed >= 1 && elapsed < 6;
  v.phased = elapsed >= 6.65 && elapsed < 8.65;
  const distance = 8.5 * Math.min(2.4, Math.max(0, elapsed - 2.65));
  v.pos.x = distance * v.aim!.x;
  v.pos.z = distance * v.aim!.z;
  if (elapsed >= 2.65 && elapsed < 5.05) {
    v.anim = 'run';
    v.animTime = elapsed - 2.65;
    v.vel.x = v.aim!.x * 8.5;
    v.vel.z = v.aim!.z * 8.5;
  } else if (elapsed >= 8.65 && elapsed < 9.25) {
    v.anim = 'cast';
    v.animTime = elapsed - 8.65;
    v.animProgress = v.animTime / 0.6;
  } else if (elapsed >= 9.8 && elapsed < 10.6) {
    v.anim = 'shadowStep';
    v.animTime = elapsed - 9.8;
    v.animProgress = v.animTime / 0.8;
    v.presence = smoothstep(0.05, 0.94, Math.abs(1 - 2 * v.animProgress));
    if (v.animProgress >= 0.5) v.pos.x = v.pos.z = 0;
  } else if (elapsed >= 10.6) v.pos.x = v.pos.z = 0;
}
export const titles = [
  'The Bandit King',
  'The Dragon Empress',
  'The Hollow Ronin',
  'The Shogun',
  'Bandit',
  'River Ninja',
];
export const studyHeight = [2.6, 1.8, 1.85, 2.5, 1.75, 1.7];
export function ascent(v: CharacterView, n: number, t: number, turn: boolean, flip: number) {
  const role = roles[n];
  if (role === 'bandit') v.ninjaClass = role;
  else if (role !== 'player') v.boss = role;
  v.height = studyHeight[n];
  v.pos.x = 0;
  // Orbit the camera instead of asking the planted guard to pivot in place.
  v.yaw = flip + (role === 'shogun' ? 0 : turn ? (t * Math.PI) / 3 : 0.35);
  v.aim = { x: Math.sin(v.yaw), y: 0, z: Math.cos(v.yaw) };
  v.comboIndex = 0;
  if (turn) return;
  if (role === 'player') return techniques(v, t);
  if (role === 'hollowRonin') {
    // Repeat the exact same cuts either side of the crossing. Hide the
    // preview reset inside a second crossing at the end of the loop.
    const cycle = t % 14;
    t = cycle % 7;
    v.secondHalf = cycle >= 6 && cycle < 13.3;
    if (t >= 6) {
      const tick = t * 60 - 360;
      v.anim = 'portal';
      v.animProgress = v.animTime = tick / 60;
      v.presence = Math.max(0, 1 - tick / 18, (tick - 54) / 6);
      return;
    }
  }
  const seq = sequences[n];
  const cycle = seq.reduce((d, b) => d + b[1], 0.97);
  t = (t % cycle) - 0.97;
  if (t < 0) return;
  if (role === 'banditKing') {
    const distance = 17 * Math.min(0.52, Math.max(0, t - 0.7));
    v.pos.x = distance * v.aim.x;
    v.pos.z = distance * v.aim.z;
  }
  if (role === 'shogun' && t < 8) v.enragedT = 8 - t;
  for (const [a, d, hint, index, pattern] of seq) {
    if (t >= d) {
      t -= d;
      continue;
    }
    const p = t / d;
    v.anim = a;
    v.animTime = t;
    v.animProgress = p;
    v.telegraph = hint;
    v.comboIndex = index ?? 0;
    if (role === 'banditKing') {
      v.attackPhase =
        a === 'windup'
          ? 'startup'
          : a === 'recover'
            ? 'recovery'
            : a === 'stagger' || a === 'idle'
              ? undefined
              : 'active';
      if (a === 'slam') {
        v.grounded = false;
        v.pos.y = 6.48 * p * (1 - p);
      }
      if (a === 'idle') v.hp = 0.28 * v.maxHp;
    }
    if (role === 'bandit' && a === 'run') v.vel = { x: 5 * v.aim.x, y: 0, z: 5 * v.aim.z };
    if (a === 'rush') v.vel = { x: 9 * v.aim.x, y: 0, z: 9 * v.aim.z };
    const height = role === 'dragonEmpress' ? 2.5 : role === 'banditKing' ? 1.62 : 2;
    if (a === 'levitate' || a === 'cast' || a === 'fall' || a === 'jump') {
      v.grounded = false;
      v.pos.y =
        height *
        (a === 'jump' ? 1 - (1 - p) ** 2 : a === 'fall' ? 1 - p * p : a === 'levitate' ? smoothstep(0, 0.72, p) : 1);
      v.charge = a === 'levitate' ? p : 1;
      if (role === 'dragonEmpress') {
        const charging = a === 'levitate' && hint === 'fire';
        const rising = charging && d > 0.4 && t < 0.4;
        const dropping = a === 'fall' || (a === 'levitate' && !charging);
        const u = rising ? t / 0.4 : p;
        v.pos.y = height * (rising ? 1 - (1 - u) ** 2 : dropping ? 1 - p * p : 1);
        v.vel.y = rising ? (2 * height * (1 - u)) / 0.4 : dropping ? (-2 * height * p) / d : 0;
        v.charge = charging ? (d === 0.4 ? p : Math.max(0, (t - 0.4) / 1.2)) : 0;
        v.animProgress = charging && !rising ? v.charge : u;
      }
    }
    if (a === 'shadowStep') v.presence = 1 - smoothstep(0.08, 0.88, p);
    if (a === 'portal' || (a === 'shadowStep' && hint === 'leap')) v.presence = smoothstep(0.02, 0.68, p);
    if (pattern) {
      v.castPattern = pattern;
      v.castPhase = a === 'cast' ? 'release' : !hint ? 'land' : t < 0.3 ? 'rise' : 'charge';
      v.castT = hint ? (t < 0.3 ? t / 0.3 : (t - 0.3) / 0.7) : p;
      v.pos.y = height * (v.castPhase === 'land' ? 1 - p * p : v.castPhase === 'rise' ? 1 - (1 - v.castT) ** 2 : 1);
    }
    v.exposed = role === 'hollowRonin' && (a === 'attack' || a === 'recover');
    break;
  }
}
