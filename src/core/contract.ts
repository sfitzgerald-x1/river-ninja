/**
 * RIVER NINJA — SHARED INTERFACE CONTRACT (3D)
 * ============================================
 * Owned by the captain. Workers MUST NOT edit this file (or anything in src/core/**).
 * Need a change? Send the captain the exact diff you want and why; the captain lands it on `main`
 * and tells everyone.
 *
 * The game is a fast THIRD-PERSON 3D parkour action game in a sumi-e / ink-wash style, rendered with
 * Three.js. The player explores an open 3D river valley.
 *
 * Conventions
 * - Units: METERS and SECONDS. Right-handed, +Y is UP. Gravity is -Y.
 * - Yaw: radians around +Y. yaw 0 faces +Z, yaw PI/2 faces +X. Use math.ts `forwardFromYaw` / `rightFromYaw` /
 *   `yawOf` — never hand-roll the trig.
 * - Entity position `pos` = FEET (bottom-centre of the body capsule).
 * - The simulation runs at a fixed 60 Hz step (FIXED_DT); rendering interpolates.
 *
 * Layering (who may import what):
 *   core      <- everyone (core may import three only in core/three.ts / core/greybox.ts)
 *   mechanics <- game, poc      (mechanics NEVER imports three, render or ui — it is pure simulation)
 *   world     <- game, poc      (pure Level data + builders; no three, no mechanics)
 *   render/ui <- game, poc      (may import three; never imports mechanics — reads *View data + events only)
 *   game      <- the integrated build (captain)
 * The seam between SYSTEMS and VISUALS is:
 *   1. `CharacterView` / `ProjectileView` / `HudView` snapshots (pure data, rebuilt every frame),
 *   2. `GameEvents` emitted on the `EventBus` (swipes, hits, dodges …) that VFX/UI/audio react to,
 *   3. `Level` data that physics, AI and the world renderer all read.
 */

import type { Box3, Vec2, Vec3 } from './math';

export const FIXED_DT = 1 / 60;
export const GRAVITY = 32; // m/s², deliberately "gamey" (snappy jumps)

export type Faction = 'player' | 'enemy';
export type CharacterKind = 'player' | 'ninja' | 'shogun';
/**
 * Enemy ninja classes (user, 2026-12-18: "variance and class differences"):
 *  - 'blade'   — the default red ninja: sword squads (lunge + slash)
 *  - 'archer'  — ranged: bow (and shurikens), keeps distance, guards climbing routes / wall-walks / perches
 *  - 'phantom' — ink assassin: after spotting the player it vanishes in an ink swipe and re-appears out of sight
 *                (behind / above / flank) to strike — see GameEvents.teleport
 */
export type NinjaClass = 'blade' | 'archer' | 'phantom' | 'heavy' | 'bandit' | 'wisp' | 'berserker' | 'wanderer' | 'lieutenant' | 'sorcerer' | 'sorceress';
// 'sorceress' — the mini-boss on the sorcerer's class (user, 2026-12-23): a ward turns shurikens and Ink Fire, never the blade.
//                Look, spells and numbers: docs/mechanics/sorceress.md.
// 'wanderer' — the ronin (user, 2026-12-22): a lone duelist in a straw hat, an ordinary enemy (the BOSS is 'hollowRonin').
//              A draw slash from a distance that cuts as he slides past, a frontal guard (CharacterView.guard) that stops
//              light blows unless he is staggered, and a shuriken for a player who runs away.
// 'lieutenant' — the bandits' leader, first gatekeeper of the sakura maze, met with two bandits. One warned wide swing to
//                read, and between attacks a RAISED GUARD (view().guard) that light swings bounce off and one heavy
//                stroke breaks: he teaches the key the ronin after him requires.
// 'sorcerer' — a robed fire caster (user, 2026-12-22 and 23): takes off when he notices the player, hangs 3 m up at one height for the
//              whole fight, 8 to 12 m away, where an ordinary jump brings the sword to him. After every spell he hangs still and charges
//              his staff for the next: a fan of three bolts, or a closing ring for a player who does not see him. A light blow or a
//              shuriken sets the charge back a little; only a blow with weight (a drop attack, Ink Fire) breaks it. Six shurikens fell him.
// 'wisp' — a ghost ninja of the Hollow Ronin's fight (user, 2026-12-20: "wisp enemies, that are ghost ninjas - give them a
//          bit of a unique design … They will spawn in the ronin fight and assist"). A runtime actor (never a level spawn,
//          never counted as a kill): it RISES (marked on the ground first, AnimState 'rise') and drifts rather than walks;
//          light and fragile; its one attack is a marked strike ('wispStrike'); it fades out ('dissolve') when killed or
//          when the fight ends. Characters draws a look distinct from the phantom and the Ronin.
// 'berserker' — a lean brute with two cleavers (user, 2026-12-22: "to prep you for bandit king"): the King's rush, leaping
//               chop and cleaver combo in a smaller form, each ending in an opening. Alone or in a turn-taking pair.
// 'heavy' — blue-armoured samurai foot soldier (user, 2026-12-18): heavy samurai armour, large two-handed katana (nōdachi),
//           slow, heavy telegraphed attacks that cost 2 hearts (pips); guards fort fronts / gates. Not stealthy, not a climber.

// ---------------------------------------------------------------------------
// Body sizes (vertical capsule, feet at pos). Collision uses an axis-aligned box of
// half-width `radius` in x/z and height `height`. Renderers should model characters to fit.
// ---------------------------------------------------------------------------
export const BODY_SIZE: Record<CharacterKind, { radius: number; height: number }> = {
  player: { radius: 0.35, height: 1.7 },
  ninja: { radius: 0.35, height: 1.7 },
  shogun: { radius: 0.85, height: 2.9 },
};
/** Player body height while crouched / sneaking / sliding. */
export const CROUCH_HEIGHT = 1.05;

// ---------------------------------------------------------------------------
// INPUT
// ---------------------------------------------------------------------------
/**
 * Logical actions. CONTROL RULE (user requirement): the mouse aims/looks with the right hand, so EVERY action must be
 * reachable with the LEFT hand around WASD, plus mouse-button "context click" alternatives. Never bind a gameplay action
 * only to a right-hand key. Default bindings (src/core/input.ts):
 *  move:     W A S D (gamepad left stick) — CAMERA-RELATIVE
 *  look:     mouse (click the canvas to capture the pointer; Esc releases) / gamepad right stick
 *  jump:     Space            (gamepad A)
 *  dodge:    Shift tap        (gamepad B)       — dodge roll / air dash with i-frames. There is NO block.
 *  sprint:   Shift hold while moving (motor decides: tap = dodge, hold ≥ 0.2 s = sprint) (gamepad L3)
 *  attack:   left mouse       (gamepad X / RT) — tap: shadow swipe; hold ≥ CHARGE_HOLD then release: circular charge spin.
 *            (F is the Phase ability; X Berserk; R Fire — user design 2026-12-18.)
 *  heavy:    right mouse      (gamepad RB) — RESERVED for the heavy stroke (inert until combat consumes 'heavy'): the second sword verb: a committed heavy stroke (breaks poise, pierces
 *            guard). Mixes with light swipes (light→heavy, light-light-heavy launcher); WASD held at a light swipe picks
 *            a directional stroke (forward thrust / back slash / wide arc). User combat direction 2026-12-18.
 *  throw:    E (gamepad Y) — shuriken; auto-aims at the nearest eligible enemy in range (a lock-on target wins).
 *            User: "Maybe e is shuriken".
 *  drink:    V hold           (gamepad View/Back) — from the open well of a heart battle, beside it.
 *  abilities: X Berserk · R Fire · F Phase (ability1 / 2 / 3; see AbilityId).
 *  ASSASSINATE = attack (left click) when the assassination prompt shows — no separate key (user: "assassinate is
 *            just attack when in the conditions for an assassination"). Never on heavies or bosses (user).
 *  interact: (no keyboard key; gamepad X) — non-combat context actions only; prefer contextual attack / proximity.
 *  sneak:    C or Ctrl (hold) (gamepad LB / LT)
 *  lock:     Q / middle mouse (gamepad R3)     — toggle soft lock-on to the enemy nearest the screen centre.
 *  pause:    Tab / P / Esc when the pointer is not captured (gamepad Start)
 *  debug:    F1
 */
export type Action =
  | 'forward'
  | 'back'
  | 'left'
  | 'right'
  | 'jump'
  | 'dodge'
  | 'sprint'
  | 'attack'
  | 'throw'
  | 'interact'
  | 'sneak'
  | 'lock'
  | 'pause'
  | 'debug'
  /** Boss abilities, unlocked one per mini-boss (see AbilityId; user design 2026-12-18): ability1 = Berserk (X),
   *  ability2 = Fire (R), ability3 = Phase (F). Left hand. */
  | 'ability1'
  | 'ability2'
  | 'ability3'
  /** The second sword verb (right mouse; gamepad RB): a committed heavy stroke that pierces guard / armour. */
  | 'heavy'
  /** Drink from an open well (held, V; touch: a button that is there only beside one). Read by the game alone. */
  | 'drink'
  /** Touch single-button hold (layout A): held from 200 ms on to wind up without a quick blow first; letting go before
   *  the ring fills strikes heavy (or launcher), at a full ring spins. Unbound on keyboard, mouse, and gamepad. */
  | 'chargeAttack';
export const ACTIONS: readonly Action[] = ['forward', 'back', 'left', 'right', 'jump', 'dodge', 'sprint', 'attack', 'throw', 'interact', 'sneak', 'lock', 'pause', 'debug', 'ability1', 'ability2', 'ability3', 'heavy', 'drink', 'chargeAttack'];

/** Per-simulation-step input snapshot. Edge flags (`pressed`/`released`) are true for exactly one sim step. */
export interface InputState {
  down: Record<Action, boolean>;
  pressed: Record<Action, boolean>;
  released: Record<Action, boolean>;
  /** Seconds the action has been held (0 when up). */
  held: Record<Action, number>;
  /** Analog move stick in [-1,1]²: x = strafe right, y = forward. CAMERA-RELATIVE; convert with `moveDirWorld`. */
  move: Vec2;
  /** Camera yaw/pitch this step (radians). Mechanics turn `move` into a world direction with it. */
  cameraYaw: number;
  cameraPitch: number;
  /** Camera position and unit view direction (for aiming shurikens along the screen centre). */
  cameraPos: Vec3;
  aimDir: Vec3;
  /** The camera's vertical field of view (radians) and the stage's aspect ratio (width / height), as the HUD projector
   *  uses them this step. Mechanics use them to tell which actors are on screen (auto-targeting: the mark must be on an
   *  enemy the HUD can show). Optional: absent in scripted inputs and tests, where a 60° / 16:9 view is assumed. */
  fovY?: number;
  aspect?: number;
}

/** World-space horizontal move direction (length 0..1) from camera-relative input. */
export function moveDirWorld(input: Pick<InputState, 'move' | 'cameraYaw'>): Vec3 {
  const { x, y } = input.move;
  const s = Math.sin(input.cameraYaw);
  const c = Math.cos(input.cameraYaw);
  // forward = (s, 0, c); right = (-c, 0, s)
  return { x: s * y - c * x, y: 0, z: c * y + s * x };
}

// ---------------------------------------------------------------------------
// LEVEL DATA (produced by src/world/**, consumed by physics, AI, renderers)
// ---------------------------------------------------------------------------
/**
 * Terrain heightfield. Heights are world Y in meters, row-major: heights[row * cols + col] is the vertex at
 * x = originX + col * cellSize, z = originZ + row * cellSize. Sample with core/terrain.ts `Heightfield`.
 * Terrain is walkable where its slope is below MAX_WALK_SLOPE_DEG; steeper terrain acts as a non-climbable wall.
 * Sheer cliffs, walls and anything climbable are modelled as Solids (boxes) on top of the terrain.
 */
export interface TerrainData {
  originX: number;
  originZ: number;
  cellSize: number;
  cols: number;
  rows: number;
  heights: number[];
  /** Optional per-vertex surface paint 0..255 (renderer hint: 0 earth, 1 grass, 2 rock, 3 sand/shore, 4 path). Same layout as heights. */
  paint?: number[];
  /**
   * Optional, renderer-only: the grid edges that cross an arena-exit escarpment (the sheer faces at the arena exits,
   * A1–A3 on the ascent). Flat list of directed [lipIndex, footIndex] pairs of row-major vertex indices into `heights`
   * (index = row * cols + col), each pair cardinal neighbours, lip above foot. Renderers use it to confine cliff-face
   * dressing (strata, outcrops) to those faces exactly; physics and gameplay ignore it. Absent = no tagged faces.
   */
  arenaEdges?: number[];
}
export const MAX_WALK_SLOPE_DEG = 50;

export type SolidMaterial = 'earth' | 'rock' | 'wood' | 'stone' | 'roof' | 'bamboo' | 'plaster' | 'vine';

/** A leg of the journey: 1 = spawn → first boss, 2 = first → second boss, … Arenas belong to the leg they end. */
export type LegId = number;

/** A streamable piece of a level: one leg, or part of one (a village, a gorge). Bounds may overlap other chunks'
 *  (switchbacks). Everything tagged with this chunk's leg and lying inside `bounds` is its content. */
export interface LevelChunk {
  id: string; // e.g. 'leg2', 'leg2-hamlet'
  leg: LegId;
  bounds: Box3;
}

/**
 * A collidable axis-aligned box. Physics is box + heightfield only, for speed and predictability.
 * Renderers draw organic ink shapes for it (cliff, fort wall, house, bridge deck, rock, crate …) guided by
 * `material` + `tag`; the box is the gameplay truth and the rendered silhouette must match its faces closely.
 */
export interface Solid {
  /** Journey leg this belongs to (Level.chunks). Absent on levels without chunks. Never read by physics, AI or
   *  gameplay validators. */
  leg?: LegId;
  id: number;
  box: Box3;
  material: SolidMaterial;
  /** Vertical faces can be climbed (cliff faces, fort walls, tree trunks, lattices). Wall-run works on any vertical face ≥ 1.5 m tall. */
  climbable?: boolean;
  /** Renderer / gameplay tag, e.g. 'cliff', 'fort-wall', 'roof', 'bridge', 'house', 'rock', 'tower', 'gate', 'beam', 'pillar'. */
  tag?: string;
  /** The great tree in the middle of a duel's clearing (the maple by the Empress's castle, the snowy tree in the bamboo valley): the
   *  camera looks past its bole at any width, and the renderer melts it. Only on a 'trunk'.
   *  'fades': a free-standing piece one can walk round (a post, a pillar, a piece of cover; at most 1.5 m, a box from corner to corner): the camera looks past it, and the
   *  renderer fades it while it stands between the lens and the player. Never on a wall, a floor or a roof: he would see through the building. */
  cameraTag?: 'duel-tree' | 'fades';
  /** Optional group id so renderers can merge parts of one structure (e.g. a fort's pieces share its fort id). */
  group?: number;
  /** Optional id of a `Level.runLines` polyline: allows wall-running along that guide even when `slideTop` is true or each piece is narrower than `wallRunMinWidth`. */
  runLineId?: string;
  /** Open-work rail or low parapet that blocks movement/climbing but lets sight, arrows and shurikens pass both ways. */
  openRail?: boolean;
  /** Explicit opt-in along-only wall-run permission on a `slideTop` solid (`true` = all upright faces ≥ wallRunMinWidth, or specific outward face labels). */
  runSide?: boolean | readonly ('+x' | '-x' | '+z' | '-z')[];
  /**
   * Collision shape (default 'box'). 'cylinder' = a vertical cylinder inscribed in the box's x/z footprint
   * (radius = min(half-width x, half-width z), centred, full box height) — round tree trunks / bamboo stems / posts,
   * so you collide with the visible bark and not the box corners. Wall contacts report the radial normal.
   */
  shape?: 'box' | 'cylinder';
  /** NEVER A PLACE TO STAND OR A HOLD (a pagoda's eave, a thin wall's or screen's top, a pier, a bell's dome).
   *  Collision-only for traversal. When true, the cap is not footing for any actor (player or enemy).
   *  Do not step or snap onto it, count it as footprint support, grant grounded state or refresh air
   *  moves from it, or accept it as a spawn, respawn, resume, AI standing, landing, blink or appear
   *  destination. A geometric surface query may still return the cap and its Solid; callers looking
   *  for footing must reject it, not treat the collider as transparent.
   *
   *  On descending contact, move the actor sideways along a collision-free path until its full
   *  footprint clears the cap. Prefer safe footing; if a clear exit has no footing, continue the
   *  fall. If every exit is blocked, use the actor's validated safe-return pose (or its validated
   *  spawn/checkpoint if that pose is invalid). Do not leave it perched, retry indefinitely, or
   *  move it through the cap or a neighboring wall.
   *
   *  No parkour may use this solid: no ledge grab, mantle, vault, climb, cling, wall slide, wall kick
   *  or wall-run, even if climbable is set. Keep ordinary collision, wall contacts (including radial
   *  cylinder normals), sight and projectile blocking. Do not apply the movement motor's extra
   *  trunk/thin-stem deflection. The flag does not change rendering; false or absent preserves
   *  existing shape and tag behavior, including trunk and ward restrictions.
   *
   *  Validation: use the shorter full X/Z cap dimension for a box, or the cap diameter for a
   *  cylinder; it must be <= 1.5 m. Wider caps are allowed only for explicit entries in the level
   *  validator's allowlist of collision proxies for non-flat roof or dome details (including
   *  finials), keyed by authored piece identity. A generic tag or material does not qualify;
   *  never allowlist a flat deck, walk, or perch. */
  slideTop?: boolean;
  /** Optional, SOLID-ONLY. Authored true on a roof or deck whose rim does not hold an enemy against the player's heavy
   *  blow or rush: either may carry him over it, however deep the drop. His own steps never lead over it, hazards stay
   *  refused, and the fall costs no health. The level sees to it that every place he can land leads back up on foot.
   *  Read by the camp bandits only. */
  throwOff?: boolean;
}

/** Non-solid volumes that change movement, stealth or rendering. */
export type ZoneKind =
  | 'grass' // tall grass: hides a sneaking player
  | 'thicket' // dense bamboo / undergrowth: hides the player while inside (sneaking or not; sprinting rustles = noise)
  | 'shadow' // under roofs / dense canopy: reduces enemy vision
  | 'fortInterior' // inside a fort courtyard (boss arena; camera may tighten)
  | 'deepWater' // boundary water ("the current"): returns the player to safe ground, NO damage. Water never hurts the
  //               player (user, 2026-12-18); ordinary deep water outside a zone is swum. Placed only where a boundary needs it.
  | 'killVolume' // out of the world
  | 'climb'; // vines / ropes / nets: climbable volume without a solid
export interface Zone {
  /** Journey leg this belongs to (Level.chunks). Absent on levels without chunks. Never read by physics, AI or
   *  gameplay validators. */
  leg?: LegId;
  id: number;
  kind: ZoneKind;
  box: Box3;
  tag?: string;
  /** True on a 'deepWater' zone that lies behind a court's wall only to give back whoever comes down there (the strip outside the
   *  palace's west walls). For a body that is IN it nothing changes: it returns the player like any other. Code that looks AHEAD, to see
   *  whether a step, a lunge or a walk would end in deep water, passes over it (`PhysicsWorld.inZone` with `ahead`): it looks through walls,
   *  and nothing outside a wall may change a fight inside it. */
  returnOnly?: true;
  /** True on a 'thicket' opts it into DENSE GROWTH. Measure from the actor's feet (`Actor.pos`):
   *  positive depth requires feet strictly inside the XZ footprint and `box.min.y <= y < box.max.y`.
   *  Depth is the shortest horizontal distance to one of the four side faces, capped at 4 m. The
   *  effects below apply to the greatest depth from any `Zone.dense`, `Hunt.denseOffTrail`, or
   *  `Level.growths` source; never add them. False or absent adds no dense-growth
   *  effect and leaves existing thicket concealment, rustle and reveal rules unchanged.
   *
   *  Dense growth limits the player's sneak, walk and run, and all his horizontal travel below its top:
   *  on the ground, in the air, sliding, wall-running, swimming and during combat drives. The limits
   *  blend in by depth, reaching full effect at 2.5 m (`src/mechanics/shared/growth.ts`, `MOVE.dense`).
   *  At positive depth a sprint cannot start: sprint input requests a run. Sprint momentum carried in
   *  from outside eases down rather than stopping at the edge. Rolls and air dashes use the depth at
   *  launch for their whole length, without changing timing or protection. A Phase step begun at
   *  positive depth uses the depth-blended distance and the dense cooldown. Vertical motion, knockback,
   *  and mantles, vaults, ledge moves and climbs are unchanged.
   *  A stealth assassination's snap to its victim is also exempt: it may move the player its
   *  normal assassination reach in one step at any depth, because it requires a living, unaware enemy within
   *  that reach; on the same terms so are a drop assassination's plunge onto an unaware enemy and a
   *  finisher's lunge to an enemy opened for it; his speed after the kill is limited as before.
   *  Every other rule that keys on dense growth (walking enemies' speed, perception) uses this same depth. */
  dense?: boolean;
}

/**
 * The river: a centreline polyline in x/z with a width per point and a water surface height per point.
 * Shallow water (depth < 0.8 m) slows the player and splashes; sprinting across it skims. Deeper parts are also
 * covered by 'deepWater' zones. The terrain heightfield carves the riverbed below the surface.
 * Whoever changes a point or a width IN PLACE after a `PhysicsWorld` has been asked about the level calls its `riversChanged()`:
 * it files the rivers in squares. A new river, a new or longer or shorter array and any surface height are seen without it.
 */
export interface River {
  /** Journey leg this belongs to (Level.chunks). Absent on levels without chunks. Never read by physics, AI or
   *  gameplay validators. */
  leg?: LegId;
  points: Vec2[]; // x, z (Vec2.y holds world Z)
  widths: number[];
  surfaceY: number[];
  /** Flow speed m/s (renderer animates ripples; physics may drift the player slightly). */
  flow: number;
}

/** Purely visual set-dressing (no collision unless the world builder also adds a Solid). */
export type DecorKind =
  | 'pine'
  | 'campfire' // a camp fire (flames + ink-brush smoke trail); not collidable; `scale` ≈ fire size
  | 'maple' // autumn maple (orange / red, falling leaves); same nominal size + trunk-collision rule as pine / blossom
  | 'bamboo'
  | 'grass'
  | 'reeds'
  | 'rock'
  | 'lantern'
  | 'torii'
  | 'banner'
  | 'blossom'
  | 'boat'
  | 'house'
  | 'pagoda'
  | 'bridge'
  | 'mist'
  | 'stoneLantern'
  | 'fence'
  | 'routeMarker'; // a platforming line's ink marker (tag 'banner' on a runnable wall, 'flags' across a gap, 'chalk' on a ledge lip); not collidable
export interface Decor {
  /** Journey leg this belongs to (Level.chunks). Absent on levels without chunks. Never read by physics, AI or
   *  gameplay validators. */
  leg?: LegId;
  id: number;
  kind: DecorKind;
  pos: Vec3; // base point on the ground; a 'routeMarker' may have an ELEVATED anchor (flags strung across a gap, a banner on a wall)
  yaw: number;
  scale: number;
  seed: number;
  tag?: string;
}

/**
 * A DRAWN-ONLY BOX: static render-only geometry (a ruined hall's half roof above all reach, a flush stone patio or
 * indoor floor). Body collision and footing, traversal and Phase queries, chase-camera pull-in, gameplay sight/aim rays,
 * and projectile queries all ignore it. Renderers may fade or hide a roof to keep the player visible, but must not move
 * the camera because of it. Use a Solid if the piece is meant to provide support, obstruct movement, or block gameplay
 * rays.
 *
 * The level validator checks these rules on the final assembled level:
 * - 'roof': `box` bounds all rendered roof geometry, including eaves; `box.min.y` is its lowest permitted point. Its
 *   interior must not intersect terrain or any Solid.box. Boundary contact with supporting walls is allowed. Wherever a
 *   reachable actor's swept body or traversal contact volume can overlap the roof's XZ footprint, its upper bound must
 *   be strictly below `box.min.y`. Include approaches from outside the footprint and from above, drops and chained
 *   traversal, and both Phase air steps where available. Use each actor's full width and standing height for a
 *   conservative bound; use a lower posture only where standing is impossible. Landing tables alone are not a
 *   clearance proof. If clearance cannot be established, do not author it as a drawn roof.
 * - 'paving': `box` defines the XZ footprint and `box.max.y` is the nominal finished floor height. At every point in the
 *   footprint, including edges and seams, the highest walkable collision surface at or below `box.max.y + 0.02` must
 *   exist and be within 0.02 m of `box.max.y`. Use the terrain heightfield or an existing solid top at that floor
 *   layer, not an overhead storey. The support must remain in every playable state where the paving is present. Draw a
 *   finish on the matching rendered support, with render-only depth bias if needed; do not draw a slab, underside, or
 *   exposed sides. `box.min.y` does not define floor thickness.
 */
export interface DrawnBox {
  /** Required when `Level.chunks` is present, otherwise omitted. The whole box must fit in at least one chunk of this
   *  leg. Per-leg and per-chunk level subsets retain it only with a containing chunk of that leg. Render it once even
   *  if several active chunks contain it. This is ownership and culling metadata only. */
  leg?: LegId;
  /** Stable integer unique within `Level.drawn`; not a `Solid` ID or a save key. */
  id: number;
  kind: 'roof' | 'paving';
  /** Finite world-space AABB in metres, with positive XZ extent and ordered Y bounds. Roofs require positive Y extent. */
  box: Box3;
  /** Optional renderer style hint. An absent or unknown tag uses the default for `kind`. */
  tag?: string;
}

