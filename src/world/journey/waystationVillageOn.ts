// THE WAYSTATION IS A VILLAGE (the user's review, 2026-12-23): seven houses round an open square with its fire in the middle, and a low
// fence round it with openings for the road (waystationVillage.ts, on the finished level). Off: the four houses as before, the fire where `CAMPFIRES_OPEN` puts it.
export const WAYSTATION_VILLAGE_ON = { on: true };
/** the village's ground (x, z): no tree and no undergrowth in it, neither the terrain's nor the far bank's (farBank.ts): both are planted, then cleared */
export const WAYSTATION_VILLAGE = { x0: 22, z0: 363.5, x1: 66, z1: 401.5 } as const;
export const inWaystationVillage = (x: number, z: number): boolean =>
  WAYSTATION_VILLAGE_ON.on && x >= WAYSTATION_VILLAGE.x0 && x <= WAYSTATION_VILLAGE.x1 && z >= WAYSTATION_VILLAGE.z0 && z <= WAYSTATION_VILLAGE.z1;
