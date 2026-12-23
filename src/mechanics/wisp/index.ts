// WISPS (the Hollow Ronin's ghost ninjas): runtime actors of his fight, raised by his WispCoven. See wisp.ts.
// WRAITH (the mausoleum guard): standalone 3-life wisp guard. See wraith.ts.
export { createWraith, isWraith, WRAITH, WraithActor } from './wraith';
// In the garden's fourth act they are raised by GardenWisps. See battleWisp.ts.
export { ghostSpotOk, ghostStep, isWisp, WISP, WispActor, WispCoven, type Escort, type WispFlock, type WispHost } from './wisp';
export { GARDEN_WISP, GardenWisps, type GardenWispSpec } from './battleWisp';
