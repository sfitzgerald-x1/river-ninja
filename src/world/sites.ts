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
  | 'crossing'; // a river crossing (bridge, ford, stepping rocks)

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

/** Does a box's x/z footprint touch any site? Returns the site, or null. */
export function siteTouching(sites: readonly Site[], b: Box3): Site | null {
  for (const s of sites) {
    // nearest point of the box to the site's shape: test the box corners, centre and the shape's own points
    const pts: [number, number][] = [
      [b.min.x, b.min.z],
      [b.max.x, b.min.z],
      [b.min.x, b.max.z],
      [b.max.x, b.max.z],
      [(b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2],
    ];
    if (pts.some(([x, z]) => siteDistance(s, x, z) <= 0)) return s;
    const own: [number, number][] = s.rect ? [[(s.rect.x0 + s.rect.x1) / 2, (s.rect.z0 + s.rect.z1) / 2]] : (s.line ?? []);
    if (own.some(([x, z]) => x >= b.min.x - s.margin && x <= b.max.x + s.margin && z >= b.min.z - s.margin && z <= b.max.z + s.margin)) return s;
  }
  return null;
}
