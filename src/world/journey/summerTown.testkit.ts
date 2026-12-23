// THE WALLED VILLAGE's SWITCHES FOR TESTS (TEST CODE): the village and the two grounds it stands on, on or off together, as it refuses to be
// built on half of them (summerTown.ts). The maze outside and the wood inside the walls are off either way: a test that wants one turns it
// on itself, after this.
import { FALLS_HILL_ON } from '../fallsHill';
import { RING_GROUND_ON } from '../ringGround';
import { SUMMER_WOOD_ON } from './summerFights';
import { SUMMER_SIDE_ON } from './summerSide';
import { SUMMER_TOWN_ON } from './summerTown';

/** Sets them, and returns the way back: every switch to what it WAS, whatever a test did to it in between. (Called twice: undo the later one first) */
export function townSwitches(on: boolean): () => void {
  const all = [RING_GROUND_ON, FALLS_HILL_ON, SUMMER_TOWN_ON, SUMMER_WOOD_ON, SUMMER_SIDE_ON];
  const was = all.map((s) => s.on);
  RING_GROUND_ON.on = FALLS_HILL_ON.on = SUMMER_TOWN_ON.on = on;
  SUMMER_WOOD_ON.on = SUMMER_SIDE_ON.on = false;
  return () => all.forEach((s, k) => void (s.on = was[k]));
}