export interface EnemySpawn {
  /** Journey leg this belongs to (Level.chunks). Absent on levels without chunks. Never read by physics, AI or
   *  gameplay validators. */
  leg?: LegId;
  id: number; // also the actor id; unique, > PLAYER id 1, < 10000
  kind: 'ninja' | 'shogun';
  /** Which run boss this spawn is (AI factory selection, character look). `kind: 'shogun'` without `boss` = the legacy
   *  shogun. */
  boss?: BossId;
  pos: Vec3; // feet
  yaw: number;
  /** Enemies sharing a groupId alert together and coordinate. */
  groupId: number;
  /** Patrol route (feet positions) walked in a loop; absent = stand guard. */
  patrol?: Vec3[];
  /** HIS GROUND: he never leaves the union of these boxes (XZ; Y is ignored; edges count as inside), and his post (`pos`) must lie
   *  inside it (the level check fails otherwise). Read by the ronin ('wanderer') and the Sorceress. Absent = 30 m around his post; the boxes replace
   *  the 30 m. */
  ground?: Box3[];
  /** SHE JOINS LATE: she waits at her post, and begins nothing, until everyone in ANY ONE of these lists (spawn ids) has fallen, or she is
   *  struck; once in, she stays in. An id that is not in the level, or an empty list, is a fault the level check reports: she would wait for
   *  ever, and her gate with her. After a load that finds a list already fallen she still waits until the player is on her ground. Read by
   *  the Sorceress. Absent = she fights as soon as she notices him. */
  joinsWhenFallen?: number[][];
  /** With `joinsWhenFallen`: she also joins when the player comes this close to her post (m, in XZ). Absent = nearness doesn't wake her. */
  joinsWithin?: number;
  /** SHE COMES DOWN: she waits and casts high up at `pos`; when the player's feet are inside one of these boxes, or he strikes her with the blade, she glides to
   *  `fightAt` (no spell begins until she has arrived), fights there and never goes back up. Needs `fightAt`. Read by the Sorceress. Absent = only the blade
   *  brings her down; without `fightAt` she fights where she stands. */
  comesDownFor?: Box3[];
  /** Sorceress dress and spells. Absent = she keeps her red. */
  sorceressSeason?: 'autumn';
  /** Sorceress-only local overrides (all optional, unset = SORCERESS defaults in spells.ts; zero effect in the garden):
   *  - first: s minimum rest from noticing the player to her first spell (default SORCERESS.first = 1.0 s)
   *  - waveDamage: hearts dealt by her Petal Tsunami wave (default SORCERESS.wave.damage = 2)
   *  - stallClock: when true, warps her after 3.0 s of line / his picture / sight refusal while a cast is due
   *  - rest: base s of rest between two casts before variance (default SORCERESS.rest = 2.0 s)
   *  - waveEvery: s minimum from the start of one wave to the start of the next (default SORCERESS.wave.every = 12.0 s)
   *  - keepsToGround: when true and spawn.ground is set, she casts only at a player on her ground, dispels mid-air lights when he leaves it, and turns any blow/shot originating off it (with ward spark)
   *  - alarmsGroup: when true, on the step she first becomes alert she alerts every living non-standBy member of her battle group regardless of distance */
  sorceressTune?: { first?: number; waveDamage?: number; stallClock?: boolean; rest?: number; waveEvery?: number; keepsToGround?: boolean; alarmsGroup?: boolean };
  /** Optional half-HP gallery perch for a sorceress (maple hall): visible flight to `at`, fights on `box`, returns after 6 s out of reach (at most twice). Absent = today's behaviour. */
  sorceressGallery?: { at: Vec3; box: Box3; avoid?: Box3[] };
  /** Garden leader costume only: pink berserker, green heavy, or warm/cold white wanderer. Absent = ordinary colours. */
  gardenLeader?: 'spring' | 'summer' | 'winter' | 'winterAsh';
  /** For shoguns: the fort they guard. */
  fortId?: number;
  /** TEST BUILDS ONLY, never authored. The game sets it from `?bosshp=N`. For the two-stage Shogun it is the total
   *  of both pools, split in proportion to the effective normal-play pools after applying `stage1HpMul`; do not
   *  round the debug split. Other bosses use it as starting and maximum HP. */
  debugHp?: number;
  /** Fodder enemy (garden's big battle): 20 health; fills the player's abilities by a quarter of a kill. Counts as a whole kill in the score. Absent = ordinary enemy. */
  fodder?: boolean;
  /** Archers with this switch test friends against the solved arrow arc with tight margin (0.15 m) instead of the 0.6 m band. Absent = 0.6 m. */
  tightFriendArc?: boolean;
  /** His class's health times this (garden leaders: e.g. 2 for berserker, 1.5 for knight/Sorceress/ronins); absent = 1. Rounded up to at least 1; ignored on `fodder: true`. */
  hpMul?: number;
  /** The Shogun only (`kind: 'shogun'` with `boss: 'shogun'` or absent). Finite and greater than zero; default 1.
   *  Multiply the normal stage-one pool, round to the nearest integer with ties up, and clamp to at least 1 HP. The
   *  palace's 1.1 changes 340 to 374. The normal stage-two pool and all fractional thresholds are unchanged;
   *  evaluate those thresholds against the applicable stage's actual pool. */
  stage1HpMul?: number;
  /** For ninjas: their class (default 'blade'). Never 'wisp' in level data: wisps are runtime actors of the Hollow
   *  Ronin's fight (the game rejects an authored wisp spawn). */
  class?: NinjaClass;
  /** Render a non-ambush phantom in the white snow-assassin look (white robe, dark scarf; Mourners' graveyard). */
  snowAssassin?: true;
  /** Unalerted idle: 'sit' = resting (e.g. around a camp fire, facing `yaw`); stands up when it becomes suspicious /
   *  alerted. 'drill' = TRAINING AT HIS POST (the drill yard): he repeats his class's practice move on the spot, facing
   *  `yaw`, on the sim's clock, so those of one squad move in time. A drill move HITS NOBODY, opens NO warning and emits
   *  no attack event; his senses are those of a standing sentry, and he breaks off in the step he becomes suspicious or
   *  alerted. A class without a practice move stands. Absent = stand / patrol as usual. */
  rest?: 'sit' | 'drill';
  /** Class 'sorcerer' only, ignored by every other class: the middle of the ground he FIGHTS over, when he waits somewhere
   *  else (above a roof across a brook). His leash, his own bank and his no-cast rules are measured from here; `pos` stays the
   *  place where he waits and returns to, and may then hang in the air. Absent = `pos`, exactly as before. */
  fightAt?: Vec3;
  /** Archer posts: points on the routes this post covers (a guarded vine's foot / centre, stepping stones). An unaware
   *  archer scans them in turn and sees a player within ARCHER.watchRadius of one out to ARCHER.watchRange. Absent = none. */
  watch?: Vec3[];
  /** A guard who stays on his own ground: the CENTRE of his body (`pos`) never leaves this box (XZ; Y ignored; edges
   *  inside), by ANY motion: walking, a lunge, a push or a knockback stops at its edge as at a wall, and never inside a
   *  solid. To keep his whole body out of a place, draw the box smaller by his radius. He fights a player inside it, or
   *  within his reach from inside it (his blade may pass the edge), and does not follow him out. `pos` must lie inside
   *  with room for his body; validation rejects it otherwise. Read by 'blade' and 'heavy'; other classes ignore it.
   *  Absent = today's rules exactly. */
  guardBox?: Box3;
  /** LETS GO of a player who runs away (ordinary bandits and the bandit lieutenant read it; the Mechanics Lead's rule): once he has been more than `post` m
   *  from his own post AND the player more than `gap` m from him, both for a second, he goes home. Within `gap` he fights
   *  wherever he is; a hit keeps him after the player for a few seconds (not a throw from beyond his sight that is turned, tuning.ts UNSEEN_THROW).
   *  EACH MAN BY HIS OWN SPAWN: set it on every member of a lieutenant's group. When the lieutenant lets go, those of his men who have it go home with
   *  him; as long as he lives, he and they are whole again once they are home and have looked round there for a while. Absent: he follows until he loses him from sight, and keeps his wounds.
   *  FOR NOW IT ALSO DECIDES two rules that are to become every bandit's: only one who has it wades as slowly as the player and is protected against throws from
   *  beyond his sight (not a Bandit King's man). */
  letGo?: { post: number; gap: number };
  /** A RESERVE ('blade' only; other classes ignore it; every blade of the group carries the same value). When the first of the
   *  group goes alert, the `hold` living members farthest from the player at that step hold back: each stands at his post,
   *  facing the player, and starts no attack, cut or throw. At least two always attack: of N living members at most N − 2 hold
   *  back, so when one that attacks falls, the nearest to the player of those holding back takes his place, and a group of two
   *  fights as today. All of them join at once on the first of: the player is within 4 m of one that holds back (3 m of
   *  height); the player hits one, or his shuriken lands within 2 m of one; `joinAfter` seconds have passed since that alarm.
   *  Never chosen: a member the player has just struck, is within 4 m of, or who is in the middle of an action; then fewer
   *  hold back. When the others have let the player go, those holding back go home with them, and the next alarm chooses
   *  afresh. Unaware, every member is an ordinary guard. Absent = today's rules exactly. */
  reserve?: { hold: number; joinAfter: number };
  /** CALLED BY A GATE ('blade' only; other classes ignore it). The first step on which the player's feet are inside one of `gates` while he is
   *  neither sneaking nor in Phase calls every living member of the group to that spot, as a mate's shout does, with the usual sign on them.
   *  They run there before they begin to search. Each can be called again once he is back at
   *  his post and calm, and after a death; not while one of them has the player in sight. Until then they are ordinary, visible guards. Every spawn
   *  of the group carries the same field. A Phase step across a gate is going through it, in the state in which he began it
   *  (sneaking: unnoticed; upright: not). Ignored on a spawn with `ambush`,
   *  `guardBox` or `reserve`: those say where he stays. Absent = today's rules exactly. */
  alarm?: { gates: Box3[] };
  /** Lies in wait hidden in cover, passive (blind to sight, ordinary noise and its group's shouts) until its group springs.
   *  - Trigger: the player's feet within `radius` m of the road point `at`, measured horizontally (XZ) and only when the
   *    player stands within 3 m vertically of `at` (so a route above or below does not spring it); or any ambusher of the
   *    group being hit.
   *  - Squad scope: the first trigger springs every ambush-marked member of the same `groupId` at once, even with
   *    different `at` values; it springs once. Ordinary squadmates behave normally.
   *  - Discovery: a player whose feet come within 2 m (XZ, same rule vertically) of a still-hidden ambusher has FOUND it:
   *    it stays passive and assassinable while the player remains within 3 m, and a road trigger does not spring it; it
   *    joins the ambush only if the player attacks something else or moves away.
   *  - A WHITE NINJA ('phantom') is not blind: waiting, it looks and listens, and noticing the player springs its group like the
   *    trigger. A run or louder is heard at once within its noise's radius (a hop out of a run is as loud as the run); in view its
   *    meter fills as on patrol, twice as fast for a runner. One it has noticed has not FOUND it. Sneaking out of its view, dense
   *    growth and a held Phase get by. While another waiting group is awake on the player it stands by: it faces him, begins
   *    nothing and cannot be assassinated but by a phased player. It notices nobody within 15 m of a shrine or 25 m of a boss's
   *    exit; its trigger and a hit still wake it there. As above, blind: groups with `leash` or `unseen`, of a hunt, a barred gate or a boss.
   *  - A HEAVY ('heavy') with this field is not hidden: he waits at his post in plain sight, deaf to noise and to other groups'
   *    alarms. He alone rises (there is no cue and no spring) when the player comes within 6 m of him (3 m of height), when he
   *    is hit, when his barred gate's watchdog calls him, or when the player is inside the circle and no group in `armAfter`
   *    has a living member left. Without `armAfter` the circle alone raises him: use radius 0 for none. After a respawn he
   *    walks home and waits again with the health he had. He ignores the other fields; `leash` is his own ground: an
   *    archer posted outside it does not hold its fire for his circle.
   *  - Hunts: groups with no `ambush.hunt` marker are unchanged by hunts. If a marked group fails hunt validation, its
   *    ambush-marked spawns use ordinary leashed ambushes without pursuit. VALID hunt groups are excluded from the
   *    ordinary ambush and pursuit logic above (trigger, discovery's springing, pursuit and pursuit validation);
   *    see Hunt.
   *  Absent = a normal spawn. */
  ambush?: {
    at: Vec3;
    radius: number;
    keen?: true; // Waiting bandits watch the flanks as well as the road.
    /** ROAD-TRIGGER PREREQUISITES (a fortress court's second beat: "the white assassins rise once the squad is down").
     *  If present, every ambush-marked spawn of this `groupId` must specify the same nonempty set of other authored
     *  enemy `groupId`s; order does not matter. On the unpruned level, validation rejects unknown IDs,
     *  self-dependencies, dependency cycles, and any use in a group marked `hunt`.
     *
     *  A prerequisite is held by a living, non-retired, non-gone actor from an authored spawn in a listed group.
     *  Hidden, sleeping and phased-out actors with HP count; runtime reinforcements do not. Death, retirement or
     *  removal stops an actor counting immediately. With `leash`, use the closed XZ rectangle, or the full closed
     *  `court` box if the group is named by a barred gate whose court footprint contains that rectangle. Identical
     *  court boxes are one match; validation rejects multiple distinct matches. Track each actor's continuous time
     *  outside on every simulation step, even while the road trigger is suppressed: it still counts until it has
     *  spent 1 simulation second outside, and re-entry resets the timer immediately. In a matched barred court, a
     *  member the gate has excluded as embedded or off reachable floor also stops blocking the ambush. Without
     *  `leash`, there is no spatial exclusion. Without a matched gate, a member with a body embedded in a solid for 5
     *  simulation seconds stops blocking too.
     *
     *  On the first check with no prerequisite holding, test the player's current feet against the normal road
     *  trigger; no fresh crossing is required. For a group counted by a barred gate, no wake may bypass a held
     *  prerequisite except a direct hit by the player on an ambusher in that group. Discovery can still mark a
     *  member FOUND but cannot wake it; squad alerts and the gate watchdog cannot wake it early. Once no
     *  prerequisite holds, the gate watchdog's alert wakes the group whatever the road trigger and the re-arm
     *  latch say. For any other group, a held prerequisite holds back its road trigger and a squad notice, and
     *  nothing else: a hit on one of its members or its boss's alert still wakes it. Recompute from the restored
     *  roster on respawn or reload; do not save the timers.
     *
     *  Absent means no prerequisite. */
    armAfter?: number[];
    /** COURT DISTANCE LEASH. If present, every ambush-marked spawn of this `groupId` must specify the same closed XZ
     *  rectangle. Y is ignored; edges count as inside. Validation rejects the field if any member sets `pursue: true`
     *  or is marked `hunt`. With neither mode active, the box replaces both the ordinary group-distance test and the
     *  individual post-distance limits for the sprung encounter. A group subject to the distance timeout lets go after
     *  the living player's feet have been continuously outside the rectangle for at least 1 simulation second;
     *  re-entry resets the timer. Its members' arrival points are confined to the rectangle too (a point outside it is
     *  never chosen), so a court's group never appears beyond its walls or inside a fort. The box also holds for a
     *  group woken by a hit: the hit-wake exemption from the distance leash does not apply when `leash` is set. Other
     *  release and reset rules, and movement, appear-point, collision, and gate restrictions, still apply. Absent
     *  means the existing class rules apply.
     *
     *  RE-ARMING IN A COURT. If a respawn inside a trigger would require leaving it first, also clear the re-arm
     *  latch when the player's feet leave the closed leash rectangle or reach at least 4 m horizontal displacement
     *  from the respawn feet. If the group lets go because the player left the rectangle, it is already re-armed.
     *  Clearing the latch does not spring the group: the player must satisfy a normal road trigger while inside
     *  the rectangle. For a group counted by a barred gate, validation must show that, with the bars shut, each
     *  legal resume point and each reachable court approach has a traversable route that clears any applicable
     *  re-arm latch and then satisfies a living member's road trigger. Check the trigger's vertical window as well
     *  as its XZ circle.
     *
     *  Validate that the rectangle lies within one authored court's XZ footprint (use `BarredGate.court` for a barred
     *  court) and does not touch or overlap the XZ footprint of any fort's `sealInside ?? courtyard`. This does not
     *  change any gate, seal, or ward rule. A standing point inside the rectangle is not excluded by the leash; the
     *  field does not guarantee a legal approach, appear point, or strike. */
    leash?: Box3;
    /** NOT THERE UNTIL IT RISES. If set, every ambush-marked spawn of this `groupId` must set it; phantoms only, and never
     *  with `pursue` or `hunt`. While the group lies in wait its members are absent: `CharacterView.presence` 0 with
     *  `untargetable`, no body, no hit of any kind lands on or wakes them, and they cannot be FOUND or assassinated. They
     *  keep their HP and their place, so a barred gate counts them all the while. The road trigger and the gate's alert
     *  raise the group with its one `ambush` event; each member then arrives through its portal (`teleport` 'appear') at its
     *  post, without an attack, or, if he stands within an ordinary arrival's distance of it or it is not free, at the
     *  nearest valid point (inside `leash` when set). Its strikes follow with their ordinary tells. Let go or re-armed after a
     *  respawn, it is absent again. Absent field = visible while it waits, as for any ambush. */
    unseen?: boolean;
    /** HE GUARDS, HE DOES NOT WATCH. If set, every ambush-marked spawn of this `groupId` must set it. While the group lies
     *  in wait it notices nobody by itself, however near or loud: only its circle, a hit or its other authored cues wake
     *  it. For the white who guards the sakura maze's hidden shuriken (the user knows and likes him so). Absent: it looks
     *  and listens as every waiting white does. */
    guardOnly?: boolean;
    /** PURSUIT (the white assassins). A group whose ROAD trigger springs it while no other group is pursuing takes the
     *  one pursuit slot: its living members then have no distance leash from `at` or their posts and follow the player
     *  by their own portal sequences, each arrival and strike with its normal tell. A pursuit's arrivals at a fast-moving
     *  player may be placed ahead of him along `pursuePath`; otherwise they use the ordinary search around him.
     *  ENDS: judged once per sim step in the group's first member update, after the player's update and before any
     *  member of the group acts that step (so an end takes precedence over a strike due on the same step), in this
     *  order: (e) / (b) by an event received since the group's last judgment, then (a), (c), (d). An event emitted
     *  after that judgment counts on the next step; a group that takes the slot is first judged on the step after.
     *   (a) SHELTER: the player's bounds' centre is inside the XZ footprint of any fort's `sealInside ?? courtyard`
     *       (the gate controller's own "inside" test); or his body box overlaps any fort's authored `gate` box in XYZ
     *       (open or shut); or a resume shrine shelters him: alive, on the ground (his own grounded state), with no boss
     *       engaged anywhere, with his feet within 4 m horizontally of the shrine or inside one of its `activateZones`, whether or not that
     *       shrine was already reached;
     *   (b) a `playerReturned` with reason 'hazard' or 'water' since the group's last judgment ('unstuck' does not end
     *       it; swimmable water alone does not);
     *   (c) CORRIDOR: his feet (XZ) have been farther than 25 m from the pursuit's line (`pursuePath`) for at least
     *       3 sim seconds within the trailing 10 s of this pursuit; coming back inside does not erase time already
     *       counted (`LevelPath.width` is not used);
     *   (d) NO GROUND: the group keeps one clock. A completed appear-point search by a living member that returns no
     *       point starts it if it is unset; further failures leave it running; a completed search by any living member
     *       that returns a point, or a strike started by any living member, clears it, and on a step with both a failure
     *       and a clearing the clearing wins; skipped or throttled searches do neither. The pursuit ends when the clock
     *       has run 10 sim seconds. While it is set no new portal arrival starts and its members keep to the point of
     *       the pursuit's line nearest him; a member within reach of the player may still strike from where it stands,
     *       with its full tell;
     *   (e) `playerDied` since the group's last judgment.
     *  ON AN END every pending attack of the group is aborted and nothing of it starts or lands on that step or after:
     *  a portal in its tell or already vanished is closed with `teleportCancelled`; a strike's `enemyTelegraph` is not
     *  withdrawn by an event, its strike simply never comes; a `groundTell` still in its warning is cancelled with
     *  `groundTellCancel` (phantoms publish none). The slot and both clocks are cleared, and the living members go
     *  home hidden and re-armed at their CURRENT health; the dead stay dead; the death of the last member frees the
     *  slot and re-arms nothing. `playerRespawn` never resumes a pursuit. A re-armed pursuing group's road trigger cannot spring
     *  again until the player has been outside the trigger regions of ALL its LIVING members, each padded by 1 m,
     *  whenever he was inside one of those padded regions when it re-armed; the same holds for a player who respawns
     *  inside one. A non-assassination hit by the player on a hidden member still wakes the group (as today). Shrine saves do
     *  not store pursuit state or survivors' health: a reload restores the group hidden at spawn health under the
     *  existing saved-kill rules.
     *  ONE PURSUIT: only a road-trigger spring acquires the slot. While a group holds it (any member alive, phased out
     *  or not), every other `pursue` group's road trigger is suppressed, not queued, and no other group's spring of
     *  any kind makes the holder let go. When the slot frees, the player's position is checked against the suppressed
     *  triggers again on that step. If several groups could take the slot on one step, the lowest `groupId` takes it
     *  and the others stay suppressed. Discovery alone only marks a member FOUND, as for any ambush. A `pursue` group
     *  woken by anything other than its road trigger (a hit on a hidden member, a squadmate's shout, a boss) never
     *  pursues, with or without a holder: it behaves exactly as an ambush without `pursue` woken the same way. Only a
     *  group whose ambush-marked spawns are all phantoms, and which shares no boss's `groupId`, can pursue; any other
     *  group with `pursue` is reported by pursuit validation and runs as a leashed ambush. A group whose members are
     *  all FOUND can still take the slot on its road trigger (its members stay passive while found).
     *  Absent / false = today's leashed ambush. */
    pursue?: boolean;
    /** The `LevelPath.id`, or the ids in walking order, whose `points` joined end to end form the line a pursuit
     *  follows: it bounds the corridor (c) (distance to the nearest segment of any named path or of the straight joins
     *  between consecutive paths' ends), places a pursuit's arrivals ahead of a fast-moving player along its bends,
     *  and gives the members' waiting point while no appear point exists (d). VALID only if every ambush-marked spawn
     *  of the `groupId` sets `pursue: true` and names the same id or list, and every id resolves to exactly one
     *  `Level.paths` entry with at least 2 points. Pursuit validation reports any violation, and at run time a
     *  violation makes the WHOLE group a leashed ambush. Ignored when no member of the group sets `pursue`. */
    pursuePath?: string | string[];
    /** THE PURSUIT'S AREA: closed boxes, judged in XZ (their union; Y is ignored). If present, every ambush-marked spawn of the
     *  `groupId` must set `pursue: true` and name the same boxes; any other use is reported by pursuit validation and ignored.
     *  It changes a pursuit in these points and in nothing else:
     *   - it replaces end (c), the 25 m corridor: the pursuit ends when the player's feet have been outside every box for at
     *     least 3 sim seconds within the trailing 10 s of this pursuit;
     *   - no member appears, lands or walks outside it;
     *   - a hit by the player on a waiting member starts the PURSUIT too, not a leashed ambush, if his feet are inside the
     *     area (for a throw: where it was let go) and the slot is free;
     *   - a hit by the player from outside the area counts once and wakes nobody: a member that survives it vanishes and stays
     *     away, untargetable, while he is outside;
     *   - on every end but his death (e) the living members go home with full health.
     *  `pursuePath` is still required: it places arrivals ahead of a runner. Absent = the 25 m corridor, exactly as today. */
    pursueArea?: Box3[];
    /** HUNTER: belongs to the `Level.hunts` entry with this id (see Hunt, MEMBERSHIP). In a valid hunt group `at`,
     *  `radius`, `pursue` and `pursuePath` are ignored: only the hunt's controller springs it. Absent = not a hunter. */
    hunt?: number;
  };
}

/** Dense growth with winding trails through it and nobody hunting in it: ground where the maze is the growth itself (see
 *  `Level.growths`). It places the growth and nothing else; what dense growth does is defined at `Zone.dense`.
 *  A dense-growth source with exactly the geometry of `Hunt.denseOffTrail`, read by the same code: use the actor's feet
 *  in XZ; growth is everything inside `bounds`, outside the closed trail corridors (nearest named path segment at
 *  distance <= `trailHalf`) and outside the closed clearing disks. Feet at or above terrain height + 8 m are clear of
 *  it, measured from the terrain and not from a solid. Depth is the least of the horizontal distances to the polygon
 *  boundary, the corridor edges and the clearing edges, capped at 4 m; zero means no effect.
 *  Use only consecutive XZ segments of each named path; do not join separate paths or use `LevelPath.width`. Empty
 *  `trails` means no corridor exclusion. A clearing may straddle `bounds`, even if its centre is outside; it clears only
 *  the part of this source inside the disk. Compute each source independently: a trail or clearing in `Growth` does not
 *  clear an overlapping dense thicket or any other source. Where sources overlap, the greatest depth counts, never the sum.
 *  It starts no encounter, emits no event, shelters nobody and draws nothing: the level plants what the player sees.
 *  Ground that is hunted uses `Hunt.denseOffTrail` instead; never author the same ground as both. */
export interface Growth {
  /** Unique among `Level.growths`. */
  id: number;
  /** A closed polygon in world XZ, metres, under the same rules as `Hunt.bounds`. */
  bounds: { x: number; z: number }[];
  /** `LevelPath.id`s of the trails through it (each must resolve to exactly one `Level.paths` entry with >= 2 points).
   *  Empty = growth with no trail. */
  trails: string[];
  /** Half-width of "on a trail", metres. Absent = 2.5, as for a hunt. */
  trailHalf?: number;
  /** Clear ground off the trails (camps, courts, shrines, junctions): closed XZ disks (distance <= radius, metres).
   *  Absent = none. */
  clearings?: { pos: Vec3; radius: number }[];
}

/** A HUNT (the hunters' forest; user 2026-12-21): ground where dispersed hidden phantoms hunt the player BY EAR.
 *  GEOMETRY. Hunt area and notice-distance tests use world XZ metres, with the player's bounds centre and the hunter's
 *  post projected to XZ. `bounds` edges and vertices count as inside; clearings and glades are closed disks.
 *  MEMBERSHIP. Hunt ids are unique in a level. A hunter is an authored phantom spawn whose `ambush.hunt` names the
 *  hunt. Spawns sharing a `groupId` are one GROUP (a pair, a nest); a lone hunter is its own group. A group is a HUNT
 *  GROUP only if EVERY authored spawn with that groupId is an ambush phantom naming the SAME hunt and posted inside
 *  its `bounds`, and it is no boss's group or escort. Hunt validation reports any other group, and such a group runs
 *  as an ordinary leashed ambush with no pursuit. ONE controller per Hunt (src/mechanics/phantom) owns its hunt
 *  groups: only it springs or re-arms them; `ambush.at`, `radius`, `pursue`, `pursuePath` and squad alerts are
 *  ignored for them; a hunt neither takes nor releases the pursuit slot, and a pursuit never touches a hunter.
 *  ASLEEP a hunter is hidden at its post and HELD (`Actor.canSleep` 'hold'). Its normal perception is off; the hunt
 *  controller evaluates NOTICE. It can be FOUND and assassinated: FOUND is refreshed before wakes are checked, using
 *  the ordinary ambush discovery and retention distances, including the vertical window. A found hunter stays
 *  passive.
 *  STEP ORDER. The controller runs once per sim step, after the player's update and before any of its hunters acts,
 *  and it runs even when every hunter is held or absent. Each step, in order: ends; truce expiry; notices and hit / touch wakes; at
 *  most one call; the glade rules; slots, arrivals and shadows.
 *  NOTICE. While the player is alive, inside `bounds` and not sheltered by a glade, a sleeping hunter NOTICES him when he is
 *  within its notice radius of its post. The radius goes by PACE and by TRAIL; the radii and the speed thresholds
 *  are the phantom's tuning (PHANTOM_AI.hunt): sneak < walk < run < sprint, and off the trails he is louder. Pace
 *  is read from his motor state and his horizontal speed: crouch-walking is a sneak; below the still threshold he
 *  is not heard whatever his state; airborne, sliding and rolling he is classed by horizontal speed alone. A sneak
 *  is heard only within the smallest radius and only from the hunter's FRONT half (the post's yaw ± 90°, the
 *  boundary included). There is no cone and no line test otherwise. ON A TRAIL = XZ distance ≤ `trailHalf` to the
 *  nearest segment of any named path (each path's own consecutive points; paths are not joined to one another), or
 *  inside a clearing.
 *  WAKES. A notice, a hit that is not an assassination, a body touching it, or the call wakes the triggering
 *  member's whole group, EXCEPT a found member: only a direct non-assassination hit or the player's body touching it
 *  wakes a FOUND hunter, and then only that hunter; attacking something else does not wake it. An assassination wakes
 *  nobody. THE CALL: at most one per step, after that step's notices and hit wakes. When at
 *  least one hunter is awake and a striker slot is free with no awake hunter waiting for it, the controller wakes
 *  one sleeping hunter that is not FOUND, within the call radius of the player, chosen by: ahead of his horizontal
 *  travel first (within the tuning's angle of his XZ velocity, when he moves), then the shortest distance, then the
 *  lowest spawn id.
 *  A WAKE emits `ambush` once for the woken group at the centroid of the woken posts (a re-armed group emits again
 *  when it next wakes). Its `duration` (≥ 0.6) is the cover tell, and no woken hunter begins its opening vanish
 *  before it ends. A strike starts at its `enemyTelegraph`, never earlier than 0.8 s after the wake cue, and a woken
 *  hunter's first cut resolves, hit or miss, no earlier than 1.4 s after it.
 *  THE HUNT. Every woken hunter belongs to it and has no leash inside `bounds`. There are at most 3 STRIKER slots,
 *  counting arrivals not yet materialised. Telegraph starts by DIFFERENT hunters are ≥ 2.5 s apart (a lone striker
 *  keeps its own cooldown) and cut resolutions, misses included, are ≥ 0.25 s apart; every arrival and strike has
 *  its normal tell. The other woken hunters are SHADOWS: phased, no contact, no damage either way, `untargetable`.
 *  At most a few (tuning) are DRAWN, moved by the controller in a band around him, 10–16 m (tuning;
 *  `CharacterView.shadow`); the rest wait hidden at their posts, awake. A shadow becomes a striker only through an ordinary marked arrival.
 *  ARRIVALS use the ordinary search around him, out-of-view points before in-view ones, except: (1) while his XZ
 *  speed is ≥ the lead speed (8.5 m/s) the appear point is placed AHEAD along his XZ velocity by speed × the
 *  scheduled time from its search to its cut, at most the lead cap, inside the ordinary distance band (it may be in
 *  his view); if no legal lead point exists the ordinary search is used; (2) when the ordinary search finds no
 *  point out of his view, a point in his view may be used.
 *  GLADES. While the truce holds, no new appear point or landing may be chosen inside any glade of this hunt. While
 *  the player's bounds centre is inside one, he is sheltered: FOUND is not refreshed, body contact cannot wake a
 *  hunter, and notice and the call are suspended; no new appear tell opens; every pending arrival that has not emitted
 *  `teleport` 'appear' is cancelled with `teleportCancelled` for each outstanding portal; an open tell may finish only
 *  if its actual landing is outside every glade, and it cannot damage a sheltered player. Exception: a strike
 *  telegraphed while the truce was broken resolves normally after restoration, even if it lands in a glade or hits the
 *  sheltered player. ENDS still overrides it. Every other striker is demoted to a shadow at once, and those allowed to
 *  finish are demoted after they resolve; shadows are drawn only ≥ 2 m beyond every glade's edge or not drawn. When he
 *  leaves, the slots refill by ordinary marked arrivals.
 *  While the truce is broken, all its glades are ordinary hunt ground; the normal tells and strike limits still apply.
 *  With the truce intact, a non-projectile hit from a sheltered player cannot damage, kill, or wake a member. For
 *  projectile hits, use `MechanicsHitInfo.sourceId` to match the `throw.projectileId` and judge shelter at release, not
 *  at impact. A projectile released while sheltered cannot damage, kill, or wake that hunt's members with any hit
 *  carrying that ID, including direct, burst, and splash hits, even if the truce breaks before impact. A projectile
 *  released outside shelter does not acquire this protection when the player enters a glade or the truce returns.
 *  ANSWER. A player hit that wakes a member (other than a silent assassination) makes the hunt owe him one strike: a
 *  member's ordinary marked strike, with its full tell, that may start despite the lull and the wave's count. At most
 *  one owed strike is outstanding. A third party's hit, and a hit from outside the bounds that its group answers as an
 *  ordinary leashed ambush, create none. It is cleared only when that strike's cut resolves, hit or miss, or when his own
 *  applied hit cancels the strike or kills its holder during it. If a told strike ends without its cut resolving for
 *  any other reason, or an untold strike's holder dies or returns to sleep, the debt passes to the awake living member
 *  nearest the player, judged after that step's wakes are applied. If no member is awake then, the debt is dropped:
 *  nobody is left to answer, as when a lone sleeper is killed outright.
 *  Another member's cut does not clear it. ENDS, `playerDied` and `playerRespawn` clear it.
 *  ENDS, judged first on each step and only for an active encounter (events received after judgment count on the next
 *  step; no hunter starts or lands a strike against a dead player), in this priority: DIED (`playerDied`); LEFT (he
 *  has been outside `bounds` continuously for 1 s); CLEARED (no member with hp remaining is still in the sim: a phased member counts as
 *  living, and `Actor.alive()` is not the test). An end overrides the glade rules and any attack due on that step:
 *  every pending attack is aborted as for a pursuit's end, and every AWAKE member (strikers, shadows, the woken not
 *  yet striking) goes home hidden, re-armed at its CURRENT health, asleep; the dead stay dead. Each ENCOUNTER emits
 *  `hunt` 'started' after its first successful wake (the living awake count after that wake, no `reason`) and
 *  exactly one matching 'ended' with `awake` 0 and the end's reason. There is no corridor and no no-ground clock;
 *  re-entering starts a fresh hunt. Shrine saves store no hunt state (saved kills only). */
