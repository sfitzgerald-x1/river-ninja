// THE WATCH's SWITCHES, in a file of their own that imports nothing: watchTower.ts, farBank.ts and gatesFork.ts all ask `watchBuilt`, so it
// must be there whichever of them loads first.

/** on or off (one feature: off, the journey is as before it) */
export const FAR_BANK_ON = { on: true };
/** on or off (one feature: off, the journey is as before it). The fork leads into the far bank's trail: it is built only with that */
export const GATES_FORK_ON = { on: true };
/** on or off (one feature with its changes to the left path and the far bank: off, the journey is as before it) */
export const WATCH_ON = { on: true };

/** THE WATCH IS BUILT: its tower, its meadow, its left path and its far bank, all of them or none. Ask it while the level is built, never
 *  as a module loads (tests turn the switches between two builds) */
export const watchBuilt = (): boolean => WATCH_ON.on && GATES_FORK_ON.on && FAR_BANK_ON.on;
