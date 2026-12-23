// AIR_REACH_MEASURED — the motor's real AIR reach for the level's reach closure, MEASURED with the real Player by
// airReach.ts (measureAir) and pinned by airReach.test.ts (six cells always on, ± 5 %; the whole grid behind MEASURE=1).
// The mechanics lead copies the literal into shared as MOTOR_REACH.air.
//   [runUp index][rise index]: the largest edge-to-edge gap (m) crossed, landing STANDING on the far side
//   runUp   level run-up available on the take-off deck in the launch direction (m); 0 = standing at the edge
//   rise    landing height relative to the take-off (m)
//   Solid   onto a solid deck (ledge grab + mantle count); Terrain: onto bare terrain (a plateau, 60° face, no grab)
//   max     best of 400 scripted + jittered tries; comfort: the largest gap ≥ 80 % of 30 jittered tries cross
//           (± 3 ticks on every press and the take-off, ± 0.1 rad heading); 0 = not made
// Full kit, no walls: sprint (run-up > 0), jump held, double jump, air dash; the best tries jump inside coyote time
// just after the edge and double-jump / dash LATE (≈ 0.6 s / 1.2 s after take-off) — more airtime, not more height.
// runUpToFullSprint: metres from standing to full sprint speed (sprint held) — with the coyote walk-off, a 2 m run-up
// already reaches the 14 m values.
export const AIR_REACH_MEASURED = {
  air: {
    runUp: [0, 2, 4, 8, 14],
    rise: [-4, -2, -1, 0, 1, 2, 3, 3.5, 4],
    maxSolid: [
      [18.09, 16.85, 16.34, 15.57, 15.25, 14.59, 13.91, 13.43, 13.11],
      [27.7, 26.03, 25.19, 24.36, 23.94, 22.69, 21.65, 20.82, 19.78],
      [27.78, 26.11, 25.28, 24.44, 24.03, 22.78, 21.73, 20.9, 19.86],
      [27.74, 26.07, 25.24, 24.4, 23.98, 22.73, 21.69, 20.86, 19.82],
      [27.78, 26.11, 25.28, 24.45, 24.03, 22.78, 21.73, 20.9, 19.86],
    ],
    comfortSolid: [
      [17.9, 16.6, 16.1, 15.3, 14.9, 14.4, 13.7, 13.2, 12.8],
      [26, 24.5, 24.6, 23.8, 23.4, 22.4, 21.2, 20.3, 19.4],
      [27.3, 24.6, 24.7, 23.9, 23.4, 22.4, 21.3, 20.3, 19.5],
      [27.3, 24.5, 24.6, 23.8, 23.4, 22.4, 21.2, 20.3, 19.4],
      [26, 24.5, 24.6, 23.9, 23.4, 22.4, 21.3, 20.3, 19.5],
    ],
    maxTerrain: [
      [17.44, 16.24, 15.38, 14.74, 13.95, 13.25, 12.14, 11.02, 0],
      [26.84, 25.16, 24.15, 22.87, 21.84, 20.06, 18.18, 17.06, 0],
      [26.94, 25.26, 24.23, 22.97, 21.94, 20.16, 17.96, 16.61, 0],
      [26.87, 25.23, 24.16, 22.94, 21.87, 20.23, 17.94, 16.55, 0],
      [26.94, 25.26, 24.23, 22.97, 21.94, 20.16, 17.96, 16.61, 0],
    ],
    comfortTerrain: [
      [17.2, 16, 15.2, 14.5, 13.5, 13, 0, 0, 0],
      [26.3, 24.7, 23.6, 22.5, 21.4, 19.6, 14.2, 0, 0],
      [26.3, 24.7, 23.6, 22.6, 21.3, 19.7, 17.1, 0, 0],
      [26.4, 24.7, 23.5, 22.5, 21.4, 19.5, 16.9, 0, 0],
      [26.3, 24.7, 23.6, 22.5, 21.4, 19.6, 17.1, 0, 0],
    ],
    runUpToFullSprint: 2.94,
  },
};

/**
 * A safe lookup between grid points (reach grows with run-up and shrinks with rise): mode 'max' (an upper bound, for
 * the closure) takes the next LARGER run-up and the next LOWER rise; 'comfort' (a lower bound, for the parkour lines)
 * the next SMALLER run-up and the next HIGHER rise. Beyond the grid: rise above 4 → 0 (not made); rise below −4 →
 * 'comfort' uses −4, 'max' extrapolates the last segment's slope (measure deeper drops if a level needs them).
 */
export function airReach(runUp: number, rise: number, onto: 'solid' | 'terrain', mode: 'max' | 'comfort'): number {
  const A = AIR_REACH_MEASURED.air;
  const t = onto === 'solid' ? (mode === 'max' ? A.maxSolid : A.comfortSolid) : mode === 'max' ? A.maxTerrain : A.comfortTerrain;
  if (rise > A.rise[A.rise.length - 1] + 1e-9) return 0;
  const ru = Math.max(0, runUp);
  let i: number;
  if (mode === 'max') {
    i = A.runUp.findIndex((r) => r >= ru - 1e-9);
    if (i < 0) i = A.runUp.length - 1;
  } else {
    i = 0;
    for (let k = 0; k < A.runUp.length; k++) if (A.runUp[k] <= ru + 1e-9) i = k;
  }
  const row = t[i];
  if (rise < A.rise[0] - 1e-9) {
    if (mode === 'comfort') return row[0];
    const slope = (row[0] - row[1]) / (A.rise[1] - A.rise[0]);
    return row[0] + slope * (A.rise[0] - rise);
  }
  let j: number;
  if (mode === 'max') {
    j = 0;
    for (let k = 0; k < A.rise.length; k++) if (A.rise[k] <= rise + 1e-9) j = k;
  } else j = A.rise.findIndex((h) => h >= rise - 1e-9);
  return row[j];
}
