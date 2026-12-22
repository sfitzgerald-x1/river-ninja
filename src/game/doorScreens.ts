// The leaves of a boss arena's gate while they MOVE, for the camera only. The gate controller (core/gates.ts) makes a gate
// solid only once it is shut, and takes the solid away the moment it opens; the drawn leaves take their time both ways.
// Meanwhile the lens' ray would meet nothing: it would hang outside, the leaves would pass between it and the player, and it
// would jump in when they turn solid. So the lens takes the gate's box as shut for as long as the leaves move
// (`FollowOptions.screens`). The leaves also sweep into the court, so a second, deeper box keeps the lens out of their way
// there. Bodies, sight lines and shots never see these boxes.
import type { Screen } from '../core/camera';
import type { Fort, GameEvents } from '../core/contract';
import type { EventBus } from '../core/events';
import { GATE_SWING_S } from '../core/gates';
import type { Box3 } from '../core/math';

/** How far (m) the deeper screen reaches into the court from the gate's inner face. The leaves swing up to 2 m into the court:
 *  a lens that stops just inside the door hangs in their way, and one of them passes between it and him. */
export const COURT_REACH_M = 1.3;
/** The deeper screen never brings the lens nearer to his shoulder than this (m). While he is close to the door it would put the
 *  lens at his back, and a leaf passing for a moment is better than that in the first second of a boss fight. */
export const COURT_NEAREST_M = 1.75;

/** The gate's box, reaching COURT_REACH_M into the court: along its thin horizontal axis, toward the court's middle. */
function intoCourt({ min, max }: Box3, court: Box3): Box3 {
  const axis = max.x - min.x < max.z - min.z ? 'x' : 'z';
  if (court.min[axis] + court.max[axis] >= min[axis] + max[axis]) return { min, max: { ...max, [axis]: max[axis] + COURT_REACH_M } };
  return { min: { ...min, [axis]: min[axis] - COURT_REACH_M }, max };
}

interface Door {
  /** The gate's own box, and the one that reaches into the court. */
  screens: readonly [Screen, Screen];
  /** Seconds its leaves take to swing open. */
  swing: number;
  /** Shut, or on its way there: only then does an opening move the leaves. */
  shut: boolean;
  /** The lens stops at them before this sim time (Infinity: until its next event). */
  until: number;
}

export class DoorScreens {
  private readonly doors = new Map<number, Door>();
  private readonly list: Screen[] = [];

  constructor(
    events: EventBus<GameEvents>,
    forts: readonly Fort[],
    private readonly clock: () => number,
  ) {
    for (const f of forts) if (f.gate) this.doors.set(f.id, { screens: [{ box: f.gate }, { box: intoCourt(f.gate, f.courtyard), nearest: COURT_NEAREST_M }], swing: f.gateCloseTime ?? GATE_SWING_S, shut: false, until: -Infinity });
    events.on('gate', ({ fortId, closed, closeIn, seal }) => {
      const door = seal ? undefined : this.doors.get(fortId); // (a seal is the arena's other door)
      if (!door) return;
      if (closed) door.until = -Infinity; // a solid from now on: the camera's ray meets it
      else if (closeIn !== undefined) door.until = Infinity;
      else if (door.shut) door.until = this.clock() + door.swing;
      door.shut = closed || closeIn !== undefined;
    });
  }

  /** The screens of the gates the lens must take as shut now, though they are not solid: two for each. The same array every
   *  time, valid until the next call. */
  screens(): readonly Screen[] {
    let n = 0;
    if (this.doors.size) {
      const now = this.clock();
      for (const door of this.doors.values()) {
        if (now >= door.until) continue;
        this.list[n++] = door.screens[0];
        this.list[n++] = door.screens[1];
      }
    }
    if (this.list.length !== n) this.list.length = n;
    return this.list;
  }
}
