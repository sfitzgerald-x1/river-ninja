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

// ------------------------------------------------------------------------------------------------ WITH PHASE
// MIRROR of shared `MOTOR_REACH.airPhase` / `airReachPhase` and `MOTOR_REACH.lipPhase` / `lipReachPhase`
// (src/mechanics/shared/motorReach.ts on main; movement a5df12c: best of 400, exact inputs). THE SOURCE OF TRUTH FOR
// CONTAINMENT where the player has Phase (the lead's ruling (a)): held equal by src/poc/world/airReach.test.ts.
export const AIR_PHASE = {
  rise: [-4, -2, -1, 0, 1, 2, 3, 3.5, 4],
  maxSolid: [37.91, 36.45, 35.82, 34.99, 34.78, 33.95, 32.9, 32.28, 31.06],
  comfortSolid: [26.4, 30.2, 29.8, 28.8, 29.3, 28.8, 23.2, 23.2, 21.2],
  maxTerrain: [36.84, 35.8, 34.95, 34.14, 33.19, 31.45, 26.38, 25.77, 0],
  comfortTerrain: [30.9, 29.9, 29.3, 28.8, 28.3, 21.3, 20.6, 19.7, 0],
} as const;
export const LIP_PHASE = {
  launch: [-4, -2, 0, 2, 4, 6],
  dist: [0, 5, 10, 15, 20, 25, 30, 35],
  top: [
    [1.24, 5.29, 5.87, 5.24, 5.24, 5.24, 5.24, -Infinity],
    [3.24, 5.24, 5.24, 5.24, 5.24, 5.24, 5.24, 5.24],
    [5.24, 6.69, 6.69, 6.11, 6.57, 5.05, 5.24, 5.24],
    [7.24, 8.69, 8.69, 8.11, 8.57, 7.05, 6.13, 2.9],
    [9.24, 10.69, 10.69, 10.11, 10.57, 9.05, 8.13, 4.9],
    [11.24, 12.69, 12.69, 12.11, 12.57, 11.05, 10.13, 6.9],
  ],
} as const;
/** Air reach with Phase (the shared lookup, copied exactly). */
export function airReachPhase(rise: number, onto: 'solid' | 'terrain', mode: 'max' | 'comfort'): number {
  const A = AIR_PHASE;
  const t = onto === 'solid' ? (mode === 'max' ? A.maxSolid : A.comfortSolid) : mode === 'max' ? A.maxTerrain : A.comfortTerrain;
  const R = A.rise;
  if (rise > R[R.length - 1] + 1e-9) return 0;
  if (rise < R[0] - 1e-9) return mode === 'comfort' ? t[0] : t[0] + ((t[0] - t[1]) / (R[1] - R[0])) * (R[0] - rise);
  let j = 0;
  if (mode === 'max') {
    for (let k = 0; k < R.length; k++) if (R[k] <= rise + 1e-9) j = k;
  } else {
    j = R.findIndex((r) => r >= rise - 1e-9);
  }
  if (mode === 'comfort') {
    let lo: number = t[j];
    for (let k = 0; k < j; k++) lo = Math.min(lo, t[k]);
    return lo;
  }
  let v: number = t[j];
  for (let k = j; k < t.length; k++) v = Math.max(v, t[k]);
  return v;
}
/** Lip reach with Phase (the shared lookup, copied exactly): m above the LINE's FOOT from a launch `launch` m above it. */
export function lipReachPhase(launch: number, dist: number): number {
  const L = LIP_PHASE;
  if (dist >= 40) return -Infinity;
  const n = L.launch.length;
  let hi = L.launch.findIndex((h) => h >= launch - 1e-9);
  let extra = 0;
  if (hi < 0) {
    hi = n - 1;
    extra = launch - L.launch[hi];
  }
  let lo = hi;
  if (extra === 0 && hi > 0 && L.launch[hi] > launch + 1e-9) lo = hi - 1;
  let i = 0;
  for (let k = 0; k < L.dist.length; k++) if (L.dist[k] <= Math.max(0, dist) + 1e-9) i = k;
  let top = -Infinity;
  for (let r = lo; r <= hi; r++) for (let k = i; k < L.dist.length; k++) top = Math.max(top, L.top[r][k]);
  return top + extra;
}

