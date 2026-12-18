// World construction: pure Level data + builders (imports only src/core/**).
export { LevelBuilder, type SolidOpts, type SquadMember } from './builder';
export { fort, fortPadRect, type FortOpts, type FortResult } from './fort';
export { jitterGrid, tree, type TreeKind } from './forest';
export { BODY, DECOR_SIZE, ENVELOPE, STEALTH_LAYOUT } from './metrics';
export { fbm, ridged, valueNoise } from './noise';
export { AMBUSH_PERCHES, ambushBeam, buildRiverValley, valleySites, type ValleyOptions, RIVER_HAZARD, CHECKPOINT_ROUTE_RADIUS, CHECKPOINTS, FLOOR_Y, GALLERY_ROUTE, MAIN_ROUTE, polyDist, REGIONS, routeLine, SHAFTS, type GapMove, type RouteMove, type RoutePoint } from './riverValley';
export { checkMainRoute, checkRoute, walkableReach } from './route';
export { bodyInWater } from './validate';
export { DEEP_MIN, deepWaterBoxes, HAZARD_CEILING, RiverIndex, WADE_MAX } from './water';
export { bridge, crate, house, lowWall, type BridgeOpts, type HouseOpts, type Side } from './structures';
export { PAINT, rectXZ, TerrainComposer, type Blend, type RectXZ } from './terrain';
export { landformsRespectSites, validateLevel, type ValidateOptions } from './validate';
export { NINJA_LINKS, roofGraph, roofProblems, type GroundAccess, type LinkKind, type RoofGraph, type RoofLink, type RoofSurface } from './roofs';
export { SITES, SITE_HEIGHT_TOLERANCE, siteAt, siteDistance, siteTouching, type LandformCtx, type LandformHook, type Site, type SiteKind } from './sites';
