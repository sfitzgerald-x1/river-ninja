/**
 * RIVER NINJA — SHARED INTERFACE CONTRACT
 * =======================================
 * Owned by the captain. Workers MUST NOT edit this file (or anything in src/core/**).
 * Need a change? Send the captain a message with the exact diff you want and why;
 * the captain merges it to `main` and tells everyone.
 *
 * The game is a fast 2D side-view action-platformer rendered in a sumi-e / ink-wash style.
 *
 * Conventions
 * - Units: world pixels. 1 unit = 1 px at zoom 1. The camera shows ~720 world units vertically.
 * - Axes: +x right, +y DOWN (canvas convention). Gravity is +y.
 * - Time: seconds. The simulation runs at a fixed 60 Hz step (FIXED_DT); rendering interpolates.
 * - Entity position `pos` = FEET CENTER (bottom-middle of the body's AABB).
 * - Facing: 1 = right, -1 = left.
 *
 * Layering of the code base (who may import what):
 *   core      <- everyone
 *   mechanics <- game, poc          (mechanics never imports render/ui)
 *   world     <- mechanics? NO. world is pure data + builders; mechanics & render read `Level`.
 *   render/ui <- game, poc          (render never imports mechanics; it only reads *View data + events)
 *   game      <- the integrated build (captain)
 * The seam between SYSTEMS (mechanics) and VISUALS (render/ui) is:
 *   1. `CharacterView` / `ProjectileView` / `HudView` snapshots (pure data, produced each frame), and
 *   2. `GameEvents` emitted on the `EventBus` (swipes, hits, dodges, …) that VFX/UI/audio react to, and
 *   3. `Level` data that both world-rendering and physics read.
 */

import type { AABB, Vec2 } from './math';

export const FIXED_DT = 1 / 60;
export const VIEW_HEIGHT = 720; // world units visible vertically at default zoom

export type Facing = 1 | -1;
export type Faction = 'player' | 'enemy';
export type CharacterKind = 'player' | 'ninja' | 'shogun';

// ---------------------------------------------------------------------------
// Body sizes (AABB, feet-centered). Renderers should draw characters to roughly fit these.
// ---------------------------------------------------------------------------
export const BODY_SIZE: Record<CharacterKind, { w: number; h: number }> = {
  player: { w: 22, h: 46 },
  ninja: { w: 22, h: 46 },
  shogun: { w: 64, h: 112 },
};
/** Height of the player's body while crouched / sneaking / sliding. */
export const CROUCH_HEIGHT = 30;

// ---------------------------------------------------------------------------
// INPUT
// ---------------------------------------------------------------------------
/**
 * Logical actions. Default bindings (src/core/input.ts):
 *  left/right/up/down: A D W S or arrow keys, gamepad left stick / d-pad
 *  jump:   Space            (gamepad A)
 *  dodge:  Shift            (gamepad B)  — dodge roll / air dash with i-frames. There is NO block.
 *  attack: J or left mouse  (gamepad X)  — tap: shadow swipe; hold ≥ CHARGE_HOLD_S then release: circular charge spin.
 *                                          Near an unaware enemy from behind/above: assassination.
 *  throw:  K or right mouse (gamepad Y)  — shuriken. Aims at mouse if the mouse moved recently, else forward/stick.
 *  sneak:  C or Ctrl (hold) (gamepad LB) — slow, quiet movement; required for assassinations from the ground.
 *  pause:  Escape / P       (gamepad Start)
 *  debug:  F1 (toggles debug overlay)
 */
export type Action = 'left' | 'right' | 'up' | 'down' | 'jump' | 'dodge' | 'attack' | 'throw' | 'sneak' | 'pause' | 'debug';
export const ACTIONS: readonly Action[] = ['left', 'right', 'up', 'down', 'jump', 'dodge', 'attack', 'throw', 'sneak', 'pause', 'debug'];