// ------------------------------------------------------------------------------------------------ THE FIXTURE TABLE
/** The movement coder's top-to-top gap table (rn/movement-maze-fixtures @ 15c9633e, `mazeFixtures.test.ts`; real Player,
 *  competent = ≥ 50 of 60, never = 0 of 60), by the far top's rise over the launch top. Used (the lead's ruling (a)) for
 *  "crossed" verdicts and the layout's own parkour lines (competent), and folded into containment where it exceeds the
 *  shared table (never). Rows the fixture did not measure (− 7, − 12.3 without Phase) are its nearest measured trend. A top
 *  ≥ 7 m above the launch top is never reached; 6.5 m above: up to 6 m away (10 m with Phase). */
export const GAP_FIXTURE = {
  rise: [-12.3, -7, -2.5, 0, 2.5, 4.5, 6.5, 7],
  never: { base: [30, 28, 26, 24, 22, 20, 7, 0], phase: [36, 34, 32, 30, 28, 26, 11, 0] },
  competent: { base: [28, 26, 24, 22, 20, 18, 6, 0], phase: [34, 32, 30, 28, 26, 24, 10, 0] },
} as const;
const interp = (x: number, X: readonly number[], Y: readonly number[]) => {
  if (x <= X[0]) return Y[0];
  for (let k = 1; k < X.length; k++) if (x <= X[k]) return Y[k - 1] + ((Y[k] - Y[k - 1]) * (x - X[k - 1])) / (X[k] - X[k - 1]);
  return Y[Y.length - 1];
};
/** The fixture's NEVER distance (m) onto a solid top `rise` m above the launch (linear between its rows; 0 at ≥ 7 m). */
export function fixtureNever(rise: number, phase: boolean): number {
  if (rise >= 7) return 0;
  return interp(rise, GAP_FIXTURE.rise, phase ? GAP_FIXTURE.never.phase : GAP_FIXTURE.never.base);
}
/** The fixture's COMPETENT distance (m): the "crossed" verdict and the layout's parkour lines. */
export function fixtureCompetent(rise: number, phase: boolean): number {
  if (rise >= 7) return 0;
  return interp(rise, GAP_FIXTURE.rise, phase ? GAP_FIXTURE.competent.phase : GAP_FIXTURE.competent.base);
}
/** The fixture's highest top (m over the launch) reached at `dist` m: its rows inverted (6.5 m out to 6 m / 10 m with
 *  Phase; linear between rows beyond; −Infinity past the last). */
export function fixtureLip(dist: number, phase: boolean): number {
  const R = GAP_FIXTURE.rise;
  const N = phase ? GAP_FIXTURE.never.phase : GAP_FIXTURE.never.base;
  if (dist <= N[R.length - 2]) return R[R.length - 2];
  for (let k = R.length - 2; k > 0; k--) if (dist <= N[k - 1]) return R[k - 1] + ((R[k] - R[k - 1]) * (N[k - 1] - dist)) / (N[k - 1] - N[k]);
  return -Infinity;
}

// ------------------------------------------------------------------------------------------------ FOR CONTAINMENT
/** THE CONTAINMENT AIR REACH (the lead's ruling (a)): the larger of the shared table (best of 400: `airReach` without
 *  Phase, `airReachPhase` with it) and the fixture's NEVER distance (onto a solid, from a run-up ≥ 2 m) at this rise. */
export function airReachContain(runUp: number, rise: number, onto: 'solid' | 'terrain', phase: boolean): number {
  const shared = phase ? Math.max(airReachPhase(rise, onto, 'max'), airReach(runUp, rise, onto, 'max')) : airReach(runUp, rise, onto, 'max');
  const fx = onto === 'solid' && runUp >= 2 ? fixtureNever(rise, phase) : 0;
  return Math.max(shared, fx);
}
/** THE CONTAINMENT LIP (ruling (a)): the highest solid top (m over the launch) landed on at `dist`: the larger of the
 *  shared lip (`lipReach`; with Phase also `lipReachPhase`, whose rows are by the launch's height over the LINE'S FOOT —
 *  `launchOverFoot`, m — and whose values are over that foot: so over the launch, value − launchOverFoot; Sol's #451
 *  review: at 35 m a launch 2 m below the foot lands 7.24 m over itself, not the launch-0 row's 5.24) and the fixture. */
export function lipContain(dist: number, phase: boolean, launchOverFoot = 0): number {
  let v = Math.max(lipReach(dist), fixtureLip(dist, phase));
  if (phase) v = Math.max(v, lipReachPhase(launchOverFoot, dist) - launchOverFoot);
  return v;
}
/** The search radius a containment rule needs (m): the longest air reach at the deepest drop it judges. */
export const AIR_REACH_PHASE_MAX = 37.91;
