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
 *   bamboo: one solid per clump around its core of four canes (drawn at 0.45 × scale from the centre, src/render/world
 *     trees.ts `cane`): half-width = 0.5 × scale, top = terrain + 0.85 × h, never climbable (a clump, not a trunk).
 * Saplings (h < 3 m) have no collider (drawn as bushes). Fallen trunks are tagged 'log', not 'trunk'.
 */
export const TREE = {
  saplingH: 3,
  climbH: 6,
  crownBaseRatio: 0.45,
  perchRatio: 0.65,
  bambooTopRatio: 0.85,
  bambooHalfPerScale: 0.5,
  /** Minimum clear gap between a trunk and any other solid (a 0.7 m body always passes between two trees). */
  minGap: 1.2,
  /** Trunks keep at least this far (x/z) from the main route line, patrol legs, spawns and checkpoints. */
  laneClear: 1,
} as const;

export const treeHeight = (kind: string, scale: number): number => (DECOR_SIZE[kind]?.h ?? 8) * scale;
/** Half-width of a tree's trunk solid (see TREE). */
export function trunkHalfWidth(kind: string, scale: number): number {
  const v = kind === 'bamboo' ? TREE.bambooHalfPerScale * scale : Math.min(0.4, Math.max(0.18, 0.04 * treeHeight(kind, scale)));
  return Math.round(v * 1000) / 1000;
}
/** Height of a tree's trunk solid above the terrain at its centre (see TREE). */
export function trunkRise(kind: string, scale: number): number {
  const h = treeHeight(kind, scale);
  return kind === 'bamboo' ? TREE.bambooTopRatio * h : h >= TREE.climbH ? TREE.perchRatio * h : TREE.crownBaseRatio * h;
}
export const trunkClimbable = (kind: string, scale: number): boolean => kind !== 'bamboo' && treeHeight(kind, scale) >= TREE.climbH;
export const TREE_KINDS = new Set(['pine', 'blossom', 'maple', 'bamboo']);

/** Tags of solids that must stand on (and be sunk into) the terrain. */
export const GROUNDED_TAGS = new Set(['cliff', 'terrace', 'fort-wall', 'tower', 'house', 'trunk', 'pillar', 'wall']);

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