export interface Hunt {
  id: number;
  /** The hunt's ground: a closed polygon in world XZ, metres (≥ 3 vertices, either winding, not self-intersecting;
   *  the last vertex joins the first; edges and vertices are inside). Its edge lies ON each way in or out (a
   *  stair's top step, an opening), not beyond it. */
  bounds: { x: number; z: number }[];
  /** `LevelPath.id`s of its trails (each must resolve to exactly one `Level.paths` entry with ≥ 2 points). */
  trails: string[];
  /** Half-width of "on a trail", metres: XZ distance to the nearest segment of any named path. Absent = 2.5. */
  trailHalf?: number;
  /** Trail clearings (junctions, dead ends): closed XZ disks (distance ≤ radius, metres); inside one he is on a
   *  trail. Absent = none. */
  clearings?: {
    pos: Vec3;
    radius: number;
    /** A cane ISLAND at the clearing's centre, this radius in metres (junctions; typically 1.3), planted by the
     *  renderer: bending canes with no collider. It breaks the VIEW across the clearing, never movement, and no
     *  mechanic reads it. Absent = an open clearing. */
    island?: number;
  }[];
  /** True adds a dense-growth source (see `Zone.dense`). Use the actor's feet in XZ: inside `bounds`,
   *  outside the closed trail corridors (nearest named path segment at distance <= `trailHalf`, default
   *  2.5 m), and outside the closed clearing and glade disks. Feet at or above terrain height + 8 m
   *  are clear of this source; measure from the terrain, not from a solid or platform.
   *  Inside the growth, depth is the least of the horizontal distances to the polygon boundary,
   *  trail corridor edges, and clearing or glade edges, capped at 4 m. Zero depth means no effect;
   *  a clearing's cane `island` is visual only. These exclusions apply only to this hunt's source:
   *  a separate dense thicket can still slow movement there.
   *  Glades remain clear of this source even if the truce breaks, and shelter is unchanged (see GLADES).
   *  The flag only places the growth; what dense growth does is defined at `Zone.dense`.
   *  False or absent adds no hunt growth. */
  denseOffTrail?: boolean;
  /** Lit rests that shelter the player while this hunt's truce holds: closed XZ disks (distance ≤ radius, metres). See GLADES. Absent = none. */
  glades?: { pos: Vec3; radius: number }[];
  /** QUIET PLACES: closed XZ disks (distance ≤ radius, metres) that bind this hunt's members only; no glade, no truce, nothing
   *  a hit can break. While the player's bounds centre is inside one: no strike opens, none lands there, an owed one waits
   *  until he is out; no member arrives or stands inside, one that is there leaves within 5 s. His hits count as ever, but
   *  a member that survives one made from inside (a throw: where it was let go) vanishes and stays away while he is in; it
   *  comes back some seconds after he has left, as hurt as it was. Dense growth is unaffected. Absent = none. */
  quiet?: { pos: Vec3; radius: number }[];
}

/** A barred gate inside a fortress: solid until its court is cleared. ONE controller (src/core/barredGates.ts, game
 *  only) owns the `bar` boxes of the level's barred gates and nothing else; physics receives one composed
 *  dynamic-solid list. A lift never emits `gate` and never changes a boss's door, ward or seal.
 *  THE RULE. Solid from load, for the player and enemies alike. In normal play, after actor and projectile updates,
 *  lift once and for good after 1 continuous simulation second with no counted member; any counted member resets that
 *  clock. Resume and watchdog lifts are exceptions. MEMBERS COUNT BY IDENTITY: an authored `Level.spawns.enemies` spawn
 *  of one of `groups` that has hp remaining and is not gone from the sim counts wherever it is over the court's XZ
 *  footprint: on the floor, on a wall-walk or roof above the floor band, in the air, or between two portals. For members
 *  only, a place up to 3 m outside it belongs to it when nothing solid stands between (an overhanging deck, a doorway);
 *  behind a wall or a bar is outside. Runtime
 *  actors (ids ≥ 10000) never count, nor does a boss's group or his escorts.
 *  A LIVING MEMBER STOPS COUNTING only after one of these has held without a break, and counts again when it ends:
 *  fallen through the world (more than 3 m beneath the terrain at its own spot, or a broken position) for 5 simulation
 *  seconds; outside the footprint, all with the player alive inside it (any height), for 30 with none within 10 of a hit
 *  it took or dealt, or for 90 whatever it hit; with a
 *  body embedded in a solid, or inside the floor band off the reachable court floor, for 5, none of them within 10 of an
 *  attack it began or a hit it took or dealt. A withdrawn member has no body: it counts until it returns or its group lets
 *  the player go, and one of the two always happens in bounded time.
 *  After 90 simulation seconds without a new low in the court groups' total remaining HP while the player is alive in
 *  the court, the watchdog alerts counted members, repeating every 10 simulation seconds and respecting
 *  `ambush.armAfter`. It may lift with members still counted only when the player stands on reachable court floor with no
 *  counted member he can walk to (moats, walks and doorways included), and only after a further 60 simulation seconds in which no court member took
 *  or dealt a hit and none he can walk to began an attack, or after 150 whatever they hit. New HP progress
 *  resets these clocks; death or leaving the court pauses them, and respawn resets them. The 60 and the 150 seconds do not
 *  run while a counted member is withdrawn only because it has no valid place to reach the player; such a member still
 *  counts for its gate.
 *  ON A LIFT its collision is removed BEFORE `barredGate` is emitted, with `pos` = the centre of the union of its
 *  `bar` boxes and `liftIn` = `liftTime` ?? 1.2. Lifted ids are saved with shrine saves.
 *  ON A RESUME the saved lifts are applied first; then, after the actor roster is restored and before player
 *  movement is enabled, every still-barred gate with no counted member lifts. Each gate opened at load emits one
 *  `barredGate` with `restored: true` (no sound). A lifted gate bars again only when a death takes the
 *  world back to a save point at which it was shut (`worldReset`); it then lifts anew.
 *  VALIDATION (the level's, judged with ALL gates shut, on the combined layout): from every reachable approach to a
 *  gate and from every legal start or resume point there is a traversable route to its court's counted floor, and a
 *  retreat route back, that crosses no bar; galleries or roofs that fall inside a floor band, and spawn bodies
 *  overlapping a bar, are checked too. Layouts that fail these checks are REJECTED: the level's
 *  validator reports them and the level's tests fail. A builder never throws, and at run time a gate never fails shut. No `court` or `bar` box
 *  intersects a boss fort's `courtyard`, `sealInside`, any seal or `wards` box, or its gate box grown by 10 m on every face.
 *  Only the gate with `heal` is exempt from the 10 m gate-box exclusion, and only at its matched Shogun doorway: the barred
 *  gate and the boss fight door remain independent. `groups` never include a boss's group or his
 *  escorts. */
export interface BarredGate {
  id: number;
  /** The bar's solid(s) while barred: one box, or the shut leaves. Removed when it lifts. */
  bar: Box3[];
  /** The court it locks: a closed box whose y range is the court's FLOOR band (floor − 0.5 … floor + 3 m). Its XZ is the
   *  FOOTPRINT over which members count at any height: every walk, deck and stair a member can arrive on lies inside it.
   *  Its band is where the player counts as being in the court, and what `ambush.armAfter` asks about. */
  court: Box3;
  /** The court's FLOOR groups (never a gallery's or wall top's group, never a boss's group). Several BarredGate
   *  records may name the same `court` and `groups` (a ground gate and its wall-walk door lift together). */
  groups: number[];
  /** Its counted members are its GATEKEEPERS: once he has reached the shut gate, the HUD says how many have fallen and marks
   *  each living one (HudView.keepers). Everyone in `groups` is marked, so give them a group of their own. Keepers may stand
   *  in different places: one group each, all listed in `groups`, with a `court` that covers them all. Never on a gate
   *  with a hidden member (`EnemySpawn.ambush`) or a phantom: the level's validator rejects it. Absent = no line, no marks.
   *  HOW THEY HOLD IT: they stand far apart, so no rule of the floor band, the footprint or the watchdog applies, and nobody
   *  is alerted. Each holds the gate wherever he is, asleep or awake, until he has no HP left or is gone. One who is LOST is
   *  put back on his post with full HP, alert to the player if he had been woken or the player is within 20 m of it, else
   *  asleep. Lost = fallen through the world or embedded in a solid (as for any member), or more than 5 m off his post, on one spot and out of any fight for 90 s, with no way on foot from there to it (one who hovers can fly home). Only when that
   *  has failed twice running (no room there, or lost again at once) is he RELEASED: from then on he counts as fallen, in
   *  the save too, and the lift's event names him. At a load the gate is open exactly when no keeper lives:
   *  `RunSave.opened` is not read for it. */
  keepers?: true;
  /** Of `groups`, ONLY these authored spawn ids count (and are marked): a keeper may then stand with men of his own group, who
   *  follow him and need not fall. Every id must be a counted spawn of one of `groups`. Absent = everyone in `groups`. An
   *  empty list is a level fault: the gate waits for nobody, is reported, and stays shut. */
  only?: number[];
  /** (keepers) Where its court reaches beyond `court`, piece by piece: the temple's garden in its four seasons. Read ONLY by the screen's line and marks
   *  (gateKeepers.ts) and by the level check (barredGateProblems). Whoever fights by a court goes by `court`. Absent = `court` is all of it. */
  ground?: readonly Box3[];
  /** The court's name as it reads after "in" on the HUD's line ("the garden"): short, plain English. Absent = the line names no
   *  court. With `keepers`: the line then speaks as at a court ("Defeat all enemies to open the gate: 6 left in the village"), for keepers
   *  who are everybody there; their marks and every other rule of theirs stay. */
  courtName?: string;
  /** (keepers) The first resume point (`Checkpoint.id`) BEYOND this gate. A saved run that has reached it or a later one finds the gate open, its keepers alive or
   *  not: it passed here before the gate was built. A run that has not finds it as its keepers have it. Absent = no such run is let through. */
  openFrom?: number;
  /** Seconds the bar takes to lift (drawing only). Absent = 1.2 s. */
  liftTime?: number;
  /** A WAY IN THAT SHUTS BEHIND HIM (the user, for the walled village: "When you enter, the gate can close behind you and you
   *  have to clear the village before the second gate lifts"). Absent = the rule above: solid from load. Present: this gate
   *  starts OPEN, and the box is where the player must be for it to shut: closed, its XZ inside `court`'s, from ≈ 8 m in
   *  (nearer, the bars can turn solid between him and his camera).
   *  IT SHUTS when the player is alive with his feet on the ground inside the box, the court has a counted member left, none
   *  of them is outside its XZ footprint, and no body, his or an enemy's (a dead one that still lies there too), overlaps a bar (`barredGateShut` 'shutting',
   *  not solid yet). `shutTime` later the same is asked again, with the player anywhere over the court, in the air too: if it
   *  holds the bars turn solid ('shut'), else it swings open again ('open') and waits. With nobody counted any more it swings
   *  open at once. It never turns solid on a body, and it alerts nobody.
   *  IT OPENS AGAIN ('open') once he has stood on the ground outside the court for 1 s without a break (over the wall,
   *  knocked or put back out: never shut out), and after a death, since he comes back outside (`restored: true`, no swing).
   *  Walking in shuts it again. The court ends at this gate's inner face: no `bar` of it reaches into `court`'s XZ.
   *  IT LIFTS for good by the same rule and on the same step as every gate of its court. Lifted while it stands open, it
   *  simply never shuts (`barredGate` with `restored: true`: already open, no effect).
   *  MEMBERS OUTSIDE: they can come out through it to meet him. Whoever is alive and can walk back into the court, through
   *  this gate or any other that is not barred, holds every gate of the court and keeps this one from shutting, however far
   *  away he is and however long he takes: luring them out and slipping back in wins nothing. Only one with no way back is let
   *  go, after 30 s with the player inside (90 s at most if he fights on), and then no longer keeps it waiting.
   *  Only a lift is saved (`RunSave.opened`): a gate that is not in it loads open, so no load finds him behind shut bars.
   *  After a death it is never in `worldReset.shut`.
   *  Give the way out, an ordinary gate, the same `court` and `groups`, and the level a resume shrine outside with no member
   *  near it. Never together with `keepers`.
   *  VALIDATION: with both gates shut this court has no way out, by design; it rests on the lift rule and the watchdog. */
  shutsBehind?: Box3;
  /** (shutsBehind) THE DOOR BEHIND HIM IN A CLOSED ROOM: it begins to shut only once the alarm has gone off in the battle of one of `groups`
   *  (`Battle.room`; `BarredGatesOptions.alarm`), so he may come and go unnoticed until then. Everything else is as above. */
  shutsAtAlarm?: true;
  /** Seconds a `shutsBehind` gate takes to shut. Absent = 0.9 s. */
  shutTime?: number;
  /** A COURT THAT MAY BE CLEARED QUIETLY (the Mechanics Lead). Absent = the palace's watchdog. True: the 90 s without progress
   *  run only while a counted member is aware of the player or he is not sneaking; and whatever he does, the court is
   *  alerted after 240 s without a kill. What follows an alert is the same. Set it on every gate of the court (the level check asks). */
  quiet?: boolean;
  /** How the bar is drawn (visual only; no mechanic reads it); it applies to every box of this gate. Absent =
   *  'portcullis'. */
  look?: 'portcullis' | 'doors' | 'drawbridge' | 'barricade';
  /** A FULL HEAL at this gate (the user: "before the shogun, and only the shogun, you should get a full heal"). Absent = none.
   *  At most one gate per level may have it. The level validator must verify that it guards the exterior approach to the
   *  Shogun's fight door: its bar matches or abuts that opening, and the fort's `bossSpawnId` resolves to a spawn with
   *  `kind: 'shogun'` and `boss` equal to `'shogun'` or absent. `heal` is a closed box across the grounded approach, outside
   *  `sealInside ?? courtyard`, with walkable floor at its XZ centre.
   *  On each normal fixed step, after actors, projectiles, pickups, bells and barred-gate lifts, check the player's feet: if
   *  the bar is already open, the Shogun is alive, no boss fight is in progress (`BossFights.inFight`), and the player is
   *  alive, grounded, inside the box and below his current max HP, heal him to that max and emit `gateHeal`. A live lift on
   *  that step emits `barredGate` first; the heal does not wait for the lift animation or need a fresh entry. At full HP, do
   *  nothing. It repeats if he takes damage and qualifies again.
   *  A load restores the open gate, not a heal: do not check during load or spawn-in; the same rule applies once normal play
   *  resumes, after the max-HP sync. Death never heals or re-bars the gate; a shrine respawn still does its normal full
   *  restore, with no `gateHeal`. It changes HP only: no max increase, no ammo or ability refill, nothing in the save. */
  heal?: Box3;
}

/** A fort: walls the player can scale, roofs, gates, and a courtyard arena where a shogun waits. */
export interface Fort {
  id: number;
  name: string;
  bounds: Box3; // whole structure
  courtyard: Box3; // boss arena (also covered by a 'fortInterior' zone)
  /** Where the player counts as INSIDE for the gate controller (src/core/gates.ts): the door and wards close behind him
   *  only once his centre is in this box. Defaults to `courtyard`. A fort whose boss arena (`courtyard`) is inset from its
   *  walls sets it to the walls' inner faces, so a player fighting in the band between the arena and the walls is sealed
   *  in too, without growing the boss's arena. */
  sealInside?: Box3;
  entrances: Box3[]; // gates, wall-tops, roof gaps the player can get in by
  bossSpawnId: number; // EnemySpawn id of the shogun
  /** Optional door box in the main gate opening. While the shogun is engaged the game's gate controller
   *  (src/core/gates.ts) adds it as a dynamic solid and emits GameEvents.gate; renderers draw the door from it. */
  gate?: Box3;
  /** Optional: the gate's leaves for drawing the swing (`Fort.gate` stays the union box of the SHUT leaves). Each leaf
   *  hinges on a post at `hinge` (ground point), is `width` × `height`, and turns from `openYaw` (swung into the arena)
   *  to `shutYaw`. Renderers animate the swing over the `closeIn` seconds given by `GameEvents.gate`. */
  gateLeaves?: { hinge: Vec3; width: number; height: number; openYaw: number; shutYaw: number }[];
  /** Seconds the leaves take to swing shut (the gate controller's swing phase). Absent = 0.9 s. */
  gateCloseTime?: number;
  /** Run arenas: UNUSED IN PLAY. The spot of the shrine bell a mini-boss's ability used to wait at; the ability now comes
   *  the moment he falls (GameEvents.abilityUnlocked). Levels still author it and their validators still check it; no
   *  mechanic, renderer or HUD reads it. Nothing to do with the resume shrines (Checkpoint.shrine). */
  shrine?: Vec3;
  /** Run arenas: boxes that block the WAY ONWARD from level load until this fort's boss is defeated, then open for good.
   *  The gate controller adds them as dynamic solids at load and removes them on `bossDefeated` (emitting `gate` with
   *  `seal: true`). `gate` keeps its meaning (closes on engage, opens on defeat / disengage); point it at the entrance. */
  seal?: Box3[];
  /** Boss arenas that the player could otherwise leave mid-fight over low walls (user: shut doors lock you in; "you
   *  leave only by winning or dying"): boxes along the arena's perimeter, above and between its walls, that are SOLID
   *  exactly while the gate is solid (the gate controller adds them with the gate on `gate { closed: true }` and removes
   *  them on every later `gate { closed: false }`: boss defeated, disengaged, player death / resume). They are the
   *  boss's visible WARD (the Empress's wall of fire, the Ronin's ink veil), never an invisible wall: renderers draw
   *  them rising from the `gate` event with `closeIn` and gone on `closed: false`. The gate controller never
   *  shuts the gate (so never raises the wards) while any body is inside a ward box. Level validators must keep them
   *  clear of every spawn and standing spot, and butt-join them at corners rather than overlapping. Absent = none. */
  wards?: Box3[];
  /** The archers posted at this fort (EnemySpawn.fortId) keep the bow from before the 40 m one, at all times and whoever has
   *  thrown at them: they shoot up to 30 m and see 34 m when alarmed. For a fort whose posts would otherwise shoot at each
   *  other's attackers across its court. Absent = the ordinary reach (and still the 30 m while the fort's own boss fights). */
  shortBows?: true;
}

/** A CROSSING THAT NEEDS A POWER (the user: "we should find a way to hint at using phaze though so players dont get
 *  stuck"): a gap on the main path that nothing but the power crosses, and the one true way over it, for teaching it. Data
 *  only: no solid, no zone, nothing here moves or stops anybody. The numbers are Movement's measured ordinary jump, not
 *  drawn by eye, and a test plays them.
 *  GEOMETRY: world-space metres; points are feet poses; ids are unique and stable within a level. `near` and `landing` are
 *  closed boxes whose XZ footprints are disjoint, edges included; their Y bands are [floor − 0.5, floor + 3], the floor
 *  being `rise[0].y` for `near` and `lipY` for `landing`.
 *  THE TRAIL (render): along `rise`, then straight from `step.from` to `step.to`, the brightest part. The segment
 *  illustrates the tested jump; it does not set the power's range. Drawn while the player's `pos` is on the approach side of
 *  the DIVIDING PLANE, in the air and before the jump alike, wherever he is; hidden on or beyond it, because from there it
 *  shows a jump that would put him in the spray. The plane is vertical, square to the horizontal direction from `rise[0]` to
 *  `step.to`, through the XZ centre of `curtain`, or of the step's segment without one. `CharacterView.crossingReady` only
 *  makes a drawn trail flare; renderers never infer that from velocity, timers or interpolation.
 *  THE HINT: `GameEvents.hint`.
 *  CROSSED: latched when his grounded pose lies inside `landing` or one of the `beyond` boxes, at any time, a spawn or a
 *  resume included, however he got there; saved with the run by id; going back to `near` does not unset it. */
export interface Crossing {
  id: number;
  /** The power the crossing needs. */
  power: 'phase';
  /** The hint's ground on the near side: his feet inside, on the ground. */
  near: Box3;
  /** The far lip's ground: his feet inside, on the ground = crossed. */
  landing: Box3;
  /** The jump's arc in travel order, ≥ 2 points: from a grounded take-off inside `near` to its top, exactly `step.from`. */
  rise: Vec3[];
  /** Where the power's step starts and ends, level. `to` is beyond `curtain`, his body box there at least 0.3 m
   *  clear of it in XZ, and his own fall carries him on from there onto `landing`; without a curtain it is inside `landing`'s
   *  footprint. */
  step: { from: Vec3; to: Vec3 };
  /** The height of `landing`'s floor. */
  lipY: number;
  /** Ground past the crossing: standing there counts as crossed, however he got there. Absent = `landing` alone. Each box
   *  lies strictly on the far side of the dividing plane and is disjoint from `near`, edges included. Its Y range admits
   *  only grounded poses on dry, walkable far-side support, never a pose whose hazard box overlaps `deepWater`.
   *  (`CharacterView.crossingReady` goes by `landing` alone: it forecasts the jump the trail teaches.) */
  beyond?: Box3[];
  /** A sheet of ordinary boundary water across the gap that only the power's step gets past. It exactly matches a separately
   *  authored `deepWater` zone and adds no collision rule: the existing overlap and safe-return rules apply (no swept touch
   *  test, no damage, no promise of the exact ground he left). A directional Phase may pass through it but never ends
   *  overlapping it. Its XZ footprint lies wholly over boundary water, at least 3 m in XZ from `near` and from `landing`; its
   *  bottom is at the water's surface and its top at least 8 m above the upper face of both. VALIDATION: ordinary movement
   *  cannot get past it, and a safe return exists on either approach. Absent: the gap alone is the crossing. */
  curtain?: Box3;
  /** Jumps that make up one bridge in one direction (a pillar between its halves), in travel order: crossings with the same `chain`
   *  count their falls together, and only the last one's `landing` or `beyond` sets them back to zero. Their hint shows on the
   *  first one's `near` alone. Absent = a crossing of its own. */
  chain?: number;
  /** Falls before the hint's line shows (user: "If the player falls 3 times, add a reminder cue"). With it set there is no ghost.
   *  Absent = the line at once and the ghost after two falls. */
  lineAfter?: number;
}

export interface Checkpoint {
  /** Journey leg this belongs to (Level.chunks). Absent on levels without chunks. Never read by physics, AI or
   *  gameplay validators. */
  leg?: LegId;
  /** A RESUME POINT (a village shrine, or the shrine at an arena's approach): once the player has reached it (alive, on
   *  the ground, not in a boss fight, and either inside one of its `activateZones`, or within 4 m horizontally, less than
   *  2 m above or below it, with at least one continuous lane between him and the shrine clear. It looks along several
   *  lanes at two heights, so a single tree, a low prop or a rise in the ground does not hide it; levels keep anything wider
   *  clear of the shrine's reach. `shrineInReach` in src/game/resume.ts is the test. Keeping a shrine apart from the far side
   *  of walls, gates, floors and cliffs is the job of the level check in shrineBarriers.ts, which holds every shipped level
   *  to it), a death or a page reload resumes the run here, with the timer still running and deaths counted.
   *  THE FIRST TIME IN A RUN that he reaches a shrine it heals him to full (`heal`, source 'shrine'); never again at the same
   *  one, through deaths and reloads (`RunSave.shrines` remembers it).
   *  Plain checkpoints (absent / false) are hazard-return and debug anchors only.
   *  Level rule: no shrine stands within 5 m of the far side of a barrier. */
  shrine?: boolean;
  /** A MINI-BOSS'S EXIT (Fort.id): a resume point nobody walks to. It is reached in the step this fort's boss falls, whether or
   *  not the player outlives him, and never otherwise; from then on a death or a reload resumes the run here, as at a shrine
   *  (`yaw`, `name`, the resume-pose rules). It never heals: the fall does. `shrine` is absent, so no shrine rule, shelter or
   *  drawing applies; it is no plain checkpoint either: coming near it does nothing, and it is never a hazard-return anchor.
   *  Level rules: inside its own boss's arena or past its seal, never in another boss's arena, and listed among the
   *  checkpoints where it comes on the route; a valid place to stand, clear of every door's swing; nobody who can still be
   *  alive then within 24 m with a clear line to it (36 m for one who sees farther than 16 m, 44 m for an archer), and in no ambush's trigger.
   *  At most one per fort, never the Shogun's. */
  bossExit?: number;
  /** Extra boxes that also count as reaching it, besides its radius. A SHRINE: the player's feet inside any box, alive,
   *  grounded, not in a boss fight, besides its reach by distance (see `shrine`); a zone needs no line of sight, so it must lie
   *  wholly on the shrine's side of every barrier; e.g. the Fort shrine at the bridge's near end, whose only
   *  activation zone covers the bridge deck, so crossing toward the fort arms it (its reach by distance still applies too).
   *  A PLAIN checkpoint: the player's feet inside any box (alive) arm it as his hazard-return anchor, exactly as his
   *  checkpoint radius does, a zone hit winning over proximity; it is never saved and never a resume point. */
  activateZones?: Box3[];
  /** A SHRINE's OWN QUIET, in place of every class's circle round it (the Mechanics Lead, 2026-12-23): inside these boxes, height
   *  included, no enemy begins anything at the player, and outside them this shrine shelters nobody. Absent = each class's own
   *  radius, as ever. Read by `inShrineQuiet` in src/mechanics/shared/shrineQuiet.ts. */
  quiet?: Box3[];
  /** Facing on resume (radians). Absent = toward the next point of the main path. */
  yaw?: number;
  /** Shown when it is reached and on resume, e.g. 'Hamlet shrine'. */
  name?: string;
  id: number;
  pos: Vec3;
}

