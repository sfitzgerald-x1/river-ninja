// I-1 (ii): K3, THE ARROW WALK, and W3, THE ARCHERS' GALLERY over it; the garden's south wall and G3's gatehouse (its passage
// open) — fortress v2, stretched coordinates, every gate OPEN. The lane (z 823.5 … 828, floor 68) runs from G-D's exit east to
// G3; W3 (70.5) stands on its north side against the garden's south wall, its two flights inside its own footprint (the lane
// keeps its 4.5 m). End walls seal the lane's two ends from the pockets beyond (west: the sealed pocket; east: the strip under
// the gorge's spine). Heights: the garden's south wall 81 (the pagoda's ring 72.8 is within reach), 86.2 east of x 24 within
// reach of the gorge's spine, G3's tower included; the lane's end walls 80 (west) and 86.2 (east).
import type { Level, Solid } from '../../../core/contract';
import { LADDER, PalaceBuilder } from './kit';

export const ARROW_WALK = {
  lane: { x0: -40, x1: 40, z0: 823.5, z1: 828 },
  w3: { x0: -30, x1: 28, z0: 828, z1: 831.5, westFlight: 3.3, eastFlight: { x: 16, z1: 830 } },
  gardenWall: { z0: 831.5, z1: 833, x0: -62, spineFrom: 24, x1: 61.5 },
  g3: { x0: 28, x1: 36, z0: 831.5, z1: 836.5, passage: [30, 34] as [number, number], head: 72.5 },
  ends: { west: [-41, -40] as [number, number], east: [40, 41] as [number, number] },
};

/** the rim's ground stands over the wall's top here */
const ends = (b: PalaceBuilder, x: number, z0: number, z1: number, top: number) => b.low(x, z0, x + 1, z1) >= top - 0.5;

export function buildArrowWalk(level: Level): Solid[] {
  const A = ARROW_WALK;
  const b = new PalaceBuilder(level);
  const W = LADDER.barrier, P = LADDER.barrierPagoda, S = LADDER.barrierSpine, deck = LADDER.deck;
  const G = A.gardenWall, g3 = A.g3;
  // THE GARDEN's SOUTH WALL: west to the rim, 81 to x 24, G3's tower, 86.2 from its east jamb to the x 62 wall
  let wx = A.ends.west[0];
  while (wx > G.x0 && !ends(b, wx - 1, G.z0, G.z1, P)) wx -= 1;
  b.block(wx, G.z0, G.spineFrom, G.z1, P, 'stone', 'court-wall');
  b.block(G.spineFrom, G.z0, g3.x0, G.z1, S, 'stone', 'court-wall');
  b.block(g3.x1, G.z0, G.x1, G.z1, S, 'stone', 'court-wall');
  // G3's GATEHOUSE: a closed tower to 86.8 over its passage, 0.6 m over the walls beside it: too wide for a coping (open; its barred
  // doors are I-2's)
  b.block(g3.x0, g3.z0, g3.passage[0], g3.z1, LADDER.thickG3, 'stone', 'gatehouse');
  b.block(g3.passage[1], g3.z0, g3.x1, g3.z1, LADDER.thickG3, 'stone', 'gatehouse');
  b.slab(g3.passage[0], g3.head, g3.z0, g3.passage[1], LADDER.thickG3, g3.z1, 'stone', 'lintel');
  // THE LANE's END WALLS: west (80) from the lane's south wall to the garden's; east (86.2, under the spine)
  b.block(A.ends.west[0], A.lane.z0, A.ends.west[1], G.z0, W, 'stone', 'court-wall');
  b.block(A.ends.east[0], A.lane.z0, A.ends.east[1], G.z0, S, 'stone', 'court-wall');
  // W3, THE ARCHERS' GALLERY (70.5): its west flight up along x at its west end; its east flight a recess on its lane side at
  // x 16 (the deck runs on behind it, 1.5 m wide); a broken parapet on its lane side, skipping the flights
  const w3 = A.w3;
  const wTop = w3.x0 + w3.westFlight;
  b.stair('+x', w3.x0, wTop, w3.z0, w3.z1, deck, 'walk-stair');
  const e = w3.eastFlight;
  const [r0, r1] = [e.x - 1.62, e.x + 1.62];
  b.block(wTop, w3.z0, r0, w3.z1, deck, 'stone', 'walk-deck');
  b.block(r0, e.z1, r1, w3.z1, deck, 'stone', 'walk-deck');
  b.stair('-x', r0, r1, w3.z0, e.z1, deck, 'walk-stair');
  b.block(r1, w3.z0, w3.x1, w3.z1, deck, 'stone', 'walk-deck');
  b.merlons(true, wTop, w3.x1, w3.z0, w3.z0 + 0.4, deck, [[r0, r1]]);
  return b.added;
}
