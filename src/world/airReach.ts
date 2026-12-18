// THE MOTOR'S AIR REACH, mirrored from shared `MOTOR_REACH.air` (src/mechanics/shared/motorReach.ts, rn/mechanics-lead
// 8f1b963; measured by movement's airReach.ts, rn/movement b20528c). src/world must not import mechanics: this copy is
// held equal to the shared table by src/poc/world/airReach.test.ts.
//
// The largest edge-to-edge gap (m) the real Player crosses, landing standing on the far side, by run-up on the take-off
// deck (m, along the launch direction) and rise of the landing (m): sprint, jump held, double jump ≈ 0.6 s and air dash
// ≈ 1.2 s after take-off (more airtime, not more height). Solid = onto a solid deck (ledge grab + mantle count);
// Terrain = onto bare terrain. max = best of 400 tries; comfort = ≥ 80 % of 30 jittered tries.
export const AIR = {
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
} as const;

/** The largest measured air reach at any run-up and rise in the table (m): the radius a containment rule must search. */
export const AIR_REACH_MAX = 27.78;

/**
 * A safe lookup between grid points (reach grows with run-up and shrinks with rise): mode 'max' (an upper bound, for
 * the closure) takes the next LARGER run-up and the next LOWER rise; 'comfort' (a lower bound, for the parkour lines)
 * the next SMALLER run-up and the next HIGHER rise. Beyond the grid: rise above 4 → 0 (not made); rise below −4 →
 * 'comfort' uses −4, 'max' extrapolates the last segment's slope (measure deeper drops if a level needs them).
 */
export function airReach(runUp: number, rise: number, onto: 'solid' | 'terrain', mode: 'max' | 'comfort'): number {
  const A = AIR;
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

// LIP REACH (mirrored from shared `MOTOR_REACH.lip` / `lipReach` / `LINE_TOP_MARGIN`, rn/mechanics-lead dc04efb; movement's
// measurement rn/movement 63b97ee): the highest solid top the real Player lands on, m above the LAUNCH surface, by
// horizontal distance from the launch edge to the face. Within ≈ 15 m it is the vertical budget (6.7 m); farther the
// air reach takes over.
export const LIP = {
  dist: [0, 2, 5, 10, 15, 20, 25],
  rise: [6.39, 6.7, 6.7, 5.89, 5.81, 3.93, -0.65],
} as const;

/** Margin a hard line's top keeps over the measured lip reach (m): 6.7 + 0.8 = the 7.5 m vertical budget. */
export const LINE_TOP_MARGIN = 0.8;

/**
 * The highest solid top (m above the LAUNCH surface) a player can land on at horizontal distance `dist` from his launch
 * edge: an UPPER bound (the value at the grid point at or below `dist`, never less than any farther point's). −Infinity
 * beyond the air reach. A hard line's top must exceed launch + lipReach(dist) + LINE_TOP_MARGIN for every standable
 * surface on its low side.
 */
export function lipReach(dist: number): number {
  if (dist > AIR_REACH_MAX + 2) return -Infinity;
  let i = 0;
  for (let k = 0; k < LIP.dist.length; k++) if (LIP.dist[k] <= Math.max(0, dist) + 1e-9) i = k;
  let top = -Infinity;
  for (let k = i; k < LIP.rise.length; k++) top = Math.max(top, LIP.rise[k]);
  return top;
}
