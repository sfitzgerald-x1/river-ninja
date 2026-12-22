// THE NEW VALLEY's ORDER — the one place that says what runs when (the forest owner's rule), after the leg's other post-stretch
// jobs and before the hunters' forest:
//   the ground (`forestGround.ts`, already run by the stretch) → the bridges → THE LIFT → THE GORGE → the hillside by the climb → the lower
//   river's bed → THE HOLLOW behind the graves → THE BROKEN SHELVES in the west → the stone bridge → THE ROCK FACE by the landing → OUR ROCKS (the lookout, beside the climb, the cover) → THE STABLES before the gate → the hunt.
// What is placed at the old heights comes before the lift and rises with it (the palace too, when it joins); what is placed on
// the finished ground comes after.
import { liftArenas } from './ascent/arenaKit';
import type { PostStretchJob } from './ascent/journey';
import { addForestBridges, FOREST_BRIDGES, FOREST_BRIDGES_OF } from './forestBridges';
import { climbRocks } from './climbRocks';
import { openForestBrook } from './forestBrook';
import { joinGorgeRiver } from './gorgeRiver';
import { addStables } from './journey/stables';
import { NORTH_LIFT, northLift, valleyBanks } from './northLift';
import { snowRocks } from './snowRocks';
import { addStoneBridge, STONE_BRIDGE } from './stoneBridge';
import { gorgeEast, VALLEY_GORGE, valleyGorge } from './valleyGorge';
import { valleyHillside } from './valleyHillside';
import { valleyRecess } from './valleyRecess';
import { wadeRiver } from './valleyRiver';
import { valleyRock } from './valleyRock';
import { valleyShelf } from './valleyShelf';

export const newValleyAfterStretch: PostStretchJob = (level, parts, stretch) => {
  // (without the stretch there is no such valley: every step here is placed on the stretched ground — the one gate for them all)
  if (!NORTH_LIFT.on || !stretch) return;
  openForestBrook(level);
  valleyBanks(level);
  // (with the gorge, the upper crossing is the stone bridge: its ends are built on the finished rims)
  addForestBridges(level, VALLEY_GORGE.on ? FOREST_BRIDGES.filter((b) => b.z < NORTH_LIFT.z) : FOREST_BRIDGES, stretch);
  northLift(level, parts, stretch);
  // (the arenas' records keep their floors as plain numbers: the Shogun's goes up with his hall)
  liftArenas(level, NORTH_LIFT.z, NORTH_LIFT.dy);
  // (the bridges' record keeps its banks as plain numbers: the lifted one's go up with it)
  for (const b of FOREST_BRIDGES_OF.get(level) ?? []) if (b.box.min.z >= NORTH_LIFT.z) b.banks = [b.banks[0] + NORTH_LIFT.dy, b.banks[1] + NORTH_LIFT.dy];
  valleyGorge(level, stretch);
  // (the hill's foot is cut for the near bank's level pad by then)
  valleyHillside(level, stretch);
  joinGorgeRiver(level);
  // (its bed, waded: no place in it that a hunter cannot reach)
  wadeRiver(level);
  valleyRecess(level, stretch); // (the hollow in the rock face behind the graves: on the lift's finished ground, before the hunters are laid)
  valleyShelf(level, stretch); // (the two flat ledges in the west, broken into slabs of rock: upwards only)
  // (the stone bridge, on the finished rims)
  if (VALLEY_GORGE.on) addStoneBridge(level, { east: gorgeEast(VALLEY_GORGE.bridge.z) }, STONE_BRIDGE, stretch);
  valleyRock(level, stretch);
  // (OUR ROCKS, on the finished ground; before the stables, whose test counts what follows them)
  snowRocks(level, stretch); // (the lookout at the cliff's edge)
  climbRocks(level, stretch); // (the quick line beside the climb)
  addStables(level, parts, stretch);
};
