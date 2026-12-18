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
} as const;
