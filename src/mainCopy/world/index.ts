// World construction: pure Level data + builders (imports only src/core/**).
export { LevelBuilder, type SolidOpts, type SquadMember } from './builder';
export { fort, fortPadRect, type FortOpts, type FortResult } from './fort';
export { jitterGrid, tree, type TreeKind } from './forest';
export { BODY, DECOR_SIZE, ENVELOPE, STEALTH_LAYOUT } from './metrics';
export { fbm, ridged, valueNoise } from './noise';
export { AMBUSH_PERCHES, ambushBeam, BAMBOO_GROVES, bambooGroves, buildRiverValley, BLIND_VINES, GROVES, GUARDED_VINES, ROOF_ROWS, VALLEY_NAME, valleySites, type ValleyOptions, RIVER_HAZARD, CHECKPOINT_ROUTE_RADIUS, CHECKPOINTS, FLOOR_Y, GALLERY_ROUTE, MAIN_ROUTE, polyDist, REGIONS, routeLine, SHAFTS, type GapMove, type RouteMove, type RoutePoint } from './riverValley';
export { checkMainRoute, checkRoute, walkableReach } from './route';
export { bodyInWater } from './validate';
export { DEEP_MIN, deepWaterBoxes, HAZARD_CEILING, RiverIndex, WADE_MAX } from './water';
export { bridge, crate, house, lowWall, vinedBlock, VINE_DEPTH, VINE_WIDTH, type VineSpec, type BridgeOpts, type HouseOpts, type Side } from './structures';
export { PAINT, rectXZ, TerrainComposer, type Blend, type RectXZ } from './terrain';
export { landformsRespectSites, vineProblems, validateLevel, type ValidateOptions } from './validate';
export { NINJA_LINKS, roofGraph, roofProblems, type RoofRow, type GroundAccess, type LinkKind, type RoofGraph, type RoofLink, type RoofSurface } from './roofs';
export { SITES, SITE_HEIGHT_TOLERANCE, segRectDist, siteAt, siteDistance, siteRectDistance, siteTouching, type LandformCtx, type LandformHook, type Site, type SiteKind } from './sites';
export { bambooGrove, type BambooGrove, type Cane, type GroveSpec } from './forest';
export { BAMBOO, DECOR_ROCK_MAX_H } from './metrics';
// THE ASCENT (the game's run, plan §11): `buildAscent(seed)` → a complete Level (spawn, forts with gate / seal / shrine,
// classed spawns with boss / rest / watch, checkpoints, routes, pickups); `validateAscent(level)` → problems.
export { arenasOf, ASCENT, ASCENT_CHECKPOINTS, ASCENT_ROUTE, buildAscent, buildJourney, checkAscentRoute, validateAscent, type AscentOptions } from './ascent';
export { GREAT_TREE_RADIUS, TRUNK_BASE_RADII, TRUNK_COLUMN_HEIGHT, trunkBaseRadius, trunkVariantIndex } from './trunks';
export { FORECOURT, forecourtData } from './journey/palace/forecourt';
export { fortGraph } from './journey/palace/graph';
export type { FortGraph, FortLink, FortLinkKind, FortSpace, FortSpaceKind } from './journey/palace/graph';