/** Look hints for the ink-wash renderer. */
export interface Backdrop {
  paper: string; // e.g. '#f2eee4'
  ink: string; // '#151515'
  wash: string; // blue-grey mountain wash '#5d7b9b'
  accent: string; // sun '#f08a4b'
  /** Direction TOWARD the sun (unit vector). */
  sunDir: Vec3;
  /** Exponential fog density (mist), e.g. 0.006. */
  fog: number;
  seed: number;
  /** Optional snow by altitude: world heights (m) where snow begins (`line`) and reaches full intensity (`full`), ramping
   *  linearly between (full > line). Purely visual: World Art accumulates snow on up-facing surfaces and VFX draws falling
   *  flakes, both reading `snowAt(level, y)` from core so they agree. Absent = no snow anywhere. */
  snow?: { line: number; full: number };
}

/** A waterfall. `lip` = world point at the centre of the lip, at the upper water surface; `foot` = world point at the
 *  plunge pool's water surface. `dir` = unit XZ direction of the incoming flow; `halfWidth` = half the sheet's width (m),
 *  measured perpendicular to `dir`. `drop` (m) is redundant and kept for compatibility: it must equal `lip.y - foot.y`
 *  and be > 0. */
export interface Fall {
  /** Journey leg this belongs to (Level.chunks). Absent on levels without chunks. Never read by physics, AI or
   *  gameplay validators. */
  leg?: LegId;
  lip: Vec3;
  foot: Vec3;
  dir: { x: number; z: number };
  halfWidth: number;
  drop: number;
}

/** A smooth wall-run guide along a curving or segmented structure (e.g. a palisade built of short boxes).
 *  Solids carrying `runLineId` allow wall-running along this polyline and count as one face for freshness and kicks. */
export interface RunLine {
  id: string;
  /** Ordered points along the runnable outer face (world XZ in m; topY = max runnable height at that point). */
  pts: readonly { x: number; z: number; topY: number }[];
  /** Which side of the polyline (p[i] -> p[i+1]) is runnable: +1 = left normal (-dz, dx), -1 = right normal (dz, -dx), or 'both'. */
  side: 1 | -1 | 'both';
}

export interface Level {
  name: string;
  bounds: Box3; // playable volume (camera & physics clamp)
  /** Optional journey structure for budgets, culling and per-leg builds. When present, every decor item, solid, zone,
   *  enemy spawn, river, fall, path, pickup, checkpoint, parkour route and drawn box carries `leg`, and lies inside at least one
   *  chunk of its leg. Physics, AI and gameplay validators never read `leg`; containment keeps using seals and forts,
   *  so a wrong tag can cost frames but never opens a route. Absent = one piece. */
  chunks?: LevelChunk[];
  terrain: TerrainData;
  /** Optional DRAW-ONLY ground beyond the playable area (a far ridge that hides the level's edge). Each is a heightfield
   *  in the same shape as `terrain` (its own origin, cell size and paint). Its XZ INTERIOR lies outside both `bounds` and
   *  `terrain`'s own footprint (which may extend past `bounds`); its edge may touch `terrain`'s mesh edge. Where they touch,
   *  the two RENDERED surfaces must agree along the whole shared segment (no crack, no step): either the edge vertices
   *  align one for one, or the producer stitches them (e.g. `terrain`'s edge heights linear between the far tile's
   *  coarser vertices), verified along the segment, not only at shared samples. The ground renderer draws it like
   *  `terrain`. Physics, AI,
   *  scatter, zones, water, chunks, budgets' collider counts and every gameplay validator ignore it: nothing can stand on
   *  it, and it never moves a solid or a random draw of the level it surrounds. Absent = none. */
  farTerrain?: TerrainData[];
  solids: Solid[];
  /** Optional smooth wall-run polylines referenced by `Solid.runLineId`. */
  runLines?: RunLine[];
  zones: Zone[];
  rivers: River[];
  /** Optional waterfalls between river reaches. `Level.rivers` holds separate surface reaches that never interpolate across
   *  a fall: an upper reach's last point is pulled back short of the lip (so its rounded cap stays behind it) and the lower
   *  reach starts somewhere in the plunge pool, not necessarily at `foot`. `falls` supplies the ribbon + validator data the
   *  reaches alone do not: renderers draw a near-vertical falling-water ribbon from `lip` to `foot` (foot may sit
   *  downstream of lip in XZ) plus foam / mist; validators check reaches against it. Absent = none. */
  falls?: Fall[];
  decor: Decor[];
  /** Static authored render data. Preserve these records in prebuilt level JSON; absence means none, not inferred
   *  geometry. Before rendering a prebuilt asset, check the shape of any present `drawn` list and fall back to building
   *  the level if malformed. Never serialize these records in a run save or use them to validate or select a resume
   *  pose; resume draws them from the loaded level. */
  drawn?: DrawnBox[];
  spawns: { player: Vec3; playerYaw: number; enemies: EnemySpawn[] };
  forts: Fort[];
  checkpoints: Checkpoint[];
  backdrop: Backdrop;
  /** Optional authored platforming lines (plan §11.11): wall-run / kick / ledge routes into arenas, onto perches, round
   *  posts, as shortcuts or to an ink cache. Validators reach-check each against MOTOR_REACH. Absent = none. */
  routes?: ParkourRoute[];
  /** Resume points a map update has removed: a run saved at `id` resumes at `to`, the nearest that remains in the same
   *  COMPARTMENT (the same gates and seals between him and the end, so he never stands before a gate that run has not opened, nor
   *  behind one it has); an earlier one only where there is none (null = the run's start). By this table only, never by
   *  distance at run time; entries may chain. Both count as reached, so neither heals again. A retired id is never used again.
   *  Absent = none. */
  retiredShrines?: { id: number; to: number | null }[];
  /** Optional pickups (ink caches). Rule (same as GameEvents.pickup): on touch the game heals a living player by up to one
   *  pip; only if HP increased is the pickup spent and `pickup` emitted (once). At full HP it stays available, nothing is
   *  emitted. Absent = none. */
  pickups?: Pickup[];
  /** The hidden finds (`Find`). Absent = none. */
  finds?: Find[];
  /** Optional named debug starts (src/game/debugStart.ts; `?at=<id>` or the backquote menu in dev builds), e.g. the start
   *  of each leg or a platforming line. `pos` is snapped to the ground (its y is a hint for stacked floors); `yaw` faces
   *  the way on. The game also derives starts outside / inside every fort and at every checkpoint. Absent = derived only. */
  sections?: { id: string; name: string; pos: Vec3; yaw: number; /** forts behind this start whose bosses are skipped (default 0) */ skip?: number }[];
  /** Optional walking paths for renderers (worn earth / stone washes, kept clear of ground foliage). Visual guidance:
   *  physics never reads these. Pursuit AI reads the path(s) named by a valid `ambush.pursuePath`; pursuit validation
   *  checks the reference and group agreement. Absent = none drawn. */
  paths?: LevelPath[];
  /** Hunts (see Hunt): ground where dispersed hidden phantoms hunt the player by ear. Absent = none. */
  hunts?: Hunt[];
  /** Dense growth with trails through it and no hunters (see Growth). Absent = none. */
  growths?: Growth[];
  /** Crossings that need a power (see Crossing). Absent = none. */
  crossings?: Crossing[];
  /** Barred gates (see BarredGate): each solid until its court's floor groups are cleared. Absent = none. */
  barredGates?: BarredGate[];
  /** Battles (see Battle): groups that fight as one, one warning at a time. Absent = none: every group as ever. */
  battles?: Battle[];
}

/** A group whose members share one turn: from the start of any member's warning until its hit is over (a spell's or a shot's flight
 *  included) no other member begins one; then `gap` s; the longest waiter goes next. At most one entry per `groupId`.
 *  For now only red ninjas may be members. battleProblems (mechanics/shared/battle.ts) says what else is refused. */
export interface Battle {
  groupId: number;
  /** s between the end of one attack and the next warning (0.4 to begin with). */
  gap: number;
  /** At most `max` members on foot within `within` m of the player by their own steps; one he walks up to backs away. Absent = no limit. */
  pressing?: { max: number; within: number };
  /** ONE YARD, SEVERAL BLOCKS (the drill yard): the first hit or fall in it, or a living member who has seen him for 0.5 s, alerts every block
   *  whatever the distance. Each other block turns to him with raised weapons for `raiseSec` s before it runs. For pressing, the near go
   *  before the far; the rest wait in a ring at 6–9 m, and the last three come by themselves. Each fallen leader gives him a heart.
   *  `waysPerStep`: how many members start their pursuit in one step after the alarm (0 = all at once). Absent = none of these rules. */
  yard?: { blocks: { leader: number; ranks: number[] }[]; raiseSec: number; waysPerStep: number };
  /** A CLOSED ROOM (the fortress's five): its ground is its floor, nobody of it leaves that floor or flees from it, and its door counts everybody in
   *  it, those up on beams too. Each class reads its own indoor manners off this alone. */
  room?: boolean;
  /** ONE FIGHT ON ONE GROUND: inside any of these boxes seen from above (height ignored), edges inside.
   *  Until it is won, members and red ninjas neither see, hear, follow nor attack him across its edge, and he cannot hit them across it
   *  (what was in the air or already warned of still lands). For any other class there is no edge: they see, hear, follow and hit him across it, and he them.
   *  Won, it is ordinary ground. Every member's post lies on it. 10 s outside, added up over one attempt, and the battle is
   *  as it was: every member whole, back and at its post. A member killed in a battle not yet won is never saved as dead.
   *  While it is neither won nor asleep the ground also takes the place of each member's own leash, unless his spawn has a narrower box of
   *  its own. Absent = none of this (the turn alone). */
  ground?: Box3[];
  /** Vertical platform leap pairs (Summer's stacked-platform tower): each pair connects a lower and higher ledge (3.5 m).
   *  Absent means nobody leaps; `low` and `high` mark the middle of a stretch of rim, not a single spot. */
  leaps?: readonly { readonly low: Vec3; readonly high: Vec3 }[];
  /** This knight holds the two upper platforms until the player stands on top, damages him, or spends `belowSec` total
   *  off both platforms after he wakes. Once released, hunts normally for the attempt. Absent = no hold. */
  towerHold?: { id: number; top: Box3; terrace: Box3; belowSec: number };
  /** GROUND ONLY WHILE ONE OF THEM LIVES, besides `ground` (the garden's tower and its three archers): each part's `boxes` count as `ground` does while any of its `ids`
   *  (members) lives. From the step after the last of them has fallen the player is outside there: the 10 s run, his hits from there are turned, nothing is begun at him.
   *  `above` (optional): only feet at or above this y are on the part (e.g. 1 m below the balcony floor, clear of double jumps beneath it); feet below it are on whatever
   *  `ground` says at that x/z. Whoever else stands there does not keep it, but may stay and fight on. A new attempt gives it back. Needs `ground`; never with `companies`.
   *  Absent = every box counts always. */
  groundWhileAlive?: { boxes: Box3[]; ids: number[]; above?: number }[];
  /** OUTSIDE WITH A FREE FIRST STRETCH (the pagoda's lower rooms and stair, below `below`, or climbable roofs at or above `above`): not part of `ground` (so no attack
   *  begins at him there and his throws cost nobody health), and the 10 s outside clock runs there except that the first `grace` s (absent: 2.5) of each visit do not count.
   *  `above` (optional): m; only feet at or above it are in the passage (below it falls through to `ground`).
   *  `refill` (optional): s on the ground before the free stretch comes back; absent = at once as today. Absent = no passage. */
  passage?: { boxes: Box3[]; below?: number; above?: number; grace?: number; refill?: number }[];
  /** ITS WOUNDS ARE KEPT: whoever has fallen in it stays down and whoever is hurt stays hurt, however often he leaves. Outside nothing new begins, what is
   *  in the air or already warned of still lands; after the 10 s open warnings are called off and its members go back to their posts, nobody healed and
   *  nobody brought back. In a boss's fight it sleeps, and wakes as it was. Only his death or a load makes it whole again. A member killed in it is never
   *  saved as dead before it is won. Needs `ground` or `companies`. Absent = after the 10 s it is as it was before it began. */
  keeps?: boolean;
  /** SEVERAL COMPANIES IN ONE BATTLE, each on a ground of its own (boxes, as `ground`; they never overlap), every member in exactly one. They share the
   *  one turn. Only the company on whose ground he stands begins anything; the others stand at their posts, guard up, turn his blows and take nothing
   *  from them, and no blow makes them join. As he crosses over, what is open still lands, the company he leaves walks back, and the other begins after
   *  it and after `gap`. On no company's ground he is outside for all of them. The ground of a company that has fallen is ordinary ground; the battle is
   *  won when every company has. Takes the place of `ground`, which is then left out. Absent = one body on one ground. */
  companies?: { ids: number[]; ground: Box3[] }[];
  /** At most `max` members UP at once; the others wait unseen and come as those fall. A waiting member counts as living. Only a class
   *  that can wait unseen (the white assassins) is held back. A white assassin with `ambush.unseen` waits so; in a battle with `up` its
   *  circle does not call it, a free place does. Absent = all at once. */
  up?: { max: number };
  /** Who stands by at first: awake, in plain sight at his post, his guard up, starting nothing. He joins when `fallen` of the others are
   *  down, when the player reaches `on` or `handsOn`, or when the player attacks him (or any member in `also`): then he joins at once.
   *  Any blow of the player's that reaches him counts as an attack, also one meant for somebody else: a shuriken, fire, the circle. He turns
   *  it, takes nothing from it and joins. While he stands by nothing takes health from him. He counts as living. Each `id` is a member's. Absent = nobody. */
  standBy?: {
    id: number;
    /** Join once this many other members have fallen. */
    fallen?: number;
    /** Join when the player's grounded feet are on any of these boxes (never while hanging under it). */
    on?: Box3[];
    /** Also join when the player's feet are inside one of these boxes while hanging, shimmying, climbing or mantling. Absent = no such arrival. */
    handsOn?: Box3[];
    /** Also join when any of these member ids is struck (e.g. a bay's paired archer). Absent = own blow only. */
    also?: number[];
  }[];
  /** How it begins. For `quiet` s nothing of theirs starts, not even an answer to a blow. The first turn is `first`'s (a member's id;
   *  absent = anyone's). Until `alone` s after the beginning at most one of them is within 6 m of him, and only one in his view begins
   *  anything. `mourning`: until it begins its members stand as mourners (CharacterView.mourning). Absent = like any fight. */
  opening?: { quiet: number; first?: number; alone: number; mourning?: true };
  /** IN ACTS, in their order (the garden): it begins as he steps on its ground, seen or not. `keeper`: a member's id, who stands by, turning every blow, until
   *  his act opens; only the first act may have none. Act 2 opens with two of wave 1 left or 40 s after act 1, each later one 4 s after a keeper's fall. Won
   *  as the last keeper falls: the reds still up break off. Needs `ground`; never with `companies`, `wisps` or `standBy`. Absent = one fight from first to last. */
  acts?: {
    keeper?: number; company?: number[]; caster?: number;
    /** The open act's fight goes with the player over the whole of the battle's own ground: its people follow him there, and the clock for leaving runs only outside that. The act's `ground` stays the section its people start, hide and hold in. Absent = the act's ground is the fight's. */
    roams?: true;
    /** This act's own ground (the middle and its quarter), in the place of Battle.ground while it is open. As it opens he has 4 s to walk over. Absent = Battle.ground. */
    ground?: Box3[];
    /** A second ronin (a member's id, in no company, there from the start as the keeper is): stands by while the keeper fights; swaps after 3 hits, 12 s, strike on second, or fall. Absent = single keeper. */
    second?: number;
    /** 'all': the act is over when everybody of it is down (keeper, second, company, wave). Absent = ends when its keeper falls. */
    ends?: 'all';
    /** `pressing.max` while this act is open. Absent = the battle's own. */
    press?: number;
    /** Main enemies of this season: season ends when the last main falls (remaining fodder break and run). Absent = keeper or ends:'all'. */
    mains?: number[];
    /** Live enemy cap on the floor during this season (e.g. 16). Absent = default floor cap. */
    maxAlive?: number;
    /** Swelling fodder cap tied to `of`'s health fraction (`at: [2/3, 1/3]`, `caps: [4, 6, 9]` or `[6, 9, 12]`). `ids`: the members this cap counts and holds back; absent = all fodder. Absent = fixed cap. */
    swell?: { of: number; at: [number, number]; caps: [number, number, number]; ids?: number[] };
    /** One-time fodder refill when a main enemy falls and another main still stands, by `batch` (default 3) after `signSec` (default 3 s). `for`: parallel to `ids` — `ids[i]` comes only if `for[i]` has fallen; absent = first missing count. Absent = no refill. */
    refill?: { ids: number[]; for?: number[]; own?: number[]; to: number; from: string[]; batch?: number; signSec?: number };
    /** Later sub-waves in this season triggered by engagement on a box (`engagedOn`) or named ids falling (`allFallen`), optional `after` s delay. Absent = none.
     *  `fallbackBox` limits only the standing timer, defaulting to the engagement box. */
    later?: { ids: number[]; from?: string[]; after?: number; when:
      | { kind: 'engagedOn'; id: number; box: Box3; fallbackSec?: number; fallbackBox?: Box3; /** ... and so many s after the act opened they come wherever he stands. Absent = never by themselves. */ anywaySec?: number }
      | { kind: 'allFallen'; ids: number[] }
      /** Count distinct falls in this act, or wait after the last of the alternate list falls. `orStruck` also calls the wave on a standby's first turned hit. */
      | { kind: 'fallenCount'; ids: number[]; count: number; orAll?: { ids: number[]; afterSec: number }; orStruck?: number }
      | { kind: 'healthAt'; id: number; fraction: number }
    }[];
    /** TIDES (the user, 25 Dec: "recurring tides of ninja enemies"; "they should instantly fan out"; "a fourth member that is either a white ninja or an archer").
     *  Fours of fodder that come one after the other in a chain. `of[k]`: tide k's members (three blades and a fourth), who come whole or not at all out of the hiding place `from[k]` (Battle.hides).
     *  The first `opening` tides (absent = 1) come as the act opens. Tide k + 1 shows its sign when one of tide k is left, and comes out when the last has fallen and the sign is over; or after
     *  `lastManSec` (absent = 3) in which that last one has neither opened a warning nor been hit. From tide `half.from` (zero-based) on they wait until all of `half.allFallen` are down, and `half.after` s more:
     *  a season's second half, whose leader comes out with that tide. A tide that is due has first claim on `maxAlive`. As they appear its members fan out round the player (mechanics). Absent = none. */
    tides?: {
      of: number[][]; from: string[];
      /** `or[k]`: tide k's OTHER hiding place (null or absent: none). The place is chosen once, as the tide's sign goes up, and never after: its own if it passes,
       *  else its other if that passes, else its own all the same. If it has `cover`, he must see none of the four from where his camera is.
       *  Without `or` a tide's own place is not tested: as ever. */
      or?: (string | null)[];
      /** `clear` (m, default 12): a place passes only if the player's feet are at least so far, in plan, from where its four come into being: its `exit`, or, at a place with a `by` way, its `at`, for they run that way in the open and are seen coming. */
      clear?: number;
      opening?: number; lastManSec?: number; half?: { from: number; allFallen: number[]; after?: number };
      /** (with `half`) THE HALF's TIDES DON'T WAIT BEHIND THE TIDES BEFORE THEM. When `half.allFallen` have fallen (and `half.after` is over), the half's first tide
       *  shows its sign at once, however many of the tide before it still stand. A tide already showing its sign comes out as signed; only tides of the earlier
       *  half that have shown no sign yet move: they come after the half's own, out of `late` instead of their own place. And once every main of the act has fallen,
       *  each tide still to come shows its sign as soon as the one before it is out, without waiting for anybody's fall. Never two signs at once; a tide still comes
       *  whole, and `maxAlive` holds. Absent: one after the other, as ever. */
      halfFirst?: { late: string };
      /** ONCE EVERY MAIN OF THE ACT HAS FALLEN, the tides still to come don't wait for the tide before them to fall: each shows its sign as soon as the
       *  one before it is out. A tide already showing its sign comes out as signed. Never two signs at once; a tide still comes whole, and `maxAlive`
       *  holds. Absent: one after the other, as ever. (`halfFirst` has this clause of its own; a season with `halfFirst` needs no `afterMains`.) */
      afterMains?: true;
      /** s from the fall of a tide's last man to the next tide's sign: a break in which nobody new comes (the sign's own time comes on top). A last man who hides holds it up for
       *  `lastManSec` at the most. Absent = the sign shows while one of the tide is left, as ever. */
      breathSec?: number;
      /** With breathSec, no bow of this act starts a draw from the break through the next tide's sign. Open draws finish. */
      breathHoldsBows?: true;
      /** Once every main of the act has fallen no further tide is called. Absent = they still come, as ever. Not together with `afterMains`. */
      endWithMains?: true;
      /** With `endWithMains`: the last tide is not cancelled once every main has fallen; it shows its sign next (after the tide that is still up, and its breath). Absent = as without it. */
      lastAlways?: true;
      /** (with `opening`) The opening's tides come in WITH THE ACT's ENTRANCE: they are admitted as the act opens, without a sign; the shell's entrance leads them in, and
       *  their fan and its 1.5 s begin as it hands them back. Whoever of them has no room under `maxAlive` then follows the moment there is: only an opening with this
       *  switch may split a four for room, taking its ids in order (the gate keeps its lane order). Absent: the opening's tides show their sign as the act opens and come
       *  out after it, as ever. */
      entrance?: true;
    };
    /** Stair heads, bridges and feet of climbs (feet positions): blade fodder off its turn takes them and stands there in his view, at most 3 at once, one always left free. Absent = none. */
    holds?: Vec3[];
    /** While `whileAlive` lives and the player's last grounded floor lies inside `box`, `caster` begins nothing.
     *  With `rest`, hold only during `whileAlive`'s turn and for `rest` seconds after each cast ends. An open cast finishes. */
    casterHold?: { caster: number; whileAlive: number; box: Box3; rest?: number };
    /** Max active white (phantom) ninjas in this act while a main still lives (excess whites stay hidden in their hiding place, never waiting in plain view). Absent = 1 (GARDEN.whitesUp). */
    whitesUp?: number;
    /** (`mains` with `ends: 'all'`) These never keep the act open: as it ends they break off with the stragglers (archers left at their posts). Absent = everybody counts. */
    leaves?: number[];
  }[];
  /** (acts) Hiding places fodder emerge from, 3 s after a sign shown there (Garrison gardenWaves.ts). Absent = none. */
  hides?: {
    id: string; at: Vec3; exit: Vec3; maxAtOnce: number; sign: 'bamboo' | 'wood' | 'sand' | 'ice' | 'bridge' | 'wall' | 'door';
    /** They come into being BEHIND these trunks as his camera sees them, two behind each, `behind[0]` and `behind[1]` m beyond the trunk on the line from the
     *  camera through it; the spots are worked out as they appear. Absent: lined up across `at`, as ever. */
    cover?: { trunks: { x: number; z: number }[]; behind: [number, number] };
    /** Their way from where they come into being to `exit` (feet positions, in order), run in the open before they fan out. Absent: straight to `exit`. */
    by?: Vec3[];
  }[];
  /** (acts) THE MARK IN THE MIDDLE, seen from above: the battle begins as he steps in here and not anywhere on its ground. Until then no member sees him from off the mark, nor can he hurt one from there. Absent = begins anywhere on ground. */
  starts?: Box3;
  /** (acts) THE WARNING STRIP: so many m beyond the open act's ground he is still in the fight, they press him, his hits count, and the 10 s stand; `Battles.away()` says so with
   *  `warning`. A `passage` and a closed `groundWhileAlive` part stay outside, however near. Absent = none. */
  strip?: number;
  /** The waves of a battle in acts, at most one an act, waves[k] in acts[k]: `ids` are its reds (six, of this group, in no other wave). The first comes as act 1
   *  opens, each other one at half its keeper's health or when few reds are left, descending 2 at a time while fewer than 8 reds are on the floor. */
  waves?: { ids: number[] }[];
  /** TWO TURNS side by side instead of one: `far` are the members (ids) who shoot, all others are the blades. One warning open in each, and no two hits of
   *  different members within `sep` s (absent: 1). `gap`: the far turn's own pause after an attack that was let go, in s (absent: the battle's `gap`).
   *  `blades`: how many of the blades' warnings may be open at once (absent: 1). Absent = one turn for all. */
  lanes?: { far: number[]; sep?: number; gap?: number; blades?: 1 | 2 | 3 };
  /** Wisps of a battle: one rises as it begins, one from `from` (a point on the ground) after each member's fall, two at a time at
   *  most. Never a kill. The battle is won when the last member AND the last wisp are gone. Needs `ground`. Absent = none. */
  wisps?: { from: Vec3 };
  /** The well of a battle for a heart: its spot on the ground. Locked from the start, for everyone to see; open once the battle is won, and
   *  it stays open until he has drunk: one heart more (never beyond eight) and full hearts, once a run. The save keeps both by `groupId`,
   *  which is therefore fixed for good. Needs `ground`. Absent = a battle without a reward (the stables' keepers).
   *  To be drawn it needs a decor 'routeMarker' tagged 'heart-well' on that spot; its solids are tagged 'heart-well' and
   *  'heart-well-roof', and its body stands over the spot, or he cannot drink through it. */
  well?: Vec3;
  /** Reds who press him go through doors and up inner stairs after him, at most 3 inside (the garden's pagoda). Absent = false, as today. */
  indoors?: boolean;
  /** With indoors: one box per room, in world metres, excluding balconies. Omit for the ceiling test. */
  indoorRooms?: Box3[];
  /** After descending, the Sorceress may cast her lights at a player standing above her on this battle’s active ground. Absent: she still waits below. */
  sorceressCastsUp?: boolean;
  /** Marked leaping places for a named ronin ('wanderer') across broken stairs (e.g. the Watch's collapsed 5th flight): he walks intact flights on two floors and leaps these marks both ways. Every other wanderer plays as today. Absent = none. */
  wandererLeaps?: { id: number; marks: { low: Vec3; high: Vec3 }[] };
  /** Tree crowns / overhead canopies the sorcerer may neither hover nor charge with his head inside (passing below is fine). Absent = none. */
  canopies?: Box3[];
}

/** A battle as it stands, for the picture and the HUD: the game hands over the list of all of them every frame, right from the first one
 *  after a load (WorldRenderer.setBattles). */
