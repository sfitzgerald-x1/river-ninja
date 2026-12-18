// World construction: pure Level data + builders (imports only src/core/**).
export { LevelBuilder, type SolidOpts, type SquadMember } from './builder';
export { fort, fortPadRect, type FortOpts, type FortResult } from './fort';
export { jitterGrid, tree, type TreeKind } from './forest';
export { BODY, DECOR_SIZE, ENVELOPE, STEALTH_LAYOUT } from './metrics';
export { fbm, ridged, valueNoise } from './noise';
export { buildRiverValley, FLOOR_Y, MAIN_ROUTE, polyDist, REGIONS } from './riverValley';
export { bridge, crate, house, lowWall, type BridgeOpts, type HouseOpts, type Side } from './structures';
export { PAINT, rectXZ, TerrainComposer, type Blend, type RectXZ } from './terrain';
export { validateLevel, type ValidateOptions } from './validate';
