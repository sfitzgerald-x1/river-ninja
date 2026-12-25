// THE GRAVEYARD's ONE SWITCH, in a file that imports nothing: the forest's design, World Terrain's hollow and the graveyard itself all follow
// it, and none of them has to import another for it. `MOURNERS.on` (mourners.ts) is this value.
// OFF: no stone, no hollow in the rock, no clearing and no way in; the trails end on the far bank as they did before, bamboo over the rest.
export const GRAVEYARD = { on: true };

// The two shapes of the place the renderer draws its ground by, here so that the shipped game does not download the builder
// (`mourners.ts` and the forest's design behind it) for them. `MOURNERS.oval` and `MOURNERS.hollow` are these.
/** the clearing: its middle, and half its size each way */
export const GRAVEYARD_OVAL = { x: 98, z: 563, rx: 12, rz: 17 };
/** the hollow in the rock: how far east its floor reaches, row by row [z, x] */
export const GRAVEYARD_HOLLOW = [[552, 112], [554, 116], [556, 118], [558, 122], [560, 122], [562, 122], [564, 122], [566, 122], [568, 118], [570, 116], [572, 114], [574, 112]] as readonly (readonly [z: number, x: number])[];
