// Traversal envelope and body sizes the world is designed against.
// Layering rule: src/world/** imports only src/core/**, so the numbers below are COPIED from
// src/mechanics/shared/tuning.ts `REACH` (mechanics lead, shared v2 / 3D plan §2 and §6). Keep them in sync.
import { BODY_SIZE, CROUCH_HEIGHT, MAX_WALK_SLOPE_DEG } from '../core/contract';

/** Design limits (meters). Source: src/mechanics/shared/tuning.ts REACH. */
export const ENVELOPE = {
  autoStep: 0.4, // walked up without jumping (physics MoveOptions.stepHeight default)
  vault: 1.25, // vaulted at speed
  safeStep: 1.7, // single jump onto a ledge
  safeDoubleStep: 3.2, // jump + double jump
  ledgeGrabStep: 3.6, // single jump + ledge grab
  wallRunUpStep: 4.5, // wall run up + ledge grab, any wall
  safeRunGap: 4.5,
  safeSprintGap: 7,
  safeDoubleGap: 11, // sprint + double jump
  safeWallRunGap: 8, // along a wall
  shaftMinWidth: 2,
  shaftMaxWidth: 4.5,
  slideClearance: 1.15,
  standClearance: 1.9,
  walkSlopeDeg: 35, // design slope for routes (physics blocks above MAX_WALK_SLOPE_DEG)
  maxSlopeDeg: MAX_WALK_SLOPE_DEG,
} as const;

/** Stealth layout (tuning.ts COMBAT assassination geometry + NINJA vision, 3D plan §4). */
export const STEALTH_LAYOUT = {
  perchMin: 2.3, // perch top above the guard's feet
  perchMax: 9.7,
  perchHoriz: 2.5, // max horizontal distance from the patrol line / post
  visionRange: 16,
  visionHalfAngleDeg: 50,
} as const;

export const BODY = {
  player: BODY_SIZE.player,
  ninja: BODY_SIZE.ninja,
  shogun: BODY_SIZE.shogun,
  crouch: CROUCH_HEIGHT,
} as const;

/** Spawns / checkpoints / patrol points sit this far above the ground they rest on. */
export const FEET_LIFT = 0.02;
/** Minimum horizontal/vertical gap between two solids; smaller gaps wedge bodies. */
export const MIN_SOLID_GAP = 0.8;
/** Load-bearing solids (anything standing on the ground) must be sunk this deep into the terrain. */
export const MIN_SINK = 0.5;
/**
 * Tree colliders. Every pine / blossom / bamboo decor taller than SAPLING_H carries exactly one square 'trunk' solid
 * centred on it; the ink renderer builds the visible stem from that box, so what the player sees is what he hits.
 *   pine / blossom: half-width = clamp(0.04 × h, 0.18, 0.40) m  (h = DECOR_SIZE.h × scale; an 8.6 m pine → 0.34 m)
 *     h < 6 m  → not climbable, top at the crown's base: terrain + 0.45 × h  (no collision in the canopy)
 *     h ≥ 6 m  → climbable (jump onto it), top at the perch: terrain + 0.65 × h (inside the lower crown; stand on it)
 *   bamboo: one solid per CANE (a bamboo decor entry is one cane; canes of one clump share the solids' `group`):
 *     half-width = 0.05 + 0.035 × scale (a 0.14–0.2 m round cane), top = terrain + 0.85 × h, never climbable.
 * Saplings (h < 3 m) have no collider (drawn as bushes). Fallen trunks are tagged 'log', not 'trunk'.
 */
export const TREE = {
  saplingH: 3,
  climbH: 6,
  crownBaseRatio: 0.45,
  perchRatio: 0.65,
  bambooTopRatio: 0.85,
  /** Cane half-width = caneHalfBase + caneHalfPerScale × scale. */
  caneHalfBase: 0.05,
  caneHalfPerScale: 0.035,
  /** Minimum clear gap between a trunk and any other solid (a 0.7 m body always passes between two trees). */
  minGap: 1.2,
  /** Trunks keep at least this far (x/z) from the main route line, patrol legs, spawns and checkpoints. */
  laneClear: 1,
} as const;

export const treeHeight = (kind: string, scale: number): number => (DECOR_SIZE[kind]?.h ?? 8) * scale;
/** Half-width of a tree's trunk solid (see TREE). */
export function trunkHalfWidth(kind: string, scale: number): number {
  const v = kind === 'bamboo' ? TREE.caneHalfBase + TREE.caneHalfPerScale * scale : Math.min(0.4, Math.max(0.18, 0.04 * treeHeight(kind, scale)));
  return Math.round(v * 1000) / 1000;
}
/** Height of a tree's trunk solid above the terrain at its centre (see TREE). */
export function trunkRise(kind: string, scale: number): number {
  const h = treeHeight(kind, scale);
  return kind === 'bamboo' ? TREE.bambooTopRatio * h : h >= TREE.climbH ? TREE.perchRatio * h : TREE.crownBaseRatio * h;
}
export const trunkClimbable = (kind: string, scale: number): boolean => kind !== 'bamboo' && treeHeight(kind, scale) >= TREE.climbH;
export const TREE_KINDS = new Set(['pine', 'blossom', 'maple', 'bamboo']);

/**
 * Bamboo groves — SOFT: canes are drawn (decor) and hide you (the 'thicket' zones); they never block a body, a
 * projectile or a line of sight (no solids — the renderer bends them out of a body's way). Clumps of 1–3 canes, clump
 * centres BAMBOO.spacing apart (dense knots → thin fringes, a noise field), never denser than maxDensity over any
 * window × window square, meandering cane-free footpaths through each grove (along and across) and at least one
 * clearing per grove.
 */
