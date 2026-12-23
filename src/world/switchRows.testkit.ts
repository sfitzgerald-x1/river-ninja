// THE ROWS OF palaceOff.test.ts AND lateHooks.test.ts, ONE SMALL FILE EACH (`later/`, `lateHooks/`): the tests collect them by glob. So a new switch or
// a new ground edit adds a file and touches no list, and two level changes do not meet.

/** `later/<SWITCH>.ts`: a feature newer than the pins of palaceOff.test.ts. Off where a pin is compared; and it alone must change the level */
export interface LaterEntry {
  /** the switch's own name */
  name: string;
  sw: { on: boolean };
}

/** `lateHooks/<edit>.ts`: a ground edit with a switch, and the least it must move on seed 1 (about three quarters of what lateHooks.test.ts prints) */
export interface LateHookEntry {
  name: string;
  on: { on: boolean };
  /** the least number of points that must change */
  points: number;
  /** the least of the largest change, m */
  by: number;
}

/** what an eager glob found, in the order of the names (by code unit: the same on every machine) */
export const collectRows = <E extends { name: string }>(found: Record<string, { default: E }>): E[] =>
  Object.values(found).map((m) => m.default).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
