// MOTOR_REACH — the player motor's REAL reach, for level design (plan §11.11). MEASURED by the movement module with
// the real motor (src/mechanics/player/reach.ts; pinned there by reach.test.ts within 5 %) and copied here so level
// code and validators can use it without importing the motor. World / terrain MIRROR it (they do not import
// mechanics) and pin their mirror with a POC test against this table. Measured on main's budgeted motor (PR #62).
//   { max, comfortable }: max = the largest value that succeeds with exact inputs; comfortable = the largest that
//   succeeds on 100 % of 40 runs with ± 3 ticks of input jitter and ± 0.1 rad of heading jitter. Metres, seconds, m/s.
//   jump.gap[kind][dh]   edge-to-edge gap (landing dh m higher / lower): run, sprint, sprint + double jump at the apex,
//                        sprint + air dash at the apex, sprint + both
//   jump.landOn          highest block top a standing jump lands ON (no grab)
//   jump.ledgeGrab       highest ledge grabbed (then mantled) from a standing jump at a narrow face
//   wallRun              along-run from a sprint jump in; a kick off it crosses to a run on the OPPOSITE wall only
//                        (coplanar pieces are one face: runs on the same side never chain without a ground touch)
//   runUp                head-on ground jump at run speed into a plain wall
//   kicks.alley[w]       Space-only 4-kick ladder: total rise is ≈ 4.5 m whatever the width; tallest ledge topped 6.6 m
//   eave, climb, water, times — see the movement module's reachTable.ts for the fixtures
//
// LINE_RULE (plan §11.11): a MANDATORY line uses no move beyond `mandatory` × max AND never beyond comfortable;
// an OPTIONAL line no move beyond `optional` × max AND never beyond comfortable.
export const LINE_RULE = { mandatory: 0.65, optional: 0.85 } as const;

/** The design limit for one measured move on a mandatory / optional line. */
export function lineLimit(m: { max: number; comfortable: number }, mandatory: boolean): number {
  return Math.min(m.comfortable, m.max * (mandatory ? LINE_RULE.mandatory : LINE_RULE.optional));
}