export interface BattleView {
  groupId: number;
  /** 'waiting': nobody has woken yet, or it has just started over. 'asleep': a boss is in his fight with the player, and it is as at its
   *  start. 'won' also in a loaded run in which it was won. */
  state: 'waiting' | 'fighting' | 'won' | 'asleep';
  /** s outside its ground used up in this attempt, of 10 */
  outside: number;
  /** its wisps risen in this attempt, of how many in all. Absent: it has none. */
  wisps?: { risen: number; of: number };
  /** Its lid is falling: how far, 0..1. The rule counts it (battles.ts), drawing and light only read it. Absent while `state` is 'won' = it is
   *  down and he may drink; so it is right from the first frame after a load. */
  opening?: number;
  /** Its well has been drunk from in this run: nothing is left in it. The game adds it. (Locked while `state` is not 'won', then open.) */
  drunk?: true;
}

export type PathSurface = 'earth' | 'stone' | 'stairs' | 'boards';
/** A walking path's centre line. `earth` and `stone` are painted as a terrain wash from the polyline and width; `stairs`
 *  and `boards` are already solids (stair treads, bridge decks): existing solids stay the source of geometry and collision,
 *  so renderers blend the wash into their ends and never paint across them. */
export interface LevelPath {
  /** Journey leg this belongs to (Level.chunks). Absent on levels without chunks. Never read by physics, AI or
   *  gameplay validators. */
  leg?: LegId;
  id: string; // e.g. 'grove', 'toll-road', 'gate-stairs'
  /** World-space XYZ points on the walkable surface, in walking order (≥ 2): the terrain for earth / stone, the treads or
   *  deck (not the terrain below) for stairs / boards. */
  points: Vec3[];
  /** Full width in metres (width / 2 either side of the centre line), typically 3–4. */
  width: number;
  surface: PathSurface;
  /** The critical path through the level: painted stronger than side paths and readable from ~30 m. */
  main?: boolean;
}

export type ParkourMove = 'wallRun' | 'wallKick' | 'gap' | 'ledge' | 'mantle' | 'vine' | 'runUp' | 'shimmy' | 'drop';
/** One move of a line. `at` is the move's world-space FEET ENDPOINT (where the player's feet are when the move is done);
 *  its start is the previous move's `at` (or `route.start` for the first), and the last move's `at` equals `route.end`.
 *  Validators and the route bot read these; wall / ledge roles are derived from the referenced ids — authors never
 *  overwrite `Solid.tag` (roof graphs and other systems read it). */
export type ParkourStep =
  | {
      move: 'gap';
      at: Vec3;
      /** Which reach limit the gap is authored against (MOTOR_REACH): a plain jump, a double jump, or an air dash. */
      mode: 'jump' | 'doubleJump' | 'airDash';
    }
  | {
      move: Exclude<ParkourMove, 'gap'>;
      at: Vec3;
      /** The solid the move uses (a runnable wall, an intended ledge, a vine solid). */
      solidId?: number;
      /** A climb Zone the move uses instead (a vine / climbable zone that is not a solid). */
      zoneId?: number;
    };
export interface ParkourRoute {
  /** Journey leg this belongs to (Level.chunks). Absent on levels without chunks. Never read by physics, AI or
   *  gameplay validators. */
  leg?: LegId;
  id: number;
  /** lesson (teach a move early) · entry (into an arena) · opener (a perch above a squad) · flank (round a post) ·
   *  shortcut (must beat the walked path's par) · cache (ends at a pickup). */
  kind: 'lesson' | 'entry' | 'opener' | 'flank' | 'shortcut' | 'cache';
  start: Vec3;
  end: Vec3;
  /** The intended moves in order (see ParkourStep for the endpoint convention). */
  moves: ParkourStep[];
  /** Expected completion time (s) for a competent player. */
  par: number;
  /** True: the only way forward (validators demand 5 / 5 jittered bot passes). Absent = optional. */
  mandatory?: boolean;
  /** Fort.id of the arena this line enters, if any. */
  arena?: number;
}
export interface Pickup {
  /** Journey leg this belongs to (Level.chunks). Absent on levels without chunks. Never read by physics, AI or
   *  gameplay validators. */
  leg?: LegId;
  id: number;
  pos: Vec3;
  /** 'pip': restores one health pip (never above max). */
  kind: 'pip';
}

/** A hidden thing that is his for the rest of the run once he has it: saved at once, kept through deaths, never refilled. */
export interface Find {
  /** While this enemy lives the find stays on its stone. A kill kept by a save removes the guard. */
  guardId?: number;
  /** Fixed for good and unique among all finds of the level (a range of their own, apart from pickups, spawns and shrines): the
   *  save keeps it. The id of a find that is removed is never used again. */
  id: number;
  /** 'shuriken': he carries one more shuriken from then on. */
  kind: 'shuriken';
  /** Where it lies: `y` = the surface under it, which may be a beam or a roof high above the ground. A level check wants a
   *  surface there. */
  pos: Vec3;
}

// ---------------------------------------------------------------------------
// CHARACTER / PROJECTILE VIEW DATA (mechanics -> render). Pure data, rebuilt every frame.
// ---------------------------------------------------------------------------
/**
 * Animation state. One union for all characters; a renderer falls back to the closest pose it knows.
 * Player uses most; ninjas a subset; shoguns idle/walk/run/windup/attack/sweep/slam/thrust/recover/stagger/hurt/dead.
 */
export type AnimState =
  // locomotion
  | 'idle'
  | 'walk'
  | 'run'
  | 'sprint'
  | 'skid'
  | 'jump'
  | 'doubleJump'
  | 'fall'
  | 'land'
  | 'crouch'
  | 'sit' // resting on the ground (enemies around a camp fire); 'standUp' plays on alert
  | 'drill' // practising at his post, unalerted (`EnemySpawn.rest: 'drill'`): the class's practice clip in a loop; no hit, no warning
  | 'standUp'
  | 'sneak'
  | 'slide'
  // parkour
  | 'wallRun' // running along a wall; see wallNormal (wall is on the side the normal points away from)
  | 'wallRunUp' // running straight up a wall
  | 'wallSlide'
  | 'wallJump'
  | 'wallCling' // brief stick on a wall before a kick (≤ 0.35 s); body to the wall, see wallNormal
  | 'climb' // on a climbable face; see wallNormal + climbDir
  | 'ledgeHang'
  | 'mantle'
  | 'shimmy' // hanging from a ledge and moving sideways along it; see climbDir
  | 'vault'
  | 'waterSkim'
  | 'swim'
  // evasive
  | 'dodge'
  | 'airDash'
  // offence
  | 'swipe' // short shadow-swipe; see comboIndex
  | 'airSwipe'
  | 'chargeWindup' // holding attack; see charge 0..1
  | 'chargeSpin' // circular charge attack
  | 'throw'
  | 'bowDraw' // archer drawing / aiming (hold); aim direction via CharacterView.aim
  | 'bowRelease' // archer loosing an arrow
  | 'portal' // phantom crouched inside its ink portal (presence rising), about to leap out
  | 'leapStrike' // phantom leaping out of the portal into its strike
  | 'assassinate'
  | 'dropAttack' // the dive: blade down, falling fast; animProgress 0 → 1 over the predicted dive duration
  | 'dropLand' // impact pose + landing recovery (0.25 s on a hit, 0.55 s on a miss)
  | 'shove' // heavy samurai shoving a player who keeps swiping into its guard window
  | 'windup' // enemy/boss telegraph
  | 'attack' // enemy strike
  | 'sweep' // boss horizontal sweep
  | 'slam' // boss overhead slam
  | 'thrust' // boss lunge
  | 'recover'
  // reactions
  | 'suspicious'
  | 'alerted'
  | 'hurt'
  | 'stagger'
  | 'dead'
  | 'assassinated'
  // four-boss run: boss + player abilities
  | 'rush' // a charging dash-strike (Bandit King, Shogun, player Rush)
  | 'levitate' // hovering while charging a fire attack (Dragon Empress, Shogun, player Ink Fire charge)
  | 'cast' // releasing a fire attack
  | 'shadowStep' // a short ink teleport-strike (Hollow Ronin, Shogun)
  // sprint / slide attacks (user) and their reactions
  | 'sprintAttack' // attack while sprinting: a lunging rush slash that pushes the target back
  | 'slideAttack' // attack while sliding: a low leg cut
  | 'knockdown' // a light enemy swept off its feet (leg cut): on the ground, cannot act
  | 'getUp' // rising from a knockdown
  | 'berserk' // the player's Berserk activation flourish (the live state is CharacterView.berserk)
  | 'recoil' // the player's sword swing bounced off a guard (every target of the swing met a guard): a short recovery, no combo advance
  | 'finisher' // the player's execution of a finishable enemy (0.6 s, opened by a launcher / leg sweep / heavy stroke; may begin with a short lunge)
  | 'finished' // an enemy being executed by a finisher (the receivers' pose: the body holds it in place, facing the attacker)
  // combat variety (user 2026-12-18): the heavy verb, its launcher, directional light strokes
  | 'heavyAttack' // right-click heavy stroke
  | 'launcher' // light-light-heavy: a rising stroke that throws a light enemy into the air
  | 'lunge' // forward-held light: a closing thrust
  | 'backSlash' // back-held light: a retreating slash (a short hop back)
  | 'wideSlash' // side-held light: a wide arc for groups
  | 'launched' // a light enemy thrown into the air by a launcher (juggle window)
  // spirits (the wisp)
  | 'rise' // a wisp rising from its marked spot before it can act (presence ramps in)
  | 'dissolve'; // a wisp fading out: killed, or its fight ended (no corpse)

export type Awareness = 'unaware' | 'suspicious' | 'alert' | 'searching';

/** Snapshot of the Sorceress's crescent Petal Tsunami (reuses the wave's strips array; fixed at its starting line even if she warps). */
export interface PetalWaveView {
  from: Vec3;
  yaw: number;
  phase: 'swell' | 'rise' | 'roll';
  t: number;
  dist: number;
  width: number;
  height: number;
  thick: number;
  lead: number;
  strips: readonly { u: number; at: number; floor: number; live: boolean }[];
}

/** One landing-spot cue for the Sorcerer's 24-ball sky-rain (published from hang through fall; absent if blocked by a roof/tree). */
export interface RainMarkView {
  deckY?: number; // Height of the floor this pool lands on. Absent = on the ground as ever.
  x: number;
  y: number;
  z: number;
  radius: number;
  left: number;
  of: number;
}

export interface CharacterView {
  id: number;
  kind: CharacterKind;
  /** Which run boss this actor is (copied from its EnemySpawn.boss), so its look is right before engagement. Absent = not
   *  a run boss (or the legacy shogun). */
  boss?: BossId;
  /** Ninja class (archer / phantom look + animations); absent = 'blade'. */
  ninjaClass?: NinjaClass;
  /** Sorceress dress and spells. Absent = she keeps her red. */
  sorceressSeason?: 'autumn';
  /** Costume from the leader's spawn, independent of the current season. */
  gardenLeader?: EnemySpawn['gardenLeader'];
  /** The season of the temple's garden whose battle this actor belongs to: the colours of its ninjas (user 2026-12-25). Only drawn;
   *  the game puts it on the view. Absent = ordinary colours. A leader's own costume (`gardenLeader`) goes first. */
  gardenSeason?: 'spring' | 'summer' | 'autumn' | 'winter';
  /** Snow-forest phantom from an ambush spawn (the white, stronger assassin variant; user 2026-12-19); retained after
   *  springing, including phase and death. Absent = an ordinary actor. */
  snowAssassin?: boolean;
  /** 0..1 visibility for phantoms mid-teleport (0 = vanished); absent = 1. Renderers dissolve the body into ink. */
  presence?: number;
  /** A mourner at a battle's grave (Battle.opening.mourning): 1 until the battle begins, evenly down to 0 over its quiet beat. Absent in
   *  every other fight. */
  mourning?: number;
  /** PLAYER only: the id of the crossing (`Level.crossings`) whose trail flares now, telling him to press the power. It leads
   *  the window by 0.1 s (Movement's measured lead), because he reacts to it. THE TEST, on every step while he is airborne
   *  from that crossing's `near`: seven independent trials from the same current state, his movement input and camera yaw
   *  held, no new action presses except one fresh directional press of the power, on this step or 1 to 6 fixed steps on. A
   *  trial fails if he lands, returns or dies before the press, or if his feet are below `lipY` at the press. The press must
   *  commit at once under the ordinary combat and movement rules. With a `curtain`, that step itself must cross it from the
   *  approach side to the far side and end with his body box at least 0.3 m clear of it in XZ. Then, the same input held,
   *  his first ground contact must be inside `landing`, before any return or death. True if any trial succeeds. Absent
   *  while an attack, throw or cast is active. Published by the simulation; absent = no flare. */
  crossingReady?: number;
  /** True while the actor cannot be targeted (a phantom phased out with no possible strike: alive and counted; it
   *  re-enters the fight only by an ordinary marked arrival, though it may rematerialize unmarked when its fight ends
   *  — the player dies or leaves its leash). Lock-on drops / retargets it and pick never chooses it. Absent or false =
   *  the normal targeting rules apply (ordinary teleports can still prevent a new lock). */
  untargetable?: boolean;
  /** True on a DRAWN shadow of a hunt (see Hunt): a woken hunter pacing the player, phased and harmless. Its view also
   *  has `presence` 0 and `untargetable` true; renderers draw a walking silhouette instead of the presence dissolve.
   *  An UNDRAWN shadow has `presence` 0 and no `shadow`. `untargetable` governs targeting only, never drawing.
   *  Cleared when its marked arrival opens. Absent or false = not a drawn shadow. */
  shadow?: boolean;
  /** A hunt member's marked arrival cut. Publish from the sim step that emits `teleport` 'appear' for that cut (or,
   *  for a strike opened on foot without a portal, the step that emits its 'leap' `enemyTelegraph`) through the step
   *  the cut executes, hit or miss. Clear on the next step, or on the cancellation step if no cut executes. Absent
   *  before the mark, on shadows, on arrivals without a cut, and outside a hunt. Follow Hunt's
   *  GLADES rules: entering a glade does not by itself clear an open tell that is still allowed to finish.
   *  `pos` is the cutter's world-space feet at the cut, not the portal or target; `yaw` is the cut's facing in
   *  radians (yaw 0 = +Z). During the tell, publish the cut pose the leap would use if launched that step. For
   *  the led cut, commit the target's XZ point at the mark if the player's XZ speed is at least 8.5 m/s: project
   *  his then-current velocity through the tell plus leap. This commits the target, not the resolved landing.
   *  Otherwise use the current perceived target. At launch, fix the resolved landing and cut yaw. If the leap
   *  stops short and still swings, update to the shortened cut pose; on the execution step publish the exact
   *  feet and yaw used by the cut, even if the actor moves again later that step.
   *  The hit volume is a 2 m XZ sector, ±60° about `yaw`, spanning ±1.2 m vertically about the cutter's chest
   *  (`pos.y` + 0.6 × body height). For the ground warning, draw all XZ points within
   *  `Math.SQRT2 * BODY_SIZE.player.radius` of the sector, including around the apex, sides and outer arc
   *  (same padding as `groundTell`'s `cutWedge`). Padding is visual only: a hit requires body-box overlap
   *  with the unpadded volume and remains subject to the existing hit rules.
   *  Draw the warning even at `presence` 0; `untargetable` does not gate it. Unrelated to `aim` (throw/bow
   *  direction). View only: gameplay must not read this field. */
  strikeAim?: { pos: Vec3; yaw: number };
  /** A shuriken he has just evaded (docs/mechanics/star-guard.md). Set anew by each evaded star: the drawing restarts its reaction whenever `n`
   *  changes. `kind`: his class's way; `fromYaw`: the direction the star came from (world yaw); `t`: 0..1 through the reaction (0.5 s at most).
   *  Also set, with `n` unchanged, for the move he makes after the star that struck him.
   *  Absent = no reaction is running. It says nothing about the 3 s of guard, which are the rule's alone. */
  starEvade?: { n: number; kind: 'roll' | 'step' | 'duck' | 'parry' | 'guard' | 'vanish' | 'drift'; fromYaw: number; t: number };
  /** Archer leaning over a hip-high cover during a downward draw: exact world-space bow/arrow-start position (`view.yaw` = cover outward normal, `aimDir` = true 3D shot aim); absent = upright draw as today. */
  leanOverBow?: Vec3;
  /** Set on a dead actor's view: unit direction of the killing blow (the lethal `hit` event's `dir`), so the body falls
   *  away from it even if a wall stopped the knockback. Absent = renderers use the view's velocity. */
  deathDir?: Vec3;
  /** Feet position, world (already interpolated for rendering by the game). */
  pos: Vec3;
  vel: Vec3;
  /** Body facing yaw (radians). */
  yaw: number;
  anim: AnimState;
  /** Seconds since `anim` began. */
  animTime: number;
  /** 0..1 progress through a timed action (swipe, dodge, windup, mantle…), else 0. */
  animProgress: number;
  /** Swipe combo step 0,1,2… (alternating swipe arcs). */
  comboIndex: number;
  /** Optional: the attack an enemy/boss is winding up (set during 'windup', same kinds as GameEvents.enemyTelegraph),
   *  so the character renderer can pick the matching pre-strike pose. Absent = unknown (renderer falls back). */
  telegraph?: 'slash' | 'throw' | 'sweep' | 'slam' | 'thrust' | 'shoot' | 'leap' | 'rush' | 'fire';
  /** The telegraphed attack is COMMITTED (light hits no longer interrupt it; e.g. a blade's slash past its commit point).
   *  Mechanics set it; renderers mark the moment (VFX brush-lock / pose accent). Absent = not committed / unknown. */
  telegraphCommitted?: boolean;
  /** Enemies, from the beginning of an attack's warning until its blow (a charge's run too, when `telegraph` is no longer set): he is inside the
   *  picture, but his warning can't be read from the player's camera, because his chest or head, or his weapon, is covered. The mark hangs at his place. Absent = false. */
  signHidden?: boolean;
  /** Phase of the current attack, when the producer knows it: renderers time anticipation / follow-through on it. */
  attackPhase?: 'startup' | 'active' | 'recovery';
  /** The Hollow Ronin's / Shogun's punish window right after a teleport (0.9 s / 0.7 s): normally hard to hit, he is
   *  open while true. VFX/Characters cue it. Absent = false. */
  exposed?: boolean;
  /** Seconds left in the current `exposed` window (recoveries included), when the producer knows it. Renderers drain
   *  their countdown from it. Absent = unknown: renderers show the window without a countdown. */
  exposedLeft?: number;
  /** The Sorceress's ward. 'up': whole, it turns what is thrown; 'drawn': its light is in the mirror she holds, in the last part of a
   *  charge and the release, and throws land; 'down': broken, throws land. The blade lands always. Absent = this actor has none. */
  ward?: 'up' | 'drawn' | 'down';
  /** Seconds until a broken ward is whole again (with ward 'down'); 0 or absent when it is not broken. */
  wardLeft?: number;
  /** The Sorceress alone: on her balcony ('perch'), on her way down from it ('descent', once), or in the duel on her ground ('duel'). */
  stage?: 'perch' | 'descent' | 'duel';
  /** The Sorceress alone: s for which she still hangs still after a spell, the player's opening. Absent = she does not. */
  openLeft?: number;
  /** A boss's rage (the Shogun master's phase-3 rage — the Bandit King's power taken by the final boss; the Bandit
   *  King's own): seconds of rage left. Renderers draw the rage look and aura (red ink streaming off him) while
   *  present. Absent = not enraged. */
  enragedT?: number;
  /** The Shogun master's levitated fire cast in progress (the Dragon Empress's power): which pattern ('bolts', her
   *  floor 'line', her five-bolt 'fan') and where in it he is. Absent = not casting.
   *  The sorcerer publishes 'fan' or 'ring', and `castPhase` 'charge' ALL THE TIME between two spells (his staff filling, `castT` 0..1);
   *  the warning itself is `telegraph`, the last 1.2 s of it.
   *  The Sorceress's own: 'lights', three lights that leave one after another; 'burst', her ward draws in and bursts round her. */
  castPattern?: 'bolts' | 'line' | 'fan' | 'ring' | 'cage' | 'lights' | 'burst';
  castPhase?: 'rise' | 'charge' | 'release' | 'land';
  /** 0..1 through the current `castPhase` (with `castPhase`; absent otherwise), like `footworkT`. */
  castT?: number;
  /** With castPattern 'fan' (and 'line'): the yaw (radians, same convention as `yaw`) the volley's centre line will be
   *  fired along, as it would be if released now (it tracks the target through the charge, fixed at release).
   *  Absent = renderers use `yaw`. */
  castAim?: number;
  /** The Sorceress's crescent Petal Tsunami while active (absent = no wave; fixed at its start and stays if she warps). */
  petalWave?: PetalWaveView;
  /** With castPattern 'lights': 3 (usual) or 6 (≤ 50% health, every other light cast); absent otherwise. */
  lightCount?: 3 | 6;
  /** Sky-rain landing cues while the Sorcerer's rain balls hang or fall (reused array; absent otherwise). */
  rainMarks?: readonly RainMarkView[];
  /** Horizontal metres from his position to where the cast stops, clipped to the first solid (so a pillar that blocks a
   *  bolt shows as cover). 'fan': one entry per bolt, left to right (to its floor contact, or its range); 'line': one
   *  entry, the line's length to the first wall. Absent = renderers draw a short direction tell only. */
  castReach?: number[];
  /** A charger winding up, his aim still turning: the ground he would cover if he ran on this step, as `rushLane` publishes
   *  it (XZ rectangle a → b, square ends, the body included); while he has lost sight of the player it points at where he
   *  last saw him. Absent once the line is fixed (`rushLane` takes over) or the wind-up is broken off. */
  rushAim?: { a: Vec3; b: Vec3; halfWidth: number };
  /** An actor another one summoned (the Shogun master's phantom echoes, the Hollow Ronin's power): the summoner's id.
   *  Renderers draw the echo look. Never fodder: never a kill, never counted by streaks, spill or finishers. */
  summonedBy?: number;
  /** The Shogun master's two-stage fight (user: "if you clear the first half of the health … you crack his armor and he
   *  plays more fast and aggressive", and "give him an updated model when the armor break happens"): true from the
   *  armour-break beat on (stage 2). Renderers draw the cracked-armour model and the shatter. Absent = intact. */
  armourCracked?: boolean;
  /** The Hollow Ronin's second half (user: "a visible half-health change"): true from the first tick of his half-health
   *  beat on (he re-forms in it). Renderers draw his second-half look. Absent = first half. */
  secondHalf?: boolean;
  /** The Shogun master's heavy finisher: true during the tell of the cut that ends a vanish string in which at least one
   *  echo actually swung, the one cut that costs 3 pips. It is final from the tell's first tick. Renderers draw a distinct
   *  held tell (e.g. a blade glint) so the extra damage reads before it lands. Absent = an ordinary cut. */
  heavyCut?: boolean;
  /** When `anim` is an upper-body override over locomotion (e.g. the player's Fire `cast`), the motor's own animation
   *  underneath it, its clock and its progress, so the renderer can keep the legs on the real locomotion (a double jump
   *  or a landing during the cast) instead of latching the state it saw before the override. Absent = no override. */
  motorAnim?: AnimState;
  motorAnimTime?: number;
  motorAnimProgress?: number;
  /** A boss's footwork between attacks (the Shogun master): the move in progress, or absent. None of these is an
   *  attack: 'dashTell' is the crouch before 'dashIn'; a hit lands during any of them. `footworkT` runs 0..1
   *  through that move. Direction comes from `vel`; the hop's height is in the published position.
   *  'engage' is the beat as he engages from dormant: he turns to face the player and draws; no attack. `footworkT`
   *  runs 0 → 1 over it.
   *  The heavy samurai (v2): 'pivot' is his turn-in-place step toward the player in neutral; 'stepIn' is the step into a
   *  cut during its wind-up (the hit volume follows the steel). Neither is an attack. */
  footwork?: 'engage' | 'sidestep' | 'backstep' | 'dashTell' | 'dashIn' | 'hop' | 'pivot' | 'stepIn';
  footworkT?: number;
  /** While `telegraph` is set: the `animProgress` (0..1) at which the attack can no longer turn (`telegraphCommitted` becomes true). Absent = unknown. */
  commitAt?: number;
  /** A blow this actor has just turned aside with his blade: which side it came from (HIS own left / right, or high), and a count that goes up with every one. Present only while the parry plays; absent once it is over or cut short. */
  parry?: { side: 'left' | 'right' | 'high'; seq: number };
  /** Player abilities (live state, incl. early cancellation): Berserk active (invincible, ink-spray aura) / Phase
   *  invisibility active (renderers ghost the mesh + scarf; VFX draws the wisp outline). Absent = false. */
  berserk?: boolean;
  phased?: boolean;
  /** The animProgress (0..1) at which this attack's forward step is complete and the feet are planted (e.g. swipe 1:
   *  0.187, 0.133 on a whiff). Mechanics set it during attacks; Characters plant the feet from here on. Absent = unknown. */
  plantAt?: number;
  /** Optional body-language hints (the Shogun's fluid footwork; any actor may set them). MECHANICS set them; CHARACTERS
   *  read them for posing. Absent = derive from yaw / velocity.
   *  lookYaw: absolute world yaw (radians) the head and shoulders face — they lead the hips into a turn.
   *  turnDir: an intended turn in progress, actor-relative (-1 left / 0 none / 1 right).
   *  feint: a half-step that will not commit. While feinting, mechanics leave `telegraph` / `telegraphCommitted` unset and
   *  emit no `enemyTelegraph`, so VFX shows no attack tell for it.
   *  stance: 'guard' (light, breathing, ready) or 'planted' (weight set before a commitment). */
  lookYaw?: number;
  turnDir?: -1 | 0 | 1;
  feint?: boolean;
  stance?: 'guard' | 'planted';
  /** Charge 0..1 while in chargeWindup. */
  charge: number;
  /** The player, while he charges his circle with the Dragon's Breath in it: how many Fire charges it will spend. Absent otherwise. */
  swirlFire?: 1 | 2 | 3;
  grounded: boolean;
  /** Surface normal of the wall being run on / climbed / slid on (horizontal unit vector), else null. */
  wallNormal: Vec3 | null;
  /** Climb input direction on the wall plane (-1..1 each: x = sideways right, y = up), else null. */
  climbDir: Vec2 | null;
  /** Body height currently in use (crouch/slide shrink it). */
  height: number;
  /**
   * Body radius currently in use (m), when it differs from `BODY_SIZE[kind].radius` (the 2.5 m Shogun master: 0.5625).
   * Absent = `BODY_SIZE[kind].radius`. Renderers size contacts, armour, cloth and traces from it.
   */
  radius?: number;
  hp: number;
  maxHp: number;
  /** True during i-frames (dodge). Renderer may ghost / afterimage. */
  invulnerable: boolean;
  /** 0..1 flash amount after taking a hit. */
  hitFlash: number;
  /** Enemy awareness (player: always 'unaware'). */
  awareness: Awareness;
  /** Player only: hidden from enemies (sneaking in grass/shadow). Renderer may fade. */
  hidden: boolean;
  /** Aim direction (unit, pitch included): the throw while anim === 'throw'; the bow while 'bowDraw' / 'bowRelease'. Else null. */
  aim: Vec3 | null;
  /** Lock-on target actor id (player), or the actor this enemy is targeting, else null. */
  targetId: number | null;
  /** Enemies that guard (the heavy samurai). What a hit on the FRONT arc meets right now:
   *  'deflect' = stopped (neutral: idle, approach, circle, turn); 'heavy' = lands at × 0.25 (his wind-up and active swing);
   *  'light' = lands at × 0.6 (his recovery); 'open' = no guard (staggered, dead). Flanks and back are always open.
   *  Absent = the actor does not guard. Characters draw the guard pose from 'deflect' (no new `anim` state). */
  guard?: 'deflect' | 'heavy' | 'light' | 'open';
  /** Half-angle of the guarded front arc about `yaw`, degrees (the heavy: 55). */
  guardArcDeg?: number;
  /** True while a guard break has him staggered (`anim: 'stagger'`; finishable at or below half health). */
  guardBroken?: boolean;
  /** ENEMIES. True while a finisher from the living player would EXECUTE this enemy on this tick (a blade or archer
   *  launched, swept or staggered; a bandit staggered or down; a heavy whose guard is broken at or below half health).
   *  It says an execution would succeed, not that the player has earned one: the 'Finish' prompt is combat's
   *  (ControlCue 'finish'), shown only after the player's own opener. Bosses publish false. */
  finishable?: boolean;
  /** ENEMIES. At or below the health fraction at which a finisher becomes possible for this class (a heavy: half
   *  health, one guard break away from an execution). For a "wounded" read on the model. */
  wounded?: boolean;
  /** BOSSES. Ink beads still to bleed this fight (each heals the player one pip when his sword lands in an opening
   *  while he is below full health). Draw whatever count is published; absent on bosses that have none yet. */
  inkBeads?: number;
  /** Seconds until this actor's own fire can hurt again, while its opening holds it back (the Dragon Empress's 1.4 s
   *  openings). Covers every fire of its: the `fireZone`s it owns and a meteor's burning top. Draw them sunk to embers
   *  while it is above 0.5, flaring up from 0.5 to 0. Absent = not held. */
  fireHeldFor?: number;
  /** THE PLAYER. Seconds until the next Phase step is allowed (0.5 s after each step); 0 or absent = ready. */
  phaseLock?: number;
  /** THE PLAYER. Air Phase steps left in this airborne period (2 after leaving the ground); present only while airborne. */
  airPhaseLeft?: number;
  /** THE PLAYER. Attack-rate multiplier in effect (2 while Berserk is active); absent = 1. */
  attackRate?: number;
}