export const BAMBOO = {
  /** Clump-centre spacing range (m): dense core → fringe (≥ 1.4 m between clump centres). */
  spacing: [1.4, 2.6] as [number, number],
  /** Minimum distance between the centres of two canes of DIFFERENT clumps (m); a clump's own canes stand ≤ 0.5 m apart. */
  caneGap: 0.9,
  /** Canes of one clump are within this of each other (m): the validator's clump rule. */
  clumpLink: 0.5,
  /** Canes per m², averaged over any window × window m square (1 m steps): never a wall of canes. */
  maxDensity: 0.7,
  window: 4,
  /** Width of the cane-free footpaths through a grove (and of the corridor the validator requires along and across it). */
  pathWidth: 1.6,
  /** Every grove has ≥ 1 clearing (≥ 2 in groves larger than 2 × clearingArea m²), radius in clearingR (≥ 2 m: 4 m across). */
  clearingArea: 200,
  clearingR: [2, 2.8] as [number, number],
  /** A grove is a thicket (needs zones) with ≥ thicketCanes canes, ≥ thicketMin × thicketMin m and one cane per thicketArea m². */
  thicketCanes: 12,
  thicketMin: 6,
  thicketArea: 16,
  /** Thicket zones cover ≥ this share of a thicket grove's canes. */
  zoneCover: 0.75,
  /** A thicket zone's top is at most this far above the lowest ground under it (it follows the local ground). */
  zoneMaxAboveGround: 5,
  /** Every zone holds at least one cane per this many m². */
  zoneArea: 16,
} as const;

import { TRUNK_COLUMN_HEIGHT, trunkBaseRadius } from './trunks';

/** Decor rocks have no collider: they stay pebbles at most this tall (bigger rocks are solids — the terrain coder's). */
export const DECOR_ROCK_MAX_H = 0.5;

/** Tags of solids that must stand on (and be sunk into) the terrain. */
/** A GREAT tree (decor tag 'great-tree': the camp's sakura, the island's tree): a thick round climbable trunk to its fork. */
/** A PLAIN trunk (the ascent: trees are for looks — "climbing them is not important"): a cylinder to the fork matching
 *  World Art's drawn trunk (2.65 × scale tall, radius 0.28 × scale), never climbable; a great tree's is its thick trunk
 *  (0.3 × scale) to ≤ 3.5 m. */
export const plainTrunk = (scale: number, great = false) =>
  great
    ? { half: Math.round(0.3 * scale * 1000) / 1000, rise: Math.round(Math.min(2.4 * scale, 3.5) * 1000) / 1000 }
    : { half: Math.round(0.28 * scale * 1000) / 1000, rise: Math.round(2.65 * scale * 1000) / 1000 };
/** A tree's collision column (trunks.ts, World Art's spec): base radius by drawn variant (0.30 × scale for a great
 *  tree), TRUNK_COLUMN_HEIGHT tall — the rule's half-width and rise. */
export const stumpTrunk = (scale: number, seed: number, great = false) => ({
  half: trunkBaseRadius('blossom', scale, seed, great ? 'great-tree' : undefined) as number,
  rise: TRUNK_COLUMN_HEIGHT,
});
export const greatTrunk = (scale: number) => ({ half: Math.round(0.3 * scale * 1000) / 1000, rise: Math.round(2.4 * scale * 1000) / 1000 });

export const GROUNDED_TAGS = new Set(['cliff', 'terrace', 'fort-wall', 'tower', 'house', 'trunk', 'pillar', 'wall', 'temple-step', 'temple-wall', 'temple-pillar', 'crimson-pillar', 'palisade', 'grave', 'shrine-wall', 'torii-post', 'ronin-post', 'temple-gate-post', 'shrine', 'ronin-shrine', 'crimson-pavilion', 'temple-hall-body']);

/**
 * Scale-1 decor sizes (meters) as drawn by the world-art renderer (rn/world-art src/render/world/{grove,forms}.ts).
 * h = height, w = footprint width. Used for scatter spacing and trunk heights.
 */
export const DECOR_SIZE: Record<string, { h: number; w: number }> = {
  pine: { h: 8.6, w: 9.4 },
  blossom: { h: 8.6, w: 9.4 },
  maple: { h: 8.6, w: 9.4 },
  bamboo: { h: 6.8, w: 4.1 },
  grass: { h: 0.92, w: 1.18 },
  reeds: { h: 1.48, w: 1.5 },
  rock: { h: 1.1, w: 1.72 },
  torii: { h: 5.2, w: 6 },
  lantern: { h: 2.2, w: 0.74 },
  stoneLantern: { h: 2.2, w: 0.74 },
  banner: { h: 3.8, w: 1 },
  house: { h: 4, w: 7.4 },
  pagoda: { h: 17.5, w: 7.4 },
  fence: { h: 1.16, w: 4.3 },
  boat: { h: 0.6, w: 4.8 },
  bridge: { h: 1.2, w: 4.5 },
  mist: { h: 9, w: 36 },
};

/** THE MOTOR'S RETURN POSE (mirrors `RETURN_POSE` in src/mechanics/shared/tuning.ts — src/world stays core-only; the POC's
 *  returnPose test asserts they are equal). The spawn, every checkpoint and every section start must satisfy it: the
 *  motor's hazard return falls back on them, and a level where none does makes that return lethal. */
export const RETURN_POSE_MIRROR = {
  radius: 0.35,
  height: 1.7,
  footprint: 0.9,
  killCutoffAbove: 2,
  minBoundsBelowGround: 3,
  supportReach: 0.3,
  solidCentreTol: 0.05,
  terrainNormalY: 0.8,
  terrainSampleDrop: 0.5,
  maxLift: 0.4,
  hazardMarginXZ: 0.5,
  hazardMarginY: 0.1,
  dryAbove: 0.02,
} as const;