/** Per-simulation-step input snapshot. Edge flags (`pressed`/`released`) are true for exactly one sim step. */
export interface InputState {
  down: Record<Action, boolean>;
  pressed: Record<Action, boolean>;
  released: Record<Action, boolean>;
  /** Seconds the action has been held (0 when up). */
  held: Record<Action, number>;
  /** Analog move axis in [-1,1]² (keyboard gives -1/0/1). +y = down. */
  axis: Vec2;
  /** Mouse position in WORLD space when the mouse was used within the last ~2s, else null. */
  aimWorld: Vec2 | null;
  /** Stick aim direction (gamepad right stick) if pushed, else null. */
  aimDir: Vec2 | null;
}

// ---------------------------------------------------------------------------
// LEVEL DATA (produced by src/world/**, consumed by physics, AI, renderers)
// ---------------------------------------------------------------------------
export type SolidMaterial = 'earth' | 'rock' | 'wood' | 'stone' | 'roof' | 'bamboo' | 'ice';

/**
 * A collidable rectangle. Physics is AABB-only for speed and predictability; renderers draw organic
 * ink shapes around it (optionally using `outline`, a purely visual polygon in world coords).
 */
export interface Solid {
  id: number;
  rect: AABB;
  material: SolidMaterial;
  /** One-way platform: collides only from above; drop through with down+jump. */
  oneWay?: boolean;
  /** Player can climb this surface's vertical faces (cliff faces, fort walls, trees). Ledge-grab works on any non-oneWay top corner. */
  climbable?: boolean;
  /** Optional visual outline polygon (world coords). Physics ignores it. */
  outline?: Vec2[];
  /** Optional tag for renderers / gameplay (e.g. 'fort-wall', 'bridge', 'roof-tile', 'cliff'). */
  tag?: string;
}

/** Non-solid regions that change movement or rendering. */
export type ZoneKind =
  | 'water' // river: slows, ninja can skip across at sprint speed; renderer draws flowing ink river
  | 'deepWater' // respawn / damage on fall-in
  | 'climb' // vines / ropes / lattice: climbable area with no solid
  | 'grass' // tall grass: hides a sneaking player (stealth)
  | 'shadow' // darkness / under-roof: reduces enemy vision
  | 'fortInterior' // inside a fort (renderer may swap backdrop, camera may zoom)
  | 'killPlane';
export interface Zone {
  id: number;
  kind: ZoneKind;
  rect: AABB;
  tag?: string;
}

/** Purely visual set-dressing. `depth`: 0 = gameplay plane; >0 behind (parallax factor 1/(1+depth)); <0 in front. */
export type DecorKind =
  | 'pine'
  | 'bamboo'
  | 'grass'
  | 'rock'
  | 'lantern'
  | 'torii'
  | 'bridge'
  | 'banner'
  | 'mist'
  | 'reeds'
  | 'blossom'
  | 'boat'
  | 'house'
  | 'pagoda'
  | 'fort'
  | 'gate'
  | 'cliff'
  | 'mountain';
export interface Decor {
  id: number;
  kind: DecorKind;
  pos: Vec2; // anchor = bottom-center in world coords (at its depth)
  scale: number;
  depth: number;
  flip?: boolean;
  seed: number; // for deterministic brush jitter / variation
  tag?: string;
}

export interface EnemySpawn {
  id: number;
  kind: 'ninja' | 'shogun';
  pos: Vec2; // feet
  facing: Facing;
  /** Enemies sharing a groupId alert together and coordinate. */
  groupId: number;
  /** Patrol range [minX, maxX]; absent = stand guard. */
  patrol?: [number, number];
  /** For shoguns: the fort they guard. */
  fortId?: number;
}

/** A fort: walls the player can scale, rooftops, gates, an interior arena where a shogun waits. */
export interface Fort {
  id: number;
  name: string;
  bounds: AABB; // whole structure
  arena: AABB; // interior boss arena (also covered by a 'fortInterior' zone)
  entrances: AABB[]; // ways in: windows, roof hatches, gates
  bossSpawnId: number; // EnemySpawn id of the shogun
}

export interface Checkpoint {
  id: number;
  pos: Vec2;
}

/** Backdrop palette & parallax hints for the ink-wash renderer. */
export interface Backdrop {
  /** Paper colour, ink colour, wash tint (e.g. '#f3efe6', '#141414', '#5b7a99'). */
  paper: string;
  ink: string;
  wash: string;
  /** Accent (sun) colour, e.g. '#f08a4b'. */
  accent: string;
  /** Sun position in normalized screen coords [0..1]. */
  sun: Vec2;
  seed: number;
}