export interface ProjectileView {
  id: number;
  /** 'fireBolt': a thrown flame (player Ink Fire, Dragon Empress, Shogun); 'cleaver': the Bandit King's thrown cleaver. */
  kind: 'shuriken' | 'kunai' | 'arrow' | 'fireBolt' | 'cleaver' | 'light';
  /** 'light' only (the Sorceress's): seconds until it flies back to her while it hangs in the air (`vel` is zero then, and it hurts whoever touches it).
   *  Absent = it is flying. */
  hangLeft?: number;
  nth?: number; // Sorceress light only: 1, 2 (leads the runner), or 3 within this cast, through hang and return
  /** A light carries the colours of the Sorceress who cast it. */
  sorceressSeason?: 'autumn';
  owner: Faction;
  pos: Vec3;
  vel: Vec3;
  /** Spin angle (radians) around the flight axis. */
  spin: number;
  /** Stuck in a surface (no longer dangerous); renderer draws it embedded. */
  stuck: boolean;
  /** A charged Ink Fire bolt's level (1 tap, 2 / 3 held); absent on every other projectile. */
  level?: 1 | 2 | 3;
  /** Seconds until it expires if it hits nothing (from the launch's own life, counting down). Renderers limit landing
   *  tells to its reach: speed × lifeLeft. Absent = unknown. */
  lifeLeft?: number;
}

/** Everything the HUD needs. */
export interface HudView {
  hp: number;
  maxHp: number;
  shuriken: number;
  shurikenMax: number;
  /** Charge 0..1 while charging the spin attack. */
  charge: number;
  /** While touch `chargeAttack` wind-up runs: 'heavy' (letting go strikes heavy/launcher) or 'spin' (letting go spins); absent otherwise. */
  chargeStage?: 'heavy' | 'spin';
  /** Boss bar when engaged with a shogun, else null. */
  boss: {
    name: string;
    /** With `stage`: the CURRENT stage's pool (the Shogun's armour, then his cracked stage). */
    hp: number;
    maxHp: number;
    /** which boss (title card, bar styling); absent on legacy shoguns */
    id?: BossId;
    /** Two-stage bosses (the Shogun master): 1 = armoured, 2 = armour cracked. The HUD draws one bar per stage. Absent =
     *  a single-stage boss. */
    stage?: 1 | 2;
  } | null;
  hidden: boolean;
  /** Context prompt e.g. 'Assassinate' when available. */
  prompt: string | null;
  /** World position of the lock-on target's chest (HUD draws a reticle), else null. */
  lockOn: Vec3 | null;
  /** The lock-on target is farther than a thrown shuriken (E) can hit: the throw still flies at it and drops short.
   *  The HUD draws the lock's mark differently (dimmer or broken). Absent/false = within reach, or no lock. */
  lockOutOfReach?: boolean;
  /** Chest of the foe a throw (shuriken E or Fire R) would hit now, with no lock-on (the shared auto-target pick);
   *  null/absent when there is none. The HUD marks it so the player sees who a throw will hit before throwing. */
  throwTarget?: Vec3 | null;
  /** Fire's own auto-target (chest), published only when Fire is ready and its target differs from `throwTarget` (a fat
   *  bolt and a dropping shuriken can meet different bodies first; each weapon resolves its own). The HUD draws it as a
   *  second, flame-tinted mark, distinct from the throw mark and lock-on. Absent/null = Fire's target is the one
   *  `throwTarget` shows, or Fire has none. */
  fireTarget?: Vec3 | null;
  paused: boolean;
  dead: boolean;
  /**
   * What the player can do RIGHT NOW in context (mechanics fill it): e.g. 'climb' while airborne facing a climbable
   * face, 'assassinate' when the prompt is up, 'cutArrow' while an arrow is incoming. The HUD's control-cue system
   * teaches the matching key on first encounters and fades once the player has used it. Absent = unknown.
   */
  affordances?: ControlCue[];
  /** The player's CharacterView this frame (the game fills it): anim-based cue mastery, filtering the player's events. */
  player?: CharacterView;
  /** Sorceresses in this frame, for the one-time lesson when a ground swing passes under one. */
  sorceresses?: readonly CharacterView[];
  /** Pointer lock state (the game fills it): the HUD shows "Esc — free the mouse" while locked, "Click — look" when not. */
  mouseLocked?: boolean;
  /** The player's boss abilities, always all three in AbilityId order (locked ones greyed). Absent = no ability system. */
  abilities?: AbilityView[];
  /** The current run (the game fills it). Absent = free play (POC pages). */
  run?: RunView;
  /** Pause menu only: how many secrets of each kind this run has found, and how many the finished journey holds. Never where they
   *  are. A kind the build does not have yet is left out. Absent = no counters. */
  secrets?: readonly { kind: 'wellspring' | 'shuriken'; found: number; total: number }[];
  /** The kill streak: kills in hand without taking damage, its tier (0 below 3 kills, 1 at 3, 2 at 6, 3 at 10) and the
   *  best this run. Absent = no reward system. */
  streak?: { count: number; tier: 0 | 1 | 2 | 3; best: number };
  /** Ink Fire held to charge (only while R is held): the level the release would cast, progress 0..1 toward the next
   *  level (1 at the top level the charges allow), and whether R is still held. */
  fireCharge?: { level: 1 | 2 | 3; progress: number; holding: boolean };
  /** WHAT OPENS THE SHUT GATE BEFORE HIM (the user: "either tell you that there are gatekeepers (and add targets to them) or that
   *  you must clear all enemies to open the gates"). One line at a time, for the nearest gate that has one; the HUD and touch
   *  draw from this alone.
   *  A BARRED GATE is REACHED once he was alive within 20 m of the shut bar with a clear line from his eyes to it, or touched it.
   *  Latched per gate for the run and saved with it: a death or a reload keeps it, a new run starts without. Present while he is
   *  alive, has reached the gate, the gate is shut and he is in its area: over its `court`'s XZ, or within 30 m of the bar.
   *  ALSO, for a court without keepers, reached or not and wherever he is: from the step in which one of those the gate waits for
   *  dies and all who are left are in hiding. For 8 s, or until one of them rises, nobody is left, or, if he was outside the court
   *  when it began, he comes over it; it carries no mark, any other line that is due goes before it, and the gate does not count as reached by it.
   *  THE LINE, by `says`: absent = its gatekeepers (`BarredGate.keepers`): "Defeat the gatekeeper" when `total` is 1, else "Defeat
   *  the gatekeepers: `fallen` of `total`"; 'all' = a court without keepers: "Defeat all enemies to open the gate: `left` left",
   *  with `court` (`BarredGate.courtName`) "Defeat all enemies to open the gate: `left` left in `court`", `left` being exactly
   *  those the gate waits for in this step; 'boss' = an undefeated mini-boss's `Fort.seal`, with `name` as it reads after "Defeat"
   *  ("the Bandit King"): only within 8 m of the seal, in sight of it or touching it, never while a boss is engaged, and not
   *  remembered.
   *  THE MARKS: one over each of `living`, also through walls and trees; an arrow at the screen's edge for one out of view.
   *  Keepers: all who live. 'boss': none. 'all': only the last one, so that nobody has to search the court for him: at once if
   *  he is in plain sight; never one without a body. Also each one in plain sight who holds it from OUTSIDE ITS COURT: from the
   *  moment he is out there with the player over the court until he falls, hides or is back in it, wherever the player goes
   *  meanwhile. While there is such a mark the line stays as well, unless another gate's is due.
   *  NONE ON ONE IN HIDING, wherever he is, but the last one, once the player has been over the court for 10 s without leaving it
   *  while he was that (10 s in a row: a living enemy within 30 m of him on alert starts them again); then until he is out of hiding
   *  or holds the gate no longer, outside the court like any other out there. In the court this mark brings the line with it, at a gate he has
   *  not reached too. `left` is never 0 while the gate is shut.
   *  `open`: for 3 s after a live lift that happens while this is present, `living` is empty and the line says that the gate
   *  is open. A lift restored at a load shows nothing. Absent or null = draw nothing.
   *  A WELL (`Battle.well`): only while he stands within 3 m of it with a clear line to it, and not once it is drunk; `gateId` is the
   *  battle's `groupId`, `living` is empty, `open` false. 'well' = locked: "Defeat its guardians to open the well: `left` left", `left` =
   *  the members still to fall, those who wait unseen included; once they have all fallen, its wisps still to fall; 'wellShut' = a boss
   *  fights him, so its battle is asleep: "The well is shut while `name` hunts you" ("the Bandit King"); 'wellWaits' = a member is gone
   *  from the game without having fallen, so the battle cannot be fought now: "The well stays shut until its last guard returns";
   *  'wellOpen': "Hold V to drink", `drinking` 0..1 = how far he has drunk, 0 while he does not; 'wellHunted' in its place for as long as
   *  he may not: "You cannot drink while an enemy hunts you". He cannot drink while a living enemy within 30 m of him is alert. The
   *  nearest of gate, seal and well speaks. */
  keepers?: {
    /** BarredGate.id; for 'boss' minus the fort's id; for a well its battle's groupId. */
    gateId: number;
    says?:
      | { kind: 'all'; left: number; court?: string }
      | { kind: 'boss'; name: string }
      | { kind: 'well'; left: number }
      | { kind: 'wellShut'; name: string }
      | { kind: 'wellOpen'; drinking: number }
      | { kind: 'wellHunted' }
      | { kind: 'wellWaits' };
    /** All its keepers (or members), those who fell before a reload included. */
    total: number;
    /** Those with no HP left, gone from the sim or released: up by one in the step one falls. */
    fallen: number;
    /** The others who are marked, by ascending id. `pos` = the top of the head, interpolated for this frame like the characters. */
    living: { id: number; pos: Vec3 }[];
    open: boolean;
  } | null;
  /** Cinematic boss entrance active (bossEntrance.ts): quiet skip cue from the second viewing on. */
  bossEntrance?: {
    /** 0..1 over the entrance duration. */
    progress: number;
    skippable: boolean;
    skipHint?: string;
    /** Optional inscription over the shot. Without it only the skip cue can appear. */
    title?: {
      name: string;
      line?: string;
      season?: 1 | 2 | 3 | 4;
      /** Leader's shot in entrance fractions; defaults to the whole entrance. */
      from?: number;
      to?: number;
    };
  } | null;
  /** Seconds left before leaving a battle's ground resets it (shown from the 2nd second outside as "Return to the fight" with a brush stroke beneath it; null/absent when inside or before 1 s). `warning`: on a battle's outer strip (Battle.strip), where the sign shows from the first step while the clock stands still. */
  battleAway?: { left: number; of: number; warning?: boolean } | null;
  /** A battle that begins on a mark has started over while he lives: "Return to the seal", in the place of `battleAway`, until he steps on it. `pos`: the mark's middle; `hidden`: something solid covers it, so it counts as out of his picture. null/absent: as ever. */
  battleReturn?: { pos: Vec3; hidden?: boolean } | null;
}

// ---------------------------------------------------------------------------
// THE RUN: climb the valley and defeat the four bosses in order without dying; a local leaderboard ranks completed runs.
// ---------------------------------------------------------------------------
export type BossId = 'banditKing' | 'dragonEmpress' | 'hollowRonin' | 'shogun';
/** Run order (mini-bosses first; each unlocks one ability) and display names. */
export const BOSS_ORDER: readonly BossId[] = ['banditKing', 'dragonEmpress', 'hollowRonin', 'shogun'];
export const BOSS_NAMES: Record<BossId, string> = {
  banditKing: 'The Bandit King',
  dragonEmpress: 'The Dragon Empress',
  hollowRonin: 'The Hollow Ronin',
  shogun: 'The Shogun',
};

/**
 * One ability per mini-boss (user design, 2026-12-18):
 *  - berserk (X, from the Bandit King): an ink-spray aura shows you are enraged; invincible for 5 s; 30 s cooldown.
 *  - fire (R, from the Dragon Empress): a secondary ranged attack with area damage and push-back; 3 charges that refill
 *    more slowly than shurikens.
 *  - phase (F, from the Hollow Ronin): pushing a direction PHASES (teleports) you that way and costs HALF the phase
 *    charge; pressing it while not moving makes you invisible and undetectable for up to 5 s, until you attack, and
 *    costs the WHOLE charge. 10 s cooldown to refill.
 */
export type AbilityId = 'berserk' | 'fire' | 'phase';
export const ABILITY_ORDER: readonly AbilityId[] = ['berserk', 'fire', 'phase'];
export interface AbilityView {
  id: AbilityId;
  unlocked: boolean;
  /** Seconds of cooldown left (0 = ready); for charge-based abilities, time until the next charge. */
  cooldown: number;
  cooldownMax: number;
  /** Charge-based abilities: charges available now / at most (fire: 3; phase: 1, spent in halves — a directional phase
   *  uses 0.5, invisibility uses 1, so `charges` can be fractional). Absent = a single-use ability. */
  charges?: number;
  chargesMax?: number;
  /** Seconds left of an active effect (berserk's invincibility, phase invisibility); absent when not active. */
  active?: number;
  /** 0..1 while holding to charge (if an ability charges); absent otherwise. */
  charging?: number;
}

/** One boss's split time in a run. */
export interface BossSplit {
  boss: BossId;
  /** Run time in seconds when this boss fell. */
  at: number;
  /** Length of the winning attempt in seconds (from `bossEngaged` to `bossDefeated`); absent if no clean engage was seen. */
  fight?: number;
}

/** A finished run as stored on the leaderboard. Only COMPLETED runs are ranked (by time, ascending); kills are a column. */
export interface RunResult {
  /** Run time in seconds (simulation clock, pauses excluded). */
  time: number;
  /** Score kills: each enemy (spawn id) counts once; a kill at kill-streak tier 1/2/3 weighs 1.5/2/3 (may be fractional). */
  kills: number;
  /** Deaths during the run (each resumes at the last shrine reached; user: "track deaths over the run"). */
  deaths?: number;
  /** Bosses defeated (4 = completed). */
  bosses: number;
  completed: boolean;
  /** Wall-clock end time (ms since epoch). */
  at: number;
  /** Unique player kills landed with `hit.kind === 'assassination'` (spawn ids counted once each, same rules as `kills`). Absent on older runs. */
  assassinations?: number;
  /** Per-boss splits in `BOSS_ORDER` (run time at defeat + winning fight length from `bossEngaged`). A boss without an entry: unknown, he fell before this was recorded. Absent on older runs. */
  splits?: BossSplit[];
  /** Game build version (short git commit SHA) that produced this run. Absent when unknown. */
  build?: string;
}

export interface RunView {
  state: 'running' | 'won' | 'dead';
  /** Seconds since runStart (simulation clock). */
  time: number;
  kills: number;
  /** The run's UNIQUE kills: spawn ids counted once each (a respawned enemy re-killed and runtime actors never count).
   *  Kill-earned heart pips are earned on this count (see GameEvents.maxHealthUp); the HUD's progress reads it. `kills`
   *  above is the score, which carries streak weights. */
  uniqueKills?: number;
  /** Deaths so far this run. */
  deaths?: number;
  /** Bosses defeated so far (0..4); the next boss is BOSS_ORDER[bosses]. */
  bosses: number;
  /** On the end screen: this run's result, its rank (1-based) when it placed (completed runs only), and the top entries.
   *  Restart: R, Space or click (the game listens). */
  result?: RunResult;
  /** undefined while running; null when finished but unranked (death, or slower than the top entries); else 1-based. */
  rank?: number | null;
  /** On the end screen: this browser's local leaderboard for this level + seed (completed full clears only, best first:
   *  the clear time, then fewer deaths, then more kills; at most 10), this run included when it placed (`rank`). Absent
   *  for a practice start or before the run ends. The HUD draws it with its time, kills and deaths columns. */
  leaderboard?: readonly RunResult[];
  /** On the end screen: an X (Twitter) post intent with this run's score and a link to the game. The game shows a
   *  "Share on X" link that opens it; the HUD may also draw the score card it describes. */
  shareUrl?: string;
}

/** A burning ground patch (Dragon Empress / Shogun / player Ink Fire), from the shared fire-field registry. Never on
 *  water. The game passes these to VfxSystem.update each frame; GameEvents.fireZone / fireZoneEnd bracket its life. */
export interface FireZoneView {
  deckY?: number; // As on fireZone; absent on ordinary ground.
  id: number;
  pos: Vec3;
  radius: number;
  /** Seconds since creation, and total lifetime. */
  age: number;
  duration: number;
  faction: Faction;
  /** Scheduled activation in seconds since creation. When `lit` is omitted, draw the footprint as a warning while
   *  `age < dangerStart`, and as burning otherwise. `duration` includes the warning. If `dangerStart` is also omitted,
   *  there is no zone-wide delay; any per-body grace still applies. */
  dangerStart?: number;
  /** Low fire: metres above the TERRAIN under a body's feet up to which the lit zone hurts it. The height is the feet's
   *  height over the terrain at that point, never over a box top: feet carried higher clear it (a jump, or a platform
   *  that raises them above `hurtHeight`; a lower platform does not). A low-fire zone lies on the terrain: fire on a
   *  solid top (a meteor's burn) is its owner's own rule, not a `hurtHeight` zone. Draw it no taller. Omitted: the
   *  existing vertical damage rules apply. */
  hurtHeight?: number;
  /** This frame's result of the owner's zone-wide damage-admission predicate. When present, renderers must use
   *  it as-is: `true` means burning, `false` means warning. Do not recompute it from `age` and `dangerStart`.
   *  When omitted, use the `dangerStart` fallback. Per-body damage rules still apply. */
  lit?: boolean;
}

/** Player actions the HUD can teach with a contextual key cue (left-hand keys + mouse; see the controls table above). */
export type ControlCue =
  | 'look'
  | 'move'
  | 'jump'
  | 'doubleJump'
  | 'sprint'
  | 'dodge'
  | 'sneak'
  | 'slide'
  | 'climb'
  | 'wallRun'
  | 'wallJump'
  | 'ledge'
  | 'mantle'
  | 'waterRun'
  | 'swim'
  | 'attack'
  | 'heavy'
  | 'launcher'
  | 'charge'
  | 'throw'
  | 'lockOn'
  | 'switchTarget'
  | 'assassinate'
  | 'backstab'
  | 'plunge'
  | 'dropAttack'
  | 'cutArrow'
  | 'releaseMouse'
  | 'sprintAttack' // attack while sprinting: the rush slash
  | 'slideAttack' // attack while sliding: the leg sweep
  | 'finish' // a finishable enemy in reach: attack executes it (the 'Finish' prompt)
  | 'berserk' // X: Berserk is ready
  | 'fire' // R: an Ink Fire charge is ready
  | 'phase' // F: a Phase step (with the stick) or the invisibility (standing still) is available
  | 'fireCharge'; // hold R: a charged cast is possible (two or more charges), or one is being held

// ---------------------------------------------------------------------------
// EVENTS (mechanics -> VFX / UI / audio / camera). See src/core/events.ts for the bus.
// ---------------------------------------------------------------------------
export type HitKind = 'swipe' | 'spin' | 'shuriken' | 'assassination' | 'enemySlash' | 'enemyShuriken' | 'enemyArrow' | 'drop' | 'shogunHeavy' | 'hazard' | 'rush' | 'fire' | 'enemyRush' | 'enemyFire' | 'sprintSlash' | 'legSweep' | 'heavy' | 'launcher' | 'finisher';
export type SurfaceKind = SolidMaterial | 'terrain' | 'grass' | 'water';

