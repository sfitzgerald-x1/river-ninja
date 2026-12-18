import type { AnimState, CharacterView } from '../../core/contract';
import { clamp, smoothstep } from '../../core/math';

export function stroke(a: AnimState) {
  return a === 'heavyAttack' || a === 'launcher' || a === 'lunge' || a === 'backSlash' || a === 'wideSlash';
}

// The blade and torso share a clock. Keep an abbreviated heavy (link or
// counter) centred on its own active window, not the neutral wind-up.
export function swing(v: CharacterView) {
  const p = v.animProgress;
  switch (v.anim) {
    case 'heavyAttack': {
      const duration = p > 0 ? clamp(v.animTime / p, 0.6, 0.8) : 0.8;
      return smoothstep(1 - 0.61 / duration, 1 - 0.4 / duration, p);
    }
    case 'launcher':
      return smoothstep(0.13, 0.49, p);
    case 'lunge':
      return smoothstep(0.04, 0.35, p);
    case 'backSlash':
      return smoothstep(0.03, 0.47, p);
    default:
      return smoothstep(0.065, 0.63, p);
  }
}

// Keep both outer bearings visible for one 15 Hz sample. The edge is
// already moving on the first damage tick; the hands wind up before it.
export function sweepBearing(p: number) {
  return (smoothstep(0.145, 0.6, p) - 0.5) * ((220 * Math.PI) / 180) - 0.89 * smoothstep(0.75, 1, p);
}

export function hop(v: CharacterView) {
  const end = v.plantAt ?? 0.34 / 0.36;
  if (end <= 0) return 1;
  return clamp((v.animProgress - Math.max(0, end - 0.2 / 0.36)) / Math.min(end, 0.2 / 0.36), 0, 1);
}

// Normalized CharacterView windows (COMBAT startup / total, active end / total)
// and the corresponding UAL frames. Measure at the actual socket tip: the
// first local speed peak can be *behind* the shoulder (notably Light A).
// Catch the leading edge of the forward cut on the first damaging tick.
const light = [
  { start: 6 / 30, end: 14 / 30, contact: 0.56, follow: 0.8 },
  { start: 6 / 32, end: 14 / 32, contact: 0.53, follow: 0.62 },
  { start: 12 / 50, end: 22 / 50, contact: 0.519, follow: 0.57 },
];
const aerial = { start: 5 / 30, end: 14 / 30, contact: 0.59, follow: 0.72 };

export function swipeTime(p: number, combo: number, air: boolean) {
  const { start, end, contact, follow } = air ? aerial : light[combo % 3];
  if (p < start) {
    const u = p / start;
    // The aerial only gets three ticks; skip through its long held tuck.
    return (air ? u + 0.65 * u * (1 - u) : u) * contact;
  }
  if (p < end) return contact + ((p - start) / (end - start)) * (follow - contact);
  return follow + ((p - end) / (1 - end)) * (1 - follow);
}

// Enemies publish separate 0..1 telegraph, strike, recovery states. The first
// active pose must already be in the cut. Continue from the SAME clip in recovery.
const enemy: Record<string, [number, number]> = {
  Sword_Heavy_A: [0.65, 0.73], // ninja and horizontal sweep (Heavy_D is an overhead chop)
  Sword_GroundPound: [0.263, 0.31],
  Sword_Dash: [0.203, 0.225],
  Sword_UpperCut: [0.31, 0.383],
  OverhandThrow: [0.22, 1],
};
export function enemyTime(clip: string, state: AnimState, p: number) {
  const [contact, follow] = enemy[clip];
  if (state === 'windup') {
    // Ease through the anticipation, then accelerate into contact over the
    // last tenth of the telegraph instead of swinging during the warning.
    return (p < 0.9 ? p * 0.8 : 0.72 + (p - 0.9) * 2.8) * contact;
  }
  if (state === 'recover') return follow + p * (1 - follow);
  return contact + p * (follow - contact);
}