export interface Level {
  name: string;
  bounds: AABB; // camera & physics bounds
  solids: Solid[];
  zones: Zone[];
  decor: Decor[];
  spawns: { player: Vec2; enemies: EnemySpawn[] };
  forts: Fort[];
  checkpoints: Checkpoint[];
  backdrop: Backdrop;
  /** Y of the river's water surface where relevant (for reflections/mist), optional. */
  waterLine?: number;
}

// ---------------------------------------------------------------------------
// CHARACTER / PROJECTILE VIEW DATA (mechanics -> render). Pure data, rebuilt every frame.
// ---------------------------------------------------------------------------
/**
 * Animation state. One union for all characters; a renderer falls back to the closest pose it knows.
 * Player uses most of them; ninjas use a subset; shoguns use idle/walk/windup/attack/sweep/slam/thrust/recover/stagger/hurt/dead.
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
  | 'sneak'
  | 'slide'
  // parkour
  | 'wallSlide'
  | 'wallRun'
  | 'wallJump'
  | 'climb'
  | 'ledgeHang'
  | 'mantle'
  | 'vault'
  | 'waterSkip'
  // evasive
  | 'dodge'
  | 'airDash'
  // offence
  | 'swipe' // short shadow-swipe; see comboIndex
  | 'airSwipe'
  | 'chargeWindup' // holding attack; see charge 0..1
  | 'chargeSpin' // circular charge attack
  | 'throw'
  | 'assassinate'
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
  | 'assassinated';

export type Awareness = 'unaware' | 'suspicious' | 'alert' | 'searching';

export interface CharacterView {
  id: number;
  kind: CharacterKind;
  /** Feet center, world coords (already interpolated for rendering). */
  pos: Vec2;
  vel: Vec2;
  facing: Facing;
  anim: AnimState;
  /** Seconds since `anim` began. */
  animTime: number;
  /** 0..1 progress through a timed action (swipe, dodge, windup…), else 0. */
  animProgress: number;
  /** Swipe combo step 0,1,2… (for alternating swipe arcs). */
  comboIndex: number;
  /** Charge 0..1 while in chargeWindup. */
  charge: number;
  grounded: boolean;
  /** Wall contact side while wall-sliding/climbing: -1 wall on the left, 1 wall on the right, 0 none. */
  wallSide: -1 | 0 | 1;
  /** Body height currently in use (crouch/slide shrink it). */
  height: number;
  hp: number;
  maxHp: number;
  /** True during i-frames (dodge). Renderer may ghost / afterimage. */
  invulnerable: boolean;
  /** 0..1 flash amount after taking a hit. */
  hitFlash: number;
  /** Enemy awareness (player: always 'unaware'). Renderer may show ?/! marks — or VFX may on 'alert' events. */
  awareness: Awareness;
  /** Player only: hidden from enemies (sneaking in grass/shadow). Renderer may desaturate/fade. */
  hidden: boolean;
  /** Throw aim direction when anim === 'throw' (unit vector), else null. */
  aim: Vec2 | null;
}

export interface ProjectileView {
  id: number;
  kind: 'shuriken' | 'kunai';
  owner: Faction;
  pos: Vec2;
  vel: Vec2;
  rotation: number; // radians
  /** Stuck in a surface (no longer dangerous); renderer draws it embedded. */
  stuck: boolean;
}

/** Everything the HUD needs. */
export interface HudView {
  hp: number;
  maxHp: number;
  /** Shurikens available / max (they regenerate). */
  shuriken: number;
  shurikenMax: number;
  /** Charge 0..1 while charging the spin attack. */
  charge: number;
  /** Boss bar when engaged with a shogun, else null. */
  boss: { name: string; hp: number; maxHp: number } | null;
  /** Shown while the player is hidden. */
  hidden: boolean;
  /** Context prompt e.g. 'Assassinate' when one is available. */
  prompt: string | null;
  paused: boolean;
  dead: boolean;
}