export interface GameEvents {
  /** A sword attack begins on an enemy outside the picture, or more than 90° off his look, measured from the player
   *  (auto-target): the camera may swing toward him. */
  attackTurn: { targetId: number; pos: Vec3 };
  /** Sword swipe started. The arc lies in the plane through `pos` with normal `planeNormal` (flat swipe: up).
   *  `dir` is the arc's BISECTOR (unit, the centre of the swept wedge); `arc` is the total swept angle (radians);
   *  `radius` its reach. Sweep sense: even comboIndex sweeps right-handed about planeNormal, odd sweeps back. */
  swipe: { ownerId: number; pos: Vec3; dir: Vec3; planeNormal: Vec3; radius: number; arc: number; comboIndex: number; air: boolean; /** pressed inside a swipeWindow: the stronger timed swipe */ timed?: boolean;
    /** Which stroke (absent = an ordinary combo swipe): directional lights, the heavy, the launcher. */
    style?: 'thrust' | 'back' | 'wide' | 'heavy' | 'launcher' };
  chargeStart: { ownerId: number; pos: Vec3 };
  chargeRelease: { ownerId: number; pos: Vec3; radius: number; charge: number;
    /** THE DRAGON'S BREATH in the player's charged circle: how many Fire charges it spent, and the fire it lays on the ground round `pos` — out to
     *  `fireRadius` m, burning for `fireDuration` s, on the ground at `groundY`. All absent without the power or a charge of it. */
    fireLevel?: 1 | 2 | 3; fireRadius?: number; fireDuration?: number; groundY?: number };
  hit: { attackerId: number; targetId: number; pos: Vec3; damage: number; kind: HitKind; dir: Vec3; killed: boolean; heavy: boolean;
    /** The hit landed through armour at a reduced multiplier: 'heavy' × 0.25, 'light' × 0.6. Absent on a full hit. */
    armoured?: 'heavy' | 'light' };
  /** A hit that dealt no damage (i-frames, armour, a guard). */
  deflect: { attackerId: number; targetId: number; pos: Vec3;
    /** The blow's direction, as in `hit`. */
    dir?: Vec3;
    /** True when it met a GUARD (a sword swing bounces), not i-frames or invulnerability. */
    guard?: boolean;
    /** What was deflected: a sword kind bounces, a thrown kind ('shuriken', 'fire') ricochets. */
    kind?: HitKind;
    /** Tell the player to use his SWORD (the HUD's one-time hint). Either the target takes no more shurikens until his sword has cut it (the bandit
     *  lieutenant's limit), or this was the sixth in a row that did nothing to it, whichever rule turned them; never on a single ordinary guard's spark. */
    swordOnly?: true;
    /** How a thrown weapon was turned away at the moment of contact: by his own move ('roll', 'step', 'duck', 'vanish', 'drift', 'parry') or by his guard.
     *  Absent = armour or an edge. The renderer picks the spark by this, never by his pose at the end of the frame. */
    by?: 'roll' | 'step' | 'duck' | 'vanish' | 'drift' | 'parry' | 'guard' };
  dodge: { id: number; pos: Vec3; dir: Vec3; air: boolean };
  /** A dodge that avoided an attack inside its i-frames — VFX flourish + slow-mo hook. */
  perfectDodge: { id: number; pos: Vec3 };
  jump: { id: number; pos: Vec3; kind: 'ground' | 'double' | 'wall' | 'ledge' };
  land: { id: number; pos: Vec3; impact: number /* landing speed m/s */ };
  wallContact: { id: number; pos: Vec3; normal: Vec3 };
  footstep: { id: number; pos: Vec3; run: boolean; surface: SurfaceKind };
  splash: { pos: Vec3; size: number };
  /** kind (optional): what was thrown / shot; absent = 'shuriken'. */
  throw: { ownerId: number; projectileId: number; pos: Vec3; vel: Vec3; kind?: ProjectileView['kind'] };
  /** level / radius / reach: an Ink Fire BURST only — the bolt's level, the burst radius (m) and its reach per sector (m,
   *  clipped by cover from the burst point; VFX draws the flame to it). */
  projectileImpact: { projectileId: number; pos: Vec3; normal: Vec3; onEntity: boolean; level?: 1 | 2 | 3; radius?: number; reach?: number[];
    /** With `onEntity`: it met a body and did it NO harm, and is gone (a sorcerer's bolt that meets a player where no mark on the ground told him of
     *  it: in a jump, over an edge, on a wall). There is no `hit` and no `deflect`. Draw it going out on him, so that it does not look like a hit. */
    harmless?: true };
  assassinate: { attackerId: number; targetId: number; pos: Vec3; yaw: number };
  /** reason (optional): what changed the awareness — VFX/HUD may mark 'body' (found a corpse) differently from 'sight'. */
  awareness: { enemyId: number; pos: Vec3; level: Awareness; reason?: 'sight' | 'noise' | 'hit' | 'group' | 'body' | 'boss' };
  /** A gate has called its guards (EnemySpawn.alarm): once per alarm, on the step they are called. `gate`: the middle of the box he crossed;
   *  `from`: the middle of the group that is called, where it was. Never when he goes through in stealth, nor while one of
   *  them is after him with him in sight. */
  gateAlarm: { groupId: number; gate: Vec3; from: Vec3 };
  enemyTelegraph: { enemyId: number; pos: Vec3; kind: 'slash' | 'throw' | 'sweep' | 'slam' | 'thrust' | 'shoot' | 'leap' | 'rush' | 'fire'; duration: number };
  bossEngaged: { enemyId: number; fortId: number; name: string; /** which boss (absent: legacy shogun) */ boss?: BossId };
  bossDefeated: { enemyId: number; fortId: number; boss?: BossId };
  /** A ground-shaped attack tell VFX draws on the floor (Dragon Empress: a fire line from `a` to `b` with `halfWidth`,
   *  or a fire ring around `a` with `radius`) for `duration` seconds before it lands (legacy timing). When `dangerStart`
   *  is set, `duration` instead spans warning + lit (see `dangerStart`). Wisps (the Hollow Ronin's ghost ninjas):
   *  'wispRise' marks the spot a wisp will rise from (a disc at `a`, `radius`) before it can act; it never hurts.
   *  'wispStrike' is a wisp's CHARGE. It will dash from `a` to `b` (both fixed at the tell's first tick): draw the lane
   *  a → b, 2 × `halfWidth` wide, as its PATH: the dash deals no damage. At `b` it plants and cuts: a wedge of `radius`
   *  from `b`, facing along a → b, ± `halfAngleDeg` either side (as cutWedge): draw it as the cut, scheduled to light at
   *  `dangerStart` unless cancelled (the windup + the dash + the plant: nothing can hurt before it). At the cut, a target's
   *  body box must overlap the unpadded wedge; draw the cut mark with `pad`. Killing the wisp before it executes the cut calls off the tell (`groundTellCancel`),
   *  including on the contact tick itself.
   *  'landing' is a leaper's announced landing (e.g. the Bandit King's chop leap). Draw the XZ disc of `radius` m
   *  centred at `a` (the landing point on its floor), without adding body padding. For every body damaged by the
   *  landing, `Math.hypot(target.pos.x - a.x, target.pos.z - a.z) <= radius` at the damage check. Being inside the
   *  disc does not guarantee a hit; the attack's existing damage rules still apply.
   *  Publish with `dangerStart` (the scheduled time to touchdown), `tellId` and `litEvent: true`. On the landing
   *  tick, emit `groundTellLit` before any damage checks, then `groundTellEnd` after all checks and damage
   *  application on that same tick, even if no target is hit. If called off before execution, emit
   *  `groundTellCancel` instead of either event. Renderers light only on `groundTellLit` and keep the disc lit
   *  through the frame carrying `groundTellEnd`, then drop it (see `groundTellEnd`).
   *  'chain' is a hunter's snare. At cast, fix and publish both world-space ground endpoints: `a` is the owner's
   *  anchor, `b` is the far end. Neither follows an actor. Publish `halfWidth` (metres on either side of the XZ
   *  segment; full width is 2 × `halfWidth`) and `hurtHeight` (metres above the local ground surface).
   *  Publish `dangerStart` (seconds from cast to scheduled activation), `tellId` and `litEvent: true`. On the
   *  simulation tick the chain goes taut, emit `groundTellLit` before any trip check. If called off before
   *  activation, including on the scheduled tick, emit only `groundTellCancel`. Once lit, emit `groundTellEnd`
   *  after any checks and damage on the retirement tick, normally at `duration` seconds from cast, or earlier
   *  if retired early. Never cancel a lit chain.
   *  While taut, the player can trip if his feet-centre path this step crosses the finite XZ segment `a` → `b`
   *  OR his current feet centre is within `halfWidth` of that segment in XZ, without extra body padding.
   *  Either case also requires Hunt sprint pace, grounded, not rolling, and feet strictly less than `hurtHeight`
   *  above the local ground under them. Apply the owner's hit (its size is the Hunt's tuning); only if that hit is
   *  applied, knock the player down. A chain trips the player at most once. The Hunt's existing hit restrictions
   *  still apply.
   *  Renderers must draw a low chain, no higher than `hurtHeight` above the ground, not fire. Keep it readable
   *  through foliage from the first warning through the frame carrying `groundTellEnd` if lit. Light and retire
   *  it on the matching events, not a render clock. Visibility is presentation only; gameplay never reads it.
   *  'rushLane' marks the ground a committed straight charge can hurt. Publish it on the tick its line is fixed.
   *  Require distinct fixed world-space ground endpoints `a` and `b` in XZ and a positive `halfWidth` in metres.
   *  Draw the closed XZ rectangle from `a` to `b`, with square ends and width 2 × `halfWidth`. It already includes
   *  body padding at the sides and ends; omit `pad` and add no visual padding. Every damaged target's feet centre
   *  must be inside the rectangle at the damage check. Being inside does not guarantee a hit.
   *  Publish `startTime`, `dangerStart` (seconds from cast to scheduled first danger), `duration` (scheduled warning
   *  plus lit time), `tellId`, and `litEvent: true`. On the simulation tick the attack is admitted and can first hurt,
   *  emit `groundTellLit` before any damage checks, even if no target is hit. If called off before admission,
   *  including on the scheduled tick, emit only `groundTellCancel`. Once lit, emit `groundTellEnd` exactly once
   *  on the retirement tick, after any damage checks and application on that tick, including if stopped early.
   *  Never cancel a lit lane. Light only on `groundTellLit` and draw it lit through the frame carrying
   *  `groundTellEnd`, then drop it. Gameplay never reads the tell.
   *  'fireDisc' is the landing point of a thrown fire (a caster's fire bolts): a spot that WILL burn, or, with
   *  `burns: false`, one where it comes down and hits but sets nothing alight (see there). Publish it on the
   *  tick its point is fixed, at the latest on the tick of the throw, one per bolt: `a` = the centre of the burning
   *  ground on its floor, `radius` = exactly the radius it will burn with (`burns: false`: as far as it hits who stands there), `dangerStart` = `duration` = seconds from cast
   *  to the scheduled landing, `startTime`, a `tellId` of its own and `litEvent: true`; `hurtHeight` and `reach` (as for
   *  'fireRing') only where the burning ground itself has them. On the tick the ground there is lit, emit
   *  `groundTellLit`, then `fireZone`, then `groundTellEnd`: from there on the burning patch is drawn, not the tell. If
   *  it will not burn there (the bolt cut, the cast called off, the fire refused as it lands), emit only
   *  `groundTellCancel`. Thrown fire burns nowhere it was not announced. The tell itself never hurts.
   *  FIRE FOOTPRINTS (fireLine / fireRing / fireDisc / meteor only): test the centre of the feet against the published XZ hurt
   *  footprint, without adding body padding again. The line and ring half-widths already include that padding; a
   *  meteor's `box` is the struck portion of the top padded in XZ by the authored body half-width, both Y bounds at the
   *  top's surface. The separate height rules (`hurtHeight`, the meteor's 2 m blast) still apply. For a 'fireDisc' this
   *  is the FIRE on the ground. The thrown fire itself is a projectile and meets a body: it may harm one whose feet are
   *  up to 0.25 m from one of the published `places` (his body still stands in its flame), once they have been shown for
   *  0.5 s, with no wall between by then. Anybody else it
   *  meets it does no harm (`projectileImpact.harmless`), and one that can touch nobody who stands is not announced. */
  groundTell: { ownerId: number; kind: 'fireLine' | 'fireRing' | 'cutWedge' | 'meteor' | 'wispStrike' | 'wispRise' | 'landing' | 'chain' | 'rushLane' | 'fireDisc' | 'fireCage'; a: Vec3; b?: Vec3; radius?: number; halfWidth?: number; duration: number;
    deckY?: number; // Height of the built floor he fights on; marks lie on floors at this height. Absent = on the ground as ever.
    /** cutWedge (the Hollow Ronin's marked cut: the ground under a cut he WILL make from `a`, shown `duration` s before
     *  it lands): the cut's facing (rad, yaw 0 = +Z); the wedge is centred on it, from `a` out to `radius` m, ±
     *  `halfAngleDeg` either side. */
    yaw?: number;
    halfAngleDeg?: number;
    /** Non-negative visual padding in metres for a body-overlap tell. For `cutWedge` and the cutting wedge of
     *  `wispStrike`, publish `Math.SQRT2 * BODY_SIZE.player.radius`, the XZ half-diagonal of the player's body box.
     *  For other body-overlap tells, use at least the greatest XZ distance from the intended target's feet centre
     *  to its body-box corners. Draw all XZ points within `pad` of the published hurt shape (its Minkowski sum
     *  with a disc of radius `pad`), including around the apex, sides and outer arc of a wedge.
     *  A hit's feet centre must be inside this outline at the damage check; being inside does not guarantee a hit.
     *  Padding changes neither the damage test nor `wispStrike`'s harmless dash lane.
     *  Absent = 0. Omit for fire footprints, `landing`, and non-damaging tells. */
    pad?: number;
    /** cutWedge: this cut's place in its string (1 = first). Absent = a single cut (a step-strike or a feint's portal). */
    index?: number;
    /** cutWedge: the teleport portal the mark belongs to (`teleport.portalId`; absent = the actor's single portal). */
    portalId?: number;
    /** Sim-clock time (s, ctx.time) the tell was cast, so renderers age it from the cast tick, not the render frame. Absent = legacy render-to-render aging. */
    startTime?: number;
    /** fireRing only: the clear reach (m) from `a` along each of N rays, sampled once at release with the same
     *  line-of-sight test the ring's damage uses. Ray i points along XZ (cos 2πi/N, 0, sin 2πi/N): angle 0 = +X, turning
     *  toward +Z. A ring point at radius r on ray i is live (drawn and damaging) only while r <= reach[i]; each sample is
     *  capped at `radius` (a clear ray carries exactly `radius`). Strictly between rays i and (i + 1) % N, draw the ring
     *  only where r <= min(reach[i], reach[(i + 1) % N]) (conservative at a pillar's edge). Any N >= 4 (96 recommended: 3.75°, so a 0.5 m pillar at 3 m shadows about 2 rays). Absent =
     *  unobstructed. (fireLine needs no field: the emitter clips `b` back to the first wall along a → b.) */
    reach?: number[];
    /** meteor (the Dragon Empress's answer to a player camping on a raised top): the struck portion of the top, padded in
     *  XZ by the authored body half-width (its feet-centre hurt footprint; see FIRE FOOTPRINTS above), at its surface
     *  height (box.min.y = box.max.y = the top's surface). The mark covers it from `startTime`; the blast lands at
     *  `startTime + duration` on that footprint up to 2 m above it, never on the floor. `a` = the top's centre at its surface. */
    box?: Box3;
    /** meteor: where the dragon dives from at the cast (above her), so VFX can draw it diving from `from` onto `a`. */
    from?: Vec3;
    /** meteor: seconds the struck footprint burns after the impact (the same box: standing on it costs a pip a second
     *  after a 0.5 s grace). The burn covers exactly `box`; no `fireZone` is emitted for it. */
    burnFor?: number;
    /** An id unique per owner for the run, required on any tell that may be cancelled (`groundTellCancel` names it;
     *  an owner may publish several tells in one tick, so owner + time is not a key). Absent: the tell is never cancelled. */
    tellId?: number;
    /** Seconds from `startTime` (or, if that is absent, from when the tell is first seen) to its scheduled activation.
     *  Until then the shape is a WARNING, drawn over all the ground it will hurt, and CANNOT hurt; `duration` then spans
     *  warning + lit, not "time to impact". For a fireRing, warn the entire XZ disc centred at `a` out to `radius`,
     *  clipped by `reach` where supplied; once lit, only the moving band can hurt: it contracts from `radius` to zero
     *  while `a` stays fixed. If `litEvent` is true, the warning stays harmless until `groundTellLit` or
     *  `groundTellCancel`; the clock never lights it. Otherwise it lights on the clock at `dangerStart` unless cancelled
     *  (see `groundTellCancel`). Omitted (legacy): the tell lasts `duration` s and the shape lands at its end. */
    dangerStart?: number;
    /** Low fire (fireLine / fireRing): metres above the TERRAIN under a body's feet up to which the lit shape hurts it
     *  (the feet's height over the terrain there, never over a box top); feet carried higher clear it: a jump, or a
     *  platform that raises them above `hurtHeight`. Such a shape lies on the terrain under each point, never at its
     *  target's feet; draw it no taller. Omitted: the existing vertical damage rules apply (the meteor's raised-top blast
     *  keeps its own rule above).
     *  meteor: when set, `hurtHeight` is the post-impact burn's upper damage limit in metres above the struck
     *  footprint's surface (`box.max.y`), not the terrain. Cap the sustained flame tongues to that height; if omitted,
     *  draw the legacy uncapped burn. The impact is separate: it reaches up to 2 m above the footprint and is not capped
     *  by `hurtHeight`. */
    hurtHeight?: number;
    /** 'fireDisc' only. false: the thrown fire comes down and hits here, but sets nothing alight (water, a wooden or stone floor,
     *  beside a shrine, right under the caster). Marked like any other; on water `a` lies on the surface. On the tick it lands emit
     *  `groundTellLit`, then `groundTellEnd`, and no `fireZone`. Absent = the ground burns afterwards, as before.
     *  THE LANDING AND THE FIRST HIT ARE TWO THINGS: it may meet somebody on its way, before that tick. Spent on him, nothing comes down here any more:
     *  emit `groundTellCancel` on that very tick (one that burns still lights its place when it is due).
     *
     *  THE STREAK (`b` and `halfWidth` on a 'fireDisc'): A thrown fire comes in at a slant and hits who stands under its last metres before it is
     *  down: from `b`, on the ground (or the surface) under the place from which on it can touch a standing body, to `a`, `halfWidth`
     *  metres to each side. Shown with the disc, by the same small flames, from the throw on, and gone when the tell is settled: only the disc
     *  itself burns afterwards, if `burns` allows it. Both absent = it comes down steeply enough for the disc to cover it. */
    burns?: false;
    /** 'fireDisc' only: x, y, z of every place on its mark where it harms who stands there, one after the other, on a grid of at most 0.2 m (`y` = what he
     *  stands on: ground, water's surface, stair, deck, ledge). Worked out once, by the rule that decides the hit. It harms nobody who is not beside one of
     *  them; the renderer sets its small flames on these places and nowhere else. Absent = the whole mark, on the ground. */
    places?: readonly number[];
    /** ANNOUNCED lighting. Set `litEvent: true` only on a tell that includes both `tellId` and `dangerStart`. The owner
     *  must emit exactly one settlement event for the same (`ownerId`, `tellId`): on the simulation tick it admits the
     *  attack and the shape can first hurt, it marks the tell settled and emits `groundTellLit` BEFORE applying any
     *  damage from it, even if it hits no target; if the attack is called off before admission, it emits
     *  `groundTellCancel` instead, including on the scheduled activation tick. Never both, even on the same tick. A
     *  renderer lights such a tell only on `groundTellLit`, never on a clock (render time can reach
     *  `startTime + dangerStart` a step before the simulation settles it). False or omitted: the existing clock-driven
     *  rendering applies. */
    litEvent?: boolean };
  /** The announced tell `tellId` of `ownerId` (published with `litEvent: true`) is LIT on this tick: its danger starts
   *  now. Emitted once, before any damage from it, and never for a tell that is cancelled (see `groundTell.litEvent`). */
  /** `a`, `b`: a fire line's ends as it really lights, if it was clipped again on that tick (a wall that shut during its warning). Absent: as announced. */
  groundTellLit: { ownerId: number; tellId: number; a?: Vec3; b?: Vec3 };
  /** The announced tell `tellId` of `ownerId` (`litEvent: true`) can no longer hurt. Emit exactly once after
   *  `groundTellLit`, never for a cancelled tell. Emit on the step that retires the tell, after any damage
   *  checks and damage application for it on that step, even if it hit no target. Renderers must keep
   *  painting the lit tell through the frame that carries this event, then drop it. Never expire it on a clock. */
  groundTellEnd: { ownerId: number; tellId: number };
  /** A ground tell published with `groundTell` will NOT reach its danger: its owner was interrupted during the warning,
   *  or the attack was refused at its release, or the owner ended before executing it. Only tells published with both
   *  `tellId` and `dangerStart` are cancellable (legacy tells are not). Emitted at most once per (`ownerId`, `tellId`),
   *  and only if the action it warns of was called off before execution; never after execution, even if the attack hit
   *  no target. For an announced tell (`litEvent: true`), never emitted after `groundTellLit`. On receipt VFX fades the
   *  matching tell as a harmless warning with no further lit or flash rendering of it, even if a clock-driven renderer
   *  had already started lighting it. `tellId` is the cancelled tell's own (unique per owner for the run). */
  groundTellCancel: { ownerId: number; tellId: number };
  /** The middle of an announced 'fireCage' has moved: it goes along with the player for the first part of its warning, then lies still. Never after `groundTellLit`.
   *  'fireCage' (the sorcerer's): a closed ring of STANDING fire of `radius` round `a`, `hurtHeight` high, `halfWidth` to each side of the circle. Until it is lit it is a warning
   *  along the circle alone; what lies inside it never burns, neither before nor after. */
  groundTellMove: { ownerId: number; tellId: number; a: Vec3 };
  /** The places of an announced 'fireDisc' (`groundTell.places`) have become fewer while it stands: a gate has shut. The whole list as it is now, never
   *  with a place that was not in the first one; empty = none is left. The renderer's small flames go from every other place at once. */
  groundTellPlaces: { ownerId: number; tellId: number; places: readonly number[] };
  /** A boss entered a new fight phase (phase 1 at engage; 2 / 3 as its health thresholds pass). HUD / VFX / music cue. */
  bossPhase: { enemyId: number; fortId: number; phase: 1 | 2 | 3; boss?: BossId;
    /** An ANNOUNCED change (the Hollow Ronin's half-health beat): its length in seconds, from this tick — he is
     *  untouchable, vanishes and re-forms at the court centre from a marked portal. HUD / audio play the sting on it.
     *  Absent = a silent phase step. */
    beat?: number };
  /** The shogun gave up (leash / player death) and walks home: the fort gate re-opens. */
  bossDisengaged: { enemyId: number; fortId: number };
  /** A phantom ninja vanishes (phase 'vanish' at `from`) and re-appears ('appear' at `to`) through an ink-swipe portal.
   *  `duration` is the phase length in seconds; VFX draws the swipe/portal, characters dissolve via CharacterView.presence. */
  /** `portalId` distinguishes several simultaneous portals of ONE actor (the Hollow Ronin's feint: 0 / 1 / 2; the fakes
   *  end with teleportCancelled reason 'feint'). Omitted = the actor's single portal. Key portals by (actorId, portalId ?? 0). */
  teleport: { actorId: number; phase: 'vanish' | 'appear'; from: Vec3; to: Vec3; duration: number; portalId?: number; /** ABSENT = as ever. The meditating Shogun of the garden's opening scene: drawn sitting and on the frame's clock, no danger sign. */ entrance?: 'seatedShogun' };
  /** A phantom's teleport was aborted (killed / interrupted mid-vanish, no valid appear point): VFX closes its portal. */
  teleportCancelled: { actorId: number; pos: Vec3; reason: string; portalId?: number };
  /** A drop attack (dive) begins: `to` = predicted landing point, `radius` = shockwave radius, `duration` = time to impact.
   *  VFX: dive streak + a landing ring telegraphing the spot. */
  dropStart: { ownerId: number; from: Vec3; to: Vec3; duration: number; radius: number };
  /** The dive lands: `height` = metres fallen during the dive (scales the shockwave); `hit` = it damaged at least one enemy
   *  (a miss gets the longer recovery and reads as a thud). */
  dropImpact: { ownerId: number; pos: Vec3; radius: number; height: number; hit: boolean };
  /** A timed-swipe window opens (combat depth: pressing attack inside it chains a stronger "timed" swipe) — VFX glint. */
  swipeWindow: { ownerId: number; duration: number };
  /** A fort's gate closing / closed / opened (emitted by the gate controller); `seal` = the run arena's exit seal opened
   *  for good (see Fort.seal). `closed` is true ONLY while the gate is solid, so listeners that read just `closed`
   *  (bosses, phantoms) never treat a passable gate as shut. A swing close comes in two events: first
   *  `{ closed: false, closeIn }` when the leaves START to swing shut (still passable; renderers animate over `closeIn`
   *  seconds), then `{ closed: true }` when they become solid. `{ closed: false }` with no `closeIn` = open (also an
   *  aborted swing swinging back open). */
  gate: { fortId: number; closed: boolean; seal?: boolean; closeIn?: number };
  /** The gate controller (src/core/gates.ts, game only) asks the PLAYER to step off a fort's gate / ward line, emitted
   *  once per sim step while it holds: after `bossEngaged`, the gate's close has been pending for GATE_NUDGE_HOLD_S
   *  SOLELY because the player's body overlaps the gate box or a ward box while his centre is inside the fort
   *  (`sealInside` ?? courtyard); any other body on the line holds it as before (no nudge). `dir` is a unit horizontal
   *  axis that carries him inward to clear floor; `minClear` is how far (m) along `dir` his body must travel to leave
   *  the box. The PLAYER MOTOR must floor his velocity along `dir` at GATE_NUDGE_SPEED in EVERY state (grounded,
   *  attacking, rolling, airborne, wall-running) while it receives this, with his control across `dir` free, no damage,
   *  no stagger and no cancelled action; only a dead player is exempt. The door / veil renderers may draw the push. */
  gateNudge: { fortId: number; actorId: number; dir: Vec3; minClear: number };
  playerDamaged: { hp: number; maxHp: number; amount: number };
  playerDied: { pos: Vec3 };
  /** An ambush springs: the tell, once per spring of a group (a group that is re-armed emits again when it next
   *  springs; a hunt group emits on each wake, see Hunt) AND once per return of a court's withdrawn member: a white
   *  assassin of a group with `leash` that withdrew for want of a place emits it again before each return, with `pos`
   *  where it will arrive; the return's portal opens at least 0.8 s later. That place is chosen with the cue and never
   *  re-chosen: if it stops being valid the return is called off and the member stays withdrawn. A return is not a new
   *  spring: no reader may arm, count or reset anything on it. For an ordinary ambush, `pos` is the group's cover anchor
   *  (the centroid of its ambush-marked members' spawn positions, in the bamboo, not the road trigger point); for a
   *  hunt wake, `pos` is the centroid of the posts of the members actually woken. Renderers shake the cover there.
   *  `duration` is the cover tell in simulation seconds (≥ 0.6): no ambusher begins its opening vanish before it ends,
   *  and its end does not oblige a hunter to emerge. No strike starts (its `enemyTelegraph`) before 0.8 s after this
   *  event. One event = one cover patch. */
  ambush: { groupId: number; pos: Vec3; duration: number };
  /** A hunt encounter began or ended (see Hunt). Each encounter emits 'started' after its first successful wake, with
   *  the living awake count after that wake and no `reason`. It emits exactly one matching 'ended' with `awake` 0 and
   *  the end's reason (the player died, left its bounds for 1 s, or no member with hp remaining is left). For music,
   *  the HUD and VFX. */
  hunt: { huntId: number; state: 'started' | 'ended'; reason?: 'died' | 'left' | 'cleared'; awake: number };
  /** A hunt's GLADE TRUCE breaking and returning (the glade's lanterns gutter while broken and steady when restored).
   *  One truce per hunt. A player hit that actually damages, kills, or wakes an authored member breaks the truce even
   *  before `hunt` 'started'. A successful assassination counts; an attempt, a refused or deflected hit, or a wake
   *  caused only by notice, touch, or the call does not.
   *
   *  Emit 'broken' once per qualifying hit, after its `hit` and any damage/kill notifications, and before any deferred
   *  wake it causes. For a wake-only hit, emit after the resulting `ambush` and any `hunt` 'started'. Damage, kill, and
   *  wake from the same hit count once; distinct hits in one step each emit 'broken' in resolution order, with the same
   *  deadline. Each break sets `until` to `SimContext.time + 4` in the step that confirms the qualifying outcome. This
   *  is an absolute simulation timestamp, on the same timeline as HUD/VFX `eventTime` but measured from the step's
   *  start, not its end or wall time. `until` means the truce is not restored BEFORE this time.
   *
   *  All glades of this hunt lose shelter together while the truce is broken; other hunts are unaffected. Changing
   *  glades does not reset the timer. The truce is broken while `SimContext.time` is before the latest `until`, or
   *  while the hunt owes him an answer (see ANSWER). After checking ENDS and
   *  before notice or strikes, emit 'restored' once on the first controller step on which neither holds. Omit `until`
   *  on 'restored'. A later qualifying hit can break it again. 'restored' is the only authority on the truce's
   *  return: it may come later than until, because the truce also stays broken while the hunt owes him an answer.
   *
   *  `hunt` 'ended' clears the timer and settles presentation for that hunt without 'restored'; do not break it again
   *  on that ending step. `playerDied` clears all truces without 'restored', including any with no active encounter;
   *  hits cannot break a truce while the player is dead. Otherwise an unstarted hunt's truce expires normally, even if
   *  no members remain. Shrine saves do not store the timer. Resume starts with steady lanterns and no truce event.
   *  Further 'broken' events refresh the same broken interval. That interval closes once: with 'restored', or without
   *  it on the hunt's 'ended' or `playerDied`. If the hunt never starts, only 'restored' or `playerDied` can close the
   *  interval.
   *  For HUD/VFX only; gameplay does not read this event. */
  huntTruce: { huntId: number; state: 'broken' | 'restored'; until?: number };
  /** A live lift emits once per gate (again only after a `worldReset` that shut it), after a normal or watchdog lift as
   *  defined by `BarredGate`. Each
   *  resume emits one `restored: true` snapshot per gate opened at that load, whether from a saved lift or an empty
   *  restored court. Both are emitted after collision is removed, with `pos` at the centre of the union of the bar
   *  boxes. On a live lift, the world renderer lifts the bar over `liftIn` s and VFX plays its ink-dust burst along
   *  it; the HUD may show a quiet cue. On a snapshot, the bar is drawn already open with no effect. (The game has no
   *  audio.) `released`: the living keepers (spawn ids) a keepers' gate had to let go (`BarredGate.keepers`); it never
   *  happens on a sound level, and is there for tests. Absent = none. */
  barredGate: { gateId: number; pos: Vec3; liftIn: number; restored?: boolean; released?: number[] };
  /** A gate that shuts behind the player (`BarredGate.shutsBehind`) moves. 'shutting': draw it closing over `shutIn` s, not
   *  solid yet; 'shut': solid now; 'open': not solid. It eases back from an aborted swing (a doorway that filled, a member or
   *  the player gone out, nobody left to fight) or from shut (he was shut out), or, with `restored: true`, stands open at once
   *  because he died and comes back: one per way in that has not lifted, after `worldReset`, however it
   *  stood before (it may have been drawn lifted). Its lift is `barredGate`, as
   *  for every gate; one that stood open, or was still swinging, then has `restored: true`: draw it open at once.
   *  No event on a load: a gate not in the save's `opened` stands open. */
  barredGateShut: { gateId: number; pos: Vec3; state: 'shutting' | 'shut' | 'open'; shutIn?: number; restored?: boolean };
  /** One of the temple garden's four season gates moved: 1 spring (wood), 2 summer (stone), 3 autumn (wood), 4 winter (rolling stone); `seconds` is how long the leaves move for `'open'` and `'closing'`. */
  gardenDoor: { group: 1 | 2 | 3 | 4; state: 'waiting' | 'open' | 'closing' | 'shut'; pos: Vec3; seconds?: number };
  /** Ninjas are gathering in a hiding place of the garden (Battle.hides; a door has `gardenDoor`): `count` of them come out at `exit` in `seconds`. To be SEEN and HEARD there until then, so that nobody
   *  is simply there. Sent anew for the same `hideId` while they have to wait: that prolongs the sign, it does not start it over. */
  hidingSign: { hideId: string; sign: 'bamboo' | 'wood' | 'sand' | 'ice' | 'bridge' | 'wall'; at: Vec3; exit: Vec3; seconds: number; count: number };
  /** Timed audio/VFX beat inside a boss entrance (fired on the entrance's own clock, never on load/reset; `'skipped'` fades out active cues on skip). */
  bossEntranceCue: { id: string; cue: 'leap' | 'land' | 'scrape' | 'roar' | 'run' | 'draw' | 'swipe' | 'slide' | 'wave' | 'grunt' | 'skipped'; pos: Vec3; seconds?: number };
  /** The full heal at a barred gate's threshold (`BarredGate.heal`), emitted once after HP increases: `amount` = the whole
   *  pips actually restored (≥ 1); `pos` = the heal box's XZ centre at its walkable floor, not its lower face. VFX, audio and
   *  the HUD play the threshold's heal from this event alone, never from `barredGate` or a restored snapshot. No companion
   *  `heal`, `maxHealthUp` or `abilityUnlocked` event. */
  gateHeal: { gateId: number; pos: Vec3; amount: number };
  playerRespawn: { pos: Vec3 };
  /** The player was put back on his last safe ground without dying: out of deep water ('water'), from a kill volume or the
   *  kill plane ('hazard'; the pip is reported by playerDamaged), or because he was stuck ('unstuck': a level fault; no
   *  damage). Emitted by the player mechanics on the tick of the return; VFX draws the ink-swipe entrance at `pos`. */
  playerReturned: { pos: Vec3; reason: 'water' | 'hazard' | 'unstuck' };
  /** The player pressed a power's key before winning it (user: the controls must show powers not yet obtained "so
   *  someone doesnt try them and get confused"). No effect in play; the HUD says how to earn it. Emitted by the player's
   *  mechanics wherever an ability press is refused because the ability is not unlocked (not for cooldown/charges). */
  abilityLocked: { id: AbilityId };
  /** The hint at a crossing (`Crossing.id`). Published at the end of a sim step, per crossing, when `stage` or `lacksPower`
   *  changes, or for `firstFall`. The HUD, touch and VFX read this alone and decide nothing.
   *  ELIGIBLE = alive, on the ground inside `near`, and nobody after him: no living boss with `bossInfo().engaged`, and no
   *  other living hostile whose awareness is 'alert' (a boss waiting at his post does not count). The stages, first match
   *  wins:
   *    0  hide: not eligible.
   *    2  the line and the ghost: the power is unlocked and at least two falls are counted, crossed before or not.
   *    1  the line, with his own key for the power: not crossed yet.
   *    0  otherwise.
   *  With `Crossing.lineAfter` stage 1 shows from that many falls on instead, crossed before or not, and there is never a
   *  stage 2; a `Crossing.chain` counts its jumps' falls together and shows on its first `near` alone.
   *  0 is emitted on every change from visible to hidden, death included; a respawn clears a visible hint; a load starts
   *  hidden.
   *  A FALL is one `playerReturned` ('water' or 'hazard') during a flight that began from `near`, by a jump or by stepping
   *  off, before he lands or dies; it uses that flight up, and the curtain's return is one. Standing grounded inside
   *  `landing` or a `beyond` box resets the count, crossed before or not; a death keeps it; a load resets it: falls are
   *  not saved.
   *  `firstFall`: a one-shot notice on the first such return since the run was loaded (so it can repeat after a reload),
   *  emitted even when `stage` did not change; never kept as display state. Its words suit both kinds of return.
   *  `lacksPower`: only on a visible hint, when he has not won the power (a practice start): the line says whose it is. */
  hint: { id: number; stage: 0 | 1 | 2; lacksPower?: true; firstFall?: true };
  checkpoint: { id: number; pos: Vec3 };
  /** After a death the world went back to the last save point (a shrine reached, a mini-boss's exit; before the first, the start
   *  of the run): every enemy of before has left the simulation, and those that point had alive are spawned right after this
   *  event, before the player wakes. `shut`: barred gates that closed again (their solids are back; never a
   *  `shutsBehind` gate, which stands open again: `barredGateShut`); `refilled`: pickups that are
   *  back in place. Emitted once per resume after a death, before `playerRespawn`, also with both lists empty. Never at a load:
   *  that level is built from the same snapshot. */
  worldReset: { shut: number[]; refilled: number[] };
  /** The player (re)enters the world: game start, checkpoint respawn. VFX draws the ink-swipe entrance at `pos`;
   *  the player's CharacterView.presence ramps 0 → 1 over `duration` s (input locked meanwhile). */
  playerSpawn: { pos: Vec3; yaw: number; reason: 'start' | 'respawn'; duration: number };
  /** A pickup (Level.pickups) took effect: a living player touched it and HP increased (by up to one pip); it is now spent.
   *  Emitted once, for HUD / VFX. At full HP nothing happens: no heal, no event, the pickup stays available. */
  pickup: { id: number; pos: Vec3; kind: 'pip' };
  lockOn: { targetId: number | null };
  /** A mini-boss fell: his ability is the player's from this step on, with full hearts if the player is alive. Emitted
   *  once per ability per run, at the end of the step that `bossDefeated` came in; `pos` = the boss's position as he fell
   *  (he may have been in the air). Not emitted for abilities a practice start or a saved run already has. */
  abilityUnlocked: { id: AbilityId; pos: Vec3 };
  /** An ability was used by the player (Berserk / Fire / Phase). Berserk: `pos` only (the aura follows
   *  CharacterView.berserk). Fire: the shot also emits `throw` with kind 'fireBolt'. Phase: DIRECTIONAL when `to` is set
   *  (also emits `teleport` vanish/appear from `pos` to `to`); STATIONARY invisibility when `to` is absent (live state in
   *  CharacterView.phased). Bosses' own moves use their telegraphs / teleport / fireZone events.
   *  `level`: how many charges the Dragon's Breath was released with. */
  abilityUsed: { ownerId: number; id: AbilityId; pos: Vec3; dir: Vec3; to?: Vec3; level?: 1 | 2 | 3;
    /** Fire only: it went into his charged circle, and no fireball leaves him (`chargeRelease.fireLevel` has the rest). */
    circle?: true };
  /** The player executed a finishable enemy (emitted only when the receiver accepted the execution). */
  finisher: { attackerId: number; targetId: number; pos: Vec3 };
  /** The player's health rose by `amount` whole pips (never emitted when nothing was healed). */
  heal: { amount: number; source: 'finisher' | 'boss' | 'assassination' | 'shrine' | 'well' };
  /** A battle for a heart is won and its well (`Battle.well`) begins to open (`BattleView.opening`). Once per battle and run, in the
   *  step it is won: saved in that step. Live only, never at a load. */
  wellOpened: { groupId: number; pos: Vec3 };
  /** A battle for a heart starts over while the player lives: everyone in it stands at his post again, whole, in this step. One look for
   *  every reason (10 s off its ground, a boss's fight begun anywhere, a member gone from the game). Not after his death (`worldReset`),
   *  never at a load, and only once while a member stays missing. `posts`: where they stand. */
  battleReset: { groupId: number; posts: Vec3[] };
  /** He has drunk: one heart more (`maxHealthUp` comes first; at eight hearts with `gained: false`) and full hearts (`heal` with source
   *  'well', if any were missing). Once per well and run: saved in the same step, it never comes back. Live only. */
  wellDrunk: { groupId: number; pos: Vec3; maxHp: number };
  /** A kill's ink spill: the seconds of recharge actually granted to each ability, at the streak tier before the kill. */
  inkSpill: { pos: Vec3; tier: 0 | 1 | 2 | 3; fire: number; phase: number; berserk: number };
  /** The kill streak changed (count 0 / tier 0 after it ended). */
  streak: { count: number; tier: 0 | 1 | 2 | 3 };
  /** The kill streak ended: hit (damage taken) or death. */
  streakEnd: { count: number; reason: 'hit' | 'death' };
  /** The player pressed an ability that could not start (Phase's path blocked at the start, a state that forbids it, no
   *  charge or cooldown left). No cost is paid. HUD flicks the ability's icon as "denied" with a soft tick; nothing is drawn
   *  in the world. `reason`: 'geometry' = the step/cast was blocked by the level, 'state' = the player's state forbids it
   *  (stunned, mid-hit, …), 'cooldown' = nothing to spend. Fired once per refused press. */
  abilityDenied: { ability: AbilityId; reason: 'geometry' | 'state' | 'cooldown' };
  /** The player killed an enemy (each actor id once per run): its score weight (1 / 1.5 / 2 / 3 by the tier BEFORE the
   *  kill), the tier and streak count after it, and how. */
  playerKill: { targetId: number; weight: number; tier: 0 | 1 | 2 | 3; streak: number; how: 'hit' | 'finisher' | 'assassination' | 'thrown' | 'fire' };
  /** Kill-earned heart pips. The GAME counts the run's unique kills (one per spawn id) and emits this when a threshold
   *  is passed (`gained: true`: the player mechanics raise their max to `maxHp` and fill the new pip; the HUD shows the
   *  new pip and its message), and once after every (re)spawn, resume or restore with the current values
   *  (`gained: false`: the max is set, nothing is healed, no message). `nextAt`: the kill count of the next pip, null at
   *  the maximum or when kills give none. `prevAt`: the kill count of the last pip earned, 0 before the first (the HUD's stroke fills
   *  from it to `nextAt`).
   *  `source`: where a gained heart comes from; absent = from kills. The HUD shows its line about fallen foes only for those. */
  maxHealthUp: { maxHp: number; kills: number; nextAt: number | null; prevAt: number; gained: boolean; source?: 'boss' | 'well' };
  /** He took a hidden find (`Level.finds`): alive, by touching it, whatever his HP. Once per find and run: it is saved in the
   *  same step, never comes back after a death, and a loaded level no longer holds it. For its drawing and the burst. */
  findTaken: { id: number; kind: Find['kind']; pos: Vec3 };
  /** How many shurikens he can carry. The GAME counts the finds. It emits this in the step he takes one (`gained: true`: the
   *  maximum rises and the new shuriken is in his hand, the others he had thrown are not; the HUD shows the new star and says
   *  "One more shuriken"), and once after every (re)spawn, resume or restore with the current value (`gained: false`: the
   *  maximum is set and his hand is full, no message). At the ceiling (`COMBAT.shurikenCeiling`) a find sends `gained: false`: his
   *  hand is filled, the maximum stays. `HudView.shurikenMax` follows it. */
  maxShurikenUp: { shurikenMax: number; gained: boolean };
  /** A fire zone is created: stable id, exact lifetime. */
  fireZone: { id: number; ownerId: number; faction: Faction; pos: Vec3; radius: number; duration: number;
    deckY?: number; // Height of the built floor he fights on; marks lie on floors at this height. Absent = on the ground as ever.
    /** As in FireZoneView: scheduled activation in seconds after this event (the warning is included in `duration`),
     *  and low fire's hurt height above the terrain. The view's `lit`, when present, is authoritative for the current
     *  frame. Omitted: existing behaviour. */
    dangerStart?: number;
    hurtHeight?: number };
  /** A fire zone is removed (expired, quenched by water, arena reset). */
  fireZoneEnd: { id: number };
  /** A run starts (game start or restart). */
  /** `at` = wall-clock ms since epoch (like RunResult.at); elapsed run time is simulation seconds, pauses excluded. */
  runStart: { at: number };
  /** The run ended: victory over the Shogun, or the player died (a run allows no deaths). */
  /** `rank`: null when unranked (death, or slower than the top entries), else 1-based. */
  runEnd: { result: RunResult; rank: number | null };
  /** A cinematic boss/keeper entrance begins (bossEntrance.ts). */
  bossEntrance: {
    /** Unique entrance id (remembered in the save once seen, so Space/tap skips on retry). */
    id: string;
    /** Keeper actor id. */
    keeperId: number;
    /** Camera eye position (m) for the heroic shot. */
    camPos: Vec3;
    /** Camera look-at target (m). */
    lookAt: Vec3;
    /** Total duration in seconds (typically 2..2.5 s). */
    duration: number;
    /**
     * SEVERAL SHOTS, one after the other with a hard cut between them (a squad bursts out of a door and is next seen climbing
     * a tower). ABSENT = ONE SHOT, as ever: `camPos` and `lookAt` above.
     * `until`: when a shot ends, in s from the start, rising. `camPos` / `lookAt`: the points the eye and the look pass, evenly
     * spread over the shot; one point stands still. From the last shot's `until` to `duration` the camera goes back behind the
     * player and then looks toward the last `lookAt` point, so that he knows where to go.
     */
    shots?: { until: number; camPos: Vec3[]; lookAt: Vec3[]; /** vertical field of view in degrees; ABSENT = the player's own */ fov?: number }[];
    /** When true, another entrance follows immediately (no return glide to the player at the end, and the next entrance cuts straight in while keeping the player's saved camera for its own return). */
    chain?: boolean;
    /** When true, Space/tap skips this entrance even on the first viewing (e.g. the Shogun's opening scene, jumping straight to Spring's entrance). */
    skipFirst?: boolean;
  };
  /** Camera shake request (0..1 trauma). */
  shake: { trauma: number };
  /** Request brief time slow (hit-stop / perfect dodge). */
  timeScale: { scale: number; duration: number };
}

