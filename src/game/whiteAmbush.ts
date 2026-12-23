// THE WHITE NINJAS ARE A TRUE AMBUSH (the user: "the white ninjas should not show their line of sight/attacking region. I
// want it to be a true ambush"; everywhere: the forest, the road ambushes and the palace). Two halves that only work
// together: nothing is drawn for them (render), and they arrive inside the camera's view, so he can see them do it
// (mechanics). Those layers may not import each other, so this is THE ONLY PLACE that sets either switch
// (whiteAmbush.test.ts scans for others): neither may ever be on alone.
import { WHITE_ARRIVAL } from '../mechanics/phantom/appear';
import { WHITE_AMBUSH } from '../render/vfx/whiteAmbush';

export function setTrueAmbush(on: boolean): void {
  WHITE_ARRIVAL.inView = on;
  WHITE_AMBUSH.on = on;
}

/**
 * OFF until the forest's hunters come: the first half silences every white ninja, the second governs only those without a court of their
 * own, and on today's level there is none. With it on, the palace's whites and two in leg 3 came unseen AND unannounced. The Mechanics
 * Lead: the two halves never part. A practice start with ?ambush=1 turns it on, to look at it.
 */
export function trueAmbushFor(practice: boolean, params: URLSearchParams): boolean {
  return practice && params.get('ambush') === '1';
}
