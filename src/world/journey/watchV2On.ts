// THE WATCH, second version (watchV2.ts): the climbable tower on the meadow east of the river, below the falls. On since map edition 9 (game/mapEdition.ts). OFF: nothing of it is built.
export const WATCH_V2_ON = { on: true };

/** The water wheel, for the renderer: undershot, it turns in the plane x = center.x, `paddleWidth` along the axle. No solid of its own.
 *  (In this file, which imports nothing: the shipped renderer takes it from here and leaves the builder's `watchV2.ts` out of the download.) */
export const WATCH_V2_WHEEL = { center: { x: 88.5, y: 55.2, z: 514.0 }, r: 5.8, paddleWidth: 1.8 } as const;