export const MOTOR_REACH = {
  jump: {
    gap: {
      run: {
        '-2': { max: 7.73, comfortable: 6.48 },
        '-1': { max: 6.58, comfortable: 6.08 },
        '0': { max: 6.86, comfortable: 5.61 },
        '1': { max: 6.58, comfortable: 6.08 },
        '2': { max: 6.15, comfortable: 5.65 },
      },
      sprint: {
        '-2': { max: 11.46, comfortable: 9.71 },
        '-1': { max: 10.84, comfortable: 9.09 },
        '0': { max: 10.17, comfortable: 8.17 },
        '1': { max: 9.78, comfortable: 9.03 },
        '2': { max: 9.16, comfortable: 8.41 },
      },
      sprintDouble: {
        '-2': { max: 16.87, comfortable: 15.12 },
        '-1': { max: 15.43, comfortable: 14.68 },
        '0': { max: 14.81, comfortable: 14.06 },
        '1': { max: 15.38, comfortable: 14.63 },
        '2': { max: 14.76, comfortable: 14.01 },
      },
      sprintDash: {
        '-2': { max: 14.47, comfortable: 12.72 },
        '-1': { max: 13.85, comfortable: 12.1 },
        '0': { max: 13.23, comfortable: 11.23 },
        '1': { max: 13.04, comfortable: 12.04 },
        '2': { max: 12.18, comfortable: 11.43 },
      },
      sprintDoubleDash: {
        '-2': { max: 19.88, comfortable: 18.38 },
        '-1': { max: 19.45, comfortable: 17.7 },
        '0': { max: 18.06, comfortable: 17.06 },
        '1': { max: 18.64, comfortable: 17.64 },
        '2': { max: 18.01, comfortable: 17.01 },
      },
    },
    landOn: {
      jump: { max: 2.21, comfortable: 2.21 },
      double: { max: 3.5, comfortable: 3.5 },
    },
    ledgeGrab: {
      jump: { max: 4.35, comfortable: 4.35 },
      double: { max: 5.98, comfortable: 5.88 },
    },
  },
  wallRun: {
    length: { max: 13.75, comfortable: 13.75 },
    rise: 0.25,
    time: 1.1,
    entryAngleDeg: {
      min: 10,
      max: 55,
    },
    minWallLength: 3.73,
    crossToOpposite: { max: 6.34, comfortable: 6.14 },
  },
  runUp: {
    topFeet: 3.84,
    wallTopped: { max: 5.98, comfortable: 5.58 },
    time: 0.4,
  },
  kicks: {
    alley: {
      '3': {
        totalRise: 4.5,
        risePerKick: 1.13,
        travelPerKick: 4.47,
        ledgeTopped: { max: 6.61, comfortable: 6.61 },
      },
      '4': {
        totalRise: 4.5,
        risePerKick: 1.13,
        travelPerKick: 6.05,
        ledgeTopped: { max: 6.61, comfortable: 6.51 },
      },
      '2.5': {
        totalRise: 4.59,
        risePerKick: 1.15,
        travelPerKick: 3.47,
        ledgeTopped: { max: 6.61, comfortable: 6.61 },
      },
      '3.5': {
        totalRise: 4.58,
        risePerKick: 1.14,
        travelPerKick: 5.26,
        ledgeTopped: { max: 6.61, comfortable: 6.61 },
      },
    },
    single: {
      rise: 1.28,
      out: 1.98,
      flight: 0.58,
    },
  },
  eave: {
    runningJump: { max: 1.24, comfortable: 1.24 },
    fromWall: { max: 1.24, comfortable: 1.24 },
  },
  climb: {
    up: 4.2,
    side: 3.5,
    leap: 3.5,
    vineUp: 4.83,
    vineLeap: 4.86,
    shimmy: 0,
  },
  water: {
    skimDistance: 15.49,
    swimSpeed: 3.5,
  },
  times: {
    jump: 0.73,
    doubleJump: 1.2,
    mantle: 0.35,
    vault: 0.15,
    alongRun: 1.1,
    runUp: 0.4,
    kickFlight: 0.58,
    climbPerMetre: 0.24,
  },
  // AIR REACH (movement `airReach.ts`, rn/movement b20528c; pinned there by airReach.test.ts): the largest edge-to-edge
  // gap (m) crossed, landing STANDING on the far side, by [runUp index][rise index]. Full kit, no walls: sprint, jump
  // held, double jump, air dash. The best tries jump inside coyote time just past the edge and double-jump / dash LATE
  // (about 0.6 s / 1.2 s after take-off): more airtime, NOT more height. This supersedes `jump.gap`'s
  // sprint + double jump + dash values for CONTAINMENT (those timed both at the apex: 18 m level against 24.4 m here).
  //   runUp  level run-up on the take-off deck in the launch direction (m); 0 = standing at the edge
  //   rise   landing height relative to the take-off (m)
  //   Solid  onto a solid deck (ledge grab + mantle count); Terrain: onto bare terrain (a plateau with a 60° face)
  //   max    best of 400 scripted + jittered tries; comfort: the largest gap ≥ 80 % of 30 jittered tries cross; 0 = never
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
  // LIP REACH (movement `lipReach`, rn/movement 63b97ee; MEASURE-only there): the highest solid top the player lands
  // STANDING on, in metres ABOVE HIS LAUNCH SURFACE, by the horizontal distance from the launch edge to the face —
  // full kit incl. coyote take-off, late double jump, late dash, Space kicks on contact and the ledge grab; a plain
  // face, no vine or climbable. Within ≈ 15 m it is the vertical budget (launch + 6.7 m: the long jump adds airtime,
  // not height); beyond, the air reach limits it; at 25 m he arrives BELOW his launch height. A player who reaches the
  // FOOT of a face tops foot + 6.7 m at most (distance 0). Measured from launches 4 m below to 6 m above the foot.
  lip: {
    dist: [0, 2, 5, 10, 15, 20, 25],
    rise: [6.39, 6.7, 6.7, 5.89, 5.81, 3.93, -0.65],
  },
  // WITH THE PHASE ABILITY (movement `airPhase` / `lipPhase`, rn/movement a5df12c; free steps, ABILITY.phase.airSteps
  // = 2 per airborne period). Only where the player HAS Phase: the leg after its bell, and practice starts that grant
  // it. An air step adds DISTANCE, never height: the vertical rule (launch + 6.7 m) is unchanged, it just holds farther
  // out. A 2 m run-up (full sprint); edge to edge, landing standing; `max` = the best timing found (coyote take-off,
  // one step early in the rise, one late with the dash), `comfort` = 24 of 30 jittered tries.
  airPhase: {
    rise: [-4, -2, -1, 0, 1, 2, 3, 3.5, 4],
    maxSolid: [37.91, 36.45, 35.82, 34.99, 34.78, 33.95, 32.9, 32.28, 31.06],
    comfortSolid: [26.4, 30.2, 29.8, 28.8, 29.3, 28.8, 23.2, 23.2, 21.2],
    maxTerrain: [36.84, 35.8, 34.95, 34.14, 33.19, 31.45, 26.38, 25.77, 0],
    comfortTerrain: [30.9, 29.9, 29.3, 28.8, 28.3, 21.3, 20.6, 19.7, 0],
  },
  // The highest lip landed on, in metres ABOVE THE LINE'S FOOT, by the launch surface's height relative to that foot
  // (rows) and the horizontal distance from the launch edge to the face (columns). −Infinity = not reached. At 40 m
  // nothing is reached. Each row is the row below + the launch difference (height comes from the launch, not the steps).
  lipPhase: {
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
  },
} as const;