// ---------------------------------------------------------------------------
// RUNTIME INTERFACES between modules
// ---------------------------------------------------------------------------
import type { EventBus } from './events';
import type { PhysicsWorld } from './physics';

export interface HitInfo {
  attackerId: number;
  kind: HitKind;
  damage: number;
  /** Knockback impulse (m/s). */
  knockback: Vec3;
  pos: Vec3;
  /** Heavy hit (charge spin, finisher, assassination, shogun strikes). Always staggers ninjas / the player.
   *  Shoguns ignore hit-stagger and only stagger when their poise breaks (mechanics-internal poise damage). */
  heavy: boolean;
  /** A 'finisher' hit offered by the kill streak's tier-3 perk (a wounded enemy that is not otherwise finishable): the
   *  receiver executes it only while that enemy is at or below the perk's health fraction. */
  finisherTier3?: boolean;
}
export interface HitResult {
  applied: boolean;
  damage: number;
  killed: boolean;
}

/** Anything that can be hit and drawn as a character. Player, ninjas and shoguns all implement this. */
export interface Actor {
  readonly id: number;
  readonly kind: CharacterKind;
  readonly faction: Faction;
  /** Feet. Readable at any time, also once the actor is dead or gone. Reading it, like `alive()`, changes nothing: callers
   *  ask these in any order, any number of times a step, and may skip a question another answer already settles. */
  readonly pos: Vec3;
  readonly vel: Vec3;
  readonly yaw: number;
  /** Current body box (world). */
  bounds(): Box3;
  /** A pure question (see `pos`): it moves nobody and changes no state. */
  alive(): boolean;
  hp(): number;
  maxHp(): number;
  awareness(): Awareness;
  canBeAssassinatedBy?(attacker: Actor): boolean;
  /** Optional: true once this actor should leave the simulation for good (a despawned reinforcement, a fled
   *  henchman). The Sim removes it at the NEXT settlement, which runs right after each step's actor loop (so an actor
   *  marked gone during the actor loop is removed before that step's projectiles run; one marked gone during the
   *  projectile phase stays until the next step's settlement). Dead bodies are NOT gone (corpses stay); the registered
   *  player is never removed. */
  gone?(): boolean;
  receiveHit(hit: HitInfo, ctx: SimContext): HitResult;
  update(ctx: SimContext): void;
  view(): CharacterView;
  /**
   * ACTIVATION (optional; read by Sim.step only when the Sim's `activation` option is on). Return true only while
   * thinning or skipping this actor's updates cannot be noticed by the player:
   *  - it has not noticed the player (unaware: not suspicious, searching, alert or engaged);
   *  - its squad or boss is not engaged, and it holds no attack token;
   *  - it is not mid-action (attack, hit reaction, fall, vault, forced move), not burning, not being pushed;
   *  - nothing it owns is in flight;
   *  - its update in this state is correct for any ctx.dt up to ACTIVATION.thinEvery fixed steps.
   * Actors without the method always update at full rate. Bosses and their guards do not implement it.
   * `ctx` is this step's context (the same one `update` will get), so an actor can cache per-step group checks.
   * 'hold' = this actor's CELL is held (its squad's wake test guarantees it can notice nothing this step): the Sim skips
   * its update at ANY distance, including near the player. When it stops returning 'hold', normal scheduling resumes at
   * once (full rate, thin or dormant by distance, as for `true` / `false`), and its first ACTUAL update after the hold
   * runs with that step's dt: no catch-up on the held time (its at-rest state must be a function of absolute time).
   * Only read when activation is on.
   */
  canSleep?(ctx?: SimContext): boolean | 'hold';
  /**
   * ASLEEP AND NOT ASKED (optional; only with activation on). An actor that has it is not asked canSleep on every step while he is dormant, far
   * from the player with everything that is his group's, and nothing has happened that could change his answer (src/core/sleepers.ts: at any such
   * thing all are asked in that same step). On each step he is not asked the Sim calls this instead. It does what his canSleep does besides
   * answering (a clip's clock, noting where the player is), so that his state is the same as if he had been asked, and says whether by HIS OWN
   * fields he still sleeps: nobody has alerted, hit, called or moved him, and nothing of his is due by the clock. false: canSleep is asked in the
   * same step, so doing both in one step must be the same as doing one. It looks at nobody else and allocates nothing.
   * A class whose canSleep does more than that, and every boss, leaves it out and is asked on every step.
   */
  sleepsOn?(ctx: SimContext): boolean;
  /**
   * Called by the game just before it REMOVES a living actor from the sim (e.g. an unbeaten boss's group re-spawned on
   * a run resume). The actor must leave nothing behind: release every claim it holds (attack tokens, slots,
   * reservations), cut its own projectiles and quench its own fire at once, and if it is an engaged boss emit
   * `bossDisengaged`, so the gate controller opens. Optional; actors without it are simply removed.
   */
  retire?(ctx: SimContext): void;
}

/** Sim.step update rates for actors whose canSleep() is true, by horizontal distance to the player (perf: far,
 *  unaware actors took ~60 % of AI time on the ascent). Used only when `new Sim(level, { activation: true })`. */
export const ACTIVATION = {
  /** m: within this, every step. */
  full: 60,
  /** m: beyond this, no updates. */
  dormant: 120,
  /** m: a dormant actor wakes when the player is back within dormant − hysteresis. */
  hysteresis: 10,
  /** Between full and dormant: every Nth step, staggered by actor id; ctx.dt = time since its last update.
   *  1 = no thin tier (full and dormant only). */
  thinEvery: 4,
} as const;

export interface ProjectileLike {
  readonly id: number;
  alive(): boolean;
  update(ctx: SimContext): void;
  view(): ProjectileView;
}

/** Passed to every simulation update. Built by core/sim.ts. */
export interface SimContext {
  dt: number;
  time: number;
  input: InputState;
  level: Level;
  physics: PhysicsWorld;
  events: EventBus<GameEvents>;
  actors: Actor[];
  /** How often anything has been set going in THIS step: odd while somebody's update runs. While `n` stays the same and is even, nobody has moved. A new object for
   *  every step. Only in the context of a step of a Sim with activation; absent: anybody may have moved. */
  stirs?: { n: number };
  player: Actor | null;
  spawnProjectile(p: ProjectileLike): void;
  /** Add an actor mid-step (boss reinforcements). It joins `actors` at the NEXT settlement, right after the actor loop:
   *  a spawn made during the actor loop is not visible to actors later in that loop, is visible to that step's
   *  projectiles, and first updates next step; a spawn made during the projectile phase joins after the next step's
   *  actor loop. Every actor updates at most once per step. Use `nextId()` for its id. */
  spawnActor(a: Actor): void;
  nextId(): number;
}

// ---------------------------------------------------------------------------
// RENDERER INTERFACES (render/ui implement; game & POC pages call). Three.js based.
// One THREE.Scene + THREE.PerspectiveCamera are owned by the game / POC page (see core/three.ts `createStage`).
// ---------------------------------------------------------------------------
import type * as THREE from 'three';

/** Ink-wash world (src/render/world/**): terrain, cliffs/solids, river, foliage, sky, mountains, mist, lights. */
export interface WorldRenderer {
  /** Build meshes for the level and add them to the scene (also lights, fog, sky). Called once per level. */
  /** `events` (optional): the sim's event bus, for world reactions to play.
   *  `eventTime` (optional): the sim time an in-step event belongs to (the end of that step), the same clock the
   *  characters and VFX get from `attach`, so a world reaction to an event (e.g. the Ronin fog clearing under a
   *  warning and releasing it on cancel) runs on exactly the clock VFX draws that warning on. Absent: use the
   *  previous render time. */
  init(level: Level, scene: THREE.Scene, renderer: THREE.WebGLRenderer, events?: EventBus<GameEvents>, eventTime?: () => number): void;
  /** Per frame: animate water/foliage, stream detail near the camera. `actors` (optional): this frame's character
   *  views, so foliage can react to bodies (bamboo canes bend out of a body's way and spring back; grass parts). */
  update(camera: THREE.PerspectiveCamera, time: number, dt: number, actors?: readonly CharacterView[], projectiles?: readonly ProjectileView[]): void;
  /** Optional: a fort's gate door (Fort.gate) is now solid-shut (`true`) or open (`false`). The game calls it on
   *  GameEvents.gate without `closeIn`. A renderer without setGateClosing snaps the door here. */
  setGateClosed?(fortId: number, closed: boolean): void;
  /** Optional: the gate's leaves START swinging shut now and are solid in `seconds` (GameEvents.gate with `closeIn`).
   *  Animate Fort.gateLeaves from openYaw to shutYaw on the sim clock; setGateClosed(fortId, true) follows when solid,
   *  or setGateClosed(fortId, false) if the swing is aborted (swing them back open). `at` = the sim time of the tick
   *  that started the swing (the game passes it), so a renderer that runs behind several catch-up ticks starts the
   *  swing at the event, not at its previous frame's timestamp. */
  setGateClosing?(fortId: number, seconds: number, at?: number): void;
  /** Optional: a run arena's exit seal (Fort.seal) opened for good. Seals are drawn CLOSED from level load (read them
   *  from the level); the game calls this on GameEvents.gate with `seal: true` when that fort's boss is defeated. */
  setSealOpen?(fortId: number): void;
  /** Optional: the run has ended (victory or death) and the sim clock is now frozen for good behind the end screen;
   *  the game calls it once on GameEvents.runEnd. A renderer may finish an animation still in flight (e.g. the final
   *  gate swinging open on victory) on wall time from here on. Before this call, a zero frame `dt` means an ordinary
   *  pause: keep sim-driven animations on the sim clock. */
  endRun?(victory: boolean): void;
  /** Optional: world-space boxes of everything this renderer DRAWS as overhead cover (roofs and their eaves, canopies,
   *  covered walkways), which may reach past the collision solids. The game passes them to `VfxSystem.setWeatherCover`
   *  once after `init`, so sky particles (snow) never fall under a drawn roof. Static for the level's life. */
  weatherCover?(): readonly Box3[];
  /** World-owned static linear RGBA (summer, autumn, spring, winter). UV = (xz - bounds.xy) * bounds.zw. */
  gardenSeasons?(): { texture: THREE.DataTexture; bounds: THREE.Vector4 } | undefined;
  /** Snow lying on the drawn surface at a ground contact, not falling snow at that altitude. */
  snowOnSurface?(x: number, y: number, z: number): boolean;
  dispose(): void;
  /** The battles as they stand, every frame before it is drawn (the Mourners' candles). */
  setBattles?(list: readonly BattleView[]): void;
  /** THE GARDEN's BATTLE, drawing only (the captain, 24 Dec). The berserker's gate swings open in one second as act 2 begins, and is shut again at once as
   *  the battle starts over. The game takes its solids away itself. Safe to repeat every frame before update. Never called = shut. */
  setBerserkerGateOpen?(open: boolean): void;
  /** Spring to winter: true opens in 0.85/1.25/1/2.4 s; closing reverses, waiting cues the shut door and false resets instantly. */
  setGardenDoorOpen?(group: 1 | 2 | 3 | 4, open: boolean | 'waiting' | 'closing'): void;
  /** Spring's niche only: true stands open for the next entrance, 'closing' drops it within 0.5 s, false is shut. Absent = always shut. */
  setGardenShutterOpen?(open: boolean | 'closing'): void;
  /** Autumn: lower doors and balcony shutters open together in 1.2 s. 'closing' reverses, false resets shut immediately. */
  setPagodaOpen?(open: boolean | 'closing'): void;
  /** Autumn's maple hall: the paper screens along its front slide apart in 1 s as the last wave's sign ends, and stay so; false resets shut immediately. Never called = shut. Safe to repeat every frame before update. */
  setMapleHallOpen?(open: boolean): void;
  /** The pagoda's lamps go out within a second as its last archer falls: from then on it counts as outside the battle (the Mechanics Lead). They are lit again
   *  at once as the battle starts over. Safe to repeat every frame before update. Never called = lit. */
  setPagodaLit?(lit: boolean): void;
}

/**
 * Final composite (src/render/ink/**, owned by the art director): ink outlines, paper grain, wash bleeding, vignette.
 * If none is supplied the game calls renderer.render(scene, camera).
 */
export interface PostProcessor {
  setSize(width: number, height: number, dpr: number): void;
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, time: number): void;
  dispose(): void;
}

/** Characters (src/render/characters/**): player ink ninja, red ninjas, gold shogun, 3D scarves, projectiles. */
export interface CharacterRenderer {
  init(scene: THREE.Scene): void;
  /** Create/update/remove one model per view id; advance secondary motion (scarf cloth). Called once per rendered frame. */
  sync(views: readonly CharacterView[], dt: number, time: number): void;
  syncProjectiles(projectiles: readonly ProjectileView[], dt: number, time: number): void;
  /** Optional: the local ground (terrain or a solid top) under a point, so poses that lie on the ground (knockdown,
   *  slides, deaths) fit slopes instead of sinking. The sampler allocates its result: call it on state entry or a
   *  few times per downed body, not per bone per frame. Viewers without a world can skip it (flat ground at y = 0). */
  setGroundSampler?(sample: GroundSampler): void;
  /** Optional: subscribe to game events (e.g. `teleport` for a Phase step's real launch point and destination,
   *  `abilityUsed` for the Fire release). The game calls it once, right after `init`. Renderers must still work
   *  from views alone when it is never called (POC pages without an event bus).
   *  `eventTime` (optional): the sim time an event emitted inside the current fixed step belongs to, i.e. the END of
   *  that step (its state is what the next rendered views show). Valid while handling events raised by actors and
   *  projectiles during `Sim.step`; renderers fall back to their own clock when it is absent. */
  attach?(events: EventBus<GameEvents>, eventTime?: () => number): void;
  dispose(): void;
}

/** Projects a world point to CSS-pixel screen coords; `visible` false when behind the camera / off screen. */
export type ScreenProjector = (p: Vec3) => { x: number; y: number; visible: boolean };

/** Supporting surface under/near a point: height and unit normal (terrain or the top of a solid). */
export type GroundSampler = (x: number, z: number, nearY: number) => { y: number; normal: Vec3 };

/** VFX (src/render/vfx/**): subscribes to GameEvents; 3D ink effects in the scene + screen-space overlay effects. */
export interface VfxSystem {
  /** `eventTime` (optional): the simulation time at the END of the step that is emitting the current event (the same
   *  clock CharacterRenderer.attach gets), so an effect keyed to an event (the Berserk eruption, a Fire release) can age
   *  from the event's own sim time instead of the render frame's — in step with the character's pose even when a render
   *  frame runs several sim steps. Valid only while an event is being dispatched. */
  attach(events: EventBus<GameEvents>, eventTime?: () => number): void;
  init(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void;
  /** Optional: the game supplies a ground sampler so decals / spin rings can lie on sloped terrain. */
  setGroundSampler?(sample: GroundSampler): void;
  /** Optional: the level, for weather such as falling snow (`Backdrop.snow` via `snowAt`). Called once after init. */
  setLevel?(level: Pick<Level, 'backdrop'>): void;
  /** Optional: the battles as they stand, every frame before it is drawn, right from the first one after a load (the lights of their wells). */
  setBattles?(list: readonly BattleView[]): void;
  /** Optional: the live physics (closed gates and other dynamic solids included), so area effects draw only where
   *  their damage query can reach (line of sight). The game calls it once after `setLevel`. */
  setPhysics?(physics: PhysicsWorld): void;
  /** Optional: the world renderer's drawn overhead cover (`WorldRenderer.weatherCover`). Sky particles must not fall
   *  under these boxes, in addition to whatever the physics solids cover. The game calls it once after `setPhysics`. */
  setWeatherCover?(cover: readonly Box3[], snowOnSurface?: (x: number, y: number, z: number) => boolean): void;
  /** Borrow the world’s seasonal weather mask for this level. */
  setGardenSeasons?(field?: { texture: THREE.DataTexture; bounds: THREE.Vector4 }): void;
  /** `dt` = REAL frame seconds (screen effects); `time` = SIMULATION seconds (slows with hit-stop) — advance
   *  world effects tied to simulated motion (projectile trails, telegraphs) by the delta of `time`. */
  /** `projectiles` (optional): this frame's ProjectileViews, for arrow/shuriken trails that follow the real ballistic path. */
  /** `fireZones` (optional): this frame's burning ground patches (FireZoneView), for the ink-fire area-denial drawing. */
  update(dt: number, views: readonly CharacterView[], time: number, projectiles?: readonly ProjectileView[], fireZones?: readonly FireZoneView[]): void;
  /** 2D overlay canvas pass (hit flashes, perfect-dodge ink vignette, awareness glyphs …). CSS pixels. */
  drawScreen(ctx: CanvasRenderingContext2D, width: number, height: number, time: number, project: ScreenProjector): void;
  /** Current camera shake offset (meters) the game adds to the camera position. */
  shakeOffset(): Vec3;
}

/** HUD (src/ui/**). Drawn on the 2D overlay canvas, CSS pixels. */
export interface Hud {
  /** Optional clocks, for holds that must pause with the game (the boss-disengage hold): `eventTime` stamps events with
   *  the end of the step they fire in; `renderTime` is the committed simulation time a render measures against. */
  attach(events: EventBus<GameEvents>, eventTime?: () => number, renderTime?: () => number): void;
  update(dt: number, hud: HudView): void;
  draw(ctx: CanvasRenderingContext2D, width: number, height: number, time: number, project: ScreenProjector): void;
  /** True once the HUD draws HudView.run itself (timer, end screen, leaderboard); the game then skips its fallback. */
  readonly drawsRun?: boolean;
}
