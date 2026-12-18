// The seam between the valley ASSEMBLY (riverValley.ts: sites, structures, spawns, zones) and the TERRAIN-VARIETY
// pass (landforms.ts: outcrops, boulders, ravines, overhangs, arches, rapids rocks). The landform module imports only
// these types and helpers, never the assembly.
import type { River } from '../core/contract';
import type { Box3, Rng } from '../core/math';
import type { LevelBuilder } from './builder';
import type { RectXZ, TerrainComposer } from './terrain';

export type SiteKind =
  | 'pad' // a flattened site: village, terraces, bench, forts, shafts, pits, abutments, checkpoint / start spots
  | 'route' // the main-route corridor (each leg)
  | 'lane' // a patrol leg
  | 'post' // an enemy post / spawn
  | 'vine' // the foot of a vine climb
  | 'roof-access' // where the player gets onto the roofs (crates, gable ends)
  | 'crossing' // a river crossing (bridge, ford, stepping rocks), the moat
  | 'view'; // a sight corridor (the approach to the fort): terrain there may not rise into the line of sight

/** A keep-out shape: an x/z rectangle or a polyline, grown by `margin`. */
export interface Site {
  kind: SiteKind;
  name: string;
  rect?: RectXZ;
  line?: [number, number][];
  margin: number;
}

/**
 * What a landform pass may rely on. `rng` is a dedicated stream forked from the seed: drawing from it never shifts the
 * assembly's own random sequence. The rule: OUTSIDE every site anything goes; INSIDE a site (with its margin) terrain
 * heights may not change by more than 0.2 m and no solid may be placed.
 */
export interface LandformCtx {
  rng: Rng;
  sites: readonly Site[];
  river: River;
  bounds: Box3;
}

export interface LandformHook {
  /** Called once after the base relief and every pad, before the river is carved. */
  shapeTerrain?(tc: TerrainComposer, ctx: LandformCtx): void;
  /** Called once after every structure and tree trunk is placed (so rocks avoid them), before zones and validation. */
  placeRocks?(b: LevelBuilder, ctx: LandformCtx): void;
}

/** The valley's sites, filled by the assembly (riverValley.ts `valleySites`). */
export const SITES: Site[] = [];

/** Height change a landform pass may make inside a site. */
export const SITE_HEIGHT_TOLERANCE = 0.2;

function segDist(ax: number, az: number, bx: number, bz: number, x: number, z: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
  return Math.hypot(x - (ax + dx * t), z - (az + dz * t));
}

/** Distance (x/z) from a point to a site's shape (0 inside a rectangle), minus its margin: ≤ 0 means inside the site. */
export function siteDistance(s: Site, x: number, z: number): number {
  let d = Infinity;
  if (s.rect) {
    const r = s.rect;
    d = Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1));
  }
  if (s.line) {
    const l = s.line;
    if (l.length === 1) d = Math.min(d, Math.hypot(x - l[0][0], z - l[0][1]));
    for (let i = 0; i + 1 < l.length; i++) d = Math.min(d, segDist(l[i][0], l[i][1], l[i + 1][0], l[i + 1][1], x, z));
  }
  return d - s.margin;
}

/** The first site containing x/z (with its margin), or null. */
export function siteAt(sites: readonly Site[], x: number, z: number): Site | null {
  for (const s of sites) if (siteDistance(s, x, z) <= 0) return s;
  return null;
}

/** Distance (x/z) from segment a–b to an axis-aligned rectangle; 0 when the segment touches or crosses it. Exact. */
export function segRectDist(ax: number, az: number, bx: number, bz: number, r: { x0: number; z0: number; x1: number; z1: number }): number {
  const inside = (x: number, z: number) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
  if (inside(ax, az) || inside(bx, bz)) return 0;
  // does the segment cross one of the rectangle's edges?
  const cross = (px: number, pz: number, qx: number, qz: number) => {
    const d = (bx - ax) * (qz - pz) - (bz - az) * (qx - px);
    if (Math.abs(d) < 1e-12) return false;
    const t = ((px - ax) * (qz - pz) - (pz - az) * (qx - px)) / d;
    const u = ((px - ax) * (bz - az) - (pz - az) * (bx - ax)) / d;
    return t >= 0 && t <= 1 && u >= 0 && u <= 1;
  };
  if (cross(r.x0, r.z0, r.x1, r.z0) || cross(r.x1, r.z0, r.x1, r.z1) || cross(r.x1, r.z1, r.x0, r.z1) || cross(r.x0, r.z1, r.x0, r.z0)) return 0;
  const pt = (x: number, z: number) => Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1));
  let d = Math.min(pt(ax, az), pt(bx, bz));
  for (const [cx, cz] of [
    [r.x0, r.z0],
    [r.x1, r.z0],
    [r.x0, r.z1],
    [r.x1, r.z1],
  ])
    d = Math.min(d, segDist(ax, az, bx, bz, cx, cz));
  return d;
}

/** Exact distance (x/z) from a rectangle to a site's shape (0 when they touch or overlap), minus the site's margin. */
export function siteRectDistance(s: Site, r: { x0: number; z0: number; x1: number; z1: number }): number {
  let d = Infinity;
  if (s.rect) d = Math.hypot(Math.max(s.rect.x0 - r.x1, 0, r.x0 - s.rect.x1), Math.max(s.rect.z0 - r.z1, 0, r.z0 - s.rect.z1));
  if (s.line) {
    const l = s.line;
    if (l.length === 1) d = Math.min(d, segRectDist(l[0][0], l[0][1], l[0][0], l[0][1], r));
    for (let i = 0; i + 1 < l.length; i++) d = Math.min(d, segRectDist(l[i][0], l[i][1], l[i + 1][0], l[i + 1][1], r));
  }
  return d - s.margin;
}

/** Does a box's x/z footprint touch any site (exactly: rectangle–rectangle and segment–rectangle)? The site, or null. */
export function siteTouching(sites: readonly Site[], b: Box3): Site | null {
  const r = { x0: b.min.x, z0: b.min.z, x1: b.max.x, z1: b.max.z };
  for (const s of sites) if (siteRectDistance(s, r) <= 0) return s;
  return null;
}