/** The largest measured air reach at any run-up and rise in the table (m): the radius a containment rule must search. */
export const AIR_REACH_MAX = 27.78;

/** The largest measured air reach WITH two Phase air steps (m): the containment search radius where the player has Phase. */
export const AIR_REACH_PHASE_MAX = 37.91;

/** Margin a hard line's top keeps over the measured lip reach (m): 6.7 + 0.8 = the 7.5 m vertical budget. */
export const LINE_TOP_MARGIN = 0.8;

/**
 * The highest solid top (m above the LAUNCH surface) a player can land on at horizontal distance `dist` from his
 * launch edge: an UPPER bound for containment (the value at the grid point at or below `dist`, never less than any
 * farther point's). −Infinity beyond the air reach. A hard line's top must exceed launch + lipReach(dist) +
 * LINE_TOP_MARGIN for every standable surface on its low side.
 */
export function lipReach(dist: number): number {
  const L = MOTOR_REACH.lip;
  if (dist > AIR_REACH_MAX + 2) return -Infinity;
  let i = 0;
  for (let k = 0; k < L.dist.length; k++) if (L.dist[k] <= Math.max(0, dist) + 1e-9) i = k;
  let top = -Infinity;
  for (let k = i; k < L.rise.length; k++) top = Math.max(top, L.rise[k]);
  return top;
}

/**
 * A safe lookup between grid points (reach grows with run-up and shrinks with rise): mode 'max' (an upper bound, for
 * the closure) takes the next LARGER run-up and the next LOWER rise; 'comfort' (a lower bound, for the parkour lines)
 * the next SMALLER run-up and the next HIGHER rise. Beyond the grid: rise above 4 → 0 (not made); rise below −4 →
 * 'comfort' uses −4, 'max' extrapolates the last segment's slope (measure deeper drops if a level needs them).
 */
export function airReach(runUp: number, rise: number, onto: 'solid' | 'terrain', mode: 'max' | 'comfort'): number {
  const A = MOTOR_REACH.air;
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

/**
 * Air reach WITH the Phase ability's two air steps (full-sprint run-up), a safe lookup between grid points like
 * airReach: 'max' (an upper bound, for containment) takes the next LOWER rise, 'comfort' (a lower bound, for parkour
 * lines) the next HIGHER. Rise above 4 → 0; below −4 → 'comfort' uses −4, 'max' extrapolates the last segment's slope.
 */
export function airReachPhase(rise: number, onto: 'solid' | 'terrain', mode: 'max' | 'comfort'): number {
  const A = MOTOR_REACH.airPhase;
  const t = onto === 'solid' ? (mode === 'max' ? A.maxSolid : A.comfortSolid) : mode === 'max' ? A.maxTerrain : A.comfortTerrain;
  const R = A.rise;
  if (rise > R[R.length - 1] + 1e-9) return 0;
  if (rise < R[0] - 1e-9) return mode === 'comfort' ? t[0] : t[0] + ((t[0] - t[1]) / (R[1] - R[0])) * (R[0] - rise);
  let j = 0;
  if (mode === 'max') {
    for (let k = 0; k < R.length; k++) if (R[k] <= rise + 1e-9) j = k; // next lower rise: more reach
  } else {
    j = R.findIndex((r) => r >= rise - 1e-9); // next higher rise: less reach
  }
  // a comfort table can dip below a harder neighbour (jitter): a lower bound never exceeds the easier entries
  if (mode === 'comfort') {
    let lo: number = t[j];
    for (let k = 0; k < j; k++) lo = Math.min(lo, t[k]);
    return lo;
  }
  let v: number = t[j];
  for (let k = j; k < t.length; k++) v = Math.max(v, t[k]);
  return v;
}

/**
 * WITH Phase: the highest lip (m above the LINE'S FOOT) a player can land on from a launch surface `launch` metres
 * above that foot (negative = below), at horizontal distance `dist` from the face — an UPPER bound for containment:
 * the larger of the two launch rows that bracket `launch` (the table is not monotone below the foot: a player
 * launched from below can reach the foot's own ground and top foot + 5.24 m from there), above +6 m the +6 row + the
 * excess (height comes 1 : 1 from the launch), below −4 m the −4 row; and in that row the largest value at the
 * distance grid point at or below `dist` or any farther one. −Infinity beyond 40 m. A hard line of height H above its
 * foot is safe from that surface when H > lipReachPhase(launch, dist) + LINE_TOP_MARGIN.
 */
export function lipReachPhase(launch: number, dist: number): number {
  const L = MOTOR_REACH.lipPhase;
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