// ---------------------------------------------------------------------------
// EVENTS (mechanics -> VFX / UI / audio / camera shake). See src/core/events.ts for the bus.
// ---------------------------------------------------------------------------
export type HitKind = 'swipe' | 'spin' | 'shuriken' | 'assassination' | 'enemySlash' | 'enemyShuriken' | 'shogunHeavy' | 'hazard';

export interface GameEvents {
  /** Player or enemy sword swipe started. `arc` is in radians, world space (0 = +x, PI/2 = down). */
  swipe: { ownerId: number; pos: Vec2; facing: Facing; radius: number; arcStart: number; arcEnd: number; comboIndex: number; air: boolean };
  chargeStart: { ownerId: number; pos: Vec2 };
  chargeRelease: { ownerId: number; pos: Vec2; radius: number; charge: number };
  hit: { attackerId: number; targetId: number; pos: Vec2; damage: number; kind: HitKind; dir: Vec2; killed: boolean; heavy: boolean };
  /** A hit that dealt no damage (i-frames, armor). */
  deflect: { attackerId: number; targetId: number; pos: Vec2 };
  dodge: { id: number; pos: Vec2; dir: Vec2; air: boolean };
  /** A dodge that avoided an attack inside its i-frames ("perfect dodge") — VFX flourish + slow-mo hook. */
  perfectDodge: { id: number; pos: Vec2 };
  jump: { id: number; pos: Vec2; kind: 'ground' | 'double' | 'wall' | 'ledge' };
  land: { id: number; pos: Vec2; impact: number /* landing speed px/s */ };
  wallContact: { id: number; pos: Vec2; side: -1 | 1 };
  footstep: { id: number; pos: Vec2; run: boolean; surface: SolidMaterial | 'water' };
  splash: { pos: Vec2; size: number };
  throw: { ownerId: number; projectileId: number; pos: Vec2; vel: Vec2 };
  projectileImpact: { projectileId: number; pos: Vec2; normal: Vec2; onEntity: boolean };
  assassinate: { attackerId: number; targetId: number; pos: Vec2; facing: Facing };
  /** Enemy awareness changed. */
  awareness: { enemyId: number; pos: Vec2; level: Awareness };
  enemyTelegraph: { enemyId: number; pos: Vec2; kind: 'slash' | 'throw' | 'sweep' | 'slam' | 'thrust'; duration: number };
  bossEngaged: { enemyId: number; fortId: number; name: string };
  bossDefeated: { enemyId: number; fortId: number };
  playerDamaged: { hp: number; maxHp: number; amount: number };
  playerDied: { pos: Vec2 };
  playerRespawn: { pos: Vec2 };
  checkpoint: { id: number; pos: Vec2 };
  /** Generic camera shake request (0..1 trauma). */
  shake: { trauma: number };
  /** Request brief time slow (hit-stop / perfect dodge). */
  timeScale: { scale: number; duration: number };
}

// ---------------------------------------------------------------------------
// RUNTIME INTERFACES between modules
// ---------------------------------------------------------------------------
import type { EventBus } from './events';
import type { PhysicsWorld } from './physics';

/** A hit delivered to an actor. */
export interface HitInfo {
  attackerId: number;
  kind: HitKind;
  damage: number;
  /** Knockback impulse (px/s). */
  knockback: Vec2;
  pos: Vec2;
  /** Heavy hit (charge spin, finisher, assassination, shogun strikes). Always staggers ninjas / the player. Shoguns ignore hit-stagger and only stagger when their poise breaks (heavy hits deal large poise damage — see mechanics-internal poiseDamage). */
  heavy: boolean;
}
export interface HitResult {
  applied: boolean; // false if i-frames / dead / immune
  damage: number; // damage after resistances
  killed: boolean;
}

/**
 * Anything that can be hit and drawn as a character. Player, ninjas and shoguns all implement this.
 * Mechanics modules find each other only through `SimContext.actors` + this interface.
 */
