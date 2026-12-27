// AUTUMN, WIDER (`AUTUMN_WIDER_ON`): the old audience hall, the strip west of it as far as winter's west wall and the old Arrow Walk lane are one flat court with autumn's quarter, x -57 to 28.5
// and z 823.5 to 853. The shell only: walls, floor and autumn's gate. The pagoda stays where it is.
// Stretched coordinates, at the heights the palace is built at. Numbers and the switch only, nothing imported but a type: the ground, the plan's readers and the builders all read them here.
//
// IT NEEDS THE TUNNEL (`YARD_TUNNEL_ON`), whose west side closes the court in the east.
import type { P2 } from './gardenPlan';

export const AUTUMN_WIDER_ON = { on: true };

export const AUTUMN_WIDER = {
  /** the court's faces: its west wall's, the drill yard's north wall's and the tunnel's */
  x0: -57, z0: 823.5, x1: 28.5,
  /** THE NEW WEST WALL, flush with winter's (`WEST.west`), up to where that one begins. 82.5 = 11.1 m over the maple hall's 71.4 gallery (≥ 10.8 Phase rule). South of `z0` its corner is the yard's north wall */
  west: { x0: -58, x1: -57, z1: 853, top: 82.5 },
  /** THE DRILL YARD's NORTH WALL, z 822 to 823.5, from the west wall's outer face to the tunnel; the masses before it (G-D's old house, autumn's gate) are as high */
  northTop: 84,
  /** AUTUMN's GATE stands in the yard's north rampart (W2), which it cuts in two: closed stone from the yard's floor up. `open`: its passage, up to `head`; `back`: the inner face of the wall behind the room */
  gate: { x0: 12, x1: 19, z0: 818.5, back: 819.1, open: [12.5, 18.5] as [number, number], head: 71.9 },
  /** the ground: the grid's first row in the court, the row under the yard's north wall, and how far east both go (the brook and the tunnel lie beyond) */
  ground: { z0: 824, footZ: 822, footX1: -40, x1: 28 },
} as const;

/** WITH THE SWITCH OFF: autumn's gate and its two ways down the wall as they were, on the wall that steps forward (`stretch`, gardenDoors.ts) */
export const NARROW_AUTUMN = {
  door: { group: 3 as const, at: [15.5, 839] as P2, into: '+z' as const, leaf: -4.5, room: 7, back: 0.5, side: undefined, forward: { x0: 7, x1: 26 } },
  descents: { A1: [4, 833], A2: [22.6, 839] } as Partial<Record<string, P2>>,
};
