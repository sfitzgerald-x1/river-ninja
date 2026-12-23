// THE PALACE AT ITS OWN HEIGHTS, for the tests that only measure the building: its constants (`LADDER`, `WEST`, `FORECOURT` …) keep the
// heights it is built at, and the new valley then raises the whole of it in one piece (`northLift.ts`). That it is one piece is `lift.test.ts`.
import { NORTH_LIFT } from '../../northLift';

/** Builds a level with the palace at its own heights: the valley's lift is off for this build and put back afterwards, also after an error. */
export function asBuilt<T>(build: () => T): T {
  const was = NORTH_LIFT.on;
  NORTH_LIFT.on = false;
  try {
    return build();
  } finally {
    NORTH_LIFT.on = was;
  }
}