export interface Actor {
  readonly id: number;
  readonly kind: CharacterKind;
  readonly faction: Faction;
  /** Current feet-centered AABB (world). */
  bounds(): AABB;
  readonly pos: Vec2;
  readonly vel: Vec2;
  readonly facing: Facing;
  alive(): boolean;
  hp(): number;
  maxHp(): number;
  /** Awareness of the player (enemies). Player returns 'unaware'. */
  awareness(): Awareness;
  /** Can this actor be assassinated right now by `attacker`? (unaware/suspicious, attacker close & behind/above). */
  canBeAssassinatedBy?(attacker: Actor): boolean;
  receiveHit(hit: HitInfo, ctx: SimContext): HitResult;
  update(ctx: SimContext): void;
  view(): CharacterView;
}

export interface ProjectileLike {
  readonly id: number;
  alive(): boolean;
  update(ctx: SimContext): void;
  view(): ProjectileView;
}

/** Passed to every simulation update. Built by the game (or a POC page). */
export interface SimContext {
  dt: number; // = FIXED_DT * timeScale
  time: number; // sim seconds since start
  input: InputState;
  level: Level;
  physics: PhysicsWorld;
  events: EventBus<GameEvents>;
  actors: Actor[];
  /** The player actor, if one exists. */
  player: Actor | null;
  /** Spawn a projectile into the world. */
  spawnProjectile(p: ProjectileLike): void;
  /** Allocate a fresh unique entity id. */
  nextId(): number;
}

// ---------------------------------------------------------------------------
// RENDERER INTERFACES (render/ui implement; game & POC pages call). Renderers draw with Canvas 2D.
// The camera transform is already applied for world-space draw calls (see src/core/camera.ts).
// ---------------------------------------------------------------------------
import type { Camera } from './camera';

/** Ink-wash world renderer (src/render/world/**). */
export interface WorldRenderer {
  /** Pre-render textures / caches for a level. Called once per level. */
  init(level: Level): void;
  /** Screen-space: paper, sky, sun, far mountains, mist (parallax uses camera). Called with identity transform. */
  drawBackground(ctx: CanvasRenderingContext2D, cam: Camera, time: number): void;
  /** World-space: terrain solids, water, decor at depth >= 0. Camera transform applied. */
  drawWorld(ctx: CanvasRenderingContext2D, cam: Camera, time: number): void;
  /** World-space: decor with depth < 0 (in front of characters), foreground mist. Camera transform applied. */
  drawForeground(ctx: CanvasRenderingContext2D, cam: Camera, time: number): void;
  /** Screen-space post: paper grain, vignette, ink bleed overlay. Identity transform. */
  drawPost(ctx: CanvasRenderingContext2D, cam: Camera, time: number): void;
}

/** Character renderer (src/render/characters/**): player ink ninja, red ninjas, gold shogun, scarves. */
export interface CharacterRenderer {
  /** Advance per-character secondary motion (scarf cloth, ink drips). Called once per rendered frame. */
  update(views: readonly CharacterView[], dt: number): void;
  /** World-space draw of one character. Camera transform applied. */
  draw(ctx: CanvasRenderingContext2D, view: CharacterView, time: number): void;
  /** Draw a projectile (shuriken). World space. */
  drawProjectile(ctx: CanvasRenderingContext2D, p: ProjectileView, time: number): void;
}

/** VFX (src/render/vfx/**): subscribes to GameEvents and draws transient ink effects. */
export interface VfxSystem {
  attach(events: EventBus<GameEvents>): void;
  update(dt: number, views: readonly CharacterView[]): void;
  /** World-space effects drawn behind characters (dust, ground ink pools). */
  drawUnder(ctx: CanvasRenderingContext2D, time: number): void;
  /** World-space effects drawn over characters (swipe arcs, sparks, ink splatter). */
  drawOver(ctx: CanvasRenderingContext2D, time: number): void;
  /** Screen-space effects (hit flash, perfect-dodge ink vignette). Identity transform. */
  drawScreen(ctx: CanvasRenderingContext2D, width: number, height: number, time: number): void;
  /** Current camera shake offset in world px (the game adds it to the camera). */
  shakeOffset(): Vec2;
}

/** HUD (src/ui/**). Screen-space, identity transform. Width/height are CSS pixels. */
export interface Hud {
  attach(events: EventBus<GameEvents>): void;
  update(dt: number, hud: HudView): void;
  draw(ctx: CanvasRenderingContext2D, width: number, height: number, time: number): void;
}
