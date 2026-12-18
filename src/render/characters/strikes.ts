import type { AnimState } from '../../core/contract';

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
